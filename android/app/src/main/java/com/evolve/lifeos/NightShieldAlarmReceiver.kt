package com.evolve.lifeos

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar

/**
 * Fires nightly at the user's configured bedtime in Reset Mode -> Shield,
 * automatically locking non-allowed apps & enabling Do Not Disturb until wake time.
 * Uses battery-friendly inexact scheduling (`setAndAllowWhileIdle`) with zero extra
 * exact-alarm permissions required.
 */
class NightShieldAlarmReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val schedule = ResetModePrefs.getNightShieldSchedule(context)
        if (!schedule.enabled) return

        val durationSeconds = computeDurationSeconds(schedule)
        if (durationSeconds >= 900L) {
            FocusBlockerPrefs.startBlocking(context, durationSeconds, "Auto Night Shield")
        }

        // Schedule next night's trigger automatically
        scheduleNext(context)
    }

    companion object {
        private const val REQUEST_CODE = 7801

        fun computeDurationSeconds(s: NightShieldSchedule): Long {
            val startMin = s.startHour * 60 + s.startMinute
            val endMin = s.endHour * 60 + s.endMinute
            val diffMin = if (endMin > startMin) {
                endMin - startMin
            } else {
                (24 * 60 - startMin) + endMin
            }
            return (diffMin.coerceIn(30, 12 * 60)) * 60L
        }

        private fun pendingIntent(context: Context): PendingIntent {
            val intent = Intent(context.applicationContext, NightShieldAlarmReceiver::class.java)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            return PendingIntent.getBroadcast(context.applicationContext, REQUEST_CODE, intent, flags)
        }

        fun scheduleNext(context: Context) {
            val schedule = ResetModePrefs.getNightShieldSchedule(context)
            if (!schedule.enabled) {
                cancel(context)
                return
            }

            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, schedule.startHour)
                set(Calendar.MINUTE, schedule.startMinute)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
                if (timeInMillis <= System.currentTimeMillis() + 30_000L) {
                    add(Calendar.DAY_OF_YEAR, 1)
                }
            }

            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val pi = pendingIntent(context)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.timeInMillis, pi)
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, cal.timeInMillis, pi)
                }
            } catch (_: Exception) {
                // Ignore restricted background alarm states gracefully
            }
        }

        fun cancel(context: Context) {
            try {
                val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                am.cancel(pendingIntent(context))
            } catch (_: Exception) {
            }
        }
    }
}
