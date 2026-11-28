# Screen specs

Layouts follow the reading order of the task. Each data screen lists empty, loading, error, and the resting state. Copy below is the product copy, not placeholder text.

Shared chrome is specified once, then each screen only says what changes.

## Builder chrome

**Header.** Mark and “Mockrathon”. Workspace switcher (“Northwind Billing”). Base URL `http://127.0.0.1:4010` with **Copy**. Inspector link “Live · 12”. Account “Local owner”.

**Nav.** Endpoints (current on the editor), Inspector, Auth profiles, Files, Import / export, Workspace.

**Unsaved guard.** Leaving the editor, switching workspace, or closing the tab with a dirty buffer asks: “Save changes to POST /v1/invoices/:invoiceId/pay?” Actions: **Save**, **Discard**, **Stay**. Stay is the default focus.

## Endpoint list and editor

Purpose: create and change one route, then save it.

### Regions

1. **List** (left). Search, **New endpoint**, groups, one row per route.
2. **Identity row.** Method, path, Enabled switch, **More**, **Save**.
3. **Case strip.** Ordered cases, then **Add case**. Otherwise is last and has no remove.
4. **Tabs.** Match, Respond, Script, Auth, Test. Current tab is underlined.
5. **Pane** for the current tab and the selected case.

The list row shows the method, the path, and **Off** when disabled. The selected row uses the sunken paper fill. Search matches method and path. No results: “No endpoint matches that search.” The list itself is not empty in that case.

Routes sit in folders the author names. A route belongs to one folder. The sample workspace uses Customers, Invoices, and System. Routes with no folder sit under **Ungrouped**. Folders reorder in the list. They do not change the URL.

**New endpoint** opens a dialog: method, path, help “You can add cases after this.” Primary **Create**. Cancel returns to the list. Validation under the path: “Add a path that starts with /.” or “POST /v1/invoices/:invoiceId/pay already exists.”

### Identity row

| Control | Behavior |
|---|---|
| Method | GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS |
| Path | Template. `:name` segments become path parameters. |
| Enabled | On by default. Off shows **Off** in the list. |
| More | Duplicate, Move case up/down for the selected case, Delete endpoint |
| Save | Copper and labeled **Save** when the buffer is dirty. Outline and labeled **Saved** when it is clean. Disabled while a save is in flight, label **Saving…** |

Delete confirms: “Delete POST /v1/invoices/:invoiceId/pay? The log keeps past calls. This cannot be undone.” **Delete** / **Cancel**. Cancel is focused.

### Match

Short line at the top: “Cases run from left to right. The first match wins. Otherwise runs last.”

For a named case, a stack of conditions. **Add condition** offers Query, Header, or Body.

| Target | Operators |
|---|---|
| Query or header | equals, contains, matches regex, is present, is absent |
| Body | JSON pointer equals, contains text, matches regex |

Each row has a remove button named “Remove condition”. An empty named case shows “Add a condition, or this case will match every request that reaches it.” Otherwise shows “No conditions. This runs when no earlier case matches.” and no add button.

Path parameters are listed as read-only chips: `invoiceId`.

### Respond

| Field | Help |
|---|---|
| Status | 100–599. Presets in the list: 200, 201, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502. Any other code can be typed. |
| Delay | Milliseconds. “Waits before sending. 0 is immediate.” Error if negative or above the system max. |
| Headers | Name and value rows. **Add header**. Content-Type is prefilled from the body format and can be edited. |
| Body format | JSON, XML, Binary, None, Script |

Script is listed here so the author can see why the body editor is gone. Choosing Script moves focus to the Script tab. Choosing None clears the body after confirm. Binary is specified in `ux-notes.md`.

### Script, Auth, Test

Script and binary behavior: `ux-notes.md`.

**Auth** for the endpoint:

| Mode | Fields |
|---|---|
| Inherit workspace default | Names the default, for example “Bearer, profile Billing”. Link **Edit profile**. |
| No auth | “Callers are not checked.” |
| Basic | Expected username and password |
| Bearer / JWT | Accept any well-formed token, or expect this exact token. Optional: issuer, audience, and a secret used only to mint a sample token. |
| API key | In header or query, parameter name, expected value |
| OAuth 2.0 | Required scopes. Copy: “Callers must present a token from this workspace’s token endpoint.” Link to `POST /oauth/token` if that endpoint exists. |
| Digest | Realm, username, password |
| Custom header | Header name, and either “value equals” or “signature”. Signature asks for the secret and which parts are signed: method, path, body. |

Changing mode does not discard the previous mode’s values until Save. Switching back restores them.

**Test** holds the sample request: path with parameters filled, query, headers, body. **Send** (Ctrl+Enter) performs a real call. The result under it shows status, duration, matched case name, and body. Failure to reach the server: “The mock server did not answer at http://127.0.0.1:4010. Your draft is still unsaved.” if dirty, or “The mock server did not answer.” if not.

### States

| State | What you see |
|---|---|
| Loading | List and editor show “Loading Northwind Billing…” Nav stays usable. |
| Empty workspace | No list rows. The editor area says “No endpoints yet.” Primary **New endpoint**. |
| Resting | **Saved** is quiet. The selected case and tab match the URL. |
| Unsaved | **Save** is copper. The identity row says “Unsaved changes”. |
| Invalid | Status row under the well names the line. Save refuses. |
| Save failed | Banner: “Could not save. The database is locked. Your changes are still on this page.” **Retry** is the primary button until it succeeds. |
| Read-only | Viewer role. No Save. Fields disabled. Test still sends. |

## Inspector

Purpose: see what hit this workspace and why that response was chosen.

**Toolbar.** Search. Method. Status class. Match. **Pause** or **Resume**. **Clear**.

**List columns.** Time, method, path, status, match, milliseconds. Newest first.

**Detail.** Request, Match, Response. Unmatched detail ends with **Create endpoint from this request**.

| State | Copy |
|---|---|
| Empty | “Nothing has called Northwind Billing yet. Point a client at http://127.0.0.1:4010.” |
| Live | Rows arrive at the top. Pinned selection stays put. |
| Paused | “Paused. 4 since you paused.” |
| Reconnecting | “Reconnecting. Calls are still being recorded.” The rows already on screen stay. |
| Disconnected | “The inspector lost its connection. Calls are still being recorded.” **Reconnect** |
| Log cleared | “The visible log is clear.” Recorded calls remain until log retention removes them. |
| No filter match | “No request matches these filters.” **Clear filters** |

## Auth profiles

Purpose: name a reusable auth definition so endpoints can inherit it.

List of profiles plus a detail form using the same modes as the Auth tab. Primary **New profile** when none is selected, **Save** when the form is dirty.

Empty: “No auth profiles. Endpoints can still set their own auth.” **New profile**.

Delete is blocked while any endpoint inherits it: “Billing is used by 3 endpoints.” The message links to those routes.

## Files

Purpose: see binary bodies in this workspace.

Table: name, media type, size, used by. Primary **Upload file**.

Empty: “No files. Upload one here, or set a response format to Binary on an endpoint.”

A row’s **Used by** links to the endpoint and case.

## Import / export

Purpose: bring in an OpenAPI document and take a workspace JSON (or zip) out.

Two regions on one page. Left is import (the primary). Right is export.

Import steps and failure copy: `ux-notes.md`.

Export region title **Export**. Body: “Download endpoints, cases, auth profiles, and files for Northwind Billing.” The secrets warning. Button **Download workspace JSON**.

Loading during parse: “Reading openapi.yaml…”
Error stays on the File step.

## Workspace settings

Fields: Name, Description, Default auth profile (or None).

Quiet destructive region, visually separate, not a red card: **Disable workspace**. Help: “Callers receive no routes from Northwind Billing until you enable it again.” Confirm names the workspace.

Save is the primary action. Inline error example: “Name is required.”

## First run and sign-in

Narrow column, 360px, on the paper background. No marketing panel beside the form.

First run fields, in order: Name, Email, Password, Confirm password, Workspace name. Help under password: “At least 12 characters.” Primary **Create install**.

| Error | Where |
|---|---|
| Password shorter than 12 | Under password |
| Confirmation differs | Under confirm |
| Email already used | Under email, only on a reinstall that already has accounts |

Sign-in: Email, Password, **Sign in**. Error: “Email or password does not match.”

## Admin overview

Purpose: know if the install is being used and where it is failing. Not a dashboard to decorate.

Four figures, each with a label and a period:

| Figure | Example | Note |
|---|---|---|
| Requests today | 1,284 | All workspaces |
| Unmatched today | 37 | Also show “2.9%” as text beside it |
| Script stops today | 4 | Timeouts plus memory stops |
| Workspaces | 3 | |

Under that, **Busiest routes today**: method, path, workspace, count. Five rows. Empty day: “No requests yet today.” The figures show zeros, they do not disappear.

Loading: the figures read “Loading…” rather than flashing zeros that then jump.

## People

Purpose: decide who can sign in and which workspaces they may touch.

Table: name, email, role, workspaces, status (Active or Invited), last signed in. Primary **Invite person**.

Invite dialog: Email, Role, Workspaces as checkboxes, **Send invite**. Error under email: “Enter an email address.” or “That email is already on this install.”

Empty except the owner is the normal first-run admin state, not an error: the owner row is there, and the help line reads “You are the only person on this install.”

You cannot remove your own Owner role if you are the last owner. The control is disabled. Help: “This install needs one owner.”

## Roles

Purpose: see what a role may do, or define a custom one.

Left: Owner, Maintainer, Author, Viewer, then custom roles. Right: the permission list from `information-architecture.md`, each a checkbox.

Preset roles are readable here and edited only by Owner. Custom roles can be renamed and changed. Primary **New custom role** opens a copy of Author with the name selected.

A role with people assigned cannot be deleted. “2 people have the Author role.”

## Workspaces

Table: name, base URL, endpoints, members, status (Active or Disabled). Primary **New workspace**. Each row has **Export**, which downloads the same workspace JSON as the builder’s export screen.

New workspace asks for a name. The base URL is shown after create, not typed. Archive is **Disable**, same meaning as in workspace settings.

Empty does not happen after first run, because first run creates one. If every workspace is disabled, the table remains, with status Off. It does not become a blank page.

## Management keys

Purpose: issue a key for the management API of this install.

Table: name, prefix (masked, `mr_live_••••4f2a`), created, last used. Primary **New management key**.

After create, a dialog shows the secret once: “Copy this key now. Mockrathon will not show it again.” **Copy** and **Done**. Done stays disabled until Copy has been used, so the secret is not dismissed unread.

Empty: “No management keys. People sign in with a password. Keys are for scripts that call this install.”

Revoke confirms with the key’s name.

## Audit log

Purpose: answer “who changed this.”

Filters: person, action, from, to. Table: time, person, action, target, result. Expanding a row shows a mono well with the before/after summary the server stored. The well is read-only.

| State | Copy |
|---|---|
| Empty | “No audit events yet. Invites, saves to system settings, and key changes are recorded here.” |
| No match | “No events match these filters.” |
| Loading | “Loading events…” |
| Error | “The audit log did not load.” **Try again** |

Endpoint body edits are not duplicated here in full. The audit row for an endpoint save names the route and the person. The inspector remains the place for caller traffic. These are different logs, and the screen says so under the title: “Changes to this install. Caller traffic stays in the workspace inspector.”

## System settings

Purpose: set the knobs only an owner should touch.

| Field | Help |
|---|---|
| Listen address | “127.0.0.1 keeps the install on this machine.” |
| Port | “The builder and the mock URLs share this port.” |
| Database | SQLite file path, or a PostgreSQL URL. Switching asks for confirm. |
| Log retention | Days to keep inspector events. |
| Script timeout | Milliseconds. |
| Script memory | Megabytes. |
| Max upload | Megabytes, for binary bodies. |

Primary **Save settings**. Success replaces the button label with **Saved** and a live region says “Settings saved.”

Error under the field: “Port must be a number from 1 to 65535.” Banner if the save itself fails: “Settings were not saved. The values on this page are unchanged on the server.”

A separate quiet region, **Danger**: **Erase inspector logs** and **Reset install**. Each has its own confirm dialog that quotes the action. Reset requires typing the install name. Erase logs does not, but the confirm names the retention consequence: “Recorded calls will be removed. Endpoints stay.”
