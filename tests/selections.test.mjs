import test from "node:test";
import assert from "node:assert/strict";
import { storageKey, readSelections, saveSelection, removeSelection, importSelections } from "../lib/selections.mjs";

const dlt = { game: "dlt", issue: "2026120", front: [35, 3, 2, 1, 4], back: [12, 1] };
const ssq = { game: "ssq", issue: null, title: "  测试方案  ", front: [1, 2, 3, 4, 5, 33], back: [16] };
function memory() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, text) => entries.set(key, text) };
}

test("保存、读取和删除两种方案，不改写输入或其他存储项", () => {
  const storage = memory();
  storage.setItem("other", "ok");
  assert.deepEqual(readSelections(storage), []);
  const [first] = saveSelection(dlt, storage);
  assert.equal(first.title, "2026120期大乐透自主选号");
  assert.deepEqual(first.front, [1, 2, 3, 4, 35]);
  assert.deepEqual(first.back, [1, 12]);
  assert.equal(dlt.front[0], 35);
  const [second, previous] = saveSelection(ssq, storage);
  assert.deepEqual(previous, first);
  assert.equal(second.title, "测试方案");
  assert.equal(second.issue, null);
  assert.notEqual(first.id, second.id);
  assert.ok(Number.isFinite(Date.parse(first.createdAt)));
  assert.deepEqual(readSelections(storage), [second, first]);
  assert.deepEqual(removeSelection(first.id, storage), [second]);
  assert.deepEqual(removeSelection(first.id, storage), [second]);
  assert.deepEqual(readSelections(storage), [second]);
  assert.equal(storage.getItem("other"), "ok");
});

test("期号、名称、两彩种前后区范围、数量和唯一性均严格校验", () => {
  const storage = memory();
  for (const input of [
    { ...dlt, game: "unknown" }, { ...dlt, issue: "2026000" }, { ...dlt, issue: "26120" },
    { ...dlt, issue: 2026120 }, { ...ssq, title: 0 }, { ...ssq, title: "a".repeat(61) },
    { ...dlt, front: [1, 2, 3, 4] }, { ...dlt, front: [1, 2, 3, 4, 36] },
    { ...dlt, back: [1] }, { ...dlt, back: [1, 13] }, { ...dlt, back: [1, 1] },
    { ...ssq, front: [1, 2, 3, 4, 5, 34] }, { ...ssq, front: [1, 2, 3, 4, 5] },
    { ...ssq, back: [17] }, { ...ssq, back: [0] }, { ...ssq, back: [1.5] }, { ...ssq, back: ["1"] },
  ]) assert.throws(() => saveSelection(input, storage));
  assert.equal(storage.getItem(storageKey), null);
  assert.equal(saveSelection({ ...dlt, issue: "2027001", back: [1, 2, 3] }, storage).length, 1);
});

test("完整 JSON 数组可跨浏览器恢复，重复导入保留本地同编号记录", () => {
  const original = memory(), target = memory();
  const [local] = saveSelection(ssq, target);
  const [other] = saveSelection(dlt, original);
  const text = JSON.stringify([{ ...local, title: "不要覆盖" }, other]);
  const merged = importSelections(text, target);
  assert.equal(merged.length, 2);
  assert.deepEqual(merged.find(row => row.id === local.id), local);
  assert.deepEqual(merged.find(row => row.id === other.id), other);
  assert.deepEqual(importSelections(text, target), merged);
  assert.deepEqual(importSelections(JSON.stringify(merged), memory()), merged);
});

test("导入先验证整份备份，任一无效都不部分写入", () => {
  const storage = memory();
  saveSelection(dlt, storage);
  const before = storage.getItem(storageKey);
  const [valid] = saveSelection(ssq, memory());
  for (const text of ["bad JSON", "{}", "[null]", JSON.stringify([valid, valid]),
    ...[{ id: "" }, { createdAt: "bad" }, { issue: "2026000" }, { back: [99] }, { title: null }]
      .map(bad => JSON.stringify([valid, { ...valid, id: "other", ...bad }]))]) {
    assert.throws(() => importSelections(text, storage));
    assert.equal(storage.getItem(storageKey), before);
  }
});

test("存储损坏、禁用或超出配额时保留原值，反馈中文错误", () => {
  const storage = memory();
  const [record] = saveSelection(ssq, storage);
  const backup = storage.getItem(storageKey);
  for (const raw of ["", "bad JSON", "{}", "[{}]"]) {
    storage.setItem(storageKey, raw);
    for (const operation of [() => readSelections(storage), () => saveSelection(dlt, storage),
      () => removeSelection(record.id, storage), () => importSelections(backup, storage)]) {
      assert.throws(operation, /本地记录格式异常/);
      assert.equal(storage.getItem(storageKey), raw);
    }
  }
  assert.throws(() => readSelections({ getItem() { throw new Error(); } }), /无法读取/);
  storage.setItem(storageKey, backup);
  storage.setItem = () => { throw new Error(); };
  assert.throws(() => saveSelection(dlt, storage), /写入失败/);
  assert.equal(storage.getItem(storageKey), backup);
});

test("直接打开单文件时兼容没有 randomUUID 的浏览器，并处理拒绝存储的情况", () => {
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const random = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
  try {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: { getRandomValues: random } });
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: memory() });
    const [record] = saveSelection(ssq);
    assert.match(record.id, /^[a-f0-9]{32}$/);
    assert.deepEqual(readSelections(), [record]);
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error(); } });
    assert.throws(() => readSelections(), /无法读取/);
  } finally {
    Object.defineProperty(globalThis, "crypto", cryptoDescriptor);
    if (storageDescriptor) Object.defineProperty(globalThis, "localStorage", storageDescriptor);
    else delete globalThis.localStorage;
  }
});

test("根据 Pages、localhost 和本地文件的目录隔离记录，同目录入口共用存储键", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "location");
  async function keyFor(pathname) {
    Object.defineProperty(globalThis, "location", { configurable: true, value: { pathname } });
    return (await import("../lib/selections.mjs?test=" + encodeURIComponent(pathname))).storageKey;
  }
  try {
    assert.equal(await keyFor("/index.html"), storageKey);
    assert.equal(await keyFor("/project/"), await keyFor("/project/index.html"));
    assert.notEqual(await keyFor("/project/"), await keyFor("/another/"));
    assert.notEqual(await keyFor("/C:/a/index.html"), await keyFor("/C:/b/index.html"));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "location", descriptor);
    else delete globalThis.location;
  }
});
