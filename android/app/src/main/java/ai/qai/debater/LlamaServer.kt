package ai.qai.debater

import android.content.Context
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.ServerSocket
import java.util.concurrent.TimeUnit

/**
 * Telefonda çalışan model: llama.cpp'nin resmî Android derlemesindeki llama-server, APK'nın yerel kütüphane klasöründen
 * (libllama_server.so adıyla) çalıştırılır. OpenAI uyumlu adres verir; arayüz bulut yapay zekâyla aynı istemciyi kullanır.
 */
object LlamaServer {
    private val lock = Mutex()
    private var proc: Process? = null
    private var port = 0
    private var modelId = ""
    private var modelName = ""
    private var vision = false
    private val logLines = ArrayDeque<String>()

    private fun freePort(): Int = ServerSocket(0).use { it.localPort }

    suspend fun ensure(context: Context, id: String): JSONObject = lock.withLock {
        val m = Models.find(context, id) ?: throw IllegalArgumentException("Seçili model kütüphanede yok.")
        if (proc?.isAlive == true && modelId == id) return config()
        stopInternal()
        val libDir = context.applicationInfo.nativeLibraryDir
        val bin = File(libDir, "libllama_server.so")
        if (!bin.exists()) throw IllegalStateException("Bu telefonun işlemcisi (${Build.SUPPORTED_ABIS.firstOrNull()}) cihazda model çalıştırmayı desteklemiyor. Yapay zekâ bölümünden bulut sağlayıcı seç.")
        val main = m.files.first { !it.optional && it.kind == "model" }
        val mainFile = Models.file(context, main)
        if (mainFile.length() != main.size) throw IllegalStateException("${m.name} henüz indirilmedi. Modeller bölümünden indir.")
        val mm = m.files.firstOrNull { it.kind == "mmproj" }?.takeIf { Models.file(context, it).length() == it.size }
        port = freePort()
        val cores = Runtime.getRuntime().availableProcessors()
        val threads = (cores / 2).coerceIn(2, 4)
        val args = mutableListOf(
            bin.path, "-m", mainFile.path, "--host", "127.0.0.1", "--port", "$port", "-c", "4096", "-np", "1",
            "-t", "$threads", "-tb", "${cores.coerceAtMost(8)}", "--no-webui", "--reasoning", "off",
        )
        if (mm != null) args += listOf("--mmproj", Models.file(context, mm).path)
        val pb = ProcessBuilder(args).directory(File(libDir)).redirectErrorStream(true)
        pb.environment()["LD_LIBRARY_PATH"] = libDir
        synchronized(logLines) { logLines.clear() }
        val p = withContext(Dispatchers.IO) { pb.start() }
        proc = p
        Thread({
            runCatching {
                p.inputStream.bufferedReader().forEachLine { line ->
                    synchronized(logLines) {
                        logLines.addLast(line)
                        while (logLines.size > 200) logLines.removeFirst()
                    }
                }
            }
        }, "llama-log").start()
        modelId = id
        modelName = m.name
        vision = mm != null
        Hub.emit("llama:status", JSONObject().put("starting", true).put("modelId", id).put("name", m.name))
        try {
            waitHealthy(p)
        } catch (e: Exception) {
            stopInternal()
            throw e
        }
        Hub.emit("llama:status", status())
        config()
    }

    private suspend fun waitHealthy(p: Process) {
        val until = System.currentTimeMillis() + 240_000
        while (System.currentTimeMillis() < until) {
            if (!p.isAlive) throw IllegalStateException("Model başlatılamadı:\n" + log().let { arr -> (maxOf(0, arr.length() - 6) until arr.length()).joinToString("\n") { arr.getString(it) } })
            val ok = withContext(Dispatchers.IO) {
                runCatching {
                    val call = Net.http.newCall(Request.Builder().url("http://127.0.0.1:$port/health").build())
                    call.timeout().timeout(2, TimeUnit.SECONDS)
                    call.execute().use { it.isSuccessful }
                }.getOrDefault(false)
            }
            if (ok) return
            delay(500)
        }
        throw IllegalStateException("Model zamanında belleğe yüklenemedi.")
    }

    private fun config() = JSONObject().put("baseUrl", "http://127.0.0.1:$port/v1").put("model", modelId).put("name", modelName).put("vision", vision)

    fun status() = JSONObject().put("running", proc?.isAlive == true).put("modelId", modelId).put("name", modelName).put("accel", "işlemci").put("port", port)

    fun log(): JSONArray = synchronized(logLines) { JSONArray(logLines.toList()) }

    private fun stopInternal() {
        proc?.let { p ->
            p.destroy()
            runCatching { if (!p.waitFor(1500, TimeUnit.MILLISECONDS)) p.destroyForcibly() }
        }
        proc = null
        modelId = ""
    }

    suspend fun stop(): JSONObject {
        lock.withLock { stopInternal() }
        Hub.emit("llama:status", status())
        return status()
    }
}
