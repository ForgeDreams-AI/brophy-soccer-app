# Brophy Soccer design system (2.0.1)

Direction comes from the team intro (`public/brand/intro.mp4`): night games,
red, black and white, tall slanted capitals, thin red rules, red diagonal
slashes. The app is **dark everywhere**. Printed sheets stay white.

## Color (Tailwind names in `tailwind.config.js`)

| Role | Class | Value |
|---|---|---|
| Page background | `bg-ink-950` | #070708 |
| App chrome (header, tab bar) | `bg-ink-900` | #0e0e10 |
| Card | `bg-ink-850` + `border border-line` | #141417 |
| Raised: input, chip, list row | `bg-ink-800` | #1b1b1f |
| Pressed / selected | `bg-ink-700` | #26262b |
| Hairline / strong border | `border-line` / `border-line-strong` | white 8% / 14% |
| Primary text | `text-white` or `text-zinc-50` | |
| Secondary text | `text-zinc-400` | ~7:1 on ink |
| Tertiary (only ≥14px, non-essential) | `text-zinc-500` | |
| Brophy fill (primary buttons, Brophy side of stats, selected) | `bg-brand` | #980000 |
| Brand pressed / gradient end | `bg-brand-deep` | #5c0000 |
| Thin red lines, active tab underline, focus ring, small dots | `bg-brand-bright` / `ring-brand-bright` | #e0202f |
| Red text on dark | `text-brand-text` | #ff5a66 |
| Opponent side of stats | `bg-zinc-200 text-ink-950` | light grey |
| Success / warning / danger | `text-emerald-400`, `text-amber-300`, `text-red-400`; tinted fills `bg-emerald-500/15` etc. | |

Rules:
- One primary (red-filled) button per view. Secondary buttons: `bg-ink-800 border border-line text-white`. Ghost: text only.
- No pale tints from the light theme (`bg-red-50`, `bg-emerald-50`, `bg-slate-50/100`): use the `/15` tinted fills above.
- No blue/purple gradients, glows, gradient text or glossy blobs. A dark red→black gradient is allowed only on hero headers (score headers, Home top card), the way the intro does it.
- Contrast: body text ≥ 4.5:1, large text ≥ 3:1. Never `text-zinc-600` or darker on ink for anything people need to read.

## Type

- Headlines, scores, big numbers, page titles: `font-display` (Barlow Condensed ExtraBold Italic, uppercase, tight). Sizes: page title 32–36px, card title 20–22px, score 56–96px, stat numbers 28–40px with `tabular-nums`.
- Everything else (body, labels, buttons, inputs): system font. Body 15px, secondary 13px, smallest 12px. Sentence case. No uppercase tracked micro-labels except tiny section eyebrows, and then at most one per card.
- Numbers that change (clock, score, stats): `tabular-nums`.

## Shape and space

- Radius: cards `rounded-2xl`, inputs/buttons `rounded-xl`, chips/pills `rounded-full`.
- Spacing scale: 4, 8, 12, 16, 24, 32. Page padding 16px; card padding 16px; gap between cards 12px.
- Tap targets ≥ 44×44px. Stat tracker buttons ≥ 56px (used one-handed at night).
- Shadows: none on dark; separate with `border-line` and surface steps instead.

## Icons

lucide-react only, 18–20px, stroke 2, `text-zinc-400` unless active. No emoji as UI labels or icons (emoji typed by people in chat are fine).

## Motion (apple-design, subtle)

- Sheets: `animate-sheet-up` (380ms spring-like ease), backdrop `animate-fade-in`, swipe down on the handle closes where practical.
- Tappable cards/buttons: add `press` (scale .97 on press).
- New content: `animate-rise-in` once; never loop decorative motion. No pulsing except a single live dot.
- Everything respects reduced motion (global rule in index.css).

## Loading

- Never show "Loading…" text on its own. Use `components/Skeleton.jsx` (`SkelPage`, `SkelCard`, `SkelList`, `SkelRow`, `SkelLine`) shaped like the content that is coming.
- Empty states: one short sentence, plus the action that fills it if the viewer can take it.
- The app opens on the index.html loading screen (same look as the intro's end card, no photos), then the intro plays once a day after sign-in (`components/Intro.jsx`).

## Copy

Plain, short, sentence case, no emoji labels, no exclamation marks except real excitement (a goal). Tagline "Brophy vs Everyone" belongs to the intro and sign-in screen only.
