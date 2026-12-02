-- [2026-12-03 01:01 사장님 「오늘 어그·뉴발란스9060 주문서 상품명 뒤 (💥루루언니 접수 후 구매 가능!) 삭제」]
-- 12/3 01:05 Claude 가 SQL Editor 에서 실행함(실행 완료 — 다시 돌리지 말 것). 결과: 백업 81 · 남은 0 · 이름 「뉴발란스9060」「어그(UGG) 디스케트 헤리티지」.
-- 바꾼 칸 = orders.product_name 글자만. 재고(product_id·color·size로 찾음)·입금 매칭(닉네임·금액)·결제 상태·포인트 무변경.
-- 상품(products 834·824) 이름은 그 전에 이미 괄호 글자 없음.
create table if not exists public.orders_backup_20261203_name_strip as
  select id, product_name, now() as backed_up_at from public.orders
  where product_name like '%(💥루루언니 접수 후 구매 가능!)%' and created_at >= '2026-12-02 00:00+09';
alter table public.orders_backup_20261203_name_strip enable row level security;
revoke all on public.orders_backup_20261203_name_strip from anon, authenticated;
update public.orders set product_name = btrim(replace(product_name, '(💥루루언니 접수 후 구매 가능!)', ''))
  where id in (select id from public.orders_backup_20261203_name_strip)
    and product_name like '%(💥루루언니 접수 후 구매 가능!)%';
-- 되돌리기(필요할 때만):
-- update public.orders o set product_name = b.product_name from public.orders_backup_20261203_name_strip b where o.id = b.id;
