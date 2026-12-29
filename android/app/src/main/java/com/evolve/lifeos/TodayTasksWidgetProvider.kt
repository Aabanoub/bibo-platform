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

class TodayTasksWidgetProvider : AppWidgetProvider() {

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
        when (intent.action) {
            ACTION_REFRESH -> {
                EvolveSyncWorker.enqueueImmediateSync(context)
                WidgetUpdater.updateAllWidgets(context)
            }
            ACTION_COMPLETE_TASK -> {
                val taskId = intent.getStringExtra(EXTRA_TASK_ID) ?: return
                val token = EvolvePrefs.getToken(context) ?: return
                val pendingResult = goAsync()
                Thread {
                    try {
                        val ok = EvolveApiClient.completeTask(token, taskId)
                        if (ok) {
                            val (code, body) = EvolveApiClient.fetchSync(token)
                            if (code in 200..299 && !body.isNullOrBlank()) {
                                EvolvePrefs.saveLastSyncJson(context, body)
                            }
                        }
                        WidgetUpdater.updateAllWidgets(context)
                    } finally {
                        pendingResult.finish()
                    }
                }.start()
            }
        }
    }

    companion object {
        const val ACTION_REFRESH = "com.evolve.lifeos.ACTION_REFRESH_WIDGETS"
        const val ACTION_COMPLETE_TASK = "com.evolve.lifeos.ACTION_COMPLETE_TASK"
        const val EXTRA_TASK_ID = "extra_task_id"

        fun renderWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_today_tasks)
            val token = EvolvePrefs.getToken(context)
            val cached = EvolvePrefs.getLastSyncJson(context)

            val rowIds = intArrayOf(
                R.id.task_row_1,
                R.id.task_row_2,
                R.id.task_row_3,
                R.id.task_row_4
            )
            val titleIds = intArrayOf(
                R.id.task_title_1,
                R.id.task_title_2,
                R.id.task_title_3,
                R.id.task_title_4
            )
            val metaIds = intArrayOf(
                R.id.task_meta_1,
                R.id.task_meta_2,
                R.id.task_meta_3,
                R.id.task_meta_4
            )
            val dotIds = intArrayOf(
                R.id.task_dot_1,
                R.id.task_dot_2,
                R.id.task_dot_3,
                R.id.task_dot_4
            )
            val checkIds = intArrayOf(
                R.id.task_check_1,
                R.id.task_check_2,
                R.id.task_check_3,
                R.id.task_check_4
            )

            for (rowId in rowIds) {
                views.setViewVisibility(rowId, View.GONE)
            }

            if (token.isNullOrBlank()) {
                views.setTextViewText(R.id.tasks_stats_badge, "Unlinked")
                views.setTextViewText(R.id.tasks_footer_summary, "Link in Settings to sync live")
                views.setViewVisibility(R.id.tasks_empty_msg, View.VISIBLE)
                views.setTextViewText(
                    R.id.tasks_empty_msg,
                    "Tap here to connect Evolve Widgets & Alerts."
                )
            } else {
                val stats = cached?.optJSONObject("stats")
                val openTasks = stats?.optInt("openTasks", 0) ?: 0
                val doneToday = stats?.optInt("completedToday", 0) ?: 0
                val overdue = stats?.optInt("overdueTasks", 0) ?: 0
                val habitsDone = stats?.optInt("habitsDoneToday", 0) ?: 0
                val habitsTotal = stats?.optInt("habitsTotalToday", 0) ?: 0

                if (overdue > 0) {
                    views.setInt(
                        R.id.tasks_stats_badge,
                        "setBackgroundResource",
                        R.drawable.widget_badge_rose
                    )
                    views.setTextColor(R.id.tasks_stats_badge, Color.parseColor("#FDA4AF"))
                    views.setTextViewText(R.id.tasks_stats_badge, "$openTasks open • $overdue late")
                } else {
                    views.setInt(
                        R.id.tasks_stats_badge,
                        "setBackgroundResource",
                        R.drawable.widget_badge_bg
                    )
                    views.setTextColor(R.id.tasks_stats_badge, Color.parseColor("#BFDBFE"))
                    views.setTextViewText(R.id.tasks_stats_badge, "$openTasks open • $doneToday done")
                }

                views.setTextViewText(
                    R.id.tasks_footer_summary,
                    "Habits: $habitsDone/$habitsTotal  •  Done today: $doneToday"
                )

                val tasksArr = cached?.optJSONArray("todayTasks")
                val count = minOf(4, tasksArr?.length() ?: 0)
                if (count == 0) {
                    views.setViewVisibility(R.id.tasks_empty_msg, View.VISIBLE)
                    views.setTextViewText(
                        R.id.tasks_empty_msg,
                        "All caught up! Tap + Task to plan your day."
                    )
                } else {
                    views.setViewVisibility(R.id.tasks_empty_msg, View.GONE)
                    for (i in 0 until count) {
                        val t = tasksArr!!.optJSONObject(i) ?: continue
                        val taskId = t.optString("id")
                        val title = t.optString("title", "Task")
                        val priority = t.optString("priority", "medium").lowercase()
                        val folderName = t.optString("folderName", "")
                        val isOverdue = t.optBoolean("isOverdue", false)
                        val estMin = t.optInt("estimatedMinutes", 0)

                        val dotRes = when {
                            isOverdue || priority == "urgent" -> R.drawable.dot_urgent
                            priority == "high" -> R.drawable.dot_high
                            priority == "low" -> R.drawable.dot_low
                            else -> R.drawable.dot_medium
                        }

                        val meta = buildString {
                            if (isOverdue) append("OVERDUE • ")
                            if (estMin > 0) append("${formatDuration(estMin)}")
                            if (folderName.isNotBlank() && folderName != "null") {
                                if (isNotEmpty()) append(" • ")
                                append(folderName)
                            }
                            if (isEmpty()) append(priority.uppercase())
                        }

                        views.setViewVisibility(rowIds[i], View.VISIBLE)
                        views.setTextViewText(titleIds[i], title)
                        views.setTextViewText(metaIds[i], meta)
                        views.setImageViewResource(dotIds[i], dotRes)
                        views.setTextColor(
                            metaIds[i],
                            Color.parseColor(if (isOverdue) "#FDA4AF" else "#94A3B8")
                        )

                        val completePending = PendingIntent.getBroadcast(
                            context,
                            appWidgetId * 10 + i + 4000,
                            Intent(context, TodayTasksWidgetProvider::class.java).apply {
                                action = ACTION_COMPLETE_TASK
                                putExtra(EXTRA_TASK_ID, taskId)
                            },
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                        )
                        views.setOnClickPendingIntent(checkIds[i], completePending)
                    }
                }
            }

            val tasksPending = PendingIntent.getActivity(
                context,
                appWidgetId + 5000,
                Intent(context, MainActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("evolve://open?path=%2Ftasks")
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_tasks_root, tasksPending)
            views.setOnClickPendingIntent(R.id.btn_tasks_add, tasksPending)

            val refreshPending = PendingIntent.getBroadcast(
                context,
                appWidgetId + 6000,
                Intent(context, TodayTasksWidgetProvider::class.java).apply {
                    action = ACTION_REFRESH
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.btn_tasks_refresh, refreshPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        private fun formatDuration(minutes: Int): String {
            if (minutes < 60) return "${minutes}m"
            val h = minutes / 60
            val m = minutes % 60
            return if (m == 0) "${h}h" else "${h}h ${m}m"
        }
    }
}
