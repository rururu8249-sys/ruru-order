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

export async function addAdminMemo(body: { scope: "customer" | "order" | "note"; kakaoId?: string; phone?: string; nickname?: string; groupId?: string; code?: string; body: string; todo?: boolean }): Promise<AdminMemo> {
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

// ─────────────────────────────────────────────────────────────
// [2026-12-10] 할 일 · 검색창(⌘K)

export async function setMemoDone(id: number, done: boolean): Promise<AdminMemo> {
  const json = await readJson(await fetch(`/api/admin-live/admin-memos`, { method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ id, done }) }));
  notifyAdminMemosChanged();
  return json.memo as AdminMemo;
}

export async function setMemoTodo(id: number, todo: boolean): Promise<AdminMemo> {
  const json = await readJson(await fetch(`/api/admin-live/admin-memos`, { method: "PATCH", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ id, todo }) }));
  notifyAdminMemosChanged();
  return json.memo as AdminMemo;
}

export async function fetchTodoMemos(): Promise<AdminMemo[]> {
  const json = await readJson(await fetch(`/api/admin-live/admin-memos?todos=1`, { cache: "no-store" }));
  return (json.memos as AdminMemo[]) || [];
}

export type QuickCustomer = { id: number; youtube_nickname: string | null; customer_name: string | null; customer_phone: string | null; kakao_id: string | null };
export type QuickOrder = { code: string; groupId: string; nickname: string; name: string; products: string[]; createdAt: string };
export type QuickIssue = { id: number; type: string; status: string; nickname: string; product: string; code: string; memo: string; createdAt: string };
export type QuickSearchResult = { customers: QuickCustomer[]; orders: QuickOrder[]; issues: QuickIssue[]; memos: AdminMemo[] };

export async function quickSearch(q: string, signal?: AbortSignal): Promise<QuickSearchResult> {
  const json = await readJson(await fetch(`/api/admin-live/quick-search?q=${encodeURIComponent(q)}`, { cache: "no-store", signal }));
  return { customers: (json.customers as QuickCustomer[]) || [], orders: (json.orders as QuickOrder[]) || [], issues: (json.issues as QuickIssue[]) || [], memos: (json.memos as AdminMemo[]) || [] };
}

export async function quickHome(): Promise<{ todoCount: number; memos: AdminMemo[] }> {
  const json = await readJson(await fetch(`/api/admin-live/quick-search?home=1`, { cache: "no-store" }));
  return { todoCount: Number(json.todoCount) || 0, memos: (json.memos as AdminMemo[]) || [] };
}

export type MemoCandidate = { kakao_id: string; customer_phone: string; nickname: string; name: string; via: string };
export async function detectMemoCustomers(body: string, signal?: AbortSignal): Promise<MemoCandidate[]> {
  const json = await readJson(await fetch(`/api/admin-live/quick-search`, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal, body: JSON.stringify({ detect: body }) }));
  return (json.candidates as MemoCandidate[]) || [];
}
