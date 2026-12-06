// lib/liveMetricsServer.ts
// [2026-11-09] 방송 중 1분 기록기(서버). cron 이 1분마다 부른다.
//   방송 OFF 면 유튜브를 아예 안 부름. 켜져 있으면 1분에 videos.list 1번(1점) + liveChatMessages.list 1번(5점).
//   채팅은 youtube_chat_log 에 저장(관리자 「채팅 기록」), 주문·장바구니·봇 답장 무접촉.
//   절대 throw 로 cron 을 죽이지 않음.
import { getServiceClient, readSetting, writeSetting, readRefreshToken, getAccessToken, extractVideoId, markYoutubeAuth } from "@/lib/youtube";
import { parseWidgetRotation, widgetRotationSettingKey } from "@/lib/widgetProductLibrary";
import { appendSample, extractCodes, liveMetricsKey, minuteIso, parseSamples, rotationStateOf, type LiveSample } from "@/lib/liveMetrics";
import { chatLogRowFromApi, YOUTUBE_CHAT_LOG_TABLE, type ChatLogRow } from "@/lib/youtubeChatLog";
import { isMirrorAlive } from "@/lib/youtubeChatMirror";
import { ytApiFetch } from "@/lib/youtubeQuota";

type TickResult = { ok: boolean; skipped?: boolean; reason?: string; broadcastId?: string; sample?: LiveSample };

const CHAT_PT_PREFIX = "live_metrics_chat_pt:";
export const LIVE_VIEWERS_NOW_KEY = "live_viewers_now";

export async function recordLiveMetricsTick(nowMs = Date.now()): Promise<TickResult> {
  try {
    const sb = getServiceClient();
    const { data: bc } = await sb
      .from("broadcasts")
      .select("id,youtube_live_url,started_at,status")
      .eq("status", "ON")
      .neq("is_deleted", true)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!bc) return { ok: true, skipped: true, reason: "방송 OFF" };
    const broadcastId = String((bc as Record<string, unknown>).id);
    const key = liveMetricsKey(broadcastId);
    const t = minuteIso(nowMs);

    const list = parseSamples(await readSetting(sb, key));
    if (list.length && list[list.length - 1].t === t) return { ok: true, skipped: true, reason: "이번 1분 이미 기록", broadcastId };
    const lastMs = list.length ? Date.parse(list[list.length - 1].t) + 60_000 : nowMs - 60_000;

    // 1) 사이트 지금 접속(최근 2분 신호, 관리자 화면 제외)
    let site = 0;
    try {
      const { count } = await sb
        .from("visitor_presence")
        .select("id", { count: "exact", head: true })
        .gte("last_seen_at", new Date(nowMs - 120_000).toISOString())
        .neq("page_type", "admin");
      site = Number(count) || 0;
    } catch { /* 0 */ }

    // 2) 위젯 순환 상태
    let rot: LiveSample["r"] = null;
    try {
      const raw = await readSetting(sb, widgetRotationSettingKey(broadcastId));
      rot = rotationStateOf(raw ? parseWidgetRotation(raw) : { mode: "all", paused: false, targets: [] });
    } catch { /* null */ }

    // 3) 유튜브 시청자·좋아요 + 채팅(저장·세기)
    let viewers: number | null = null;
    let likes: number | null = null;
    let chat = 0;
    const codes: Record<string, number> = {};
    try {
      const videoId = extractVideoId(String((bc as Record<string, unknown>).youtube_live_url || ""));
      const refreshToken = videoId ? await readRefreshToken(sb) : "";
      if (videoId && refreshToken) {
        // [2026-12-02] 토큰 실패를 «조용히» 넘기지 않고 상태로 남김 → 관리자 화면 빨간 띠(상태 바뀔 때만 저장)
        let accessToken = "";
        try {
          accessToken = await getAccessToken(refreshToken);
          await markYoutubeAuth(sb, true);
        } catch (e) {
          await markYoutubeAuth(sb, false, e instanceof Error ? e.message : String(e));
          throw e;
        }
        const vr = await ytApiFetch(`https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails,statistics&id=${encodeURIComponent(videoId)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
        const vj: any = await vr.json().catch(() => ({}));
        const item = vj?.items?.[0];
        const lsd = item?.liveStreamingDetails || {};
        if (lsd.concurrentViewers != null && Number.isFinite(Number(lsd.concurrentViewers))) viewers = Number(lsd.concurrentViewers);
        if (item?.statistics?.likeCount != null && Number.isFinite(Number(item.statistics.likeCount))) likes = Number(item.statistics.likeCount);
        // [2026-11-27 15:04 사장님 「다시 켜기」] 채팅 읽기 다시(1분 1번·5점) — 이번엔 «세기»만이 아니라
        //   글 전체를 youtube_chat_log 에 저장(«채팅으로 주문했다» 손님 확인용 채팅 기록). 다음 쪽 번호(pageToken)로
        //   이어 읽어 빠지는 글 없음, message_id 로 두 번 저장 안 함. 실패해도 기록기는 그대로 진행.
        const chatId = String(lsd.activeLiveChatId || "");
        // [2026-12-05] 시험 연결(B)이 밀어주기로 채팅을 받아 기록까지 하고 있으면(최근 2분) 여기선 유튜브 채팅을 안 읽는다(A 한도 1분 5점 절약).
        //   세기(채팅 수·상품 코드)는 B 가 저장한 채팅 기록에서 이번 1분 손님 글만 센다 — 같은 기준(주인·봇 글 제외).
        const mirrorAlive = chatId ? await isMirrorAlive(sb, nowMs) : false;
        if (chatId && mirrorAlive) {
          try {
            const { data: logRows } = await sb.from(YOUTUBE_CHAT_LOG_TABLE).select("message, published_at").eq("broadcast_id", broadcastId).eq("is_owner", false).eq("is_bot", false)
              .gte("published_at", new Date(lastMs).toISOString()).lte("published_at", new Date(nowMs + 5_000).toISOString()).limit(2000);
            for (const r of (logRows || []) as { message: string | null }[]) {
              chat++;
              for (const c of extractCodes(String(r.message || ""))) codes[c] = (codes[c] || 0) + 1;
            }
          } catch { /* 세기 실패해도 나머지는 기록 */ }
        } else if (chatId) {
          try {
            const saved = await readSetting(sb, CHAT_PT_PREFIX + broadcastId);
            const [savedChat, savedToken] = saved.split("|");
            const url = new URL("https://www.googleapis.com/youtube/v3/liveChat/messages");
            url.searchParams.set("liveChatId", chatId);
            url.searchParams.set("part", "snippet,authorDetails");
            url.searchParams.set("maxResults", "2000");
            if (savedChat === chatId && savedToken) url.searchParams.set("pageToken", savedToken);
            const cr = await ytApiFetch(url.toString(), { headers: { Authorization: `Bearer ${accessToken}` } });
            if (cr.ok) {
              const cj: any = await cr.json().catch(() => ({}));
              const botChannelId = (await readSetting(sb, "chat_order_bot_channel_id")).trim();
              const rows: ChatLogRow[] = [];
              for (const it of Array.isArray(cj?.items) ? cj.items : []) {
                const row = chatLogRowFromApi(it, { broadcastId, liveChatId: chatId, botChannelId });
                if (!row) continue;
                rows.push(row);
                const at = Date.parse(row.published_at);
                if (row.is_owner || row.is_bot || at < lastMs || at > nowMs + 5_000) continue; // 세기는 이번 1분 손님 글만
                chat++;
                for (const c of extractCodes(row.message)) codes[c] = (codes[c] || 0) + 1;
              }
              let stored = true;
              for (let i = 0; i < rows.length; i += 500) {
                const { error } = await sb.from(YOUTUBE_CHAT_LOG_TABLE).upsert(rows.slice(i, i + 500), { onConflict: "message_id", ignoreDuplicates: true });
                if (error) { stored = false; break; }
              }
              // 저장에 실패하면 쪽 번호를 안 넘김 → 다음 1분에 같은 글을 다시 받아 저장(겹침은 message_id 가 막음)
              if (stored) await writeSetting(sb, CHAT_PT_PREFIX + broadcastId, `${chatId}|${String(cj?.nextPageToken || "")}`);
            }
          } catch { /* 채팅 실패해도 나머지는 기록 */ }
        }
      }
    } catch { /* 유튜브 실패해도 사이트·순환은 기록 */ }

    const sample: LiveSample = { t, v: viewers, l: likes, s: site, c: chat, k: codes, r: rot };
    await writeSetting(sb, key, JSON.stringify(appendSample(list, sample)));
    // [2026-11-10] 손님 방송 화면 왼쪽 위 「LIVE 시청자수」용 — 지금 숫자 한 줄(작게, 손님이 30초마다 읽음)
    try { await writeSetting(sb, LIVE_VIEWERS_NOW_KEY, JSON.stringify({ bc: broadcastId, v: viewers, s: site, t: new Date(nowMs).toISOString() })); } catch { /* 무시 */ }
    return { ok: true, broadcastId, sample };
  } catch (e) {
    return { ok: false, reason: String((e as Error)?.message ?? e) };
  }
}
