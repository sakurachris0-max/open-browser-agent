package de.abnehmenohnequatsch.bridge

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class ApprovalRequestStoreTest {
    private val session = "11111111-2222-4333-8444-555555555555"
    private val textTarget = NativeTargetDescriptor(NativeTargetDescriptor.Kind.TEXT, "Email")
    private val viewTarget = NativeTargetDescriptor(NativeTargetDescriptor.Kind.VIEW_ID, "com.example:id/submit")

    @Before
    fun reset() {
        ApprovalRequestStore.clear()
    }

    @Test
    fun approvalIsBoundToOneNativeUserDecisionAndConsumedOnce() {
        val request = ApprovalRequestStore.create(
            "fill", textTarget, "person@example.com",
            "https://example.com", session
        )
        assertNotNull(request)
        assertEquals("pending", ApprovalRequestStore.readStatus(request!!.id).status)
        assertNotNull(ApprovalRequestStore.getForDisplay(request.id))
        assertEquals(textTarget, request.target)
        assertTrue(ApprovalRequestStore.decide(request.id, true))
        assertFalse(ApprovalRequestStore.decide(request.id, false))
        val result = ApprovalRequestStore.readStatus(request.id)
        assertEquals("approved", result.status)
        assertEquals(session, result.browserSessionId)
        assertNull(ApprovalRequestStore.consumeApproved(request.id, "33333333-4444-4555-8666-777777777777"))
        val consumed = ApprovalRequestStore.consumeApproved(request.id, session)
        assertNotNull(consumed)
        assertEquals(request.id, consumed?.id)
        assertEquals("approved", consumed?.status)
        assertNull(ApprovalRequestStore.consumeApproved(request.id, session))
        assertEquals("expired", ApprovalRequestStore.readStatus(request.id).status)
    }

    @Test
    fun deniedRequestCannotBeApprovedOrReused() {
        val request = ApprovalRequestStore.create(
            "click", viewTarget, null,
            "https://example.com", session
        )
        assertNotNull(request)
        assertTrue(ApprovalRequestStore.decide(request!!.id, false))
        assertFalse(ApprovalRequestStore.decide(request.id, true))
        assertEquals("denied", ApprovalRequestStore.readStatus(request.id).status)
        assertEquals("expired", ApprovalRequestStore.readStatus(request.id).status)
    }

    @Test
    fun approvalStoresOnlyCanonicalOriginAndRejectsSensitiveUrlComponents() {
        val request = ApprovalRequestStore.create("click", viewTarget, null, "HTTPS://Example.COM:443/", session)
        assertNotNull(request)
        assertEquals("https://example.com", request!!.pageUrl)

        assertNull(ApprovalRequestStore.create("click", viewTarget, null, "https://example.com/account?id=secret", session))
        assertNull(ApprovalRequestStore.create("click", viewTarget, null, "https://example.com/path", session))
        assertNull(ApprovalRequestStore.create("click", viewTarget, null, "https://user:pass@example.com", session))
        assertNull(ApprovalRequestStore.create("click", viewTarget, null, "javascript:alert(1)", session))
    }

    @Test
    fun invalidRequestsAreRejected() {
        assertNull(ApprovalRequestStore.create("delete", viewTarget, null, "https://example.com", session))
        assertNull(ApprovalRequestStore.create("click", viewTarget, "unexpected", "https://example.com", session))
        assertNull(ApprovalRequestStore.create("fill", textTarget, null, "https://example.com", session))
        assertNull(ApprovalRequestStore.create("click", textTarget, null, "https://example.com", "session"))
        assertNull(ApprovalRequestStore.create(
            "click", NativeTargetDescriptor(NativeTargetDescriptor.Kind.TEXT, " "), null,
            "https://example.com", session
        ))
    }
}
