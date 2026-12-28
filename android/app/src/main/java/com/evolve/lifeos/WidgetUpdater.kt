package com.evolve.lifeos

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context

object WidgetUpdater {
    fun updateAllWidgets(context: Context) {
        val appContext = context.applicationContext
        val manager = AppWidgetManager.getInstance(appContext)

        val examIds = manager.getAppWidgetIds(
            ComponentName(appContext, ExamCountdownWidgetProvider::class.java)
        )
        for (id in examIds) {
            ExamCountdownWidgetProvider.renderWidget(appContext, manager, id)
        }

        val taskIds = manager.getAppWidgetIds(
            ComponentName(appContext, TodayTasksWidgetProvider::class.java)
        )
        for (id in taskIds) {
            TodayTasksWidgetProvider.renderWidget(appContext, manager, id)
        }
    }
}
