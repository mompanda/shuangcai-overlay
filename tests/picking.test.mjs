import assert from "node:assert/strict";
import test from "node:test";
import { buildChart, chainEdges } from "../lib/chart.mjs";
import { pickingTargets, resolvePendingGame, withPickingRows } from "../lib/picking.mjs";

const draw = (game, issue) => ({ game, issue,
  front: game === "ssq" ? [1, 3, 5, 7, 9, 11] : [2, 4, 6, 8, 10],
  back: game === "ssq" ? [4] : [2, 4] });
const pair = issue => [draw("ssq", issue), draw("dlt", issue)];

test("both completed games share a selectable next row without changing real history", () => {
  const draws = [...pair("2026119"), ...pair("2026120")];
  const rows = buildChart(draws), before = JSON.stringify(rows), edges = chainEdges(rows);
  const targets = pickingTargets(draws), view = withPickingRows(rows, targets);
  assert.deepEqual(targets.dlt, { baseIssue: "2026120", issue: "2026121", estimated: true });
  assert.deepEqual(view.at(-1).pickableGames, ["ssq", "dlt"]);
  assert.equal(view.at(-1).future, true);
  assert.equal(view.at(-1).front.length, 35);
  assert.equal(view.at(-1).back.length, 16);
  assert.ok(view.at(-1).front.every(cell => !cell.count && cell.omission === null));
  assert.equal(JSON.stringify(rows), before);
  assert.deepEqual(chainEdges(rows), edges);
  assert.equal(draws.length, 4);
});

test("one game arriving first retains the other game target and advances only itself", () => {
  const draws = [...pair("2026120"), draw("ssq", "2026121")];
  const targets = pickingTargets(draws), view = withPickingRows(buildChart(draws), targets);
  assert.equal(targets.dlt.issue, "2026121");
  assert.equal(targets.ssq.issue, "2026122");
  assert.deepEqual(view.find(row => row.issue === "2026121").pickableGames, ["dlt"]);
  assert.equal(view.find(row => row.issue === "2026121").future, false);
  assert.deepEqual(view.at(-1).pickableGames, ["ssq"]);
});

test("lagging game uses its own next issue, independent of a historical display filter", () => {
  const draws = [draw("dlt", "2026117"), ...[118, 119, 120].map(n => draw("ssq", `2026${n}`))];
  const targets = pickingTargets(draws), view = withPickingRows(buildChart(draws), targets);
  assert.equal(targets.dlt.issue, "2026118");
  assert.equal(targets.ssq.issue, "2026121");
  assert.deepEqual(view.find(row => row.issue === "2026118").pickableGames, ["dlt"]);
  assert.equal(view.filter(row => row.issue < "2026118").some(row => row.pickableGames.length), false);
  assert.equal(targets.dlt.issue, "2026118");
});

test("empty or missing game data cannot invent its next target", () => {
  assert.deepEqual(pickingTargets([]), { ssq: null, dlt: null });
  assert.deepEqual(withPickingRows([], pickingTargets([])), []);
  assert.equal(pickingTargets([draw("dlt", "2026120")]).ssq, null);
});

test("year boundaries use observed per-game year, never a hard-coded annual count", () => {
  const targets = pickingTargets([draw("ssq", "2026151"), draw("dlt", "2026153")]);
  assert.equal(targets.ssq.issue, "2026152");
  assert.equal(targets.dlt.issue, "2026154");
  const rolled = pickingTargets([draw("ssq", "2026151"), draw("ssq", "2027001"), draw("dlt", "2026153")]);
  assert.equal(rolled.ssq.issue, "2027002");
  assert.equal(rolled.dlt.issue, "2026154");
  assert.equal(pickingTargets([draw("ssq", "2026999")]).ssq, null);
});

test("shared pending row resolves exclusive cells without changing common cells' game", () => {
  const draws = pair("2026122");
  const allowed = withPickingRows(buildChart(draws), pickingTargets(draws)).at(-1).pickableGames;
  for (const number of [13, 14, 15, 16]) assert.equal(resolvePendingGame(allowed, "dlt", "back", number), "ssq");
  for (const number of [34, 35]) assert.equal(resolvePendingGame(allowed, "ssq", "front", number), "dlt");
  for (const game of ["ssq", "dlt"]) {
    assert.equal(resolvePendingGame(allowed, game, "front", 33), game);
    assert.equal(resolvePendingGame(allowed, game, "back", 12), game);
  }
  assert.deepEqual(allowed, ["ssq", "dlt"]);
});

test("exclusive cells cannot select an already drawn or absent game on that row", () => {
  const draws = [...pair("2026121"), draw("ssq", "2026122")];
  const view = withPickingRows(buildChart(draws), pickingTargets(draws));
  const awaitingDlt = view.find(row => row.issue === "2026122").pickableGames;
  const awaitingSsq = view.find(row => row.issue === "2026123").pickableGames;
  assert.equal(resolvePendingGame(awaitingDlt, "ssq", "back", 13), null);
  assert.equal(resolvePendingGame(awaitingDlt, "ssq", "front", 35), "dlt");
  assert.equal(resolvePendingGame(awaitingSsq, "dlt", "front", 34), null);
  assert.equal(resolvePendingGame(awaitingSsq, "dlt", "back", 16), "ssq");
  assert.equal(resolvePendingGame(view[0].pickableGames, "dlt", "front", 1), null);
});

test("invalid picking cells are rejected instead of crossing game bounds", () => {
  for (const number of [0, -1, 1.5, NaN, Infinity, "13", 36]) {
    assert.equal(resolvePendingGame(["ssq", "dlt"], "dlt", "front", number), null);
  }
  assert.equal(resolvePendingGame(["ssq", "dlt"], "dlt", "back", 17), null);
  assert.equal(resolvePendingGame(["ssq", "dlt"], "dlt", "red", 1), null);
  assert.equal(resolvePendingGame([], "ssq", "back", 1), null);
});
