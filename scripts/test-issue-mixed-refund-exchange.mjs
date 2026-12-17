// [2026-12-17] 한 이슈에 환불 상품 + 교환 상품 같이 — 공용 규칙 시험(돈 계산 함수는 그대로인지 포함)
import assert from "node:assert/strict";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
const load = createUiLoader();
const RL = load("lib/refundLedger.ts");
const EM = load("lib/exchangeMarks.ts");
const TODO = load("lib/adminTodo.ts");
const META = load("lib/issueBodyMeta.ts");

const lines = [
  { id: "11", product_id: "828", product_name: "파타고니아 신칠라_블랙S", color: "", size: "", qty: 1 },
  { id: "12", product_id: "828", product_name: "단톤 플리스 가디건", color: "차콜그레이", size: "S(34)", qty: 1 },
];
const sel = { 11: 1, 12: 1 };

// 1) 저장 모양 — 교환 줄에만 kind, 환불 줄은 예전 모양 그대로
const snap = RL.buildSnapshotFromSelection(lines, sel, { 12: "교환" });
assert.deepEqual(snap[0], { lineId: "11", productId: "828", productName: "파타고니아 신칠라_블랙S", color: "", size: "", qty: 1 });
assert.equal(snap[1].kind, "교환");
assert.deepEqual(RL.buildSnapshotFromSelection(lines, sel), RL.buildSnapshotFromSelection(lines, sel, undefined)); // 안 주면 예전과 같음
assert.ok(!("kind" in RL.buildSnapshotFromSelection(lines, sel)[1]));
assert.deepEqual(RL.snapshotExchangeLineIds(snap), ["12"]);
// 다시 열 때 선택 복원은 그대로(둘 다 체크)
assert.deepEqual(RL.restoreSelectionFromSnapshot(lines, snap), { 11: 1, 12: 1 });

// 2) 섞인 기록 판정
const mixed = { kind: "반품", method: "계좌이체", stage: "도착·검수", amount_final: 59000, account_number: "123456789012", bank: "국민", account_holder: "이은숙", exchange_option: "단톤 플리스 가디건 차콜그레이/S(34) → 차콜그레이/M(36)", product_snapshot: snap, order_lookup_code: "A" };
assert.equal(RL.ledgerHasExchangePart(mixed), true);
assert.equal(RL.ledgerHasExchangePart({ ...mixed, kind: "교환" }), false);
assert.equal(RL.ledgerHasExchangePart({ kind: "반품", product_snapshot: RL.buildSnapshotFromSelection(lines, sel) }), false);
assert.equal(RL.ledgerHasExchangePart(null), false);

// 3) 처리 칸 — 보낼 돈 + 교환품 출고 전 둘 다
const chips = RL.issueProgressChips(mixed, "국민은행").filter((c) => c.tone === "next").map((c) => c.text);
assert.equal(chips.length, 2);
assert.match(chips[0], /^59,000원 보내기 전/);
assert.match(chips[1], /^교환품 출고 전 · 단톤 플리스 가디건/);
// 환불만이면 예전 그대로 한 개
assert.equal(RL.issueProgressChips({ ...mixed, product_snapshot: RL.buildSnapshotFromSelection(lines, sel) }, "국민은행").filter((c) => c.tone === "next").length, 1);
// 끝나면 결과 두 개
const doneChips = RL.issueProgressChips({ ...mixed, stage: "완료", done_at: "2026-12-18T01:00:00Z" }, "국민은행").filter((c) => c.tone === "result").map((c) => c.text);
assert.equal(doneChips.length, 2);
assert.equal(doneChips[1], "교환품 보냄");

// 4) 송장·물건챙기기 교환 표식 — 교환 줄에만
const marks = EM.exchangeMarksFromLedgers([mixed]);
assert.equal(marks.size, 1);
assert.match(marks.get("12"), /^교환: 단톤/);
assert.equal(marks.has("11"), false);
// 교환만인 기록은 예전처럼 모든 줄
assert.equal(EM.exchangeMarksFromLedgers([{ ...mixed, kind: "교환", product_snapshot: RL.buildSnapshotFromSelection(lines, sel) }]).size, 2);
// 환불만이면 0, 끝난 기록이면 0
assert.equal(EM.exchangeMarksFromLedgers([{ ...mixed, product_snapshot: RL.buildSnapshotFromSelection(lines, sel) }]).size, 0);
assert.equal(EM.exchangeMarksFromLedgers([{ ...mixed, stage: "완료" }]).size, 0);

// 5) 돈 계산 함수는 그대로 — 환불 줄만 넣으면 59,000
const base = RL.computeRefundBase([{ lineTotal: 59000, qty: 1, unit: 59000, selectedQty: 1 }, { lineTotal: 65000, qty: 1, unit: 65000, selectedQty: 0 }], false, 0);
assert.equal(base, 59000);
assert.equal(RL.computeAmountFinal(base, []), 59000);

// 6) 할 일 — 돈 보내기 + 교환품 보내기
const task = { id: "t1", title: "[고객이슈] 몽2", body: "닉네임: 몽2\n주문번호: A\n대상상품: 파타고니아 신칠라_블랙S×1\n교환상품: 단톤 플리스 가디건(차콜그레이/S(34))×1\n상품불량", task_type: "refund", status: "open", created_at: new Date().toISOString(), source: "order_return_flow", raw_payload: { issue_types: ["refund"] } };
const led = { ...mixed, id: "L1", admin_task_id: "t1", return_requested_on: "2026-12-16", return_received_on: "2026-12-17" };
const items = TODO.buildTodoItems({ tasks: [task], ledgers: [led], memos: [], aiMemos: [] });
assert.equal(items.length, 1);
assert.equal(items[0].question, "돈 보내고, 교환품도 보냈나요?");

// 7) 「교환상품:」 줄은 메모로 새지 않는다
const sp = META.splitIssueBody(task.body);
assert.equal(sp.memo, "상품불량");
assert.ok(sp.metaLines.some((l) => l.startsWith("교환상품:")));

console.log("issue-mixed-refund-exchange ok");
