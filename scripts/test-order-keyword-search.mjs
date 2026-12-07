import assert from 'node:assert/strict';
import { orderMatchesKeyword } from '../lib/orderKeywordSearch.ts';
const o={orderNo:'RURU-MWAB12',nickname:'speed_쑨',name:'김순덕',phone:'010-1234-5678',recipientName:'박엄마',recipientPhone:'01099998888',items:[{productName:'PD-509 블랙',optionText:'M'}]};
for (const k of ['speed쑨','speed 쑨','김순덕','박엄마','01012345678','010-1234-5678','5678','9999','PD509','pd-509','프509','ruru-mwab12','mwab12','블랙'])
  assert.equal(orderMatchesKeyword(o,k),true,k);
for (const k of ['홍길동','PD-510','4321'])
  assert.equal(orderMatchesKeyword(o,k),false,k);
assert.equal(orderMatchesKeyword(o,''),true);
console.log('PASS order keyword search');
