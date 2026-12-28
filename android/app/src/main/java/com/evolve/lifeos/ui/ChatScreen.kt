package com.evolve.lifeos.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evolve.lifeos.ChatAttachmentDraft
import com.evolve.lifeos.ChatMessageItem
import com.evolve.lifeos.ChatSessionItem
import com.evolve.lifeos.EvolveApiClient
import com.evolve.lifeos.EvolveColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun ChatScreen() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()

    var sessions by remember { mutableStateOf<List<ChatSessionItem>>(emptyList()) }
    var activeSessionId by remember { mutableStateOf<String?>(null) }
    var messages by remember { mutableStateOf<List<ChatMessageItem>>(emptyList()) }
    var inputText by remember { mutableStateOf("") }
    var attachment by remember { mutableStateOf<ChatAttachmentDraft?>(null) }
    var showAttachMenu by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var loadingMessages by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    suspend fun loadSessionMessages(sessionId: String) {
        loadingMessages = true
        val res = withContext(Dispatchers.IO) { EvolveApiClient.fetchChatMessages(context, sessionId) }
        loadingMessages = false
        res.onSuccess { messages = it }.onFailure { errorMsg = it.message }
    }

    suspend fun loadSessions() {
        val res = withContext(Dispatchers.IO) { EvolveApiClient.fetchChatSessions(context) }
        res.onSuccess { list ->
            sessions = list
            if (activeSessionId == null && list.isNotEmpty()) {
                activeSessionId = list.first().id
                loadSessionMessages(list.first().id)
            }
        }.onFailure { errorMsg = it.message }
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val fileData = withContext(Dispatchers.IO) { EvolveApiClient.readBytesFromUri(context, uri) }
            if (fileData == null) {
                errorMsg = "Image must be under 4 MB."
                return@launch
            }
            val (name, pair) = fileData
            val mime = if (pair.first.startsWith("image/")) pair.first else "image/jpeg"
            attachment = ChatAttachmentDraft(name, mime, pair.second, isPdf = false)
            errorMsg = null
        }
    }

    val pdfPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val fileData = withContext(Dispatchers.IO) { EvolveApiClient.readBytesFromUri(context, uri) }
            if (fileData == null) {
                errorMsg = "PDF must be under 4 MB."
                return@launch
            }
            val (name, pair) = fileData
            val mime = if (pair.first == "application/pdf") pair.first else "application/pdf"
            attachment = ChatAttachmentDraft(name, mime, pair.second, isPdf = true)
            errorMsg = null
        }
    }

    LaunchedEffect(Unit) {
        loadSessions()
    }

    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) {
            listState.animateScrollToItem(messages.size - 1)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(EvolveColors.Canvas)
    ) {
        // Header + Session Switcher
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(EvolveColors.Surface)
                .padding(horizontal = 16.dp, vertical = 10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Evolve AI Coach", style = MaterialTheme.typography.titleMedium)
                TextButton(
                    onClick = {
                        scope.launch {
                            val res = withContext(Dispatchers.IO) { EvolveApiClient.createChatSession(context) }
                            res.onSuccess { created ->
                                sessions = listOf(created) + sessions
                                activeSessionId = created.id
                                messages = emptyList()
                            }.onFailure { errorMsg = it.message }
                        }
                    }
                ) {
                    Text("+ New Chat", color = EvolveColors.PrimaryLight, fontSize = 13.sp)
                }
            }

            if (sessions.isNotEmpty()) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(sessions.take(10), key = { it.id }) { s ->
                        FilterChip(
                            selected = s.id == activeSessionId,
                            onClick = {
                                activeSessionId = s.id
                                scope.launch { loadSessionMessages(s.id) }
                            },
                            label = { Text(s.title, maxLines = 1, fontSize = 12.sp) }
                        )
                    }
                }
            }
        }

        if (!errorMsg.isNullOrBlank()) {
            Text(
                text = errorMsg!!,
                color = Color(0xFFFCA5A5),
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
            )
        }

        // Messages
        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (messages.isEmpty() && !loadingMessages) {
                item {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = EvolveColors.Surface,
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, EvolveColors.Border, RoundedCornerShape(16.dp))
                    ) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Ask anything or manage your life by chat", fontWeight = FontWeight.SemiBold)
                            Text(
                                "Try: \"Plan my study tasks for tomorrow\", or tap + below to attach a textbook photo or PDF.",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                }
            }

            items(messages, key = { it.id }) { msg ->
                val isUser = msg.role == "user"
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start
                ) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = if (isUser) EvolveColors.Primary else EvolveColors.Surface,
                        modifier = Modifier
                            .widthIn(max = 300.dp)
                            .then(
                                if (!isUser) Modifier.border(1.dp, EvolveColors.Border, RoundedCornerShape(16.dp))
                                else Modifier
                            )
                    ) {
                        Text(
                            text = msg.content,
                            color = Color.White,
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }
            }

            if (sending) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text("Thinking...", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }

        // Attached file badge
        if (attachment != null) {
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = EvolveColors.PrimarySoft,
                modifier = Modifier
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = if (attachment!!.isPdf) Icons.Rounded.Description else Icons.Rounded.PhotoLibrary,
                        contentDescription = null,
                        tint = EvolveColors.PrimaryLight,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = attachment!!.name,
                        fontSize = 12.sp,
                        color = EvolveColors.TextPrimary,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = { attachment = null }, modifier = Modifier.size(24.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = "Remove attachment", tint = EvolveColors.TextSecondary, modifier = Modifier.size(16.dp))
                    }
                }
            }
        }

        // Composer Row with single "+" popup menu (Photo / PDF)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(EvolveColors.Surface)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box {
                IconButton(
                    onClick = { showAttachMenu = true },
                    modifier = Modifier
                        .size(42.dp)
                        .clip(CircleShape)
                        .background(EvolveColors.SurfaceElevated)
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = "Attach Photo or PDF", tint = EvolveColors.PrimaryLight)
                }
                DropdownMenu(
                    expanded = showAttachMenu,
                    onDismissRequest = { showAttachMenu = false }
                ) {
                    DropdownMenuItem(
                        text = { Text("Attach Photo / Image") },
                        leadingIcon = { Icon(Icons.Rounded.PhotoLibrary, contentDescription = null) },
                        onClick = {
                            showAttachMenu = false
                            photoPicker.launch("image/*")
                        }
                    )
                    DropdownMenuItem(
                        text = { Text("Attach PDF Document") },
                        leadingIcon = { Icon(Icons.Rounded.Description, contentDescription = null) },
                        onClick = {
                            showAttachMenu = false
                            pdfPicker.launch(arrayOf("application/pdf"))
                        }
                    )
                }
            }

            Spacer(modifier = Modifier.width(8.dp))

            OutlinedTextField(
                value = inputText,
                onValueChange = { inputText = it },
                placeholder = { Text("Ask Evolve AI...", fontSize = 14.sp) },
                maxLines = 4,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = EvolveColors.Primary,
                    unfocusedBorderColor = EvolveColors.Border
                ),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.weight(1f)
            )

            Spacer(modifier = Modifier.width(8.dp))

            IconButton(
                enabled = !sending && (inputText.isNotBlank() || attachment != null),
                onClick = {
                    val userText = inputText.trim().ifBlank { "Please analyze the attached file." }
                    val pendingAtt = attachment
                    inputText = ""
                    attachment = null
                    errorMsg = null
                    sending = true

                    val optimisticUserMsg = ChatMessageItem(
                        id = "local-${System.currentTimeMillis()}",
                        role = "user",
                        content = if (pendingAtt != null) "$userText\n[Attached: ${pendingAtt.name}]" else userText,
                        createdAt = ""
                    )
                    val updatedList = messages + optimisticUserMsg
                    messages = updatedList

                    scope.launch {
                        val sid = activeSessionId ?: withContext(Dispatchers.IO) {
                            EvolveApiClient.createChatSession(context, userText.take(32)).getOrNull()?.also {
                                sessions = listOf(it) + sessions
                                activeSessionId = it.id
                            }?.id
                        }

                        val historyPairs = updatedList.map { it.role to it.content }
                        val res = withContext(Dispatchers.IO) {
                            if (sid != null) {
                                EvolveApiClient.saveChatMessage(context, sid, "user", optimisticUserMsg.content)
                            }
                            EvolveApiClient.sendAiChat(
                                context = context,
                                history = historyPairs,
                                attachments = listOfNotNull(pendingAtt)
                            )
                        }
                        sending = false
                        res.onSuccess { reply ->
                            val aiMsg = ChatMessageItem(
                                id = "ai-${System.currentTimeMillis()}",
                                role = "assistant",
                                content = reply,
                                createdAt = ""
                            )
                            messages = messages + aiMsg
                            if (sid != null) {
                                withContext(Dispatchers.IO) {
                                    EvolveApiClient.saveChatMessage(context, sid, "assistant", reply)
                                }
                            }
                        }.onFailure { err ->
                            errorMsg = err.message ?: "Failed to contact AI."
                        }
                    }
                },
                modifier = Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .background(EvolveColors.Primary)
            ) {
                Icon(Icons.Rounded.Send, contentDescription = "Send", tint = Color.White, modifier = Modifier.size(18.dp))
            }
        }
    }
}
