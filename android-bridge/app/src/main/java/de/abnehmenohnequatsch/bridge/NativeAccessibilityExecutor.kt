package de.abnehmenohnequatsch.bridge

import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject

/**
 * Executes only a request already approved in the Android UI.
 *
 * The current Chrome accessibility tree is scanned with strict bounds. Values
 * are compared in memory for an exact match and are never returned or logged.
 */
object NativeAccessibilityExecutor {
    private const val CHROME_PACKAGE = "com.android.chrome"
    private const val MAX_NODES = 600
    private const val MAX_DEPTH = 20

    fun execute(
        service: BridgeAccessibilityService,
        request: BridgeApproval
    ): JSONObject {
        val browser = service.browserSnapshot()
        val packageName = browser.optString("activePackage", "")
        val origin = if (browser.isNull("origin")) null else browser.optString("origin")
        val snapshot = NativeBrowserSnapshot(packageName, origin)
        val activeSessionId = if (browser.isNull("browserSessionId")) "" else browser.optString("browserSessionId")

        val action = when (request.action) {
            "click" -> NativeActionPolicy.Action.CLICK
            "fill" -> NativeActionPolicy.Action.FILL
            else -> return rejected("unsupported_action")
        }
        val guardRequest = NativeExecutionRequest(
            browserSessionId = request.browserSessionId,
            action = action,
            descriptor = request.target,
            value = request.value,
            expectedOrigin = request.pageUrl,
            expiresAtElapsedMs = request.expiresAtElapsedMs
        )
        when (val decision = NativeExecutionGuard.evaluate(
            guardRequest,
            activeSessionId,
            snapshot,
            action,
            request.target,
            request.value,
            System.nanoTime() / 1_000_000L
        )) {
            NativeExecutionGuard.Decision.Accepted -> Unit
            is NativeExecutionGuard.Decision.Rejected ->
                return rejected("guard_${decision.reason.name.lowercase()}")
        }

        val root = service.rootInActiveWindow ?: return rejected("no_active_window")
        val retained = mutableListOf<Pair<NativeTargetCandidate, AccessibilityNodeInfo>>()
        try {
            if (root.packageName?.toString() != CHROME_PACKAGE) {
                return rejected("wrong_foreground_package")
            }

            var visited = 0
            var truncated = false

            fun visit(node: AccessibilityNodeInfo, depth: Int) {
                if (depth > MAX_DEPTH) {
                    truncated = true
                    return
                }
                if (visited >= MAX_NODES) {
                    truncated = true
                    return
                }
                visited++

                if (node.isVisibleToUser) {
                    val candidate = NativeTargetCandidate(
                        viewId = node.viewIdResourceName,
                        text = node.text?.toString(),
                        contentDescription = node.contentDescription?.toString(),
                        enabled = node.isEnabled,
                        editable = node.isEditable,
                        clickable = node.isClickable
                    )
                    val matches = when (request.target.kind) {
                        NativeTargetDescriptor.Kind.VIEW_ID -> candidate.viewId == request.target.value
                        NativeTargetDescriptor.Kind.TEXT -> candidate.text == request.target.value
                        NativeTargetDescriptor.Kind.CONTENT_DESCRIPTION ->
                            candidate.contentDescription == request.target.value
                    }
                    if (matches) retained += candidate to AccessibilityNodeInfo.obtain(node)
                }

                for (index in 0 until node.childCount) {
                    if (visited >= MAX_NODES) {
                        truncated = true
                        break
                    }
                    val child = try { node.getChild(index) } catch (_: Exception) { null } ?: continue
                    try {
                        visit(child, depth + 1)
                    } finally {
                        try { child.recycle() } catch (_: Exception) { }
                    }
                }
            }

            visit(root, 0)
            if (truncated) return rejected("target_scan_limit")

            when (val decision = NativeActionPolicy.evaluate(action, request.target, retained.map { it.first })) {
                is NativeActionPolicy.Decision.Rejected ->
                    return rejected("target_${decision.reason.name.lowercase()}")
                is NativeActionPolicy.Decision.Accepted -> {
                    val node = retained.singleOrNull { it.first == decision.target }?.second
                        ?: return rejected("target_unavailable")
                    val performed = when (action) {
                        NativeActionPolicy.Action.CLICK ->
                            node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                        NativeActionPolicy.Action.FILL -> {
                            val args = Bundle().apply {
                                putCharSequence(
                                    AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,
                                    request.value.orEmpty()
                                )
                            }
                            node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
                        }
                    }
                    if (!performed) return rejected("accessibility_action_failed")
                    return JSONObject()
                        .put("ok", true)
                        .put("executed", true)
                        .put("action", request.action)
                        .put("targetKind", request.target.kind.name.lowercase())
                }
            }
        } finally {
            retained.forEach { (_, node) -> try { node.recycle() } catch (_: Exception) { } }
            try { root.recycle() } catch (_: Exception) { }
        }
    }

    private fun rejected(reason: String) = JSONObject()
        .put("ok", false)
        .put("executed", false)
        .put("error", reason)
}
