/**
 * Runtime-agnostic LeekDuck (ScrapedDuck) Daily Feed Parser.
 * Parses active & upcoming 24h events, countdown windows, GBL leagues,
 * raid bosses, and field research encounters in the user's IANA timezone.
 */

export const LEEKDUCK_URLS = Object.freeze({
  events: 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json',
  raids: 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/raids.json',
  research: 'https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/research.json',
});

export const WEEKLY_CADENCE = Object.freeze({
  1: {
    name: 'Max Monday',
    eventType: 'max-battles',
    window: '6-7p',
    priority: 92,
    hint: 'Save 800 MP',
  },
  2: {
    name: 'Spotlight Hour',
    eventType: 'pokemon-spotlight-hour',
    window: '6-7p',
    priority: 94,
    hint: '1h spawn + 2x bonus',
  },
  3: {
    name: 'Raid Hour',
    eventType: 'raid-hour',
    window: '6-7p',
    priority: 93,
    hint: 'Tier 5 hour (Mega L3 +XL)',
  },
  6: {
    name: 'Weekend Shadow & Showcases',
    eventType: 'raid-battles',
    window: 'All Day',
    priority: 45,
    hint: 'Shadow 5* + XXL Stops',
  },
  0: {
    name: 'Weekend Shadow & Showcases',
    eventType: 'raid-battles',
    window: 'Ends 8p',
    priority: 48,
    hint: 'Lock XXL Stops by 8p',
  },
});

const TYPE_PRIORITY = Object.freeze({
  'community-day': 100,
  'max-battles': 98,
  'raid-day': 97,
  'pokemon-spotlight-hour': 95,
  'raid-hour': 94,
  'research-day': 90,
  'hatch-day': 88,
  event: 76,
  'timed-research': 55,
  'go-battle-league': 50,
  'raid-battles': 45,
  research: 35,
  'go-pass': 25,
  season: 15,
});

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Extracts wall-clock parts for a Date in a given IANA timezone.
 */
export function getLocalDateParts(date = new Date(), tz = 'America/Los_Angeles') {
  let safeTz = tz || 'America/Los_Angeles';
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    safeTz = 'America/Los_Angeles';
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((p) => [p.type, p.value])
  );
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const hour = Number(parts.hour === '24' ? 0 : parts.hour);
  const minute = Number(parts.minute);
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const weekdayIdx = Math.max(0, SHORT_DAYS.indexOf(parts.weekday));
  const dateLabel = `${SHORT_DAYS[weekdayIdx]} ${SHORT_MONTHS[month - 1]} ${day}`;
  const localWallMinutes =
    Date.UTC(year, month - 1, day, hour, minute) / 60000;

  return {
    tz: safeTz,
    year,
    month,
    day,
    hour,
    minute,
    isoDate,
    weekdayIdx,
    dateLabel,
    localWallMinutes,
  };
}

/**
 * Parses a ScrapedDuck timestamp. Local-time events (no Z/offset) are interpreted
 * in the user's local wall-clock; UTC timestamps (ending with Z) are converted to `tz`.
 */
function parseEventTimestamp(rawStr, tz) {
  if (!rawStr) return null;
  const str = String(rawStr).trim();
  const hasOffset = /Z$|[+-]\d{2}:\d{2}$/.test(str);
  if (hasOffset) {
    const d = new Date(str);
    if (Number.isNaN(d.getTime())) return null;
    const p = getLocalDateParts(d, tz);
    return {
      isoDate: p.isoDate,
      hour: p.hour,
      minute: p.minute,
      wallMinutes: p.localWallMinutes,
    };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(str);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4] || 0);
  const mi = Number(m[5] || 0);
  return {
    isoDate: `${m[1]}-${m[2]}-${m[3]}`,
    hour: h,
    minute: mi,
    wallMinutes: Date.UTC(y, mo - 1, d, h, mi) / 60000,
  };
}

function formatHourCompact(hour, minute) {
  const suffix = hour >= 12 ? 'p' : 'a';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute > 0 ? `${h12}:${String(minute).padStart(2, '0')}${suffix}` : `${h12}${suffix}`;
}

function formatCountdownMinutes(diffMin) {
  const m = Math.max(0, Math.round(diffMin));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h}h${rem}m` : `${h}h`;
}

/**
 * Extracts featured Pokémon names from event titles and extraData payloads.
 */
function extractFeaturedFromEvent(ev) {
  const featured = [];
  const name = String(ev.name || '');

  // Title patterns for high-signal single-day events
  const patterns = [
    /^(.+?)\s+Max Battle Day/i,
    /^(.+?)\s+Raid Day/i,
    /^(.+?)\s+Community Day(?:\s+Classic)?/i,
    /^(.+?)\s+Spotlight Hour/i,
    /^(.+?)\s+Research Day/i,
    /^(.+?)\s+Hatch Day/i,
    /^(.+?)\s+in\s+(?:5-star|Mega|Shadow)\s+Raid/i,
  ];
  for (const re of patterns) {
    const match = re.exec(name);
    if (match && match[1]) {
      featured.push({
        name: match[1].trim(),
        sourceType: ev.eventType || 'event',
      });
      break;
    }
  }

  const extra = ev.extraData || {};
  for (const sec of Object.values(extra)) {
    if (!sec || typeof sec !== 'object') continue;
    for (const key of ['bosses', 'spawns', 'shinies']) {
      if (Array.isArray(sec[key])) {
        for (const item of sec[key]) {
          if (item?.name) {
            featured.push({ name: String(item.name).trim(), sourceType: key });
          }
        }
      }
    }
  }

  return featured;
}

/**
 * Parses GBL active leagues into a short string (e.g., "GL/UL/ML Mega").
 */
export function summarizeGblLeagues(events) {
  const gbl = events.find((e) => e.eventType === 'go-battle-league');
  if (!gbl) return '';
  const n = gbl.name || '';
  const parts = [];
  if (/Great League/i.test(n)) parts.push('GL');
  if (/Ultra League/i.test(n)) parts.push('UL');
  if (/Master League/i.test(n)) parts.push('ML');
  if (/Little/i.test(n)) parts.push('LC');
  const cupMatch = /:\s*([^|,]+?)(?:\s+Edition|\s*,|\s*\||$)/i.exec(n);
  const tag = parts.length > 0 ? parts.join('/') : 'GBL';
  if (/Mega Edition/i.test(n)) return `${tag} Mega`;
  if (cupMatch && !/Great|Ultra|Master/i.test(cupMatch[1])) {
    return `${tag} ${cupMatch[1].trim()}`.slice(0, 18);
  }
  return tag;
}

/**
 * Normalizes ScrapedDuck events, raids, and field research into today's focus dataset.
 */
export function parseDailyFeed({
  rawEvents = [],
  rawRaids = [],
  rawResearch = [],
  now = new Date(),
  tz = 'America/Los_Angeles',
} = {}) {
  const local = getLocalDateParts(now, tz);
  const events = [];
  const seenNames = new Set();

  for (const raw of Array.isArray(rawEvents) ? rawEvents : []) {
    if (!raw?.name) continue;
    const start = parseEventTimestamp(raw.start, local.tz);
    const end = parseEventTimestamp(raw.end || raw.start, local.tz);
    if (!start || !end) continue;

    const isSameDayWindow = start.isoDate === end.isoDate;
    const activeToday = local.isoDate >= start.isoDate && local.isoDate <= end.isoDate;
    const minsUntilStart = start.wallMinutes - local.localWallMinutes;
    const minsUntilEnd = end.wallMinutes - local.localWallMinutes;

    // Include events active today OR starting within the next 20 hours
    const upcomingSoon = minsUntilStart > 0 && minsUntilStart <= 20 * 60;
    if (!activeToday && !upcomingSoon) continue;
    // Skip events that already ended > 2 hours ago today unless they are the only major timed event
    const endedToday = activeToday && minsUntilEnd < 0;

    let windowText = 'Today';
    let status = 'active';
    if (minsUntilStart > 0 && start.isoDate === local.isoDate) {
      status = 'upcoming';
      windowText = `${formatHourCompact(start.hour, start.minute)}-${formatHourCompact(end.hour, end.minute)} (in ${formatCountdownMinutes(minsUntilStart)})`;
    } else if (minsUntilStart > 0) {
      status = 'upcoming';
      const sm = SHORT_MONTHS[Number(start.isoDate.slice(5, 7)) - 1];
      const sd = Number(start.isoDate.slice(8, 10));
      windowText = `Starts ${sm} ${sd} ${formatHourCompact(start.hour, start.minute)}`;
    } else if (endedToday) {
      status = 'ended';
      windowText = `Ended ${formatHourCompact(end.hour, end.minute)}`;
    } else if (isSameDayWindow) {
      windowText = `${formatHourCompact(start.hour, start.minute)}-${formatHourCompact(end.hour, end.minute)} (${formatCountdownMinutes(minsUntilEnd)} left)`;
    } else {
      const em = SHORT_MONTHS[Number(end.isoDate.slice(5, 7)) - 1];
      const ed = Number(end.isoDate.slice(8, 10));
      windowText = `Ends ${em} ${ed}`;
    }

    const basePriority = TYPE_PRIORITY[raw.eventType] ?? 40;
    const statusAdjust = status === 'active' ? 12 : status === 'upcoming' ? 6 : -35;
    const priority = basePriority + statusAdjust;

    const cleanName = String(raw.name)
      .replace(/\s*\|\s*Daydream Destinations.*$/i, '')
      .trim();

    seenNames.add(cleanName.toLowerCase());
    events.push({
      id: raw.eventID || cleanName,
      name: cleanName,
      eventType: raw.eventType || 'event',
      heading: raw.heading || '',
      status,
      window: windowText,
      startIso: start.isoDate,
      endIso: end.isoDate,
      link: raw.link || null,
      hasSpawns: Boolean(raw.extraData?.generic?.hasSpawns),
      priority,
      featured: extractFeaturedFromEvent(raw),
    });
  }

  // Add weekly Pokémon GO cadence if not already represented by a live LeekDuck item
  const cadence = WEEKLY_CADENCE[local.weekdayIdx];
  if (cadence) {
    const alreadyCovered = events.some(
      (e) =>
        e.eventType === cadence.eventType ||
        e.name.toLowerCase().includes(cadence.name.toLowerCase())
    );
    if (!alreadyCovered) {
      events.push({
        id: `weekly-${local.weekdayIdx}`,
        name: cadence.name,
        eventType: cadence.eventType,
        heading: cadence.hint,
        status: 'active',
        window: cadence.window,
        startIso: local.isoDate,
        endIso: local.isoDate,
        priority: cadence.priority,
        featured: [],
      });
    }
  }

  events.sort((a, b) => b.priority - a.priority);

  // Normalize raids
  const raids = [];
  for (const r of Array.isArray(rawRaids) ? rawRaids : []) {
    if (!r?.name) continue;
    const tier = String(r.tier || 'Raid').trim();
    const isShadow =
      tier.toLowerCase().includes('shadow') ||
      String(r.name).toLowerCase().includes('shadow');
    raids.push({
      name: String(r.name).trim(),
      tier,
      canBeShiny: Boolean(r.canBeShiny),
      isShadow,
      l20Max: r.combatPower?.normal?.max ?? null,
      l25Max: r.combatPower?.boosted?.max ?? null,
      boostedWeather: (r.boostedWeather || []).map((w) => w.name).filter(Boolean),
    });
  }

  // Normalize field research encounter rewards
  const researchRewards = [];
  for (const task of Array.isArray(rawResearch) ? rawResearch : []) {
    const taskText = String(task?.text || '').replace(/<[^>]+>/g, '').trim();
    for (const rew of Array.isArray(task?.rewards) ? task.rewards : []) {
      if (!rew?.name) continue;
      researchRewards.push({
        name: String(rew.name).trim(),
        canBeShiny: Boolean(rew.canBeShiny),
        l15Max: rew.combatPower?.max ?? null,
        task: taskText,
      });
    }
  }

  return {
    local,
    events,
    gblSummary: summarizeGblLeagues(events),
    raids,
    researchRewards,
  };
}
