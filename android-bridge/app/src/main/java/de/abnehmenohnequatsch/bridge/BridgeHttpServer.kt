package de.abnehmenohnequatsch.bridge

import android.content.Context
import android.content.Intent
import android.net.Uri
import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject
import java.security.MessageDigest

class BridgeHttpServer(
    private val appContext: Context,
    private val bearerToken: String
) : NanoHTTPD("127.0.0.1", 8765) {

    private val dashboardOrigin = "https://sakurachris0-max.github.io"

    init { require(bearerToken.isNotBlank()) { "Bearer token must not be empty" } }

    override fun serve(session: IHTTPSession): Response {
        if (session.uri == "/ping" && session.method == Method.GET) {
            return json(Response.Status.OK, JSONObject().put("ok", true).put("service", "chatgpt-android-bridge").put("apiVersion", 1))
        }
        if ((session.uri == "/cloud-session" || session.uri == "/cloud-session/clear") && session.method == Method.OPTIONS) {
            return cloudSessionPreflight(session)
        }
        if (!authorized(session)) {
            return json(Response.Status.UNAUTHORIZED, JSONObject().put("error", "unauthorized"))
        }
        return when {
            session.uri == "/state" && session.method == Method.GET -> json(
                Response.Status.OK,
                JSONObject().put("ok", true)
                    .put("accessibilityConnected", BridgeAccessibilityService.instance != null)
                    .put("apiVersion", 1)
            )
            session.uri == "/browser" && session.method == Method.GET -> {
                val accessibility = BridgeAccessibilityService.instance
                    ?: return json(Response.Status.SERVICE_UNAVAILABLE, JSONObject().put("ok", false).put("error", "accessibility_not_connected"))
                json(Response.Status.OK, accessibility.browserSnapshot())
            }
            session.uri == "/open" && session.method == Method.POST -> handleOpen(session)
            session.uri == "/cloud-session" && session.method == Method.POST -> storeCloudSession(session)
            session.uri == "/cloud-session" && session.method == Method.GET -> readCloudSession(session)
            session.uri == "/cloud-session/clear" && session.method == Method.POST -> clearCloudSession(session)
            session.uri == "/approval-request" && session.method == Method.POST -> createApprovalRequest(session)
            session.uri.startsWith("/approval-request/") && session.uri.endsWith("/execute") && session.method == Method.POST ->
                executeApprovedRequest(session)
            session.uri.startsWith("/approval-request/") && session.method == Method.GET -> approvalRequestStatus(session)
            else -> json(Response.Status.NOT_FOUND, JSONObject().put("error", "not_found"))
        }
    }

    private fun authorized(session: IHTTPSession): Boolean {
        val header = session.headers["authorization"] ?: return false
        if (!header.startsWith("Bearer ")) return false
        return MessageDigest.isEqual(
            header.removePrefix("Bearer ").toByteArray(Charsets.UTF_8),
            bearerToken.toByteArray(Charsets.UTF_8)
        )
    }

    private fun cloudSessionPreflight(session: IHTTPSession): Response {
        val origin = session.headers["origin"]
        val requestedMethod = session.headers["access-control-request-method"]
        val requestedHeaders = (session.headers["access-control-request-headers"] ?: "")
            .split(",").map { it.trim().lowercase() }.filter { it.isNotEmpty() }.toSet()
        if (origin != dashboardOrigin || requestedMethod != "POST" ||
            !requestedHeaders.all { it == "authorization" || it == "content-type" }) {
            return json(Response.Status.FORBIDDEN, JSONObject().put("error", "origin_or_preflight_not_allowed"))
        }
        return newFixedLengthResponse(Response.Status.NO_CONTENT, "text/plain", "").apply {
            addHeader("Access-Control-Allow-Origin", dashboardOrigin)
            addHeader("Access-Control-Allow-Methods", "POST, OPTIONS")
            addHeader("Access-Control-Allow-Headers", "Authorization, Content-Type")
            addHeader("Access-Control-Allow-Private-Network", "true")
            addHeader("Access-Control-Max-Age", "300")
            addHeader("Vary", "Origin")
            addHeader("Cache-Control", "no-store")
        }
    }

    private fun storeCloudSession(session: IHTTPSession): Response {
        if (session.headers["origin"] != dashboardOrigin) {
            return json(Response.Status.FORBIDDEN, JSONObject().put("error", "dashboard_origin_required"))
        }
        if (!(session.headers["content-type"] ?: "").lowercase().contains("application/json")) {
            return cloudJson(Response.Status.UNSUPPORTED_MEDIA_TYPE, JSONObject().put("error", "application_json_required"))
        }
        val length = session.headers["content-length"]?.toLongOrNull() ?: 0L
        if (length !in 1..5000) return cloudJson(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_body_size"))
        return try {
            val files = HashMap<String, String>()
            session.parseBody(files)
            val raw = files["postData"] ?: return cloudJson(Response.Status.BAD_REQUEST, JSONObject().put("error", "missing_body"))
            val body = JSONObject(raw)
            if (body.length() != 1 || !body.has("session")) {
                return cloudJson(Response.Status.BAD_REQUEST, JSONObject().put("error", "expected_only_session"))
            }
            val value = body.optString("session")
            if (!CloudSessionStore.put(value)) {
                return cloudJson(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_encrypted_session"))
            }
            cloudJson(Response.Status.OK, JSONObject().put("ok", true).put("expiresInSeconds", CloudSessionStore.expiresInSeconds))
        } catch (_: Exception) {
            cloudJson(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_request"))
        }
    }

    private fun readCloudSession(session: IHTTPSession): Response {
        // Browser-origin reads are intentionally denied. Only a local MCP process
        // without an Origin header may retrieve the session using the bridge token.
        if (!session.headers["origin"].isNullOrBlank()) {
            return json(Response.Status.FORBIDDEN, JSONObject().put("error", "local_process_only"))
        }
        val value = CloudSessionStore.get()
            ?: return json(Response.Status.NOT_FOUND, JSONObject().put("error", "cloud_session_unavailable"))
        return json(Response.Status.OK, JSONObject().put("session", value).put("expiresInSeconds", CloudSessionStore.expiresInSeconds))
    }

    private fun clearCloudSession(session: IHTTPSession): Response {
        if (session.headers["origin"] != dashboardOrigin) {
            return json(Response.Status.FORBIDDEN, JSONObject().put("error", "dashboard_origin_required"))
        }
        CloudSessionStore.clear()
        return cloudJson(Response.Status.OK, JSONObject().put("ok", true))
    }

    private fun cloudJson(status: Response.IStatus, body: JSONObject): Response =
        json(status, body).apply {
            addHeader("Access-Control-Allow-Origin", dashboardOrigin)
            addHeader("Vary", "Origin")
            addHeader("Access-Control-Allow-Private-Network", "true")
        }

    private fun createApprovalRequest(session: IHTTPSession): Response {
        if (!session.headers["origin"].isNullOrBlank()) {
            return json(Response.Status.FORBIDDEN, JSONObject().put("error", "local_process_only"))
        }
        if (!(session.headers["content-type"] ?: "").lowercase().contains("application/json")) {
            return json(Response.Status.UNSUPPORTED_MEDIA_TYPE, JSONObject().put("error", "application_json_required"))
        }
        val length = session.headers["content-length"]?.toLongOrNull() ?: 0L
        if (length !in 1..65_536) return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_body_size"))
        return try {
            val files = HashMap<String, String>()
            session.parseBody(files)
            val raw = files["postData"] ?: return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "missing_body"))
            val body = JSONObject(raw)
            val action = body.optString("action")
            val pageUrl = body.optString("pageUrl")
            val browserSessionId = body.optString("browserSessionId")
            val targetKeys = listOf("viewId", "text", "contentDescription").filter { body.has(it) }
            val allowedKeys = setOf("action", "pageUrl", "browserSessionId") +
                targetKeys + if (action == "fill") setOf("value") else emptySet()
            val actualKeys = mutableSetOf<String>()
            val iterator = body.keys()
            while (iterator.hasNext()) actualKeys += iterator.next()
            val value = if (body.has("value") && !body.isNull("value") && body.opt("value") is String) {
                body.optString("value")
            } else null
            val targetJson = JSONObject().put(targetKeys.singleOrNull() ?: "", body.opt(targetKeys.singleOrNull() ?: ""))
            val target = NativeTargetDescriptor.fromJson(targetJson)
            val parsedUrl = Uri.parse(pageUrl)
            if (action !in setOf("click", "fill") ||
                targetKeys.size != 1 ||
                actualKeys != allowedKeys ||
                (action == "fill" && (value == null || body.opt("value") !is String)) ||
                (action == "click" && body.has("value")) ||
                parsedUrl.scheme !in listOf("http", "https") || parsedUrl.host.isNullOrBlank() ||
                !parsedUrl.userInfo.isNullOrEmpty()) {
                return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_approval_request"))
            }
            val request = ApprovalRequestStore.create(action, target!!, value, pageUrl, browserSessionId)
                ?: return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "approval_request_rejected"))
            if (!ApprovalNotifier.show(appContext, request)) {
                ApprovalRequestStore.decide(request.id, false)
                ApprovalRequestStore.readStatus(request.id)
                return json(Response.Status.SERVICE_UNAVAILABLE, JSONObject().put("error", "approval_notifications_disabled"))
            }
            json(Response.Status.ACCEPTED, JSONObject().put("ok", true).put("requestId", request.id).put("expiresInSeconds", 30))
        } catch (_: Exception) {
            json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_approval_request"))
        }
    }

    private fun approvalRequestStatus(session: IHTTPSession): Response {
        if (!session.headers["origin"].isNullOrBlank()) {
            return json(Response.Status.FORBIDDEN, JSONObject().put("error", "local_process_only"))
        }
        val id = session.uri.removePrefix("/approval-request/")
        if (!Regex("^[0-9a-fA-F-]{36}$").matches(id)) {
            return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_request_id"))
        }
        val result = ApprovalRequestStore.readStatus(id)
        return json(Response.Status.OK, JSONObject().put("status", result.status)
            .put("browserSessionId", result.browserSessionId))
    }

    /**
     * Consume and execute an approved request exactly once. The request body
     * carries only the original session id; action, target and value are read
     * from the immutable in-memory approval record, never from this call.
     */
    private fun executeApprovedRequest(session: IHTTPSession): Response {
        if (!session.headers["origin"].isNullOrBlank()) {
            return json(Response.Status.FORBIDDEN, JSONObject().put("error", "local_process_only"))
        }
        if (!(session.headers["content-type"] ?: "").lowercase().contains("application/json")) {
            return json(Response.Status.UNSUPPORTED_MEDIA_TYPE, JSONObject().put("error", "application_json_required"))
        }
        val length = session.headers["content-length"]?.toLongOrNull() ?: 0L
        if (length !in 1..1024) return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_body_size"))
        val accessibility = BridgeAccessibilityService.instance
            ?: return json(Response.Status.SERVICE_UNAVAILABLE, JSONObject().put("error", "accessibility_not_connected"))
        val id = session.uri.removePrefix("/approval-request/").removeSuffix("/execute")
        if (!Regex("^[0-9a-fA-F-]{36}$").matches(id)) {
            return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_request_id"))
        }
        return try {
            val files = HashMap<String, String>()
            session.parseBody(files)
            val raw = files["postData"] ?: return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "missing_body"))
            val body = JSONObject(raw)
            if (body.length() != 1 || !body.has("browserSessionId") || body.opt("browserSessionId") !is String) {
                return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_execution_request"))
            }
            val browserSessionId = body.optString("browserSessionId")
            val request = ApprovalRequestStore.consumeApproved(id, browserSessionId)
                ?: return json(Response.Status.CONFLICT, JSONObject().put("error", "approval_not_approved_or_expired"))
            val result = accessibility.executeApproved(request, browserSessionId)
            val status = if (result.optBoolean("executed", false)) Response.Status.OK else Response.Status.CONFLICT
            json(status, result)
        } catch (_: Exception) {
            json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_execution_request"))
        }
    }

    private fun handleOpen(session: IHTTPSession): Response {
        val length = session.headers["content-length"]?.toLongOrNull() ?: 0L
        if (length !in 1..4096) return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_body_size"))
        return try {
            val files = HashMap<String, String>()
            session.parseBody(files)
            val raw = files["postData"] ?: return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "missing_body"))
            val uri = Uri.parse(JSONObject(raw).optString("url"))
            if (uri.scheme != "https" || uri.host.isNullOrBlank() || !uri.userInfo.isNullOrEmpty()) {
                return json(Response.Status.BAD_REQUEST, JSONObject().put("error", "https_url_required"))
            }
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage("com.android.chrome")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            appContext.startActivity(intent)
            json(Response.Status.OK, JSONObject().put("ok", true).put("opened", true))
        } catch (_: Exception) {
            json(Response.Status.BAD_REQUEST, JSONObject().put("error", "invalid_request"))
        }
    }

    private fun json(status: Response.IStatus, body: JSONObject): Response =
        newFixedLengthResponse(status, "application/json; charset=utf-8", body.toString()).apply {
            addHeader("Cache-Control", "no-store")
            addHeader("X-Content-Type-Options", "nosniff")
            addHeader("Pragma", "no-cache")
        }
}
