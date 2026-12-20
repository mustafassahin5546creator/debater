<p align="center"><img src="web/img/logo-black.png" width="220" alt="Debater"></p>

# Debater — tartışmalarında yanında olan yapay zekâ

İnternette (X, Instagram, WhatsApp, YouTube, Reddit, Ekşi Sözlük…) yazışarak tartışırken **“Hey Debater”** (dıbeytır) de:

> — Hey Debater, ben mi haklıyım burada?
> — Evet, sen haklısın. Karşı taraf önce ırkçılığın haklı olduğunu söyleyip sonra ırkçı olmadığını söyleyerek kendisiyle çelişti. Senin yerine cevap yazmamı ister misin?
> — Evet.
> — Mesajın hazır ve panoya kopyalandı. Yapıştırıp gönderebilirsin.

Debater ekrandaki tartışmayı okur, kimin haklı olduğunu söyler, “evet” dersen hangi uygulamada olduğunu bulup o
platformun **karakter sınırına** (X 280, TikTok 150, Instagram 2.200…) uygun, saygılı ve kanıta dayalı bir cevap yazıp
**panoya kopyalar**. Sonra tartışmayı **takip eder**: karşı taraf yeni bir şey yazınca (ör. hakaret edince) haber verip
yine sorar. “Kanıt göster” dersen yalnızca **gerçek ve açıldığı denetlenmiş** linkler verir (Wikipedia, OpenAlex/DOI,
isteğe bağlı Brave/Tavily/Serper/SearXNG). Debater hiçbir mesajı kendisi göndermez.

**İndir:** https://debater-by-qai.vercel.app · Dosyalar: [GitHub Releases](https://github.com/mustafassahin5546creator/debater/releases)

| Dosya | Platform |
|---|---|
| `Debater-Setup-Windows-x64.exe` | Windows 10/11 (64 bit) |
| `Debater-Android.apk` | Android 8.0+ (cihazda model için 64-bit ARM) |

## Özellikler

- **“Hey Debater” uyandırma** tamamen cihazda ve internetsiz (Vosk; İngilizce küçük modelde “debater” sözlükte var). Ses kaydedilmez.
  Komutlar Türkçe tanınır (Windows: çevrimdışı Vosk; Android: telefonun tanıyıcısı, yoksa çevrimdışı Vosk). Debater soru
  sorunca “evet/hayır” demek yeter.
- **Alt panel:** “Hey Debater” deyince ya da kısayolla (Windows: Ctrl+Shift+D, Android: erişilebilirlik düğmesi / bildirim)
  ekranın altında Debater'ın profiliyle açılır; yazarak da sorabilirsin. Cevaplar Edge doğal Türkçe sesiyle (ya da cihazın
  sesiyle) okunur.
- **Ekran okuma:** Windows'ta pencerenin görüntüsü + Windows'un yerleşik Türkçe karakter tanıması (OCR), Android'de
  erişilebilirlik servisi. Satırlar konumlarıyla okunur: sohbet uygulamalarında sağdaki balonların senin olduğunu bilir.
  Görsel destekleyen modellere ekran görüntüsü de gider.
- **Prompt sayfası:** Debater'ın kişiliği, cevap yazma kuralları, “Kim haklı?” değerlendirmesi ve her şeye eklenen ek talimat
  uygulamadan değiştirilebilir; boş bırakılan alan varsayılanı kullanır. Debater karşı tarafa “anlamadım, açıklar mısın”
  gibi kaçamak cevaplar yazmaz; yazarsa taslak kendiliğinden yeniden yazdırılır.
- **Kişilik:** Sakin, kararlı, esprili, resmî, samimi ya da **Sokrates**. Seçilen kişilik hem Debater'ın seninle konuşmasına
  hem senin adına yazdığı cevaplara uygulanır. Sokrates modu iddia yerine karşı tarafı kendi çelişkisine götüren sorular
  sorar. Cevaplar kısa tutulur: sesli yanıtlar 2 cümle, taslaklar çoğu platformda 200-250 karakter.
- **Taşınabilir panel:** Panel başlığından (takip kabarcığı her yerinden) sürüklenir ve yerini hatırlar.
- **Yapay zekâ seçimi:** 12 sağlayıcı (OpenAI, Claude, Gemini, Groq, OpenRouter, xAI, DeepSeek, Mistral, Cerebras, Ollama,
  LM Studio, özel adres) — API anahtarı, adres, model senin. Anahtarlar şifreli saklanır ve arayüze hiç gelmez.
- **Cihazda çalışan modeller (llama.cpp):** 58 model; telefonda 29'u (Gemma 4 E2B/E4B, Qwen3.5 0.8B–4B, LFM2.5, Gemma 3,
  Llama 3.2, Ministral 3, Phi-4 mini…), bilgisayarda 12B'ye kadar hepsi (Gemma 4 12B, Qwen3.5 9B, Qwen3-VL 8B, Mistral Nemo
  12B, Turkish Gemma 9B…). **22 sansürsüz model** (HauhauCS, huihui-ai abliterated, Dolphin, Heretic…). Her modelde gerçek
  dosya boyutu, gereken RAM ve “bu cihazda çalışır mı?” (RAM, ekran kartı belleği, boş disk) gösterilir. İndirme
  **duraklatılabilir, kaldığı yerden sürer, iptal edilir, silinir**; aynı anda birden fazla indirilebilir.
- **Yasal:** ilk açılışta KVKK Aydınlatma Metni, Kullanım Şartları, Gizlilik Politikası ve Sorumluluk Reddi ayrı ayrı,
  sonuna kadar okunmadan onaylanamaz. Sorumluluk kullanıcıdadır; yasa dışı kullanım yasaktır.

> **iOS neden yok?** Apple, uygulamaların başka uygulamaların ekranını okumasına ve üzerlerinde panel göstermesine izin
> vermiyor; bu yüzden Debater iPhone'da çalışamaz.

## Proje yapısı

```
shared/www/        Ortak arayüz ve beyin (Windows ve Android'de aynı HTML/JS)
  js/agent.js      Tartışma ajanı: analiz, cevap taslağı, kanıt, takip modu
  js/llm.js        Sağlayıcılar ve akışlı sohbet (OpenAI uyumlu + Claude)
  js/search.js     Kanıt araması ve link doğrulama
  js/platforms.js  Uygulama/site tespiti ve karakter sınırları
  js/legal.js      Yasal metinler (site de bunları kullanır)
  data/models.json Model kataloğu (scripts/build-catalog.mjs Hugging Face'ten doğrular)
desktop/           Windows (Electron): pencere, panel, OCR, indirme, llama-server, Edge sesi
android/           Android (Kotlin): erişilebilirlik servisi + panel, ses servisi, indirme, llama-server
web/               İndirme sitesi (Vercel)
scripts/           İkonlar, katalog, ortak arayüzü kopyalama, Android hazırlığı, GitHub'a yükleme
```

## Kaynaktan derleme

Gerekenler: Node.js 22+, (Android için) JDK 17, Android SDK + NDK.

```bash
npm install
npm run icons            # logo → tüm ikonlar
node scripts/build-catalog.mjs   # model listesini Hugging Face'ten doğrula
```

**Windows:**

```bash
cd desktop && npm install && npm run dist   # dist/Debater-Setup-Windows-x64.exe
```

`npm run dist` llama.cpp'nin resmî Vulkan/CPU derlemesini ve Vosk modellerini bir kez indirir (`scripts/prepare.mjs`).

**Android:**

```bash
node scripts/prepare-android.mjs   # llama.cpp Android derlemesi (strip + RUNPATH başlatıcı)
cd android && gradlew assembleRelease
```

İmza için `android/keystore.properties` (storeFile, storePassword, keyAlias, keyPassword) gerekir; yoksa debug anahtarıyla
imzalanır. **Anahtar deposunu kaybetme:** güncellemeler aynı anahtarla imzalanmalı.

## Notlar

- Windows kurulumu kod imzası taşımadığı için SmartScreen “Bilinmeyen yayımcı” uyarısı verebilir: “Ek bilgi › Yine de çalıştır”.
- Android'de erişilebilirlik izni “kısıtlanmış ayar” olarak görünürse: Ayarlar › Uygulamalar › Debater › ⋮ › “Kısıtlanmış ayarlara izin ver”.
- Cihazda model hızı donanıma bağlıdır; zayıf işlemcilerde küçük modelleri (Qwen3.5 0.8B/2B, LFM2.5 1.2B) ya da bulut
  sağlayıcıyı seç. Ekran kartı olmayan bilgisayarlarda llama.cpp yalnızca işlemciyle çalışır (`--device none`), tümleşik
  grafik istemi 3-4 kat yavaşlatıyor.

## Lisanslar

Debater © 2026 QAI. Kullanılan açık kaynak bileşenler: llama.cpp (MIT), Vosk ve Vosk modelleri (Apache 2.0), Electron (MIT),
OkHttp (Apache 2.0), Inter ve Montserrat (SIL OFL). Modeller kendi lisanslarıyla (Apache 2.0, MIT, Gemma, Llama, CC BY-NC…)
gelir ve doğrudan Hugging Face'ten indirilir.
