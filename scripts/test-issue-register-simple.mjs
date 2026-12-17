// [2026-12-03 고객이슈 재설계 2단계] 등록 창 단순화 — 화면만 바뀌고 돈 계산·저장 경로는 그대로인지 소스로 확인
import assert from 'node:assert/strict';
import fs from 'node:fs';
const panel = fs.readFileSync('components/admin-live/AdminLiveRefundLedgerPanel.tsx', 'utf8');
assert.match(panel, /createMode \? ISSUE_KINDS\.filter\(\(k\) => k !== "ship"\) : ISSUE_KINDS/, '새 등록 유형은 환불·교환·기타');
assert.match(panel, /\{!isExchange && createMode \? accountQuick : !isExchange \? \(/, '등록 땐 환불 금액·방법 숨김, 계좌 칸만(2026-12-13)');
assert.match(panel, /createMode && !isExchange && !isCardOrder && method === "계좌이체"/, '등록 계좌 칸은 무통장 환불만');
assert.match(panel, /\{!isEtc && !createMode && !memoNoReturn\(issueMemo\) \? \(/, '등록 땐 반품 날짜 숨김');
assert.match(panel, /createMode && !isExchange && earnedPoints > 0/, '포인트 회수 안내는 그대로');
assert.match(panel, /function visiblePresets\(kind: IssueKind, _current: string\) \{\n  return ISSUE_MEMO_PRESETS\[kind\] \|\| \[\];/, '[2026-12-10] 사유 칩 전부(환불 5·교환 4)');
assert.match(panel, /업체에 반납해야 해요/, '[2026-12-10] 업체 반납 체크');
assert.match(panel, /label === "기타" \? "직접입력"/, '기타 칩 이름 = 직접입력');
// 저장 경로 무변경: 등록은 onCreateIssue(order-return) → doPatch(refund-ledger)
assert.match(panel, /const created = await onCreateIssue\?\.\(\{ issueType: effType, memo: issueMemo, selectedRowIds: ids, rowQty \}\)/); // [2026-12-17] 줄마다 환불/교환 → 실제 유형(effType)
assert.match(panel, /const okLedger = await doPatch\(\{ admin_task_id: created\.taskId \}\)/);
const reg = fs.readFileSync('components/admin-live/IssueRegisterModal.tsx', 'utf8');
assert.ok(!/chatgpt\.com/.test(reg), 'ChatGPT 상자 삭제');
assert.ok(!/우선순위:/.test(reg), '우선순위 칸 삭제');
assert.match(reg, /const reasonLabelsFor = \(mode: "refund" \| "exchange" \| "etc"\) => ISSUE_MEMO_PRESETS\[mode\]/, '[2026-12-10] 등록 창도 처리창과 같은 칩');
const presets = fs.readFileSync('lib/refundLedger.ts', 'utf8');
assert.match(presets, /label: "불량·오배송", memo: "상품불량 환불", reason: "상품문제"/, '불량·오배송 = 반품비 0 판정 그대로(메모 첫머리 예전 그대로)');
console.log('test-issue-register-simple OK');
// [3단계] 목록 — 진행 중/완료 탭, 정렬 기본값, 경과일 7일 빨강
const rail = fs.readFileSync('components/admin-live/AdminLiveCustomerIssueRail.tsx', 'utf8') + fs.readFileSync('lib/issueActions.ts', 'utf8'); // [2026-12-08] 단계 기록 규칙은 lib/issueActions
assert.match(rail, /\["open", "진행 중", openCount\]/);
assert.match(rail, /\["resolved", "완료", resolvedCount\]/);
assert.match(rail, /sortMode \|\| \(activeTab === "open" \|\| activeTab === "vendor" \? "oldest" : "newest"\)/, '진행 중=오래된 순 기본');
assert.match(rail, /const ISSUE_LATE_DAYS = 7;/);
assert.match(rail, /\{!done && !deleted \? \(\(\) => \{/, '경과일은 진행 중만');
console.log('test-issue-list OK');
// [4단계] 단계 버튼 — 날짜·단계만 PATCH(금액 필드 없음), 회수 없는 환불엔 안 보임
assert.match(rail, /\? \{ id: ledgerId, stage: "회수 대기", return_requested_on: today \}/);
assert.match(rail, /\? \{ id: ledgerId, stage: "도착·검수", return_received_on: today \}/);
assert.match(rail, /\{ id: ledgerId, card_cancel_requested_on: today \}/, "[2026-12-10] 카드취소 요청 = 날짜만");
assert.match(rail, /\{ id: ledgerId, vendor_returned_on: today \}/, "[2026-12-10] 업체 반납 = 날짜만");
assert.ok(!/stage: "회수 대기"[^}]*amount/.test(rail), '단계 버튼은 금액을 안 보냄');
assert.match(rail, /품절\|재고\\s\?없\|주문\\s\?취소\|챙기기 전/, "[2026-12-10] 재고 없음 교환도 회수 건너뜀");
assert.match(rail, /clean\(ledger(Info)?\.transferred_at\) && clean\(ledger\.method\) !== "카드취소"\) return vendorLeft \? "vendor" : null/, '보낸 기록엔 단계 버튼 없음');
const ledgerRoute = fs.readFileSync('app/api/admin-live/refund-ledger/route.ts', 'utf8');
assert.match(ledgerRoute, /if \(!partial \|\| body\.amount_base !== undefined \|\| body\.adjustments !== undefined\)/, 'PATCH 는 금액 안 보내면 금액 유지');
console.log('test-issue-steps OK');
