// lib/issueChecklist.ts
// [2026-12-19 사장님 「해결완료 누르면 업체반납대기에 또 남고 또 눌러야 하고 복잡해 — 정말 심플하게」]
//   고객이슈 «할 일»을 체크칸 한 줄로: 회수 신청 · 도착 · 업체 반납 · (돈 보냄 / 카드취소 / 교환품 보냄).
//   순서 없이 아무 칸이나 누르고, 필요한 칸이 다 체크되면 저절로 완료(해결완료 버튼·업체 반납 대기 칸 없음).
//   체크 = 환불 기록(refund_ledger)의 날짜·시각만 남김(돈·포인트는 실제로 안 움직임 — 예전 버튼과 같은 저장).
import { showAdminConfirm } from "./adminConfirm";
import { showAdminToast } from "./adminToast";
import { ledgerHasExchangePart } from "./refundLedger";
import { isIssueResolved, isRefundKindTask, issueNoReturn, issueVendorReturn, type IssueLedgerLike } from "./issueActions";

type TaskLike = Parameters<typeof isRefundKindTask>[0] & { id?: unknown; body?: unknown; status?: unknown; resolved_at?: unknown };

export type CheckKey = "requested" | "received" | "vendor" | "cardRequested" | "cardDone" | "money";
export type CheckItem = {
  key: CheckKey;
  label: string;
  done: boolean;
  /** 체크한 날 M/D (모르면 "") */
  date: string;
  /** 아직 못 누르는 이유(금액·계좌 입력 전) — 누르면 처리창을 연다 */
  blocked?: string;
};

const s = (v: unknown) => String(v ?? "").trim();
const md = (v: unknown) => {
  const raw = s(v);
  if (!raw) return "";
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${Number(m[2])}/${Number(m[3])}`;
  const d = new Date(raw.includes("T") ? raw : raw.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`;
};
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

export function ledgerCompleted(l: IssueLedgerLike | null | undefined): boolean {
  const st = s(l?.stage);
  return !!s(l?.done_at) || st === "완료";
}

/** 이 이슈의 체크칸들. 환불·교환 이슈의 «대표» 기록일 때만(아니면 빈 배열 → 예전처럼 해결완료 버튼). */
export function issueChecklist(task: TaskLike, ledger: IssueLedgerLike | null | undefined, opts?: { representative?: boolean }): CheckItem[] {
  if (!isRefundKindTask(task) || !ledger || !s(ledger.id) || opts?.representative === false) return [];
  if (s(ledger.stage) === "거절·취소") return [];
  const out: CheckItem[] = [];
  const completed = ledgerCompleted(ledger);
  if (!issueNoReturn(task)) {
    const req = s(ledger.return_requested_on) || s(ledger.return_received_on);
    out.push({ key: "requested", label: "회수 신청", done: !!req, date: md(ledger.return_requested_on) || md(ledger.return_received_on) });
    out.push({ key: "received", label: "도착", done: !!s(ledger.return_received_on), date: md(ledger.return_received_on) });
    const v = issueVendorReturn(task);
    if (v.needed) out.push({ key: "vendor", label: v.name ? `업체 반납 · ${v.name}` : "업체 반납", done: !!s(ledger.vendor_returned_on), date: md(ledger.vendor_returned_on) });
  }
  const kind = s(ledger.kind);
  const method = s(ledger.method);
  const amt = Number(ledger.amount_final) || 0;
  const sent = completed || !!s(ledger.transferred_at);
  const sentDate = md(ledger.transferred_at) || md(ledger.done_at);
  const exchangeOnly = kind === "교환" || kind === "재발송" || method === "교환재발송";
  const withExchange = !exchangeOnly && ledgerHasExchangePart(ledger);
  if (exchangeOnly) {
    out.push({ key: "money", label: "교환품 보냄", done: sent, date: sentDate });
  } else if (method === "카드취소") {
    out.push({ key: "cardRequested", label: "카드취소 요청", done: completed || !!s(ledger.card_cancel_requested_on) || !!s(ledger.card_cancel_done_on), date: md(ledger.card_cancel_requested_on) });
    out.push({ key: "cardDone", label: "카드취소 확인", done: completed || !!s(ledger.card_cancel_done_on), date: md(ledger.card_cancel_done_on) });
    if (withExchange) out.push({ key: "money", label: "교환품 보냄", done: sent, date: sentDate });
  } else if (method === "포인트") {
    out.push({ key: "money", label: amt > 0 ? `포인트 ${won(amt)} 지급` : "포인트 지급", done: sent, date: sentDate, blocked: !sent && amt <= 0 ? "포인트 금액 입력 전" : undefined });
  } else if (method === "없음") {
    if (withExchange) out.push({ key: "money", label: "교환품 보냄", done: sent, date: sentDate });
  } else {
    const label = `${amt > 0 ? won(amt) : "돈"} 보냄${withExchange ? " · 교환품 보냄" : ""}`;
    const blocked = sent ? undefined : amt <= 0 ? "환불 금액 입력 전" : !s(ledger.account_number) ? `${won(amt)} · 계좌 입력 전` : undefined;
    out.push({ key: "money", label, done: sent, date: sentDate, blocked });
  }
  return out;
}

export const checklistLeft = (items: CheckItem[]) => items.filter((i) => !i.done);

/** 진행 중에 남길 이슈인가 — 아직 해결 안 됐거나, 해결됐어도 체크칸이 남았으면(예전에 해결완료 눌러 둔 업체 반납 등). */
export function issueStillOpen(task: TaskLike, items: CheckItem[]): boolean {
  if (!isIssueResolved(task)) return true;
  return items.length > 0 && checklistLeft(items).length > 0;
}

async function patchLedger(body: Record<string, unknown>): Promise<IssueLedgerLike | null> {
  try {
    const res = await fetch("/api/admin-live/refund-ledger", { method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify(body) });
    const p = await res.json().catch(() => null);
    if (!res.ok || !p?.ok) { showAdminToast("기록하지 못했어요: " + (s(p?.message) || `오류 ${res.status}`), "error"); return null; }
    return (p.item || {}) as IssueLedgerLike;
  } catch {
    showAdminToast("기록하지 못했어요: 네트워크 오류", "error");
    return null;
  }
}

function kstToday(): string {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
}

const DATE_FIELD: Partial<Record<CheckKey, string>> = {
  requested: "return_requested_on", received: "return_received_on", vendor: "vendor_returned_on",
  cardRequested: "card_cancel_requested_on", cardDone: "card_cancel_done_on",
};

/** 체크칸 하나 누르기 — 체크(또는 날짜 칸이면 체크 지우기). 다 체크되면 저절로 완료.
 *  돌려주는 값: 무언가 바뀌었으면 true(목록 다시 읽기). */
export async function toggleIssueCheck(task: TaskLike, ledger: IssueLedgerLike, key: CheckKey, who = "손님"): Promise<boolean> {
  const id = s(ledger.id);
  if (!id) return false;
  const items = issueChecklist(task, ledger);
  const item = items.find((i) => i.key === key);
  if (!item) return false;

  // 이미 체크된 칸 → 날짜 칸만 지울 수 있다(돈 보냄은 기록이 남아야 해서 처리창 「정보 수정」에서)
  if (item.done) {
    const field = DATE_FIELD[key];
    if (!field || ledgerCompleted(ledger)) { showAdminToast("이미 끝난 칸이에요. 고치려면 줄을 눌러 「정보 수정」에서 바꿔 주세요.", "info"); return false; }
    const ok = await showAdminConfirm(`「${item.label}」 체크를 지울까요?`, { title: "체크 지우기", confirmText: "지우기", cancelText: "그대로 두기", tone: "info" });
    if (!ok) return false;
    const body: Record<string, unknown> = { id, [field]: null };
    if (key === "requested" && s(ledger.return_received_on)) body.return_received_on = null;
    return !!(await patchLedger(body));
  }

  let patched: IssueLedgerLike | null = null;
  if (key === "money") {
    const ok = await showAdminConfirm(`${item.label.replace(/ 보냄/g, "").replace(/ 지급$/, "")} — ${item.label.includes("지급") ? "지급했나요?" : "보냈나요?"}`, { title: "체크", confirmText: "네, 했어요", cancelText: "아직이요", tone: "info" });
    if (!ok) return false;
    patched = await patchLedger({ id, mark_transferred: true });
  } else {
    const field = DATE_FIELD[key]!;
    const body: Record<string, unknown> = { id, [field]: kstToday() };
    if (key === "requested") body.stage = "회수 대기";
    if (key === "received") { body.stage = "도착·검수"; if (!s(ledger.return_requested_on)) body.return_requested_on = kstToday(); }
    patched = await patchLedger(body);
  }
  if (!patched) return false;

  const merged = { ...ledger, ...patched } as IssueLedgerLike;
  const left = checklistLeft(issueChecklist(task, merged));
  if (left.length > 0) { showAdminToast(`${who} ${item.label} 체크`, "success"); return true; }

  // 다 끝남 → 환불 기록 완료 + 이슈 완료(예전 해결완료와 같은 저장)
  if (!ledgerCompleted(merged)) {
    const done = await patchLedger({ id, mark_transferred: !s(merged.transferred_at) || undefined, mark_done: true, stage: "완료" });
    if (!done) return true;
  }
  if (!isIssueResolved(task) && s(task.id)) {
    try {
      const res = await fetch("/api/admin-v2/admin-tasks", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: task.id, action: "resolve", resolved_note: "체크칸을 다 채워 저절로 완료" }) });
      const p = await res.json().catch(() => null);
      if (!res.ok || !p?.ok) { showAdminToast("체크는 됐는데 완료로 옮기지 못했어요: " + (s(p?.message) || `오류 ${res.status}`), "warning"); return true; }
    } catch { showAdminToast("체크는 됐는데 완료로 옮기지 못했어요: 네트워크 오류", "warning"); return true; }
  }
  window.dispatchEvent(new Event("ruru-admin-task-updated"));
  showAdminToast(`${who} — 다 끝나서 완료로 옮겼어요`, "success");
  return true;
}
