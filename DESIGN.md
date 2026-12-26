# Evolve Design System (`DESIGN.md`)

A restrained, handcrafted dark-mode design language built for focus, readability, and zero visual noise.

---

## 1. Color & Surface Tokens

All surfaces use a single unified neutral charcoal scale exposed via CSS custom properties in `src/app/globals.css`—never mixing `slate` and `zinc` grays on the same screen, and never placing decorative multi-color gradients on cards or buttons.

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#09090b` | Root page backdrop |
| `--bg-surface` | `#111114` | Primary workspace surfaces, sidebar, top-level panels |
| `--bg-elevated` | `#18181c` | Hover rows, dropdowns, modal surfaces |
| `--bg-subtle` | `#1f1f24` | Inputs, segmented tracks, inactive pills |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | Hairline section dividers & list separators |
| `--border-strong` | `rgba(255, 255, 255, 0.14)` | Interactive input & button outlines |
| `--text-primary` | `#f4f4f5` | Headings, active labels, KPI figures |
| `--text-secondary` | `#a1a1aa` | Body copy, descriptions, secondary labels |
| `--text-muted` | `#71717a` | Subtle metadata & placeholders |

### Single Accent Policy
Each theme defines **one deliberate solid accent color** used strictly for primary CTAs, active navigation indicators, selected controls, and keyboard focus rings:

| Theme | `--accent` | `--accent-hover` | `--accent-text` |
| :--- | :--- | :--- | :--- |
| Default / Graphite (`ios-glass`, `midnight-pulse`) | `#2563eb` | `#1d4ed8` | `#60a5fa` |
| Forest (`forest-gravity`) | `#16a34a` | `#15803d` | `#4ade80` |
| Violet (`violet-dream`) | `#7c3aed` | `#6d28d9` | `#a78bfa` |
| Rose (`rose-aura`) | `#e11d48` | `#be123c` | `#fb7185` |

### Semantic Status Colors (Non-Decorative)
- **Success:** `#22c55e` (completed indicators, positive balance delta)
- **Warning:** `#f59e0b` (due-today alerts, caution states)
- **Danger:** `#ef4444` (overdue deadlines, destructive confirms, inline validation alerts)

---

## 2. Typography & Hierarchy

- **Typeface:** `Inter` (`--font-inter`, sans-serif); `tabular-nums` on all numeric totals, clocks, counts, and dates; `font-mono` only for code, keys, and keyboard shortcuts.
- **Scale:**
  - **Page Title (`h1`):** `1.5rem–1.75rem` (`24px–28px`), weight `600`, `tracking-[-0.02em]`, `leading-[1.2]`.
  - **Section Heading (`h2`):** `1rem` (`16px`), weight `600`, `tracking-[-0.01em]`.
  - **Item Title (`h3`):** `0.875rem` (`14px`), weight `500`.
  - **Body Copy:** `0.875rem` (`14px`), weight `400`, `leading-[1.6]`, left-aligned, constrained to `max-w-[68ch]`.
  - **Metadata / Micro-label:** `0.75rem` (`12px`), weight `500`, sentence case.

---

## 3. Layout, Spacing & Restraint

- **Spacing Scale:** Multiples of `4px` / `8px` (`4, 8, 12, 16, 24, 32, 48px`).
- **No Nested Card Boxes:** Maximum one surface level per view; group lists, ledger rows, and settings via `divide-y` hairline separators and spacing instead of boxing every row in a `1px` border and drop shadow.
- **Zero Decorative Clutter:** No `blur-3xl` radial glow orbs, dot-grid backgrounds, rainbow top strips, watermark icons, `animate-bounce` icons, or gimmicky marketing pills.

---

## 4. Icons & Copy

- **Icons:** `lucide-react` exclusively across all UI chrome (`16px` inline/buttons, `18px` section headers/nav, `20px` empty states, consistent stroke width). **Zero UI emojis** in chrome, dropdowns, badges, or category buttons.
- **Copy:** Plainspoken, concise, direct product copy with no hype slogans or fictional system metaphors.

---

## 5. Interactive States & Accessibility

- **Loading:** Neutral skeleton placeholders (`bg-white/[0.06]`) matching layout proportions with `aria-busy="true"`.
- **Empty States:** Clear icon, plain heading, one concise explanation line (`max-w-[52ch]`), and at most one primary/secondary action.
- **Errors:** Inline `role="alert"` banners directly adjacent to the affected form or view.
- **Feedback & Focus:** Calm `150ms` hover/active opacity and surface shifts (`active:opacity-90`, no `hover:scale` jumps) and universal `focus-visible:ring-2 focus-visible:ring-[var(--accent)]`.
