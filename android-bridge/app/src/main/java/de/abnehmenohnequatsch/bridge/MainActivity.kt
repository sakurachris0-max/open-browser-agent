package de.abnehmenohnequatsch.bridge

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.core.app.ActivityCompat
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {
    private lateinit var status: TextView
    private lateinit var token: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 48, 32, 32) }
        root.addView(TextView(this).apply { text = "ChatGPT Android Bridge"; textSize = 24f })
        status = TextView(this).apply { text = "Server gestoppt"; setPadding(0, 20, 0, 12) }
        root.addView(status)
        root.addView(Button(this).apply { text = "Accessibility-Einstellungen öffnen"; setOnClickListener { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) } })
        root.addView(Button(this).apply { text = "API-Server starten"; setOnClickListener { startBridge() } })
        root.addView(Button(this).apply { text = "API-Server stoppen"; setOnClickListener { stopService(Intent(this@MainActivity, BridgeServerService::class.java)); status.text = "Server gestoppt"; token.text = "Kein Token" } })
        root.addView(TextView(this).apply { text = "Sitzungs-Bearer-Token (vertraulich):"; setPadding(0, 20, 0, 8) })
        token = TextView(this).apply { text = "Noch kein Token"; setTextIsSelectable(true); textSize = 12f }
        root.addView(token)
        root.addView(TextView(this).apply { text = "Nur localhost: 127.0.0.1:8765. Alle Endpunkte außer /ping verlangen den Bearer-Token. Die mobile Dashboard-Seite kann mit diesem Token eine kurzlebige GitHub-Sitzung an /cloud-session übertragen. Browser-Aktionen benötigen zusätzlich eine Android-Benachrichtigung und eine manuelle Einmal-Freigabe. Der MCP-Prozess liest sie lokal über GET /cloud-session. Sitzung bleibt nur im Arbeitsspeicher und läuft nach 10 Minuten ab. Kein Cloudflare Tunnel erforderlich."; textSize = 13f; setPadding(0, 20, 0, 0) })
        setContentView(root)
        ensureNotificationPermission()
        handleApprovalIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleApprovalIntent(intent)
    }

    private fun ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 8766)
        }
    }

    private fun handleApprovalIntent(source: Intent?) {
        val id = source?.getStringExtra("approval_id") ?: return
        val request = ApprovalRequestStore.run {
            // The request details are intentionally retrieved from the in-memory store.
            getForDisplay(id)
        }
        if (request == null) {
            Toast.makeText(this, "Freigabeanfrage ist abgelaufen.", Toast.LENGTH_LONG).show()
            return
        }
        val details = buildString {
            append("Website: ").append(request.pageUrl).append("\n\n")
            append("Aktion: ").append(request.action.uppercase()).append("\n")
            val targetLabel = when (request.target.kind) {
                NativeTargetDescriptor.Kind.VIEW_ID -> "View-ID"
                NativeTargetDescriptor.Kind.TEXT -> "Exakter Text"
                NativeTargetDescriptor.Kind.CONTENT_DESCRIPTION -> "Content-Description"
            }
            append("Ziel ($targetLabel): ").append(request.target.value)
            if (request.action == "fill") {
                append("\n\nEinzutragender Inhalt:\n").append(request.value.orEmpty())
            }
            append("\n\nDie Freigabe gilt nur für diese eine Aktion und diese Browser-Sitzung.")
        }
        AlertDialog.Builder(this)
            .setTitle("Browser-Aktion prüfen")
            .setMessage(details)
            .setNegativeButton("Ablehnen") { _, _ ->
                ApprovalRequestStore.decide(id, false)
                ApprovalNotifier.cancel(this, id)
                moveTaskToBack(true)
            }
            .setPositiveButton("Einmalig freigeben") { _, _ ->
                val accepted = ApprovalRequestStore.decide(id, true)
                ApprovalNotifier.cancel(this, id)
                Toast.makeText(this, if (accepted) "Einmalige Freigabe erteilt." else "Anfrage abgelaufen.", Toast.LENGTH_LONG).show()
                // Return to Chrome so the approved action is checked and executed
                // against the same foreground browser session.
                moveTaskToBack(true)
            }
            .setOnCancelListener {
                ApprovalRequestStore.decide(id, false)
                ApprovalNotifier.cancel(this, id)
                moveTaskToBack(true)
            }
            .show()
    }

    private fun startBridge() {
        val secret = BridgeServerService.newToken()
        token.text = secret
        val intent = Intent(this, BridgeServerService::class.java).putExtra(BridgeServerService.EXTRA_TOKEN, secret)
        try {
            ContextCompat.startForegroundService(this, intent)
            status.text = "Start angefordert · 127.0.0.1:8765"
        } catch (_: Exception) {
            token.text = "Token verworfen"
            status.text = "Start fehlgeschlagen"
        }
    }
}
