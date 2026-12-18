# DESIGN.md: Conversational AI design system

Single source of truth for every UI change. Read this before touching any UI.
Direction: **warm editorial workspace**. Calm, paper-like, confident, human. Low-contrast chrome so the content gets the attention (Linear), warm neutrals (Claude), hairline borders (Vercel). Not "techy purple SaaS".

## Stack and files

React 18 + Vite, plain CSS with custom properties (no Tailwind). Theme is `<html data-theme="light|dark">` plus `style.color-scheme`, driven by `src/theme/` (see Theme) and by a blocking inline script in `index.html` before first paint.

| File | Purpose |
|---|---|
| `src/styles/tokens.css` | All tokens. **The only place hex values may appear.** |
| `src/styles/fonts.css` | Self-hosted `@font-face` (+ metric-adjusted fallbacks) |
| `src/styles/base.css` | Reset, body, focus ring, scrollbars, `.sr-only`, `.kbd`, `.label`, `.display`, `.mono`, `.tnum` |
| `src/styles/primitives.css` | `.ui-*` primitive styles |
| `src/ui/*.jsx` | Primitive components (`Button`, `IconButton`, `Input`, `Textarea`, `Chip`, `Badge`, `Kbd`, `Divider`, `Tooltip`, `Avatar`) |
| `src/motion.js` | Spring, easing, duration, stagger constants, `prefersReducedMotion()` (OS setting OR the in-app override), `setMotionOverride`, `scrollBehavior()`, `initMotionGuards()` (hidden tab / offscreen loops pause), `animateOnce()` |
| `src/motion.css` | Shared keyframes (fade-in, fade-up, scale-in, slide-in-right, pulse-dot, breathe, shake, check-draw, skeleton-pulse), utilities (`.reveal`, `.stagger > *`, `.press`, `.collapse`), the reduced-motion rules and the hidden-tab pause |
| `src/scroll.js` | `useEdgeFade`, `useStuck` (pinned sticky headers), `useRowReveal` (message rows reveal on scroll) |
| `src/brand/Logo.jsx`, `src/brand/brand.css` | `LogoMark`, `Wordmark`, `Lockup` and the logo motion |
| `src/theme/` | `resolve.js` (pure resolver, unit-tested), `dom.js` (apply, view transition, instant fallback), `ThemeProvider.jsx` (`useTheme`), `ThemeControls.jsx` (`ThemeToggle`, `ThemeSegmented`), `theme.css` (reveal CSS) |
| `src/settings/SettingsDialog.jsx` | Minimal settings dialog: today only Appearance |
| `e2e/theme.spec.js`, `e2e/login.spec.js`, `e2e/shell.spec.js`, `e2e/sidebar.spec.js`, `e2e/topbar.spec.js`, `playwright.config.js` | Playwright checks (theme: no white flash, toggle, segmented control, view transition, fallbacks. login: layout, static preview, inline errors, tabs) |
| `src/Login.jsx`, `src/login/` | The redesigned Login / Sign up screen: `parts.jsx` (Collapse, Field, PasswordInput, StrengthMeter, SubmitButton, GoogleSignIn), `PreviewPanel.jsx` (live product preview), `passwordStrength.js` (unit-tested), `hooks.js`, `login.css` |
| `src/ui/Icon.jsx` | The ONE icon wrapper (`Icon`, `IconSwap`) over Lucide |
| `src/ui/AiAvatar.jsx` | Filled circle with the persona initial |
| `src/state/generating.js` | Global "AI is generating" flag (`setGenerating`, `useGenerating`) |
| `assets/brand/` | Brand source files (SVG) and the PNG/ICO renders. Copies of the ones the app serves live in `frontend/public/` |
| `src/shell/` | App shell: `Shell.jsx` (grid, panels, drawer / sheet, scrim), `state.js` (`useShellState`, breakpoints, persisted keys), `hooks.js` (`usePanelSize`, `useMediaQuery`, `useKeyboardShortcut`, `useFocusTrap`, `useInertWhile`, `useSwipeToClose`, `useVisualViewport`), `ResizeHandle.jsx`, `Skeleton.jsx`, `ShellSkeleton.jsx`, `shell.css` |
| `src/sidebar/` | Sidebar: `Sidebar.jsx` (header, New chat, search trigger, Chats / Archived, account menu), `ConversationList.jsx` (groups, rows, selection marker, layout animations, row hint), `CommandPalette.jsx`, `ShortcutsDialog.jsx`, `EmptyArt.jsx`, `grouping.js` (pure, unit-tested), `sidebar.css` |
| `src/topbar/` | Chat top bar: `TopBar.jsx`, `TitleEditor.jsx` (inline title, auto-title typing), `exportChat.js` (Markdown / JSON / plain text), `topbar.css` |
| `src/messages/` | Message rendering: `MessageList.jsx` (log, pill, status), `Message.jsx` (turns + actions), `Markdown.jsx` (react-markdown, per-block memo), `CodeBlock.jsx`, `repair.js` (streaming-safe markdown), `rehypeStream.js` (chunk fade + trailing dot), `highlight.js` (Shiki, lazy), `useAutoscroll.js`, `feedback.js`, `clipboard.js`, `messages.css` |
| `src/composer/` | Message box and token meter: `Composer.jsx` (box, auto-grow, Send/Stop, FLIP between welcome and chat), `TokenMeter.jsx` (ring + count), `Roll.jsx` (rolling digits), `helpers.js` (drafts, token maths, thresholds), `composer.css` |
| `src/welcome/` | Empty state: `Welcome.jsx` (greeting, suggestion chips, memory cards with the sliding selection ring, recent chats), `MemoryArt.jsx` (the four 56px illustrations), `helpers.js` (time-aware greeting, persona suggestions; unit-tested), `welcome.css` |
| `src/memory/` | Right Memory panel and knowledge graph: `MemoryPanel.jsx` (header, tabs with sliding underline, loading, data), `EntitiesTab.jsx`, `GraphTab.jsx` (toolbar, List/Graph, legend, details sheet, full screen) + `GraphCanvas.jsx` (react-force-graph-2d, lazy chunk), `GraphList.jsx`, `SummaryTab.jsx`, `BufferView.jsx`, `store.js` (shared hover / filters / graph keys), `helpers.js`, `hooks.js`, `memory.css`; `messages/rehypeEntities.js` underlines known names in replies |
| `src/toast/` | `ToastProvider.jsx` (`useToast`) and `toast.css` |
| `src/styles/legacy.css` | Old Login/Chat styles. Old variable names are **aliases** of the tokens. Delete when the screens are redesigned |
| `/styleguide` route | Temporary page that renders every token and primitive (light, dark, side by side) |

Fonts live in `public/fonts/` (latin subset). Geist (UI) and Instrument Serif (display) are preloaded in `index.html`.

## Hard rules

1. No decorative gradients (surfaces, buttons, text, backgrounds). Solid colours only. Functional edge-fade masks on scroll areas (and the fade that truncates a list title) are allowed.
2. No glassmorphism or backdrop-blur, no glow, no neon, no card-inside-card, no emoji as icons, no excessive pill shapes.
3. **One accent colour** (`--accent`), used only for the primary action, the focus ring, links and the active-state marker.
4. Use only CSS variables defined here. Never hard-code a hex value in a component or screen stylesheet.
5. Animate only `transform`, `opacity`, `clip-path` and `grid-template-rows`. Never `width`, `height`, `top`, `left`.
6. Every animation respects `prefers-reduced-motion`.
7. Never write `transition: all`. List the exact properties.
8. Keep every existing feature and backend call working.

**Exception: the Login / Sign up screen only** (decided by the owner, "memory constellation" look). It may use soft blurred colour orbs, a gradient on the primary button, the highlighted word and the tab indicator, a glass card (backdrop blur) and a coloured focus glow. The colours are tokens (`--lilac`, `--orb-*`, `--glass-*`, `--hl` in `tokens.css`); everything that moves is `transform` or `opacity` (the constellation is a canvas); reduced motion turns the movement off. **Second exception: the signed-in Home screen** (nothing open yet; also decided by the owner). It may use the same tokens for a soft glow behind the greeting, a faint grain, a glass message box with a gradient edge and an accent focus glow, and the gradient on the italic name. Surfaces go up in steps: page (`--bg`) < sidebar (`--surface`) < cards < popover. The Memory chooser is a popover (`listbox`) next to the attach and voice buttons, not a block in the page. Everything else in the signed-in app (open chats, Settings, memory panel) stays flat as described above. Do not copy these into the rest of the signed-in app.

## Colour tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F6F4EF` | `#141311` | Page background |
| `--surface` | `#FBFAF7` | `#1A1917` | Panels: sidebar, memory panel, cards |
| `--sunken` | `#EFECE5` | `#100F0D` | Recessed areas: assistant bubble, hover fill, code |
| `--raised` | `#FFFFFF` | `#232120` | Inputs, composer, popovers, menus |
| `--border` | `#E3DFD6` | `#2C2A26` | Decorative hairlines: dividers, panel edges |
| `--border-strong` | `#CFC9BD` | `#3C3934` | Decorative edges on buttons, kbd, avatars |
| `--control-border` | `#857F73` | `#7B756B` | **Form-control boundary and icon strokes (>= 3:1)** |
| `--text` | `#1C1A17` | `#ECE8E0` | Primary text |
| `--text-2` | `#4A463F` | `#C9C3B8` | Secondary text, icons |
| `--muted` | `#6B665D` | `#9A948A` | Hints, timestamps, placeholders |
| `--accent` | `#B63D1A` | `#F0714A` | The one accent |
| `--accent-hover` | `#9F3315` | `#F58862` | Accent hover |
| `--accent-soft` | `color-mix(accent 10%, bg)` | same | Active-state fill, selection |
| `--on-accent` | `#FFFFFF` | `#1A0E09` | Text/icons on `--accent` and `--danger` |
| `--success` / `--warn` / `--danger` | `#2D794D` / `#995D0A` / `#B3261E` | `#5FBF86` / `#E3A83F` / `#F28B82` | Status text, dots, danger button |
| `--success-soft` / `--warn-soft` / `--danger-soft` | 8% mix into `--surface` | 12% mix | Status backgrounds |
| `--ent-1..5` | `#A34E2D` `#5A7536` `#946510` `#2C6A73` `#7A587A` | `#DE8F70` `#A3BE78` `#D5AB4C` `#74B6BE` `#BD9BBB` | Entity types: person (clay), place (moss), organisation (ochre), concept (slate-teal), event (plum-grey) |

Notes:
- `--control-border` is an addition to the original spec: `--border` (1.2:1) and `--border-strong` (1.6:1) are decorative hairlines and cannot reach 3:1. Anything a user must *see to operate* (input, textarea, icon stroke) uses `--control-border`.
- Light `--accent` was darkened from `#C8431D` to `#B63D1A` (4.47:1 on `--bg` failed 4.5:1 for link text). Light `--success` and `--warn` were darkened slightly for the same reason.
- Entity chips: tinted background `color-mix(ent 14%, surface)`, text `--text`, a 6px dot in `--ent-N`. Graph nodes use `--ent-N` directly.

## Contrast (WCAG)

Rule: text/background >= 4.5:1, borders/icons/graphics >= 3:1, in both themes. **212 pairs checked, 0 fail.** Key pairs:

| Theme | Pair | Foreground | Background | Ratio | Need | |
|---|---|---|---|---|---|---|
| light | text on bg | `#1C1A17` | `#F6F4EF` | 15.8 | 4.5 | PASS |
| light | text-2 on bg | `#4A463F` | `#F6F4EF` | 8.53 | 4.5 | PASS |
| light | muted on bg | `#6B665D` | `#F6F4EF` | 5.19 | 4.5 | PASS |
| light | accent(text/link) on bg | `#B63D1A` | `#F6F4EF` | 5.2 | 4.5 | PASS |
| light | control-border/icon on bg | `#857F73` | `#F6F4EF` | 3.62 | 3.0 | PASS |
| light | success on bg | `#2D794D` | `#F6F4EF` | 4.83 | 4.5 | PASS |
| light | warn on bg | `#995D0A` | `#F6F4EF` | 4.87 | 4.5 | PASS |
| light | danger on bg | `#B3261E` | `#F6F4EF` | 5.95 | 4.5 | PASS |
| light | accent(text/link) on surface | `#B63D1A` | `#FBFAF7` | 5.48 | 4.5 | PASS |
| light | muted on sunken | `#6B665D` | `#EFECE5` | 4.83 | 4.5 | PASS |
| light | control-border/icon on raised | `#857F73` | `#FFFFFF` | 3.98 | 3.0 | PASS |
| light | on-accent on accent | `#FFFFFF` | `#B63D1A` | 5.72 | 4.5 | PASS |
| light | on-accent on accent-hover | `#FFFFFF` | `#9F3315` | 7.1 | 4.5 | PASS |
| light | text on accent-soft | `#1C1A17` | `#F0E2DA` | 13.72 | 4.5 | PASS |
| light | accent(text) on accent-soft | `#B63D1A` | `#F0E2DA` | 4.52 | 4.5 | PASS |
| light | accent (focus ring) on bg | `#B63D1A` | `#F6F4EF` | 5.2 | 3.0 | PASS |
| dark | text on bg | `#ECE8E0` | `#141311` | 15.2 | 4.5 | PASS |
| dark | text-2 on bg | `#C9C3B8` | `#141311` | 10.59 | 4.5 | PASS |
| dark | muted on bg | `#9A948A` | `#141311` | 6.17 | 4.5 | PASS |
| dark | accent(text/link) on bg | `#F0714A` | `#141311` | 6.34 | 4.5 | PASS |
| dark | control-border/icon on bg | `#7B756B` | `#141311` | 4.07 | 3.0 | PASS |
| dark | success on bg | `#5FBF86` | `#141311` | 8.21 | 4.5 | PASS |
| dark | warn on bg | `#E3A83F` | `#141311` | 8.79 | 4.5 | PASS |
| dark | danger on bg | `#F28B82` | `#141311` | 7.77 | 4.5 | PASS |
| dark | accent(text/link) on surface | `#F0714A` | `#1A1917` | 5.99 | 4.5 | PASS |
| dark | muted on sunken | `#9A948A` | `#100F0D` | 6.36 | 4.5 | PASS |
| dark | control-border/icon on raised | `#7B756B` | `#232120` | 3.51 | 3.0 | PASS |
| dark | on-accent on accent | `#1A0E09` | `#F0714A` | 6.45 | 4.5 | PASS |
| dark | on-accent on accent-hover | `#1A0E09` | `#F58862` | 7.73 | 4.5 | PASS |
| dark | text on accent-soft | `#ECE8E0` | `#2A1C17` | 13.46 | 4.5 | PASS |
| dark | accent(text) on accent-soft | `#F0714A` | `#2A1C17` | 5.61 | 4.5 | PASS |
| dark | accent (focus ring) on bg | `#F0714A` | `#141311` | 6.34 | 3.0 | PASS |
| light | on-accent on danger (button) | `#FFFFFF` | `#B3261E` | 6.54 | 4.5 | PASS |
| dark | on-accent on danger (button) | `#1A0E09` | `#F28B82` | 7.91 | 4.5 | PASS |
| light | ent person (node/dot) on bg | `#A34E2D` | `#F6F4EF` | 5.18 | 3.0 | PASS |
| light | ent place (node/dot) on bg | `#5A7536` | `#F6F4EF` | 4.74 | 3.0 | PASS |
| light | ent org (node/dot) on bg | `#946510` | `#F6F4EF` | 4.63 | 3.0 | PASS |
| light | ent concept (node/dot) on bg | `#2C6A73` | `#F6F4EF` | 5.59 | 3.0 | PASS |
| light | ent event (node/dot) on bg | `#7A587A` | `#F6F4EF` | 5.45 | 3.0 | PASS |
| dark | ent person (node/dot) on bg | `#DE8F70` | `#141311` | 7.31 | 3.0 | PASS |
| dark | ent place (node/dot) on bg | `#A3BE78` | `#141311` | 9.01 | 3.0 | PASS |
| dark | ent org (node/dot) on bg | `#D5AB4C` | `#141311` | 8.63 | 3.0 | PASS |
| dark | ent concept (node/dot) on bg | `#74B6BE` | `#141311` | 8.11 | 3.0 | PASS |
| dark | ent event (node/dot) on bg | `#BD9BBB` | `#141311` | 7.58 | 3.0 | PASS |

<details><summary>All 212 checked pairs</summary>

| Theme | Pair | Foreground | Background | Ratio | Need | |
|---|---|---|---|---|---|---|
| light | text on bg | `#1C1A17` | `#F6F4EF` | 15.8 | 4.5 | PASS |
| light | text-2 on bg | `#4A463F` | `#F6F4EF` | 8.53 | 4.5 | PASS |
| light | muted on bg | `#6B665D` | `#F6F4EF` | 5.19 | 4.5 | PASS |
| light | accent(text/link) on bg | `#B63D1A` | `#F6F4EF` | 5.2 | 4.5 | PASS |
| light | control-border/icon on bg | `#857F73` | `#F6F4EF` | 3.62 | 3.0 | PASS |
| light | success on bg | `#2D794D` | `#F6F4EF` | 4.83 | 4.5 | PASS |
| light | warn on bg | `#995D0A` | `#F6F4EF` | 4.87 | 4.5 | PASS |
| light | danger on bg | `#B3261E` | `#F6F4EF` | 5.95 | 4.5 | PASS |
| light | text on surface | `#1C1A17` | `#FBFAF7` | 16.63 | 4.5 | PASS |
| light | text-2 on surface | `#4A463F` | `#FBFAF7` | 8.99 | 4.5 | PASS |
| light | muted on surface | `#6B665D` | `#FBFAF7` | 5.46 | 4.5 | PASS |
| light | accent(text/link) on surface | `#B63D1A` | `#FBFAF7` | 5.48 | 4.5 | PASS |
| light | control-border/icon on surface | `#857F73` | `#FBFAF7` | 3.81 | 3.0 | PASS |
| light | success on surface | `#2D794D` | `#FBFAF7` | 5.09 | 4.5 | PASS |
| light | warn on surface | `#995D0A` | `#FBFAF7` | 5.13 | 4.5 | PASS |
| light | danger on surface | `#B3261E` | `#FBFAF7` | 6.26 | 4.5 | PASS |
| light | text on sunken | `#1C1A17` | `#EFECE5` | 14.72 | 4.5 | PASS |
| light | text-2 on sunken | `#4A463F` | `#EFECE5` | 7.95 | 4.5 | PASS |
| light | muted on sunken | `#6B665D` | `#EFECE5` | 4.83 | 4.5 | PASS |
| light | accent(text/link) on sunken | `#B63D1A` | `#EFECE5` | 4.85 | 4.5 | PASS |
| light | control-border/icon on sunken | `#857F73` | `#EFECE5` | 3.37 | 3.0 | PASS |
| light | success on sunken | `#2D794D` | `#EFECE5` | 4.5 | 4.5 | PASS |
| light | warn on sunken | `#995D0A` | `#EFECE5` | 4.54 | 4.5 | PASS |
| light | danger on sunken | `#B3261E` | `#EFECE5` | 5.54 | 4.5 | PASS |
| light | text on raised | `#1C1A17` | `#FFFFFF` | 17.36 | 4.5 | PASS |
| light | text-2 on raised | `#4A463F` | `#FFFFFF` | 9.38 | 4.5 | PASS |
| light | muted on raised | `#6B665D` | `#FFFFFF` | 5.7 | 4.5 | PASS |
| light | accent(text/link) on raised | `#B63D1A` | `#FFFFFF` | 5.72 | 4.5 | PASS |
| light | control-border/icon on raised | `#857F73` | `#FFFFFF` | 3.98 | 3.0 | PASS |
| light | success on raised | `#2D794D` | `#FFFFFF` | 5.31 | 4.5 | PASS |
| light | warn on raised | `#995D0A` | `#FFFFFF` | 5.35 | 4.5 | PASS |
| light | danger on raised | `#B3261E` | `#FFFFFF` | 6.54 | 4.5 | PASS |
| light | on-accent on accent | `#FFFFFF` | `#B63D1A` | 5.72 | 4.5 | PASS |
| light | on-accent on accent-hover | `#FFFFFF` | `#9F3315` | 7.1 | 4.5 | PASS |
| light | accent-hover(text) on bg | `#9F3315` | `#F6F4EF` | 6.46 | 4.5 | PASS |
| light | text on accent-soft | `#1C1A17` | `#F0E2DA` | 13.72 | 4.5 | PASS |
| light | accent(text) on accent-soft | `#B63D1A` | `#F0E2DA` | 4.52 | 4.5 | PASS |
| light | accent (focus ring) on bg | `#B63D1A` | `#F6F4EF` | 5.2 | 3.0 | PASS |
| light | ent person (node/dot) on bg | `#A34E2D` | `#F6F4EF` | 5.18 | 3.0 | PASS |
| light | ent person (node/dot) on surface | `#A34E2D` | `#FBFAF7` | 5.46 | 3.0 | PASS |
| light | text on person chip bg | `#1C1A17` | `#EFE2DB` | 13.7 | 4.5 | PASS |
| light | text-2 on person chip bg | `#4A463F` | `#EFE2DB` | 7.4 | 4.5 | PASS |
| light | ent place (node/dot) on bg | `#5A7536` | `#F6F4EF` | 4.74 | 3.0 | PASS |
| light | ent place (node/dot) on surface | `#5A7536` | `#FBFAF7` | 4.99 | 3.0 | PASS |
| light | text on place chip bg | `#1C1A17` | `#E4E7DC` | 13.86 | 4.5 | PASS |
| light | text-2 on place chip bg | `#4A463F` | `#E4E7DC` | 7.49 | 4.5 | PASS |
| light | ent org (node/dot) on bg | `#946510` | `#F6F4EF` | 4.63 | 3.0 | PASS |
| light | ent org (node/dot) on surface | `#946510` | `#FBFAF7` | 4.87 | 3.0 | PASS |
| light | text on org chip bg | `#1C1A17` | `#EDE5D7` | 13.88 | 4.5 | PASS |
| light | text-2 on org chip bg | `#4A463F` | `#EDE5D7` | 7.5 | 4.5 | PASS |
| light | ent concept (node/dot) on bg | `#2C6A73` | `#F6F4EF` | 5.59 | 3.0 | PASS |
| light | ent concept (node/dot) on surface | `#2C6A73` | `#FBFAF7` | 5.89 | 3.0 | PASS |
| light | text on concept chip bg | `#1C1A17` | `#DEE6E5` | 13.69 | 4.5 | PASS |
| light | text-2 on concept chip bg | `#4A463F` | `#DEE6E5` | 7.39 | 4.5 | PASS |
| light | ent event (node/dot) on bg | `#7A587A` | `#F6F4EF` | 5.45 | 3.0 | PASS |
| light | ent event (node/dot) on surface | `#7A587A` | `#FBFAF7` | 5.74 | 3.0 | PASS |
| light | text on event chip bg | `#1C1A17` | `#E9E3E6` | 13.72 | 4.5 | PASS |
| light | text-2 on event chip bg | `#4A463F` | `#E9E3E6` | 7.41 | 4.5 | PASS |
| dark | text on bg | `#ECE8E0` | `#141311` | 15.2 | 4.5 | PASS |
| dark | text-2 on bg | `#C9C3B8` | `#141311` | 10.59 | 4.5 | PASS |
| dark | muted on bg | `#9A948A` | `#141311` | 6.17 | 4.5 | PASS |
| dark | accent(text/link) on bg | `#F0714A` | `#141311` | 6.34 | 4.5 | PASS |
| dark | control-border/icon on bg | `#7B756B` | `#141311` | 4.07 | 3.0 | PASS |
| dark | success on bg | `#5FBF86` | `#141311` | 8.21 | 4.5 | PASS |
| dark | warn on bg | `#E3A83F` | `#141311` | 8.79 | 4.5 | PASS |
| dark | danger on bg | `#F28B82` | `#141311` | 7.77 | 4.5 | PASS |
| dark | text on surface | `#ECE8E0` | `#1A1917` | 14.38 | 4.5 | PASS |
| dark | text-2 on surface | `#C9C3B8` | `#1A1917` | 10.02 | 4.5 | PASS |
| dark | muted on surface | `#9A948A` | `#1A1917` | 5.84 | 4.5 | PASS |
| dark | accent(text/link) on surface | `#F0714A` | `#1A1917` | 5.99 | 4.5 | PASS |
| dark | control-border/icon on surface | `#7B756B` | `#1A1917` | 3.85 | 3.0 | PASS |
| dark | success on surface | `#5FBF86` | `#1A1917` | 7.77 | 4.5 | PASS |
| dark | warn on surface | `#E3A83F` | `#1A1917` | 8.31 | 4.5 | PASS |
| dark | danger on surface | `#F28B82` | `#1A1917` | 7.35 | 4.5 | PASS |
| dark | text on sunken | `#ECE8E0` | `#100F0D` | 15.68 | 4.5 | PASS |
| dark | text-2 on sunken | `#C9C3B8` | `#100F0D` | 10.93 | 4.5 | PASS |
| dark | muted on sunken | `#9A948A` | `#100F0D` | 6.36 | 4.5 | PASS |
| dark | accent(text/link) on sunken | `#F0714A` | `#100F0D` | 6.54 | 4.5 | PASS |
| dark | control-border/icon on sunken | `#7B756B` | `#100F0D` | 4.2 | 3.0 | PASS |
| dark | success on sunken | `#5FBF86` | `#100F0D` | 8.47 | 4.5 | PASS |
| dark | warn on sunken | `#E3A83F` | `#100F0D` | 9.07 | 4.5 | PASS |
| dark | danger on sunken | `#F28B82` | `#100F0D` | 8.02 | 4.5 | PASS |
| dark | text on raised | `#ECE8E0` | `#232120` | 13.12 | 4.5 | PASS |
| dark | text-2 on raised | `#C9C3B8` | `#232120` | 9.15 | 4.5 | PASS |
| dark | muted on raised | `#9A948A` | `#232120` | 5.33 | 4.5 | PASS |
| dark | accent(text/link) on raised | `#F0714A` | `#232120` | 5.47 | 4.5 | PASS |
| dark | control-border/icon on raised | `#7B756B` | `#232120` | 3.51 | 3.0 | PASS |
| dark | success on raised | `#5FBF86` | `#232120` | 7.09 | 4.5 | PASS |
| dark | warn on raised | `#E3A83F` | `#232120` | 7.59 | 4.5 | PASS |
| dark | danger on raised | `#F28B82` | `#232120` | 6.71 | 4.5 | PASS |
| dark | on-accent on accent | `#1A0E09` | `#F0714A` | 6.45 | 4.5 | PASS |
| dark | on-accent on accent-hover | `#1A0E09` | `#F58862` | 7.73 | 4.5 | PASS |
| dark | accent-hover(text) on bg | `#F58862` | `#141311` | 7.59 | 4.5 | PASS |
| dark | text on accent-soft | `#ECE8E0` | `#2A1C17` | 13.46 | 4.5 | PASS |
| dark | accent(text) on accent-soft | `#F0714A` | `#2A1C17` | 5.61 | 4.5 | PASS |
| dark | accent (focus ring) on bg | `#F0714A` | `#141311` | 6.34 | 3.0 | PASS |
| dark | ent person (node/dot) on bg | `#DE8F70` | `#141311` | 7.31 | 3.0 | PASS |
| dark | ent person (node/dot) on surface | `#DE8F70` | `#1A1917` | 6.92 | 3.0 | PASS |
| dark | text on person chip bg | `#ECE8E0` | `#352A23` | 11.41 | 4.5 | PASS |
| dark | text-2 on person chip bg | `#C9C3B8` | `#352A23` | 7.95 | 4.5 | PASS |
| dark | ent place (node/dot) on bg | `#A3BE78` | `#141311` | 9.01 | 3.0 | PASS |
| dark | ent place (node/dot) on surface | `#A3BE78` | `#1A1917` | 8.53 | 3.0 | PASS |
| dark | text on place chip bg | `#ECE8E0` | `#2D3025` | 11.01 | 4.5 | PASS |
| dark | text-2 on place chip bg | `#C9C3B8` | `#2D3025` | 7.68 | 4.5 | PASS |
| dark | ent org (node/dot) on bg | `#D5AB4C` | `#141311` | 8.63 | 3.0 | PASS |
| dark | ent org (node/dot) on surface | `#D5AB4C` | `#1A1917` | 8.16 | 3.0 | PASS |
| dark | text on org chip bg | `#ECE8E0` | `#342D1E` | 11.16 | 4.5 | PASS |
| dark | text-2 on org chip bg | `#C9C3B8` | `#342D1E` | 7.78 | 4.5 | PASS |
| dark | ent concept (node/dot) on bg | `#74B6BE` | `#141311` | 8.11 | 3.0 | PASS |
| dark | ent concept (node/dot) on surface | `#74B6BE` | `#1A1917` | 7.68 | 3.0 | PASS |
| dark | text on concept chip bg | `#ECE8E0` | `#272F2E` | 11.22 | 4.5 | PASS |
| dark | text-2 on concept chip bg | `#C9C3B8` | `#272F2E` | 7.82 | 4.5 | PASS |
| dark | ent event (node/dot) on bg | `#BD9BBB` | `#141311` | 7.58 | 3.0 | PASS |
| dark | ent event (node/dot) on surface | `#BD9BBB` | `#1A1917` | 7.17 | 3.0 | PASS |
| dark | text on event chip bg | `#ECE8E0` | `#312B2E` | 11.34 | 4.5 | PASS |
| dark | text-2 on event chip bg | `#C9C3B8` | `#312B2E` | 7.91 | 4.5 | PASS |
| light | success text on success-soft | `#2D794D` | `#EBF0E9` | 4.6 | 4.5 | PASS |
| light | text on success-soft | `#1C1A17` | `#EBF0E9` | 15.03 | 4.5 | PASS |
| light | warn text on warn-soft | `#995D0A` | `#F3EDE4` | 4.6 | 4.5 | PASS |
| light | text on warn-soft | `#1C1A17` | `#F3EDE4` | 14.92 | 4.5 | PASS |
| light | danger text on danger-soft | `#B3261E` | `#F5E9E6` | 5.5 | 4.5 | PASS |
| light | text on danger-soft | `#1C1A17` | `#F5E9E6` | 14.62 | 4.5 | PASS |
| light | on-accent on danger (button) | `#FFFFFF` | `#B3261E` | 6.54 | 4.5 | PASS |
| light | on-accent on success | `#FFFFFF` | `#2D794D` | 5.31 | 4.5 | PASS |
| light | text on person chip over bg | `#1C1A17` | `#EADDD4` | 13.06 | 4.5 | PASS |
| light | text-2 on person chip over bg | `#4A463F` | `#EADDD4` | 7.05 | 4.5 | PASS |
| light | text on person chip over sunken | `#1C1A17` | `#E4D6CB` | 12.22 | 4.5 | PASS |
| light | text-2 on person chip over sunken | `#4A463F` | `#E4D6CB` | 6.6 | 4.5 | PASS |
| light | text on person chip over raised | `#1C1A17` | `#F2E6E2` | 14.21 | 4.5 | PASS |
| light | text-2 on person chip over raised | `#4A463F` | `#F2E6E2` | 7.68 | 4.5 | PASS |
| light | text on person chip over surface | `#1C1A17` | `#EFE2DB` | 13.7 | 4.5 | PASS |
| light | text-2 on person chip over surface | `#4A463F` | `#EFE2DB` | 7.4 | 4.5 | PASS |
| light | text on place chip over bg | `#1C1A17` | `#E0E2D5` | 13.24 | 4.5 | PASS |
| light | text-2 on place chip over bg | `#4A463F` | `#E0E2D5` | 7.15 | 4.5 | PASS |
| light | text on place chip over sunken | `#1C1A17` | `#DADBCC` | 12.39 | 4.5 | PASS |
| light | text-2 on place chip over sunken | `#4A463F` | `#DADBCC` | 6.69 | 4.5 | PASS |
| light | text on place chip over raised | `#1C1A17` | `#E8ECE3` | 14.5 | 4.5 | PASS |
| light | text-2 on place chip over raised | `#4A463F` | `#E8ECE3` | 7.83 | 4.5 | PASS |
| light | text on place chip over surface | `#1C1A17` | `#E4E7DC` | 13.86 | 4.5 | PASS |
| light | text-2 on place chip over surface | `#4A463F` | `#E4E7DC` | 7.49 | 4.5 | PASS |
| light | text on org chip over bg | `#1C1A17` | `#E8E0D0` | 13.23 | 4.5 | PASS |
| light | text-2 on org chip over bg | `#4A463F` | `#E8E0D0` | 7.15 | 4.5 | PASS |
| light | text on org chip over sunken | `#1C1A17` | `#E2D9C7` | 12.39 | 4.5 | PASS |
| light | text-2 on org chip over sunken | `#4A463F` | `#E2D9C7` | 6.69 | 4.5 | PASS |
| light | text on org chip over raised | `#1C1A17` | `#F0E9DE` | 14.4 | 4.5 | PASS |
| light | text-2 on org chip over raised | `#4A463F` | `#F0E9DE` | 7.78 | 4.5 | PASS |
| light | text on org chip over surface | `#1C1A17` | `#EDE5D7` | 13.88 | 4.5 | PASS |
| light | text-2 on org chip over surface | `#4A463F` | `#EDE5D7` | 7.5 | 4.5 | PASS |
| light | text on concept chip over bg | `#1C1A17` | `#DAE1DE` | 13.07 | 4.5 | PASS |
| light | text-2 on concept chip over bg | `#4A463F` | `#DAE1DE` | 7.06 | 4.5 | PASS |
| light | text on concept chip over sunken | `#1C1A17` | `#D4DAD5` | 12.23 | 4.5 | PASS |
| light | text-2 on concept chip over sunken | `#4A463F` | `#D4DAD5` | 6.61 | 4.5 | PASS |
| light | text on concept chip over raised | `#1C1A17` | `#E1EAEB` | 14.2 | 4.5 | PASS |
| light | text-2 on concept chip over raised | `#4A463F` | `#E1EAEB` | 7.67 | 4.5 | PASS |
| light | text on concept chip over surface | `#1C1A17` | `#DEE6E5` | 13.69 | 4.5 | PASS |
| light | text-2 on concept chip over surface | `#4A463F` | `#DEE6E5` | 7.39 | 4.5 | PASS |
| light | text on event chip over bg | `#1C1A17` | `#E5DEDF` | 13.1 | 4.5 | PASS |
| light | text-2 on event chip over bg | `#4A463F` | `#E5DEDF` | 7.08 | 4.5 | PASS |
| light | text on event chip over sunken | `#1C1A17` | `#DFD7D6` | 12.26 | 4.5 | PASS |
| light | text-2 on event chip over sunken | `#4A463F` | `#DFD7D6` | 6.62 | 4.5 | PASS |
| light | text on event chip over raised | `#1C1A17` | `#ECE8EC` | 14.32 | 4.5 | PASS |
| light | text-2 on event chip over raised | `#4A463F` | `#ECE8EC` | 7.74 | 4.5 | PASS |
| light | text on event chip over surface | `#1C1A17` | `#E9E3E6` | 13.72 | 4.5 | PASS |
| light | text-2 on event chip over surface | `#4A463F` | `#E9E3E6` | 7.41 | 4.5 | PASS |
| dark | success text on success-soft | `#5FBF86` | `#222D24` | 6.32 | 4.5 | PASS |
| dark | text on success-soft | `#ECE8E0` | `#222D24` | 11.7 | 4.5 | PASS |
| dark | warn text on warn-soft | `#E3A83F` | `#322A1C` | 6.7 | 4.5 | PASS |
| dark | text on warn-soft | `#ECE8E0` | `#322A1C` | 11.58 | 4.5 | PASS |
| dark | danger text on danger-soft | `#F28B82` | `#342724` | 6.01 | 4.5 | PASS |
| dark | text on danger-soft | `#ECE8E0` | `#342724` | 11.76 | 4.5 | PASS |
| dark | on-accent on danger (button) | `#1A0E09` | `#F28B82` | 7.91 | 4.5 | PASS |
| dark | on-accent on success | `#1A0E09` | `#5FBF86` | 8.36 | 4.5 | PASS |
| dark | text on person chip over bg | `#ECE8E0` | `#30241E` | 12.3 | 4.5 | PASS |
| dark | text-2 on person chip over bg | `#C9C3B8` | `#30241E` | 8.58 | 4.5 | PASS |
| dark | text on person chip over sunken | `#ECE8E0` | `#2D211B` | 12.78 | 4.5 | PASS |
| dark | text-2 on person chip over sunken | `#C9C3B8` | `#2D211B` | 8.91 | 4.5 | PASS |
| dark | text on person chip over raised | `#ECE8E0` | `#3D302B` | 10.38 | 4.5 | PASS |
| dark | text-2 on person chip over raised | `#C9C3B8` | `#3D302B` | 7.23 | 4.5 | PASS |
| dark | text on person chip over surface | `#ECE8E0` | `#352A23` | 11.41 | 4.5 | PASS |
| dark | text-2 on person chip over surface | `#C9C3B8` | `#352A23` | 7.95 | 4.5 | PASS |
| dark | text on place chip over bg | `#ECE8E0` | `#282B1F` | 11.81 | 4.5 | PASS |
| dark | text-2 on place chip over bg | `#C9C3B8` | `#282B1F` | 8.23 | 4.5 | PASS |
| dark | text on place chip over sunken | `#ECE8E0` | `#25281C` | 12.28 | 4.5 | PASS |
| dark | text-2 on place chip over sunken | `#C9C3B8` | `#25281C` | 8.56 | 4.5 | PASS |
| dark | text on place chip over raised | `#ECE8E0` | `#35372C` | 9.91 | 4.5 | PASS |
| dark | text-2 on place chip over raised | `#C9C3B8` | `#35372C` | 6.91 | 4.5 | PASS |
| dark | text on place chip over surface | `#ECE8E0` | `#2D3025` | 11.01 | 4.5 | PASS |
| dark | text-2 on place chip over surface | `#C9C3B8` | `#2D3025` | 7.68 | 4.5 | PASS |
| dark | text on org chip over bg | `#ECE8E0` | `#2F2819` | 11.95 | 4.5 | PASS |
| dark | text-2 on org chip over bg | `#C9C3B8` | `#2F2819` | 8.33 | 4.5 | PASS |
| dark | text on org chip over sunken | `#ECE8E0` | `#2C2516` | 12.42 | 4.5 | PASS |
| dark | text-2 on org chip over sunken | `#C9C3B8` | `#2C2516` | 8.66 | 4.5 | PASS |
| dark | text on org chip over raised | `#ECE8E0` | `#3C3426` | 10.04 | 4.5 | PASS |
| dark | text-2 on org chip over raised | `#C9C3B8` | `#3C3426` | 7.0 | 4.5 | PASS |
| dark | text on org chip over surface | `#ECE8E0` | `#342D1E` | 11.16 | 4.5 | PASS |
| dark | text-2 on org chip over surface | `#C9C3B8` | `#342D1E` | 7.78 | 4.5 | PASS |
| dark | text on concept chip over bg | `#ECE8E0` | `#212A29` | 12.04 | 4.5 | PASS |
| dark | text-2 on concept chip over bg | `#C9C3B8` | `#212A29` | 8.39 | 4.5 | PASS |
| dark | text on concept chip over sunken | `#ECE8E0` | `#1E2626` | 12.63 | 4.5 | PASS |
| dark | text-2 on concept chip over sunken | `#C9C3B8` | `#1E2626` | 8.81 | 4.5 | PASS |
| dark | text on concept chip over raised | `#ECE8E0` | `#2E3636` | 10.13 | 4.5 | PASS |
| dark | text-2 on concept chip over raised | `#C9C3B8` | `#2E3636` | 7.06 | 4.5 | PASS |
| dark | text on concept chip over surface | `#ECE8E0` | `#272F2E` | 11.22 | 4.5 | PASS |
| dark | text-2 on concept chip over surface | `#C9C3B8` | `#272F2E` | 7.82 | 4.5 | PASS |
| dark | text on event chip over bg | `#ECE8E0` | `#2C2629` | 12.13 | 4.5 | PASS |
| dark | text-2 on event chip over bg | `#C9C3B8` | `#2C2629` | 8.46 | 4.5 | PASS |
| dark | text on event chip over sunken | `#ECE8E0` | `#282325` | 12.66 | 4.5 | PASS |
| dark | text-2 on event chip over sunken | `#C9C3B8` | `#282325` | 8.83 | 4.5 | PASS |
| dark | text on event chip over raised | `#ECE8E0` | `#393236` | 10.21 | 4.5 | PASS |
| dark | text-2 on event chip over raised | `#C9C3B8` | `#393236` | 7.12 | 4.5 | PASS |
| dark | text on event chip over surface | `#ECE8E0` | `#312B2E` | 11.34 | 4.5 | PASS |
| dark | text-2 on event chip over surface | `#C9C3B8` | `#312B2E` | 7.91 | 4.5 | PASS |

</details>

Re-check whenever a colour token changes.

## Typography

| Role | Font | Use |
|---|---|---|
| UI | **Geist** (variable) | Everything by default. Base 14px |
| Display | **Instrument Serif** (regular + italic) | **Only**: login title, welcome greeting, panel titles, summary text. Class `.display` |
| Mono | **Geist Mono** | Code, `kbd`, token counts, small uppercase labels. Classes `.mono`, `.label` |

- Scale (px): `--fs-11 / 12 / 13 / 14 / 16 / 18 / 22 / 28 / 40`.
- Chat message body: 16px / 1.65 (`--fs-16`, `--lh-chat`). Headings: `letter-spacing: -0.01em`. Uppercase labels: 11px, `+0.06em`.
- Counts and sizes use tabular numbers (`.tnum`, `.mono`). Headings `text-wrap: balance`, paragraphs `pretty`.
- Fonts are self-hosted, `font-display: swap`, each with a metric-adjusted fallback face (`Geist Fallback`, `Geist Mono Fallback`, `Instrument Serif Fallback`) to avoid layout shift. Inter is not used anywhere.

## Spacing, shape, elevation

- 4px grid: `--space-1..12` = 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96 (11 and 12 extend the spec's list of ten).
- Brand-only tokens: `--r-xs` 4 (the "AI" tag in the wordmark), `--fs-wordmark` 20px, `--fs-tag` 10px.
- Radii: `--r-sm` 6 (inputs, chips, kbd) · `--r-md` 10 (buttons, menu items) · `--r-lg` 14 (composer, popovers, modals) · `--r-full` only for avatars and status dots.
- Control heights: `--h-28 / 32 / 36 / 40`, plus `--h-44` for the login primary and Google buttons.
- List and avatar tokens: `--row-hover` (hovered list row, a tint of `--border`), `--avatar-1..6` + `--on-avatar` (6 warm tones for the initial-in-a-circle avatar, each >= 4.5:1 with its text), `--z-toast`.
- Layout tokens: `--gutter` = `clamp(16px, 4vw, 32px)` (horizontal gutter of the main column), `--scrim-sheet` = `rgb(0 0 0 / .32)` (behind the drawer and the sheet), `--skeleton` (loading placeholder tone).
- Borders are 1px hairlines. **Elevation comes from border + surface tone, not shadow.** `--shadow-pop` only for floating layers (tooltip, popover, menu, modal).

## Motion

- Easing: `--ease-out` cubic-bezier(.22,1,.36,1) · `--ease-in-out` (.65,0,.35,1) · `--ease-in` (.4,0,1,1).
- Durations: `--dur-1` 120ms (hover, press) · `--dur-2` 200ms (default) · `--dur-3` 320ms (panels) · `--dur-4` 520ms (entrances). Press: `--dur-press` 80ms. Opacity-only fades: `--dur-fade`.
- Stagger step: `--stagger` 50ms (the login page uses its own 60ms step, `--login-step`).
- Spring easing for CSS: `--ease-spring`, stiffness 420 / damping 34 sampled as `linear()`. Play it over 240ms (the login tab pill, chip and node pops).
- JS springs (`src/motion.js`): snappy `{stiffness 420, damping 34}`, soft `{stiffness 260, damping 28}`.
- Pressed state: buttons `transform: translateY(1px) scale(.99)` over 80ms; icon-only buttons `transform: scale(.94)` over 80ms.
- Under `prefers-reduced-motion: reduce`: `--dur-1..4`, `--dur-press` and `--stagger` collapse to ~0, keyframe animations are cut to 1ms, tooltips and entrances fade by opacity only, the spinner becomes a static ring. Check `prefersReducedMotion()` before any JS animation.

## Primitives (`import { ... } from "./ui"`)

| Component | API | Notes |
|---|---|---|
| `Button` | `variant` primary / secondary / ghost / danger · `size` xs 28 / sm 32 / md 36 (default) / lg 40 · `loading` · `block` | States: hover, active, focus-visible, disabled, loading (`aria-busy`) |
| `IconButton` | `label` (**required**, the accessible name) · `variant` ghost / primary · `size` sm 28 / md 32 (default) / lg 36 · `outline` · `aria-pressed` | 32px visual, 44px hit area on touch (`pointer: coarse`). Muted by default, `--text` on hover. Press = `scale(.94)` over 80ms. `primary` is the one filled icon button (send / stop) |
| `Icon` | `name` · `size` "dense" 16 / "bar" 18 / number · `strokeWidth` (default 1.5) | The only way to draw an icon. `stop` is always filled. See Icons |
| `IconSwap` | `names` · `active` · `variant` ("rotate" = 160ms rotate + fade, used by the theme toggle) | Toggling icons: 140ms crossfade + 4px move and a small rotate. Reduced motion: opacity only |
| `ThemeToggle` | `side` · `align` | Cycles Light -> Dark -> System. Icon Sun / Moon / Monitor, tooltip and label read "Theme: Dark" |
| `ThemeSegmented` | `label` | `radiogroup` of Light / Dark / System with swatches and a sliding pill (transform, 220ms). Arrow keys, Home, End |
| `.ui-dialog` | native `<dialog>` | Focus trap, Esc and inert page come from the browser. `--scrim` overlay, no blur |
| `AiAvatar` | `name` (persona name) · `size` (default 20) | Filled circle with the persona's initial. No robot icon |
| `Input`, `Textarea` | `label` · `hint` · `error` · `size` sm / md / lg (Input) | Border `--control-border`; error sets `aria-invalid` and `role="alert"` |
| `Chip` | `entity` person / place / organisation / concept / event | Neutral when no entity |
| `Badge` | `tone` neutral / accent / success / warn / danger | Mono, tabular numbers |
| `Kbd` | children | Same as the `.kbd` utility |
| `Divider` | `vertical` · children (centred label) | |
| `Tooltip` | `content` · `side` top / bottom · `align` center / start / end · `delay` | Wraps one focusable child. Opens on hover (delay) and focus, Esc closes |
| `Avatar` | `src` · `name` · `size` sm 24 / md 32 / lg 40 · `online` | Google photo, or the initial on one of 6 warm tones picked by hashing the name (`toneIndex`), so a person always gets the same colour |
| `Menu` | `trigger(props)` · `items` · `label` · `variant` menu / listbox · `footer` · `side` bottom / top / right · `align` start / end · `matchWidth` | Popover menu on the browser Popover API: top layer (nothing can clip it), Esc and click-outside close it, focus returns to the trigger. Items: `label`, `icon`, `description`, `shortcut`, `danger`, `disabled`, `checked` (-> `menuitemradio`), `closeOnSelect`, `onSelect(el)`; `{type:"separator"}`, `{type:"label"}`. Arrow keys, Home / End, typeahead (letters jump to the next item that starts with them), Tab closes. `variant="listbox"` is for a single choice: items become `option` with `aria-selected`, the trigger gets `aria-haspopup="listbox"`. `footer` is a note inside the popover (`aria-describedby`). Motion: grows out of the trigger (`transform-origin` from the trigger position), `scale(.96)` to 1 plus fade, 160ms `--ease-out`, exit 100ms; the first 6 items stagger 20ms; reduced motion is a plain fade. Radius `--r-lg`, items `--r-md`, `--shadow-pop` |
| `Segmented` | `label` · `options` · `value` · `onChange` · `size` md / sm | `radiogroup` with a sliding pill (transform, 220ms) for any number of options. Arrow keys, Home / End |
| `useToast().toast` | `message` · `action {label, onClick}` · `duration` (5000) · `onClose(reason)` | Bottom-left, `role="status"` inside a labelled region. The timer pauses on hover / focus. `reason` is `timeout`, `dismiss` or `action` |

Class names are prefixed `ui-` (the legacy stylesheet already uses `.chip`, `.tabs`, `.primary`).
Icons: only through `<Icon name="..." />` (Lucide). Never import `lucide-react` in a screen, never emoji. See Icons.

## Brand

**Meaning:** "a conversation that remembers". A speech-bubble outline with one solid dot inside, slightly off-centre.

### Mark
- Drawn on a 24x24 grid. Rounded-square bubble outline: **stroke 1.75, corner radius 6, small tail at the bottom-left**, round caps and joins. One solid dot (r = 2) at (13.25, 10.25).
- Outline = `currentColor` (so it is `--text` on paper and flips in dark mode). Dot = `var(--accent)`. Nothing else is coloured.
- Files: `assets/brand/logo-mark.svg` (the dot reads `var(--accent, #B63D1A)`), React `<LogoMark size live intro />`.

### Wordmark and lockup
- Wordmark: **"Conversational"** in Instrument Serif 20px (`--fs-wordmark`), letter-spacing -0.01em, followed by **"AI"** in Geist Mono 10px (`--fs-tag`) uppercase inside a 1px `--border-strong` tag (radius `--r-xs` 4, padding 1px 5px), aligned to the text baseline.
- Lockup = mark + wordmark, **8px gap** at the 20px size (it scales as 0.4em). The mark is 1.2em (24px).
- Variants (`<Lockup variant size />`):
  - **full** (`size` md 20px, lg 28px): sidebar header, login page.
  - **mark** (mark only): collapsed sidebar rail, mobile top bar, favicon.
- `assets/brand/logo-lockup.svg` has the text **converted to outlines** (from Instrument Serif and Geist Mono) so it renders without the fonts. It must be regenerated if the wordmark text, font or sizes change. It carries its own light and dark colours through an internal `prefers-color-scheme` query.

### Clear space and minimum size
- **Clear space:** at least 8px on every side of the 24px mark (one third of the mark height), scaling with size. Nothing (text, edges, other icons) enters that zone. In the sidebar header the lockup sits 14px from the edges, which satisfies it.
- **Minimum size:** mark-only **16px** (below this the dot and the tail blur; the favicon uses a cropped, tighter version). Full lockup: **20px wordmark** (164px wide, 24px tall). Under 160px of available width use mark-only.
- Always use the shipped SVG or the components. Never redraw, stretch, rotate (apart from the hover wiggle), outline-recolour, add a gradient, glow or shadow, change the stroke weight, or place the lockup on an `--accent` surface.

### Logo motion (all in `brand.css`, transform and opacity only)
| Moment | Behaviour |
|---|---|
| First app load (`intro`) | Dot scales 0 -> 1.15 -> 1, 500ms, 150ms delay, `--ease-out`. Plays once per page load (login page, or the sidebar if the app opens already signed in) |
| Generating (`live`, sidebar logo) | Dot "breathes": scale 1 -> 1.25 -> 1 and opacity .7 -> 1, 1.2s `--ease-in-out`, infinite. Driven by the global `useGenerating()` flag, which `Chat` sets while a reply streams |
| Reply ends | The loop finishes its current breath, then opacity eases back to rest (200ms), so it never snaps |
| Hover on the lockup | The bubble tail wiggles 6deg once, 300ms |
| `prefers-reduced-motion` | No loops, no intro, no wiggle. The live logo's dot is neutral (`currentColor`) at rest and only changes to `--accent` while generating |

### Favicon, meta, manifest
| Item | File / tag |
|---|---|
| Favicon | `favicon.svg` (internal `prefers-color-scheme` flips outline and dot), `favicon.ico` 32px fallback |
| Apple touch icon | `apple-touch-icon.png` 180px: paper background, ink outline, accent dot |
| Manifest | `manifest.webmanifest` with 192 and 512 PNGs |
| Theme colour | `<meta name="theme-color">` for light (`#F6F4EF`) and dark (`#141311`) via the `media` attribute |
| Open Graph | `og-image.png` 1200x630: the lockup on a solid paper background (no gradient). `og:image` is a relative path: set the absolute URL once the site has a domain |
| Document title | `{chat title} - Conversational AI` while a chat is open, otherwise `Conversational AI` |

Hex values appear in these non-CSS files (SVG assets, `index.html` meta tags, the manifest) because they cannot read CSS variables. They are copies of `--bg`, `--text`, `--accent`, `--border-strong` in `tokens.css`: change them together.

## Icons

- Library: **Lucide**, used only through the `<Icon name />` wrapper so size and stroke stay consistent. Dense UI **16px**, top bars **18px** (`size="bar"`), `strokeWidth` **1.5**, colour `currentColor`. Muted (`--muted`) by default, `--text` on hover (inside `IconButton`).
- Icon-only controls are always an `IconButton` with a `label`. Rows inside scroll containers use the native `title` for the hint, because `Tooltip` is absolutely positioned and gets clipped by `overflow`.
- Toggling icons use `IconSwap`: 140ms crossfade plus a 4px move and a small rotate (Copy <-> Check, Sun <-> Moon).
- The AI never gets a robot icon: use `AiAvatar` (filled circle, persona initial).

| Meaning | `name` | Lucide |
|---|---|---|
| pin / unpin | `pin` / `unpin` | Pin / PinOff |
| archive | `archive` | Archive |
| delete | `delete` | Trash2 |
| sidebar toggle | `menu` | PanelLeft |
| export | `export` | Download |
| memory panel | `memory` | PanelRight |
| search | `search` | Search |
| send | `send` | ArrowUp |
| stop | `stop` | Square (filled) |
| copy / copied | `copy` / `check` | Copy / Check |
| regenerate | `regenerate` | RotateCw |
| thumbs | `thumbUp` / `thumbDown` | ThumbsUp / ThumbsDown |
| more | `more` | Ellipsis |
| settings | `settings` | Settings2 |
| theme | `sun` / `moon` / `monitor` | Sun / Moon / Monitor |
| log out | `logout` | LogOut |
| new / dismiss | `plus` / `close` | Plus / X |
| show / hide password | `eye` / `eyeOff` | Eye / EyeOff |
| inline error / notice | `alert` | CircleAlert |
| caps lock | `capsLock` | ArrowBigUpDash |

Not every name is used by a screen yet (copy, regenerate, thumbs, more, settings, theme, stop have no feature in the app today). They are ready for the screen redesign.

## Theme

**Model.** `preference` is what the user picked: `light`, `dark` or `system`. `resolved` is what is shown (`light` or `dark`). A manual choice always beats the OS; `system` follows the OS and updates live when it changes.

| Item | Rule |
|---|---|
| Storage | `localStorage` key **`theme`** (`light` / `dark` / `system`), always inside try/catch (blocked storage falls back to `system`). The old `cai_theme` key is still read if `theme` is missing |
| Applied as | `<html data-theme>` and `<html style="color-scheme">`, then `<meta name="theme-color">` (both tags) from the `--bg` token |
| No flash | A tiny blocking `<script>` in `<head>` sets the three things above before CSS can paint, plus a critical `html` background (`:where()`, specificity 0, so `base.css` takes over). Keep it in step with `resolve.js` |
| State | `ThemeProvider` / `useTheme()` returns `{ preference, resolved, setPreference(pref, origin), cycle(origin) }` |
| Canvas | Canvas code must read colours with `readToken("--name")` at draw time and redraw when `useTheme().resolved` changes. Never cache a colour across themes. (No canvas exists in the app today: the graph is a list) |

**Controls.** `ThemeToggle` (sidebar footer and top bar): cycles Light -> Dark -> System, icon Sun / Moon / Monitor with a 160ms rotate + fade, tooltip and label "Theme: Dark". `ThemeSegmented` (Settings): `role="radiogroup"`, `aria-checked`, roving `tabindex`, ArrowLeft / ArrowRight (and Up / Down, Home, End) move and apply the selection; a pill slides with `transform: translateX` over 220ms `--ease-out`; each option has a swatch drawn with that theme's own tokens (a nested `data-theme` re-scopes them).

**Transition.** On change the code calls `document.startViewTransition(commit)`. JS sets `--vt-x`, `--vt-y` (centre of the clicked control) and `--vt-r` (`Math.hypot` to the farthest viewport corner). `::view-transition-new(root)` animates `clip-path` from `circle(0 at X Y)` to `circle(R at X Y)` for 520ms `--ease-out`; `::view-transition-old(root)` has `animation: none`; both use `mix-blend-mode: normal`. The reveal always grows from the click, for light -> dark and dark -> light alike.

**Fallbacks.**

| Case | Behaviour |
|---|---|
| `document.startViewTransition` missing | Instant switch |
| `prefers-reduced-motion: reduce` | Instant switch (the reveal never runs) |
| OS theme changed while in System mode | Instant switch (there is no click to reveal from) |
| Resolved theme does not change (System -> Dark on a dark OS) | State changes, no reveal |
| Instant path | `html.theme-switching` sets `transition: none` on every element, the new theme is applied, a reflow is forced, and the class is removed on the next frame. Nothing tweens between palettes |

Hover transitions list exact properties (`background-color`, `border-color`, `color`, `opacity`, `transform`): never `all`.

Browser support (from my knowledge, not tested outside Chromium): same-document View Transitions run in Chrome / Edge 111+, Safari 18+ and Firefox 144+. Older versions take the instant path. Only Chrome was exercised here.

**Component audit** (both themes, 1440px and 390px; sidebar, message bubbles, memory panel tabs, Settings dialog, login, sign up, styleguide). A script measured the contrast of every visible text node and placeholder (502 checks in the app, 285 in the styleguide): **0 failures** after these fixes:

| Found | Fix |
|---|---|
| Light: the secondary line of the active chat row (`muted` on the accent tint) was 4.45:1 | `.conv.active .conv-meta` uses `--text-2` |
| Both: legacy form fields had a 1.2:1 border (needs 3:1) | Legacy fields use `--control-border` |
| Both: the editable chat title showed a border it should not have (specificity side effect of the earlier `:not()` scoping) | `.topbar .title-input` is borderless until hover |
| Dark: the assistant bubble (`--sunken`, darker than the page) nearly vanished | In dark it uses `--raised` |

Also checked: selection colours (readable in both), scrollbars (`--border-strong` via `scrollbar-color`), placeholders (`--muted`, passes), autofill (forced onto `--surface` / `--raised` in `base.css`), native controls (`color-scheme` follows the theme), modal scrim (`--scrim` per theme). The app has no code blocks, graph canvas, skeletons or toasts yet: when they are added they must use tokens only, and canvas code must use `readToken()` and redraw on `useTheme().resolved`.

**Tests.** `npm test` (Vitest: the resolver, 13 cases) and `npm run test:e2e` (Playwright, 10 checks). Playwright uses its own Chromium; to use an installed Chrome run `CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:e2e`. The flash checks block all CSS and JS and assert the first paint is already the right colour (dark for a stored `dark` even when the OS is light, light for a stored `light`).

## Login / Sign up

Two columns >= 960px (`1fr 1fr`, full height, no card): form on `--bg`, content column max 380px and vertically centred, lockup top-left, a muted 12px legal line bottom-left. Right: a `--sunken` panel with a 1px left border, 4% SVG noise (`feTurbulence`, no gradient) and a live preview. Below 960px: one column, 24px padding plus safe-area insets, the preview is not mounted at all.

| Part | Rule |
|---|---|
| Title | `.display` 40px (28px mobile). Log in: "Welcome back." Sign up: "Let us get to know each other." Both texts stay mounted and crossfade (180ms) |
| Tabs | `role="tablist"`, arrows / Home / End, pill moves with `translateX` over 240ms (`--ease-spring`) |
| Fields | Label above (13px, `--text-2`), inputs 40px, radius 10, border `--control-border` (hover `--text-2`), focus = accent border + 3px ring at 15% alpha. Hover uses `--text-2`, not `--border-strong`, because `--border-strong` is only 1.6:1 and a control boundary needs 3:1 |
| Name | Only on sign up. `Collapse`: `grid-template-rows` 0fr -> 1fr plus opacity, 260ms. Closed = `inert` (no tab stop, hidden from assistive tech) |
| Password | Eye (icon crossfade), caps-lock hint, on sign up a 4-segment strength meter (`scaleX` 160ms, 40ms stagger). Levels: 1 danger, 2 warn, 3 and 4 success. The meter is a hint, the server rule (>= 8 characters) is what gates sign-up |
| Errors | Under the field, `--danger` plus an icon, `aria-live="polite"`, `aria-invalid` on the control. Failed submit shakes the form (+-6px, 3 cycles, 320ms, off under reduced motion). Server messages are mapped: "already exists" -> email, "Incorrect" -> password, network failure and the rest -> a form-level message |
| Primary button | 44px. idle -> loading (label slides up and out, 16px SVG spinner slides in, width unchanged, disabled) -> success (check draws itself, `stroke-dashoffset` 300ms) -> screen fades (220ms) -> the app swaps. The sign-in is deferred (`auth.jsx` `{ defer: true }` returns a `commit()`), the API calls are unchanged |
| Google | Our outline button with the multicolour G (`--google-*` tokens, brand-mandated, the only exception to the one-accent rule) laid over Google's real, invisible sign-in button, so the ID-token flow and the backend are unchanged. Hidden unless `VITE_GOOGLE_CLIENT_ID` is set |
| Entrance | `.rise`: fade-up 12px, 500ms, 60ms step in DOM order (logo, title, subtitle, tabs, fields, button, divider, Google, footer). The right panel fades in at 400ms |
| Preview | A pure function of one clock (`PreviewPanel.jsx`): user message types, AI reply streams word by word, two entity chips pop, five nodes and five edges draw (`stroke-dashoffset` 600ms each), fade out at 13s, loop at 14s. The clock stops while the tab is hidden. Reduced motion: the static final frame, no timers. `aria-hidden` and `inert` (it is decoration) |
| Not built | "Forgot password?" (the backend has no reset endpoint). The Terms and Privacy Policy text is plain text: there are no such pages yet |

Gotcha: `legacy.css` still has `button:not([class*="ui-"])` and `.ui-btn:disabled` rules. New login rules that must beat them are written as `.login .x` (specificity), and `login.css` is loaded after `primitives.css`.

## App shell

`src/shell/`. One CSS grid on `100dvh`: `[sidebar][main][memory]`. Panels are separated by **1px hairlines** (`--border`), never gaps, shadows, floating boxes or cards. Surfaces: sidebar `--sunken`, main `--bg`, memory `--surface`. Main content is centred: messages max 720px, horizontal padding `--gutter`.

| Breakpoint | Layout |
|---|---|
| >= 1200px | Three columns. Sidebar and memory are resizable and collapsible |
| 720-1199px | Sidebar is a column; **memory is a sheet** from the right (`translateX`, 320ms) over a `--scrim-sheet` scrim |
| < 720px | Sidebar is a **left drawer** (`min(86vw, 320px)`); memory is a sheet (`min(92vw, 400px)`); sticky 52px top bar: menu, chat title, actions |

Size rules: sidebar 280 default (232 to 360), memory 340 default (280 to 480). The chat column never gets narrower than 360px while resizing (the maximum shrinks to keep it).

| Behaviour | How |
|---|---|
| Resize | 6px invisible handle on each inner edge, `cursor: col-resize`, a 2px accent line on hover, drag and focus. Pointer events with `setPointerCapture`. `role="separator"`, arrows step 16px, Home / End = min / max, Enter and double-click reset. Hidden on touch |
| Collapse | `grid-template-columns` animates over `--dur-3` (instant under reduced motion); inner content fades (opacity, 140ms). The inner wrapper has a **fixed width**, so text never reflows mid-animation. Sidebar collapses to a 56px rail: mark, new chat, search (expands and focuses the box), avatar (expands) |
| Shortcuts | `Cmd/Ctrl+B` sidebar (collapse, or open / close the drawer), `Cmd/Ctrl+.` memory (collapse, or open / close the sheet) |
| Drawer and sheet | Focus moves in, Tab is trapped, Esc / scrim click / swipe closes, focus returns to the opener. While open, the chat column (and an inline sidebar) is `inert` + `aria-hidden`; a closed panel is `inert` too. Swipe: the panel follows the finger (`--drag`), then snaps by distance (> 35%) or velocity (> 0.5 px/ms). Reduced motion: fade instead of slide |
| Keyboard on iOS | `useVisualViewport` keeps `--app-h` / `--vv-top` equal to the visual viewport (skipped while pinch-zoomed), so the composer rides above the keyboard. Safe-area insets pad the top bar, composer and drawers. The textarea is 16px on small screens (no zoom on focus) |
| Landmarks | `<nav aria-label="Chats">`, `<main id="main">`, `<aside aria-label="Memory">`, skip link "Skip to message box" |
| Chat switch | The message pane crossfades (120ms out, 180ms in, translateY 6px); a skeleton shows if the data is late; each chat's scroll position is restored (kept per chat id in memory); a chat opened for the first time starts at the bottom. A newer click cancels an older load |

Persisted keys (`localStorage`): `shell:sidebar-w`, `shell:memory-w` (px), `shell:sidebar-collapsed`, `shell:memory-open` (`1` / `0`). The sheet and the drawer are never persisted (they always start closed).

### Skeleton rules

- Solid `--skeleton` tone, `--r-sm` (blocks that stand for a bubble use `--r-lg`). **No shimmer gradient.** The only motion is an opacity pulse (`sk-pulse`, 1.4s); under reduced motion it is static.
- Shape them like the content they replace (chat rows: a 13px title bar plus a 10px meta bar; messages: bubbles). Same spacing, so nothing jumps when data arrives.
- The first paint is the real shell with skeleton content (`ShellSkeleton` while the session is restored; the chat list and the memory panel show their own).
- When data arrives the content fades in (`.fade-in`, opacity 200ms). Sidebar rows stagger by 30ms, **first 10 rows only** (`.stagger-in` with `--i`).

Gotcha: screen stylesheets (`shell.css`, `login.css`) are imported in `main.jsx` AFTER `legacy.css` and `primitives.css`. Imported from a component they would load first and lose equal-specificity fights.

## Sidebar and command palette

`src/sidebar/`. Surface `--sunken`, content column 232-360px (default 280). Nothing here uses a shadow at rest; only floating layers (menus, hint, palette, toasts) use `--shadow-pop`.

**Header.** Lockup (mark only in the 56px rail) and a collapse button. Under it **New chat**: 36px, accent fill, Plus + label and a `Kbd` with the real shortcut (`Cmd/Ctrl+Shift+O`). A 36px arrow button beside it opens a popover with the persona and the memory type **for new chats** (the same persona picker also sits in the chat top bar, for the open chat). There are no dropdowns in the sidebar. Below: a search field that is really a button (opens the command palette, `Cmd/Ctrl+K`), then a `Segmented` Chats / Archived.

**List.** Groups Pinned, Today, Yesterday, Previous 7 days, Older (calendar days, local time; the Archived view has no Pinned group). Group labels are sticky, 28px, `--font-mono` 11px uppercase muted, background `--sunken`. A row is a `<li>` with a full-width `<button>` (`aria-current` on the open chat) plus action buttons beside it, never inside it.

| Part | Rule |
|---|---|
| Row | 36px, radius 8, padding 0 10px, 2px gap. Title 14px on one line, cut by a 24px **mask fade**, never an ellipsis (a functional mask, not a decorative gradient) |
| Secondary line | `entity · 4 msgs` is not in the row. It shows in a hover / focus hint (top layer, 500ms delay) with the full title, and as screen-reader text |
| Streaming | 6px `--accent` dot before the title while that chat replies (opacity pulse, static under reduced motion) |
| Selected | Marker element inside the row: `--raised` surface plus a 2px accent bar. It **slides between rows** (320ms, `--ease-spring`, transform only, FLIP) |
| Hover | `--row-hover` background, 120ms |
| Actions | Pin / Unpin button and a More menu (Rename, Pin / Unpin, Archive / Unarchive, Export, Delete in `--danger`). They fade and slide in 6px over 140ms on hover, focus-within or while the menu is open, and the title makes room for them. On touch the More button is always visible |
| Rename | Inline input in the row. Enter saves, Esc cancels, blur saves, focus returns to the row |
| Pin | Waits for the server, reloads once, and the row moves to Pinned with a 200ms transform animation (FLIP, keyed by chat id) |
| Archive | Row collapses (`grid-template-rows` 1fr to 0fr plus opacity, 240ms), the request is sent at once, toast "Chat archived" with Undo (Undo sends the reverse request) |
| Delete | No confirm. Row collapses, toast "Chat deleted" with Undo for 5s. **The real DELETE is sent only when the toast ends** (timeout or dismiss). Undo expands the row again. Logging out sends pending deletes first |
| Keyboard | Up / Down move between rows; Tab reaches a row's actions |

**Scroll area.** Thin scrollbar visible on hover, `overscroll-behavior: contain`, and edge-fade masks (`data-fade` top / bottom / both) only in a direction that has more content. The top fade starts below the 28px sticky label so the label stays solid.

**Empty states.** No chats: 120px stroke line art plus "No chats yet. Start one above." Archived empty: "Nothing archived". A palette search with no match: "No chats match your search" plus a Clear button.

**Footer.** The whole user block (32px avatar, name 13px medium, email 12px muted, both truncated) opens an account menu **upward**: Settings, Theme (Light / Dark / System radios, with the circular reveal from the clicked item), Keyboard shortcuts, Log out. There is no standalone Log out button.

**Command palette.** Native modal `<dialog>` (top layer, inert page, focus trap). Scrim `--scrim-sheet` fades in over 150ms; the panel is 560px, radius `--r-lg`, `--raised`, `--shadow-pop`, enters with `scale(.98)` + `translateY(8px)` over 200ms and leaves in 120ms (what the user picked runs after it has closed, so focus restore cannot steal focus from a dialog it opens). `role="combobox"` input with a `listbox`; sections Chats (title, group and time, matched text in `--accent-soft`), Actions, Personas, Memory types. Arrow keys move, Enter runs, Esc closes, the first result is always selected, results do not stagger. Chat search is debounced 150ms and goes to the backend, which matches **titles only** (there is no message-content search, so no snippets). Archived chats are included. With the palette closed it shows the 5 most recent chats. Personas and memory types change the open chat, or the defaults for new chats when none is open (the row says which).

Reduced motion: no slides, no collapse animation (opacity only), no FLIP, static streaming dot.

## Chat top bar and popovers

`src/topbar/`. 52px (plus the top safe-area inset), `--bg`, **no border at rest**: a 1px `--border` hairline (`::after`) fades in (opacity, `--dur-2`) once the message list has scrolled more than 8px.

Left to right: sidebar toggle (only while the sidebar is collapsed, or on mobile where it is the drawer opener), title, then on the right persona pill, memory-type pill, Export, memory panel toggle. Theme is not in the bar any more (account menu and Settings).

| Part | Rule |
|---|---|
| Title | Click to edit in place; the input has the title's own typography (16px / 600) and is as wide as its text (hidden mirror in the same grid cell). Enter saves, Esc reverts, blur saves, an empty title reverts. After a save a check fades in and out (800ms). The AI naming a "New Conversation" types the title in, 30ms per character, with a caret that disappears when done (instant under reduced motion). Long titles truncate with an ellipsis; the tooltip shows the full title only when it is cut off |
| Persona pill | 28px, radius 8, hairline border, hover `--sunken`. 16px avatar (initial, colour from the persona name via `--avatar-1..6`), name 13px, chevron. Opens a `listbox`: avatar, name, the persona's one-line `personality`, a check on the selected one. Typeahead and arrow keys, Esc closes and focus returns to the pill |
| Memory-type pill | Same pill, with an icon per type (Buffer layers, Summary align-left, Entity users, Knowledge graph share-2). `listbox` of 4 rows with a one-line explanation each. The popover says "Applies from your next message." and a toast confirms the change. While the switch runs the pill shows a spinner (`aria-busy`) and is disabled |
| Export | Ghost button with icon and label opening a menu: Markdown, JSON, Plain text. A toast names the file ("Exported Trip_notes.md") |
| Memory toggle | Icon button, `aria-pressed`; pressed = `--sunken` background. Tooltip "Hide memory (Cmd+.)" / "Show memory (Cmd+.)" |
| Narrow | Under 900px of window width, or when the main column is under 620px, the two pills merge into one "Chat settings" icon button whose menu holds both choices (persona radios, memory radios, the note). Under 640px of column Export loses its label |
| Memory panel | Its memory-type picker is the same listbox, full width (it replaced the native `<select>`) |

States on every control: hover `--sunken`, active (a press scales to .98 over 80ms), `:focus-visible` ring, disabled (opacity .5, no pointer events), loading (spinner).

**Tooltips.** 400ms open delay, but a tooltip opened within 300ms of another one closing opens at once (skip-delay group); 120ms fade; keyboard focus shows it at once; never on touch (`@media (hover: none)` hides it, and hover does not start the timer). Empty `content` turns it off.

## Messages (`src/messages/`)

**Layout.** One centred column, max 720px, fluid gutter. 28px between turns, 12px between the parts of a turn. User turn: right-aligned, `--sunken` background, `--text`, padding `10px 14px`, radius `16px 16px 6px 16px`, max-width 85%, **not** accent coloured. AI turn: **no bubble, no background**, full column width, 16px / 1.65. A 20px initial avatar and the persona name (12px, muted) sit above the first line only; the time (12px, muted) shows on hover. There is no "You" label. Turns more than 8 from the end use `content-visibility: auto` + `contain-intrinsic-size`.

**Markdown** (react-markdown + remark-gfm + rehype-sanitize; **all HTML is stripped**, the sanitiser runs before our own plugin). h1-h3 are Geist semibold at 1.4 / 1.2 / 1.1em (never serif). Lists: 8px gaps, `--accent` markers. Blockquote: 2px `--border-strong` rule, muted. Tables: full width, scroll sideways (and up/down past 480px) inside a focusable region, sticky header, hairline rows, no zebra. Links: `--accent`, 1px underline at 3px offset (2px on hover), open in a new tab with `noopener noreferrer`. Inline code: mono .9em on `--sunken`, radius 6, padding `1px 6px`. Images: max-width 100%, radius 10, lazy. GFM task lists show a real 16px checkbox and no bullet.

**Streaming-safe.** `repair.js` closes an open code fence, half a link and an open `` ` `` / `**` / `~~` on the last line before each render. `splitBlocks` cuts the text at blank lines outside fences (lists stay in one block); each block is memoised, so only the last block re-renders per frame. Tokens are collected and shown **once per animation frame**.

**Streaming look.** Before the first token: three 5px dots wave beside the avatar (`translateY -3px`, 1s, 120ms stagger). New text is wrapped in `span.tk` and fades in (opacity, 120ms); older text is never touched. A 7px `--accent` dot trails the last character and pulses (it echoes the logo dot); it leaves with a 160ms scale-out when the reply ends. Code blocks and tables are stable while they stream (`transition: none` on the code body, Copy disabled).

**Code blocks.** Radius 12, 1px `--border`, `--sunken`. 36px header: language (mono 12px, muted), **Wrap** toggle, **Copy** (icon crossfades to Check and the label reads "Copied" for 1.8s; `navigator.clipboard` with an `execCommand` fallback; disabled while streaming). More than 24 lines collapse to 16 behind a "Show more" bar; the collapse animates `grid-template-rows` between two pixel values. No line numbers. Highlighting is Shiki (`github-light-high-contrast` / `github-dark-high-contrast`, languages loaded lazily); each token carries `--shiki-light` and `--shiki-dark` and `[data-theme]` picks one. **Shiki's token colours come from the theme, not from our tokens** (the one place hex-derived colours enter the page; they were chosen from high-contrast themes so they pass 4.5:1 on `--sunken`).

**Actions.** Under each AI reply: Copy, Regenerate (latest reply only), ThumbsUp, ThumbsDown, More (Copy as Markdown / plain text); 28px icon buttons, muted. They fade in on hover or focus-within (140ms); always visible on the latest reply and on touch. User turns show Copy and Edit on hover. Thumbs toggle with a scale pop (1 → 1.2 → 1, 220ms spring). **Regenerate** sends the last prompt again as a new turn (the backend cannot drop one message). **Edit** moves the text into the message box. **Thumbs are stored in `localStorage` only** (`fb:<message id>`): there is no backend endpoint.

**Autoscroll.** The list follows the stream only while the user is within 80px of the bottom. Wheel-up, touch, arrow/page keys or any upward scroll release it at once; a floating **New messages** pill (ArrowDown) appears at the bottom centre and scrolls smoothly back down. A `ResizeObserver` follows height changes. Sending always scrolls to the bottom.

**Errors.** A failed turn shows a bordered `--danger-soft` block (`role="alert"`) with the message and a **Retry** button, under the user message that failed; nothing is saved to history. Errors are never silent.

**A11y.** The list is `role="log"` with `aria-live="off"` and `aria-busy` while streaming; one polite "Reply finished" status is announced when a reply ends (cleared after 2.5s). Every turn has an accessible label.

## Composer and token meter (`src/composer/`)

**Box.** Floats at the bottom of the main column: max-width 720px, centred, 16px from the bottom (+ safe-area inset), `--raised`, 1px `--border`, radius 16, `--shadow-pop`, padding `12px 12px 8px`. The message list scrolls **under** it: the list gets `padding-bottom: var(--composer-h)` (the box reports its height with a `ResizeObserver`) and a solid edge-fade **mask** on its bottom, so text fades out before it reaches the box. Focus: border `--accent` at 45% and a 3px `--accent` ring at 12% (160ms).

**Textarea.** Borderless, 16px / 1.5 (16px stops the iOS zoom). Grows from 1 to 8 lines (`field-sizing: content`; where unsupported a `requestAnimationFrame` measure of `scrollHeight`), then scrolls. The placeholder is a real element (`Message {persona}…`) that crossfades when the persona changes. **Enter sends, Shift+Enter adds a line**, Enter while an IME is composing (`isComposing` / keyCode 229) does nothing, Esc blurs. Drafts are kept per chat in `localStorage` (`draft:<chat id>`, `draft:new` on the welcome screen) and cleared on send.

**Send / Stop.** One 32px circle at the bottom right. Send = `--accent` fill, ArrowUp. Disabled (empty or over the limit) = `--sunken` fill, muted icon, no hover. Press = `scale(.94)`. While a reply streams it morphs into **Stop** (`--text` fill, filled Square): the two fills and icons crossfade, with a 90deg rotation, over 180ms. Stop aborts the request and **keeps the partial reply**: the backend saves what was already streamed (`save_partial_turn`, no memory update) and the page waits for it; stopped before the first word, nothing is kept and the text comes back into the box. Sending does a one-frame press: the box compresses `scaleY(.985 -> 1)` in 160ms.

**Token meter** (footer row, left). A 20px ring (`stroke-dasharray` = used / limit; track `--border`, progress `--text-2`) and `228 / 4,000` in Geist Mono 12px, muted, tabular. Below 70% neutral; from 70% `--warn`; above 90% `--danger`; each time it crosses a threshold the ring pulses once (`scale 1 -> 1.12 -> 1`, 400ms; never on load or when another chat opens). The digits roll (`translateY`, 140ms) when the number changes. Hover or focus shows what the numbers mean and what happens at the limit, **per memory type** (summary: summarised; entity / kg: older messages are left out but facts / relationships stay; buffer: middle messages are left out). `role="progressbar"` with `aria-valuenow` / `aria-valuemax`; a separate polite status announces only the 70% and 90% crossings. On phones the numbers are hidden below 30% (ring only).
The ring is drawn by changing `stroke-dasharray` **without a transition** (animating it is outside the allowed properties), so it moves in steps, not smoothly.

**Over the limit.** The draft is estimated at ~4 characters per token. If `used + draft` would exceed the budget, Send disables, the meter turns `--danger` and reads `Over limit by N`, and the number shakes (`translateX 4px` x3, 300ms) once when it first goes over.

**Hint row.** `Enter to send` and `Shift+Enter for new line` (Kbd, 12px, muted) sit next to Send. Hidden on touch and in narrow boxes (the second hint under 560px, both under 400px), and they fade out after the first successful send of the session (`sessionStorage` key `cai_sent`).

**Empty -> chat.** With no chat open the box sits centred under the greeting (the four memory types are below it). The first send creates the chat with the current persona and memory type, then sends into it. The box travels to the bottom with a FLIP animation (`transform` only, soft spring, 560ms) while the greeting and cards fade out (200ms). Reduced motion: no travel, a 120ms fade.

**A11y.** The textarea has an `aria-label` (`Message {persona}`); Send / Stop have labels and `aria-busy` while streaming; the box is `aria-busy` too.

## Empty state (`src/welcome/`)

No chat open: a column (max 640px) slightly above true centre. Greeting in Instrument Serif 40px (32px on mobile): `Good morning / afternoon / evening, {first name}.` (05-11 / 12-16 / otherwise, user's local time), name in italic, no emoji. Muted 16px line `Pick up a thread, or start something new.`, then the real composer, then 3 suggestion chips (radius 8, hairline, 13px) for the selected persona (`welcome/helpers.js`; unknown personas get a generic set). A chip fills the box and focuses it, never sends.

**Memory cards.** Label `How should I remember this chat?` (11px mono uppercase), 2x2 grid (1 column under 600px), a `radiogroup` of Buffer / Summary / Entity / Knowledge graph: 1px border, radius 12, padding 16, no shadow, a 56px inline SVG (stroke 1.5, `currentColor`, ONE accent element), title 14px medium, sentence 13px muted. Selection = ONE ring (1.5px `--accent` + check badge) that slides between cards (transform only, 320ms spring; its size is set, not animated). It writes the same `newMemory` state as the sidebar "New chat" menu, so both stay in sync; the top-bar pill takes it after the chat is created. Arrow keys move the selection. Illustrations rest in their final state and play on hover and once when first scrolled into view: Buffer = lines slide up inside the (accent) window, Summary = five lines collapse (scaleX) then restore, Entity = chips pop in (scale .6 -> 1), Knowledge graph = edges draw in (500ms, 120ms stagger).
**Deviation:** the graph edges draw with `transform: scaleX` (each edge is a line along +x inside a rotated `<g>`), not `stroke-dashoffset`, because rule 5 forbids animating anything but transform / opacity / clip-path / grid-template-rows. Same look.

**Recent chats.** Up to 3 non-archived chats (newest first) under `Continue where you left off`; nothing is rendered when there are none.

**Entrance (first load of the page only, < 1.2s).** Words rise out of overflow masks (520ms, 60ms stagger) > subtitle fades (380ms) > box rises 16px (460ms, 400ms long) > chips (560ms, 40ms step) > cards (640ms, 50ms step). Reduced motion: everything shows at once. Leaving (first send): the three blocks fade and rise 12px in 200ms while the box travels down (FLIP, see Composer).

**First-run hint.** `Memory lives here.` with a close button under the memory toggle in the top bar; it appears once a chat is open (the toggle does not exist on the empty screen), and is dismissed by the close button or by using the toggle. Stored in `localStorage` key `cai_memory_hint`.

## Memory panel and knowledge graph (`src/memory/`)

**Header.** "Memory" in `--font-display` 20px; the memory-type chip (icon + label, `--accent-soft` background, `--accent-hover` text) is also the picker trigger; the close button only shows when the panel is a sheet. Tabs are plain text tabs (Entities, Graph, Summary, plus Buffer for Buffer memory) with a 2px `--accent` bar that slides with `translateX` and `scaleX` (a 1px-wide element, never `width`), 240ms `--ease-spring`. Count badges on Entities and Graph. A tab the current memory type does not fill uses `--muted` (not opacity, so contrast holds), gets the tooltip "Not used by {Type} memory", and stays clickable. Opening a chat selects the tab its type fills.

**Entities.** Search + type filter chips (toggleable, with the type dot) on top; groups by raw type with sticky 28px labels (11px mono uppercase). A row is a 8px `--ent-N` dot, name 14px/500, description 13px clamped to 2 lines. Click expands it (`grid-template-rows` 0fr to 1fr, 240ms) to the full text, "mentioned N times", "updated 3m ago" and "Show in graph" (only when the name is a graph node). New or changed rows slide in and flash `--accent` at 12% (a `::before` whose opacity fades over 1.4s); removed rows collapse out. The raw type maps to one of the five colour slots in `helpers.js` (`bucketOf`).

**Graph.** `react-force-graph-2d` is a lazy chunk (about 84 kB gzip), loaded when the Graph tab first opens. Nodes: radius 5 to 12 by degree, `--ent-N` fill, 1.5px `--bg` ring. Labels only for hover, selection and neighbours, and for everything above zoom 1.4. Edges 1px `--border-strong` at 45%, 6px arrowheads, relation names only next to the node being looked at. Physics: charge -90, link distance 56, 60 warm-up ticks, 1.5s cooldown. New nodes appear beside a neighbour, grow in 400ms and send out one ring. Click selects (the rest dims to 25% over 160ms) and opens the details sheet inside the canvas; double-click fits the neighbourhood; click on empty space clears. Colours are read from CSS variables on every frame, so a theme change only needs a redraw. The canvas follows the box with a `ResizeObserver` and handles `devicePixelRatio`; the simulation and redraw pause when the tab, the panel or the document is hidden. Data is only handed to the engine again when the nodes or links really change. Full screen is rendered in a portal (the panel is transformed, which would trap a fixed element) and opens with a `clip-path` reveal; node positions survive the move. Reduced motion: 300 warm-up ticks, no cooldown, no grow-in, no dim fade.

**Node colours.** The backend only says "subject" or "object" for a node; the type comes from the entity with the same name (case-insensitive). A node with no entity is drawn in the "concept" colour.

**Summary.** `--font-display` 16px/1.6 straight on `--surface`, a mono meta row ("Updated 2 min ago, 148 tokens"). When the text changes the old copy fades out and the new one fades in (200ms); sentences that are new get an `--accent-soft` highlight that fades. "Earlier versions" is a disclosure: the pre-switch summary plus the texts this browser saw before (the backend keeps no summary history, so older versions are only those seen while the chat was open).

**Buffer.** One bar (a segment per kept message, sized by tokens), then the list. The window comes from `GET .../memory/buffer`, which runs the same smart middle-truncation as the chat, so it shows what the model sees. The message that drops next is marked with `--accent`.

**Cross-linking.** `store.js` holds the hovered name, the type filters and the graph names. A name known to memory gets a dotted underline in replies (`.ent-ref`, not inside code or links); hovering it lights its row and node, and hovering a row or node lights the name (`data-hot`).

**Motion and loading.** Content staggers in on open (`.mem-stagger`, 40ms step, `--i` capped at 8); tab changes slide 8px in the direction of the tab, 160ms. Skeleton rows appear only if loading takes more than 150ms.

## Motion system and scroll behaviour

Philosophy: motion explains change (where something came from, what changed, what is active). Quick, calm, never blocks input. UI 120-320ms, entrances up to 520ms, exits about 60% of the enter, never more than 8 staggered items. Only transform / opacity / clip-path / grid-template-rows animate.
There is no `motion` package and no `motion.ts`: the project is plain JS and uses CSS + the Web Animations API, so `src/motion.js` keeps the spring / easing constants and `src/motion.css` the keyframes and utilities. The check "draws" with `clip-path` (not `stroke-dashoffset`).

- **Message rows** reveal as they scroll in. Chromium 115+ / Safari 26+: CSS only, `animation-timeline: view()` with `animation-range: entry 0% entry 35%` (opacity 0 -> 1, translateY 14px -> 0), inside `@supports (animation-timeline: scroll()) and (animation-range: 0% 100%)`, and only when `<div class="messages" data-reveal="css">`. Elsewhere (Firefox): `data-reveal="io"`, an IntersectionObserver (threshold .15, rootMargin -40px) adds `.is-visible` once and unobserves. The hidden start state exists ONLY under `data-reveal`, so if neither mechanism runs, every row stays visible. New turns keep their own 240ms entrance (`data-new`).
- **Top-bar hairline**: opacity 0 -> 1 over the first 24px of list scroll. Plain `scroll(nearest)` cannot work because the bar is not inside the list, so the list publishes a named timeline (`scroll-timeline: --msgs`) and `<main>` scopes it (`timeline-scope`). Without support the 8px `data-scrolled` flag still drives it.
- **Edge fades**: the sidebar list and the memory panel set `data-fade="top | bottom | both | none"`, so a fade shows only in a direction that has more content. **Sticky group headers** (sidebar labels, memory entity labels) get a hairline once pinned (`data-stuck`, set by `useStuck`).
- **Jump to latest** pill: shows when the reader is more than 240px above the bottom (opacity + translateY 8px, 180ms), counts the turns that arrived since, scrolls smoothly (instantly under reduced motion). The memory tabs stagger on tab switch only (the body is re-created per tab), never on scroll.
- **Scroll feel**: native scrolling only (no Lenis, no scroll hijacking, no scroll-snap). Every inner scroller has `overscroll-behavior: contain`; `scrollbar-gutter: stable` on the list, sidebar and memory panel; thin scrollbars that brighten on hover; `scroll-padding` so anchored items clear sticky headers. Programmatic scrolls use `scrollBehavior()`.
- **Stick-to-bottom** (`messages/useAutoscroll.js`): follows the stream only within 80px of the bottom; wheel / touch / keys pause it; coming back resumes; a ResizeObserver handles code blocks and images. `overflow-anchor: none` on the list and manual anchoring instead: while the reader is not following, the first visible turn keeps its distance from the top when something above it resizes.
- **Micro-interactions**: press (primitives, 80ms), icon swap (`IconSwap`, 140ms), `Switch` (thumb springs by translateX), `Checkbox` (tick drawn with clip-path), tabs underline and segmented pill (slide), accordion and list add / remove (grid rows + fade; a new sidebar row opens 0fr -> 1fr), popover (origin scale), toast (spring-in), number roll (`Roll`), copy success (check swap), thumbs pop.
- **Safety**: `will-change` only while `data-animating` is set (`animateOnce`). A hidden tab (`html[data-hidden]`) and looping elements scrolled out of view (`data-offscreen`) pause their animations. `content-visibility: auto` on turns older than the last 8.
- **Reduced motion**: the OS setting and Settings > Reduce motion (`<html data-motion="reduced">`, saved in `localStorage` `cai_motion`, applied before first paint) behave the same: movement is removed, loops stop after one pass, short opacity fades (<= 120ms) remain. The override works by collapsing every animation / transition duration to 1ms; the opacity-only fades are kept for the utilities in `motion.css`, rows and the toast.

## Skeletons, toasts, Settings, status pages

**Skeletons** (`shell/Skeleton.jsx`, hook `useSkeleton` in `src/hooks.js`): flat `--skeleton` blocks (radius 6, `--sunken`; `--border` in dark; `--border-strong` inside the sidebar), opacity pulse 1 -> .55 over 1.6s. A skeleton shows only after loading lasts 150ms and then stays at least 300ms; content fades in over 160ms. Shapes: chat row (62% bar + dot), message turn (circle + 92/78/54% lines), entity row (dot + 2 lines), summary (5 lines), graph (120px circle outline + 3 dots). The skeleton-to-content swap is "skeleton removed, content fades in", not a true overlap crossfade. No full-screen spinners; button spinners are 16px.

**Toasts** (`toast/`): own implementation. 360px, bottom-right 24px (top-centre on phones), `--raised`, 1px border, radius 12, `--shadow-pop`. 4s (6s with an action); errors stay until closed; pause on hover, focus and hidden tab. Max 3 visible, older ones sit 8px behind at scale .96, so the Undo button of an older toast is covered until the newer ones go. Swipe right to dismiss. `role="status"`, errors `role="alert"`. API: `toast({title, description, type, action})`, `toast.success/error/info/dismiss`.

**Settings** (`settings/`): full-screen sheet, opens from the account menu or Cmd/Ctrl+, ; Esc or the back button closes it. Sections: Profile (name autosave, photo upload with circular crop saved as a 256px JPEG), Appearance (theme preview cards with a sliding ring, 4 accents via `html[data-accent]`, text size 14-18 via `--font-scale`, density via `html[data-density]`, Reduce motion), Memory defaults, Personas (view only), Data and privacy (export JSON, type-DELETE to delete all chats, danger zone: type DELETE MY ACCOUNT), Shortcuts. Prefs live in `src/prefs.js` (localStorage `cai_prefs`, applied before first paint by the script in `index.html`). The token limit is a UI preference only; the server still builds prompts for 4,000 tokens.

**Accents** (contrast >= 4.5 on `--bg`): persimmon (default), pine `#2D6A4F`/`#6DBE98`, ink `#3B4F9A`/`#94A8F2`, clay `#8C5A3A`/`#D3A67F` (light/dark). Hex values live only in `tokens.css`.

**Status** (`status/`): `NotFound` page for any path except `/`, `ErrorBoundary` (Reload / Back to chats), `NetworkStatus` (offline banner slides down in 200ms plus a toast; "Back online" on return).

## Quality pass: accessibility, performance, responsiveness

**Measured** (login page, Lighthouse mobile preset, simulated slow 4G): performance 99, accessibility 100, best practices 100, LCP 1.97s, FCP 1.35s, CLS 0, TBT 0. In the app at 4x CPU throttle the worst event took 32ms (INP-style check) and CLS stayed 0. axe-core (wcag2a, wcag2aa, wcag21aa, wcag22aa, best-practice) reports 0 violations on login, empty state, palette, chat, the memory tabs and all six settings sections, in light and dark, at 1440 and 390 (`frontend/qa/axe.mjs`).

**Bundles.** The app is split: the login page loads `index` only (65 KB gzip JS, 11 KB gzip CSS; before: 166 KB and 24 KB). `Chat` (86 KB), `SettingsPage`, `CommandPalette`, `ShortcutsDialog`, `GraphCanvas`, `Styleguide` and each Shiki language load on demand. A returning user's `Chat` chunk is requested at once from `main.jsx`. Styles of the signed-in app live in `src/chatStyles.js`, loaded with the Chat chunk.

**Rules added**
- Touch: 40px minimum targets under 720px and on coarse pointers (`styles/touch.css`, plus a block in `settings.css`). The message box counts as one target (the whole box focuses the textarea).
- Forced colours: switches, checkboxes, selection pills, tab bar and rings get borders or system colours (`primitives.css`, `settings.css`).
- Reduced motion: the OS setting now also has a catch-all (1ms animations and transitions, no loops), like the in-app switch.
- Long lists: above 200 chats the sidebar renders only the rows near the viewport (spacers hold the height). Long messages use `content-visibility`.
- Tooltips wrap (max 240px) instead of running on one line.
- Radii use tokens: `--r-xs` 4, `--r-sm` 6, `--r-chip` 8, `--r-md` 10, `--r-card` 12, `--r-lg` 14, `--r-xl` 16, `--r-full`. Font sizes use `--fs-*` only.
- Focus return: the last pressed control is remembered (Safari does not focus buttons on click), so drawers, dialogs and menus return focus to it.
- Every data view has an error state (the memory panel shows "Memory could not be loaded" with Try again, and retries by itself when the network returns).

**Browsers.** Chrome, Firefox and WebKit (Playwright builds) run the same suite. Safari-only findings fixed: the chat title did not stay selected after a click, and focus did not return to the opener. Not testable here: real Safari on iOS (keyboard, `visualViewport`, safe areas).

**Tests.** `e2e/visual.spec.js` keeps 20 baselines (login, empty state, chat with markdown and code, memory graph, settings; light and dark; 1440 and 390). Update them on purpose with `npx playwright test visual --update-snapshots`. `e2e/keyboard.spec.js` covers skip link, palette, new chat, send, Stop, panel shortcuts, Esc on the top-most layer, roving arrows, focus ring, 200% zoom with 18px text. `qa/matrix.mjs` screenshots eight viewports in both themes and checks for horizontal overflow.

## Banned patterns

Purple or blue gradients · gradient text · glassmorphism / backdrop-blur · glow · neon · card inside card · emoji as icons · bento grids · oversized radii (> `--r-lg`) · pill-shaped buttons · more than one accent colour · `transition: all` · hard-coded hex outside `tokens.css` · animating layout properties · shadows on resting surfaces.

## Do / Don't

| Do | Don't |
|---|---|
| `background: var(--surface); border: 1px solid var(--border);` | `background: #FBFAF7;` |
| Separate regions with a hairline and a surface tone | Add a drop shadow to a resting card |
| `transition: background-color var(--dur-1) var(--ease-out), transform var(--dur-1) var(--ease-out);` | `transition: all .3s;` |
| One accent: the Send button, the focus ring, links, the active-chat marker | Accent on decorative badges, headings or icons |
| `<IconButton label="Delete"><Icon name="delete" /></IconButton>` | `<button>🗑</button>` (emoji as icon) |
| Input border `var(--control-border)` | Input border `var(--border)` (fails 3:1) |
| `.display` for the login title and welcome line | Instrument Serif in buttons, labels or message bodies |
| Radius 6 for chips, 10 for buttons, 14 for the composer | `border-radius: 24px` on cards or `9999px` buttons |
| Entity colour as a small dot plus a tinted chip | A solid saturated entity colour behind text |
| Fade by opacity when `prefers-reduced-motion` is on | Keep sliding or scaling for reduced-motion users |
| `Collapse` (grid rows + opacity) to reveal a field | Animate `height` |
