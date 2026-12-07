"use client";
// lib/useYtChatMode.ts — [2026-12-07 16:57 사장님 「유튜브처럼 주요 채팅 / 실시간 채팅 고를 수 있게」]
//   실시간 채팅(기본) = 모든 글. 주요 채팅 = 유튜브가 «주요 채팅»에서 걸러 낸 유튜브 글만 숨김(사이트 손님 글은 그대로).
//   고른 값은 이 기기에만 기억. 주요 채팅일 때만 8초마다 숨길 번호를 서버에 물음.
import { useCallback, useEffect, useState } from "react";

export type YtChatMode = "live" | "top";
const KEY = "ruru_chat_mode_v1";

export function useYtChatMode(broadcastId: string) {
  const [mode, setModeState] = useState<YtChatMode>("live");
  const [notTop, setNotTop] = useState<Set<string>>(() => new Set());
  useEffect(() => { try { if (window.localStorage.getItem(KEY) === "top") setModeState("top"); } catch { /* 기본 */ } }, []);
  const setMode = (m: YtChatMode) => { setModeState(m); try { window.localStorage.setItem(KEY, m); } catch { /* */ } };
  useEffect(() => {
    if (mode !== "top" || !broadcastId) return;
    let stop = false;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/live-chat/emoji?yt=1&nottop=" + encodeURIComponent(broadcastId)).then((r) => r.json()).then((j) => {
        if (!stop && j?.ok && Array.isArray(j.ids)) setNotTop(new Set((j.ids as string[]).map((x) => "yt:" + x)));
      }).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 8_000);
    return () => { stop = true; window.clearInterval(t); };
  }, [mode, broadcastId]);
  /** 이 글을 지금 고른 보기에서 보여 줄지 */
  const show = useCallback((m: { botRef?: string }) => mode === "live" || !notTop.has(String(m.botRef || "")), [mode, notTop]);
  return { mode, setMode, show };
}
