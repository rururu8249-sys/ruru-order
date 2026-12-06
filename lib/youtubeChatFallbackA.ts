// lib/youtubeChatFallbackA.ts — 채팅 화면 주소 읽기가 막혔을 때의 예비: 원래 계정 A 공식 API 로 20초마다 읽어 사이트 채팅에 넣기
// [2026-12-07 00:09 사장님 「20초 하자 … 너가 판단해줘」] B 계정은 사장님 보류 → 예비는 A.
//   간격: 오늘 A 점수 8,500 전 20초, 9,500 전 60초, 그 뒤엔 그날 읽기 멈춤(유튜브 주문 알림 몫 약 1,500점 남김).
//   이게 돌면 YT_MIRROR_ALIVE_KEY 갱신 → 1분 기록기(liveMetrics)는 채팅을 따로 안 읽음(두 번 안 셈). 돈·주문 무접촉, throw 안 함.
import { getServiceClient, readSetting, writeSetting, extractVideoId, readRefreshToken, getAccessToken, resolveVideoLiveChatId } from "@/lib/youtube";
import { handleItems, YT_MIRROR_ALIVE_KEY } from "@/lib/youtubeChatMirror";
import { ytApiFetch, youtubeUnitsToday } from "@/lib/youtubeQuota";
import { fallbackIntervalMs } from "@/lib/youtubeQuotaCore";

const K_LOCK = "yt_fallback_a_lock_until";
const K_STATE = "yt_fallback_a_state"; // {videoId, chatId, pageToken, sinceMs}
export const YT_FALLBACK_A_LAST_KEY = "yt_fallback_a_last";
const BOT_CHANNEL_KEY = "chat_order_bot_channel_id";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type St = { videoId: string; chatId: string; pageToken: string; sinceMs: number };

export async function runYoutubeChatFallbackA(budgetMs: number): Promise<{ ok: boolean; skipped?: boolean; reason?: string; polls?: number; inserted?: number; units?: number; intervalMs?: number }> {
  const t0 = Date.now();
  const sb = getServiceClient();
  try {
    const { data: bc } = await sb.from("broadcasts").select("id, youtube_live_url").eq("status", "ON").neq("is_deleted", true).order("started_at", { ascending: false }).limit(1).maybeSingle();
    const broadcastId = String((bc as any)?.id || "");
    const videoId = extractVideoId(String((bc as any)?.youtube_live_url || ""));
    if (!broadcastId || !videoId) return { ok: true, skipped: true, reason: "방송 OFF" };
    let units = await youtubeUnitsToday();
    if (fallbackIntervalMs(units) === 0) {
      await writeSetting(sb, YT_FALLBACK_A_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), ok: false, reason: "오늘 점수 9,500 넘음 — 주문 알림 몫 남기려고 채팅 읽기 멈춤", units }));
      return { ok: false, skipped: true, reason: "오늘 점수 아낌", units };
    }
    const lockUntil = Number(await readSetting(sb, K_LOCK)) || 0;
    if (lockUntil > Date.now()) return { ok: true, skipped: true, reason: "앞 회차 실행 중" };
    await writeSetting(sb, K_LOCK, String(Date.now() + budgetMs + 5_000));
    const refresh = await readRefreshToken(sb);
    if (!refresh) { await writeSetting(sb, K_LOCK, "0"); return { ok: false, reason: "유튜브 연결 없음" }; }
    const token = await getAccessToken(refresh);
    let st: St | null = null;
    try { st = JSON.parse((await readSetting(sb, K_STATE)) || "null"); } catch { st = null; }
    if (!st || st.videoId !== videoId || !st.chatId) {
      const chatId = await resolveVideoLiveChatId(token, videoId);
      if (!chatId) { await writeSetting(sb, K_LOCK, "0"); return { ok: false, reason: "활성 라이브 채팅 없음" }; }
      st = { videoId, chatId, pageToken: "", sinceMs: st && st.videoId === videoId ? st.sinceMs : Date.now() - 60_000 };
      await writeSetting(sb, K_STATE, JSON.stringify(st));
    }
    const botChannelId = (await readSetting(sb, BOT_CHANNEL_KEY)).trim();
    const ctx = { broadcastId, chatId: st.chatId, botChannelId, sinceMs: st.sinceMs };
    let polls = 0, inserted = 0, interval = fallbackIntervalMs(units), reason = "";
    while (Date.now() - t0 < budgetMs - 3_000) {
      const qs = new URLSearchParams({ liveChatId: st.chatId, part: "snippet,authorDetails", maxResults: "500" });
      if (st.pageToken) qs.set("pageToken", st.pageToken);
      const res = await ytApiFetch(`https://www.googleapis.com/youtube/v3/liveChat/messages?${qs.toString()}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      polls += 1; units += 5;
      if (!res.ok) { reason = `읽기 ${res.status}`; if (res.status === 403 || res.status === 404) { st.chatId = ""; await writeSetting(sb, K_STATE, JSON.stringify(st)); } break; }
      const json: any = await res.json().catch(() => ({}));
      const items: any[] = Array.isArray(json?.items) ? json.items : [];
      inserted += await handleItems(sb, items, ctx);
      if (json?.nextPageToken) { st.pageToken = String(json.nextPageToken); await writeSetting(sb, K_STATE, JSON.stringify(st)); }
      await writeSetting(sb, YT_MIRROR_ALIVE_KEY, String(Date.now()));
      if (json?.offlineAt) break;
      interval = fallbackIntervalMs(units);
      if (interval === 0) break;
      const wait = Math.max(interval, Number(json?.pollingIntervalMillis) || 0);
      if (Date.now() - t0 + wait > budgetMs - 3_000) break;
      await sleep(wait);
    }
    await writeSetting(sb, YT_FALLBACK_A_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), ok: polls > 0 && !reason, polls, inserted, units, intervalMs: interval, reason }));
    await writeSetting(sb, K_LOCK, "0");
    return { ok: polls > 0 && !reason, polls, inserted, units, intervalMs: interval, reason: reason || undefined };
  } catch (e: any) {
    try { await writeSetting(sb, K_LOCK, "0"); } catch { /* */ }
    return { ok: false, reason: String(e?.message || e) };
  }
}
