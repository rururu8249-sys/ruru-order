"use client";
// lib/adminTodoClient.ts
// [2026-12-10 할 일 목록] 화면에서 쓰는 할 일 숫자(메뉴 배지) — 1분마다 + 바뀌었다는 소식이 오면 다시 읽음.
import { useEffect, useState } from "react";
import { ADMIN_MEMOS_CHANGED } from "./adminMemoClient";

export const TODOS_CHANGED = "ruru:admin-todos-changed";
export const notifyTodosChanged = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(TODOS_CHANGED)); };

export type TodoCounts = { total: number; late: number; today: number };

export function useTodoCounts(): TodoCounts | null {
  const [counts, setCounts] = useState<TodoCounts | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/admin-live/todos?count=1", { cache: "no-store" });
        const j = await res.json().catch(() => null);
        if (alive && res.ok && j?.ok) setCounts(j.counts as TodoCounts);
      } catch { /* 배지만 안 바뀜 */ }
    };
    void load();
    const timer = window.setInterval(load, 60000);
    const re = () => { void load(); };
    window.addEventListener(TODOS_CHANGED, re);
    window.addEventListener(ADMIN_MEMOS_CHANGED, re);
    window.addEventListener("ruru-admin-task-updated", re);
    document.addEventListener("visibilitychange", re);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(TODOS_CHANGED, re);
      window.removeEventListener(ADMIN_MEMOS_CHANGED, re);
      window.removeEventListener("ruru-admin-task-updated", re);
      document.removeEventListener("visibilitychange", re);
    };
  }, []);
  return counts;
}
