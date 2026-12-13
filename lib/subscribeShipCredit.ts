// lib/subscribeShipCredit.ts
// [2026-12-08 사장님] 구독 «본인 응답» — 같은 방송(쇼핑몰 모드면 같은 날·관리자 합배송 시간) 안에서
//   「안 했어요」로 배송비를 낸 손님이 다음 주문서에서 「구독했어요」를 누르면,
//   앞 주문서에서 낸 배송비만큼 이번 주문서 금액에서 뺀다(이번 주문서 배송비 칸에 −금액).
// 이 파일은 계산만(순수 함수). DB 읽기는 lib/subscribeShipCreditServer.ts, 손님 화면은 서버 미리보기 값만 쓴다.
import { subscribeRemoteCharge } from "./subscribeFreeShip";
import type { ShippingGroup } from "./shippingGroups";
import { submitRowLineTotal } from "./submitRowPrice";

export type ShipCreditSourceRow = {
  order_group_id?: unknown;
  product_id?: unknown;
  kakao_id?: unknown;
  shipping_fee?: unknown;
  adjusted_shipping_fee?: unknown;
  order_manage_status?: unknown;
  is_deleted?: unknown;
  address?: unknown;
  detail_address?: unknown;
  subscribe_free_ship_at?: unknown;
  subscribe_ship_credit_from?: unknown;
};

export type ShipCreditInput = {
  kakaoId: string;
  addressSignature: string;
  /** 구독 무료배송 대상 갈래(관리자 설정) */
  waivableGroups: ShippingGroup[];
  /** 제주·산간 추가금도 빼 주는지(관리자 설정) */
  waiveRemote: boolean;
  /** 구독 손님 제주·산간 배송비 상한(null = 추가분 전부) */
  remoteFee?: number | null;
  /** 갈래별 기본(제주·산간 아닌) 배송비 — 지금 설정값 */
  baseFeeOfGroup: Record<ShippingGroup, number>;
  /** 이미 다른 주문서에서 돌려준 앞 주문서들 */
  creditedSources: Set<string>;
  /** 이번에 내는 주문서(재시도 때 자기 자신 제외) */
  excludeGroupId?: string;
  groupOfProduct: (productId: string) => ShippingGroup;
  addressKey: (address: unknown, detail: unknown) => string;
};

export type ShipCredit = { amount: number; sources: string[]; bySource: Record<string, number> };

const text = (v: unknown) => String(v ?? "").trim();
const fee = (row: ShipCreditSourceRow) => {
  const n = Number(row.adjusted_shipping_fee ?? row.shipping_fee);
  return Number.isFinite(n) ? Math.round(n) : 0;
};

export function isCanceledForShipCredit(status: unknown): boolean {
  return /주문서취소|주문취소|취소|환불|cancel|refund/.test(text(status).toLowerCase());
}

/** 앞 주문서에서 낸 «구독이면 안 냈을» 배송비 합. 앞 주문서가 없거나 이미 돌려줬으면 0. */
export function computeSubscribeShipCredit(rows: ShipCreditSourceRow[], input: ShipCreditInput): ShipCredit {
  if (!input.addressSignature || input.waivableGroups.length === 0) return { amount: 0, sources: [], bySource: {} };
  const waivable = new Set(input.waivableGroups);
  const byGroup = new Map<string, ShipCreditSourceRow[]>();
  for (const row of rows) {
    const gid = text(row.order_group_id);
    if (!gid) continue;
    if (!byGroup.has(gid)) byGroup.set(gid, []);
    byGroup.get(gid)!.push(row);
  }
  let amount = 0;
  const sources: string[] = [];
  const bySource: Record<string, number> = {};
  for (const [gid, groupRows] of byGroup) {
    if (gid === text(input.excludeGroupId)) continue;
    if (input.creditedSources.has(gid)) continue;
    // 이미 구독 무료배송을 받은 주문서·이미 앞 배송비를 돌려받은 주문서는 대상 아님
    if (groupRows.some((r) => text(r.subscribe_free_ship_at) || text(r.subscribe_ship_credit_from))) continue;
    let groupAmount = 0;
    for (const row of groupRows) {
      if (row.is_deleted === true) continue;
      if (isCanceledForShipCredit(row.order_manage_status)) continue;
      const rowKakao = text(row.kakao_id);
      if (rowKakao && rowKakao !== input.kakaoId) continue;
      if (input.addressKey(row.address, row.detail_address) !== input.addressSignature) continue;
      const paid = fee(row);
      if (paid <= 0) continue;
      const group = input.groupOfProduct(text(row.product_id));
      if (!waivable.has(group)) continue;
      const base = Math.max(0, Math.round(Number(input.baseFeeOfGroup[group]) || 0));
      // 구독이었으면 냈을 몫(제주·산간 몫)만 남기고 나머지를 돌려줌 — 손님 화면 applySubscribeWaiver 와 같은 규칙
      groupAmount += paid - subscribeRemoteCharge(paid, base, { waiveRemote: input.waiveRemote, remoteFee: input.remoteFee ?? null });
    }
    if (groupAmount > 0) {
      amount += groupAmount;
      sources.push(gid);
      bySource[gid] = groupAmount;
    }
  }
  return { amount, sources: sources.sort(), bySource };
}

/** 돌려받을 금액을 넣을 줄 — 금액이 가장 큰 줄 하나. 그 줄 금액보다 크게는 안 뺀다(줄 금액이 음수가 되지 않게). */
export function pickShipCreditRow(lineTotals: number[], amount: number): { index: number; applied: number } {
  if (!(amount > 0) || lineTotals.length === 0) return { index: -1, applied: 0 };
  let index = -1;
  let best = 0;
  lineTotals.forEach((v, i) => {
    const n = Math.max(0, Math.round(Number(v) || 0));
    if (n > best) { best = n; index = i; }
  });
  if (index < 0) return { index: -1, applied: 0 };
  return { index, applied: Math.min(Math.round(amount), best) };
}

const numOf = (v: unknown, fallback = 0) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/,/g, "")) : Number(v ?? fallback);
  return Number.isFinite(n) ? n : fallback;
};

/** 주문 제출 줄에서 «돌려받기 요청» 읽기. 요청이 없으면 null, 모양이 틀리면 "invalid". 서버·시험이 같이 쓴다. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readShipCreditRequest(orderRows: any[]): null | "invalid" | { index: number; requested: number } {
  const negativeIndexes: number[] = [];
  orderRows.forEach((row, index) => {
    const ship = numOf(row?.shipping_fee, 0);
    const adjusted = numOf(row?.adjusted_shipping_fee, ship);
    if (ship < 0 || adjusted < 0) negativeIndexes.push(index);
  });
  const requested = Math.max(0, Math.round(numOf(orderRows[0]?.ruru_subscribe_ship_credit, 0)));
  if (negativeIndexes.length === 0 && requested === 0) return null;
  if (negativeIndexes.length !== 1 || requested <= 0) return "invalid";
  const index = negativeIndexes[0];
  const row = orderRows[index];
  const ship = numOf(row?.shipping_fee, 0);
  const adjusted = numOf(row?.adjusted_shipping_fee, ship);
  if (ship !== -requested || adjusted !== -requested) return "invalid";
  const vat = Math.max(0, numOf(row?.vat_amount, 0));
  const rowTotal = numOf(row?.adjusted_total_price ?? row?.total_price, NaN);
  if (rowTotal !== submitRowLineTotal(row) - requested + vat || numOf(row?.total_price, rowTotal) !== rowTotal) return "invalid";
  return { index, requested };
}

/** 서버가 다시 계산한 금액으로 «같은 줄·같은 금액»인지 — 손님 화면 shipCreditPlanFor 와 같은 규칙(배송비 0원 줄 중 금액 큰 줄). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function shipCreditMatches(orderRows: any[], request: { index: number; requested: number }, serverAmount: number): boolean {
  const pick = pickShipCreditRow(
    orderRows.map((r, i) => (i === request.index || numOf(r?.adjusted_shipping_fee ?? r?.shipping_fee, 0) === 0 ? submitRowLineTotal(r) : 0)),
    serverAmount,
  );
  return pick.index === request.index && pick.applied === request.requested;
}
