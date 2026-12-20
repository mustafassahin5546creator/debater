package ai.qai.debater

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Build
import android.webkit.ConsoleMessage
import android.webkit.WebSettings
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.util.Log
import java.io.ByteArrayInputStream
import java.io.IOException

/**
 * Ortak arayüzü (assets/www) https://appassets.androidplatform.net/assets/... adresinden sunar: ES modülleri ve
 * fetch() yerel dosyadan (file://) çalışmadığı için Windows'taki debater:// protokolünün karşılığıdır.
 */
object WebHost {
    const val HOST = "appassets.androidplatform.net"
    const val ORIGIN = "https://$HOST"

    private val TYPES = mapOf(
        "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "json" to "application/json",
        "png" to "image/png", "svg" to "image/svg+xml", "woff2" to "font/woff2", "txt" to "text/plain",
    )

    @SuppressLint("SetJavaScriptEnabled")
    fun setup(view: WebView, bridge: Bridge) {
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
            // Sistem karanlık modu sayfayı kendi başına karartmasın (siyah logo siyah zeminde kayboluyordu);
            // açık/koyu görünümü arayüzün kendi teması çiziyor.
            if (Build.VERSION.SDK_INT >= 33) isAlgorithmicDarkeningAllowed = false
            else if (Build.VERSION.SDK_INT >= 29) @Suppress("DEPRECATION") run { forceDark = WebSettings.FORCE_DARK_OFF }
        }
        if (Build.VERSION.SDK_INT >= 29) view.isForceDarkAllowed = false
        view.addJavascriptInterface(bridge, "DebaterAndroid")
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, req: WebResourceRequest): WebResourceResponse? {
                val url = req.url
                if (url.host != HOST) return null
                val path = url.path?.removePrefix("/assets/")?.takeIf { !it.contains("..") } ?: return null
                val ext = path.substringAfterLast('.', "")
                val type = TYPES[ext] ?: "application/octet-stream"
                return try {
                    val text = type.startsWith("text/") || type == "application/json"
                    WebResourceResponse(type, if (text) "utf-8" else null, v.context.assets.open(path)).apply {
                        responseHeaders = mapOf("Cache-Control" to "no-cache", "Access-Control-Allow-Origin" to "*")
                    }
                } catch (e: IOException) {
                    WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                }
            }

            override fun shouldOverrideUrlLoading(v: WebView, req: WebResourceRequest): Boolean {
                if (req.url.host == HOST) return false
                runCatching { v.context.startActivity(Intent(Intent.ACTION_VIEW, req.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                return true
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                Log.d("DebaterWeb", "${m.message()} (${m.sourceId()}:${m.lineNumber()})")
                return true
            }
        }
    }
}
