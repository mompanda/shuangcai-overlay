import { open, readFile, rename, unlink } from "node:fs/promises";
import { mergeArchive, validateArchive } from "../lib/archive.mjs";
import { downloadSina } from "../lib/sina.mjs";

const archive = new URL("../public/draws.json", import.meta.url);
const temporary = new URL("./draws.json.tmp", archive);

async function replaceArchive(original, data) {
  // A single writer owns the adjacent temporary file. Never truncate the live one.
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

async function main(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    throw new Error("用法 node scripts/update-data.mjs [--check]");
  }
  const original = await readFile(archive, "utf8");
  const previous = validateArchive(JSON.parse(original));
  if (args[0] === "--check") {
    console.log("快照校验通过，" + summary(previous));
    return;
  }
  const [ssq, dlt] = await Promise.all([downloadSina("ssq"), downloadSina("dlt")]);
  const next = mergeArchive(previous, { ssq, dlt });
  if (next === previous) {
    console.log("两彩种校验通过，暂无新增，" + summary(previous));
    return;
  }
  await replaceArchive(original, next);
  console.log(`新增 ${next.draws.length - previous.draws.length} 条，${summary(next)}`);
}

main(process.argv.slice(2)).catch(error => {
  console.error(`开奖快照校验或更新失败，${error.message}`);
  process.exitCode = 1;
});
