export type BlockType =
  | "h1"
  | "h2"
  | "h3"
  | "p"
  | "bullet"
  | "numbered"
  | "check"
  | "quote"
  | "code"
  | "divider"
  | "table";

export interface Block {
  id: string;
  type: BlockType;
  /** Inline HTML (b, i, u, s, a) for text blocks. */
  text: string;
  checked?: boolean;
  rows?: string[][];
  /** Tombstone flag: deleted blocks stay in the model so late ops can still resolve. */
  deleted?: boolean;
}

export interface DocumentModel {
  id: string;
  title: string;
  blocks: Block[];
  version: number;
  /** Logical (Lamport) clock of the canonical document. */
  clock: number;
  favorite: boolean;
  trashed: boolean;
  sharedBy?: string;
  workspace: string;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt?: number;
}

export type CollaboratorStatus = "online" | "idle" | "offline";
export type CollaboratorActivity = "typing" | "reviewing" | "viewing" | "away";

export interface Collaborator {
  id: string;
  name: string;
  initials: string;
  role: string;
  color: string; // css color token reference, e.g. "var(--collab-1)"
  status: CollaboratorStatus;
  activity: CollaboratorActivity;
  activeBlockId?: string | null;
  lastActive: number;
  joined: boolean;
}

export interface CommentReply {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}

export interface CommentThread {
  id: string;
  docId: string;
  blockId: string | null;
  author: string;
  text: string;
  createdAt: number;
  resolved: boolean;
  replies: CommentReply[];
}

export type SuggestionKind = "replace" | "insert" | "delete";

export interface Suggestion {
  id: string;
  docId: string;
  blockId: string;
  kind: SuggestionKind;
  original: string;
  proposed: string;
  /** for insert suggestions: block to insert after */
  afterId?: string | null;
  proposedType?: BlockType;
  author: string;
  createdAt: number;
  /** Review decisions keep history; the pending queue only shows pending items. */
  status?: "pending" | "accepted" | "rejected";
  decidedAt?: number;
  decidedBy?: string;
}

export type SnapshotKind = "edit" | "suggestion" | "merge" | "restore" | "manual";

export interface Snapshot {
  id: string;
  docId: string;
  version: number;
  summary: string;
  author: string;
  kind: SnapshotKind;
  at: number;
  clock: number;
  title: string;
  blocks: Block[];
}

export type ActivityKind = "edit" | "join" | "leave" | "comment" | "suggestion" | "merge" | "restore" | "system";

export interface ActivityEntry {
  id: string;
  docId: string | null;
  kind: ActivityKind;
  actor: string;
  message: string;
  at: number;
  simulated?: boolean;
}
