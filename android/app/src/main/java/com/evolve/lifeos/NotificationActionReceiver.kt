package com.evolve.lifeos

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat

class NotificationActionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_MARK_TASK_DONE) return
        val taskId = intent.getStringExtra(EXTRA_TASK_ID) ?: return
        val notifId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, 0)
        val token = EvolvePrefs.getToken(context) ?: return

        val pendingResult = goAsync()
        Thread {
            try {
                val ok = EvolveApiClient.completeTask(token, taskId)
                if (ok) {
                    if (notifId != 0) {
                        NotificationManagerCompat.from(context).cancel(notifId)
                    }
                    val (code, body) = EvolveApiClient.fetchSync(token)
                    if (code in 200..299 && !body.isNullOrBlank()) {
                        EvolvePrefs.saveLastSyncJson(context, body)
                    }
                    WidgetUpdater.updateAllWidgets(context)
                }
            } finally {
                pendingResult.finish()
            }
        }.start()
    }

    companion object {
        const val ACTION_MARK_TASK_DONE = "com.evolve.lifeos.ACTION_MARK_TASK_DONE"
        const val EXTRA_TASK_ID = "extra_task_id"
        const val EXTRA_NOTIFICATION_ID = "extra_notification_id"
    }
}
