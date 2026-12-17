// [2026-12-17] 처리 창 — 교환 이슈(가디건)에 신칠라를 «환불»로 같이 넣고 저장 → 서버로 가는 값 확인(실제 컴포넌트)
import assert from "node:assert/strict";
import React from "react";
import Renderer, { act } from "react-test-renderer";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { innerHeight: 900, setInterval: () => 1, clearInterval: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => {} };
globalThis.document = { addEventListener: () => {}, removeEventListener: () => {}, body: { style: {} }, activeElement: null, querySelector: () => null };
const calls = [];
const orderLines = { ok: true, byCode: { A: { lines: [
  { id: "11", product_id: "828", product_name: "파타고니아 신칠라_블랙S", color: "", size: "", qty: 1, unit: 59000, lineTotal: 59000, photo: "" },
  { id: "12", product_id: "829", product_name: "단톤 플리스 가디건", color: "차콜그레이", size: "S(34)", qty: 1, unit: 65000, lineTotal: 65000, photo: "" },
], shippingFee: 0, pointUsed: 0, orderDate: "2026-12-13", paymentMethod: "무통장", cardTotal: 0, cardExtra: 0, combined: false } } };
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("/order-lines")) return { ok: true, status: 200, json: async () => orderLines };
  calls.push({ url: u, method: init?.method || "GET", body: init?.body ? JSON.parse(init.body) : null });
  return { ok: true, status: 200, json: async () => ({ ok: true, item: {} }) };
};
const stub = { default: () => null };
const toast = { showAdminToast: () => {} };
const load = createUiLoader({ "@/lib/adminToast": toast, "./adminToast": toast, "./LiveOrderRegisteredProductPicker": stub, "@/components/admin-live/LiveOrderRegisteredProductPicker": stub });
const { RefundProcessModal } = load("components/admin-live/AdminLiveRefundLedgerPanel.tsx");

const item = { id: "L1", admin_task_id: "t1", order_lookup_code: "A", nickname: "몽2", customer_name: "이은숙", kind: "교환", stage: "회수 대기", method: "교환재발송", amount_base: 65000, amount_final: 65000, adjustments: [], reason: "상품문제",
  product_snapshot: [{ lineId: "12", productId: "829", productName: "단톤 플리스 가디건", color: "차콜그레이", size: "S(34)", qty: 1 }], exchange_option: "", return_requested_on: "2026-12-16" };
let issueSaved = null, tree;
await act(async () => { tree = Renderer.create(React.createElement(RefundProcessModal, { item, issueTypesInitial: ["exchange"], issueBodyMemo: "상품불량 교환", onClose() {}, onSaved() {}, stepTask: { id: "t1", task_type: "exchange", body: "주문번호: A", raw_payload: {} }, onSaveIssue: async (d) => { issueSaved = d; return true; } })); });
await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const flat = (n) => n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children) + " ";
const text = () => flat(tree.toJSON());
const find = (pred) => tree.root.findAll(pred);
const btnText = (label) => find((n) => n.type === "button" && flat(n.props.children ? { children: [].concat(n.props.children).filter((c) => typeof c === "string") } : "").trim() === label)[0];
const click = async (node) => { assert.ok(node, "버튼 없음"); await act(async () => { await node.props.onClick({ stopPropagation() {}, preventDefault() {} }); }); };

// 읽기 화면 → 정보 수정
assert.ok(text().includes("단톤 플리스 가디건"));
await click(btnText("정보 수정"));
// 가디건만 체크돼 있고 교환 — 신칠라 체크
const rowBtns = find((n) => n.type === "button" && n.props["aria-label"] === "이 상품 선택");
assert.equal(rowBtns.length, 2);
await click(rowBtns[0]);
// 줄마다 환불/교환 고르기 — 둘 다 처음엔 교환(위 유형 따라감)
const radios = () => find((n) => n.type === "button" && n.props.role === "radio" && ["환불", "교환"].includes(String(n.props.children)) && n.props.className.includes("px-2.5"));
assert.equal(radios().length, 4);
assert.deepEqual(radios().map((r) => r.props["aria-checked"]), [false, true, false, true]);
// 신칠라 = 환불
await click(radios()[0]);
assert.deepEqual(radios().map((r) => r.props["aria-checked"]), [true, false, false, true]);
const t = text();
assert.ok(t.includes("환불 · 교환할 상품"), "섞임 제목");
assert.ok(t.includes("환불할 금액") && t.includes("59,000원"), "환불 금액 = 신칠라만");
assert.ok(t.includes("바꿀 상품 · 단톤 플리스 가디건"), "바꿀 상품 칸도 같이");
assert.ok(t.includes("계좌이체"), "환불 방법 칸");
// 저장
await click(btnText("저장"));
assert.equal(issueSaved.issueType, "refund");
assert.deepEqual(issueSaved.items.map((i) => i.productName), ["파타고니아 신칠라_블랙S"]);
assert.deepEqual(issueSaved.exchangeItems.map((i) => i.productName), ["단톤 플리스 가디건"]);
const patch = calls.find((c) => c.url.includes("/refund-ledger") && c.method === "PATCH");
assert.ok(patch, "환불 기록 저장");
assert.equal(patch.body.kind, "반품");
assert.equal(patch.body.method, "계좌이체");
assert.equal(patch.body.amount_base, 59000);
assert.deepEqual(patch.body.product_snapshot.map((e) => [e.lineId, e.kind]), [["11", undefined], ["12", "교환"]]);
assert.equal(patch.body.return_requested_on, "2026-12-16", "회수 신청 날짜 그대로");
await act(async () => tree.unmount());

// 다시 열기 — 섞인 기록이 줄마다 복원되고, 위 유형을 「교환」으로 누르면 전부 교환(예전 모양)으로 저장
calls.length = 0; issueSaved = null;
const saved = { ...item, kind: "반품", method: "계좌이체", amount_base: 59000, amount_final: 59000, product_snapshot: patch.body.product_snapshot };
await act(async () => { tree = Renderer.create(React.createElement(RefundProcessModal, { item: saved, issueTypesInitial: ["refund"], issueBodyMemo: "상품불량", onClose() {}, onSaved() {}, stepTask: { id: "t1", task_type: "refund", body: "주문번호: A", raw_payload: {} }, onSaveIssue: async (d) => { issueSaved = d; return true; } })); });
await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
assert.ok(text().includes("환불 · 교환"), "읽기 화면 제목");
assert.ok(text().includes("59,000원") && text().includes("무엇으로 바꾸나요"), "돌려줄 돈 + 바꿀 상품 둘 다");
await click(btnText("정보 수정"));
assert.deepEqual(radios().map((r) => r.props["aria-checked"]), [true, false, false, true], "줄마다 복원");
const typeRadio = (label) => find((n) => n.type === "button" && n.props.role === "radio" && String(n.props.children) === label && n.props.className.includes("h-9 rounded-lg text-[14px]"))[0];
await click(typeRadio("교환"));
assert.deepEqual(radios().map((r) => r.props["aria-checked"]), [false, true, false, true], "위 유형 = 전부 교환");
await click(btnText("저장"));
assert.equal(issueSaved.issueType, "exchange");
assert.equal(issueSaved.items.length, 2);
assert.deepEqual(issueSaved.exchangeItems, []);
const p2 = calls.find((c) => c.url.includes("/refund-ledger") && c.method === "PATCH");
assert.equal(p2.body.kind, "교환");
assert.equal(p2.body.method, "교환재발송");
assert.ok(p2.body.product_snapshot.every((e) => !("kind" in e)), "교환만이면 예전 모양");
console.log("issue-mixed-modal ok");
process.exit(0);
