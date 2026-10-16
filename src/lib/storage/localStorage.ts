/** Versioned, defensive localStorage helpers. Invalid or missing data falls back gracefully. */
export const STORAGE_VERSION = 1;
export const STORAGE_KEY = `collabspace:v${STORAGE_VERSION}:state`;
export const SETTINGS_KEY = `collabspace:v${STORAGE_VERSION}:settings`;

interface Envelope<T> {
  version: number;
  savedAt: number;
  data: T;
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadState<T>(key: string, validate: (d: unknown) => d is T): T | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(key);
    if (!raw) return null;
    const env = JSON.parse(raw) as Envelope<unknown>;
    if (!env || typeof env !== "object" || env.version !== STORAGE_VERSION) return null;
    return validate(env.data) ? env.data : null;
  } catch {
    return null;
  }
}

export function saveState<T>(key: string, data: T): boolean {
  const s = storage();
  if (!s) return false;
  try {
    const env: Envelope<T> = { version: STORAGE_VERSION, savedAt: Date.now(), data };
    s.setItem(key, JSON.stringify(env));
    return true;
  } catch {
    return false;
  }
}

export function clearState(...keys: string[]) {
  const s = storage();
  if (!s) return;
  for (const k of keys) s.removeItem(k);
}
