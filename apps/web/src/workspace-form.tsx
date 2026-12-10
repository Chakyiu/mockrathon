import { useState, type FormEvent } from "react";
import { ApiError, api, type Project } from "./api";

export function CreateWorkspaceForm({
  origin,
  onCreated,
  onCancel,
  importHref,
  go,
}: {
  origin?: string;
  onCreated: (project: Project) => void;
  onCancel?: () => void;
  importHref?: string;
  go?: (href: string) => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const shownSlug = slug || "slug";

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (name.trim() === "") {
      setIssue("Name is required.");
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setIssue("Use lowercase letters, numbers, and hyphens.");
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      onCreated(
        await api.createProject({
          name: name.trim(),
          slug,
          description: description.trim() === "" ? null : description.trim(),
        }),
      );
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
        <span className="input-adorn">
          <span className="input-suffix">/p/</span>
          <input
            id="workspace-slug"
            className="mono"
            value={slug}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(event.target.value);
            }}
          />
        </span>
      </label>
      <p className="help">
        Base URL: <span className="mono">{origin ?? "http://127.0.0.1:8080"}/p/{shownSlug}</span>
      </p>
      <label htmlFor="workspace-description">
        Description <span className="help inline">Optional</span>
        <textarea
          id="workspace-description"
          rows={2}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      {importHref !== undefined && (
        <p className="help">
          Have an export?{" "}
          <a
            href={importHref}
            onClick={(event) => {
              if (go === undefined) {
                return;
              }
              event.preventDefault();
              onCancel?.();
              go(importHref);
            }}
          >
            Import a workspace archive
          </a>
        </p>
      )}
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
