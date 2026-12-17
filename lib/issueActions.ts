// lib/issueActions.ts
// [2026-12-08 사장님 06:22 「주문상세에서 바로 고객이슈 해결완료 등도」] 고객이슈 탭과 주문상세가 «같은 코드»로
//   해결완료·미해결로·회수 신청함/도착을 처리하게 한 곳에 모은 것. 규칙은 고객이슈 탭 그대로 옮겼다(동작 동일).
//   · 해결완료: 환불·교환 이슈면 연결된 미완료 환불 기록을 확인창 뒤 먼저 완료(done_at) → 성공해야 이슈 resolve.
//     송금·카드취소·포인트 지급·재발송은 실행하지 않는다(기록만).
//   · 회수 신청함/도착: 환불 기록의 날짜·단계만(금액 안 보냄 → 금액 무접촉).
import { showAdminConfirm } from "./adminConfirm";
import { showAdminToast } from "./adminToast";
import { splitIssueBody } from "./issueBodyMeta";
import { transferCopyBlock, ledgerHasExchangePart } from "./refundLedger";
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
  /** [2026-12-10] PG사 카드취소 요청일·취소 확인일, 업체 반납일(기록 전용 — supabase/sql/refund_ledger_steps_20261210.sql) */
  card_cancel_requested_on?: unknown;
  card_cancel_done_on?: unknown;
  vendor_returned_on?: unknown;
  bank?: unknown;
  account_number?: unknown;
  account_holder?: unknown;
  adjustments?: Array<{ label?: unknown; amount?: unknown }> | null;
  /** [2026-12-17] 환불 기록 안에 교환 상품이 같이 든 건 판정용(줄의 kind) */
  kind?: unknown;
  product_snapshot?: unknown;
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

/** [2026-12-10 사장님 「카드취소 요청했는지·반품 신청·도착·업체 반납」] 기록 단계 — 누르면 오늘 날짜만 찍힌다(돈 무접촉). */
export type IssueStep = "requested" | "received" | "vendor" | "cardRequested" | "cardDone";
export const ISSUE_STEP_LABEL: Record<IssueStep, string> = {
  // [12-16 사장님 「…했어요는 완료한 느낌」] 아직 안 한 일 → 누르면 체크(오늘 날짜). 한 단계는 회색 「✓ 회수 신청 12/13」.
  requested: "회수 신청 체크",
  received: "도착 체크",
  vendor: "업체 반납 체크",
  cardRequested: "카드취소 요청 체크",
  cardDone: "카드취소 확인 체크",
};
export const ISSUE_STEP_QUESTION: Record<IssueStep, string> = {
  requested: "회수 신청했나요?",
  received: "물건 도착했나요?",
  vendor: "업체에 반납했나요?",
  cardRequested: "PG사에 카드취소 요청했나요?",
  cardDone: "카드취소 됐나요?",
};

/** 돌려받을 물건이 없는 메모인지(품절·재고없음·주문취소·챙기기 전·배송 분실·미수령) — 메모 첫 줄 기준(사유 칩이 메모 첫머리를 정함) */
export function memoNoReturn(memo: string): boolean {
  const first = String(memo ?? "").split("\n")[0].trim();
  return /품절|재고\s?없|주문\s?취소|챙기기 전|분실|미수령|못\s?받|안\s?왔|사라졌|배송\s?사고/.test(first);
}
export function issueNoReturn(task: IssueTaskLike): boolean {
  return memoNoReturn(splitIssueBody(String(task.body ?? "")).memo);
}

/** 등록 때 「업체에 반납해야 해요」 체크(admin_tasks.raw_payload.vendor_return) */
export function issueVendorReturn(task: IssueTaskLike): { needed: boolean; name: string } {
  const v = task.raw_payload && typeof task.raw_payload === "object" ? (task.raw_payload as Record<string, unknown>).vendor_return : null;
  if (!v || typeof v !== "object") return { needed: false, name: "" };
  const o = v as Record<string, unknown>;
  return { needed: o.needed === true, name: clean(o.name).slice(0, 40) };
}

/** 업체에 반납해야 하는데 아직 안 한 건(삭제·회수 없는 사유 제외). 「업체 반납 대기」 칸·다음 단계가 같은 규칙. */
export function vendorReturnPending(task: IssueTaskLike, ledger: IssueLedgerLike | null | undefined): boolean {
  if (!isRefundKindTask(task) || issueNoReturn(task) || !issueVendorReturn(task).needed) return false;
  return !clean(ledger?.vendor_returned_on);
}

/** 다음 기록 단계 — 회수 신청 → 도착 → (업체 반납) → (카드면 카드취소 요청 → 확인). 그다음은 돈 보내기·교환품 보내기·해결완료(기존 버튼).
 *  돌려받을 물건이 없으면 회수·도착·반납을 건너뛴다. 고객이슈 탭·주문상세·할 일이 같은 규칙. */
export function issueNextStep(task: IssueTaskLike, ledger: IssueLedgerLike | null | undefined, opts?: { representative?: boolean; deleted?: boolean }): IssueStep | null {
  if (opts?.deleted || !isRefundKindTask(task) || opts?.representative === false || !ledger || !clean(ledger.id)) return null;
  // [12-16 사장님 「환불·교환 끝나도 업체 반납 남은 건 따로」] 해결완료·환불 끝·돈 보냄이어도 업체 반납이 남았으면 그 단계만 남긴다.
  const vendorLeft = vendorReturnPending(task, ledger);
  if (isIssueResolved(task)) return vendorLeft ? "vendor" : null;
  if (["완료", "거절·취소"].includes(clean(ledger.stage)) || clean(ledger.done_at)) return vendorLeft ? "vendor" : null;
  if (clean(ledger.transferred_at) && clean(ledger.method) !== "카드취소") return vendorLeft ? "vendor" : null; // 돈 보낸 기록이면 남은 건 해결완료뿐(예전 규칙)
  if (!issueNoReturn(task)) {
    if (!clean(ledger.return_requested_on) && !clean(ledger.return_received_on)) return "requested";
    if (!clean(ledger.return_received_on)) return "received";
    if (issueVendorReturn(task).needed && !clean(ledger.vendor_returned_on)) return "vendor";
  }
  if (clean(ledger.method) === "카드취소") {
    if (!clean(ledger.card_cancel_requested_on) && !clean(ledger.card_cancel_done_on)) return "cardRequested";
    if (!clean(ledger.card_cancel_done_on)) return "cardDone";
  }
  return null;
}

function kstToday(): string {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
}

/** 「회수 신청함」/「도착」 — 오늘 날짜로 환불 기록의 날짜·단계만 바꾼다. 성공하면 true(안내 토스트 포함). */
export async function markIssueLedgerStep(ledgerId: string, step: IssueStep, who = "손님"): Promise<boolean> {
  const today = kstToday();
  const body: Record<string, unknown> =
    step === "requested" ? { id: ledgerId, stage: "회수 대기", return_requested_on: today }
      : step === "received" ? { id: ledgerId, stage: "도착·검수", return_received_on: today }
        : step === "vendor" ? { id: ledgerId, vendor_returned_on: today }
          : step === "cardRequested" ? { id: ledgerId, card_cancel_requested_on: today }
            : { id: ledgerId, card_cancel_done_on: today };
  try {
    const res = await fetch("/api/admin-live/refund-ledger", { method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify(body) });
    const p = await res.json().catch(() => null);
    if (!res.ok || !p?.ok) { showAdminToast("기록하지 못했어요: " + (clean(p?.message) || `오류 ${res.status}`), "error"); return false; }
    const what = step === "requested" ? "회수 신청" : step === "received" ? "상품 도착" : step === "vendor" ? "업체 반납" : step === "cardRequested" ? "카드취소 요청" : "카드취소 확인";
    showAdminToast(`${who || "손님"} ${what} ${today.slice(5).replace("-", ".")} 기록`, "success");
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
  // [2026-12-13 사장님 「문장 헷갈림」] 확인창은 «무엇을 끝냈는지» 한 줄로. 동작(장부 완료 → 이슈 해결) 무변경.
  const m = clean(primary?.method);
  const amt = Number(primary?.amount_final) || 0;
  const withExchange = ledgerHasExchangePart(primary); // 환불 + 교환 같이 든 이슈 → 교환품도 보냈는지 같이 묻는다
  const q = !primaryIncomplete ? { body: "이 고객이슈를 끝낼까요?", ok: "해결완료" }
    : withExchange && m === "계좌이체" ? { body: `${amt.toLocaleString("ko-KR")}원 보내고, 교환품도 보냈나요?`, ok: "둘 다 했어요 · 해결완료" }
    : withExchange ? { body: "환불 처리하고, 교환품도 보냈나요?", ok: "둘 다 했어요 · 해결완료" }
    : m === "계좌이체" ? { body: `${amt.toLocaleString("ko-KR")}원 보냈나요?`, ok: "보냈어요 · 해결완료" }
      : m === "카드취소" ? { body: "페이스터에서 카드 취소했나요?", ok: "취소했어요 · 해결완료" }
        : m === "포인트" ? { body: `포인트 ${amt.toLocaleString("ko-KR")}원 지급했나요?`, ok: "지급했어요 · 해결완료" }
          : m === "교환재발송" ? { body: "교환품 보냈나요?", ok: "보냈어요 · 해결완료" }
            : { body: "이 고객이슈를 끝낼까요?", ok: "해결완료" };
  const ok = await showAdminConfirm(q.body, { title: "해결완료", confirmText: q.ok, cancelText: "아직이요", tone: "info" });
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
  showAdminToast("해결완료했어요", "success");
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
  showAdminToast("미해결로 되돌렸어요", "success");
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
