/**
 * Pure Shorthand, Abbreviation, & Byte-Budget Packing Model for Even Realities G2.
 * Optimizes 20px monochrome display density with zero mid-word ellipses.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const POKEMON_SHORTHANDS = Object.freeze({
  'alolan exeggutor': 'A.Eggy',
  'alolan sandshrew': 'A.Shrew',
  'alolan diglett': 'A.Digl',
  'alolan marowak': 'A.Wak',
  'alolan ninetales': 'A.Tales',
  'galarian stunfisk': 'G.Fisk',
  'galarian weezing': 'G.Weez',
  'gigantamax duraludon': 'G.Dural',
  'gigantamax inteleon': 'G.Intel',
  'gigantamax toxtricity': 'G.Tox',
  'gigantamax grimmsnarl': 'G.Grimm',
  'dynamax dialga': 'D.Dialga',
  'dynamax palkia': 'D.Palkia',
  'origin dialga': 'O.Dialga',
  'origin palkia': 'O.Palkia',
  'dusk mane necrozma': 'DM.Necro',
  'dawn wings necrozma': 'DW.Necro',
  'shadow dialga': 'S.Dialga',
  'shadow lapras': 'S.Lapras',
  'shadow inkay': 'S.Inkay',
  'shadow dratini': 'S.Dratini',
  'shadow mewtwo': 'S.Mewtwo',
  'mega gardevoir': 'M.Gard',
  'mega lucario': 'M.Lucar',
  'mega slowbro': 'M.Slowb',
  'mega malamar': 'M.Malam',
  'mega victreebel': 'M.Vict',
  'mega gyarados': 'M.Gyara',
  'mega rayquaza': 'M.Ray',
  'primal kyogre': 'P.Kyogre',
  'primal groudon': 'P.Groud',
  regidrago: 'R.Drago',
  registeel: 'R.Steel',
  regirock: 'R.Rock',
  regigigas: 'R.Gigas',
  xerneas: 'Xerneas',
  yveltal: 'Yveltal',
  diancie: 'Diancie',
  honedge: 'Honedge',
  hawlucha: 'Hawlucha',
  klefki: 'Klefki',
  tinkatink: 'Tinka',
  tinkaton: 'Tinkaton',
  rookidee: 'Rook',
  corviknight: 'Corvi',
  charmander: 'Charm',
  fletchling: 'Fletch',
  talonflame: 'Talon',
  frigibax: 'Frigi',
  baxcalibur: 'Bax',
  fennekin: 'Fenn',
  bunnelby: 'Bunnl',
  phantump: 'Phant',
  trevenant: 'Trev',
  conkeldurr: 'Conk',
  hydreigon: 'Hydrei',
  tyranitar: 'Ttar',
  metagross: 'Meta',
  dragonite: 'Dnite',
  garchomp: 'Garch',
  feraligatr: 'Gatr',
  azumarill: 'Azu',
  clodsire: 'Clod',
  carbink: 'Carbink',
  cresselia: 'Cress',
  machamp: 'Machamp',
  blissey: 'Bliss',
  flabebe: 'Flab',
  'flabébé': 'Flab',
  spritzee: 'Spritz',
  helioptile: 'Helio',
  clauncher: 'Claunch',
  bergmite: 'Bergm',
});

export function utf8ByteLength(str) {
  return encoder.encode(String(str ?? '')).length;
}

export function truncateUtf8(str, maxBytes = 512) {
  const s = String(str ?? '');
  const bytes = encoder.encode(s);
  if (bytes.length <= maxBytes) return s;
  const sliced = bytes.slice(0, Math.max(0, maxBytes - 1));
  return decoder.decode(sliced).replace(/\uFFFD+$/g, '').trimEnd();
}

/**
 * Fits a single line to maxChars cleanly without leaving dangling punctuation or ugly ellipses.
 */
export function fitLine(str, maxChars) {
  const s = String(str ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxChars) return s;
  return s.slice(0, maxChars).replace(/[,·:\-\s]+$/g, '').trimEnd();
}

/**
 * Packs whole items with `sep` up to `maxChars` without ever slicing mid-item.
 */
export function packList(items, sep = ', ', maxChars = 48) {
  const clean = (items || []).map((x) => String(x || '').trim()).filter(Boolean);
  let out = '';
  for (const item of clean) {
    const candidate = out ? `${out}${sep}${item}` : item;
    if (candidate.length <= maxChars) {
      out = candidate;
    } else if (!out) {
      out = fitLine(item, maxChars);
      break;
    } else {
      break;
    }
  }
  return out;
}

/**
 * Abbreviates Pokémon names using PoGO community shorthands & compact form prefixes.
 */
export function abbreviatePokemon(name, maxLen = 10) {
  const raw = String(name || '').trim();
  if (!raw) return '';
  const low = raw.toLowerCase();

  if (POKEMON_SHORTHANDS[low]) {
    const mapped = POKEMON_SHORTHANDS[low];
    return mapped.length <= maxLen ? mapped : mapped.slice(0, maxLen);
  }

  let s = raw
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

  if (s.length <= maxLen) return s;

  // Check if after stripping prefix the base has a curated shorthand
  const prefixMatch = /^([SGDMPAHO]\.)(.+)$/.exec(s);
  if (prefixMatch) {
    const baseLow = prefixMatch[2].toLowerCase();
    if (POKEMON_SHORTHANDS[baseLow]) {
      const combined = `${prefixMatch[1]}${POKEMON_SHORTHANDS[baseLow]}`;
      if (combined.length <= maxLen) return combined;
    }
  }

  return s.slice(0, maxLen).trimEnd();
}

export function abbreviateEvent(name) {
  return String(name || '')
    .replace(/^Pok[eé]mon\s+GO\s+and\s+/i, 'PoGO & ')
    .replace(/^Pok[eé]mon\s+GO\s+/i, '')
    .replace(/^Tour:\s*/i, 'GO Tour: ')
    .replace(/\s*[-–—]\s*Los Angeles\s*/gi, ' LA ')
    .replace(/\s+202\d$/i, '')
    .replace(/:\s*Global/i, '')
    .replace(/\s+Max Battle Day$/i, ' Max Day')
    .replace(/\s+Community Day Classic$/i, ' CDC')
    .replace(/\s+Community Day$/i, ' CD')
    .replace(/\s+Spotlight Hour$/i, ' Spot')
    .replace(/\s+in 5-star Raid Battles$/i, ' 5*')
    .replace(/\s+in Shadow Raids$/i, ' Shdw')
    .replace(/\s+in Mega Raids$/i, ' Mega')
    .replace(/\s+Raid Battles$/i, ' Raids')
    .replace(/\s+Timed Research$/i, ' Task')
    .replace(/\s+/g, ' ')
    .trim();
}

export function abbreviateBonus(rawBonus) {
  const b = String(rawBonus || '').replace(/[*†‡]+$/g, '').trim();
  if (/special trade/i.test(b)) {
    const n = /(\d+)\s+Special/i.exec(b)?.[1];
    return n ? `${n} Spec` : 'Spec+';
  }
  if (/1\/2\s+Stardust/i.test(b)) return '1/2 Dust';
  if (/GO Safari Ball/i.test(b)) return 'Safari';
  if (/Max Particle.*3,?200/i.test(b)) return '3200 MP';
  if (/Max Particle.*1,?600/i.test(b)) return '1600 MP';
  if (/1\/4\s+Egg Hatch/i.test(b)) return '1/4 Egg';
  if (/1\/2\s+Hatch/i.test(b)) return '1/2 Egg';
  if (/free Raid Pass/i.test(b) || /daily Raid Pass/i.test(b)) {
    const n = /(\d+)/.exec(b)?.[1];
    return n ? `${n} Pass` : 'Pass+';
  }
  if (/2×\s*Candy/i.test(b)) return '2x Cndy';
  if (/Increased chance.*Shiny/i.test(b)) return 'Shiny+';
  return null;
}

export function abbreviateIvCue(cue, tight = false) {
  if (!cue) return '';
  if (!tight) return cue;
  if (cue === 'LowAtk') return 'LoA';
  if (cue === 'XL 15s') return 'XL15';
  if (cue === 'MidAtk') return 'MidA';
  return cue;
}
