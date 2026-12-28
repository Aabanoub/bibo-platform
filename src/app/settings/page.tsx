'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase';
import { extractUserAvatarUrl } from '@/lib/avatar-utils';
import ResetDataModal from '@/components/ResetDataModal';
import TelegramChiefCard from '@/components/TelegramChiefCard';
import AndroidAppCard from '@/components/AndroidAppCard';
import { useTheme, THEMES, ThemeId } from '@/context/ThemeContext';
import {
  Settings,
  User,
  Shield,
  Trash2,
  Check,
  AlertTriangle,
  Lock,
  Palette,
  RotateCcw,
  ChevronDown,
  LogOut,
  Smartphone,
  Home,
  Sparkles,
  CheckCircle2,
  Bell,
  BellRing,
  Loader2,
  Share2,
  RefreshCw,
  Clock,
  Wallet,
  Activity,
  CheckSquare,
} from 'lucide-react';
import { useNavigation, AVAILABLE_NAV_OPTIONS, NAV_OPTIONS_MAP } from '@/context/NavigationContext';
import {
  fetchNotificationPreferences,
  updateNotificationPreferences,
} from '@/lib/notifications';
import type { NotificationPreference } from '@/types';

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

/**
 * SettingsPage
 *
 * Collapsible account and application preferences dashboard covering profile
 * details, gender/theme visual style, Tasks workspace layout (`ai_folders` vs
 * `classic`), mobile bottom navigation bar slot customization, push/in-app
 * notification preferences and device diagnostics, and full account data reset.
 */
export default function SettingsPage() {
  const supabase = createClient();
  const { gender, setGender, theme, setTheme, isGirly, activeThemeConfig } = useTheme();
  const { slots, updateSlot, resetSlots } = useNavigation();

  // -------------------------------------------------------------------------
  // Section Accordion & Tasks Layout Preferences
  // -------------------------------------------------------------------------

  // Accordion open/close state for settings sections (all collapsed by default)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    profile: false,
    theme: false,
    tasksView: false,
    nav: false,
    notifications: false,
    danger: false,
  });

  // Tasks Workspace layout preference ('ai_folders' vs 'classic')
  const [tasksViewMode, setTasksViewMode] = useState<'ai_folders' | 'classic'>('ai_folders');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('tasks_view_mode') as 'ai_folders' | 'classic' | null;
      if (saved) setTasksViewMode(saved);
    }
  }, []);

  /**
   * Switches the Tasks page layout between `'ai_folders'` and `'classic'`,
   * stores the choice in `localStorage`, broadcasts a custom window event for
   * live sync, and persists it to Supabase user metadata when signed in.
   *
   * @param mode - Selected Tasks workspace layout mode.
   */
  const handleSetTasksViewMode = async (mode: 'ai_folders' | 'classic') => {
    setTasksViewMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('tasks_view_mode', mode);
      window.dispatchEvent(new CustomEvent('tasks_view_mode_changed', { detail: mode }));
    }
    if (user?.id) {
      try {
        await supabase.auth.updateUser({
          data: { tasks_view_mode: mode },
        });
      } catch (err) {
        console.warn('Failed to save tasks_view_mode to user profile:', err);
      }
    }
  };

  /**
   * Toggles the expanded/collapsed state of a collapsible settings card.
   *
   * @param section - Key identifying the accordion section (`profile`, `theme`, etc.).
   */
  const toggleSection = (section: string) => {
    setOpenSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  /**
   * Signs the current user out of Supabase Auth and redirects to `/login`.
   */
  const handleSignOut = async () => {
    await supabase.auth.signOut();
    window.location.href = '/login';
  };

  // -------------------------------------------------------------------------
  // Profile & Notification Diagnostics State
  // -------------------------------------------------------------------------

  const [user, setUser] = useState<{
    id: string;
    email: string;
    name: string;
    avatar?: string;
    createdAt: string;
  } | null>(null);
  const [avatarError, setAvatarError] = useState(false);

  const [fullName, setFullName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  // Telegram Alert Preferences State
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreference | null>(null);
  const [savingPref, setSavingPref] = useState(false);
  const [prefError, setPrefError] = useState<string | null>(null);
  const [testingTgAlert, setTestingTgAlert] = useState(false);
  const [tgAlertStatus, setTgAlertStatus] = useState<string | null>(null);

  useEffect(() => {
    async function loadUser() {
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();

      if (authUser) {
        const name =
          authUser.user_metadata?.full_name ||
          authUser.user_metadata?.name ||
          authUser.email?.split('@')[0] ||
          'User';

        setUser({
          id: authUser.id,
          email: authUser.email || '',
          name,
          avatar: extractUserAvatarUrl(authUser),
          createdAt: authUser.created_at
            ? new Date(authUser.created_at).toLocaleDateString()
            : 'Unknown',
        });
        setFullName(name);

        try {
          const prefs = await fetchNotificationPreferences(authUser.id);
          setNotifPrefs(prefs);
        } catch (prefLoadErr) {
          console.warn('Could not load notification preferences:', prefLoadErr);
          setPrefError('Could not load Telegram notification preferences.');
        }
      }
    }

    loadUser();
  }, [supabase]);

  // -------------------------------------------------------------------------
  // Telegram Alert & Profile Update Handlers
  // -------------------------------------------------------------------------

  const handleTogglePref = async (key: keyof NotificationPreference) => {
    if (!user?.id || !notifPrefs || savingPref) return;
    const currentVal = Boolean(notifPrefs[key]);
    const updatedVal = !currentVal;
    setPrefError(null);
    setNotifPrefs((prev) => (prev ? { ...prev, [key]: updatedVal } : null));

    setSavingPref(true);
    try {
      await updateNotificationPreferences(user.id, { [key]: updatedVal });
    } catch (err) {
      console.error('Failed to update preference:', err);
      setNotifPrefs((prev) => (prev ? { ...prev, [key]: currentVal } : null));
      setPrefError('Could not save your notification preference. Please try again.');
    } finally {
      setSavingPref(false);
    }
  };

  /** Sends a test alert through `/api/notifications/test` to verify Telegram delivery. */
  const handleSendTelegramTestAlert = async () => {
    setTestingTgAlert(true);
    setTgAlertStatus(null);
    try {
      const res = await fetch('/api/notifications/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setTgAlertStatus('Test notification delivered to your Telegram!');
      } else {
        setTgAlertStatus(data?.error || 'Could not send Telegram test alert.');
      }
    } catch {
      setTgAlertStatus('Network error sending Telegram test alert.');
    } finally {
      setTestingTgAlert(false);
    }
  };

  /**
   * Saves the user's updated display name to both Supabase Auth user metadata
   * and the `profiles` table, showing a brief confirmation checkmark.
   *
   * @param e - Form submission event.
   */
  const handleUpdateName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !fullName.trim() || savingName) return;

    setSavingName(true);
    setNameError(null);
    setNameSaved(false);
    try {
      // 1. Update user metadata
      const { error: authErr } = await supabase.auth.updateUser({
        data: { full_name: fullName.trim() },
      });
      if (authErr) throw authErr;

      // 2. Update profiles table
      const { error: profileErr } = await supabase.from('profiles').upsert(
        {
          id: user.id,
          full_name: fullName.trim(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
      if (profileErr) throw profileErr;

      setUser((prev) => (prev ? { ...prev, name: fullName.trim() } : prev));
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 2000);
    } catch (err) {
      console.error('Failed to update name:', err);
      setNameSaved(false);
      setNameError('Could not save your display name right now. Please try again.');
    } finally {
      setSavingName(false);
    }
  };

  return (
    <div className="text-zinc-100 w-full max-w-6xl mx-auto pb-4">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-zinc-800 pb-4 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-gradient-to-br from-slate-700 to-zinc-800 text-white shadow-md">
            <Settings size={18} />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">Settings & Account</h1>
            <p className="text-[11px] sm:text-xs text-zinc-400">Manage account credentials, preferences & data</p>
          </div>
        </div>
      </header>

      {/* Main Content (2-column independent Bento stacks on laptop/desktop) */}
      <div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <div className="space-y-4">
          {/* Account Profile Card (Collapsible) */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
            <button
              type="button"
              onClick={() => toggleSection('profile')}
              className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-md transition-all ${
                    isGirly
                      ? 'bg-pink-500/20 text-pink-400 border border-pink-500/30'
                      : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  }`}
                >
                  {user?.avatar && !avatarError ? (
                    <img
                      src={user.avatar}
                      alt={user.name || 'Profile avatar'}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarError(true)}
                      className="h-10 w-10 object-cover"
                    />
                  ) : (
                    <User size={20} />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-white">Profile Information</h2>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        openSections.profile
                          ? isGirly
                            ? 'bg-pink-500/20 text-pink-300'
                            : 'bg-blue-500/20 text-blue-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {openSections.profile ? 'Open' : 'Manage'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    {user
                      ? `${fullName || user.name || 'Account'} • ${user.email || 'Active'}`
                      : 'Loading profile...'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ${
                    openSections.profile ? 'rotate-180 text-white' : ''
                  }`}
                >
                  <ChevronDown size={16} />
                </div>
              </div>
            </button>

            {openSections.profile && (
              <div className="px-5 sm:px-6 pb-6 pt-2 space-y-4 border-t border-zinc-800/80 animate-fade-in">
                <form onSubmit={handleUpdateName} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="text-xs text-zinc-400 block mb-1">Display Name:</label>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs text-zinc-100 outline-none focus:border-blue-500"
                      />
                    </div>

                    <div>
                      <label className="text-xs text-zinc-400 block mb-1">Account Email:</label>
                      <input
                        type="email"
                        disabled
                        value={user?.email || ''}
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-400 cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {nameError && (
                    <p role="alert" className="text-xs font-medium text-rose-400">
                      {nameError}
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-3 border-t border-zinc-800/60">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 px-3.5 py-2 text-xs font-semibold text-red-400 transition active:scale-95"
                    >
                      <LogOut size={14} />
                      <span>Log Out</span>
                    </button>

                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-zinc-500 hidden sm:inline">
                        Member since: {user?.createdAt || 'Active'}
                      </span>
                      <button
                        type="submit"
                        disabled={savingName || !fullName.trim()}
                        className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition disabled:opacity-50"
                      >
                        {nameSaved ? <Check size={14} className="text-emerald-300" /> : null}
                        <span>{nameSaved ? 'Saved!' : savingName ? 'Saving...' : 'Update Name'}</span>
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            )}
          </div>

          {/* Theme & Visual Style Card (Collapsible) */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
            <button
              type="button"
              onClick={() => toggleSection('theme')}
              className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl shadow-md transition-all ${
                    isGirly
                      ? 'bg-pink-500/20 text-pink-400 border border-pink-500/30'
                      : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  }`}
                >
                  <Palette size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm font-semibold text-white">Platform Theme & Visual Style</h2>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${activeThemeConfig.badgeBg} ${activeThemeConfig.badgeText} ${activeThemeConfig.borderColor}`}
                    >
                      {activeThemeConfig.name}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    {gender === 'female' ? 'Female' : 'Male'} • {activeThemeConfig.name}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ${
                    openSections.theme ? 'rotate-180 text-white' : ''
                  }`}
                >
                  <ChevronDown size={16} />
                </div>
              </div>
            </button>

            {openSections.theme && (
              <div className="px-5 sm:px-6 pb-6 pt-3 space-y-4 border-t border-zinc-800/80 animate-fade-in">
                {/* Category Selection: Male / Female */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Category
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setGender('male')}
                      className={`flex items-center justify-center gap-2 rounded-xl py-2.5 px-4 text-xs font-semibold border transition-all duration-200 ${
                        gender === 'male' || gender === 'default'
                          ? 'border-blue-500/80 bg-blue-500/15 text-blue-200 shadow-sm ring-1 ring-blue-500/30'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      <span>Slate</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setGender('female')}
                      className={`flex items-center justify-center gap-2 rounded-lg py-2.5 px-4 text-xs font-medium border transition-colors ${
                        gender === 'female'
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:border-[var(--border-strong)] hover:text-zinc-200'
                      }`}
                    >
                      <span>Rose &amp; Violet</span>
                    </button>
                  </div>
                </div>

                {/* Theme Selection: Only Name & Color preview */}
                <div className="space-y-2 pt-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Theme
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(gender === 'female'
                      ? (['violet-dream', 'rose-aura', 'ios-glass'] as ThemeId[])
                      : (['ios-glass', 'midnight-pulse', 'forest-gravity'] as ThemeId[])
                    ).map((tId) => {
                      const cfg = THEMES[tId];
                      const isSelected = theme === tId;

                      return (
                        <button
                          key={tId}
                          type="button"
                          onClick={() => setTheme(tId)}
                          className={`group relative flex items-center justify-between rounded-xl border p-3.5 text-left transition-all duration-200 ${
                            isSelected
                              ? 'border-blue-500/80 bg-blue-500/15 shadow-sm ring-1 ring-blue-500/30 text-white'
                              : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700 hover:bg-zinc-900/50 text-zinc-300'
                          }`}
                          style={{
                            borderColor: isSelected ? cfg.colors.primaryAccent : undefined,
                            backgroundColor: isSelected ? `${cfg.colors.secondaryBg}66` : undefined,
                          }}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Color Preview Swatch */}
                            <div className="flex items-center -space-x-1.5 shrink-0">
                              <span
                                className="w-4 h-4 rounded-full border border-black/40 shadow-sm"
                                style={{ backgroundColor: cfg.colors.primaryAccent }}
                              />
                              <span
                                className="w-4 h-4 rounded-full border border-black/40 shadow-sm"
                                style={{ backgroundColor: cfg.colors.secondaryAccent }}
                              />
                            </div>

                            {/* ONLY Theme Name */}
                            <span className="text-xs font-semibold tracking-tight truncate">
                              {cfg.name}
                            </span>
                          </div>

                          {/* Selected Checkmark */}
                          {isSelected ? (
                            <div
                              className="flex h-5 w-5 items-center justify-center rounded-full text-white shadow-sm shrink-0 ml-2"
                              style={{ backgroundColor: cfg.colors.primaryAccent }}
                            >
                              <Check size={11} strokeWidth={3} />
                            </div>
                          ) : (
                            <div className="h-5 w-5 rounded-full border border-zinc-700/60 shrink-0 ml-2 group-hover:border-zinc-500 transition-colors" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Tasks Workspace & View Mode Card (Collapsible) */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
            <button
              type="button"
              onClick={() => toggleSection('tasksView')}
              className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl shadow-md transition-all ${
                    isGirly
                      ? 'bg-pink-500/20 text-pink-400 border border-pink-500/30'
                      : 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                  }`}
                >
                  <CheckSquare size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm font-semibold text-white">Tasks Workspace Layout</h2>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border bg-blue-500/15 text-blue-300 border-blue-500/30">
                      {tasksViewMode === 'classic' ? 'Classic List' : 'AI Subject Folders'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    {tasksViewMode === 'classic'
                      ? 'Classic flat task manager with quick-add bar & filter pills'
                      : 'AI-guided subject folders, exam countdowns & lesson sequencing'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ${
                    openSections.tasksView ? 'rotate-180 text-white' : ''
                  }`}
                >
                  <ChevronDown size={16} />
                </div>
              </div>
            </button>

            {openSections.tasksView && (
              <div className="px-5 sm:px-6 pb-6 pt-2 space-y-4 border-t border-zinc-800/80 animate-fade-in">
                <p className="text-xs text-zinc-400">
                  Select your preferred workspace layout for managing tasks and study lessons. You can switch between them anytime:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Option 1: AI Subject Folders */}
                  <div
                    onClick={() => handleSetTasksViewMode('ai_folders')}
                    className={`p-4 rounded-xl border cursor-pointer transition-all ${
                      tasksViewMode === 'ai_folders'
                        ? 'bg-blue-600/15 border-blue-500 text-white shadow-md shadow-blue-500/10'
                        : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-purple-400" />
                        <span className="text-sm font-bold text-white">AI Subject Folders (New)</span>
                      </div>
                      {tasksViewMode === 'ai_folders' ? (
                        <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-white flex items-center justify-center">
                          <Check size={12} strokeWidth={2.5} />
                        </span>
                      ) : (
                        <span className="w-5 h-5 rounded-full border border-zinc-700" />
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Folder-first study workspace with exam countdowns, subject grouping (Arabic, Math, etc.), pedagogical lesson ordering, and full AI Daily Planner integration.
                    </p>
                  </div>

                  {/* Option 2: Classic Flat Tasks */}
                  <div
                    onClick={() => handleSetTasksViewMode('classic')}
                    className={`p-4 rounded-xl border cursor-pointer transition-all ${
                      tasksViewMode === 'classic'
                        ? 'bg-blue-600/15 border-blue-500 text-white shadow-md shadow-blue-500/10'
                        : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <CheckSquare className="w-4 h-4 text-cyan-400" />
                        <span className="text-sm font-bold text-white">Classic Task List (Original)</span>
                      </div>
                      {tasksViewMode === 'classic' ? (
                        <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-white flex items-center justify-center">
                          <Check size={12} strokeWidth={2.5} />
                        </span>
                      ) : (
                        <span className="w-5 h-5 rounded-full border border-zinc-700" />
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Classic minimalist layout with instant Quick-Add input bar, filter pills, segmented tabs (All, Today, Upcoming, Completed), and Smart Algorithm sorting.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          </div>

          <div className="space-y-4">
          {/* Mobile Bottom Navigation Bar Customization (Collapsible) */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
            {/* Clickable Header / Icon Row */}
            <button
              type="button"
              onClick={() => toggleSection('nav')}
              className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl shadow-md transition-all ${
                    isGirly
                      ? 'bg-pink-500/20 text-pink-400 border border-pink-500/30'
                      : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                  }`}
                >
                  <Smartphone size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-white">Mobile Bottom Navigation Bar</h2>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        openSections.nav
                          ? isGirly
                            ? 'bg-pink-500/20 text-pink-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {openSections.nav ? 'Open' : 'Configure'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    {NAV_OPTIONS_MAP[slots[0]]?.label || 'Slot 1'} · {NAV_OPTIONS_MAP[slots[1]]?.label || 'Slot 2'} · Home · {NAV_OPTIONS_MAP[slots[2]]?.label || 'Slot 3'} · {NAV_OPTIONS_MAP[slots[3]]?.label || 'Slot 4'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ${
                    openSections.nav ? 'rotate-180 text-white' : ''
                  }`}
                >
                  <ChevronDown size={16} />
                </div>
              </div>
            </button>

            {/* Collapsible Content */}
            {openSections.nav && (
              <div className="px-5 sm:px-6 pb-6 pt-2 space-y-5 border-t border-zinc-800/80 animate-fade-in">
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={resetSlots}
                    className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition py-1 px-2.5 rounded-lg border border-zinc-800 bg-zinc-800/40"
                  >
                    <RotateCcw size={13} />
                    <span>Reset to Defaults</span>
                  </button>
                </div>

                {/* Interactive Preview of Bottom Bar Layout */}
                <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-3 text-center">
                    Live Bottom Bar Preview
                  </div>
                  <div className="grid grid-cols-5 gap-2 items-end max-w-md mx-auto">
                    {/* Slot 1 */}
                    <div className="flex flex-col items-center gap-1 p-2 rounded-xl border border-slate-800 bg-slate-900 text-center">
                      {(() => {
                        const OptIcon = NAV_OPTIONS_MAP[slots[0]]?.icon;
                        return OptIcon ? <OptIcon size={18} className="text-blue-400" /> : null;
                      })()}
                      <span className="text-[10px] font-medium text-slate-300 truncate max-w-full">
                        {NAV_OPTIONS_MAP[slots[0]]?.label}
                      </span>
                      <span className="text-[8px] text-slate-500 uppercase">Slot 1</span>
                    </div>

                    {/* Slot 2 */}
                    <div className="flex flex-col items-center gap-1 p-2 rounded-xl border border-slate-800 bg-slate-900 text-center">
                      {(() => {
                        const OptIcon = NAV_OPTIONS_MAP[slots[1]]?.icon;
                        return OptIcon ? <OptIcon size={18} className="text-blue-400" /> : null;
                      })()}
                      <span className="text-[10px] font-medium text-slate-300 truncate max-w-full">
                        {NAV_OPTIONS_MAP[slots[1]]?.label}
                      </span>
                      <span className="text-[8px] text-slate-500 uppercase">Slot 2</span>
                    </div>

                    {/* Center Home - Permanently Locked */}
                    <div className="flex flex-col items-center gap-1 p-2 -mt-3 rounded-2xl border-2 border-emerald-500/40 bg-gradient-to-tr from-emerald-600/30 to-blue-600/20 text-center shadow-lg shadow-emerald-500/10">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-slate-950 font-bold shadow-md">
                        <Home size={18} />
                      </div>
                      <span className="text-[10px] font-bold text-emerald-400">Home</span>
                      <span className="text-[8px] font-semibold text-emerald-300/70 uppercase">LOCKED</span>
                    </div>

                    {/* Slot 3 */}
                    <div className="flex flex-col items-center gap-1 p-2 rounded-xl border border-slate-800 bg-slate-900 text-center">
                      {(() => {
                        const OptIcon = NAV_OPTIONS_MAP[slots[2]]?.icon;
                        return OptIcon ? <OptIcon size={18} className="text-blue-400" /> : null;
                      })()}
                      <span className="text-[10px] font-medium text-slate-300 truncate max-w-full">
                        {NAV_OPTIONS_MAP[slots[2]]?.label}
                      </span>
                      <span className="text-[8px] text-slate-500 uppercase">Slot 3</span>
                    </div>

                    {/* Slot 4 */}
                    <div className="flex flex-col items-center gap-1 p-2 rounded-xl border border-slate-800 bg-slate-900 text-center">
                      {(() => {
                        const OptIcon = NAV_OPTIONS_MAP[slots[3]]?.icon;
                        return OptIcon ? <OptIcon size={18} className="text-blue-400" /> : null;
                      })()}
                      <span className="text-[10px] font-medium text-slate-300 truncate max-w-full">
                        {NAV_OPTIONS_MAP[slots[3]]?.label}
                      </span>
                      <span className="text-[8px] text-slate-500 uppercase">Slot 4</span>
                    </div>
                  </div>
                </div>

                {/* Slot Selectors */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  {/* Slot 1 Selection */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-300">
                        Slot 1 (Far Left):
                      </label>
                      <span className="text-[10px] text-zinc-500">Left Position 1</span>
                    </div>
                    <select
                      value={slots[0]}
                      onChange={(e) => updateSlot(0, e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                    >
                      {AVAILABLE_NAV_OPTIONS.map((opt) => (
                        <option key={`slot0-${opt.id}`} value={opt.id}>
                          {opt.label} ({opt.description})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Slot 2 Selection */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-300">
                        Slot 2 (Near Left):
                      </label>
                      <span className="text-[10px] text-zinc-500">Left Position 2</span>
                    </div>
                    <select
                      value={slots[1]}
                      onChange={(e) => updateSlot(1, e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                    >
                      {AVAILABLE_NAV_OPTIONS.map((opt) => (
                        <option key={`slot1-${opt.id}`} value={opt.id}>
                          {opt.label} ({opt.description})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Slot 3 Selection */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-300">
                        Slot 3 (Near Right):
                      </label>
                      <span className="text-[10px] text-zinc-500">Right Position 1</span>
                    </div>
                    <select
                      value={slots[2]}
                      onChange={(e) => updateSlot(2, e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                    >
                      {AVAILABLE_NAV_OPTIONS.map((opt) => (
                        <option key={`slot2-${opt.id}`} value={opt.id}>
                          {opt.label} ({opt.description})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Slot 4 Selection */}
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-300">
                        Slot 4 (Far Right):
                      </label>
                      <span className="text-[10px] text-zinc-500">Right Position 2</span>
                    </div>
                    <select
                      value={slots[3]}
                      onChange={(e) => updateSlot(3, e.target.value)}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                    >
                      {AVAILABLE_NAV_OPTIONS.map((opt) => (
                        <option key={`slot3-${opt.id}`} value={opt.id}>
                          {opt.label} ({opt.description})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Telegram Alerts & Categories (Collapsible) */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
            <button
              type="button"
              onClick={() => toggleSection('notifications')}
              className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl shadow-md transition-all ${
                    isGirly
                      ? 'bg-pink-500/20 text-pink-400 border border-pink-500/30'
                      : 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30'
                  }`}
                >
                  <BellRing size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm font-semibold text-white">Telegram Alert Categories</h2>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300">
                      Telegram Only
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    All reminders, habits, countdowns &amp; finance updates deliver to Telegram
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ${
                    openSections.notifications ? 'rotate-180 text-white' : ''
                  }`}
                >
                  <ChevronDown size={16} />
                </div>
              </div>
            </button>

            {openSections.notifications && (
              <div className="px-5 sm:px-6 pb-6 pt-2 space-y-5 border-t border-zinc-800/80 animate-fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-xs text-zinc-400">
                    Choose which alerts Evolve sends to your Telegram bot chat (configured below).
                  </p>
                  <button
                    type="button"
                    onClick={handleSendTelegramTestAlert}
                    disabled={testingTgAlert}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold px-3.5 py-1.5 transition disabled:opacity-50 self-start sm:self-auto"
                  >
                    {testingTgAlert ? <Loader2 size={12} className="animate-spin" /> : <Bell size={12} />}
                    <span>{testingTgAlert ? 'Sending...' : 'Test Telegram Alert'}</span>
                  </button>
                </div>

                {tgAlertStatus && (
                  <p className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-cyan-300">
                    {tgAlertStatus}
                  </p>
                )}

                <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950 p-4 space-y-3">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 block">
                    Telegram Reminder Categories:
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                    {[
                      { key: 'task_reminders' as const, label: 'Task Deadlines & Reminders', icon: CheckSquare, desc: 'Upcoming & scheduled task reminders' },
                      { key: 'countdown_reminders' as const, label: 'Countdown Milestones', icon: Clock, desc: '1-day, 1-hour & exact event alerts' },
                      { key: 'finance_alerts' as const, label: 'Finance Updates', icon: Wallet, desc: 'Recorded transactions & budget alerts' },
                      { key: 'salary_reminders' as const, label: 'Payday Reminders', icon: Wallet, desc: 'Monthly salary planning prompts' },
                      { key: 'habit_reminders' as const, label: 'Habit Streaks', icon: Activity, desc: 'Daily check-ins & streak celebrations' },
                      { key: 'ai_notifications' as const, label: 'Daily Briefings', icon: Sparkles, desc: 'Morning plans & daily summaries' },
                    ].map((item) => {
                      const Icon = item.icon;
                      const isEnabled = notifPrefs ? Boolean(notifPrefs[item.key]) : true;

                      return (
                        <div
                          key={item.key}
                          onClick={() => handleTogglePref(item.key)}
                          className={`flex items-start justify-between gap-3 p-3 rounded-xl border transition cursor-pointer ${
                            isEnabled
                              ? 'border-zinc-700 bg-zinc-900/60 text-zinc-100'
                              : 'border-zinc-800/60 bg-zinc-950 text-zinc-500 opacity-60'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <Icon size={16} className={`mt-0.5 shrink-0 ${isEnabled ? 'text-cyan-400' : 'text-zinc-600'}`} />
                            <div className="min-w-0">
                              <div className="font-semibold text-xs truncate">{item.label}</div>
                              <div className="text-[10px] text-zinc-500 leading-tight mt-0.5">{item.desc}</div>
                            </div>
                          </div>
                          <span
                            className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ${
                              isEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-500'
                            }`}
                          >
                            {isEnabled ? 'ON' : 'OFF'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Telegram Chief of Staff (Collapsible) */}
          <TelegramChiefCard />

          {/* Android APK, Widgets & Notifications (Collapsible) */}
          <AndroidAppCard />

          {/* Reset Data (Collapsible) */}
          <div className="rounded-2xl border border-red-500/30 bg-red-950/10 overflow-hidden transition-all duration-200">
            <button
              type="button"
              onClick={() => toggleSection('danger')}
              className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-red-900/10 select-none"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-red-500/20 text-red-400 border border-red-500/30 shadow-md">
                  <AlertTriangle size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-red-400">Reset Data</h2>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        openSections.danger
                          ? 'bg-red-500/20 text-red-300'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {openSections.danger ? 'Open' : 'Reset'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    Permanently wipe account financial, task, note & habit records
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ${
                    openSections.danger ? 'rotate-180 text-white' : ''
                  }`}
                >
                  <ChevronDown size={16} />
                </div>
              </div>
            </button>

            {openSections.danger && (
              <div className="px-5 sm:px-6 pb-6 pt-2 space-y-4 border-t border-red-500/20 animate-fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Reset All Platform Data</h3>
                    <p className="mt-1 text-xs text-zinc-400 max-w-xl">
                      Permanently wipe all your financial transactions, salary distribution plans and cycles,
                      tasks, notes, habits, countdowns, notifications, and AI conversations back to a fresh
                      starting state. Requires your account password to confirm.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setResetModalOpen(true)}
                    className="flex items-center justify-center gap-2 rounded-xl bg-red-600/90 hover:bg-red-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-red-600/20 transition shrink-0"
                  >
                    <Lock size={14} />
                    <span>Reset All Data...</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>
        </div>
      </div>

      {/* Password Verification Modal */}
      <ResetDataModal
        isOpen={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
      />
    </div>
  );
}
