// 구독 «본인 응답» 앞 주문서 배송비 돌려받기 계산 검수(2026-12-08)
import assert from "node:assert/strict";
import { computeSubscribeShipCredit, pickShipCreditRow } from "../lib/subscribeShipCredit.ts";
import { shippingAddressKey } from "../lib/shippingAddressKey.ts";

const addr = ["서울 강남구 테헤란로 1", "101호"];
const base = {
  kakaoId: "k1",
  addressSignature: shippingAddressKey(...addr),
  waivableGroups: ["normal"],
  waiveRemote: false,
  baseFeeOfGroup: { normal: 4000, vendor: 4000, vendor2: 4000, overseas: 0 },
  creditedSources: new Set(),
  groupOfProduct: (pid) => (pid === "V" ? "vendor" : "normal"),
  addressKey: shippingAddressKey,
};
const row = (gid, fee, extra = {}) => ({ order_group_id: gid, product_id: "N", kakao_id: "k1", shipping_fee: fee, adjusted_shipping_fee: fee, order_manage_status: "주문확인전", address: addr[0], detail_address: addr[1], ...extra });

// 1) 앞 주문서 4,000원 낸 것 → 4,000원
let c = computeSubscribeShipCredit([row("A", 4000), row("A", 0)], base);
assert.deepEqual([c.amount, c.sources, c.bySource.A], [4000, ["A"], 4000]);
// 2) 앞 주문서 두 개(둘째는 합배송 0원) → 4,000원 한 번만
c = computeSubscribeShipCredit([row("A", 4000), row("B", 0)], base);
assert.equal(c.amount, 4000);
// 3) 이미 돌려준 앞 주문서 → 0
assert.equal(computeSubscribeShipCredit([row("A", 4000)], { ...base, creditedSources: new Set(["A"]) }).amount, 0);
// 4) 취소·삭제·다른 주소·다른 카카오 계정 → 0
assert.equal(computeSubscribeShipCredit([row("A", 4000, { order_manage_status: "주문취소" })], base).amount, 0);
assert.equal(computeSubscribeShipCredit([row("A", 4000, { is_deleted: true })], base).amount, 0);
assert.equal(computeSubscribeShipCredit([row("A", 4000, { address: "부산 해운대구 1" })], base).amount, 0);
assert.equal(computeSubscribeShipCredit([row("A", 4000, { kakao_id: "k2" })], base).amount, 0);
// 5) 이미 구독 무배 받은 주문서·이미 돌려받은 주문서 → 0
assert.equal(computeSubscribeShipCredit([row("A", 2000, { subscribe_free_ship_at: "2026-12-08" })], base).amount, 0);
assert.equal(computeSubscribeShipCredit([row("A", 4000, { subscribe_ship_credit_from: "Z" })], base).amount, 0);
// 6) 제주(6,000원) — 산간 추가금은 안 빼는 설정이면 4,000만, 빼는 설정이면 6,000
assert.equal(computeSubscribeShipCredit([row("A", 6000)], base).amount, 4000);
assert.equal(computeSubscribeShipCredit([row("A", 6000)], { ...base, waiveRemote: true }).amount, 6000);
// 6-2) 제주 7,000원 낸 앞 주문서 + 구독 손님 제주 배송비 2,000 → 5,000 돌려줌
assert.equal(computeSubscribeShipCredit([row("A", 7000)], { ...base, remoteFee: 2000 }).amount, 5000);
assert.equal(computeSubscribeShipCredit([row("A", 4000)], { ...base, remoteFee: 2000 }).amount, 4000);
// 7) 구독 대상이 아닌 갈래(업체배송) 배송비 → 0
assert.equal(computeSubscribeShipCredit([row("A", 4000, { product_id: "V" })], base).amount, 0);
// 8) 이번 주문서(재시도) 자신은 제외
assert.equal(computeSubscribeShipCredit([row("A", 4000)], { ...base, excludeGroupId: "A" }).amount, 0);
// 9) 주소 없으면 0
assert.equal(computeSubscribeShipCredit([row("A", 4000)], { ...base, addressSignature: "" }).amount, 0);

// 줄 고르기: 가장 큰 줄, 같으면 앞 줄, 줄 금액보다 크게 안 뺌, 0원 줄(배송비 붙은 줄)은 후보 아님
assert.deepEqual(pickShipCreditRow([30000, 50000, 50000], 4000), { index: 1, applied: 4000 });
assert.deepEqual(pickShipCreditRow([3000], 4000), { index: 0, applied: 3000 });
assert.deepEqual(pickShipCreditRow([0, 0], 4000), { index: -1, applied: 0 });
assert.deepEqual(pickShipCreditRow([10000], 0), { index: -1, applied: 0 });
console.log("✅ 구독 앞 배송비 돌려받기 계산 검수 통과");
