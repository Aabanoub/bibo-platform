'use client';

import React, { useState, useMemo } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  Archive,
  RefreshCw,
  Sliders,
  Wallet,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import { sendTelegramNotification } from '@/lib/notifications';
import {
  SalaryPlan,
  SalaryCycle,
  ChecklistItem,
  formatCurrency,
} from '@/lib/salary-distribution';
import { toLocalDateStr } from '@/lib/date-utils';

interface PaydayChecklistCardProps {
  cycle: SalaryCycle;
  plan?: SalaryPlan | null;
  currency?: string;
  onCycleUpdated: (updated: SalaryCycle) => void;
  onCycleCompleted: () => void;
  onOpenSettings: () => void;
}

/**
 * Interactive payday distribution checklist card for an active salary cycle.
 * Tracks checked envelopes, live distributed/remaining totals, auto-deposits the
 * "My Money" envelope into income transactions on completion, and supports archiving.
 */
export default function PaydayChecklistCard({
  cycle,
  plan,
  currency = 'EGP',
  onCycleUpdated,
  onCycleCompleted,
  onOpenSettings,
}: PaydayChecklistCardProps) {
  const supabase = createClient();

  const [collapsed, setCollapsed] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showOptions, setShowOptions] = useState(false);

  const checklist: ChecklistItem[] = useMemo(
    () => cycle.checklist || [],
    [cycle.checklist]
  );

  // Tally Calculations
  const { completedCount, totalCount, distributedAmount, remainingAmount, isAllDone } =
    useMemo(() => {
      const total = checklist.length;
      const completed = checklist.filter((item) => item.is_checked);
      const count = completed.length;
      const distributed = completed.reduce((sum, item) => sum + (Number(item.allocated_amount) || 0), 0);
      const remaining = Number(cycle.salary_amount) - distributed;
      return {
        completedCount: count,
        totalCount: total,
        distributedAmount: distributed,
        remainingAmount: Math.max(0, remaining),
        isAllDone: total > 0 && count === total,
      };
    }, [checklist, cycle.salary_amount]);

  const percentageDone = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // Locate and extract "My Money" envelope amount
  const myMoneyItem = useMemo(() => {
    return checklist.find(
      (item) =>
        item.id === 'my_money' ||
        item.name?.toLowerCase().trim() === 'my money' ||
        item.name?.toLowerCase().includes('my money')
    );
  }, [checklist]);

  const myMoneyAllocatedAmount = useMemo(() => {
    if (myMoneyItem) {
      return Number(myMoneyItem.allocated_amount) || 0;
    }
    if (plan?.allocations) {
      const planAlloc = plan.allocations.find(
        (a) =>
          a.id === 'my_money' ||
          a.name?.toLowerCase().trim() === 'my money' ||
          a.name?.toLowerCase().includes('my money')
      );
      if (planAlloc) {
        return Math.round((Number(cycle.salary_amount) * (Number(planAlloc.percentage) || 20)) / 100);
      }
    }
    return 0;
  }, [myMoneyItem, plan, cycle.salary_amount]);

  // Toggle item checkmark
  /**
   * Optimistically toggles an envelope item's checked state and persists the
   * updated checklist array to Supabase.
   */
  const handleToggleItem = async (itemId: string) => {
    setUpdatingId(itemId);
    try {
      const updatedChecklist = checklist.map((item) => {
        if (item.id === itemId) {
          const nextChecked = !item.is_checked;
          return {
            ...item,
            is_checked: nextChecked,
            checked_at: nextChecked ? new Date().toISOString() : null,
          };
        }
        return item;
      });

      // Optimistically update parent
      const updatedCycle: SalaryCycle = {
        ...cycle,
        checklist: updatedChecklist,
      };
      onCycleUpdated(updatedCycle);

      // Persist to Supabase
      const { error } = await supabase
        .from('salary_distribution_cycles')
        .update({
          checklist: updatedChecklist,
        })
        .eq('id', cycle.id);

      if (error) {
        console.error('Failed to update checklist item:', error);
      }
    } finally {
      setUpdatingId(null);
    }
  };

  // Complete and Archive Cycle (Adds "My Money" envelope to user balance)
  /**
   * Credits any "My Money" envelope allocation to the user's income ledger
   * (idempotently), sends an in-app notification, and marks the cycle completed.
   */
  const handleFinishAndArchive = async () => {
    setFinishing(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        throw new Error('User session not found. Please log in again.');
      }

      // 1. Credit "My Money" allocation to user balance (transactions)
      if (myMoneyAllocatedAmount > 0) {
        const description = `${cycle.cycle_label || 'Salary Distribution'} - My Money`;
        const txDate = cycle.cycle_date || toLocalDateStr();

        // Idempotency: avoid duplicate transactions if already credited
        const { data: existingTx, error: checkErr } = await supabase
          .from('transactions')
          .select('id')
          .eq('user_id', user.id)
          .eq('category', 'My Money')
          .eq('description', description)
          .maybeSingle();

        if (!existingTx && !checkErr) {
          const { error: txErr } = await supabase.from('transactions').insert({
            user_id: user.id,
            amount: myMoneyAllocatedAmount,
            type: 'income',
            category: 'My Money',
            description,
            date: txDate,
          });

          if (txErr) {
            console.error('Failed to credit My Money balance transaction:', txErr);
          } else {
            // Deliver salary allocation update to Telegram
            sendTelegramNotification({
              userId: user.id,
              title: 'My Money Added to Balance',
              message: `${formatCurrency(myMoneyAllocatedAmount, currency)} from ${cycle.cycle_label} has been added to your balance.`,
              category: 'salary',
              actionUrl: '/finance',
            }).catch(() => {});
          }
        }
      }

      // 2. Mark cycle as completed in Supabase
      const now = new Date().toISOString();
      const { error } = await supabase
        .from('salary_distribution_cycles')
        .update({
          status: 'completed',
          completed_at: now,
        })
        .eq('id', cycle.id);

      if (error) throw error;
      onCycleCompleted();
    } catch (err: any) {
      console.error('Failed to complete distribution cycle:', err);
      setActionError('Could not archive cycle: ' + (err.message || 'Unknown error'));
    } finally {
      setFinishing(false);
    }
  };

  // Archive Incomplete Cycle
  /**
   * Archives the current salary cycle with an `archived_incomplete` status in Supabase.
   */
  const handleArchiveIncomplete = async () => {
    setConfirmArchive(false);
    setActionError(null);
    setArchiving(true);
    try {
      const now = new Date().toISOString();
      const { error } = await supabase
        .from('salary_distribution_cycles')
        .update({
          status: 'archived_incomplete',
          completed_at: now,
        })
        .eq('id', cycle.id);

      if (error) throw error;
      onCycleCompleted();
    } catch (err: any) {
      console.error('Failed to archive incomplete cycle:', err);
      setActionError('Could not archive incomplete cycle. Please try again.');
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="mb-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden animate-in fade-in duration-200">
      {/* Top Banner Header */}
      <div className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-emerald-400">
            {isAllDone ? (
              <CheckCircle2 className="w-5 h-5" strokeWidth={1.75} />
            ) : (
              <Wallet className="w-5 h-5" strokeWidth={1.75} />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">
                {cycle.cycle_label}
              </h3>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                {isAllDone ? 'Ready to Archive' : 'In Progress'}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isAllDone
                ? 'All envelopes have been distributed! Finish and archive this cycle.'
                : `${completedCount} of ${totalCount} envelopes allocated (${percentageDone}%)`}
            </p>
          </div>
        </div>

        {/* Live Financial Counters & Controls */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {/* Distributed Counter */}
          <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-right">
            <span className="block text-[10px] text-slate-400 uppercase font-semibold">
              Distributed
            </span>
            <span className="text-xs sm:text-sm font-bold text-emerald-400">
              {formatCurrency(distributedAmount, currency)}
            </span>
          </div>

          {/* Remaining Counter */}
          <div className="px-3 py-1.5 rounded-xl bg-slate-950/80 border border-slate-800 text-right">
            <span className="block text-[10px] text-slate-400 uppercase font-semibold">
              Remaining
            </span>
            <span
              className={`text-xs sm:text-sm font-bold ${
                remainingAmount === 0 ? 'text-slate-500' : 'text-amber-400'
              }`}
            >
              {formatCurrency(remainingAmount, currency)}
            </span>
          </div>

          {/* Collapse/Expand Toggle */}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition-colors"
            title={collapsed ? 'Expand checklist' : 'Collapse checklist'}
          >
            {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1 bg-[var(--bg-canvas)]">
        <div
          className="h-full bg-emerald-500 transition-all duration-300"
          style={{ width: `${percentageDone}%` }}
        />
      </div>

      {/* Body: Checklist Items */}
      {!collapsed && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {checklist.map((item) => {
              const isChecked = Boolean(item.is_checked);
              const isUpdating = updatingId === item.id;

              return (
                <div
                  key={item.id}
                  onClick={() => handleToggleItem(item.id)}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer select-none group ${
                    isChecked
                      ? 'bg-slate-950/40 border-slate-800/60 opacity-80'
                      : 'bg-slate-900/90 border-slate-800 hover:border-emerald-500/40 hover:bg-slate-850 shadow-sm'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Circular Checkbox */}
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition-all flex-shrink-0 ${
                        isChecked
                          ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/30 scale-105'
                          : 'border-2 border-slate-600 group-hover:border-emerald-400 bg-slate-950/60'
                      }`}
                    >
                      {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      {isUpdating && <RefreshCw className="w-3 h-3 animate-spin text-slate-400" />}
                    </div>

                    {/* Category Name */}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5 text-zinc-400 shrink-0" strokeWidth={1.75} />
                        <span
                          className={`text-xs font-semibold truncate ${
                            isChecked ? 'line-through text-slate-400' : 'text-white'
                          }`}
                        >
                          {item.name}
                        </span>
                        {(item.id === 'my_money' || item.name?.toLowerCase().trim() === 'my money') && (
                          <span
                            className="text-[9px] px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-semibold shrink-0"
                            title="This amount will be added automatically after you get the salary"
                          >
                            Auto-Deposit
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500 font-medium">
                        {item.percentage}% Allocation
                      </span>
                    </div>
                  </div>

                  {/* Allocated Amount */}
                  <div className="text-right flex-shrink-0 ml-2">
                    <span
                      className={`text-xs sm:text-sm font-bold ${
                        isChecked ? 'text-slate-500' : 'text-emerald-400'
                      }`}
                    >
                      {formatCurrency(item.allocated_amount, currency)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Action Error Banner */}
          {actionError && (
            <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {actionError}
            </div>
          )}

          {/* All Done Banner / Action Bar */}
          {isAllDone ? (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in duration-200">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" strokeWidth={1.75} />
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-emerald-300">
                    All {totalCount} Envelopes Successfully Distributed!
                  </h4>
                  <p className="text-[11px] text-emerald-400/80">
                    Total {formatCurrency(Number(cycle.salary_amount), currency)} fully allocated
                    {myMoneyAllocatedAmount > 0 &&
                      ` • ${formatCurrency(myMoneyAllocatedAmount, currency)} (My Money) will be credited to your balance`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={finishing}
                onClick={handleFinishAndArchive}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-1.5 active:scale-95"
              >
                {finishing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Archiving...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>Finish & Archive Checklist</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[11px] text-zinc-500">
              <span className="flex items-center gap-1">
                Checking categories marks distribution complete without generating expenses.
              </span>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="hover:text-slate-300 transition-colors flex items-center gap-1 min-h-[28px] px-2 py-1 rounded-lg hover:bg-slate-800/60"
                >
                  <Sliders className="w-3 h-3" />
                  <span>Edit Plan</span>
                </button>
                {confirmArchive ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={archiving}
                      onClick={handleArchiveIncomplete}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition-colors disabled:opacity-50"
                    >
                      {archiving ? 'Archiving...' : 'Confirm Archive'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmArchive(false)}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={archiving}
                    onClick={() => setConfirmArchive(true)}
                    className="hover:text-amber-400 transition-colors flex items-center gap-1 min-h-[34px] px-2 py-1 rounded-lg hover:bg-amber-500/10"
                  >
                    <Archive className="w-3 h-3" />
                    <span>Archive Incomplete</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
