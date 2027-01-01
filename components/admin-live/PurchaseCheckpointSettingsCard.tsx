"use client";
// components/admin-live/PurchaseCheckpointSettingsCard.tsx
// [2027-01-01] 설정 › 주문서 표시 «구매 전 확인사항» — 켜기/끄기·제목·항목(제목/설명/강조 문장) 고치기·미리보기.
//   settings purchase_checkpoint_v1 한 칸만 바로 저장(다른 설정 저장과 섞지 않음). 표시 전용.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { showAdminToast } from "@/lib/adminToast";
import PurchaseCheckpointBox from "@/components/customer/PurchaseCheckpointBox";
import {
  DEFAULT_PURCHASE_CHECKPOINT,
  PURCHASE_CHECKPOINT_KEY,
  PURCHASE_CHECKPOINT_MAX_ITEMS,
  parsePurchaseCheckpoint,
  serializePurchaseCheckpoint,
  type PurchaseCheckpoint,
} from "@/lib/purchaseCheckpoint";

const inputCls = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-[14px] text-ink outline-none focus:border-ink";

export default function PurchaseCheckpointSettingsCard() {
  const [saved, setSaved] = useState<PurchaseCheckpoint | null>(null);
  const [draft, setDraft] = useState<PurchaseCheckpoint | null>(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    let alive = true;
    void supabase.from("settings").select("value").eq("key", PURCHASE_CHECKPOINT_KEY).maybeSingle().then(({ data }) => {
      if (!alive) return;
      const v = parsePurchaseCheckpoint(data?.value);
      setSaved(v);
      setDraft(v);
    });
    return () => { alive = false; };
  }, []);

  if (!draft || !saved) {
    return <div className="mb-3 rounded-xl border border-line bg-surface p-4 text-sm font-bold text-ink-mute">구매 전 확인사항 불러오는 중…</div>;
  }

  const dirty = serializePurchaseCheckpoint(draft) !== serializePurchaseCheckpoint(saved);

  const save = async (next: PurchaseCheckpoint, okText: string) => {
    setSaving(true);
    const value = serializePurchaseCheckpoint(next);
    const { error } = await supabase.from("settings").upsert([{ key: PURCHASE_CHECKPOINT_KEY, value }], { onConflict: "key" });
    setSaving(false);
    if (error) { showAdminToast("구매 전 확인사항 저장 실패\n\n" + error.message, "error"); return; }
    const v = parsePurchaseCheckpoint(value);
    setSaved(v);
    setDraft(v);
    showAdminToast(okText, "success");
  };

  const setItem = (i: number, patch: Partial<PurchaseCheckpoint["items"][number]>) =>
    setDraft({ ...draft, items: draft.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)) });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= draft.items.length) return;
    const items = [...draft.items];
    [items[i], items[j]] = [items[j], items[i]];
    setDraft({ ...draft, items });
  };

  return (
    <div className="mb-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-black text-ink">구매 전 확인사항</div>
          <div className="mt-1 text-xs font-bold text-ink-mute">손님 옵션 창 상세설명 밑에 항상 보여요.</div>
        </div>
        <button type="button" disabled={saving} aria-pressed={saved.enabled}
          onClick={() => void save({ ...saved, enabled: !saved.enabled }, saved.enabled ? "구매 전 확인사항을 껐어요" : "구매 전 확인사항을 켰어요")}
          className={`shrink-0 rounded-full px-4 py-2 text-xs font-black ${saved.enabled ? "bg-ink text-white" : "border border-line bg-surface text-ink-soft"} disabled:opacity-60`}>
          {saved.enabled ? "켜짐" : "꺼짐"}
        </button>
      </div>

      <label className="mt-3 block">
        <span className="text-[13px] font-semibold text-ink-soft">제목</span>
        <input className={inputCls + " mt-1"} value={draft.title} maxLength={40} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      </label>

      <div className="mt-3 grid gap-3">
        {draft.items.map((it, i) => (
          <div key={i} className="rounded-lg border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink-soft">항목 {i + 1}</span>
              <span className="flex gap-1">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="h-8 rounded-lg border border-line px-2 text-xs font-bold text-ink-soft disabled:opacity-40">위로</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === draft.items.length - 1} className="h-8 rounded-lg border border-line px-2 text-xs font-bold text-ink-soft disabled:opacity-40">아래로</button>
                <button type="button" onClick={() => setDraft({ ...draft, items: draft.items.filter((_, idx) => idx !== i) })} className="h-8 rounded-lg px-2 text-xs font-bold text-danger">지우기</button>
              </span>
            </div>
            <input className={inputCls + " mt-2 font-bold"} placeholder="제목 (예: 교환·반품이 어려운 경우)" maxLength={60} value={it.title} onChange={(e) => setItem(i, { title: e.target.value })} />
            <textarea className={inputCls + " mt-2 min-h-[72px]"} placeholder="설명 (줄바꿈 가능)" maxLength={400} value={it.body} onChange={(e) => setItem(i, { body: e.target.value })} />
            <input className={inputCls + " mt-2"} placeholder="강조 문장 (선택 · 형광펜처럼 칠해져요)" maxLength={200} value={it.strong} onChange={(e) => setItem(i, { strong: e.target.value })} />
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {draft.items.length < PURCHASE_CHECKPOINT_MAX_ITEMS ? (
          <button type="button" onClick={() => setDraft({ ...draft, items: [...draft.items, { title: "", body: "", strong: "" }] })} className="h-9 rounded-lg border border-line px-3 text-[13px] font-bold text-ink">+ 항목 추가</button>
        ) : null}
        <button type="button" onClick={() => setPreview((p) => !p)} className="h-9 rounded-lg border border-line px-3 text-[13px] font-bold text-ink">{preview ? "미리보기 닫기" : "미리보기"}</button>
        <button type="button" onClick={() => setDraft({ ...DEFAULT_PURCHASE_CHECKPOINT, enabled: saved.enabled })} className="h-9 rounded-lg px-3 text-[13px] font-bold text-ink-soft">기본 문구로</button>
        <span className="flex-1" />
        {dirty ? <button type="button" onClick={() => setDraft(saved)} className="h-9 rounded-lg px-3 text-[13px] font-bold text-ink-soft">되돌리기</button> : null}
        <button type="button" disabled={!dirty || saving} onClick={() => void save({ ...draft, enabled: saved.enabled }, "구매 전 확인사항 문구를 저장했어요")}
          className="h-9 rounded-lg bg-ink px-4 text-[13px] font-bold text-white disabled:opacity-40">{saving ? "저장 중…" : "문구 저장"}</button>
      </div>

      {preview ? (
        <div className="mt-3 max-w-[420px] rounded-xl border border-line bg-white p-3">
          <PurchaseCheckpointBox value={{ ...draft, enabled: true }} />
        </div>
      ) : null}
    </div>
  );
}
