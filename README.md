# Mockrathon

Mockrathon is a self-hosted developer tool for creating, managing, and testing mock APIs entirely on a local machine. It is meant to be easy to run and self-host with Docker, with no required cloud services.

Phase 1 technical plan: [docs/phase-1-architecture.md](docs/phase-1-architecture.md).

Phase 1 UI direction for the Mock Builder and Admin Portal: [docs/design/README.md](docs/design/README.md). Open the HTML prototypes in `docs/design/prototypes/` in a browser.

## Run

```bash
docker compose up --build
```

The app listens on two ports, published on loopback:

- Ingress `http://127.0.0.1:8080` — mock traffic. A request that matches no mock is `404` `{"error":"no_mock_matched"}` and `X-Mockrathon-Matched: no`.
- Control `http://127.0.0.1:8088/health` — `200` `{"status":"ok"}`. Projects and static JSON mocks are created on this port.

SQLite is the file `/data/mockrathon.db` on the `mockrathon-data` volume. A mock with `"response_mode": "script"` runs `function handle(request)` in a child process. The default limit is 250 ms and 16 MB; project settings `script_timeout_ms` and `script_memory_mb` can raise that up to 2000 ms and 64 MB. A timeout, thrown error, or memory abort is HTTP 500 `{"error":"script_failed"}` with `X-Mockrathon-Script-Error: 1`, and the process keeps serving.

The Mock Builder is served on the control port: open `http://127.0.0.1:8088`. Each ingress call is stored on that project. `GET /api/projects/:projectId/request-logs` lists them newest first (`limit`, `cursor`), and `GET /ws/projects/:projectId/traffic` tails new calls. Stored headers omit `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, and `X-Api-Key`, plus the project's configured API-key header or query name. Logs older than 14 days are deleted hourly; a project's `request_log_retention_days` setting overrides that. Admin and OpenAPI import are later milestones.

## Builder

`pnpm build` compiles the server and the React app. `pnpm start` serves both. The browser test is separate from `pnpm test` so the image does not download a browser:

```bash
pnpm --filter @mockrathon/web exec playwright install chromium
pnpm --filter @mockrathon/web test:browser
```

## Image

Pushes to `main` publish `ghcr.io/chakyiu/mockrathon:latest` and `:sha-<short>`. A semver tag such as `v0.1.0` also publishes `:0.1.0`. `latest` moves only from `main`. The repository is private, so pulling needs a GitHub account that can read the package.

```bash
docker login ghcr.io -u USERNAME
docker pull ghcr.io/chakyiu/mockrathon:latest
```

The image listens on the same ports as above and stores SQLite under `/data`. Mount a volume there. The published image is `linux/amd64`. `docker compose up --build` still builds from a local checkout.

## Create a mock

```bash
curl -s -X POST http://127.0.0.1:8088/api/projects \
  -H "content-type: application/json" \
  -d "{\"name\":\"Shop\",\"slug\":\"shop\"}"

curl -s -X POST http://127.0.0.1:8088/api/projects/PROJECT_ID/mocks \
  -H "content-type: application/json" \
  -d "{\"name\":\"Item\",\"method\":\"GET\",\"path_template\":\"/items/:id\",\"body\":{\"ok\":true}}"

curl -s http://127.0.0.1:8080/p/shop/items/42

curl -s -X POST http://127.0.0.1:8088/api/projects/PROJECT_ID/mocks \
  -H "content-type: application/json" \
  -d "{\"name\":\"Echo\",\"method\":\"GET\",\"path_template\":\"/items/:id\",\"response_mode\":\"script\",\"script_source\":\"function handle(request) { return { body: { id: request.params.id } }; }\"}"
```
