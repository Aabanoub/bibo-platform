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

class HabitsWidgetProvider : AppWidgetProvider() {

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
            ACTION_TOGGLE_HABIT -> {
                val habitId = intent.getStringExtra(EXTRA_HABIT_ID) ?: return
                val token = EvolvePrefs.getToken(context) ?: return
                val pendingResult = goAsync()
                Thread {
                    try {
                        val ok = EvolveApiClient.toggleHabit(token, habitId)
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
        const val ACTION_TOGGLE_HABIT = "com.evolve.lifeos.ACTION_TOGGLE_HABIT"
        const val EXTRA_HABIT_ID = "extra_habit_id"

        fun renderWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_habits)
            val token = EvolvePrefs.getToken(context)
            val cached = EvolvePrefs.getLastSyncJson(context)

            val rowIds = intArrayOf(R.id.habit_row_1, R.id.habit_row_2, R.id.habit_row_3)
            val checkIds = intArrayOf(R.id.habit_check_1, R.id.habit_check_2, R.id.habit_check_3)
            val nameIds = intArrayOf(R.id.habit_name_1, R.id.habit_name_2, R.id.habit_name_3)
            val freqIds = intArrayOf(R.id.habit_freq_1, R.id.habit_freq_2, R.id.habit_freq_3)

            for (rowId in rowIds) {
                views.setViewVisibility(rowId, View.GONE)
            }

            if (token.isNullOrBlank()) {
                views.setTextViewText(R.id.habits_progress_badge, "Unlinked")
                views.setProgressBar(R.id.habits_progress_bar, 100, 0, false)
                views.setViewVisibility(R.id.habits_empty_msg, View.VISIBLE)
                views.setTextViewText(
                    R.id.habits_empty_msg,
                    "Tap here to connect Evolve Widgets & Alerts."
                )
            } else {
                val stats = cached?.optJSONObject("stats")
                val done = stats?.optInt("habitsDoneToday", 0) ?: 0
                val total = stats?.optInt("habitsTotalToday", 0) ?: 0
                val pct = if (total > 0) ((done * 100) / total).coerceIn(0, 100) else 0

                views.setTextViewText(R.id.habits_progress_badge, "$done/$total • $pct%")
                views.setProgressBar(R.id.habits_progress_bar, 100, pct, false)

                val habitsArr = cached?.optJSONArray("habits")
                val count = minOf(3, habitsArr?.length() ?: 0)
                if (count == 0) {
                    views.setViewVisibility(R.id.habits_empty_msg, View.VISIBLE)
                    views.setTextViewText(
                        R.id.habits_empty_msg,
                        "No habits yet. Tap to start building streaks."
                    )
                } else {
                    views.setViewVisibility(R.id.habits_empty_msg, View.GONE)
                    for (i in 0 until count) {
                        val h = habitsArr!!.optJSONObject(i) ?: continue
                        val habitId = h.optString("id")
                        val name = h.optString("name", "Habit")
                        val freq = h.optString("frequency", "daily").uppercase()
                        val completed = h.optBoolean("completedToday", false)

                        views.setViewVisibility(rowIds[i], View.VISIBLE)
                        views.setTextViewText(nameIds[i], name)
                        views.setTextViewText(freqIds[i], if (completed) "DONE" else freq)
                        views.setTextColor(
                            freqIds[i],
                            Color.parseColor(if (completed) "#34D399" else "#64748B")
                        )
                        views.setTextColor(
                            nameIds[i],
                            Color.parseColor(if (completed) "#94A3B8" else "#F1F5F9")
                        )

                        if (completed) {
                            views.setInt(
                                checkIds[i],
                                "setBackgroundResource",
                                R.drawable.widget_check_done
                            )
                            views.setTextViewText(checkIds[i], "✓")
                        } else {
                            views.setInt(
                                checkIds[i],
                                "setBackgroundResource",
                                R.drawable.widget_check_open
                            )
                            views.setTextViewText(checkIds[i], "")
                        }

                        val togglePending = PendingIntent.getBroadcast(
                            context,
                            appWidgetId * 10 + i + 7000,
                            Intent(context, HabitsWidgetProvider::class.java).apply {
                                action = ACTION_TOGGLE_HABIT
                                putExtra(EXTRA_HABIT_ID, habitId)
                            },
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                        )
                        views.setOnClickPendingIntent(rowIds[i], togglePending)
                        views.setOnClickPendingIntent(checkIds[i], togglePending)
                    }
                }
            }

            val rootPending = PendingIntent.getActivity(
                context,
                appWidgetId + 8000,
                Intent(context, MainActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("evolve://open?path=%2Fhabits")
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_habits_root, rootPending)

            val refreshPending = PendingIntent.getBroadcast(
                context,
                appWidgetId + 9000,
                Intent(context, HabitsWidgetProvider::class.java).apply {
                    action = ACTION_REFRESH
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.btn_habits_refresh, refreshPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
