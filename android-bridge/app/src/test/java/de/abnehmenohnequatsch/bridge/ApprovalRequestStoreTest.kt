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
            "https://example.com/form", "browser-session"
        )
        assertNotNull(request)
        assertEquals("pending", ApprovalRequestStore.readStatus(request!!.id).status)
        assertNotNull(ApprovalRequestStore.getForDisplay(request.id))
        assertTrue(ApprovalRequestStore.decide(request.id, true))
        assertFalse(ApprovalRequestStore.decide(request.id, false))
        assertEquals("approved", ApprovalRequestStore.readStatus(request.id).status)
        assertEquals("browser-session", ApprovalRequestStore.readStatus(request.id).browserSessionId)
        assertEquals("expired", ApprovalRequestStore.readStatus(request.id).status)
    }

    @Test
    fun deniedRequestCannotBeApprovedOrReused() {
        val request = ApprovalRequestStore.create(
            "click", "#submit", null,
            "https://example.com", "browser-session"
        )
        assertNotNull(request)
        assertTrue(ApprovalRequestStore.decide(request!!.id, false))
        assertFalse(ApprovalRequestStore.decide(request.id, true))
        assertEquals("denied", ApprovalRequestStore.readStatus(request.id).status)
        assertEquals("expired", ApprovalRequestStore.readStatus(request.id))
    }

    @Test
    fun invalidRequestsAreRejected() {
        assertNull(ApprovalRequestStore.create("delete", "#submit", null, "https://example.com", "session"))
        assertNull(ApprovalRequestStore.create("click", " ", null, "https://example.com", "session"))
        assertNull(ApprovalRequestStore.create("fill", "#email", null, "https://example.com", "session"))
        assertNull(ApprovalRequestStore.create("click", "#submit", "unexpected", "https://example.com", "session"))
    }
}
