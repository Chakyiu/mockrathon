import { useEffect, useState } from "react";
import { ApiError, api, type Project } from "../api";
import { Dialog } from "../dialog";
import { DEFAULT_MAX_ASSET_BYTES, formatBytes, isPreviewable, type AssetRef, type ServerMock } from "../model";

export function FilesPage({ project, readOnly = false }: { project: Project; readOnly?: boolean }) {
  const [assets, setAssets] = useState<AssetRef[] | null>(null);
  const [mocks, setMocks] = useState<ServerMock[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<AssetRef | null>(null);

  async function load(): Promise<void> {
    const [nextAssets, nextMocks] = await Promise.all([api.assets(project.id), api.mocks(project.id)]);
    setAssets(nextAssets);
    setMocks(nextMocks);
  }

  useEffect(() => {
    let cancel = false;
    load()
      .catch((caught: unknown) => {
        if (!cancel) {
          setError(caught instanceof Error ? caught.message : "Could not load files.");
          setAssets([]);
        }
      });
    return () => {
      cancel = true;
    };
  }, [project.id]);

  async function upload(file: File): Promise<void> {
    if (file.size > DEFAULT_MAX_ASSET_BYTES) {
      setError("That file is larger than 25 MB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.uploadAsset(project.id, file);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(asset: AssetRef): Promise<void> {
    setError("");
    try {
      await api.deleteAsset(project.id, asset.id);
      setPending(null);
      await load();
    } catch (caught) {
      setPending(null);
      setError(caught instanceof ApiError ? caught.message : "Could not delete that file.");
    }
  }

  return (
    <section className="page">
      <header className="page-head">
        <h1>Files</h1>
        {!readOnly && (
        <label className="primary file-button">
          {busy ? "Uploading…" : "Upload file"}
          <input
            type="file"
            aria-label="Upload file"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) {
                void upload(file);
              }
            }}
          />
        </label>
        )}
      </header>
      {error !== "" && (
        <p className="issue" role="alert">
          {error}
        </p>
      )}
      {assets === null ? (
        <p>Loading {project.name}…</p>
      ) : assets.length === 0 ? (
        <p className="empty-title">No files. Upload one here, or set a response format to Binary on an endpoint.</p>
      ) : (
        <ul className="file-list">
          {assets.map((asset) => {
            const users = mocks.filter((mock) => mock.asset_id === asset.id);
            return (
              <li key={asset.id}>
                <div>
                  <p>{asset.filename}</p>
                  <p className="meta">
                    {asset.content_type} · {formatBytes(asset.byte_size)}
                    {users.length === 0
                      ? " · Not used"
                      : ` · Used by ${users.map((mock) => `${mock.method} ${mock.path_template}`).join(", ")}`}
                  </p>
                </div>
                {isPreviewable(asset.content_type) ? (
                  <img
                    alt={asset.filename}
                    src={`/api/projects/${project.id}/assets/${asset.id}?download=1`}
                  />
                ) : (
                  <p>No inline preview.</p>
                )}
                {!readOnly && (
                <button type="button" className="quiet" onClick={() => setPending(asset)}>
                  Delete
                </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pending && (
        <Dialog title="Delete file" onClose={() => setPending(null)}>
          <p>Delete {pending.filename}? Endpoints that use it will refuse this until you pick another file.</p>
          <div className="actions">
            <button type="button" className="quiet" autoFocus onClick={() => setPending(null)}>
              Cancel
            </button>
            <button type="button" className="text danger" onClick={() => void remove(pending)}>
              Delete
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
