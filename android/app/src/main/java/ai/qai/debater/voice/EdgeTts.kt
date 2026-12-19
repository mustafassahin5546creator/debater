package ai.qai.debater.voice

import ai.qai.debater.Net
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.roundToInt

/**
 * Microsoft Edge'in ücretsiz "Sesli Oku" sinir ağı sesleri (ör. tr-TR-EmelNeural). Sonuç MP3 baytlarıdır.
 * Resmî bir API değildir; protokol edge-tts projesiyle aynıdır.
 */
object EdgeTts {
    private const val CHROMIUM_FULL = "143.0.3650.75"
    private const val CHROMIUM_MAJOR = "143"
    private const val WSS = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1"
    private const val MAX_BYTES = 3_500

    @Volatile
    private var clockSkewSeconds = 0L

    private class ClockSkew(val seconds: Long) : IOException("clock skew")

    suspend fun synthesize(text: String, voice: String, rate: Float, pitch: Float): ByteArray {
        val out = ByteArrayOutputStream()
        for (part in split(escapeXml(clean(text)))) {
            val audio = try {
                request(part, voice, rate, pitch)
            } catch (e: ClockSkew) {
                clockSkewSeconds += e.seconds
                request(part, voice, rate, pitch)
            }
            out.write(audio)
        }
        if (out.size() == 0) throw IOException("Edge sesi boş döndü")
        return out.toByteArray()
    }

    fun fullVoiceName(shortName: String): String {
        val m = Regex("^([a-z]{2,})-([A-Z]{2,})-(.+Neural)$").find(shortName) ?: return shortName
        var region = m.groupValues[2]
        var name = m.groupValues[3]
        val dash = name.indexOf('-')
        if (dash != -1) {
            region = "$region-${name.substring(0, dash)}"
            name = name.substring(dash + 1)
        }
        return "Microsoft Server Speech Text to Speech Voice (${m.groupValues[1]}-$region, $name)"
    }

    private suspend fun request(escapedText: String, voice: String, rate: Float, pitch: Float): ByteArray =
        suspendCancellableCoroutine { cont ->
            val now = System.currentTimeMillis() / 1000 + clockSkewSeconds
            val url = "$WSS?TrustedClientToken=${EdgeToken.TRUSTED_CLIENT_TOKEN}&ConnectionId=${uuid()}" +
                "&Sec-MS-GEC=${EdgeToken.generate(now)}&Sec-MS-GEC-Version=2-$CHROMIUM_FULL"
            val request = Request.Builder().url(url)
                .header("Pragma", "no-cache")
                .header("Cache-Control", "no-cache")
                .header("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold")
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) " +
                        "Chrome/$CHROMIUM_MAJOR.0.0.0 Safari/537.36 Edg/$CHROMIUM_MAJOR.0.0.0",
                )
                .header("Accept-Language", "en-US,en;q=0.9")
                .header("Cookie", "muid=${uuid().uppercase()};")
                .build()
            val audio = ByteArrayOutputStream()
            val listener = object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    webSocket.send(
                        "X-Timestamp:${jsDate()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n" +
                            "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"false\"," +
                            "\"wordBoundaryEnabled\":\"false\"},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}\r\n",
                    )
                    webSocket.send(
                        "X-RequestId:${uuid()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${jsDate()}Z\r\nPath:ssml\r\n\r\n" +
                            "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
                            "<voice name='${fullVoiceName(voice)}'><prosody pitch='${signed((pitch - 1f) * 40f)}Hz' " +
                            "rate='${signed((rate - 1f) * 100f)}%' volume='+0%'>$escapedText</prosody></voice></speak>",
                    )
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    if ("Path:turn.end" in text) {
                        webSocket.close(1000, null)
                        if (!cont.isActive) return
                        if (audio.size() > 0) cont.resume(audio.toByteArray()) else cont.resumeWithException(IOException("Edge ses vermedi"))
                    }
                }

                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    val data = bytes.toByteArray()
                    if (data.size < 2) return
                    val headerLength = ((data[0].toInt() and 0xFF) shl 8) or (data[1].toInt() and 0xFF)
                    if (2 + headerLength > data.size) return
                    val headers = String(data, 2, headerLength, Charsets.UTF_8).split("\r\n")
                    if ("Path:audio" in headers && "Content-Type:audio/mpeg" in headers) {
                        audio.write(data, 2 + headerLength, data.size - 2 - headerLength)
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    if (!cont.isActive) return
                    val serverDate = response?.takeIf { it.code == 403 }?.header("Date")?.let { parseHttpDate(it) }
                    if (serverDate != null) {
                        cont.resumeWithException(ClockSkew(serverDate - System.currentTimeMillis() / 1000 - clockSkewSeconds))
                    } else {
                        cont.resumeWithException(IOException("Edge bağlantı hatası: ${response?.code ?: t.message}", t))
                    }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (cont.isActive) cont.resumeWithException(IOException("Edge bağlantısı kapandı ($code)"))
                }
            }
            val socket = Net.http.newWebSocket(request, listener)
            cont.invokeOnCancellation { socket.cancel() }
        }

    private fun uuid() = UUID.randomUUID().toString().replace("-", "")

    private fun signed(value: Float): String {
        val v = value.roundToInt()
        return if (v >= 0) "+$v" else "$v"
    }

    private fun jsDate(): String = SimpleDateFormat("EEE MMM dd yyyy HH:mm:ss 'GMT+0000 (Coordinated Universal Time)'", Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }
        .format(Date())

    private fun parseHttpDate(value: String): Long? = runCatching {
        SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.US).parse(value)!!.time / 1000
    }.getOrNull()

    /** Servisin kabul etmediği kontrol karakterlerini boşluğa çevirir. */
    private fun clean(text: String) = buildString {
        for (ch in text) {
            val c = ch.code
            append(if (c in 0..8 || c in 11..12 || c in 14..31) ' ' else ch)
        }
    }

    private fun escapeXml(text: String) = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    /** Uzun metni boşluklardan, istek başına sınırı aşmayacak parçalara böler. */
    private fun split(text: String): List<String> {
        val parts = mutableListOf<String>()
        var rest = text.trim()
        while (rest.toByteArray().size > MAX_BYTES) {
            var cut = MAX_BYTES / 2
            val window = rest.substring(0, minOf(rest.length, MAX_BYTES / 2))
            val space = maxOf(window.lastIndexOf(". "), window.lastIndexOf(' '))
            if (space > 0) cut = space + 1
            var piece = rest.substring(0, cut)
            val amp = piece.lastIndexOf('&')
            if (amp > 0 && piece.indexOf(';', amp) == -1) piece = piece.substring(0, amp)
            parts += piece.trim()
            rest = rest.substring(piece.length).trim()
        }
        if (rest.isNotEmpty()) parts += rest
        return parts
    }
}
