"use client";
// [2026-12-08 사장님 06:43] 방송 접수 목록 — 관리자·보조 방송 화면에서만 켬. 접수·주문 소식 오면 바로, 그 밖엔 30초마다(창 열려 있으면 10초) 다시 읽음.
import { useCallback, useEffect, useRef, useState } from "react";
import { chatIdentityHeaders } from "./useLiveChatPrivate";
import type { AcceptLine, AcceptMatch } from "./liveAccepts";

export type AcceptCatalogItem = { productId: string; detailName: string; name: string; texts: string[]; imageUrl: string; soldOut: boolean; colors: string[]; sizes: string[] };
export type LiveAcceptItem = { mid: number; addedAt: string; lines?: AcceptLine[]; at: string; nickname: string; body: string; fromYoutube: boolean; match: AcceptMatch };

export function useLiveAccepts(broadcastId: string | undefined, enabled: boolean, panelOpen: boolean) {
  const [items, setItems] = useState<LiveAcceptItem[]>([]);
  const [error, setError] = useState("");
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());
  const seq = useRef(0);
  const bc = enabled ? String(broadcastId || "") : "";

  const reload = useCallback(async () => {
    if (!bc) { setItems([]); return; }
    const my = ++seq.current;
    try {
      const r = await fetch(`/api/live-chat/accepts?bc=${encodeURIComponent(bc)}`, { cache: "no-store", headers: { ...chatIdentityHeaders() } });
      const p = await r.json().catch(() => null);
      if (my !== seq.current) return;
      if (!r.ok || !p?.ok) { setError(String(p?.message || "접수 목록을 못 불러왔어요.")); return; }
      setError("");
      setItems(Array.isArray(p.items) ? p.items : []);
    } catch { if (my === seq.current) setError("접수 목록을 못 불러왔어요."); }
  }, [bc]);

  useEffect(() => {
    if (!bc) { setItems([]); return; }
    void reload();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void reload(); }, panelOpen ? 10000 : 30000);
    // [2026-12-09 사장님 00:20 「동쓰가 누르든 내가 누르든 실시간 연동」] 접수·주문 소식이 오면 0.8초 모아 한 번 다시 읽음
    let soon: number | null = null;
    const onPoke = () => {
      if (soon !== null) return;
      soon = window.setTimeout(() => { soon = null; if (document.visibilityState === "visible") void reload(); }, 800);
    };
    window.addEventListener("ruru-live-accepts", onPoke);
    return () => { window.clearInterval(t); window.removeEventListener("ruru-live-accepts", onPoke); if (soon !== null) window.clearTimeout(soon); };
  }, [bc, panelOpen, reload]);

  const toggle = useCallback(async (mid: number, accept: boolean): Promise<{ ok: boolean; message?: string }> => {
    if (!bc) return { ok: false, message: "방송이 없어요." };
    setBusyIds((s) => new Set(s).add(mid));
    // 바로 보이게(실패하면 다시 읽어 되돌림)
    setItems((list) => accept
      ? (list.some((x) => x.mid === mid) ? list : [...list, { mid, addedAt: new Date().toISOString(), at: "", nickname: "", body: "", fromYoutube: false, match: { level: "none", how: "", nickname: "", orders: [] } }])
      : list.filter((x) => x.mid !== mid));
    try {
      const r = await fetch("/api/live-chat/accepts", { method: "POST", headers: { "Content-Type": "application/json", ...chatIdentityHeaders() }, body: JSON.stringify({ bc, messageId: mid, action: accept ? "add" : "remove" }) });
      const p = await r.json().catch(() => null);
      await reload();
      return r.ok && p?.ok ? { ok: true } : { ok: false, message: String(p?.message || "저장하지 못했어요.") };
    } catch {
      await reload();
      return { ok: false, message: "네트워크 오류로 저장하지 못했어요." };
    } finally {
      setBusyIds((s) => { const n = new Set(s); n.delete(mid); return n; });
    }
  }, [bc, reload]);

  // [2026-12-17] 접수 상품 줄 저장(관리자만 보는 기록) · 고르기용 방송 상품은 창이 열릴 때 한 번(2분 지나면 다시)
  const saveLines = useCallback(async (mid: number, lines: AcceptLine[]): Promise<{ ok: boolean; message?: string }> => {
    if (!bc) return { ok: false, message: "방송이 없어요." };
    setItems((list) => list.map((x) => x.mid === mid ? { ...x, lines } : x));
    try {
      const r = await fetch("/api/live-chat/accepts", { method: "POST", headers: { "Content-Type": "application/json", ...chatIdentityHeaders() }, body: JSON.stringify({ bc, messageId: mid, action: "lines", lines }) });
      const p = await r.json().catch(() => null);
      await reload();
      return r.ok && p?.ok ? { ok: true } : { ok: false, message: String(p?.message || "저장하지 못했어요.") };
    } catch {
      await reload();
      return { ok: false, message: "네트워크 오류로 저장하지 못했어요." };
    }
  }, [bc, reload]);

  const [catalog, setCatalog] = useState<AcceptCatalogItem[]>([]);
  const catalogAt = useRef<{ bc: string; at: number }>({ bc: "", at: 0 });
  useEffect(() => {
    if (!bc || !panelOpen) return;
    if (catalogAt.current.bc === bc && Date.now() - catalogAt.current.at < 120000) return;
    catalogAt.current = { bc, at: Date.now() };
    let alive = true;
    void fetch(`/api/live-chat/accepts?bc=${encodeURIComponent(bc)}&catalog=1`, { cache: "no-store", headers: { ...chatIdentityHeaders() } })
      .then((r) => r.json()).then((p) => { if (alive && p?.ok && Array.isArray(p.catalog)) setCatalog(p.catalog); })
      .catch(() => { catalogAt.current = { bc: "", at: 0 }; });
    return () => { alive = false; };
  }, [bc, panelOpen]);

  return { items, error, busyIds, reload, toggle, saveLines, catalog, acceptedIds: new Set(items.map((x) => x.mid)) };
}
