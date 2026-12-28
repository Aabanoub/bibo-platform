package com.evolve.lifeos

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import kotlin.concurrent.thread

class CompanionSetupActivity : AppCompatActivity() {

    private lateinit var tvVersionInfo: TextView
    private lateinit var tvLinkStatus: TextView
    private lateinit var etTokenInput: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_companion_setup)

        EvolveNotificationHelper.ensureChannels(this)
        requestNotificationsPermissionIfNeeded()

        tvVersionInfo = findViewById(R.id.tv_version_info)
        tvLinkStatus = findViewById(R.id.tv_link_status)
        etTokenInput = findViewById(R.id.et_token_input)

        tvVersionInfo.text =
            "App v${BuildConfig.VERSION_NAME} (Build ${BuildConfig.VERSION_CODE}) • Synced with Live DB"

        handleDeepLinkIntent(intent)
        refreshUiStatus()

        findViewById<Button>(R.id.btn_open_web_settings).setOnClickListener {
            val webSettingsUrl = "${BuildConfig.BASE_WEB_URL}/settings#android-companion"
            startActivity(
                Intent(this, MainTwaActivity::class.java).apply {
                    action = Intent.ACTION_VIEW
                    data = Uri.parse(webSettingsUrl)
                }
            )
        }

        findViewById<Button>(R.id.btn_save_token).setOnClickListener {
            val token = etTokenInput.text.toString().trim()
            if (!token.startsWith("ev_mob_")) {
                Toast.makeText(this, "Enter a valid ev_mob_ pairing token", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            linkTokenAndSync(token)
        }

        findViewById<Button>(R.id.btn_test_notification).setOnClickListener {
            requestNotificationsPermissionIfNeeded()
            EvolveNotificationHelper.showNotification(
                context = this,
                uniqueKey = "test_notif_${System.currentTimeMillis()}",
                title = "Evolve Android Alerts Active",
                message = "Native task reminders, exam alerts, and widgets are ready!",
                category = "reminder",
                actionPath = "/tasks"
            )
            Toast.makeText(this, "Sent test notification!", Toast.LENGTH_SHORT).show()
        }

        findViewById<Button>(R.id.btn_check_apk_update).setOnClickListener {
            Toast.makeText(this, "Checking for updates...", Toast.LENGTH_SHORT).show()
            thread {
                val info = EvolveApiClient.fetchVersionInfo()
                runOnUiThread {
                    if (info == null) {
                        Toast.makeText(this, "Could not reach server right now.", Toast.LENGTH_SHORT).show()
                        return@runOnUiThread
                    }
                    val remoteCode = info.optInt("latestApkVersionCode", BuildConfig.VERSION_CODE)
                    val remoteName = info.optString("latestApkVersionName", BuildConfig.VERSION_NAME)
                    val apkUrl = info.optString("apkDownloadUrl", "")
                    if (remoteCode > BuildConfig.VERSION_CODE && apkUrl.isNotBlank()) {
                        Toast.makeText(
                            this,
                            "New APK v$remoteName available — opening download",
                            Toast.LENGTH_LONG
                        ).show()
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl)))
                    } else {
                        val webBuild = info.optString("webBuildId", "live")
                        Toast.makeText(
                            this,
                            "APK v${BuildConfig.VERSION_NAME} is up to date! Web UI ($webBuild) updates automatically.",
                            Toast.LENGTH_LONG
                        ).show()
                    }
                }
            }
        }

        findViewById<Button>(R.id.btn_launch_evolve).setOnClickListener {
            startActivity(Intent(this, MainTwaActivity::class.java))
            finish()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleDeepLinkIntent(intent)
    }

    private fun handleDeepLinkIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "evolve" && data.host == "link") {
            val token = data.getQueryParameter("token")?.trim()
            if (!token.isNullOrBlank()) {
                linkTokenAndSync(token)
            }
        }
    }

    private fun linkTokenAndSync(token: String) {
        EvolvePrefs.setToken(this, token)
        etTokenInput.setText("")
        EvolveSyncWorker.enqueuePeriodicSync(this)
        EvolveSyncWorker.enqueueImmediateSync(this)
        tvLinkStatus.text = "Syncing with your Evolve database..."

        thread {
            val (code, body) = EvolveApiClient.fetchSync(token)
            runOnUiThread {
                if (code in 200..299 && !body.isNullOrBlank()) {
                    EvolvePrefs.saveLastSyncJson(this, body)
                    WidgetUpdater.updateAllWidgets(this)
                    refreshUiStatus()
                    Toast.makeText(
                        this,
                        "Widgets & App Notifications connected!",
                        Toast.LENGTH_LONG
                    ).show()
                } else {
                    EvolvePrefs.setToken(this, null)
                    refreshUiStatus()
                    Toast.makeText(
                        this,
                        "Token rejected (HTTP $code). Generate a new one in Settings.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
    }

    private fun refreshUiStatus() {
        val token = EvolvePrefs.getToken(this)
        val cached = EvolvePrefs.getLastSyncJson(this)
        if (token.isNullOrBlank()) {
            tvLinkStatus.text =
                "Not linked yet — tap Connect in Evolve Settings to enable Home Screen Widgets & App Notifications."
            return
        }

        val name = cached?.optJSONObject("user")?.optString("name", "Evolve User") ?: "Linked Device"
        val stats = cached?.optJSONObject("stats")
        val openTasks = stats?.optInt("openTasks", 0) ?: 0
        val syncedAt = cached?.optString("syncedAt", "") ?: ""
        tvLinkStatus.text =
            "Connected as $name\n$openTasks open tasks • Alerts & Widgets active" +
                if (syncedAt.isNotBlank()) "\nLast sync: ${syncedAt.take(19).replace('T', ' ')}" else ""
    }

    private fun requestNotificationsPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 102)
        }
    }
}
