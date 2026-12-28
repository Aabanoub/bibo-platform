package com.evolve.lifeos

import android.content.Context
import org.json.JSONObject

object EvolvePrefs {
    private const val PREFS_NAME = "evolve_companion_prefs"
    private const val KEY_TOKEN = "device_sync_token"
    private const val KEY_LAST_JSON = "last_sync_json"
    private const val KEY_DELIVERED_IDS = "delivered_notif_ids"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getToken(context: Context): String? =
        prefs(context).getString(KEY_TOKEN, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun setToken(context: Context, token: String?) {
        val clean = token?.trim()
        prefs(context).edit().apply {
            if (clean.isNullOrEmpty()) remove(KEY_TOKEN) else putString(KEY_TOKEN, clean)
        }.apply()
    }

    fun getLastSyncJson(context: Context): JSONObject? {
        val raw = prefs(context).getString(KEY_LAST_JSON, null) ?: return null
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            null
        }
    }

    fun saveLastSyncJson(context: Context, rawJson: String) {
        prefs(context).edit().putString(KEY_LAST_JSON, rawJson).apply()
    }

    fun getDeliveredNotificationIds(context: Context): MutableSet<String> {
        val stored = prefs(context).getStringSet(KEY_DELIVERED_IDS, emptySet()) ?: emptySet()
        return stored.toMutableSet()
    }

    fun markNotificationsDelivered(context: Context, newIds: Collection<String>) {
        if (newIds.isEmpty()) return
        val combined = getDeliveredNotificationIds(context)
        combined.addAll(newIds)
        val trimmed = if (combined.size > 120) {
            combined.toList().takeLast(80).toSet()
        } else {
            combined
        }
        prefs(context).edit().putStringSet(KEY_DELIVERED_IDS, trimmed).apply()
    }
}
