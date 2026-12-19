import { appendFile, copyFile, readFile } from "node:fs/promises";
import { validateArchive } from "../lib/archive.mjs";
import { runUpdate } from "./update-data.mjs";
import { shouldRunBackup } from "./backup-window.mjs";

async function readArchive() {
  return validateArchive(JSON.parse(await readFile("public/draws.json", "utf8")));
}

const before = await readArchive();
if (process.env.DRAW_BACKUP === "true" && !shouldRunBackup(before.status)) {
  const reason = "备用定时任务未落在开奖后补查时段，或该时段内已归档。跳过抓取与发布。";
  console.log(reason);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, reason + "\n");
} else {
  await sync(before);
}

async function sync(before) {
  try {
    console.log(await runUpdate([]));
    const after = await readArchive();
    const added = after.draws.length - before.draws.length;
    const { lastCheckedAt, sources } = after.status;
    if (added < 0 || !lastCheckedAt) throw new Error("核对结果不完整");
    await copyFile("public/draws.json", "docs/draws.json");
    if (process.env.GITHUB_OUTPUT) {
      await appendFile(process.env.GITHUB_OUTPUT, "added=" + added + "\nready=true\n");
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      const time = new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "medium", hour12: false
      }).format(new Date(lastCheckedAt));
      await appendFile(process.env.GITHUB_STEP_SUMMARY, [
        "## 两个彩种均通过校验",
        "",
        "| 彩种 | 最新期号 | 本次校验 |",
        "| --- | --- | --- |",
        "| 双色球 | " + sources.ssq.latestIssue + " | 500 期 |",
        "| 大乐透 | " + sources.dlt.latestIssue + " | 500 期 |",
        "",
        "北京时间 " + time + "，本次新增 " + added + " 条，累计 " + after.draws.length + " 条。",
        ""
      ].join("\n"));
    }
  } catch (error) {
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendFile(process.env.GITHUB_STEP_SUMMARY, "## 开奖核对失败\n\n已停止发布，网站保留上次数据。请检查本次运行日志。\n");
    }
    throw error;
  }
}
