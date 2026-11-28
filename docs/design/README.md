# Mockrathon Phase 1 UI direction

Design only. These files specify the Mock Builder and the Admin Portal. They are not the application.

Open the prototypes in a browser from `docs/design/prototypes/`:

| Prototype | What it shows |
|---|---|
| `prototypes/builder.html` | Endpoint list and editor: cases, match, respond, script, auth, test, binary body, empty and error states |
| `prototypes/inspector.html` | Live request log, match detail, pause, disconnect, empty |
| `prototypes/admin.html` | Overview, people, roles, workspaces, management keys, audit, system settings |

The type in the HTML files is a local stand-in (Segoe UI, Cascadia Mono). The specified faces are in `visual-direction.md`.

## Assumptions

- **Audience.** People building mock APIs on their own machine, and the person who administers that install. Often the same person. Sometimes a small team on one self-hosted instance.
- **Platform.** Desktop web, pointer first, useful down to about 1100px wide. Below that, navigation and the endpoint list collapse. Phone-width authoring is out of scope. The inspector remains readable when stacked.
- **One product, two shells.** The builder is the daily tool. Admin is a separate place for people, roles, workspaces, management keys, audit, and system settings. Authors do not see admin in the builder navigation.
- **Workspace is the noun.** The parent brief says “projects/workspaces.” This direction uses **workspace** for the container a caller hits and an author edits. There is no second level above it.
- **Served URL.** Authors write route paths (`/v1/customers/:customerId`). The header shows the workspace base URL. The first workspace is the server root (`http://127.0.0.1:4010`). Later workspaces are prefixed (`http://127.0.0.1:4010/w/partner-sandbox`). The prefix is not repeated inside the path field.
- **Cases.** One route has ordered cases. Each case has match conditions and one response. The last case is **Otherwise** and has no conditions. First match wins.
- **Script contract shown in the prototypes** (`respond(req)` → status, headers, body) is a UX stand-in so the editor has something concrete to hold. The engine’s real contract can differ without changing the screen structure.
- **Theme.** Light bench, dark wells for code and logs. No theme switch in Phase 1.
- **No existing brand system.** This pack is the visual direction for the product. It is not a component library.

## How the pack maps to the product

| File | Covers |
|---|---|
| `information-architecture.md` | Navigation, screen list, create / edit / test, inspector, admin |
| `screen-specs.md` | Regions, actions, and states for each key screen |
| `ux-notes.md` | Editors, binary upload and preview, inspector, import / export |
| `visual-direction.md` | Type, color, spacing, motion |

Parent requirements: builder UI is §4, admin portal is §5.
