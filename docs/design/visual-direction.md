# Visual direction

## Direction

**Precision Studio.** A crisp architectural workbench with a deep obsidian code instrument set into it. Appearance is Light, Dark, or System. A new visit uses the light Precision Studio look.

The light chrome around the work is cool and structured across three calm neutral planes: a soft slate canvas for navigation rails, crisp white surfaces for the header, editor, cards, and dialogs, and subtle sunken slate fills for grouped pills and hover states. Dark keeps that structure with the shipped dark chrome tokens. Code, scripts, request payloads, and response bodies sit in a deep obsidian well with clean syntax highlighting and an integrated dark status footer. The well stays obsidian in both Light and Dark.

Density stays tailored to a daily local developer tool. Controls have clear tactile borders, micro-shadows, consistent 6px–12px radii, and unmistakable active/hover/focus feedback. One cobalt primary action carries the main commitment per view — loud when there are unsaved changes or a creation/send action, and quiet outline when clean.

## Type

Two families. No third.

| Role | Face | Fallback stack (offline prototypes) | Use |
|---|---|---|---|
| UI | Plus Jakarta Sans | `"Plus Jakarta Sans", "Segoe UI Variable Text", -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif` | Navigation, labels, buttons, tables, headings, help |
| Mono | JetBrains Mono | `"JetBrains Mono", "Cascadia Mono", "SF Mono", Consolas, ui-monospace, monospace` | Paths, HTTP methods, URLs, status codes, code, logs, timestamps, durations |

Bundle `Plus Jakarta Sans` and `JetBrains Mono` in `apps/web` (for example via `@fontsource`). The standalone HTML prototypes rely only on the local fallback stack so they open cleanly with zero network requests and no build step.

| Style | Size | Line height | Weight | Tracking / features |
|---|---|---|---|---|
| Micro / Table header | 11.5px–12px | 1.35 | 600 | `0.04em` uppercase only for short labels (1–3 words) and sidebar group headers |
| Meta / Help | 12px | 1.45 | 500 | `tabular-nums` for counts and timestamps |
| UI | 13px | 1.45 | 500 | Controls, nav rows, list rows, dense tables |
| Body | 14px | 1.5 | 400 | Descriptions, dialog copy, form values |
| Section heading | 15px–16px | 1.35 | 600 | `-0.01em` |
| Page title | 22px | 1.25 | 650 | `-0.02em` |
| KPI / Empty title | 28px | 1.15 | 650 | `-0.025em`, `tabular-nums` |
| Code | 13px | 1.6 | 400 | `tabular-nums` in gutter line numbers |

Nothing that must be read as prose is below 12px. Paths, status codes, latencies, and code always use the Mono face with tabular numerals where numeric. The brand mark pairs a compact 20×20 rounded-square emblem (`#111622` with a cobalt signal glyph) with the wordmark `Mockrathon` in the UI face at 15px, weight 650.

## Color

Temperature is cool neutral. Neutral surfaces keep chroma at or below `0.012` so they read as clean architectural alabaster and slate rather than warm beige or blue-gray SaaS clutter. One primary accent (cobalt) handles commitment, active selection, and focus; restrained low-chroma semantic tints support fast scanning of HTTP methods, status classes, live connectivity, and errors. Words always accompany status dots and tinted pills so color is never the sole signal.

### Core neutral and accent tokens

| Token | OKLCH | Hex | Use |
|---|---|---|---|
| `--canvas` | `oklch(0.972 0.006 255)` | `#F5F7FA` | Sidebar rail, endpoint list rail, app backdrop |
| `--surface` | `oklch(1 0 0)` | `#FFFFFF` | Header, editor workspace, cards, tables, dialogs |
| `--subtle` | `oklch(0.952 0.009 255)` | `#EEF1F6` | Sunken pills, segmented control tracks, chips, hover surfaces |
| `--hover` | `oklch(0.935 0.011 255)` | `#E7ECF3` | Active hover on subtle controls |
| `--ink` | `oklch(0.20 0.020 262)` | `#111622` | Primary text |
| `--muted` | `oklch(0.47 0.028 258)` | `#525E73` | Secondary text, help text, icons |
| `--subtle-text` | `oklch(0.52 0.025 258)` | `#5E6B80` | Section micro-labels, table column headers |
| `--line` | `oklch(0.918 0.010 255)` | `#E2E6EE` | Hairline dividers, card edges, table row rules |
| `--line-strong` | `oklch(0.865 0.014 255)` | `#CFD6E3` | Input borders, secondary button borders |
| `--accent` | `oklch(0.51 0.19 258)` | `#2558D9` | Primary button fill, active tab underline, focus ring, selected highlight |
| `--accent-hover` | `oklch(0.45 0.19 258)` | `#1D47B8` | Primary button hover |
| `--accent-soft` | `oklch(0.96 0.022 258)` | `#EEF3FE` | Selected route tint, active pill surface, live-row flash |
| `--accent-line` | `oklch(0.87 0.055 258)` | `#C8D8FC` | Selected route border, subtle active outlines |
| `--on-accent` | `oklch(1 0 0)` | `#FFFFFF` | Text on primary cobalt fill |

### Semantic feedback and HTTP method tokens

| Token | Text hex | Surface hex | Border hex | Use |
|---|---|---|---|---|
| Success / Live / `GET` / 2xx | `#0F7652` | `#E9F7F1` | `#BCE5D4` | Live pill, 2xx status, Matched state, `GET` badge, Active status |
| Info / `POST` | `#2558D9` | `#EEF3FE` | `#C8D8FC` | `POST` badge, primary selection tint |
| Warning / Unsaved / `PUT` / 3xx–4xx | `#925405` | `#FEF6E6` | `#F5D89A` | Unsaved indicator, Paused/Reconnecting banner, Invited status, `PUT` badge, 4xx status |
| Violet / `PATCH` | `#6D3EC4` | `#F4EFFD` | `#DCCBFB` | `PATCH` badge |
| Danger / Error / `DELETE` / 5xx | `#B42333` | `#FDF0F1` | `#F6C5CA` | Validation errors, save failure banners, Unmatched state, `DELETE` badge, 5xx status, destructive actions |
| Neutral / `HEAD` / `OPTIONS` / Off | `#475467` | `#EEF1F6` | `#D7DDE8` | `HEAD`, `OPTIONS`, disabled `Off` pills, revoked status |

HTTP methods render as compact, fixed-width (`48px` in lists) monospace badges (`11px`, weight `600`, `5px` radius) using the restrained low-chroma tints above. Status words (`Matched`, `Unmatched`, `Active`, `Off`, `Saved`, `Unsaved`) always appear in text alongside any dot or tint.

### Obsidian code well tokens

| Token | Hex | Use |
|---|---|---|
| `--well` | `#0F131C` | Code, script, and captured body background |
| `--well-bar` | `#161B27` | Integrated well status bar and gutter hairline |
| `--well-line` | `#232A3B` | Well border and internal divider |
| `--well-text` | `#E5EAF4` | Primary code foreground |
| `--well-muted` | `#8B97AE` | Line numbers, comments, punctuation |
| `--well-key` | `#93B4FF` | JSON keys, XML tags, object properties |
| `--well-string` | `#7DD3A8` | String literals |
| `--well-number` | `#F5B971` | Numbers and booleans |
| `--well-keyword` | `#C4A5FF` | JavaScript keywords |
| `--well-danger` | `#FCA5AF` | Syntax and runtime error text inside the well footer |
| `--well-error-bg` | `rgba(225, 68, 86, 0.14)` | Highlighted error line background (with `2px solid #F05264` left bar) |

### Checked contrast pairs (WCAG AA)

| Pair | Values | Ratio | Intent |
|---|---|---|---|
| Ink on surface | `#111622` on `#FFFFFF` | 18.1:1 | Body and headings |
| Muted on canvas | `#525E73` on `#F5F7FA` | 6.0:1 | Secondary text and help |
| White on accent | `#FFFFFF` on `#2558D9` | 6.0:1 | Primary button |
| Danger on danger-soft | `#B42333` on `#FDF0F1` | 5.6:1 | Error banners and badges |
| Success on success-soft | `#0F7652` on `#E9F7F1` | 5.2:1 | Live pill, 2xx, `GET` badge |
| Warning on warning-soft | `#925405` on `#FEF6E6` | 5.6:1 | Unsaved, paused, 4xx, `PUT` badge |
| Well text on well | `#E5EAF4` on `#0F131C` | 15.4:1 | Code foreground |
| Well muted on well | `#8B97AE` on `#0F131C` | 6.4:1 | Line numbers and footer text |

Focus is a `2px solid var(--accent)` outline with `2px` offset (`:focus-visible`) on every interactive control, reinforced on inputs by a subtle focus ring (`0 0 0 3px rgba(37, 88, 217, 0.16)`). Focus styling is never removed.

### Dark chrome tokens

Dark chrome tokens live under `[data-theme="dark"]`. Values below are the shipped hex tokens. Well fill and syntax colors stay the obsidian values above; only `--well-line` changes so the well edge reads against dark chrome.

| Token | Hex | Use |
|---|---|---|
| `--canvas` | `#1c2330` | Sidebar rail, endpoint list rail, app backdrop |
| `--surface` | `#252d3d` | Header, editor workspace, cards, tables, dialogs, active nav |
| `--subtle` | `#2e3748` | Sunken pills, segmented control tracks, chips, hover surfaces |
| `--hover` | `#384356` | Active hover on subtle controls |
| `--ink` | `#e8edf5` | Primary text |
| `--muted` | `#b0baca` | Secondary text, help text, icons |
| `--subtle-text` | `#9aa6b8` | Section micro-labels, table column headers |
| `--line` | `#3a4558` | Hairline dividers, card edges, table row rules |
| `--line-strong` | `#4a5870` | Input borders, secondary button borders |
| `--accent` | `#7ba0ff` | Primary button fill, active tab underline, focus ring, selected highlight |
| `--accent-hover` | `#93b4ff` | Primary button hover |
| `--accent-soft` | `#243456` | Selected route tint, active pill surface, live-row flash |
| `--accent-line` | `#4a6bb0` | Selected route border, subtle active outlines |
| `--on-accent` | `#0b1220` | Text on primary accent fill |
| `--success` | `#5ee0b0` | Live pill, 2xx status, Matched state, `GET` badge, Active status |
| `--success-soft` | `#1a3a2e` | Success / live / `GET` / 2xx surface |
| `--success-line` | `#2f7a5c` | Success / live / `GET` / 2xx border |
| `--warning` | `#f0c36a` | Unsaved indicator, Paused/Reconnecting banner, Invited status, `PUT` badge, 4xx status |
| `--warning-soft` | `#3f3218` | Warning / unsaved / `PUT` / 3xx–4xx surface |
| `--warning-line` | `#8a6a28` | Warning / unsaved / `PUT` / 3xx–4xx border |
| `--violet` | `#c4a5ff` | `PATCH` badge |
| `--violet-soft` | `#32284a` | `PATCH` badge surface |
| `--violet-line` | `#6b549e` | `PATCH` badge border |
| `--danger` | `#f4a0a6` | Validation errors, save failure banners, Unmatched state, `DELETE` badge, 5xx status |
| `--danger-soft` | `#3f2228` | Danger / error / `DELETE` / 5xx surface |
| `--danger-line` | `#8a4450` | Danger / error / `DELETE` / 5xx border |
| `--neutral-badge` | `#c5cedb` | `HEAD`, `OPTIONS`, disabled `Off` pills, revoked status |
| `--neutral-badge-line` | `#4a5870` | Neutral badge border |
| `--well-line` | `#3d4a60` | Well border and internal divider against dark chrome |
| `--shadow-xs` | `0 1px 2px rgba(0, 0, 0, 0.35)` | Control / active nav item |
| `--shadow-md` | `0 10px 24px -6px rgba(0, 0, 0, 0.45), 0 2px 6px -1px rgba(0, 0, 0, 0.30)` | Dropdown / popover |
| `--shadow-lg` | `0 24px 48px -12px rgba(0, 0, 0, 0.55), 0 4px 12px -2px rgba(0, 0, 0, 0.35)` | Dialog |

`--well`, `--well-bar`, `--well-text`, `--well-muted`, `--well-key`, `--well-string`, `--well-number`, `--well-keyword`, `--well-danger`, and `--well-error-bg` keep the Light well values.

### Dark checked contrast pairs (WCAG AA)

| Pair | Values | Ratio | Intent |
|---|---|---|---|
| Ink on surface | `#e8edf5` on `#252d3d` | 11.7:1 | Body and headings |
| Muted on canvas | `#b0baca` on `#1c2330` | 8.0:1 | Secondary text and help |
| On-accent on accent | `#0b1220` on `#7ba0ff` | 7.4:1 | Primary button |
| Danger on danger-soft | `#f4a0a6` on `#3f2228` | 7.1:1 | Error banners and badges |
| Success on success-soft | `#5ee0b0` on `#1a3a2e` | 7.6:1 | Live pill, 2xx, `GET` badge |
| Warning on warning-soft | `#f0c36a` on `#3f3218` | 7.6:1 | Unsaved, paused, 4xx, `PUT` badge |
| Well text on well | `#e5eaf4` on `#0f131c` | 15.4:1 | Code foreground |
| Well muted on well | `#8b97ae` on `#0f131c` | 6.3:1 | Line numbers and footer text |

### Appearance, System mapping, and the Theme picker

Appearance is Light, Dark, or System. The default for a new visit is Light: the current light Precision Studio look, even when this computer prefers Dark. The choice persists in `localStorage` under `mockrathon:theme`.

Boot applies `data-theme`, `data-theme-pref`, and `colorScheme` on the document element before first paint. `data-theme` is the resolved look (`light` or `dark`). `data-theme-pref` is the saved choice (`light`, `dark`, or `system`).

| Preference | Resolved look |
|---|---|
| Light | Light chrome |
| Dark | Dark chrome |
| System | Follows `prefers-color-scheme`: Dark when this computer prefers Dark, otherwise Light |

The Theme control is a radiogroup labeled Theme with Light, Dark, and System. System has the title Follows this computer. Builder and admin headers place Theme before the account menu. Sign-in and setup show the Theme control on the canvas.

Keyboard on the Theme radiogroup: ArrowRight or ArrowDown moves to the next option, ArrowLeft or ArrowUp moves to the previous option, Home selects Light, and End selects System.

Wells stay obsidian in both themes. Dark only updates chrome tokens and the well edge (`--well-line`).

## Spacing, shape, and elevation

Base unit is `4px`. Use `4, 8, 12, 16, 20, 24, 32, 48`.

| Element | Measure |
|---|---|
| Header | `54px` tall |
| Builder / Admin nav rail | `204px` wide |
| Endpoint list rail | `296px` wide |
| Inspector detail pane | `440px` wide |
| List / table row | `36px` (endpoint rows), `40px` (data tables), `34px` (inspector log rows) |
| Text input / select | `34px` tall, `10px` horizontal padding |
| Primary / secondary button | `34px`–`36px` tall on pointer layouts, `44px` on narrow/stacked layouts |
| Icon-only hit area | `44px` minimum when stacked, `34px` on pointer toolbars |
| Dialog | `480px` wide, `24px` padding, `12px` radius |
| Gap inside forms | `14px` between fields, `5px` between label and control |

### Radii and borders

- **Controls, inputs, nav items, route rows:** `6px`
- **Method badges:** `5px`
- **Code wells, segmented controls, banners, dropdown menus:** `8px`
- **Admin cards and table wrappers:** `10px`
- **Dialogs:** `12px`
- **Status pills and toggle switches:** `999px`

### Elevation

Depth stays quiet and functional — crisp `1px` borders carry structure, and micro-shadows lift only active chrome, floating menus, and modals:

- **Control / active nav item:** `0 1px 2px rgba(15, 23, 42, 0.05)`
- **Dropdown / popover:** `0 10px 24px -6px rgba(15, 23, 42, 0.12), 0 2px 6px -1px rgba(15, 23, 42, 0.06)`
- **Dialog:** `0 24px 48px -12px rgba(15, 23, 42, 0.22), 0 4px 12px -2px rgba(15, 23, 42, 0.08)`

Never place a decorative colored left-border strip on cards. Active navigation items elevate cleanly to `--surface` with a hairline border and shadow, including in Dark; selected endpoint rows use `--accent-soft` with a `1px` `--accent-line` outline.

## Motion

One signature moment: when the inspector is live and a new request arrives, the incoming row flashes soft cobalt (`--accent-soft`) for `1.2s` and settles smoothly to `--surface`. The emerald live dot in the header uses a subtle `2.4s` breathing halo while connected.

All other interactive transitions (button fill, border color, row hover, switch thumb slide) are `120ms ease`. Do not animate layout widths or heights. Under `prefers-reduced-motion: reduce`, disable the live pulse animation, replace the row flash with an immediate highlight, and make state transitions instant.

## Controls

| Control | Rule |
|---|---|
| Primary button | Cobalt fill (`--accent`), white label, subtle inner top highlight. One per view. Turns quiet outline (`Saved`, disabled) when there are no unsaved changes. |
| Secondary button | Crisp white surface, `--line-strong` border, subtle micro-shadow, hover to `--subtle`. |
| Quiet / ghost button | Transparent at rest, `--subtle` fill on hover. Used for compact inline actions (`Add case`, `Copy`, `More`, table row actions). |
| Destructive | Crimson text (`--danger`) on transparent or `--danger-soft` hover. Never uses the cobalt primary fill. Always confirms with a dialog naming the object. |
| Tabs | Underline tabs with a `2px` cobalt bottom bar on the selected tab and subtle hover tint. Arrow keys move between them. |
| Case strip | Horizontal pill tabs with a compact sequence index (`1`, `2`, `Else`) so evaluation order is legible at a glance. |
| Segmented control | Sunken `--subtle` track (`border-radius: 8px`, `3px` padding) with an elevated `--surface` active segment and micro-shadow. |
| Switch | True pill toggle (`36×20px` track, `16px` white thumb, emerald fill when On, neutral slate when Off) paired with explicit `On` / `Off` text. |
| Status pills | Rounded `999px` chips with a `6px` semantic dot + word (`Live · 12`, `Active`, `Invited`, `Disabled`, `Off`, `200`, `404`). |
| Tables | Crisp `13px` rows inside a `10px`-radius bordered white card wrapper, subtle `--canvas` header row with `11.5px` uppercase meta labels, row hover tint, right-aligned `tabular-nums` for counts and durations. |
| Empty | Clean centered/left-aligned block with a subtle monochrome geometric icon, one concise heading, one sentence naming what is missing, and the next action as a primary button. |
| Error | Inline crimson text under the invalid field, or a tinted `--danger-soft` banner with `--danger-line` border at the top of the pane that failed. Always states what happened and what is still safe. |
| Disabled | Muted text (`--subtle-text`), `--canvas` background, `not-allowed` cursor, and native `disabled` or `aria-disabled`. Never rely on raw opacity alone. |

## Editor well

The obsidian well is the focal instrument for response bodies, scripts, and captured traffic payloads. It stays obsidian in both Light and Dark.

- Rounded `8px` container with `1px solid var(--well-line)` border
- Code area: `14px 16px` padding, `JetBrains Mono` at `13px / 1.6`, wrapping off with clean horizontal scroll
- Right-aligned tabular line numbers in `--well-muted` with subtle gutter separation
- Error line gets `--well-error-bg` and a `2px solid #F05264` inner left bar (marking a code line, not a card)
- Integrated dark footer bar (`34px` tall, `--well-bar` background, top divider `--well-line`) holding cursor position (`Ln 1, Col 1`), `Format` action, and live parse status (`Valid JSON` with emerald dot or crimson parser message)
- Tab inserts two spaces; placeholder text is a comment in the active language

## Prototype fidelity

`docs/design/prototypes/` contains three self-contained, interactive HTML prototypes (`builder.html`, `inspector.html`, `admin.html`) implementing this visual system with realistic product copy, all primary screens and states, working tabs, dialogs, responsive layouts, and the Theme control. They require no build step, no server, and no external assets. The shipped application (`apps/web`) pairs this exact visual system with Monaco for syntax-highlighted editing (`ux-notes.md`).
