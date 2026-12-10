import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ApiError,
  api,
  type InstallSettings,
  type Me,
  type Member,
  type Project,
  type Role,
} from "../api";
import { roleLabel } from "../admin/portal";
import { Dialog } from "../dialog";
import { useLeave } from "../leave";

const FALLBACK_INSTALL: InstallSettings = {
  script_timeout_ms_default: 250,
  script_timeout_ms_max: 2_000,
  script_memory_mb_default: 16,
  script_memory_mb_max: 64,
  request_log_retention_days: 14,
  request_log_preview_chars: 4_096,
  max_match_body_bytes: 1024 * 1024,
  max_asset_bytes: 25 * 1024 * 1024,
};

type SettingsSnapshot = {
  name: string;
  slug: string;
  description: string;
  timeout: string;
  memory: string;
  retention: string;
};

type Summary = {
  endpoints: number;
  endpointsOn: number;
  defaultAuth: string;
  defaultAuthDetail: string;
  files: number;
  fileBytes: number;
  members: number | null;
  memberDetail: string;
};

export function SettingsPage({
  project,
  me,
  origin,
  installSettings,
  go,
  registerLeave,
  onUpdated,
  onDeleted,
}: {
  project: Project;
  me: Me;
  origin: string;
  installSettings: InstallSettings | null;
  go: (href: string, replace?: boolean) => void;
  registerLeave: (ask: (then: () => void) => void) => () => void;
  onUpdated: (project: Project) => void;
  onDeleted: (projectId: string) => void;
}) {
  const leave = useLeave();
  const install = installSettings ?? FALLBACK_INSTALL;
  const role = me.memberships.find((item) => item.project_id === project.id)?.role;
  const canManage = role === "owner" || role === "admin";
  const readOnly = !canManage;
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [timeoutText, setTimeoutText] = useState("");
  const [memoryText, setMemoryText] = useState("");
  const [retentionText, setRetentionText] = useState("");
  const [fieldIssues, setFieldIssues] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [summaryIssue, setSummaryIssue] = useState("");
  const [members, setMembers] = useState<Member[] | null | undefined>(undefined);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const pendingRef = useRef<(() => void) | null>(null);
  const copyTimer = useRef<number | null>(null);

  const baseline = useMemo(() => snapshotOf(project), [project]);
  const current: SettingsSnapshot = {
    name,
    slug,
    description,
    timeout: timeoutText,
    memory: memoryText,
    retention: retentionText,
  };
  const dirty = JSON.stringify(current) !== JSON.stringify(baseline);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const base = `${origin}/p/${slug.trim() || project.slug}`;

  useEffect(() => {
    applySnapshot(snapshotOf(project));
    setFieldIssues({});
    setSaveError("");
    setCopied(false);
  }, [project]);

  useEffect(() => {
    const ask = (then: () => void) => {
      if (!dirtyRef.current) {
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
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) {
        window.clearTimeout(copyTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancel = false;
    setSummary(null);
    setSummaryIssue("");
    setMembers(undefined);
    const memberRows = canManage ? api.members(project.id) : Promise.resolve(null);
    Promise.all([api.mocks(project.id), api.profiles(project.id), api.assets(project.id), memberRows]).then(
      ([mocks, profiles, assets, nextMembers]) => {
        if (cancel) {
          return;
        }
        const endpointKeys = new Set<string>();
        let endpointsOn = 0;
        for (const mock of mocks) {
          const key = `${mock.method} ${mock.path_template}`;
          if (!endpointKeys.has(key)) {
            endpointKeys.add(key);
            if (mock.enabled) {
              endpointsOn += 1;
            }
          }
        }
        const defaultProfile = profiles.find((profile) => profile.mock_id === null);
        const roleCounts = nextMembers === null ? "" : countRoles(nextMembers);
        setMembers(nextMembers);
        setSummary({
          endpoints: endpointKeys.size,
          endpointsOn,
          defaultAuth: defaultProfile === undefined ? "None" : authKindLabel(defaultProfile.kind),
          defaultAuthDetail: defaultProfile === undefined ? "No workspace default" : `Profile: ${defaultProfile.name}`,
          files: assets.length,
          fileBytes: assets.reduce((total, asset) => total + asset.byte_size, 0),
          members: nextMembers?.length ?? null,
          memberDetail: roleCounts,
        });
      },
      (error: unknown) => {
        if (!cancel) {
          setSummaryIssue(messageOf(error));
          setMembers(null);
        }
      },
    );
    return () => {
      cancel = true;
    };
  }, [project.id, canManage]);

  function applySnapshot(next: SettingsSnapshot): void {
    setName(next.name);
    setSlug(next.slug);
    setDescription(next.description);
    setTimeoutText(next.timeout);
    setMemoryText(next.memory);
    setRetentionText(next.retention);
  }

  function updateField(setter: (value: string) => void, value: string, field: string): void {
    setter(value);
    if (fieldIssues[field] !== undefined) {
      setFieldIssues((currentIssues) => {
        const next = { ...currentIssues };
        delete next[field];
        return next;
      });
    }
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (name.trim() === "") {
      next.name = "Name is required.";
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug.trim())) {
      next.slug = "Use lowercase letters, numbers, and hyphens.";
    }
    if (!validBlankInteger(timeoutText, 1, install.script_timeout_ms_max)) {
      next.timeout = `Timeout must be between 1 and ${install.script_timeout_ms_max.toLocaleString()} ms.`;
    }
    if (!validBlankInteger(memoryText, 8, install.script_memory_mb_max)) {
      next.memory = `Memory must be between 8 and ${install.script_memory_mb_max} MB.`;
    }
    if (!validBlankInteger(retentionText, 0, 3650)) {
      next.retention = "Retention must be between 0 and 3650 days.";
    }
    setFieldIssues(next);
    const first = ["name", "slug", "timeout", "memory", "retention"].find((field) => next[field] !== undefined);
    if (first !== undefined) {
      requestAnimationFrame(() => document.getElementById(`workspace-${first}`)?.focus());
      return false;
    }
    return true;
  }

  async function save(): Promise<boolean> {
    if (readOnly || busy || !validate()) {
      return false;
    }
    setBusy(true);
    setSaveError("");
    try {
      const settings = { ...(project.settings ?? {}) };
      writeSetting(settings, "script_timeout_ms", timeoutText);
      writeSetting(settings, "script_memory_mb", memoryText);
      writeSetting(settings, "request_log_retention_days", retentionText);
      const next = await api.updateProject(project.id, {
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim() === "" ? null : description.trim(),
        settings,
      });
      onUpdated(next);
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.message === "slug_taken") {
        setFieldIssues({ slug: "That slug is already used." });
        requestAnimationFrame(() => document.getElementById("workspace-slug")?.focus());
      } else {
        setSaveError("Could not save workspace changes. Your edits are still on this page.");
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    void save();
  }

  function copyBase(): void {
    void navigator.clipboard.writeText(base).then(() => {
      setCopied(true);
      if (copyTimer.current !== null) {
        window.clearTimeout(copyTimer.current);
      }
      copyTimer.current = window.setTimeout(() => setCopied(false), 1400);
    });
  }

  function leaveDiscard(): void {
    const then = pendingRef.current;
    pendingRef.current = null;
    applySnapshot(baseline);
    setLeaveOpen(false);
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

  function open(href: string): void {
    leave(() => go(href));
  }

  const slugChanged = slug.trim() !== project.slug && slug.trim() !== "";
  const roleText = role ? roleLabel(role) : me.is_system_admin ? "System admin" : "Member";

  return (
    <section className="page workspace-settings">
      <header className="workspace-settings-head">
        <div>
          <div className="workspace-title-row">
            <h1>Workspace</h1>
            <span className={"pill role-" + (role ?? "system")}>{roleText}</span>
          </div>
          <p className="page-intro">Identity, ingress URL, runtime limits, and access for {project.name}.</p>
        </div>
        <div className="workspace-save-state">
          {dirty && <span className="pill pill-warn">Unsaved</span>}
          {!readOnly && (
            <button type="submit" form="workspace-settings-form" className={dirty ? "primary" : "quiet"} disabled={busy || !dirty}>
              {busy ? "Saving…" : saveError !== "" && dirty ? "Retry" : dirty ? "Save" : "Saved"}
            </button>
          )}
        </div>
      </header>
      {readOnly && <p className="permission-note">Only workspace admins and owners can change workspace settings.</p>}
      {saveError !== "" && (
        <p className="error-box" role="alert">
          {saveError}
        </p>
      )}

      {summary === null ? (
        <p className="help">{summaryIssue === "" ? `Loading ${project.name}…` : summaryIssue}</p>
      ) : (
        <div className="workspace-summary" aria-label="Workspace summary">
          <button type="button" className="summary-card" onClick={() => open(`/w/${project.id}/endpoints`)}>
            <span>Endpoints</span>
            <strong>{summary.endpoints}</strong>
            <small>{summary.endpointsOn} on · {summary.endpoints - summary.endpointsOn} off</small>
          </button>
          <button type="button" className="summary-card" onClick={() => open(`/w/${project.id}/auth`)}>
            <span>Default auth</span>
            <strong>{summary.defaultAuth}</strong>
            <small>{summary.defaultAuthDetail}</small>
          </button>
          <button type="button" className="summary-card" onClick={() => open(`/w/${project.id}/files`)}>
            <span>Stored files</span>
            <strong>{summary.files}</strong>
            <small>{formatBytes(summary.fileBytes)} total</small>
          </button>
          <button
            type="button"
            className="summary-card"
            onClick={() => document.getElementById("workspace-members")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            <span>Members</span>
            <strong>{summary.members ?? "—"}</strong>
            <small>{summary.memberDetail || (canManage ? "No members" : "Admins and owners only")}</small>
          </button>
        </div>
      )}

      <form id="workspace-settings-form" className="workspace-form-grid" onSubmit={submit}>
        <section className="workspace-card">
          <div className="card-head">
            <div>
              <h2>Identity & base URL</h2>
              <p>The slug is part of every mock URL in this workspace.</p>
            </div>
          </div>
          <div className="workspace-two-col">
            <label htmlFor="workspace-name">
              Name
              <input
                id="workspace-name"
                disabled={readOnly}
                value={name}
                onChange={(event) => updateField(setName, event.target.value, "name")}
              />
              <FieldIssue issue={fieldIssues.name} />
            </label>
            <label htmlFor="workspace-slug">
              Slug
              <span className="input-adorn">
                <span className="input-suffix">/p/</span>
                <input
                  id="workspace-slug"
                  className="mono"
                  disabled={readOnly}
                  value={slug}
                  onChange={(event) => updateField(setSlug, event.target.value, "slug")}
                />
              </span>
              <FieldIssue issue={fieldIssues.slug} />
            </label>
          </div>
          <div className="workspace-url-preview">
            <span className="mono">{base}</span>
            <button type="button" className="quiet small" onClick={copyBase}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <span className="sr" role="status">{copied ? "Copied base URL" : ""}</span>
          {slugChanged && (
            <p className="warning-box">
              Changing the slug moves the live base URL from <span className="mono">/p/{project.slug}</span> to{" "}
              <span className="mono">/p/{slug.trim()}</span>. Existing callers using the old path will receive 404.
            </p>
          )}
          <label htmlFor="workspace-description">
            Description <span className="help inline">Optional</span>
            <textarea
              id="workspace-description"
              rows={3}
              disabled={readOnly}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
        </section>

        <section className="workspace-card">
          <div className="card-head">
            <div>
              <h2>Runtime limits</h2>
              <p>Blank values inherit this install's defaults.</p>
            </div>
          </div>
          <div className="runtime-grid">
            <RuntimeField
              id="workspace-timeout"
              label="Script timeout (ms)"
              value={timeoutText}
              placeholder={`${install.script_timeout_ms_default} (install default)`}
              help={`Max ${install.script_timeout_ms_max.toLocaleString()} ms`}
              disabled={readOnly}
              issue={fieldIssues.timeout}
              onChange={(value) => updateField(setTimeoutText, value, "timeout")}
              onReset={() => updateField(setTimeoutText, "", "timeout")}
            />
            <RuntimeField
              id="workspace-memory"
              label="Script memory (MB)"
              value={memoryText}
              placeholder={`${install.script_memory_mb_default} (install default)`}
              help={`Max ${install.script_memory_mb_max} MB`}
              disabled={readOnly}
              issue={fieldIssues.memory}
              onChange={(value) => updateField(setMemoryText, value, "memory")}
              onReset={() => updateField(setMemoryText, "", "memory")}
            />
            <RuntimeField
              id="workspace-retention"
              label="Log retention (days)"
              value={retentionText}
              placeholder={`${install.request_log_retention_days} (install default)`}
              help="0 deletes logs immediately; max 3650"
              disabled={readOnly}
              issue={fieldIssues.retention}
              onChange={(value) => updateField(setRetentionText, value, "retention")}
              onReset={() => updateField(setRetentionText, "", "retention")}
            />
          </div>
        </section>
      </form>

      <MembersCard project={project} me={me} members={members} setMembers={setMembers} canManage={canManage} />
      <DangerZone project={project} me={me} canManage={canManage} onDeleted={onDeleted} />

      {leaveOpen && (
        <Dialog title="Unsaved changes" onClose={() => setLeaveOpen(false)}>
          <p>Save changes to {project.name}?</p>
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
    </section>
  );
}

function RuntimeField({
  id,
  label,
  value,
  placeholder,
  help,
  disabled,
  issue,
  onChange,
  onReset,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  help: string;
  disabled: boolean;
  issue: string | undefined;
  onChange: (value: string) => void;
  onReset: () => void;
}) {
  return (
    <label htmlFor={id}>
      {label}
      <input id={id} inputMode="numeric" disabled={disabled} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      <span className="help">{help}</span>
      {value !== "" && !disabled && (
        <span className="override-row">
          <span className="pill pill-accent">Override active</span>
          <button type="button" className="quiet small" onClick={onReset}>
            Reset to default
          </button>
        </span>
      )}
      <FieldIssue issue={issue} />
    </label>
  );
}

function FieldIssue({ issue }: { issue: string | undefined }) {
  if (issue === undefined) {
    return null;
  }
  return (
    <span className="issue field-issue" role="alert">
      {issue}
    </span>
  );
}

function MembersCard({
  project,
  me,
  members,
  setMembers,
  canManage,
}: {
  project: Project;
  me: Me;
  members: Member[] | null | undefined;
  setMembers: (value: Member[] | null) => void;
  canManage: boolean;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const actorRole = me.memberships.find((item) => item.project_id === project.id)?.role;

  async function refresh(): Promise<void> {
    setMembers(await api.members(project.id));
  }

  async function add(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setIssue("");
    try {
      await api.addMember(project.id, { email: email.trim(), role });
      setEmail("");
      setRole("viewer");
      await refresh();
    } catch (error) {
      setIssue(error instanceof ApiError && error.error === "already_member" ? "That person is already a member." : messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  function changeRole(member: Member, nextRole: Role): void {
    setIssue("");
    void api.updateMember(project.id, member.user_id, nextRole).then(
      () => {
        setMembers(members?.map((item) => (item.user_id === member.user_id ? { ...item, role: nextRole } : item)) ?? null);
      },
      (error: unknown) => setIssue(messageOf(error)),
    );
  }

  function remove(member: Member): void {
    setIssue("");
    void api.removeMember(project.id, member.user_id).then(
      () => setMembers(members?.filter((item) => item.user_id !== member.user_id) ?? null),
      (error: unknown) => setIssue(messageOf(error)),
    );
  }

  return (
    <section className="workspace-card" id="workspace-members">
      <div className="card-head">
        <div>
          <h2>Members</h2>
          <p>Workspace access and roles.</p>
        </div>
      </div>
      {!canManage ? (
        <p className="help">Only workspace admins and owners can view and manage members.</p>
      ) : members === undefined ? (
        <p className="help">Loading members…</p>
      ) : members === null ? (
        <p className="error-box">Could not load members.</p>
      ) : (
        <>
          {issue !== "" && (
            <p className="issue" role="alert">
              {issue}
            </p>
          )}
          <div className="table-wrap">
            <table className="data members-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => {
                  const memberRole = isRole(member.role) ? member.role : "viewer";
                  const ownerLocked = member.role === "owner" && actorRole !== "owner";
                  return (
                    <tr key={member.user_id}>
                      <td>
                        {member.display_name || member.email}
                        {member.user_id === me.id && <span className="help inline"> · You</span>}
                        {member.disabled && <span className="pill pill-off">Disabled</span>}
                      </td>
                      <td className="mono">{member.email}</td>
                      <td>
                        <select
                          aria-label={`Role for ${member.display_name || member.email}`}
                          value={memberRole}
                          disabled={ownerLocked}
                          onChange={(event) => changeRole(member, event.target.value as Role)}
                        >
                          <option value="viewer">Viewer</option>
                          <option value="editor">Editor</option>
                          <option value="admin">Admin</option>
                          <option value="owner">Owner</option>
                        </select>
                      </td>
                      <td className="row-actions">
                        {member.role !== "owner" && (
                          <button type="button" className="text danger" onClick={() => remove(member)}>
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <form className="member-add-row" onSubmit={(event) => void add(event)}>
            <label htmlFor="member-email">
              Email
              <input id="member-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            <label htmlFor="member-role">
              Role
              <select id="member-role" value={role} onChange={(event) => setRole(event.target.value as Role)}>
                <option value="viewer">Viewer</option>
                <option value="editor">Editor</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>
            </label>
            <button type="submit" className="quiet" disabled={busy || email.trim() === ""}>
              {busy ? "Adding…" : "Add member"}
            </button>
          </form>
        </>
      )}
    </section>
  );
}

function DangerZone({
  project,
  me,
  canManage,
  onDeleted,
}: {
  project: Project;
  me: Me;
  canManage: boolean;
  onDeleted: (projectId: string) => void;
}) {
  const role = me.memberships.find((item) => item.project_id === project.id)?.role;
  const canDelete = role === "owner" || me.is_system_admin;
  const canExport = canManage || me.is_system_admin;
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);

  if (!canManage && !canDelete) {
    return null;
  }

  async function remove(): Promise<void> {
    setBusy(true);
    setIssue("");
    try {
      await api.deleteProject(project.id);
      onDeleted(project.id);
    } catch (error) {
      setIssue(messageOf(error));
      setBusy(false);
    }
  }

  return (
    <section className="workspace-card danger-zone">
      <div className="card-head">
        <div>
          <h2>Danger zone</h2>
          <p>Back up before making a destructive change.</p>
        </div>
      </div>
      {issue !== "" && !deleteOpen && (
        <p className="issue" role="alert">
          {issue}
        </p>
      )}
      <div className="danger-actions">
        {canExport && (
          <button
            type="button"
            className="quiet"
            onClick={() => {
              void api.downloadExport(project.id, project.slug).catch((error: unknown) => setIssue(messageOf(error)));
            }}
          >
            Download archive
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            className="danger"
            onClick={() => {
              setConfirmSlug("");
              setIssue("");
              setDeleteOpen(true);
            }}
          >
            Delete workspace
          </button>
        )}
      </div>
      {deleteOpen && (
        <Dialog title="Delete workspace" onClose={() => setDeleteOpen(false)}>
          <p>
            Delete <strong>{project.name}</strong>? Endpoints, files, auth profiles, and request logs in it are removed.
          </p>
          {canExport && (
            <p>
              <button
                type="button"
                className="quiet small"
                onClick={() => {
                  void api.downloadExport(project.id, project.slug).catch((error: unknown) => setIssue(messageOf(error)));
                }}
              >
                Download archive first
              </button>
            </p>
          )}
          <label htmlFor="confirm-workspace-slug">
            Type <span className="mono">{project.slug}</span> to confirm
            <input
              id="confirm-workspace-slug"
              className="mono"
              value={confirmSlug}
              onChange={(event) => setConfirmSlug(event.target.value)}
            />
          </label>
          {issue !== "" && (
            <p className="issue" role="alert">
              {issue}
            </p>
          )}
          <div className="actions">
            <button type="button" className="quiet" autoFocus onClick={() => setDeleteOpen(false)}>
              Cancel
            </button>
            <button type="button" className="danger" disabled={busy || confirmSlug !== project.slug} onClick={() => void remove()}>
              {busy ? "Deleting…" : "Delete workspace"}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function snapshotOf(project: Project): SettingsSnapshot {
  const settings = project.settings ?? {};
  return {
    name: project.name,
    slug: project.slug,
    description: project.description ?? "",
    timeout: settingText(settings.script_timeout_ms),
    memory: settingText(settings.script_memory_mb),
    retention: settingText(settings.request_log_retention_days),
  };
}

function settingText(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

function writeSetting(settings: Record<string, unknown>, key: string, value: string): void {
  if (value.trim() === "") {
    delete settings[key];
    return;
  }
  settings[key] = Number(value);
}

function validBlankInteger(value: string, min: number, max: number): boolean {
  if (value.trim() === "") {
    return true;
  }
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

function countRoles(members: Member[]): string {
  const counts = new Map<string, number>();
  for (const member of members) {
    counts.set(member.role, (counts.get(member.role) ?? 0) + 1);
  }
  return ["owner", "admin", "editor", "viewer"]
    .filter((item) => counts.has(item))
    .map((item) => `${counts.get(item)} ${roleLabel(item)}`)
    .join(" · ");
}

function isRole(value: string): value is Role {
  return value === "owner" || value === "admin" || value === "editor" || value === "viewer";
}

function authKindLabel(kind: string): string {
  if (kind === "none") {
    return "None";
  }
  return kind
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "The request failed.";
}
