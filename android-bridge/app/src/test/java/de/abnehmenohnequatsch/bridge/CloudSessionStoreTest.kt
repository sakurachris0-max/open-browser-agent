package de.abnehmenohnequatsch.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CloudSessionStoreTest {
    private val validSession = "abcdefghijklmnop." + "b".repeat(80)

    @Test
    fun storesEncryptedSessionOnlyUntilTenMinuteExpiry() {
        CloudSessionStore.clear()
        assertTrue(CloudSessionStore.put(validSession, 1_000L))
        assertEquals(validSession, CloudSessionStore.get(600_999L))
        assertNull(CloudSessionStore.get(601_000L))
        CloudSessionStore.clear()
    }

    @Test
    fun rejectsMalformedOrOversizedSession() {
        CloudSessionStore.clear()
        assertFalse(CloudSessionStore.put("not-a-session", 1_000L))
        assertFalse(CloudSessionStore.put("abcdefghijklmnop." + "x".repeat(4200), 1_000L))
        assertNull(CloudSessionStore.get(1_001L))
    }

    @Test
    fun replacingSessionReplacesPreviousValueAndClearRemovesIt() {
        CloudSessionStore.clear()
        val second = "qrstuvwxyzABCDEF." + "c".repeat(80)
        assertTrue(CloudSessionStore.put(validSession, 1_000L))
        assertTrue(CloudSessionStore.put(second, 2_000L))
        assertEquals(second, CloudSessionStore.get(2_001L))
        CloudSessionStore.clear()
        assertNull(CloudSessionStore.get(2_002L))
    }
}
