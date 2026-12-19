package ai.qai.debater

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.StatFs
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.coroutineContext

/**
 * Telefonda çalışan modeller: katalog (assets/www/data/models.json, "mobile" olanlar) ve Hugging Face'ten indirme.
 * Duraklat / devam / iptal / sil; aynı anda en fazla 2 indirme, kalanlar sırada bekler. Yarım dosya ".part" olarak
 * kalır ve Range isteğiyle kaldığı yerden sürer. Uygulama arka plandayken indirme ön plan servisiyle sürer.
 */
object Models {
    data class FileInfo(val name: String, val size: Long, val url: String, val kind: String, val optional: Boolean)
    data class Model(val id: String, val name: String, val files: List<FileInfo>)

    private class Job2(var state: String, var received: Long, var total: Long, val optional: Boolean) {
        var speed = 0.0
        var error = ""
        var job: Job? = null
        @Volatile var stopAs: String? = null // "paused" | "canceled"
    }

    private const val MAX_PARALLEL = 2
    private var catalog: List<Model>? = null
    private val jobs = ConcurrentHashMap<String, Job2>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun catalog(context: Context): List<Model> {
        catalog?.let { return it }
        val json = JSONObject(context.assets.open("www/data/models.json").bufferedReader().use { it.readText() })
        val arr = json.getJSONArray("models")
        val list = mutableListOf<Model>()
        for (i in 0 until arr.length()) {
            val m = arr.getJSONObject(i)
            val platforms = m.getJSONArray("platforms")
            if ((0 until platforms.length()).none { platforms.getString(it) == "mobile" }) continue
            val files = m.getJSONArray("files")
            list += Model(m.getString("id"), m.getString("name"), (0 until files.length()).map { j ->
                val f = files.getJSONObject(j)
                FileInfo(f.getString("name"), f.getLong("size"), f.getString("url"), f.getString("kind"), f.optBoolean("optional"))
            })
        }
        return list.also { catalog = it }
    }

    fun find(context: Context, id: String) = catalog(context).firstOrNull { it.id == id }

    fun dir(context: Context): File = File(context.getExternalFilesDir(null) ?: context.filesDir, "models").apply { mkdirs() }

    fun file(context: Context, f: FileInfo) = File(dir(context), f.name)

    private fun size(f: File) = if (f.exists()) f.length() else 0L

    private fun diskState(context: Context, m: Model): JSONObject? {
        val required = m.files.filter { !it.optional }
        val optional = m.files.filter { it.optional }
        val done = required.all { size(file(context, it)) == it.size }
        val optionalDone = optional.isNotEmpty() && optional.all { size(file(context, it)) == it.size }
        val total = required.sumOf { it.size }
        val received = required.sumOf { maxOf(size(file(context, it)), size(File(file(context, it).path + ".part"))) }
        return when {
            done -> JSONObject().put("state", "done").put("received", total).put("total", total).put("optionalDone", optionalDone)
            received > 0 -> JSONObject().put("state", "paused").put("received", received).put("total", total).put("optionalDone", optionalDone)
            else -> null
        }
    }

    private fun publicState(context: Context, id: String): JSONObject {
        jobs[id]?.let { j ->
            return JSONObject().put("state", j.state).put("received", j.received).put("total", j.total).put("speed", j.speed).put("error", j.error)
        }
        val m = find(context, id) ?: return JSONObject().put("state", "none")
        return diskState(context, m) ?: JSONObject().put("state", "none")
    }

    fun state(context: Context): JSONObject {
        val out = JSONObject()
        for (m in catalog(context)) {
            val s = publicState(context, m.id)
            if (s.optString("state") != "none") out.put(m.id, s)
        }
        return out
    }

    private fun broadcast(context: Context, id: String, finished: Boolean = false) {
        Hub.emit("models:progress", publicState(context, id).put("id", id).put("justFinished", finished))
    }

    fun enqueue(context: Context, id: String, optional: Boolean) {
        val m = find(context, id) ?: throw IllegalArgumentException("Bilinmeyen model")
        jobs[id]?.let { if (it.state == "downloading" || it.state == "queued") return }
        val disk = diskState(context, m)
        if (!optional && disk?.optString("state") == "done") return
        val need = m.files.filter { it.optional == optional }.sumOf { it.size - maxOf(size(file(context, it)), size(File(file(context, it).path + ".part"))) }
        val free = StatFs(dir(context).path).availableBytes
        if (free < need + 300_000_000L) throw IllegalStateException("Telefonda yeterli boş alan yok (${"%.1f".format(need / 1e9)} GB gerekiyor).")
        jobs[id] = Job2("queued", disk?.optLong("received") ?: 0L, disk?.optLong("total") ?: 0L, optional)
        broadcast(context, id)
        DownloadService.start(context)
        pump(context)
    }

    fun resume(context: Context, id: String) = enqueue(context, id, jobs[id]?.optional ?: false)

    @Synchronized
    private fun pump(context: Context) {
        val running = jobs.values.count { it.state == "downloading" }
        if (running >= MAX_PARALLEL) return
        val next = jobs.entries.firstOrNull { it.value.state == "queued" } ?: return
        val j = next.value
        j.state = "downloading"
        j.stopAs = null
        j.job = scope.launch { run(context.applicationContext, next.key, j) }
    }

    private suspend fun run(context: Context, id: String, j: Job2) {
        val m = find(context, id) ?: return
        val files = m.files.filter { it.optional == j.optional }
        j.total = files.sumOf { it.size }
        j.received = files.sumOf { maxOf(size(file(context, it)), minOf(size(File(file(context, it).path + ".part")), it.size)) }
        j.error = ""
        var windowBytes = 0L
        var windowStart = System.currentTimeMillis()
        var lastEmit = 0L
        broadcast(context, id)
        try {
            for (f in files) {
                val dest = file(context, f)
                if (size(dest) == f.size) continue
                val part = File(dest.path + ".part")
                var start = size(part)
                if (start > f.size) {
                    part.delete()
                    start = 0
                }
                val req = Request.Builder().url(f.url).apply { if (start > 0) header("Range", "bytes=$start-") }.build()
                val call = Net.http.newCall(req)
                call.execute().use { res ->
                    if (res.code == 416 && start == f.size) {
                        part.renameTo(dest)
                        return@use
                    }
                    if (!res.isSuccessful) throw IllegalStateException("İndirme başarısız (HTTP ${res.code})")
                    if (start > 0 && res.code != 206) start = 0
                    val body = res.body ?: throw IllegalStateException("Boş cevap")
                    FileOutputStream(part, start > 0).use { out ->
                        val input = body.byteStream()
                        val buf = ByteArray(256 * 1024)
                        var written = start
                        while (true) {
                            if (j.stopAs != null || !coroutineContext.isActive) {
                                call.cancel()
                                throw InterruptedException()
                            }
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            written += n
                            j.received += n
                            windowBytes += n
                            val now = System.currentTimeMillis()
                            if (now - windowStart >= 1000) {
                                j.speed = windowBytes * 1000.0 / (now - windowStart)
                                windowBytes = 0
                                windowStart = now
                            }
                            if (now - lastEmit > 500) {
                                lastEmit = now
                                broadcast(context, id)
                            }
                        }
                        if (written != f.size) throw IllegalStateException("İndirme yarıda kaldı; “Devam et” ile kaldığı yerden sürer.")
                    }
                    if (!part.renameTo(dest)) throw IllegalStateException("Dosya kaydedilemedi.")
                }
            }
            jobs.remove(id)
            broadcast(context, id, finished = true)
        } catch (e: Exception) {
            when (j.stopAs) {
                "canceled" -> {
                    files.forEach { File(file(context, it).path + ".part").delete() }
                    jobs.remove(id)
                }
                "paused" -> j.state = "paused"
                else -> {
                    j.state = "paused"
                    j.error = if (e is java.io.IOException) "İnternet bağlantısı koptu; “Devam et” ile kaldığı yerden sürer." else (e.message ?: "İndirme hatası")
                }
            }
            broadcast(context, id)
        } finally {
            j.speed = 0.0
            pump(context)
            if (jobs.values.none { it.state == "downloading" || it.state == "queued" }) DownloadService.stop(context)
        }
    }

    fun pause(id: String) {
        val j = jobs[id] ?: return
        if (j.state == "queued") j.state = "paused" else if (j.state == "downloading") j.stopAs = "paused"
    }

    fun cancel(context: Context, id: String) {
        val j = jobs[id]
        if (j?.state == "downloading") {
            j.stopAs = "canceled"
            return
        }
        jobs.remove(id)
        find(context, id)?.files?.forEach { File(file(context, it).path + ".part").delete() }
        broadcast(context, id)
    }

    suspend fun remove(context: Context, id: String) {
        if (LlamaServer.status().optString("modelId") == id) LlamaServer.stop()
        cancel(context, id)
        find(context, id)?.files?.forEach {
            file(context, it).delete()
            File(file(context, it).path + ".part").delete()
        }
        jobs.remove(id)
        broadcast(context, id)
    }

    fun activeCount() = jobs.values.count { it.state == "downloading" || it.state == "queued" }
}

/** İndirme sürerken uygulama arka planda da çalışsın diye bildirimde görünen kısa ömürlü servis. */
class DownloadService : Service() {
    companion object {
        private const val ID = 42

        fun start(context: Context) {
            runCatching { ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java)) }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, DownloadService::class.java))
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val n: Notification = NotificationCompat.Builder(this, DebaterApp.CH_DOWNLOAD)
            .setSmallIcon(R.drawable.ic_stat_debater)
            .setContentTitle("Model indiriliyor")
            .setContentText("İlerlemeyi Debater › Modeller bölümünde görebilirsin.")
            .setOngoing(true)
            .setSilent(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else startForeground(ID, n)
        if (Models.activeCount() == 0) stopSelf()
        return START_NOT_STICKY
    }
}
