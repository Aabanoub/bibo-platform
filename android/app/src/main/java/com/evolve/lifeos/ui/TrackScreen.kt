package com.evolve.lifeos.ui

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.TrendingDown
import androidx.compose.material.icons.rounded.TrendingUp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evolve.lifeos.EvolveApiClient
import com.evolve.lifeos.EvolveColors
import com.evolve.lifeos.HabitItem
import com.evolve.lifeos.TransactionItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale

@Composable
fun TrackScreen() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var section by remember { mutableStateOf("habits") } // habits | finance
    var loading by remember { mutableStateOf(true) }
    var habits by remember { mutableStateOf<List<HabitItem>>(emptyList()) }
    var transactions by remember { mutableStateOf<List<TransactionItem>>(emptyList()) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    var showHabitDialog by remember { mutableStateOf(false) }
    var newHabitName by remember { mutableStateOf("") }

    var showTxDialog by remember { mutableStateOf(false) }
    var txType by remember { mutableStateOf("expense") }
    var txAmount by remember { mutableStateOf("") }
    var txCategory by remember { mutableStateOf("Study & Books") }
    var txDescription by remember { mutableStateOf("") }

    suspend fun reload() {
        loading = true
        errorMsg = null
        val (hRes, tRes) = withContext(Dispatchers.IO) {
            EvolveApiClient.fetchHabits(context) to EvolveApiClient.fetchTransactions(context)
        }
        loading = false
        hRes.onSuccess { habits = it }.onFailure { errorMsg = it.message }
        tRes.onSuccess { transactions = it }.onFailure { errorMsg = it.message }
    }

    LaunchedEffect(Unit) { reload() }

    val totalIncome = transactions.filter { it.type == "income" }.sumOf { it.amount }
    val totalExpense = transactions.filter { it.type != "income" }.sumOf { it.amount }
    val net = totalIncome - totalExpense

    Scaffold(
        containerColor = EvolveColors.Canvas,
        floatingActionButton = {
            FloatingActionButton(
                onClick = {
                    if (section == "habits") showHabitDialog = true else showTxDialog = true
                },
                containerColor = EvolveColors.Primary,
                contentColor = Color.White
            ) {
                Icon(Icons.Rounded.Add, contentDescription = "Add")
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
            Text("Habits & Finance", style = MaterialTheme.typography.headlineSmall)
            Spacer(modifier = Modifier.height(10.dp))

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FilterChip(
                    selected = section == "habits",
                    onClick = { section = "habits" },
                    label = { Text("Habits (${habits.count { it.completedToday }}/${habits.size})") }
                )
                FilterChip(
                    selected = section == "finance",
                    onClick = { section = "finance" },
                    label = { Text("Finance (${String.format(Locale.US, "%.0f", net)})") }
                )
            }

            if (!errorMsg.isNullOrBlank()) {
                Text(errorMsg!!, color = Color(0xFFFCA5A5), style = MaterialTheme.typography.bodySmall)
            }

            Spacer(modifier = Modifier.height(10.dp))

            if (loading && habits.isEmpty() && transactions.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = EvolveColors.Primary)
                }
            } else if (section == "habits") {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = PaddingValues(bottom = 84.dp)
                ) {
                    if (habits.isEmpty()) {
                        item {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = EvolveColors.Surface,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    "No habits yet. Tap + to track a daily routine.",
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.padding(16.dp)
                                )
                            }
                        }
                    }
                    items(habits, key = { it.id }) { habit ->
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
                                                EvolveApiClient.toggleHabitToday(context, habit)
                                            }
                                            reload()
                                        }
                                    }
                                ) {
                                    Icon(
                                        imageVector = if (habit.completedToday) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked,
                                        contentDescription = "Check in",
                                        tint = if (habit.completedToday) EvolveColors.Success else EvolveColors.PrimaryLight
                                    )
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(habit.name, fontWeight = FontWeight.Medium)
                                    Text(
                                        text = "${habit.frequency.uppercase(Locale.US)} • ${habit.totalCheckins} total check-ins",
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = PaddingValues(bottom = 84.dp)
                ) {
                    item {
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = EvolveColors.Surface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, EvolveColors.Border, RoundedCornerShape(16.dp))
                        ) {
                            Row(
                                modifier = Modifier.padding(16.dp),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column {
                                    Text("Income", style = MaterialTheme.typography.bodySmall)
                                    Text(
                                        String.format(Locale.US, "+%.0f", totalIncome),
                                        color = EvolveColors.Success,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                                Column {
                                    Text("Expenses", style = MaterialTheme.typography.bodySmall)
                                    Text(
                                        String.format(Locale.US, "-%.0f", totalExpense),
                                        color = EvolveColors.Danger,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                                Column {
                                    Text("Net", style = MaterialTheme.typography.bodySmall)
                                    Text(
                                        String.format(Locale.US, "%.0f", net),
                                        color = EvolveColors.PrimaryLight,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }

                    items(transactions, key = { it.id }) { tx ->
                        val isIncome = tx.type == "income"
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
                                Icon(
                                    imageVector = if (isIncome) Icons.Rounded.TrendingUp else Icons.Rounded.TrendingDown,
                                    contentDescription = null,
                                    tint = if (isIncome) EvolveColors.Success else EvolveColors.Danger
                                )
                                Spacer(modifier = Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(tx.description?.ifBlank { tx.category } ?: tx.category ?: "Entry", fontWeight = FontWeight.Medium)
                                    Text("${tx.category ?: "General"} • ${tx.date}", style = MaterialTheme.typography.bodySmall)
                                }
                                Text(
                                    text = String.format(Locale.US, "%s%.0f", if (isIncome) "+" else "-", tx.amount),
                                    color = if (isIncome) EvolveColors.Success else EvolveColors.Danger,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 15.sp
                                )
                                IconButton(
                                    onClick = {
                                        scope.launch {
                                            withContext(Dispatchers.IO) { EvolveApiClient.deleteTransaction(context, tx.id) }
                                            reload()
                                        }
                                    }
                                ) {
                                    Icon(Icons.Rounded.Delete, contentDescription = "Delete", tint = EvolveColors.TextMuted)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showHabitDialog) {
        AlertDialog(
            onDismissRequest = { showHabitDialog = false },
            containerColor = EvolveColors.Surface,
            title = { Text("New Daily Habit") },
            text = {
                OutlinedTextField(
                    value = newHabitName,
                    onValueChange = { newHabitName = it },
                    label = { Text("Habit name (e.g. 20m Active Recall)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (newHabitName.isBlank()) return@Button
                        showHabitDialog = false
                        scope.launch {
                            withContext(Dispatchers.IO) { EvolveApiClient.createHabit(context, newHabitName) }
                            newHabitName = ""
                            reload()
                        }
                    }
                ) { Text("Create") }
            },
            dismissButton = {
                TextButton(onClick = { showHabitDialog = false }) { Text("Cancel") }
            }
        )
    }

    if (showTxDialog) {
        AlertDialog(
            onDismissRequest = { showTxDialog = false },
            containerColor = EvolveColors.Surface,
            title = { Text("Log Transaction") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = txType == "expense",
                            onClick = { txType = "expense" },
                            label = { Text("Expense") }
                        )
                        FilterChip(
                            selected = txType == "income",
                            onClick = { txType = "income" },
                            label = { Text("Income") }
                        )
                    }
                    OutlinedTextField(
                        value = txAmount,
                        onValueChange = { txAmount = it },
                        label = { Text("Amount") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = txCategory,
                        onValueChange = { txCategory = it },
                        label = { Text("Category") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = txDescription,
                        onValueChange = { txDescription = it },
                        label = { Text("Description") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val parsed = txAmount.toDoubleOrNull() ?: return@Button
                        if (parsed <= 0.0) return@Button
                        showTxDialog = false
                        scope.launch {
                            withContext(Dispatchers.IO) {
                                EvolveApiClient.createTransaction(
                                    context,
                                    txType,
                                    parsed,
                                    txCategory,
                                    txDescription,
                                    EvolveApiClient.todayIsoDate()
                                )
                            }
                            txAmount = ""
                            txDescription = ""
                            reload()
                        }
                    }
                ) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = { showTxDialog = false }) { Text("Cancel") }
            }
        )
    }
}
