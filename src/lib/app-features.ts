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
    title: 'Tasks & Subject Folders',
    tagline: 'Organize courses, exams, and daily priorities',
    description:
      'Group lessons into subject folders with exam countdowns, quick-add input, urgent task spotlighting, and sequential lesson ordering.',
    highlights: [
      'Switches into Exam Survival Mode when an exam is 5 days or fewer away',
      'Energy & hours check-in adapts daily pacing automatically',
      'Expandable folder cards keep lessons accessible without clutter',
    ],
    href: '/tasks',
    ctaLabel: 'Open Tasks',
    accent: 'blue',
  },
  {
    id: 'ai-planner-course',
    category: 'ai',
    title: 'Course Builder & Syllabus Scanner',
    tagline: 'Turn a goal or syllabus photo into scheduled lessons',
    description:
      'Describe a topic you want to learn—or upload a syllabus or exam table photo—to generate sequential lessons with durations across your calendar.',
    highlights: [
      'Builds structured step-by-step curriculums',
      'Exports your daily study plan as a clean PDF',
      '7-day forecast visualizes upcoming workload',
    ],
    href: '/tasks',
    ctaLabel: 'Build a plan',
    accent: 'cyan',
  },
  {
    id: 'finance-cfo',
    category: 'core',
    title: 'Finance & Cashflow Forecast',
    tagline: 'Track income, expenses, receipts, and reward budgets',
    description:
      'Log transactions quickly, extract totals from receipt photos, allocate paychecks across categories, and monitor daily burn rate.',
    highlights: [
      'Receipt scanner extracts merchant, amount, date, and category',
      'Payday checklist splits each paycheck across envelopes',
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
      'Track daily or weekly habits with streak counters and a responsive 7-day history grid.',
    highlights: [
      'Supports pausing non-essential habits during exam weeks',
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
    tagline: 'Arabic and English mixed voice transcription',
    description:
      'Write markdown notes, scan documents via camera, or record mixed Arabic and English voice notes converted into notes and tasks.',
    highlights: [
      'Preserves mixed Arabic and English phrasing accurately',
      'Extracts action items directly from spoken notes',
      'Searchable inside AI Chat with semantic note context',
    ],
    href: '/notes',
    ctaLabel: 'Open Notes',
    accent: 'purple',
  },
  {
    id: 'ai-chat',
    category: 'ai',
    title: 'Context-Aware AI Assistant',
    tagline: 'Saved chat threads connected to your workspace',
    description:
      'Work with an assistant that sees your tasks, habits, notes, and budget—able to log items, summarize weeks, and organize priorities.',
    highlights: [
      'Multiple focused modes for planning, study coaching, and strategy',
      'Separate saved chat threads with Ctrl/Cmd+K quick access',
    ],
    href: '/chat',
    ctaLabel: 'Open AI Chat',
    accent: 'blue',
  },
  {
    id: 'telegram-chief',
    category: 'telegram',
    title: 'Telegram Bot Integration',
    tagline: '@bibo_platform1522_bot synced to your account',
    description:
      'Send Arabic/English voice notes, upload exam tables or receipts, log habits and expenses, and receive scheduled daily briefings on Telegram.',
    highlights: [
      'Quick account linking inside Settings',
      'Voice example: "add Arabic video مراجعة نحو 45 min"',
      'Custom schedule controls for timing and included sections',
    ],
    href: '/settings',
    ctaLabel: 'Link Telegram',
    accent: 'cyan',
  },
  {
    id: 'weekly-review',
    category: 'ai',
    title: 'Weekly Review & Activity Heatmaps',
    tagline: 'Spend vs. focus trends and 365-day activity log',
    description:
      'Inspect your 30-day spending and study focus correlation alongside a 365-day consistency wall and downloadable PDF summary.',
    highlights: [
      'Highlights patterns between spending days and study hours',
      'Exports an executive summary PDF',
    ],
    href: '/review',
    ctaLabel: 'Open Weekly Review',
    accent: 'purple',
  },
  {
    id: 'focus-studio',
    category: 'studios',
    title: 'Focus Timer & Rain Audio',
    tagline: 'Timed deep work blocks tied to your active task',
    description:
      'Run 15, 25, or 50-minute focus sessions with procedural ambient rain audio and direct task completion logging.',
    highlights: [
      'Preset sprints plus custom focus and break durations',
      'Counts completed minutes toward your daily stats and rewards',
    ],
    href: '/focus',
    ctaLabel: 'Open Focus Mode',
    accent: 'amber',
  },
  {
    id: 'new-year-vault',
    category: 'ai',
    title: 'New Year 2027 Vault',
    tagline: 'Draft annual plans that release automatically on Jan 1',
    description:
      'Build your annual roadmap with AI or upload a Year Plan PDF. Plans created before midnight stay queued until 00:00 Jan 1 so current tasks stay clean.',
    highlights: [
      'Releases queued folders, tasks, and habits automatically on Jan 1',
      'Delivers your kickoff plan directly to Telegram',
    ],
    href: '/new-year',
    ctaLabel: 'Plan 2027',
    accent: 'amber',
  },
  {
    id: 'enhance-qr-speed',
    category: 'studios',
    title: 'Photo Enhancer, QR Studio & Speed Test',
    tagline: 'Built-in client-side utility tools',
    description:
      'Client-side photo enhancement (up to 4x upscale), styled QR code generation saved to Notes, and live connection speed diagnostics.',
    highlights: [
      'Runs image enhancement locally in a background Web Worker',
      'Creates QR codes for URLs, Wi-Fi, vCard contacts, and notes',
    ],
    href: '/enhance',
    ctaLabel: 'Open Studios',
    accent: 'rose',
  },
];
