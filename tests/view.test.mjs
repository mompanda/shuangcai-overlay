import assert from "node:assert/strict";
import test from "node:test";
import { visibleRows, visibleWindow } from "../lib/view.mjs";

const rows = Array.from({length:501}, (_,i) => ({issue:String(2026001+i),future:i===500}));
test("选号预览不占用近 N 期名额", () => {
  for (const n of [50,120,300,500]) {
    const result = visibleRows(rows, "", {}, n);
    assert.equal(result.filter(r=>!r.future).length,n);
    assert.equal(result.at(-1).future,true);
  }
});
test("查询区间包含首尾，不受近 N 期限制", () => {
  assert.deepEqual(visibleRows(rows,"2026",{start:"2026001",end:"2026100"},50),rows.slice(0,100));
  assert.deepEqual(visibleRows(rows,"2025",{},50),[]);
  assert.equal(visibleRows(rows,"",{end:"2026221"},50).length,221);
});
test("长表滚动到首、中、末时覆盖视口，限制同时渲染的行数", () => {
  for (const top of [0,100,10240,15072]) {
    const {first,last} = visibleWindow(501,top,32);
    assert.ok(first<=Math.floor(top/32) && last>=Math.min(501,Math.floor(top/32)+30));
    assert.ok(last-first<=60);
  }
});
