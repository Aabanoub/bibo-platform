package com.evolve.lifeos

import android.content.Context
import android.net.Uri
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

object EvolveApiClient {
    private const val CONNECT_TIMEOUT_MS = 14_000
    private const val READ_TIMEOUT_MS = 25_000

    private val refreshLock = Any()

    // ------------------------------------------------------------------------
    // Date helpers (minSdk = 24 compatible; no java.time)
    // ------------------------------------------------------------------------

    fun todayIsoDate(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return fmt.format(Date())
    }

    fun tomorrowIsoDate(): String {
        val cal = Calendar.getInstance()
        cal.add(Calendar.DAY_OF_YEAR, 1)
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return fmt.format(cal.time)
    }

    fun nowIsoUtc(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date())
    }

    fun parseIsoMillis(raw: String?): Long? {
        if (raw.isNullOrBlank()) return null
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSSX",
            "yyyy-MM-dd'T'HH:mm:ssX",
            "yyyy-MM-dd'T'HH:mm:ss",
            "yyyy-MM-dd HH:mm:ss",
            "yyyy-MM-dd"
        )
        for (p in patterns) {
            try {
                val fmt = SimpleDateFormat(p, Locale.US)
                if (!p.endsWith("X") && raw.endsWith("Z")) {
                    fmt.timeZone = TimeZone.getTimeZone("UTC")
                }
                val parsed = fmt.parse(raw)
                if (parsed != null) return parsed.time
            } catch (_: Exception) {
                // try next pattern
            }
        }
        return null
    }

    // ------------------------------------------------------------------------
    // Legacy Widget / Sync Worker endpoints (companion device token auth)
    // ------------------------------------------------------------------------

    fun fetchSync(token: String): Pair<Int, String?> {
        val url = URL("${BuildConfig.BASE_WEB_URL}/api/mobile/sync")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Accept", "application/json")
        }
        return try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.let { BufferedReader(InputStreamReader(it)).use { r -> r.readText() } }
            code to body
        } finally {
            conn.disconnect()
        }
    }

    fun completeTask(token: String, taskId: String): Boolean {
        val url = URL("${BuildConfig.BASE_WEB_URL}/api/mobile/sync")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Content-Type", "application/json")
        }
        return try {
            val payload = JSONObject().put("completeTaskId", taskId).toString()
            OutputStreamWriter(conn.outputStream).use { it.write(payload) }
            conn.responseCode in 200..299
        } catch (_: Exception) {
            false
        } finally {
            conn.disconnect()
        }
    }

    fun fetchVersionInfo(): JSONObject? {
        val url = URL("${BuildConfig.BASE_WEB_URL}/api/mobile/version")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Accept", "application/json")
        }
        return try {
            if (conn.responseCode !in 200..299) return null
            val raw = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
            JSONObject(raw)
        } catch (_: Exception) {
            null
        } finally {
            conn.disconnect()
        }
    }

    fun getVersionModel(context: Context): VersionInfo? {
        val json = fetchVersionInfo() ?: return null
        val supaUrl = json.optString("supabaseUrl").takeIf { it.isNotBlank() && it != "null" }
        val supaAnon = json.optString("supabaseAnonKey").takeIf { it.isNotBlank() && it != "null" }
        if (supaUrl != null && supaAnon != null) {
            EvolvePrefs.setSupabaseConfig(context, supaUrl, supaAnon)
        }
        return VersionInfo(
            webBuildId = json.optString("webBuildId", "live-web"),
            latestApkVersionCode = json.optInt("latestApkVersionCode", BuildConfig.VERSION_CODE),
            latestApkVersionName = json.optString("latestApkVersionName", BuildConfig.VERSION_NAME),
            apkDownloadUrl = json.optString("apkDownloadUrl", "${BuildConfig.BASE_WEB_URL}/settings"),
            releasesPageUrl = json.optString("releasesPageUrl", "${BuildConfig.BASE_WEB_URL}/settings"),
            supabaseUrl = supaUrl,
            supabaseAnonKey = supaAnon
        )
    }

    fun ensureSupabaseConfig(context: Context): Pair<String, String>? {
        val cachedUrl = EvolvePrefs.getSupabaseUrl(context)
        val cachedAnon = EvolvePrefs.getSupabaseAnonKey(context)
        if (cachedUrl != null && cachedAnon != null) {
            return cachedUrl to cachedAnon
        }
        val info = getVersionModel(context)
        val u = info?.supabaseUrl ?: EvolvePrefs.getSupabaseUrl(context)
        val k = info?.supabaseAnonKey ?: EvolvePrefs.getSupabaseAnonKey(context)
        return if (!u.isNullOrBlank() && !k.isNullOrBlank()) u to k else null
    }

    // ------------------------------------------------------------------------
    // Authentication (Email/Password + Google OAuth PKCE + Auto Refresh)
    // ------------------------------------------------------------------------

    fun signInWithPassword(context: Context, email: String, password: String): Result<String> {
        return try {
            val (supaUrl, anonKey) = ensureSupabaseConfig(context)
                ?: return Result.failure(IllegalStateException("Could not reach Evolve server config. Check internet connection."))

            val url = URL("$supaUrl/auth/v1/token?grant_type=password")
            val body = JSONObject()
                .put("email", email.trim().lowercase(Locale.US))
                .put("password", password)
                .toString()

            val (code, resp) = rawJsonRequest("POST", url, mapOf("apikey" to anonKey), body)
            if (code !in 200..299 || resp == null) {
                return Result.failure(IllegalStateException(extractErrorMsg(resp, "Invalid email or password.")))
            }

            persistAuthPayload(context, resp)
            ensureDeviceWidgetToken(context)
            EvolveSyncWorker.enqueueImmediateSync(context)
            Result.success(EvolvePrefs.getUserName(context) ?: email.trim())
        } catch (e: Exception) {
            Result.failure(IllegalStateException(e.message ?: "Sign in failed."))
        }
    }

    fun buildGoogleOAuthUri(context: Context): Result<Uri> {
        val (supaUrl, _) = ensureSupabaseConfig(context)
            ?: return Result.failure(IllegalStateException("Could not reach Evolve server config."))

        val randomBytes = ByteArray(48)
        SecureRandom().nextBytes(randomBytes)
        val verifier = Base64.encodeToString(
            randomBytes,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
        EvolvePrefs.setPkceVerifier(context, verifier)

        val digest = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII))
        val challenge = Base64.encodeToString(
            digest,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )

        val redirectTo = URLEncoder.encode("${BuildConfig.BASE_WEB_URL}/auth/callback?mobile=1", "UTF-8")
        val uriString =
            "$supaUrl/auth/v1/authorize?provider=google" +
                "&code_challenge=${URLEncoder.encode(challenge, "UTF-8")}" +
                "&code_challenge_method=s256" +
                "&redirect_to=$redirectTo"
        return Result.success(Uri.parse(uriString))
    }

    fun exchangePkceCode(context: Context, authCode: String): Result<String> {
        return try {
            val (supaUrl, anonKey) = ensureSupabaseConfig(context)
                ?: return Result.failure(IllegalStateException("Missing Evolve server configuration."))
            val verifier = EvolvePrefs.getPkceVerifier(context)
                ?: return Result.failure(IllegalStateException("Google sign-in session expired. Please try again."))

            val url = URL("$supaUrl/auth/v1/token?grant_type=pkce")
            val body = JSONObject()
                .put("auth_code", authCode)
                .put("code_verifier", verifier)
                .toString()

            val (code, resp) = rawJsonRequest("POST", url, mapOf("apikey" to anonKey), body)
            EvolvePrefs.setPkceVerifier(context, null)
            if (code !in 200..299 || resp == null) {
                return Result.failure(IllegalStateException(extractErrorMsg(resp, "Google sign-in verification failed.")))
            }

            persistAuthPayload(context, resp)
            ensureDeviceWidgetToken(context)
            EvolveSyncWorker.enqueueImmediateSync(context)
            Result.success(EvolvePrefs.getUserName(context) ?: EvolvePrefs.getUserEmail(context) ?: "Evolver")
        } catch (e: Exception) {
            Result.failure(IllegalStateException(e.message ?: "Google sign-in failed."))
        }
    }

    fun refreshAccessToken(context: Context): Boolean {
        synchronized(refreshLock) {
            val refresh = EvolvePrefs.getRefreshToken(context) ?: return false
            val (supaUrl, anonKey) = ensureSupabaseConfig(context) ?: return false
            val url = URL("$supaUrl/auth/v1/token?grant_type=refresh_token")
            val body = JSONObject().put("refresh_token", refresh).toString()
            val (code, resp) = rawJsonRequest("POST", url, mapOf("apikey" to anonKey), body)
            if (code !in 200..299 || resp == null) return false
            return try {
                persistAuthPayload(context, resp)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    fun ensureDeviceWidgetToken(context: Context): Boolean {
        if (!EvolvePrefs.getToken(context).isNullOrBlank()) return true
        val payload = JSONObject().put("deviceLabel", "Evolve Android App").toString()
        val (code, body) = appApiRequest(context, "POST", "/api/mobile/token", payload)
        if (code in 200..299 && !body.isNullOrBlank()) {
            return try {
                val token = JSONObject(body).optString("token")
                if (token.isNotBlank()) {
                    EvolvePrefs.setToken(context, token)
                    WidgetUpdater.updateAllWidgets(context)
                    true
                } else {
                    false
                }
            } catch (_: Exception) {
                false
            }
        }
        return false
    }

    private fun persistAuthPayload(context: Context, rawJson: String) {
        val json = JSONObject(rawJson)
        val access = json.getString("access_token")
        val refresh = json.optString("refresh_token", "")
        val userObj = json.optJSONObject("user")
        val uid = userObj?.optString("id") ?: EvolvePrefs.getUserId(context) ?: ""
        val email = userObj?.optString("email") ?: EvolvePrefs.getUserEmail(context)
        val meta = userObj?.optJSONObject("user_metadata")
        val fullName = meta?.optString("full_name")?.takeIf { it.isNotBlank() }
            ?: meta?.optString("name")?.takeIf { it.isNotBlank() }
            ?: email?.substringBefore("@")
            ?: EvolvePrefs.getUserName(context)

        EvolvePrefs.saveSession(context, access, refresh, uid, email, fullName)
    }

    // ------------------------------------------------------------------------
    // Folders & Tasks & Exam Countdowns (Supabase PostgREST)
    // ------------------------------------------------------------------------

    fun fetchFolders(context: Context): Result<List<TaskFolderItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val query = "/rest/v1/task_folders?user_id=eq.${enc(uid)}&is_archived=eq.false&order=created_at.asc&select=id,name,folder_type,color,due_date"
        val (code, body) = supabaseRest(context, "GET", query)
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load folders.")))
        }
        val arr = JSONArray(body)
        val out = ArrayList<TaskFolderItem>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            out.add(
                TaskFolderItem(
                    id = o.getString("id"),
                    name = o.optString("name", "Folder"),
                    folderType = o.optString("folder_type", "regular").let { if (it == "null") "regular" else it },
                    color = o.optString("color", "#2563EB"),
                    dueDate = o.optString("due_date").takeIf { it.isNotBlank() && it != "null" }
                )
            )
        }
        return Result.success(out)
    }

    fun createFolder(context: Context, name: String, isExam: Boolean, dueDate: String?): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val obj = JSONObject()
            .put("user_id", uid)
            .put("name", name.trim())
            .put("folder_type", if (isExam) "exam" else "regular")
            .put("color", if (isExam) "#EF4444" else "#2563EB")
            .put("icon", if (isExam) "book" else "folder")
        if (!dueDate.isNullOrBlank()) obj.put("due_date", dueDate.trim())

        val (code, body) = supabaseRest(context, "POST", "/rest/v1/task_folders", obj.toString(), "return=representation")
        return if (code in 200..299) {
            Result.success(Unit)
        } else {
            Result.failure(IllegalStateException(extractErrorMsg(body, "Could not create folder.")))
        }
    }

    fun deleteFolder(context: Context, folderId: String): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val (code, body) = supabaseRest(
            context,
            "DELETE",
            "/rest/v1/task_folders?id=eq.${enc(folderId)}&user_id=eq.${enc(uid)}"
        )
        return if (code in 200..299) Result.success(Unit)
        else Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to delete folder.")))
    }

    fun fetchTasks(context: Context): Result<List<TaskItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val query = "/rest/v1/tasks?user_id=eq.${enc(uid)}&order=created_at.desc&limit=250&select=id,folder_id,title,description,priority,difficulty,estimated_duration,status,due_date"
        val (code, body) = supabaseRest(context, "GET", query)
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load tasks.")))
        }
        val arr = JSONArray(body)
        val out = ArrayList<TaskItem>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            out.add(
                TaskItem(
                    id = o.getString("id"),
                    folderId = o.optString("folder_id").takeIf { it.isNotBlank() && it != "null" },
                    title = o.optString("title", "Untitled Task"),
                    description = o.optString("description").takeIf { it.isNotBlank() && it != "null" },
                    priority = o.optString("priority", "medium"),
                    difficulty = o.optString("difficulty", "medium"),
                    estimatedDuration = o.optInt("estimated_duration", 30),
                    status = o.optString("status", "todo"),
                    dueDate = o.optString("due_date").takeIf { it.isNotBlank() && it != "null" }
                )
            )
        }
        return Result.success(out)
    }

    fun createTask(
        context: Context,
        title: String,
        folderId: String?,
        priority: String,
        dueDate: String?
    ): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val obj = JSONObject()
            .put("user_id", uid)
            .put("title", title.trim())
            .put("priority", priority)
            .put("difficulty", "medium")
            .put("estimated_duration", 30)
            .put("status", "todo")
        if (!folderId.isNullOrBlank()) obj.put("folder_id", folderId)
        if (!dueDate.isNullOrBlank()) obj.put("due_date", dueDate.trim())

        val (code, body) = supabaseRest(context, "POST", "/rest/v1/tasks", obj.toString(), "return=representation")
        if (code in 200..299) {
            EvolveSyncWorker.enqueueImmediateSync(context)
            return Result.success(Unit)
        }
        return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to create task.")))
    }

    fun toggleTaskStatus(context: Context, task: TaskItem): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val nextStatus = if (task.isDone) "todo" else "done"
        val obj = JSONObject()
            .put("status", nextStatus)
            .put("completed_at", if (nextStatus == "done") nowIsoUtc() else JSONObject.NULL)
            .put("updated_at", nowIsoUtc())

        val (code, body) = supabaseRest(
            context,
            "PATCH",
            "/rest/v1/tasks?id=eq.${enc(task.id)}&user_id=eq.${enc(uid)}",
            obj.toString()
        )
        if (code in 200..299) {
            EvolveSyncWorker.enqueueImmediateSync(context)
            return Result.success(Unit)
        }
        return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to update task.")))
    }

    fun deleteTask(context: Context, taskId: String): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val (code, body) = supabaseRest(
            context,
            "DELETE",
            "/rest/v1/tasks?id=eq.${enc(taskId)}&user_id=eq.${enc(uid)}"
        )
        if (code in 200..299) {
            EvolveSyncWorker.enqueueImmediateSync(context)
            return Result.success(Unit)
        }
        return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to delete task.")))
    }

    fun fetchCountdowns(context: Context): Result<List<CountdownItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val query = "/rest/v1/countdown_events?user_id=eq.${enc(uid)}&order=target_date.asc&select=id,title,target_date,category,color"
        val (code, body) = supabaseRest(context, "GET", query)
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load countdowns.")))
        }
        val arr = JSONArray(body)
        val out = ArrayList<CountdownItem>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            out.add(
                CountdownItem(
                    id = o.getString("id"),
                    title = o.optString("title", "Exam"),
                    targetDate = o.optString("target_date", ""),
                    category = o.optString("category", "exam"),
                    color = o.optString("color", "blue")
                )
            )
        }
        return Result.success(out)
    }

    fun createCountdown(context: Context, title: String, targetIsoDateTime: String, category: String = "exam"): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val obj = JSONObject()
            .put("user_id", uid)
            .put("title", title.trim())
            .put("target_date", targetIsoDateTime.trim())
            .put("category", category)
            .put("emoji", if (category == "exam") "🎯" else "⏳")
            .put("color", if (category == "exam") "rose" else "blue")
            .put("reminder_intervals", JSONArray(listOf("1d", "3h")))
        val (code, body) = supabaseRest(context, "POST", "/rest/v1/countdown_events", obj.toString())
        return if (code in 200..299) {
            EvolveSyncWorker.enqueueImmediateSync(context)
            Result.success(Unit)
        } else {
            Result.failure(IllegalStateException(extractErrorMsg(body, "Could not add countdown.")))
        }
    }

    fun deleteCountdown(context: Context, id: String): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val (code, body) = supabaseRest(
            context,
            "DELETE",
            "/rest/v1/countdown_events?id=eq.${enc(id)}&user_id=eq.${enc(uid)}"
        )
        return if (code in 200..299) {
            EvolveSyncWorker.enqueueImmediateSync(context)
            Result.success(Unit)
        } else {
            Result.failure(IllegalStateException(extractErrorMsg(body, "Could not delete countdown.")))
        }
    }

    // ------------------------------------------------------------------------
    // Curriculum & Active Recall (Next.js AI Endpoints)
    // ------------------------------------------------------------------------

    fun fetchCurriculum(context: Context, folderId: String?): Result<List<CurriculumItem>> {
        val qs = if (!folderId.isNullOrBlank()) "?folderId=${enc(folderId)}" else ""
        val (code, body) = appApiRequest(context, "GET", "/api/curriculum$qs")
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load curriculum files.")))
        }
        val arr = JSONObject(body).optJSONArray("materials") ?: JSONArray()
        val out = ArrayList<CurriculumItem>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val topicsJson = o.optJSONArray("topics") ?: JSONArray()
            val topics = (0 until topicsJson.length()).mapNotNull { topicsJson.optString(it).takeIf { t -> t.isNotBlank() } }
            out.add(
                CurriculumItem(
                    id = o.getString("id"),
                    folderId = o.optString("folder_id", ""),
                    title = o.optString("title", "Material"),
                    fileName = o.optString("file_name", "notes.txt"),
                    fileType = o.optString("file_type", "text"),
                    extractedLength = o.optInt("extracted_length", 0),
                    preview = o.optString("preview", ""),
                    topics = topics
                )
            )
        }
        return Result.success(out)
    }

    fun uploadCurriculum(
        context: Context,
        folderId: String,
        title: String,
        pastedText: String,
        fileName: String?,
        mimeType: String?,
        fileBytes: ByteArray?
    ): Result<Unit> {
        val fields = linkedMapOf(
            "folderId" to folderId,
            "title" to title.trim()
        )
        if (pastedText.isNotBlank()) {
            fields["pastedText"] = pastedText.trim()
        }
        val (code, body) = multipartApiRequest(
            context = context,
            pathAndQuery = "/api/curriculum",
            fields = fields,
            fileFieldName = "file",
            files = if (fileBytes != null && fileName != null && mimeType != null) {
                listOf(ChatAttachmentDraft(fileName, mimeType, fileBytes, mimeType.contains("pdf")))
            } else emptyList()
        )
        return if (code in 200..299) {
            Result.success(Unit)
        } else {
            Result.failure(IllegalStateException(extractErrorMsg(body, "Curriculum upload failed.")))
        }
    }

    fun deleteCurriculum(context: Context, materialId: String): Result<Unit> {
        val (code, body) = appApiRequest(context, "DELETE", "/api/curriculum?id=${enc(materialId)}")
        return if (code in 200..299) Result.success(Unit)
        else Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to delete material.")))
    }

    fun generateRecallQuiz(context: Context, taskTitle: String, folderId: String?): Result<RecallQuiz> {
        val payload = JSONObject()
            .put("mode", "generate")
            .put("taskTitle", taskTitle.trim())
        if (!folderId.isNullOrBlank()) payload.put("folderId", folderId)

        val (code, body) = appApiRequest(context, "POST", "/api/ai/recall", payload.toString())
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to generate recall quiz.")))
        }
        val json = JSONObject(body)
        val qArr = json.optJSONArray("questions") ?: JSONArray()
        val questions = (0 until qArr.length()).map { idx ->
            val q = qArr.getJSONObject(idx)
            RecallQuestion(
                question = q.optString("question", ""),
                hint = q.optString("hint", ""),
                keyConcept = q.optString("key_concept", ""),
                sourceLabel = q.optString("source_label", "")
            )
        }
        return Result.success(
            RecallQuiz(
                topic = json.optString("topic", taskTitle),
                resolvedFolderName = json.optString("resolvedFolderName").takeIf { it.isNotBlank() && it != "null" },
                usedCurriculumCount = json.optInt("usedCurriculumCount", 0),
                usedNotesCount = json.optInt("usedNotesCount", 0),
                questions = questions
            )
        )
    }

    fun gradeRecallQuiz(
        context: Context,
        taskTitle: String,
        folderId: String?,
        questions: List<RecallQuestion>,
        answers: List<String>
    ): Result<RecallGrade> {
        val qJson = JSONArray()
        questions.forEach { q ->
            qJson.put(JSONObject().put("question", q.question))
        }
        val aJson = JSONArray()
        answers.forEach { a -> aJson.put(a) }

        val payload = JSONObject()
            .put("mode", "grade")
            .put("taskTitle", taskTitle.trim())
            .put("questions", qJson)
            .put("answers", aJson)
        if (!folderId.isNullOrBlank()) payload.put("folderId", folderId)

        val (code, body) = appApiRequest(context, "POST", "/api/ai/recall", payload.toString())
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Could not grade quiz.")))
        }
        val json = JSONObject(body)
        return Result.success(
            RecallGrade(
                scorePct = json.optInt("score_pct", 0),
                strengths = json.optString("strengths", ""),
                gaps = json.optString("gaps", ""),
                followUpTaskTitle = json.optString("follow_up_task_title").takeIf { it.isNotBlank() && it != "null" }
            )
        )
    }

    // ------------------------------------------------------------------------
    // AI Chat Sessions + Multimodal /api/ai (Text, Photo, PDF)
    // ------------------------------------------------------------------------

    fun fetchChatSessions(context: Context): Result<List<ChatSessionItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val query = "/rest/v1/chat_sessions?user_id=eq.${enc(uid)}&order=updated_at.desc&limit=25&select=id,title,persona,updated_at"
        val (code, body) = supabaseRest(context, "GET", query)
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load chats.")))
        }
        val arr = JSONArray(body)
        return Result.success(
            (0 until arr.length()).map { i ->
                val o = arr.getJSONObject(i)
                ChatSessionItem(
                    id = o.getString("id"),
                    title = o.optString("title", "New Chat"),
                    persona = o.optString("persona", "coach"),
                    updatedAt = o.optString("updated_at", "")
                )
            }
        )
    }

    fun createChatSession(context: Context, title: String = "Android Chat"): Result<ChatSessionItem> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val payload = JSONObject()
            .put("user_id", uid)
            .put("title", title)
            .put("persona", "coach")
            .toString()
        val (code, body) = supabaseRest(context, "POST", "/rest/v1/chat_sessions", payload, "return=representation")
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Could not start chat session.")))
        }
        val o = JSONArray(body).getJSONObject(0)
        return Result.success(
            ChatSessionItem(
                id = o.getString("id"),
                title = o.optString("title", title),
                persona = o.optString("persona", "coach"),
                updatedAt = o.optString("updated_at", "")
            )
        )
    }

    fun fetchChatMessages(context: Context, sessionId: String): Result<List<ChatMessageItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val query = "/rest/v1/chat_messages?user_id=eq.${enc(uid)}&session_id=eq.${enc(sessionId)}&order=created_at.asc&limit=100&select=id,role,content,created_at"
        val (code, body) = supabaseRest(context, "GET", query)
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load messages.")))
        }
        val arr = JSONArray(body)
        return Result.success(
            (0 until arr.length()).map { i ->
                val o = arr.getJSONObject(i)
                ChatMessageItem(
                    id = o.getString("id"),
                    role = o.optString("role", "assistant"),
                    content = o.optString("content", ""),
                    createdAt = o.optString("created_at", "")
                )
            }
        )
    }

    fun saveChatMessage(context: Context, sessionId: String, role: String, content: String): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val payload = JSONObject()
            .put("user_id", uid)
            .put("session_id", sessionId)
            .put("role", role)
            .put("content", content)
            .toString()
        val (code, body) = supabaseRest(context, "POST", "/rest/v1/chat_messages", payload)
        return if (code in 200..299) Result.success(Unit)
        else Result.failure(IllegalStateException(extractErrorMsg(body, "Could not save message.")))
    }

    fun sendAiChat(
        context: Context,
        history: List<Pair<String, String>>,
        attachments: List<ChatAttachmentDraft>
    ): Result<String> {
        val msgArray = JSONArray()
        history.takeLast(20).forEach { (r, c) ->
            msgArray.put(JSONObject().put("role", r).put("content", c))
        }
        val payloadObj = JSONObject()
            .put("messages", msgArray)
            .put("persona", "coach")
            .put("userName", EvolvePrefs.getUserName(context) ?: "Student")
            .put("stream", false)

        val (code, body) = if (attachments.isEmpty()) {
            appApiRequest(context, "POST", "/api/ai", payloadObj.toString())
        } else {
            multipartApiRequest(
                context = context,
                pathAndQuery = "/api/ai",
                fields = mapOf("payload" to payloadObj.toString()),
                fileFieldName = "files",
                files = attachments
            )
        }

        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "AI Coach did not respond ($code).")))
        }
        return try {
            val json = JSONObject(body)
            val reply = json.optString("reply", "").ifBlank { json.optString("content", "") }
            val actionMsg = json.optJSONObject("action")?.optString("message")?.takeIf { it.isNotBlank() && it != "null" }
            val combined = if (actionMsg != null && !reply.contains(actionMsg)) {
                "$reply\n\n[$actionMsg]"
            } else {
                reply
            }
            if (combined.isBlank()) Result.failure(IllegalStateException("Empty AI response."))
            else Result.success(combined)
        } catch (e: Exception) {
            Result.failure(IllegalStateException(e.message ?: "Failed to parse AI reply."))
        }
    }

    // ------------------------------------------------------------------------
    // Habits & Finance & Notes (Supabase PostgREST)
    // ------------------------------------------------------------------------

    fun fetchHabits(context: Context): Result<List<HabitItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val today = todayIsoDate()
        val (hCode, hBody) = supabaseRest(
            context,
            "GET",
            "/rest/v1/habits?user_id=eq.${enc(uid)}&order=created_at.asc&select=id,name,description,frequency"
        )
        if (hCode !in 200..299 || hBody == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(hBody, "Failed to load habits.")))
        }
        val (lCode, lBody) = supabaseRest(
            context,
            "GET",
            "/rest/v1/habit_logs?user_id=eq.${enc(uid)}&order=completed_at.desc&limit=400&select=id,habit_id,completed_at"
        )
        val logsArr = if (lCode in 200..299 && lBody != null) JSONArray(lBody) else JSONArray()
        val totalByHabit = HashMap<String, Int>()
        val doneTodayIds = HashSet<String>()
        for (i in 0 until logsArr.length()) {
            val l = logsArr.getJSONObject(i)
            val hid = l.optString("habit_id")
            val comp = l.optString("completed_at")
            totalByHabit[hid] = (totalByHabit[hid] ?: 0) + 1
            if (comp.startsWith(today)) doneTodayIds.add(hid)
        }

        val hArr = JSONArray(hBody)
        return Result.success(
            (0 until hArr.length()).map { i ->
                val o = hArr.getJSONObject(i)
                val hid = o.getString("id")
                HabitItem(
                    id = hid,
                    name = o.optString("name", "Habit"),
                    description = o.optString("description").takeIf { it.isNotBlank() && it != "null" },
                    frequency = o.optString("frequency", "daily"),
                    completedToday = doneTodayIds.contains(hid),
                    totalCheckins = totalByHabit[hid] ?: 0
                )
            }
        )
    }

    fun createHabit(context: Context, name: String): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val obj = JSONObject()
            .put("user_id", uid)
            .put("name", name.trim())
            .put("frequency", "daily")
        val (code, body) = supabaseRest(context, "POST", "/rest/v1/habits", obj.toString())
        return if (code in 200..299) {
            EvolveSyncWorker.enqueueImmediateSync(context)
            Result.success(Unit)
        } else {
            Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to create habit.")))
        }
    }

    fun toggleHabitToday(context: Context, habit: HabitItem): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val today = todayIsoDate()
        return if (habit.completedToday) {
            val (code, body) = supabaseRest(
                context,
                "DELETE",
                "/rest/v1/habit_logs?user_id=eq.${enc(uid)}&habit_id=eq.${enc(habit.id)}&completed_at=gte.${enc("${today}T00:00:00")}"
            )
            if (code in 200..299) {
                EvolveSyncWorker.enqueueImmediateSync(context)
                Result.success(Unit)
            } else {
                Result.failure(IllegalStateException(extractErrorMsg(body, "Could not undo habit check-in.")))
            }
        } else {
            val obj = JSONObject()
                .put("user_id", uid)
                .put("habit_id", habit.id)
                .put("completed_at", nowIsoUtc())
            val (code, body) = supabaseRest(context, "POST", "/rest/v1/habit_logs", obj.toString())
            if (code in 200..299) {
                EvolveSyncWorker.enqueueImmediateSync(context)
                Result.success(Unit)
            } else {
                Result.failure(IllegalStateException(extractErrorMsg(body, "Could not check in habit.")))
            }
        }
    }

    fun fetchTransactions(context: Context): Result<List<TransactionItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val query = "/rest/v1/transactions?user_id=eq.${enc(uid)}&order=date.desc,created_at.desc&limit=100&select=id,amount,type,category,description,date"
        val (code, body) = supabaseRest(context, "GET", query)
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load transactions.")))
        }
        val arr = JSONArray(body)
        return Result.success(
            (0 until arr.length()).map { i ->
                val o = arr.getJSONObject(i)
                TransactionItem(
                    id = o.getString("id"),
                    amount = o.optDouble("amount", 0.0),
                    type = o.optString("type", "expense"),
                    category = o.optString("category").takeIf { it.isNotBlank() && it != "null" },
                    description = o.optString("description").takeIf { it.isNotBlank() && it != "null" },
                    date = o.optString("date", todayIsoDate())
                )
            }
        )
    }

    fun createTransaction(
        context: Context,
        type: String,
        amount: Double,
        category: String,
        description: String,
        date: String
    ): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val obj = JSONObject()
            .put("user_id", uid)
            .put("type", type)
            .put("amount", amount)
            .put("category", category.trim().ifBlank { "General" })
            .put("description", description.trim())
            .put("date", date.trim().ifBlank { todayIsoDate() })
        val (code, body) = supabaseRest(context, "POST", "/rest/v1/transactions", obj.toString())
        return if (code in 200..299) Result.success(Unit)
        else Result.failure(IllegalStateException(extractErrorMsg(body, "Could not log transaction.")))
    }

    fun deleteTransaction(context: Context, id: String): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val (code, body) = supabaseRest(
            context,
            "DELETE",
            "/rest/v1/transactions?id=eq.${enc(id)}&user_id=eq.${enc(uid)}"
        )
        return if (code in 200..299) Result.success(Unit)
        else Result.failure(IllegalStateException(extractErrorMsg(body, "Could not delete transaction.")))
    }

    fun fetchNotes(context: Context): Result<List<NoteItem>> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val query = "/rest/v1/notes?user_id=eq.${enc(uid)}&order=is_pinned.desc,updated_at.desc&limit=80&select=id,title,content,is_pinned,updated_at"
        val (code, body) = supabaseRest(context, "GET", query)
        if (code !in 200..299 || body == null) {
            return Result.failure(IllegalStateException(extractErrorMsg(body, "Failed to load notes.")))
        }
        val arr = JSONArray(body)
        return Result.success(
            (0 until arr.length()).map { i ->
                val o = arr.getJSONObject(i)
                NoteItem(
                    id = o.getString("id"),
                    title = o.optString("title", "Untitled"),
                    content = o.optString("content", "").let { if (it == "null") "" else it },
                    isPinned = o.optBoolean("is_pinned", false),
                    updatedAt = o.optString("updated_at", "")
                )
            }
        )
    }

    fun saveNote(context: Context, noteId: String?, title: String, content: String, isPinned: Boolean): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val obj = JSONObject()
            .put("user_id", uid)
            .put("title", title.trim())
            .put("content", content)
            .put("is_pinned", isPinned)
            .put("updated_at", nowIsoUtc())

        val (code, body) = if (noteId.isNullOrBlank()) {
            supabaseRest(context, "POST", "/rest/v1/notes", obj.toString())
        } else {
            supabaseRest(context, "PATCH", "/rest/v1/notes?id=eq.${enc(noteId)}&user_id=eq.${enc(uid)}", obj.toString())
        }
        return if (code in 200..299) Result.success(Unit)
        else Result.failure(IllegalStateException(extractErrorMsg(body, "Could not save note.")))
    }

    fun deleteNote(context: Context, noteId: String): Result<Unit> {
        val uid = EvolvePrefs.getUserId(context) ?: return Result.failure(IllegalStateException("Not signed in."))
        val (code, body) = supabaseRest(context, "DELETE", "/rest/v1/notes?id=eq.${enc(noteId)}&user_id=eq.${enc(uid)}")
        return if (code in 200..299) Result.success(Unit)
        else Result.failure(IllegalStateException(extractErrorMsg(body, "Could not delete note.")))
    }

    // ------------------------------------------------------------------------
    // Low-level authenticated HTTP runners with automatic 401 token refresh
    // ------------------------------------------------------------------------

    private fun supabaseRest(
        context: Context,
        method: String,
        pathAndQuery: String,
        jsonBody: String? = null,
        prefer: String? = null
    ): Pair<Int, String?> {
        val (supaUrl, anonKey) = ensureSupabaseConfig(context)
            ?: return 500 to """{"error":"Missing Supabase config"}"""

        fun attempt(): Pair<Int, String?> {
            val token = EvolvePrefs.getAccessToken(context)
                ?: return 401 to """{"error":"Not signed in"}"""
            val headers = HashMap<String, String>()
            headers["apikey"] = anonKey
            headers["Authorization"] = "Bearer $token"
            if (prefer != null) headers["Prefer"] = prefer
            return rawJsonRequest(method, URL("$supaUrl$pathAndQuery"), headers, jsonBody)
        }

        val first = attempt()
        if (first.first == 401 && refreshAccessToken(context)) {
            return attempt()
        }
        return first
    }

    private fun appApiRequest(
        context: Context,
        method: String,
        pathAndQuery: String,
        jsonBody: String? = null
    ): Pair<Int, String?> {
        fun attempt(): Pair<Int, String?> {
            val token = EvolvePrefs.getAccessToken(context)
                ?: return 401 to """{"error":"Not signed in"}"""
            val headers = mapOf("Authorization" to "Bearer $token")
            return rawJsonRequest(method, URL("${BuildConfig.BASE_WEB_URL}$pathAndQuery"), headers, jsonBody)
        }

        val first = attempt()
        if (first.first == 401 && refreshAccessToken(context)) {
            return attempt()
        }
        return first
    }

    private fun multipartApiRequest(
        context: Context,
        pathAndQuery: String,
        fields: Map<String, String>,
        fileFieldName: String,
        files: List<ChatAttachmentDraft>
    ): Pair<Int, String?> {
        fun attempt(): Pair<Int, String?> {
            val token = EvolvePrefs.getAccessToken(context)
                ?: return 401 to """{"error":"Not signed in"}"""
            val boundary = "----EvolveBoundary${UUID.randomUUID().toString().replace("-", "")}"
            val url = URL("${BuildConfig.BASE_WEB_URL}$pathAndQuery")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                doInput = true
                useCaches = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = 45_000
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                setRequestProperty("Accept", "application/json")
            }

            return try {
                val outStream = DataOutputStream(conn.outputStream)
                for ((name, value) in fields) {
                    outStream.writeBytes("--$boundary\r\n")
                    outStream.writeBytes("Content-Disposition: form-data; name=\"$name\"\r\n")
                    outStream.writeBytes("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
                    outStream.write(value.toByteArray(Charsets.UTF_8))
                    outStream.writeBytes("\r\n")
                }
                for (file in files) {
                    val safeName = file.name.replace("\"", "_")
                    outStream.writeBytes("--$boundary\r\n")
                    outStream.writeBytes("Content-Disposition: form-data; name=\"$fileFieldName\"; filename=\"$safeName\"\r\n")
                    outStream.writeBytes("Content-Type: ${file.mimeType}\r\n\r\n")
                    outStream.write(file.bytes)
                    outStream.writeBytes("\r\n")
                }
                outStream.writeBytes("--$boundary--\r\n")
                outStream.flush()
                outStream.close()

                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val body = stream?.let { BufferedReader(InputStreamReader(it)).use { r -> r.readText() } }
                code to body
            } catch (e: Exception) {
                500 to JSONObject().put("error", e.message ?: "Upload failed").toString()
            } finally {
                conn.disconnect()
            }
        }

        val first = attempt()
        if (first.first == 401 && refreshAccessToken(context)) {
            return attempt()
        }
        return first
    }

    private fun rawJsonRequest(
        method: String,
        url: URL,
        headers: Map<String, String>,
        jsonBody: String?
    ): Pair<Int, String?> {
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Accept", "application/json")
            headers.forEach { (k, v) -> setRequestProperty(k, v) }
            if (jsonBody != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
            }
        }
        return try {
            if (jsonBody != null) {
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(jsonBody) }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.let { BufferedReader(InputStreamReader(it)).use { r -> r.readText() } }
            code to body
        } catch (e: Exception) {
            500 to JSONObject().put("error", e.message ?: "Network error").toString()
        } finally {
            conn.disconnect()
        }
    }

    private fun extractErrorMsg(body: String?, fallback: String): String {
        if (body.isNullOrBlank()) return fallback
        return try {
            val o = JSONObject(body)
            o.optString("error_description").takeIf { it.isNotBlank() }
                ?: o.optString("msg").takeIf { it.isNotBlank() }
                ?: o.optString("message").takeIf { it.isNotBlank() }
                ?: o.optString("error").takeIf { it.isNotBlank() }
                ?: fallback
        } catch (_: Exception) {
            fallback
        }
    }

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    fun readBytesFromUri(context: Context, uri: Uri, maxBytes: Int = 3_900_000): Pair<String, Pair<String, ByteArray>>? {
        val resolver = context.contentResolver
        val mime = resolver.getType(uri) ?: "application/octet-stream"
        var fileName = "attachment"
        resolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) fileName = c.getString(idx) ?: fileName
            }
        }
        val input = resolver.openInputStream(uri) ?: return null
        val buffer = ByteArrayOutputStream()
        val chunk = ByteArray(8192)
        var total = 0
        input.use { stream ->
            while (true) {
                val n = stream.read(chunk)
                if (n <= 0) break
                total += n
                if (total > maxBytes) return null
                buffer.write(chunk, 0, n)
            }
        }
        return fileName to (mime to buffer.toByteArray())
    }
}
