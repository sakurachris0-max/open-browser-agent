package de.abnehmenohnequatsch.bridge

import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class ApprovalRequestStoreTest {
    @Before
    fun reset() {
        ApprovalRequestStore.clear()
    }

    @Test
    fun approvalIsBoundToOneNativeUserDecisionAndConsumedOnce() {
        val request = ApprovalRequestStore.create(
            "fill", "#email", "person@example.com",
            "https://example.com", "11111111-2222-4333-8444-555555555555"
        )
        assertNotNull(request)
        assertEquals("pending", ApprovalRequestStore.readStatus(request!!.id).status)
        assertNotNull(ApprovalRequestStore.getForDisplay(request.id))
        assertTrue(ApprovalRequestStore.decide(request.id, true))
        assertFalse(ApprovalRequestStore.decide(request.id, false))
        val result = ApprovalRequestStore.readStatus(request.id)
        assertEquals("approved", result.status)
        assertEquals("11111111-2222-4333-8444-555555555555", result.browserSessionId)
        assertEquals("expired", ApprovalRequestStore.readStatus(request.id).status)
    }

    @Test
    fun deniedRequestCannotBeApprovedOrReused() {
        val request = ApprovalRequestStore.create(
            "click", "#submit", null,
            "https://example.com", "11111111-2222-4333-8444-555555555555"
        )
        assertNotNull(request)
        assertTrue(ApprovalRequestStore.decide(request!!.id, false))
        assertFalse(ApprovalRequestStore.decide(request.id, true))
        assertEquals("denied", ApprovalRequestStore.readStatus(request.id).status)
        assertEquals("expired", ApprovalRequestStore.readStatus(request.id).status)
    }

    @Test
    fun approvalStoresOnlyCanonicalOriginAndRejectsSensitiveUrlComponents() {
        val session = "11111111-2222-4333-8444-555555555555"
        val request = ApprovalRequestStore.create("click", "#submit", null, "HTTPS://Example.COM:443/", session)
        assertNotNull(request)
        assertEquals("https://example.com", request!!.pageUrl)

        assertNull(ApprovalRequestStore.create("click", "#submit", null, "https://example.com/account?id=secret", session))
        assertNull(ApprovalRequestStore.create("click", "#submit", null, "https://example.com/path", session))
        assertNull(ApprovalRequestStore.create("click", "#submit", null, "https://user:pass@example.com", session))
        assertNull(ApprovalRequestStore.create("click", "#submit", null, "javascript:alert(1)", session))
    }

    @Test
    fun invalidRequestsAreRejected() {
        assertNull(ApprovalRequestStore.create("delete", "#submit", null, "https://example.com", "session"))
        assertNull(ApprovalRequestStore.create("click", " ", null, "https://example.com", "session"))
        assertNull(ApprovalRequestStore.create("fill", "#email", null, "https://example.com", "session"))
        assertNull(ApprovalRequestStore.create("click", "#submit", "unexpected", "https://example.com", "session"))
    }
}
