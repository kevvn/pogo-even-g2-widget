import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
import layoutSpecData from '../public/widget/layout.json';
import widgetManifest from '../public/widget/manifest.json';

const API_ENDPOINT = import.meta.env.DEV
  ? '/api/widget'
  : widgetManifest?.data?.endpoint ||
    'https://pogo-even-g2-widget.tehbunni.workers.dev/api/widget';

const STORAGE_KEYS = {
  focus: 'pogoFocusMode',
  league: 'pogoLeague',
  tz: 'pogoTimezone',
  zone: 'pogoHabitatZone',
  pinned: 'pogoPinnedSpecies',
};

const DEFAULT_CONFIG = {
  focus: 'balanced',
  league: 'all',
  tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles',
  zone: 'all',
  pinned: '',
};

let bridge = null;
const layoutSpec = layoutSpecData;
let currentView = 'card';
let currentPayload = null;

const elements = {
  bridgeStatus: document.getElementById('bridge-status'),
  g2Surface: document.getElementById('g2-surface'),
  g2DimLabel: document.getElementById('g2-dim-label'),
  sourceBadge: document.getElementById('source-badge'),
  viewCardBtn: document.getElementById('view-card-btn'),
  viewExpBtn: document.getElementById('view-exp-btn'),
  refreshBtn: document.getElementById('refresh-btn'),
  form: document.getElementById('settings-form'),
  tzInput: document.getElementById('tz-input'),
  zoneSelect: document.getElementById('zone-select'),
  pinnedInput: document.getElementById('pinned-input'),
  saveStatus: document.getElementById('save-status'),
  eventsList: document.getElementById('events-list'),
  targetsList: document.getElementById('targets-list'),
};

async function initBridge() {
  try {
    bridge = await Promise.race([
      waitForEvenAppBridge(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Bridge timeout')), 1200)
      ),
    ]);
    elements.bridgeStatus.textContent =
      'Connected to Even Hub Bridge (SDK localStorage synced to Widget).';
  } catch {
    bridge = null;
    elements.bridgeStatus.textContent =
      'Browser preview mode (using local storage fallback; open inside Even App to sync glasses).';
  }
}

async function readSetting(key, fallback) {
  try {
    if (bridge) {
      const val = await bridge.getLocalStorage(key);
      if (typeof val === 'string' && val.length > 0) return val;
    }
  } catch {
    // fallback to browser localStorage
  }
  try {
    const local = window.localStorage.getItem(key);
    return local != null && local.length > 0 ? local : fallback;
  } catch {
    return fallback;
  }
}

async function writeSetting(key, value) {
  const str = String(value ?? '');
  try {
    window.localStorage.setItem(key, str);
  } catch {
    // WebView may restrict DOM localStorage; rely on Even App bridge
  }
  if (bridge) {
    const ok = await bridge.setLocalStorage(key, str);
    if (!ok) {
      throw new Error(`Even App bridge failed to save ${key}`);
    }
  }
}

function getFormConfig() {
  const formData = new FormData(elements.form);
  return {
    focus: String(formData.get('focus') || DEFAULT_CONFIG.focus),
    league: String(formData.get('league') || DEFAULT_CONFIG.league),
    tz: String(formData.get('tz') || DEFAULT_CONFIG.tz).trim() || DEFAULT_CONFIG.tz,
    zone: String(formData.get('zone') || DEFAULT_CONFIG.zone).trim() || DEFAULT_CONFIG.zone,
    pinned: String(formData.get('pinned') || '').trim(),
  };
}

function syncZoneOptions(allZones = [], selectedZone = 'all') {
  const current = selectedZone || elements.zoneSelect.value || 'all';
  elements.zoneSelect.innerHTML = '';
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All Zones (Walk-To Cheat Sheet)';
  elements.zoneSelect.appendChild(allOpt);

  for (const z of allZones) {
    const opt = document.createElement('option');
    opt.value = z.name;
    opt.textContent = z.name;
    elements.zoneSelect.appendChild(opt);
  }
  const hasMatch = [...elements.zoneSelect.options].some((o) => o.value === current);
  if (!hasMatch && current !== 'all') {
    const customOpt = document.createElement('option');
    customOpt.value = current;
    customOpt.textContent = current;
    elements.zoneSelect.appendChild(customOpt);
  }
  elements.zoneSelect.value = current;
}

function applyConfigToForm(cfg) {
  const focusRadio = elements.form.querySelector(
    `input[name="focus"][value="${cfg.focus}"]`
  );
  if (focusRadio) focusRadio.checked = true;
  const leagueRadio = elements.form.querySelector(
    `input[name="league"][value="${cfg.league}"]`
  );
  if (leagueRadio) leagueRadio.checked = true;
  elements.tzInput.value = cfg.tz;
  syncZoneOptions([], cfg.zone);
  elements.pinnedInput.value = cfg.pinned;
}

function renderG2Surface() {
  if (!layoutSpec || !currentPayload) return;
  const viewSpec = currentView === 'card' ? layoutSpec.card : layoutSpec.expanded;
  elements.g2Surface.className = `g2-surface ${currentView === 'card' ? 'mode-card' : 'mode-expanded'}`;
  elements.g2DimLabel.textContent =
    currentView === 'card'
      ? `352 × 288 · ${viewSpec.containerTotalNum} CONTAINERS`
      : `576 × 288 · ${viewSpec.containerTotalNum} CONTAINERS`;

  elements.g2Surface.innerHTML = '';
  for (const box of viewSpec.textObject || []) {
    const div = document.createElement('div');
    div.className = 'g2-box';
    div.style.left = `${box.xPosition}px`;
    div.style.top = `${box.yPosition}px`;
    div.style.width = `${box.width}px`;
    div.style.height = `${box.height}px`;
    div.textContent = currentPayload[box.containerName] ?? '';
    elements.g2Surface.appendChild(div);
  }
}

function renderDetailLists(payload) {
  const meta = payload?.meta || {};
  const events = meta.events || [];
  const bosses = meta.bosses || [];
  const pvp = meta.pvpStandouts || [];

  elements.eventsList.innerHTML = '';
  if (events.length === 0) {
    const li = document.createElement('li');
    li.className = 'detail-item';
    li.textContent = 'No special events today — standard spawns active.';
    elements.eventsList.appendChild(li);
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
      elements.eventsList.appendChild(li);
    }
  }

  elements.targetsList.innerHTML = '';
  for (const b of bosses.slice(0, 4)) {
    const li = document.createElement('li');
    li.className = 'detail-item';
    const left = document.createElement('span');
    left.textContent = `${b.name}${b.canBeShiny ? ' ✨' : ''} (${b.tier})`;
    const right = document.createElement('span');
    right.className = 'detail-sub';
    right.textContent = `L20:${b.l20Hundo ?? '—'} L25:${b.l25Hundo ?? '—'} ${b.shortTag}`.trim();
    li.append(left, right);
    elements.targetsList.appendChild(li);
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
    elements.targetsList.appendChild(li);
  }

  const src = meta.sources || {};
  elements.sourceBadge.textContent = `PvPoke:${src.pvpoke || '?'} · LeekDuck:${src.leekduckEvents || '?'}`;
  syncZoneOptions(meta.habitatState?.allZones || [], elements.zoneSelect.value || 'all');
}

async function fetchLiveWidget() {
  const cfg = getFormConfig();
  const params = new URLSearchParams({
    focus: cfg.focus,
    league: cfg.league,
    tz: cfg.tz,
    zone: cfg.zone,
    pinned: cfg.pinned,
  });
  elements.refreshBtn.disabled = true;
  elements.refreshBtn.textContent = 'Syncing…';
  try {
    const sep = API_ENDPOINT.includes('?') ? '&' : '?';
    const res = await fetch(`${API_ENDPOINT}${sep}${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    currentPayload = await res.json();
    renderG2Surface();
    renderDetailLists(currentPayload);
  } catch (err) {
    elements.sourceBadge.textContent = `Sync error: ${err?.message || 'offline'}`;
  } finally {
    elements.refreshBtn.disabled = false;
    elements.refreshBtn.textContent = 'Refresh Live Feed';
  }
}

async function boot() {
  await initBridge();

  const [focus, league, tz, zone, pinned] = await Promise.all([
    readSetting(STORAGE_KEYS.focus, DEFAULT_CONFIG.focus),
    readSetting(STORAGE_KEYS.league, DEFAULT_CONFIG.league),
    readSetting(STORAGE_KEYS.tz, DEFAULT_CONFIG.tz),
    readSetting(STORAGE_KEYS.zone, DEFAULT_CONFIG.zone),
    readSetting(STORAGE_KEYS.pinned, DEFAULT_CONFIG.pinned),
  ]);

  applyConfigToForm({ focus, league, tz, zone, pinned });

  elements.viewCardBtn.addEventListener('click', () => {
    currentView = 'card';
    elements.viewCardBtn.classList.add('is-active');
    elements.viewCardBtn.setAttribute('aria-pressed', 'true');
    elements.viewExpBtn.classList.remove('is-active');
    elements.viewExpBtn.setAttribute('aria-pressed', 'false');
    renderG2Surface();
  });

  elements.viewExpBtn.addEventListener('click', () => {
    currentView = 'expanded';
    elements.viewExpBtn.classList.add('is-active');
    elements.viewExpBtn.setAttribute('aria-pressed', 'true');
    elements.viewCardBtn.classList.remove('is-active');
    elements.viewCardBtn.setAttribute('aria-pressed', 'false');
    renderG2Surface();
  });

  elements.refreshBtn.addEventListener('click', () => {
    fetchLiveWidget();
  });

  elements.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cfg = getFormConfig();
    elements.saveStatus.textContent = 'Saving…';
    try {
      await Promise.all([
        writeSetting(STORAGE_KEYS.focus, cfg.focus),
        writeSetting(STORAGE_KEYS.league, cfg.league),
        writeSetting(STORAGE_KEYS.tz, cfg.tz),
        writeSetting(STORAGE_KEYS.zone, cfg.zone),
        writeSetting(STORAGE_KEYS.pinned, cfg.pinned),
      ]);
      elements.saveStatus.textContent = 'Saved! Glasses widget will refresh on return.';
      await fetchLiveWidget();
    } catch (err) {
      elements.saveStatus.textContent = `Save failed: ${err?.message || 'error'}`;
    }
  });

  await fetchLiveWidget();
}

boot();
