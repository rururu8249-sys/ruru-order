-- [2026-12-10] 메모 · 할 일 (설계서: 작업기록/2026-12-10_메모_할일_통합검색_설계서.md)
--   ① 손님 없이 적는 메모(scope 'note') 허용  ② 「할 일이에요」 체크(is_todo) · 끝낸 시각(done_at) 칸 추가
--   추가만 한다. 기존 메모 12개·주문·금액·입금·정산·배송·포인트 무접촉.
alter table public.admin_memos add column if not exists is_todo boolean not null default false;
alter table public.admin_memos add column if not exists done_at timestamptz;

-- scope 검사: customer / order 에 note(손님 없음) 추가. 손님·주문 메모의 «붙일 대상 필수» 검사는 그대로.
alter table public.admin_memos drop constraint if exists admin_memos_scope_check;
alter table public.admin_memos add constraint admin_memos_scope_check check (scope in ('customer', 'order', 'note'));

create index if not exists admin_memos_todo_idx on public.admin_memos (created_at) where deleted_at is null and is_todo and done_at is null;

-- 잠금 재확인(손님 공개 키로 못 읽음)
revoke all on table public.admin_memos from anon, authenticated;

-- 확인
select
  (select count(*) from information_schema.columns where table_name='admin_memos' and column_name in ('is_todo','done_at')) as new_cols,
  (select pg_get_constraintdef(oid) from pg_constraint where conname='admin_memos_scope_check') as scope_check,
  (select count(*) from public.admin_memos) as rows_total;
