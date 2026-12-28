package com.evolve.lifeos

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object EvolveColors {
    val Canvas = Color(0xFF090D16)
    val Surface = Color(0xFF111827)
    val SurfaceElevated = Color(0xFF172033)
    val Border = Color(0xFF233047)
    val Primary = Color(0xFF2563EB)
    val PrimaryLight = Color(0xFF60A5FA)
    val PrimarySoft = Color(0xFF162544)
    val TextPrimary = Color(0xFFF8FAFC)
    val TextSecondary = Color(0xFF94A3B8)
    val TextMuted = Color(0xFF64748B)
    val Success = Color(0xFF10B981)
    val Warning = Color(0xFFF59E0B)
    val Danger = Color(0xFFEF4444)
}

private val EvolveDarkScheme = darkColorScheme(
    primary = EvolveColors.Primary,
    onPrimary = Color.White,
    primaryContainer = EvolveColors.PrimarySoft,
    onPrimaryContainer = EvolveColors.PrimaryLight,
    secondary = EvolveColors.PrimaryLight,
    onSecondary = EvolveColors.Canvas,
    background = EvolveColors.Canvas,
    onBackground = EvolveColors.TextPrimary,
    surface = EvolveColors.Surface,
    onSurface = EvolveColors.TextPrimary,
    surfaceVariant = EvolveColors.SurfaceElevated,
    onSurfaceVariant = EvolveColors.TextSecondary,
    outline = EvolveColors.Border,
    error = EvolveColors.Danger,
    onError = Color.White
)

private val EvolveTypography = Typography(
    headlineSmall = TextStyle(
        fontSize = 22.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = (-0.3).sp,
        color = EvolveColors.TextPrimary
    ),
    titleMedium = TextStyle(
        fontSize = 16.sp,
        fontWeight = FontWeight.SemiBold,
        color = EvolveColors.TextPrimary
    ),
    bodyMedium = TextStyle(
        fontSize = 14.sp,
        lineHeight = 20.sp,
        color = EvolveColors.TextPrimary
    ),
    bodySmall = TextStyle(
        fontSize = 12.sp,
        lineHeight = 16.sp,
        color = EvolveColors.TextSecondary
    ),
    labelMedium = TextStyle(
        fontSize = 12.sp,
        fontWeight = FontWeight.Medium,
        color = EvolveColors.TextSecondary
    )
)

@Composable
fun EvolveTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = EvolveDarkScheme,
        typography = EvolveTypography,
        content = content
    )
}
