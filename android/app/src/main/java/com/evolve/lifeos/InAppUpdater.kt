package com.evolve.lifeos

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

object InAppUpdater {
    private const val UPDATE_DIR = "updates"
    private const val APK_FILENAME = "Evolve-Android.apk"
    private const val MAX_REDIRECTS = 5
    private const val MIN_VALID_APK_BYTES = 100_000L

    fun canRequestPackageInstalls(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    fun buildInstallPermissionIntent(context: Context): Intent {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            )
        } else {
            Intent(Settings.ACTION_SECURITY_SETTINGS)
        }
    }

    fun downloadApk(
        context: Context,
        downloadUrl: String,
        onProgress: (percent: Int, downloadedBytes: Long, totalBytes: Long) -> Unit
    ): Result<File> {
        val updatesDir = File(context.cacheDir, UPDATE_DIR).apply { mkdirs() }
        val tempFile = File(updatesDir, "$APK_FILENAME.part")
        val targetFile = File(updatesDir, APK_FILENAME)
        if (tempFile.exists()) tempFile.delete()

        return try {
            var currentUrl = downloadUrl
            var conn: HttpURLConnection? = null
            var redirects = 0

            while (redirects < MAX_REDIRECTS) {
                val c = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = true
                    connectTimeout = 15_000
                    readTimeout = 45_000
                    setRequestProperty("User-Agent", "EvolveAndroid/${BuildConfig.VERSION_NAME}")
                    setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*")
                }
                c.connect()
                val code = c.responseCode
                if (code in listOf(
                        HttpURLConnection.HTTP_MOVED_PERM,
                        HttpURLConnection.HTTP_MOVED_TEMP,
                        HttpURLConnection.HTTP_SEE_OTHER,
                        307,
                        308
                    )
                ) {
                    val location = c.getHeaderField("Location")
                    c.disconnect()
                    if (location.isNullOrBlank()) {
                        return Result.failure(IllegalStateException("Update redirect missing location."))
                    }
                    currentUrl = URL(URL(currentUrl), location).toString()
                    redirects += 1
                    continue
                }
                conn = c
                break
            }

            val activeConn = conn ?: return Result.failure(IllegalStateException("Too many redirects while downloading update."))
            try {
                val code = activeConn.responseCode
                if (code !in 200..299) {
                    return Result.failure(IllegalStateException("Download failed (HTTP $code)."))
                }

                val totalBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    activeConn.contentLengthLong
                } else {
                    activeConn.contentLength.toLong()
                }

                var downloaded = 0L
                var lastReportedPct = -1
                val buffer = ByteArray(16 * 1024)

                activeConn.inputStream.use { input ->
                    FileOutputStream(tempFile).use { output ->
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read

                            val pct = if (totalBytes > 0L) {
                                ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            } else {
                                -1
                            }
                            if (pct != lastReportedPct) {
                                lastReportedPct = pct
                                onProgress(pct, downloaded, totalBytes)
                            }
                        }
                        output.flush()
                    }
                }

                if (tempFile.length() < MIN_VALID_APK_BYTES) {
                    tempFile.delete()
                    return Result.failure(IllegalStateException("Downloaded update file is incomplete."))
                }

                if (targetFile.exists()) targetFile.delete()
                if (!tempFile.renameTo(targetFile)) {
                    tempFile.copyTo(targetFile, overwrite = true)
                    tempFile.delete()
                }

                onProgress(100, targetFile.length(), if (totalBytes > 0L) totalBytes else targetFile.length())
                Result.success(targetFile)
            } finally {
                activeConn.disconnect()
            }
        } catch (e: Exception) {
            if (tempFile.exists()) tempFile.delete()
            Result.failure(IllegalStateException(e.message ?: "Could not download update."))
        }
    }

    fun launchInstaller(context: Context, apkFile: File): Result<Unit> {
        return try {
            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                apkFile
            )
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(IllegalStateException(e.message ?: "Could not open Android updater."))
        }
    }
}
