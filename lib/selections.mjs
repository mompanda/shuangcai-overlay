// GitHub Pages 的多个仓库可以共用一个域名，按页面所在目录分开保存。
const path = globalThis.location?.pathname || "/";
export const storageKey = "shuangcai.selections.v1:" + path.slice(0, path.lastIndexOf("/") + 1);

const rules = {
  ssq: { name: "双色球", front: [6, 33], back: [1, 16] },
  dlt: { name: "大乐透", front: [5, 35], back: [2, 12] },
};

function numbers(values, [min, max]) {
  if (!Array.isArray(values) || values.length < min || values.length > max ||
      new Set(values).size !== values.length ||
      [...values].some(n => !Number.isInteger(n) || n < 1 || n > max)) {
    throw new Error("号码数量、范围或重复情况不符合所选彩种。");
  }
  return [...values].sort((a, b) => a - b);
}

function selection(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("方案格式无效。");
  const { game, issue = null } = input;
  if (game !== "ssq" && game !== "dlt") throw new Error("请选择双色球或大乐透。");
  if (issue !== null && (typeof issue !== "string" || !/^\d{4}(?!000)\d{3}$/.test(issue))) {
    throw new Error("期号应为 7 位数字，末三位不能为 000。");
  }
  const rule = rules[game];
  if (input.title !== undefined && typeof input.title !== "string") throw new Error("方案名称须为文字。");
  const title = input.title?.trim() || (issue ? issue + "期" : "") + rule.name + "自主选号";
  if (title.length > 60) throw new Error("方案名称不能超过 60 个字符。");
  return { title, game, issue, front: numbers(input.front, rule.front), back: numbers(input.back, rule.back) };
}

function parseRecords(text) {
  if (typeof text !== "string") throw new Error("请选择 JSON 备份文件。");
  let rows;
  try { rows = JSON.parse(text); }
  catch { throw new Error("无法解析 JSON，请检查备份文件。"); }
  if (!Array.isArray(rows)) throw new Error("备份文件必须包含方案数组。");
  const ids = new Set();
  return rows.map(row => {
    const fields = selection(row);
    const { id, createdAt, title } = row;
    if (typeof id !== "string" || !/^[\w-]{1,128}$/.test(id) || ids.has(id)) {
      throw new Error("方案编号无效或重复。");
    }
    if (typeof title !== "string" || !title.trim()) throw new Error("备份缺少方案名称。");
    if (typeof createdAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(createdAt) ||
        !Number.isFinite(Date.parse(createdAt))) throw new Error("方案保存时间无效。");
    ids.add(id);
    return { id, createdAt, ...fields };
  });
}

export function readSelections(storage) {
  let text;
  try { text = (storage ?? globalThis.localStorage).getItem(storageKey); }
  catch { throw new Error("无法读取本地记录，请允许浏览器存储或通过本地服务器打开。"); }
  if (text === null) return [];
  try { return parseRecords(text); }
  catch { throw new Error("本地记录格式异常，已停止写入并保留原数据。"); }
}

function writeSelections(rows, storage) {
  try { (storage ?? globalThis.localStorage).setItem(storageKey, JSON.stringify(rows)); }
  catch { throw new Error("写入失败，请检查浏览器存储权限和剩余空间。原记录已保留。"); }
  return rows;
}

function newId() {
  // 在部分 file: 页面中 randomUUID 不可用。
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (!globalThis.crypto?.getRandomValues) throw new Error("浏览器无法生成方案编号，请使用新版浏览器。");
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

export function saveSelection(input, storage) {
  const rows = readSelections(storage);
  const fields = selection(input);
  const record = { id: newId(), createdAt: new Date().toISOString(), ...fields };
  return writeSelections([record, ...rows], storage);
}

export function removeSelection(id, storage) {
  const rows = readSelections(storage);
  const next = rows.filter(row => row.id !== id);
  return next.length === rows.length ? rows : writeSelections(next, storage);
}

export function importSelections(jsonString, storage) {
  const rows = readSelections(storage);
  const ids = new Set(rows.map(row => row.id));
  const incoming = parseRecords(jsonString).filter(row => !ids.has(row.id));
  if (!incoming.length) return rows;
  const merged = rows.concat(incoming).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return writeSelections(merged, storage);
}
