// [2026-12-08] 실제 /api/subscribe-verify POST 를 가짜 DB 로 실행 — 인증 방식별 「구독했어요」 처리
import assert from "node:assert/strict";
import { unregisterOrderSubmitTestLoader } from "./_order-submit-test-loader-20261122.mjs";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fake.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
const { POST } = await import("../app/api/subscribe-verify/route.ts");
const sym = Symbol.for("ruru.order-submit.runtime-test.20261122");

function fakeDb(config) {
  const inserts = [];
  const make = (table) => {
    const st = { table, single: false, insert: null };
    const result = () => {
      if (st.insert) { inserts.push({ table, row: st.insert }); return { data: st.single ? st.insert : [st.insert], error: null }; }
      let rows = [];
      if (table === "settings") rows = [{ key: "subscribe_free_ship_v1", value: JSON.stringify(config) }];
      return { data: st.single ? (rows[0] ?? null) : rows, error: null, count: 0 };
    };
    const b = new Proxy(function () {}, {
      get(_t, p) {
        if (p === "then") return (res, rej) => Promise.resolve(result()).then(res, rej);
        if (p === "insert") return (row) => { st.insert = row; return b; };
        if (p === "maybeSingle" || p === "single") return () => { st.single = true; return b; };
        return () => b;
      },
    });
    return b;
  };
  const client = { from: make, rpc: () => Promise.resolve({ data: null, error: null }), storage: { from: () => ({}) } };
  return { client, inserts };
}

async function call(config) {
  const db = fakeDb(config);
  globalThis[sym] = { after: [], createClient: () => db.client };
  const req = new Request("https://x/api/subscribe-verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kakao_id: "1234567", mode: "self", customer_phone: "01011112222" }) });
  const res = await POST(req);
  return { status: res.status, body: await res.json(), inserts: db.inserts.filter((i) => i.table === "subscribe_verifications") };
}
const base = { enabled: true, startAt: new Date(Date.now() - 3600e3).toISOString(), endAt: new Date(Date.now() + 3600e3).toISOString(), groups: ["normal"], mode: "always" };

const cap = await call({ ...base, verifyMethod: "capture" });
assert.equal(cap.status, 409, JSON.stringify(cap.body));
assert.equal(cap.inserts.length, 0, "캡처 방식이면 본인 응답 기록이 저장되면 안 됨");
assert.match(cap.body.message, /캡처/);

const self = await call({ ...base, verifyMethod: "self" });
assert.equal(self.inserts.length, 1, "버튼 방식은 본인 응답 저장: " + JSON.stringify(self));
assert.equal(self.inserts[0].row.status, "verified");

const legacy = await call({ ...base });
assert.equal(legacy.inserts.length, 1, "옛 설정(방식 칸 없음)도 버튼 방식");

unregisterOrderSubmitTestLoader();
console.log("✅ 구독 인증 방식 — 실제 서버 경로 시험 통과 (캡처=409·저장 0 / 버튼=저장 1 / 옛 설정=버튼)");
