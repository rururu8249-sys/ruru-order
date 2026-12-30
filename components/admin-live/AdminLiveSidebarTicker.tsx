"use client";

// [2026-12-30 12:10 사장님 「배포 요청」] 흐르는 공지 켜기/끄기 — 왼쪽 방송 카드(잠시 멈춤 아래). 글 쓰기는 「방송 설정」 창(LiveHeader)에서.
//   settings widget_ticker_v1 의 on 만 바꾼다(글은 저장 직전에 다시 읽은 값 그대로). 표시 전용 — 돈·주문 무관.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { pokeLiveSetting } from "@/lib/liveEvents";
import { showAdminToast } from "@/lib/adminToast";
import { WIDGET_TICKER_CHANGED, WIDGET_TICKER_KEY, parseWidgetTicker, type WidgetTicker } from "@/lib/widgetTicker";

async function readTicker(): Promise<WidgetTicker> {
  const { data, error } = await supabase.from("settings").select("value").eq("key", WIDGET_TICKER_KEY).maybeSingle();
  if (error) throw error;
  return parseWidgetTicker((data as { value?: unknown } | null)?.value);
}

export default function AdminLiveSidebarTicker({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [ticker, setTicker] = useState<WidgetTicker | null>(null);
  const [saving, setSaving] = useState(false);
  const reload = useCallback(() => { void readTicker().then(setTicker).catch(() => {}); }, []);
  useEffect(() => {
    reload();
    const onVis = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener(WIDGET_TICKER_CHANGED, reload);
    document.addEventListener("visibilitychange", onVis);
    return () => { window.removeEventListener(WIDGET_TICKER_CHANGED, reload); document.removeEventListener("visibilitychange", onVis); };
  }, [reload]);

  const toggle = async () => {
    if (saving || !ticker) return;
    const on = !ticker.on;
    setSaving(true);
    try {
      const fresh = await readTicker();
      if (on && !fresh.text) {
        setTicker(fresh);
        showAdminToast("흐르게 할 글을 먼저 적어 주세요.", "error");
        onOpenSettings();
        return;
      }
      const next = { on, text: fresh.text };
      const { error } = await supabase.from("settings").upsert([{ key: WIDGET_TICKER_KEY, value: JSON.stringify(next) }], { onConflict: "key" });
      if (error) throw error;
      setTicker(next);
      void pokeLiveSetting("widget_ticker");
      window.dispatchEvent(new Event(WIDGET_TICKER_CHANGED));
      showAdminToast(on ? "흐르는 공지를 켰어요." : "흐르는 공지를 껐어요.", "success");
    } catch { showAdminToast("저장하지 못했어요. 다시 눌러 주세요.", "error"); } finally { setSaving(false); }
  };

  const on = ticker?.on === true;
  return (
    <button type="button" role="switch" aria-checked={on} disabled={saving || !ticker} onClick={() => void toggle()}
      title={ticker?.text || "글은 「방송 설정」에서 적어요"}
      className="mt-1.5 flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] font-bold text-ink transition hover:bg-surface-2 disabled:opacity-50">
      <span>흐르는 공지</span>
      <span aria-hidden className={`relative h-6 w-10 shrink-0 rounded-full transition ${on ? "bg-ink" : "bg-line"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}
