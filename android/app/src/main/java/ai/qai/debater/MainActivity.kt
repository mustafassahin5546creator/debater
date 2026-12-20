package ai.qai.debater

import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.lang.ref.WeakReference

/** Ana pencere: karşılama, yasal onaylar, yapay zekâ ayarları, model kütüphanesi (ortak HTML arayüz). */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout

    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        DebaterApp.applySettings(this)
        Hub.emit("app:resume")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = WeakReference(this)
        root = FrameLayout(this).apply { setBackgroundColor(if (systemDark(this@MainActivity)) Color.BLACK else Color.WHITE) }
        web = WebView(this)
        WebHost.setup(web, Bridge(this, web))
        Hub.register(web)
        root.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        // Android 15+ uygulamayı kenardan kenara çizer: sistem çubukları ve klavye için boşluk bırakılır.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)
        val page = intent?.getStringExtra(EXTRA_PAGE).orEmpty()
        web.loadUrl("${WebHost.ORIGIN}/assets/www/index.html" + if (page.isNotEmpty()) "#$page" else "")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(EXTRA_PAGE)?.takeIf { it.isNotEmpty() }?.let { Hub.send(web, "main:navigate", org.json.JSONObject.quote(it)) }
    }

    /** Telefonun karanlık modu değişince ("Sistem" görünümü için) sayfaya haber verilir; etkinlik yeniden başlamaz. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        Hub.emit("app:systemTheme", JSONObject().put("dark", systemDark(this)))
    }

    /** Sayfanın seçili teması: kenarlardaki boşluklar ve durum/gezinme çubuğu simgeleri sayfayla aynı renge geçer. */
    @Suppress("DEPRECATION")
    private fun applyTheme(dark: Boolean) {
        val color = if (dark) Color.BLACK else Color.WHITE
        root.setBackgroundColor(color)
        window.setBackgroundDrawable(ColorDrawable(color))
        if (Build.VERSION.SDK_INT < 35) {
            window.statusBarColor = color
            window.navigationBarColor = color
        }
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        DebaterApp.applySettings(this)
        Hub.emit("app:resume")
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        Hub.unregister(web)
        web.destroy()
        if (current?.get() === this) current = null
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_PAGE = "page"
        private var current: WeakReference<MainActivity>? = null

        fun open(context: Context, page: String?) {
            context.startActivity(
                Intent(context, MainActivity::class.java)
                    .putExtra(EXTRA_PAGE, page.orEmpty())
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            )
        }

        fun close() {
            current?.get()?.let { a -> a.runOnUiThread { a.finishAndRemoveTask() } }
        }

        fun systemDark(context: Context) =
            context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

        fun pageTheme(dark: Boolean) {
            current?.get()?.let { a -> a.runOnUiThread { a.applyTheme(dark) } }
        }

        fun requestPermission(name: String) {
            val a = current?.get() ?: throw IllegalStateException("İzin istemek için Debater uygulaması açık olmalı.")
            a.runOnUiThread { a.permission.launch(name) }
        }
    }
}
