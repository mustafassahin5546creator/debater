package ai.qai.debater

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import ai.qai.debater.voice.Speech
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Sayfaların çağırdığı yerel işlemler: bridge.js → DebaterAndroid.call(id, yöntem, json) → window.__dbResolve.
 * Windows'taki main.js METHODS tablosunun Android karşılığıdır; aynı yöntem adları, aynı cevaplar.
 */
class Bridge(private val context: Context, private val view: WebView) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val main = android.os.Handler(android.os.Looper.getMainLooper())

    @JavascriptInterface
    fun call(id: String, method: String, args: String) {
        scope.launch {
            val a = runCatching { JSONObject(args) }.getOrDefault(JSONObject())
            try {
                resolve(id, true, Hub.toJson(handle(method, a)))
            } catch (e: Throwable) {
                resolve(id, false, JSONObject().put("message", e.message ?: e.toString()).toString())
            }
        }
    }

    private fun resolve(id: String, ok: Boolean, json: String) {
        val script = "window.__dbResolve(${JSONObject.quote(id)}, $ok, ${JSONObject.quote(json)})"
        // view.post değil: panel gizliyken WebView pencereye bağlı olmaz ve view.post hiç çalışmaz.
        main.post { runCatching { view.evaluateJavascript(script, null) } }
    }

    private fun service() = DebaterService.instance
        ?: throw IllegalStateException("Debater'ın erişilebilirlik servisi kapalı. Debater uygulamasında Ana sayfa'daki “İzin ver” düğmesiyle aç.")

    private suspend fun handle(method: String, a: JSONObject): Any? = when (method) {
        "settings.get" -> Prefs.settings()
        "settings.set" -> {
            val s = Prefs.update(a.optJSONObject("patch") ?: JSONObject())
            Hub.emit("settings:changed", s)
            withContext(Dispatchers.Main) { DebaterApp.applySettings(context) }
            s
        }
        "secrets.status" -> Prefs.publicSecrets()
        "secrets.set" -> Prefs.setSecret(a.getString("name"), a.optString("value"))
        "sys.info" -> SysInfo.get(context)
        "app.version" -> JSONObject().put("version", BuildConfig.VERSION_NAME).put("platform", "android")
        "app.openMain" -> MainActivity.open(context, a.optString("page"))
        "app.systemTheme" -> JSONObject().put("dark", MainActivity.systemDark(context))
        "app.theme" -> MainActivity.pageTheme(a.optBoolean("dark"))
        "app.quit" -> MainActivity.close()
        "shell.open" -> {
            val url = a.getString("url")
            require(url.startsWith("http://") || url.startsWith("https://")) { "Yalnızca web bağlantıları açılır." }
            DebaterService.instance?.hide(keepWatching = true)
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            null
        }
        "clipboard.write" -> withContext(Dispatchers.Main) {
            val cm = context.getSystemService(ClipboardManager::class.java)
            cm.setPrimaryClip(ClipData.newPlainText("Debater", a.optString("text")))
            null
        }
        "overlay.show" -> service().show(a.optBoolean("focus"), a.optBoolean("open"))
        "overlay.hide" -> service().hide(keepWatching = true)
        "overlay.resize" -> service().resize(a.optDouble("width", 360.0), a.optDouble("height", 300.0), a.optBoolean("mini"), a.optDouble("drag", 0.0))
        "overlay.focus" -> service().setFocusable(a.optBoolean("focusable"))
        "screen.capture" -> service().capture(a.optBoolean("image"))
        "watch.start" -> service().startWatch(a.optDouble("interval", 3.0))
        "watch.stop" -> service().stopWatch()
        "http.start" -> {
            val reqId = a.getString("id")
            Net.start(a) { chunk -> Hub.send(view, "http:chunk", JSONObject().put("id", reqId).put("data", chunk).toString()) }
        }
        "http.request" -> Net.request(a)
        "http.check" -> Net.check(a)
        "http.abort" -> Net.abort(a.optString("id"))
        "models.state" -> Models.state(context)
        "models.download" -> Models.enqueue(context, a.getString("id"), false)
        "models.downloadOptional" -> Models.enqueue(context, a.getString("id"), true)
        "models.pause" -> Models.pause(a.getString("id"))
        "models.resume" -> Models.resume(context, a.getString("id"))
        "models.cancel" -> Models.cancel(context, a.getString("id"))
        "models.delete" -> Models.remove(context, a.getString("id"))
        "llama.ensure" -> LlamaServer.ensure(context, a.getString("modelId"))
        "llama.status" -> LlamaServer.status()
        "llama.stop" -> LlamaServer.stop()
        "llama.log" -> LlamaServer.log()
        "tts.speak" -> Speech.speak(context, a.optString("text"))
        "tts.stop" -> Speech.stop()
        "tts.test" -> Speech.speak(context, a.optString("text"))
        "voice.listen" -> JSONObject().put("text", VoiceService.listen(a.optString("mode", "command"), a.optLong("timeoutMs", 6000)))
        "voice.cancel" -> VoiceService.cancelListen()
        "perm.status" -> permStatus()
        "perm.request" -> withContext(Dispatchers.Main) { permRequest(a.getString("name")) }
        else -> throw IllegalArgumentException("Bilinmeyen işlem: $method")
    }

    private fun granted(p: String) = ContextCompat.checkSelfPermission(context, p) == PackageManager.PERMISSION_GRANTED

    private fun permStatus(): JSONObject {
        val o = JSONObject()
            .put("accessibility", DebaterService.enabled(context))
            .put("microphone", granted(Manifest.permission.RECORD_AUDIO))
            .put("battery", context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName))
        if (Build.VERSION.SDK_INT >= 33) o.put("notifications", granted(Manifest.permission.POST_NOTIFICATIONS))
        return o
    }

    private fun permRequest(name: String): Any? {
        when (name) {
            "accessibility" -> context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            "microphone" -> MainActivity.requestPermission(Manifest.permission.RECORD_AUDIO)
            "notifications" -> if (Build.VERSION.SDK_INT >= 33) MainActivity.requestPermission(Manifest.permission.POST_NOTIFICATIONS)
            "battery" -> runCatching {
                @Suppress("BatteryLife")
                context.startActivity(
                    Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
            else -> throw IllegalArgumentException("Bilinmeyen izin: $name")
        }
        return null
    }
}
