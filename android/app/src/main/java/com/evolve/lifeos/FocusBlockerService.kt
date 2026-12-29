package com.evolve.lifeos

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class FocusBlockerService : Service() {

    private val handler = Handler(Looper.getMainLooper())
    private var lastBlockedAtMs = 0L
    private var lastForegroundPkg: String? = null
    private var isMonitoring = false

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (!isMonitoring) return

            val endMs = FocusBlockerPrefs.getActiveSessionEndMs(this@FocusBlockerService)
            val now = System.currentTimeMillis()
            if (now >= endMs || !FocusBlockerPrefs.isEnabled(this@FocusBlockerService)) {
                FocusBlockerPrefs.clearActiveSession(this@FocusBlockerService)
                stopSelf()
                return
            }

            if (!FocusBlockerPrefs.hasUsageAccess(this@FocusBlockerService)) {
                stopSelf()
                return
            }

            val blocked = FocusBlockerPrefs.getBlockedPackages(this@FocusBlockerService)
            if (blocked.isEmpty()) {
                stopSelf()
                return
            }

            val currentPkg = detectForegroundPackage(now)
            if (!currentPkg.isNullOrBlank()) {
                lastForegroundPkg = currentPkg
            }
            val activePkg = lastForegroundPkg
            if (
                activePkg != null &&
                activePkg != packageName &&
                blocked.contains(activePkg) &&
                now - lastBlockedAtMs > 1200L
            ) {
                lastBlockedAtMs = now
                val appLabel = resolveAppLabel(activePkg)
                val shieldIntent = Intent(this@FocusBlockerService, FocusShieldActivity::class.java).apply {
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP
                    )
                    putExtra(FocusShieldActivity.EXTRA_BLOCKED_APP_NAME, appLabel)
                    putExtra(FocusShieldActivity.EXTRA_SESSION_LABEL, FocusBlockerPrefs.getActiveSessionLabel(this@FocusBlockerService))
                    putExtra(FocusShieldActivity.EXTRA_END_MS, endMs)
                }
                try {
                    startActivity(shieldIntent)
                } catch (_: Exception) {
                }
            }

            handler.postDelayed(this, POLL_INTERVAL_MS)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            FocusBlockerPrefs.clearActiveSession(this)
            stopSelf()
            return START_NOT_STICKY
        }

        ensureChannel()
        val endMs = FocusBlockerPrefs.getActiveSessionEndMs(this)
        val remainingMin = ((endMs - System.currentTimeMillis()) / 60_000L).coerceAtLeast(1L)
        val count = FocusBlockerPrefs.getBlockedPackages(this).size
        val notification = buildNotification(
            "Focus Shield Active",
            "Blocking $count distracting app${if (count == 1) "" else "s"} • ~${remainingMin}m left"
        )

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        if (!isMonitoring) {
            isMonitoring = true
            handler.post(pollRunnable)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        isMonitoring = false
        handler.removeCallbacks(pollRunnable)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun detectForegroundPackage(nowMs: Long): String? {
        return try {
            val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val events = usm.queryEvents(nowMs - 4000L, nowMs)
            val event = UsageEvents.Event()
            var latestPkg: String? = null
            var latestTs = 0L
            while (events.hasNextEvent()) {
                events.getNextEvent(event)
                val isForeground =
                    event.eventType == UsageEvents.Event.ACTIVITY_RESUMED ||
                        @Suppress("DEPRECATION")
                        event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND
                if (isForeground && event.timeStamp >= latestTs) {
                    latestTs = event.timeStamp
                    latestPkg = event.packageName
                }
            }
            latestPkg
        } catch (_: Exception) {
            null
        }
    }

    private fun resolveAppLabel(pkg: String): String {
        return try {
            val info = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(info).toString()
        } catch (_: Exception) {
            pkg
        }
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Focus Shield",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Active indicator while Evolve locks distracting apps during Focus Mode"
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(title: String, text: String) =
        NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_evolve_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setColor(Color.parseColor("#3B82F6"))
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(
                PendingIntent.getActivity(
                    this,
                    NOTIFICATION_ID,
                    Intent(this, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    },
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            .addAction(
                0,
                "Stop Shield",
                PendingIntent.getService(
                    this,
                    NOTIFICATION_ID + 1,
                    Intent(this, FocusBlockerService::class.java).apply { action = ACTION_STOP },
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            .build()

    companion object {
        private const val CHANNEL_ID = "evolve_focus_shield"
        private const val NOTIFICATION_ID = 94001
        private const val POLL_INTERVAL_MS = 900L
        const val ACTION_STOP = "com.evolve.lifeos.ACTION_STOP_FOCUS_BLOCKER"

        fun start(context: Context) {
            val intent = Intent(context.applicationContext, FocusBlockerService::class.java)
            try {
                ContextCompat.startForegroundService(context.applicationContext, intent)
            } catch (_: Exception) {
            }
        }

        fun stop(context: Context) {
            try {
                context.applicationContext.stopService(
                    Intent(context.applicationContext, FocusBlockerService::class.java)
                )
            } catch (_: Exception) {
            }
        }
    }
}
