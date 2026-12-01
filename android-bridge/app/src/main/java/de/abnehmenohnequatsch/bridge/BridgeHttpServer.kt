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

    init { require(bearerToken.isNotBlank()) { "Bearer token must not be empty" } }

    override fun serve(session: IHTTPSession): Response {
        if (session.uri == "/ping" && session.method == Method.GET) {
            return json(Response.Status.OK, JSONObject().put("ok", true).put("service", "chatgpt-android-bridge").put("apiVersion", 1))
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
