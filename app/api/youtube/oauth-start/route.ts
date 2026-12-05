import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { YOUTUBE_AUTH_URL, YOUTUBE_OAUTH_SCOPE, getYoutubeClientId, getYoutubeTestClientId } from "@/lib/youtube";

export const runtime = "nodejs";

// 관리자가 이 주소로 접속하면 구글 로그인(봇 계정) 동의 화면으로 보냄.
// access_type=offline + prompt=consent 로 refresh token을 확실히 받는다.
export async function GET(request: NextRequest) {
  const session = await verifyAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ ok: false, error: "관리자 로그인이 필요합니다." }, { status: 401 });
  }

  // [2026-12-05] ?slot=test → 시험용 유튜브 연결(B 계정 키). 채팅 가져오기 전용 — 기존 봇 연결은 그대로.
  const slot = request.nextUrl.searchParams.get("slot") === "test" ? "test" : "main";
  const clientId = slot === "test" ? getYoutubeTestClientId() : getYoutubeClientId();
  if (!clientId) {
    return NextResponse.json({ ok: false, error: slot === "test" ? "YOUTUBE_TEST_CLIENT_ID 환경변수가 없습니다." : "YOUTUBE_CLIENT_ID 환경변수가 없습니다." }, { status: 500 });
  }

  const origin = new URL(request.url).origin;
  const redirectUri = `${origin}/api/youtube/oauth-callback`;
  const state = randomBytes(16).toString("hex");

  const url = new URL(YOUTUBE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  // 시험 연결은 읽기만 하므로 읽기 권한만 요청
  url.searchParams.set("scope", slot === "test" ? "https://www.googleapis.com/auth/youtube.readonly" : YOUTUBE_OAUTH_SCOPE);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent select_account"); // 2026-10-31 계정 고르기 화면 항상 — 봇 계정 바꿀 때 다른 구글 계정 선택 가능
  url.searchParams.set("state", state);

  const res = NextResponse.redirect(url.toString());
  res.cookies.set("ruru_yt_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  res.cookies.set("ruru_yt_oauth_slot", slot, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 600 });
  return res;
}
