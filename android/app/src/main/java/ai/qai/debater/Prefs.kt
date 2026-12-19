package ai.qai.debater

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

/**
 * Ayarlar (yalnızca kullanıcının değiştirdikleri, JSON) ve şifreli gizli bilgiler (API anahtarları). Varsayılanlar
 * arayüzdeki defaults.js'de; yerel tarafın ihtiyaç duyduğu birkaç ayar burada aynı varsayılanla okunur.
 * Anahtarlar Android Keystore ile şifrelenir ve arayüze hiçbir zaman açık hâlde gönderilmez.
 */
object Prefs {
    private lateinit var sp: SharedPreferences
    private val NAME = Regex("^(ai|search|stt)\\.[a-z0-9_-]+$", RegexOption.IGNORE_CASE)

    fun init(context: Context) {
        sp = context.getSharedPreferences("debater", Context.MODE_PRIVATE)
    }

    @Synchronized
    fun settings(): JSONObject = runCatching { JSONObject(sp.getString("settings", "{}") ?: "{}") }.getOrDefault(JSONObject())

    @Synchronized
    fun update(patch: JSONObject): JSONObject {
        val merged = merge(settings(), patch)
        sp.edit().putString("settings", merged.toString()).apply()
        return merged
    }

    private fun merge(base: JSONObject, patch: JSONObject): JSONObject {
        val keys = patch.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val v = patch.get(k)
            val old = base.optJSONObject(k)
            if (v is JSONObject && old != null) base.put(k, merge(old, v)) else base.put(k, v)
        }
        return base
    }

    private fun at(path: String): Any? {
        var cur: Any? = settings()
        for (k in path.split('.')) cur = (cur as? JSONObject)?.opt(k) ?: return null
        return if (cur == JSONObject.NULL) null else cur
    }

    fun bool(path: String, def: Boolean) = at(path) as? Boolean ?: def
    fun str(path: String, def: String) = (at(path) as? String)?.takeIf { it.isNotEmpty() } ?: def
    fun num(path: String, def: Double) = (at(path) as? Number)?.toDouble() ?: def

    // ------------------------------------------------------------ gizli bilgiler

    fun secret(name: String): String = SecureStore.decrypt(sp.getString("secret.$name", null))

    @Synchronized
    fun setSecret(name: String, value: String): JSONObject {
        require(NAME.matches(name)) { "Geçersiz anahtar adı" }
        val e = sp.edit()
        if (value.isBlank()) e.remove("secret.$name") else e.putString("secret.$name", SecureStore.encrypt(value.trim()))
        e.commit()
        return publicSecrets()
    }

    /** Arayüze giden özet: anahtarın kendisi değil, yalnızca son 4 karakteri. */
    fun publicSecrets(): JSONObject {
        val out = JSONObject()
        for (key in sp.all.keys) {
            if (!key.startsWith("secret.")) continue
            val v = SecureStore.decrypt(sp.getString(key, null))
            if (v.isNotEmpty()) out.put(key.removePrefix("secret."), "••••" + v.takeLast(4))
        }
        return out
    }
}
