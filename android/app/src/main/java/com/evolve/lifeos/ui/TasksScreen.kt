package com.evolve.lifeos.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Psychology
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.School
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evolve.lifeos.CurriculumItem
import com.evolve.lifeos.EvolveApiClient
import com.evolve.lifeos.EvolveColors
import com.evolve.lifeos.RecallGrade
import com.evolve.lifeos.RecallQuiz
import com.evolve.lifeos.TaskFolderItem
import com.evolve.lifeos.TaskItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

@Composable
fun TasksScreen(
    externalRecallRequest: Pair<String, String?>?,
    onClearRecallRequest: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var loading by remember { mutableStateOf(true) }
    var folders by remember { mutableStateOf<List<TaskFolderItem>>(emptyList()) }
    var tasks by remember { mutableStateOf<List<TaskItem>>(emptyList()) }
    var selectedFolderId by remember { mutableStateOf<String?>(null) }
    var statusFilter by remember { mutableStateOf("pending") } // pending | done | all
    var errorMsg by remember { mutableStateOf<String?>(null) }

    // Dialog states
    var showAddTaskDialog by remember { mutableStateOf(false) }
    var newTaskTitle by remember { mutableStateOf("") }
    var newTaskPriority by remember { mutableStateOf("medium") }
    var newTaskDue by remember { mutableStateOf(EvolveApiClient.todayIsoDate()) }

    var showAddFolderDialog by remember { mutableStateOf(false) }
    var newFolderName by remember { mutableStateOf("") }
    var newFolderIsExam by remember { mutableStateOf(true) }

    var showCurriculumDialog by remember { mutableStateOf(false) }
    var curriculumMaterials by remember { mutableStateOf<List<CurriculumItem>>(emptyList()) }
    var curriculumLoading by remember { mutableStateOf(false) }
    var curriculumTitle by remember { mutableStateOf("") }
    var curriculumNotes by remember { mutableStateOf("") }

    // Active Recall Quiz state
    var recallTarget by remember { mutableStateOf<Pair<String, String?>?>(null) }
    var recallQuiz by remember { mutableStateOf<RecallQuiz?>(null) }
    var recallAnswers by remember { mutableStateOf<List<String>>(listOf("", "", "")) }
    var recallGrade by remember { mutableStateOf<RecallGrade?>(null) }
    var recallBusy by remember { mutableStateOf(false) }
    var recallError by remember { mutableStateOf<String?>(null) }

    suspend fun reload() {
        loading = true
        errorMsg = null
        val (fRes, tRes) = withContext(Dispatchers.IO) {
            EvolveApiClient.fetchFolders(context) to EvolveApiClient.fetchTasks(context)
        }
        loading = false
        fRes.onSuccess { folders = it }.onFailure { errorMsg = it.message }
        tRes.onSuccess { tasks = it }.onFailure { errorMsg = it.message }
    }

    suspend fun loadCurriculum(folderId: String) {
        curriculumLoading = true
        val res = withContext(Dispatchers.IO) { EvolveApiClient.fetchCurriculum(context, folderId) }
        curriculumLoading = false
        res.onSuccess { curriculumMaterials = it }.onFailure { errorMsg = it.message }
    }

    fun startRecall(title: String, folderId: String?) {
        recallTarget = title to folderId
        recallQuiz = null
        recallGrade = null
        recallAnswers = listOf("", "", "")
        recallError = null
        recallBusy = true
        scope.launch {
            val res = withContext(Dispatchers.IO) {
                EvolveApiClient.generateRecallQuiz(context, title, folderId)
            }
            recallBusy = false
            res.onSuccess { quiz ->
                recallQuiz = quiz
                recallAnswers = List(quiz.questions.size) { "" }
            }.onFailure { err ->
                recallError = err.message ?: "Could not generate recall quiz."
            }
        }
    }

    val docPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val folderId = selectedFolderId ?: folders.firstOrNull()?.id ?: return@rememberLauncherForActivityResult
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            curriculumLoading = true
            val fileData = withContext(Dispatchers.IO) { EvolveApiClient.readBytesFromUri(context, uri) }
            if (fileData == null) {
                curriculumLoading = false
                errorMsg = "File must be under 4 MB."
                return@launch
            }
            val (name, pair) = fileData
            val (mime, bytes) = pair
            val titleToUse = curriculumTitle.ifBlank { name }
            val res = withContext(Dispatchers.IO) {
                EvolveApiClient.uploadCurriculum(context, folderId, titleToUse, "", name, mime, bytes)
            }
            res.onFailure { errorMsg = it.message }
            curriculumTitle = ""
            loadCurriculum(folderId)
        }
    }

    LaunchedEffect(Unit) {
        reload()
    }

    LaunchedEffect(externalRecallRequest) {
        if (externalRecallRequest != null) {
            startRecall(externalRecallRequest.first, externalRecallRequest.second)
            onClearRecallRequest()
        }
    }

    val selectedFolder = folders.firstOrNull { it.id == selectedFolderId }
    val filteredTasks = tasks.filter { task ->
        val folderOk = selectedFolderId == null || task.folderId == selectedFolderId
        val statusOk = when (statusFilter) {
            "pending" -> !task.isDone
            "done" -> task.isDone
            else -> true
        }
        folderOk && statusOk
    }

    Scaffold(
        containerColor = EvolveColors.Canvas,
        floatingActionButton = {
            FloatingActionButton(
                onClick = { showAddTaskDialog = true },
                containerColor = EvolveColors.Primary,
                contentColor = Color.White
            ) {
                Icon(Icons.Rounded.Add, contentDescription = "Add Task")
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp)
        ) {
            Spacer(modifier = Modifier.height(12.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Tasks & Curriculum", style = MaterialTheme.typography.headlineSmall)
                TextButton(onClick = { showAddFolderDialog = true }) {
                    Icon(Icons.Rounded.Folder, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("+ Folder", fontSize = 13.sp)
                }
            }

            if (!errorMsg.isNullOrBlank()) {
                Text(
                    text = errorMsg!!,
                    color = Color(0xFFFCA5A5),
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.padding(vertical = 4.dp)
                )
            }

            // Folders Horizontal Selector
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(vertical = 8.dp)
            ) {
                item {
                    FilterChip(
                        selected = selectedFolderId == null,
                        onClick = { selectedFolderId = null },
                        label = { Text("All (${tasks.size})") },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = EvolveColors.PrimarySoft,
                            selectedLabelColor = EvolveColors.PrimaryLight
                        )
                    )
                }
                items(folders, key = { it.id }) { folder ->
                    val prefix = if (folder.folderType == "exam") "Exam • " else ""
                    FilterChip(
                        selected = selectedFolderId == folder.id,
                        onClick = { selectedFolderId = folder.id },
                        label = { Text("$prefix${folder.name}") },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = EvolveColors.PrimarySoft,
                            selectedLabelColor = EvolveColors.PrimaryLight
                        )
                    )
                }
            }

            // Status filter + Curriculum button
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("pending" to "Pending", "done" to "Done", "all" to "All").forEach { (k, lbl) ->
                        FilterChip(
                            selected = statusFilter == k,
                            onClick = { statusFilter = k },
                            label = { Text(lbl, fontSize = 12.sp) }
                        )
                    }
                }

                if (selectedFolder != null) {
                    OutlinedButton(
                        onClick = {
                            showCurriculumDialog = true
                            scope.launch { loadCurriculum(selectedFolder.id) }
                        },
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                    ) {
                        Icon(Icons.Rounded.School, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Curriculum", fontSize = 12.sp)
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            if (loading && tasks.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = EvolveColors.Primary)
                }
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = PaddingValues(bottom = 84.dp)
                ) {
                    if (filteredTasks.isEmpty()) {
                        item {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = EvolveColors.Surface,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .border(1.dp, EvolveColors.Border, RoundedCornerShape(14.dp))
                            ) {
                                Text(
                                    text = "No tasks here yet. Tap + to create a task.",
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.padding(16.dp)
                                )
                            }
                        }
                    }

                    items(filteredTasks, key = { it.id }) { task ->
                        val folder = folders.firstOrNull { it.id == task.folderId }
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = EvolveColors.Surface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, EvolveColors.Border, RoundedCornerShape(14.dp))
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                IconButton(
                                    onClick = {
                                        scope.launch {
                                            withContext(Dispatchers.IO) {
                                                EvolveApiClient.toggleTaskStatus(context, task)
                                            }
                                            reload()
                                        }
                                    }
                                ) {
                                    Icon(
                                        imageVector = if (task.isDone) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
                                        contentDescription = "Toggle done",
                                        tint = if (task.isDone) EvolveColors.Success else EvolveColors.PrimaryLight
                                    )
                                }

                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = task.title,
                                        fontWeight = FontWeight.Medium,
                                        textDecoration = if (task.isDone) TextDecoration.LineThrough else TextDecoration.None,
                                        color = if (task.isDone) EvolveColors.TextMuted else EvolveColors.TextPrimary,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    val meta = buildString {
                                        append(task.priority.uppercase(Locale.US))
                                        if (folder != null) append(" • ${folder.name}")
                                        if (!task.dueDate.isNullOrBlank()) append(" • ${task.dueDate}")
                                    }
                                    Text(meta, style = MaterialTheme.typography.bodySmall)
                                }

                                IconButton(onClick = { startRecall(task.title, task.folderId) }) {
                                    Icon(
                                        imageVector = Icons.Rounded.Psychology,
                                        contentDescription = "Active Recall",
                                        tint = EvolveColors.PrimaryLight
                                    )
                                }

                                IconButton(
                                    onClick = {
                                        scope.launch {
                                            withContext(Dispatchers.IO) {
                                                EvolveApiClient.deleteTask(context, task.id)
                                            }
                                            reload()
                                        }
                                    }
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Delete,
                                        contentDescription = "Delete",
                                        tint = EvolveColors.TextMuted
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Add Task Dialog
    if (showAddTaskDialog) {
        AlertDialog(
            onDismissRequest = { showAddTaskDialog = false },
            containerColor = EvolveColors.Surface,
            title = { Text("New Task / Lesson") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = newTaskTitle,
                        onValueChange = { newTaskTitle = it },
                        label = { Text("Title") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = newTaskDue,
                        onValueChange = { newTaskDue = it },
                        label = { Text("Due Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("low", "medium", "high", "urgent").forEach { p ->
                            FilterChip(
                                selected = newTaskPriority == p,
                                onClick = { newTaskPriority = p },
                                label = { Text(p.replaceFirstChar { it.uppercase() }, fontSize = 11.sp) }
                            )
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (newTaskTitle.isBlank()) return@Button
                        showAddTaskDialog = false
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                EvolveApiClient.createTask(
                                    context = context,
                                    title = newTaskTitle,
                                    folderId = selectedFolderId,
                                    priority = newTaskPriority,
                                    dueDate = newTaskDue.ifBlank { null }
                                )
                            }
                            newTaskTitle = ""
                            reload()
                        }
                    }
                ) { Text("Add Task") }
            },
            dismissButton = {
                TextButton(onClick = { showAddTaskDialog = false }) { Text("Cancel") }
            }
        )
    }

    // Add Folder Dialog
    if (showAddFolderDialog) {
        AlertDialog(
            onDismissRequest = { showAddFolderDialog = false },
            containerColor = EvolveColors.Surface,
            title = { Text("Create Subject / Folder") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = newFolderName,
                        onValueChange = { newFolderName = it },
                        label = { Text("Name (e.g. Organic Chemistry)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Exam Subject Folder", fontWeight = FontWeight.Medium)
                            Text(
                                "Auto-cleared when its exam passes; supports curriculum & Active Recall.",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        Switch(checked = newFolderIsExam, onCheckedChange = { newFolderIsExam = it })
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (newFolderName.isBlank()) return@Button
                        showAddFolderDialog = false
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                EvolveApiClient.createFolder(context, newFolderName, newFolderIsExam, null)
                            }
                            newFolderName = ""
                            reload()
                        }
                    }
                ) { Text("Create") }
            },
            dismissButton = {
                TextButton(onClick = { showAddFolderDialog = false }) { Text("Cancel") }
            }
        )
    }

    // Curriculum Materials Dialog
    if (showCurriculumDialog && selectedFolder != null) {
        AlertDialog(
            onDismissRequest = { showCurriculumDialog = false },
            containerColor = EvolveColors.Surface,
            title = { Text("${selectedFolder.name} • Curriculum") },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedTextField(
                        value = curriculumTitle,
                        onValueChange = { curriculumTitle = it },
                        label = { Text("Chapter / Material Title") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = curriculumNotes,
                        onValueChange = { curriculumNotes = it },
                        label = { Text("Paste Study Notes (or upload PDF/Image below)") },
                        minLines = 2,
                        maxLines = 4,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                if (curriculumNotes.isBlank()) return@Button
                                scope.launch {
                                    curriculumLoading = true
                                    val titleToUse = curriculumTitle.ifBlank { "${selectedFolder.name} Notes" }
                                    withContext(Dispatchers.IO) {
                                        EvolveApiClient.uploadCurriculum(
                                            context,
                                            selectedFolder.id,
                                            titleToUse,
                                            curriculumNotes,
                                            null,
                                            null,
                                            null
                                        )
                                    }
                                    curriculumTitle = ""
                                    curriculumNotes = ""
                                    loadCurriculum(selectedFolder.id)
                                }
                            },
                            modifier = Modifier.weight(1f)
                        ) { Text("Save Notes", fontSize = 12.sp) }

                        OutlinedButton(
                            onClick = {
                                docPicker.launch(arrayOf("application/pdf", "image/*"))
                            },
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(Icons.Rounded.UploadFile, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("PDF/Photo", fontSize = 12.sp)
                        }
                    }

                    if (curriculumLoading) {
                        CircularProgressIndicator(modifier = Modifier.align(Alignment.CenterHorizontally))
                    } else if (curriculumMaterials.isEmpty()) {
                        Text("No curriculum materials uploaded yet.", style = MaterialTheme.typography.bodySmall)
                    } else {
                        curriculumMaterials.forEach { item ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = EvolveColors.SurfaceElevated,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(item.title, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                        Text(
                                            "${item.fileType.uppercase(Locale.US)} • ${item.topics.take(3).joinToString(", ")}",
                                            style = MaterialTheme.typography.bodySmall,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    IconButton(
                                        onClick = {
                                            scope.launch {
                                                withContext(Dispatchers.IO) {
                                                    EvolveApiClient.deleteCurriculum(context, item.id)
                                                }
                                                loadCurriculum(selectedFolder.id)
                                            }
                                        }
                                    ) {
                                        Icon(Icons.Rounded.Delete, contentDescription = "Remove", tint = EvolveColors.TextMuted)
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        showCurriculumDialog = false
                        startRecall(selectedFolder.name, selectedFolder.id)
                    }
                ) { Text("Quiz Me Now") }
            },
            dismissButton = {
                TextButton(onClick = { showCurriculumDialog = false }) { Text("Close") }
            }
        )
    }

    // Active Recall Warmup Modal
    if (recallTarget != null) {
        AlertDialog(
            onDismissRequest = { recallTarget = null },
            containerColor = EvolveColors.Surface,
            title = { Text("Active Recall • ${recallTarget?.first ?: ""}", maxLines = 1, overflow = TextOverflow.Ellipsis) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (recallBusy) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(20.dp))
                            Text("Preparing grounded recall check...")
                        }
                    } else if (!recallError.isNullOrBlank()) {
                        Text(recallError!!, color = Color(0xFFFCA5A5))
                    } else if (recallGrade != null) {
                        val g = recallGrade!!
                        Text(
                            text = "Score: ${g.scorePct}%",
                            fontSize = 22.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (g.scorePct >= 70) EvolveColors.Success else EvolveColors.Warning
                        )
                        Text("Strengths: ${g.strengths}", style = MaterialTheme.typography.bodySmall)
                        Text("Gaps to Review: ${g.gaps}", style = MaterialTheme.typography.bodySmall)
                        if (!g.followUpTaskTitle.isNullOrBlank()) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        withContext(Dispatchers.IO) {
                                            EvolveApiClient.createTask(
                                                context,
                                                g.followUpTaskTitle,
                                                recallTarget?.second,
                                                "high",
                                                EvolveApiClient.todayIsoDate()
                                            )
                                        }
                                        recallTarget = null
                                        reload()
                                    }
                                }
                            ) {
                                Text("Add Follow-up: ${g.followUpTaskTitle}")
                            }
                        }
                    } else if (recallQuiz != null) {
                        val quiz = recallQuiz!!
                        Text(
                            text = if (quiz.usedCurriculumCount > 0) {
                                "Grounded in ${quiz.usedCurriculumCount} curriculum material(s)"
                            } else {
                                "General topic recall check"
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = EvolveColors.PrimaryLight
                        )
                        quiz.questions.forEachIndexed { idx, q ->
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Q${idx + 1}: ${q.question}", fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                if (q.hint.isNotBlank()) {
                                    Text("Hint: ${q.hint}", style = MaterialTheme.typography.bodySmall)
                                }
                                OutlinedTextField(
                                    value = recallAnswers.getOrElse(idx) { "" },
                                    onValueChange = { updated ->
                                        recallAnswers = recallAnswers.toMutableList().also {
                                            if (idx < it.size) it[idx] = updated
                                        }
                                    },
                                    label = { Text("Your answer") },
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = {
                if (recallQuiz != null && recallGrade == null && !recallBusy) {
                    Button(
                        onClick = {
                            val quiz = recallQuiz ?: return@Button
                            val target = recallTarget ?: return@Button
                            recallBusy = true
                            scope.launch {
                                val res = withContext(Dispatchers.IO) {
                                    EvolveApiClient.gradeRecallQuiz(
                                        context,
                                        target.first,
                                        target.second,
                                        quiz.questions,
                                        recallAnswers
                                    )
                                }
                                recallBusy = false
                                res.onSuccess { recallGrade = it }.onFailure { recallError = it.message }
                            }
                        }
                    ) { Text("Submit Answers") }
                } else {
                    Button(onClick = { recallTarget = null }) { Text("Done") }
                }
            },
            dismissButton = {
                if (recallQuiz != null && recallGrade == null) {
                    TextButton(onClick = { recallTarget = null }) { Text("Close") }
                }
            }
        )
    }
}
