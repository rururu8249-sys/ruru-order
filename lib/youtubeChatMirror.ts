// lib/youtubeChatMirror.ts
// [2026-12-05 사장님 「유튜브 채팅을 사이트 채팅창에 바로 — 셀빗처럼」 · 「꺼달라고 하기 전까지 되게」]
//   - 시험용 유튜브 연결(B 계정: YOUTUBE_TEST_CLIENT_ID/SECRET + youtube_integration id=2)이 연결돼 있으면 동작. 연결을 끊으면 멈춤.
//   - 방송(status=ON)의 유튜브 채팅을 «밀어주기(streamList)»로 받아
//       ① 사이트 채팅(live_chat_messages)에 「@유튜브이름」 글로 넣고(기존 실시간 소식으로 모든 화면에 뜸)
//       ② 채팅 기록(youtube_chat_log)에도 저장 → 이게 돌고 있으면 기존 1분 기록기(A 계정)는 채팅 읽기를 쉰다(A 한도 절약).
//   - 한 방향만(유튜브 → 사이트). 우리 봇 글(주문 알림)은 사이트에 이미 있어 빼고, 같은 글은 "yt:<글 id>" 로 한 번만.
//   - B 하루 한도에 맞춰: 9,000점 전까지 밀어주기, 10,000점 전까지 20초마다 묻기, 그 뒤엔 그날 멈춤.
//   - 사용량은 youtube_api_usage 에 "test:" 이름으로(유튜브 하루 기준 날짜). 돈·주문·재고 무접촉. 절대 throw 로 호출측을 막지 않는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getServiceClient, readSetting, writeSetting, extractVideoId,
  readTestRefreshToken, getTestAccessToken, getYoutubeTestClientId,
} from "@/lib/youtube";
import { chatLogRowFromApi, YOUTUBE_CHAT_LOG_TABLE, type ChatLogRow } from "@/lib/youtubeChatLog";
import { extractJsonObjects, mirrorChatRowFromApi, mirrorModeFor, mirrorUnitsFromUsage, pacificDayKey, type MirrorChatInsert } from "@/lib/youtubeChatMirrorCore";
import { isYtImageUrl } from "@/lib/youtubeChatScrapeCore";

const K_LOCK = "yt_mirror_lock_until";
const K_VIDEO = "yt_mirror_video_id";
const K_CHAT = "yt_mirror_chat_id";
const K_PAGE = "yt_mirror_page_token";
const K_SINCE = "yt_mirror_since";
export const YT_MIRROR_ALIVE_KEY = "yt_mirror_alive_ms";
export const YT_MIRROR_LAST_KEY = "yt_mirror_last";
const BOT_CHANNEL_KEY = "chat_order_bot_channel_id";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type MirrorRun = { ok: boolean; skipped?: boolean; reason?: string; mode?: string; calls?: number; received?: number; inserted?: number; unitsToday?: number };

async function bump(sb: SupabaseClient, method: string, nowMs: number) {
  try {
    const day = pacificDayKey(nowMs);
    const { data } = await sb.from("youtube_api_usage").select("id,calls").eq("day", day).eq("method", method).limit(1).maybeSingle();
    if (data) await sb.from("youtube_api_usage").update({ calls: Number((data as any).calls || 0) + 1 }).eq("id", (data as any).id);
    else await sb.from("youtube_api_usage").insert({ day, method, calls: 1 });
  } catch { /* 통계 실패 무시 */ }
}

export async function mirrorUnitsToday(sb: SupabaseClient, nowMs = Date.now()): Promise<number> {
  try {
    const { data } = await sb.from("youtube_api_usage").select("method,calls").eq("day", pacificDayKey(nowMs)).like("method", "test:%");
    return mirrorUnitsFromUsage((data || []) as Array<{ method: string; calls: number }>);
  } catch { return 0; }
}

/** B 받기가 최근 2분 안에 돌았는지 — 1분 기록기(A)가 채팅 읽기를 쉴지 판단 */
export async function isMirrorAlive(sb: SupabaseClient, nowMs = Date.now()): Promise<boolean> {
  const at = Number(await readSetting(sb, YT_MIRROR_ALIVE_KEY)) || 0;
  return at > 0 && nowMs - at < 120_000;
}

/** 받은 유튜브 글 묶음 처리 — 채팅 기록 저장 + 사이트 채팅 넣기. 넣은 수를 돌려줌 */
// [2026-12-07 01:35 사장님] 유튜브 프로필 사진 — 사이트 채팅 닉네임(@이름) → 사진 주소 표(settings yt_photo_map, 최근 800명). 이 함수 안 메모로 같은 사람 반복 저장 안 함
export const YT_PHOTO_MAP_KEY = "yt_photo_map";
const photoMemo = new Map<string, string>();
async function savePhotos(sb: SupabaseClient, items: any[]): Promise<void> {
  const fresh: Record<string, string> = {};
  for (const it of items) {
    const raw = String(it?.authorDetails?.displayName || "").trim().slice(0, 39);
    const nick = raw ? (raw.startsWith("@") ? raw : "@" + raw) : "";
    const url = String(it?.authorDetails?.profileImageUrl || "");
    if (!nick || !isYtImageUrl(url) || photoMemo.get(nick) === url) continue;
    fresh[nick] = url;
  }
  if (!Object.keys(fresh).length) return;
  try {
    let map: Record<string, string> = {};
    try { map = JSON.parse((await readSetting(sb, YT_PHOTO_MAP_KEY)) || "{}") || {}; } catch { map = {}; }
    for (const k of Object.keys(fresh)) delete map[k]; // 최근 쓴 사람을 뒤로
    const merged = { ...map, ...fresh };
    const keys = Object.keys(merged);
    await writeSetting(sb, YT_PHOTO_MAP_KEY, JSON.stringify(keys.length > 800 ? Object.fromEntries(keys.slice(keys.length - 800).map((k) => [k, merged[k]])) : merged));
    for (const [k, v] of Object.entries(fresh)) photoMemo.set(k, v);
    if (photoMemo.size > 2000) photoMemo.clear();
  } catch { /* 사진은 다음에 */ }
}

export async function handleItems(sb: SupabaseClient, items: any[], ctx: { broadcastId: string; chatId: string; botChannelId: string; sinceMs: number }): Promise<number> {
  if (!items.length) return 0;
  await savePhotos(sb, items);
  // ① 채팅 기록(기존 1분 기록기와 같은 모양·같은 글 번호 → 겹치면 무시)
  try {
    const logRows: ChatLogRow[] = [];
    for (const it of items) { const r = chatLogRowFromApi(it, { broadcastId: ctx.broadcastId, liveChatId: ctx.chatId, botChannelId: ctx.botChannelId }); if (r) logRows.push(r); }
    for (let i = 0; i < logRows.length; i += 500) await sb.from(YOUTUBE_CHAT_LOG_TABLE).upsert(logRows.slice(i, i + 500), { onConflict: "message_id", ignoreDuplicates: true });
  } catch { /* 기록 실패해도 사이트 채팅은 진행 */ }
  // ② 사이트 채팅
  const rows: MirrorChatInsert[] = [];
  for (const it of items) { const r = mirrorChatRowFromApi(it, { botChannelId: ctx.botChannelId, sinceMs: ctx.sinceMs }); if (r) rows.push(r); }
  if (!rows.length) return 0;
  const { data: already } = await sb.from("live_chat_messages").select("bot_ref").eq("broadcast_id", ctx.broadcastId).in("bot_ref", rows.map((r) => r.ref));
  const seen = new Set(((already || []) as { bot_ref: string | null }[]).map((r) => String(r.bot_ref || "")));
  // [2026-12-06] 긁어 오기(화면 주소)와 공식 API 는 같은 글에 다른 번호를 줌 → 방식이 바뀌는 순간 같은 글이 두 번 뜨지 않게
  //   최근 2분 안에 같은 유튜브 사람(kakao_id)의 같은 글이 «다른 방식»으로 이미 들어왔으면 건너뜀(같은 방식으로 또 쓴 «네 네»는 그대로 넣음)
  const srcOf = (ref: string) => (ref.startsWith("yt:LCC.") ? "api" : "web");
  const recentSame = new Set<string>();
  try {
    const { data: recent } = await sb.from("live_chat_messages").select("kakao_id, body, bot_ref").eq("broadcast_id", ctx.broadcastId)
      .in("kakao_id", Array.from(new Set(rows.map((r) => r.kakaoId)))).gte("created_at", new Date(Date.now() - 120_000).toISOString()).limit(500);
    for (const r of (recent || []) as { kakao_id: string; body: string; bot_ref: string | null }[]) recentSame.add(r.kakao_id + "|" + r.body + "|" + srcOf(String(r.bot_ref || "")));
  } catch { /* 못 읽으면 글 번호로만 막음 */ }
  const otherSrc = (r: MirrorChatInsert) => recentSame.has(r.kakaoId + "|" + r.body + "|" + (srcOf(r.ref) === "api" ? "web" : "api"));
  const fresh = rows.filter((r, i) => !seen.has(r.ref) && !otherSrc(r) && rows.findIndex((x) => x.ref === r.ref) === i);
  if (!fresh.length) return 0;
  const { error } = await sb.from("live_chat_messages").insert(fresh.map((r) => ({
    broadcast_id: ctx.broadcastId, kakao_id: r.kakaoId, customer_id: null, nickname: r.nickname, body: r.body, bot_ref: r.ref, badge: r.badge,
  })));
  return error ? 0 : fresh.length;
}

/** 밀어주기 한 번(유튜브가 약 10초 뒤 스스로 끊음). 받은 응답 묶음마다 onBatch. 성공(200)이면 true */
async function streamOnce(url: string, token: string, onBatch: (obj: any) => Promise<void>, hardMs: number): Promise<{ ok: boolean; status: number; batches: number }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), hardMs);
  let batches = 0;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: ac.signal, cache: "no-store" });
    if (!res.ok || !res.body) { try { await res.text(); } catch { /* */ } return { ok: false, status: res.status, batches }; }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const { objects, rest } = extractJsonObjects(buf);
      buf = rest;
      for (const o of objects) { try { await onBatch(JSON.parse(o)); batches += 1; } catch { /* 이상한 덩어리 무시 */ } }
    }
    return { ok: true, status: res.status, batches };
  } catch {
    return { ok: batches > 0, status: 0, batches };
  } finally {
    clearTimeout(timer);
  }
}

/** cron 1번(약 budgetMs 동안) — 밀어주기를 이어 붙이며 받는다 */
export async function runYoutubeChatMirror(budgetMs = 52_000): Promise<MirrorRun> {
  const t0 = Date.now();
  try {
    if (!getYoutubeTestClientId()) return { ok: true, skipped: true, reason: "시험 연결 키 없음" };
    const sb = getServiceClient();
    const { token } = await readTestRefreshToken(sb);
    if (!token) return { ok: true, skipped: true, reason: "시험 연결 안 됨" };
    const { data: bc } = await sb.from("broadcasts").select("id, youtube_live_url, started_at").eq("status", "ON").neq("is_deleted", true).order("started_at", { ascending: false }).limit(1).maybeSingle();
    const broadcastId = String((bc as any)?.id || "");
    const videoId = extractVideoId(String((bc as any)?.youtube_live_url || ""));
    if (!broadcastId || !videoId) return { ok: true, skipped: true, reason: "방송 OFF 또는 유튜브 주소 없음" };
    // 겹침 막기 — 앞 회차가 아직 돌면 건너뜀
    const lockUntil = Number(await readSetting(sb, K_LOCK)) || 0;
    if (lockUntil > Date.now()) return { ok: true, skipped: true, reason: "앞 회차 실행 중" };
    await writeSetting(sb, K_LOCK, String(Date.now() + budgetMs + 5_000));

    let units = await mirrorUnitsToday(sb);
    if (mirrorModeFor(units) === "stop") { await writeSetting(sb, K_LOCK, "0"); return { ok: true, skipped: true, reason: "오늘 시험 연결 한도 다 씀", unitsToday: units }; }

    const at = await getTestAccessToken(token);
    // 채팅방 번호(영상이 바뀌면 다시)
    let chatId = await readSetting(sb, K_CHAT);
    if ((await readSetting(sb, K_VIDEO)) !== videoId) chatId = "";
    if (!chatId) {
      const r = await fetch("https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=" + encodeURIComponent(videoId), { headers: { Authorization: `Bearer ${at}` } });
      await bump(sb, "test:videos.list", Date.now()); units += 1;
      const j: any = await r.json().catch(() => ({}));
      chatId = String(j?.items?.[0]?.liveStreamingDetails?.activeLiveChatId || "").trim();
      if (!chatId) { await writeSetting(sb, K_LOCK, "0"); return { ok: false, skipped: true, reason: "활성 라이브 채팅 없음" }; }
      await writeSetting(sb, K_VIDEO, videoId);
      await writeSetting(sb, K_CHAT, chatId);
      await writeSetting(sb, K_PAGE, "");
      // 이 영상에서 처음 받는 순간 — 그 1분 전 글부터만 사이트에 넣음(처음 연결 때 오는 지난 글 75개가 한꺼번에 쏟아지지 않게)
      await writeSetting(sb, K_SINCE, `${videoId}|${Date.now() - 60_000}`);
    }
    const sinceRaw = await readSetting(sb, K_SINCE);
    const sinceMs = sinceRaw.startsWith(videoId + "|") ? Number(sinceRaw.split("|")[1]) || 0 : Date.now() - 60_000;
    const botChannelId = (await readSetting(sb, BOT_CHANNEL_KEY)).trim();
    const ctx = { broadcastId, chatId, botChannelId, sinceMs };

    let pageToken = await readSetting(sb, K_PAGE);
    let calls = 0, received = 0, inserted = 0, failures = 0;
    const onBatch = async (obj: any) => {
      const items: any[] = Array.isArray(obj?.items) ? obj.items : [];
      received += items.length;
      inserted += await handleItems(sb, items, ctx);
      if (obj?.nextPageToken) { pageToken = String(obj.nextPageToken); await writeSetting(sb, K_PAGE, pageToken); }
      await writeSetting(sb, YT_MIRROR_ALIVE_KEY, String(Date.now()));
      if (obj?.offlineAt) throw new Error("offline");
    };
    let mode = mirrorModeFor(units);
    let streamBroken = false; // 밀어주기가 두 번 연속 안 되면 이번 회차는 묻기로
    while (Date.now() - t0 < budgetMs - 3_000) {
      const m = mirrorModeFor(units);
      mode = m === "stream" && streamBroken ? "poll" : m;
      if (mode === "stop") break;
      const qs = new URLSearchParams({ liveChatId: chatId, part: "snippet,authorDetails", maxResults: "500" });
      if (pageToken) qs.set("pageToken", pageToken);
      if (mode === "stream") {
        const callStart = Date.now();
        const left = budgetMs - (callStart - t0);
        const r = await streamOnce(`https://youtube.googleapis.com/youtube/v3/liveChat/messages/stream?${qs.toString()}`, at, onBatch, Math.max(5_000, Math.min(30_000, left)));
        calls += 1; units += 5; await bump(sb, "test:liveChatMessages.streamList", Date.now());
        if (!r.ok && (r.status === 403 || r.status === 404)) { await writeSetting(sb, K_CHAT, ""); await writeSetting(sb, K_PAGE, ""); break; }
        // 조용한 채팅이면 받은 묶음 0개로 끝날 수 있음(정상) — 실패는 연결 자체가 안 될 때만 셈
        if (!r.ok) { failures += 1; if (failures >= 2) streamBroken = true; } else failures = 0;
        // 유튜브는 보통 10초쯤 붙잡고 있다 — 바로 끊기면 5초는 쉬고 다시(한도 헛쓰기 방지)
        const spent = Date.now() - callStart;
        if (spent < 5_000) await sleep(5_000 - spent);
        continue;
      }
      // 묻기(20초 간격, 유튜브가 알려 준 간격보다 짧게는 안 함)
      qs.set("maxResults", "200");
      const res = await fetch(`https://www.googleapis.com/youtube/v3/liveChat/messages?${qs.toString()}`, { headers: { Authorization: `Bearer ${at}` }, cache: "no-store" });
      calls += 1; units += 5; await bump(sb, "test:liveChatMessages.list", Date.now());
      if (!res.ok) { if (res.status === 403 || res.status === 404) { await writeSetting(sb, K_CHAT, ""); await writeSetting(sb, K_PAGE, ""); } break; }
      const json: any = await res.json().catch(() => ({}));
      try { await onBatch(json); } catch { break; }
      const wait = Math.max(20_000, Number(json?.pollingIntervalMillis) || 0);
      if (Date.now() - t0 + wait > budgetMs - 3_000) break;
      await sleep(wait);
    }
    await writeSetting(sb, YT_MIRROR_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), mode, calls, received, inserted, units }));
    await writeSetting(sb, K_LOCK, "0");
    return { ok: true, mode, calls, received, inserted, unitsToday: units };
  } catch (e: any) {
    try { await writeSetting(getServiceClient(), K_LOCK, "0"); } catch { /* */ }
    return { ok: false, reason: String(e?.message || e) };
  }
}
