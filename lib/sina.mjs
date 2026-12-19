export const SINA_URLS = Object.freeze(Object.fromEntries(["ssq", "dlt"].map((game) => [
  game, `https://view.lottery.sina.com.cn/lotto/pc_zst/index?lottoType=${game}&actionType=chzs&type=500&dpc=1`,
])));

const RULES = {
  ssq: { frontMax: 33, backMax: 16, frontCount: 6, backCount: 1 },
  dlt: { frontMax: 35, backMax: 12, frontCount: 5, backCount: 2 },
};

function reject(message) { throw new Error(message); }

export function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateDraws(draws, game, expectedCount = 500) {
  const rule = RULES[game];
  if (!Object.hasOwn(RULES, game) || !Array.isArray(draws)) reject("无效彩种或开奖列表");
  if (draws.length !== expectedCount) reject(`${game} 应有 ${expectedCount} 期，实际 ${draws.length} 期`);
  const issues = new Set();
  for (const draw of draws) {
    if (draw?.game !== game || typeof draw.issue !== "string" || !/^20\d{2}(?!000)\d{3}$/.test(draw.issue)) {
      reject(`${game} 期号格式无效`);
    }
    if (issues.has(draw.issue)) reject(`${game} 重复期号 ${draw.issue}`);
    issues.add(draw.issue);
    for (const [zone, count, max] of [["front", rule.frontCount, rule.frontMax], ["back", rule.backCount, rule.backMax]]) {
      const values = draw[zone];
      if (!Array.isArray(values) || values.length !== count ||
          values.some((n, i) => !Number.isInteger(n) || n < 1 || n > max || (i > 0 && n <= values[i - 1]))) {
        reject(`${game} ${draw.issue} ${zone} 号码数量、范围或排序无效`);
      }
    }
  }
  const sorted = [...draws].sort((a, b) => a.issue.localeCompare(b.issue));
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1].issue;
    const current = sorted[i].issue;
    const yearStep = Number(current.slice(0, 4)) - Number(previous.slice(0, 4));
    // Each game's final sequence varies by year. The next year must start at 001.
    if (yearStep === 0 ? Number(current) !== Number(previous) + 1 : yearStep !== 1 || !current.endsWith("001")) {
      reject(`${game} 期号不连续：${previous} → ${current}`);
    }
  }
  return sorted;
}

export function parseSina(html, game, expectedCount = 500) {
  const rule = RULES[game];
  if (!Object.hasOwn(RULES, game) || typeof html !== "string") reject("无效彩种或网页");
  const body = html.match(/<tbody\b[^>]*\bid=["']cpdata["'][^>]*>([\s\S]*?)<\/tbody>/i)?.[1];
  if (!body) reject(`${game} 网页缺少开奖表 cpdata`);
  const draws = [];
  for (const match of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = match[1];
    const issue = row.match(/<td\b[^>]*>\s*(\d{7})\s*<\/td>/i)?.[1];
    if (!issue) continue;
    const grid = [...row.matchAll(/<td\s+class=["']([^"']+)["']>\s*(\d+)\s*<\/td>/gi)];
    if (grid.length !== rule.frontMax + rule.backMax) reject(`${game} ${issue} 走势图列数异常`);
    const front = [], back = [];
    for (const [cells, balls] of [[grid.slice(0, rule.frontMax), front], [grid.slice(rule.frontMax), back]]) {
      cells.forEach((cell, index) => {
        if (cell[1].startsWith("chartball")) {
          const number = Number(cell[2]);
          if (number !== index + 1) reject(`${game} ${issue} 号码与所在列不一致`);
          balls.push(number);
        }
      });
    }
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1].replace(/<[^>]*>/g, "").trim());
    const sum = front.reduce((total, n) => total + n, 0);
    const span = front.at(-1) - front[0];
    if (!/^\d+$/.test(cells.at(-4) ?? "") || !/^\d+$/.test(cells.at(-3) ?? "") ||
        Number(cells.at(-4)) !== sum || Number(cells.at(-3)) !== span) {
      reject(`${game} ${issue} 和值或跨度校验失败`);
    }
    draws.push({ game, issue, front, back });
  }
  const sorted = validateDraws(draws, game, expectedCount);
  const sourceUpdated = html.match(/走势图更新时间[：:]\s*(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  if (sourceUpdated && !isCalendarDate(sourceUpdated)) {
    reject(`${game} 页面更新日期无效`);
  }
  // This is the page's update date, not a fabricated date for every historical draw.
  return { draws: sorted, latestIssue: sorted.at(-1).issue, sourceUpdated };
}

export function verifyAgainstStored(incoming, stored) {
  const existing = new Map(stored.map((draw) => [`${draw.game}:${draw.issue}`, draw]));
  for (const game of ["ssq", "dlt"]) {
    const oldLatest = stored.filter((draw) => draw.game === game).map((draw) => draw.issue).sort().at(-1);
    const newLatest = incoming.filter((draw) => draw.game === game).map((draw) => draw.issue).sort().at(-1);
    if (!newLatest || (oldLatest && newLatest < oldLatest)) reject(`${game} 来源期号倒退，保留已验证数据`);
  }
  for (const draw of incoming) {
    const old = existing.get(`${draw.game}:${draw.issue}`);
    if (old && (JSON.stringify(old.front) !== JSON.stringify(draw.front) || JSON.stringify(old.back) !== JSON.stringify(draw.back))) {
      reject(`${draw.game} ${draw.issue} 同期开奖冲突，保留已验证数据`);
    }
  }
}

export async function downloadSina(game) {
  if (!Object.hasOwn(SINA_URLS, game)) reject("无效彩种");
  const response = await fetch(SINA_URLS[game], {
    signal: AbortSignal.timeout(55_000),
    headers: { Accept: "text/html", "User-Agent": "DualLotteryHistory/1.0" },
    cache: "no-store",
  });
  if (!response.ok) reject(`${game} 新浪下载失败 HTTP ${response.status}`);
  const chunks = [];
  let length = 0;
  for await (const bytes of response.body) {
    length += bytes.byteLength;
    if (length > 4_000_000) reject(`${game} 网页大小异常`);
    chunks.push(bytes);
  }
  const body = await new Blob(chunks).arrayBuffer();
  const encoding = /charset\s*=\s*["']?gb(?:k|2312|18030)/i.test(response.headers.get("content-type"))
    ? "gb18030" : "utf-8";
  const html = new TextDecoder(encoding).decode(body);
  const parsed = parseSina(html, game);
  const digest = await crypto.subtle.digest("SHA-256", body);
  const sha256 = [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, "0")).join("");
  return { ...parsed, sha256 };
}
