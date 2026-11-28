// [2026-11-29] 이벤트 «포인트 지급 대기» 목록 규칙(순수 함수 — 화면·테스트 공용)
type PendingLike = { is_test: boolean; is_reward_done: boolean; custom_gift_name?: string | null; winner_note: string; winner_at: string };

/** 당첨 메모의 「포인트 1,000P」 → 1000. 없으면 0(포인트 선물이 아님). */
export function pointAmountFromNote(note: string): number {
  const m = String(note || "").match(/포인트\s*([\d,]+)\s*P/);
  return m ? Number(m[1].replace(/,/g, "")) || 0 : 0;
}

/** 지급 대기 목록에 들어갈 당첨자: 운영·지급 안 됨·상품 경품 아님·최근 60일.
 *  (당첨 줄엔 포인트 금액이 안 남아 «이벤트 당첨»만 적히는 경우가 대부분 — 금액은 화면에서 정함) */
export function pickPendingWinners<T extends PendingLike>(winners: T[], now = Date.now()): T[] {
  const since = now - 60 * 24 * 60 * 60 * 1000;
  return winners.filter((w) =>
    !w.is_test && !w.is_reward_done && !w.custom_gift_name &&
    new Date(w.winner_at).getTime() >= since);
}

