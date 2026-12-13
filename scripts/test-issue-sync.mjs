import assert from "node:assert/strict";
const { decideOrderMark, decideLedgerPatches, orderMarkSame, issueMarksOrder } = await import(process.cwd() + "/lib/issueSync.ts");
const T = (o) => ({ id: o.id || "t", created_at: o.at || "2026-12-01T00:00:00Z", status: o.status || "open", source: o.source || "order_return_flow", task_type: o.type || "refund", body: `주문번호: ${o.code || "RURU-A1"}\n대상상품: ${o.target || "상품A(블랙/M)×1"}\n${o.memo || "단순변심 환불"}` });
// 1) 유형 바꾼 이슈 → 배지도 따라감(실측 RURU-MX1RYZLW: 배지 교환 / 이슈 환불)
let m = decideOrderMark("RURU-A1", [T({ type: "refund" })]);
assert.equal(m.return_status, "반품(환불)");
assert.match(m.return_reason, /^\[반품\(환불\)\] 대상: 상품A\(블랙\/M\)×1/);
assert.equal(orderMarkSame({ return_status: "반품(교환)", return_reason: "[반품(교환)] 대상: 상품A(블랙/M)×1" }, m), false);
assert.equal(orderMarkSame({ return_status: "반품(환불)", return_reason: "[반품(환불)] 대상: 상품A(블랙/M)×1\n세부: 다른 글" }, m), true, "세부 글자 차이로는 다시 안 씀");
// 2) 이슈 지움 → 배지 지움(실측 RURU-MVDU6ZUA)
m = decideOrderMark("RURU-A1", [T({ status: "deleted", type: "general" })]);
assert.deepEqual(m, { return_status: null, return_reason: null });
// 3) 최신 살아 있는 이슈 기준 / 지운 최신은 건너뜀
m = decideOrderMark("RURU-A1", [T({ id: "a", at: "2026-12-01", type: "refund" }), T({ id: "b", at: "2026-12-05", type: "exchange", status: "deleted" })]);
assert.equal(m.return_status, "반품(환불)");
// 4) 탭 등록 환불 이슈도 연동, 탭 등록 기타(문의)는 배지 안 만듦
assert.equal(issueMarksOrder({ source: "manual", task_type: "refund", status: "open" }), true);
assert.equal(decideOrderMark("RURU-A1", [T({ source: "manual", type: "general" })]), null);
// 5) 이슈가 없는 주문·다른 주문번호는 손대지 않음
assert.equal(decideOrderMark("RURU-ZZ", [T({})]), null);
assert.equal(decideOrderMark("RURU-A1", []), null);
// 6) 장부: 지우기 → 거절·취소(이전 단계 기록) → 되살리기 → 원래 단계
const now = "2026-12-13T00:00:00Z";
let p = decideLedgerPatches("hide", [{ id: "L1", stage: "회수 대기" }, { id: "L2", stage: "완료", done_at: now }], now);
assert.deepEqual(p, [{ id: "L1", stage: "거절·취소", next_action: "이슈 삭제로 닫힘 (이전: 회수 대기)" }]);
p = decideLedgerPatches("restore", [{ id: "L1", stage: "거절·취소", next_action: "이슈 삭제로 닫힘 (이전: 회수 대기)" }, { id: "L3", stage: "완료", done_at: now, next_action: "사람이 쓴 메모" }], now);
assert.deepEqual(p, [{ id: "L1", stage: "회수 대기", next_action: null }]);
p = decideLedgerPatches("resolve", [{ id: "L1", stage: "도착·검수" }], now);
assert.deepEqual(p, [{ id: "L1", stage: "완료", done_at: now, next_action: "해결완료로 닫힘 (이전: 도착·검수)" }]);
p = decideLedgerPatches("restore", [{ id: "L1", stage: "완료", done_at: now, next_action: "해결완료로 닫힘 (이전: 도착·검수)" }], now);
assert.deepEqual(p, [{ id: "L1", stage: "도착·검수", done_at: null, next_action: null }]);
console.log("ok issue-sync");

// ── 서버 흐름 시뮬(가짜 DB): 이슈 유형 수정 → 주문 배지 따라감 / 지우기 → 장부 닫힘·배지 비움 / 되살리기 → 장부·배지 복구
const { syncAfterIssueChange } = await import(process.cwd() + "/lib/issueSyncServer.ts");
const db = {
  admin_tasks: [{ id: "T1", created_at: "2026-12-01", status: "open", source: "order_return_flow", task_type: "exchange", body: "주문번호: RURU-X1\n대상상품: 패딩(블랙/L)×1\n분실" }],
  orders: [{ id: 1, order_lookup_code: "RURU-X1", is_deleted: false, return_status: "반품(교환)", return_reason: "[반품(교환)] 대상: 패딩(블랙/L)×1", final_amount: 89000 }],
  refund_ledger: [{ id: "L1", admin_task_id: "T1", stage: "회수 대기", done_at: null, next_action: null, amount_final: 89000 }],
};
const written = new Set();
const sb = { from(t) { const rows = db[t]; let f = () => true; const q = {
  select() { return q; }, ilike(c, p) { const n = p.replace(/%/g, ""); const g = f; f = (r) => g(r) && String(r[c]).includes(n); return q; },
  eq(c, v) { const g = f; f = (r) => g(r) && String(r[c]) === String(v); return q; },
  in(c, v) { const g = f; f = (r) => g(r) && v.map(String).includes(String(r[c])); return q; },
  then(res) { res({ data: rows.filter(f), error: null }); },
  update(p) { return { eq(c, v) { for (const r of rows) if (String(r[c]) === String(v)) { Object.assign(r, p); Object.keys(p).forEach((k) => written.add(t + "." + k)); } return Promise.resolve({ error: null }); },
    in(c, v) { for (const r of rows) if (v.map(String).includes(String(r[c]))) { Object.assign(r, p); Object.keys(p).forEach((k) => written.add(t + "." + k)); } return Promise.resolve({ error: null }); } }; },
}; return q; } };
db.admin_tasks[0].task_type = "refund"; // 처리창에서 교환 → 환불로 바꿈
assert.equal(await syncAfterIssueChange(sb, db.admin_tasks[0], "update"), null);
assert.equal(db.orders[0].return_status, "반품(환불)", "주문서 배지가 이슈 유형 따라감 → 물건챙기기 「환불 · 챙기지 마세요」");
db.admin_tasks[0].status = "deleted";
await syncAfterIssueChange(sb, db.admin_tasks[0], "hide");
assert.equal(db.refund_ledger[0].stage, "거절·취소"); assert.equal(db.orders[0].return_status, null);
db.admin_tasks[0].status = "open";
await syncAfterIssueChange(sb, db.admin_tasks[0], "restore");
assert.equal(db.refund_ledger[0].stage, "회수 대기"); assert.equal(db.orders[0].return_status, "반품(환불)");
assert.equal(db.orders[0].final_amount, 89000); assert.equal(db.refund_ledger[0].amount_final, 89000);
for (const k of written) assert.ok(/^(orders\.return_(status|reason|amount|updated_at)|refund_ledger\.(stage|done_at|next_action|updated_at))$/.test(k), "돈 칸 무접촉: " + k);
console.log("ok issue-sync server flow");
