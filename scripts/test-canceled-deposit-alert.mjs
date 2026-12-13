import assert from 'node:assert/strict';
import { findCanceledOrderCandidates, nameLooksSame } from '../lib/canceledDepositAlert.ts';
const g=(o)=>({groupId:'G',orderNo:'R',nickname:'speed_쑨',name:'김순덕',createdAt:'2026-12-01T02:33:00Z',amount:79000,...o});
const d=(o)=>({id:1,name:'speed쑨',amount:79000,at:'2026-12-01T02:38:00Z',...o});
assert.equal(nameLooksSame('speed쑨','speed_쑨','김순덕'),true);
assert.equal(nameLooksSame('A','abc',''),false);
let r=findCanceledOrderCandidates([d()],[g()]); assert.equal(r.length,1); assert.equal(r[0].candidates[0].why,'금액·이름');
r=findCanceledOrderCandidates([d({name:'루이브',amount:59000})],[g({nickname:'로떼',name:'정부경',amount:59000})]); assert.equal(r.length,0,'금액만 같으면 안 뜸');
r=findCanceledOrderCandidates([d({name:'김미지',amount:20000})],[g({nickname:'김미지',name:'김미지',amount:85000})]); assert.equal(r.length,0,'이름만 같으면 안 뜸');
r=findCanceledOrderCandidates([d({at:'2026-11-30T00:00:00Z'})],[g()]); assert.equal(r.length,0,'입금이 주문보다 먼저면 안 뜸');
r=findCanceledOrderCandidates([d({at:'2026-12-03T03:00:00Z'})],[g()]); assert.equal(r.length,0,'2일 지나면 안 뜸');
r=findCanceledOrderCandidates([d({at:'2026-12-02T20:00:00Z'})],[g()]); assert.equal(r.length,1,'2일 안이면 뜸');
r=findCanceledOrderCandidates([d({amount:1})],[g({amount:1})]); assert.equal(r.length,0,'1원 인증 제외');
// 실데이터 12/13: ssun옐정선화 39,000 — 취소한 정다겸·김은지(39,000)는 이름이 달라 안 뜸, ssun 미입금 주문이 살아 있음
const dep={id:4329,name:'ssun옐정선화',amount:39000,at:'2026-12-13T13:08:47Z'};
const canceled=[g({nickname:'mini37hi',name:'정다겸',amount:39000,createdAt:'2026-12-13T12:10:31Z'}),g({nickname:'김은지-',name:'김은지',amount:39000,createdAt:'2026-12-13T11:27:56Z'})];
r=findCanceledOrderCandidates([dep],canceled); assert.equal(r.length,0,'ssun 은 엉뚱한 취소 손님 안 뜸');
// 같은 손님이 취소 후 다시 주문(같은 금액, 미입금) → 새 주문 입금이니 알림 안 함
r=findCanceledOrderCandidates([d()],[g()],2,[g({groupId:'G2',createdAt:'2026-12-01T02:36:00Z'})]); assert.equal(r.length,0,'살아 있는 같은 주문 있으면 안 뜸');
console.log('PASS canceled deposit alert 11');
