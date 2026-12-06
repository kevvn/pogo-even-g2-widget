/**
 * Worker API Controller.
 * Orchestrates feedFetchService + shared domain models, computes ETag 304s,
 * and auto-serves compact ~650 B payloads to Even Hub clients.
 */

import { parseDailyFeed } from '../../shared/models/leekduckFeedModel.js';
import { parseLeekDuckEventHtml } from '../../shared/models/leekduckPageModel.js';
import {
  buildWidgetPayload,
  extractCompactFields,
} from '../../shared/models/widgetPayloadModel.js';
import {
  clearFeedCache,
  fetchLeekDuckBaseFeeds,
  fetchLeekDuckEventPage,
  getCachedFeedTimestamps,
  isAllowedLeekDuckEventUrl,
} from '../services/feedFetchService.js';

export { clearFeedCache as clearWorkerCache };

function makeCorsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, X-EvenHub-Plugin-Version, X-EvenHub-Recipient-Id, If-None-Match',
    ...extra,
  };
}

function fnv1aWeakEtag(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `W/"${(hash >>> 0).toString(16)}-${text.length}"`;
}

export async function handleWidgetRequest(request, { fetchImpl = globalThis.fetch } = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: makeCorsHeaders() });
  }

  const url = new URL(request.url);

  if (url.pathname === '/api/health') {
    return new Response(
      JSON.stringify({
        ok: true,
        service: 'pogo-even-g2-widget',
        cachedFeeds: getCachedFeedTimestamps(),
      }),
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
  const zone = url.searchParams.get('zone') || 'all';
  const pinned = url.searchParams.get('pinned') || '';
  const dateOverride = url.searchParams.get('date');
  const eventUrlParam = url.searchParams.get('eventUrl') || '';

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

  const { eventsRes, raidsRes, researchRes } = await fetchLeekDuckBaseFeeds(fetchImpl);
  const rawEvents = Array.isArray(eventsRes.data) ? [...eventsRes.data] : [];

  const preFeed = parseDailyFeed({ rawEvents, now, tz });
  const activeSpawnEvent = preFeed.events.find(
    (e) =>
      e.status !== 'ended' &&
      e.hasSpawns &&
      isAllowedLeekDuckEventUrl(e.link)
  );
  const targetEventUrl = isAllowedLeekDuckEventUrl(eventUrlParam)
    ? eventUrlParam
    : activeSpawnEvent?.link || '';

  let eventDetails = null;
  let eventPageStatus = 'skipped';
  if (targetEventUrl) {
    const pageRes = await fetchLeekDuckEventPage(targetEventUrl, fetchImpl);
    eventPageStatus = pageRes.status;
    if (pageRes.data) {
      eventDetails = parseLeekDuckEventHtml(pageRes.data);
      if (isAllowedLeekDuckEventUrl(eventUrlParam) && !activeSpawnEvent) {
        const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(pageRes.data);
        const title = h1Match
          ? h1Match[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').trim()
          : 'Featured Event';
        rawEvents.unshift({
          eventID: targetEventUrl,
          name: title,
          eventType: 'event',
          link: targetEventUrl,
          start: `${preFeed.local.isoDate}T09:00:00.000`,
          end: `${preFeed.local.isoDate}T21:00:00.000`,
          extraData: { generic: { hasSpawns: true } },
        });
      }
    }
  }

  const payload = buildWidgetPayload({
    rawEvents,
    rawRaids: raidsRes.data || [],
    rawResearch: researchRes.data || [],
    eventDetails,
    options: { focus, league, tz, zone, pinned },
    now,
    sourceStatus: {
      leekduckEvents: eventsRes.status,
      leekduckRaids: raidsRes.status,
      leekduckResearch: researchRes.status,
      leekduckEventPage: eventPageStatus,
    },
  });

  // Auto-serve compact ~650 B JSON to Even Hub native widget fetchers (unless ?full=1)
  const isEvenClient = Boolean(request.headers.get('X-EvenHub-Plugin-Version'));
  const wantFull = url.searchParams.get('full') === '1';
  const wantCompact =
    !wantFull && (url.searchParams.get('compact') === '1' || isEvenClient);

  const bodyObj = wantCompact ? extractCompactFields(payload) : payload;
  const bodyText = JSON.stringify(bodyObj);
  const etag = fnv1aWeakEtag(bodyText);

  const baseHeaders = makeCorsHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    Vary: 'X-EvenHub-Plugin-Version',
    ETag: etag,
  });

  if (request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }

  return new Response(bodyText, {
    status: 200,
    headers: baseHeaders,
  });
}
