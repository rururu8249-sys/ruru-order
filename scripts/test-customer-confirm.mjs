// useCustomerConfirm: 브라우저 확인창 대신 사이트 안 확인창 — 닫기 막기·확인 후 원래 닫기·중복 열림 방지.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';

const src = fs.readFileSync('components/customer/useCustomerConfirm.tsx', 'utf8');
const out = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;

// 아주 작은 훅 흉내: 렌더마다 같은 순서로 state/ref 를 돌려준다.
let slots = []; let idx = 0;
const React = {
  useState(init) { const i = idx++; if (!(i in slots)) slots[i] = init; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
  useRef(init) { const i = idx++; if (!(i in slots)) slots[i] = { current: init }; return slots[i]; },
  createElement(type, props, ...children) { return { type, props: { ...props, children } }; },
};
const Dialog = function CustomerDialog() {};
const mod = { exports: {} };
vm.runInNewContext(out, { React, module: mod, exports: mod.exports, require: n => n === 'react' ? React : n === './CustomerDialog' ? { __esModule: true, default: Dialog } : (() => { throw new Error(n); })() });
const render = () => { idx = 0; return mod.exports.useCustomerConfirm(); };

let checks = 0; const t = (n, a, b = true) => { assert.equal(a, b, n); checks++; };

let h = render();
t('처음엔 닫힘', h.dialog.props.open, false);
let closed = 0;
t('ask 는 늘 false(닫기 막음)', h.ask({ title: '닫을까요?', confirmLabel: '닫기', run: () => closed++ }), false);
h = render();
t('확인창 열림', h.dialog.props.open, true);
t('제목', h.dialog.props.title, '닫을까요?');
t('주 버튼 글자', h.dialog.props.primary.label, '닫기');
// 열린 상태에서 또 ask(ESC·뒤로가기 겹침) → 내용 안 바뀜
h.ask({ title: '다른 것', confirmLabel: 'x', run: () => { throw new Error('no'); } });
h = render();
t('겹친 ask 무시', h.dialog.props.title, '닫을까요?');
// 취소 → 닫기만, run 안 부름
h.dialog.props.onClose();
h = render();
t('취소하면 닫힘', h.dialog.props.open, false);
t('취소하면 원래 창 안 닫힘', closed, 0);
// 다시 묻고 확인
h.ask({ title: '닫을까요?', confirmLabel: '닫기', run: () => closed++ });
h = render();
h.dialog.props.primary.onClick();
h = render();
t('확인하면 확인창 닫힘', h.dialog.props.open, false);
t('확인하면 원래 닫기 한 번', closed, 1);
t('isOpen false', h.isOpen(), false);

// 4곳 모두 브라우저 확인창이 남아 있지 않은지
for (const f of ['components/customer/CustomerManualAddressPanel.tsx', 'components/customer/CustomerInfoEditBottomSheet.tsx']) {
  t(`${f} window.confirm 없음`, /window\.confirm\(/.test(fs.readFileSync(f, 'utf8')), false);
}
t('주문 화면 직접 입력 닫기 확인창 교체', fs.readFileSync('app/order/page.tsx', 'utf8').includes('directInputConfirm.ask({ title: "입력 중인 내용이 지워져요. 닫을까요?"'), true);
console.log(`test-customer-confirm OK ${checks}`);
