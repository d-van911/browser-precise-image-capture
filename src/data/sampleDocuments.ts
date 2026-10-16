import type { Block, DocumentModel } from "@/lib/types";

let n = 0;
const b = (type: Block["type"], text = "", extra: Partial<Block> = {}): Block => ({ id: `s${++n}`, type, text, ...extra });

export function sampleDocuments(now: number): DocumentModel[] {
  n = 0;
  const starter: Block[] = [
    b("h1", "How CollabSpace merges concurrent edits"),
    b("p", "This document explains the <b>deterministic, operation-based merge strategy</b> behind CollabSpace. Collaborators in this demo are <i>simulated in your browser</i> — there is no server."),
    b("h2", "1. Operations, not snapshots"),
    b("p", "Every change is an operation with an id, a client id, a Lamport timestamp and the base version the client had seen."),
    b("bullet", "Insert, update and delete blocks"),
    b("bullet", "Insert and delete text at an offset"),
    b("bullet", "Change block formatting or a table cell"),
    b("h2", "2. One canonical order"),
    b("p", "Operations are deduplicated by id and sorted by <code>(lamport, clientId, id)</code>. Any arrival order of the same set yields the same document."),
    b("quote", "Determinism is the feature: every client applies the same ops in the same order."),
    b("h2", "3. Conflict rules"),
    b("numbered", "Different blocks: both edits apply."),
    b("numbered", "Text splices in one block: offsets are transformed so both survive."),
    b("numbered", "Same value rewritten: last in canonical order wins, the other is kept as an alternative."),
    b("numbered", "Delete vs edit: delete wins via tombstone, the edit is preserved."),
    b("table", "", { rows: [["Scenario", "Rule", "Data loss?"], ["Different blocks", "Apply both", "None"], ["Same paragraph rewrite", "LWW + alternative", "Recoverable"], ["Delete vs edit", "Tombstone", "Recoverable"]] }),
    b("h3", "Try it"),
    b("check", "Invite a collaborator from the header", { checked: true }),
    b("check", "Trigger concurrent edits in the Presence panel"),
    b("check", "Open the Merge Visualizer to replay the merge"),
    b("divider"),
    b("code", "score = mergeOperations(base, clock, arrivals)"),
  ];
  const sprint: Block[] = [
    b("h1", "Sprint 14 planning"),
    b("p", "Goals for the next two weeks."),
    b("check", "Finish suggestion mode polish", { checked: true }),
    b("check", "Write merge engine tests"),
    b("check", "Record demo video"),
    b("h2", "Risks"),
    b("bullet", "Presence indicators may feel noisy on small screens."),
  ];
  const research: Block[] = [
    b("h1", "Literature notes: collaborative editing"),
    b("p", "Comparing OT (Ellis & Gibbs, 1989) and CRDTs (Shapiro et al., 2011)."),
    b("quote", "Convergence, causality preservation and intention preservation."),
    b("p", "Our project uses a simpler deterministic merge with recorded alternatives."),
  ];
  const shared: Block[] = [
    b("h1", "Design review — editor toolbar"),
    b("p", "Ben shared this with you for feedback on the toolbar layout."),
    b("bullet", "Group inline formatting together"),
    b("bullet", "Keep block type selector on the left"),
  ];
  const mk = (id: string, title: string, blocks: Block[], extra: Partial<DocumentModel> = {}, ago = 0): DocumentModel => ({
    id, title, blocks, version: 1, clock: 10, favorite: false, trashed: false, workspace: "academic",
    createdAt: now - ago - 86400000, updatedAt: now - ago, lastOpenedAt: now - ago, ...extra,
  });
  return [
    mk("welcome", "How the merge engine works", starter, { favorite: true }, 0),
    mk("sprint", "Sprint 14 planning", sprint, {}, 3600000),
    mk("research", "Literature notes", research, { workspace: "personal" }, 7200000 * 5),
    mk("review", "Design review — toolbar", shared, { sharedBy: "Ben Okoro" }, 7200000),
  ];
}

export const WORKSPACES = [
  { id: "academic", name: "Mini Project" },
  { id: "personal", name: "Personal Notes" },
];
