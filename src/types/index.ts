// ============================================================================
// AbanoubApp — TypeScript type definitions (mirrors supabase/schema.sql)
// ============================================================================

// ---------------------------------------------------------------------------
// Enum union types
// ---------------------------------------------------------------------------

export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type TaskDifficulty = "easy" | "medium" | "hard";
export type FolderAffinity = "love" | "neutral" | "heavy";
export type FolderType = "exam" | "regular";
export type DailyMood = "great" | "normal" | "low";
export type TaskStatus = "todo" | "in_progress" | "done";
export type ScheduleSessionType = "task" | "break" | "review";
export type TransactionType = "income" | "expense";
export type HabitFrequency = "daily" | "weekly";
export type ChatRole = "user" | "assistant";

// ---------------------------------------------------------------------------
// Table row interfaces
// ---------------------------------------------------------------------------

export interface Profile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  gender?: 'female' | 'male' | 'default';
  is_locked?: boolean;
  focus_duration?: number;
  short_break_duration?: number;
  long_break_duration?: number;
  nav_slots?: string[];
  daily_start_time?: string;
  daily_end_time?: string;
  high_focus_start?: string;
  high_focus_end?: string;
  preferred_break_duration?: number;
  max_daily_study_minutes?: number;
  daily_mood?: DailyMood | null;
  daily_mood_date?: string | null;
  daily_hours_available?: number | null;
  telegram_chat_id?: string | null;
  telegram_timezone?: string | null;
  active_study_timer?: ActiveStudyTimerState | null;
  created_at: string;
  updated_at: string;
}

export interface ActiveStudyTimerState {
  session_id: string;
  session_type: ScheduleSessionType;
  title: string;
  duration_minutes: number;
  total_seconds: number;
  seconds_left: number;
  is_running: boolean;
  started_at: string; // ISO timestamp
  /** Authoritative Postgres target end timestamp while running (null while paused) */
  ends_at?: string | null;
  updated_at: string; // ISO timestamp
  /** Total banked seconds already spent paused across all devices */
  paused_seconds?: number;
  /** ISO timestamp when the current pause began (null while running) */
  paused_at?: string | null;
}

export interface Note {
  id: string;
  user_id: string;
  title: string;
  content: string | null;
  tags: string[];
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface TaskFolder {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  due_date: string | null;
  color: string;
  icon: string;
  folder_type?: FolderType | null;
  affinity?: FolderAffinity | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface CurriculumMaterial {
  id: string;
  user_id: string;
  folder_id: string;
  title: string;
  file_name: string;
  file_type: 'pdf' | 'image' | 'text';
  mime_type: string;
  file_size: number;
  storage_path?: string | null;
  extracted_text: string;
  topics: string[];
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  folder_id?: string | null;
  title: string;
  description: string | null;
  priority: TaskPriority;
  difficulty?: TaskDifficulty;
  estimated_duration?: number; // in minutes (e.g. 15, 30, 45, 60, 90)
  status: TaskStatus;
  due_date: string | null;
  reminder_at?: string | null;
  reminder_sent?: boolean;
  sort_order?: number | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyScheduleItem {
  id: string;
  user_id: string;
  task_id?: string | null;
  date: string; // YYYY-MM-DD
  start_time: string; // HH:mm
  end_time: string; // HH:mm
  duration_minutes: number;
  session_type: ScheduleSessionType;
  title: string;
  difficulty?: TaskDifficulty;
  is_completed: boolean;
  is_locked: boolean;
  actual_duration_minutes: number;
  sort_order: number;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
  // Hydrated references
  task?: Task | null;
  folder?: TaskFolder | null;
}

export interface DayWorkloadOverview {
  date: string;
  totalTasks: number;
  completedTasks: number;
  remainingTasks: number;
  totalPlannedMinutes: number;
  availableMinutes: number;
  workloadStatus: 'light' | 'balanced' | 'heavy' | 'overloaded';
  progressPercent: number;
  deferredTasks: {
    task: Task;
    reason: string;
  }[];
}

export interface WeeklyForecastDay {
  date: string;
  dayName: string;
  isToday: boolean;
  totalTasks: number;
  estimatedHours: number;
  exams: string[];
  deadlines: string[];
  items?: { title: string; difficulty?: string; duration_minutes: number }[];
  workloadStatus: 'light' | 'balanced' | 'heavy' | 'overloaded';
  isOverloaded: boolean;
  suggestedAction?: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  amount: number;
  type: TransactionType;
  category: string | null;
  description: string | null;
  receipt_url?: string | null;
  date: string;
  created_at: string;
}

export interface Habit {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  frequency: HabitFrequency;
  icon: string | null;
  color: string | null;
  created_at: string;
}

export interface HabitLog {
  id: string;
  habit_id: string;
  user_id: string;
  completed_at: string;
  notes: string | null;
}

export interface ActionExecutionResult {
  type: string;
  success: boolean;
  message: string;
  data?: any;
}

export interface ChatSession {
  id: string;
  user_id: string;
  title: string;
  persona: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  user_id: string;
  session_id?: string | null;
  role: ChatRole;
  content: string;
  persona?: string | null;
  action?: ActionExecutionResult | null;
  created_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string | null;
  type: string | null;
  is_read: boolean;
  action_url: string | null;
  event_id?: string | null;
  created_at: string;
}

export interface TelegramScheduleSections {
  tasks: boolean;
  habits: boolean;
  schedule: boolean;
  finance: boolean;
  exams: boolean;
  ai_tip: boolean;
}

export interface TelegramSchedule {
  id: string;
  user_id: string;
  label: string;
  send_time: string;
  timezone: string;
  days_mode: 'daily' | 'weekdays' | 'weekends' | 'once';
  target_date?: string | null;
  include_sections: TelegramScheduleSections;
  message_mode: 'auto' | 'custom';
  custom_message?: string | null;
  is_active: boolean;
  last_sent_date?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface NotificationPreference {
  id?: string;
  user_id: string;
  task_reminders: boolean;
  countdown_reminders: boolean;
  finance_alerts: boolean;
  salary_reminders: boolean;
  habit_reminders: boolean;
  ai_notifications: boolean;
  timezone: string;
  created_at?: string;
  updated_at?: string;
}

export interface ScheduledNotification {
  id?: string;
  user_id: string;
  idempotency_key: string;
  title: string;
  message: string;
  category: 'task' | 'countdown' | 'salary' | 'habit' | 'finance' | 'ai' | 'reminder';
  action_url?: string;
  scheduled_for: string;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';
  retry_count: number;
  last_error?: string | null;
  sent_at?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PushSubscription {
  id: string;
  user_id: string;
  subscription: Record<string, unknown>;
  created_at: string;
}

export interface DailySummary {
  id: string;
  user_id: string;
  date?: string;
  summary_date?: string;
  summary?: string | null;
  content?: string | null;
  tasks_completed?: number;
  transactions_count?: number;
  habits_completed?: number;
  created_at: string;
}

export type ReminderIntervalId = 'at_time' | '15m' | '1h' | '3h' | '1d' | '3d' | '1w';

export interface CountdownEvent {
  id: string;
  user_id?: string;
  title: string;
  description?: string | null;
  target_date: string; // ISO date-time string
  category: 'goal' | 'event' | 'travel' | 'birthday' | 'deadline' | 'exam' | 'launch' | 'other';
  emoji: string;
  color: 'blue' | 'purple' | 'pink' | 'emerald' | 'amber' | 'rose' | 'cyan';
  is_pinned?: boolean;
  reminder_intervals: ReminderIntervalId[];
  triggered_reminders?: string[]; // IDs of reminders that have already fired
  created_at: string;
  updated_at?: string;
}
