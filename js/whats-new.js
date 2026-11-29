import { loadChangelog, renderEntry } from './changelog.js';

window.__blueLineStarted = true;
const status = document.getElementById('status');

try {
  const entries = await loadChangelog();
  document.getElementById('entries').replaceChildren(...entries.map((e) => renderEntry(e)));
  status.hidden = true;
  // Honor a #vX.Y link once the entries exist.
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
} catch (err) {
  status.textContent = `Could not load patch notes (${err.message}).`;
  status.className = 'error';
}
