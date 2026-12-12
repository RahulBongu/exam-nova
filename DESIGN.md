# Design System: ExamNova Examination Management System

## 1. Visual Theme & Atmosphere
An academic-grade, high-precision operational platform for offline and online university examinations. The atmosphere is calm, clinical, and trustworthy—resembling a modern institutional registrar and assessment workbench rather than a consumer SaaS template.
- **Mode:** Operate (scanability, clarity, consistency, and task flow outrank ornament).
- **Density:** Balanced operational density (4–6/10) with crisp 1px structural boundaries and generous table breathing room.
- **Variance:** Structured asymmetry (2–4/10) using clean top/side navigation, clear metric strips, and focused split-panel workbenches.
- **Motion:** Functional, crisp state transitions (150–220ms cubic-bezier) with subtle tactile press feedback (`scale(0.985)`). No gratuitous decorative animations.

## 2. Color Palette & Roles
Consistent cool-slate neutral family across every surface (login, admin portal, student portal):
- **Canvas Slate** (`#F5F7FA`) — Primary application canvas background
- **Pure Surface** (`#FFFFFF`) — Elevated workbench cards, data tables, forms, and modals
- **Rail Ink** (`#0F172A`) — Secondary dark-slate navigation rail for institutional authority and spatial anchoring
- **Rail Muted** (`#1E293B`) — Hover/elevated surface inside the dark-slate navigation rail
- **Ink Primary** (`#0F172A`) — Primary headings, table text, and active values
- **Ink Secondary** (`#475569`) — Descriptions, secondary metadata, and table headers
- **Ink Muted** (`#64748B`) — Helper text, timestamps, and subtle captions
- **Hairline Border** (`#E2E8F0`) — 1px structural borders and table row dividers
- **Cobalt Primary** (`#1D4ED8`) — Single primary accent for primary actions, active focus rings, and active links
- **Cobalt Hover** (`#1E40AF`) — Primary CTA hover state
- **Cobalt Tint** (`#EFF6FF`) — Soft accent surface for active selections and highlighted notices
- **Semantic Status Tokens:**
  - **Success / Present / Passed / Published:** `#15803D` text on `#DCFCE7` tint
  - **Warning / Pending / Unpublished:** `#B45309` text on `#FEF3C7` tint
  - **Danger / Absent / Failed:** `#B91C1C` text on `#FEE2E2` tint

## 3. Typography Rules
- **UI & Headings:** `Plus Jakarta Sans`, system-ui, sans-serif — Clean geometric clarity with Medium (500), SemiBold (600), and Bold (700) weights. Tight negative tracking (`-0.02em`) on page titles (`1.5rem`–`1.75rem`), sentence case headers.
- **Data, IDs, Timers & Register Numbers:** `JetBrains Mono`, monospace — Paired with `font-variant-numeric: tabular-nums` on all scores, percentages, seat numbers, countdown timers, and timestamps.
- **Banned:** `Inter`, decorative serif fonts in dashboards, all-caps kickers/eyebrows above headings, and unicode emojis as UI icons.

## 4. Component Stylings
- **Buttons:** Consistent `8px` radius, single-line text, WCAG AA contrast. Primary (`#1D4ED8` fill, `#FFFFFF` text), Secondary (`#FFFFFF` fill, `1px solid #CBD5E1`, `#0F172A` text), Ghost/Danger variants. Active state scales to `0.985`.
- **Cards & Panels:** `12px` radius, `1px solid #E2E8F0` border, subtle slate-tinted shadow (`0 1px 3px rgba(15, 23, 42, 0.04)`). No nested cards inside cards.
- **Inputs & Forms:** Label positioned above input (`gap: 6px`), `8px` radius, `1px solid #CBD5E1`, clear focus ring (`0 0 0 3px rgba(29, 78, 216, 0.14)`), inline error messages below inputs.
- **Data Tables:** Sticky or clean tinted header (`#F8FAFC`), crisp `1px solid #E2E8F0` row dividers, tabular numbers, built-in search/filter controls, and clean empty states.
- **Icons:** Single consistent stroke icon family (`@phosphor-icons/react`, regular/duotone weight 1.75). Never mix emoji glyphs with vector icons.
- **Loaders:** Layout-matched skeleton placeholders instead of generic centered spinners.

## 5. Layout Principles
- Fixed `260px` dark-slate navigation rail on desktop (`>= 1024px`) collapsing cleanly into a responsive mobile drawer (`< 1024px`).
- Sticky top utility bar (`64px` height) with contextual page title, role indicator, and quick user actions.
- Max-width `1380px` content container with consistent `24px`–`32px` padding and responsive CSS Grid layouts (`grid-template-columns` collapsing cleanly to `1fr` on mobile).

## 6. Anti-Patterns (Banned)
- No AI purple/violet gradients (`#635bff`, `#8b5cf6`).
- No pure black (`#000000`) backgrounds or drop shadows.
- No emojis (`👨‍🎓`, `📝`, `💺`, `📊`) as UI icons.
- No `window.alert()` for validation/export notices—use inline alerts and toast notifications.
- No inconsistent button styles or unstyled raw HTML inputs.
