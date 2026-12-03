"use client";

// [2026-12-03] 메모 상자 — 주문상세(손님 메모 + 이 주문 메모) · 회원 상세(손님 메모).
//   관리자만 보임(잠긴 표). 손님 메모는 그 손님 주문서 줄·주문상세에 「메모」 배지로 다시 보인다.
//   돈·주문 무접촉.

import { useCallback, useEffect, useState } from "react";
import { customerMemoKey, memoBelongsToCustomer, memoBelongsToOrder, memoDateLabel, type AdminMemo } from "@/lib/adminMemo";
import { ADMIN_MEMOS_CHANGED, addAdminMemo, deleteAdminMemo, fetchAdminMemos } from "@/lib/adminMemoClient";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { showAdminToast } from "@/lib/adminToast";

type Props = {
  kakaoId?: string | null;
  phone?: string | null;
  nickname?: string | null;
  /** 주문상세에서만 — 있으면 「이 주문」 메모도 쓴다 */
  groupId?: string | null;
  code?: string | null;
};

export default function AdminMemoBox({ kakaoId, phone, nickname, groupId, code }: Props) {
  const custKey = customerMemoKey(kakaoId, phone);
  const hasOrder = Boolean(String(groupId || "").trim() || String(code || "").trim());
  const [memos, setMemos] = useState<AdminMemo[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState<"customer" | "order">(custKey ? "customer" : "order");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await fetchAdminMemos({ keys: custKey ? [custKey] : [], groups: groupId ? [String(groupId)] : [], codes: code ? [String(code)] : [] });
      setMemos(rows.filter((m) => memoBelongsToCustomer(m, kakaoId, phone) || memoBelongsToOrder(m, groupId, code)));
      setState("ready");
    } catch {
      setState("error");
    }
  }, [custKey, groupId, code, kakaoId, phone]);

  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener(ADMIN_MEMOS_CHANGED, on);
    return () => window.removeEventListener(ADMIN_MEMOS_CHANGED, on);
  }, [load]);

  if (!custKey && !hasOrder) return null;

  const save = async () => {
    const body = draft.trim();
    if (!body || saving) return;
    setSaving(true);
    try {
      await addAdminMemo(target === "customer"
        ? { scope: "customer", kakaoId: kakaoId || "", phone: phone || "", nickname: nickname || "", body }
        : { scope: "order", groupId: groupId || "", code: code || "", kakaoId: kakaoId || "", phone: phone || "", nickname: nickname || "", body });
      setDraft("");
      showAdminToast("메모 저장", "success");
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "메모를 저장하지 못했어요.", "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (m: AdminMemo) => {
    if (!(await showAdminConfirm(`이 메모를 삭제할까요?\n\n${m.body}`, { title: "메모 삭제", confirmText: "삭제" }))) return;
    try {
      await deleteAdminMemo(m.id);
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "메모를 삭제하지 못했어요.", "error");
    }
  };

  return (
    <section className="mb-3 rounded-xl border border-line bg-surface-2 px-3 py-2.5" aria-label="관리자 메모">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[12px] font-semibold text-ink-mute">메모 <span className="font-normal">· 관리자만 보여요</span></span>
        {state === "error" ? <button type="button" onClick={() => void load()} className="text-[12px] font-semibold text-ink-soft underline">다시 불러오기</button> : null}
      </div>
      {memos.length ? (
        <ul className="mb-2 grid gap-1.5">
          {memos.map((m) => (
            <li key={m.id} className="flex items-start gap-2 text-[13px] leading-5 text-ink">
              <span className={`mt-0.5 shrink-0 rounded-lg px-1.5 text-[11px] font-semibold ${m.scope === "customer" ? "bg-warn-bg text-warn-tx" : "bg-surface text-ink-soft"}`}>{m.scope === "customer" ? "손님" : "이 주문"}</span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{m.body}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-ink-mute">{memoDateLabel(m.created_at)}</span>
              <button type="button" onClick={() => void remove(m)} aria-label="메모 삭제" className="shrink-0 rounded-lg px-1 text-[12px] text-ink-mute hover:bg-surface hover:text-danger-tx">삭제</button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {custKey && hasOrder ? (
          <div className="flex shrink-0 overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label="메모 종류">
            {([["customer", "손님 메모"], ["order", "이 주문만"]] as const).map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={target === v} onClick={() => setTarget(v)}
                className={`h-9 px-2.5 text-[12px] font-semibold max-sm:h-11 ${target === v ? "bg-ink text-white" : "bg-surface text-ink-soft"}`}>{label}</button>
            ))}
          </div>
        ) : null}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } }}
          maxLength={500}
          placeholder={target === "customer" ? "늘 기억할 것 (예: 사이즈 한 치수 크게)" : "이 주문에만 (예: 12/5 픽업 후 같이 보내기)"}
          aria-label="메모 내용"
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none focus-visible:border-ink max-sm:h-11 max-sm:text-[16px]"
        />
        <button type="button" onClick={() => void save()} disabled={!draft.trim() || saving}
          className="h-9 shrink-0 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50 max-sm:h-11">
          {saving ? "저장 중…" : "저장"}
        </button>
      </div>
    </section>
  );
}
