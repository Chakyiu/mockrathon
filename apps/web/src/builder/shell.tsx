import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api, type Me, type Project } from "../api";
import { roleLabel } from "../admin/portal";
import { useLeave } from "../leave";
import { ThemePicker } from "../theme-picker";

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

function WorkspaceSwitcher({
  project,
  projects,
  me,
  onSwitch,
  onCreate,
  go,
}: {
  project: Project;
  projects: Project[];
  me: Me;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  go: (href: string) => void;
}) {
  const leave = useLeave();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const role = me.memberships.find((item) => item.project_id === project.id)?.role;
  const canAdmin = me.is_system_admin || me.memberships.some((item) => item.role === "owner" || item.role === "admin");
  const directoryHref = canAdmin ? "/admin/workspaces" : "/w/" + project.id + "/settings";
  const directoryLabel = canAdmin ? "All workspaces" : "Workspace settings";
  const needle = query.trim().toLowerCase();
  const filtered = projects.filter((item) =>
    needle === "" || item.name.toLowerCase().includes(needle) || item.slug.toLowerCase().includes(needle),
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: globalThis.MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const active = wrapRef.current?.querySelector<HTMLButtonElement>(".workspace-option.keyboard");
      const focused = document.activeElement;
      const focusIsOption = focused instanceof HTMLButtonElement && focused.classList.contains("workspace-option");
      if ((projects.length < 5 && focused === triggerRef.current) || focusIsOption) {
        active?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open, activeIndex, projects.length]);

  function close(restoreFocus = false): void {
    setOpen(false);
    setQuery("");
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }

  function choose(id: string): void {
    close();
    if (id !== project.id) {
      leave(() => onSwitch(id));
    }
  }

  function onPopoverKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Enter") {
      return;
    }
    if (event.key === "Enter" && event.target instanceof HTMLButtonElement && !event.target.classList.contains("workspace-option")) {
      return;
    }
    event.preventDefault();
    if (event.key === "Enter") {
      const item = filtered[activeIndex];
      if (item !== undefined) {
        choose(item.id);
      }
      return;
    }
    if (filtered.length === 0) {
      return;
    }
    const delta = event.key === "ArrowDown" ? 1 : -1;
    setActiveIndex((current) => (current + delta + filtered.length) % filtered.length);
  }

  return (
    <div className="workspace-switcher" ref={wrapRef}>
      <button
        type="button"
        ref={triggerRef}
        className="workspace-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          setActiveIndex(Math.max(0, projects.findIndex((item) => item.id === project.id)));
        }}
      >
        <span className="workspace-trigger-name">{project.name}</span>
        {(role !== undefined || me.is_system_admin) && (
          <span className={"pill role-" + (role ?? "system")}>{role ? roleLabel(role) : "System admin"}</span>
        )}
        <span className="chevron" aria-hidden="true">⌄</span>
      </button>
      {open && (
        <div className="workspace-popover" onKeyDown={onPopoverKeyDown}>
          {projects.length >= 5 && (
            <input
              aria-label="Filter workspaces"
              placeholder="Filter workspaces…"
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
            />
          )}
          <div className="workspace-options" role="listbox" aria-label="Workspaces">
            {filtered.map((item, index) => {
              const itemRole = me.memberships.find((member) => member.project_id === item.id)?.role;
              return (
                <button
                  type="button"
                  key={item.id}
                  role="option"
                  aria-selected={item.id === project.id}
                  className={"workspace-option" + (item.id === project.id ? " active" : "") + (index === activeIndex ? " keyboard" : "")}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(item.id)}
                >
                  <span className="workspace-option-main">
                    <span className="workspace-option-name">{item.name}</span>
                    <span className="workspace-option-meta mono">/p/{item.slug}</span>
                  </span>
                  {(itemRole !== undefined || me.is_system_admin) && (
                    <span className={"pill role-" + (itemRole ?? "system")}>{itemRole ? roleLabel(itemRole) : "System admin"}</span>
                  )}
                </button>
              );
            })}
            {filtered.length === 0 && <p className="workspace-empty">No workspace matches that filter.</p>}
          </div>
          <div className="workspace-popover-footer">
            <button
              type="button"
              onClick={() => {
                close();
                leave(onCreate);
              }}
            >
              + New workspace
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                leave(() => go(directoryHref));
              }}
            >
              {directoryLabel}
            </button>
          </div>
        </div>
      )}
    </div>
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
        <WorkspaceSwitcher
          project={project}
          projects={projects}
          me={me}
          onSwitch={onSwitch}
          onCreate={onCreate}
          go={go}
        />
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
        <ThemePicker />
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
