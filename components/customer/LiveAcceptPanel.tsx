"use client";
// [2026-12-08 사장님 06:43 「채팅 주문 글 누르면 방송 접수자 목록 — 나중에 주문서 들어오면 맞춰보게」]
//   방송 화면(관리자) 오른쪽 창. 접수한 채팅 글마다 그 방송 주문서를 맞춰 보여 준다(읽기만).
//   맞춤 순서 = 같은 카카오 계정 → 같은 닉네임 → 비슷한 닉네임(확인 필요). 주문·돈 무접촉.
import { useEffect, useMemo, useState } from "react";
import type { LiveAcceptItem } from "@/lib/useLiveAccepts";
import { acceptSizeMismatch } from "@/lib/liveAccepts";

type Filter = "all" | "wait" | "in" | "check";
type Tab = Filter | "todo";
/** [2026-12-09] 주문서 아직 이만큼 지나면 빨강 */
const LATE_MIN = 10;

const kstTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "";
};
const minsSince = (iso: string, now: number) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60000)) : 0;
};

export function acceptStatus(it: LiveAcceptItem): Filter {
  const m = it.match;
  if (m.level === "none" || !m.orders.length) return "wait";
  if (m.level === "same" && m.orders.some((o) => !o.canceled)) return "in";
  if (m.level === "same") return "wait"; // 주문서가 전부 취소됨
  return "check";
}

export default function LiveAcceptPanel({ items, error, busyIds, onRemove, onClose, onReload }: {
  items: LiveAcceptItem[];
  error: string;
  busyIds: Set<number>;
  onRemove: (mid: number) => void;
  onClose: () => void;
  onReload: () => void;
}) {
  // [2026-12-09 사장님 00:19 「실무에서 쓰기 쉽게」] 처음엔 «할 일»(주문서 아직 + 확인 필요)만, 오래 기다린 것부터
  const [filter, setFilter] = useState<Tab>("todo");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const withStatus = useMemo(() => items.filter((x) => x.nickname || x.body).map((x) => ({ it: x, st: acceptStatus(x) })), [items]);
  const counts = useMemo(() => ({
    todo: withStatus.filter((x) => x.st === "wait" || x.st === "check").length,
    all: withStatus.length,
    wait: withStatus.filter((x) => x.st === "wait").length,
    in: withStatus.filter((x) => x.st === "in").length,
    check: withStatus.filter((x) => x.st === "check").length,
  }), [withStatus]);
  const shown = filter === "todo"
    ? withStatus.filter((x) => x.st === "wait" || x.st === "check") // 할 일 = 오래 기다린 것이 위
    : withStatus.filter((x) => filter === "all" || x.st === filter).slice().reverse(); // 나머지 = 최근 접수가 위

  const chip = (key: Tab, label: string) => (
    <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
      style={{ height: 36, padding: "0 12px", borderRadius: 9999, border: filter === key ? "1px solid #FFFFFF" : "1px solid #3A3A3A", background: filter === key ? "#FFFFFF" : "#1F1F1F", color: filter === key ? "#111111" : "#DDDDDD", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
      {label} {counts[key]}
    </button>
  );

  return (
    <div role="dialog" aria-modal="false" aria-label="방송 접수 목록"
      style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(460px, 100vw)", zIndex: 90, background: "#161616", color: "#F1F1F1", borderLeft: "1px solid #333", boxShadow: "-8px 0 24px rgba(0,0,0,0.45)", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "16px 16px 12px" }}>
        <div style={{ fontSize: 18, fontWeight: 800 }}>방송 접수 {counts.all}명</div>
        <button type="button" onClick={onReload} style={{ marginLeft: "auto", height: 36, padding: "0 12px", borderRadius: 8, border: "1px solid #3A3A3A", background: "#1F1F1F", color: "#DDD", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>새로고침</button>
        <button type="button" onClick={onClose} aria-label="닫기" style={{ height: 36, padding: "0 12px", borderRadius: 8, border: "1px solid #3A3A3A", background: "#1F1F1F", color: "#DDD", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>닫기</button>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "0 16px 12px" }}>
        {chip("todo", "할 일")}{chip("wait", "주문서 아직")}{chip("check", "확인 필요")}{chip("in", "주문서 들어옴")}{chip("all", "전체")}
      </div>
      {error ? <div style={{ margin: "0 16px 8px", padding: "8px 10px", borderRadius: 8, background: "#3A1F22", color: "#FFB4B4", fontSize: 13 }}>{error}</div> : null}
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        {shown.length === 0 ? (
          <div style={{ padding: "32px 8px", textAlign: "center", color: "#999", fontSize: 14, lineHeight: 1.6 }}>
            {counts.all === 0 ? <>채팅 글에 마우스를 올리고 「접수」를 누르면<br />여기에 모여요.</> : filter === "todo" ? "할 일이 없어요. 접수한 손님 주문서가 다 들어왔어요." : "이 칸에 해당하는 접수가 없어요."}
          </div>
        ) : shown.map(({ it, st }) => {
          const m = it.match;
          const waitMin = minsSince(it.at || it.addedAt, now);
          const late = st === "wait" && waitMin >= LATE_MIN && !(m.orders.length && m.orders.every((o) => o.canceled));
          const sizeMiss = st !== "wait" ? acceptSizeMismatch(it.body, m.orders) : null;
          const tone = st === "in" ? { bg: "#16301F", bd: "#2E6B43", tx: "#8BE0A8", label: "주문서 들어옴" }
            : st === "check" ? { bg: "#33290F", bd: "#7A5D16", tx: "#FFD66B", label: m.how === "name" ? "주문서 받는 분 이름이 같아요 — 확인 필요" : "비슷한 닉네임 — 확인 필요" }
            : late ? { bg: "#3A1F22", bd: "#8A3A40", tx: "#FFB4B4", label: `주문서 아직 · ${waitMin}분 지남` }
            : { bg: "#1F1F1F", bd: "#333", tx: "#BBBBBB", label: m.orders.length && m.orders.every((o) => o.canceled) ? "주문서 취소됨" : `주문서 아직 · ${waitMin}분 지남` };
          const live = m.orders.filter((o) => !o.canceled);
          const list = (live.length ? live : m.orders).slice(0, 3);
          return (
            <div key={it.mid} style={{ border: `1px solid ${tone.bd}`, borderRadius: 12, background: tone.bg, padding: 12 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 12, color: "#999", flexShrink: 0 }}>{kstTime(it.at)}</span>
                <span style={{ fontSize: 14, fontWeight: 800, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.nickname}</span>
                {it.fromYoutube ? <svg role="img" aria-label="유튜브 채팅" width="15" height="11" viewBox="0 0 15 11" style={{ flexShrink: 0 }}><rect width="15" height="11" rx="3" fill="#FF0033" /><path d="M6 3.2v4.6L10 5.5z" fill="#FFFFFF" /></svg> : null}
                <button type="button" disabled={busyIds.has(it.mid)} onClick={() => onRemove(it.mid)}
                  style={{ marginLeft: "auto", flexShrink: 0, height: 28, padding: "0 8px", borderRadius: 6, border: "none", background: "transparent", color: "#999", fontSize: 12, cursor: "pointer" }}>접수 취소</button>
              </div>
              <div style={{ marginTop: 4, fontSize: 15, fontWeight: 600, color: "#FFFFFF", wordBreak: "break-word" }}>{it.body}</div>
              <div style={{ marginTop: 8, fontSize: 13, fontWeight: 700, color: tone.tx }}>{tone.label}{st !== "wait" && m.how === "account" ? " · 같은 카카오 계정" : ""}</div>
              {sizeMiss ? (
                <div style={{ marginTop: 6, padding: "6px 10px", borderRadius: 8, background: "#3A1F22", border: "1px solid #8A3A40", color: "#FFB4B4", fontSize: 13, fontWeight: 700 }}>
                  사이즈 다름 · 채팅 {sizeMiss.chat.join(", ")} / 주문서 {sizeMiss.order.join(", ")}
                </div>
              ) : null}
              {list.length ? (
                <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 6 }}>
                  {list.map((o) => (
                    <div key={o.code} style={{ borderRadius: 8, background: "rgba(0,0,0,0.25)", padding: "8px 10px", fontSize: 13, lineHeight: 1.5 }}>
                      <div style={{ color: "#DDD" }}>
                        <b style={{ color: "#FFF" }}>{o.nickname || "-"}</b>{o.name ? ` · ${o.name}` : ""} · {kstTime(o.createdAt)} 주문서{o.canceled ? " · 취소됨" : o.status ? ` · ${o.status}` : ""}
                      </div>
                      {o.items.slice(0, 4).map((line, i) => <div key={i} style={{ color: "#CCC" }}>{line}</div>)}
                      {o.items.length > 4 ? <div style={{ color: "#999" }}>외 {o.items.length - 4}개</div> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div style={{ padding: "10px 16px 14px", borderTop: "1px solid #2A2A2A", fontSize: 12, color: "#888", lineHeight: 1.5 }}>
        주문서는 같은 카카오 계정 → 같은 닉네임 → 비슷한 닉네임 순서로 찾아요. 채팅창엔 아무 글도 안 올라가요.
      </div>
    </div>
  );
}
