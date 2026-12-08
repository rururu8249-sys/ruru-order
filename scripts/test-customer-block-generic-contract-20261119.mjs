import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8');
const api=read('app/api/customer-block-check/route.ts');
const ui=read('components/customer/CustomerAccessBlockGuard.tsx');
const lib=read('lib/customerBlockPublic.ts');
assert.match(api,/visibleDetails=details\?\.kind==='deal_break'\?details:null/,'do not return any non-deal private details');
assert.match(api,/reason:visibleDetails\?\.category\|\|''/,'non-deal API reason must be empty');
assert.match(api,/details:visibleDetails/);
// [2026-12-08] 차단 화면 = 모든 차단 회원에게 똑같은 «사이트에 연결할 수 없음» 오류 모양(사유·날짜·금액 안 보임)
assert.match(ui,/사이트에 연결할 수 없음/);
assert.match(ui,/ERR_CONNECTION_TIMED_OUT/);
assert.doesNotMatch(ui.slice(ui.indexOf('return (')),/이용이 제한|거래파기|차단 등록/,'block wording never rendered');
assert.doesNotMatch(ui,/\{d\?\.category/,'never render internal category directly');
assert.doesNotMatch(ui,/\bd\.memo\b/,'private memo never rendered');
assert.doesNotMatch(ui,/자동\s*(차단|제한)/,'all blocks are manual');
assert.match(ui,/ShopContactLink/,'keep configured Kakao inquiry');
assert.match(lib,/if\(kind!=='deal_break'\)return \{kind:'other',category:GENERIC_CATEGORY,dealDate:'',registeredDate:'',items:\[\],totalAmount:null,moreItems:0\}/);
console.log('PASS: public API and UI present identical generic notice to ALL non-deal blocks');
