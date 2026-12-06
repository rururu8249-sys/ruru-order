// app/api/live-chat/yt-status — [2026-12-07 01:53 사장님 「유튜브 채팅 가져오기가 되면 유튜브 기본 채팅창은 없애고, 끊기면 자동으로 원래대로」]
//   유튜브 채팅 → 사이트 채팅 넣기가 «지금 돌고 있는지»(최근 90초 안에 받기 성공)만 알려 줌. 누구나 읽기(숫자 하나), 쓰기 없음.
import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/youtube";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const YT_MIRROR_FRESH_MS = 90_000;

export async function GET() {
  try {
    const { data } = await getServiceClient().from("settings").select("value").eq("key", "yt_mirror_alive_ms").maybeSingle();
    const at = Number((data as { value?: string } | null)?.value) || 0;
    return NextResponse.json({ ok: true, alive: at > 0 && Date.now() - at < YT_MIRROR_FRESH_MS, at }, { headers: { "Cache-Control": "public, max-age=10, s-maxage=10" } });
  } catch {
    return NextResponse.json({ ok: false, alive: false, at: 0 }, { headers: { "Cache-Control": "no-store" } });
  }
}
