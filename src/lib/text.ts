import type { Block } from "@/lib/types";

/** Minimal entity decoding + tag removal for plain-text extraction (for counting). */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/**
 * Word count for a chunk of (possibly HTML) text.
 * Empty or whitespace-only text counts as zero words — never one phantom word.
 */
export function countWords(text: string): number {
  if (typeof text !== "string") return 0;
  const words = plainText(text).match(/[^\s]+/g);
  return words ? words.length : 0;
}

/** Document-level count from meaningful text: block text plus every table cell. */
export function documentWords(blocks: Block[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.deleted) continue;
    n += countWords(b.text);
    if (b.rows) for (const row of b.rows) n += countWords(row.join(" "));
  }
  return n;
}
