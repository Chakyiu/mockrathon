# Mockrathon MCP connection

The hosted MCP server lets an AI client create and test Mockrathon mocks over the LAN. The server is `mockrathon-mcp` `0.1.0` (`apps/mcp`). It speaks Streamable HTTP. Clients authenticate with a bearer token. They do not send the Mockrathon API key.

Checked from this network on 2026-11-29. Commands below use that result. Secret values stay out of this file. The token's name is `MCP_AUTH_TOKEN`.

## Current endpoint

| | |
| --- | --- |
| MCP | `http://192.168.1.10:28090/mcp` |
| Health | `http://192.168.1.10:28090/healthz` |
| Builder and control API | `http://192.168.1.10:28088` |
| Ingress | `http://192.168.1.10:28080/p/<projectSlug>/<path>` |
| Transport | Streamable HTTP. `POST`, `GET`, and `DELETE` on `/mcp`. |
| Client auth | `Authorization: Bearer <MCP_AUTH_TOKEN>` |
| Network | Plain HTTP on the LAN. The NAS publishes host port `28090` to container port `8090`. |

`GET /healthz` does not require a token. On 2026-11-29 it returned `200` `{"status":"ok"}`. `POST /mcp` with no `Authorization` header returned `401` `{"error":"unauthorized"}`. The same `401` came back for `Authorization: Bearer definitely-wrong` and for a `token` query parameter with no header. `GET /api/projects` on port `28090` returned `404` `{"error":"not_found"}`. Only `/mcp` and `/healthz` exist on that port.

`GET http://192.168.1.10:28088/health` returned `200` `{"status":"ok"}`. `GET http://192.168.1.10:28080/p/x/y` returned `404` `{"error":"no_mock_matched"}` and `X-Mockrathon-Matched: no`.

The committed compose files are a different bind. `docker-compose.yml` and `docker-compose.portainer.yml` publish MCP on `127.0.0.1:8090` and the app on `8080` / `8088`. The NAS stack remaps those host ports to `28090`, `28080`, and `28088`. That remap is in the running Portainer stack. It is not in the git compose files.

## Authentication

Two secrets are involved. Clients only use the first.

| Name | Who uses it | What it is |
| --- | --- | --- |
| `MCP_AUTH_TOKEN` | Every MCP client, in the `Authorization` header | Shared bearer for `/mcp`. The server compares a SHA-256 of the presented token with a SHA-256 of this value. |
| `MOCKRATHON_API_KEY` | The MCP process only, toward the control API | A key Mockrathon minted. The prefix is `mr_`. The app stores the hash (`key_hash`) and shows the secret once. |

Set both as stack environment variables on the NAS, then recreate the `mcp` service. A hand-written string in `MOCKRATHON_API_KEY` cannot authenticate. The control API returns `401` for it, and data tools fail after the MCP handshake has already succeeded.

`MCP_ALLOWED_ORIGINS` is a comma-separated list of exact origins (`scheme://host:port`). When it is unset, a request with no `Origin` header is allowed, and an `Origin` of `http` or `https` on `localhost` or `127.0.0.1` is allowed. Any other `Origin` is `403` `{"error":"forbidden_origin"}`. On 2026-11-29, `Origin: http://evil.example` returned `403`, and `Origin: http://localhost:8080` with no token returned `401` (the origin passed, then the bearer check failed). Pi and other native clients omit `Origin`. A browser client on another host needs its origin listed. The list is not set on the current NAS service.

There is no query-string authentication and no CSRF token.

## Tools

A connected client sees these twelve tools:

| Tool | What it does |
| --- | --- |
| `health_check` | Control API health and runtime configuration. |
| `list_projects` | Projects visible to `MOCKRATHON_API_KEY`. |
| `create_project` | Create a project (`name`, `slug`). |
| `get_project` | Fetch a project by UUID. |
| `list_mocks` | List mocks in a project. |
| `get_mock` | Fetch one mock by project UUID and mock UUID. |
| `create_mock` | Create a static or script mock. |
| `update_mock` | Update a mock. |
| `delete_mock` | Delete a mock. |
| `import_openapi` | Import an OpenAPI 3.x JSON object or YAML string. |
| `list_request_logs` | Recent ingress logs for a project. |
| `test_mock_request` | Call ingress at `/p/<project_slug><path>` and return status, match headers, and body. |

A deployment check on 2026-11-29 reported a full round trip on this URL: handshake, these twelve tools, create, ingress test, and delete. The network check for this page did not repeat that round trip, because it needs the bearer token.

## Clients

### Pi on Windows

Pi on `DESKTOP-J1G5R8K` is already connected. The user-level entry is `mockrathon` in `C:\Users\AI\.pi\agent\mcp.json`. On 2026-11-29, `pi mcp list` on that host reported `mockrathon` connected at `http://192.168.1.10:28090/mcp` with the twelve tools above. The bearer value is stored in that file and in `C:\Users\AI\mockrathon-mcp\nas-secrets.env`. After rotating `MCP_AUTH_TOKEN` on the NAS, update both files. This check was not re-run from the Windows machine while writing this page.

### Pi on a Mac

The Mac client is not installed. `pi mcp list` on the macOS host used to write this page (`/opt/homebrew/bin/pi`) shows `pisces-ai` only.

To add the user-level server, set `MCP_AUTH_TOKEN` in the environment Pi will start with. The value is the same secret the NAS `mcp` service uses. Then run:

```bash
pi mcp add mockrathon \
  --url http://192.168.1.10:28090/mcp \
  --bearer-token-env-var MCP_AUTH_TOKEN \
  --description "Mockrathon projects, mocks, request logs, and live request tests."
pi mcp list
```

`pi mcp add --help` on this Mac documents `--url` and `--bearer-token-env-var`. The command writes `~/.pi/agent/mcp.json`. The header it stores is `Authorization: Bearer ${MCP_AUTH_TOKEN}`. Pi expands `${MCP_AUTH_TOKEN}` when it connects, so `pi mcp list` succeeds only when that variable is set in the environment. A project file is `.pi/mcp.json` (`pi mcp add --local`); keep the token in the user-level file.

The equivalent file, which Pi also accepts, is:

```json
{
  "mcpServers": {
    "mockrathon": {
      "url": "http://192.168.1.10:28090/mcp",
      "headers": {
        "Authorization": "Bearer ${MCP_AUTH_TOKEN}"
      },
      "description": "Mockrathon projects, mocks, request logs, and live request tests."
    }
  }
}
```

`type` may be omitted. A `url` selects Streamable HTTP. `http` and `streamable-http` are the allowed type values. Pi rejects `sse`.

That `mcpServers` object is also the shape Pi documents for a copied Claude Desktop, Claude Code, or Cursor entry. This repo does not ship a Cursor or Claude config file, and neither client has been pointed at this endpoint from here.

Running the Mac command above is still an open choice, alongside the workspace-library option below. Skip both and the NAS endpoint stays up for any other client on the LAN.

### Multica workspace library

The workspace library does not have this server. `multica workspace mcp list` on 2026-11-29 returned `pisces-ai` (stdio) only. Adding it needs a workspace owner. The CLI checked here is:

```bash
multica workspace mcp add mockrathon --server-config-file ./mockrathon.json --output json
multica agent mcp add <agent-id> <server-id>
```

`mockrathon.json` is one server entry, the object that would sit under a name in `mcpServers`. Put the real bearer value in the file. Do not pass it on the command line, and do not commit the file.

```json
{
  "url": "http://192.168.1.10:28090/mcp",
  "headers": {
    "Authorization": "Bearer <MCP_AUTH_TOKEN>"
  }
}
```

`<MCP_AUTH_TOKEN>` in that sample is a placeholder for the secret. This page does not claim that Multica expands a `${MCP_AUTH_TOKEN}` reference the way Pi does. `multica workspace mcp add --help` says the payload is that server entry and that `--server-config-file` keeps the token out of shell history. No agent is assigned this server. `workspace mcp add` does not assign it; `agent mcp add` does that afterwards.

## Verify

From any machine on the LAN, without a token:

```bash
curl -fsS http://192.168.1.10:28090/healthz
curl -sS -D - -o /dev/null -X POST http://192.168.1.10:28090/mcp \
  -H "content-type: application/json" \
  -H "accept: application/json, text/event-stream"
```

The first command prints `{"status":"ok"}`. The second is HTTP `401` and `{"error":"unauthorized"}`.

Where Pi is configured and `MCP_AUTH_TOKEN` is set in the environment:

```bash
pi mcp list
```

A working entry prints `mockrathon: connected` and the twelve tools. That is the check already recorded for Windows Pi.

## Troubleshooting

| Result | What it means |
| --- | --- |
| Connection refused or timeout on `28090` | This host cannot reach the NAS. The git compose default is `127.0.0.1:8090`, which is a different bind. |
| `401` `unauthorized` | The bearer is missing or wrong. Send `Authorization: Bearer` and the `MCP_AUTH_TOKEN` value. A query parameter is ignored. |
| `403` `forbidden_origin` | The request included an `Origin` that is not allowed. Add that exact origin to `MCP_ALLOWED_ORIGINS` on the `mcp` service and recreate it. Clients that send no `Origin` are unaffected. |
| Handshake succeeds, then a data tool returns Mockrathon `401` | `MCP_AUTH_TOKEN` is accepted. `MOCKRATHON_API_KEY` is empty or is not an `mr_` key minted in the app. Mint a key, put it in the stack env, and recreate `mcp`. |
| `404` `not_found` on port `28090` | The path is not `/mcp` or `/healthz`. |
| Builder shows ingress at `http://127.0.0.1:8080` | `ingressOrigin()` always uses `127.0.0.1` and `MOCKRATHON_INGRESS_PORT` (default `8080`). Call mocks at `http://192.168.1.10:28080/p/<projectSlug>/<path>`. |

Local stdio (`--stdio` or `MCP_TRANSPORT=stdio`) is a separate way to run `apps/mcp` on the same machine as the client. The hosted server documented here is the HTTP endpoint above.
