// Draws a shareable player card on a <canvas>. Colors mirror the site's tokens; the
// "team" theme uses the team's colors for the header band only, so the body stays readable.
import { cardLayout, fitText } from './card-layout.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const THEMES = {
  light: { bg: '#ffffff', ink: '#191919', muted: '#666666', grid: '#e7e7e7', panel: '#f5f6f8', accent: '#257de0', band: '#257de0', bandInk: '#ffffff', bandMuted: 'rgba(255,255,255,0.82)',
    dv: ['#9e1f20', '#d93a3b', '#f29b9b', '#efefef', '#84b9f3', '#2370cd', '#0f4a96'], dvInk: ['#fff', '#fff', '#0b0b0b', '#191919', '#0b0b0b', '#fff', '#fff'] },
  dark: { bg: '#141414', ink: '#efefef', muted: '#9c9c9c', grid: '#303030', panel: '#1f1f1f', accent: '#338ced', band: '#1757ac', bandInk: '#ffffff', bandMuted: 'rgba(255,255,255,0.8)',
    dv: ['#f5a3a3', '#d94445', '#8a2c2d', '#383838', '#1b4f8f', '#2f7fd9', '#9dc8f7'], dvInk: ['#0b0b0b', '#fff', '#fff', '#efefef', '#fff', '#fff', '#0b0b0b'] },
};
const OUTCOME = { star: '#0f4a96', solid: '#2370cd', average: '#519ced', depth: '#84b9f3', short: '#c2c2c2', developing: '#ffffff' };
const OUTCOME_INK = { star: '#fff', solid: '#fff', average: '#0b0b0b', depth: '#0b0b0b', short: '#0b0b0b', developing: '#191919' };
const MEDAL = { gold: '#e2b53a', silver: '#c3c8cf', bronze: '#cd8a55' };

const hexRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
function luminance(hex) {
  const c = hexRgb(hex);
  if (!c) return 1;
  const lin = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}
/** WCAG contrast ratio between two hex colors. */
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Mix `hex` into `base` by `t` (0..1). */
function mix(base, hex, t) {
  const a = hexRgb(base), b = hexRgb(hex);
  if (!a || !b) return base;
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
/** Readable text color (near-black or white) on a background hex. */
function inkOn(hex) {
  return luminance(hex) > 0.4 ? '#0b0b0b' : '#ffffff';
}

/**
 * Card colors. The team theme carries the team's colors through the card: header band in
 * the primary color (with the team's own text color when readable), a stripe in the
 * secondary color, chart marks in whichever team color reads on the panels (falling back to
 * the site blue), and panels lightly tinted. Percentile tiles keep the red-to-blue scale.
 */
export function themeFor(name, teamColors) {
  if (name !== 'team' || !hexRgb(teamColors?.primary)) return THEMES[name === 'dark' ? 'dark' : 'light'];
  const { primary, secondary, text: teamText } = teamColors;
  const base = THEMES.light;
  const panel = mix('#ffffff', primary, 0.06);
  const bandInk = hexRgb(teamText) && contrast(teamText, primary) >= 4.5 ? teamText : inkOn(primary);
  const accent = [primary, secondary].find((c) => hexRgb(c) && contrast(c, panel) >= 3) ?? base.accent;
  return {
    ...base,
    panel,
    grid: mix('#ffffff', primary, 0.16),
    accent,
    band: primary,
    bandInk,
    bandMuted: inkOn(primary) === '#ffffff' ? 'rgba(255,255,255,0.82)' : 'rgba(0,0,0,0.7)',
    stripe: hexRgb(secondary) ? secondary : null,
  };
}

const divStep = (pct) => { const cuts = [14, 28, 42, 58, 72, 86]; let s = 0; while (s < cuts.length && pct >= cuts[s]) s++; return s; };

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(ctx, str, x, y, { size = 16, weight = 400, color, align = 'left', max } = {}) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  const s = max ? fitText(String(str), max, (t) => ctx.measureText(t).width) : String(str);
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}
/** A pill with text; returns its width. */
function pill(ctx, str, x, y, { bg, ink, size = 15, border } = {}) {
  ctx.font = `600 ${size}px ${FONT}`;
  const w = ctx.measureText(str).width + 22;
  const h = size + 14;
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  if (border) { ctx.strokeStyle = border; ctx.lineWidth = 1.5; ctx.stroke(); }
  text(ctx, str, x + 11, y + h / 2 + size * 0.36, { size, weight: 600, color: ink });
  return w;
}
function logo(ctx, x, y, s, tile, mark) {
  const k = s / 28;
  rr(ctx, x, y, s, s, 7.5 * k);
  ctx.fillStyle = tile;
  ctx.fill();
  ctx.fillStyle = mark;
  ctx.fillRect(x + 9.5 * k, y, 4 * k, s);
  ctx.strokeStyle = mark;
  ctx.lineWidth = 2.4 * k;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(x + 3.5 * k, y + 22 * k);
  ctx.bezierCurveTo(x + 8 * k, y + 21 * k, x + 14 * k, y + 19.5 * k, x + 18 * k, y + 14.5 * k);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x + 20.6 * k, y + 11.6 * k, 3.4 * k, 0, Math.PI * 2);
  ctx.fill();
}
function sectionFrame(ctx, r, title, t) {
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fillStyle = t.panel;
  ctx.fill();
  text(ctx, title, r.x + 20, r.y + 34, { size: 18, weight: 700, color: t.ink, max: r.w - 40 });
  return { x: r.x + 20, y: r.y + 52, w: r.w - 40, h: r.h - 68 };
}

// ---------- sections ----------
function drawProduction(ctx, r, d, t) {
  const a = sectionFrame(ctx, r, `${d.production.title} by ${d.production.unit} year`, t);
  const bars = d.production.bars.slice(-12);
  if (!bars.length) { text(ctx, `No ${d.production.unit} seasons yet`, a.x, a.y + 30, { size: 16, color: t.muted }); return; }
  const base = a.y + a.h - 34;
  const top = a.y + 22;
  const band = a.w / bars.length;
  const bw = Math.min(46, band * 0.62);
  ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
  for (const v of [0, 50, 100]) {
    const y = base - (v / 100) * (base - top);
    ctx.beginPath(); ctx.moveTo(a.x, y); ctx.lineTo(a.x + a.w, y); ctx.stroke();
  }
  bars.forEach((b, i) => {
    const cx = a.x + band * (i + 0.5);
    if (b.value != null) {
      const hgt = Math.max(3, (b.value / 100) * (base - top));
      rr(ctx, cx - bw / 2, base - hgt, bw, hgt, Math.min(6, hgt / 2));
      ctx.globalAlpha = b.partial ? 0.45 : 1;
      ctx.fillStyle = t.accent;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (band >= 30) text(ctx, Math.round(b.value), cx, base - hgt - 8, { size: 15, weight: 700, color: t.ink, align: 'center' });
    }
    if (band >= 34 || i % 2 === 0) {
      text(ctx, b.label, cx, base + 20, { size: 13, color: t.muted, align: 'center' });
      text(ctx, b.season ?? '', cx, base + 36, { size: 12, color: t.muted, align: 'center' });
    }
  });
}

function drawTpe(ctx, r, d, t) {
  const a = sectionFrame(ctx, r, d.tpe.title, t);
  const rows = d.tpe.rows;
  if (rows.length < 2) { text(ctx, 'Not enough history yet', a.x, a.y + 30, { size: 16, color: t.muted }); return; }
  const left = a.x + 44, right = a.x + a.w - 8, top = a.y + 14, base = a.y + a.h - 30;
  const xs = rows.map((p) => p.season);
  const lo = 0, hi = Math.ceil(Math.max(...rows.map((p) => p.tpe)) / 500) * 500;
  const X = (s) => left + ((s - xs[0]) / (xs.at(-1) - xs[0] || 1)) * (right - left);
  const Y = (v) => base - ((v - lo) / (hi - lo || 1)) * (base - top);
  ctx.lineWidth = 1;
  for (let v = 0; v <= hi; v += hi > 2000 ? 1000 : 500) {
    ctx.strokeStyle = t.grid; ctx.beginPath(); ctx.moveTo(left, Y(v)); ctx.lineTo(right, Y(v)); ctx.stroke();
    text(ctx, v >= 1000 ? `${v / 1000}k` : v, left - 8, Y(v) + 5, { size: 12, color: t.muted, align: 'right' });
  }
  const step = Math.max(1, Math.ceil(xs.length / 6));
  xs.forEach((s, i) => { if (i % step === 0 || i === xs.length - 1) text(ctx, `S${s}`, X(s), base + 20, { size: 12, color: t.muted, align: 'center' }); });
  if (d.tpe.regressionStart >= xs[0] && d.tpe.regressionStart <= xs.at(-1)) {
    ctx.strokeStyle = t.muted; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(X(d.tpe.regressionStart), top); ctx.lineTo(X(d.tpe.regressionStart), base); ctx.stroke();
    ctx.setLineDash([]);
    // Label near the axis so it never collides with the peak label above.
    text(ctx, `Regression S${d.tpe.regressionStart}`, X(d.tpe.regressionStart) + 6, base - 8, { size: 12, color: t.muted });
  }
  const line = (pts, dash) => {
    if (pts.length < 2) return;
    ctx.strokeStyle = t.accent; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash(dash);
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p.season), Y(p.tpe)) : ctx.moveTo(X(p.season), Y(p.tpe)))); ctx.stroke();
    ctx.setLineDash([]);
  };
  const actual = rows.filter((p) => p.kind === 'actual');
  const proj = rows.filter((p) => p.kind !== 'actual');
  line(actual, []);
  for (const p of actual) { ctx.beginPath(); ctx.arc(X(p.season), Y(p.tpe), 4.5, 0, Math.PI * 2); ctx.fillStyle = t.accent; ctx.fill(); }
  line(actual.length ? [actual.at(-1), ...proj] : proj, [8, 7]);
  if (d.tpe.peak && d.tpe.peak.season >= xs[0] && d.tpe.peak.season <= xs.at(-1)) {
    const px = X(d.tpe.peak.season), py = Y(d.tpe.peak.tpe);
    ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fillStyle = t.accent; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = t.panel; ctx.stroke();
    text(ctx, `Peak ${d.tpe.peak.tpe.toLocaleString('en-US')} · S${d.tpe.peak.season}`, Math.min(Math.max(px, left + 70), right - 70), py - 14, { size: 14, weight: 700, color: t.ink, align: 'center' });
  }
}

function drawTiles(ctx, r, d, t) {
  const a = sectionFrame(ctx, r, `Percentiles vs ${d.tiles.unit ? `${d.tiles.unit} ` : ''}position${d.tiles.seasons ? ` · ${d.tiles.seasons}` : ''}`, t);
  const tiles = d.tiles.items.slice(0, 8);
  if (!tiles.length) { text(ctx, d.tiles.empty ?? 'Appears after an SHL season', a.x, a.y + 30, { size: 16, color: t.muted }); return; }
  const cols = 4, rows = Math.ceil(tiles.length / cols), gap = 10;
  const tw = (a.w - gap * (cols - 1)) / cols, th = Math.min(150, (a.h - gap * (rows - 1)) / rows);
  tiles.forEach((tile, i) => {
    const x = a.x + (i % cols) * (tw + gap), y = a.y + Math.floor(i / cols) * (th + gap);
    const s = divStep(tile.pct);
    rr(ctx, x, y, tw, th, 10); ctx.fillStyle = t.dv[s]; ctx.fill();
    text(ctx, tile.label, x + 12, y + 24, { size: 15, weight: 600, color: t.dvInk[s], max: tw - 20 });
    text(ctx, Math.round(tile.pct), x + 12, y + th - 16, { size: Math.min(52, th * 0.45), weight: 800, color: t.dvInk[s] });
  });
}

function drawComps(ctx, r, d, t) {
  const a = sectionFrame(ctx, r, `Most similar careers · first ${d.comps.stage} ${d.comps.unit} year${d.comps.stage === 1 ? '' : 's'}`, t);
  const cols = [[d.comps.titles[0], d.comps.shl], [d.comps.titles[1], d.comps.nhl]];
  const cw = (a.w - 20) / 2;
  const lineH = Math.min(78, (a.h - 70) / 3);
  const big = lineH >= 62;
  cols.forEach(([title, list], c) => {
    const x = a.x + c * (cw + 20);
    text(ctx, title, x, a.y + 14, { size: 13, weight: 700, color: t.muted });
    list.slice(0, 3).forEach((item, i) => {
      const y = a.y + 40 + i * lineH;
      const oc = OUTCOME[item.outcome] ?? t.grid;
      rr(ctx, x, y - 14, 16, 16, 4); ctx.fillStyle = oc; ctx.fill();
      if (item.outcome === 'developing') { ctx.strokeStyle = t.grid; ctx.lineWidth = 1; ctx.stroke(); }
      text(ctx, item.name, x + 24, y, { size: big ? 19 : 16, weight: 600, color: t.ink, max: cw - 80 });
      text(ctx, `${Math.round(item.similarity)}%`, x + cw, y, { size: big ? 19 : 16, weight: 700, color: t.ink, align: 'right' });
      if (lineH >= 40) text(ctx, item.detail ?? '', x + 24, y + (big ? 24 : 18), { size: big ? 14 : 12, color: t.muted, max: cw - 30 });
    });
  });
  if (d.comps.playsLike) {
    text(ctx, `${d.comps.playsLikeLabel ?? 'This season plays like'} ${d.comps.playsLike.name} (${d.comps.playsLike.detail}) · ${Math.round(d.comps.playsLike.similarity)}%`,
      a.x, a.y + a.h - 4, { size: 13, color: t.muted, max: a.w });
  }
}

function drawTrophies(ctx, r, d, t) {
  const a = sectionFrame(ctx, r, 'Trophies and medals', t);
  if (!d.honors.length) { text(ctx, 'No championships or medals yet', a.x, a.y + 30, { size: 16, color: t.muted }); return; }
  let x = a.x, y = a.y + 6;
  for (const g of d.honors) {
    ctx.font = `600 16px ${FONT}`;
    const w = ctx.measureText(g.label).width + 22;
    if (x + w > a.x + a.w) { x = a.x; y += 42; }
    if (y + 30 > a.y + a.h) break;
    const bg = g.kind === 'cup' ? (g.league === 0 ? '#0f4a96' : '#2370cd') : MEDAL[g.medal];
    x += pill(ctx, g.label, x, y, { bg, ink: g.kind === 'cup' ? '#ffffff' : '#0b0b0b', size: 16 }) + 10;
  }
  if (d.honorsNote) text(ctx, d.honorsNote, a.x, a.y + a.h - 4, { size: 13, color: t.muted, max: a.w });
}

function drawCareer(ctx, r, d, t) {
  const a = sectionFrame(ctx, r, d.career.title ?? 'SHL career', t);
  const items = d.career.items;
  if (!items.length) { text(ctx, d.career.empty ?? 'No SHL games yet', a.x, a.y + 30, { size: 16, color: t.muted }); return; }
  const cw = a.w / items.length;
  items.forEach((it, i) => {
    const x = a.x + i * cw;
    text(ctx, it.label, x, a.y + 16, { size: 14, color: t.muted });
    const vs = Math.min(a.h > 220 ? 56 : 40, cw * 0.34);
    text(ctx, it.value, x, a.y + 20 + vs, { size: vs, weight: 800, color: t.ink, max: cw - 10 });
    if (it.sub) text(ctx, it.sub, x, a.y + 44 + vs, { size: 14, color: t.muted, max: cw - 10 });
  });
  // Next milestone right under the numbers, not stranded at the bottom of a tall section.
  const vs0 = Math.min(a.h > 220 ? 56 : 40, (a.w / items.length) * 0.34);
  if (d.career.note) text(ctx, d.career.note, a.x, Math.min(a.y + 84 + vs0, a.y + a.h - 4), { size: 15, weight: 600, color: t.ink, max: a.w });
}

const DRAW = { production: drawProduction, tpe: drawTpe, tiles: drawTiles, comps: drawComps, trophies: drawTrophies, career: drawCareer };

/** Draw the whole card. data: see card-tab.js gatherCardData(). */
export function drawCard(canvas, data, { format = 'wide', theme = 'light', sections = [] } = {}) {
  const L = cardLayout(format, sections);
  canvas.width = L.w;
  canvas.height = L.h;
  const ctx = canvas.getContext('2d');
  const t = themeFor(theme, data.teamColors);
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, L.w, L.h);

  // Header band: logo, name, meta line, badges.
  const H = L.header;
  ctx.fillStyle = t.band;
  ctx.fillRect(H.x, H.y, H.w, H.h);
  if (t.stripe) { ctx.fillStyle = t.stripe; ctx.fillRect(H.x, H.y + H.h - 8, H.w, 8); } // team secondary color
  const lx = L.pad, ls = 56;
  logo(ctx, lx, L.pad - 8, ls, t.bandInk === '#ffffff' ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)', t.bandInk);
  const nx = lx + ls + 18;
  text(ctx, data.name, nx, L.pad + 26, { size: 42, weight: 800, color: t.bandInk, max: L.w - nx - L.pad });
  text(ctx, data.meta, nx, L.pad + 58, { size: 18, color: t.bandMuted, max: L.w - nx - L.pad });
  let bx = nx;
  const by = H.h - 52;
  for (const b of data.badges) {
    ctx.font = `600 15px ${FONT}`;
    const w = ctx.measureText(b.text).width + 22;
    if (bx + w > L.w - L.pad) break;
    bx += pill(ctx, b.text, bx, by, b.style === 'medal' ? { bg: MEDAL[b.medal], ink: '#0b0b0b' }
      : b.style === 'cup' ? { bg: '#ffffff', ink: '#0f4a96' }
        : b.style === 'final' ? { bg: '#191919', ink: '#ffffff', border: 'rgba(255,255,255,0.6)' }
          : b.style === 'outcome' ? { bg: OUTCOME[b.outcome] ?? '#ffffff', ink: OUTCOME_INK[b.outcome] ?? '#191919', border: 'rgba(255,255,255,0.7)' }
            : { bg: t.bandInk === '#ffffff' ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)', ink: t.bandInk }) + 8;
  }

  // Key numbers
  const K = L.keys;
  const kw = K.w / data.keys.length;
  data.keys.forEach((k, i) => {
    const x = K.x + i * kw;
    text(ctx, k.label, x, K.y + 22, { size: 15, color: t.muted, max: kw - 16 });
    text(ctx, k.value, x, K.y + 62, { size: 34, weight: 800, color: t.ink, max: kw - 16 });
    if (k.sub) text(ctx, k.sub, x, K.y + 86, { size: 14, color: t.muted, max: kw - 16 });
  });

  for (const s of L.sections) DRAW[s.key]?.(ctx, s, data, t);

  // Footer
  const F = L.footer;
  ctx.strokeStyle = t.grid; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(F.x, F.y); ctx.lineTo(F.x + F.w, F.y); ctx.stroke();
  text(ctx, `Blue Line · ${data.siteUrl}`, F.x, F.y + 26, { size: 15, weight: 600, color: t.ink, max: F.w * 0.55 });
  text(ctx, data.footnote, F.x + F.w, F.y + 26, { size: 13, color: t.muted, align: 'right', max: F.w * 0.44 });
  return L;
}
