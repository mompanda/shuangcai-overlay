import { validateArchive } from "./archive.mjs";
import { verifyAgainstStored } from "./sina.mjs";

export function offline() {
  return Boolean(document.getElementById("snapshot"));
}

export function checkOverdue(lastCheckedAt, now = Date.now()) {
  return Boolean(lastCheckedAt) && now - Date.parse(lastCheckedAt) > 24 * 60 * 60 * 1000;
}

async function readSnapshot(refresh) {
  const snapshot = document.getElementById("snapshot");
  if (snapshot) {
    try { return JSON.parse(snapshot.textContent); }
    catch { throw new Error("离线快照损坏，请重新下载离线版。"); }
  }
  const path = refresh ? "./draws.json?refresh=" + Date.now() : "./draws.json";
  let response;
  try {
    response = await fetch(path, {
      cache: refresh ? "no-store" : "no-cache", credentials: "omit",
      redirect: "error", signal: AbortSignal.timeout(12000)
    });
  } catch { throw new Error("未能连接本站，请检查网络后重试。"); }
  if (!response.ok) throw new Error("暂时无法读取本站快照，请稍后重试。");
  try { return await response.json(); }
  catch { throw new Error("本站快照格式异常，请稍后重试。"); }
}

// Keep the visible archive intact until the entire replacement passes validation.
export async function loadDraws(refresh = false, previous = null) {
  const next = validateArchive(await readSnapshot(refresh));
  if (!previous) return next;
  verifyAgainstStored(next.draws, previous.draws);
  const keys = new Set(next.draws.map(row => row.game + row.issue));
  if (previous.draws.some(row => !keys.has(row.game + row.issue))) {
    throw new Error("本站快照缺少已收录的开奖记录。");
  }
  if (previous.status.lastCheckedAt && (!next.status.lastCheckedAt ||
      Date.parse(next.status.lastCheckedAt) < Date.parse(previous.status.lastCheckedAt))) {
    throw new Error("本站返回了较早的核对结果，请稍后重试。");
  }
  // An unchanged archive can still have a new check time. Reuse the chart rows.
  return next.draws.length === previous.draws.length ? { ...next, draws: previous.draws } : next;
}
