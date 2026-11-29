// Shareable card layout: canvas sizes and where each block goes. Pure functions.

export const FORMATS = {
  wide: { label: 'Wide · 1200×675', note: 'Discord, X', w: 1200, h: 675, maxSections: 2 },
  square: { label: 'Square · 1080×1080', note: 'Forums, Instagram', w: 1080, h: 1080, maxSections: 4 },
  tall: { label: 'Tall · 1080×1350', note: 'Phones', w: 1080, h: 1350, maxSections: 4 },
};

export const SECTIONS = [
  { key: 'production', label: 'Production by SHL year' },
  { key: 'tpe', label: 'TPE path' },
  { key: 'tiles', label: 'Percentile tiles' },
  { key: 'comps', label: 'Comps' },
  { key: 'trophies', label: 'Trophies and medals' },
  { key: 'career', label: 'Career totals' },
];

export const DEFAULT_SECTIONS = {
  wide: ['production', 'tpe'],
  square: ['production', 'tpe', 'comps', 'tiles'],
  tall: ['production', 'tpe', 'comps', 'tiles'],
};

/**
 * Rectangles for one card: header, key-number row, sections and footer.
 * Sections fill a two-column grid; an odd one out spans the full width at the bottom.
 * Extra sections beyond the format's maximum are dropped (returned as `dropped`).
 */
export function cardLayout(formatKey, sectionKeys) {
  const f = FORMATS[formatKey];
  const pad = f.w >= 1100 ? 48 : 40;
  const gap = 24;
  const header = { x: 0, y: 0, w: f.w, h: f.h > f.w ? 192 : 176 }; // room for name, meta line and badges
  const keys = { x: pad, y: header.h + 20, w: f.w - 2 * pad, h: 96 };
  const footer = { x: pad, y: f.h - 52, w: f.w - 2 * pad, h: 36 };
  const keep = sectionKeys.slice(0, f.maxSections);
  const top = keys.y + keys.h + gap;
  const areaH = footer.y - gap - top;
  const n = keep.length;
  const rows = Math.max(1, Math.ceil(n / 2));
  const cellH = (areaH - gap * (rows - 1)) / rows;
  const colW = (keys.w - gap) / 2;
  const sections = keep.map((key, i) => {
    const row = Math.floor(i / 2);
    const lastAlone = n % 2 === 1 && i === n - 1;
    return {
      key,
      x: lastAlone || n === 1 ? pad : pad + (i % 2) * (colW + gap),
      y: top + row * (cellH + gap),
      w: lastAlone || n === 1 ? keys.w : colW,
      h: cellH,
    };
  });
  return { w: f.w, h: f.h, pad, header, keys, sections, footer, dropped: sectionKeys.slice(f.maxSections) };
}

/** Shorten text to fit `maxWidth` with an ellipsis, using a measure(text) function. */
export function fitText(text, maxWidth, measure) {
  if (measure(text) <= maxWidth) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${text.slice(0, mid)}…`) <= maxWidth) lo = mid; else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}
