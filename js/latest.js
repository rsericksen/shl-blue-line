// Homepage: the newest patch-notes entry under the search box.
import { loadChangelog, renderEntry } from './changelog.js';

try {
  const [latest] = await loadChangelog();
  if (latest) {
    document.getElementById('latest-entry').replaceChildren(renderEntry(latest, { headingLevel: 'h3' }));
    document.getElementById('latest').hidden = false;
  }
} catch {
  /* optional: the search page works without it */
}
