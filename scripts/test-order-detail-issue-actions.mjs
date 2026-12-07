// [2026-12-08] 주문상세 고객이슈 카드 = 고객이슈 탭과 같은 동작(lib/issueActions 공용) 시험
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createUiLoader } from './admin-ui-test-loader.mjs';
const dlg = { confirm: async () => true, toasts: [] };
const mocks = { showAdminConfirm: (...a) => dlg.confirm(...a) };
const tmock = { showAdminToast: (m) => dlg.toasts.push(String(m)) };
const load = createUiLoader({ './adminConfirm': mocks, './adminToast': tmock });
const A = load('lib/issueActions.ts');
globalThis.window = { dispatchEvent() {} };
globalThis.Event = class {};

// 1) 다음 단계 규칙
const refund = { id: 't1', task_type: 'refund', body: '주문번호: R-1\n사이즈 작아요' };
const L = (o = {}) => ({ id: 'L1', admin_task_id: 't1', stage: '접수', ...o });
assert.equal(A.issueNextStep(refund, L(), { representative: true }), 'requested');
assert.equal(A.issueNextStep(refund, L({ return_requested_on: '2026-12-01' }), { representative: true }), 'received');
assert.equal(A.issueNextStep(refund, L({ return_requested_on: '2026-12-01', return_received_on: '2026-12-02' }), { representative: true }), null);
assert.equal(A.issueNextStep(refund, L(), { representative: false }), null, '대표 기록 아닌 이슈엔 없음');
assert.equal(A.issueNextStep({ ...refund, body: '주문번호: R-1\n품절상품 환불' }, L(), { representative: true }), null, '돌려받을 물건 없는 환불엔 없음');
assert.equal(A.issueNextStep({ ...refund, status: 'done' }, L(), { representative: true }), null, '해결된 이슈엔 없음');
assert.equal(A.issueNextStep({ id: 't2', task_type: 'general', body: '' }, L(), { representative: true }), null, '기타 이슈엔 없음');

// 2) 이체정보 복사 — 미완료 계좌이체만
const acct = L({ method: '계좌이체', amount_final: 69000, account_number: '46130204112708', bank: '국민', account_holder: '홍채윤' });
assert.ok(A.issueTransferText(refund, acct, { representative: true, nickname: '닉', name: '홍채윤' }).includes('69,000'));
assert.equal(A.issueTransferText(refund, { ...acct, done_at: '2026-12-01' }, { representative: true }), '');
assert.equal(A.issueTransferText(refund, { ...acct, method: '포인트' }, { representative: true }), '');

// 3) 해결완료 — 미완료 환불 기록은 확인 후 기록 완료 → 이슈 resolve 순서, 취소하면 아무것도 안 씀
let writes = [];
globalThis.fetch = async (url, o) => {
  if (!o?.method) return { ok: true, json: async () => ({ ok: true, items: [{ id: 'L1', admin_task_id: 't1', order_lookup_code: 'R-1', stage: '처리 필요', method: '계좌이체', amount_final: 69000 }] }) };
  writes.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ ok: true }) };
};
dlg.confirm = async () => false;
assert.equal(await A.resolveIssueWithLedger(refund), false);
assert.equal(writes.length, 0, '취소하면 쓰기 0');
dlg.confirm = async () => true;
assert.equal(await A.resolveIssueWithLedger(refund, { resolvedNote: '주문상세에서 해결완료 처리' }), true);
assert.deepEqual(writes.map((w) => w.mark_done ?? w.action), [true, 'resolve']);
assert.equal(writes[1].resolved_note, '주문상세에서 해결완료 처리');
// 기타 이슈는 장부 조회 없이 resolve 만
writes = [];
assert.equal(await A.resolveIssueWithLedger({ id: 't3', task_type: 'general', body: '주문번호: R-1' }), true);
assert.deepEqual(writes.map((w) => w.action), ['resolve']);
// 미해결로
writes = [];
assert.equal(await A.unresolveIssue({ id: 't3' }), true);
assert.equal(writes[0].action, 'restore');
// 단계 기록 — 금액 안 보냄
writes = [];
assert.equal(await A.markIssueLedgerStep('L1', 'requested', '닉'), true);
assert.equal(writes[0].stage, '회수 대기');
assert.ok(!('amount_base' in writes[0]) && !('amount_final' in writes[0]));

// 4) 주문상세·탭이 같은 함수를 씀 + find-task 가 이 주문 이슈 전부를 돌려줌
const drawer = fs.readFileSync('components/admin-live/LiveOrderDetailDrawer.tsx', 'utf8');
for (const fn of ['resolveIssueWithLedger', 'unresolveIssue', 'markIssueLedgerStep', 'issueNextStep', 'issueTransferText']) assert.ok(drawer.includes(fn + '('), 'drawer uses ' + fn);
assert.ok(/onResolve=\{!isIssueResolved\(issueProcessTask\)/.test(drawer), '처리창에도 해결완료');
const rail = fs.readFileSync('components/admin-live/AdminLiveCustomerIssueRail.tsx', 'utf8');
for (const fn of ['resolveIssueWithLedger(task)', 'markIssueLedgerStep(', 'issueNextStep(', 'issueTransferText(']) assert.ok(rail.includes(fn), 'tab uses ' + fn);
const route = fs.readFileSync('app/api/admin-live/order-return/find-task/route.ts', 'utf8');
assert.ok(/latest, issues \}/.test(route) && /주문번호: \$\{orderCode\}/.test(route));
console.log('PASS order-detail issue actions share the customer-issue tab rules');
