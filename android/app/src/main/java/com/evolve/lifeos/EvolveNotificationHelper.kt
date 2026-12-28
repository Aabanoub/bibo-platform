package com.evolve.lifeos

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

object EvolveNotificationHelper {
    const val CHANNEL_REMINDERS = "evolve_reminders"
    const val CHANNEL_BRIEFINGS = "evolve_briefings"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val reminders = NotificationChannel(
            CHANNEL_REMINDERS,
            "Task & Exam Reminders",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Urgent task deadlines, study reminders, and exam countdown alerts"
            enableVibration(true)
        }

        val briefings = NotificationChannel(
            CHANNEL_BRIEFINGS,
            "Daily Briefings & Progress",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Daily Evolve summaries and workspace updates"
        }

        manager.createNotificationChannel(reminders)
        manager.createNotificationChannel(briefings)
    }

    fun hasNotificationPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun showNotification(
        context: Context,
        uniqueKey: String,
        title: String,
        message: String,
        category: String = "reminder",
        actionPath: String = "/"
    ) {
        if (!EvolvePrefs.isNotificationsEnabled(context)) return
        ensureChannels(context)
        if (!hasNotificationPermission(context)) return

        val targetPath = if (actionPath.startsWith("/")) actionPath else "/$actionPath"
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = Uri.parse("evolve://open?path=${Uri.encode(targetPath)}")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pendingIntent = PendingIntent.getActivity(
            context,
            uniqueKey.hashCode(),
            launchIntent,
            pendingFlags
        )

        val channelId = if (category == "task" || category == "countdown" || category == "reminder") {
            CHANNEL_REMINDERS
        } else {
            CHANNEL_BRIEFINGS
        }

        val notification = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_evolve_notification)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setPriority(
                if (channelId == CHANNEL_REMINDERS) {
                    NotificationCompat.PRIORITY_HIGH
                } else {
                    NotificationCompat.PRIORITY_DEFAULT
                }
            )
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(context).notify(uniqueKey.hashCode(), notification)
    }
}
