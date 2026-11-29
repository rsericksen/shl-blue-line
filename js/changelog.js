// Patch notes from data/changelog.json: the full list (whats-new.html) and the
// latest-update strip on the homepage.

export async function loadChangelog() {
  const res = await fetch('data/changelog.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).entries;
}

export function formatDate(iso) {
  // Dates are plain calendar days; format in UTC so they never shift a day.
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
  });
}

/** One release as an <article>. */
export function renderEntry(entry, { headingLevel = 'h2' } = {}) {
  const article = document.createElement('article');
  article.className = 'release';
  article.id = `v${entry.version}`;
  const head = document.createElement(headingLevel);
  head.textContent = entry.title;
  const meta = document.createElement('p');
  meta.className = 'release-meta';
  meta.textContent = `Version ${entry.version} · ${formatDate(entry.date)}`;
  const list = document.createElement('ul');
  for (const item of entry.items) {
    const li = document.createElement('li');
    li.textContent = item;
    list.appendChild(li);
  }
  article.append(meta, head, list);
  return article;
}
