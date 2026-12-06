/**
 * Plugin Companion Controller.
 * Binds settingsModel + evenBridgeService + widgetApiService to the 3 pure views.
 */

import layoutSpecData from '../../public/widget/layout.json';
import {
  createSettingsStore,
  STORAGE_KEYS,
} from '../models/settingsModel.js';
import {
  connectEvenBridge,
  readBridgeSetting,
  writeBridgeSetting,
} from '../services/evenBridgeService.js';
import { fetchWidgetPreview } from '../services/widgetApiService.js';
import { renderDetailsListView } from '../views/detailsListView.js';
import { renderG2SurfaceView } from '../views/g2SurfaceView.js';
import {
  readSettingsFormValues,
  renderSettingsFormView,
  syncZoneSelectOptions,
} from '../views/settingsFormView.js';

export async function bootPluginController() {
  const defaultTz =
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles';
  const settingsStore = createSettingsStore(defaultTz);

  let viewMode = 'card';
  let currentPayload = null;

  const dom = {
    bridgeStatusEl: document.getElementById('bridge-status'),
    surfaceEl: document.getElementById('g2-surface'),
    dimLabelEl: document.getElementById('g2-dim-label'),
    sourceBadgeEl: document.getElementById('source-badge'),
    cardBtnEl: document.getElementById('view-card-btn'),
    expBtnEl: document.getElementById('view-exp-btn'),
    refreshBtnEl: document.getElementById('refresh-btn'),
    formEl: document.getElementById('settings-form'),
    tzInputEl: document.getElementById('tz-input'),
    zoneSelectEl: document.getElementById('zone-select'),
    pinnedInputEl: document.getElementById('pinned-input'),
    saveStatusEl: document.getElementById('save-status'),
    eventsListEl: document.getElementById('events-list'),
    targetsListEl: document.getElementById('targets-list'),
  };

  function redrawSurface() {
    renderG2SurfaceView(dom, {
      layoutSpec: layoutSpecData,
      payload: currentPayload,
      viewMode,
    });
  }

  async function refreshPreview() {
    const config = settingsStore.getSnapshot();
    dom.refreshBtnEl.disabled = true;
    dom.refreshBtnEl.textContent = 'Syncing…';
    try {
      currentPayload = await fetchWidgetPreview(config);
      redrawSurface();
      renderDetailsListView(dom, currentPayload);
      syncZoneSelectOptions(
        dom.zoneSelectEl,
        currentPayload?.meta?.habitatState?.allZones || [],
        config.zone
      );
    } catch (err) {
      dom.sourceBadgeEl.textContent = `Sync error: ${err?.message || 'offline'}`;
    } finally {
      dom.refreshBtnEl.disabled = false;
      dom.refreshBtnEl.textContent = 'Refresh Live Feed';
    }
  }

  const { connected } = await connectEvenBridge();
  dom.bridgeStatusEl.textContent = connected
    ? 'Connected to Even Hub Bridge (SDK localStorage synced to Widget).'
    : 'Browser preview mode (local storage fallback; open inside Even App to sync glasses).';

  const defaults = settingsStore.getSnapshot();
  const [focus, league, tz, zone, pinned] = await Promise.all([
    readBridgeSetting(STORAGE_KEYS.focus, defaults.focus),
    readBridgeSetting(STORAGE_KEYS.league, defaults.league),
    readBridgeSetting(STORAGE_KEYS.tz, defaults.tz),
    readBridgeSetting(STORAGE_KEYS.zone, defaults.zone),
    readBridgeSetting(STORAGE_KEYS.pinned, defaults.pinned),
  ]);

  const hydrated = settingsStore.setState({ focus, league, tz, zone, pinned });
  renderSettingsFormView(dom, hydrated);

  dom.cardBtnEl.addEventListener('click', () => {
    viewMode = 'card';
    redrawSurface();
  });

  dom.expBtnEl.addEventListener('click', () => {
    viewMode = 'expanded';
    redrawSurface();
  });

  dom.refreshBtnEl.addEventListener('click', () => {
    settingsStore.setState(readSettingsFormValues(dom.formEl));
    refreshPreview();
  });

  dom.formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nextCfg = settingsStore.setState(readSettingsFormValues(dom.formEl));
    dom.saveStatusEl.textContent = 'Saving…';
    try {
      await Promise.all([
        writeBridgeSetting(STORAGE_KEYS.focus, nextCfg.focus),
        writeBridgeSetting(STORAGE_KEYS.league, nextCfg.league),
        writeBridgeSetting(STORAGE_KEYS.tz, nextCfg.tz),
        writeBridgeSetting(STORAGE_KEYS.zone, nextCfg.zone),
        writeBridgeSetting(STORAGE_KEYS.pinned, nextCfg.pinned),
      ]);
      dom.saveStatusEl.textContent = 'Saved! Glasses widget will refresh on return.';
      await refreshPreview();
    } catch (err) {
      dom.saveStatusEl.textContent = `Save failed: ${err?.message || 'error'}`;
    }
  });

  await refreshPreview();
}
