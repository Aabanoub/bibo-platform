# Evolve — Personal AI Operating System: Complete Project Roadmap & Study Guide

Welcome to the **Evolve** (`bibo-platform`) codebase! This document is a full architectural roadmap and step-by-step learning path so you can understand every layer of the application—from entry points, security headers, and state management to the AI autonomous tool-calling engine, Supabase Postgres schema, and client-side performance patterns.

---

## 1. High-Level Overview & Tech Stack

**Evolve** is a full-stack Personal AI Operating System built with:

- **Framework**: Next.js 14 (App Router, SSR + Edge/Serverless API Routes, TypeScript)
- **Database & Auth**: Supabase (`@supabase/ssr`, Postgres + Row Level Security, Realtime subscriptions, `pgvector` for semantic note embeddings)
- **Styling & UI**: Tailwind CSS (dark glassmorphism + 5 selectable themes: Glass UI, Midnight Pulse, Forest Gravity, Violet Dream, Rose Aura) & `lucide-react` icons
- **AI Stack (Multi-Provider Zero-Cost Fallback Chain)**:
  - **Text & Tool-Calling Agent**: Groq → Cerebras → Google Gemini (`@google/genai`) → OpenRouter
  - **Embeddings (`768-dim`)**: Google `gemini-embedding-001` stored in Supabase `pgvector`
  - **Voice Transcription & Vision**: Gemini multimodal + Web Audio / MediaRecorder
  - **Real-Time Streaming**: Server-Sent Events (SSE) token streaming (`stream: true` & `generateContentStream`)
- **Offline / PWA & Background Push**: Service Worker (`public/sw.js`), Web Push (`web-push` + VAPID keys), Vercel Cron jobs
- **Reports & Client Utilities**: `jspdf` + `jspdf-autotable` (lazy-loaded), `qrcode`, Canvas pixel enhancement, and WebRTC/Fetch hybrid speed tests (Cloudflare / M-Lab NDT7 / Evolve Edge)

---

## 2. System Architecture Diagram

```mermaid
flowchart TD
    Browser["Browser / Installed PWA"] -->|"HTTPS Request"| MW["src/middleware.ts\n1. Per-request CSP Nonce\n2. Security Headers\n3. Supabase Session Refresh\n4. Route Guard & Maintenance Lock"]
    MW -->|"Valid Session"| Layout["src/app/layout.tsx\nRoot Layout + Theme/Nav Contexts + Sidebar"]
    Layout -->|"Loading..."| Skeleton["src/app/loading.tsx\nApp-wide Skeleton UI"]
    Layout -->|"Route Page"| Pages["Client Pages (/tasks, /notes, /finance, /chat, ...)"]
    Pages -->|"Cached Instant Paint"| SWR["src/lib/swr-cache.ts\nIn-Memory + sessionStorage Cache"]
    Pages -->|"Explicit-Column Queries & Realtime"| Supabase["Supabase Postgres + Auth + Realtime + pgvector"]
    Pages -->|"POST /api/ai (SSE Stream)"| AIRoute["src/app/api/ai/route.ts"]
    AIRoute -->|"Fetch + Cache 20s Snapshot"| Context["src/lib/user-context.ts\nTasks, Finance, Habits, Memories + RAG Notes"]
    AIRoute -->|"Multi-Step ReAct Tool Loop"| Providers["src/lib/ai-providers.ts\nGroq / Cerebras / Gemini / OpenRouter"]
    Providers <-->|"Execute Read/Write Actions"| Tools["src/lib/agent-tools.ts\nTasks, Syllabus, Finance, Countdowns, Search"]
    Cron["Vercel Cron (/api/cron/notifications, /daily-summary)"] -->|"Batch Processing"| Supabase
```

---

## 3. Repository Structure & Directory Map

| Path | Role & What Lives Here |
| :--- | :--- |
| [src/middleware.ts](file:///d:/evolve/src/middleware.ts) | Security gatekeeper running on every request: generates cryptographic CSP nonces, refreshes Supabase cookies, blocks locked maintenance accounts, and redirects guests to `/login`. |
| [src/app/layout.tsx](file:///d:/evolve/src/app/layout.tsx) | Root server layout wrapping the app with `PwaRegister`, `ThemeProvider`, `AppSplashLoader`, `NavigationProvider`, `GlobalActiveStudyGuard`, `Sidebar`, and `MobileBottomNav`. |
| [src/app/loading.tsx](file:///d:/evolve/src/app/loading.tsx) | Next.js streaming Suspense fallback showing an animated skeleton frame while navigating between routes. |
| [src/types/index.ts](file:///d:/evolve/src/types/index.ts) | Central TypeScript interfaces for Tasks, Task Folders, Schedule Items, Notes, Transactions, Habits, Notifications, and Chat Messages. |
| [src/context/](file:///d:/evolve/src/context) | Global React Contexts: `NavigationContext.tsx` (auth summary, customizable bottom nav slots, shared notification feed & Realtime listener) and `ThemeContext.tsx` (5 themes & profile sync). |
| [src/hooks/](file:///d:/evolve/src/hooks) | Shared React hooks, such as `useDebounce.ts` to keep search inputs responsive on large lists. |
| [src/lib/](file:///d:/evolve/src/lib) | Pure business logic, AI orchestration, Supabase helpers, PDF generators, schedulers, speed engines, security headers, and client caching. |
| [src/components/](file:///d:/evolve/src/components) | Reusable modals, navigation chrome, countdown timer, daily planner UI, scanners, and active study lockdown overlays. |
| [src/app/api/](file:///d:/evolve/src/app/api) | Next.js Route Handlers for AI streaming, vision, audio/voice notes, RAG embeddings, cron reminders, daily summaries, Telegram webhook, speed tests, and user data reset. |
| [supabase/](file:///d:/evolve/supabase) | Base `schema.sql` and chronological SQL migrations (`migrations/`). |

---

## 4. Core Subsystems Explained

### A. Security, Auth & Session Lifecycle
1. **Per-Request CSP Nonce**: Instead of `'unsafe-inline'` in `script-src`, [security-headers.mjs](file:///d:/evolve/src/lib/security-headers.mjs) and [middleware.ts](file:///d:/evolve/src/middleware.ts) mint a fresh random nonce per HTTP request and attach it to `x-nonce` so [layout.tsx](file:///d:/evolve/src/app/layout.tsx) can safely run the pre-paint anti-flash theme script.
2. **Supabase SSR Clients**:
   - Browser components call `createClient()` from [supabase.ts](file:///d:/evolve/src/lib/supabase.ts) (returns a singleton `createBrowserClient`).
   - Server routes call `await createServerClient()` from [supabase-server.ts](file:///d:/evolve/src/lib/supabase-server.ts) (reads/writes Next `cookies()`).
   - OAuth / email verification links land on [auth/callback/route.ts](file:///d:/evolve/src/app/auth/callback/route.ts) to exchange PKCE codes or OTP token hashes for session cookies.

### B. App Shell & Global State
- **[NavigationContext.tsx](file:///d:/evolve/src/context/NavigationContext.tsx)** runs **one** shared `supabase.auth.getUser()` call and maintains **one** Realtime websocket channel for `notifications`, consumed by desktop sidebar, collapsed sidebar, mobile top bar, and mobile bottom nav (`NotificationBell.tsx`).
- **[GlobalActiveStudyGuard.tsx](file:///d:/evolve/src/components/GlobalActiveStudyGuard.tsx)** monitors active focus timers across browser tabs via `localStorage` + `active-timer-sync.ts` and activates `isStudyLockdownActive` to keep distraction routes locked during a deep focus session.

### C. Feature Modules (Pages under `src/app/`)

| Route | File | Key Capabilities |
| :--- | :--- | :--- |
| `/` | [src/app/page.tsx](file:///d:/evolve/src/app/page.tsx) | Personal Cockpit Dashboard: greeting, anchored `CountdownWidget`, parallel KPI counts (tasks, net balance, spending, habits, notes), quick-launch tools, SWR cache hydration, and live Realtime sync. |
| `/tasks` | [src/app/tasks/page.tsx](file:///d:/evolve/src/app/tasks/page.tsx) | Flagship Productivity Suite: classic tasks, Subject/Exam Folders (`task_folders`), Syllabus AI importer, Smart Deadline Auto-Distributor (`smart-distribution.ts`), AI Daily Time-Blocked Planner (`daily-planner.ts`, `DailyPlannerView.tsx`), 7-Day Workload Forecast (`WeeklyForecastView.tsx`), and adaptive backlog recovery (`adaptive-scheduler.ts`). |
| `/notes` | [src/app/notes/page.tsx](file:///d:/evolve/src/app/notes/page.tsx) | Second Brain Notes: markdown/plain notes, pinned sorting, tag filters, debounced search, auto-save (`1s`), document camera OCR (`DocumentScannerModal.tsx`), voice-to-structured-note/tasks (`VoiceRecorderButton.tsx`), and background `pgvector` embedding backfill. |
| `/finance` | [src/app/finance/page.tsx](file:///d:/evolve/src/app/finance/page.tsx) | Expense & Income Tracker: receipt OCR scanning (`ReceiptScannerModal.tsx`), multi-filter search, optimistic deletes with rollback, progressive row slicing (`Show more`), plus an automated Salary Distribution system (`SalaryPlanModal.tsx`, `PaydayConfirmationDialog.tsx`, `PaydayChecklistCard.tsx`). |
| `/habits` | [src/app/habits/page.tsx](file:///d:/evolve/src/app/habits/page.tsx) | Habit Streak Tracker: today check-in grid & 365-day heatmap/calendar history, optimistic toggle/delete with rollback, and streak/completion calculation. |
| `/focus` | [src/app/focus/page.tsx](file:///d:/evolve/src/app/focus/page.tsx) | Deep Focus Pomodoro Timer: task linking, Pomodoro vs deep-work presets, synthetic ambient noise generator (`study-sound.ts`), ambient noise monitor (`noise-detector.ts`), Lock-Screen Media Session widget (`lockscreen-timer-widget.ts`), and cross-tab sync (`active-timer-sync.ts`). |
| `/chat` | [src/app/chat/page.tsx](file:///d:/evolve/src/app/chat/page.tsx) | Autonomous AI Agent Chat: paginated history (`60` msgs/page + `"Load earlier messages"`), personas (`executive-assistant`, `coach`, `finance-advisor`, `study-buddy`), token-by-token streaming (`ai-stream-client.ts`), and direct action execution badges. |
| `/review` | [src/app/review/page.tsx](file:///d:/evolve/src/app/review/page.tsx) | Weekly Life Review: aggregates 30d/7d metrics (`review-stats.ts`), cross-domain correlation insights & duration calibration (`ai-intelligence.ts`), spaced-repetition `RecallQuizModal.tsx`, AI executive synthesis, and lazy-loaded multi-page PDF export (`pdf-report.ts`). |
| `/enhance` | [src/app/enhance/page.tsx](file:///d:/evolve/src/app/enhance/page.tsx) | Client-Side Photo Enhancer: pixel sharpening, denoise, contrast, brightness, and upscaling rendered purely on HTML5 Canvas / Web Worker with split-curtain comparison. |
| `/speed` | [src/app/speed/page.tsx](file:///d:/evolve/src/app/speed/page.tsx) | Internet & WiFi Speed Diagnostic: orchestrates dual Cloudflare edge + M-Lab NDT7 WebSocket BBR streams + Evolve `/api/speed` probes (`speed-engines.ts`). |
| `/qr` | [src/app/qr/page.tsx](file:///d:/evolve/src/app/qr/page.tsx) | QR Studio: custom URL/WiFi/vCard/Text QR generation with center logo blending, contrast checks, and PNG/SVG download. |
| `/settings` | [src/app/settings/page.tsx](file:///d:/evolve/src/app/settings/page.tsx) | Platform Control Center: 5 visual themes, mobile bottom nav slot customizer, notification preferences & Web Push device subscription, Telegram binding, and danger-zone full account reset (`/api/user/reset`). |
| `/calendar` | [src/app/calendar/page.tsx](file:///d:/evolve/src/app/calendar/page.tsx) | Redirect alias straight to `/tasks`. |
| `/login` | [src/app/login/page.tsx](file:///d:/evolve/src/app/login/page.tsx) | Supabase Email/Password sign-in, sign-up with gender-themed onboarding, and password reset flow. |
| `/maintenance` | [src/app/maintenance/page.tsx](file:///d:/evolve/src/app/maintenance/page.tsx) | Dedicated lock screen shown when an account's email or metadata has `is_locked` enabled. |

---

## 5. AI Orchestration & RAG Pipeline

```mermaid
sequenceDiagram
    participant U as User (/chat or GlobalAiCommandModal)
    participant API as POST /api/ai
    participant Ctx as user-context.ts (20s Cache + RAG)
    participant LLM as ai-providers.ts (Groq/Cerebras/Gemini/OpenRouter)
    participant Tool as agent-tools.ts

    U->>API: Send turn history + prompt
    API->>Ctx: fetchUserPlatformData(userId, query)
    Ctx-->>API: Summary + 768-dim pgvector ragNotes
    API->>LLM: runAgentWithTools(..., stream: true)
    LLM-->>U: SSE delta tokens (live token-by-token)
    opt Tool Call Requested
        LLM->>Tool: executeAgentTool(name, args)
        Tool-->>Supabase: Create task/tx/countdown/distribute folder
        Tool->>Ctx: invalidateUserContextCache(userId)
        Tool-->>LLM: Structured toolResult
        LLM-->>U: Final streamed answer + action summary
    end
```

Key files powering the AI layer:
- [src/lib/ai-providers.ts](file:///d:/evolve/src/lib/ai-providers.ts): Unified provider fallback chain with per-model rate-limit cooldowns, streaming OpenAI-compat SSE parser, Gemini `generateContentStream`, Google Search grounding + DuckDuckGo fallback, and `768-dim` embedding calls.
- [src/lib/agent-tools.ts](file:///d:/evolve/src/lib/agent-tools.ts): Declarative JSON schemas (`AGENT_TOOLS`) + server-side execution engine (`executeAgentTool`) enabling the AI to read notes/tasks/finances and actually mutate the database safely scoped to `userId`.
- [src/lib/notes-rag.ts](file:///d:/evolve/src/lib/notes-rag.ts): Vector similarity search via Supabase RPC `match_notes` paired with keyword fallback.
- [src/lib/ai-intelligence.ts](file:///d:/evolve/src/lib/ai-intelligence.ts): Deterministic statistical analytics fed to AI prompts (correlation between study habits & spending, estimated-vs-actual task duration bias ratio, cash-flow forecasting).

---

## 6. Database Schema Overview (`supabase/`)

All user tables enforce **Row Level Security (`auth.uid() = user_id`)**:

- **Identity & Settings**: `profiles`, `notification_preferences`, `push_subscriptions`
- **Tasks & Scheduling**: `task_folders`, `tasks`, `daily_schedule_items`, `active_study_timers`, `countdown_events`
- **Knowledge & AI Memory**: `notes` (includes `vector(768)` `embedding`), `chat_messages`, `user_memories`, `daily_summaries`
- **Habits & Finance**: `habits`, `habit_logs`, `transactions`, `salary_distribution_plans`, `salary_distribution_cycles`
- **Notifications**: `notifications` (in-app bell feed), `scheduled_notifications` (server cron queue with idempotency keys)

---

## 7. Recommended Learning Roadmap (Read in This Order)

If you want to study this codebase to master modern full-stack Next.js + Supabase + AI engineering, read the files in these **6 progressive stages**:

### Stage 1 — Foundations & Types (Day 1)
1. [src/types/index.ts](file:///d:/evolve/src/types/index.ts) — Learn the domain data shapes first.
2. [src/lib/date-utils.ts](file:///d:/evolve/src/lib/date-utils.ts) — Understand why UTC `toISOString()` causes midnight bugs and how local/timezone strings avoid them.
3. [src/hooks/useDebounce.ts](file:///d:/evolve/src/hooks/useDebounce.ts) & [src/lib/swr-cache.ts](file:///d:/evolve/src/lib/swr-cache.ts) — Clean, tiny React hooks and client caching utilities.

### Stage 2 — Auth, Security & Global Context (Day 2)
4. [src/lib/security-headers.mjs](file:///d:/evolve/src/lib/security-headers.mjs) & [src/middleware.ts](file:///d:/evolve/src/middleware.ts) — Learn HTTP security headers, cryptographic CSP nonces, and Next.js SSR auth redirects.
5. [src/lib/supabase.ts](file:///d:/evolve/src/lib/supabase.ts), [src/lib/supabase-server.ts](file:///d:/evolve/src/lib/supabase-server.ts), and [src/app/auth/callback/route.ts](file:///d:/evolve/src/app/auth/callback/route.ts) — See how browser, server, and OAuth cookies stay synchronized.
6. [src/app/layout.tsx](file:///d:/evolve/src/app/layout.tsx), [src/context/ThemeContext.tsx](file:///d:/evolve/src/context/ThemeContext.tsx), and [src/context/NavigationContext.tsx](file:///d:/evolve/src/context/NavigationContext.tsx) — Learn single-fetch context sharing + Supabase Realtime synchronization.

### Stage 3 — Clean CRUD Pages & Optimistic UI (Days 3–4)
7. [src/app/page.tsx](file:///d:/evolve/src/app/page.tsx) & [src/app/loading.tsx](file:///d:/evolve/src/app/loading.tsx) — Parallel `Promise.all` dashboard queries + skeletons + SWR hydration.
8. [src/app/habits/page.tsx](file:///d:/evolve/src/app/habits/page.tsx) — Cleanest CRUD + optimistic check-in with error rollback.
9. [src/app/notes/page.tsx](file:///d:/evolve/src/app/notes/page.tsx) — Debounced search, `1s` auto-save, modals, and background embedding trigger.
10. [src/app/finance/page.tsx](file:///d:/evolve/src/app/finance/page.tsx) + [src/lib/salary-distribution.ts](file:///d:/evolve/src/lib/salary-distribution.ts) — Progressive pagination, multi-filter memos, and payday cycle workflows.

### Stage 4 — Algorithms, Scheduling & Analytics (Days 5–6)
11. [src/lib/lesson-sequencing.ts](file:///d:/evolve/src/lib/lesson-sequencing.ts) & [src/lib/smart-distribution.ts](file:///d:/evolve/src/lib/smart-distribution.ts) — Natural sorting (`Lesson 1, 2, 10`) and spreading syllabus tasks before exams.
12. [src/lib/daily-planner.ts](file:///d:/evolve/src/lib/daily-planner.ts) & [src/lib/adaptive-scheduler.ts](file:///d:/evolve/src/lib/adaptive-scheduler.ts) — Time-blocking study sessions around energy peaks and recovering missed days.
13. [src/lib/review-stats.ts](file:///d:/evolve/src/lib/review-stats.ts), [src/lib/ai-intelligence.ts](file:///d:/evolve/src/lib/ai-intelligence.ts), and [src/lib/pdf-report.ts](file:///d:/evolve/src/lib/pdf-report.ts) — Pure data aggregation feeding dynamic PDF reports.

### Stage 5 — AI Agent, RAG & Streaming APIs (Days 7–8)
14. [src/lib/notes-rag.ts](file:///d:/evolve/src/lib/notes-rag.ts) & [src/lib/user-context.ts](file:///d:/evolve/src/lib/user-context.ts) — Building the user context packet for LLMs.
15. [src/lib/ai-providers.ts](file:///d:/evolve/src/lib/ai-providers.ts) & [src/lib/agent-tools.ts](file:///d:/evolve/src/lib/agent-tools.ts) — Multi-provider SSE streaming, function calling loops, and rate-limit failover.
16. [src/app/api/ai/route.ts](file:///d:/evolve/src/app/api/ai/route.ts) & [src/lib/ai-stream-client.ts](file:///d:/evolve/src/lib/ai-stream-client.ts) — ReadableStream SSE API handler paired with an incremental client reader.

### Stage 6 — Advanced Browser APIs & Automation (Days 9–10)
17. [src/lib/notifications.ts](file:///d:/evolve/src/lib/notifications.ts), [src/app/api/cron/notifications/route.ts](file:///d:/evolve/src/app/api/cron/notifications/route.ts), and [src/app/api/cron/daily-summary/route.ts](file:///d:/evolve/src/app/api/cron/daily-summary/route.ts) — Idempotent background push & daily briefings.
18. [src/lib/speed-engines.ts](file:///d:/evolve/src/lib/speed-engines.ts), [src/app/enhance/page.tsx](file:///d:/evolve/src/app/enhance/page.tsx), and [src/app/tasks/page.tsx](file:///d:/evolve/src/app/tasks/page.tsx) — Network measurements, pixel processing, and full-scale orchestration UI.
