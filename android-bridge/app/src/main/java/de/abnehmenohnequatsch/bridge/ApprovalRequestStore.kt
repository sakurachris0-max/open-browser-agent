package de.abnehmenohnequatsch.bridge

import java.util.UUID

data class BridgeApproval(
    val id: String,
    val action: String,
    val selector: String,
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
    fun create(action: String, selector: String, value: String?, pageUrl: String, browserSessionId: String): BridgeApproval? {
        prune()
        if (action !in setOf("click", "fill") || selector.isBlank() || selector.length > 1000 ||
            pageUrl.length > 2048 || runCatching { UUID.fromString(browserSessionId) }.isFailure ||
            (action == "fill" && (value == null || value.length > 20_000)) ||
            (action == "click" && value != null) || requests.values.count { it.status == "pending" } >= MAX_PENDING) return null
        val request = BridgeApproval(
            UUID.randomUUID().toString(), action, selector, value, pageUrl, browserSessionId,
            (System.nanoTime() / 1_000_000L) + TTL_MS
        )
        requests[request.id] = request
        return request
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
        val now = (System.nanoTime() / 1_000_000L)
        val iterator = requests.iterator()
        while (iterator.hasNext()) {
            val item = iterator.next().value
            if (item.expiresAtElapsedMs <= now) iterator.remove()
        }
    }
}
