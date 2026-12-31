# Mockrathon UI design pack

Design specification and interactive prototypes for the Mock Builder, Inspector, and Admin Portal. These files define the **Precision Studio** visual system before changes are applied to `apps/web`.

Open the prototypes directly in any browser from `docs/design/prototypes/` (no build step or local server required):

| Prototype | What it shows |
|---|---|
| `prototypes/builder.html` | Endpoint list and editor: folders, identity bar, numbered cases, Overview, Match, Respond (JSON/XML/Text/Binary/None/Script), Script, Auth, Test, Auth profiles, Files, Import / export, Workspace settings, empty/loading/error/read-only states |
| `prototypes/inspector.html` | Live request log, filter toolbar, semantic method & status pills, stacked Request/Match/Response detail, live arrival flash, pause, disconnect, reconnecting, empty, cleared |
| `prototypes/admin.html` | Overview KPIs & busiest routes, People + workspace access, Roles permission matrix, Workspaces, Management keys + one-time secret dialog, Audit log with expandable event details, System settings + danger confirmations |

The standalone HTML prototypes use a zero-network system font fallback stack (`Segoe UI Variable` / `-apple-system` + `Cascadia Mono` / `SF Mono` / `JetBrains Mono` if installed). The product app (`apps/web`) bundles `Plus Jakarta Sans` and `JetBrains Mono` as specified in `visual-direction.md`.

## Assumptions

- **Audience.** Developers building and testing mock APIs locally, plus the person administering a self-hosted instance for a small team.
- **Platform.** Desktop web, pointer first, responsive down to 1100px (drawer nav + drawer endpoint list) and 760px (stacked editor and inspector detail).
- **One product, two shells.** The builder is the daily workbench. Admin is a separate shell for people, roles, workspaces, management keys, audit logs, and system settings. Authors without admin permissions do not see Admin in navigation.
- **Information architecture unchanged.** This visual redesign refreshes color, typography, surfaces, elevation, component craft, and visual density while preserving the existing routes, navigation structure, and product behavior shipped in `apps/web`.
- **Theme.** Cool architectural workbench (`--canvas` / `--surface` / cobalt primary accent) paired with a deep obsidian code instrument (`--well`) for code, scripts, and captured payloads. Appearance is Light, Dark, or System. Default is Light. The well stays obsidian in both Light and Dark.

## How the pack maps to the product

| File | Covers |
|---|---|
| `visual-direction.md` | Precision Studio direction, typography, color tokens, contrast pairs, spacing, radii, elevation, controls, motion |
| `screen-specs.md` | Shared chrome, regions, controls, copy, and resting/empty/loading/error states for every screen |
| `multiple-auth-profiles.md` | Multi-profile Auth profiles model and web UI spec: create, list, select/open, active default, and switching states |
| `ux-notes.md` | Syntax-highlighted editors, binary bodies, real-time inspector, import/export, keyboard and small-window contracts |
| `information-architecture.md` | Navigation, routes, endpoint/case model, user flows, role matrix |
