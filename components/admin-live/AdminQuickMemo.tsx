"use client";

// [2026-12-03] 빠른 메모 — 손님 닉네임 두세 글자 → 손님 고르기 → 내용 → 저장.
//   AI 정리 없음. 저장하면 그 손님 주문서 줄·주문상세·회원 상세에 「메모」로 다시 보인다.
//   폰은 키보드 마이크(받아쓰기)로 말해도 된다. 돈·주문 무접촉.

import { useCallback, useEffect, useRef, useState } from "react";
import { isOpenTodo, memoDateLabel, type AdminMemo } from "@/lib/adminMemo";
import { ADMIN_MEMOS_CHANGED, addAdminMemo, deleteAdminMemo, fetchRecentCustomerMemos, searchMemoCustomers, setMemoDone, type MemoCustomerHit } from "@/lib/adminMemoClient";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { showAdminToast } from "@/lib/adminToast";

const last4 = (p: unknown) => String(p ?? "").replace(/[^0-9]/g, "").slice(-4);
const nickOf = (c: MemoCustomerHit) => String(c.youtube_nickname || c.customer_name || "").trim();

export default function AdminQuickMemo() {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<MemoCustomerHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<MemoCustomerHit | null>(null);
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [recent, setRecent] = useState<AdminMemo[]>([]);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const seq = useRef(0);

  const loadRecent = useCallback(async () => {
    try { setRecent(await fetchRecentCustomerMemos()); } catch { /* 목록만 생략 */ }
  }, []);
  useEffect(() => {
    void loadRecent();
    const on = () => void loadRecent();
    window.addEventListener(ADMIN_MEMOS_CHANGED, on);
    return () => window.removeEventListener(ADMIN_MEMOS_CHANGED, on);
  }, [loadRecent]);

  useEffect(() => {
    if (picked) return;
    const term = q.trim();
    if (!term) { setHits([]); return; }
    const my = ++seq.current;
    setSearching(true);
    const t = window.setTimeout(async () => {
      try {
        const rows = await searchMemoCustomers(term);
        if (my === seq.current) setHits(rows);
      } catch {
        if (my === seq.current) setHits([]);
      } finally {
        if (my === seq.current) setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, picked]);

  const pick = (c: MemoCustomerHit) => {
    setPicked(c);
    setHits([]);
    window.setTimeout(() => bodyRef.current?.focus(), 0);
  };

  const save = async () => {
    const text = body.trim();
    if (!picked || !text || saving) return;
    if (!picked.kakao_id && !last4(picked.customer_phone)) { showAdminToast("이 손님은 카카오·전화 정보가 없어 메모를 붙일 수 없어요.", "error"); return; }
    setSaving(true);
    try {
      await addAdminMemo({ scope: "customer", kakaoId: picked.kakao_id || "", phone: picked.customer_phone || "", nickname: nickOf(picked), body: text });
      showAdminToast(`${nickOf(picked)} 메모 저장`, "success");
      setBody(""); setPicked(null); setQ("");
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "메모를 저장하지 못했어요.", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggleDone = async (m: AdminMemo) => {
    try { await setMemoDone(m.id, isOpenTodo(m)); } catch (e) { showAdminToast(e instanceof Error ? e.message : "처리하지 못했어요.", "error"); }
  };

  const remove = async (m: AdminMemo) => {
    if (!(await showAdminConfirm(`이 메모를 삭제할까요?\n\n${m.body}`, { title: "메모 삭제", confirmText: "삭제" }))) return;
    try { await deleteAdminMemo(m.id); } catch (e) { showAdminToast(e instanceof Error ? e.message : "메모를 삭제하지 못했어요.", "error"); }
  };

  return (
    <div>
      <section className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 text-[13px] font-semibold text-ink">손님 메모</div>
        {picked ? (
          <div className="mb-2 flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-2 text-[13px]">
            <b className="min-w-0 truncate font-semibold text-ink">{nickOf(picked)}</b>
            {picked.customer_name && picked.customer_name !== picked.youtube_nickname ? <span className="truncate text-ink-mute">{picked.customer_name}</span> : null}
            {last4(picked.customer_phone) ? <span className="shrink-0 tabular-nums text-ink-mute">…{last4(picked.customer_phone)}</span> : null}
            <button type="button" onClick={() => { setPicked(null); setQ(""); }} className="ml-auto h-8 shrink-0 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink-soft max-sm:h-11">바꾸기</button>
          </div>
        ) : (
          <div className="relative mb-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} inputMode="search" placeholder="닉네임 또는 이름" aria-label="손님 찾기"
              className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-[14px] text-ink outline-none focus-visible:border-ink max-sm:h-11 max-sm:text-[16px]" />
            {q.trim() ? (
              <ul className="mt-1 overflow-hidden rounded-lg border border-line bg-surface" role="listbox" aria-label="손님 후보">
                {hits.map((c) => (
                  <li key={c.id}>
                    <button type="button" role="option" aria-selected={false} onClick={() => pick(c)}
                      className="flex min-h-11 w-full items-center gap-2 border-b border-line-soft px-3 text-left text-[13px] last:border-b-0 hover:bg-surface-2">
                      <b className="min-w-0 truncate font-semibold text-ink">{nickOf(c)}</b>
                      {c.customer_name && c.customer_name !== c.youtube_nickname ? <span className="truncate text-ink-mute">{c.customer_name}</span> : null}
                      <span className="ml-auto shrink-0 tabular-nums text-ink-mute">{last4(c.customer_phone) ? `…${last4(c.customer_phone)}` : ""}</span>
                    </button>
                  </li>
                ))}
                {!hits.length ? <li className="px-3 py-2.5 text-[13px] text-ink-mute">{searching ? "찾는 중…" : "맞는 손님이 없어요. 철자를 바꿔 보세요."}</li> : null}
              </ul>
            ) : null}
          </div>
        )}
        <textarea ref={bodyRef} value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={500}
          placeholder="기억할 것 (예: 사이즈 한 치수 크게 · 꼭 문 앞)" aria-label="메모 내용"
          className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[14px] leading-5 text-ink outline-none focus-visible:border-ink max-sm:text-[16px]" />
        <button type="button" onClick={() => void save()} disabled={!picked || !body.trim() || saving}
          className="mt-2 h-10 w-full rounded-lg bg-ink text-[14px] font-semibold text-white disabled:bg-surface-3 disabled:text-ink-mute max-sm:h-12">
          {saving ? "저장 중…" : picked ? "저장" : "손님을 먼저 골라 주세요"}
        </button>
      </section>

      <section className="mt-4">
        <div className="mb-1.5 text-[12px] font-semibold text-ink-mute">최근 메모</div>
        {recent.length ? (
          <ul className="divide-y divide-line-soft rounded-xl border border-line bg-surface">
            {recent.map((m) => (
              <li key={m.id} className="flex items-start gap-2 px-3 py-2 text-[13px] leading-5">
                {m.is_todo ? <input type="checkbox" checked={!isOpenTodo(m)} onChange={() => void toggleDone(m)} aria-label="할 일 끝냄" className="mt-0.5 h-5 w-5 shrink-0 accent-[#111111]" /> : null}
                <b className="w-[88px] shrink-0 truncate font-semibold text-ink">{m.nickname || (m.scope === "order" ? m.order_lookup_code : "메모")}</b>
                <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${m.done_at ? "text-ink-mute line-through" : "text-ink"}`}>{m.is_todo && !m.done_at ? "할 일 · " : ""}{m.body}</span>
                <span className="shrink-0 tabular-nums text-[12px] text-ink-mute">{memoDateLabel(m.created_at)}</span>
                <button type="button" onClick={() => void remove(m)} className="shrink-0 rounded-lg px-1 text-[12px] text-ink-mute hover:text-danger-tx">삭제</button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-xl border border-dashed border-line px-3 py-3 text-[13px] text-ink-mute">아직 메모가 없어요. 위에서 손님을 골라 적어 보세요.</div>
        )}
      </section>
    </div>
  );
}
