// lib/issueActions.ts
// [2026-12-08 사장님 06:22 「주문상세에서 바로 고객이슈 해결완료 등도」] 고객이슈 탭과 주문상세가 «같은 코드»로
//   해결완료·미해결로·회수 신청함/도착을 처리하게 한 곳에 모은 것. 규칙은 고객이슈 탭 그대로 옮겼다(동작 동일).
//   · 해결완료: 환불·교환 이슈면 연결된 미완료 환불 기록을 확인창 뒤 먼저 완료(done_at) → 성공해야 이슈 resolve.
//     송금·카드취소·포인트 지급·재발송은 실행하지 않는다(기록만).
//   · 회수 신청함/도착: 환불 기록의 날짜·단계만(금액 안 보냄 → 금액 무접촉).
import { showAdminConfirm } from "./adminConfirm";
import { showAdminToast } from "./adminToast";
import { splitIssueBody } from "./issueBodyMeta";
import { transferCopyBlock } from "./refundLedger";
import { bankDisplayName } from "./parseBankAccount";
import { isCustomerIssueResolved } from "./customerIssueStatus";

type IssueTaskLike = {
  id?: unknown;
  body?: unknown;
  task_type?: string | null;
  raw_payload?: Record<string, unknown> | null;
  status?: unknown;
  resolved_at?: unknown;
};

export type IssueLedgerLike = {
  id?: unknown;
  admin_task_id?: unknown;
  order_lookup_code?: unknown;
  stage?: unknown;
  method?: unknown;
  amount_final?: unknown;
  done_at?: unknown;
  transferred_at?: unknown;
  return_requested_on?: unknown;
  return_received_on?: unknown;
  bank?: unknown;
  account_number?: unknown;
  account_holder?: unknown;
  adjustments?: Array<{ label?: unknown; amount?: unknown }> | null;
};

const clean = (v: unknown) => String(v ?? "").trim();

/** 교환·환불 처리 대상 이슈인가 — task_type(exchange/return/refund) 또는 유형 칩. */
export function isRefundKindTask(task: { task_type?: string | null; raw_payload?: Record<string, unknown> | null }): boolean {
  const extra = task.raw_payload?.issue_types;
  return [task.task_type, ...(Array.isArray(extra) ? extra : [])].some((value) =>
    ["exchange", "return", "refund"].includes(String(value ?? "").trim().toLowerCase())
  );
}

/** 이슈 본문의 「접두어: 값」 줄 값(예: 주문번호:). */
export function issueBodyField(task: IssueTaskLike, prefix: string): string {
  const text = String(task.body ?? "").replace(/\r\n/g, "\n");
  const line = text.split(/\n+/).map((l) => l.trim()).find((l) => l.startsWith(prefix));
  return line ? line.slice(prefix.length).trim() : "";
}

export function isIssueResolved(task: IssueTaskLike): boolean {
  return isCustomerIssueResolved(task);
}

/** 다음 진행 단계 버튼(회수 신청함 → 도착). 고객이슈 탭과 같은 규칙. */
export function issueNextStep(task: IssueTaskLike, ledger: IssueLedgerLike | null | undefined, opts?: { representative?: boolean; deleted?: boolean }): "requested" | "received" | null {
  if (isIssueResolved(task) || opts?.deleted || !isRefundKindTask(task) || opts?.representative === false || !ledger || !clean(ledger.id)) return null;
  if (["완료", "거절·취소"].includes(clean(ledger.stage)) || clean(ledger.transferred_at)) return null;
  const first = splitIssueBody(String(task.body ?? "")).memo.split("\n")[0].trim();
  if (/품절|주문\s?취소|챙기기 전/.test(first)) return null; // 돌려받을 물건이 없는 환불
  if (!clean(ledger.return_requested_on) && !clean(ledger.return_received_on)) return "requested";
  if (!clean(ledger.return_received_on)) return "received";
  return null;
}

function kstToday(): string {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
}

/** 「회수 신청함」/「도착」 — 오늘 날짜로 환불 기록의 날짜·단계만 바꾼다. 성공하면 true(안내 토스트 포함). */
export async function markIssueLedgerStep(ledgerId: string, step: "requested" | "received", who = "손님"): Promise<boolean> {
  const today = kstToday();
  const body = step === "requested"
    ? { id: ledgerId, stage: "회수 대기", return_requested_on: today }
    : { id: ledgerId, stage: "도착·검수", return_received_on: today };
  try {
    const res = await fetch("/api/admin-live/refund-ledger", { method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify(body) });
    const p = await res.json().catch(() => null);
    if (!res.ok || !p?.ok) { showAdminToast("기록하지 못했어요: " + (clean(p?.message) || `오류 ${res.status}`), "error"); return false; }
    showAdminToast(`${who || "손님"} ${step === "requested" ? "회수 신청" : "상품 도착"} ${today.slice(5).replace("-", ".")} 기록`, "success");
    return true;
  } catch {
    showAdminToast("기록하지 못했어요: 네트워크 오류", "error");
    return false;
  }
}

/** 해결완료 — 고객이슈 탭 「해결완료」와 같은 규칙. 성공하면 true. */
export async function resolveIssueWithLedger(task: IssueTaskLike, opts?: { resolvedNote?: string }): Promise<boolean> {
  const id = clean(task.id);
  if (!id) { showAdminToast("해결 처리할 고객이슈 ID가 없습니다."); return false; }

  const orderCode = issueBodyField(task, "주문번호:");
  let primary: IssueLedgerLike | null = null;
  if (isRefundKindTask(task)) {
    try {
      const query = orderCode ? `orderCodes=${encodeURIComponent(orderCode)}` : `taskIds=${encodeURIComponent(id)}`;
      const response = await fetch(`/api/admin-live/refund-ledger?${query}`, { cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok || !Array.isArray(payload.items)) throw new Error("환불·교환 기록을 확인하지 못했습니다.");
      const rows = (payload.items as IssueLedgerLike[]).filter((row) => orderCode ? clean(row.order_lookup_code) === orderCode : clean(row.admin_task_id) === id);
      const linked = rows.filter((row) => clean(row.admin_task_id) === id);
      const candidates = linked.length ? linked : rows.filter((row) => !clean(row.admin_task_id));
      if (candidates.length > 1 || (rows.length > 0 && candidates.length === 0)) {
        showAdminToast("연결된 환불·교환 기록이 여러 건이거나 다른 이슈에 연결되어 있습니다. 열기에서 처리할 기록을 확인해 주세요. 완료 상태는 변경하지 않았습니다.", "warning");
        return false;
      }
      primary = candidates[0] ?? null;
    } catch {
      showAdminToast("환불·교환 기록 조회에 실패했습니다. 완료 처리하지 않았으니 잠시 후 다시 시도해 주세요.", "warning");
      return false;
    }
  }
  const primaryIncomplete = !!primary && !clean(primary.done_at) && clean(primary.stage) !== "완료" && clean(primary.stage) !== "거절·취소";
  const confirmation = primary && clean(primary.id) && primaryIncomplete
    ? `${clean(primary.method) || "처리 방법 미등록"} · ${Number(primary.amount_final).toLocaleString("ko-KR")}원\n\n실제 환불·교환 처리를 마쳤나요?\n확인하면 연결된 장부와 고객이슈를 완료로 기록합니다. 이 버튼은 송금·카드취소·포인트 지급·재발송을 실행하지 않습니다.`
    : "이 고객이슈를 해결완료 처리할까요?\n고객이슈 상태만 변경하며 실제 환불·교환을 실행하지 않습니다.";
  const ok = await showAdminConfirm(confirmation, { title: "처리완료 확인", confirmText: "처리 확인 후 완료", cancelText: "돌아가기", tone: "warning" });
  if (!ok) return false;
  if (primary && clean(primary.id) && primaryIncomplete) {
    try {
      const lr = await fetch("/api/admin-live/refund-ledger", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: primary.id, mark_transferred: true, mark_done: true, stage: "완료" }),
      });
      const lp = await lr.json().catch(() => null);
      if (!(lr.ok && lp?.ok)) { showAdminToast("환불 기록 완료 처리 실패: " + (lp?.message || `오류 ${lr.status}`)); return false; }
    } catch (e) { showAdminToast("환불 기록 완료 처리 실패: " + (e instanceof Error ? e.message : "네트워크 오류")); return false; }
  }

  const response = await fetch("/api/admin-v2/admin-tasks", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, action: "resolve", resolved_note: opts?.resolvedNote || "고객관리에서 해결완료 처리" }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    showAdminToast("해결완료 처리 실패\n" + (payload?.message || "알 수 없는 오류"));
    return false;
  }
  window.dispatchEvent(new Event("ruru-admin-task-updated"));
  showAdminToast("고객이슈를 해결완료 처리했습니다.");
  return true;
}

/** 미해결로 — 실수로 누른 해결완료 되돌리기(이슈 상태만). */
export async function unresolveIssue(task: IssueTaskLike, note = "주문상세에서 미해결로"): Promise<boolean> {
  const id = clean(task.id);
  if (!id) return false;
  const response = await fetch("/api/admin-v2/admin-tasks", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, action: "restore", resolved_note: note }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) { showAdminToast("되돌리기 실패\n" + (payload?.message || "알 수 없는 오류"), "error"); return false; }
  window.dispatchEvent(new Event("ruru-admin-task-updated"));
  showAdminToast("미해결로 되돌렸습니다.", "success");
  return true;
}

/** 「이체정보 복사」 글 — 미완료·계좌이체·금액·계좌번호 있는 대표 기록만(아니면 ""). 고객이슈 탭과 같은 규칙. */
export function issueTransferText(task: IssueTaskLike, ledger: IssueLedgerLike | null | undefined, d: { representative?: boolean; nickname?: string; name?: string; products?: string }): string {
  if (!isRefundKindTask(task) || d.representative === false || !ledger) return "";
  const st = clean(ledger.stage);
  if (clean(ledger.done_at) || st === "완료" || st === "거절·취소") return "";
  if (clean(ledger.method) !== "계좌이체" || !(Number(ledger.amount_final) > 0) || !clean(ledger.account_number)) return "";
  const deduct = (ledger.adjustments || []).reduce((sum, a) => sum + (Number(a.amount) < 0 ? -Number(a.amount) : 0), 0);
  return transferCopyBlock({
    bankName: bankDisplayName(clean(ledger.bank)), account: ledger.account_number, holder: ledger.account_holder, amount: ledger.amount_final,
    nickname: d.nickname, name: d.name, orderCode: issueBodyField(task, "주문번호:"),
    products: d.products ?? issueBodyField(task, "대상상품:"), memo: splitIssueBody(String(task.body ?? "")).memo, deduct,
  });
}
