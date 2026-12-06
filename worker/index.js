/**
 * Cloudflare Worker & Local Dev API Handler for PoGO Even G2 Widget.
 * Polls ScrapedDuck (LeekDuck) and PvPoke feeds in parallel with TTL caching
 * and always returns HTTP 200 UTF-8 JSON (degrading gracefully on upstream failure).
 */

import { LEEKDUCK_URLS } from '../shared/leekduckParser.js';
import { PVPOKE_URLS } from '../shared/pvpokeRanker.js';
import { buildWidgetPayload } from '../shared/widgetFormatter.js';

const LEEKDUCK_TTL_MS = 15 * 60 * 1000; // 15 minutes
const PVPOKE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const UPSTREAM_TIMEOUT_MS = 7000;

// In-memory cache for local Node/Vite dev and warm Worker isolates
const feedCache = new Map();

function makeCorsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-EvenHub-Plugin-Version, X-EvenHub-Recipient-Id',
    ...extra,
  };
}

async function fetchJsonCached(key, url, ttlMs, fetchImpl = globalThis.fetch) {
  const now = Date.now();
  const cached = feedCache.get(key);
  if (cached && now - cached.fetchedAt < ttlMs) {
    return { data: cached.data, status: 'memory_cache' };
  }

  try {
    const init = {
      headers: { Accept: 'application/json' },
      signal: typeof AbortSignal?.timeout === 'function'
        ? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
        : undefined,
      cf: { cacheTtl: Math.round(ttlMs / 1000), cacheEverything: true },
    };
    const resp = await fetchImpl(url, init);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = await resp.json();
    feedCache.set(key, { data, fetchedAt: now });
    return { data, status: 'live' };
  } catch (err) {
    if (cached) {
      return { data: cached.data, status: 'stale_cache', error: err?.message };
    }
    return { data: null, status: 'unavailable', error: err?.message };
  }
}

export function clearWorkerCache() {
  feedCache.clear();
}

export async function handleWidgetRequest(request, { fetchImpl = globalThis.fetch } = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: makeCorsHeaders() });
  }

  const url = new URL(request.url);

  if (url.pathname === '/api/health') {
    const cachedFeeds = {};
    for (const [k, v] of feedCache.entries()) {
      cachedFeeds[k] = new Date(v.fetchedAt).toISOString();
    }
    return new Response(
      JSON.stringify({ ok: true, service: 'pogo-even-g2-widget', cachedFeeds }),
      {
        status: 200,
        headers: makeCorsHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        }),
      }
    );
  }

  if (url.pathname !== '/api/widget' && url.pathname !== '/') {
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: makeCorsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
    });
  }

  const focus = url.searchParams.get('focus') || 'balanced';
  const league = url.searchParams.get('league') || 'all';
  const tz = url.searchParams.get('tz') || 'America/Los_Angeles';
  const pinned = url.searchParams.get('pinned') || '';
  const dateOverride = url.searchParams.get('date');

  let now = new Date();
  if (dateOverride) {
    const parsed = new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(dateOverride)
        ? `${dateOverride}T12:00:00Z`
        : dateOverride
    );
    if (!Number.isNaN(parsed.getTime())) {
      now = parsed;
    }
  }

  const [eventsRes, raidsRes, researchRes, glRes, ulRes, mlRes, gmRes] =
    await Promise.all([
      fetchJsonCached('leekduck_events', LEEKDUCK_URLS.events, LEEKDUCK_TTL_MS, fetchImpl),
      fetchJsonCached('leekduck_raids', LEEKDUCK_URLS.raids, LEEKDUCK_TTL_MS, fetchImpl),
      fetchJsonCached('leekduck_research', LEEKDUCK_URLS.research, LEEKDUCK_TTL_MS, fetchImpl),
      fetchJsonCached('pvpoke_gl', PVPOKE_URLS.gl, PVPOKE_TTL_MS, fetchImpl),
      fetchJsonCached('pvpoke_ul', PVPOKE_URLS.ul, PVPOKE_TTL_MS, fetchImpl),
      fetchJsonCached('pvpoke_ml', PVPOKE_URLS.ml, PVPOKE_TTL_MS, fetchImpl),
      fetchJsonCached('pvpoke_gamemaster', PVPOKE_URLS.gamemaster, PVPOKE_TTL_MS, fetchImpl),
    ]);

  const payload = buildWidgetPayload({
    rawEvents: eventsRes.data || [],
    rawRaids: raidsRes.data || [],
    rawResearch: researchRes.data || [],
    pvpoke: {
      glRankings: glRes.data,
      ulRankings: ulRes.data,
      mlRankings: mlRes.data,
      gamemaster: gmRes.data,
    },
    options: { focus, league, tz, pinned },
    now,
    sourceStatus: {
      leekduckEvents: eventsRes.status,
      leekduckRaids: raidsRes.status,
      leekduckResearch: researchRes.status,
    },
  });

  // Compact mode strips meta for minimal BLE/phone payload if requested
  const bodyObj =
    url.searchParams.get('compact') === '1'
      ? {
          card_header: payload.card_header,
          card_event: payload.card_event,
          card_raids: payload.card_raids,
          card_pvp: payload.card_pvp,
          exp_header: payload.exp_header,
          exp_events: payload.exp_events,
          exp_raids_left: payload.exp_raids_left,
          exp_pvp_right: payload.exp_pvp_right,
          exp_footer: payload.exp_footer,
        }
      : payload;

  return new Response(JSON.stringify(bodyObj), {
    status: 200,
    headers: makeCorsHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    }),
  });
}

export default {
  async fetch(request) {
    return handleWidgetRequest(request);
  },
};
