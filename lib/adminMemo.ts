// [2026-12-03] 관리자 메모(손님 메모 · 주문 메모) — 화면·서버 공용 순수 함수.
//   손님은 카카오ID 가 정체성(CLAUDE.md 고객 식별 원칙). 카카오ID 없는 옛 손님만 전화번호로 찾는다.
//   돈·주문 무접촉.

export type AdminMemoScope = "customer" | "order" | "note";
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
  /** [2026-12-10] 「할 일이에요」 체크 · 끝낸 시각 (옛 메모는 없음 = 할 일 아님) */
  is_todo?: boolean | null;
  done_at?: string | null;
};

export const ADMIN_MEMO_MAX = 500;

// [2026-12-19 사장님 「우리 주문서 결제완료 상품 GEES 에 주문제출 완료된 거 주문서에 표시」]
//   발주(거래처 주문) 기록 = 이 주문 메모 중 본문이 「[발주]」로 시작하는 것. 송장 상품목록엔 안 나가고,
//   주문서 줄·주문상세에 초록 표시로만 보인다. DB 변경 없음(admin_memos 그대로).
export const SUPPLIER_MEMO_PREFIX = "[발주]";
export function isSupplierMemo(m: Pick<AdminMemo, "scope" | "body">): boolean {
  return m.scope === "order" && String(m.body ?? "").trimStart().startsWith(SUPPLIER_MEMO_PREFIX);
}
/** 「[발주] GEES 주문완료」 → 「GEES 주문완료」(비면 「발주완료」) */
export function supplierMemoText(m: Pick<AdminMemo, "body">): string {
  const t = String(m.body ?? "").trimStart().slice(SUPPLIER_MEMO_PREFIX.length).trim();
  return t || "발주완료";
}
export function toSupplierMemoBody(v: unknown): string {
  const t = String(v ?? "").trim().replace(/^\[발주\]\s*/, "");
  return `${SUPPLIER_MEMO_PREFIX} ${t || "발주완료"}`;
}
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

// ─────────────────────────────────────────────────────────────
// [2026-12-10] 메모 한 줄에서 손님 찾기 — 설계서 3-2.
//   «정확히 같은» 닉네임·주문번호만. 비슷한 닉네임 추측은 하지 않는다(엉뚱한 손님에 붙는 게 더 위험).

/** 낱말 끝에 붙는 호칭·조사 — 「루비79님이」→「루비79」 */
const NAME_TAILS = ["님께서", "님한테", "님에게", "님께", "님이", "님은", "님도", "님", "씨", "고객님", "손님", "한테", "에게", "께서", "께", "이가", "은", "는", "이", "가", "을", "를", "도", "의", "랑", "하고"];

/** 메모 글에서 닉네임 후보 — 낱말마다 [원래 낱말, 호칭·조사 뗀 낱말…] 묶음(앞에 있을수록 우선).
 *   서버는 묶음마다 «먼저 맞는 것 하나»만 쓴다 → 「하늘이」라는 손님이 있으면 「하늘」로 잘못 붙지 않는다. */
export function memoNameGroups(body: unknown): string[][] {
  const words = text(body).split(/[\s,.!?·…~"'“”‘’()\[\]{}<>/|:;]+/).map((w) => w.trim()).filter(Boolean);
  const groups: string[][] = [];
  const ok = (v: string) => v.length >= 2 && v.length <= 30 && !/^[0-9]+$/.test(v) && !/^RURU-/i.test(v);
  for (const w of words) {
    if (!ok(w)) continue;
    const g = [w];
    for (const tail of NAME_TAILS) {
      if (w.length > tail.length && w.endsWith(tail)) {
        const v = w.slice(0, -tail.length);
        if (ok(v) && !g.includes(v)) g.push(v);
      }
    }
    groups.push(g);
    if (groups.length >= 20) break;
  }
  return groups;
}

/** 메모 글 속 주문번호(RURU-XXXX) — 대문자로. */
export function memoOrderCodes(body: unknown): string[] {
  const m = text(body).match(/RURU-[A-Z0-9]{4,20}/gi) || [];
  return Array.from(new Set(m.map((c) => c.toUpperCase()))).slice(0, 5);
}

/** 할 일 메모인가(끝낸 것 제외). */
export function isOpenTodo(m: Pick<AdminMemo, "is_todo" | "done_at">): boolean {
  return Boolean(m.is_todo) && !m.done_at;
}

/** 「오늘」·「3일째」 — 할 일이 적힌 뒤 지난 날(한국 날짜 기준). */
export function memoAgeDays(iso: unknown, now = Date.now()): number {
  const t = Date.parse(text(iso));
  if (!Number.isFinite(t)) return 0;
  const day = (ms: number) => Math.floor((ms + 9 * 3600 * 1000) / 86400000);
  return Math.max(0, day(now) - day(t));
}
