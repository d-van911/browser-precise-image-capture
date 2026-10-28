import { create } from "zustand";
import type {
  ActivityEntry,
  ActivityKind,
  Block,
  BlockType,
  Collaborator,
  CommentThread,
  DocumentModel,
  Snapshot,
  SnapshotKind,
  Suggestion,
} from "@/lib/types";
import { sampleDocuments } from "@/data/sampleDocuments";
import { sampleCollaborators, CURRENT_USER } from "@/data/sampleCollaborators";
import { mergeOperations, type MergeConflict } from "@/lib/collaboration/mergeEngine";
import { OperationFactory, type Operation } from "@/lib/collaboration/operations";
import { concurrentEdits, scriptedEdit } from "@/lib/collaboration/simulation";
import { DEFAULT_WEIGHTS, redistributeWeights, type Weights } from "@/lib/recommendations/ranking";
import { loadState, saveState, clearState, STORAGE_KEY } from "@/lib/storage/localStorage";
import { sanitizeHtml } from "@/lib/sanitize";
import { validateBlocks } from "@/lib/doc-io";
import { newId } from "@/lib/store-ids";

export { newId };

export interface LiveMerge {
  id: string;
  docId: string;
  at: number;
  label: string;
  base: Block[];
  baseClock: number;
  arrival: Operation[];
  conflicts: MergeConflict[];
  clients: string[];
}

export interface FeedState {
  liked: string[];
  bookmarked: string[];
  following: string[];
  interests: Record<string, number>;
  weights: Weights;
  extraLikes: Record<string, number>;
}

export type SaveStatus = "saved" | "saving" | "unsaved" | "error";

interface PersistedState {
  docs: DocumentModel[];
  comments: CommentThread[];
  suggestions: Suggestion[];
  snapshots: Snapshot[];
  activity: ActivityEntry[];
  collaborators: Collaborator[];
  liveMerges: LiveMerge[];
  feed: FeedState;
  workspace: string;
  theme: "light" | "dark";
  simStep: number;
}

interface Store extends PersistedState {
  hydrated: boolean;
  saveStatus: SaveStatus;
  /** Set when the last storage write failed; the in-memory document is intact. */
  saveError: string | null;
  simPaused: boolean;
  /** Automatic collaborator simulation is opt-in and off by default. */
  simAuto: boolean;
  undo: Record<string, Block[][]>;
  redo: Record<string, Block[][]>;
  lastUndoPush: Record<string, number>;

  hydrate: () => void;
  resetDemo: () => void;
  setTheme: (t: "light" | "dark") => void;
  setWorkspace: (w: string) => void;
  retrySave: () => void;

  createDoc: () => string;
  renameDoc: (id: string, title: string) => void;
  duplicateDoc: (id: string) => string | null;
  toggleFavorite: (id: string) => void;
  trashDoc: (id: string) => void;
  restoreDoc: (id: string) => void;
  deleteDocForever: (id: string) => void;
  openDoc: (id: string) => void;

  updateBlock: (docId: string, blockId: string, patch: Partial<Block>, coalesce?: boolean) => void;
  insertBlock: (docId: string, afterId: string | null, type: BlockType, text?: string) => string;
  deleteBlock: (docId: string, blockId: string) => void;
  undoDoc: (docId: string) => void;
  redoDoc: (docId: string) => void;
  saveVersion: (docId: string, summary: string, kind?: SnapshotKind, author?: string) => void;
  restoreSnapshot: (snapId: string) => void;

  addComment: (docId: string, blockId: string | null, text: string) => void;
  replyComment: (threadId: string, text: string) => void;
  setCommentResolved: (threadId: string, resolved: boolean) => void;
  editComment: (threadId: string, text: string) => boolean;
  deleteComment: (threadId: string) => void;

  addSuggestion: (s: Omit<Suggestion, "id" | "createdAt" | "status">) => void;
  updateSuggestion: (id: string, proposed: string) => void;
  acceptSuggestion: (id: string) => boolean;
  rejectSuggestion: (id: string) => void;
  acceptAll: (docId: string) => void;
  rejectAll: (docId: string) => void;
  simulateSuggestion: (docId: string) => void;

  tableOp: (docId: string, blockId: string, action: "row-above" | "row-below" | "row-delete" | "col-left" | "col-right" | "col-delete", row: number, col: number) => boolean;

  setCollaborator: (id: string, patch: Partial<Collaborator>) => void;
  toggleJoin: (id: string, docId: string | null) => void;
  joinNext: (docId: string | null) => Collaborator | null;
  setSimPaused: (p: boolean) => void;
  simulateEdit: (docId: string, collaboratorId?: string) => void;
  triggerConcurrent: (docId: string) => LiveMerge | null;
  applyRemoteOps: (docId: string, ops: Operation[], label: string, snapshot: boolean) => LiveMerge | null;
  resetSimulation: () => void;
  restoreAlternative: (docId: string, blockId: string, text: string) => void;

  toggleLike: (postId: string) => void;
  toggleBookmark: (postId: string) => void;
  toggleFollow: (authorId: string) => void;
  setInterest: (topic: string, v: number) => void;
  setWeights: (w: Weights) => void;
  /** Single-slider change: redistributes the remaining weight between the other two. */
  setWeight: (key: keyof Weights, v: number) => void;

  importDoc: (doc: DocumentModel) => string;
  setSimAuto: (v: boolean) => void;


  log: (docId: string | null, kind: ActivityKind, actor: string, message: string, simulated?: boolean) => void;
}


const defaultFeed = (): FeedState => ({
  liked: [],
  bookmarked: [],
  following: ["u1", "u3"],
  interests: { programming: 0.9, technology: 0.7, education: 0.6, design: 0.3, productivity: 0.4 },
  weights: { ...DEFAULT_WEIGHTS },
  extraLikes: {},
});

function initial(now: number): PersistedState {
  const docs = sampleDocuments(now);
  return {
    docs,
    comments: [
      { id: "c1", docId: "welcome", blockId: "s4", author: "Ben Okoro", text: "Should we mention vector clocks as future work?", createdAt: now - 3600000, resolved: false, replies: [{ id: "r1", author: "Ava Patel", text: "Yes — added to Known limitations.", createdAt: now - 1800000 }] },
      { id: "c2", docId: "welcome", blockId: null, author: "Ava Patel", text: "Great overview for the viva.", createdAt: now - 7200000, resolved: true, replies: [] },
    ],
    suggestions: [
      { id: "sg1", docId: "welcome", blockId: "s10", kind: "replace", original: "Determinism is the feature: every client applies the same ops in the same order.", proposed: "Determinism is the core feature: every client applies identical ops in an identical order.", author: "Ben Okoro", createdAt: now - 1200000 },
    ],
    snapshots: docs.map((d) => ({ id: `snap-${d.id}`, docId: d.id, version: 1, summary: "Document created", author: CURRENT_USER.name, kind: "manual" as const, at: d.createdAt, clock: d.clock, title: d.title, blocks: d.blocks })),
    activity: [{ id: "a0", docId: null, kind: "system", actor: "CollabSpace", message: "Demo workspace created with sample documents", at: now }],
    collaborators: sampleCollaborators().map((c) => ({ ...c, lastActive: now - 60000 })),
    liveMerges: [],
    feed: defaultFeed(),
    workspace: "academic",
    theme: "light",
    simStep: 0,
  };
}

function isPersisted(d: unknown): d is PersistedState {
  const x = d as PersistedState;
  return !!x && Array.isArray(x.docs) && Array.isArray(x.comments) && Array.isArray(x.suggestions) && Array.isArray(x.snapshots) && Array.isArray(x.collaborators) && !!x.feed && typeof x.feed.weights === "object";
}

const clone = (bs: Block[]) => bs.map((b) => ({ ...b, rows: b.rows?.map((r) => [...r]) }));

export const useStore = create<Store>((set, get) => {
  const mutateDoc = (docId: string, fn: (d: DocumentModel) => DocumentModel) =>
    set((s) => ({ docs: s.docs.map((d) => (d.id === docId ? fn(d) : d)), saveStatus: "unsaved" }));

  const pushUndo = (docId: string, coalesce = false) => {
    const s = get();
    const doc = s.docs.find((d) => d.id === docId);
    if (!doc) return;
    const now = Date.now();
    if (coalesce && now - (s.lastUndoPush[docId] ?? 0) < 1200) return;
    const stack = [...(s.undo[docId] ?? []), clone(doc.blocks)].slice(-60);
    set({ undo: { ...s.undo, [docId]: stack }, redo: { ...s.redo, [docId]: [] }, lastUndoPush: { ...s.lastUndoPush, [docId]: now } });
  };

  const snapshot = (docId: string, summary: string, kind: SnapshotKind, author: string) => {
    const doc = get().docs.find((d) => d.id === docId);
    if (!doc) return;
    const version = doc.version + 1;
    set((s) => ({
      docs: s.docs.map((d) => (d.id === docId ? { ...d, version } : d)),
      snapshots: [...s.snapshots, { id: newId("snap"), docId, version, summary, author, kind, at: Date.now(), clock: doc.clock, title: doc.title, blocks: clone(doc.blocks) }].slice(-200),
    }));
  };

  return {
    ...initial(0),
    hydrated: false,
    saveStatus: "saved",
    saveError: null,
    simPaused: false,
    simAuto: false,
    undo: {},
    redo: {},
    lastUndoPush: {},

    hydrate: () => {
      const loaded = loadState(STORAGE_KEY, isPersisted);
      const base = loaded ?? initial(Date.now());
      // Never trust persisted content blindly: validate and repair block structure.
      const docs = base.docs.map((d) => ({ ...d, blocks: validateBlocks(d.blocks) ?? d.blocks.filter(() => false) }));
      set({ ...base, docs, hydrated: true, saveStatus: "saved" });
    },
    resetDemo: () => {
      clearState(STORAGE_KEY);
      set({ ...initial(Date.now()), undo: {}, redo: {}, saveStatus: "unsaved", theme: get().theme });
    },
    setTheme: (theme) => set({ theme, saveStatus: "unsaved" }),
    setWorkspace: (workspace) => set({ workspace, saveStatus: "unsaved" }),
    retrySave: () => set({ saveError: null, saveStatus: "unsaved" }),

    log: (docId, kind, actor, message, simulated) =>
      set((s) => ({ activity: [{ id: newId("act"), docId, kind, actor, message, at: Date.now(), simulated }, ...s.activity].slice(0, 300) })),

    createDoc: () => {
      const id = newId("doc");
      const now = Date.now();
      const doc: DocumentModel = {
        id, title: "Untitled document", version: 1, clock: 1, favorite: false, trashed: false, workspace: get().workspace,
        createdAt: now, updatedAt: now, lastOpenedAt: now,
        blocks: [{ id: newId("b"), type: "h1", text: "Untitled document" }, { id: newId("b"), type: "p", text: "" }],
      };
      set((s) => ({ docs: [doc, ...s.docs], saveStatus: "unsaved" }));
      snapshot(id, "Document created", "manual", CURRENT_USER.name);
      get().log(id, "edit", CURRENT_USER.name, "created a new document");
      return id;
    },
    renameDoc: (id, title) => mutateDoc(id, (d) => ({ ...d, title, updatedAt: Date.now() })),
    duplicateDoc: (id) => {
      const src = get().docs.find((d) => d.id === id);
      if (!src) return null;
      const nid = newId("doc");
      const now = Date.now();
      const copy: DocumentModel = { ...src, id: nid, title: `${src.title} (copy)`, favorite: false, sharedBy: undefined, version: 1, createdAt: now, updatedAt: now, lastOpenedAt: now, blocks: clone(src.blocks).filter((b) => !b.deleted).map((b) => ({ ...b, id: newId("b") })) };
      set((s) => ({ docs: [copy, ...s.docs], saveStatus: "unsaved" }));
      snapshot(nid, `Duplicated from "${src.title}"`, "manual", CURRENT_USER.name);
      get().log(nid, "edit", CURRENT_USER.name, `duplicated "${src.title}"`);
      return nid;
    },
    toggleFavorite: (id) => mutateDoc(id, (d) => ({ ...d, favorite: !d.favorite })),
    trashDoc: (id) => {
      mutateDoc(id, (d) => ({ ...d, trashed: true }));
      get().log(id, "system", CURRENT_USER.name, "moved a document to trash");
    },
    restoreDoc: (id) => mutateDoc(id, (d) => ({ ...d, trashed: false })),
    deleteDocForever: (id) =>
      set((s) => ({
        docs: s.docs.filter((d) => d.id !== id),
        comments: s.comments.filter((c) => c.docId !== id),
        suggestions: s.suggestions.filter((c) => c.docId !== id),
        snapshots: s.snapshots.filter((c) => c.docId !== id),
        saveStatus: "unsaved",
      })),
    openDoc: (id) => set((s) => ({ docs: s.docs.map((d) => (d.id === id ? { ...d, lastOpenedAt: Date.now() } : d)) })),

    updateBlock: (docId, blockId, patch, coalesce = true) => {
      pushUndo(docId, coalesce);
      // Single choke point for block HTML: sanitize before it ever enters the model.
      const safe = patch.text !== undefined ? { ...patch, text: sanitizeHtml(patch.text) } : patch;
      mutateDoc(docId, (d) => ({
        ...d,
        clock: d.clock + 1,
        updatedAt: Date.now(),
        blocks: d.blocks.map((b) => (b.id === blockId ? { ...b, ...safe } : b)),
        title: d.blocks[0]?.id === blockId && d.blocks[0].type === "h1" && safe.text !== undefined ? stripTags(safe.text) || "Untitled document" : d.title,
      }));
    },
    insertBlock: (docId, afterId, type, text = "") => {
      pushUndo(docId);
      const id = newId("b");
      const block: Block = { id, type, text: sanitizeHtml(text), ...(type === "table" ? { rows: [["Column 1", "Column 2"], ["", ""]] } : {}), ...(type === "check" ? { checked: false } : {}) };
      mutateDoc(docId, (d) => {
        const blocks = [...d.blocks];
        const idx = afterId ? blocks.findIndex((b) => b.id === afterId) : -1;
        blocks.splice(idx + 1, 0, block);
        return { ...d, blocks, clock: d.clock + 1, updatedAt: Date.now() };
      });
      return id;
    },
    deleteBlock: (docId, blockId) => {
      pushUndo(docId);
      mutateDoc(docId, (d) => ({ ...d, clock: d.clock + 1, updatedAt: Date.now(), blocks: d.blocks.map((b) => (b.id === blockId ? { ...b, deleted: true } : b)) }));
    },
    tableOp: (docId, blockId, action, row, col) => {
      const doc = get().docs.find((d) => d.id === docId);
      const block = doc?.blocks.find((b) => b.id === blockId);
      const rows = block?.rows;
      if (!rows || !rows.length || !rows[0]?.length) return false;
      const width = Math.max(...rows.map((r) => r.length));
      const widthOf = (r: string[]) => (r.length < width ? [...r, ...Array(width - r.length).fill("")] : r);
      let next: string[][] | null = null;
      if (action === "row-above" || action === "row-below") {
        if (row < 0 || row >= rows.length) return false;
        next = [...rows];
        next.splice(action === "row-above" ? row : row + 1, 0, Array(width).fill(""));
      } else if (action === "row-delete") {
        if (rows.length <= 1 || row < 0 || row >= rows.length) return false; // keep at least one row
        next = rows.filter((_, i) => i !== row);
      } else if (action === "col-left" || action === "col-right") {
        if (col < 0 || col >= width) return false;
        next = rows.map((r) => {
          const w = widthOf(r);
          const out = [...w];
          out.splice(action === "col-left" ? col : col + 1, 0, "");
          return out;
        });
      } else {
        if (width <= 1 || col < 0 || col >= width) return false; // keep at least one column
        next = rows.map((r) => widthOf(r).filter((_, i) => i !== col));
      }
      pushUndo(docId);
      mutateDoc(docId, (d) => ({ ...d, clock: d.clock + 1, updatedAt: Date.now(), blocks: d.blocks.map((b) => (b.id === blockId ? { ...b, rows: next! } : b)) }));
      get().log(docId, "edit", CURRENT_USER.name, `updated a table (${action.replace("row-", "row ").replace("col-", "column ")})`);
      return true;
    },
    undoDoc: (docId) => {
      const s = get();
      const stack = s.undo[docId] ?? [];
      const doc = s.docs.find((d) => d.id === docId);
      if (!stack.length || !doc) return;
      const prev = stack[stack.length - 1];
      set({ undo: { ...s.undo, [docId]: stack.slice(0, -1) }, redo: { ...s.redo, [docId]: [...(s.redo[docId] ?? []), clone(doc.blocks)] }, lastUndoPush: { ...s.lastUndoPush, [docId]: 0 } });
      mutateDoc(docId, (d) => ({ ...d, blocks: prev, clock: d.clock + 1 }));
    },
    redoDoc: (docId) => {
      const s = get();
      const stack = s.redo[docId] ?? [];
      const doc = s.docs.find((d) => d.id === docId);
      if (!stack.length || !doc) return;
      const next = stack[stack.length - 1];
      set({ redo: { ...s.redo, [docId]: stack.slice(0, -1) }, undo: { ...s.undo, [docId]: [...(s.undo[docId] ?? []), clone(doc.blocks)] } });
      mutateDoc(docId, (d) => ({ ...d, blocks: next, clock: d.clock + 1 }));
    },
    saveVersion: (docId, summary, kind = "manual", author = CURRENT_USER.name) => {
      snapshot(docId, summary, kind, author);
      set({ saveStatus: "unsaved" });
    },
    restoreSnapshot: (snapId) => {
      const snap = get().snapshots.find((s) => s.id === snapId);
      if (!snap) return;
      const blocks = validateBlocks(snap.blocks);
      if (!blocks) {
        get().log(snap.docId, "system", "CollabSpace", `version ${snap.version} is damaged and could not be restored`);
        return;
      }
      pushUndo(snap.docId);
      mutateDoc(snap.docId, (d) => ({ ...d, blocks: clone(blocks), title: snap.title, clock: d.clock + 1, updatedAt: Date.now() }));
      snapshot(snap.docId, `Restored version ${snap.version}`, "restore", CURRENT_USER.name);
      get().log(snap.docId, "restore", CURRENT_USER.name, `restored version ${snap.version}`);
    },

    addComment: (docId, blockId, text) => {
      set((s) => ({ comments: [...s.comments, { id: newId("c"), docId, blockId, author: CURRENT_USER.name, text, createdAt: Date.now(), resolved: false, replies: [] }], saveStatus: "unsaved" }));
      get().log(docId, "comment", CURRENT_USER.name, `commented: "${text.slice(0, 40)}"`);
    },
    replyComment: (threadId, text) =>
      set((s) => ({ comments: s.comments.map((c) => (c.id === threadId ? { ...c, replies: [...c.replies, { id: newId("r"), author: CURRENT_USER.name, text, createdAt: Date.now() }] } : c)), saveStatus: "unsaved" })),
    setCommentResolved: (threadId, resolved) => {
      const t = get().comments.find((c) => c.id === threadId);
      set((s) => ({ comments: s.comments.map((c) => (c.id === threadId ? { ...c, resolved } : c)), saveStatus: "unsaved" }));
      if (t) get().log(t.docId, "comment", CURRENT_USER.name, `${resolved ? "resolved" : "reopened"} a comment thread`);
    },
    editComment: (threadId, text) => {
      const t = get().comments.find((c) => c.id === threadId);
      if (!t || t.author !== CURRENT_USER.name) return false;
      set((s) => ({ comments: s.comments.map((c) => (c.id === threadId ? { ...c, text } : c)), saveStatus: "unsaved" }));
      get().log(t.docId, "comment", CURRENT_USER.name, "edited their comment");
      return true;
    },
    deleteComment: (threadId) => {
      const t = get().comments.find((c) => c.id === threadId);
      if (!t || t.author !== CURRENT_USER.name) return;
      set((s) => ({ comments: s.comments.filter((c) => c.id !== threadId), saveStatus: "unsaved" }));
      get().log(t.docId, "comment", CURRENT_USER.name, "deleted their comment");
    },

    addSuggestion: (sg) => {
      set((s) => ({ suggestions: [...s.suggestions, { ...sg, id: newId("sg"), createdAt: Date.now(), status: "pending" }], saveStatus: "unsaved" }));
      get().log(sg.docId, "suggestion", sg.author, `suggested ${sg.kind === "replace" ? "an edit" : sg.kind === "insert" ? "a new block" : "a deletion"}`, sg.author !== CURRENT_USER.name);
    },
    updateSuggestion: (id, proposed) => set((s) => ({ suggestions: s.suggestions.map((x) => (x.id === id && (!x.status || x.status === "pending") ? { ...x, proposed } : x)), saveStatus: "unsaved" })),
    acceptSuggestion: (id) => {
      const sg = get().suggestions.find((x) => x.id === id);
      // Guard against duplicate acceptance: a decided suggestion can never apply again.
      if (!sg || (sg.status && sg.status !== "pending")) return false;
      const doc = get().docs.find((d) => d.id === sg.docId);
      if (!doc) return false;
      const f = new OperationFactory("me", doc.clock);
      const ops: Operation[] = [];
      if (sg.kind === "replace") {
        if (!doc.blocks.some((b) => b.id === sg.blockId)) return false;
        ops.push(f.updateBlock(sg.blockId, sg.proposed));
      } else if (sg.kind === "delete") {
        if (!doc.blocks.some((b) => b.id === sg.blockId)) return false;
        ops.push(f.deleteBlock(sg.blockId));
      } else {
        const newIdB = doc.blocks.some((b) => b.id === sg.blockId) ? newId("b") : sg.blockId;
        ops.push(f.insertBlock(sg.afterId ?? null, { id: newIdB, type: sg.proposedType ?? "p", text: sg.proposed }));
      }
      // Route through the merge engine so operation history, versions and activity stay consistent.
      const lm = get().applyRemoteOps(sg.docId, ops, `Accepted suggestion from ${sg.author}`, false);
      if (!lm) return false;
      set((s) => ({ suggestions: s.suggestions.map((x) => (x.id === id ? { ...x, status: "accepted", decidedAt: Date.now(), decidedBy: CURRENT_USER.name } : x)) }));
      snapshot(sg.docId, `Accepted suggestion from ${sg.author}`, "suggestion", CURRENT_USER.name);
      get().log(sg.docId, "suggestion", CURRENT_USER.name, `accepted ${sg.author}'s suggestion`);
      return true;
    },
    rejectSuggestion: (id) => {
      const sg = get().suggestions.find((x) => x.id === id);
      if (!sg || (sg.status && sg.status !== "pending")) return;
      set((s) => ({ suggestions: s.suggestions.map((x) => (x.id === id ? { ...x, status: "rejected", decidedAt: Date.now(), decidedBy: CURRENT_USER.name } : x)), saveStatus: "unsaved" }));
      get().log(sg.docId, "suggestion", CURRENT_USER.name, `rejected ${sg.author}'s suggestion`);
    },
    acceptAll: (docId) => get().suggestions.filter((s) => s.docId === docId && (!s.status || s.status === "pending")).forEach((s) => get().acceptSuggestion(s.id)),
    rejectAll: (docId) => get().suggestions.filter((s) => s.docId === docId && (!s.status || s.status === "pending")).forEach((s) => get().rejectSuggestion(s.id)),
    simulateSuggestion: (docId) => {
      const s = get();
      const doc = s.docs.find((d) => d.id === docId);
      const author = s.collaborators.find((c) => c.joined && c.status !== "offline") ?? s.collaborators[1];
      const target = doc?.blocks.find((b) => !b.deleted && b.type === "p" && b.text.length > 10 && !s.suggestions.some((x) => x.blockId === b.id));
      if (!doc || !target) return;
      const proposed = target.text.replace(/\.?$/, "") + ", as verified in the test suite.";
      get().addSuggestion({ docId, blockId: target.id, kind: "replace", original: target.text, proposed, author: author.name });
    },

    setCollaborator: (id, patch) => set((s) => ({ collaborators: s.collaborators.map((c) => (c.id === id ? { ...c, ...patch } : c)) })),
    toggleJoin: (id, docId) => {
      const c = get().collaborators.find((x) => x.id === id);
      if (!c) return;
      const joined = !c.joined;
      get().setCollaborator(id, { joined, status: joined ? "online" : "offline", activity: joined ? "viewing" : "away", activeBlockId: null, lastActive: Date.now() });
      set({ saveStatus: "unsaved" });
      get().log(docId, joined ? "join" : "leave", c.name, joined ? "joined the document (simulated)" : "left the document (simulated)", true);
    },
    joinNext: (docId) => {
      const next = get().collaborators.find((c) => !c.joined);
      if (!next) return null;
      get().toggleJoin(next.id, docId);
      return next;
    },
    setSimPaused: (simPaused) => set({ simPaused }),

    applyRemoteOps: (docId, ops, label, withSnapshot) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc || !ops.length) return null;
      const result = mergeOperations(doc.blocks, doc.clock, ops);
      pushUndo(docId);
      mutateDoc(docId, (d) => ({ ...d, blocks: result.blocks, clock: result.clock, updatedAt: Date.now() }));
      const clients = [...new Set(ops.map((o) => o.clientId))];
      const lm: LiveMerge = { id: newId("merge"), docId, at: Date.now(), label, base: clone(doc.blocks), baseClock: doc.clock, arrival: ops, conflicts: result.conflicts, clients };
      set((s) => ({ liveMerges: [lm, ...s.liveMerges].slice(0, 20) }));
      if (withSnapshot) snapshot(docId, `${label}: ${ops.length} ops, ${result.conflicts.length} conflict(s)`, "merge", "Merge engine");
      return lm;
    },
    simulateEdit: (docId, collaboratorId) => {
      const s = get();
      const doc = s.docs.find((d) => d.id === docId);
      const active = s.collaborators.filter((c) => c.joined && c.status !== "offline");
      const c = collaboratorId ? s.collaborators.find((x) => x.id === collaboratorId) : active[s.simStep % Math.max(1, active.length)];
      if (!doc || !c) return;
      const op = scriptedEdit(doc, c.id, s.simStep);
      set({ simStep: s.simStep + 1 });
      if (!op) return;
      get().applyRemoteOps(docId, [op], `Edit by ${c.name}`, false);
      get().setCollaborator(c.id, { activity: "viewing", activeBlockId: op.type === "insert_block" ? op.target : op.target, lastActive: Date.now(), status: "online" });
      get().log(docId, "edit", c.name, `${opVerb(op)} (simulated)`, true);
    },
    triggerConcurrent: (docId) => {
      const s = get();
      const doc = s.docs.find((d) => d.id === docId);
      const active = s.collaborators.filter((c) => c.joined && c.status !== "offline").slice(0, 3);
      if (!doc || active.length < 2) return null;
      const ops = concurrentEdits(doc, active.map((c) => c.id), s.simStep);
      set({ simStep: s.simStep + 1 });
      // deliver in a shuffled-but-deterministic order to show order independence
      const arrival = [...ops].reverse();
      const lm = get().applyRemoteOps(docId, arrival, `Concurrent edit by ${active.map((c) => c.name.split(" ")[0]).join(", ")}`, true);
      if (lm) get().log(docId, "merge", "Merge engine", `merged ${ops.length} concurrent ops, ${lm.conflicts.length} conflict(s) recorded`, true);
      return lm;
    },
    resetSimulation: () => {
      const now = Date.now();
      set({ collaborators: sampleCollaborators().map((c) => ({ ...c, lastActive: now })), simStep: 0, simPaused: false, saveStatus: "unsaved" });
      get().log(null, "system", "CollabSpace", "simulation reset");
    },
    restoreAlternative: (docId, blockId, text) => {
      const doc = get().docs.find((d) => d.id === docId);
      if (!doc) return;
      const f = new OperationFactory("me", doc.clock);
      const target = doc.blocks.find((b) => b.id === blockId);
      if (target?.deleted) {
        pushUndo(docId);
        mutateDoc(docId, (d) => ({ ...d, clock: d.clock + 1, blocks: d.blocks.map((b) => (b.id === blockId ? { ...b, deleted: false, text } : b)) }));
      } else {
        get().applyRemoteOps(docId, [f.updateBlock(blockId, text)], "Restored alternative", false);
      }
      get().log(docId, "merge", CURRENT_USER.name, "restored a preserved alternative");
    },

    toggleLike: (postId) => set((s) => ({ feed: { ...s.feed, liked: toggle(s.feed.liked, postId) }, saveStatus: "unsaved" })),
    toggleBookmark: (postId) => set((s) => ({ feed: { ...s.feed, bookmarked: toggle(s.feed.bookmarked, postId) }, saveStatus: "unsaved" })),
    toggleFollow: (authorId) => set((s) => ({ feed: { ...s.feed, following: toggle(s.feed.following, authorId) }, saveStatus: "unsaved" })),
    setInterest: (topic, v) => set((s) => ({ feed: { ...s.feed, interests: { ...s.feed.interests, [topic]: v } }, saveStatus: "unsaved" })),
    setWeights: (weights) => set((s) => ({ feed: { ...s.feed, weights }, saveStatus: "unsaved" })),
    setWeight: (key, v) => set((s) => ({ feed: { ...s.feed, weights: redistributeWeights(s.feed.weights, key, v) }, saveStatus: "unsaved" })),

    importDoc: (doc) => {
      set((s) => ({ docs: [doc, ...s.docs], saveStatus: "unsaved" }));
      snapshot(doc.id, "Imported document", "manual", CURRENT_USER.name);
      get().log(doc.id, "edit", CURRENT_USER.name, `imported "${doc.title}" from a JSON file`);
      return doc.id;
    },
    setSimAuto: (simAuto) => set({ simAuto, simPaused: simAuto ? get().simPaused : false }),
  };
});

function toggle(xs: string[], x: string) {
  return xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];
}
function stripTags(s: string) {
  return s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
}
function opVerb(op: Operation) {
  switch (op.type) {
    case "insert_block": return "added a block";
    case "insert_text": return "typed into a block";
    case "update_format": return "changed block formatting";
    case "update_block": return "rewrote a paragraph";
    default: return "edited the document";
  }
}

/** Persistence: debounced write of persisted slices; drives the save indicator honestly. */
let timer: ReturnType<typeof setTimeout> | null = null;
let autoSnapTimer: ReturnType<typeof setTimeout> | null = null;

function performSave() {
  useStore.setState({ saveStatus: "saving" });
  const st = useStore.getState();
  const data: PersistedState = {
    docs: st.docs, comments: st.comments, suggestions: st.suggestions, snapshots: st.snapshots, activity: st.activity,
    collaborators: st.collaborators, liveMerges: st.liveMerges, feed: st.feed, workspace: st.workspace, theme: st.theme, simStep: st.simStep,
  };
  const ok = saveState(STORAGE_KEY, data);
  if (ok) {
    setTimeout(() => {
      if (useStore.getState().saveStatus === "saving") useStore.setState({ saveStatus: "saved" });
    }, 250);
  } else {
    // Never report success after a failed write. In-memory content is untouched.
    useStore.setState({ saveStatus: "error", saveError: "Saving to this browser failed — storage may be full or blocked. Your edits are still here." });
  }
}

/** Write immediately if a debounced save is still pending (navigation / tab close). */
function flushPendingSave() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (useStore.getState().saveStatus === "unsaved") performSave();
}

export function startPersistence() {
  const onPageHide = () => flushPendingSave();
  const onVisibility = () => {
    if (document.visibilityState === "hidden") flushPendingSave();
  };
  window.addEventListener("pagehide", onPageHide);
  document.addEventListener("visibilitychange", onVisibility);
  const unsubscribe = useStore.subscribe((s) => {
    if (!s.hydrated) return;
    if (s.saveStatus !== "unsaved") return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      performSave();
    }, 700);
  });
  return () => {
    unsubscribe();
    window.removeEventListener("pagehide", onPageHide);
    document.removeEventListener("visibilitychange", onVisibility);
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/** Auto-snapshot local edits after a quiet period so version history captures them. */
export function scheduleEditSnapshot(docId: string) {
  if (autoSnapTimer) clearTimeout(autoSnapTimer);
  autoSnapTimer = setTimeout(() => {
    const st = useStore.getState();
    const doc = st.docs.find((d) => d.id === docId);
    const last = [...st.snapshots].reverse().find((s) => s.docId === docId);
    if (doc && last && JSON.stringify(last.blocks) !== JSON.stringify(doc.blocks)) {
      st.saveVersion(docId, "Edited by You", "edit");
    }
  }, 5000);
}
