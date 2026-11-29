// Accessible tabs (WAI-ARIA tabs pattern) synced to the URL hash.
// Markup: [role=tablist] > button[role=tab][aria-controls=panel-id][data-tab=id]
//         section#panel-id[role=tabpanel]

export function setupTabs(tablist, { defaultTab, storageKey, onShow }) {
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  const ids = tabs.map((t) => t.dataset.tab);
  let current = null;

  const stored = () => { try { return localStorage.getItem(storageKey); } catch { return null; } };
  const store = (id) => { try { localStorage.setItem(storageKey, id); } catch { /* private mode */ } };

  function show(id, { focus = false, updateHash = true } = {}) {
    if (!ids.includes(id)) id = defaultTab;
    for (const t of tabs) {
      const on = t.dataset.tab === id;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      if (on && focus) t.focus();
    }
    if (updateHash && location.hash !== `#${id}`) {
      history.replaceState(null, '', `${location.pathname}${location.search}#${id}`);
    }
    store(id);
    const changed = id !== current;
    current = id;
    if (changed) onShow?.(id);
  }

  tabs.forEach((t, i) => {
    t.addEventListener('click', () => show(t.dataset.tab));
    t.addEventListener('keydown', (e) => {
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (next == null) return;
      e.preventDefault();
      show(ids[(next + tabs.length) % tabs.length], { focus: true });
    });
  });
  addEventListener('hashchange', () => show(location.hash.slice(1), { updateHash: false }));

  const fromHash = location.hash.slice(1);
  show(ids.includes(fromHash) ? fromHash : ids.includes(stored()) ? stored() : defaultTab);
  return { show, current: () => current };
}
