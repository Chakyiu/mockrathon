import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  api,
  type InstallSettings,
  type ManagementKey,
  type Me,
  type Person,
  type Project,
  type Role,
} from "../api";
import { Dialog } from "../dialog";
import { ThemePicker } from "../theme-picker";
import { CreateWorkspaceForm } from "../workspace-form";
import { AuditPage } from "./audit";
import { OverviewPage } from "./overview";

const NAV = [
  ["overview", "Overview"],
  ["people", "People"],
  ["roles", "Roles"],
  ["workspaces", "Workspaces"],
  ["keys", "Management keys"],
  ["audit", "Audit log"],
  ["settings", "Settings"],
] as const;

const ADMIN_ICONS: Record<(typeof NAV)[number][0], string> = {
  overview: "M4 13h6V4H4zm10 7h6V4h-6zM4 20h6v-4H4zm10-11h6V4h-6z",
  people: "M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.87M14 3.13a4 4 0 0 1 0 7.75M11 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  roles: "M12 3 4 7v5c0 5 3.4 8 8 9 4.6-1 8-4 8-9V7z",
  workspaces: "M4 7h16M4 12h16M4 17h16",
  keys: "M14 10a4 4 0 1 0-4 4c.35 0 .69-.04 1-.13L12.5 15H15v2.5h2.5V20H20v-2.5l-6-6c.09-.31.13-.65.13-1Z",
  audit: "M8 3h8l4 4v14H8zM8 3v18m4-11h5m-5 4h5",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8 4-.9-2.1 1.4-2-1.8-1.8-2 1.4L14.6 6h-5.2l-.9 2.1-2-1.4-1.8 1.8 1.4 2L6 12l2.1.9-1.4 2 1.8 1.8 2-1.4.9 2.1h5.2l.9-2.1 2 1.4 1.8-1.8-1.4-2L22 12Z",
};

function AdminIcon({ id }: { id: (typeof NAV)[number][0] }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ADMIN_ICONS[id]} />
    </svg>
  );
}

export function AdminPortal({
  me,
  projects,
  origin,
  section,
  go,
  onProjects,
  onProjectCreated,
  onSignOut,
}: {
  me: Me;
  projects: Project[];
  origin: string;
  section: string;
  go: (href: string, replace?: boolean) => void;
  onProjects: (projects: Project[]) => void;
  onProjectCreated: (project: Project) => void;
  onSignOut: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const current = NAV.some(([id]) => id === section) ? section : "overview";
  const home = projects[0] ? `/w/${projects[0].id}/endpoints` : "/";
  return (
    <div className="app admin-app">
      <header className="header">
        <a
          className="mark"
          href={home}
          onClick={(event) => {
            event.preventDefault();
            go(home);
          }}
        >
          <span className="mark-emblem" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none">
              <path d="M4 5.5 9.5 10 4 14.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M10 14.5h6" stroke="#2558D9" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </span>
          Mockrathon
        </a>
        <span className="live admin-pill">Admin</span>
        <a
          className="back-link"
          href={home}
          onClick={(event) => {
            event.preventDefault();
            go(home);
          }}
        >
          Back to {projects[0]?.name ?? "workspace"}
        </a>
        <ThemePicker />
        <details className="account">
          <summary>
            <span className="avatar" aria-hidden="true">{initialsOf(me.display_name)}</span>
            {me.display_name}
          </summary>
          <div className="account-panel">
            <p>{me.is_system_admin ? "System admin" : "Project admin"}</p>
            <button type="button" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </details>
        <button type="button" className="menu-button" onClick={() => setMenuOpen((open) => !open)}>
          Menu
        </button>
      </header>
      <div className="body">
        <nav className={menuOpen ? "nav open" : "nav"} aria-label="Admin">
          {NAV.map(([id, label]) => (
            <a
              key={id}
              href={`/admin/${id}`}
              aria-current={current === id ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setMenuOpen(false);
                go(`/admin/${id}`);
              }}
            >
              <AdminIcon id={id} />
              {label}
            </a>
          ))}
        </nav>
        <main>
          {current === "people" ? (
            <PeoplePage me={me} projects={projects} />
          ) : current === "roles" ? (
            <RolesPage />
          ) : current === "workspaces" ? (
            <WorkspacesPage me={me} projects={projects} origin={origin} go={go} onProjects={onProjects} onProjectCreated={onProjectCreated} />
          ) : current === "keys" ? (
            <KeysPage me={me} projects={projects} />
          ) : current === "settings" ? (
            <SettingsPage me={me} />
          ) : current === "audit" ? (
            <AuditPage
              me={me}
              projects={
                me.is_system_admin
                  ? projects
                  : projects.filter((project) => canManage(me, project.id))
              }
            />
          ) : (
            <OverviewPage me={me} />
          )}
        </main>
      </div>
    </div>
  );
}

function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "M";
}

function PeoplePage({ me, projects }: { me: Me; projects: Project[] }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [issue, setIssue] = useState("");
  const [adding, setAdding] = useState(false);
  const manageable = projects.filter((project) => canManage(me, project.id));

  useEffect(() => {
    if (!me.is_system_admin) {
      return;
    }
    let cancel = false;
    api
      .users()
      .then((rows) => {
        if (!cancel) {
          setPeople(rows);
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setIssue(messageOf(error));
        }
      });
    return () => {
      cancel = true;
    };
  }, [me.is_system_admin]);

  if (!me.is_system_admin) {
    return (
      <section className="page narrow">
        <h1>People</h1>
        <p>Only a system admin can manage people on this install.</p>
      </section>
    );
  }
  return (
    <section className="page">
      <header className="page-head">
        <h1>People</h1>
        <button type="button" className="primary" onClick={() => setAdding(true)}>
          Add person
        </button>
      </header>
      <p className="help">
        {people !== null && people.length === 1
          ? "You are the only person on this install."
          : "Accounts sign in with a password. Workspace access is a project role."}
      </p>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      {people === null ? (
        <p>Loading…</p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Access</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {people.map((person) => (
              <tr key={person.id}>
                <td>{person.display_name}</td>
                <td>{person.email}</td>
                <td>
                  {person.is_system_admin ? "System admin" : "Member"}
                  {person.memberships.length > 0 &&
                    ` · ${person.memberships.map((item) => roleLabel(item.role)).join(", ")}`}
                </td>
                <td>{person.disabled ? "Disabled" : "Active"}</td>
                <td>
                  <button
                    type="button"
                    className="quiet"
                    onClick={() =>
                      void patch(person.id, { disabled: !person.disabled }, setPeople, setIssue)
                    }
                  >
                    {person.disabled ? "Enable" : "Disable"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {manageable.length > 0 && people !== null && (
        <GrantAccess people={people} projects={manageable} onGranted={setPeople} />
      )}
      {adding && (
        <Dialog title="Add person" onClose={() => setAdding(false)}>
          <AddPerson
            onCreated={(person) => {
              setPeople((current) => [...(current ?? []), { ...person, memberships: [] }]);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </Dialog>
      )}
    </section>
  );
}

function AddPerson({
  onCreated,
  onCancel,
}: {
  onCreated: (person: Person) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [admin, setAdmin] = useState(false);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!email.includes("@")) {
      setIssue("Enter an email address.");
      return;
    }
    if (password.length < 12) {
      setIssue("Password must be at least 12 characters.");
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      onCreated(
        await api.createUser({
          email,
          display_name: name.trim(),
          password,
          is_system_admin: admin,
        }),
      );
    } catch (error) {
      setIssue(error instanceof ApiError && error.error === "email_taken" ? "That email is already on this install." : messageOf(error));
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={(event) => void submit(event)}>
      <label>
        Name
        <input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      </label>
      <label>
        Email
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <p className="help">At least 12 characters. Share it with them out of band. This install does not send mail.</p>
      <label className="check">
        <input type="checkbox" checked={admin} onChange={(event) => setAdmin(event.target.checked)} />
        System admin
      </label>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      <div className="actions">
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Adding…" : "Add person"}
        </button>
      </div>
    </form>
  );
}

function GrantAccess({
  people,
  projects,
  onGranted,
}: {
  people: Person[];
  projects: Project[];
  onGranted: (people: Person[]) => void;
}) {
  const [email, setEmail] = useState(people[0]?.email ?? "");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [role, setRole] = useState<Role>("viewer");
  const [issue, setIssue] = useState("");

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setIssue("");
    try {
      await api.addMember(projectId, { email, role });
      onGranted(await api.users());
    } catch (error) {
      setIssue(messageOf(error));
    }
  }

  return (
    <form className="stack grant" onSubmit={(event) => void submit(event)}>
      <h2>Workspace access</h2>
      <label>
        Person
        <select value={email} onChange={(event) => setEmail(event.target.value)}>
          {people.map((person) => (
            <option key={person.id} value={person.email}>
              {person.display_name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Workspace
        <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Role
        <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
          <option value="viewer">Viewer</option>
          <option value="editor">Editor</option>
          <option value="admin">Admin</option>
          <option value="owner">Owner</option>
        </select>
      </label>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      <button type="submit" className="primary">
        Grant access
      </button>
    </form>
  );
}

function RolesPage() {
  const rows = [
    ["Read mocks, logs, and files", "yes", "yes", "yes", "yes"],
    ["Create and edit mocks, folders, files, and auth profiles", "", "yes", "yes", "yes"],
    ["Project settings, management keys, import and export", "", "", "yes", "yes"],
    ["Manage members, except the owner", "", "", "yes", "yes"],
    ["Delete the project", "", "", "", "yes"],
    ["Users and installation settings", "", "", "", ""],
  ];
  return (
    <section className="page">
      <h1>Roles</h1>
      <p className="help">
        These four roles are fixed. A system admin is separate from a project role and can read every project, delete a
        project, and change users and installation settings.
      </p>
      <table className="data">
        <thead>
          <tr>
            <th>Permission</th>
            <th>Viewer</th>
            <th>Editor</th>
            <th>Admin</th>
            <th>Owner</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, index) => (
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function WorkspacesPage({
  me,
  projects,
  origin,
  go,
  onProjects,
  onProjectCreated,
}: {
  me: Me;
  projects: Project[];
  origin: string;
  go: (href: string) => void;
  onProjects: (projects: Project[]) => void;
  onProjectCreated: (project: Project) => void;
}) {
  const [issue, setIssue] = useState("");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [copiedId, setCopiedId] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [confirmSlug, setConfirmSlug] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [counts, setCounts] = useState<Record<string, { endpoints: number | null; members: number | null }>>({});

  useEffect(() => {
    let cancel = false;
    setCounts({});
    const merge = (projectId: string, patch: Partial<{ endpoints: number | null; members: number | null }>) => {
      if (cancel) {
        return;
      }
      setCounts((current) => ({
        ...current,
        [projectId]: {
          endpoints: current[projectId]?.endpoints ?? null,
          members: current[projectId]?.members ?? null,
          ...patch,
        },
      }));
    };
    for (const project of projects) {
      void api.mocks(project.id).then(
        (mocks) => merge(project.id, { endpoints: countEndpoints(mocks) }),
        () => merge(project.id, { endpoints: null }),
      );
      if (canManage(me, project.id) || me.is_system_admin) {
        void api.members(project.id).then(
          (members) => merge(project.id, { members: members.length }),
          () => merge(project.id, { members: null }),
        );
      }
    }
    return () => {
      cancel = true;
    };
  }, [projects, me]);

  function copyBase(project: Project): void {
    void navigator.clipboard.writeText(origin + "/p/" + project.slug).then(() => {
      setCopiedId(project.id);
      window.setTimeout(() => setCopiedId((current) => (current === project.id ? "" : current)), 1400);
    });
  }

  async function remove(project: Project): Promise<void> {
    setDeleteBusy(true);
    setIssue("");
    try {
      await api.deleteProject(project.id);
      onProjects(projects.filter((item) => item.id !== project.id));
      setDeleting(null);
    } catch (error) {
      setIssue(messageOf(error));
    } finally {
      setDeleteBusy(false);
    }
  }

  const needle = query.trim().toLowerCase();
  const filtered = projects.filter((project) => {
    const role = me.memberships.find((item) => item.project_id === project.id)?.role;
    const matchesQuery = needle === "" || project.name.toLowerCase().includes(needle) || project.slug.toLowerCase().includes(needle);
    const matchesRole = roleFilter === "all" || role === roleFilter;
    return matchesQuery && matchesRole;
  });

  return (
    <section className="page admin-workspaces">
      <header className="page-head workspace-directory-head">
        <div>
          <h1>Workspaces</h1>
          <p className="page-intro">Open, copy, export, or remove mock API workspaces.</p>
        </div>
        <button type="button" className="primary" onClick={() => setCreating(true)}>
          New workspace
        </button>
      </header>
      {issue !== "" && (
        <p className="error-box" role="alert">
          {issue}
        </p>
      )}
      {projects.length > 0 && (
        <div className="workspace-filterbar">
          <label htmlFor="workspace-search">
            <span className="sr">Search workspaces</span>
            <input
              id="workspace-search"
              placeholder="Search by name or slug…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label htmlFor="workspace-role-filter">
            <span className="sr">Role filter</span>
            <select id="workspace-role-filter" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="all">All roles</option>
              <option value="owner">Owner</option>
              <option value="admin">Admin</option>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
          </label>
        </div>
      )}
      {projects.length === 0 ? (
        <div className="state-view empty-workspaces">
          <h2>No workspaces yet.</h2>
          <p>Create a workspace to start serving mock routes.</p>
          <button type="button" className="primary" onClick={() => setCreating(true)}>
            New workspace
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="state-view empty-workspaces">
          <h2>No workspace matches these filters.</h2>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setQuery("");
              setRoleFilter("all");
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data workspaces-table">
            <thead>
              <tr>
                <th>Workspace</th>
                <th>Base URL</th>
                <th className="numeric">Endpoints</th>
                <th className="numeric">Members</th>
                <th>Your role</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((project) => {
                const role = me.memberships.find((item) => item.project_id === project.id)?.role;
                const canDelete = role === "owner" || me.is_system_admin;
                const base = origin + "/p/" + project.slug;
                return (
                  <tr key={project.id}>
                    <td className="workspace-name-cell">
                      <a
                        href={"/w/" + project.id + "/endpoints"}
                        onClick={(event) => {
                          event.preventDefault();
                          go("/w/" + project.id + "/endpoints");
                        }}
                      >
                        {project.name}
                      </a>
                      {project.description && <span>{project.description}</span>}
                    </td>
                    <td>
                      <span className="base-url-cell">
                        <span className="mono">/p/{project.slug}</span>
                        <button type="button" className="quiet small" onClick={() => copyBase(project)}>
                          {copiedId === project.id ? "Copied" : "Copy"}
                        </button>
                      </span>
                    </td>
                    <td className="numeric">{counts[project.id]?.endpoints ?? "—"}</td>
                    <td className="numeric">{counts[project.id]?.members ?? "—"}</td>
                    <td>
                      <span className={"pill role-" + (role ?? "system")}>{role ? roleLabel(role) : me.is_system_admin ? "System admin" : ""}</span>
                    </td>
                    <td className="row-actions">
                      {(canManage(me, project.id) || me.is_system_admin) && (
                        <button
                          type="button"
                          className="quiet"
                          onClick={() => {
                            void api.downloadExport(project.id, project.slug).catch((error: unknown) => {
                              setIssue(messageOf(error));
                            });
                          }}
                        >
                          Export
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="text danger"
                          onClick={() => {
                            setConfirmSlug("");
                            setDeleting(project);
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <span className="sr" role="status">{copiedId === "" ? "" : "Copied base URL"}</span>
      {creating && (
        <Dialog title="New workspace" onClose={() => setCreating(false)}>
          <CreateWorkspaceForm
            origin={origin}
            onCreated={(project) => {
              setCreating(false);
              onProjectCreated(project);
            }}
            onCancel={() => setCreating(false)}
            importHref={projects[0] ? "/w/" + projects[0].id + "/transfer" : undefined}
            go={go}
          />
        </Dialog>
      )}
      {deleting && (
        <Dialog title="Delete workspace" onClose={() => setDeleting(null)}>
          <p>
            Delete <strong>{deleting.name}</strong>? Endpoints, files, auth profiles, and request logs in it are removed.
          </p>
          {(canManage(me, deleting.id) || me.is_system_admin) && (
            <p>
              <button
                type="button"
                className="quiet small"
                onClick={() => {
                  void api.downloadExport(deleting.id, deleting.slug).catch((error: unknown) => setIssue(messageOf(error)));
                }}
              >
                Download archive first
              </button>
            </p>
          )}
          <label htmlFor="admin-confirm-workspace-slug">
            Type <span className="mono">{deleting.slug}</span> to confirm
            <input
              id="admin-confirm-workspace-slug"
              className="mono"
              value={confirmSlug}
              onChange={(event) => setConfirmSlug(event.target.value)}
            />
          </label>
          <div className="actions">
            <button type="button" className="quiet" autoFocus onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={deleteBusy || confirmSlug !== deleting.slug}
              onClick={() => void remove(deleting)}
            >
              {deleteBusy ? "Deleting…" : "Delete workspace"}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function countEndpoints(mocks: { method: string; path_template: string }[]): number {
  const keys = new Set<string>();
  for (const mock of mocks) {
    keys.add(mock.method + " " + mock.path_template);
  }
  return keys.size;
}
function KeysPage({ me, projects }: { me: Me; projects: Project[] }) {
  const manageable = projects.filter((project) => canManage(me, project.id));
  const [projectId, setProjectId] = useState(manageable[0]?.id ?? "");
  const [keys, setKeys] = useState<ManagementKey[] | null>(null);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"project" | "all">("project");
  const [issue, setIssue] = useState("");
  const [secret, setSecret] = useState<{ name: string; key: string } | null>(null);

  useEffect(() => {
    if (projectId === "") {
      return;
    }
    let cancel = false;
    api
      .apiKeys(projectId)
      .then((rows) => {
        if (!cancel) {
          setKeys(rows);
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setIssue(messageOf(error));
        }
      });
    return () => {
      cancel = true;
    };
  }, [projectId]);

  async function create(event: FormEvent): Promise<void> {
    event.preventDefault();
    setIssue("");
    try {
      const created = await api.createApiKey(projectId, { name: name.trim(), scope });
      setSecret({ name: created.name, key: created.key });
      setName("");
      setKeys(await api.apiKeys(projectId));
    } catch (error) {
      setIssue(messageOf(error));
    }
  }

  if (manageable.length === 0) {
    return (
      <section className="page narrow">
        <h1>Management keys</h1>
        <p>No management keys. People sign in with a password. Keys are for scripts that call this install.</p>
        <p className="help">You need to be an admin or owner of a workspace to issue a key.</p>
      </section>
    );
  }

  return (
    <section className="page">
      <h1>Management keys</h1>
      <p className="help">They grant access to this install, not to a mocked API.</p>
      <label>
        Workspace
        <select
          value={projectId}
          onChange={(event) => {
            setProjectId(event.target.value);
            setKeys(null);
          }}
        >
          {manageable.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      {keys === null ? (
        <p>Loading…</p>
      ) : keys.length === 0 ? (
        <p>No management keys. People sign in with a password. Keys are for scripts that call this install.</p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Prefix</th>
              <th>Scope</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => (
              <tr key={key.id}>
                <td>{key.name}</td>
                <td className="mono">{key.key_prefix}</td>
                <td>{key.project_id === null ? "All your workspaces" : "This workspace"}</td>
                <td>{key.revoked_at === null ? "Active" : "Revoked"}</td>
                <td>
                  {key.revoked_at === null && (
                    <button
                      type="button"
                      className="text danger"
                      onClick={() => {
                        if (!window.confirm(`Revoke ${key.name}?`)) {
                          return;
                        }
                        void api.revokeApiKey(projectId, key.id).then(
                          () => setKeys((current) => current?.map((item) => (item.id === key.id ? { ...item, revoked_at: Date.now() } : item)) ?? null),
                          (error: unknown) => setIssue(messageOf(error)),
                        );
                      }}
                    >
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form className="stack grant" onSubmit={(event) => void create(event)}>
        <h2>New management key</h2>
        <label>
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Scope
          <select value={scope} onChange={(event) => setScope(event.target.value as "project" | "all")}>
            <option value="project">This workspace</option>
            <option value="all">Every workspace you belong to</option>
          </select>
        </label>
        <button type="submit" className="primary" disabled={name.trim() === ""}>
          Create key
        </button>
      </form>
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}
    </section>
  );
}

function SecretDialog({ secret, onClose }: { secret: { name: string; key: string }; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="Copy this key now" onClose={copied ? onClose : () => undefined}>
      <p>Mockrathon will not show {secret.name} again.</p>
      <p className="mono secret">{secret.key}</p>
      <div className="actions">
        <button
          type="button"
          className="primary"
          onClick={() => {
            void navigator.clipboard.writeText(secret.key).then(() => setCopied(true));
          }}
        >
          Copy
        </button>
        <button type="button" className="quiet" disabled={!copied} onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}

function SettingsPage({ me }: { me: Me }) {
  const [settings, setSettings] = useState<InstallSettings | null>(null);
  const [saved, setSaved] = useState(false);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me.is_system_admin) {
      return;
    }
    let cancel = false;
    api
      .settings()
      .then((value) => {
        if (!cancel) {
          setSettings(value);
        }
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setIssue(messageOf(error));
        }
      });
    return () => {
      cancel = true;
    };
  }, [me.is_system_admin]);

  if (!me.is_system_admin) {
    return (
      <section className="page narrow">
        <h1>Settings</h1>
        <p>Only a system admin can change installation settings.</p>
      </section>
    );
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (settings === null) {
      return;
    }
    setBusy(true);
    setIssue("");
    setSaved(false);
    try {
      setSettings(await api.updateSettings(settings));
      setSaved(true);
    } catch (error) {
      setIssue(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page narrow">
      <h1>Settings</h1>
      <p className="help">
        Listen address, port, and the database file come from the process environment. These values are the limits stored
        for this install.
      </p>
      {settings === null ? (
        <p>Loading…</p>
      ) : (
        <form className="stack" onSubmit={(event) => void submit(event)}>
          <NumberField
            label="Log retention"
            help="Days to keep inspector events."
            value={settings.request_log_retention_days}
            onChange={(value) => setSettings({ ...settings, request_log_retention_days: value })}
          />
          <NumberField
            label="Script timeout default"
            help="Milliseconds."
            value={settings.script_timeout_ms_default}
            onChange={(value) => setSettings({ ...settings, script_timeout_ms_default: value })}
          />
          <NumberField
            label="Script timeout max"
            help="Milliseconds. Hard ceiling is 2000."
            value={settings.script_timeout_ms_max}
            onChange={(value) => setSettings({ ...settings, script_timeout_ms_max: value })}
          />
          <NumberField
            label="Script memory default"
            help="Megabytes."
            value={settings.script_memory_mb_default}
            onChange={(value) => setSettings({ ...settings, script_memory_mb_default: value })}
          />
          <NumberField
            label="Script memory max"
            help="Megabytes. Hard ceiling is 64."
            value={settings.script_memory_mb_max}
            onChange={(value) => setSettings({ ...settings, script_memory_mb_max: value })}
          />
          <NumberField
            label="Max upload"
            help="Bytes, for binary bodies. Hard ceiling is 25 MB."
            value={settings.max_asset_bytes}
            onChange={(value) => setSettings({ ...settings, max_asset_bytes: value })}
          />
          {issue !== "" && (
            <p className="issue" role="alert">
              {issue}
            </p>
          )}
          {saved && <p role="status">Settings saved.</p>}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Saving…" : saved ? "Saved" : "Save settings"}
          </button>
        </form>
      )}
    </section>
  );
}

function NumberField({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        inputMode="numeric"
        value={String(value)}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isInteger(next)) {
            onChange(next);
          }
        }}
      />
      <span className="help">{help}</span>
    </label>
  );
}

async function patch(
  id: string,
  body: { disabled?: boolean },
  setPeople: (value: Person[] | ((current: Person[] | null) => Person[] | null)) => void,
  setIssue: (value: string) => void,
): Promise<void> {
  setIssue("");
  try {
    const updated = await api.updateUser(id, body);
    setPeople((current) => current?.map((person) => (person.id === id ? { ...person, ...updated } : person)) ?? null);
  } catch (error) {
    setIssue(messageOf(error));
  }
}

function canManage(me: Me, projectId: string): boolean {
  const role = me.memberships.find((item) => item.project_id === projectId)?.role;
  return role === "owner" || role === "admin";
}

export function roleLabel(role: string): string {
  if (role === "owner") {
    return "Owner";
  }
  if (role === "admin") {
    return "Admin";
  }
  if (role === "editor") {
    return "Editor";
  }
  if (role === "viewer") {
    return "Viewer";
  }
  return role;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "The request failed.";
}
