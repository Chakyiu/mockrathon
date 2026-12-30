# Mockrathon

Mockrathon is a self-hosted developer tool for creating, managing, and testing mock APIs entirely on a local machine. It is meant to be easy to run and self-host with Docker, with no required cloud services.

![Mock Builder endpoint editor](docs/images/mock-builder-endpoint-editor.png)

*The Mock Builder endpoint editor for creating and tuning mock API responses.*

Phase 1 technical plan: [docs/phase-1-architecture.md](docs/phase-1-architecture.md).

Phase 1 UI direction for the Mock Builder and Admin Portal: [docs/design/README.md](docs/design/README.md). Open the HTML prototypes in `docs/design/prototypes/` in a browser.

Appearance is Light, Dark, or System. Default is Light.

## Run

```bash
docker compose up --build
```

The app listens on two ports, published on loopback:

- Ingress `http://127.0.0.1:8080` — mock traffic. A request that matches no mock is `404` `{"error":"no_mock_matched"}` and `X-Mockrathon-Matched: no`.
- Control `http://127.0.0.1:8088/health` — `200` `{"status":"ok"}`. Projects and static JSON mocks are created on this port.

SQLite is the file `/data/mockrathon.db` on the `mockrathon-data` volume. A mock with `"response_mode": "script"` runs `function handle(request)` in a child process. The default limit is 250 ms and 16 MB; project settings `script_timeout_ms` and `script_memory_mb` can raise that up to 2000 ms and 64 MB. A timeout, thrown error, or memory abort is HTTP 500 `{"error":"script_failed"}` with `X-Mockrathon-Script-Error: 1`, and the process keeps serving.

The Mock Builder is served on the control port: open `http://127.0.0.1:8088`. The first visit creates the install (name, email, a password of at least 12 characters, and a workspace). Later visits sign in. The session cookie lasts 14 days. Set `MOCKRATHON_BOOTSTRAP_EMAIL` and `MOCKRATHON_BOOTSTRAP_PASSWORD` to create that admin when the database has no users. Admin covers people, fixed project roles (owner, admin, editor, viewer), management keys, and install limits. A platform API key authorizes the control API as `Authorization: Bearer mr_...`. Each ingress call is stored on that project. `GET /api/projects/:projectId/request-logs` lists them newest first (`limit`, `cursor`), and `GET /ws/projects/:projectId/traffic` tails new calls. Stored headers omit `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, and `X-Api-Key`, plus the project's configured API-key header or query name. Logs older than 14 days are deleted hourly; a project's `request_log_retention_days` setting overrides that.

### Postgres

```bash
docker compose --profile postgres up --build
```

Postgres 17 starts only with that profile. The Compose file still sets `DATABASE_URL` to the SQLite file. When `POSTGRES_HOST` (`postgres` on the Compose network) resolves, the process uses `postgres://mockrathon:mockrathon@postgres:5432/mockrathon` and does not create the SQLite file. Uploaded assets stay on `mockrathon-data`. Postgres data is the `mockrathon-pg` volume, and the database is published on `127.0.0.1:54329`.

```bash
MOCKRATHON_TEST_POSTGRES_URL=postgres://mockrathon:mockrathon@127.0.0.1:54329/mockrathon pnpm test
```

The password is the local default `mockrathon`. Change `POSTGRES_PASSWORD` if port 54329 is reachable beyond this machine.

## Builder

`pnpm build` compiles the server and the React app. `pnpm start` serves both. The browser test is separate from `pnpm test` so the image does not download a browser:

```bash
pnpm --filter @mockrathon/web exec playwright install chromium
pnpm --filter @mockrathon/web test:browser
```

## Image

Pushes to `main` publish `ghcr.io/chakyiu/mockrathon:latest` and `:sha-<short>`. A semver tag such as `v0.1.0` also publishes `:0.1.0`. `latest` moves only from `main`. The same workflow publishes `ghcr.io/chakyiu/mockrathon-mcp` with those tag rules, built from `Dockerfile.mcp`. The repository is private, so pulling needs a GitHub account that can read the package.

```bash
docker login ghcr.io -u USERNAME
docker pull ghcr.io/chakyiu/mockrathon:latest
```

The image listens on the same ports as above and stores SQLite under `/data`. Mount a volume there. The published image is `linux/amd64`. `docker compose up --build` still builds from a local checkout.

## Portainer

Use `docker-compose.portainer.yml` under **Stacks → Add stack**. It runs the app image `ghcr.io/chakyiu/mockrathon:latest` and the MCP image `ghcr.io/chakyiu/mockrathon-mcp:latest`, and keeps SQLite on a named volume. The Postgres profile is in `docker-compose.yml`, not this stack. Deploy it on a standalone Docker environment (one replica). Both images are `linux/amd64`.

**Web editor:** paste the file. **Git repository:** `https://github.com/Chakyiu/mockrathon`, branch `main`, compose path `docker-compose.portainer.yml`. The repo is private, so the Git credential must be able to read it. Before the first deploy, add a registry for `ghcr.io` (GitHub username and a PAT with `read:packages`) under Portainer → Registries. The same login as `docker login ghcr.io` above.

| | |
| --- | --- |
| Builder | `http://<docker-host>:8088` (host 8088 → container 8088). `GET /health` returns `{"status":"ok"}`. |
| Mock traffic | `http://<docker-host>:8080/p/<slug>/...` (host 8080 → container 8080). |
| Volume | `mockrathon-data` mounted at `/data` (database `mockrathon.db` and uploaded assets). Portainer lists it as `<stack>_mockrathon-data`. |
| Env in the file | `MOCKRATHON_DATA_DIR=/data`, `DATABASE_URL=sqlite:///data/mockrathon.db`, `NODE_OPTIONS=--no-node-snapshot`. |
| MCP | `http://127.0.0.1:8090/mcp` in the committed file (host `8090` → container `8090`). `GET /healthz` returns `{"status":"ok"}`. |
| Optional stack env | `MOCKRATHON_BOOTSTRAP_EMAIL` and `MOCKRATHON_BOOTSTRAP_PASSWORD` (at least 12 characters). Set both as stack environment variables to create the first admin when the database has no users. Leave them unset to use the browser setup form. `MCP_AUTH_TOKEN` and `MOCKRATHON_API_KEY` belong on the MCP service. |

The published ports listen on the Docker host, so another machine on the LAN can open the builder. Edit the left-hand port numbers in the compose file when 8080 or 8088 is already in use. The builder still displays the ingress origin as `http://127.0.0.1:8080`; call mocks on the host address above.

## MCP

The development server is `http://192.168.1.10:28090/mcp`. Health is `http://192.168.1.10:28090/healthz`. Clients send `Authorization: Bearer` and the `MCP_AUTH_TOKEN` value. Client setup, the Windows Pi connection, and the Mac client that is not installed yet are in [docs/mcp-connection.md](docs/mcp-connection.md). The ports in that guide are the NAS stack. They differ from the `127.0.0.1:8090` bind in the compose files.

## Create a mock

Sign in through the browser, or create a management key under Admin and send it as `Authorization: Bearer mr_...`.

```bash
curl -s -X POST http://127.0.0.1:8088/api/projects \
  -H "content-type: application/json" \
  -H "authorization: Bearer mr_your_key" \
  -d "{\"name\":\"Shop\",\"slug\":\"shop\"}"

curl -s -X POST http://127.0.0.1:8088/api/projects/PROJECT_ID/mocks \
  -H "content-type: application/json" \
  -H "authorization: Bearer mr_your_key" \
  -d "{\"name\":\"Item\",\"method\":\"GET\",\"path_template\":\"/items/:id\",\"body\":{\"ok\":true}}"

curl -s http://127.0.0.1:8080/p/shop/items/42

curl -s -X POST http://127.0.0.1:8088/api/projects/PROJECT_ID/mocks \
  -H "content-type: application/json" \
  -H "authorization: Bearer mr_your_key" \
  -d "{\"name\":\"Echo\",\"method\":\"GET\",\"path_template\":\"/items/:id\",\"response_mode\":\"script\",\"script_source\":\"function handle(request) { return { body: { id: request.params.id } }; }\"}"
```
