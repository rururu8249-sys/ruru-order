// [2026-11-29] 다시보기 위젯 누름 — «보인 상품 기록» 합치기·찾기
import assert from 'node:assert/strict';
import { mergeDisplayLog, parseDisplayLog, displayAt } from '../lib/widgetDisplayLog.ts';
const T = 1795890000000;
let log = mergeDisplayLog([], [[T, '824', ''], [T + 5000, '829', ''], [T + 5000, '829', ''], [T + 10000, '830', '']]);
assert.equal(log.length, 3, '같은 상품 이어지면 하나');
log = mergeDisplayLog(log, [[T + 2000, '824', ''], [T + 15000, '830', ''], ['x', '1', ''], [T + 20000, 'a'.repeat(50), '']]);
assert.equal(log.length, 3, '이어지는 같은 상품·잘못된 줄 버림');
assert.deepEqual(parseDisplayLog(JSON.stringify(log)), log, '저장 왕복');
assert.equal(displayAt(log, T - 1000), null, '기록 전');
assert.deepEqual(displayAt(log, T + 1000), { productId: '824', detailName: '' }, '첫 상품(앞 경계 없음)');
assert.equal(displayAt(log, T + 4200), null, '다음 상품 바뀌기 직전은 모름');
assert.equal(displayAt(log, T + 5800), null, '바뀐 직후는 모름');
assert.deepEqual(displayAt(log, T + 7600), { productId: '829', detailName: '' }, '가운데는 그 상품');
assert.deepEqual(displayAt(log, T + 60000), { productId: '830', detailName: '' }, '마지막 상품이 계속');
assert.equal(displayAt(log, T + 4 * 3600_000), null, '너무 오래 지나면 모름');
const off = mergeDisplayLog(log, [[T + 70000, '', '']]);
assert.equal(displayAt(off, T + 80000), null, '카드 없음');
console.log('widget-display-log 통과');
