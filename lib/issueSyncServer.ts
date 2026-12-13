// lib/issueSyncServer.ts — 서버 전용. 고객이슈 카드가 바뀔 때마다 사본(주문서 배지·환불 장부 단계)을 다시 맞춘다.
//   어떤 화면에서 바꾸든 admin-tasks 주소를 지나므로 여기 한 곳에서 맞추면 어긋날 길이 없다.
//   쓰는 칸: orders.return_status·return_reason·return_updated_at / refund_ledger.stage·done_at·next_action — 돈·포인트·입금·주문상태 칸 없음.
//   실패해도 이슈 저장은 그대로(로그만) — 다음 저장 때 다시 맞춰진다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { bodyField, decideLedgerPatches, decideOrderMark, orderMarkSame } from "./issueSync";

type Row = Record<string, unknown>;

export async function syncOrderMarkForCode(sb: SupabaseClient, orderCode: string): Promise<"updated" | "same" | "skip"> {
  const code = String(orderCode || "").trim();
  if (!/^[A-Z0-9-]{6,40}$/.test(code)) return "skip";
  const { data: tasks, error } = await sb.from("admin_tasks").select("id,created_at,status,source,task_type,body,related_product").ilike("body", `%주문번호: ${code}%`);
  if (error) throw new Error("이슈 조회 실패: " + error.message);
  const mark = decideOrderMark(code, (tasks || []) as Row[]);
  if (!mark) return "skip";
  const { data: rows, error: rErr } = await sb.from("orders").select("id,is_deleted,return_status,return_reason").eq("order_lookup_code", code);
  if (rErr) throw new Error("주문 조회 실패: " + rErr.message);
  const live = (rows || []).filter((r: Row) => r.is_deleted !== true);
  const ids = live.filter((r: Row) => !orderMarkSame(r, mark)).map((r: Row) => Number(r.id)).filter((n) => Number.isFinite(n) && n > 0);
  if (ids.length === 0) return "same";
  const payload = mark.return_status === null
    ? { return_status: null, return_reason: null, return_amount: null, return_updated_at: null }
    : { return_status: mark.return_status, return_reason: mark.return_reason, return_updated_at: new Date().toISOString() };
  const { error: uErr } = await sb.from("orders").update(payload).in("id", ids);
  if (uErr) throw new Error("주문 배지 저장 실패: " + uErr.message);
  return "updated";
}

export async function syncLedgerForTask(sb: SupabaseClient, taskId: string, action: "hide" | "resolve" | "restore"): Promise<number> {
  const { data, error } = await sb.from("refund_ledger").select("id,stage,done_at,next_action").eq("admin_task_id", taskId);
  if (error) throw new Error("환불 장부 조회 실패: " + error.message);
  const patches = decideLedgerPatches(action, (data || []) as Row[], new Date().toISOString());
  for (const p of patches) {
    const { id, ...rest } = p;
    const { error: uErr } = await sb.from("refund_ledger").update({ ...rest, updated_at: new Date().toISOString() }).eq("id", id);
    if (uErr) throw new Error("환불 장부 저장 실패: " + uErr.message);
  }
  return patches.length;
}

/** admin-tasks 저장 뒤 한 번 부른다. 실패는 삼키고 이유만 돌려준다. */
export async function syncAfterIssueChange(sb: SupabaseClient, task: Row | null | undefined, action?: "hide" | "resolve" | "restore" | "update" | "create"): Promise<string | null> {
  if (!task) return null;
  try {
    if (action === "hide" || action === "resolve" || action === "restore") await syncLedgerForTask(sb, String(task.id ?? ""), action);
    const code = bodyField(task.body, "주문번호:");
    if (code) await syncOrderMarkForCode(sb, code);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[issue-sync]", msg);
    return msg;
  }
}
