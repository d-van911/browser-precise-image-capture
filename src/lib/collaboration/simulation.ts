/**
 * Deterministic, scripted simulated collaborators. These are client-side actors —
 * NOT real remote users. Each generated op is fed through the real merge engine.
 * A future WebSocket transport would deliver remote ops into the same entry point.
 */
import type { Block, DocumentModel } from "@/lib/types";
import { OperationFactory, stripHtml, type Operation } from "./operations";

const PHRASES = [
  " (verified)",
  " — see test suite",
  " This keeps clients consistent.",
  " Updated after review.",
  " Needs a diagram.",
  " Covered by unit tests.",
];
const REWRITES = [
  "Every operation is ordered by its Lamport timestamp and client id.",
  "Deterministic ordering means all clients converge to the same text.",
  "Losing values are never silently dropped; they become alternatives.",
  "Tombstones let late operations find the block they were meant for.",
];
const NEW_BLOCKS = [
  "Note: replay this scenario in the Merge Visualizer.",
  "Open question: how should we show alternatives inline?",
  "Action item: add a permutation test for this case.",
];

const textBlocks = (doc: DocumentModel) =>
  doc.blocks.filter((b) => !b.deleted && b.type !== "divider" && b.type !== "table" && b.type !== "code");

let idCounter = 0;
export function simBlockId(clientId: string, step: number) {
  idCounter += 1;
  return `sim-${clientId}-${step}-${idCounter}`;
}

/** A single scripted edit for one collaborator. Deterministic for a given (doc, step). */
export function scriptedEdit(doc: DocumentModel, clientId: string, step: number): Operation | null {
  const blocks = textBlocks(doc);
  if (!blocks.length) return null;
  const f = new OperationFactory(clientId, doc.clock);
  const target = blocks[(step * 3 + clientId.length) % blocks.length];
  const kind = step % 4;
  if (kind === 0 || kind === 1) {
    return f.insertText(target.id, stripHtml(target.text).length, PHRASES[step % PHRASES.length]);
  }
  if (kind === 2) {
    const nb: Block = { id: simBlockId(clientId, step), type: "p", text: NEW_BLOCKS[step % NEW_BLOCKS.length] };
    return f.insertBlock(target.id, nb);
  }
  if (target.type === "p") return f.updateFormat(target.id, "quote");
  return f.insertText(target.id, 0, "★ ");
}

/**
 * Concurrent edits: every collaborator creates an op from the SAME base clock,
 * so none has seen the others. The first two deliberately target the same block.
 */
export function concurrentEdits(doc: DocumentModel, clientIds: string[], step: number): Operation[] {
  const blocks = textBlocks(doc).filter((b) => b.type === "p" || b.type === "bullet" || b.type === "numbered");
  const pool = blocks.length ? blocks : textBlocks(doc);
  if (!pool.length || clientIds.length < 2) return [];
  const shared = pool[step % pool.length];
  const other = pool[(step + 2) % pool.length];
  return clientIds.map((cid, i) => {
    const f = new OperationFactory(cid, doc.clock);
    if (i === 0) return f.updateBlock(shared.id, REWRITES[step % REWRITES.length]);
    if (i === 1) return f.updateBlock(shared.id, REWRITES[(step + 1) % REWRITES.length]);
    if (i === 2) return f.insertText(other.id, stripHtml(other.text).length, PHRASES[(step + i) % PHRASES.length]);
    return f.insertBlock(shared.id, { id: simBlockId(cid, step), type: "p", text: NEW_BLOCKS[(step + i) % NEW_BLOCKS.length] });
  });
}
