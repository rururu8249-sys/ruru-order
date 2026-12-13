import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let failExceptions=false;
let exportSnapshot=[], exportAdditional=[],exportExceptions=[];
globalThis.fetch=async()=>({ok:!failExceptions,json:async()=>({ok:!failExceptions,orders:exportSnapshot,additionalOrders:exportAdditional,exceptions:exportExceptions,message:'고객이슈 조회 실패'})});
const require = createRequire(import.meta.url);
const root = path.resolve('.');
const rows = new Map([[1, {id: 1, picked_at: null, collected_at: 'legacy'}], [2, {id: 2, picked_at: null}], [3, {id:3, picked_at:null}]]);
const writes = [], toasts = [], exportsMade = [];
let gate = null, deny = false, readGate = null;
let productRows = [];
const db = { from(table) {
  return {
    select() { return { async in(_, ids) {
      const data = table === 'products' ? productRows.filter(row => ids.map(String).includes(String(row.id))) : ids.map(id => rows.get(Number(id))).filter(Boolean).map(row => ({...row}));
      if (readGate) await readGate;
      return { data, error: null };
    } }; },
    update(payload) { const chain = { is() { return chain; }, in(_, ids) { if ('picking_list_printed_at' in payload) {writes.push({payload,ids}); return Promise.resolve({error:null});} return { async select() {
      writes.push({payload, ids});
      if (gate) await gate;
      if (deny) return {data: [], error: null};
      for (const id of ids) Object.assign(rows.get(id), payload);
      return {data: ids.map(id => rows.get(id)), error: null};
    } }; } }; return chain; },
  };
} };
const cache = new Map();
function load(filename) {
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = {exports: {}};
  cache.set(filename, module);
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022}}).outputText;
  const localRequire = spec => {
    if (spec === '@/lib/supabase') return {supabase: db};
    if (spec === '@/lib/adminToast') return {showAdminToast: (...args) => toasts.push(args)};
    if (spec === '@/lib/adminConfirm') return {showAdminConfirm: async () => true};
    if (spec === './adminLiveOrderExcelExport') return {exportLiveOrdersForPicking: async (orders,meta,pickedIds) => {exportsMade.push({orders,meta,pickedIds});}};
    if (spec.startsWith('@/') || spec.startsWith('.')) {
      const base = spec.startsWith('@/') ? path.join(root, spec.slice(2)) : path.resolve(path.dirname(filename), spec);
      const target = [base, base + '.ts', base + '.tsx'].find(p => fs.existsSync(p) && fs.statSync(p).isFile());
      return load(target);
    }
    return require(spec);
  };
  vm.runInThisContext('(function(require,module,exports){' + source + '\n})', {filename})(localRequire, module, module.exports);
  return module.exports;
}
// [2026-10-23] 물건챙기기 옆 창 — 상품별·고객별 두 보기, 지난 주문은 같은 상품·옵션 줄 안에 「지난 주문 1개 포함」
const mod = load(path.join(root, 'components/admin-live/LivePickingPanel.tsx'));
const Panel = mod.default;
const it = (id, qty, color, size, extra = {}) => ({id: String(id), productId: '', productName: '알로 부츠컷팬츠', color, size, optionText: '', qty, amount: 10000, ...extra});
const order = (id, status, items, extra = {}) => ({id: String(id), groupId: String(id), nickname: '고객' + id, name: '이름' + id, phone: '', createdAt: '2026-10-22T11:00:00Z', paymentStatus: status, items, ...extra});
// 1=결제 레드S 3 · 2=결제 레드S 1(다른 손님) · 3=미결제 레드S 2 · 4=취소 · 5=지난 주문(넘겨받음) 레드S 1 · 6=원래 주문 중 다른 출고로 넘긴 줄(빼야 함)
rows.set(4, {id:4, picked_at:null}); rows.set(5, {id:5, picked_at:null}); rows.set(6, {id:6, picked_at:null}); rows.set(7,{id:7,picked_at:null});
const orders = [
  order(1, 'paid', [it(1, 3, '레드', 'S')]),
  order(2, 'paid', [it(2, 1, '레드', 'S')]),
  order(3, 'unpaid', [it(3, 2, '레드', 'S')]),
  order(4, 'canceled', [it(4, 9, '레드', 'S')]),
  order('G9#pull:bcB22', 'paid', [it(5, 1, '레드', 'S')], {groupId: 'G9', createdAt: '2026-10-11T12:00:00+09:00', pickPull: {pulledFor: '2026-10-22', pulledAt: null, reason: '늦게 입고', broadcastId: 'B22', target: '10.22(목) 남녀공용의류', originalOrderId: 'G9'}}),
  order(6, 'paid', [it(6, 1, '블랙', 'M', {pickPulledFor: '2026-10-25', pickPulledAt: '2026-10-23T00:00:00Z'}), it(7, 1, '블랙', 'M')]),
];
// 순수 함수
const built = mod.buildPickRows(orders, 'scope');
assert.equal(built.movedAway, 1, '다른 출고로 넘긴 줄은 빼고 센다');
assert.deepEqual(built.rows.map(r => r.id).sort(), ['1','2','3','5','7']);
const red = built.rows.filter(r => r.color === '레드');
assert.equal(mod.includedNote(red), '미결제 2 · 옮겨온 주문 1개 포함');
assert.equal(built.rows.find(r => r.id === '5').tag, '10.11(일) 주문 옮겨옴');
// 추가 작업(서버): 범위 밖 늦은 입금 줄 + 범위 안 줄과 겹치는 줄은 한 번만
const extra = mod.buildPickRows([order(8, 'paid', [it(8, 1, '레드', 'S')], {createdAt: '2026-10-20T10:00:00Z', paidAtFull: '2026-10-23T10:00:00Z'}), order(1, 'paid', [it(1, 3, '레드', 'S')])], 'extra');
const merged = mod.mergePickRows(built.rows, extra.rows);
assert.equal(merged.filter(r => r.id === '1').length, 1, '겹치는 줄 중복 없음');
assert.equal(merged.find(r => r.id === '8').kind, 'late');

// 화면
let tree;
await act(async () => { tree = Renderer.create(React.createElement(Panel, {orders, filterLabel: '방송: 10.22 남녀공용의류', canceledCount:1, onClose() {}})); });
await act(async () => { await new Promise(r => setTimeout(r, 0)); });
const flat = (n) => n == null ? '' : typeof n === 'string' ? n : Array.isArray(n) ? n.map(flat).join('') : flat(n.children);
const text = () => flat(tree.toJSON());
const tabs = tree.root.findAll(n => n.type === 'button' && n.props.role === 'tab');
assert.deepEqual(tabs.map(t => t.children.join('')), ['상품별', '손님별'], '보기는 상품별·손님별 두 개뿐');
assert.equal(tabs[0].props['aria-selected'], true, '기본 = 상품별');
const nodeText = (n) => typeof n === 'string' ? n : (n.children || []).map(nodeText).join('');
const orderSummaryText = () => nodeText(tree.root.findByProps({'aria-label':'물건챙기기 상품 수량 현황'})).replace(/\s+/g, '');
const btn = (f) => tree.root.findAll(n => n.type === 'button' && f(n));
const byText = (t) => btn(n => nodeText(n) === t)[0];
const byLabel = (l) => btn(n => n.props['aria-label'] === l)[0];
const counter = () => nodeText(byLabel('전체 목록').children[1]).replace(' · ', '');
const pagerTitle = () => nodeText(byLabel('전체 목록').children[0]);
// 머리: 결제완료 3+1+1(지난)+1(블랙M 7) = 6, 미결제는 따로
// 머리: 결제완료 6 + 미결제 2 = 총 8, 미결제 몫은 괄호
assert.ok(
  orderSummaryText().includes('총챙길물건8개') &&
  orderSummaryText().includes('결제완료6개') &&
  orderSummaryText().includes('미결제2개') &&
  orderSummaryText().includes('남은물건8개') &&
  orderSummaryText().includes('챙긴물건0개') &&
  !orderSummaryText().includes('주문서'),
  `실제 상품 8개=결제완료 6개+미결제 2개, 취소 주문 제외 실패: ${orderSummaryText()}`
);
assert.ok(text().includes('고객3'), '기본 = 미결제도 보임');
assert.ok(!text().includes('요약') && !text().includes('안 챙긴 것만') && !text().includes('접기'), '옛 요약·안 챙긴 것만·접기 없음');
assert.ok(text().includes('다른 출고로 넘긴 상품 1개는 여기서 뺐어요'));
assert.equal(counter(), '상품 1 / 1전체 목록', '상품별 한 장 = 상품 하나');
assert.equal(pagerTitle(), '알로 부츠컷팬츠', '넘기기 줄에 지금 상품명');
assert.ok(text().includes('총 8개 (결제완료 6 · 미결제 2)'), '장 머리 총 N개 (미결제 M)');
await act(async () => byText('미결제 숨기기').props.onClick());
assert.ok(
  !text().includes('고객3') && text().includes('미결제 2개는 목록에서 숨겼어요') &&
  orderSummaryText().includes('총챙길물건8개') &&
  orderSummaryText().includes('결제완료6개') &&
  orderSummaryText().includes('미결제2개(목록숨김)') &&
  orderSummaryText().includes('남은물건8개') &&
  !orderSummaryText().includes('주문서'),
  `미결제 숨김은 목록만 바꾸며 총 상품수량을 변경하면 안 됨: ${orderSummaryText()}`
);
await act(async () => byText('미결제 보기').props.onClick());
assert.ok(text().includes('고객3'));
assert.ok(text().includes('미결제 2 · 옮겨온 주문 1개 포함'), '같은 옵션 줄 안에 지난 주문 포함 표시');
assert.ok(!text().includes('넘겨받'), '어색한 「넘겨받음」 문구 없음');
// 줄 체크는 □ 칸만 — 줄은 눌러도 아무 일 없음
const rowBtn = nick => btn(n => (n.props['aria-label'] === '챙김' || n.props['aria-label'] === '챙김 해제') && nodeText(n.parent).includes(nick))[0];
assert.equal(rowBtn('고객1').parent.props.onClick, undefined);
await act(async () => { await rowBtn('고객1').props.onClick(); });
assert.equal(writes.at(-1).ids.map(String).join(), '1', 'picked_at 저장은 그 줄만');
assert.equal(rowBtn('고객1').props['aria-pressed'], true);
assert.ok(orderSummaryText().includes('남은물건5개') && orderSummaryText().includes('챙긴물건3개'), '상품 3개를 챙기면 실제 남은 수량 8→5개');
await act(async () => { await rowBtn('고객3').props.onClick(); });
assert.equal(writes.at(-1).ids.map(String).join(), '3', '미결제 줄도 사장님 판단으로 직접 체크 가능');
assert.ok(orderSummaryText().includes('남은물건3개') && orderSummaryText().includes('챙긴물건5개'), '미결제 상품 2개를 직접 체크했을 때 실제 남은 수량 8→3개');
// 큰 버튼 = 이 상품의 결제완료·안 챙긴 것만(미결제·이미 챙긴 것 제외)
const pageBtn = () => btn(n => /^이 (상품|손님) 남은 \d+개 다 챙김$/.test(nodeText(n)))[0];
assert.equal(nodeText(pageBtn()), '이 상품 남은 3개 다 챙김');
await act(async () => { await pageBtn().props.onClick(); });
assert.deepEqual(writes.at(-1).ids.map(String).sort(), ['2','5','7']);
assert.ok(text().includes('✓ 다 챙겼어요'), '다 챙기면 그 장에 남아 「다 챙겼어요」');
// 손님별 = 한 장에 손님 하나, 끝없이 돈다
await act(async () => tabs[1].props.onClick());
assert.equal(counter(), '손님 1 / 5전체 목록');
assert.ok(pagerTitle().startsWith('고객'), '손님별이면 넘기기 줄에 손님 닉네임');
await act(async () => byLabel('이전').props.onClick());
assert.equal(counter(), '손님 5 / 5전체 목록', '처음에서 이전 = 마지막');
await act(async () => byLabel('다음').props.onClick());
assert.equal(counter(), '손님 1 / 5전체 목록', '마지막에서 다음 = 처음');
// 전부 해제 — 확인 뒤 챙긴 줄만 false
await act(async () => { await byText('전부 해제').props.onClick(); });
assert.equal(writes.at(-1).payload.picked_at, null, '해제 = picked_at 비움');
// 손님 다 챙김 → 다음 «남은» 손님 장으로
assert.equal(nodeText(pageBtn()), '이 손님 남은 3개 다 챙김', '고객1 3개');
await act(async () => { await pageBtn().props.onClick(); });
assert.deepEqual(writes.at(-1).ids.map(String), ['1']);
assert.equal(counter(), '손님 2 / 5전체 목록', '다 챙기면 다음 장으로');
// 전체 목록 → 눌러서 그 장으로
await act(async () => byLabel('전체 목록').props.onClick());
assert.ok(text().includes('전체 목록 · 손님 5명'));
const listItem = btn(n => nodeText(n).startsWith('4고객6'))[0];
await act(async () => listItem.props.onClick());
assert.equal(counter(), '손님 4 / 5전체 목록', '목록에서 누르면 그 장');
// 늘 보이는 검색칸 — 글자 넣으면 목록이 열리고 맞는 손님만, 없으면 「결과가 없어요」
const searchBox = () => tree.root.findAll(n => n.type === 'input' && n.props['aria-label'] === '물건챙기기 검색')[0];
await act(async () => searchBox().props.onChange({ target: { value: '고객6' } }));
assert.ok(text().includes('검색 결과') && text().includes('고객6'), '검색하면 검색칸 아래로 목록이 열림');
assert.ok(!text().includes('전체 목록 · 손님 5명'), '검색으로 열면 입력칸이 위로 옮겨 가지 않음(전체 목록 머리 없음)');
assert.ok(searchBox(), '검색칸은 제자리');
assert.ok(!btn(n => nodeText(n).startsWith('1고객1'))[0], '안 맞는 손님은 빠짐');
await act(async () => searchBox().props.onChange({ target: { value: '없는이름zz' } }));
assert.ok(text().includes('찾는 결과가 없어요'));
await act(async () => searchBox().props.onChange({ target: { value: '고객1' } }));
const hit1 = btn(n => nodeText(n).startsWith('1고객1'))[0];
await act(async () => hit1.props.onClick());
assert.equal(counter(), '손님 1 / 5전체 목록', '검색 결과 누르면 그 장');
assert.equal(searchBox().props.value, '', '고른 뒤 검색칸 비움(다음 이름 바로 입력)');
assert.ok(!text().includes('검색 결과'), '고른 뒤 목록 닫힘');
await act(async () => searchBox().props.onChange({ target: { value: '고객6' } }));
await act(async () => searchBox().props.onChange({ target: { value: '' } }));
assert.ok(!text().includes('검색 결과'), '검색칸 비우면 목록 닫힘');
// 모두 챙김 = 결제완료·안 챙긴 것만
await act(async () => { await byText('모두 챙김').props.onClick(); });
assert.deepEqual(writes.at(-1).ids.map(String).sort(), ['2','5','7'], '미결제(3)·이미 챙긴(1) 제외');
// 환불 이슈 걸린 줄 — 숫자에서 빠지고 「환불 · 챙기지 마세요」
const issueRows = mod.buildPickRows([order(11, 'paid', [it(21, 1, '레드', 'S'), it(22, 1, '블랙', 'M')], {returnStatus: '반품(환불)', returnReason: '[반품(환불)] 대상: 알로 부츠컷팬츠(블랙/M)×1'})], 'scope').rows;
assert.equal(issueRows.find(r => r.id === '22').skip, true);
assert.equal(issueRows.find(r => r.id === '21').skip, undefined, '대상 아닌 줄은 그대로');
assert.equal(mod.includedNote(issueRows.filter(r => r.color === '블랙')), '환불 1개 빼고');
// [2026-11-05] 선택 모드 — 주문서에서 체크한 주문만, 서버 추가 작업 안 부름, 머리에 「선택한 주문 N건」
{
  let calls = 0; const prevFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => { if (String(a[0]).includes('picking-workspace')) calls += 1; return prevFetch(...a); };
  const lateOnly = [order(9, 'paid', [it(31, 2, '아이보리', 'L')])];
  exportAdditional = [order(8, 'paid', [it(8, 1, '레드', 'S')], {createdAt: '2026-10-20T10:00:00Z', paidAtFull: '2026-10-23T10:00:00Z'})];
  let t2;
  await act(async () => { t2 = Renderer.create(React.createElement(Panel, {orders: lateOnly, filterLabel: '선택한 주문 1건', selectedCount: 1, onClose() {}})); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  const txt = flat(t2.toJSON());
  assert.equal(calls, 0, '선택 모드는 서버 추가 작업을 안 부른다');
  assert.ok(txt.includes('선택한 주문 1건') && txt.includes('주문서에서 체크한 주문만'), '머리 = 선택한 주문 N건');
  const titleRow = t2.root.findByProps({'aria-label':'물건챙기기 제목줄'});
  assert.ok(titleRow.findAll(n => n.type === 'h2').length === 1 && titleRow.findAll(n => n.type === 'p').length === 0, '물건챙기기 제목과 필터 설명은 같은 줄이어야 함');
  assert.ok(txt.includes('총 2개') && !txt.includes('고객8'), '체크한 주문만 보이고 범위 밖 늦은 입금은 안 붙음');
  globalThis.fetch = prevFetch; exportAdditional = [];
  // 범위가 너무 넓고 선택도 없으면 = 안내
  let t3;
  await act(async () => { t3 = Renderer.create(React.createElement(Panel, {orders: [], filterLabel: '', scopeTooWide: true, onClose() {}})); });
  assert.ok(flat(t3.toJSON()).includes('주문서에서 주문을 체크하거나, 방송·날짜를 골라 주세요'));
}
// [2026-12-13] 사무실·별도 재고 — 누르면 office_stock_at+picked_at 저장(챙김으로 셈), 다시 누르면 둘 다 비움
{
  rows.set(40, {id:40, picked_at:null, office_stock_at:null}); rows.set(41, {id:41, picked_at:null, office_stock_at:null}); rows.set(42, {id:42, picked_at:null, office_stock_at:null});
  const os = [order(40,'paid',[it(40,1,'오트밀','S')]), order(41,'paid',[it(41,1,'오트밀','S')]), order(42,'paid',[it(42,3,'오트밀','M')])];
  let t4;
  await act(async () => { t4 = Renderer.create(React.createElement(Panel, {orders: os, filterLabel: '사무실 시험', onClose() {}})); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  const all = (f) => t4.root.findAll(n => n.type === 'button' && f(n));
  const officeBtns = all(n => nodeText(n) === '사무실');
  assert.equal(officeBtns.length, 3, '줄마다 사무실 버튼');
  const n0 = writes.length;
  await act(async () => { await officeBtns[0].props.onClick(); });
  const w = writes.at(-1);
  assert.ok(writes.length > n0 && w.payload.office_stock_at && w.payload.picked_at && w.ids.map(String).join() === '40', '사무실 = office_stock_at·picked_at 그 줄만');
  let txt = flat(t4.toJSON());
  // [12-14 00:18 사장님] 총 개수는 그대로(5개), 괄호로 창고·사무실 나눠 표시, 사무실 줄은 챙김으로 셈
  assert.ok(txt.includes('사무실 재고에서 보냄 · 창고에서 안 가져와요') && txt.includes('총 챙길 물건 5개') && txt.includes('(창고 4개 · 사무실 1개)') && all(n => nodeText(n) === '창고로').length === 1 && txt.includes('챙긴 물건 1개') && txt.includes('(사무실 1개 포함)') && txt.includes('남은 물건 4개') && txt.includes('챙긴 1/2 (사무실 1)'), '총 개수 유지·창고/사무실 표시: ' + txt.slice(0,400));
  // 옵션 한 번에: S 남은 1줄이라 버튼 없음, M 은 한 줄(수량 3)이라 버튼 없음 → 수량 배지 빨강
  assert.equal(all(n => /^이 옵션/.test(nodeText(n))).length, 0, '남은 줄 2줄 미만이면 옵션 한 번에 버튼 없음');
  // 사무실 줄의 체크칸을 누르면 사무실·챙김 둘 다 해제
  const box = all(n => n.props['aria-label'] === '사무실 재고 해제 · 창고에서 챙기기로')[0];
  await act(async () => { await box.props.onClick(); });
  assert.equal(writes.at(-1).payload.office_stock_at, null); assert.equal(writes.at(-1).payload.picked_at, null);
  txt = flat(t4.toJSON());
  assert.ok(!txt.includes('(사무실'), '해제하면 사무실 표시 사라짐');
  // [23:14 사장님] 창고에서 챙겨 체크한 줄엔 「사무실」 버튼이 없어야(사무실 물건처럼 보임) — 체크 풀면 다시
  assert.equal(all(n => nodeText(n) === '사무실').length, 3, '체크 전엔 3줄 모두 사무실');
  const pick = all(n => n.props['aria-label'] === '챙김')[0];
  await act(async () => { await pick.props.onClick(); });
  assert.equal(all(n => nodeText(n) === '사무실').length, 2, '체크한 줄은 사무실 버튼 숨김');
  const unpick = all(n => n.props['aria-label'] === '챙김 해제')[0];
  await act(async () => { await unpick.props.onClick(); });
  assert.equal(all(n => nodeText(n) === '사무실').length, 3, '체크 풀면 사무실 버튼 다시');
  t4.unmount();
}
// [2026-12-13] 품절 — 누르면 order-return(환불·그 줄만) 등록, 그 줄은 «환불 · 챙기지 마세요»로 빠짐
{
  rows.set(50, {id:50, picked_at:null, office_stock_at:null}); rows.set(51, {id:51, picked_at:null, office_stock_at:null});
  const os = [order(50,'paid',[it(50,1,'화이트','S')]), order(51,'paid',[it(51,1,'화이트','S')])];
  const sent = []; const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url).includes('order-return')) { sent.push(JSON.parse(init.body)); return {ok:true, json: async () => ({ok:true, issueRegistered:true, taskId:'t1', reclaimed:0})}; } return prevFetch(url, init); };
  let t5;
  await act(async () => { t5 = Renderer.create(React.createElement(Panel, {orders: os, filterLabel: '품절 시험', onClose() {}})); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  const soldBtns = t5.root.findAll(n => n.type === 'button' && nodeText(n) === '품절');
  assert.equal(soldBtns.length, 2, '줄마다 품절 버튼');
  await act(async () => { await soldBtns[0].props.onClick(); });
  assert.equal(sent.length, 1); assert.equal(sent[0].mode, 'refund'); assert.deepEqual(sent[0].rowIds, [50]); assert.ok(/품절/.test(sent[0].detail), '사유 품절');
  const txt = flat(t5.toJSON());
  assert.ok(txt.includes('환불 · 챙기지 마세요'), '품절 줄은 환불 표시');
  assert.equal(t5.root.findAll(n => n.type === 'button' && nodeText(n) === '품절').length, 1, '그 줄 품절 버튼 사라짐');
  // 되돌리기 — find-task → undo 미리보기 → undo, 줄은 다시 챙길 물건으로
  const undoCalls = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('find-task')) return {ok:true, json: async () => ({ok:true, taskId:'t1', latest:{isResolved:false}})};
    if (u.includes('order-return/undo')) { const b = JSON.parse(init.body); undoCalls.push(b); return {ok:true, json: async () => ({ok:true, preview: !!b.preview, willRefund: 0})}; }
    return prevFetch(url, init);
  };
  const undoBtn = t5.root.findAll(n => n.type === 'button' && nodeText(n) === '되돌리기');
  assert.equal(undoBtn.length, 1, '환불 줄에 되돌리기');
  await act(async () => { await undoBtn[0].props.onClick(); });
  assert.deepEqual(undoCalls.map(c => c.preview === true), [true, false], '미리보기 후 실제 되돌림');
  assert.equal(undoCalls[1].taskId, 't1');
  assert.ok(!flat(t5.toJSON()).includes('환불 · 챙기지 마세요'), '되돌리면 줄 긋기 풀림');
  assert.equal(t5.root.findAll(n => n.type === 'button' && nodeText(n) === '품절').length, 2, '품절 버튼 다시');
  globalThis.fetch = prevFetch; t5.unmount();
}
// 창고에서 챙길 게 0개(전부 환불)인 옵션 = 「0개 · 챙긴 0/0」 대신 「환불 1개」
{
  rows.set(60, {id:60, picked_at:null, office_stock_at:null}); rows.set(61, {id:61, picked_at:null, office_stock_at:null});
  const os = [order(60,'paid',[it(60,1,'블루','S')]), order(61,'paid',[it(61,1,'블루','M')])];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).includes('order-return') ? {ok:true, json: async () => ({ok:true, issueRegistered:true, taskId:'t2', reclaimed:0})} : prevFetch(url, init);
  let t6;
  await act(async () => { t6 = Renderer.create(React.createElement(Panel, {orders: os, filterLabel: '환불 0개', onClose() {}})); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  const sold = t6.root.findAll(n => n.type === 'button' && nodeText(n) === '품절');
  await act(async () => { await sold[0].props.onClick(); });
  const txt = flat(t6.toJSON());
  assert.ok(txt.includes('환불 1개') && txt.includes('창고에서 챙길 것 없음') && !txt.includes('챙긴 0/0') && txt.includes('총 챙길 물건 1개'), '전부 환불인 옵션: ' + txt.slice(0,600));
  globalThis.fetch = prevFetch;
  t6.unmount();
}
console.log('test-picking-panel: ok');
