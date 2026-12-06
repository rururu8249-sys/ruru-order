import assert from 'node:assert/strict';
import {createUiLoader} from './admin-ui-test-loader.mjs';
const A=createUiLoader()('lib/chatAvatarInitial.ts');
assert.equal(A.avatarInitial('루루'),'루');
assert.equal(A.avatarInitial('[테스트]송이'),'송');
assert.equal(A.avatarInitial('  🌸봄이'),'봄');
assert.equal(A.avatarInitial('momo'),'M');
assert.equal(A.avatarInitial(''),'?');
// [2026-12-07 A 차분한 진한색] 같은 색상·가라앉힌 배경 + 흰 글씨
const c=A.avatarColors('루루','#74C0FC');assert.equal(c.bg,'#326185');assert.equal(c.fg,'#FFFFFF');
assert.equal(A.mutedOf('#888888'),'#5C5C5C','회색은 회색 그대로');
assert.equal(A.avatarColors('[테스트]송이').bg,A.avatarColors('송이').bg,'테스트 표시 붙어도 같은 색');
console.log('PASS chat avatar initial: 첫 글자 하나·[테스트]/이모지 건너뜀·본인 색 배경+진한 글씨');
