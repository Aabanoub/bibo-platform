package com.evolve.lifeos

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.compose.setContent
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.NightlightRound
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import kotlinx.coroutines.delay

/**
 * Private, discreet, owner-only Beta Reset Mode protected by Android BiometricPrompt
 * (Fingerprint + Face Recognition + PIN/Pattern fallback) and FLAG_SECURE.
 * Re-locks automatically whenever the user leaves/backgrounds this screen.
 */
class ResetModeActivity : FragmentActivity() {

    private var unlockedState by mutableStateOf(false)
    private var authErrorState by mutableStateOf<String?>(null)
    private var wasStopped = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Hide content from screenshots and Recents switcher for privacy & dignity
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )

        setContent {
            EvolveTheme {
                if (unlockedState) {
                    ResetModeMainScreen(
                        onLockAndClose = {
                            unlockedState = false
                            finish()
                        }
                    )
                } else {
                    BiometricLockScreen(
                        error = authErrorState,
                        onUnlock = { triggerBiometricPrompt() },
                        onClose = { finish() }
                    )
                }
            }
        }

        triggerBiometricPrompt()
    }

    override fun onStop() {
        super.onStop()
        // Auto-lock every time user closes or switches away from Reset Mode
        if (unlockedState) {
            unlockedState = false
            wasStopped = true
        }
    }

    override fun onRestart() {
        super.onRestart()
        if (wasStopped && !unlockedState) {
            wasStopped = false
            triggerBiometricPrompt()
        }
    }

    private fun triggerBiometricPrompt() {
        authErrorState = null
        val manager = BiometricManager.from(this)
        val authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG or
            BiometricManager.Authenticators.BIOMETRIC_WEAK or
            BiometricManager.Authenticators.DEVICE_CREDENTIAL

        val canAuth = manager.canAuthenticate(authenticators)
        if (canAuth == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ||
            canAuth == BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE ||
            canAuth == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE
        ) {
            authErrorState = "Set up Fingerprint, Face Unlock, or Screen Lock PIN in phone Settings to protect Reset Mode."
            return
        }

        val executor = ContextCompat.getMainExecutor(this)
        val prompt = BiometricPrompt(
            this,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    super.onAuthenticationSucceeded(result)
                    unlockedState = true
                    authErrorState = null
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    super.onAuthenticationError(errorCode, errString)
                    if (errorCode != BiometricPrompt.ERROR_USER_CANCELED &&
                        errorCode != BiometricPrompt.ERROR_NEGATIVE_BUTTON
                    ) {
                        authErrorState = errString.toString()
                    }
                }

                override fun onAuthenticationFailed() {
                    super.onAuthenticationFailed()
                    authErrorState = "Not recognized. Try again."
                }
            }
        )

        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock Reset Mode")
            .setSubtitle("Use Fingerprint, Face Recognition, or PIN")
            .setAllowedAuthenticators(authenticators)
            .build()

        prompt.authenticate(info)
    }
}

@Composable
private fun BiometricLockScreen(
    error: String?,
    onUnlock: () -> Unit,
    onClose: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF070A12))
            .systemBarsPadding()
            .padding(24.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(24.dp))
                .border(1.dp, Color(0xFF26334B), RoundedCornerShape(24.dp))
                .padding(28.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(72.dp)
                    .background(Color(0x2610B981), CircleShape)
                    .border(1.dp, Color(0x4D34D399), CircleShape),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Rounded.Fingerprint,
                    contentDescription = null,
                    tint = Color(0xFF34D399),
                    modifier = Modifier.size(38.dp)
                )
            }

            Spacer(modifier = Modifier.height(18.dp))

            Text(
                text = "Reset Mode",
                color = Color.White,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Private • Locked with Fingerprint & Face Recognition",
                color = Color(0xFF94A3B8),
                fontSize = 12.5.sp,
                textAlign = TextAlign.Center
            )

            if (!error.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(14.dp))
                Text(
                    text = error,
                    color = Color(0xFFFDA4AF),
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            Button(
                onClick = onUnlock,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669))
            ) {
                Icon(
                    imageVector = Icons.Rounded.Lock,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp),
                    tint = Color.White
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text("Unlock", fontWeight = FontWeight.Bold, color = Color.White)
            }

            Spacer(modifier = Modifier.height(10.dp))

            OutlinedButton(
                onClick = onClose,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(44.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text("Back", color = Color(0xFF94A3B8), fontSize = 13.sp)
            }
        }
    }
}

@Composable
private fun ResetModeMainScreen(onLockAndClose: () -> Unit) {
    val context = LocalContext.current
    var activeTab by remember { mutableIntStateOf(0) }
    var stats by remember { mutableStateOf(ResetModePrefs.computeStats(context)) }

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
            IconButton(onClick = onLockAndClose) {
                Icon(
                    imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                    contentDescription = "Lock and Exit",
                    tint = Color.White
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Reset",
                    color = Color.White,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "On-device private • Owner Beta",
                    color = Color(0xFF6EE7B7),
                    fontSize = 11.5.sp
                )
            }
            OutlinedButton(
                onClick = onLockAndClose,
                shape = RoundedCornerShape(10.dp)
            ) {
                Icon(
                    imageVector = Icons.Rounded.Lock,
                    contentDescription = null,
                    tint = Color(0xFFCBD5E1),
                    modifier = Modifier.size(14.dp)
                )
                Spacer(modifier = Modifier.width(5.dp))
                Text("Lock", color = Color(0xFFCBD5E1), fontSize = 12.sp)
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        // Segmented Tabs
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(12.dp))
                .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(12.dp))
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            listOf("3-Min Reset", "Progress", "Shield").forEachIndexed { idx, label ->
                val selected = activeTab == idx
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .background(
                            if (selected) Color(0xFF059669) else Color.Transparent,
                            RoundedCornerShape(9.dp)
                        )
                        .clickable {
                            activeTab = idx
                            stats = ResetModePrefs.computeStats(context)
                        }
                        .padding(vertical = 8.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = label,
                        color = if (selected) Color.White else Color(0xFF94A3B8),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            when (activeTab) {
                0 -> ResetFlowTab(
                    onRecorded = {
                        stats = ResetModePrefs.computeStats(context)
                    }
                )
                1 -> ProgressTab(
                    stats = stats,
                    onCleared = {
                        ResetModePrefs.clearAll(context)
                        stats = ResetModePrefs.computeStats(context)
                    }
                )
                else -> ShieldToolsTab()
            }
            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ResetFlowTab(onRecorded: () -> Unit) {
    val context = LocalContext.current
    val triggers = listOf("Bored", "Stressed", "Lonely", "Tired", "Late Night", "Scrolling")
    val actions = listOf(
        "Stand up right now & wash your face with cold water.",
        "Do 20 pushups or walk outside your room for 2 minutes.",
        "Put your phone on a charger across the room and read 1 page.",
        "Drink a cold glass of water and take 5 slow deep breaths."
    )

    var selectedTrigger by remember { mutableStateOf("Bored") }
    var actionIdx by remember { mutableIntStateOf(0) }
    var timerSec by remember { mutableIntStateOf(0) }
    var breathPhase by remember { mutableStateOf("Breathe In (4s)") }

    val pulse by rememberInfiniteTransition(label = "breath").animateFloat(
        initialValue = 0.85f,
        targetValue = 1.15f,
        animationSpec = infiniteRepeatable(
            animation = tween(4000, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "scale"
    )

    LaunchedEffect(Unit) {
        var step = 0
        while (true) {
            breathPhase = when (step % 3) {
                0 -> "Breathe In slowly (4s)"
                1 -> "Hold calmly (4s)"
                else -> "Exhale slowly (6s)"
            }
            delay(if (step % 3 == 2) 6000L else 4000L)
            step += 1
        }
    }

    LaunchedEffect(timerSec) {
        if (timerSec > 0) {
            delay(1000L)
            timerSec -= 1
        }
    }

    // Breathing Card
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(18.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(18.dp))
            .padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(
            modifier = Modifier
                .size(106.dp)
                .scale(pulse)
                .background(Color(0x2610B981), CircleShape)
                .border(2.dp, Color(0x8034D399), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = if (timerSec > 0) String.format("%02d:%02d", timerSec / 60, timerSec % 60) else "RESET",
                color = Color(0xFFA7F3D0),
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold
            )
        }
        Spacer(modifier = Modifier.height(14.dp))
        Text(text = breathPhase, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        Text(
            text = "Most urges peak and fade in 10 minutes. Stay steady.",
            color = Color(0xFF94A3B8),
            fontSize = 11.5.sp,
            textAlign = TextAlign.Center
        )
        Spacer(modifier = Modifier.height(12.dp))
        OutlinedButton(
            onClick = { timerSec = if (timerSec > 0) 0 else 600 },
            shape = RoundedCornerShape(12.dp)
        ) {
            Text(
                text = if (timerSec > 0) "Stop 10m Cool-Down" else "Start 10-Min Cool-Down",
                color = Color(0xFF6EE7B7),
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold
            )
        }
    }

    // Physical Redirect Card
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = "INSTANT PHYSICAL RESET",
                color = Color(0xFF60A5FA),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(3.dp))
            Text(
                text = actions[actionIdx % actions.size],
                color = Color(0xFFE2E8F0),
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium
            )
        }
        IconButton(onClick = { actionIdx += 1 }) {
            Icon(Icons.Rounded.Refresh, contentDescription = "Next idea", tint = Color(0xFF93C5FD))
        }
    }

    // Trigger Selector
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp)
    ) {
        Text(
            text = "What's really behind this right now?",
            color = Color.White,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold
        )
        Spacer(modifier = Modifier.height(8.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            triggers.forEach { t ->
                val active = selectedTrigger == t
                Box(
                    modifier = Modifier
                        .background(
                            if (active) Color(0x3310B981) else Color(0xFF111827),
                            RoundedCornerShape(999.dp)
                        )
                        .border(
                            1.dp,
                            if (active) Color(0xFF34D399) else Color(0xFF334155),
                            RoundedCornerShape(999.dp)
                        )
                        .clickable { selectedTrigger = t }
                        .padding(horizontal = 12.dp, vertical = 6.dp)
                ) {
                    Text(
                        text = t,
                        color = if (active) Color(0xFFA7F3D0) else Color(0xFFCBD5E1),
                        fontSize = 12.sp,
                        fontWeight = if (active) FontWeight.Bold else FontWeight.Normal
                    )
                }
            }
        }
    }

    // Buttons
    Button(
        onClick = {
            ResetModePrefs.recordEntry(context, "win", selectedTrigger)
            Toast.makeText(context, "Nice win! +1 Urge Surfed.", Toast.LENGTH_SHORT).show()
            onRecorded()
        },
        modifier = Modifier
            .fillMaxWidth()
            .height(50.dp),
        shape = RoundedCornerShape(14.dp),
        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669))
    ) {
        Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(8.dp))
        Text("I Surfed the Urge (+1 Win)", fontWeight = FontWeight.Bold, color = Color.White)
    }

    OutlinedButton(
        onClick = {
            ResetModePrefs.recordEntry(context, "slip", selectedTrigger)
            Toast.makeText(context, "Logged privately. Tomorrow starts fresh.", Toast.LENGTH_SHORT).show()
            onRecorded()
        },
        modifier = Modifier
            .fillMaxWidth()
            .height(44.dp),
        shape = RoundedCornerShape(14.dp)
    ) {
        Text("Log a slip (no shame, keep your %)", color = Color(0xFF94A3B8), fontSize = 12.sp)
    }
}

@Composable
private fun ProgressTab(stats: ResetStats, onCleared: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        StatCard(
            modifier = Modifier.weight(1f),
            label = "URGES SURFED",
            value = "${stats.totalWins}",
            accent = Color(0xFF34D399)
        )
        StatCard(
            modifier = Modifier.weight(1f),
            label = "30-DAY RATE",
            value = "${stats.resiliencePct}%",
            accent = Color(0xFF60A5FA),
            sub = "${stats.cleanDaysLast30}/30 clean days"
        )
    }

    if (stats.topTrigger != null) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
                .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
                .padding(14.dp)
        ) {
            Text(
                text = "PRIVATE PATTERN INSIGHT",
                color = Color(0xFFFCD34D),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = buildString {
                    append("Top trigger: ${stats.topTrigger}.")
                    if (stats.isLateNightPattern) {
                        append(" Most urges happen late at night — try Night Shield.")
                    }
                },
                color = Color(0xFFE2E8F0),
                fontSize = 12.5.sp
            )
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text(
            text = "Recent Check-Ins (Local Only)",
            color = Color.White,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold
        )
        if (stats.recentLogs.isEmpty()) {
            Text("No check-ins yet.", color = Color(0xFF64748B), fontSize = 12.sp)
        } else {
            stats.recentLogs.forEach { entry ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "${if (entry.type == "win") "✓ Surfed" else "• Slip"} — ${entry.trigger}",
                        color = if (entry.type == "win") Color(0xFF6EE7B7) else Color(0xFF94A3B8),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium
                    )
                    Text(
                        text = entry.dayKey,
                        color = Color(0xFF64748B),
                        fontSize = 11.sp
                    )
                }
            }
        }
    }

    OutlinedButton(
        onClick = onCleared,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp)
    ) {
        Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = Color(0xFFFDA4AF), modifier = Modifier.size(16.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text("Clear All Local Reset Data", color = Color(0xFFFDA4AF), fontSize = 12.sp)
    }
}

@Composable
private fun StatCard(
    modifier: Modifier = Modifier,
    label: String,
    value: String,
    accent: Color,
    sub: String? = null
) {
    Column(
        modifier = modifier
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp)
    ) {
        Text(text = label, color = Color(0xFF94A3B8), fontSize = 10.sp, fontWeight = FontWeight.Bold)
        Spacer(modifier = Modifier.height(4.dp))
        Text(text = value, color = accent, fontSize = 26.sp, fontWeight = FontWeight.Bold)
        if (!sub.isNullOrBlank()) {
            Text(text = sub, color = Color(0xFF64748B), fontSize = 10.5.sp)
        }
    }
}

@Composable
private fun ShieldToolsTab() {
    val context = LocalContext.current

    fun copyDns(value: String, label: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText(label, value))
        Toast.makeText(context, "Copied: $value", Toast.LENGTH_SHORT).show()
    }

    // Night Shield quick lock
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.NightlightRound, contentDescription = null, tint = Color(0xFFFCD34D), modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("Quick Night Shield", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
        Text(
            text = "Locks non-allowed apps & turns on Auto Do Not Disturb using your existing Focus Shield setup.",
            color = Color(0xFF94A3B8),
            fontSize = 12.sp
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Button(
                onClick = {
                    FocusBlockerPrefs.startBlocking(context, 3600L, "Night Shield (1h)")
                    Toast.makeText(context, "Shield locked for 1 hour", Toast.LENGTH_SHORT).show()
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB))
            ) {
                Text("1 Hour", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
            Button(
                onClick = {
                    FocusBlockerPrefs.startBlocking(context, 8 * 3600L, "Night Shield (Sleep)")
                    Toast.makeText(context, "Shield locked for 8 hours", Toast.LENGTH_SHORT).show()
                },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669))
            ) {
                Text("Sleep (8h)", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
    }

    // Free System-Wide Private DNS Safe Filter
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Shield, contentDescription = null, tint = Color(0xFF60A5FA), modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("Free System-Wide DNS Filter", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
        Text(
            text = "Zero battery drain, blocks adult sites across Chrome & apps at the Android OS level. Copy one hostname, then paste into Settings → Private DNS.",
            color = Color(0xFF94A3B8),
            fontSize = 12.sp
        )

        DnsOptionRow(
            title = "Cloudflare Family (Fastest)",
            host = "family.cloudflare-dns.com",
            onCopy = { copyDns("family.cloudflare-dns.com", "Cloudflare Family DNS") }
        )
        DnsOptionRow(
            title = "CleanBrowsing Family Filter",
            host = "family-filter-dns.cleanbrowsing.org",
            onCopy = { copyDns("family-filter-dns.cleanbrowsing.org", "CleanBrowsing DNS") }
        )

        OutlinedButton(
            onClick = {
                try {
                    context.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS))
                } catch (_: Exception) {
                    try {
                        context.startActivity(Intent(Settings.ACTION_SETTINGS))
                    } catch (_: Exception) {
                    }
                }
            },
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(10.dp)
        ) {
            Text("Open Network / Private DNS Settings", color = Color(0xFF93C5FD), fontSize = 12.sp)
        }
    }
}

@Composable
private fun DnsOptionRow(title: String, host: String, onCopy: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF111827), RoundedCornerShape(10.dp))
            .border(1.dp, Color(0xFF26334B), RoundedCornerShape(10.dp))
            .clickable { onCopy() }
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = title, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Text(text = host, color = Color(0xFF60A5FA), fontSize = 11.sp)
        }
        Icon(Icons.Rounded.ContentCopy, contentDescription = "Copy DNS", tint = Color(0xFF94A3B8), modifier = Modifier.size(16.dp))
    }
}
