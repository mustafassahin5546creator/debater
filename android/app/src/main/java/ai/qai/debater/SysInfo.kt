package ai.qai.debater

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.StatFs
import org.json.JSONArray
import org.json.JSONObject

/** Model kütüphanesinin "bu telefonda çalışır mı?" hesabı için donanım bilgisi. */
object SysInfo {
    fun get(context: Context): JSONObject {
        val am = context.getSystemService(ActivityManager::class.java)
        val mi = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
        val free = runCatching { StatFs(Models.dir(context).path).availableBytes }.getOrDefault(0L)
        return JSONObject()
            .put("platform", "android")
            .put("os", "Android ${Build.VERSION.RELEASE}")
            .put("model", "${Build.MANUFACTURER} ${Build.MODEL}")
            .put("abi", Build.SUPPORTED_ABIS.firstOrNull() ?: "")
            .put("cores", Runtime.getRuntime().availableProcessors())
            .put("totalRam", mi.totalMem)
            .put("freeRam", mi.availMem)
            .put("freeDisk", free)
            .put("gpus", JSONArray())
    }
}
