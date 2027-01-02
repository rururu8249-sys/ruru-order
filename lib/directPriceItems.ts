// [2027-01-02 사장님 「낙찰상품은 손님이 직접 금액 입력 — 송장에도 금액 같이」]
// 판매가를 비워 둔 등록상품(= 손님이 금액을 직접 적는 상품, lib/registeredProductPricePolicy 의 "direct")의
// 주문 줄에만 송장 상품명 뒤 「[금액 35,000원]」을 붙이려고, 그 줄 id 를 골라낸다. 읽기·표시 전용(돈 무접촉).
import { registeredProductPriceMode } from "@/lib/registeredProductPricePolicy";

type ProductRow = { id: unknown; price?: unknown; product_note?: unknown };
type ItemLike = { id: string; productId?: string | null };

function noteObj(v: unknown): Record<string, unknown> | null {
  let n = v;
  if (typeof n === "string") { try { n = JSON.parse(n); } catch { n = null; } }
  return n && typeof n === "object" ? (n as Record<string, unknown>) : null;
}

/** 판매가 0·무료나눔 아님 → 손님이 금액을 직접 적는 상품 */
export function isDirectPriceProduct(p: ProductRow): boolean {
  const free = noteObj(p.product_note)?.free_product === true && Number(p.price || 0) === 0;
  return registeredProductPriceMode(p.price, free) === "direct";
}

/** 주문 줄 중 «금액 직접입력 상품» 줄 id */
export function directPriceItemIds(items: readonly ItemLike[], products: readonly ProductRow[]): Set<string> {
  const direct = new Set(products.filter(isDirectPriceProduct).map((p) => String(p.id)));
  const out = new Set<string>();
  for (const it of items) if (it.productId && direct.has(String(it.productId))) out.add(String(it.id));
  return out;
}
