/**
 * CollabSpace merge engine — a self-written, deterministic, operation-based merge.
 *
 * Strategy (NOT a formally proven CRDT):
 *  1. Deduplicate operations by id (duplicate delivery is idempotent).
 *  2. Sort the unique ops into one total order: (lamport, clientId, id).
 *     Because the order depends only on op metadata, every arrival permutation
 *     of the same op set produces the same canonical document.
 *  3. Apply ops sequentially through a pure state-transition function.
 *  4. Two ops are concurrent when the later one's baseVersion is lower than the
 *     earlier one's lamport (the later client had not observed the earlier op).
 *  5. Merge rules:
 *     - different blocks / different table cells: both applied, no conflict
 *     - text splices on the same block: offsets are transformed against concurrent
 *       splices so non-overlapping edits are both preserved; overlapping deletes
 *       are unioned; inserts inside a concurrently-deleted range are kept
 *     - whole-value replacement / formatting / same cell: last op in total order wins,
 *       the losing value is recorded as an alternative on the conflict
 *     - delete vs edit: delete wins (tombstone); the concurrent edit is preserved
 *       as an alternative so it can be restored manually
 *     - concurrent inserts at the same anchor: RGA-style ordering, newer
 *       (higher lamport, then lower clientId) first — nothing is lost
 *
 * Known limitations: transformation assumes concurrent splices share the same base
 * text; long chains of causally-dependent remote ops across many clients are not
 * modelled with full vector clocks; inline formatting is opaque HTML.
 */
import type { Block } from "@/lib/types";
import {
  compareOps,
  deleteFromHtml,
  describeOp,
  insertIntoHtml,
  stripHtml,
  validateOperation,
  type Operation,
} from "./operations";

export type MergeEventKind =
  | "receive"
  | "duplicate"
  | "order"
  | "apply"
  | "transform"
  | "conflict"
  | "resolve"
  | "skip"
  | "converge";

export interface MergeEvent {
  seq: number;
  kind: MergeEventKind;
  opId?: string;
  clientId?: string;
  target?: string;
  conflictId?: string;
  message: string;
}

export type ConflictType =
  | "same-property"
  | "overlapping-text"
  | "delete-vs-edit"
  | "concurrent-insert"
  | "replace-vs-splice";

export interface MergeConflict {
  id: string;
  type: ConflictType;
  target: string;
  opIds: string[];
  clients: string[];
  original: string;
  proposals: { clientId: string; opId: string; value: string }[];
  rule: string;
  winner: string;
  winningValue: string;
  alternative?: string;
  explanation: string;
}

export interface MergeResult {
  blocks: Block[];
  clock: number;
  applied: Operation[];
  duplicates: string[];
  conflicts: MergeConflict[];
  events: MergeEvent[];
}

interface AppliedRecord {
  op: Operation;
  /** effective (transformed) offset for text ops */
  offset?: number;
  length?: number;
  text?: string;
  /** value before this op applied (for alternatives) */
  before: string;
}

const isEdit = (op: Operation) => op.type !== "insert_block" && op.type !== "delete_block";
const concurrent = (later: Operation, earlier: Operation) =>
  later.clientId !== earlier.clientId && later.baseVersion < earlier.lamport;

function cloneBlock(b: Block): Block {
  return { ...b, rows: b.rows ? b.rows.map((r) => [...r]) : undefined };
}

function valueOf(b: Block | undefined): string {
  if (!b) return "";
  if (b.type === "table") return JSON.stringify(b.rows ?? []);
  return b.text;
}

export function mergeOperations(base: Block[], baseClock: number, arrivals: Operation[]): MergeResult {
  const events: MergeEvent[] = [];
  let seq = 0;
  const emit = (e: Omit<MergeEvent, "seq">) => events.push({ ...e, seq: ++seq });

  // 1. receive + dedupe
  const seen = new Map<string, Operation>();
  const duplicates: string[] = [];
  for (const op of arrivals) {
    if (seen.has(op.id)) {
      duplicates.push(op.id);
      emit({ kind: "duplicate", opId: op.id, clientId: op.clientId, target: op.target, message: `Duplicate ${op.id} ignored (idempotent)` });
      continue;
    }
    seen.set(op.id, op);
    emit({ kind: "receive", opId: op.id, clientId: op.clientId, target: op.target, message: `Received ${op.id}: ${describeOp(op)}` });
  }

  // 2. total order
  const ordered = [...seen.values()].sort(compareOps);
  emit({ kind: "order", message: `Canonical order: ${ordered.map((o) => o.id).join(" → ") || "(empty)"}` });

  // 3. state
  const blocks = new Map<string, Block>();
  const baseOrder: string[] = [];
  for (const b of base) {
    blocks.set(b.id, cloneBlock(b));
    baseOrder.push(b.id);
  }
  const inserts = new Map<string | null, Operation[]>();
  const history = new Map<string, AppliedRecord[]>();
  const deletedBy = new Map<string, Operation>();
  const conflicts: MergeConflict[] = [];
  let conflictSeq = 0;
  const original = new Map<string, string>();
  for (const b of base) original.set(b.id, valueOf(b));

  const record = (target: string, rec: AppliedRecord) => {
    const list = history.get(target) ?? [];
    list.push(rec);
    history.set(target, list);
  };

  const addConflict = (c: Omit<MergeConflict, "id">) => {
    const id = `C${++conflictSeq}`;
    conflicts.push({ ...c, id });
    emit({ kind: "conflict", conflictId: id, target: c.target, opId: c.opIds[c.opIds.length - 1], message: `Conflict ${id} (${c.type}) on ${c.target}` });
    emit({ kind: "resolve", conflictId: id, target: c.target, message: `${c.rule} → winner ${c.winner}` });
    return id;
  };

  let clock = baseClock;
  for (const op of ordered) {
    clock = Math.max(clock, op.lamport);

    // 0. reject malformed operations before they can touch state
    const invalid = validateOperation(op);
    if (invalid) {
      emit({ kind: "skip", opId: op.id, clientId: op.clientId, target: op.target, message: `Rejected ${op.id}: ${invalid}` });
      continue;
    }

    const prior = history.get(op.target) ?? [];
    const concurrentPrior = prior.filter((r) => concurrent(op, r.op));

    if (op.type === "insert_block") {
      const block = cloneBlock(op.payload.block);
      blocks.set(block.id, block);
      original.set(block.id, "");
      const siblings = inserts.get(op.payload.afterId) ?? [];
      const rivals = siblings.filter((s) => concurrent(op, s) || concurrent(s, op));
      siblings.push(op);
      inserts.set(op.payload.afterId, siblings);
      record(block.id, { op, before: "" });
      emit({ kind: "apply", opId: op.id, clientId: op.clientId, target: block.id, message: `Inserted ${block.id} after ${op.payload.afterId ?? "start"}` });
      if (rivals.length) {
        const all = [...rivals, op].sort(rgaCompare);
        addConflict({
          type: "concurrent-insert",
          target: op.payload.afterId ?? "start",
          opIds: all.map((o) => o.id),
          clients: all.map((o) => o.clientId),
          original: "",
          proposals: all.map((o) => ({ clientId: o.clientId, opId: o.id, value: stripHtml((o as Extract<Operation, { type: "insert_block" }>).payload.block.text) })),
          rule: "RGA sibling order: higher lamport first, then lower clientId",
          winner: all[0].clientId,
          winningValue: all.map((o) => stripHtml((o as Extract<Operation, { type: "insert_block" }>).payload.block.text)).join(" ⟶ "),
          explanation: "Both blocks are kept. They are ordered deterministically so every client shows the same sequence.",
        });
      }
      continue;
    }

    const block = blocks.get(op.target);
    if (!block) {
      emit({ kind: "skip", opId: op.id, clientId: op.clientId, target: op.target, message: `Target ${op.target} unknown — op skipped` });
      continue;
    }

    if (op.type === "delete_block") {
      const before = valueOf(block);
      const edits = concurrentPrior.filter((r) => isEdit(r.op));
      block.deleted = true;
      deletedBy.set(block.id, op);
      record(block.id, { op, before });
      emit({ kind: "apply", opId: op.id, clientId: op.clientId, target: block.id, message: `Tombstoned ${block.id}` });
      if (edits.length) {
        addConflict({
          type: "delete-vs-edit",
          target: block.id,
          opIds: [...edits.map((e) => e.op.id), op.id],
          clients: [...edits.map((e) => e.op.clientId), op.clientId],
          original: stripHtml(original.get(block.id) ?? ""),
          proposals: [
            ...edits.map((e) => ({ clientId: e.op.clientId, opId: e.op.id, value: stripHtml(before) })),
            { clientId: op.clientId, opId: op.id, value: "(deleted)" },
          ],
          rule: "Delete wins via tombstone; concurrent edit preserved as alternative",
          winner: op.clientId,
          winningValue: "(deleted)",
          alternative: stripHtml(before),
          explanation: "The block was removed, but the edited text is kept on the conflict so it can be restored.",
        });
      }
      continue;
    }

    // edits to a tombstoned block
    if (block.deleted) {
      const del = deletedBy.get(block.id);
      const before = valueOf(block);
      const ghost = cloneBlock(block);
      applyEdit(ghost, op, op.type === "insert_text" || op.type === "delete_text" ? op.payload.offset : 0);
      if (del && concurrent(op, del)) {
        addConflict({
          type: "delete-vs-edit",
          target: block.id,
          opIds: [del.id, op.id],
          clients: [del.clientId, op.clientId],
          original: stripHtml(original.get(block.id) ?? ""),
          proposals: [
            { clientId: op.clientId, opId: op.id, value: stripHtml(valueOf(ghost)) },
            { clientId: del.clientId, opId: del.id, value: "(deleted)" },
          ],
          rule: "Delete wins via tombstone; concurrent edit preserved as alternative",
          winner: del.clientId,
          winningValue: "(deleted)",
          alternative: stripHtml(valueOf(ghost)),
          explanation: "The edit arrived for a block that was concurrently deleted. The delete is kept, the edit is preserved here.",
        });
      } else {
        emit({ kind: "skip", opId: op.id, clientId: op.clientId, target: op.target, message: `Block ${op.target} already deleted — edit dropped` });
      }
      record(block.id, { op, before });
      continue;
    }

    const before = valueOf(block);

    if (op.type === "insert_text" || op.type === "delete_text") {
      let offset = op.payload.offset;
      let length = op.type === "delete_text" ? op.payload.length : 0;
      let overlap = false;
      let replaced = false;
      for (const r of concurrentPrior) {
        if (r.op.type === "insert_text" && r.offset !== undefined && r.text !== undefined) {
          const L = r.text.length;
          if (r.offset <= offset) offset += L;
          else if (op.type === "delete_text" && r.offset < offset + length) {
            // insert landed inside our delete range: keep inserted text, truncate delete at the insert point
            length = r.offset - offset;
            overlap = true;
          }
        } else if (r.op.type === "delete_text" && r.offset !== undefined && r.length !== undefined) {
          const ds = r.offset;
          const de = r.offset + r.length;
          if (op.type === "insert_text") {
            if (de <= offset) offset -= r.length;
            else if (ds < offset) {
              offset = ds;
              overlap = true;
            }
          } else {
            const s = offset;
            const e = offset + length;
            if (de <= s) offset -= r.length;
            else if (ds >= e) {
              /* no shift */
            } else {
              overlap = true;
              const left = Math.max(0, Math.min(e, ds) - s);
              const right = Math.max(0, e - Math.max(s, de));
              offset = Math.min(s, ds);
              length = left + right;
            }
          }
        } else if (r.op.type === "update_block") {
          replaced = true;
        }
      }
      const plainLen = stripHtml(block.text).length;
      offset = Math.max(0, Math.min(offset, plainLen));
      if (op.type === "insert_text") {
        block.text = insertIntoHtml(block.text, offset, op.payload.text);
      } else {
        length = Math.max(0, Math.min(length, plainLen - offset));
        block.text = deleteFromHtml(block.text, offset, length);
      }
      record(block.id, { op, before, offset, length, text: op.type === "insert_text" ? op.payload.text : undefined });
      if (concurrentPrior.length && offset !== op.payload.offset) {
        emit({ kind: "transform", opId: op.id, clientId: op.clientId, target: block.id, message: `Offset ${op.payload.offset} → ${offset} (transformed against concurrent splices)` });
      }
      emit({ kind: "apply", opId: op.id, clientId: op.clientId, target: block.id, message: `Applied ${describeOp(op)} on ${block.id}` });
      const textRivals = concurrentPrior.filter((r) => r.op.type === "insert_text" || r.op.type === "delete_text" || r.op.type === "update_block");
      if (overlap || replaced) {
        addConflict({
          type: replaced ? "replace-vs-splice" : "overlapping-text",
          target: block.id,
          opIds: [...textRivals.map((r) => r.op.id), op.id],
          clients: [...textRivals.map((r) => r.op.clientId), op.clientId],
          original: stripHtml(original.get(block.id) ?? ""),
          proposals: [...textRivals.map((r) => ({ clientId: r.op.clientId, opId: r.op.id, value: describeOp(r.op) })), { clientId: op.clientId, opId: op.id, value: describeOp(op) }],
          rule: replaced ? "Splice re-applied on top of concurrent replacement (offset clamped)" : "Overlapping ranges: deletions unioned, inserted text kept",
          winner: "merged",
          winningValue: stripHtml(block.text),
          alternative: stripHtml(before),
          explanation: replaced
            ? "One client replaced the whole paragraph while another typed into it. The typed text is re-applied to the new paragraph."
            : "The edits touched the same characters. Nothing inserted is lost; overlapping deletions are applied once.",
        });
      } else if (textRivals.length) {
        emit({ kind: "resolve", target: block.id, opId: op.id, message: `Non-overlapping splices on ${block.id} — both preserved` });
      }
      continue;
    }

    // whole-value ops: update_block, update_format, update_cell
    if (op.type === "update_cell" && block.type !== "table") {
      emit({ kind: "skip", opId: op.id, clientId: op.clientId, target: op.target, message: `Cell edit rejected: ${op.target} is not a table` });
      continue;
    }
    applyEdit(block, op, 0);
    record(block.id, { op, before });
    emit({ kind: "apply", opId: op.id, clientId: op.clientId, target: block.id, message: `Applied ${describeOp(op)} on ${block.id}` });
    const rivals = concurrentPrior.filter((r) => sameProperty(r.op, op));
    if (rivals.length) {
      const loser = rivals[rivals.length - 1];
      const loserValue = displayValue(loser.op);
      addConflict({
        type: "same-property",
        target: block.id,
        opIds: [...rivals.map((r) => r.op.id), op.id],
        clients: [...rivals.map((r) => r.op.clientId), op.clientId],
        original: stripHtml(original.get(block.id) ?? ""),
        proposals: [...rivals.map((r) => ({ clientId: r.op.clientId, opId: r.op.id, value: displayValue(r.op) })), { clientId: op.clientId, opId: op.id, value: displayValue(op) }],
        rule: "Last writer in total order (lamport, clientId) wins; loser kept as alternative",
        winner: op.clientId,
        winningValue: displayValue(op),
        alternative: loserValue,
        explanation: `Both clients changed the same ${op.type === "update_cell" ? "table cell" : op.type === "update_format" ? "block format" : "paragraph"} without seeing each other. ${op.clientId} is later in the canonical order, so its value is shown; ${loser.op.clientId}'s value is preserved as an alternative.`,
      });
    }
  }

  // 4. linearize (RGA)
  const out: Block[] = [];
  const emitted = new Set<string>();
  const emitChildren = (anchor: string | null) => {
    const kids = (inserts.get(anchor) ?? []).slice().sort(rgaCompare);
    for (const k of kids) {
      const id = k.target;
      if (emitted.has(id)) continue;
      emitted.add(id);
      out.push(blocks.get(id)!);
      emitChildren(id);
    }
  };
  emitChildren(null);
  for (const id of baseOrder) {
    if (emitted.has(id)) continue;
    emitted.add(id);
    out.push(blocks.get(id)!);
    emitChildren(id);
  }

  emit({ kind: "converge", message: `Canonical document at clock ${clock}: ${out.filter((b) => !b.deleted).length} visible blocks, ${conflicts.length} conflict(s)` });

  return { blocks: out, clock, applied: ordered, duplicates, conflicts, events };
}

function rgaCompare(a: Operation, b: Operation): number {
  if (a.lamport !== b.lamport) return b.lamport - a.lamport;
  if (a.clientId !== b.clientId) return a.clientId < b.clientId ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

function sameProperty(a: Operation, b: Operation): boolean {
  if (a.type === "update_cell" && b.type === "update_cell") return a.payload.row === b.payload.row && a.payload.col === b.payload.col;
  if (a.type === "update_format" && b.type === "update_format") return true;
  const textish = (o: Operation) => o.type === "update_block" || o.type === "insert_text" || o.type === "delete_text";
  return b.type === "update_block" && textish(a);
}

function displayValue(op: Operation): string {
  switch (op.type) {
    case "update_block":
      return stripHtml(op.payload.text);
    case "update_format":
      return op.payload.blockType;
    case "update_cell":
      return op.payload.value;
    default:
      return describeOp(op);
  }
}

function applyEdit(block: Block, op: Operation, offset: number) {
  switch (op.type) {
    case "update_block":
      block.text = op.payload.text;
      break;
    case "update_format":
      block.type = op.payload.blockType;
      break;
    case "update_cell": {
      const rows = block.rows ?? [];
      while (rows.length <= op.payload.row) rows.push([]);
      rows[op.payload.row][op.payload.col] = op.payload.value;
      block.rows = rows;
      break;
    }
    case "insert_text":
      block.text = insertIntoHtml(block.text, offset, op.payload.text);
      break;
    case "delete_text":
      block.text = deleteFromHtml(block.text, offset, op.payload.length);
      break;
  }
}

export function visibleBlocks(blocks: Block[]): Block[] {
  return blocks.filter((b) => !b.deleted);
}

/** Fingerprint used to prove convergence across arrival orders. */
export function fingerprint(blocks: Block[]): string {
  return JSON.stringify(blocks.map((b) => [b.id, b.type, b.text, b.deleted ?? false, b.rows ?? null, b.checked ?? false]));
}
