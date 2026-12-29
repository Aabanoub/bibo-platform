package com.evolve.lifeos

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.widget.RemoteViews
import java.text.NumberFormat
import java.util.Locale

class FinanceWidgetProvider : AppWidgetProvider() {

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
            val views = RemoteViews(context.packageName, R.layout.widget_finance)
            val token = EvolvePrefs.getToken(context)
            val cached = EvolvePrefs.getLastSyncJson(context)

            if (token.isNullOrBlank()) {
                views.setTextViewText(R.id.finance_month_pill, "Unlinked")
                views.setTextViewText(R.id.finance_net_label, "Link in Settings to sync live")
                views.setTextViewText(R.id.finance_net_value, "Tap to Link")
                views.setTextColor(R.id.finance_net_value, Color.parseColor("#93C5FD"))
                views.setTextViewText(R.id.finance_income_value, "—")
                views.setTextViewText(R.id.finance_expense_value, "—")
            } else {
                val finance = cached?.optJSONObject("finance")
                val income = finance?.optDouble("monthIncome", 0.0) ?: 0.0
                val expense = finance?.optDouble("monthExpense", 0.0) ?: 0.0
                val net = finance?.optDouble("netBalance", income - expense) ?: 0.0
                val txCount = finance?.optInt("transactionCount", 0) ?: 0
                val monthLabel = finance?.optString("monthLabel", "This Month") ?: "This Month"

                views.setTextViewText(R.id.finance_month_pill, monthLabel)
                views.setTextViewText(
                    R.id.finance_net_label,
                    "Net Balance • $txCount ${if (txCount == 1) "entry" else "entries"}"
                )
                views.setTextViewText(R.id.finance_net_value, formatSigned(net))
                views.setTextColor(
                    R.id.finance_net_value,
                    Color.parseColor(
                        when {
                            net > 0.001 -> "#6EE7B7"
                            net < -0.001 -> "#FDA4AF"
                            else -> "#F8FAFC"
                        }
                    )
                )
                views.setTextViewText(R.id.finance_income_value, "+${formatAmount(income)}")
                views.setTextViewText(R.id.finance_expense_value, "-${formatAmount(expense)}")
            }

            val financePending = PendingIntent.getActivity(
                context,
                appWidgetId + 10000,
                Intent(context, MainActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse("evolve://open?path=%2Ffinance")
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_finance_root, financePending)
            views.setOnClickPendingIntent(R.id.btn_finance_log, financePending)

            val refreshPending = PendingIntent.getBroadcast(
                context,
                appWidgetId + 11000,
                Intent(context, FinanceWidgetProvider::class.java).apply {
                    action = ACTION_REFRESH
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.btn_finance_refresh, refreshPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        private fun formatAmount(value: Double): String {
            val nf = NumberFormat.getNumberInstance(Locale.US).apply {
                maximumFractionDigits = if (value % 1.0 == 0.0) 0 else 2
                minimumFractionDigits = 0
            }
            return nf.format(kotlin.math.abs(value))
        }

        private fun formatSigned(value: Double): String {
            val formatted = formatAmount(value)
            return when {
                value > 0.001 -> "+$formatted"
                value < -0.001 -> "-$formatted"
                else -> "0"
            }
        }
    }
}
