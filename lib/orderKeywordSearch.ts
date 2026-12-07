// [2026-12-08 사장님 「검색이 제대로 안 나옴」] 주문서 검색어 비교 — 띄어쓰기·하이픈·밑줄·점·@ 무시,
//   받는 분 이름·전화·주문번호·상품(옵션)까지. 전화는 숫자만 비교(010-1234-5678 = 01012345678 = 5678).
//   상품번호는 브랜드 이름으로도(프509·pd509 → PD-509, lib/productSearch 와 같은 규칙). 표시·거르기 전용.
import { productSearchMatches } from "./productSearch";

export function normalizeOrderSearch(value: unknown): string {
  return String(value ?? "").replace(/[\s\-_.@·()/]/g, "").toLowerCase();
}

type SearchableOrder = {
  groupId?: unknown; orderNo?: unknown; nickname?: unknown; name?: unknown; phone?: unknown;
  recipientName?: unknown; recipientPhone?: unknown; paymentMethod?: unknown; orderSummary?: unknown;
  items?: Array<{ productName?: unknown; optionText?: unknown }>;
};

export function orderMatchesKeyword(order: SearchableOrder, keyword: string): boolean {
  const raw = String(keyword || "").trim();
  if (!raw) return true;
  const k = normalizeOrderSearch(raw);
  if (!k) return true;
  const who = normalizeOrderSearch([order.groupId, order.orderNo, order.nickname, order.name, order.recipientName, order.paymentMethod].join(" "));
  if (who.includes(k)) return true;
  // 상품번호처럼 생긴 검색어(bb58·버58·PD-202)는 번호 경계를 지키는 상품 검색만 — bb58 이 BB-580 까지 걸리지 않게
  const codeLike = /^[a-z가-힣]{1,8}-?\d{1,5}$/i.test(raw.replace(/\s+/g, ""));
  if (!codeLike) {
    const goods = normalizeOrderSearch([order.orderSummary, ...(order.items || []).map((i) => `${i.productName ?? ""} ${i.optionText ?? ""}`)].join(" "));
    if (goods.includes(k)) return true;
  }
  // 전화: 숫자 4자리 이상이면 숫자만 비교
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 4 && digits.length === raw.replace(/[\s\-]/g, "").length) {
    for (const p of [order.phone, order.recipientPhone]) {
      if (String(p ?? "").replace(/\D/g, "").includes(digits)) return true;
    }
  }
  // 상품번호 별칭(프509 → PD-509)
  for (const i of order.items || []) {
    try { if (productSearchMatches(String(i.productName ?? ""), raw)) return true; } catch { /* 무시 */ }
  }
  return false;
}
