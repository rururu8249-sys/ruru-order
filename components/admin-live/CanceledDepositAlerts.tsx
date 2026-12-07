"use client";
// [2026-12-08 사장님 요청] 주문서를 취소한 뒤 들어온 입금 알림 — 오른쪽 아래 카드.
//   읽기 전용: /api/admin-live/canceled-deposit-alerts 결과만 보여 줌. 「확인했어요」는 이 브라우저 화면 숨김(편의값).
import { useCallback, useEffect, useState } from "react";
import type { CanceledDepositAlert } from "@/lib/canceledDepositAlert";

const SEEN_KEY = "ruru_canceled_deposit_seen_v1";
const won = (n: number) => `${Math.round(n || 0).toLocaleString()}원`;
const when = (iso: string) => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return `${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
function readSeen(): Set<number> {
  try { return new Set((JSON.parse(localStorage.getItem(SEEN_KEY) || "[]") as number[]).slice(-300)); } catch { return new Set(); }
}
function writeSeen(s: Set<number>) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-300))); } catch { /* 무시 */ }
}

export default function CanceledDepositAlerts({ refreshKey, onOpen }: { refreshKey: number; onOpen: (depositId: number, depositorName: string) => void }) {
  const [alerts, setAlerts] = useState<CanceledDepositAlert[]>([]);
  const [seen, setSeen] = useState<Set<number>>(() => new Set());
  useEffect(() => { setSeen(readSeen()); }, []);

  const load = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    try {
      const res = await fetch("/api/admin-live/canceled-deposit-alerts", { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (res.ok && j?.ok && Array.isArray(j.alerts)) setAlerts(j.alerts as CanceledDepositAlert[]);
    } catch { /* 알림은 실패해도 조용히 */ }
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => {
    const t = window.setInterval(() => void load(), 90_000);
    const onVis = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  const visible = alerts.filter((a) => !seen.has(a.deposit.id));
  if (visible.length === 0) return null;
  const dismiss = (id: number) => { const n = new Set(seen); n.add(id); setSeen(n); writeSeen(n); };

  return (
    <div role="alert" className="fixed bottom-20 right-4 z-[60] w-[min(360px,calc(100vw-32px))] space-y-2 md:bottom-4">
      {visible.slice(0, 3).map((a) => (
        <div key={a.deposit.id} className="rounded-xl border border-line border-l-4 border-l-[var(--color-danger-tx)] bg-surface p-3 shadow-lg">
          <div className="text-[13px] font-bold text-[var(--color-danger-tx)]">취소한 주문서 뒤에 입금이 들어왔어요</div>
          <div className="mt-1 text-[16px] font-bold text-ink">{a.deposit.name || "이름 없음"} · {won(a.deposit.amount)}</div>
          <div className="text-[12px] text-ink-mute">{when(a.deposit.at)} 입금 · 주문 연결 안 됨</div>
          <div className="mt-2 space-y-1">
            {a.candidates.map((c) => (
              <div key={c.groupId} className="rounded-lg bg-surface-2 px-2 py-1.5 text-[13px] text-ink">
                <span className="font-bold">{c.nickname || c.name || "손님"}</span>
                {c.name && c.name !== c.nickname ? <span className="text-ink-mute"> ({c.name})</span> : null}
                <span className="text-ink-mute"> · {won(c.amount)} · {when(c.createdAt)} 주문 · 취소됨</span>
                <span className="ml-1 rounded-full border border-line px-1.5 text-[12px] text-ink-soft">{c.why} 같음</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => dismiss(a.deposit.id)} className="h-9 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink-soft hover:bg-surface-2">확인했어요</button>
            <button type="button" onClick={() => { dismiss(a.deposit.id); onOpen(a.deposit.id, a.deposit.name); }} className="h-9 rounded-lg bg-ink px-3 text-[13px] font-bold text-white">입금매칭에서 보기</button>
          </div>
        </div>
      ))}
      {visible.length > 3 ? <div className="text-right text-[12px] text-ink-mute">외 {visible.length - 3}건</div> : null}
    </div>
  );
}
