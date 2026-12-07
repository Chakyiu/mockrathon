import { useEffect, useRef, useState } from "react";
import { ApiError, api, type Me, type OpenApiImport, type Project, type WorkspaceImport } from "../api";

type CardError = {
  title: string;
  detail: string;
};

function formatBytes(size: number): string {
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function transferError(error: unknown, fallback: string, title: string): CardError {
  const detail = error instanceof Error ? error.message : fallback;
  if (error instanceof ApiError && error.status === 403) {
    return {
      title: "Permission denied. Nothing was changed.",
      detail: detail === "forbidden" ? "Import and export need an admin or owner of this workspace." : detail,
    };
  }
  return { title, detail };
}

function UploadIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v5h5" />
    </svg>
  );
}

function WarningIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 8v5" />
      <path d="M12 17h.01" />
      <path d="M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
    </svg>
  );
}

function FileDrop({
  id,
  title,
  help,
  accept,
  file,
  disabled,
  compact,
  onFile,
}: {
  id: string;
  title: string;
  help: string;
  accept: string;
  file: File | null;
  disabled: boolean;
  compact?: boolean;
  onFile: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function removeFile(): void {
    if (inputRef.current !== null) {
      inputRef.current.value = "";
    }
    onFile(null);
  }

  return (
    <div>
      <label
        className={`dropzone${compact === true ? " compact" : ""}${disabled ? " disabled" : ""}${dragging ? " dragging" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(!disabled);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const dropped = event.dataTransfer.files?.[0];
          if (!disabled && dropped !== undefined) {
            onFile(dropped);
          }
        }}
      >
        <input
          id={id}
          ref={inputRef}
          className="sr"
          type="file"
          accept={accept}
          disabled={disabled}
          onChange={(event) => onFile(event.target.files?.[0] ?? null)}
        />
        <span className="drop-icon"><UploadIcon /></span>
        <span>
          <span className="drop-title">{file === null ? title : "Replace file"}</span>
          <span className="drop-help">{help}</span>
        </span>
      </label>
      {file !== null && (
        <div className="file-chip">
          <span className="file-icon"><FileIcon /></span>
          <span className="file-meta">
            <span className="file-name" title={file.name}>{file.name}</span>
            <span className="file-detail">{formatBytes(file.size)} · ready to check</span>
          </span>
          <button type="button" disabled={disabled} onClick={removeFile}>
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

export function TransferPage({
  project,
  me,
  onOpenEndpoints,
  onImported,
  onOpenImported,
}: {
  project: Project;
  me: Me;
  onOpenEndpoints: () => void;
  onImported: (project: Project) => void;
  onOpenImported: (project: Project) => void;
}) {
  const role = me.memberships.find((item) => item.project_id === project.id)?.role;
  const canTransfer = role === "owner" || role === "admin";
  const [openApiFile, setOpenApiFile] = useState<File | null>(null);
  const [workspaceFile, setWorkspaceFile] = useState<File | null>(null);
  const [openApiReading, setOpenApiReading] = useState(false);
  const [workspaceReading, setWorkspaceReading] = useState(false);
  const [openApiError, setOpenApiError] = useState<CardError | null>(null);
  const [workspaceError, setWorkspaceError] = useState<CardError | null>(null);
  const [exportError, setExportError] = useState<CardError | null>(null);
  const [result, setResult] = useState<OpenApiImport | null>(null);
  const [createdWorkspace, setCreatedWorkspace] = useState<WorkspaceImport | null>(null);
  const [exportState, setExportState] = useState<"idle" | "preparing" | "done">("idle");
  const [exportFilename, setExportFilename] = useState("");
  const [exportEmpty, setExportEmpty] = useState<boolean | null>(null);

  useEffect(() => {
    let cancel = false;
    setExportEmpty(null);
    setExportError(null);
    Promise.all([
      api.mocks(project.id),
      api.assets(project.id),
      api.profiles(project.id),
      api.oauthClients(project.id),
      api.folders(project.id),
    ])
      .then(([mocks, assets, profiles, clients, folders]) => {
        if (!cancel) {
          setExportEmpty(
            mocks.length === 0 && assets.length === 0 && profiles.length === 0 && clients.length === 0 && folders.length === 0,
          );
        }
      })
      .catch(() => {
        if (!cancel) {
          setExportError({
            title: "Could not check workspace contents.",
            detail: "Export is unavailable until the workspace contents can be loaded.",
          });
        }
      });
    return () => {
      cancel = true;
    };
  }, [project.id]);

  async function importOpenApi(): Promise<void> {
    if (openApiFile === null) {
      return;
    }
    setOpenApiReading(true);
    setOpenApiError(null);
    setResult(null);
    try {
      const imported = await api.importOpenApi(project.id, openApiFile);
      setResult(imported);
      if (imported.created.length > 0) {
        setExportEmpty(false);
      }
    } catch (error) {
      setOpenApiError(transferError(error, "The file could not be imported.", "OpenAPI validation failed. Nothing was imported."));
    } finally {
      setOpenApiReading(false);
    }
  }

  async function importWorkspace(): Promise<void> {
    if (workspaceFile === null) {
      return;
    }
    setWorkspaceReading(true);
    setWorkspaceError(null);
    setCreatedWorkspace(null);
    try {
      const created = await api.importWorkspace(workspaceFile);
      setCreatedWorkspace(created);
      onImported(created.project);
    } catch (error) {
      setWorkspaceError(transferError(error, "The workspace file could not be imported.", "Workspace import failed. Nothing was created."));
    } finally {
      setWorkspaceReading(false);
    }
  }

  async function exportWorkspace(): Promise<void> {
    setExportState("preparing");
    setExportError(null);
    setExportFilename("");
    try {
      const filename = await api.downloadExport(project.id, project.slug);
      setExportFilename(filename);
      setExportState("done");
    } catch (error) {
      setExportState("idle");
      setExportError(transferError(error, "The export did not download.", "Export failed. Nothing was downloaded."));
    }
  }

  return (
    <section className="page transfer-page">
      {!canTransfer && (
        <div className="permission-note">
          <WarningIcon />
          <span><strong>{role === "viewer" ? "Viewer access." : "Transfer restricted."}</strong> Import and export need an admin or owner of this workspace. You can inspect the page, but transfer actions are disabled.</span>
        </div>
      )}
      <div className="transfer-page-head">
        <div>
          <p className="eyebrow">Workspace transfer</p>
          <h1>Import / export</h1>
          <p className="page-intro">Bring an OpenAPI document into this workspace, or move a whole workspace as a portable archive.</p>
        </div>
        <div className="scope-chip">Scope: <strong>{project.name}</strong></div>
      </div>
      <div className="transfer-layout">
        <section className="transfer-card primary-card" aria-labelledby="openapi-title">
          <div className="card-head">
            <div>
              <h2 id="openapi-title">Import OpenAPI</h2>
              <p>Add endpoints to this workspace from a JSON or YAML specification.</p>
            </div>
            <span className="state-pill state-new">Primary flow</span>
          </div>
          <FileDrop
            id="openapi-file"
            title="Choose or drop an OpenAPI file"
            help="JSON or YAML. Existing endpoints stay in place."
            accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
            file={openApiFile}
            disabled={!canTransfer || openApiReading}
            onFile={(file) => {
              setOpenApiFile(file);
              setResult(null);
              setOpenApiError(null);
            }}
          />
          <div className="card-actions">
            <button type="button" className="primary" disabled={!canTransfer || openApiFile === null || openApiReading} onClick={() => void importOpenApi()}>
              {openApiReading ? "Importing…" : "Import OpenAPI"}
            </button>
            {openApiFile === null && <span className="action-note">Choose a file to enable import.</span>}
          </div>
          {openApiReading && (
            <div className="progress-line" role="status">
              <span className="spinner" aria-hidden="true" />
              Reading {openApiFile?.name ?? "file"}… Existing endpoints are unchanged while the file is checked.
            </div>
          )}
          {result !== null && (
            <div className="success-box result-box" role="status">
              <p className="result-title"><span className="result-dot success" />Import complete — {result.created.length} created, {result.skipped.length} skipped</p>
              {result.suggestions.length > 0 && (
                <p>Security schemes are listed for you to confirm. They are not applied because the file has no fixture credentials.</p>
              )}
              {result.created.length > 0 && (
                <div className="result-details" aria-label="Imported endpoints">
                  {result.created.map((row) => (
                    <div className="result-row" key={row.id}>
                      <span className={`method-badge method-${row.method.toLowerCase()}`}>{row.method}</span>
                      <span className="path mono" title={row.path_template}>{row.path_template}</span>
                    </div>
                  ))}
                </div>
              )}
              {result.skipped.length > 0 && (
                <ul className="transfer-result-list">
                  {result.skipped.map((row, index) => (
                    <li key={`${row.method}-${row.path}-${index}`}>
                      {row.method} {row.path}: {row.reason}
                    </li>
                  ))}
                </ul>
              )}
              {result.suggestions.length > 0 && (
                <ul className="security-list">
                  {result.suggestions.map((scheme) => (
                    <li key={scheme.name}>
                      <strong>{scheme.name}</strong>
                      <span>
                        Found {scheme.type}
                        {scheme.scheme ? ` ${scheme.scheme}` : ""} auth. It is not applied.
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="result-actions">
                <button type="button" onClick={onOpenEndpoints}>
                  Open endpoints
                </button>
              </div>
            </div>
          )}
          {openApiError !== null && (
            <div className="error-box" role="alert">
              <p className="error-title">{openApiError.title}</p>
              <p className="error-detail">{openApiError.detail}</p>
            </div>
          )}
        </section>
        <div className="transfer-column">
          <section className="transfer-card" aria-labelledby="export-title">
            <div className="card-head">
              <div>
                <h2 id="export-title">Export workspace</h2>
                <p>Download endpoints, cases, auth profiles, and files for {project.name}.</p>
              </div>
            </div>
            <div className="warning-box">
              <strong>Includes mock secrets</strong>
              This file includes expected tokens and other mock secrets you typed. It is not encrypted. OAuth client secrets are left out.
            </div>
            {exportEmpty === null && exportError === null && (
              <div className="progress-line" role="status">
                <span className="spinner" aria-hidden="true" />
                Checking workspace contents…
              </div>
            )}
            {exportEmpty === true ? (
              <div className="empty-box">
                <strong>Nothing to export yet</strong>
                Create an endpoint, auth profile, or file before downloading a workspace archive.
              </div>
            ) : exportEmpty === false && (
              <>
                <div className="card-actions">
                  <button type="button" disabled={!canTransfer || exportState === "preparing"} onClick={() => void exportWorkspace()}>
                    {exportState === "preparing" ? "Preparing…" : "Download workspace JSON"}
                  </button>
                </div>
                {exportState === "preparing" && (
                  <div className="progress-line" role="status">
                    <span className="spinner" aria-hidden="true" />
                    Preparing workspace export…
                  </div>
                )}
                {exportState === "done" && (
                  <div className="download-ready" role="status">
                    <span className="result-dot success" />
                    <span className="mono">{exportFilename}</span>
                    <span>download started</span>
                  </div>
                )}
              </>
            )}
            {exportError !== null && (
              <div className="error-box" role="alert">
                <p className="error-title">{exportError.title}</p>
                <p className="error-detail">{exportError.detail}</p>
              </div>
            )}
            <p className="fineprint">System settings, people, and management keys are never included.</p>
          </section>
          <section className="transfer-card" aria-labelledby="workspace-import-title">
            <div className="card-head">
              <div>
                <h2 id="workspace-import-title">Import workspace</h2>
                <p>Create a new workspace from an exported .json or .zip archive.</p>
              </div>
            </div>
            <FileDrop
              id="workspace-file"
              title="Choose or drop a workspace export"
              help={`Nothing in ${project.name} is replaced.`}
              accept=".json,.zip,application/json,application/zip"
              file={workspaceFile}
              compact={true}
              disabled={!canTransfer || workspaceReading}
              onFile={(file) => {
                setWorkspaceFile(file);
                setCreatedWorkspace(null);
                setWorkspaceError(null);
              }}
            />
            <div className="card-actions">
              <button type="button" disabled={!canTransfer || workspaceFile === null || workspaceReading} onClick={() => void importWorkspace()}>
                {workspaceReading ? "Importing…" : "Import workspace"}
              </button>
            </div>
            {workspaceReading && (
              <div className="progress-line" role="status">
                <span className="spinner" aria-hidden="true" />
                Reading {workspaceFile?.name ?? "workspace export"}… The current workspace is unchanged.
              </div>
            )}
            {createdWorkspace !== null && (
              <div className="success-box result-box" role="status">
                <p className="result-title"><span className="result-dot success" />Created {createdWorkspace.project.name}</p>
                <p>
                  {createdWorkspace.created_mocks} endpoint{createdWorkspace.created_mocks === 1 ? "" : "s"} imported.
                  {createdWorkspace.oauth_clients_omitted > 0
                    ? ` OAuth client secrets were not in the archive, so ${createdWorkspace.oauth_clients_omitted} client${createdWorkspace.oauth_clients_omitted === 1 ? "" : "s"} ${createdWorkspace.oauth_clients_omitted === 1 ? "was" : "were"} left out.`
                    : ""}
                </p>
                {createdWorkspace.skipped.length > 0 && (
                  <ul className="transfer-result-list">
                    {createdWorkspace.skipped.map((row, index) => (
                      <li key={`${row.entity}-${row.name}-${index}`}>
                        {row.entity} {row.name}: {row.reason}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="result-actions">
                  <button type="button" onClick={() => onOpenImported(createdWorkspace.project)}>
                    Open new workspace
                  </button>
                </div>
              </div>
            )}
            {workspaceError !== null && (
              <div className="error-box" role="alert">
                <p className="error-title">{workspaceError.title}</p>
                <p className="error-detail">{workspaceError.detail}</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
