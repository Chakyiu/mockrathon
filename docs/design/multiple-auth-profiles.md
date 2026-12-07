# Multiple auth profiles

## Frame

- **User:** a developer or workspace admin configuring mock credentials for a local workspace.
- **Job:** keep more than one reusable mock-auth profile, choose the workspace default, and change that default safely when a test scenario changes.
- **Primary action:** **Make active** on a saved, inactive profile.

This spec covers the web UI only. It extends the existing single-profile **Auth profiles** screen in `screen-specs.md`; it does not change platform sign-in, management keys, or the auth-mode field set. No application implementation or visual-QA pass is included here.

## Product model

1. A workspace can hold many reusable auth profiles.
2. Exactly one reusable profile is **Active** whenever at least one profile exists. Active means “the current workspace default.”
3. An endpoint or case set to **Inherit workspace default** follows whichever profile is active now. It is not pinned to the profile that was active when the endpoint was saved.
4. The first saved profile in an empty workspace becomes Active automatically, preserving the current single-profile behavior. Later profiles are saved inactive until the user switches one on.
5. If no profiles exist, inherited auth behaves as **No auth**, matching the current empty single-profile state.
6. Selecting a profile in the list only opens it for editing. Selection is not activation.
7. Switching the active profile applies to the next inbound call. It does not rewrite request history, endpoint-specific auth, or case-specific auth.
8. Profile kinds and fields remain the existing set: No auth, Basic, Bearer, JWT, API key, OAuth 2.0, Digest, Custom header, and Signature. Validation and secret-handling copy remain those already specified for the Auth tab and import/export.

## Chosen direction

Use a compact master-detail page: a profile list on the left and the selected profile editor on the right. This keeps list, select, active status, and switching visible in one scan while giving the long auth forms enough room.

Rejected alternatives:

- **Table plus edit dialog:** too cramped for Bearer, JWT, OAuth, Digest, and Signature fields, and validation would be split away from the list.
- **Dropdown-only switcher in the endpoint Auth tab:** fast to switch, but hides creation, empty states, and the consequence of changing inherited endpoints.
- **Separate index and detail routes:** more navigation than this short flow needs.

## Layout

### Desktop, wider than 760px

The builder route remains `/w/:workspaceId/auth`; the selected profile is reflected as `/w/:workspaceId/auth?profile=:profileId` so a profile can be shared or restored after reload.

The content column uses the existing admin/builder canvas measure (`max-width: 1040px`) on `--canvas`. Inside it:

```text
Auth profiles
Reusable mock credentials. One active profile is the workspace default;
endpoints inherit it unless a case sets its own auth.

Profiles card (320px)              Detail card (remaining width)
Profiles             [New profile] Billing                    Active
  Billing                Active    Active workspace default · inherited by 3 endpoints.
  Bearer · 3 inherit               Name
  Sandbox partners                 Mode + mode-specific fields
  API key                                                   [Save/Saved]
```

- The list card is `320px` wide on wide desktop and may compress to `280px` below `1100px`; the detail card takes the remaining width. Gap is `16px`.
- Both regions use the existing white `--surface` card, `1px solid var(--line)`, `10px` radius, and standard card padding.
- **New profile** is a secondary button in the list card header. It is not a competing cobalt primary while the detail editor is clean.
- Profile rows are buttons in a semantic list. Each row is at least `40px` tall on desktop and `44px` tall once the layout stacks. Rows show profile name, mode label, and the Active pill when present.
- The active profile is pinned to the top of the list. Other profiles sort alphabetically, case-insensitive. There is no manual ordering in this slice.
- The selected row uses `--accent-soft` with a `1px` `--accent-line` border. The active state remains a semantic emerald pill with the word **Active**; color is never the only indicator.
- Long names truncate on one line with an ellipsis in rows. The full name is part of the row’s accessible name and is shown in the detail editor. The detail title wraps instead of widening the page.

### Narrow and touch layouts, 760px and below

The cards stack: profile list first, selected detail below. **New profile** and all row hit areas are at least `44px` tall. The detail actions wrap onto two rows rather than compressing below the touch target minimum. The page does not horizontally scroll; long mono values scroll inside their own inputs.

## Profile rows

Each row contains:

| Element | Rule |
|---|---|
| Name | UI face, 13px, weight 600 when selected or active, otherwise 500. Example: `Billing` or `Sandbox partners`. |
| Mode | Muted 12px label using the existing kind labels, for example `Bearer` or `API key`. |
| Active pill | Emerald semantic pill: dot plus the word **Active**. Only one row may show it. |
| Inherited count | Shown only on the active row as muted meta text, `3 inherit` or `No inheriting endpoints`. It counts endpoints currently set to inherit workspace default. Inactive profiles do not show a count because this slice does not bind endpoints directly to inactive profiles. |
| Selected state | `--accent-soft` row fill and `--accent-line` border. This means open for editing, not active. |

Rows do not include hidden icon-only actions. Activation happens in the detail pane where the consequence is explained.

## Detail pane

The detail pane reuses the existing profile form fields from the Auth tab.

Header order:

1. Profile title (`New profile` for an unsaved draft, otherwise the saved profile name).
2. Status copy:
   - Active: `Active workspace default · inherited by 3 endpoints.`
   - Inactive: `Inactive. Endpoints will use it only after you make it active.`
   - New draft: `Not saved yet.`
3. Actions, right aligned:
   - Unsaved draft: quiet **Cancel** and primary **Create profile**.
   - Dirty saved profile: quiet **Cancel**, secondary disabled **Make active** when inactive, and primary **Save**.
   - Clean inactive profile: primary **Make active**.
   - Clean active profile: quiet disabled **Saved**; no activation button.

`Make active` is disabled while that profile has unsaved edits. Inline help beside it reads: `Save or discard changes before switching.`

The form body is identical to the current auth editor:

- Name
- Mode
- The mode-specific fields already defined for Basic, Bearer, JWT, API key, OAuth 2.0, Digest, Custom header, and Signature

The active profile detail also carries an amber-tinted consequence note above the form when it is inherited by at least one endpoint:

> Active profile. Saving changes here affects the next call to 3 inheriting endpoints. Endpoints with their own auth do not change.

For zero inheriting endpoints:

> Active profile. No endpoint currently inherits the workspace default.

## Create flow

```mermaid
flowchart TD
  list[Auth profiles list] --> new[New profile]
  new --> draft[Unsaved detail draft]
  draft --> valid{Name and auth fields valid?}
  valid -->|No| inline[Inline validation beside the field]
  inline --> draft
  valid -->|Yes| create[Create profile]
  create --> first{First profile in workspace?}
  first -->|Yes| active[Saved and Active]
  first -->|No| inactive[Saved and Inactive]
  active --> selected[Profile selected in list]
  inactive --> selected
```

Detailed behavior:

1. **New profile** creates one unsaved draft in the detail pane. It does not write a row to the server or insert a fake saved row into the list.
2. The default mode for a new draft is **Bearer** because it is the common reusable workspace default already used in the existing Auth examples. Required fields start empty; no secret is invented.
3. **Create profile** is disabled only while a save is already in flight. Validation is otherwise explicit on submit and inline.
4. Validation:
   - Empty name: `Name is required.`
   - Duplicate name in the same workspace, case-insensitive: `An auth profile named “Billing” already exists.`
   - Mode-specific validation remains the existing Auth tab copy, for example missing token or missing secret.
5. On successful create, the detail pane exits draft mode, the new row is selected in the list, and a polite live region announces `Billing saved.` If it is the first profile, the announcement is `Billing saved and active.`
6. **Cancel** on an unsaved draft discards it and returns the detail pane to the previously selected profile, or to the empty-selection state when there is none. No confirmation is needed because nothing was saved.

## Select flow

1. Click, tap, or move focus to a profile row and press Enter or Space to open it in the detail pane.
2. Arrow keys move through rows; Home and End move to the first and last row.
3. The opened row uses the selected visual state and `aria-current="true"`. The active row keeps the separate **Active** pill.
4. The URL query updates to the opened profile id without a full navigation.
5. Opening a profile never changes which profile is active.

If the current detail has unsaved changes, opening another row uses the same unsaved guard as the endpoint editor:

> Save changes to “Billing”?

Actions: **Save**, **Discard**, **Stay**. **Stay** is the default focus. Save first validates; failed validation keeps the user in the current detail and moves focus to the first error.

## Switch active flow

```mermaid
flowchart TD
  open[Open inactive saved profile] --> action[Make active]
  action --> confirm{Confirm switch?}
  confirm -->|Cancel| open
  confirm -->|Make active| write[Persist active profile]
  write -->|Success| active[Target gets Active pill; prior default loses it]
  write -->|Failure| error[Error banner; prior active profile unchanged]
```

### Confirmation dialog

Use the existing `480px`, `12px`-radius dialog pattern.

Title: `Make “Sandbox partners” active?`

Body:

> Endpoints that inherit workspace auth will use API key auth on the next call. “Billing” stops being the workspace default. Endpoints with their own auth do not change.

When the target mode is No auth, the first sentence is replaced with:

> Endpoints that inherit workspace auth will not be checked on the next call.

Actions: quiet **Cancel** and cobalt primary **Make active**. Cancel is the initial focus because the action changes shared behavior.

### During and after switching

- While the request is in flight, both dialog buttons are disabled and the primary label becomes `Making active…`.
- On success, the dialog closes, the Active pill moves from the old row to the new row in one `120ms ease` state change, and a polite live region announces `Sandbox partners is now the active profile.`
- The detail pane remains open on the newly active profile.
- On failure, the dialog closes and a crimson banner appears at the top of the detail pane: `Could not switch the active profile. “Billing” is still active.` Include a secondary **Try again** action.
- If another person changed the active profile first, use the same banner with the current truth: `Could not switch. “Billing” became active before your change finished.` Refresh the row states before retrying.
- Switching never silently saves profile edits. If the selected profile is dirty, the user must save or discard those edits first.

## Endpoint Auth tab integration

The endpoint/case Auth mode list keeps **Inherit workspace default** as the first option. Its help copy now names the active profile rather than implying there is only one stored profile:

- Active profile exists: `Uses the active workspace profile “Billing” (Bearer). Switch it in Auth profiles.`
- No profiles exist: `No workspace auth profile is active. Callers are not checked.`

The copy includes a text link, **Open Auth profiles**, which navigates to `/w/:workspaceId/auth?profile=:activeProfileId` when an active profile exists and to `/w/:workspaceId/auth` otherwise.

This slice does not add per-endpoint selection of an inactive reusable profile. Endpoint-specific auth remains available through the existing per-case modes.

## States

| State | Required UI |
|---|---|
| Loading | List and detail regions render text placeholders: `Loading auth profiles…`. Navigation remains usable; no fake zero-count rows flash first. |
| Empty | List card shows `No auth profiles yet.` plus `Create one when several mock credential sets need to be reused or switched.` Primary **New profile**. Detail pane shows the same empty guidance, not a blank form. |
| Create draft | Detail header reads `New profile`; **Create profile** is primary; unsaved-draft status copy is visible. |
| Populated list | Active profile pinned first, remaining profiles alphabetical. Counts and mode labels use realistic data, never placeholder text. |
| Selected/open | Selected row uses `--accent-soft`; detail shows that profile. This state is independent of Active. |
| Active | Exactly one visible **Active** pill when at least one profile exists. Detail copy names inheritance impact. |
| Inactive selected | Detail offers **Make active** when clean and saved. |
| Dirty | Amber **Unsaved** indicator beside the detail actions; **Save** is cobalt; activation is disabled with explanatory help. |
| Invalid | Errors sit beside their fields and in the auth field area. Submit does not persist. Focus moves to the first invalid control. |
| Save failed | Crimson banner: `Could not save “Billing”. The database is locked. Your changes are still on this page.` Primary action becomes **Retry**. |
| Switching | Dialog buttons disabled; primary reads `Making active…`. |
| Switch failed | Crimson banner names the still-active profile and offers **Try again**. |
| Read-only / Viewer | All fields disabled; **New profile**, **Save**, and **Make active** are hidden. Existing viewer banner copy remains: `Viewer access. You can look and send a test. Saving is turned off.` |
| Load failed | Crimson inline banner in the content column: `Auth profiles did not load.` with secondary **Try again**. Left navigation remains available. |
| Long names | Row text truncates without covering the Active pill; detail title wraps; no horizontal page scroll. |
| Many profiles | The list body scrolls inside its card. The detail pane remains in view at desktop widths. No pagination is introduced in this slice. |
| Reduced motion | The Active pill state change is immediate; no sliding or width animation is used. |

## Accessibility and interaction contract

- The profile list is a semantic list of buttons or links. Every row’s accessible name includes name, mode, active state, and selection state, for example `Billing, Bearer, active, selected`.
- The Active pill always includes the word **Active**. The inherited count is text, not a tooltip-only number.
- Every interactive element keeps the existing `2px solid var(--accent)` focus outline with `2px` offset.
- Keyboard path: Tab reaches **New profile**, the profile rows, detail fields, and detail actions in that order. Arrow keys operate within the profile list. Escape closes the confirmation dialog without switching.
- The confirmation dialog uses the existing dialog role, labels the title, traps focus while open, and returns focus to the **Make active** button when cancelled or completed.
- Success and failure state changes are announced in a polite live region. Validation errors use the existing `role="alert"` pattern.
- Destructive styling is not used for switching because the action is reversible and does not delete data. The consequence is carried by the dialog copy.
- All touch targets are at least `44px` once the layout stacks.

## Visual system use

No new color, type, radius, spacing, or elevation tokens are introduced.

- Page and cards: `--canvas`, `--surface`, `--line`
- Selected row: `--accent-soft`, `--accent-line`
- Primary actions and focus: `--accent`, `--accent-hover`, `--on-accent`
- Active and success feedback: existing emerald semantic pair
- Unsaved and consequence notes: existing amber semantic pair
- Errors: existing crimson semantic pair
- Mono values such as tokens, parameter names, and URLs: JetBrains Mono per `visual-direction.md`

The only invented composition is the two-card master-detail arrangement, assembled entirely from existing cards, rows, pills, buttons, dialogs, banners, and form controls.

## Migration and compatibility expectations

- An existing single workspace-default profile appears after migration as the Active profile with its existing name, mode, fields, and inheritance count.
- Workspaces without a profile remain in the empty state; inheriting endpoints remain unchecked until a first profile is created.
- Existing endpoint-specific auth and case-specific auth are not rewritten.
- Import/export copy already refers to plural auth profiles and does not need a visual change in this slice.
- `docs/design/prototypes/builder.html` still shows the legacy single-profile panel. This markdown spec supersedes that panel for the multi-profile model until a later prototype update is explicitly requested.

## Open questions

These do not block the spec:

1. Should a later slice allow an endpoint to bind directly to an inactive reusable profile, or should profiles remain switchable workspace presets only?
2. Should deletion and duplication be added as a follow-up? They are intentionally outside this create/list/select/switch scope.
3. Should the first profile auto-activate, as specified for backwards compatibility, or should creation always ask the user whether to activate it?
