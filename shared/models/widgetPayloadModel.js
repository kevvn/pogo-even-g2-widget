/**
 * Pure Even Realities G2 Widget Payload Formatter Model.
 * Produces zero-ellipsis, shorthand-optimized text for Card (352x288)
 * and Expanded (576x288) containers, plus compact ~650B payload extraction.
 */

import { getHundoCpSheet } from './cpCalculatorModel.js';
import { parseDailyFeed } from './leekduckFeedModel.js';
import { resolveActiveHabitat } from './leekduckPageModel.js';
import { buildMetaIndex, evaluateSpeciesRelevance } from './pvpokeRankerModel.js';
import {
  abbreviateEvent,
  abbreviateIvCue,
  abbreviatePokemon,
  fitLine,
  packList,
  truncateUtf8,
  utf8ByteLength,
} from './shorthandModel.js';

export { utf8ByteLength };

const WIDGET_FIELD_KEYS = Object.freeze([
  'card_header',
  'card_event',
  'card_raids',
  'card_pvp',
  'exp_header',
  'exp_events',
  'exp_raids_left',
  'exp_pvp_right',
  'exp_footer',
]);

export function extractCompactFields(payload) {
  const out = {};
  for (const key of WIDGET_FIELD_KEYS) {
    out[key] = String(payload?.[key] ?? '');
  }
  return out;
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
  const shortName = abbreviatePokemon(b.name, 10);
  const base = `${shortName}${shiny} ${cpStr}`;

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
  const maxName = Math.max(5, maxChars - cpStr.length - shiny.length - 1);
  return fitLine(`${abbreviatePokemon(b.name, maxName)}${shiny} ${cpStr}`, maxChars);
}

function formatPvpLine(name, league, rank, ivCue, maxChars = 19) {
  const shortCue = abbreviateIvCue(ivCue, true);
  const fullCue = ivCue || '';
  const name9 = abbreviatePokemon(name, 9);
  const full = `${name9} ${league}#${rank} ${fullCue}`.trim();
  if (full.length <= maxChars) return full;

  const withShortCue = `${name9} ${league}#${rank} ${shortCue}`.trim();
  if (withShortCue.length <= maxChars) return withShortCue;

  const maxName = Math.max(4, maxChars - `${league}#${rank} ${shortCue}`.length - 1);
  const tighter = `${abbreviatePokemon(name, maxName)} ${league}#${rank} ${shortCue}`.trim();
  if (tighter.length <= maxChars) return tighter;

  return fitLine(`${abbreviatePokemon(name, 10)} ${league}#${rank}`, maxChars);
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
      shortName: abbreviatePokemon(name, 9),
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

  return buildWithMetaIndex({
    rawEvents,
    rawRaids,
    rawResearch,
    eventDetails,
    pvpoke,
    options: { focus, league, tz, zonePref, pinnedList },
    now,
    sourceStatus,
  });
}

function buildWithMetaIndex({
  rawEvents,
  rawRaids,
  rawResearch,
  eventDetails,
  pvpoke,
  options,
  now,
  sourceStatus,
}) {
  const { focus, league, tz, zonePref, pinnedList } = options;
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

    rankedBosses.push({
      name: entry.name,
      shortName: abbreviatePokemon(entry.name, 10),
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
      rankScore: tierPts + pveBoost,
    });
  }

  rankedBosses.sort((a, b) => b.rankScore - a.rankScore);

  const topBossKeys = new Set();
  for (const b of rankedBosses.slice(0, 3)) {
    topBossKeys.add(b.name.toLowerCase());
    if (b.dexId) topBossKeys.add(`dex:${b.dexId}:${b.isShadow}`);
  }

  // 2. PvPoke Standouts (deduplicated from top raid bosses)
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
      sourceKind === 'event' ? 22 : sourceKind === 'research' ? 16 : 8;
    const rankWeight = Math.max(1, 155 - ev.pvp.rank);
    const pvpFocusWeight = focus === 'pvp' ? 25 : 0;

    pvpCandidates.push({
      encounterName: name,
      shortEncounter: abbreviatePokemon(name, 9),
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

  // 3. Research Standouts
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

  // 4. Events & Habitat State
  const focusEvents = feed.events.filter(
    (e) =>
      e.eventType !== 'go-battle-league' &&
      e.eventType !== 'season' &&
      e.eventType !== 'go-pass'
  );
  const headlineEvents = (focusEvents.length > 0 ? focusEvents : feed.events).slice(0, 3);
  const topEvent = headlineEvents[0];
  const shortTopEvent = topEvent ? abbreviateEvent(topEvent.name) : 'Daily Rotation';

  const habitatState = resolveActiveHabitat(eventDetails, {
    localHour: feed.local.hour,
    localMinute: feed.local.minute,
    weekdayIdx: feed.local.weekdayIdx,
    zonePref,
  });

  // 5. Base Raid Strings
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

  // 6. Format Header, Event, Habitat/PvP, and Footer
  let card_header;
  let card_event;
  let card_pvp;
  let exp_header;
  let exp_events;
  let exp_pvp_right;
  let exp_footer;

  if (habitatState.mode === 'rotating' && habitatState.active) {
    const activeHab = habitatState.active;
    const nextHab = habitatState.next;
    const isPreRoll = habitatState.isPreRollover && Boolean(nextHab);
    const primaryHab = isPreRoll ? nextHab.habitat : activeHab.habitat;

    const primarySpawns = rankHabitatSpawns(
      primaryHab.spawns,
      debutSet,
      metaIndex,
      league,
      focus
    );
    const activeSpawns = rankHabitatSpawns(
      activeHab.habitat.spawns,
      debutSet,
      metaIndex,
      league,
      focus
    );
    const nextSpawns = nextHab
      ? rankHabitatSpawns(nextHab.habitat.spawns, debutSet, metaIndex, league, focus)
      : [];

    const habLabel = primaryHab.shortName.toUpperCase();

    if (isPreRoll) {
      const shortDate = feed.local.dateLabel.replace(/^[A-Za-z]{3}\s+/, '');
      const fullPre = `${feed.local.dateLabel} | NEXT ${habLabel} ${activeHab.minsLeft}m`;
      card_header = fitLine(
        fullPre.length <= 28
          ? fullPre
          : `${shortDate} | NEXT ${habLabel} ${activeHab.minsLeft}m`,
        28
      );
      card_event = `${fitLine(`PREP ${nextHab.startLabel}: ${nextHab.habitat.shortName}`, 28)}\n${fitLine(
        `${activeHab.habitat.shortName} ends in ${activeHab.minsLeft}m`,
        28
      )}`;
    } else {
      card_header = fitLine(
        `${feed.local.dateLabel} | ${habLabel} ${activeHab.minsLeft}m`,
        28
      );
      card_event = habitatState.isMightySurge
        ? 'MIGHTY SURGE! 5:45-6p\nUse Safari Balls now!'
        : `${fitLine(`NOW: ${shortTopEvent}`, 28)}\n${fitLine(
            nextHab
              ? `Next ${nextHab.startLabel}: ${nextHab.habitat.shortName}`
              : `Ends ${activeHab.windowLabel.split('-')[1]}`,
            28
          )}`;
    }

    const habCardLines = primarySpawns.slice(0, 2).map((s) => {
      const cue = s.pvp ? `${s.pvp.league}#${s.pvp.rank} ${abbreviateIvCue(s.pvp.ivCue, true)}` : s.shortTag;
      return fitLine(`${s.shortName}${s.canBeShiny ? '*' : ''} ${cue}`, 28);
    });
    card_pvp =
      habCardLines.length > 0
        ? `${isPreRoll ? `NEXT ${habLabel}` : habLabel}: ${habCardLines.join('\n')}`
        : 'Check habitat spawns';

    exp_header = fitLine(
      isPreRoll
        ? `${shortTopEvent} · NEXT ${habLabel} in ${activeHab.minsLeft}m`
        : `${shortTopEvent} · ${feed.local.dateLabel} | ${habLabel} ${activeHab.minsLeft}m`,
      48
    );

    const activeNames = packList(
      activeSpawns.map((s) => s.shortName),
      ', ',
      36 - activeHab.habitat.shortName.length
    );
    const nextNames = nextHab
      ? packList(
          nextSpawns.map((s) => s.shortName),
          ', ',
          34 - nextHab.habitat.shortName.length
        )
      : '';

    exp_events = [
      fitLine(`• NOW ${activeHab.habitat.shortName}: ${activeNames}`, 48),
      nextHab
        ? fitLine(`• NEXT ${nextHab.startLabel} ${nextHab.habitat.shortName}: ${nextNames}`, 48)
        : fitLine(`• ${activeHab.windowLabel} · ${(eventDetails.bonuses || []).slice(0, 2).join(' · ')}`, 48),
    ].join('\n');

    const habRightRows = primarySpawns.slice(0, 3).map((s) => {
      if (s.pvp) {
        return formatPvpLine(s.name, s.pvp.league, s.pvp.rank, s.pvp.ivCue, 19);
      }
      return fitLine(`${abbreviatePokemon(s.name, 11)} ${s.shortTag}`, 19);
    });
    exp_pvp_right = [
      fitLine(isPreRoll ? `NEXT ${habLabel}:` : `${habLabel} CHASE:`, 19),
      ...habRightRows,
    ].join('\n');

    const mightyShort = (habitatState.mightyList || []).map((m) =>
      abbreviatePokemon(m.name, 8)
    );
    const mightyPrefix = eventDetails.hasFinalSurge ? 'MIGHTY (5:45p):' : 'MIGHTY:';
    const mightyStr = packList(mightyShort, ', ', 48 - mightyPrefix.length - 1);
    const line1 =
      mightyShort.length > 0
        ? fitLine(`${mightyPrefix} ${mightyStr}`, 48)
        : fitLine(`BONUSES: ${(eventDetails.bonuses || []).slice(0, 3).join(' · ')}`, 48);
    const line2 = fitLine(
      `${(eventDetails.bonuses || []).slice(0, 3).join(' · ') || 'Safari'} · Sync ${syncTime}`,
      48
    );
    exp_footer = `${line1}\n${line2}`;
  } else if (habitatState.mode === 'all_zones' && habitatState.allZones.length > 0) {
    const zones = eventDetails.habitats || [];
    const debutTokens = (eventDetails.shinyDebuts || []).map(
      (d) => `${abbreviatePokemon(d, 9)}*`
    );
    const cardDebuts = packList(debutTokens, ', ', 20);
    const expDebuts = packList(debutTokens, ', ', 32);

    card_header = fitLine(`${shortTopEvent} | ${zones.length} ZONES`, 28);
    card_event = `${fitLine(
      cardDebuts ? `DEBUTS: ${cardDebuts}` : `NOW: ${shortTopEvent}`,
      28
    )}\n${fitLine(topEvent?.window || `${zones.length} zones active`, 28)}`;

    const zonePicks = zones.slice(0, 2).map((z) => {
      const top = rankHabitatSpawns(z.spawns, debutSet, metaIndex, league, focus)
        .slice(0, 2)
        .map((s) => s.shortName);
      return fitLine(`${z.shortName}: ${packList(top, ', ', 18)}`, 28);
    });
    card_pvp = zonePicks.join('\n') || 'Check physical habitats';

    exp_header = fitLine(
      `${shortTopEvent} · ${feed.local.dateLabel} | ${zones.length} ZONES`,
      48
    );
    const bonusHead = packList(eventDetails.bonuses || [], ' · ', 26);
    exp_events = [
      fitLine(
        expDebuts ? `• SHINY DEBUTS: ${expDebuts}` : `• ${shortTopEvent} (${topEvent?.window || 'Active'})`,
        48
      ),
      fitLine(`• Walk-to zones${bonusHead ? ` · ${bonusHead}` : ''}`, 48),
    ].join('\n');

    const zoneRightRows = zones.slice(0, 3).map((z) => {
      const zTag = z.shortName.slice(0, 3);
      const picks = rankHabitatSpawns(z.spawns, debutSet, metaIndex, league, focus)
        .slice(0, 2)
        .map((s) => abbreviatePokemon(s.name, 7));
      return `${zTag}:${packList(picks, ',', 15)}`;
    });
    exp_pvp_right = ['ZONES (WALK-TO):', ...zoneRightRows].join('\n');

    const allBonuses = packList(eventDetails.bonuses || [], ' · ', 38);
    exp_footer = [
      fitLine(allBonuses ? `BONUS: ${allBonuses}` : 'Walk to any habitat zone', 48),
      fitLine(`Pin zone in Settings · Sync ${syncTime}`, 48),
    ].join('\n');
  } else if (habitatState.mode === 'single_zone' && habitatState.activeZone) {
    const z = habitatState.activeZone;
    const zSpawns = rankHabitatSpawns(z.spawns, debutSet, metaIndex, league, focus);
    const debutTokens = (eventDetails.shinyDebuts || []).map(
      (d) => `${abbreviatePokemon(d, 9)}*`
    );
    const cardDebuts = packList(debutTokens, ', ', 20);
    const expDebuts = packList(debutTokens, ', ', 36);

    card_header = fitLine(`${z.shortName.toUpperCase()} | ${feed.local.dateLabel}`, 28);
    card_event = `${fitLine(`ZONE: ${z.name}`, 28)}\n${fitLine(
      cardDebuts ? `Debuts: ${cardDebuts}` : topEvent?.window || 'Active',
      28
    )}`;

    const zCardLines = zSpawns.slice(0, 2).map((s) => {
      const cue = s.pvp ? `${s.pvp.league}#${s.pvp.rank} ${abbreviateIvCue(s.pvp.ivCue, true)}` : s.shortTag;
      return fitLine(`${s.shortName} ${cue}`.trim(), 28);
    });
    card_pvp = zCardLines.join('\n') || 'Zone spawns active';

    exp_header = fitLine(`${shortTopEvent} · ${z.shortName} | ${feed.local.dateLabel}`, 48);
    exp_events = [
      fitLine(`• ZONE: ${z.name} (${topEvent?.window || 'Active'})`, 48),
      fitLine(expDebuts ? `• DEBUTS: ${expDebuts}` : '• Top chases by PvPoke & PvE', 48),
    ].join('\n');

    const zRightRows = zSpawns.slice(0, 3).map((s) => {
      if (s.pvp) {
        return formatPvpLine(s.name, s.pvp.league, s.pvp.rank, s.pvp.ivCue, 19);
      }
      return fitLine(`${abbreviatePokemon(s.name, 11)} ${s.shortTag}`, 19);
    });
    exp_pvp_right = [`${z.shortName.slice(0, 12).toUpperCase()}:`, ...zRightRows].join('\n');

    const allBonuses = packList(eventDetails.bonuses || [], ' · ', 38);
    exp_footer = [
      fitLine(allBonuses ? `BONUS: ${allBonuses}` : 'Zone pinned in Settings', 48),
      fitLine(`Switch zone in Settings · Sync ${syncTime}`, 48),
    ].join('\n');
  } else {
    card_header = fitLine(`POGO ${feed.local.dateLabel} | ${focusBadge}`, 28);
    card_event = topEvent
      ? `${fitLine(`NOW: ${shortTopEvent}`, 28)}\n${fitLine(topEvent.window, 28)}`
      : 'NOW: Daily Spawn Rotation\nNo timed event active';

    const pvpLinesCard = selectedPvp
      .slice(0, 2)
      .map((p) => fitLine(`${p.shortEncounter} ${p.league}#${p.rank} ${abbreviateIvCue(p.ivCue, true)}`, 28));
    card_pvp =
      pvpLinesCard.length > 0
        ? `PVP: ${pvpLinesCard.join('\n')}`
        : 'PVP: Check GBL sets today';

    exp_header = fitLine(`POGO DAILY · ${feed.local.dateLabel} | ${gblSuffix}`, 48);

    const expEventLines = headlineEvents
      .slice(0, 2)
      .map((e) => fitLine(`• ${abbreviateEvent(e.name)} (${e.window})`, 48));
    exp_events =
      expEventLines.length > 0
        ? expEventLines.join('\n')
        : '• Standard daily spawns & raids';

    const expPvpRows = selectedPvp
      .slice(0, 3)
      .map((p) => formatPvpLine(p.encounterName, p.league, p.rank, p.ivCue, 19));
    exp_pvp_right =
      expPvpRows.length > 0
        ? ['PVP WATCH:', ...expPvpRows].join('\n')
        : 'PVP WATCH:\nNo top150 today';

    const topResearch = researchStandouts[0];
    const commDayBoss = rankedBosses.find((b) => b.flags.isCommDayHold);
    const footerLine1 = topResearch
      ? fitLine(
          `TASK 100%: ${abbreviatePokemon(topResearch.name, 12)} L15=${topResearch.l15Hundo ?? '?'} (${topResearch.shortTag})`,
          48
        )
      : fitLine('DAILY: Free Raid Pass + 800 Max Particles', 48);
    const footerLine2 = commDayBoss
      ? fitLine(`HOLD CD: ${commDayBoss.shortName} · Sync ${syncTime}`, 48)
      : fitLine(`PVPOKE:${metaIndex.source === 'pvpoke_prebaked' ? 'BAKED' : 'LIVE'} · Sync ${syncTime}`, 48);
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
      schemaVersion: '1.2.0',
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
        isPreRollover: Boolean(habitatState.isPreRollover),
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
