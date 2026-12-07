"use client";
// [2026-12-07 16:57 사장님 「유튜브처럼 주요 채팅 / 실시간 채팅 고르기」] 채팅 칸 제목 자리의 고르기(유튜브 PC 채팅 머리 「주요 채팅 ▾」와 같은 모양)
import { useEffect, useRef, useState } from "react";
import type { YtChatMode } from "@/lib/useYtChatMode";

const OPTS: Array<[YtChatMode, string, string]> = [
  ["top", "주요 채팅", "유튜브가 걸러 낸 글은 안 보여요"],
  ["live", "실시간 채팅", "모든 글이 보여요"],
];

export function ChatModeSelect({ mode, onChange, fontSize = 16 }: { mode: YtChatMode; onChange: (m: YtChatMode) => void; fontSize?: number }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  const label = OPTS.find((o) => o[0] === mode)?.[1] || "실시간 채팅";
  return (
    <div ref={boxRef} style={{ position: "relative", minWidth: 0 }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, padding: "0 6px", border: "none", background: "transparent", color: "#F1F1F1", fontSize, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
        {label}
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open ? (
        <div role="menu" style={{ position: "absolute", top: "100%", left: 0, zIndex: 30, minWidth: 240, padding: "8px 0", borderRadius: 12, background: "#282828", boxShadow: "0 8px 24px rgba(0,0,0,.5)" }}>
          {OPTS.map(([k, t, d]) => (
            <button key={k} type="button" role="menuitemradio" aria-checked={mode === k} onClick={() => { onChange(k); setOpen(false); }}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "10px 16px", border: "none", background: mode === k ? "#3A3A3A" : "transparent", color: "#F1F1F1", cursor: "pointer" }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{t}</span>
              <span style={{ display: "block", fontSize: 13, color: "#AAAAAA", marginTop: 2 }}>{d}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
