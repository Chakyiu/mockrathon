import { useEffect, useState } from "react";
import { api, type AuditEvent, type Me, type Person, type Project } from "../api";

export function AuditPage({ me, projects }: { me: Me; projects: Project[] }) {
  const [projectId, setProjectId] = useState("");
  const [actorId, setActorId] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [rows, setRows] = useState<AuditEvent[] | null>(null);
  const [issue, setIssue] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const filtered = projectId !== "" || actorId !== "" || action.trim() !== "" || from !== "" || to !== "";

  useEffect(() => {
    if (!me.is_system_admin) {
      return;
    }
    let cancel = false;
    api
      .users()
      .then((next) => {
        if (!cancel) {
          setPeople(next);
        }
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [me.is_system_admin]);

  useEffect(() => {
    let cancel = false;
    setRows(null);
    api
      .auditLogs({
        projectId: projectId || undefined,
        actorId: actorId || undefined,
        action: action.trim() || undefined,
        from: from === "" ? undefined : startOfDay(from),
        to: to === "" ? undefined : endOfDay(to),
      })
      .then((next) => {
        if (!cancel) {
          setRows(next);
          setIssue("");
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setRows([]);
          setIssue(error instanceof Error ? error.message : "The audit log did not load.");
        }
      });
    return () => {
      cancel = true;
    };
  }, [projectId, actorId, action, from, to, attempt]);

  return (
    <section className="page">
      <h1>Audit log</h1>
      <p className="help">Changes to this install. Caller traffic stays in the workspace inspector.</p>
      <div className="split">
        <label>
          Workspace
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">All</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        {me.is_system_admin && (
          <label>
            Person
            <select value={actorId} onChange={(event) => setActorId(event.target.value)}>
              <option value="">Anyone</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.display_name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Action
          <input value={action} onChange={(event) => setAction(event.target.value)} placeholder="mock.create" />
        </label>
        <label>
          From
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label>
          To
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
      </div>
      {issue !== "" && (
        <p className="issue" role="alert">
          The audit log did not load.{" "}
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </p>
      )}
      {rows === null ? (
        <p>Loading events…</p>
      ) : rows.length === 0 ? (
        <p>{filtered ? "No events match these filters." : "No audit events yet. Invites, saves to system settings, and key changes are recorded here."}</p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Time</th>
              <th>Person</th>
              <th>Action</th>
              <th>Target</th>
              <th>Result</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{new Date(row.created_at).toLocaleString()}</td>
                <td>{row.actor_display_name ?? "Unknown"}</td>
                <td className="mono">{row.action}</td>
                <td>{targetOf(row)}</td>
                <td>Recorded</td>
                <td>
                  <button type="button" className="quiet" onClick={() => setOpenId((current) => (current === row.id ? null : row.id))}>
                    {openId === row.id ? "Hide" : "Details"}
                  </button>
                  {openId === row.id && (
                    <pre className="mono audit-detail">{row.metadata === null ? "No extra detail." : JSON.stringify(row.metadata, null, 2)}</pre>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function targetOf(row: AuditEvent): string {
  const meta = row.metadata;
  if (typeof meta === "object" && meta !== null) {
    const record = meta as Record<string, unknown>;
    if (typeof record.method === "string" && typeof record.path_template === "string") {
      return `${record.method} ${record.path_template}`;
    }
    if (typeof record.name === "string") {
      return record.name;
    }
    if (typeof record.email === "string") {
      return record.email;
    }
  }
  return row.entity_id ?? row.entity_type;
}

function startOfDay(value: string): number | undefined {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.getTime();
}

function endOfDay(value: string): number | undefined {
  const date = new Date(`${value}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? undefined : date.getTime();
}
