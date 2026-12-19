"use client";
// [2026-12-08 08:44 사장님 「메모를 상품 줄처럼 — 이 주문서에만, 송장 출력 상품목록에도 나오게」]
//   주문 상품 목록 아래 노란 메모 카드(이 주문 메모 = admin_memos scope order). 송장 엑셀 상품명 맨 끝에 「[메모: …]」.
//   주문·금액·재고 무접촉(주문 줄을 만들지 않음).
import { useCallback, useEffect, useState } from "react";
import { isSupplierMemo, memoBelongsToOrder, memoDateLabel, supplierMemoText, toSupplierMemoBody, type AdminMemo } from "@/lib/adminMemo";
import { ADMIN_MEMOS_CHANGED, addAdminMemo, deleteAdminMemo, fetchAdminMemos, updateAdminMemo } from "@/lib/adminMemoClient";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { showAdminToast } from "@/lib/adminToast";

type Props = {
  groupId?: string | null;
  code?: string | null;
  kakaoId?: string | null;
  phone?: string | null;
  nickname?: string | null;
  adding: boolean;
  onCloseAdd: () => void;
};

export default function OrderItemMemos({ groupId, code, kakaoId, phone, nickname, adding, onCloseAdd }: Props) {
  const [memos, setMemos] = useState<AdminMemo[]>([]);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const g = String(groupId || "").trim(), c = String(code || "").trim();

  const load = useCallback(async () => {
    if (!g && !c) { setMemos([]); return; }
    try {
      const rows = await fetchAdminMemos({ groups: g ? [g] : [], codes: c ? [c] : [] });
      setMemos(rows.filter((m) => memoBelongsToOrder(m, g, c)).sort((a, b) => a.id - b.id));
    } catch { /* 못 읽으면 카드만 안 보임 */ }
  }, [g, c]);

  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener(ADMIN_MEMOS_CHANGED, on);
    return () => window.removeEventListener(ADMIN_MEMOS_CHANGED, on);
  }, [load]);

  const save = async (supplier = false) => {
    const body = supplier ? toSupplierMemoBody(draft) : draft.trim();
    if (!body || saving) return;
    setSaving(true);
    try {
      await addAdminMemo({ scope: "order", groupId: g, code: c, kakaoId: kakaoId || "", phone: phone || "", nickname: nickname || "", body });
      setDraft("");
      onCloseAdd();
      showAdminToast(supplier ? "발주완료 표시 · 송장에는 안 나와요" : "메모 추가 · 송장 출력 때 상품목록 끝에 같이 나와요", "success");
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "메모를 저장하지 못했어요.", "error");
    } finally { setSaving(false); }
  };

  const remove = async (m: AdminMemo) => {
    if (!(await showAdminConfirm(`이 메모를 삭제할까요?\n\n${m.body}`, { title: "메모 삭제", confirmText: "삭제" }))) return;
    try { await deleteAdminMemo(m.id); } catch (e) { showAdminToast(e instanceof Error ? e.message : "메모를 삭제하지 못했어요.", "error"); }
  };

  const saveEdit = async (m: AdminMemo) => {
    const body = editText.trim();
    if (!body || saving) return;
    if (body === (isSupplierMemo(m) ? supplierMemoText(m) : m.body.trim())) { setEditId(null); return; }
    setSaving(true);
    try {
      await updateAdminMemo(m.id, isSupplierMemo(m) ? toSupplierMemoBody(body) : body);
      setEditId(null);
      showAdminToast("메모를 고쳤어요", "success");
    } catch (e) {
      showAdminToast(e instanceof Error ? e.message : "메모를 고치지 못했어요.", "error");
    } finally { setSaving(false); }
  };

  if (!memos.length && !adding) return null;
  return (
    <div className="space-y-2">
      {memos.map((m) => (
        <div key={m.id} className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${isSupplierMemo(m) ? "border-ok-tx/40 bg-ok-bg" : "border-warn-tx/40 bg-warn-bg"}`}>
          <span className={`mt-0.5 shrink-0 rounded-lg px-2 py-0.5 text-[12px] font-bold text-white ${isSupplierMemo(m) ? "bg-ok-tx" : "bg-warn-tx"}`}>{isSupplierMemo(m) ? "발주" : "메모"}</span>
          {editId === m.id ? (
            <div className="min-w-0 flex-1">
              <textarea
                autoFocus
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") { e.stopPropagation(); setEditId(null); }
                  else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void saveEdit(m); }
                }}
                maxLength={500}
                rows={2}
                aria-label="메모 고치기"
                className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[14px] text-ink outline-none focus-visible:border-ink max-sm:text-[16px]"
              />
              <div className="mt-2 flex items-center justify-end gap-2">
                <button type="button" onClick={() => setEditId(null)} className="h-9 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink-soft">취소</button>
                <button type="button" onClick={() => void saveEdit(m)} disabled={!editText.trim() || saving} className="h-9 rounded-lg bg-ink px-4 text-[13px] font-semibold text-white disabled:opacity-40">{saving ? "저장 중…" : "저장"}</button>
              </div>
            </div>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <div className="whitespace-pre-wrap break-words text-[14px] font-semibold leading-6 text-ink">{isSupplierMemo(m) ? supplierMemoText(m) : m.body}</div>
                <div className="mt-0.5 text-[12px] text-ink-mute">{memoDateLabel(m.created_at)} · {isSupplierMemo(m) ? "송장에는 안 나와요" : "송장 상품목록에 같이 나와요"}</div>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button type="button" onClick={() => { setEditId(m.id); setEditText(isSupplierMemo(m) ? supplierMemoText(m) : m.body); }} className="h-9 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">수정</button>
                <button type="button" onClick={() => void remove(m)} className="h-9 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-danger-tx hover:bg-surface-2">삭제</button>
              </div>
            </>
          )}
        </div>
      ))}
      {adding ? (
        <div className="rounded-2xl border border-dashed border-warn-tx/60 bg-warn-bg px-3 py-3">
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } }}
            maxLength={500}
            rows={2}
            placeholder="이 주문서에만 붙는 메모 (예: 그레이 250 → 255로 교환 포장, 사은품 양말 넣기)"
            aria-label="이 주문 메모"
            className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[14px] text-ink outline-none focus-visible:border-ink max-sm:text-[16px]"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <button type="button" onClick={() => { setDraft(""); onCloseAdd(); }} className="h-9 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink-soft">닫기</button>
            <button type="button" onClick={() => void save(true)} disabled={saving} title="송장에 안 나오는 발주(거래처 주문) 기록 — 비우면 「발주완료」" className="h-9 rounded-lg border border-ok-tx/50 bg-surface px-3 text-[13px] font-semibold text-ok-tx disabled:opacity-40">발주완료로 저장 (송장 X)</button>
            <button type="button" onClick={() => void save()} disabled={!draft.trim() || saving} className="h-9 rounded-lg bg-ink px-4 text-[13px] font-semibold text-white disabled:opacity-40">{saving ? "저장 중…" : "메모 추가"}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 송장 출력용 — 주문들의 «이 주문» 메모를 주문 열쇠(묶음 id·주문번호)별 한 줄로. 못 읽으면 빈 지도. */
export async function fetchOrderMemoTexts(orders: Array<{ groupId?: string | null; orderNo?: string | null; id?: string | number | null }>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const groups = [...new Set(orders.map((o) => String(o.groupId || "").trim()).filter(Boolean))];
  const codes = [...new Set(orders.map((o) => String(o.orderNo || "").trim()).filter(Boolean))];
  const all: AdminMemo[] = [];
  try {
    for (let i = 0; i < Math.max(groups.length, codes.length); i += 80) {
      all.push(...await fetchAdminMemos({ groups: groups.slice(i, i + 80), codes: codes.slice(i, i + 80) }));
    }
  } catch { return out; }
  for (const o of orders) {
    const g = String(o.groupId || "").trim(), c = String(o.orderNo || "").trim();
    const mine = all.filter((m) => memoBelongsToOrder(m, g, c) && !isSupplierMemo(m)).sort((a, b) => a.id - b.id);
    const seen = new Set<number>();
    const text = mine.filter((m) => !seen.has(m.id) && seen.add(m.id)).map((m) => m.body.replace(/\s*\n\s*/g, " ")).join(" / ");
    if (text) out.set(g || c || String(o.id || ""), text);
  }
  return out;
}
