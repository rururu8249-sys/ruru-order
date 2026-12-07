import { NextRequest, NextResponse, after } from "next/server";
import { expectedMinimumShipping, hasOverseasBadge, resolveShippingGroup, type ShippingGroup } from "@/lib/shippingGroups";
import { createClient } from "@supabase/supabase-js";

import { assertValidCustomerPointPhone } from "@/lib/customerPoints";
import { registeredProductPriceMode, registeredProductSubmittedPriceValid } from "@/lib/registeredProductPricePolicy";
import { submitRowLineTotal, submitRowUnitPriceForCheck } from "@/lib/submitRowPrice";
import { buildYoutubeOrderAnnouncementMessages } from "@/lib/orderYoutubeAnnouncement";
import { buildCartHoldSnapshotItem, missingCartHoldRows } from "@/lib/cartHoldDetail";
import { koreanPhoneVariants } from "@/lib/order/phone";
import { activeSubscribeWaiverFor } from "@/lib/subscribeFreeShipServer";
import { SHIP_CREDIT_TABLE, loadSubscribeShipCredit } from "@/lib/subscribeShipCreditServer";
import { readShipCreditRequest, shipCreditMatches } from "@/lib/subscribeShipCredit";
import { COMBINE_SHIPPING_SETTING_KEYS, getKoreaTodayCombineWindow, isCombineShippingActiveNow, parseCombineShippingSettings } from "@/lib/admin-v2/combineShipping";
import { shippingAddressKey } from "@/lib/shippingAddressKey";
import {
  canonicalCustomerDetailProductName,
  customerDetailInputEnabled,
} from "@/lib/customerDetailProductName";
import {
  parseOrderBankRoutingResult,
  sanitizeOrderRowsForBankRouting,
} from "@/lib/orderBankAccount";
import {
  ORDER_PURCHASE_CONSENT_KEYS,
  assertOrderPurchaseConsent,
  orderNeedsPurchaseConsent,
  parseOrderPurchaseConsentSettings,
} from "@/lib/orderPurchaseConsent";
import { purchaseLimitProductSelect } from "@/lib/orderSchemaQueries";
import { readAutomationRequest, AutomationError } from "@/lib/liveAutomationAuth";
import { CustomerOrderReplayError, readCustomerOrderReplay } from "@/lib/customerOrderReplay";

// [2026-11-06] 주문 알림 채팅을 20초 묶어 올리느라 응답 뒤 작업(after)이 길어짐 — 응답 속도와는 무관.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

type AnyRow = Record<string, any>;

type OrderSubmitPayload = {
  orderRows?: AnyRow[];
  point_use_amount?: number;
  pointUseAmount?: number;
  customer_phone?: string;
  customerPhone?: string;
  youtube_nickname?: string;
  youtubeNickname?: string;
  customer_name?: string;
  customerName?: string;
  recipient_name?: string;
  recipient_phone?: string;
  // [2026-08-11 담기 선착순] 본인 선점 식별용 세션키 (없으면 전화번호 기준 — 구버전 호환)
  cart_session_key?: string;
  cartSessionKey?: string;
  kakao_id?: string;
  purchase_consent_accepted?: boolean;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

function getSupabaseOrderSubmitClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE ||
    "";

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase 환경변수가 설정되지 않았습니다.");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function toWon(value: unknown): number {
  const amount = Math.floor(Number(value || 0));

  if (!Number.isFinite(amount) || amount < 0) {
    return 0;
  }

  return amount;
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

// [3단 옵션] 재고 키에 "세부상품 / 색상"으로 합쳐 저장한다(app/order/page.tsx ORDER_AXIS_JOIN 과 반드시 동일).
const SUBMIT_AXIS_JOIN = " / ";

function firstOrderValue(orderRows: AnyRow[], key: string): unknown {
  return orderRows[0]?.[key];
}

const submitNumberValue = (value: unknown, fallback = 0) => {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value.replace(/,/g, ""))
        : Number(value ?? fallback);

  return Number.isFinite(numeric) ? numeric : fallback;
};

const readSubmitSettingNumber = async (
  supabase: any,
  key: string,
  fallback: number,
) => {
  const { data, error } = await supabase
    .from("settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();

  if (error) return fallback;

  return submitNumberValue(data?.value, fallback);
};

const normalizeOrderRowsForSubmitSettings = async (
  supabase: any,
  orderRows: AnyRow[],
) => {
  const defaultShippingFee = Math.max(
    0,
    await readSubmitSettingNumber(supabase, "default_shipping_fee", 4000),
  );
  const remoteAreaShippingFee = Math.max(
    0,
    await readSubmitSettingNumber(supabase, "remote_area_shipping_fee", 6000),
  );

  if (defaultShippingFee !== 0 || remoteAreaShippingFee !== 0) {
    return {
      orderRows,
      defaultShippingFee,
      remoteAreaShippingFee,
      normalizedCount: 0,
    };
  }

  let normalizedCount = 0;

  const normalizedRows = orderRows.map((row) => {
    const shippingFee = submitNumberValue(row?.shipping_fee, 0);
    const adjustedShippingFee = submitNumberValue(row?.adjusted_shipping_fee, shippingFee);

    if (shippingFee <= 0 && adjustedShippingFee <= 0) return row;

    normalizedCount += 1;

    // [2026-09-20 위험분석 A] adjusted_product_price 는 «줄 합계»(단가×수량)다 — 예전엔 여기에 수량을 한 번 더 곱해
    //   수량 2개 줄이 2배로 부풀었다(배송비 0원 설정일 때만 도는 경로라 아직 사고는 없었음). 줄 합계를 그대로 쓴다.
    const productAmount = submitRowLineTotal(row);
    const paymentMethod = String(row?.payment_method || "");
    const customerCardRate = submitNumberValue(row?.customer_card_extra_rate_applied, 0);
    const actualCardRate = submitNumberValue(row?.actual_card_fee_rate_applied, 0);
    const cardExtra = paymentMethod === "카드결제"
      ? Math.round(productAmount * (customerCardRate / 100))
      : 0;
    const actualCardFee = paymentMethod === "카드결제"
      ? Math.round(productAmount * (actualCardRate / 100))
      : 0;
    const nextTotal = productAmount + cardExtra;

    const nextRow: AnyRow = {
      ...row,
      shipping_fee: 0,
      adjusted_shipping_fee: 0,
      original_shipping_fee: row?.original_shipping_fee ?? shippingFee,
      vat_amount: cardExtra,
      total_price: nextTotal,
      adjusted_total_price: nextTotal,
      final_amount: nextTotal,
    };

    if ("final_shipping_fee" in row) {
      nextRow.final_shipping_fee = 0;
    }

    if ("actual_card_fee_amount" in row) {
      nextRow.actual_card_fee_amount = actualCardFee;
    }

    if ("point_original_amount" in row && submitNumberValue(row?.point_used_amount, 0) <= 0) {
      nextRow.point_original_amount = nextTotal;
    }

    if ("combine_shipping_memo" in row) {
      nextRow.combine_shipping_memo = row?.combine_shipping_memo || "배송비 0원 설정 서버 보정";
    }

    return nextRow;
  });

  return {
    orderRows: normalizedRows,
    defaultShippingFee,
    remoteAreaShippingFee,
    normalizedCount,
  };
};

// [2026-08-11] "직접입력" 서버 강제 검증.
//   설정(settings.direct_input_enabled)이 false 인데 등록상품이 아닌 항목(product_id 없음)이 오면 거부한다.
//   왜 필요한가: 이 설정은 그동안 손님 화면의 버튼을 숨기는 "표시 전용"이라, 아래 경로로는 그대로 접수됐다.
//     ① DB가 느려 손님 화면이 설정을 못 읽으면 기본 ON 으로 동작 (8/10 23:25 장애 때 실제 발생)
//     ② 임시주문서(localStorage)에 직접입력 항목이 담긴 채 나중에 제출
//     ③ 설정을 끄기 전에 열어둔 탭은 계속 예전(ON) 상태
//   ⚠️ 설정 조회가 실패하면 반드시 "허용"으로 통과시킨다 — DB 일시 오류로 주문 전체가 막히는 사고 방지.
//   ⚠️ 돈/재고/포인트 RPC는 일절 건드리지 않고, 주문 RPC 호출 전에 차단만 한다.
async function assertDirectInputAllowed(supabase: any, orderRows: AnyRow[]): Promise<void> {
  // 등록상품이 아닌(=직접입력) 항목이 하나라도 있는지 먼저 본다. 없으면 설정 조회조차 안 한다.
  const directRows = orderRows.filter((row) => {
    const pid = text(row?.product_id);
    return !pid || !/^[0-9]+$/.test(pid);
  });
  if (directRows.length === 0) return;

  const { data, error } = await supabase
    .from("settings")
    .select("key, value")
    .eq("key", "direct_input_enabled")
    .maybeSingle();

  if (error) {
    console.warn("직접입력 검증: 설정 조회 실패(주문은 진행):", error?.message);
    return; // 조회 실패 → 허용(주문을 막지 않는다)
  }

  const raw = String((data as AnyRow | null)?.value ?? "").trim().toLowerCase();
  if (raw !== "false") return; // 설정이 없거나 true → 기존과 동일하게 허용

  const names = directRows
    .map((row) => text(row?.product_name))
    .filter(Boolean)
    .slice(0, 3)
    .join(", ");

  throw new Error(
    `지금은 상품을 직접 입력해서 주문할 수 없어요.${names ? `\n(${names})` : ""}\n상품 목록에서 선택해 주세요.`,
  );
}

// [2026-08-11] 등록상품 "금액 후려치기" 서버 강제 검증.
//   왜 필요한가: 주문 저장 RPC(inventory_auto_deduct_rpc.sql 443~448행)는 금액을 손님이 보낸 값 그대로 쓴다.
//   products.price 를 조회하지 않으므로, 55,000원 상품을 1,000원으로 제출해도 그대로 접수되고 재고는 정상 차감된다.
//   게다가 final_amount 가 1,000원이 되어 Bankda 자동입금확인이 1,000원 입금을 "정상"으로 매칭해 출고까지 간다.
//   ⚠️ 설계 원칙 — "정상 주문을 잘못 막는 것"이 더 큰 사고다. 그래서:
//     ① 카탈로그 가격의 절반(MIN_PRICE_RATIO) 미만만 거부. 높은 금액은 통과.
//        왜 "절반"인가: 실제 운영 주문 2,255건을 이 규칙으로 되돌려본 결과, 카탈로그보다 낮은 주문은
//        전부 사장님이 관리자에서 금액을 고친 건(0원 선물·특가·랜덤박스)이었고 최저 비율은 50.8%였다.
//        "카탈로그보다 1원이라도 낮으면 차단"으로 하면 방송 중 가격을 올리는 순간 이미 담아둔 손님이
//        전부 막혀 더 큰 사고가 난다. 절반 기준이면 정상 운영은 절대 안 막히고 1원·1,000원 후려치기만 잡힌다.
//     ② 기대가격이 0이면 검증하지 않음 → 「가격 비움=손님 직접입력」 상품·무료나눔 기존 동작 유지.
//     ③ 조회 실패 시 무조건 통과 → DB 일시 오류로 주문 전체가 막히는 사고 방지.
//     ④ 직접입력(product_id 없음)은 대상 아님 → 기존 정책 유지(차단은 assertDirectInputAllowed 담당).
//     ⑤ 삭제된 상품도 products 행은 남으므로 통과 → 임시주문서에 옛 상품이 남은 손님 보호.
//   ⚠️ 돈/재고/포인트 RPC는 일절 건드리지 않고, 주문 RPC 호출 전에 차단만 한다.
function readSubmitNoteObject(value: unknown): AnyRow | null {
  if (!value) return null;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? (parsed as AnyRow) : null;
    } catch {
      return null;
    }
  }
  return typeof value === "object" ? (value as AnyRow) : null;
}

// 조합형 추가금. 손님 화면 comboPlusOfOrderProduct(app/order/page.tsx 932행)와 동일 규칙:
//   ① color 값과 정확히 일치하는 키 우선  ② [3단] "세부상품 / 색상" 이면 앞부분(세부상품)으로 조회
// 못 찾으면 0 → 기대가격이 낮아져 "통과" 방향으로만 틀린다(정상 주문을 막지 않음).
function submitComboSurcharge(productNote: unknown, color: string): number {
  const note = readSubmitNoteObject(productNote);
  if (!note || note.combo_mode !== true) return 0;
  const pricingRaw = note.option_pricing;
  if (!pricingRaw || typeof pricingRaw !== "object" || Array.isArray(pricingRaw)) return 0;
  const pricing: Record<string, number> = {};
  for (const key of Object.keys(pricingRaw as AnyRow)) {
    pricing[String(key).trim()] = Math.max(0, Math.floor(Number((pricingRaw as AnyRow)[key]) || 0));
  }
  const key = String(color ?? "").trim();
  if (Object.prototype.hasOwnProperty.call(pricing, key)) return pricing[key];
  const at = key.indexOf(SUBMIT_AXIS_JOIN);
  if (at >= 0) {
    const detailKey = key.slice(0, at).trim();
    return Math.max(0, Math.floor(Number(pricing[detailKey] || 0)));
  }
  return 0;
}

const MIN_PRICE_RATIO = 0.5; // 카탈로그 가격 대비 허용 하한(0.5 = 절반). 실측 근거는 위 주석 참고.

async function assertRegisteredProductPrices(
  supabase: any,
  orderRows: AnyRow[],
): Promise<Map<string, AnyRow>> {
  const catalog = new Map<string, AnyRow>();

  const targets = orderRows
    .map((row) => ({ row, pid: text(row?.product_id) }))
    .filter((t) => t.pid && /^[0-9]+$/.test(t.pid));
  if (targets.length === 0) return catalog;

  const ids = Array.from(new Set(targets.map((t) => Number(t.pid))));

  const { data, error } = await supabase
    .from("products")
    .select("id, product_name, price, product_note, shipping_type, combine_shipping, badge_type, badge_types")
    .in("id", ids);

  if (error) {
    // Price and shipping validation require authoritative catalog data.
    // A failed read is not an empty catalog and must never authorize submission.
    throw new Error("상품 정보를 확인할 수 없어요. 잠시 후 다시 주문해 주세요.");
  }

  for (const item of (data || []) as AnyRow[]) catalog.set(String(item?.id), item);

  // 연결은 표시 이름만 바꾼다. 가격·재고·배송 정책은 원본 상품 ID의 행을 유지한다.
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100);
    for (let start = 0; ; start += 1000) {
      const { data: links, error: linkError } = await supabase
        .from("product_brand_links")
        .select("source_id, detail_name")
        .in("source_id", batch)
        .order("source_id", { ascending: true })
        .range(start, start + 999);
      if (linkError) throw new Error("상품 연결 정보를 확인할 수 없어요. 잠시 후 다시 주문해 주세요.");
      for (const link of (links || []) as AnyRow[]) {
        const id = String(link?.source_id);
        const original = catalog.get(id);
        const name = text(link?.detail_name);
        if (original && name) catalog.set(id, { ...original, product_name: name });
      }
      if ((links || []).length < 1000) break;
    }
  }

  for (const t of targets) {
    const product = catalog.get(t.pid);

    // 상품 행 자체가 없다 = 목록에 없는 번호를 직접 만들어 보낸 요청(정상 손님은 절대 발생 안 함)
    if (!product) {
      throw new Error(
        `주문하신 상품을 찾을 수 없어요.${text(t.row?.product_name) ? `\n(${text(t.row?.product_name)})` : ""}\n페이지를 새로고침한 뒤 상품 목록에서 다시 담아주세요.`,
      );
    }

    if (customerDetailInputEnabled(product?.product_note)) {
      const baseName = text(product?.product_name);
      const canonicalName = canonicalCustomerDetailProductName(baseName, t.row?.product_name);
      if (!canonicalName) {
        throw new Error(`${baseName || "상품"} 세부상품명을 입력해 주세요.`);
      }
      // 고객 자유입력은 주문표시용 product_name에만 합성한다.
      // product_id/color/size는 그대로 두므로 가격·재고·구매제한·선점 로직은 기존 경로를 그대로 사용한다.
      t.row.product_name = canonicalName;
    }

    const basePrice = Math.max(0, Math.floor(Number(product?.price) || 0));
    const surcharge = submitComboSurcharge(product?.product_note, text(t.row?.color));
    const expected = basePrice + surcharge;
    // [2026-09-20 위험분석 B] 예전엔 adjusted_product_price(줄 합계)를 단가 하한과 비교해 수량이 많을수록 검증이 느슨했다.
    //   → 줄 합계÷수량 과 보낸 단가 중 작은 쪽을 단가로 검증(정상 주문은 둘이 같다 → 막히는 정상 주문 없음).
    const unitPrice = submitRowUnitPriceForCheck(t.row);
    const note = readSubmitNoteObject(product?.product_note);
    const priceMode = registeredProductPriceMode(expected, note?.free_product === true);

    if (!registeredProductSubmittedPriceValid(priceMode, unitPrice, expected, MIN_PRICE_RATIO)) {
      const pname = text(product?.product_name) || text(t.row?.product_name) || "상품";
      if (priceMode === "free") throw new Error(`${pname}은(는) 무료나눔 상품이에요. 페이지를 새로고침한 뒤 다시 담아주세요.`);
      if (priceMode === "direct") throw new Error(`${pname} 상품 금액을 1원 이상 입력해 주세요.`);
      const minAllowed = Math.floor(expected * MIN_PRICE_RATIO);
      console.warn(
        `상품 금액 검증 차단: product_id=${t.pid} ${pname} 낸금액=${unitPrice} 카탈로그=${expected} 하한=${minAllowed}`,
      );
      throw new Error(
        `${pname} 금액이 맞지 않아요.\n상품 가격이 바뀌었을 수 있어요. 페이지를 새로고침한 뒤 다시 담아주세요.`,
      );
    }
  }

  return catalog; // 배송비 검증에서 배송그룹(일반/업체) 판정에 그대로 재사용 → 추가 조회 0회
}

async function assertCurrentOrderPurchaseConsent(
  supabase: any,
  orderRows: AnyRow[],
  catalog: Map<string, AnyRow>,
  accepted: boolean,
): Promise<void> {
  const { data, error } = await supabase
    .from("settings")
    .select("key,value")
    .in("key", [...ORDER_PURCHASE_CONSENT_KEYS]);

  if (error) {
    console.warn("구매동의 설정 조회 실패: 안전 기본값(해외배송 자동) 적용", error.message);
  }
  const config = parseOrderPurchaseConsentSettings(error ? [] : (data || []));
  const required = orderNeedsPurchaseConsent(config.mode, orderRows, catalog);
  assertOrderPurchaseConsent(required, accepted);
}

// [2026-08-11] 배송비 안 내고 주문 넣는 것 차단.
//   주문 저장 RPC는 shipping_fee 도 손님이 보낸 값을 그대로 쓴다 → 0원으로 보내면 배송비를 안 낸다.
//   업체배송(vendor)과 일반배송(normal)은 그룹이 달라 각각 배송비가 붙는다 → 그룹 수만큼 받아야 한다.
//   ⚠️ 합배송(같은 주소로 이미 주문한 손님은 배송비 0원)이 정상이라 "0원 = 무조건 차단"으로 하면
//      재구매 손님이 전부 막히는 더 큰 사고가 난다. 그래서 합배송이 성립할 수 없는 경우만 막는다:
//      "같은 전화번호 + 같은 주소로 된 최근 90일 유효 주문이 하나도 없는데 배송비를 안 냈다" → 거부.
//   ⚠️ 합배송 판정(방송 단위/관리자 시간창/업체배송 그룹)은 서버에서 재현하지 않는다.
//      재현하다 틀리면 정상 주문이 막힌다. 대신 "이전 주문이 있으면 무조건 통과"로 관대하게 간다.
//      (실제 합배송 창은 그날·방송 단위라 90일은 매우 넉넉한 상한이다.)
//   ⚠️ 돈/재고/포인트 RPC는 일절 건드리지 않고, 주문 RPC 호출 전에 차단만 한다.

// 주소 비교 규칙 — [2026-09-22] 손님 화면과 같은 함수(lib/shippingAddressKey.ts)를 쓴다.
//   예전에는 같은 로직이 양쪽에 복사돼 있어 한쪽만 고치면 사고가 났다.

// 취소/환불 판정 — 손님 화면 isCanceledOrderForCombineShipping(1426행)과 동일 정규식.
function isCanceledForSubmitShipping(status: unknown): boolean {
  return /주문서취소|주문취소|취소|환불|cancel|refund/.test(String(status || "").trim().toLowerCase());
}

// 배송그룹 판정 — 손님 화면 resolveShippingGroupFromValue(app/order/page.tsx 173행)와 동일 규칙.
//   상품 정보(products)가 있으면 그걸 기준으로 본다. 손님이 보낸 shipping_type 을 위조해
//   "업체배송 아님"으로 속여 배송비 한 그룹분을 빼는 걸 막기 위함.
// [2026-10-22] 일반·업체1·업체2 세 갈래 — 손님 화면과 같은 lib/shippingGroups 함수 하나.
// [2026-10-29] 해외배송비(설정 > 0)를 따로 받을 때는 해외배송 배지 상품을 해외배송 갈래로 — 배지는 products(서버 값)로만 본다.
function resolveSubmitShippingGroup(value: unknown, overseasFeeOn = false): ShippingGroup {
  return resolveShippingGroup(value, overseasFeeOn && hasOverseasBadge(value));
}

// ───────── [2026-12-08] 구독 «본인 응답» 앞 주문서 배송비 돌려받기 ─────────
//   손님 화면: 금액이 가장 큰 상품 줄 하나의 배송비 칸에 −금액(줄 금액 = 상품 + (−금액) + 카드추가).
//   서버: loadSubscribeShipCredit 로 다시 계산 → 줄 위치·금액이 «정확히 같을 때만» 통과. 다르면 막고 새로고침 안내.
//   돌려준 기록(subscribe_ship_credits, 앞 주문서 기본키)은 주문 저장 «전에» 잡아 두 주문서가 같은 배송비를 동시에 못 가져가게 하고,
//   주문 저장이 실패하면 지운다. 표가 없으면(SQL 실행 전) 계산이 0원이라 −금액 주문서는 막힌다(배송비는 그대로 받는 쪽).
type SubscribeShipCreditPlan = { groupId: string; kakaoId: string; applied: number; bySource: Record<string, number>; sources: string[]; reserved: boolean } | null;
const SHIP_CREDIT_STALE = "배송비가 바뀌었어요. 새로고침 후 다시 제출해 주세요.";

async function verifySubscribeShipCredit(
  supabase: any,
  orderRows: AnyRow[],
  ctx: { kakaoId: string; phone: string; automation: boolean; promoClaimed: boolean },
): Promise<SubscribeShipCreditPlan> {
  const request = readShipCreditRequest(orderRows);
  if (request === null) return null;
  if (request === "invalid" || ctx.automation || !ctx.kakaoId || !ctx.promoClaimed) throw new Error(SHIP_CREDIT_STALE);
  const groupId = text(firstOrderValue(orderRows, "order_group_id"));
  if (!groupId) throw new Error(SHIP_CREDIT_STALE);
  const credit = await loadSubscribeShipCredit(supabase, {
    kakaoId: ctx.kakaoId,
    phone: ctx.phone,
    address: text(firstOrderValue(orderRows, "address")),
    detailAddress: text(firstOrderValue(orderRows, "detail_address")),
    excludeGroupId: groupId,
  });
  if (!shipCreditMatches(orderRows, request, credit.amount)) throw new Error(SHIP_CREDIT_STALE);
  return { groupId, kakaoId: ctx.kakaoId, applied: request.requested, bySource: credit.bySource, sources: credit.sources, reserved: false };
}

async function reserveSubscribeShipCredit(supabase: any, plan: SubscribeShipCreditPlan): Promise<void> {
  if (!plan) return;
  const { error } = await supabase.from(SHIP_CREDIT_TABLE).insert(plan.sources.map((source) => ({
    source_order_group_id: source,
    credited_order_group_id: plan.groupId,
    kakao_id: plan.kakaoId,
    amount: Math.max(1, Math.round(plan.bySource[source] || 0)),
  })));
  if (error) {
    // 같은 주문서를 다시 보낸 경우(이미 이 주문서 앞으로 잡혀 있음)는 통과 — 지우지 않는다(reserved=false).
    const { data: held, error: heldError } = await supabase.from(SHIP_CREDIT_TABLE)
      .select("source_order_group_id, credited_order_group_id").in("source_order_group_id", plan.sources);
    const mine = !heldError && Array.isArray(held) && held.length === plan.sources.length
      && held.every((r: any) => String(r?.credited_order_group_id || "") === plan.groupId);
    if (!mine) throw new Error(SHIP_CREDIT_STALE); // 다른 주문서가 먼저 돌려받음(기본키 충돌) 등
    return;
  }
  plan.reserved = true;
}

async function releaseSubscribeShipCredit(supabase: any, plan: SubscribeShipCreditPlan): Promise<void> {
  if (!plan?.reserved) return;
  const { error } = await supabase.from(SHIP_CREDIT_TABLE).delete().eq("credited_order_group_id", plan.groupId);
  if (error) console.warn("구독 배송비 돌려받기 기록 되돌리기 실패:", error.message);
  else plan.reserved = false;
}

async function markSubscribeShipCredit(supabase: any, plan: SubscribeShipCreditPlan): Promise<void> {
  if (!plan) return;
  // 관리자 화면 표시용 칸만(금액·상태 무변경). 실패해도 주문은 정상.
  const { error } = await supabase.from("orders")
    .update({ subscribe_ship_credit_amount: plan.applied, subscribe_ship_credit_from: plan.sources.join(",") })
    .eq("order_group_id", plan.groupId);
  if (error) console.warn("구독 배송비 돌려받기 표시 실패(주문은 정상):", error.message);
  if (plan.sources.length) {
    const { error: sourceError } = await supabase.from("orders")
      .update({ subscribe_ship_credited_to: plan.groupId })
      .in("order_group_id", plan.sources);
    if (sourceError) console.warn("앞 주문서 돌려줌 표시 실패(주문은 정상):", sourceError.message);
  }
}

async function assertShippingFeeNotSkipped(
  supabase: any,
  orderRows: AnyRow[],
  phone: string,
  catalog: Map<string, AnyRow>,
  kakaoId = "",
): Promise<void> {
  // 배송비를 물릴 대상이 있는지 — 손님 화면 getChargeableShippingItems(1420행)와 동일 기준
  const chargeable = orderRows.filter(
    (row) =>
      text(row?.product_name) &&
      submitNumberValue(row?.qty, 0) > 0 &&
      submitNumberValue(row?.product_price, 0) > 0,
  );
  if (chargeable.length === 0) return; // 무료나눔·0원만 담긴 주문 → 원래 배송비 0원

  const baseShippingFee = Math.max(
    0,
    await readSubmitSettingNumber(supabase, "default_shipping_fee", 4000),
  );
  // [2026-10-22] 업체배송비(업체1·업체2 각각) — 기본 배송비를 0원(무료배송)으로 해도 업체 상품엔 이 금액.
  const vendorShippingFee = Math.max(
    0,
    await readSubmitSettingNumber(supabase, "vendor_shipping_fee", 4000),
  );
  // [2026-10-29] 해외배송비 — 0원(기본)이면 해외배송 갈래 없음(예전 그대로).
  const overseasShippingFee = Math.max(
    0,
    await readSubmitSettingNumber(supabase, "overseas_shipping_fee", 0),
  );

  const paidShipping = orderRows.reduce((sum, row) => {
    const fee = submitNumberValue(row?.adjusted_shipping_fee ?? row?.shipping_fee, 0);
    return sum + Math.max(0, fee);
  }, 0);

  // 배송그룹(일반/업체)은 각각 배송비가 붙는다. 상품 정보 우선, 없으면(직접입력) 행 값으로 폴백.
  const groups = new Set<ShippingGroup>();
  for (const row of chargeable) {
    const pid = text(row?.product_id);
    const product = pid ? catalog.get(pid) : undefined;
    // 해외배송 배지는 상품 정보(products)가 있을 때만 인정 — 직접입력 줄은 예전 규칙
    groups.add(product ? resolveSubmitShippingGroup(product, overseasShippingFee > 0) : resolveSubmitShippingGroup(row));
  }
  // 갈래마다 1번씩: 일반=기본 배송비, 업체1·업체2=업체배송비(제주·산간 가산은 손님 화면만 — 서버는 최소액만 본다)
  const expectedShipping = expectedMinimumShipping(groups, {
    normalFee: baseShippingFee, normalRemoteFee: baseShippingFee,
    vendorFee: vendorShippingFee, vendorRemoteFee: vendorShippingFee,
    overseasFee: overseasShippingFee,
  });
  if (expectedShipping <= 0) return; // 이 주문서 갈래가 모두 무료(예: 일반만 담고 기본 배송비 0원) → 검증 안 함

  console.warn(`배송비 검증 시작: phone=${String(phone || "").replace(/[^0-9]/g, "").slice(-4)} 낸=${paidShipping} 필요=${expectedShipping} 대상줄=${chargeable.length}/${orderRows.length} 기본=${baseShippingFee}`);

  // 합배송이면 한 그룹분이 빠질 수 있으므로, 여기서는 "전액 냈으면 바로 통과"만 본다.
  //   (정상 주문 대부분이 여기서 끝 → 이전 주문 조회 0회 = 방송 중 DB 부하 증가 없음)
  if (paidShipping >= expectedShipping) return;

  // [2026-11-01] 구독 인증 무료배송 — 사장님이 켠 시간 + 이 카카오 계정 인증됨이면, 고른 갈래는 최소 배송비에서 뺀다.
  //   (제주·산간 추가금은 원래 서버 최소액에 안 들어가므로 여기선 갈래만 0원으로.) 못 읽으면 null → 예전 검사 그대로.
  const subscribeWaiver = orderRows[0]?.ruru_subscribe_waiver_requested === true
    ? await activeSubscribeWaiverFor(supabase, kakaoId)
    : null;
  if (subscribeWaiver) {
    const waived = new Set(subscribeWaiver.groups);
    const expectedAfterWaiver = expectedMinimumShipping(
      Array.from(groups).filter((g) => !waived.has(g)),
      {
        normalFee: baseShippingFee, normalRemoteFee: baseShippingFee,
        vendorFee: vendorShippingFee, vendorRemoteFee: vendorShippingFee,
        overseasFee: overseasShippingFee,
      },
    );
    console.warn(`배송비 검증: 구독 인증 무료배송 적용 필요=${expectedAfterWaiver} 낸=${paidShipping}`);
    if (paidShipping >= expectedAfterWaiver) return;
  }

  // 여기까지 왔다 = 배송비를 안 냈거나 모자람. 합배송이 성립할 수 있는지만 본다.
  const signature = shippingAddressKey(
    firstOrderValue(orderRows, "address"),
    firstOrderValue(orderRows, "detail_address"),
  );

  // ⚠️ 기간 제한을 두지 않는다.
  //   처음엔 90일로 잡았다가 허점을 찾음: 관리자 합배송 시간설정(combine_shipping_start_at/end_at)은
  //   상한이 없어서 사장님이 90일보다 긴 구간으로 잡을 수 있다(lib/admin-v2/combineShipping.ts).
  //   그러면 손님 화면은 합배송으로 0원을 보내는데 서버는 이전 주문을 못 찾아 "정상 주문을 막는" 사고가 난다.
  //   기간을 아예 안 보면 그 사고가 원천적으로 사라지고, 그래도 막아야 할 것은 그대로 막힌다:
  //   "이 주소로 주문이 처음인 손님"은 손님 화면이 배송비를 100% 부과하므로(1448~1450행) 0원일 수가 없다.
  // orders.customer_phone 은 하이픈 있는 값과 없는 값이 섞여 저장돼 있어 둘 다로 조회한다
  //   (손님 화면 checkAlreadyPaidShippingGroups 2404행과 동일).
  // [2026-08-31] 예전 식은 010(11자리) 기준으로만 하이픈을 만들어
  //   10자리(0264906376→026-4906-376)·9자리 번호가 틀린 형태가 됐다.
  //   → 이전 주문을 못 찾아 합배송 손님이 "배송비가 빠져 있어요"로 부당하게 막혔다.
  //   koreanPhoneVariants 는 숫자/옛 하이픈/새 하이픈을 모두 만든다(같은 번호의 표기들뿐이라 안전).
  const digits = phone.replace(/[^0-9]/g, "").slice(0, 11);
  const phoneValues = Array.from(new Set([phone, ...koreanPhoneVariants(digits)].filter(Boolean)));

  // [2026-09-05 정체성 통일 · 사장님 확정] 회원의 정체성 = 카카오ID. 전화번호는 폴백일 뿐이다.
  //   카카오 로그인 손님: kakao_id 가 같은 주문만 "내 주문". 전화번호는 kakao_id 가 안 찍힌 옛 주문을 찾을 때만 쓴다
  //   (아래 JS 필터에서 "다른 카카오 계정이 찍힌 주문"은 전화가 같아도 제외 → 번호 공유·장난가입과 안 섞임).
  //   카카오 없는 옛 손님: 기존 전화 조회 그대로. 손님 화면 checkAlreadyPaidShippingGroups 와 같은 기준.
  const safeKakaoIdForShipping = String(kakaoId || "").replace(/[^0-9A-Za-z_-]/g, "");
  let priorShippingQuery = supabase
    .from("orders")
    .select("id, product_id, order_manage_status, zipcode, address, detail_address, broadcast_id, created_at, customer_phone, kakao_id, is_deleted");
  priorShippingQuery = safeKakaoIdForShipping
    ? priorShippingQuery.or(
        `kakao_id.eq.${safeKakaoIdForShipping},customer_phone.in.(${phoneValues.join(",")})`,
      )
    : priorShippingQuery.in("customer_phone", phoneValues);

  const { data, error } = await priorShippingQuery
    .order("created_at", { ascending: false })
    .limit(300);

  if (error) {
    console.warn("배송비 검증: 이전 주문 조회 실패(주문은 진행):", error?.message);
    return; // 조회 실패 → 허용(주문을 막지 않는다)
  }

  const sameAddressOrders = (data || []).filter((row: AnyRow) => {
    if (isCanceledForSubmitShipping(row?.order_manage_status)) return false;
    // [2026-09-06 사장님 승인] 삭제된 주문(is_deleted=true)은 합배송 근거 아님 — 손님 화면과 같은 기준(JS 비교, null 은 유효)
    if (row?.is_deleted === true) return false;
    // [2026-11-22] 구독 무료배송으로 시작된 주문도 합배송 인정(고객 화면과 일치).
    // 카카오 손님이면: 내 kakao_id 주문 또는 kakao_id 없는(옛) 주문만. 다른 카카오 계정 주문은 전화가 같아도 제외.
    if (safeKakaoIdForShipping) {
      const rowKakao = String(row?.kakao_id || "").trim();
      if (rowKakao && rowKakao !== safeKakaoIdForShipping) return false;
    }
    const sig = shippingAddressKey(row?.address, row?.detail_address);
    return Boolean(sig) && sig === signature;
  });
  // Mirror the shopper's exact combine window and shipping groups, not "any historical order".
  const { data: combinationRows, error: combinationError } = await supabase.from("settings")
    .select("key,value").in("key", [...COMBINE_SHIPPING_SETTING_KEYS]);
  if (combinationError) throw new Error("합배송 기간을 확인하지 못했습니다. 다시 시도해 주세요.");
  const combineSettings = parseCombineShippingSettings(combinationRows || []);
  const manualActive = isCombineShippingActiveNow(combineSettings);
  const requestedBroadcastId = text(firstOrderValue(orderRows, "broadcast_id"));
  let byBroadcast = false;
  if (!manualActive && requestedBroadcastId) {
    const { data: currentBroadcast, error: broadcastError } = await supabase.from("broadcasts")
      .select("id,status").eq("id", requestedBroadcastId).maybeSingle();
    if (broadcastError) throw new Error("방송 합배송 상태를 확인하지 못했습니다. 다시 시도해 주세요.");
    byBroadcast = String(currentBroadcast?.status || "").trim().toUpperCase() === "ON";
  }
  const dayWindow = getKoreaTodayCombineWindow();
  const windowStart = manualActive ? combineSettings.startAt : dayWindow.startAt;
  const windowEnd = manualActive ? combineSettings.endAt : dayWindow.endAt;
  const withinCurrentCombine = sameAddressOrders.filter((row: AnyRow) => byBroadcast
    ? String(row?.broadcast_id || "") === requestedBroadcastId
    : Boolean(row?.created_at && Date.parse(windowStart) <= Date.parse(String(row.created_at)) && Date.parse(String(row.created_at)) <= Date.parse(windowEnd)));

  const previousProductIds = Array.from(new Set(withinCurrentCombine
    .map((o: AnyRow) => text(o.product_id)).filter((id: string) => /^\d+$/.test(id))));
  const previousProductById = new Map<string, AnyRow>();
  if (previousProductIds.length) {
    const { data: products, error: productsError } = await supabase.from("products")
      .select("id,shipping_type,combine_shipping,product_type,badge_type,badge_types")
      .in("id", previousProductIds);
    if (productsError) throw new Error("이전 주문의 배송 구분을 확인하지 못했습니다. 다시 시도해 주세요.");
    for (const prod of products || []) previousProductById.set(String(prod.id), prod);
  }
  const alreadyCombinedGroups = new Set<ShippingGroup>();
  for (const prior of withinCurrentCombine) {
    const product = previousProductById.get(text(prior.product_id));
    alreadyCombinedGroups.add(product ? resolveSubmitShippingGroup(product, overseasShippingFee > 0) : "normal");
  }
  const promoCovered = new Set(subscribeWaiver?.groups || []);
  const stillDueGroups = Array.from(groups).filter((g) => !alreadyCombinedGroups.has(g) && !promoCovered.has(g));
  const stillDueMinimum = expectedMinimumShipping(stillDueGroups, {
    normalFee: baseShippingFee, normalRemoteFee: baseShippingFee,
    vendorFee: vendorShippingFee, vendorRemoteFee: vendorShippingFee,
    overseasFee: overseasShippingFee,
  });
  if (paidShipping >= stillDueMinimum) return;

  // 현재 합배송 조건·구독 1회 면제·정상 배송비 중 어느 기준으로도 금액이 부족함
  //   → 배송그룹 수만큼 전액을 냈어야 한다. 그런데 안 냈다.
  console.warn(
    `배송비 검증 차단: phone=${digits.slice(-4)} 낸배송비=${paidShipping} 필요=${expectedShipping}(갈래 ${Array.from(groups).join("+")}·일반 ${baseShippingFee}·업체 ${vendorShippingFee}) 같은주소_이전주문=없음`,
  );
  throw new Error(
    "배송비가 빠져 있어요.\n페이지를 새로고침한 뒤 다시 주문해 주세요.",
  );
}

// 개인당 구매제한(상품관리 product_note.purchase_limit_enabled/qty) 서버 강제 검증.
// - ★ 고객 식별 = 카카오 계정(kakao_id). 전화번호는 폴백일 뿐이다.
//   전화번호로만 누적하면 번호를 바꾸는 순간 제한이 리셋돼 우회가 가능했다(2026-07-09 수정).
//   kakao_id 가 있으면 [kakao_id 일치] 또는 [kakao_id 없는 옛 주문 + 현재 전화번호] 를 누적한다.
//   (번호 변경 시 DB 트리거가 옛 주문에 kakao_id 를 찍어주므로 과거 구매분도 계속 잡힌다.)
// - 등록상품(product_id 있음)만 대상. 직접입력(product_id 없음)은 제한 없음.
// - 취소/테스트 주문은 누적에서 제외.
// - 돈/재고/포인트 RPC는 일절 건드리지 않고, 주문 RPC 호출 전에 차단만 한다.
// - 조회 실패 시(라이브 중 일시 오류) 정상 주문을 막지 않음(재고 초과는 RPC가 별도로 방어).
async function assertPurchaseLimit(
  supabase: any,
  orderRows: AnyRow[],
  phone: string,
  kakaoId = "",
): Promise<void> {
  const requestedByProduct = new Map<string, number>();
  for (const row of orderRows) {
    const pid = text(row?.product_id);
    if (!pid || !/^[0-9]+$/.test(pid)) continue; // 직접입력 제외
    const qty = toWon(row?.qty);
    if (qty <= 0) continue;
    requestedByProduct.set(pid, (requestedByProduct.get(pid) || 0) + qty);
  }
  if (requestedByProduct.size === 0) return;

  const productIds = Array.from(requestedByProduct.keys()).map((id) => Number(id));
  const { data: products, error: productError } = await supabase
    .from("products")
    .select(purchaseLimitProductSelect())
    .in("id", productIds);

  if (productError || !Array.isArray(products)) {
    console.warn("구매제한 검증: 상품 조회 실패(주문은 진행):", productError?.message);
    return;
  }

  for (const product of products) {
    const pid = text(product?.id);
    let note: any = null;
    try {
      note = typeof product?.product_note === "string" ? JSON.parse(product.product_note) : product?.product_note;
    } catch {
      note = null;
    }
    if (!note || note.purchase_limit_enabled !== true) continue;

    const limit = Math.floor(Number(note.purchase_limit_qty || 0));
    if (!Number.isFinite(limit) || limit <= 0) continue;

    const requested = requestedByProduct.get(pid) || 0;
    if (requested <= 0) continue;

    // 누적 대상 조회: 카톡 계정 우선(번호 바꿔도 이어짐), 없으면 전화번호 폴백.
    const safeKakaoId = String(kakaoId || "").replace(/[^0-9A-Za-z_-]/g, "");
    const safePhone = String(phone || "").replace(/[^0-9]/g, "");
    let priorQuery = supabase
      .from("orders")
      .select("qty, order_status, order_manage_status, is_test_order")
      .eq("product_id", Number(pid));

    if (safeKakaoId && safePhone) {
      // kakao_id 일치 OR (kakao_id 없는 옛 주문 + 현재 전화번호)
      // [2026-08-31] 하이픈으로 저장된 옛 주문도 구매수량에 합산되도록 모든 표기로 찾는다.
      //   (범위를 넓히면 제한이 "더 정확히" 걸릴 뿐, 느슨해지는 방향이 아니다)
      const limitPhoneValues = koreanPhoneVariants(safePhone);
      priorQuery = priorQuery.or(
        `kakao_id.eq.${safeKakaoId},and(kakao_id.is.null,customer_phone.in.(${limitPhoneValues.join(",")}))`
      );
    } else if (safeKakaoId) {
      priorQuery = priorQuery.eq("kakao_id", safeKakaoId);
    } else {
      priorQuery = priorQuery.in("customer_phone", koreanPhoneVariants(safePhone));
    }

    const { data: priorRows, error: priorError } = await priorQuery;

    if (priorError) {
      console.warn("구매제한 검증: 기존주문 조회 실패(주문은 진행):", priorError.message);
      continue;
    }

    let already = 0;
    for (const r of priorRows || []) {
      if (r?.is_test_order === true) continue;
      const st = `${text(r?.order_status)} ${text(r?.order_manage_status)}`;
      if (st.includes("취소")) continue; // 취소건은 누적 제외
      already += toWon(r?.qty);
    }

    if (already + requested > limit) {
      const pname = text(product?.product_name) || "이 상품";
      const remain = Math.max(0, limit - already);
      throw new Error(
        already > 0
          ? `${pname}은(는) 1인당 ${limit}개까지만 구매할 수 있어요. 이미 ${already}개 구매하셨고 ${remain}개 더 담을 수 있어요.`
          : `${pname}은(는) 1인당 ${limit}개까지만 구매할 수 있어요. (현재 ${requested}개 담음)`,
      );
    }
  }
}

// [2026-09-28 사장님 지시] 장바구니에서 사라진(만료·회수) 상품은 서버에서도 제출 거부.
//   새로 담으면 선점(cart_reservations)이 생겨 통과. RPC/정규화/재고/돈 로직 무변경 — RPC 호출 전 검증만.
const CART_HOLD_GATE_MSG =
  "⏳ 담은 지 시간이 지났거나 장바구니가 비워진 상품이 있어요.\n새로고침 후 상품을 다시 담아 주세요.";
async function assertCartHoldAlive(
  supabase: any,
  orderRows: AnyRow[],
  cartSessionKey: string | null,
): Promise<void> {
  const targets = orderRows.filter((r) => text(r?.product_id));
  if (targets.length === 0) return; // 직접입력만이면 선점 대상 없음
  if (!cartSessionKey) {
    console.warn("선점 검증 차단: 세션키 없음");
    throw new Error(CART_HOLD_GATE_MSG);
  }
  const { data, error } = await supabase
    .from("cart_reservations")
    .select("product_id,color,size")
    .eq("session_key", cartSessionKey)
    .gt("expires_at", new Date().toISOString())
    .limit(200);
  if (error) {
    console.warn("선점 검증 조회 실패(통과):", error.message); // 장애 시 판매 안 막음
    return;
  }
  const missing = missingCartHoldRows(targets as any, (data || []) as any);
  if (missing.length > 0) {
    console.warn(`선점 검증 차단: session=${cartSessionKey.slice(0, 8)} 없음=${missing.join(",")}`);
    throw new Error(CART_HOLD_GATE_MSG);
  }
}


// YouTube 실시간 채팅 주문 알림 — 손님 주문·자동 테스트 주문 공용(after 안에서 부름, 실패해도 주문 무관).
//   [2026-11-06] 하루 한도 아끼기 — 대기열에 넣은 뒤 20초 묶어 한 줄로(lib/orderChatBatch). 대기열 저장 실패면 이 주문만 바로.
//   [2026-11-14 사장님 「사이트 테스트 중 — 기존 알림대로 전송」] 테스트 주문도 똑같이 올림(11/13 제외 폐기).
async function postYoutubeOrderChat(nickname: string, rows: AnyRow[]): Promise<void> {
  try {
    const { postOrderChatEverywhere, getServiceClient } = await import("@/lib/youtube");
    const batch = await import("@/lib/orderChatBatch");
    const db = getServiceClient();
    const queued = await batch.enqueueOrderChat(db, batch.orderChatEntry(nickname, rows, Date.now()));
    if (!queued) {
      const messages = buildYoutubeOrderAnnouncementMessages({ nickname, rows, maxChars: 180 });
      for (let i = 0; i < messages.length; i += 1) {
        await postOrderChatEverywhere(messages[i]);
        if (i < messages.length - 1) await new Promise((resolve) => setTimeout(resolve, 3000));
      }
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, batch.ORDER_CHAT_BATCH_MS));
    const due = await batch.takeDueOrderChats(db, Date.now());
    const messages = batch.buildOrderChatBatchMessages(due);
    for (let i = 0; i < messages.length; i += 1) {
      await postOrderChatEverywhere(messages[i]);
      if (i < messages.length - 1) await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  } catch {
    /* 유튜브 게시 실패는 주문과 완전히 무관하게 무시 */
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as OrderSubmitPayload | null;

    if (!body || typeof body !== "object") {
      return jsonError("주문 요청 내용이 올바르지 않습니다.");
    }

    const rawOrderRows = Array.isArray(body.orderRows) ? body.orderRows : [];
    const orderRows = sanitizeOrderRowsForBankRouting(rawOrderRows) as AnyRow[];

    if (orderRows.length === 0) {
      return jsonError("주문 상품이 없습니다.");
    }

    const phone = assertValidCustomerPointPhone(
      body.customer_phone ||
        body.customerPhone ||
        firstOrderValue(orderRows, "customer_phone") ||
        firstOrderValue(orderRows, "phone")
    );

    const pointUseAmount = toWon(body.point_use_amount ?? body.pointUseAmount ?? 0);
    const youtubeNickname = text(
      body.youtube_nickname ||
        body.youtubeNickname ||
        firstOrderValue(orderRows, "youtube_nickname")
    );
    const customerName = text(
      body.customer_name ||
        body.customerName ||
        firstOrderValue(orderRows, "customer_name")
    );
    const kakaoId = text(body.kakao_id);

    const supabase = getSupabaseOrderSubmitClient();

    // [2026-08-11 담기 선착순] 세션키 전달 — RPC가 "남의 선점 못 뺏기" 검증 + 제출 성공 시 본인 선점 해제
    //   [2026-09-28] 선점 검증(assertCartHoldAlive)에서도 이 값을 쓰므로 assert 들보다 위로 이동(내용 무변경).
    const cartSessionKey = (() => {
      const t = String(body.cart_session_key ?? body.cartSessionKey ?? "").trim();
      return t.length >= 6 && t.length <= 80 ? t : null;
    })();
    const automation = await readAutomationRequest(request, { owner: kakaoId, phone, sessionKey: cartSessionKey }, "order", supabase);
    if (automation && pointUseAmount !== 0) throw new AutomationError("AUTOMATION_POINTS_NOT_ALLOWED");

    const replayInput = {
      orderRows, phone, kakaoId, customerName, youtubeNickname,
      recipientName: text(body.recipient_name), recipientPhone: text(body.recipient_phone),
    };
    if (!automation) {
      // A committed order has already consumed its promotion and cart holds.
      // Verify its entire saved group and acknowledge it before new-order gates.
      const replay = await readCustomerOrderReplay(supabase, replayInput);
      if (replay) return NextResponse.json(replay);
    }

    const promoClaimed = orderRows.some((r) => r.ruru_subscribe_waiver_requested === true);
    if (promoClaimed && !(await activeSubscribeWaiverFor(supabase, kakaoId))) {
      throw new Error("구독 인증 무료배송은 1회만 사용할 수 있습니다. 새로고침 후 배송비를 확인해 주세요.");
    }

    // [2026-12-08] 구독 «본인 응답» 앞 주문서 배송비 돌려받기 — 손님이 보낸 −금액을 서버가 같은 함수로 다시 계산해 «똑같을 때만» 받는다.
    const shipCredit = await verifySubscribeShipCredit(supabase, orderRows, { kakaoId, phone, automation: Boolean(automation), promoClaimed });

    // 개인당 구매제한 차단(돈/재고/포인트 RPC 무변경 — RPC 호출 전 검증만)
    //   카톡 계정(kakao_id) 기준 누적 → 전화번호 바꿔도 제한 우회 불가
    await assertDirectInputAllowed(supabase, orderRows);
    const productCatalog = await assertRegisteredProductPrices(supabase, orderRows);
    await assertCurrentOrderPurchaseConsent(
      supabase,
      orderRows,
      productCatalog,
      body.purchase_consent_accepted === true,
    );
    await assertShippingFeeNotSkipped(supabase, orderRows, phone, productCatalog, kakaoId);
    await assertPurchaseLimit(supabase, orderRows, phone, kakaoId);
    if (!automation) await assertCartHoldAlive(supabase, orderRows, cartSessionKey);

    const normalizedSubmit = await normalizeOrderRowsForSubmitSettings(supabase, orderRows);
    if (automation) {
      const { data, error } = await supabase.rpc("live_automation_submit", {
        p_action: automation.capability.action, p_lease: automation.capability.lease,
        p_revision: automation.capability.revision, p_rows: normalizedSubmit.orderRows,
      });
      if (error) throw new Error(error.message);
      const assigned = parseOrderBankRoutingResult(data);
      after(async()=>{
        const {announceOrderThanks}=await import('@/lib/liveOrderChatServer');
        await announceOrderThanks(supabase,text((normalizedSubmit.orderRows[0] as AnyRow)?.order_group_id));
      });
      // [2026-11-14] 자동 테스트 주문도 유튜브 채팅 주문 알림(손님 주문과 같은 함수)
      after(() => postYoutubeOrderChat(youtubeNickname || customerName, normalizedSubmit.orderRows as AnyRow[]));
      return NextResponse.json({ ...(data as Record<string, unknown>), customerOrderSegment: assigned.customerOrderSegment, bankAccount: assigned.bankAccount });
    }

    await reserveSubscribeShipCredit(supabase, shipCredit);
    const { data, error } = await supabase.rpc("submit_customer_order_with_bank_routing", {
      p_order_rows: normalizedSubmit.orderRows,
      p_point_use_amount: pointUseAmount,
      p_customer_phone: phone,
      p_youtube_nickname: youtubeNickname,
      p_customer_name: customerName,
      p_session_key: cartSessionKey,
      p_kakao_id: kakaoId,
    });

    if (error) {
      await releaseSubscribeShipCredit(supabase, shipCredit);
      throw new Error(error.message || "주문 저장 실패");
    }

    if (data?.duplicate === true) {
      // Another request can commit after the initial lookup. Validate that
      // saved result too, and never repeat recipient/cart/notification writes.
      const replay = await readCustomerOrderReplay(supabase, replayInput);
      if (!replay) throw new CustomerOrderReplayError("접수된 주문을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.", 503);
      return NextResponse.json(replay);
    }

    const assignedBank = parseOrderBankRoutingResult(data);
    await markSubscribeShipCredit(supabase, shipCredit);

    // 받는사람(배송) 저장 — 주문 RPC 무변경. 제출 직후 order_group_id로만 보강.
    // 입금/정산/포인트와 무관(주문자 customer_name/phone은 그대로). 실패해도 주문은 성공 유지.
    const recipientName = text(body.recipient_name);
    const recipientPhone = text(body.recipient_phone);
    const recipientGroupId = text(firstOrderValue(orderRows, "order_group_id"));
    if (recipientGroupId && (recipientName || recipientPhone)) {
      const { error: recipientError } = await supabase
        .from("orders")
        .update({ recipient_name: recipientName || null, recipient_phone: recipientPhone || null })
        .eq("order_group_id", recipientGroupId);
      if (recipientError) {
        console.warn("받는사람 저장 실패(주문은 정상 저장됨):", recipientError.message);
      }
    }

    // [2026-09-04 사장님 승인 · 유령 담기 홀드 정리] 제출 성공 시, 같은 전화번호가 "다른 브라우저(다른 세션키)"로
    //   잡아둔 방금 주문한 그 상품·옵션의 담기 홀드도 함께 해제한다.
    //   실사고(HHpark/박민주): 카카오 인앱↔기본 브라우저로 세션키가 갈라져, 제출해도 옛 세션의 담김이
    //   유령으로 남아 「N개 남음」·담기 선착순 표시에 끼었다. RPC의 세션키 해제는 그대로, 여기는 추가 정리만.
    //   표시용 선점 테이블(cart_reservations)만 삭제 — 주문 RPC·재고 차감·돈 로직 무접촉. 실패해도 주문 성공 유지.
    //   비교 값은 담을 때와 같은 정규화(buildCartHoldSnapshotItem: 없음→"", trim)라서 형식이 정확히 일치한다.
    try {
      const holdPhone = String(phone || "").replace(/[^0-9]/g, "");
      if (holdPhone.length >= 9) {
        for (const row of orderRows) {
          const snap = buildCartHoldSnapshotItem(row as Record<string, unknown>);
          if (!snap.productId) continue; // 직접입력 상품(product_id 없음)은 홀드도 없다
          const { error: holdError } = await supabase
            .from("cart_reservations")
            .delete()
            .in("customer_phone", koreanPhoneVariants(holdPhone))
            .eq("product_id", snap.productId)
            .eq("color", snap.color)
            .eq("size", snap.size);
          if (holdError) console.warn("유령 담기 홀드 정리 실패(주문은 정상):", holdError.message);
        }
      }
    } catch (holdCleanupError) {
      console.warn("유령 담기 홀드 정리 실패(주문은 정상):", (holdCleanupError as Error)?.message);
    }

    // [㉛ 2026-10-17] 제출 성공 «이후» 비움 기록 — 방금 주문한 상품·옵션이 다른 탭·다른 브라우저의
    //   옛 장바구니에서 다시 담기지 않게(손님이 일부러 다시 담는 건 허용: 새로 담은 줄은 번호가 더 크다).
    //   표시용 선점 보조 테이블(cart_clear_marks)만 쓴다 — 주문 RPC·금액·재고·입금 무접촉. 실패해도 주문 성공 응답 유지.
    try {
      const markPhone = String(phone || "").replace(/[^0-9]/g, "") || null;
      const markKakao = String(kakaoId || "").trim() || null;
      const seenMarks = new Set<string>();
      const submittedMarks: Record<string, unknown>[] = [];
      for (const row of orderRows) {
        const snap = buildCartHoldSnapshotItem(row as Record<string, unknown>);
        if (!snap.productId) continue; // 직접입력 상품은 장바구니 선점이 없다
        const key = `${snap.productId}|${snap.color}|${snap.size}`;
        if (seenMarks.has(key)) continue;
        seenMarks.add(key);
        submittedMarks.push({ reason: "submitted", session_key: cartSessionKey, kakao_id: markKakao, customer_phone: markPhone, product_id: snap.productId, color: snap.color, size: snap.size });
      }
      if (submittedMarks.length > 0 && (cartSessionKey || markKakao || markPhone)) {
        const { error: markError } = await supabase.from("cart_clear_marks").insert(submittedMarks);
        if (markError) console.warn("제출 후 장바구니 비움 기록 실패(주문은 정상):", markError.message);
      }
    } catch (markCleanupError) {
      console.warn("제출 후 장바구니 비움 기록 실패(주문은 정상):", (markCleanupError as Error)?.message);
    }

    // Promotion redemption and the order-time point-rate snapshot are saved
    // transactionally by submit_customer_order_with_bank_routing, not here.

    // 유튜브 라이브 채팅 자동 게시(자동알림 ON일 때만). 주문 저장 완료 후 응답과 별개로 실행 →
    //   - after()로 응답 보낸 뒤 실행하므로 주문 제출 속도/성공에 영향 0.
    //   - postLiveChatMessage는 throw하지 않고 notify OFF면 내부에서 스킵. 실패해도 주문과 무관.
    // [2026-11-10 21:54] 사이트 채팅 «주문 감사합니다» 글 — 서버가 채팅 표에 저장(모든 화면에 남음). 실패해도 주문 무관.
    after(async () => {
      try {
        const { getServiceClient } = await import("@/lib/youtube");
        const { announceOrderThanks } = await import("@/lib/liveOrderChatServer");
        await announceOrderThanks(getServiceClient(), text((orderRows[0] as AnyRow | undefined)?.order_group_id));
      } catch {
        /* 채팅 글 실패는 주문과 무관 */
      }
    });
    after(() => postYoutubeOrderChat(youtubeNickname || customerName, normalizedSubmit.orderRows as AnyRow[]));

    return NextResponse.json({
      ...(data as Record<string, unknown>),
      customerOrderSegment: assignedBank.customerOrderSegment,
      bankAccount: assignedBank.bankAccount,
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "주문 저장 실패", error instanceof AutomationError || error instanceof CustomerOrderReplayError ? error.status : 400);
  }
}
