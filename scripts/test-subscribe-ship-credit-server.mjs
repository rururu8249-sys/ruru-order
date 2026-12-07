// node --import ./scripts/_ts-resolve.mjs scripts/test-subscribe-ship-credit-server.mjs
// 구독 «본인 응답» 앞 배송비 돌려받기 — 서버 조회(가짜 DB)로 방송 범위·인증·표 없음·이미 돌려줌 검수
import assert from "node:assert/strict";
import { loadSubscribeShipCredit } from "../lib/subscribeShipCreditServer.ts";

const now = new Date("2026-12-08T12:00:00Z");
const cfg = { enabled: true, groups: ["normal"], startAt: "2026-12-01T00:00:00Z", endAt: "2026-12-31T00:00:00Z", mode: "always", waiveRemote: false, channelName: "나야루루" };
function fakeDb({ verified = true, liveId = "bc1", orders = [], credits = [], creditsTableMissing = false, eligible = true }) {
  const calls = [];
  const tables = {
    settings: [{ key: "subscribe_free_ship_v1", value: JSON.stringify(cfg) }, { key: "default_shipping_fee", value: "4000" }, { key: "vendor_shipping_fee", value: "4000" }, { key: "overseas_shipping_fee", value: "0" }],
    subscribe_verifications: verified ? [{ kakao_id: "k1", status: "verified", canceled_at: null }] : [],
    broadcasts: liveId ? [{ id: liveId, status: "ON", started_at: "2026-12-08T10:00:00Z" }] : [],
    orders, subscribe_ship_credits: credits, products: [{ id: "N", shipping_type: "일반" }],
    subscribe_free_ship_redemptions: [],
  };
  const q = (table) => {
    const f = { table, filters: [] };
    const api = {
      select() { return api; }, order() { return api; }, limit() { return api; },
      eq(k, v) { f.filters.push(["eq", k, v]); return api; }, in(k, v) { f.filters.push(["in", k, v]); return api; },
      or(v) { f.filters.push(["or", v]); return api; }, gte(k, v) { f.filters.push(["gte", k, v]); return api; }, lte(k, v) { f.filters.push(["lte", k, v]); return api; },
      maybeSingle() { return Promise.resolve(run(true)); },
      then(res, rej) { return Promise.resolve(run(false)).then(res, rej); },
    };
    const run = (single) => {
      calls.push(f);
      if (table === "subscribe_ship_credits" && creditsTableMissing) return { data: null, error: { message: "relation does not exist" } };
      let rows = (tables[table] || []).filter((r) => f.filters.every(([op, k, v]) => {
        if (op === "eq") return r[k] === undefined ? true : String(r[k]) === String(v);
        if (op === "in") return v.map(String).includes(String(r[k]));
        return true;
      }));
      if (table === "settings" && single) return { data: rows[0] || null, error: null };
      if (single) return { data: rows[0] || null, error: null };
      return { data: rows, error: null };
    };
    return api;
  };
  return { calls, from: q, rpc: async () => ({ data: eligible, error: null }) };
}
const order = (gid, fee, extra = {}) => ({ order_group_id: gid, product_id: "N", kakao_id: "k1", shipping_fee: fee, adjusted_shipping_fee: fee, order_manage_status: "주문확인전", is_deleted: false, address: "서울 강남구 1", detail_address: "101호", broadcast_id: "bc1", ...extra });
const q = { kakaoId: "k1", phone: "01012345678", address: "서울 강남구 1", detailAddress: "101호", now };

// 1) 인증됨 + 같은 방송 앞 주문서 4,000원 → 4,000
let db = fakeDb({ orders: [order("A", 4000)] });
let c = await loadSubscribeShipCredit(db, q);
assert.equal(c.amount, 4000);
assert.ok(db.calls.some((x) => x.table === "orders" && x.filters.some(([op, k, v]) => op === "eq" && k === "broadcast_id" && v === "bc1")), "방송 중이면 같은 방송으로만 찾음");
// 2) 아직 인증 안 됨 → 0 / 미리보기(assume)면 4,000
db = fakeDb({ verified: false, orders: [order("A", 4000)] });
assert.equal((await loadSubscribeShipCredit(db, q)).amount, 0);
assert.equal((await loadSubscribeShipCredit(db, { ...q, assumeSubscribed: true })).amount, 4000);
// 3) 표가 아직 없음(SQL 실행 전) → 0(배송비 그대로 받는 쪽)
assert.equal((await loadSubscribeShipCredit(fakeDb({ orders: [order("A", 4000)], creditsTableMissing: true }), q)).amount, 0);
// 4) 이미 돌려준 앞 주문서 → 0
assert.equal((await loadSubscribeShipCredit(fakeDb({ orders: [order("A", 4000)], credits: [{ source_order_group_id: "A" }] }), q)).amount, 0);
// 5) 혜택 기간 끝(eligible false) → 0
assert.equal((await loadSubscribeShipCredit(fakeDb({ orders: [order("A", 4000)], eligible: false }), q)).amount, 0);
// 6) 방송 꺼짐 → 그날 시간 범위로 찾음
db = fakeDb({ liveId: "", orders: [order("A", 4000)] });
await loadSubscribeShipCredit(db, q);
assert.ok(db.calls.some((x) => x.table === "orders" && x.filters.some(([op]) => op === "gte")), "쇼핑몰 모드면 시간 범위");
console.log("✅ 구독 앞 배송비 돌려받기 서버 조회 검수 통과");
