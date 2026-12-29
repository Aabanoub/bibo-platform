package com.evolve.lifeos

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.content.res.AppCompatResources
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.toBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

class MainActivity : ComponentActivity() {

    private val incomingUriState = mutableStateOf<Uri?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        incomingUriState.value = intent?.data
        EvolveNotificationHelper.ensureChannels(this)
        EvolveSyncWorker.enqueuePeriodicSync(this)

        setContent {
            EvolveTheme {
                EvolveWebAppShell(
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

    override fun onPause() {
        super.onPause()
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
        }
    }
}

private fun resolveTargetUrlFromUri(uri: Uri?): String? {
    if (uri == null) return null
    val base = BuildConfig.BASE_WEB_URL.trimEnd('/')
    if (uri.scheme == "https" && uri.host == Uri.parse(base).host) {
        return uri.toString()
    }
    if (uri.scheme == "evolve" && uri.host == "open") {
        val explicitPath = uri.getQueryParameter("path")?.takeIf { it.startsWith("/") }
        if (explicitPath != null) return "$base$explicitPath"
        val tab = uri.getQueryParameter("tab")?.lowercase() ?: ""
        val mapped = when {
            tab.contains("task") -> "/tasks"
            tab.contains("chat") -> "/chat"
            tab.contains("habit") -> "/habits"
            tab.contains("finance") -> "/finance"
            tab.contains("focus") -> "/focus"
            tab.contains("note") -> "/notes"
            tab.contains("setting") || tab.contains("more") -> "/settings"
            else -> "/"
        }
        return "$base$mapped"
    }
    return null
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun EvolveWebAppShell(
    pendingUri: Uri?,
    onConsumeUri: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val webHost = remember { Uri.parse(BuildConfig.BASE_WEB_URL).host ?: "bibo-platform.vercel.app" }

    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var isInitialLoading by remember { mutableStateOf(true) }
    var hasLoadError by remember { mutableStateOf(false) }
    var canGoBack by remember { mutableStateOf(false) }
    var versionInfo by remember { mutableStateOf<VersionInfo?>(null) }
    var dismissUpdateBanner by remember { mutableStateOf(false) }
    var isDownloadingUpdate by remember { mutableStateOf(false) }
    var updateProgressPct by remember { mutableIntStateOf(0) }
    var updateError by remember { mutableStateOf<String?>(null) }
    var downloadedApkFile by remember { mutableStateOf<File?>(null) }
    var needsInstallPermission by remember { mutableStateOf(false) }
    var forceShowUpdateBanner by remember { mutableStateOf(false) }
    var pendingMobileTokens by remember { mutableStateOf<Pair<String, String>?>(null) }
    var pendingWebPermissionReq by remember { mutableStateOf<PermissionRequest?>(null) }
    var fileChooserCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }

    val installPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { _ ->
        val file = downloadedApkFile
        if (file != null && file.exists() && InAppUpdater.canRequestPackageInstalls(context)) {
            needsInstallPermission = false
            updateError = null
            InAppUpdater.launchInstaller(context, file).onFailure { err ->
                updateError = err.message ?: "Could not open updater."
            }
        }
    }

    fun triggerInAppApkUpdate(explicitUrl: String? = null) {
        if (BuildConfig.IS_STORE_BUILD) {
            try {
                context.startActivity(
                    Intent(
                        Intent.ACTION_VIEW,
                        Uri.parse("samsungapps://ProductDetail/${BuildConfig.APPLICATION_ID}")
                    )
                )
            } catch (_: Exception) {
                try {
                    context.startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse("https://galaxystore.samsung.com/detail/${BuildConfig.APPLICATION_ID}")
                        )
                    )
                } catch (_: Exception) {
                }
            }
            return
        }
        if (isDownloadingUpdate) return
        val targetUrl = explicitUrl ?: versionInfo?.apkDownloadUrl ?: return
        forceShowUpdateBanner = true
        dismissUpdateBanner = false
        updateError = null

        val cached = downloadedApkFile
        if (cached != null && cached.exists() && explicitUrl == null) {
            if (InAppUpdater.canRequestPackageInstalls(context)) {
                needsInstallPermission = false
                InAppUpdater.launchInstaller(context, cached).onFailure { err ->
                    updateError = err.message ?: "Could not open Android updater."
                }
            } else {
                needsInstallPermission = true
                installPermissionLauncher.launch(InAppUpdater.buildInstallPermissionIntent(context))
            }
            return
        }

        isDownloadingUpdate = true
        updateProgressPct = 0
        needsInstallPermission = false

        scope.launch {
            val result = withContext(Dispatchers.IO) {
                InAppUpdater.downloadApk(context, targetUrl) { pct, _, _ ->
                    (context as? Activity)?.runOnUiThread {
                        if (pct >= 0) updateProgressPct = pct
                    }
                }
            }
            isDownloadingUpdate = false
            result.onSuccess { apkFile ->
                downloadedApkFile = apkFile
                updateProgressPct = 100
                if (InAppUpdater.canRequestPackageInstalls(context)) {
                    needsInstallPermission = false
                    InAppUpdater.launchInstaller(context, apkFile).onFailure { err ->
                        updateError = err.message ?: "Could not open Android updater."
                    }
                } else {
                    needsInstallPermission = true
                }
            }.onFailure { err ->
                updateError = err.message ?: "Update download failed."
            }
        }
    }

    val notifPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    val mediaPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val req = pendingWebPermissionReq
        pendingWebPermissionReq = null
        if (req != null) {
            val anyGranted = grants.values.any { it }
            (context as? Activity)?.runOnUiThread {
                try {
                    if (anyGranted) req.grant(req.resources) else req.deny()
                } catch (_: Exception) {
                }
            }
        }
    }

    val noiseMicPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            NativeNoiseMonitor.start(context)
        }
    }

    val fileChooserLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = fileChooserCallback
        fileChooserCallback = null
        if (cb == null) return@rememberLauncherForActivityResult
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            cb.onReceiveValue(null)
            return@rememberLauncherForActivityResult
        }
        val clip = result.data?.clipData
        val uris = if (clip != null && clip.itemCount > 0) {
            Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
        } else {
            result.data?.data?.let { arrayOf(it) }
        }
        cb.onReceiveValue(uris)
    }

    fun requestNotificationsIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !EvolveNotificationHelper.hasNotificationPermission(context)
        ) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    fun launchGoogleOAuth() {
        scope.launch {
            val res = withContext(Dispatchers.IO) { EvolveApiClient.buildGoogleOAuthUri(context) }
            res.onSuccess { uri ->
                CustomTabsIntent.Builder().build().launchUrl(context, uri)
            }.onFailure { err ->
                val msg = JSONObject.quote(err.message ?: "Could not open Google Sign-In.")
                webViewRef?.evaluateJavascript("window.__evolveMobileAuthError?.($msg);", null)
            }
        }
    }

    fun applyMobileSessionToWebView(wv: WebView, accessToken: String, refreshToken: String) {
        val js = "if (typeof window.__evolveCompleteMobileAuth === 'function') { " +
            "window.__evolveCompleteMobileAuth(${JSONObject.quote(accessToken)}, ${JSONObject.quote(refreshToken)}); true; " +
            "} else { false; }"
        wv.evaluateJavascript(js) { result ->
            if (result != "true") {
                pendingMobileTokens = accessToken to refreshToken
                wv.loadUrl("${BuildConfig.BASE_WEB_URL}/login")
            } else {
                pendingMobileTokens = null
            }
        }
    }

    LaunchedEffect(Unit) {
        requestNotificationsIfNeeded()
        val info = withContext(Dispatchers.IO) { EvolveApiClient.getVersionModel(context) }
        if (info != null) versionInfo = info
    }

    var isSlowLoading by remember { mutableStateOf(false) }
    LaunchedEffect(isInitialLoading) {
        if (isInitialLoading) {
            isSlowLoading = false
            delay(7_000L)
            if (isInitialLoading) isSlowLoading = true
        } else {
            isSlowLoading = false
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
                        val jsErr = JSONObject.quote(err)
                        webViewRef?.evaluateJavascript("window.__evolveMobileAuthError?.($jsErr);", null)
                    } else if (!code.isNullOrBlank()) {
                        val res = withContext(Dispatchers.IO) { EvolveApiClient.exchangePkceCode(context, code) }
                        res.onSuccess { (access, refresh) ->
                            val wv = webViewRef
                            if (wv != null) {
                                applyMobileSessionToWebView(wv, access, refresh)
                            } else {
                                pendingMobileTokens = access to refresh
                            }
                        }.onFailure { e ->
                            val jsErr = JSONObject.quote(e.message ?: "Google login failed.")
                            webViewRef?.evaluateJavascript("window.__evolveMobileAuthError?.($jsErr);", null)
                        }
                    }
                    return@LaunchedEffect
                }
                "link" -> {
                    val token = uri.getQueryParameter("token")
                    if (!token.isNullOrBlank()) {
                        EvolvePrefs.setToken(context, token)
                        EvolveSyncWorker.enqueueImmediateSync(context)
                        WidgetUpdater.updateAllWidgets(context)
                    }
                    return@LaunchedEffect
                }
                "focus-blocker" -> {
                    context.startActivity(Intent(context, FocusBlockerActivity::class.java))
                    return@LaunchedEffect
                }
                "reset" -> {
                    context.startActivity(Intent(context, ResetModeActivity::class.java))
                    return@LaunchedEffect
                }
            }
        }

        val target = resolveTargetUrlFromUri(uri)
        val currentUrl = webViewRef?.url
        if (target != null && currentUrl != target) {
            webViewRef?.loadUrl(target)
        }
    }

    BackHandler(enabled = canGoBack) {
        webViewRef?.goBack()
    }

    val bridge = remember {
        object {
            @JavascriptInterface
            fun hasDeviceToken(): Boolean = !EvolvePrefs.getToken(context).isNullOrBlank()

            @JavascriptInterface
            fun saveDeviceToken(token: String?) {
                if (token.isNullOrBlank()) return
                EvolvePrefs.setToken(context, token)
                EvolveSyncWorker.enqueuePeriodicSync(context)
                EvolveSyncWorker.enqueueImmediateSync(context)
                WidgetUpdater.updateAllWidgets(context)
            }

            @JavascriptInterface
            fun triggerSync() {
                EvolveSyncWorker.enqueueImmediateSync(context)
                WidgetUpdater.updateAllWidgets(context)
            }

            @JavascriptInterface
            fun startGoogleLogin() {
                (context as? Activity)?.runOnUiThread {
                    launchGoogleOAuth()
                }
            }

            @JavascriptInterface
            fun onSignedIn(userId: String?) {
                (context as? Activity)?.runOnUiThread {
                    requestNotificationsIfNeeded()
                }
            }

            @JavascriptInterface
            fun sendTestNotification() {
                EvolveNotificationHelper.showNotification(
                    context = context,
                    uniqueKey = "evolve-test-${System.currentTimeMillis()}",
                    title = "Evolve Alerts Active",
                    message = "Native notifications and Home Screen Widgets are synced!",
                    category = "reminder",
                    actionPath = "/tasks"
                )
            }

            @JavascriptInterface
            fun startInAppUpdate() {
                (context as? Activity)?.runOnUiThread {
                    triggerInAppApkUpdate()
                }
            }

            @JavascriptInterface
            fun openFocusBlocker() {
                (context as? Activity)?.runOnUiThread {
                    context.startActivity(Intent(context, FocusBlockerActivity::class.java))
                }
            }

            @JavascriptInterface
            fun isFocusBlockerReady(): Boolean = FocusBlockerPrefs.isFullyReady(context)

            @JavascriptInterface
            fun startFocusBlock(durationSeconds: Int, label: String?) {
                val safeSec = durationSeconds.toLong().coerceAtLeast(0L)
                if (safeSec <= 0L) {
                    FocusBlockerPrefs.stopBlocking(context)
                    return
                }
                FocusBlockerPrefs.startBlocking(
                    context = context,
                    durationSeconds = safeSec,
                    label = label?.takeIf { it.isNotBlank() } ?: "Deep Focus"
                )
            }

            @JavascriptInterface
            fun stopFocusBlock() {
                FocusBlockerPrefs.stopBlocking(context)
            }

            @JavascriptInterface
            fun startNoiseMonitor(): String {
                if (!NativeNoiseMonitor.hasMicPermission(context)) {
                    (context as? Activity)?.runOnUiThread {
                        noiseMicPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                    return "permission_requested"
                }
                return if (NativeNoiseMonitor.start(context)) {
                    "ok"
                } else {
                    NativeNoiseMonitor.getError() ?: "device_error"
                }
            }

            @JavascriptInterface
            fun stopNoiseMonitor() {
                NativeNoiseMonitor.stop()
            }

            @JavascriptInterface
            fun getNoiseScore(): Int = NativeNoiseMonitor.getScore()

            @JavascriptInterface
            fun getNoiseError(): String = NativeNoiseMonitor.getError() ?: ""

            @JavascriptInterface
            fun openResetMode() {
                (context as? Activity)?.runOnUiThread {
                    context.startActivity(Intent(context, ResetModeActivity::class.java))
                }
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            NativeNoiseMonitor.stop()
            webViewRef?.destroy()
        }
    }

    val hasApkUpdate = !BuildConfig.IS_STORE_BUILD && !dismissUpdateBanner && (
        forceShowUpdateBanner ||
            (versionInfo != null && versionInfo!!.latestApkVersionCode > BuildConfig.VERSION_CODE)
        )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(EvolveColors.Canvas)
            .systemBarsPadding()
            .imePadding()
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                WebView(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    setBackgroundColor(android.graphics.Color.parseColor("#090D16"))

                    val cm = CookieManager.getInstance()
                    cm.setAcceptCookie(true)
                    cm.setAcceptThirdPartyCookies(this, true)

                    settings.apply {
                        javaScriptEnabled = true
                        domStorageEnabled = true
                        databaseEnabled = true
                        allowFileAccess = true
                        allowContentAccess = true
                        mediaPlaybackRequiresUserGesture = false
                        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                        useWideViewPort = true
                        loadWithOverviewMode = true
                        userAgentString = "$userAgentString EvolveAndroid/${BuildConfig.VERSION_NAME}"
                    }

                    addJavascriptInterface(bridge, "EvolveAndroid")

                    setDownloadListener { url, _, _, _, _ ->
                        if (url.contains(".apk", ignoreCase = true)) {
                            triggerInAppApkUpdate(url)
                        } else {
                            try {
                                ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                            } catch (_: Exception) {
                            }
                        }
                    }

                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            view: WebView?,
                            request: WebResourceRequest?
                        ): Boolean {
                            val u = request?.url ?: return false
                            val host = u.host?.lowercase() ?: ""
                            if (u.toString().contains("Evolve-Android.apk", ignoreCase = true)) {
                                triggerInAppApkUpdate(u.toString())
                                return true
                            }
                            if (host == webHost || host.endsWith(".supabase.co")) {
                                if (u.path?.contains("/auth/v1/authorize") == true &&
                                    u.getQueryParameter("provider") == "google"
                                ) {
                                    launchGoogleOAuth()
                                    return true
                                }
                                return false
                            }
                            if (host == "accounts.google.com") {
                                launchGoogleOAuth()
                                return true
                            }
                            return try {
                                ctx.startActivity(Intent(Intent.ACTION_VIEW, u))
                                true
                            } catch (_: Exception) {
                                false
                            }
                        }

                        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                            hasLoadError = false
                            canGoBack = view?.canGoBack() ?: false
                        }

                        override fun onPageCommitVisible(view: WebView?, url: String?) {
                            isInitialLoading = false
                            canGoBack = view?.canGoBack() ?: false
                        }

                        override fun onPageFinished(view: WebView?, url: String?) {
                            isInitialLoading = false
                            canGoBack = view?.canGoBack() ?: false
                            try {
                                CookieManager.getInstance().flush()
                            } catch (_: Exception) {
                            }

                            val tokens = pendingMobileTokens
                            if (tokens != null && view != null) {
                                pendingMobileTokens = null
                                applyMobileSessionToWebView(view, tokens.first, tokens.second)
                            }
                        }

                        override fun onReceivedError(
                            view: WebView?,
                            request: WebResourceRequest?,
                            error: WebResourceError?
                        ) {
                            if (request?.isForMainFrame == true) {
                                isInitialLoading = false
                                hasLoadError = true
                            }
                        }
                    }

                    webChromeClient = object : WebChromeClient() {
                        override fun onShowFileChooser(
                            webView: WebView?,
                            filePathCallback: ValueCallback<Array<Uri>>?,
                            fileChooserParams: FileChooserParams?
                        ): Boolean {
                            fileChooserCallback?.onReceiveValue(null)
                            fileChooserCallback = filePathCallback
                            return try {
                                val chooser = fileChooserParams?.createIntent()
                                    ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                                        addCategory(Intent.CATEGORY_OPENABLE)
                                        type = "*/*"
                                    }
                                fileChooserLauncher.launch(chooser)
                                true
                            } catch (_: Exception) {
                                fileChooserCallback = null
                                false
                            }
                        }

                        override fun onPermissionRequest(request: PermissionRequest?) {
                            val req = request ?: return
                            val originHost = req.origin?.host?.lowercase() ?: ""
                            if (originHost.isNotEmpty() && originHost != webHost) {
                                req.deny()
                                return
                            }
                            val needed = mutableListOf<String>()
                            if (req.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
                                ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
                            ) {
                                needed.add(Manifest.permission.RECORD_AUDIO)
                            }
                            if (req.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
                                ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                            ) {
                                needed.add(Manifest.permission.CAMERA)
                            }
                            (context as? Activity)?.runOnUiThread {
                                try {
                                    if (needed.isEmpty()) {
                                        req.grant(req.resources)
                                    } else {
                                        pendingWebPermissionReq = req
                                        mediaPermissionLauncher.launch(needed.toTypedArray())
                                    }
                                } catch (_: Exception) {
                                    try {
                                        req.deny()
                                    } catch (_: Exception) {
                                    }
                                }
                            }
                        }

                        override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                            if (pendingWebPermissionReq == request) {
                                pendingWebPermissionReq = null
                            }
                        }
                    }

                    val initialTarget = resolveTargetUrlFromUri(pendingUri) ?: BuildConfig.BASE_WEB_URL
                    loadUrl(initialTarget)
                    webViewRef = this
                }
            }
        )

        if (isInitialLoading) {
            val appLogoBitmap = remember {
                AppCompatResources.getDrawable(context, R.mipmap.ic_launcher)
                    ?.toBitmap(192, 192)
                    ?.asImageBitmap()
            }
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(EvolveColors.Canvas),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    if (appLogoBitmap != null) {
                        Image(
                            bitmap = appLogoBitmap,
                            contentDescription = "Evolve",
                            modifier = Modifier
                                .size(76.dp)
                                .clip(RoundedCornerShape(18.dp))
                        )
                    } else {
                        Text(
                            text = "Evolve",
                            style = MaterialTheme.typography.headlineSmall,
                            color = EvolveColors.TextPrimary
                        )
                    }

                    if (isSlowLoading) {
                        Spacer(modifier = Modifier.height(20.dp))
                        OutlinedButton(
                            onClick = {
                                isSlowLoading = false
                                webViewRef?.reload()
                            }
                        ) {
                            Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Reload")
                        }
                    }
                }
            }
        }

        if (hasLoadError) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(EvolveColors.Canvas)
                    .padding(24.dp),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.WifiOff,
                        contentDescription = null,
                        tint = EvolveColors.PrimaryLight,
                        modifier = Modifier.size(44.dp)
                    )
                    Text(
                        text = "Connection Interrupted",
                        style = MaterialTheme.typography.headlineSmall,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        text = "Check your internet connection and tap Retry to reload Evolve.",
                        style = MaterialTheme.typography.bodySmall,
                        textAlign = TextAlign.Center
                    )
                    Button(
                        onClick = {
                            hasLoadError = false
                            isInitialLoading = true
                            webViewRef?.reload()
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = EvolveColors.Primary)
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Retry")
                    }
                }
            }
        }

        if (hasApkUpdate) {
            val targetName = versionInfo?.latestApkVersionName ?: "latest"
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = EvolveColors.PrimarySoft,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(12.dp)
                    .fillMaxWidth()
                    .border(1.dp, EvolveColors.Primary, RoundedCornerShape(16.dp))
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Rounded.SystemUpdate, contentDescription = null, tint = EvolveColors.PrimaryLight)
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = when {
                                    isDownloadingUpdate -> "Downloading Update v$targetName..."
                                    needsInstallPermission -> "Allow Evolve to Install Update"
                                    downloadedApkFile != null -> "Update v$targetName Ready"
                                    else -> "App Update v$targetName Available"
                                },
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                color = Color.White
                            )
                            Text(
                                text = when {
                                    updateError != null -> updateError!!
                                    isDownloadingUpdate -> "$updateProgressPct% complete — stay in the app"
                                    needsInstallPermission -> "Enable \"Install unknown apps\" once, then it updates automatically"
                                    downloadedApkFile != null -> "Tap Install to apply the update right now"
                                    else -> "Downloads & updates right inside Evolve"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = if (updateError != null) Color(0xFFFCA5A5) else EvolveColors.PrimaryLight
                            )
                        }
                        if (!isDownloadingUpdate) {
                            IconButton(
                                onClick = {
                                    dismissUpdateBanner = true
                                    forceShowUpdateBanner = false
                                    updateError = null
                                },
                                modifier = Modifier.size(28.dp)
                            ) {
                                Icon(
                                    Icons.Rounded.Close,
                                    contentDescription = "Dismiss",
                                    tint = EvolveColors.TextSecondary,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }

                    if (isDownloadingUpdate) {
                        LinearProgressIndicator(
                            progress = { updateProgressPct / 100f },
                            color = EvolveColors.PrimaryLight,
                            trackColor = EvolveColors.Border,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(4.dp))
                        )
                    } else {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Button(
                                onClick = {
                                    if (needsInstallPermission) {
                                        installPermissionLauncher.launch(
                                            InAppUpdater.buildInstallPermissionIntent(context)
                                        )
                                    } else {
                                        triggerInAppApkUpdate()
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = EvolveColors.Primary),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(
                                    text = when {
                                        needsInstallPermission -> "Allow & Update"
                                        downloadedApkFile != null -> "Install Update"
                                        updateError != null -> "Retry Download"
                                        else -> "Update Now"
                                    },
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
