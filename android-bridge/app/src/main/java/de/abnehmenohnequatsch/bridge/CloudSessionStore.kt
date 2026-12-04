package de.abnehmenohnequatsch.bridge

/**
 * Holds the encrypted, short-lived OAuth session only in process memory.
 * It is never written to Android storage or logs.
 */
object CloudSessionStore {
    private const val TTL_MS = 10 * 60 * 1000L
    private val tokenPattern = Regex("^[A-Za-z0-9_-]{16}\\.[A-Za-z0-9_-]{24,4096}$")
    private var value: String? = null
    private var expiresAtMs: Long = 0L

    @Synchronized
    fun put(session: String, nowMs: Long = System.nanoTime() / 1_000_000): Boolean {
        if (session.length > 4200 || !tokenPattern.matches(session)) return false
        value = session
        expiresAtMs = nowMs + TTL_MS
        return true
    }

    @Synchronized
    fun get(nowMs: Long = System.nanoTime() / 1_000_000): String? {
        if (nowMs >= expiresAtMs) {
            clear()
            return null
        }
        return value
    }

    @Synchronized
    fun clear() {
        value = null
        expiresAtMs = 0L
    }

    const val expiresInSeconds = 600
}
