// app/api/cron/yt-chat-mirror/route.ts
// [2026-12-05] 유튜브 채팅 → 사이트 채팅. [2026-12-06] 채팅 화면 주소로 읽기가 1순위, 안 되면 시험 연결 B, 그것도 없으면 원래 계정 A 20초. Vercel Cron 이 1분마다 부르고, 함수 안에서 약 52초 동안 밀어주기를 이어 붙인다.
//   시험 연결이 없거나 방송 OFF 면 유튜브를 아예 안 부르고 바로 끝남(한도 0). 호출 검증은 다른 cron 과 같은 방식.
import { NextRequest, NextResponse } from "next/server";
import { runYoutubeChatMirror } from "@/lib/youtubeChatMirror";
import { runYoutubeChatScrape } from "@/lib/youtubeChatScrape";
import { runYoutubeChatFallbackA } from "@/lib/youtubeChatFallbackA";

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
  // [2026-12-06] ① 채팅 화면 주소로 읽기(점수 0, 1~2초) 먼저 → 이번 회차에 한 번도 못 읽으면 ② 시험 연결 B(공식 API)로 남은 시간 동안
  const t0 = Date.now();
  const scrape = await runYoutubeChatScrape(54_000);
  if (scrape.ok || scrape.skipped) return NextResponse.json({ scrape });
  let left = 54_000 - (Date.now() - t0);
  const mirror = left > 15_000 ? await runYoutubeChatMirror(left) : { ok: false, skipped: true, reason: "남은 시간 부족" };
  if (mirror.ok && !mirror.skipped) return NextResponse.json({ scrape, mirror });
  // [2026-12-07] ③ B 가 없으면(사장님 보류) 원래 계정 A 로 20초마다(점수 보며 늦춤·멈춤)
  left = 54_000 - (Date.now() - t0);
  const fallbackA = left > 15_000 ? await runYoutubeChatFallbackA(left) : { ok: false, skipped: true, reason: "남은 시간 부족" };
  return NextResponse.json({ scrape, mirror, fallbackA });
}
