# Information architecture

## Job of the product

Get a local URL to return the response you intended, then see the calls that hit it.

The builder is organized around the endpoint being edited. The inspector is evidence. Admin is the install, not the mock.

## Two shells

| Shell | Who | Entry |
|---|---|---|
| Mock Builder | Anyone who can open a workspace | `/w/:workspaceId/endpoints` |
| Admin Portal | Roles that include an admin permission | `/admin` |

The account menu shows **Admin** only when the signed-in role has at least one admin permission. There is no admin item in the builder’s left navigation.

Suggested routes, so a case, a request, and an audit row can be shared:

| Screen | Route |
|---|---|
| Endpoint editor | `/w/:workspaceId/endpoints/:endpointId?case=&tab=` |
| Inspector | `/w/:workspaceId/inspector?request=` |
| Auth profiles | `/w/:workspaceId/auth` |
| Files | `/w/:workspaceId/files` |
| Import / export | `/w/:workspaceId/transfer` |
| Workspace settings | `/w/:workspaceId/settings` |
| Admin sections | `/admin/overview`, `/admin/people`, `/admin/roles`, `/admin/workspaces`, `/admin/keys`, `/admin/audit`, `/admin/settings` |

## Builder navigation

Header, left to right:

1. **Mockrathon** mark, links to the current workspace’s endpoint list.
2. **Workspace switcher.** Name of the current workspace. Switching asks what to do with unsaved editor changes: Save, Discard, or Stay.
3. **Base URL** and **Copy**. This is what a client should call, including a workspace prefix when there is one.
4. **Inspector pulse.** Count of requests in the last minute, links to the inspector. Reads as “Live” plus the count, not as a bare dot.
5. **Account.** Name, role, sign out, and Admin when allowed.

Left navigation, top to bottom. One current item.

| Item | Purpose |
|---|---|
| Endpoints | List and editor. Default landing after sign-in. |
| Inspector | Traffic for this workspace. |
| Auth profiles | Reusable auth definitions. One active profile is the workspace default; endpoints can inherit it. |
| Files | Binary bodies stored for this workspace. |
| Import / export | OpenAPI in, workspace JSON out. |
| Workspace | Name, default auth profile, disable workspace. |

Six items. Nothing else belongs in this list.

## Endpoint model in the UI

An endpoint is one HTTP method plus one path template.

Under it, **cases** run left to right across the editor. The first match wins:

| Case | Conditions | Response |
|---|---|---|
| Named cases | Query, header, and body conditions. All must match. | Status, delay, headers, body |
| Otherwise | None. Always last. Cannot be deleted. | The fallback response |

Path parameters come from the template (`:invoiceId`). They are visible on the Match tab and are not re-typed as conditions.

A disabled endpoint stays in the list, labeled **Off**, and is not matched. Callers get the same unmatched result as an unknown route.

## Admin navigation

| Item | Purpose | Primary action |
|---|---|---|
| Overview | A few usage figures for this install | None. This view is for reading. |
| People | Accounts and workspace access | Invite person |
| Roles | Preset and custom permissions | New custom role |
| Workspaces | Create, rename, archive | New workspace |
| Management keys | Keys that call Mockrathon’s management API | New management key |
| Audit log | Who changed what | None. Filter is the action. |
| Settings | Port, database, retention, script limits, upload cap | Save settings |

**Management keys are not mock credentials.** Mock API keys, bearer tokens, and OAuth clients live in the builder under Auth profiles. The admin screen title is **Management keys**, and the empty copy says they grant access to this install, not to a mocked API.

## Screen inventory

| Screen | Shell | Notes |
|---|---|---|
| First run | Signed out | Create the owner and the first workspace. |
| Sign in | Signed out | Returning installs. |
| Endpoint list + editor | Builder | Primary screen. |
| Inspector | Builder | |
| Auth profiles | Builder | |
| Files | Builder | |
| Import / export | Builder | |
| Workspace settings | Builder | |
| Overview | Admin | |
| People | Admin | |
| Roles | Admin | |
| Workspaces | Admin | |
| Management keys | Admin | |
| Audit log | Admin | |
| System settings | Admin | |

## Flows

### Create a mock and try it

```mermaid
flowchart TD
  list[Endpoint list] --> draft[New endpoint: method and path]
  draft --> check{Path is valid and this method is free?}
  check -->|No| draft
  check -->|Yes| otherwise[Otherwise case: status and body]
  otherwise --> extra{Need more than a static body?}
  extra -->|Conditional response| caseAdd[Add a case and set conditions]
  extra -->|Dynamic body| script[Script tab]
  extra -->|Protected route| auth[Auth tab]
  extra -->|File response| binary[Binary format]
  extra -->|No| save[Save]
  caseAdd --> save
  script --> save
  auth --> save
  binary --> save
  save --> saved{Saved?}
  saved -->|No| otherwise
  saved -->|Yes| tryIt[Test tab or any client against the base URL]
  tryIt --> log[Inspector shows the call and the matched case]
```

### Change an existing mock

```mermaid
flowchart TD
  open[Open a route from the list or a shared link] --> edit[Edit the selected case]
  edit --> leave{Leave the page with unsaved changes?}
  leave -->|Stay| edit
  leave -->|Discard| gone[Changes dropped]
  leave -->|Save| check{Valid?}
  check -->|No| edit
  check -->|Yes| stored[Saved. Inspector uses the new behavior on the next call]
```

### Turn an unmatched call into a route

```mermaid
flowchart TD
  client[Client calls a path with no endpoint] --> row[Inspector row: Unmatched]
  row --> make[Create endpoint from this request]
  make --> editor[Editor opens with method, path, and the captured body as the test sample]
  editor --> save[Set Otherwise and save]
```

### Import an OpenAPI file

```mermaid
flowchart TD
  file[Choose a JSON or YAML file] --> parse{Parsed?}
  parse -->|No| file
  parse -->|Yes| review[Review operations. Uncheck any to skip]
  review --> clash{Any method and path already exist?}
  clash -->|Yes| resolve[Per row: Skip or Replace]
  clash -->|No| run[Import]
  resolve --> run
  run --> done[Summary: created, replaced, skipped. Link to the endpoint list]
```

### Invite someone and grant a workspace

```mermaid
flowchart TD
  people[People] --> invite[Invite: email, role, workspaces]
  invite --> send{Invite saved?}
  send -->|No| invite
  send -->|Yes| list[Person appears as Invited until first sign-in]
  list --> audit[Audit row: person invited]
```

## Default roles

These are the presets. A custom role is a copy of a preset with boxes changed. Only an owner can change the Owner preset. Preset roles cannot be deleted. A role that still has people assigned cannot be deleted either.

| Permission | Owner | Maintainer | Author | Viewer |
|---|---|---|---|---|
| See workspace and endpoints | yes | yes | yes | yes |
| Edit endpoints, files, auth profiles | yes | yes | yes | no |
| Inspector | yes | yes | yes | yes |
| Import and export | yes | yes | yes | no |
| Workspace settings | yes | yes | no | no |
| People and roles | yes | no | no | no |
| Workspaces, management keys, system settings | yes | no | no | no |
| Audit log | yes | yes | no | no |

A viewer’s editor is read-only: fields are visible, Save is absent, and the Test tab still sends a call.

## First-run and sign-in

First run, when no owner exists:

1. Your name
2. Email
3. Password and confirmation
4. First workspace name (default “Local”)
5. Primary action: **Create install**

The next visit is sign-in: email, password, **Sign in**. Failed sign-in stays on the field: “Email or password does not match.” No hint about which one.

Local single-user installs still use this screen. There is no cloud account and no “continue with” provider.

## What this direction leaves out

- A marketplace, teams beyond the roles above, or billing.
- OpenAPI **export**. The required direction is OpenAPI import and workspace JSON export.
- A second visual theme.
- Editing more than one endpoint at a time. One editor is open. The list is navigation, not a second editor.
