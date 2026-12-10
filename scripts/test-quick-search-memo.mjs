// [2026-12-10] 검색창(⌘K) + 메모 자동 손님 연결 — 순수 함수 · 서버 경로(가짜 DB) · 보안
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createUiLoader } from './admin-ui-test-loader.mjs';

const M = createUiLoader()('lib/adminMemo.ts');

// 1) 낱말 묶음: 원래 낱말 먼저, 호칭·조사 뗀 낱말 뒤
assert.deepEqual(M.memoNameGroups('루비79님이 교환 원함')[0], ['루비79님이', '루비79', '루비79님']);
assert.deepEqual(M.memoNameGroups('하늘이 문앞')[0], ['하늘이', '하늘']);
assert.ok(!M.memoNameGroups('3 사이즈 RURU-ABCD1234').flat().some((w) => /^RURU-|^3$/.test(w)), '숫자만·주문번호는 닉네임 후보 아님');
assert.deepEqual(M.memoOrderCodes('ruru-mv3vgk7w 랑 RURU-MV3VGK7W'), ['RURU-MV3VGK7W']);
assert.equal(M.isOpenTodo({ is_todo: true, done_at: null }), true);
assert.equal(M.isOpenTodo({ is_todo: true, done_at: '2026-12-10T00:00:00Z' }), false);
assert.equal(M.isOpenTodo({ is_todo: null, done_at: null }), false, '옛 메모 = 할 일 아님');
assert.equal(M.memoAgeDays('2026-12-07T15:00:00Z', Date.parse('2026-12-10T01:00:00Z')), 2, '한국 날짜 기준');

// 2) 서버: 정확히 같은 닉네임만, 낱말마다 먼저 맞는 것 하나만, 주문번호 우선
const customers = [
  { id: 1, youtube_nickname: '하늘이', customer_name: '김하늘', customer_phone: '01011112222', kakao_id: 'K1' },
  { id: 2, youtube_nickname: '하늘', customer_name: '박하늘', customer_phone: '01033334444', kakao_id: 'K2' },
  { id: 3, youtube_nickname: '루비79', customer_name: '이루비', customer_phone: '01055556666', kakao_id: 'K3' },
  { id: 4, youtube_nickname: '루비7', customer_name: '최루비', customer_phone: '01077778888', kakao_id: 'K4' },
];
const orders = [{ order_lookup_code: 'RURU-ZZZZ1111', order_group_id: 'G9', youtube_nickname: '주문손님', customer_name: '정주문', customer_phone: '01099990000', kakao_id: 'K9' }];
const writes = [];
function table(name) {
  const rows = name === 'customers' ? customers : name === 'orders' ? orders : [];
  const st = { rows: rows.slice() };
  const q = {
    select() { return q; },
    in(col, vals) { st.rows = st.rows.filter((r) => vals.includes(r[col])); return q; },
    limit() { return q; },
    then(res) { return Promise.resolve({ data: st.rows, error: null }).then(res); },
    insert() { writes.push(name); return q; }, update() { writes.push(name); return q; }, upsert() { writes.push(name); return q; }, delete() { writes.push(name); return q; },
  };
  return q;
}
const fakeClient = { from: table };
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://x';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k';
let authed = true;
const loadR = createUiLoader({
  '@supabase/supabase-js': { createClient: () => fakeClient },
  '@/lib/admin-auth': { verifyAdminSessionFromRequest: async () => (authed ? { ok: true } : null) },
  'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200 }) } },
});
const route = loadR('app/api/admin-live/quick-search/route.ts');
const post = async (text) => (await route.POST({ json: async () => ({ detect: text }) })).body;

let r = await post('하늘이 사이즈 교환');
assert.deepEqual(r.candidates.map((c) => c.kakao_id), ['K1'], '「하늘이」가 있으면 「하늘」로 잘못 붙지 않음');
r = await post('루비79님 부츠컷 M→L');
assert.deepEqual(r.candidates.map((c) => c.kakao_id), ['K3'], '호칭 뗀 정확한 닉네임, 비슷한 루비7 은 안 붙음');
r = await post('루비 교환');
assert.equal(r.candidates.length, 0, '비슷한 닉네임 추측 안 함');
r = await post('RURU-zzzz1111 루비79 같이 보내기');
assert.deepEqual(r.candidates.map((c) => c.kakao_id), ['K9', 'K3'], '주문번호 손님 먼저');
assert.equal(writes.length, 0, '검색·연결은 읽기만');
authed = false;
assert.equal((await route.POST({ json: async () => ({ detect: '하늘이' }) })).status, 401, '관리자만');

// 3) 보안·범위
const src = fs.readFileSync('app/api/admin-live/quick-search/route.ts', 'utf8');
assert.ok(!/\.(insert|update|upsert|delete)\(/.test(src), '검색 주소는 쓰기 없음');
const memoRoute = fs.readFileSync('app/api/admin-live/admin-memos/route.ts', 'utf8');
assert.ok(!/from\("orders"\)\s*\.\s*(insert|update|upsert|delete)/.test(memoRoute) && !/from\("customers"\)\s*\.\s*(insert|update|upsert|delete)/.test(memoRoute), '메모는 orders·customers 에 안 씀');
const sql = fs.readFileSync('supabase/sql/admin_memos_todo_20261210.sql', 'utf8');
assert.ok(/add column if not exists is_todo/.test(sql) && /'note'/.test(sql) && /revoke all on table public\.admin_memos from anon, authenticated/.test(sql), 'DB 칸 추가·잠금 유지');
console.log('test-quick-search-memo OK');
