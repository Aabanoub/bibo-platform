import type { FeatureKey } from '@/lib/platform-controls';

export type FeatureCategory = 'all' | 'core' | 'ai' | 'telegram' | 'studios';

export interface AppFeatureCard {
  id: string;
  category: Exclude<FeatureCategory, 'all'>;
  title: string;
  tagline: string;
  description: string;
  highlights: string[];
  href: string;
  ctaLabel: string;
  accent: 'blue' | 'purple' | 'emerald' | 'amber' | 'cyan' | 'rose';
  featureKey?: FeatureKey;
  ownerOnly?: boolean;
}

export const FEATURE_CATEGORIES: ReadonlyArray<{ id: FeatureCategory; label: string }> = [
  { id: 'all', label: 'All features' },
  { id: 'core', label: 'Daily core' },
  { id: 'ai', label: 'AI tools' },
  { id: 'telegram', label: 'Telegram bot' },
  { id: 'studios', label: 'Studios' },
];

export const APP_FEATURES: ReadonlyArray<AppFeatureCard> = [
  {
    id: 'tasks-folders',
    category: 'core',
    title: 'Study Mode (AI Subject Folders)',
    tagline: 'Organize subjects, exam countdowns, and AI daily study plans',
    description:
      'Dedicated study workspace with AI Subject Folders, exam countdowns, post-exam auto-cleanup, Focus Lockdown, and smart lesson sequencing.',
    highlights: [
      'AI Subject Folders with exam countdowns and remaining study time',
      'Focus Lockdown with Noise Guard, Auto DND, and Laptop Presence Guard',
      'AI Daily Planner, syllabus import, and active recall warm-up',
    ],
    href: '/tasks',
    ctaLabel: 'Open Study Mode',
    accent: 'blue',
  },
  {
    id: 'simple-tasks',
    category: 'core',
    title: 'Tasks',
    tagline: 'Fast, distraction-free personal to-do list',
    description:
      'A clean everyday checklist for quick to-dos, errands, and reminders connected to your same workspace database—no study folders or lockdown clutter.',
    highlights: [
      'Instant Quick-Add bar with priority and due date',
      'Filter between General, Today, All, and Completed tasks',
      'Live cloud sync with your account and Study Mode',
    ],
    href: '/my-tasks',
    ctaLabel: 'Open Tasks',
    accent: 'emerald',
  },
  {
    id: 'exam-countdowns',
    category: 'core',
    title: 'Exam Countdowns & Survival Mode',
    tagline: 'Live timers, Exam Survival focus, and next-exam handoff',
    description:
      'Track upcoming exams on your Dashboard. Within 5 days, Exam Survival Mode highlights top lessons while finished exams clear cleanly and motivate you into the next exam.',
    highlights: [
      'Auto-activates Exam Survival Mode at <= 5 days before an exam',
      'Clears expired exam folders/tasks cleanly and hands off to your next exam',
      'Exam Timetable Scanner turns exam schedule photos into countdowns & tasks',
    ],
    href: '/',
    ctaLabel: 'View Dashboard',
    accent: 'amber',
  },
  {
    id: 'curriculum-recall',
    category: 'ai',
    title: 'Curriculum Library & Active Recall',
    tagline: 'Upload subject files so Active Recall quizzes your real syllabus',
    description:
      'Attach PDFs, textbook or whiteboard photos, `.txt` files, or pasted notes inside any subject folder so Active Recall Warmup and post-session quizzes test your exact curriculum.',
    highlights: [
      'Supports PDFs, camera book-page snaps, gallery photos, and pasted text',
      'Grounds recall questions in your uploaded files with chapter source labels',
      'Filter quizzes to a single file or let AI pull across the whole subject',
    ],
    href: '/tasks',
    ctaLabel: 'Manage Curriculum',
    accent: 'emerald',
    featureKey: 'curriculum_builder',
  },
  {
    id: 'ai-planner-course',
    category: 'ai',
    title: 'AI Daily Planner & Course Builder',
    tagline: 'Turn syllabi or learning goals into balanced daily schedules',
    description:
      'Build multi-module learning plans, scan syllabus photos, adapt blocks to daily energy/hours check-ins, rebalance unfinished work, and study inside Deep Study Lockdown.',
    highlights: [
      'Deep Study Lockdown freezes distracting navigation during study blocks',
      'Breaks stay free to browse across the app anytime',
      'Exports clean daily PDF schedules and calibrates durations automatically',
    ],
    href: '/tasks',
    ctaLabel: 'Open Planner',
    accent: 'cyan',
    featureKey: 'curriculum_builder',
  },
  {
    id: 'ai-chat',
    category: 'ai',
    title: 'Context-Aware AI Assistant',
    tagline: 'Saved chat threads with + camera, photo, and PDF attachments',
    description:
      'Chat in isolated saved threads connected to your tasks, habits, notes, and budget—or tap the `+` attachment menu to snap a photo, pick an image, or upload a PDF.',
    highlights: [
      'Unified `+` menu for Camera, Photo Library, and PDF documents',
      'Creates tasks, logs expenses, and searches notes directly from chat',
      'Isolated chat threads with quick Ctrl/Cmd+K switcher',
    ],
    href: '/chat',
    ctaLabel: 'Open AI Chat',
    accent: 'blue',
    featureKey: 'ai_chat',
  },
  {
    id: 'finance-cfo',
    category: 'core',
    title: 'Finance & Cashflow Forecast',
    tagline: 'Track income, expenses, receipts, and payday splits',
    description:
      'Log transactions quickly, scan receipt photos with AI Vision, distribute paychecks across envelopes, and monitor safe daily spend and reward budgets.',
    highlights: [
      'Receipt scanner extracts merchant, amount, date, and category',
      'Payday checklist allocates paychecks across savings & expenses',
      'Reward budget ties focus hours and habits to discretionary spending',
    ],
    href: '/finance',
    ctaLabel: 'Open Finance',
    accent: 'emerald',
  },
  {
    id: 'habits-streaks',
    category: 'core',
    title: 'Habits & Consistency Matrix',
    tagline: 'Daily check-ins and 7-day completion grids',
    description:
      'Track daily or weekly habits with streak counters, a responsive 7-day history grid, and essential-only filtering during Exam Survival Weeks.',
    highlights: [
      'Pauses non-essential habits automatically during urgent exam weeks',
      'Completion toggles sync between web and Telegram',
    ],
    href: '/habits',
    ctaLabel: 'Track Habits',
    accent: 'purple',
  },
  {
    id: 'notes-voice',
    category: 'ai',
    title: 'Notes & Bilingual Voice Capture',
    tagline: 'Arabic and English mixed voice transcription & OCR',
    description:
      'Write markdown notes, scan book pages or whiteboards via camera, or record mixed Arabic and English voice notes converted into structured notes and tasks.',
    highlights: [
      'Preserves mixed Arabic and English phrasing cleanly',
      'Extracts action items directly from spoken notes',
      'Semantic RAG indexing makes every note searchable inside AI Chat',
    ],
    href: '/notes',
    ctaLabel: 'Open Notes',
    accent: 'purple',
    featureKey: 'voice_notes',
  },
  {
    id: 'telegram-chief',
    category: 'telegram',
    title: 'Telegram Bot & Custom Briefings',
    tagline: '@bibo_platform1522_bot synced to your account',
    description:
      'Send Arabic/English voice notes, upload exam tables or receipts, check off habits/tasks, and receive custom scheduled briefings & reminders directly in Telegram.',
    highlights: [
      'Quick account linking inside Settings with timezone support',
      'Custom briefing scheduler lets you pick exact delivery times and sections',
      'All workspace alerts, task reminders, and countdown pings route to Telegram',
    ],
    href: '/settings',
    ctaLabel: 'Link Telegram',
    accent: 'cyan',
    featureKey: 'telegram_bot',
  },
  {
    id: 'weekly-review',
    category: 'ai',
    title: 'Weekly Review & 365-Day Heatmaps',
    tagline: 'Spend vs. focus correlation and executive PDF reports',
    description:
      'Inspect your 30-day spending vs. study focus correlation alongside a 365-day Life Wall activity log and downloadable executive PDF summary.',
    highlights: [
      'Highlights patterns between spending days and deep study output',
      'Exports an executive weekly PDF report',
    ],
    href: '/review',
    ctaLabel: 'Open Weekly Review',
    accent: 'purple',
    featureKey: 'weekly_review',
  },
  {
    id: 'new-year-vault',
    category: 'ai',
    title: 'New Year 2027 Vault',
    tagline: 'Draft annual goals or import a Year Plan PDF for Jan 1',
    description:
      'Build your 2027 roadmap with AI or upload a Year Plan PDF. Pre-new-year plans stay safely vaulted until midnight Jan 1 and kick off via Telegram.',
    highlights: [
      'Imports external ChatGPT/Gemini/Notion Year Plan PDFs into folders & habits',
      'Releases queued plans automatically at 00:00 Jan 1 and notifies Telegram',
    ],
    href: '/new-year',
    ctaLabel: 'Plan 2027',
    accent: 'amber',
    featureKey: 'new_year_vault',
  },
  {
    id: 'focus-studio',
    category: 'studios',
    title: 'Focus Timer, Noise Guard & Rain Audio',
    tagline: 'Deep work sprints with gradual room-silence monitoring',
    description:
      'Run 15, 25, or 50-minute focus sessions (or custom intervals) with ambient rain audio and live green-to-red Noise Guard monitoring.',
    highlights: [
      'Noise Guard shifts smoothly green -> red, pauses & alarms when noisy, and resumes when quiet',
      'Counts completed minutes toward daily focus stats and reward budgets',
    ],
    href: '/focus',
    ctaLabel: 'Open Focus Mode',
    accent: 'amber',
    featureKey: 'focus_mode',
  },
  {
    id: 'enhance-studio',
    category: 'studios',
    title: 'Photo Enhancer Studio',
    tagline: 'Client-side Web Worker upscaling up to 4x',
    description:
      'Sharpen and upscale blurry notes, diagrams, or personal photos locally in your browser without sending images to external paid services.',
    highlights: [
      'Runs locally in a background Web Worker for instant privacy',
      'Supports 2x and 4x clarity presets with before/after comparison',
    ],
    href: '/enhance',
    ctaLabel: 'Open Enhancer',
    accent: 'rose',
    featureKey: 'enhance_studio',
  },
  {
    id: 'qr-studio',
    category: 'studios',
    title: 'QR Code Studio',
    tagline: 'Styled QR codes for links, Wi-Fi, contacts & notes',
    description:
      'Generate custom-styled QR codes for URLs, Wi-Fi credentials, vCard contacts, or quick text and save or export them cleanly.',
    highlights: [
      'Presets for URL, Wi-Fi login, vCard, Email, and plain text',
      'Download crisp PNG/SVG or archive straight into Notes',
    ],
    href: '/qr',
    ctaLabel: 'Open QR Studio',
    accent: 'cyan',
    featureKey: 'qr_studio',
  },
  {
    id: 'speed-diagnostics',
    category: 'studios',
    title: 'Wi-Fi Speed & Latency Test',
    tagline: 'Real-time download, upload, and ping diagnostics',
    description:
      'Benchmark your study connection directly inside Evolve with live download throughput, upload speed, ping, and bufferbloat readings.',
    highlights: [
      'Verifies connection stability before timed exams or uploads',
      'Tracks download, upload, and latency in one zero-clutter view',
    ],
    href: '/speed',
    ctaLabel: 'Run Speed Test',
    accent: 'emerald',
    featureKey: 'speed_test',
  },
  {
    id: 'workspace-settings',
    category: 'core',
    title: 'Custom Navigation & Appearance',
    tagline: 'Personalized mobile bar, themes, and walkthrough controls',
    description:
      'Customize the 4 quick slots in your mobile bottom navigation bar, switch accent themes anytime, and replay this walkthrough on demand.',
    highlights: [
      'Responsive 375px mobile navigation with customizable bottom slots',
      'Theme switching plus automatic seasonal UI accents',
    ],
    href: '/settings',
    ctaLabel: 'Open Settings',
    accent: 'blue',
  },
  {
    id: 'android-apk-widgets',
    category: 'core',
    ownerOnly: true,
    title: 'Android APK, Widgets & App Alerts',
    tagline: 'Downloadable Android app sharing your live database with home widgets',
    description:
      'Install the Evolve Android APK on your phone, add 5 modern dark Home Screen widgets (Exam Countdown, Tasks, Habits, Finance, and Quick Bar), lock distracting apps during Focus Mode, receive native background alerts, and update right inside the app.',
    highlights: [
      '5 Home Screen widgets: Exam Countdown, Today’s Tasks, Daily Habits, Finance Snapshot & Quick Bar',
      'Focus App Shield: locks all apps except the ones you allow during Focus Mode & Task Study Lockdown',
      '1-tap task completion, habit check-in, and grouped alerts with Mark Done actions',
    ],
    href: '/settings#android-companion',
    ctaLabel: 'Open Android Setup',
    accent: 'emerald',
  },
];
