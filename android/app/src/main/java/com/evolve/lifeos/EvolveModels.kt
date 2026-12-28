package com.evolve.lifeos

enum class EvolveTab(val key: String, val label: String) {
    HOME("home", "Home"),
    TASKS("tasks", "Tasks"),
    CHAT("chat", "AI Chat"),
    TRACK("track", "Track"),
    MORE("more", "More");

    companion object {
        fun fromRouteKey(raw: String?): EvolveTab {
            val clean = raw?.trim()?.lowercase() ?: return HOME
            return when {
                clean.contains("task") -> TASKS
                clean.contains("chat") -> CHAT
                clean.contains("track") || clean.contains("habit") || clean.contains("finance") -> TRACK
                clean.contains("more") || clean.contains("focus") || clean.contains("note") || clean.contains("setting") -> MORE
                else -> HOME
            }
        }
    }
}

data class VersionInfo(
    val webBuildId: String,
    val latestApkVersionCode: Int,
    val latestApkVersionName: String,
    val apkDownloadUrl: String,
    val releasesPageUrl: String,
    val supabaseUrl: String?,
    val supabaseAnonKey: String?
)

data class TaskFolderItem(
    val id: String,
    val name: String,
    val folderType: String,
    val color: String,
    val dueDate: String?
)

data class TaskItem(
    val id: String,
    val folderId: String?,
    val title: String,
    val description: String?,
    val priority: String,
    val difficulty: String,
    val estimatedDuration: Int,
    val status: String,
    val dueDate: String?
) {
    val isDone: Boolean get() = status == "done"
}

data class CountdownItem(
    val id: String,
    val title: String,
    val targetDate: String,
    val category: String,
    val color: String
)

data class CurriculumItem(
    val id: String,
    val folderId: String,
    val title: String,
    val fileName: String,
    val fileType: String,
    val extractedLength: Int,
    val preview: String,
    val topics: List<String>
)

data class RecallQuestion(
    val question: String,
    val hint: String,
    val keyConcept: String,
    val sourceLabel: String
)

data class RecallQuiz(
    val topic: String,
    val resolvedFolderName: String?,
    val usedCurriculumCount: Int,
    val usedNotesCount: Int,
    val questions: List<RecallQuestion>
)

data class RecallGrade(
    val scorePct: Int,
    val strengths: String,
    val gaps: String,
    val followUpTaskTitle: String?
)

data class ChatSessionItem(
    val id: String,
    val title: String,
    val persona: String,
    val updatedAt: String
)

data class ChatMessageItem(
    val id: String,
    val role: String,
    val content: String,
    val createdAt: String
)

data class ChatAttachmentDraft(
    val name: String,
    val mimeType: String,
    val bytes: ByteArray,
    val isPdf: Boolean
)

data class HabitItem(
    val id: String,
    val name: String,
    val description: String?,
    val frequency: String,
    val completedToday: Boolean,
    val totalCheckins: Int
)

data class TransactionItem(
    val id: String,
    val amount: Double,
    val type: String,
    val category: String?,
    val description: String?,
    val date: String
)

data class NoteItem(
    val id: String,
    val title: String,
    val content: String,
    val isPinned: Boolean,
    val updatedAt: String
)
