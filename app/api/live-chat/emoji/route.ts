// app/api/live-chat/emoji/route.ts
// [2026-11-10] 사이트 채팅 이모티콘(손님용) — GET ?kakao_id= → 켜진 이모티콘 목록(그림 주소·이름) + 이 손님이 쓸 수 있는지.
//   목록은 누구나(채팅에 그림을 그려야 하니까), 쓸 수 있는지는 서버가 판정(누적 구매·명단·최고 관리자). 쓰기 없음.
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/youtube";
import { canUseChatEmoji, readEmojiSetting } from "@/lib/liveChatEmojiServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const sb = getServiceClient();
    // [2026-12-07] ?yt=1 → 유튜브 채팅에서 가져온 글의 그림 이모지 표(:이름: → 그림 주소). 누구나 읽기(그림 그리려고), 쓰기 없음
    if (request.nextUrl.searchParams.get("yt") === "1") {
      const { data } = await sb.from("settings").select("value").eq("key", "yt_emoji_map").maybeSingle();
      let map: Record<string, string> = {};
      try { map = JSON.parse(String((data as { value?: string } | null)?.value || "{}")) || {}; } catch { map = {}; }
      // [2026-12-07 16:57] ?nottop=<방송 번호> → 주요 채팅에 안 든 유튜브 글 번호(«주요 채팅»을 고른 화면만 물음)
      const notTopBc = String(request.nextUrl.searchParams.get("nottop") || "").trim();
      if (/^[0-9a-f-]{36}$/i.test(notTopBc)) {
        const { data: nt } = await sb.from("settings").select("value").eq("key", "yt_not_top:" + notTopBc).maybeSingle();
        let ids: string[] = [];
        try { ids = JSON.parse(String((nt as { value?: string } | null)?.value || "[]")) || []; } catch { ids = []; }
        return NextResponse.json({ ok: true, ids: ids.filter((x) => typeof x === "string").slice(-1000) }, { headers: { "Cache-Control": "public, max-age=5, s-maxage=5" } });
      }
      // [2026-12-07 01:35] ?photos=@a,@b → 유튜브 프로필 사진(화면에 나온 닉네임만)
      const wantPhotos = String(request.nextUrl.searchParams.get("photos") || "").split(",").map((x) => x.trim()).filter((x) => x.startsWith("@") && x.length <= 40).slice(0, 200);
      if (wantPhotos.length) {
        const { data: ph } = await sb.from("settings").select("value").eq("key", "yt_photo_map").maybeSingle();
        let pm: Record<string, string> = {};
        try { pm = JSON.parse(String((ph as { value?: string } | null)?.value || "{}")) || {}; } catch { pm = {}; }
        const photos: Record<string, string> = {};
        for (const k of wantPhotos) if (pm[k]) photos[k] = pm[k];
        return NextResponse.json({ ok: true, photos }, { headers: { "Cache-Control": "no-store" } });
      }
      // [2026-12-07] ?picker=1 → 손님 이모티콘 고르기용 유튜브 기본 이모지(순서·그림)
      if (request.nextUrl.searchParams.get("picker") === "1") {
        const { data: pk } = await sb.from("settings").select("value").eq("key", "yt_emoji_picker").maybeSingle();
        let names: string[] = [];
        try { names = JSON.parse(String((pk as { value?: string } | null)?.value || "[]")) || []; } catch { names = []; }
        const picker = names.filter((n) => typeof n === "string" && map[n]).slice(0, 300).map((n) => ({ name: n, url: map[n] }));
        return NextResponse.json({ ok: true, picker }, { headers: { "Cache-Control": "public, max-age=300" } });
      }
      // 화면에 실제로 나온 이름만(?n=:a:,:b:) — 표 전체(수백 개)를 폰에 다 내려보내지 않게
      const want = String(request.nextUrl.searchParams.get("n") || "").split(",").map((x) => x.trim()).filter((x) => /^:[A-Za-z0-9_\-]{1,60}:$/.test(x)).slice(0, 200);
      const picked: Record<string, string> = {};
      for (const k of want) if (map[k]) picked[k] = map[k];
      return NextResponse.json({ ok: true, map: picked }, { headers: { "Cache-Control": "no-store" } });
    }
    const setting = await readEmojiSetting(sb);
    const items = setting.items.filter((e) => e.on).map((e) => ({ id: e.id, name: e.name, url: e.url, on: true, ...(Array.isArray(e.keywords) ? { keywords: e.keywords } : {}) }));
    const kakaoId = String(request.nextUrl.searchParams.get("kakao_id") ?? "").trim().slice(0, 64);
    const canUse = items.length > 0 && kakaoId ? await canUseChatEmoji(sb, kakaoId, setting).catch(() => false) : false;
    return NextResponse.json({ ok: true, items, canUse });
  } catch {
    return NextResponse.json({ ok: false, items: [], canUse: false }, { status: 500 });
  }
}
