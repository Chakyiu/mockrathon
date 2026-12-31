# UX notes

These notes are the interaction contract for the four areas that are easy to get wrong: editors, binary bodies, the inspector, and import / export. Screen layout is in `screen-specs.md`; visual tokens are in `visual-direction.md`.

## Syntax-highlighted editors

The product has three primary syntax-highlighted editor languages: JSON, XML, and JavaScript (plus plain Text on the Respond tab). The script runtime is JavaScript; the UX treats the script buffer as JavaScript until the engine says otherwise.

### Chrome shared by every editor

- A label outside the Obsidian well names the buffer: “Body”, “Script”, “Raw body”.
- Wells stay dark in both Light and Dark. Appearance changes chrome, not the obsidian well.
- The language is an explicit segmented control, not a guess the user has to trust. Changing language confirms if the buffer is non-empty: “Switching to XML clears this body.”
- Line numbers in a right-aligned tabular gutter, active line highlight, and an integrated dark footer bar inside the well: `Ln 12, Col 4`, **Format** action (for JSON), and either “Valid JSON” (with emerald dot) or the crimson parser message.
- Font is JetBrains Mono at 13px / 1.6 line height. Tab is two spaces. Soft wrap is off.
- Keyboard: Ctrl+S or Cmd+S saves the **endpoint**, never “downloads” the page. Ctrl+Enter or Cmd+Enter on the Test or Script tab runs the sample. The shortcut is written beside the button as a subtle keycap hint.
- Find (Ctrl+F) searches inside the buffer. It is enough for Phase 1. A project-wide search is the endpoint list search (`/`), not the editor.
- Read-only viewers (Viewer role, and the inspector’s captured bodies) use the same Obsidian well with no caret and no Save.

### Errors

Parser and script errors sit in the Obsidian well footer bar and as an inline crimson message under the well, naming the line when one exists. The offending line inside the well receives a subtle crimson tint (`--well-error-bg`) and a 2px crimson left indicator inside the gutter/line.

| Situation | Message |
|---|---|
| JSON parse | `Line 8: expected a value after the comma.` |
| XML parse | `Line 3: the invoice tag is not closed.` |
| Script exception | `Line 6: amount is not defined. The previous response is still being served.` |
| Script timeout | `Stopped at 250 ms. Raise the limit in system settings, or do less work in the script.` |
| Script memory | `Stopped: the script passed the 16 MB limit.` |
| Save while invalid | Save does not persist. Focus moves to the error status. |

Timeouts and memory stops must say that the last good response is still live. A failed save must not leave the author wondering whether callers already see the broken draft. They do not. Drafts are local until Save succeeds.

### Script tab

Above the well, a compact mono metadata strip (`--canvas` fill, hairline border, `6px` radius):

`JavaScript · 250 ms limit · 16 MB · sample from the Test tab`

Authors who can open system settings get a text link **Edit limits**. Everyone else sees the numbers with no dead link.

The script replaces the response body for that case. When a case is set to Script, the Respond tab hides the body editor and says “This case returns whatever the script returns. Status, delay, and headers here are the defaults the script may override.”

**Run with sample** executes against the Test tab’s sample request and shows the returned status, duration, matched case, and body in a result card below. It does not write a row to the inspector. The Test tab’s **Send** does, because Send is a real HTTP call to the local server.

The sample request sits beside the script on wide screens and stacks below it when narrow: method, path, params, query, headers, body. Editing it there edits the Test tab. There is one sample, not a copy.

Proposed shape so the buffer looks real in the prototype:

```javascript
function handle(request) {
  const paid = request.body && request.body.outcome === "approved";
  return {
    status: paid ? 200 : 402,
    headers: { "content-type": "application/json" },
    body: { id: request.params.invoiceId, status: paid ? "paid" : "declined" }
  };
}
```

### JSON and XML

- **Format** sits inside the well footer bar. It formats the buffer locally without saving.
- A trailing comma or unclosed tag is an error, not an auto-fix.
- Large bodies scroll inside the well. The rest of the editor stays put.

## Binary upload and preview

Binary is a body format on a case, next to JSON, XML, Text, None, and Script.

### Add a file

- Drop a file on the dashed dropzone card, or click **Choose file**.
- The default cap is 25 MB (configurable in system settings). The drop target states the cap: “Up to 25 MB.”
- Over the cap: the file is not stored. Message: “invoice-1042.pdf is 28 MB. The limit is 25 MB.” The previous file stays.
- Progress is a clear status line: “Uploading invoice-1042.pdf…” Upload triggers stay disabled until it finishes or fails.
- Failure: “Upload did not finish. Your previous file is unchanged.” **Try again**.

### After it is stored

Show the file name, media type, and size in a crisp bordered card. Actions: **Replace**, **Download**, **Remove**.

| Media type | Preview |
|---|---|
| PNG, JPEG, GIF, WebP | The image, at most 320px tall, on a subtle checkerboard/canvas frame so alpha and color stay true. Accessible name is the file name. |
| Anything else | No fake thumbnail. A subtle diagonal-striped neutral frame labeled with the file name and “No inline preview.” Download is the way to open it. |

Deleting a file from **Files** while a case still uses it is blocked or warned clearly with the referencing routes.

## Real-time inspector

The inspector is a log for one workspace, newest at the top.

### Connection

| State | What the person sees |
|---|---|
| Live | Header pill says **Live · N** in emerald tint with subtle pulsing dot. New rows insert at the top. |
| Paused | Header pill switches to amber **Paused**. Banner shows “Paused. 4 since you paused. Recording continues.” **Resume** brings queued rows in at once. |
| Reconnecting | Header pill switches to amber **Reconnecting**. Banner shows “Reconnecting. Calls are still being recorded.” Existing rows remain on screen. |
| Disconnected | Header pill switches to crimson **Disconnected**. Banner shows “The inspector lost its connection. Calls are still being recorded.” with **Reconnect**. |

Pausing does not stop the server from logging. It stops the list from moving under a person who is reading a row.

### Selection

- Clicking a row opens its detail in the right pane and pins it with a soft cobalt highlight (`--accent-soft`). New rows do not steal the selection.
- If the pinned row scrolls out of view, a **Jump to newest** button appears and clears the pin.
- Arrow keys move the selection when the list has focus. Home and End jump.
- The detail pane has three stacked sections, each with a clear heading: **Request**, **Match**, **Response**. On a narrow window they stay stacked. They are never tabs — hiding the match explanation is how people lose trust in a mock.

Match copy is specific:

- `Matched case “Card approved”. Body outcome equals approved.`
- `No endpoint matched GET /v1/reports/daily.`
- `Endpoint is off: POST /v1/invoices/:invoiceId/pay.`

Unmatched rows offer a primary cobalt **Create endpoint from this request** button inside the Match section.

### Noise

The list announces new traffic through a polite live region (“3 new requests” at most once every few seconds), not by speaking every row. Each row displays accessible text for method, path, status, match, and duration.

**Clear** confirms: “Clear the visible log for Northwind Billing? Recorded calls stay until log retention deletes them.” Confirm is **Clear log** (crimson text). Default focus is **Cancel**. After confirm, the empty state reads “The visible log is clear.”

Filters: text search, method, status class (2xx, 4xx, 5xx), and match (Matched, Unmatched). Filters do not pause the stream.

## Import and export

### Import OpenAPI

Entry: **Import / export** in the builder. Primary card on the left: **Import OpenAPI** (JSON or YAML).

Progress state during parse: “Reading openapi.yaml…” Errors stay inline without half-importing. Completion shows created/skipped counts, security scheme suggestions (explicitly marked not applied because specs have no fixture secrets), and **Open endpoints**.

### Export and import workspace

Secondary card on the right:
- **Export:** Downloads endpoints, cases, auth profiles, and files as JSON (or zip when binary files exist). Always shows a visible amber-tinted warning: “This file includes mock secrets you typed, such as expected tokens. It is not encrypted. OAuth client secrets are left out.”
- **Import workspace:** Creates a new workspace from a `.json` or `.zip` export without replacing the current workspace.

Admin can also trigger **Export** from any workspace row in Admin → Workspaces. System settings, people, and management keys are never included in a workspace export.

## Keyboard and pointer

| Key | Where | Result |
|---|---|---|
| Ctrl or Cmd + S | Editor | Save endpoint |
| Ctrl or Cmd + Enter | Test or Script tab | Send / Run sample |
| `/` | Endpoint list | Focus search, unless an input or editor has focus |
| Esc | Dialog or menu | Close and return focus to the opener |
| Arrow keys | Tabs, case strip, body formats, inspector list | Move selection |
| ArrowRight or ArrowDown | Theme radiogroup | Next option: Light, Dark, then System |
| ArrowLeft or ArrowUp | Theme radiogroup | Previous option |
| Home | Theme radiogroup | Light |
| End | Theme radiogroup | System |

Hit targets on stacked narrow layouts are at least 44px. On pointer layouts, primary buttons are 34–36px and list/table rows are 34–40px.

## Small windows

| Width | Change |
|---|---|
| 1100px and below | Left nav collapses to a header **Menu** button. Endpoint list becomes a slide-over drawer opened by **Endpoints**. |
| 760px and below | Header wraps cleanly; editor tabs scroll sideways; Respond stacks metadata above the Obsidian well; Inspector detail stacks under the request list; Admin tables scroll horizontally inside their card wrappers; primary controls grow to 44px. |

The Test sample and the script share one buffer at every width. Never show a second copy that can drift.
