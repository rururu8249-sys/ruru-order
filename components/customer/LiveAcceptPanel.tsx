"use client";
// [2026-12-08 사장님 06:43 「채팅 주문 글 누르면 방송 접수자 목록 — 나중에 주문서 들어오면 맞춰보게」]
//   방송 화면(관리자) 오른쪽 창. 접수한 채팅 글마다 그 방송 주문서를 맞춰 보여 준다(읽기만).
//   맞춤 순서 = 같은 카카오 계정 → 같은 닉네임 → 비슷한 닉네임(확인 필요). 주문·돈 무접촉.
import { useEffect, useMemo, useRef, useState } from "react";
import type { AcceptCatalogItem, LiveAcceptItem } from "@/lib/useLiveAccepts";
import { acceptSizeMismatch, compareAcceptLines, guessAcceptOptions, guessAcceptColors, ACCEPT_LINES_MAX, type AcceptCompare, type AcceptLine } from "@/lib/liveAccepts";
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

type GroupLine = AcceptLine & { mid: number; idx: number };
const cellKey = (c: string, z: string) => `${c}\u0001${z}`;

/** 접수 상품(관리자만 보는 기록) — 손님 한 명의 접수 글 전부를 한 칸에서. 주문·장바구니·재고 무접촉.
 *  [2026-12-17 사장님 20:16 「등록 상품 고르기 쉽게 · 여러 개 시키는 사람 접수가 어렵다」]
 *   상품 = 채팅 글에서 읽음 → 못 읽으면 방금 접수한 상품(대부분 지금 소개 중인 상품) → 최근 접수 상품 사진 버튼 → 검색.
 *   옵션 = 색상×사이즈 표에서 칸을 누르면 +1(여러 칸 한 번에) → 「넣기」 한 번. 넣은 뒤에도 상품은 그대로라 다음 줄을 바로 누른다. */
function AcceptLinesBox({ items, compare, catalog, recent, editMid, onSave, below }: {
  below?: React.ReactNode;
  items: LiveAcceptItem[]; compare: AcceptCompare | null; catalog: AcceptCatalogItem[]; recent: AcceptCatalogItem[]; editMid: number | null;
  onSave: (mid: number, lines: AcceptLine[]) => Promise<void>;
}) {
  const lines: GroupLine[] = useMemo(() => items.flatMap((it) => (it.lines || []).map((l, idx) => ({ ...l, mid: it.mid, idx }))), [items]);
  const target = items.find((x) => x.mid === editMid) || items[items.length - 1];
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<AcceptCatalogItem | null>(null);
  const [cells, setCells] = useState<Record<string, number>>({});
  const [freeOpt, setFreeOpt] = useState("");
  const [saving, setSaving] = useState(false);
  const guessedFor = useRef<number | null>(null);

  const pick = (c: AcceptCatalogItem | null, body = "") => {
    setPicked(c); setFreeOpt("");
    const next: Record<string, number> = {};
    if (c && body) {
      const g = guessAcceptOptions(body, c.colors, c.sizes);
      const cols = guessAcceptColors(body, c.colors);
      const useCols = cols.length ? cols : c.colors.length <= 1 ? [c.colors[0] || ""] : [];
      const size = g.size || (c.sizes.length === 1 ? c.sizes[0] : "");
      if (useCols.length && (size || !c.sizes.length)) for (const col of useCols) next[cellKey(col, size)] = g.qty;
    }
    setCells(next);
  };
  // 접수 글마다 한 번 — 채팅 글에서 상품·색상·사이즈·수량을 읽어 미리 채움. 상품을 못 읽으면 방금 접수한 상품.
  useEffect(() => {
    if (!open || !catalog.length || !target || guessedFor.current === target.mid) return;
    guessedFor.current = target.mid;
    if ((target.lines || []).length) return;
    const hit = target.body ? pickProductForChat(target.body, catalog.map((c) => ({ ...c, line: "" })) as BotCandidate[]) : null;
    const c = hit ? catalog.find((x) => x.productId === hit.cand.productId && x.detailName === hit.cand.detailName) : null;
    pick(c || picked || recent[0] || null, target.body);
  }, [open, catalog, target?.mid]); // eslint-disable-line react-hooks/exhaustive-deps
  const boxRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (editMid != null && items.some((x) => x.mid === editMid)) { setOpen(true); boxRef.current?.scrollIntoView({ block: "nearest" }); } }, [editMid]); // eslint-disable-line react-hooks/exhaustive-deps

  const results = useMemo(() => {
    const key = normalizeProductSearchText(q);
    if (picked) return [];
    // 검색 안 해도 방송 상품 목록이 바로 보이게 — 방금 접수한 상품이 맨 위, 그다음 방송 상품 전부(품절은 맨 아래)
    if (!key) { const rest = catalog.filter((c) => !recent.includes(c)); return [...recent, ...rest.filter((c) => !c.soldOut), ...rest.filter((c) => c.soldOut)].slice(0, 200); }
    return catalog.filter((c) => c.texts.some((t) => productSearchMatches(t, q) || normalizeProductSearchText(t).includes(key))).slice(0, 40);
  }, [q, picked, catalog, recent]);

  const cols = picked && picked.colors.length ? picked.colors : [""];
  const sizes = picked && picked.sizes.length ? picked.sizes : [""];
  const plain = cols.length === 1 && sizes.length === 1 && !cols[0] && !sizes[0]; // 옵션 없는 상품·직접 적은 상품
  const total = Object.values(cells).reduce((a, b) => a + b, 0);
  const bump = (k: string, d: number) => setCells((prev) => { const n = Math.max(0, Math.min(99, (prev[k] || 0) + d)); const next = { ...prev }; if (n) next[k] = n; else delete next[k]; return next; });

  const saveMid = async (mid: number, next: AcceptLine[]) => { setSaving(true); try { await onSave(mid, next); } finally { setSaving(false); } };
  const add = async () => {
    const name = picked ? picked.name : q.trim();
    if (!name || !total || !target) return;
    const mine = (target.lines || []).slice();
    for (const c of cols) for (const z of sizes) {
      const n = cells[cellKey(c, z)] || 0;
      if (n && mine.length < ACCEPT_LINES_MAX) mine.push({ productId: picked?.productId || "", name, color: c, size: z || (plain ? freeOpt.trim() : ""), qty: n });
    }
    await saveMid(target.mid, mine);
    setCells({}); setFreeOpt(""); // 상품은 그대로 — 같은 상품 다른 옵션을 바로 또 넣을 수 있게
    if (!picked) setQ("");
  };
  const remove = (l: GroupLine) => { const it = items.find((x) => x.mid === l.mid); if (it) void saveMid(l.mid, (it.lines || []).filter((_, k) => k !== l.idx)); };
  const cellBtn = (on: boolean): React.CSSProperties => ({ flex: 1, minWidth: 0, height: 40, borderRadius: 8, border: on ? "1px solid #FFFFFF" : "1px solid #3A3A3A", background: on ? "#FFFFFF" : "transparent", color: on ? "#111111" : "#DDDDDD", fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", padding: "0 4px", whiteSpace: "nowrap" });
  const minusBtn: React.CSSProperties = { width: 24, height: 40, flexShrink: 0, borderRadius: 8, border: "1px solid #3A3A3A", background: "#1F1F1F", color: "#DDD", fontSize: 16, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", padding: 0 };
  const cell = (c: string, z: string, label: string) => {
    const k = cellKey(c, z), n = cells[k] || 0;
    return (
      <div key={k} style={{ display: "flex", gap: 2, minWidth: 0 }}>
        <button type="button" aria-pressed={n > 0} aria-label={`${[c, z].filter(Boolean).join(" ") || "수량"} ${n}개 · 누르면 1개 더`} onClick={() => bump(k, 1)} style={cellBtn(n > 0)}>{label ? `${label}${n ? ` ${n}` : ""}` : n || "+"}</button>
        {n > 0 ? <button type="button" aria-label={`${[c, z].filter(Boolean).join(" ") || "수량"} 1개 빼기`} onClick={() => bump(k, -1)} style={minusBtn}>−</button> : null}
      </div>
    );
  };

  return (
    <div ref={boxRef} style={{ marginTop: 6 }}>
      {!lines.length && !(compare && compare.extra.length) ? <div style={{ fontSize: 14, color: "#8A8A8A" }}>상품 안 적음</div> : null}
      {lines.map((l, i) => {
        const s = compare?.lines[i];
        const badge = !s ? null : s.state === "ok" ? { t: "✓ 맞음", c: "#8BE0A8" } : s.state === "qty" ? { t: `수량 다름 · 주문서 ${s.orderedQty}개`, c: "#FFD66B" } : { t: "주문서에 없음", c: "#FFB4B4" };
        return (
          <div key={`${l.mid}-${l.idx}`} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, fontSize: 16, color: "#FFFFFF" }}>
            <span style={{ minWidth: 0, flex: 1, wordBreak: "break-word" }}><b style={{ color: "#FFF" }}>{l.name}</b>{optText(l) ? ` · ${optText(l)}` : ""} · {l.qty}개</span>
            {badge ? <span style={{ flexShrink: 0, fontSize: 13, fontWeight: 700, color: badge.c }}>{badge.t}</span> : null}
            {open ? <button type="button" disabled={saving} onClick={() => remove(l)} style={{ flexShrink: 0, height: 36, padding: "0 8px", border: "none", background: "transparent", color: "#FFB4B4", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>삭제</button> : null}
          </div>
        );
      })}
      {/* 주문서에만 있는 상품 — 접수 상품에 안 적었을 뿐일 수 있으니 한 번에 넣을 수 있게(손님이 접수 없이 담은 것인지는 채팅 글을 보고 사장님이 판단) */}
      {compare ? compare.extra.map((r, i) => (
        <div key={`x${i}`} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 14 }}>
          <span style={{ minWidth: 0, flex: 1, wordBreak: "break-word", color: "#FFD66B" }}><b>{r.name}</b>{optText(r) ? ` · ${optText(r)}` : ""} · {r.qty}개</span>
          <span style={{ flexShrink: 0, fontSize: 13, fontWeight: 700, color: "#FFD66B" }}>주문서에만 있음</span>
          {target ? <button type="button" disabled={saving} onClick={() => void saveMid(target.mid, [...(target.lines || []), { productId: "", name: r.name, color: r.color, size: r.size, qty: r.qty }])} style={{ ...miniBtn(), height: 32, flexShrink: 0 }}>접수에 넣기</button> : null}
        </div>
      )) : null}
      {below}
      <div style={{ marginTop: 4 }}>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ height: 32, padding: "0 10px", marginLeft: -10, border: "none", background: "transparent", color: "#9CC2FF", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>{open ? "접기" : lines.length ? "고치기" : "+ 상품 적기"}</button>
      </div>
      {open ? (
        <div style={{ marginTop: 4, padding: 10, borderRadius: 8, background: "rgba(0,0,0,0.3)", display: "flex", flexDirection: "column", gap: 8 }}>
          {picked ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {picked.imageUrl ? <img src={picked.imageUrl} alt="" style={{ width: 44, height: 44, objectFit: "cover", flexShrink: 0 }} /> : null}
              <b style={{ flex: 1, minWidth: 0, fontSize: 15, color: "#FFF", wordBreak: "break-word" }}>{picked.name}{picked.soldOut ? " (품절)" : ""}</b>
              <button type="button" onClick={() => pick(null)} style={miniBtn()}>다른 상품</button>
            </div>
          ) : (
            <>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="상품번호·이름으로 찾기 (예: 319)" aria-label="접수 상품 찾기"
                style={{ height: 40, borderRadius: 8, border: "1px solid #3A3A3A", background: "#161616", color: "#FFF", padding: "0 12px", fontSize: 16, fontFamily: "inherit" }} />
              {!q.trim() && results.length ? <div style={{ fontSize: 12, color: "#999" }}>방송 상품 {results.length}개 · 눌러서 고르세요{recent.length ? " (방금 접수한 상품이 맨 위)" : ""}</div> : null}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, maxHeight: 300, overflowY: "auto" }}>
                {results.map((c) => (
                  <button key={`${c.productId}|${c.detailName}`} type="button" onClick={() => pick(c, target?.body || "")}
                    style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 52, padding: "4px 8px", borderRadius: 8, border: "1px solid #333", background: "#1F1F1F", color: "#FFF", fontSize: 13, fontWeight: 600, fontFamily: "inherit", textAlign: "left", cursor: "pointer", minWidth: 0 }}>
                    {c.imageUrl ? <img src={c.imageUrl} alt="" loading="lazy" style={{ width: 44, height: 44, objectFit: "cover", flexShrink: 0 }} /> : null}
                    <span style={{ minWidth: 0, wordBreak: "break-word" }}>{c.name}{c.soldOut ? " (품절)" : ""}</span>
                  </button>
                ))}
              </div>
              {q.trim() && !results.length ? <div style={{ fontSize: 13, color: "#999" }}>방송 상품에서 못 찾았어요. 수량을 누르고 「넣기」를 누르면 적은 글자 그대로 들어가요.</div> : null}
            </>
          )}
          {picked || q.trim() ? (
            <>
              {plain ? (
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input value={freeOpt} onChange={(e) => setFreeOpt(e.target.value)} placeholder="사이즈·색상 (없으면 비워 두세요)" aria-label="사이즈"
                    style={{ flex: 1, minWidth: 0, height: 40, borderRadius: 8, border: "1px solid #3A3A3A", background: "#161616", color: "#FFF", padding: "0 12px", fontSize: 16, fontFamily: "inherit" }} />
                  <div style={{ width: 96, flexShrink: 0 }}>{cell("", "", "수량")}</div>
                </div>
              ) : cols.length === 1 && !cols[0] ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 6 }}>{sizes.map((z) => cell("", z, z))}</div>
              ) : sizes.length === 1 && !sizes[0] ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))", gap: 6 }}>{cols.map((c) => cell(c, "", c))}</div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <div style={{ display: "grid", gridTemplateColumns: `52px repeat(${sizes.length}, minmax(56px, 1fr))`, gap: 4, alignItems: "center", minWidth: 52 + sizes.length * 60 }}>
                    <span />
                    {sizes.map((z) => <span key={z} style={{ textAlign: "center", fontSize: 13, fontWeight: 700, color: "#BBB" }}>{z}</span>)}
                    {cols.map((c) => [<span key={`h-${c}`} style={{ fontSize: 13, fontWeight: 700, color: "#FFF", wordBreak: "break-word" }}>{c}</span>, ...sizes.map((z) => cell(c, z, ""))])}
                  </div>
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 13, color: total ? "#FFF" : "#999" }}>{total ? `고른 것 ${total}개` : "칸을 누르면 1개씩 늘어요"}</span>
                {total ? <button type="button" onClick={() => setCells({})} style={{ height: 36, padding: "0 8px", border: "none", background: "transparent", color: "#999", fontSize: 13, fontFamily: "inherit", cursor: "pointer" }}>지우기</button> : null}
                <button type="button" disabled={saving || !total || lines.length >= ACCEPT_LINES_MAX * items.length} onClick={() => void add()} style={{ ...miniBtn(true), marginLeft: "auto", height: 40, padding: "0 20px", opacity: saving || !total ? 0.5 : 1 }}>{saving ? "저장 중…" : "넣기"}</button>
              </div>
            </>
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

  // [2026-12-17] 같은 손님(닉네임)의 접수 글은 한 칸으로 — 접수 상품을 합쳐서 주문서와 맞춰 본다(글마다 따로 보면 다른 글에서 접수한 상품이 «접수 안 한 상품»으로 잘못 뜸)
  const withStatus = useMemo(() => {
    const map = new Map<string, LiveAcceptItem[]>();
    for (const x of items) { if (!x.nickname && !x.body) continue; const k = x.nickname || `#${x.mid}`; const g = map.get(k); if (g) g.push(x); else map.set(k, [x]); }
    return [...map.values()].map((group) => {
      const first = group[0];
      const st = acceptStatus(first);
      const merged = group.flatMap((g) => g.lines || []);
      const cmp = merged.length && st !== "wait" ? compareAcceptLines(merged, first.match.orders) : null;
      return { group, it: first, st, cmp, diff: hasDiff(cmp) };
    });
  }, [items]);
  const recent = useMemo(() => {
    const out: AcceptCatalogItem[] = [];
    const all = items.slice().sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt))).flatMap((x) => (x.lines || []).slice().reverse());
    for (const l of all) { const c = catalog.find((k) => k.name === l.name && (!l.productId || k.productId === l.productId)); if (c && !out.includes(c)) out.push(c); }
    return out;
  }, [items, catalog]);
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
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        {shown.length === 0 ? (
          <div style={{ padding: "32px 8px", textAlign: "center", color: "#999", fontSize: 14, lineHeight: 1.6 }}>
            {counts.all === 0 ? <>채팅 글에 마우스를 올리고 「접수」를 누르면<br />여기에 모여요.</> : filter === "todo" ? "할 일이 없어요. 접수한 손님 주문서가 다 들어왔어요." : "이 칸에 해당하는 접수가 없어요."}
          </div>
        ) : shown.map(({ group, it, st, cmp }) => {
          const m = it.match;
          const waitMin = minsSince(it.at || it.addedAt, now); // 가장 먼저 접수한 글 기준
          const late = st === "wait" && waitMin >= LATE_MIN && !(m.orders.length && m.orders.every((o) => o.canceled));
          const sizeMiss = st !== "wait" ? group.map((g) => acceptSizeMismatch(g.body, m.orders)).find(Boolean) || null : null;
          const allCanceled = m.orders.length > 0 && m.orders.every((o) => o.canceled);
          const diff = hasDiff(cmp);
          // 한눈에: 왼쪽 색 띠 + 오른쪽 알약 하나 — 회색=기다림 · 빨강=오래 기다림 · 노랑=확인할 것 · 초록=끝
          const tone = st === "check" ? { c: "#FFD66B", label: m.how === "name" ? "받는 분 이름 같음 · 확인" : "비슷한 닉네임 · 확인" }
            : st === "in" && (diff || sizeMiss) ? { c: "#FFD66B", label: "주문서와 다름" }
            : st === "in" ? { c: "#5FD38A", label: cmp ? "✓ 주문서 맞음" : "주문서 들어옴" }
            : allCanceled ? { c: "#8A8A8A", label: "주문서 취소됨" }
            : late ? { c: "#FF7A7A", label: `주문서 아직 ${waitMin}분` }
            : { c: "#8A8A8A", label: `주문서 아직 ${waitMin}분` };
          const live = m.orders.filter((o) => !o.canceled);
          const list = (live.length ? live : m.orders).slice(0, 3);
          const below = (
            <>
              {sizeMiss ? <div style={{ marginTop: 4, fontSize: 13, fontWeight: 700, color: "#FFB4B4" }}>사이즈 다름 · 채팅 {sizeMiss.chat.join(", ")} / 주문서 {sizeMiss.order.join(", ")}</div> : null}
              {list.map((o) => (
                <div key={o.code} style={{ marginTop: 4, fontSize: 13, lineHeight: 1.5, color: "#A8A8A8" }}>
                  주문서 {kstTime(o.createdAt)} · {o.nickname || "-"}{o.name && o.name !== o.nickname ? ` · ${o.name}` : ""}{o.canceled ? " · 취소됨" : ""}{st !== "wait" && m.how === "account" ? " · 같은 카카오 계정" : ""}
                  {cmp ? null : o.items.slice(0, 4).map((line, i) => <div key={i} style={{ color: "#D0D0D0" }}>{line}</div>)}
                  {!cmp && o.items.length > 4 ? <div>외 {o.items.length - 4}개</div> : null}
                </div>
              ))}
              {group.map((g) => (
                <div key={g.mid} style={{ display: "flex", alignItems: "baseline", gap: 6, marginTop: 4, fontSize: 13, color: "#8A8A8A" }}>
                  <span style={{ flexShrink: 0 }}>채팅 {kstTime(g.at)}</span>
                  <span style={{ flex: 1, minWidth: 0, color: "#BDBDBD", wordBreak: "break-word" }}>{g.body}</span>
                  <button type="button" disabled={busyIds.has(g.mid)} onClick={() => onRemove(g.mid)}
                    style={{ flexShrink: 0, height: 28, padding: "0 4px", border: "none", background: "transparent", color: "#8A8A8A", fontSize: 12, fontFamily: "inherit", cursor: "pointer" }}>접수 취소</button>
                </div>
              ))}
            </>
          );
          return (
            <div key={it.mid} style={{ border: "1px solid #303030", borderLeft: `6px solid ${tone.c}`, borderRadius: 10, background: "#1E1E1E", padding: "10px 12px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 17, fontWeight: 800, color: "#FFFFFF", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.nickname}</span>
                {it.fromYoutube ? <svg role="img" aria-label="유튜브 채팅" width="15" height="11" viewBox="0 0 15 11" style={{ flexShrink: 0 }}><rect width="15" height="11" rx="3" fill="#FF0033" /><path d="M6 3.2v4.6L10 5.5z" fill="#FFFFFF" /></svg> : null}
                <span style={{ marginLeft: "auto", flexShrink: 0, height: 26, display: "inline-flex", alignItems: "center", padding: "0 10px", borderRadius: 9999, background: tone.c, color: "#111111", fontSize: 13, fontWeight: 800, whiteSpace: "nowrap" }}>{tone.label}</span>
              </div>
              {onSaveLines ? <AcceptLinesBox items={group} compare={cmp} catalog={catalog} recent={recent} editMid={editMid} onSave={onSaveLines} below={below} /> : below}
            </div>
          );
        })}
      </div>
      <div style={{ padding: "10px 16px 14px", borderTop: "1px solid #2A2A2A", fontSize: 12, color: "#888", lineHeight: 1.5 }}>
        접수 상품은 관리자만 봐요. 손님 화면·재고는 안 바뀌어요.
      </div>
    </div>
  );
}
