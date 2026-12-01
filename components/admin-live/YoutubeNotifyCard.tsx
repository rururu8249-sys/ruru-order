"use client";

// 설정 패널의 "유튜브 라이브 알림" 카드.
//   - 유튜브 연결(봇 계정 OAuth) / 연결 상태 표시
//   - 라이브 URL 저장 (방송마다 한 번 붙여넣기 — 봇 계정이라 자동탐지 불가)
//   - ON/OFF 토글 + 알림 문구({{nickname}} 치환) 저장
//   - 테스트 발송 (ON/OFF 무시하고 1건 보내 동작 확인)
//   모든 비밀값(refresh token)은 서버에서만 다루고, 이 카드는 /api/youtube/admin 만 호출.

import { useEffect, useState } from "react";
import {useSettingsDraft,type SettingsDraftProps} from "./useSettingsDraft";
import { showAdminToast } from "@/lib/adminToast";

export default function YoutubeNotifyCard({onDraftStateChange}:SettingsDraftProps = {}) {
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [liveUrl, setLiveUrl] = useState("");
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [messageTemplate, setMessageTemplate] = useState("🛒 {{nickname}}님 주문 감사합니다! ({{items}} · {{amount}})");
  const [savingSettings, setSavingSettings] = useState(false);
  const [testing, setTesting] = useState(false);
  // [2026-12-02] 토큰이 있어도 만료됐으면 「연결 끊김」(예전엔 토큰만 있으면 「연결됨」이라 끊긴 걸 몰랐음)
  const [hasToken, setHasToken] = useState(false);
  const [connectedAt, setConnectedAt] = useState("");

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/youtube/admin", { cache: "no-store" });
      const json = await res.json();
      if (json?.ok) {
        setConnected(!!json.connected);
        setHasToken(!!json.hasToken);
        setConnectedAt(String(json.connectedAt || ""));
        setLiveUrl(String(json.liveUrl || ""));
        setNotifyEnabled(!!json.notifyEnabled);
        setMessageTemplate(String(json.messageTemplate || "🛒 {{nickname}}님 주문 감사합니다! ({{items}} · {{amount}})"));
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
    // 연결 콜백에서 돌아온 경우 결과 표시
    try {
      const params = new URLSearchParams(window.location.search);
      const yt = params.get("yt");
      const msg = params.get("msg") || "";
      if (yt === "connected") showAdminToast("유튜브 연결 완료", "success");
      else if (yt === "error") showAdminToast("유튜브 연결 실패\n\n" + msg, "error");
      if (yt) {
        params.delete("yt");
        params.delete("msg");
        const q = params.toString();
        window.history.replaceState(null, "", window.location.pathname + (q ? `?${q}` : ""));
      }
    } catch {
      // ignore
    }
  }, []);

  const connect = () => {
    window.location.href = "/api/youtube/oauth-start";
  };

  const saveSettings = async ():Promise<boolean> => {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/youtube/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save-settings", notifyEnabled, messageTemplate }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {showAdminToast("알림 설정을 저장했습니다.", "success");markSaved();return true;}
      showAdminToast("저장 실패\n\n" + (json?.error || ""), "error");
      return false;
    } catch (error) {
      showAdminToast("저장 실패\n\n"+(error instanceof Error ? error.message : String(error)),"error");return false;
    } finally {
      setSavingSettings(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      // 지금 입력칸 문구를 그대로 미리보기로 보냄(저장 안 해도 바뀐 이모지/문구가 바로 보임).
      const preview =
        messageTemplate
          .replace(/\{\{\s*nickname\s*\}\}/g, "테스트")
          .replace(/\{\{\s*items\s*\}\}/g, "샘플상품 외 1건")
          .replace(/\{\{\s*amount\s*\}\}/g, "50,000원")
          .replace(/\(\s*[·\-/]?\s*\)/g, "")
          .replace(/\s{2,}/g, " ")
          .trim() || "🛒 루루동이 알림 테스트입니다";
      const res = await fetch("/api/youtube/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", message: preview }),
      });
      const json = await res.json();
      if (json?.ok) showAdminToast("테스트 메시지를 라이브 채팅에 올렸습니다", "success");
      else showAdminToast("테스트 발송 실패\n\n" + (json?.reason || json?.error || "알 수 없는 오류"), "error");
    } finally {
      setTesting(false);
    }
  };

  const markSaved=useSettingsDraft({value:{notifyEnabled,messageTemplate},loading,saving:savingSettings,save:saveSettings,onDraftStateChange});
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-ink">유튜브 라이브 알림</h2>
          <p className="mt-1 text-xs font-bold text-ink-mute">장바구니 담음·주문 제출 시 라이브 채팅에 알림</p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-black ${connected ? "bg-ok-bg text-ok-tx" : hasToken ? "bg-danger-bg text-danger-tx" : "bg-surface-2 text-ink-soft"}`}>
          {loading ? "확인 중..." : connected ? "● 연결됨" : hasToken ? "● 연결 끊김" : "○ 미연결"}
        </span>
      </div>

      {/* 연결 */}
      <div className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface-2 p-4">
        <div>
          <div className="text-sm font-black text-ink">봇 계정 연결</div>
          <div className="mt-1 text-xs font-bold leading-5 text-ink-mute">
            알림을 올릴 유튜브(봇) 계정으로 로그인합니다. 채팅 기록·주문 감사 글·시청자 수가 이 연결로 움직입니다.
          </div>
          {!loading && hasToken && !connected ? (
            <div className="mt-2 text-xs font-black leading-5 text-danger-tx">구글 허가가 만료됐어요. 「다시 연결」을 눌러 주세요.</div>
          ) : null}
          {connectedAt ? (
            <div className="mt-1 text-xs font-bold text-ink-mute">마지막 연결 {new Date(connectedAt).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={connect}
          className="shrink-0 rounded-full bg-rose-deep px-4 py-2 text-xs font-black text-white transition hover:opacity-90"
        >
          {connected ? "다시 연결" : "유튜브 연결"}
        </button>
      </div>

      {/* 라이브 주소 — 메인 컨트롤타워에서 입력한 주소를 자동 사용 */}
      <div className="mt-3 rounded-2xl border border-line bg-surface-2 p-4">
        <div className="text-sm font-black text-ink">현재 라이브 주소 (자동)</div>
        <div className="mt-1 text-xs font-bold leading-5 text-ink-mute">
          왼쪽 「방송 설정」에 넣은 유튜브 라이브 주소를 그대로 써요.
        </div>
        <div className="mt-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm font-bold text-ink">
          {liveUrl ? liveUrl : "아직 방송 설정에 라이브 주소가 없어요."}
        </div>
      </div>

      {/* ON/OFF + 문구 */}
      <div className="mt-3 rounded-2xl border border-line bg-surface-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-black text-ink">자동 알림</div>
            <div className="mt-1 text-xs font-bold text-ink-mute">장바구니 알림은 방송 채팅 설정의 「장바구니 담음 알림」도 켜져 있어야 해요.</div>
          </div>
          <button
            type="button"
            onClick={() => setNotifyEnabled((v) => !v)}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-black transition ${notifyEnabled ? "bg-rose-deep text-white" : "border border-line bg-surface text-ink-soft"}`}
          >
            {notifyEnabled ? "알림 ON" : "알림 OFF"}
          </button>
        </div>

        <div className="mt-3 text-sm font-black text-ink">주문 알림 문구</div>
        <div className="mt-1 text-xs font-bold leading-5 text-ink-mute">
          넣을 수 있는 자동값: <code>{"{{nickname}}"}</code> 닉네임 · <code>{"{{items}}"}</code> 주문요약(예: “뉴발2000 외 2건”) · <code>{"{{amount}}"}</code> 총 결제금액(택배비 포함). 개인정보 보호를 위해 닉네임만 표시됩니다.
        </div>
        <textarea
          value={messageTemplate}
          onChange={(e) => setMessageTemplate(e.target.value)}
          rows={2}
          className="mt-2 w-full resize-none rounded-2xl border border-line bg-surface p-4 text-sm font-bold leading-relaxed outline-none transition focus:border-rose-deep focus:ring-4 focus:ring-rose-soft"
        />

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={saveSettings}
            disabled={savingSettings}
            className="rounded-2xl bg-rose-deep px-5 py-3 text-sm font-black text-white transition hover:opacity-90 disabled:opacity-50"
          >
            {savingSettings ? "저장중" : "설정 저장"}
          </button>
          <button
            type="button"
            onClick={sendTest}
            disabled={testing}
            className="rounded-2xl border border-line bg-surface px-5 py-3 text-sm font-black text-ink transition hover:border-rose-deep disabled:opacity-50"
          >
            {testing ? "발송중..." : "테스트 발송"}
          </button>
        </div>
        <div className="mt-2 text-[12px] font-bold leading-5 text-ink-mute">테스트는 방송 중에만 보임</div>
      </div>
    </div>
  );
}
