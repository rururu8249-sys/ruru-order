// lib/subscribeShipCreditServer.ts
// [2026-12-08] 구독 «본인 응답» 앞 주문서 배송비 돌려받기 — 서버 전용(service_role 클라이언트를 받아서 씀).
//   손님 미리보기(app/api/subscribe-verify)와 주문 제출(customer-orders/submit)이 같은 함수를 쓴다.
//   못 읽으면(표가 아직 없음·조회 실패) 0원 = 예전처럼 배송비를 그대로 받는 안전한 쪽.
import { hasOverseasBadge, resolveShippingGroup, type ShippingGroup } from "./shippingGroups";
import { shippingAddressKey } from "./shippingAddressKey";
import { koreanPhoneVariants } from "./order/phone";
import { readSubscribeBenefitStatus, readSubscribeFreeShipConfig, resolveSubscribeBenefitWindow } from "./subscribeFreeShipServer";
import { isSubscribeFreeShipActive } from "./subscribeFreeShip";
import { computeSubscribeShipCredit, type ShipCredit } from "./subscribeShipCredit";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const SHIP_CREDIT_TABLE = "subscribe_ship_credits";
const NONE: ShipCredit = { amount: 0, sources: [], bySource: {} };

async function settingNumber(supabase: Db, key: string, fallback: number): Promise<number> {
  const { data, error } = await supabase.from("settings").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error("settings");
  const n = Number(String(data?.value ?? "").replace(/[^0-9.-]/g, ""));
  return data && Number.isFinite(n) ? Math.max(0, n) : fallback;
}

export type ShipCreditQuery = {
  kakaoId: string;
  phone?: string;
  address: string;
  detailAddress: string;
  excludeGroupId?: string;
  now?: Date;
  /** 손님 화면 미리보기 전용 — 아직 「구독했어요」 전이라도 «누르면 얼마 돌려받는지» 보여 주기. 주문 제출은 절대 쓰지 않음. */
  assumeSubscribed?: boolean;
};

/** 이 손님(카카오 계정)이 지금 돌려받을 앞 주문서 배송비. 구독 혜택이 지금 적용 안 되면 0. */
export async function loadSubscribeShipCredit(supabase: Db, q: ShipCreditQuery): Promise<ShipCredit> {
  try {
    const kakaoId = String(q.kakaoId || "").trim().replace(/[^0-9A-Za-z_-]/g, "");
    const addressSignature = shippingAddressKey(q.address, q.detailAddress);
    if (!kakaoId || !addressSignature) return NONE;
    const now = q.now || new Date();
    const config = await readSubscribeFreeShipConfig(supabase);
    if (q.assumeSubscribed) {
      if (!isSubscribeFreeShipActive(config, now)) return NONE;
    } else {
      const status = await readSubscribeBenefitStatus(supabase, kakaoId, now);
      if (!status.available) return NONE;
    }
    if (!config.groups.length) return NONE;
    const window = await resolveSubscribeBenefitWindow(supabase, now);

    const phoneDigits = String(q.phone || "").replace(/[^0-9]/g, "");
    const phones = phoneDigits.length >= 9 ? koreanPhoneVariants(phoneDigits) : [];
    let query = supabase.from("orders")
      .select("order_group_id, product_id, kakao_id, shipping_fee, adjusted_shipping_fee, order_manage_status, is_deleted, address, detail_address, subscribe_free_ship_at, subscribe_ship_credit_from");
    query = phones.length
      ? query.or(`kakao_id.eq.${kakaoId},customer_phone.in.(${phones.join(",")})`)
      : query.eq("kakao_id", kakaoId);
    query = window.broadcastId
      ? query.eq("broadcast_id", window.broadcastId)
      : query.gte("created_at", window.startAt).lte("created_at", window.endAt);
    const { data: rows, error } = await query.limit(200);
    if (error || !Array.isArray(rows) || rows.length === 0) return NONE;

    const groupIds = Array.from(new Set(rows.map((r: any) => String(r?.order_group_id || "").trim()).filter(Boolean)));
    const { data: credited, error: creditedError } = await supabase.from(SHIP_CREDIT_TABLE)
      .select("source_order_group_id").in("source_order_group_id", groupIds);
    if (creditedError) return NONE; // 표가 없으면(SQL 실행 전) 돌려주기 기능은 꺼진 것과 같음
    const creditedSources = new Set<string>((credited || []).map((r: any) => String(r.source_order_group_id)));

    const overseasFee = await settingNumber(supabase, "overseas_shipping_fee", 0);
    const productIds = Array.from(new Set(rows.map((r: any) => String(r?.product_id || "").trim()).filter(Boolean)));
    const productMap = new Map<string, Record<string, unknown>>();
    if (productIds.length) {
      const { data: products, error: productError } = await supabase.from("products")
        .select("id, shipping_type, combine_shipping, product_type, badge_type, badge_types").in("id", productIds);
      if (productError) return NONE;
      for (const p of products || []) productMap.set(String((p as any).id), p as Record<string, unknown>);
    }
    const groupOfProduct = (pid: string): ShippingGroup => {
      const product = pid ? productMap.get(pid) : undefined;
      return product ? resolveShippingGroup(product, overseasFee > 0 && hasOverseasBadge(product)) : "normal";
    };
    const normalFee = await settingNumber(supabase, "default_shipping_fee", 4000);
    const vendorFee = await settingNumber(supabase, "vendor_shipping_fee", 4000);
    return computeSubscribeShipCredit(rows, {
      kakaoId,
      addressSignature,
      waivableGroups: config.groups,
      waiveRemote: config.waiveRemote,
      remoteFee: config.remoteFee,
      baseFeeOfGroup: { normal: normalFee, vendor: vendorFee, vendor2: vendorFee, overseas: overseasFee },
      creditedSources,
      excludeGroupId: q.excludeGroupId,
      groupOfProduct,
      addressKey: shippingAddressKey,
    });
  } catch {
    return NONE;
  }
}
