"use client";

// [2026-12-10] 어디서든 검색창(⌘K / Ctrl+K) — 설계서: 작업기록/2026-12-10_메모_할일_통합검색_설계서.md
//   한 칸에서 손님 · 주문 · 고객이슈 · 메모를 찾고, 맨 아래 「메모로 저장」으로 바로 적는다(Linear 방식).
//   메모는 글 속 «정확히 같은» 닉네임·주문번호로 손님에 자동 연결(틀리면 ✕). 읽기 + 메모 저장만 — 주문·돈 무접촉.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { memoDateLabel, isOpenTodo, type AdminMemo } from "@/lib/adminMemo";
import {
  addAdminMemo, detectMemoCustomers, quickHome, quickSearch, setMemoDone,
  type MemoCandidate, type QuickSearchResult,
} from "@/lib/adminMemoClient";
import { showAdminToast } from "@/lib/adminToast";
import { useAdminModalFocus } from "./useAdminModalFocus";

export type PaletteCustomerRef = { kakao: string; phone: string; nick: string };

type Props = {
  onClose: () => void;
  onOpenCustomer: (ref: PaletteCustomerRef) => void;
  /** 실시간 주문서 검색칸에 넣고 전체 기간으로 */
  onShowInOrders: (keyword: string) => void;
  onOpenIssues: () => void;
  onOpenMemos: () => void;
  onOpenTodos?: () => void;
  todoTotal?: number | null;
  /** 열자마자 메모 적기 화면으로 */
  startInWriting?: boolean;
};

type Item = { key: string; run: () => void };

const ISSUE_LABEL: Record<string, string> = { refund: "환불", return: "환불", exchange: "교환", shipping: "출고", general: "기타" };
const last4 = (p: unknown) => String(p ?? "").replace(/[^0-9]/g, "").slice(-4);
const dateLabel = (iso: string) => memoDateLabel(iso);
const EMPTY: QuickSearchResult = { customers: [], orders: [], issues: [], memos: [] };

export default function AdminQuickPalette({ onClose, onOpenCustomer, onShowInOrders, onOpenIssues, onOpenMemos, onOpenTodos, todoTotal, startInWriting }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  useAdminModalFocus(panelRef, onClose);
  const inputRef = useRef<HTMLInputElement>(null);

  const [q, setQ] = useState("");
  const [res, setRes] = useState<QuickSearchResult>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [home, setHome] = useState<{ todoCount: number; memos: AdminMemo[] } | null>(null);
  const [active, setActive] = useState(0);

  // 메모 적기 모드
  const [writing, setWriting] = useState(Boolean(startInWriting));
  const [draft, setDraft] = useState("");
  const [todo, setTodo] = useState(false);
  const [cands, setCands] = useState<MemoCandidate[]>([]);
  const [picked, setPicked] = useState<MemoCandidate | null>(null);
  const [userPicked, setUserPicked] = useState(false);
  const [saving, setSaving] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (startInWriting) { draftRef.current?.focus(); return; }
    inputRef.current?.focus();
  }, [startInWriting]);
  useEffect(() => {
    quickHome().then(setHome).catch(() => setHome({ todoCount: 0, memos: [] }));
  }, []);

  // 검색 — 0.25초 멈추면, 앞 요청은 취소
  useEffect(() => {
    const term = q.trim();
    setActive(0);
    if (!term) { setRes(EMPTY); setLoading(false); setFailed(false); return; }
    const ctl = new AbortController();
    setLoading(true);
    const t = window.setTimeout(() => {
      quickSearch(term, ctl.signal)
        .then((r) => { setRes(r); setFailed(false); })
        .catch((e) => { if (!ctl.signal.aborted) { setRes(EMPTY); setFailed(true); void e; } })
        .finally(() => { if (!ctl.signal.aborted) setLoading(false); });
    }, 250);
    return () => { ctl.abort(); window.clearTimeout(t); };
  }, [q]);

  // 메모 글 속 손님 자동 찾기
  useEffect(() => {
    if (!writing) return;
    const body = draft.trim();
    if (!body) { setCands([]); if (!userPicked) setPicked(null); return; }
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      detectMemoCustomers(body, ctl.signal)
        .then((c) => {
          setCands(c);
          if (!userPicked) setPicked(c.length === 1 ? c[0] : null);
        })
        .catch(() => { /* 자동 연결만 생략 — 손님 없이 저장 가능 */ });
    }, 400);
    return () => { ctl.abort(); window.clearTimeout(t); };
  }, [draft, writing, userPicked]);

  const startWriting = useCallback((text: string) => {
    setDraft(text);
    setWriting(true);
    setTodo(false);
    setCands([]);
    setPicked(null);
    setUserPicked(false);
    window.setTimeout(() => { const el = draftRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 0);
  }, []);

  const save = async () => {
    const body = draft.trim();
    if (!body || saving) return;
    setSaving(true);
    try {
      if (picked) {
        await addAdminMemo({ scope: "customer", kakaoId: picked.kakao_id, phone: picked.customer_phone, nickname: picked.nickname, body, todo });
      } else {
        await addAdminMemo({ scope: "note", body, todo });
      }
      showAdminToast(`${todo ? "할 일" : "메모"} 저장${picked ? ` · ${picked.nickname}` : ""}`, "success");
      onClose();
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "메모를 저장하지 못했어요.", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = async (m: AdminMemo) => {
    try {
      await setMemoDone(m.id, isOpenTodo(m));
      setHome((h) => h && { ...h, memos: h.memos.map((x) => (x.id === m.id ? { ...x, done_at: isOpenTodo(m) ? new Date().toISOString() : null } : x)), todoCount: Math.max(0, h.todoCount + (isOpenTodo(m) ? -1 : 1)) });
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "처리하지 못했어요.", "error");
    }
  };

  const openMemo = useCallback((m: AdminMemo) => {
    if (m.scope === "customer" && (m.kakao_id || m.customer_phone)) {
      onOpenCustomer({ kakao: m.kakao_id || "", phone: m.customer_phone || "", nick: m.nickname || "" });
    } else if (m.scope === "order" && m.order_lookup_code) {
      onShowInOrders(m.order_lookup_code);
    } else {
      onOpenMemos();
    }
    onClose();
  }, [onClose, onOpenCustomer, onOpenMemos, onShowInOrders]);

  // 키보드로 고를 수 있게 결과를 한 줄로 펼친다(맨 아래 = 메모로 저장)
  const term = q.trim();
  const items: Item[] = useMemo(() => {
    const out: Item[] = [];
    if (!term) return out;
    res.customers.forEach((c) => out.push({ key: `c${c.id}`, run: () => { onOpenCustomer({ kakao: c.kakao_id || "", phone: c.customer_phone || "", nick: c.youtube_nickname || c.customer_name || "" }); onClose(); } }));
    res.orders.forEach((o) => out.push({ key: `o${o.code || o.groupId}`, run: () => { onShowInOrders(o.code || o.nickname); onClose(); } }));
    res.issues.forEach((i) => out.push({ key: `i${i.id}`, run: () => { if (i.code) onShowInOrders(i.code); else onOpenIssues(); onClose(); } }));
    res.memos.forEach((m) => out.push({ key: `m${m.id}`, run: () => openMemo(m) }));
    out.push({ key: "new", run: () => startWriting(term) });
    return out;
  }, [term, res, onOpenCustomer, onClose, onShowInOrders, onOpenIssues, openMemo, startWriting]);
  const idx = (key: string) => items.findIndex((it) => it.key === key);

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (!term) { startWriting(""); return; }
      items[active]?.run();
    }
  };

  useEffect(() => {
    const el = panelRef.current?.querySelector(`[data-pal-idx="${active}"]`);
    (el as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const rowCls = (i: number) => `flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] ${i === active ? "bg-surface-2" : "hover:bg-surface-2"}`;
  const head = (t: string) => <div className="px-3 pb-1 pt-3 text-[12px] font-semibold text-ink-mute">{t}</div>;
  const nothing = term && !loading && !failed && !res.customers.length && !res.orders.length && !res.issues.length && !res.memos.length;

  return (
    <>
      <button type="button" aria-label="검색 닫기" tabIndex={-1} onClick={onClose} className="fixed inset-0 z-[170] bg-black/40" />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={writing ? "메모 적기" : "검색"} tabIndex={-1}
        className="fixed inset-x-0 top-0 z-[180] mx-auto flex max-h-[100dvh] w-full flex-col overflow-hidden bg-surface shadow-[0_8px_24px_rgba(0,0,0,.08)] sm:top-[10vh] sm:max-h-[76vh] sm:max-w-[640px] sm:rounded-xl max-sm:h-[100dvh]">
        {writing ? (
          <>
            <div className="flex items-center gap-2 border-b border-line-soft px-4 py-2">
              <button type="button" onClick={() => setWriting(false)} className="h-9 rounded-lg px-2 text-[13px] font-semibold text-ink-soft hover:bg-surface-2 max-sm:h-11">‹ 검색</button>
              <h2 className="text-[16px] font-bold text-ink">메모 적기</h2>
              <button type="button" onClick={onClose} className="ml-auto h-9 rounded-lg px-2 text-[13px] text-ink-mute hover:bg-surface-2 max-sm:h-11">닫기</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <textarea ref={draftRef} value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={500}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } }}
                placeholder="예) 루비79 부츠컷 M→L 교환 원함" aria-label="메모 내용"
                className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[14px] leading-6 text-ink outline-none focus-visible:border-ink max-sm:text-[16px]" />
              <div className="mt-3">
                <div className="mb-1.5 text-[13px] font-semibold text-ink">손님</div>
                {picked ? (
                  <div className="flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-[13px]">
                    <b className="min-w-0 truncate font-semibold text-ink">{picked.nickname || picked.name}</b>
                    {picked.name && picked.name !== picked.nickname ? <span className="truncate text-ink-mute">{picked.name}</span> : null}
                    {last4(picked.customer_phone) ? <span className="shrink-0 tabular-nums text-ink-mute">…{last4(picked.customer_phone)}</span> : null}
                    <button type="button" onClick={() => { setPicked(null); setUserPicked(true); }} aria-label="손님 연결 빼기" className="ml-auto h-8 rounded-lg px-2 text-[12px] font-semibold text-ink-soft hover:bg-surface max-sm:h-11">빼기</button>
                  </div>
                ) : cands.length ? (
                  <div className="flex flex-wrap gap-2">
                    {cands.map((c) => (
                      <button key={`${c.kakao_id}|${c.customer_phone}`} type="button" onClick={() => { setPicked(c); setUserPicked(true); }}
                        className="h-9 rounded-full border border-line px-3 text-[13px] font-semibold text-ink hover:bg-surface-2 max-sm:h-11">
                        {c.nickname || c.name}{last4(c.customer_phone) ? ` …${last4(c.customer_phone)}` : ""}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-[12px] text-ink-mute">손님 없이 저장돼요 · 글에 닉네임이나 주문번호를 쓰면 자동으로 붙어요</div>
                )}
              </div>
              <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-2 text-[14px] text-ink">
                <input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} className="h-5 w-5 accent-[#111111]" />
                할 일이에요
              </label>
            </div>
            <div className="border-t border-line-soft p-3" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
              <button type="button" onClick={() => void save()} disabled={!draft.trim() || saving}
                className="h-10 w-full rounded-lg bg-ink text-[14px] font-semibold text-white disabled:bg-surface-3 disabled:text-ink-mute max-sm:h-[52px]">
                {saving ? "저장 중…" : todo ? "할 일로 저장" : "저장"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-line-soft px-4">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="shrink-0 text-ink-mute" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} inputMode="search" enterKeyHint="search"
                placeholder="닉네임 · 이름 · 전화 뒤 4자리 · 주문번호 · 상품 · 메모" aria-label="검색"
                className="h-14 min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-mute max-sm:text-[16px]" />
              <button type="button" onClick={onClose} className="h-9 shrink-0 rounded-lg px-2 text-[13px] text-ink-mute hover:bg-surface-2 max-sm:h-11">닫기</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2" role="listbox" aria-label="검색 결과">
              {!term ? (
                <>
                  <button type="button" onClick={onOpenTodos || onOpenMemos} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-[14px] font-semibold text-ink hover:bg-surface-2">
                    할 일 <span className={`tabular-nums ${(todoTotal ?? home?.todoCount) ? "text-ink" : "text-ink-mute"}`}>{todoTotal != null ? `${todoTotal}건` : home ? `${home.todoCount}건` : "…"}</span>
                    <span className="ml-auto text-[12px] font-normal text-ink-mute">{onOpenTodos ? "할 일·메모 보기 ›" : "메모 열기 ›"}</span>
                  </button>
                  {home?.memos.length ? head("최근 메모") : null}
                  {home?.memos.map((m) => (
                    <div key={m.id} className="flex min-h-11 items-start gap-2 rounded-lg px-3 py-2 text-[13px] hover:bg-surface-2">
                      {m.is_todo ? (
                        <input type="checkbox" checked={!isOpenTodo(m)} onChange={() => void toggleDone(m)} aria-label="할 일 끝냄" className="mt-0.5 h-5 w-5 shrink-0 accent-[#111111]" />
                      ) : null}
                      <button type="button" onClick={() => openMemo(m)} className="flex min-w-0 flex-1 items-start gap-2 text-left">
                        <b className="w-[80px] shrink-0 truncate font-semibold text-ink">{m.nickname || (m.scope === "order" ? m.order_lookup_code : "메모")}</b>
                        <span className={`min-w-0 flex-1 break-words ${m.done_at ? "text-ink-mute line-through" : "text-ink"}`}>{m.body}</span>
                        <span className="shrink-0 tabular-nums text-[12px] text-ink-mute">{dateLabel(m.created_at)}</span>
                      </button>
                    </div>
                  ))}
                  <div className="px-3 pb-1 pt-3 text-[12px] text-ink-mute">찾을 글자를 치거나, 엔터로 바로 메모</div>
                </>
              ) : (
                <>
                  {failed ? <div className="px-3 py-3 text-[13px] text-danger-tx">검색하지 못했어요. 잠시 뒤 다시 쳐 보세요.</div> : null}
                  {res.customers.length ? head("손님") : null}
                  {res.customers.map((c) => { const i = idx(`c${c.id}`); return (
                    <button key={c.id} type="button" data-pal-idx={i} onMouseEnter={() => setActive(i)} onClick={() => items[i]?.run()} className={rowCls(i)}>
                      <b className="min-w-0 truncate font-semibold text-ink">{c.youtube_nickname || c.customer_name || "손님"}</b>
                      {c.customer_name && c.customer_name !== c.youtube_nickname ? <span className="truncate text-ink-mute">{c.customer_name}</span> : null}
                      <span className="ml-auto shrink-0 tabular-nums text-ink-mute">{last4(c.customer_phone) ? `…${last4(c.customer_phone)}` : ""}</span>
                    </button>
                  ); })}
                  {res.orders.length ? head("주문") : null}
                  {res.orders.map((o) => { const i = idx(`o${o.code || o.groupId}`); return (
                    <button key={o.code || o.groupId} type="button" data-pal-idx={i} onMouseEnter={() => setActive(i)} onClick={() => items[i]?.run()} className={rowCls(i)}>
                      <b className="w-[88px] shrink-0 truncate font-semibold text-ink">{o.nickname || o.name || "주문"}</b>
                      <span className="min-w-0 flex-1 truncate text-ink">{o.products[0] || ""}{o.products.length > 1 ? ` 외 ${o.products.length - 1}` : ""}</span>
                      <span className="shrink-0 tabular-nums text-[12px] text-ink-mute">{dateLabel(o.createdAt)}</span>
                    </button>
                  ); })}
                  {res.issues.length ? head("고객이슈") : null}
                  {res.issues.map((it) => { const i = idx(`i${it.id}`); const done = it.status === "done"; return (
                    <button key={it.id} type="button" data-pal-idx={i} onMouseEnter={() => setActive(i)} onClick={() => items[i]?.run()} className={rowCls(i)}>
                      <span className="inline-flex h-6 shrink-0 items-center rounded-lg bg-surface-2 px-2 text-[12px] font-semibold text-ink-soft">{ISSUE_LABEL[it.type] || "기타"}</span>
                      <b className="w-[80px] shrink-0 truncate font-semibold text-ink">{it.nickname || "손님"}</b>
                      <span className={`min-w-0 flex-1 truncate ${done ? "text-ink-mute" : "text-ink"}`}>{it.product || it.memo}</span>
                      <span className="shrink-0 text-[12px] text-ink-mute">{done ? "해결" : "진행 중"}</span>
                    </button>
                  ); })}
                  {res.memos.length ? head("메모") : null}
                  {res.memos.map((m) => { const i = idx(`m${m.id}`); return (
                    <button key={m.id} type="button" data-pal-idx={i} onMouseEnter={() => setActive(i)} onClick={() => items[i]?.run()} className={rowCls(i)}>
                      <b className="w-[80px] shrink-0 truncate font-semibold text-ink">{m.nickname || (m.scope === "order" ? m.order_lookup_code : "메모")}</b>
                      <span className={`min-w-0 flex-1 truncate ${m.done_at ? "text-ink-mute line-through" : "text-ink"}`}>{m.is_todo ? "할 일 · " : ""}{m.body}</span>
                      <span className="shrink-0 tabular-nums text-[12px] text-ink-mute">{dateLabel(m.created_at)}</span>
                    </button>
                  ); })}
                  {loading && !failed ? <div className="px-3 py-2 text-[12px] text-ink-mute">찾는 중…</div> : null}
                  {nothing ? <div className="px-3 py-3 text-[13px] text-ink-mute">찾는 게 없어요. 아래에서 메모로 남길 수 있어요.</div> : null}
                </>
              )}
            </div>
            {term ? (() => { const i = idx("new"); return (
              <div className="border-t border-line-soft p-2" style={{ paddingBottom: "max(8px, env(safe-area-inset-bottom))" }}>
                <button type="button" data-pal-idx={i} onMouseEnter={() => setActive(i)} onClick={() => items[i]?.run()} className={`${rowCls(i)} font-semibold`}>
                  <span className="text-[16px] leading-none text-ink">＋</span>
                  <span className="min-w-0 truncate text-ink">「{term}」 메모로 저장</span>
                </button>
              </div>
            ); })() : null}
          </>
        )}
      </div>
    </>
  );
}
