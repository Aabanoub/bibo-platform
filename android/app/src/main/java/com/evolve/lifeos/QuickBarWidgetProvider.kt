package com.evolve.lifeos

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

class QuickBarWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (widgetId in appWidgetIds) {
            renderWidget(context, appWidgetManager, widgetId)
        }
    }

    companion object {
        fun renderWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val views = RemoteViews(context.packageName, R.layout.widget_quick_bar)

            fun bindShortcut(viewId: Int, path: String, reqCode: Int) {
                val pending = PendingIntent.getActivity(
                    context,
                    reqCode,
                    Intent(context, MainActivity::class.java).apply {
                        action = Intent.ACTION_VIEW
                        data = Uri.parse("evolve://open?path=${Uri.encode(path)}")
                    },
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(viewId, pending)
            }

            bindShortcut(R.id.btn_quick_task, "/tasks", appWidgetId + 12000)
            bindShortcut(R.id.btn_quick_focus, "/focus", appWidgetId + 12100)
            bindShortcut(R.id.btn_quick_chat, "/chat", appWidgetId + 12200)
            bindShortcut(R.id.btn_quick_finance, "/finance", appWidgetId + 12300)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
