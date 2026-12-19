import { isCalendarDate, validateDraws, verifyAgainstStored } from "./sina.mjs";

const GAMES = ["ssq", "dlt"];
const WINDOW = 500;

/** Validate both a fresh 500+500 snapshot and an accumulated public archive. */
export function validateArchive(data) {
  if (data?.source !== "sina" || data.status?.mode !== "snapshot" || !Array.isArray(data.draws)) {
    throw new Error("快照格式或来源无效");
  }
  const { snapshotAt, sources } = data.status;
  if (typeof snapshotAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(snapshotAt)
      || !isCalendarDate(snapshotAt.slice(0, 10)) || !Number.isFinite(Date.parse(snapshotAt))) {
    throw new Error("快照时间无效");
  }
  if (data.draws.some(draw => !GAMES.includes(draw?.game))) throw new Error("快照包含无效彩种");
  for (const game of GAMES) {
    const rows = data.draws.filter(draw => draw.game === game);
    if (rows.length < WINDOW) throw new Error(`${game} 快照不足 ${WINDOW} 期`);
    const sorted = validateDraws(rows, game, rows.length);
    const source = sources?.[game];
    if (source?.latestIssue !== sorted.at(-1).issue) throw new Error(`${game} 最新期号与快照不一致`);
    if (source.sourceUpdated !== null && !isCalendarDate(source.sourceUpdated)) {
      throw new Error(`${game} 来源日期无效`);
    }
    if (source.sha256 !== undefined && (typeof source.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(source.sha256))) {
      throw new Error(`${game} 来源摘要无效`);
    }
  }
  return data;
}

/** An unchanged source window keeps the original snapshot and its creation time. */
export function mergeArchive(previous, feeds, snapshotAt = new Date().toISOString()) {
  if (previous !== null) validateArchive(previous);
  const sources = {};
  const incoming = [];
  for (const game of GAMES) {
    const feed = feeds?.[game];
    const rows = validateDraws(feed?.draws, game, WINDOW);
    if (rows.at(-1).issue !== feed.latestIssue) throw new Error(`${game} 来源最新期号不一致`);
    incoming.push(...rows);
    const { latestIssue, sourceUpdated, sha256 } = feed;
    sources[game] = { latestIssue, sourceUpdated };
    if (sha256 !== undefined) sources[game].sha256 = sha256;
  }

  const stored = previous?.draws ?? [];
  verifyAgainstStored(incoming, stored);
  const byIssue = new Map();
  for (const row of [...stored, ...incoming]) byIssue.set(`${row.game}:${row.issue}`, row);
  const draws = [...byIssue.values()].sort((a, b) => a.issue.localeCompare(b.issue) || a.game.localeCompare(b.game));
  const next = validateArchive({ draws, source: "sina", status: { mode: "snapshot", snapshotAt, sources } });
  return draws.length === stored.length ? previous : next;
}
