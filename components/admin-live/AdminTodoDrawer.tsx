"use client";

// [2026-12-10 메모·할 일 설계 2단계] 할 일 창 — 설계서: 작업기록/2026-12-10_메모_할일_통합검색_설계서.md §3-3
//   진행 중 고객이슈의 다음 단계를 한 목록으로(2026-12-13: 할 일 = 고객이슈 하나. 옛 「할 일이에요」 메모·예전 메모장 할 일은 남은 게 있을 때만 같이 보임 — 실측 0건).
//   늦은 것(7일↑ 빨강) / 오늘 / 나머지. 줄마다 «무엇을 확인하나» 한 줄 + 버튼 하나.
//   버튼은 기존 함수·주소만 부른다(장부 날짜·단계 = markIssueLedgerStep, 해결완료 = resolveIssueWithLedger,
//   메모 체크 = admin-memos, AI 메모 체크 = assistant-memos). 돈·주문·입금·포인트 무접촉.
import { useCallback, useEffect, useMemo, useState } from "react";
import AdminLiveSideDrawer from "./AdminLiveSideDrawer";
import { showAdminToast } from "@/lib/adminToast";
import { markIssueLedgerStep, resolveIssueWithLedger } from "@/lib/issueActions";
import { setMemoDone, ADMIN_MEMOS_CHANGED } from "@/lib/adminMemoClient";
import { requestIssueOpen } from "@/lib/issueOpenRequest";
import type { TodoItem } from "@/lib/adminTodo";
import { notifyTodosChanged, TODOS_CHANGED } from "@/lib/adminTodoClient";

// [2026-12-10 사장님 「찾기는 이 화면에서 바로·정렬 헷갈림·폰 버튼만 큼」] 다시 짬:
//   위 찾기 칸 = 지금 목록을 그 자리에서 거름(닉네임·상품·주문번호·내용 + 최근 메모). 다른 창 안 띄움.
//   묶음(늦은 것/오늘/진행 중) 폐지 → «할 일 종류» 칩(회수 신청·도착 확인·교환품 보내기·돈 보내기·처리 시작·기타·메모) + 오래된 순 한 줄 목록, 7일↑ 빨강.
//   카드 = 2~3줄(종류·닉네임·며칠째 / 상품 / 질문 + 오른쪽 작은 버튼). 줄 누르면 고객이슈 열기.
const KIND_TONE: Record<string, string> = {
  // [2026-12-13] 고객이슈 목록·주문상세와 같은 색: 환불 빨강 · 교환 주황
  환불: "bg-danger-bg text-danger-tx",
  교환: "bg-warn-bg text-warn-tx",
  기타: "bg-surface-2 text-ink-soft",
  메모: "bg-surface-2 text-ink-soft",
};

type Cat = "all" | "requested" | "received" | "vendor" | "card" | "pull" | "money" | "start" | "etc" | "memo";
const CATS: { id: Cat; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "requested", label: "회수 신청" },
  { id: "received", label: "도착 확인" },
  { id: "vendor", label: "업체 반납" },
  { id: "card", label: "카드취소" },
  { id: "pull", label: "교환품 보내기" },
  { id: "money", label: "돈 보내기" },
  { id: "start", label: "처리 시작" },
  { id: "etc", label: "기타" },
  { id: "memo", label: "메모" },
];
function catOf(it: TodoItem): Cat {
  if (it.action === "memo" || it.action === "ai") return "memo";
  if (it.action === "requested") return "requested";
  if (it.action === "received") return "received";
  if (it.action === "vendor") return "vendor";
  if (it.action === "cardRequested" || it.action === "cardDone") return "card";
  if (it.action === "pull") return "pull";
  if (it.action === "process" && it.canResolve) return "money";
  if (it.action === "process" || it.action === "open") return "start";
  return "etc";
}
const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/\s+/g, "");
type MemoRow = { id: number | string; created_at: string; nickname: string | null; body: string | null; order_lookup_code: string | null; is_todo: boolean | null; done_at: string | null };
const md = (iso: string) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ""; const d = new Date(t + 9 * 3600000); return `${d.getUTCMonth() + 1}.${String(d.getUTCDate()).padStart(2, "0")}`; };

export default function AdminTodoDrawer({ onClose, onGoIssues, onSearch, onWrite, onOldMemos }: {
  onClose: () => void; onGoIssues: () => void;
  /** 찾기 칸에서 못 찾았을 때만 «주문·손님 전체에서 찾기»(⌘K 검색창) · 메모 적기 · 예전 메모장 */
  onSearch?: () => void; onWrite?: () => void; onOldMemos?: () => void;
}) {
  const [items, setItems] = useState<TodoItem[] | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<Cat>("all");
  const [memos, setMemos] = useState<MemoRow[] | null>(null);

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

  // 찾기 칸에 글자를 치면 최근 메모(30개)도 한 번 불러와 같이 거른다.
  const loadMemos = useCallback(async () => {
    try {
      const res = await fetch("/api/admin-live/admin-memos?recent=1", { cache: "no-store" });
      const j = await res.json().catch(() => null);
      setMemos(res.ok && j?.ok ? (j.memos as MemoRow[]) : []);
    } catch { setMemos([]); }
  }, []);
  useEffect(() => { if (query.trim() && memos === null) void loadMemos(); }, [query, memos, loadMemos]);

  useEffect(() => {
    void load();
    const re = () => { void load(); setMemos(null); };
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
      if (it.action === "requested" || it.action === "received" || it.action === "vendor" || it.action === "cardRequested" || it.action === "cardDone") {
        if (!it.ledgerId) throw new Error("환불·교환 기록을 못 찾았어요");
        const ok = await markIssueLedgerStep(it.ledgerId, it.action, it.nickname || "손님");
        if (!ok) return; // 실패 안내는 markIssueLedgerStep 이 띄움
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

  const isCheck = (it: TodoItem) => it.action === "memo" || it.action === "ai";
  const q = norm(query);
  const sorted = useMemo(() => (items || []).slice().sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)), [items]);
  const matched = useMemo(() => (q ? sorted.filter((it) => norm([it.nickname, it.product, it.question, it.orderCode, it.kind].join(" ")).includes(q)) : sorted), [sorted, q]);
  const counts = useMemo(() => { const c: Record<string, number> = { all: matched.length }; for (const it of matched) { const k = catOf(it); c[k] = (c[k] || 0) + 1; } return c; }, [matched]);
  const shown = cat === "all" ? matched : matched.filter((it) => catOf(it) === cat);
  const todoMemoIds = useMemo(() => new Set((items || []).filter((i) => i.source === "memo").map((i) => i.id)), [items]);
  const memoHits = q && (cat === "all" || cat === "memo") && memos
    ? memos.filter((m) => !todoMemoIds.has(String(m.id)) && norm([m.nickname, m.body, m.order_lookup_code].join(" ")).includes(q)).slice(0, 20)
    : [];
  const openRow = (it: TodoItem) => { if (it.source === "issue") openIssue(it, "open"); };

  return (
    <AdminLiveSideDrawer title={items ? `할 일 ${items.length}` : "할 일·메모"} width={560} onClose={onClose}>
      <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-line bg-surface px-4 pb-2 pt-3">
        <label className="flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-ink">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="shrink-0 text-ink-mute" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" inputMode="search" aria-label="할 일·메모 찾기"
            placeholder="닉네임 · 상품 · 주문번호 · 내용" className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-mute" />
          {query ? <button type="button" onClick={() => setQuery("")} className="-mr-2 h-11 shrink-0 px-2 text-[13px] text-ink-mute">지우기</button> : null}
        </label>
        <div className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
          {CATS.filter((c) => c.id === "all" || counts[c.id] || cat === c.id).map((c) => (
            <button key={c.id} type="button" onClick={() => setCat(c.id)} aria-pressed={cat === c.id}
              className={`h-9 shrink-0 rounded-full px-3 text-[13px] font-semibold max-sm:h-10 ${cat === c.id ? "bg-ink text-white" : "border border-line bg-surface text-ink-soft"}`}>
              {c.label} <span className="tabular-nums">{counts[c.id] || 0}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {failed ? (
          <div className="rounded-lg bg-danger-bg px-3 py-2 text-[13px] text-danger-tx">
            {failed} <button type="button" onClick={() => void load()} className="ml-2 underline">다시</button>
          </div>
        ) : null}
        {!items && !failed ? <p className="py-10 text-center text-[13px] text-ink-mute">불러오는 중…</p> : null}
        {items && items.length === 0 && !q ? <p className="py-12 text-center text-[14px] text-ink-mute">할 일 없음</p> : null}
        {shown.length ? (
          <ul className="divide-y divide-line-soft rounded-xl border border-line">
            {shown.map((it) => {
              const late = it.ageDays >= 7 || it.group === "late";
              return (
                <li key={it.key}>
                  <button type="button" onClick={() => openRow(it)} disabled={it.source !== "issue"}
                    className="block w-full px-3 pt-2.5 text-left enabled:hover:bg-surface-2 disabled:cursor-default">
                    <span className="flex items-center gap-1.5 text-[13px]">
                      <span className={`inline-flex h-6 shrink-0 items-center rounded-full px-2 text-[12px] font-semibold ${KIND_TONE[it.kind] || KIND_TONE.기타}`}>{it.kind}</span>
                      {it.nickname ? <span className="min-w-0 truncate font-semibold text-ink">{it.nickname}</span> : null}
                      <span className={`ml-auto shrink-0 tabular-nums text-[12px] ${late ? "font-semibold text-danger-tx" : "text-ink-mute"}`}>
                        {it.ageDays > 0 ? `${it.ageDays}일째` : "오늘"}
                      </span>
                    </span>
                    {it.product ? <span className="mt-1 block break-words text-[13px] leading-snug text-ink-soft [overflow-wrap:anywhere]">{it.product}</span> : null}
                  </button>
                  <div className="flex items-center gap-2 px-3 pb-2.5 pt-1">
                    <p className="min-w-0 flex-1 break-words text-[14px] font-semibold text-ink [overflow-wrap:anywhere] max-sm:text-[16px]">{it.question}</p>
                    {it.canResolve ? (
                      <button type="button" disabled={busy === it.key} onClick={() => void resolveOnly(it)}
                        className="h-10 shrink-0 rounded-lg border border-line px-2.5 text-[13px] text-ink-soft hover:bg-surface-2 disabled:opacity-40 max-sm:h-11">
                        해결완료
                      </button>
                    ) : null}
                    <button type="button" disabled={busy === it.key} onClick={() => void run(it)}
                      className={`h-10 shrink-0 rounded-lg px-3 text-[13px] font-semibold disabled:opacity-40 max-sm:h-11 ${isCheck(it) ? "border border-line text-ink hover:bg-surface-2" : "bg-ink text-white"}`}>
                      {busy === it.key ? "…" : it.actionLabel}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
        {memoHits.length ? (
          <section className="mt-4">
            <h3 className="mb-1.5 text-[13px] font-bold text-ink-soft">메모 <span className="tabular-nums">{memoHits.length}</span></h3>
            <ul className="divide-y divide-line-soft rounded-xl border border-line">
              {memoHits.map((m) => (
                <li key={String(m.id)} className="flex items-start gap-2 px-3 py-2.5 text-[14px]">
                  {m.nickname ? <span className="shrink-0 font-semibold text-ink">{m.nickname}</span> : null}
                  <span className={`min-w-0 flex-1 break-words [overflow-wrap:anywhere] ${m.done_at ? "text-ink-mute line-through" : "text-ink"}`}>{m.body}</span>
                  <span className="shrink-0 tabular-nums text-[12px] text-ink-mute">{md(m.created_at)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {q && items && !shown.length && !memoHits.length ? (
          <div className="py-10 text-center">
            <p className="text-[14px] text-ink-mute">{memos === null ? "찾는 중…" : `「${query.trim()}」 할 일·메모에 없어요`}</p>
            {onSearch && memos !== null ? (
              <button type="button" onClick={onSearch} className="mt-2 h-11 px-3 text-[14px] font-semibold text-ink underline-offset-2 hover:underline">주문·손님 전체에서 찾기 ›</button>
            ) : null}
          </div>
        ) : null}
        {onOldMemos && !q ? (
          <button type="button" onClick={onOldMemos} className="mb-2 mt-2 h-11 w-full text-[13px] text-ink-mute underline-offset-2 hover:underline">
            예전 메모장 보기 ›
          </button>
        ) : null}
      </div>
      {onWrite ? (
        <div className="shrink-0 border-t border-line bg-surface px-4 pt-2.5" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
          <button type="button" onClick={onWrite}
            className="flex h-12 w-full items-center justify-center rounded-xl bg-ink text-[16px] font-bold text-white active:scale-[0.98]">
            + 메모 적기
          </button>
        </div>
      ) : null}
      </div>
    </AdminLiveSideDrawer>
  );
}
