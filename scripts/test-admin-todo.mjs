// [2026-12-10] 할 일 목록 — 이슈 다음 단계·묶음·정렬·제외 규칙, 주소는 읽기만
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createUiLoader} from './admin-ui-test-loader.mjs';
const T = createUiLoader()('lib/adminTodo.ts');
const NOW = Date.parse('2026-12-10T03:00:00Z'); // 한국 12-10 12:00
const body = (code, memo = "사이즈 교환 원함") => `주문번호: ${code}\n대상상품: 니트 / M\n${memo}`;
const task = (id, type, code, created, extra = {}) => ({ id, title: '[고객이슈] 행복나무', task_type: type, body: body(code, extra.memo), status: 'open', resolved_at: null, created_at: created, customer_nickname: '행복나무', raw_payload: null, ...extra });
const led = (id, tid, code, extra = {}) => ({ id, admin_task_id: tid, order_lookup_code: code, stage: '접수', created_at: '2026-12-01T00:00:00Z', ...extra });
const one = (t, ledgers = []) => T.buildTodoItems({ tasks: [t], ledgers, memos: [], aiMemos: [], now: NOW })[0];

// 장부 없음 → 처리 시작 전
let it = one(task('1', 'exchange', 'A', '2026-12-08T00:00:00Z'));
assert.equal(it.action, 'process'); assert.equal(it.kind, '교환'); assert.equal(it.group, 'rest');
// 회수 신청 전
it = one(task('1', 'refund', 'A', '2026-12-08T00:00:00Z', { memo: '단순변심' }), [led('L1', '1', 'A')]);
assert.equal(it.action, 'requested'); assert.equal(it.ledgerId, 'L1');
// 회수 신청만 → 도착
it = one(task('1', 'refund', 'A', '2026-12-08T00:00:00Z', { memo: '단순변심' }), [led('L1', '1', 'A', { return_requested_on: '2026-12-09' })]);
assert.equal(it.action, 'received');
// 도착 후 환불 → 돈 보냈나요(처리 창 + 해결완료)
it = one(task('1', 'refund', 'A', '2026-12-08T00:00:00Z', { memo: '단순변심' }), [led('L1', '1', 'A', { return_received_on: '2026-12-09' })]);
assert.equal(it.action, 'process'); assert.equal(it.canResolve, true); assert.match(it.question, /돈/);
// 도착 후 교환 → 출고 넘기기
it = one(task('1', 'exchange', 'A', '2026-12-08T00:00:00Z'), [led('L1', '1', 'A', { return_received_on: '2026-12-09' })]);
assert.equal(it.action, 'pull'); assert.equal(it.canResolve, true);
// 장부 끝났는데 이슈 열림 → 해결완료만
it = one(task('1', 'refund', 'A', '2026-12-08T00:00:00Z'), [led('L1', '1', 'A', { stage: '완료', done_at: '2026-12-09T00:00:00Z' })]);
assert.equal(it.action, 'resolve');
// 품절 환불은 회수 단계 없음
it = one(task('1', 'refund', 'A', '2026-12-08T00:00:00Z', { memo: '품절상품주문 - 환불' }), [led('L1', '1', 'A')]);
assert.equal(it.action, 'process');
// 같은 주문 대표 장부가 다른 이슈 → 열기만
it = one(task('2', 'refund', 'A', '2026-12-08T00:00:00Z'), [led('L1', '1', 'A', { bank: '국민', account_number: '1' })]);
assert.equal(it.action, 'open');
// 기타 이슈 → 해결완료
it = one(task('1', 'general', 'A', '2026-12-08T00:00:00Z', { memo: '누락 상품 픽업 후 출고' }));
assert.equal(it.kind, '기타'); assert.equal(it.action, 'resolve'); assert.match(it.question, /누락/);
// 해결·삭제는 안 뜸
assert.equal(one(task('1', 'refund', 'A', '2026-12-08T00:00:00Z', { status: 'done', resolved_at: '2026-12-09T00:00:00Z' })), undefined);
assert.equal(one(task('1', 'refund', 'A', '2026-12-08T00:00:00Z', { status: 'deleted' })), undefined);
// 묶음: 7일↑ 늦음 · 오늘 · 나머지, 정렬 늦은 것 먼저·오래된 순
const items = T.buildTodoItems({
  tasks: [task('1', 'exchange', 'A', '2026-12-05T00:00:00Z'), task('2', 'exchange', 'B', '2026-11-20T00:00:00Z'), task('3', 'exchange', 'C', '2026-12-10T01:00:00Z'), task('4', 'exchange', 'D', '2026-11-25T00:00:00Z')],
  ledgers: [], now: NOW,
  memos: [{ id: 9, is_todo: true, done_at: null, body: '김씨 사이즈 문의 답장', created_at: '2026-12-10T00:30:00Z' }, { id: 10, is_todo: true, done_at: '2026-12-10T00:00:00Z', body: 'x', created_at: '2026-12-01T00:00:00Z' }],
  aiMemos: [{ id: 'a1', kind: 'todo', status: 'open', body: '샘플 반납', due_date: '2026-12-09', created_at: '2026-12-09T00:00:00Z' }, { id: 'a2', kind: 'memo', status: 'open', body: 'x', created_at: '2026-12-09T00:00:00Z' }],
});
assert.deepEqual(items.map((i) => i.key), ['issue:2', 'issue:4', 'ai:a1', 'memo:9', 'issue:3', 'issue:1']);
assert.deepEqual(items.map((i) => i.group), ['late', 'late', 'late', 'today', 'today', 'rest']);
assert.deepEqual(T.todoCounts(items), { total: 6, late: 3, today: 2 });
assert.equal(items[0].ageDays, 20);
// 주소: 관리자 로그인, 쓰기 없음
const route = fs.readFileSync('app/api/admin-live/todos/route.ts', 'utf8');
assert.ok(route.includes('verifyAdminSessionFromRequest'));
assert.ok(!/\.(insert|update|upsert|delete)\(/.test(route), '읽기만');
assert.ok(!/account_number|bank\b/.test(route.split('LEDGER_COLS')[1].split('\n')[0]), '계좌 안 읽음');
console.log('test-admin-todo OK');
