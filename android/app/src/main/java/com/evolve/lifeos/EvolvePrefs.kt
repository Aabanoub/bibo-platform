package com.evolve.lifeos

import android.content.Context
import org.json.JSONObject

object EvolvePrefs {
    private const val PREFS_NAME = "evolve_companion_prefs"
    private const val KEY_TOKEN = "device_sync_token"
    private const val KEY_LAST_JSON = "last_sync_json"
    private const val KEY_DELIVERED_IDS = "delivered_notif_ids"

    private const val KEY_SUPABASE_URL = "supabase_url"
    private const val KEY_SUPABASE_ANON = "supabase_anon_key"
    private const val KEY_ACCESS_TOKEN = "auth_access_token"
    private const val KEY_REFRESH_TOKEN = "auth_refresh_token"
    private const val KEY_USER_ID = "auth_user_id"
    private const val KEY_USER_EMAIL = "auth_user_email"
    private const val KEY_USER_NAME = "auth_user_name"
    private const val KEY_PKCE_VERIFIER = "auth_pkce_verifier"
    private const val KEY_NOTIFS_ENABLED = "notifs_enabled"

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

    fun getSupabaseUrl(context: Context): String? =
        prefs(context).getString(KEY_SUPABASE_URL, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun getSupabaseAnonKey(context: Context): String? =
        prefs(context).getString(KEY_SUPABASE_ANON, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun setSupabaseConfig(context: Context, url: String, anonKey: String) {
        prefs(context).edit()
            .putString(KEY_SUPABASE_URL, url.trim().trimEnd('/'))
            .putString(KEY_SUPABASE_ANON, anonKey.trim())
            .apply()
    }

    fun getAccessToken(context: Context): String? =
        prefs(context).getString(KEY_ACCESS_TOKEN, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun getRefreshToken(context: Context): String? =
        prefs(context).getString(KEY_REFRESH_TOKEN, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun getUserId(context: Context): String? =
        prefs(context).getString(KEY_USER_ID, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun getUserEmail(context: Context): String? =
        prefs(context).getString(KEY_USER_EMAIL, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun getUserName(context: Context): String? =
        prefs(context).getString(KEY_USER_NAME, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun saveSession(
        context: Context,
        accessToken: String,
        refreshToken: String?,
        userId: String,
        email: String?,
        fullName: String?
    ) {
        prefs(context).edit().apply {
            putString(KEY_ACCESS_TOKEN, accessToken.trim())
            if (!refreshToken.isNullOrBlank()) putString(KEY_REFRESH_TOKEN, refreshToken.trim())
            putString(KEY_USER_ID, userId.trim())
            if (!email.isNullOrBlank()) putString(KEY_USER_EMAIL, email.trim())
            if (!fullName.isNullOrBlank()) putString(KEY_USER_NAME, fullName.trim())
        }.apply()
    }

    fun setPkceVerifier(context: Context, verifier: String?) {
        prefs(context).edit().apply {
            if (verifier.isNullOrBlank()) remove(KEY_PKCE_VERIFIER) else putString(KEY_PKCE_VERIFIER, verifier)
        }.apply()
    }

    fun getPkceVerifier(context: Context): String? =
        prefs(context).getString(KEY_PKCE_VERIFIER, null)?.trim()?.takeIf { it.isNotEmpty() }

    fun isNotificationsEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_NOTIFS_ENABLED, true)

    fun setNotificationsEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_NOTIFS_ENABLED, enabled).apply()
    }

    fun isSignedIn(context: Context): Boolean =
        getAccessToken(context) != null && getUserId(context) != null

    fun clearAuthSession(context: Context) {
        prefs(context).edit()
            .remove(KEY_ACCESS_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .remove(KEY_USER_ID)
            .remove(KEY_USER_EMAIL)
            .remove(KEY_USER_NAME)
            .remove(KEY_PKCE_VERIFIER)
            .remove(KEY_TOKEN)
            .remove(KEY_LAST_JSON)
            .apply()
    }
}
