package com.evolve.lifeos.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.PushPin
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evolve.lifeos.BuildConfig
import com.evolve.lifeos.EvolveApiClient
import com.evolve.lifeos.EvolveColors
import com.evolve.lifeos.EvolveNotificationHelper
import com.evolve.lifeos.EvolvePrefs
import com.evolve.lifeos.EvolveSyncWorker
import com.evolve.lifeos.NoteItem
import com.evolve.lifeos.VersionInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

@Composable
fun MoreScreen(
    versionInfo: VersionInfo?,
    onVersionChecked: (VersionInfo) -> Unit,
    onRequestNotificationPermission: () -> Unit,
    onSignedOut: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var section by remember { mutableStateOf("focus") } // focus | notes | settings

    // Focus Pomodoro Timer state (skipping resets without awarding completion)
    var focusPresetMin by remember { mutableIntStateOf(25) }
    var secondsLeft by remember { mutableIntStateOf(25 * 60) }
    var timerRunning by remember { mutableStateOf(false) }
    var completedCount by remember { mutableIntStateOf(0) }
    var completedBanner by remember { mutableStateOf<String?>(null) }

    // Notes state
    var notes by remember { mutableStateOf<List<NoteItem>>(emptyList()) }
    var showNoteDialog by remember { mutableStateOf(false) }
    var editingNoteId by remember { mutableStateOf<String?>(null) }
    var noteTitle by remember { mutableStateOf("") }
    var noteContent by remember { mutableStateOf("") }
    var notePinned by remember { mutableStateOf(false) }

    // Settings state
    var notifsEnabled by remember { mutableStateOf(EvolvePrefs.isNotificationsEnabled(context)) }
    var statusBanner by remember { mutableStateOf<String?>(null) }

    suspend fun loadNotes() {
        val res = withContext(Dispatchers.IO) { EvolveApiClient.fetchNotes(context) }
        res.onSuccess { notes = it }
    }

    LaunchedEffect(Unit) { loadNotes() }

    LaunchedEffect(timerRunning, secondsLeft) {
        if (timerRunning && secondsLeft > 0) {
            delay(1000L)
            secondsLeft -= 1
            if (secondsLeft == 0) {
                timerRunning = false
                completedCount += 1
                completedBanner = "Full ${focusPresetMin}m session completed!"
                EvolveNotificationHelper.showNotification(
                    context = context,
                    uniqueKey = "focus-complete-${System.currentTimeMillis()}",
                    title = "Focus Session Complete",
                    message = "Great work finishing the full ${focusPresetMin}-minute session.",
                    category = "reminder",
                    actionPath = "/focus"
                )
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(EvolveColors.Canvas)
            .padding(horizontal = 16.dp)
    ) {
        Spacer(modifier = Modifier.height(12.dp))
        Text("Focus, Notes & Settings", style = MaterialTheme.typography.headlineSmall)
        Spacer(modifier = Modifier.height(10.dp))

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = section == "focus",
                onClick = { section = "focus" },
                label = { Text("Focus") }
            )
            FilterChip(
                selected = section == "notes",
                onClick = {
                    section = "notes"
                    scope.launch { loadNotes() }
                },
                label = { Text("Notes (${notes.size})") }
            )
            FilterChip(
                selected = section == "settings",
                onClick = { section = "settings" },
                label = { Text("Settings") }
            )
        }

        Spacer(modifier = Modifier.height(12.dp))

        when (section) {
            "focus" -> {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = EvolveColors.Surface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, EvolveColors.Border, RoundedCornerShape(20.dp))
                ) {
                    Column(
                        modifier = Modifier.padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf(25 to "25m Focus", 5 to "5m Break", 15 to "15m Long").forEach { (mins, lbl) ->
                                FilterChip(
                                    selected = focusPresetMin == mins && !timerRunning,
                                    onClick = {
                                        timerRunning = false
                                        focusPresetMin = mins
                                        secondsLeft = mins * 60
                                        completedBanner = null
                                    },
                                    label = { Text(lbl, fontSize = 12.sp) }
                                )
                            }
                        }

                        val mins = secondsLeft / 60
                        val secs = secondsLeft % 60
                        Text(
                            text = String.format(Locale.US, "%02d:%02d", mins, secs),
                            fontSize = 54.sp,
                            fontWeight = FontWeight.Bold,
                            color = EvolveColors.TextPrimary
                        )

                        if (completedBanner != null) {
                            Text(completedBanner!!, color = EvolveColors.Success, fontWeight = FontWeight.Medium)
                        }

                        Text(
                            text = "Full sessions completed today: $completedCount (skipping never awards credit)",
                            style = MaterialTheme.typography.bodySmall
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Button(
                                onClick = {
                                    completedBanner = null
                                    if (secondsLeft == 0) secondsLeft = focusPresetMin * 60
                                    timerRunning = !timerRunning
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = EvolveColors.Primary)
                            ) {
                                Icon(
                                    imageVector = if (timerRunning) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                                    contentDescription = null
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(if (timerRunning) "Pause" else "Start")
                            }
                            OutlinedButton(
                                onClick = {
                                    timerRunning = false
                                    secondsLeft = focusPresetMin * 60
                                    completedBanner = null
                                }
                            ) {
                                Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Reset")
                            }
                        }
                    }
                }
            }

            "notes" -> {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Cloud Notes", style = MaterialTheme.typography.titleMedium)
                    Button(
                        onClick = {
                            editingNoteId = null
                            noteTitle = ""
                            noteContent = ""
                            notePinned = false
                            showNoteDialog = true
                        },
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("New Note", fontSize = 12.sp)
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))

                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = PaddingValues(bottom = 24.dp)
                ) {
                    items(notes, key = { it.id }) { note ->
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = EvolveColors.Surface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, EvolveColors.Border, RoundedCornerShape(14.dp))
                                .clickable {
                                    editingNoteId = note.id
                                    noteTitle = note.title
                                    noteContent = note.content
                                    notePinned = note.isPinned
                                    showNoteDialog = true
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        if (note.isPinned) {
                                            Icon(
                                                Icons.Rounded.PushPin,
                                                contentDescription = "Pinned",
                                                tint = EvolveColors.PrimaryLight,
                                                modifier = Modifier.size(14.dp)
                                            )
                                            Spacer(modifier = Modifier.width(6.dp))
                                        }
                                        Text(note.title, fontWeight = FontWeight.SemiBold)
                                    }
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = note.content.ifBlank { "(Empty note)" },
                                        style = MaterialTheme.typography.bodySmall,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                IconButton(
                                    onClick = {
                                        scope.launch {
                                            withContext(Dispatchers.IO) { EvolveApiClient.deleteNote(context, note.id) }
                                            loadNotes()
                                        }
                                    }
                                ) {
                                    Icon(Icons.Rounded.Delete, contentDescription = "Delete note", tint = EvolveColors.TextMuted)
                                }
                            }
                        }
                    }
                }
            }

            else -> {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    contentPadding = PaddingValues(bottom = 24.dp)
                ) {
                    if (statusBanner != null) {
                        item {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = EvolveColors.PrimarySoft,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = statusBanner!!,
                                    color = EvolveColors.PrimaryLight,
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.padding(12.dp)
                                )
                            }
                        }
                    }

                    item {
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = EvolveColors.Surface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, EvolveColors.Border, RoundedCornerShape(16.dp))
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Account", style = MaterialTheme.typography.labelMedium)
                                Text(EvolvePrefs.getUserName(context) ?: "Evolve User", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                                Text(EvolvePrefs.getUserEmail(context) ?: "", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }

                    item {
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = EvolveColors.Surface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, EvolveColors.Border, RoundedCornerShape(16.dp))
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("Background Notifications", fontWeight = FontWeight.Medium)
                                        Text("Task due dates, exam radar & briefings", style = MaterialTheme.typography.bodySmall)
                                    }
                                    Switch(
                                        checked = notifsEnabled,
                                        onCheckedChange = { enabled ->
                                            notifsEnabled = enabled
                                            EvolvePrefs.setNotificationsEnabled(context, enabled)
                                            if (enabled) onRequestNotificationPermission()
                                        }
                                    )
                                }

                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(
                                        onClick = {
                                            onRequestNotificationPermission()
                                            EvolveNotificationHelper.showNotification(
                                                context = context,
                                                uniqueKey = "test-notif-${System.currentTimeMillis()}",
                                                title = "Evolve Alerts Active",
                                                message = "Your Android notifications & Home Screen Widgets are synced!",
                                                category = "reminder",
                                                actionPath = "/tasks"
                                            )
                                            statusBanner = "Test notification sent!"
                                        },
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Icon(Icons.Rounded.Notifications, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text("Test Alert", fontSize = 12.sp)
                                    }

                                    OutlinedButton(
                                        onClick = {
                                            scope.launch {
                                                withContext(Dispatchers.IO) { EvolveApiClient.ensureDeviceWidgetToken(context) }
                                                EvolveSyncWorker.enqueueImmediateSync(context)
                                                statusBanner = "Widgets & notifications sync scheduled!"
                                            }
                                        },
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text("Sync Widgets", fontSize = 12.sp)
                                    }
                                }

                                Text(
                                    text = "Tip: Long-press your Android home screen -> Widgets -> add Evolve Exam Countdown and Today Tasks.",
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }
                    }

                    item {
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = EvolveColors.Surface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, EvolveColors.Border, RoundedCornerShape(16.dp))
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text("App Version: v${BuildConfig.VERSION_NAME}", fontWeight = FontWeight.Medium)
                                val hasNew = versionInfo != null && versionInfo.latestApkVersionCode > BuildConfig.VERSION_CODE
                                if (hasNew && versionInfo != null) {
                                    Button(
                                        onClick = {
                                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(versionInfo.apkDownloadUrl)))
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Icon(Icons.Rounded.SystemUpdate, contentDescription = null, modifier = Modifier.size(18.dp))
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text("Download Update v${versionInfo.latestApkVersionName}")
                                    }
                                } else {
                                    OutlinedButton(
                                        onClick = {
                                            scope.launch {
                                                val info = withContext(Dispatchers.IO) { EvolveApiClient.getVersionModel(context) }
                                                if (info != null) {
                                                    onVersionChecked(info)
                                                    statusBanner = if (info.latestApkVersionCode > BuildConfig.VERSION_CODE) {
                                                        "Update v${info.latestApkVersionName} available!"
                                                    } else {
                                                        "You are on the latest version (v${BuildConfig.VERSION_NAME})."
                                                    }
                                                } else {
                                                    statusBanner = "Could not check update server right now."
                                                }
                                            }
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text("Check for App Updates")
                                    }
                                }
                            }
                        }
                    }

                    item {
                        OutlinedButton(
                            onClick = {
                                EvolvePrefs.clearAuthSession(context)
                                onSignedOut()
                            },
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(0xFFFCA5A5)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Rounded.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("Sign Out")
                        }
                    }
                }
            }
        }
    }

    if (showNoteDialog) {
        AlertDialog(
            onDismissRequest = { showNoteDialog = false },
            containerColor = EvolveColors.Surface,
            title = { Text(if (editingNoteId == null) "New Note" else "Edit Note") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = noteTitle,
                        onValueChange = { noteTitle = it },
                        label = { Text("Title") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = noteContent,
                        onValueChange = { noteContent = it },
                        label = { Text("Content") },
                        minLines = 4,
                        maxLines = 8,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Pin note to top")
                        Switch(checked = notePinned, onCheckedChange = { notePinned = it })
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (noteTitle.isBlank()) return@Button
                        showNoteDialog = false
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                EvolveApiClient.saveNote(context, editingNoteId, noteTitle, noteContent, notePinned)
                            }
                            loadNotes()
                        }
                    }
                ) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = { showNoteDialog = false }) { Text("Cancel") }
            }
        )
    }
}
