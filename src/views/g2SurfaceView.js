/**
 * Presentational View for the Even G2 352x288 / 576x288 Optical Waveguide Preview.
 * Pure DOM rendering — zero fetch, zero SDK, zero controllers.
 */

export function renderG2SurfaceView(
  { surfaceEl, dimLabelEl, cardBtnEl, expBtnEl },
  { layoutSpec, payload, viewMode }
) {
  const isCard = viewMode === 'card';
  cardBtnEl.classList.toggle('is-active', isCard);
  cardBtnEl.setAttribute('aria-pressed', String(isCard));
  expBtnEl.classList.toggle('is-active', !isCard);
  expBtnEl.setAttribute('aria-pressed', String(!isCard));

  if (!layoutSpec || !payload) return;

  const viewSpec = isCard ? layoutSpec.card : layoutSpec.expanded;
  surfaceEl.className = `g2-surface ${isCard ? 'mode-card' : 'mode-expanded'}`;
  dimLabelEl.textContent = isCard
    ? `352 × 288 · ${viewSpec.containerTotalNum} CONTAINERS`
    : `576 × 288 · ${viewSpec.containerTotalNum} CONTAINERS`;

  surfaceEl.innerHTML = '';
  for (const box of viewSpec.textObject || []) {
    const div = document.createElement('div');
    div.className = 'g2-box';
    div.style.left = `${box.xPosition}px`;
    div.style.top = `${box.yPosition}px`;
    div.style.width = `${box.width}px`;
    div.style.height = `${box.height}px`;
    div.textContent = payload[box.containerName] ?? '';
    surfaceEl.appendChild(div);
  }
}
