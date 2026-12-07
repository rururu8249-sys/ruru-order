"use client";
// [2026-12-08 07:26 사장님 「주문서 들어오면 비교하기 쉽게」] 주문서 목록에서 바로 — 방송에서 접수한 채팅 글과 맞는지.
//   그 방송에 접수가 하나라도 있을 때만 보임: 「접수 · 채팅 글」(초록) / 「접수 확인」(노랑, 비슷한 닉네임) / 「접수 없음」(주황).
//   /api/live-chat/accepts 읽기만(30초). 돈·주문 무접촉.
import { useEffect, useMemo, useState } from "react";
import type { LiveOrder } from "./types";

type Hit = { body: string; nickname: string; sure: boolean };
export type AcceptOrderMap = { bcs: Set<string>; byCode: Map<string, Hit[]> };

export function useAcceptMatch(orders: LiveOrder[]): AcceptOrderMap {
  const bcKey = useMemo(() => [...new Set(orders.filter((o) => !o.isTestOrder).map((o) => String(o.broadcastId || "")).filter(Boolean))].sort().join(","), [orders]);
  const [map, setMap] = useState<AcceptOrderMap>({ bcs: new Set(), byCode: new Map() });
  useEffect(() => {
    const bcs = bcKey ? bcKey.split(",").slice(0, 6) : [];
    if (!bcs.length) { setMap({ bcs: new Set(), byCode: new Map() }); return; }
    let alive = true;
    const load = async () => {
      const used = new Set<string>();
      const byCode = new Map<string, Hit[]>();
      await Promise.all(bcs.map(async (bc) => {
        try {
          const r = await fetch(`/api/live-chat/accepts?bc=${encodeURIComponent(bc)}`, { cache: "no-store" });
          const j = await r.json().catch(() => null);
          if (!j?.ok || !Array.isArray(j.items) || !j.items.length) return;
          used.add(bc);
          for (const it of j.items) {
            const m = it?.match;
            if (!m || m.level === "none") continue;
            for (const o of m.orders || []) {
              const code = String(o.code || "");
              if (!code) continue;
              const list = byCode.get(code) || [];
              list.push({ body: String(it.body || ""), nickname: String(it.nickname || ""), sure: m.level === "same" });
              byCode.set(code, list);
            }
          }
        } catch { /* 못 읽으면 배지만 안 보임 */ }
      }));
      if (alive) setMap({ bcs: used, byCode });
    };
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000);
    return () => { alive = false; window.clearInterval(t); };
  }, [bcKey]);
  return map;
}

export function AcceptMatchBadge({ order, map }: { order: LiveOrder; map: AcceptOrderMap }) {
  const bc = String(order.broadcastId || "");
  if (!bc || order.isTestOrder || !map.bcs.has(bc)) return null;
  const hits = map.byCode.get(String(order.orderNo || "")) || [];
  const sure = hits.filter((h) => h.sure);
  const list = sure.length ? sure : hits;
  if (!list.length) {
    return <span title="이 손님은 방송에서 접수한 채팅이 없어요" className="inline-flex shrink-0 items-center rounded-full border border-warn-tx bg-warn-bg px-2 py-0.5 text-[11px] font-bold text-warn-tx">접수 없음</span>;
  }
  const text = list.map((h) => h.body).join(" / ");
  const title = list.map((h) => `${h.nickname}: ${h.body}`).join("\n") + (sure.length ? "" : "\n(비슷한 닉네임 — 같은 사람인지 확인)");
  return (
    <span title={title} className={`inline-flex min-w-0 max-w-[260px] shrink items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${sure.length ? "border-ok-tx bg-ok-bg text-ok-tx" : "border-warn-tx bg-warn-bg text-warn-tx"}`}>
      <span className="shrink-0">{sure.length ? "접수" : "접수 확인"}</span>
      <span className="truncate font-semibold">{text}</span>
    </span>
  );
}
