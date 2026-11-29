"use client";

// [2026-11-29 사장님 「주문서에서도 채팅 기록 확인 표시·버튼·배지」]
//   주문 닉네임이 그 방송 유튜브 채팅에 있는지 보여 주는 작은 배지 — 누르면 채팅 기록 창.
//   읽기만(채팅 기록 표) · 돈·주문 무접촉. 1분마다 다시 읽음(채팅 기록은 1분 기록기가 쌓음).
import { useEffect, useMemo, useState } from "react";
import type { LiveOrder } from "./types";
import { openChatLog } from "./YoutubeChatLogDrawer";

type Level = "same" | "similar" | "maybe" | "none";
type MatchRow = { level: Level; count: number; author: string };
export type ChatMatchMap = Record<string, MatchRow>; // key = 방송id\n닉네임

const nickOf = (o: LiveOrder) => String(o.youtubeNickname || o.nickname || "").trim();

export function useChatLogMatch(orders: LiveOrder[]): ChatMatchMap {
  const want = useMemo(() => {
    const byBc = new Map<string, Set<string>>();
    for (const o of orders) {
      const bc = String(o.broadcastId || "");
      const n = nickOf(o);
      if (!bc || !n || o.isTestOrder) continue;
      if (!byBc.has(bc)) byBc.set(bc, new Set());
      byBc.get(bc)!.add(n);
    }
    return [...byBc].map(([bc, s]) => [bc, [...s].sort()] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [orders]);
  const wantKey = JSON.stringify(want);
  const [map, setMap] = useState<ChatMatchMap>({});
  useEffect(() => {
    if (!want.length) return;
    let alive = true;
    const load = async () => {
      const next: ChatMatchMap = {};
      await Promise.all(want.map(async ([bc, nicks]) => {
        try {
          const qs = new URLSearchParams({ mode: "match", bc, nicks: nicks.join("\n") });
          const r = await fetch(`/api/admin-live/youtube-chat-log?${qs}`, { cache: "no-store" });
          const j = await r.json().catch(() => null);
          if (!j?.ok || !j.match) return;
          for (const [n, v] of Object.entries(j.match as Record<string, MatchRow>)) next[`${bc}\n${n}`] = v;
        } catch { /* 못 읽으면 배지만 안 보임 */ }
      }));
      if (alive) setMap((prev) => ({ ...prev, ...next }));
    };
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    return () => { alive = false; window.clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantKey]);
  return map;
}

const STYLE: Record<Level, { text: (m: MatchRow) => string; cls: string; title: string }> = {
  same: { text: (m) => `채팅 ${m.count}`, cls: "border-line bg-surface text-ink-soft", title: "이 방송 유튜브 채팅에 같은 닉네임이 있어요" },
  similar: { text: (m) => `채팅 비슷 ${m.count}`, cls: "border-warn-tx bg-warn-bg text-warn-tx", title: "닉네임이 조금 다른 채팅이 있어요 — 눌러서 확인" },
  maybe: { text: () => "채팅 확인 필요", cls: "border-warn-tx bg-warn-bg text-warn-tx", title: "같은 사람일 수도 있는 채팅 닉네임이 있어요 — 눌러서 확인" },
  none: { text: () => "채팅 없음", cls: "border-line bg-surface-2 text-ink-mute", title: "이 방송 유튜브 채팅에서 이 닉네임을 못 찾았어요(채팅은 1분마다 저장)" },
};

export function ChatLogMatchBadge({ order, map }: { order: LiveOrder; map: ChatMatchMap }) {
  const bc = String(order.broadcastId || "");
  const n = nickOf(order);
  const m = bc && n ? map[`${bc}\n${n}`] : undefined;
  if (!m) return null;
  const st = STYLE[m.level];
  const label = st.text(m);
  const title = m.author && m.level !== "same" ? `${st.title} · ${m.author.replace(/^@+/, "")}` : st.title;
  return (
    <button
      type="button"
      title={title}
      aria-label={`${label} — 채팅 기록 보기`}
      onClick={(e) => { e.stopPropagation(); openChatLog(n, bc); }}
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-bold hover:opacity-80 ${st.cls}`}
    >
      {label}
    </button>
  );
}
