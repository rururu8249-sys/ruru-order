// app/api/cron/yt-chat-mirror/route.ts
// [2026-12-05] 유튜브 채팅 → 사이트 채팅(시험 연결 B). Vercel Cron 이 1분마다 부르고, 함수 안에서 약 52초 동안 밀어주기를 이어 붙인다.
//   시험 연결이 없거나 방송 OFF 면 유튜브를 아예 안 부르고 바로 끝남(한도 0). 호출 검증은 다른 cron 과 같은 방식.
import { NextRequest, NextResponse } from "next/server";
import { runYoutubeChatMirror } from "@/lib/youtubeChatMirror";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function isVercelCronRequest(request: NextRequest) {
  return (request.headers.get("user-agent") || "").includes("vercel-cron/1.0");
}

export async function GET(request: NextRequest) {
  const secret = (process.env.CRON_SECRET || "").trim();
  const provided = (
    (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") ||
    request.headers.get("x-cron-secret") ||
    request.nextUrl.searchParams.get("secret") ||
    ""
  ).trim();
  if (!isVercelCronRequest(request) && (!secret || provided !== secret)) {
    return NextResponse.json({ ok: false, error: { message: "인증 필요" } }, { status: 401 });
  }
  const r = await runYoutubeChatMirror(52_000);
  return NextResponse.json(r);
}
