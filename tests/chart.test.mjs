import assert from "node:assert/strict";
import test from "node:test";
import { buildChart, chainEdges } from "../lib/chart.mjs";

function pair(issue, front = [1, 5, 10, 20, 25, 30], back = [4]) {
  return [
    { game: "ssq", issue, front, back },
    { game: "dlt", issue, front: [3, 8, 15, 24, 35], back: [4, 7] },
  ];
}

test("verified 2026119 overlap stays inside its own zone and has the expected weight", () => {
  const rows = buildChart([
    { game: "dlt", issue: "2026119", front: [3, 6, 20, 24, 32], back: [4, 7] },
    { game: "ssq", issue: "2026119", front: [12, 22, 23, 25, 27, 30], back: [4] },
    ...pair("2026118"),
  ]);
  assert.deepEqual(rows.map((r) => r.issue), ["2026118", "2026119"]);
  const row = rows[1];
  assert.equal(row.front.length, 35);
  assert.equal(row.back.length, 16);
  assert.equal(row.back[3].count, 2);
  assert.deepEqual(row.back[3].sources, ["ssq", "dlt"]);
  assert.equal(row.front[3].count, 0);
  assert.equal(row.front.reduce((sum, cell) => sum + cell.count, 0), 11);
  assert.equal(row.back.reduce((sum, cell) => sum + cell.count, 0), 3);
});

test("horizontal, vertical and both diagonal orientations mark both endpoints", () => {
  const rows = buildChart([
    ...pair("2026101", [1, 5, 10, 20, 25, 30]),
    ...pair("2026102", [1, 2, 11, 19, 25, 30]),
  ]);
  assert.equal(rows[1].adjacentPrevious, true);
  assert.equal(rows[0].front[0].vertical, true);
  assert.equal(rows[1].front[0].vertical, true);
  assert.equal(rows[1].front[0].horizontal, true);
  assert.equal(rows[1].front[1].horizontal, true);
  assert.equal(rows[0].front[9].diagonal, true);
  assert.equal(rows[1].front[10].diagonal, true);
  assert.equal(rows[0].front[19].diagonal, true);
  assert.equal(rows[1].front[18].diagonal, true);
  const edges = chainEdges(rows);
  assert.ok(edges.some((e) => e.kind === "diagonal" && e.from === 10 && e.to === 11));
  assert.ok(edges.some((e) => e.kind === "diagonal" && e.from === 20 && e.to === 19));
  assert.equal(new Set(edges.map((e) => JSON.stringify(e))).size, edges.length);
});

test("missing games, missing issues and year boundaries break vertical and diagonal chains", () => {
  const rows = buildChart([
    ...pair("2026101"), pair("2026102", [1, 2, 10, 20, 25, 30])[0],
    ...pair("2026103"), ...pair("2026105"), ...pair("2027001"),
  ]);
  assert.ok(rows.every((r) => !r.adjacentPrevious));
  assert.ok(chainEdges(rows).every((e) => e.kind === "horizontal"));
  assert.equal(rows[1].front[0].horizontal, true);
  assert.equal(rows[1].front[1].horizontal, true);
});

test("omission preserves lower bounds, treats partial absence as unknown and resets on observed hits", () => {
  const rows = buildChart([
    ...pair("2026101"), ...pair("2026102"),
    ...pair("2026103", [2, 5, 10, 20, 25, 30]),
    pair("2026104", [1, 5, 10, 20, 25, 30])[0],
    ...pair("2026105", [2, 5, 10, 20, 25, 30]),
    ...pair("2026107"), ...pair("2027001"),
  ]);
  // Number 2 has not been observed before 103: 101/102 are lower bounds.
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.front[1].omission, r.front[1].lowerBound]),
    [[1, true], [2, true], [0, false]]);
  assert.equal(rows[3].front[1].omission, null);
  assert.equal(rows[3].front[0].omission, 0); // Observed positive fact in partial row.
  assert.equal(rows[4].front[0].omission, 1);
  assert.equal(rows[4].front[0].lowerBound, false);
  assert.deepEqual(rows.slice(5).map((r) => [r.front[1].omission, r.front[1].lowerBound]),
    [[1, true], [1, true]]);
  // 6 was never observed. A partial row resets its known lower-bound run.
  assert.deepEqual(rows.slice(2, 5).map((r) => [r.front[5].omission, r.front[5].lowerBound]),
    [[3, true], [null, false], [1, true]]);
});

test("invalid numbers and duplicate game/issue keys are rejected", () => {
  assert.throws(() => buildChart([{ ...pair("2026101")[0], front: [1, 2, 3, 4, 5, 34] }]), /Invalid/);
  assert.throws(() => buildChart([{ ...pair("2026101")[1], back: [1, 13] }]), /Invalid/);
  assert.throws(() => buildChart([pair("2026101")[0], pair("2026101")[0]]), /Duplicate/);
});
