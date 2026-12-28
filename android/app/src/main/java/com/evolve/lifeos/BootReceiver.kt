package com.evolve.lifeos

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            EvolveNotificationHelper.ensureChannels(context)
            EvolveSyncWorker.enqueuePeriodicSync(context)
            EvolveSyncWorker.enqueueImmediateSync(context)
        }
    }
}
