/**
 * [2026-11-29 사장님] 방송 화면(손님 폰) — 영상 속 상품 위젯 자리를 누르면 그 상품이 열리게.
 *   위젯은 유튜브 영상에 찍힌 그림이라 누를 수 없음 → 사이트가 그 자리에 투명 누름 칸을 깔고 아래에 「상품 보기」 버튼.
 *   위치는 관리자가 방송 화면에서 맞춰 저장(영상 9:16 칸 안 비율 0~1). 방송마다가 아니라 한 벌(프리즘 배치가 같으면 그대로).
 *   settings 한 줄만 씀 — 상품·순환·돈 무접촉.
 */
export const LIVE_WIDGET_HOTSPOT_KEY = "live_widget_hotspot_v1";

export type WidgetHotspot = { x: number; y: number; w: number; h: number };

/** 사장님 11/28 방송 캡처에서 잰 위젯 자리 — «위치 맞추기» 처음 띄울 때만 쓰는 출발점(저장 전엔 손님에게 안 씀). */
export const WIDGET_HOTSPOT_DRAFT: WidgetHotspot = { x: 0.685, y: 0.205, w: 0.225, h: 0.205 };

const MIN = 0.06;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 틀린 값은 null(누름 칸 안 생김). 화면 밖으로 나간 부분은 안으로 당김. */
export function normalizeWidgetHotspot(raw: unknown): WidgetHotspot | null {
  let v = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return null; } }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const nums = [o.x, o.y, o.w, o.h].map(Number);
  if (nums.some(n => !Number.isFinite(n))) return null;
  const w = clamp(nums[2], MIN, 1), h = clamp(nums[3], MIN, 1);
  const x = clamp(nums[0], 0, 1 - w), y = clamp(nums[1], 0, 1 - h);
  const r = (n: number) => Math.round(n * 10000) / 10000;
  return { x: r(x), y: r(y), w: r(w), h: r(h) };
}

export function widgetHotspotValue(rect: WidgetHotspot | null): string {
  const n = rect ? normalizeWidgetHotspot(rect) : null;
  return n ? JSON.stringify(n) : "";
}

/** 누르는 순간 상품이 막 바뀌었거나 품절이면 바로 열지 않고 «소개 중 상품 목록»으로(잘못 누름 방지). */
export function hotspotOpensList(soldOut: boolean, changedAtMs: number, nowMs: number, windowMs = 1500): boolean {
  return soldOut || (changedAtMs > 0 && nowMs - changedAtMs < windowMs);
}
