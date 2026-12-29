package com.evolve.lifeos

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.core.content.ContextCompat
import kotlin.math.sqrt

/**
 * Hardware-level microphone RMS sampler for Live Noise Guard inside the Android app.
 * Avoids Android WebView AudioContext suspension and getUserMedia quirks on Samsung devices.
 */
object NativeNoiseMonitor {
    private const val SAMPLE_RATE = 16_000
    @Volatile private var running = false
    @Volatile private var currentScore = 0
    @Volatile private var lastError: String? = null
    private var workerThread: Thread? = null

    fun getScore(): Int = currentScore

    fun getError(): String? = lastError

    fun isRunning(): Boolean = running

    fun hasMicPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

    @SuppressLint("MissingPermission")
    @Synchronized
    fun start(context: Context): Boolean {
        if (!hasMicPermission(context)) {
            lastError = "permission_denied"
            currentScore = 0
            return false
        }
        if (running) {
            lastError = null
            return true
        }

        val minBuf = AudioRecord.getMinBufferSize(
            SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) {
            lastError = "device_error"
            return false
        }

        val bufferSize = maxOf(minBuf * 2, 2048)
        val recorder = try {
            AudioRecord(
                MediaRecorder.AudioSource.MIC,
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize
            )
        } catch (_: Exception) {
            lastError = "device_error"
            return false
        }

        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
            try {
                recorder.release()
            } catch (_: Exception) {
            }
            lastError = "device_error"
            return false
        }

        lastError = null
        running = true
        currentScore = 0

        workerThread = Thread {
            val buffer = ShortArray(1024)
            var smoothed = 0.0
            try {
                recorder.startRecording()
                while (running) {
                    val read = recorder.read(buffer, 0, buffer.size)
                    if (read > 0) {
                        var sumSquares = 0.0
                        for (i in 0 until read) {
                            val normalized = buffer[i] / 32768.0
                            sumSquares += normalized * normalized
                        }
                        val rms = sqrt(sumSquares / read)
                        val instant = ((rms / 0.16) * 100.0).coerceIn(0.0, 100.0)
                        smoothed = smoothed * 0.55 + instant * 0.45
                        currentScore = smoothed.toInt().coerceIn(0, 100)
                    } else if (read < 0) {
                        lastError = "device_error"
                        break
                    }
                }
            } catch (_: Exception) {
                lastError = "device_error"
            } finally {
                running = false
                try {
                    recorder.stop()
                } catch (_: Exception) {
                }
                try {
                    recorder.release()
                } catch (_: Exception) {
                }
            }
        }.apply {
            name = "EvolveNoiseMonitor"
            isDaemon = true
            start()
        }

        return true
    }

    @Synchronized
    fun stop() {
        running = false
        currentScore = 0
        workerThread = null
    }
}
