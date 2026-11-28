// Shared SVG line chart for TPE by season. Colors come from CSS tokens so
// light/dark mode follow the page. Labels are set with textContent only.

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function niceStep(range, targetTicks) {
  const raw = range / targetTicks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
}

const fmt = (n) => Math.round(n).toLocaleString('en-US');

/**
 * points: [{season, tpe, kind: 'actual'|'current'|'projected', low?, high?, loss?}]
 * opts: {regressionStart, peak: {season, tpe}, describe(point) -> [[label, value], ...]}
 */
export function renderTpeChart(container, points, opts) {
  container.replaceChildren();
  if (points.length === 0) return;

  const width = Math.max(container.clientWidth, 320);
  const height = width < 560 ? 260 : 340;
  const m = { top: 28, right: 16, bottom: 32, left: 48 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;

  const seasons = points.map((p) => p.season);
  const x0 = Math.min(...seasons);
  const x1 = Math.max(...seasons);
  const yMax = Math.max(...points.map((p) => p.high ?? p.tpe));
  const step = niceStep(yMax, 5);
  const yTop = Math.ceil(yMax / step) * step;

  const x = (s) => m.left + (x1 === x0 ? iw / 2 : ((s - x0) / (x1 - x0)) * iw);
  const y = (v) => m.top + ih - (v / yTop) * ih;

  const svg = el('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': opts.ariaLabel || 'TPE by season',
  }, container);

  // Gridlines and y ticks
  const grid = el('g', {}, svg);
  for (let v = 0; v <= yTop + 1e-9; v += step) {
    el('line', { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }, grid);
    const t = el('text', { x: m.left - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--text-2)' }, grid);
    t.textContent = fmt(v);
  }
  // X ticks: every season if it fits, else every 2nd/5th
  const span = x1 - x0;
  const every = iw / Math.max(span, 1) >= 34 ? 1 : iw / Math.max(span, 1) >= 17 ? 2 : 5;
  for (let s = x0; s <= x1; s++) {
    if ((s - x0) % every !== 0 && s !== x1) continue;
    const t = el('text', { x: x(s), y: height - 10, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, grid);
    t.textContent = `S${s}`;
  }

  // Range band (conservative..optimistic) as a 10% wash
  const banded = points.filter((p) => p.low != null && p.high != null);
  if (banded.length > 1) {
    const top = banded.map((p) => `${x(p.season)},${y(p.high)}`);
    const bottom = banded.slice().reverse().map((p) => `${x(p.season)},${y(p.low)}`);
    el('polygon', { points: [...top, ...bottom].join(' '), fill: 'var(--accent-wash)', stroke: 'none' }, svg);
  }

  // Regression start marker
  if (opts.regressionStart != null && opts.regressionStart >= x0 && opts.regressionStart <= x1) {
    const rx = x(opts.regressionStart);
    el('line', { x1: rx, x2: rx, y1: m.top, y2: m.top + ih, stroke: 'var(--marker)', 'stroke-width': 1, 'stroke-dasharray': '2 3' }, svg);
    const t = el('text', { x: rx + 4, y: m.top - 8, 'font-size': 12, fill: 'var(--text-2)', 'text-anchor': rx > width - 140 ? 'end' : 'start' }, svg);
    if (rx > width - 140) t.setAttribute('x', rx - 4);
    t.textContent = `Regression starts S${opts.regressionStart}`;
  }

  // Actual (solid) then projected (dashed), joined at the last actual point
  const actual = points.filter((p) => p.kind === 'actual');
  const projected = points.filter((p) => p.kind !== 'actual');
  const path = (ps) => ps.map((p, i) => `${i ? 'L' : 'M'}${x(p.season)},${y(p.tpe)}`).join('');
  const line = { fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
  if (actual.length > 1) el('path', { d: path(actual), ...line }, svg);
  const projPath = actual.length ? [actual[actual.length - 1], ...projected] : projected;
  if (projPath.length > 1) el('path', { d: path(projPath), ...line, 'stroke-dasharray': '6 5' }, svg);
  for (const p of actual) {
    el('circle', { cx: x(p.season), cy: y(p.tpe), r: 4, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2 }, svg);
  }

  // Peak marker + direct label
  if (opts.peak) {
    const px = x(opts.peak.season);
    const py = y(opts.peak.tpe);
    el('circle', { cx: px, cy: py, r: 5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2 }, svg);
    const t = el('text', { x: px, y: py - 12, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 600, fill: 'var(--text)' }, svg);
    t.textContent = `Peak ${fmt(opts.peak.tpe)} · S${opts.peak.season}`;
  }

  // Crosshair + tooltip
  const cross = el('line', { y1: m.top, y2: m.top + ih, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' }, svg);
  const dot = el('circle', { r: 5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }, svg);
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;
  container.appendChild(tip);

  const hit = el('rect', { x: m.left, y: m.top, width: iw, height: ih, fill: 'transparent', tabindex: 0 }, svg);
  let focusIndex = points.length - 1;

  function show(i) {
    const p = points[i];
    focusIndex = i;
    const px = x(p.season);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', px); dot.setAttribute('cy', y(p.tpe)); dot.setAttribute('visibility', 'visible');

    tip.replaceChildren();
    const title = document.createElement('div');
    title.className = 'tt-title';
    title.textContent = `S${p.season} · ${p.kind === 'actual' ? 'actual' : p.kind === 'current' ? 'current, to season end' : 'projected'}`;
    tip.appendChild(title);
    for (const [label, value] of opts.describe(p)) {
      const row = document.createElement('div');
      row.className = 'tt-row';
      const v = document.createElement('strong'); v.textContent = value;
      const l = document.createElement('span'); l.textContent = label;
      row.append(v, l);
      tip.appendChild(row);
    }
    tip.hidden = false;
    const scale = container.clientWidth / width;
    const anchor = px * scale;
    const tipW = tip.offsetWidth;
    let left = anchor + 12;
    if (left + tipW > container.clientWidth) left = anchor - tipW - 12;
    tip.style.left = `${Math.max(left, 0)}px`;
    tip.style.top = `${Math.max(y(p.tpe) * scale - tip.offsetHeight - 12, 0)}px`;
  }
  function hide() {
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  }
  function nearest(clientX) {
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * width;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p.season) - sx) < Math.abs(x(points[best].season) - sx)) best = i; });
    return best;
  }
  hit.addEventListener('pointermove', (e) => show(nearest(e.clientX)));
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => show(focusIndex));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { show(Math.min(focusIndex + 1, points.length - 1)); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { show(Math.max(focusIndex - 1, 0)); e.preventDefault(); }
  });
}
