// node --import ./scripts/_ts-resolve.mjs scripts/test-subscribe-ship-credit-rows.mjs
// 구독 «본인 응답» 앞 배송비 돌려받기 — 손님 화면이 만드는 줄을 서버 검사가 그대로 받는지, 조작한 줄은 막는지
import assert from "node:assert/strict";
import { pickShipCreditRow, readShipCreditRequest, shipCreditMatches } from "../lib/subscribeShipCredit.ts";

// 손님 화면(app/order/page.tsx) 줄 만들기와 같은 식
function clientRows(items, rowFees, credit, cardRate = 0) {
  const pick = pickShipCreditRow(items.map((it, i) => (rowFees[i] ? 0 : it.price * it.qty)), credit);
  return items.map((it, i) => {
    const itemTotal = it.price * it.qty;
    const ship = i === pick.index && pick.applied > 0 ? -pick.applied : rowFees[i] || 0;
    const card = cardRate ? Math.round((itemTotal + ship) * (cardRate / 100)) : 0;
    return {
      order_group_id: "G2", qty: it.qty, product_price: it.price, adjusted_product_price: itemTotal,
      shipping_fee: ship, adjusted_shipping_fee: ship, vat_amount: card,
      total_price: itemTotal + ship + card, adjusted_total_price: itemTotal + ship + card,
      ruru_subscribe_ship_credit: i === 0 ? pick.applied : undefined,
      ruru_subscribe_waiver_requested: pick.applied > 0,
    };
  }).map((r, i, arr) => (i === 0 ? { ...r, ruru_subscribe_ship_credit: pickShipCreditRow(items.map((it, k) => (rowFees[k] ? 0 : it.price * it.qty)), credit).applied } : r));
}

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };

ok("요청 없음 → null(예전 주문 그대로)", () => {
  const rows = clientRows([{ price: 30000, qty: 1 }], [4000], 0);
  assert.equal(readShipCreditRequest(rows), null);
});
ok("합배송 두 번째 주문서: 4,000원 돌려받기 → 서버 통과", () => {
  const rows = clientRows([{ price: 30000, qty: 1 }, { price: 50000, qty: 1 }], [0, 0], 4000);
  const req = readShipCreditRequest(rows);
  assert.deepEqual(req, { index: 1, requested: 4000 });
  assert.equal(shipCreditMatches(rows, req, 4000), true);
  assert.equal(rows.reduce((s, r) => s + r.adjusted_total_price, 0), 76000);
});
ok("카드결제(추가 3%)도 서버 통과·카드 추가금은 뺀 금액 기준", () => {
  const rows = clientRows([{ price: 50000, qty: 1 }], [0], 4000, 3);
  const req = readShipCreditRequest(rows);
  assert.equal(shipCreditMatches(rows, req, 4000), true);
  assert.equal(rows[0].vat_amount, Math.round(46000 * 0.03));
});
ok("업체배송 갈래는 배송비 내고, 일반 갈래 줄에서 돌려받기", () => {
  const rows = clientRows([{ price: 20000, qty: 1 }, { price: 90000, qty: 1 }], [0, 4000], 4000);
  const req = readShipCreditRequest(rows);
  assert.equal(req.index, 0); // 배송비 붙은 줄(업체)은 후보에서 빠짐
  assert.equal(shipCreditMatches(rows, req, 4000), true);
});
ok("상품값이 돌려받을 돈보다 작으면 상품값까지만", () => {
  const rows = clientRows([{ price: 3000, qty: 1 }], [0], 4000);
  assert.equal(rows[0].adjusted_total_price, 0);
  assert.equal(shipCreditMatches(rows, readShipCreditRequest(rows), 4000), true);
});
ok("서버 금액이 다르면(이미 돌려받음·앞 주문 취소) 막음", () => {
  const rows = clientRows([{ price: 30000, qty: 1 }], [0], 4000);
  assert.equal(shipCreditMatches(rows, readShipCreditRequest(rows), 0), false);
  assert.equal(shipCreditMatches(rows, readShipCreditRequest(rows), 6000), false);
});
ok("조작: 요청 금액 없이 −배송비 → invalid", () => {
  const rows = clientRows([{ price: 30000, qty: 1 }], [0], 4000).map((r) => ({ ...r, ruru_subscribe_ship_credit: 0 }));
  assert.equal(readShipCreditRequest(rows), "invalid");
});
ok("조작: 합계가 안 맞음 → invalid", () => {
  const rows = clientRows([{ price: 30000, qty: 1 }], [0], 4000).map((r) => ({ ...r, total_price: 1000, adjusted_total_price: 1000 }));
  assert.equal(readShipCreditRequest(rows), "invalid");
});
ok("조작: −배송비 줄이 두 개 → invalid", () => {
  const rows = clientRows([{ price: 30000, qty: 1 }, { price: 30000, qty: 1 }], [0, 0], 4000);
  rows[1] = { ...rows[1], shipping_fee: -100, adjusted_shipping_fee: -100, total_price: 29900, adjusted_total_price: 29900 };
  assert.equal(readShipCreditRequest(rows), "invalid");
});
ok("조작: 더 싼 줄에 넣음 → 서버 위치 불일치로 막음", () => {
  const rows = clientRows([{ price: 30000, qty: 1 }, { price: 50000, qty: 1 }], [0, 0], 4000);
  const moved = rows.map((r, i) => ({ ...r, shipping_fee: i === 0 ? -4000 : 0, adjusted_shipping_fee: i === 0 ? -4000 : 0, total_price: r.adjusted_product_price + (i === 0 ? -4000 : 0), adjusted_total_price: r.adjusted_product_price + (i === 0 ? -4000 : 0) }));
  const req = readShipCreditRequest(moved);
  assert.equal(shipCreditMatches(moved, req, 4000), false);
});
console.log(`✅ 구독 앞 배송비 돌려받기 줄 검사 ${n}개 통과`);
