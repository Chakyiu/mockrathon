# UX notes

These notes are the interaction contract for the four areas that are easy to get wrong: editors, binary bodies, the inspector, and import / export. Screen layout is in `screen-specs.md`.

## Syntax-highlighted editors

The product has three editor languages: JSON, XML, and JavaScript. The script runtime may be JavaScript even if a later engine also accepts TypeScript. The UX treats the script buffer as JavaScript until the engine says otherwise.

### Chrome shared by every editor

- A label outside the well names the buffer: “Response body”, “Script”, “Raw body”.
- The language is a control, not a guess the user has to trust. Changing language confirms if the buffer is non-empty: “Switching to XML clears this body.”
- Line numbers, current line, and a status row under the well: `Ln 12, Col 4` and either “Valid JSON” or the parser message.
- Font is IBM Plex Mono at 13px. Tab is two spaces. Soft wrap is off.
- Keyboard: Ctrl+S or Cmd+S saves the **endpoint**, never “downloads” the page. Ctrl+Enter or Cmd+Enter on the Test tab sends the sample. The shortcut is written beside the button.
- Find (Ctrl+F) searches inside the buffer. It is enough for Phase 1. A project-wide search is the endpoint list search, not the editor.
- Read-only viewers (Viewer role, and the inspector’s captured bodies) use the same well with no caret and no Save.

### Errors

Parser and script errors sit in the status row and as text under the well, naming the line when one exists.

| Situation | Message |
|---|---|
| JSON parse | `Line 8: expected a value after the comma.` |
| XML parse | `Line 3: the invoice tag is not closed.` |
| Script exception | `Line 6: amount is not defined. The previous response is still being served.` |
| Script timeout | `Stopped at 50 ms. Raise the limit in system settings, or do less work in the script.` |
| Script memory | `Stopped: the script passed the 16 MB limit.` |
| Save while invalid | Save does not persist. Focus moves to the status row. |

Timeouts and memory stops must say that the last good response is still live. A failed save must not leave the author wondering whether callers already see the broken draft. They do not. Drafts are local until Save succeeds.

### Script tab

Above the well, a read-only strip:

`JavaScript · 50 ms limit · 16 MB · sample from the Test tab`

Authors who can open system settings get a text button **Edit limits**. Everyone else sees the numbers with no dead link.

The script replaces the response body for that case. When a case is set to Script, the Respond tab hides the body editor and says “This case returns whatever the script returns.” Status, delay, and headers on Respond are the defaults the script may override. The strip on Respond says that in one line so the two tabs do not contradict each other.

**Run with sample** executes against the Test tab’s sample request and shows the returned status and body in a second well. It does not write a row to the inspector. The Test tab’s **Send** does, because Send is a real HTTP call to the local server.

The sample request is visible beside the script on wide screens and above it when the window is narrow: method, path, query, headers, body. Editing it there edits the Test tab. There is one sample, not a copy.

Proposed shape so the buffer looks real in the prototype, not a locked API:

```javascript
function respond(req) {
  return {
    status: 200,
    headers: { "content-type": "application/json" },
    body: { id: req.params.invoiceId, status: "paid" }
  };
}
```

`req` exposes `method`, `path`, `params`, `query`, `headers`, and `body`. If the engine names this differently, keep the same chrome.

### JSON and XML

- Format document is a secondary button, **Format**. It does not save.
- A trailing comma or unclosed tag is an error, not an auto-fix.
- Large bodies scroll inside the well. The rest of the editor stays put.

## Binary upload and preview

Binary is a body format on a case, next to JSON, XML, and None.

### Add a file

- Drop a file on the well, or **Choose file**.
- The accept list is whatever the install allows. The default cap is 20 MB, set in system settings. The drop target states the cap: “Up to 20 MB.”
- Over the cap: the file is not stored. Message: “invoice-1042.pdf is 28 MB. The limit is 20 MB.” The previous file, if any, stays.
- Progress is a text status: “Uploading invoice-1042.pdf…” Buttons that would start a second upload are disabled until it finishes or fails.
- Failure: “Upload did not finish. Your previous file is unchanged.” **Try again**.

### After it is stored

Show the file name, media type, and size. Actions: **Replace**, **Remove**, **Download**.

| Media type | Preview |
|---|---|
| PNG, JPEG, GIF, WebP | The image, at most 320px tall, on the paper background so color stays true. Accessible name is the file name. |
| Anything else | No fake thumbnail. A striped area labeled with the file name and “No inline preview.” Download is the way to open it. |

The same file can be reused from **Files**. Choosing an existing file references it. It does not make a silent copy. Removing the last use asks: “Remove invoice-1042.pdf from this case? The file stays in Files.” Deleting it from Files while a case still uses it is blocked: “Used by GET /v1/invoices/:invoiceId/pdf.”

## Real-time inspector

The inspector is a log for one workspace, newest at the top.

### Connection

| State | What the person sees |
|---|---|
| Live | Header says **Live**. New rows insert at the top. |
| Paused | **Paused**. A count appears when calls arrive anyway: “4 since you paused.” **Resume** brings those rows in at once. |
| Reconnecting | **Reconnecting.** “Calls are still being recorded.” The list stays. |
| Disconnected | **Disconnected.** “The inspector lost its connection. Calls are still being recorded.” **Reconnect.** |

Pausing does not stop the server from logging. It stops the list from moving under a person who is reading a row.

### Selection

- Clicking a row opens its detail and pins it. New rows do not steal the selection.
- If the pinned row scrolls out of view, a button **Jump to newest** appears. It clears the pin.
- Arrow keys move the selection when the list has focus. Home and End jump.
- The detail has three stacked parts, each a heading: **Request**, **Match**, **Response**. On a narrow window they stay stacked. They are not tabs. Hiding the match explanation is how people lose trust in a mock.

Match copy is specific:

- `Matched case “Card approved”. Body outcome equals approved.`
- `No endpoint matched POST /v1/unknown.`
- `Endpoint is off: POST /v1/invoices/:invoiceId/pay.`

Unmatched rows offer **Create endpoint from this request**. That opens a draft with the method, path, and captured body placed in the Test sample. It does not invent a 200 response. Otherwise starts as status 200 and an empty JSON object, marked unsaved, so the author has to choose.

### Noise

The list announces new traffic through the visible count, not by speaking every row. The live region says “3 new requests” at most once every few seconds. Each row still has text for method, path, status, match, and duration.

**Clear** asks: “Clear the visible log for Northwind Billing? Recorded calls stay until log retention deletes them.” Confirm is **Clear log**. Default focus is **Cancel**. After confirm, the list says “The visible log is clear.” It does not pretend the workspace was never called.

Filters: text search, method, status class (2xx, 4xx, 5xx), and match (Matched, Unmatched). Filters do not pause the stream.

## Import and export

### Import OpenAPI

Entry: **Import / export** in the builder. One primary action on that screen: **Choose OpenAPI file**. JSON or YAML.

Steps, listed at the top so the person knows where they are: **File → Review → Conflicts → Done.**

| Step | Behavior |
|---|---|
| File | Drop or browse. A parser error stays on this step and quotes the message. The file is not half-imported. |
| Review | One row per operation: method, path, summary, a checkbox defaulting to on. Servers and security schemes are summarized above the table: “Found bearer auth. It will be added as an auth profile named BearerAuth.” |
| Conflicts | Only if a checked operation has the same method and path as an endpoint already in the workspace. Each conflict is Skip or Replace. Default is Skip. |
| Done | “Created 12, replaced 2, skipped 1.” **Open endpoints.** A failed row names the operation and the reason. The others still import. |

Import does not publish by itself. Imported endpoints are saved as enabled, with Otherwise set from the documented response when one exists, and a JSON object `{}` when it does not. The person lands on the list, not inside a 40-step wizard.

### Export workspace JSON

Secondary action on the same screen: **Download workspace JSON**.

Included: workspace name, endpoints, cases, auth profiles, and file records. Binary bytes are referenced by file name inside a zip when any file is attached. A workspace with no files downloads a single `.json`.

Warning, always visible, not behind a tooltip: “This file includes mock secrets you typed, such as expected tokens. It is not encrypted.”

There is no OpenAPI export in this phase.

Admin can export from a workspace row as well (**Export** on that row). The file is the same. System settings, people, and management keys are not inside a workspace export.

## Keyboard and pointer

| Key | Where | Result |
|---|---|---|
| Ctrl or Cmd + S | Editor | Save endpoint |
| Ctrl or Cmd + Enter | Test tab | Send sample |
| `/` | Endpoint list | Focus search, unless an editor has focus |
| Esc | Dialog or menu | Close and return focus to the opener |
| Arrow keys | Tabs, case strip, inspector list | Move |

Hit targets on the stacked layout are at least 44px. On the pointer layout, rows are 32px and icon-only controls still use a 44px hit area.

## Small windows

| Width | Change |
|---|---|
| 1100px and below | Left nav collapses to a button **Menu**. The endpoint list becomes a drawer opened by **Endpoints**. |
| 760px and below | Editor tabs scroll sideways. Inspector detail stacks under the list. Admin tables become one block per row, with the row’s name as the heading. Primary buttons grow to 44px. |

The Test sample and the script share one buffer at every width. Do not show a second copy that can drift.
