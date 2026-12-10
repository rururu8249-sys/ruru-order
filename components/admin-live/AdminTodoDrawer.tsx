"use client";

// [2026-12-10 메모·할 일 설계 2단계] 할 일 창 — 설계서: 작업기록/2026-12-10_메모_할일_통합검색_설계서.md §3-3
//   진행 중 고객이슈의 다음 단계 + 「할 일이에요」 메모 + 예전 AI 메모장 할 일을 한 목록으로.
//   늦은 것(7일↑ 빨강) / 오늘 / 나머지. 줄마다 «무엇을 확인하나» 한 줄 + 버튼 하나.
//   버튼은 기존 함수·주소만 부른다(장부 날짜·단계 = markIssueLedgerStep, 해결완료 = resolveIssueWithLedger,
//   메모 체크 = admin-memos, AI 메모 체크 = assistant-memos). 돈·주문·입금·포인트 무접촉.
import { useCallback, useEffect, useState } from "react";
import AdminLiveSideDrawer from "./AdminLiveSideDrawer";
import { showAdminToast } from "@/lib/adminToast";
import { markIssueLedgerStep, resolveIssueWithLedger } from "@/lib/issueActions";
import { setMemoDone, ADMIN_MEMOS_CHANGED } from "@/lib/adminMemoClient";
import { requestIssueOpen } from "@/lib/issueOpenRequest";
import type { TodoGroup, TodoItem } from "@/lib/adminTodo";
import { notifyTodosChanged, TODOS_CHANGED } from "@/lib/adminTodoClient";

const GROUP_LABEL: Record<TodoGroup, string> = { late: "늦은 것 · 7일 넘음", today: "오늘 생긴 것", rest: "진행 중" };
const KIND_TONE: Record<string, string> = {
  교환: "bg-info-bg text-info-tx",
  환불: "bg-warn-bg text-warn-tx",
  기타: "bg-surface-2 text-ink-soft",
  메모: "bg-surface-2 text-ink-soft",
};

export default function AdminTodoDrawer({ onClose, onGoIssues, onSearch, onWrite, onOldMemos }: {
  onClose: () => void; onGoIssues: () => void;
  /** [2026-12-10 메뉴 합치기] 찾기(⌘K 검색창) · 메모 적기 · 예전 메모장 */
  onSearch?: () => void; onWrite?: () => void; onOldMemos?: () => void;
}) {
  const [items, setItems] = useState<TodoItem[] | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin-live/todos", { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.message || "불러오기 실패");
      setItems(j.items as TodoItem[]);
      setFailed("");
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "불러오기 실패");
    }
  }, []);

  useEffect(() => {
    void load();
    const re = () => { void load(); };
    window.addEventListener(TODOS_CHANGED, re);
    window.addEventListener(ADMIN_MEMOS_CHANGED, re);
    window.addEventListener("ruru-admin-task-updated", re);
    return () => {
      window.removeEventListener(TODOS_CHANGED, re);
      window.removeEventListener(ADMIN_MEMOS_CHANGED, re);
      window.removeEventListener("ruru-admin-task-updated", re);
    };
  }, [load]);

  const done = () => { notifyTodosChanged(); void load(); };

  const openIssue = (it: TodoItem, action: "process" | "pull" | "open") => {
    requestIssueOpen({ taskId: it.id, action, orderCode: it.orderCode, nickname: it.nickname });
    onGoIssues();
    onClose();
  };

  const run = async (it: TodoItem) => {
    if (busy) return;
    if (it.action === "process" || it.action === "pull" || it.action === "open") { openIssue(it, it.action); return; }
    setBusy(it.key);
    try {
      if (it.action === "requested" || it.action === "received") {
        if (!it.ledgerId) throw new Error("환불·교환 기록을 못 찾았어요");
        const ok = await markIssueLedgerStep(it.ledgerId, it.action);
        if (!ok) throw new Error("저장 실패");
        showAdminToast(it.action === "requested" ? "회수 신청함으로 적었어요" : "도착으로 적었어요", "success");
        window.dispatchEvent(new Event("ruru-admin-task-updated"));
        done();
      } else if (it.action === "resolve") {
        if (it.task && (await resolveIssueWithLedger(it.task))) { window.dispatchEvent(new Event("ruru-admin-task-updated")); done(); }
      } else if (it.action === "memo") {
        await setMemoDone(Number(it.id), true);
        done();
      } else if (it.action === "ai") {
        const res = await fetch("/api/admin-live/assistant-memos", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: it.id, status: "done" }) });
        if (!res.ok) throw new Error("저장 실패");
        done();
      }
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "처리 실패", "error");
    } finally {
      setBusy("");
    }
  };

  const resolveOnly = async (it: TodoItem) => {
    if (busy || !it.task) return;
    setBusy(it.key);
    try {
      if (await resolveIssueWithLedger(it.task)) { window.dispatchEvent(new Event("ruru-admin-task-updated")); done(); }
    } finally { setBusy(""); }
  };

  const groups: TodoGroup[] = ["late", "today", "rest"];
  const isCheck = (it: TodoItem) => it.action === "memo" || it.action === "ai";

  return (
    <AdminLiveSideDrawer title={items ? `할 일·메모 · 할 일 ${items.length}` : "할 일·메모"} width={560} onClose={onClose}>
      <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {failed ? (
          <div className="rounded-lg bg-danger-bg px-3 py-2 text-[13px] text-danger-tx">
            {failed} <button type="button" onClick={() => void load()} className="ml-2 underline">다시</button>
          </div>
        ) : null}
        {!items && !failed ? <p className="py-10 text-center text-[13px] text-ink-mute">불러오는 중…</p> : null}
        {items && items.length === 0 ? (
          <p className="py-12 text-center text-[14px] text-ink-mute">오늘 할 일 없음</p>
        ) : null}
        {items && groups.map((g) => {
          const list = items.filter((i) => i.group === g);
          if (!list.length) return null;
          return (
            <section key={g} className="mb-4">
              <h3 className={`mb-1.5 text-[13px] font-bold ${g === "late" ? "text-danger-tx" : "text-ink-soft"}`}>
                {GROUP_LABEL[g]} <span className="tabular-nums">{list.length}</span>
              </h3>
              <ul className="divide-y divide-line-soft rounded-xl border border-line">
                {list.map((it) => (
                  <li key={it.key} className="flex items-start gap-3 px-3 py-2.5">
                    {isCheck(it) ? (
                      <button type="button" aria-label="끝냄" disabled={busy === it.key} onClick={() => void run(it)}
                        className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"><span className="h-6 w-6 rounded-full border-2 border-ink-mute hover:border-ink" /></button>
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                        <span className={`inline-flex h-6 items-center rounded-full px-2 text-[12px] font-semibold ${KIND_TONE[it.kind] || KIND_TONE.기타}`}>{it.kind}</span>
                        {it.nickname ? <span className="font-semibold text-ink">{it.nickname}</span> : null}
                        {it.product ? <span className="min-w-0 truncate text-ink-soft">· {it.product}</span> : null}
                        <span className={`ml-auto shrink-0 tabular-nums text-[12px] ${it.group === "late" ? "font-semibold text-danger-tx" : "text-ink-mute"}`}>
                          {it.ageDays > 0 ? `${it.ageDays}일째` : "오늘"}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-[14px] text-ink max-sm:text-[16px]">{it.question}</p>
                      {!isCheck(it) ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <button type="button" disabled={busy === it.key} onClick={() => void run(it)}
                            className="h-9 rounded-lg bg-ink px-3 text-[13px] font-semibold text-white disabled:opacity-40 max-sm:h-12 max-sm:flex-1 max-sm:text-[16px]">
                            {busy === it.key ? "…" : it.actionLabel}
                          </button>
                          {it.canResolve ? (
                            <button type="button" disabled={busy === it.key} onClick={() => void resolveOnly(it)}
                              className="h-9 rounded-lg border border-line px-3 text-[13px] text-ink-soft hover:bg-surface-2 disabled:opacity-40 max-sm:h-12 max-sm:text-[16px]">
                              해결완료
                            </button>
                          ) : null}
                          {it.action !== "open" && it.source === "issue" ? (
                            <button type="button" onClick={() => openIssue(it, "open")}
                              className="h-9 rounded-lg px-2 text-[13px] text-ink-mute hover:bg-surface-2 max-sm:h-12 max-sm:text-[16px]">
                              열기
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {onOldMemos ? (
          <button type="button" onClick={onOldMemos} className="mb-2 mt-1 h-11 w-full text-[13px] text-ink-mute underline-offset-2 hover:underline">
            예전 메모장 보기 ›
          </button>
        ) : null}
      </div>
      {onSearch || onWrite ? (
        <div className="flex shrink-0 gap-2 border-t border-line bg-surface px-4 pt-2.5" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
          {onSearch ? (
            <button type="button" onClick={onSearch}
              className="flex h-12 flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-[16px] text-ink-mute hover:bg-surface-2 active:scale-[0.98]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              찾기
            </button>
          ) : null}
          {onWrite ? (
            <button type="button" onClick={onWrite}
              className="flex h-12 flex-[1.4] items-center justify-center rounded-xl bg-ink text-[16px] font-bold text-white active:scale-[0.98]">
              + 메모 적기
            </button>
          ) : null}
        </div>
      ) : null}
      </div>
    </AdminLiveSideDrawer>
  );
}
