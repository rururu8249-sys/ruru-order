"use client";

// [2026-12-05 사장님 「유튜브 채팅을 사이트 채팅창에 바로」] 설정 › 알림 › 유튜브 알림 탭 — 시험용 유튜브 연결(B 계정) 카드.
//   연결돼 있으면 방송 중 유튜브 채팅이 사이트 채팅에 「@이름」으로 바로 뜬다(밀어주기). 끊으면 멈춘다.
//   비밀값(키·토큰)은 서버만 다루고 이 카드는 /api/youtube/admin 만 부른다. 돈·주문 무관.
import { useEffect, useState } from "react";
import { showAdminToast } from "@/lib/adminToast";
import { showAdminConfirm } from "@/lib/adminConfirm";

type MirrorStatus = {
  keys: boolean; connected: boolean; connectedAt: string; aliveAt: number; unitsToday: number; last: { at?: string; mode?: string; received?: number; inserted?: number } | null;
  scrapeAliveAt?: number; scrapeLast?: { at?: string; ok?: boolean; received?: number; inserted?: number; hidden?: number; lagMs?: number | null; reason?: string } | null;
};

const kst = (v: string | number) => new Date(v).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export default function YoutubeChatMirrorCard() {
  const [st, setSt] = useState<MirrorStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const res = await fetch("/api/youtube/admin?mirror=1", { cache: "no-store" });
      const j = await res.json();
      if (j?.ok) setSt(j as MirrorStatus);
    } catch { /* 다음에 */ }
  };
  useEffect(() => { void load(); const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000); return () => window.clearInterval(t); }, []);
  const disconnect = async () => {
    if (!(await showAdminConfirm("시험용 유튜브 연결을 끊을까요?\n끊으면 유튜브 채팅이 사이트 채팅에 더는 안 떠요. 기존 봇 연결·주문 알림은 그대로예요.", { title: "연결 끊기", confirmText: "끊기", tone: "warning" }))) return;
    setBusy(true);
    try {
      const res = await fetch("/api/youtube/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mirror-disconnect" }) });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j?.ok) { showAdminToast("시험용 연결을 끊었어요.", "success"); await load(); } else showAdminToast("끊지 못했어요. 다시 눌러 주세요.", "error");
    } finally { setBusy(false); }
  };
  const alive = st && st.aliveAt > 0 && Date.now() - st.aliveAt < 120_000;
  const scrapeAlive = Boolean(st?.scrapeAliveAt && Date.now() - (st.scrapeAliveAt || 0) < 120_000);
  const sl = st?.scrapeLast || null;
  const pct = st ? Math.min(100, Math.round((st.unitsToday / 10_000) * 100)) : 0;
  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-black text-ink">유튜브 채팅 → 사이트 채팅</h2>
          <p className="mt-1 text-xs font-bold text-ink-mute">방송 중 유튜브 손님 글을 사이트 채팅에 「@이름 · 유튜브」로 바로 띄움 · 채팅 화면 주소로 1~2초마다 읽기(점수 0), 안 되면 시험용 연결로</p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-black ${alive ? "bg-ok-bg text-ok-tx" : st?.connected ? "bg-surface-2 text-ink-soft" : "bg-surface-2 text-ink-mute"}`}>
          {!st ? "확인 중..." : alive ? "● 받는 중" : st.connected ? "○ 연결됨 · 방송 대기" : "○ 미연결"}
        </span>
      </div>
      <div className="mb-3 rounded-2xl border border-line bg-surface-2 p-4 text-xs font-bold leading-5 text-ink-mute">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-black text-ink">1순위 · 채팅 화면 주소로 읽기</span>
          <span className={scrapeAlive ? "text-ok-tx" : "text-ink-mute"}>{scrapeAlive ? "● 받는 중" : sl && sl.ok === false ? "○ 안 됨 → 예비로" : "○ 방송 대기"}</span>
        </div>
        {sl?.at ? <div>마지막 {kst(sl.at)} · 받은 글 {sl.received ?? 0} · 사이트에 넣은 글 {sl.inserted ?? 0}{sl.lagMs != null ? ` · 평균 ${(sl.lagMs / 1000).toFixed(1)}초 늦게` : ""}{sl.hidden ? ` · 유튜브에서 지운 글 ${sl.hidden}개 숨김` : ""}</div> : <div>방송이 켜지면 1분 안에 시작해요.</div>}
        {sl && sl.ok === false && sl.reason ? <div className="text-warn-tx">이유: {sl.reason}</div> : null}
      </div>
      <div className="mb-2 text-xs font-black text-ink-soft">예비 · 시험용 유튜브 연결(공식 API)</div>
      {st && !st.keys ? (
        <p className="rounded-xl bg-warn-bg px-4 py-3 text-xs font-bold leading-5 text-warn-tx">시험용 키가 아직 없어요. Vercel 환경변수에 YOUTUBE_TEST_CLIENT_ID · YOUTUBE_TEST_CLIENT_SECRET 를 넣고 다시 배포해 주세요.</p>
      ) : (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface-2 p-4">
          <div className="min-w-0 text-xs font-bold leading-5 text-ink-mute">
            <div className="text-sm font-black text-ink">시험용 유튜브 연결</div>
            {st?.connectedAt ? <div>연결 {kst(st.connectedAt)}</div> : <div>채팅을 읽을 다른 구글 계정으로 로그인해요(읽기 권한만).</div>}
            {st ? <div>오늘 사용 {st.unitsToday.toLocaleString("ko-KR")} / 10,000 ({pct}%) · 9,000부터 20초마다로 늦추고 10,000 다 쓰면 그날 멈춤</div> : null}
            {st?.last?.at ? <div>마지막 받기 {kst(st.last.at)} · {st.last.mode === "poll" ? "20초마다" : "밀어주기"} · 받은 글 {st.last.received ?? 0} · 사이트에 넣은 글 {st.last.inserted ?? 0}</div> : null}
          </div>
          <div className="flex shrink-0 flex-col gap-2">
            <button type="button" onClick={() => { window.location.href = "/api/youtube/oauth-start?slot=test"; }} className="rounded-full bg-ink px-4 py-2 text-xs font-black text-white transition hover:opacity-90">{st?.connected ? "다시 연결" : "연결"}</button>
            {st?.connected ? <button type="button" disabled={busy} onClick={() => void disconnect()} className="rounded-full border border-line bg-surface px-4 py-2 text-xs font-black text-ink-soft disabled:opacity-50">끊기</button> : null}
          </div>
        </div>
      )}
    </div>
  );
}
