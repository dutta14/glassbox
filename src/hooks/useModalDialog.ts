// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D12)
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let openDialogs = 0;
let restoreInert = false;
let focusOnClose: HTMLElement | null = null;

/**
 * Moves focus back to the app once the last dialog has closed. An inert
 * element cannot take focus, so a close handler that focused straight away
 * would lose it while the dialog is still mounted.
 */
export const focusAfterDialogs = (target: HTMLElement | null): void => {
  if (!target) return;
  if (openDialogs === 0) target.focus();
  else focusOnClose = target;
};

/**
 * The dialog pattern SettingsModal and ConfirmDialog use: the app behind is
 * inert, Escape is handed to the caller and Tab stays inside.
 */
export const useModalDialog = (
  dialogRef: RefObject<HTMLElement | null>,
  onEscape: () => void,
): void => {
  const onEscapeRef = useRef(onEscape);
  useLayoutEffect(() => {
    onEscapeRef.current = onEscape;
  });

  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    if (openDialogs === 0) restoreInert = !root.hasAttribute("inert");
    openDialogs += 1;
    root.setAttribute("inert", "");
    return () => {
      openDialogs -= 1;
      // One dialog can hand over to another; the app stays inert until the last closes.
      if (openDialogs === 0 && restoreInert) root.removeAttribute("inert");
      if (openDialogs === 0 && focusOnClose) {
        const target = focusOnClose;
        focusOnClose = null;
        if (target.isConnected) target.focus();
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (e.key === "Escape") {
        // An input method's candidate takes Escape first (Notes 05 D17.5).
        if (e.isComposing || e.keyCode === 229) return;
        e.stopPropagation();
        onEscapeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter((el) => !el.hasAttribute("inert"));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialogRef]);
};
