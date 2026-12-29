package com.evolve.lifeos

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class EvolveSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val token = EvolvePrefs.getToken(applicationContext) ?: return@withContext Result.success()
        val (statusCode, rawBody) = EvolveApiClient.fetchSync(token)

        if (statusCode == 401) {
            // Token was revoked on the server
            EvolvePrefs.setToken(applicationContext, null)
            WidgetUpdater.updateAllWidgets(applicationContext)
            return@withContext Result.success()
        }

        if (statusCode !in 200..299 || rawBody.isNullOrBlank()) {
            return@withContext Result.retry()
        }

        return@withContext try {
            val payload = JSONObject(rawBody)
            EvolvePrefs.saveLastSyncJson(applicationContext, rawBody)

            val deliveredIds = EvolvePrefs.getDeliveredNotificationIds(applicationContext)
            val newlyDelivered = mutableListOf<String>()
            val deliveredTitles = mutableListOf<String>()
            val pendingArray = payload.optJSONArray("pendingNotifications")
            if (pendingArray != null) {
                for (i in 0 until pendingArray.length()) {
                    val item = pendingArray.optJSONObject(i) ?: continue
                    val id = item.optString("id")
                    if (id.isBlank() || deliveredIds.contains(id)) continue

                    val title = item.optString("title", "Evolve Reminder")
                    EvolveNotificationHelper.showNotification(
                        context = applicationContext,
                        uniqueKey = id,
                        title = title,
                        message = item.optString("message", ""),
                        category = item.optString("category", "reminder"),
                        actionPath = item.optString("actionUrl", "/")
                    )
                    newlyDelivered.add(id)
                    deliveredTitles.add(title)
                }
            }
            if (deliveredTitles.size >= 2) {
                EvolveNotificationHelper.showGroupSummary(applicationContext, deliveredTitles)
            }
            EvolvePrefs.markNotificationsDelivered(applicationContext, newlyDelivered)
            WidgetUpdater.updateAllWidgets(applicationContext)
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "evolve_periodic_sync_v1"
        private const val IMMEDIATE_WORK_NAME = "evolve_immediate_sync_v1"

        fun enqueuePeriodicSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = PeriodicWorkRequestBuilder<EvolveSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()

            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }

        fun enqueueImmediateSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<EvolveSyncWorker>()
                .setConstraints(constraints)
                .build()

            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                IMMEDIATE_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }
    }
}
