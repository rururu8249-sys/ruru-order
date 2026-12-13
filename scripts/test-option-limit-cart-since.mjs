// [2026-12-13 사장님 「수량 1 넣으면 그 순간부터 1개」] 입력 시각보다 먼저 담긴 장바구니는 세지 않는다 — 그래도 더 팔리진 않는지(PGlite 로 운영 SQL 그대로)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec(`create table products(id bigint primary key, product_note text);
create table orders(id serial, product_id bigint, product_name text, color text, size text, qty int, is_deleted boolean, is_test_order boolean, order_status text, order_manage_status text, admin_order_status_v2 text, created_at timestamptz default now());
create table cart_reservations(session_key text, customer_phone text, product_id text, product_name text, color text, size text, qty int, expires_at timestamptz, created_at timestamptz default now());
create role anon; create role authenticated;`);
const old=fs.readFileSync('supabase/sql/hotfix/option_limit_qty_20261114.sql','utf8');
await db.exec(old.slice(0,old.indexOf('do $patch$')));
const fifo=fs.readFileSync('supabase/sql/hotfix/option_limit_fifo_20261126.sql','utf8');
await db.exec(fifo.slice(0,fifo.indexOf('do $patch$')));
const rem=async(s,p='')=>(await db.query(`select public.ruru_option_limit_remaining(1,(select product_note::jsonb from products where id=1),'','블랙','M',$1,$2) r`,[s,p])).rows[0].r;
const order=async(w)=>db.query(`insert into orders(product_id,product_name,color,size,qty,order_manage_status,created_at) values(1,'x','블랙','M',1,'주문확인전',$1::timestamptz)`,[w]);
const hold=async(s,p,w)=>db.query(`insert into cart_reservations values($1,$2,'1','x','블랙','M',1,now()+interval '1 day',$3::timestamptz)`,[s,p,w]);
await db.query('insert into products values(1,$1)',[JSON.stringify({stock_variants:[{color:'블랙',size:'M',stock:0,limit_qty:1,limit_qty_at:'2026-12-12T23:00:00Z'}]})]);
// 사장님 상황: 며칠 전 담아 둔 손님 OLD 장바구니가 있는데, 오늘 11시에 수량 1 입력
await order('2026-12-10T10:00:00Z'); // 예전 판매(입력 전) — 원래도 안 셈
await hold('OLD','01000000001','2026-12-11T09:00:00Z');
assert.equal(await rem('NEW'),0,'패치 전: 예전 장바구니가 1개를 차지 → 새 손님 못 담음(사장님이 겪은 증상)');
const patch=fs.readFileSync('supabase/sql/hotfix/option_limit_cart_since_20261213.sql','utf8');
await db.exec(patch);
await db.exec(patch); // 두 번 돌려도 안전
assert.equal(await rem('NEW'),1,'패치 후: 입력한 순간부터 1개 → 새 손님 담기 가능');
await hold('NEW','01000000002','2026-12-12T23:05:00Z');
assert.equal(await rem('THIRD'),0,'입력 뒤 담긴 장바구니는 셈 → 세 번째 손님은 못 담음');
// 먼저 제출한 사람이 가져가고, 뒤에 낸 사람은 막힘(더 팔리지 않음)
await order('2026-12-12T23:06:00Z');
assert.ok(await rem('NEW','01000000002')>=0,'NEW 제출 통과');
await db.query(`delete from cart_reservations where session_key='NEW'`);
await order('2026-12-12T23:07:00Z');
assert.ok(await rem('OLD','01000000001')<0,'OLD 가 뒤에 내면 품절로 막힘 → 2개 안 팔림');
console.log('option-limit-cart-since OK');
