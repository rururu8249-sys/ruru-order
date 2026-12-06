"use client";

// [2026-12-07 00:04 사장님 「설정 들어가서 봐야 해? 사이드바에서 바로 보게」] 유튜브 채팅 → 사이트 채팅 상태 한 줄 — 왼쪽 사이드바(지금 접속 아래).
//   방송 중 받는 중이면 「● 받는 중 · 평균 N초」, 예비(B)로 받으면 「● 예비로 받는 중」, 최근 5분 안에 못 가져왔으면 「○ 안 됨 · 이유」. 방송 아닐 땐 안 보임.
//   읽기 전용: /api/youtube/admin?mirror=1 (구글 호출 없음) 30초마다, 화면이 보일 때만.
import { useEffect, useState } from "react";

type Status = {
  aliveAt: number;
  scrapeAliveAt?: number;
  scrapeLast?: { at?: string; ok?: boolean; lagMs?: number | null; reason?: string } | null;
};

const POLL_MS = 30_000;

export default function AdminLiveSidebarYtChat() {
  const [st, setSt] = useState<Status | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/youtube/admin?mirror=1", { cache: "no-store" });
        const j = await res.json().catch(() => null);
        if (!stopped && j?.ok) { setSt(j as Status); setNow(Date.now()); }
      } catch { /* 보조 표시라 실패 무시 */ }
    };
    void load();
    const t = window.setInterval(() => { void load(); }, POLL_MS);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stopped = true; window.clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  if (!st) return null;
  const scrapeAlive = Boolean(st.scrapeAliveAt && now - st.scrapeAliveAt < 120_000);
  const anyAlive = st.aliveAt > 0 && now - st.aliveAt < 120_000;
  const sl = st.scrapeLast || null;
  const recentFail = Boolean(sl && sl.ok === false && sl.at && now - Date.parse(sl.at) < 5 * 60_000);
  let dot = "", main = "", sub = "";
  if (scrapeAlive) {
    dot = "ok"; main = "받는 중";
    sub = sl?.lagMs != null ? `평균 ${(sl.lagMs / 1000).toFixed(1)}초 늦게` : "사이트 채팅에 바로 표시";
  } else if (anyAlive) {
    dot = "ok"; main = "예비로 받는 중"; sub = "시험용 연결(공식)";
  } else if (recentFail) {
    dot = "warn"; main = "안 됨"; sub = sl?.reason || "가져오지 못함";
  } else return null;
  return (
    <section className="mt-3 shrink-0 rounded-xl border border-line bg-surface p-3" title="유튜브 채팅을 사이트 채팅에 띄우는 상태 · 자세한 건 설정 › 알림 › 유튜브 알림">
      <div className="flex w-full items-center gap-2">
        <span className={`inline-flex h-2.5 w-2.5 shrink-0 rounded-full ${dot === "ok" ? "bg-[var(--color-ok-tx)]" : "bg-[var(--color-warn-tx)]"}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-bold text-ink">유튜브 채팅 {main}</span>
          <span className="block truncate text-[12px] text-ink-mute tabular-nums">{sub}</span>
        </span>
      </div>
    </section>
  );
}
