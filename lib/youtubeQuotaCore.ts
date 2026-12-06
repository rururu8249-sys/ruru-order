// lib/youtubeQuotaCore.ts — 유튜브 공식 API 점수 셈(순수). 원래 계정 A 기준.
// [2026-12-07 00:09 사장님 「쿼터도 실시간으로 확인 가능하게」] 구글 콘솔 숫자를 바로 받을 길이 없어(다른 권한 필요)
//   우리가 부를 때마다 직접 센다 → 구글 숫자와 거의 같음(실패한 호출도 구글은 셈 → 우리도 셈).
export const YT_DAILY_LIMIT = 10_000;
export const YT_A_PREFIX = "a:";

/** 주소·방식으로 어떤 호출인지 */
export function ytMethodOf(url: string, httpMethod = "GET"): string {
  let path = "";
  try { path = new URL(url).pathname; } catch { path = String(url || ""); }
  const m = path.replace(/^.*\/youtube\/v3\//, "");
  const post = String(httpMethod || "GET").toUpperCase() === "POST";
  if (m.startsWith("liveChat/messages/stream")) return "liveChatMessages.streamList";
  if (m.startsWith("liveChat/messages")) return post ? "liveChatMessages.insert" : "liveChatMessages.list";
  if (m.startsWith("liveBroadcasts")) return post ? "liveBroadcasts.update" : "liveBroadcasts.list";
  if (m.startsWith("videos")) return post ? "videos.update" : "videos.list";
  if (m.startsWith("channels")) return "channels.list";
  if (m.startsWith("search")) return "search.list";
  return (m.split(/[/?]/)[0] || "other") + (post ? ".write" : ".list");
}

/** 호출 1번 점수(공식 표) */
export function ytUnitCost(method: string): number {
  const m = method.replace(/^(a:|test:)/, "");
  if (m === "liveChatMessages.insert") return 20;
  if (m === "liveChatMessages.list" || m === "liveChatMessages.streamList") return 5;
  if (m === "search.list") return 100;
  if (m === "videos.update" || m === "liveBroadcasts.update") return 50;
  return 1;
}

/** 오늘 A 점수 합 — "a:" 줄만 */
export function ytUnitsFromUsage(rows: Array<{ method: string; calls: number }>): number {
  let n = 0;
  for (const r of rows || []) if (String(r.method).startsWith(YT_A_PREFIX)) n += ytUnitCost(r.method) * (Number(r.calls) || 0);
  return n;
}

/** 막혔을 때 A 로 채팅 읽는 간격 — 주문 알림 몫(약 1,500점)은 남겨 둠 */
export function fallbackIntervalMs(unitsToday: number): number {
  const u = Number(unitsToday) || 0;
  if (u < 8_500) return 20_000;
  if (u < 9_500) return 60_000;
  return 0; // 0 = 오늘은 읽기 멈춤(주문 알림만)
}
