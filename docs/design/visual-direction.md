# Visual direction

## Direction

**Bench.** A warm paper workbench with a dark instrument set into it.

The page around the work is light, warm, and quiet. Code, scripts, request bodies, and response bodies sit in a near-black well. That split is the thing to remember: you are at a bench, looking into a device, not inside a blue-gray SaaS dashboard.

Density is the density of a local tool. Rows are short. Labels are specific. One copper action is allowed to be loud, and only when there is something to save or send.

## Type

Two families. No third.

| Role | Face | Use |
|---|---|---|
| UI | Schibsted Grotesk | Navigation, labels, buttons, tables, help |
| Mono | IBM Plex Mono | Paths, methods, URLs, code, logs, status codes, timestamps |

The HTML prototypes use Segoe UI and Cascadia Mono so they render with no network and no font files. Those are stand-ins, not the direction.

| Style | Size | Line height | Weight |
|---|---|---|---|
| Meta | 12px | 1.4 | 500 |
| UI | 13px | 1.45 | 450 |
| Body | 14px | 1.5 | 450 |
| Section | 16px | 1.35 | 560 |
| Empty title | 28px | 1.2 | 560 |
| Code | 13px | 1.5 | 450 |

Nothing that must be read is below 12px. Paths and code do not use the UI face. The wordmark is the UI face at 16px, weight 560, not a logo illustration.

## Color

Temperature is warm. Neutrals stay near gray-brown, with chroma low enough that they read as paper and ink. Two accents share lightness and chroma. Hue is the only difference. Status words do the rest of the work, so color is never the only signal.

| Token | Value | Use |
|---|---|---|
| paper | `oklch(0.955 0.012 85)` | App background |
| paper-2 | `oklch(0.925 0.016 85)` | Selected row, sunken strips |
| raised | `oklch(0.985 0.006 85)` | Header, editor canvas, dialogs |
| ink | `oklch(0.28 0.018 70)` | Text |
| muted | `oklch(0.48 0.02 75)` | Secondary text. Still body contrast on paper. |
| line | `oklch(0.86 0.016 85)` | Hairline rules and input borders |
| copper | `oklch(0.50 0.12 52)` | Primary button fill, focus, live pulse, current tab |
| clay | `oklch(0.50 0.12 28)` | Errors, unmatched, destructive text |
| well | `oklch(0.24 0.015 70)` | Editor and log background |
| well-text | `oklch(0.92 0.012 85)` | Text on a well |
| well-muted | `oklch(0.75 0.02 80)` | Comments and punctuation on a well |
| well-string | `oklch(0.82 0.07 80)` | String literals only |

Hex equivalents used in the prototypes, checked as pairs:

| Pair | Values | Intent |
|---|---|---|
| Ink on paper | `#1F1A14` on `#F3F0E8` | Body text |
| Muted on paper | `#5E584E` on `#F3F0E8` | Secondary text |
| Paper on copper | `#FFF8F3` on `#8F3E0C` | Primary button |
| Clay on paper | `#8C2F24` on `#F3F0E8` | Error text |
| Well text on well | `#E8E2D6` on `#1C1916` | Code |
| String on well | `#E2B57A` on `#1C1916` | Literals |

Focus is a 2px copper outline, 2px offset, on every control. It is never removed.

HTTP methods are mono words in the ink color. They are not a rainbow of pills. Matched, unmatched, saved, and failed are words. A clay or copper mark may sit beside the word. It does not replace it.

## Spacing and shape

Base unit is 4px. Use 4, 8, 12, 16, 24, 32, 48.

| Element | Measure |
|---|---|
| Header | 52px |
| Builder nav | 196px |
| Endpoint list | 280px |
| Inspector detail | 420px |
| Row | 32px on a pointer layout |
| Text input | 32px tall, 12px horizontal padding |
| Primary button | 36px tall on a pointer layout, 44px when the layout is stacked |
| Icon-only hit area | 44px even when the glyph is smaller |
| Dialog | 480px wide, 24px padding |
| Gap inside a form | 12px between fields, 4px between label and control |

Radius is 2px on inputs and wells, 4px on buttons. Cards are not the layout. Regions meet at hairlines.

Do not use a colored bar on the left edge of a card. Selection is a full-row `paper-2` fill.

## Motion

One moment: when the inspector is live and a new request arrives, that row’s background flashes copper-tinted paper for 1.2 seconds, then settles. The header pulse updates with it.

Everything else is a 120ms color or border change. Do not animate width, height, or layout. Honor `prefers-reduced-motion`: no flash, no pulse, instant state changes.

## Controls

| Control | Rule |
|---|---|
| Primary button | Copper fill, light label. One per view. Quiet (ink outline, no fill) when there is nothing to save. |
| Secondary | Transparent, ink label, hairline border. |
| Destructive | Ink or clay text button. Never the copper fill. A confirm dialog names the object. |
| Tabs | Text tabs with a 2px copper underline on the current tab. Arrow keys move between them. |
| Switch | “Enabled” is a labeled switch, not a lone checkbox. Off state text is “Off”. |
| Tables | 13px. Header is meta, uppercase only for column labels of three words or fewer. Numeric and mono columns align right when they are numbers, left when they are codes. |
| Empty | One sentence naming what is missing, the next action as a button, and no illustration. |
| Error | Inline, under the field or at the top of the pane that failed. Say what happened and what is still safe. |
| Disabled | 40% opacity is not enough. Disabled controls use muted text, a not-allowed cursor, and `aria-disabled` or the `disabled` attribute. |

## Editor well

The well is the dark instrument. It is not a card floating on a shadow.

- Padding 16px
- Line numbers in well-muted, 2 characters wide, right-aligned
- Current error line gets a clay left rule inside the well only (it marks a line, not a card)
- Tab inserts two spaces
- Wrapping is off. The well scrolls horizontally
- Placeholder text is a comment in the language of the body, not marketing copy

## Prototype fidelity

`docs/design/prototypes/` is a behavior sketch of this direction: real copy, working tabs, and the main states. It is allowed to use system fonts and simple CSS highlights. The product editor uses a real syntax highlighter, specified in `ux-notes.md`.
