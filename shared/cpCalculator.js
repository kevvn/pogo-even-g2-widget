/**
 * Runtime-agnostic Pokémon GO CP & 100% IV (Hundo) Calculator.
 * Derived from PokemonGoDexSearchTool `cpCalculatorModel.js` + `pokedex.json`.
 */

import pokedexCompact from './data/pokedexCompact.json' with { type: 'json' };

export const CPM_TABLE = Object.freeze({
  15: 0.51739395, // Field Research / Weekly Breakthrough
  20: 0.5974,     // Standard Raid, Egg Hatch, Max Battle (D-Max / G-Max), GBL
  25: 0.667934,   // Weather-Boosted Raid & Shadow Raid
  30: 0.7317,     // Wild Non-Weather-Boosted Max
  35: 0.76156384, // Wild Weather-Boosted Max
  40: 0.7903,     // Level 40 Pre-XL Cap
  50: 0.84029999, // Level 50 XL Max
  51: 0.84529999, // Level 50 + Best Buddy
});

export const SPECIAL_FORM_STATS = Object.freeze({
  'origin dialga': {
    name: 'Origin Dialga',
    dexId: 483,
    types: ['steel', 'dragon'],
    stats: { atk: 270, def: 225, sta: 205 },
  },
  'dialga (origin)': {
    name: 'Origin Dialga',
    dexId: 483,
    types: ['steel', 'dragon'],
    stats: { atk: 270, def: 225, sta: 205 },
  },
  'origin palkia': {
    name: 'Origin Palkia',
    dexId: 484,
    types: ['water', 'dragon'],
    stats: { atk: 286, def: 223, sta: 189 },
  },
  'palkia (origin)': {
    name: 'Origin Palkia',
    dexId: 484,
    types: ['water', 'dragon'],
    stats: { atk: 286, def: 223, sta: 189 },
  },
  'giratina (origin)': {
    name: 'Giratina (Origin)',
    dexId: 487,
    types: ['ghost', 'dragon'],
    stats: { atk: 225, def: 187, sta: 284 },
  },
  'origin giratina': {
    name: 'Giratina (Origin)',
    dexId: 487,
    types: ['ghost', 'dragon'],
    stats: { atk: 225, def: 187, sta: 284 },
  },
  'giratina (altered)': {
    name: 'Giratina (Altered)',
    dexId: 487,
    types: ['ghost', 'dragon'],
    stats: { atk: 187, def: 225, sta: 284 },
  },
  'dusk mane necrozma': {
    name: 'Dusk Mane Necrozma',
    dexId: 800,
    types: ['psychic', 'steel'],
    stats: { atk: 277, def: 220, sta: 200 },
  },
  'necrozma (dusk mane)': {
    name: 'Dusk Mane Necrozma',
    dexId: 800,
    types: ['psychic', 'steel'],
    stats: { atk: 277, def: 220, sta: 200 },
  },
  'dawn wings necrozma': {
    name: 'Dawn Wings Necrozma',
    dexId: 800,
    types: ['psychic', 'ghost'],
    stats: { atk: 277, def: 220, sta: 200 },
  },
  'necrozma (dawn wings)': {
    name: 'Dawn Wings Necrozma',
    dexId: 800,
    types: ['psychic', 'ghost'],
    stats: { atk: 277, def: 220, sta: 200 },
  },
  'black kyurem': {
    name: 'Black Kyurem',
    dexId: 646,
    types: ['dragon', 'ice'],
    stats: { atk: 310, def: 183, sta: 245 },
  },
  'white kyurem': {
    name: 'White Kyurem',
    dexId: 646,
    types: ['dragon', 'ice'],
    stats: { atk: 310, def: 183, sta: 245 },
  },
  'zacian (crowned sword)': {
    name: 'Zacian (Crowned Sword)',
    dexId: 888,
    types: ['fairy', 'steel'],
    stats: { atk: 332, def: 240, sta: 192 },
  },
  'zamazenta (crowned shield)': {
    name: 'Zamazenta (Crowned Shield)',
    dexId: 889,
    types: ['fighting', 'steel'],
    stats: { atk: 250, def: 292, sta: 192 },
  },
  'landorus (therian)': {
    name: 'Landorus (Therian)',
    dexId: 645,
    types: ['ground', 'flying'],
    stats: { atk: 289, def: 179, sta: 205 },
  },
  'thundurus (therian)': {
    name: 'Thundurus (Therian)',
    dexId: 642,
    types: ['electric', 'flying'],
    stats: { atk: 295, def: 161, sta: 188 },
  },
  'tornadus (therian)': {
    name: 'Tornadus (Therian)',
    dexId: 641,
    types: ['flying'],
    stats: { atk: 238, def: 189, sta: 188 },
  },
  'deoxys (defense)': {
    name: 'Deoxys (Defense)',
    dexId: 386,
    types: ['psychic'],
    stats: { atk: 144, def: 330, sta: 137 },
  },
  'hoopa (unbound)': {
    name: 'Hoopa (Unbound)',
    dexId: 720,
    types: ['psychic', 'dark'],
    stats: { atk: 311, def: 191, sta: 173 },
  },
});

export const VARIANT_PREFIXES = [
  'gigantamax ',
  'g-max ',
  'gmax ',
  'dynamax ',
  'd-max ',
  'dmax ',
  'shadow ',
  'primal ',
  'super mega ',
  'mega ',
];

const VARIANT_SUFFIXES = [' x', ' y', ' z'];

const REGIONAL_PREFIXES = ['alolan ', 'galarian ', 'hisuian ', 'paldean '];

function buildDexLookup(list) {
  const byExactLower = new Map();
  const bySlug = new Map();
  const byId = new Map();

  for (const p of list || []) {
    if (!p?.name) continue;
    const lower = p.name.toLowerCase();
    const slug = lower.replace(/[^a-z0-9]/g, '');
    byExactLower.set(lower, p);
    if (!bySlug.has(slug)) bySlug.set(slug, p);
    if (Number.isInteger(p.id)) byId.set(p.id, p);
  }
  return { byExactLower, bySlug, byId };
}

const DEX_LOOKUP = buildDexLookup(pokedexCompact);

export function getSpeciesByDexId(dexId) {
  return DEX_LOOKUP.byId.get(dexId) || null;
}

export function getFamilyDexIds(dexId) {
  const entry = DEX_LOOKUP.byId.get(dexId);
  if (entry && Array.isArray(entry.familyDexes) && entry.familyDexes.length > 0) {
    return entry.familyDexes;
  }
  return Number.isInteger(dexId) ? [dexId] : [];
}

/**
 * Exact Pokémon GO CP formula.
 */
export function calculateCpFromStats(
  stats,
  { atkIv = 15, defIv = 15, staIv = 15, level = 20 } = {}
) {
  if (!stats || typeof stats.atk !== 'number') return null;
  const cpm = CPM_TABLE[level];
  if (!cpm) {
    throw new Error(`Unsupported Pokémon GO level: ${level}`);
  }
  const raw =
    ((stats.atk + atkIv) *
      Math.sqrt(stats.def + defIv) *
      Math.sqrt(stats.sta + staIv) *
      cpm *
      cpm) /
    10;
  return Math.max(10, Math.floor(raw));
}

/**
 * Strips battle prefixes (Mega, Primal, Shadow, Dynamax, Gigantamax) and Mega X/Y/Z suffixes
 * to resolve catch-screen base stats and Dex ID.
 */
export function stripVariantDecorators(speciesInput) {
  let s = String(speciesInput || '').trim().toLowerCase();
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of VARIANT_PREFIXES) {
      if (s.startsWith(prefix)) {
        s = s.slice(prefix.length).trim();
        changed = true;
      }
    }
  }
  const hadMega = String(speciesInput || '').toLowerCase().includes('mega ');
  if (hadMega) {
    for (const suffix of VARIANT_SUFFIXES) {
      if (s.endsWith(suffix)) {
        s = s.slice(0, -suffix.length).trim();
      }
    }
  }
  return s;
}

export function resolvePokemonStats(speciesInput) {
  if (!speciesInput) return null;
  const raw = String(speciesInput).trim();
  const lower = raw.toLowerCase();

  if (SPECIAL_FORM_STATS[lower]) {
    const form = SPECIAL_FORM_STATS[lower];
    const baseDex = DEX_LOOKUP.byId.get(form.dexId);
    return {
      ...form,
      familyDexes: baseDex?.familyDexes || [form.dexId],
      pokemonClass: baseDex?.pokemonClass || 'legendary',
    };
  }

  const exact = DEX_LOOKUP.byExactLower.get(lower);
  if (exact && exact.stats) {
    return {
      name: exact.name,
      dexId: exact.id,
      types: exact.types || [],
      stats: exact.stats,
      familyDexes: exact.familyDexes || [exact.id],
      pokemonClass: exact.pokemonClass || 'standard',
    };
  }

  const stripped = stripVariantDecorators(lower);

  if (SPECIAL_FORM_STATS[stripped]) {
    const form = SPECIAL_FORM_STATS[stripped];
    const baseDex = DEX_LOOKUP.byId.get(form.dexId);
    return {
      ...form,
      familyDexes: baseDex?.familyDexes || [form.dexId],
      pokemonClass: baseDex?.pokemonClass || 'legendary',
    };
  }

  const byStripped = DEX_LOOKUP.byExactLower.get(stripped);
  if (byStripped && byStripped.stats) {
    return {
      name: byStripped.name,
      dexId: byStripped.id,
      types: byStripped.types || [],
      stats: byStripped.stats,
      familyDexes: byStripped.familyDexes || [byStripped.id],
      pokemonClass: byStripped.pokemonClass || 'standard',
    };
  }

  // Strip parenthetical tags like "Frillish (Female)" or "Genesect (Burn Drive)"
  const beforeParen = stripped.includes('(') ? stripped.split('(')[0].trim() : stripped;
  const byNoParen = DEX_LOOKUP.byExactLower.get(beforeParen);
  if (byNoParen && byNoParen.stats) {
    return {
      name: byNoParen.name,
      dexId: byNoParen.id,
      types: byNoParen.types || [],
      stats: byNoParen.stats,
      familyDexes: byNoParen.familyDexes || [byNoParen.id],
      pokemonClass: byNoParen.pokemonClass || 'standard',
    };
  }

  // Strip regional prefixes (Alolan Diglett -> Diglett dex fallback if form isn't separate)
  let deRegionalized = beforeParen;
  for (const reg of REGIONAL_PREFIXES) {
    if (deRegionalized.startsWith(reg)) {
      deRegionalized = deRegionalized.slice(reg.length).trim();
    }
  }
  const slug = deRegionalized.replace(/[^a-z0-9]/g, '');
  const bySlug = DEX_LOOKUP.bySlug.get(slug);
  if (bySlug && bySlug.stats) {
    return {
      name: bySlug.name,
      dexId: bySlug.id,
      types: bySlug.types || [],
      stats: bySlug.stats,
      familyDexes: bySlug.familyDexes || [bySlug.id],
      pokemonClass: bySlug.pokemonClass || 'standard',
    };
  }

  return null;
}

/**
 * Generates exact 100% IV (Hundo) CPs across Research (L15), Raid/Max (L20),
 * Weather-Boosted Raid (L25), Wild (L30/L35), and Maxed (L50).
 * ScrapedDuck combatPower values (when provided) take precedence if they reflect
 * regional form stats that differ slightly from base form in pokedexCompact.
 */
export function getHundoCpSheet(
  speciesName,
  { isShadow = false, fallbackL15 = null, fallbackL20 = null, fallbackL25 = null } = {}
) {
  const shadow = Boolean(
    isShadow || String(speciesName || '').toLowerCase().includes('shadow ')
  );
  const floorIv = shadow ? 6 : 10;
  const resolved = resolvePokemonStats(speciesName);

  if (!resolved) {
    return {
      species: String(speciesName || '').trim(),
      canonicalName: String(speciesName || '').trim(),
      dexId: null,
      familyDexes: [],
      types: [],
      pokemonClass: 'standard',
      isShadow: shadow,
      ivFloor: `${floorIv}/${floorIv}/${floorIv}`,
      l15Research: fallbackL15,
      l20Raid: fallbackL20,
      l20Floor: null,
      l25Weather: fallbackL25,
      l25Floor: null,
      l30Wild: null,
      l35WildWeather: null,
      l50Max: null,
    };
  }

  const s = resolved.stats;
  const computedL15 = calculateCpFromStats(s, { level: 15 });
  const computedL20 = calculateCpFromStats(s, { level: 20 });
  const computedL25 = calculateCpFromStats(s, { level: 25 });

  return {
    species: String(speciesName || resolved.name).trim(),
    canonicalName: resolved.name,
    dexId: resolved.dexId,
    familyDexes: resolved.familyDexes,
    types: resolved.types,
    pokemonClass: resolved.pokemonClass,
    isShadow: shadow,
    ivFloor: `${floorIv}/${floorIv}/${floorIv}`,
    l15Research: fallbackL15 != null && Number.isFinite(Number(fallbackL15)) ? Number(fallbackL15) : computedL15,
    l20Raid: fallbackL20 != null && Number.isFinite(Number(fallbackL20)) ? Number(fallbackL20) : computedL20,
    l20Floor: calculateCpFromStats(s, { atkIv: floorIv, defIv: floorIv, staIv: floorIv, level: 20 }),
    l25Weather: fallbackL25 != null && Number.isFinite(Number(fallbackL25)) ? Number(fallbackL25) : computedL25,
    l25Floor: calculateCpFromStats(s, { atkIv: floorIv, defIv: floorIv, staIv: floorIv, level: 25 }),
    l30Wild: calculateCpFromStats(s, { level: 30 }),
    l35WildWeather: calculateCpFromStats(s, { level: 35 }),
    l50Max: calculateCpFromStats(s, { level: 50 }),
  };
}
