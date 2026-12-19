package ai.qai.debater

import okhttp3.Call
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStreamReader
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Arayüzün ağ istekleri (yapay zekâ, kanıt araması, bağlantı denetimi) buradan gider. API anahtarı yalnızca burada ve
 * yalnızca kendi hizmetinin adresine eklenir: arayüz ele geçirilse bile anahtar başka bir yere gönderilemez.
 */
object Net {
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    private const val UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 Debater/1.0"
    private val calls = ConcurrentHashMap<String, Call>()

    private val DEFAULT_BASES = mapOf(
        "openai" to "https://api.openai.com",
        "anthropic" to "https://api.anthropic.com",
        "gemini" to "https://generativelanguage.googleapis.com",
        "groq" to "https://api.groq.com",
        "openrouter" to "https://openrouter.ai",
        "xai" to "https://api.x.ai",
        "deepseek" to "https://api.deepseek.com",
        "mistral" to "https://api.mistral.ai",
        "cerebras" to "https://api.cerebras.ai",
        "ollama" to "http://localhost:11434",
        "lmstudio" to "http://localhost:1234",
    )
    private val SEARCH_HOSTS = mapOf("search.brave" to "api.search.brave.com", "search.tavily" to "api.tavily.com", "search.serper" to "google.serper.dev")

    private fun origin(url: String): String? = url.toHttpUrlOrNull()?.let { "${it.scheme}://${it.host}:${it.port}" }

    private fun keyAllowed(secret: String, url: String): Boolean {
        val u = url.toHttpUrlOrNull() ?: return false
        if (secret.startsWith("search.")) return u.host == SEARCH_HOSTS[secret]
        if (secret.startsWith("ai.")) {
            val id = secret.removePrefix("ai.")
            val configured = if (Prefs.str("ai.provider", "gemini") == id) Prefs.str("ai.baseUrl", "") else ""
            val base = configured.ifEmpty { DEFAULT_BASES[id] ?: return false }
            return origin(base) == origin(url)
        }
        return false
    }

    private fun build(a: JSONObject): Request {
        val url = a.getString("url")
        require(url.startsWith("http://") || url.startsWith("https://")) { "Yalnızca http(s) adresleri" }
        val b = Request.Builder().url(url).header("User-Agent", UA)
        a.optJSONObject("headers")?.let { h -> h.keys().forEach { k -> b.header(k, h.getString(k)) } }
        a.optJSONObject("auth")?.let { auth ->
            val name = auth.optString("secret")
            if (name.isNotEmpty()) {
                val key = Prefs.secret(name)
                if (key.isNotEmpty()) {
                    require(keyAllowed(name, url)) { "Bu anahtar yalnızca kendi hizmetinin adresine gönderilebilir." }
                    when (auth.optString("type")) {
                        "anthropic" -> b.header("x-api-key", key)
                        "header" -> b.header(auth.getString("name"), key)
                        else -> b.header("Authorization", "Bearer $key")
                    }
                } else if (!auth.optBoolean("optional")) {
                    throw IllegalStateException("NO_KEY: $name")
                }
            }
        }
        val body = if (a.has("body") && !a.isNull("body")) a.getString("body") else null
        val method = a.optString("method").ifEmpty { if (body != null) "POST" else "GET" }
        val type = a.optJSONObject("headers")?.optString("content-type")?.ifEmpty { null } ?: "application/json"
        b.method(method, body?.toRequestBody(type.toMediaTypeOrNull()))
        return b.build()
    }

    /** Akışlı istek: cevap parçaları geldikçe onChunk çağrılır. Dönüş: { status }. */
    fun start(a: JSONObject, onChunk: (String) -> Unit): JSONObject {
        val id = a.getString("id")
        val call = http.newCall(build(a))
        call.timeout().timeout(a.optLong("timeoutMs", 120_000), TimeUnit.MILLISECONDS)
        calls[id] = call
        try {
            call.execute().use { res ->
                val body = res.body ?: return JSONObject().put("status", res.code)
                InputStreamReader(body.byteStream(), Charsets.UTF_8).use { reader ->
                    val buf = CharArray(4096)
                    while (true) {
                        val n = reader.read(buf)
                        if (n < 0) break
                        if (n > 0) onChunk(String(buf, 0, n))
                    }
                }
                return JSONObject().put("status", res.code)
            }
        } catch (e: Exception) {
            if (call.isCanceled()) return JSONObject().put("status", 0).put("aborted", true)
            throw e
        } finally {
            calls.remove(id)
        }
    }

    fun abort(id: String) {
        calls.remove(id)?.cancel()
    }

    fun request(a: JSONObject): JSONObject {
        val call = http.newCall(build(a))
        call.timeout().timeout(a.optLong("timeoutMs", 20_000), TimeUnit.MILLISECONDS)
        call.execute().use { res ->
            return JSONObject().put("status", res.code).put("text", res.body?.string() ?: "").put("url", res.request.url.toString())
        }
    }

    /** Kaynak bağlantıları gerçekten açılıyor mu? 404/410/5xx ve ulaşılamayan adresler elenir. */
    fun check(a: JSONObject): JSONObject {
        val urls = a.optJSONArray("urls") ?: JSONArray()
        val timeout = a.optLong("timeoutMs", 6000)
        val results = JSONArray()
        val threads = (0 until minOf(urls.length(), 15)).map { i ->
            val url = urls.getString(i)
            val slot = JSONObject().put("url", url).put("ok", false).put("status", 0)
            results.put(slot)
            Thread {
                runCatching {
                    fun hit(method: String): Int {
                        val req = Request.Builder().url(url).header("User-Agent", UA).apply {
                            if (method == "GET") header("Range", "bytes=0-0")
                        }.method(method, null).build()
                        val call = http.newCall(req)
                        call.timeout().timeout(timeout, TimeUnit.MILLISECONDS)
                        return call.execute().use { it.code }
                    }
                    var code = hit("HEAD")
                    if (code == 400 || code == 405 || code == 501) code = hit("GET")
                    slot.put("status", code).put("ok", code < 400 || code in listOf(401, 403, 429, 999))
                }
            }.also { it.start() }
        }
        threads.forEach { it.join(timeout + 3000) }
        return JSONObject().put("results", results)
    }
}
