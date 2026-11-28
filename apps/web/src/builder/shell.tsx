import { useState, type ReactNode } from "react";
import type { Project } from "../api";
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
  onSwitch,
  onCreate,
  go,
  children,
}: {
  project: Project;
  projects: Project[];
  section: string;
  origin: string;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  go: (href: string, replace?: boolean) => void;
  children: ReactNode;
}) {
  const leave = useLeave();
  const [menuOpen, setMenuOpen] = useState(false);
  const base = `${origin}/p/${project.slug}`;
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
        <label className="switcher">
          <span className="sr">Workspace</span>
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
        </label>
        <button type="button" className="quiet" onClick={() => leave(onCreate)}>
          New workspace
        </button>
        <p className="base">
          <span className="sr">Base URL</span>
          <span className="mono" data-testid="base-url">
            {base}
          </span>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              void navigator.clipboard.writeText(base);
            }}
          >
            Copy
          </button>
        </p>
        <a
          className="live"
          href={`/w/${project.id}/inspector`}
          onClick={(event) => {
            event.preventDefault();
            open(`/w/${project.id}/inspector`);
          }}
        >
          Live
        </a>
        <span className="account">Local owner</span>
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
        <main>{children}</main>
      </div>
    </div>
  );
}
