package ai.qai.debater

import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference

/**
 * Yerel taraftan sayfalara (ana pencere ve asistan paneli) olay gönderir. Sayfalar bunları bridge.js'deki
 * window.__dbEvent ile alır; Windows'taki ipc olaylarının Android karşılığıdır.
 */
object Hub {
    private val main = Handler(Looper.getMainLooper())
    private val views = mutableListOf<WeakReference<WebView>>()

    fun register(view: WebView) = synchronized(views) {
        views.removeAll { it.get() == null || it.get() === view }
        views += WeakReference(view)
    }

    fun unregister(view: WebView) = synchronized(views) { views.removeAll { it.get() == null || it.get() === view } }

    /** Tüm sayfalara. */
    fun emit(name: String, data: Any? = null) {
        val json = toJson(data)
        val targets = synchronized(views) { views.mapNotNull { it.get() } }
        targets.forEach { send(it, name, json) }
    }

    /** Yalnızca bir sayfaya (ör. akışlı HTTP parçaları isteği yapan sayfaya gider). */
    fun send(view: WebView?, name: String, json: String) {
        view ?: return
        val script = "window.__dbEvent && window.__dbEvent(${JSONObject.quote(name)}, ${JSONObject.quote(json)})"
        main.post { runCatching { view.evaluateJavascript(script, null) } }
    }

    fun toJson(data: Any?): String = when (data) {
        null, Unit -> "null"
        is JSONObject, is JSONArray -> data.toString()
        is Boolean, is Number -> data.toString()
        is Map<*, *> -> JSONObject(data).toString()
        else -> JSONObject.quote(data.toString())
    }
}
