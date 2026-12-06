import { NextRequest, NextResponse } from "next/server";
import { extractVideoId, getAccessToken, getServiceClient, readRefreshToken, readSetting, writeSetting } from "@/lib/youtube";
import { mergeDisplayLog, parseDisplayLog, widgetDisplayLogKey } from "@/lib/widgetDisplayLog";
import { ytApiFetch } from "@/lib/youtubeQuota";

// [2026-11-29 03:45 사장님 «다시보기도 위젯 누르면 그때 상품이 똑같이 열려야»]
//   POST = 방송 위젯(OBS)이 «실제로 보여 준 상품이 바뀐 시각» 을 남김(지금 켜진 방송만·최근 10분 안 시각만).
//   GET  = 다시보기 손님 화면이 «유튜브 방송 시작 시각» + 그 기록을 받아 영상 시각의 위젯 상품을 찾음.
//   표시 전용 — 주문·돈 무접촉. 기록이 틀려도 엉뚱한 상품 창이 열릴 뿐(손님 화면은 바뀐 순간 앞뒤는 목록으로).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const vid = /^[A-Za-z0-9_-]{11}$/;
const START_PREFIX = "yt_video_start_v1:";

type Bc = { id: string; status: string | null; youtube_live_url: string | null };

async function readBroadcast(bc: string): Promise<Bc | null> {
  const sb = getServiceClient();
  const { data } = await sb.from("broadcasts").select("id,status,youtube_live_url").eq("id", bc).maybeSingle();
  return (data as Bc | null) ?? null;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null) as { bc?: unknown; entries?: unknown } | null;
    const bc = String(body?.bc ?? "");
    const entries = Array.isArray(body?.entries) ? (body!.entries as unknown[]).slice(0, 200) : [];
    if (!uuid.test(bc) || entries.length === 0) return NextResponse.json({ ok: false }, { status: 400 });
    const row = await readBroadcast(bc);
    if (!row || String(row.status || "").toUpperCase() !== "ON") return NextResponse.json({ ok: false, reason: "not_live" }, { status: 409 });
    const now = Date.now();
    const fresh = entries.filter((e) => Array.isArray(e) && Number(e[0]) > now - 10 * 60_000 && Number(e[0]) < now + 10_000);
    if (fresh.length === 0) return NextResponse.json({ ok: true, n: 0 });
    const sb = getServiceClient();
    const key = widgetDisplayLogKey(bc);
    const merged = mergeDisplayLog(parseDisplayLog(await readSetting(sb, key)), fresh);
    await writeSetting(sb, key, JSON.stringify(merged));
    return NextResponse.json({ ok: true, n: merged.length });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

/** 유튜브가 알려 주는 «방송 실제 시작 시각»(ms). 한 번 받으면 settings 에 기억(영상마다 하나라 안 바뀜). */
async function videoStartMs(videoId: string): Promise<number | null> {
  const sb = getServiceClient();
  const key = `${START_PREFIX}${videoId}`;
  const saved = Number(await readSetting(sb, key));
  if (Number.isFinite(saved) && saved > 1.5e12) return saved;
  const refresh = await readRefreshToken(sb);
  if (!refresh) return null;
  const token = await getAccessToken(refresh);
  const res = await ytApiFetch(`https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}`, { headers: { Authorization: `Bearer ${token}` } });
  const json = (await res.json().catch(() => ({}))) as { items?: { liveStreamingDetails?: { actualStartTime?: string } }[] };
  const ms = Date.parse(String(json?.items?.[0]?.liveStreamingDetails?.actualStartTime || ""));
  if (!Number.isFinite(ms)) return null;
  await writeSetting(sb, key, String(ms));
  return ms;
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>();
export async function GET(request: NextRequest) {
  const bc = request.nextUrl.searchParams.get("bc") || "";
  const v = request.nextUrl.searchParams.get("v") || "";
  if (!uuid.test(bc) || !vid.test(v)) return NextResponse.json({ ok: false }, { status: 400 });
  const ck = `${bc}:${v}`;
  let hit = cache.get(ck);
  if (!hit || Date.now() - hit.at > 30_000) {
    hit = { at: Date.now(), value: (async () => {
      const row = await readBroadcast(bc);
      // 엉뚱한 영상 링크 대비: 이 방송에 연결된 영상일 때만 시작 시각을 알려 줌(아니면 손님 화면은 목록으로)
      if (!row || extractVideoId(String(row.youtube_live_url || "")) !== v) return { start: null, log: [] };
      const sb = getServiceClient();
      const [start, raw] = await Promise.all([videoStartMs(v).catch(() => null), readSetting(sb, widgetDisplayLogKey(bc))]);
      return { start, log: parseDisplayLog(raw) };
    })() };
    cache.set(ck, hit);
    hit.value.catch(() => { if (cache.get(ck) === hit) cache.delete(ck); });
  }
  try {
    const value = await hit.value;
    return NextResponse.json({ ok: true, ...(value as object) }, { headers: { "Cache-Control": "public, s-maxage=20, stale-while-revalidate=40" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
