/**
 * Plugin Settings State Model (Pure JS — zero DOM, zero fetch, zero SDK).
 */

export const STORAGE_KEYS = Object.freeze({
  focus: 'pogoFocusMode',
  league: 'pogoLeague',
  tz: 'pogoTimezone',
  zone: 'pogoHabitatZone',
  pinned: 'pogoPinnedSpecies',
});

export function getDefaultSettings(defaultTz = 'America/Los_Angeles') {
  return {
    focus: 'balanced',
    league: 'all',
    tz: defaultTz || 'America/Los_Angeles',
    zone: 'all',
    pinned: '',
  };
}

export function normalizeSettings(raw = {}, defaultTz = 'America/Los_Angeles') {
  const defaults = getDefaultSettings(defaultTz);
  const focus = ['balanced', 'raids', 'pvp'].includes(raw.focus)
    ? raw.focus
    : defaults.focus;
  const league = ['all', 'gl', 'ul', 'ml'].includes(raw.league)
    ? raw.league
    : defaults.league;
  const tz = String(raw.tz || '').trim() || defaults.tz;
  const zone = String(raw.zone || '').trim() || defaults.zone;
  const pinned = String(raw.pinned || '').trim();
  return { focus, league, tz, zone, pinned };
}

export function createSettingsStore(defaultTz = 'America/Los_Angeles') {
  let state = getDefaultSettings(defaultTz);
  const listeners = new Set();

  return {
    getSnapshot() {
      return state;
    },
    setState(updater) {
      const nextRaw = typeof updater === 'function' ? updater(state) : updater;
      state = normalizeSettings(nextRaw, defaultTz);
      for (const fn of listeners) fn(state);
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
