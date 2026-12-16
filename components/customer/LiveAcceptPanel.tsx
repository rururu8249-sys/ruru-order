"use client";
// [2026-12-08 사장님 06:43 「채팅 주문 글 누르면 방송 접수자 목록 — 나중에 주문서 들어오면 맞춰보게」]
//   방송 화면(관리자) 오른쪽 창. 접수한 채팅 글마다 그 방송 주문서를 맞춰 보여 준다(읽기만).
//   맞춤 순서 = 같은 카카오 계정 → 같은 닉네임 → 비슷한 닉네임(확인 필요). 주문·돈 무접촉.
import { useEffect, useMemo, useRef, useState } from "react";
import type { AcceptCatalogItem, LiveAcceptItem } from "@/lib/useLiveAccepts";
import { acceptSizeMismatch, compareAcceptLines, guessAcceptOptions, ACCEPT_LINES_MAX, type AcceptCompare, type AcceptLine } from "@/lib/liveAccepts";
import { pickProductForChat, type BotCandidate } from "@/lib/liveChatBot";
import { normalizeProductSearchText, productSearchMatches } from "@/lib/productSearch";

type Filter = "all" | "wait" | "in" | "check";
type Tab = Filter | "todo" | "diff";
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

/** [2026-12-17] 접수 상품 줄과 맞춘 주문서가 다른가 — 주문서가 아직이면 비교 안 함 */
export function acceptCompareOf(it: LiveAcceptItem): AcceptCompare | null {
  const lines = it.lines || [];
  if (!lines.length || acceptStatus(it) === "wait") return null;
  return compareAcceptLines(lines, it.match.orders);
}
const hasDiff = (c: AcceptCompare | null) => Boolean(c && (c.extra.length || c.lines.some((l) => l.state !== "ok")));
const optText = (l: { color: string; size: string }) => [l.color, l.size].filter(Boolean).join(" / ");
const miniBtn = (strong = false): React.CSSProperties => ({ height: 36, padding: "0 12px", borderRadius: 8, border: strong ? "1px solid #FFFFFF" : "1px solid #3A3A3A", background: strong ? "#FFFFFF" : "#1F1F1F", color: strong ? "#111111" : "#DDDDDD", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" });
const pill = (on: boolean): React.CSSProperties => ({ minWidth: 40, height: 36, padding: "0 12px", borderRadius: 9999, border: on ? "1px solid #FFFFFF" : "1px solid #3A3A3A", background: on ? "#FFFFFF" : "transparent", color: on ? "#111111" : "#DDDDDD", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" });

/** 접수 상품(관리자만 보는 기록) — 상품·색상·사이즈·수량을 적어 두고, 주문서가 들어오면 줄마다 맞춰 본다. 주문·장바구니·재고 무접촉. */
function AcceptLinesBox({ it, compare, catalog, autoOpen, onSave }: {
  it: LiveAcceptItem; compare: AcceptCompare | null; catalog: AcceptCatalogItem[]; autoOpen: boolean;
  onSave: (lines: AcceptLine[]) => Promise<void>;
}) {
  const lines = it.lines || [];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<AcceptCatalogItem | null>(null);
  const [color, setColor] = useState("");
  const [size, setSize] = useState("");
  const [qty, setQty] = useState(1);
  const [saving, setSaving] = useState(false);
  const [guessed, setGuessed] = useState(false);

  const pick = (c: AcceptCatalogItem | null, body = "") => {
    setPicked(c);
    const g = c ? guessAcceptOptions(body, c.colors, c.sizes) : { color: "", size: "", qty: 1 };
    setColor(g.color || (c && c.colors.length === 1 ? c.colors[0] : ""));
    setSize(g.size || (c && c.sizes.length === 1 ? c.sizes[0] : ""));
    setQty(g.qty);
  };
  // 처음 열 때 한 번 — 채팅 글에서 상품·사이즈·수량을 읽어 미리 채움(딱 하나로 읽힐 때만)
  useEffect(() => {
    if (!open || guessed || !catalog.length || !it.body) return;
    setGuessed(true);
    if (lines.length) return;
    const hit = pickProductForChat(it.body, catalog.map((c) => ({ ...c, line: "" })) as BotCandidate[]);
    const c = hit ? catalog.find((x) => x.productId === hit.cand.productId && x.detailName === hit.cand.detailName) : null;
    if (c) pick(c, it.body);
  }, [open, guessed, catalog, it.body, lines.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (autoOpen) { setOpen(true); boxRef.current?.scrollIntoView({ block: "nearest" }); } }, [autoOpen]);

  const results = useMemo(() => {
    const key = normalizeProductSearchText(q);
    if (!key || picked) return [];
    return catalog.filter((c) => c.texts.some((t) => productSearchMatches(t, q) || normalizeProductSearchText(t).includes(key))).slice(0, 6);
  }, [q, picked, catalog]);

  const save = async (next: AcceptLine[]) => { setSaving(true); try { await onSave(next); } finally { setSaving(false); } };
  const add = async () => {
    const name = picked ? picked.name : q.trim();
    if (!name || lines.length >= ACCEPT_LINES_MAX) return;
    await save([...lines, { productId: picked?.productId || "", name, color, size, qty }]);
    pick(null); setQ("");
  };
  const stateOf = (i: number) => compare?.lines[i];

  return (
    <div ref={boxRef} style={{ marginTop: 8, borderTop: "1px solid rgba(255,255,255,0.12)", paddingTop: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "#BBBBBB" }}>접수 상품{lines.length ? ` ${lines.length}개` : ""}</span>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ ...miniBtn(), marginLeft: "auto" }}>{open ? "접기" : lines.length ? "고치기" : "+ 상품 적기"}</button>
      </div>
      {lines.map((l, i) => {
        const s = stateOf(i);
        const badge = !s ? null : s.state === "ok" ? { t: "✓ 주문서에 있음", c: "#8BE0A8" } : s.state === "qty" ? { t: `수량 다름 · 주문서 ${s.orderedQty}개`, c: "#FFD66B" } : { t: "주문서에 없음", c: "#FFB4B4" };
        return (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 14 }}>
            <span style={{ minWidth: 0, flex: 1, wordBreak: "break-word" }}><b style={{ color: "#FFF" }}>{l.name}</b>{optText(l) ? ` · ${optText(l)}` : ""} · {l.qty}개</span>
            {badge ? <span style={{ flexShrink: 0, fontSize: 13, fontWeight: 700, color: badge.c }}>{badge.t}</span> : null}
            {open ? <button type="button" disabled={saving} onClick={() => void save(lines.filter((_, k) => k !== i))} style={{ flexShrink: 0, height: 36, padding: "0 8px", border: "none", background: "transparent", color: "#FFB4B4", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>삭제</button> : null}
          </div>
        );
      })}
      {compare && compare.extra.length ? (
        <div style={{ marginTop: 6, padding: "8px 10px", borderRadius: 8, background: "#33290F", border: "1px solid #7A5D16", fontSize: 13, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, color: "#FFD66B" }}>접수 안 한 상품이 주문서에 있어요</div>
          {compare.extra.map((r, i) => <div key={i} style={{ color: "#EEE" }}>{r.name}{optText(r) ? ` · ${optText(r)}` : ""} · {r.qty}개</div>)}
        </div>
      ) : null}
      {open ? (
        <div style={{ marginTop: 8, padding: 10, borderRadius: 8, background: "rgba(0,0,0,0.3)", display: "flex", flexDirection: "column", gap: 8 }}>
          {picked ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {picked.imageUrl ? <img src={picked.imageUrl} alt="" style={{ width: 40, height: 40, objectFit: "cover", flexShrink: 0 }} /> : null}
              <b style={{ flex: 1, minWidth: 0, fontSize: 14, color: "#FFF", wordBreak: "break-word" }}>{picked.name}{picked.soldOut ? " (품절)" : ""}</b>
              <button type="button" onClick={() => pick(null)} style={miniBtn()}>바꾸기</button>
            </div>
          ) : (
            <>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="상품번호·이름 (예: 319)" aria-label="접수 상품 찾기"
                style={{ height: 40, borderRadius: 8, border: "1px solid #3A3A3A", background: "#161616", color: "#FFF", padding: "0 12px", fontSize: 16, fontFamily: "inherit" }} />
              {results.map((c) => (
                <button key={`${c.productId}|${c.detailName}`} type="button" onClick={() => pick(c, it.body)}
                  style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44, padding: "4px 8px", borderRadius: 8, border: "1px solid #333", background: "#1F1F1F", color: "#FFF", fontSize: 14, fontFamily: "inherit", textAlign: "left", cursor: "pointer" }}>
                  {c.imageUrl ? <img src={c.imageUrl} alt="" style={{ width: 36, height: 36, objectFit: "cover", flexShrink: 0 }} /> : null}
                  <span style={{ minWidth: 0, wordBreak: "break-word" }}>{c.name}{c.soldOut ? " (품절)" : ""}</span>
                </button>
              ))}
              {q.trim() && !results.length ? <div style={{ fontSize: 13, color: "#999" }}>방송 상품에서 못 찾았어요. 「넣기」를 누르면 적은 글자 그대로 들어가요.</div> : null}
            </>
          )}
          {picked && picked.colors.length > 1 ? <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{picked.colors.map((c) => <button key={c} type="button" aria-pressed={color === c} onClick={() => setColor(color === c ? "" : c)} style={pill(color === c)}>{c}</button>)}</div> : null}
          {picked && picked.sizes.length ? <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{picked.sizes.map((z) => <button key={z} type="button" aria-pressed={size === z} onClick={() => setSize(size === z ? "" : z)} style={pill(size === z)}>{z}</button>)}</div>
            : (picked || q.trim()) ? <input value={size} onChange={(e) => setSize(e.target.value)} placeholder="사이즈·색상 (없으면 비워 두세요)" aria-label="사이즈"
                style={{ height: 40, borderRadius: 8, border: "1px solid #3A3A3A", background: "#161616", color: "#FFF", padding: "0 12px", fontSize: 16, fontFamily: "inherit" }} /> : null}
          {picked || q.trim() ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button type="button" aria-label="한 개 줄이기" onClick={() => setQty((n) => Math.max(1, n - 1))} style={{ ...pill(false), width: 40, padding: 0 }}>−</button>
              <b style={{ minWidth: 32, textAlign: "center", fontSize: 15 }}>{qty}개</b>
              <button type="button" aria-label="한 개 늘리기" onClick={() => setQty((n) => Math.min(99, n + 1))} style={{ ...pill(false), width: 40, padding: 0 }}>+</button>
              <button type="button" disabled={saving || lines.length >= ACCEPT_LINES_MAX} onClick={() => void add()} style={{ ...miniBtn(true), marginLeft: "auto", height: 40, padding: "0 20px", opacity: saving ? 0.6 : 1 }}>{saving ? "저장 중…" : "넣기"}</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default function LiveAcceptPanel({ items, error, busyIds, onRemove, onClose, onReload, catalog = [], editMid = null, onSaveLines }: {
  catalog?: AcceptCatalogItem[];
  /** 방금 접수한 글 — 그 줄의 상품 적기 칸을 바로 엶 */
  editMid?: number | null;
  onSaveLines?: (mid: number, lines: AcceptLine[]) => Promise<void>;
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

  const withStatus = useMemo(() => items.filter((x) => x.nickname || x.body).map((x) => { const cmp = acceptCompareOf(x); return { it: x, st: acceptStatus(x), cmp, diff: hasDiff(cmp) }; }), [items]);
  const counts = useMemo(() => ({
    todo: withStatus.filter((x) => x.st === "wait" || x.st === "check" || x.diff).length,
    diff: withStatus.filter((x) => x.diff).length,
    all: withStatus.length,
    wait: withStatus.filter((x) => x.st === "wait").length,
    in: withStatus.filter((x) => x.st === "in").length,
    check: withStatus.filter((x) => x.st === "check").length,
  }), [withStatus]);
  const shown = filter === "todo"
    ? withStatus.filter((x) => x.st === "wait" || x.st === "check" || x.diff) // 할 일 = 오래 기다린 것이 위
    : filter === "diff" ? withStatus.filter((x) => x.diff)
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
        {chip("todo", "할 일")}{chip("wait", "주문서 아직")}{chip("check", "확인 필요")}{counts.diff ? chip("diff", "상품 다름") : null}{chip("in", "주문서 들어옴")}{chip("all", "전체")}
      </div>
      {error ? <div style={{ margin: "0 16px 8px", padding: "8px 10px", borderRadius: 8, background: "#3A1F22", color: "#FFB4B4", fontSize: 13 }}>{error}</div> : null}
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        {shown.length === 0 ? (
          <div style={{ padding: "32px 8px", textAlign: "center", color: "#999", fontSize: 14, lineHeight: 1.6 }}>
            {counts.all === 0 ? <>채팅 글에 마우스를 올리고 「접수」를 누르면<br />여기에 모여요.</> : filter === "todo" ? "할 일이 없어요. 접수한 손님 주문서가 다 들어왔어요." : "이 칸에 해당하는 접수가 없어요."}
          </div>
        ) : shown.map(({ it, st, cmp }) => {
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
              {onSaveLines ? <AcceptLinesBox it={it} compare={cmp} catalog={catalog} autoOpen={editMid === it.mid} onSave={(lines) => onSaveLines(it.mid, lines)} /> : null}
            </div>
          );
        })}
      </div>
      <div style={{ padding: "10px 16px 14px", borderTop: "1px solid #2A2A2A", fontSize: 12, color: "#888", lineHeight: 1.5 }}>
        주문서는 같은 카카오 계정 → 같은 닉네임 → 비슷한 닉네임 순서로 찾아요. 접수 상품은 관리자만 보는 기록이에요. 손님 장바구니·재고는 안 바뀌고, 채팅창엔 아무 글도 안 올라가요.
      </div>
    </div>
  );
}
