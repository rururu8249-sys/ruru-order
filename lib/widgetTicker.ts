// [2026-12-30 사장님 「흘러가는 공지 — ON/OFF」] 방송 화면(프리즘 작은 배너 위젯 /product-widget?banner=2) 흐르는 공지.
//   settings 한 키(widget_ticker_v1). 표시 전용(돈·주문 무관).
export const WIDGET_TICKER_KEY = "widget_ticker_v1";
export const WIDGET_TICKER_MAX = 120;
/** 같은 관리자 화면의 방송 카드 스위치 ↔ 방송 설정 창이 서로 맞추는 창 이벤트 */
export const WIDGET_TICKER_CHANGED = "ruru-widget-ticker-changed";
export type WidgetTicker = { on: boolean; text: string };
export const WIDGET_TICKER_DEFAULT: WidgetTicker = { on: false, text: "" };

export function normalizeTickerText(raw: unknown): string {
  return Array.from(String(raw ?? "").replace(/\s+/g, " ").trim()).slice(0, WIDGET_TICKER_MAX).join("");
}
export function parseWidgetTicker(raw: unknown): WidgetTicker {
  try {
    const v = (typeof raw === "string" ? JSON.parse(raw) : raw) as { on?: unknown; text?: unknown } | null;
    return { on: v?.on === true, text: normalizeTickerText(v?.text) };
  } catch { return WIDGET_TICKER_DEFAULT; }
}
/** 한 바퀴 도는 시간(초) — 글이 길수록 길게, 읽는 속도는 늘 같게 */
export function tickerSeconds(text: string): number {
  return Math.max(8, Math.round((Array.from(text).length * 21 + 60) / 62));
}
