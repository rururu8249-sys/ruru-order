// [2026-12-16 사장님 「환불·교환 끝나도 업체 반납 남은 건 따로」] 업체 반납 대기 규칙
import assert from 'node:assert/strict';
import { createUiLoader } from './admin-ui-test-loader.mjs';
const load = createUiLoader({ '@/lib/adminToast': { showAdminToast() {} }, './adminToast': { showAdminToast() {} }, './adminConfirm': { showAdminConfirm: async () => true } });
const { issueNextStep, vendorReturnPending } = load('lib/issueActions.ts');
const task = (memo, extra = {}) => ({ id: 't1', status: 'open', task_type: 'refund', body: `주문번호: RURU-1\n\n${memo}`, raw_payload: { issue_types: ['refund'], vendor_return: { needed: true, name: '용석이네' } }, ...extra });
const L = (o = {}) => ({ id: 'L1', admin_task_id: 't1', stage: '접수', method: '계좌이체', ...o });
// 해결완료 + 반납 안 함 → 업체 반납 단계만 남음
const done = task('상품불량 환불', { status: 'done', resolved_at: '2026-12-15T10:00:00Z' });
assert.equal(issueNextStep(done, L({ stage: '완료', done_at: '2026-12-15' }), { representative: true }), 'vendor');
assert.equal(vendorReturnPending(done, L()), true);
// 반납하면 끝
assert.equal(issueNextStep(done, L({ stage: '완료', vendor_returned_on: '2026-12-16' }), { representative: true }), null);
assert.equal(vendorReturnPending(done, L({ vendor_returned_on: '2026-12-16' })), false);
// 돈 보냄 + 반납 전 → vendor
assert.equal(issueNextStep(task('상품불량 환불'), L({ transferred_at: '2026-12-15', return_received_on: '2026-12-14' }), { representative: true }), 'vendor');
// 진행 중 흐름은 예전대로(회수 신청부터)
assert.equal(issueNextStep(task('상품불량 환불'), L(), { representative: true }), 'requested');
// 업체 반납 표시 없음·회수 없는 사유·삭제 → 대기 아님
assert.equal(vendorReturnPending({ ...done, raw_payload: { issue_types: ['refund'] } }, L()), false);
assert.equal(vendorReturnPending(task('품절 환불'), L()), false);
assert.equal(issueNextStep(done, L(), { representative: true, deleted: true }), null);
console.log('ok test-vendor-return-pending');
// 할 일: 해결완료+반납 전 → 업체 반납 할 일 / 반납하면 사라짐 / 진행 중·돈 보냄+반납 전 → 업체 반납(«해결완료만 남음» 아님)
{
  const { issueTodo } = load('lib/adminTodo.ts');
  const t = { ...task('상품불량 환불'), title: '[고객이슈] 손님', created_at: '2026-12-10T10:00:00+09:00', source: 'admin-live' };
  const resolved = { ...t, status: 'done', resolved_at: '2026-12-15T10:00:00Z' };
  const now = Date.parse('2026-12-16T09:00:00Z');
  const a = issueTodo(resolved, [L({ stage: '완료', done_at: '2026-12-15' })], now);
  assert.equal(a?.action, 'vendor'); assert.match(a.question, /용석이네에 반납했나요/);
  assert.equal(issueTodo(resolved, [L({ stage: '완료', vendor_returned_on: '2026-12-16' })], now), null);
  assert.equal(issueTodo(t, [L({ transferred_at: '2026-12-15', return_received_on: '2026-12-14' })], now)?.action, 'vendor');
  console.log('ok todo vendor');
}
