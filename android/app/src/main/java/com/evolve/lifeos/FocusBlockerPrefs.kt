package com.evolve.lifeos

import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings

object FocusBlockerPrefs {
    private const val PREFS_NAME = "evolve_focus_blocker_prefs"
    private const val KEY_ENABLED = "blocker_enabled"
    private const val KEY_MODE = "blocker_mode"
    private const val KEY_ALLOWED_PACKAGES = "allowed_packages"
    private const val KEY_BLOCKED_PACKAGES = "blocked_packages"
    private const val KEY_ACTIVE_END_MS = "active_end_ms"
    private const val KEY_ACTIVE_LABEL = "active_label"

    /** Default mode: lock ALL apps except the ones the user explicitly selects. */
    const val MODE_ALLOWLIST = "allowlist"
    /** Optional mode: allow all apps except the ones the user explicitly blocks. */
    const val MODE_BLOCKLIST = "blocklist"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun isEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_ENABLED, true)

    fun setEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply()
    }

    fun getMode(context: Context): String =
        prefs(context).getString(KEY_MODE, MODE_ALLOWLIST) ?: MODE_ALLOWLIST

    fun setMode(context: Context, mode: String) {
        val clean = if (mode == MODE_BLOCKLIST) MODE_BLOCKLIST else MODE_ALLOWLIST
        prefs(context).edit().putString(KEY_MODE, clean).apply()
    }

    fun getAllowedPackages(context: Context): Set<String> =
        prefs(context).getStringSet(KEY_ALLOWED_PACKAGES, emptySet())?.toSet() ?: emptySet()

    fun setAllowedPackages(context: Context, packages: Set<String>) {
        prefs(context).edit()
            .putStringSet(KEY_ALLOWED_PACKAGES, packages.filter { it != context.packageName }.toSet())
            .apply()
    }

    fun getBlockedPackages(context: Context): Set<String> =
        prefs(context).getStringSet(KEY_BLOCKED_PACKAGES, emptySet())?.toSet() ?: emptySet()

    fun setBlockedPackages(context: Context, packages: Set<String>) {
        prefs(context).edit()
            .putStringSet(KEY_BLOCKED_PACKAGES, packages.filter { it != context.packageName }.toSet())
            .apply()
    }

    fun getActiveSessionEndMs(context: Context): Long =
        prefs(context).getLong(KEY_ACTIVE_END_MS, 0L)

    fun getActiveSessionLabel(context: Context): String =
        prefs(context).getString(KEY_ACTIVE_LABEL, "Deep Focus") ?: "Deep Focus"

    fun setActiveSession(context: Context, endMs: Long, label: String) {
        prefs(context).edit()
            .putLong(KEY_ACTIVE_END_MS, endMs)
            .putString(KEY_ACTIVE_LABEL, label.ifBlank { "Deep Focus" })
            .apply()
    }

    fun clearActiveSession(context: Context) {
        prefs(context).edit()
            .remove(KEY_ACTIVE_END_MS)
            .remove(KEY_ACTIVE_LABEL)
            .apply()
    }

    fun isSessionActive(context: Context): Boolean =
        getActiveSessionEndMs(context) > System.currentTimeMillis()

    fun hasUsageAccess(context: Context): Boolean {
        return try {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            }
            mode == AppOpsManager.MODE_ALLOWED
        } catch (_: Exception) {
            false
        }
    }

    fun hasOverlayPermission(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(context)
        } else {
            true
        }

    /**
     * In allowlist mode (default), locking works even with 0 allowed apps selected
     * (strict lockdown: only Evolve + critical system apps remain accessible).
     */
    fun isFullyReady(context: Context): Boolean {
        if (!isEnabled(context) || !hasUsageAccess(context) || !hasOverlayPermission(context)) {
            return false
        }
        return if (getMode(context) == MODE_ALLOWLIST) {
            true
        } else {
            getBlockedPackages(context).isNotEmpty()
        }
    }

    fun buildUsageAccessIntent(context: Context): Intent =
        Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
            data = Uri.parse("package:${context.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

    fun buildOverlayIntent(context: Context): Intent =
        Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${context.packageName}")
        ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

    fun startBlocking(context: Context, durationSeconds: Long, label: String) {
        if (durationSeconds <= 0L) {
            stopBlocking(context)
            return
        }
        if (!isEnabled(context) || !hasUsageAccess(context)) return
        if (getMode(context) == MODE_BLOCKLIST && getBlockedPackages(context).isEmpty()) return

        val endMs = System.currentTimeMillis() + (durationSeconds * 1000L)
        setActiveSession(context, endMs, label)
        FocusBlockerService.start(context)
    }

    fun stopBlocking(context: Context) {
        clearActiveSession(context)
        FocusBlockerService.stop(context)
    }
}
