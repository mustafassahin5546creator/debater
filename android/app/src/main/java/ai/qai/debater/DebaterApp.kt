package ai.qai.debater

import android.Manifest
import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat

class DebaterApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Prefs.init(this)
        if (BuildConfig.DEBUG) android.webkit.WebView.setWebContentsDebuggingEnabled(true)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_VOICE, "“Hey Debater” dinlemesi", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        nm.createNotificationChannel(NotificationChannel(CH_DOWNLOAD, "Model indirme", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
    }

    companion object {
        const val CH_VOICE = "voice"
        const val CH_DOWNLOAD = "download"

        /**
         * Ayarlara göre "Hey Debater" servisini açar ya da kapatır. Mikrofon servisi yalnızca uygulama öndeyken
         * başlatılabildiği için ana pencere açıldığında ve ayar değiştiğinde çağrılır.
         */
        fun applySettings(context: Context) {
            val accepted = Prefs.num("legal.version", 0.0) > 0
            val wake = Prefs.bool("voice.wake", true)
            val mic = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            if (accepted && wake && mic) VoiceService.start(context) else VoiceService.stop(context)
        }
    }
}
