package ai.qai.debater.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import ai.qai.debater.Prefs
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.util.Locale

/**
 * Debater'ın sesi. Doğal (Edge) ses seçiliyse MP3 indirilip çalınır; internet yoksa ya da servis cevap vermezse
 * aynı metin telefonun kendi sesiyle (TextToSpeech, Türkçe) okunur. speak() okuma bitince döner.
 */
object Speech {
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ttsReady = CompletableDeferred<Boolean>()
    private var player: MediaPlayer? = null
    private var done: CompletableDeferred<Unit>? = null

    private fun ensureTts(context: Context) {
        if (tts != null) return
        ttsReady = CompletableDeferred()
        tts = TextToSpeech(context.applicationContext) { status ->
            val engine = tts
            if (status == TextToSpeech.SUCCESS && engine != null) {
                engine.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        if (utteranceId == "last") done?.complete(Unit)
                    }
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        done?.complete(Unit)
                    }
                    override fun onStop(utteranceId: String?, interrupted: Boolean) {
                        done?.complete(Unit)
                    }
                })
                ttsReady.complete(true)
            } else ttsReady.complete(false)
        }
    }

    suspend fun speak(context: Context, text: String): Any? {
        stop()
        val clean = text.replace(Regex("https?://\\S+"), "").replace(Regex("[*_#`>]"), " ").replace(Regex("\\s+"), " ").trim()
        if (clean.isEmpty()) return null
        val voiceId = Prefs.str("voice.voiceId", "edge:tr-TR-EmelNeural")
        val rate = Prefs.num("voice.rate", 1.0).toFloat()
        val finished = CompletableDeferred<Unit>()
        done = finished
        if (voiceId.startsWith("edge:")) {
            val audio = withTimeoutOrNull(15_000) { runCatching { EdgeTts.synthesize(clean, voiceId.removePrefix("edge:"), rate, 1f) }.getOrNull() }
            if (audio != null && play(context, audio, finished)) {
                finished.await()
                return null
            }
        }
        withContext(Dispatchers.Main) { ensureTts(context) }
        if (!ttsReady.await()) return null
        withContext(Dispatchers.Main) {
            val engine = tts ?: return@withContext
            engine.language = Locale.forLanguageTag("tr-TR")
            engine.setSpeechRate(rate)
            val parts = clean.chunked(TextToSpeech.getMaxSpeechInputLength() - 100)
            parts.forEachIndexed { i, p ->
                engine.speak(p, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, if (i == parts.lastIndex) "last" else "p$i")
            }
        }
        withTimeoutOrNull(60_000) { finished.await() }
        return null
    }

    private suspend fun play(context: Context, audio: ByteArray, finished: CompletableDeferred<Unit>): Boolean = withContext(Dispatchers.Main) {
        val file = File(context.cacheDir, "debater-voice.mp3")
        withContext(Dispatchers.IO) { file.writeBytes(audio) }
        val mp = MediaPlayer()
        try {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            mp.setDataSource(file.absolutePath)
            mp.setOnCompletionListener {
                it.release()
                if (player === it) player = null
                finished.complete(Unit)
            }
            mp.setOnErrorListener { p, _, _ ->
                p.release()
                if (player === p) player = null
                finished.complete(Unit)
                true
            }
            mp.prepare()
            player = mp
            mp.start()
            true
        } catch (e: Exception) {
            mp.release()
            false
        }
    }

    fun stop(): Any? {
        main.post {
            player?.let { runCatching { it.stop() }; it.release() }
            player = null
            tts?.stop()
        }
        done?.complete(Unit)
        done = null
        return null
    }
}
