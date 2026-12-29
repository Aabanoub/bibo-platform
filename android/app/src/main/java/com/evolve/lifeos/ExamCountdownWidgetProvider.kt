package com.evolve.lifeos

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.view.View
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

            // Default neutral obsidian styling
            views.setInt(R.id.widget_exam_root, "setBackgroundResource", R.drawable.widget_bg)
            views.setInt(R.id.exam_badge, "setBackgroundResource", R.drawable.widget_badge_bg)
            views.setTextColor(R.id.exam_badge, Color.parseColor("#93C5FD"))
            views.setTextViewText(R.id.exam_badge, "NEXT EXAM")
            views.setViewVisibility(R.id.exam_time_chip, View.GONE)
            views.setViewVisibility(R.id.exam_progress_blue, View.VISIBLE)
            views.setViewVisibility(R.id.exam_progress_amber, View.GONE)
            views.setProgressBar(R.id.exam_progress_blue, 100, 0, false)

            if (token.isNullOrBlank()) {
                views.setTextViewText(R.id.exam_title, "Connect Evolve Widgets")
                views.setTextViewText(R.id.exam_countdown_big, "Tap to Link")
                views.setTextViewText(
                    R.id.exam_subline,
                    "Link once in Settings to sync exams live"
                )
            } else {
                val exam = cached?.optJSONObject("primaryExam")
                if (exam != null) {
                    val title = exam.optString("title", "Upcoming Exam")
                    val daysLeft = exam.optInt("daysLeft", 0)
                    val hoursLeft = exam.optInt("hoursLeft", 0)
                    val rem = exam.optInt("remainingTasks", 0)
                    val done = exam.optInt("completedTasks", 0)
                    val remMinutes = exam.optInt("remainingMinutes", 0)
                    val remLabel = exam.optString("remainingTimeLabel", "")
                    val total = rem + done
                    val pct = if (total > 0) ((done * 100) / total).coerceIn(0, 100) else 0

                    val isCritical = daysLeft <= 0
                    val isUrgent = !isCritical && daysLeft <= 2

                    when {
                        isCritical -> {
                            views.setInt(
                                R.id.widget_exam_root,
                                "setBackgroundResource",
                                R.drawable.widget_bg_critical
                            )
                            views.setInt(
                                R.id.exam_badge,
                                "setBackgroundResource",
                                R.drawable.widget_badge_rose
                            )
                            views.setTextColor(R.id.exam_badge, Color.parseColor("#FDA4AF"))
                            views.setTextViewText(R.id.exam_badge, "EXAM TODAY")
                            views.setViewVisibility(R.id.exam_progress_blue, View.GONE)
                            views.setViewVisibility(R.id.exam_progress_amber, View.VISIBLE)
                            views.setProgressBar(R.id.exam_progress_amber, 100, pct, false)
                        }
                        isUrgent -> {
                            views.setInt(
                                R.id.widget_exam_root,
                                "setBackgroundResource",
                                R.drawable.widget_bg_urgent
                            )
                            views.setInt(
                                R.id.exam_badge,
                                "setBackgroundResource",
                                R.drawable.widget_badge_amber
                            )
                            views.setTextColor(R.id.exam_badge, Color.parseColor("#FCD34D"))
                            views.setTextViewText(
                                R.id.exam_badge,
                                if (daysLeft == 1) "TOMORROW" else "URGENT"
                            )
                            views.setViewVisibility(R.id.exam_progress_blue, View.GONE)
                            views.setViewVisibility(R.id.exam_progress_amber, View.VISIBLE)
                            views.setProgressBar(R.id.exam_progress_amber, 100, pct, false)
                        }
                        else -> {
                            views.setProgressBar(R.id.exam_progress_blue, 100, pct, false)
                        }
                    }

                    val countdownText = when {
                        daysLeft > 1 -> "$daysLeft days left"
                        daysLeft == 1 -> "Tomorrow • ${hoursLeft}h"
                        hoursLeft > 0 -> "${hoursLeft}h left today"
                        else -> "Exam Today"
                    }

                    if (remMinutes > 0 && remLabel.isNotBlank() && remLabel != "0m") {
                        views.setViewVisibility(R.id.exam_time_chip, View.VISIBLE)
                        views.setTextViewText(R.id.exam_time_chip, "$remLabel left")
                    }

                    val subText = if (total > 0) {
                        "$rem lesson${if (rem == 1) "" else "s"} left • $done/$total done ($pct%)"
                    } else {
                        "Tap Study Plan to add lessons or review"
                    }

                    views.setTextViewText(R.id.exam_title, title)
                    views.setTextViewText(R.id.exam_countdown_big, countdownText)
                    views.setTextViewText(R.id.exam_subline, subText)
                } else {
                    val stats = cached?.optJSONObject("stats")
                    val openTasks = stats?.optInt("openTasks", 0) ?: 0
                    val doneToday = stats?.optInt("completedToday", 0) ?: 0
                    views.setInt(
                        R.id.exam_badge,
                        "setBackgroundResource",
                        R.drawable.widget_badge_emerald
                    )
                    views.setTextColor(R.id.exam_badge, Color.parseColor("#6EE7B7"))
                    views.setTextViewText(R.id.exam_badge, "ALL CLEAR")
                    views.setTextViewText(R.id.exam_title, "No Urgent Exams")
                    views.setTextViewText(R.id.exam_countdown_big, "Stay Consistent")
                    views.setTextViewText(
                        R.id.exam_subline,
                        "$openTasks open • $doneToday completed today"
                    )
                }
            }

            // Root & Study Plan tap -> Tasks
            val tasksPending = PendingIntent.getActivity(
                context,
                appWidgetId + 2000,
                Intent(context, MainActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("evolve://open?path=%2Ftasks")
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_exam_root, tasksPending)
            views.setOnClickPendingIntent(R.id.btn_exam_study, tasksPending)

            // Focus Mode button -> /focus
            val focusPending = PendingIntent.getActivity(
                context,
                appWidgetId + 2500,
                Intent(context, MainActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("evolve://open?path=%2Ffocus")
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.btn_exam_focus, focusPending)

            // Refresh tap
            val refreshPending = PendingIntent.getBroadcast(
                context,
                appWidgetId + 3000,
                Intent(context, ExamCountdownWidgetProvider::class.java).apply {
                    action = ACTION_REFRESH
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.btn_exam_refresh, refreshPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
