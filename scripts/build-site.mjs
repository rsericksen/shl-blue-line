#!/usr/bin/env node
// Copies the publishable site into an output folder and stamps a version query
// (?v=<git sha>) onto every script, stylesheet, module import and JSON fetch, so a
// deploy never mixes freshly fetched files with ones the browser cached earlier.
//   node scripts/build-site.mjs [outDir=_site] [version=git short sha]
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_FILES = ['index.html', 'player.html', 'teams.html', 'team.html', 'leaders.html', 'guide.html', 'whats-new.html', 'favicon.svg', 'apple-touch-icon.png', 'css', 'js', 'config', 'data'];

/** Add ?v= to local asset references in HTML, JS module imports and JSON fetch paths. */
export function stamp(text, ext, version) {
  const v = `?v=${version}`;
  if (ext === '.html') {
    return text.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")((?:js|css)\/[\w./-]+\.(?:js|css)|favicon\.svg|apple-touch-icon\.png)(")/g, `$1$2${v}$3`);
  }
  if (ext === '.js') {
    return text
      // import ... from './x.js'  /  import('./x.js')
      .replace(/(\bfrom\s+|\bimport\s*\(\s*)(['"])(\.{1,2}\/[\w./-]+\.js)\2/g, `$1$2$3${v}$2`)
      // fetch('config/x.json') / get('data/x.json') and similar literal JSON paths
      .replace(/(['"`])((?:config|data)\/[\w-]+\.json)\1/g, `$1$2${v}$1`);
  }
  return text;
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export function buildSite(root, outDir, version) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const f of SITE_FILES) cpSync(join(root, f), join(outDir, f), { recursive: true });
  let stamped = 0;
  for (const file of walk(outDir)) {
    const ext = extname(file);
    if (ext !== '.html' && ext !== '.js') continue;
    const before = readFileSync(file, 'utf8');
    const after = stamp(before, ext, version);
    if (after !== before) { writeFileSync(file, after); stamped++; }
  }
  return stamped;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const outDir = process.argv[2] ?? join(root, '_site');
  const version = process.argv[3] ?? execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
  const n = buildSite(root, outDir, version);
  console.log(`Built ${outDir} (version ${version}, ${n} files stamped)`);
}
