import { useState } from "react";
import { ApiError, api, type Me, type OpenApiImport, type Project } from "../api";

export function TransferPage({
  project,
  me,
  onOpenEndpoints,
  onImported,
}: {
  project: Project;
  me: Me;
  onOpenEndpoints: () => void;
  onImported: (project: Project) => void;
}) {
  const role = me.memberships.find((item) => item.project_id === project.id)?.role;
  const canTransfer = role === "owner" || role === "admin";
  const [openApiFile, setOpenApiFile] = useState<File | null>(null);
  const [workspaceFile, setWorkspaceFile] = useState<File | null>(null);
  const [reading, setReading] = useState("");
  const [issue, setIssue] = useState("");
  const [result, setResult] = useState<OpenApiImport | null>(null);
  const [imported, setImported] = useState("");

  async function importOpenApi(): Promise<void> {
    if (openApiFile === null) {
      setIssue("Choose an OpenAPI file.");
      return;
    }
    setReading(openApiFile.name);
    setIssue("");
    setResult(null);
    try {
      setResult(await api.importOpenApi(project.id, openApiFile));
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "The file could not be imported.");
    } finally {
      setReading("");
    }
  }

  async function importWorkspace(): Promise<void> {
    if (workspaceFile === null) {
      setIssue("Choose a workspace file.");
      return;
    }
    setReading(workspaceFile.name);
    setIssue("");
    setImported("");
    try {
      const created = await api.importWorkspace(workspaceFile);
      const note =
        created.oauth_clients_omitted > 0
          ? ` OAuth client secrets are not in the file, so ${created.oauth_clients_omitted} client${created.oauth_clients_omitted === 1 ? "" : "s"} were left out.`
          : "";
      setImported(`Created ${created.project.name} with ${created.created_mocks} endpoints.${note}`);
      onImported(created.project);
    } catch (error) {
      setIssue(error instanceof ApiError ? error.message : "The workspace file could not be imported.");
    } finally {
      setReading("");
    }
  }

  return (
    <section className="page">
      <h1>Import / export</h1>
      {!canTransfer && (
        <p className="help">Import and export need an admin or an owner of this workspace.</p>
      )}
      <div className="transfer-grid">
        <section>
          <h2>Import OpenAPI</h2>
          <p className="help">JSON or YAML. Security schemes are listed for you to confirm. They are not turned on, because the file has no fixture credentials.</p>
          <label>
            Choose OpenAPI file
            <input
              type="file"
              accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
              disabled={!canTransfer || reading !== ""}
              onChange={(event) => {
                setOpenApiFile(event.target.files?.[0] ?? null);
                setResult(null);
                setIssue("");
              }}
            />
          </label>
          {reading !== "" && <p>Reading {reading}…</p>}
          <button type="button" className="primary" disabled={!canTransfer || reading !== ""} onClick={() => void importOpenApi()}>
            Import
          </button>
          {result !== null && (
            <div>
              <p>
                Created {result.created.length}, skipped {result.skipped.length}.
              </p>
              {result.skipped.length > 0 && (
                <ul>
                  {result.skipped.map((row, index) => (
                    <li key={`${row.method}-${row.path}-${index}`}>
                      {row.method} {row.path}: {row.reason}
                    </li>
                  ))}
                </ul>
              )}
              {result.suggestions.length > 0 && (
                <ul>
                  {result.suggestions.map((scheme) => (
                    <li key={scheme.name}>
                      Found {scheme.type}
                      {scheme.scheme ? ` ${scheme.scheme}` : ""} auth “{scheme.name}”. It is not applied.
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" onClick={onOpenEndpoints}>
                Open endpoints
              </button>
            </div>
          )}
        </section>
        <section>
          <h2>Export</h2>
          <p>Download endpoints, cases, auth profiles, and files for {project.name}.</p>
          <p className="help">This file includes mock secrets you typed, such as expected tokens. It is not encrypted. OAuth client secrets are left out.</p>
          <button
            type="button"
            disabled={!canTransfer || reading !== ""}
            onClick={() => {
              setIssue("");
              void api.downloadExport(project.id, project.slug).catch((error: unknown) => {
                setIssue(error instanceof Error ? error.message : "The export did not download.");
              });
            }}
          >
            Download workspace JSON
          </button>
          <h2>Import workspace</h2>
          <p className="help">Creates a new workspace. Nothing in {project.name} is replaced.</p>
          <label>
            Choose workspace file
            <input
              type="file"
              accept=".json,.zip,application/json,application/zip"
              disabled={reading !== ""}
              onChange={(event) => {
                setWorkspaceFile(event.target.files?.[0] ?? null);
                setImported("");
                setIssue("");
              }}
            />
          </label>
          <button type="button" disabled={reading !== ""} onClick={() => void importWorkspace()}>
            Import workspace
          </button>
          {imported !== "" && <p>{imported}</p>}
        </section>
      </div>
      {issue !== "" && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
    </section>
  );
}
