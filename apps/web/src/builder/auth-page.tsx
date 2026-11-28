import { useEffect, useState } from "react";
import { ApiError, api, type Project } from "../api";
import { authConfig, authFromProfile, emptyAuth, type AuthState, type Profile } from "../model";
import { AuthFields } from "./auth-fields";

export function AuthPage({ project, readOnly = false }: { project: Project; readOnly?: boolean }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("Default");
  const [auth, setAuth] = useState<AuthState>(() => ({ ...emptyAuth(), mode: "none" }));
  const [saved, setSaved] = useState("");
  const [issue, setIssue] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancel = false;
    api
      .profiles(project.id)
      .then((list) => {
        if (cancel) {
          return;
        }
        const current = list.find((item) => item.mock_id === null) ?? null;
        apply(current);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setIssue(error instanceof Error ? error.message : "Could not load auth.");
          setLoading(false);
        }
      });
    return () => {
      cancel = true;
    };
  }, [project.id]);

  function apply(current: Profile | null): void {
    setProfile(current);
    if (current === null) {
      setName("Default");
      const next = { ...emptyAuth(), mode: "none" as const };
      setAuth(next);
      setSaved(JSON.stringify({ name: "Default", auth: next }));
      return;
    }
    const next = authFromProfile(current);
    if (next.mode === "inherit") {
      next.mode = "none";
    }
    setName(current.name);
    setAuth(next);
    setSaved(JSON.stringify({ name: current.name, auth: next }));
  }

  const dirty = JSON.stringify({ name, auth }) !== saved;

  async function save(): Promise<void> {
    if (name.trim() === "") {
      setIssue("Name is required.");
      return;
    }
    if (auth.mode === "inherit") {
      setIssue("Choose an auth mode.");
      return;
    }
    const built = authConfig(auth);
    if (!built.ok) {
      setIssue(built.message);
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      const body = { name: name.trim(), kind: auth.mode, config: built.config };
      const next = profile
        ? await api.updateProfile(project.id, profile.id, body)
        : await api.createProfile(project.id, body);
      apply(next);
    } catch (error) {
      setIssue(error instanceof ApiError ? error.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page narrow">
      <header className="page-head">
        <h1>Auth profiles</h1>
        {!readOnly && (
        <button type="button" className={dirty ? "primary" : "quiet"} disabled={!dirty || busy} onClick={() => void save()}>
          {busy ? "Saving…" : dirty ? "Save" : "Saved"}
        </button>
        )}
      </header>
      <p className="help">
        One workspace default. Endpoints inherit it unless a case sets its own auth.
      </p>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      {loading ? (
        <p>Loading {project.name}…</p>
      ) : (
        <div className="stack">
          <label htmlFor="profile-name">
            Name
            <input id="profile-name" disabled={readOnly} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <AuthFields auth={auth} allowInherit={false} idPrefix="workspace-auth" onChange={setAuth} />
        </div>
      )}
    </section>
  );
}
