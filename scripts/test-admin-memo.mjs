// [2026-12-03] 관리자 메모 순수 함수 — 손님 열쇠(카카오 우선)·소속 판정·본문 정리
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createUiLoader} from './admin-ui-test-loader.mjs';
const M = createUiLoader()('lib/adminMemo.ts');
assert.equal(M.customerMemoKey('123', '010-1234-5678'), 'k:123');
assert.equal(M.customerMemoKey('', '010-1234-5678'), 'p:01012345678');
assert.equal(M.customerMemoKey('', '12'), '');
const m = { scope: 'customer', kakao_id: 'A', customer_phone: '01011112222' };
assert.equal(M.memoBelongsToCustomer(m, 'A', ''), true);
assert.equal(M.memoBelongsToCustomer(m, 'B', '01011112222'), false, '카카오ID 가 다르면 번호가 같아도 남');
assert.equal(M.memoBelongsToCustomer({ ...m, kakao_id: null }, '', '010-1111-2222'), true, '옛 손님은 번호로');
assert.equal(M.memoBelongsToCustomer({ ...m, scope: 'order' }, 'A', ''), false);
assert.equal(M.memoBelongsToOrder({ scope: 'order', order_group_id: 'G1', order_lookup_code: null }, 'G1', ''), true);
assert.equal(M.memoBelongsToOrder({ scope: 'order', order_group_id: null, order_lookup_code: 'RURU-1' }, '', 'RURU-1'), true);
assert.equal(M.memoBelongsToOrder({ scope: 'order', order_group_id: 'G1', order_lookup_code: null }, 'G2', ''), false);
assert.equal(M.cleanMemoBody('  a\r\n\n\n\nb  '), 'a\n\nb');
assert.equal(M.cleanMemoBody('x'.repeat(900)).length, 500);
assert.equal(M.memoDateLabel('2026-12-02T16:30:00Z'), '12.03', 'KST 날짜');
// [2026-12-19] 발주 기록 = 「[발주]」 주문 메모 — 송장 제외·초록 표시
assert.equal(M.isSupplierMemo({ scope: 'order', body: '[발주] GEES 주문완료' }), true);
assert.equal(M.isSupplierMemo({ scope: 'order', body: '  [발주]GEES' }), true);
assert.equal(M.isSupplierMemo({ scope: 'customer', body: '[발주] GEES' }), false, '손님 메모는 아님');
assert.equal(M.isSupplierMemo({ scope: 'order', body: '포장 [발주] 아님' }), false, '맨 앞만');
assert.equal(M.supplierMemoText({ body: '[발주] GEES 주문완료' }), 'GEES 주문완료');
assert.equal(M.supplierMemoText({ body: '[발주]' }), '발주완료');
assert.equal(M.toSupplierMemoBody(''), '[발주] 발주완료');
assert.equal(M.toSupplierMemoBody('[발주] GEES 주문완료'), '[발주] GEES 주문완료', '두 번 안 붙음');
const itemMemos = fs.readFileSync('components/admin-live/OrderItemMemos.tsx', 'utf8');
assert.ok(/memoBelongsToOrder\(m, g, c\) && !isSupplierMemo\(m\)/.test(itemMemos), '송장 출력에서 발주 기록 뺌');
// 보안: 메모는 손님 공개 표(orders·customers)에 쓰지 않는다
const route = fs.readFileSync('app/api/admin-live/admin-memos/route.ts', 'utf8');
assert.ok(route.includes('verifyAdminSessionFromRequest'), '관리자 로그인 확인');
assert.ok(!/from\("orders"\)\s*\.\s*(insert|update|upsert|delete)/.test(route), 'orders 쓰기 없음');
assert.ok(!/from\("customers"\)\s*\.\s*(insert|update|upsert|delete)/.test(route), 'customers 쓰기 없음');
const sql = fs.readFileSync('supabase/sql/admin_memos_20261203.sql', 'utf8');
assert.ok(/enable row level security/.test(sql) && /revoke all on table public\.admin_memos from anon, authenticated/.test(sql), '표 잠금');
console.log('test-admin-memo OK');
