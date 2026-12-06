/**
 * Widget API Fetch Service (Network boundary for Plugin preview).
 * Appends `full=1` so the Plugin UI receives rich metadata while glasses receive ~650 B compact JSON.
 */

import widgetManifest from '../../public/widget/manifest.json';

const API_ENDPOINT = import.meta.env.DEV
  ? '/api/widget'
  : widgetManifest?.data?.endpoint ||
    'https://pogo-even-g2-widget.tehbunni.workers.dev/api/widget';

export async function fetchWidgetPreview(config) {
  const params = new URLSearchParams({
    focus: config.focus,
    league: config.league,
    tz: config.tz,
    zone: config.zone,
    pinned: config.pinned,
    full: '1',
  });
  const sep = API_ENDPOINT.includes('?') ? '&' : '?';
  const res = await fetch(`${API_ENDPOINT}${sep}${params.toString()}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}
