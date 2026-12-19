package ai.qai.debater

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import ai.qai.debater.voice.MicStream
import ai.qai.debater.voice.SystemStt
import ai.qai.debater.voice.VoskListener
import ai.qai.debater.voice.VoskModels
import ai.qai.debater.voice.WakeDetector
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * "Hey Debater" dinlemesi: bildirimde görünen ön plan servisi. Uyandırma ifadesi tamamen cihazda (Vosk) algılanır;
 * ses kaydedilmez. Panel açıkken komut ve evet/hayır dinlemesi de bu servisin mikrofonuyla yapılır.
 */
class VoiceService : Service() {

    companion object {
        private const val NOTIFICATION_ID = 41
        private const val ACTION_OPEN = "ai.qai.debater.OPEN_PANEL"
        private const val ACTION_STOP = "ai.qai.debater.STOP_VOICE"

        @Volatile
        private var instance: VoiceService? = null

        fun start(context: Context) {
            if (instance != null) return
            runCatching { ContextCompat.startForegroundService(context, Intent(context, VoiceService::class.java)) }
        }

        fun stop(context: Context) {
            if (instance == null) return
            context.stopService(Intent(context, VoiceService::class.java))
        }

        suspend fun listen(mode: String, timeoutMs: Long): String {
            val s = instance ?: throw IllegalStateException("Sesli komut için Debater uygulamasında “Hey Debater” dinlemesini aç (mikrofon izni gerekir).")
            return s.listen(mode, timeoutMs)
        }

        fun cancelListen(): Any? {
            instance?.cancelCurrent()
            return null
        }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val mic = MicStream { msg -> Hub.emit("voice:state", JSONObject().put("state", "error").put("error", msg)) }
    private var wake: WakeDetector? = null
    private val listenLock = Mutex()
    private var cancel: (() -> Unit)? = null
    private val tone by lazy { runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 70) }.getOrNull() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        val n = notification()
        if (Build.VERSION.SDK_INT >= 30) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(NOTIFICATION_ID, n)
        scope.launch {
            try {
                val model = VoskModels.load(this@VoiceService, "model-en")
                wake = WakeDetector(model, Prefs.str("voice.sensitivity", "normal")) { onWake() }
                mic.setConsumer(wake)
                if (!mic.start()) Hub.emit("voice:state", JSONObject().put("state", "error").put("error", "Mikrofon açılamadı."))
                // Türkçe model arka planda hazırlanır: ilk "evet/hayır" beklemesin.
                VoskModels.load(this@VoiceService, "model-tr")
            } catch (e: Exception) {
                Hub.emit("voice:state", JSONObject().put("state", "error").put("error", e.message ?: "Ses modeli yüklenemedi."))
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_OPEN -> DebaterService.instance?.show(focus = false, open = true)
            ACTION_STOP -> {
                Prefs.update(JSONObject().put("voice", JSONObject().put("wake", false)))
                Hub.emit("settings:changed", Prefs.settings())
                stopSelf()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        instance = null
        cancelCurrent()
        mic.stop()
        wake?.close()
        tone?.release()
        scope.cancel()
        super.onDestroy()
    }

    private fun onWake() {
        tone?.startTone(ToneGenerator.TONE_PROP_BEEP2, 160)
        val panel = DebaterService.instance
        if (panel == null) {
            Hub.emit("voice:state", JSONObject().put("state", "error").put("error", "Panel için erişilebilirlik servisini aç."))
            return
        }
        panel.show(focus = false)
        Hub.emit("voice:wake")
    }

    private fun cancelCurrent() {
        cancel?.invoke()
    }

    private suspend fun listen(mode: String, timeoutMs: Long): String = listenLock.withLock {
        Hub.emit("voice:state", JSONObject().put("state", "listening").put("partial", ""))
        val partial: (String) -> Unit = { p -> Hub.emit("voice:state", JSONObject().put("state", "listening").put("partial", p)) }
        val stt = Prefs.str("voice.stt", "auto")
        val text = if (mode == "yesno" || stt == "offline") {
            vosk(if (mode == "yesno") VoskListener.YES_NO else null, timeoutMs, partial)
        } else {
            system(timeoutMs, partial) ?: vosk(null, timeoutMs, partial)
        }
        Hub.emit("voice:state", JSONObject().put("state", "waiting"))
        text
    }

    /** Vosk (Türkçe) ile mikrofon akışından dinler; bitince uyandırma dedektörüne geri döner. */
    private suspend fun vosk(grammar: String?, timeoutMs: Long, partial: (String) -> Unit): String {
        val model = VoskModels.load(this, "model-tr")
        val result = CompletableDeferred<String>()
        val listener = VoskListener(model, grammar, timeoutMs, partial) { result.complete(it) }
        cancel = { listener.cancel() }
        if (!mic.isRunning && !mic.start()) return ""
        mic.setConsumer(listener)
        return try {
            result.await()
        } finally {
            cancel = null
            mic.setConsumer(wake)
        }
    }

    /** Sistem tanıyıcısı (Google vb.) mikrofonu kendi alır: bu sürede uyandırma dinlemesi durur. Başarısızsa null. */
    private suspend fun system(timeoutMs: Long, partial: (String) -> Unit): String? {
        mic.setConsumer(null)
        mic.stop()
        val result = CompletableDeferred<SystemStt.Result>()
        val stt = withContext(Dispatchers.Main) { SystemStt(this@VoiceService).also { it.start(timeoutMs, partial) { r -> result.complete(r) } } }
        cancel = { stt.cancel() }
        val r = try {
            result.await()
        } finally {
            cancel = null
            mic.setConsumer(wake)
            mic.start()
        }
        return when (r) {
            is SystemStt.Result.Text -> r.text
            is SystemStt.Result.Silence -> ""
            is SystemStt.Result.Failed -> null
        }
    }

    private fun notification(): Notification {
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = PendingIntent.getService(this, 1, Intent(this, VoiceService::class.java).setAction(ACTION_OPEN), flags)
        val stop = PendingIntent.getService(this, 2, Intent(this, VoiceService::class.java).setAction(ACTION_STOP), flags)
        val app = PendingIntent.getActivity(this, 3, Intent(this, MainActivity::class.java), flags)
        return NotificationCompat.Builder(this, DebaterApp.CH_VOICE)
            .setSmallIcon(R.drawable.ic_stat_debater)
            .setContentTitle("Debater dinliyor")
            .setContentText("Tartışırken “Hey Debater” de. Ses kaydedilmez.")
            .setContentIntent(app)
            .addAction(0, "Paneli aç", open)
            .addAction(0, "Dinlemeyi kapat", stop)
            .setOngoing(true)
            .setSilent(true)
            .build()
    }
}
