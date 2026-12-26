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
  { id: 'all', label: 'All Features' },
  { id: 'core', label: 'Daily Core' },
  { id: 'ai', label: 'AI Superpowers' },
  { id: 'telegram', label: 'Telegram Bot' },
  { id: 'studios', label: 'Built-In Studios' },
];

export const APP_FEATURES: ReadonlyArray<AppFeatureCard> = [
  {
    id: 'tasks-folders',
    category: 'core',
    title: 'Smart Tasks & Subject Folders',
    tagline: 'Organize courses, exams & daily priorities',
    description:
      'Group lessons into color-coded Subject Folders with exam countdowns, inline Quick-Add, Focus Spotlight for urgent tasks, and automatic lesson sequencing.',
    highlights: [
      'Auto-switches into Exam Survival Mode when an exam is <= 5 days away',
      'Mood & Available Hours check-in tunes daily pacing automatically',
      'Bento folder cards expand full-width when inspecting lessons',
    ],
    href: '/tasks',
    ctaLabel: 'Open Tasks',
    accent: 'blue',
  },
  {
    id: 'ai-planner-course',
    category: 'ai',
    title: 'AI Course Builder & Syllabus Scanner',
    tagline: 'Turn any goal or photo into scheduled lessons',
    description:
      'Describe a topic you want to master—or upload a syllabus/exam table image—and Evolve generates sequential lessons with durations and schedules them across your calendar.',
    highlights: [
      'Builds complete step-by-step curriculums with AI Course Builder',
      'Exports your daily AI study plan into a formatted PDF',
      'Weekly Forecast visualizes upcoming workload across 7 days',
    ],
    href: '/tasks',
    ctaLabel: 'Build a Plan',
    accent: 'cyan',
  },
  {
    id: 'finance-cfo',
    category: 'core',
    title: 'Finance, Payday Split & AI CFO',
    tagline: 'Track cashflow, receipts & treat budgets',
    description:
      'Log expenses or income in seconds, scan paper receipts with Gemini Vision, split paydays across envelopes, and get live daily burn-rate & safe-spend guidance.',
    highlights: [
      'Instant AI Receipt Scanner extracts store, amount, date & category',
      'Payday Distribution Checklist helps allocate every paycheck cleanly',
      'Dopamine Economy unlocks fun treat budget as you finish study & habits',
    ],
    href: '/finance',
    ctaLabel: 'Open Finance',
    accent: 'emerald',
  },
  {
    id: 'habits-streaks',
    category: 'core',
    title: 'Habits & Consistency Matrix',
    tagline: 'Daily check-ins and 7-day streak grids',
    description:
      'Track daily or weekly habits with color-coded Bento cards, streak fire counters, and a mobile-friendly 7-day matrix.',
    highlights: [
      'Pauses non-essential habits during Exam Survival weeks when toggled',
      'One-tap completion toggles sync instantly across web and Telegram',
    ],
    href: '/habits',
    ctaLabel: 'Track Habits',
    accent: 'purple',
  },
  {
    id: 'notes-voice',
    category: 'ai',
    title: 'Second Brain Notes & Bilingual Voice',
    tagline: 'Arabic + English mixed voice brain-dump',
    description:
      'Write markdown notes, scan documents via camera, or record bilingual Arabic & English voice notes that AI structures into notes and actionable tasks.',
    highlights: [
      'Preserves mixed Arabic & English phrases accurately',
      'Extracts tasks directly out of your spoken brain-dump',
      'Supports semantic RAG search across your notes inside AI Chat',
    ],
    href: '/notes',
    ctaLabel: 'Open Notes',
    accent: 'purple',
  },
  {
    id: 'ai-chat',
    category: 'ai',
    title: 'Context-Aware AI Assistant',
    tagline: 'Clean saved chat threads that know your workspace',
    description:
      'Chat with an AI co-pilot that sees your open tasks, habits, notes, and budget—and can create tasks, log expenses, or coach your week cleanly per session.',
    highlights: [
      'Multiple personas (Executive Assistant, Study Coach, Strategy)',
      'Clean non-cumulative chat history sidebar + Ctrl/Cmd+K quick bar',
    ],
    href: '/chat',
    ctaLabel: 'Start AI Chat',
    accent: 'blue',
  },
  {
    id: 'telegram-chief',
    category: 'telegram',
    title: 'Telegram Chief of Staff Bot',
    tagline: '@bibo_platform1522_bot synced 24/7',
    description:
      'Control your entire Life OS right from Telegram: send Arabic/English voice notes, snap exam tables or receipts, log habits/expenses, and schedule custom daily briefings.',
    highlights: [
      '1-Tap secure linking inside Settings -> Telegram Assistant',
      'Voice example: "add Arabic video مراجعة نحو 45 min"',
      'Customizable scheduled messages with section toggles & exact timing',
    ],
    href: '/settings',
    ctaLabel: 'Link Telegram',
    accent: 'cyan',
  },
  {
    id: 'weekly-review',
    category: 'ai',
    title: 'Sunday Life Review & Heatmaps',
    tagline: 'Cross-domain synthesis & 365-day Life Wall',
    description:
      'Every week, inspect your 30-day Spend vs. Focus correlation heatmap, 365-day visual activity wall, and generate an AI Executive Review PDF.',
    highlights: [
      'Spots patterns between spending days and deep study output',
      'Downloadable weekly executive report PDF',
    ],
    href: '/review',
    ctaLabel: 'View Weekly Review',
    accent: 'purple',
  },
  {
    id: 'focus-studio',
    category: 'studios',
    title: 'Focus Pomodoro & Rain Studio',
    tagline: 'Deep work sprints linked to your active task',
    description:
      'Lock into 15/25/50-minute focus sessions paired with procedural calming rain audio and instant task completion tracking.',
    highlights: [
      'One-tap sprint presets plus custom focus/break durations',
      'Earns Pomodoro minutes toward your Dopamine Economy score',
    ],
    href: '/focus',
    ctaLabel: 'Enter Focus Mode',
    accent: 'amber',
  },
  {
    id: 'new-year-vault',
    category: 'ai',
    title: 'New Year 2027 Studio & Midnight Vault',
    tagline: 'Co-think your year plan & unlock at 00:00 Jan 1',
    description:
      'Design your annual roadmap with AI or upload a Year Plan PDF. Plans created before midnight stay vaulted so your current tasks stay clutter-free until New Year unlocks.',
    highlights: [
      'Auto-releases all queued folders, tasks, and habits at 00:00 Jan 1',
      'Delivers your complete kickoff plan straight to Telegram',
    ],
    href: '/new-year',
    ctaLabel: 'Plan 2027',
    accent: 'amber',
  },
  {
    id: 'enhance-qr-speed',
    category: 'studios',
    title: 'Photo Enhancer, QR Studio & WiFi Speed',
    tagline: 'Built-in client-side creator & diagnostic tools',
    description:
      'Includes Lightroom-style client-side Photo Enhancer Pro (up to 4x super-resolution), Custom QR Code Studio saved to Notes, and live WiFi Speed diagnostics.',
    highlights: [
      '100% free & private image enhancement in a background worker',
      'Generate styled URL, WiFi, vCard, and note-linked QR codes',
    ],
    href: '/enhance',
    ctaLabel: 'Try Studios',
    accent: 'rose',
  },
];
