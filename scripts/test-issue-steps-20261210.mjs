// [2026-12-10 사장님 「카드취소 요청했는지·반품 신청·도착·업체 반납 헷갈려」] 고객이슈 단계 시뮬레이션
//   품절·주문취소·재고없음 = 회수 단계 건너뜀 / 업체 반납 체크면 도착 뒤 반납 / 카드면 요청 → 확인. 기록 날짜만, 돈 무접촉.
import assert from 'node:assert/strict';
import { createUiLoader } from './admin-ui-test-loader.mjs';
const load = createUiLoader({ '@/lib/adminToast': { showAdminToast() {} }, './adminToast': { showAdminToast() {} }, './adminConfirm': { showAdminConfirm: async () => true } });
const { issueNextStep, ISSUE_STEP_LABEL } = load('lib/issueActions.ts');
const { buildTodoItems } = load('lib/adminTodo.ts');
const task = (memo, type = 'refund', vendor) => ({ id: 't1', status: 'open', task_type: type, body: `주문번호: RURU-1\n대상상품: 니트(블랙/M)×1\n\n${memo}`, raw_payload: { issue_types: [type], ...(vendor ? { vendor_return: vendor } : {}) }, created_at: '2026-12-05T10:00:00+09:00', title: '[고객이슈] 손님' });
const L = (o = {}) => ({ id: 'L1', admin_task_id: 't1', order_lookup_code: 'RURU-1', stage: '접수', method: '계좌이체', ...o });
const run = (t, steps) => { let l = L(steps.method ? { method: steps.method } : {}); const seen = []; for (let i = 0; i < 8; i++) { const s = issueNextStep(t, l, { representative: true }); if (!s) break; seen.push(s);
  l = { ...l, ...(s === 'requested' ? { return_requested_on: '2026-12-06' } : s === 'received' ? { return_received_on: '2026-12-07' } : s === 'vendor' ? { vendor_returned_on: '2026-12-08' } : s === 'cardRequested' ? { card_cancel_requested_on: '2026-12-08' } : { card_cancel_done_on: '2026-12-09' }) }; } return seen; };

// 1) 품절 환불(무통장) — 물건 안 나감 → 기록 단계 없음(바로 돈 보내기)
assert.deepEqual(run(task('품절 상품 환불'), {}), []);
// 2) 품절 환불(카드) — 회수 없이 카드취소 요청 → 확인
assert.deepEqual(run(task('품절 상품 환불'), { method: '카드취소' }), ['cardRequested', 'cardDone']);
// 3) 불량 환불(무통장) — 회수 → 도착
assert.deepEqual(run(task('상품불량 환불'), {}), ['requested', 'received']);
// 4) 단순변심 환불(카드) + 업체 반납 — 회수 → 도착 → 업체 반납 → 카드취소 요청 → 확인
assert.deepEqual(run(task('단순변심 환불', 'refund', { needed: true, name: '용석이네' }), { method: '카드취소' }), ['requested', 'received', 'vendor', 'cardRequested', 'cardDone']);
// 5) 교환 단순변심 + 업체 반납 — 회수 → 도착 → 업체 반납 (그다음 교환품 보내기는 할 일 «주문 옮기기»)
assert.deepEqual(run(task('단순변심 교환', 'exchange', { needed: true, name: '' }), {}), ['requested', 'received', 'vendor']);
// 6) 재고 없어 다른 상품 교환 — 물건 안 나감 → 회수 없음
assert.deepEqual(run(task('재고 없음 다른 상품 교환', 'exchange'), {}), []);
// 7) 주문취소(챙기기 전) — 회수 없음
assert.deepEqual(run(task('주문 취소 환불'), {}), []);
// 8) 완료·해결 → 없음 / 무통장 돈 보낸 뒤(transferred_at) → 없음
assert.equal(issueNextStep(task('상품불량 환불'), L({ stage: '완료', done_at: 'x' }), { representative: true }), null);
assert.equal(issueNextStep(task('상품불량 환불'), L({ transferred_at: 'x' }), { representative: true }), null);
assert.equal(ISSUE_STEP_LABEL.cardRequested, '카드취소 요청했어요');

// 할 일 문장 — 카드취소·업체 반납이 할 일에 뜬다
const items = (t, l) => buildTodoItems({ tasks: [t], ledgers: [l], memos: [], aiMemos: [], now: Date.parse('2026-12-10T12:00:00+09:00') });
let it = items(task('단순변심 환불', 'refund', { needed: true, name: '' }), L({ return_requested_on: '2026-12-06', return_received_on: '2026-12-07' }))[0];
assert.equal(it.question, '업체에 반납했나요?'); assert.equal(it.actionLabel, '업체 반납했어요'); assert.equal(it.action, 'vendor');
it = items(task('품절 상품 환불'), L({ method: '카드취소' }))[0];
assert.equal(it.question, 'PG사에 카드취소 요청했나요?'); assert.equal(it.action, 'cardRequested');
it = items(task('품절 상품 환불'), L({ method: '카드취소', card_cancel_requested_on: '2026-12-08' }))[0];
assert.equal(it.question, '카드취소 됐나요?');
it = items(task('품절 상품 환불'), L({ method: '카드취소', card_cancel_requested_on: '2026-12-08', card_cancel_done_on: '2026-12-09' }))[0];
assert.equal(it.action, 'resolve', '카드취소 확인 뒤엔 해결완료만');
it = items(task('품절 상품 환불'), L({}))[0];
assert.equal(it.question, '돈 보냈나요?', '무통장 품절 환불은 바로 돈 보내기');
it = items(task('재고 없음 다른 상품 교환', 'exchange'), L({}))[0];
assert.equal(it.question, '교환품 보냈나요?', '재고 없어 다른 상품 교환은 회수 없이 바로 보내기');
// 예전 기록(새 칸 없음)도 깨지지 않음 — 불량 환불 도착 뒤 = 돈 보내기
it = items(task('상품불량 환불'), L({ return_requested_on: '2026-12-06', return_received_on: '2026-12-07' }))[0];
assert.equal(it.question, '돈 보냈나요?');
console.log('test-issue-steps-20261210: ok');
