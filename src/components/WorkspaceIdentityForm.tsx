// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D7, D8, D9, D11, D12)
/* Loaded with Settings' identity section only (D14). */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type {
  IdentityTarget,
  WorkspaceAccess,
} from "../hooks/useStorageBackend";
import {
  displayName,
  displayTagline,
  identityOf,
  type StoredIdentity,
} from "../workspace/displayName";
import {
  countGraphemes,
  draftOf,
  fieldChanged,
  isDirty,
  isLegacyOverLimit,
  saveIdentity,
  validateField,
  validateIdentity,
  type IdentityBase,
  type IdentityDraft,
  type IdentityErrors,
  type IdentityField,
  type SaveFailure,
} from "../workspace/identityEdit";
import { readManifest } from "../workspace/manifest";
import type { WorkspaceScope } from "../workspace/scope";
import { MastheadPreview } from "./WorkspaceButton";
import {
  FAILED_DETAIL,
  IDENTITY_COPY as C,
  counterText,
  fieldErrorText,
  leaveBody,
  legacyNotice,
  pendingText,
} from "./workspaceIdentityCopy";
import "../styles/WorkspaceIdentity.css";

/** What Settings asks of the form before it closes or switches (D9). */
export interface IdentityLeaveApi {
  /** Runs `action` now when clean; otherwise asks first. */
  leave: (action: () => void) => void;
  /** Closes an open decision or conflict; false when there was none. */
  escape: () => boolean;
}

export interface WorkspaceIdentityProps {
  kind: "folder" | "browser-only";
  target: IdentityTarget | null;
  /** The name of a workspace still opening, if a switch is under way. */
  pending: string | null;
  access: WorkspaceAccess;
  readOnlyReason: string;
  /** The name the masthead shows now. */
  workspaceName: string;
  onSaved: (scope: WorkspaceScope, identity: StoredIdentity) => void;
  onAccessLost: () => void;
  onReconnect: () => void;
}

interface FormProps extends WorkspaceIdentityProps {
  registerLeave: (api: IdentityLeaveApi | null) => void;
}

type Load =
  | { kind: "loading" }
  | { kind: "ready"; base: IdentityBase }
  | { kind: "unavailable" };

type Conflict = { kind: "changed"; disk: StoredIdentity } | { kind: "other" };

const FIELDS: IdentityField[] = ["name", "tagline"];

const conflictBody = (disk: StoredIdentity) => {
  const tagline = displayTagline(disk.tagline);
  return (
    <>
      The folder now says: <bdi>{displayName(disk.name)}</bdi>
      {tagline === null ? (
        ", no tagline"
      ) : (
        <>
          , “<bdi>{tagline}</bdi>”
        </>
      )}
      . Your changes are still in the form.
    </>
  );
};

const BrowserOnly = ({ name }: { name: string }) => (
  <div className="workspace-identity">
    <p className="workspace-identity__fixed-name" dir="auto">
      {name}
    </p>
    <p className="workspace-identity__note">{C.browserOnly}</p>
  </div>
);

const FolderIdentityForm = ({
  target,
  pending,
  access,
  readOnlyReason,
  onSaved,
  onAccessLost,
  onReconnect,
  registerLeave,
}: FormProps & { target: IdentityTarget }) => {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [draft, setDraft] = useState<IdentityDraft>({ name: "", tagline: "" });
  const [errors, setErrors] = useState<IdentityErrors>({});
  const [previewOn, setPreviewOn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);

  const ids = {
    name: useId(),
    tagline: useId(),
    nameCount: useId(),
    taglineCount: useId(),
    helper: useId(),
    nameNotice: useId(),
    taglineNotice: useId(),
    nameError: useId(),
    taglineError: useId(),
    reason: useId(),
    pending: useId(),
    conflict: useId(),
    leave: useId(),
    location: useId(),
  };
  const nameRef = useRef<HTMLInputElement>(null);
  const taglineRef = useRef<HTMLTextAreaElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const conflictRef = useRef<HTMLHeadingElement>(null);
  const leaveRef = useRef<HTMLHeadingElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const savingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const onSavedRef = useRef(onSaved);
  useLayoutEffect(() => {
    onSavedRef.current = onSaved;
  });

  // A fresh base from disk, not the cached masthead (D7). Reading never writes.
  const { root, scope } = target;
  useEffect(() => {
    let live = true;
    void readManifest(root).then((status) => {
      if (!live) return;
      if (
        status.kind !== "ok" ||
        status.manifest.workspaceId !== scope.workspaceId
      ) {
        setLoad({ kind: "unavailable" });
        return;
      }
      const base: IdentityBase = {
        workspaceId: status.manifest.workspaceId,
        ...identityOf(status.manifest),
      };
      setLoad({ kind: "ready", base });
      setDraft(draftOf(base));
      onSavedRef.current(scope, identityOf(status.manifest));
    });
    return () => {
      live = false;
    };
  }, [root, scope]);

  const base = load.kind === "ready" ? load.base : null;
  const dirty = base !== null && isDirty(draft, base);
  const readOnly = access !== "readwrite";
  const isPending = pending !== null;
  const saveBlocked =
    base === null || !dirty || saving || readOnly || isPending || blocked;

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useLayoutEffect(() => {
    if (conflict) conflictRef.current?.focus();
  }, [conflict]);

  /* Set when the decision closes without leaving: its focused button unmounts
     with it, so focus lands on Save in the same commit unless something
     (a field error, the conflict panel) has already taken it. */
  const focusSaveRef = useRef(false);
  useLayoutEffect(() => {
    if (leaving) {
      leaveRef.current?.focus();
      return;
    }
    if (!focusSaveRef.current) return;
    focusSaveRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) {
      saveRef.current?.focus();
    }
  }, [leaving]);

  const focusField = (field: IdentityField) =>
    (field === "name" ? nameRef : taglineRef).current?.focus();

  const showErrors = (next: IdentityErrors): boolean => {
    setErrors(next);
    const first = FIELDS.find((f) => next[f] !== undefined);
    if (first) focusField(first);
    return first !== undefined;
  };

  const edit = (field: IdentityField, value: string) => {
    if (saving || base === null) return;
    const next = { ...draft, [field]: value };
    setDraft(next);
    setSaved(false);
    setFailure(null);
    if (errors[field]) {
      const error = validateField(field, next, base);
      setErrors((prev) => {
        const updated = { ...prev };
        if (error) updated[field] = error;
        else delete updated[field];
        return updated;
      });
    }
  };

  /** Reports the field's own error on blur, without moving focus (D7). */
  const blur = (field: IdentityField) => {
    if (base === null) return;
    const error = validateField(field, draft, base);
    setErrors((prev) => {
      if (prev[field] === error) return prev;
      const updated = { ...prev };
      if (error) updated[field] = error;
      else delete updated[field];
      return updated;
    });
  };

  /** Runs D6 against the captured folder; true only when the disk now holds the draft. */
  const save = async (): Promise<boolean> => {
    if (savingRef.current || base === null) return false;
    if (!dirty || readOnly || isPending || blocked) return false;
    if (!target.isCurrent()) return false;
    if (showErrors(validateIdentity(draft, base))) return false;
    savingRef.current = true;
    setSaving(true);
    setSaved(false);
    setFailure(null);
    const outcome = await saveIdentity(target.root, base, draft);
    savingRef.current = false;
    if (!mountedRef.current) return outcome.kind === "saved";
    setSaving(false);
    switch (outcome.kind) {
      case "saved": {
        const identity = { name: outcome.name, tagline: outcome.tagline };
        const nextBase = { workspaceId: base.workspaceId, ...identity };
        setLoad({ kind: "ready", base: nextBase });
        setDraft(draftOf(nextBase));
        setErrors({});
        setSaved(true);
        onSaved(target.scope, identity);
        return true;
      }
      case "invalid":
        showErrors(outcome.errors);
        return false;
      case "changed-elsewhere":
        setConflict({ kind: "changed", disk: outcome.disk });
        return false;
      case "other-workspace":
        setBlocked(true);
        setConflict({ kind: "other" });
        return false;
      case "failed":
        setFailure(outcome.reason);
        if (outcome.reason === "permission") onAccessLost();
        return false;
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (saveBlocked) return;
    void save();
  };

  const onPreview = () => {
    if (base === null) return;
    showErrors(validateIdentity(draft, base));
    setPreviewOn(true);
  };

  const onCancel = () => {
    if (base === null || saving) return;
    setDraft(draftOf(base));
    setErrors({});
    setPreviewOn(false);
    setFailure(null);
    setSaved(false);
  };

  const applySavedIdentity = (disk: StoredIdentity) => {
    if (base === null) return;
    const nextBase = { workspaceId: base.workspaceId, ...disk };
    setLoad({ kind: "ready", base: nextBase });
    setDraft(draftOf(nextBase));
    setErrors({});
    setConflict(null);
    onSaved(target.scope, disk);
    nameRef.current?.focus();
  };

  const keepMyChanges = (disk: StoredIdentity) => {
    if (base === null) return;
    setLoad({
      kind: "ready",
      base: { workspaceId: base.workspaceId, ...disk },
    });
    setConflict(null);
    saveRef.current?.focus();
  };

  const closeConflict = () => {
    setConflict(null);
    saveRef.current?.focus();
  };

  const keepEditing = () => {
    const back = returnFocusRef.current;
    returnFocusRef.current = null;
    focusSaveRef.current = true;
    setLeaving(null);
    if (back?.isConnected) back.focus();
  };

  const discardAndLeave = (action: () => void) => {
    if (base !== null) setDraft(draftOf(base));
    setErrors({});
    setLeaving(null);
    action();
  };

  const saveAndLeave = async (action: () => void) => {
    const ok = await save();
    if (!mountedRef.current) {
      if (ok) action();
      return;
    }
    if (ok) {
      setLeaving(null);
      action();
    } else {
      focusSaveRef.current = true;
      setLeaving(null);
    }
  };

  // Settings routes every way out of the dialog through here (D9).
  const leaveState = useRef({ dirty, leaving, conflict });
  useLayoutEffect(() => {
    leaveState.current = { dirty, leaving, conflict };
  });
  /** Runs `action` now when clean; otherwise asks first (D9). */
  const requestLeave = (action: () => void) => {
    if (!leaveState.current.dirty) {
      action();
      return;
    }
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement ? active : null;
    setLeaving(() => action);
  };

  useEffect(() => {
    registerLeave({
      leave: (action) => requestLeave(action),
      escape: () => {
        const { leaving: open, conflict: panel } = leaveState.current;
        if (open) {
          keepEditing();
          return true;
        }
        if (panel) {
          closeConflict();
          return true;
        }
        return false;
      },
    });
    return () => registerLeave(null);
  }, [registerLeave]);

  if (load.kind === "loading") return null;
  if (load.kind === "unavailable" || base === null) {
    return (
      <div className="workspace-identity">
        <p className="workspace-identity__intro">{C.intro}</p>
        <div role="alert" className="workspace-identity__alert">
          <p className="workspace-identity__alert-title">{C.failed}</p>
          <p className="workspace-identity__note">
            {FAILED_DETAIL.unavailable}
          </p>
        </div>
      </div>
    );
  }

  const fieldsReadOnly = saving || isPending;
  const describe = (field: IdentityField): string => {
    const parts: string[] = [];
    if (errors[field])
      parts.push(field === "name" ? ids.nameError : ids.taglineError);
    parts.push(field === "name" ? ids.nameCount : ids.taglineCount);
    const legacy =
      isLegacyOverLimit(field, base) && !fieldChanged(field, draft, base);
    if (legacy)
      parts.push(field === "name" ? ids.nameNotice : ids.taglineNotice);
    else if (field === "name") parts.push(ids.helper);
    if (isPending) parts.push(ids.pending);
    return parts.join(" ");
  };
  const legacyFor = (field: IdentityField) =>
    isLegacyOverLimit(field, base) && !fieldChanged(field, draft, base);

  const saveDescribedBy = [
    isPending ? ids.pending : null,
    readOnly ? ids.reason : null,
    blocked ? ids.conflict : null,
  ]
    .filter((id): id is string => id !== null)
    .join(" ");

  const previewName = displayName(draft.name.trim());
  const previewTagline = displayTagline(draft.tagline.trim());

  return (
    <div className="workspace-identity">
      <p className="workspace-identity__intro">{C.intro}</p>
      {isPending && (
        <p id={ids.pending} className="workspace-identity__note">
          {pendingText(pending)}
        </p>
      )}
      <form className="workspace-identity__form" onSubmit={onSubmit} noValidate>
        <div className="workspace-identity__field">
          <label htmlFor={ids.name} className="workspace-identity__label">
            {C.nameLabel}
          </label>
          <input
            ref={nameRef}
            id={ids.name}
            type="text"
            dir="auto"
            autoComplete="off"
            spellCheck={false}
            className="workspace-identity__input"
            value={draft.name}
            readOnly={fieldsReadOnly}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describe("name")}
            onChange={(e) => edit("name", e.target.value)}
            onBlur={() => blur("name")}
          />
          {errors.name && (
            <p id={ids.nameError} className="workspace-identity__error">
              {fieldErrorText("name", errors.name)}
            </p>
          )}
          <p id={ids.nameCount} className="workspace-identity__counter">
            {counterText("name", countGraphemes(draft.name.trim()))}
          </p>
          {legacyFor("name") && (
            <p id={ids.nameNotice} className="workspace-identity__note">
              {legacyNotice("name")}
            </p>
          )}
        </div>

        <div className="workspace-identity__field">
          <label htmlFor={ids.tagline} className="workspace-identity__label">
            {C.taglineLabel}
          </label>
          <textarea
            ref={taglineRef}
            id={ids.tagline}
            rows={2}
            dir="auto"
            className="workspace-identity__input workspace-identity__input--tagline"
            value={draft.tagline}
            readOnly={fieldsReadOnly}
            aria-invalid={errors.tagline ? true : undefined}
            aria-describedby={describe("tagline")}
            onChange={(e) => edit("tagline", e.target.value)}
            onBlur={() => blur("tagline")}
          />
          {errors.tagline && (
            <p id={ids.taglineError} className="workspace-identity__error">
              {fieldErrorText("tagline", errors.tagline)}
            </p>
          )}
          <p id={ids.taglineCount} className="workspace-identity__counter">
            {counterText("tagline", countGraphemes(draft.tagline.trim()))}
          </p>
          {legacyFor("tagline") && (
            <p id={ids.taglineNotice} className="workspace-identity__note">
              {legacyNotice("tagline")}
            </p>
          )}
        </div>

        <p id={ids.helper} className="workspace-identity__note">
          {C.helper}
        </p>

        <div className="workspace-identity__location">
          <p id={ids.location} className="workspace-identity__eyebrow">
            {C.locationEyebrow}
          </p>
          <p
            className="workspace-identity__folder"
            aria-labelledby={ids.location}
          >
            <bdi>{target.folderName}</bdi>
          </p>
          <p className="workspace-identity__note">{C.duplicates}</p>
        </div>

        {conflict && (
          <div
            role="alert"
            className="workspace-identity__alert"
            aria-labelledby={ids.conflict}
          >
            <h4
              ref={conflictRef}
              id={ids.conflict}
              tabIndex={-1}
              className="workspace-identity__alert-title"
            >
              {C.conflictHeading}
            </h4>
            <p className="workspace-identity__note">
              {conflict.kind === "changed"
                ? conflictBody(conflict.disk)
                : C.otherWorkspace}
            </p>
            {conflict.kind === "changed" && (
              <div className="workspace-identity__actions">
                <button
                  type="button"
                  className="workspace-identity__action"
                  onClick={() => applySavedIdentity(conflict.disk)}
                >
                  {C.useSaved}
                </button>
                <button
                  type="button"
                  className="workspace-identity__action"
                  onClick={() => keepMyChanges(conflict.disk)}
                >
                  {C.keepMine}
                </button>
              </div>
            )}
          </div>
        )}

        {leaving ? (
          <div
            className="workspace-identity__decision"
            aria-labelledby={ids.leave}
            role="group"
          >
            <h4
              ref={leaveRef}
              id={ids.leave}
              tabIndex={-1}
              className="workspace-identity__alert-title"
            >
              {C.leaveHeading}
            </h4>
            <p className="workspace-identity__note">
              {leaveBody(displayName(base.name))}
            </p>
            <div className="workspace-identity__actions">
              <button
                type="button"
                className="workspace-identity__action workspace-identity__action--primary"
                aria-disabled={saveBlocked || undefined}
                aria-describedby={saveDescribedBy || undefined}
                onClick={() => {
                  if (!saveBlocked) void saveAndLeave(leaving);
                }}
              >
                {saving ? C.saving : C.save}
              </button>
              <button
                type="button"
                className="workspace-identity__action"
                onClick={() => discardAndLeave(leaving)}
              >
                {C.discard}
              </button>
              <button
                type="button"
                className="workspace-identity__action"
                onClick={keepEditing}
              >
                {C.keepEditing}
              </button>
            </div>
          </div>
        ) : (
          <div className="workspace-identity__actions">
            <button
              type="button"
              className="workspace-identity__action"
              onClick={onPreview}
            >
              {C.preview}
            </button>
            <button
              ref={saveRef}
              type="submit"
              className="workspace-identity__action workspace-identity__action--primary"
              aria-disabled={saveBlocked || undefined}
              aria-describedby={saveDescribedBy || undefined}
            >
              {saving ? C.saving : C.save}
            </button>
            <button
              type="button"
              className="workspace-identity__action"
              onClick={onCancel}
            >
              {C.cancel}
            </button>
          </div>
        )}
        {dirty && <p className="workspace-identity__dirty">{C.dirty}</p>}

        {readOnly && (
          <div className="workspace-identity__readonly">
            <p id={ids.reason} className="workspace-identity__note">
              {readOnlyReason}
            </p>
            <button
              type="button"
              className="workspace-identity__action"
              onClick={() =>
                /* Granting write access to a read-only folder reopens the
                   workspace, which remounts Settings and drops the draft. */
                access === "read" ? requestLeave(onReconnect) : onReconnect()
              }
            >
              {C.reconnect}
            </button>
          </div>
        )}

        <div role="status" className="workspace-identity__status">
          {saved ? C.saved : ""}
        </div>
        {failure && (
          <div role="alert" className="workspace-identity__alert">
            <p className="workspace-identity__alert-title">{C.failed}</p>
            <p className="workspace-identity__note">{FAILED_DETAIL[failure]}</p>
          </div>
        )}
      </form>

      {previewOn && (
        <section
          className="workspace-identity__preview"
          aria-label={C.previewLabel}
        >
          <p className="workspace-identity__eyebrow" aria-hidden="true">
            {C.previewLabel}
          </p>
          <MastheadPreview name={previewName} tagline={previewTagline} />
          <p className="workspace-identity__note">{C.previewFootnote}</p>
        </section>
      )}

      <p className="workspace-identity__note">{C.fallbackNote}</p>
    </div>
  );
};

/** The Settings identity section's body: the folder form, or the fixed Browser-only name (D11). */
const WorkspaceIdentityForm = (props: FormProps) => {
  if (props.kind === "browser-only") {
    return <BrowserOnly name={props.workspaceName} />;
  }
  // A folder that is not open yet (reconnect, or a first open) has nothing to edit.
  if (props.target === null) return null;
  return <FolderIdentityForm {...props} target={props.target} />;
};

export default WorkspaceIdentityForm;
