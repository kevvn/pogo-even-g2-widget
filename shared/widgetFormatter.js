/**
 * Even Realities G2 (App 2.5.0+ / SDK 0.0.16+) Dashboard Widget Formatter.
 * Formats live LeekDuck + PvPoke + Organizer meta intelligence into exact-fit
 * Card (352x288) and Expanded (576x288) text containers (<= 512 UTF-8 bytes each).
 */

import { getHundoCpSheet, resolvePokemonStats } from './cpCalculator.js';
import { parseDailyFeed } from './leekduckParser.js';
import { resolveActiveHabitat } from './leekduckPageParser.js';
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
  return `${decoder.decode(sliced).replace(/\uFFFD+$/g, '').trimEnd()}…`;
}

export function truncateLine(str, maxChars) {
  const s = String(str ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxChars) return s;
  if (maxChars <= 1) return s.slice(0, maxChars);
  return `${s.slice(0, maxChars - 1).trimEnd()}…`;
}

function compactName(name, maxLen = 13) {
  const s = String(name || '')
    .replace(/^Shadow\s+/i, 'S.')
    .replace(/^Gigantamax\s+/i, 'G.')
    .replace(/^Dynamax\s+/i, 'D.')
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

export function shortenEventName(name) {
  return String(name || '')
    .replace(/^Pok[eé]mon\s+GO\s+and\s+/i, 'PoGO & ')
    .replace(/^Pok[eé]mon\s+GO\s+/i, '')
    .replace(/^Tour:\s*/i, 'GO Tour: ')
    .replace(/\s*[-–—]\s*Los Angeles\s*/gi, ' LA ')
    .replace(/\s+202\d$/i, '')
    .replace(/:\s*Global$/i, '')
    .replace(/\s+Max Battle Day$/i, ' Max Day')
    .replace(/\s+Community Day Classic$/i, ' CD Classic')
    .replace(/\s+Community Day$/i, ' Comm Day')
    .replace(/\s+Spotlight Hour$/i, ' Spotlight')
    .replace(/\s+in 5-star Raid Battles$/i, ' 5* Raid')
    .replace(/\s+in Shadow Raids$/i, ' Shadow')
    .replace(/\s+in Mega Raids$/i, ' Mega')
    .replace(/\s+Raid Battles$/i, ' Raids')
    .replace(/\s+Timed Research$/i, ' Research')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTierPriority(tier, isPinned) {
  if (isPinned) return 150;
  const t = String(tier || '').toLowerCase();
  if (t.includes('6-star') || t.includes('max') || t.includes('gmax') || t.includes('gigantamax')) {
    return 98;
  }
  if (t.includes('5-star') || t.includes('tier 5') || t.includes('shadow 5')) return 88;
  if (t.includes('super mega')) return 84;
  if (t.includes('mega')) return 76;
  if (t.includes('3-star')) return 38;
  if (t.includes('1-star')) return 24;
  return 45;
}

function formatBossLine(b, maxChars = 28, allowTwoPartTag = false) {
  const shiny = b.canBeShiny ? '*' : '';
  const cpStr =
    b.l20Hundo && b.l25Hundo
      ? `${b.l20Hundo}/${b.l25Hundo}`
      : b.l20Hundo
        ? `${b.l20Hundo}`
        : 'Max';
  const base = `${b.shortName}${shiny} ${cpStr}`;
  if (b.shortTag) {
    const fullTag = allowTwoPartTag ? b.shortTag : b.shortTag.split(' ')[0];
    if (base.length + 1 + fullTag.length <= maxChars) {
      return `${base} ${fullTag}`;
    }
    const primaryTag = b.shortTag.split(' ')[0];
    if (base.length + 1 + primaryTag.length <= maxChars) {
      return `${base} ${primaryTag}`;
    }
  }
  if (base.length <= maxChars) return base;
  const tighterName = compactName(b.name, Math.max(6, maxChars - cpStr.length - shiny.length - 1));
  return truncateLine(`${tighterName}${shiny} ${cpStr}`, maxChars);
}

function formatPvpLine(p, maxChars = 19) {
  const shortCue =
    p.ivCue === 'LowAtk' ? 'LoAtk' : p.ivCue === 'XL 15s' ? 'XL15' : p.ivCue;
  const full = `${compactName(p.encounterName, 9)} ${p.league}#${p.rank} ${p.ivCue}`;
  if (full.length <= maxChars) return full;
  const compactWithShortCue = `${compactName(p.encounterName, 9)} ${p.league}#${p.rank} ${shortCue}`;
  if (compactWithShortCue.length <= maxChars) return compactWithShortCue;
  const tighterWithCue = `${compactName(p.encounterName, 8)} ${p.league}#${p.rank} ${shortCue}`;
  if (tighterWithCue.length <= maxChars) return tighterWithCue;
  const noCue = `${compactName(p.encounterName, 11)} ${p.league}#${p.rank}`;
  return truncateLine(noCue, maxChars);
}

function rankHabitatSpawns(spawns, debutSet, metaIndex, league, focus) {
  const ranked = [];
  const seen = new Set();
  for (const s of spawns || []) {
    const name = typeof s === 'string' ? s : s?.name;
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const isDebut = debutSet.has(key);
    const ev = evaluateSpeciesRelevance(name, {
      isShadow: false,
      isShinyDebut: isDebut,
      metaIndex,
      leagueFilter: league,
    });
    const bonus = focus === 'pvp' && ev.pvp ? 18 : 0;
    ranked.push({
      name,
      shortName: compactName(name, 10),
      canBeShiny: Boolean(typeof s === 'object' ? s.canBeShiny : false) || isDebut,
      isShinyDebut: isDebut,
      pvp: ev.pvp,
      pve: ev.pve,
      shortTag: ev.shortTag,
      score: ev.score + bonus,
    });
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked;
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
  eventDetails = null,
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
  const zonePref = options.zone || 'all';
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

  const debutSet = new Set(
    (eventDetails?.shinyDebuts || []).map((n) => n.toLowerCase())
  );

  // 1. Gather Raid / Max / Pinned Bosses (Live Raids + Event Page Raids)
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

  for (const er of eventDetails?.eventRaids || []) {
    bossPool.push({
      name: er.name,
      tier: er.tier,
      canBeShiny: er.canBeShiny,
      isShadow: false,
      isEventBoss: true,
    });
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
      isShinyDebut: debutSet.has(key),
      metaIndex,
      leagueFilter: league,
    });

    const tierPts =
      getTierPriority(entry.tier, entry.isPinned) + (entry.isEventBoss ? 22 : 0);
    const pveBoost = focus === 'raids' ? evalRes.score * 1.35 : evalRes.score;
    const rankScore = tierPts + pveBoost;

    rankedBosses.push({
      name: entry.name,
      shortName: compactName(entry.name, 12),
      tier: entry.tier,
      canBeShiny: Boolean(entry.canBeShiny),
      isShadow: cp.isShadow,
      isPinned: Boolean(entry.isPinned),
      dexId: cp.dexId,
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

  const topBossKeys = new Set();
  for (const b of rankedBosses.slice(0, 3)) {
    topBossKeys.add(b.name.toLowerCase());
    if (b.dexId) topBossKeys.add(`dex:${b.dexId}:${b.isShadow}`);
  }

  // 2. Gather PvPoke Standouts across today's Raids, Event Spawns, and Research
  const pvpCandidates = [];
  const seenPvpKey = new Set();

  const pushPvpCandidate = (name, sourceKind, extra = {}) => {
    if (!name) return;
    const isShadow = Boolean(extra.isShadow || name.toLowerCase().includes('shadow '));
    const ev = evaluateSpeciesRelevance(name, {
      isShadow,
      isShinyDebut: debutSet.has(name.toLowerCase()),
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
    const isDuplicateTopBoss =
      topBossKeys.has(name.toLowerCase()) ||
      (cp.dexId != null && topBossKeys.has(`dex:${cp.dexId}:${isShadow}`));

    const sourceWeight =
      sourceKind === 'habitat' ? 28 : sourceKind === 'event' ? 22 : sourceKind === 'research' ? 16 : 8;
    const rankWeight = Math.max(1, 155 - ev.pvp.rank);
    const pvpFocusWeight = focus === 'pvp' ? 25 : 0;

    pvpCandidates.push({
      encounterName: name,
      shortEncounter: compactName(name, 10),
      targetName: ev.pvp.targetName,
      league: ev.pvp.league,
      rank: ev.pvp.rank,
      ivCue: ev.pvp.ivCue,
      sourceKind,
      isDuplicateTopBoss,
      l15Hundo: cp.l15Research,
      l20Hundo: cp.l20Raid,
      score: rankWeight + sourceWeight + pvpFocusWeight - (isDuplicateTopBoss ? 65 : 0),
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
  const nonDupPvp = pvpCandidates.filter((p) => !p.isDuplicateTopBoss);
  const selectedPvp = nonDupPvp.length > 0 ? nonDupPvp : pvpCandidates;

  // 3. Research L15 Hundo Callout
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

  // 4. Resolve Headline Events & Habitat State
  const focusEvents = feed.events.filter(
    (e) =>
      e.eventType !== 'go-battle-league' &&
      e.eventType !== 'season' &&
      e.eventType !== 'go-pass'
  );
  const headlineEvents = (focusEvents.length > 0 ? focusEvents : feed.events).slice(0, 3);
  const topEvent = headlineEvents[0];
  const shortTopEvent = topEvent ? shortenEventName(topEvent.name) : 'Daily Rotation';

  const habitatState = resolveActiveHabitat(eventDetails, {
    localHour: feed.local.hour,
    localMinute: feed.local.minute,
    weekdayIdx: feed.local.weekdayIdx,
    zonePref,
  });

  // 5. Base Raid Strings (shared across all modes)
  const gblSuffix = feed.gblSummary ? `GBL:${feed.gblSummary}` : 'PoGO';
  const focusBadge =
    focus === 'pvp'
      ? 'PVP'
      : focus === 'raids'
        ? 'RAID'
        : league !== 'all'
          ? league.toUpperCase()
          : 'DAILY';

  const raidLinesCard = rankedBosses.slice(0, 3).map((b) => formatBossLine(b, 28, false));
  const card_raids =
    raidLinesCard.length > 0 ? raidLinesCard.join('\n') : 'No active raid bosses';

  const expRaidRows = rankedBosses.slice(0, 3).map((b) => formatBossLine(b, 28, true));
  const exp_raids_left = ['100% CP (L20/L25):', ...expRaidRows].join('\n');

  const syncTime = `${String(feed.local.hour).padStart(2, '0')}:${String(feed.local.minute).padStart(2, '0')}`;

  // 6. Format Header, Event, Habitat/PvP, and Footer per Event Mode
  let card_header;
  let card_event;
  let card_pvp;
  let exp_header;
  let exp_events;
  let exp_pvp_right;
  let exp_footer;

  if (habitatState.mode === 'rotating' && habitatState.active) {
    const activeHab = habitatState.active;
    const activeSpawns = rankHabitatSpawns(
      activeHab.habitat.spawns,
      debutSet,
      metaIndex,
      league,
      focus
    );
    const nextHab = habitatState.next;
    const nextSpawns = nextHab
      ? rankHabitatSpawns(nextHab.habitat.spawns, debutSet, metaIndex, league, focus)
      : [];

    const habLabel = activeHab.habitat.shortName.toUpperCase();
    card_header = truncateLine(
      `${feed.local.dateLabel} | ${habLabel} ${activeHab.minsLeft}m`,
      28
    );
    card_event = habitatState.isMightySurge
      ? truncateLine('MIGHTY SURGE! 5:45-6p', 28) + '\nUse Safari Balls now!'
      : `${truncateLine(`NOW: ${shortTopEvent}`, 28)}\n${truncateLine(
          nextHab
            ? `Next ${nextHab.startLabel}: ${nextHab.habitat.shortName}`
            : `Ends ${activeHab.windowLabel.split('-')[1]}`,
          28
        )}`;

    const habCardLines = activeSpawns.slice(0, 2).map((s) => {
      const cue = s.pvp ? `${s.pvp.league}#${s.pvp.rank} ${s.pvp.ivCue}` : s.shortTag;
      return truncateLine(`${s.shortName}${s.canBeShiny ? '*' : ''} ${cue}`, 28);
    });
    card_pvp =
      habCardLines.length > 0
        ? `${habLabel}: ${habCardLines.join('\n')}`
        : 'Check habitat spawns';

    exp_header = truncateLine(
      `${shortTopEvent} · ${feed.local.dateLabel} | ${habLabel} ${activeHab.minsLeft}m`,
      48
    );
    const nowNames = activeSpawns.slice(0, 4).map((s) => s.shortName).join(', ');
    const nextNames = nextSpawns.slice(0, 3).map((s) => s.shortName).join(', ');
    exp_events = [
      truncateLine(`• NOW ${activeHab.habitat.shortName}: ${nowNames}`, 48),
      nextHab
        ? truncateLine(`• NEXT ${nextHab.startLabel} ${nextHab.habitat.shortName}: ${nextNames}`, 48)
        : truncateLine(`• Window: ${activeHab.windowLabel} · ${eventDetails.bonuses?.slice(0, 2).join(' · ') || ''}`, 48),
    ].join('\n');

    const habRightRows = activeSpawns.slice(0, 3).map((s) => {
      if (s.pvp) {
        return formatPvpLine({ encounterName: s.name, ...s.pvp }, 19);
      }
      return truncateLine(`${compactName(s.name, 11)} ${s.shortTag}`, 19);
    });
    exp_pvp_right = [`${habLabel} CHASE:`, ...habRightRows].join('\n');

    const mightyNames = (habitatState.mightyList || []).slice(0, 3).map((m) => compactName(m.name, 10));
    const mightyPrefix = eventDetails.hasFinalSurge ? 'MIGHTY (5:45p):' : 'MIGHTY:';
    const line1 =
      mightyNames.length > 0
        ? truncateLine(`${mightyPrefix} ${mightyNames.join(', ')}`, 48)
        : truncateLine(`BONUSES: ${(eventDetails.bonuses || []).slice(0, 3).join(' · ')}`, 48);
    const line2 = truncateLine(
      `${(eventDetails.bonuses || []).slice(0, 2).join(' · ') || 'Safari Balls'} · Synced ${syncTime}`,
      48
    );
    exp_footer = `${line1}\n${line2}`;
  } else if (habitatState.mode === 'all_zones' && habitatState.allZones.length > 0) {
    const zones = eventDetails.habitats || [];
    const debuts = (eventDetails.shinyDebuts || []).slice(0, 3);
    const debutStr = debuts.length > 0 ? debuts.map((d) => `${d}*`).join(', ') : '';

    card_header = truncateLine(
      `${shortTopEvent} | ${zones.length} ZONES`,
      28
    );
    card_event = `${truncateLine(
      debutStr ? `DEBUTS: ${debutStr}` : `NOW: ${shortTopEvent}`,
      28
    )}\n${truncateLine(topEvent?.window || `${zones.length} physical habitats`, 28)}`;

    const zonePicks = zones.slice(0, 2).map((z) => {
      const top = rankHabitatSpawns(z.spawns, debutSet, metaIndex, league, focus)
        .slice(0, 2)
        .map((s) => s.shortName)
        .join(', ');
      return truncateLine(`${z.shortName}: ${top}`, 28);
    });
    card_pvp = zonePicks.join('\n') || 'Check physical habitats';

    exp_header = truncateLine(
      `${shortTopEvent} · ${feed.local.dateLabel} | ${zones.length} ZONES`,
      48
    );
    const bonusHead = (eventDetails.bonuses || []).slice(0, 2).join(' · ');
    exp_events = [
      truncateLine(
        debutStr ? `• SHINY DEBUTS: ${debutStr}` : `• ${shortTopEvent} (${topEvent?.window || 'Active'})`,
        48
      ),
      truncateLine(
        `• Walk-to zones active${bonusHead ? ` · ${bonusHead}` : ''}`,
        48
      ),
    ].join('\n');

    const zoneRightRows = zones.slice(0, 3).map((z) => {
      const zTag = z.shortName.slice(0, 3);
      const picks = rankHabitatSpawns(z.spawns, debutSet, metaIndex, league, focus).slice(0, 2);
      const two = picks.map((s) => compactName(s.name, 6).replace(/…$/, '')).join(',');
      if (`${zTag}:${two}`.length <= 19) return `${zTag}:${two}`;
      return truncateLine(`${zTag}:${compactName(picks[0]?.name || '', 14)}`, 19);
    });
    exp_pvp_right = ['ZONES (WALK-TO):', ...zoneRightRows].join('\n');

    const allBonuses = (eventDetails.bonuses || []).slice(0, 3).join(' · ');
    exp_footer = [
      truncateLine(allBonuses ? `BONUSES: ${allBonuses}` : 'Walk to any habitat zone', 48),
      truncateLine(`Pin a zone in Settings · Synced ${syncTime}`, 48),
    ].join('\n');
  } else if (habitatState.mode === 'single_zone' && habitatState.activeZone) {
    const z = habitatState.activeZone;
    const zSpawns = rankHabitatSpawns(z.spawns, debutSet, metaIndex, league, focus);
    const debuts = (eventDetails.shinyDebuts || []).slice(0, 3).map((d) => `${d}*`).join(', ');

    card_header = truncateLine(`${z.shortName.toUpperCase()} | ${feed.local.dateLabel}`, 28);
    card_event = `${truncateLine(`ZONE: ${z.name}`, 28)}\n${truncateLine(
      debuts ? `Debuts: ${debuts}` : topEvent?.window || 'Active',
      28
    )}`;

    const zCardLines = zSpawns.slice(0, 2).map((s) => {
      const cue = s.pvp ? `${s.pvp.league}#${s.pvp.rank} ${s.pvp.ivCue}` : s.shortTag;
      return truncateLine(`${s.shortName} ${cue}`.trim(), 28);
    });
    card_pvp = zCardLines.join('\n') || 'Zone spawns active';

    exp_header = truncateLine(
      `${shortTopEvent} · ${z.shortName} | ${feed.local.dateLabel}`,
      48
    );
    exp_events = [
      truncateLine(`• PINNED ZONE: ${z.name} (${topEvent?.window || 'Active'})`, 48),
      truncateLine(
        debuts ? `• DEBUTS: ${debuts}` : `• Top chases ranked by PvPoke & PvE`,
        48
      ),
    ].join('\n');

    const zRightRows = zSpawns.slice(0, 3).map((s) => {
      if (s.pvp) {
        return formatPvpLine({ encounterName: s.name, ...s.pvp }, 19);
      }
      return truncateLine(`${compactName(s.name, 11)} ${s.shortTag}`, 19);
    });
    exp_pvp_right = [`${z.shortName.slice(0, 12).toUpperCase()}:`, ...zRightRows].join('\n');

    const allBonuses = (eventDetails.bonuses || []).slice(0, 3).join(' · ');
    exp_footer = [
      truncateLine(allBonuses ? `BONUSES: ${allBonuses}` : 'Zone pinned in Settings', 48),
      truncateLine(`Switch zone in Settings · Synced ${syncTime}`, 48),
    ].join('\n');
  } else {
    // Standard Daily Mode (non-habitat events / weekly cadence / regular days)
    card_header = truncateLine(
      `POGO ${feed.local.dateLabel} | ${focusBadge}`,
      28
    );

    card_event = topEvent
      ? `${truncateLine(`NOW: ${shortTopEvent}`, 28)}\n${truncateLine(topEvent.window, 28)}`
      : 'NOW: Daily Spawn Rotation\nNo timed event active';

    const pvpLinesCard = selectedPvp
      .slice(0, 2)
      .map((p) => truncateLine(`${p.shortEncounter} ${p.league}#${p.rank} ${p.ivCue}`, 28));
    card_pvp =
      pvpLinesCard.length > 0
        ? `PVP: ${pvpLinesCard.join('\n')}`
        : 'PVP: Check GBL sets today';

    exp_header = truncateLine(
      `POGO DAILY · ${feed.local.dateLabel} | ${gblSuffix}`,
      48
    );

    const expEventLines = headlineEvents.slice(0, 2).map((e) =>
      truncateLine(`• ${shortenEventName(e.name)} (${e.window})`, 48)
    );
    exp_events =
      expEventLines.length > 0
        ? expEventLines.join('\n')
        : '• Standard daily spawns & raids';

    const expPvpRows = selectedPvp.slice(0, 3).map((p) => formatPvpLine(p, 19));
    exp_pvp_right =
      expPvpRows.length > 0
        ? ['PVP WATCH:', ...expPvpRows].join('\n')
        : 'PVP WATCH:\nNo top150 today';

    const topResearch = researchStandouts[0];
    const commDayBoss = rankedBosses.find((b) => b.flags.isCommDayHold);
    const footerLine1 = topResearch
      ? truncateLine(
          `TASK 100%: ${compactName(topResearch.name, 14)} L15=${topResearch.l15Hundo ?? '?'} (${topResearch.shortTag})`,
          48
        )
      : truncateLine('DAILY: Free Raid Pass + 800 Max Particles', 48);
    const footerLine2 = commDayBoss
      ? truncateLine(`HOLD CD: ${commDayBoss.shortName} · Synced ${syncTime}`, 48)
      : truncateLine(
          `PVPOKE:${metaIndex.source === 'pvpoke_live' ? 'LIVE' : 'CACHE'} · Synced ${syncTime}`,
          48
        );
    exp_footer = `${footerLine1}\n${footerLine2}`;
  }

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
      schemaVersion: '1.1.0',
      generatedAt: now.toISOString(),
      date: feed.local.isoDate,
      dateLabel: feed.local.dateLabel,
      tz: feed.local.tz,
      focus,
      league,
      zone: zonePref,
      gblSummary: feed.gblSummary,
      habitatState: {
        mode: habitatState.mode,
        activeName:
          habitatState.active?.habitat?.name ||
          habitatState.activeZone?.name ||
          null,
        nextName: habitatState.next?.habitat?.name || null,
        allZones: habitatState.allZones || [],
        shinyDebuts: eventDetails?.shinyDebuts || [],
        bonuses: eventDetails?.bonuses || [],
      },
      events: headlineEvents.map((e) => ({
        name: e.name,
        eventType: e.eventType,
        status: e.status,
        window: e.window,
        link: e.link || null,
      })),
      bosses: rankedBosses.slice(0, 8),
      pvpStandouts: selectedPvp.slice(0, 6),
      researchStandouts: researchStandouts.slice(0, 4),
      sources: {
        pvpoke: metaIndex.source,
        ...sourceStatus,
      },
    },
  };
}
