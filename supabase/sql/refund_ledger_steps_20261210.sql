-- [2026-12-10 사장님 「카드취소 요청했는지 · 업체 반납해야 하는지」] 환불·교환 기록에 날짜 칸 3개 추가(추가만 — 기존 값·금액·포인트 무접촉).
--   card_cancel_requested_on = PG사에 카드취소 요청한 날 / card_cancel_done_on = 카드취소 확인한 날 / vendor_returned_on = 업체에 반납한 날
--   «업체에 반납해야 해요» 체크는 고객이슈(admin_tasks.raw_payload.vendor_return)에 저장 — 표 변경 없음.
alter table public.refund_ledger add column if not exists card_cancel_requested_on date;
alter table public.refund_ledger add column if not exists card_cancel_done_on date;
alter table public.refund_ledger add column if not exists vendor_returned_on date;
-- 확인: 3줄 나오면 성공
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'refund_ledger'
   and column_name in ('card_cancel_requested_on', 'card_cancel_done_on', 'vendor_returned_on');
