import assert from 'node:assert/strict';
import { parseCustomerTheme, resolveCustomerThemeAttr } from '../lib/customerTheme.ts';
assert.equal(parseCustomerTheme(null), 'basic');
assert.equal(parseCustomerTheme(' winter '), 'winter');
assert.equal(parseCustomerTheme('xx'), 'basic');
// 직접 고른 적 없는 손님 = 설정 따라감
assert.equal(resolveCustomerThemeAttr('basic', false, true, false), 'b');
assert.equal(resolveCustomerThemeAttr('winter', false, true, false), 'winter');
// ?preview 로 직접 고른 브라우저는 그 값
assert.equal(resolveCustomerThemeAttr('basic', true, false, true), 'winter');
assert.equal(resolveCustomerThemeAttr('winter', true, true, false), 'b');
assert.equal(resolveCustomerThemeAttr('winter', true, false, false), '');
// [2026-12-27] 새해 테마 추가 — 겨울·기본 결과는 위 그대로
import { newYearScene, msToNextNewYear } from '../lib/newYearTheme.ts';
import { resolveCustomerUiPreview } from '../lib/customerUiSwitch.ts';
assert.equal(parseCustomerTheme('newyear'), 'newyear');
assert.equal(resolveCustomerThemeAttr('newyear', false, true, false, false), 'newyear');
assert.equal(resolveCustomerThemeAttr('winter', true, false, false, true), 'newyear');
assert.equal(resolveCustomerThemeAttr('newyear', true, false, true, false), 'winter');
for (const s of ['tb', 'tc', 'td']) for (const w of ['tb', 'tc', 'td']) assert.equal(resolveCustomerUiPreview(w, '1', s, false).v2, s === w, `${w}→${s}`);
assert.equal(resolveCustomerUiPreview('notheme', '1', 'td', false).v2, false);
// 한국 시간 1월 1일 0시 정각에 연말 → 새해
const flip = Date.parse('2027-01-01T00:00:00+09:00');
assert.deepEqual(newYearScene(flip - 1), { phase: 'eve', year: 2027, sheep: true, message: '2026년, 함께해 주셔서 고맙습니다' });
assert.deepEqual(newYearScene(flip), { phase: 'new', year: 2027, sheep: true, message: '새해 복 많이 받으세요' });
assert.equal(msToNextNewYear(flip - 5000), 5000);
// 내년에 다시 켜도 양 그림은 안 나옴(2028 = 원숭이띠)
assert.equal(newYearScene(Date.parse('2027-12-27T12:00:00+09:00')).year, 2028);
assert.equal(newYearScene(Date.parse('2027-12-27T12:00:00+09:00')).sheep, false);
console.log('customer theme passed');
