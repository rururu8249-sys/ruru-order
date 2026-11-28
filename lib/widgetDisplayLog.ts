// lib/widgetDisplayLog.ts
// [2026-11-29 03:45 사장님 «다시보기도 위젯 누르면 그때 상품이 똑같이 열려야»]
//   방송 위젯(OBS)이 실제로 보여 준 상품이 바뀔 때마다 [시각, 상품id, 세부상품]을 남긴다.
//   다시보기 때는 «영상 시각 → 실제 시각(유튜브 방송 시작 시각 + 영상 초)» 으로 그때 위젯 상품을 찾는다.
//   위젯은 알림 동안 상품을 붙잡고, 「소개」로 고정되기도 해서 시계 계산만으로는 못 맞힘 → 실제로 보인 기록을 씀.
//   저장 = settings 한 키(방송마다). 표시 전용 — 주문·돈 무접촉.

export const WIDGET_DISPLAY_LOG_PREFIX = "widget_display_log_v1:";
export const WIDGET_DISPLAY_LOG_MAX = 6000;
/** 상품이 바뀐 순간 앞뒤 이만큼은 «어느 쪽인지 모름» → 목록으로(영상·위젯 시각 차이 대비, 5초 순환이라 2.5초보다 작아야 함). */
export const WIDGET_DISPLAY_GUARD_MS = 1200;
/** 위젯이 그려진 뒤 방송으로 들어가기까지(인코더) — 손님 카드 지연 계산과 같은 값. 첫 실방송 다시보기로 맞춰 볼 것. */
export const WIDGET_DISPLAY_ENCODER_MS = 1000;

/** [시각(ms), 상품id, 세부상품 이름] — 상품id 가 "" 면 «카드 없음» */
export type DisplayEntry = [number, string, string];

export function widgetDisplayLogKey(broadcastId: string): string {
  return `${WIDGET_DISPLAY_LOG_PREFIX}${String(broadcastId || "").trim()}`;
}

function cleanEntry(raw: unknown): DisplayEntry | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const t = Number(raw[0]);
  if (!Number.isFinite(t) || t < 1.5e12 || t > 4e12) return null;
  const p = String(raw[1] ?? "").trim();
  const d = String(raw[2] ?? "").trim();
  if (p.length > 40 || d.length > 120 || /[\u0000-\u001f]/.test(p + d)) return null;
  return [Math.round(t), p, d];
}

export function parseDisplayLog(raw: unknown): DisplayEntry[] {
  let v: unknown = raw;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  const out: DisplayEntry[] = [];
  for (const e of v) { const c = cleanEntry(e); if (c) out.push(c); }
  return out;
}

/** 합치기: 시각순 정렬 → 같은 상품이 이어지면 처음 것만 → 최근 MAX 개. */
export function mergeDisplayLog(existing: DisplayEntry[], incoming: unknown[]): DisplayEntry[] {
  const all = [...existing];
  for (const e of incoming) { const c = cleanEntry(e); if (c) all.push(c); }
  all.sort((a, b) => a[0] - b[0]);
  const out: DisplayEntry[] = [];
  for (const e of all) {
    const last = out[out.length - 1];
    if (last && last[1] === e[1] && last[2] === e[2]) continue;
    if (last && last[0] === e[0]) { out[out.length - 1] = e; continue; }
    out.push(e);
  }
  return out.slice(-WIDGET_DISPLAY_LOG_MAX);
}

/**
 * 실제 시각 atMs 에 위젯에 떠 있던 상품. 모르면 null.
 * - 기록 전·카드 없음 → null
 * - 바뀐 순간 앞뒤 guard 안 → null(엉뚱한 상품을 바로 열지 않게)
 * - 마지막 기록 뒤 너무 오래(maxAfterMs) → null(위젯이 꺼졌을 수 있음)
 */
export function displayAt(log: DisplayEntry[], atMs: number, guardMs = WIDGET_DISPLAY_GUARD_MS, maxAfterMs = 3 * 3600_000): { productId: string; detailName: string } | null {
  if (!Number.isFinite(atMs) || log.length === 0) return null;
  let i = -1;
  for (let k = 0; k < log.length; k++) { if (log[k][0] <= atMs) i = k; else break; }
  if (i < 0) return null;
  const cur = log[i];
  if (!cur[1]) return null;
  if (atMs - cur[0] < guardMs && i > 0) return null;
  const next = log[i + 1];
  if (next && next[0] - atMs < guardMs) return null;
  if (!next && atMs - cur[0] > maxAfterMs) return null;
  return { productId: cur[1], detailName: cur[2] };
}
