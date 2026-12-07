// lib/youtubeChatScrape.ts — 유튜브 채팅을 «채팅 화면 주소»로 읽어 사이트 채팅에 띄우기(점수 0, 1~2초 간격)
// [2026-12-06 23:55 사장님 「근본적으로 우선 긁어 와서 주문서 사이트에서 방송 보면서 채팅」 · 「약관 걱정 말고」 — 사이트 채팅 본격 전 시험 성격]
//   1분 cron 한 회차가 약 54초 동안 1~2초마다 새 글을 읽는다. 이어 읽기 표(continuation)를 저장해 다음 회차가 이어 받음 → 빠지는 글 없음.
//   받은 글은 공식 API 글 모양으로 바꿔 기존 handleItems(채팅 기록 저장 + 사이트 채팅 넣기)를 그대로 쓴다.
//   이게 돌면 YT_MIRROR_ALIVE_KEY 를 갱신 → 1분 기록기(A)는 유튜브 채팅 읽기를 쉰다(A 한도 절약).
//   이번 회차에 한 번도 못 읽으면 ok:false → cron 이 B 계정(공식 API 밀어주기)으로 넘어감. 돈·주문·재고 무접촉, 절대 throw 안 함.
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceClient, readSetting, writeSetting, extractVideoId } from "@/lib/youtube";
import { handleItems, YT_MIRROR_ALIVE_KEY } from "@/lib/youtubeChatMirror";
import { emojisFromPage, parseGetLiveChat, parseLiveChatPage, pickNotTop, scrapeWaitMs } from "@/lib/youtubeChatScrapeCore";
import { parseYtTestWatch, ytTestWatchActive, YT_TEST_BROADCAST_ID, YT_TEST_WATCH_KEY } from "@/lib/ytTestWatch";

const K_LOCK = "yt_scrape_lock_until";
const K_STATE = "yt_scrape_state";
export const YT_SCRAPE_ALIVE_KEY = "yt_scrape_alive_ms";
export const YT_SCRAPE_LAST_KEY = "yt_scrape_last";
/** 방송별 «주요 채팅에 안 든 유튜브 글» 번호(최근 1,000개) — 화면에서 «주요 채팅»을 고르면 이 글만 숨김 */
export const ytNotTopKey = (broadcastId: string) => "yt_not_top:" + broadcastId;
/** 유튜브 전용 그림 이모지 :이름: → 그림 주소(채팅 화면 이모지 목록 전체 + 가져올 때 모음, 최대 1,500개) */
export const YT_EMOJI_MAP_KEY = "yt_emoji_map";
const BOT_CHANNEL_KEY = "chat_order_bot_channel_id";

type State = { videoId: string; apiKey: string; clientVersion: string; continuation: string; sinceMs: number; contTop?: string; live?: boolean };
export type ScrapeRun = { ok: boolean; skipped?: boolean; reason?: string; polls?: number; received?: number; inserted?: number; hidden?: number; lagMs?: number | null };

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = { "User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9", Cookie: "CONSENT=YES+cb; SOCS=CAI" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...init, signal: ac.signal, cache: "no-store" }); } finally { clearTimeout(t); }
}

function readState(raw: string): State | null {
  try { const j = JSON.parse(raw || "null"); return j && typeof j.videoId === "string" && typeof j.continuation === "string" ? (j as State) : null; } catch { return null; }
}

/** 채팅 화면을 열어 이어 읽기 표를 새로 받음 */
async function openChatPage(videoId: string): Promise<{ ok: boolean; info?: ReturnType<typeof parseLiveChatPage>; reason?: string; emojis?: Record<string, string> }> {
  try {
    const res = await fetchWithTimeout(`https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`, { headers: HEADERS }, 10_000);
    if (!res.ok) return { ok: false, reason: `채팅 화면 ${res.status}` };
    const html = await res.text();
    const info = parseLiveChatPage(html);
    if (info.replay) return { ok: false, reason: "다시보기(방송 끝)" };
    if (!info.continuation || !info.clientVersion) return { ok: false, reason: /consent|unusual traffic|not a robot|로봇/i.test(html) ? "유튜브가 막음(봇 확인)" : "채팅을 못 찾음 — 지금 라이브 중이 아니거나 비공개 영상(비공개는 로그인 없이 못 읽음 · 일부 공개는 됨)" };
    return { ok: true, info, emojis: emojisFromPage(html) };
  } catch (e: any) { return { ok: false, reason: "채팅 화면 열기 실패: " + String(e?.message || e) }; }
}

/** 유튜브 그림 이모지 표에 새 것만 더해 저장(최대 1,500개 — 채팅 화면 목록 전체가 들어가도록) */
export async function mergeEmojiMap(sb: SupabaseClient, add: Record<string, string>): Promise<void> {
  if (!Object.keys(add).length) return;
  try {
    let map: Record<string, string> = {};
    try { map = JSON.parse((await readSetting(sb, YT_EMOJI_MAP_KEY)) || "{}") || {}; } catch { map = {}; }
    if (!Object.keys(add).some((k) => map[k] !== add[k])) return;
    const merged = { ...map, ...add };
    const keys = Object.keys(merged);
    await writeSetting(sb, YT_EMOJI_MAP_KEY, JSON.stringify(keys.length > 1500 ? Object.fromEntries(keys.slice(keys.length - 1500).map((k) => [k, merged[k]])) : merged));
  } catch { /* 다음에 */ }
}

/** 유튜브가 지운 글 → 사이트에서도 숨김(기존 숨김과 같은 칸 → 모든 화면에서 사라짐) */
async function hideDeleted(sb: SupabaseClient, broadcastId: string, ids: string[], authors: string[]): Promise<number> {
  let n = 0;
  const now = new Date().toISOString();
  try {
    if (ids.length) {
      const { data } = await sb.from("live_chat_messages").update({ hidden_at: now, hidden_by: "youtube" }).eq("broadcast_id", broadcastId).is("hidden_at", null).in("bot_ref", ids.map((i) => "yt:" + i)).select("id");
      n += (data || []).length;
    }
    if (authors.length) {
      const { data } = await sb.from("live_chat_messages").update({ hidden_at: now, hidden_by: "youtube" }).eq("broadcast_id", broadcastId).is("hidden_at", null).in("kakao_id", authors.map((a) => "yt:" + a)).select("id");
      n += (data || []).length;
    }
  } catch { /* 숨김 실패는 다음에 */ }
  return n;
}

export async function runYoutubeChatScrape(budgetMs = 54_000): Promise<ScrapeRun> {
  const t0 = Date.now();
  let sb: SupabaseClient | null = null;
  try {
    sb = getServiceClient();
    const { data: bc } = await sb.from("broadcasts").select("id, youtube_live_url").eq("status", "ON").neq("is_deleted", true).order("started_at", { ascending: false }).limit(1).maybeSingle();
    let broadcastId = String((bc as any)?.id || "");
    let videoId = extractVideoId(String((bc as any)?.youtube_live_url || ""));
    // [2026-12-07] 진짜 방송이 없을 때만 — 관리자 시험 방송(가짜 번호, 켜 둔 시간 안)
    if (!broadcastId) {
      const tw = parseYtTestWatch(await readSetting(sb, YT_TEST_WATCH_KEY));
      if (ytTestWatchActive(tw)) { broadcastId = YT_TEST_BROADCAST_ID; videoId = extractVideoId(tw!.videoUrl); }
    }
    if (!broadcastId || !videoId) return { ok: true, skipped: true, reason: "방송 OFF 또는 유튜브 주소 없음" };
    const lockUntil = Number(await readSetting(sb, K_LOCK)) || 0;
    if (lockUntil > Date.now()) return { ok: true, skipped: true, reason: "앞 회차 실행 중" };
    await writeSetting(sb, K_LOCK, String(Date.now() + budgetMs + 5_000));

    let st = readState(await readSetting(sb, K_STATE));
    // 예전 저장 표(주요 채팅으로만 읽던 것)는 한 번 버리고 실시간 채팅 표로 다시 열기
    if (st && st.videoId === videoId && st.continuation && !st.live) st = { ...st, continuation: "" };
    if (!st || st.videoId !== videoId || !st.continuation) {
      const p = await openChatPage(videoId);
      if (!p.ok || !p.info) {
        await writeSetting(sb, YT_SCRAPE_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), ok: false, reason: p.reason }));
        await writeSetting(sb, K_LOCK, "0");
        return { ok: false, reason: p.reason };
      }
      // 이 영상에서 처음 읽는 순간 — 그 1분 전 글부터만 사이트에 넣음(지난 글이 한꺼번에 쏟아지지 않게). 영상이 같으면 기준 시각 유지
      const sinceMs = st && st.videoId === videoId ? st.sinceMs : Date.now() - 60_000;
      // 모든 글 = 실시간 채팅 표(없으면 기본 표), 주요 채팅 표는 «주요에 든 글» 표시용
      st = { videoId, apiKey: p.info.apiKey, clientVersion: p.info.clientVersion, continuation: p.info.liveContinuation || p.info.continuation, sinceMs, contTop: p.info.liveContinuation ? p.info.topContinuation : "", live: true };
      await writeSetting(sb, K_STATE, JSON.stringify(st));
      await mergeEmojiMap(sb, p.emojis || {}); // 처음 열 때 이모지 목록 전체를 미리
    }
    const botChannelId = (await readSetting(sb, BOT_CHANNEL_KEY)).trim();
    const ctx = { broadcastId, chatId: "web:" + videoId, botChannelId, sinceMs: st.sinceMs };

    let polls = 0, okPolls = 0, received = 0, inserted = 0, hidden = 0, fails = 0;
    const emojiSeen: Record<string, string> = {};
    let lastSaveAt = 0;
    let savedCont = st.continuation;
    let lagSum = 0, lagN = 0;
    let reason = "";
    // 주요 채팅 표시용: 실시간으로 받은 글(번호→받은 시각) · 주요 채팅에 나온 번호 · 마지막으로 주요 채팅을 읽은 시각
    const pending = new Map<string, number>();
    const topSeen = new Set<string>();
    let topOkAt = 0, topFails = 0, iter = 0;
    const notTopNew: string[] = [];
    let notTopSavedAt = Date.now();
    const saveNotTop = async () => {
      if (!notTopNew.length) return;
      try {
        let list: string[] = [];
        try { list = JSON.parse((await readSetting(sb!, ytNotTopKey(broadcastId))) || "[]") || []; } catch { list = []; }
        const merged = Array.from(new Set([...list, ...notTopNew])).slice(-1000);
        notTopNew.length = 0;
        await writeSetting(sb!, ytNotTopKey(broadcastId), JSON.stringify(merged));
      } catch { /* 다음에 */ }
    };
    const postChat = (cont: string) => fetchWithTimeout("https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?prettyPrint=false" + (st!.apiKey ? "&key=" + encodeURIComponent(st!.apiKey) : ""), {
      method: "POST",
      headers: { ...HEADERS, "Content-Type": "application/json", Origin: "https://www.youtube.com", "X-YouTube-Client-Name": "1", "X-YouTube-Client-Version": st!.clientVersion },
      body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: st!.clientVersion, hl: "ko", gl: "KR" } }, continuation: cont }),
    }, 10_000);
    while (Date.now() - t0 < budgetMs - 2_500) {
      iter += 1;
      // 2번에 1번(약 3초마다) 주요 채팅도 읽어 «주요에 든 글» 번호를 모음 — 실패해도 실시간 채팅은 그대로
      if (st.contTop && topFails < 3 && iter % 2 === 1) {
        try {
          const tr = await postChat(st.contTop);
          if (tr.ok) {
            const tb = parseGetLiveChat(await tr.json().catch(() => null));
            for (const it of tb.items) topSeen.add(String(it.id));
            if (tb.continuation) { st.contTop = tb.continuation; topOkAt = Date.now(); topFails = 0; } else topFails += 1;
          } else topFails += 1;
        } catch { topFails += 1; }
      }
      let res: Response | null = null;
      try {
        res = await postChat(st.continuation);
      } catch (e: any) { res = null; reason = "읽기 실패: " + String(e?.message || e); }
      polls += 1;
      if (!res || !res.ok) {
        if (res) reason = `읽기 ${res.status}`;
        fails += 1;
        if (fails >= 3 || (res && (res.status === 400 || res.status === 403 || res.status === 404))) {
          st.continuation = ""; // 다음 회차에 채팅 화면부터 다시 열기
          await writeSetting(sb, K_STATE, JSON.stringify(st));
          break;
        }
        await sleep(1500);
        continue;
      }
      fails = 0;
      const json: any = await res.json().catch(() => null);
      const b = parseGetLiveChat(json);
      // 새 그림 이모지는 그 자리에서 바로 저장(회차 끝까지 기다리면 손님 화면에 최대 54초 글씨로 보임)
      if (Object.keys(b.emojis).some((k) => emojiSeen[k] !== b.emojis[k])) { Object.assign(emojiSeen, b.emojis); await mergeEmojiMap(sb, b.emojis); }
      okPolls += 1;
      received += b.items.length;
      if (b.items.length) {
        const now = Date.now();
        for (const it of b.items) { const at = Date.parse(it.snippet.publishedAt); if (Number.isFinite(at) && at >= st.sinceMs) { lagSum += Math.max(0, now - at); lagN += 1; if (st.contTop) pending.set(String(it.id), now); } }
        inserted += await handleItems(sb, b.items, ctx);
      }
      if (b.deletedIds.length || b.removedAuthors.length) hidden += await hideDeleted(sb, broadcastId, b.deletedIds, b.removedAuthors);
      for (const id of pickNotTop(pending, topSeen, Date.now(), topOkAt)) notTopNew.push(id);
      if (topSeen.size > 3000) topSeen.clear();
      if (Date.now() - notTopSavedAt >= 10_000) { notTopSavedAt = Date.now(); await saveNotTop(); }
      // [2026-12-07 01:57 사장님 「서버 부담 없나」] 살아 있음 표시·이어 읽기 표는 10초에 한 번만 저장(1~2초마다 쓰면 DB 쓰기가 분당 100번↑).
      //   이어 읽기 표를 늦게 저장해도 다음 회차가 최대 10초 앞에서 다시 읽을 뿐 — 같은 글은 글 번호로 한 번만 들어감.
      const nowW = Date.now();
      if (nowW - lastSaveAt >= 10_000) {
        lastSaveAt = nowW;
        await writeSetting(sb, YT_SCRAPE_ALIVE_KEY, String(nowW));
        await writeSetting(sb, YT_MIRROR_ALIVE_KEY, String(nowW));
        if (b.continuation && b.continuation !== savedCont) { savedCont = b.continuation; await writeSetting(sb, K_STATE, JSON.stringify({ ...st, continuation: b.continuation })); }
      }
      if (b.ended || !b.continuation) { reason = "방송 끝(이어 읽기 표 없음)"; st.continuation = ""; await writeSetting(sb, K_STATE, JSON.stringify(st)); break; }
      st.continuation = b.continuation;
      const wait = scrapeWaitMs(b.timeoutMs);
      if (Date.now() - t0 + wait > budgetMs - 2_500) break;
      await sleep(wait);
    }
    await saveNotTop();
    // 회차 끝: 마지막 이어 읽기 표 저장(다음 회차가 정확히 이어 받게)
    if (st.continuation && st.continuation !== savedCont) await writeSetting(sb, K_STATE, JSON.stringify(st));
    const lagMs = lagN ? Math.round(lagSum / lagN) : null;
    await writeSetting(sb, YT_SCRAPE_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), ok: okPolls > 0, polls, received, inserted, hidden, lagMs, reason: okPolls > 0 ? "" : reason }));
    await writeSetting(sb, K_LOCK, "0");
    return { ok: okPolls > 0, polls, received, inserted, hidden, lagMs, reason: okPolls > 0 ? undefined : reason };
  } catch (e: any) {
    try { if (sb) await writeSetting(sb, K_LOCK, "0"); } catch { /* */ }
    return { ok: false, reason: String(e?.message || e) };
  }
}

/** [2026-12-07 사장님 「종료된 영상으로 실험 가능?」] 시험용 — 아무 «지금 라이브 중» 영상으로 서버(Vercel)에서 채팅 화면 주소 읽기가 되는지만 확인.
 *  DB 에 아무것도 안 씀(사이트 채팅·기록 무변경). 몇 초 동안 읽고 받은 글 수·앞 글 3개·지연을 돌려줌. 끝난 영상은 「다시보기」로 나옴. */
export async function scrapeProbe(videoId: string, ms = 8_000): Promise<{ ok: boolean; reason?: string; replay?: boolean; polls: number; received: number; lagMs: number | null; sample: Array<{ name: string; text: string; at: string }> }> {
  const out = { ok: false, polls: 0, received: 0, lagMs: null as number | null, sample: [] as Array<{ name: string; text: string; at: string }> };
  const p = await openChatPage(videoId);
  if (!p.ok || !p.info) return { ...out, reason: p.reason, replay: p.reason === "다시보기(방송 끝)" };
  let cont = p.info.continuation;
  const t0 = Date.now();
  let lagSum = 0, lagN = 0;
  while (Date.now() - t0 < ms && cont) {
    let res: Response | null = null;
    try {
      res = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?prettyPrint=false" + (p.info.apiKey ? "&key=" + encodeURIComponent(p.info.apiKey) : ""), {
        method: "POST",
        headers: { ...HEADERS, "Content-Type": "application/json", Origin: "https://www.youtube.com", "X-YouTube-Client-Name": "1", "X-YouTube-Client-Version": p.info.clientVersion },
        body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: p.info.clientVersion, hl: "ko", gl: "KR" } }, continuation: cont }),
      }, 8_000);
    } catch (e: any) { return { ...out, reason: "읽기 실패: " + String(e?.message || e) }; }
    out.polls += 1;
    if (!res.ok) return { ...out, reason: `읽기 ${res.status}` };
    const b = parseGetLiveChat(await res.json().catch(() => null));
    out.ok = true;
    out.received += b.items.length;
    const now = Date.now();
    for (const it of b.items) {
      const at = Date.parse(it.snippet.publishedAt);
      // 첫 읽기는 «지난 몇 분 글»이 같이 와서 지연에서 뺌 — 두 번째 읽기부터가 진짜 실시간 지연
      if (Number.isFinite(at) && out.polls > 1) { lagSum += Math.max(0, now - at); lagN += 1; }
      if (out.sample.length < 3) out.sample.push({ name: String(it.authorDetails.displayName || ""), text: String(it.snippet.displayMessage || "").slice(0, 60), at: it.snippet.publishedAt });
    }
    if (b.ended) break;
    cont = b.continuation;
    await sleep(scrapeWaitMs(b.timeoutMs));
  }
  out.lagMs = lagN ? Math.round(lagSum / lagN) : null;
  return out;
}

/** [2026-12-07 00:30 사장님 「지금 테스트 할 수 있냐」] 시험 화면용 — 한 번 읽기(이어 읽기 표를 화면이 들고 다님). DB 쓰기 0 */
export async function scrapeStep(videoId: string, cont: string, ver: string, key: string): Promise<{ ok: boolean; reason?: string; cont: string; ver: string; key: string; items: Array<{ id: string; name: string; text: string; at: string; owner: boolean }>; waitMs: number }> {
  let c = cont, v = ver, k = key;
  if (!c || !v) {
    const p = await openChatPage(videoId);
    if (!p.ok || !p.info) return { ok: false, reason: p.reason, cont: "", ver: "", key: "", items: [], waitMs: 0 };
    c = p.info.continuation; v = p.info.clientVersion; k = p.info.apiKey;
  }
  try {
    const res = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?prettyPrint=false" + (k ? "&key=" + encodeURIComponent(k) : ""), {
      method: "POST",
      headers: { ...HEADERS, "Content-Type": "application/json", Origin: "https://www.youtube.com", "X-YouTube-Client-Name": "1", "X-YouTube-Client-Version": v },
      body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: v, hl: "ko", gl: "KR" } }, continuation: c }),
    }, 8_000);
    if (!res.ok) return { ok: false, reason: `읽기 ${res.status}`, cont: "", ver: "", key: "", items: [], waitMs: 0 };
    const b = parseGetLiveChat(await res.json().catch(() => null));
    return {
      ok: true, cont: b.continuation, ver: v, key: k, waitMs: scrapeWaitMs(b.timeoutMs), reason: b.ended ? "방송 끝" : undefined,
      items: b.items.map((it) => ({ id: String(it.id), name: String(it.authorDetails.displayName || ""), text: String(it.snippet.displayMessage || "").slice(0, 200), at: it.snippet.publishedAt, owner: Boolean(it.authorDetails.isChatOwner) })),
    };
  } catch (e: any) { return { ok: false, reason: "읽기 실패: " + String(e?.message || e), cont: "", ver: "", key: "", items: [], waitMs: 0 }; }
}
