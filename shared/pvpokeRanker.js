/**
 * Runtime-agnostic PvPoke + pokemon_go_organizer Meta Ranker.
 * Ranks species (and their evolved families) across GL, UL, ML, and PvE Raid DPS.
 */

import organizerMeta from './data/organizerMeta.json' with { type: 'json' };
import {
  getFamilyDexIds,
  getSpeciesByDexId,
  resolvePokemonStats,
  stripVariantDecorators,
} from './cpCalculator.js';

export const PVPOKE_URLS = Object.freeze({
  gl: 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-1500.json',
  ul: 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-2500.json',
  ml: 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-10000.json',
  gamemaster: 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/gamemaster/pokemon.json',
});

const MAX_OUT_XL_SET = new Set(
  (organizerMeta.pvpMaxOutXlSpecies || []).map((s) => s.toLowerCase())
);
const COMM_DAY_SET = new Set(
  (organizerMeta.communityDayHoldSpecies || []).map((s) => s.toLowerCase())
);
const RARE_TRADE_SET = new Set(
  (organizerMeta.rareTradeRerollSpecies || []).map((s) => s.toLowerCase())
);
const PVE_S_PLUS_SET = new Set(
  (organizerMeta.pveTierSPlus || []).map((s) => s.toLowerCase())
);
const PVE_S_SET = new Set(
  (organizerMeta.pveTierS || []).map((s) => s.toLowerCase())
);
const PVE_TOP30_SET = new Set(organizerMeta.snapshot?.pve?.top30Overall || []);
const PVE_SHADOW_SET = new Set(organizerMeta.snapshot?.pve?.topShadow || []);
const PVE_MEGA_SET = new Set(organizerMeta.snapshot?.pve?.topMegaEvolved || []);
const MAX_ATTACKER_SET = new Set(organizerMeta.snapshot?.maxBattles?.attackers || []);
const MAX_TANK_SET = new Set(organizerMeta.snapshot?.maxBattles?.tanksAndHealers || []);

export function normalizeSpeciesId(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Normalizes a name like "Shadow Dialga" or "Alolan Diglett" into PvPoke speciesId candidates.
 */
function buildSpeciesIdCandidates(name, isShadow = false) {
  const rawLow = String(name || '').trim().toLowerCase();
  const shadow = isShadow || rawLow.startsWith('shadow ');
  const base = stripVariantDecorators(rawLow);

  const candidates = [];
  const pushSlug = (s) => {
    const clean = s
      .replace(/\(alola[^)]*\)/gi, ' alolan')
      .replace(/\(galar[^)]*\)/gi, ' galarian')
      .replace(/\(hisui[^)]*\)/gi, ' hisuian')
      .replace(/\(paldea[^)]*\)/gi, ' paldean')
      .replace(/\(origin\)/gi, ' origin')
      .replace(/\(altered\)/gi, ' altered')
      .replace(/\(therian\)/gi, ' therian')
      .replace(/\(incarnate\)/gi, ' incarnate')
      .replace(/\(dusk mane\)/gi, ' dusk mane')
      .replace(/\(dawn wings\)/gi, ' dawn wings')
      .replace(/\(crowned sword\)/gi, ' crowned sword')
      .replace(/\(crowned shield\)/gi, ' crowned shield')
      .replace(/\(female\)/gi, ' female')
      .replace(/\(male\)/gi, ' male');

    const slug = normalizeSpeciesId(clean);
    if (slug) {
      if (shadow) candidates.push(`${slug}_shadow`);
      candidates.push(slug);
    }
  };

  pushSlug(base);
  if (base.startsWith('alolan ')) {
    pushSlug(`${base.slice(7)} alolan`);
  } else if (base.startsWith('galarian ')) {
    pushSlug(`${base.slice(9)} galarian`);
  } else if (base.startsWith('hisuian ')) {
    pushSlug(`${base.slice(8)} hisuian`);
  } else if (base.startsWith('paldean ')) {
    pushSlug(`${base.slice(8)} paldean`);
  } else if (base.startsWith('origin ')) {
    pushSlug(`${base.slice(7)} origin`);
  }

  return [...new Set(candidates)];
}

function buildFallbackMetaIndex() {
  const leagues = { gl: new Map(), ul: new Map(), ml: new Map() };
  const byDex = { gl: new Map(), ul: new Map(), ml: new Map() };

  for (const [leagueKey, mapObj] of [
    ['gl', organizerMeta.fallbackPvp?.gl || {}],
    ['ul', organizerMeta.fallbackPvp?.ul || {}],
    ['ml', organizerMeta.fallbackPvp?.ml || {}],
  ]) {
    for (const [name, rank] of Object.entries(mapObj)) {
      const resolved = resolvePokemonStats(name);
      const speciesId = normalizeSpeciesId(name);
      const isShadow = name.toLowerCase().includes('shadow');
      const ivCue =
        leagueKey === 'ml'
          ? '15A'
          : MAX_OUT_XL_SET.has(name.toLowerCase())
            ? 'XL 15s'
            : 'LowAtk';
      const entry = {
        speciesId,
        speciesName: name,
        dex: resolved?.dexId || null,
        rank,
        isShadow,
        ivCue,
        league: leagueKey.toUpperCase(),
      };
      leagues[leagueKey].set(speciesId, entry);
      if (entry.dex) {
        const existing = byDex[leagueKey].get(entry.dex);
        if (!existing || rank < existing.rank) {
          byDex[leagueKey].set(entry.dex, entry);
        }
      }
    }
  }

  return {
    source: 'organizer_fallback',
    leagues,
    byDex,
  };
}

/**
 * Builds an indexed PvPoke Top 100 lookup across GL/UL/ML using live PvPoke JSON
 * (and gamemaster defaultIVs) with automatic fallback to organizerMeta.json.
 */
export function buildMetaIndex({
  glRankings = null,
  ulRankings = null,
  mlRankings = null,
  gamemaster = null,
  topN = 150,
} = {}) {
  const hasLive =
    Array.isArray(glRankings) || Array.isArray(ulRankings) || Array.isArray(mlRankings);
  if (!hasLive) {
    return buildFallbackMetaIndex();
  }

  const gmById = new Map();
  for (const g of gamemaster || []) {
    if (g?.speciesId) gmById.set(g.speciesId, g);
  }

  const leagues = { gl: new Map(), ul: new Map(), ml: new Map() };
  const byDex = { gl: new Map(), ul: new Map(), ml: new Map() };

  const indexLeague = (list, key, cpKey) => {
    const slice = Array.isArray(list) ? list.slice(0, topN) : [];
    slice.forEach((item, idx) => {
      const rank = idx + 1;
      const speciesId = item.speciesId;
      if (!speciesId) return;
      const gm = gmById.get(speciesId);
      const tags = Array.isArray(gm?.tags) ? gm.tags : [];
      const isShadow = tags.includes('shadow') || speciesId.endsWith('_shadow');
      const speciesName = item.speciesName || gm?.speciesName || speciesId;
      const dex = Number.isInteger(gm?.dex)
        ? gm.dex
        : resolvePokemonStats(speciesName)?.dexId || null;

      let ivCue = key === 'ml' ? '15A' : 'LowAtk';
      if (key !== 'ml') {
        const defaultIv = gm?.defaultIVs?.[cpKey];
        const baseClean = stripVariantDecorators(speciesName.replace(/\(.*?\)/g, '')).trim();
        if (Array.isArray(defaultIv) && typeof defaultIv[1] === 'number') {
          ivCue = defaultIv[1] >= 12 ? 'XL 15s' : defaultIv[1] <= 5 ? 'LowAtk' : 'MidAtk';
        } else if (MAX_OUT_XL_SET.has(baseClean.toLowerCase())) {
          ivCue = 'XL 15s';
        }
      }

      const entry = {
        speciesId,
        speciesName,
        dex,
        rank,
        isShadow,
        ivCue,
        league: key.toUpperCase(),
        rating: item.rating ?? null,
      };
      leagues[key].set(speciesId, entry);
      if (dex) {
        const listForDex = byDex[key].get(dex) || [];
        listForDex.push(entry);
        byDex[key].set(dex, listForDex);
      }
    });
  };

  indexLeague(glRankings, 'gl', 'cp1500');
  indexLeague(ulRankings, 'ul', 'cp2500');
  indexLeague(mlRankings, 'ml', 'cp10000');

  return {
    source: 'pvpoke_live',
    leagues,
    byDex,
  };
}

function findLeagueMatches(speciesName, isShadow, resolved, metaIndex) {
  const candidates = buildSpeciesIdCandidates(speciesName, isShadow);
  const matches = [];

  for (const key of ['gl', 'ul', 'ml']) {
    let found = null;
    for (const cand of candidates) {
      if (!isShadow && cand.endsWith('_shadow')) continue;
      const direct = metaIndex.leagues[key].get(cand);
      if (direct) {
        if (!isShadow && direct.isShadow) continue;
        found = direct;
        break;
      }
    }

    // Check family evolutions via dex ID (e.g. Inkay -> Malamar, Frillish -> Jellicent)
    if (!found && resolved?.dexId) {
      const famDexes = getFamilyDexIds(resolved.dexId);
      let bestFam = null;
      for (const fDex of famDexes) {
        const rawEntries = metaIndex.byDex[key].get(fDex);
        const entries = Array.isArray(rawEntries)
          ? rawEntries
          : rawEntries
            ? [rawEntries]
            : [];
        for (const e of entries) {
          // Strictly prevent non-shadow wild encounters from matching Shadow PvPoke rankings
          if (!isShadow && e.isShadow) continue;
          if (!bestFam) {
            bestFam = e;
          } else if (isShadow) {
            if (e.isShadow && !bestFam.isShadow) bestFam = e;
            else if (e.isShadow === bestFam.isShadow && e.rank < bestFam.rank) bestFam = e;
          } else if (e.rank < bestFam.rank) {
            bestFam = e;
          }
        }
      }
      if (bestFam) found = bestFam;
    }

    if (found) matches.push(found);
  }

  return matches;
}

function resolvePveAnalytics(speciesName, resolved) {
  const analyticsMap = organizerMeta.pveRaidAnalytics || {};
  const famMapping = organizerMeta.pveFamilyMapping || {};

  const tryNames = [
    speciesName,
    stripVariantDecorators(speciesName),
    resolved?.canonicalName || resolved?.name,
  ].filter(Boolean);

  for (const n of tryNames) {
    if (analyticsMap[n]) return analyticsMap[n];
    if (famMapping[n] && analyticsMap[famMapping[n]]) {
      return analyticsMap[famMapping[n]];
    }
    const low = n.toLowerCase();
    for (const [k, v] of Object.entries(analyticsMap)) {
      if (k.toLowerCase() === low) return v;
    }
  }

  // Check family dexes against meta_snapshot PvE top30 / Shadow / Mega
  if (resolved?.dexId) {
    const fam = getFamilyDexIds(resolved.dexId);
    for (const d of fam) {
      const sp = getSpeciesByDexId(d);
      if (sp && analyticsMap[sp.name]) return analyticsMap[sp.name];
    }
  }
  return null;
}

/**
 * Evaluates a Pokémon encounter against PvPoke rankings, Dialgadex PvE analytics,
 * Max Battle utility, Community Day Hold, and Trade Reroll flags.
 */
export function evaluateSpeciesRelevance(
  speciesName,
  {
    isShadow = false,
    isShinyDebut = false,
    metaIndex = buildMetaIndex(),
    leagueFilter = 'all',
  } = {}
) {
  const shadow = Boolean(
    isShadow || String(speciesName || '').toLowerCase().includes('shadow ')
  );
  const resolved = resolvePokemonStats(speciesName);
  const baseName = stripVariantDecorators(speciesName).toLowerCase();

  // 1. PvP Evaluation
  const pvpMatches = findLeagueMatches(speciesName, shadow, resolved, metaIndex);
  const filteredMatches =
    leagueFilter !== 'all'
      ? pvpMatches.filter((m) => m.league.toLowerCase() === leagueFilter.toLowerCase())
      : pvpMatches;
  const activePool = filteredMatches.length > 0 ? filteredMatches : pvpMatches;
  activePool.sort((a, b) => a.rank - b.rank);
  const bestPvp = activePool[0] || null;

  // 2. PvE Evaluation
  const analytics = resolvePveAnalytics(speciesName, resolved);
  const edps = analytics
    ? shadow && analytics.shadow_edps
      ? analytics.shadow_edps
      : analytics.regular_edps
    : 0;

  let pveTier = null;
  if (edps >= 30 || PVE_S_PLUS_SET.has(baseName)) {
    pveTier = 'S+';
  } else if (edps >= 25 || PVE_S_SET.has(baseName)) {
    pveTier = 'S';
  } else if (resolved?.dexId && PVE_TOP30_SET.has(resolved.dexId)) {
    pveTier = 'A+';
  } else if (shadow && resolved?.dexId && PVE_SHADOW_SET.has(resolved.dexId)) {
    pveTier = 'S';
  } else if (
    String(speciesName || '').toLowerCase().includes('mega ') &&
    resolved?.dexId &&
    PVE_MEGA_SET.has(resolved.dexId)
  ) {
    pveTier = 'Mega';
  }

  const isMaxMeta =
    Boolean(resolved?.dexId) &&
    (MAX_ATTACKER_SET.has(resolved.dexId) || MAX_TANK_SET.has(resolved.dexId));

  // 3. Organizer Flags
  const famNames = (resolved?.familyDexes || [])
    .map((id) => getSpeciesByDexId(id)?.name?.toLowerCase())
    .filter(Boolean);
  const namesToCheck = [baseName, ...famNames];
  const isCommDayHold = namesToCheck.some((n) => COMM_DAY_SET.has(n));
  const isRareTrade = namesToCheck.some((n) => RARE_TRADE_SET.has(n));

  // 4. Composite Score
  let score = 0;
  if (pveTier === 'S+') score += 70;
  else if (pveTier === 'S') score += 55;
  else if (pveTier === 'A+' || pveTier === 'Mega') score += 42;
  if (isMaxMeta) score += 20;

  if (bestPvp) {
    const rankBoost = Math.max(8, 65 - Math.floor(bestPvp.rank * 0.55));
    const matchesRequestedLeague =
      leagueFilter !== 'all' &&
      bestPvp.league.toLowerCase() === leagueFilter.toLowerCase();
    score += matchesRequestedLeague ? rankBoost + 30 : rankBoost;
  }
  if (shadow) score += 10;
  if (isCommDayHold) score += 8;
  if (isShinyDebut) score += 40;

  // 5. Concise Badge for Even G2 20px font
  let shortTag = '';
  if (bestPvp && pveTier) {
    shortTag = `${bestPvp.league}#${bestPvp.rank} ${pveTier}`;
  } else if (bestPvp) {
    shortTag = `${bestPvp.league}#${bestPvp.rank}`;
  } else if (pveTier) {
    shortTag = `PvE ${pveTier}`;
  } else if (isMaxMeta) {
    shortTag = 'MaxMeta';
  } else if (isShinyDebut) {
    shortTag = 'New*';
  } else if (isCommDayHold) {
    shortTag = 'Legacy';
  }

  return {
    pvp: bestPvp
      ? {
          league: bestPvp.league,
          rank: bestPvp.rank,
          targetName: bestPvp.speciesName,
          ivCue: bestPvp.ivCue,
          allLeagues: pvpMatches.map((m) => ({
            league: m.league,
            rank: m.rank,
            ivCue: m.ivCue,
          })),
        }
      : null,
    pve: pveTier
      ? {
          tier: pveTier,
          edps: edps || null,
          partyPower: analytics?.party_power || null,
          signatureMove: analytics?.signature_move || null,
        }
      : null,
    isMaxMeta,
    flags: {
      isCommDayHold,
      isRareTrade,
    },
    score,
    shortTag,
  };
}
