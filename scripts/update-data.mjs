import { open, readFile, rename, unlink } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkArchive, validateArchive } from "../lib/archive.mjs";
import { downloadSina } from "../lib/sina.mjs";

const defaultArchive = fileURLToPath(new URL("../public/draws.json", import.meta.url));
const retryDelays = [2_000, 8_000];

async function downloadWithRetry(game, download, sleep) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await download(game);
    } catch (error) {
      const transient = ["TimeoutError", "AbortError"].includes(error.name)
        || /^(fetch failed|terminated)$|HTTP (408|429|5\d\d)$/.test(error.message)
        || /^(EAI_AGAIN|ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|UND_ERR_)/.test(error.cause?.code ?? error.code);
      if (!transient || attempt >= retryDelays.length) {
        throw new Error(`${game} 获取失败，${error.message}`, { cause: error });
      }
      const wait = retryDelays[attempt];
      console.warn(`${game} 下载暂时失败，${wait / 1000} 秒后重试（${attempt + 1}/${retryDelays.length}）`);
      await sleep(wait);
    }
  }
}

async function replaceArchive(archive, original, data) {
  // A single writer owns the adjacent temporary file. Never truncate the live one.
  const temporary = archive + ".tmp";
  const file = await open(temporary, "wx");
  try {
    try {
      await file.writeFile(JSON.stringify(data) + "\n", "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    if (await readFile(archive, "utf8") !== original) throw new Error("下载期间快照已变更，请重新运行");
    await rename(temporary, archive);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

function summary(data) {
  const { ssq, dlt } = data.status.sources;
  return `双色球 ${ssq.latestIssue} 期，大乐透 ${dlt.latestIssue} 期，共 ${data.draws.length} 条`;
}

export async function runUpdate(args, { archive = defaultArchive, download = downloadSina, sleep = delay } = {}) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    throw new Error("用法 node scripts/update-data.mjs [--check]");
  }
  const original = await readFile(archive, "utf8");
  const previous = validateArchive(JSON.parse(original));
  if (args[0] === "--check") {
    return "快照校验通过，" + summary(previous);
  }
  const [ssq, dlt] = await Promise.all(["ssq", "dlt"].map(game => downloadWithRetry(game, download, sleep)));
  const next = checkArchive(previous, { ssq, dlt });
  await replaceArchive(archive, original, next);
  return `核对成功 ${next.status.lastCheckedAt}，新增 ${next.draws.length - previous.draws.length} 条，${summary(next)}`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runUpdate(process.argv.slice(2)).then(console.log).catch(error => {
    console.error(`开奖快照校验或更新失败，${error.message}`);
    process.exitCode = 1;
  });
}
