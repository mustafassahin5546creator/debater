package ai.qai.debater.voice

import android.content.Context
import android.content.res.AssetManager
import ai.qai.debater.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import org.vosk.LibVosk
import org.vosk.LogLevel
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File
import kotlin.math.min

/** APK içindeki Vosk modellerini ilk açılışta uygulamanın özel klasörüne çıkarır ve birer kez yükler. */
object VoskModels {
    private val loaded = mutableMapOf<String, Model>()

    /** dir: "model-en" (uyandırma) ya da "model-tr" (komut ve evet/hayır). */
    @Synchronized
    fun load(context: Context, dir: String): Model {
        loaded[dir]?.let { return it }
        LibVosk.setLogLevel(LogLevel.WARNINGS)
        val target = File(context.noBackupFilesDir, dir)
        val marker = File(target, ".debater-version")
        val version = BuildConfig.VERSION_CODE.toString()
        if (!marker.exists() || marker.readText() != version) {
            target.deleteRecursively()
            copyAssets(context.assets, dir, target)
            marker.writeText(version)
        }
        return Model(target.absolutePath).also { loaded[dir] = it }
    }

    private fun copyAssets(assets: AssetManager, path: String, target: File) {
        val children = assets.list(path).orEmpty()
        if (children.isEmpty()) {
            target.parentFile?.mkdirs()
            assets.open(path).use { input -> target.outputStream().use { input.copyTo(it) } }
        } else {
            target.mkdirs()
            children.forEach { copyAssets(assets, "$path/$it", File(target, it)) }
        }
    }
}

/**
 * Tamamen cihaz içinde çalışan "Hey Debater" dedektörü (İngilizce küçük model; "debater" sözlüğünde var).
 * Küçük gramer: uyandırma ifadeleri + onlara benzeyen sıradan kelimeler, böylece "the data is better" gibi
 * konuşmalar Debater'ı uyandırmaz. Enerji kapısı: ortam sessizken çözücü çalışmaz, pil harcanmaz.
 * İfade konuşmanın başında olmalı (önünde en fazla bir kelime); sonrasında komut gelebilir.
 */
class WakeDetector(model: Model, sensitivity: String, private val onWake: () -> Unit) : MicStream.Consumer {
    private val recognizer = Recognizer(model, SAMPLE_RATE.toFloat(), GRAMMAR).apply { setWords(true) }
    private val minConfidence = when (sensitivity) { "low" -> 0.8; "high" -> 0.5; else -> 0.65 }
    private val stableChunks = when (sensitivity) { "low" -> 4; "high" -> 1; else -> 2 }
    private val floor = NoiseFloor()
    private val preRoll = ArrayDeque<ShortArray>()
    private var gateOpen = false
    private var quietChunks = 0
    private var lastPartial = ""
    private var samePartial = 0
    private var lastFire = 0L

    override fun onAudio(buffer: ShortArray, length: Int) {
        val rms = AudioMath.rms(buffer, length)
        val loud = rms > floor.threshold(2.2, 60.0)
        floor.update(rms)
        val chunk = buffer.copyOf(length)
        if (!gateOpen) {
            preRoll.addLast(chunk)
            while (preRoll.size > 5) preRoll.removeFirst()
            if (!loud) return
            gateOpen = true
            quietChunks = 0
            while (preRoll.isNotEmpty()) feed(preRoll.removeFirst())
            return
        }
        quietChunks = if (loud) 0 else quietChunks + 1
        feed(chunk)
        if (gateOpen && quietChunks >= 12) {
            check(JSONObject(recognizer.finalResult))
            reset()
            gateOpen = false
        }
    }

    private fun feed(chunk: ShortArray) {
        if (recognizer.acceptWaveForm(chunk, chunk.size)) {
            lastPartial = ""
            samePartial = 0
            check(JSONObject(recognizer.result))
        } else {
            val partial = JSONObject(recognizer.partialResult).optString("partial").trim()
            if (partial == lastPartial) samePartial++ else {
                lastPartial = partial
                samePartial = 0
            }
            if (partial.isNotEmpty() && samePartial >= stableChunks && hit(partial) >= 0) fire()
        }
    }

    private fun check(result: JSONObject) {
        val text = result.optString("text").trim()
        val i = hit(text)
        if (i < 0) return
        val words = result.optJSONArray("result") ?: return
        if (words.length() < i + 2) return
        val conf = min(words.getJSONObject(i).optDouble("conf", 0.0), words.getJSONObject(i + 1).optDouble("conf", 0.0))
        if (conf >= minConfidence) fire()
    }

    private fun fire() {
        reset()
        gateOpen = false
        val now = System.currentTimeMillis()
        if (now - lastFire < 2000) return
        lastFire = now
        onWake()
    }

    private fun reset() {
        recognizer.reset()
        lastPartial = ""
        samePartial = 0
    }

    fun close() = recognizer.close()

    companion object {
        val PHRASES = listOf("hey debater", "hi debater", "okay debater")
        private val DISTRACTORS = ("hey hi hello okay the a day date data later better beta debate debates baby today theater hater " +
            "waiter paper deeper maybe they there their weight eight potato detail dictator vader evader date her").split(' ')
        val GRAMMAR: String = JSONArray().apply {
            PHRASES.forEach { put(it) }
            DISTRACTORS.forEach { put(it) }
            put("[unk]")
        }.toString()

        /** İfade konuşmanın başında mı (önünde en fazla bir kelime)? Kelime indeksini döndürür, yoksa -1. */
        fun hit(text: String): Int {
            val w = text.trim().split(Regex("\\s+"))
            for (i in 0..minOf(1, w.size - 2)) if ("${w[i]} ${w[i + 1]}" in PHRASES) return i
            return -1
        }
    }
}

/** Vosk ile dinleme: evet/hayır (küçük gramer) ya da serbest komut (Türkçe model). Sessizlikte biter. */
class VoskListener(model: Model, grammar: String?, private val timeoutMs: Long, private val onPartial: (String) -> Unit, private val onDone: (String) -> Unit) : MicStream.Consumer {
    private val recognizer = if (grammar != null) Recognizer(model, SAMPLE_RATE.toFloat(), grammar) else Recognizer(model, SAMPLE_RATE.toFloat())
    private val floor = NoiseFloor()
    private val segments = mutableListOf<String>()
    private var partial = ""
    private val start = System.currentTimeMillis()
    private var lastVoice = start
    private var heard = false
    @Volatile
    private var finished = false
    private val yesNo = grammar != null

    override fun onAudio(buffer: ShortArray, length: Int) {
        if (finished) return
        val now = System.currentTimeMillis()
        val rms = AudioMath.rms(buffer, length)
        val loud = rms > floor.threshold(2.2, 60.0)
        floor.update(rms)
        if (loud) {
            heard = true
            lastVoice = now
        }
        if (recognizer.acceptWaveForm(buffer, length)) {
            val t = clean(JSONObject(recognizer.result).optString("text"))
            if (t.isNotEmpty()) segments += t
            partial = ""
            if (yesNo && t.isNotEmpty()) return finish()
        } else {
            val p = clean(JSONObject(recognizer.partialResult).optString("partial"))
            if (p.isNotEmpty() && p != partial) {
                partial = p
                onPartial((segments + p).joinToString(" "))
            }
        }
        val silence = now - lastVoice
        if (!heard && now - start > timeoutMs) return finish()
        if (heard && (silence > (if (yesNo) 900 else 1400) || now - start > 30_000)) {
            val t = clean(JSONObject(recognizer.finalResult).optString("text"))
            if (t.isNotEmpty()) segments += t
            partial = ""
            finish()
        }
    }

    private fun clean(t: String) = t.replace("[unk]", "").trim()

    private fun finish() {
        if (finished) return
        finished = true
        val text = (segments + partial).joinToString(" ").replace(Regex("\\s+"), " ").trim()
        recognizer.close()
        onDone(text)
    }

    fun cancel() {
        if (finished) return
        segments.clear()
        partial = ""
        finish()
    }

    companion object {
        val YES_NO: String = JSONArray().apply {
            listOf("evet", "hayır", "olur", "tamam", "yaz", "yok", "istemiyorum", "gerek yok", "aynen", "tabii", "lütfen", "boş ver", "kanıt", "kaynak", "dur", "kapat").forEach { put(it) }
            put("[unk]")
        }.toString()
    }
}
