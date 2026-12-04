package de.abnehmenohnequatsch.bridge

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

object ApprovalNotifier {
    private const val CHANNEL_ID = "browser_action_approval"
    fun show(context: Context, request: BridgeApproval): Boolean {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        val manager = context.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            manager.getNotificationChannel(CHANNEL_ID) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Browser action approvals", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val channel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager.getNotificationChannel(CHANNEL_ID) else null
        if (channel != null && channel.importance == NotificationManager.IMPORTANCE_NONE) return false
        val intent = Intent(context, MainActivity::class.java).apply {
            action = "de.abnehmenohnequatsch.bridge.REVIEW_APPROVAL"
            putExtra("approval_id", request.id)
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pending = PendingIntent.getActivity(
            context, request.id.hashCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle("Browser-Aktion wartet auf Freigabe")
            .setContentText("Öffne die Bridge-App, um Ziel und Aktion zu prüfen.")
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        return try {
            NotificationManagerCompat.from(context).notify(request.id.hashCode(), notification)
            true
        } catch (_: SecurityException) { false }
    }

    fun cancel(context: Context, id: String) {
        NotificationManagerCompat.from(context).cancel(id.hashCode())
    }
}
