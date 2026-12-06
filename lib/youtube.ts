// lib/youtube.ts
// 유튜브 라이브 채팅 자동 알림 (서버 전용).
//   - refresh token: youtube_integration 테이블(서버 전용, RLS로 anon 차단)에 저장/조회.
//   - 비밀 아닌 설정(라이브 URL, 캐시된 liveChatId, ON/OFF, 문구): settings 테이블(youtube_* 키).
//   - 흐름: refresh token → access token 발급 → 라이브 URL에서 videoId → activeLiveChatId 조회(캐시)
//           → liveChatMessages.insert 로 채팅 글 작성.
//   - 절대 throw로 호출측(주문 제출 등)을 막지 않는다. 실패 시 {ok:false} 반환.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const YOUTUBE_OAUTH_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
export const YOUTUBE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

const SETTING_LIVE_CHAT_ID = "youtube_live_chat_id";
const SETTING_LIVE_VIDEO_ID = "youtube_live_video_id";
export const SETTING_NOTIFY_ENABLED = "youtube_notify_enabled";
export const SETTING_MESSAGE_TEMPLATE = "youtube_message_template";

// 기본 문구. {{nickname}} 닉네임 / {{items}} 주문요약(예: "뉴발2000 외 2건") / {{amount}} 총 결제금액(택배비 포함)
export const DEFAULT_MESSAGE_TEMPLATE = "🛒 {{nickname}}님 주문 감사합니다! ({{items}} · {{amount}})";

export function getYoutubeClientId(): string {
  return String(process.env.YOUTUBE_CLIENT_ID || "").trim();
}
export function getYoutubeClientSecret(): string {
  return String(process.env.YOUTUBE_CLIENT_SECRET || "").trim();
}

export function getServiceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service role 환경변수가 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// ---- [2026-12-07 사장님 「쿼터도 실시간으로」] 원래 계정 A 공식 API 호출을 부르면서 센다(youtube_api_usage "a:" 줄, 유튜브 하루=태평양 자정) ----
//   이 파일은 다른 lib 를 import 하지 않는 규칙이라(직접 실행하는 시험이 있음) 셈 코드를 여기 따로 둠 — 다른 파일은 lib/youtubeQuota 의 같은 함수.
//   lib/youtubeQuotaCore ytMethodOf 와 같은 규칙(test-youtube-quota 가 둘이 같은지 확인). 셈 실패는 무시.
export function ytMethodOfLocal(url: string, httpMethod = "GET"): string {
  let path = "";
  try { path = new URL(url).pathname; } catch { path = String(url || ""); }
  const m = path.replace(/^.*\/youtube\/v3\//, "");
  const post = String(httpMethod || "GET").toUpperCase() === "POST";
  if (m.startsWith("liveChat/messages/stream")) return "liveChatMessages.streamList";
  if (m.startsWith("liveChat/messages")) return post ? "liveChatMessages.insert" : "liveChatMessages.list";
  if (m.startsWith("liveBroadcasts")) return post ? "liveBroadcasts.update" : "liveBroadcasts.list";
  if (m.startsWith("videos")) return post ? "videos.update" : "videos.list";
  if (m.startsWith("channels")) return "channels.list";
  if (m.startsWith("search")) return "search.list";
  return (m.split(/[/?]/)[0] || "other") + (post ? ".write" : ".list");
}
async function ytApiFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = ytMethodOfLocal(url, init?.method || "GET");
  try { return await fetch(url, init); } finally {
    try {
      const sb = getServiceClient();
      const day = new Date(Date.now() - 8 * 3600_000).toISOString().slice(0, 10);
      const key = "a:" + method;
      const { data } = await sb.from("youtube_api_usage").select("id,calls").eq("day", day).eq("method", key).limit(1).maybeSingle();
      const row = data as { id?: number; calls?: number } | null;
      if (row && row.id != null) await sb.from("youtube_api_usage").update({ calls: Number(row.calls || 0) + 1 }).eq("id", row.id);
      else await sb.from("youtube_api_usage").insert({ day, method: key, calls: 1 });
    } catch { /* 셈 실패 무시 */ }
  }
}

// ---- 설정(settings) 읽기/쓰기 (서비스롤) ----
export async function readSetting(sb: SupabaseClient, key: string): Promise<string> {
  const { data } = await sb.from("settings").select("value").eq("key", key).limit(1).maybeSingle();
  return data ? String((data as any).value ?? "").trim() : "";
}
export async function writeSetting(sb: SupabaseClient, key: string, value: string): Promise<void> {
  const { data: existing } = await sb.from("settings").select("key").eq("key", key).limit(1);
  if (Array.isArray(existing) && existing.length > 0) {
    await sb.from("settings").update({ value }).eq("key", key);
  } else {
    await sb.from("settings").insert({ key, value });
  }
}

// ---- refresh token (서버 전용 테이블) ----
export async function saveRefreshToken(refreshToken: string): Promise<void> {
  const sb = getServiceClient();
  // 다시 연결하면 「끊김」 띠를 바로 내림(새 토큰 저장 직후)
  try { await writeSetting(sb, SETTING_AUTH_STATE, JSON.stringify({ ok: true, err: "", at: new Date().toISOString() })); } catch { /* 무시 */ }
  const { data: existing } = await sb.from("youtube_integration").select("id").eq("id", 1).limit(1);
  if (Array.isArray(existing) && existing.length > 0) {
    await sb.from("youtube_integration").update({ refresh_token: refreshToken, updated_at: new Date().toISOString() }).eq("id", 1);
  } else {
    await sb.from("youtube_integration").insert({ id: 1, refresh_token: refreshToken });
  }
}
export async function readRefreshToken(sb: SupabaseClient): Promise<string> {
  const { data } = await sb.from("youtube_integration").select("refresh_token").eq("id", 1).limit(1).maybeSingle();
  return data ? String((data as any).refresh_token ?? "").trim() : "";
}

// 메인 컨트롤타워에서 저장한 "현재 방송(status=ON)"의 유튜브 라이브 URL을 그대로 사용한다.
// (설정에서 또 입력할 필요 없음 — 한 곳에서만 관리)
export async function readActiveBroadcastLiveUrl(sb: SupabaseClient): Promise<string> {
  const { data } = await sb
    .from("broadcasts")
    .select("youtube_live_url")
    .eq("status", "ON")
    .neq("is_deleted", true)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? String((data as any).youtube_live_url ?? "").trim() : "";
}

// [2026-12-02 사장님 「연결 안 끊기게 제대로」] 12/1 방송 중 refresh token 만료(Token has been expired or revoked)로
//   채팅 기록·주문 감사 글·시청자 수가 조용히 멈췄는데 설정은 「● 연결됨」(토큰이 «있기만» 하면 연결로 봄)이었다.
//   → 연결 = 실제로 access token 발급이 되는지. 실패/회복은 settings 에 상태로 남겨 관리자 화면 빨간 띠로 알린다.
export const SETTING_AUTH_STATE = "youtube_auth_state";
export type YoutubeAuthState = { ok: boolean; err: string; at: string };
export function parseYoutubeAuthState(raw: string): YoutubeAuthState | null {
  try {
    const j = JSON.parse(raw || "null");
    if (!j || typeof j.ok !== "boolean") return null;
    return { ok: j.ok, err: String(j.err || "").slice(0, 300), at: String(j.at || "") };
  } catch {
    return null;
  }
}
/** 토큰 성공/실패 기록 — 상태가 바뀔 때만 저장. 절대 throw 안 함(호출측 보호). */
export async function markYoutubeAuth(sb: SupabaseClient, ok: boolean, err = ""): Promise<void> {
  try {
    const prev = parseYoutubeAuthState(await readSetting(sb, SETTING_AUTH_STATE));
    if (prev && prev.ok === ok && (ok || prev.err === err)) return;
    if (!prev && ok) return; // 처음부터 정상이면 쓸 필요 없음
    await writeSetting(sb, SETTING_AUTH_STATE, JSON.stringify({ ok, err: String(err || "").slice(0, 300), at: new Date().toISOString() }));
  } catch {
    /* 기록 실패는 무시 */
  }
}
async function readTokenUpdatedAt(sb: SupabaseClient): Promise<string> {
  try {
    const { data } = await sb.from("youtube_integration").select("updated_at").eq("id", 1).limit(1).maybeSingle();
    return data ? String((data as any).updated_at ?? "") : "";
  } catch {
    return "";
  }
}

export async function getConnectionStatus(): Promise<{ connected: boolean; hasToken: boolean; tokenError: string; connectedAt: string; liveUrl: string; notifyEnabled: boolean; messageTemplate: string }> {
  try {
    const sb = getServiceClient();
    const [token, liveUrl, notify, template, connectedAt] = await Promise.all([
      readRefreshToken(sb),
      readActiveBroadcastLiveUrl(sb),
      readSetting(sb, SETTING_NOTIFY_ENABLED),
      readSetting(sb, SETTING_MESSAGE_TEMPLATE),
      readTokenUpdatedAt(sb),
    ]);
    let tokenOk = false;
    let tokenError = "";
    if (token) {
      try {
        await getAccessToken(token);
        tokenOk = true;
        await markYoutubeAuth(sb, true);
      } catch (e) {
        tokenError = e instanceof Error ? e.message : String(e);
        await markYoutubeAuth(sb, false, tokenError);
      }
    }
    return {
      connected: tokenOk,
      hasToken: !!token,
      tokenError,
      connectedAt,
      liveUrl,
      notifyEnabled: notify === "true",
      messageTemplate: template || DEFAULT_MESSAGE_TEMPLATE,
    };
  } catch {
    return { connected: false, hasToken: false, tokenError: "", connectedAt: "", liveUrl: "", notifyEnabled: false, messageTemplate: DEFAULT_MESSAGE_TEMPLATE };
  }
}

// 진단: 지금 봇 토큰이 "어느 채널"로 연결됐는지 + 소유자 활성방송 chatId가 잡히는지 확인.
//   - 404 원인(비소유자 채널 연결 vs chatId 문제) 가르기 용도. 결과는 테스트 응답에 _dbg로 실림.
export async function getYoutubeDiag(): Promise<Record<string, unknown>> {
  try {
    const sb = getServiceClient();
    const refreshToken = await readRefreshToken(sb);
    if (!refreshToken) return { connected: false };
    const accessToken = await getAccessToken(refreshToken);
    let channel: Record<string, unknown> = {};
    try {
      const r = await ytApiFetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const j: any = await r.json().catch(() => ({}));
      channel = {
        count: Array.isArray(j?.items) ? j.items.length : 0,
        id: j?.items?.[0]?.id || "",
        title: j?.items?.[0]?.snippet?.title || "",
        err: j?.error?.message || null,
      };
    } catch (e) {
      channel = { ex: e instanceof Error ? e.message : String(e) };
    }
    const liveUrl = await readActiveBroadcastLiveUrl(sb);
    const videoId = extractVideoId(liveUrl);
    // 소유자 경로(liveBroadcasts.list?id=) chatId
    let idChatId = "(없음)";
    // 비소유자 경로(videos.list activeLiveChatId) chatId — 봇 계정이 쓰는 값
    let videosChatId = "(없음)";
    try {
      if (videoId) {
        const r = await ytApiFetch(
          `https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet&id=${encodeURIComponent(videoId)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        const j: any = await r.json().catch(() => ({}));
        const c = String(j?.items?.[0]?.snippet?.liveChatId || "");
        idChatId = c ? c.slice(0, 14) + "…" : `(없음·items=${Array.isArray(j?.items) ? j.items.length : 0}${j?.error?.message ? "·" + j.error.message : ""})`;

        const r2 = await ytApiFetch(
          `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        const j2: any = await r2.json().catch(() => ({}));
        const c2 = String(j2?.items?.[0]?.liveStreamingDetails?.activeLiveChatId || "");
        videosChatId = c2 ? c2.slice(0, 14) + "…" : `(없음·items=${Array.isArray(j2?.items) ? j2.items.length : 0}${j2?.error?.message ? "·" + j2.error.message : ""})`;
      }
    } catch {
      /* 무시 */
    }
    return { connected: true, channel, videoId, idChatId, videosChatId };
  } catch (e) {
    return { err: e instanceof Error ? e.message : String(e) };
  }
}

export async function saveNotifySettings(opts: { notifyEnabled?: boolean; messageTemplate?: string }): Promise<void> {
  const sb = getServiceClient();
  if (typeof opts.notifyEnabled === "boolean") await writeSetting(sb, SETTING_NOTIFY_ENABLED, opts.notifyEnabled ? "true" : "false");
  if (typeof opts.messageTemplate === "string") await writeSetting(sb, SETTING_MESSAGE_TEMPLATE, opts.messageTemplate);
}

// ---- access token 발급 ----
export async function getAccessToken(refreshToken: string): Promise<string> {
  const body = new URLSearchParams({
    client_id: getYoutubeClientId(),
    client_secret: getYoutubeClientSecret(),
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    throw new Error("access token 발급 실패: " + (json.error_description || json.error || res.status));
  }
  return String(json.access_token);
}

// ---- 코드 → 토큰 교환 (OAuth 콜백에서 사용) ----
export async function exchangeCodeForRefreshToken(code: string, redirectUri: string): Promise<string> {
  const body = new URLSearchParams({
    code,
    client_id: getYoutubeClientId(),
    client_secret: getYoutubeClientSecret(),
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.refresh_token) {
    throw new Error("토큰 교환 실패(refresh token 없음): " + (json.error_description || json.error || res.status));
  }
  return String(json.refresh_token);
}

// ---- 라이브 URL에서 videoId 추출 ----
export function extractVideoId(input: string): string {
  const s = String(input || "").trim();
  if (!s) return "";
  // 이미 11자 id면 그대로
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    const v = u.searchParams.get("v");
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    // youtu.be/ID, /live/ID, /shorts/ID, /embed/ID
    const m = u.pathname.match(/\/(?:live|shorts|embed)\/([a-zA-Z0-9_-]{11})/) || u.pathname.match(/^\/([a-zA-Z0-9_-]{11})$/);
    if (m) return m[1];
  } catch {
    // not a URL
  }
  const m2 = s.match(/([a-zA-Z0-9_-]{11})/);
  return m2 ? m2[1] : "";
}

// ---- 활성 라이브 채팅 ID 조회 ----
export async function resolveLiveChatId(sb: SupabaseClient, accessToken: string): Promise<string> {
  // 현재 방송(메인 컨트롤타워)의 라이브 URL → videoId
  const liveUrl = await readActiveBroadcastLiveUrl(sb);
  const videoId = extractVideoId(liveUrl);

  // 1순위: videos.list activeLiveChatId — 지금 그 라이브의 "실제 현재 채팅"(소유자/비소유자 공통, 가장 신뢰).
  //   (실측 확인: 이 값이 진짜 살아있는 chatId. liveBroadcasts active는 엉뚱한 방송을 잡을 수 있어 후순위.)
  if (videoId) {
    try {
      const res = await ytApiFetch(
        `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const json: any = await res.json().catch(() => ({}));
      const chatId = String(json?.items?.[0]?.liveStreamingDetails?.activeLiveChatId || "").trim();
      if (chatId) return chatId;
    } catch {
      /* 폴백 진행 */
    }
  }

  // 2순위: 소유자 + 그 영상(id) 직접 조회
  if (videoId) {
    try {
      const r = await ytApiFetch(
        `https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet&id=${encodeURIComponent(videoId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const j: any = await r.json().catch(() => ({}));
      const c = String(j?.items?.[0]?.snippet?.liveChatId || "").trim();
      if (c) return c;
    } catch {
      /* 폴백 진행 */
    }
  }

  // 3순위: 소유자 활성 방송(첫 번째)
  try {
    const ownRes = await ytApiFetch(
      "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=1",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const ownJson: any = await ownRes.json().catch(() => ({}));
    const ownChat = String(ownJson?.items?.[0]?.snippet?.liveChatId || "").trim();
    if (ownChat) return ownChat;
  } catch {
    /* 무시 */
  }

  return "";
}

// [2026-11-06] 하루 한도 아끼기 — 같은 방송(영상)이면 찾아 둔 채팅방 번호를 다시 쓴다(글 하나에 1씩 아낌).
//   방송 URL 이 바뀌거나 저장값이 비면 새로 찾는다. 글 올리기 실패 시엔 위에서 저장값을 비우고 다시 찾는다.
async function cachedLiveChatId(sb: SupabaseClient, accessToken: string): Promise<string> {
  try {
    const videoId = extractVideoId(await readActiveBroadcastLiveUrl(sb));
    if (videoId) {
      const [cachedVideo, cachedChat] = await Promise.all([readSetting(sb, SETTING_LIVE_VIDEO_ID), readSetting(sb, SETTING_LIVE_CHAT_ID)]);
      if (cachedVideo === videoId && cachedChat) return cachedChat;
    }
    const chatId = await resolveLiveChatId(sb, accessToken);
    if (chatId && videoId) {
      await writeSetting(sb, SETTING_LIVE_VIDEO_ID, videoId);
      await writeSetting(sb, SETTING_LIVE_CHAT_ID, chatId);
    }
    return chatId;
  } catch {
    return resolveLiveChatId(sb, accessToken);
  }
}

export type PostResult = { ok: boolean; skipped?: boolean; reason?: string };

// ---- 채팅 글 1건 작성 (핵심) ----
// forceEvenIfDisabled: 테스트 발송은 ON/OFF 무시하고 보냄.
// ---- 라이브 통계: 동시 시청자 수 + 좋아요 수 (공개 데이터) ----
//   현재 방송(컨트롤타워 ON)의 영상 id를 서버에서 풀고, videos.list로 concurrentViewers/likeCount 조회.
//   봇 토큰(refresh) 재사용. 읽기 전용, 돈/주문 로직 무관.
export async function fetchYoutubeLiveStats(): Promise<{ concurrentViewers: number | null; likeCount: number | null; live: boolean }> {
  const empty = { concurrentViewers: null as number | null, likeCount: null as number | null, live: false };
  try {
    const sb = getServiceClient();
    const refreshToken = await readRefreshToken(sb);
    if (!refreshToken) return empty;
    const videoId = extractVideoId(await readActiveBroadcastLiveUrl(sb));
    if (!videoId) return empty;
    const accessToken = await getAccessToken(refreshToken);
    const res = await ytApiFetch(
      `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails,statistics&id=${encodeURIComponent(videoId)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const json: any = await res.json().catch(() => ({}));
    const item = json?.items?.[0];
    const lsd = item?.liveStreamingDetails || {};
    const stats = item?.statistics || {};
    const cv = lsd.concurrentViewers != null && Number.isFinite(Number(lsd.concurrentViewers)) ? Number(lsd.concurrentViewers) : null;
    const lc = stats.likeCount != null && Number.isFinite(Number(stats.likeCount)) ? Number(stats.likeCount) : null;
    return { concurrentViewers: cv, likeCount: lc, live: !!lsd.activeLiveChatId || cv != null };
  } catch {
    return empty;
  }
}

export async function postLiveChatMessage(messageText: string, opts?: { forceEvenIfDisabled?: boolean; liveChatId?: string; noFallback?: boolean }): Promise<PostResult> {
  try {
    const text = String(messageText || "").trim().slice(0, 200);
    if (!text) return { ok: false, reason: "빈 메시지" };

    const sb = getServiceClient();

    if (!opts?.forceEvenIfDisabled) {
      const enabled = (await readSetting(sb, SETTING_NOTIFY_ENABLED)) === "true";
      if (!enabled) return { ok: false, skipped: true, reason: "알림 OFF" };
    }

    const refreshToken = await readRefreshToken(sb);
    if (!refreshToken) return { ok: false, skipped: true, reason: "유튜브 미연결" };

    const accessToken = await getAccessToken(refreshToken);
    // [2026-08-14] 호출측이 chatId를 이미 알고 있으면 그대로 쓴다(채팅봇 테스트 URL 모드).
    //   없을 때만 기존 3순위 해석 — 기존 알림 동작 무변경.
    let liveChatId = String(opts?.liveChatId || "").trim() || (await cachedLiveChatId(sb, accessToken));
    if (!liveChatId) return { ok: false, skipped: true, reason: "활성 라이브 채팅을 찾지 못함(라이브 URL 확인)" };

    const postOnce = async (chatId: string) => {
      return ytApiFetch("https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          snippet: {
            liveChatId: chatId,
            type: "textMessageEvent",
            textMessageDetails: { messageText: text },
          },
        }),
      });
    };

    const readErr = async (r: Response) => {
      const raw = await r.text().catch(() => "");
      let j: any = {};
      try { j = JSON.parse(raw); } catch { /* non-json */ }
      const hdr: Record<string, string> = {};
      r.headers.forEach((v, k) => { hdr[k] = v; });
      return {
        status: r.status,
        statusText: r.statusText,
        reason: String(j?.error?.errors?.[0]?.reason || j?.error?.status || ""),
        message: String(j?.error?.message || ""),
        raw,
        hdr,
      };
    };

    let res = await postOnce(liveChatId);
    if (!res.ok) {
      const e1 = await readErr(res);
      console.error("[youtube] insert#1 fail", { status: e1.status, statusText: e1.statusText, reason: e1.reason, message: e1.message, chatId: liveChatId, raw: e1.raw.slice(0, 300), wwwAuth: e1.hdr["www-authenticate"] });
      // [2026-11-06] 두 번째 채널 글은 실패해도 메인 채팅방으로 다시 찾지 않는다(엉뚱한 채팅방에 올라가는 것 방지).
      if (opts?.noFallback) {
        return { ok: false, reason: `발송실패 status=${e1.status} ${e1.reason || e1.message || e1.statusText}`.trim() };
      }
      if (e1.reason.includes("liveChatNotFound") || e1.reason.includes("liveChatEnded") || e1.status === 404 || e1.status === 403) {
        // 캐시된 chatId가 만료(이전 방송)일 수 있음 → 캐시 비우고 1회 재조회 후 재시도
        await writeSetting(sb, SETTING_LIVE_CHAT_ID, "");
        liveChatId = await cachedLiveChatId(sb, accessToken);
        if (!liveChatId) return { ok: false, reason: "활성 라이브 채팅 없음(재조회 실패)" };
        res = await postOnce(liveChatId);
        if (!res.ok) {
          const e2 = await readErr(res);
          console.error("[youtube] insert#2 fail", { status: e2.status, statusText: e2.statusText, reason: e2.reason, message: e2.message, chatId: liveChatId, raw: e2.raw.slice(0, 300), wwwAuth: e2.hdr["www-authenticate"] });
          const detail = e2.reason || e2.message || e2.statusText || (e2.raw ? e2.raw.slice(0, 100) : "(빈 응답)");
          return { ok: false, reason: `발송실패 status=${e2.status}${e2.statusText ? "/" + e2.statusText : ""} chat=${liveChatId.length > 0 ? "O" : "X"} ${detail}` };
        }
      } else {
        const detail = e1.message || e1.reason || e1.statusText || (e1.raw ? e1.raw.slice(0, 100) : "(빈 응답)");
        return { ok: false, reason: `발송실패 status=${e1.status}${e1.statusText ? "/" + e1.statusText : ""} ${detail}` };
      }
    }
    // [2026-08-14] 봇 자기 채널 ID 저장 — 채팅 주문 파서가 "봇이 쓴 글"을
    //   작성자 기준으로 걸러내는 데 쓴다(이모지 차단보다 확실). 실패해도 발송 결과엔 영향 없음.
    try {
      const okJson: any = await res.json().catch(() => null);
      const myChannel = String(okJson?.snippet?.authorChannelId || okJson?.authorDetails?.channelId || "").trim();
      if (myChannel) await writeSetting(sb, "chat_order_bot_channel_id", myChannel);
    } catch { /* 무시 */ }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, reason: String(e?.message || e) };
  }
}

// ───────── [2026-11-06 사장님 「두 채널 다 채팅 주문글 안내」] 두 번째 채널(동시 방송) ─────────
//   방송 관리에 «두 번째 채널 라이브 URL» 을 넣으면 주문 알림 채팅만 그 채널에도 올린다.
//   관리자 화면의 영상·채팅·시청자 수·채팅 주문 읽기는 메인 URL 그대로(화면 두 개 안 생김).
//   저장 = settings 한 칸(JSON). 지금 켜진 방송 id 와 같을 때만 씀 → 방송이 바뀌면 저절로 안 씀.
export const SETTING_SECOND_LIVE = "youtube_second_live_v1";
export type SecondLive = { broadcastId: string; url: string; videoId: string; chatId: string };

export function parseSecondLive(raw: unknown): SecondLive | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object") return null;
    const broadcastId = String(v.broadcastId ?? "").trim();
    const url = String(v.url ?? "").trim();
    const videoId = extractVideoId(String(v.videoId ?? "")) || extractVideoId(url);
    if (!broadcastId || !videoId) return null;
    return { broadcastId, url, videoId, chatId: String(v.chatId ?? "").trim() };
  } catch {
    return null;
  }
}

export async function readActiveBroadcastId(sb: SupabaseClient): Promise<string> {
  const { data } = await sb
    .from("broadcasts")
    .select("id")
    .eq("status", "ON")
    .neq("is_deleted", true)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? String((data as { id?: unknown }).id ?? "").trim() : "";
}

/** 그 영상의 «지금 채팅방» 번호만(소유자 방송 찾기 같은 다른 길은 안 씀 — 메인 채팅방 잡는 것 방지). 1 사용. */
export async function resolveVideoLiveChatId(accessToken: string, videoId: string): Promise<string> {
  if (!videoId) return "";
  try {
    const res = await ytApiFetch(
      `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const json = (await res.json().catch(() => ({}))) as { items?: { liveStreamingDetails?: { activeLiveChatId?: string } }[] };
    return String(json?.items?.[0]?.liveStreamingDetails?.activeLiveChatId || "").trim();
  } catch {
    return "";
  }
}

/** 지금 방송의 두 번째 채널 설정(없거나 다른 방송 것이면 null) */
export async function readSecondLive(sb: SupabaseClient): Promise<SecondLive | null> {
  const cfg = parseSecondLive(await readSetting(sb, SETTING_SECOND_LIVE));
  if (!cfg) return null;
  const active = await readActiveBroadcastId(sb);
  return active && active === cfg.broadcastId ? cfg : null;
}

/** 두 번째 채널 채팅에 글 한 줄. 설정 없으면 skipped. 실패해도 throw 안 함. */
export async function postSecondLiveChat(messageText: string): Promise<PostResult> {
  try {
    const sb = getServiceClient();
    const cfg = await readSecondLive(sb);
    if (!cfg) return { ok: false, skipped: true, reason: "두 번째 채널 없음" };
    const mainVideo = extractVideoId(await readActiveBroadcastLiveUrl(sb));
    if (mainVideo && mainVideo === cfg.videoId) return { ok: false, skipped: true, reason: "메인과 같은 영상" };
    let chatId = cfg.chatId;
    if (!chatId) {
      const refreshToken = await readRefreshToken(sb);
      if (!refreshToken) return { ok: false, skipped: true, reason: "유튜브 미연결" };
      chatId = await resolveVideoLiveChatId(await getAccessToken(refreshToken), cfg.videoId);
      if (!chatId) return { ok: false, skipped: true, reason: "두 번째 채널 채팅방 못 찾음" };
      await writeSetting(sb, SETTING_SECOND_LIVE, JSON.stringify({ ...cfg, chatId }));
    }
    const result = await postLiveChatMessage(messageText, { liveChatId: chatId, noFallback: true });
    // 채팅방이 끝났거나 바뀌었으면 번호를 비워 다음 글 때 한 번만 다시 찾는다
    if (!result.ok && !result.skipped) await writeSetting(sb, SETTING_SECOND_LIVE, JSON.stringify({ ...cfg, chatId: "" }));
    return result;
  } catch (e) {
    return { ok: false, reason: String((e as Error)?.message || e) };
  }
}

/** 주문 알림 — 메인 채팅 + (있으면) 두 번째 채널 채팅에 같은 글 */
export async function postOrderChatEverywhere(messageText: string): Promise<{ main: PostResult; second: PostResult }> {
  const main = await postLiveChatMessage(messageText);
  // 알림 OFF 면 두 번째도 안 올림
  const second = main.skipped && main.reason === "알림 OFF" ? { ok: false, skipped: true, reason: "알림 OFF" } : await postSecondLiveChat(messageText);
  return { main, second };
}

// 문구 템플릿에 닉네임/주문요약/금액 채우기.
//   nickname: 주문 닉네임 / itemsSummary: "뉴발2000 외 2건" 같은 요약 / amount: 총 결제금액(택배비 포함)
//   (itemsSummary·amount는 3단계에서 주문 데이터로 만들어 전달)
export async function buildOrderMessage(opts: { nickname: string; itemsSummary?: string; amount?: number }): Promise<string> {
  const sb = getServiceClient();
  const template = (await readSetting(sb, SETTING_MESSAGE_TEMPLATE)) || DEFAULT_MESSAGE_TEMPLATE;
  const nick = String(opts.nickname || "").trim() || "고객";
  const items = String(opts.itemsSummary || "").trim();
  const amountText = opts.amount && opts.amount > 0 ? `${Number(opts.amount).toLocaleString("ko-KR")}원` : "";
  return template
    .replace(/\{\{\s*nickname\s*\}\}/g, nick)
    .replace(/\{\{\s*items\s*\}\}/g, items)
    .replace(/\{\{\s*amount\s*\}\}/g, amountText)
    // 빈 placeholder로 생긴 "( · )" 같은 잔여 기호 정리
    .replace(/\(\s*[·\-/]?\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ── [2026-12-05 사장님 「다른 계정으로 한도 늘려서 시험」] 시험용 유튜브 연결(두 번째 구글 프로젝트) ──
//   기존 연결(youtube_integration id=1)과 완전히 따로: 키는 YOUTUBE_TEST_CLIENT_ID/SECRET, 토큰은 youtube_integration id=2.
//   이 연결은 «유튜브 채팅을 사이트 채팅창에 보여 주기»(lib/youtubeChatMirror) 읽기에만 쓴다. 주문 알림·채팅주문 봇은 기존 연결 그대로.
export const YOUTUBE_TEST_TOKEN_ROW = 2;
export function getYoutubeTestClientId(): string { return String(process.env.YOUTUBE_TEST_CLIENT_ID || "").trim(); }
export function getYoutubeTestClientSecret(): string { return String(process.env.YOUTUBE_TEST_CLIENT_SECRET || "").trim(); }
export async function saveTestRefreshToken(refreshToken: string): Promise<void> {
  const sb = getServiceClient();
  const { data: existing } = await sb.from("youtube_integration").select("id").eq("id", YOUTUBE_TEST_TOKEN_ROW).limit(1);
  if (Array.isArray(existing) && existing.length > 0) {
    await sb.from("youtube_integration").update({ refresh_token: refreshToken, updated_at: new Date().toISOString() }).eq("id", YOUTUBE_TEST_TOKEN_ROW);
  } else {
    await sb.from("youtube_integration").insert({ id: YOUTUBE_TEST_TOKEN_ROW, refresh_token: refreshToken });
  }
}
export async function readTestRefreshToken(sb: SupabaseClient): Promise<{ token: string; updatedAt: string }> {
  const { data } = await sb.from("youtube_integration").select("refresh_token, updated_at").eq("id", YOUTUBE_TEST_TOKEN_ROW).limit(1).maybeSingle();
  return { token: data ? String((data as any).refresh_token ?? "").trim() : "", updatedAt: data ? String((data as any).updated_at ?? "") : "" };
}
export async function clearTestRefreshToken(): Promise<void> {
  const sb = getServiceClient();
  await sb.from("youtube_integration").update({ refresh_token: "", updated_at: new Date().toISOString() }).eq("id", YOUTUBE_TEST_TOKEN_ROW);
}
export async function getTestAccessToken(refreshToken: string): Promise<string> {
  const body = new URLSearchParams({ client_id: getYoutubeTestClientId(), client_secret: getYoutubeTestClientSecret(), refresh_token: refreshToken, grant_type: "refresh_token" });
  const res = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error("시험 연결 access token 발급 실패: " + (json.error_description || json.error || res.status));
  return String(json.access_token);
}
export async function exchangeTestCodeForRefreshToken(code: string, redirectUri: string): Promise<string> {
  const body = new URLSearchParams({ code, client_id: getYoutubeTestClientId(), client_secret: getYoutubeTestClientSecret(), redirect_uri: redirectUri, grant_type: "authorization_code" });
  const res = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.refresh_token) throw new Error("시험 연결 토큰 교환 실패(refresh token 없음): " + (json.error_description || json.error || res.status));
  return String(json.refresh_token);
}
