import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkOverdue, loadDraws, offline } from "../lib/client-data.mjs";

const source = JSON.parse(await readFile(new URL("../public/draws.json", import.meta.url), "utf8"));
const checkTime = Date.parse(source.status.lastCheckedAt ?? source.status.snapshotAt);
const checked = ms => new Date(checkTime + ms).toISOString();

function browser(t, request, embedded = null) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "document");
  globalThis.document = { getElementById: id => id === "snapshot" ? embedded : null };
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "document", old);
    else delete globalThis.document;
  });
  return t.mock.method(globalThis, "fetch", request);
}

test("每次仅读取同目录快照，手动刷新跳过缓存", async t => {
  const read = browser(t, async () => Response.json(source));
  assert.equal(offline(), false);
  const initial = await loadDraws();
  assert.deepEqual(initial, source);
  assert.equal(read.mock.callCount(), 1);
  const [url, config] = read.mock.calls[0].arguments;
  assert.equal(url, "./draws.json");
  assert.equal(config.cache, "no-cache");
  assert.equal(config.credentials, "omit");
  assert.equal(config.redirect, "error");
  await loadDraws(true, initial);
  assert.equal(read.mock.callCount(), 2);
  const [manualUrl, manualConfig] = read.mock.calls[1].arguments;
  assert.match(manualUrl, /^\.\/draws\.json\?refresh=\d+$/);
  assert.equal(manualConfig.cache, "no-store");
});

test("离线版只解析内置快照，损坏时也不联网", async t => {
  const embedded = { textContent: JSON.stringify(source) };
  const read = browser(t, async () => assert.fail(), embedded);
  assert.equal(offline(), true);
  assert.deepEqual(await loadDraws(), source);
  embedded.textContent = "{";
  await assert.rejects(loadDraws(true), /离线快照损坏/);
  assert.equal(read.mock.callCount(), 0);
});

test("网络、HTTP 和格式异常均报告失败，不替换页面已有快照", async t => {
  const read = browser(t, async () => Response.json(source));
  const old = await loadDraws();
  read.mock.mockImplementationOnce(async () => { throw new Error("network"); });
  await assert.rejects(loadDraws(true, old), /检查网络/);
  read.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  await assert.rejects(loadDraws(false, old), /无法读取/);
  read.mock.mockImplementationOnce(async () => new Response("<html>"));
  await assert.rejects(loadDraws(true, old), /格式异常/);
  assert.deepEqual(old, source);
});

test("归档缺失旧期、同期开奖冲突或最新期号倒退均拒绝更新", async t => {
  const read = browser(t, async () => Response.json(source));
  const old = await loadDraws();
  const conflict = structuredClone(old);
  const changed = conflict.draws.find(row => row.game === "ssq");
  changed.back = [changed.back[0] === 1 ? 2 : 1];
  read.mock.mockImplementationOnce(async () => Response.json(conflict));
  await assert.rejects(loadDraws(true, old), /冲突/);
  const missing = structuredClone(old);
  missing.draws.shift();
  read.mock.mockImplementationOnce(async () => Response.json(missing));
  await assert.rejects(loadDraws(false, old), /缺少|不足/);
  const older = structuredClone(old);
  const latest = older.draws.pop();
  older.status.sources[latest.game].latestIssue = older.draws.findLast(row => row.game === latest.game).issue;
  read.mock.mockImplementationOnce(async () => Response.json(older));
  await assert.rejects(loadDraws(true, old), /倒退|不足/);
  assert.deepEqual(old, source);
});

test("无新期时仅显示新的核对时间，拒绝核对时间回退", async t => {
  const update = structuredClone(source);
  update.status.lastCheckedAt = checked(60000);
  const read = browser(t, async () => Response.json(update));
  const result = await loadDraws(false, source);
  assert.equal(result.draws, source.draws);
  assert.equal(result.status.lastCheckedAt, checked(60000));
  assert.equal(result.status.snapshotAt, source.status.snapshotAt);
  read.mock.mockImplementationOnce(async () => Response.json(source));
  await assert.rejects(loadDraws(true, result), /较早的核对结果/);
});

test("超过一天的提醒只依据最近成功核对时间", () => {
  const day = 24 * 60 * 60 * 1000;
  assert.equal(checkOverdue(undefined, checkTime + day + 1), false);
  assert.equal(checkOverdue(checked(0), checkTime + day), false);
  assert.equal(checkOverdue(checked(0), checkTime + day + 1), true);
});
