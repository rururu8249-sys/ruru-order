// [2026-12-17] 접수 창 «접수 상품» — 채팅 글에서 미리 채움 → 넣기 → 주문서와 비교 표시 → 삭제 (실제 컴포넌트)
import assert from "node:assert/strict";
import React from "react";
import Renderer, { act } from "react-test-renderer";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { setInterval: () => 1, clearInterval: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
const { default: Panel } = createUiLoader()("components/customer/LiveAcceptPanel.tsx");
const catalog = [
  { productId: "748", detailName: "MC-319 블랙", name: "MC-319 블랙", texts: ["MC-319 블랙", "MC-319"], imageUrl: "", soldOut: false, colors: [], sizes: ["M", "L", "XL"] },
  { productId: "751", detailName: "BB-58 베이지", name: "BB-58 베이지", texts: ["BB-58 베이지", "BB-58"], imageUrl: "", soldOut: false, colors: [], sizes: ["S", "M"] },
];
const order = (rows) => ({ code: "C1", nickname: "호호호", name: "김혜숙", createdAt: "2026-12-16T11:50:00Z", status: "입금대기", payment: "무통장", canceled: false, items: rows.map((r) => r.name), kakaoId: "1", rows });
const item = (o = {}) => ({ mid: 1, addedAt: "2026-12-16T11:41:00Z", at: "2026-12-16T11:41:00Z", nickname: "@hohoho-ps2f", body: "몽319 블랙 엑라 저요", fromYoutube: true, lines: [], match: { level: "none", how: "", nickname: "", orders: [] }, ...o });
let saved = null, tree;
const mount = async (it, extra = {}) => act(async () => { tree = Renderer.create(React.createElement(Panel, { items: [it], error: "", busyIds: new Set(), onRemove() {}, onClose() {}, onReload() {}, catalog, filter: "all", onSaveLines: async (mid, lines) => { saved = { mid, lines }; }, ...extra })); });
const flat = (n) => n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children) + " ";
const text = () => flat(tree.toJSON());
const btn = (label) => tree.root.findAll((n) => n.type === "button" && n.children.join("").includes(label))[0];
const click = async (label) => { const b = btn(label); assert.ok(b, `버튼 없음: ${label}`); await act(async () => { await b.props.onClick({ stopPropagation() {} }); }); };

// ① 방금 접수한 글 → 상품 적기 칸이 열리고, 채팅 글에서 상품·사이즈가 미리 채워짐
await mount(item(), { editMid: 1 });
assert.ok(text().includes("MC-319 블랙"), "채팅 글에서 상품을 읽어 미리 채움");
assert.equal(btn("XL").props["aria-pressed"], true, "엑라 → XL 선택");
await click("넣기");
assert.deepEqual(saved, { mid: 1, lines: [{ productId: "748", name: "MC-319 블랙", color: "", size: "XL", qty: 1 }] });
await act(async () => tree.unmount());

// ② 주문서 아직 — 접수 상품만 보이고 비교 표시 없음
await mount(item({ lines: saved.lines }));
assert.ok(text().includes("MC-319 블랙") && text().includes("주문서 아직") && !text().includes("✓ 맞음") && !text().includes("주문서에 없음"));
await act(async () => tree.unmount());

// ③ 주문서 들어옴 · 같은 상품 → ✓ / 다른 사이즈 + 접수 안 한 상품 → 표시
const same = { level: "same", how: "account", nickname: "호호호" };
await mount(item({ lines: saved.lines, match: { ...same, orders: [order([{ name: "MC-319 블랙", color: "", size: "XL", qty: 1, canceled: false }])] } }));
assert.ok(text().includes("할 일이 없어요"), "다 맞으면 할 일에서 빠짐");
await click("전체");
assert.ok(text().includes("✓ 맞음") && text().includes("✓ 주문서 맞음") && !text().includes("주문서에만 있음"));
await act(async () => tree.unmount());
await mount(item({ lines: saved.lines, match: { ...same, orders: [order([{ name: "MC-319 블랙", color: "", size: "L", qty: 1, canceled: false }, { name: "BB-58 베이지", color: "", size: "M", qty: 1, canceled: false }])] } }));
const t = text();
assert.ok(t.includes("주문서에 없음"), "접수한 XL 이 주문서에 없음");
assert.ok(t.includes("주문서에만 있음") && t.includes("BB-58 베이지"), "주문서에만 있는 상품 표시");
assert.ok(t.includes("상품 다름") && t.includes("주문서와 다름"), "상품 다름 칩·알약");

// ④ 고치기 → 삭제 = 빈 줄로 저장
await click("고치기"); await click("삭제");
assert.deepEqual(saved, { mid: 1, lines: [] });
await act(async () => tree.unmount());

// ④-2 채팅 글에서 상품을 못 읽고 방금 접수한 상품도 없으면 — 방송 상품 목록이 바로 보임
await mount(item({ body: "저요 하나 주세요" }), { editMid: 1 });
assert.ok(text().includes("방송 상품 2개") && text().includes("MC-319 블랙") && text().includes("BB-58 베이지"), "검색 안 해도 목록");
await act(async () => { await tree.root.findAll((n) => n.type === "button" && flat(n.children.map((c) => typeof c === "string" ? c : c.props?.children)).includes("BB-58 베이지"))[0].props.onClick({ stopPropagation() {} }); });
assert.ok(text().includes("다른 상품"), "눌러서 고름");
await act(async () => tree.unmount());

// ⑤ 여러 개 — 「네이비 엑라1. 흰색 엑라 1」: 상품은 방금 접수한 상품, 색상 두 칸이 미리 눌림 → 넣기 한 번에 두 줄
const ami = { productId: "900", detailName: "", name: "아미 롱슬리브", texts: ["아미 롱슬리브"], imageUrl: "", soldOut: false, colors: ["블랙", "화이트", "네이비"], sizes: ["XS", "S", "M", "L", "XL"] };
const prev = item({ mid: 5, nickname: "@hp_gray", body: "XS 화이트 한개주세요", lines: [{ productId: "900", name: "아미 롱슬리브", color: "화이트", size: "XS", qty: 1 }] });
const multi = item({ mid: 6, addedAt: "2026-12-16T11:42:00Z", nickname: "@윤쏘", body: "저 네이비 엑라1. 흰색 엑라 1 주세요" });
saved = null;
await act(async () => { tree = Renderer.create(React.createElement(Panel, { items: [prev, multi], error: "", busyIds: new Set(), onRemove() {}, onClose() {}, onReload() {}, catalog: [...catalog, ami], editMid: 6, onSaveLines: async (mid, lines) => { saved = { mid, lines }; } })); });
assert.ok(text().includes("고른 것 2개"), "색상 두 칸 미리 채움: " + text().slice(-300));
await click("넣기");
assert.deepEqual(saved, { mid: 6, lines: [{ productId: "900", name: "아미 롱슬리브", color: "화이트", size: "XL", qty: 1 }, { productId: "900", name: "아미 롱슬리브", color: "네이비", size: "XL", qty: 1 }] });
assert.ok(text().includes("다른 상품"), "넣은 뒤에도 상품은 그대로");
await act(async () => tree.unmount());

// ⑥ 같은 손님 접수 글 2개 = 한 칸, 접수 상품을 합쳐서 비교(다른 글에서 접수한 상품이 «접수 안 한 상품»으로 안 뜸)
const o2 = { ...same, orders: [order([{ name: "아미 롱슬리브", color: "화이트", size: "XS", qty: 1, canceled: false }, { name: "아미 롱슬리브", color: "블랙", size: "XS", qty: 1, canceled: false }])] };
const g1 = item({ mid: 7, nickname: "@hp_gray", body: "XS 화이트 한개주세요", lines: [{ productId: "900", name: "아미 롱슬리브", color: "화이트", size: "XS", qty: 1 }], match: o2 });
const g2 = item({ mid: 8, nickname: "@hp_gray", body: "저 검정XS 1개 주세요", lines: [{ productId: "900", name: "아미 롱슬리브", color: "블랙", size: "XS", qty: 1 }], match: o2 });
await act(async () => { tree = Renderer.create(React.createElement(Panel, { items: [g1, g2], error: "", busyIds: new Set(), onRemove() {}, onClose() {}, onReload() {}, catalog: [ami], onSaveLines: async () => {} })); });
await click("전체");
assert.ok(text().includes("방송 접수 1명") && text().includes("XS 화이트 한개주세요") && text().includes("저 검정XS 1개 주세요"), "한 칸으로 묶임");
assert.ok(!text().includes("주문서에만 있음") && !text().includes("주문서에 없음"), "합쳐서 비교");
await act(async () => tree.unmount());
console.log("test-accept-lines-panel OK");
