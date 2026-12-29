package com.evolve.lifeos

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

object EvolveNotificationHelper {
    private const val CHANNEL_GROUP_WORKSPACE = "evolve_workspace_group"
    const val CHANNEL_EXAMS = "evolve_exams"
    const val CHANNEL_REMINDERS = "evolve_reminders"
    const val CHANNEL_BRIEFINGS = "evolve_briefings"

    private const val GROUP_KEY_EVOLVE = "com.evolve.lifeos.NOTIFICATIONS"
    private const val SUMMARY_NOTIFICATION_ID = 90001

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        manager.createNotificationChannelGroup(
            NotificationChannelGroup(CHANNEL_GROUP_WORKSPACE, "Evolve Workspace")
        )

        val exams = NotificationChannel(
            CHANNEL_EXAMS,
            "Exam Countdowns & Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            group = CHANNEL_GROUP_WORKSPACE
            description = "Critical exam countdown alerts and final 24-hour reminders"
            enableVibration(true)
            enableLights(true)
            lightColor = Color.parseColor("#F59E0B")
        }

        val reminders = NotificationChannel(
            CHANNEL_REMINDERS,
            "Task Reminders",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            group = CHANNEL_GROUP_WORKSPACE
            description = "Scheduled task deadlines and study reminders with quick actions"
            enableVibration(true)
            enableLights(true)
            lightColor = Color.parseColor("#3B82F6")
        }

        val briefings = NotificationChannel(
            CHANNEL_BRIEFINGS,
            "Daily Briefings & Summaries",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            group = CHANNEL_GROUP_WORKSPACE
            description = "Daily Evolve progress summaries and workspace updates"
        }

        manager.createNotificationChannels(listOf(exams, reminders, briefings))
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

        val notificationId = uniqueKey.hashCode()
        val targetPath = if (actionPath.startsWith("/")) actionPath else "/$actionPath"
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        val launchPending = PendingIntent.getActivity(
            context,
            notificationId,
            Intent(context, MainActivity::class.java).apply {
                action = Intent.ACTION_VIEW
                data = Uri.parse("evolve://open?path=${Uri.encode(targetPath)}")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            pendingFlags
        )

        val isExam = category == "countdown"
        val isReminder = category == "task" || category == "reminder"

        val channelId = when {
            isExam -> CHANNEL_EXAMS
            isReminder -> CHANNEL_REMINDERS
            else -> CHANNEL_BRIEFINGS
        }

        val accentColor = Color.parseColor(if (isExam) "#F59E0B" else "#3B82F6")

        val publicFallback = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_evolve_notification)
            .setContentTitle(if (isExam) "Evolve Exam Alert" else "Evolve Reminder")
            .setContentText("Unlock to view details")
            .setColor(accentColor)
            .build()

        val builder = NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_evolve_notification)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setColor(accentColor)
            .setPriority(
                if (isExam || isReminder) {
                    NotificationCompat.PRIORITY_HIGH
                } else {
                    NotificationCompat.PRIORITY_DEFAULT
                }
            )
            .setCategory(
                when {
                    isExam -> NotificationCompat.CATEGORY_EVENT
                    isReminder -> NotificationCompat.CATEGORY_REMINDER
                    else -> NotificationCompat.CATEGORY_STATUS
                }
            )
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicFallback)
            .setGroup(GROUP_KEY_EVOLVE)
            .setAutoCancel(true)
            .setContentIntent(launchPending)

        // Interactive 1-tap action button for task reminders ("Mark Done")
        if (uniqueKey.startsWith("task_rem:")) {
            val taskId = uniqueKey.split(":").getOrNull(1).orEmpty()
            if (taskId.isNotBlank()) {
                val doneIntent = Intent(context, NotificationActionReceiver::class.java).apply {
                    action = NotificationActionReceiver.ACTION_MARK_TASK_DONE
                    putExtra(NotificationActionReceiver.EXTRA_TASK_ID, taskId)
                    putExtra(NotificationActionReceiver.EXTRA_NOTIFICATION_ID, notificationId)
                }
                val donePending = PendingIntent.getBroadcast(
                    context,
                    notificationId + 17,
                    doneIntent,
                    pendingFlags
                )
                builder.addAction(0, "Mark Done", donePending)
            }
        }

        // Quick jump to Focus Mode for exam countdown alerts
        if (isExam) {
            val focusPending = PendingIntent.getActivity(
                context,
                notificationId + 31,
                Intent(context, MainActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("evolve://open?path=%2Ffocus")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                },
                pendingFlags
            )
            builder.addAction(0, "Start Focus", focusPending)
        }

        NotificationManagerCompat.from(context).notify(notificationId, builder.build())
    }

    fun showGroupSummary(context: Context, titles: List<String>) {
        if (titles.size < 2) return
        if (!EvolvePrefs.isNotificationsEnabled(context)) return
        if (!hasNotificationPermission(context)) return
        ensureChannels(context)

        val inbox = NotificationCompat.InboxStyle()
            .setSummaryText("Evolve • ${titles.size} updates")
        for (line in titles.take(5)) {
            inbox.addLine(line)
        }

        val openPending = PendingIntent.getActivity(
            context,
            SUMMARY_NOTIFICATION_ID,
            Intent(context, MainActivity::class.java).apply {
                action = Intent.ACTION_VIEW
                data = Uri.parse("evolve://open?path=%2Ftasks")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val summary = NotificationCompat.Builder(context, CHANNEL_REMINDERS)
            .setSmallIcon(R.drawable.ic_evolve_notification)
            .setContentTitle("${titles.size} Evolve updates")
            .setContentText(titles.first())
            .setColor(Color.parseColor("#3B82F6"))
            .setStyle(inbox)
            .setGroup(GROUP_KEY_EVOLVE)
            .setGroupSummary(true)
            .setAutoCancel(true)
            .setContentIntent(openPending)
            .build()

        NotificationManagerCompat.from(context).notify(SUMMARY_NOTIFICATION_ID, summary)
    }
}
