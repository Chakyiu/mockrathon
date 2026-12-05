import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api, type Me, type Project } from "../api";
import { roleLabel } from "../admin/portal";
import { useLeave } from "../leave";

const NAV = [
  ["endpoints", "Endpoints"],
  ["inspector", "Inspector"],
  ["auth", "Auth profiles"],
  ["files", "Files"],
  ["transfer", "Import / export"],
  ["settings", "Workspace"],
] as const;

const NAV_ICONS: Record<(typeof NAV)[number][0], string> = {
  endpoints: "M4 6h16M4 12h16M4 18h10",
  inspector: "M3 12h4l3-8 4 16 3-8h4",
  auth: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5z",
  files: "M7 3h7l4 4v14H7zM14 3v4h4",
  transfer: "M7 8h10m0 0-3-3m3 3-3 3M17 16H7m0 0 3-3m-3 3 3 3",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8 4-.9-2.1 1.4-2-1.8-1.8-2 1.4L14.6 6h-5.2l-.9 2.1-2-1.4-1.8 1.8 1.4 2L6 12l2.1.9-1.4 2 1.8 1.8 2-1.4.9 2.1h5.2l.9-2.1 2 1.4 1.8-1.8-1.4-2L22 12Z",
};

function NavIcon({ id }: { id: (typeof NAV)[number][0] }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={NAV_ICONS[id]} />
    </svg>
  );
}

export function Shell({
  project,
  projects,
  section,
  origin,
  me,
  readOnly,
  onSwitch,
  onCreate,
  onSignOut,
  go,
  children,
}: {
  project: Project;
  projects: Project[];
  section: string;
  origin: string;
  me: Me;
  readOnly: boolean;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  onSignOut: () => void;
  go: (href: string, replace?: boolean) => void;
  children: ReactNode;
}) {
  const leave = useLeave();
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const copyTimer = useRef<number | null>(null);
  const base = `${origin}/p/${project.slug}`;
  useEffect(() => {
    let cancel = false;
    setLiveCount(null);
    api.requestLogs(project.id).then(
      (page) => {
        if (!cancel) {
          setLiveCount(page.items.length);
        }
      },
      () => undefined,
    );
    return () => {
      cancel = true;
    };
  }, [project.id]);
  useEffect(() => {
    setCopied(false);
    return () => {
      if (copyTimer.current !== null) {
        window.clearTimeout(copyTimer.current);
      }
    };
  }, [base]);
  function copyBase(): void {
    void navigator.clipboard.writeText(base).then(
      () => {
        setCopied(true);
        if (copyTimer.current !== null) {
          window.clearTimeout(copyTimer.current);
        }
        copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
      },
      () => undefined,
    );
  }
  function closeAccount(event: KeyboardEvent<HTMLDetailsElement>): void {
    if (event.key !== "Escape" || !event.currentTarget.open) {
      return;
    }
    event.preventDefault();
    event.currentTarget.open = false;
    event.currentTarget.querySelector("summary")?.focus();
  }
  const role = me.memberships.find((item) => item.project_id === project.id)?.role;
  const initials = me.display_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "M";
  const canAdmin = me.is_system_admin || me.memberships.some((item) => item.role === "owner" || item.role === "admin");
  const adminHref = me.is_system_admin ? "/admin/people" : "/admin/workspaces";
  const open = (href: string) => leave(() => go(href));
  return (
    <div className="app">
      <header className="header">
        <a
          className="mark"
          href={`/w/${project.id}/endpoints`}
          onClick={(event) => {
            event.preventDefault();
            open(`/w/${project.id}/endpoints`);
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
        <div className="workspace">
          <select
            aria-label="Workspace"
            value={project.id}
            onChange={(event) => {
              const id = event.target.value;
              event.target.value = project.id;
              if (id !== project.id) {
                leave(() => onSwitch(id));
              }
            }}
          >
            {projects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <button type="button" aria-label="New workspace" onClick={() => leave(onCreate)}>
            New
          </button>
        </div>
        <div className="url">
          <span className="mono" data-testid="base-url">
            {base}
          </span>
          <button type="button" aria-label={copied ? "Copied base URL" : "Copy base URL"} onClick={copyBase}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <span className="sr" role="status">
          {copied ? "Copied base URL" : ""}
        </span>
        <a
          className="live"
          href={`/w/${project.id}/inspector`}
          onClick={(event) => {
            event.preventDefault();
            open(`/w/${project.id}/inspector`);
          }}
        >
          <i aria-hidden="true" />
          {liveCount === null ? "Live" : `Live · ${liveCount}`}
        </a>
        <details className="account" onKeyDown={closeAccount}>
          <summary>
            <span className="avatar" aria-hidden="true">{initials}</span>
            {me.display_name}
          </summary>
          <div className="account-panel">
            <p>{role ? roleLabel(role) : me.is_system_admin ? "System admin" : "Signed in"}</p>
            {canAdmin && (
              <a
                href={adminHref}
                onClick={(event) => {
                  event.preventDefault();
                  leave(() => go(adminHref));
                }}
              >
                Admin
              </a>
            )}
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
        <nav className={menuOpen ? "nav open" : "nav"} aria-label="Builder">
          {NAV.map(([id, label]) => (
            <a
              key={id}
              href={`/w/${project.id}/${id}`}
              aria-current={section === id ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setMenuOpen(false);
                open(`/w/${project.id}/${id}`);
              }}
            >
              <NavIcon id={id} />
              {label}
            </a>
          ))}
        </nav>
        <main>
          {readOnly && <p className="help view-note">Viewer access. You can look and send a test. Saving is turned off.</p>}
          {children}
        </main>
      </div>
    </div>
  );
}
