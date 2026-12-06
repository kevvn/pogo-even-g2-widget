/**
 * Runtime-agnostic LeekDuck Event Page Parser.
 * Extracts rotating habitat schedules, physical multi-zone habitats,
 * Mighty Pokémon by day, shiny debuts, event raids, and concise bonuses.
 */

function decodeHtml(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&ndash;|&mdash;/gi, '–')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtml(String(html || '').replace(/<[^>]+>/g, ''));
}

function toMinutes(hourStr, minStr, meridiem) {
  let h = Number(hourStr);
  const m = Number(minStr || 0);
  const mer = String(meridiem || '').toLowerCase();
  if (mer.startsWith('p') && h < 12) h += 12;
  if (mer.startsWith('a') && h === 12) h = 0;
  return h * 60 + m;
}

function parseTimeWindows(text) {
  const windows = [];
  const re =
    /(\d{1,2}):(\d{2})\s*(a\.m\.|p\.m\.|am|pm)\s*(?:to|–|-)\s*(\d{1,2}):(\d{2})\s*(a\.m\.|p\.m\.|am|pm)/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const startMin = toMinutes(m[1], m[2], m[3]);
    const endMin = toMinutes(m[4], m[5], m[6]);
    if (endMin > startMin) {
      windows.push({ startMin, endMin });
    }
  }
  return windows;
}

function formatHourShort(totalMinutes) {
  const h24 = Math.floor(totalMinutes / 60) % 24;
  const min = totalMinutes % 60;
  const suffix = h24 >= 12 ? 'p' : 'a';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return min > 0 ? `${h12}:${String(min).padStart(2, '0')}${suffix}` : `${h12}${suffix}`;
}

export function shortenHabitatName(name) {
  return String(name || '')
    .replace(/^Solid as\s+/i, '')
    .replace(/^Daring as\s+/i, '')
    .replace(/\s+Hour$/i, '')
    .replace(/\bLaboratory$/i, 'Lab')
    .replace(/^Central\s+Village$/i, 'Village')
    .replace(/^Coastal\s+Lab$/i, 'Coastal')
    .replace(/^Mountain\s+Manor$/i, 'Manor')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPokemonFromSegment(segmentHtml) {
  const list = [];
  const seen = new Set();
  // Match each <li> block containing pkmn-name if available, else direct pkmn-name
  const liRegex = /<li[^>]*>[\s\S]*?<\/li>/gi;
  const liMatches = segmentHtml.match(liRegex);
  const chunks = liMatches && liMatches.length > 0 ? liMatches : [segmentHtml];

  for (const chunk of chunks) {
    const nameMatch = /class="pkmn-name"[^>]*>([^<]+)</i.exec(chunk);
    if (!nameMatch) continue;
    const name = decodeHtml(nameMatch[1]);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const canBeShiny =
      /shiny-icon|pokemon-cutout-shiny|Can be Shiny/i.test(chunk);
    list.push({ name, canBeShiny });
  }
  return list;
}

function condenseBonus(rawBonus) {
  const b = decodeHtml(rawBonus).replace(/[*†‡]+$/g, '').trim();
  if (/special trade/i.test(b)) {
    const n = /(\d+)\s+Special/i.exec(b)?.[1];
    return n ? `${n} Spec Trades` : 'Extra Spec Trades';
  }
  if (/1\/2\s+Stardust/i.test(b)) return '1/2 Trade Dust';
  if (/GO Safari Ball/i.test(b)) return 'Safari Balls';
  if (/Max Particle.*3,?200/i.test(b)) return '3200 MP';
  if (/Max Particle.*1,?600/i.test(b)) return '1600 MP';
  if (/1\/4\s+Egg Hatch/i.test(b)) return '1/4 Hatch';
  if (/1\/2\s+Hatch/i.test(b)) return '1/2 Hatch';
  if (/free Raid Pass/i.test(b) || /daily Raid Pass/i.test(b)) {
    const n = /(\d+)/.exec(b)?.[1];
    return n ? `${n} Free Passes` : 'Extra Passes';
  }
  if (/2×\s*Candy/i.test(b)) return '2x Catch Candy';
  if (/Increased chance.*Shiny/i.test(b)) return 'Boosted Shiny';
  return null;
}

const NON_HABITAT_HEADING =
  /^(incense|snapshot|kalos snapshot|mighty|routes|get out|related|supply|go safari|special background|private dynamax|looking good)|(\braids?\b|\beggs?\b|\bresearch\b|\bbonuses?\b|\bfeatures?\b|\bdebuts?\b|\bencounters?\b|\bwhat.?s new\b|\bmega night\b)/i;

const WEEKDAY_MAP = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

/**
 * Parses a LeekDuck event HTML page into structured habitats, Mighty spawns,
 * shiny debuts, event raids, and concise bonuses.
 */
export function parseLeekDuckEventHtml(htmlText) {
  if (!htmlText || typeof htmlText !== 'string') return null;

  const articleMatch =
    /<article[^>]*>([\s\S]*?)<\/article>/i.exec(htmlText) ||
    /<main[^>]*>([\s\S]*?)<\/main>/i.exec(htmlText);
  const body = articleMatch ? articleMatch[1] : htmlText;

  // Split into sections anchored at <h2> and <h3>
  const headingRe = /<h([23])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const headings = [];
  let hm;
  while ((hm = headingRe.exec(body)) !== null) {
    headings.push({
      level: Number(hm[1]),
      title: stripTags(hm[2]),
      start: hm.index,
      contentStart: hm.index + hm[0].length,
    });
  }

  const sections = headings.map((h, idx) => {
    const end = idx + 1 < headings.length ? headings[idx + 1].start : body.length;
    const rawSeg = body.slice(h.contentStart, end);
    return {
      level: h.level,
      title: h.title,
      rawHtml: rawSeg,
      text: stripTags(rawSeg),
      pokemon: extractPokemonFromSegment(rawSeg),
    };
  });

  // 1. Parse Habitats (Rotating vs Physical)
  const rotatingHabitats = [];
  const physicalHabitats = [];
  let habitatContext = null; // 'rotating' | 'physical' | null

  for (const sec of sections) {
    const tLow = sec.title.toLowerCase();

    if (sec.level === 2) {
      if (/rotating habitat/i.test(tLow)) {
        habitatContext = 'rotating';
        continue;
      }
      if (/wild habitat/i.test(tLow)) {
        habitatContext = 'physical';
        continue;
      }
      if (NON_HABITAT_HEADING.test(sec.title)) {
        habitatContext = null;
      }
    }

    const windows = parseTimeWindows(sec.text);
    if (windows.length > 0 && sec.pokemon.length > 0) {
      rotatingHabitats.push({
        name: sec.title,
        shortName: shortenHabitatName(sec.title),
        windows,
        spawns: sec.pokemon,
      });
    } else if (
      habitatContext === 'physical' &&
      sec.pokemon.length > 0 &&
      !NON_HABITAT_HEADING.test(sec.title)
    ) {
      physicalHabitats.push({
        name: sec.title,
        shortName: shortenHabitatName(sec.title),
        windows: [],
        spawns: sec.pokemon,
      });
    }
  }

  // Some pages place physical habitats directly as <h2> under <h2>Wild Habitats</h2>
  if (physicalHabitats.length === 0 && rotatingHabitats.length === 0) {
    let sawWildHabitats = false;
    for (const sec of sections) {
      if (/wild habitat/i.test(sec.title)) {
        sawWildHabitats = true;
        continue;
      }
      if (sawWildHabitats) {
        if (NON_HABITAT_HEADING.test(sec.title)) break;
        if (sec.pokemon.length > 0) {
          physicalHabitats.push({
            name: sec.title,
            shortName: shortenHabitatName(sec.title),
            windows: [],
            spawns: sec.pokemon,
          });
        }
      }
    }
  }

  const habitatMode =
    rotatingHabitats.length > 0
      ? 'rotating'
      : physicalHabitats.length > 0
        ? 'physical'
        : 'none';
  const habitats =
    habitatMode === 'rotating' ? rotatingHabitats : physicalHabitats;

  // 2. Parse Mighty Pokémon by Day
  const mightyByDay = {};
  let hasFinalSurge = false;
  let inMighty = false;
  for (const sec of sections) {
    if (sec.level === 2) {
      if (/^mighty pok/i.test(sec.title)) {
        inMighty = true;
        if (/5:45/i.test(sec.text)) hasFinalSurge = true;
        if (sec.pokemon.length > 0) {
          mightyByDay.all = (mightyByDay.all || []).concat(sec.pokemon);
        }
        continue;
      } else if (inMighty) {
        inMighty = false;
      }
    }
    if (inMighty && sec.pokemon.length > 0) {
      let matchedDay = 'all';
      for (const [dayWord, idx] of Object.entries(WEEKDAY_MAP)) {
        if (sec.title.toLowerCase().includes(dayWord)) {
          matchedDay = String(idx);
          break;
        }
      }
      mightyByDay[matchedDay] = (mightyByDay[matchedDay] || []).concat(sec.pokemon);
    }
  }

  // 3. Parse Shiny Debuts
  const shinyDebuts = [];
  const seenDebuts = new Set();
  const addDebut = (name) => {
    const clean = String(name || '').replace(/^(?:Shiny)\s+/i, '').trim();
    if (!clean || seenDebuts.has(clean.toLowerCase())) return;
    seenDebuts.add(clean.toLowerCase());
    shinyDebuts.push(clean);
  };

  for (const sec of sections) {
    if (/shiny.*debut/i.test(sec.title)) {
      const hMatch = /^Shiny\s+([A-Z][a-zA-Z0-9' -]+?)\s+makes/i.exec(sec.title);
      if (hMatch) addDebut(hMatch[1]);
      for (const p of sec.pokemon) addDebut(p.name);
      const strongRe = /<strong>\s*Shiny\s+([^<]+?)\s*<\/strong>/gi;
      let sm;
      while ((sm = strongRe.exec(sec.rawHtml)) !== null) {
        addDebut(stripTags(sm[1]));
      }
    }
  }

  // 4. Parse Event Raids & Max Debuts
  const eventRaids = [];
  const seenRaid = new Set();
  for (const sec of sections) {
    let tier = null;
    if (/^(?:one|1)-star raids/i.test(sec.title)) tier = '1-Star Raids';
    else if (/^(?:three|3)-star raids/i.test(sec.title)) tier = '3-Star Raids';
    else if (/^(?:five|5)-star raids/i.test(sec.title)) tier = '5-Star Raids';
    else if (/^super mega raids/i.test(sec.title)) tier = 'Super Mega Raids';
    else if (/^mega raids/i.test(sec.title)) tier = 'Mega Raids';
    else if (/gigantamax .* debut/i.test(sec.title)) tier = '6-Star Max Battle';

    if (tier) {
      for (const p of sec.pokemon) {
        if (seenRaid.has(p.name.toLowerCase())) continue;
        seenRaid.add(p.name.toLowerCase());
        eventRaids.push({ name: p.name, tier, canBeShiny: p.canBeShiny });
      }
    }
  }

  // 5. Parse Bonuses
  const bonuses = [];
  const seenBonus = new Set();
  const bonusRe = /class="bonus-text"[^>]*>([\s\S]*?)<\/div>/gi;
  let bm;
  while ((bm = bonusRe.exec(body)) !== null) {
    const short = condenseBonus(stripTags(bm[1]));
    if (short && !seenBonus.has(short)) {
      seenBonus.add(short);
      bonuses.push(short);
    }
  }

  return {
    habitatMode,
    habitats,
    mightyByDay,
    hasFinalSurge,
    shinyDebuts,
    eventRaids,
    bonuses: bonuses.slice(0, 5),
  };
}

/**
 * Resolves the active or next habitat for the current local time / user zone choice.
 */
export function resolveActiveHabitat(
  parsedPage,
  { localHour = 12, localMinute = 0, weekdayIdx = 6, zonePref = 'all' } = {}
) {
  if (!parsedPage || parsedPage.habitatMode === 'none') {
    return { mode: 'none', allZones: [] };
  }

  const mightyList =
    parsedPage.mightyByDay?.[String(weekdayIdx)] ||
    parsedPage.mightyByDay?.all ||
    [];

  if (parsedPage.habitatMode === 'rotating') {
    const nowMin = localHour * 60 + localMinute;
    let active = null;
    let next = null;
    let earliestNextStart = Infinity;

    for (const hab of parsedPage.habitats) {
      for (const win of hab.windows) {
        if (nowMin >= win.startMin && nowMin < win.endMin) {
          active = {
            habitat: hab,
            minsLeft: win.endMin - nowMin,
            windowLabel: `${formatHourShort(win.startMin)}-${formatHourShort(win.endMin)}`,
          };
        } else if (win.startMin > nowMin && win.startMin < earliestNextStart) {
          earliestNextStart = win.startMin;
          next = {
            habitat: hab,
            startMin: win.startMin,
            startLabel: formatHourShort(win.startMin),
          };
        }
      }
    }

    const isMightySurge =
      Boolean(parsedPage.hasFinalSurge) && nowMin >= 17 * 60 + 45 && nowMin < 18 * 60;

    return {
      mode: 'rotating',
      active,
      next,
      isMightySurge,
      mightyList,
      allZones: parsedPage.habitats.map((h) => ({
        name: h.name,
        shortName: h.shortName,
      })),
    };
  }

  // Physical multi-zone event
  const cleanPref = String(zonePref || 'all').trim().toLowerCase();
  const matched =
    cleanPref && cleanPref !== 'all'
      ? parsedPage.habitats.find(
          (h) =>
            h.name.toLowerCase() === cleanPref ||
            h.shortName.toLowerCase() === cleanPref ||
            h.name.toLowerCase().includes(cleanPref)
        )
      : null;

  return {
    mode: matched ? 'single_zone' : 'all_zones',
    activeZone: matched || null,
    mightyList,
    allZones: parsedPage.habitats.map((h) => ({
      name: h.name,
      shortName: h.shortName,
    })),
  };
}
