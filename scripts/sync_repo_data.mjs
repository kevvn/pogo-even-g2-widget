import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CODING_ROOT = path.resolve(ROOT, '..');

const DEX_SRC = path.join(
  CODING_ROOT,
  'PokemonGoDexSearchTool/src/data/pokedex.json'
);
const META_SNAPSHOT_SRC = path.join(
  CODING_ROOT,
  'PokemonGoDexSearchTool/src/data/meta_snapshot.json'
);
const ORGANIZER_SRC_DIR = path.join(
  CODING_ROOT,
  'pokemon_go_organizer/src'
);

const OUT_DIR = path.join(ROOT, 'shared/data');
fs.mkdirSync(OUT_DIR, { recursive: true });

// 1. Build slimmed pokedexCompact.json
const rawDex = JSON.parse(fs.readFileSync(DEX_SRC, 'utf8'));
const compactDex = rawDex.map((p) => ({
  id: p.id,
  name: p.name,
  types: Array.isArray(p.types) ? p.types : [],
  familyDexes: Array.isArray(p.familyDexes) ? p.familyDexes : [p.id],
  pokemonClass: p.pokemonClass || 'standard',
  stats: p.stats || null,
}));

const dexByName = new Map(compactDex.map((p) => [p.name.toLowerCase(), p.id]));
const pokedexOutPath = path.join(OUT_DIR, 'pokedexCompact.json');
fs.writeFileSync(pokedexOutPath, JSON.stringify(compactDex) + '\n', 'utf8');

// 2. Extract organizer meta_registry.py via python3 + merge with meta_snapshot.json
const pyScript = `
import json, sys
sys.path.insert(0, ${JSON.stringify(ORGANIZER_SRC_DIR)})
import meta_registry as mr

payload = {
    "pveTierSPlus": sorted(mr.PVE_TIER_S_PLUS),
    "pveTierS": sorted(mr.PVE_TIER_S),
    "pvpMaxOutXlSpecies": sorted(mr.PVP_MAX_OUT_XL_SPECIES),
    "communityDayHoldSpecies": sorted(mr.COMMUNITY_DAY_HOLD_SPECIES),
    "rareTradeRerollSpecies": sorted(mr.RARE_TRADE_REROLL_SPECIES),
    "pveRaidAnalytics": mr.PVE_RAID_ANALYTICS,
    "pveFamilyMapping": mr.PVE_FAMILY_MAPPING,
    "fallbackPvp": {
        "gl": mr.PVPOKE_TOP_50_GREAT_LEAGUE,
        "ul": mr.PVPOKE_TOP_50_ULTRA_LEAGUE,
        "ml": mr.PVPOKE_TOP_50_MASTER_LEAGUE,
    },
}
print(json.dumps(payload))
`;

const organizerParsed = JSON.parse(
  execFileSync('python3', ['-c', pyScript], { encoding: 'utf8' })
);

const metaSnapshot = JSON.parse(fs.readFileSync(META_SNAPSHOT_SRC, 'utf8'));

const combinedMeta = {
  generatedAt: new Date().toISOString(),
  pveTierSPlus: organizerParsed.pveTierSPlus,
  pveTierS: organizerParsed.pveTierS,
  pvpMaxOutXlSpecies: organizerParsed.pvpMaxOutXlSpecies,
  communityDayHoldSpecies: organizerParsed.communityDayHoldSpecies,
  rareTradeRerollSpecies: organizerParsed.rareTradeRerollSpecies,
  pveRaidAnalytics: organizerParsed.pveRaidAnalytics,
  pveFamilyMapping: organizerParsed.pveFamilyMapping,
  fallbackPvp: organizerParsed.fallbackPvp,
  snapshot: {
    generatedAt: metaSnapshot.generatedAt || null,
    pvp: {
      glTop100: metaSnapshot.pvp?.gl?.top100 || {},
      ulTop100: metaSnapshot.pvp?.ul?.top100 || {},
      mlTop100: metaSnapshot.pvp?.ml?.top100 || {},
    },
    pve: {
      top30Overall: metaSnapshot.pve?.top30Overall || [],
      topShadow: metaSnapshot.pve?.topShadow || [],
      topMegaEvolved: metaSnapshot.pve?.topMegaEvolved || [],
    },
    maxBattles: {
      attackers: metaSnapshot.maxBattles?.attackers || [],
      tanksAndHealers: metaSnapshot.maxBattles?.tanksAndHealers || [],
    },
  },
};

const metaOutPath = path.join(OUT_DIR, 'organizerMeta.json');
fs.writeFileSync(metaOutPath, JSON.stringify(combinedMeta) + '\n', 'utf8');

// 3. Pre-bake compact Top 150 PvPoke index (~20 KB vs 3.8 MB runtime fetch)
const PVPOKE_BASE = 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data';
const MAX_OUT_XL = new Set(
  organizerParsed.pvpMaxOutXlSpecies.map((s) => s.toLowerCase())
);

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

const [gl, ul, ml, gm] = await Promise.all([
  fetchJson(`${PVPOKE_BASE}/rankings/all/overall/rankings-1500.json`),
  fetchJson(`${PVPOKE_BASE}/rankings/all/overall/rankings-2500.json`),
  fetchJson(`${PVPOKE_BASE}/rankings/all/overall/rankings-10000.json`),
  fetchJson(`${PVPOKE_BASE}/gamemaster/pokemon.json`),
]);

const gmById = new Map();
for (const g of gm || []) {
  if (g?.speciesId) gmById.set(g.speciesId, g);
}

function compactLeague(list, leagueKey, cpKey, topN = 150) {
  return (list || []).slice(0, topN).map((item, idx) => {
    const id = item.speciesId;
    const g = gmById.get(id);
    const tags = Array.isArray(g?.tags) ? g.tags : [];
    const sh = tags.includes('shadow') || id.endsWith('_shadow') ? 1 : 0;
    const n = item.speciesName || g?.speciesName || id;
    const baseClean = n.replace(/\(.*?\)/g, '').replace(/^Shadow\s+/i, '').trim().toLowerCase();
    const d = Number.isInteger(g?.dex) ? g.dex : dexByName.get(baseClean) || null;

    let iv = leagueKey === 'ml' ? '15A' : 'LowAtk';
    if (leagueKey !== 'ml') {
      const def = g?.defaultIVs?.[cpKey];
      if (Array.isArray(def) && typeof def[1] === 'number') {
        iv = def[1] >= 12 ? 'XL 15s' : def[1] <= 5 ? 'LowAtk' : 'MidAtk';
      } else if (MAX_OUT_XL.has(baseClean)) {
        iv = 'XL 15s';
      }
    }

    return { id, n, d, r: idx + 1, sh, iv };
  });
}

const pvpokeIndex = {
  generatedAt: new Date().toISOString(),
  topN: 150,
  gl: compactLeague(gl, 'gl', 'cp1500', 150),
  ul: compactLeague(ul, 'ul', 'cp2500', 150),
  ml: compactLeague(ml, 'ml', 'cp10000', 150),
};

const pvpokeOutPath = path.join(OUT_DIR, 'pvpokeIndex.json');
fs.writeFileSync(pvpokeOutPath, JSON.stringify(pvpokeIndex) + '\n', 'utf8');

console.log(
  `Synced ${compactDex.length} species (${Math.round(fs.statSync(pokedexOutPath).size / 1024)} KB), ` +
    `organizerMeta (${Math.round(fs.statSync(metaOutPath).size / 1024)} KB), and ` +
    `pvpokeIndex Top 150x3 (${(fs.statSync(pvpokeOutPath).size / 1024).toFixed(1)} KB).`
);
