package de.abnehmenohnequatsch.bridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import java.security.SecureRandom
import android.util.Base64

class BridgeServerService : Service() {
    private var server: BridgeHttpServer? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val token = intent?.getStringExtra(EXTRA_TOKEN).orEmpty()
        if (token.isBlank()) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (server == null) {
            startForeground(NOTIFICATION_ID, buildNotification())
            try {
                server = BridgeHttpServer(applicationContext, token).also {
                    it.start(SOCKET_READ_TIMEOUT, false)
                }
            } catch (_: Exception) {
                server?.stop()
                server = null
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf(startId)
                return START_NOT_STICKY
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        server?.stop()
        server = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(CHANNEL_ID, "Android Bridge", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification = NotificationCompat.Builder(this, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
        .setContentTitle("ChatGPT Android Bridge aktiv")
        .setContentText("Lokaler API-Server auf 127.0.0.1:8765")
        .setOngoing(true)
        .build()

    companion object {
        const val EXTRA_TOKEN = "bridge_token"
        private const val CHANNEL_ID = "android_bridge_server"
        private const val NOTIFICATION_ID = 8765

        fun newToken(): String {
            val bytes = ByteArray(32)
            SecureRandom().nextBytes(bytes)
            return Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        }
    }
}
