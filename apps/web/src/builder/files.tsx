import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, type Project } from "../api";
import { Dialog } from "../dialog";
import { DEFAULT_MAX_ASSET_BYTES, formatBytes, type AssetRef, type ServerMock } from "../model";

type Notice = { kind: "success" | "error"; text: string };

export function FilesPage({ project, readOnly = false }: { project: Project; readOnly?: boolean }) {
  const [assets, setAssets] = useState<AssetRef[] | null>(null);
  const [mocks, setMocks] = useState<ServerMock[]>([]);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<AssetRef | null>(null);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const uploadInput = useRef<HTMLInputElement | null>(null);
  const replaceInput = useRef<HTMLInputElement | null>(null);
  const replaceTarget = useRef<AssetRef | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const [nextAssets, nextMocks] = await Promise.all([api.assets(project.id), api.mocks(project.id)]);
    setAssets(nextAssets);
    setMocks(nextMocks);
    setLoadError("");
  }, [project.id]);

  const failLoad = useCallback((caught: unknown) => {
    setLoadError(caught instanceof Error ? caught.message : "Could not load files.");
  }, []);

  useEffect(() => {
    let cancel = false;
    setAssets(null);
    setMocks([]);
    setLoadError("");
    load().catch((caught: unknown) => {
      if (!cancel) {
        failLoad(caught);
      }
    });
    return () => {
      cancel = true;
    };
  }, [load, failLoad]);

  function retry(): void {
    setAssets(null);
    setLoadError("");
    void load().catch(failLoad);
  }

  function validationError(file: File): string | null {
    if (file.size > DEFAULT_MAX_ASSET_BYTES) {
      return `${file.name} is ${formatBytes(file.size)}. The limit is 25 MB.`;
    }
    return null;
  }

  async function upload(file: File): Promise<void> {
    const invalid = validationError(file);
    if (invalid !== null) {
      setNotice({ kind: "error", text: invalid });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const created = await api.uploadAsset(project.id, file);
      setAssets((current) => (current === null ? [created] : [created, ...current]));
      setNotice({ kind: "success", text: `${created.filename} uploaded. It is ready to use in a binary response.` });
    } catch (caught) {
      setNotice({ kind: "error", text: caught instanceof ApiError ? caught.message : "Upload failed." });
    } finally {
      setBusy(false);
    }
  }

  async function replace(asset: AssetRef, file: File): Promise<void> {
    const invalid = validationError(file);
    if (invalid !== null) {
      setNotice({ kind: "error", text: invalid });
      return;
    }
    setReplacingId(asset.id);
    setNotice(null);
    try {
      const updated = await api.replaceAsset(project.id, asset.id, file);
      setAssets((current) => current?.map((item) => (item.id === asset.id ? updated : item)) ?? current);
      setNotice({ kind: "success", text: "Replacement ready. Endpoint references still point at this file entry." });
    } catch (caught) {
      setNotice({ kind: "error", text: caught instanceof ApiError ? caught.message : "Replacement failed." });
    } finally {
      setReplacingId(null);
    }
  }

  async function remove(asset: AssetRef): Promise<void> {
    setDeleting(true);
    setNotice(null);
    try {
      await api.deleteAsset(project.id, asset.id);
      setAssets((current) => current?.filter((item) => item.id !== asset.id) ?? current);
      setPendingDelete(null);
      setNotice({ kind: "success", text: `${asset.filename} deleted.` });
    } catch (caught) {
      setPendingDelete(null);
      setNotice({ kind: "error", text: caught instanceof ApiError ? caught.message : "Could not delete that file." });
    } finally {
      setDeleting(false);
    }
  }

  function takeUpload(file: File | undefined): void {
    if (file !== undefined && !readOnly) {
      void upload(file);
    }
  }

  function takeReplacement(file: File | undefined): void {
    const target = replaceTarget.current;
    replaceTarget.current = null;
    if (file !== undefined && target !== null && !readOnly) {
      void replace(target, file);
    }
  }

  function pickUpload(): void {
    uploadInput.current?.click();
  }

  function pickReplacement(asset: AssetRef): void {
    replaceTarget.current = asset;
    replaceInput.current?.click();
  }

  const normalized = query.trim().toLowerCase();
  const visibleAssets = (assets ?? []).filter(
    (asset) =>
      normalized === "" ||
      asset.filename.toLowerCase().includes(normalized) ||
      asset.content_type.toLowerCase().includes(normalized),
  );

  return (
    <section className="page files-page">
      <input
        ref={uploadInput}
        className="sr"
        type="file"
        aria-label="Upload file"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          takeUpload(file);
        }}
      />
      <input
        ref={replaceInput}
        className="sr"
        type="file"
        aria-label="Replace file"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          takeReplacement(file);
        }}
      />
      <header className="files-head">
        <div className="files-titleblock">
          <h1>Files</h1>
          <p>Binary response bodies stored for this workspace. Upload them here, or attach them while editing an endpoint.</p>
        </div>
        <div className="files-head-action">
          <button type="button" className="primary" disabled={readOnly || busy} onClick={pickUpload}>
            {busy ? "Uploading…" : "Upload file"}
          </button>
          <p>Maximum 25 MB</p>
        </div>
      </header>
      {readOnly && (
        <div className="readonly-banner" role="status">
          Read-only access. You can inspect file details, but uploads, replacements, and deletion are unavailable.
        </div>
      )}
      {notice !== null && (
        <div className={`notice${notice.kind === "error" ? " error" : ""}`} role={notice.kind === "error" ? "alert" : "status"}>
          <span>{notice.text}</span>
          <button type="button" className="quiet" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}
      {assets === null ? (
        loadError === "" ? (
          <LoadingFiles />
        ) : (
          <FilesLoadError onRetry={retry} />
        )
      ) : assets.length === 0 ? (
        <EmptyFiles
          dragging={dragging}
          readOnly={readOnly}
          onBrowse={pickUpload}
          onDragState={setDragging}
          onDrop={(file) => {
            setDragging(false);
            takeUpload(file);
          }}
        />
      ) : (
        <section className="files-panel" aria-label="Uploaded files">
          <div className="files-toolbar">
            <span>{assets.length === 1 ? "1 file" : `${assets.length} files`}</span>
            <div className="files-search">
              <label className="sr" htmlFor="file-search">
                Search files
              </label>
              <input
                id="file-search"
                type="search"
                value={query}
                placeholder="Search by name or type"
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          </div>
          {visibleAssets.length === 0 ? (
            <div className="empty-filter">
              <strong>No matching files</strong>
              <span>Try a different name or content type.</span>
            </div>
          ) : (
            <table className="file-table">
              <thead>
                <tr>
                  <th scope="col">File</th>
                  <th scope="col">Type</th>
                  <th scope="col">Size</th>
                  <th scope="col">Used by</th>
                  <th scope="col">
                    <span className="sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleAssets.map((asset) => (
                  <FileRow
                    key={asset.id}
                    asset={asset}
                    users={mocks.filter((mock) => mock.asset_id === asset.id)}
                    readOnly={readOnly}
                    replacing={replacingId === asset.id}
                    onReplace={() => pickReplacement(asset)}
                    onDelete={() => setPendingDelete(asset)}
                  />
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {pendingDelete !== null && (
        <Dialog title="Delete file" onClose={() => setPendingDelete(null)}>
          <DeleteBody asset={pendingDelete} used={mocks.some((mock) => mock.asset_id === pendingDelete.id)} />
          <div className="dialog-actions">
            <button type="button" className="quiet" autoFocus onClick={() => setPendingDelete(null)}>
              Cancel
            </button>
            <button type="button" className="danger" disabled={deleting} onClick={() => void remove(pendingDelete)}>
              Delete file
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function FileRow({
  asset,
  users,
  readOnly,
  replacing,
  onReplace,
  onDelete,
}: {
  asset: AssetRef;
  users: ServerMock[];
  readOnly: boolean;
  replacing: boolean;
  onReplace: () => void;
  onDelete: () => void;
}) {
  const usage = users.map((mock) => `${mock.method} ${mock.path_template}`).join(", ");
  return (
    <tr>
      <td>
        <div className="file-cell">
          <div className={tileClass(asset)} aria-hidden="true">
            {extensionFor(asset)}
          </div>
          <div className="file-name-wrap">
            <span className="file-name" title={asset.filename}>
              {asset.filename}
            </span>
            <div className="file-meta">
              <span>{usage === "" ? "Not used" : "In use"}</span>
              <span className="dot-sep" aria-hidden="true" />
              <span>{addedLabel(asset)}</span>
            </div>
          </div>
        </div>
      </td>
      <td className="type-cell">{asset.content_type}</td>
      <td className="size-cell">{formatBytes(asset.byte_size)}</td>
      <td className="usage-cell">
        <span className={`usage-pill${usage === "" ? " unused" : ""}`} title={usage === "" ? "Not used by an endpoint" : usage}>
          {usage === "" ? "Not used" : usage}
        </span>
      </td>
      <td>
        <div className="row-actions">
          <button type="button" className="quiet" disabled={readOnly || replacing} onClick={onReplace}>
            Replace
          </button>
          <button type="button" className="quiet danger" disabled={readOnly} onClick={onDelete}>
            Delete
          </button>
        </div>
      </td>
    </tr>
  );
}

function EmptyFiles({
  dragging,
  readOnly,
  onBrowse,
  onDrop,
  onDragState,
}: {
  dragging: boolean;
  readOnly: boolean;
  onBrowse: () => void;
  onDrop: (file: File) => void;
  onDragState: (dragging: boolean) => void;
}) {
  return (
    <section
      className={`empty-state${dragging ? " dragging" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        if (!readOnly) {
          onDragState(true);
        }
      }}
      onDragLeave={() => onDragState(false)}
      onDrop={(event) => {
        event.preventDefault();
        onDrop(event.dataTransfer.files?.[0] as File);
      }}
    >
      <div className="empty-inner">
        <div className="file-illustration" aria-hidden="true" />
        <h2>No files yet</h2>
        <p>Upload a file once, then use it as a binary response body on any endpoint.</p>
        <div className="empty-actions">
          <button type="button" className="primary" disabled={readOnly} onClick={onBrowse}>
            Upload file
          </button>
          <span>{readOnly ? "You have read-only access." : "or drop a file here"}</span>
        </div>
        <div className="binary-hint">
          <span className="hint-mark" aria-hidden="true">
            i
          </span>
          <span>Files chosen from an endpoint response in Binary format also appear here. Maximum file size: 25 MB.</span>
        </div>
      </div>
    </section>
  );
}

function LoadingFiles() {
  return (
    <div className="skeleton-list" aria-label="Loading files">
      <div className="skeleton-toolbar" />
      {[0, 1, 2].map((index) => (
        <div className="skeleton-row" key={index}>
          <div className="skeleton sk-icon" />
          <div>
            <div className="skeleton sk-line sk-title" />
            <div className="skeleton sk-line sk-meta" />
          </div>
          <div className="skeleton sk-action" />
        </div>
      ))}
    </div>
  );
}

function FilesLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <section className="state-panel">
      <div>
        <h2>Files could not load</h2>
        <p>The local mock server did not return the file list. Your uploaded files are still stored in the workspace.</p>
        <button type="button" className="primary" onClick={onRetry}>
          Retry
        </button>
      </div>
    </section>
  );
}

function DeleteBody({ asset, used }: { asset: AssetRef; used: boolean }) {
  return (
    <p>
      Delete <span className="filename">{asset.filename}</span>?{" "}
      {used
        ? "Endpoints using it will keep their configuration, but the binary response will need a replacement file."
        : "This file is not currently used by an endpoint."}
    </p>
  );
}

function extensionFor(asset: AssetRef): string {
  const parts = asset.filename.split(".");
  if (parts.length > 1) {
    return parts.at(-1)?.slice(0, 4) ?? "bin";
  }
  if (asset.content_type.includes("pdf")) {
    return "pdf";
  }
  if (asset.content_type.includes("sheet")) {
    return "xlsx";
  }
  if (asset.content_type.startsWith("image/")) {
    return asset.content_type.split("/")[1]?.slice(0, 4) ?? "img";
  }
  return "bin";
}

function tileClass(asset: AssetRef): string {
  if (asset.content_type.startsWith("image/")) {
    return "type-tile image";
  }
  if (asset.content_type.includes("sheet") || asset.content_type.includes("csv") || asset.content_type.includes("json")) {
    return "type-tile data";
  }
  if (asset.content_type === "application/octet-stream" || asset.content_type.includes("zip")) {
    return "type-tile binary";
  }
  return "type-tile";
}

function addedLabel(asset: AssetRef): string {
  if (!Number.isFinite(asset.created_at)) {
    return "Added locally";
  }
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(asset.created_at);
  return `Added ${date}`;
}
