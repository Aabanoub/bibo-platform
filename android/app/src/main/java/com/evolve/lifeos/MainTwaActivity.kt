package com.evolve.lifeos

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import com.google.androidbrowserhelper.trusted.LauncherActivity

class MainTwaActivity : LauncherActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        EvolveNotificationHelper.ensureChannels(this)
        EvolveSyncWorker.enqueuePeriodicSync(this)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
        }

        super.onCreate(savedInstanceState)
    }
}
