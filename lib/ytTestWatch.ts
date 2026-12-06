// lib/ytTestWatch.ts — [2026-12-07 00:44 사장님 「주문서 사이트에서 실제 방송처럼 시험」 · 「관리자만 보이는 시험 방송」]
//   진짜 방송을 켜지 않고, 관리자만 /order?yttest=1 로 들어오면 «가짜 방송»(아래 고정 번호)을 방송 ON 처럼 보여준다.
//   유튜브 영상 = 사장님이 넣은 아무 라이브, 사이트 채팅 = 그 라이브 채팅을 가져온 글(이 고정 번호로만 저장).
//   broadcasts 표에는 아무것도 만들지 않음(손님·정산·목록 무영향). 켜 둔 시간(기본 60분)이 지나면 저절로 꺼짐.
export const YT_TEST_BROADCAST_ID = "7e570000-0000-4000-8000-00000000c0de";
export const YT_TEST_WATCH_KEY = "yt_test_watch";
export type YtTestWatch = { videoUrl: string; until: number };

export function parseYtTestWatch(raw: string | null | undefined): YtTestWatch | null {
  try {
    const j = JSON.parse(String(raw || "null"));
    if (!j || typeof j.videoUrl !== "string" || !j.videoUrl) return null;
    return { videoUrl: j.videoUrl, until: Number(j.until) || 0 };
  } catch { return null; }
}
export function ytTestWatchActive(w: YtTestWatch | null, nowMs = Date.now()): boolean {
  return Boolean(w && w.until > nowMs);
}
