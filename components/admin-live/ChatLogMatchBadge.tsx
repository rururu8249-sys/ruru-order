"use client";

// [2026-11-29 사장님 「주문서에서도 채팅 기록 확인 표시·버튼·배지」]
//   주문 닉네임이 그 방송 유튜브 채팅에 있는지 보여 주는 작은 배지 — 누르면 채팅 기록 창.
//   읽기만(채팅 기록 표) · 돈·주문 무접촉. 1분마다 다시 읽음(채팅 기록은 1분 기록기가 쌓음).
import { useEffect, useMemo, useState } from "react";
import type { LiveOrder } from "./types";
import { openChatLog } from "./YoutubeChatLogDrawer";

type Level = "same" | "similar" | "maybe" | "none";
type MatchRow = { level: Level; count: number; author: string; site?: number };
export type ChatMatchMap = Record<string, MatchRow>; // key = 방송id\n닉네임

const nickOf = (o: LiveOrder) => String(o.youtubeNickname || o.nickname || "").trim();

export type ChatMatchEntry = { bc: string; nick: string; kakao?: string };

export function useChatLogMatch(orders: LiveOrder[]): ChatMatchMap {
  const entries = useMemo(() => orders.filter((o) => !o.isTestOrder).map((o) => ({
    bc: String(o.broadcastId || ""), nick: nickOf(o), kakao: String(o.kakao_id || ""),
  })), [orders]);
  return useChatLogMatchEntries(entries);
}

// [2026-11-29 사장님 「장바구니에도 표시」] 방송·닉네임(+카카오 계정 → 사이트 채팅 수)으로 묶어 방송마다 한 번 읽음
export function useChatLogMatchEntries(entries: ChatMatchEntry[]): ChatMatchMap {
  const want = useMemo(() => {
    const byBc = new Map<string, Map<string, string>>();
    for (const e of entries) {
      const bc = String(e.bc || "");
      const n = String(e.nick || "").trim();
      if (!bc || !n) continue;
      if (!byBc.has(bc)) byBc.set(bc, new Map());
      const m = byBc.get(bc)!;
      if (!m.get(n)) m.set(n, String(e.kakao || "").trim());
    }
    return [...byBc].map(([bc, m]) => [bc, [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1))] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [entries]);
  const wantKey = JSON.stringify(want);
  const [map, setMap] = useState<ChatMatchMap>({});
  useEffect(() => {
    if (!want.length) return;
    let alive = true;
    const load = async () => {
      const next: ChatMatchMap = {};
      await Promise.all(want.map(async ([bc, pairs]) => {
        try {
          const qs = new URLSearchParams({
            mode: "match", bc,
            nicks: pairs.map(([n]) => n).join("\n"),
            ks: pairs.filter(([, k]) => k).map(([n, k]) => `${n}\t${k}`).join("\n"),
          });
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
  same: { text: (m) => `채팅 ✓ ${m.count}`, cls: "border-ok-tx bg-ok-bg text-ok-tx", title: "이 방송 유튜브 채팅에 같은 닉네임이 있어요" },
  similar: { text: (m) => `채팅 비슷 ${m.count}`, cls: "border-warn-tx bg-warn-bg text-warn-tx", title: "닉네임이 조금 다른 채팅이 있어요 — 눌러서 확인" },
  maybe: { text: () => "채팅 확인 필요", cls: "border-warn-tx bg-warn-bg text-warn-tx", title: "같은 사람일 수도 있는 채팅 닉네임이 있어요 — 눌러서 확인" },
  none: { text: () => "채팅 없음", cls: "border-line bg-surface-2 text-ink-mute", title: "이 방송 유튜브 채팅에서 이 닉네임을 못 찾았어요(채팅은 1분마다 저장)" },
};

// [2026-12-08] quiet = 주문서 목록용(12/13부터 찾은 손님도 초록 배지로 보임),
//   «비슷·확인 필요·없음»처럼 볼 일이 있을 때만 보임. 채팅 기록은 주문상세 「채팅 기록」에서 그대로 열림.
export function ChatLogMatchBadge({ order, map, quiet = false }: { order: LiveOrder; map: ChatMatchMap; quiet?: boolean }) {
  return <ChatLogMatchChip bc={String(order.broadcastId || "")} nick={nickOf(order)} kakao={String(order.kakao_id || "")} phone={String(order.phone || "")} map={map} quiet={quiet} />;
}

export function ChatLogMatchChip({ bc, nick, kakao, phone, map, quiet = false }: { bc: string; nick: string; kakao?: string; phone?: string; map: ChatMatchMap; quiet?: boolean }) {
  const n = String(nick || "").trim();
  const m = bc && n ? map[`${bc}\n${n}`] : undefined;
  if (!m) return null;
  const site = Number(m.site) || 0;
  // 유튜브엔 없어도 사이트 채팅에 글이 있으면 «사이트 채팅 N»(손님이 사이트 채팅만 쓴 경우)
  const siteOnly = m.level === "none" && site > 0;
  // [2026-12-13 사장님 「미란박 채팅비슷 조차 안 뜸」] 찾은 손님도 초록 «채팅 ✓ N»으로 보임 — 숨기면 «찾음»과 «못 찾음»이 구분 안 됨(12/08 숨김 폐기)
  void quiet;
  const st = STYLE[m.level];
  const label = siteOnly ? `사이트 채팅 ${site}` : st.text(m);
  const cls = siteOnly ? STYLE.same.cls : st.cls;
  const baseTitle = siteOnly ? "유튜브 채팅엔 없고, 이 방송 사이트 채팅에 글이 있어요" : st.title;
  const title = (m.author && m.level !== "same" ? `${baseTitle} · ${m.author.replace(/^@+/, "")}` : baseTitle) + (site > 0 && !siteOnly ? ` · 사이트 채팅 ${site}` : "");
  return (
    <button
      type="button"
      title={title}
      aria-label={`${label} — 채팅 기록 보기`}
      onClick={(e) => { e.stopPropagation(); openChatLog(n, bc, kakao || "", phone || ""); }}
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-bold hover:opacity-80 ${cls}`}
    >
      {label}
    </button>
  );
}
