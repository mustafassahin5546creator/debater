package ai.qai.debater

import android.accessibilityservice.AccessibilityButtonController
import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.view.Display
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.annotation.RequiresApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Debater'ın erişilebilirlik servisi:
 *  - Asistan panelini (overlay.html) diğer uygulamaların üzerinde, ekranın altında gösterir.
 *  - Yalnızca kullanıcı istediğinde ekrandaki uygulamanın yazılarını konumlarıyla okur (gerekirse ekran görüntüsü alır).
 *  - Takip modunda o uygulamadaki değişiklikleri fark edip panele yeni ekranı gönderir.
 * Hiçbir tuşa basmaz, hiçbir şey göndermez, şifre alanlarını okumaz.
 */
class DebaterService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: DebaterService? = null
            private set

        fun enabled(context: Context): Boolean {
            val list = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
            val me = ComponentName(context, DebaterService::class.java)
            return list.split(':').any { ComponentName.unflattenFromString(it) == me }
        }

        private val URL_IDS = listOf("url_bar", "url_field", "mozac_browser_toolbar_url_view", "location_bar_edit_text", "search_box_text", "url")
    }

    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var wm: WindowManager
    private var web: WebView? = null
    private var frame: FrameLayout? = null
    private var attached = false
    private var lastPackage: String? = null

    private var watchPackage: String? = null
    private var watchMs = 3000L
    private var lastSignature = ""

    @Suppress("DEPRECATION")
    private val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.MATCH_PARENT,
        600,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.BOTTOM
        softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        if (Build.VERSION.SDK_INT >= 30) fitInsetsTypes = WindowInsets.Type.systemBars() or WindowInsets.Type.ime()
        title = "Debater"
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        wm = getSystemService(WindowManager::class.java)
        createPanel()
        if (Build.VERSION.SDK_INT >= 26) {
            runCatching {
                accessibilityButtonController.registerAccessibilityButtonCallback(object : AccessibilityButtonController.AccessibilityButtonCallback() {
                    override fun onClicked(controller: AccessibilityButtonController) {
                        show(focus = false, open = true)
                    }
                })
            }
        }
    }

    override fun onUnbind(intent: android.content.Intent?): Boolean {
        teardown()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        teardown()
        scope.cancel()
        super.onDestroy()
    }

    private fun teardown() {
        instance = null
        main.removeCallbacksAndMessages(null)
        if (attached) runCatching { wm.removeViewImmediate(frame) }
        attached = false
        web?.let { Hub.unregister(it); it.destroy() }
        web = null
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        event ?: return
        val pkg = event.packageName?.toString() ?: return
        when (event.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> if (pkg != packageName && pkg != "com.android.systemui") lastPackage = pkg
            AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED, AccessibilityEvent.TYPE_WINDOWS_CHANGED ->
                if (watchPackage != null && pkg == watchPackage) scheduleWatch(1200)
        }
    }

    override fun onInterrupt() {}

    // ------------------------------------------------------------------ panel

    private fun createPanel() {
        val w = WebView(this)
        w.setBackgroundColor(Color.TRANSPARENT)
        WebHost.setup(w, Bridge(this, w))
        Hub.register(w)
        w.loadUrl("${WebHost.ORIGIN}/assets/www/overlay.html")
        val f = object : FrameLayout(this) {
            override fun dispatchKeyEvent(event: KeyEvent): Boolean {
                if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                    if (event.action == KeyEvent.ACTION_UP) {
                        if (params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE == 0) setFocusable(false) else hide(keepWatching = true)
                    }
                    return true
                }
                return super.dispatchKeyEvent(event)
            }

            // Başlıktan (takip kabarcığında her yerden) sürüklenince pencere parmakla taşınır; parmak kıpırdamadan
            // bırakılırsa dokunuş sayfaya gider (düğmeler, kabarcığı açma).
            override fun onInterceptTouchEvent(e: MotionEvent): Boolean = dragTouch(e, intercepting = true)

            override fun onTouchEvent(e: MotionEvent): Boolean = dragTouch(e, intercepting = false) || super.onTouchEvent(e)
        }
        f.addView(w, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        web = w
        frame = f
    }

    fun show(focus: Boolean, open: Boolean = false) {
        main.post {
            val f = frame ?: return@post
            if (!attached) {
                runCatching { wm.addView(f, params) }.onSuccess { attached = true }
            }
            if (focus) setFocusable(true)
            if (open) Hub.send(web, "overlay:open", JSONObject().put("focus", focus).toString())
        }
    }

    fun hide(keepWatching: Boolean) {
        main.post {
            if (!attached) return@post
            params.flags = params.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            runCatching { wm.removeViewImmediate(frame) }
            attached = false
            if (!keepWatching) stopWatch()
        }
    }

    fun resize(widthCss: Double, heightCss: Double, mini: Boolean, dragCss: Double = 0.0) {
        main.post {
            val d = resources.displayMetrics.density
            val screenH = resources.displayMetrics.heightPixels
            isMini = mini
            dragZone = (dragCss * d).roundToInt()
            params.height = (heightCss * d).roundToInt().coerceIn((48 * d).roundToInt(), (screenH * 0.85).roundToInt())
            if (mini) {
                params.width = (widthCss * d).roundToInt()
                params.gravity = Gravity.BOTTOM or Gravity.END
            } else {
                params.width = WindowManager.LayoutParams.MATCH_PARENT
                params.gravity = Gravity.BOTTOM
            }
            // Kullanıcının taşıdığı yer korunur; panel büyüyünce ekrandan taşmayacak kadar aşağı iner.
            if (!dragging) {
                params.x = if (mini) pos.getInt("miniX", 0) else 0
                params.y = pos.getInt(if (mini) "miniY" else "panelY", 0)
            }
            clampPosition()
            if (attached) runCatching { wm.updateViewLayout(frame, params) }
        }
    }

    // ------------------------------------------------------------------ sürükleme

    private val pos by lazy { getSharedPreferences("overlay", Context.MODE_PRIVATE) }
    private val touchSlop by lazy { ViewConfiguration.get(this).scaledTouchSlop }
    private var isMini = false
    private var dragZone = 0
    private var tracking = false
    private var dragging = false
    private var downX = 0f
    private var downY = 0f
    private var startX = 0
    private var startY = 0

    private fun dragTouch(e: MotionEvent, intercepting: Boolean): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> if (intercepting) {
                tracking = isMini || e.y <= dragZone
                dragging = false
                downX = e.rawX
                downY = e.rawY
                startX = params.x
                startY = params.y
            }
            MotionEvent.ACTION_MOVE -> {
                if (tracking && !dragging && (abs(e.rawX - downX) > touchSlop || abs(e.rawY - downY) > touchSlop)) dragging = true
                if (dragging && !intercepting) {
                    // Gravity BOTTOM (ve kabarcıkta END): y alttan, x sağdan uzaklık.
                    if (isMini) params.x = startX - (e.rawX - downX).roundToInt()
                    params.y = startY - (e.rawY - downY).roundToInt()
                    clampPosition()
                    if (attached) runCatching { wm.updateViewLayout(frame, params) }
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (dragging && !intercepting) {
                    pos.edit().apply { if (isMini) putInt("miniX", params.x).putInt("miniY", params.y) else putInt("panelY", params.y) }.apply()
                }
                if (!intercepting || !dragging) {
                    tracking = false
                    dragging = false
                }
            }
        }
        return dragging
    }

    private fun clampPosition() {
        val dm = resources.displayMetrics
        val w = if (params.width > 0) params.width else dm.widthPixels
        params.y = params.y.coerceIn(0, (dm.heightPixels - params.height).coerceAtLeast(0))
        params.x = if (isMini) params.x.coerceIn(0, (dm.widthPixels - w).coerceAtLeast(0)) else 0
    }

    /** Yazı alanına dokununca klavye açılabilsin diye pencere geçici olarak odaklanabilir yapılır. */
    fun setFocusable(on: Boolean) {
        main.post {
            val flags = if (on) params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv() else params.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            if (flags == params.flags) return@post
            params.flags = flags
            if (attached) runCatching { wm.updateViewLayout(frame, params) }
        }
    }

    // ------------------------------------------------------------------ ekran okuma

    /** Debater'ın paneli ve klavye dışındaki en öndeki uygulama penceresi. */
    private fun targetWindow(): AccessibilityWindowInfo? {
        val apps = windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.root?.packageName?.toString() != packageName }
        return apps.firstOrNull { it.isFocused } ?: apps.firstOrNull { it.isActive } ?: apps.firstOrNull()
    }

    private fun readWindow(): JSONObject {
        val win = targetWindow() ?: throw IllegalStateException("Okunacak uygulama bulunamadı. Tartıştığın uygulamayı açıp tekrar dene.")
        // Android 13+: alt düğümler tek seferde önceden alınır (her düğüm için ayrı IPC yerine), okuma çok hızlanır.
        val root = (if (Build.VERSION.SDK_INT >= 33) win.getRoot(AccessibilityNodeInfo.FLAG_PREFETCH_DESCENDANTS_HYBRID) else win.root)
            ?: throw IllegalStateException("Bu uygulamanın ekranı okunamıyor.")
        val bounds = Rect().also { win.getBoundsInScreen(it) }
        val pkg = root.packageName?.toString().orEmpty()
        val lines = mutableListOf<JSONObject>()
        var url = ""
        val stack = ArrayDeque<AccessibilityNodeInfo>().apply { add(root) }
        var seen = 0
        while (stack.isNotEmpty() && seen++ < 4000) {
            val node = stack.removeLast()
            if (!node.isVisibleToUser) continue
            if (!node.isPassword) {
                val text = node.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }
                    ?: node.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() && node.childCount == 0 }
                if (text != null) {
                    val r = Rect().also { node.getBoundsInScreen(it) }
                    if (r.width() > 0 && r.height() > 0) {
                        lines += JSONObject()
                            .put("text", text.replace('\n', ' ').take(2000))
                            .put("x", r.left - bounds.left).put("y", r.top - bounds.top)
                            .put("w", r.width()).put("h", r.height())
                        val id = node.viewIdResourceName.orEmpty()
                        if (url.isEmpty() && URL_IDS.any { id.endsWith(":id/$it") }) url = text
                    }
                }
            }
            for (i in node.childCount - 1 downTo 0) node.getChild(i)?.let(stack::addLast)
        }
        lines.sortWith(compareBy({ it.getInt("y") }, { it.getInt("x") }))
        val out = JSONArray()
        var last = ""
        for (l in lines) {
            val t = l.getString("text")
            if (t != last) out.put(l)
            last = t
        }
        return JSONObject()
            .put("app", JSONObject().put("package", pkg).put("title", win.title?.toString().orEmpty()).put("url", url))
            .put("width", bounds.width()).put("height", bounds.height())
            .put("lines", out)
            .put("windowId", win.id)
    }

    suspend fun capture(image: Boolean): JSONObject = withContext(Dispatchers.Main) {
        val cap = readWindow()
        if (image && Build.VERSION.SDK_INT >= 30) {
            val jpeg = runCatching { screenshot(cap.optInt("windowId")) }.getOrNull()
            if (jpeg != null) cap.put("image", "data:image/jpeg;base64," + Base64.encodeToString(jpeg, Base64.NO_WRAP))
        }
        cap.remove("windowId")
        cap
    }

    @RequiresApi(30)
    private suspend fun screenshot(windowId: Int): ByteArray? {
        // Android 14+: yalnızca hedef uygulamanın penceresi. Daha eskide panel bir anlığına gizlenip tüm ekran alınır.
        if (Build.VERSION.SDK_INT >= 34) {
            val shot = suspendCancellableCoroutine<ByteArray?> { cont ->
                takeScreenshotOfWindow(windowId, mainExecutor, object : AccessibilityService.TakeScreenshotCallback {
                    override fun onSuccess(result: AccessibilityService.ScreenshotResult) = cont.resume(encode(result))
                    override fun onFailure(errorCode: Int) = cont.resume(null)
                })
            }
            if (shot != null) return shot
        }
        frame?.alpha = 0f
        delay(60)
        try {
            return suspendCancellableCoroutine { cont ->
                takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : AccessibilityService.TakeScreenshotCallback {
                    override fun onSuccess(result: AccessibilityService.ScreenshotResult) = cont.resume(encode(result))
                    override fun onFailure(errorCode: Int) = cont.resume(null)
                })
            }
        } finally {
            frame?.alpha = 1f
        }
    }

    @RequiresApi(30)
    private fun encode(result: AccessibilityService.ScreenshotResult): ByteArray? = try {
        val hw = Bitmap.wrapHardwareBuffer(result.hardwareBuffer, result.colorSpace)
        val soft = hw?.copy(Bitmap.Config.ARGB_8888, false)
        hw?.recycle()
        soft?.let { bmp ->
            val scale = minOf(1f, 1080f / bmp.width)
            val scaled = if (scale < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * scale).roundToInt(), (bmp.height * scale).roundToInt(), true) else bmp
            ByteArrayOutputStream().use { out ->
                scaled.compress(Bitmap.CompressFormat.JPEG, 72, out)
                out.toByteArray()
            }
        }
    } finally {
        result.hardwareBuffer.close()
    }

    // ------------------------------------------------------------------ takip modu

    private val watchTick = Runnable {
        val pkg = watchPackage ?: return@Runnable
        scope.launch {
            val cap = runCatching { readWindow() }.getOrNull()
            if (cap != null && cap.getJSONObject("app").optString("package") == pkg) {
                cap.remove("windowId")
                val lines = cap.getJSONArray("lines")
                val sig = buildString { for (i in 0 until lines.length()) append(lines.getJSONObject(i).getString("text")).append('\n') }
                if (sig.isNotEmpty() && sig != lastSignature) {
                    lastSignature = sig
                    Hub.send(web, "screen:changed", cap.toString())
                }
            }
            scheduleWatch(watchMs)
        }
    }

    private fun scheduleWatch(delayMs: Long) {
        if (watchPackage == null) return
        main.removeCallbacks(watchTick)
        main.postDelayed(watchTick, delayMs)
    }

    fun startWatch(intervalSec: Double) {
        main.post {
            watchPackage = targetWindow()?.root?.packageName?.toString() ?: lastPackage
            watchMs = (intervalSec * 1000).toLong().coerceIn(1500, 15000)
            lastSignature = ""
            scheduleWatch(500)
        }
    }

    fun stopWatch() {
        main.post {
            watchPackage = null
            main.removeCallbacks(watchTick)
        }
    }
}
