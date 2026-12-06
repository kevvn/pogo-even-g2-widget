/**
 * Worker Feed Fetch Service (Network & Cache Boundary).
 * Fetches only the 3 small ScrapedDuck feeds (~148 KB) and optional active
 * LeekDuck event page HTML. Zero runtime PvPoke network calls.
 */

export const LEEKDUCK_URLS = Object.freeze({
  events: 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json',
  raids: 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/raids.json',
  research: 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/research.json',
});

export const LEEKDUCK_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const EVENT_PAGE_TTL_MS = 60 * 60 * 1000; // 1 hour
const UPSTREAM_TIMEOUT_MS = 7000;

const feedCache = new Map();

export function clearFeedCache() {
  feedCache.clear();
}

export function getCachedFeedTimestamps() {
  const out = {};
  for (const [k, v] of feedCache.entries()) {
    out[k] = new Date(v.fetchedAt).toISOString();
  }
  return out;
}

export function isAllowedLeekDuckEventUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'leekduck.com' &&
      parsed.pathname.startsWith('/events/')
    );
  } catch {
    return false;
  }
}

export async function fetchCached(
  key,
  url,
  ttlMs,
  { asText = false, fetchImpl = globalThis.fetch } = {}
) {
  const now = Date.now();
  const cached = feedCache.get(key);
  if (cached && now - cached.fetchedAt < ttlMs) {
    return { data: cached.data, status: 'memory_cache' };
  }

  try {
    const cfCache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKey = cfCache ? new Request(url, { method: 'GET' }) : null;
    if (cfCache && cacheKey) {
      const hit = await cfCache.match(cacheKey);
      if (hit) {
        const data = asText ? await hit.text() : await hit.json();
        feedCache.set(key, { data, fetchedAt: now });
        return { data, status: 'edge_cache' };
      }
    }

    const init = {
      headers: {
        Accept: asText ? 'text/html,application/xhtml+xml' : 'application/json',
        'User-Agent': 'PoGO-Even-G2-Widget/1.0',
      },
      signal:
        typeof AbortSignal?.timeout === 'function'
          ? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
          : undefined,
      cf: { cacheTtl: Math.round(ttlMs / 1000), cacheEverything: true },
    };

    const resp = await fetchImpl(url, init);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }

    const rawText = await resp.text();
    const data = asText ? rawText : JSON.parse(rawText);
    feedCache.set(key, { data, fetchedAt: now });

    if (cfCache && cacheKey) {
      const edgeResp = new Response(rawText, {
        headers: {
          'Content-Type': asText ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${Math.round(ttlMs / 1000)}`,
        },
      });
      await cfCache.put(cacheKey, edgeResp).catch(() => {});
    }

    return { data, status: 'live' };
  } catch (err) {
    if (cached) {
      return { data: cached.data, status: 'stale_cache', error: err?.message };
    }
    return { data: null, status: 'unavailable', error: err?.message };
  }
}

export async function fetchLeekDuckBaseFeeds(fetchImpl = globalThis.fetch) {
  const [eventsRes, raidsRes, researchRes] = await Promise.all([
    fetchCached('leekduck_events', LEEKDUCK_URLS.events, LEEKDUCK_TTL_MS, { fetchImpl }),
    fetchCached('leekduck_raids', LEEKDUCK_URLS.raids, LEEKDUCK_TTL_MS, { fetchImpl }),
    fetchCached('leekduck_research', LEEKDUCK_URLS.research, LEEKDUCK_TTL_MS, { fetchImpl }),
  ]);
  return { eventsRes, raidsRes, researchRes };
}

export async function fetchLeekDuckEventPage(url, fetchImpl = globalThis.fetch) {
  if (!isAllowedLeekDuckEventUrl(url)) {
    return { data: null, status: 'skipped' };
  }
  return fetchCached(`event_page:${url}`, url, EVENT_PAGE_TTL_MS, {
    asText: true,
    fetchImpl,
  });
}
