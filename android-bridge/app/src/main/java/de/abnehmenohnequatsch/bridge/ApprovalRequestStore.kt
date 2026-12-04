package de.abnehmenohnequatsch.bridge

import java.net.URI
import java.util.UUID

data class BridgeApproval(
    val id: String,
    val action: String,
    val target: NativeTargetDescriptor,
    val value: String?,
    val pageUrl: String,
    val browserSessionId: String,
    val expiresAtElapsedMs: Long,
    var status: String = "pending"
)

data class ApprovalStatus(val status: String, val browserSessionId: String?)

object ApprovalRequestStore {
    private const val TTL_MS = 30_000L
    private const val MAX_PENDING = 20
    private val requests = linkedMapOf<String, BridgeApproval>()

    @Synchronized
    fun create(
        action: String,
        target: NativeTargetDescriptor,
        value: String?,
        pageUrl: String,
        browserSessionId: String
    ): BridgeApproval? {
        prune()
        val safeOrigin = canonicalOrigin(pageUrl) ?: return null
        if (action !in setOf("click", "fill") ||
            target.value.isBlank() ||
            (target.kind == NativeTargetDescriptor.Kind.VIEW_ID && target.value.length > 200) ||
            (target.kind != NativeTargetDescriptor.Kind.VIEW_ID && target.value.length > 500) ||
            runCatching { UUID.fromString(browserSessionId) }.isFailure ||
            (action == "fill" && (value == null || value.length > 20_000)) ||
            (action == "click" && value != null) ||
            requests.values.count { it.status == "pending" } >= MAX_PENDING
        ) return null

        val request = BridgeApproval(
            UUID.randomUUID().toString(), action, target, value, safeOrigin, browserSessionId,
            (System.nanoTime() / 1_000_000L) + TTL_MS
        )
        requests[request.id] = request
        return request
    }

    private fun canonicalOrigin(raw: String): String? {
        if (raw.length !in 1..2048) return null
        return try {
            val uri = URI(raw)
            val scheme = uri.scheme?.lowercase() ?: return null
            val host = uri.host?.lowercase()?.takeIf { it.isNotBlank() } ?: return null
            if (scheme !in setOf("http", "https") || uri.rawUserInfo != null ||
                (uri.rawPath.isNotEmpty() && uri.rawPath != "/") ||
                uri.rawQuery != null || uri.rawFragment != null ||
                uri.port > 65535) return null
            val port = when {
                uri.port == 80 && scheme == "http" -> -1
                uri.port == 443 && scheme == "https" -> -1
                else -> uri.port
            }
            URI(scheme, null, host, port, null, null, null).toASCIIString()
        } catch (_: Exception) { null }
    }

    @Synchronized
    fun decide(id: String, approve: Boolean): Boolean {
        prune()
        val request = requests[id] ?: return false
        if (request.status != "pending") return false
        request.status = if (approve) "approved" else "denied"
        return true
    }

    @Synchronized
    fun getForDisplay(id: String): BridgeApproval? {
        prune()
        return requests[id]?.takeIf { it.status == "pending" }
    }

    @Synchronized
    fun readStatus(id: String): ApprovalStatus {
        prune()
        val request = requests[id] ?: return ApprovalStatus("expired", null)
        val result = ApprovalStatus(request.status, request.browserSessionId)
        if (request.status == "approved" || request.status == "denied") requests.remove(id)
        return result
    }

    @Synchronized
    fun clear() { requests.clear() }

    private fun prune() {
        val now = System.nanoTime() / 1_000_000L
        val iterator = requests.iterator()
        while (iterator.hasNext()) {
            if (iterator.next().value.expiresAtElapsedMs <= now) iterator.remove()
        }
    }
}
