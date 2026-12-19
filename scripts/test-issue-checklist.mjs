// [2026-12-19 사장님 「정말 심플하게」] 고객이슈 체크칸 한 줄 + 다 체크하면 저절로 완료
import assert from 'node:assert/strict';
import { createUiLoader } from './admin-ui-test-loader.mjs';
let confirmAnswer = true;
const load = createUiLoader({ '@/lib/adminToast': { showAdminToast() {} }, './adminToast': { showAdminToast() {} }, './adminConfirm': { showAdminConfirm: async () => confirmAnswer } });
const { issueChecklist, issueStillOpen, checklistLeft, toggleIssueCheck } = load('lib/issueChecklist.ts');
const task = (memo, extra = {}, vendor = true) => ({ id: 't1', status: 'open', task_type: 'refund', body: `주문번호: RURU-1\n\n${memo}`, raw_payload: { issue_types: ['refund'], ...(vendor ? { vendor_return: { needed: true, name: '용석이네' } } : {}) }, ...extra });
const L = (o = {}) => ({ id: 'L1', admin_task_id: 't1', stage: '접수', method: '계좌이체', amount_final: 188000, account_number: '207', ...o });
const keys = (items) => items.map((i) => `${i.key}${i.done ? '✓' : ''}${i.blocked ? '!' : ''}`).join(',');

// 계좌이체 + 업체 반납 → 회수 신청·도착·업체 반납·돈
assert.equal(keys(issueChecklist(task('상품불량 환불'), L(), { representative: true })), 'requested,received,vendor,money');
assert.equal(issueChecklist(task('상품불량 환불'), L())[2].label, '업체 반납 · 용석이네');
assert.equal(issueChecklist(task('상품불량 환불'), L())[3].label, '188,000원 보냄');
// 도착만 찍혀도 회수 신청은 된 것으로
assert.equal(keys(issueChecklist(task('상품불량 환불'), L({ return_received_on: '2026-12-16' }))), 'requested✓,received✓,vendor,money');
// 계좌 없음 → 막힘(누르면 처리창)
assert.equal(keys(issueChecklist(task('단순변심 환불'), L({ account_number: '' }))), 'requested,received,vendor,money!');
// 품절(돌려받을 물건 없음) → 돈 칸만
assert.equal(keys(issueChecklist(task('품절 환불', {}, false), L())), 'money');
// 카드취소 → 카드취소 요청·확인
assert.equal(keys(issueChecklist(task('불량 환불', {}, false), L({ method: '카드취소' }))), 'requested,received,cardRequested,cardDone');
// 교환 → 교환품 보냄
assert.equal(issueChecklist(task('불량 교환', { task_type: 'exchange' }, false), L({ kind: '교환', method: '교환재발송' })).at(-1).label, '교환품 보냄');
// 대표 아님·거절·삭제 기록 없음 → 빈 칸(예전 해결완료 버튼)
assert.equal(issueChecklist(task('불량 환불'), L(), { representative: false }).length, 0);
assert.equal(issueChecklist(task('불량 환불'), L({ stage: '거절·취소' })).length, 0);
assert.equal(issueChecklist(task('불량 환불'), null).length, 0);
// 예전에 해결완료 + 반납 전 → 진행 중에 남음 / 반납하면 완료
const resolved = task('불량 환불', { status: 'done', resolved_at: '2026-12-15' });
const doneLedger = L({ stage: '완료', done_at: '2026-12-15T10:00:00Z', return_received_on: '2026-12-14' });
assert.equal(keys(issueChecklist(resolved, doneLedger)), 'requested✓,received✓,vendor,money✓');
assert.equal(issueStillOpen(resolved, issueChecklist(resolved, doneLedger)), true);
assert.equal(issueStillOpen(resolved, issueChecklist(resolved, { ...doneLedger, vendor_returned_on: '2026-12-19' })), false);
assert.equal(issueStillOpen(task('기타'), []), true);

// 누르기 — 가짜 서버
const calls = [];
globalThis.window = { dispatchEvent() {} };
globalThis.Event = class { constructor(n) { this.n = n; } };
globalThis.fetch = async (url, init) => { const body = JSON.parse(init.body); calls.push([url, body]); return { ok: true, json: async () => ({ ok: true, item: body.id ? { ...body } : {} }) }; };
// 돈 칸 → mark_transferred, 다른 칸 남아서 완료 안 함
await toggleIssueCheck(task('불량 환불'), L(), 'money');
assert.deepEqual(calls.map((c) => c[1]), [{ id: 'L1', mark_transferred: true }]);
// 마지막 칸(업체 반납) → 기록 완료 + 이슈 완료
calls.length = 0;
await toggleIssueCheck(task('불량 환불'), L({ return_received_on: '2026-12-16', transferred_at: '2026-12-17T00:00:00Z' }), 'vendor');
assert.equal(calls.length, 3);
assert.ok(calls[0][1].vendor_returned_on);
assert.equal(calls[1][1].mark_done, true);
assert.equal(calls[1][1].mark_transferred, undefined);
assert.equal(calls[2][1].action, 'resolve');
// 예전에 해결완료한 건은 이슈 다시 완료 안 부름
calls.length = 0;
await toggleIssueCheck(resolved, doneLedger, 'vendor');
assert.equal(calls.length, 1);
// 돈 확인창에서 「아직이요」 → 아무것도 안 씀
calls.length = 0; confirmAnswer = false;
await toggleIssueCheck(task('불량 환불'), L(), 'money');
assert.equal(calls.length, 0);
// 체크된 날짜 칸 다시 누르면 지우기(확인 후)
confirmAnswer = true;
await toggleIssueCheck(task('불량 환불'), L({ return_requested_on: '2026-12-16' }), 'requested');
assert.deepEqual(calls[0][1], { id: 'L1', return_requested_on: null });
assert.equal(checklistLeft(issueChecklist(task('품절 환불', {}, false), L({ transferred_at: 'x' }))).length, 0);
console.log('ok test-issue-checklist');
