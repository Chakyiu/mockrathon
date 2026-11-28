# Mockrathon Phase 1 architecture

Planning only. This document is the technical contract for implementation. It does not add application code.

Screen layout, navigation, and visual design for the Mock Builder and Admin Portal belong to GALA-247 and will live under `docs/design/`. This document fixes the stack, the runtime shape, the data model, and the order of build. GALA-247 should design against the resources and editor kinds named here.

Parent requirements are the six areas in GALA-244: mock engine, scripting, auth simulation, Mock Builder UI, admin portal, and local Docker hosting.

## Decisions

| Area | Choice | Rejected alternative |
| --- | --- | --- |
| Runtime | Node.js 24 LTS (`node:24-bookworm-slim`) | A Go binary is easier to ship, and it cannot enforce a JavaScript heap limit. |
| HTTP | Fastify 5. Two listeners in one process. | One port would reserve URL space the mock API must be free to use. |
| UI | React, Vite, TypeScript. Monaco for JSON, XML, and script editing. | Vue or a second language splits types away from the API. Visual system stays with GALA-247. |
| Database | Kysely. SQLite file by default (`better-sqlite3`). PostgreSQL (`pg`) via a Compose profile. | Drizzle has no single schema that targets both dialects. Hand-written SQL in a shared subset avoids two drifting models. |
| Scripts | `isolated-vm` 6.x in a child process. Node starts with `--no-node-snapshot`. | `node:vm` can time out and cannot cap memory. An in-process isolate would take the ingress down with it if V8 aborts. |
| Repo | pnpm workspace, one application image. | A multi-service deploy fights `docker compose up`. |
| Scale | One app replica. | SQLite plus in-process live logs are the local default. PostgreSQL is a durability option, not a cluster. |

`node:sqlite` is still a release candidate on Node 24 (stable-marking work landed upstream in late November 2026 and is not the baseline this plan depends on). Revisit it when the pinned Node release documents the module as stable. The SQL in this document does not change if the driver changes.

`isolated-vm` is in upstream maintenance mode. The Node 24 line pairs with the 6.x release. The sandbox is a separate process so a future ABI break restarts the worker instead of corrupting the database. Do not pass isolate handles or host functions into user code. The upstream project states that `memoryLimit` is a guideline: hostile scripts can briefly use about two to three times the configured heap. The worker process is the backstop.

Threat model: anyone who can save a script can already operate the server. The sandbox exists so a runaway loop or a huge allocation does not kill mock serving. It is not a boundary for anonymous multi-tenant code execution.

## How it runs

`docker compose up` starts one `app` service and a named volume. The image contains the server and the built SPA.

| Port | Env | Role |
| --- | --- | --- |
| 8080 | `MOCKRATHON_INGRESS_PORT` | Mock traffic only. No admin routes. |
| 8088 | `MOCKRATHON_CONTROL_PORT` | Session API, static SPA, inspector WebSocket. |

Both bind to loopback in the default Compose file. `docker-compose.portainer.yml` is the stack to paste or Git-deploy in Portainer: it pulls the published image and publishes 8080 and 8088 on the host. TLS is a reverse proxy in front of these ports, not a feature of the app.

```yaml
services:
  app:
    build: .
    environment:
      MOCKRATHON_DATA_DIR: /data
      DATABASE_URL: sqlite:///data/mockrathon.db
      POSTGRES_HOST: postgres
      POSTGRES_USER: mockrathon
      POSTGRES_PASSWORD: mockrathon
      POSTGRES_DB: mockrathon
      NODE_OPTIONS: --no-node-snapshot
    volumes:
      - mockrathon-data:/data
    ports:
      - "127.0.0.1:8080:8080"
      - "127.0.0.1:8088:8088"
  postgres:
    profiles: ["postgres"]
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: mockrathon
      POSTGRES_PASSWORD: mockrathon
      POSTGRES_DB: mockrathon
    volumes:
      - mockrathon-pg:/var/lib/postgresql/data
volumes:
  mockrathon-data:
  mockrathon-pg:
```

`docker compose --profile postgres up` starts Postgres 17. When `POSTGRES_HOST` resolves, and `DATABASE_URL` is unset or left at `sqlite:///data/mockrathon.db`, the process opens `postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@postgres:5432/$POSTGRES_DB` and does not create the SQLite file. Without the profile the name does not resolve, so `docker compose up` stays on SQLite. Asset bytes stay on the volume either way, under `/data/assets/{projectId}/{assetId}`.

Contributor loop is the same image (`docker compose up`) plus a bind mount for TypeScript when developing. A host `pnpm dev` is optional and is not the supported path on machines that cannot build the `isolated-vm` native addon. Milestones before the sandbox do not load that addon.

## Components

```mermaid
flowchart TB
  subgraph host [Single app container]
    ingress["Ingress :8080"]
    control["Control API and SPA :8088"]
    worker["Sandbox worker"]
    ingress -->|stdio JSON request and response| worker
  end
  db[("SQLite file or Postgres")]
  vol["Asset volume"]
  client["Client under test"] --> ingress
  browser["Operator browser"] --> control
  ingress --> db
  ingress --> vol
  control --> db
  control --> vol
```

- **Ingress** resolves the project, matches a mock, runs auth simulation, builds the response, applies delay, and appends a request log.
- **Control API** is the only writer of mocks, users, and settings. The SPA is static files on this same listener.
- **Sandbox worker** is spawned by the server and supervised. One execution uses a fresh isolate. If the process exits, the supervisor starts another and the in-flight call returns a script error. The database connection stays in the parent.
- **Database** holds metadata and logs. **Asset volume** holds binary response bodies.

There is no queue and no second deployable. Live inspector events are an in-process fanout on the control listener. That is valid only while a single replica is the supported deployment, which it is.

## Mock request path

Public mock URL:

`http://localhost:8080/p/{projectSlug}/{path}`

The `{path}` may be empty. Operators configure clients with that base URL. A mock whose template is `/orders/:id` is called as `/p/{slug}/orders/42`.

Paths under `/p/{slug}/.mockrathon/` are reserved. User mocks cannot use that prefix. The mock OAuth server and the JWT JWKS document live there.

```mermaid
sequenceDiagram
  participant C as Client
  participant I as Ingress
  participant D as Database
  participant S as Sandbox worker
  C->>I: HTTP /p/{slug}/...
  I->>D: Project, enabled mocks, auth profile
  alt reserved .mockrathon route
    I-->>C: OAuth or JWKS handler
  else no mock matches
    I-->>C: 404 and X-Mockrathon-Matched no
  else matched
    I->>I: Run auth profile
    alt credential rejected
      I-->>C: 401 or 403, script not run
    else static body
      I->>I: Sleep delay_ms
      I-->>C: Status, headers, body
    else script body
      I->>S: JSON copy of the request, timeout, memory cap
      S-->>I: Result or error
      I->>I: Sleep delay_ms
      I-->>C: Status, headers, body
    end
  end
  I->>D: request_logs row, auth headers redacted
```

Match order, among enabled mocks in the project:

1. HTTP method equals the mock method, or the mock method is `*`.
2. Path template matches. A template is slash-separated: a static segment, `:param`, or a trailing `*`. The trailing wildcard is the only one allowed, and it must be the last segment.
3. Query, header, and body predicates on the mock all pass. Predicates are AND. A mock with no predicates passes this step.
4. Rank the survivors. More static segments wins. Then higher `priority`. Then more predicates. Then later `updated_at`.

No survivor: `404` with `Content-Type: application/json`, body `{"error":"no_mock_matched"}`, and `X-Mockrathon-Matched: no`. A mock that itself returns 404 is different: it is served with `X-Mockrathon-Matched: yes` and `X-Mockrathon-Mock-Id`. Projects can turn those diagnostic headers off when the mock must look like the real upstream.

Body predicates and the object handed to a script see at most `max_match_body_bytes` (default 1 MiB, hard cap 5 MiB). Larger request bodies set `bodyTruncated` and do not satisfy a body predicate. Response binaries are files on the volume and are not subject to that cap; upload size for assets defaults to 25 MiB.

`delay_ms` is applied after the body is ready and before the bytes are written, so a slow script does not get the delay added twice. Cap is 60 seconds. Delay does not hold an isolate.

## Requirement coverage

### 1. Mock API engine

A mock stores method, path template, priority, enable flag, delay, status, response headers, and a body kind: `empty`, `json`, `xml`, `text`, or `binary`.

Predicates:

- Query and headers: `eq`, `contains`, `exists`, `absent`. Header names are compared case-insensitively.
- JSON body: a partial object match (every expected key equals the candidate at that path).
- Raw body: exact string, used for XML and text.

Binary responses point at an asset row. The file is streamed from the volume with the stored content type. JSON and XML are stored as text and returned with `application/json` or `application/xml` unless the mock sets its own `Content-Type`.

### 2. Scripting engine

`response_mode` is `static` or `script`. Script source must define `function handle(request)`. The worker evaluates the source and calls `handle` with a structured clone. There is no `require`, `fetch`, filesystem, or host callback.

`request` fields: `method`, `path` (after the project prefix), `params`, `query`, `headers` (lower-cased names), `bodyText`, `bodyJson` (only when the body is valid JSON), `bodyTruncated`, `project` (`id`, `slug`), `mock` (`id`, `name`).

`handle` returns:

- `status` (default 200)
- `headers` (string to string)
- one of `body` (JSON-serializable; objects are serialized and `Content-Type: application/json` is set when missing), `bodyText`, or `bodyBase64`

`bodyBase64` is capped at 1 MiB decoded. Timeout default 250 ms, configurable per mock, hard max 2000 ms from system settings. Isolate `memoryLimit` default 16 MB, hard max 64 MB. The library floor is 8 MB.

Timeout, thrown error, or memory abort: HTTP 500, body `{"error":"script_failed"}`, header `X-Mockrathon-Script-Error: 1`, message stored on the request log only. The isolate is disposed. The worker stays up unless the process itself died.

### 3. Authentication simulation

Two different mechanisms, kept apart on purpose:

- **Platform auth** protects the control API (operators, RBAC, platform API keys).
- **Mock auth** is what the client under test must present. It never grants access to the control API.

Each project has at most one default auth profile. A mock with `auth_mode = inherit` uses it. `auth_mode = profile` points at a profile owned by that mock, including kind `none`, so a single route can be public inside a project that defaults to bearer auth.

Evaluation happens after the route matches and before the static body or the script. Failure does not run the script. Default failure statuses: 401 for missing or bad credentials, 403 when the credential is valid and the scope or role is not. Profiles may override those statuses.

| Kind | Behavior |
| --- | --- |
| `none` | Always passes. |
| `basic` | Users in `config_json`. Realm `Mockrathon`. Fixture passwords, compared in constant time. |
| `bearer` | Opaque token list. Header `Authorization: Bearer`. |
| `jwt` | HS256 validate against the profile secret, plus `iss`, `aud`, and `exp`. Control API mints a test token for the same profile. JWKS is out of the first slice; RS256 can follow inside the same milestone if HS256 tests are already green. |
| `api_key` | `in` is `header` or `query`, plus the parameter name and a list of accepted keys. |
| `oauth2` | Mock authorization server. See below. |
| `digest` | RFC 2617 MD5, `qop=auth`, nonce cache in memory. Acceptance uses published test vectors. |
| `custom_header` | Every listed header must match exactly. |
| `signature` | HMAC-SHA256, hex, over `METHOD + "\n" + PATH + "\n" + hex(sha256(body))`. Header name is configurable. `PATH` is the path the client used, including `/p/{slug}`. |

OAuth2, on the ingress, under the project:

- `GET /p/{slug}/.mockrathon/oauth/authorize` — authorization code flow. Consent is simulated and allowed unless the profile sets `auto_approve` false, in which case the redirect carries `access_denied`. PKCE `S256` is accepted and checked on the token exchange.
- `POST /p/{slug}/.mockrathon/oauth/token` — `authorization_code` and `client_credentials`. Access tokens are HS256 JWTs (`scope`, `client_id`, `exp`) signed with the profile secret. Codes are one-time rows. Refresh tokens are optional inside this milestone and are not required for it to be done.

A protected mock with kind `oauth2` requires a bearer access token from that project whose scope list contains every scope on the profile.

Fixture secrets (basic passwords, tokens, HMAC secrets, OAuth client secrets) are test data the operator typed. They are stored so the ingress can validate them. They are redacted from request logs and from audit metadata. Platform API keys are not fixture secrets: only a SHA-256 hash and a display prefix are stored, and the plaintext is returned once at creation.

Redacted before a request log or inspector event is emitted: `authorization`, `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`, the configured API-key header, and the configured API-key query parameter. Body preview is the first 4096 characters, or `<binary N bytes>` when the content type is not text, JSON, or XML.

### 4. Mock Builder UI

The control API below is the contract. GALA-247 specifies the screens. The SPA talks only to port 8088.

Editors the UI must host, because the engine stores these shapes: Monaco for JSON body, XML body, and `handle` source; a file control for binary assets with content type and size; a try-it action that calls the ingress and shows status, headers, and body. The inspector subscribes to `GET /ws/projects/:projectId/traffic` (session cookie) and also reads history from the request-log endpoint.

### 5. Admin portal

Same SPA, same session, routes under the admin section GALA-247 draws. System admins manage users and installation settings. Project owners and admins manage members, platform API keys, and project settings. Usage numbers are SQL aggregates over `request_logs` (count, match rate, status class, mean duration) for the last 24 hours. There is no metrics database.

Import and export:

- OpenAPI 3 JSON or YAML creates folders from tags and mocks from path operations. An example response becomes the static body. Security schemes are returned as suggested profiles the operator confirms. They are not applied automatically, because the document does not contain fixture credentials.
- Workspace export is `mockrathon.workspace.v1` JSON: project settings, folders, mocks, auth profiles, OAuth clients (no secret hashes; secrets are omitted), and asset metadata. A companion zip holds asset bytes when any exist. Import replaces nothing silently; it creates a new project.

Audit rows are written for mock create/update/delete, member changes, platform key create/revoke, settings changes, auth profile changes, and import/export. Request logs are not audit logs.

### 6. Self-hosted and local

Default data directory is the Compose volume. SQLite file `mockrathon.db` on that volume, `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout = 5000`. No network call is required to boot. Optional Postgres is the only additional service, and only when the profile is selected.

First boot, if `users` is empty:

- If `MOCKRATHON_BOOTSTRAP_EMAIL` and `MOCKRATHON_BOOTSTRAP_PASSWORD` are set, create a system admin.
- Otherwise the control UI shows a one-time setup form. The form is accepted only from a loopback connection.

Passwords use Node `crypto.scrypt` (N=16384, r=8, p=1), stored as `scrypt$N$r$p$salt$hash`. Sessions are random tokens stored as a SHA-256 hash, cookie `mockrathon_session`, `HttpOnly`, `SameSite=Lax`.

## Control API

JSON. Session cookie or `Authorization: Bearer` with a platform API key. Platform keys are scoped to one project or to every project the user already belongs to. They cannot be used on the ingress.

| Method and path | Purpose |
| --- | --- |
| `POST /api/setup` | First admin, only when no users exist. |
| `POST /api/session`, `DELETE /api/session` | Login and logout. |
| `GET /api/me` | Current user and project memberships. |
| `GET/POST /api/users` | System admin. |
| `PATCH /api/users/:userId` | Disable, or grant and revoke system admin. |
| `GET/POST /api/projects` | List and create. |
| `GET/PATCH/DELETE /api/projects/:projectId` | Settings live on the project. |
| `GET/POST /api/projects/:projectId/members` | |
| `PATCH/DELETE /api/projects/:projectId/members/:userId` | |
| `GET/POST /api/projects/:projectId/api-keys` | Create returns the plaintext once. |
| `DELETE /api/projects/:projectId/api-keys/:keyId` | Revoke. |
| `GET/POST /api/projects/:projectId/folders` | |
| `PATCH/DELETE /api/projects/:projectId/folders/:folderId` | |
| `GET/POST /api/projects/:projectId/mocks` | |
| `GET/PATCH/DELETE /api/projects/:projectId/mocks/:mockId` | |
| `GET/POST /api/projects/:projectId/auth-profiles` | |
| `PATCH/DELETE /api/projects/:projectId/auth-profiles/:profileId` | |
| `POST /api/projects/:projectId/auth-profiles/:profileId/mint` | JWT test token. |
| `GET/POST /api/projects/:projectId/oauth-clients` | |
| `DELETE /api/projects/:projectId/oauth-clients/:clientId` | |
| `POST /api/projects/:projectId/assets` | Multipart upload. |
| `GET /api/projects/:projectId/assets/:assetId` | Metadata. Bytes are served from the ingress when a mock points at the asset, and from this route for the builder preview. |
| `GET /api/projects/:projectId/request-logs` | Newest first, cursor pagination. |
| `GET /ws/projects/:projectId/traffic` | Live log events. |
| `GET /api/audit-logs` | Filter by project and actor. |
| `GET /api/metrics/summary` | Aggregates described above. |
| `POST /api/projects/:projectId/import/openapi` | |
| `GET /api/projects/:projectId/export` | Workspace JSON or zip. |
| `GET/PATCH /api/settings` | Installation settings. System admin. |

RBAC on every control route. Ingress does not consult this table.

| Action | viewer | editor | admin | owner | system admin |
| --- | --- | --- | --- | --- | --- |
| Read mocks, logs, assets | yes | yes | yes | yes | every project |
| Create and edit mocks, folders, assets, auth profiles | | yes | yes | yes | |
| Project settings, platform keys, import/export | | | yes | yes | |
| Manage members | | | yes, cannot change the owner | yes | |
| Delete project | | | | yes | yes |
| Users and installation settings | | | | | yes |

Project roles are `owner`, `admin`, `editor`, `viewer`. The creator is `owner`. `is_system_admin` is a column on the user, not a project role. Custom roles are a non-goal.

## Database schema

One SQL script is applied to both databases. Allowed column types are `TEXT`, `INTEGER`, and `BIGINT`. Primary keys are UUID strings from `crypto.randomUUID()`. JSON documents are `TEXT`. Booleans are `INTEGER` 0 or 1. Timestamps are Unix milliseconds stored as `BIGINT`: PostgreSQL `INTEGER` is 32-bit and cannot hold them, and SQLite stores `BIGINT` as an integer. No `BOOLEAN`, `JSONB`, `UUID`, `ENUM`, `SERIAL`, or database-specific JSON operators. Application code parses JSON.

Partial unique indexes are used once, and both SQLite and PostgreSQL support them.

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_system_admin INTEGER NOT NULL DEFAULT 0,
  disabled_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE platform_api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at BIGINT NOT NULL,
  last_used_at BIGINT,
  revoked_at BIGINT
);

CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE auth_profiles (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  mock_id TEXT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  config_json TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX auth_profiles_one_project_default
  ON auth_profiles(project_id)
  WHERE mock_id IS NULL;

CREATE TABLE mocks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  method TEXT NOT NULL,
  path_template TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  match_query_json TEXT,
  match_headers_json TEXT,
  match_body_json TEXT,
  delay_ms INTEGER NOT NULL DEFAULT 0,
  response_status INTEGER NOT NULL DEFAULT 200,
  response_headers_json TEXT NOT NULL DEFAULT '[]',
  body_kind TEXT NOT NULL,
  body_text TEXT,
  asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  response_mode TEXT NOT NULL DEFAULT 'static',
  script_source TEXT,
  auth_mode TEXT NOT NULL DEFAULT 'inherit',
  auth_profile_id TEXT REFERENCES auth_profiles(id) ON DELETE SET NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX mocks_project_method ON mocks(project_id, method);

CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  client_secret_hash TEXT NOT NULL,
  redirect_uris_json TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE (project_id, client_id)
);

CREATE TABLE oauth_codes (
  code_hash TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scope TEXT NOT NULL,
  code_challenge TEXT,
  code_challenge_method TEXT,
  expires_at BIGINT NOT NULL,
  consumed_at BIGINT
);

CREATE TABLE request_logs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  mock_id TEXT,
  received_at BIGINT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  query_json TEXT,
  headers_json TEXT,
  body_preview TEXT,
  body_truncated INTEGER NOT NULL DEFAULT 0,
  auth_result TEXT NOT NULL,
  matched INTEGER NOT NULL,
  response_status INTEGER,
  duration_ms INTEGER NOT NULL,
  script_error TEXT
);

CREATE INDEX request_logs_project_time ON request_logs(project_id, received_at);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  project_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata_json TEXT,
  created_at BIGINT NOT NULL
);

CREATE INDEX audit_logs_project_time ON audit_logs(project_id, created_at);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);
```

`auth_profiles.mock_id` is intentionally not a foreign key. The mock row and the profile row would otherwise form a cycle (`mocks.auth_profile_id` and `auth_profiles.mock_id`). The application writes both in one transaction and rejects a `mock_id` that is missing or belongs to another project. Deleting a mock deletes profiles whose `mock_id` is that mock. Deleting a profile sets the mock back to `auth_mode = inherit` in the same transaction. The partial unique index enforces a single project default (`mock_id` null).

`settings_json` on a project holds CORS (`enabled`, `allow_origin`), whether diagnostic match headers are sent, log retention days, and optional overrides for script timeout and memory. Installation `settings` keys are the hard caps and defaults: `script_timeout_ms_default`, `script_timeout_ms_max`, `script_memory_mb_default`, `script_memory_mb_max`, `request_log_retention_days` (default 14), `request_log_preview_chars` (default 4096), `max_match_body_bytes`, `max_asset_bytes`. A hourly timer deletes request logs older than the retention window, in batches.

`platform_api_keys.project_id` null means every project the owning user can access. Ingress traffic is not authenticated with these keys.

## Repository layout

```text
mockrathon/
  package.json
  pnpm-workspace.yaml
  Dockerfile
  docker-compose.yml
  .env.example
  README.md
  docs/
    phase-1-architecture.md
    design/                      # GALA-247, not created by this plan
  apps/
    server/
      src/
        index.ts                 # listens on both ports, supervises the worker
        ingress/                 # resolve, match, auth, respond, log
        control/                 # REST and websocket
        sandbox/                 # parent-side client of the worker
        worker.ts                # isolated-vm process entry
    web/
      src/
        builder/
        admin/
        inspector/
  packages/
    db/
      migrations/                # portable SQL, applied in order to either dialect
      src/                       # Kysely Database type and repositories
    shared/
      src/                       # zod types for mocks, auth config, script result
```

`packages/db` exports repositories (`insertMock`, `listMatchCandidates`, `appendRequestLog`, and so on). Call sites do not branch on dialect. The only dialect branch is the connection factory: `DATABASE_URL` starting with `postgres` uses `pg`, anything else opens the SQLite file. CI applies the same migration directory to in-memory SQLite and to Postgres.

`packages/shared` is imported by the server and the web app so a mock payload has one type.

## Implementation milestones

Each milestone is one PR and is done only when its check passes. Engine milestones use the control API and `curl`. They do not wait for GALA-247. The builder and admin screens do.

| Milestone | Delivers | Done when |
| --- | --- | --- |
| M0 Scaffold | pnpm workspace, Fastify process, Docker image, empty SQLite file on the volume, health on the control port. Sandbox addon is not loaded. | `docker compose up` then `curl` health returns 200, and a request to the ingress returns the unmatched-mock 404. |
| M1 Static JSON mocks | Control CRUD for projects and mocks. Ingress matches method and path params, status, headers, JSON body, delay. | Integration test creates a mock and `curl`s `/p/{slug}/items/:id`. Body and status match. Elapsed time is at least `delay_ms`. A second test hits an unknown path and gets `X-Mockrathon-Matched: no`. |
| M2 Matchers and bodies | Query, header, and JSON predicates, priority, XML and text, binary upload and streamed download. | Two mocks share a path; the predicate selects the intended one. A binary response is byte-identical to the uploaded file. |
| M3 Script sandbox | Worker process, `handle(request)`, timeout, memory limit. | An infinite loop returns `script_failed` within the hard timeout and a following request still succeeds. An allocation loop disposes the isolate and the parent process is still serving. |
| M4 Auth simulation | Inherit versus override. Kinds: none, basic, bearer, jwt (validate and mint), api key, oauth2 (authorize, token, PKCE, client credentials, scope), digest, custom header, signature. | For each kind, a missing credential is 401 and does not run a script, and a valid credential returns the mock body. Digest uses RFC test vectors. OAuth authorization-code with PKCE completes with `curl`. |
| M5 Mock Builder | SPA for projects, folders, mock editor, Monaco, asset upload and preview, try-it. Follows `docs/design/` from GALA-247. | A browser test creates a JSON mock and the ingress returns it. If design files are not in the repo yet, this milestone stays unstarted. |
| M6 Inspector | `request_logs`, redaction, retention prune, WebSocket tail, history API. | After `curl`, the log API shows the call within a second, and `Authorization` is not present in the stored headers. |
| M7 Admin and RBAC | Users, bootstrap, sessions, project roles, platform API keys, installation settings. Enforcement on the control API. | A viewer `POST` to create a mock is rejected. A system admin can disable a user and that session stops working. |
| M8 Import, export, audit, metrics | OpenAPI 3 import, workspace export and import, audit rows, summary metrics. | Importing a fixture OpenAPI creates the expected methods and paths. Export then import yields a second project whose ingress serves the same static mock. The mutation wrote an audit row. |
| M9 Postgres profile | Same migrations on Postgres 17. Compose profile. | The M1 integration test runs once against SQLite and once against Postgres. |

M6 can start as soon as M1 is writing responses; it does not depend on M4 or M5. M7 can start after M1. M5 is the only milestone gated on the design docs. Suggested serial order for one implementer is the table order, with M6 and M7 pulled forward once M1 is green if a second person is available.

## Non-goals

- More than one app replica, or using Postgres as a clustering plan.
- gRPC, GraphQL, and WebSocket mocking.
- A record-and-replay proxy.
- Custom RBAC roles.
- Terminating TLS inside the Node process.
- Treating user scripts as untrusted code from the open internet.

## Risks

- **`isolated-vm` plus Node ABI.** Pin Node 24 and `isolated-vm` 6.x in the image. The worker is disposable. Upgrading Node is a planned pin change, not a casual base-image bump.
- **Two databases.** The portable SQL rules above are the mitigation. M9 fails if a migration uses a type that only one engine accepts.
- **Design overlap.** This plan does not specify screens. Implementation of M5 waits for `docs/design/` so the builder is not built twice.
- **Memory limit softness.** A script can exceed `memoryLimit` for a short window. The worker is a separate process; the parent fails that request and continues. Do not document the limit as a hard byte ceiling.
