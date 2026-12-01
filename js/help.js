// Help labels: a small "?" button on headings and key-number labels that opens a short
// explanation with a link to the Guide. Wording lives in config/help.json; numbers in it
// ({star}, {neighbors}...) come from config/comps.json so they always match the model.
// Works by tap, click and keyboard (Enter/Space to open, Escape or a tap elsewhere to close).
// Load once per page: <script type="module" src="js/help.js">. It watches the page, so tabs
// rendered later get their buttons too.

const SELECTOR = 'main h2, main h3, main h4, main dt, main .prospect-tpe';
let items = [];
let pop = null;
let openBtn = null;

/** First item whose `match` text appears in `text` (case-insensitive), or null. Pure. */
export function findHelp(list, text) {
  const t = (text ?? '').toLowerCase();
  for (const it of list) if (it.match.some((m) => t.includes(m.toLowerCase()))) return it;
  return null;
}

/** Fill {placeholders} from comps settings. Pure. */
export function fillText(text, cfg) {
  const t = cfg?.outcomes?.productionThresholds ?? {};
  const vals = {
    star: t.star, solid: t.solid, average: t.average,
    shortSeasons: cfg?.outcomes?.shortCareer?.shlSeasons, neighbors: cfg?.neighbors, peakWeight: cfg?.peakTpe?.weight,
  };
  return text.replace(/\{(\w+)\}/g, (m, k) => (vals[k] != null ? String(vals[k]) : m));
}

function close({ focus = false } = {}) {
  if (!pop) return;
  pop.hidden = true;
  if (openBtn) {
    openBtn.setAttribute('aria-expanded', 'false');
    if (focus) openBtn.focus();
  }
  openBtn = null;
}

function place(btn) {
  const r = btn.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const w = Math.min(320, vw - 24);
  pop.style.width = `${w}px`;
  pop.style.left = `${Math.max(12, Math.min(r.left + window.scrollX - 12, window.scrollX + vw - w - 12))}px`;
  pop.style.top = `${r.bottom + window.scrollY + 8}px`;
}

function open(btn, item) {
  if (openBtn === btn) { close({ focus: true }); return; }
  close();
  pop.replaceChildren();
  const title = document.createElement('p');
  title.className = 'help-title';
  title.textContent = item.title;
  const body = document.createElement('p');
  body.textContent = item.filled;
  pop.append(title, body);
  if (item.guide) {
    const a = document.createElement('a');
    a.href = `guide.html${item.guide}`;
    a.textContent = 'More in the Guide';
    pop.append(a);
  }
  pop.setAttribute('aria-label', item.title);
  pop.hidden = false;
  place(btn);
  btn.setAttribute('aria-expanded', 'true');
  openBtn = btn;
  pop.focus({ preventScroll: true });
}

function attach(root) {
  for (const el of root.querySelectorAll(SELECTOR)) {
    if (el.dataset.help !== undefined || el.closest('.help-pop, .toc, .card-preview-wrap')) continue;
    const item = findHelp(items, el.textContent);
    el.dataset.help = item ? item.key : '';
    if (!item) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'help-btn';
    btn.textContent = '?';
    btn.setAttribute('aria-label', `What is "${item.title}"?`);
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'help-pop');
    btn.addEventListener('click', (e) => { e.stopPropagation(); open(btn, item); });
    el.append(' ', btn);
  }
}

async function init() {
  try {
    const [help, cfg] = await Promise.all([
      fetch('config/help.json').then((r) => r.json()),
      fetch('config/comps.json').then((r) => r.json()).catch(() => null),
    ]);
    items = help.items.map((it) => ({ ...it, filled: fillText(it.text, cfg) }));
  } catch { return; } // help is optional: the page works without it
  pop = document.createElement('div');
  pop.id = 'help-pop';
  pop.className = 'help-pop';
  pop.setAttribute('role', 'dialog');
  pop.tabIndex = -1;
  pop.hidden = true;
  document.body.append(pop);
  document.addEventListener('click', (e) => { if (pop && !pop.hidden && !pop.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop && !pop.hidden) close({ focus: true }); });
  window.addEventListener('resize', () => close());
  const main = document.querySelector('main');
  if (!main) return;
  attach(main);
  // Tabs and cards render later: attach to anything new (re-renders included).
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; attach(main); });
  }).observe(main, { childList: true, subtree: true });
}

if (typeof document !== 'undefined') init();
