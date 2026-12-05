import { useEffect, useState } from "react";
import { api, type Me, type MetricsSummary } from "../api";

export function OverviewPage({ me }: { me: Me }) {
  const [summary, setSummary] = useState<MetricsSummary | null>(null);
  const [issue, setIssue] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancel = false;
    api
      .metrics()
      .then((next) => {
        if (!cancel) {
          setSummary(next);
          setIssue("");
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setIssue(error instanceof Error ? error.message : "Usage figures did not load.");
        }
      });
    return () => {
      cancel = true;
    };
  }, [attempt]);

  const figures = summary;
  return (
    <section className="page">
      <h1>Overview</h1>
      <p className="help">
        {me.is_system_admin ? "All workspaces, last 24 hours." : "Workspaces you administer, last 24 hours."}
      </p>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}{" "}
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </p>
      )}
      <div className="figures">
        <article className="figure">
          <h2>Requests</h2>
          <p className="figure-val">{figures === null ? "Loading…" : figures.count.toLocaleString()}</p>
          <p className="figure-sub">
            {figures === null ? "Across workspaces" : `Across ${figures.workspaces.toLocaleString()} workspaces`}
          </p>
        </article>
        <article className="figure">
          <h2>Unmatched</h2>
          <p className="figure-val">
            {figures === null ? (
              "Loading…"
            ) : (
              <>
                {figures.unmatched.toLocaleString()}{" "}
                <span className="pill pill-warn">{percent(figures.unmatched, figures.count)}</span>
              </>
            )}
          </p>
          <p className="figure-sub">No matching route or off</p>
        </article>
        <article className="figure">
          <h2>Script stops</h2>
          <p className="figure-val">{figures === null ? "Loading…" : figures.script_stops.toLocaleString()}</p>
          <p className="figure-sub">Timeouts & memory caps</p>
        </article>
        <article className="figure">
          <h2>Workspaces</h2>
          <p className="figure-val">{figures === null ? "Loading…" : figures.workspaces.toLocaleString()}</p>
          <p className="figure-sub">In this admin scope</p>
        </article>
      </div>
      {figures !== null && (
        <div className="summary-strip">
          <span>
            2xx <strong>{figures.status_class["2xx"].toLocaleString()}</strong>
          </span>
          <span>·</span>
          <span>
            3xx <strong>{figures.status_class["3xx"].toLocaleString()}</strong>
          </span>
          <span>·</span>
          <span>
            4xx <strong>{figures.status_class["4xx"].toLocaleString()}</strong>
          </span>
          <span>·</span>
          <span>
            5xx <strong>{figures.status_class["5xx"].toLocaleString()}</strong>
          </span>
          {figures.mean_duration_ms !== null && (
            <>
              <span>·</span>
              <span>
                mean <strong>{Math.round(figures.mean_duration_ms)} ms</strong>
              </span>
            </>
          )}
        </div>
      )}
      <h2>Busiest routes</h2>
      {figures === null ? (
        <p>Loading…</p>
      ) : figures.busiest.length === 0 ? (
        <p>No requests in the last 24 hours.</p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Method</th>
              <th>Path</th>
              <th>Workspace</th>
              <th>Count</th>
            </tr>
          </thead>
          <tbody>
            {figures.busiest.map((route) => (
              <tr key={`${route.project_id}-${route.method}-${route.path}`}>
                <td>
                  <span className={`method-badge method-${route.method.toLowerCase()}`}>{route.method}</span>
                </td>
                <td className="mono">{route.path}</td>
                <td>{route.project_name}</td>
                <td>{route.count.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function percent(part: number, total: number): string {
  if (total === 0) {
    return "0%";
  }
  return `${((part / total) * 100).toFixed(1)}%`;
}
