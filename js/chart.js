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
    t.textContent = opts.peakLabel ? opts.peakLabel(opts.peak) : `Peak ${fmt(opts.peak.tpe)} · S${opts.peak.season}`;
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

// ---- Small shared pieces for the outlook charts ----

function frame(container, { height, left = 40, right = 16, top = 16, bottom = 40 }) {
  container.replaceChildren();
  const width = Math.max(container.clientWidth, 280);
  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img' }, container);
  const m = { left, right, top, bottom };
  return { svg, width, height, m, iw: width - m.left - m.right, ih: height - m.top - m.bottom };
}

function percentAxis(f, y, step = 25) {
  for (let v = 0; v <= 100; v += step) {
    el('line', { x1: f.m.left, x2: f.width - f.m.right, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }, f.svg);
    const t = el('text', { x: f.m.left - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--text-2)' }, f.svg);
    t.textContent = String(v);
  }
}

function makeTooltip(container) {
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;
  container.appendChild(tip);
  return {
    show(anchorX, anchorY, title, rows, scale) {
      tip.replaceChildren();
      const t = document.createElement('div'); t.className = 'tt-title'; t.textContent = title; tip.appendChild(t);
      for (const [value, label, key] of rows) {
        const row = document.createElement('div'); row.className = 'tt-row';
        const l = document.createElement('span');
        if (key) {
          const k = document.createElement('i'); k.className = 'tt-key'; k.style.background = key; l.appendChild(k);
        }
        l.append(label);
        const v = document.createElement('strong'); v.textContent = value;
        row.append(v, l); tip.appendChild(row);
      }
      tip.hidden = false;
      let left = anchorX * scale + 12;
      if (left + tip.offsetWidth > container.clientWidth) left = anchorX * scale - tip.offsetWidth - 12;
      tip.style.left = `${Math.max(left, 0)}px`;
      tip.style.top = `${Math.max(anchorY * scale - tip.offsetHeight - 8, 0)}px`;
    },
    hide() { tip.hidden = true; },
  };
}

/**
 * Columns on a 0-100 scale. bars: [{label, sublabel, value|null, title, rows}]
 * A null value draws a hollow placeholder ("not enough games").
 */
export function renderPercentileColumns(container, bars, opts = {}) {
  const f = frame(container, { height: opts.height ?? 220 });
  f.svg.setAttribute('aria-label', opts.ariaLabel ?? 'Percentile by season');
  const y = (v) => f.m.top + f.ih - (v / 100) * f.ih;
  percentAxis(f, y);
  const band = f.iw / bars.length;
  const bw = Math.min(24, band * 0.6);
  const tip = makeTooltip(container);
  // Thin axis labels and drop value labels when columns get narrow; tooltips keep every value.
  const labelEvery = Math.ceil(34 / band);
  const showValues = band >= 24;
  bars.forEach((b, i) => {
    const showLabel = i % labelEvery === 0 || i === bars.length - 1 && band * ((bars.length - 1) % labelEvery) >= 34;
    const cx = f.m.left + band * (i + 0.5);
    if (b.value != null) {
      const h = Math.max((b.value / 100) * f.ih, 1);
      const top = f.m.top + f.ih - h;
      const r = Math.min(4, h);
      // Rounded data end, square at the baseline.
      el('path', {
        d: `M${cx - bw / 2},${f.m.top + f.ih}V${top + r}Q${cx - bw / 2},${top} ${cx - bw / 2 + r},${top}H${cx + bw / 2 - r}Q${cx + bw / 2},${top} ${cx + bw / 2},${top + r}V${f.m.top + f.ih}Z`,
        fill: 'var(--accent)',
        'fill-opacity': b.partial ? 0.4 : 1,
      }, f.svg);
      if (showValues) {
        const t = el('text', { x: cx, y: top - 6, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text)' }, f.svg);
        t.textContent = String(Math.round(b.value));
      }
    } else {
      el('rect', { x: cx - bw / 2, y: f.m.top + f.ih - 8, width: bw, height: 8, rx: 2, fill: 'none', stroke: 'var(--axis)', 'stroke-dasharray': '2 2' }, f.svg);
    }
    if (showLabel) {
      const l1 = el('text', { x: cx, y: f.height - 22, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, f.svg);
      l1.textContent = b.label;
      if (b.sublabel) {
        const l2 = el('text', { x: cx, y: f.height - 6, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--text-2)' }, f.svg);
        l2.textContent = b.sublabel;
      }
    }
    const hit = el('rect', { x: cx - band / 2, y: f.m.top, width: band, height: f.ih, fill: 'transparent', tabindex: 0 }, f.svg);
    const show = () => tip.show(cx, b.value != null ? y(b.value) : f.m.top + f.ih, b.title, b.rows, container.clientWidth / f.width);
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('focus', show);
    hit.addEventListener('pointerleave', tip.hide);
    hit.addEventListener('blur', tip.hide);
  });
}

/**
 * Lines on a 0-100 % scale. x: [{label, sublabel}], series: [{name, color, values: [0..1|null]}]
 * Direct end labels plus crosshair tooltip.
 */
export function renderProbabilityLines(container, xs, series, opts = {}) {
  const f = frame(container, { height: opts.height ?? 220, right: 96 });
  f.svg.setAttribute('aria-label', opts.ariaLabel ?? 'Outcome probability by season');
  const y = (v) => f.m.top + f.ih - (v / 100) * f.ih;
  percentAxis(f, y);
  const x = (i) => f.m.left + (xs.length === 1 ? f.iw / 2 : (i / (xs.length - 1)) * f.iw);
  const gap = xs.length > 1 ? f.iw / (xs.length - 1) : f.iw;
  const labelEvery = Math.ceil(34 / gap);
  const dots = gap >= 14; // markers only when points are spread out
  xs.forEach((p, i) => {
    if (i % labelEvery !== 0 && !(i === xs.length - 1 && gap * ((xs.length - 1) % labelEvery) >= 34)) return;
    const l1 = el('text', { x: x(i), y: f.height - 22, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, f.svg);
    l1.textContent = p.label;
    if (p.sublabel) {
      const l2 = el('text', { x: x(i), y: f.height - 6, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--text-2)' }, f.svg);
      l2.textContent = p.sublabel;
    }
  });
  const ends = [];
  for (const s of series) {
    const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v * 100)]));
    let d = '';
    pts.forEach((p, i) => { if (p) d += `${d && pts[i - 1] ? 'L' : 'M'}${p[0]},${p[1]}`; });
    el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, f.svg);
    if (dots) pts.forEach((p) => { if (p) el('circle', { cx: p[0], cy: p[1], r: 4, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2 }, f.svg); });
    const lastIdx = s.values.findLastIndex((v) => v != null);
    if (lastIdx >= 0) ends.push({ s, x: x(lastIdx), y: y(s.values[lastIdx] * 100), v: s.values[lastIdx] });
  }
  // End labels; when two collide, place them on opposite sides of their midpoint.
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) {
    if (ends[i].y - ends[i - 1].y < 16) {
      const mid = (ends[i].y + ends[i - 1].y) / 2;
      ends[i - 1].ly = mid - 8; ends[i].ly = mid + 8;
    }
  }
  // Keep labels above the baseline so they never sit on the x-axis labels.
  const floor = y(0) - 4;
  for (let i = ends.length - 1; i >= 0; i--) {
    const limit = i === ends.length - 1 ? floor : (ends[i + 1].ly ?? ends[i + 1].y) - 16;
    if ((ends[i].ly ?? ends[i].y) > limit) ends[i].ly = limit;
  }
  for (const e of ends) {
    const t = el('text', { x: e.x + 10, y: (e.ly ?? e.y) + 4, 'font-size': 12, fill: 'var(--text)' }, f.svg);
    t.textContent = `${e.s.name} ${Math.round(e.v * 100)}%`;
  }

  const tip = makeTooltip(container);
  const cross = el('line', { y1: f.m.top, y2: f.m.top + f.ih, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' }, f.svg);
  const hit = el('rect', { x: f.m.left - 12, y: f.m.top, width: f.iw + 24, height: f.ih, fill: 'transparent', tabindex: 0 }, f.svg);
  let idx = xs.length - 1;
  const show = (i) => {
    idx = i;
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    const rows = series.map((s) => [s.values[i] == null ? '–' : `${Math.round(s.values[i] * 100)}%`, s.name, s.color]);
    tip.show(x(i), f.m.top + 10, opts.title?.(i) ?? xs[i].label, rows, container.clientWidth / f.width);
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.hide(); };
  hit.addEventListener('pointermove', (e) => {
    const r = f.svg.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * f.width;
    let best = 0;
    xs.forEach((_, i) => { if (Math.abs(x(i) - sx) < Math.abs(x(best) - sx)) best = i; });
    show(best);
  });
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => show(idx));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { show(Math.min(idx + 1, xs.length - 1)); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { show(Math.max(idx - 1, 0)); e.preventDefault(); }
  });
}

/**
 * General line chart over numeric x (game number, season...). Handles negative values
 * with a zero baseline. points: [{x, y, ...}]; opts: {ariaLabel, xLabel(x), yFormat(v),
 * describe(p) -> [[value, label], ...], title(p), dots, height}.
 */
export function renderLineChart(container, points, opts = {}) {
  const f = frame(container, { height: opts.height ?? 240, left: 48, bottom: 30, top: 16, right: 16 });
  f.svg.setAttribute('aria-label', opts.ariaLabel ?? 'Line chart');
  if (!points.length) return;
  const xs = points.map((p) => p.x);
  // Optional comparison series (e.g. the league average): drawn dashed and neutral.
  const cmp = opts.compare?.points ?? [];
  const ys = [...points.map((p) => p.y), ...cmp.map((p) => p.y)];
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let lo = Math.min(0, ...ys), hi = Math.max(0, ...ys);
  if (opts.yDomain) [lo, hi] = opts.yDomain;
  const step = niceStep(hi - lo || 1, 5);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const x = (v) => f.m.left + (x1 === x0 ? f.iw / 2 : ((v - x0) / (x1 - x0)) * f.iw);
  const y = (v) => f.m.top + f.ih - ((v - lo) / (hi - lo)) * f.ih;
  const yFmt = opts.yFormat ?? ((v) => fmt(v));

  for (let v = lo; v <= hi + 1e-9; v += step) {
    el('line', { x1: f.m.left, x2: f.width - f.m.right, y1: y(v), y2: y(v), stroke: Math.abs(v) < 1e-9 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }, f.svg);
    const t = el('text', { x: f.m.left - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--text-2)' }, f.svg);
    t.textContent = yFmt(v);
  }
  const span = x1 - x0 || 1;
  const tickEvery = Math.max(1, Math.ceil(span / Math.max(2, Math.floor(f.iw / 60))));
  for (let v = x0; v <= x1; v += tickEvery) {
    const t = el('text', { x: x(v), y: f.height - 8, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text-2)' }, f.svg);
    t.textContent = opts.xLabel ? opts.xLabel(v) : String(v);
  }
  if (cmp.length > 1) {
    const dc = cmp.map((p, i) => `${i ? 'L' : 'M'}${x(p.x)},${y(p.y)}`).join('');
    el('path', { d: dc, fill: 'none', stroke: 'var(--text-2)', 'stroke-width': 2, 'stroke-dasharray': '5 4', 'stroke-linecap': 'round' }, f.svg);
    const lc = el('text', { x: Math.min(x(cmp.at(-1).x), f.width - f.m.right), y: y(cmp.at(-1).y) + 16, 'text-anchor': 'end', 'font-size': 12, fill: 'var(--text-2)' }, f.svg);
    lc.textContent = opts.compare.label ?? '';
  }
  // Area wash between the line and zero, then the 2px line.
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.x)},${y(p.y)}`).join('');
  // Shade down to the axis floor: 0 when the axis includes it, else the bottom of a zoomed-in axis.
  const floor = y(Math.min(Math.max(0, lo), hi));
  el('path', { d: `${d}L${x(x1)},${floor}L${x(x0)},${floor}Z`, fill: 'var(--accent-wash)', stroke: 'none' }, f.svg);
  el('path', { d, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, f.svg);
  if (opts.dots ?? points.length <= 40) {
    for (const p of points) el('circle', { cx: x(p.x), cy: y(p.y), r: 3.5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2 }, f.svg);
  }
  // Highlighted points (e.g. championship seasons): a ringed dot plus a glyph above it.
  if (opts.highlight) {
    for (const p of points.filter(opts.highlight)) {
      el('circle', { cx: x(p.x), cy: y(p.y), r: 5, fill: 'var(--o-star)', stroke: 'var(--surface)', 'stroke-width': 2 }, f.svg);
      const g = el('text', { x: x(p.x), y: y(p.y) - 9, 'text-anchor': 'middle', 'font-size': 12, fill: 'var(--text)' }, f.svg);
      g.textContent = opts.highlightGlyph ?? '★';
    }
  }
  const last = points.at(-1);
  const end = el('text', { x: Math.min(x(last.x), f.width - f.m.right), y: y(last.y) - 10, 'text-anchor': 'end', 'font-size': 12, 'font-weight': 600, fill: 'var(--text)' }, f.svg);
  end.textContent = opts.endLabel ? opts.endLabel(last) : yFmt(last.y);

  const tip = makeTooltip(container);
  const cross = el('line', { y1: f.m.top, y2: f.m.top + f.ih, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' }, f.svg);
  const dot = el('circle', { r: 5, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }, f.svg);
  const hit = el('rect', { x: f.m.left, y: f.m.top, width: f.iw, height: f.ih, fill: 'transparent', tabindex: 0 }, f.svg);
  let idx = points.length - 1;
  const show = (i) => {
    idx = i;
    const p = points[i];
    cross.setAttribute('x1', x(p.x)); cross.setAttribute('x2', x(p.x)); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(p.x)); dot.setAttribute('cy', y(p.y)); dot.setAttribute('visibility', 'visible');
    tip.show(x(p.x), y(p.y), opts.title ? opts.title(p) : String(p.x), (opts.describe ? opts.describe(p) : [[yFmt(p.y), '']]), container.clientWidth / f.width);
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); tip.hide(); };
  hit.addEventListener('pointermove', (e) => {
    const r = f.svg.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * f.width;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p.x) - sx) < Math.abs(x(points[best].x) - sx)) best = i; });
    show(best);
  });
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => show(idx));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { show(Math.min(idx + 1, points.length - 1)); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { show(Math.max(idx - 1, 0)); e.preventDefault(); }
  });
}

/** Diverging step (0 = worst … 3 = neutral … 6 = best) for a 0-100 percentile. */
export function divergingStep(pct) {
  if (pct == null) return null;
  const cuts = [14, 28, 42, 58, 72, 86];
  let s = 0;
  while (s < cuts.length && pct >= cuts[s]) s++;
  return s;
}
