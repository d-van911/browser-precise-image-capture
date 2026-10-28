/**
 * Structured JSON document import/export and block-structure validation.
 *
 * Everything that enters the app from outside the editor (persisted state,
 * snapshots, imported files) is validated here; nothing is trusted just
 * because the app previously wrote it. Imported HTML is sanitized.
 */
import type { Block, BlockType, DocumentModel } from "@/lib/types";
import { sanitizeHtml } from "./sanitize";
import { newId } from "@/lib/store-ids";

export const DOC_SCHEMA_VERSION = 1;

export const BLOCK_TYPES: BlockType[] = ["h1", "h2", "h3", "p", "bullet", "numbered", "check", "quote", "code", "divider", "table"];

export const isBlockType = (t: unknown): t is BlockType => typeof t === "string" && (BLOCK_TYPES as string[]).includes(t);

/** Validate and repair one block. Returns null when the block is unusable. */
export function sanitizeBlock(input: unknown): Block | null {
  if (!input || typeof input !== "object") return null;
  const b = input as Partial<Block>;
  if (typeof b.id !== "string" || !b.id || !isBlockType(b.type)) return null;
  if (typeof b.text !== "string") return null;
  const block: Block = { id: b.id, type: b.type, text: sanitizeHtml(b.text) };
  if (typeof b.checked === "boolean") block.checked = b.checked;
  if (b.deleted === true) block.deleted = true;
  if (b.rows !== undefined) {
    if (!Array.isArray(b.rows)) return null;
    const rows = b.rows.map((r) => (Array.isArray(r) ? r.map((c) => (typeof c === "string" ? c : String(c ?? ""))) : null));
    if (rows.some((r) => r === null)) return null;
    block.rows = rows as string[][];
  }
  return block;
}

/** Validate a whole block list. Invalid blocks are dropped, not fatal. */
export function sanitizeBlocks(input: unknown): Block[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: Block[] = [];
  for (const raw of input) {
    const b = sanitizeBlock(raw);
    if (!b || seen.has(b.id)) continue; // drop invalid and duplicate ids
    seen.add(b.id);
    out.push(b);
  }
  return out;
}

/** Round-trip an in-memory block list; null when the list cannot be repaired. */
export function validateBlocks(input: unknown): Block[] | null {
  if (!Array.isArray(input)) return null;
  return sanitizeBlocks(input);
}

export interface DocEnvelope {
  app: "collabspace";
  schema: number;
  savedAt: number;
  document: { id: string; title: string; clock: number; blocks: Block[] };
}

export function exportDocument(doc: DocumentModel): string {
  const envelope: DocEnvelope = {
    app: "collabspace",
    schema: DOC_SCHEMA_VERSION,
    savedAt: Date.now(),
    document: {
      id: doc.id,
      title: doc.title,
      clock: doc.clock,
      blocks: doc.blocks.filter((b) => !b.deleted),
    },
  };
  return JSON.stringify(envelope, null, 2);
}

export type ImportResult = { ok: true; title: string; doc: DocumentModel } | { ok: false; error: string };

/**
 * Parse an exported JSON file and build a fresh in-memory document.
 * Every block gets a new id so an import can never collide with existing ids.
 */
export function parseImport(raw: string, workspace: string, now = Date.now()): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "That file is not valid JSON." };
  }
  const env = parsed as Partial<DocEnvelope>;
  if (!env || typeof env !== "object" || env.app !== "collabspace" || env.schema !== DOC_SCHEMA_VERSION) {
    return { ok: false, error: "This file is not a CollabSpace document export." };
  }
  const d = env.document;
  if (!d || typeof d !== "object" || typeof d.title !== "string" || !Array.isArray(d.blocks)) {
    return { ok: false, error: "The document section is missing or malformed." };
  }
  const blocks = sanitizeBlocks(d.blocks);
  if (!blocks.length) return { ok: false, error: "No usable blocks were found in this file." };
  const idMap = new Map<string, string>();
  for (const b of blocks) idMap.set(b.id, newId("b"));
  const doc: DocumentModel = {
    id: newId("doc"),
    title: d.title.trim() || "Imported document",
    version: 1,
    clock: typeof d.clock === "number" && Number.isFinite(d.clock) && d.clock >= 0 ? Math.floor(d.clock) : 1,
    favorite: false,
    trashed: false,
    workspace,
    createdAt: now,
    updatedAt: now,
    blocks: blocks.map((b) => ({ ...b, id: idMap.get(b.id)! })),
  };
  return { ok: true, title: doc.title, doc };
}
