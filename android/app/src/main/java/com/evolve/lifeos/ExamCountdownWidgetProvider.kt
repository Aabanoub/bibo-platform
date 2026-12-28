package com.evolve.lifeos

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

class ExamCountdownWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        EvolveSyncWorker.enqueueImmediateSync(context)
        for (widgetId in appWidgetIds) {
            renderWidget(context, appWidgetManager, widgetId)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_REFRESH) {
            EvolveSyncWorker.enqueueImmediateSync(context)
            WidgetUpdater.updateAllWidgets(context)
        }
    }

    companion object {
        const val ACTION_REFRESH = "com.evolve.lifeos.ACTION_REFRESH_WIDGETS"

        fun renderWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_exam_countdown)
            val token = EvolvePrefs.getToken(context)
            val cached = EvolvePrefs.getLastSyncJson(context)

            if (token.isNullOrBlank()) {
                views.setTextViewText(R.id.exam_title, "Connect Evolve Widgets")
                views.setTextViewText(R.id.exam_countdown_big, "Tap to Link")
                views.setTextViewText(
                    R.id.exam_subline,
                    "Link once in Settings to sync exams & alerts live"
                )
            } else {
                val exam = cached?.optJSONObject("primaryExam")
                if (exam != null) {
                    val title = exam.optString("title", "Upcoming Exam")
                    val daysLeft = exam.optInt("daysLeft", 0)
                    val hoursLeft = exam.optInt("hoursLeft", 0)
                    val rem = exam.optInt("remainingTasks", 0)
                    val done = exam.optInt("completedTasks", 0)

                    val countdownText = when {
                        daysLeft > 1 -> "$daysLeft days left"
                        daysLeft == 1 -> "Tomorrow (${hoursLeft}h)"
                        hoursLeft > 0 -> "${hoursLeft}h left today!"
                        else -> "Exam Today!"
                    }

                    val subText = if (rem + done > 0) {
                        "$rem lesson${if (rem == 1) "" else "s"} left • $done/${rem + done} done"
                    } else {
                        "Tap to open Exam Survival"
                    }

                    views.setTextViewText(R.id.exam_title, title)
                    views.setTextViewText(R.id.exam_countdown_big, countdownText)
                    views.setTextViewText(R.id.exam_subline, subText)
                } else {
                    val stats = cached?.optJSONObject("stats")
                    val openTasks = stats?.optInt("openTasks", 0) ?: 0
                    views.setTextViewText(R.id.exam_title, "No Urgent Exams")
                    views.setTextViewText(R.id.exam_countdown_big, "All Clear")
                    views.setTextViewText(
                        R.id.exam_subline,
                        "$openTasks active task${if (openTasks == 1) "" else "s"} in workspace"
                    )
                }
            }

            // Root tap intent: open setup if unlinked, else open /tasks
            val rootIntent = if (token.isNullOrBlank()) {
                Intent(context, CompanionSetupActivity::class.java)
            } else {
                Intent(context, MainTwaActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("${BuildConfig.BASE_WEB_URL}/tasks")
                }
            }
            val rootPending = PendingIntent.getActivity(
                context,
                appWidgetId + 2000,
                rootIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_exam_root, rootPending)

            // Refresh tap intent
            val refreshIntent = Intent(context, ExamCountdownWidgetProvider::class.java).apply {
                action = ACTION_REFRESH
            }
            val refreshPending = PendingIntent.getBroadcast(
                context,
                appWidgetId + 3000,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.btn_exam_refresh, refreshPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
