"use client";
// lib/useYtMirrorAlive.ts — [2026-12-07 01:53 사장님] 유튜브 채팅 가져오기가 돌고 있는지(15초마다, 화면 보일 때만).
//   true = 사이트 채팅에 유튜브 글이 들어오는 중 → 유튜브 기본 채팅창 숨김(한 채팅창). false = 끊김 → 원래대로(유튜브 채팅창 + 사이트 채팅).
//   null = 아직 모름(처음엔 원래 화면 유지). 한 번 실패해도 바로 안 바꾸고 «2번 연속» 같은 값일 때만 바꿈(깜빡임 방지).
import { useEffect, useRef, useState } from "react";

export function useYtMirrorAlive(enabled: boolean): boolean | null {
  const [alive, setAlive] = useState<boolean | null>(null);
  const lastRef = useRef<boolean | null>(null);
  const curRef = useRef<boolean | null>(null);
  const set = (v: boolean | null) => { curRef.current = v; setAlive(v); };
  useEffect(() => {
    if (!enabled) { set(null); lastRef.current = null; return; }
    let stop = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const j = await (await fetch("/api/live-chat/yt-status", { cache: "no-store" })).json();
        const v = Boolean(j?.ok && j.alive);
        if (stop) return;
        if (lastRef.current === v || (curRef.current === null && v === false)) set(v);
        lastRef.current = v;
      } catch { /* 다음에 */ }
    };
    void check();
    const t = window.setInterval(() => { void check(); }, 15_000);
    const onVis = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stop = true; window.clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
  return alive;
}
