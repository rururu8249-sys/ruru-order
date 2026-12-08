// [2026-12-03] 관리자 메모 — 화면 쪽 읽기·쓰기(서버 주소 /api/admin-live/admin-memos 만 씀).
import type { AdminMemo } from "./adminMemo";

export const ADMIN_MEMOS_CHANGED = "ruru:admin-memos-changed";
export const notifyAdminMemosChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ADMIN_MEMOS_CHANGED));
};

async function readJson(res: Response) {
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || json.ok === false) throw new Error(String(json.message || "메모를 처리하지 못했어요."));
  return json;
}

export async function fetchAdminMemos(p: { keys?: string[]; groups?: string[]; codes?: string[] }): Promise<AdminMemo[]> {
  const qs = new URLSearchParams();
  if (p.keys?.length) qs.set("keys", p.keys.join(","));
  if (p.groups?.length) qs.set("groups", p.groups.join(","));
  if (p.codes?.length) qs.set("codes", p.codes.join(","));
  if (![...qs.keys()].length) return [];
  const json = await readJson(await fetch(`/api/admin-live/admin-memos?${qs}`, { cache: "no-store" }));
  return (json.memos as AdminMemo[]) || [];
}

export async function fetchRecentCustomerMemos(): Promise<AdminMemo[]> {
  const json = await readJson(await fetch(`/api/admin-live/admin-memos?recent=1`, { cache: "no-store" }));
  return (json.memos as AdminMemo[]) || [];
}

export type MemoCustomerHit = { id: number; youtube_nickname: string | null; customer_name: string | null; customer_phone: string | null; kakao_id: string | null };
export async function searchMemoCustomers(q: string): Promise<MemoCustomerHit[]> {
  const json = await readJson(await fetch(`/api/admin-live/admin-memos?q=${encodeURIComponent(q)}`, { cache: "no-store" }));
  return (json.customers as MemoCustomerHit[]) || [];
}

export async function addAdminMemo(body: { scope: "customer" | "order"; kakaoId?: string; phone?: string; nickname?: string; groupId?: string; code?: string; body: string }): Promise<AdminMemo> {
  const json = await readJson(await fetch(`/api/admin-live/admin-memos`, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify(body) }));
  notifyAdminMemosChanged();
  return json.memo as AdminMemo;
}

export async function deleteAdminMemo(id: number): Promise<void> {
  await readJson(await fetch(`/api/admin-live/admin-memos?id=${id}`, { method: "DELETE", cache: "no-store" }));
  notifyAdminMemosChanged();
}

export async function updateAdminMemo(id: number, body: string): Promise<AdminMemo> {
  const json = await readJson(await fetch(`/api/admin-live/admin-memos`, { method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ id, body }) }));
  notifyAdminMemosChanged();
  return json.memo as AdminMemo;
}
