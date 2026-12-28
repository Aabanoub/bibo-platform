package com.evolve.lifeos.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Event
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evolve.lifeos.BuildConfig
import com.evolve.lifeos.CountdownItem
import com.evolve.lifeos.EvolveApiClient
import com.evolve.lifeos.EvolveColors
import com.evolve.lifeos.EvolvePrefs
import com.evolve.lifeos.EvolveTab
import com.evolve.lifeos.HabitItem
import com.evolve.lifeos.TaskItem
import com.evolve.lifeos.TransactionItem
import com.evolve.lifeos.VersionInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.max

@Composable
fun HomeScreen(
    versionInfo: VersionInfo?,
    onNavigateTab: (EvolveTab) -> Unit,
    onLaunchRecall: (title: String, folderId: String?) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var loading by remember { mutableStateOf(true) }
    var tasks by remember { mutableStateOf<List<TaskItem>>(emptyList()) }
    var countdowns by remember { mutableStateOf<List<CountdownItem>>(emptyList()) }
    var habits by remember { mutableStateOf<List<HabitItem>>(emptyList()) }
    var transactions by remember { mutableStateOf<List<TransactionItem>>(emptyList()) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    var showNewExamDialog by remember { mutableStateOf(false) }
    var newExamTitle by remember { mutableStateOf("") }
    var newExamDate by remember { mutableStateOf(EvolveApiClient.tomorrowIsoDate()) }
    var newExamTime by remember { mutableStateOf("09:00") }

    suspend fun reload() {
        loading = true
        errorMsg = null
        val results = withContext(Dispatchers.IO) {
            val tRes = EvolveApiClient.fetchTasks(context)
            val cRes = EvolveApiClient.fetchCountdowns(context)
            val hRes = EvolveApiClient.fetchHabits(context)
            val txRes = EvolveApiClient.fetchTransactions(context)
            listOf(tRes, cRes, hRes, txRes)
        }
        loading = false
        (results[0] as Result<List<TaskItem>>).onSuccess { tasks = it }.onFailure { errorMsg = it.message }
        (results[1] as Result<List<CountdownItem>>).onSuccess { countdowns = it }
        (results[2] as Result<List<HabitItem>>).onSuccess { habits = it }
        (results[3] as Result<List<TransactionItem>>).onSuccess { transactions = it }
    }

    LaunchedEffect(Unit) {
        reload()
    }

    val now = System.currentTimeMillis()
    val upcomingCountdowns = countdowns.filter { c ->
        val ts = EvolveApiClient.parseIsoMillis(c.targetDate) ?: 0L
        ts > now
    }
    val nextExam = upcomingCountdowns.firstOrNull { it.category == "exam" } ?: upcomingCountdowns.firstOrNull()
    val openTasks = tasks.filter { !it.isDone }
    val doneTasksCount = tasks.count { it.isDone }
    val habitsDoneToday = habits.count { it.completedToday }
    val netBalance = transactions.sumOf { if (it.type == "income") it.amount else -it.amount }
    val displayName = EvolvePrefs.getUserName(context) ?: "Student"

    val hasUpdate = versionInfo != null && versionInfo.latestApkVersionCode > BuildConfig.VERSION_CODE

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(EvolveColors.Canvas),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Hello, $displayName",
                        style = MaterialTheme.typography.headlineSmall,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "Synced live with Evolve Cloud",
                        style = MaterialTheme.typography.bodySmall,
                        color = EvolveColors.TextSecondary
                    )
                }
                IconButton(onClick = { scope.launch { reload() } }) {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = "Refresh",
                        tint = EvolveColors.PrimaryLight
                    )
                }
            }
        }

        if (hasUpdate && versionInfo != null) {
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = EvolveColors.PrimarySoft,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, EvolveColors.Primary, RoundedCornerShape(16.dp))
                        .clickable {
                            context.startActivity(
                                Intent(Intent.ACTION_VIEW, Uri.parse(versionInfo.apkDownloadUrl))
                            )
                        }
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.SystemUpdate,
                            contentDescription = null,
                            tint = EvolveColors.PrimaryLight
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Update Ready: v${versionInfo.latestApkVersionName}",
                                fontWeight = FontWeight.SemiBold,
                                color = EvolveColors.TextPrimary,
                                fontSize = 14.sp
                            )
                            Text(
                                text = "Tap to download the latest Evolve APK",
                                style = MaterialTheme.typography.bodySmall,
                                color = EvolveColors.PrimaryLight
                            )
                        }
                    }
                }
            }
        }

        if (!errorMsg.isNullOrBlank()) {
            item {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = EvolveColors.Danger.copy(alpha = 0.14f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = errorMsg!!,
                        color = Color(0xFFFCA5A5),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        // Exam Survival / Countdown Card
        item {
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = EvolveColors.Surface,
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, EvolveColors.Border, RoundedCornerShape(18.dp))
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Rounded.Event,
                                contentDescription = null,
                                tint = EvolveColors.PrimaryLight,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "EXAM & COUNTDOWN RADAR",
                                style = MaterialTheme.typography.labelMedium,
                                color = EvolveColors.PrimaryLight
                            )
                        }
                        TextButton(onClick = { showNewExamDialog = true }) {
                            Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Add", fontSize = 12.sp)
                        }
                    }

                    if (nextExam != null) {
                        val diffMs = max(0L, (EvolveApiClient.parseIsoMillis(nextExam.targetDate) ?: now) - now)
                        val hoursTotal = (diffMs / 3_600_000L).toInt()
                        val daysLeft = hoursTotal / 24
                        val remHours = hoursTotal % 24
                        val countdownHeadline = when {
                            daysLeft > 1 -> "$daysLeft days ${remHours}h remaining"
                            daysLeft == 1 -> "Tomorrow (${hoursTotal}h left)"
                            hoursTotal > 0 -> "${hoursTotal}h remaining today"
                            else -> "Starting soon"
                        }

                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = nextExam.title,
                            style = MaterialTheme.typography.titleMedium,
                            fontSize = 18.sp
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = countdownHeadline,
                            color = if (daysLeft <= 2) EvolveColors.Warning else EvolveColors.PrimaryLight,
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = { onLaunchRecall(nextExam.title, null) },
                                colors = ButtonDefaults.buttonColors(containerColor = EvolveColors.Primary),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Rounded.Psychology, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Active Recall", fontSize = 13.sp)
                            }
                            IconButton(
                                onClick = {
                                    scope.launch {
                                        withContext(Dispatchers.IO) { EvolveApiClient.deleteCountdown(context, nextExam.id) }
                                        reload()
                                    }
                                }
                            ) {
                                Icon(Icons.Rounded.Delete, contentDescription = "Delete countdown", tint = EvolveColors.TextMuted)
                            }
                        }
                    } else {
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = "No upcoming exams or countdowns scheduled.",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            }
        }

        // KPI Grid
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                KpiCard(
                    label = "Open Tasks",
                    value = "${openTasks.size}",
                    sub = "$doneTasksCount completed",
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigateTab(EvolveTab.TASKS) }
                )
                KpiCard(
                    label = "Habits Today",
                    value = "$habitsDoneToday / ${habits.size}",
                    sub = "Tap to check in",
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigateTab(EvolveTab.TRACK) }
                )
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                KpiCard(
                    label = "Net Balance",
                    value = String.format(Locale.US, "%.0f", netBalance),
                    sub = "${transactions.size} logged entries",
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigateTab(EvolveTab.TRACK) }
                )
                KpiCard(
                    label = "AI Study Coach",
                    value = "Ready",
                    sub = "Chat, PDF & Vision",
                    modifier = Modifier.weight(1f),
                    onClick = { onNavigateTab(EvolveTab.CHAT) }
                )
            }
        }

        // Priority Tasks Preview
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Today's Focus Queue", style = MaterialTheme.typography.titleMedium)
                TextButton(onClick = { onNavigateTab(EvolveTab.TASKS) }) {
                    Text("See All", color = EvolveColors.PrimaryLight)
                }
            }
        }

        if (loading && tasks.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    CircularProgressIndicator(color = EvolveColors.Primary)
                }
            }
        } else if (openTasks.isEmpty()) {
            item {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = EvolveColors.Surface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, EvolveColors.Border, RoundedCornerShape(14.dp))
                ) {
                    Text(
                        text = "All caught up! Add your next study lesson or task from the Tasks tab.",
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(16.dp)
                    )
                }
            }
        } else {
            items(openTasks.take(6), key = { it.id }) { task ->
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = EvolveColors.Surface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, EvolveColors.Border, RoundedCornerShape(14.dp))
                        .clickable { onNavigateTab(EvolveTab.TASKS) }
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(
                            onClick = {
                                scope.launch {
                                    withContext(Dispatchers.IO) { EvolveApiClient.toggleTaskStatus(context, task) }
                                    reload()
                                }
                            }
                        ) {
                            Icon(
                                imageVector = if (task.isDone) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
                                contentDescription = "Complete task",
                                tint = if (task.isDone) EvolveColors.Success else EvolveColors.PrimaryLight
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = task.title,
                                fontWeight = FontWeight.Medium,
                                color = EvolveColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${task.priority.uppercase(Locale.US)}${task.dueDate?.let { " • $it" } ?: ""}",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                }
            }
        }
    }

    if (showNewExamDialog) {
        AlertDialog(
            onDismissRequest = { showNewExamDialog = false },
            containerColor = EvolveColors.Surface,
            title = { Text("Add Exam or Countdown") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = newExamTitle,
                        onValueChange = { newExamTitle = it },
                        label = { Text("Exam / Event Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = newExamDate,
                        onValueChange = { newExamDate = it },
                        label = { Text("Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = newExamTime,
                        onValueChange = { newExamTime = it },
                        label = { Text("Time (HH:MM)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (newExamTitle.isBlank()) return@Button
                        val iso = "${newExamDate.trim()}T${newExamTime.trim()}:00"
                        showNewExamDialog = false
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                EvolveApiClient.createCountdown(context, newExamTitle, iso, "exam")
                            }
                            newExamTitle = ""
                            reload()
                        }
                    }
                ) {
                    Text("Save")
                }
            },
            dismissButton = {
                TextButton(onClick = { showNewExamDialog = false }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun KpiCard(
    label: String,
    value: String,
    sub: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = EvolveColors.Surface,
        modifier = modifier
            .clip(RoundedCornerShape(16.dp))
            .border(1.dp, EvolveColors.Border, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = EvolveColors.TextSecondary)
            Spacer(modifier = Modifier.height(6.dp))
            Text(value, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = EvolveColors.TextPrimary)
            Spacer(modifier = Modifier.height(2.dp))
            Text(sub, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
