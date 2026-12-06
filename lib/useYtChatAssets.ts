"use client";
// lib/useYtChatAssets.ts — [2026-12-07] 유튜브에서 가져온 글의 그림 이모지·프로필 사진을 화면에 나온 것만 서버에 물어 받음
//   (방송 보며 주문 화면 LiveWatchView 와 채팅 뷰어 /chat-view 가 같이 씀). 처음 나온 이모지는 4초 뒤 3번까지 다시 물음.
import { useEffect, useMemo, useRef, useState } from "react";

type Msg = { badge?: string | null; botRef?: string; body: string; nickname: string };
const NAME_RE = /:[A-Za-z0-9_\-]{1,60}:/g;

export function isYoutubeChatMessage(m: { badge?: string | null; botRef?: string }): boolean {
  return m.badge !== "bot" && String(m.botRef || "").startsWith("yt:");
}

export function useYtChatAssets(messages: Msg[]) {
  const names = useMemo(() => {
    const set = new Set<string>();
    for (const m of messages) if (m.badge !== "bot") for (const x of String(m.body || "").match(NAME_RE) || []) set.add(x);
    return Array.from(set).sort().join(",");
  }, [messages]);
  const nicks = useMemo(() => {
    const set = new Set<string>();
    for (const m of messages) if (isYoutubeChatMessage(m) && m.nickname.startsWith("@")) set.add(m.nickname);
    return Array.from(set).sort().join(",");
  }, [messages]);
  const [emojiMap, setEmojiMap] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [retryTick, setRetryTick] = useState(0);
  const askedRef = useRef<Set<string>>(new Set());
  const retryRef = useRef<Map<string, number>>(new Map());
  const photoAskedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const missing = names ? names.split(",").filter((n) => !askedRef.current.has(n)) : [];
    if (!missing.length) return;
    const t = window.setTimeout(() => {
      missing.forEach((n) => askedRef.current.add(n));
      void fetch("/api/live-chat/emoji?yt=1&n=" + encodeURIComponent(missing.slice(0, 200).join(","))).then((r) => r.json()).then((j) => {
        if (j?.ok && j.map && typeof j.map === "object") setEmojiMap((prev) => ({ ...prev, ...j.map }));
        const notFound = missing.filter((n) => !(j?.map && j.map[n]) && (retryRef.current.get(n) || 0) < 3);
        if (notFound.length) window.setTimeout(() => { notFound.forEach((n) => { askedRef.current.delete(n); retryRef.current.set(n, (retryRef.current.get(n) || 0) + 1); }); setRetryTick((x) => x + 1); }, 4_000);
      }).catch(() => { missing.forEach((n) => askedRef.current.delete(n)); });
    }, 600);
    return () => window.clearTimeout(t);
  }, [names, retryTick]);

  useEffect(() => {
    const missing = nicks ? nicks.split(",").filter((n) => !photoAskedRef.current.has(n)) : [];
    if (!missing.length) return;
    const t = window.setTimeout(() => {
      missing.forEach((n) => photoAskedRef.current.add(n));
      void fetch("/api/live-chat/emoji?yt=1&photos=" + encodeURIComponent(missing.slice(0, 200).join(","))).then((r) => r.json()).then((j) => {
        if (j?.ok && j.photos && typeof j.photos === "object") setPhotos((prev) => ({ ...prev, ...j.photos }));
      }).catch(() => { missing.forEach((n) => photoAskedRef.current.delete(n)); });
    }, 500);
    return () => window.clearTimeout(t);
  }, [nicks]);

  /** 고르기 목록(그림이 이미 있는 것)을 표에 미리 더할 때 */
  const addEmojis = (add: Record<string, string>) => setEmojiMap((prev) => ({ ...add, ...prev }));
  return { emojiMap, photos, addEmojis };
}
