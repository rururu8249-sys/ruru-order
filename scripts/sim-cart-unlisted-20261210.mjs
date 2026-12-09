// [2026-12-10 시뮬] 사장님 「오픈 안 한 상품이 담김」 — 실제 라우트 코드로 상황별 담기 허용/거절 확인.
// 원본 하네스: scripts/test-cart-clear-marks.mjs
// [㉛ 2026-10-17] 장바구니 비움 기록 — 실제 라우트 코드(동기화·관리자 비우기·만료 정리 cron)를 메모리 DB로 돌린 시나리오 검사.
//   claim_cart_hold 는 SQL 과 같은 규칙의 대역(세션 줄 삭제 후 재삽입, 처음 담은 시각 보존, 처음+유지시간 지나면 expired).
//   주문 제출은 submit 라우트가 성공 뒤 넣는 비움 기록(reason=submitted)과 같은 줄을 넣어 확인한다.
import assert from 'node:assert/strict';
import { createUiLoader } from './admin-ui-test-loader.mjs';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';

// ── 메모리 DB ──────────────────────────────────────────────
const db = { cart_reservations: [], settings: [], cart_clear_marks: [], products: [], cart_bank_account_overrides: [], broadcasts: [], broadcast_products: [], product_brand_links: [] };
let marksTableMissing = false;
let exposureUnknown = false; // [2026-12-10] 1~6번은 «지금 보이는 상품 판정 못 함»(제한 없음) 상태로 — 7번에서만 판정
let idSeq = 1, markSeq = 0;
const clone = (v) => JSON.parse(JSON.stringify(v));

function parseOr(expr) {
  return expr.split(',').map((part) => {
    const m = part.match(/^([a-z_]+)\.eq\.(.*)$/);
    return { col: m[1], val: m[2].replace(/^"|"$/g, '') };
  });
}
function query(table) {
  const filters = [];
  let op = 'select', payload = null, order = null, limit = null, wantRows = false, single = false;
  const api = {
    select() { if (op !== 'select') wantRows = true; return api; },
    insert(rows) { op = 'insert'; payload = Array.isArray(rows) ? rows : [rows]; return api; },
    update(v) { op = 'update'; payload = v; return api; },
    delete() { op = 'delete'; return api; },
    eq(c, v) { filters.push((r) => String(r[c] ?? '') === String(v ?? '')); return api; },
    in(c, vs) { const set = new Set(vs.map(String)); filters.push((r) => set.has(String(r[c] ?? ''))); return api; },
    gt(c, v) { filters.push((r) => String(r[c] ?? '') > String(v)); return api; },
    gte(c, v) { filters.push((r) => String(r[c] ?? '') >= String(v)); return api; },
    lte(c, v) { filters.push((r) => String(r[c] ?? '') <= String(v)); return api; },
    is(c, v) { filters.push((r) => (r[c] ?? null) === v); return api; },
    like(c, v) { const re = new RegExp('^' + v.replace(/%/g, '.*') + '$'); filters.push((r) => re.test(String(r[c] ?? ''))); return api; },
    or(expr) { const parts = parseOr(expr); filters.push((r) => parts.some((p) => String(r[p.col] ?? '') === p.val)); return api; },
    order(c, o) { order = { c, asc: o?.ascending !== false }; return api; },
    limit(n) { limit = n; return api; },
    maybeSingle() { single = true; return api; },
    then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
  };
  function run() {
    if (table === 'broadcasts' && exposureUnknown) return { data: null, error: { message: 'exposure unknown (test)' } };
    if (table === 'cart_clear_marks' && marksTableMissing) return { data: null, error: { message: 'relation does not exist' } };
    const rows = db[table];
    if (op === 'insert') {
      const added = payload.map((r) => {
        const row = { ...r };
        if (table === 'cart_clear_marks') { row.seq = ++markSeq; row.created_at = new Date().toISOString(); }
        else row.id = row.id ?? idSeq++;
        rows.push(row);
        return row;
      });
      return { data: clone(added), error: null };
    }
    let hit = rows.filter((r) => filters.every((f) => f(r)));
    if (op === 'delete') { db[table] = rows.filter((r) => !hit.includes(r)); return { data: wantRows ? clone(hit) : null, error: null }; }
    if (op === 'update') { hit.forEach((r) => Object.assign(r, payload)); return { data: null, error: null }; }
    if (order) hit = [...hit].sort((a, b) => (String(a[order.c]) < String(b[order.c]) ? -1 : String(a[order.c]) > String(b[order.c]) ? 1 : 0) * (order.asc ? 1 : -1));
    if (order?.c === 'seq') hit = [...hit].sort((a, b) => (a.seq - b.seq) * (order.asc ? 1 : -1));
    if (limit != null) hit = hit.slice(0, limit);
    return { data: single ? (hit[0] ? clone(hit[0]) : null) : clone(hit), error: null };
  }
  return api;
}
const norm = (v) => { const t = String(v ?? '').trim(); return t === '없음' ? '' : t; };
// claim_cart_hold 대역 — supabase/migrations/20260928_claim_cart_hold_absolute_expiry.sql 와 같은 규칙(재고 검증은 생략)
function claimCartHold({ p_session_key, p_phone, p_items, p_hold_minutes }) {
  const now = Date.now();
  const first = {};
  for (const r of db.cart_reservations.filter((r) => r.session_key === p_session_key)) {
    const k = `${r.product_id}|${norm(r.color)}|${norm(r.size)}`;
    first[k] = Math.min(first[k] ?? Infinity, Date.parse(r.created_at));
  }
  db.cart_reservations = db.cart_reservations.filter((r) => r.session_key !== p_session_key);
  const results = [];
  let allOk = true;
  for (const it of p_items || []) {
    const qty = Number(it.qty) || 0;
    if (!it.productId || qty <= 0) continue;
    const k = `${it.productId}|${norm(it.color)}|${norm(it.size)}`;
    const f = first[k] ?? now;
    const expires = f + p_hold_minutes * 60_000;
    if (expires <= now) { allOk = false; results.push({ productId: it.productId, color: norm(it.color), size: norm(it.size), ok: false, expired: true, available: 0 }); continue; }
    db.cart_reservations.push({ id: idSeq++, session_key: p_session_key, customer_phone: p_phone, kakao_id: null, product_id: String(it.productId), color: norm(it.color), size: norm(it.size), qty, created_at: new Date(f).toISOString(), expires_at: new Date(expires).toISOString() });
    results.push({ productId: it.productId, color: norm(it.color), size: norm(it.size), ok: true });
  }
  return { ok: true, allOk, holdMinutes: p_hold_minutes, results };
}
const fakeClient = { from: query, rpc: async (name, params) => (name === 'claim_cart_hold' ? { data: claimCartHold(params), error: null } : { data: [], error: null }) }; // 시뮬: 자동 테스트 활동 rpc 등은 빈 결과

// 실제 라우트는 headers.get으로 자동화 인증을 확인하고 after로 알림을 예약한다.
// 인증 코드는 그대로 실행하되 응답 뒤 외부 알림은 이 메모리 DB 검사에서 실행하지 않는다.
const afterCallbacks = [];
const nextServer = {
  NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) },
  after: (callback) => { afterCallbacks.push(callback); },
};
const load = createUiLoader({
  '@supabase/supabase-js': { createClient: () => fakeClient },
  'next/server': nextServer,
  '@/lib/admin-auth': { verifyAdminSessionFromRequest: async () => ({ ok: true }) },
});
const syncRoute = load('app/api/cart-reservations/route.ts');
const adminRoute = load('app/api/admin-live/cart-holds/route.ts');
const cronRoute = load('app/api/cron/cart-holds-sweep/route.ts');
const lib = load('lib/cartClearMarks.ts');
const sweepLib = load('lib/cartHoldSweep.ts');

// ── 손님 화면(탭) 흉내 — order/page.tsx 의 번호 붙이기·거절 반영·안내 1회 규칙 ──
const noticeStore = new Map(); // 브라우저별 ruru_cart_notice_seq
function tab({ session, kakao = '', phone = '', browser = session }) {
  return { session, kakao, phone, browser, items: [], notices: 0 };
}
function add(t, productId, opts = {}) { t.items.push({ product_id: String(productId), product_name: `상품${productId}`, color: opts.color ?? '', size: opts.size ?? '', qty: String(opts.qty ?? 1), product_price: '10000', cart_seq: undefined }); }
const jsonRequest = (pathname, body) => new Request(`https://cart-clear-test.invalid${pathname}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
async function sync(t) {
  const res = await syncRoute.POST(jsonRequest('/api/cart-reservations', {
    action: 'sync', sessionKey: t.session, phone: t.phone, kakaoId: t.kakao, nickname: 'n', customerName: 'c',
    items: t.items.map((it) => ({ productId: it.product_id, productName: it.product_name, color: it.color, size: it.size, qty: it.qty, unitPrice: 10000, cartSeq: it.cart_seq === undefined ? lib.CART_SEQ_NEW : it.cart_seq })),
  }));
  const claim = res.body;
  assert.equal(res.status, 200, JSON.stringify(claim));
  if (Number.isFinite(Number(claim.cartSeq)) && claim.cartSeq !== null) t.items = t.items.map((it) => (it.cart_seq === undefined ? { ...it, cart_seq: Number(claim.cartSeq) } : it));
  const dropped = (claim.results || []).filter((r) => r.ok === false && (r.expired || r.cleared || r.unavailable));
  t.items = t.items.filter((it) => !dropped.some((r) => String(r.productId) === it.product_id && norm(r.color) === norm(it.color) && norm(r.size) === norm(it.size)));
  if (dropped.some((r) => r.expired && !r.silent)) {
    const seq = Number(claim.clearedSeq) || 0;
    const shown = noticeStore.get(t.browser) || 0;
    if (!seq || seq > shown) { t.notices += 1; if (seq) noticeStore.set(t.browser, seq); }
  }
  return claim;
}

const holdsOf = (s) => db.cart_reservations.filter((r) => r.session_key === s);
const detail = load('lib/cartHoldDetail.ts');
let n = 0; const rows = [];
function base() {
  for (const k of Object.keys(db)) db[k] = [];
  db.settings.push({ key: 'cart_hold_minutes', value: '14400' });
  db.orders = []; db.customers = []; // 관리자 창이 읽는 표(시뮬은 비어 있음)
  // 폴로(지난 12/2 방송 상품), 니트(진열용), 머플러(숨김), 묶음(브랜드 부모)·세부상품 원래 상품
  db.products.push(
    { id: 'polo', status: '판매중', is_visible: true, product_note: '{}', in_shop: false },
    { id: 'knit', status: '판매중', is_visible: true, product_note: '{}', in_shop: false },
    { id: 'muffler', status: '숨김', is_visible: true, product_note: '{}', in_shop: false },
    { id: 'brand', status: '판매중', is_visible: true, product_note: '{}', in_shop: false },
    { id: 'detail', status: '판매중', is_visible: true, product_note: '{}', in_shop: false },
  );
  db.broadcasts.push({ id: 'bcOld', status: 'OFF', started_at: '2026-12-02T10:00:00Z' });
  db.broadcast_products.push({ broadcast_id: 'bcOld', product_id: 'polo' });
  db.product_brand_links.push({ source_id: 'detail', parent_id: 'brand' });
}
async function tryAdd(label, productId, expectOk, setup) {
  base(); exposureUnknown = false;
  setup?.();
  const t = tab({ session: 'simSession' + String(++n).padStart(4, '0'), phone: '0101111' + String(n).padStart(4, '0') });
  add(t, productId);
  const claim = await sync(t);
  const ok = holdsOf(t.session).some((h) => h.product_id === productId);
  rows.push({ label, productId, expect: expectOk ? '담김' : '거절', got: ok ? '담김' : '거절', unlisted: (claim.results || []).some((r) => r.unlisted) });
  return { t, ok };
}
const P = (id) => db.products.find((p) => p.id === id);
const onAir = (ids, extra = {}) => { db.broadcasts.push({ id: 'bcNow', status: 'ON', started_at: new Date().toISOString(), ...extra }); for (const id of ids) db.broadcast_products.push({ broadcast_id: 'bcNow', product_id: id }); };

await tryAdd('1) 12/9 재현: 방송 꺼짐 + 진열 0개 → 지난 방송 상품(폴로)', 'polo', false);
await tryAdd('2) 방송 꺼짐 + 진열 0개 → 아무 상품(니트)', 'knit', false);
await tryAdd('3) 방송 꺼짐 + 진열 있음 → 진열 상품(니트)', 'knit', true, () => { P('knit').in_shop = true; });
await tryAdd('4) 방송 꺼짐 + 진열 있음 → 진열 안 한 폴로', 'polo', false, () => { P('knit').in_shop = true; });
await tryAdd('5) 방송 꺼짐 + 진열한 게 숨김뿐 → 숨긴 머플러', 'muffler', false, () => { P('muffler').in_shop = true; });
await tryAdd('6) 방송 꺼짐 + 쇼핑몰 닫힘 + 진열 있음 → 니트', 'knit', false, () => { P('knit').in_shop = true; db.settings.push({ key: 'shop_open', value: 'false' }); });
await tryAdd('7) 방송 중 → 방송 상품(니트)', 'knit', true, () => onAir(['knit']));
await tryAdd('8) 방송 중 → 방송에 없는 폴로', 'polo', false, () => onAir(['knit']));
await tryAdd('9) 방송 중 → 방송에 넣었지만 숨긴 머플러', 'muffler', false, () => onAir(['knit', 'muffler']));
await tryAdd('10) 방송 중 → 브랜드 묶음 안 세부상품', 'detail', true, () => onAir(['brand']));
await tryAdd('11) 방송 잠시 멈춤 → 방송 상품(니트)', 'knit', true, () => onAir(['knit'], { paused_at: new Date().toISOString() }));
await tryAdd('12) 방송 잠시 멈춤 → 방송에 없는 폴로', 'polo', false, () => onAir(['knit'], { paused_at: new Date().toISOString() }));
await tryAdd('13) 방송 중 + 쇼핑몰 진열 폴로 → 폴로(방송 중엔 방송 상품만)', 'polo', false, () => { onAir(['knit']); P('polo').in_shop = true; });

// 14) 열어 둔 옛 화면: 진열 있을 때 담음 → 관리자가 진열 내림 → 같은 손님이 다른 상품 추가
{
  base(); P('knit').in_shop = true; P('polo').in_shop = true;
  const t = tab({ session: 'simSession0014', phone: '01011119914' });
  add(t, 'knit'); await sync(t);
  P('knit').in_shop = false; P('polo').in_shop = false;
  add(t, 'polo'); await sync(t);
  const ids = holdsOf('simSession0014').map((h) => h.product_id).sort().join(',');
  rows.push({ label: '14) 진열 내린 뒤: 이미 담은 니트 유지 / 새로 넣은 폴로', productId: 'knit+polo', expect: 'knit만', got: ids === 'knit' ? 'knit만' : ids, unlisted: true });
}
// 15) 방송 끝난 뒤 이미 담은 줄 → 유지(사장님 10/17 결정), 새 상품은 거절
{
  base(); onAir(['knit']);
  const t = tab({ session: 'simSession0015', phone: '01011119915' });
  add(t, 'knit'); await sync(t);
  db.broadcasts.find((b) => b.id === 'bcNow').status = 'OFF';
  add(t, 'polo'); await sync(t);
  const ids = holdsOf('simSession0015').map((h) => h.product_id).sort().join(',');
  rows.push({ label: '15) 방송 끝난 뒤: 담아 둔 니트 유지 / 새 폴로', productId: 'knit+polo', expect: 'knit만', got: ids === 'knit' ? 'knit만' : ids, unlisted: true });
}
// 16) 주문서 제출: 거절된 상품이 화면에 남아 있어도 선점이 없으면 제출 막힘
{
  const miss = detail.missingCartHoldRows([{ product_id: 'polo', product_name: '폴로 럭비 셔츠', color: '네이비', size: 'L' }], []);
  rows.push({ label: '16) 거절된 폴로로 주문서 제출 시도', productId: 'polo', expect: '제출 막힘', got: miss.length ? '제출 막힘' : '통과', unlisted: false });
}
// 17) 관리자 장바구니 창: 예전에 담긴 폴로(방송 꺼짐+진열 0개) → 「지금 판매 안 함」 표시
{
  base(); exposureUnknown = true;
  const t = tab({ session: 'simSession0017', phone: '01011119917' });
  add(t, 'polo'); await sync(t); exposureUnknown = false;
  const res = await adminRoute.GET(new Request('https://cart-clear-test.invalid/api/admin-live/cart-holds?scope=all'));
  const h = (res.body.holds || []).find((x) => x.productId === 'polo');
  rows.push({ label: '17) 관리자 장바구니 창 — 예전에 담긴 폴로 표시', productId: 'polo', expect: '판매 안 함 표시', got: h && h.listed === false ? '판매 안 함 표시' : `표시 없음(${JSON.stringify(h?.listed)})`, unlisted: false });
}
let fail = 0;
for (const r of rows) { const good = r.expect === r.got; if (!good) fail++; console.log(`${good ? 'OK  ' : 'FAIL'} ${r.label} — 기대 ${r.expect} / 결과 ${r.got}`); }
console.log(`\n${rows.length}개 중 ${rows.length - fail}개 기대대로${fail ? `, ${fail}개 다름` : ''}`);
process.exit(fail ? 1 : 0);
