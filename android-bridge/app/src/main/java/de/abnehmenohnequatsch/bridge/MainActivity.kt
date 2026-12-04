package de.abnehmenohnequatsch.bridge

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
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
        root.addView(TextView(this).apply { text = "Nur localhost: 127.0.0.1:8765. Alle Endpunkte außer /ping verlangen den Bearer-Token. Die mobile Dashboard-Seite kann mit diesem Token eine kurzlebige GitHub-Sitzung an /cloud-session übertragen. Der MCP-Prozess liest sie lokal über GET /cloud-session. Sitzung bleibt nur im Arbeitsspeicher und läuft nach 10 Minuten ab. Kein Cloudflare Tunnel erforderlich."; textSize = 13f; setPadding(0, 20, 0, 0) })
        setContentView(root)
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
