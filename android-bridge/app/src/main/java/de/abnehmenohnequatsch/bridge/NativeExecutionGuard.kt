package de.abnehmenohnequatsch.bridge

import java.net.URI

/**
 * Pure fail-closed precondition check for a future native Accessibility executor.
 *
 * This guard does not approve or execute actions and does not traverse the
 * Accessibility tree. The service must call it immediately before resolving
 * and acting on a target, using a fresh foreground-window snapshot.
 */
data class NativeExecutionRequest(
    val browserSessionId: String,
    val action: NativeActionPolicy.Action,
    val descriptor: NativeTargetDescriptor,
    val value: String?,
    val expectedOrigin: String,
    val expiresAtElapsedMs: Long
)

data class NativeBrowserSnapshot(
    val packageName: String,
    val origin: String?
)

object NativeExecutionGuard {
    private const val CHROME_PACKAGE = "com.android.chrome"

    enum class Rejection {
        EXPIRED,
        WRONG_PACKAGE,
        ORIGIN_UNAVAILABLE,
        INVALID_EXPECTED_ORIGIN,
        ORIGIN_MISMATCH,
        SESSION_MISMATCH,
        ACTION_MISMATCH,
        DESCRIPTOR_MISMATCH,
        VALUE_MISMATCH
    }

    sealed class Decision {
        data object Accepted : Decision()
        data class Rejected(val reason: Rejection) : Decision()
    }

    /**
     * All bindings must match exactly. A fill value is compared as an opaque
     * string and is never included in a result, error, or log message.
     */
    fun evaluate(
        request: NativeExecutionRequest,
        activeSessionId: String,
        snapshot: NativeBrowserSnapshot,
        action: NativeActionPolicy.Action,
        descriptor: NativeTargetDescriptor,
        value: String?,
        nowElapsedMs: Long
    ): Decision {
        if (nowElapsedMs >= request.expiresAtElapsedMs) return Decision.Rejected(Rejection.EXPIRED)
        if (snapshot.packageName != CHROME_PACKAGE) return Decision.Rejected(Rejection.WRONG_PACKAGE)
        val activeOrigin = snapshot.origin ?: return Decision.Rejected(Rejection.ORIGIN_UNAVAILABLE)
        if (!isCanonicalOrigin(request.expectedOrigin)) return Decision.Rejected(Rejection.INVALID_EXPECTED_ORIGIN)
        if (!isCanonicalOrigin(activeOrigin)) return Decision.Rejected(Rejection.ORIGIN_UNAVAILABLE)
        if (activeOrigin != request.expectedOrigin) return Decision.Rejected(Rejection.ORIGIN_MISMATCH)
        if (activeSessionId != request.browserSessionId) return Decision.Rejected(Rejection.SESSION_MISMATCH)
        if (action != request.action) return Decision.Rejected(Rejection.ACTION_MISMATCH)
        if (descriptor != request.descriptor) return Decision.Rejected(Rejection.DESCRIPTOR_MISMATCH)
        if (value != request.value) return Decision.Rejected(Rejection.VALUE_MISMATCH)
        return Decision.Accepted
    }

    /**
     * Accept only a serialized HTTP(S) origin: no credentials, path, query,
     * fragment, mixed-case host/scheme, or explicit default port.
     */
    private fun isCanonicalOrigin(raw: String): Boolean {
        if (raw.isBlank() || raw.length > 512) return false
        return try {
            val uri = URI(raw)
            val scheme = uri.scheme ?: return false
            val host = uri.host ?: return false
            scheme in setOf("http", "https") &&
                scheme == scheme.lowercase() &&
                host == host.lowercase() &&
                uri.rawUserInfo == null &&
                (uri.rawPath.isNullOrEmpty() || uri.rawPath == "/") &&
                uri.rawQuery == null &&
                uri.rawFragment == null &&
                uri.port in -1..65535 &&
                !(scheme == "https" && uri.port == 443) &&
                !(scheme == "http" && uri.port == 80) &&
                uri.toASCIIString() == raw
        } catch (_: Exception) { false }
    }
}
