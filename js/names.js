// Player-name matching that tolerates the index's quirks: it truncates long names and
// drops accents, and players can rename. Used to spot reused index IDs.

export const canonName = (n) => String(n ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]/g, '');

/** Same player name, allowing for truncation and accents. */
export function sameName(a, b) {
  const x = canonName(a), y = canonName(b);
  return x === y || (x.length > 0 && y.length > 0 && (x.startsWith(y) || y.startsWith(x)));
}

/**
 * Keep only stat lines that belong to this player. The index reuses IDs, so an ID's older
 * seasons can belong to an earlier player. A line is dropped only when it comes before the
 * player's record in that league (record.startSeason) AND carries a different name, which
 * keeps real early seasons and the seasons of players who renamed.
 */
export function ownLines(lines, playerName, record) {
  return lines.filter((r) => !(record && r.season < record.startSeason && !sameName(r.name, playerName)));
}

/**
 * League filler players (SMJHL S91+): the league fills inactive roster spots with bots named
 * "<TEAM> BOT" or "<TEAM> BOT <n>" (e.g. "DET BOT 3"). They have no portal page and are left
 * out of history files, leaders, ranks and percentiles. Uppercase match only, so real names
 * containing "bot" (Botelho, Sobotka, "Robot") are kept.
 */
export function isBotName(name) {
  return /^[A-Z]{2,4} BOT(?: \d+)?$/.test(String(name ?? '').trim());
}
