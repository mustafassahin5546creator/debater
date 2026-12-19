# Debater Windows yardımcısı: ana süreç bunu bir kez başlatır ve stdin'den satır satır JSON komut gönderir.
#   {"id":1,"cmd":"fg"}                      -> öndeki pencere (tutamaç, başlık, işlem adı, konum)
#   {"id":2,"cmd":"ocr","path":"C:\\a.png"}  -> Windows'un yerleşik karakter tanıması (Windows.Media.Ocr)
#   {"id":3,"cmd":"gpu"}                     -> ekran kartları ve bellekleri
#   {"id":4,"cmd":"langs"}                   -> karakter tanımanın kullanabildiği diller
# Her cevap tek satır JSON: {"id":..,"ok":true,"data":..} ya da {"id":..,"ok":false,"error":".."}
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DbWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
'@
[void][DbWin]::SetProcessDPIAware()

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Foundation.IAsyncOperation`1, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
function Await($op, [Type]$type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$t.Wait(-1)
  return $t.Result
}

$engines = @{}
function Get-Engine([string]$lang) {
  $key = if ($lang) { $lang } else { '_' }
  if ($engines.ContainsKey($key)) { return $engines[$key] }
  $e = $null
  if ($lang) {
    try { $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new($lang)) } catch { $e = $null }
  }
  if (-not $e) { $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
  if (-not $e) {
    foreach ($l in [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages) { $e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($l); if ($e) { break } }
  }
  $engines[$key] = $e
  return $e
}

function Invoke-Ocr($path, $lang) {
  $engine = Get-Engine $lang
  if (-not $engine) { throw 'Windows karakter tanıma dili bulunamadı. Ayarlar > Saat ve dil > Dil bölümünden Türkçe ya da İngilizce dil paketini ekle.' }
  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  } finally { $stream.Dispose() }
  $lines = New-Object System.Collections.ArrayList
  foreach ($line in $result.Lines) {
    $x1 = [double]::MaxValue; $y1 = [double]::MaxValue; $x2 = 0; $y2 = 0
    foreach ($w in $line.Words) {
      $r = $w.BoundingRect
      if ($r.X -lt $x1) { $x1 = $r.X }; if ($r.Y -lt $y1) { $y1 = $r.Y }
      if ($r.X + $r.Width -gt $x2) { $x2 = $r.X + $r.Width }; if ($r.Y + $r.Height -gt $y2) { $y2 = $r.Y + $r.Height }
    }
    [void]$lines.Add(@{ text = $line.Text; x = [int]$x1; y = [int]$y1; w = [int]($x2 - $x1); h = [int]($y2 - $y1) })
  }
  return @{ lines = $lines; lang = $engine.RecognizerLanguage.LanguageTag; width = $bitmap.PixelWidth; height = $bitmap.PixelHeight }
}

function Get-Foreground {
  $h = [DbWin]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 512
  [void][DbWin]::GetWindowText($h, $sb, 512)
  $procId = [uint32]0
  [void][DbWin]::GetWindowThreadProcessId($h, [ref]$procId)
  $r = New-Object DbWin+RECT
  # DWMWA_EXTENDED_FRAME_BOUNDS (9): gölgesiz gerçek pencere sınırı
  if ([DbWin]::DwmGetWindowAttribute($h, 9, [ref]$r, 16) -ne 0) { [void][DbWin]::GetWindowRect($h, [ref]$r) }
  $name = ''
  try { $name = (Get-Process -Id $procId).ProcessName + '.exe' } catch {}
  return @{ hwnd = $h.ToInt64(); pid = $procId; title = $sb.ToString(); process = $name; x = $r.Left; y = $r.Top; w = $r.Right - $r.Left; h = $r.Bottom - $r.Top; minimized = [DbWin]::IsIconic($h) }
}

function Get-Gpus {
  $out = New-Object System.Collections.ArrayList
  $base = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
  foreach ($k in (Get-ChildItem $base -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^\d{4}$' })) {
    $p = Get-ItemProperty $k.PSPath -ErrorAction SilentlyContinue
    if (-not $p.DriverDesc) { continue }
    $mem = $p.'HardwareInformation.qwMemorySize'
    if (-not $mem) { $m2 = $p.'HardwareInformation.MemorySize'; if ($m2 -is [byte[]]) { $mem = [BitConverter]::ToUInt32($m2, 0) } else { $mem = $m2 } }
    [void]$out.Add(@{ name = $p.DriverDesc; vram = [double]($mem) })
  }
  if ($out.Count -eq 0) {
    foreach ($v in (Get-CimInstance Win32_VideoController)) { [void]$out.Add(@{ name = $v.Name; vram = [double]$v.AdapterRAM }) }
  }
  return $out
}

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $id = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    $data = switch ($req.cmd) {
      'fg' { Get-Foreground }
      'ocr' { Invoke-Ocr $req.path $req.lang }
      'gpu' { Get-Gpus }
      'langs' { @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }) }
      default { throw "Bilinmeyen komut: $($req.cmd)" }
    }
    $json = @{ id = $id; ok = $true; data = $data } | ConvertTo-Json -Depth 6 -Compress
  } catch {
    $json = @{ id = $id; ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
  }
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}
