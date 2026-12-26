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
assert.deepEqual(newYearScene(flip - 1), { phase: 'eve', year: 2027, sheep: true, message: '올해도 함께해 주셔서 고맙습니다' });
assert.deepEqual(newYearScene(flip), { phase: 'new', year: 2027, sheep: true, message: '새해 복 많이 받으세요' });
assert.equal(msToNextNewYear(flip - 5000), 5000);
// 내년에 다시 켜도 양 그림은 안 나옴(2028 = 원숭이띠)
assert.equal(newYearScene(Date.parse('2027-12-27T12:00:00+09:00')).year, 2028);
assert.equal(newYearScene(Date.parse('2027-12-27T12:00:00+09:00')).sheep, false);
console.log('customer theme passed');
// [2026-12-27] 방송 화면 — 남은 날·0시 전 10초·첫 해 30초
import { newYearCountdownText, newYearLiveMoment, newYearLiveWaitMs } from '../lib/newYearTheme.ts';
const say = (t) => newYearLiveMoment(Date.parse(t));
assert.deepEqual(say('2026-12-27T20:00:00+09:00'), { kind: 'calm', mark: 'D-5' });
assert.equal(say('2026-12-27T00:00:30+09:00').mark, 'D-5');
assert.equal(say('2026-12-30T23:59:00+09:00').mark, 'D-2');
assert.equal(say('2026-12-31T00:00:00+09:00').mark, '24시간');
assert.equal(say('2026-12-31T21:30:00+09:00').mark, '3시간');
assert.equal(say('2026-12-31T23:18:00+09:00').mark, '42분');
assert.deepEqual(newYearLiveMoment(flip - 10000), { kind: 'count', mark: '10' });
assert.equal(newYearLiveMoment(flip - 1).mark, '1');
assert.deepEqual(newYearLiveMoment(flip), { kind: 'first', mark: '' });
assert.deepEqual(newYearLiveMoment(flip + 30000), { kind: 'calm', mark: '' });
// 무엇까지 남았는지 늘 같이 적힘
assert.equal(newYearCountdownText(Date.parse('2026-12-27T20:00:00+09:00')), '2027년 새해까지 D-5');
assert.equal(newYearCountdownText(flip - 3000), '2027년 새해까지 3초');
assert.equal(newYearCountdownText(flip), '2027년 새해 복 많이 받으세요');
// 실제 타이머처럼 12/31 저녁부터 돌려 보기: 10→1 을 하나도 안 빠뜨리고, 0시 1초 안에 첫 해, 헛돌지 않음
{
  let t = Date.parse('2026-12-31T22:00:07+09:00'), steps = 0, firstAt = 0; const counts = [];
  while (t < flip + 120000) {
    const m = newYearLiveMoment(t);
    if (m.kind === 'count') counts.push(Number(m.mark));
    if (m.kind === 'first' && !firstAt) firstAt = t;
    const w = newYearLiveWaitMs(t); assert.ok(w >= 20 && w <= 60000, String(w)); t += w; steps++;
  }
  assert.deepEqual(counts.filter((n, i) => n !== counts[i - 1]), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.ok(firstAt >= flip && firstAt < flip + 1000);
  assert.ok(steps < 150, String(steps));
}
console.log('new year horizon passed');
