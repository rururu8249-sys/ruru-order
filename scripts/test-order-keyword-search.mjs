import assert from 'node:assert/strict';
import { orderMatchesKeyword } from '../lib/orderKeywordSearch.ts';
const o={orderNo:'RURU-MWAB12',nickname:'speed_쑨',name:'김순덕',phone:'010-1234-5678',recipientName:'박엄마',recipientPhone:'01099998888',items:[{productName:'PD-509 블랙',optionText:'M'}]};
for (const k of ['speed쑨','speed 쑨','김순덕','박엄마','01012345678','010-1234-5678','5678','9999','PD509','pd-509','프509','ruru-mwab12','mwab12','블랙'])
  assert.equal(orderMatchesKeyword(o,k),true,k);
for (const k of ['홍길동','PD-510','4321','pd50'])
  assert.equal(orderMatchesKeyword(o,k),false,k);
assert.equal(orderMatchesKeyword(o,''),true);
assert.equal(orderMatchesKeyword({...o,items:[{productName:'BB-580 블랙'}]},'bb58'),false,'BB-580 은 bb58 아님');
assert.equal(orderMatchesKeyword({...o,items:[{productName:'BB-58 블랙'}]},'버58'),true);
console.log('PASS order keyword search');
