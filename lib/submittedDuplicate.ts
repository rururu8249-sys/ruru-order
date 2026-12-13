// [2026-12-13 사장님] 이미 낸 주문서와 같은 상품·옵션을 또 내려는지 판정(순수 함수 · 읽기 전용).
//   ⚠ product_id 단독 비교 금지(products 는 브랜드 단위) — 상품명+색상+사이즈 완전 일치로만.
import { orderLookupStatusView } from "./customerOrderStatusView";

export type SubmittedDuplicate = { groupId: string; payment: "무통장입금" | "카드결제"; paid: boolean };

const nm = (v: unknown) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
const keyOf = (name: unknown, color: unknown, size: unknown) => `${String(name ?? "").trim()}|${nm(color)}|${nm(size)}`;

/** orders 는 최신순. 취소·환불 주문서는 빼고, 담은 상품과 같은 줄이 있는 가장 최근 주문서. */
export function matchSubmittedDuplicate(
  cartItems: ReadonlyArray<{ product_name?: unknown; color?: unknown; size?: unknown }>,
  orders: ReadonlyArray<Record<string, unknown>>,
): SubmittedDuplicate | null {
  const keys = new Set(
    cartItems.filter((it) => String(it.product_name ?? "").trim()).map((it) => keyOf(it.product_name, it.color, it.size)),
  );
  if (keys.size === 0) return null;
  for (const o of orders) {
    const view = orderLookupStatusView(o);
    if (view.filterKey === "주문취소") continue;
    if (!keys.has(keyOf(o.product_name, o.color, o.size))) continue;
    const groupId = String(o.order_group_id || o.id || "").trim();
    if (!groupId) continue;
    return {
      groupId,
      payment: /카드/.test(String(o.payment_method ?? "")) ? "카드결제" : "무통장입금",
      paid: view.filterKey === "입금확인" || view.filterKey === "출고완료",
    };
  }
  return null;
}
