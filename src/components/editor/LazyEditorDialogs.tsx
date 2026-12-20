// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D18)
import { lazy } from "react";

/* Only ever needed once someone saves, renames, leaves or reviews, so it stays
   out of the first load. A file of its own so the hook module exports no
   component. */
export const LazyEditorDialogs = lazy(() => import("./EditorDialogs"));
