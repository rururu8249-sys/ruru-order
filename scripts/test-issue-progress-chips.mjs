// [2026-12-13] 고객이슈 목록 「처리」 칩 — 한 단계(done)·아직 안 한 일(next)·끝(result)
import { issueProgressChips } from "../lib/refundLedger.ts";
const t = (x) => x.map((c) => `${c.tone}:${c.text}`).join(" | ");
let n = 0;
const eq = (a, b, m) => { if (a !== b) { console.error("❌", m, "\n  got:", a, "\n  exp:", b); process.exit(1); } n++; };
eq(t(issueProgressChips({ kind: "교환", return_requested_on: "2026-12-09", return_received_on: "2026-12-10", vendor_returned_on: "2026-12-11", exchange_option: "블랙/L → 블랙/XL" }, "")),
  "done:회수 신청 12/9 | done:도착 12/10 | done:업체 반납 12/11 | next:교환품 출고 전 · 블랙/L → 블랙/XL", "반납했지만 출고 전");
eq(t(issueProgressChips({ kind: "교환", return_received_on: "2026-12-10", done_at: "2026-12-10T05:00:00Z" }, "")), "done:도착 12/10 | result:재발송 12/10", "교환 끝");
eq(t(issueProgressChips({ kind: "반품", method: "계좌이체", amount_final: 364000, return_requested_on: "2026-12-03", return_received_on: "2026-12-09", done_at: "2026-12-11T02:00:00Z", account_last4: "4686" }, "토스뱅크")),
  "done:회수 신청 12/3 | done:도착 12/9 | result:364,000원 보냄 12/11 · 토스뱅크 ****4686", "환불 끝");
eq(t(issueProgressChips({ kind: "반품", method: "계좌이체", amount_final: 69000 }, "")), "next:69,000원 · 계좌 입력 전", "계좌 없음");
eq(t(issueProgressChips({ kind: "반품", method: "계좌이체", amount_final: 69000, account_number: "46130204112708", account_holder: "홍채윤" }, "국민은행")), "next:69,000원 보내기 전 · 국민은행 46130204112708 홍채윤", "계좌 있음");
eq(t(issueProgressChips({ kind: "반품", method: "계좌이체", amount_final: 69000 }, "", { pendingButton: true })), "next:69,000원 · 계좌 입력 전", "버튼 있어도 남은 돈·계좌는 보임");
eq(t(issueProgressChips({ kind: "반품", method: "없음" }, "", { pendingButton: true })), "", "버튼 있으면 「해결완료만 남음」은 숨김");
eq(t(issueProgressChips({ kind: "반품", method: "계좌이체", amount_final: 69000, transferred_at: "2026-12-10T01:00:00Z" }, "")), "next:69,000원 보냄 · 해결완료만 남음", "보냈는데 해결 전");
console.log(`✅ issue-progress-chips ${n}건 통과`);
