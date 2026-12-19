import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkMirror } from "../lib/client-data.mjs";
const source = JSON.parse(await readFile(new URL("../public/draws.json",import.meta.url),"utf8"));
function mirror() {
  const remote = structuredClone(source);
  remote.status.mode = "live";
  remote.status.lastSuccessAt = remote.status.snapshotAt;
  return remote;
}
test("只接受完整且校验成功的线上开奖归档",()=>{
  const remote = mirror();
  assert.equal(checkMirror(source, remote).status.mirror,true);
  remote.status.error = "来源失败";
  assert.throws(()=>checkMirror(source,remote),/校验/);
  assert.throws(()=>checkMirror(source,source),/校验/);
});
test("在线历史冲突或缺行时拒绝替换本站快照",()=>{
  const changed = mirror();
  const row = changed.draws[0];
  row.back = row.game === "ssq" ? [row.back[0]===1?2:1] : (row.back.join() === "1,2" ? [2,3] : [1,2]);
  assert.throws(()=>checkMirror(source,changed),/冲突/);
  const short = mirror();
  short.draws.shift();
  assert.throws(()=>checkMirror(source,short),/缺失|不足|不连续/);
});
