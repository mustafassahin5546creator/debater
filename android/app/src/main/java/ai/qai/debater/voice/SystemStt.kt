package ai.qai.debater.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/**
 * Telefonun sistem ses tanıyıcısı (çoğu telefonda Google): Türkçede en yüksek doğruluk. Kısa bir duraksamada cümle
 * biter sayılır; her sonuçtan sonra dinleme yeniden başlatılır ve kullanıcı konuşmaya devam ederse parçalar
 * birleştirilir. (Gary'nin AndroidSpeechInput'undan uyarlandı.) Ana iş parçacığında çağrılmalı.
 */
class SystemStt(private val context: Context, private val language: String = "tr-TR", private val pauseMs: Long = 1200) {
    sealed interface Result {
        data class Text(val text: String) : Result
        data object Silence : Result
        data class Failed(val message: String) : Result
    }

    private val main = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var callback: ((Result) -> Unit)? = null
    private var onPartial: ((String) -> Unit)? = null
    private var heardSpeech = false
    private val heard = mutableListOf<String>()
    private val noSpeech = Runnable { if (!heardSpeech) finishHeard() }
    private val hardLimit = Runnable { finishHeard() }

    fun start(waitMs: Long, partial: (String) -> Unit, done: (Result) -> Unit) {
        callback = done
        onPartial = partial
        heard.clear()
        if (!SpeechRecognizer.isRecognitionAvailable(context)) return finish(Result.Failed("Telefonda ses tanıma servisi yok."))
        val rec = try {
            SpeechRecognizer.createSpeechRecognizer(context)
        } catch (e: Exception) {
            return finish(Result.Failed("Ses tanıma servisi açılamadı."))
        }
        recognizer = rec
        rec.setRecognitionListener(listener)
        main.postDelayed(hardLimit, waitMs + 60_000)
        listen(waitMs)
    }

    private fun listen(waitMs: Long) {
        val rec = recognizer ?: return
        heardSpeech = false
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, pauseMs)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, pauseMs)
        }
        main.removeCallbacks(noSpeech)
        main.postDelayed(noSpeech, waitMs)
        try {
            rec.startListening(intent)
        } catch (e: Exception) {
            if (heard.isNotEmpty()) finishHeard() else finish(Result.Failed("Ses tanıma başlatılamadı."))
        }
    }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {
            heardSpeech = true
            main.removeCallbacks(noSpeech)
        }
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onError(error: Int) {
            if (heard.isNotEmpty()) return finishHeard()
            finish(
                when (error) {
                    SpeechRecognizer.ERROR_SPEECH_TIMEOUT, SpeechRecognizer.ERROR_NO_MATCH -> Result.Silence
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> Result.Failed("Sistem ses tanıyıcısı mikrofona erişemedi.")
                    else -> Result.Failed("Sistem ses tanıma hatası (kod $error).")
                },
            )
        }
        override fun onResults(results: Bundle?) {
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
            if (text.isNotEmpty()) heard += text
            if (heard.isEmpty()) return finish(Result.Silence)
            onPartial?.invoke(heard.joinToString(" "))
            // Kullanıcı yalnızca duraksamış olabilir: biraz daha dinle, konuşursa devamını ekle.
            main.post { if (callback != null) listen(pauseMs) }
        }
        override fun onPartialResults(partialResults: Bundle?) {
            partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                ?.takeIf { it.isNotBlank() }?.let { onPartial?.invoke((heard + it).joinToString(" ")) }
        }
        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    private fun finishHeard() = finish(if (heard.isEmpty()) Result.Silence else Result.Text(heard.joinToString(" ")))

    private fun finish(result: Result) {
        main.removeCallbacks(noSpeech)
        main.removeCallbacks(hardLimit)
        val cb = callback ?: return
        callback = null
        release()
        cb(result)
    }

    fun cancel() {
        main.removeCallbacks(noSpeech)
        main.removeCallbacks(hardLimit)
        val cb = callback
        callback = null
        release()
        cb?.invoke(Result.Silence)
    }

    private fun release() {
        val rec = recognizer ?: return
        recognizer = null
        runCatching { rec.cancel() }
        main.post { runCatching { rec.destroy() } }
    }
}
