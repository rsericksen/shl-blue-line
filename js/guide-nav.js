// Guide navigation: the table of contents follows the reader (sticky side list on wide
// screens, a collapsible "On this page" bar on phones), highlights the section in view,
// adds a copy-link button to each heading, and shows a back-to-top link.
const toc = document.getElementById('toc');
const links = [...toc.querySelectorAll('a[href^="#"]')];
const current = toc.querySelector('.toc-current');
const sections = links.map((a) => document.getElementById(a.hash.slice(1))).filter(Boolean);
const wide = window.matchMedia('(min-width: 1000px)');

// Wide screens: the list is always open (no summary). Phones: closed until tapped.
function layout() {
  toc.open = wide.matches;
  toc.classList.toggle('is-side', wide.matches);
}
layout();
wide.addEventListener('change', layout);
toc.querySelector('summary').addEventListener('click', (e) => { if (wide.matches) e.preventDefault(); });

// Picking a section on a phone closes the list.
for (const a of links) a.addEventListener('click', () => { if (!wide.matches) toc.open = false; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && toc.open && !wide.matches) { toc.open = false; toc.querySelector('summary').focus(); }
});

// Scroll-spy: the active section is the last heading above a line near the top of the view.
function setActive(id) {
  for (const a of links) {
    if (a.hash === `#${id}`) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  }
  const a = links.find((l) => l.hash === `#${id}`);
  current.textContent = a ? a.textContent : '';
  // Keep the active entry visible when the side list scrolls.
  if (a && wide.matches) {
    const box = toc.querySelector('nav');
    if (a.offsetTop < box.scrollTop || a.offsetTop > box.scrollTop + box.clientHeight - 24) box.scrollTop = a.offsetTop - 40;
  }
}
let ticking = false;
function spy() {
  ticking = false;
  const line = Math.min(160, window.innerHeight * 0.3);
  let active = sections[0];
  for (const s of sections) if (s.getBoundingClientRect().top <= line) active = s;
  // At the very bottom, the last section is the one being read.
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) active = sections.at(-1);
  if (active) setActive(active.id);
  toTop.hidden = window.scrollY < 600;
}
const toTop = document.querySelector('.to-top');
window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(spy); } }, { passive: true });
window.addEventListener('resize', spy);
spy();

// Copy-link buttons on headings.
for (const hd of document.querySelectorAll('.guide-body h2[id], .guide-body h3[id]')) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'anchor-copy';
  b.setAttribute('aria-label', `Copy link to "${hd.textContent}"`);
  b.textContent = '#';
  b.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#${hd.id}`;
    history.replaceState(null, '', `#${hd.id}`);
    try {
      await navigator.clipboard.writeText(url);
      b.textContent = 'Copied';
    } catch {
      b.textContent = 'Link in address bar';
    }
    b.classList.add('done');
    setTimeout(() => { b.textContent = '#'; b.classList.remove('done'); }, 1600);
  });
  hd.append(' ', b);
}

// Back to top: move focus to the page top too, for keyboard and screen-reader users.
toTop.addEventListener('click', () => {
  requestAnimationFrame(() => document.querySelector('main h1')?.focus({ preventScroll: true }));
});
document.querySelector('main h1')?.setAttribute('tabindex', '-1');
