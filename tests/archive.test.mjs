import assert from "node:assert/strict";
import test from "node:test";
import { mergeArchive, validateArchive } from "../lib/archive.mjs";
import { parseSina, validateDraws } from "../lib/sina.mjs";

// Synthetic fixtures only. The 150 rows per year are a test convention.
const generatedAt = "2026-12-20T08:30:00.000Z";
function draw(game, offset) {
  const issue = `${2023 + Math.floor(offset / 150)}${String(offset % 150 + 1).padStart(3, "0")}`;
  return game === "ssq"
    ? { game, issue, front: [1, 3, 5, 7, 9, 33], back: [15] }
    : { game, issue, front: [2, 4, 7, 13, 35], back: [2, 12] };
}

function feed(game, shift = 0) {
  const draws = Array.from({ length: 500 }, (_, i) => draw(game, 90 + i + shift));
  return { draws, latestIssue: draws.at(-1).issue, sourceUpdated: "2026-12-19" };
}

function feeds(ssq = 0, dlt = 0) {
  return { ssq: feed("ssq", ssq), dlt: feed("dlt", dlt) };
}

function snapshot() {
  return mergeArchive(null, feeds(), generatedAt);
}

function table(game) {
  function grid(numbers, size) {
    return Array.from({ length: size }, (_, i) => numbers.includes(i + 1)
      ? `<td class="chartball">${i + 1}</td>` : '<td class="miss">0</td>').join("");
  }
  const rows = feed(game).draws.reverse().map(({ issue, front, back }) => {
    const sum = front.reduce((a, b) => a + b, 0);
    const span = front.at(-1) - front[0];
    return `<tr><td>${issue}</td>${grid(front, game === "ssq" ? 33 : 35)}${grid(back, game === "ssq" ? 16 : 12)}`
      + `<td>${sum}</td><td>${span}</td><td>-</td><td>-</td></tr>`;
  });
  return `走势图更新时间：2026-12-19<table><tbody id="cpdata">${rows.join("")}</tbody></table>`;
}

test("自包含模拟网页可解析两个彩种各 500 期，按完整期号排序", () => {
  for (const game of ["ssq", "dlt"]) assert.deepEqual(parseSina(table(game), game), feed(game));
});

test("开奖表缺失、列号错位、和值跨度异常和错误日期均不接受", () => {
  const html = table("ssq");
  assert.throws(() => parseSina("<html></html>", "ssq"), /cpdata/);
  assert.throws(() => parseSina(html.replace('class="chartball">1<', 'class="chartball">2<'), "ssq"), /所在列/);
  assert.throws(() => parseSina(html.replace("<td>58</td>", "<td>59</td>"), "ssq"), /和值或跨度/);
  assert.throws(() => parseSina(html.replace("<td>32</td>", "<td>31</td>"), "ssq"), /和值或跨度/);
  assert.throws(() => parseSina(html.replace("2026-12-19", "2026-02-29"), "ssq"), /日期/);
});

test("双源均通过后累计归档，保留移出来源窗口的旧期，无新增时不重写", () => {
  const original = snapshot();
  assert.equal(validateArchive(original), original);
  assert.equal(original.draws.length, 1000);
  assert.equal(mergeArchive(original, feeds(), generatedAt), original);
  const next = mergeArchive(original, feeds(2, 1), "2026-12-22T09:00:00+08:00");
  assert.equal(next.draws.length, 1003);
  assert.equal(next.status.sources.ssq.latestIssue, feed("ssq", 2).latestIssue);
  assert.equal(next.status.sources.dlt.latestIssue, feed("dlt", 1).latestIssue);
  assert.ok(next.draws.some(row => row.game === "dlt" && row.issue === feed("dlt").draws[0].issue));
  assert.deepEqual(original, snapshot());
});

test("单一彩种出现倒退、冲突、期数或状态异常时保留原始归档", () => {
  const original = snapshot();
  const incoming = feeds(1, 1);
  assert.throws(() => mergeArchive(original, feeds(1, -1)), /倒退/);
  incoming.dlt.draws[0].back = [3, 12];
  assert.throws(() => mergeArchive(original, incoming), /冲突/);
  incoming.dlt.draws.shift();
  assert.throws(() => mergeArchive(original, incoming), /应有 500/);
  incoming.dlt = feed("dlt");
  incoming.ssq.latestIssue = "2026001";
  assert.throws(() => mergeArchive(original, incoming), /来源最新期号/);
  assert.deepEqual(original, snapshot());
});

test("拒绝非法快照元数据、未知彩种、数字期号和不合法号码", () => {
  const original = snapshot();
  for (const damage of [
    data => { data.source = "other"; },
    data => { data.status.mode = "live"; },
    data => { data.status.snapshotAt = "2026-02-30T00:00:00.000Z"; },
    data => { data.status.sources.dlt.sourceUpdated = "2026-13-01"; },
    data => { data.status.sources.ssq.latestIssue = "2025001"; },
    data => { data.status.sources.dlt.sha256 = "invalid"; },
    data => { data.draws.pop(); },
    data => { data.draws[0].game = "unknown"; },
    data => { data.draws[0].issue = Number(data.draws[0].issue); },
    data => { data.draws[0].issue = "2023000"; },
    data => { data.draws[0].front[0] = data.draws[0].front[1]; },
    data => { data.draws[0].back[0] = 17; },
    data => { data.draws[0].front.splice(0, 1); },
  ]) {
    const data = structuredClone(original);
    damage(data);
    assert.throws(() => validateArchive(data), damage.toString());
  }
  original.status.sources.ssq.sourceUpdated = null;
  assert.equal(validateArchive(original), original);
});

test("跨年必须接续下一年的 001，拒绝重号、缺期和整年缺失", () => {
  function check(a, b) {
    return validateDraws([a, b].map(issue => ({ ...draw("ssq", 0), issue })), "ssq", 2);
  }
  assert.equal(check("2024151", "2025001").length, 2);
  assert.throws(() => check("2024151", "2024151"), /重复/);
  assert.throws(() => check("2024149", "2024151"), /不连续/);
  assert.throws(() => check("2024151", "2025002"), /不连续/);
  assert.throws(() => check("2024151", "2026001"), /不连续/);
  assert.throws(() => mergeArchive(snapshot(), feeds(501, 0)), /不连续/);
});
