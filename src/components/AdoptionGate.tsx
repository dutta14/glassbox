// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 6)
import { useAdoptionSession } from "../hooks/useAdoptionSession";
import type { WorkspaceGate } from "../hooks/useStorageBackend";
import { AdoptionReview } from "./AdoptionReview";

interface AdoptionGateProps {
  gate: Extract<WorkspaceGate, { kind: "adoption" }>;
  onOpen: (workspaceId: string) => void;
  onCancel: () => void;
  onRediscover: () => void;
}

/* Joins the adoption flow to the review screen. A separate component so the
   flow's state lives exactly as long as the screen does: a different folder
   is a different gate, and starts clean. */
export const AdoptionGate = ({
  gate,
  onOpen,
  onCancel,
  onRediscover,
}: AdoptionGateProps) => {
  const { props } = useAdoptionSession(gate, {
    onOpen,
    onCancel,
    onRediscover,
  });
  return <AdoptionReview {...props} />;
};
