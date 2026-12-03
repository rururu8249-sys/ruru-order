// [2026-12-03] 관리자 메모(손님 메모 · 주문 메모) — 화면·서버 공용 순수 함수.
//   손님은 카카오ID 가 정체성(CLAUDE.md 고객 식별 원칙). 카카오ID 없는 옛 손님만 전화번호로 찾는다.
//   돈·주문 무접촉.

export type AdminMemoScope = "customer" | "order";
export type AdminMemo = {
  id: number;
  created_at: string;
  scope: AdminMemoScope;
  kakao_id: string | null;
  customer_phone: string | null;
  nickname: string | null;
  order_group_id: string | null;
  order_lookup_code: string | null;
  body: string;
};

export const ADMIN_MEMO_MAX = 500;
const text = (v: unknown) => String(v ?? "").trim();

export function cleanMemoBody(v: unknown): string {
  return text(v).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").slice(0, ADMIN_MEMO_MAX).trim();
}
export function cleanMemoPhone(v: unknown): string {
  const d = text(v).replace(/[^0-9]/g, "");
  return d.length >= 9 && d.length <= 11 ? d : "";
}
export function cleanMemoId(v: unknown, max = 80): string {
  return text(v).slice(0, max);
}

/** 손님 열쇠 — 카카오ID 우선, 없으면 전화번호. 둘 다 없으면 빈 문자열(메모 못 붙임). */
export function customerMemoKey(kakaoId: unknown, phone: unknown): string {
  const k = cleanMemoId(kakaoId);
  if (k) return `k:${k}`;
  const p = cleanMemoPhone(phone);
  return p ? `p:${p}` : "";
}

/** 이 손님 메모인가 — 카카오ID 가 둘 다 있으면 카카오ID 로만 비교(번호가 같아도 다른 사람일 수 있음). */
export function memoBelongsToCustomer(memo: Pick<AdminMemo, "scope" | "kakao_id" | "customer_phone">, kakaoId: unknown, phone: unknown): boolean {
  if (memo.scope !== "customer") return false;
  const k = cleanMemoId(kakaoId);
  const mk = cleanMemoId(memo.kakao_id);
  if (k && mk) return k === mk;
  const p = cleanMemoPhone(phone);
  const mp = cleanMemoPhone(memo.customer_phone);
  return Boolean(p && mp && p === mp);
}

export function memoBelongsToOrder(memo: Pick<AdminMemo, "scope" | "order_group_id" | "order_lookup_code">, groupId: unknown, code: unknown): boolean {
  if (memo.scope !== "order") return false;
  const g = cleanMemoId(groupId, 120);
  const c = cleanMemoId(code, 120);
  return Boolean((g && memo.order_group_id === g) || (c && memo.order_lookup_code === c));
}

/** 「12.03」 — 메모 줄 날짜(한국 시각). */
export function memoDateLabel(iso: unknown): string {
  const t = Date.parse(text(iso));
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 9 * 3600 * 1000);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}.${String(d.getUTCDate()).padStart(2, "0")}`;
}
