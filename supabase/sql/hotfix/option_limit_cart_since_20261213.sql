-- [2026-12-13 사장님 「수량 1 넣으면 그 순간부터 1개가 팔려야지 — 장바구니가 안 담김」]
-- 원인: 판매 가능 수량을 새로 적어도 «그 전에 담긴» 다른 손님 장바구니(최대 며칠 유지)가 그 1개를 차지 → 남은 0 → 아무도 못 담음.
-- 고침: 수량 입력 시각(limit_qty_at)보다 «먼저 담긴» 장바구니는 세지 않는다(주문은 원래도 입력 뒤 것만 셈).
--   그 예전 장바구니 손님은 장바구니가 그대로 남고, 먼저 주문서를 낸 사람이 가져감(뒤에 낸 사람은 제출 때 «품절»로 막힘 = 더 팔리지 않음).
-- 바꾸는 것: ruru_option_limit_remaining(8칸) 조건 한 줄 추가만. 금액·입금·주문 저장 무변경.
do $patch$
declare v_oid oid; v_def text; v_old text; v_n integer;
begin
  v_oid := 'public.ruru_option_limit_remaining(bigint,jsonb,text,text,text,text,text,timestamptz)'::regprocedure;
  v_def := pg_get_functiondef(v_oid);
  if position('r.created_at >= v_at' in v_def) > 0 then raise notice 'already applied'; return; end if;
  v_old := 'and (p_before is null or r.created_at < p_before)';
  v_n := (length(v_def)-length(replace(v_def,v_old,'')))/length(v_old);
  if v_n <> 1 then raise exception 'anchor count %', v_n; end if;
  v_def := replace(v_def, v_old, v_old || ' and (v_at is null or r.created_at >= v_at)');
  execute v_def;
end; $patch$;
-- 되돌리기: 위 줄의 « and (v_at is null or r.created_at >= v_at)» 부분을 지운 함수로 다시 create or replace
