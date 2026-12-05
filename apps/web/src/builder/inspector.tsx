import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, type Project, type RequestLog } from "../api";
import { Dialog } from "../dialog";
import type { ServerMock } from "../model";

type Connection = "reconnecting" | "live" | "disconnected";

const METHOD_OPTIONS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

export function InspectorPage({
  project,
  origin,
  go,
}: {
  project: Project;
  origin: string;
  go: (href: string, replace?: boolean) => void;
}) {
  const [rows, setRows] = useState<RequestLog[] | null>(null);
  const [mocks, setMocks] = useState<ServerMock[]>([]);
  const [issue, setIssue] = useState("");
  const [connection, setConnection] = useState<Connection>("reconnecting");
  const [connectTick, setConnectTick] = useState(0);
  const [paused, setPaused] = useState(false);
  const [queued, setQueued] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("");
  const [statusClass, setStatusClass] = useState("");
  const [match, setMatch] = useState("");
  const pausedRef = useRef(false);
  const queuedRef = useRef<RequestLog[]>([]);
  pausedRef.current = paused;

  useEffect(() => {
    let cancel = false;
    setRows(null);
    setIssue("");
    setSelectedId(null);
    setCleared(false);
    Promise.all([api.requestLogs(project.id), api.mocks(project.id)])
      .then(([page, serverMocks]) => {
        if (cancel) {
          return;
        }
        setRows(page.items);
        setMocks(serverMocks);
        setSelectedId((current) => current ?? page.items[0]?.id ?? null);
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setIssue(error instanceof Error ? error.message : "Could not load the inspector.");
          setRows([]);
        }
      });
    return () => {
      cancel = true;
    };
  }, [project.id]);

  useEffect(() => {
    let stopped = false;
    setConnection("reconnecting");
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/ws/projects/${project.id}/traffic`);
    socket.onopen = () => {
      if (!stopped) {
        setConnection("live");
      }
    };
    socket.onmessage = (event) => {
      if (stopped || typeof event.data !== "string") {
        return;
      }
      try {
        const row = JSON.parse(event.data) as RequestLog;
        setCleared(false);
        if (pausedRef.current) {
          queuedRef.current = [row, ...queuedRef.current];
          setQueued(queuedRef.current.length);
          return;
        }
        setRows((current) => [row, ...(current ?? []).filter((item) => item.id !== row.id)]);
        setFlashId(row.id);
        window.setTimeout(() => setFlashId((current) => (current === row.id ? null : current)), 1300);
      } catch {
        return;
      }
    };
    socket.onclose = () => {
      if (!stopped) {
        setConnection("disconnected");
      }
    };
    socket.onerror = () => socket.close();
    return () => {
      stopped = true;
      socket.close();
    };
  }, [project.id, connectTick]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (rows ?? []).filter((row) => {
      if (query !== "" && !row.path.toLowerCase().includes(query)) {
        return false;
      }
      if (method !== "" && row.method !== method) {
        return false;
      }
      if (statusClass !== "" && String(row.response_status ?? "")[0] !== statusClass) {
        return false;
      }
      if (match === "Matched" && !row.matched) {
        return false;
      }
      if (match === "Unmatched" && row.matched) {
        return false;
      }
      return true;
    });
  }, [rows, search, method, statusClass, match]);

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId === null || !filtered.some((row) => row.id === selectedId)) {
      setSelectedId(filtered[0].id);
    }
  }, [filtered, selectedId]);

  const selected = filtered.find((row) => row.id === selectedId) ?? null;
  const mockById = useMemo(() => new Map(mocks.map((mock) => [mock.id, mock])), [mocks]);
  const base = `${origin}/p/${project.slug}`;

  function resume(): void {
    const pending = queuedRef.current;
    queuedRef.current = [];
    setQueued(0);
    if (pending.length > 0) {
      setRows((current) => [...pending, ...(current ?? [])]);
      setFlashId(pending[0].id);
    }
    setPaused(false);
  }

  function clearVisible(): void {
    queuedRef.current = [];
    setQueued(0);
    setRows([]);
    setSelectedId(null);
    setCleared(true);
    setClearOpen(false);
  }

  function clearFilters(): void {
    setSearch("");
    setMethod("");
    setStatusClass("");
    setMatch("");
  }

  function onListKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (filtered.length === 0) {
      return;
    }
    const index = Math.max(0, filtered.findIndex((row) => row.id === selectedId));
    const next =
      event.key === "ArrowDown"
        ? Math.min(filtered.length - 1, index + 1)
        : event.key === "ArrowUp"
          ? Math.max(0, index - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? filtered.length - 1
              : -1;
    if (next >= 0) {
      event.preventDefault();
      setSelectedId(filtered[next].id);
    }
  }

  if (rows === null) {
    return (
      <section className="inspector-page">
        <div className="toolbar">
          <span className="help">Loading {project.name}…</span>
        </div>
      </section>
    );
  }

  return (
    <section className="inspector-page" data-connection={connection}>
      <div className="toolbar">
        <label className="search-wrap">
          <span className="sr">Search requests</span>
          <input type="search" value={search} placeholder="Search path" onChange={(event) => setSearch(event.target.value)} />
        </label>
        <select aria-label="Method" value={method} onChange={(event) => setMethod(event.target.value)}>
          <option value="">Any method</option>
          {METHOD_OPTIONS.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <select aria-label="Status class" value={statusClass} onChange={(event) => setStatusClass(event.target.value)}>
          <option value="">Any status</option>
          <option value="2">2xx</option>
          <option value="3">3xx</option>
          <option value="4">4xx</option>
          <option value="5">5xx</option>
        </select>
        <select aria-label="Match" value={match} onChange={(event) => setMatch(event.target.value)}>
          <option value="">Any match</option>
          <option>Matched</option>
          <option>Unmatched</option>
        </select>
        <span className="spacer" />
        {paused ? (
          <button type="button" onClick={resume}>
            Resume
          </button>
        ) : (
          <button type="button" onClick={() => setPaused(true)}>
            Pause
          </button>
        )}
        <button type="button" className="danger" onClick={() => setClearOpen(true)}>
          Clear
        </button>
      </div>
      {issue !== "" && (
        <p className="issue inspector-issue" role="alert">
          {issue}
        </p>
      )}
      {paused && (
        <div className="conn-banner banner-warn" role="status">
          <span className="dot dot-warn" aria-hidden="true" />
          <span>Paused. {queued} since you paused. Recording continues.</span>
          <button type="button" className="small" onClick={resume}>
            Resume
          </button>
        </div>
      )}
      {!paused && connection === "reconnecting" && (
        <div className="conn-banner banner-warn" role="status">
          <span className="dot dot-warn" aria-hidden="true" />
          <span>Reconnecting. Calls are still being recorded.</span>
        </div>
      )}
      {!paused && connection === "disconnected" && (
        <div className="conn-banner banner-err" role="status">
          <span className="dot dot-err" aria-hidden="true" />
          <span>The inspector lost its connection. Calls are still being recorded.</span>
          <button type="button" className="small" onClick={() => setConnectTick((tick) => tick + 1)}>
            Reconnect
          </button>
        </div>
      )}
      {rows.length === 0 && cleared ? (
        <div className="state-view">
          <h2>The visible log is clear.</h2>
          <p>Recorded calls stay until log retention deletes them.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="state-view">
          <h2>Nothing has called {project.name} yet.</h2>
          <p>
            Point a client at <span className="mono">{base}</span> to inspect incoming requests in real time.
          </p>
        </div>
      ) : (
        <div className="layout">
          <div className="list-wrap" tabIndex={0} aria-label="Requests" onKeyDown={onListKey}>
            <table className="traffic">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Method</th>
                  <th>Path</th>
                  <th>Status</th>
                  <th>Match</th>
                  <th className="num">Latency</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr
                    key={row.id}
                    aria-selected={row.id === selectedId}
                    className={row.id === flashId ? "flash" : undefined}
                    onClick={() => setSelectedId(row.id)}
                  >
                    <td className="mono muted-cell">{timeOf(row.received_at)}</td>
                    <td>
                      <MethodBadge method={row.method} />
                    </td>
                    <td className="mono path-cell">{row.path}</td>
                    <td>
                      <StatusPill status={row.response_status} />
                    </td>
                    <td>
                      <span className={row.matched ? "match-cell" : "match-cell is-unmatched"}>
                        <span className={row.matched ? "dot dot-ok" : "dot dot-err"} aria-hidden="true" />
                        {row.matched ? "Matched" : "Unmatched"}
                      </span>
                    </td>
                    <td className="mono num">{row.duration_ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <div className="no-filter">
                <p>No request matches these filters.</p>
                <button type="button" className="small" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            )}
          </div>
          <RequestDetail row={selected} mock={selected?.mock_id ? mockById.get(selected.mock_id) : undefined} go={go} project={project} />
        </div>
      )}
      {clearOpen && (
        <Dialog title={`Clear the visible log for ${project.name}?`} onClose={() => setClearOpen(false)}>
          <p>Recorded calls stay until log retention deletes them.</p>
          <div className="actions">
            <button type="button" className="quiet" autoFocus onClick={() => setClearOpen(false)}>
              Cancel
            </button>
            <button type="button" className="text danger" onClick={clearVisible}>
              Clear log
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function RequestDetail({
  row,
  mock,
  project,
  go,
}: {
  row: RequestLog | null;
  mock: ServerMock | undefined;
  project: Project;
  go: (href: string, replace?: boolean) => void;
}) {
  if (row === null) {
    return <aside className="detail empty-detail">Select a request to inspect its payload and match explanation.</aside>;
  }
  const createHref = `/w/${project.id}/endpoints/new?method=${encodeURIComponent(row.method)}&path=${encodeURIComponent(row.path)}`;
  return (
    <aside className="detail" aria-label="Request details">
      <div className="detail-head">
        <div className="detail-route">
          <MethodBadge method={row.method} />
          <span className="detail-path">{row.path}</span>
        </div>
        <div className="detail-meta">
          <StatusPill status={row.response_status} />
          <span className="mono">{row.duration_ms} ms</span>
          <span>·</span>
          <span className="mono">{timeOf(row.received_at)}</span>
        </div>
      </div>
      <div className="detail-body">
        <section className="detail-section">
          <h2>Request</h2>
          <pre className="well inspector-well">{requestText(row)}</pre>
        </section>
        <section className="detail-section">
          <h2>Match</h2>
          <div className={row.matched ? "match-box" : "match-box is-unmatched"}>
            <p>{matchCopy(row, mock)}</p>
            {row.script_error !== null && <p className="mono script-error">{row.script_error}</p>}
            {!row.matched && (
              <div className="cta-wrap">
                <button type="button" className="primary small" onClick={() => go(createHref)}>
                  Create endpoint from this request
                </button>
              </div>
            )}
          </div>
        </section>
        <section className="detail-section">
          <h2>Response</h2>
          <pre className="well inspector-well">{responseText(row, mock)}</pre>
        </section>
      </div>
    </aside>
  );
}

function MethodBadge({ method }: { method: string }) {
  return <span className={`mbadge m-${method}`}>{method === "DELETE" ? "DEL" : method}</span>;
}

function StatusPill({ status }: { status: number | null }) {
  const kind = status === null ? "pill-off" : status >= 500 ? "pill-err" : status >= 300 ? "pill-warn" : "pill-ok";
  return <span className={`pill mono ${kind}`}>{status ?? "—"}</span>;
}

function timeOf(value: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function requestText(row: RequestLog): string {
  const parts: string[] = [];
  if (row.query !== null && typeof row.query === "object" && Object.keys(row.query).length > 0) {
    parts.push(`query: ${JSON.stringify(row.query, null, 2)}`);
  }
  if (row.headers !== null && typeof row.headers === "object") {
    const headers = Object.entries(row.headers as Record<string, unknown>)
      .map(([name, value]) => `${name}: ${Array.isArray(value) ? value.join(", ") : String(value)}`)
      .join("\n");
    if (headers !== "") {
      parts.push(headers);
    }
  }
  if (row.body_preview !== null && row.body_preview !== "") {
    parts.push(`\n${row.body_preview}${row.body_truncated ? "\n… truncated" : ""}`);
  }
  return parts.length === 0 ? "(empty request)" : parts.join("\n\n");
}

function matchCopy(row: RequestLog, mock: ServerMock | undefined): string {
  if (row.matched) {
    return mock === undefined
      ? `Matched ${row.method} ${row.path}.`
      : `Matched case “${mock.name}”. Response status ${row.response_status ?? mock.response_status}.`;
  }
  if (row.auth_result !== "unmatched" && row.auth_result !== "ok") {
    return `No endpoint answered ${row.method} ${row.path}. Auth result: ${row.auth_result}.`;
  }
  return `No endpoint matched ${row.method} ${row.path}.`;
}

function responseText(row: RequestLog, mock: ServerMock | undefined): string {
  if (mock !== undefined) {
    if (mock.response_mode === "script") {
      return row.script_error ?? "Script responses are generated at runtime and are not stored in the request log.";
    }
    if (mock.body_kind === "json") {
      return JSON.stringify(mock.body ?? {}, null, 2);
    }
    if ((mock.body_kind === "xml" || mock.body_kind === "text") && mock.body_text !== null) {
      return mock.body_text;
    }
    if (mock.body_kind === "binary") {
      return "Binary response body. Use the endpoint editor or Files screen to inspect it.";
    }
    if (mock.body_kind === "empty") {
      return "(empty response body)";
    }
  }
  return JSON.stringify(
    {
      status: row.response_status,
      duration_ms: row.duration_ms,
      matched: row.matched,
    },
    null,
    2,
  );
}
