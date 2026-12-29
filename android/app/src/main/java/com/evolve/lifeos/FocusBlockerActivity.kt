package com.evolve.lifeos

import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.drawable.toBitmap
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private data class LaunchableAppItem(
    val packageName: String,
    val label: String,
    val icon: Bitmap?
)

class FocusBlockerActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            EvolveTheme {
                FocusBlockerScreen(onClose = { finish() })
            }
        }
    }
}

@Composable
private fun FocusBlockerScreen(onClose: () -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    var enabled by remember { mutableStateOf(FocusBlockerPrefs.isEnabled(context)) }
    var dndEnabled by remember { mutableStateOf(FocusBlockerPrefs.isDndEnabled(context)) }
    var mode by remember { mutableStateOf(FocusBlockerPrefs.getMode(context)) }
    var hasUsage by remember { mutableStateOf(FocusBlockerPrefs.hasUsageAccess(context)) }
    var hasOverlay by remember { mutableStateOf(FocusBlockerPrefs.hasOverlayPermission(context)) }
    var hasDnd by remember { mutableStateOf(FocusBlockerPrefs.hasDndAccess(context)) }
    var allowedSet by remember { mutableStateOf(FocusBlockerPrefs.getAllowedPackages(context)) }
    var blockedSet by remember { mutableStateOf(FocusBlockerPrefs.getBlockedPackages(context)) }
    var search by remember { mutableStateOf("") }
    var installedApps by remember { mutableStateOf<List<LaunchableAppItem>>(emptyList()) }
    var loadingApps by remember { mutableStateOf(true) }

    val isAllowlist = mode == FocusBlockerPrefs.MODE_ALLOWLIST
    val activeSet = if (isAllowlist) allowedSet else blockedSet

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                hasUsage = FocusBlockerPrefs.hasUsageAccess(context)
                hasOverlay = FocusBlockerPrefs.hasOverlayPermission(context)
                hasDnd = FocusBlockerPrefs.hasDndAccess(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(Unit) {
        val loaded = withContext(Dispatchers.IO) {
            val pm = context.packageManager
            val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val resolved = pm.queryIntentActivities(mainIntent, PackageManager.MATCH_ALL)
            resolved
                .mapNotNull { ri ->
                    val pkg = ri.activityInfo?.packageName ?: return@mapNotNull null
                    if (pkg == context.packageName) return@mapNotNull null
                    val label = ri.loadLabel(pm)?.toString() ?: pkg
                    val bmp = try {
                        ri.loadIcon(pm).toBitmap(width = 72, height = 72)
                    } catch (_: Exception) {
                        null
                    }
                    LaunchableAppItem(pkg, label, bmp)
                }
                .distinctBy { it.packageName }
                .sortedBy { it.label.lowercase() }
        }
        installedApps = loaded
        loadingApps = false
    }

    val filtered = remember(installedApps, search, activeSet) {
        val q = search.trim().lowercase()
        val list = if (q.isEmpty()) installedApps else installedApps.filter {
            it.label.lowercase().contains(q) || it.packageName.lowercase().contains(q)
        }
        list.sortedWith(
            compareByDescending<LaunchableAppItem> { activeSet.contains(it.packageName) }
                .thenBy { it.label.lowercase() }
        )
    }

    fun toggleApp(pkg: String, checkedNow: Boolean) {
        if (isAllowlist) {
            val next = allowedSet.toMutableSet()
            if (checkedNow) next.remove(pkg) else next.add(pkg)
            allowedSet = next
            FocusBlockerPrefs.setAllowedPackages(context, next)
        } else {
            val next = blockedSet.toMutableSet()
            if (checkedNow) next.remove(pkg) else next.add(pkg)
            blockedSet = next
            FocusBlockerPrefs.setBlockedPackages(context, next)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF090D16))
            .systemBarsPadding()
            .padding(horizontal = 16.dp, vertical = 12.dp)
    ) {
        // Header
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onClose) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = "Back",
                    tint = Color.White
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Focus App Shield",
                    color = Color.White,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = if (isAllowlist) {
                        "All apps locked except ${allowedSet.size} allowed"
                    } else {
                        "${blockedSet.size} app${if (blockedSet.size == 1) "" else "s"} blocked during Focus"
                    },
                    color = if (isAllowlist) Color(0xFF6EE7B7) else Color(0xFF94A3B8),
                    fontSize = 12.sp
                )
            }
            Switch(
                checked = enabled,
                onCheckedChange = {
                    enabled = it
                    FocusBlockerPrefs.setEnabled(context, it)
                    if (!it) FocusBlockerPrefs.stopBlocking(context)
                }
            )
        }

        Spacer(modifier = Modifier.height(10.dp))

        // Mode switcher (default: Allow Only Selected)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(12.dp))
                .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(12.dp))
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .background(
                        if (isAllowlist) Color(0xFF2563EB) else Color.Transparent,
                        RoundedCornerShape(9.dp)
                    )
                    .clickable {
                        mode = FocusBlockerPrefs.MODE_ALLOWLIST
                        FocusBlockerPrefs.setMode(context, mode)
                    }
                    .padding(vertical = 8.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "Allow Only Selected",
                    color = if (isAllowlist) Color.White else Color(0xFF94A3B8),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center
                )
            }

            Box(
                modifier = Modifier
                    .weight(1f)
                    .background(
                        if (!isAllowlist) Color(0xFF2563EB) else Color.Transparent,
                        RoundedCornerShape(9.dp)
                    )
                    .clickable {
                        mode = FocusBlockerPrefs.MODE_BLOCKLIST
                        FocusBlockerPrefs.setMode(context, mode)
                    }
                    .padding(vertical = 8.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = "Block Selected",
                    color = if (!isAllowlist) Color.White else Color(0xFF94A3B8),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center
                )
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        // Privacy & safety note
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
                .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Rounded.Lock,
                contentDescription = null,
                tint = Color(0xFF60A5FA),
                modifier = Modifier.size(18.dp)
            )
            Spacer(modifier = Modifier.width(10.dp))
            Text(
                text = if (isAllowlist) {
                    "Active in Focus Mode & Task Study Lockdown. Every app is locked EXCEPT the ones checked below (+ Phone, Home & Keyboard). Unlocks on breaks."
                } else {
                    "Active in Focus Mode & Task Study Lockdown. Only checked apps are blocked. Unlocks automatically on breaks."
                },
                color = Color(0xFFCBD5E1),
                fontSize = 11.5.sp,
                lineHeight = 16.sp
            )
        }

        Spacer(modifier = Modifier.height(10.dp))

        // Permissions
        PermissionRow(
            title = "Usage Access",
            subtitle = "Detects the active app during Focus",
            granted = hasUsage,
            onGrant = {
                try {
                    context.startActivity(FocusBlockerPrefs.buildUsageAccessIntent(context))
                } catch (_: Exception) {
                    context.startActivity(Intent(android.provider.Settings.ACTION_USAGE_ACCESS_SETTINGS))
                }
            }
        )

        Spacer(modifier = Modifier.height(8.dp))

        PermissionRow(
            title = "Display Over Other Apps",
            subtitle = "Shows the Focus Shield lock screen",
            granted = hasOverlay,
            onGrant = {
                try {
                    context.startActivity(FocusBlockerPrefs.buildOverlayIntent(context))
                } catch (_: Exception) {
                }
            }
        )

        Spacer(modifier = Modifier.height(8.dp))

        // Auto Do Not Disturb row + switch
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(12.dp))
                .border(1.dp, if (hasDnd) Color(0x4D10B981) else Color(0xFF26334B), RoundedCornerShape(12.dp))
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Auto Do Not Disturb",
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = "Turns on DND during Focus & Task timers (keeps alarms)",
                    color = Color(0xFF94A3B8),
                    fontSize = 11.sp
                )
            }
            if (hasDnd) {
                Switch(
                    checked = dndEnabled,
                    onCheckedChange = {
                        dndEnabled = it
                        FocusBlockerPrefs.setDndEnabled(context, it)
                    }
                )
            } else {
                Button(
                    onClick = {
                        try {
                            context.startActivity(FocusBlockerPrefs.buildDndAccessIntent())
                        } catch (_: Exception) {
                        }
                    },
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB)),
                    modifier = Modifier.height(34.dp)
                ) {
                    Text("Allow", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White)
                }
            }
        }

        if ((hasUsage && hasOverlay && (isAllowlist || blockedSet.isNotEmpty())) || (hasDnd && dndEnabled)) {
            Spacer(modifier = Modifier.height(10.dp))
            OutlinedButton(
                onClick = {
                    FocusBlockerPrefs.startBlocking(context, 15L, "Test Focus Shield")
                    onClose()
                },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(
                    text = "Test Focus Shield (15s)",
                    color = Color(0xFF93C5FD),
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 12.5.sp
                )
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        // Search
        OutlinedTextField(
            value = search,
            onValueChange = { search = it },
            placeholder = {
                Text(
                    if (isAllowlist) "Search apps you want to ALLOW..." else "Search apps to BLOCK...",
                    color = Color(0xFF64748B),
                    fontSize = 13.sp
                )
            },
            leadingIcon = {
                Icon(Icons.Rounded.Search, contentDescription = null, tint = Color(0xFF64748B))
            },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedTextColor = Color.White,
                unfocusedTextColor = Color.White,
                focusedBorderColor = Color(0xFF3B82F6),
                unfocusedBorderColor = Color(0xFF26334B),
                focusedContainerColor = Color(0xFF0F172A),
                unfocusedContainerColor = Color(0xFF0F172A)
            ),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(10.dp))

        if (loadingApps) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Loading apps...", color = Color(0xFF94A3B8), fontSize = 13.sp)
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(filtered, key = { it.packageName }) { app ->
                    val checked = activeSet.contains(app.packageName)
                    val accentBg = if (checked) {
                        if (isAllowlist) Color(0x2610B981) else Color(0x26EF4444)
                    } else {
                        Color(0xFF0F172A)
                    }
                    val accentBorder = if (checked) {
                        if (isAllowlist) Color(0x6610B981) else Color(0x66EF4444)
                    } else {
                        Color(0xFF1E293B)
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(accentBg, RoundedCornerShape(12.dp))
                            .border(1.dp, accentBorder, RoundedCornerShape(12.dp))
                            .clickable { toggleApp(app.packageName, checked) }
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (app.icon != null) {
                            Image(
                                bitmap = app.icon.asImageBitmap(),
                                contentDescription = app.label,
                                modifier = Modifier.size(34.dp)
                            )
                        } else {
                            Box(
                                modifier = Modifier
                                    .size(34.dp)
                                    .background(Color(0xFF1E293B), RoundedCornerShape(8.dp))
                            )
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = app.label,
                                color = Color.White,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1
                            )
                            Text(
                                text = when {
                                    isAllowlist && checked -> "ALLOWED during Focus"
                                    isAllowlist -> "LOCKED during Focus"
                                    checked -> "BLOCKED during Focus"
                                    else -> app.packageName
                                },
                                color = when {
                                    isAllowlist && checked -> Color(0xFF34D399)
                                    isAllowlist -> Color(0xFF64748B)
                                    checked -> Color(0xFFFCA5A5)
                                    else -> Color(0xFF64748B)
                                },
                                fontSize = 10.sp,
                                maxLines = 1
                            )
                        }
                        Checkbox(
                            checked = checked,
                            onCheckedChange = { toggleApp(app.packageName, checked) },
                            colors = CheckboxDefaults.colors(
                                checkedColor = if (isAllowlist) Color(0xFF10B981) else Color(0xFFEF4444)
                            )
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun PermissionRow(
    title: String,
    subtitle: String,
    granted: Boolean,
    onGrant: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(12.dp))
            .border(1.dp, if (granted) Color(0x4D10B981) else Color(0xFF26334B), RoundedCornerShape(12.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = title, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Text(text = subtitle, color = Color(0xFF94A3B8), fontSize = 11.sp)
        }
        if (granted) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Rounded.CheckCircle,
                    contentDescription = "Allowed",
                    tint = Color(0xFF34D399),
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text("Allowed", color = Color(0xFF34D399), fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            }
        } else {
            Button(
                onClick = onGrant,
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB)),
                modifier = Modifier.height(34.dp)
            ) {
                Text("Allow", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White)
            }
        }
    }
}
