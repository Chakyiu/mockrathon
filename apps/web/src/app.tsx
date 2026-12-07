import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api, type Me, type Project } from "./api";
import { AdminPortal } from "./admin/portal";
import { AuthPage } from "./builder/auth-page";
import { EndpointsPage } from "./builder/endpoints";
import { FilesPage } from "./builder/files";
import { InspectorPage } from "./builder/inspector";
import { SettingsPage } from "./builder/settings";
import { TransferPage } from "./builder/transfer";
import { Shell } from "./builder/shell";
import { Dialog } from "./dialog";
import { LeaveProvider } from "./leave";
import { TABS, type Tab } from "./model";

type Route =
  | { kind: "admin"; section: string }
  | {
      kind: "builder";
      projectId?: string;
      section: string;
      endpointId?: string;
      tab: Tab;
      caseKey?: string;
      seedMethod?: string;
      seedPath?: string;
    };

export function App() {
  const [href, setHref] = useState(() => location.pathname + location.search);
  const route = parseRoute(href);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [setupRequired, setSetupRequired] = useState(false);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [origin, setOrigin] = useState("http://127.0.0.1:8080");
  const [loadError, setLoadError] = useState("");
  const [creating, setCreating] = useState(false);
  const leaveRef = useRef<(then: () => void) => void>((then) => then());
  const leave = useCallback((then: () => void) => leaveRef.current(then), []);
  const registerLeave = useCallback((ask: (then: () => void) => void) => {
    leaveRef.current = ask;
    return () => {
      leaveRef.current = (then) => then();
    };
  }, []);
  const go = useCallback((to: string, replace = false) => {
    if (replace) {
      history.replaceState(null, "", to);
    } else {
      history.pushState(null, "", to);
    }
    setHref(location.pathname + location.search);
  }, []);

  useEffect(() => {
    const onPop = () => setHref(location.pathname + location.search);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const refresh = useCallback(() => {
    let cancel = false;
    api
      .runtime()
      .then((runtime) => {
        if (!cancel) {
          setOrigin(runtime.ingress_origin);
        }
      })
      .catch(() => undefined);
    api
      .me()
      .then(async (current) => {
        if (cancel) {
          return;
        }
        setMe(current);
        setSetupRequired(false);
        setProjects(await api.projects());
      })
      .catch((error: unknown) => {
        if (cancel) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          setMe(null);
          setSetupRequired(error.setupRequired);
          setProjects([]);
          return;
        }
        setLoadError(error instanceof Error ? error.message : "Could not load.");
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => refresh(), [refresh]);

  async function signOut(): Promise<void> {
    await api.logout();
    setMe(null);
    setProjects([]);
    go("/", true);
  }

  useEffect(() => {
    if (route.kind !== "builder" || projects === null || projects.length === 0 || route.projectId !== undefined) {
      return;
    }
    go(`/w/${projects[0].id}/endpoints`, true);
  }, [projects, route, go]);

  function store(project: Project): void {
    setProjects((current) => {
      const list = current ?? [];
      return list.some((item) => item.id === project.id)
        ? list.map((item) => (item.id === project.id ? project : item))
        : [...list, project];
    });
  }

  function remember(project: Project, open = true): void {
    store(project);
    setMe((current) => {
      if (current === null || current === undefined) {
        return current;
      }
      if (current.memberships.some((item) => item.project_id === project.id)) {
        return current;
      }
      return {
        ...current,
        memberships: [...current.memberships, { project_id: project.id, role: "owner" }],
      };
    });
    setCreating(false);
    if (open) {
      go(`/w/${project.id}/endpoints`);
    }
  }

  if (loadError !== "") {
    return (
      <main className="gate">
        <h1>Mockrathon</h1>
        <p className="issue" role="alert">
          {loadError}
        </p>
        <button type="button" className="primary" onClick={() => location.reload()}>
          Retry
        </button>
      </main>
    );
  }
  if (me === undefined || projects === null) {
    return (
      <main className="gate">
        <h1>Mockrathon</h1>
        <p>Loading…</p>
      </main>
    );
  }
  if (me === null) {
    return (
      <Gate
        setup={setupRequired}
        onReady={() => {
          refresh();
        }}
      />
    );
  }
  if (route.kind === "admin") {
    return (
      <AdminPortal
        me={me}
        projects={projects}
        origin={origin}
        section={route.section}
        go={go}
        onProjects={setProjects}
        onSignOut={() => void signOut()}
      />
    );
  }
  if (route.projectId === undefined) {
    if (projects.length === 0) {
      return (
        <main className="gate">
          <h1>Mockrathon</h1>
          <CreateWorkspace onCreated={remember} />
        </main>
      );
    }
    return (
      <main className="gate">
        <h1>Mockrathon</h1>
        <p>Loading…</p>
      </main>
    );
  }

  const project = projects.find((item) => item.id === route.projectId);
  if (project === undefined) {
    return (
      <main className="gate">
        <h1>Mockrathon</h1>
        <p>That workspace is gone.</p>
        {projects[0] && (
          <button type="button" className="primary" onClick={() => go(`/w/${projects[0].id}/endpoints`)}>
            Open {projects[0].name}
          </button>
        )}
      </main>
    );
  }

  const readOnly = !me.memberships.some((item) => item.project_id === project.id && item.role !== "viewer");
  return (
    <LeaveProvider leave={leave}>
      <Shell
        project={project}
        projects={projects}
        section={route.section}
        origin={origin}
        me={me}
        readOnly={readOnly}
        onSwitch={(id) => go(`/w/${id}/${route.section === "endpoints" ? "endpoints" : route.section}`)}
        onCreate={() => setCreating(true)}
        onSignOut={() => void signOut()}
        go={go}
      >
        {route.section === "files" ? (
          <FilesPage project={project} readOnly={readOnly} />
        ) : route.section === "auth" ? (
          <AuthPage project={project} readOnly={readOnly} />
        ) : route.section === "settings" ? (
          <SettingsPage project={project} readOnly={readOnly} onUpdated={store} />
        ) : route.section === "inspector" ? (
          <InspectorPage project={project} origin={origin} go={go} />
        ) : route.section === "transfer" ? (
          <TransferPage
            project={project}
            me={me}
            onOpenEndpoints={() => go(`/w/${project.id}/endpoints`)}
            onImported={(imported) => remember(imported, false)}
            onOpenImported={(imported) => go(`/w/${imported.id}/endpoints`)}
          />
        ) : (
          <EndpointsPage
            key={project.id}
            project={project}
            endpointId={route.endpointId}
            tab={route.tab}
            caseKey={route.caseKey}
            seedMethod={route.seedMethod}
            seedPath={route.seedPath}
            readOnly={readOnly}
            go={go}
            registerLeave={registerLeave}
          />
        )}
      </Shell>
      {creating && (
        <Dialog title="New workspace" onClose={() => setCreating(false)}>
          <CreateWorkspace onCreated={remember} onCancel={() => setCreating(false)} />
        </Dialog>
      )}
    </LeaveProvider>
  );
}

function CreateWorkspace({
  onCreated,
  onCancel,
}: {
  onCreated: (project: Project) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (name.trim() === "") {
      setIssue("Name is required.");
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setIssue("Use a slug of lowercase letters, numbers, and hyphens.");
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      onCreated(await api.createProject({ name: name.trim(), slug }));
    } catch (error) {
      setIssue(error instanceof ApiError && error.message === "slug_taken" ? "That slug is already used." : messageOf(error));
      setBusy(false);
    }
  }

  return (
    <form className="stack gate-form" onSubmit={(event) => void submit(event)}>
      <label htmlFor="workspace-name">
        Name
        <input
          id="workspace-name"
          autoFocus
          value={name}
          onChange={(event) => {
            const next = event.target.value;
            setName(next);
            if (!slugTouched) {
              setSlug(slugify(next));
            }
          }}
        />
      </label>
      <label htmlFor="workspace-slug">
        Slug
        <input
          id="workspace-slug"
          className="mono"
          value={slug}
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(event.target.value);
          }}
        />
      </label>
      <p className="help">Callers use /p/{slug || "slug"} on the mock server.</p>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      <div className="actions">
        {onCancel && (
          <button type="button" className="quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Creating…" : "Create workspace"}
        </button>
      </div>
    </form>
  );
}

function Gate({ setup, onReady }: { setup: boolean; onReady: () => void }) {
  return (
    <main className="gate">
      <h1>Mockrathon</h1>
      {setup ? <SetupForm onReady={onReady} /> : <SignInForm onReady={onReady} />}
    </main>
  );
}

function SetupForm({ onReady }: { onReady: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [workspace, setWorkspace] = useState("Local");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (name.trim() === "") {
      setIssue("Name is required.");
      return;
    }
    if (password.length < 12) {
      setIssue("Password must be at least 12 characters.");
      return;
    }
    if (password !== confirm) {
      setIssue("Confirmation differs.");
      return;
    }
    if (workspace.trim() === "") {
      setIssue("Workspace name is required.");
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      await api.setup({
        display_name: name.trim(),
        email,
        password,
        workspace_name: workspace.trim(),
      });
      onReady();
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Could not create the install.");
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={(event) => void submit(event)}>
      <label>
        Name
        <input value={name} autoFocus onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        Email
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <p className="help">At least 12 characters.</p>
      <label>
        Confirm password
        <input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
      </label>
      <label>
        Workspace name
        <input value={workspace} onChange={(event) => setWorkspace(event.target.value)} />
      </label>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "Creating…" : "Create install"}
      </button>
    </form>
  );
}

function SignInForm({ onReady }: { onReady: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setIssue("");
    try {
      await api.login({ email, password });
      onReady();
    } catch {
      setIssue("Email or password does not match.");
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={(event) => void submit(event)}>
      <label>
        Email
        <input type="email" value={email} autoFocus onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

function parseRoute(href: string): Route {
  const url = new URL(href, "http://local");
  const parts = url.pathname.split("/").filter(Boolean);
  const raw = url.searchParams.get("tab");
  const tab = (TABS as readonly string[]).includes(raw ?? "") ? (raw as Tab) : "respond";
  if (parts[0] === "admin") {
    return { kind: "admin", section: parts[1] ?? "overview" };
  }
  if (parts[0] !== "w" || parts[1] === undefined) {
    return { kind: "builder", section: "endpoints", tab };
  }
  return {
    kind: "builder",
    projectId: parts[1],
    section: parts[2] ?? "endpoints",
    endpointId: parts[3],
    tab,
    caseKey: url.searchParams.get("case") ?? undefined,
    seedMethod: url.searchParams.get("method") ?? undefined,
    seedPath: url.searchParams.get("path") ?? undefined,
  };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Could not create the workspace.";
}
