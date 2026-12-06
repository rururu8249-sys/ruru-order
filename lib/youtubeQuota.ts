// lib/youtubeQuota.ts — 원래 계정 A 의 유튜브 공식 API 호출을 «부르면서 센다»(youtube_api_usage, 유튜브 하루=태평양 자정=한국 오후 5시).
//   ytApiFetch = fetch + 셈. 셈이 실패해도 호출은 그대로(절대 throw 로 막지 않음). 돈·주문 무접촉.
import { getServiceClient } from "@/lib/youtube";
import { pacificDayKey } from "@/lib/youtubeChatMirrorCore";
import { YT_A_PREFIX, ytMethodOf, ytUnitsFromUsage } from "@/lib/youtubeQuotaCore";

export async function bumpYoutubeUsage(method: string, n = 1, nowMs = Date.now()): Promise<void> {
  try {
    const sb = getServiceClient();
    const day = pacificDayKey(nowMs);
    const key = YT_A_PREFIX + method;
    const { data } = await sb.from("youtube_api_usage").select("id,calls").eq("day", day).eq("method", key).limit(1).maybeSingle();
    const row = data as { id?: number; calls?: number } | null;
    if (row && row.id != null) await sb.from("youtube_api_usage").update({ calls: Number(row.calls || 0) + n }).eq("id", row.id);
    else await sb.from("youtube_api_usage").insert({ day, method: key, calls: n });
  } catch { /* 셈 실패는 무시 */ }
}

/** 유튜브 공식 API 부르기 + 점수 셈 */
export async function ytApiFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = ytMethodOf(url, init?.method || "GET");
  try { return await fetch(url, init); } finally { await bumpYoutubeUsage(method); }
}

export async function youtubeUnitsToday(nowMs = Date.now()): Promise<number> {
  try {
    const sb = getServiceClient();
    const { data } = await sb.from("youtube_api_usage").select("method,calls").eq("day", pacificDayKey(nowMs)).like("method", YT_A_PREFIX + "%");
    return ytUnitsFromUsage((data || []) as Array<{ method: string; calls: number }>);
  } catch { return 0; }
}
