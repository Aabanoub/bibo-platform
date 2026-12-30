package com.evolve.lifeos

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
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
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MenuBook
import androidx.compose.material.icons.rounded.NightlightRound
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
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
 * 100% local on-device storage — zero cloud sync, zero browsing logs.
 */
class ResetModeActivity : FragmentActivity() {

    private var unlockedState by mutableStateOf(false)
    private var authErrorState by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )

        setContent {
            if (unlockedState) {
                ResetModeMainScreen(
                    onLockAndClose = {
                        unlockedState = false
                        finish()
                    }
                )
            } else {
                BiometricLockScreen(
                    errorMessage = authErrorState,
                    onRetry = { triggerBiometricPrompt() },
                    onExit = { finish() }
                )
            }
        }

        triggerBiometricPrompt()
    }

    override fun onStop() {
        super.onStop()
        unlockedState = false
    }

    override fun onRestart() {
        super.onRestart()
        if (!unlockedState) {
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
        if (canAuth != BiometricManager.BIOMETRIC_SUCCESS) {
            authErrorState = "Set up a screen lock, fingerprint, or face unlock in Android Settings to open Reset Mode."
            return
        }

        val executor = ContextCompat.getMainExecutor(this)
        val prompt = BiometricPrompt(
            this,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    super.onAuthenticationSucceeded(result)
                    authErrorState = null
                    unlockedState = true
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    super.onAuthenticationError(errorCode, errString)
                    if (errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                        errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                        errorCode == BiometricPrompt.ERROR_CANCELED
                    ) {
                        authErrorState = "Locked. Tap Unlock to verify again."
                    } else {
                        authErrorState = errString.toString()
                    }
                }

                override fun onAuthenticationFailed() {
                    super.onAuthenticationFailed()
                    authErrorState = "Not recognized. Try again."
                }
            }
        )

        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock Reset Mode")
            .setSubtitle("Use fingerprint, face, or device PIN")
            .setAllowedAuthenticators(authenticators)
            .build()

        prompt.authenticate(promptInfo)
    }
}

@Composable
private fun BiometricLockScreen(
    errorMessage: String?,
    onRetry: () -> Unit,
    onExit: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF070B14))
            .systemBarsPadding()
            .padding(28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Box(
            modifier = Modifier
                .size(84.dp)
                .background(Color(0x1A10B981), CircleShape)
                .border(1.5.dp, Color(0x6610B981), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = Icons.Rounded.Fingerprint,
                contentDescription = "Biometric Lock",
                tint = Color(0xFF34D399),
                modifier = Modifier.size(44.dp)
            )
        }
        Spacer(modifier = Modifier.height(20.dp))
        Text(
            text = "Reset Mode Locked",
            color = Color.White,
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = "Protected privately on this device only. Nothing here is synced or shared.",
            color = Color(0xFF94A3B8),
            fontSize = 13.sp,
            textAlign = TextAlign.Center
        )
        if (!errorMessage.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(14.dp))
            Text(
                text = errorMessage,
                color = Color(0xFFFCA5A5),
                fontSize = 12.sp,
                textAlign = TextAlign.Center
            )
        }
        Spacer(modifier = Modifier.height(24.dp))
        Button(
            onClick = onRetry,
            modifier = Modifier
                .fillMaxWidth()
                .height(48.dp),
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF059669))
        ) {
            Icon(Icons.Rounded.Lock, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("Unlock", fontWeight = FontWeight.Bold, color = Color.White)
        }
        Spacer(modifier = Modifier.height(10.dp))
        OutlinedButton(
            onClick = onExit,
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp)
        ) {
            Text("Back", color = Color(0xFF94A3B8), fontSize = 13.sp)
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
                    text = "Evidence-based • 100% local private",
                    color = Color(0xFF6EE7B7),
                    fontSize = 11.sp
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

        // 4 Segmented Tabs
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(12.dp))
                .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(12.dp))
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            listOf("Reset", "Progress", "Shield", "Learn").forEachIndexed { idx, label ->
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
                        fontSize = 11.5.sp,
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
                    onRecorded = { stats = ResetModePrefs.computeStats(context) },
                    onOpenShield = { activeTab = 2 }
                )
                1 -> ProgressTab(
                    stats = stats,
                    onCleared = {
                        ResetModePrefs.clearAll(context)
                        stats = ResetModePrefs.computeStats(context)
                    }
                )
                2 -> ShieldToolsTab()
                else -> LearnScienceTab()
            }
            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}

// ============================================================================
// TAB 1 — EVIDENCE-BASED URGE SURFING (CBT / ACT / MBRP)
// ============================================================================
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ResetFlowTab(onRecorded: () -> Unit, onOpenShield: () -> Unit) {
    val context = LocalContext.current
    val haltTriggers = listOf("Hungry", "Angry", "Lonely", "Tired", "Bored", "Stressed")
    val competingActions = listOf(
        "Leave phone outside room & walk 2 min",
        "Cold water on face + 5 deep exhales",
        "20 pushups or quick stretch right now",
        "Message or call a trusted friend",
        "5-min offline task or read 1 page"
    )
    val safeguards = listOf(
        "Arm Night Shield earlier",
        "Charge phone outside bedroom",
        "Mute trigger social accounts",
        "Don't take phone to bathroom"
    )

    var selectedTrigger by remember { mutableStateOf("Bored") }
    var intensity by remember { mutableIntStateOf(6) }
    var selectedActionIdx by remember { mutableIntStateOf(0) }
    var timerSec by remember { mutableIntStateOf(0) }
    var breathPhase by remember { mutableStateOf("Notice the urge without fighting it") }
    var showSlipRecovery by remember { mutableStateOf(false) }
    var chosenSafeguard by remember { mutableStateOf(safeguards.first()) }

    val pulse by rememberInfiniteTransition(label = "breath").animateFloat(
        initialValue = 0.88f,
        targetValue = 1.12f,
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
                0 -> "Breathe In slowly (4s) — notice body tension"
                1 -> "Hold calmly (4s) — let the wave crest"
                else -> "Exhale slowly (6s) — watch it fade"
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

    // 1. Urge-Surfing Wave Timer
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(18.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(18.dp))
            .padding(18.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(
            modifier = Modifier
                .size(102.dp)
                .scale(pulse)
                .background(Color(0x2610B981), CircleShape)
                .border(2.dp, Color(0x8034D399), CircleShape),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = if (timerSec > 0) String.format("%02d:%02d", timerSec / 60, timerSec % 60) else "SURF",
                color = Color(0xFFA7F3D0),
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold
            )
        }
        Spacer(modifier = Modifier.height(12.dp))
        Text(
            text = breathPhase,
            color = Color.White,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center
        )
        Text(
            text = "Urges are temporary sensations — not commands. Peak & pass.",
            color = Color(0xFF94A3B8),
            fontSize = 11.sp,
            textAlign = TextAlign.Center
        )
        Spacer(modifier = Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(
                onClick = { timerSec = if (timerSec == 90) 0 else 90 },
                shape = RoundedCornerShape(10.dp)
            ) {
                Text("90s Wave", color = Color(0xFF6EE7B7), fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            }
            OutlinedButton(
                onClick = { timerSec = if (timerSec == 180) 0 else 180 },
                shape = RoundedCornerShape(10.dp)
            ) {
                Text("3m Reset", color = Color(0xFF93C5FD), fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            }
            OutlinedButton(
                onClick = { timerSec = if (timerSec == 600) 0 else 600 },
                shape = RoundedCornerShape(10.dp)
            ) {
                Text("10m Cool", color = Color(0xFFFCD34D), fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }

    // 2. HALT Trigger & Intensity Check
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text(
            text = "1. CHECK YOUR STATE (HALT)",
            color = Color(0xFF60A5FA),
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp)
        ) {
            haltTriggers.forEach { t ->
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

        Spacer(modifier = Modifier.height(2.dp))
        Text(
            text = "Urge intensity: $intensity / 10",
            color = Color(0xFFCBD5E1),
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Medium
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            (1..10).forEach { lvl ->
                val active = intensity == lvl
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .background(
                            if (active) {
                                when {
                                    lvl >= 8 -> Color(0xFFDC2626)
                                    lvl >= 5 -> Color(0xFFD97706)
                                    else -> Color(0xFF059669)
                                }
                            } else Color(0xFF1E293B),
                            RoundedCornerShape(6.dp)
                        )
                        .clickable { intensity = lvl }
                        .padding(vertical = 6.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "$lvl",
                        color = if (active) Color.White else Color(0xFF94A3B8),
                        fontSize = 10.5.sp,
                        fontWeight = if (active) FontWeight.Bold else FontWeight.Normal
                    )
                }
            }
        }
    }

    // 3. Competing Action (Never leave a vacuum)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(
                text = "2. REPLACE WITH AN OFFLINE ACTION",
                color = Color(0xFF34D399),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f)
            )
            IconButton(
                onClick = { selectedActionIdx = (selectedActionIdx + 1) % competingActions.size },
                modifier = Modifier.size(28.dp)
            ) {
                Icon(Icons.Rounded.Refresh, contentDescription = "Next", tint = Color(0xFF93C5FD), modifier = Modifier.size(18.dp))
            }
        }
        Text(
            text = competingActions[selectedActionIdx],
            color = Color(0xFFE2E8F0),
            fontSize = 13.sp,
            fontWeight = FontWeight.Medium
        )
    }

    // Primary Win CTA
    Button(
        onClick = {
            ResetModePrefs.recordEntry(
                context = context,
                type = "win",
                trigger = selectedTrigger,
                intensity = intensity,
                note = competingActions[selectedActionIdx]
            )
            Toast.makeText(context, "+1 Urge Surfed! Well handled.", Toast.LENGTH_SHORT).show()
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

    // Shame-Free Slip Recovery Panel (prevents Abstinence Violation binge spiral)
    if (!showSlipRecovery) {
        OutlinedButton(
            onClick = { showSlipRecovery = true },
            modifier = Modifier
                .fillMaxWidth()
                .height(44.dp),
            shape = RoundedCornerShape(14.dp)
        ) {
            Text("I slipped — reset calmly (no shame)", color = Color(0xFF94A3B8), fontSize = 12.sp)
        }
    } else {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF111827), RoundedCornerShape(14.dp))
                .border(1.dp, Color(0xFF334155), RoundedCornerShape(14.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = "Pause the shame spiral — one slip isn't failure",
                color = Color.White,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "Pick ONE environmental safeguard to strengthen tonight so this loop is harder to repeat:",
                color = Color(0xFF94A3B8),
                fontSize = 11.5.sp
            )
            safeguards.forEach { sg ->
                val active = chosenSafeguard == sg
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            if (active) Color(0x262563EB) else Color(0xFF0F172A),
                            RoundedCornerShape(9.dp)
                        )
                        .border(
                            1.dp,
                            if (active) Color(0xFF60A5FA) else Color(0xFF1E293B),
                            RoundedCornerShape(9.dp)
                        )
                        .clickable { chosenSafeguard = sg }
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = sg,
                        color = if (active) Color(0xFFBFDBFE) else Color(0xFFCBD5E1),
                        fontSize = 12.sp,
                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                        modifier = Modifier.weight(1f)
                    )
                    if (active) {
                        Icon(Icons.Rounded.CheckCircle, contentDescription = null, tint = Color(0xFF60A5FA), modifier = Modifier.size(16.dp))
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { showSlipRecovery = false },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Text("Cancel", color = Color(0xFF94A3B8), fontSize = 12.sp)
                }
                Button(
                    onClick = {
                        ResetModePrefs.recordEntry(
                            context = context,
                            type = "slip",
                            trigger = selectedTrigger,
                            intensity = intensity,
                            note = chosenSafeguard
                        )
                        showSlipRecovery = false
                        onRecorded()
                        Toast.makeText(context, "Logged privately. Keep moving forward.", Toast.LENGTH_SHORT).show()
                        if (chosenSafeguard.contains("Night Shield")) {
                            onOpenShield()
                        }
                    },
                    modifier = Modifier.weight(1f),
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB))
                ) {
                    Text("Save & Reset", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

// ============================================================================
// TAB 2 — 30-DAY RECALIBRATION EXPERIMENT & HALT PATTERNS
// ============================================================================
@Composable
private fun ProgressTab(stats: ResetStats, onCleared: () -> Unit) {
    var confirmClear by remember { mutableStateOf(false) }

    // 30-Day Experiment Banner (Dr. Anna Lembke framing)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E3A5F), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Text(
            text = "30-DAY RECALIBRATION EXPERIMENT",
            color = Color(0xFF60A5FA),
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold
        )
        Text(
            text = "Day ${stats.experimentDay} of 30 — Resetting reward balance",
            color = Color.White,
            fontSize = 14.sp,
            fontWeight = FontWeight.Bold
        )
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(6.dp)
                .background(Color(0xFF1E293B), RoundedCornerShape(999.dp))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(fraction = (stats.experimentDay / 30f).coerceIn(0.03f, 1f))
                    .height(6.dp)
                    .background(Color(0xFF10B981), RoundedCornerShape(999.dp))
            )
        }
        Text(
            text = "Not punishment — a diagnostic reset. Weeks 1–2 often feel restless; that's normal.",
            color = Color(0xFF94A3B8),
            fontSize = 11.sp
        )
    }

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        StatCard(
            modifier = Modifier.weight(1f),
            label = "URGES SURFED",
            value = "${stats.totalWins}",
            accent = Color(0xFF34D399),
            sub = "${stats.totalSlips} slips logged"
        )
        StatCard(
            modifier = Modifier.weight(1f),
            label = "30-DAY RATE",
            value = "${stats.resiliencePct}%",
            accent = Color(0xFF60A5FA),
            sub = "${stats.cleanDaysLast30}/30 clean days"
        )
    }

    if (stats.triggerBreakdown.isNotEmpty()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
                .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = "TOP HALT TRIGGERS & PATTERN",
                color = Color(0xFFFCD34D),
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold
            )
            stats.triggerBreakdown.forEach { t ->
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(t.label, color = Color(0xFFE2E8F0), fontSize = 12.sp, fontWeight = FontWeight.Medium)
                        Text("${t.count}x (${t.pct}%)", color = Color(0xFF94A3B8), fontSize = 11.sp)
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(5.dp)
                            .background(Color(0xFF1E293B), RoundedCornerShape(999.dp))
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(fraction = (t.pct / 100f).coerceIn(0.05f, 1f))
                                .height(5.dp)
                                .background(Color(0xFFF59E0B), RoundedCornerShape(999.dp))
                        )
                    }
                }
            }
            if (stats.peakHour != null) {
                val hr = stats.peakHour
                val label = when {
                    hr == 0 -> "12 AM"
                    hr < 12 -> "$hr AM"
                    hr == 12 -> "12 PM"
                    else -> "${hr - 12} PM"
                }
                Text(
                    text = "Riskiest hour: around $label" +
                        if (stats.isLateNightPattern) " — enable Auto-Night Shield." else ".",
                    color = Color(0xFFCBD5E1),
                    fontSize = 11.5.sp
                )
            }
        }
    }

    // Recent Check-Ins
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
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF111827), RoundedCornerShape(9.dp))
                        .padding(horizontal = 10.dp, vertical = 7.dp)
                ) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(
                            text = "${if (entry.type == "win") "✓ Surfed" else "• Reset"} — ${entry.trigger} (${entry.intensity}/10)",
                            color = if (entry.type == "win") Color(0xFF6EE7B7) else Color(0xFF93C5FD),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(entry.dayKey, color = Color(0xFF64748B), fontSize = 10.5.sp)
                    }
                    if (entry.note.isNotBlank()) {
                        Text(
                            text = (if (entry.type == "win") "Action: " else "Safeguard: ") + entry.note,
                            color = Color(0xFF94A3B8),
                            fontSize = 10.5.sp
                        )
                    }
                }
            }
        }
    }

    OutlinedButton(
        onClick = {
            if (!confirmClear) {
                confirmClear = true
            } else {
                confirmClear = false
                onCleared()
            }
        },
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp)
    ) {
        Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = Color(0xFFFDA4AF), modifier = Modifier.size(16.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text(
            text = if (confirmClear) "Tap again to permanently clear local data" else "Clear All Local Reset Data",
            color = Color(0xFFFDA4AF),
            fontSize = 12.sp
        )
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

// ============================================================================
// TAB 3 — AUTOMATED STIMULUS CONTROL & SHIELD
// ============================================================================
@Composable
private fun ShieldToolsTab() {
    val context = LocalContext.current
    var schedule by remember { mutableStateOf(ResetModePrefs.getNightShieldSchedule(context)) }
    val initChk = remember { ResetModePrefs.getChecklist(context) }
    var chkCharger by remember { mutableStateOf(initChk.first) }
    var chkDns by remember { mutableStateOf(initChk.second) }
    var chkTriggers by remember { mutableStateOf(initChk.third) }

    fun copyDns(value: String, label: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText(label, value))
        Toast.makeText(context, "Copied: $value", Toast.LENGTH_SHORT).show()
    }

    fun updateSchedule(next: NightShieldSchedule) {
        schedule = next
        ResetModePrefs.saveNightShieldSchedule(context, next)
        if (next.enabled) {
            NightShieldAlarmReceiver.scheduleNext(context)
            Toast.makeText(
                context,
                String.format("Auto-Night Shield set: %02d:%02d → %02d:%02d", next.startHour, next.startMinute, next.endHour, next.endMinute),
                Toast.LENGTH_SHORT
            ).show()
        } else {
            NightShieldAlarmReceiver.cancel(context)
            Toast.makeText(context, "Auto-Night Shield paused", Toast.LENGTH_SHORT).show()
        }
    }

    // Quick Manual Lock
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
            text = "Locks non-allowed apps & turns on Auto Do Not Disturb immediately.",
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

    // Scheduled Auto-Night Shield (Phase 3)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, if (schedule.enabled) Color(0xFF059669) else Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Scheduled Auto-Night Shield", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Text(
                    text = if (schedule.enabled) {
                        String.format("Active nightly • %02d:%02d → %02d:%02d", schedule.startHour, schedule.startMinute, schedule.endHour, schedule.endMinute)
                    } else "Off — arms automatically every night when enabled",
                    color = if (schedule.enabled) Color(0xFF6EE7B7) else Color(0xFF94A3B8),
                    fontSize = 11.5.sp
                )
            }
            Switch(
                checked = schedule.enabled,
                onCheckedChange = { updateSchedule(schedule.copy(enabled = it)) },
                colors = SwitchDefaults.colors(checkedTrackColor = Color(0xFF059669))
            )
        }

        Text("Bedtime Start", color = Color(0xFF94A3B8), fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            listOf(22 to 30, 23 to 0, 23 to 30, 0 to 0).forEach { (h, m) ->
                val active = schedule.startHour == h && schedule.startMinute == m
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .background(if (active) Color(0xFF2563EB) else Color(0xFF111827), RoundedCornerShape(8.dp))
                        .border(1.dp, if (active) Color(0xFF60A5FA) else Color(0xFF334155), RoundedCornerShape(8.dp))
                        .clickable { updateSchedule(schedule.copy(startHour = h, startMinute = m)) }
                        .padding(vertical = 7.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(String.format("%02d:%02d", h, m), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
        }

        Text("Wake Unlock", color = Color(0xFF94A3B8), fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            listOf(5 to 30, 6 to 0, 6 to 30, 7 to 0).forEach { (h, m) ->
                val active = schedule.endHour == h && schedule.endMinute == m
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .background(if (active) Color(0xFF059669) else Color(0xFF111827), RoundedCornerShape(8.dp))
                        .border(1.dp, if (active) Color(0xFF34D399) else Color(0xFF334155), RoundedCornerShape(8.dp))
                        .clickable { updateSchedule(schedule.copy(endHour = h, endMinute = m)) }
                        .padding(vertical = 7.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(String.format("%02d:%02d", h, m), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }

    // Bedroom & Environment Checklist
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.VerifiedUser, contentDescription = null, tint = Color(0xFF34D399), modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("Environment Checklist", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
        ChecklistRow("Phone charges outside bedroom at night", chkCharger) {
            chkCharger = !chkCharger
            ResetModePrefs.saveChecklist(context, chkCharger, chkDns, chkTriggers)
        }
        ChecklistRow("Private DNS adult filter turned ON", chkDns) {
            chkDns = !chkDns
            ResetModePrefs.saveChecklist(context, chkCharger, chkDns, chkTriggers)
        }
        ChecklistRow("Social media trigger accounts muted", chkTriggers) {
            chkTriggers = !chkTriggers
            ResetModePrefs.saveChecklist(context, chkCharger, chkDns, chkTriggers)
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
            text = "Zero battery drain, blocks adult sites at the Android OS level. Copy one hostname into Settings → Private DNS.",
            color = Color(0xFF94A3B8),
            fontSize = 12.sp
        )
        DnsOptionRow("Cloudflare Family (Fastest)", "family.cloudflare-dns.com") {
            copyDns("family.cloudflare-dns.com", "Cloudflare Family DNS")
        }
        DnsOptionRow("CleanBrowsing Family Filter", "family-filter-dns.cleanbrowsing.org") {
            copyDns("family-filter-dns.cleanbrowsing.org", "CleanBrowsing DNS")
        }
        OutlinedButton(
            onClick = {
                try {
                    context.startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS))
                } catch (_: Exception) {
                    try { context.startActivity(Intent(Settings.ACTION_SETTINGS)) } catch (_: Exception) {}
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
private fun ChecklistRow(label: String, checked: Boolean, onToggle: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(if (checked) Color(0x1A10B981) else Color(0xFF111827), RoundedCornerShape(10.dp))
            .border(1.dp, if (checked) Color(0x6610B981) else Color(0xFF1E293B), RoundedCornerShape(10.dp))
            .clickable { onToggle() }
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(
            imageVector = Icons.Rounded.CheckCircle,
            contentDescription = null,
            tint = if (checked) Color(0xFF34D399) else Color(0xFF475569),
            modifier = Modifier.size(18.dp)
        )
        Spacer(modifier = Modifier.width(10.dp))
        Text(
            text = label,
            color = if (checked) Color(0xFFD1FAE5) else Color(0xFFCBD5E1),
            fontSize = 12.sp
        )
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

// ============================================================================
// TAB 4 — OFFLINE SCIENCE LIBRARY, BPS SELF-CHECK & EXPERT VIDEOS
// ============================================================================
private data class ScienceCard(val title: String, val summary: String)
private data class ExpertVideo(val title: String, val speaker: String, val url: String)

@Composable
private fun LearnScienceTab() {
    val context = LocalContext.current
    var expandedCard by remember { mutableIntStateOf(-1) }
    var lastBps by remember { mutableStateOf(ResetModePrefs.getLastBpsScore(context)) }
    val bpsAnswers = remember { mutableStateListOf(0, 0, 0, 0, 0) }
    var showBps by remember { mutableStateOf(false) }

    val cards = listOf(
        ScienceCard(
            "Why willpower fails (and what works)",
            "Clinical trials show stopping compulsive porn use is rarely achieved by willpower or shame. Environmental stimulus control (blocking cues + phones out of bedroom), CBT, ACT, and Mindfulness-Based Relapse Prevention produce far stronger results."
        ),
        ScienceCard(
            "The 30-day recalibration curve",
            "Stanford addiction psychiatrist Dr. Anna Lembke frames 30 days as a diagnostic reset — not punishment. Weeks 1–2 often feel harder (boredom, irritability, stronger urges) as dopamine balance recalibrates. That is temporary adjustment, not failure."
        ),
        ScienceCard(
            "Urge surfing vs. fighting thoughts",
            "Following Dr. Judson Brewer's research, treat urges like waves tied to HALT (Hungry, Angry, Lonely, Tired). Fighting or obeying them feeds the loop; observing them calmly lets the wave peak and subside."
        ),
        ScienceCard(
            "Normal health vs. loss of control",
            "Major medical centers (WHO ICD-11, Cleveland Clinic) distinguish normal healthy behavior from compulsive loss of control. Frequency alone is not a disorder — and distress caused solely by shame/guilt can worsen the cycle."
        ),
        ScienceCard(
            "When to seek real professional care",
            "Compulsive pornography use frequently overlaps with stress, depression, anxiety, ADHD, or trauma. If urges repeatedly disrupt sleep, study, or relationships, talking to a CBT/ACT therapist, doctor, or SMART Recovery group helps most."
        )
    )

    val videos = listOf(
        ExpertVideo("30 Day Dopamine Reset", "Dr. Anna Lembke (Stanford)", "https://www.youtube.com/watch?v=sVPkd-Z5ao8"),
        ExpertVideo("A Simple Way to Break a Bad Habit", "Dr. Judson Brewer (TED)", "https://www.youtube.com/watch?v=-moW9jvvMr4"),
        ExpertVideo("How To ACTUALLY Break An Addiction", "Dr. Alok Kanojia (Dr. K)", "https://www.youtube.com/watch?v=H877DXOAlXI"),
        ExpertVideo("Reset Dopamine & Overcome Addiction", "Dr. Huberman & Dr. Lembke", "https://www.youtube.com/watch?v=xeqTobW27yk"),
        ExpertVideo("Pornography & Sexual Health Facts", "Dr. Rena Malik, M.D.", "https://www.youtube.com/watch?v=QKMbNHddceA"),
        ExpertVideo("ADHD, Hypersexuality & Impulse Control", "Dr. Russell Barkley", "https://www.youtube.com/watch?v=BOpc48nHeFY"),
        ExpertVideo("The Root of Addictive Behaviors", "Johns Hopkins Medicine", "https://www.youtube.com/watch?v=g_BBTOBbiJc")
    )

    val bpsQuestions = listOf(
        "I used pornography more than I intended.",
        "I felt I could not stop or cut back even when I tried.",
        "I used it to escape stress, loneliness, boredom, or low mood.",
        "It got in the way of sleep, study, work, or relationships.",
        "I felt distressed, stuck, or out of control about my use."
    )

    // Science Cards
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.MenuBook, contentDescription = null, tint = Color(0xFF34D399), modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text("Evidence-Based Guide (Offline)", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
        cards.forEachIndexed { idx, card ->
            val open = expandedCard == idx
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color(0xFF111827), RoundedCornerShape(10.dp))
                    .border(1.dp, if (open) Color(0xFF059669) else Color(0xFF1E293B), RoundedCornerShape(10.dp))
                    .clickable { expandedCard = if (open) -1 else idx }
                    .padding(11.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Text(card.title, color = Color.White, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    Icon(
                        imageVector = if (open) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                        contentDescription = null,
                        tint = Color(0xFF94A3B8),
                        modifier = Modifier.size(18.dp)
                    )
                }
                if (open) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(card.summary, color = Color(0xFFCBD5E1), fontSize = 12.sp, lineHeight = 17.sp)
                }
            }
        }
    }

    // Optional Private 5-item BPS Self-Check
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Private Self-Check (BPS-5)", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Text(
                    text = if (lastBps != null) "Last score: $lastBps / 10 (local only • not a diagnosis)"
                    else "5 quick questions • past 6 months • 100% local",
                    color = Color(0xFF94A3B8),
                    fontSize = 11.sp
                )
            }
            OutlinedButton(
                onClick = { showBps = !showBps },
                shape = RoundedCornerShape(9.dp)
            ) {
                Text(if (showBps) "Hide" else "Take", color = Color(0xFF6EE7B7), fontSize = 11.5.sp)
            }
        }

        if (showBps) {
            bpsQuestions.forEachIndexed { qi, q ->
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("${qi + 1}. $q", color = Color(0xFFE2E8F0), fontSize = 11.5.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("Never (0)" to 0, "Sometimes (1)" to 1, "Often (2)" to 2).forEach { (lbl, v) ->
                            val active = bpsAnswers[qi] == v
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .background(if (active) Color(0xFF059669) else Color(0xFF111827), RoundedCornerShape(7.dp))
                                    .border(1.dp, if (active) Color(0xFF34D399) else Color(0xFF334155), RoundedCornerShape(7.dp))
                                    .clickable { bpsAnswers[qi] = v }
                                    .padding(vertical = 5.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(lbl, color = Color.White, fontSize = 10.sp, fontWeight = if (active) FontWeight.Bold else FontWeight.Normal)
                            }
                        }
                    }
                }
            }
            Button(
                onClick = {
                    val total = bpsAnswers.sum()
                    ResetModePrefs.saveBpsResult(context, total)
                    lastBps = total
                    showBps = false
                    val msg = if (total >= 4) {
                        "Score $total/10: Elevated pattern. Consider CBT/ACT tools or a trusted professional."
                    } else {
                        "Score $total/10: Lower risk. Keep healthy habits & boundaries."
                    }
                    Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB))
            ) {
                Text("Save Local Result", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
        Text(
            text = "For informational self-reflection only — not a medical diagnosis. Scores ≥4/10 indicate probable problematic use worth discussing with a licensed professional.",
            color = Color(0xFF64748B),
            fontSize = 10.sp,
            lineHeight = 14.sp
        )
    }

    // Curated Expert Video Shelf
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF0F172A), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Text("Curated Doctors & Researchers", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        Text("Opens directly in YouTube — no distracting feeds inside Reset Mode.", color = Color(0xFF94A3B8), fontSize = 11.sp)
        videos.forEach { v ->
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color(0xFF111827), RoundedCornerShape(10.dp))
                    .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(10.dp))
                    .clickable {
                        try {
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(v.url)))
                        } catch (_: Exception) {
                            Toast.makeText(context, "Could not open link", Toast.LENGTH_SHORT).show()
                        }
                    }
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(Icons.Rounded.PlayArrow, contentDescription = null, tint = Color(0xFF60A5FA), modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(v.title, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Text(v.speaker, color = Color(0xFF94A3B8), fontSize = 10.5.sp)
                }
                Icon(Icons.AutoMirrored.Rounded.OpenInNew, contentDescription = null, tint = Color(0xFF64748B), modifier = Modifier.size(14.dp))
            }
        }
    }

    // Real Help Note
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0x142563EB), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0x4D3B82F6), RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text("REAL SUPPORT OPTIONS", color = Color(0xFF93C5FD), fontSize = 10.sp, fontWeight = FontWeight.Bold)
        Text(
            text = "If patterns persist or feel heavy, reach out to a licensed CBT/ACT therapist, your doctor, a trusted adult, or free secular peer groups like SMART Recovery.",
            color = Color(0xFFCBD5E1),
            fontSize = 11.5.sp,
            lineHeight = 16.sp
        )
    }
}
