package de.abnehmenohnequatsch.bridge

import android.accessibilityservice.AccessibilityService
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityEvent
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class BridgeAccessibilityService : AccessibilityService() {
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    @Volatile private var observedBrowserOrigin: String? = null
    @Volatile private var observedBrowserSessionId: String? = null

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Switching away from Chrome invalidates the foreground browser session.
        // No page text or AccessibilityNodeInfo objects are cached.
        val eventPackage = event?.packageName?.toString()
        if (eventPackage != null &&
            eventPackage != CHROME_PACKAGE &&
            eventPackage != packageName &&
            eventPackage != "com.android.systemui") {
            observedBrowserOrigin = null
            observedBrowserSessionId = null
        }
    }

    override fun onInterrupt() = Unit

    /** Reads only Chrome's address-bar node; never reads page body or form fields. */
    fun browserSnapshot(): JSONObject {
        if (Looper.myLooper() == Looper.getMainLooper()) return readBrowserSnapshot()
        val result = AtomicReference<JSONObject>()
        val latch = CountDownLatch(1)
        mainHandler.post {
            try { result.set(readBrowserSnapshot()) } finally { latch.countDown() }
        }
        if (!latch.await(2, TimeUnit.SECONDS)) {
            return JSONObject().put("ok", false).put("error", "accessibility_timeout")
        }
        return result.get() ?: JSONObject().put("ok", false).put("error", "snapshot_unavailable")
    }

    /**
     * Execute on the Accessibility service thread. AccessibilityNodeInfo access
     * and action dispatch stay on the same thread, rather than NanoHTTPD's worker.
     */
    fun executeApproved(request: BridgeApproval): JSONObject {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return NativeAccessibilityExecutor.execute(this, request)
        }
        val result = AtomicReference<JSONObject>()
        val latch = CountDownLatch(1)
        mainHandler.post {
            try { result.set(NativeAccessibilityExecutor.execute(this, request)) }
            finally { latch.countDown() }
        }
        if (!latch.await(3, TimeUnit.SECONDS)) {
            return JSONObject().put("ok", false).put("executed", false).put("error", "accessibility_execution_timeout")
        }
        return result.get() ?: JSONObject().put("ok", false).put("executed", false).put("error", "accessibility_execution_unavailable")
    }

    private fun readBrowserSnapshot(): JSONObject {
        val root = rootInActiveWindow
            ?: return JSONObject().put("ok", true).put("browserDetected", false).put("reason", "no_active_window")
        try {
            val packageName = root.packageName?.toString().orEmpty()
            val response = JSONObject()
                .put("ok", true)
                .put("activePackage", packageName)
                .put("browserDetected", packageName == CHROME_PACKAGE)
                .put("capturedAtEpochMs", System.currentTimeMillis())

            if (packageName != CHROME_PACKAGE) {
                observedBrowserOrigin = null
                observedBrowserSessionId = null
                return response.put("origin", JSONObject.NULL)
                    .put("browserSessionId", JSONObject.NULL)
                    .put("reason", "chrome_not_foreground")
            }

            val nodes = try {
                root.findAccessibilityNodeInfosByViewId(CHROME_URL_BAR_ID).orEmpty()
            } catch (_: Exception) { emptyList() }

            try {
                val diagnostics = JSONArray()
                nodes.forEach { node ->
                    val text = node.text?.toString()
                    val description = node.contentDescription?.toString()
                    diagnostics.put(JSONObject()
                        .put("className", node.className?.toString() ?: JSONObject.NULL)
                        .put("viewId", node.viewIdResourceName ?: JSONObject.NULL)
                        .put("textLength", text?.length ?: 0)
                        .put("textScheme", text?.let(::explicitScheme) ?: "absent")
                        .put("textOrigin", text?.let(::safeOrigin) ?: JSONObject.NULL)
                        .put("contentDescriptionLength", description?.length ?: 0)
                        .put("contentDescriptionScheme", description?.let(::explicitScheme) ?: "absent")
                        .put("contentDescriptionOrigin", description?.let(::safeOrigin) ?: JSONObject.NULL))
                }
                response.put("addressBarDiagnostics", JSONObject()
                    .put("nodeCount", nodes.size)
                    .put("candidates", diagnostics))
                response.put("chromeToolbarDiagnostics", inspectChromeToolbar(root))

                val raw = nodes.firstNotNullOfOrNull { node ->
                    node.text?.toString()?.takeIf { it.isNotBlank() }
                        ?: node.contentDescription?.toString()?.takeIf { it.isNotBlank() }
                }
                val origin = raw?.let(::safeOrigin)
                if (origin == null) {
                    observedBrowserOrigin = null
                    observedBrowserSessionId = null
                } else if (observedBrowserOrigin != origin || observedBrowserSessionId == null) {
                    observedBrowserOrigin = origin
                    observedBrowserSessionId = java.util.UUID.randomUUID().toString()
                }
                response.put("origin", origin ?: JSONObject.NULL)
                    .put("browserSessionId", observedBrowserSessionId ?: JSONObject.NULL)
                if (origin == null) response.put("reason", "origin_unverified")
                return response
            } finally {
                nodes.forEach(::safelyRecycle)
            }
        } finally {
            safelyRecycle(root)
        }
    }

    /**
     * Inspects only shallow Chrome UI metadata. It never returns node text,
     * descriptions, page content, URLs, or editable values. WebView subtrees
     * are excluded so page content is not traversed.
     */
    private fun inspectChromeToolbar(root: AccessibilityNodeInfo): JSONObject {
        val found = JSONArray()
        var visited = 0
        var securityIndicatorCount = 0
        val maxNodes = 80
        val maxDepth = 4

        fun visit(node: AccessibilityNodeInfo, depth: Int) {
            if (visited >= maxNodes || depth > maxDepth) return
            visited++
            val className = node.className?.toString().orEmpty()
            if (className == "android.webkit.WebView") return

            val viewId = node.viewIdResourceName.orEmpty()
            if (viewId.startsWith("com.android.chrome:id/")) {
                val lowerId = viewId.lowercase()
                val securityRelated = listOf("security", "secure", "lock", "connection").any { lowerId.contains(it) }
                if (securityRelated) securityIndicatorCount++
                found.put(JSONObject()
                    .put("className", className)
                    .put("viewId", viewId)
                    .put("clickable", node.isClickable)
                    .put("focusable", node.isFocusable)
                    .put("editable", node.isEditable)
                    .put("password", node.isPassword)
                    .put("hasText", !node.text.isNullOrEmpty())
                    .put("hasContentDescription", !node.contentDescription.isNullOrEmpty())
                    .put("securityRelatedId", securityRelated))
            }

            for (index in 0 until node.childCount) {
                if (visited >= maxNodes) break
                val child = try { node.getChild(index) } catch (_: Exception) { null } ?: continue
                try { visit(child, depth + 1) } finally { safelyRecycle(child) }
            }
        }

        visit(root, 0)
        return JSONObject()
            .put("visitedNodeCount", visited)
            .put("truncated", visited >= maxNodes)
            .put("maxDepth", maxDepth)
            .put("maxNodes", maxNodes)
            .put("securityRelatedIdCount", securityIndicatorCount)
            .put("nodes", found)
    }

    // Diagnostic output contains only explicit scheme names, sanitized origins and lengths.
    // Raw address-bar strings, paths, query strings, fragments and credentials are never returned.
    private fun explicitScheme(raw: String): String =
        when {
            raw.startsWith("https://", true) -> "https"
            raw.startsWith("http://", true) -> "http"
            else -> "absent"
        }

    private fun safeOrigin(raw: String): String? {
        return try {
            if (explicitScheme(raw) == "absent") return null
            val uri = Uri.parse(raw)
            val scheme = uri.scheme?.lowercase()
            val host = uri.host?.takeIf { it.isNotBlank() } ?: return null
            if (scheme !in setOf("http", "https") || !uri.userInfo.isNullOrEmpty()) return null
            val defaultPort = (scheme == "https" && uri.port == 443) || (scheme == "http" && uri.port == 80)
            scheme + "://" + host + if (uri.port > 0 && !defaultPort) ":" + uri.port else ""
        } catch (_: Exception) { null }
    }

    private fun safelyRecycle(node: AccessibilityNodeInfo) {
        try { node.recycle() } catch (_: Exception) { }
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    companion object {
        private const val CHROME_PACKAGE = "com.android.chrome"
        private const val CHROME_URL_BAR_ID = "com.android.chrome:id/url_bar"
        @Volatile var instance: BridgeAccessibilityService? = null
            private set
    }
}
