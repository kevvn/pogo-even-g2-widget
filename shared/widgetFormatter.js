/**
 * Even Realities G2 (App 2.5.0+ / SDK 0.0.16+) Dashboard Widget Formatter.
 * Formats live LeekDuck + PvPoke + Organizer meta intelligence into exact-fit
 * Card (352x288) and Expanded (576x288) text containers (<= 512 UTF-8 bytes each).
 */

import { getHundoCpSheet } from './cpCalculator.js';
import { parseDailyFeed } from './leekduckParser.js';
import { buildMetaIndex, evaluateSpeciesRelevance } from './pvpokeRanker.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function utf8ByteLength(str) {
  return encoder.encode(String(str ?? '')).length;
}

export function truncateUtf8(str, maxBytes = 512) {
  const s = String(str ?? '');
  const bytes = encoder.encode(s);
  if (bytes.length <= maxBytes) return s;
  const sliced = bytes.slice(0, Math.max(0, maxBytes - 1));
  // Decode cleanly dropping any trailing partial multi-byte sequence
  return `${decoder.decode(sliced).replace(/\uFFFD+$/g, '').trimEnd()}…`;
}

export function truncateLine(str, maxChars) {
  const s = String(str ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxChars) return s;
  if (maxChars <= 1) return s.slice(0, maxChars);
  return `${s.slice(0, maxChars - 1).trimEnd()}…`;
}

function compactName(name, maxLen = 14) {
  let s = String(name || '')
    .replace(/^Shadow\s+/i, 'S.')
    .replace(/^Gigantamax\s+/i, 'G-Max ')
    .replace(/^Dynamax\s+/i, 'D-Max ')
    .replace(/^Mega\s+/i, 'M.')
    .replace(/^Primal\s+/i, 'P.')
    .replace(/^Alolan\s+/i, 'A.')
    .replace(/^Galarian\s+/i, 'G.')
    .replace(/^Hisuian\s+/i, 'H.')
    .replace(/^Paldean\s+/i, 'P.')
    .replace(/\s*\(Female\)/i, '(F)')
    .replace(/\s*\(Male\)/i, '(M)')
    .trim();
  return truncateLine(s, maxLen);
}

function shortenEventName(name) {
  return String(name || '')
    .replace(/\s+Max Battle Day$/i, ' Max Day')
    .replace(/\s+Community Day Classic$/i, ' CD Classic')
    .replace(/\s+Community Day$/i, ' Comm Day')
    .replace(/\s+Spotlight Hour$/i, ' Spotlight')
    .replace(/\s+in 5-star Raid Battles$/i, ' 5* Raid')
    .replace(/\s+in Shadow Raids$/i, ' Shadow')
    .replace(/\s+in Mega Raids$/i, ' Mega')
    .replace(/\s+Raid Battles$/i, ' Raids')
    .replace(/\s+Timed Research$/i, ' Research')
    .trim();
}

function getTierPriority(tier, isPinned) {
  if (isPinned) return 150;
  const t = String(tier || '').toLowerCase();
  if (t.includes('max') || t.includes('gmax') || t.includes('gigantamax')) return 95;
  if (t.includes('5-star') || t.includes('tier 5') || t.includes('shadow 5')) return 85;
  if (t.includes('mega')) return 78;
  if (t.includes('3-star')) return 38;
  if (t.includes('1-star')) return 24;
  return 45;
}

const DEFAULT_FALLBACK_RAIDS = [
  { name: 'Shadow Dialga', tier: '5-Star Shadow', canBeShiny: true, isShadow: true },
  { name: 'Regidrago', tier: '5-Star Raids', canBeShiny: true, isShadow: false },
  { name: 'Mega Slowbro', tier: 'Mega Raids', canBeShiny: true, isShadow: false },
];

/**
 * Builds the complete Even Hub 2.5 Widget JSON payload + rich preview metadata.
 */
export function buildWidgetPayload({
  rawEvents = [],
  rawRaids = [],
  rawResearch = [],
  pvpoke = {},
  options = {},
  now = new Date(),
  sourceStatus = {},
} = {}) {
  const focus = ['balanced', 'raids', 'pvp'].includes(options.focus)
    ? options.focus
    : 'balanced';
  const league = ['all', 'gl', 'ul', 'ml'].includes(options.league)
    ? options.league
    : 'all';
  const tz = options.tz || 'America/Los_Angeles';
  const pinnedList = Array.isArray(options.pinned)
    ? options.pinned
    : String(options.pinned || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

  const metaIndex = buildMetaIndex({
    glRankings: pvpoke.glRankings,
    ulRankings: pvpoke.ulRankings,
    mlRankings: pvpoke.mlRankings,
    gamemaster: pvpoke.gamemaster,
  });

  const feed = parseDailyFeed({
    rawEvents,
    rawRaids,
    rawResearch,
    now,
    tz,
  });

  // 1. Gather Raid / Max / Pinned Bosses
  const bossPool = [];
  for (const pin of pinnedList) {
    bossPool.push({
      name: pin,
      tier: 'Pinned',
      canBeShiny: true,
      isShadow: pin.toLowerCase().includes('shadow'),
      isPinned: true,
    });
  }

  // Pull featured bosses from today's active/upcoming timed events (e.g. G-Max Inteleon Max Day)
  for (const ev of feed.events) {
    if (ev.status === 'ended') continue;
    const isBossEvent =
      ev.eventType === 'max-battles' ||
      ev.eventType === 'raid-day' ||
      ev.eventType === 'raid-hour';
    if (!isBossEvent) continue;
    for (const feat of ev.featured || []) {
      bossPool.push({
        name: feat.name,
        tier: ev.eventType === 'max-battles' ? 'Max Battle' : 'Event Raid',
        canBeShiny: true,
        isShadow: feat.name.toLowerCase().includes('shadow'),
        isEventBoss: true,
      });
    }
  }

  const raidItems = feed.raids.length > 0 ? feed.raids : DEFAULT_FALLBACK_RAIDS;
  for (const r of raidItems) {
    bossPool.push(r);
  }

  const seenBoss = new Set();
  const rankedBosses = [];
  for (const entry of bossPool) {
    const key = entry.name.toLowerCase();
    if (seenBoss.has(key)) continue;
    seenBoss.add(key);

    const cp = getHundoCpSheet(entry.name, {
      isShadow: entry.isShadow,
      fallbackL20: entry.l20Max,
      fallbackL25: entry.l25Max,
    });
    const evalRes = evaluateSpeciesRelevance(entry.name, {
      isShadow: entry.isShadow,
      metaIndex,
      leagueFilter: league,
    });

    const tierPts = getTierPriority(entry.tier, entry.isPinned) + (entry.isEventBoss ? 30 : 0);
    const pveBoost = focus === 'raids' ? evalRes.score * 1.35 : evalRes.score;
    const rankScore = tierPts + pveBoost;

    rankedBosses.push({
      name: entry.name,
      shortName: compactName(entry.name, 12),
      tier: entry.tier,
      canBeShiny: Boolean(entry.canBeShiny),
      isShadow: cp.isShadow,
      isPinned: Boolean(entry.isPinned),
      l20Hundo: cp.l20Raid,
      l25Hundo: cp.l25Weather,
      l15Hundo: cp.l15Research,
      pvp: evalRes.pvp,
      pve: evalRes.pve,
      flags: evalRes.flags,
      shortTag: evalRes.shortTag,
      rankScore,
    });
  }

  rankedBosses.sort((a, b) => b.rankScore - a.rankScore);

  // 2. Gather PvPoke Standouts across today's Raids, Event Spawns, and Research
  const pvpCandidates = [];
  const seenPvpKey = new Set();

  const pushPvpCandidate = (name, sourceKind, extra = {}) => {
    if (!name) return;
    const isShadow = extra.isShadow || name.toLowerCase().includes('shadow');
    const ev = evaluateSpeciesRelevance(name, {
      isShadow,
      metaIndex,
      leagueFilter: league,
    });
    if (!ev.pvp) return;
    if (league !== 'all' && ev.pvp.league.toLowerCase() !== league) return;

    const dedupeKey = `${ev.pvp.league}:${ev.pvp.targetName}:${isShadow}`;
    if (seenPvpKey.has(dedupeKey)) return;
    seenPvpKey.add(dedupeKey);

    const cp = getHundoCpSheet(name, {
      isShadow,
      fallbackL15: extra.l15Max ?? null,
      fallbackL20: extra.l20Max ?? null,
    });

    const sourceWeight =
      sourceKind === 'event' ? 20 : sourceKind === 'raid' ? 12 : 8;
    const rankWeight = Math.max(1, 110 - ev.pvp.rank);
    const pvpFocusWeight = focus === 'pvp' ? 25 : 0;

    pvpCandidates.push({
      encounterName: name,
      shortEncounter: compactName(name, 10),
      targetName: ev.pvp.targetName,
      league: ev.pvp.league,
      rank: ev.pvp.rank,
      ivCue: ev.pvp.ivCue,
      sourceKind,
      l15Hundo: cp.l15Research,
      l20Hundo: cp.l20Raid,
      score: rankWeight + sourceWeight + pvpFocusWeight,
    });
  };

  for (const ev of feed.events) {
    if (ev.status === 'ended') continue;
    for (const feat of ev.featured || []) {
      pushPvpCandidate(feat.name, 'event');
    }
  }
  for (const r of raidItems) {
    pushPvpCandidate(r.name, 'raid', r);
  }
  for (const rew of feed.researchRewards) {
    pushPvpCandidate(rew.name, 'research', rew);
  }

  pvpCandidates.sort((a, b) => b.score - a.score);

  // 3. Research L15 Hundo / Comm Day Hold Callout
  const researchStandouts = [];
  const seenRes = new Set();
  for (const rew of feed.researchRewards) {
    const key = rew.name.toLowerCase();
    if (seenRes.has(key)) continue;
    const ev = evaluateSpeciesRelevance(rew.name, { metaIndex, leagueFilter: league });
    if (!ev.pvp && !ev.pve && !ev.flags.isCommDayHold) continue;
    seenRes.add(key);
    const cp = getHundoCpSheet(rew.name, { fallbackL15: rew.l15Max });
    researchStandouts.push({
      name: rew.name,
      l15Hundo: cp.l15Research,
      shortTag: ev.shortTag || (ev.flags.isCommDayHold ? 'CD Hold' : ''),
      score: ev.score,
    });
  }
  researchStandouts.sort((a, b) => b.score - a.score);

  // 4. Select Top Headline Events (exclude low-signal Season / Pass / GBL unless nothing else)
  const focusEvents = feed.events.filter(
    (e) => e.eventType !== 'go-battle-league' && e.eventType !== 'season' && e.eventType !== 'go-pass'
  );
  const headlineEvents = (focusEvents.length > 0 ? focusEvents : feed.events).slice(0, 3);
  const topEvent = headlineEvents[0];

  // 5. Format Display-Ready Strings for Even G2 `layout.json`
  const gblSuffix = feed.gblSummary ? `GBL:${feed.gblSummary}` : 'PoGO';
  const focusBadge =
    focus === 'pvp' ? 'PVP' : focus === 'raids' ? 'RAID' : league !== 'all' ? league.toUpperCase() : 'DAILY';

  const card_header = truncateLine(
    `POGO ${feed.local.dateLabel} | ${focusBadge}`,
    28
  );

  let card_event;
  if (topEvent) {
    const line1 = truncateLine(`NOW: ${shortenEventName(topEvent.name)}`, 28);
    const line2 = truncateLine(topEvent.window, 28);
    card_event = `${line1}\n${line2}`;
  } else {
    card_event = 'NOW: Daily Spawn Rotation\nNo timed event active';
  }

  const raidLinesCard = rankedBosses.slice(0, 3).map((b) => {
    const shiny = b.canBeShiny ? '*' : '';
    const cpStr =
      b.l20Hundo && b.l25Hundo
        ? `${b.l20Hundo}/${b.l25Hundo}`
        : b.l20Hundo
          ? `${b.l20Hundo}`
          : 'Max';
    const tag = b.shortTag ? ` ${b.shortTag.split(' ')[0]}` : '';
    return truncateLine(`${b.shortName}${shiny} ${cpStr}${tag}`, 28);
  });
  const card_raids =
    raidLinesCard.length > 0 ? raidLinesCard.join('\n') : 'No active raid bosses';

  const pvpLinesCard = pvpCandidates.slice(0, 2).map((p) =>
    truncateLine(`${p.shortEncounter} ${p.league}#${p.rank} ${p.ivCue}`, 28)
  );
  const card_pvp =
    pvpLinesCard.length > 0
      ? `PVP: ${pvpLinesCard.join('\n')}`
      : 'PVP: Check GBL sets today';

  // Expanded View (576 x 288)
  const exp_header = truncateLine(
    `POGO DAILY · ${feed.local.dateLabel} | ${gblSuffix}`,
    48
  );

  const expEventLines = headlineEvents.slice(0, 2).map((e) =>
    truncateLine(`• ${shortenEventName(e.name)} (${e.window})`, 48)
  );
  const exp_events =
    expEventLines.length > 0
      ? expEventLines.join('\n')
      : '• Standard daily spawns & raids';

  const expRaidRows = rankedBosses.slice(0, 3).map((b) => {
    const shiny = b.canBeShiny ? '*' : '';
    const cpStr =
      b.l20Hundo && b.l25Hundo
        ? `${b.l20Hundo}/${b.l25Hundo}`
        : b.l20Hundo
          ? `${b.l20Hundo}`
          : 'Max';
    const tag = b.shortTag ? ` ${b.shortTag}` : '';
    return truncateLine(`${b.shortName}${shiny} ${cpStr}${tag}`, 28);
  });
  const exp_raids_left = ['100% CP (L20/L25):', ...expRaidRows].join('\n');

  const expPvpRows = pvpCandidates.slice(0, 3).map((p) => {
    const shortCue = p.ivCue === 'LowAtk' ? 'LoAtk' : p.ivCue;
    const full = `${compactName(p.encounterName, 9)} ${p.league}#${p.rank} ${p.ivCue}`;
    if (full.length <= 19) return full;
    return truncateLine(`${compactName(p.encounterName, 8)} ${p.league}#${p.rank} ${shortCue}`, 19);
  });
  const exp_pvp_right =
    expPvpRows.length > 0
      ? ['PVP WATCH:', ...expPvpRows].join('\n')
      : 'PVP WATCH:\nNo top100 today';

  const topResearch = researchStandouts[0];
  const commDayBoss = rankedBosses.find((b) => b.flags.isCommDayHold);
  const footerLine1 = topResearch
    ? truncateLine(
        `TASK 100%: ${compactName(topResearch.name, 14)} L15=${topResearch.l15Hundo ?? '?'} (${topResearch.shortTag})`,
        48
      )
    : truncateLine(
        'DAILY: Free Raid Pass + 800 Max Particles',
        48
      );
  const syncTime = `${String(feed.local.hour).padStart(2, '0')}:${String(feed.local.minute).padStart(2, '0')}`;
  const footerLine2 = commDayBoss
    ? truncateLine(
        `HOLD CD: ${commDayBoss.shortName} · Synced ${syncTime}`,
        48
      )
    : truncateLine(`PVPOKE:${metaIndex.source === 'pvpoke_live' ? 'LIVE' : 'CACHE'} · Synced ${syncTime}`, 48);
  const exp_footer = `${footerLine1}\n${footerLine2}`;

  const fields = {
    card_header: truncateUtf8(card_header, 512),
    card_event: truncateUtf8(card_event, 512),
    card_raids: truncateUtf8(card_raids, 512),
    card_pvp: truncateUtf8(card_pvp, 512),
    exp_header: truncateUtf8(exp_header, 512),
    exp_events: truncateUtf8(exp_events, 512),
    exp_raids_left: truncateUtf8(exp_raids_left, 512),
    exp_pvp_right: truncateUtf8(exp_pvp_right, 512),
    exp_footer: truncateUtf8(exp_footer, 512),
  };

  return {
    ...fields,
    meta: {
      schemaVersion: '1.0.0',
      generatedAt: now.toISOString(),
      date: feed.local.isoDate,
      dateLabel: feed.local.dateLabel,
      tz: feed.local.tz,
      focus,
      league,
      gblSummary: feed.gblSummary,
      events: headlineEvents.map((e) => ({
        name: e.name,
        eventType: e.eventType,
        status: e.status,
        window: e.window,
      })),
      bosses: rankedBosses.slice(0, 8),
      pvpStandouts: pvpCandidates.slice(0, 6),
      researchStandouts: researchStandouts.slice(0, 4),
      sources: {
        pvpoke: metaIndex.source,
        ...sourceStatus,
      },
    },
  };
}
