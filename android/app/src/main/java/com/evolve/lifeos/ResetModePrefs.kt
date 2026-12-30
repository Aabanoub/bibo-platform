package com.evolve.lifeos

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class ResetLogEntry(
    val id: Long,
    val type: String, // "win" (surfed urge) | "slip" (shame-free reset logged)
    val trigger: String,
    val intensity: Int, // 1..10
    val note: String, // competing action (win) OR chosen safeguard (slip)
    val timestampMs: Long,
    val hourOfDay: Int,
    val dayKey: String
)

data class TriggerStat(
    val label: String,
    val count: Int,
    val pct: Int
)

data class ResetStats(
    val totalWins: Int,
    val totalSlips: Int,
    val cleanDaysLast30: Int,
    val resiliencePct: Int,
    val experimentDay: Int,
    val topTrigger: String?,
    val triggerBreakdown: List<TriggerStat>,
    val peakHour: Int?,
    val isLateNightPattern: Boolean,
    val recentLogs: List<ResetLogEntry>
)

data class NightShieldSchedule(
    val enabled: Boolean,
    val startHour: Int,
    val startMinute: Int,
    val endHour: Int,
    val endMinute: Int
)

/**
 * Strictly local, on-device storage for the Owner Beta Reset Mode.
 * Zero network calls, zero database writes, zero browsing history —
 * completely private behind BiometricPrompt + FLAG_SECURE.
 */
object ResetModePrefs {
    private const val PREFS_NAME = "evolve_reset_mode_private"
    private const val KEY_LOGS = "reset_logs_json"
    private const val KEY_EXPERIMENT_START = "experiment_start_ms"
    private const val KEY_BPS_SCORE = "bps_last_score"
    private const val KEY_BPS_TIME = "bps_last_time_ms"
    private const val KEY_NIGHT_ENABLED = "night_shield_enabled"
    private const val KEY_NIGHT_START_H = "night_shield_start_h"
    private const val KEY_NIGHT_START_M = "night_shield_start_m"
    private const val KEY_NIGHT_END_H = "night_shield_end_h"
    private const val KEY_NIGHT_END_M = "night_shield_end_m"
    private const val KEY_CHK_CHARGER = "chk_charger_outside"
    private const val KEY_CHK_DNS = "chk_private_dns"
    private const val KEY_CHK_TRIGGERS = "chk_muted_triggers"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun dayKey(ts: Long = System.currentTimeMillis()): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(ts))

    private fun hourOfDay(ts: Long = System.currentTimeMillis()): Int {
        val h = SimpleDateFormat("H", Locale.US).format(Date(ts))
        return h.toIntOrNull() ?: 0
    }

    fun getLogs(context: Context): List<ResetLogEntry> {
        val raw = prefs(context).getString(KEY_LOGS, "[]") ?: "[]"
        return try {
            val arr = JSONArray(raw)
            val list = mutableListOf<ResetLogEntry>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                list.add(
                    ResetLogEntry(
                        id = obj.optLong("id", i.toLong()),
                        type = obj.optString("type", "win"),
                        trigger = obj.optString("trigger", "Bored"),
                        intensity = obj.optInt("intensity", 5).coerceIn(1, 10),
                        note = obj.optString("note", ""),
                        timestampMs = obj.optLong("timestampMs", 0L),
                        hourOfDay = obj.optInt("hourOfDay", 0),
                        dayKey = obj.optString("dayKey", "")
                    )
                )
            }
            list.sortedByDescending { it.timestampMs }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun recordEntry(
        context: Context,
        type: String,
        trigger: String,
        intensity: Int = 5,
        note: String = ""
    ) {
        val p = prefs(context)
        val now = System.currentTimeMillis()
        if (!p.contains(KEY_EXPERIMENT_START)) {
            p.edit().putLong(KEY_EXPERIMENT_START, now).apply()
        }

        val entry = JSONObject()
            .put("id", now)
            .put("type", if (type == "slip") "slip" else "win")
            .put("trigger", trigger.ifBlank { "Bored" })
            .put("intensity", intensity.coerceIn(1, 10))
            .put("note", note.take(120))
            .put("timestampMs", now)
            .put("hourOfDay", hourOfDay(now))
            .put("dayKey", dayKey(now))

        val current = try {
            JSONArray(p.getString(KEY_LOGS, "[]") ?: "[]")
        } catch (_: Exception) {
            JSONArray()
        }

        val updated = JSONArray()
        updated.put(entry)
        for (i in 0 until minOf(299, current.length())) {
            val item = current.optJSONObject(i)
            if (item != null) updated.put(item)
        }
        p.edit().putString(KEY_LOGS, updated.toString()).apply()
    }

    fun saveBpsResult(context: Context, score: Int) {
        prefs(context).edit()
            .putInt(KEY_BPS_SCORE, score.coerceIn(0, 10))
            .putLong(KEY_BPS_TIME, System.currentTimeMillis())
            .apply()
    }

    fun getLastBpsScore(context: Context): Int? {
        val p = prefs(context)
        return if (p.contains(KEY_BPS_SCORE)) p.getInt(KEY_BPS_SCORE, 0) else null
    }

    fun getNightShieldSchedule(context: Context): NightShieldSchedule {
        val p = prefs(context)
        return NightShieldSchedule(
            enabled = p.getBoolean(KEY_NIGHT_ENABLED, false),
            startHour = p.getInt(KEY_NIGHT_START_H, 23).coerceIn(0, 23),
            startMinute = p.getInt(KEY_NIGHT_START_M, 0).coerceIn(0, 59),
            endHour = p.getInt(KEY_NIGHT_END_H, 6).coerceIn(0, 23),
            endMinute = p.getInt(KEY_NIGHT_END_M, 30).coerceIn(0, 59)
        )
    }

    fun saveNightShieldSchedule(context: Context, schedule: NightShieldSchedule) {
        prefs(context).edit()
            .putBoolean(KEY_NIGHT_ENABLED, schedule.enabled)
            .putInt(KEY_NIGHT_START_H, schedule.startHour.coerceIn(0, 23))
            .putInt(KEY_NIGHT_START_M, schedule.startMinute.coerceIn(0, 59))
            .putInt(KEY_NIGHT_END_H, schedule.endHour.coerceIn(0, 23))
            .putInt(KEY_NIGHT_END_M, schedule.endMinute.coerceIn(0, 59))
            .apply()
    }

    fun getChecklist(context: Context): Triple<Boolean, Boolean, Boolean> {
        val p = prefs(context)
        return Triple(
            p.getBoolean(KEY_CHK_CHARGER, false),
            p.getBoolean(KEY_CHK_DNS, false),
            p.getBoolean(KEY_CHK_TRIGGERS, false)
        )
    }

    fun saveChecklist(context: Context, charger: Boolean, dns: Boolean, triggers: Boolean) {
        prefs(context).edit()
            .putBoolean(KEY_CHK_CHARGER, charger)
            .putBoolean(KEY_CHK_DNS, dns)
            .putBoolean(KEY_CHK_TRIGGERS, triggers)
            .apply()
    }

    fun clearAll(context: Context) {
        prefs(context).edit().clear().apply()
        NightShieldAlarmReceiver.cancel(context)
    }

    fun computeStats(context: Context): ResetStats {
        val p = prefs(context)
        val logs = getLogs(context)
        val wins = logs.count { it.type == "win" }
        val slips = logs.count { it.type == "slip" }

        val now = System.currentTimeMillis()
        val thirtyDaysAgo = now - (30L * 24L * 3600L * 1000L)
        val slipDays = logs
            .filter { it.type == "slip" && it.timestampMs >= thirtyDaysAgo }
            .map { it.dayKey }
            .filter { it.isNotBlank() }
            .toSet()
        val cleanDays = (30 - slipDays.size).coerceIn(0, 30)
        val resiliencePct = ((cleanDays * 100) / 30).coerceIn(0, 100)

        val expStart = p.getLong(KEY_EXPERIMENT_START, now)
        val expDay = (((now - expStart).coerceAtLeast(0L) / (24L * 3600L * 1000L)).toInt() + 1)
            .coerceIn(1, 30)

        val triggerCounts = logs.groupingBy { it.trigger }.eachCount()
        val totalLogs = logs.size.coerceAtLeast(1)
        val breakdown = triggerCounts.entries
            .sortedByDescending { it.value }
            .take(5)
            .map { (label, cnt) -> TriggerStat(label, cnt, ((cnt * 100) / totalLogs).coerceIn(1, 100)) }

        val peakHour = if (logs.isNotEmpty()) {
            logs.groupingBy { it.hourOfDay }.eachCount().maxByOrNull { it.value }?.key
        } else null

        val lateNightCount = logs.count { it.hourOfDay >= 22 || it.hourOfDay < 5 }
        val isLateNightPattern = logs.size >= 2 && lateNightCount * 2 >= logs.size

        return ResetStats(
            totalWins = wins,
            totalSlips = slips,
            cleanDaysLast30 = cleanDays,
            resiliencePct = resiliencePct,
            experimentDay = expDay,
            topTrigger = breakdown.firstOrNull()?.label,
            triggerBreakdown = breakdown,
            peakHour = peakHour,
            isLateNightPattern = isLateNightPattern,
            recentLogs = logs.take(15)
        )
    }
}
