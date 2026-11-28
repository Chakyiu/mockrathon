import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api, type Project } from "./api";
import { AuthPage } from "./builder/auth-page";
import { EndpointsPage } from "./builder/endpoints";
import { FilesPage } from "./builder/files";
import { LaterPage } from "./builder/later";
import { SettingsPage } from "./builder/settings";
import { Shell } from "./builder/shell";
import { Dialog } from "./dialog";
import { LeaveProvider } from "./leave";
import { TABS, type Tab } from "./model";

type Route = {
  projectId?: string;
  section: string;
  endpointId?: string;
  tab: Tab;
  caseKey?: string;
};

export function App() {
  const [href, setHref] = useState(() => location.pathname + location.search);
  const route = parseRoute(href);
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

  useEffect(() => {
    let cancel = false;
    Promise.all([api.projects(), api.runtime()])
      .then(([list, runtime]) => {
        if (cancel) {
          return;
        }
        setProjects(list);
        setOrigin(runtime.ingress_origin);
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setLoadError(error instanceof Error ? error.message : "Could not load.");
        }
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (projects === null || projects.length === 0 || route.projectId !== undefined) {
      return;
    }
    go(`/w/${projects[0].id}/endpoints`, true);
  }, [projects, route.projectId, go]);

  function store(project: Project): void {
    setProjects((current) => {
      const list = current ?? [];
      return list.some((item) => item.id === project.id)
        ? list.map((item) => (item.id === project.id ? project : item))
        : [...list, project];
    });
  }

  function remember(project: Project): void {
    store(project);
    setCreating(false);
    go(`/w/${project.id}/endpoints`);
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
  if (projects === null) {
    return (
      <main className="gate">
        <h1>Mockrathon</h1>
        <p>Loading…</p>
      </main>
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

  return (
    <LeaveProvider leave={leave}>
      <Shell
        project={project}
        projects={projects}
        section={route.section}
        origin={origin}
        onSwitch={(id) => go(`/w/${id}/${route.section === "endpoints" ? "endpoints" : route.section}`)}
        onCreate={() => setCreating(true)}
        go={go}
      >
        {route.section === "files" ? (
          <FilesPage project={project} />
        ) : route.section === "auth" ? (
          <AuthPage project={project} />
        ) : route.section === "settings" ? (
          <SettingsPage project={project} onUpdated={store} />
        ) : route.section === "inspector" ? (
          <LaterPage
            title="Inspector"
            body={`The request log is not available yet. Calls to ${origin}/p/${project.slug} are still served.`}
          />
        ) : route.section === "transfer" ? (
          <LaterPage title="Import / export" body="OpenAPI import and workspace export are not available yet." />
        ) : (
          <EndpointsPage
            key={project.id}
            project={project}
            origin={origin}
            endpointId={route.endpointId}
            tab={route.tab}
            caseKey={route.caseKey}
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

function parseRoute(href: string): Route {
  const url = new URL(href, "http://local");
  const parts = url.pathname.split("/").filter(Boolean);
  const raw = url.searchParams.get("tab");
  const tab = (TABS as readonly string[]).includes(raw ?? "") ? (raw as Tab) : "respond";
  if (parts[0] !== "w" || parts[1] === undefined) {
    return { section: "endpoints", tab };
  }
  return {
    projectId: parts[1],
    section: parts[2] ?? "endpoints",
    endpointId: parts[3],
    tab,
    caseKey: url.searchParams.get("case") ?? undefined,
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
