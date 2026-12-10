// [2026-10-25 → 2026-12-10 사장님 「옮겨온 주문서는 정산금액에서 제외 · 괄호로 따로」]
//   옮겨 온 주문(movedInOrders)은 받은 돈·미결제 합계에 안 들어가고 괄호로만 보인다(원래 방송 정산에 이미 들어감).
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createUiLoader } from './admin-ui-test-loader.mjs';
const { default: Stats } = createUiLoader({ '@/lib/adminToast': { showAdminToast() {} } })('components/admin-live/LiveStatsCards.tsx');
const o = (id, totalAmount, paymentStatus = 'auto_paid', paymentMethod = '무통장입금') => ({ id, totalAmount, paymentStatus, paymentMethod, items: [], productAmount: totalAmount });
const orders = [o('B', 38000)];
const movedInOrders = [o('A', 45360), o('C', 20000, 'unpaid'), o('X', 9000, 'canceled')];
const html = renderToStaticMarkup(React.createElement(Stats, { orders, movedInOrders }));
const text = html.replace(/<[^>]+>/g, '');
assert.match(text, /받은 돈 · 결제완료 · 지금 조회 범위38,000원[^]*?\(옮겨온 주문 1건 45,360원 별도\)/, '받은 돈 합계엔 옮겨 온 금액 빠짐 + 괄호로 따로');
assert.match(text, /미결제 · 아직 못 받은 돈0원[^]*?\(옮겨온 주문 1건 20,000원 별도\)/, '미결제도 합계에서 빠지고 괄호');
assert.doesNotMatch(text, /9,000원 별도/, '취소된 옮겨온 주문은 괄호에도 안 넣음');
const none = renderToStaticMarkup(React.createElement(Stats, { orders })).replace(/<[^>]+>/g, '');
assert.doesNotMatch(none, /옮겨온 주문/, '옮겨 온 주문 없으면 괄호 없음');
console.log('test-stats-moved-in: ok');
