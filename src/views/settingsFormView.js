/**
 * Presentational View for the Plugin Settings Form.
 * Pure DOM binding — zero fetch, zero SDK, zero controllers.
 */

export function syncZoneSelectOptions(zoneSelectEl, allZones = [], selectedZone = 'all') {
  const current = selectedZone || zoneSelectEl.value || 'all';
  zoneSelectEl.innerHTML = '';

  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All Zones (Walk-To Cheat Sheet)';
  zoneSelectEl.appendChild(allOpt);

  for (const z of allZones) {
    const opt = document.createElement('option');
    opt.value = z.name;
    opt.textContent = z.name;
    zoneSelectEl.appendChild(opt);
  }

  const hasMatch = [...zoneSelectEl.options].some((o) => o.value === current);
  if (!hasMatch && current !== 'all') {
    const customOpt = document.createElement('option');
    customOpt.value = current;
    customOpt.textContent = current;
    zoneSelectEl.appendChild(customOpt);
  }
  zoneSelectEl.value = current;
}

export function renderSettingsFormView(
  { formEl, tzInputEl, zoneSelectEl, pinnedInputEl },
  config
) {
  const focusRadio = formEl.querySelector(`input[name="focus"][value="${config.focus}"]`);
  if (focusRadio) focusRadio.checked = true;
  const leagueRadio = formEl.querySelector(`input[name="league"][value="${config.league}"]`);
  if (leagueRadio) leagueRadio.checked = true;
  tzInputEl.value = config.tz;
  syncZoneSelectOptions(zoneSelectEl, [], config.zone);
  pinnedInputEl.value = config.pinned;
}

export function readSettingsFormValues(formEl) {
  const formData = new FormData(formEl);
  return {
    focus: String(formData.get('focus') || 'balanced'),
    league: String(formData.get('league') || 'all'),
    tz: String(formData.get('tz') || '').trim(),
    zone: String(formData.get('zone') || 'all').trim(),
    pinned: String(formData.get('pinned') || '').trim(),
  };
}
