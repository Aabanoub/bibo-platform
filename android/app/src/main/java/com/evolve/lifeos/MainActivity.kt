package com.evolve.lifeos

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import com.evolve.lifeos.ui.AuthScreen
import com.evolve.lifeos.ui.ChatScreen
import com.evolve.lifeos.ui.HomeScreen
import com.evolve.lifeos.ui.MoreScreen
import com.evolve.lifeos.ui.TasksScreen
import com.evolve.lifeos.ui.TrackScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {

    private val incomingUriState = mutableStateOf<Uri?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        incomingUriState.value = intent?.data
        EvolveNotificationHelper.ensureChannels(this)
        EvolveSyncWorker.schedulePeriodicSync(this)

        setContent {
            EvolveTheme {
                EvolveRootApp(
                    pendingUri = incomingUriState.value,
                    onConsumeUri = { incomingUriState.value = null }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        incomingUriState.value = intent.data
    }
}

@Composable
private fun EvolveRootApp(
    pendingUri: Uri?,
    onConsumeUri: () -> Unit
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()

    var signedIn by remember { mutableStateOf(EvolvePrefs.isSignedIn(context)) }
    var activeTab by remember { mutableStateOf(EvolveTab.HOME) }
    var versionInfo by remember { mutableStateOf<VersionInfo?>(null) }
    var authBusy by remember { mutableStateOf(false) }
    var authError by remember { mutableStateOf<String?>(null) }
    var recallRequest by remember { mutableStateOf<Pair<String, String?>?>(null) }

    val notifPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    fun requestNotificationsIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !EvolveNotificationHelper.hasNotificationPermission(context)
        ) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    LaunchedEffect(Unit) {
        val info = withContext(Dispatchers.IO) { EvolveApiClient.getVersionModel(context) }
        if (info != null) versionInfo = info

        if (EvolvePrefs.isSignedIn(context)) {
            requestNotificationsIfNeeded()
            withContext(Dispatchers.IO) { EvolveApiClient.ensureDeviceWidgetToken(context) }
            EvolveSyncWorker.enqueueImmediateSync(context)
        }
    }

    LaunchedEffect(pendingUri) {
        val uri = pendingUri ?: return@LaunchedEffect
        onConsumeUri()

        if (uri.scheme == "evolve") {
            when (uri.host) {
                "auth" -> {
                    val err = uri.getQueryParameter("error")
                    val code = uri.getQueryParameter("code")
                    if (!err.isNullOrBlank()) {
                        authError = err
                    } else if (!code.isNullOrBlank()) {
                        authBusy = true
                        authError = null
                        val res = withContext(Dispatchers.IO) {
                            EvolveApiClient.exchangePkceCode(context, code)
                        }
                        authBusy = false
                        res.onSuccess {
                            signedIn = true
                            requestNotificationsIfNeeded()
                        }.onFailure {
                            authError = it.message ?: "Google sign-in failed."
                        }
                    }
                }
                "link" -> {
                    val token = uri.getQueryParameter("token")
                    if (!token.isNullOrBlank()) {
                        EvolvePrefs.setToken(context, token)
                        EvolveSyncWorker.enqueueImmediateSync(context)
                        WidgetUpdater.updateAllWidgets(context)
                    }
                }
                "open" -> {
                    activeTab = EvolveTab.fromRouteKey(uri.getQueryParameter("tab"))
                }
            }
        }
    }

    if (authBusy) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(EvolveColors.Canvas),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(color = EvolveColors.Primary)
        }
        return
    }

    if (!signedIn) {
        AuthScreen(
            externalError = authError,
            onClearExternalError = { authError = null },
            onAuthenticated = {
                signedIn = true
                requestNotificationsIfNeeded()
                scope.launch {
                    withContext(Dispatchers.IO) { EvolveApiClient.ensureDeviceWidgetToken(context) }
                    EvolveSyncWorker.enqueueImmediateSync(context)
                }
            }
        )
        return
    }

    val navItems: List<Pair<EvolveTab, ImageVector>> = listOf(
        EvolveTab.HOME to Icons.Rounded.Home,
        EvolveTab.TASKS to Icons.Rounded.CheckCircle,
        EvolveTab.CHAT to Icons.Rounded.AutoAwesome,
        EvolveTab.TRACK to Icons.Rounded.AccountBalanceWallet,
        EvolveTab.MORE to Icons.Rounded.Menu
    )

    Scaffold(
        containerColor = EvolveColors.Canvas,
        bottomBar = {
            NavigationBar(containerColor = EvolveColors.Surface) {
                navItems.forEach { (tab, icon) ->
                    NavigationBarItem(
                        selected = activeTab == tab,
                        onClick = { activeTab = tab },
                        icon = { Icon(icon, contentDescription = tab.label) },
                        label = { Text(tab.label) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = EvolveColors.PrimaryLight,
                            selectedTextColor = EvolveColors.PrimaryLight,
                            indicatorColor = EvolveColors.PrimarySoft,
                            unselectedIconColor = EvolveColors.TextSecondary,
                            unselectedTextColor = EvolveColors.TextSecondary
                        )
                    )
                }
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            when (activeTab) {
                EvolveTab.HOME -> HomeScreen(
                    versionInfo = versionInfo,
                    onNavigateTab = { activeTab = it },
                    onLaunchRecall = { title, folderId ->
                        recallRequest = title to folderId
                        activeTab = EvolveTab.TASKS
                    }
                )
                EvolveTab.TASKS -> TasksScreen(
                    externalRecallRequest = recallRequest,
                    onClearRecallRequest = { recallRequest = null }
                )
                EvolveTab.CHAT -> ChatScreen()
                EvolveTab.TRACK -> TrackScreen()
                EvolveTab.MORE -> MoreScreen(
                    versionInfo = versionInfo,
                    onVersionChecked = { versionInfo = it },
                    onRequestNotificationPermission = { requestNotificationsIfNeeded() },
                    onSignedOut = {
                        signedIn = false
                        activeTab = EvolveTab.HOME
                    }
                )
            }
        }
    }
}
