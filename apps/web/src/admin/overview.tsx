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
          <p>{figures === null ? "Loading…" : figures.count.toLocaleString()}</p>
        </article>
        <article className="figure">
          <h2>Unmatched</h2>
          <p>
            {figures === null ? (
              "Loading…"
            ) : (
              <>
                {figures.unmatched.toLocaleString()} <span className="help">{percent(figures.unmatched, figures.count)}</span>
              </>
            )}
          </p>
        </article>
        <article className="figure">
          <h2>Script stops</h2>
          <p>{figures === null ? "Loading…" : figures.script_stops.toLocaleString()}</p>
        </article>
        <article className="figure">
          <h2>Workspaces</h2>
          <p>{figures === null ? "Loading…" : figures.workspaces.toLocaleString()}</p>
        </article>
      </div>
      {figures !== null && (
        <p className="help">
          2xx {figures.status_class["2xx"]} · 3xx {figures.status_class["3xx"]} · 4xx {figures.status_class["4xx"]} · 5xx{" "}
          {figures.status_class["5xx"]}
          {figures.mean_duration_ms !== null && ` · mean ${Math.round(figures.mean_duration_ms)} ms`}
        </p>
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
