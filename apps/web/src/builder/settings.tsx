import { useEffect, useState, type FormEvent } from "react";
import { ApiError, api, type Project } from "../api";

export function SettingsPage({
  project,
  onUpdated,
  readOnly = false,
}: {
  project: Project;
  onUpdated: (project: Project) => void;
  readOnly?: boolean;
}) {
  const [name, setName] = useState(project.name);
  const [slug, setSlug] = useState(project.slug);
  const [description, setDescription] = useState(project.description ?? "");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    setName(project.name);
    setSlug(project.slug);
    setDescription(project.description ?? "");
    setSaved(true);
  }, [project]);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (name.trim() === "") {
      setIssue("Name is required.");
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      const next = await api.updateProject(project.id, {
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim() === "" ? null : description.trim(),
      });
      onUpdated(next);
      setSaved(true);
    } catch (error) {
      setIssue(
        error instanceof ApiError && error.message === "slug_taken" ? "That slug is already used." : messageOf(error),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page narrow">
      <h1>Workspace</h1>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <label htmlFor="settings-name">
          Name
          <input
            id="settings-name"
            disabled={readOnly}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setSaved(false);
            }}
          />
        </label>
        <label htmlFor="settings-slug">
          Slug
          <input
            id="settings-slug"
            className="mono"
            disabled={readOnly}
            value={slug}
            onChange={(event) => {
              setSlug(event.target.value);
              setSaved(false);
            }}
          />
        </label>
        <label htmlFor="settings-description">
          Description
          <textarea
            id="settings-description"
            disabled={readOnly}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              setSaved(false);
            }}
          />
        </label>
        {issue !== "" && (
          <p className="issue" role="alert">
            {issue}
          </p>
        )}
        {!readOnly && (
        <button type="submit" className={saved ? "quiet" : "primary"} disabled={busy || saved}>
          {busy ? "Saving…" : saved ? "Saved" : "Save"}
        </button>
        )}
      </form>
    </section>
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Could not save.";
}
