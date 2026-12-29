package com.evolve.lifeos

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class ResetLogEntry(
    val id: Long,
    val type: String, // "win" (surfed urge) | "slip" (reset logged)
    val trigger: String,
    val timestampMs: Long,
    val hourOfDay: Int,
    val dayKey: String
)

/**
 * Strictly local, on-device storage for the Owner Beta Reset Mode.
 * Zero network calls, zero database writes, zero browsing history —
 * completely removable without touching Supabase or web data.
 */
object ResetModePrefs {
    private const val PREFS_NAME = "evolve_reset_mode_private"
    private const val KEY_LOGS = "reset_logs_json"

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
                        trigger = obj.optString("trigger", "General"),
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

    fun recordEntry(context: Context, type: String, trigger: String) {
        val now = System.currentTimeMillis()
        val entry = JSONObject()
            .put("id", now)
            .put("type", if (type == "slip") "slip" else "win")
            .put("trigger", trigger.ifBlank { "General" })
            .put("timestampMs", now)
            .put("hourOfDay", hourOfDay(now))
            .put("dayKey", dayKey(now))

        val current = try {
            JSONArray(prefs(context).getString(KEY_LOGS, "[]") ?: "[]")
        } catch (_: Exception) {
            JSONArray()
        }

        val updated = JSONArray()
        updated.put(entry)
        // Keep last 200 entries locally
        for (i in 0 until minOf(199, current.length())) {
            updated.put(current.optJSONObject(i))
        }
        prefs(context).edit().putString(KEY_LOGS, updated.toString()).apply()
    }

    fun clearAll(context: Context) {
        prefs(context).edit().clear().apply()
    }

    fun computeStats(context: Context): ResetStats {
        val logs = getLogs(context)
        val wins = logs.count { it.type == "win" }

        // 30-day resilience rate: days WITHOUT a slip out of 30
        val now = System.currentTimeMillis()
        val thirtyDaysAgo = now - (30L * 24L * 3600L * 1000L)
        val slipDays = logs
            .filter { it.type == "slip" && it.timestampMs >= thirtyDaysAgo }
            .map { it.dayKey }
            .filter { it.isNotBlank() }
            .toSet()
        val cleanDays = (30 - slipDays.size).coerceIn(0, 30)
        val resiliencePct = ((cleanDays * 100) / 30).coerceIn(0, 100)

        val topTrigger = logs
            .groupingBy { it.trigger }
            .eachCount()
            .maxByOrNull { it.value }
            ?.key

        val lateNightCount = logs.count { it.hourOfDay >= 22 || it.hourOfDay < 5 }
        val isLateNightPattern = logs.size >= 2 && lateNightCount * 2 >= logs.size

        return ResetStats(
            totalWins = wins,
            cleanDaysLast30 = cleanDays,
            resiliencePct = resiliencePct,
            topTrigger = topTrigger,
            isLateNightPattern = isLateNightPattern,
            recentLogs = logs.take(12)
        )
    }
}

data class ResetStats(
    val totalWins: Int,
    val cleanDaysLast30: Int,
    val resiliencePct: Int,
    val topTrigger: String?,
    val isLateNightPattern: Boolean,
    val recentLogs: List<ResetLogEntry>
)
