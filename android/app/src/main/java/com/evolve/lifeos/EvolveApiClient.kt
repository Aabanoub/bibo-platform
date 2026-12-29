package com.evolve.lifeos

import android.content.Context
import android.net.Uri
import android.util.Base64
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom

data class VersionInfo(
    val webBuildId: String,
    val latestApkVersionCode: Int,
    val latestApkVersionName: String,
    val apkDownloadUrl: String,
    val releasesPageUrl: String,
    val supabaseUrl: String?,
    val supabaseAnonKey: String?
)

object EvolveApiClient {
    private const val CONNECT_TIMEOUT_MS = 12_000
    private const val READ_TIMEOUT_MS = 18_000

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
        return postSyncAction(token, JSONObject().put("completeTaskId", taskId))
    }

    fun toggleHabit(token: String, habitId: String): Boolean {
        return postSyncAction(token, JSONObject().put("toggleHabitId", habitId))
    }

    private fun postSyncAction(token: String, payloadJson: JSONObject): Boolean {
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
            OutputStreamWriter(conn.outputStream).use { it.write(payloadJson.toString()) }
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

    fun exchangePkceCode(context: Context, authCode: String): Result<Pair<String, String>> {
        return try {
            val (supaUrl, anonKey) = ensureSupabaseConfig(context)
                ?: return Result.failure(IllegalStateException("Missing Evolve server configuration."))
            val verifier = EvolvePrefs.getPkceVerifier(context)
                ?: return Result.failure(IllegalStateException("Google sign-in session expired. Please try again."))

            val url = URL("$supaUrl/auth/v1/token?grant_type=pkce")
            val payload = JSONObject()
                .put("auth_code", authCode)
                .put("code_verifier", verifier)
                .toString()

            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                setRequestProperty("apikey", anonKey)
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                setRequestProperty("Accept", "application/json")
            }

            val code: Int
            val body: String?
            try {
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }
                code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                body = stream?.let { BufferedReader(InputStreamReader(it)).use { r -> r.readText() } }
            } finally {
                conn.disconnect()
            }

            EvolvePrefs.setPkceVerifier(context, null)
            if (code !in 200..299 || body.isNullOrBlank()) {
                return Result.failure(IllegalStateException("Google sign-in verification failed ($code)."))
            }

            val json = JSONObject(body)
            val accessToken = json.optString("access_token")
            val refreshToken = json.optString("refresh_token")
            if (accessToken.isBlank() || refreshToken.isBlank()) {
                return Result.failure(IllegalStateException("Missing session tokens from Google sign-in."))
            }
            Result.success(accessToken to refreshToken)
        } catch (e: Exception) {
            Result.failure(IllegalStateException(e.message ?: "Google sign-in failed."))
        }
    }
}
