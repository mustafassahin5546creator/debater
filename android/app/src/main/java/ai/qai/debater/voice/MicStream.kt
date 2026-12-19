package ai.qai.debater.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import kotlin.math.max
import kotlin.math.sqrt

const val SAMPLE_RATE = 16_000

/** 100 ms'lik parçalar: uyandırma ifadesi ve konuşma sonu algılaması için yeterince ince. */
const val CHUNK_SAMPLES = SAMPLE_RATE / 10

/**
 * Tek bir AudioRecord'u yönetir ve her 100 ms'lik ses parçasını o an etkin olan tüketiciye verir (uyandırma
 * dedektörü ya da Vosk dinleyicisi). Ses hiçbir yere kaydedilmez. (Gary'nin MicStream'inden uyarlandı.)
 */
class MicStream(private val onFailure: (String) -> Unit) {

    fun interface Consumer {
        fun onAudio(buffer: ShortArray, length: Int)
    }

    private val lock = Any()
    private var consumer: Consumer? = null
    private var record: AudioRecord? = null
    private var thread: Thread? = null

    @Volatile
    var isRunning = false
        private set

    fun setConsumer(next: Consumer?) {
        synchronized(lock) { consumer = next }
    }

    @SuppressLint("MissingPermission") // izin, servis başlamadan önce arayüzde alınır
    fun start(): Boolean {
        if (isRunning) return true
        val minBuffer = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (minBuffer <= 0) return false
        val rec = try {
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(minBuffer, SAMPLE_RATE * 2))
        } catch (e: Exception) {
            return false
        }
        if (rec.state != AudioRecord.STATE_INITIALIZED) {
            rec.release()
            return false
        }
        try {
            rec.startRecording()
        } catch (e: Exception) {
            rec.release()
            return false
        }
        record = rec
        isRunning = true
        thread = Thread({ loop(rec) }, "debater-mic").also { it.start() }
        return true
    }

    private fun loop(rec: AudioRecord) {
        val buffer = ShortArray(CHUNK_SAMPLES)
        var filled = 0
        while (isRunning) {
            val n = rec.read(buffer, filled, buffer.size - filled)
            if (n < 0) {
                if (isRunning) onFailure("Mikrofondan ses okunamadı (kod $n).")
                break
            }
            filled += n
            if (filled < buffer.size) continue
            filled = 0
            synchronized(lock) {
                try {
                    consumer?.onAudio(buffer, buffer.size)
                } catch (e: Exception) {
                    consumer = null
                    onFailure("Ses işlenirken hata: ${e.message}")
                }
            }
        }
    }

    fun stop() {
        if (!isRunning && record == null) return
        isRunning = false
        val rec = record
        record = null
        runCatching { rec?.stop() }
        thread?.join(400)
        thread = null
        rec?.release()
    }
}

object AudioMath {
    fun rms(buf: ShortArray, len: Int): Double {
        var s = 0.0
        for (i in 0 until len) s += buf[i].toDouble() * buf[i]
        return sqrt(s / max(1, len))
    }
}

/** Ortam gürültüsünün yavaşça izlenen tabanı; konuşma bunun belirgin üstünde sayılır. */
class NoiseFloor(private var value: Double = 200.0) {
    fun update(level: Double) {
        value = if (level < value) value * 0.7 + level * 0.3 else value * 0.995 + level * 0.005
        value = value.coerceIn(5.0, 8000.0)
    }

    fun threshold(factor: Double, minimum: Double) = max(value * factor, minimum)
}
