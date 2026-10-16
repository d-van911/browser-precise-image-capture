import { describe, expect, it, beforeEach } from "vitest";
import { normalizeWeights, rankPosts, recencyScore, type AffinityProfile, type Post } from "./ranking";
import { loadState, saveState, STORAGE_KEY } from "@/lib/storage/localStorage";

const profile: AffinityProfile = { interests: { tech: 1 }, following: [], likedIds: [], bookmarkedIds: [] };
const mk = (id: string, o: Partial<Post> = {}): Post => ({ id, authorId: "u", topic: "misc", text: "", ageHours: 10, likes: 10, comments: 1, shares: 1, ...o });

describe("ranking", () => {
  it("uses exponential decay with a 24h half-life", () => {
    expect(recencyScore(0)).toBe(1);
    expect(recencyScore(24)).toBeCloseTo(0.5);
  });

  it("normalises weights to sum to 1", () => {
    const w = normalizeWeights({ recency: 2, engagement: 1, affinity: 1 });
    expect(w.recency + w.engagement + w.affinity).toBeCloseTo(1);
    expect(w.recency).toBeCloseTo(0.5);
  });

  it("recalculates order when weights change", () => {
    const posts = [mk("old-viral", { ageHours: 72, likes: 5000 }), mk("fresh", { ageHours: 0, likes: 1, comments: 0, shares: 0 })];
    expect(rankPosts(posts, { recency: 1, engagement: 0, affinity: 0 }, profile)[0].post.id).toBe("fresh");
    expect(rankPosts(posts, { recency: 0, engagement: 1, affinity: 0 }, profile)[0].post.id).toBe("old-viral");
  });

  it("breaks ties stably by id", () => {
    const posts = [mk("c"), mk("a"), mk("b")];
    expect(rankPosts(posts, { recency: 1, engagement: 1, affinity: 1 }, profile).map((r) => r.post.id)).toEqual(["a", "b", "c"]);
  });

  it("boosts posts matching interests", () => {
    const posts = [mk("x"), mk("y", { topic: "tech" })];
    expect(rankPosts(posts, { recency: 0, engagement: 0, affinity: 1 }, profile)[0].post.id).toBe("y");
  });
});

describe("storage", () => {
  beforeEach(() => localStorage.clear());
  const isObj = (d: unknown): d is { n: number } => typeof d === "object" && d !== null && typeof (d as { n: unknown }).n === "number";

  it("round-trips data", () => {
    saveState(STORAGE_KEY, { n: 3 });
    expect(loadState(STORAGE_KEY, isObj)).toEqual({ n: 3 });
  });

  it("recovers from invalid JSON or wrong shape", () => {
    localStorage.setItem(STORAGE_KEY, "{not json");
    expect(loadState(STORAGE_KEY, isObj)).toBeNull();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, data: { n: "x" } }));
    expect(loadState(STORAGE_KEY, isObj)).toBeNull();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 99, data: { n: 1 } }));
    expect(loadState(STORAGE_KEY, isObj)).toBeNull();
  });
});
