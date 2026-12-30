# Screen specs

Layouts follow the reading order of the task. Each data screen lists empty, loading, error, and resting states. Copy below is the product copy, not placeholder text.

Shared chrome is specified once, then each screen specifies what changes. Visual tokens, badges, surfaces, and control rules live in `visual-direction.md`.

## Builder chrome

**Header (`54px`, `--surface` with bottom hairline).** Left to right:
1. Brand mark (20×20 dark emblem with cobalt glyph) and **Mockrathon** wordmark.
2. Workspace switcher segmented group: workspace dropdown (“Northwind Billing”) joined with compact **New** button.
3. Base URL pill (`http://127.0.0.1:4010/p/northwind-billing` in mono) with inline **Copy** action that briefly confirms “Copied”.
4. Right-aligned live status pill (**Live · 12** in emerald tint with pulsing dot) linking to the Inspector.
5. Theme control: a radiogroup labeled Theme with Light, Dark, and System. System has the title Follows this computer.
6. Account menu button showing subtle initials badge + name (“Local owner”) and chevron; menu reveals role, **Admin** (when permitted), and **Sign out**.

**Left nav (`204px`, `--canvas` with right hairline).** Six items with 16px line icons: Endpoints (current on the editor), Inspector, Auth profiles, Files, Import / export, Workspace. Active item elevates to a `--surface` pill with hairline border, subtle shadow, and cobalt icon. In Dark, that active pill uses the Dark `--surface` token.

**Read-only note.** Viewer role renders a quiet top strip below the header: “Viewer access. You can look and send a test. Saving is turned off.”

**Unsaved guard.** Leaving the editor, switching workspace, or closing the tab with a dirty buffer asks: “Save changes to POST /v1/invoices/:invoiceId/pay?” Actions: **Save**, **Discard**, **Stay**. Stay is the default focus.

## Endpoint list and editor

Purpose: create and change one route, then save it.

### Regions

1. **Endpoint list rail (`296px`, `--canvas`).** Search input with `/` hint and **New** button at top; scrollable folder groups with route rows; pinned **New folder** footer action.
2. **Identity bar.** Method select, Path mono input, Folder select, Enabled toggle switch, **More** menu, dirty status indicator + **Save** button.
3. **Case strip.** Sequence-numbered case pills (`1`, `2`, fallback `Else`), then **Add case**. Otherwise is always last and cannot be removed.
4. **Editor tabs.** Overview, Match, Respond, Script, Auth, Test. Current tab carries a 2px cobalt bottom indicator.
5. **Active tab pane** on `--surface` for the current tab and selected case.

The list row shows a fixed-width semantic **Method badge** (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`), the mono path, and a subtle **Off** pill when disabled. Selected row uses `--accent-soft` fill with a 1px `--accent-line` border. Search matches method and path. No results: “No endpoint matches that search.”

Routes sit in author-named folders (for example Customers, Invoices, System). Each folder header includes an **Actions** menu (Move up, Move down, Rename, Delete). Routes with no folder sit under **Ungrouped**. Folders do not change the URL.

**New endpoint** opens a dialog: Method, Path, help “You can add cases after this.” Primary **Create**. Cancel returns to the list. Inline validation under Path: “Add a path that starts with /.” or “POST /v1/invoices/:invoiceId/pay already exists.”

### Identity bar

| Control | Behavior |
|---|---|
| Method | GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS. Displays semantic method color inside the select. |
| Path | Monospace template input. `:name` segments become path parameters. |
| Folder | Ungrouped, or any workspace folder. |
| Enabled | Pill toggle switch, On by default. Off shows an **Off** pill in the endpoint list. |
| More | Duplicate, Move case up, Move case down, Delete case, Delete endpoint. |
| Save | Cobalt primary labeled **Save** when dirty (with subtle amber “Unsaved” indicator beside it). Quiet outline labeled **Saved** and disabled when clean. Disabled while in flight (**Saving…**). Cobalt **Retry** after a save failure. |

Delete confirms: “Delete POST /v1/invoices/:invoiceId/pay? The log keeps past calls. This cannot be undone.” **Delete** (crimson text) / **Cancel** (default focus).

### Overview

Case metadata and lifecycle controls on a balanced two-column grid, plus a quiet Delete section below:

- **Case details:** Execution order summary (“Runs 1 of 2 named cases. The first enabled match wins.” or “Fixed last. Runs only when no earlier enabled case matches.”), **Name** input (locked for Otherwise), and **Description** textarea (“Builder documentation only. Empty is valid; callers never receive this text.”).
- **Control:** **Case enabled** toggle row and **Order** row with **Move case up** / **Move case down** buttons (omitted for Otherwise).
- **Delete:** Quiet hairline-separated section explaining “Deletes only this case. The endpoint, other cases, and the request log remain.” and crimson **Delete case** button (or explanatory note for Otherwise / Viewer).

### Match

Short line at the top: “Cases run from left to right. The first enabled match wins. Otherwise runs last.”

Path parameters extracted from the template appear as monospace token chips (`invoiceId`).

For a named case, a stack of structured condition rows plus **Query**, **Header**, and **Body** add buttons:

| Target | Operators |
|---|---|
| Query or header | equals, contains, is present, is absent |
| Body | JSON object equals, raw body equals |

Each row has a **Remove condition** action. An empty named case shows “Add a condition, or this case will match every request that reaches it.” Otherwise shows “No conditions. This runs when no earlier case matches.” and no add buttons.

### Respond

Two-column workbench (`280px` Response metadata column on the left, flexible Obsidian Body instrument on the right):

| Field | Help |
|---|---|
| Status | 100–599 with live status-class dot (2xx green, 4xx amber, 5xx crimson). Presets: 200, 201, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502. Any code can be typed. |
| Delay | Milliseconds with inline `ms` suffix. “Waits before sending. 0 is immediate.” Error if negative or above the system max. |
| Headers | Clean name and mono value rows with **Remove** action, plus a bordered **Add header** secondary button. Content-Type prefills from the body format and can be edited. |
| Body format | Segmented control: JSON, XML, Text, Binary, None, Script. |

Choosing **Script** moves focus to the Script tab and shows “This case returns whatever the script returns. Status, delay, and headers here are the defaults the script may override.” Choosing **None** confirms if clearing a non-empty body and shows “This case sends no body.” Binary behavior is specified in `ux-notes.md`.

### Script, Auth, Test

Script and binary behavior: `ux-notes.md`.

**Auth** for the selected case:

| Mode | Fields |
|---|---|
| Inherit workspace default | Names the default, for example “Bearer, profile Billing.” Link **Edit profile**. |
| No auth | “Callers are not checked.” |
| Basic | Expected username and password |
| Bearer / JWT | Rule (exact token or JWT), expected token, optional issuer, audience, and mint secret; **Mint sample token** when saved with a JWT profile |
| API key | Location (Header or Query), parameter name, expected value |
| OAuth 2.0 | Required scopes. Copy: “Callers must present a token from this workspace’s token endpoint.” Link to `POST /oauth/token` when present. |
| Digest | Realm, username, password |
| Custom header | Header name, check mode (“Value equals” or “Signature” with secret and signed parts: method, path, body) |

Changing mode preserves the previous mode’s values in the draft until Save. Switching back restores them.

**Test** holds the sample request (filled path parameters, query, headers, body) on the left and the live **Result** readout on the right. **Send** (`Ctrl+Enter`) performs a real call (cobalt primary when saved, quiet when draft is dirty with an inline note). The result card shows a semantic status pill, latency (`42 ms`), matched case badge, and an Obsidian response body well. Failure to reach the server: “The mock server did not answer at http://127.0.0.1:4010. Your draft is still unsaved.” if dirty, or “The mock server did not answer.” if clean.

### States

| State | What you see |
|---|---|
| Loading | List rail and editor show a clean “Loading Northwind Billing…” state. Nav stays usable. |
| Empty workspace | No list rows. Editor shows “No endpoints yet.” with one-sentence help and cobalt primary **New endpoint**. |
| Resting | **Saved** is quiet and disabled. Selected case and tab match the URL. |
| Unsaved | **Save** is cobalt primary. An amber “Unsaved” indicator sits beside it. |
| Invalid | Error line highlights inside the Obsidian well; well footer and inline alert name the line. Save refuses and moves focus to the error. |
| Save failed | Tinted crimson banner: “Could not save. The database is locked. Your changes are still on this page.” Primary button switches to **Retry**. |
| Read-only | Viewer note banner below header; Save hidden; fields disabled; Test still sends. |

## Inspector

Purpose: see what hit this workspace and why that response was chosen.

**Toolbar.** Compact single-row filter bar: Search input, Method select, Status class select (2xx, 4xx, 5xx), Match select (Matched, Unmatched), right-aligned **Pause** / **Resume** and **Clear** controls.

**Connection banners.** Full-width tinted strips directly under the toolbar when not live: amber for Paused and Reconnecting, crimson for Disconnected (with **Reconnect** action).

**List columns.** Time (mono), Method (semantic badge), Path (mono), Status (semantic pill), Match (dot + word), ms (right-aligned tabular mono). Newest first. Selected row uses `--accent-soft`.

**Detail pane (`440px`, right side).** Structured summary header (Method badge, full Path, Status pill, duration) followed by three stacked sections — never tabs: **Request**, **Match**, **Response**. Unmatched rows display a crimson-tinted match explanation box with primary **Create endpoint from this request**.

| State | Copy |
|---|---|
| Empty | “Nothing has called Northwind Billing yet. Point a client at http://127.0.0.1:4010/p/northwind-billing.” |
| Live | Rows arrive at the top with a 1.2s soft cobalt highlight. Pinned selection stays put. |
| Paused | “Paused. 4 since you paused. Recording continues.” |
| Reconnecting | “Reconnecting. Calls are still being recorded.” Existing rows stay visible. |
| Disconnected | “The inspector lost its connection. Calls are still being recorded.” **Reconnect** |
| Log cleared | “The visible log is clear. Recorded calls stay until log retention deletes them.” |
| No filter match | “No request matches these filters.” **Clear filters** |

## Auth profiles

Purpose: configure reusable workspace auth profiles so endpoints can inherit the active workspace default.

The multi-profile screen is specified in `multiple-auth-profiles.md`: a master-detail list and editor covering create, list, select/open, active default, and switching. Profile kinds and mode-specific fields remain the same Auth fields used in the editor.

Empty: “No auth profiles yet. Create one when several mock credential sets need to be reused or switched.”

## Files

Purpose: inspect and manage binary response bodies in this workspace.

Page header (`Files` + primary **Upload file** button) over a clean white card list/table showing filename, media type, formatted byte size, **Used by** routes (or “Not used”), inline preview thumbnail (images) or “No inline preview.” badge, and **Delete** action with confirmation dialog.

Empty: “No files. Upload one here, or set a response format to Binary on an endpoint.”

## Import / export

Purpose: bring in an OpenAPI document or workspace archive and export workspace JSON/zip.

Two bordered cards side by side (`transfer-grid`):
- **Left card (primary):** **Import OpenAPI** — JSON or YAML file picker, progress copy (“Reading openapi.yaml…”), primary **Import** button, and structured summary of created/skipped routes, detected security scheme suggestions, and **Open endpoints** link.
- **Right card (secondary):** **Export** — description, always-visible amber-tinted warning (“This file includes mock secrets you typed, such as expected tokens. It is not encrypted. OAuth client secrets are left out.”), and **Download workspace JSON**; below a hairline divider, **Import workspace** to create a new workspace from an exported `.json` or `.zip`.

## Workspace settings

Narrow card form (`max-width: 560px`) with **Name**, **Slug** (mono, with `/p/<slug>` help), and **Description** fields, plus Save / Saved primary action. Inline error example: “Name is required.” or “That slug is already used.”

Quiet hairline-separated danger section below when disabling or archiving is shown: **Disable workspace** with help “Callers receive no routes from Northwind Billing until you enable it again.”

## First run and sign-in

Centered `380px` card (`12px` radius, hairline border, subtle elevation) on the `--canvas` background, headed by the Mockrathon emblem and wordmark. No marketing panel beside the form. Sign-in and setup show the Theme control on the canvas.

First run fields, in order: Name, Email, Password (“At least 12 characters.”), Confirm password, Workspace name (default “Local”). Primary **Create install**.

| Error | Where |
|---|---|
| Password shorter than 12 | Under password |
| Confirmation differs | Under confirm |
| Email already used | Under email |

Sign-in: Email, Password, primary **Sign in**. Error: “Email or password does not match.”

## Admin chrome

**Header (`54px`, `--surface`).** Mockrathon mark, subtle neutral **Admin** pill badge, right-aligned **Back to Northwind Billing** link, Theme control (radiogroup labeled Theme with Light, Dark, and System), and Account menu. Theme sits before the account menu.

**Left nav (`204px`, `--canvas`).** Seven items with 16px line icons: Overview, People, Roles, Workspaces, Management keys, Audit log, Settings. Active item elevates to `--surface`. In Dark, that active pill uses the Dark `--surface` token.

**Content canvas.** `--canvas` backdrop with a centered column (`max-width: 1040px`, `28px 32px` padding). Every data table, metric card, and settings form sits inside a crisp `--surface` card (`10px` radius, `1px solid var(--line)`).

## Admin overview

Purpose: check install activity and error rates at a glance without dashboard clutter.

Four equal KPI cards with micro-label, bold 28px tabular figure, and subtle context subtitle:

| Figure | Example | Note |
|---|---|---|
| Requests | 1,284 | Last 24 hours, all workspaces |
| Unmatched | 37 | Inline muted pill `2.9%` beside the figure |
| Script stops | 4 | Timeouts plus memory stops |
| Workspaces | 3 | Active on this install |

Compact status-class summary strip below the cards (`2xx 1,221 · 3xx 0 · 4xx 59 · 5xx 4 · mean 28 ms`).

Under that, **Busiest routes** inside a bordered table card: Method badge, mono Path, Workspace, right-aligned tabular Count. Five rows. Empty day: “No requests in the last 24 hours.” Loading displays “Loading…” in the metric cards rather than flashing zeros.

## People

Purpose: manage install accounts and workspace access.

Page header with primary **Add person** button (opens modal with Name, Email, Password, System admin checkbox; inline errors “Enter an email address.” / “That email is already on this install.”).

Table card: Name (with subtle initials chip), Email, Access (System admin / Member + workspace roles), Status pill (`Active` emerald, `Disabled` neutral, `Invited` amber), and right-aligned **Disable** / **Enable** button.

First-run single-owner state shows the owner row plus help copy “You are the only person on this install.”

Below the table, a compact **Workspace access** card (Person, Workspace, Role select, **Grant access** button) matching the shipped admin portal.

## Roles

Purpose: inspect what each fixed project role may do.

Help note explaining the four fixed project roles (`Viewer`, `Editor`, `Admin`, `Owner`) and the separate System admin flag, followed by a clean permission matrix card with crisp emerald checkmarks (`✓`) and muted dashes (`—`) across columns.

## Workspaces

Table card: Name (links into builder), Base URL (mono `/p/<slug>`), Your role badge, and right-aligned **Export** and crimson **Delete** actions (with confirmation).

## Management keys

Purpose: issue and revoke API keys for Mockrathon’s management API.

Explicit help strip: “They grant access to this install, not to a mocked API. Mock credentials live in Auth profiles.”

Workspace selector, active/revoked keys table card (Name, mono masked Prefix `mr_live_••••4f2a`, Scope, Status pill, **Revoke** action), and compact **New management key** creation card (Name, Scope, **Create key**).

After create, a one-time secret dialog displays the key inside a sunken mono box with **Copy** (primary) and **Done** (disabled until **Copy** is clicked).

Empty: “No management keys. People sign in with a password. Keys are for scripts that call this install.”

## Audit log

Purpose: answer “who changed this.”

Subtitle: “Changes to this install. Caller traffic stays in the workspace inspector.”

Filter card bar: Workspace, Person, Action input (`mock.create`), From date, To date.

Table card: Time (tabular mono), Person, Action (mono pill), Target (mono when route), Result pill, and **Details** / **Hide** toggle. Expanding a row reveals a read-only Obsidian code well with the stored event metadata.

| State | Copy |
|---|---|
| Empty | “No audit events yet. Invites, saves to system settings, and key changes are recorded here.” |
| No match | “No events match these filters.” |
| Loading | “Loading events…” |
| Error | “The audit log did not load.” **Try again** |

## System settings

Purpose: configure install-wide limits safely.

Subtitle noting environment-owned values (listen address, port, database) vs stored install limits.

Bordered form card (`max-width: 600px`) grouping:
- Runtime summary / fields (Listen address, Port, Database — or read-only env summary where controlled by environment)
- Limits: **Log retention** (days), **Script timeout default / max** (ms), **Script memory default / max** (MB), **Max upload** (MB / bytes)

Primary **Save settings** button (switches to **Saved** with live status “Settings saved.”). Inline field validation error example: “Port must be a number from 1 to 65535.”

Separate quiet danger card below with crimson outline accent only on the destructive buttons: **Erase inspector logs** and **Reset install**, each guarded by a confirmation dialog (Reset requires typing `Mockrathon`).
