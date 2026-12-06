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

console.log(
  `Synced ${compactDex.length} species to ${path.relative(ROOT, pokedexOutPath)} ` +
    `(${Math.round(fs.statSync(pokedexOutPath).size / 1024)} KB) and organizerMeta to ` +
    `${path.relative(ROOT, metaOutPath)} (${Math.round(fs.statSync(metaOutPath).size / 1024)} KB).`
);
