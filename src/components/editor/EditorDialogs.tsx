// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D7, D8, D12, D15, D17.5)
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { COPY } from "../../engine/copy";
import { EDITOR_COPY } from "../../engine/editorCopy";
import { suggestAlternative, validateFileName } from "../../editor/fileName";
import { isMacPlatform, shortcutList } from "../../editor/shortcuts";
import { useModalDialog } from "../../hooks/useModalDialog";
import "../../styles/ConfirmDialog.css";
import "../../styles/EditorDialogs.css";

/** What a name dialog's submit came back with; null closes the dialog. */
export type NameSubmitResult = { exists: string } | { error: string } | null;

export type EditorDialogState =
  | {
      kind: "save";
      id: string;
      suggested: string;
      taken: readonly string[];
    }
  | { kind: "rename"; id: string; current: string; taken: readonly string[] }
  | { kind: "leave"; id: string; name: string | null }
  | { kind: "reload"; id: string }
  | { kind: "review"; id: string; disk: string | null; yours: string }
  | { kind: "shortcuts" };

export interface EditorDialogsProps {
  dialog: EditorDialogState;
  onClose: () => void;
  /** Save and Rename: the validated name. */
  onSubmitName: (name: string) => Promise<NameSubmitResult>;
  onLeaveSave: () => void;
  onLeaveKeepDraft: () => void;
  onReloadKeepDraft: () => void;
  onReloadWithoutDraft: () => void;
}

interface FrameProps {
  title: string;
  description?: ReactNode;
  onCancel: () => void;
  /** Leave and reload ask, so they are alert dialogs. */
  alert?: boolean;
  wide?: boolean;
  children: ReactNode;
}

/* The app's dialog pattern (useModalDialog): the app behind goes inert, Tab
   stays inside, Escape cancels unless an input method is composing. */
const Frame = ({
  title,
  description,
  onCancel,
  alert = false,
  wide = false,
  children,
}: FrameProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  useModalDialog(ref, onCancel);
  return createPortal(
    <div
      className="confirm-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={ref}
        role={alert ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={`confirm-dialog editor-dialog${wide ? " editor-dialog--wide" : ""}`}
      >
        <h2 id={titleId} className="confirm-dialog__title">
          {title}
        </h2>
        {description && (
          <div id={descId} className="confirm-dialog__desc">
            {description}
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
};

const Button = ({
  primary = false,
  onClick,
  type = "button",
  buttonRef,
  children,
}: {
  primary?: boolean;
  onClick?: () => void;
  type?: "button" | "submit";
  buttonRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) => (
  <button
    ref={buttonRef}
    type={type}
    className={`confirm-dialog__button${primary ? " confirm-dialog__button--confirm" : " confirm-dialog__button--cancel"}`}
    onClick={onClick}
  >
    {children}
  </button>
);

/* Save document and Rename file share the field, its rules and the
   never-overwrite answer (D7.4, D7.6, D8.2). */
const NameDialog = ({
  title,
  initial,
  taken,
  submitLabel,
  showFolder,
  note,
  onSubmit,
  onCancel,
}: {
  title: string;
  initial: string;
  taken: readonly string[];
  submitLabel: string;
  showFolder: boolean;
  note?: string;
  onSubmit: (name: string) => Promise<NameSubmitResult>;
  onCancel: () => void;
}) => {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [exists, setExists] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const errorId = useId();

  // The base name selected, so typing replaces it and keeps ".md".
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.focus();
    const dot = initial.toLowerCase().endsWith(".md")
      ? initial.length - 3
      : initial.length;
    field.setSelectionRange(0, dot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (name: string) => {
    if (busy) return;
    const check = validateFileName(name);
    if (!check.ok) {
      setExists(null);
      setError(check.error);
      fieldRef.current?.focus();
      return;
    }
    setBusy(true);
    const result = await onSubmit(check.name);
    setBusy(false);
    if (result === null) return;
    if ("exists" in result) {
      setError(null);
      setExists(result.exists);
    } else {
      setExists(null);
      setError(result.error);
    }
    fieldRef.current?.focus();
  };

  const onFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(value);
  };

  const suggestion =
    exists !== null ? suggestAlternative(exists, [...taken, exists]) : null;
  const message =
    error ?? (exists !== null ? EDITOR_COPY.exists(exists) : null);

  return (
    <Frame title={title} onCancel={onCancel}>
      <form className="editor-dialog__form" onSubmit={onFormSubmit} noValidate>
        <label htmlFor={fieldId} className="editor-dialog__label">
          {EDITOR_COPY.fileName}
        </label>
        <input
          ref={fieldRef}
          id={fieldId}
          className="editor-dialog__field"
          type="text"
          value={value}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={message !== null || undefined}
          aria-describedby={message !== null ? errorId : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
            setExists(null);
          }}
        />
        {message !== null && (
          <p id={errorId} className="editor-dialog__error">
            {message}
          </p>
        )}
        {showFolder && (
          <p className="editor-dialog__folder">
            <span className="editor-dialog__label">{EDITOR_COPY.folder}</span>{" "}
            <span>{EDITOR_COPY.folderName}</span>
          </p>
        )}
        {note && <p className="confirm-dialog__desc">{note}</p>}
        <div className="confirm-dialog__actions">
          <Button onClick={onCancel}>{EDITOR_COPY.cancel}</Button>
          {suggestion !== null && (
            <Button
              onClick={() => {
                setValue(suggestion);
                void submit(suggestion);
              }}
            >
              {EDITOR_COPY.suggestionLabel(suggestion)}
            </Button>
          )}
          <Button primary type="submit">
            {submitLabel}
          </Button>
        </div>
      </form>
    </Frame>
  );
};

/* Cancel is the default focus: leaving and reloading are the moments a stray
   Enter must not decide. */
const AskDialog = ({
  title,
  description,
  actions,
  onCancel,
}: {
  title: string;
  description?: string;
  actions: { label: string; onClick: () => void; primary?: boolean }[];
  onCancel: () => void;
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    cancelRef.current?.focus();
  }, []);
  return (
    <Frame title={title} description={description} onCancel={onCancel} alert>
      <div className="confirm-dialog__actions editor-dialog__actions">
        <Button buttonRef={cancelRef} onClick={onCancel}>
          {EDITOR_COPY.cancel}
        </Button>
        {actions.map((a) => (
          <Button key={a.label} primary={a.primary} onClick={a.onClick}>
            {a.label}
          </Button>
        ))}
      </div>
    </Frame>
  );
};

const CloseOnly = ({
  title,
  wide,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    closeRef.current?.focus();
  }, []);
  return (
    <Frame title={title} onCancel={onClose} wide={wide}>
      {children}
      <div className="confirm-dialog__actions">
        <Button buttonRef={closeRef} onClick={onClose}>
          {EDITOR_COPY.close}
        </Button>
      </div>
    </Frame>
  );
};

const EditorDialogs = ({
  dialog,
  onClose,
  onSubmitName,
  onLeaveSave,
  onLeaveKeepDraft,
  onReloadKeepDraft,
  onReloadWithoutDraft,
}: EditorDialogsProps) => {
  switch (dialog.kind) {
    case "save":
      return (
        <NameDialog
          title={EDITOR_COPY.saveDialog}
          initial={dialog.suggested}
          taken={dialog.taken}
          submitLabel={COPY.editor.save}
          showFolder
          onSubmit={onSubmitName}
          onCancel={onClose}
        />
      );
    case "rename":
      return (
        <NameDialog
          title={EDITOR_COPY.renameDialog}
          initial={dialog.current}
          taken={dialog.taken}
          submitLabel={EDITOR_COPY.rename}
          showFolder={false}
          note={EDITOR_COPY.renameLinks}
          onSubmit={onSubmitName}
          onCancel={onClose}
        />
      );
    case "leave":
      return (
        <AskDialog
          title={EDITOR_COPY.leaveTitle(dialog.name)}
          description={EDITOR_COPY.leaveBody}
          onCancel={onClose}
          actions={[
            { label: EDITOR_COPY.leaveKeepDraft, onClick: onLeaveKeepDraft },
            { label: COPY.editor.save, onClick: onLeaveSave, primary: true },
          ]}
        />
      );
    case "reload":
      return (
        <AskDialog
          title={EDITOR_COPY.reloadConfirm}
          onCancel={onClose}
          actions={[
            {
              label: EDITOR_COPY.reloadWithoutDraft,
              onClick: onReloadWithoutDraft,
            },
            {
              label: EDITOR_COPY.reloadKeepDraft,
              onClick: onReloadKeepDraft,
              primary: true,
            },
          ]}
        />
      );
    case "review":
      return (
        <CloseOnly title={COPY.editor.reviewVersions} wide onClose={onClose}>
          <div className="editor-review">
            <section
              className="editor-review__side"
              aria-label={EDITOR_COPY.reviewOnDisk}
            >
              <h3 className="editor-review__label">
                {EDITOR_COPY.reviewOnDisk}
              </h3>
              <pre className="editor-review__text" tabIndex={0}>
                {dialog.disk ?? ""}
              </pre>
            </section>
            <section
              className="editor-review__side"
              aria-label={EDITOR_COPY.reviewYours}
            >
              <h3 className="editor-review__label">
                {EDITOR_COPY.reviewYours}
              </h3>
              <pre className="editor-review__text" tabIndex={0}>
                {dialog.yours}
              </pre>
            </section>
          </div>
        </CloseOnly>
      );
    case "shortcuts":
      return (
        <CloseOnly title={COPY.editor.shortcuts} onClose={onClose}>
          <dl className="editor-shortcuts">
            {shortcutList(isMacPlatform()).map((s) => (
              <div key={s.action} className="editor-shortcuts__row">
                <dt>
                  <kbd>{s.keys}</kbd>
                </dt>
                <dd>{s.action}</dd>
              </div>
            ))}
          </dl>
        </CloseOnly>
      );
  }
};

export default EditorDialogs;
