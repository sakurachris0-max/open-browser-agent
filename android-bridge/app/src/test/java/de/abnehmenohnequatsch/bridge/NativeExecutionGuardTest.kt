package de.abnehmenohnequatsch.bridge

import org.junit.Assert.assertEquals
import org.junit.Test

class NativeExecutionGuardTest {
    private val descriptor = NativeTargetDescriptor(
        NativeTargetDescriptor.Kind.VIEW_ID,
        "com.android.chrome:id/search_box"
    )
    private val request = NativeExecutionRequest(
        browserSessionId = "session-a",
        action = NativeActionPolicy.Action.CLICK,
        descriptor = descriptor,
        value = null,
        expectedOrigin = "https://example.com",
        expiresAtElapsedMs = 30_000L
    )
    private val chrome = NativeBrowserSnapshot("com.android.chrome", "https://example.com")

    private fun evaluate(
        request: NativeExecutionRequest = this.request,
        session: String = "session-a",
        snapshot: NativeBrowserSnapshot = chrome,
        action: NativeActionPolicy.Action = NativeActionPolicy.Action.CLICK,
        target: NativeTargetDescriptor = descriptor,
        value: String? = null,
        now: Long = 29_999L
    ) = NativeExecutionGuard.evaluate(request, session, snapshot, action, target, value, now)

    @Test
    fun acceptsExactFreshChromeRequest() {
        assertEquals(NativeExecutionGuard.Decision.Accepted, evaluate())
    }

    @Test
    fun rejectsExpiredRequest() {
        assertEquals(NativeExecutionGuard.Rejection.EXPIRED,
            (evaluate(now = 30_000L) as NativeExecutionGuard.Decision.Rejected).reason)
    }

    @Test
    fun rejectsWrongForegroundPackage() {
        assertEquals(NativeExecutionGuard.Rejection.WRONG_PACKAGE,
            (evaluate(snapshot = NativeBrowserSnapshot("com.termux", "https://example.com")) as NativeExecutionGuard.Decision.Rejected).reason)
    }

    @Test
    fun rejectsUnavailableOrChangedOrigin() {
        assertEquals(NativeExecutionGuard.Rejection.ORIGIN_UNAVAILABLE,
            (evaluate(snapshot = NativeBrowserSnapshot("com.android.chrome", null)) as NativeExecutionGuard.Decision.Rejected).reason)
        assertEquals(NativeExecutionGuard.Rejection.ORIGIN_MISMATCH,
            (evaluate(snapshot = NativeBrowserSnapshot("com.android.chrome", "https://other.example")) as NativeExecutionGuard.Decision.Rejected).reason)
    }

    @Test
    fun rejectsDifferentBrowserSession() {
        assertEquals(NativeExecutionGuard.Rejection.SESSION_MISMATCH,
            (evaluate(session = "session-b") as NativeExecutionGuard.Decision.Rejected).reason)
    }

    @Test
    fun rejectsActionOrTargetMismatch() {
        assertEquals(NativeExecutionGuard.Rejection.ACTION_MISMATCH,
            (evaluate(action = NativeActionPolicy.Action.FILL) as NativeExecutionGuard.Decision.Rejected).reason)
        val other = NativeTargetDescriptor(NativeTargetDescriptor.Kind.TEXT, "Continue")
        assertEquals(NativeExecutionGuard.Rejection.DESCRIPTOR_MISMATCH,
            (evaluate(target = other) as NativeExecutionGuard.Decision.Rejected).reason)
    }

    @Test
    fun rejectsAnyFillValueMismatchWithoutEchoingValue() {
        val fillRequest = request.copy(
            action = NativeActionPolicy.Action.FILL,
            value = "approved exact value"
        )
        val result = evaluate(
            request = fillRequest,
            action = NativeActionPolicy.Action.FILL,
            value = "different value"
        ) as NativeExecutionGuard.Decision.Rejected
        assertEquals(NativeExecutionGuard.Rejection.VALUE_MISMATCH, result.reason)
    }
    @Test
    fun rejectsNonCanonicalExpectedOrigin() {
        val invalidOrigins = listOf(
            "HTTPS://example.com",
            "https://Example.com",
            "https://example.com/path",
            "https://user:pass@example.com",
            "https://example.com:443",
            "javascript:alert(1)"
        )
        invalidOrigins.forEach { origin ->
            val result = evaluate(request = request.copy(expectedOrigin = origin))
                as NativeExecutionGuard.Decision.Rejected
            assertEquals(NativeExecutionGuard.Rejection.INVALID_EXPECTED_ORIGIN, result.reason)
        }
    }

    @Test
    fun rejectsNonCanonicalActiveOrigin() {
        val result = evaluate(
            snapshot = NativeBrowserSnapshot("com.android.chrome", "https://Example.com")
        ) as NativeExecutionGuard.Decision.Rejected
        assertEquals(NativeExecutionGuard.Rejection.ORIGIN_UNAVAILABLE, result.reason)
    }

}
