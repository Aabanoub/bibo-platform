"use strict";
/**
 * Salary Distribution System - Utilities & Calculations
 * Implements deterministic occurrence keying, exact Largest Remainder allocation,
 * and flexible multi-frequency payday scheduling.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_PLAN_ALLOCATIONS = exports.STATIC_MY_MONEY_CATEGORY = void 0;
exports.ensureStaticMyMoneyCategory = ensureStaticMyMoneyCategory;
exports.calculateExactAllocations = calculateExactAllocations;
exports.computeOccurrenceKey = computeOccurrenceKey;
exports.generateCycleLabel = generateCycleLabel;
exports.isPaydayDue = isPaydayDue;
exports.formatCurrency = formatCurrency;
// Static mandatory category automatically included in all salary plans
exports.STATIC_MY_MONEY_CATEGORY = {
    id: 'my_money',
    name: 'My Money',
    emoji: '💵',
    percentage: 20,
    is_static: true,
};
// Default category distribution template for fresh setups (sums to exactly 100%)
exports.DEFAULT_PLAN_ALLOCATIONS = [
    exports.STATIC_MY_MONEY_CATEGORY,
    { id: 'giving', name: 'Giving / Charity', emoji: '🤝', percentage: 10 },
    { id: 'food', name: 'Food & Groceries', emoji: '🍔', percentage: 25 },
    { id: 'bills', name: 'Bills & Utilities', emoji: '📄', percentage: 20 },
    { id: 'entertainment', name: 'Entertainment & Outings', emoji: '🎬', percentage: 15 },
    { id: 'other', name: 'Savings & Other', emoji: '📦', percentage: 10 },
];
/**
 * Ensures the static 'My Money' category is always present in any salary plan allocation list.
 */
function ensureStaticMyMoneyCategory(allocations) {
    if (!Array.isArray(allocations) || allocations.length === 0) {
        return [...exports.DEFAULT_PLAN_ALLOCATIONS];
    }
    const hasMyMoney = allocations.some((a) => a.id === 'my_money' || a.name?.toLowerCase().trim() === 'my money');
    if (!hasMyMoney) {
        return [
            exports.STATIC_MY_MONEY_CATEGORY,
            ...allocations.map((a) => ({
                ...a,
                is_static: a.id === 'my_money' ? true : Boolean(a.is_static),
            })),
        ];
    }
    return allocations.map((a) => a.id === 'my_money' || a.name?.toLowerCase().trim() === 'my money'
        ? { ...a, id: 'my_money', name: a.name || 'My Money', is_static: true }
        : a);
}
/**
 * Largest Remainder (Hamilton-Hare) Allocation Algorithm
 * Computes exact monetary amounts such that:
 * 1. Base amounts are proportional to percentages.
 * 2. Leftover fractional currency units are distributed strictly by highest fractional remainder.
 * 3. Sum of all allocated amounts EXACTLY equals the salary.
 */
function calculateExactAllocations(salary, allocations) {
    if (salary <= 0 || allocations.length === 0)
        return [];
    // Determine if working with integer or decimal currency amounts
    // For most currencies, round to nearest whole unit if salary is integer, or 2 decimal places if salary has cents.
    const hasDecimals = salary % 1 !== 0;
    const factor = hasDecimals ? 100 : 1;
    const totalCents = Math.round(salary * factor);
    const baseCalculations = allocations.map((item) => {
        const rawVal = (totalCents * item.percentage) / 100;
        const baseVal = Math.floor(rawVal);
        const remainder = rawVal - baseVal;
        return {
            item,
            baseVal,
            remainder,
        };
    });
    const sumBase = baseCalculations.reduce((acc, c) => acc + c.baseVal, 0);
    let leftovers = totalCents - sumBase;
    // Sort by fractional remainder descending
    const sorted = [...baseCalculations].sort((a, b) => b.remainder - a.remainder);
    for (let i = 0; i < leftovers; i++) {
        const target = sorted[i % sorted.length];
        target.baseVal += 1;
    }
    return baseCalculations.map(({ item, baseVal }) => ({
        id: item.id,
        name: item.name,
        emoji: item.emoji || '💰',
        percentage: item.percentage,
        allocated_amount: baseVal / factor,
        is_checked: false,
        checked_at: null,
    }));
}
/**
 * Computes deterministic occurrence keys to guarantee database-level idempotency
 * and prevent duplicate cycles across income triggers and scheduled paydays.
 */
function computeOccurrenceKey(frequency, scheduleConfig, timezone = 'UTC', referenceDate = new Date()) {
    // Use Intl to get local year, month, day in target timezone
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone || 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
    const parts = formatter.formatToParts(referenceDate);
    const year = parts.find((p) => p.type === 'year')?.value || '2026';
    const month = parts.find((p) => p.type === 'month')?.value || '01';
    const day = parts.find((p) => p.type === 'day')?.value || '01';
    if (frequency === 'monthly') {
        return `monthly:${year}-${month}`;
    }
    if (frequency === 'weekly') {
        // ISO week number calculation (ISO week-year matches Thursday's UTC year)
        const d = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const isoYear = d.getUTCFullYear();
        const yearStart = new Date(Date.UTC(isoYear, 0, 1));
        const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
        return `weekly:${isoYear}-W${String(weekNo).padStart(2, '0')}`;
    }
    if (frequency === 'biweekly') {
        // Key stably by 14-day cycle start date so year-end transitions never split a cycle
        const anchorStr = scheduleConfig.anchor_date?.slice(0, 10);
        const anchorMatch = anchorStr?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const anchor = anchorMatch
            ? new Date(Date.UTC(Number(anchorMatch[1]), Number(anchorMatch[2]) - 1, Number(anchorMatch[3])))
            : new Date(Date.UTC(Number(year), 0, 1));
        const current = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
        const diffDays = Math.floor((current.getTime() - anchor.getTime()) / (1000 * 60 * 60 * 24));
        const cycleIndex = Math.max(0, Math.floor(diffDays / 14));
        const cycleStart = new Date(anchor.getTime() + cycleIndex * 14 * 86400000);
        const cycleStartStr = cycleStart.toISOString().slice(0, 10);
        return `biweekly:${cycleStartStr}`;
    }
    // Custom / on-demand
    return `custom:${year}-${month}-${day}`;
}
/**
 * Generates an intuitive human-readable label for a distribution cycle.
 */
function generateCycleLabel(frequency, occurrenceKey, cycleDate = new Intl.DateTimeFormat('en-CA').format(new Date())) {
    const [year, month, day] = cycleDate.split('-');
    const dateObj = new Date(Number(year), Number(month) - 1, Number(day));
    const monthName = dateObj.toLocaleString('en-US', { month: 'long' });
    if (frequency === 'monthly') {
        return `${monthName} ${year} Salary`;
    }
    if (frequency === 'weekly') {
        return `Weekly Payout (${monthName} ${day})`;
    }
    if (frequency === 'biweekly') {
        return `Bi-weekly Payout (${monthName} ${day})`;
    }
    return `Salary Distribution (${monthName} ${day})`;
}
/**
 * Evaluates whether a scheduled payday is due for a plan in its configured timezone.
 * Handles month-length clamping (e.g. Feb 28/29, April 30, or end-of-month toggle).
 */
function isPaydayDue(plan, now = new Date()) {
    if (!plan.is_active || plan.frequency === 'custom') {
        const key = computeOccurrenceKey('custom', plan.schedule_config, plan.timezone, now);
        return { isDue: false, occurrenceKey: key, expectedDateStr: '' };
    }
    const tz = plan.timezone || 'UTC';
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const year = Number(parts.find((p) => p.type === 'year')?.value);
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const currentDay = Number(parts.find((p) => p.type === 'day')?.value);
    const occurrenceKey = computeOccurrenceKey(plan.frequency, plan.schedule_config, tz, now);
    if (plan.frequency === 'monthly') {
        const lastDayOfMonth = new Date(year, month, 0).getDate();
        const targetDay = plan.schedule_config.is_end_of_month
            ? lastDayOfMonth
            : Math.min(plan.schedule_config.day_of_month || 25, lastDayOfMonth);
        const isDue = currentDay >= targetDay;
        const expectedDateStr = `${year}-${String(month).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
        return { isDue, occurrenceKey, expectedDateStr };
    }
    if (plan.frequency === 'weekly') {
        // Align payday check with ISO Monday-Sunday week (Sun 0 -> ISO day 7)
        const targetWeekday = plan.schedule_config.day_of_week ?? 5; // default Friday (5)
        const targetIsoWeekday = targetWeekday === 0 ? 7 : targetWeekday;
        const localDate = new Date(Date.UTC(year, month - 1, currentDay));
        const rawWeekday = localDate.getUTCDay();
        const currentIsoWeekday = rawWeekday === 0 ? 7 : rawWeekday;
        const isDue = currentIsoWeekday >= targetIsoWeekday;
        const expectedDateStr = `${year}-${String(month).padStart(2, '0')}-${String(currentDay).padStart(2, '0')}`;
        return { isDue, occurrenceKey, expectedDateStr };
    }
    if (plan.frequency === 'biweekly') {
        const anchorStr = plan.schedule_config.anchor_date?.slice(0, 10);
        const anchorMatch = anchorStr?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const anchor = anchorMatch
            ? new Date(Date.UTC(Number(anchorMatch[1]), Number(anchorMatch[2]) - 1, Number(anchorMatch[3])))
            : new Date(Date.UTC(year, 0, 1));
        const current = new Date(Date.UTC(year, month - 1, currentDay));
        const diffDays = Math.floor((current.getTime() - anchor.getTime()) / 86400000);
        if (diffDays < 0) {
            return { isDue: false, occurrenceKey, expectedDateStr: anchor.toISOString().slice(0, 10) };
        }
        const cycleIndex = Math.floor(diffDays / 14);
        const cycleStart = new Date(anchor.getTime() + cycleIndex * 14 * 86400000);
        return {
            isDue: true,
            occurrenceKey,
            expectedDateStr: cycleStart.toISOString().slice(0, 10),
        };
    }
    return { isDue: false, occurrenceKey, expectedDateStr: '' };
}
/**
 * Format currency amount with currency code or symbol
 */
function formatCurrency(amount, currency = 'EGP') {
    const formatted = amount.toLocaleString('en-US', {
        minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
    });
    if (currency === '$' || currency === 'USD')
        return `$${formatted}`;
    if (currency === '€' || currency === 'EUR')
        return `€${formatted}`;
    if (currency === '£' || currency === 'GBP')
        return `£${formatted}`;
    return `${formatted} ${currency}`;
}
