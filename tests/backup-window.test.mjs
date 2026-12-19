import test from "node:test";
import assert from "node:assert/strict";
import { shouldRunBackup } from "../scripts/backup-window.mjs";

const baseline = { snapshotAt: "2026-12-19T03:00:11.194Z" };
const at = hhmm => Date.parse("2026-12-19T" + hhmm + ":00+08:00");

test("备用任务在正常触发时间及窗口以外不下载、不发布", () => {
  for (const t of ["17:43", "18:43", "19:43", "20:43", "21:36", "22:37", "23:45", "01:56"]) {
    assert.equal(shouldRunBackup(baseline, at(t)), false, t);
  }
});

test("复现首次约 4 小时 9 分延迟时，17:43 的备用任务在 21:52 补查", () => {
  const delay = 249 * 60000;
  assert.equal(shouldRunBackup(baseline, at("17:43") + delay), true);
  assert.equal(shouldRunBackup(baseline, at("18:43") + delay), false);
  for (const t of ["21:37", "21:52", "22:36"]) {
    assert.equal(shouldRunBackup(baseline, at(t)), true, t);
  }
});

test("正常任务已归档新开奖时跳过备用任务，跨年仍按北京时间判定", () => {
  assert.equal(shouldRunBackup({ snapshotAt: "2026-12-19T13:48:21Z" }, at("21:52")), false);
  assert.equal(shouldRunBackup(baseline, Date.parse("2027-01-01T21:52:00+08:00")), true);
});
