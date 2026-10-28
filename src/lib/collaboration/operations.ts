import type { Block, BlockType } from "@/lib/types";

export type OperationType =
  | "insert_block"
  | "update_block"
  | "delete_block"
  | "insert_text"
  | "delete_text"
  | "update_format"
  | "update_cell";

export interface OperationBase {
  /** Globally unique operation id, e.g. "A:3". */
  id: string;
  /** Simulated client id. */
  clientId: string;
  /** Lamport timestamp assigned by the issuing client. */
  lamport: number;
  /** Highest lamport the client had observed when it created this op (its base version). */
  baseVersion: number;
  /** Target block id. For insert_block: the new block's id. */
  target: string;
}

export type Operation =
  | (OperationBase & { type: "insert_block"; payload: { afterId: string | null; block: Block } })
  | (OperationBase & { type: "update_block"; payload: { text: string } })
  | (OperationBase & { type: "delete_block"; payload: Record<string, never> })
  | (OperationBase & { type: "insert_text"; payload: { offset: number; text: string } })
  | (OperationBase & { type: "delete_text"; payload: { offset: number; length: number } })
  | (OperationBase & { type: "update_format"; payload: { blockType: BlockType } })
  | (OperationBase & { type: "update_cell"; payload: { row: number; col: number; value: string } });

export type OpOf<T extends OperationType> = Extract<Operation, { type: T }>;

/** Total, deterministic order used by the merge engine: lamport, then clientId, then id. */
export function compareOps(a: Operation, b: Operation): number {
  if (a.lamport !== b.lamport) return a.lamport - b.lamport;
  if (a.clientId !== b.clientId) return a.clientId < b.clientId ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Client-side op factory with its own Lamport clock (one per simulated client). */
export class OperationFactory {
  private seq = 0;
  constructor(
    public readonly clientId: string,
    private clock: number,
  ) {}

  observe(remoteLamport: number) {
    this.clock = Math.max(this.clock, remoteLamport);
  }

  private base(target: string): OperationBase {
    this.clock += 1;
    this.seq += 1;
    return {
      id: `${this.clientId}:${this.clock}:${this.seq}`,
      clientId: this.clientId,
      lamport: this.clock,
      baseVersion: this.clock - 1,
      target,
    };
  }

  insertBlock(afterId: string | null, block: Block): Operation {
    return { ...this.base(block.id), type: "insert_block", payload: { afterId, block } };
  }
  updateBlock(target: string, text: string): Operation {
    return { ...this.base(target), type: "update_block", payload: { text } };
  }
  deleteBlock(target: string): Operation {
    return { ...this.base(target), type: "delete_block", payload: {} };
  }
  insertText(target: string, offset: number, text: string): Operation {
    return { ...this.base(target), type: "insert_text", payload: { offset, text } };
  }
  deleteText(target: string, offset: number, length: number): Operation {
    return { ...this.base(target), type: "delete_text", payload: { offset, length } };
  }
  updateFormat(target: string, blockType: BlockType): Operation {
    return { ...this.base(target), type: "update_format", payload: { blockType } };
  }
  updateCell(target: string, row: number, col: number, value: string): Operation {
    return { ...this.base(target), type: "update_cell", payload: { row, col, value } };
  }
}

/** Block types the engine accepts in insert_block / update_format payloads. */
export const OPERATION_BLOCK_TYPES = ["h1", "h2", "h3", "p", "bullet", "numbered", "check", "quote", "code", "divider", "table"];

/**
 * Structural validation performed by the merge engine before any application.
 * Returns an error message, or null when the operation is well-formed.
 */
export function validateOperation(op: unknown): string | null {
  if (!op || typeof op !== "object") return "not an object";
  const o = op as Partial<Operation> & { payload?: unknown };
  if (typeof o.id !== "string" || !o.id) return "missing id";
  if (typeof o.clientId !== "string" || !o.clientId) return "missing clientId";
  if (typeof o.lamport !== "number" || !Number.isFinite(o.lamport) || o.lamport < 0) return "invalid lamport";
  if (typeof o.baseVersion !== "number" || !Number.isFinite(o.baseVersion) || o.baseVersion < 0) return "invalid baseVersion";
  if (typeof o.target !== "string" || !o.target) return "missing target";
  const p = o.payload;
  if (!p || typeof p !== "object") return "missing payload";
  switch (o.type) {
    case "insert_block": {
      const b = (p as { block?: unknown }).block;
      if (!b || typeof b !== "object") return "insert_block requires a block";
      const bl = b as Partial<{ id: unknown; text: unknown; type: unknown }>;
      if (typeof bl.id !== "string" || !bl.id) return "insert_block block needs an id";
      if (typeof bl.text !== "string") return "insert_block block needs text";
      if (!OPERATION_BLOCK_TYPES.includes(bl.type as never)) return "insert_block block has an unknown type";
      return null;
    }
    case "update_block":
      return typeof (p as { text?: unknown }).text === "string" ? null : "update_block requires text";
    case "delete_block":
      return null;
    case "insert_text": {
      const pl = p as { offset?: unknown; text?: unknown };
      return typeof pl.text === "string" && typeof pl.offset === "number" && Number.isFinite(pl.offset) && pl.offset >= 0
        ? null
        : "insert_text needs a non-negative offset and text";
    }
    case "delete_text": {
      const pl = p as { offset?: unknown; length?: unknown };
      return (
        typeof pl.offset === "number" &&
        Number.isFinite(pl.offset) &&
        pl.offset >= 0 &&
        typeof pl.length === "number" &&
        Number.isInteger(pl.length) &&
        pl.length >= 0
      )
        ? null
        : "delete_text needs a non-negative offset and integer length";
    }
    case "update_format":
      return OPERATION_BLOCK_TYPES.includes((p as { blockType?: unknown }).blockType as never) ? null : "update_format has an unknown blockType";
    case "update_cell": {
      const pl = p as { row?: unknown; col?: unknown; value?: unknown };
      return typeof pl.row === "number" && Number.isInteger(pl.row) && pl.row >= 0 && typeof pl.col === "number" && Number.isInteger(pl.col) && pl.col >= 0 && typeof pl.value === "string"
        ? null
        : "update_cell needs integer row/col >= 0 and a string value";
    }
    default:
      return "unknown operation type";
  }
}

export function describeOp(op: Operation): string {
  switch (op.type) {
    case "insert_block":
      return `insert block "${stripHtml(op.payload.block.text).slice(0, 28)}" after ${op.payload.afterId ?? "start"}`;
    case "update_block":
      return `replace text → "${stripHtml(op.payload.text).slice(0, 28)}"`;
    case "delete_block":
      return `delete block ${op.target}`;
    case "insert_text":
      return `insert "${op.payload.text}" @${op.payload.offset}`;
    case "delete_text":
      return `delete ${op.payload.length} chars @${op.payload.offset}`;
    case "update_format":
      return `format → ${op.payload.blockType}`;
    case "update_cell":
      return `cell [${op.payload.row},${op.payload.col}] → "${op.payload.value}"`;
  }
}

export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

/** Map a plain-text offset into an offset inside an HTML string, skipping tags and entities. */
export function plainToHtmlOffset(html: string, plainOffset: number): number {
  let plain = 0;
  let i = 0;
  while (i < html.length) {
    if (plain >= plainOffset && html[i] !== "<") return i;
    if (html[i] === "<") {
      const close = html.indexOf(">", i);
      i = close === -1 ? html.length : close + 1;
      continue;
    }
    if (html[i] === "&") {
      const semi = html.indexOf(";", i);
      if (semi !== -1 && semi - i < 8) {
        i = semi + 1;
        plain += 1;
        continue;
      }
    }
    i += 1;
    plain += 1;
  }
  return html.length;
}

export function insertIntoHtml(html: string, plainOffset: number, text: string): string {
  const at = plainToHtmlOffset(html, plainOffset);
  return html.slice(0, at) + escapeHtml(text) + html.slice(at);
}

export function deleteFromHtml(html: string, plainOffset: number, length: number): string {
  if (length <= 0) return html;
  const start = plainToHtmlOffset(html, plainOffset);
  const end = plainToHtmlOffset(html, plainOffset + length);
  // remove only text characters between start/end, keep tags intact
  let out = html.slice(0, start);
  let i = start;
  while (i < end) {
    if (html[i] === "<") {
      const close = html.indexOf(">", i);
      out += html.slice(i, close + 1);
      i = close + 1;
    } else i += 1;
  }
  return out + html.slice(end);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
