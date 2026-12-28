package com.evolve.lifeos

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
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

            val rowIds = intArrayOf(R.id.task_row_1, R.id.task_row_2, R.id.task_row_3)
            val titleIds = intArrayOf(R.id.task_title_1, R.id.task_title_2, R.id.task_title_3)
            val metaIds = intArrayOf(R.id.task_meta_1, R.id.task_meta_2, R.id.task_meta_3)
            val checkIds = intArrayOf(R.id.task_check_1, R.id.task_check_2, R.id.task_check_3)

            for (rowId in rowIds) {
                views.setViewVisibility(rowId, View.GONE)
            }

            if (token.isNullOrBlank()) {
                views.setTextViewText(R.id.tasks_stats_badge, "Unlinked")
                views.setViewVisibility(R.id.tasks_empty_msg, View.VISIBLE)
                views.setTextViewText(
                    R.id.tasks_empty_msg,
                    "Tap here to connect Evolve Widgets & Notifications."
                )
            } else {
                val stats = cached?.optJSONObject("stats")
                val openTasks = stats?.optInt("openTasks", 0) ?: 0
                val habitsDone = stats?.optInt("habitsDoneToday", 0) ?: 0
                val habitsTotal = stats?.optInt("habitsTotalToday", 0) ?: 0
                views.setTextViewText(
                    R.id.tasks_stats_badge,
                    "$openTasks open • $habitsDone/$habitsTotal habits"
                )

                val tasksArr = cached?.optJSONArray("todayTasks")
                val count = minOf(3, tasksArr?.length() ?: 0)
                if (count == 0) {
                    views.setViewVisibility(R.id.tasks_empty_msg, View.VISIBLE)
                    views.setTextViewText(
                        R.id.tasks_empty_msg,
                        "All caught up! Tap to add tasks or plan tomorrow."
                    )
                } else {
                    views.setViewVisibility(R.id.tasks_empty_msg, View.GONE)
                    for (i in 0 until count) {
                        val t = tasksArr!!.optJSONObject(i) ?: continue
                        val taskId = t.optString("id")
                        val title = t.optString("title", "Task")
                        val priority = t.optString("priority", "medium").uppercase()
                        val folderName = t.optString("folderName", "")
                        val isOverdue = t.optBoolean("isOverdue", false)

                        val meta = buildString {
                            if (isOverdue) append("OVERDUE • ")
                            append(priority)
                            if (folderName.isNotBlank() && folderName != "null") {
                                append(" • ").append(folderName)
                            }
                        }

                        views.setViewVisibility(rowIds[i], View.VISIBLE)
                        views.setTextViewText(titleIds[i], title)
                        views.setTextViewText(metaIds[i], meta)

                        val completeIntent = Intent(context, TodayTasksWidgetProvider::class.java).apply {
                            action = ACTION_COMPLETE_TASK
                            putExtra(EXTRA_TASK_ID, taskId)
                        }
                        val completePending = PendingIntent.getBroadcast(
                            context,
                            appWidgetId * 10 + i + 4000,
                            completeIntent,
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                        )
                        views.setOnClickPendingIntent(checkIds[i], completePending)
                    }
                }
            }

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
                appWidgetId + 5000,
                rootIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_tasks_root, rootPending)

            val refreshIntent = Intent(context, TodayTasksWidgetProvider::class.java).apply {
                action = ACTION_REFRESH
            }
            val refreshPending = PendingIntent.getBroadcast(
                context,
                appWidgetId + 6000,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.btn_tasks_refresh, refreshPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
