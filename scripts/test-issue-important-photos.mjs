// [2026-12-14] 고객이슈 중요 표시·첨부 사진·교환 «바꿀 상품» 여러 줄 — 순수 함수 시험
import assert from 'node:assert/strict';
import {createUiLoader} from './admin-ui-test-loader.mjs';
const load = createUiLoader();
const { exchangeMain, exchangeNote } = load('lib/exchangeOptionText.ts');
const { isImportantPriority, nextPriority, issuePhotoList } = load('lib/issueTaskPatch.ts');
const { exchangeMarksFromLedgers } = load('lib/exchangeMarks.ts');
const { issueProgressChips } = load('lib/refundLedger.ts');

// 교환 여러 줄: 첫 줄 = 바꿀 상품, 나머지 = 메모. 예전 한 줄은 그대로.
const v = '뉴발란스9060 아이초코/240 → 아이초코/235\n반품 들어오면 용석이네 반납\n\n교환건 선출고 12/14';
assert.equal(exchangeMain(v), '뉴발란스9060 아이초코/240 → 아이초코/235');
assert.equal(exchangeNote(v), '반품 들어오면 용석이네 반납\n\n교환건 선출고 12/14');
assert.equal(exchangeMain('블랙/L → 블랙/M'), '블랙/L → 블랙/M');
assert.equal(exchangeNote('블랙/L → 블랙/M'), '');
assert.equal(exchangeMain('\n  \nA → B\r\nmemo'), 'A → B');
assert.equal(exchangeNote('\n  \nA → B\r\nmemo'), 'memo');
assert.equal(exchangeMain(null), ''); assert.equal(exchangeNote(undefined), '');

// 송장·물건챙기기 표식은 첫 줄만
const L = { kind: '교환', stage: '접수', exchange_option: v, product_snapshot: [{ lineId: '7' }] };
assert.equal(exchangeMarksFromLedgers([L]).get('7'), '교환: 뉴발란스9060 아이초코/240 → 아이초코/235');
// 목록 칩도 첫 줄만
const chips = issueProgressChips({ kind: '교환', stage: '접수', exchange_option: v }, '');
assert.ok(chips.some((c) => c.text === '교환품 출고 전 · 뉴발란스9060 아이초코/240 → 아이초코/235'), JSON.stringify(chips));

// 중요 표시
assert.equal(isImportantPriority('high'), true); assert.equal(isImportantPriority('urgent'), true);
assert.equal(isImportantPriority('normal'), false); assert.equal(isImportantPriority(null), false);
assert.equal(nextPriority('normal', undefined), 'normal');
assert.equal(nextPriority('low', undefined), 'low');
assert.equal(nextPriority(null, undefined), 'normal');
assert.equal(nextPriority('normal', true), 'high');
assert.equal(nextPriority('urgent', true), 'urgent');
assert.equal(nextPriority('high', false), 'normal');
assert.equal(nextPriority('low', false), 'low');

// 사진: https 만, 중복 제거, 10장까지
const many = Array.from({ length: 13 }, (_, i) => `https://x.supabase.co/a/${i}.jpg`);
assert.equal(issuePhotoList(many).length, 10);
assert.deepEqual(issuePhotoList(['https://a/1.jpg', 'https://a/1.jpg', 'http://a/2.jpg', 'javascript:alert(1)', '', null, 'https://a/b c.jpg']), ['https://a/1.jpg']);
assert.deepEqual(issuePhotoList('nope'), []);
console.log('ok test-issue-important-photos');
