import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { isPathTemplate } from "@mockrathon/shared";
import { ApiError, api, type Project } from "../api";
import { Dialog } from "../dialog";
import { WellEditor } from "../monaco";
import {
  METHODS,
  TABS,
  authConfig,
  blankCase,
  blankDraft,
  caseBody,
  caseLabel,
  contentTypeFor,
  draftIssue,
  duplicatePath,
  fillPath,
  formatBytes,
  formatJson,
  groupDrafts,
  isPreviewable,
  jsonIssue,
  kindLabel,
  newKey,
  pathParams,
  tryUrl,
  xmlIssue,
  DEFAULT_MAX_ASSET_BYTES,
  type AssetRef,
  type AuthState,
  type CaseDraft,
  type Draft,
  type Folder,
  type Format,
  type Header,
  type Predicate,
  type Profile,
  type Tab,
} from "../model";
import { AuthFields } from "./auth-fields";

type Sample = {
  params: Record<string, string>;
  query: string;
  headerRows: Header[];
  body: string;
};

type TryResult =
  | { ok: true; status: number; ms: number; label: string; body: string }
  | { ok: false; message: string };

function prettyBody(text: string, contentType: string | null): string {
  if (!(contentType ?? "").includes("json") || text === "") {
    return text;
  }
  try {
    return JSON.stringify(JSON.parse(text) as unknown, null, 2);
  } catch {
    return text;
  }
}

export function EndpointsPage({
  project,
  origin,
  endpointId,
  tab,
  caseKey,
  seedMethod,
  seedPath,
  readOnly = false,
  go,
  registerLeave,
}: {
  project: Project;
  origin: string;
  endpointId: string | undefined;
  tab: Tab;
  caseKey: string | undefined;
  seedMethod?: string;
  seedPath?: string;
  readOnly?: boolean;
  go: (href: string, replace?: boolean) => void;
  registerLeave: (ask: (then: () => void) => void) => () => void;
}) {
  const [groups, setGroups] = useState<Draft[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [assets, setAssets] = useState<AssetRef[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loadTick, setLoadTick] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [savedJson, setSavedJson] = useState("");
  const [missing, setMissing] = useState(false);
  const [issue, setIssue] = useState("");
  const [banner, setBanner] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newMethod, setNewMethod] = useState("GET");
  const [newPath, setNewPath] = useState("");
  const [pathError, setPathError] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; body: string; confirm: string; run: () => void } | null>(
    null,
  );
  const [folderDialog, setFolderDialog] = useState<{ id: string | null; name: string } | null>(null);
  const [sample, setSample] = useState<Sample>({ params: {}, query: "", headerRows: [], body: "" });
  const [tryResult, setTryResult] = useState<TryResult | null>(null);
  const [sending, setSending] = useState(false);
  const [minted, setMinted] = useState("");
  const holdNew = useRef(false);
  const pendingRef = useRef<(() => void) | null>(null);
  const draftRef = useRef(draft);
  const savedRef = useRef(savedJson);
  const searchRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<() => Promise<boolean>>(async () => false);
  const sendRef = useRef<() => Promise<void>>(async () => undefined);
  draftRef.current = draft;
  savedRef.current = savedJson;
  const dirty = draft !== null && JSON.stringify(draft) !== savedJson;

  useEffect(() => {
    let cancel = false;
    setGroups(null);
    setLoadError("");
    Promise.all([api.mocks(project.id), api.folders(project.id), api.profiles(project.id), api.assets(project.id)])
      .then(([mocks, nextFolders, nextProfiles, nextAssets]) => {
        if (cancel) {
          return;
        }
        setGroups(groupDrafts(mocks, nextProfiles, nextAssets));
        setFolders(nextFolders);
        setProfiles(nextProfiles);
        setAssets(nextAssets);
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setLoadError(error instanceof Error ? error.message : "Could not load.");
        }
      });
    return () => {
      cancel = true;
    };
  }, [project.id, loadTick]);

  useEffect(() => {
    if (groups === null) {
      return;
    }
    if (endpointId === "new") {
      if (holdNew.current) {
        return;
      }
      const method = METHODS.includes(seedMethod as (typeof METHODS)[number]) ? seedMethod! : "GET";
      const path = seedPath !== undefined && isPathTemplate(seedPath) ? seedPath : "/";
      if (seedMethod !== undefined || seedPath !== undefined) {
        const next = blankDraft(method, path);
        holdNew.current = true;
        setDraft(next);
        setSavedJson("");
        setMissing(false);
        return;
      }
      go(`/w/${project.id}/endpoints`, true);
      return;
    }
    holdNew.current = false;
    if (endpointId === undefined) {
      const first = groups[0]?.cases.at(-1)?.id;
      if (first) {
        go(endpointHref(project.id, first), true);
      } else {
        setDraft(null);
        setSavedJson("");
      }
      return;
    }
    const found = groups.find((group) => group.cases.some((item) => item.id === endpointId));
    if (found === undefined) {
      setDraft(null);
      setMissing(true);
      return;
    }
    setMissing(false);
    const current = draftRef.current;
    if (
      current &&
      JSON.stringify(current) !== savedRef.current &&
      (current.cases.some((item) => item.id === endpointId) || current.removedIds.includes(endpointId))
    ) {
      return;
    }
    const copy = structuredClone(found);
    setDraft(copy);
    setSavedJson(JSON.stringify(copy));
  }, [groups, endpointId, seedMethod, seedPath, go, project.id]);

  useEffect(() => {
    setSample({ params: {}, query: "", headerRows: [], body: "" });
    setTryResult(null);
  }, [endpointId]);

  useEffect(() => {
    const ask = (then: () => void) => {
      if (JSON.stringify(draftRef.current) === savedRef.current || draftRef.current === null) {
        then();
        return;
      }
      pendingRef.current = then;
      setLeaveOpen(true);
    };
    return registerLeave(ask);
  }, [registerLeave]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveRef.current();
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && (tab === "test" || tab === "script")) {
        event.preventDefault();
        void sendRef.current();
      }
      if (event.key === "/" && !typing(event.target)) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab]);

  function href(id: string, nextTab: Tab = tab, nextCase?: string): string {
    const params = new URLSearchParams();
    if (nextTab !== "respond") {
      params.set("tab", nextTab);
    }
    if (nextCase) {
      params.set("case", nextCase);
    }
    const query = params.toString();
    return `/w/${project.id}/endpoints/${id}${query ? `?${query}` : ""}`;
  }

  function askLeave(then: () => void): void {
    if (!dirty) {
      then();
      return;
    }
    pendingRef.current = then;
    setLeaveOpen(true);
  }

  function discard(): void {
    holdNew.current = false;
    if (endpointId === "new") {
      setDraft(null);
      setSavedJson("");
      go(`/w/${project.id}/endpoints`, true);
      return;
    }
    const found = groups?.find((group) => group.cases.some((item) => item.id === endpointId));
    if (found) {
      const copy = structuredClone(found);
      setDraft(copy);
      setSavedJson(JSON.stringify(copy));
    }
  }

  function leaveDiscard(): void {
    const then = pendingRef.current;
    pendingRef.current = null;
    setLeaveOpen(false);
    discard();
    then?.();
  }

  async function leaveSave(): Promise<void> {
    const then = pendingRef.current;
    pendingRef.current = null;
    setLeaveOpen(false);
    if (await save()) {
      then?.();
    }
  }

  async function save(): Promise<boolean> {
    if (readOnly || draft === null || groups === null || saving) {
      return false;
    }
    const problem = draftIssue(draft);
    if (problem) {
      setBanner("");
      setIssue(problem.message);
      go(href(endpointId ?? "new", problem.tab), true);
      requestAnimationFrame(() => document.getElementById("editor-status")?.focus());
      return false;
    }
    const draftIds = new Set(
      [...draft.cases.map((current) => current.id), ...draft.removedIds].filter((id): id is string => id !== null),
    );
    const clash = groups.some(
      (group) =>
        group.method === draft.method &&
        group.path === draft.path &&
        !group.cases.some((item) => item.id !== null && draftIds.has(item.id)),
    );
    if (clash) {
      setIssue(`${draft.method} ${draft.path} already exists.`);
      return false;
    }
    setSaving(true);
    setIssue("");
    setBanner("");
    const nextCases: CaseDraft[] = [];
    try {
      for (let index = 0; index < draft.cases.length; index += 1) {
        const item = draft.cases[index];
        const body = caseBody(draft, item, index);
        const saved = item.id
          ? await api.updateMock(project.id, item.id, body)
          : await api.createMock(project.id, body);
        const withAuth = await persistAuth(saved.id, item.auth);
        nextCases.push({ ...item, id: saved.id, key: item.key, auth: withAuth, name: String(body.name) });
      }
      for (const id of draft.removedIds) {
        await api.deleteMock(project.id, id);
      }
      const savedDraft: Draft = { ...draft, cases: nextCases, removedIds: [] };
      const copy = structuredClone(savedDraft);
      const others = groups.filter(
        (group) =>
          !group.cases.some((item) => nextCases.some((current) => current.id === item.id)) &&
          !(group.method === draft.method && group.path === draft.path),
      );
      setGroups([...others, copy]);
      setDraft(copy);
      setSavedJson(JSON.stringify(copy));
      holdNew.current = false;
      const anchor = copy.cases.at(-1)?.id;
      if (anchor) {
        go(href(anchor, tab, caseKey), true);
      }
      return true;
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "The database is locked.";
      setBanner(message);
      if (nextCases.length > 0) {
        const pending = draft.cases.slice(nextCases.length);
        setDraft({ ...draft, cases: [...nextCases, ...pending] });
      }
      return false;
    } finally {
      setSaving(false);
    }
  }
  saveRef.current = save;

  async function persistAuth(mockId: string, auth: AuthState): Promise<AuthState> {
    if (auth.mode === "inherit") {
      await api.updateMock(project.id, mockId, { auth_mode: "inherit", auth_profile_id: null });
      return auth;
    }
    const config = authConfig(auth);
    if (!config.ok) {
      throw new ApiError(config.message, 400);
    }
    const name = draft ? `${draft.method} ${draft.path}` : "Endpoint";
    const profileId = auth.profileId
      ? auth.profileId
      : (
          await api.createProfile(project.id, {
            name,
            kind: auth.mode,
            mock_id: mockId,
            config: config.config,
          })
        ).id;
    if (auth.profileId) {
      await api.updateProfile(project.id, profileId, { name, kind: auth.mode, config: config.config });
    }
    await api.updateMock(project.id, mockId, { auth_mode: "profile", auth_profile_id: profileId });
    return { ...auth, profileId };
  }

  async function send(): Promise<void> {
    if (draft === null) {
      return;
    }
    if (JSON.stringify(draft) !== savedRef.current) {
      setTryResult({ ok: false, message: "Save before sending. Callers do not see this draft yet." });
      return;
    }
    const url = tryUrl(origin, project.slug, draft.path, sample.params, sample.query);
    const headers = new Headers();
    for (const row of sample.headerRows) {
      if (row.name.trim() !== "") {
        headers.set(row.name.trim(), row.value);
      }
    }
    setSending(true);
    const started = performance.now();
    try {
      const response = await fetch(url, {
        method: draft.method,
        headers,
        body: draft.method === "GET" || draft.method === "HEAD" ? undefined : sample.body,
      });
      const text = await response.text();
      const matched = response.headers.get("x-mockrathon-mock-id");
      const matchedCase = draft.cases.find((item) => item.id === matched);
      setTryResult({
        ok: true,
        status: response.status,
        ms: Math.round(performance.now() - started),
        label: matchedCase ? caseLabel(draft, matchedCase) : "Unmatched",
        body: prettyBody(text, response.headers.get("content-type")),
      });
    } catch {
      setTryResult({
        ok: false,
        message: dirty
          ? `The mock server did not answer at ${origin}. Your draft is still unsaved.`
          : "The mock server did not answer.",
      });
    } finally {
      setSending(false);
    }
  }

  async function runSample(): Promise<void> {
    if (draft === null) {
      return;
    }
    if (JSON.stringify(draft) !== savedRef.current) {
      setTryResult({ ok: false, message: "Save before sending. Callers do not see this draft yet." });
      return;
    }
    setSending(true);
    try {
      const result = await api.testRequest(project.id, {
        method: draft.method,
        path: fillPath(draft.path, sample.params),
        query: sample.query,
        headers: sample.headerRows.filter((row) => row.name.trim() !== ""),
        body: draft.method === "GET" || draft.method === "HEAD" ? "" : sample.body,
      });
      const matchedCase = draft.cases.find((item) => item.id === result.mock_id);
      setTryResult({
        ok: true,
        status: result.status,
        ms: result.ms,
        label: matchedCase ? caseLabel(draft, matchedCase) : "Unmatched",
        body: prettyBody(result.body_text, result.content_type),
      });
    } catch {
      setTryResult({ ok: false, message: "The mock server did not answer." });
    } finally {
      setSending(false);
    }
  }
  sendRef.current = tab === "script" ? runSample : send;

  function update(patch: Partial<Draft>): void {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function updateCase(key: string, patch: Partial<CaseDraft>): void {
    setDraft((current) =>
      current
        ? {
            ...current,
            cases: current.cases.map((item) => (item.key === key ? { ...item, ...patch } : item)),
          }
        : current,
    );
  }

  function selectedCase(): CaseDraft | undefined {
    if (draft === null) {
      return undefined;
    }
    return draft.cases.find((item) => item.key === caseKey) ?? draft.cases.at(-1);
  }

  const selected = selectedCase();
  const caseIndex = draft?.cases.findIndex((item) => item.key === selected?.key) ?? -1;
  const lastCase = (draft?.cases.length ?? 1) - 1;
  const showCopper = dirty || saving || banner !== "";
  const routeId = endpointId ?? "new";
  const defaultProfile = profiles.find((profile) => profile.mock_id === null);

  if (loadError !== "") {
    return (
      <div className="page">
        <p role="alert">Could not load {project.name}. {loadError}</p>
        <button type="button" className="primary" onClick={() => setLoadTick((tick) => tick + 1)}>
          Retry
        </button>
      </div>
    );
  }
  if (groups === null) {
    return (
      <div className="work">
        <aside className="list" aria-label="Endpoints" />
        <section className="editor">
          <p className="loading">Loading {project.name}…</p>
        </section>
      </div>
    );
  }

  const rows = rowsFor(groups, draft, endpointId);
  const filtered = rows.filter((row) => {
    const hay = `${row.method} ${row.path}`.toLowerCase();
    return hay.includes(search.trim().toLowerCase());
  });

  return (
    <div className="work">
      <aside className={listOpen ? "list open" : "list"} aria-label="Endpoints">
        <div className="list-head">
          <label className="grow search-wrap">
            <span className="sr">Search endpoints</span>
            <input
              ref={searchRef}
              aria-label="Search endpoints"
              value={search}
              placeholder="Search method or path"
              onChange={(event) => setSearch(event.target.value)}
            />
            <kbd aria-hidden="true">/</kbd>
          </label>
          {!readOnly && !showEmpty(groups, endpointId) && (
            <button type="button" className="quiet list-new" aria-label="New endpoint" onClick={openCreate}>
              New
            </button>
          )}
          <button type="button" className="quiet list-close" onClick={() => setListOpen(false)}>
            Close
          </button>
        </div>
        <div className="list-body">
          {search.trim() !== "" && filtered.length === 0 ? (
            <p className="help">No endpoint matches that search.</p>
          ) : (
            <>
              {folders.map((folder, index) => (
                <section key={folder.id}>
                  <header className="folder">
                    <span>{folder.name}</span>
                    {!readOnly && (
                      <details className="more" onKeyDown={closeDetails}>
                        <summary>
                          Actions<span className="sr"> for {folder.name}</span>
                        </summary>
                        <div className="menu">
                          <button type="button" onClick={(event) => { shutDetails(event); void moveFolder(index, -1); }}>
                            Move up
                          </button>
                          <button type="button" onClick={(event) => { shutDetails(event); void moveFolder(index, 1); }}>
                            Move down
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              shutDetails(event);
                              setFolderDialog({ id: folder.id, name: folder.name });
                            }}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            className="text danger"
                            onClick={(event) => {
                              shutDetails(event);
                              setConfirm({
                                title: `Delete ${folder.name}?`,
                                body: "Endpoints in it become ungrouped.",
                                confirm: "Delete",
                                run: () => void removeFolder(folder.id),
                              });
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </details>
                    )}
                  </header>
                  {filtered
                    .filter((row) => row.folderId === folder.id)
                    .map((row) => renderRow(row))}
                </section>
              ))}
              {filtered.some((row) => row.folderId === null || !folders.some((folder) => folder.id === row.folderId)) && (
                <section>
                  <header className="folder">Ungrouped</header>
                  {filtered
                    .filter((row) => row.folderId === null || !folders.some((folder) => folder.id === row.folderId))
                    .map((row) => renderRow(row))}
                </section>
              )}
            </>
          )}
        </div>
        {!readOnly && (
          <button type="button" className="new-folder" onClick={() => setFolderDialog({ id: null, name: "" })}>
            New folder
          </button>
        )}
      </aside>
      <section className="editor">
        <button type="button" className="list-toggle" onClick={() => setListOpen((open) => !open)}>
          Endpoints
        </button>
        {missing && <p>That endpoint is not in {project.name}.</p>}
        {showEmpty(groups, endpointId) && (
          <div className="empty">
            <p className="empty-title">No endpoints yet.</p>
            {!readOnly && (
              <button type="button" className="primary" onClick={openCreate}>
                New endpoint
              </button>
            )}
          </div>
        )}
        {draft && selected && (
          <>
            <h1 className="sr">
              {draft.method} {draft.path}
            </h1>
            {banner !== "" && (
              <div className="banner" role="alert">
                <p>Could not save. {banner} Your changes are still on this page.</p>
              </div>
            )}
            <div className="identity">
              <label htmlFor="endpoint-method">
                Method
                <select
                  id="endpoint-method"
                  value={draft.method}
                  disabled={readOnly}
                  onChange={(event) => update({ method: event.target.value })}
                >
                  {METHODS.map((method) => (
                    <option key={method}>{method}</option>
                  ))}
                </select>
              </label>
              <label htmlFor="endpoint-path">
                Path
                <input
                  id="endpoint-path"
                  className="mono"
                  value={draft.path}
                  disabled={readOnly}
                  onChange={(event) => update({ path: event.target.value.trim() })}
                />
              </label>
              <label htmlFor="endpoint-folder">
                Folder
                <select
                  id="endpoint-folder"
                  value={draft.folderId ?? ""}
                  disabled={readOnly}
                  onChange={(event) => update({ folderId: event.target.value === "" ? null : event.target.value })}
                >
                  <option value="">Ungrouped</option>
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="field">
                <span>Enabled</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.enabled}
                  aria-label="Enabled"
                  className={draft.enabled ? "switch on" : "switch"}
                  disabled={readOnly}
                  onClick={() => update({ enabled: !draft.enabled })}
                >
                  {draft.enabled ? "On" : "Off"}
                </button>
              </div>
              {!readOnly && (
                <details className="more" onKeyDown={closeDetails}>
                  <summary className="quiet">More</summary>
                  <div className="menu">
                    <button type="button" onClick={(event) => { shutDetails(event); duplicate(); }}>
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={(event) => { shutDetails(event); moveCase(-1); }}
                      disabled={caseIndex < 0 || caseIndex === lastCase || caseIndex === 0}
                    >
                      Move case up
                    </button>
                    <button
                      type="button"
                      onClick={(event) => { shutDetails(event); moveCase(1); }}
                      disabled={caseIndex < 0 || caseIndex >= lastCase - 1}
                    >
                      Move case down
                    </button>
                    <button
                      type="button"
                      className="text danger"
                      onClick={(event) => { shutDetails(event); askRemoveCase(selected); }}
                      disabled={draft.cases.length <= 1 || draft.cases.at(-1)?.key === selected.key}
                    >
                      Delete case
                    </button>
                    <button type="button" className="text danger" onClick={(event) => { shutDetails(event); askDelete(); }}>
                      Delete endpoint
                    </button>
                  </div>
                </details>
              )}
              {!readOnly && (
                <div className="save-slot">
                  <p className={dirty ? "unsaved" : "unsaved is-hidden"}>Unsaved changes</p>
                  <button
                    type="button"
                    className={showCopper ? "save primary" : "save"}
                    disabled={saving || (!dirty && banner === "")}
                    onClick={() => void save()}
                  >
                    {saving ? "Saving…" : banner !== "" ? "Retry" : dirty ? "Save" : "Saved"}
                  </button>
                </div>
              )}
            </div>
            {issue !== "" && (
              <p id="editor-status" tabIndex={-1} className="issue" role="alert">
                {issue}
              </p>
            )}
            <div className="cases" role="tablist" aria-label="Cases">
              {draft.cases.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={item.key === selected.key}
                  onClick={() => go(href(routeId, tab, item.key), true)}
                >
                  {caseLabel(draft, item)}
                  {!item.enabled && <span className="off">Off</span>}
                </button>
              ))}
              {!readOnly && (
                <button type="button" className="quiet" onClick={addCase}>
                  Add case
                </button>
              )}
            </div>
            <div
              className="tabs"
              role="tablist"
              aria-label="Endpoint"
              onKeyDown={(event) => {
                const index = TABS.indexOf(tab);
                if (event.key === "ArrowRight") {
                  go(href(routeId, TABS[(index + 1) % TABS.length], selected.key), true);
                }
                if (event.key === "ArrowLeft") {
                  go(href(routeId, TABS[(index - 1 + TABS.length) % TABS.length], selected.key), true);
                }
              }}
            >
              {TABS.map((item) => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={tab === item}
                  onClick={() => go(href(routeId, item, selected.key), true)}
                >
                  {item[0].toUpperCase() + item.slice(1)}
                </button>
              ))}
            </div>
            <div className="pane" role="tabpanel">
              {tab === "overview" && (
                <OverviewPane
                  draft={draft}
                  item={selected}
                  readOnly={readOnly}
                  onChange={(patch) => updateCase(selected.key, patch)}
                  onMove={moveCase}
                  onAskDelete={askRemoveCase}
                />
              )}
              {tab === "match" && (
                <MatchPane
                  draft={draft}
                  item={selected}
                  readOnly={readOnly}
                  onChange={(patch) => updateCase(selected.key, patch)}
                />
              )}
              {tab === "respond" && (
                <RespondPane
                  projectId={project.id}
                  item={selected}
                  readOnly={readOnly}
                  onChange={(patch) => updateCase(selected.key, patch)}
                  onFormat={(format) => changeFormat(selected, format)}
                  onUploaded={(asset) => {
                    setAssets((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
                    updateCase(selected.key, { asset, format: "binary" });
                  }}
                  onFocusScript={() => go(href(routeId, "script", selected.key), true)}
                />
              )}
              {tab === "script" && (
                <ScriptPane
                  draft={draft}
                  item={selected}
                  sample={sample}
                  readOnly={readOnly}
                  dirty={dirty}
                  onScript={(script) => updateCase(selected.key, { script })}
                  onSample={setSample}
                  onRun={() => void runSample()}
                  running={sending}
                  result={tryResult}
                />
              )}
              {tab === "auth" && (
                <div className="stack">
                  <fieldset className="plain" disabled={readOnly}>
                  {selected.auth.mode === "inherit" && (
                    <p className="help">
                      {defaultProfile
                        ? `${kindLabel(defaultProfile.kind)}, profile ${defaultProfile.name}.`
                        : "No default profile. Callers are not checked."}{" "}
                      <a
                        href={`/w/${project.id}/auth`}
                        onClick={(event) => {
                          event.preventDefault();
                          askLeave(() => go(`/w/${project.id}/auth`));
                        }}
                      >
                        Edit profile
                      </a>
                    </p>
                  )}
                  <AuthFields
                    auth={selected.auth}
                    allowInherit
                    idPrefix="case-auth"
                    onChange={(auth) => updateCase(selected.key, { auth })}
                  />
                  {selected.auth.mode === "jwt" && selected.auth.profileId && (
                    <button type="button" className="quiet" disabled={readOnly} onClick={() => void mint(selected.auth.profileId)}>
                      Mint sample token
                    </button>
                  )}
                  {minted !== "" && <pre className="mono well-inline">{minted}</pre>}
                  </fieldset>
                </div>
              )}
              {tab === "test" && (
                <TestPane
                  draft={draft}
                  sample={sample}
                  dirty={dirty}
                  onSample={setSample}
                  onSend={() => void send()}
                  sending={sending}
                  result={tryResult}
                />
              )}
            </div>
          </>
        )}
      </section>
      {creating && (
        <Dialog title="New endpoint" onClose={() => setCreating(false)}>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              createEndpoint();
            }}
          >
            <label htmlFor="new-method">
              Method
              <select id="new-method" value={newMethod} onChange={(event) => setNewMethod(event.target.value)}>
                {METHODS.map((method) => (
                  <option key={method}>{method}</option>
                ))}
              </select>
            </label>
            <label htmlFor="new-path">
              Path
              <input
                id="new-path"
                className="mono"
                autoFocus
                value={newPath}
                onChange={(event) => {
                  setNewPath(event.target.value);
                  setPathError("");
                }}
              />
            </label>
            <p className="help">You can add cases after this.</p>
            {pathError !== "" && <p className="issue">{pathError}</p>}
            <div className="actions">
              <button type="button" className="quiet" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button type="submit" className="primary">
                Create
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {leaveOpen && draft && (
        <Dialog title="Unsaved changes" onClose={() => setLeaveOpen(false)}>
          <p>Save changes to {draft.method} {draft.path}?</p>
          <div className="actions">
            <button type="button" className="quiet" onClick={() => void leaveSave()}>
              Save
            </button>
            <button type="button" className="quiet" onClick={leaveDiscard}>
              Discard
            </button>
            <button type="button" className="primary" autoFocus onClick={() => setLeaveOpen(false)}>
              Stay
            </button>
          </div>
        </Dialog>
      )}
      {confirm && (
        <Dialog title={confirm.title} onClose={() => setConfirm(null)}>
          <p>{confirm.body}</p>
          <div className="actions">
            <button type="button" className="quiet" autoFocus onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="text danger"
              onClick={() => {
                const run = confirm.run;
                setConfirm(null);
                run();
              }}
            >
              {confirm.confirm}
            </button>
          </div>
        </Dialog>
      )}
      {folderDialog && (
        <Dialog title={folderDialog.id ? "Rename folder" : "New folder"} onClose={() => setFolderDialog(null)}>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void saveFolder();
            }}
          >
            <label htmlFor="folder-name">
              Name
              <input
                id="folder-name"
                autoFocus
                value={folderDialog.name}
                onChange={(event) => setFolderDialog({ ...folderDialog, name: event.target.value })}
              />
            </label>
            <div className="actions">
              <button type="button" className="quiet" onClick={() => setFolderDialog(null)}>
                Cancel
              </button>
              <button type="submit" className="primary">
                {folderDialog.id ? "Rename" : "Create folder"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );

  function renderRow(row: Draft) {
    const open = row === draft || (endpointId !== "new" && row.cases.some((item) => item.id === endpointId));
    return (
      <button
        key={row.cases.map((item) => item.key).join("-")}
        type="button"
        className={open ? "row selected" : "row"}
        onClick={() => {
          const id = row.cases.at(-1)?.id;
          if (id === null || id === undefined) {
            return;
          }
          askLeave(() => {
            setListOpen(false);
            go(endpointHref(project.id, id));
          });
        }}
      >
        <span className={`method-badge method-${row.method.toLowerCase()}`}>{row.method === "DELETE" ? "DEL" : row.method}</span>
        <span className="mono grow">{row.path}</span>
        {!row.enabled && <span className="off">Off</span>}
      </button>
    );
  }

  function openCreate(): void {
    askLeave(() => {
      setNewMethod("GET");
      setNewPath("");
      setPathError("");
      setCreating(true);
    });
  }

  function createEndpoint(): void {
    const path = newPath.trim();
    if (!isPathTemplate(path)) {
      setPathError(path.startsWith("/") ? "That path is not a valid template." : "Add a path that starts with /.");
      return;
    }
    if (groups?.some((group) => group.method === newMethod && group.path === path)) {
      setPathError(`${newMethod} ${path} already exists.`);
      return;
    }
    const next = blankDraft(newMethod, path);
    holdNew.current = true;
    setDraft(next);
    setSavedJson("");
    setCreating(false);
    setMissing(false);
    go(href("new", "respond", next.cases[0]?.key));
  }

  function addCase(): void {
    if (draft === null) {
      return;
    }
    const item = blankCase(`Case ${draft.cases.length}`);
    const cases = draft.cases.slice();
    cases.splice(cases.length - 1, 0, item);
    update({ cases });
    go(href(routeId, tab, item.key), true);
  }

  function moveCase(dir: -1 | 1): void {
    if (draft === null || selected === undefined) {
      return;
    }
    const index = draft.cases.findIndex((item) => item.key === selected.key);
    const last = draft.cases.length - 1;
    const target = index + dir;
    if (index < 0 || index === last || target < 0 || target >= last) {
      return;
    }
    const cases = draft.cases.slice();
    const [item] = cases.splice(index, 1);
    cases.splice(target, 0, item);
    update({ cases });
  }

  function askRemoveCase(item: CaseDraft): void {
    if (draft === null || draft.cases.length <= 1 || draft.cases.at(-1)?.key === item.key) {
      return;
    }
    setConfirm({
      title: `Delete ${caseLabel(draft, item)}?`,
      body: "The case leaves this draft now and is removed for callers when you save. This cannot be undone after save.",
      confirm: "Delete case",
      run: () => removeCase(item.key),
    });
  }

  function removeCase(key: string): void {
    if (draft === null || draft.cases.length <= 1 || draft.cases.at(-1)?.key === key) {
      return;
    }
    const index = draft.cases.findIndex((item) => item.key === key);
    if (index < 0) {
      return;
    }
    const target = draft.cases[index];
    const cases = draft.cases.filter((item) => item.key !== key);
    const removedIds = target.id !== null ? [...draft.removedIds, target.id] : draft.removedIds;
    const nextSelected = cases[Math.min(index, cases.length - 1)];
    const nextRouteId = nextSelected.id ?? cases.find((item) => item.id !== null)?.id ?? routeId;
    update({ cases, removedIds });
    go(href(nextRouteId, tab, nextSelected.key), true);
  }

  function changeFormat(item: CaseDraft, format: Format): void {
    const clears =
      (item.format === "json" || item.format === "xml" || item.format === "text") &&
      (format === "json" || format === "xml" || format === "text" || format === "none") &&
      format !== item.format &&
      item.bodyText.trim() !== "";
    const apply = () => {
      updateCase(item.key, {
        format,
        bodyText: clears ? "" : item.bodyText,
        responseHeaders: contentTypeFor(format, item.responseHeaders, true),
      });
      if (format === "script") {
        go(href(routeId, "script", item.key), true);
      }
    };
    if (!clears) {
      apply();
      return;
    }
    const name = format === "none" ? "None" : format.toUpperCase();
    setConfirm({
      title: format === "none" ? "Clear the body?" : `Switch to ${name}?`,
      body: format === "none" ? "Choosing None clears this body." : `Switching to ${name} clears this body.`,
      confirm: "Switch",
      run: apply,
    });
  }

  function duplicate(): void {
    if (draft === null || groups === null) {
      return;
    }
    const taken = new Set(groups.filter((group) => group.method === draft.method).map((group) => group.path));
    taken.add(draft.path);
    const next = duplicatePath(draft.path, taken);
    const copy: Draft = {
      ...structuredClone(draft),
      path: next,
      removedIds: [],
      cases: draft.cases.map((item) => ({
        ...structuredClone(item),
        key: newKey(),
        id: null,
        auth: { ...item.auth, profileId: null },
      })),
    };
    holdNew.current = true;
    setDraft(copy);
    setSavedJson("");
    go(href("new", tab, copy.cases.at(-1)?.key));
  }

  function askDelete(): void {
    if (draft === null) {
      return;
    }
    setConfirm({
      title: `Delete ${draft.method} ${draft.path}?`,
      body: "The log keeps past calls. This cannot be undone.",
      confirm: "Delete",
      run: () => void removeEndpoint(),
    });
  }

  async function removeEndpoint(): Promise<void> {
    if (draft === null) {
      return;
    }
    const ids = [...draft.cases.map((item) => item.id), ...draft.removedIds].filter(
      (id): id is string => id !== null,
    );
    for (const id of ids) {
      await api.deleteMock(project.id, id);
    }
    setGroups((current) =>
      current?.filter((group) => !group.cases.some((item) => ids.includes(item.id ?? ""))) ?? current,
    );
    holdNew.current = false;
    setDraft(null);
    setSavedJson("");
    go(`/w/${project.id}/endpoints`, true);
  }

  async function moveFolder(index: number, dir: number): Promise<void> {
    const target = index + dir;
    if (target < 0 || target >= folders.length) {
      return;
    }
    const next = folders.slice();
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setFolders(next);
    await Promise.all(next.map((folder, position) => api.updateFolder(project.id, folder.id, { position })));
  }

  async function saveFolder(): Promise<void> {
    if (folderDialog === null || folderDialog.name.trim() === "") {
      return;
    }
    if (folderDialog.id === null) {
      const created = await api.createFolder(project.id, folderDialog.name.trim());
      setFolders((current) => [...current, created]);
    } else {
      const updated = await api.updateFolder(project.id, folderDialog.id, { name: folderDialog.name.trim() });
      setFolders((current) => current.map((folder) => (folder.id === updated.id ? updated : folder)));
    }
    setFolderDialog(null);
  }

  async function removeFolder(id: string): Promise<void> {
    await api.deleteFolder(project.id, id);
    setFolders((current) => current.filter((folder) => folder.id !== id));
    setGroups((current) => current?.map((group) => (group.folderId === id ? { ...group, folderId: null } : group)) ?? current);
    setDraft((current) => (current && current.folderId === id ? { ...current, folderId: null } : current));
  }

  async function mint(profileId: string | null): Promise<void> {
    if (profileId === null) {
      return;
    }
    const result = await api.mint(project.id, profileId);
    setMinted(result.token);
  }
}

function rowsFor(groups: Draft[], draft: Draft | null, endpointId: string | undefined): Draft[] {
  const replaced = groups.map((group) => {
    if (
      draft &&
      endpointId !== "new" &&
      group.cases.some((item) => draft.cases.some((current) => current.id !== null && current.id === item.id))
    ) {
      return draft;
    }
    return group;
  });
  if (endpointId === "new" && draft) {
    return [draft, ...replaced];
  }
  return replaced;
}

function showEmpty(groups: Draft[], endpointId: string | undefined): boolean {
  return groups.length === 0 && endpointId !== "new";
}

function endpointHref(projectId: string, id: string): string {
  return `/w/${projectId}/endpoints/${id}`;
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable ||
    target.closest(".monaco-editor") !== null
  );
}

function OverviewPane({
  draft,
  item,
  readOnly = false,
  onChange,
  onMove,
  onAskDelete,
}: {
  draft: Draft;
  item: CaseDraft;
  readOnly?: boolean;
  onChange: (patch: Partial<CaseDraft>) => void;
  onMove: (dir: -1 | 1) => void;
  onAskDelete: (item: CaseDraft) => void;
}) {
  const otherwise = draft.cases.at(-1)?.key === item.key;
  const namedCases = draft.cases.slice(0, -1);
  const namedIndex = namedCases.findIndex((candidate) => candidate.key === item.key);
  const position = namedIndex + 1;
  const first = namedIndex <= 0;
  const lastNamed = namedIndex === namedCases.length - 1;
  const endpointOffNote = draft.enabled ? "" : " The endpoint itself is off, so no case currently runs.";

  return (
    <div className="overview">
      <div className="overview-grid">
        <section className="overview-section" aria-labelledby="case-details-title">
          <h2 id="case-details-title">Case details</h2>
          <p className="help">
            {otherwise
              ? "Fixed last. Runs only when no earlier enabled case matches."
              : `Runs ${position} of ${namedCases.length} named cases. The first enabled match wins.`}
            {endpointOffNote}
          </p>
          <label htmlFor="case-name">
            Name
            <input
              id="case-name"
              value={item.name}
              disabled={readOnly || otherwise}
              onChange={(event) => onChange({ name: event.target.value })}
            />
          </label>
          <p className="help">
            {otherwise ? "The fallback name is fixed." : "Shown in the case strip. Long names truncate there and remain full here."}
          </p>
          <label htmlFor="case-description">
            Description
            <textarea
              id="case-description"
              rows={8}
              maxLength={4000}
              value={item.description}
              disabled={readOnly}
              onChange={(event) => onChange({ description: event.target.value })}
            />
          </label>
          <p className="help">Builder documentation only. Empty is valid; callers never receive this text.</p>
        </section>

        <section className="overview-section" aria-labelledby="case-control-title">
          <h2 id="case-control-title">Control</h2>
          <div className="control-row">
            <div>
              <strong>Case enabled</strong>
              <p className="help">
                {otherwise
                  ? "Off means the route has no fallback response. A request with no earlier enabled match receives the no-match response."
                  : "Off means matching skips this case and the next enabled case can run."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={item.enabled}
              aria-label="Case enabled"
              className={item.enabled ? "switch on" : "switch"}
              disabled={readOnly}
              onClick={() => onChange({ enabled: !item.enabled })}
            >
              {item.enabled ? "On" : "Off"}
            </button>
          </div>
          <div className="control-row">
            <div>
              <strong>Order</strong>
              <p className="help">
                {otherwise
                  ? "Otherwise stays last. It cannot be reordered."
                  : "Move one position at a time among named cases. Order changes are saved with the endpoint."}
              </p>
            </div>
            {!otherwise && (
              <div className="order-buttons">
                <button type="button" disabled={readOnly || first} onClick={() => onMove(-1)}>
                  Move case up
                </button>
                <button type="button" disabled={readOnly || lastNamed} onClick={() => onMove(1)}>
                  Move case down
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="overview-danger" aria-labelledby="case-delete-title">
        <h2 id="case-delete-title">Delete</h2>
        {otherwise ? (
          <p className="help">Otherwise is the fixed fallback and has no delete action.</p>
        ) : readOnly ? (
          <p className="help">Viewer role cannot delete cases.</p>
        ) : (
          <>
            <p>Deletes only this case. The endpoint, other cases, and the request log remain.</p>
            <button type="button" className="text danger" onClick={() => onAskDelete(item)}>
              Delete case
            </button>
          </>
        )}
      </section>
    </div>
  );
}

function MatchPane({
  draft,
  item,
  readOnly = false,
  onChange,
}: {
  draft: Draft;
  item: CaseDraft;
  readOnly?: boolean;
  onChange: (patch: Partial<CaseDraft>) => void;
}) {
  const otherwise = draft.cases.at(-1)?.key === item.key;
  const params = pathParams(draft.path);
  return (
    <fieldset className="stack plain" disabled={readOnly}>
      <p className="help">Cases run from left to right. The first enabled match wins. Otherwise runs last.</p>
      {params.length > 0 && (
        <p className="chips">
          {params.map((name) => (
            <span key={name} className="chip mono">
              {name}
            </span>
          ))}
        </p>
      )}
      {otherwise ? (
        <p>No conditions. This runs when no earlier case matches.</p>
      ) : (
        <>
          {item.query.length === 0 && item.headerPredicates.length === 0 && item.bodyMatchKind === "none" && (
            <p className="help">Add a condition, or this case will match every request that reaches it.</p>
          )}
          {item.query.map((row, index) => (
            <ConditionRow
              key={`q-${index}`}
              row={row}
              onChange={(next) => onChange({ query: replaceAt(item.query, index, next) })}
              onRemove={() => onChange({ query: item.query.filter((_, rowIndex) => rowIndex !== index) })}
            />
          ))}
          {item.headerPredicates.map((row, index) => (
            <ConditionRow
              key={`h-${index}`}
              row={row}
              onChange={(next) => onChange({ headerPredicates: replaceAt(item.headerPredicates, index, next) })}
              onRemove={() =>
                onChange({
                  headerPredicates: item.headerPredicates.filter((_, rowIndex) => rowIndex !== index),
                })
              }
            />
          ))}
          {item.bodyMatchKind !== "none" && (
            <div className="condition">
              <select
                aria-label="Body match"
                value={item.bodyMatchKind}
                onChange={(event) =>
                  onChange({ bodyMatchKind: event.target.value === "raw" ? "raw" : "json" })
                }
              >
                <option value="json">JSON object equals</option>
                <option value="raw">raw body equals</option>
              </select>
              <textarea
                aria-label="Body match value"
                className="mono"
                value={item.bodyMatchText}
                onChange={(event) => onChange({ bodyMatchText: event.target.value })}
              />
              <button type="button" className="quiet" onClick={() => onChange({ bodyMatchKind: "none", bodyMatchText: "" })}>
                Remove condition
              </button>
            </div>
          )}
          <div className="actions">
            <button
              type="button"
              className="quiet"
              onClick={() => onChange({ query: [...item.query, { name: "", op: "eq", value: "" }] })}
            >
              Query
            </button>
            <button
              type="button"
              className="quiet"
              onClick={() =>
                onChange({ headerPredicates: [...item.headerPredicates, { name: "", op: "eq", value: "" }] })
              }
            >
              Header
            </button>
            {item.bodyMatchKind === "none" && (
              <button type="button" className="quiet" onClick={() => onChange({ bodyMatchKind: "json", bodyMatchText: "{}" })}>
                Body
              </button>
            )}
          </div>
          <p className="help">Add condition: query, header, or one JSON or raw body match.</p>
        </>
      )}
    </fieldset>
  );
}

function ConditionRow({
  row,
  onChange,
  onRemove,
}: {
  row: Predicate;
  onChange: (row: Predicate) => void;
  onRemove: () => void;
}) {
  const needsValue = row.op === "eq" || row.op === "contains";
  return (
    <div className="condition">
      <input aria-label="Condition name" value={row.name} onChange={(event) => onChange({ ...row, name: event.target.value })} />
      <select
        aria-label="Operator"
        value={row.op}
        onChange={(event) => onChange({ ...row, op: event.target.value as Predicate["op"] })}
      >
        <option value="eq">equals</option>
        <option value="contains">contains</option>
        <option value="exists">is present</option>
        <option value="absent">is absent</option>
      </select>
      {needsValue && (
        <input
          aria-label="Condition value"
          value={row.value}
          onChange={(event) => onChange({ ...row, value: event.target.value })}
        />
      )}
      <button type="button" className="quiet" onClick={onRemove}>
        Remove condition
      </button>
    </div>
  );
}

const BODY_FORMATS: { value: Format; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "xml", label: "XML" },
  { value: "text", label: "Text" },
  { value: "binary", label: "Binary" },
  { value: "none", label: "None" },
  { value: "script", label: "Script" },
];

function RespondPane({
  projectId,
  item,
  readOnly = false,
  onChange,
  onFormat,
  onUploaded,
  onFocusScript,
}: {
  projectId: string;
  item: CaseDraft;
  readOnly?: boolean;
  onChange: (patch: Partial<CaseDraft>) => void;
  onFormat: (format: Format) => void;
  onUploaded: (asset: AssetRef) => void;
  onFocusScript: () => void;
}) {
  const [uploadError, setUploadError] = useState("");
  const [uploading, setUploading] = useState("");
  const status =
    item.format === "json"
      ? (jsonIssue(item.bodyText) ?? "Valid JSON")
      : item.format === "xml"
        ? (xmlIssue(item.bodyText) ?? "Valid XML")
        : "";
  function chooseFormat(format: Format): void {
    if (format === "script") {
      onFocusScript();
    }
    onFormat(format);
  }
  function onFormatKey(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const order = BODY_FORMATS.map((entry) => entry.value);
    const index = order.indexOf(item.format);
    const nextIndex =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? (index + 1) % order.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? (index - 1 + order.length) % order.length
          : -1;
    if (nextIndex < 0) {
      return;
    }
    event.preventDefault();
    const next = order[nextIndex];
    chooseFormat(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-format="${next}"]`)?.focus();
  }
  return (
    <fieldset className="respond plain" disabled={readOnly}>
      <div className="builder">
        <h2 className="col-label">Response</h2>
        <div className="pair">
          <label className="field" htmlFor="status-code">
            Status
            <div className="input-adorn">
              <span className={`dot ${statusDotClass(item.status)}`} aria-hidden="true" />
              <input
                id="status-code"
                className="mono"
                inputMode="numeric"
                list="status-presets"
                value={item.status}
                onChange={(event) => onChange({ status: Number(event.target.value) })}
              />
            </div>
          </label>
          <label className="field" htmlFor="delay-ms">
            Delay
            <div className="input-adorn">
              <input
                id="delay-ms"
                className="mono"
                inputMode="numeric"
                value={item.delay}
                onChange={(event) => onChange({ delay: Number(event.target.value) })}
              />
              <span className="input-suffix">ms</span>
            </div>
            <span className="help">Waits before sending. 0 is immediate.</span>
          </label>
        </div>
        <datalist id="status-presets">
          {[200, 201, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502].map((code) => (
            <option key={code} value={code} />
          ))}
        </datalist>
        <fieldset className="headers" role="group">
          <legend>Headers</legend>
          {item.responseHeaders.map((header, index) => (
            <div key={index} className="hrow">
              <input
                aria-label="Header name"
                value={header.name}
                onChange={(event) =>
                  onChange({ responseHeaders: replaceAt(item.responseHeaders, index, { ...header, name: event.target.value }) })
                }
              />
              <button
                type="button"
                aria-label="Remove header"
                onClick={() => onChange({ responseHeaders: item.responseHeaders.filter((_, row) => row !== index) })}
              >
                Remove
              </button>
              <input
                className="mono h-value"
                aria-label="Header value"
                value={header.value}
                onChange={(event) =>
                  onChange({
                    responseHeaders: replaceAt(item.responseHeaders, index, { ...header, value: event.target.value }),
                  })
                }
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => onChange({ responseHeaders: [...item.responseHeaders, { name: "", value: "" }] })}
          >
            Add header
          </button>
        </fieldset>
      </div>
      <div className="instrument">
        <h2 className="col-label" id="body-label">
          Body
        </h2>
        <div className="segments" role="radiogroup" aria-label="Body format" onKeyDown={onFormatKey}>
          {BODY_FORMATS.map((format) => (
            <button
              key={format.value}
              type="button"
              role="radio"
              data-format={format.value}
              aria-checked={item.format === format.value}
              tabIndex={item.format === format.value ? 0 : -1}
              onClick={() => chooseFormat(format.value)}
            >
              {format.label}
            </button>
          ))}
        </div>
        {item.format === "script" && (
          <p>This case returns whatever the script returns. Status, delay, and headers here are the defaults the script may override.</p>
        )}
        {item.format === "none" && <p>This case sends no body.</p>}
        {item.format === "binary" && (
          <BinaryBody
            projectId={projectId}
            item={item}
            uploading={uploading}
            uploadError={uploadError}
            onError={setUploadError}
            onUploading={setUploading}
            onUploaded={onUploaded}
            onRemove={() => onChange({ asset: null })}
          />
        )}
        {(item.format === "json" || item.format === "xml" || item.format === "text") && (
          <WellEditor
            fill
            readOnly={readOnly}
            label="Response body"
            language={item.format === "json" ? "json" : item.format === "xml" ? "xml" : "plaintext"}
            value={item.bodyText}
            status={status}
            onChange={(bodyText) => onChange({ bodyText })}
            onFormat={
              item.format === "json"
                ? () => {
                    const formatted = formatJson(item.bodyText);
                    if (formatted !== null) {
                      onChange({ bodyText: formatted });
                    }
                  }
                : undefined
            }
          />
        )}
      </div>
    </fieldset>
  );
}

function BinaryBody({
  projectId,
  item,
  uploading,
  uploadError,
  onError,
  onUploading,
  onUploaded,
  onRemove,
}: {
  projectId: string;
  item: CaseDraft;
  uploading: string;
  uploadError: string;
  onError: (message: string) => void;
  onUploading: (name: string) => void;
  onUploaded: (asset: AssetRef) => void;
  onRemove: () => void;
}) {
  async function take(file: File | undefined): Promise<void> {
    if (file === undefined) {
      return;
    }
    if (file.size > DEFAULT_MAX_ASSET_BYTES) {
      onError(`${file.name} is ${formatBytes(file.size)}. The limit is 25 MB.`);
      return;
    }
    onError("");
    onUploading(file.name);
    try {
      onUploaded(await api.uploadAsset(projectId, file));
    } catch {
      onError("Upload did not finish. Your previous file is unchanged.");
    } finally {
      onUploading("");
    }
  }
  return (
    <div
      className="drop"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void take(event.dataTransfer.files[0]);
      }}
    >
      <p className="help">Up to 25 MB.</p>
      {uploading !== "" && <p>Uploading {uploading}…</p>}
      {uploadError !== "" && (
        <p className="issue" role="alert">
          {uploadError}{" "}
          <button type="button" className="quiet" onClick={() => onError("")}>
            Try again
          </button>
        </p>
      )}
      {item.asset && (
        <div className="file-card">
          <p>
            {item.asset.filename} · {item.asset.content_type} · {formatBytes(item.asset.byte_size)}
          </p>
          {isPreviewable(item.asset.content_type) ? (
            <img
              alt={item.asset.filename}
              src={`/api/projects/${projectId}/assets/${item.asset.id}?download=1`}
            />
          ) : (
            <p className="striped">{item.asset.filename}. No inline preview.</p>
          )}
          <div className="actions">
            <a className="quiet button" href={`/api/projects/${projectId}/assets/${item.asset.id}?download=1`}>
              Download
            </a>
            <button type="button" className="quiet" onClick={onRemove}>
              Remove
            </button>
          </div>
        </div>
      )}
      <label className="quiet button">
        {item.asset ? "Replace" : "Choose file"}
        <input
          className="sr"
          type="file"
          aria-label="Choose file"
          disabled={uploading !== ""}
          onChange={(event) => {
            void take(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </label>
    </div>
  );
}

function ScriptPane({
  draft,
  item,
  sample,
  readOnly = false,
  dirty,
  onScript,
  onSample,
  onRun,
  running,
  result,
}: {
  draft: Draft;
  item: CaseDraft;
  sample: Sample;
  readOnly?: boolean;
  dirty: boolean;
  onScript: (script: string) => void;
  onSample: (sample: Sample) => void;
  onRun: () => void;
  running: boolean;
  result: TryResult | null;
}) {
  return (
    <div className="stack">
      <p className="script-strip mono">JavaScript · 250 ms limit · 16 MB · sample from the Test tab</p>
      <div className="script-layout">
        <WellEditor
          label="Script"
          language="javascript"
          value={item.script}
          status=""
          readOnly={readOnly}
          onChange={onScript}
        />
        <SampleFields draft={draft} sample={sample} onSample={onSample} />
      </div>
      <button type="button" className={dirty ? "quiet" : "primary"} disabled={running} onClick={onRun}>
        Run with sample
      </button>
      <TryReadout result={result} />
    </div>
  );
}

function TestPane({
  draft,
  sample,
  dirty,
  onSample,
  onSend,
  sending,
  result,
}: {
  draft: Draft;
  sample: Sample;
  dirty: boolean;
  onSample: (sample: Sample) => void;
  onSend: () => void;
  sending: boolean;
  result: TryResult | null;
}) {
  return (
    <div className="stack">
      <SampleFields draft={draft} sample={sample} onSample={onSample} />
      <div className="actions">
        <button type="button" className={dirty ? "quiet" : "primary"} disabled={sending} onClick={onSend}>
          Send
        </button>
        <span className="meta">Ctrl+Enter</span>
      </div>
      <TryReadout result={result} />
    </div>
  );
}

function SampleFields({
  draft,
  sample,
  onSample,
}: {
  draft: Draft;
  sample: Sample;
  onSample: (sample: Sample) => void;
}) {
  const params = pathParams(draft.path);
  return (
    <div className="stack">
      <p className="help">
        {draft.method} {draft.path}
      </p>
      {params.map((name) => (
        <label key={name} htmlFor={`param-${name}`}>
          {name}
          <input
            id={`param-${name}`}
            className="mono"
            value={sample.params[name] ?? "1"}
            onChange={(event) => onSample({ ...sample, params: { ...sample.params, [name]: event.target.value } })}
          />
        </label>
      ))}
      <label htmlFor="sample-query">
        Query
        <input
          id="sample-query"
          className="mono"
          placeholder="status=paid"
          value={sample.query}
          onChange={(event) => onSample({ ...sample, query: event.target.value })}
        />
      </label>
      <label htmlFor="sample-body">
        Body
        <textarea
          id="sample-body"
          className="mono"
          value={sample.body}
          onChange={(event) => onSample({ ...sample, body: event.target.value })}
        />
      </label>
    </div>
  );
}

function TryReadout({ result }: { result: TryResult | null }) {
  if (result === null) {
    return null;
  }
  if (!result.ok) {
    return <p className="issue">{result.message}</p>;
  }
  return (
    <div data-testid="try-result" className="try-result">
      <p>
        <span className="mono">{result.status}</span> · {result.ms} ms · {result.label}
      </p>
      <pre className="mono well-inline">{result.body}</pre>
    </div>
  );
}

function statusDotClass(status: number): string {
  if (status >= 500) {
    return "dot-err";
  }
  if (status >= 400) {
    return "dot-warn";
  }
  return "dot-ok";
}

function replaceAt<T>(items: T[], index: number, next: T): T[] {
  return items.map((item, row) => (row === index ? next : item));
}

function closeDetails(event: ReactKeyboardEvent<HTMLDetailsElement>): void {
  if (event.key !== "Escape" || !event.currentTarget.open) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.open = false;
  event.currentTarget.querySelector("summary")?.focus();
}

function shutDetails(event: ReactMouseEvent<HTMLButtonElement>): void {
  const details = event.currentTarget.closest("details");
  if (details) {
    details.open = false;
  }
}
