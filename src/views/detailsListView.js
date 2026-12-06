/**
 * Presentational View for Events & Ranked Targets Breakdown Lists.
 * Pure DOM rendering — zero fetch, zero SDK, zero controllers.
 */

export function renderDetailsListView(
  { eventsListEl, targetsListEl, sourceBadgeEl },
  payload
) {
  const meta = payload?.meta || {};
  const events = meta.events || [];
  const bosses = meta.bosses || [];
  const pvp = meta.pvpStandouts || [];

  eventsListEl.innerHTML = '';
  if (events.length === 0) {
    const li = document.createElement('li');
    li.className = 'detail-item';
    li.textContent = 'No special events today — standard spawns active.';
    eventsListEl.appendChild(li);
  } else {
    for (const ev of events) {
      const li = document.createElement('li');
      li.className = 'detail-item';
      const left = document.createElement('span');
      left.textContent = ev.name;
      const right = document.createElement('span');
      right.className = 'detail-sub';
      right.textContent = ev.window;
      li.append(left, right);
      eventsListEl.appendChild(li);
    }
  }

  targetsListEl.innerHTML = '';
  for (const b of bosses.slice(0, 4)) {
    const li = document.createElement('li');
    li.className = 'detail-item';
    const left = document.createElement('span');
    left.textContent = `${b.name}${b.canBeShiny ? ' ✨' : ''} (${b.tier})`;
    const right = document.createElement('span');
    right.className = 'detail-sub';
    right.textContent = `L20:${b.l20Hundo ?? '—'} L25:${b.l25Hundo ?? '—'} ${b.shortTag}`.trim();
    li.append(left, right);
    targetsListEl.appendChild(li);
  }
  for (const p of pvp.slice(0, 3)) {
    const li = document.createElement('li');
    li.className = 'detail-item';
    const left = document.createElement('span');
    left.textContent = `${p.encounterName} → ${p.targetName}`;
    const right = document.createElement('span');
    right.className = 'detail-sub';
    right.textContent = `${p.league} #${p.rank} · ${p.ivCue}`;
    li.append(left, right);
    targetsListEl.appendChild(li);
  }

  const src = meta.sources || {};
  sourceBadgeEl.textContent = `PvPoke:${src.pvpoke || '?'} · LeekDuck:${src.leekduckEvents || '?'}`;
}
