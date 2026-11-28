import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Me, Project } from "../api";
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
  const copyTimer = useRef<number | null>(null);
  const base = `${origin}/p/${project.slug}`;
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
          Live
        </a>
        <details className="account" onKeyDown={closeAccount}>
          <summary>{me.display_name}</summary>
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
