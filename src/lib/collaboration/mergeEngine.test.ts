import { describe, expect, it } from "vitest";
import { fingerprint, mergeOperations, visibleBlocks } from "./mergeEngine";
import { arrivalOps, mergeScenarios } from "@/data/mergeScenarios";
import { stripHtml } from "./operations";

const get = (id: string) => mergeScenarios.find((s) => s.id === id)!;
const run = (id: string, order?: string[]) => {
  const s = get(id);
  const ops = order ? order.map((o) => s.ops.find((x) => x.id === o)!) : arrivalOps(s);
  return mergeOperations(s.base, s.baseClock, ops);
};
const text = (r: ReturnType<typeof run>, id: string) => stripHtml(r.blocks.find((b) => b.id === id)!.text);

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

describe("merge engine", () => {
  it("deduplicates repeated delivery", () => {
    const r = run("duplicate");
    expect(r.duplicates).toEqual(["A:11"]);
    expect(r.applied).toHaveLength(2);
    expect(r.blocks.find((b) => b.id === "b4")!.rows![1][1]).toBe("In review");
  });

  it("merges edits to different blocks without conflicts", () => {
    const r = run("different-blocks");
    expect(r.conflicts).toHaveLength(0);
    expect(text(r, "b2")).toContain("Always.");
    expect(text(r, "b3")).toContain("Lamport");
  });

  it("preserves non-overlapping splices in the same block", () => {
    const r = run("same-block-splice");
    expect(text(r, "b2")).toBe("Today, The merge engine deterministically keeps every client consistent.");
    expect(r.conflicts).toHaveLength(0);
  });

  it("resolves same-block replacements deterministically and keeps the alternative", () => {
    const r = run("same-block-replace");
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0].winner).toBe("B");
    expect(r.conflicts[0].alternative).toContain("deterministic");
    const r2 = run("same-block-replace", ["B:11", "A:11"]);
    expect(fingerprint(r2.blocks)).toBe(fingerprint(r.blocks));
  });

  it("handles delete vs edit with a tombstone and a preserved alternative", () => {
    const r = run("delete-vs-edit");
    expect(r.blocks.find((b) => b.id === "b3")!.deleted).toBe(true);
    expect(visibleBlocks(r.blocks).some((b) => b.id === "b3")).toBe(false);
    const c = r.conflicts.find((x) => x.type === "delete-vs-edit")!;
    expect(c.alternative).toContain("client ids");
  });

  it("orders concurrent inserts at the same anchor deterministically", () => {
    const a = run("same-position-insert", ["A:11", "B:11"]);
    const b = run("same-position-insert", ["B:11", "A:11"]);
    expect(fingerprint(a.blocks)).toBe(fingerprint(b.blocks));
    expect(a.blocks.map((x) => x.id).slice(0, 3)).toEqual(["b1", "nA", "nB"]);
  });

  it("converges for every arrival permutation", () => {
    for (const s of mergeScenarios) {
      const ids = [...new Set(s.arrival)];
      const prints = new Set(permutations(ids).map((p) => fingerprint(run(s.id, p).blocks)));
      expect(prints.size, s.id).toBe(1);
    }
  });

  it("applies reordered causal ops correctly", () => {
    const r = run("reordered");
    const b1 = r.blocks.find((b) => b.id === "b1")!;
    expect(b1.type).toBe("h1");
    expect(stripHtml(b1.text)).toBe("Release notes v2");
  });

  it("records conflicts in a three-way scenario", () => {
    const r = run("three-way");
    expect(text(r, "b2")).toMatch(/^C:/);
    expect(r.blocks.find((b) => b.id === "b4")!.rows![1][1]).toBe("Approved");
    expect(r.conflicts.filter((c) => c.type === "same-property").length).toBe(2);
  });
});
