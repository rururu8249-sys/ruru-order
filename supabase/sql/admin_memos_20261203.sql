-- [2026-12-03] 관리자 메모(손님 메모 · 주문 메모) — 관리자만 읽고 쓴다.
--   왜 새 표인가: orders·customers 는 손님용 공개 키(anon)로 읽기가 열려 있어서
--   거기에 적은 관리자 메모는 손님도 볼 수 있다. → 잠긴 새 표 + 서버 전용 주소(/api/admin-live/admin-memos).
--   추가만 한다. 주문·금액·입금·정산·배송·포인트 무접촉.
create table if not exists public.admin_memos (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  scope text not null check (scope in ('customer', 'order')),
  kakao_id text,
  customer_phone text,
  nickname text,
  order_group_id text,
  order_lookup_code text,
  body text not null check (char_length(body) between 1 and 500),
  created_by text,
  deleted_at timestamptz,
  check (scope <> 'customer' or kakao_id is not null or customer_phone is not null),
  check (scope <> 'order' or order_group_id is not null or order_lookup_code is not null)
);
create index if not exists admin_memos_kakao_idx on public.admin_memos (kakao_id) where deleted_at is null;
create index if not exists admin_memos_phone_idx on public.admin_memos (customer_phone) where deleted_at is null;
create index if not exists admin_memos_group_idx on public.admin_memos (order_group_id) where deleted_at is null;
create index if not exists admin_memos_code_idx on public.admin_memos (order_lookup_code) where deleted_at is null;
alter table public.admin_memos enable row level security;
revoke all on table public.admin_memos from anon, authenticated;
revoke all on sequence public.admin_memos_id_seq from anon, authenticated;
