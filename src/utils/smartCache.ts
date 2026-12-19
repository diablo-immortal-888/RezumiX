/**
 * Lightweight dual-layer (in-memory + localStorage) smart cache with 48-hour TTL.
 * Used by Skill-to-Field Explorer and Live Market Search to serve repeat queries
 * instantaneously without consuming AI credits or hitting upstream rate limits.
 */

export const DEFAULT_CACHE_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours
const STORAGE_PREFIX = 'rezumix_smart_cache_v1::';

interface CacheEnvelope<T> {
  data: T;
  cachedAt: number;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();

export function normalizeCacheKey(namespace: string, rawKey: string): string {
  const normalized = rawKey
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  return `${STORAGE_PREFIX}${namespace}::${normalized}`;
}

export function getCachedEntry<T>(
  namespace: string,
  rawKey: string
): { data: T; cachedAt: number } | null {
  const fullKey = normalizeCacheKey(namespace, rawKey);
  const now = Date.now();

  const memHit = memoryCache.get(fullKey) as CacheEnvelope<T> | undefined;
  if (memHit) {
    if (memHit.expiresAt > now) {
      return { data: memHit.data, cachedAt: memHit.cachedAt };
    }
    memoryCache.delete(fullKey);
  }

  try {
    const raw = localStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= now
    ) {
      localStorage.removeItem(fullKey);
      return null;
    }
    memoryCache.set(fullKey, parsed as CacheEnvelope<unknown>);
    return { data: parsed.data, cachedAt: parsed.cachedAt };
  } catch {
    return null;
  }
}

export function setCachedEntry<T>(
  namespace: string,
  rawKey: string,
  data: T,
  ttlMs: number = DEFAULT_CACHE_TTL_MS
): void {
  const fullKey = normalizeCacheKey(namespace, rawKey);
  const now = Date.now();
  const envelope: CacheEnvelope<T> = {
    data,
    cachedAt: now,
    expiresAt: now + ttlMs,
  };

  memoryCache.set(fullKey, envelope as CacheEnvelope<unknown>);

  try {
    localStorage.setItem(fullKey, JSON.stringify(envelope));
  } catch {
    // Evict oldest cache entries under our namespace prefix if storage is full
    try {
      const keysToCheck: { key: string; cachedAt: number }[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          try {
            const parsed = JSON.parse(localStorage.getItem(k) || '{}') as { cachedAt?: number };
            keysToCheck.push({ key: k, cachedAt: parsed.cachedAt || 0 });
          } catch {
            keysToCheck.push({ key: k, cachedAt: 0 });
          }
        }
      }
      keysToCheck.sort((a, b) => a.cachedAt - b.cachedAt);
      for (const item of keysToCheck.slice(0, Math.max(3, Math.ceil(keysToCheck.length / 2)))) {
        localStorage.removeItem(item.key);
      }
      localStorage.setItem(fullKey, JSON.stringify(envelope));
    } catch {
      // Fall back to in-memory cache silently
    }
  }
}

export function hasCachedEntry(namespace: string, rawKey: string): boolean {
  return getCachedEntry(namespace, rawKey) !== null;
}

export function deleteCachedEntry(namespace: string, rawKey: string): void {
  const fullKey = normalizeCacheKey(namespace, rawKey);
  memoryCache.delete(fullKey);
  try {
    localStorage.removeItem(fullKey);
  } catch {
    // ignore
  }
}
