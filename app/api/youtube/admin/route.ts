import { NextRequest, NextResponse } from "next/server";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import {
  getConnectionStatus,
  getServiceClient,
  readSetting,
  parseYoutubeAuthState,
  SETTING_AUTH_STATE,
  getYoutubeDiag,
  saveNotifySettings,
  postLiveChatMessage,
  getYoutubeTestClientId,
  readTestRefreshToken,
  clearTestRefreshToken,
  extractVideoId,
} from "@/lib/youtube";
import { mirrorUnitsToday, YT_MIRROR_ALIVE_KEY, YT_MIRROR_LAST_KEY } from "@/lib/youtubeChatMirror";
import { YT_SCRAPE_ALIVE_KEY, YT_SCRAPE_LAST_KEY, scrapeProbe } from "@/lib/youtubeChatScrape";
import { YT_FALLBACK_A_LAST_KEY } from "@/lib/youtubeChatFallbackA";
import { youtubeUnitsToday } from "@/lib/youtubeQuota";

export const runtime = "nodejs";
export const maxDuration = 30;

// 관리자 전용: 유튜브 알림 상태 조회 / 설정 저장 / 테스트 발송
export async function GET(request: NextRequest) {
  const session = await verifyAdminSessionFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, error: "관리자 로그인이 필요합니다." }, { status: 401 });
  // [2026-12-02] ?state=1 → 저장된 연결 상태만(구글 호출 없음) — 관리자 화면 「연결 끊김」 띠용
  if (request.nextUrl.searchParams.get("state") === "1") {
    const auth = parseYoutubeAuthState(await readSetting(getServiceClient(), SETTING_AUTH_STATE));
    return NextResponse.json({ ok: true, auth }, { headers: { "Cache-Control": "no-store" } });
  }
  // [2026-12-07] ?scrapeTest=<영상 주소나 번호> → 서버에서 채팅 화면 주소 읽기가 되는지 8초 시험(DB 쓰기 0)
  const probe = request.nextUrl.searchParams.get("scrapeTest");
  if (probe) {
    const vid = extractVideoId(probe);
    if (!vid) return NextResponse.json({ ok: false, reason: "영상 주소를 못 읽음" }, { status: 400 });
    return NextResponse.json({ videoId: vid, ...(await scrapeProbe(vid)) }, { headers: { "Cache-Control": "no-store" } });
  }
  // [2026-12-05] ?mirror=1 → 시험용 유튜브 연결(B, 채팅 가져오기) 상태만 — 구글 호출 없음
  if (request.nextUrl.searchParams.get("mirror") === "1") {
    const sb = getServiceClient();
    const t = await readTestRefreshToken(sb);
    let last: unknown = null;
    try { last = JSON.parse((await readSetting(sb, YT_MIRROR_LAST_KEY)) || "null"); } catch { last = null; }
    const fbRaw = await readSetting(sb, YT_FALLBACK_A_LAST_KEY);
    let scrapeLast: unknown = null;
    try { scrapeLast = JSON.parse((await readSetting(sb, YT_SCRAPE_LAST_KEY)) || "null"); } catch { scrapeLast = null; }
    return NextResponse.json({
      ok: true,
      keys: Boolean(getYoutubeTestClientId()),
      connected: Boolean(t.token),
      connectedAt: t.token ? t.updatedAt : "",
      aliveAt: Number(await readSetting(sb, YT_MIRROR_ALIVE_KEY)) || 0,
      unitsToday: await mirrorUnitsToday(sb),
      last,
      scrapeAliveAt: Number(await readSetting(sb, YT_SCRAPE_ALIVE_KEY)) || 0,
      scrapeLast,
      fallbackALast: (() => { try { return JSON.parse(fbRaw || "null"); } catch { return null; } })(),
      aUnitsToday: await youtubeUnitsToday(),
    }, { headers: { "Cache-Control": "no-store" } });
  }
  const status = await getConnectionStatus();
  // [2026-11-09] ?diag=1 → 연결된 구글 계정이 «어느 채널»인지·이 방송을 소유자로 읽히는지(읽기만). 방송 중 제목 바꾸기 가능 여부 확인용.
  if (request.nextUrl.searchParams.get("diag") === "1") {
    const diag = await getYoutubeDiag();
    return NextResponse.json({ ok: true, ...status, diag });
  }
  return NextResponse.json({ ok: true, ...status });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSessionFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, error: "관리자 로그인이 필요합니다." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const action = String(body?.action || "");

  try {
    if (action === "save-settings") {
      await saveNotifySettings({
        notifyEnabled: typeof body?.notifyEnabled === "boolean" ? body.notifyEnabled : undefined,
        messageTemplate: typeof body?.messageTemplate === "string" ? body.messageTemplate : undefined,
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "mirror-disconnect") {
      await clearTestRefreshToken();
      return NextResponse.json({ ok: true });
    }
    if (action === "test") {
      const msg = String(body?.message || "").trim() || "🛒 루루동이 알림 테스트입니다";
      const result = await postLiveChatMessage(msg, { forceEvenIfDisabled: true });
      return NextResponse.json({ ok: result.ok, skipped: result.skipped, reason: result.reason });
    }
    return NextResponse.json({ ok: false, error: "알 수 없는 action" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
