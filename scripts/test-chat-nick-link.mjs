// scripts/test-chat-nick-link.mjs — 채팅 기록 «연결»: 결제 끝난 주문서 줄만 고르는지(입금 전 주문서는 절대 안 건드림)
import assert from "node:assert/strict";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
const load = createUiLoader();
const { paidGroupRowIds } = load("lib/chatNickLink.ts");
const r = (id, code, st, extra = {}) => ({ id, order_lookup_code: code, admin_order_status_v2: st, ...extra });
assert.deepEqual(paidGroupRowIds([r(1, "A", "입금확인"), r(2, "A", "입금확인")]).sort(), ["1", "2"]);
assert.deepEqual(paidGroupRowIds([r(1, "A", "입금확인"), r(2, "A", "미입금")]), []); // 한 줄이라도 입금 전이면 주문서 통째 제외
assert.deepEqual(paidGroupRowIds([r(3, "B", "주문취소")]), []);
assert.deepEqual(paidGroupRowIds([r(4, "C", "카드결제완료"), r(5, "C", "주문취소")]).sort(), ["4", "5"]);
assert.deepEqual(paidGroupRowIds([r(6, "D", "매칭필요"), r(7, "E", "카드미결제"), r(8, "", "", { order_manage_status: "출고완료" })]), ["8"]);
console.log("chat nick link tests passed");
