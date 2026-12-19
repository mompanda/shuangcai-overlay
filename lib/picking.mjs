const GAMES = ["ssq", "dlt"];

/** Resolve each cell only among this row's pending games; shared numbers keep the active game. */
export function resolvePendingGame(allowedGames, selectedGame, zone, number) {
  if (!["front", "back"].includes(zone) || !Number.isInteger(number) || number < 1) return null;
  const accepts = game => GAMES.includes(game) && allowedGames.includes(game) &&
    number <= (zone === "front" ? (game === "ssq" ? 33 : 35) : (game === "ssq" ? 16 : 12));
  return accepts(selectedGame) ? selectedGame : GAMES.find(accepts) ?? null;
}

/** A same-year successor is a preview, not an official schedule or year-end guess. */
export function pickingTargets(draws) {
  return Object.fromEntries(GAMES.map(game => {
    const baseIssue = draws.filter(draw => draw.game === game).map(draw => draw.issue).sort().at(-1);
    if (!baseIssue || !/^\d{7}$/.test(baseIssue)) return [game, null];
    const sequence = Number(baseIssue.slice(4));
    if (!sequence || sequence >= 999) return [game, null];
    return [game, { baseIssue, issue: `${baseIssue.slice(0, 4)}${String(sequence + 1).padStart(3, "0")}`, estimated: true }];
  }));
}

/** View-only rows: never pass these placeholders to omission/connection calculation. */
export function withPickingRows(rows, targets) {
  const byIssue = new Map(rows.map(row => [row.issue, { ...row, future: false, pickableGames: [] }]));
  for (const game of GAMES) {
    const target = targets[game];
    if (!target) continue;
    if (!byIssue.has(target.issue)) {
      const cells = count => Array.from({ length: count }, (_, index) => ({
        number: index + 1, count: 0, sources: [], omission: null, lowerBound: false,
        horizontal: false, vertical: false, diagonal: false,
      }));
      byIssue.set(target.issue, {
        issue: target.issue, ssq: null, dlt: null, complete: false, adjacentPrevious: false,
        front: cells(35), back: cells(16), future: true, pickableGames: [],
      });
    }
    const row = byIssue.get(target.issue);
    if (!row[game]) row.pickableGames.push(game);
  }
  return [...byIssue.values()].sort((a, b) => a.issue.localeCompare(b.issue));
}
