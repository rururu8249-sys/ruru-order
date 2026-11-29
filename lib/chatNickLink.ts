// [2026-11-29] 채팅 기록 «연결» — 결제가 끝난 주문서 줄만 고르기(순수 함수)
//   결제 안 된(취소 아닌) 줄이 하나라도 있는 주문서는 통째로 뺀다 — youtube_nickname 은 자동입금매칭 키라 입금 전 주문서는 절대 안 바꿈.
import { PAID_STATUS_VALUES } from "@/lib/admin-v2/statusDisplay";

const PAID = new Set(PAID_STATUS_VALUES);
const text = (v: unknown) => String(v ?? "").trim();
type Row = Record<string, unknown>;

export const isPaidOrderRow = (r: Row) => PAID.has(text(r.admin_order_status_v2)) || PAID.has(text(r.order_manage_status));
export const isCanceledOrderRow = (r: Row) => `${text(r.admin_order_status_v2)} ${text(r.order_manage_status)}`.includes("취소") || r.is_deleted === true;

export function paidGroupRowIds(rows: Row[]): string[] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = text(r.order_lookup_code) || `id:${text(r.id)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const out: string[] = [];
  for (const list of groups.values()) {
    const live = list.filter((r) => !isCanceledOrderRow(r));
    if (live.length === 0 || !live.every(isPaidOrderRow)) continue;
    for (const r of list) out.push(text(r.id));
  }
  return out.filter(Boolean);
}
