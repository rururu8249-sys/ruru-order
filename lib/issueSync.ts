// lib/issueSync.ts
// [2026-12-13 사장님 「근본적으로」] 고객이슈 카드 = 진짜 기록(하나). 주문서 배지·물건챙기기 표시(orders.return_*)와
//   환불 장부 단계(refund_ledger.stage)는 «이슈 카드에서 계산해 다시 쓰는 사본»으로만 둔다.
//   실측(12/13): 이슈 유형을 바꾸거나 이슈를 지워도 주문서 배지가 안 바뀐 주문 6건(교환↔환불·기타 등) → 물건챙기기 「환불 · 챙기지 마세요」가 틀릴 수 있었음.
//   순수 함수만 — 서버(lib/issueSyncServer)가 읽은 행으로 «써야 할 값»을 정한다. 돈·포인트·입금·주문상태 칸 없음.
import { splitIssueBody } from "./issueBodyMeta";

type Row = Record<string, unknown>;
const s = (v: unknown) => String(v ?? "").trim();

export function bodyField(body: unknown, prefix: string): string {
  for (const line of String(body ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const t = line.trim();
    if (t.startsWith(prefix)) return t.slice(prefix.length).trim();
  }
  return "";
}

/** 이 이슈가 주문서 배지·물건챙기기 표시를 정하는 이슈인가: 주문상세 등록(옛 경로 포함)은 모든 유형, 탭 등록은 환불·반품·교환만. */
export function issueMarksOrder(task: Row): boolean {
  if (s(task.status) === "deleted") return false;
  const src = s(task.source);
  if (src === "order_return_flow" || src === "order_detail_customer_issue") return true;
  return ["refund", "return", "exchange"].includes(s(task.task_type).toLowerCase());
}

export function orderMarkLabel(taskType: unknown): string {
  const t = s(taskType).toLowerCase();
  if (t === "refund" || t === "return") return "반품(환불)";
  if (t === "exchange") return "반품(교환)";
  if (t === "shipping") return "출고";
  return "기타";
}

export type OrderMark = { return_status: string | null; return_reason: string | null };

/** 같은 주문의 이슈들 → 주문서에 써야 할 배지 값. 이슈가 하나도 없는 주문이면 null(손대지 않음 — 이슈 생기기 전 옛 기록 보존). */
export function decideOrderMark(orderCode: string, tasksForCode: Row[]): OrderMark | null {
  const mine = tasksForCode.filter((t) => bodyField(t.body, "주문번호:") === orderCode);
  if (mine.length === 0) return null;
  const live = mine.filter(issueMarksOrder).sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)));
  const top = live[0];
  if (!top) {
    // 이 주문에 배지를 정하던 이슈가 전부 지워짐 → 배지도 지움(주문상세 「기록 지우기」와 같은 결과)
    const hadMarking = mine.some((t) => { const src = s(t.source); return src === "order_return_flow" || src === "order_detail_customer_issue" || ["refund", "return", "exchange"].includes(s(t.task_type).toLowerCase()); });
    return hadMarking ? { return_status: null, return_reason: null } : null;
  }
  const label = orderMarkLabel(top.task_type);
  const target = bodyField(top.body, "대상상품:") || s(top.related_product) || "상품 지정 없음";
  const memo = splitIssueBody(String(top.body ?? "")).memo.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).join(" / ");
  return { return_status: label, return_reason: [`[${label}] 대상: ${target}`, memo ? `세부: ${memo}` : ""].filter(Boolean).join("\n") };
}

const CLOSED_BY_DELETE = "이슈 삭제로 닫힘";
const CLOSED_BY_RESOLVE = "해결완료로 닫힘";

export type LedgerPatch = { id: string; stage: string; done_at?: string | null; next_action: string | null };

/** 이슈를 지우기/해결완료/되살리기 했을 때 그 이슈에 붙은 환불 장부가 따라갈 값. 사람이 직접 끝낸 장부는 안 건드린다. */
export function decideLedgerPatches(action: "hide" | "resolve" | "restore", ledgers: Row[], nowIso: string): LedgerPatch[] {
  const out: LedgerPatch[] = [];
  for (const l of ledgers) {
    const id = s(l.id);
    if (!id) continue;
    const stage = s(l.stage);
    const closed = !!s(l.done_at) || stage === "완료" || stage === "거절·취소";
    const note = s(l.next_action);
    if (action === "hide" && !closed) out.push({ id, stage: "거절·취소", next_action: `${CLOSED_BY_DELETE} (이전: ${stage || "접수"})` });
    else if (action === "resolve" && !closed) out.push({ id, stage: "완료", done_at: nowIso, next_action: `${CLOSED_BY_RESOLVE} (이전: ${stage || "접수"})` });
    else if (action === "restore") {
      const m = note.match(/^(이슈 삭제로 닫힘|해결완료로 닫힘) \(이전: (.+)\)$/);
      if (m) out.push({ id, stage: m[2], ...(m[1] === CLOSED_BY_RESOLVE ? { done_at: null } : {}), next_action: null });
    }
  }
  return out;
}

function targetOf(reason: unknown): string {
  const m = String(reason ?? "").match(/대상:\s*([^\n]*)/);
  return m ? m[1].trim() : "";
}
/** 주문 줄의 배지가 이미 맞는가 — 유형과 «대상 상품»만 비교(세부 메모 글자 차이로는 다시 쓰지 않음). */
export function orderMarkSame(row: { return_status?: unknown; return_reason?: unknown }, mark: OrderMark): boolean {
  const st = (row.return_status ?? null) === null || String(row.return_status).trim() === "" ? null : String(row.return_status).trim();
  if (st !== mark.return_status) return false;
  if (mark.return_status === null) return true;
  return targetOf(row.return_reason) === targetOf(mark.return_reason);
}
