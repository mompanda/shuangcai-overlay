import { validateArchive } from "./archive.mjs";
import { verifyAgainstStored } from "./sina.mjs";

export const live = false;
export function offline() {
  return Boolean(document.getElementById("snapshot"));
}
let lastVerified;

export function checkMirror(snapshot, remote) {
  if (remote?.source !== "sina" || remote.status?.mode !== "live" || remote.status.error) {
    throw new Error("在线来源未通过最近一次校验。");
  }
  const { sources, lastSuccessAt: snapshotAt } = remote.status;
  const result = validateArchive({
    source: "sina", status: { mode: "snapshot", snapshotAt, sources, mirror: true },
    draws: remote.draws
  });
  verifyAgainstStored(result.draws, snapshot.draws);
  const keys = new Set(result.draws.map(row => row.game + row.issue));
  if (snapshot.draws.some(row => !keys.has(row.game + row.issue))) throw new Error("在线归档缺失旧记录。");
  return result;
}

export async function loadDraws(refresh = false) {
  const snapshot = document.getElementById("snapshot");
  if (snapshot) return validateArchive(JSON.parse(snapshot.textContent));
  const firstLoad = !lastVerified;
  try {
    const response = await fetch("./draws.json", { cache: "no-cache", signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("无法读取开奖快照，请稍后重试。");
    const local = validateArchive(await response.json());
    if (!lastVerified || local.draws.length > lastVerified.draws.length) {
      if (lastVerified) verifyAgainstStored(local.draws, lastVerified.draws);
      lastVerified = local;
    }
  } catch (error) {
    if (!lastVerified) throw error;
  }
  if (firstLoad && !refresh) return lastVerified;
  if (location.origin !== "https://mompanda.github.io" && !refresh) return lastVerified;
  try {
    const response = await fetch("https://shuangcai-overlay-xw.mompanda.chatgpt.site/api/draws", {
      credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(6500)
    });
    if (!response.ok) throw new Error("在线来源不可用。");
    lastVerified = checkMirror(lastVerified, await response.json());
    return lastVerified;
  } catch {
    return { ...lastVerified, status: { ...lastVerified.status, mirror: false, offlineFallback: true } };
  }
}
