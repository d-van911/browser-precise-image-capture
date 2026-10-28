/**
 * Transparent weighted ranking: score = wR·recency + wE·engagement + wA·affinity
 * All components are normalised to 0–1. Weights are normalised to sum to 1.
 * This is NOT a trained model — every number is locally computed and explainable.
 */
export interface Post {
  id: string;
  authorId: string;
  topic: string;
  text: string;
  ageHours: number;
  likes: number;
  comments: number;
  shares: number;
}

export interface Weights {
  recency: number;
  engagement: number;
  affinity: number;
}

export interface AffinityProfile {
  interests: Record<string, number>; // topic -> 0..1
  following: string[];
  likedIds: string[];
  bookmarkedIds: string[];
}

export interface ScoreBreakdown {
  postId: string;
  recency: number;
  engagement: number;
  affinity: number;
  weights: Weights;
  contributions: Weights;
  score: number;
}

export const DEFAULT_WEIGHTS: Weights = { recency: 0.35, engagement: 0.3, affinity: 0.35 };
export const HALF_LIFE_HOURS = 24;
const WEIGHT_KEYS = ["recency", "engagement", "affinity"] as const;

/**
 * Single-slider weight model: moving one slider redistributes the remaining
 * weight proportionally between the other two signals, so the three weights
 * always total 1. Handles the all-zero case without division by zero.
 */
export function redistributeWeights(w: Weights, key: keyof Weights, value: number): Weights {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const [a, b] = WEIGHT_KEYS.filter((k) => k !== key);
  const restSum = w[a] + w[b];
  const remaining = 1 - v;
  const share = restSum > 0 ? remaining * (w[a] / restSum) : remaining / 2;
  return { ...w, [key]: v, [a]: share, [b]: remaining - share } as Weights;
}

export function normalizeWeights(w: Weights): Weights {
  const sum = w.recency + w.engagement + w.affinity;
  if (sum <= 0) return { recency: 1 / 3, engagement: 1 / 3, affinity: 1 / 3 };
  return { recency: w.recency / sum, engagement: w.engagement / sum, affinity: w.affinity / sum };
}

/** Exponential decay: 1 at age 0, 0.5 at one half-life. */
export function recencyScore(ageHours: number, halfLife = HALF_LIFE_HOURS): number {
  return Math.exp((-Math.LN2 * Math.max(0, ageHours)) / halfLife);
}

export function rawEngagement(p: Post): number {
  return p.likes + 2 * p.comments + 3 * p.shares;
}

/** Log-scaled and normalised against the max in the candidate set, so one viral post can't dominate. */
export function engagementScore(p: Post, maxRaw: number): number {
  if (maxRaw <= 0) return 0;
  return Math.log1p(rawEngagement(p)) / Math.log1p(maxRaw);
}

export function affinityScore(p: Post, profile: AffinityProfile, posts: Post[]): number {
  const interest = profile.interests[p.topic] ?? 0;
  const follows = profile.following.includes(p.authorId) ? 1 : 0;
  const interacted = new Set([...profile.likedIds, ...profile.bookmarkedIds]);
  const interactedPosts = posts.filter((x) => interacted.has(x.id));
  const history = interactedPosts.length
    ? interactedPosts.filter((x) => x.topic === p.topic || x.authorId === p.authorId).length / interactedPosts.length
    : 0;
  return 0.6 * interest + 0.25 * follows + 0.15 * history;
}

export function scorePosts(posts: Post[], weights: Weights, profile: AffinityProfile): ScoreBreakdown[] {
  const w = normalizeWeights(weights);
  const maxRaw = Math.max(0, ...posts.map(rawEngagement));
  return posts.map((p) => {
    const recency = recencyScore(p.ageHours);
    const engagement = engagementScore(p, maxRaw);
    const affinity = affinityScore(p, profile, posts);
    const contributions = { recency: w.recency * recency, engagement: w.engagement * engagement, affinity: w.affinity * affinity };
    return { postId: p.id, recency, engagement, affinity, weights: w, contributions, score: contributions.recency + contributions.engagement + contributions.affinity };
  });
}

/** Rank by score desc; ties broken by recency (younger first), then id asc for full stability. */
export function rankPosts(posts: Post[], weights: Weights, profile: AffinityProfile): { post: Post; breakdown: ScoreBreakdown }[] {
  const scores = new Map(scorePosts(posts, weights, profile).map((s) => [s.postId, s]));
  return posts
    .map((post) => ({ post, breakdown: scores.get(post.id)! }))
    .sort((a, b) => {
      const d = b.breakdown.score - a.breakdown.score;
      if (Math.abs(d) > 1e-12) return d;
      if (a.post.ageHours !== b.post.ageHours) return a.post.ageHours - b.post.ageHours;
      return a.post.id < b.post.id ? -1 : 1;
    });
}

export function chronological(posts: Post[]): Post[] {
  return [...posts].sort((a, b) => a.ageHours - b.ageHours || (a.id < b.id ? -1 : 1));
}
