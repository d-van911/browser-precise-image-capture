import type { Block } from "@/lib/types";
import type { Operation } from "@/lib/collaboration/operations";

export interface MergeScenario {
  id: string;
  title: string;
  description: string;
  base: Block[];
  baseClock: number;
  ops: Operation[];
  /** Arrival order at the merge engine (op ids; repeats model duplicate delivery). */
  arrival: string[];
  clients: string[];
}

const base = (): Block[] => [
  { id: "b1", type: "h2", text: "Release notes" },
  { id: "b2", type: "p", text: "The merge engine keeps every client consistent." },
  { id: "b3", type: "p", text: "Operations carry logical timestamps." },
  { id: "b4", type: "table", text: "", rows: [["Owner", "Status"], ["Ava", "Draft"]] },
];

const op = <T extends Operation>(o: T) => o;

export const mergeScenarios: MergeScenario[] = [
  {
    id: "different-blocks",
    title: "Different paragraphs",
    description: "A and B edit separate blocks at the same time. Both edits are applied with no conflict.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "b2", type: "insert_text", payload: { offset: 47, text: " Always." } }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "b3", type: "update_block", payload: { text: "Operations carry Lamport timestamps and client ids." } }),
    ],
    arrival: ["B:11", "A:11"],
  },
  {
    id: "same-block-splice",
    title: "Same paragraph — typing",
    description: "Both clients type into the same paragraph at different positions. Offsets are transformed so both insertions survive.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "b2", type: "insert_text", payload: { offset: 0, text: "Today, " } }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "b2", type: "insert_text", payload: { offset: 22, text: " deterministically" } }),
    ],
    arrival: ["B:11", "A:11"],
  },
  {
    id: "same-block-replace",
    title: "Same paragraph — rewrite",
    description: "Both clients rewrite the same paragraph. The later op in canonical order wins; the other version is preserved as an alternative.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "b2", type: "update_block", payload: { text: "Merge results are deterministic for all clients." } }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "b2", type: "update_block", payload: { text: "Every client converges to one canonical document." } }),
    ],
    arrival: ["A:11", "B:11"],
  },
  {
    id: "delete-vs-edit",
    title: "Delete vs. edit",
    description: "A deletes a paragraph while B edits it. The delete wins via tombstone; B's edit is kept as a restorable alternative.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "b3", type: "delete_block", payload: {} }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "b3", type: "insert_text", payload: { offset: 36, text: " (and client ids)" } }),
    ],
    arrival: ["B:11", "A:11"],
  },
  {
    id: "same-position-insert",
    title: "Inserts at same position",
    description: "Both clients insert a new block after the heading. Both blocks are kept in a deterministic RGA order.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "nA", type: "insert_block", payload: { afterId: "b1", block: { id: "nA", type: "p", text: "Added by A: performance improvements." } } }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "nB", type: "insert_block", payload: { afterId: "b1", block: { id: "nB", type: "p", text: "Added by B: accessibility fixes." } } }),
    ],
    arrival: ["B:11", "A:11"],
  },
  {
    id: "duplicate",
    title: "Duplicate delivery",
    description: "A's operation is delivered twice by a flaky transport. Deduplication by op id makes the second delivery a no-op.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "b4", type: "update_cell", payload: { row: 1, col: 1, value: "In review" } }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "b2", type: "insert_text", payload: { offset: 0, text: "Note: " } }),
    ],
    arrival: ["A:11", "B:11", "A:11"],
  },
  {
    id: "reordered",
    title: "Out-of-order arrival",
    description: "A's two causally-ordered ops arrive after B's op and in reverse. The engine sorts by (lamport, clientId) so the result is identical to in-order delivery.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "b1", type: "update_format", payload: { blockType: "h1" } }),
      op({ id: "A:12", clientId: "A", lamport: 12, baseVersion: 11, target: "b1", type: "insert_text", payload: { offset: 13, text: " v2" } }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "b4", type: "update_cell", payload: { row: 1, col: 0, value: "Ben" } }),
    ],
    arrival: ["A:12", "B:11", "A:11"],
  },
  {
    id: "three-way",
    title: "Three-way concurrency",
    description: "A, B and C all edit concurrently: two rewrite the same paragraph, one changes a table cell, one deletes text elsewhere.",
    base: base(),
    baseClock: 10,
    clients: ["A", "B", "C"],
    ops: [
      op({ id: "A:11", clientId: "A", lamport: 11, baseVersion: 10, target: "b2", type: "update_block", payload: { text: "A: The engine guarantees convergence." } }),
      op({ id: "C:11", clientId: "C", lamport: 11, baseVersion: 10, target: "b2", type: "update_block", payload: { text: "C: The engine records every conflict." } }),
      op({ id: "B:11", clientId: "B", lamport: 11, baseVersion: 10, target: "b3", type: "delete_text", payload: { offset: 17, length: 8 } }),
      op({ id: "C:12", clientId: "C", lamport: 12, baseVersion: 11, target: "b4", type: "update_cell", payload: { row: 1, col: 1, value: "Approved" } }),
      op({ id: "B:12", clientId: "B", lamport: 12, baseVersion: 10, target: "b4", type: "update_cell", payload: { row: 1, col: 1, value: "Blocked" } }),
    ],
    arrival: ["C:12", "B:11", "A:11", "B:12", "C:11"],
  },
];

export function arrivalOps(s: MergeScenario): Operation[] {
  const byId = new Map(s.ops.map((o) => [o.id, o]));
  return s.arrival.map((id) => byId.get(id)!).filter(Boolean);
}
