-- 2026-12-08 사장님: 구독 캡처 인증 대신 주문서 제출 창에서 「구독했어요 / 안 했어요」로 묻기.
--   같은 방송(쇼핑몰 모드면 같은 날·관리자 합배송 시간)에서 「안 했어요」로 배송비를 낸 손님이
--   다음 주문서에서 「구독했어요」를 누르면, 앞 주문서 배송비만큼 이번 주문서에서 뺀다(배송비 칸 −금액).
-- 이 SQL 은 «새 칸·새 표»만 만든다(기존 데이터·기존 함수·주문 제출 RPC 무변경).
--   실행 전에는 돌려주기 기능만 꺼진 상태(서버가 표를 못 읽으면 0원 = 예전처럼 배송비 그대로).

-- ① 돌려받은 주문서 표시(관리자 화면용). 금액 자체는 배송비 칸(−금액)에 들어 있음.
alter table public.orders add column if not exists subscribe_ship_credit_amount integer;
alter table public.orders add column if not exists subscribe_ship_credit_from text;   -- 앞 주문서 order_group_id(여러 개면 쉼표)
alter table public.orders add column if not exists subscribe_ship_credited_to text;   -- (앞 주문서 쪽) 돌려준 주문서 order_group_id

-- ② 같은 앞 주문서 배송비를 두 번 돌려주지 않게 — 앞 주문서 하나당 한 줄(기본 키)
create table if not exists public.subscribe_ship_credits (
  source_order_group_id text primary key,
  credited_order_group_id text not null,
  kakao_id text not null,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index if not exists subscribe_ship_credits_credited_idx on public.subscribe_ship_credits (credited_order_group_id);
alter table public.subscribe_ship_credits enable row level security;  -- 정책 없음 = 손님 브라우저는 못 읽고 못 씀(서버만)

-- 확인: 세 칸 + 표가 보이면 성공
select
  (select count(*) from information_schema.columns where table_schema='public' and table_name='orders'
     and column_name in ('subscribe_ship_credit_amount','subscribe_ship_credit_from','subscribe_ship_credited_to')) as order_columns_3,
  (select count(*) from public.subscribe_ship_credits) as credits_rows;
