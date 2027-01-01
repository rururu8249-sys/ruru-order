// app/order/page.tsx
// 전체 교체용
// 파일 위치: /Users/ruru/Desktop/ruru-order-app/app/order/page.tsx
//
// 최종 복구/수정본
// - 기존고객/신규고객 선택 화면 제거
// - 저장된 고객정보 자동 입력
// - [정보수정] 버튼 / [로그아웃] 버튼
// - 주문상품 모든 칸 필수: 상품명/색상/사이즈/수량/상품금액
// - 색상/사이즈가 없으면 빈값으로 제출 가능
// - 상품금액 쉼표 자동
// - 주문 완료 화면에서 새 입금/결제 안내 컴포넌트 사용
// - 폭죽/오토바이 애니메이션 포함
// - 무통장 계좌 안내는 주문서 작성 중간에 노출하지 않음
// - 홈/로그아웃 상단 버튼 추가
// - 주문자 정보 기존고객/신규고객 탭 방식 적용
// - 색상은 한글/영어/공백 허용, 사이즈는 한글/영어/숫자/공백 허용
// - 고객페이지 기본 퍼가기 방지 적용
// - 상품명은 자유 입력, 상품 1칸 1개 안내문 추가
// - 상품금액 1원 미만 제출 금지

"use client";
import { normalizeSizeLabel, normalizeSizesInText } from "@/lib/sizeNormalize";
import EmptyCartNudge from "@/components/customer/EmptyCartNudge";
import dynamic from "next/dynamic";
// [2026-11-29 사장님] 관리자 — 방송 보며 바로 상품 등록(관리자만 쓰는 큰 폼이라 누를 때만 불러옴)
const LiveProductFormHost = dynamic(() => import("@/components/customer/LiveProductFormHost"), { ssr: false });
import ProductDiscountLabel from '@/components/order/ProductDiscountLabel';
import CustomerPressButton from '@/components/customer/CustomerPressButton';
import ProductColorSwatches, {ColorSwatch} from '@/components/customer/ProductColorSwatches';
import {readProductColorSwatches, retainColorSwatches} from '@/lib/productColorSwatches';
import { isOptionManuallySoldOut, isDetailManuallySoldOut } from '@/lib/productOptionAvailability';
const normalizeEmptyProductOptionValue = (value: unknown) => {
  // data-ruru-no-auto-none-option="enabled"
  // 등록상품 선택 시 색상/사이즈 옵션이 비어 있으면 고객 입력칸도 빈칸으로 유지합니다.
  // 고객이 직접 "없음"을 입력하는 것은 직접입력 onChange에서 그대로 처리됩니다.
  const text = typeof value === "string" ? value.trim() : "";

  if (!text) return "";

  if (["없음", "없슴", "색상없음", "사이즈없음", "옵션없음", "x", "X", "-", "none", "None", "NONE"].includes(text)) {
    return "";
  }

  return text;
};


import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { normalizeProductSearchText, productSearchMatches } from "@/lib/productSearch";
import { LIVE_PAUSED_TEXT_KEY, LIVE_PAUSED_TEXT_DEFAULT, resolveLivePausedText } from "@/lib/livePausedText";
import { LIVE_END_PLAN_KEY, parseLiveEndPlan, liveEndAtFor, type LiveEndPlan } from "@/lib/liveEndPlan";
import BroadcastEndCountdown from "@/components/customer/BroadcastEndCountdown";
import { LIVE_WATCH_KEY, LIVE_WATCH_DEFAULT, parseLiveWatchSetting, chatBadgeOf, isChatOwnerPhone, youtubeVideoIdFromUrl, canUseLiveWatch, initialLiveView, liveWatchViewKey, type LiveWatchSetting, type LiveWatchItem } from "@/lib/liveWatch";
import LiveWatchView, { type LiveWatchOrderToast, type LiveWatchPinned } from "@/components/customer/LiveWatchView";
import { subscribeLiveEvents } from "@/lib/liveEvents";
import { ProductIntroLink } from "@/components/customer/ProductIntroLink";
import { introTargetForOptions, type IntroReplayRequest } from "@/lib/productIntro";
import { chatIdentityHeaders, useLiveChatPrivate } from "@/lib/useLiveChatPrivate";
import { cleanKakaoPhotoUrl } from "@/lib/kakaoPhoto";
import { CHAT_TEMP_ID_BASE, isPenaltyAction, mergeChat, parseChatMessage, type LiveChatAction, type LiveChatMessage } from "@/lib/liveChat";
import { encodeEmojiTokens, type ChatEmoji } from "@/lib/liveChatEmoji";
import { createLiveReadPrefetch } from "@/lib/liveReadPrefetch";
import { LIVE_CHAT_BOT_NICK, CART_NEXT_STEP_TEXT, orderItemLine, cartOwnerTag, cartRefOwner } from "@/lib/liveChatBot";
import { openYoutubeChannel } from "@/lib/youtubeChannelLink";
import { setPresenceActivity, readPresenceEvents, isLiveWatching, PRESENCE_ACTIVITY_EVENT } from "@/lib/presenceActivity";
import { registerBrandAliasesFromProducts } from "@/lib/brandSearchAliases";
import { resolveOrderItemPhoto } from "@/lib/orderItemPhoto";
import { HOWTO_DEFAULT, parseHowtoSteps } from "@/lib/howto";
import { supabase } from "@/lib/supabase";
import { isRemoteAreaAddress } from "@/lib/order/shippingAddress";
import { shippingAddressKey } from "@/lib/shippingAddressKey";
import { formatOrderPhone, normalizeOrderPhone, isOrderablePhone, isMobileOrderPhone, koreanPhoneVariants } from "@/lib/order/phone";
import { isNicknameTakenByOthers } from "@/lib/nicknameConflict";
import {
  CUSTOMER_ORDER_LOOKUP_LIMIT,
  customerOrderLookupSinceIso,
  buildOrderLookupOrFilter,
  orderLookupPhoneValues,
  applyCustomerOrderVisibleWindow,
} from "@/lib/customerOrderLookup";
import { brandWordmarkThumbnail, normalizeBrandKorean, productNameThumbnail, productAutoThumbUrl } from "@/lib/brandWordmarkThumbnail";
import { toOptionList } from "@/lib/optionSplit";
import { widgetPinnedProductId } from "@/lib/widgetPinState";
// [2026-09-22] 상품 주문 안내 문구 — 문구 원문은 lib 한 곳에서만 정한다(관리자 설정과 같은 파일)
import { resolveProductNoticePresentationFor, effectiveProductNoticeMode, isInstantOrderProduct, INSTANT_CARD_BADGE, LIVE_ONLY_NOTICE_TEXT } from "@/lib/productOrderNotice";
import {
  CUSTOMER_SESSION_VERSION_KEY,
  YOUTUBE_NICKNAME_CONFIRM_VERSION_KEY,
  clearLegacyCustomerSessionIfNeeded,
  isYoutubeNicknameConfirmVersionCurrent,
  markYoutubeNicknameConfirmVersionCurrent,
} from "@/lib/customer/customerSession";
import {
  COMBINE_SHIPPING_SETTING_KEYS,
  DEFAULT_COMBINE_SHIPPING_SETTINGS,
  isCombineShippingActiveNow,
  parseCombineShippingSettings,
  resolveCombineShippingLookupWindow,
  type CombineShippingSettings,
} from "@/lib/admin-v2/combineShipping";
import OrderPageShell from "@/components/order/OrderPageShell";
import OrderPriceSummaryBox from "@/components/order/OrderPriceSummaryBox";
import OrderBroadcastWatch from "@/components/order/OrderBroadcastWatch";
import OrderCustomerInfoIntro from "@/components/order/OrderCustomerInfoIntro";
import OrderCustomerInfoFormCard from "@/components/order/OrderCustomerInfoFormCard";
import FirstInfoConfirmOverlay from "@/components/customer/FirstInfoConfirmOverlay";
import ProductPhotoCarousel from "@/components/order/ProductPhotoCarousel";
import CustomerPaymentGuideBottomSheet from "@/components/customer/CustomerPaymentGuideBottomSheet";
import CustomerNoteUnreadBadge from "@/components/customer/CustomerNoteUnreadBadge";
import CustomerPointGiftPopup from "@/components/customer/CustomerPointGiftPopup";
import { POINT_GIFT_REFRESH_EVENT } from "@/lib/welcomePoint";
import CustomerInfoEditBottomSheet from "@/components/customer/CustomerInfoEditBottomSheet";
// [2026-09-20 사장님] 바텀시트 «한 벌» 틀 — 손님 시트 전부 같은 높이·헤더·✕·닫기 5종
import CustomerBottomSheet, { CS_SHEET_Z_STACKED, csPrimaryButtonStyle, csCancelButtonStyle, useCustomerOverlayClose } from "@/components/customer/CustomerBottomSheet";
import CustomerManualField from "@/components/customer/CustomerManualField";
import PurchaseCheckpointBox from "@/components/customer/PurchaseCheckpointBox";
import { DEFAULT_PURCHASE_CHECKPOINT, PURCHASE_CHECKPOINT_KEY, parsePurchaseCheckpoint, type PurchaseCheckpoint } from "@/lib/purchaseCheckpoint";
import CustomerDialog from "@/components/customer/CustomerDialog";
import { useCustomerConfirm } from "@/components/customer/useCustomerConfirm";
import { KakaoPostcodeEmbed } from "react-daum-postcode";
import CustomerOrderLookupBottomSheet, {
  type CustomerOrderLookupFilter,
  type CustomerOrderLookupGroup,
} from "@/components/customer/CustomerOrderLookupBottomSheet";
import OrderKakaoNicknameNotice from "@/components/order/OrderKakaoNicknameNotice";
import DuplicateOrderSpotlight, { type DuplicateOrderInfo } from "@/components/customer/DuplicateOrderSpotlight";
import { matchSubmittedDuplicate, submittedItemKey } from "@/lib/submittedDuplicate";
import { EXAMPLE_HANDLE_MESSAGE, isExampleHandle } from "@/lib/youtubeHandleInput";
import OrderNicknameConflictNotice from "@/components/order/OrderNicknameConflictNotice";
import CustomerBlockedNotice from "@/components/customer/CustomerBlockedNotice";
import CustomerToastNotice from "@/components/customer/CustomerToastNotice";
import CustomerMissingDetailAddressPanel from "@/components/customer/CustomerMissingDetailAddressPanel";
import OrderPurchaseConsentModal from "@/components/order/OrderPurchaseConsentModal";
import { noticeBarLine, shouldShowNoticeBar } from "@/lib/noticeBar";
import { CUSTOMER_NOTICE_ID_KEY, resolveCustomerNotice } from "@/lib/customerNoticeSource";
import {
  DEFAULT_ORDER_PURCHASE_CONSENT,
  ORDER_PURCHASE_CONSENT_KEYS,
  ORDER_PURCHASE_CONSENT_REQUIRED_MESSAGE,
  orderNeedsPurchaseConsent,
  parseOrderPurchaseConsentSettings,
  type OrderPurchaseConsentConfig,
} from "@/lib/orderPurchaseConsent";
import {
  FINAL_SUBMIT_CONFIRMATION_KEY,
  finalSubmitConfirmationReady,
  parseFinalSubmitConfirmationEnabled,
} from "@/lib/finalSubmitConfirmation";
import PWAInstallBanner from "@/components/PWAInstallBanner";
import { compareMixOrder, mixSeedForToday } from "@/lib/productMixOrder";
import { pickCardBadgesS6, cardBadgeTone, pickVisibleBadges, BADGE_INFO_KEYS, SOLD_RECENT_MIN_QTY, REPEAT_BADGE_MIN_BUYERS, TOP_SELLER_RANK_PCT, POPULAR_RANK_PCT, HOLDING_MIN_PEOPLE } from "@/lib/productBadgePriority";
import ProductColorRowV2 from "@/components/customer/ProductColorRowV2";
import { colorNameSwatch, isLightSwatch, resolveColorDisplay } from "@/lib/colorNameSwatch";
import { restyleV2 } from "@/lib/customerUiV2Restyle";
import { readCustomerUiPreview, readCustomerUiV2, UI_PREVIEW_DEFAULTS, UI_V2_DEFAULT } from "@/lib/customerUiSwitch";
import { CUSTOMER_THEME_KEY, parseCustomerTheme, resolveCustomerThemeAttr, type CustomerTheme, type CustomerThemeAttr } from "@/lib/customerTheme";
import { useIsDesktop } from "@/lib/useIsDesktop";
import { restyleClassV2, stripDecorativeEmojiV2 } from "@/lib/customerUiV2Restyle";
import { CUSTOMER_ORDER_FILTERS, cleanCustomerOptionValue, customerFilterMatches, orderLookupStatusView } from "@/lib/customerOrderStatusView";
import PromoPopup from "@/components/customer/PromoPopup";
import { PROMO_POPUP_KEY, PROMO_POPUP_LEGACY_KEY, parsePromoPopup, type PromoPopupConfig } from "@/lib/promoPopup";
import SubscribeAskBlock from "@/components/customer/SubscribeAskBlock";
import { onBandLinkClick } from "@/lib/bandAppLink";
import SubscribeFreeShipCard from "@/components/customer/SubscribeFreeShipCard";
import { pickShipCreditRow } from "@/lib/subscribeShipCredit";
import { DEFAULT_SUBSCRIBE_FREE_SHIP, SUBSCRIBE_FREE_SHIP_KEY, SUBSCRIBE_GROUP_LABEL, applySubscribeWaiver, isSubscribeFreeShipActive, parseSubscribeFreeShip, subscribeChannelList, type SubscribeFreeShipConfig } from "@/lib/subscribeFreeShip";
import CartAddFeedbackV2 from "@/components/customer/CartAddFeedbackV2";
import LiveBadgeCompactV2 from "@/components/customer/LiveBadgeCompactV2";
// [2026-09-08] 문의 방식·표시용 입금계좌는 설정 › 상점 정보에서 온다(하드코딩 제거). 못 읽으면 예전 값 그대로.
import ShopContactLink from "@/components/customer/ShopContactLink";
import { useGuideBank, useShopInfo } from "@/lib/useShopInfo";
import { isAcceptedBankAccount } from "@/lib/shopInfo";
import {
  parseOrderBankRoutingResult,
  resolveOrderGroupBankAccount,
  type OrderBankAccountSnapshot,
} from "@/lib/orderBankAccount";
import { readOrderSubmitAmounts } from "@/lib/orderSubmitAmounts";
import { detailCode, detailPricePresentation, detailProducts } from "@/lib/productDetailModel";
import { liveWatchDetailProduct } from "@/lib/liveFeaturedProducts";
import { linkedSourceInfo, resolveDetailInfo, selectedDetailInfo } from "@/lib/productDetailInfo";
import { buildBrandOrderCatalog, resolveBrandOrderSelection, findBrandOrderProductById } from "@/lib/productBrandOrder";
import { loadProductBrandCatalog } from "@/lib/productBrandCatalogClient";
import CustomerSizeChartSheet from "@/components/customer/CustomerSizeChartSheet";
import { resolveSizeChart, sizeColumnIndex } from "@/lib/sizeChart";
import { EMPTY_PAID_SHIPPING_GROUPS, anyPaidShippingGroup, hasOverseasBadge, assignRowShippingFees, calculateShippingBreakdown, normalizePaidShippingGroups, resolveShippingGroup, shippingFeeByGroup, type PaidShippingGroups as PaidShippingGroupsLib, type ShippingGroup } from "@/lib/shippingGroups";
import { registeredProductEditManualPrice, registeredProductPriceMode } from "@/lib/registeredProductPricePolicy";
import { buildCartHoldSnapshotItem } from "@/lib/cartHoldDetail";
import { sameCartDraftItems } from "@/lib/cartDraftSync";
import { CART_SEQ_NEW, readCartSeqField } from "@/lib/cartClearMarks";
import { ChristmasBanner, ChristmasSnow } from "@/components/customer/ChristmasDecor";
import { NewYearBanner } from "@/components/customer/NewYearDecor";
import {
  CUSTOMER_DETAIL_NAME_MAX_LENGTH,
  buildCustomerDetailProductName,
  customerDetailInputEnabled,
  extractCustomerDetailName,
  normalizeCustomerDetailName,
} from "@/lib/customerDetailProductName";


type OrderItem = {
  chat_source?: string; // [채팅주문] "Y"면 채팅으로 자동 담긴 상품 — 수정·삭제 전 시안 v5 확인창
  product_id?: string;
  product_name: string;
  color: string;
  size: string;
  qty: string;
  product_price: string;
  shipping_type?: string;
  combine_shipping?: string;
  // [㉛] 담은 번호(cart_clear_marks seq) — 서버가 「이 번호 뒤에 비워졌으면」 거절. undefined=이 화면에서 새로 담아 아직 번호 전.
  cart_seq?: number;
};

type BroadcastProduct = {
  // [2026-09-20] 판매 집계(products 테이블 ADD COLUMN) — 통계 배지가 읽는다. 표시 전용.
  sold_qty_total?: number | null;
  sold_qty_30d?: number | null;
  repeat_buyer_count?: number | null;
  sales_rank_pct?: number | string | null;
  id: string | number;
  product_name: string;
  price: number;
  stock: number;
  status: string;
  is_visible?: boolean | null;
  product_type: string;
  shipping_type: string;
  combine_shipping: string;
  badge_type?: string;
  badge_types?: string[];
  color_options?: unknown;
  size_options?: unknown;
  size_option_enabled?: unknown;
  color_option_enabled?: unknown;
  color?: unknown;
  size?: unknown;
  colors?: unknown;
  sizes?: unknown;
  product_colors?: unknown;
  product_sizes?: unknown;
  product_note?: unknown;
  description?: string;
  detail_description?: string;
  product_description?: string;
  detail_image_urls?: unknown;
  images?: unknown;
  product_images?: unknown;
  is_pinned?: boolean;
  pinned?: boolean;
  pinned_at?: string;
  sort_order?: number;
  display_order?: number;
  in_shop?: boolean | null;
  mall_sort_order?: number;
  created_at?: string;
  updated_at?: string;
  image_url?: string;
  thumbnail_url?: string;
  main_image_url?: string;
};

type DoneData = {
  nickname: string;
  name: string;
  recipientName: string;
  recipientPhone: string;
  shippingAddress: string;
  paymentMethod: "무통장입금" | "카드결제";
  items: OrderItem[];
  totalQty: number;
  productAmount: number;
  shippingFee: number;
  cardExtra: number;
  customerCardRate: number;
  totalAmount: number;
  pointUsedAmount: number;
  finalAmount: number;
  bankAccount: OrderBankAccountSnapshot;
};

type CustomerBlockStatus = {
  blocked: boolean;
  checking: boolean;
  message: string;
};

// [2026-10-22] 배송 갈래(일반·업체1·업체2)·합배송 갈래 판정·금액은 lib/shippingGroups.ts 한 곳(서버와 같은 함수).
type PaidShippingGroups = PaidShippingGroupsLib;
const resolveShippingGroupFromValue = resolveShippingGroup;

// [2026-09-08] BANK_NAME/BANK_ACCOUNT/BANK_HOLDER 는 OrderPage 안에서 useShopInfo() 로 받는다(설정 › 상점 정보).

// [㊲] /myorder 와 같은 필터 이름(입금대기·입금확인) — lib/customerOrderStatusView
const ORDER_LOOKUP_FILTERS = CUSTOMER_ORDER_FILTERS;
const ORDER_LOOKUP_PER_PAGE = 2;
const FOOTER_TEXT = "© 2024 루루동이. All rights reserved.";
const MENU_ITEM_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  width: "100%",
  textAlign: "left",
  textDecoration: "none",
  padding: "13px 14px",
  borderRadius: "12px",
  border: "1px solid #E8E2DD",
  background: "#fff",
  fontSize: "14px",
  fontWeight: 700,
  color: "#222",
  cursor: "pointer",
};
const ORDER_FIRST_GUIDE_HIDE_UNTIL_KEY = "ruru_order_first_guide_hide_until";

const emptyItem: OrderItem = {
  product_id: "",
  product_name: "",
  color: "",
  size: "",
  qty: "",
  product_price: "",
  shipping_type: "일반",
  combine_shipping: "Y",
};

const ORDER_DRAFT_STORAGE_KEY = "ruru_order_draft_v1";
// [㉜ 2026-10-18] 손님화면 새 모양(테스트 스위치 /order?ui=v2 → localStorage ruru_ui_v2=1) 전용 값 — 루트 DESIGN.md 기준.
//   스위치가 꺼진 손님은 기존 화면 그대로(아래 모든 v2 값은 uiV2 일 때만 쓰인다). 모양만 — 동작·계산 무관.
// UI_V2_DEFAULT·UI_V2_STORAGE_KEY 는 lib/customerUiSwitch.ts 로 옮김(주문내역·공지도 같은 값을 읽게).
const v2Badge = (sale = false): CSSProperties => ({ display: "inline-flex", alignItems: "center", height: "24px", padding: "0 8px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", color: sale ? "#D30005" : "#111111", fontSize: "13px", fontWeight: 600, lineHeight: 1, whiteSpace: "nowrap" });
// [㉛ 사장님 확정 문구] 관리자 비우기·유지시간 만료 둘 다 같은 안내(같은 비움에 한 번만).
const CART_CLEARED_NOTICE = "주문서 제출 없이 시간이 지나 장바구니가 비워졌어요.\n상품은 주문서 제출 후 입금까지 마쳐야 주문이 확정돼요.";

type OrderDraftData = {
  items?: OrderItem[];
  paymentMethod?: "무통장입금" | "카드결제" | "";
  requestMemo?: string;
  pointUseInput?: string;
  savedAt?: number;
};

const readOrderDraftText = (value: unknown) => {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return String(value);
};

const isMeaningfulOrderItem = (item: Partial<OrderItem> | undefined) => {
  if (!item) return false;

  return Boolean(
    readOrderDraftText(item.product_name).trim() ||
      readOrderDraftText(item.color).trim() ||
      readOrderDraftText(item.size).trim() ||
      readOrderDraftText(item.qty).trim() ||
      readOrderDraftText(item.product_price).trim()
  );
};

const normalizeOrderDraftItem = (value: unknown): OrderItem | null => {
  const record = (value || {}) as Record<string, unknown>;
  const productId = readOrderDraftText(record.product_id).trim();

  const nextItem: OrderItem = {
    ...(productId ? { product_id: productId } : {}),
    product_name: readOrderDraftText(record.product_name),
    color: readOrderDraftText(record.color),
    size: readOrderDraftText(record.size),
    qty: readOrderDraftText(record.qty),
    product_price: readOrderDraftText(record.product_price),
    shipping_type: readOrderDraftText(record.shipping_type),
    combine_shipping: readOrderDraftText(record.combine_shipping),
  };
  nextItem.cart_seq = readCartSeqField(record.cart_seq); // [㉛] 없음=0(옛 장바구니) · -1=번호 전 · 숫자=담은 번호

  return isMeaningfulOrderItem(nextItem) ? nextItem : null;
};

const normalizeOrderDraftItems = (value: unknown): OrderItem[] => {
  if (!Array.isArray(value)) return [{ ...emptyItem }];

  const nextItems = value
    .map((item) => normalizeOrderDraftItem(item))
    .filter((item): item is OrderItem => Boolean(item));

  return nextItems.length > 0 ? nextItems : [{ ...emptyItem }];
};

const readOrderDraftData = (): OrderDraftData | null => {
  if (typeof window === "undefined") return null;

  try {
    const rawValue = window.localStorage.getItem(ORDER_DRAFT_STORAGE_KEY);
    if (!rawValue) return null;

    const parsed = JSON.parse(rawValue) as OrderDraftData;
    if (!parsed || typeof parsed !== "object") return null;

    // [2026-08-31 전수조사 수정] 임시 장바구니에 유통기한이 없어서, 몇 주 전에 담아둔
    //   (지금은 내린) 상품이 재접속 때마다 되살아나 담김 현황에 유령 선점으로 잡혔다
    //   (실측: 밤고래 님 — 예전 쇼핑몰 상품 4종이 계속 선점됨).
    //   7일 지난 장바구니는 버린다. savedAt 이 없는 아주 옛 형식도 같은 이유로 버린다
    //   (savedAt 저장은 이미 오래전부터 있었으므로, 없는 건 그보다 더 옛날 것뿐).
    const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
    const savedAt = Number(parsed.savedAt || 0);
    if (!savedAt || Date.now() - savedAt > DRAFT_MAX_AGE_MS) {
      try { window.localStorage.removeItem(ORDER_DRAFT_STORAGE_KEY); } catch { /* 무시 */ }
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
};

const writeOrderDraftData = (draft: OrderDraftData) => {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(ORDER_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // 임시저장 실패는 주문서 작성 자체를 막지 않습니다.
  }
};

const clearOrderDraftData = () => {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.removeItem(ORDER_DRAFT_STORAGE_KEY);
  } catch {
    // 임시저장 삭제 실패는 주문 저장 로직에 영향을 주지 않습니다.
  }
};


const onlyNumber = (value: string) => String(value || "").replace(/[^0-9]/g, "");
const normalizePhone = (value: string) => normalizeOrderPhone(value);
const formatPhone = (value: string) => formatOrderPhone(value);
const toNumber = (value: any) => Number(String(value || "0").replace(/[^0-9]/g, "")) || 0;
const moneyText = (value: any) => toNumber(value).toLocaleString();
const commaNumberText = (value: any) => {
  const digits = onlyNumber(String(value || ""));
  return digits ? Number(digits).toLocaleString() : "";
};
const won = (value: any) => `${Number(value || 0).toLocaleString()}원`;

const hideNone = (value: any) => {
  const text = String(value || "").trim();
  if (!text) return "";
  if (["없음", "없슴", "x", "X", "-", "none", "None", "NONE"].includes(text)) return "";
  return text;
};


type ProductSuggestionNote = {
  name_suggestion_enabled?: boolean;
  suggestion_keywords?: string[];
  stock_variants?: Array<{ color?: string; size?: string; stock?: number }>;
  colors?: string[] | string;
  sizes?: string[] | string;
  registered_order_enabled?: boolean;
};

function parseProductSuggestionNote(raw: unknown): ProductSuggestionNote | null {
  if (!raw) return null;

  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as ProductSuggestionNote;
  }

  if (typeof raw !== "string") return null;

  const trimmed = raw.trim();

  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed);

    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as ProductSuggestionNote;
    }
  } catch {
    return null;
  }

  return null;
}

function normalizeSuggestionText(value: string) {
  return normalizeProductSearchText(value);
}

// ─────────────────────────────────────────────────────────────
// [2026-08-12 조합형 목록 개선] 세부상품이 많은 그룹(미니어처 143 · 립 66 · 팩트 48 …)에서
//   손님이 원하는 걸 빨리 찾도록 돕는 "표시 전용" 헬퍼들.
//   ⚠️ 담기·재고·금액·배송 로직과 무관. 저장되는 세부상품명(color 값)은 절대 바꾸지 않는다.
// ─────────────────────────────────────────────────────────────
// 브랜드 사전 — 이름에 실제로 적힌 브랜드만 인식한다(약자·사진 추정 없음).
//   긴 이름이 앞에 와야 "메종 프란시스커정"이 "메종"으로 잘리지 않는다(정렬 유지 필수).
const ORDER_BRAND_LIST = [
  "브루넬로 쿠치넬리", "폴로 랄프 로렌", "막스마라",
  "메종 프란시스커정", "메종프란시스커정", "메종 마르지엘라", "헬레나루빈스타인", "아쿠아디파르마",
  "퍼퓸 드 말리", "퍼퓸 드말리", "퍼퓸드말리", "엑스 니 힐로", "마크제이콥스", "돌체앤가바나",
  "산타마리아", "프레데릭 말", "세르주르텐", "아베크롬비", "펜할리곤스", "에스티로더", "루이비통",
  "안나수이", "바이레도", "발렌티노", "입생로랑", "베르사체", "나르시소", "마르지엘라", "클라란스",
  "빅토리아", "프레데릭", "라프레리", "까르띠에", "아르마니", "에르메스", "몽블랑", "라티잔",
  "보테가", "셀린느", "티파니", "버버리", "불가리", "르라보", "조말론", "딥티크", "킬리안",
  "크리드", "톰포드", "헬레나", "지방시", "시슬리", "라메르", "끌로에", "프라다", "로에베",
  "돌체", "샤넬", "디올", "구찌", "겔랑", "랑콤", "이솝", "메모", "입생", "메종", "SK2", "맥",
];
// 같은 브랜드인데 표기가 갈리는 것들 → 칩을 하나로 합친다(엑셀 표기는 그대로 둔 채 화면에서만).
const ORDER_BRAND_ALIAS: Record<string, string> = {
  "입생": "입생로랑", "헬레나": "헬레나루빈스타인", "메종": "메종 프란시스커정",
  "메종프란시스커정": "메종 프란시스커정", "퍼퓸 드말리": "퍼퓸 드 말리", "퍼퓸드말리": "퍼퓸 드 말리",
  "프레데릭": "프레데릭 말", "마르지엘라": "메종 마르지엘라", "돌체": "돌체앤가바나",
};
// 상품명 맨 앞에 붙는 분류 접두어 — 화면에서 지워 이름을 짧게 보이게 한다(저장값은 그대로).
const ORDER_CATEGORY_PREFIX = [
  "핸드크림세트", "브러쉬세트", "브러쉬단품", "종이방향제", "헤어미스트", "바디로션", "바디크림",
  "아이크림", "핸드크림", "클렌징폼", "미니어처", "립세트", "썬크림", "선크림", "파우더",
  "차량", "캔들", "색조", "크림", "팩트", "립", "set",
];

// 브랜드 판정 — 앞쪽 3토큰 안에서만 찾는다.
//   ("킬리안 세이크리드우드"가 뒷글자 때문에 크리드로 잘못 잡히던 문제를 막는다)
function orderBrandOfDetailName(name: string): string | null {
  let head = String(name ?? "").trim();
  for (const p of ORDER_CATEGORY_PREFIX) {
    if (head.startsWith(p)) { head = head.slice(p.length).trim(); break; }
  }
  head = head.split(/\s+/).slice(0, 3).join(" ");
  for (const b of ORDER_BRAND_LIST) {
    if (head.startsWith(b)) return ORDER_BRAND_ALIAS[b] ?? b;
  }
  for (const b of ORDER_BRAND_LIST) {
    if (head.includes(b)) return ORDER_BRAND_ALIAS[b] ?? b;
  }
  return null;
}

// 화면에 보일 이름 — 그룹명과 겹치는 앞부분을 지운다.
//   「립」 그룹 안의 "립 구찌 골디레드25호" → "구찌 골디레드25호"
//   지우고 나서 빈 문자열이 되면 원래 이름을 그대로 쓴다(안전).
function orderDetailDisplayName(groupName: string, detailName: string): string {
  const raw = String(detailName ?? "").trim();
  const g = String(groupName ?? "").trim().replace(/\s*향수$/, "").trim();
  if (!g) return raw;
  if (raw.length > g.length && raw.startsWith(g)) {
    const cut = raw.slice(g.length).trim();
    if (cut) return cut;
  }
  return raw;
}

// 브랜드 칩 목록 — 2개 이상 브랜드가 섞인 그룹에서만 쓴다(겔랑 향수처럼 한 브랜드면 빈 배열).
function orderBrandChips(names: string[]): { brand: string; count: number }[] {
  const map = new Map<string, number>();
  for (const n of names) {
    const b = orderBrandOfDetailName(n);
    if (!b) continue;
    map.set(b, (map.get(b) ?? 0) + 1);
  }
  if (map.size < 2) return [];
  return Array.from(map.entries())
    .map(([brand, count]) => ({ brand, count }))
    .sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand));
}

function productSuggestionEnabled(product: BroadcastProduct) {
  const note = parseProductSuggestionNote(product.product_note);

  return note?.name_suggestion_enabled !== false;
}

function productSuggestionKeywords(product: BroadcastProduct) {
  const note = parseProductSuggestionNote(product.product_note);

  if (!Array.isArray(note?.suggestion_keywords)) {
    return [];
  }

  return note.suggestion_keywords
    .map((keyword) => String(keyword || "").trim())
    .filter(Boolean);
}

function productMatchesSuggestion(product: BroadcastProduct, query: string) {
  const normalizedQuery = normalizeSuggestionText(query);

  if (!normalizedQuery) {
    return false;
  }

  const targets = [
    product.product_name,
    ...productSuggestionKeywords(product),
  ].map((target) => normalizeSuggestionText(String(target || "")));

  return targets.some((target) => productSearchMatches(target, normalizedQuery));
}


const itemLabel = (item: OrderItem) => {
  const qty = toNumber(item.qty);

  return [
    item.product_name.trim(),
    hideNone(item.color),
    hideNone(item.size),
    qty ? `x${qty}` : "",
  ]
    .filter(Boolean)
    .join(" ");
};



// [2026-08-31 전수조사 수정] 색상 칸이 숫자를 지우고 있었다(bada14c, 사유 주석 없음).
//   「1번 아이보리」를 치면 「번 아이보리」가 되고, 등록상품 색상이 자동으로 담길 때도
//   같은 함수를 거쳐 변형돼 재고(variant) 매칭이 어긋났다. 숫자 차단만 풀고 30자 제한은 유지.
const cleanColorText = (value: string) =>
  String(value || "").slice(0, 30);

const cleanSizeText = (value: string) =>
  String(value || "").slice(0, 30);

const maskName = (value: string) => {
  const text = String(value || "").trim();
  if (!text) return "-";
  if (text.length <= 1) return `${text}*`;
  if (text.length === 2) return `${text[0]}*`;
  return `${text[0]}${"*".repeat(Math.max(1, text.length - 2))}${text[text.length - 1]}`;
};

const maskNickname = (value: string) => {
  const text = String(value || "").trim();
  if (!text) return "-";
  if (text.length <= 1) return `${text}*`;
  return `${text[0]}${"*".repeat(Math.min(2, text.length - 1))}`;
};

const maskPhone = (value: string) => {
  const numbers = onlyNumber(value);
  if (numbers.length >= 11) return `${numbers.slice(0, 3)}-****-${numbers.slice(7, 11)}`;
  if (numbers.length >= 7) return `${numbers.slice(0, 3)}-****`;
  return formatPhone(numbers);
};

const maskAddress = (base: string, detail: string) => {
  const full = `${String(base || "").trim()} ${String(detail || "").trim()}`.trim();
  if (!full) return "-";

  const parts = full.split(/\s+/);
  if (parts.length <= 2) return `${parts[0] || ""} ***`.trim();

  const last = parts[parts.length - 1] || "";
  const maskedLast = last.length <= 1 ? "*" : `${last[0]}${"*".repeat(Math.min(3, last.length - 1))}`;

  return [...parts.slice(0, -1), maskedLast].join(" ");
};


const blockCustomerCopyEvents = () => {
  // 방송 채팅 입력은 상품 복사 방지 대상이 아니다(⌘A/C/X/V·입력칸 기본 메뉴).
  const isChatInput = (event: Event) => {
    // [2026-11-13] 채팅 입력칸이 글자+그림 칸(contenteditable)이라 글자 조각(Text)에서 오는 이벤트도 채팅 입력으로 봄
    const t = event.target as Node | null;
    const el = t && t.nodeType === 1 ? (t as Element) : t?.parentElement ?? null;
    return !!el?.closest("[data-live-chat-input]");
  };
  const block = (event: Event) => { if (!isChatInput(event)) event.preventDefault(); };

  const blockKey = (event: KeyboardEvent) => {
    if (isChatInput(event)) return;
    const key = event.key.toLowerCase();
    const isMac = event.metaKey;
    const isWin = event.ctrlKey;

    if (
      event.key === "F12" ||
      ((isWin || isMac) && ["c", "x", "u"].includes(key)) ||
      (isWin && event.shiftKey && ["i", "j"].includes(key)) ||
      (isMac && event.altKey && ["i", "j"].includes(key))
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  document.addEventListener("contextmenu", block);
  document.addEventListener("copy", block);
  document.addEventListener("cut", block);
  document.addEventListener("dragstart", block);
  document.addEventListener("selectstart", block);
  document.addEventListener("keydown", blockKey);

  return () => {
    document.removeEventListener("contextmenu", block);
    document.removeEventListener("copy", block);
    document.removeEventListener("cut", block);
    document.removeEventListener("dragstart", block);
    document.removeEventListener("selectstart", block);
    document.removeEventListener("keydown", blockKey);
  };
};

function splitProductOptionValue(value: unknown): string[] {
  // [2026-09-08 사장님 지침] 쉼표(와 줄바꿈)만 옵션 구분. / | · 는 «옵션 이름의 일부».
  //   예전엔 ① 배열 원소를 flatMap 으로 «또» 쪼개고 ② / | · 까지 구분자로 봤다.
  //   → 관리자가 사이즈를 「XS/S」(한 묶음)로 저장해도 이 화면에서 「XS」「S」로 갈라졌다.
  //     이번 「/ 가 인식이 안 된다」의 직접 원인. 규칙은 lib/optionSplit.ts 한 곳에서만 정한다.
  //   ※ 마침표(.)를 뺀 2026-08-11 수정(신발 US5.5 표기가 쪼개지던 것)은 그대로 유지된다.
  return toOptionList(value);
}

function uniqueOptionValues(values: string[]): string[] {
  // 사이즈가 8개에서 잘리던 문제 → 신발/의류 사이즈 전부(예: 220~290) 노출되게 상향
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).slice(0, 40);
}

function getProductOptionSuggestions(product: BroadcastProduct, field: "color" | "size"): string[] {
  const note = parseProductSuggestionNote(product.product_note);
  const noteRecord = (note || {}) as Record<string, unknown>;
  const record = product as unknown as Record<string, unknown>;
  const values: string[] = [];

  // [2026-08-11 3단] 3단 상품은 stock_variants.color 가 "세부상품 / 색상"으로 합쳐져 있다.
  //   그대로 후보에 넣으면 색상 칩이 "A-1 / 블랙"처럼 뜨므로, 3단이면 color 는 variants 에서 뽑지 않는다.
  //   (3단의 정확한 색상 목록은 아래 color_options 에 따로 저장돼 있음) — 3단이 아닌 상품은 기존과 동일.
  const isAxes3Product = readOrderAxes3(product) !== null;
  if (Array.isArray(note?.stock_variants)) {
    for (const variant of note.stock_variants) {
      if (isAxes3Product && field === "color") continue;
      const value = field === "color" ? variant.color : variant.size;

      if (typeof value === "string" && value.trim()) {
        values.push(value.trim());
      }
    }
  }

  if (field === "color") {
    values.push(...splitProductOptionValue(note?.colors));
    values.push(...splitProductOptionValue(noteRecord.color_options));
    values.push(...splitProductOptionValue(noteRecord.product_colors));
    values.push(...splitProductOptionValue(noteRecord.option_color));
    values.push(...splitProductOptionValue(record.colors));
    values.push(...splitProductOptionValue(record.color_options));
    values.push(...splitProductOptionValue(record.product_colors));
    values.push(...splitProductOptionValue(record.option_color));
    values.push(...splitProductOptionValue(record.color));
  } else {
    values.push(...splitProductOptionValue(note?.sizes));
    values.push(...splitProductOptionValue(noteRecord.size_options));
    values.push(...splitProductOptionValue(noteRecord.product_sizes));
    values.push(...splitProductOptionValue(noteRecord.option_size));
    values.push(...splitProductOptionValue(record.sizes));
    values.push(...splitProductOptionValue(record.size_options));
    values.push(...splitProductOptionValue(record.product_sizes));
    values.push(...splitProductOptionValue(record.option_size));
    values.push(...splitProductOptionValue(record.size));
  }

  return uniqueOptionValues(values);
}

function getSelectableRegisteredOptions(product: BroadcastProduct, field: "color" | "size"): string[] {
  return getProductOptionSuggestions(product, field)
    .map((value) => normalizeEmptyProductOptionValue(value))
    .map((value) => value.trim())
    .filter(Boolean);
}

// "없음입력 토글 ON" 신호 판별.
// 등록 화면(빠른등록/상품목록/상품등록 모두)이 토글 ON일 때 products.size_option_enabled 컬럼을 true로 저장하고,
// 고객 페이지는 select("*")로 그 컬럼을 그대로 받는다. 이 플래그가 진짜 토글 신호다.
// (일부 경로는 옵션값에 "없음" 글자를 같이 저장하므로, 그 경우도 보조 신호로 인정한다.)
function registeredProductNoneOptionEnabled(product: BroadcastProduct): boolean {
  const record = product as unknown as Record<string, unknown>;
  const note = (parseProductSuggestionNote(product.product_note) || {}) as Record<string, unknown>;

  const readFlag = (value: unknown) => {
    if (value === true) return true;
    if (typeof value === "number") return value === 1;
    return ["true", "1", "y", "yes"].includes(String(value ?? "").trim().toLowerCase());
  };

  if (
    readFlag(record.size_option_enabled) ||
    readFlag(record.sizeOptionEnabled) ||
    readFlag(note.size_option_enabled)
  ) {
    return true;
  }

  // 옵션값에 "없음"이 명시된 경우(예: color_options:["없음"])도 토글 ON으로 본다.
  const rawHasExplicitNone = (field: "color" | "size") =>
    getProductOptionSuggestions(product, field).some(
      (value) => String(value).trim() !== "" && normalizeEmptyProductOptionValue(value) === ""
    );

  return rawHasExplicitNone("color") || rawHasExplicitNone("size");
}

// [2026-09-03 사장님 요청] 손님 직접입력 칸의 제목을 사장님이 정한다 (예: "상품숫자").
//   스마트스토어 '직접입력형 옵션'(판매자가 옵션명 지정, 구매자가 텍스트 입력)과 같은 방식.
//   저장 경로는 기존 색상(color) 그대로라 주문서·엑셀·물건챙기기 전부 무변경 — 제목 표시만 바뀐다.
// [2026-09-03] 한국어 조사 자동 선택 — "상품번호를" / "색상을" 처럼 받침에 맞춰 붙인다(표시 전용).
function koEulReul(word: string): string {
  const trimmed = String(word || "").trim();
  const code = trimmed.charCodeAt(trimmed.length - 1);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 > 0 ? "을" : "를";
  return "을(를)";
}

function getCustomInputLabel(product: BroadcastProduct | null | undefined): string {
  try {
    const note = (parseProductSuggestionNote(product?.product_note) || {}) as Record<string, unknown>;
    const raw = String((note as { custom_input_label?: unknown }).custom_input_label || "").trim();
    // [2026-12-13] 예전 제목(상품번호 · 옵션(색상·사이즈))은 손님에게 새 제목으로 — 칸 제목·빈칸 안내 모두 같게
    return /상품번호.*옵션/.test(raw) ? "상품명(상품번호) · 색상 · 사이즈" : raw;
  } catch { return ""; }
}

// 등록상품의 색상/사이즈 필드가 어떤 모드인지 field별 독립 판별한다.
// - "select": 실제 옵션값(블랙/화이트, 230~290 등)이 있어 고객이 골라야 함.
// - "none":   해당 field가 토글 ON(size/color_option_enabled=true) 또는 "없음" 명시 → 자동 "없음", 입력 불필요.
// - "input":  실옵션도 없고 토글도 OFF → 고객이 직접 입력해야 함.
function getRegisteredOptionMode(product: BroadcastProduct, field: "color" | "size"): "select" | "none" | "input" {
  // [조합형 옵션] 세부상품 상품은 color=종류 선택 강제 / size 사용 안 함(레거시 "없음" 센티널 경로 안 탐)
  //   단 [2026-08-10 3단]은 세부상품이 별도 축이라 color/size 는 아래 일반 로직으로 정상 판정한다.
  if (readComboInfoOrderProduct(product) && !readOrderAxes3(product)) return field === "color" ? "select" : "none";
  if (getSelectableRegisteredOptions(product, field).length > 0) return "select";
  // [2026-09-03 사장님 요청] 사장님이 칸 제목을 정해둔 상품(예: 상품숫자)은
  //   색상·사이즈를 "없음"으로 꺼놨어도 그 제목의 직접입력 칸을 반드시 띄운다.
  if (field === "color" && getCustomInputLabel(product)) return "input";
  // [2026-12-13 사장님 「직접 적기 켜면 칸이 두 개」] 직접 적기 상품은 칸 하나에 상품명·색상·사이즈를 다 적는다 → 사이즈 칸은 안 띄움
  if (field === "size" && getCustomInputLabel(product)) return "none";
  // field별 독립 판단: color는 color_option_enabled, size는 size_option_enabled
  const record = product as unknown as Record<string, unknown>;
  const note = (parseProductSuggestionNote(product.product_note) || {}) as Record<string, unknown>;
  const readFlag = (value: unknown) => {
    if (value === true) return true;
    if (typeof value === "number") return value === 1;
    return ["true", "1", "y", "yes"].includes(String(value ?? "").trim().toLowerCase());
  };
  if (field === "color") {
    if (readFlag(record.color_option_enabled) || readFlag(record.colorOptionEnabled) || readFlag(note.color_option_enabled)) return "none";
  } else {
    if (readFlag(record.size_option_enabled) || readFlag(record.sizeOptionEnabled) || readFlag(note.size_option_enabled)) return "none";
  }
  // 옵션값에 "없음" 계열이 명시된 경우도 해당 field만 none으로
  const hasExplicitNone = getProductOptionSuggestions(product, field).some(
    (value) => String(value).trim() !== "" && normalizeEmptyProductOptionValue(value) === ""
  );
  if (hasExplicitNone) return "none";
  return "input";
}

function registeredProductNeedsOptionSelect(product: BroadcastProduct): boolean {
  // 옵션을 골라야 하거나(select) 직접 입력해야 하는(input) 필드가 하나라도 있으면 시트를 거친다.
  // 둘 다 "none"(없음입력 토글 ON)인 상품만 시트 없이 바로 담긴다.
  return true;
}

function findMatchedBroadcastProduct(item: OrderItem, products: BroadcastProduct[]): BroadcastProduct | null {
  const itemProductId = String(item.product_id ?? "").trim();
  const itemName = normalizeSuggestionText(item.product_name);

  if (!itemProductId && !itemName) {
    return null;
  }

  return (
    // 브랜드 대표상품은 주문서에 실제 세부상품명을 저장하지만 product_id는
    // 대표상품 ID를 유지한다. 따라서 이름보다 ID를 먼저 대조해야 옵션 변경 시
    // 방금 담은 상품을 "판매 목록에 없음"으로 오판하지 않는다.
    (itemProductId ? findBrandOrderProductById(products as unknown as Record<string,unknown>[],itemProductId) as unknown as BroadcastProduct | null : null) ||
    products.find((product) => normalizeSuggestionText(product.product_name) === itemName) ||
    products.find((product) => productSearchMatches(product.product_name, itemName)) ||
    null
  );
}


function productIsGroupBuy(product: BroadcastProduct): boolean {
  const typeValue = String(product.product_type ?? "").trim().toLowerCase();

  return (
    typeValue === "group_buy" ||
    typeValue === "group-buy" ||
    typeValue === "gonggu" ||
    typeValue.includes("group") ||
    typeValue.includes("공구")
  );
}

function productRegisteredOrderEnabled(product: BroadcastProduct): boolean {
  const note = parseProductSuggestionNote(product.product_note);

  return note?.registered_order_enabled !== false;
}

function productDeliveryLabel(product: BroadcastProduct): string {
  const record = product as unknown as Record<string, unknown>;
  const shippingType = String(record.shipping_type ?? record.delivery_type ?? "").trim().toLowerCase();

  if (
    shippingType.includes("vendor") ||
    shippingType.includes("company") ||
    shippingType.includes("direct") ||
    shippingType.includes("업체")
  ) {
    return "업체배송";
  }

  return "일반배송";
}


function readOrderProductImageValue(value: unknown): string {
  if (!value) {
    return "";
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const imageUrl = readOrderProductImageValue(item);

      if (imageUrl) {
        return imageUrl;
      }
    }

    return "";
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;

    return (
      readOrderProductImageValue(record.image_url) ||
      readOrderProductImageValue(record.thumbnail_url) ||
      readOrderProductImageValue(record.main_image_url) ||
      readOrderProductImageValue(record.url) ||
      ""
    );
  }

  if (typeof value !== "string") {
    return "";
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return "";
  }

  // [2026-07-23] data:image URL 허용 — 촬영하기/자동생성 썸네일이 dataURL로 저장되는데
  //   기존엔 http·/ 만 인정해 고객 카드에서 안 보였음(표시 전용 수정)
  if (trimmed.startsWith("http") || trimmed.startsWith("/") || trimmed.startsWith("data:image/")) {
    return trimmed;
  }

  try {
    return readOrderProductImageValue(JSON.parse(trimmed));
  } catch {
    return "";
  }
}

const normalizeDetailImages = (value: unknown): string[] => {
  if (!value) return [];
  const arr: unknown[] = Array.isArray(value) ? value
    : (typeof value === "string" ? (() => { try { const p = JSON.parse(value); return Array.isArray(p) ? p : [value]; } catch { return [value]; } })() : []);
  return arr.map((v) => readOrderProductImageValue(v)).filter(Boolean);
};

// [2026-11-06 사장님 「담으면 세부상품 사진이 아니라 브랜드 썸네일이 나와」] 브랜드 묶음 상품이면
//   주문 줄 이름(세부상품명)으로 그 세부상품 사진을 찾는다(관리자 화면과 같은 lib/orderItemPhoto 규칙). 못 찾으면 예전처럼 대표사진.
//   표시 전용 — 담기·재고·금액 무관.
function orderItemDisplayImage(product: any, item: { product_name?: unknown; color?: unknown }): string {
  if (product) {
    try {
      const r = resolveOrderItemPhoto(product as Record<string, unknown>, { productName: item.product_name, color: item.color });
      if (r.source === "detail" && r.url) return r.url;
    } catch { /* 예전 규칙으로 */ }
  }
  return product ? pickOrderProductImageUrl(product) : "";
}

function pickOrderProductImageUrl(product: any): string {
  return (
    readOrderProductImageValue(product?.image_url) ||
    readOrderProductImageValue(product?.thumbnail_url) ||
    readOrderProductImageValue(product?.main_image_url) ||
    readOrderProductImageValue(product?.product_image_url) ||
    readOrderProductImageValue(product?.image_urls) ||
    readOrderProductImageValue(product?.images) ||
    readOrderProductImageValue(product?.product_images) ||
    readOrderProductImageValue(product?.product_note) ||
    ""
  );
}

// P4 상품카드용 — 방송중 배지(고정상품) / 품절(재고관리 ON + 재고 0) 판정 (읽기 전용)
function readOrderNoteObject(product: any): any {
  let note = product?.product_note;
  if (typeof note === "string") {
    try {
      note = JSON.parse(note);
    } catch {
      note = null;
    }
  }
  return note && typeof note === "object" ? note : null;
}

// [2026-09-20 사장님] 「위젯 고정하면 고객 페이지에서도 제일 처음 보여야 하는 것 아니냐」
//   예전엔 products.is_pinned 를 봤다. 그런데 관리자 📌 고정은 2026년 어느 시점부터
//   broadcasts.widget_pin_* 에만 저장한다(AdminLiveProductManagePopup.tsx 1194·1291행).
//   → is_pinned 는 아무도 안 쓰는 «죽은 값»이 됐고, 고객 화면의 정렬·「라이브 소개중」 배지가
//     통째로 먹통이었다. 이제 «지금 방송에 고정된 상품 id»와 대조한다.
function isPinnedOrderProduct(product: any, livePinnedProductId: string): boolean {
  const pinId = String(livePinnedProductId || "").trim();
  if (!pinId) return false;
  return String(product?.id ?? "").trim() === pinId;
}

// [2026-07-09 사장님 지침] 사이즈는 항상 "36(S)" 형태로 보여준다.
//   ⚠️ 표시 전용 — 저장되는 값(주문 옵션·재고 variant 키)은 원래 값 그대로다.
//      (라벨만 바꾸므로 기존 주문/재고와 절대 안 어긋난다)
// [2026-07-10 사장님 지침] 36/38/40 세 개만 괄호로 알파벳 병기.
//   - 4·6·8·10·12(버버리 숫자 사이즈), S/M/L/XL/2XL(문자 사이즈), 250(신발) 등은 원문 그대로 표시.
//   - 이전엔 문자 S를 "36(S)"로 되돌려 표기해, 실제로는 S/M/L인 상품에 없는 숫자 사이즈가 보였다(버그).
// [2026-10-22 사장님 지시] 괄호 알파벳 병기 폐지 — 사이즈는 관리자가 적은 그대로만(36·38·40·4·6·8 모두). 표시 전용.
const SIZE_NUM_TO_LETTER: Record<string, string> = {};
function sizeDisplayLabel(raw: unknown): string {
  const v = String(raw ?? "").trim();
  if (!v) return "";
  if (SIZE_NUM_TO_LETTER[v]) return `${v}(${SIZE_NUM_TO_LETTER[v]})`;
  return v; // 그 외 사이즈는 저장된 그대로
}

// [2026-11-29 사장님] 공개예정 — 상품 폼 「공개예정」 체크(product_note.coming_soon). 표시·담기 막기만, 재고·돈 무관.
function isComingSoonOrderProduct(product: any): boolean {
  return readOrderNoteObject(product)?.coming_soon === true;
}

function isSoldOutOrderProduct(product: any): boolean {
  const note = readOrderNoteObject(product);
  if (note?.stock_management_enabled !== true) return false; // 재고관리 OFF면 품절 처리 안 함(주문 막지 않음)

  // 옵션별 재고가 있으면 → 모든 옵션 stock<=0인지 체크
  const variants = Array.isArray(note?.stock_variants) ? note.stock_variants : [];
  if (variants.length > 0) {
    return variants.every((v: any) => Number(v.stock ?? 0) <= 0);
  }

  // 옵션 없는 상품 → 기존대로 전체 stock 체크
  const stock = Number(product?.stock ?? product?.total_stock);
  return Number.isFinite(stock) && stock <= 0;
}

// 재고 임박 표시 전용(읽기만·주문/재고 로직 무관)
// ※2026-07-05 사장님 지침: 옵션 상품은 "합산(총재고)" 표시 안 함 — 임박한 옵션만 옵션별로 표시.
// 옵션 없는(총재고) 상품 전용: 재고관리 중이고 남은 수량 1~5개일 때만 숫자 반환
function lowStockRemainOrderProduct(product: any, reservedQty = 0, maxRemain = 5): number | null {
  const note = readOrderNoteObject(product);
  if (note?.stock_management_enabled !== true) return null;
  const variants = Array.isArray(note?.stock_variants) ? note.stock_variants : [];
  if (variants.length > 0) return null; // 옵션 상품은 합산 표시 금지 → lowStockOptionsOrderProduct가 담당
  const stock = Number(product?.stock ?? product?.total_stock);
  if (!Number.isFinite(stock)) return null;
  // [재고 홀드] 다른 고객이 담아둔(예약) 수량 반영 — 표시 전용
  const remain = Math.max(0, stock - Math.max(0, Number(reservedQty) || 0));
  return remain >= 1 && remain <= maxRemain ? remain : null;
}

// 옵션 상품 전용: 재고 1~5개인 "임박 옵션"만 [{label, stock}]로 반환 (재고관리 중일 때만)
function lowStockOptionsOrderProduct(product: any, reservedOf?: (color: unknown, size: unknown) => number, maxRemain = 5): Array<{ label: string; stock: number; color: string; size: string }> {
  const note = readOrderNoteObject(product);
  if (note?.stock_management_enabled !== true) return [];
  const variants = Array.isArray(note?.stock_variants) ? note.stock_variants : [];
  if (variants.length === 0) return [];
  const norm = (s: unknown) => {
    const t = String(s ?? "").trim();
    return t === "없음" ? "" : t;
  };
  return variants
    .map((v: any) => ({
      label: [norm(v.color), norm(v.size)].filter(Boolean).join("/") || "기본",
      color: norm(v.color),
      size: norm(v.size),
      // [재고 홀드] 다른 고객 예약 수량 차감 — 표시 전용
      stock: Number(v.stock ?? 0) - Math.max(0, Number(reservedOf ? reservedOf(v.color, v.size) : 0) || 0),
    }))
    .filter((x: { stock: number }) => Number.isFinite(x.stock) && x.stock >= 1 && x.stock <= maxRemain);
}

// ─────────────────────────────────────────────────────────────
// [조합형 옵션 · 2026-07-22] 세부상품(종류) 상품 헬퍼 — 표시/담기 단가 계산 전용.
//   구조: 세부상품명을 기존 color 옵션 자리에 그대로 사용 → 재고차감 RPC(product_inventory_variants
//   (product_id, color, size) 키)·선점·품절·중복체크는 기존 검증된 경로 100% 재사용(무변경).
//   추가금만 product_note.option_pricing({세부상품명: 추가금})에서 읽어 담기 시 단가에 더한다.
//   조합형이 아닌 상품(combo_mode !== true)은 전부 null/0 반환 → 기존 동작 완전 동일.
// ─────────────────────────────────────────────────────────────
// [2026-08-10 3단 옵션] 관리자에서 "세부상품 + 색상/사이즈"를 함께 쓴 상품만 여기서 정보를 돌려준다.
//   재고 키는 여전히 (color, size) 2칸이며, 3단일 때 color 칸에 "세부상품 / 색상"이 합쳐져 저장돼 있다.
//   option_axes 가 없는 기존 상품(세부상품만 / 색상+사이즈)은 항상 null → 기존 동작 100% 동일.
const ORDER_AXIS_JOIN = " / ";
function readOrderAxes3(product: unknown): { detailLabel: string; detailNames: string[] } | null {
  const note = readOrderNoteObject(product);
  const axes = (note as any)?.option_axes;
  if (!Array.isArray(axes) || axes.length === 0) return null;
  const detailAxis = axes.find((a: any) => a?.key === "detail");
  const hasColorOrSize = axes.some((a: any) => a?.key === "color" || a?.key === "size");
  if (!detailAxis || !hasColorOrSize) return null;
  const rawNames = Array.isArray((note as any)?.combo_detail_values) && (note as any).combo_detail_values.length > 0
    ? (note as any).combo_detail_values
    : (Array.isArray(detailAxis.values) ? detailAxis.values : []);
  const detailNames = rawNames.map((x: any) => String(x ?? "").trim()).filter(Boolean);
  if (detailNames.length === 0) return null;
  return { detailLabel: String(detailAxis.label || "세부상품").trim() || "세부상품", detailNames };
}

function readComboInfoOrderProduct(product: unknown): { names: string[]; pricing: Record<string, number>; maxPlus: number } | null {
  const note = readOrderNoteObject(product);
  if ((note as any)?.combo_mode !== true) return null;
  const pricingRaw = (note as any)?.option_pricing;
  const pricing: Record<string, number> = {};
  if (pricingRaw && typeof pricingRaw === "object" && !Array.isArray(pricingRaw)) {
    for (const key of Object.keys(pricingRaw)) {
      const v = Math.max(0, Math.floor(Number((pricingRaw as any)[key]) || 0));
      pricing[String(key).trim()] = v;
    }
  }
  // [3단] color_options 자리는 "색상"이 차지하므로 세부상품 목록은 combo_detail_values 에서 읽는다.
  const axes3 = readOrderAxes3(product);
  if (axes3) {
    // [2026-11-07 사장님 「엑셀에 없는 초코바나나가 왜 보여」] 관리자가 숨긴 세부상품(combo_hidden)은 손님 목록에서 뺀다.
    //   예전엔 combo_detail_values 를 그대로 보여 줘서, 상품 폼 저장 없이 숨김만 바뀐 묶음은 숨긴 세부상품이 계속 보였다.
    //   다 숨겨져 비면 예전 그대로(묶음 자체 노출 판단은 상품 상태가 함) — 표시 전용, 금액·재고 무접촉.
    const hidden3 = new Set(Array.isArray((note as any)?.combo_hidden) ? (note as any).combo_hidden.map((x: any) => String(x ?? "").trim()) : []);
    const visible3 = axes3.detailNames.filter((n) => !hidden3.has(n));
    const names3 = visible3.length > 0 ? visible3 : axes3.detailNames;
    const maxPlus3 = names3.reduce((m, n) => Math.max(m, Number(pricing[n] || 0)), 0);
    return { names: names3, pricing, maxPlus: maxPlus3 };
  }
  // 노출 세부상품 = color_options (숨김 처리된 세부상품은 stock_variants에만 존재)
  const rawList = (product as any)?.color_options;
  let names: string[] = [];
  if (Array.isArray(rawList)) {
    names = rawList.map((x: any) => String(x ?? "").trim()).filter(Boolean);
  } else if (typeof rawList === "string" && rawList.trim()) {
    try {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) names = parsed.map((x: any) => String(x ?? "").trim()).filter(Boolean);
    } catch { /* 무시 — 아래 stock_variants 폴백 */ }
  }
  if (names.length === 0) {
    const variants = Array.isArray((note as any)?.stock_variants) ? (note as any).stock_variants : [];
    const hidden = Array.isArray((note as any)?.combo_hidden) ? (note as any).combo_hidden.map((x: any) => String(x ?? "").trim()) : [];
    names = variants
      .map((v: any) => String(v?.color ?? "").trim())
      .filter((n: string) => n && !hidden.includes(n));
  }
  const maxPlus = names.reduce((m, n) => Math.max(m, Number(pricing[n] || 0)), 0);
  return { names, pricing, maxPlus };
}

// [2026-08-11] 세부상품별 대표사진 { 세부상품명: URL } — 관리자에서 넣은 옵션별 이미지.
//   없으면 빈 객체 → 기존 상품은 아무 변화 없음.
function readComboPhotosOrderProduct(product: unknown): Record<string, string> {
  const note = readOrderNoteObject(product);
  const raw = (note as any)?.detail_photos;
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const key of Object.keys(raw)) {
      const url = String((raw as any)[key] ?? "").trim();
      if (url) out[String(key).trim()] = url;
    }
  }
  return out;
}

// [2026-09-03 사장님 요청] 색상별 사진 { 색상: URL } — note.color_photos.
//   없으면 빈 객체 → 기존 상품은 아무 변화 없음(표시 전용, 주문·재고 로직 무관).
function readColorPhotosOrderProduct(product: unknown): Record<string, string> {
  const note = readOrderNoteObject(product);
  const raw = (note as any)?.color_photos;
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const key of Object.keys(raw)) {
      const url = String((raw as any)[key] ?? "").trim();
      if (url) out[String(key).trim()] = url;
    }
  }
  return out;
}

type BrandGroupDetailOption = {
  colors: string[];
  sizes: string[];
  variants: Array<{ color: string; size: string }>;
};

type BrandGroupMeta = {
  enabled: boolean;
  brandKo: string;
  brandEn: string;
  detailCategories: Record<string, string>;
  detailOptions: Record<string, BrandGroupDetailOption>;
  detailPhotoSets: Record<string, string[]>;
};

// [해외원정 의류] 한 브랜드를 대표 카드 1개로 보여주고, 실제 상품은 세부상품으로 고르는 구조.
// 기존 조합형 상품에는 brand_group 키가 없으므로 아무 변화가 없다.
function readBrandGroupOrderProduct(product: unknown): BrandGroupMeta | null {
  const note = readOrderNoteObject(product) as Record<string, unknown> | null;
  const raw = note?.brand_group;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.enabled !== true) return null;

  const detailCategoriesRaw = record.detail_categories;
  const detailCategories: Record<string, string> = {};
  if (detailCategoriesRaw && typeof detailCategoriesRaw === "object" && !Array.isArray(detailCategoriesRaw)) {
    for (const [name, category] of Object.entries(detailCategoriesRaw as Record<string, unknown>)) {
      const key = String(name || "").trim();
      const value = String(category || "").trim();
      if (key && value) detailCategories[key] = value;
    }
  }

  const detailOptionsRaw = record.detail_options;
  const detailOptions: Record<string, BrandGroupDetailOption> = {};
  if (detailOptionsRaw && typeof detailOptionsRaw === "object" && !Array.isArray(detailOptionsRaw)) {
    for (const [name, optionValue] of Object.entries(detailOptionsRaw as Record<string, unknown>)) {
      if (!optionValue || typeof optionValue !== "object" || Array.isArray(optionValue)) continue;
      const optionRecord = optionValue as Record<string, unknown>;
      const cleanList = (value: unknown) => Array.isArray(value)
        ? Array.from(new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean)))
        : [];
      const variants = Array.isArray(optionRecord.variants)
        ? optionRecord.variants
            .filter((item) => item && typeof item === "object")
            .map((item) => {
              const variant = item as Record<string, unknown>;
              return { color: String(variant.color ?? "").trim(), size: String(variant.size ?? "").trim() };
            })
        : [];
      detailOptions[String(name || "").trim()] = {
        colors: cleanList(optionRecord.colors),
        sizes: cleanList(optionRecord.sizes),
        variants,
      };
    }
  }

  const detailPhotoSetsRaw = note?.detail_photo_sets;
  const detailPhotoSets: Record<string, string[]> = {};
  if (detailPhotoSetsRaw && typeof detailPhotoSetsRaw === "object" && !Array.isArray(detailPhotoSetsRaw)) {
    for (const [name, value] of Object.entries(detailPhotoSetsRaw as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const photos = Array.from(new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean)));
      if (photos.length > 0) detailPhotoSets[String(name || "").trim()] = photos;
    }
  }

  return {
    enabled: true,
    brandKo: normalizeBrandKorean(String(record.brand_ko || "")),
    brandEn: String(record.brand_en || "").trim(),
    detailCategories,
    detailOptions,
    detailPhotoSets,
  };
}

// 담기/시트 단가용: 선택된 세부상품의 추가금(조합형 아니면 항상 0 → 기존 상품 경로 무영향)
function comboPlusOfOrderProduct(product: unknown, color?: string): number {
  const info = readComboInfoOrderProduct(product);
  if (!info) return 0;
  const key = String(color ?? "").trim();
  // 1) 정확히 일치하는 키가 있으면 그대로 (= 기존 상품·기존 동작 100% 동일)
  if (Object.prototype.hasOwnProperty.call(info.pricing, key)) {
    return Math.max(0, Math.floor(Number(info.pricing[key] || 0)));
  }
  // 2) [2026-08-10 3단] color 칸이 "세부상품 / 색상"으로 합쳐진 경우 앞부분(세부상품)으로 추가금을 찾는다.
  //    이걸 안 하면 3단 상품이 추가금 0원으로 담기는 돈 사고가 난다.
  const at = key.indexOf(ORDER_AXIS_JOIN);
  if (at >= 0) {
    const detailKey = key.slice(0, at).trim();
    return Math.max(0, Math.floor(Number(info.pricing[detailKey] || 0)));
  }
  return 0;
}

// ─────────────────────────────────────────────────────────────
// [무료나눔 · 2026-07-22] 0원 상품(선물) — note.free_product===true && price===0 인 "등록상품"만
//   0원 담기/제출을 허용한다. 직접입력·일반상품의 "1원 미만 제출 금지" 정책(20행)은 그대로 유지.
//   가격 비움(손님 직접입력 상품)과는 별개 플래그라 기존 직접입력형 상품 동작 무변경.
// ─────────────────────────────────────────────────────────────
function isFreeOrderProduct(product: unknown): boolean {
  const note = readOrderNoteObject(product);
  if ((note as any)?.free_product !== true) return false;
  return Number((product as any)?.price || 0) === 0;
}

// 상품 검색이 세부상품명(예: "탐다오")으로도 잡히게 — 표시(필터) 전용
function comboNamesMatchOrderProduct(product: unknown, query: string): boolean {
  const info = readComboInfoOrderProduct(product);
  if (!info) return false;
  const q = normalizeSuggestionText(query);
  if (!q) return false;
  return info.names.some((n) => productSearchMatches(n, q));
}



function OrderInputClearButton({
  show,
  label,
  onClear,
}: {
  show: boolean;
  label: string;
  onClear: () => void;
}) {
  if (!show) return null;

  return (
    <button
      type="button"
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClear}
      className="absolute right-2 top-1/2 z-10 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-slate-200 text-xs font-black leading-none text-slate-500 active:scale-95"
    >
      ×
    </button>
  );
}


function readRegisteredProductOptionText(value: unknown): string {
  if (value == null) return "";

  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const text = readRegisteredProductOptionText(item);
      if (text) return text;
    }

    return "";
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const priorityKeys = ["value", "label", "name", "text", "title", "option"];

    for (const key of priorityKeys) {
      const text = readRegisteredProductOptionText(record[key]);
      if (text) return text;
    }
  }

  return "";
}

function pickRegisteredProductOptionText(product: BroadcastProduct, keys: string[]): string {
  const record = product as unknown as Record<string, unknown>;
  const note = parseProductSuggestionNote(product.product_note) as Record<string, unknown>;
  const sources = [record, note];

  for (const source of sources) {
    for (const key of keys) {
      const text = readRegisteredProductOptionText(source[key]);
      if (text) return text;
    }
  }

  return "없음";
}


function normalizeOrderProductRow(product: any): BroadcastProduct {
  const price = Number(product?.price ?? product?.sale_price ?? product?.selling_price ?? 0);

  return {
    id: product?.id,
    __linked_order_sources: product?.__linked_order_sources,
    __linked_brand_parent: product?.__linked_brand_parent,
    product_name: String(product?.product_name ?? product?.name ?? ""),
    price: Number.isFinite(price) ? price : 0,
    stock: Number(product?.stock ?? 0),
    combine_shipping: String(product?.combine_shipping ?? 'Y'),
    product_note: product?.product_note ?? product?.note ?? product?.memo ?? "",
    description: String(product?.description ?? ""),
    detail_description: String(product?.detail_description ?? ""),
    product_description: String(product?.product_description ?? ""),
    detail_image_urls: product?.detail_image_urls ?? product?.detailImageUrls ?? product?.detail_images ?? null,
    images: product?.images ?? null,
    product_images: product?.product_images ?? null,
    is_pinned: Boolean(product?.is_pinned) || Boolean(product?.pinned),
    pinned: Boolean(product?.pinned) || Boolean(product?.is_pinned),
    pinned_at: String(product?.pinned_at ?? ""),
    sort_order: Number(product?.sort_order ?? product?.display_order ?? 999999),
    display_order: Number(product?.display_order ?? product?.sort_order ?? 999999),
    // 쇼핑몰 진열(관리자 쇼핑몰 진열 탭) 신호 — 고객 그리드가 방송 OFF일 때 읽는다(보존만).
    in_shop: product?.in_shop ?? false,
    mall_sort_order: Number(product?.mall_sort_order ?? 999999),
    created_at: String(product?.created_at ?? ""),
    updated_at: String(product?.updated_at ?? ""),
    status: String(product?.status ?? "판매중"),
    is_visible: product?.is_visible ?? null,
    product_type: String(product?.product_type ?? ""),
    shipping_type: String(product?.shipping_type ?? product?.delivery_type ?? ""),
    badge_type: String(product?.badge_type ?? "none"),
    badge_types:
      Array.isArray((product as any)?.badge_types) && (product as any).badge_types.length
        ? (product as any).badge_types.map((x: any) => String(x))
        : product?.badge_type && product.badge_type !== "none"
          ? [String(product.badge_type)]
          : [],
    // 옵션/없음입력 토글 신호: 고객 옵션 판단(getRegisteredOptionMode)이 읽을 수 있게 그대로 통과시킨다.
    color_options: product?.color_options ?? null,
    size_options: product?.size_options ?? null,
    size_option_enabled: product?.size_option_enabled ?? null,
    color_option_enabled: product?.color_option_enabled ?? null,
    color: product?.color ?? null,
    size: product?.size ?? null,
    colors: product?.colors ?? null,
    sizes: product?.sizes ?? null,
    product_colors: product?.product_colors ?? null,
    product_sizes: product?.product_sizes ?? null,
    // [2026-09-20 버그수정] 판매 집계 컬럼 4개.
    //   이 함수는 필요한 필드만 «새 객체로» 옮겨 담는데 여기에 없으면 통째로 사라진다.
    //   그래서 최다판매·인기(순위)·요즘잘나가요·재구매 배지가 하나도 안 뜨고 있었다.
    //   (DB에도 값이 있고 화면 코드도 배포됐는데 중간에서 잘렸던 것)
    sold_qty_total: Number(product?.sold_qty_total ?? 0),
    sold_qty_30d: Number(product?.sold_qty_30d ?? 0),
    repeat_buyer_count: Number(product?.repeat_buyer_count ?? 0),
    sales_rank_pct: product?.sales_rank_pct ?? null,
    image_url: pickOrderProductImageUrl(product),
  } as BroadcastProduct;
}



export default function OrderPage() {
  // [2026-09-08] 손님에게 보여주는 입금계좌 — 설정 › 상점 정보. 표시·복사 전용(입금 판정과 무관).
  const shopInfo = useShopInfo();
  // [2026-10-23] 주문에 기록된 계좌가 없을 때 보여줄 계좌 = 설정 「고객별 계좌 노출 방식」(예전엔 무조건 기존 계좌)
  const guideBank = useGuideBank();
  const GUIDE_BANK = { id: "primary" as const, bankName: guideBank?.bankName || shopInfo.bankName, bankAccount: guideBank?.bankAccount || shopInfo.bankAccount, bankHolder: guideBank?.bankHolder || shopInfo.bankHolder };
  const BANK_NAME = GUIDE_BANK.bankName;
  const BANK_ACCOUNT = GUIDE_BANK.bankAccount;
  const BANK_HOLDER = GUIDE_BANK.bankHolder;
  const [isEditMode, setIsEditMode] = useState(false);
  const [broadcast, setBroadcast] = useState<any | null>(null);
  const [liveProductFormOpen, setLiveProductFormOpen] = useState(false);
  // [2026-09-20] 원래 5811행에 있던 파생값을 여기로 올렸다(값·식 동일).
  //   방송 중 실시간 판매 배지 조회(fetchLiveSales, 3700행대)가 이 값을 써야 하는데
  //   선언이 한참 아래라 «used before its declaration» 타입 오류가 났다.
  //   같은 식을 두 군데 복사하면 나중에 한쪽만 고쳐지는 사고가 나므로 선언을 올려 하나로 유지한다.
  const isBroadcastOn = String(broadcast?.status || "").toUpperCase() === "ON";
  // [2026-11-09 사장님 「방송 대기중 기능」] 방송은 ON 그대로(상품·담기·주문 그대로)인데 잠시 쉬는 중 — 표시만 바꾼다(빨간 점·깜빡임 멈춤, 문구)
  const isBroadcastPaused = (() => {
    if (!isBroadcastOn || !broadcast?.paused_at) return false;
    const paused = new Date(String(broadcast.paused_at)).getTime();
    const started = broadcast?.started_at ? new Date(String(broadcast.started_at)).getTime() : 0;
    return Number.isFinite(paused) && paused >= started; // 옛 방송에 남은 값은 무시(관리자 isBroadcastPausedNow 와 같은 규칙)
  })();
  // [2026-09-20] 지금 방송에서 📌 고정한 상품 id — 카드 배지·정렬이 같이 본다.
  //   broadcasts 를 select("*") 로 이미 읽고 있어 질의가 늘지 않는다.
  const livePinnedProductId = isBroadcastOn ? widgetPinnedProductId(broadcast as any) : "";
  // [2026-08-21] 방송정보 조회가 끝났는지. false(로딩중)를 "방송 꺼짐"으로 오판해
  //   "지금은 방송 전이에요" 배너가 먼저 떴다가 라이브 배너로 바뀌던 깜빡임 방지. 표시 전용.
  const [broadcastLoaded, setBroadcastLoaded] = useState(false);
  // [2026-11-09] 「방송 보며 주문」 — 설정·손님이 고른 화면(null = 아직 안 정함)·「OO님이 주문했어요」 알림
  const [liveWatchSetting, setLiveWatchSetting] = useState<LiveWatchSetting>(LIVE_WATCH_DEFAULT);
  const [liveViewOn, setLiveViewOn] = useState<boolean | null>(null);
  // [2026-11-10] 방송 화면 «쓰는 법» 창이 떠 있는 동안 다른 안내 팝업은 기다린다
  const [liveGuideOpen, setLiveGuideOpen] = useState(false);
  // [2026-11-29 사장님 01:56] 주문 이력이 한 번도 없는 손님 = 방송 화면 들어올 때마다 「주문 방법」 안내(건너뛰기 가능). 읽기만(개수만 셈).
  const [liveNeverOrdered, setLiveNeverOrdered] = useState(false);
  // First paint (including server HTML) stays covered until the initial view is decided.
  const [liveBootCover, setLiveBootCover] = useState(true);
  const [liveBootSlow, setLiveBootSlow] = useState(false);
  // Display readiness only; the existing operator/test-order decision is unchanged.
  const [liveViewerRolePhone, setLiveViewerRolePhone] = useState<string | null>(null);
  const liveReadPrefetch = useRef<ReturnType<typeof createLiveReadPrefetch> | null>(null);
  if (!liveReadPrefetch.current) liveReadPrefetch.current = createLiveReadPrefetch(async (url) => {
    const res = await fetch(url, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok || !json?.ok) throw new Error("Live read failed");
    return json;
  });
  const [liveOrderToasts, setLiveOrderToasts] = useState<LiveWatchOrderToast[]>([]);
  // [2026-11-10 ③] 사이트 채팅(방송 보며 주문 화면 안에서만)
  const [liveChatMessages, setLiveChatMessages] = useState<LiveChatMessage[]>([]);
  const [liveChatNotice, setLiveChatNotice] = useState("");
  // [2026-12-05 셀빗 참고] 방송 입장 전 필독 공지(서버 live_chat_v1.entry) — 비면 안 뜸
  const [liveEntryNotice, setLiveEntryNotice] = useState("");
  const [liveChatPinned, setLiveChatPinned] = useState<LiveChatMessage | null>(null);
  const [liveChatEnabled, setLiveChatEnabled] = useState(false);
  // [2026-11-10] 채팅 이모티콘 — 켜진 목록(그림 그리기) + 이 손님이 쓸 수 있는지(서버 판정)
  const [liveChatEmojis, setLiveChatEmojis] = useState<ChatEmoji[]>([]);
  const [liveChatCanEmoji, setLiveChatCanEmoji] = useState(false);
  // [2026-11-10] 방송 화면 왼쪽 위 시청자 수(유튜브 동시 시청자, 30초마다 읽음)
  const [liveViewers, setLiveViewers] = useState<number | null>(null);
  const [liveSiteViewers, setLiveSiteViewers] = useState<number | null>(null);
  // [2026-11-12 사장님 22:34] 방송 화면을 지금 열어 둔 사람(눈 그림 숫자) — liveSiteViewers 는 사이트 전체 접속
  const [liveWatchingViewers, setLiveWatchingViewers] = useState<number | null>(null);
  // 주문 소식 처리(효과 안)에서 지금 채팅이 켜졌는지 보려고
  const liveChatEnabledRef = useRef(false);
  useEffect(() => { liveChatEnabledRef.current = liveChatEnabled; }, [liveChatEnabled]);
  // [2026-11-10] 루루동이AI 알림 글(이 화면에만 끼워 넣는 줄 — DB 안 씀). 번호 = 지금 마지막 글 번호 + 소수점 → 다음 진짜 글보다 앞에 섬
  const liveLocalSeq = useRef(0);
  const liveCartHintFor = useRef("");
  const addLiveBotLine = useCallback((bid: string, text: string, ref: string) => {
    setLiveChatMessages((prev) => {
      const maxId = prev.reduce((m, x) => (x.id < 9_000_000_000_000 ? Math.max(m, Math.floor(x.id)) : m), 0);
      liveLocalSeq.current = (liveLocalSeq.current % 400) + 1;
      const line: LiveChatMessage = { id: maxId + 0.5 + liveLocalSeq.current / 1000, broadcastId: bid, nickname: LIVE_CHAT_BOT_NICK, body: text, createdAt: new Date().toISOString(), hidden: false, badge: "bot", pinned: false, botRef: ref, avatar: "" };
      return mergeChat(prev, [line]);
    });
  }, []);
  const [productListState, setProductListState] = useState<"loading" | "ready" | "error">("loading");
  const [broadcastProducts, setBroadcastProducts] = useState<BroadcastProduct[]>([]);
  const [groupBuyQuickProductsFromCatalog, setGroupBuyQuickProductsFromCatalog] = useState<BroadcastProduct[]>([]);
  // 쇼핑몰 열기/닫기(settings.shop_open) — 방송 OFF일 때만 영향. 기본 열림.
  const [shopOpen, setShopOpen] = useState(true);
  const [productSearchOpenIndex, setProductSearchOpenIndex] = useState<number | null>(null);
  const [productSearchText, setProductSearchText] = useState("");
  const [topProductSearchText, setTopProductSearchText] = useState("");
  const [showAllGroupBuyQuickProducts, setShowAllGroupBuyQuickProducts] = useState(false);

  useEffect(() => {
    const handleProductSearchOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;

      if (target?.closest("[data-ruru-product-search-area]")) {
        return;
      }

      // 직접입력 추천 드롭다운만 닫는다. (메인 상품검색어는 비우지 않음)
      //   기존엔 setProductSearchText("")까지 해서, 담기 버튼(검색영역 밖) 탭 시
      //   pointerdown으로 검색이 지워지고 목록이 전체로 reflow→담기 클릭이 빗나가
      //   "초기화면으로 튀고 안 담김" 버그가 있었음.
      setProductSearchOpenIndex(null);
    };

    document.addEventListener("pointerdown", handleProductSearchOutsidePointerDown);

    return () => {
      document.removeEventListener("pointerdown", handleProductSearchOutsidePointerDown);
    };
  }, []);


  const [youtubeNickname, setYoutubeNickname] = useState("");
  // [채팅주문 4단계] 「채팅으로 주문하셨죠?」 배너 — 표시 전용. 설정 OFF/방송 OFF/해당 없음이면 렌더 0(기존 화면 무변화).
  const [chatClaimRows, setChatClaimRows] = useState<any[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [zipcode, setZipcode] = useState("");
  const [address, setAddress] = useState("");
  const [detailAddress, setDetailAddress] = useState("");
  // 받는사람(배송) — 주문자(입금/포인트 매칭 기준)와 분리. 비면 주문자 값으로 fallback.
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [requestMemo, setRequestMemo] = useState("");

  const [pin, setPin] = useState("");
  const [autoSaveInfo, setAutoSaveInfo] = useState(true);
  const [hasSavedInfo, setHasSavedInfo] = useState(false);
  // [㉜] 손님화면 모양 스위치 — ?ui=v2 켜기("1") / ?ui=v1 끄기("0")(이 브라우저에만 저장). 저장값 없으면 UI_V2_DEFAULT.
  //   서버 렌더와 첫 화면을 맞추려고 처음엔 기본값, 화면이 뜬 뒤에 저장값을 읽는다(기본값과 다른 쪽을 고른 사람만 잠깐 깜빡일 수 있음).
  const [uiV2, setUiV2] = useState(UI_V2_DEFAULT);
  // [㉜ 3단계] 주문서 확인 창 새 모양 — ?preview=s3 브라우저만(기본값 UI_PREVIEW_DEFAULTS.s3). 새 모양(v2) 켜진 손님에게만.
  const [previewS3, setPreviewS3] = useState<boolean>(UI_PREVIEW_DEFAULTS.s3);
  const uiS3 = uiV2 && previewS3;
  // [㉜ 5단계] 나머지 손님 창(주소 검색·직접 입력·주문 방법·방송 알림·문의하기·확인창·접속 팝업) 새 모양 — ?preview=s5 (기본값 UI_PREVIEW_DEFAULTS.s5)
  const [previewS5, setPreviewS5] = useState<boolean>(UI_PREVIEW_DEFAULTS.s5);
  const uiS5 = uiV2 && previewS5;
  // [㊴ 6단계] 첫 화면 정리(띠 1줄·카드 배지 글자 2개·카드 전체 탭=옵션 창) — ?preview=s6 (기본값 UI_PREVIEW_DEFAULTS.s6)
  const [previewS6, setPreviewS6] = useState<boolean>(UI_PREVIEW_DEFAULTS.s6);
  const uiS6 = uiV2 && previewS6;
  // [㊶ 7단계] 첫 화면 다듬기(좌우 여백 16px 한 줄·포인트 칩·작게/크게·정렬 테두리·낱말 줄바꿈) — ?preview=s7 (기본값 UI_PREVIEW_DEFAULTS.s7)
  const [previewS7, setPreviewS7] = useState<boolean>(UI_PREVIEW_DEFAULTS.s7);
  // [2026-11-26] 색 시안 미리보기 — ?preview=tb(B 따뜻한 흰+초록) / ?preview=tc(C 겨울) 브라우저만. 손님 기본 꺼짐. 색·장식만(동작 무변경).
  const [themePreview, setThemePreview] = useState<CustomerThemeAttr>("");
  // [2026-11-26 VER 3] 관리자 설정 «손님 화면 테마»(customer_theme) — ?preview 로 직접 고른 브라우저는 그 값 우선(lib/customerTheme).
  const themeSettingRef = useRef<CustomerTheme>("basic");
  const themePickRef = useRef<{ explicit: boolean; tb: boolean; tc: boolean; td: boolean } | null>(null);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    if (themePreview) root.dataset.ruruTheme = themePreview; else delete root.dataset.ruruTheme;
    return () => { delete root.dataset.ruruTheme; };
  }, [themePreview]);
  const uiS7 = uiV2 && previewS7;
  // [2026-10-25 사장님 「PC로 들어오면 PC 모양」] 화면 폭 1024px 이상 + ?preview=pc(기본값 UI_PREVIEW_DEFAULTS.pc)일 때만 PC 모양.
  //   폰(폭 1024 미만)은 이 값과 무관하게 지금 화면 그대로. 모양만 — 담기·장바구니·금액·주문 제출 무관.
  const [previewPc, setPreviewPc] = useState<boolean>(UI_PREVIEW_DEFAULTS.pc);
  const isDesktopWidth = useIsDesktop();
  const uiPc = uiS7 && previewPc && isDesktopWidth;
  // [2026-10-25 PC 오른쪽 담은 상품 칸] 폭 1312 이상이면 상품 4열, 그보다 좁으면 3열(오른쪽 칸 320px 자리).
  const isWidePcWidth = useIsDesktop(1312);
  const pcCols = isWidePcWidth ? 4 : 3;
  const pageMax = uiPc ? "1280px" : "560px";
  // PC 모양: 아래 꽉 찬 장바구니 바 → 가운데 떠 있는 바(아래 메뉴가 위로 올라가서 바닥에서 24px)
  const withPcBar = (style: CSSProperties): CSSProperties => (uiPc
    ? { ...style, left: "50%", right: "auto", transform: "translateX(-50%)", width: "min(560px, calc(100% - 32px))", bottom: "24px", borderRadius: "16px", border: "1px solid #E5E5E5", boxShadow: "0 8px 24px rgba(0,0,0,0.10)" }
    : style);
  useEffect(() => {
    setUiV2(readCustomerUiV2()); // [2026-11-29] 예전 모양 폐지 — 늘 새 모양
    setPreviewS3(readCustomerUiPreview("s3"));
    setPreviewS5(readCustomerUiPreview("s5"));
    setPreviewS6(readCustomerUiPreview("s6"));
    setPreviewS7(readCustomerUiPreview("s7"));
    { const tb = readCustomerUiPreview("tb"); const tc = readCustomerUiPreview("tc"); const td = readCustomerUiPreview("td");
      let explicit = false; try { explicit = window.localStorage.getItem("ruru_preview_tb") === "1" || window.localStorage.getItem("ruru_preview_tc") === "1" || window.localStorage.getItem("ruru_preview_td") === "1"; /* [2026-11-29 사장님 PC 트리 안 보임] 예전 ?preview=notheme(0·0) 기록이 관리자 테마를 막던 것 — 켠 것만 우선 */ } catch { /* 기본 */ }
      themePickRef.current = { explicit, tb, tc, td };
      setThemePreview(resolveCustomerThemeAttr(themeSettingRef.current, explicit, tb, tc, td)); }
    setPreviewPc(readCustomerUiPreview("pc"));
  }, []);
  // [㉜ 2단계] 옵션 창 등 스타일이 많은 화면의 새 모양 정리(로즈→흑백·13px 미만→13px) — 스위치 꺼지면 원래 스타일 그대로.
  const sv = (style: CSSProperties | undefined): CSSProperties | undefined => (uiV2 ? restyleV2(style) : style);
  // [㉜ 3단계] 주문서 확인 창 정리(로즈→흑백·13px 미만→13px) — 미리보기 꺼지면 원래 스타일 그대로.
  const s3s = (style: CSSProperties | undefined): CSSProperties | undefined => (uiS3 ? restyleV2(style) : style);
  // [㊵] 전역 CSS(app/globals.css 상품 카드 포커스·누름 테두리)가 새 모양을 알 수 있게 — 표시 전용
  useEffect(() => {
    try { document.documentElement.dataset.ruruUi = uiV2 ? "v2" : "v1"; } catch { /* 무시 */ }
  }, [uiV2]);
  // [㉜ 5단계] 창들 정리(로즈→흑백·13px 미만→13px). 떠 있는 창(팝업·확인창)이라 그림자는 둔다. 꺼지면 원래 그대로.
  const s5s = (style: CSSProperties | undefined): CSSProperties | undefined => (uiS5 ? restyleV2(style, { keepShadow: true }) : style);
  const c5s = (className: string | undefined): string | undefined => (uiS5 ? restyleClassV2(className, { keepShadow: true }) : className);
  const [isEditingCustomerInfo, setIsEditingCustomerInfo] = useState(false);
  const [isCustomerInfoOpen, setIsCustomerInfoOpen] = useState(false);
  const [showSavedCustomerDetail, setShowSavedCustomerDetail] = useState(false);
  const [customerMode, setCustomerMode] = useState<"load" | "new">("load");
  const [loginName, setLoginName] = useState("");
  const [loginPhone, setLoginPhone] = useState("");
  const [kakaoNickname, setKakaoNickname] = useState("");
  const [youtubeNicknameError, setYoutubeNicknameError] = useState("");
  // [2026-09-09 용서린 사고] 닉네임이 겹쳤을 때 «막다른 안내» 대신 갈림길 화면으로 보낸다.
  //   값이 들어 있으면 관문 자리에 OrderNicknameConflictNotice 가 뜬다. 돈/주문 로직 무관 — 화면 전환만.
  const [nicknameConflict, setNicknameConflict] = useState<string>("");
  const [isKakaoLoginReturn, setIsKakaoLoginReturn] = useState(false);
  // [2026-08-21 사장님 지시] 카톡 복귀 직후 DB에서 닉네임을 복원하는 동안(비동기 수백ms)
  //   "닉네임 없음"으로 잠깐 판정돼 닉네임 관문이 깜빡이던 문제 → 복원이 끝날 때까지
  //   로딩 카드를 보여준다. 렌더 게이트만 추가 — 로그인·복원·저장 로직 무변경.
  const [kakaoRestoreChecking, setKakaoRestoreChecking] = useState(false);

  // [사장님 지침 2026-07-06] 결제수단 기본값 = 미선택("") — 고객이 직접 골라야 제출 가능(validate에서 차단)
  const [paymentMethod, setPaymentMethod] = useState<"무통장입금" | "카드결제" | "">("");
  const [items, setItems] = useState<OrderItem[]>([{ ...emptyItem }]);
  const [submitting, setSubmitting] = useState(false);
  // 중복 제출 방지: state는 반영이 느려 연타를 못 막으므로 ref로 즉시 빗장을 건다.
  const submitInFlightRef = useRef(false);
  // 멱등성: 같은 주문의 재시도는 같은 키를 재사용하고, 성공 후에만 다음 주문용으로 비운다.
  const pendingOrderKeyRef = useRef<{
    groupId: string;
    lookupCode: string;
    cartItems?: ReturnType<typeof buildCartHoldSnapshotItem>[];
  } | null>(null);
  const [customerBlockStatus, setCustomerBlockStatus] = useState<CustomerBlockStatus>({
    blocked: false,
    checking: false,
    message: "",
  });
  const [customerNotice, setCustomerNotice] = useState<{
    type: "info" | "success" | "warning" | "error";
    message: string;
  }>({
    type: "info",
    message: "",
  });

  const closeCustomerNotice = () => {
    setCustomerNotice({ type: "info", message: "" });
  };

  const showCustomerNotice = (message: unknown, type?: "info" | "success" | "warning" | "error") => {
    const text = String(message ?? "").trim();

    if (!text) return;

    const autoType =
      type ||
      (text.includes("완료") || text.includes("확인되었습니다") || text.includes("복사") || text.includes("저장되었습니다")
        ? "success"
        : text.includes("오류") || text.includes("실패") || text.includes("없습니다")
          ? "error"
          : "warning");

    setCustomerNotice({ type: autoType, message: text });

    if (typeof window !== "undefined") {
      // 경고/오류(입력 누락 안내 등)는 고객이 충분히 읽도록 더 오래 띄운다.
      const autoHideMs = autoType === "warning" || autoType === "error" ? 6000 : 3200;
      window.setTimeout(() => {
        setCustomerNotice((current) => (current.message === text ? { type: "info", message: "" } : current));
      }, autoHideMs);
    }
  };
  // [2026-08-30] 하단 메뉴 「공지·쪽지」의 안 읽은 개수 — 쪽지함 컴포넌트가 이벤트로 알려준다.
  const [noteUnread, setNoteUnread] = useState(0);
  const [addressSearchOpen, setAddressSearchOpen] = useState(false);
  const addressPickedHandlerRef = useRef<((addr: string, zipcode: string) => void) | null>(null);
  const postcodeDocumentFrameRef = useRef<HTMLDivElement | null>(null);
  const postcodeOverlayTopRef = useRef(0);
  // Preserve the existing X / escape / Android back behavior when leaving the fixed sheet.
  const { requestClose: requestCloseAddressSearch } = useCustomerOverlayClose({
    open: addressSearchOpen,
    onClose: () => {
      setAddressSearchOpen(false);
      addressPickedHandlerRef.current = null;
    },
  });
  const [missingDetailAddressConfirmOpen, setMissingDetailAddressConfirmOpen] = useState(false);
  const PRIVACY_CONSENT_VERSION = "2026-05-24-v1";
  const PRIVACY_CONSENT_STORAGE_KEY = "ruru_privacy_consent_version";
  const [hasPrivacyConsent, setHasPrivacyConsent] = useState(false);
  const [privacyConsentChecked, setPrivacyConsentChecked] = useState(false);
  const [payMissingHint, setPayMissingHint] = useState(false);
  const hasSavedOrderCustomerInfo = Boolean(
    youtubeNickname.trim() && customerName.trim() && customerPhone.trim()
  );
  const [done, setDone] = useState<DoneData | null>(null);
  const [historicalPaymentBankAccount, setHistoricalPaymentBankAccount] = useState<OrderBankAccountSnapshot | null>(null);
  const [copyDone, setCopyDone] = useState(false);
  const [nicknameCopyDone, setNicknameCopyDone] = useState(false);
  const [paymentGuideOpen, setPaymentGuideOpen] = useState(false);
  const [orderSheetOpen, setOrderSheetOpen] = useState(false);
  // [2026-11-09] 주문서 확인 창이 열리면 관리자 「지금 접속」에 「주문서 확인 중」, 제출 없이 닫으면 「주문서 닫음」(신호만 — 주문 로직 무관)
  const orderSheetWasOpenRef = useRef(false);
  useEffect(() => {
    if (orderSheetOpen) { orderSheetWasOpenRef.current = true; setPresenceActivity("sheet"); return; }
    if (!orderSheetWasOpenRef.current) return;
    orderSheetWasOpenRef.current = false;
    const last = readPresenceEvents().slice(-1)[0];
    if (last && last.k === "submitted" && Date.now() - last.at < 5000) return; // 제출로 닫힌 건 「주문 완료」만
    setPresenceActivity("sheet_close");
  }, [orderSheetOpen]);
  const [finalSubmitAcknowledged, setFinalSubmitAcknowledged] = useState(false);
  const [finalSubmitConfirmationEnabled, setFinalSubmitConfirmationEnabled] = useState(true);
  const finalSubmitReady = finalSubmitConfirmationReady(finalSubmitConfirmationEnabled, finalSubmitAcknowledged);
  const [customerInfoEditSheetOpen, setCustomerInfoEditSheetOpen] = useState(false);
  const [customerInfoEditInitialScreen, setCustomerInfoEditInitialScreen] = useState<"info" | "shipping_list" | "shipping_form">("info");
  const [customerInfoEditSnapshot, setCustomerInfoEditSnapshot] = useState<{
    youtubeNickname: string;
    customerName: string;
    customerPhone: string;
    address: string;
    detailAddress: string;
  } | null>(null);
  const [orderLookupOpen, setOrderLookupOpen] = useState(false);
  const [orderLookupLoading, setOrderLookupLoading] = useState(false);
  const [liveAlertOptin, setLiveAlertOptin] = useState(false);
  const [liveAlertSaving, setLiveAlertSaving] = useState(false);
  const [alertSheetOpen, setAlertSheetOpen] = useState(false);

  useEffect(() => {
    if (orderSheetOpen) setFinalSubmitAcknowledged(false);
  }, [orderSheetOpen]);
  const [inquirySheetOpen, setInquirySheetOpen] = useState(false);
  // [2026-07-10] 주문 방법 팝업 — 관리자 설정(howto_enabled)이 켜져 있을 때만 뜬다.
  //   설정을 읽기 전엔 안 띄운다(꺼둔 상태로 깜빡이는 것 방지). loadOrderSettings에서 연다.
  const [howToOpen, setHowToOpen] = useState(false);
  const [howToNewOnly, setHowToNewOnly] = useState(true);
  const [howToEnabled, setHowToEnabled] = useState(false);
  // 처음 온 손님만 모드면 어떻게 닫든 그 폰에선 다시 안 뜬다
  const closeHowTo = (hideDay: boolean) => {
    try {
      if (howToNewOnly) localStorage.setItem("ruru_howto_done", "1");
      else if (hideDay) localStorage.setItem("ruru_howto_hide_until", String(Date.now() + 86400000));
    } catch { /* 저장 못 해도 창은 닫힘 */ }
    setHowToOpen(false);
  };
  const [howToSteps, setHowToSteps] = useState(HOWTO_DEFAULT.steps);
  const [howToWarn, setHowToWarn] = useState(HOWTO_DEFAULT.warn);
  // [2026-07-10] 상품 목록 정렬(표시 전용). 기본순 = 고정 상품 우선 + 방송 진열 순서(기존 동작)
  // [2026-09-20] 정렬 항목·명칭을 국내 플랫폼 실물에 맞춤 (전부 직접 열어 확인, 추정 아님)
  //
  //   의미      | 쿠팡          | 무신사              | 11번가
  //   ----------|---------------|---------------------|--------------------------
  //   기본/추천 | 쿠팡 랭킹순ⓘ  | 무신사 추천순ⓘ      | 11번가 랭킹순 / 인기순
  //   판매      | 판매량순      | 판매수량순/판매금액순 | 누적 판매순
  //   최신      | 최신순        | 신상품(재입고)순     | 최신순
  //   가격↑     | 낮은가격순    | 낮은 가격순          | 낮은 가격순
  //   가격↓     | 높은가격순    | 높은 가격순          | 높은 가격순
  //   리뷰      | —             | 후기순               | 많은 리뷰순
  //   이름      | 없음          | 없음                 | 가나다순
  //   (G마켓은 카드 배지로 「구매 2천+」처럼 판매량을 보여준다)
  //
  //   확정 근거
  //     · 「낮은/높은 가격순」 3사 완전 일치 → 그대로
  //     · 「최신순」 쿠팡·11번가 2:1 우세 → 「신상품순」 대신 이것
  //     · 「판매량순」 쿠팡 표기. 11번가 「누적 판매순」이 더 정확하지만
  //       주 고객이 중장년이라 «누적»보다 쉬운 쪽을 골랐다
  //     · 기본값은 3사 모두 «브랜드명 + 랭킹순/추천순» → 「루루동이 추천순」.
  //       Baymard가 «모호한 Sort By 라벨은 탐색을 방해한다»고 해 누가 추천하는지 밝힌다
  //     · 「이름순(가나다순)」 삭제 — Baymard가 알파벳 정렬을 «방해»로 명시.
  //       11번가엔 있지만 쿠팡·무신사엔 없고, 상품 코드 검색은 위 검색칸이 한다
  //     · 평점순은 우리에 리뷰 기능이 없어 제외
  //   · 「골고루 보기」(mix)는 우리만의 항목이다. 플랫폼 표준은 아니지만
  //     «안 팔린 상품도 노출되게» 하려면 배지만으로는 한계가 있어 넣었다(lib/productMixOrder.ts).
  //
  //   [㊷ 2026-10-20 사장님 결정] 「추천순·인기순 비슷해 추천순 하나로」 — 선택지는 3개만:
  //     「추천순」(default = 방송 고정 → 진열 순서 그대로, 예전 「루루동이 추천순」) · 「낮은 가격순」 · 「높은 가격순」.
  //     mix·sold·new 는 select 에서만 뺐다. 정렬 계산(아래 sort)·이 타입은 그대로 둬서 option 한 줄로 되돌릴 수 있다.
  const [productSort, setProductSort] = useState<"default" | "mix" | "sold" | "new" | "price_asc" | "price_desc">("default");
  // [2026-08-12 리뉴얼 4단계] 상품 보기 방식 — 기기에 기억(UI 취향값만 저장).
  // [2026-09-20 사장님 지시] 기본값을 ⊞격자(2열)로. «디폴트값 가로형 아님».
  //   한 번이라도 ☰/⊞를 누른 고객은 localStorage 값이 있어 그 선택이 그대로 유지된다(아래 useEffect).
  const [listView, setListView] = useState<"list" | "grid">("grid");
  useEffect(() => {
    try { const v = localStorage.getItem("ruru_order_list_view"); if (v === "grid" || v === "list") setListView(v); } catch {}
  }, []);
  const changeListView = (v: "list" | "grid") => {
    setListView(v);
    try { localStorage.setItem("ruru_order_list_view", v); } catch {}
  };
  const [productPage, setProductPage] = useState(1);
  const [visibleProductCount, setVisibleProductCount] = useState(10);
  const [categoryFilter, setCategoryFilter] = useState<string>("전체");
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [cartAddedOpen, setCartAddedOpen] = useState(false);
  const [cartAddedItem, setCartAddedItem] = useState<any | null>(null);
  // [UI] 담김 토스트 자동 소멸 — 모달 대신 비차단 토스트라 확인 클릭 불필요
  useEffect(() => {
    if (!cartAddedOpen) return;
    // [2026-09-20 사장님 지적] 토스트 안 [담은 상품 보기] 버튼을 없앴으므로 «누를 시간»이 필요 없다 → 2.4초로 원복.
    const t = setTimeout(() => setCartAddedOpen(false), uiV2 ? 2500 : 2400);
    return () => clearTimeout(t);
  }, [cartAddedOpen, cartAddedItem]);
  // [㉜ 2단계] 새 모양 담기 피드백(날아가기·한 줄 확인)을 담을 때마다 다시 틀기 위한 번호 — 담기 성공 신호(cartAddedOpen)를 그대로 따른다.
  const [cartFxNonce, setCartFxNonce] = useState(0);
  useEffect(() => {
    if (cartAddedOpen) setCartFxNonce((n) => n + 1);
  }, [cartAddedOpen, cartAddedItem]);
  const [lightboxImage, setLightboxImage] = useState<string>("");
  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxTitle, setLightboxTitle] = useState("");
  const lightboxTouchStartXRef = useRef<number | null>(null);
  const lightboxPinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const clampLightboxZoom = (value: number) => Math.min(4, Math.max(1, Math.round(value * 20) / 20));
  const changeLightboxZoom = (step: number) => setLightboxZoom((value) => clampLightboxZoom(value + step));
  const openLightbox = (image: string, gallery: string[] = [], title = "") => {
    const current = String(image || "").trim();
    if (!current) return;
    const cleanGallery = Array.from(new Set((gallery.length > 0 ? gallery : [current]).map((value) => String(value || "").trim()).filter(Boolean)));
    if (!cleanGallery.includes(current)) cleanGallery.unshift(current);
    setLightboxImages(cleanGallery);
    setLightboxIndex(Math.max(0, cleanGallery.indexOf(current)));
    setLightboxImage(current);
    setLightboxZoom(1);
    setLightboxTitle(String(title || "").trim());
  };
  const closeLightbox = () => {
    setLightboxImage("");
    setLightboxImages([]);
    setLightboxIndex(0);
    setLightboxZoom(1);
    setLightboxTitle("");
    lightboxPinchRef.current = null;
  };
  const moveLightbox = (step: number) => {
    if (lightboxImages.length < 2) return;
    const nextIndex = (lightboxIndex + step + lightboxImages.length) % lightboxImages.length;
    setLightboxIndex(nextIndex);
    setLightboxImage(lightboxImages[nextIndex]);
    setLightboxZoom(1);
  };
  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeLightbox();
      if (event.key === "ArrowLeft") moveLightbox(-1);
      if (event.key === "ArrowRight") moveLightbox(1);
      if (event.key === "+" || event.key === "=") changeLightboxZoom(0.5);
      if (event.key === "-") changeLightboxZoom(-0.5);
      if (event.key === "0") setLightboxZoom(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxImage, lightboxImages, lightboxIndex]);
  const [orderLookupOrders, setOrderLookupOrders] = useState<any[]>([]);
  const [orderLookupFilter, setOrderLookupFilter] = useState<CustomerOrderLookupFilter>("전체");
  const [orderLookupPage, setOrderLookupPage] = useState(1);
  const [orderLookupVisibleCount, setOrderLookupVisibleCount] = useState(10);
  const [customerCardRate, setCustomerCardRate] = useState(10);
  const [actualCardFeeRate, setActualCardFeeRate] = useState(7);
  const [cardPaymentMinAmount, setCardPaymentMinAmount] = useState(100000);
  const [defaultShippingFee, setDefaultShippingFee] = useState(4000);
  const [remoteAreaShippingFee, setRemoteAreaShippingFee] = useState(6000);
  // [2026-10-22] 업체배송비(업체1·업체2 각각) — 설정 「업체배송비」「업체배송 제주/산간」. 기본 배송비를 0원으로 해도 그대로.
  const [vendorShippingFeeSetting, setVendorShippingFeeSetting] = useState(4000);
  const [vendorRemoteShippingFeeSetting, setVendorRemoteShippingFeeSetting] = useState(7000);
  // [2026-10-29] 해외배송비 — 0원(기본)이면 해외배송 상품도 예전처럼 그 상품의 배송 갈래(일반/업체)를 따른다.
  const [overseasShippingFeeSetting, setOverseasShippingFeeSetting] = useState(0);
  const [overseasRemoteShippingFeeSetting, setOverseasRemoteShippingFeeSetting] = useState(0);
  // [2026-11-01] 구독 인증 무료배송 — 설정(사장님이 켠 시간) + 이 카카오 계정 인증 여부. 못 읽으면 꺼짐.
  const [subscribeConfig, setSubscribeConfig] = useState<SubscribeFreeShipConfig>(DEFAULT_SUBSCRIBE_FREE_SHIP);
  const [subscribeVerified, setSubscribeVerified] = useState(false);
  const [subscribeEverVerified, setSubscribeEverVerified] = useState(false);
  const [subscribeStatusLoading, setSubscribeStatusLoading] = useState(true);
  const [subscribeAvailable, setSubscribeAvailable] = useState(false);
  // [2026-11-23] 1회 혜택을 이미 썼는지(서버 used) — 인증했는데 무료배송이 안 붙는 손님에게 이유 한 줄 보여 주기용(표시 전용)
  const [subscribeUsed, setSubscribeUsed] = useState(false);
  // [2026-11-26] 서버가 알려 준 혜택 방식(1회면 true) — 「(1회)」 문구용(표시 전용)
  const [subscribeOnce, setSubscribeOnce] = useState(false);
  const [subscribeStatusReload, setSubscribeStatusReload] = useState(0);
  const [subscribeNow, setSubscribeNow] = useState(() => Date.now());
  const [subscribeDetailOpen, setSubscribeDetailOpen] = useState(false);
  const [pointEarnRateForDisplay, setPointEarnRateForDisplay] = useState(0);
  // 접속 팝업 공지(설정에서 문구/제목/글자크기/색상/ON·OFF 수정). 밴드 바로가기 + 24시간 안 보기 + 확인.
  const [popupNoticeEnabled, setPopupNoticeEnabled] = useState(false);
  const [popupNoticeTitle, setPopupNoticeTitle] = useState("");
  const [topNoticeId, setTopNoticeId] = useState<number | null>(null);
  const [topNoticeTitle, setTopNoticeTitle] = useState("");
  const [popupNoticeText, setPopupNoticeText] = useState("");
  // [2026-08-30] 띠에 보여줄 한 줄 — 관리자에서 직접 적는다. 비우면 제목/본문 첫 줄로 자동.
  //   본문 첫 줄이 「해외방송 주문건은」처럼 문장 조각이면 손님이 무슨 말인지 모른다.
  const [popupNoticeBarLine, setPopupNoticeBarLine] = useState("");
  const [popupNoticeFontSize, setPopupNoticeFontSize] = useState("normal"); // normal | large | xlarge
  const [popupNoticeColor, setPopupNoticeColor] = useState("#7B2D43"); // 제목·확인버튼 강조색
  const [popupBandUrl, setPopupBandUrl] = useState("https://band.us/@ruru8249");
  // [2026-08-31 사장님 지시] 밴드 링크는 앱으로 열리게 — 안드로이드는 intent://(밴드 앱 있으면 앱, 없으면 웹 폴백),
  //   아이폰은 band.us 유니버설 링크가 설치된 앱을 연다(없으면 웹). 실패 시엔 기본 링크 동작 유지.
  // [2026-12-08] 카톡 안·아이폰까지 밴드 앱으로 — lib/bandAppLink 한 곳
  const openBandInApp = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const url = String(popupBandUrl || "");
    if (url) onBandLinkClick(e, url);
  };
  const [popupOpen, setPopupOpen] = useState(false);
  // [2026-11-01] 안내 팝업(유튜브 채널 변경 등) — settings promo_popup_v1(lib/promoPopup). 설정을 못 읽으면 null = 안 뜸.
  const [promoPopupConfig, setPromoPopupConfig] = useState<PromoPopupConfig | null>(null);
  const [purchaseConsentConfig, setPurchaseConsentConfig] = useState<OrderPurchaseConsentConfig>(DEFAULT_ORDER_PURCHASE_CONSENT);
  const [purchaseConsentOpen, setPurchaseConsentOpen] = useState(false);
  const [checkingPurchaseConsent, setCheckingPurchaseConsent] = useState(false);
  const [pendingPurchaseConsentSubmit, setPendingPurchaseConsentSubmit] = useState<{ allowMissingDetailAddress?: boolean } | null>(null);
  const purchaseConsentDecisionRef = useRef(false);
  // [2026-12-13 사장님] 같은 상품·옵션 주문서를 또 내려 하면 제출 대신 주문내역에서 그 주문서를 가리킨다.
  const [dupGuide, setDupGuide] = useState<(DuplicateOrderInfo & { dupKeys?: string[] }) | null>(null);
  const dupSkipRef = useRef(false);
  // 「이건 빼고 나머지만 주문」 → 겹친 상품을 빼고 장바구니가 바뀐 «다음 화면»에서 다시 제출(옛 장바구니로 제출 방지)
  const dupResubmitRef = useRef(false);
  // [2026-11-29 리뉴얼] 선물 배송지 확인 — 브라우저 확인창(window.confirm) 대신 화면 안 확인창. 결과만 돌려줌(데이터 무변경).
  const [giftConfirm, setGiftConfirm] = useState<{ recipient: string; phone: string; address: string } | null>(null);
  const giftConfirmResolveRef = useRef<((ok: boolean) => void) | null>(null);
  // [2026-11-29] 직접 입력 창 닫기 확인 — 브라우저 확인창 대신 사이트 안 창.
  const directInputConfirm = useCustomerConfirm();
  const askGiftConfirm = (info: { recipient: string; phone: string; address: string }) =>
    new Promise<boolean>((resolve) => { giftConfirmResolveRef.current = resolve; setGiftConfirm(info); });
  const finishGiftConfirm = (ok: boolean) => { const r = giftConfirmResolveRef.current; giftConfirmResolveRef.current = null; setGiftConfirm(null); r?.(ok); };
  // [2026-08-30 사장님 지적] 앱설치 배너가 뜨면 밴드 띠를 접게 했더니 밴드가 아예 안 보였다.
  //   밴드 노출은 사장님이 실제로 효과를 보신 부분이라 접지 않는다. 대신 띠 높이를 줄였다.
  // [2026-08-11 사고분석] 기본값을 false 로 둔다.
  //   예전엔 true 라서, DB가 느려 설정 조회가 실패하면(1889행 return) 관리자가 OFF 해둬도
  //   손님 화면엔 "직접 입력하기" 버튼이 떠버렸다(8/10 23:25 장애 때 실제로 발생 — 없는 상품 "반바지" 주문 접수).
  //   → 설정을 성공적으로 읽어 ON 으로 확인된 경우에만 켠다. 못 읽으면 숨김(안전한 실패).
  const [directInputEnabled, setDirectInputEnabled] = useState(false);
  // [2026-09-22 사장님] 주문 안내 문구 — 설정 → 주문서 표시의 «전체 기본값».
  //   [2차] 상품마다 개별 설정이 우선이고, 그 상품이 «기본값 따름»일 때만 이 값이 쓰인다.
  //   ⚠ 표시 전용 — 주문을 막지 않는다.
  const [productNoticeGlobal, setProductNoticeGlobal] = useState<{ mode: string; custom: string }>({ mode: "off", custom: "" });
  // [2027-01-01] 옵션 창 상세설명 밑 «구매 전 꼭 확인해 주세요»(설정 › 주문서 표시) — 표시 전용
  const [purchaseCheckpoint, setPurchaseCheckpoint] = useState<PurchaseCheckpoint>(DEFAULT_PURCHASE_CHECKPOINT);
  const [combineShippingSettings, setCombineShippingSettings] =
    useState<CombineShippingSettings>(DEFAULT_COMBINE_SHIPPING_SETTINGS);
  const [alreadyPaidShipping, setAlreadyPaidShipping] = useState(false);
  const [storedPaidShippingGroups, setPaidShippingGroups] = useState<PaidShippingGroups>({ ...EMPTY_PAID_SHIPPING_GROUPS });
  const [paidShippingScopeKey, setPaidShippingScopeKey] = useState("");
  const currentPaidShippingScopeKey = JSON.stringify([
    normalizePhone(customerPhone), shippingAddressKey(address, detailAddress),
    combineShippingSettings.enabled, combineShippingSettings.startAt, combineShippingSettings.endAt,
  ]);
  const paidShippingGroups = paidShippingScopeKey === currentPaidShippingScopeKey
    ? storedPaidShippingGroups : EMPTY_PAID_SHIPPING_GROUPS;
  const combineShippingRequestRef = useRef(0);
  const verifiedCombineShippingSettingsRef = useRef<CombineShippingSettings>(DEFAULT_COMBINE_SHIPPING_SETTINGS);
  const [combineShippingCheckError, setCombineShippingCheckError] = useState("");
  const [customerPointBalance, setCustomerPointBalance] = useState(0);
  const [customerPointReload, setCustomerPointReload] = useState(0);
  const [shippingAddresses, setShippingAddresses] = useState<any[]>([]);
  const [customerPointLoading, setCustomerPointLoading] = useState(false);
  // [2026-08-31] 포인트 조회 실패 표시 — 0원(정상)과 "못 불러옴"을 구분한다
  const [customerPointLoadFailed, setCustomerPointLoadFailed] = useState(false);
  const [pointUseInput, setPointUseInput] = useState("");
  const [directInputOpen, setDirectInputOpen] = useState(false);
  const [directInputKeyboardInset, setDirectInputKeyboardInset] = useState(0);
  const [directInputProductSearchMode, setDirectInputProductSearchMode] = useState(false);
  const [directInputTargetIndex, setDirectInputTargetIndex] = useState(0);
  const [introReplay, setIntroReplay] = useState<IntroReplayRequest | null>(null);
  const [introOptionsSuspended, setIntroOptionsSuspended] = useState(false);
  const introProductReturnRef = useRef<{ productId: string; detail: string; color: string; restore: () => void } | null>(null);
  const [registeredOptionSelectProduct, setRegisteredOptionSelectProduct] = useState<BroadcastProduct | null>(null);
  // [2026-08-14] 주문서 확인에서 「옵션 변경」 — null이면 새로 담기, 숫자면 그 줄을 교체
  const [registeredOptionEditIndex, setRegisteredOptionEditIndex] = useState<number | null>(null);
  const [registeredOptionColor, setRegisteredOptionColor] = useState("");
  // [2026-09-09 3순위] 시트 «대표사진»을 손님이 바꿀 수 있게 한다.
  //   예전: 썸네일을 눌러도 대표사진은 그대로였다(확대창만 떴다) → 「옆으로 넘기면 다른 사진인가?」를 알 수 없었다.
  //   지금: 썸네일 탭 = 대표사진 교체 / 색상 탭 = 그 색 사진으로 교체 / 대표사진 탭 = 확대. 역할을 셋으로 분리.
  //   ""(빈값)이면 기본 사진을 쓴다. 담기·가격·재고 로직 무관 — 보여주는 사진만 바뀐다.
  const [registeredOptionHeroPhoto, setRegisteredOptionHeroPhoto] = useState("");
  // [2026-09-20 사장님 「타사이트처럼 사진 크게」] 대표사진은 본문 맨 위에 가로 꽉(정사각). 아래로 스크롤하면
  //   헤더에 64px 썸네일이 대신 나타난다(무신사·지그재그 방식). 열 때마다 false 로.
  const [registeredOptionHeroCollapsed, setRegisteredOptionHeroCollapsed] = useState(false);
  const [registeredOptionSize, setRegisteredOptionSize] = useState("");
  const [registeredOptionCustomerDetail, setRegisteredOptionCustomerDetail] = useState("");
  const [registeredOptionQty, setRegisteredOptionQty] = useState(1);
  const [registeredOptionManualPrice, setRegisteredOptionManualPrice] = useState(0);
  // [조합형 옵션] 세부상품이 많을 때(예: 미니어처 143종) 옵션 시트 안 검색어 — 표시 전용
  const [registeredOptionComboSearch, setRegisteredOptionComboSearch] = useState("");
  // [해외원정 의류] 브랜드 안에서 전체/상의/하의/세트/아우터를 바로 좁히는 표시 필터.
  const [registeredOptionDetailCategory, setRegisteredOptionDetailCategory] = useState("전체");
  // [2026-08-12 리뉴얼 2단계] 다음 방송 일시 — settings.next_live_text 를 그대로 보여준다(없으면 안 뜸).
  const [nextLiveText, setNextLiveText] = useState("");
  // [2026-11-09] 「잠시 쉬는 중」 문구 — settings live_paused_text(기본값 있음), 표시만
  const [livePausedText, setLivePausedText] = useState(LIVE_PAUSED_TEXT_DEFAULT);
  // [2026-11-25] 방송 종료 예정 시각 — settings live_end_plan_v1(방송 id 와 같이), 표시만
  const [liveEndPlan, setLiveEndPlan] = useState<LiveEndPlan | null>(null);
  // [2026-08-10 3단] 세부상품(1번 축) 선택값. 3단이 아닌 상품에서는 사용하지 않음(기존 동작 무변경).
  const [registeredOptionDetail, setRegisteredOptionDetail] = useState("");
  // [2026-11-09 사장님 「일거수 일투족」] 옵션 창에서 고른 세부상품·색상·사이즈·수량을 관리자 「지금 접속」 타임라인에(신호만 — 담기·가격·재고 로직 무관).
  //   빈값(창 열 때 초기화)·수량 1(기본)은 안 보냄. 값이 state 로 바뀐 뒤에만 기록하니 핸들러는 손대지 않는다.
  useEffect(() => { if (registeredOptionSelectProduct && registeredOptionDetail.trim()) setPresenceActivity("detail", registeredOptionDetail.trim()); }, [registeredOptionDetail, registeredOptionSelectProduct]);
  useEffect(() => { if (registeredOptionSelectProduct && registeredOptionColor.trim()) setPresenceActivity("color", registeredOptionColor.trim()); }, [registeredOptionColor, registeredOptionSelectProduct]);
  useEffect(() => { if (registeredOptionSelectProduct && registeredOptionSize.trim()) setPresenceActivity("size", registeredOptionSize.trim()); }, [registeredOptionSize, registeredOptionSelectProduct]);
  useEffect(() => { if (registeredOptionSelectProduct && registeredOptionQty !== 1) setPresenceActivity("qty", String(registeredOptionQty)); }, [registeredOptionQty, registeredOptionSelectProduct]);
  // 상품 검색어 — 타이핑이 0.8초 멈추면 한 번(글자마다 안 보냄)
  useEffect(() => {
    const q = productSearchText.trim();
    if (!q) return;
    const t = window.setTimeout(() => setPresenceActivity("search", q), 800);
    return () => window.clearTimeout(t);
  }, [productSearchText]);
  const [duplicateWarningOpen, setDuplicateWarningOpen] = useState(false);
  const [duplicateWarningPendingAction, setDuplicateWarningPendingAction] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!directInputOpen || typeof window === "undefined") {
      setDirectInputKeyboardInset(0);
      return;
    }

    const viewport = window.visualViewport;

    const updateKeyboardInset = () => {
      const viewportHeight = viewport?.height ?? window.innerHeight;
      const viewportOffsetTop = viewport?.offsetTop ?? 0;
      const nextInset = Math.max(0, window.innerHeight - viewportHeight - viewportOffsetTop);

      setDirectInputKeyboardInset(nextInset > 80 ? Math.min(Math.round(nextInset), 360) : 0);
    };

    updateKeyboardInset();

    viewport?.addEventListener("resize", updateKeyboardInset);
    viewport?.addEventListener("scroll", updateKeyboardInset);
    window.addEventListener("resize", updateKeyboardInset);

    return () => {
      viewport?.removeEventListener("resize", updateKeyboardInset);
      viewport?.removeEventListener("scroll", updateKeyboardInset);
      window.removeEventListener("resize", updateKeyboardInset);
    };
  }, [directInputOpen]);

  const [orderDraftRestored, setOrderDraftRestored] = useState(false);

  useEffect(() => {
    const draft = readOrderDraftData();

    if (draft) {
      // [㉛] 「번호 전」(-1)으로 저장된 줄은 다시 「새로 담음」(undefined)으로 — 다음 동기화 때 서버 번호를 받는다.
      const draftItems = normalizeOrderDraftItems(draft.items).map((it) => (it.cart_seq === CART_SEQ_NEW ? { ...it, cart_seq: undefined } : it));

      setItems(draftItems);

      // [사장님 지침 2026-07-06] 결제수단은 draft에서 복원하지 않음 — 매번 미선택으로 시작해 고객이 직접 선택
      // (예전 세션의 "카드결제"가 복원돼 기본 선택처럼 보이던 문제 차단. 상품/메모/포인트 입력은 계속 복원)

      if (typeof draft.requestMemo === "string") {
        setRequestMemo(draft.requestMemo);
      }

      if (typeof draft.pointUseInput === "string") {
        setPointUseInput(onlyNumber(draft.pointUseInput));
      }
    }

    setOrderDraftRestored(true);
  }, []);

  useEffect(() => {
    if (!orderDraftRestored || done) return;

    // [㉛] 아직 번호 전인 줄은 -1 로 저장(다시 열면 「새로 담음」으로 복원). 번호 없는 옛 장바구니는 읽을 때 0.
    const draftItems = normalizeOrderDraftItems(items.map((it) => (it.cart_seq === undefined ? { ...it, cart_seq: CART_SEQ_NEW } : it)));
    const hasMeaningfulDraft =
      draftItems.some((item) => isMeaningfulOrderItem(item)) ||
      requestMemo.trim() ||
      pointUseInput.trim() ||
      paymentMethod !== "";

    if (!hasMeaningfulDraft) {
      clearOrderDraftData();
      return;
    }

    writeOrderDraftData({
      items: draftItems,
      paymentMethod,
      requestMemo,
      pointUseInput,
      savedAt: Date.now(),
    });
  }, [orderDraftRestored, items, paymentMethod, requestMemo, pointUseInput, done]);

  // [2026-11-13] 같은 브라우저의 «다른 탭»이 장바구니를 바꾸면 이 탭도 그 목록으로 맞춘다.
  //   탭마다 목록이 다르면, 빈 탭이 서버 선점을 빈 목록으로 덮어써 제출이 거절됐다(운영 실측).
  //   storage 이벤트는 다른 탭이 바꿨을 때만 온다. 같은 목록이면 아무것도 안 함(서로 덮어쓰기 방지).
  const itemsForDraftSyncRef = useRef(items);
  itemsForDraftSyncRef.current = items;
  useEffect(() => {
    if (!orderDraftRestored || done) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== ORDER_DRAFT_STORAGE_KEY) return;
      if (submitInFlightRef.current) return; // 제출 중엔 안 바꿈
      const draft = readOrderDraftData();
      const nextItems = draft
        ? normalizeOrderDraftItems(draft.items)
        : [{ ...emptyItem }];
      const mine = normalizeOrderDraftItems(itemsForDraftSyncRef.current.map((it) => (it.cart_seq === undefined ? { ...it, cart_seq: CART_SEQ_NEW } : it)));
      if (sameCartDraftItems(mine as unknown as Record<string, unknown>[], nextItems as unknown as Record<string, unknown>[])) return;
      setItems(nextItems.map((it) => (it.cart_seq === CART_SEQ_NEW ? { ...it, cart_seq: undefined } : it)));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [orderDraftRestored, done]);

  const isRemoteAreaShippingAddress = isRemoteAreaAddress(zipcode, address, detailAddress);
  // 배송비 기준은 관리자 설정값(settings.default_shipping_fee)을 우선 적용합니다.
  // 기존 broadcast.shipping_fee는 방송 생성 당시 값이 남아 설정 변경(예: 0원)을 막을 수 있어
  // 고객 주문서 계산에서는 사용하지 않습니다.
  const generalShippingFee = Math.max(0, Number(defaultShippingFee || 0));
  const baseShippingFee = isRemoteAreaShippingAddress
    ? Math.max(remoteAreaShippingFee, generalShippingFee)
    : generalShippingFee;
  const shippingFeeSettingsForGroups = {
    normalFee: generalShippingFee,
    normalRemoteFee: remoteAreaShippingFee,
    vendorFee: vendorShippingFeeSetting,
    vendorRemoteFee: vendorRemoteShippingFeeSetting,
    overseasFee: overseasShippingFeeSetting,
    overseasRemoteFee: overseasRemoteShippingFeeSetting,
  };
  const shippingFeeOfGroupBeforeSubscribe = shippingFeeByGroup(shippingFeeSettingsForGroups, isRemoteAreaShippingAddress);
  // [2026-11-01] 구독 인증 무료배송 — 켠 시간 안 + 인증된 손님이면 고른 갈래만 0원(제주 추가금은 설정 따라). 서버(submit)도 같은 lib 로 다시 확인.
  const subscribeFreeShipActive = isSubscribeFreeShipActive(subscribeConfig, new Date(subscribeNow));
  const subscribeWaiverOn = subscribeFreeShipActive && subscribeAvailable;
  const shippingFeeOfGroup = subscribeWaiverOn
    ? applySubscribeWaiver(shippingFeeOfGroupBeforeSubscribe, shippingFeeByGroup(shippingFeeSettingsForGroups, false), subscribeConfig)
    : shippingFeeOfGroupBeforeSubscribe;
  const subscribeGroupsText = subscribeConfig.groups.map((g) => SUBSCRIBE_GROUP_LABEL[g]).join("·");
  const subscribeKakaoId = typeof window !== "undefined" ? (localStorage.getItem("ruru_kakao_id") || "").trim() : "";
  // 켠 시간이 지나면 저절로 꺼지게 1분마다 시각만 갱신(설정이 켜져 있을 때만)
  useEffect(() => {
    if (!subscribeConfig.enabled) return;
    const timer = window.setInterval(() => setSubscribeNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [subscribeConfig.enabled]);
  // Verified means the screenshot was accepted; available means the ONE waived order
  // has not been used and the ORIGINAL certificate's combine window is still valid.
  useEffect(() => {
    if (!subscribeFreeShipActive || !subscribeKakaoId) {
      setSubscribeAvailable(false);
      setSubscribeStatusLoading(!subscribeKakaoId ? false : true);
      return;
    }
    let alive = true;
    setSubscribeAvailable(false);
    setSubscribeStatusLoading(true);
    void fetch(`/api/subscribe-verify?kakao_id=${encodeURIComponent(subscribeKakaoId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        // [2026-11-23] 응답이 이상해도 «불러오는 중»에 멈추지 않게(멈추면 인증 카드가 영영 안 뜸). 혜택은 없음 쪽.
        if (j?.ok !== true) { setSubscribeAvailable(false); setSubscribeStatusLoading(false); return; }
        setSubscribeVerified(j.verified === true);
        setSubscribeEverVerified(j.everVerified === true);
        setSubscribeUsed(j.used === true);
        setSubscribeOnce(j.once === true);
        setSubscribeAvailable(j.available === true);
        setSubscribeStatusLoading(false);
      }).catch(() => { if (alive) { setSubscribeAvailable(false); setSubscribeStatusLoading(false); } });
    return () => { alive = false; };
  }, [subscribeFreeShipActive, subscribeKakaoId, subscribeStatusReload]);
  const onSubscribeVerified = () => {
    setSubscribeVerified(true);
    setSubscribeEverVerified(true);
    setSubscribeDetailOpen(false);
    setSubscribeStatusReload((v) => v + 1);
  };
  const subscribeShouldShow = subscribeFreeShipActive && !subscribeEverVerified && !subscribeVerified && !subscribeUsed && !subscribeStatusLoading;
  // [2026-11-23 사장님] 인증은 했는데 이번 주문엔 무료배송이 안 붙는 손님 — 이유 한 줄(표시 전용, 금액 계산 무관)
  const subscribeEndedNotice = subscribeFreeShipActive && !subscribeStatusLoading && (subscribeVerified || subscribeEverVerified || subscribeUsed) && !subscribeAvailable
    ? (subscribeUsed
      ? "구독 무료배송은 1회 혜택이라 이미 사용하셨어요. 이번 주문은 배송비가 붙어요."
      : "지금은 구독 무료배송을 적용할 수 없어요. 이번 주문은 배송비가 붙어요.")
    : "";
  // [2026-10-29] 해외배송 갈래 — 해외배송비 > 0 이고 «상품 정보»에 해외배송 배지가 있을 때만.
  //   장바구니 줄엔 배지가 없어서 product_id 로 상품 목록(방송·카탈로그·부족분 조회)에서 찾는다.
  //   서버(submit)도 products 배지로 같은 판정 → 손님 화면 금액과 서버 검사가 같다.
  const overseasShippingOn = overseasShippingFeeSetting > 0;
  // 상품 목록에 없는(옛 임시 장바구니 등) 담은 상품은 배지만 따로 읽어 둔다 — 못 읽으면 예전 갈래(서버도 같은 상품 배지라 안 맞으면 제출 때 안내).
  const [extraOverseasProductIds, setExtraOverseasProductIds] = useState<string[]>([]);
  const cartProductIdsKey = items.map((item) => String(item.product_id || "").trim()).filter(Boolean).sort().join(",");
  useEffect(() => {
    if (!overseasShippingOn || !cartProductIdsKey) return;
    const known = new Set([...broadcastProducts, ...groupBuyQuickProductsFromCatalog].map((p) => String(p.id)));
    const missing = Array.from(new Set(cartProductIdsKey.split(","))).filter((id) => /^[0-9]+$/.test(id) && !known.has(id));
    if (missing.length === 0) return;
    let alive = true;
    void (async () => {
      const { data, error } = await supabase.from("products").select("id, badge_type, badge_types").in("id", missing.map(Number));
      if (!alive || error || !data) return;
      const found = (data as Record<string, unknown>[]).filter((p) => hasOverseasBadge(p)).map((p) => String(p.id));
      setExtraOverseasProductIds((prev) => {
        const next = Array.from(new Set([...prev, ...found]));
        return next.length === prev.length ? prev : next;
      });
    })();
    return () => { alive = false; };
  }, [overseasShippingOn, cartProductIdsKey, broadcastProducts, groupBuyQuickProductsFromCatalog]);
  const overseasProductIds = useMemo(() => {
    const ids = new Set<string>();
    for (const product of [...broadcastProducts, ...groupBuyQuickProductsFromCatalog]) {
      if (hasOverseasBadge(product)) ids.add(String(product.id));
    }
    for (const id of extraOverseasProductIds) ids.add(id);
    return ids;
  }, [broadcastProducts, groupBuyQuickProductsFromCatalog, extraOverseasProductIds]);
  const shippingGroupOf = (value: unknown): ShippingGroup => {
    const productId = String((value as { product_id?: unknown; id?: unknown })?.product_id ?? "").trim();
    const overseas = overseasShippingOn && (hasOverseasBadge(value) || (productId !== "" && overseasProductIds.has(productId)));
    return resolveShippingGroup(value, overseas);
  };
  const isVendorShippingItem = (item: Pick<OrderItem, "shipping_type" | "combine_shipping">) => {
    const shippingType = String(item.shipping_type || "").trim().toLowerCase();

    return (
      shippingType.includes("vendor") ||
      shippingType.includes("company") ||
      shippingType.includes("direct") ||
      shippingType.includes("업체")
    );
  };

  const getChargeableShippingItems = (targetItems: OrderItem[]) =>
    targetItems.filter((item) =>
      String(item.product_name || "").trim() &&
      toNumber(item.qty) > 0 &&
      toNumber(item.product_price) > 0
    );

  const isCanceledOrderForCombineShipping = (order: { order_manage_status?: unknown }) => {
    const statusText = String(order?.order_manage_status || "").trim().toLowerCase();

    return /주문서취소|주문취소|취소|환불|cancel|refund/.test(statusText);
  };

  const calculateShippingFeeBreakdown = (
    targetItems: OrderItem[],
    paidShippingBeforeSubmitValue: boolean | PaidShippingGroups,
  ) => {
    const paidShippingGroups = normalizePaidShippingGroups(paidShippingBeforeSubmitValue);
    const chargeableItems = getChargeableShippingItems(targetItems);
    // [2026-10-22] 일반·업체1·업체2 갈래마다 1번씩(이미 낸 갈래는 0원) — lib/shippingGroups
    return calculateShippingBreakdown(chargeableItems.map((item) => shippingGroupOf(item)), paidShippingGroups, shippingFeeOfGroup);
  };

  const shippingFeeBreakdown = calculateShippingFeeBreakdown(items, paidShippingGroups);
  const shippingFee = shippingFeeBreakdown.totalShippingFee;
  // [2026-11-01] 구독 인증으로 빠진 배송비(표시용) — 같은 갈래·같은 합배송 기준, 금액만 인증 전 값으로
  const shippingFeeBeforeSubscribe = subscribeWaiverOn
    ? calculateShippingBreakdown(
        getChargeableShippingItems(items).map((item) => shippingGroupOf(item)),
        normalizePaidShippingGroups(paidShippingGroups),
        shippingFeeOfGroupBeforeSubscribe,
      ).totalShippingFee
    : shippingFee;
  const subscribeWaivedAmount = Math.max(0, shippingFeeBeforeSubscribe - shippingFee);
  // [2026-11-02] 인증 전 손님에게 「배송비 N원 무료」를 보여 주려고만 계산(표시 전용 — 금액표·제출 금액에 안 씀)
  const subscribePotentialAmount = subscribeShouldShow
    ? Math.max(0, shippingFee - calculateShippingBreakdown(
        getChargeableShippingItems(items).map((item) => shippingGroupOf(item)),
        normalizePaidShippingGroups(paidShippingGroups),
        applySubscribeWaiver(shippingFeeOfGroupBeforeSubscribe, shippingFeeByGroup(shippingFeeSettingsForGroups, false), subscribeConfig),
      ).totalShippingFee)
    : 0;
  // [2026-12-13 사장님 「기본 배송비 무료에 추가 1,000원 할인해서 2,000원만 받는다고 알게」] 제주·도서산간 추가 배송비 할인액(표시 전용)
  //   = 추가분을 전부 받는 경우의 배송비 − 실제 구독 배송비. 금액표·제출 금액엔 안 씀.
  const subscribeRemoteDiscount = (subscribeWaiverOn || subscribeShouldShow) && isRemoteAreaShippingAddress && !subscribeConfig.waiveRemote && subscribeConfig.remoteFee !== null
    ? Math.max(0, calculateShippingBreakdown(
        getChargeableShippingItems(items).map((item) => shippingGroupOf(item)),
        normalizePaidShippingGroups(paidShippingGroups),
        applySubscribeWaiver(shippingFeeOfGroupBeforeSubscribe, shippingFeeByGroup(shippingFeeSettingsForGroups, false), { ...subscribeConfig, remoteFee: null }),
      ).totalShippingFee - (subscribeWaiverOn ? shippingFee : Math.max(0, shippingFee - subscribePotentialAmount)))
    : 0;
  const chargeableShippingItemsForNotice = getChargeableShippingItems(items);
  const hasNormalShippingItemForNotice = chargeableShippingItemsForNotice.some(
    (item) => shippingGroupOf(item) === "normal",
  );
  const hasVendorShippingItemForNotice = chargeableShippingItemsForNotice.some(
    (item) => { const g = shippingGroupOf(item); return g === "vendor" || g === "vendor2"; },
  );
  const hasOverseasShippingItemForNotice = chargeableShippingItemsForNotice.some(
    (item) => shippingGroupOf(item) === "overseas",
  );
  const paidVendorGroupForNotice = paidShippingGroups.vendor || paidShippingGroups.vendor2;
  const isFreeShippingEvent = baseShippingFee <= 0;
  const shippingNoticeText = (() => {
    if (chargeableShippingItemsForNotice.length <= 0) return "";

    if (shippingFee > 0) {
      if (shippingFeeBreakdown.overseasShippingFee > 0 && shippingFeeBreakdown.overseasShippingFee < shippingFee) {
        return `해외배송 상품은 따로 출고돼 배송비가 따로 붙어요. 총 배송비 ${won(shippingFee)}입니다.`;
      }

      if (shippingFeeBreakdown.overseasShippingFee > 0) {
        return `해외배송 상품 배송비 ${won(shippingFee)}이 적용됩니다.`;
      }

      if ([shippingFeeBreakdown.normalShippingFee, shippingFeeBreakdown.vendor1ShippingFee, shippingFeeBreakdown.vendor2ShippingFee].filter((fee) => fee > 0).length >= 2) {
        return `일반배송·업체배송이 함께 있어 배송비가 따로따로 붙어요. 총 배송비 ${won(shippingFee)}입니다.`;
      }

      if (shippingFeeBreakdown.vendorShippingFee > 0 && paidShippingGroups.normal) {
        return `기존 일반배송 주문과는 별도 출고되는 업체배송 상품이라 배송비 ${won(shippingFee)}이 추가 적용됩니다.`;
      }

      if (shippingFeeBreakdown.normalShippingFee > 0 && paidVendorGroupForNotice) {
        return `기존 업체배송 주문과는 별도 출고되는 일반배송 상품이라 배송비 ${won(shippingFee)}이 적용됩니다.`;
      }

      if (shippingFeeBreakdown.vendorShippingFee > 0) {
        return `업체배송 상품 배송비 ${won(shippingFee)}이 적용됩니다.`;
      }

      if (isRemoteAreaShippingAddress) {
        return `제주/도서/산간 배송지 기준 배송비 ${won(shippingFee)}이 적용됩니다.`;
      }

      return ""; // [㊽] 바로 아래 금액표 「배송비」와 중복 — 기본 경우만 숨김(업체배송·제주·별도출고 안내는 유지). 계산 무변경
    }

    if (hasOverseasShippingItemForNotice && paidShippingGroups.overseas && !hasNormalShippingItemForNotice && !hasVendorShippingItemForNotice) {
      return "기존 해외배송 주문과 합배송되어 이번 주문서 배송비는 0원입니다.";
    }

    if (isFreeShippingEvent) {
      return "무료배송 이벤트가 적용되어 이번 주문서 배송비는 0원입니다.";
    }

    if (hasNormalShippingItemForNotice && hasVendorShippingItemForNotice && paidShippingGroups.normal && paidVendorGroupForNotice) {
      return "기존 일반배송/업체배송 주문과 각각 합배송되어 이번 주문서 배송비는 0원입니다.";
    }

    if (hasVendorShippingItemForNotice && paidVendorGroupForNotice && !hasNormalShippingItemForNotice) {
      return "기존 업체배송 주문과 합배송되어 이번 주문서 배송비는 0원입니다.";
    }

    if (hasNormalShippingItemForNotice && paidShippingGroups.normal && !hasVendorShippingItemForNotice) {
      return "기존 일반배송 주문과 합배송되어 이번 주문서 배송비는 0원입니다.";
    }

    if (hasVendorShippingItemForNotice && paidVendorGroupForNotice) {
      return "기존 업체배송 주문과 합배송되어 이번 주문서 배송비는 0원입니다.";
    }

    if (hasNormalShippingItemForNotice && paidShippingGroups.normal) {
      return "기존 일반배송 주문과 합배송되어 이번 주문서 배송비는 0원입니다.";
    }

    return "합배송/무료배송 조건으로 이번 주문서 배송비는 0원입니다.";
  })();
  const cardRateForCustomer = customerCardRate;

  const isAutoLoggedIn =
    hasSavedInfo &&
    !isKakaoLoginReturn &&
    !isEditingCustomerInfo &&
    !isEditMode &&
    Boolean(customerPhone && youtubeNickname && customerName);

  type OperatorTestOrderFlags = {
    isTestOrder: boolean;
    testOrderReason: string;
    operatorTestPhone: string | null;
    excludeFromSettlement: boolean;
    excludeFromPaymentMatch: boolean;
    excludeFromShipping: boolean;
    excludeFromPicking: boolean;
  };

  const EMPTY_OPERATOR_TEST_ORDER_FLAGS: OperatorTestOrderFlags = {
    isTestOrder: false,
    testOrderReason: "",
    operatorTestPhone: null,
    excludeFromSettlement: false,
    excludeFromPaymentMatch: false,
    excludeFromShipping: false,
    excludeFromPicking: false,
  };

  const getOperatorTestOrderFlags = async (phoneValue: string): Promise<OperatorTestOrderFlags> => {
    const cleanPhone = normalizePhone(phoneValue);

    if (cleanPhone.length < 9 || cleanPhone.length > 11) {
      return EMPTY_OPERATOR_TEST_ORDER_FLAGS;
    }

    try {
      const response = await fetch(`/api/customer-test-account?phone=${encodeURIComponent(cleanPhone)}`, {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok || !payload?.isOperatorTestAccount) {
        return EMPTY_OPERATOR_TEST_ORDER_FLAGS;
      }

      return {
        isTestOrder: true,
        testOrderReason: "운영자 테스트 계정 주문",
        operatorTestPhone: cleanPhone,
        excludeFromSettlement: Boolean(payload.excludeFromSettlement),
        excludeFromPaymentMatch: Boolean(payload.excludeFromPaymentMatch),
        excludeFromShipping: Boolean(payload.excludeFromShipping),
        excludeFromPicking: Boolean(payload.excludeFromPicking),
      };
    } catch {
      return EMPTY_OPERATOR_TEST_ORDER_FLAGS;
    }
  };

  // [2026-08-13 사장님 요청] 관리자(운영자 테스트 계정)도 진짜 주문을 넣어야 할 때가 있다.
  //   - operator_test_accounts 에 등록된 번호일 때만 주문서에 테스트/실주문 선택 UI를 띄운다.
  //   - 일반 손님은 operatorTestAccount 가 항상 null → 화면에도 안 보이고 동작에도 영향 없음.
  //   - 기본값은 "테스트 주문 ON"(기존 동작 그대로). 체크를 풀어야만 실제 주문으로 접수된다.
  const [operatorTestAccount, setOperatorTestAccount] = useState<OperatorTestOrderFlags | null>(null);
  // Optional customer view hides operator controls only; message visibility is identical for everyone.
  const [viewAsCustomer, setViewAsCustomer] = useState(false);
  useEffect(() => {
    try {
      const v = new URLSearchParams(window.location.search).get("view");
      if (v === "customer") window.sessionStorage.setItem("ruru_view_customer", "1");
      if (v === "off") window.sessionStorage.removeItem("ruru_view_customer");
      setViewAsCustomer(window.sessionStorage.getItem("ruru_view_customer") === "1");
    } catch { /* 저장소 못 쓰면 평소 화면 */ }
  }, []);
  const [adminTestOrderMode, setAdminTestOrderMode] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const clean = normalizePhone(customerPhone || "");

    if (clean.length < 10 || clean.length > 11) {
      setOperatorTestAccount(null);
      setLiveViewerRolePhone(clean);
      return;
    }

    (async () => {
      const flags = await getOperatorTestOrderFlags(clean);
      if (!cancelled) {
        setOperatorTestAccount(flags.isTestOrder ? flags : null);
        setLiveViewerRolePhone(clean);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerPhone]);

  const refreshCustomerBlockStatus = async (phoneValue: string) => {
    const cleanPhone = normalizePhone(phoneValue);

    if (cleanPhone.length < 9 || cleanPhone.length > 11) {
      const result = { blocked: false, checking: false, message: "" };
      setCustomerBlockStatus(result);
      return result;
    }

    setCustomerBlockStatus((current) => ({ ...current, checking: true }));

    try {
      const response = await fetch(`/api/customer-block-check?phone=${encodeURIComponent(cleanPhone)}`, {
        cache: "no-store",
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.message || "차단 여부 확인 실패");
      }

      const result = {
        blocked: Boolean(payload.blocked),
        checking: false,
        message: Boolean(payload.blocked) ? "현재 주문서 작성이 제한되어 있습니다." : "",
      };

      setCustomerBlockStatus(result);
      return result;
    } catch {
      const result = { blocked: false, checking: false, message: "" };
      setCustomerBlockStatus(result);
      return result;
    }
  };

  useEffect(() => {
    loadOrderSettings();
    // [2026-08-21] 어떤 경로로 끝나든(성공/오류/예외) 반드시 로드완료로 표시한다.
    //   안 그러면 예외 1번에 방송 배너가 영영 안 뜬다. 표시 전용 안전장치.
    void loadBroadcast().catch(() => { setProductListState("error"); setBroadcastLoaded(true); });
    clearLegacyCustomerSessionIfNeeded();
    loadSavedCustomerInfo();
    // [2026-09-04 사장님 지시 · 서버가 이긴다] 회원의 정체성은 카카오 계정(8/31 확정)인데,
    //   여기 "처음 열릴 때 채우기"만 폰에 저장된 (옛)번호로 DB를 찾고 있었다.
    //   실사고(초-이/최유진): DB엔 본인 번호·기본배송지가 정확히 있는데, 폰의 옛 번호로 조회가 빗나가
    //   폰에 남은 옛 지인 선물 배송지가 주문서에 그대로 들어갔다.
    //   → 카카오 계정으로 정답 줄을 먼저 찾아 화면·폰 저장값을 서버 값으로 맞춘다(applyCustomerFromRow가 덮어씀).
    //     카카오 계정이 없거나 조회 실패면 기존 번호 조회 그대로(동작 무변경). 읽기 전용 — DB엔 아무것도 안 쓴다.
    const savedPhone = (typeof window !== "undefined" && window.localStorage.getItem("ruru_customer_phone")) || "";
    const savedKakaoId = (() => {
      try { return String(window.localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { return ""; }
    })();
    if (savedKakaoId) {
      void (async () => {
        try {
          const applied = await loadExistingCustomerByKakaoId(savedKakaoId);
          if (!applied && savedPhone.trim()) await loadExistingCustomerByKakaoPhone(savedPhone);
        } catch {
          if (savedPhone.trim()) void loadExistingCustomerByKakaoPhone(savedPhone);
        }
      })();
    } else if (savedPhone.trim()) {
      void loadExistingCustomerByKakaoPhone(savedPhone);
    }
  }, []);

  // [2026-09-05 사장님 확정 · 카카오 필수, 예외 없음] 회원의 정체성 = 카카오ID. 카톡 간편로그인이 유일한 입구다.
  //   이 브라우저에 카카오ID가 없으면(전화번호만 남은 옛 브라우저·/order 직접 접속) 시작 화면(/)으로 보내
  //   카톡 로그인을 거치게 한다. 8/31 강제 재로그인과 같은 방식 — 주문·포인트·입금엔 아무 영향 없음.
  //   임시주문서는 localStorage에 그대로 남는다. 설정 토글 없음(카카오가 죽으면 시작 화면 로그인도 안 되므로 무의미).
  useEffect(() => {
    if (typeof window === "undefined") return;
    let kid = "";
    try { kid = String(window.localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { kid = ""; }
    if (kid) return;
    // 방송 채팅 딥링크(/order?p=상품ID)로 온 새 손님은 카톡 로그인 뒤 그 상품이 열리도록 p 를 잠시 보관(아래 딥링크 effect가 읽고 지움)
    try {
      const pendingP = new URLSearchParams(window.location.search).get("p") || "";
      if (pendingP.trim()) window.localStorage.setItem("ruru_pending_deeplink_p", pendingP.trim());
    } catch { /* 무시 */ }
    showCustomerNotice("카카오톡 로그인 후 주문할 수 있어요. 시작 화면으로 이동합니다.");
    const timer = window.setTimeout(() => window.location.replace("/"), 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const cleanPhone = normalizePhone(customerPhone);

    if (cleanPhone.length < 9 || cleanPhone.length > 11) {
      setCustomerBlockStatus({ blocked: false, checking: false, message: "" });
      return;
    }

    const timer = window.setTimeout(() => {
      refreshCustomerBlockStatus(cleanPhone);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [customerPhone]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const savedConsentVersion = window.localStorage.getItem(PRIVACY_CONSENT_STORAGE_KEY) || "";
    if (savedConsentVersion === PRIVACY_CONSENT_VERSION) {
      setHasPrivacyConsent(true);
      setPrivacyConsentChecked(true);
    }
  }, []);

  // 저장된 고객정보가 있으면 개인정보 동의 완료 처리
  useEffect(() => {
    if (typeof window === "undefined") return;

    const hasSavedCustomerInfo = Boolean(
      youtubeNickname.trim() &&
        customerName.trim() &&
        customerPhone.trim()
    );

    if (!hasSavedCustomerInfo) return;

    window.localStorage.setItem(PRIVACY_CONSENT_STORAGE_KEY, PRIVACY_CONSENT_VERSION);
                      setHasPrivacyConsent(true);
    setHasPrivacyConsent(true);
    setPrivacyConsentChecked(true);
  }, [youtubeNickname, customerName, customerPhone]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const cameFromKakao = params.get("kakao") === "1";
    const nextMode = params.get("mode");
    const savedKakaoNickname = window.localStorage.getItem("ruru_kakao_nickname") || "";

    if (savedKakaoNickname) {
      setKakaoNickname(savedKakaoNickname);
    }

    if (cameFromKakao) {
      const handleKakaoReturn = async () => {
        const savedPhone = window.localStorage.getItem("ruru_customer_phone") || "";
        const savedYoutubeNickname = window.localStorage.getItem("ruru_youtube_nickname") || "";
        const savedName = window.localStorage.getItem("ruru_customer_name") || "";
        const savedAddress = window.localStorage.getItem("ruru_customer_address") || "";
        const savedDetailAddress = window.localStorage.getItem("ruru_customer_detail_address") || "";

        const hasSavedYoutubeNickname = Boolean(savedYoutubeNickname.trim());
        const hasSavedCustomerInfo = Boolean(
          savedPhone.trim() &&
            savedName.trim() &&
            savedAddress.trim() &&
            savedDetailAddress.trim()
        );

        if (hasSavedYoutubeNickname && hasSavedCustomerInfo) {
          const nicknameConfirmed = isYoutubeNicknameConfirmVersionCurrent();

          setHasSavedInfo(true);
          setIsEditingCustomerInfo(false);
          setShowSavedCustomerDetail(false);
          setCustomerMode("load");
          setIsCustomerInfoOpen(false);
          setIsKakaoLoginReturn(!nicknameConfirmed);
          // localStorage엔 배송지 목록이 없으므로 DB에서 shipping_addresses를 채운다.
          if (savedPhone.trim()) {
            await loadExistingCustomerByKakaoPhone(savedPhone);
          }
          window.history.replaceState(null, "", "/order");
          return;
        }

        if (!hasSavedYoutubeNickname && savedPhone.trim()) {
          const restored = await loadExistingCustomerByKakaoPhone(savedPhone);

          if (restored) {
            markYoutubeNicknameConfirmVersionCurrent();
            const nicknameConfirmed = isYoutubeNicknameConfirmVersionCurrent();

            setHasSavedInfo(true);
            setIsEditingCustomerInfo(false);
            setShowSavedCustomerDetail(false);
            setCustomerMode("load");
            setIsCustomerInfoOpen(false);
            setIsKakaoLoginReturn(!nicknameConfirmed);
            window.history.replaceState(null, "", "/order");

            if (nicknameConfirmed) {
              setTimeout(() => {
                document.getElementById("ruru-shop-top")?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              }, 250);
            }
            return;
          }
        }

        if (hasSavedYoutubeNickname && !hasSavedCustomerInfo) {
          setIsKakaoLoginReturn(false);
          setHasSavedInfo(false);
          setIsEditingCustomerInfo(true);
          setShowSavedCustomerDetail(false);
          setCustomerMode("new");
          setIsCustomerInfoOpen(true);
          window.history.replaceState(null, "", "/order");
          return;
        }

        setIsKakaoLoginReturn(true);

        if (!hasSavedCustomerInfo) {
          setIsEditingCustomerInfo(false);
          setShowSavedCustomerDetail(false);
          setCustomerMode("new");
          setIsCustomerInfoOpen(true);
        }

        window.history.replaceState(null, "", "/order");
      };

      setKakaoRestoreChecking(true);
      void handleKakaoReturn().finally(() => setKakaoRestoreChecking(false));
      return;
    }

    if (nextMode === "edit") return;

    const savedPhone = window.localStorage.getItem("ruru_customer_phone") || "";
    const savedYoutubeNickname = window.localStorage.getItem("ruru_youtube_nickname") || "";
    const savedName = window.localStorage.getItem("ruru_customer_name") || "";

    if (!(savedPhone && savedYoutubeNickname && savedName)) {
      window.location.replace("/");
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const nextMode = new URLSearchParams(window.location.search).get("mode");
    if (nextMode !== "edit") return;

    setIsEditMode(true);
    setIsEditingCustomerInfo(true);
    setCustomerMode("new");
    setIsCustomerInfoOpen(true);
  }, []);

  useEffect(() => {
    if (!isEditMode) return;
    if (isEditingCustomerInfo) return;
    if (!hasSavedInfo) return;
    if (!customerPhone || !youtubeNickname || !customerName) return;

    setIsEditMode(false);

    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "/order");
    }
  }, [isEditMode, isEditingCustomerInfo, hasSavedInfo, customerPhone, youtubeNickname, customerName]);

  useEffect(() => {
    return blockCustomerCopyEvents();
  }, []);

  useEffect(() => {
    if (isEditingCustomerInfo) {
      setIsCustomerInfoOpen(true);
      return;
    }

    if (hasSavedInfo) {
      setIsCustomerInfoOpen(false);
      setCustomerMode("load");
      return;
    }

    if (isKakaoLoginReturn) {
      setIsCustomerInfoOpen(true);
      setCustomerMode("new");
      return;
    }

    setIsCustomerInfoOpen(true);
    setCustomerMode("load");
  }, [hasSavedInfo, isEditingCustomerInfo, isKakaoLoginReturn]);

  useEffect(() => {
    const cleanPhone = normalizePhone(customerPhone);

    if (cleanPhone.length < 9) {
      setAlreadyPaidShipping(false);
      return;
    }

    const timer = window.setTimeout(() => {
      void checkAlreadyPaidShipping(cleanPhone);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    customerPhone,
    zipcode,
    address,
    detailAddress,
    combineShippingSettings.enabled,
    combineShippingSettings.startAt,
    combineShippingSettings.endAt,
    broadcast?.id,
    broadcast?.status,
    broadcast?.started_at,
    broadcast?.created_at,
  ]);


  const settingsRetriedRef = useRef(false);
  const loadOrderSettings = async () => {
    const { data, error } = await supabase
      .from("settings")
      .select("key,value")
      .in("key", [
        "customer_card_extra_rate",
        "actual_card_fee_rate",
        "card_payment_min_amount",
        "default_shipping_fee",
        "remote_area_shipping_fee",
        "vendor_shipping_fee",
        "vendor_remote_area_shipping_fee",
        "overseas_shipping_fee",
        "overseas_remote_area_shipping_fee",
        "point_auto_earn_enabled",
        "point_earn_rate",
        "direct_input_enabled",
        "howto_enabled",
        "howto_steps",
        "howto_audience",
        CUSTOMER_THEME_KEY,
        "popup_notice_enabled",
        CUSTOMER_NOTICE_ID_KEY,
        "popup_notice_title",
        "popup_notice_text",
        "popup_notice_bar",
        "popup_notice_fontsize",
        "popup_notice_color",
        "popup_band_url",
        PROMO_POPUP_KEY,
        PROMO_POPUP_LEGACY_KEY,
        SUBSCRIBE_FREE_SHIP_KEY,
        FINAL_SUBMIT_CONFIRMATION_KEY,
        ...ORDER_PURCHASE_CONSENT_KEYS,
        "product_notice_mode",
        "product_notice_custom",
        PURCHASE_CHECKPOINT_KEY,
        ...COMBINE_SHIPPING_SETTING_KEYS,
      ]);

    if (error) {
      console.warn("설정 불러오기 오류", error.message);
      // 일시적 지연이면 한 번만 다시 시도(직접입력 버튼이 계속 숨겨진 채로 남지 않게).
      if (!settingsRetriedRef.current) {
        settingsRetriedRef.current = true;
        setTimeout(() => { void loadOrderSettings(); }, 2500);
      }
      return;
    }

    const readNumber = (key: string, fallback: number) => {
      const found = (data || []).find((item: any) => item.key === key);
      const parsed = Number(found?.value);
      return Number.isFinite(parsed) ? parsed : fallback;
    };

    const nextCustomerCardRate = Math.min(20, Math.max(0, readNumber("customer_card_extra_rate", 10)));
    const nextActualCardFeeRate = Math.min(20, Math.max(0, readNumber("actual_card_fee_rate", 7)));
    const nextCardPaymentMinAmount = Math.max(0, Math.round(readNumber("card_payment_min_amount", 100000)));
    const nextDefaultShippingFee = Math.max(0, readNumber("default_shipping_fee", 4000));
    const nextRemoteAreaShippingFee = Math.max(nextDefaultShippingFee, readNumber("remote_area_shipping_fee", 6000));

    setCustomerCardRate(nextCustomerCardRate);
    setActualCardFeeRate(nextActualCardFeeRate);
    setCardPaymentMinAmount(nextCardPaymentMinAmount);
    setDefaultShippingFee(nextDefaultShippingFee);
    setRemoteAreaShippingFee(nextRemoteAreaShippingFee);
    {
      const nextVendorFee = Math.max(0, readNumber("vendor_shipping_fee", 4000));
      setVendorShippingFeeSetting(nextVendorFee);
      setVendorRemoteShippingFeeSetting(Math.max(nextVendorFee, readNumber("vendor_remote_area_shipping_fee", 7000)));
      const nextOverseasFee = Math.max(0, readNumber("overseas_shipping_fee", 0));
      setOverseasShippingFeeSetting(nextOverseasFee);
      // 해외배송 제주/산간 — 저장 안 했으면 해외배송비와 같은 금액, 해외배송비보다 낮게는 안 함
      setOverseasRemoteShippingFeeSetting(Math.max(nextOverseasFee, readNumber("overseas_remote_area_shipping_fee", nextOverseasFee)));
    }
    setCombineShippingSettings(parseCombineShippingSettings(data));
    setSubscribeConfig(parseSubscribeFreeShip(data || []));

    // 포인트 자동적립 안내 문구용 (자동적립 ON + 적립률>0 일 때만 N% 표시, OFF면 0=숨김)
    const pointAutoEarnEnabled =
      String((data || []).find((item: any) => item.key === "point_auto_earn_enabled")?.value || "").trim() === "true";
    const pointEarnRate = Math.min(100, Math.max(0, readNumber("point_earn_rate", 0)));
    setPointEarnRateForDisplay(pointAutoEarnEnabled ? pointEarnRate : 0);

    // [2026-09-22 사장님] 주문 안내 문구의 «전체 기본값»(설정 → 주문서 표시). 상품별 설정이 없을 때만 쓰인다.
    setProductNoticeGlobal({
      mode: String((data || []).find((i: any) => i.key === "product_notice_mode")?.value || "off"),
      custom: String((data || []).find((i: any) => i.key === "product_notice_custom")?.value || ""),
    });
    setPurchaseCheckpoint(parsePurchaseCheckpoint((data || []).find((i: any) => i.key === PURCHASE_CHECKPOINT_KEY)?.value));
    setDirectInputEnabled(
      String((data || []).find((i: any) => i.key === "direct_input_enabled")?.value || "true").trim() !== "false",
    );

    // 주문 방법 팝업: 관리자 설정 ON + "오늘 하루 열지 않기"가 안 걸려 있으면 표시
    const howtoOn = String((data || []).find((i: any) => i.key === "howto_enabled")?.value || "true").trim() !== "false";
    const howtoCfg = parseHowtoSteps((data || []).find((i: any) => i.key === "howto_steps")?.value);
    setHowToSteps(howtoCfg.steps);
    setHowToWarn(howtoCfg.warn);
    // [2026-11-10] 대상(howto_audience): new(기본) = 처음 온 손님만 — 한 번 닫으면 그 폰에선 다시 안 뜸 / all = 닫으면 24시간 안 뜸
    {
      const themeSetting = parseCustomerTheme((data || []).find((i: any) => i.key === CUSTOMER_THEME_KEY)?.value);
      themeSettingRef.current = themeSetting;
      const pick = themePickRef.current;
      if (pick) setThemePreview(resolveCustomerThemeAttr(themeSetting, pick.explicit, pick.tb, pick.tc, pick.td));
    }
    const howtoNewOnly = String((data || []).find((i: any) => i.key === "howto_audience")?.value || "new").trim() !== "all";
    setHowToNewOnly(howtoNewOnly);
    setHowToEnabled(howtoOn);
    if (howtoOn) {
      let hidden = false;
      try {
        if (howtoNewOnly) {
          hidden = localStorage.getItem("ruru_howto_done") === "1";
        } else {
          const hideUntil = Number(localStorage.getItem("ruru_howto_hide_until") || "0");
          hidden = Number.isFinite(hideUntil) && Date.now() < hideUntil;
        }
      } catch {
        hidden = false;
      }
      if (!hidden) setHowToOpen(true);
    }

    // 접속 팝업 공지: 설정값 반영 + "24시간 안 보기"가 안 걸려 있으면 접속하자마자 표시
    // 공지 조회가 지연되어도 주문 확인·구매동의 설정은 즉시 적용한다.
    setFinalSubmitConfirmationEnabled(parseFinalSubmitConfirmationEnabled(data || []));
    setPurchaseConsentConfig(parseOrderPurchaseConsentSettings(data || []));
    const pEnabled = String((data || []).find((i: any) => i.key === "popup_notice_enabled")?.value || "").trim() === "true";
    const noticeSource = await resolveCustomerNotice(data || [], async (id) => {
      const result = await supabase.from("notices").select("id,title,content,is_visible").eq("id", id).eq("is_visible", true).maybeSingle();
      if (result.error) throw result.error;
      return result.data;
    });
    const pText = String((data || []).find((i: any) => i.key === "popup_notice_text")?.value || "");
    const pBand = String((data || []).find((i: any) => i.key === "popup_band_url")?.value || "").trim() || "https://band.us/@ruru8249";
    const pTitle = String((data || []).find((i: any) => i.key === "popup_notice_title")?.value || "");
    const pFont = String((data || []).find((i: any) => i.key === "popup_notice_fontsize")?.value || "").trim() || "normal";
    const pColor = String((data || []).find((i: any) => i.key === "popup_notice_color")?.value || "").trim() || "#7B2D43";
    setPopupNoticeEnabled(pEnabled);
    setPopupNoticeText(pText);
    setPopupNoticeBarLine(noticeSource.bar);
    setPopupBandUrl(pBand);
    setPromoPopupConfig(parsePromoPopup(data || []));
    setPopupNoticeTitle(pTitle);
    setTopNoticeId(noticeSource.linked && noticeSource.available ? Number((data || []).find((i: any) => i.key === CUSTOMER_NOTICE_ID_KEY)?.value) : null);
    setTopNoticeTitle(noticeSource.linked && noticeSource.available ? noticeSource.title : "");
    setPopupNoticeFontSize(pFont);
    setPopupNoticeColor(pColor);
    // [2026-08-30 공지 방식 변경] 전체 공지를 매번 팝업으로 덮지 않는다.
    //   · 평소에는 화면 맨 위 「띠」로 계속 보인다 — 손님이 닫을 필요가 없다.
    //   · 팝업은 「처음 들어온 손님」에게만 1회. (밴드 가입 노출은 사장님이 실제로 효과를 보신 부분이라 유지)
    //   · 「24시간 안 보기」를 눌렀으면 그것도 존중한다.
    //   근거: NN/g — 모달은 데이터 손실 방지·필수 입력에만.
    //        구글 — 닫아야만 페이지를 볼 수 있는 팝업은 검색 순위 페널티(예외는 법적 고지).
    //        업계 공통 — 같은 내용을 반복해서 띄우면 읽지 않고 닫는다.
    let suppressed = false;
    let firstVisit = true;
    try {
      const hideUntil = Number(localStorage.getItem("ruru_popup_notice_hide_until") || "0");
      suppressed = Number.isFinite(hideUntil) && Date.now() < hideUntil;
      firstVisit = !localStorage.getItem("ruru_popup_notice_seen");
    } catch {
      suppressed = false;
      firstVisit = false;   // 저장소를 못 쓰면 팝업을 띄우지 않는다(매번 뜨는 것보다 낫다)
    }
    const hasNotice = pEnabled && pText.trim().length > 0;
    setPopupOpen(hasNotice && firstVisit && !suppressed);
    if (hasNotice && firstVisit) {
      try { localStorage.setItem("ruru_popup_notice_seen", String(Date.now())); } catch { /* 무시 */ }
    }
  };

  const loadSavedCustomerInfo = () => {
    const savedPhone = localStorage.getItem("ruru_customer_phone") || "";
    const savedNickname = localStorage.getItem("ruru_youtube_nickname") || "";
    const savedName = localStorage.getItem("ruru_customer_name") || "";
    const savedZipcode = localStorage.getItem("ruru_customer_zipcode") || "";
    const savedAddress = localStorage.getItem("ruru_customer_address") || "";
    const savedDetailAddress = localStorage.getItem("ruru_customer_detail_address") || "";

    if (savedPhone || savedNickname || savedName || savedAddress) {
      setHasSavedInfo(true);
      setCustomerMode("load");
    }

    if (savedPhone) setCustomerPhone(savedPhone);
    if (savedNickname) setYoutubeNickname(savedNickname);
    if (savedName) setCustomerName(savedName);
    if (savedZipcode) setZipcode(savedZipcode);
    if (savedAddress) setAddress(savedAddress);
    if (savedDetailAddress) setDetailAddress(savedDetailAddress);
  };

  const applyCustomerFromRow = (customer: any, fallbackPhone = "") => {
    if (Array.isArray(customer?.shipping_addresses)) {
      setShippingAddresses(customer.shipping_addresses);
    }
    const nextNickname = String(customer?.youtube_nickname || "").trim();
    const nextName = String(customer?.customer_name || "").trim();
    const nextPhone = normalizePhone(customer?.customer_phone || fallbackPhone);
    // 기본배송지(isDefault, 없으면 [0]) 우선 — 배열 항목은 camelCase(detailAddress/zipcode). 배열 기본주소가 있으면 그걸,
    // 없으면 기존 단일 컬럼(snake_case) fallback. (배송지 변경이 배열에만 반영되던 주소 불일치 수정)
    const shippingArr = Array.isArray(customer?.shipping_addresses) ? customer.shipping_addresses : null;
    const defaultShippingAddr = shippingArr ? (shippingArr.find((a: any) => a?.isDefault) ?? shippingArr[0]) : null;
    const useDefaultShipping = Boolean(defaultShippingAddr && String(defaultShippingAddr.address || "").trim());
    const nextZipcode = useDefaultShipping ? String(defaultShippingAddr.zipcode || "").trim() : String(customer?.zipcode || "").trim();
    const nextAddress = useDefaultShipping ? String(defaultShippingAddr.address || "").trim() : String(customer?.address || "").trim();
    const nextDetailAddress = useDefaultShipping ? String(defaultShippingAddr.detailAddress || "").trim() : String(customer?.detail_address || "").trim();

    if (nextNickname) {
      setYoutubeNickname(nextNickname);
      localStorage.setItem("ruru_youtube_nickname", nextNickname);
    }

    if (nextNickname) {
      markYoutubeNicknameConfirmVersionCurrent();
    }

    if (nextName) {
      setCustomerName(nextName);
      localStorage.setItem("ruru_customer_name", nextName);
    }

    if (nextPhone) {
      setCustomerPhone(nextPhone);
      localStorage.setItem("ruru_customer_phone", nextPhone);
    }

    if (nextZipcode) {
      setZipcode(nextZipcode);
      localStorage.setItem("ruru_customer_zipcode", nextZipcode);
    }

    if (nextAddress) {
      setAddress(nextAddress);
      localStorage.setItem("ruru_customer_address", nextAddress);
    }

    if (nextDetailAddress) {
      setDetailAddress(nextDetailAddress);
      localStorage.setItem("ruru_customer_detail_address", nextDetailAddress);
    }

    // 받는사람(배송) — 기본배송지의 받는 분/연락처. 없으면 주문자명/전화로 fallback.
    setRecipientName((useDefaultShipping ? String(defaultShippingAddr?.name || "").trim() : "") || nextName);
    setRecipientPhone((useDefaultShipping ? String(defaultShippingAddr?.phone || "").trim() : "") || nextPhone);

    if (nextPhone || nextNickname || nextName || nextAddress) {
      setHasSavedInfo(true);
      setCustomerMode("load");
    }

    return Boolean(nextNickname && nextPhone);
  };

  const loadExistingCustomerByKakaoPhone = async (phoneValue: string) => {
    const cleanPhone = normalizePhone(phoneValue);          // 표시/applyCustomerFromRow fallback(하이픈)
    const phoneKey = onlyNumber(phoneValue);                // DB customer_phone 키(숫자만, 2026-06-16 정규화)

    if (phoneKey.length < 9) return false;

    // DB는 숫자만으로 통일됨. 안전하게 숫자/하이픈 둘 다 조회(하이픈은 잔존 시 대비).
    const phoneValues = Array.from(new Set([phoneKey, cleanPhone].filter(Boolean)));

    // kakao_id가 있는 row 우선, 없으면 last_order_at 최신순
    const { data: allRows, error } = await supabase
      .from("customers")
      .select("*")
      .in("customer_phone", phoneValues)
      .order("last_order_at", { ascending: false })
      .limit(5);
    const data = allRows
      ? [...allRows].sort((a, b) => {
          const aHasKakao = a.kakao_id ? 1 : 0;
          const bHasKakao = b.kakao_id ? 1 : 0;
          if (bHasKakao !== aHasKakao) return bHasKakao - aHasKakao;
          const aAddr = Array.isArray(a.shipping_addresses) ? a.shipping_addresses.length : 0;
          const bAddr = Array.isArray(b.shipping_addresses) ? b.shipping_addresses.length : 0;
          return bAddr - aAddr;
        })
      : null;

    if (error) {
      console.error("카카오 기존 고객정보 조회 오류:", error.message);
      return false;
    }

    const customer = data?.[0];

    if (!customer) return false;

    // Phase1-2(중복 row 병합 + 전화번호 숫자키 통일)로 단일 row가 확정 조회됨 →
    // 빈배열 시 700ms 재조회 땜질 불필요(제거). 진실원천은 DB 단일 row 유지.
    return applyCustomerFromRow(customer, cleanPhone);
  };

  // [2026-09-04 서버가 이긴다] 카카오 계정으로 회원 정답 줄을 읽어 화면+폰 저장값을 맞춘다.
  //   saveCustomer(4429)와 같은 기준: kakao_id 일치 · created_at 최신 1줄. 읽기 전용.
  const loadExistingCustomerByKakaoId = async (kakaoId: string) => {
    const kid = String(kakaoId || "").trim();
    if (!kid) return false;
    const { data, error } = await supabase
      .from("customers")
      .select("*")
      .eq("kakao_id", kid)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) {
      console.error("카카오ID 고객정보 조회 오류:", error.message);
      return false;
    }
    const customer = data?.[0];
    if (!customer) return false;
    return applyCustomerFromRow(customer, normalizePhone(customer?.customer_phone || ""));
  };



  const loadGroupBuyQuickProductsFromCatalog = async () => {
    // [2027-01-01] 상품이 1,000개를 넘으면(실측 1,152개) 한 번에 다 안 와서 새 상품(쇼핑몰 진열 롱샴 2개)이 빠졌음
    //   → 번호순으로 1,000개씩 끝까지 읽는다(읽기만, 걸러내는 규칙 무변경)
    const data: any[] = [];
    let error: { message: string } | null = null;
    for (let from = 0; from < 20000; from += 1000) {
      const page = await supabase
        .from("products")
        .select("*, image_url, main_image_url, external_image_url, detail_image_urls, image_path")
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (page.error) { error = page.error; break; }
      const rows = page.data || [];
      data.push(...rows);
      if (rows.length < 1000) break;
    }

    if (error) {
      console.warn("등록상품 빠른선택 불러오기 오류", error.message);
      setGroupBuyQuickProductsFromCatalog([]);
      return false;
    }

    let linkedProducts;
    try {
      const catalog = await loadProductBrandCatalog((data || []).map(row => String(row.id)));
      linkedProducts = buildBrandOrderCatalog(catalog.products, catalog.links, catalog.products.map(row => String(row.id)));
    } catch {
      setGroupBuyQuickProductsFromCatalog([]);
      showCustomerNotice("상품 연결 정보를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.");
      return false;
    }
    const nextProducts = linkedProducts
      .map((product: any) => normalizeOrderProductRow(product))
      .filter((product) => product.product_name.trim())
      .filter((product) => (product.status !== "숨김" || productSuggestionEnabled(product)) && product.status !== "deleted");

    setGroupBuyQuickProductsFromCatalog(nextProducts);
    return true;
  };

  const loadBroadcast = async () => {
    setProductListState("loading");

    // 쇼핑몰 열기/닫기 상태(settings.shop_open) — 값 "false"면 닫힘, 그 외/없음은 열림(기본).
    const shopRequest = supabase
      .from("settings")
      .select("value")
      .eq("key", "shop_open")
      .maybeSingle();

    // [리뉴얼] 다음 방송 일시(표시 전용) — 없거나 실패하면 배너에서 그 줄만 안 나온다.
    const nextLiveRequest = supabase
      .from("settings")
      .select("value")
      .eq("key", "next_live_text")
      .maybeSingle();

    // [2026-11-09] 「잠시 쉬는 중」 문구(사장님이 방송 관리에서 바꿈) — 없거나 실패하면 기본 문구
    const pausedTextRequest = supabase
      .from("settings")
      .select("value")
      .eq("key", LIVE_PAUSED_TEXT_KEY)
      .maybeSingle();

    // [2026-11-25] 방송 종료 예정 시각 — 따로 읽음(실패해도 방송 화면엔 영향 없음, 카운트다운만 안 뜸)
    void Promise.resolve(supabase.from("settings").select("value").eq("key", LIVE_END_PLAN_KEY).maybeSingle())
      .then(({ data: endRow }) => setLiveEndPlan(parseLiveEndPlan(endRow?.value)), () => setLiveEndPlan(null));

    // [2026-11-09] 「방송 보며 주문」 설정(누구에게·처음 화면) — 없거나 실패하면 꺼짐
    const liveWatchRequest = Promise.resolve(supabase
      .from("settings")
      .select("value")
      .eq("key", LIVE_WATCH_KEY)
      .maybeSingle());

    const broadcastRequest = Promise.resolve(supabase
      .from("broadcasts")
      .select("*")
      .eq("status", "ON")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle());
    // Preload the public emoji dictionary only for a known eligible initial live view.
    // Chat history is read fresh alongside its realtime subscription (no snapshot gap).
    void Promise.all([liveWatchRequest, broadcastRequest]).then(([watch, live]) => {
      const setting = parseLiveWatchSetting(watch.data?.value);
      const bid = live.data?.id;
      if (live.error || !bid || setting.audience === "off" || !youtubeVideoIdFromUrl(live.data?.youtube_live_url || live.data?.youtube_url)) return;
      let remembered: string | null = null;
      let kid = "";
      let phone = "";
      try {
        remembered = window.sessionStorage.getItem(liveWatchViewKey(bid));
        kid = String(window.localStorage.getItem("ruru_kakao_id") || "").trim();
        phone = String(window.localStorage.getItem("ruru_customer_phone") || "");
      } catch { /* storage unavailable: use the configured first view */ }
      if (!initialLiveView(setting, remembered) || !canUseLiveWatch({ setting, broadcastOn: true, videoId: youtubeVideoIdFromUrl(live.data?.youtube_live_url || live.data?.youtube_url), isAdminViewer: operatorTestAccount !== null, viewerPhone: phone })) return;
      liveReadPrefetch.current?.preload(`/api/live-chat/emoji${kid ? `?kakao_id=${encodeURIComponent(kid)}` : ""}`);
    }).catch(() => { /* normal entry reads can retry */ });
    const [{ data: shopSetting }, { data: nextLiveSetting }, { data: pausedTextSetting }, { data: liveWatchSettingRow }, { data: liveData, error }] = await Promise.all([shopRequest, nextLiveRequest, pausedTextRequest, liveWatchRequest, broadcastRequest]);
    // [2026-12-07 사장님 「주문서 사이트에서 실제 방송처럼 시험 · 관리자만」] 진짜 방송이 없고 주소에 ?yttest=1 이면
    //   서버가 관리자 로그인을 확인한 뒤 «시험 방송»(가짜 번호·DB 에 없는 방송)을 내려줌 → 이 화면에서만 방송 ON 처럼 보임. 손님·주문·돈 무접촉.
    let data: any = liveData;
    if (!data && !error && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("yttest") === "1") {
      try {
        const r = await fetch("/api/youtube/chat-test?broadcast=1", { cache: "no-store" });
        const j = await r.json().catch(() => null);
        if (j?.ok && j.broadcast) data = j.broadcast;
      } catch { /* 시험 방송 못 받으면 평소 화면 */ }
    }
    setLiveWatchSetting(parseLiveWatchSetting(liveWatchSettingRow?.value));
    setShopOpen(String(shopSetting?.value ?? "").trim().toLowerCase() !== "false");
    setNextLiveText(String(nextLiveSetting?.value ?? "").trim());
    setLivePausedText(resolveLivePausedText(pausedTextSetting?.value));

    if (error) {
      console.warn("방송정보 불러오기 오류", error.message);
      setBroadcast(null);
      setBroadcastProducts([]);
      setBroadcastLoaded(true);
      setProductListState("error");
      return;
    }

    if (!data) {
      setBroadcast(null);
      setBroadcastProducts([]);
      setBroadcastLoaded(true);
      const ok = await loadGroupBuyQuickProductsFromCatalog();
      setProductListState(ok ? "ready" : "error");
      return;
    }

    setBroadcast(data);
    setBroadcastLoaded(true);
    const ok = await loadBroadcastProducts(data.id);
    setProductListState(ok ? "ready" : "error");
    // 전체 목록은 추천/기존 주문 옵션 조회에도 사용하므로 따로 유지한다.
    // 방송 카드 준비 상태는 방송 상품 조회 결과로만 결정한다.
    void loadGroupBuyQuickProductsFromCatalog().catch(() => {});
  };

  // [라이브 동기화] 방송 ON 동안 45초마다 방송 상품(고정상품 포함) 재조회 — 관리자가 "지금 띄운 상품"을 바꾸면
  // 고객 목록 맨 위 강조 카드가 자동 반영. 읽기 전용 폴링(탭이 보일 때만), 주문/돈 로직 무관.
  useEffect(() => {
    const on = String(broadcast?.status || "").toUpperCase() === "ON";
    const bid = broadcast?.id;
    if (!on || !bid) return;
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void loadBroadcastProducts(bid);
      // [2026-09-20] 📌 고정은 broadcasts 한 줄(widget_pin_*)에 저장된다.
      //   예전엔 broadcast_products 만 다시 읽어서, 방송 중에 고정을 바꿔도
      //   이미 페이지를 열어둔 손님 화면에는 끝까지 반영되지 않았다.
      //   기본키 1건 조회라 서버 부담이 거의 없다(Nano 컴퓨트 고려).
      void (async () => {
        const { data: fresh } = await supabase
          .from("broadcasts")
          .select("*") // [2026-11-09] paused_at 포함(칸이 아직 없는 DB 에서도 조회가 안 깨지게 * — 기본키 1건)
          .eq("id", bid)
          .maybeSingle();
        if (!fresh) return;
        setBroadcast((prev: any) => (prev && String(prev.id) === String(fresh.id) ? (prev.__ytTest ? { ...prev, ...fresh, status: "ON", is_deleted: false, youtube_live_url: prev.youtube_live_url } : { ...prev, ...fresh }) : prev));
      })();
    }, 45000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broadcast?.status, broadcast?.id]);

  // [2026-11-02 사장님 「등록 안 된 상품을 어떻게 장바구니에 담아」] 방송 OFF 화면을 열어 둔 손님 — 새 방송이 켜지면 1분 안에
  //   방송 상품 화면으로 바꾼다(전엔 새로고침 전까지 쇼핑몰/전체 상품이 그대로 남아 방송에 없는 상품을 담을 수 있었음).
  //   읽기 전용 1건 조회·탭이 보일 때만. 주문/돈 로직 무관.
  useEffect(() => {
    if (!broadcastLoaded) return;
    const on = String(broadcast?.status || "").toUpperCase() === "ON";
    if (on) return;
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void (async () => {
        const { data: live } = await supabase.from("broadcasts").select("id").eq("status", "ON").limit(1).maybeSingle();
        if (live?.id) void loadBroadcast();
      })();
    }, 60000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broadcast?.status, broadcastLoaded]);

  const loadBroadcastProducts = async (broadcastId: string | number) => {
    const { data, error } = await supabase
      .from("broadcast_products")
      .select("product_id, sort_order, products(id)")
      .eq("broadcast_id", broadcastId);

    if (error) {
      console.warn("방송상품 불러오기 오류", error.message);
      return false;
    }

    let linkedRows;
    try {
      const ids = (data || []).filter(row => row.products).map(row => String(row.product_id));
      const catalog = await loadProductBrandCatalog(ids);
      const available = new Set(catalog.products.map(row => String(row.id)));
      const sorts = new Map((data || []).map(row => [String(row.product_id), row.sort_order]));
      linkedRows = buildBrandOrderCatalog(catalog.products, catalog.links, ids.filter(id => available.has(id)))
        .map(product => ({products:product,sort_order:sorts.get(String(product.id))}));
    } catch {
      showCustomerNotice("상품 연결 정보를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.");
      return false;
    }
    const nextProducts = linkedRows
      .map((row: any) => (row.products ? { ...row.products, __bpSort: row.sort_order } : null))
      .filter((product: any) => product)
      .map((product: any) => ({
        id: product.id,
        __linked_order_sources: product.__linked_order_sources,
        __linked_brand_parent: product.__linked_brand_parent,
        product_name: product.product_name || "",
        price: Number(product.price || 0),
        product_note: product.product_note ?? null,
        description: String(product.description ?? ""),
        detail_description: String(product.detail_description ?? ""),
        product_description: String(product.product_description ?? ""),
        detail_image_urls: product.detail_image_urls ?? product.detailImageUrls ?? product.detail_images ?? null,
        images: product.images ?? null,
        product_images: product.product_images ?? null,
        // 카드 이미지: 기존엔 image_url/main_image_url/thumbnail_url을 빠뜨려 broadcast 상품 이미지가 안 떴음.
        // 카탈로그(normalizeOrderProductRow)와 동일하게 메인 이미지를 사전 해석해 보존한다.
        image_url: pickOrderProductImageUrl(product),
        main_image_url: product.main_image_url ?? null,
        thumbnail_url: product.thumbnail_url ?? null,
        // [2026-09-20 버그수정] 방송 ON 경로도 판매 집계 컬럼을 보존해야 통계 배지가 뜬다(카탈로그와 동일).
        sold_qty_total: Number(product.sold_qty_total ?? 0),
        sold_qty_30d: Number(product.sold_qty_30d ?? 0),
        repeat_buyer_count: Number(product.repeat_buyer_count ?? 0),
        sales_rank_pct: product.sales_rank_pct ?? null,
        is_pinned: Boolean(product.is_pinned) || Boolean(product.pinned),
        pinned: Boolean(product.pinned) || Boolean(product.is_pinned),
        pinned_at: String(product.pinned_at ?? ""),
        sort_order: Number(product.__bpSort ?? product.sort_order ?? product.display_order ?? 999999),
        display_order: Number(product.display_order ?? product.sort_order ?? 999999),
        created_at: String(product.created_at ?? ""),
        updated_at: String(product.updated_at ?? ""),
        stock: Number(product.stock || 0),
        status: product.status || "판매중",
        is_visible: product.is_visible ?? null,
        product_type: product.product_type || "방송상품",
        shipping_type: product.shipping_type || "일반",
        combine_shipping: product.combine_shipping || "Y",
        badge_type: String(product.badge_type || "none"),
        badge_types:
          Array.isArray((product as any)?.badge_types) && (product as any).badge_types.length
            ? (product as any).badge_types.map((x: any) => String(x))
            : product.badge_type && product.badge_type !== "none"
              ? [String(product.badge_type)]
              : [],
        // 옵션/없음입력 토글 신호: 고객 옵션 판단(getRegisteredOptionMode)이 읽을 수 있게 그대로 통과시킨다.
        color_options: product.color_options ?? null,
        size_options: product.size_options ?? null,
        size_option_enabled: product.size_option_enabled ?? null,
        color_option_enabled: product.color_option_enabled ?? null,
        color: product.color ?? null,
        size: product.size ?? null,
        colors: product.colors ?? null,
        sizes: product.sizes ?? null,
        product_colors: product.product_colors ?? null,
        product_sizes: product.product_sizes ?? null,
      }));

    setBroadcastProducts(nextProducts);
    setProductListState("ready");
    return true;
  };


  const loadCombineShippingSettings = async (requestId?: number) => {
    const { data, error } = await supabase
      .from("settings")
      .select("key,value")
      .in("key", COMBINE_SHIPPING_SETTING_KEYS);

    if (error) {
      console.warn("합배송 설정 불러오기 오류", error.message);
      throw new Error("배송비 확인을 위한 설정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }

    const nextSettings = parseCombineShippingSettings(data);
    if (requestId === undefined || requestId === combineShippingRequestRef.current) {
      setCombineShippingSettings(nextSettings);
    }

    return nextSettings;
  };

  // [2026-09-22] 합배송 «같은 주소» 판정은 lib/shippingAddressKey.ts 하나로 합쳤다.
  //   서버(app/api/customer-orders/submit/route.ts)와 반드시 같은 함수를 써야 한다.
  //   한쪽만 다르면 손님은 0원을 보내는데 서버가 막아 주문 자체가 실패한다.
  const currentShippingAddressSignature = shippingAddressKey(address, detailAddress);
  // [2026-12-08 사장님 「캡처 대신 제출 창에서 구독했어요/안 했어요」] 구독 «본인 응답»
  //   · 주문서 창을 열 때마다 대답을 비운다 → 「안 했어요」 손님은 다음 주문서에서 또 묻는다.
  //   · 「구독했어요」를 누르면 본인 응답으로 저장(서버) → 그 뒤로는 안 묻고 초록 줄만(지금 캡처 인증 손님과 같음).
  //   · 같은 방송(합배송 범위)에서 앞 주문서 배송비를 냈으면 그 금액을 이번 주문서에서 뺀다(금액은 서버 미리보기 → 제출 때 서버가 다시 계산).
  const [subscribeAnswer, setSubscribeAnswer] = useState<"yes" | "no" | null>(null);
  const [subscribeAnswerSaving, setSubscribeAnswerSaving] = useState(false);
  const [subscribeAnswerError, setSubscribeAnswerError] = useState("");
  const [subscribeAskHighlight, setSubscribeAskHighlight] = useState(false);
  const [shipCreditAmount, setShipCreditAmount] = useState(0);
  const [shipCreditPotential, setShipCreditPotential] = useState(0);
  useEffect(() => {
    if (!orderSheetOpen) return;
    setSubscribeAnswer(null);
    setSubscribeAnswerError("");
    setSubscribeAskHighlight(false);
  }, [orderSheetOpen]);
  const subscribeHasPaidWaivableGroup = subscribeConfig.groups.some((g) => paidShippingGroups[g]);
  const shipCreditPreviewOn = subscribeFreeShipActive && !subscribeStatusLoading && Boolean(subscribeKakaoId)
    && subscribeHasPaidWaivableGroup && Boolean(currentShippingAddressSignature) && (subscribeWaiverOn || subscribeShouldShow);
  const shipCreditAssume = !subscribeWaiverOn;
  useEffect(() => {
    if (!shipCreditPreviewOn || !orderSheetOpen) {
      if (!shipCreditPreviewOn) { setShipCreditAmount(0); setShipCreditPotential(0); }
      return;
    }
    let alive = true;
    void fetch("/api/subscribe-verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "credit", kakao_id: subscribeKakaoId, customer_phone: customerPhone, address, detail_address: detailAddress, assume: shipCreditAssume }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        const amount = j?.ok === true ? Math.max(0, Math.round(Number(j.amount) || 0)) : 0;
        if (shipCreditAssume) { setShipCreditPotential(amount); setShipCreditAmount(0); }
        else { setShipCreditAmount(amount); setShipCreditPotential(0); }
      })
      .catch(() => { if (alive) { setShipCreditAmount(0); setShipCreditPotential(0); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipCreditPreviewOn, shipCreditAssume, orderSheetOpen, subscribeKakaoId, currentShippingAddressSignature, subscribeStatusReload]);
  const answerSubscribeYes = async () => {
    if (subscribeAnswerSaving) return;
    setSubscribeAskHighlight(false);
    if (!subscribeKakaoId) { setSubscribeAnswerError("카카오 로그인 후 다시 눌러 주세요."); return; }
    setSubscribeAnswerSaving(true);
    setSubscribeAnswerError("");
    try {
      const res = await fetch("/api/subscribe-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "self", kakao_id: subscribeKakaoId, customer_phone: customerPhone, youtube_nickname: youtubeNickname }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || j?.ok !== true) {
        setSubscribeAnswerError(String(j?.message || "잠시 문제가 생겼어요. 한 번 더 눌러 주세요."));
        return;
      }
      setSubscribeAnswer("yes");
      onSubscribeVerified();
    } catch {
      setSubscribeAnswerError("인터넷 연결을 확인하고 한 번 더 눌러 주세요.");
    } finally {
      setSubscribeAnswerSaving(false);
    }
  };
  const answerSubscribeNo = () => {
    if (subscribeAnswerSaving) return;
    setSubscribeAnswer("no");
    setSubscribeAnswerError("");
    setSubscribeAskHighlight(false);
  };
  const combineShippingContextRef = useRef("");
  const combineShippingContext = JSON.stringify([
    normalizePhone(customerPhone), currentShippingAddressSignature,
    broadcast?.id, broadcast?.status, broadcast?.started_at, broadcast?.created_at,
  ]);
  useLayoutEffect(() => {
    combineShippingContextRef.current = combineShippingContext;
  }, [combineShippingContext]);

  const resolveCurrentCombineShippingSettings = (sourceSettings: CombineShippingSettings): CombineShippingSettings => {
    // 관리자 수동 시간설정이 켜져있고 "지금 유효"하면 방송 ON이어도 시간범위를 우선한다.
    //   (방송을 껐다 켜거나 쇼핑몰 모드여도, 이 범위 안이면 created_at 기준으로 합배송)
    if (isCombineShippingActiveNow(sourceSettings)) {
      return {
        ...sourceSettings,
        enabled: true,
        startAt: sourceSettings.startAt,
        endAt: sourceSettings.endAt,
      };
    }

    const activeBroadcastId = String(broadcast?.id || "").trim();
    const activeBroadcastStatus = String(broadcast?.status || "").trim().toUpperCase();
    const activeBroadcastStartAt = String(broadcast?.started_at || broadcast?.created_at || "").trim();

    if (activeBroadcastId && activeBroadcastStatus === "ON" && activeBroadcastStartAt) {
      const startedAtTime = new Date(activeBroadcastStartAt).getTime();

      if (Number.isFinite(startedAtTime)) {
        return {
          ...sourceSettings,
          enabled: true,
          startAt: new Date(startedAtTime).toISOString(),
          endAt: "2999-12-31T23:59:59.999Z",
        };
      }
    }

    const lookupWindow = resolveCombineShippingLookupWindow(sourceSettings);

    return {
      ...sourceSettings,
      enabled: true,
      startAt: lookupWindow.startAt,
      endAt: lookupWindow.endAt,
    };
  };

  const getCombineShippingLocalKey = (
    phoneValue: string,
    settings: CombineShippingSettings,
    addressSignature = currentShippingAddressSignature,
  ) => {
    const cleanPhone = normalizePhone(phoneValue);
    const safeAddressSignature = addressSignature || "no-address";

    return [
      "ruru_combine_shipping_paid_v2",
      cleanPhone,
      safeAddressSignature,
      settings.startAt || "no_start",
      settings.endAt || "no_end",
    ].join(":");
  };

  const hasPaidShippingInThisBrowser = (
    phoneValue: string,
    settings: CombineShippingSettings,
    addressSignature = currentShippingAddressSignature,
  ) => {
    if (typeof window === "undefined") return false;

    const key = getCombineShippingLocalKey(phoneValue, settings, addressSignature);
    const savedValue = window.localStorage.getItem(key);

    if (savedValue !== "Y") return false;

    const endMs = new Date(settings.endAt).getTime();

    if (!Number.isFinite(endMs)) return false;

    return Date.now() <= endMs;
  };

  const markPaidShippingInThisBrowser = (
    phoneValue: string,
    settings: CombineShippingSettings,
    addressSignature = currentShippingAddressSignature,
  ) => {
    if (typeof window === "undefined") return;

    const cleanPhone = normalizePhone(phoneValue);

    if (cleanPhone.length < 9) return;
    if (!settings.startAt || !settings.endAt) return;
    if (!addressSignature) return;

    const key = getCombineShippingLocalKey(cleanPhone, settings, addressSignature);

    window.localStorage.setItem(key, "Y");
  };

  const checkAlreadyPaidShippingGroups = async (phoneValue = customerPhone): Promise<PaidShippingGroups> => {
    const requestId = ++combineShippingRequestRef.current;
    const requestContext = combineShippingContextRef.current;
    const isCurrentRequest = () => requestId === combineShippingRequestRef.current &&
      requestContext === combineShippingContextRef.current;
    const assertCurrentRequest = () => {
      if (!isCurrentRequest()) throw new Error("배송비 확인 중 주문 정보가 변경되었습니다. 다시 시도해 주세요.");
    };
    const cleanPhone = normalizePhone(phoneValue);
    const addressSignature = currentShippingAddressSignature;

    if (cleanPhone.length < 9 || !addressSignature) {
      setAlreadyPaidShipping(false);
      setPaidShippingGroups({ ...EMPTY_PAID_SHIPPING_GROUPS });
      return { ...EMPTY_PAID_SHIPPING_GROUPS };
    }

    try {
    const loadedSettings = await loadCombineShippingSettings(requestId);
    assertCurrentRequest();
    const settings = resolveCurrentCombineShippingSettings(loadedSettings);

    const formattedPhone = formatOrderPhone(cleanPhone);
    const phoneValues = Array.from(new Set([cleanPhone, formattedPhone].filter(Boolean)));

    // 합배 기준: 방송 ON이면 "같은 방송(broadcast_id)"으로 직접 묶는다.
    //   기존엔 시간 window(사실상 한국시간 '그날')로만 조회해서, 방송을 여러 날 켜두거나
    //   자정을 넘기면 다음날 주문에 배송비가 또 붙던 버그가 있었음(날짜·타임존·started_at 파싱에 흔들림).
    //   broadcast_id 직접 매칭은 날짜와 무관하게 같은 방송이면 합배(같은 주소 한정)됨.
    //   방송 OFF(쇼핑몰 모드)거나 broadcast 미로드면 기존 시간 window로 폴백.
    //   단, 관리자 수동 시간설정이 지금 유효하면 방송 무관하게 시간 window(created_at) 기준을 우선한다.
    const adminWindowActive = isCombineShippingActiveNow(loadedSettings);
    const activeBroadcastIdForCombine = String(broadcast?.id || "").trim();
    const combineByBroadcastId =
      !adminWindowActive &&
      activeBroadcastIdForCombine.length > 0 &&
      String(broadcast?.status || "").trim().toUpperCase() === "ON";

    // [2026-09-05 정체성 통일 · 사장님 확정] 회원의 정체성 = 카카오ID. 전화번호는 폴백일 뿐이다.
    //   카카오 로그인 손님: kakao_id 가 같은 주문만 "내 주문"으로 합배송. 전화번호는 kakao_id 가 안 찍힌
    //   옛 주문을 찾을 때만 쓴다(아래 필터에서 다른 카카오 계정이 찍힌 주문은 전화가 같아도 제외).
    //   카카오 없는 옛 손님: 기존 전화 조회 그대로. 주소 동일·같은 방송/시간창·취소 제외 조건은 그대로.
    //   서버 assertShippingFeeNotSkipped(submit/route.ts)와 같은 기준.
    const kakaoIdForCombine = (() => {
      try { return String(window.localStorage.getItem("ruru_kakao_id") || "").trim().replace(/[^0-9A-Za-z_-]/g, ""); } catch { return ""; }
    })();

    let combineQuery = supabase
      .from("orders")
      .select("id, product_id, customer_phone, kakao_id, shipping_fee, adjusted_shipping_fee, order_manage_status, created_at, zipcode, address, detail_address, broadcast_id, is_deleted");

    combineQuery = kakaoIdForCombine
      ? combineQuery.or(`kakao_id.eq.${kakaoIdForCombine},customer_phone.in.(${phoneValues.join(",")})`)
      : combineQuery.in("customer_phone", phoneValues);

    combineQuery = combineByBroadcastId
      ? combineQuery.eq("broadcast_id", activeBroadcastIdForCombine)
      : combineQuery.gte("created_at", settings.startAt).lte("created_at", settings.endAt);

    const { data, error } = await combineQuery.limit(100);

    if (error) {
      console.warn("기존 배송비 확인 오류", error.message);
      throw new Error("배송비 확인을 위한 기존 주문을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
    assertCurrentRequest();

    const activeCombineShippingOrders = (data || []).filter((order: any) => {
      if (isCanceledOrderForCombineShipping(order)) return false;
      // [2026-09-06 사장님 승인] 관리자가 삭제한 주문(is_deleted=true)은 합배송 근거에서 제외.
      //   (null/false 는 그대로 유효 — JS 비교라 is_deleted 가 null 인 옛 행이 빠지는 일 없음)
      if (order?.is_deleted === true) return false;
      // [2026-11-22] 구독 인증 1회 무료배송 주문도 같은 합배송 기간의 정상 주문이다.
      // 취소/삭제·배송지·배송 갈래·기간 기준만 적용한다. 배송비 납부 여부로 차별하지 않는다.
      // 카카오 손님이면: 내 kakao_id 주문 또는 kakao_id 없는(옛) 주문만. 다른 카카오 계정 주문은 제외.
      if (kakaoIdForCombine) {
        const rowKakao = String(order?.kakao_id || "").trim();
        if (rowKakao && rowKakao !== kakaoIdForCombine) return false;
      }
      return true;
    });

    // [2026-07-17 사장님 정책 확정] 합배송 기준 주문 = "배송비를 낸 주문"이 아니라
    //   "합배송 범위(시간창/같은방송) 안의 같은 주소 유효 주문 전부"(배송비 0원짜리 포함).
    //   기존 hasPaidShippingFee(배송비>0) 게이트 때문에 무료배송 상품만 먼저 산 고객의
    //   다음 주문에 배송비가 붙던 것(스마일 사례, id 2612/2647→2675)을 제거.
    //   취소/환불 제외는 위 activeCombineShippingOrders 필터가 담당(정규식), 주소 동일 조건 유지.
    const paidShippingOrders = activeCombineShippingOrders.filter((order: any) => {
      const orderAddressSignature = shippingAddressKey(order.address, order.detail_address);

      return Boolean(orderAddressSignature && orderAddressSignature === addressSignature);
    });

    const productIds = Array.from(
      new Set(
        paidShippingOrders
          .map((order: any) => String(order?.product_id || "").trim())
          .filter(Boolean),
      ),
    );

    const productShippingMap = new Map<string, Record<string, unknown>>();

    if (productIds.length > 0) {
      const { data: products, error: productError } = await supabase
        .from("products")
        .select("id, shipping_type, combine_shipping, product_type, badge_type, badge_types")
        .in("id", productIds);

      if (productError) {
        console.warn("배송비 상품유형 확인 오류", productError.message);
        throw new Error("배송비 확인을 위한 상품 배송유형을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
      } else {
        (products || []).forEach((product: any) => {
          productShippingMap.set(String(product.id), product);
        });
      }
    }

    const groups: PaidShippingGroups = { ...EMPTY_PAID_SHIPPING_GROUPS };

    paidShippingOrders.forEach((order: any) => {
      const productId = String(order?.product_id || "").trim();
      const product = productId ? productShippingMap.get(productId) : null;
      // normal / vendor(업체1) / vendor2(업체2) / overseas(해외배송비 > 0 이고 해외배송 배지)
      const group = product ? resolveShippingGroup(product, overseasShippingOn && hasOverseasBadge(product)) : "normal";

      groups[group] = true;
    });

    assertCurrentRequest();
    verifiedCombineShippingSettingsRef.current = loadedSettings;
    if (anyPaidShippingGroup(groups)) {
      markPaidShippingInThisBrowser(cleanPhone, settings, addressSignature);
    }

    setPaidShippingGroups(groups);
    setPaidShippingScopeKey(JSON.stringify([
      cleanPhone, addressSignature, loadedSettings.enabled, loadedSettings.startAt, loadedSettings.endAt,
    ]));
    setAlreadyPaidShipping(anyPaidShippingGroup(groups));
    setCombineShippingCheckError("");
    return groups;
    } catch (error) {
      // 조회 실패는 '기존 주문 없음'이 아니다. 이전 표시를 유지하고 제출은 상위 catch로 중단한다.
      if (isCurrentRequest()) setCombineShippingCheckError("배송비를 확인하지 못했습니다. 표시된 배송비는 미확정이며, 주문 제출 시 다시 확인합니다.");
      throw error;
    }
  };

  const checkAlreadyPaidShipping = async (phoneValue = customerPhone) => {
    try {
      const groups = await checkAlreadyPaidShippingGroups(phoneValue);
      return anyPaidShippingGroup(groups);
    } catch (error) {
      // 자동 재조회 실패는 처리하되, submitOrder는 위 검증 함수를 직접 호출하여 실패 시 저장하지 않는다.
      console.warn("합배송 자동 확인 실패", error);
      return false;
    }
  };

  const logoutCustomerInfo = () => {
    void fetch("/api/live-chat/session", { method: "DELETE", keepalive: true }).catch(() => {});
    localStorage.removeItem("ruru_chat_identity");
    window.dispatchEvent(new Event("ruru-chat-logout"));

    [
      "ruru_customer_phone",
      "ruru_youtube_nickname",
      "ruru_customer_name",
      "ruru_customer_zipcode",
      "ruru_customer_address",
      "ruru_customer_detail_address",
    ].forEach((key) => localStorage.removeItem(key));

    setYoutubeNickname("");
    setCustomerName("");
    setCustomerPhone("");
    setZipcode("");
    setAddress("");
    setDetailAddress("");
    setRequestMemo("");
    setAlreadyPaidShipping(false);
    setPaidShippingGroups({ ...EMPTY_PAID_SHIPPING_GROUPS });
    
    setLoginName("");
    setLoginPhone("");
    setHasSavedInfo(false);
    setShowSavedCustomerDetail(false);
    setIsEditingCustomerInfo(false);
    setIsCustomerInfoOpen(true);
    setCustomerMode("load");

    
      showCustomerNotice("로그아웃되었습니다. 오늘도 좋은 하루 보내세요 😊", "success");

    if (typeof window !== "undefined") {
      window.location.replace("/");   // [2026-09-11] /home 은 없어짐(시작 화면으로)
    }
};

  const startEditCustomerInfo = () => {
    setIsEditingCustomerInfo(true);
    setIsCustomerInfoOpen(true);
    setCustomerMode("new");
    
    setTimeout(() => {
      document.getElementById("youtubeNicknameInput")?.focus();
    }, 100);
  };

  const cancelEditCustomerInfo = () => {
    setIsEditingCustomerInfo(false);
    
    loadSavedCustomerInfo();
    setIsCustomerInfoOpen(false);
    setCustomerMode("load");
  };

  const openNewCustomerInfoForm = () => {
    setIsEditingCustomerInfo(false);
    setShowSavedCustomerDetail(false);
    setCustomerMode("new");
    setIsCustomerInfoOpen(true);

    window.setTimeout(() => {
      document.getElementById("youtubeNicknameInput")?.focus();
    }, 100);
  };

  const startKakaoLogin = () => {
    if (typeof window === "undefined") return;

    const restApiKey = process.env.NEXT_PUBLIC_KAKAO_REST_API_KEY || "";

    if (!restApiKey) {
      showCustomerNotice("카카오톡 로그인 설정값이 없습니다. 관리자에게 문의해 주세요.");
      return;
    }

    const redirectUri = `${window.location.origin}/auth/kakao/callback`;
    const params = new URLSearchParams({
      client_id: restApiKey,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "profile_nickname,profile_image,phone_number,shipping_address",
    });

    window.location.href = `https://kauth.kakao.com/oauth/authorize?${params.toString()}`;
  };

  // 담기 완료 직후 주문서(오늘의 상품/담긴 상품) 영역으로 부드럽게 스크롤.
  // 모든 담기 경로에서 일관되게 쓰도록 공용 헬퍼로 분리.
  const scrollToOrderProductList = () => {
    if (typeof window === "undefined") return;

    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    window.setTimeout(() => {
      document
        .getElementById("orderProductListSection")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  };

  const scrollToProductInput = () => {
    window.setTimeout(() => {
      const target =
        document.getElementById("ruru-shop-top") ||
        document.getElementById("firstProductNameInput");

      target?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });

      document.getElementById("firstProductNameInput")?.focus();
    }, 150);
  };

  const handleYoutubeNicknameChange = (value: string) => {
    setYoutubeNickname(value);
    setYoutubeNicknameError("");
  };

  const getDuplicateYoutubeNicknameMessage = async (nicknameValue: string, phoneValue: string) => {
    const cleanNickname = nicknameValue.trim();
    const cleanPhone = normalizePhone(phoneValue);

    if (!cleanNickname) return "";

    // [2026-09-09] kakao_id 도 같이 본다 — «내 카톡이 이미 쓰던 이름»을 남의 이름으로 오해하지 않으려고.
    //   (폰을 바꿔 localStorage 가 빈 손님은 관문에서 번호를 아직 모른다 → 카톡으로 본인 확인)
    const { data, error } = await supabase
      .from("customers")
      .select("id, customer_phone, youtube_nickname, kakao_id")
      .eq("youtube_nickname", cleanNickname)
      .limit(5);

    if (error) {
      console.error("유튜브 닉네임 중복 확인 오류:", error.message);
      return "";
    }

    const myKakaoId =
      typeof localStorage !== "undefined" ? String(localStorage.getItem("ruru_kakao_id") || "").trim() : "";

    // [2026-09-09 구멍 수정 · 용서린 사고] 판정 규칙은 lib/nicknameConflict.ts 한 곳으로 옮겼다.
    //   예전 조건은 «내 번호를 알 때만» 남인지 따졌는데(cleanPhone), 닉네임 관문은 번호를 넣기 «전» 화면이라
    //   새 카톡 손님은 cleanPhone 이 "" → 검사가 통째로 무력화돼 누구나 남의 닉네임을 가져갈 수 있었다.
    //   (실측: customers 91=01071437473 / 2855=01086247473 둘 다 youtube_nickname '용서린')
    //   시험: scripts/test-nickname-conflict.mjs (9개)
    const duplicated = isNicknameTakenByOthers({
      rows: (data || []) as any[],
      myPhone: cleanPhone,
      myKakaoId,
    });

    if (!duplicated) return "";

    return [
      "이미 사용 중인 유튜브 닉네임(@핸들명)입니다.",
      "",
      "주문 확인이 정확히 되도록",
      "닉네임 뒤에 전화번호 끝 4자리를 붙여 입력해 주세요.",
      "",
      "예) 홍길동1234",
    ].join("\n");
  };

  // [닉네임 DB 즉시저장 · 2026-07-22 사장님 지시] 닉네임 관문 통과/재방문 시 customers에 바로 반영.
  //   기존엔 localStorage에만 저장돼 "주문서 제출 전 회원"이 전부 닉네임 미입력으로 남던 문제 해결.
  //   fire-and-forget: 실패해도 로그인/주문 흐름을 절대 막지 않음. 같은 (번호,닉네임)은 세션당 1회만 전송.
  //   돈/주문/입금 로직 무관 — customer-login-sync(고객 자동등록 API)에 youtube_nickname만 추가로 실어 보냄.
  const syncYoutubeNicknameToServer = async (nickname: string) => {
    try {
      const cleanNick = String(nickname || "").trim();
      const phone = normalizePhone(customerPhone);
      // [2026-08-30] 이 API 는 회원의 customer_phone 을 옮긴다.
      //   반쪽짜리 번호가 절대 들어가면 안 된다(계정분리 사고). 완성된 번호만 보낸다.
      if (!cleanNick || !isOrderablePhone(phone)) return;
      const dedupeKey = `ruru_nick_synced_v2_${phone}_${cleanNick}`;
      if (typeof sessionStorage !== "undefined" && sessionStorage.getItem(dedupeKey)) return;
      const res = await fetch("/api/customer-login-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_phone: phone,
          youtube_nickname: cleanNick,
          kakao_id: typeof localStorage !== "undefined" ? localStorage.getItem("ruru_kakao_id") || "" : "",
          kakao_nickname: typeof localStorage !== "undefined" ? localStorage.getItem("ruru_kakao_nickname") || "" : "",
          customer_name: customerName.trim(),
        }),
      });
      if (typeof sessionStorage !== "undefined") sessionStorage.setItem(dedupeKey, "1");
      // [2026-08-31 사장님 사고 제보] 관리자가 바꾼 닉네임이 손님 폰 옛 값에 도로 덮이던 사고
      //   → 서버가 알려준 정답 닉네임으로 폰 저장값·화면을 맞춘다 (서버가 이긴다)
      try {
        const json = await res.json().catch(() => null);
        // [2026-09-11] 서버가 «남이 쓰는 이름»이라 저장을 거절했다 → 폰에 남은 값을 버리고 갈림길로 보낸다.
        //   이걸 안 하면 손님 화면엔 그 이름이 남아 있는데 DB엔 없어서, 주문서에 «없는 이름»이 실린다
        //   (= 입금자명 매칭이 깨진다).
        if (json?.nickname_taken) {
          try { localStorage.removeItem("ruru_youtube_nickname"); } catch { /* 무시 */ }
          setYoutubeNickname("");
          setNicknameConflict(cleanNick);
          return;
        }
        // [2026-11-10] 같은 번호의 회원에 «다른 카카오 계정»으로 들어온 경우 — 회원의 원래 카카오 번호로 맞춘다.
        //   (사이트 곳곳이 카카오 번호로 회원을 찾기 때문 — 채팅·정보수정·구매제한·구독인증 등)
        const serverKakao = String(json?.server_kakao_id || "").trim();
        if (serverKakao && typeof localStorage !== "undefined" && localStorage.getItem("ruru_kakao_id") !== serverKakao) localStorage.setItem("ruru_kakao_id", serverKakao);
        const serverNick = String(json?.server_youtube_nickname || "").trim();
        if (serverNick && serverNick !== cleanNick) {
          setYoutubeNickname(serverNick);
          if (typeof localStorage !== "undefined") localStorage.setItem("ruru_youtube_nickname", serverNick);
        }
      } catch { /* 교정 실패해도 주문 흐름엔 영향 없음 */ }
    } catch {
      // 조용히 무시 — 다음 방문/제출 때 다시 채워짐
    }
  };

  // [2026-09-09] 관문 «통과» 부분만 따로 뺐다 — 계정 연결 화면에서 정해진 이름으로도 똑같이 통과시키려고.
  //   내용은 예전과 한 글자도 다르지 않다(저장 → 동기화 → 정보 유무에 따라 다음 화면).
  const passYoutubeNicknameGate = (cleanNickname: string) => {
    setNicknameConflict("");
    setYoutubeNicknameError("");
    localStorage.setItem("ruru_youtube_nickname", cleanNickname);
    markYoutubeNicknameConfirmVersionCurrent();
    setYoutubeNickname(cleanNickname);
    setIsKakaoLoginReturn(false);

    // [닉네임 DB 즉시저장] 관문 통과 순간 회원 DB에도 반영 (전화번호가 아직 없으면 아래 재방문 효과가 나중에 처리)
    void syncYoutubeNicknameToServer(cleanNickname);

    const hasRequiredCustomerInfo = Boolean(
      customerName.trim() &&
      normalizePhone(customerPhone).length >= 9 &&
      address.trim() &&
      detailAddress.trim()
    );

    if (hasRequiredCustomerInfo) {
      setHasSavedInfo(true);
      setIsEditingCustomerInfo(false);
      setIsCustomerInfoOpen(false);
      setCustomerMode("load");
      scrollToProductInput();
      return;
    }

    setHasSavedInfo(false);
    setIsEditingCustomerInfo(true);
    setCustomerMode("new");
    setIsCustomerInfoOpen(true);

    window.setTimeout(() => {
      document.getElementById("customerNameInput")?.focus();
    }, 100);
  };

  const confirmKakaoYoutubeNickname = async () => {
    const cleanNickname = youtubeNickname.trim();

    if (!cleanNickname) {
      setYoutubeNicknameError("유튜브 라이브 채팅에 보이는 닉네임(@핸들명)을 입력해 주세요.");
      return;
    }
    // [2026-11-29] 안내 그림의 예시 닉네임을 그대로 따라 쓰면 막는다(본인 핸들명만).
    if (isExampleHandle(cleanNickname)) {
      setYoutubeNicknameError(EXAMPLE_HANDLE_MESSAGE);
      return;
    }

    const duplicateMessage = await getDuplicateYoutubeNicknameMessage(cleanNickname, customerPhone);

    if (duplicateMessage) {
      // [2026-09-09 용서린 사고] 예전엔 여기서 빨간 안내만 띄우고 끝이라 손님이 갇혔다.
      //   → 갈림길 화면으로 보낸다. "예전에 주문하신 분인가요?" 한 줄만 물어본다.
      setYoutubeNicknameError("");
      setNicknameConflict(cleanNickname);
      return;
    }

    passYoutubeNicknameGate(cleanNickname);
  };

  const loadCustomerByNamePhone = async () => {
    const cleanName = String(loginName || "").trim();
    const cleanPhone = normalizePhone(loginPhone);

    if (!cleanName) {
      showCustomerNotice("이름을 입력해 주세요.");
      return;
    }

    if (cleanPhone.length < 9) {
      showCustomerNotice("전화번호를 정확히 입력해 주세요.");
      return;
    }

    try {
      const { data, error } = await supabase
        .from("customers")
        .select("*")
        .eq("customer_phone", onlyNumber(loginPhone))
        .eq("customer_name", cleanName)
        .limit(1);

      if (error) throw error;

      const customer = data?.[0];

      if (!customer) {
        showCustomerNotice("일치하는 고객정보가 없습니다.\n이름과 전화번호를 확인해 주세요.");
        return;
      }

      const nextNickname = customer.youtube_nickname || "";
      const nextName = customer.customer_name || "";
      // 배송지 배열 + 기본배송지(isDefault, 없으면 [0]) 우선 (applyCustomerFromRow와 동일 기준). 없으면 단일 컬럼 fallback.
      if (Array.isArray(customer.shipping_addresses)) setShippingAddresses(customer.shipping_addresses);
      const shippingArr = Array.isArray(customer.shipping_addresses) ? customer.shipping_addresses : null;
      const defaultShippingAddr = shippingArr ? (shippingArr.find((a: any) => a?.isDefault) ?? shippingArr[0]) : null;
      const useDefaultShipping = Boolean(defaultShippingAddr && String(defaultShippingAddr.address || "").trim());
      const nextZipcode = useDefaultShipping ? String(defaultShippingAddr.zipcode || "").trim() : (customer.zipcode || "");
      const nextAddress = useDefaultShipping ? String(defaultShippingAddr.address || "").trim() : (customer.address || "");
      const nextDetailAddress = useDefaultShipping ? String(defaultShippingAddr.detailAddress || "").trim() : (customer.detail_address || "");

      setYoutubeNickname(nextNickname);
      setCustomerName(nextName);
      setCustomerPhone(cleanPhone);
      setZipcode(nextZipcode);
      setAddress(nextAddress);
      setDetailAddress(nextDetailAddress);
      // 받는사람(배송) — 기본배송지의 받는 분/연락처, 없으면 주문자로 fallback.
      setRecipientName((useDefaultShipping ? String(defaultShippingAddr.name || "").trim() : "") || nextName);
      setRecipientPhone((useDefaultShipping ? String(defaultShippingAddr.phone || "").trim() : "") || cleanPhone);
      setRequestMemo(customer.request_memo || "");

      localStorage.setItem("ruru_youtube_nickname", nextNickname);
      localStorage.setItem("ruru_customer_name", nextName);
      localStorage.setItem("ruru_customer_phone", cleanPhone);
      localStorage.setItem("ruru_customer_zipcode", nextZipcode);
      localStorage.setItem("ruru_customer_address", nextAddress);
      localStorage.setItem("ruru_customer_detail_address", nextDetailAddress);

      setHasSavedInfo(true);
      setShowSavedCustomerDetail(false);
      setIsEditingCustomerInfo(false);
      setIsCustomerInfoOpen(false);
      setCustomerMode("load");

      void checkAlreadyPaidShipping(cleanPhone);

      showCustomerNotice("확인되었습니다. 바로 상품 입력으로 이동했어요.");
    } catch (error: any) {
      showCustomerNotice("확인 중 오류가 발생했습니다.\n\n" + error.message);
    }
  };

  const completeEditCustomerInfo = async () => {
    const isFirstInfoEntry = !hasSavedInfo;
    const cleanPhone = normalizePhone(customerPhone);

    if (!youtubeNickname.trim()) {
      showCustomerNotice("유튜브 닉네임(@핸들명)을 입력해 주세요.");
      return;
    }
    if (isExampleHandle(youtubeNickname)) {
      showCustomerNotice(EXAMPLE_HANDLE_MESSAGE);
      return;
    }

    if (!customerName.trim()) {
      showCustomerNotice("이름을 입력해 주세요.");
      return;
    }

    if (cleanPhone.length < 9) {
      showCustomerNotice("전화번호를 정확히 입력해 주세요.");
      return;
    }

    // [2026-08-30 사고수정] 예전엔 여기서 길이만 봤다. 그래서 집·사무실 번호(02…)를
    //   저장은 성공시켜 놓고, 정작 주문서 제출에서 막았다. 손님은 "저장했는데 왜 또 막히지" 하며 갇힌다.
    //   → 저장하는 자리에서 바로 알려준다. 제출 검증(isOrderablePhone)과 같은 규칙.
    if (!isOrderablePhone(cleanPhone)) {
      showCustomerNotice(
        `연락처를 다시 확인해 주세요.\n\n지금 입력된 번호: ${cleanPhone}\n\n휴대폰(010…) 또는 집·사무실 전화(02…, 031…)를 넣어주세요.`,
      );
      return;
    }

    if (!address.trim()) {
      showCustomerNotice("주소검색 버튼으로 기본주소를 선택해 주세요.");
      return;
    }
    if (isFirstInfoEntry && !/^\d{5}$/.test(zipcode.trim())) {
      showCustomerNotice("카카오 주소검색에서 주소를 선택해 주세요.");
      return;
    }

    // [2026-08-31 전수조사 수정] 닉네임 중복 경고(5/24 신설)가 「닉네임 관문」에만 있고
    //   이 「정보수정」 저장에는 없었다 — 뒷문. 실측: 둥이(7/1 두 명)·sunny(8/12) 등
    //   경고 신설 이후에도 중복이 계속 생겼다(닉네임은 입금자명 매칭·채팅접수의 열쇠).
    //   닉네임을 "바꿀 때만" 검사한다 — 이미 같은 닉네임을 공유 중인 기존 손님(가족 등,
    //   실존: 삼겹살엔비냉·쥬쥬엉니)이 주소만 고치다 갇히면 안 되기 때문.
    const nickChangedInEdit =
      youtubeNickname.trim() !== String(customerInfoEditSnapshot?.youtubeNickname || "").trim();
    // [2026-08-31 사장님 지시] 닉네임 재확인 깃발이 있으면 안 바꿨어도 중복검사를 돌린다
    if (nickChangedInEdit || nicknameReconfirmRequired()) {
      const dupMessage = await getDuplicateYoutubeNicknameMessage(youtubeNickname.trim(), customerPhone);
      if (dupMessage) {
        showCustomerNotice(dupMessage);
        return;
      }
    }

    try {
      await saveCustomer(customerInfoEditSnapshot?.customerPhone, { profileEdit: true });
      // [2026-08-31] 닉네임 재확인 완료 → 깃발 내리기(다음 로그인부터 다시 안 물음)
      if (nicknameReconfirmRequired()) {
        try {
          const kid = String(localStorage.getItem("ruru_kakao_id") || "").trim();
          if (kid) await supabase.from("customers").update({ nickname_reconfirm: false }).eq("kakao_id", kid);
        } catch { /* 깃발 내리기 실패해도 저장은 유지 — 다음 로그인 때 한 번 더 물을 뿐 */ }
        try { localStorage.removeItem("ruru_nickname_reconfirm"); } catch { /* 무시 */ }
      }
      setIsEditingCustomerInfo(false);
      setIsCustomerInfoOpen(false);
      setCustomerInfoEditSheetOpen(false);
      setCustomerInfoEditSnapshot(null);
      setPin("");

      // Saving completes this session's order information even when browser auto-save is off.
      setHasSavedInfo(true);
      setCustomerMode("load");
      if (isEditMode) window.history.replaceState(null, "", "/order");
      setIsEditMode(false);
      showCustomerNotice(isFirstInfoEntry
        ? "정보가 저장되었어요. 이제 상품을 선택해 주세요."
        : "고객정보수정이 완료되었습니다.");
      if (isFirstInfoEntry) scrollToProductInput();
    } catch (error: any) {
      showCustomerNotice("고객정보 저장 오류: " + error.message);
    }
  };

  // [2026-08-30 사고수정] 접속 공지 팝업과 쪽지 팝업이 연달아 두 번 떴다(실측: 사장님 테스트 화면).
  //   손님 입장에선 팝업을 두 번 닫아야 해서 짜증만 난다.
  //   → 공지 팝업이 떠 있는 동안에는 쪽지 팝업이 기다린다. 공지를 닫으면 그때 뜬다.
  useEffect(() => {
    const open = popupOpen && hasSavedInfo;
    const tell = (v: boolean) => {
      try {
        (window as unknown as Record<string, unknown>).__ruruNoticePopupOpen = v;
        window.dispatchEvent(new CustomEvent("ruru-notice-popup", { detail: v }));
      } catch { /* 무시 */ }
    };
    tell(open);
    // 이 화면을 벗어나면 반드시 "공지 팝업 없음"으로 되돌린다.
    // (안 그러면 깃발이 켜진 채 남아서 쪽지 팝업이 영영 안 뜬다)
    return () => { if (open) tell(false); };
  }, [popupOpen, hasSavedInfo]);

  // [2026-09-20] 오른쪽 아래 🔔 버튼을 아예 없앴으므로 「하단 메뉴가 있는 화면인지」 알려주던 신호도 삭제했다.

  // 띠에 보여줄 한 줄 — 규칙은 lib/noticeBar.ts (테스트가 같은 함수를 쓴다)
  //   관리자에서 「띠 한 줄」을 직접 적어두면 그걸 쓰고, 비어 있으면 제목/본문 첫 줄을 쓴다.
  const noticeBarText = topNoticeTitle;

  // 상단 제목의 「자세히」는 같은 공지 본문을 직접 연다. 하단 공지함 진입과 구분한다.
  const openNoticeBox = () => {
    if (topNoticeId) window.dispatchEvent(new CustomEvent("ruru-open-public-notice", { detail: { id: topNoticeId } }));
  };

  // 쪽지함(CustomerSiteAlertPopup)이 안 읽은 개수를 알려오면 하단 메뉴 배지에 반영한다.
  useEffect(() => {
    const onCount = (e: Event) => {
      const n = Number((e as CustomEvent).detail);
      setNoteUnread(Number.isFinite(n) && n > 0 ? n : 0);
    };
    window.addEventListener("ruru-note-unread", onCount as EventListener);
    return () => window.removeEventListener("ruru-note-unread", onCount as EventListener);
  }, []);

  // react-daum-postcode(KakaoPostcodeEmbed)를 state로 띄운다.
  // iOS 카카오톡 인앱브라우저의 about:blank/팝업차단 이슈를 라이브러리 embed 방식으로 회피.
  const openAddressSearch = (onPicked?: (addr: string, zipcode: string) => void) => {
    // Stable document scroll anchor: avoid jumping when the virtual keyboard changes viewport.
    postcodeOverlayTopRef.current = typeof window !== "undefined" ? window.scrollY : 0;
    // [2026-11-23] 버튼 onClick 으로 바로 연결하면 클릭 이벤트가 onPicked 로 들어와, 주소를 골라도
    //   «함수가 아님» 오류로 주소칸이 비어 있던 사고(신규 손님 주소 입력 불가). 함수일 때만 받는다.
    addressPickedHandlerRef.current = typeof onPicked === "function" ? onPicked : null;
    setAddressSearchOpen(true);
  };

  const handleAddressSearchComplete = (data: any) => {
    const nextAddress = data.roadAddress || data.jibunAddress || "";
    const nextZipcode = data.zonecode || "";

    setAddressSearchOpen(false);
    const onPicked = addressPickedHandlerRef.current;
    addressPickedHandlerRef.current = null;

    if (onPicked) {
      onPicked(nextAddress, nextZipcode);
      return;
    }

    setAddress(nextAddress);
    setZipcode(nextZipcode);

    setTimeout(() => {
      const detailInput = document.getElementById("ruru-customer-detail-address");
      detailInput?.focus();
    }, 100);
  };

  const productAmount = useMemo(() => {
    return items.reduce((sum, item) => {
      return sum + toNumber(item.product_price) * toNumber(item.qty);
    }, 0);
  }, [items]);

  const totalQty = useMemo(() => {
    return items.reduce((sum, item) => sum + toNumber(item.qty), 0);
  }, [items]);

  // [2026-12-08] 앞 주문서 배송비 돌려받기 — 배송비 0원인 상품 줄 중 금액이 가장 큰 줄에서 뺀다(서버와 같은 함수·같은 규칙)
  const shipCreditPlanFor = (targetItems: OrderItem[], paidGroups: boolean | PaidShippingGroups, amount: number) => {
    const valid = targetItems.filter((item) => item.product_name.trim() || item.color.trim() || item.size.trim() || item.product_price.trim());
    const chargeable = new Set(getChargeableShippingItems(valid));
    const rowFees = assignRowShippingFees(
      valid.map((item) => ({ group: shippingGroupOf(item), chargeable: chargeable.has(item) })),
      normalizePaidShippingGroups(paidGroups),
      shippingFeeOfGroup,
    );
    return pickShipCreditRow(valid.map((item, i) => (rowFees[i] ? 0 : toNumber(item.product_price) * toNumber(item.qty))), amount);
  };
  const shipCreditApplied = subscribeWaiverOn && shipCreditAmount > 0 ? shipCreditPlanFor(items, paidShippingGroups, shipCreditAmount).applied : 0;
  const shipCreditPotentialApplied = subscribeShouldShow && shipCreditPotential > 0 ? shipCreditPlanFor(items, paidShippingGroups, shipCreditPotential).applied : 0;
  // [2026-12-08 사장님] 인증 방식 — 「캡처 사진 올려 인증」이면 질문 대신 캡처 카드(답 안 해도 제출 가능)
  const subscribeCaptureMode = subscribeConfig.verifyMethod === "capture";
  const subscribeAskVisible = !subscribeCaptureMode && subscribeShouldShow && (subscribePotentialAmount > 0 || shipCreditPotentialApplied > 0);
  const subscribeAskPending = subscribeAskVisible && subscribeAnswer === null;

  const cardExtraBaseAmount = productAmount + shippingFee - shipCreditApplied;
  const cardExtra = paymentMethod === "카드결제"
    ? Math.round(cardExtraBaseAmount * (cardRateForCustomer / 100))
    : 0;
  const totalAmount = productAmount + shippingFee - shipCreditApplied + cardExtra;

  const selectedPointUseAmount = useMemo(() => {
    const currentPoints = Math.max(0, Number(customerPointBalance || 0));
    const requestedPoints = toNumber(pointUseInput);
    const payableAmount = Math.max(0, Number(totalAmount || 0));

    if (currentPoints < 1000) return 0;
    if (requestedPoints <= 0) return 0;
    if (payableAmount <= 0) return 0;

    return Math.min(currentPoints, requestedPoints, payableAmount);
  }, [customerPointBalance, pointUseInput, totalAmount]);

  const finalPaymentAmount = Math.max(0, totalAmount - selectedPointUseAmount);

  useEffect(() => {
    let alive = true;
    const cleanPhone = normalizePhone(customerPhone);

    if (cleanPhone.length < 9) {
      setCustomerPointBalance(0);
      setCustomerPointLoading(false);
      setPointUseInput("");

      return () => {
        alive = false;
      };
    }

    const loadCustomerPoints = async () => {
      setCustomerPointLoading(true);

      try {
        const response = await fetch(`/api/customer-points?phone=${encodeURIComponent(cleanPhone)}`, {
          method: "GET",
          cache: "no-store",
        });

        const payload = await response.json().catch(() => null);

        if (!response.ok || !payload?.ok) {
          throw new Error(payload?.message || "포인트 조회 실패");
        }

        const nextPoints = Math.max(0, Number(payload.current_points || 0));

        if (!alive) return;

        setCustomerPointBalance(nextPoints);
        setCustomerPointLoadFailed(false);

        if (nextPoints < 1000) {
          setPointUseInput("");
        }
      } catch {
        if (!alive) return;

        setCustomerPointBalance(0);
        setPointUseInput("");
        // [2026-08-31 전수조사 수정] 조회 실패를 조용히 0원으로 보여주면
        //   손님은 포인트가 사라진 줄 알거나 그냥 못 쓰고 결제한다. 실패를 알린다.
        setCustomerPointLoadFailed(true);
      } finally {
        if (alive) {
          setCustomerPointLoading(false);
        }
      }
    };

    void loadCustomerPoints();
    // [2026-11-12] 방송 시청 선물 등으로 포인트가 새로 들어오면 다시 읽기(읽기만 — 사용·차감 로직 무접촉)
    const onPointGift = () => { void loadCustomerPoints(); };
    window.addEventListener(POINT_GIFT_REFRESH_EVENT, onPointGift);

    return () => {
      alive = false;
      window.removeEventListener(POINT_GIFT_REFRESH_EVENT, onPointGift);
    };
  }, [customerPhone, customerPointReload]);

  useEffect(() => {
    setPointUseInput((current) => {
      const currentText = String(current || "").trim();

      if (!currentText) return current;

      if (customerPointBalance < 1000 || totalAmount <= 0) {
        return "";
      }

      const currentAmount = toNumber(currentText);
      const maxUsableAmount = Math.min(customerPointBalance, totalAmount);

      if (currentAmount > maxUsableAmount) {
        return String(maxUsableAmount);
      }

      return String(currentAmount);
    });
  }, [customerPointBalance, totalAmount]);

  // [2026-11-14] 옵션별 판매 가능 수량이 다 찬 옵션(다른 손님이 담았거나 팔림) — 화면에선 품절로 보임. 판정은 서버(DB)
  const [limitSoldOut, setLimitSoldOut] = useState<string>("[]");
  const quickGroupBuyProducts = useMemo(() => {
    // 두 모드 절대 안 섞임:
    // - 방송 모드(ON): 방송에 담은 broadcast_products만 노출. 카탈로그(in_shop 포함) 전부 제외.
    // - 쇼핑몰 모드(OFF): in_shop=true 진열분만. 진열 0개면 「쇼핑몰 준비 중」(2026-12-10)
    const broadcastOn = String(broadcast?.status || "").toUpperCase() === "ON";
    let catalogForGrid: BroadcastProduct[] = [];
    if (!broadcastOn) {
      catalogForGrid = groupBuyQuickProductsFromCatalog.filter(
        (product) => (product as any)?.in_shop === true,
      );
      // [2026-12-10] 진열 0개면 전체 상품을 보여 주던 것 폐지 — 아래에서 「쇼핑몰 준비 중」
    }

    // [2026-11-02] 방송이 꺼진 뒤(화면 열어 둔 채) 지난 방송 상품이 쇼핑몰 목록에 섞이지 않게 — OFF 면 방송 상품 빼기
    const mergedProducts = broadcastOn ? broadcastProducts : catalogForGrid;

    // [2026-09-20] 「지금 방송에서 고정한 상품」 — broadcasts.widget_pin_* 가 정답지다.
    //   예전 products.is_pinned 는 관리자가 더 이상 쓰지 않는 죽은 값이라 뺐다.
    const livePinnedId = broadcastOn ? widgetPinnedProductId(broadcast as any) : "";

    const readQuickProductSortNumber = (value: unknown) => {
      const parsed = Number(value);

      return Number.isFinite(parsed) ? parsed : 999999;
    };

    // [2026-11-14] 판매 가능 수량이 다 찬 옵션은 화면용 메모에만 품절 표시를 얹는다(저장·주문 값은 그대로)
    let soldList: Array<{ productId: string; color: string; size: string }> = [];
    try { soldList = JSON.parse(limitSoldOut); } catch { soldList = []; }
    const markLimitSoldOut = (product: BroadcastProduct): BroadcastProduct => {
      const mine = soldList.filter((x) => x.productId === String(product?.id ?? ""));
      if (!mine.length) return product;
      const raw = (product as any).product_note;
      let note: any = raw;
      if (typeof raw === "string") { try { note = JSON.parse(raw); } catch { return product; } }
      if (!note || !Array.isArray(note.stock_variants)) return product;
      const next = { ...note, stock_variants: note.stock_variants.map((v: any) => mine.some((x) => x.color === String(v?.color || "") && x.size === String(v?.size || "")) ? { ...v, manual_soldout: true } : v) };
      return { ...product, product_note: typeof raw === "string" ? JSON.stringify(next) : next } as BroadcastProduct;
    };

    const uniqueProducts = Array.from(
      new Map(
        mergedProducts
          .filter((product) => product && product.status !== "숨김" && product.status !== "deleted")
          // 고객 노출(is_visible)이 명시적으로 false인 상품만 그리드에서 제외. (기존 registered_order_enabled 필터는 검색만(search_only) 상품을 빠뜨려서 교체)
          .filter((product) => (product as any).is_visible !== false)
          .map((product) => [String(product.id), markLimitSoldOut(product)]),
      ).values(),
    );

    return uniqueProducts.sort((a, b) => {
      // 방송 OFF(쇼핑몰 모드): mall_sort_order 오름차순 우선 (방송 ON은 아래 기존 로직 그대로)
      if (!broadcastOn) {
        const mallA = readQuickProductSortNumber((a as any).mall_sort_order);
        const mallB = readQuickProductSortNumber((b as any).mall_sort_order);
        if (mallA !== mallB) return mallA - mallB;
        return String(b.created_at || b.updated_at || b.id).localeCompare(String(a.created_at || a.updated_at || a.id));
      }

      // 방송 중 고정한 상품 1개만 맨 위로. (고정은 한 번에 하나뿐이라 동점 처리가 필요 없다)
      const pinnedA = livePinnedId && String(a.id ?? "").trim() === livePinnedId ? 1 : 0;
      const pinnedB = livePinnedId && String(b.id ?? "").trim() === livePinnedId ? 1 : 0;

      if (pinnedA !== pinnedB) return pinnedB - pinnedA;

      const sortA = readQuickProductSortNumber(a.sort_order ?? a.display_order);
      const sortB = readQuickProductSortNumber(b.sort_order ?? b.display_order);

      if (sortA !== sortB) return sortA - sortB;

      return String(b.created_at || b.updated_at || b.id).localeCompare(String(a.created_at || a.updated_at || a.id));
    });
  }, [broadcastProducts, groupBuyQuickProductsFromCatalog, broadcast?.status, broadcast?.widget_pin_mode, broadcast?.widget_pin_product_id, limitSoldOut]);
  // [2026-11-06] 대충 검색(샤넬202·샤202 → CH-202) — 지금 보이는 묶음 상품으로 브랜드↔상품번호 연결표 등록. 검색 전용.
  useMemo(() => registerBrandAliasesFromProducts(quickGroupBuyProducts as unknown[]), [quickGroupBuyProducts]);

  // [2026-10-29 사장님 「롱샴 노출 안 했는데 왜 장바구니에?」] 직접 입력 창 「혹시 이 상품인가요?」 추천은
  //   «지금 손님 화면에 보이는 상품»(quickGroupBuyProducts — 방송 ON=방송 상품, OFF=쇼핑몰 진열)에서만 고른다.
  //   예전엔 숨김 포함 전체 카탈로그(1,000개)에서 골라, 손님이 아무 이름이나 적으면 안 판 지 오래된 상품이 연결돼 장바구니에 담겼다.
  const filteredBroadcastProducts = useMemo(() => {
    return quickGroupBuyProducts
      .filter((product) => product && product.product_name.trim())
      .filter((product) => productSuggestionEnabled(product))
      .filter((product) => productMatchesSuggestion(product, productSearchText))
      .slice(0, 6);
  }, [quickGroupBuyProducts, productSearchText]);
  // [㊺-3] 첫 화면 «지금 바로 주문 가능» 숫자 — 품절 아님 + 바로구매 기준(카드·옵션창과 같은 isInstantOrderProduct). 표시 전용.
  // [2026-11-26 사장님 「방송 접수 후 구매 / 바로 구매 — 손님이 제대로 확인을 못 함, 주문 전에 반드시 확인하게」]
  //   담은 상품 중 «방송 접수 후 구매» 상품(바로구매 아님 — 카드·옵션창과 같은 isInstantOrderProduct 기준)의 이름.
  //   제출 버튼 위 확인 칸에 «방송 접수 여부»를 같이 묻고, 이름을 빨간 글로 보여 준다. 표시 전용(금액·제출 판정 무변경).
  const liveOnlyCartNames = useMemo(() => {
    const byId = new Map(quickGroupBuyProducts.map((p) => [String((p as any).id), p]));
    const names: string[] = [];
    for (const item of items) {
      if (!String(item.product_name || "").trim() || toNumber(item.qty) <= 0) continue;
      const product = byId.get(String(item.product_id || "").trim());
      if (!product) continue;
      const badges = Array.isArray((product as any).badge_types) && (product as any).badge_types.length ? (product as any).badge_types : [(product as any).badge_type];
      const instant = isInstantOrderProduct((parseProductSuggestionNote((product as any).product_note) as Record<string, unknown> | null)?.order_notice_mode, badges, productNoticeGlobal.mode, (product as any).in_shop);
      if (!instant && !names.includes(item.product_name)) names.push(item.product_name);
    }
    return names;
  }, [items, quickGroupBuyProducts, productNoticeGlobal.mode]);
  // [2026-11-26 VER 3] 빨간 안내 칸 줄마다 「빼기」 — 같은 판정(liveOnlyCartNames 와 같은 상품 이름)으로 장바구니 줄 번호만 찾는다.
  //   빼기는 담은 상품 «삭제» 버튼과 같은 guardChatItem → removeItem(금액·제출 판정 무변경).
  const liveOnlyCartEntries = useMemo(() => {
    const nameSet = new Set(liveOnlyCartNames);
    const out: { index: number; item: OrderItem; option: string }[] = [];
    items.forEach((item, index) => {
      if (!nameSet.has(item.product_name) || toNumber(item.qty) <= 0) return;
      const option = [normalizeEmptyProductOptionValue(item.color), normalizeEmptyProductOptionValue(item.size)].filter(Boolean).join(" / ");
      out.push({ index, item, option });
    });
    return out;
  }, [items, liveOnlyCartNames]);
  const instantReadyCount = useMemo(() => quickGroupBuyProducts.filter((p) => !isSoldOutOrderProduct(p) && isInstantOrderProduct((parseProductSuggestionNote((p as any).product_note) as Record<string, unknown> | null)?.order_notice_mode, Array.isArray((p as any).badge_types) && (p as any).badge_types.length ? (p as any).badge_types : [(p as any).badge_type], productNoticeGlobal.mode, (p as any).in_shop)).length, [quickGroupBuyProducts, productNoticeGlobal.mode]);

  // ============ [재고 홀드] 담는 즉시 서버에 예약(15분) — 다른 고객 화면·품절 판정에 즉시 차감 반영 ============
  // ⚠️ 진짜 재고 차감/복구는 기존 제출 RPC·취소 복구가 단일 소유(무변경). 이 예약은 표시용 선점 전용이라
  //    API가 죽어도 담기/제출/입금/정산 전부 정상 동작(오버셀은 제출 RPC가 원래 막고 있음).
  const [reservedByVariant, setReservedByVariant] = useState<Record<string, number>>({});
  const [reservedByProduct, setReservedByProduct] = useState<Record<string, number>>({});
  const [cartBankAccountOverride, setCartBankAccountOverride] = useState<OrderBankAccountSnapshot | null>(null);
  // [2026-09-20] 오늘(이번 방송)에 팔린 상품 id — 「급상승」 배지 판단 전용. 수량은 안 받는다.
  const [liveTrendingIds, setLiveTrendingIds] = useState<Set<string>>(new Set());
  // [2026-09-20] 「지금 N명이 담는 중」 — cart_reservations 선점에서 «나를 뺀» 다른 손님 수.
  //   지어낸 숫자가 아니라 실제로 지금 장바구니에 담아둔 사람 수다.
  const [holdersByProduct, setHoldersByProduct] = useState<Record<string, number>>({});
  const cartSessionKeyRef = useRef<string>("");
  const getCartSessionKey = () => {
    if (cartSessionKeyRef.current) return cartSessionKeyRef.current;
    try {
      let k = localStorage.getItem("ruru_cart_session_key") || "";
      if (!k) {
        k = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `s${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem("ruru_cart_session_key", k);
      }
      cartSessionKeyRef.current = k;
      return k;
    } catch {
      return "";
    }
  };
  const reservationVariantKey = (pid: string, color: unknown, size: unknown) => {
    const norm = (s: unknown) => { const t = String(s ?? "").trim(); return t === "없음" ? "" : t; };
    return `${pid}|${norm(color)}|${norm(size)}`;
  };
  // [2026-09-20] 「급상승」을 «오늘(이번 방송)» 기준으로도 붙이기 위한 조회.
  //   사장님: «우리는 방송을 하루 하니까 하루 기준이 빡세면 안 되잖아? 토탈통계 + 하루기준 짬뽕해도 되고»
  //   최근 30일 집계만 보면 «오늘 처음 올린 상품»은 영영 「급상승」이 안 붙는다.
  //   ⚠️ 서버가 «수량»이 아니라 «대상 상품 id 목록»만 준다 —
  //      손님 브라우저로 매출 규모를 알 수 있는 숫자가 아예 나가지 않는다.
  //      (「오늘 N개 나갔어요」를 영업정보라고 지적받아 뺀 것과 같은 원칙)
  const fetchLiveTrending = async () => {
    try {
      const bid = String(broadcast?.id ?? "").trim();
      const qs = isBroadcastOn && bid ? `b=${encodeURIComponent(bid)}` : "today=1";
      const res = await fetch(`/api/live-trending?${qs}`);
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data?.ok && Array.isArray(data.ids)) setLiveTrendingIds(new Set(data.ids.map((x: unknown) => String(x))));
    } catch { /* 실패해도 「급상승」만 안 뜨고 주문·재고·금액은 정상 */ }
  };
  const fetchLiveTrendingRef = useRef(fetchLiveTrending);
  fetchLiveTrendingRef.current = fetchLiveTrending;
  useEffect(() => {
    if (!hasSavedInfo) return;
    void fetchLiveTrendingRef.current();
    const t = setInterval(() => {
      // 탭이 안 보이면 쉰다(기존 담김 동기화와 같은 규칙)
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void fetchLiveTrendingRef.current();
      // 방송 중 15초 / 방송 아니면 60초. 서버 캐시(10초·30초)와 짝을 맞춘다.
    }, isBroadcastOn ? 15000 : 60000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedInfo, isBroadcastOn, broadcast?.id]);

  const fetchCartReservations = async () => {
    try {
      const ids = quickGroupBuyProducts.map((p: any) => String(p?.id ?? "")).filter(Boolean);
      if (ids.length === 0) return;
      const res = await fetch(`/api/cart-reservations?ids=${encodeURIComponent(ids.join(","))}&exclude=${encodeURIComponent(getCartSessionKey())}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        setReservedByVariant(data.byVariant || {});
        setLimitSoldOut(JSON.stringify(Array.isArray(data.limitSoldOut) ? data.limitSoldOut : []));
        setReservedByProduct(data.byProduct || {});
        setHoldersByProduct(data.byProductPeople || {});
      }
    } catch { /* 예약 조회 실패해도 화면·주문 정상 */ }
  };
  const syncCartReservations = async () => {
    try {
      const key = getCartSessionKey();
      if (!key) return;
      // [㉛] 줄마다 담은 번호(cartSeq) — 번호 전(undefined)은 CART_SEQ_NEW(-1) = 방금 담음.
      const payload = items
        .filter((it) => it.product_id && String(it.product_name || "").trim())
        .map((it) => ({ ...buildCartHoldSnapshotItem(it as unknown as Record<string, unknown>), cartSeq: it.cart_seq === undefined ? CART_SEQ_NEW : it.cart_seq }))
        .filter((r) => r.qty > 0);
      const res = await fetch("/api/cart-reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // [2026-07-16 사장님 지침] 담김현황에 누가 담았는지 바로 보이게 닉네임/이름도 함께 저장(표시 전용).
        //   고객은 카톡 로그인+닉네임 입력을 거쳐야 담을 수 있어서 이 시점에 값이 항상 있음. 주문 제출 로직 무관.
        body: JSON.stringify({
          action: "sync",
          sessionKey: key,
          phone: onlyNumber(customerPhone || ""),
          nickname: String(youtubeNickname || "").trim().slice(0, 40),
          customerName: String(customerName || "").trim().slice(0, 40),
          kakaoId: typeof window !== "undefined" ? (localStorage.getItem("ruru_kakao_id") || "").trim() : "",
          items: payload,
        }),
      });
      // [2026-08-11 담기 선착순] 서버 원자 검증 결과 반영 — 먼저 담은 손님이 임자.
      //   거부된 옵션은 남은 수량으로 자동 조정(0이면 제거) + "방금 품절" 안내. 돈/제출 로직 무관.
      const claim = await res.json().catch(() => null);
      const override = claim?.bankAccountOverride;
      const overrideAccount = override &&
        (override.id === "primary" || override.id === "secondary") &&
        String(override.bankName || "").trim() &&
        /^[0-9-]{6,30}$/.test(String(override.bankAccount || "").trim()) &&
        String(override.bankHolder || "").trim()
        ? {
            id: override.id,
            bankName: String(override.bankName).trim(),
            bankAccount: String(override.bankAccount).trim(),
            bankHolder: String(override.bankHolder).trim(),
          } as OrderBankAccountSnapshot
        : null;
      setCartBankAccountOverride(overrideAccount);
      // [2026-08-14 사장님 지시] 관리자가 선점 해제하면 손님 폰에서도 담긴 상품이 사라진다(직접입력 줄은 유지)
      if (claim?.ok && claim.revoked === true) {
        setCartBankAccountOverride(null);
        setItems((prev) => prev.filter((it) => !(it.product_id && String(it.product_name || "").trim())));
        showCustomerNotice(CART_CLEARED_NOTICE);
        return;
      }
      // [㉛] 번호 전 줄에 서버 번호를 붙인다 — 이후 관리자 비우기·만료·제출 기록보다 «먼저 담은 줄»로 판정되게.
      const serverCartSeq = Number(claim?.cartSeq);
      if (claim?.ok && Number.isFinite(serverCartSeq) && serverCartSeq >= 0) {
        setItems((prev) => (prev.some((it) => it.product_id && it.cart_seq === undefined)
          ? prev.map((it) => (it.product_id && it.cart_seq === undefined ? { ...it, cart_seq: serverCartSeq } : it))
          : prev));
      }
      const normR = (s: unknown) => { const t = String(s ?? "").trim(); return t === "없음" ? "" : t; };
      // [2026-09-28 · ㉛] 서버가 뺀 줄 — 만료(expired)·관리자 비우기/제출 뒤 옛 줄(cleared)·내린 상품(unavailable).
      //   화면과 임시 장바구니에서 지운다. 안내는 관리자 비우기·만료만, 같은 비움 기록에 대해 한 번만(제출 후 정리는 조용히).
      // A lost submit response must leave its original cart available for retry.
      // Preserve only matching pending options cleared by submission; this does
      // not restore server holds, and explicit expiry/admin removal still applies.
      const pendingCartItems = pendingOrderKeyRef.current?.cartItems || [];
      const droppedRows = (claim?.ok && Array.isArray(claim.results))
        ? claim.results.filter((r: any) => r && r.ok === false &&
            (r.expired === true || r.cleared === true || r.unavailable === true) &&
            !(r.cleared === true && r.clearReason === "submitted" &&
              pendingCartItems.some((item) => item.productId === String(r.productId) &&
                normR(item.color) === normR(r.color) && normR(item.size) === normR(r.size))))
        : [];
      if (droppedRows.length > 0) {
        setItems((prev) => prev.filter((it) => !droppedRows.some((r: any) => String(r.productId) === String(it.product_id) && normR(r.color) === normR(it.color) && normR(r.size) === normR(it.size))));
        // [2026-11-02] 지금 판매 중이 아닌 상품(지난 방송·내린 상품)을 새로 담으려 한 줄 — 빼고 알려 준다
        const unlistedRows = droppedRows.filter((r: any) => r.unlisted === true);
        if (unlistedRows.length > 0) {
          const names = Array.from(new Set(unlistedRows.map((r: any) => String(r.productName || "").trim()).filter(Boolean))).slice(0, 3).join(", ");
          showCustomerNotice(`${names ? `${names} — ` : ""}지금 판매 중인 상품이 아니라 장바구니에서 뺐어요. 화면을 새로고침해 주세요.`);
        }
        const noticeRows = droppedRows.filter((r: any) => r.expired === true && r.silent !== true);
        if (noticeRows.length > 0) {
          const noticeSeq = Number(claim.clearedSeq) || 0;
          let shownSeq = 0;
          try { shownSeq = Number(window.localStorage.getItem("ruru_cart_notice_seq")) || 0; } catch { /* 무시 */ }
          if (!noticeSeq || noticeSeq > shownSeq) {
            showCustomerNotice(CART_CLEARED_NOTICE);
            if (noticeSeq) { try { window.localStorage.setItem("ruru_cart_notice_seq", String(noticeSeq)); } catch { /* 무시 */ } }
          }
        }
      }
      if (claim?.ok && claim.allOk === false && Array.isArray(claim.results)) {
        const rejected = claim.results.filter((r: any) => r && r.ok === false && !r.expired && !r.cleared && !r.unavailable);
        if (rejected.length > 0) {
          setItems((prev) => prev
            .map((it) => {
              const hit = rejected.find((r: any) =>
                String(r.productId) === String(it.product_id) &&
                normR(r.color) === normR(it.color) &&
                normR(r.size) === normR(it.size));
              if (!hit) return it;
              const avail = Math.max(0, Number(hit.available) || 0);
              return avail > 0 ? { ...it, qty: String(avail) } : { ...it, __removeBySoldout: true } as any;
            })
            .filter((it: any) => !it.__removeBySoldout));
          // [2026-11-24 사장님] «다른 손님이 먼저»는 추측 문구였음 — 실제로는 그 옵션의 준비 수량이 다 나간 것. 어떤 옵션인지 적어 준다.
          const soldOutNames = rejected
            .map((r: any) => { const opt = [normR(r.color), normR(r.size)].filter(Boolean).join("/"); const avail = Math.max(0, Number(r.available) || 0); return avail > 0 ? `${opt || "기본"} ${avail}개만 남음` : `${opt || "기본"} 품절`; })
            .slice(0, 3).join(", ");
          showCustomerNotice(`아쉽지만 ${soldOutNames} — 준비한 수량이 다 나갔어요. 주문서에서 수량을 맞췄어요.`);
        }
      }
    } catch {
      // 마지막 확인에 실패했을 때 예전 지정계좌를 계속 보여주는 것보다 숨기는 편이 안전하다.
      // 최종 제출 계좌는 서버 RPC가 다시 확정하므로 주문 자체는 정상 진행된다.
      setCartBankAccountOverride(null);
    }
  };
  // 담긴 상품 변경 → 1.5초 디바운스 예약 동기화(주문서 비우면 예약 해제와 동일·제출 성공 시 items 리셋으로 자동 해제)
  useEffect(() => {
    if (!hasSavedInfo) return;
    const t = setTimeout(() => { void syncCartReservations().then(() => fetchCartReservations()); }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, hasSavedInfo]);
  // [2026-08-16 사고수정] 상품 목록이 준비되면 즉시 다른 고객 선점을 불러온다.
  //   예전엔 "담긴 상품 변경"과 45초 주기에만 불러서, 새로고침 직후 최대 45초 동안
  //   선점이 0으로 보였다 → 품절인 옵션이 선택 가능하게 보이는 사고.
  useEffect(() => {
    if (!hasSavedInfo || quickGroupBuyProducts.length === 0) return;
    void fetchCartReservations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedInfo, quickGroupBuyProducts.length]);

  // [2026-08-30 사고수정 · 근본] 45초 하트비트가 "옛 장바구니"를 되살리던 문제
  //
  //   증상: 손님이 주문서를 제출(또는 취소)했는데도 관리자 담김 현황에 그 상품이 계속 남았다.
  //         담김 시각이 주문 시각보다 나중이라 "다시 담았나?" 싶었지만 아니었다.
  //         (실측: 임언냐 01:52 제출 → 담김 01:57 갱신 / 채승희 21:40 주문 → 담김 21:41)
  //
  //   원인: 아래 setInterval 은 만들어질 때의 syncCartReservations 를 붙잡는다.
  //         그 함수는 그 시점의 items 를 읽는다. deps 에 items 가 없어서 타이머는 다시 만들어지지 않는다.
  //         → 제출로 items 가 비어도 타이머는 계속 "옛 items" 로 동기화한다.
  //         claim_cart_hold 은 매번 delete 후 insert 라, 45초마다 선점이 되살아났다.
  //         (그래서 created_at 이 계속 갱신돼 "담음 시각"이 주문보다 나중으로 보였다)
  //
  //   수정: 타이머는 ref 를 통해 "지금 이 순간의" 동기화 함수를 부른다. 옛 장바구니를 볼 수 없다.
  //         ⚠️ 서버 쪽에도 방어를 뒀다 — 주문 제출 API 가 그 세션의 선점을 직접 지운다.
  //            (손님이 제출 직후 창을 닫아 이 타이머가 못 도는 경우까지 확실히 풀리게)
  const syncCartReservationsRef = useRef(syncCartReservations);
  syncCartReservationsRef.current = syncCartReservations;
  const fetchCartReservationsRef = useRef(fetchCartReservations);
  fetchCartReservationsRef.current = fetchCartReservations;

  useEffect(() => {
    if (!hasSavedInfo) return;
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void syncCartReservationsRef.current().then(() => fetchCartReservationsRef.current());
    }, 45000);
    // [㉛] 화면이 다시 보이는 순간 즉시 동기화 — 오래 숨어 있던 탭도 비움·만료를 바로 반영(45초 기다리지 않음).
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void syncCartReservationsRef.current().then(() => fetchCartReservationsRef.current());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedInfo, quickGroupBuyProducts.length]);

  // P4 상품목록 무한스크롤: 센티넬이 보이면 10개씩 더 노출 (센티넬이 조건부로 (재)마운트되므로 재부착)
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setVisibleProductCount((c) => c + 10);
    }, { threshold: 0.1 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleProductCount, quickGroupBuyProducts.length]);

  const visibleQuickGroupBuyProducts = showAllGroupBuyQuickProducts
    ? quickGroupBuyProducts
    : quickGroupBuyProducts.slice(0, 3);


  const selectBroadcastProduct = (index: number, product: BroadcastProduct) => {
    const productColor = pickRegisteredProductOptionText(product, [
      "color",
      "colors",
      "product_color",
      "product_colors",
      "color_option",
      "color_options",
      "option_color",
    ]);
    const productSize = pickRegisteredProductOptionText(product, [
      "size",
      "sizes",
      "product_size",
      "product_sizes",
      "size_option",
      "size_options",
      "option_size",
    ]);

    updateItem(index, "color", normalizeEmptyProductOptionValue(productColor));
    updateItem(index, "size", normalizeEmptyProductOptionValue(productSize));

    const productPrice = Number(product.price || 0);

    updateItem(index, "product_id", String(product.id ?? ""));
    updateItem(index, "product_name", product.product_name);

    updateItem(index, "shipping_type", product.shipping_type || "일반");
    updateItem(index, "combine_shipping", product.combine_shipping || "Y");

    if (toNumber(items[index]?.qty) <= 0) {
      updateItem(index, "qty", "1");
    }

    if (Number.isFinite(productPrice) && productPrice > 0) {
      updateItem(index, "product_price", String(Math.round(productPrice)));
    } else {
      updateItem(index, "product_price", "");
    }

    setProductSearchOpenIndex(null);
    setProductSearchText("");
  };


  const addRegisteredProductToOrderItems = (
    product: BroadcastProduct,
    options?: { color?: string; size?: string; qty?: number; chatSource?: boolean; displayName?: string; priceKey?: string; unitPrice?: number }
  ) => {
    // [조합형 옵션] 단가 = 기본가 + 선택한 세부상품 추가금. 조합형 아니면 comboPlus=0 → 기존과 완전 동일.
    const comboPlus = comboPlusOfOrderProduct(product, options?.priceKey ?? options?.color);
    const configuredProductPrice = Number(product.price || 0) + comboPlus;
    const overrideUnitPrice = Number(options?.unitPrice);
    const productPrice = Number.isFinite(overrideUnitPrice) && overrideUnitPrice > 0 ? overrideUnitPrice : configuredProductPrice;
    // [무료나눔] 0원 상품은 "0"으로 담는다(빈값=손님 직접입력 취급 방지). 그 외 0/음수는 기존대로 빈값.
    const nextProductPrice = Number.isFinite(productPrice) && productPrice > 0
      ? String(Math.round(productPrice))
      : isFreeOrderProduct(product) ? "0" : "";

    const fallbackColor = pickRegisteredProductOptionText(product, [
      "color",
      "colors",
      "product_color",
      "product_colors",
      "color_option",
      "color_options",
      "option_color",
    ]);
    const fallbackSize = pickRegisteredProductOptionText(product, [
      "size",
      "sizes",
      "product_size",
      "product_sizes",
      "size_option",
      "size_options",
      "option_size",
    ]);

    const nextItem: OrderItem = {
      product_id: String(product.id ?? ""),
      product_name: options?.displayName?.trim() || product.product_name,
      color: options?.color ?? normalizeEmptyProductOptionValue(fallbackColor),
      size: options?.size ?? normalizeEmptyProductOptionValue(fallbackSize),
      qty: String(Math.max(1, Number(options?.qty || 1))),
      product_price: nextProductPrice,
      shipping_type: product.shipping_type || "일반",
      combine_shipping: product.combine_shipping || "Y",
      ...(options?.chatSource ? { chat_source: "Y" } : {}),
    };

    const normColor = (s: string) => { const t = String(s ?? "").trim(); return t === "없음" ? "" : t; };
    let didAdd = true;
    let clampedItem: any = null;
    setItems((prev) => {
      const maxQty = (() => {
        try {
          const note = typeof product.product_note === "string" ? JSON.parse(product.product_note) : product.product_note;
          const mgmtOn = (note as any)?.stock_management_enabled === true || (product as any).stock_management_enabled === true;
          if (!mgmtOn) return 999;
          const variants = Array.isArray((note as any)?.stock_variants) ? (note as any).stock_variants : [];
          if (variants.length === 0) return 999;
          const matched = variants.find((v: any) => normColor(String(v.color ?? "")) === normColor(nextItem.color) && normColor(String(v.size ?? "")) === normColor(nextItem.size));
          return matched ? Number(matched.stock) : 999;
        } catch { return 999; }
      })();
      // 개인당 구매제한(상품관리 설정). 이 카트 안 수량만 캡(과거 누적은 서버가 최종 방어).
      const limitQty = (() => {
        try {
          const note = typeof product.product_note === "string" ? JSON.parse(product.product_note) : product.product_note;
          if ((note as any)?.purchase_limit_enabled !== true) return Infinity;
          const n = Math.floor(Number((note as any)?.purchase_limit_qty || 0));
          return Number.isFinite(n) && n > 0 ? n : Infinity;
        } catch { return Infinity; }
      })();
      const effMax = Math.min(maxQty, limitQty);
      // 더 작은 제약이 구매제한이면 구매제한 안내, 아니면 재고 안내
      // [2026-08-14 사장님 지시] 어떤 상품이 걸렸는지 상품명을 붙여서 안내
      const pnm = String(product.product_name || "상품").replace(/\(.*?\)/g, "").trim().slice(0, 20);
      const limitMsg = (cap: number) =>
        limitQty <= maxQty && Number.isFinite(limitQty)
          ? "[" + pnm + "] 1인당 최대 " + limitQty + "개까지 구매할 수 있어요."
          : "[" + pnm + "] 재고가 부족해요. 최대 " + cap + "개까지 담을 수 있어요.";
      const addQty = Number(nextItem.qty) || 1;
      const sameIndex = nextItem.product_id ? prev.findIndex((item) => item.product_id === nextItem.product_id && item.product_name.trim() === nextItem.product_name.trim() && normColor(item.color) === normColor(nextItem.color) && normColor(item.size) === normColor(nextItem.size)) : -1;
      if (sameIndex >= 0) {
        const existingQty = Number(prev[sameIndex].qty) || 1;
        const newQty = Math.min(existingQty + addQty, effMax);
        if (newQty <= existingQty) { showCustomerNotice(limitMsg(effMax)); didAdd = false; return prev; }
        clampedItem = { ...prev[sameIndex], qty: String(Math.min(addQty, effMax)) };
        return prev.map((item, index) => index === sameIndex ? { ...item, qty: String(newQty) } : item);
      }
      const clampedQty = Math.min(addQty, effMax);
      // [2026-08-31 전수조사 수정] 화면을 열어둔 사이 재고가 0이 되면 수량 0짜리 줄이
      //   "담았어요!" 토스트와 함께 담겼다. 제출에서야 "수량을 입력해 주세요"가 떠서
      //   손님이 어느 상품 때문인지 알 수 없었다. → 담지 않고 품절로 안내한다.
      if (clampedQty <= 0) {
        showCustomerNotice("[" + pnm + "] 방금 품절됐어요. 담지 못했습니다.", "warning");
        didAdd = false;
        return prev;
      }
      if (clampedQty < addQty) showCustomerNotice(limitMsg(clampedQty));
      clampedItem = clampedQty !== addQty ? { ...nextItem, qty: String(clampedQty) } : nextItem;
      const emptyIndex = prev.findIndex((item) => !item.product_name.trim());
      if (emptyIndex >= 0) return prev.map((item, index) => (index === emptyIndex ? clampedItem : item));
      return [...prev, clampedItem];
    });

    setProductSearchOpenIndex(null);
    // 검색어는 유지 — 담기 후 검색이 풀려 전체목록이 떠 "안 담긴 것처럼" 보이던 혼란 방지.
    //   (담은 결과는 cart 카운트/토스트로 확인, 같은 검색으로 계속 담기 편함)
    // P6. 담기 완료 — confetti + "주문서에 담았어요!" 토스트(주문서 보기 / 계속 담기)
    if (didAdd) {
      setCartAddedItem(clampedItem); setCartAddedOpen(true);
      // [2026-08-31 사장님 요청] 접속자 옆 "지금 보는 상품" — 담는 순간의 상품명을 접속 신호에 얹는다(표시 전용, 10분 유효)
      try { window.localStorage.setItem("ruru_viewing_product", JSON.stringify({ name: String(clampedItem?.product_name || "").trim().slice(0, 80), at: Date.now() })); } catch { /* 무시 */ }
      setPresenceActivity("cart", String(clampedItem?.product_name || "").trim()); // [2026-11-09] 「담았어요 · 상품명」
      // [2026-11-10 사장님 05:14·07:46] 방송 화면 채팅 «장바구니 담김!» — 담은 본인 화면에만.
      //   방송마다 처음 한 번은 다음 할 일까지 길게, 그 뒤엔 「장바구니 담김! 상품 옵션」 짧게.
      //   서버가 모두에게 올리는 «OO님 장바구니 담음» 글은 담은 본인 화면에선 숨김(담은 사람 지문 cartOwnerTag 로 가림).
      if (liveWatchShown && liveChatEnabledRef.current && broadcast?.id) {
        const pname = String(clampedItem?.product_name ?? "").trim();
        if (liveCartHintFor.current !== String(broadcast.id)) {
          liveCartHintFor.current = String(broadcast.id);
          addLiveBotLine(String(broadcast.id), CART_NEXT_STEP_TEXT, "local:cart");
        } else {
          const label = orderItemLine([{ product_name: pname, color: clampedItem?.color, size: clampedItem?.size }]);
          addLiveBotLine(String(broadcast.id), `장바구니 담김!${label ? ` ${label}` : ""}`, `local:cart:${Date.now()}`);
        }
      }
    }
  };

  // ── [채팅주문 4단계] 내 채팅 가주문 배너 — 표시 전용 ─────────────────────────
  //   설정(chat_order_customer_ui_enabled) OFF면 서버가 빈 결과를 주고, 배너는 렌더되지 않는다.
  //   [2026-08-14 변경] 가져온 채팅 주문은 아래 자동담기 effect가 주문서에 바로 담아둔다(사장님 지시).
  useEffect(() => {
    const on = String(broadcast?.status || "").toUpperCase() === "ON";
    const nick = youtubeNickname.trim();
    if (!on || !nick || !hasSavedInfo) { setChatClaimRows([]); return; }
    let stopped = false;
    const load = async () => {
      try {
        const phone = normalizePhone(customerPhone);
        const res = await fetch(`/api/chat-orders/mine?nick=${encodeURIComponent(nick)}&phone=${encodeURIComponent(phone)}`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!stopped) {
          setChatUiEnabled(Boolean(json?.enabled));
          if (typeof json?.showFind === "boolean") setChatShowFind(json.showFind);
          if (typeof json?.linked === "boolean") setChatLinked(json.linked);
          setChatClaimRows(json?.ok && Array.isArray(json.rows) ? json.rows : []);
          const nc = String(json?.nameChanged || "").trim();
          if (nc && !chatNameChangeDismissedRef.current) setChatNameChanged(nc);
        }
      } catch { /* 표시 전용 — 실패해도 주문 흐름 무관 */ }
    };
    void load();
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void load();
    }, 60000);
    return () => { stopped = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broadcast?.status, youtubeNickname, hasSavedInfo, customerPhone]);

  const chatClaimItemsOf = (row: any): { color: string | null; size: string | null; qty: number }[] => {
    const list = Array.isArray(row?.items) && row.items.length > 0
      ? row.items
      : [{ color: row?.variant ?? null, size: null, qty: Number(row?.qty || 1) }];
    return list.map((i: any) => ({
      color: i?.color ? String(i.color) : null,
      size: i?.size ? String(i.size) : null,
      qty: Math.max(1, Number(i?.qty || 1)),
    }));
  };

  // [2026-08-14 사장님 지시 변경] 중간 배너 없이 — 채팅 주문을 주문서에 "자동으로 담아둔다".
  //   손님은 주문서에서 확인하고 수정/삭제하거나 맞으면 바로 제출. 담기는 기존 함수 재사용이라
  //   재고캡·1인 구매제한·조합가 검증 동일 통과. 진짜 재고차감·돈 처리는 제출 RPC 그대로(무접촉).
  //   같은 행 중복 담김 방지: 세션 내 ref + 서버 claimed_at(담음 표시, 대기열 소진 아님) 이중.
  // [2026-08-14 사장님 지시] 주문서 확인에서 수량 바로 수정 — 재고캡·1인 구매제한은 담기와 동일 기준으로 캡.
  //   옵션(색상/사이즈) 변경은 삭제 후 다시 담기(가격·재고 검증 경로 보호). 제출·돈 로직 무접촉.
  // [2026-08-14 사장님 지시] 주문서 확인에서 옵션(색상/사이즈)도 바로 변경 — 기존 옵션 시트 재사용(재고·품절 검증 동일).
  //   변경 불가 상황엔 반드시 멘트로 안내한다.
  // [시안 v5 확인창] 채팅주문으로 담긴 상품의 수정·삭제 전 경고 — "루루언니에게 먼저 여쭤본 뒤"
  const [chatGuardAction, setChatGuardAction] = useState<{ label: string; verb: string; run: () => void } | null>(null);
  const guardChatItem = (item: OrderItem, label: string, verb: string, run: () => void) => {
    if (item?.chat_source === "Y") { setChatGuardAction({ label, verb, run }); return; }
    run();
  };

  const openSheetItemOptionEdit = (index: number) => {
    const it = items[index];
    if (!it) return;
    setFinalSubmitAcknowledged(false);
    const product = findMatchedBroadcastProduct(it, [...broadcastProducts, ...groupBuyQuickProductsFromCatalog]);
    if (!product) { showCustomerNotice("지금 판매 목록에 없는 상품이라 옵션 변경이 안 돼요 — 🗑 삭제 후 목록에서 다시 담아 주세요."); return; }
    openRegisteredOptionSelectSheet(product);
    const brandGroup = readBrandGroupOrderProduct(product);
    if (brandGroup?.detailOptions[it.product_name]) {
      // 브랜드 묶음은 대표상품을 다시 연 뒤, 주문서에 저장된 실제 세부상품까지
      // 곧바로 복원해야 고객이 같은 상품의 옵션만 수정할 수 있다.
      setRegisteredOptionDetail(it.product_name);
    }
    if (customerDetailInputEnabled(product.product_note)) {
      setRegisteredOptionCustomerDetail(extractCustomerDetailName(product.product_name, it.product_name));
    }
    setRegisteredOptionEditIndex(index);
    setRegisteredOptionColor(normalizeEmptyProductOptionValue(it.color) || "");
    setRegisteredOptionSize(normalizeEmptyProductOptionValue(it.size) || "");
    setRegisteredOptionQty(Math.max(1, toNumber(it.qty) || 1));
  };

  const changeSheetItemQty = (index: number, delta: number) => {
    setFinalSubmitAcknowledged(false);
    setItems((prev) => prev.map((it, i) => {
      if (i !== index) return it;
      const cur = Math.max(1, toNumber(it.qty) || 1);
      let next = cur + delta;
      if (next < 1) next = 1;
      if (delta > 0) {
        const normColor2 = (sv: string) => { const t = String(sv ?? "").trim(); return t === "없음" ? "" : t; };
        const product = findMatchedBroadcastProduct(it, [...broadcastProducts, ...groupBuyQuickProductsFromCatalog]);
        let maxQty = 999;
        if (product) {
          try {
            const note = typeof product.product_note === "string" ? JSON.parse(product.product_note) : product.product_note;
            const mgmtOn = (note as any)?.stock_management_enabled === true || (product as any).stock_management_enabled === true;
            const variants = Array.isArray((note as any)?.stock_variants) ? (note as any).stock_variants : [];
            if (mgmtOn && variants.length > 0) {
              const matched = variants.find((v: any) => normColor2(String(v.color ?? "")) === normColor2(it.color) && normColor2(String(v.size ?? "")) === normColor2(it.size));
              if (matched) maxQty = Number(matched.stock);
            }
            if ((note as any)?.purchase_limit_enabled === true) {
              const lim = Math.floor(Number((note as any)?.purchase_limit_qty || 0));
              if (Number.isFinite(lim) && lim > 0) maxQty = Math.min(maxQty, lim);
            }
          } catch { /* 캡 조회 실패 → 999 (서버가 제출 때 최종 방어) */ }
        }
        if (next > maxQty) { next = Math.max(1, maxQty); showCustomerNotice(`[${String(it.product_name || "상품").replace(/\(.*?\)/g, "").trim().slice(0, 20)}] 최대 ${next}개까지 담을 수 있어요.`); }
      }
      return { ...it, qty: String(next) };
    }));
  };
  const chatClaimDoneRef = useRef<Set<string>>(new Set());
  // [셀프 연결] 유튜브 이름 ≠ 사이트 닉네임 손님 — 채팅에 쓴 이름을 직접 적으면 본인 주문을 찾아 담고,
  //   담는 순간 서버가 채널ID를 연결(mine POST) → 다음부터는 평생 자동. 관리자 손 안 감.
  const [chatUiEnabled, setChatUiEnabled] = useState(false); // 관리자 「채팅 자동담기」 토글 상태 — OFF면 힌트/찾기 전부 숨김
  const [chatShowFind, setChatShowFind] = useState(true); // 연결된 손님은 되찾을 기록 있을 때만 찾기 노출
  const [chatLinked, setChatLinked] = useState(false); // 연결된 손님 = 이름 검색 대신 「내 주문 다시 담기」
  const chatAltNickRef = useRef("");
  const [chatFindOpen, setChatFindOpen] = useState(false);
  const [chatFindName, setChatFindName] = useState("");
  const [chatFindSug, setChatFindSug] = useState<string[]>([]);
  const chatFindSugTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChatFindNameChange = (v: string) => {
    setChatFindName(v);
    if (chatFindSugTimerRef.current) clearTimeout(chatFindSugTimerRef.current);
    const q = v.trim();
    if (q.length < 1) { setChatFindSug([]); return; }
    chatFindSugTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/chat-orders/mine?suggest=${encodeURIComponent(q)}`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        setChatFindSug(json?.ok && Array.isArray(json.names) ? json.names : []);
      } catch { setChatFindSug([]); }
    }, 350);
  };
  const findMyChatOrders = async (nameArg?: string, selfMode?: boolean) => {
    const alt = selfMode ? youtubeNickname.trim() : String(nameArg ?? chatFindName).trim();
    if (!selfMode && !alt) { showCustomerNotice("채팅에 쓰는 이름을 적어 주세요."); return; }
    try {
      const phone = normalizePhone(customerPhone);
      const res = await fetch(`/api/chat-orders/mine?nick=${encodeURIComponent(alt)}&phone=${encodeURIComponent(phone)}&all=1${selfMode ? "&self=1" : ""}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (json?.ok && Array.isArray(json.rows) && json.rows.length > 0) {
        // 이미 주문서에 있는 같은 상품·옵션은 제외 — 찾기를 여러 번 눌러도 수량이 이중으로 안 는다
        const nrmF = (v: unknown) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
        const fresh = (json.rows as any[]).filter((row) => {
          const its = chatClaimItemsOf(row);
          return !its.every((i) => items.some((it) => String(it.product_id) === String(row.product_id) && nrmF(it.color) === nrmF(i.color) && nrmF(it.size) === nrmF(i.size)));
        });
        if (fresh.length === 0) { setChatFindOpen(false); showCustomerNotice("찾은 채팅 주문이 이미 주문서에 담겨 있어요!", "success"); return; }
        for (const row of fresh) chatClaimDoneRef.current.delete(String(row.id)); // 회수/삭제 후 재담기 허용
        if (!selfMode) chatAltNickRef.current = alt;
        setChatFindOpen(false);
        showCustomerNotice(`💬 '${alt}'님의 채팅 주문 ${fresh.length}건을 찾았어요 — 주문서에 담아드릴게요!`, "success");
        setChatClaimRows(fresh); // 자동담기 effect가 담고, 담는 순간 채널ID 연결
      } else {
        showCustomerNotice(json?.enabled === false ? "지금은 채팅주문 담기가 꺼져 있어요." : `'${alt}' 이름의 최근 채팅 주문을 못 찾았어요. 채팅에 쓴 이름 그대로 적어 주세요.`);
      }
    } catch { showCustomerNotice("잠시 후 다시 시도해 주세요."); }
  };
  // [2026-08-14 사장님 승인] 유튜브 이름 변경 감지 → "사이트 닉네임도 똑같이 바꿀까요?" 팝업 (강제 변경 아님 — 손님 확인 1탭)
  //   닉네임은 자동입금매칭 키라서: 가입 때와 동일한 중복 검사를 통과할 때만 변경, 실패 시 정보수정 안내.
  const [chatNameChanged, setChatNameChanged] = useState<string | null>(null);
  const chatNameChangeDismissedRef = useRef(false);
  const customerChangedNicknameRef = useRef(false);
  const applyChatNameChange = async () => {
    const newNick = String(chatNameChanged || "").trim().replace(/^@/, "");
    setChatNameChanged(null);
    chatNameChangeDismissedRef.current = true;
    if (!newNick) return;
    const dupMsg = await getDuplicateYoutubeNicknameMessage(newNick, customerPhone);
    if (dupMsg) { showCustomerNotice("이미 사용 중인 닉네임이라 자동으로 바꿀 수 없어요. 상단 [정보수정]에서 직접 바꿔 주세요."); return; }
    setYoutubeNickname(newNick);
    customerChangedNicknameRef.current = true; // [2026-11-29] 손님이 직접 바꾼 것 — 다음 주문 때 회원정보에도 저장
    try { localStorage.setItem("ruru_youtube_nickname", newNick); } catch { /* 표시용 */ }
    void syncYoutubeNicknameToServer(newNick);
    showCustomerNotice(`닉네임을 '${newNick}'(으)로 바꿨어요! 입금하실 때도 이 이름으로 해 주세요.`, "success");
  };
  useEffect(() => {
    if (!hasSavedInfo || chatClaimRows.length === 0) return;
    const pool = [...broadcastProducts, ...groupBuyQuickProductsFromCatalog];
    if (pool.length === 0) return; // 상품 목록 로딩 전 — 다음 폴링/의존성 변경 때 재시도
    const claimedIds: number[] = [];
    for (const row of chatClaimRows) {
      const key = String(row?.id ?? "");
      if (!key || chatClaimDoneRef.current.has(key)) continue;
      const product = findBrandOrderProductById(pool as unknown as Record<string,unknown>[], String(row?.product_id ?? ""));
      if (!product) continue; // 지금 판매 목록에 없는 상품 — 담지 않고 보류(강제 담기 금지)
      chatClaimDoneRef.current.add(key);
      for (const it of chatClaimItemsOf(row)) {
        addRegisteredProductToOrderItems(product as BroadcastProduct, {
          color: it.color || undefined, size: it.size || undefined, qty: it.qty, chatSource: true,
        });
      }
      claimedIds.push(Number(row.id));
    }
    if (claimedIds.length === 0) return;
    setChatClaimRows((prev) => prev.filter((r) => !claimedIds.includes(Number(r.id))));
    setCartAddedOpen(false); // 개별 담김 팝업 대신 아래 요약 안내 한 번만
    showCustomerNotice(`💬 채팅으로 주문하신 ${claimedIds.length}건을 주문서에 담아뒀어요 — 확인하고 제출해 주세요!`, "success");
    // "담음" 표시(대기열 소진 아님 — 관리자 확인용). 실패해도 무시.
    try {
      void fetch("/api/chat-orders/mine", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: claimedIds, nick: (chatAltNickRef.current || youtubeNickname).trim(), phone: normalizePhone(customerPhone) }),
      });
    } catch { /* best-effort */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatClaimRows, broadcastProducts, groupBuyQuickProductsFromCatalog, hasSavedInfo]);

  // [닉네임 자가치유] 이미 폰(localStorage)에만 닉네임이 있는 기존 고객 — 주문 페이지 열기만 하면
  //   회원 DB에 자동 반영(세션당 1회, 비어있거나 다를 때만 서버가 갱신). 표시/검색 필드만 — 돈 로직 무관.
  //
  // [2026-08-30 계정분리 사고 · 근본수정] 손님 김지영2231 님 회원이력 실측:
  //   0264906376 → 026490637 → 81823812231 → 81023012231 → 812301223 → 01023012231 …
  //   번호를 "타이핑하는 중간 글자"가 몇 초 간격으로 전부 DB에 저장돼 있었다.
  //   이 useEffect 가 customerPhone 이 바뀔 때마다(=글자 하나 칠 때마다) 실행되고,
  //   customer-login-sync 가 그 반쪽 번호로 회원의 customer_phone 을 옮겨버렸기 때문이다.
  //   그 결과 화면 상태와 DB 번호가 어긋나 주문이 옛 번호로 나가고 회원이 둘로 갈라졌다.
  //   → (1) 정보수정 창이 열려 있는 동안(=편집 중)에는 아예 보내지 않는다.
  //     (2) 완성된 번호일 때만 보낸다.
  //     (3) 1.5초 쉬었다가 보낸다 — 연타로 중간값이 나가는 것을 한 번 더 막는다.
  useEffect(() => {
    const nick = youtubeNickname.trim();
    const phone = normalizePhone(customerPhone);
    if (!nick || !hasSavedInfo) return;
    if (customerInfoEditSheetOpen) return;      // 바텀시트 편집 중 — 저장 전에는 안 보낸다
    // [2026-08-31 재검수] 상단바 「정보수정」(/order?mode=edit)의 인라인 폼과 신규가입 폼도
    //   글자마다 setCustomerPhone 을 호출한다. 여기도 편집 중이므로 같은 이유로 막는다.
    if (isEditingCustomerInfo || customerMode === "new") return;
    if (!isOrderablePhone(phone)) return;       // 완성된 번호만
    const timer = window.setTimeout(() => {
      void syncYoutubeNicknameToServer(nick);
    }, 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [youtubeNickname, customerPhone, hasSavedInfo, customerInfoEditSheetOpen, isEditingCustomerInfo, customerMode]);

  // [2026-08-29] preselectDetail — 목록에서 세부상품을 직접 눌러 들어온 경우 1단계를 건너뛴다.
  //   값이 없으면 예전과 완전히 같다(기존 호출부 무변경).
  const openRegisteredOptionSelectSheet = (product: BroadcastProduct, preselectDetail?: string) => {
    setIntroOptionsSuspended(false);
    void fetchCartReservations(); // 담기 직전 — 다른 고객이 방금 담은 것까지 반영해 품절을 정확히 보여준다
    setPresenceActivity("option", String(product?.product_name || "").trim()); // [2026-11-09] 관리자 「지금 접속」 표시용(신호만)
    setRegisteredOptionSelectProduct(product);
    setRegisteredOptionColor("");
    setRegisteredOptionSize("");
    setRegisteredOptionCustomerDetail("");
    setRegisteredOptionDetail(String(preselectDetail ?? "").trim());
    setRegisteredOptionQty(1);
    setRegisteredOptionManualPrice(0);
    setRegisteredOptionComboSearch("");
    setRegisteredOptionDetailCategory("전체");
    setRegisteredOptionHeroPhoto("");
    setRegisteredOptionHeroCollapsed(false);
  };

  const closeRegisteredOptionSelectSheet = () => {
    // Closing shopping UI must not end an introduction that the player still shows.
    const target = introProductReturnRef.current;
    if (introReplay && target && String(registeredOptionSelectProduct?.id) === target.productId && registeredOptionDetail === target.detail && registeredOptionColor === target.color) rememberIntroProductSelection();
    setIntroOptionsSuspended(false);
    setRegisteredOptionEditIndex(null);
    setRegisteredOptionSelectProduct(null);
    setRegisteredOptionColor("");
    setRegisteredOptionSize("");
    setRegisteredOptionCustomerDetail("");
    setRegisteredOptionDetail("");
    setRegisteredOptionQty(1);
    setRegisteredOptionManualPrice(0);
    setRegisteredOptionComboSearch("");
    setRegisteredOptionDetailCategory("전체");
    setRegisteredOptionHeroPhoto("");
    setRegisteredOptionHeroCollapsed(false);
  };

  const rememberIntroProductSelection = () => {
    if (!registeredOptionSelectProduct) return;
    introProductReturnRef.current = {
      productId: String(registeredOptionSelectProduct.id), detail: registeredOptionDetail, color: registeredOptionColor,
      restore: () => {
        setRegisteredOptionSelectProduct(registeredOptionSelectProduct);
        // Returning from another/closed sheet starts a new selection, not a stale cart edit.
        setRegisteredOptionEditIndex(null);
        setRegisteredOptionDetail(registeredOptionDetail);
        setRegisteredOptionColor(registeredOptionColor);
        setRegisteredOptionSize(registeredOptionSize);
        setRegisteredOptionCustomerDetail(registeredOptionCustomerDetail);
        setRegisteredOptionQty(registeredOptionQty);
        setRegisteredOptionManualPrice(registeredOptionManualPrice);
        setRegisteredOptionComboSearch(registeredOptionComboSearch);
        setRegisteredOptionDetailCategory(registeredOptionDetailCategory);
        setRegisteredOptionHeroPhoto(registeredOptionHeroPhoto);
        setRegisteredOptionHeroCollapsed(registeredOptionHeroCollapsed);
      },
    };
  };
  const returnToIntroProduct = () => {
    const target = introProductReturnRef.current;
    if (!target) return;
    if (String(registeredOptionSelectProduct?.id) !== target.productId || registeredOptionDetail !== target.detail || registeredOptionColor !== target.color) target.restore();
    setIntroOptionsSuspended(false);
  };

  // 동일 상품 + 동일 옵션(색상/사이즈)으로 이미 제출된 주문이 있는지 확인.
  // 방송 모드: customer_phone + broadcast_id 일치, 쇼핑몰 모드: customer_phone + 오늘 날짜.
  const checkDuplicateOrder = async (params: { productId?: string; productName: string; color: string; size: string }): Promise<boolean> => {
    const cleanPhone = normalizePhone(customerPhone);
    const nick = youtubeNickname.trim();
    // 전화번호(10자리+) 또는 닉네임 중 하나라도 있어야 조회. 둘 다 없으면 검사 안 함.
    if (cleanPhone.length < 9 && !nick) return false;
    const nm = (s: unknown) => { const t = String(s ?? "").trim(); return t === "없음" ? "" : t; };
    // 취소 주문 판정(기존 표준 정규식 재사용) — 취소된 주문은 중복으로 보지 않음.
    const CANCELED_RE = /주문서취소|주문취소|취소|환불|cancel|refund/i;
    try {
      // 번호 정확일치 OR 닉네임 정확일치(번호 오타 시에도 닉네임으로 잡음). 닉네임 값은 PostgREST or 구문 안전을 위해 따옴표 래핑.
      const orParts: string[] = [];
      if (cleanPhone.length >= 9) orParts.push(`customer_phone.eq.${cleanPhone}`);
      if (nick && !nick.includes('"')) orParts.push(`youtube_nickname.eq."${nick}"`);
      if (orParts.length === 0) return false;
      let query = supabase
        .from("orders")
        .select("id, product_id, product_name, color, size, broadcast_id, created_at, order_manage_status, admin_order_status_v2")
        .or(orParts.join(","));
      if (broadcast?.id) {
        query = query.eq("broadcast_id", broadcast.id);
      } else {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        query = query.gte("created_at", start.toISOString());
      }
      const { data, error } = await query.limit(300);
      if (error || !Array.isArray(data)) return false;
      const targetId = String(params.productId ?? "").trim();
      const targetName = String(params.productName ?? "").trim();
      const tc = nm(params.color);
      const ts = nm(params.size);
      return data.some((o: any) => {
        // 취소된 주문은 제외(재주문 허용)
        const statusText = `${o.order_manage_status ?? ""} ${o.admin_order_status_v2 ?? ""}`;
        if (CANCELED_RE.test(statusText)) return false;
        const sameProduct =
          (targetId && String(o.product_id ?? "").trim() === targetId) ||
          (targetName && String(o.product_name ?? "").trim() === targetName);
        return sameProduct && nm(o.color) === tc && nm(o.size) === ts;
      });
    } catch {
      return false;
    }
  };

  // [2026-12-13 사장님] 주문서 제출 직전 — 이번 방송(쇼핑몰이면 오늘)에 이미 낸, 취소 안 된 주문서 중
  //   지금 담은 상품과 상품명·색상·사이즈가 똑같은 줄이 있으면 그 주문서를 돌려준다. 읽기 전용(실패하면 null = 그냥 제출).
  //   ⚠ product_id 단독 비교 금지(브랜드 묶음) — 상품명+옵션 완전 일치로만.
  const findSubmittedDuplicate = async (): Promise<DuplicateOrderInfo | null> => {
    if (!items.some((it) => String(it.product_name ?? "").trim())) return null;
    const kakao = (() => { try { return (localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { return ""; } })();
    const orFilter = buildOrderLookupOrFilter(kakao, normalizePhone(customerPhone));
    if (!orFilter) return null;
    try {
      let query = supabase
        .from("orders")
        .select("*")
        .or(orFilter)
        .neq("is_deleted", true);
      if (broadcast?.id) {
        query = query.eq("broadcast_id", broadcast.id);
      } else {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        query = query.gte("created_at", start.toISOString());
      }
      const { data, error } = await query.order("created_at", { ascending: false }).limit(300);
      if (error || !Array.isArray(data)) return null;
      const m = matchSubmittedDuplicate(items, data as Record<string, unknown>[]);
      if (!m) return null;
      const dupSet = new Set(m.dupKeys);
      const named = items.filter((it) => String(it.product_name ?? "").trim());
      const dupItems = named.filter((it) => dupSet.has(submittedItemKey(it.product_name, it.color, it.size)));
      const dupLabels = dupItems.map((it) => {
        const opt = [it.color, it.size].map((v) => String(v ?? "").trim()).filter((v) => v && v !== "없음").join("/");
        return `${String(it.product_name ?? "").trim()}${opt ? ` ${opt}` : ""}`;
      });
      return { groupId: m.groupId, payment: m.payment, paid: m.paid, dupLabels, restCount: named.length - dupItems.length, dupKeys: m.dupKeys } as DuplicateOrderInfo & { dupKeys: string[] };
    } catch {
      return null;
    }
  };

  // 「이건 빼고 나머지만 주문」: 장바구니가 바뀐 뒤에 한 번만 다시 제출(남은 상품은 다시 중복 검사를 거침)
  useEffect(() => {
    if (!dupResubmitRef.current) return;
    dupResubmitRef.current = false;
    void handleSubmitOrderClick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const confirmRegisteredOptionSelectSheet = async () => {
    const parent = registeredOptionSelectProduct;
    if (!parent) return;
    let product: BroadcastProduct;
    try { product = resolveBrandOrderSelection(parent as unknown as Record<string,unknown>,registeredOptionDetail) as unknown as BroadcastProduct; }
    catch { showCustomerNotice("선택한 상품의 연결 상태를 확인해주세요."); return; }
    const brandGroup = readBrandGroupOrderProduct(parent);
    const requiresCustomerDetail = customerDetailInputEnabled(product.product_note);
    const normalizedCustomerDetail = normalizeCustomerDetailName(registeredOptionCustomerDetail);
    const customerDetailDisplayName = requiresCustomerDetail
      ? buildCustomerDetailProductName(product.product_name, normalizedCustomerDetail)
      : "";
    const selectedDetailConfig = brandGroup?.detailOptions[registeredOptionDetail] || null;
    const detailHasNoColor = Boolean(product === parent && selectedDetailConfig && selectedDetailConfig.colors.every((value) => normalizeEmptyProductOptionValue(value) === ""));
    const detailHasNoSize = Boolean(product === parent && selectedDetailConfig && selectedDetailConfig.sizes.every((value) => normalizeEmptyProductOptionValue(value) === ""));
    const colorMode = detailHasNoColor ? "none" : getRegisteredOptionMode(product, "color");
    const sizeMode = detailHasNoSize ? "none" : getRegisteredOptionMode(product, "size");

    if (requiresCustomerDetail && !normalizedCustomerDetail) {
      showCustomerNotice("세부상품명을 입력해 주세요.");
      return;
    }

    // [2026-08-10 3단] 세부상품(1번 축)을 먼저 골라야 한다.
    const axes3ForAdd = readOrderAxes3(parent);
    if (axes3ForAdd && !registeredOptionDetail.trim()) {
      showCustomerNotice(`${axes3ForAdd.detailLabel} 선택이 필요합니다.`);
      return;
    }

    // none(없음입력 토글 ON)은 입력/선택 불필요. select는 선택 강제, input은 직접입력 강제.
    if (colorMode !== "none" && !normalizeEmptyProductOptionValue(registeredOptionColor)) {
      showCustomerNotice(
        readComboInfoOrderProduct(product)
          ? "종류를 선택해 주세요."
          : colorMode === "input"
            ? (() => { const lb = getCustomInputLabel(product) || "색상"; return `${lb}${koEulReul(lb)} 입력해 주세요.`; })()
            : "색상을 선택해 주세요."
      );
      return;
    }

    if (sizeMode !== "none" && !normalizeEmptyProductOptionValue(registeredOptionSize)) {
      showCustomerNotice(
        sizeMode === "input"
          ? "사이즈를 입력해 주세요."
          : "사이즈를 선택해 주세요."
      );
      return;
    }

    const note = (() => { try { return typeof product.product_note === "string" ? JSON.parse(product.product_note) : product.product_note; } catch { return null; } })();
    const variants = Array.isArray((note as any)?.stock_variants) ? (note as any).stock_variants : [];
    const stockMgmtEnabled = (() => { try { const n = typeof product.product_note === "string" ? JSON.parse(product.product_note) : product.product_note; return (n as any)?.stock_management_enabled === true || (product as any).stock_management_enabled === true; } catch { return false; } })();
    if (isOptionManuallySoldOut(note, registeredOptionStorageColor, registeredOptionSize, registeredOptionDetail)) {
      showCustomerNotice("선택한 옵션은 품절입니다. 다른 옵션을 선택해 주세요.");
      return;
    }
    if (variants.length > 0 && stockMgmtEnabled) {
      const nm = (s: string) => { const t = String(s ?? "").trim(); return t === "없음" ? "" : t; };
      const matched = variants.find((v: any) => nm(v.color) === nm(registeredOptionStorageColor) && nm(v.size) === nm(registeredOptionSize));
      if (matched && Number(matched.stock) <= 0) {
        showCustomerNotice("선택한 옵션(" + [registeredOptionStorageColor, registeredOptionSize].filter(Boolean).join("/") + ")의 재고가 없습니다.");
        return;
      }
    }

    if (registeredOptionNeedsManualPrice && registeredOptionManualPrice < 1) {
      showCustomerNotice("상품 금액을 입력해 주세요.");
      return;
    }

    const doAdd = () => {
      // [옵션 변경] 기존 줄을 빼고 같은 검증 경로로 다시 담는다 — 품절 옵션은 위에서 이미 멘트로 차단됨
      if (registeredOptionEditIndex !== null) {
        setItems((prev) => prev.filter((_, i) => i !== registeredOptionEditIndex));
      }
      addRegisteredProductToOrderItems(product, {
        // 브랜드 대표상품은 주문서 상품명을 실제 세부상품명으로 저장한다.
        // 색상은 세부상품명과 섞지 않아 고객·송장 화면에서 정확한 색상만 보이게 한다.
        // [2026-12-16] 손님이 «직접 적은» 사이즈·한 줄 주문 내용만 XS·S·M·L·XL·2XL 로 통일(고르는 칸은 그대로)
        color: brandGroup ? (registeredOptionColor.trim() || "없음") : (colorMode === "input" && getCustomInputLabel(product) ? normalizeSizesInText(registeredOptionStorageColor) : registeredOptionStorageColor),
        size: sizeMode === "input" ? normalizeSizeLabel(registeredOptionSize, registeredOptionColor) : registeredOptionSize,
        qty: registeredOptionQty,
        ...(requiresCustomerDetail
          ? { displayName: customerDetailDisplayName }
          : brandGroup
          ? { displayName: registeredOptionDetail, priceKey: registeredOptionDetail }
            : {}),
        ...(registeredOptionNeedsManualPrice ? { unitPrice: registeredOptionManualPrice } : {}),
      });
      if (brandGroup && registeredOptionEditIndex === null) {
        // 같은 브랜드에서 여러 상품을 연달아 담을 수 있게 상세창을 유지한다.
        setRegisteredOptionDetail("");
        setRegisteredOptionColor("");
        setRegisteredOptionSize("");
        setRegisteredOptionQty(1);
        setRegisteredOptionManualPrice(0);
        setRegisteredOptionComboSearch("");
      } else {
        closeRegisteredOptionSelectSheet();
      }
    };

    const isDuplicate = await checkDuplicateOrder({
      // 브랜드 묶음/고객 세부상품명 직접입력은 같은 대표 product_id 아래 실제 주문명을 상품명으로 구분한다.
      productId: brandGroup || requiresCustomerDetail ? "" : String(product.id ?? ""),
      productName: requiresCustomerDetail
        ? customerDetailDisplayName
        : brandGroup
        ? registeredOptionDetail
          : product.product_name,
      color: brandGroup ? (registeredOptionColor.trim() || "없음") : registeredOptionStorageColor,
      size: registeredOptionSize,
    });
    if (isDuplicate) {
      setDuplicateWarningPendingAction(() => doAdd);
      setDuplicateWarningOpen(true);
      return;
    }
    doAdd();
  };

  const selectQuickGroupBuyProduct = (product: BroadcastProduct) => {
    if (isComingSoonOrderProduct(product)) { showCustomerNotice("공개예정 상품이에요. 곧 열어 드릴게요."); return; }
    if (registeredProductNeedsOptionSelect(product)) {
      openRegisteredOptionSelectSheet(product);
      return;
    }

    // 옵션 없는 상품: 바로 담기
    addRegisteredProductToOrderItems(product);
  };

  // [딥링크] /order?p=상품ID — 방송 채팅 고정메시지 링크로 들어온 고객에게 해당 상품을 자동으로 열어줌.
  // 표시/담기 UI만 트리거(담기 버튼 클릭과 동일 경로). 주문 제출·돈 로직 무관. 1회만 실행.
  const deepLinkHandledRef = useRef(false);
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    if (!hasSavedInfo) return; // 로그인/정보확인 끝난 화면에서만
    if (quickGroupBuyProducts.length === 0) return;
    let pid = "";
    try { pid = new URLSearchParams(window.location.search).get("p") || ""; } catch { deepLinkHandledRef.current = true; return; }
    // [2026-09-05 카카오 필수] 로그인 전에 보관해 둔 딥링크 상품ID가 있으면 이어서 연다(1회, 즉시 삭제)
    if (!pid.trim()) {
      try {
        pid = window.localStorage.getItem("ruru_pending_deeplink_p") || "";
        if (pid) window.localStorage.removeItem("ruru_pending_deeplink_p");
      } catch { pid = ""; }
    }
    if (!pid.trim()) { deepLinkHandledRef.current = true; return; }
    deepLinkHandledRef.current = true;
    const target = findBrandOrderProductById(quickGroupBuyProducts as unknown as Record<string,unknown>[],pid.trim());
    if (!target) {
      // [2026-08-31 전수조사 수정] 링크의 상품이 내려갔으면 아무 반응이 없어
      //   손님이 링크가 고장난 줄 알고 나갔다. → 한 줄이라도 알려준다.
      showCustomerNotice("링크의 상품은 지금은 판매가 끝났거나 내려갔어요. 다른 상품을 둘러봐 주세요 🙏");
      return;
    }
    if (isSoldOutOrderProduct(target as any)) { showCustomerNotice("앗, 링크의 상품은 품절됐어요. 다른 상품을 둘러봐 주세요."); return; }
    setTimeout(() => { try { selectQuickGroupBuyProduct(target as BroadcastProduct); } catch { /* 무시 */ } }, 350);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedInfo, quickGroupBuyProducts]);

  const getItemOptionSuggestions = (item: OrderItem, field: "color" | "size") => {
    const product = findMatchedBroadcastProduct(item, broadcastProducts);

    return product ? getProductOptionSuggestions(product, field) : [];
  };

  const updateItem = (index: number, key: keyof OrderItem, value: string) => {
    const safeValue =
      key === "color"
        ? cleanColorText(value)
        : key === "size"
          ? cleanSizeText(value)
          : value;

    setItems((prev) =>
      prev.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [key]: safeValue,
            }
          : item
      )
    );
  };

  const addItem = () => {
    setItems((prev) => [...prev, { ...emptyItem }]);
  };

  const removeItem = (index: number) => {
    setFinalSubmitAcknowledged(false);
    setPresenceActivity("cart_remove", String(items[index]?.product_name || "").trim()); // [2026-11-09] 관리자 「지금 접속」 표시용(신호만)
    setItems((prev) => {
      const next = prev.filter((_, itemIndex) => itemIndex !== index);
      return next.length > 0 ? next : [{ ...emptyItem }];
    });
  };

  const saveCustomer = async (previousPhone?: string, opts?: { profileEdit?: boolean }) => {
    const cleanPhone = normalizePhone(customerPhone);        // 표시/localStorage용(하이픈)
    // DB customer_phone 키는 숫자만(2026-06-16 정규화 + 주문 RPC 정합). 번호변경 시 옛 키로 조회해 중복 방지.
    const phoneKey = onlyNumber(customerPhone);
    const prevClean = onlyNumber(previousPhone || "");
    const lookupPhone = prevClean && prevClean !== phoneKey ? prevClean : phoneKey;

    const customerData: any = {
      youtube_nickname: youtubeNickname.trim(),
      customer_name: customerName.trim(),
      customer_phone: phoneKey,
      zipcode: zipcode.trim(),
      address: address.trim(),
      detail_address: detailAddress.trim(),
      request_memo: requestMemo.trim(),
      last_order_at: new Date().toISOString(),
    };


    // [2026-08-31 계정분리 근본차단] 실측 사고 2건(루루짱929, 김도도)
    //   손님이 주문자 번호를 바꿔서 제출하면 여기서 "새 번호로 조회 → 없음 → 새 회원 생성"이 되어
    //   같은 사람이 회원 두 줄로 갈라졌다(카카오 연결된 옛 줄 + 주문이 붙은 새 줄).
    //   회원의 정체성은 전화번호가 아니라 카카오 계정이다.
    //   → 카카오 계정으로 먼저 찾는다. 있으면 그 줄을 갱신한다(번호만 바뀔 뿐 같은 사람).
    //     번호로 찾는 건 카카오 계정이 없을 때(옛 손님)만.
    const kakaoIdForSave = (() => {
      try { return String(localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { return ""; }
    })();

    let targetRowId: number | string | null = null;
    let targetRowNick = ""; // [2026-11-29] 회원정보에 지금 저장된 닉네임(관리자가 고친 값일 수 있음)
    // [2026-08-31 재검수] 조회가 "에러"인데 "없음"으로 취급하면 일시 오류가 중복 회원을 만든다.
    let kakaoLookupFailed = false;

    if (kakaoIdForSave) {
      const { data: byKakao, error: kakaoErr } = await supabase
        .from("customers")
        .select("id, customer_phone, youtube_nickname")
        .eq("kakao_id", kakaoIdForSave)
        .order("created_at", { ascending: false })
        .limit(1);
      if (kakaoErr) kakaoLookupFailed = true;
      if (Array.isArray(byKakao) && byKakao.length > 0) {
        targetRowId = (byKakao[0] as any).id;
        targetRowNick = String((byKakao[0] as any).youtube_nickname || "").trim();
      }
    }

    let adoptKakaoId = false; // 폴백으로 찾은 줄에 카카오 계정이 비어 있으면 이번에 심는다
    let effectiveNick = youtubeNickname.trim();

    if (targetRowId === null) {
      const { data: rows, error: findError } = await supabase
        .from("customers")
        .select("id, kakao_id, youtube_nickname")
        .in("customer_phone", koreanPhoneVariants(lookupPhone))
        .limit(1);
      if (findError) throw findError;
      if (rows && rows.length > 0) {
        targetRowId = (rows[0] as any).id;
        targetRowNick = String((rows[0] as any).youtube_nickname || "").trim();
        // [2026-08-31 재검산 보강] 옛 회원(카카오 도입 전) 줄을 번호로 찾았을 때
        //   카카오 계정을 안 심으면 다음에도 계속 번호로만 찾게 되어 갈라질 여지가 남는다.
        //   비어 있을 때만 심는다 — 다른 카카오 계정이 이미 있으면 남의 줄이므로 건드리지 않는다.
        const rowKakao = String((rows[0] as any).kakao_id || "").trim();
        // [2026-08-31 재검수] 번호를 오입력해 남의(카카오 없는 옛 회원) 줄이 잡혔을 때
        //   kakao_id 를 심으면 그 줄을 영구 점유하게 된다 → 닉네임까지 같을 때만 "내 옛 줄"로 보고 입양.
        const rowNick = String((rows[0] as any).youtube_nickname || "").replace(/\s+/g, "").toLowerCase();
        const myNick = youtubeNickname.trim().replace(/\s+/g, "").toLowerCase();
        if (kakaoIdForSave && !rowKakao && rowNick && rowNick === myNick) adoptKakaoId = true;
      }
    }

    if (targetRowId !== null) {
      // 새 번호를 다른 회원이 이미 쓰고 있으면 번호는 그대로 두고 나머지만 갱신한다.
      //   (남의 번호를 뺏으면 그 사람 주문·입금이 어긋난다. 유니크 충돌로 저장 자체가 실패하기도 한다.)
      const { data: conflict } = await supabase
        .from("customers")
        .select("id")
        .in("customer_phone", koreanPhoneVariants(phoneKey))
        .neq("id", targetRowId)
        .limit(1);

      const patch: any = { ...customerData };
      if (Array.isArray(conflict) && conflict.length > 0) delete patch.customer_phone;
      // [2026-11-29 사장님 지시] 관리자가 고친 닉네임은 손님이 직접 바꾸기 전까지 유지한다.
      //   주문 제출 때 화면에 남은 옛 닉네임(관리자가 고치기 전에 열어 둔 화면)이 회원정보를 도로 덮던 것.
      //   손님이 직접 바꾼 경우(정보수정 저장·채팅 이름 바꾸기 «네»)만 덮어쓴다. 회원정보가 비어 있으면 채운다.
      if (!opts?.profileEdit && !customerChangedNicknameRef.current && targetRowNick && targetRowNick !== patch.youtube_nickname) {
        delete patch.youtube_nickname;
        effectiveNick = targetRowNick;
        setYoutubeNickname(targetRowNick);
      }
      if (adoptKakaoId) patch.kakao_id = kakaoIdForSave;

      const { error } = await supabase.from("customers").update(patch).eq("id", targetRowId);
      if (error) throw error;
    } else if (kakaoLookupFailed) {
      // 카카오 조회가 실패한 상태에서 만들면 같은 카카오 계정의 두 번째 줄이 생길 수 있다.
      // 프로필 저장만 건너뛴다(주문 자체는 orders 에 모든 정보가 실려 있어 영향 없음).
      console.warn("고객 프로필 저장 건너뜀: 카카오 조회 일시 실패");
    } else {
      // 정말 처음 오는 손님만 새로 만든다. 이때 카카오 계정을 같이 심어야 다음부터 안 갈라진다.
      const insertData: any = { ...customerData };
      if (kakaoIdForSave) insertData.kakao_id = kakaoIdForSave;
      const { error } = await supabase.from("customers").insert(insertData);
      if (error) throw error;
    }

    if (autoSaveInfo) {
      localStorage.setItem("ruru_youtube_nickname", effectiveNick);
      localStorage.setItem("ruru_customer_name", customerName.trim());
      localStorage.setItem("ruru_customer_phone", cleanPhone);
      localStorage.setItem("ruru_customer_zipcode", zipcode.trim());
      localStorage.setItem("ruru_customer_address", address.trim());
      localStorage.setItem("ruru_customer_detail_address", detailAddress.trim());
      setHasSavedInfo(true);
      setCustomerMode("load");
    }
  };

  useEffect(() => {
    const key = onlyNumber(customerPhone || "");
    if (!key || key.length < 9) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("customers")
        .select("live_alert_optin").eq("customer_phone", key).limit(1);
      if (!cancelled && data && data[0]) setLiveAlertOptin(!!data[0].live_alert_optin);
    })();
    return () => { cancelled = true; };
  }, [customerPhone]);

  const saveLiveAlertOptin = async (next: boolean) => {
    const key = onlyNumber(customerPhone || "");
    if (!key || key.length < 9) { showCustomerNotice("로그인 후 신청할 수 있어요.", "warning"); return; }
    setLiveAlertSaving(true);
    try {
      const patch = {
        live_alert_optin: next,
        live_alert_optin_at: next ? new Date().toISOString() : null,
        // [2026-11-06] 손님이 직접 끈 것을 남겨 둔다(관리자가 OFF 회원을 일괄로 켤 때 이 사람은 빼려고). 이 칸을 읽는 다른 곳 없음.
        live_alert_optin_source: next ? "order_rail" : "customer_off",
      };
      // [2026-08-31 계정분리 근본차단] 카카오 계정으로 먼저 찾는다.
      const kakaoIdForAlert = (() => {
        try { return String(localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { return ""; }
      })();
      let alertRowId: number | string | null = null;
      let alertKakaoFailed = false;
      if (kakaoIdForAlert) {
        const { data: byKakao, error: e1 } = await supabase.from("customers").select("id")
          .eq("kakao_id", kakaoIdForAlert).order("created_at", { ascending: false }).limit(1);
        if (e1) alertKakaoFailed = true;
        if (Array.isArray(byKakao) && byKakao.length > 0) alertRowId = (byKakao[0] as any).id;
      }
      if (alertRowId === null) {
        const { data: existing } = await supabase.from("customers")
          .select("id").eq("customer_phone", key).limit(1);
        if (existing && existing.length > 0) alertRowId = (existing[0] as any).id;
      }
      if (alertRowId !== null) {
        await supabase.from("customers").update(patch).eq("id", alertRowId);
      } else if (alertKakaoFailed) {
        // 카카오 조회 일시 실패 — 중복 줄 방지를 위해 이번 저장만 건너뛴다.
      } else {
        const row: any = {
          customer_phone: key,
          youtube_nickname: youtubeNickname.trim() || "",
          customer_name: customerName.trim() || "",
          ...patch,
        };
        if (kakaoIdForAlert) row.kakao_id = kakaoIdForAlert;
        await supabase.from("customers").insert(row);
      }
      setLiveAlertOptin(next);
      setAlertSheetOpen(false);
    } finally { setLiveAlertSaving(false); }
  };

  const saveShippingAddresses = async (addresses: any[]) => {
    const phoneKey = onlyNumber(customerPhone);  // DB customer_phone 키는 숫자만(2026-06-16 정규화)
    if (!phoneKey || phoneKey.length < 9) throw new Error("주문자 연락처를 먼저 확인해 주세요.");
    // customers row가 아직 없으면(신규 사용자가 배송지부터 추가) insert로 보완해 DB 유실을 막는다.
    // [2026-08-31 계정분리 근본차단] 카카오 계정으로 먼저 찾는다(번호는 바뀔 수 있다).
    const kakaoIdForAddr = (() => {
      try { return String(localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { return ""; }
    })();
    let addrRowId: number | string | null = null;
    if (kakaoIdForAddr) {
      const { data: byKakao, error: e2 } = await supabase.from("customers").select("id")
        .eq("kakao_id", kakaoIdForAddr).order("created_at", { ascending: false }).limit(1);
      if (e2) throw e2;
      if (Array.isArray(byKakao) && byKakao.length > 0) addrRowId = (byKakao[0] as any).id;
    }
    if (addrRowId === null) {
      const { data: existing, error: lookupError } = await supabase.from("customers").select("id").eq("customer_phone", phoneKey).limit(1);
      if (lookupError) throw lookupError;
      if (existing && existing.length > 0) addrRowId = (existing[0] as any).id;
    }
    if (addrRowId !== null) {
      const { error: saveError } = await supabase.from("customers").update({ shipping_addresses: addresses }).eq("id", addrRowId);
      if (saveError) throw saveError;
    } else {
      const row: any = { customer_phone: phoneKey, youtube_nickname: youtubeNickname.trim() || "", customer_name: customerName.trim() || "", shipping_addresses: addresses };
      if (kakaoIdForAddr) row.kakao_id = kakaoIdForAddr;
      const { error: insertError } = await supabase.from("customers").insert(row);
      if (insertError) throw insertError;
    }
    // 서버 저장이 확인된 뒤에만 주문 화면의 배송지를 바꾼다.
    setShippingAddresses(addresses);
  };

  const validate = (options?: { allowMissingDetailAddress?: boolean }) => {
    const cleanPhone = normalizePhone(customerPhone);

    if (!youtubeNickname.trim()) {
      showCustomerNotice("유튜브 닉네임(@핸들명)을 입력해 주세요.");
      return false;
    }
    if (isExampleHandle(youtubeNickname)) {
      showCustomerNotice(EXAMPLE_HANDLE_MESSAGE);
      return false;
    }

    if (!customerName.trim()) {
      showCustomerNotice("이름을 입력해 주세요.");
      return false;
    }

    if (cleanPhone.length < 9) {
      showCustomerNotice("전화번호를 정확히 입력해 주세요.");
      return false;
    }

    // [2026-09-05 카카오 필수] 제출 직전 마지막 관문 — 마운트 후 로그아웃 등으로 카카오ID가 사라진 경우 대비.
    {
      let kid = "";
      try { kid = String(window.localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { kid = ""; }
      if (!kid) {
        showCustomerNotice("카카오톡 로그인 후 주문할 수 있어요. 시작 화면으로 이동합니다.");
        window.setTimeout(() => window.location.replace("/"), 1500);
        return false;
      }
    }

    // [2026-07-06] 01X 만 허용했었다 → [2026-08-30] 집·사무실 전화도 허용(isOrderablePhone).
    // [2026-08-30] 손님이 "번호를 제대로 넣었는데 계속 막힌다"고 문의했을 때
    //   무엇이 들어왔는지 알 방법이 없어 원인을 못 찾았다.
    //   → 지금 읽힌 번호를 그대로 보여준다. 손님도 뭐가 틀렸는지 바로 알고,
    //     문의가 와도 사장님이 화면만 보고 판단할 수 있다. (손님 본인 번호라 노출 문제 없음)
    // [2026-08-30 사장님 결정] 집·사무실 전화(02·031…·070)도 허용한다.
    //   막았던 이유는 "돈이 깨져서"가 아니라 "방송 알림톡을 못 받아서"였다.
    //   입금매칭(입금자명 기준)·택배연락(배송지 연락처)·정산은 이 번호를 쓰지 않는다.
    if (!isOrderablePhone(cleanPhone)) {
      // [2026-08-30 실사례] 손님 김지영2231 님 — 카카오 계정에 등록된 번호가
      //   집·사무실 전화(02-6490-6376)라 로그인할 때 그게 자동으로 채워졌고,
      //   손님은 "휴대폰을 넣었는데 왜 막히지" 하며 같은 자리에서 계속 막혔다.
      //   오류만 띄우면 어디를 고쳐야 하는지 알 수가 없다.
      //   → 안내와 함께 번호 고치는 화면을 바로 열어준다.
      showCustomerNotice(
        `연락처를 다시 확인해 주세요.\n\n지금 입력된 번호: ${cleanPhone || "(비어 있음)"}\n\n휴대폰(010…) 또는 집·사무실 전화(02…, 031…)를 넣어주세요.\n\n바로 아래 「내 정보」 창에서 고쳐주세요 🙏`,
      );
      // 손님이 찾아 헤매지 않게 번호 고치는 창을 바로 띄운다.
      window.setTimeout(() => openCustomerInfoEditBottomSheet("info"), 400);
      return false;
    }

    // [2026-08-31 사장님 지시] 남남 닉네임 재확인 — 닉네임 확인·저장 전에는 주문서 제출 금지
    if (nicknameReconfirmRequired()) {
      showCustomerNotice("본인 확인을 위해 유튜브 닉네임(@핸들명) 확인이 필요해요.\n\n「내 정보」 창에서 방송 채팅에서 쓰시는 유튜브 닉네임(@핸들명)을 그대로 입력하고 저장을 눌러주세요.");
      window.setTimeout(() => openCustomerInfoEditBottomSheet("info"), 400);
      return false;
    }


    if (!address.trim()) {
      showCustomerNotice("주소를 입력해 주세요.");
      return false;
    }

    if (!detailAddress.trim() && !options?.allowMissingDetailAddress) {
      setMissingDetailAddressConfirmOpen(true);
      return false;
    }

    const validItems = items.filter(
      (item) =>
        item.product_name.trim() ||
        item.color.trim() ||
        item.size.trim() ||
        item.product_price.trim()
    );

    if (validItems.length === 0) {
      showCustomerNotice("상품명을 입력해 주세요.");
      return false;
    }

    for (const item of validItems) {
      if (!item.product_name.trim()) {
        showCustomerNotice("상품명을 입력해 주세요.");
        return false;
      }

      // 색상/사이즈는 옵션이 없는 상품도 있어 빈값 제출을 허용합니다.

      if (!toNumber(item.qty)) {
        showCustomerNotice("수량을 입력해 주세요.");
        return false;
      }

      // [무료나눔] 등록된 0원 선물 상품만 예외 — 직접입력/일반상품은 아래 1원 미만 금지 그대로
      const freeMatched = item.product_id
        ? [...broadcastProducts, ...groupBuyQuickProductsFromCatalog].find(
            (p) => String((p as any)?.id ?? "") === String(item.product_id) && isFreeOrderProduct(p),
          )
        : null;
      if (freeMatched && String(item.product_price).trim() === "0") continue;

      if (!toNumber(item.product_price)) {
        showCustomerNotice("금액을 입력해 주세요.");
        return false;
      }

      if (toNumber(item.product_price) < 1) {
        showCustomerNotice("금액을 1원 이상으로 입력해 주세요.");
        return false;
      }
    }

    // 안전망: 시트를 거치지 않은 경로로 담겼더라도, 등록상품이 "직접입력 필요"(없음입력 토글 OFF)인데
    // 색상/사이즈가 비어 있으면 제출을 막는다. (토글 ON=none / 옵션 있는 상품=select 은 막지 않음)
    for (const item of validItems) {
      const matchedProduct = findMatchedBroadcastProduct(item, broadcastProducts);
      if (!matchedProduct) continue;

      if (customerDetailInputEnabled(matchedProduct.product_note)) {
        const customerDetail = extractCustomerDetailName(matchedProduct.product_name, item.product_name);
        if (!customerDetail) {
          showCustomerNotice(`${matchedProduct.product_name} 세부상품명을 입력해 주세요.`);
          return false;
        }
      }

      if (getRegisteredOptionMode(matchedProduct, "color") === "input" && !normalizeEmptyProductOptionValue(item.color)) {
        const missingLabel = getCustomInputLabel(matchedProduct);
        showCustomerNotice(missingLabel ? `${missingLabel}${koEulReul(missingLabel)} 입력해 주세요.` : "색상을 입력해 주세요.");
        return false;
      }

      if (getRegisteredOptionMode(matchedProduct, "size") === "input" && !normalizeEmptyProductOptionValue(item.size)) {
        showCustomerNotice("사이즈를 입력해 주세요.");
        return false;
      }
    }

    if (!paymentMethod) {
      showCustomerNotice("결제 방법을 선택해 주세요. (무통장입금 또는 카드결제)");
      // [2026-11-28 Baymard: 틀린 곳이 하나면 그 자리로 바로] 결제 버튼으로 이동 + 빨간 한 줄
      setPayMissingHint(true);
      window.setTimeout(() => document.getElementById("order-pay-section")?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
      return false;
    }

    if (paymentMethod === "카드결제" && (productAmount + shippingFee) < cardPaymentMinAmount) {
      showCustomerNotice(`카드결제는 택배비 포함 ${cardPaymentMinAmount.toLocaleString()}원 이상 구매 시 가능합니다.`);
      return false;
    }

    if (!hasPrivacyConsent && !hasSavedOrderCustomerInfo && !privacyConsentChecked) {
      showCustomerNotice("개인정보 수집·이용 및 배송정보 제공 안내 확인이 필요합니다.");
      window.setTimeout(() => document.getElementById("order-privacy-consent")?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
      return false;
    }

    return true;
  };

  const submitOrder = async (options?: { allowMissingDetailAddress?: boolean; purchaseConsentAccepted?: boolean }) => {
    // 연타/중복 제출 차단: 이미 처리 중이면 즉시 무시 (ref는 즉시 반영되어 state보다 안전)
    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    setSubmitting(true);
    const submitShippingContext = combineShippingContextRef.current;
    const assertSubmitShippingContext = () => {
      if (submitShippingContext !== combineShippingContextRef.current) {
        throw new Error("배송비 확인 중 주문 정보가 변경되었습니다. 다시 시도해 주세요.");
      }
    };

    try {
      const blockCheck = await refreshCustomerBlockStatus(customerPhone);

      if (blockCheck.blocked) {
        return; // (입금확인 모달은 2026-07-06 제거된 죽은 코드 — 닫을 것 없음)
      }

      if (!validate(options)) return;

      if (!hasPrivacyConsent && privacyConsentChecked && typeof window !== "undefined") {
        window.localStorage.setItem(PRIVACY_CONSENT_STORAGE_KEY, PRIVACY_CONSENT_VERSION);
        setHasPrivacyConsent(true);
      }

      const cleanPhone = normalizePhone(customerPhone);
      // 운영자 테스트 계정이라도 "테스트 주문" 체크를 풀었으면 실제 주문으로 접수한다.
      //   (일반 손님은 rawOperatorTestOrderFlags.isTestOrder 가 항상 false → 아래 분기와 무관)
      // [2026-11-13] 두 확인은 서로 무관한 읽기라 같이 보냄(기다리는 시간만 줄임 — 값·판정 그대로).
      const [rawOperatorTestOrderFlags, paidShippingGroupsBeforeSubmit] = await Promise.all([
        getOperatorTestOrderFlags(cleanPhone),
        checkAlreadyPaidShippingGroups(cleanPhone),
      ]);
      const operatorTestOrderFlags =
        rawOperatorTestOrderFlags.isTestOrder && !adminTestOrderMode
          ? EMPTY_OPERATOR_TEST_ORDER_FLAGS
          : rawOperatorTestOrderFlags;
      const submitShippingRequestId = combineShippingRequestRef.current;
      const paidShippingBeforeSubmit = anyPaidShippingGroup(paidShippingGroupsBeforeSubmit);
      const validItems = items.filter(
        (item) =>
          item.product_name.trim() ||
          item.color.trim() ||
          item.size.trim() ||
          item.product_price.trim()
      );
      const appliedShippingFeeBreakdown = calculateShippingFeeBreakdown(validItems, paidShippingGroupsBeforeSubmit);
      const appliedShippingFee = appliedShippingFeeBreakdown.totalShippingFee;
      // [2026-12-08] 앞 주문서 배송비 돌려받기 — 제출 직전 배송비 기준으로 다시 고른다(서버가 같은 규칙으로 다시 확인)
      const submitShipCredit = subscribeWaiverOn && shipCreditAmount > 0
        ? shipCreditPlanFor(validItems, paidShippingGroupsBeforeSubmit, shipCreditAmount)
        : { index: -1, applied: 0 };
      const appliedCardExtra =
        paymentMethod === "카드결제"
          ? Math.round((productAmount + appliedShippingFee - submitShipCredit.applied) * (cardRateForCustomer / 100))
          : 0;
      const appliedTotalAmount = productAmount + appliedShippingFee - submitShipCredit.applied + appliedCardExtra;
      const markCombineSettings = resolveCurrentCombineShippingSettings(verifiedCombineShippingSettingsRef.current);

      assertSubmitShippingContext();
      await saveCustomer();

      // 멱등성: 재시도 시 같은 키를 재사용한다. 성공한 뒤에만(아래 성공 분기) 새 키로 비운다.
      if (!pendingOrderKeyRef.current) {
        pendingOrderKeyRef.current = {
          groupId: crypto.randomUUID(),
          lookupCode: `RURU-${Date.now().toString(36).toUpperCase()}`,
        };
      }
      const groupId = pendingOrderKeyRef.current.groupId;
      const lookupCode = pendingOrderKeyRef.current.lookupCode;
      const broadcastName =
        broadcast?.broadcast_public_title ||
        broadcast?.public_title ||
        "현재 방송";

      // [2026-10-22] 줄마다 배송비 — 갈래(일반·업체1·업체2)마다 첫 «배송비 대상» 줄에만. 합 = appliedShippingFee(lib/shippingGroups)
      const chargeableValidItems = new Set(getChargeableShippingItems(validItems));
      const rowShippingFees = assignRowShippingFees(
        validItems.map((item) => ({ group: shippingGroupOf(item), chargeable: chargeableValidItems.has(item) })),
        paidShippingGroupsBeforeSubmit,
        shippingFeeOfGroup,
      );

      const orderRows = validItems.map((item, rowIndex) => {
        const qty = toNumber(item.qty);
        const price = toNumber(item.product_price);
        const itemTotal = price * qty;
        const rowShippingFee = rowIndex === submitShipCredit.index && submitShipCredit.applied > 0
          ? -submitShipCredit.applied
          : rowShippingFees[rowIndex] || 0;
        const rowCardExtra =
          paymentMethod === "카드결제"
            ? Math.round((itemTotal + rowShippingFee) * (cardRateForCustomer / 100))
            : 0;

        return {
          order_group_id: groupId,
          // Only claims the single promotion when shipping was ACTUALLY discounted.
          ruru_subscribe_waiver_requested: subscribeWaivedAmount > 0 || submitShipCredit.applied > 0,
          // [2026-12-08] 앞 주문서 배송비 돌려받기 금액(서버가 다시 계산해 같을 때만 받음)
          ruru_subscribe_ship_credit: submitShipCredit.applied,
          order_lookup_code: lookupCode,

          broadcast_id: broadcast?.id || null,
          broadcast_name: broadcastName,
          broadcast_public_title: broadcastName,
          broadcast_admin_subtitle:
            broadcast?.broadcast_admin_subtitle ||
            broadcast?.admin_subtitle ||
            "",

          youtube_nickname: youtubeNickname.trim(),
          customer_name: customerName.trim(),
          customer_phone: cleanPhone,
          phone: cleanPhone,

          zipcode: zipcode.trim(),
          address: address.trim(),
          detail_address: detailAddress.trim(),
          request_memo: requestMemo.trim(),

          product_id: item.product_id ? item.product_id : null,
          product_name: item.product_name.trim(),
          color: String(item.color || "").trim(),
          size: String(item.size || "").trim(),
          qty,
          product_price: price,
          shipping_fee: rowShippingFee,
          total_price: itemTotal + rowShippingFee + rowCardExtra,

          adjusted_product_price: itemTotal,
          adjusted_shipping_fee: rowShippingFee,
          adjusted_total_price: itemTotal + rowShippingFee + rowCardExtra,

          payment_method: paymentMethod,
          vat_amount: rowCardExtra,
          customer_card_extra_rate_applied: paymentMethod === "카드결제" ? cardRateForCustomer : 0,
          actual_card_fee_rate_applied: paymentMethod === "카드결제" ? actualCardFeeRate : 0,

          order_status: "주문완료",
          admin_status: "관리자 확인 전",
          order_manage_status: "주문확인전",
          shipping_status: "합배송중",

          is_test_order: operatorTestOrderFlags.isTestOrder,
          test_order_reason: operatorTestOrderFlags.isTestOrder ? operatorTestOrderFlags.testOrderReason : null,
          operator_test_phone: operatorTestOrderFlags.isTestOrder ? operatorTestOrderFlags.operatorTestPhone : null,
          exclude_from_settlement: operatorTestOrderFlags.excludeFromSettlement,
          exclude_from_payment_match: operatorTestOrderFlags.excludeFromPaymentMatch,
          exclude_from_shipping: operatorTestOrderFlags.excludeFromShipping,
          exclude_from_picking: operatorTestOrderFlags.excludeFromPicking,

          memo: itemLabel(item),
          special_note: requestMemo.trim(),
        };
      });

      const requestedPointUseAmount = toNumber(pointUseInput);
      const appliedPointUseAmount =
        customerPointBalance >= 1000
          ? Math.min(requestedPointUseAmount, customerPointBalance, appliedTotalAmount)
          : 0;

      assertSubmitShippingContext();
      pendingOrderKeyRef.current.cartItems = orderRows
        .map((row) => buildCartHoldSnapshotItem(row))
        .filter((item) => Boolean(item.productId));
      const orderSubmitResponse = await fetch("/api/customer-orders/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({
          orderRows,
          point_use_amount: appliedPointUseAmount,
          customer_phone: cleanPhone,
          youtube_nickname: youtubeNickname.trim(),
          customer_name: customerName.trim(),
          // [2026-08-11 담기 선착순] 본인 선점 식별용 — 서버가 "남의 선점 못 뺏기" 검증·제출 후 선점 해제에 사용
          cart_session_key: getCartSessionKey(),
          recipient_name: recipientName.trim() || customerName.trim(),
          recipient_phone: onlyNumber(recipientPhone) || cleanPhone,
          // 안 바뀌는 카카오 정체성 — 주문에 찍어두면 전화/이름 수정돼도 고객 조회가 안 깨짐
          // (주문 RPC 무관, 제출 직후 order_group_id로만 별도 UPDATE).
          kakao_id:
            typeof window !== "undefined"
              ? (localStorage.getItem("ruru_kakao_id") || "").trim()
              : "",
          purchase_consent_accepted: options?.purchaseConsentAccepted === true,
        }),
      });

      const orderSubmitPayload = await orderSubmitResponse.json().catch(() => null);

      if (!orderSubmitResponse.ok || !orderSubmitPayload?.ok) {
        // A definite rejection ends this UI-only preservation. Keep the same
        // group key: an error must never automatically create another order.
        if (orderSubmitPayload?.ok === false && orderSubmitResponse.status < 500 && pendingOrderKeyRef.current) {
          pendingOrderKeyRef.current.cartItems = [];
        }
        throw new Error(orderSubmitPayload?.message || "주문 저장 실패");
      }
      const assignedBank = parseOrderBankRoutingResult(orderSubmitPayload);
      const savedSubmitAmounts = readOrderSubmitAmounts(orderSubmitPayload, {
        productAmount, shippingFee: appliedShippingFee, cardExtra: appliedCardExtra,
        totalAmount: appliedTotalAmount, customerCardRate: cardRateForCustomer,
      });

      // 제출 성공(서버가 신규 저장 또는 멱등 중복감지로 기존 주문을 반환) → 다음 주문은 새 키 사용
      pendingOrderKeyRef.current = null;
      if (subscribeWaivedAmount > 0) {
        setSubscribeAvailable(false);
        setSubscribeStatusReload((v) => v + 1);
      }

      const savedPointUsedAmount = toNumber(orderSubmitPayload?.point_used_amount);
      const savedPointOriginalAmount = orderSubmitPayload?.point_original_amount == null
        ? savedSubmitAmounts.totalAmount : toNumber(orderSubmitPayload.point_original_amount);
      const savedFinalAmount = Math.max(0, savedPointOriginalAmount - savedPointUsedAmount);

      if (orderSubmitPayload.duplicate === true) {
        // The first request already used these points. The balance may have
        // refreshed while its response was lost, so read it instead of subtracting again.
        setCustomerPointReload((value) => value + 1);
      } else if (savedPointUsedAmount > 0) {
        setCustomerPointBalance((current) => Math.max(0, Number(current || 0) - savedPointUsedAmount));
      }

      setDone({
        nickname: youtubeNickname.trim(),
        name: customerName.trim(),
        recipientName: recipientName.trim() || customerName.trim(),
        recipientPhone: formatPhone(recipientPhone.trim() || customerPhone),
        shippingAddress: [address.trim(), detailAddress.trim()].filter(Boolean).join(" "),
        paymentMethod: paymentMethod === "카드결제" ? "카드결제" : "무통장입금",
        items: validItems,
        totalQty,
        productAmount: savedSubmitAmounts.productAmount,
        shippingFee: savedSubmitAmounts.shippingFee,
        cardExtra: savedSubmitAmounts.cardExtra,
        customerCardRate: savedSubmitAmounts.customerCardRate,
        totalAmount: savedSubmitAmounts.totalAmount,
        pointUsedAmount: savedPointUsedAmount,
        finalAmount: savedFinalAmount,
        bankAccount: assignedBank.bankAccount,
      });
      setHistoricalPaymentBankAccount(null);
      setCartBankAccountOverride(null);

      setPaymentGuideOpen(true);
      setOrderSheetOpen(false);
      setPresenceActivity("submitted"); // [2026-11-09] 관리자 「지금 접속」 표시용(신호만 — 주문 저장과 무관)

      clearOrderDraftData();

      setItems([{ ...emptyItem }]);
      setRequestMemo("");
      setPaymentMethod("");
      setPointUseInput("");
      setPin("");

      // [2026-11-22] 같은 회차 합배송 기준은 '배송비 납부 여부'가 아니라
      // '같은 주소로 제출 완료한 유효 상품 주문'이다. 구독 인증으로 첫 주문이
      // 0원이었더라도 이후 같은 기간/주소/배송 갈래의 주문에 합배송을 적용한다.
      // 0원 무료나눔·배송비 비대상 상품은 합배송 출발점으로 보지 않는다.
      const newlyCombinedShippingGroups = new Set(
        getChargeableShippingItems(validItems).map((item) => shippingGroupOf(item)),
      );
      const nextPaidShippingGroupsAfterSubmit: PaidShippingGroups = {
        normal: paidShippingGroupsBeforeSubmit.normal || newlyCombinedShippingGroups.has("normal"),
        vendor: paidShippingGroupsBeforeSubmit.vendor || newlyCombinedShippingGroups.has("vendor"),
        vendor2: paidShippingGroupsBeforeSubmit.vendor2 || newlyCombinedShippingGroups.has("vendor2"),
        overseas: paidShippingGroupsBeforeSubmit.overseas || newlyCombinedShippingGroups.has("overseas"),
      };

      if (appliedShippingFeeBreakdown.totalShippingFee > 0) {
        markPaidShippingInThisBrowser(cleanPhone, markCombineSettings);
      }

      // 제출 응답 대기 중 새 고객/배송지 조회가 끝났다면 그 최신 판정을 덮지 않는다.
      if (submitShippingContext === combineShippingContextRef.current &&
          submitShippingRequestId === combineShippingRequestRef.current) {
        setPaidShippingGroups(nextPaidShippingGroupsAfterSubmit);
        setAlreadyPaidShipping(anyPaidShippingGroup(nextPaidShippingGroupsAfterSubmit));
      }

      setIsEditingCustomerInfo(false);
      setIsCustomerInfoOpen(false);

      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error: any) {
      const message = String(error?.message || "주문 저장 실패");
      if (message.includes(ORDER_PURCHASE_CONSENT_REQUIRED_MESSAGE)) {
        try {
          const decision = await loadLatestPurchaseConsentDecision();
          if (decision.required) {
            setPurchaseConsentConfig(decision.config);
            setPendingPurchaseConsentSubmit({ allowMissingDetailAddress: options?.allowMissingDetailAddress });
            setPurchaseConsentOpen(true);
            showCustomerNotice("구매 동의 내용을 확인한 뒤 다시 제출해 주세요.", "warning");
            return;
          }
        } catch (refreshError) {
          console.warn("구매동의 재확인 실패:", refreshError);
        }
      }
      showCustomerNotice("주문서 제출 오류: " + message);
      // 재시도를 위해 pendingOrderKeyRef는 비우지 않는다(같은 키 재사용 → 서버가 멱등 처리).
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const submitOrderWithoutDetailAddress = async () => {
    setMissingDetailAddressConfirmOpen(false);
    await handleSubmitOrderClick({ allowMissingDetailAddress: true });
  };

  // [2026-10-24] 기록된 계좌가 지금 입금받는 계좌가 아니면(예: 새마을 — 사장님 「이제 입금 못 받아」) 지금 안내 계좌로. 표시·복사 전용.
  const recordedPaymentBank = historicalPaymentBankAccount || done?.bankAccount || null;
  const activePaymentBankAccount: OrderBankAccountSnapshot =
    recordedPaymentBank && isAcceptedBankAccount(recordedPaymentBank, guideBank?.accepted) ? recordedPaymentBank : {
    id: GUIDE_BANK.id,
    bankName: BANK_NAME,
    bankAccount: BANK_ACCOUNT,
    bankHolder: BANK_HOLDER,
  };

  const copyBankAccount = async () => {
    try {
      await navigator.clipboard.writeText(activePaymentBankAccount.bankAccount);
      setCopyDone(true);
      setTimeout(() => setCopyDone(false), 1800);
    } catch {
      showCustomerNotice(activePaymentBankAccount.bankAccount);
    }
  };

  const copyDepositNickname = async () => {
    const nickname = String(done?.nickname || youtubeNickname || customerName || "").trim();

    if (!nickname) {
      showCustomerNotice("복사할 닉네임이 없습니다.");
      return;
    }

    try {
      await navigator.clipboard.writeText(nickname);
      setNicknameCopyDone(true);
      setTimeout(() => setNicknameCopyDone(false), 1800);
    } catch {
      showCustomerNotice(nickname);
    }
  };

  const openCustomerInfoEditBottomSheet = (screen: "info" | "shipping_list" | "shipping_form" = "info") => {
    setCustomerInfoEditSnapshot({
      youtubeNickname,
      customerName,
      customerPhone,
      address,
      detailAddress,
    });
    setCustomerInfoEditInitialScreen(screen);
    setCustomerInfoEditSheetOpen(true);
  };

  const closeCustomerInfoEditBottomSheet = () => {
    if (customerInfoEditSnapshot) {
      setYoutubeNickname(customerInfoEditSnapshot.youtubeNickname);
      setCustomerName(customerInfoEditSnapshot.customerName);
      setCustomerPhone(customerInfoEditSnapshot.customerPhone);
      // 주소(address/detailAddress/zipcode)는 배송지 시트에서 확정된 현재 값을 유지한다.
      // (배송지 변경은 저장된 동작이므로 취소가 옛 주소로 되돌리면 안 됨.) 닉네임/이름/전화만 복원.
    }

    setYoutubeNicknameError("");
    setCustomerInfoEditSheetOpen(false);
    setCustomerInfoEditSnapshot(null);
  };

  // [2026-08-31 사장님 지시] 남남 닉네임 재확인 — 같은 닉네임을 서로 다른 두 사람이 쓰던 회원은
  //   재로그인 때 자동 통과 없이 유튜브 닉네임을 직접 확인·저장해야 한다(중복이면 저장 불가).
  //   깃발은 로그인 때 서버(customers.nickname_reconfirm)에서 내려와 localStorage 에 담긴다.
  // [2026-11-29 사장님 04:52] 처음 가입한 손님(로그인 동기화가 새 회원으로 만든 경우)은 불러온 배송 정보를
  //   한 번 직접 확인해야 쇼핑으로 들어간다. 깃발은 로그인 때 그 카카오 계정 번호로 남김(화면 표시 깃발만).
  const [firstInfoConfirm, setFirstInfoConfirm] = useState(false);
  useEffect(() => {
    if (!hasSavedInfo) return;
    try {
      const flag = String(localStorage.getItem("ruru_first_info_confirm") || "").trim();
      const kid = String(localStorage.getItem("ruru_kakao_id") || "").trim();
      setFirstInfoConfirm(Boolean(flag && kid && flag === kid));
    } catch { /* 무시 */ }
  }, [hasSavedInfo]);
  const confirmFirstInfo = () => {
    try { localStorage.removeItem("ruru_first_info_confirm"); } catch { /* 무시 */ }
    setFirstInfoConfirm(false);
    // [2026-12-05 셀빗 참고] 가입 확인 바로 뒤 — 아직 방송 알림을 안 받는 손님에게 기존 방송 알림 창을 한 번 연다(닫으면 다시 안 물음 · 저장은 기존 함수).
    if (!liveAlertOptin) {
      try {
        if (localStorage.getItem("ruru_signup_alert_asked") !== "1") { localStorage.setItem("ruru_signup_alert_asked", "1"); window.setTimeout(() => setAlertSheetOpen(true), 350); }
      } catch { /* 저장소 못 쓰면 묻지 않음 */ }
    }
  };

  const nicknameReconfirmRequired = () => {
    try { return localStorage.getItem("ruru_nickname_reconfirm") === "1"; } catch { return false; }
  };
  useEffect(() => {
    if (!hasSavedInfo) return;
    if (!nicknameReconfirmRequired()) return;
    if (customerInfoEditSheetOpen || isEditingCustomerInfo) return;
    openCustomerInfoEditBottomSheet("info");
    showCustomerNotice("본인 확인을 위해 유튜브 닉네임(@핸들명)을 다시 확인해 주세요.\n\n방송 채팅에서 쓰시는 유튜브 닉네임(@핸들명)과 똑같이 입력하고 저장을 눌러주세요.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedInfo]);

  // [㊾] 주문조회·공지 화면 아래 메뉴의 「문의」「내정보」 → /order?open=inquiry|me 로 와서 그 창을 연다(표시·이동만).
  //   내정보 창(openCustomerInfoEditBottomSheet)은 열 때 지금 닉네임·이름·전화를 «되돌리기용»으로 찍어 두고
  //   닫으면 그 값으로 되돌린다 → 손님 정보가 아직 안 불러와진 상태에서 열면 빈 값이 찍혀 닫을 때 지워질 수 있다.
  //   그래서 위 닉네임 재확인과 같이 hasSavedInfo(손님 정보 불러오기 끝) 뒤에, ref 로 한 번만 연다.
  const openParamHandledRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined" || openParamHandledRef.current || !hasSavedInfo) return;
    const p = new URLSearchParams(window.location.search);
    const o = p.get("open");
    if (o !== "inquiry" && o !== "me") return;
    openParamHandledRef.current = true;
    if (o === "inquiry") setInquirySheetOpen(true); else openCustomerInfoEditBottomSheet();
    p.delete("open");
    const q = p.toString();
    window.history.replaceState(null, "", window.location.pathname + (q ? `?${q}` : ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedInfo]);

  const ruruOrderLookupWon = (value: unknown) => {
    const amount = Number(value || 0);
    if (!Number.isFinite(amount)) return "0원";
    return `${amount.toLocaleString()}원`;
  };

  const ruruOrderLookupDateText = (value: unknown) => {
    if (!value) return "-";

    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return "-";

    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const weekday = ["일", "월", "화", "수", "목", "금", "토"][date.getDay()];
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");

    return `${year}년 ${month}월 ${day}일 (${weekday}) ${hour}:${minute}`;
  };

  const ruruOrderLookupText = (value: unknown) => String(value || "").trim();

  // 고객 표시용 상태: filterKey(필터 카테고리 4종)와 displayText(배지 6종, 이모지 포함)를 함께 반환.
  // ⚠️ 관리자 페이지 용어/로직과 무관. 고객 주문조회 표시 전용.
  // [㊲ 2026-10-19] 판정은 lib/customerOrderStatusView.orderLookupStatusView 로 옮김(규칙 그대로).
  //   필터 이름만 /myorder 와 같게(입금대기·입금확인), 배지는 이모지 없이 /myorder 와 같은 글자(환불은 「환불완료」/「부분환불」).
  const ruruOrderLookupStatus = (
    order: any,
  ): { filterKey: CustomerOrderLookupFilter; displayText: string } => orderLookupStatusView(order);

  const ruruOrderLookupProductName = (order: any) =>
    ruruOrderLookupText(order?.product_name) ||
    ruruOrderLookupText(order?.representative_product_name) ||
    ruruOrderLookupText(order?.item_name) ||
    ruruOrderLookupText(order?.title) ||
    "주문상품";

  const ruruOrderLookupOptionText = (order: any) =>
    [order?.color, order?.size, order?.option, order?.product_option]
      .map(cleanCustomerOptionValue) // [㊲] 「없음」 류는 안 보이게(/myorder 와 같은 규칙)
      .filter(Boolean)
      .join(" / ");

  const ruruOrderLookupQuantityText = (order: any) => {
    const quantity = Number(order?.qty ?? order?.quantity ?? order?.count ?? 0);
    return Number.isFinite(quantity) && quantity > 0 ? `${quantity}개` : "";
  };

  const ruruOrderLookupOrderCode = (order: any) => {
    const ruruCode =
      ruruOrderLookupText(order?.order_lookup_code) ||
      ruruOrderLookupText(order?.order_code) ||
      ruruOrderLookupText(order?.customer_order_code) ||
      ruruOrderLookupText(order?.customer_order_number) ||
      ruruOrderLookupText(order?.public_order_code) ||
      ruruOrderLookupText(order?.public_order_number) ||
      ruruOrderLookupText(order?.order_number) ||
      ruruOrderLookupText(order?.order_no) ||
      ruruOrderLookupText(order?.code);

    if (ruruCode) return ruruCode.startsWith("RURU-") ? ruruCode : `RURU-${ruruCode}`;

    const shortCode = ruruOrderLookupText(order?.short_code);
    if (shortCode) return shortCode.startsWith("RURU-") ? shortCode : `RURU-${shortCode}`;

    const rawIdForRuruFallbackOnly = ruruOrderLookupText(order?.id);
    const createdAt = ruruOrderLookupText(order?.created_at);

    if (!rawIdForRuruFallbackOnly) return "-";

    const cleanId = rawIdForRuruFallbackOnly.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
    const tail = cleanId.slice(-6).padStart(6, "0");

    if (!createdAt) return `RURU-${tail}`;

    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime())) return `RURU-${tail}`;

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `RURU-${month}${day}-${tail}`;
  };

  const loadOrderLookupOrders = async () => {
    const savedPhone =
      typeof window !== "undefined" ? localStorage.getItem("ruru_customer_phone") || "" : "";
    const cleanPhone = normalizeOrderPhone(String(customerPhone || savedPhone || ""));

    setOrderLookupOpen(true);
    setOrderLookupLoading(true);
    setOrderLookupPage(1);
    setOrderLookupVisibleCount(10);

    if (!cleanPhone) {
      setOrderLookupOrders([]);
      setOrderLookupLoading(false);
      showCustomerNotice("전화번호 저장 후 주문조회가 가능합니다.", "error");
      return;
    }

    // [2026-08-29] 이 시트가 /myorder 와 다른 규칙을 쓰고 있어서 같은 손님인데 화면마다 결과가 달랐다.
    //   ① 조회 기간 7일 → CUSTOMER_ORDER_LOOKUP_DAYS
    //   ② 전화번호만 보던 것을 카카오 계정(kakao_id) 우선 + 전화번호 폴백으로 통일
    //      (제출 API의 설계 원칙: "고객 식별 = 카카오 계정, 전화번호는 폴백")
    //      번호가 바뀐 손님의 과거 주문이 통째로 사라지던 문제를 막는다.
    //   조회(읽기) 전용 — orders 를 쓰지 않는다.
    const rawKakaoIdForLookup =
      typeof window !== "undefined" ? (localStorage.getItem("ruru_kakao_id") || "").trim() : "";
    const lookupOrFilter = buildOrderLookupOrFilter(rawKakaoIdForLookup, cleanPhone);

    let lookupQuery = supabase
      .from("orders")
      .select("*")
      .gte("created_at", customerOrderLookupSinceIso());
    lookupQuery = lookupOrFilter
      ? lookupQuery.or(lookupOrFilter)
      : lookupQuery.in("customer_phone", orderLookupPhoneValues(cleanPhone));

    const { data, error } = await lookupQuery
      .order("created_at", { ascending: false })
      .limit(CUSTOMER_ORDER_LOOKUP_LIMIT);

    if (error) {
      setOrderLookupOrders([]);
      setOrderLookupLoading(false);
      showCustomerNotice("주문조회 오류: " + error.message, "error");
      return;
    }

    setOrderLookupOrders(await applyCustomerOrderVisibleWindow(supabase, data || [])); // [㊿] 14일(해외배송 주문서 30일)만 보이게
    setOrderLookupLoading(false);
  };

  const openOrderLookupBottomSheet = () => {
    setOrderLookupFilter("전체");
    setOrderLookupPage(1);
    loadOrderLookupOrders();
  };

  const ruruOrderLookupPaymentMethod = (order: any) => {
    const m = ruruOrderLookupText(order?.payment_method);
    if (/카드/.test(m)) return "카드결제";
    if (/무통장|계좌|이체|입금/.test(m)) return "무통장입금";
    return m || "무통장입금";
  };

  // 같은 order_group_id 끼리 묶어 주문서 단위 그룹으로 만든다. (orders는 created_at desc → 그룹도 최신순)
  const orderLookupGroups: CustomerOrderLookupGroup[] = (() => {
    const map = new Map<string, any[]>();
    for (const order of orderLookupOrders) {
      const key =
        ruruOrderLookupText(order?.order_group_id) ||
        ruruOrderLookupText(order?.id) ||
        `${order?.created_at || ""}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(order);
    }

    return Array.from(map.entries()).map(([key, rows]) => {
      const head = rows[0];
      const status = ruruOrderLookupStatus(head);
      const groupBank = resolveOrderGroupBankAccount(rows, {
        id: GUIDE_BANK.id,
        bankName: BANK_NAME,
        bankAccount: BANK_ACCOUNT,
        bankHolder: BANK_HOLDER,
      });
      if (groupBank.status === "conflict") {
        console.error("주문 그룹 입금계좌 스냅샷 충돌", { orderGroupId: key });
      }
      // 상품금액(배송비·카드수수료 제외) = product_price × qty (adjusted_product_price 우선)
      const rowProductAmount = (o: any) =>
        Number(o?.adjusted_product_price ?? Number(o?.product_price ?? 0) * Number(o?.qty ?? o?.quantity ?? 1));
      // 실배송비 / 카드수수료 / 결제금액(전부 포함)
      const rowShippingFee = (o: any) => Number(o?.adjusted_shipping_fee ?? o?.shipping_fee ?? 0);
      const rowCardExtra = (o: any) => Number(o?.vat_amount ?? 0);
      // [2026-07-18 표시 추가] 포인트 사용액 — 상품금액과 결제금액이 왜 다른지 고객에게 보여주기 위함(읽기 전용)
      const rowPointUsed = (o: any) => Number(o?.point_used_amount ?? 0);
      const rowTotalAmount = (o: any) =>
        Number(o?.final_amount ?? o?.adjusted_total_price ?? o?.total_price ?? o?.product_price ?? 0);

      const sumBy = (fn: (o: any) => number) =>
        rows.reduce((sum, o) => {
          const v = fn(o);
          return sum + (Number.isFinite(v) ? v : 0);
        }, 0);

      const productSubtotal = sumBy(rowProductAmount);
      const shippingTotal = sumBy(rowShippingFee);
      const cardExtraTotal = sumBy(rowCardExtra);
      const pointUsedTotal = sumBy(rowPointUsed);
      const total = sumBy(rowTotalAmount);

      return {
        id: key,
        orderCode: ruruOrderLookupOrderCode(head),
        dateText: ruruOrderLookupDateText(head?.created_at),
        statusLabel: status.filterKey,
        statusDisplayText: status.displayText,
        deliveryLabel: "확인 중",
        paymentMethodLabel: ruruOrderLookupPaymentMethod(head),
        bankAccountStatus: groupBank.status,
        bankAccount: groupBank.bankAccount,
        // [송장 표시] 그룹 내 첫 송장 등록 행 기준 (읽기 전용)
        trackingNumber: (() => { const r = rows.find((o: any) => String(o?.tracking_number || "").trim()); return r ? String((r as any).tracking_number).trim() : ""; })(),
        trackingCompany: (() => { const r = rows.find((o: any) => String(o?.tracking_number || "").trim()); return r ? String((r as any).tracking_company || "").trim() : ""; })(),
        productAmountText: ruruOrderLookupWon(productSubtotal),
        // [2026-12-08] 앞 주문서 배송비를 돌려받은 주문서는 배송비 칸이 −금액 → 「무료 (앞 배송비 −N원)」
        shippingFeeText: shippingTotal > 0 ? ruruOrderLookupWon(shippingTotal) : shippingTotal < 0 ? `무료 (앞 주문 배송비 −${ruruOrderLookupWon(-shippingTotal)})` : "무료",
        cardExtraText: cardExtraTotal > 0 ? ruruOrderLookupWon(cardExtraTotal) : "",
        pointUsedText: pointUsedTotal > 0 ? `-${ruruOrderLookupWon(pointUsedTotal)}` : "",
        totalAmountText: ruruOrderLookupWon(total),
        products: rows.map((o) => ({
          name: ruruOrderLookupProductName(o),
          optionText: ruruOrderLookupOptionText(o),
          quantityText: ruruOrderLookupQuantityText(o),
          amountText: ruruOrderLookupWon(rowProductAmount(o)),
        })),
      };
    });
  })();

  const orderLookupFilteredGroups =
    orderLookupFilter === "전체"
      ? orderLookupGroups
      : orderLookupGroups.filter((g) => customerFilterMatches(g.statusLabel, orderLookupFilter));

  const orderLookupVisibleGroups = orderLookupFilteredGroups.slice(0, orderLookupVisibleCount);
  const orderLookupHasMore = orderLookupVisibleCount < orderLookupFilteredGroups.length;

  const buttonBase = "transition-all duration-150 active:scale-[0.97]";


  const loadLatestPurchaseConsentDecision = async () => {
    const orderRows = items
      .filter((item) => item.product_name.trim())
      .map((item) => ({ product_id: item.product_id }));
    const productIds = Array.from(new Set(
      orderRows.map((row) => String(row.product_id || "").trim()).filter((id) => /^\d+$/.test(id)),
    ));

    const [settingsResult, productsResult] = await Promise.all([
      supabase.from("settings").select("key,value").in("key", [...ORDER_PURCHASE_CONSENT_KEYS]),
      productIds.length > 0
        ? supabase.from("products").select("id,badge_type,badge_types").in("id", productIds.map(Number))
        : Promise.resolve({ data: [], error: null }),
    ]);

    const latestConfig = settingsResult.error
      ? purchaseConsentConfig
      : parseOrderPurchaseConsentSettings(settingsResult.data || []);
    setPurchaseConsentConfig(latestConfig);

    const catalog = new Map<string, BroadcastProduct>();
    for (const product of [...broadcastProducts, ...groupBuyQuickProductsFromCatalog]) {
      catalog.set(String(product.id), product);
    }
    if (!productsResult.error) {
      for (const product of productsResult.data || []) {
        catalog.set(String(product.id), product as BroadcastProduct);
      }
    }

    return {
      config: latestConfig,
      required: orderNeedsPurchaseConsent(latestConfig.mode, orderRows, catalog),
    };
  };

  // 기존 주문 검증을 모두 통과한 뒤, 실제 저장 직전에 최신 구매동의 설정과 상품 배지를 확인한다.
  const handleSubmitOrderClick = async (options?: { allowMissingDetailAddress?: boolean }) => {
    if (purchaseConsentDecisionRef.current || submitting) return;
    if (!validate(options)) return;
    if (!finalSubmitReady) {
      showCustomerNotice("제출 버튼 바로 위 체크칸을 한 번 눌러 주세요.", "warning");
      return;
    }
    // [2026-09-04 사장님 승인 · 선물 배송지 가드] 지난번 선물 주소가 남아 내 주문이 남의 집으로 가는 사고 방지.
    //   받는 분 이름이 주문자와 다르면 제출 전 딱 한 번 확인 — 표시 전용, 어떤 데이터도 안 바꾼다.
    //   확인창이 어떤 이유로든 실패하면 기존 흐름 그대로 제출(fail-open) — 주문을 막는 일은 없다.
    try {
      const giftRecipient = recipientName.trim();
      const ordererName = customerName.trim();
      if (giftRecipient && ordererName && giftRecipient.replace(/\s+/g, "") !== ordererName.replace(/\s+/g, "")) {
        const giftAddress = [address.trim(), detailAddress.trim()].filter(Boolean).join(" ");
        const proceed = await askGiftConfirm({ recipient: giftRecipient, phone: recipientPhone.trim() ? formatPhone(recipientPhone) : "", address: giftAddress });
        if (!proceed) {
          openCustomerInfoEditBottomSheet("shipping_list");
          return;
        }
      }
    } catch { /* 확인창 실패 → 기존 흐름 그대로 */ }

    // [2026-12-13 사장님] 이미 낸 주문서와 같은 상품·옵션이면 제출하지 않고 주문내역에서 그 주문서를 가리킨다.
    //   「똑같은 걸 하나 더 살게요」→「네, 하나 더」를 누른 경우만 dupSkipRef 로 이 확인을 한 번 건너뛴다.
    if (dupSkipRef.current) {
      dupSkipRef.current = false;
    } else {
      const dup = await findSubmittedDuplicate();
      if (dup) {
        setDupGuide(dup);
        setOrderLookupFilter("전체");
        void loadOrderLookupOrders();
        return;
      }
    }

    purchaseConsentDecisionRef.current = true;
    setCheckingPurchaseConsent(true);
    try {
      const decision = await loadLatestPurchaseConsentDecision();
      if (decision.required) {
        setPurchaseConsentConfig(decision.config);
        setPendingPurchaseConsentSubmit(options || {});
        setPurchaseConsentOpen(true);
        return;
      }
      void submitOrder({ ...options, purchaseConsentAccepted: false });
    } catch (error) {
      console.warn("구매동의 설정 확인 실패:", error);
      showCustomerNotice("구매 동의 설정을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.", "warning");
    } finally {
      purchaseConsentDecisionRef.current = false;
      setCheckingPurchaseConsent(false);
    }
  };

  const cancelPurchaseConsent = () => {
    if (submitting) return;
    setPurchaseConsentOpen(false);
    setPendingPurchaseConsentSubmit(null);
  };

  const confirmPurchaseConsent = () => {
    if (submitting) return;
    const options = pendingPurchaseConsentSubmit || {};
    setPurchaseConsentOpen(false);
    setPendingPurchaseConsentSubmit(null);
    void submitOrder({ ...options, purchaseConsentAccepted: true });
  };

  const selectedItemEntries = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.product_name.trim());

  const getRecordText = (record: Record<string, unknown> | undefined, keys: string[]) => {
    if (!record) return "";

    for (const key of keys) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }

    return "";
  };

  const findSourceProductForItem = (item: OrderItem) => {
    const itemRecord = item as unknown as Record<string, unknown>;
    const itemProductId = getRecordText(itemRecord, ["product_id", "productId", "id"]);
    const itemProductName = item.product_name.trim();

    const sourceProducts = [
      ...quickGroupBuyProducts,
      ...broadcastProducts,
      ...groupBuyQuickProductsFromCatalog,
    ] as unknown[];

    return sourceProducts.find((source) => {
      if (!source || typeof source !== "object") return false;

      const sourceRecord = source as Record<string, unknown>;
      const sourceProductId = getRecordText(sourceRecord, ["id", "product_id", "productId"]);
      const sourceProductName = getRecordText(sourceRecord, ["product_name", "name", "title"]);

      if (itemProductId && sourceProductId && itemProductId === sourceProductId) return true;
      if (itemProductName && sourceProductName && itemProductName === sourceProductName) return true;

      return false;
    }) as Record<string, unknown> | undefined;
  };

  const getImageUrlFromRecord = (record: Record<string, unknown> | undefined) => {
    if (!record) return "";

    const directImageUrl = getRecordText(record, [
      "image_url",
      "main_image_url",
      "thumbnail_url",
      "product_image_url",
      "imageUrl",
      "image",
      "thumbnail",
      "photo_url",
      "photo",
    ]);

    if (directImageUrl) return directImageUrl;

    const dynamicImageKey = Object.keys(record).find((key) => {
      const lowerKey = key.toLowerCase();
      const value = record[key];

      return (
        typeof value === "string" &&
        value.trim().length > 0 &&
        (lowerKey.includes("image") || lowerKey.includes("thumb") || lowerKey.includes("photo")) &&
        (value.startsWith("http") || value.startsWith("/") || value.startsWith("data:image"))
      );
    });

    if (!dynamicImageKey) return "";

    const value = record[dynamicImageKey];
    return typeof value === "string" ? value.trim() : "";
  };

  const isDirectInputItem = (item: OrderItem) => {
    return !findSourceProductForItem(item);
  };

  const getOrderItemImageUrl = (item: OrderItem) => {
    const itemRecord = item as unknown as Record<string, unknown>;
    const sourceRecord = findSourceProductForItem(item);

    if (sourceRecord) {
      const detailPhotos = readComboPhotosOrderProduct(sourceRecord);
      const exactDetailPhoto = detailPhotos[item.product_name.trim()];
      if (exactDetailPhoto) return exactDetailPhoto;
    }

    return getImageUrlFromRecord(itemRecord) || getImageUrlFromRecord(sourceRecord);
  };

  const openDirectInputSheet = () => {
    const emptyIndex = items.findIndex((item) => !item.product_name.trim());

    if (emptyIndex >= 0) {
      setDirectInputTargetIndex(emptyIndex);
      setDirectInputOpen(true);
      return;
    }

    setDirectInputTargetIndex(items.length);
    addItem();
    setDirectInputOpen(true);
  };

  const openDirectInputEditSheet = (index: number) => {
    setDirectInputTargetIndex(index);
    setDirectInputOpen(true);
  };

  const closeDirectInputSheet = () => {
    setProductSearchText("");
    setProductSearchOpenIndex(null);
    setDirectInputProductSearchMode(false);
    setDirectInputOpen(false);
    // 직접입력 창을 미완성(상품명/수량/금액 누락)으로 닫으면 그 항목이 카트에 남아
    // 수량0으로 제출을 막으므로 정리한다. 완성 항목/등록상품(product_id)은 보존.
    setItems((prev) => {
      const target = prev[directInputTargetIndex];
      if (!target || target.product_id) return prev;
      const incomplete = !target.product_name.trim() || !toNumber(target.qty) || !toNumber(target.product_price);
      if (!incomplete) return prev;
      const next = prev.filter((_, i) => i !== directInputTargetIndex);
      return next.length > 0 ? next : [{ ...emptyItem }];
    });
  };

  const confirmDirectInputSheet = async () => {
    const targetItem = items[directInputTargetIndex];

    if (!targetItem) {
      showCustomerNotice("직접입력 상품 정보를 다시 확인해 주세요.", "warning");
      return;
    }

    // 빈 칸이 어디인지 바로 알 수 있게 한 칸씩 안내하고, 비어 있으면 담기를 막는다.
    if (!targetItem.product_name.trim()) {
      showCustomerNotice("상품명을 입력해 주세요.", "warning");
      return;
    }

    // [2026-08-31 전수조사 수정] 색상·사이즈를 무조건 필수로 막았는데,
    //   옵션이 없는 상품(가방·잡화·식품)은 채울 것이 없다. 손님이 「없음」「-」를 쳐도
    //   빈칸으로 정규화돼 같은 오류만 반복됐다(제출 검증은 이미 빈 옵션을 허용한다 — 담기만 더 엄격했음).
    //   → 담기도 제출과 같은 규칙: 옵션은 비워도 된다.
    if (!toNumber(targetItem.qty)) {
      showCustomerNotice("수량을 입력해 주세요.", "warning");
      return;
    }

    if (!toNumber(targetItem.product_price)) {
      showCustomerNotice("금액을 입력해 주세요.", "warning");
      return;
    }

    // [2026-12-16] 직접 입력 상품의 사이즈도 XS·S·M·L·XL·2XL 로 통일(숫자 사이즈는 그대로)
    if (!targetItem.product_id && String(targetItem.size || "").trim()) {
      const unified = normalizeSizeLabel(String(targetItem.size), String(targetItem.color || ""));
      if (unified !== targetItem.size) updateItem(directInputTargetIndex, "size", unified);
    }

    const doFinalize = () => {
      setProductSearchText("");
      setProductSearchOpenIndex(null);
      setDirectInputProductSearchMode(false);
      setDirectInputOpen(false);
      scrollToOrderProductList();
    };

    const isDuplicate = await checkDuplicateOrder({
      productId: String(targetItem.product_id ?? ""),
      productName: targetItem.product_name,
      color: targetItem.color,
      size: targetItem.size,
    });
    if (isDuplicate) {
      setDuplicateWarningPendingAction(() => doFinalize);
      setDuplicateWarningOpen(true);
      return;
    }
    doFinalize();
  };

  // [2026-08-12 리뉴얼 2단계] 유튜브는 브라우저 새 탭이 아니라 "앱"으로 연다.
  //   iOS = youtube:// 스킴 / 안드로이드 = intent:// 스킴 → 앱이 없으면 0.8초 뒤 https 로 자동 폴백.
  //   ⚠️ 표시/이동 전용. 주문·돈 로직과 무관.
  const openYoutubeApp = (rawUrl: string) => {
    const url = String(rawUrl || "").trim();
    if (!url) return;
    if (typeof window === "undefined") return;
    const ua = String(window.navigator.userAgent || "");
    const isIOS = /iPad|iPhone|iPod/.test(ua);
    const isAndroid = /Android/i.test(ua);
    const httpsUrl = url.startsWith("http") ? url : `https://${url}`;
    let deep = "";
    try {
      const u = new URL(httpsUrl);
      const rest = `${u.host}${u.pathname}${u.search}`;
      if (isIOS) deep = `youtube://${rest}`;
      else if (isAndroid) deep = `intent://${rest}#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=${encodeURIComponent(httpsUrl)};end`;
    } catch { deep = ""; }
    if (!deep) { window.open(httpsUrl, "_blank", "noopener,noreferrer"); return; }
    const started = Date.now();
    const fallback = window.setTimeout(() => {
      // 앱이 떠서 화면이 가려졌으면(문서가 숨겨짐) 폴백하지 않는다.
      if (document.visibilityState === "hidden") return;
      if (Date.now() - started < 700) return;
      window.open(httpsUrl, "_blank", "noopener,noreferrer");
    }, 800);
    const onHide = () => { window.clearTimeout(fallback); document.removeEventListener("visibilitychange", onHide); };
    document.addEventListener("visibilitychange", onHide);
    window.location.href = deep;
  };

  const TopCustomerNav = () => {
    const safeGreetingName = youtubeNickname || customerName || "고객";
    const safePointText = `${Math.max(0, Number(customerPointBalance || 0)).toLocaleString()}원`;
    const isTopNavEditActive = isEditingCustomerInfo || isEditMode || customerInfoEditSheetOpen;
    const topNavActiveButtonClass = "shrink-0 whitespace-nowrap rounded-full bg-rose-deep px-2.5 py-1.5 text-[12px] font-black text-white transition active:scale-[0.97]";
    const topNavInactiveButtonClass = "shrink-0 whitespace-nowrap rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-[12px] font-black text-slate-700 transition active:scale-[0.97] active:border-rose-deep active:bg-rose-deep active:text-white";

    const handleTopNavOrderClick = (event: { preventDefault: () => void }) => {
      if (!isTopNavEditActive) return;

      event.preventDefault();
      setIsEditingCustomerInfo(false);
      setIsEditMode(false);
      setCustomerMode("load");
      setIsCustomerInfoOpen(false);

      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", "/order");
      }
    };

    const cartCount = items.filter(
      (it) => it.product_name.trim() || it.color.trim() || it.size.trim() || it.product_price.trim(),
    ).length;

    return (
      <header data-theme-hd="true" style={uiS7 ? { position: "sticky", top: 0, zIndex: 30, background: "#FFFFFF", borderBottom: "1px solid #E5E5E5", padding: "10px 16px", margin: "0 -16px" } : uiV2 ? { position: "sticky", top: 0, zIndex: 30, background: "#FFFFFF", borderBottom: "1px solid #E5E5E5", padding: "10px 16px" } : { position: "sticky", top: 0, zIndex: 30, background: "#fff", borderBottom: "1px solid #E8E2DD", padding: "10px 12px" }}>
        <div style={{ margin: "0 auto", width: "100%", maxWidth: pageMax, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
            {/* [2026-08-12 리뉴얼 1단계] 로고 — 집(대문) 아이콘 + 「루루동이 / 집구석 LIVE」 워드마크.
                방송 중이면 LIVE 배지가 빨갛게, 아니면 차분한 로즈. 클릭 동작(/order)은 기존과 동일. */}
            <Link href="/order" style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: uiV2 && isBroadcastOn ? "10px" : "3px", textDecoration: "none" }}>
              {/* [2026-08-30 사장님 요청] 직접 그린 집 아이콘이 어설퍼서 표준 집 이모지(🏠)로 교체.
                  기기(아이폰/안드로이드/윈도우)마다 그림이 조금씩 다르게 나오는 건 이모지 특성이다. */}
              {uiV2 && isBroadcastOn && !isBroadcastPaused ? (
                /* [2026-11-05 사장님 「라이브 중일 때 깜빡깜빡」 — 구아바 참고] 방송 중이면 로고 둘레 빨간 테두리 + 물결 두 겹이 퍼져 나감.
                   크기는 그대로 34px(머리말 높이 안 바뀜). 동작 줄이기 설정이면 멈춤. 표시만 */
                <span aria-hidden style={{ position: "relative", width: "34px", height: "34px", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  <span className="ruru-live-ring" style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid #FF3B30", animation: "ruruLiveRing 1.6s ease-out infinite" }} />
                  <span className="ruru-live-ring" style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid #FF3B30", animation: "ruruLiveRing 1.6s ease-out 0.8s infinite" }} />
                  <span style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid #FF3B30", background: "#FFFFFF" }} />
                  <span style={{ position: "relative", fontSize: "19px", lineHeight: 1, display: "block" }}>🏠</span>
                </span>
              ) : <span style={{ fontSize: "25px", lineHeight: 1, display: "block" }} aria-hidden>🏠</span>}
              <span style={{ lineHeight: 1.05 }}>
                <span style={uiV2 ? { display: "block", fontSize: "16px", fontWeight: 700, letterSpacing: "-0.02em", color: "#111111" } : { display: "block", fontSize: "15.5px", fontWeight: 900, letterSpacing: "-0.02em", color: "#7A1E47" }}>루루동이</span>
                <span style={uiV2 ? { display: "flex", alignItems: "center", gap: "4px", marginTop: "2px", fontSize: "13px", fontWeight: 600, color: "#707072" } : { display: "flex", alignItems: "center", gap: "3px", marginTop: "2px", fontSize: "10px", fontWeight: 800, color: "#A8807F" }}>
                  집구석
                  <span className={uiV2 && isBroadcastOn && !isBroadcastPaused ? "ruru-live-blink" : undefined} style={uiV2 && isBroadcastOn && !isBroadcastPaused ? { fontSize: "13px", fontWeight: 700, color: "#FFFFFF", background: "#FF3B30", borderRadius: "9999px", padding: "0 7px", letterSpacing: "0.04em", animation: "ruruLiveBlink 1.2s ease-in-out infinite" } : uiV2 && isBroadcastPaused ? { fontSize: "13px", fontWeight: 700, color: "#FFFFFF", background: "#9A9A9C", borderRadius: "9999px", padding: "0 7px", letterSpacing: "0.04em" } : uiV2 ? { fontSize: "13px", fontWeight: 700, color: broadcast ? "#D30005" : "#707072", letterSpacing: "0.02em" } : { fontSize: "8.5px", fontWeight: 900, color: "#fff", background: broadcast ? "#E8340A" : "#B98A9C", borderRadius: "4px", padding: "1px 4px", letterSpacing: "0.05em" }}>LIVE</span>
                </span>
              </span>
            </Link>
            <span style={uiV2 ? { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "14px", fontWeight: 600, color: "#111111" } : { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "14px", fontWeight: 800, color: "#7A1E47" }}>{uiS5 ? null : "👋 "}{safeGreetingName}님!</span>
            {/* [2026-11-10 사장님 「알림 받는 중을 닉네임 옆 종 모양으로」] 누르면 기존 방송 알림 창(켜기·끄기 + 동의 안내) — 저장 함수 그대로 */}
            {uiV2 ? (
              <button type="button" onClick={() => setAlertSheetOpen(true)} aria-label={liveAlertOptin ? "방송 알림 받는 중 · 끄기" : "방송 알림 꺼짐 · 켜기"} style={{ flexShrink: 0, width: "40px", height: "40px", marginLeft: "-4px", border: "none", borderRadius: "9999px", background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", position: "relative" }}>
                {liveAlertOptin ? (
                  /* [2026-11-26 사장님 「종이 안 보임 — 골든벨 느낌, 크리스마스에도 딱」] 알림 받는 손님 = 금색 종(빨간 리본) + 양옆 금색 울림 선.
                     흰 머리말·겨울 초록 머리말 어디서나 보이게 색을 채움. 움직이지 않는 그림(11/10 19:13 결정 유지). 표시만 */
                  <svg aria-hidden="true" width="30" height="30" viewBox="0 0 24 24" fill="none">
                    <defs>
                      <linearGradient id="ruruGoldBell" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stopColor="#FFE58A" />
                        <stop offset="0.55" stopColor="#F5B820" />
                        <stop offset="1" stopColor="#C98A0B" />
                      </linearGradient>
                    </defs>
                    <path d="M12 4.6c-3 0-5 2.3-5 5.4v3.6l-1.7 2.8h13.4L17 13.6V10c0-3.1-2-5.4-5-5.4z" fill="url(#ruruGoldBell)" stroke="#9A6A05" strokeWidth="0.9" strokeLinejoin="round" />
                    <path d="M9.2 8.6c.4-1.2 1.3-2 2.4-2.2" stroke="#FFF6CF" strokeWidth="1" strokeLinecap="round" />
                    <circle cx="12" cy="18.6" r="1.7" fill="#C98A0B" stroke="#9A6A05" strokeWidth="0.7" />
                    <path d="M12 4.6l-2.3-1.6-.4 2 2.7-.4zM12 4.6l2.3-1.6.4 2-2.7-.4z" fill="#D7262E" />
                    <circle cx="12" cy="4.4" r="0.9" fill="#B01E25" />
                    <path d="M3.8 8.4a7 7 0 011.9-3.2M2.2 10.8a9 9 0 011.1-3.7M20.2 8.4a7 7 0 00-1.9-3.2M21.8 10.8a9 9 0 00-1.1-3.7" stroke="#F5B820" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#9E9EA0" strokeWidth="1.8"><path d="M6 10a6 6 0 0112 0v4l2 3H4l2-3z" /><path d="M10 20a2 2 0 004 0" /><path d="M3 3l18 18" /></svg>
                )}
              </button>
            ) : null}
          </div>

          {/* [2026-10-25 PC 모양] 아래 5칸 메뉴를 맨 위 로고 옆으로(폰은 지금처럼 아래). 누르면 아래 메뉴와 같은 동작 */}
          {uiPc ? (
            <nav aria-label="손님 메뉴" style={{ display: "flex", alignItems: "center", gap: "4px", flex: 1, justifyContent: "center" }}>
              {[
                { key: "home", label: "홈", onClick: () => window.scrollTo({ top: 0, behavior: "smooth" }) },
                { key: "notice", label: "공지·쪽지", badge: noteUnread, onClick: () => { window.dispatchEvent(new Event("ruru-open-notice-box")); } },
                { key: "orders", label: "주문내역", onClick: () => openOrderLookupBottomSheet() },
                { key: "inquiry", label: "문의", onClick: () => setInquirySheetOpen(true) },
                { key: "me", label: "내정보", onClick: () => openCustomerInfoEditBottomSheet() },
              ].map((tab) => (
                <button key={tab.key} type="button" onClick={tab.onClick}
                  style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: "6px", height: "40px", padding: (Number((tab as { badge?: number }).badge) || 0) > 0 ? "0 26px 0 14px" : "0 14px", borderRadius: "9999px", border: "none", background: "none", cursor: "pointer", fontSize: "15px", fontWeight: 600, color: "#111111", fontFamily: "inherit", whiteSpace: "nowrap" }}>
                  {/* 폰 아래 메뉴와 같은 선 아이콘(사장님 11:11 「아이콘 왜 사라졌어」) */}
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block", flexShrink: 0 }}>
                    {tab.key === "home" ? <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /></>
                      : tab.key === "notice" ? <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>
                      : tab.key === "orders" ? <><path d="M4 8l8-4 8 4v8l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8" /></>
                      : tab.key === "inquiry" ? <><path d="M4 6.5h16v9H9l-5 3.5z" /></>
                      : <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1-3.5 3.8-5 7-5s6 1.5 7 5" /></>}
                  </svg>
                  {tab.label}
                  <CustomerNoteUnreadBadge count={Number((tab as { badge?: number }).badge) || 0} offset={{ top: 2, right: 0 }} />
                </button>
              ))}
            </nav>
          ) : null}

          <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
            <div style={uiS7 ? { display: "inline-flex", alignItems: "center", gap: "5px", height: "36px", padding: "0 14px", borderRadius: "9999px", border: "none", background: "#F5F5F5", fontSize: "15px", fontWeight: 700, color: "#111111", whiteSpace: "nowrap" } : uiV2 ? { display: "inline-flex", alignItems: "center", gap: "5px", height: "38px", padding: "0 14px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#F5F5F5", fontSize: "14px", fontWeight: 600, color: "#111111", whiteSpace: "nowrap" } : { display: "inline-flex", alignItems: "center", gap: "5px", height: "38px", padding: "0 13px", borderRadius: "99px", border: "1px solid #E7C9D4", background: "#F9EEF3", fontSize: "13px", fontWeight: 800, color: "#7A1E47", whiteSpace: "nowrap" }}>
              {uiS5 ? null : "🪙 "}{`${Math.max(0, Number(customerPointBalance || 0)).toLocaleString()}P`}
            </div>
          </div>
        </div>
      </header>
    );
  };


  const customerInfoMissing =
    !youtubeNickname.trim() ||
    !customerName.trim() ||
    normalizePhone(customerPhone).length < 9 ||
    !address.trim() ||
    !detailAddress.trim();

  // P3. 방송 영상 — 방송 ON + 유튜브 URL 있을 때만 (isBroadcastOn 은 위쪽 broadcast 선언부로 이동)
  const broadcastYoutubeUrl = String(broadcast?.youtube_live_url || broadcast?.youtube_url || "").trim();

  // ── [2026-11-09] 「방송 보며 주문」 ②단계 ─────────────────────────────────────────
  //   방송 영상 위에서 고르고 담는 화면. 담기·옵션 창·주문서는 아래 기존 함수를 그대로 부른다(돈·주문 로직 무접촉).
  //   관리자 설정(live_watch_v1): 꺼짐 / 관리자 시험 계정만 / 모든 손님, 처음 화면(방송/쇼핑몰).
  const liveWatchVideoId = youtubeVideoIdFromUrl(broadcastYoutubeUrl);
  const readLiveChatKakaoId = () => { try { return String(window.localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { return ""; } };
  const liveWatchUsable = canUseLiveWatch({
    setting: liveWatchSetting,
    broadcastOn: isBroadcastOn,
    videoId: liveWatchVideoId,
    isAdminViewer: operatorTestAccount !== null,
    viewerPhone: customerPhone,
  });
  const liveWatchShown = liveWatchUsable && liveViewOn === true;
  useEffect(() => {
    // [2026-12-13 사장님] 쇼핑몰 화면에서도 주문 0건 손님에게 「주문 방법」을 띄우려고 방송 화면이 아니어도 센다(개수만·읽기).
    let alive = true;
    const kakao = (() => { try { return (localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { return ""; } })();
    const orFilter = buildOrderLookupOrFilter(kakao, customerPhone);
    if (!orFilter) return;
    void supabase.from("orders").select("id", { count: "exact", head: true }).or(orFilter).neq("is_deleted", true)
      .then(({ count, error }) => { if (alive && !error) setLiveNeverOrdered((count ?? 1) === 0); });
    return () => { alive = false; };
  }, [customerPhone]);
  // [2026-12-13 사장님] 주문이 0건인 손님은 쇼핑몰 화면도 들어올 때마다 「주문 방법」(첫 주문이 생기면 안 뜸). 관리자 설정이 꺼져 있으면 안 띄움.
  const howToNeverShownRef = useRef(false);
  useEffect(() => {
    if (!liveNeverOrdered || !howToEnabled || liveWatchShown || howToNeverShownRef.current) return;
    howToNeverShownRef.current = true;
    setHowToOpen(true);
  }, [liveNeverOrdered, howToEnabled, liveWatchShown]);
  const privateChat = useLiveChatPrivate(String(broadcast?.id || ""), liveWatchShown && liveChatEnabled, liveChatMessages);
  useEffect(() => {
    if (!liveWatchShown || (introReplay && introReplay.videoId !== liveWatchVideoId)) { setIntroReplay(null); setIntroOptionsSuspended(false); introProductReturnRef.current = null; }
  }, [liveWatchShown, liveWatchVideoId, broadcast?.id, introReplay]);
  // A slow request must not reveal home and then jump to live a few seconds later.
  useEffect(() => {
    if (!liveBootCover) return;
    const t = window.setTimeout(() => setLiveBootSlow(true), 8000);
    return () => window.clearTimeout(t);
  }, [liveBootCover]);
  useLayoutEffect(() => {
    if (!liveBootCover || !broadcastLoaded) return;
    const rolePending = isBroadcastOn && Boolean(liveWatchVideoId) && liveWatchSetting.audience === "admin" && !liveWatchUsable && liveViewerRolePhone !== normalizePhone(customerPhone);
    if (hasSavedInfo && rolePending) return;
    if (!hasSavedInfo || !liveWatchUsable || liveWatchShown || liveViewOn === false) setLiveBootCover(false);
    if (!isBroadcastOn) { try { window.localStorage.removeItem("ruru_live_watch_boot"); } catch { /* 무시 */ } }
  }, [liveBootCover, broadcastLoaded, hasSavedInfo, liveWatchUsable, liveWatchShown, liveViewOn, isBroadcastOn, liveWatchVideoId, liveWatchSetting.audience, liveViewerRolePhone, customerPhone]);
  useEffect(() => {
    if (liveWatchShown) { try { window.localStorage.setItem("ruru_live_watch_boot", "1"); } catch { /* 무시 */ } }
  }, [liveWatchShown]);
  // 방송이 바뀌면 손님이 고른 화면도 새로 정한다
  useLayoutEffect(() => { setLiveViewOn(null); }, [broadcast?.id]);
  useLayoutEffect(() => {
    if (!liveWatchUsable || liveViewOn !== null) return;
    let remembered: string | null = null;
    try { remembered = window.sessionStorage.getItem(liveWatchViewKey(broadcast?.id)); } catch { remembered = null; }
    setLiveViewOn(initialLiveView(liveWatchSetting, remembered));
  }, [liveWatchUsable, liveViewOn, liveWatchSetting, broadcast?.id]);
  const chooseLiveView = (on: boolean) => {
    setLiveViewOn(on);
    try { window.sessionStorage.setItem(liveWatchViewKey(broadcast?.id), on ? "live" : "shop"); } catch { /* 기억 못 해도 화면은 바뀜 */ }
    try { if (on) window.localStorage.setItem("ruru_live_watch_boot", "1"); else window.localStorage.removeItem("ruru_live_watch_boot"); } catch { /* 무시 */ }
    if (!on) window.scrollTo({ top: 0 });
  };
  // 방송 화면이 떠 있을 때만: 관리자가 「소개」를 바꾸면 곧바로(소식 받기 — DB 다시 읽기는 방송 한 줄만, 3초에 한 번까지),
  //   다른 손님 주문은 「OO님이 주문했어요」(소식에 든 닉네임만 — DB 안 읽음). 시험 주문은 안 띄움.
  useEffect(() => {
    if (!liveWatchShown) return;
    const bid = broadcast?.id;
    if (!bid) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastAt = 0;
    const seenGroups = new Set<string>();
    const orderBuf = new Map<string, Record<string, unknown>[]>();
    const refetchBroadcast = () => {
      if (timer) return;
      const wait = Math.max(800, 3000 - (Date.now() - lastAt));
      timer = setTimeout(() => {
        timer = null;
        lastAt = Date.now();
        void (async () => {
          const { data: fresh } = await supabase.from("broadcasts").select("*").eq("id", bid).maybeSingle();
          if (!fresh) return;
          setBroadcast((prev: any) => (prev && String(prev.id) === String(fresh.id) ? (prev.__ytTest ? { ...prev, ...fresh, status: "ON", is_deleted: false, youtube_live_url: prev.youtube_live_url } : { ...prev, ...fresh }) : prev));
        })();
      }, wait);
    };
    // 채팅 이모티콘 — 처음 한 번 + 3분마다(관리자가 새로 올린 것 반영)
    const loadEmojis = async () => {
      try {
        let kid = "";
        try { kid = String(window.localStorage.getItem("ruru_kakao_id") || "").trim(); } catch { /* 무시 */ }
        const json = await liveReadPrefetch.current!.take(`/api/live-chat/emoji${kid ? `?kakao_id=${encodeURIComponent(kid)}` : ""}`);
        if (!active || !json?.ok) return;
        setLiveChatEmojis(Array.isArray(json.items) ? json.items : []);
        setLiveChatCanEmoji(json.canUse === true);
      } catch { /* 이모티콘 못 읽어도 채팅은 그대로(글자로 보임) */ }
    };
    void loadEmojis();
    const emojiTimer = window.setInterval(() => { if (document.visibilityState === "visible") void loadEmojis(); }, 180000);
    const loadViewers = async () => {
      try {
        const j = await fetch(`/api/live-viewers?bc=${encodeURIComponent(String(bid))}`).then((r) => r.json());
        if (!active) return;
        setLiveViewers(j && Number.isFinite(Number(j.viewers)) && j.viewers != null ? Number(j.viewers) : null);
        setLiveSiteViewers(j && Number.isFinite(Number(j.site)) && j.site != null ? Number(j.site) : null);
        setLiveWatchingViewers(j && Number.isFinite(Number(j.watching)) && j.watching != null ? Number(j.watching) : null);
      } catch { /* 숫자 못 읽으면 그대로 */ }
    };
    void loadViewers();
    const viewersTimer = window.setInterval(() => { if (document.visibilityState === "visible") void loadViewers(); }, 15000);
    // [2026-11-29 사장님 06:17 「눈 옆 숫자 0」] 방송 화면을 열거나 닫으면 접속 신호가 3초 안에 가니, 15초를 기다리지 않고 4초 뒤 한 번 더 읽음(표시만)
    let lastWatching = isLiveWatching();
    let viewersSoon: number | null = null;
    const onPresenceActivity = () => {
      const now = isLiveWatching();
      if (now === lastWatching) return;
      lastWatching = now;
      if (viewersSoon !== null) window.clearTimeout(viewersSoon);
      viewersSoon = window.setTimeout(() => { viewersSoon = null; void loadViewers(); }, 4000);
    };
    window.addEventListener(PRESENCE_ACTIVITY_EVENT, onPresenceActivity);
    // [2026-11-10 사장님 09:50 「저장했는데 왜 안 나와」] 채팅 켜짐·공지 — 관리자가 저장하면 소식(live_chat_setting)으로 바로, 못 받아도 30초마다 다시 읽음
    let chatMetaBusy = false;
    const refetchChatMeta = async () => {
      if (chatMetaBusy) return;
      chatMetaBusy = true;
      try {
        const res = await fetch(`/api/live-chat?bc=${encodeURIComponent(String(bid))}&meta=1`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!active || !json?.ok) return;
        const on = json.enabled === true;
        const wasOn = liveChatEnabledRef.current;
        setLiveChatEnabled(on);
        setLiveChatNotice(String(json.notice ?? ""));
        setLiveEntryNotice(String(json.entryNotice ?? ""));
        if (on && !wasOn) void loadChatFull();
      } catch { /* 다음에 다시 */ } finally { chatMetaBusy = false; }
    };
    const chatMetaTimer = window.setInterval(() => { if (document.visibilityState === "visible") void refetchChatMeta(); }, 30000);
    // 사이트 채팅 — 처음 한 번 최근 글 읽고, 그 뒤는 소식으로만
    const loadChatFull = async () => {
      try {
        const res = await fetch(`/api/live-chat?bc=${encodeURIComponent(String(bid))}`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!active || !json?.ok) return;
        setLiveChatEnabled(json.enabled === true);
        setLiveChatNotice(String(json.notice ?? ""));
        setLiveEntryNotice(String(json.entryNotice ?? ""));
        const list = (Array.isArray(json.messages) ? json.messages : []).map(parseChatMessage).filter(Boolean) as LiveChatMessage[];
        setLiveChatMessages((prev) => mergeChat(prev.filter((x) => x.broadcastId === String(bid)), list));
        const pin = json.pinned ? parseChatMessage(json.pinned) : null;
        setLiveChatPinned(pin && pin.broadcastId === String(bid) ? pin : null);
      } catch { /* 채팅 못 읽어도 방송·주문은 그대로 */ }
    };
    void loadChatFull();
    const off = subscribeLiveEvents(supabase, {
      onCatalog: (e) => {
        if (e.table === "broadcasts") refetchBroadcast();
        if (e.table === "live_chat_setting") void refetchChatMeta();
        // [2026-12-09] 접수 목록 — 다른 화면(사장님·보조)이 접수하면 바로 다시 읽음
        if (e.table === `live_accepts:${bid}`) { try { window.dispatchEvent(new Event("ruru-live-accepts")); } catch { /* 무시 */ } }
      },
      onChat: (payload) => {
        const m = parseChatMessage(payload);
        if (!m || m.broadcastId !== String(bid)) return;
        privateChat.onPublicMessage(m);
        if (m.hidden) setLiveChatMessages((prev) => prev.filter((x) => x.id !== m.id));
        else setLiveChatMessages((prev) => mergeChat(prev, [m]));
        // 고정 댓글 — 고정되면 그 글로, 그 글이 고정 해제·지워지면 비움
        if (m.pinned) setLiveChatPinned(m);
        else setLiveChatPinned((prev) => (prev && prev.id === m.id ? null : prev));
      },
      onOrder: (e) => {
        const n = e.new as Record<string, unknown>;
        // [2026-11-10 21:54] 결제 완료 글은 서버가 채팅 표에 저장(lib/liveOrderChatServer) — 화면에서 따로 안 끼움
        // [2026-12-09] 주문서가 들어오거나 바뀌면 접수 목록 맞춤도 바로 다시(화면이 켜져 있을 때만 읽음)
        try { window.dispatchEvent(new Event("ruru-live-accepts")); } catch { /* 무시 */ }
        if (e.type === "UPDATE") return;
        if (e.type !== "INSERT") return;
        // 같은 주문서의 다른 상품 줄 — 모으는 중이면 더함
        const gk = String(n.order_group_id ?? n.id ?? "");
        const buf = orderBuf.get(gk);
        if (buf) { buf.push(n); return; }
        if ((n.is_test_order === true && n.automation_verified !== true) || n.is_deleted === true) return;
        if (n.broadcast_id != null && String(n.broadcast_id) !== String(bid)) return;
        const nick = String(n.youtube_nickname ?? "").trim();
        if (!nick) return;
        const key = String(n.order_group_id ?? n.id ?? "");
        if (key && seenGroups.has(key)) return;
        if (key) seenGroups.add(key);
        // [2026-11-10 사장님 05:14] 채팅이 켜져 있으면 알림 칸 대신 채팅에 루루동이AI 글로(주문서 줄을 0.6초 모아 한 줄)
        // [2026-11-10 21:54] 채팅이 켜져 있으면 «주문 감사합니다» 글은 서버가 채팅 표에 저장(모든 화면·새로고침해도 남음)
        if (liveChatEnabledRef.current) return;
        const shown = nick.length > 8 ? `${nick.slice(0, 7)}…` : nick;
        const toast = { key: `${key}-${Date.now()}`, nickname: shown };
        setLiveOrderToasts((prev) => [...prev.slice(-4), toast]);
        window.setTimeout(() => setLiveOrderToasts((prev) => prev.filter((t) => t.key !== toast.key)), 4000);
      },
    });
    return () => { active = false; if (timer) clearTimeout(timer); window.clearInterval(emojiTimer); window.clearInterval(viewersTimer); window.removeEventListener(PRESENCE_ACTIVITY_EVENT, onPresenceActivity); if (viewersSoon !== null) window.clearTimeout(viewersSoon); window.clearInterval(chatMetaTimer); off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveWatchShown, broadcast?.id]);
  // 방송 화면 상품 목록 — 지금 손님 화면에 보이는 방송 상품과 같은 목록(같은 순서)
  const liveWatchItems: LiveWatchItem[] = useMemo(() => {
    if (!liveWatchUsable) return [];
    return quickGroupBuyProducts.map((product) => {
      const brand = readBrandGroupOrderProduct(product);
      const price = Number(product.price || 0);
      return {
        id: String(product.id ?? ""),
        name: String(product.product_name || "상품"),
        imageUrl: pickOrderProductImageUrl(product),
        priceText: isComingSoonOrderProduct(product) && !(price > 0) ? "" : brand ? `최저가 ${won(price)}부터` : won(price),
        soldOut: isComingSoonOrderProduct(product) || isSoldOutOrderProduct(product),
        comingSoon: isComingSoonOrderProduct(product),
        pinned: Boolean(livePinnedProductId) && String(product.id ?? "") === livePinnedProductId,
        brand: Boolean(brand),
        count: brand ? Math.max(1, readComboInfoOrderProduct(product)?.names.length || 1) : 1,
        // [2026-11-10] 주문서 검색과 같은 말로 찾기 — 상품명·관리자 검색어, 브랜드 묶음은 세부상품까지
        searchTexts: [String(product.product_name || ""), ...productSuggestionKeywords(product)].filter(Boolean),
        details: brand ? (readComboInfoOrderProduct(product)?.names || []).map((dn) => {
          let shown: BroadcastProduct = product;
          try { shown = liveWatchDetailProduct(product as unknown as Record<string, unknown>, dn) as unknown as BroadcastProduct; } catch { shown = product; }
          // [2026-11-10 사장님 「막102 사진이 있으면 그게 나와야지」] 세부상품 사진 = 주문서 담은 상품과 같은 규칙(resolveOrderItemPhoto), 없을 때만 예전 사진
          let detailPhoto = "";
          try { detailPhoto = resolveOrderItemPhoto(product as Record<string, unknown>, { productName: dn }).url; } catch { detailPhoto = ""; }
          // [2026-11-11 사장님 「방송 상품 목록에도 품절이 안 뜸」] 옵션 창 세부상품 줄과 같은 판정 — 모든 색상×사이즈가 품절 체크면 품절(표시만)
          let manualOut = false;
          try {
            const cfg = brand.detailOptions[dn];
            if (cfg) {
              let target: unknown = product;
              try { target = resolveBrandOrderSelection(product as unknown as Record<string, unknown>, dn) ?? product; } catch { /* 원래 상품 기준 */ }
              manualOut = isDetailManuallySoldOut((target as { product_note?: unknown } | null)?.product_note, dn, cfg.colors, cfg.sizes);
            }
          } catch { manualOut = false; }
          return { productId: String(shown.id ?? product.id ?? ""), name: dn, imageUrl: detailPhoto || pickOrderProductImageUrl(shown) || pickOrderProductImageUrl(product), priceText: won(Number(shown.price ?? product.price ?? 0)), soldOut: (shown as any).is_soldout === true || isSoldOutOrderProduct(shown) || manualOut };
        }) : undefined,
      };
    })
      // 브랜드 묶음은 세부상품이 전부 품절이면 묶음 줄도 품절
      .map((it) => (it.brand && it.details && it.details.length > 0 && it.details.every((d) => d.soldOut) ? { ...it, soldOut: true } : it))
      .filter((it) => it.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveWatchUsable, quickGroupBuyProducts, livePinnedProductId]);
  // 「지금 소개 중」 카드 — 유튜브 영상이 실제보다 몇 초 늦어서, 관리자가 바꾼 뒤 1.5초 늦게 바꾼다
  const livePinDetailName = isBroadcastOn ? String((broadcast as any)?.widget_pin_detail_name ?? "").trim() : "";
  const livePinKeyNow = livePinnedProductId ? `${livePinnedProductId}|${livePinDetailName}` : "";
  const [livePinKeyShown, setLivePinKeyShown] = useState("");
  useEffect(() => {
    if (livePinKeyNow === livePinKeyShown) return;
    const t = window.setTimeout(() => setLivePinKeyShown(livePinKeyNow), livePinKeyShown ? 1500 : 0);
    return () => window.clearTimeout(t);
  }, [livePinKeyNow, livePinKeyShown]);
  const liveWatchPinned: LiveWatchPinned | null = (() => {
    if (!liveWatchUsable || !livePinKeyShown) return null;
    const [pid, detail = ""] = livePinKeyShown.split("|");
    const product = quickGroupBuyProducts.find((p) => String(p.id ?? "") === pid);
    if (!product) return null;
    let shownProduct: BroadcastProduct = product;
    if (detail && readBrandGroupOrderProduct(product)) {
      try { shownProduct = resolveBrandOrderSelection(product as unknown as Record<string, unknown>, detail) as unknown as BroadcastProduct; } catch { shownProduct = product; }
    }
    return {
      productId: pid,
      detailName: detail,
      name: String((detail || shownProduct.product_name || product.product_name || "상품")),
      imageUrl: pickOrderProductImageUrl(shownProduct) || pickOrderProductImageUrl(product),
      priceText: won(Number(shownProduct.price || product.price || 0)),
      soldOut: isSoldOutOrderProduct(product),
      brand: Boolean(readBrandGroupOrderProduct(product)) && !detail,
    };
  })();
  const liveWatchCartCount = items.filter((it) => it.product_name.trim()).length;
  const liveWatchCartTotal = items.reduce((sum, it) => {
    const qty = Math.max(0, Math.floor(Number(String(it.qty || "").replace(/[^0-9]/g, "")) || 0));
    const price = Math.max(0, Math.floor(Number(String(it.product_price || "").replace(/[^0-9]/g, "")) || 0));
    return sum + qty * price;
  }, 0);
  const openLiveWatchProduct = (productId: string, detailName?: string) => {
    const product = quickGroupBuyProducts.find((p) => String(p.id ?? "") === productId);
    if (!product) return;
    if (detailName && readBrandGroupOrderProduct(product)) openRegisteredOptionSelectSheet(product as BroadcastProduct, detailName);
    else selectQuickGroupBuyProduct(product as BroadcastProduct);
  };
  // ───────────────────────────────────────────────────────────────────────────

  const directInputItem = items[directInputTargetIndex] || null;
  const registeredOptionResolvedProduct = (() => {
    if (!registeredOptionSelectProduct) return null;
    try { return resolveBrandOrderSelection(registeredOptionSelectProduct as unknown as Record<string,unknown>,registeredOptionDetail) as unknown as BroadcastProduct; }
    catch { return null; }
  })();
  const registeredOptionDetailImages = registeredOptionSelectProduct
    ? normalizeDetailImages(registeredOptionSelectProduct.detail_image_urls)
    : [];
  const registeredOptionInfo = registeredOptionResolvedProduct
    ? (registeredOptionResolvedProduct as unknown as Record<string,unknown>).__linked_brand_parent
      ? resolveDetailInfo((registeredOptionResolvedProduct as unknown as Record<string,unknown>).__linked_brand_parent as Record<string,unknown>, linkedSourceInfo(registeredOptionResolvedProduct as unknown as Record<string,unknown>))
      : selectedDetailInfo(registeredOptionResolvedProduct as unknown as Record<string,unknown>,registeredOptionResolvedProduct === registeredOptionSelectProduct ? registeredOptionDetail : '')
    : {chips:[],description:''};
  const registeredOptionDescription = registeredOptionInfo.description;
  // [2026-09-20 사장님] 한눈에 정보 칩 — 관리자 상품등록 「한눈에 정보」(product_note.spec_chips). 표시 전용, 없으면 아무것도 안 그린다.
  const registeredOptionSpecChips: string[] = registeredOptionInfo.chips;
  // [상세UI] 상단 썸네일 스트립용: 대표(커버) + 상세사진 통합(중복 제거). Baymard: 숨은 썸네일은 노출로 신호.
  // [2026-08-11] 세부상품별 사진 — 고른 세부상품의 사진이 있으면 맨 앞(대표)으로 올린다.
  const registeredOptionComboPhotos = registeredOptionSelectProduct ? readComboPhotosOrderProduct(registeredOptionSelectProduct) : {};
  const registeredOptionBrandGroup = registeredOptionSelectProduct ? readBrandGroupOrderProduct(registeredOptionSelectProduct) : null;
  const registeredOptionSelectedDetailConfig = registeredOptionBrandGroup?.detailOptions[registeredOptionDetail] || null;
  const registeredOptionBrandDetailPhotos = registeredOptionBrandGroup?.detailPhotoSets[registeredOptionDetail] || [];
  const registeredOptionAllImages = registeredOptionSelectProduct
    ? registeredOptionBrandGroup
      ? Array.from(new Set([
          ...registeredOptionBrandDetailPhotos,
          registeredOptionComboPhotos[registeredOptionDetail] || "",
        ].filter(Boolean)))
      : Array.from(new Set([
          registeredOptionComboPhotos[String(registeredOptionDetail || registeredOptionColor).trim()] || "",
          pickOrderProductImageUrl(registeredOptionSelectProduct),
          ...Object.values(registeredOptionComboPhotos),
          ...registeredOptionDetailImages,
        ].filter(Boolean)))
    : [];
  const registeredOptionStockVariants: { color: string; size: string; stock: number }[] = (() => {
    if (!registeredOptionResolvedProduct) return [];
    try {
      const note = typeof registeredOptionResolvedProduct.product_note === "string"
        ? JSON.parse(registeredOptionResolvedProduct.product_note)
        : (registeredOptionResolvedProduct.product_note as any);
      const stockMgmtOn = (note as any)?.stock_management_enabled === true || (registeredOptionResolvedProduct as any)?.stock_management_enabled === true;
      if (!stockMgmtOn) return [];
      return Array.isArray((note as any)?.stock_variants) ? (note as any).stock_variants : [];
    } catch { return []; }
  })();
  // [2026-08-10 3단] 이 상품이 3단인지 + 재고 조회에 쓸 실제 color 키("세부상품 / 색상")
  const registeredOptionAxes3 = registeredOptionSelectProduct ? readOrderAxes3(registeredOptionSelectProduct) : null;
  // [2026-11-08 사장님 「브랜드 묶음은 로고 크게 말고 세부상품을 크게」] 브랜드 묶음에서 세부상품을 «고르기 전» 단계.
  //   머리 = 작은 로고 44px + 브랜드 이름 20/700 + 「세부상품 N가지 · 최저가」, 위 큰 대표사진은 안 그리고 세부상품 줄 사진을 104px 로.
  //   세부상품을 고르면 예전처럼 그 상품 사진이 위에 크게 나온다. 표시만 — 담기·선점·금액 무접촉.
  const registeredOptionBrandPickStage = Boolean(registeredOptionBrandGroup && registeredOptionAxes3 && !registeredOptionDetail.trim());
  // [2026-09-11 manysell 실측 흡수] 지금 고른 색상·사이즈로 «담을 수 있는 수량» — 재고연동 상품만(재고 − 다른 손님 홀드).
  //   수량 칸 밑 「최대 N개」 표시와 [+] 상한에 같이 쓴다. 표시·입력 상한 전용 — 실제 차감은 제출 RPC 그대로.
  //   (예전 [+] 상한은 홀드를 안 빼서 품절 표시와 어긋날 수 있었다 → 품절 판정(isSoldOutColorSize)과 같은 계산으로 맞춤)
  const registeredOptionAvailableQty: number | null = (() => {
    if (isOptionManuallySoldOut(registeredOptionResolvedProduct?.product_note,
      registeredOptionAxes3 && !registeredOptionBrandGroup
        ? [registeredOptionDetail, registeredOptionColor].filter(Boolean).join(ORDER_AXIS_JOIN) : registeredOptionColor,
      registeredOptionSize, registeredOptionDetail)) return 0;
    if (!registeredOptionSelectProduct || registeredOptionStockVariants.length === 0) return null;
    const nm2 = (v: string) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
    const colorKey = registeredOptionAxes3 && !registeredOptionBrandGroup
      ? [registeredOptionDetail, registeredOptionColor].map((v) => String(v ?? "").trim()).filter(Boolean).join(ORDER_AXIS_JOIN)
      : registeredOptionColor;
    const matched = registeredOptionStockVariants.find((v) => nm2(v.color) === nm2(colorKey) && nm2(v.size) === nm2(registeredOptionSize));
    if (!matched) return null;
    const pid = String(registeredOptionResolvedProduct?.id ?? "");
    const reserved = pid ? Number(reservedByVariant[reservationVariantKey(pid, matched.color, matched.size)] || 0) : 0;
    return Math.max(0, Number(matched.stock) - Math.max(0, reserved));
  })();
  // [2026-09-20] 드롭다운 항목 라벨(「L · 2개 남음」)용 — registeredOptionAvailableQty 와 같은 계산을 색상·사이즈로 받는다. 표시 전용.
  const availableQtyColorSize = (color: string, size: string): number | null => {
    if (isOptionManuallySoldOut(registeredOptionResolvedProduct?.product_note,
      registeredOptionAxes3 && !registeredOptionBrandGroup
        ? [registeredOptionDetail, color].filter(Boolean).join(ORDER_AXIS_JOIN) : color,
      size, registeredOptionDetail)) return 0;
    if (!registeredOptionSelectProduct || registeredOptionStockVariants.length === 0) return null;
    const nm2 = (v: string) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
    const colorKey = registeredOptionAxes3 && !registeredOptionBrandGroup
      ? [registeredOptionDetail, color].map((v) => String(v ?? "").trim()).filter(Boolean).join(ORDER_AXIS_JOIN)
      : color;
    // [㉞ 2026-10-18] ""/"없음" 만 다른 중복줄이 남아 있어도 «재고 많은 줄» 기준(표시 전용). 줄이 하나면 예전과 같다.
    const matches = registeredOptionStockVariants.filter((v) => nm2(v.color) === nm2(colorKey) && nm2(v.size) === nm2(size));
    if (matches.length === 0) return null;
    const pid = String(registeredOptionResolvedProduct?.id ?? "");
    return Math.max(...matches.map((matched) => {
      const reserved = pid ? Number(reservedByVariant[reservationVariantKey(pid, matched.color, matched.size)] || 0) : 0;
      return Math.max(0, Number(matched.stock) - Math.max(0, reserved));
    }));
  };
  const optionQtyLabel = (qty: number | null) => qty === null ? "" : qty <= 0 ? " · 품절" : uiV2 ? (qty <= 10 ? ` · ${qty}개 남음` : "") : qty <= 3 ? ` · ${qty}개 남음` : ` · 재고 ${qty}개`;
  const joinAxisColor = (colorValue: string) =>
    registeredOptionAxes3 && !registeredOptionBrandGroup
      ? [registeredOptionDetail, colorValue].map((v) => String(v ?? "").trim()).filter(Boolean).join(ORDER_AXIS_JOIN)
      : colorValue;
  // 담기·재고매칭·중복확인에 쓰는 최종 color 값 (3단이 아니면 기존 그대로)
  const registeredOptionStorageColor = joinAxisColor(registeredOptionColor);

  const isSoldOutColorSize = (color: string, size: string) => {
    const nc = (s: string) => { const t = String(s ?? "").trim(); return t === "없음" ? "" : t; };
    color = joinAxisColor(color);
    if (isOptionManuallySoldOut(registeredOptionResolvedProduct?.product_note, color, size, registeredOptionDetail)) return true;
    // [재고 홀드] 다른 고객이 담아둔(예약) 수량까지 빼고 품절 판정 — 표시 전용(실차감은 제출 RPC)
    const pid = String(registeredOptionResolvedProduct?.id ?? "");
    // [㉞ 2026-10-18] ""/"없음" 만 다른 중복줄(예: 0개 유령줄 + 10개 진짜줄)이 있어도 «재고 많은 줄» 기준으로 판정.
    //   예전 .some 은 하나라도 0이면 품절이라 진짜 재고가 있어도 품절로 보였다. 줄이 하나면 예전과 같은 결과(표시 전용).
    const matches = registeredOptionStockVariants.filter((v) => nc(v.color) === nc(color) && nc(v.size) === nc(size));
    if (matches.length === 0) return false;
    const best = Math.max(...matches.map((v) => {
      const reserved = pid ? Number(reservedByVariant[reservationVariantKey(pid, v.color, v.size)] || 0) : 0;
      return Number(v.stock) - Math.max(0, reserved);
    }));
    return best <= 0;
  };
  // [2026-09-20 사장님] 「55 고르고 카멜 누르면 사이즈가 풀린다」 — 색상을 바꿀 때 이미 고른 사이즈가 그 색상에도 있고
  //   품절이 아니면 그대로 둔다. 없거나 품절이면 예전처럼 비운다. 표시·선택 상태만(재고 판정 함수는 그대로 사용).
  const sizeKeepableForColor = (nextColor: string, size: string): boolean => {
    const sz = String(size ?? "").trim();
    if (!sz || !nextColor) return false;
    if (registeredOptionSelectedDetailConfig) {
      const has = registeredOptionSelectedDetailConfig.variants.some((variant) =>
        normalizeEmptyProductOptionValue(variant.color) === normalizeEmptyProductOptionValue(nextColor) && normalizeEmptyProductOptionValue(variant.size) === sz);
      if (!has) return false;
    }
    return !isSoldOutColorSize(nextColor, sz);
  };
  const registeredOptionColorChoices = registeredOptionSelectedDetailConfig
    ? registeredOptionSelectedDetailConfig.colors
        .map((value) => normalizeEmptyProductOptionValue(value))
        .filter(Boolean)
    : registeredOptionSelectProduct
      ? getSelectableRegisteredOptions(registeredOptionSelectProduct, "color")
      : [];
  const registeredOptionSizeChoices = registeredOptionSelectedDetailConfig
    ? Array.from(new Set(registeredOptionSelectedDetailConfig.variants
        .filter((variant) => !registeredOptionColor.trim() || normalizeEmptyProductOptionValue(variant.color) === normalizeEmptyProductOptionValue(registeredOptionColor))
        .map((variant) => normalizeEmptyProductOptionValue(variant.size))
        .filter(Boolean)))
    : registeredOptionSelectProduct
      ? getSelectableRegisteredOptions(registeredOptionSelectProduct, "size")
      : [];
  // [2026-09-03] 색상별 사진 — 색상 버튼 앞 작은 썸네일(클릭=확대). 없으면 빈 맵이라 기존 그대로.
  const registeredOptionColorPhotos = registeredOptionResolvedProduct ? readColorPhotosOrderProduct(registeredOptionResolvedProduct) : {};
  const registeredOptionColorSwatches = readProductColorSwatches(registeredOptionResolvedProduct?.product_note, registeredOptionResolvedProduct === registeredOptionSelectProduct ? registeredOptionDetail : undefined);
  const registeredOptionColorMode = registeredOptionResolvedProduct === registeredOptionSelectProduct && registeredOptionSelectedDetailConfig && registeredOptionColorChoices.length === 0
    ? "none"
    : registeredOptionResolvedProduct
      ? getRegisteredOptionMode(registeredOptionResolvedProduct, "color")
      : "none";
  const registeredOptionSizeMode = registeredOptionResolvedProduct === registeredOptionSelectProduct && registeredOptionSelectedDetailConfig && registeredOptionSizeChoices.length === 0
    ? "none"
    : registeredOptionResolvedProduct
      ? getRegisteredOptionMode(registeredOptionResolvedProduct, "size")
      : "none";
  const registeredOptionPrice = registeredOptionResolvedProduct ? Number(registeredOptionResolvedProduct.price || 0) : 0;
  // [조합형 옵션] 시트 표시/선택금액 — 선택한 세부상품 추가금 반영(조합형 아니면 plus=0 → 기존 동일)
  const registeredOptionComboInfo = registeredOptionSelectProduct ? readComboInfoOrderProduct(registeredOptionSelectProduct) : null;
  const registeredOptionIntroTarget = registeredOptionSelectProduct && registeredOptionResolvedProduct ? introTargetForOptions({
    productId: String(registeredOptionResolvedProduct.id), parentId: String(registeredOptionSelectProduct.id),
    detail: registeredOptionDetail, color: registeredOptionColor, hasAxes: Boolean(registeredOptionAxes3), hasCombo: Boolean(registeredOptionComboInfo),
  }) : null;
  const registeredOptionComboPlus = registeredOptionComboInfo && registeredOptionResolvedProduct === registeredOptionSelectProduct
    ? comboPlusOfOrderProduct(registeredOptionSelectProduct, registeredOptionAxes3 ? registeredOptionDetail : registeredOptionColor)
    : 0;
  const registeredOptionPhotoTitle = registeredOptionSelectProduct
    ? registeredOptionAxes3 && registeredOptionDetail.trim()
      ? registeredOptionDetail.trim()
      : registeredOptionComboInfo && registeredOptionColor.trim()
        ? orderDetailDisplayName(String(registeredOptionSelectProduct.product_name || ""), registeredOptionColor.trim())
        : String(registeredOptionSelectProduct.product_name || "상품").trim()
    : "상품";
  const registeredOptionConfiguredPrice = registeredOptionPrice + registeredOptionComboPlus;
  const registeredOptionPriceMode = registeredOptionResolvedProduct ? registeredProductPriceMode(registeredOptionConfiguredPrice, isFreeOrderProduct(registeredOptionResolvedProduct)) : "fixed";
  const registeredOptionNeedsManualPrice = registeredOptionPriceMode === "direct";
  const registeredOptionUnitPrice = registeredOptionNeedsManualPrice ? registeredOptionManualPrice : registeredOptionConfiguredPrice;
  const registeredOptionTotalPrice = Math.max(1, registeredOptionQty) * (Number.isFinite(registeredOptionUnitPrice) ? registeredOptionUnitPrice : 0);
  const registeredOptionCustomerDetailRequired = registeredOptionResolvedProduct
    ? customerDetailInputEnabled(registeredOptionResolvedProduct.product_note)
    : false;
  const registeredOptionCustomerDetailReady =
    !registeredOptionCustomerDetailRequired || Boolean(normalizeCustomerDetailName(registeredOptionCustomerDetail));
  const registeredOptionDetailSelected = !registeredOptionAxes3 || Boolean(registeredOptionDetail.trim());
  const registeredOptionColorSelected = registeredOptionColorMode === "none" || Boolean(normalizeEmptyProductOptionValue(registeredOptionColor));
  const registeredOptionSizeSelected = registeredOptionSizeMode === "none" || Boolean(normalizeEmptyProductOptionValue(registeredOptionSize));
  const registeredOptionSelectionReady = registeredOptionCustomerDetailReady && registeredOptionDetailSelected && registeredOptionColorSelected && registeredOptionSizeSelected && (!registeredOptionNeedsManualPrice || registeredOptionManualPrice > 0) && !isSoldOutColorSize(registeredOptionColor, registeredOptionSize);
  // [2026-09-20 사장님] 색상(또는 사이즈)이 딱 하나뿐인 상품은 손님이 그 하나를 굳이 누를 필요 없게 — 시트를 열면 미리 골라둔다.
  //   조합형·브랜드묶음·3단(세부상품 먼저 고르는 상품)은 제외(선택 흐름이 다르다). 품절이면 미리 고르지 않는다(품절 칩 그대로 보이게).
  //   등록된 값 그대로를 고르는 것이라 재고 키(color,size)·담기·금액 계산은 기존 경로 그대로다.
  useEffect(() => {
    if (!registeredOptionSelectProduct || registeredOptionEditIndex !== null) return;
    if (registeredOptionComboInfo || registeredOptionBrandGroup || registeredOptionAxes3) return;
    const onlyColor = registeredOptionColorMode === "select" && registeredOptionColorChoices.length === 1 ? registeredOptionColorChoices[0] : "";
    const onlySize = registeredOptionSizeMode === "select" && registeredOptionSizeChoices.length === 1 ? registeredOptionSizeChoices[0] : "";
    if (onlyColor && !registeredOptionColor.trim() && !isSoldOutColorSize(onlyColor, onlySize)) {
      setRegisteredOptionColor(onlyColor);
      setRegisteredOptionHeroPhoto(registeredOptionColorPhotos[onlyColor] || "");
    }
    if (onlySize && !registeredOptionSize.trim() && !isSoldOutColorSize(onlyColor, onlySize)) setRegisteredOptionSize(onlySize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registeredOptionSelectProduct?.id]);
  useEffect(() => {
    if (registeredOptionEditIndex === null || registeredOptionPriceMode !== "direct") return;
    const editItem = items[registeredOptionEditIndex];
    if (!editItem) return;
    setRegisteredOptionManualPrice(registeredProductEditManualPrice(registeredOptionPriceMode, editItem.product_price));
  }, [registeredOptionEditIndex, registeredOptionPriceMode]);
  const registeredOptionBrandCartEntries = registeredOptionBrandGroup && registeredOptionSelectProduct
    ? items
        .map((item, itemIndex) => ({ item, itemIndex }))
        .filter(({ item }) => item.product_id === String(registeredOptionSelectProduct.id ?? "") && item.product_name.trim())
    : [];
  const registeredOptionBrandCartCount = registeredOptionBrandCartEntries
    .reduce((sum, { item }) => sum + Math.max(0, Number(item.qty) || 0), 0);
  const allOptionsSoldOut = registeredOptionSelectProduct ? isSoldOutOrderProduct(registeredOptionSelectProduct) : false;

  // [2026-08-28 P0-5] 고를 수 있는 값이 하나뿐인 색상/사이즈는 자동으로 선택한다.
  //   손님이 누를 선택지가 하나뿐인데도 "색상을 선택해 주세요" 빨간 문구가 뜨고 클릭을 한 번 더 요구하던 문제.
  //   채워 넣는 값은 손님이 그 버튼을 직접 눌렀을 때와 완전히 같은 값이라 재고키·주문저장에 차이가 없다.
  //   직접입력(input) 모드에는 절대 자동으로 채우지 않는다(손님이 써야 하는 값이라서).
  //   3단 상품은 세부상품을 고르기 전에는 색상 목록이 전체 브랜드 값이라 자동선택하지 않는다.
  const registeredOptionAutoFillBlocked = Boolean(registeredOptionAxes3) && !registeredOptionDetail.trim();
  const registeredOptionSingleColor =
    !registeredOptionAutoFillBlocked && registeredOptionColorMode === "select" && registeredOptionColorChoices.length === 1
      ? registeredOptionColorChoices[0]
      : "";
  const registeredOptionSingleSize =
    !registeredOptionAutoFillBlocked && registeredOptionSizeMode === "select" && registeredOptionSizeChoices.length === 1
      ? registeredOptionSizeChoices[0]
      : "";
  useEffect(() => {
    if (!registeredOptionSelectProduct) return;
    if (registeredOptionSingleColor && !normalizeEmptyProductOptionValue(registeredOptionColor)) {
      setRegisteredOptionColor(registeredOptionSingleColor);
    }
  }, [registeredOptionSelectProduct, registeredOptionSingleColor, registeredOptionColor]);
  useEffect(() => {
    if (!registeredOptionSelectProduct) return;
    if (registeredOptionSingleSize && !normalizeEmptyProductOptionValue(registeredOptionSize)) {
      setRegisteredOptionSize(registeredOptionSingleSize);
    }
  }, [registeredOptionSelectProduct, registeredOptionSingleSize, registeredOptionSize]);

  // [2026-08-29 사장님 요청] 사이즈 실측표 — 벤더 엑셀 원본에 치수가 적힌 상품에서만 뜬다.
  //   치수 데이터가 없으면 버튼 자체가 안 생겨서 기존 화면과 100% 같다.
  //   표시 전용 — 금액·재고·주문·입금에 무접촉.
  const [sizeChartOpen, setSizeChartOpen] = useState(false);
  const registeredOptionDetailNameForChart = registeredOptionAxes3
    ? registeredOptionDetail
    : registeredOptionColor;
  const registeredOptionSizeChart = resolveSizeChart(
    registeredOptionSelectProduct?.product_note,
    registeredOptionDetailNameForChart,
  );
  useEffect(() => {
    setSizeChartOpen(false);
  }, [registeredOptionSelectProduct?.id, registeredOptionDetailNameForChart]);

  // [2026-08-28 P0-4] 손님이 아무것도 하기 전부터 빨간 에러가 떠 있던 문제.
  //   담기 버튼을 눌러 본 뒤에만 빨간색으로 바꾼다(그 전에는 회색 안내 문구).
  const [registeredOptionAttempted, setRegisteredOptionAttempted] = useState(false);
  useEffect(() => {
    setRegisteredOptionAttempted(false);
  }, [registeredOptionSelectProduct?.id, registeredOptionDetail]);

  // [2026-08-28 P0-2] 손님이 "새 상품을 고르는 중"인지 판단한다.
  //   고르는 중인데 하단 주 버튼이 "상품 선택 완료"로 바뀌면, 고르던 상품이 담기지 않은 채 시트가 닫혔다.
  const registeredOptionPickingNew =
    Boolean(registeredOptionDetail.trim()) ||
    Boolean(normalizeEmptyProductOptionValue(registeredOptionColor)) ||
    Boolean(normalizeEmptyProductOptionValue(registeredOptionSize)) ||
    Boolean(normalizeCustomerDetailName(registeredOptionCustomerDetail));
  const registeredOptionShowBrandDoneOnly =
    Boolean(registeredOptionBrandGroup) &&
    !registeredOptionSelectionReady &&
    registeredOptionBrandCartCount > 0 &&
    !registeredOptionPickingNew;

  // [2026-07-16 사장님 지침] 유튜브 닉네임 미입력이면 주문서/담기 진입 자체를 막고 닉네임 입력 모달을 강제한다.
  //   기존엔 isKakaoLoginReturn(카톡복귀)일 때만 모달을 띄워, 재로그인으로 이름/주소만 복원돼 hasSavedInfo=true가
  //   된 케이스(닉네임만 빈)에서 관문을 건너뛰고 담기가 됐다(중복계정·미입력 사고의 A 원인).
  //   → 로그인 정보가 저장된 상태(hasSavedInfo)인데 닉네임만 비면 무조건 이 모달로 보낸다.
  //   정상 고객(닉네임 있음)은 isAutoLoggedIn=true라 여기 안 걸림. 로그인/제출/돈 로직 무변경(렌더 게이트만).
  // [2026-08-14] 정보수정 시트가 열려 있는 동안은 관문으로 전환하지 않는다.
  //   시트에서 닉네임을 지우고 다시 입력하는 순간 빈 값이 감지되어 페이지 전체가 관문으로
  //   교체되면서(시트 언마운트) 한글 조합이 끊기고 입력이 불가능해지던 버그 수정.
  //   시트를 닫을 때는 기존 스냅샷 복원/저장 검증이 그대로 동작한다(관문 조건 무변경).
  const mustEnterYoutubeNickname = hasSavedInfo && !youtubeNickname.trim();
  // [2026-08-21] 카톡 복귀 복원 조회가 도는 동안은 관문 대신 로딩 카드 — 기존 손님 관문 깜빡임 제거.
  //   복원 결과 닉네임이 정말 없으면(신규/미입력) 조회 종료 후 아래 관문이 그대로 뜬다(조건 무변경).
  if (kakaoRestoreChecking && !customerInfoEditSheetOpen && !isEditingCustomerInfo) {
    return (
      <OrderPageShell>
        <section
          className="rounded-[32px] p-8 text-center"
          style={uiV2 ? { background: "#FFFFFF", border: "1px solid #E5E5E5", boxShadow: "none" } : { background: "linear-gradient(to bottom, #ffffff, #F5E6EB)", border: "1px solid #D9C5CC", boxShadow: "0 22px 55px rgba(123,45,67,0.13)" }}
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[24px] text-[32px]" style={uiV2 ? { background: "#F5F5F5", border: "none" } : { background: "#F9EDF1", border: "1px solid #E8D5DD" }}>{uiV2 ? <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg> : "⏳"}</div>
          <p className="mt-5 text-[13px] font-black tracking-[-0.04em]" style={{ color: uiV2 ? "#111111" : "#7B2D43" }}>루루동이 집구석LIVE</p>
          <h1 className="mt-2 break-keep text-[26px] font-black leading-tight tracking-[-0.07em] text-slate-950">주문 정보 확인 중</h1>
          <p className={uiV2 ? "mt-3 break-keep text-[15px] font-normal leading-relaxed text-[#39393B]" : "mt-3 break-keep text-[14.5px] font-bold leading-relaxed tracking-[-0.04em] text-slate-600"}>닉네임과 배송지를 불러오고 있어요. 잠시만요!</p>
          <div className="mt-5 overflow-hidden rounded-full" style={{ background: uiV2 ? "#F5F5F5" : "#F0E4E9" }}>
            <div className="h-2 w-2/3 animate-pulse rounded-full" style={{ background: uiV2 ? "#111111" : "#7B2D43" }} />
          </div>
        </section>
      </OrderPageShell>
    );
  }
  if ((isKakaoLoginReturn || mustEnterYoutubeNickname) && !isAutoLoggedIn && !customerInfoEditSheetOpen && !isEditingCustomerInfo) {
    return (
      <OrderPageShell>
        <section className="rounded-[32px] border border-slate-200 bg-white p-5 shadow-[0_18px_45px_rgba(15,23,42,0.08)]">
          {/* [2026-09-09] 둘 다 position:fixed 전체화면이라 «겹쳐 뜨면» 뒤엣것이 가려진다.
              → 겹칠 때는 계정 연결 화면만 그린다(둘 중 하나만). */}
          {nicknameConflict ? (
            <OrderNicknameConflictNotice
              nickname={nicknameConflict}
              myPhoneDigits={onlyNumber(customerPhone)}
              kakaoId={typeof localStorage !== "undefined" ? localStorage.getItem("ruru_kakao_id") || "" : ""}
              kakaoNickname={kakaoNickname}
              onUseNickname={(picked) => {
                setYoutubeNickname(picked);
                passYoutubeNicknameGate(picked);
              }}
              onBack={() => {
                setNicknameConflict("");
                setYoutubeNickname("");
                setYoutubeNicknameError("");
              }}
            />
          ) : (
            <OrderKakaoNicknameNotice
              kakaoNickname={kakaoNickname}
              youtubeNickname={youtubeNickname}
              errorMessage={youtubeNicknameError}
              onYoutubeNicknameChange={handleYoutubeNicknameChange}
              onConfirm={confirmKakaoYoutubeNickname}
            />
          )}
        </section>
      </OrderPageShell>
    );
  }

  // [UI] 사이드 레일 아이콘 — 3D 이모지 → 딥로즈 단색 라인 SVG (기능·핸들러 무변경, 에셋만 교체)
  const railIconSvg = (name: string, stroke: string) => {
    const common = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none" as const, stroke, strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
    switch (name) {
      case "live":
        return (<svg {...common}><circle cx="12" cy="12" r="9" /><polygon points="10,8.5 16,12 10,15.5" fill={stroke} stroke="none" /></svg>);
      case "bell":
        return (<svg {...common}><path d="M18 8.5a6 6 0 0 0-12 0c0 6.3-2 7.5-2 7.5h16s-2-1.2-2-7.5" /><path d="M10.3 19.5a2 2 0 0 0 3.4 0" /></svg>);
      case "notice":
        return (<svg {...common}><path d="M3 10.5v3" /><path d="M6.5 9.2 18 4.5v15L6.5 14.8z" /><path d="M9.5 15.5v2.3a1.8 1.8 0 0 0 3.6 0v-1" /></svg>);
      case "box":
        return (<svg {...common}><path d="M21 8 12 3.5 3 8v8l9 4.5 9-4.5z" /><path d="M3 8l9 4.5L21 8" /><path d="M12 12.5V20" /></svg>);
      case "user":
        return (<svg {...common}><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20.5c0-3.8 3.3-5.7 7.5-5.7s7.5 1.9 7.5 5.7" /></svg>);
      case "chat":
        return (<svg {...common}><path d="M21 11.6a8.4 8.4 0 0 1-8.6 8.2c-1.5 0-2.9-.35-4.1-1L3 20l1.2-4A8.2 8.2 0 1 1 21 11.6z" /></svg>);
      case "refresh":
        return (<svg {...common}><path d="M20 11.5a8 8 0 1 0-2.2 6" /><path d="M20 5.5v6h-6" /></svg>);
      default:
        return null;
    }
  };

  // [2026-10-25 사장님 「PC는 오른쪽에 담은 상품 쫙 — 마켓오리진처럼」] PC 모양에서만 상품 목록 오른쪽에 붙어 다니는 칸.
  //   보여주기 + 기존 버튼만: 삭제 = 주문서 시트와 같은 guardChatItem→removeItem, 「주문서 확인」 = 하단 바와 같은 setOrderSheetOpen.
  //   담기·선점·금액 계산·제출 무접촉(합계는 하단 바와 같은 식, 표시만).
  const openOrderSheetFromPanel = () => {
    setOrderSheetOpen(true);
    window.setTimeout(() => document.getElementById("orderSheetSection")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const renderPcCartPanel = () => {
    const panelTotal = selectedItemEntries.reduce((sum, { item }) => sum + toNumber(item.product_price) * toNumber(item.qty), 0);
    const panelQty = selectedItemEntries.reduce((sum, { item }) => sum + toNumber(item.qty), 0);
    const empty = selectedItemEntries.length === 0;
    return (
      <aside aria-label="담은 상품" style={{ width: "320px", flexShrink: 0, position: "sticky", top: "84px", alignSelf: "flex-start", border: "1px solid #E5E5E5", borderRadius: "16px", background: "#FFFFFF", display: "flex", flexDirection: "column", maxHeight: "calc(100vh - 108px)" }}>
        <div style={{ padding: "16px 16px 12px", borderBottom: "1px solid #E5E5E5", display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "8px" }}>
          <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 700, color: "#111111" }}>담은 상품</h2>
          {!empty ? <span style={{ fontSize: "13px", color: "#707072" }}>{selectedItemEntries.length}종 · {panelQty}개</span> : null}
        </div>
        {empty ? (
          <div style={{ padding: "32px 16px", textAlign: "center" }}>
            <p style={{ margin: 0, fontSize: "15px", fontWeight: 600, color: "#111111" }}>아직 담은 상품이 없어요</p>
            <p style={{ margin: "6px 0 0", fontSize: "13px", color: "#707072", lineHeight: 1.6 }}>상품의 [+ 담기]를 눌러 담아 주세요.</p>
            {isBroadcastOn && chatUiEnabled && chatShowFind ? (
              <button type="button" onClick={() => { setChatFindOpen(true); openOrderSheetFromPanel(); }} style={{ marginTop: "16px", minHeight: "40px", padding: "0 16px", border: "1px solid #CACACB", borderRadius: "9999px", background: "#FFFFFF", fontSize: "14px", fontWeight: 600, color: "#111111", cursor: "pointer", fontFamily: "inherit" }}>채팅주문 하셨나요?</button>
            ) : null}
          </div>
        ) : (
          <>
            <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
              {selectedItemEntries.map(({ item, index }) => {
                const matched = findMatchedBroadcastProduct(item, broadcastProducts);
                const imageUrl = matched ? orderItemDisplayImage(matched, item) : getOrderItemImageUrl(item);
                const optionText = [normalizeEmptyProductOptionValue(item.color), normalizeEmptyProductOptionValue(item.size)].filter(Boolean).join(" / ");
                const qty = toNumber(item.qty);
                return (
                  <div key={`pc-cart-${index}`} style={{ display: "flex", gap: "12px", padding: "12px 16px", borderBottom: "1px solid #F0F0F0" }}>
                    <div style={{ width: "56px", height: "56px", flexShrink: 0, background: "#F5F5F5", overflow: "hidden" }}>
                      {imageUrl ? <img src={imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : null}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: "15px", fontWeight: 600, color: "#111111", lineHeight: 1.35, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden", wordBreak: "keep-all" }}>{item.product_name}</div>
                      {optionText ? <div style={{ marginTop: "2px", fontSize: "13px", color: "#707072" }}>{optionText}</div> : null}
                      <div style={{ marginTop: "4px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <span style={{ fontSize: "13px", color: "#707072" }}>{qty}개 · <b style={{ fontSize: "15px", fontWeight: 700, color: "#111111" }}>{(toNumber(item.product_price) * qty).toLocaleString()}원</b></span>
                        <button type="button" onClick={() => guardChatItem(item, `${item.product_name} · ${qty}개 삭제`, "삭제할게요", () => removeItem(index))} aria-label={`${item.product_name} 삭제`} style={{ minHeight: "32px", padding: "0 8px", border: "none", background: "transparent", fontSize: "13px", color: "#707072", textDecoration: "underline", cursor: "pointer", fontFamily: "inherit" }}>삭제</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ padding: "16px", borderTop: "1px solid #E5E5E5" }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                <span style={{ fontSize: "15px", color: "#111111" }}>상품 금액</span>
                <span style={{ fontSize: "20px", fontWeight: 700, color: "#111111" }}>{panelTotal.toLocaleString()}원</span>
              </div>
              <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#707072" }}>배송비는 주문서에서 계산돼요.</p>
              <button type="button" onClick={openOrderSheetFromPanel} style={{ marginTop: "12px", width: "100%", minHeight: "52px", border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>주문서 확인</button>
            </div>
          </>
        )}
      </aside>
    );
  };

  // [2026-09-20] 상단 띠(공지·밴드)가 하나라도 떠 있는지 — 앱설치 배너를 접는 판단에만 쓴다. 표시 전용.
  const noticeStripOn = Boolean(hasSavedInfo && topNoticeId && topNoticeTitle.trim());
  const bandStripOn = Boolean(hasSavedInfo && popupBandUrl);
  const topStripOn = noticeStripOn || bandStripOn;

  return (
    <OrderPageShell tone={uiV2 ? "v2" : undefined} edge16={uiS7} wide={uiPc}>
      {liveBootCover && !liveWatchShown ? (
        <div role="status" aria-label="화면 준비 중" style={{ position: "fixed", inset: 0, zIndex: 60, background: "#000000", color: "#E5E5E5", display: "flex", flexDirection: "column", gap: 16, alignItems: "center", justifyContent: "center", fontSize: "15px" }}>
          <span>화면 준비 중…</span>
          {liveBootSlow ? <button type="button" onClick={() => window.location.reload()} style={{ border: "1px solid #666", borderRadius: 24, padding: "10px 20px", background: "#222", color: "#fff", cursor: "pointer" }}>다시 불러오기</button> : null}
        </div>
      ) : null}
      <style>{`@keyframes shimmer{0%,100%{opacity:1}50%{opacity:0.6}}.ruru-cat-scroll::-webkit-scrollbar{display:none}@keyframes ruruLivePing{0%{transform:scale(1);opacity:.6}100%{transform:scale(2.8);opacity:0}}@keyframes ruruNudge{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}@keyframes ruruLiveRing{0%{transform:scale(1);opacity:.8}100%{transform:scale(1.7);opacity:0}}@keyframes ruruLiveBlink{0%,100%{opacity:1}50%{opacity:.45}}@media (prefers-reduced-motion: reduce){.ruru-live-ping,.ruru-nudge-arrow,.ruru-live-ring,.ruru-live-blink{animation:none!important}}`}</style>
      {hasSavedInfo && <TopCustomerNav />}
      {/* [2026-09-20 실측] 손님 첫 화면에서 상품이 보이기까지 상단 «껍데기»가 388px였다.
          (헤더 59 + 앱설치 47 + 공지 41 + 밴드 40 + 방송카드 166 + 검색·정렬·배송비 ~130)
          폰 한 화면이 700px 남짓인데 상품이 거의 안 보인다.
          · 밴드 띠는 접지 않는다 — 2026-08-30 사장님 확정 기준(접었더니 밴드가 아예 안 보였음)
          · 대신 앱설치 배너를 접는다. 7일 쿨다운이 있어 다음에 또 뜨고,
            주문완료 화면에도 설치 유도(__ruruPwaPrompt)가 따로 있다.
          · 서비스워커 등록·설치 프롬프트 수집은 계속 돌아간다(hidden prop). */}
      <PWAInstallBanner hidden={topStripOn} />

      {/* [2026-08-30] 공지 띠 — 전체 공지는 팝업으로 화면을 덮지 않고 여기에 계속 둔다.
          · 손님은 닫을 필요가 없다 → 바로 상품을 본다
          · 스크롤을 올리면 공지는 언제나 그 자리에 있다
          · 「자세히」를 누르면 기존 팝업(전문)이 그대로 열린다
          띠는 최대 두 개까지만 — 앱설치 배너가 떠 있으면 밴드 띠는 접는다(상품이 안 보이면 주문이 준다). */}
      {/* [㊴] 6단계: 공지는 아래 방송 상태 상자 안 한 줄로 옮김 — 상자가 아직 없을 때(방송 정보 로딩 전)만 이 띠를 그대로 둔다 */}
      {noticeStripOn && !(uiS6 && broadcastLoaded) ? (
        <div style={uiV2 ? { background: "#F5F5F5", color: "#111111", borderBottom: "1px solid #E5E5E5" } : { background: popupNoticeColor, color: "#fff" }}>
          <div style={{ margin: "0 auto", width: "100%", maxWidth: pageMax, display: "flex", alignItems: "center", gap: "8px", padding: "7px 12px" }}>
            <span style={{ flexShrink: 0, fontSize: "14px" }}>{uiS5 ? <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block" }}><path d="M4 10v4h3l6 4V6L7 10z" /><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5" /></svg> : "📢"}</span>
            <button
              type="button"
              onClick={openNoticeBox}
              style={uiV2 ? { minWidth: 0, flex: 1, textAlign: "left", border: "none", background: "none", padding: 0, cursor: "pointer", color: "#111111", fontSize: "14px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : { minWidth: 0, flex: 1, textAlign: "left", border: "none", background: "none", padding: 0, cursor: "pointer", color: "#fff", fontSize: "12.5px", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {noticeBarText}
            </button>
            <button
              type="button"
              onClick={openNoticeBox}
              style={uiV2 ? { flexShrink: 0, border: "1px solid #CACACB", background: "#FFFFFF", color: "#111111", borderRadius: "9999px", padding: "5px 12px", fontSize: "13px", fontWeight: 600, cursor: "pointer" } : { flexShrink: 0, border: "none", background: "rgba(255,255,255,0.22)", color: "#fff", borderRadius: "999px", padding: "5px 11px", fontSize: "11px", fontWeight: 800, cursor: "pointer" }}
            >
              자세히
            </button>
          </div>
        </div>
      ) : null}

      {/* 밴드 가입 띠 — 사장님 실측: 노출하면 은근히 많이 가입한다.
          팝업(하루 한 번 몇 초)보다 여기가 접속해 있는 내내 보인다. 닫기는 막지 않는다. */}
      {/* [㊴] 6단계: 네이버밴드 띠는 첫 화면에서 뺌(문의 창·주문내역 창·접속 공지의 밴드 버튼은 그대로) */}
      {bandStripOn && !uiS6 ? (
        <div style={uiV2 ? { background: "#FFFFFF", borderBottom: "1px solid #E5E5E5" } : { background: "#EAFBEF", borderBottom: "1px solid #CDEBD7" }}>
          {/* [2026-08-31 사장님 지적] 위 공지 띠처럼 칸 아무 데나 눌러도 밴드로 이동한다 */}
          <a
            href={popupBandUrl}
            target="_blank"
            rel="noreferrer"
            onClick={openBandInApp}
            style={{ margin: "0 auto", width: "100%", maxWidth: pageMax, display: "flex", alignItems: "center", gap: "8px", padding: "6px 12px", textDecoration: "none" }}
          >
            <span style={{ flexShrink: 0, fontSize: "16px" }}>{uiS5 ? <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block" }}><path d="M4 6.5h16v9H9l-5 3.5z" /></svg> : "🟢"}</span>
            {/* [2026-08-31 사장님 지적] 방송 알림은 사이트 자체 기능 — 밴드는 밴드대로 소개한다 */}
            <span style={uiV2 ? { minWidth: 0, flex: 1, fontSize: "13px", fontWeight: 600, color: "#111111", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : { minWidth: 0, flex: 1, fontSize: "12px", fontWeight: 800, color: "#0B5A24", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              루루동이 네이버밴드 <span style={uiV2 ? { fontWeight: 400, color: "#707072" } : { fontWeight: 700, color: "#3E8354" }}>— 택배송장 · 후기이벤트 · 공지</span>
            </span>
            <span style={uiV2 ? { flexShrink: 0, background: "#FFFFFF", color: "#111111", border: "1px solid #CACACB", borderRadius: "9999px", padding: "5px 14px", fontSize: "13px", fontWeight: 600 } : { flexShrink: 0, background: "#03C75A", color: "#fff", borderRadius: "999px", padding: "5px 13px", fontSize: "11px", fontWeight: 800, boxShadow: "0 1px 3px rgba(3,199,90,0.35)" }}>
              가입
            </span>
          </a>
        </div>
      ) : null}

      {/* 접속 팝업 공지 — 카톡 로그인 후 주문서 첫 화면에 표시. 밴드 바로가기 + 24시간 안 보기 + 확인. 모든 모바일 대응. */}
      {popupOpen && hasSavedInfo && !liveWatchShown && !liveBootCover ? (
        <div
          onClick={() => setPopupOpen(false)}
          style={s5s({ position: "fixed", inset: 0, zIndex: 3000, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" })}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={s5s({ width: "100%", maxWidth: "380px", maxHeight: "88vh", display: "flex", flexDirection: "column", background: "#fff", borderRadius: "22px", boxShadow: "0 24px 70px rgba(0,0,0,0.32)", overflow: "hidden", border: `2.5px solid ${popupNoticeColor}` })}
          >
            {/* 색상 헤더 바 (제목 비우면 안 뜸) */}
            {popupNoticeTitle.trim() ? (
              <div style={uiS5 ? { background: "#111111", color: "#FFFFFF", padding: "15px 18px", fontSize: "19px", fontWeight: 700, textAlign: "center" } : { background: popupNoticeColor, color: "#fff", padding: "15px 18px", fontSize: "19px", fontWeight: 800, textAlign: "center", letterSpacing: "0.3px" }}>{popupNoticeTitle}</div>
            ) : null}
            <div style={s5s({ padding: "20px 18px 6px", overflowY: "auto" })}>
              {/* 점선 테두리 콘텐츠 박스 */}
              <div
                style={s5s({
                  background: `${popupNoticeColor}0D`,
                  border: `1.5px dashed ${popupNoticeColor}66`,
                  borderRadius: "16px",
                  padding: "18px 16px",
                  fontSize: popupNoticeFontSize === "xlarge" ? "21px" : popupNoticeFontSize === "large" ? "19px" : "17px",
                  fontWeight: 600,
                  color: "#1A1A1A",
                  lineHeight: 1.85,
                  whiteSpace: "pre-wrap",
                  textAlign: "center",
                  wordBreak: "keep-all",
                })}
              >
                {/* [2026-07-29] 문구 안에 --- 만 있는 줄 → 그 자리에 가로 구분선.
                    구분선이 없으면 통짜 문구 1개라 기존과 동일하게 보임(회귀 0). */}
                {popupNoticeText
                  .split(/^[ \t]*[-─—]{3,}[ \t]*$/m)
                  .map((segment, index) => (
                    <div key={index}>
                      {index > 0 ? (
                        <div
                          style={s5s({
                            height: "1px",
                            background: `${popupNoticeColor}40`,
                            margin: "14px -4px",
                          })}
                        />
                      ) : null}
                      <div>{segment.replace(/^\n+|\n+$/g, "")}</div>
                    </div>
                  ))}
              </div>
            </div>
            <div style={s5s({ padding: "18px 22px 22px", display: "flex", flexDirection: "column", gap: "10px" })}>
              {popupBandUrl ? (
                <a
                  href={popupBandUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={openBandInApp}
                  style={uiS5 ? { display: "flex", alignItems: "center", justifyContent: "center", gap: "7px", height: "52px", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", border: "1px solid #CACACB", fontSize: "16px", fontWeight: 600, textDecoration: "none" } : { display: "flex", alignItems: "center", justifyContent: "center", gap: "7px", height: "54px", borderRadius: "13px", background: "#03C75A", color: "#fff", fontSize: "16px", fontWeight: 800, textDecoration: "none" }}
                >
                  {uiS5 ? "루루동이 밴드 바로가기" : "👉 루루동이 밴드 바로가기"}
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => setPopupOpen(false)}
                style={uiS5 ? { height: "52px", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", border: "none", fontSize: "16px", fontWeight: 600, cursor: "pointer" } : { height: "54px", borderRadius: "13px", background: popupNoticeColor, color: "#fff", border: "none", fontSize: "16px", fontWeight: 800, cursor: "pointer" }}
              >
                확인
              </button>
              {/* [2026-08-30 사장님 요청] 공지를 닫아도 다시 볼 곳으로 안내한다.
                  누르면 오른쪽 아래 🔔 쪽지함이 열린다(공지 + 내 쪽지가 한자리). */}
              <button
                type="button"
                onClick={() => {
                  setPopupOpen(false);
                  try { window.dispatchEvent(new Event("ruru-open-notice-box")); } catch { /* 무시 */ }
                }}
                style={s5s({ height: "46px", borderRadius: "13px", background: "#fff", color: popupNoticeColor, border: `1.5px solid ${popupNoticeColor}`, fontSize: "14px", fontWeight: 800, cursor: "pointer" })}
              >
                {uiS5 ? "공지 · 쪽지 전체보기" : "📬 공지 · 쪽지 전체보기"}
              </button>
              {/* [2026-08-30] 「24시간 동안 열지 않기」 삭제.
                  이제 이 팝업은 처음 들어온 손님에게만 1회 뜬다 — 안 눌러도 다시 안 뜬다.
                  대신 공지는 화면 맨 위 띠에 계속 남는다(놓칠 일이 없다).
                  ※ 예전에 이 버튼을 눌러둔 손님의 값(ruru_popup_notice_hide_until)은
                    지금도 존중한다(위 불러오기에서 계속 확인한다). */}
              <div style={s5s({ paddingTop: "2px", textAlign: "center", fontSize: "12px", fontWeight: 700, color: "#A99BA0", lineHeight: 1.6 })}>
                이 공지는 화면 맨 위에 계속 있어요
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* [2026-11-01] 안내 팝업 — 다른 팝업(접속 공지·주문 방법·구매 동의)이 닫힌 뒤에 뜬다. */}
      <PromoPopup
        cfg={hasSavedInfo ? promoPopupConfig : null}
        blocked={(popupOpen && !liveWatchShown) || (howToOpen && !liveWatchShown) || purchaseConsentOpen || (liveWatchShown && liveGuideOpen) || liveBootCover}
      />

      {purchaseConsentOpen ? (
        <OrderPurchaseConsentModal
          config={purchaseConsentConfig}
          submitting={submitting}
          onCancel={cancelPurchaseConsent}
          onConfirm={confirmPurchaseConsent}
        />
      ) : null}

      <CustomerPointGiftPopup />

      {/* [2026-08-12 리뉴얼 2단계] P3. 방송 영역 — 영상 임베드 삭제.
          손님이 유튜브 앱에서 방송을 보다 이 페이지로 오면 폰이 알아서 미니플레이어(PIP)를 띄운다.
          우리 페이지는 주문에만 집중: 방송 OFF=예고 배너 / 방송 ON=검은 스트립 2줄. */}
      {hasSavedInfo && broadcastLoaded ? (
        <section data-theme-live-section="true" style={{ margin: "8px auto 0", width: "100%", maxWidth: pageMax, padding: uiS7 ? "0 0 12px" : "0 14px 12px" }}>
          {themePreview === "winter" ? <><ChristmasSnow /><div style={{ height: "6px" }} /><ChristmasBanner /></> : null}
          {/* [2026-12-27] 새해 테마 — 머리말 아래 복슬 양·2027·남은 날 풍경(화면 끝까지) */}
          {themePreview === "newyear" ? <NewYearBanner /> : null}
          {!isBroadcastOn ? (
            /* [2026-09-20] 방송 전 카드 — 166px였다. 하는 일이 ①상태 알림 ②방송알림 신청 두 개인데,
                 이미 알림을 신청한 손님에게는 ②가 «알림 받는 중 ✓» 라는 40px짜리 표시로만 남아 자리만 먹었다.
                 → 신청 전에는 지금처럼 제대로 권하고, 신청한 손님에게는 한 줄 띠로 접는다.
                 「🛍 쇼핑몰 모드」 머리말은 우리 내부 용어라 손님은 뜻을 모른다 → 삭제.
                 알림 신청 동작·시트(setAlertSheetOpen)·유튜브 열기는 그대로. */
            liveAlertOptin ? (
              uiS6 && noticeStripOn ? (
              <div style={{ background: "#F5F5F5", borderRadius: "16px", padding: "10px 14px", color: "#111111" }}>
              {uiS6 && noticeStripOn ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px", paddingBottom: "10px", borderBottom: false ? "1px solid rgba(255,255,255,0.2)" : "1px solid #E5E5E5" }}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M4 10v4h3l6 4V6L7 10z" /><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5" /></svg>
                  <button type="button" onClick={openNoticeBox} style={{ minWidth: 0, flex: 1, textAlign: "left", border: "none", background: "none", padding: 0, minHeight: "40px", cursor: "pointer", color: "inherit", fontSize: "14px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: "inherit", ...(uiS7 ? { wordBreak: "keep-all" as const } : {}) }}>{noticeBarText}</button>
                  <button type="button" onClick={openNoticeBox} style={{ flexShrink: 0, height: "40px", border: false ? "1px solid rgba(255,255,255,0.5)" : "1px solid #CACACB", background: false ? "transparent" : "#FFFFFF", color: "inherit", borderRadius: "9999px", padding: "0 12px", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>자세히</button>
                </div>
              ) : null}
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ flexShrink: 0, fontSize: "15px" }}>{uiS5 ? <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block" }}><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></svg> : "🛍"}</span>
                <div style={uiV2 ? { minWidth: 0, flex: 1, fontSize: "14px", fontWeight: 600, lineHeight: 1.5, ...(uiS7 ? { wordBreak: "keep-all" as const } : {}) } : { minWidth: 0, flex: 1, fontSize: "12.5px", fontWeight: 800, lineHeight: 1.45 }}>
                  방송 전이에요{productListState === "loading" || instantReadyCount > 0 ? <> · 아래 상품{productListState === "loading" ? "은" : ` ${instantReadyCount}개는`} <b>바로 구매</b> 가능</> : null}
                  {nextLiveText ? <div style={uiV2 ? { fontSize: "13px", fontWeight: 400, color: "#707072" } : { fontSize: "11.5px", fontWeight: 700, opacity: 0.88 }}>다음 라이브 · {nextLiveText}</div> : null}
                </div>
                {uiV2 ? null : (
                <button type="button" onClick={() => setAlertSheetOpen(true)} style={uiV2 ? { flexShrink: 0, height: "40px", padding: "0 12px", border: "1px solid #CACACB", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "13px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" } : { flexShrink: 0, height: "30px", padding: "0 10px", border: "1px solid rgba(255,255,255,0.45)", borderRadius: "999px", background: "rgba(255,255,255,0.14)", color: "#fff", fontSize: "11px", fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}>{uiS5 ? "알림 받는 중 ✓" : "🔔 알림 받는 중 ✓"}</button>
                )}
                {!uiV2 && broadcastYoutubeUrl ? (
                  <button type="button" aria-label="유튜브 채널 열기" onClick={() => openYoutubeApp(broadcastYoutubeUrl)} style={uiV2 ? { flexShrink: 0, width: "36px", height: "36px", border: "1px solid #CACACB", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "13px", fontWeight: 600, cursor: "pointer" } : { flexShrink: 0, width: "30px", height: "30px", border: "1px solid rgba(255,255,255,0.45)", borderRadius: "999px", background: "transparent", color: "#fff", fontSize: "11px", fontWeight: 900, cursor: "pointer" }}>▶</button>
                ) : null}
                </div>
              </div>
              ) : (
              <div style={uiV2 ? { display: "flex", alignItems: "center", gap: "8px", background: "#F5F5F5", borderRadius: "16px", padding: "10px 14px", color: "#111111" } : { display: "flex", alignItems: "center", gap: "8px", background: "linear-gradient(135deg,#7A1E47,#9A3560)", borderRadius: "14px", padding: "10px 13px", color: "#fff" }}>
                <span style={{ flexShrink: 0, fontSize: "15px" }}>{uiS5 ? <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block" }}><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></svg> : "🛍"}</span>
                <div style={uiV2 ? { minWidth: 0, flex: 1, fontSize: "14px", fontWeight: 600, lineHeight: 1.5, ...(uiS7 ? { wordBreak: "keep-all" as const } : {}) } : { minWidth: 0, flex: 1, fontSize: "12.5px", fontWeight: 800, lineHeight: 1.45 }}>
                  방송 전이에요{productListState === "loading" || instantReadyCount > 0 ? <> · 아래 상품{productListState === "loading" ? "은" : ` ${instantReadyCount}개는`} <b>바로 구매</b> 가능</> : null}
                  {nextLiveText ? <div style={uiV2 ? { fontSize: "13px", fontWeight: 400, color: "#707072" } : { fontSize: "11.5px", fontWeight: 700, opacity: 0.88 }}>다음 라이브 · {nextLiveText}</div> : null}
                </div>
                {uiV2 ? null : (
                <button type="button" onClick={() => setAlertSheetOpen(true)} style={uiV2 ? { flexShrink: 0, height: "40px", padding: "0 12px", border: "1px solid #CACACB", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "13px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" } : { flexShrink: 0, height: "30px", padding: "0 10px", border: "1px solid rgba(255,255,255,0.45)", borderRadius: "999px", background: "rgba(255,255,255,0.14)", color: "#fff", fontSize: "11px", fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}>{uiS5 ? "알림 받는 중 ✓" : "🔔 알림 받는 중 ✓"}</button>
                )}
                {!uiV2 && broadcastYoutubeUrl ? (
                  <button type="button" aria-label="유튜브 채널 열기" onClick={() => openYoutubeApp(broadcastYoutubeUrl)} style={uiV2 ? { flexShrink: 0, width: "36px", height: "36px", border: "1px solid #CACACB", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "13px", fontWeight: 600, cursor: "pointer" } : { flexShrink: 0, width: "30px", height: "30px", border: "1px solid rgba(255,255,255,0.45)", borderRadius: "999px", background: "transparent", color: "#fff", fontSize: "11px", fontWeight: 900, cursor: "pointer" }}>▶</button>
                ) : null}
              </div>
              )
            ) : (
            <div style={uiV2 ? { position: "relative", overflow: "hidden", background: "#F5F5F5", borderRadius: "16px", padding: "16px", color: "#111111" } : { position: "relative", overflow: "hidden", background: "linear-gradient(135deg,#7A1E47,#9A3560)", borderRadius: "18px", padding: "14px", color: "#fff" }}>
              {uiS5 ? null : <span style={{ position: "absolute", right: "-6px", bottom: "-14px", fontSize: "74px", opacity: 0.18, pointerEvents: "none" }}>🛍️</span>}
              {uiS6 && noticeStripOn ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px", paddingBottom: "10px", borderBottom: false ? "1px solid rgba(255,255,255,0.2)" : "1px solid #E5E5E5" }}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M4 10v4h3l6 4V6L7 10z" /><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5" /></svg>
                  <button type="button" onClick={openNoticeBox} style={{ minWidth: 0, flex: 1, textAlign: "left", border: "none", background: "none", padding: 0, minHeight: "40px", cursor: "pointer", color: "inherit", fontSize: "14px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: "inherit", ...(uiS7 ? { wordBreak: "keep-all" as const } : {}) }}>{noticeBarText}</button>
                  <button type="button" onClick={openNoticeBox} style={{ flexShrink: 0, height: "40px", border: false ? "1px solid rgba(255,255,255,0.5)" : "1px solid #CACACB", background: false ? "transparent" : "#FFFFFF", color: "inherit", borderRadius: "9999px", padding: "0 12px", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>자세히</button>
                </div>
              ) : null}
              <div style={uiV2 ? { fontSize: "18px", fontWeight: 700, marginBottom: "4px", ...(uiS7 ? { wordBreak: "keep-all" as const } : {}) } : { fontSize: "17px", fontWeight: 900, marginBottom: "4px" }}>지금은 방송 전이에요</div>
              <div style={uiV2 ? { fontSize: "14px", fontWeight: 400, color: "#39393B", lineHeight: 1.5, ...(uiS7 ? { wordBreak: "keep-all" as const } : {}) } : { fontSize: "12.5px", fontWeight: 700, opacity: 0.92, lineHeight: 1.5 }}>
                {nextLiveText ? <>다음 라이브 · {nextLiveText}<br /></> : null}
                {productListState === "loading" || instantReadyCount > 0 ? <>아래 상품{productListState === "loading" ? "은" : ` ${instantReadyCount}개는`} <b>지금 바로 주문</b>하실 수 있어요{uiS5 ? "" : " 👇"}</> : null}
              </div>
              <div style={{ display: uiV2 ? "none" : "flex", gap: "8px", marginTop: "10px" }}>
                {uiV2 ? null : (
                <button type="button" onClick={() => setAlertSheetOpen(true)} style={uiV2 ? { flex: 1.2, height: "44px", border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "15px", fontWeight: 600, cursor: "pointer" } : { flex: 1.2, height: "40px", border: "none", borderRadius: "12px", background: "#fff", color: "#7A1E47", fontSize: "13px", fontWeight: 900, cursor: "pointer" }}>
                  {uiS5 ? "방송 알림 받기" : "🔔 방송 알림 받기"}
                </button>
                )}
                {!uiV2 && broadcastYoutubeUrl ? (
                  <button type="button" onClick={() => openYoutubeApp(broadcastYoutubeUrl)} style={uiV2 ? { flex: 0.8, height: "44px", border: "1px solid #CACACB", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "15px", fontWeight: 600, cursor: "pointer" } : { flex: 0.8, height: "40px", border: "1.5px solid rgba(255,255,255,0.55)", borderRadius: "12px", background: "transparent", color: "#fff", fontSize: "13px", fontWeight: 800, cursor: "pointer" }}>▶ 유튜브 채널</button>
                ) : null}
              </div>
            </div>
            )
          ) : (
            <div style={uiV2 ? { background: "#111111", borderRadius: "16px", padding: "14px", color: "#FFFFFF" } : { background: "#1D1418", borderRadius: "16px", padding: "13px 14px", color: "#fff" }}>
              {uiS6 && noticeStripOn ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px", paddingBottom: "10px", borderBottom: true ? "1px solid rgba(255,255,255,0.2)" : "1px solid #E5E5E5" }}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M4 10v4h3l6 4V6L7 10z" /><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5" /></svg>
                  <button type="button" onClick={openNoticeBox} style={{ minWidth: 0, flex: 1, textAlign: "left", border: "none", background: "none", padding: 0, minHeight: "40px", cursor: "pointer", color: "inherit", fontSize: "14px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: "inherit", ...(uiS7 ? { wordBreak: "keep-all" as const } : {}) }}>{noticeBarText}</button>
                  <button type="button" onClick={openNoticeBox} style={{ flexShrink: 0, height: "40px", border: true ? "1px solid rgba(255,255,255,0.5)" : "1px solid #CACACB", background: true ? "transparent" : "#FFFFFF", color: "inherit", borderRadius: "9999px", padding: "0 12px", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>자세히</button>
                </div>
              ) : null}
              {isBroadcastPaused ? (
                /* [2026-11-29 10:25 사장님] 쉬는 중엔 영상이 지난 방송이라 라이브 아님을 분명히(10:32 방송 화면과 같은 순서·같은 말: 라이브 아님 → 예정 → 구매 가능) */
                <div style={{ display: "inline-flex", alignItems: "center", height: "28px", padding: "0 10px", borderRadius: "9999px", background: "#F5C542", color: "#111111", fontSize: "13px", fontWeight: 700, marginBottom: "8px" }}>지금은 라이브 방송 중이 아니에요</div>
              ) : null}
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
                {/* [2026-11-05 사장님 「라이브 중일 때 움직이는 모습」 — 구아바 참고] 새 모양: 빨간 점 + 퍼져 나가는 물결(동작 줄이기 설정이면 멈춤). 표시만 */}
                {isBroadcastPaused ? (
                  /* [2026-11-09] 잠시 쉬는 중 — 회색 점(물결 없음). 상품·주문은 그대로 */
                  <span aria-hidden="true" style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#9A9A9C", flexShrink: 0 }} />
                ) : uiV2 ? (
                  <span aria-hidden="true" style={{ position: "relative", width: "10px", height: "10px", flexShrink: 0 }}>
                    <span className="ruru-live-ping" style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "#FF3B30", animation: "ruruLivePing 1.4s ease-out infinite" }} />
                    <span style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "#FF3B30" }} />
                  </span>
                ) : <span style={{ width: "9px", height: "9px", borderRadius: "50%", background: "#E8340A", flexShrink: 0, animation: "shimmer 1.2s ease-in-out infinite" }} />}
                <span style={{ fontSize: "14px", fontWeight: 900, whiteSpace: "pre-line" }}>{isBroadcastPaused ? livePausedText : "라이브 방송 중!"}</span>
                <span style={uiV2 ? { marginLeft: "auto", fontSize: "13px", fontWeight: 400, opacity: 0.8 } : { marginLeft: "auto", fontSize: "11.5px", fontWeight: 700, opacity: 0.75 }}>
                  {String(broadcast?.broadcast_public_title || broadcast?.public_title || "").trim() || "루루동이 라이브"}
                </span>
              </div>
              {isBroadcastPaused ? (
                /* [2026-11-09 13:58 사장님 「쉬는 중인데 상품 바로 구매 가능 멘트가 왜 없나」] 방송 상품·담기·주문은 그대로라 손님에게 알려 준다(방송 전 상자와 같은 말투) */
                <div style={uiV2 ? { fontSize: "14px", fontWeight: 400, lineHeight: 1.5, opacity: 0.9, marginTop: "-4px", marginBottom: "10px", wordBreak: "keep-all" as const } : { fontSize: "12.5px", fontWeight: 700, opacity: 0.9, marginTop: "-4px", marginBottom: "10px" }}>
                  {/* [08:18 사장님] 「아래 상품들은 바로 구매 가능」 — 하나면 「상품은」, 여럿이면 「상품들은」 */}
                  아래 상품은 <b>지금도 구매</b>할 수 있어요
                </div>
              ) : null}
              {(() => { const endAt = liveEndAtFor(liveEndPlan, broadcast?.id); return endAt ? <BroadcastEndCountdown endAt={endAt} dark /> : null; })()}
              <OrderBroadcastWatch
                url={broadcastYoutubeUrl}
                orderReady={isAutoLoggedIn}
                embeddedUsable={liveWatchUsable}
                embeddedShown={liveWatchShown}
                paused={isBroadcastPaused}
                onWatchHere={() => chooseLiveView(true)}
              />
              {/* [2026-11-10 사장님] 알림 줄은 새 모양 손님 전원 숨김(16:40 「방송을 하든 안 하든 다 안 나와야」) — 알림은 위 닉네임 옆 종, 코드는 그대로 둠 */}
              <div style={{ display: uiV2 ? "none" : "flex", gap: "8px" }}>
                <button type="button" onClick={() => setAlertSheetOpen(true)} style={uiV2 ? { flex: 1, height: "44px", border: "1px solid rgba(255,255,255,0.5)", borderRadius: "9999px", background: "transparent", color: "#FFFFFF", fontSize: "14px", fontWeight: 600, cursor: "pointer" } : { flex: 1, height: "40px", border: "1.5px solid rgba(255,255,255,0.5)", borderRadius: "11px", background: "rgba(255,255,255,0.1)", color: "#fff", fontSize: "12.5px", fontWeight: 800, cursor: "pointer" }}>
                  {liveAlertOptin ? (uiS5 ? "알림 받는 중 ✓" : "🔔 알림 받는 중 ✓") : (uiS5 ? "다음방송 알림받기" : "🔔 다음방송 알림받기")}
                </button>
              </div>
            </div>
          )}
          {subscribeWaiverOn && !subscribeStatusLoading && !subscribeShouldShow ? (
            /* [2026-11-26] 구독 인증(관리자 통과 포함)한 손님 — 첫 화면에도 「배송비 무료」를 바로 보이게 */
            <div role="status" style={{ marginTop: "10px", display: "flex", gap: "10px", alignItems: "center", background: "#E6F4EC", border: "1.5px solid #007D48", borderRadius: "12px", padding: "12px 14px", color: "#007D48", wordBreak: "keep-all" }}>
              <span aria-hidden="true" style={{ flexShrink: 0, width: "26px", height: "26px", borderRadius: "50%", background: "#007D48", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "15px", fontWeight: 800 }}>✓</span>
              <span style={{ fontSize: "15px", fontWeight: 700, lineHeight: 1.4 }}>{isRemoteAreaShippingAddress && !subscribeConfig.waiveRemote ? (subscribeConfig.remoteFee !== null ? "구독 인증 완료 · 기본 배송비 무료 + 제주·도서산간 추가 배송비 할인" : "구독 인증 완료 · 기본 배송비 무료 (제주·도서산간은 추가 배송비만)") : "구독 인증 완료 · 이번 주문 배송비 무료"}</span>
            </div>
          ) : null}
          {/* [2026-12-08 사장님] 첫 화면 「구독 캡처 인증」 띠 삭제 — 구독은 주문서 제출 창에서 「구독했어요/안 했어요」로만 묻는다 */}
          {/* [2026-11-26] 주문 단계 표시(마켓오리진 참고) — 색 시안 미리보기에서만. 지금 어디쯤인지만 보여 줌(누르는 기능 없음) */}
          {/* [VER3 2026-11-26] 손님 기본 테마가 켜진 뒤 단계 표시가 모든 손님에게 보이던 것 → 시안에 없고 사장님 결정 전이라 ?preview 로 직접 고른 브라우저만 */}
          {themePreview && themePickRef.current?.explicit ? (() => {
            const step = items.some((item) => String(item.product_name || "").trim() && toNumber(item.qty) > 0) ? 2 : 1;
            return (
              <div data-theme-steps="true" aria-label={`주문 단계 ${step}/3`} style={{ display: "flex", gap: "6px", marginTop: "10px" }}>
                {["상품 고르기", "주문서 제출", "결제"].map((label, index) => (
                  <span key={label} data-on={index + 1 === step ? "true" : undefined} style={{ flex: 1, textAlign: "center", padding: "7px 0", borderRadius: "999px", fontSize: "13px", fontWeight: 700, background: index + 1 === step ? "var(--theme-accent, #111111)" : "var(--theme-soft, #F5F5F5)", color: index + 1 === step ? "#FFFFFF" : "#707072" }}>
                    {index + 1}. {label}
                  </span>
                ))}
              </div>
            );
          })() : null}
        </section>
      ) : null}

      {!isAutoLoggedIn && (isEditingCustomerInfo || customerMode === "new") && (
        <section className="rounded-[28px] border border-slate-200 bg-white p-4 shadow-sm">
          <OrderCustomerInfoIntro mode={isEditingCustomerInfo && hasSavedInfo ? "edit" : "check"} />

          <OrderCustomerInfoFormCard
            isEdit={isEditingCustomerInfo && hasSavedInfo}
            youtubeNickname={youtubeNickname}
            customerName={customerName}
            customerPhone={formatPhone(customerPhone)}
            address={address}
            detailAddress={detailAddress}
            onYoutubeNicknameChange={setYoutubeNickname}
            onCustomerNameChange={setCustomerName}
            onCustomerPhoneChange={(value) => setCustomerPhone(normalizePhone(value))}
            onDetailAddressChange={setDetailAddress}
            onOpenAddressSearch={() => openAddressSearch()}
            onCancel={cancelEditCustomerInfo}
            onConfirm={completeEditCustomerInfo}
          />
        </section>
      )}

      {isAutoLoggedIn && (
        <>
          {customerInfoMissing && (
            <section className="mt-3 rounded-[18px] border border-orange-200 bg-orange-50 p-3 text-[13px] font-black leading-relaxed tracking-[-0.04em] text-orange-800">
              배송정보 확인이 필요합니다. 상단 [정보수정]에서 이름, 전화번호, 주소를 먼저 저장해 주세요.
            </section>
          )}

          {/* P4. 상품 목록 — 검색 + 2열 격자 + 페이지네이션 (시안). quickGroupBuyProducts / selectQuickGroupBuyProduct 재사용 */}
          {(() => {
            // 쇼핑몰 닫힘(방송 OFF + shop_open=false)이면 그리드 대신 준비중 안내. 방송 ON이면 무관(항상 그리드).
            if (broadcastLoaded && productListState === "ready" && !isBroadcastOn && (!shopOpen || !groupBuyQuickProductsFromCatalog.some((p) => (p as any)?.in_shop === true))) {
              return (
                <section id="ruru-shop-top" style={{ margin: "12px auto 0", width: "100%", maxWidth: pageMax }}>
                  <div style={s5s({ padding: "44px 26px", textAlign: "center", color: "#7A1E47", fontSize: "16px", fontWeight: 800, border: "1px solid #D9C5CC", borderRadius: "16px", background: "#fff", lineHeight: 1.8 })}>
                    {uiS5 ? "쇼핑몰 준비 중입니다" : "🛍 쇼핑몰 준비 중입니다"}
                    <div style={s5s({ marginTop: "6px", fontSize: "13px", fontWeight: 600, color: "#6E655E" })}>잠시 후 다시 찾아 주세요.</div>
                  </div>
                </section>
              );
            }
            if (productListState === "error") {
              return <section id="ruru-shop-top" role="alert" style={{ margin: "12px auto", maxWidth: pageMax, padding: "30px 20px", textAlign: "center", background: "#fff", borderRadius: "16px" }}>
                <p>상품을 불러오지 못했습니다. 다시 시도해 주세요.</p>
                <button type="button" onClick={() => { void loadBroadcast().catch(() => { setProductListState("error"); setBroadcastLoaded(true); }); }} style={uiV2 ? { marginTop: "12px", height: "48px", padding: "0 24px", borderRadius: "9999px", border: "none", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 600 } : { marginTop: "12px", padding: "12px 20px", borderRadius: "10px", background: "#7A1E47", color: "#fff", fontWeight: 700 }}>다시 불러오기</button>
              </section>;
            }
            // Broadcast metadata alone is not enough: wait for the active mode's products.
            if (!broadcastLoaded || productListState === "loading") {
              return (
                <section id="ruru-shop-top" style={{ margin: "12px auto 0", width: "100%", maxWidth: pageMax }}>
                  <div style={uiV2 ? { padding: "44px 26px", textAlign: "center", color: "#707072", fontSize: "15px", fontWeight: 400, border: "1px solid #E5E5E5", borderRadius: "16px", background: "#FFFFFF" } : { padding: "44px 26px", textAlign: "center", color: "#7A1E47", fontSize: "14px", fontWeight: 700, border: "1px solid #D9C5CC", borderRadius: "16px", background: "#fff" }}>
                    상품을 불러오는 중…
                  </div>
                </section>
              );
            }
            const q = productSearchText.trim();
            // 카테고리 탭: 현재 상품 중 '고객 카테고리 버튼에 표시'가 켜진 항목만 노출.
            // 상품 등록 순서와 무관하게 가나다순으로 정돈한다.
            const presentCats = Array.from(
              new Set(
                quickGroupBuyProducts
                  .filter((p) => {
                    const note = parseProductSuggestionNote((p as any).product_note);
                    return (note as any)?.customer_category_visible !== false;
                  })
                  .map((p) => {
                    const note = parseProductSuggestionNote((p as any).product_note);
                    return String((note as any)?.category ?? (p as any).category ?? (p as any).product_category ?? "").trim();
                  })
                  .filter(Boolean)
              )
            ).sort((a, b) => a.localeCompare(b, "ko", { numeric: true }));
            const categoryTabs = ["전체", ...presentCats];
            // 관리자가 보고 있던 카테고리를 숨긴 순간에도 고객 화면이 빈 목록으로 남지 않게 즉시 '전체'로 대체한다.
            const effectiveCategoryFilter = categoryFilter === "전체" || presentCats.includes(categoryFilter) ? categoryFilter : "전체";
            const filtered = quickGroupBuyProducts.filter((p) => {
              // [조합형 옵션] 세부상품명(예: "탐다오")으로도 대표상품이 검색되게 — 표시 전용
              if (q && !productMatchesSuggestion(p as BroadcastProduct, q) && !comboNamesMatchOrderProduct(p, q)) return false;
              if (effectiveCategoryFilter !== "전체") {
                const note = parseProductSuggestionNote((p as any).product_note);
                if ((note as any)?.customer_category_visible === false) return false;
                const cat = String((note as any)?.category ?? (p as any).category ?? (p as any).product_category ?? "").trim();
                if (cat !== effectiveCategoryFilter) return false;
              }
              return true;
            });
            // [2026-07-10] 정렬 드롭다운 — "기본순"이면 기존 순서(고정 상품 우선 → 방송 진열 순서) 그대로.
            //   그 외에는 표시 순서만 바꾼다(DB의 sort_order·is_pinned는 안 건드림).
            const sorted =
              productSort === "default"
                ? filtered
                : [...filtered].sort((a, b) => {
                    // [2026-09-20 사장님] 「고정하면 고객 페이지에서도 제일 처음 보이게」
                    //   손님이 판매량순·가격순을 직접 골랐어도, «지금 방송에서 소개 중인» 상품은 맨 위에 둔다.
                    //   한 번에 한 개뿐이고 방송이 끝나거나 해제하면 바로 사라진다. 표시 순서만 바뀐다.
                    const pinA = livePinnedProductId && String(a.id ?? "").trim() === livePinnedProductId ? 1 : 0;
                    const pinB = livePinnedProductId && String(b.id ?? "").trim() === livePinnedProductId ? 1 : 0;
                    if (pinA !== pinB) return pinB - pinA;
                    // 가격 필드는 카드 표시(912행 helper)와 동일 기준
                    const pa = Number((a as any).price ?? (a as any).sale_price ?? (a as any).selling_price ?? 0) || 0;
                    const pb = Number((b as any).price ?? (b as any).sale_price ?? (b as any).selling_price ?? 0) || 0;
                    if (productSort === "price_asc") return pa - pb;
                    if (productSort === "price_desc") return pb - pa;
                    // [2026-09-20] 골고루 보기 — 한국시간 «날짜»를 씨앗으로 섞는다.
                    //   하루 동안은 순서가 고정되고(손님이 아까 본 상품을 다시 찾을 수 있게)
                    //   날이 바뀌면 다시 섞여 모든 상품이 언젠가는 위에 올 기회를 갖는다.
                    if (productSort === "mix") return compareMixOrder(a.id, b.id, mixSeedForToday());
                    // [2026-09-20] 판매량순 — products.sold_qty_total(집계 컬럼)만 읽는다. 표시 순서만 바뀐다.
                    //   숫자는 화면에 안 나온다. 쿠팡 「판매량순」·무신사 「판매수량순」과 같은 개념.
                    if (productSort === "sold") {
                      const sa = Number((a as any).sold_qty_total ?? 0) || 0;
                      const sb = Number((b as any).sold_qty_total ?? 0) || 0;
                      if (sa !== sb) return sb - sa;
                      return pb - pa; // 판매량이 같으면 비싼 것 먼저(임의 순서 방지)
                    }
                    // 신상품순 — 등록일 최신 먼저. 쿠팡 「최신순」·무신사 「신상품순」.
                    const ta = Date.parse(String((a as any).created_at || "")) || 0;
                    const tb = Date.parse(String((b as any).created_at || "")) || 0;
                    return tb - ta;
                  });
            // 방송/쇼핑몰 상품 목록은 전부 표시(무한스크롤이 일부 기기에서 10개에서 멈추던 문제 해결).
            //   상품 수(방송 담긴분/카탈로그 ≤ 80)라 한 번에 렌더해도 가벼움.
            // [2026-12-04 사장님 「베베픽 좋은 건 갖다 쓰자」] 품절 상품은 어떤 정렬이든 맨 아래로(베베픽 상품 목록과 같은 방식).
            //   품절 판정은 카드 「품절」 덮개와 같은 isSoldOutOrderProduct(재고관리 ON + 재고 0)만 — 내 장바구니·다른 손님 선점으로는 안 옮긴다(담다가 카드가 튀지 않게).
            //   방송에서 소개 중인 고정 상품은 품절이어도 제자리. 공개예정은 안 옮긴다. 순서 안에서는 원래 순서 유지(안정 정렬). 표시 순서만 — 재고·주문 무관.
            const visibleItems = (() => {
              const live: typeof sorted = [];
              const out: typeof sorted = [];
              for (const p of sorted) {
                const isPinnedNow = Boolean(livePinnedProductId) && String((p as any)?.id ?? "").trim() === livePinnedProductId;
                if (!isPinnedNow && !isComingSoonOrderProduct(p) && isSoldOutOrderProduct(p)) out.push(p); else live.push(p);
              }
              return out.length ? [...live, ...out] : sorted;
            })();
            // [2026-12-04] 카드 사진 위 「N개 담음」 — 내 장바구니(items)에 이 상품을 몇 개 담았는지. 표시 전용(금액·재고·제출 무관).
            const cartQtyByProductId = new Map<string, number>();
            for (const it of items) {
              const pid = String(it?.product_id ?? "").trim();
              const q = Math.max(0, Math.floor(Number(it?.qty) || 0));
              if (pid && q > 0) cartQtyByProductId.set(pid, (cartQtyByProductId.get(pid) || 0) + q);
            }
            return (
              <section id="ruru-shop-top" style={uiPc ? { margin: "12px auto 0", width: "100%", maxWidth: pageMax, scrollMarginTop: "70px", paddingBottom: "48px", display: "flex", alignItems: "flex-start", gap: "32px" } : { margin: "12px auto 0", width: "100%", maxWidth: pageMax, scrollMarginTop: "70px", paddingBottom: "calc(150px + env(safe-area-inset-bottom))" }}>
                <div style={uiPc ? { flex: 1, minWidth: 0 } : undefined}>
                <input
                  value={productSearchText}
                  onChange={(e) => { setProductSearchText(e.target.value); setProductPage(1); setVisibleProductCount(10); }}
                  placeholder={uiS5 ? "상품 이름 검색" : "🔍 상품 이름 검색"}
                  style={uiV2 ? { width: "100%", height: "48px", boxSizing: "border-box", border: "1px solid #CACACB", borderRadius: "24px", padding: "0 18px", fontSize: "16px", fontWeight: 400, color: "#111111", background: "#F5F5F5", outline: "none" } : { width: "100%", height: "48px", boxSizing: "border-box", border: "1px solid #B08794", borderRadius: "14px", padding: "0 16px", fontSize: "15px", fontWeight: 700, color: "#333", outline: "none" }}
                />
                {/* [2026-08-12 리뉴얼 4단계] 카테고리 칩
                    · 실제 등록된 카테고리만 나옴(기존 로직 유지)
                    · 「전체」 빼고 종류가 1개뿐이면 줄 자체를 숨김 — 향수만 파는 날엔 안 보임
                    · 줄바꿈 없이 한 줄 가로 스크롤. 오른쪽 끝 그라데이션으로 "더 있음"을 알림 */}
                {categoryTabs.length > 2 ? (
                  <div style={{ position: "relative", marginTop: "8px" }}>
                    <div
                      style={{ display: "flex", gap: "6px", overflowX: "auto", paddingRight: "26px", scrollbarWidth: "none", msOverflowStyle: "none" }}
                      className="ruru-cat-scroll"
                    >
                      {categoryTabs.map((cat) => {
                        const on = effectiveCategoryFilter === cat;
                        return (
                          <button key={cat} type="button" onClick={() => { setCategoryFilter(cat); setVisibleProductCount(10); }} style={uiV2 ? { flexShrink: 0, height: "44px", padding: "0 18px", borderRadius: "9999px", border: on ? "1px solid #111111" : "1px solid #CACACB", background: on ? "#111111" : "#FFFFFF", color: on ? "#FFFFFF" : "#111111", fontSize: "15px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" } : { flexShrink: 0, height: "36px", padding: "0 16px", borderRadius: "999px", border: on ? "none" : "1px solid #D9C5CC", background: on ? "#7A1E47" : "#fff", color: on ? "#fff" : "#7A1E47", fontSize: "13px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>{cat}</button>
                        );
                      })}
                    </div>
                    <span style={uiV2 ? { position: "absolute", top: 0, right: 0, bottom: 0, width: "26px", background: "linear-gradient(90deg,rgba(255,255,255,0),#FFFFFF)", pointerEvents: "none" } : { position: "absolute", top: 0, right: 0, bottom: 0, width: "26px", background: "linear-gradient(90deg,rgba(253,247,249,0),#FDF7F9)", pointerEvents: "none" }} />
                  </div>
                ) : null}
                {/* [2026-07-10] 상품 수 · 보기전환 · 정렬 — 한 줄.
                    [2026-09-20] 사장님 «왜 저 공간 저따구로 이상해진 거야? 빈 공간 생기고»
                      정렬을 가로 탭으로 바꿨다 되돌리면서 «별도 줄»로 남겨 두 줄이 됐고
                      가운데가 텅 비어 보였다. 원래대로 한 줄로 합친다.
                    정렬 항목·명칭 근거는 productSort 선언부 주석 참고 —
                    쿠팡·무신사·11번가·G마켓 실물 대조 + Baymard 필수 정렬 4종.
                    표시 순서만 바뀐다. DB의 sort_order·is_pinned, 담기·재고·금액은 안 건드린다. */}
                <div style={{ marginTop: "8px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  {/* [2026-09-20 사장님] «총 3개가 너무 왼쪽 구석에 가 있는 거 아니야?»
                      왼쪽 배치 자체는 무신사·29CM·11번가와 같은 «표준»이라 자리는 그대로 둔다.
                      구석처럼 보인 진짜 이유 2가지를 고친다.
                        1) 12px·연회색 글씨가 옆의 36px 박스 둘에 비해 너무 작고 흐려 «떨어져 나간 글자»로 보였다
                           → 같은 36px 높이로 세로 가운데 맞추고, 13px·굵게·진한 색으로 무게를 맞춘다.
                        2) 가운데가 휑했다 → 오른쪽 묶음이 남는 폭을 먹도록 해서 빈 칸을 줄인다(아래 flex:1). */}
                  <span style={uiV2 ? { display: "inline-flex", alignItems: "center", flexShrink: 0, height: "40px", paddingLeft: "2px", fontSize: "14px", fontWeight: 600, color: "#39393B" } : { display: "inline-flex", alignItems: "center", flexShrink: 0, height: "36px", paddingLeft: "2px", fontSize: "13px", fontWeight: 800, color: "#6E655E" }}>총 {visibleItems.length}개</span>
                  {/* [2026-09-20 사장님] «두 박스 크기도 미묘하게 차이나고, 너무 붙어 있는 느낌»
                      실측으로 확인 — 전부 맞는 지적이었다.
                        보기전환 36.0px / 모서리 9px  / 테두리 #D9C5CC
                        정렬     34.0px / 모서리 10px / 테두리 #B08794  ← 높이·모서리·색 전부 달랐다
                        둘 사이 간격 6px
                      → 높이 36px · 모서리 10px · 테두리 #D9C5CC · 글자 12.5px 로 «완전히» 통일.
                        간격은 10px (Material Design의 인접 터치 컨트롤 간격 8dp 이상 권장) */}
                  <div style={{ display: "flex", flex: "1 1 auto", justifyContent: "flex-end", alignItems: "center", gap: "10px", minWidth: 0 }}>
                    {/* [2026-08-12 리뉴얼 4단계] 보기 전환 — 표시 배치만 바뀜(담기·금액·재고 무관)
                        [2026-09-20] 사장님 «저 버튼이 뭔지 모르는 경우도 있을 것 같은데? 타플랫폼도 저래?»
                          → 직접 확인한 결과 쿠팡(PC·모바일)·무신사·11번가 어디에도 보기 전환 버튼이 없다.
                            Baymard도 이 기능은 연구가 없고, 열 수는 «화면 크기 보고 사이트가 알아서» 정하라고 한다.
                            즉 아이콘만 덩그러니 두면 손님은 알 길이 없다(표준이 없어 학습된 적도 없으니).
                          → 기능은 남긴다. 주 고객이 중장년이라 보기 방식 선택은 실제로 쓸모가 있다.
                            대신 아이콘 옆에 «글자»를 붙여 뜻을 못 알아보는 일이 없게 한다.
                            (Baymard도 모호한 라벨이 탐색을 방해한다고 본다)
                        [2026-09-20 2차] 사장님 «2개씩이 크게 보이는 거 아니야? 크게는 작게 보이고»
                          → 맞다. 내가 라벨을 거꾸로 붙였다. 실제 코드(6740행대) 기준:
                              grid = 사진 width:100% · 1:1  → 폰 420px에서 약 167×167px
                              list = 사진 width:84px        →           84×84px
                            「2개씩」 쪽 사진이 정확히 2배 크다. 「크게」를 작은 쪽에 붙여놨던 것.
                        [2026-09-20 3차] 사장님 «1개씩도 따지고 보면 가로로 2개씩 나오잖아?»
                          실측(배포 화면에서 직접 잼):
                            ☰ = 한 줄에 상품 1개 · 사진 84px · 상품당 세로 132px
                            ⊞ = 한 줄에 상품 2개 · 사진 253px(PC 560px 기준, 폰 420px에선 약 167px)
                          상품 «개수»는 1개/2개가 맞다. 사장님이 «가로로 2개»로 보신 건
                          ☰에서 «사진과 글자»가 좌우로 나란히 놓이기 때문이다(6739행 flex).
                          → 개수로 부르면 화면과 어긋나 보인다.
                            둘의 «진짜» 차이는 사진 크기(84 vs 253, 약 3배)이므로 그걸로 부른다.
                            「☰ 작게」 / 「⊞ 크게」 — 짧고, 대비가 명확하고, 실측과 정확히 일치한다.
                            (1차 실수였던 «크게를 작은 쪽에 붙임»은 여기서 바로잡혔다)

                        [2026-09-20 4차] 사장님 «저게 뭔 말인가 모르지 않아? 설명이 없어도 될려나?»
                          NN/g(Nielsen Norman Group) 「Icon Usability」 결론 — 근거 확정:
                            · «아이콘 옆에는 반드시 텍스트 라벨이 있어야 한다»
                            · «hover(툴팁)에 의존하지 마라 — 상호작용 비용이 늘고
                               터치 기기에서는 아예 작동하지 않는다» → title 속성은 해답이 아니다
                            · 진짜 범용 아이콘은 홈 · 프린터 · 돋보기 정도뿐.
                              햄버거(☰)조차 «표준화된 뜻이 없다»고 못박는다
                          → ☰ ⊞ 를 손님이 모르는 건 «정상»이다. 그래서 글자를 붙였고,
                            NN/g 기준으로는 «항상 보이는 글자 라벨»이 곧 설명이다.
                            그 이상(툴팁·별도 안내문)은 필요 없고 화면만 복잡해진다.
                            출처: nngroup.com/articles/icon-usability */}
                    <div style={uiV2 ? { display: "flex", flexShrink: 0, height: "40px", boxSizing: "border-box", border: uiS7 ? "1px solid #E5E5E5" : "1px solid #CACACB", borderRadius: "9999px", overflow: "hidden", background: "#FFFFFF", padding: "1px" } : { display: "flex", flexShrink: 0, height: "36px", boxSizing: "border-box", border: "1px solid #D9C5CC", borderRadius: "10px", overflow: "hidden", background: "#fff" }}>
                      <button type="button" aria-label="사진 작게 보기 — 한 줄에 상품 한 개" onClick={() => changeListView("list")}
                        style={uiV2 ? { display: "inline-flex", alignItems: "center", gap: "3px", height: "100%", padding: "0 12px", border: "none", borderRadius: "9999px", background: listView === "list" ? "#111111" : "#FFFFFF", color: listView === "list" ? "#FFFFFF" : "#111111", fontSize: "14px", fontWeight: 600, cursor: "pointer", lineHeight: 1, whiteSpace: "nowrap", fontFamily: "inherit" } : { display: "inline-flex", alignItems: "center", gap: "3px", height: "100%", padding: "0 9px", border: "none", background: listView === "list" ? "#7A1E47" : "#fff", color: listView === "list" ? "#fff" : "#7A1E47", fontSize: "12.5px", fontWeight: 800, cursor: "pointer", lineHeight: 1, whiteSpace: "nowrap", fontFamily: "inherit" }}>
                        <span style={{ fontSize: "13px" }}>☰</span>작게
                      </button>
                      <button type="button" aria-label="사진 크게 보기 — 한 줄에 상품 두 개" onClick={() => changeListView("grid")}
                        style={uiV2 ? { display: "inline-flex", alignItems: "center", gap: "3px", height: "100%", padding: "0 12px", border: "none", borderRadius: "9999px", background: listView === "grid" ? "#111111" : "#FFFFFF", color: listView === "grid" ? "#FFFFFF" : "#111111", fontSize: "14px", fontWeight: 600, cursor: "pointer", lineHeight: 1, whiteSpace: "nowrap", fontFamily: "inherit" } : { display: "inline-flex", alignItems: "center", gap: "3px", height: "100%", padding: "0 9px", border: "none", borderLeft: "1px solid #EADCE2", background: listView === "grid" ? "#7A1E47" : "#fff", color: listView === "grid" ? "#fff" : "#7A1E47", fontSize: "12.5px", fontWeight: 800, cursor: "pointer", lineHeight: 1, whiteSpace: "nowrap", fontFamily: "inherit" }}>
                        <span style={{ fontSize: "13px" }}>⊞</span>크게
                      </button>
                    </div>
                    <select
                      value={productSort}
                      onChange={(e) => { setProductSort(e.target.value as typeof productSort); setVisibleProductCount(10); }}
                      aria-label="상품 정렬"
                      style={uiV2 ? { minWidth: 0, flex: "1 1 auto", maxWidth: "176px", height: "40px", boxSizing: "border-box", borderRadius: "9999px", border: uiS7 ? "1px solid #E5E5E5" : "1px solid #CACACB", background: "#FFFFFF", color: "#111111", fontSize: "14px", fontWeight: 600, padding: "0 12px", cursor: "pointer", outline: "none", fontFamily: "inherit" } : { minWidth: 0, flex: "1 1 auto", maxWidth: "168px", height: "36px", boxSizing: "border-box", borderRadius: "10px", border: "1px solid #D9C5CC", background: "#fff", color: "#7A1E47", fontSize: "12.5px", fontWeight: 800, padding: "0 6px", cursor: "pointer", outline: "none", fontFamily: "inherit" }}
                    >
                      {/* [㊷ 2026-10-20 사장님 결정] 추천순·인기순이 비슷해 추천순 하나로 — 3개만 보인다.
                          「골고루 보기」(mix)·「판매량순」(sold)·「최신순」(new)은 선택지에서만 뺐다(정렬 계산 코드는 위에 그대로 — 되살리려면 option 줄만 다시 넣으면 된다). */}
                      <option value="default">추천순</option>
                      <option value="price_asc">낮은 가격순</option>
                      <option value="price_desc">높은 가격순</option>
                    </select>
                  </div>
                </div>
                {/* [2026-09-20] 「오늘 N개 나갔어요」 전체 합계 줄 — 삭제했다.
                    사장님 지적: «관리자만 알 수 있는 게 왜 고객 페이지에 떡하니 표시되는데?»
                    맞는 지적이다. 상품별 판매량(무신사 「판매 2천개」)과 달리
                    이건 «상점 전체의 하루 판매 개수» = 영업 정보다. 손님에게 보일 게 아니다.
                    → 고객 화면에 우리 «매출 규모»를 드러내는 숫자는 두지 않는다.
                       남은 숫자 배지는 「N개 남음」 하나뿐이고 그건 재고(상품 상태)지 매출이 아니다. */}
                {/* [2026-09-20 사장님 지시] 「🚚 배송비 4,000원 · …」 안내 줄 — «삭제».
                    · 배송비 자체는 주문서(확인·제출)에서 금액으로 계산되어 그대로 표시된다.
                      목록의 «안내 문구»만 없앤 것이라 거래조건 고지가 빠지는 게 아니다.
                    · 합배송 규칙(같은 방송·기간에 같은 주소면 배송비 한 번만)은
                      공지사항 「📦 배송 · 송장 · 합배송 안내」가 대신한다.
                    · 배송비 «계산» 로직(generalShippingFee·remoteAreaShippingFee·합배송)은
                      하나도 안 건드렸다. 화면에서 문구만 뺐다. */}
                {visibleItems.length === 0 ? (
                  <div style={uiV2 ? { marginTop: "14px", padding: "26px", textAlign: "center", color: "#707072", fontSize: "15px", fontWeight: 400 } : { marginTop: "14px", padding: "26px", textAlign: "center", color: "#999", fontSize: "14px", fontWeight: 700 }}>찾는 상품이 없어요. 아래 직접 입력으로 담아 주세요.</div>
                ) : (
                  <div style={uiV2 ? (listView === "grid"
                    ? { marginTop: "12px", display: "grid", gridTemplateColumns: uiPc ? `repeat(${pcCols}, minmax(0, 1fr))` : "repeat(2, minmax(0, 1fr))", gap: uiPc ? "48px 16px" : "44px 8px", alignItems: "stretch" }
                    : uiPc ? { marginTop: "8px", display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", columnGap: "32px" } : { marginTop: "8px", display: "flex", flexDirection: "column" }) : listView === "grid"
                    ? { marginTop: "10px", display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px", alignItems: "stretch" }
                    : { marginTop: "8px", display: "flex", flexDirection: "column" }}>
                    {visibleItems.map((product) => {
                      const img = pickOrderProductImageUrl(product);
                      const brandGroup = readBrandGroupOrderProduct(product);
                      const pinned = isPinnedOrderProduct(product, livePinnedProductId);
                      const comingSoon = isComingSoonOrderProduct(product);
                      const hidePrice = comingSoon && !(Number(product.price || 0) > 0);
                      const sold = (() => {
                        if (comingSoon || isSoldOutOrderProduct(product)) return true;
                        // 주문서에 담긴 수량 + 다른 고객 홀드(예약) 합산 후 재고 초과 체크
                        const productIdStr = String(product.id ?? "");
                        if (!productIdStr) return false;
                        try {
                          const note = typeof product.product_note === "string" ? JSON.parse(product.product_note) : product.product_note;
                          if (note?.stock_management_enabled !== true) return false;
                          const variants = Array.isArray(note?.stock_variants) ? note.stock_variants : [];
                          const normC = (s: string) => { const t = String(s ?? "").trim(); return t === "없음" ? "" : t; };
                          if (variants.length === 0) {
                            // 총재고(옵션 없는) 상품: 다른 고객 홀드 + 내 주문서 수량 반영
                            const totalStock = Number((product as any)?.stock ?? (product as any)?.total_stock);
                            if (!Number.isFinite(totalStock)) return false;
                            const inCartTotal = items
                              .filter((item) => item.product_id === productIdStr)
                              .reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
                            const reservedTotal = Number(reservedByProduct[productIdStr] || 0);
                            return inCartTotal + reservedTotal >= totalStock;
                          }
                          return variants.every((v: any) => {
                            const maxStock = Number(v.stock ?? 0);
                            const inCart = items
                              .filter((item) => item.product_id === productIdStr && normC(item.color) === normC(String(v.color ?? "")) && normC(item.size) === normC(String(v.size ?? "")))
                              .reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
                            const reserved = Number(reservedByVariant[reservationVariantKey(productIdStr, v.color, v.size)] || 0);
                            return inCart + reserved >= maxStock;
                          });
                        } catch { return false; }
                      })();
                      const badgeType = String((product as unknown as Record<string, unknown>)?.badge_type || "").trim().toLowerCase();
                      const badges =
                        Array.isArray((product as any).badge_types) && (product as any).badge_types.length
                          ? (product as any).badge_types.map((x: any) => String(x).trim().toLowerCase())
                          : badgeType && badgeType !== "none"
                            ? [badgeType]
                            : [];
                      // [2026-12-03 사장님 「상품명 앞에 배지식으로 큼지막하게 [방송접수 필수]」] 상품 폼 「방송 접수 후 구매」(바로 주문 아님) 상품만.
                      //   이름 글자가 아니라 따로 붙는 표시라 카드결제·주문서 복사에 안 섞인다. 판정은 옵션창 빨간 줄과 같은 isInstantOrderProduct. 표시 전용.
                      const needsClaimBadge = !isInstantOrderProduct((parseProductSuggestionNote(product.product_note) as Record<string, unknown> | null)?.order_notice_mode, badges, productNoticeGlobal.mode, (product as any).in_shop);
                      // [2026-09-03 재설계 5단계] 「신상」 자동 — 배지를 안 골라도 자동 표시(표시 전용)
                      // [2026-09-20 사장님] «모든 상품이 잘 팔리는 느낌 들게» → 7일 → 14일 → 30일로 넓힌다.
                      //   «한 개도 안 팔린 상품도 관심을 갖게» — 판매 실적이 없어도 한 달 동안은
                      //   「신상」이라는 자랑거리를 갖는다. 등록일은 사실이라 거짓 표시가 아니다.
                      const createdMsForNew = Date.parse(String((product as any).created_at || ""));
                      const autoNew = Number.isFinite(createdMsForNew) && Date.now() - createdMsForNew < 30 * 24 * 60 * 60 * 1000;
                      // [2026-09-03 재설계 5단계-2] 🔥HOT 자동 — 지금 다른 손님들이 담아둔 수량(실시간 홀드)이 3개 이상이면
                      //   "주문 몰림"으로 보고 자동 표시. 표시 전용 — 저장·재고·주문 로직과 무관.
                      // [2026-09-20 사장님] «제일 많이 팔린 상품은 알아서 HOT/루루픽» — 랜덤이 아니라 판매 순위(사실).
                      //   products.sales_rank_pct = 판매 1개 이상인 상품끼리의 백분위(0 = 1등). 없으면 순위 밖.
                      const salesRankPctRaw = (product as unknown as Record<string, unknown>)?.sales_rank_pct;
                      const salesRankPct = Number.isFinite(Number(salesRankPctRaw)) && salesRankPctRaw !== null ? Number(salesRankPctRaw) : null;
                      const holdingPeople = Math.max(0, Math.floor(Number(holdersByProduct[String(product.id ?? "")]) || 0));
                      // 판매 순위 등급 — 둘은 겹치지 않는다(상위 3%는 「최다판매」만).
                      const isTopSeller = salesRankPct !== null && salesRankPct <= TOP_SELLER_RANK_PCT;
                      const isPopular = salesRankPct !== null && !isTopSeller && salesRankPct <= POPULAR_RANK_PCT;
                      // 「인기」 = 사장님이 직접 단 것 또는 판매 상위 10%.
                      //   실시간 담김은 「여러 명이 담는 중」이 따로 맡으므로 여기선 안 쓴다.
                      const autoHot = badges.includes("hot") || isPopular;
                      // [2026-09-20] 🏆 누적 판매 수량 — products 테이블의 집계 컬럼(sold_qty_total).
                      //   화면에서 orders를 세지 않는다. 컬럼이 없으면 0(배지 안 뜸).
                      const statCol = (k: string) => Math.max(0, Math.floor(Number((product as unknown as Record<string, unknown>)?.[k]) || 0));
                      const soldQty30d = statCol("sold_qty_30d");
                      const repeatBuyers = statCol("repeat_buyer_count");
                      // 「급상승」 = 최근 30일 2개 이상 «또는» 오늘(이번 방송)에 팔렸음.
                      //   방송이 하루 단위라 30일 집계만으론 오늘 올린 상품이 영영 못 받는다(사장님 지적).
                      const soldRecent = soldQty30d >= SOLD_RECENT_MIN_QTY || liveTrendingIds.has(String(product.id ?? ""));
                      // [㉜] 새 모양 「N개 남음」 — 10개 이하일 때만 가격 근처 빨간 글씨(이모지·배지 없음). 계산은 기존 함수 그대로.
                      const lowTextV2 = uiV2 && !sold ? (() => {
                        const pid = String(product.id ?? "");
                        const opts = lowStockOptionsOrderProduct(product, (c, z) => Number(reservedByVariant[reservationVariantKey(pid, c, z)] || 0), 10);
                        if (opts.length > 0) {
                          const isCombo = Boolean(readComboInfoOrderProduct(product));
                          const EMPTY = new Set(["", "기본", "없음", "단일", "-"]);
                          const nameOf = (o: { label: string; color: string; size: string }) => {
                            if (isCombo) return String(o.label).replace(/\s*\/\s*없음\s*/g, "").trim();
                            const c = EMPTY.has(String(o.color || "").trim()) ? "" : String(o.color).trim();
                            const z = EMPTY.has(String(o.size || "").trim()) ? "" : String(o.size).trim();
                            if (z && c) return `${c} ${z} 사이즈`;
                            if (z) return `${z} 사이즈`;
                            return c;
                          };
                          return `${[...opts].sort((a, b) => a.stock - b.stock).slice(0, 2).map((o) => `${nameOf(o)} ${o.stock}개`.trim()).join(" · ")} 남음`;
                        }
                        const remain = lowStockRemainOrderProduct(product, Number(reservedByProduct[pid] || 0), 10);
                        return remain !== null ? `${remain}개 남음` : null;
                      })() : null;
                      return (
                        <div
                          key={String(product.id)}
                          className="ruru-customer-product-card" data-at="card" data-at-pid={String(product.id ?? "")}
                          onClick={uiS6 && !sold ? (event) => {
                            if ((event.target as HTMLElement).closest("button, a, input, select, textarea, label")) return;
                            selectQuickGroupBuyProduct(product as BroadcastProduct);
                          } : undefined}
                          style={uiV2 ? (listView === "grid"
                            ? { display: "flex", flexDirection: "column", padding: 0, background: "transparent" }
                            : { padding: "16px 0", borderBottom: "1px solid #E5E5E5" }) : listView === "grid"
                            ? { display: "flex", flexDirection: "column", padding: "10px", borderRadius: "14px", background: "#fff", border: isBroadcastOn && pinned ? "1.5px solid #7A1E47" : "1px solid #EFE6DE", boxShadow: isBroadcastOn && pinned ? "0 4px 16px rgba(122,30,71,0.10)" : "none" }
                            : isBroadcastOn && pinned
                            ? { padding: "12px", margin: "8px 0 12px", borderRadius: "14px", border: "1.5px solid #7A1E47", background: "#FDF3F7", boxShadow: "0 4px 16px rgba(122,30,71,0.10)" }
                            : { padding: "13px 0", borderBottom: "0.5px solid #E5E1DC" }}
                        >
                          {/* [2026-09-22 사장님] 「라이브소개중 글씨 중복 아니야? 위에꺼를 삭제하는게 어떨지?」
                                카드 위 「● 지금 방송에서 소개 중」 줄을 삭제했다 — 바로 아래 사진에 붙는
                                「● 라이브 소개중」 빨간 배지와 «같은 말»이라 한 카드에 두 번 나왔다.
                                남는 신호: 사진 위 빨간 배지 + 카드 자주색 테두리·분홍 배경 + 목록 맨 위 정렬.
                                ⚠ 되살리지 말 것(중복). 문구를 바꾸고 싶으면 사진 배지 쪽(「라이브 소개중」)을 고친다. */}
                          <div style={uiV2 ? (listView === "grid"
                            ? { position: "relative", display: "flex", flexDirection: "column", gap: "8px", alignItems: "stretch", flex: 1, minWidth: 0 }
                            : { display: "flex", gap: "12px", alignItems: "flex-start" }) : listView === "grid"
                            ? { display: "flex", flexDirection: "column", gap: "8px", alignItems: "stretch", flex: 1, minWidth: 0 }
                            : { display: "flex", gap: "12px", alignItems: "center" }}>
                          <CustomerPressButton aria-label={uiS6 && !sold ? `${String(product.product_name || "상품")} 옵션 보기` : `${String(product.product_name || "상품")} 사진 확대`} disabled={uiS6 && !sold ? false : (!img || comingSoon)} onClick={() => { if (uiS6 && !sold) { selectQuickGroupBuyProduct(product as BroadcastProduct); return; } if (comingSoon) return; if (img) openLightbox(img, [img], String(product.product_name || "상품")); }} style={uiV2 ? (listView === "grid"
                            ? { border: 0, padding: 0, position: "relative", width: "100%", aspectRatio: "1 / 1", borderRadius: 0, background: "#F5F5F5", overflow: "hidden", cursor: img ? "zoom-in" : "default" }
                            : { border: 0, padding: 0, position: "relative", flexShrink: 0, width: "104px", height: "104px", borderRadius: 0, background: "#F5F5F5", overflow: "hidden", cursor: img ? "zoom-in" : "default" }) : listView === "grid"
                            ? { border: 0, padding: 0, position: "relative", width: "100%", aspectRatio: "1 / 1", borderRadius: "10px", background: "#F0EBE8", overflow: "hidden", cursor: img ? "zoom-in" : "default" }
                            : { border: 0, padding: 0, position: "relative", flexShrink: 0, width: "84px", height: "84px", borderRadius: "10px", background: "#F0EBE8", overflow: "hidden", cursor: img ? "zoom-in" : "default" }}>
                            {/* [2026-08-29] 브랜드 상품이라도 관리자가 대표사진을 올렸으면 그 사진을 쓴다.
                                안 올렸을 때만 브랜드 글자 썸네일을 자동으로 보여준다. */}
                            {brandGroup && !img ? (
                              <img
                                src={brandWordmarkThumbnail(brandGroup.brandEn, brandGroup.brandKo)}
                                alt={`${brandGroup.brandKo} 브랜드 로고`}
                                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                              />
                            ) : img ? <img src={img} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (
                              /* [2026-09-03 사장님 확정] 사진 없는 상품 = 사장님 생성 일러스트 자동 썸네일, 미인식만 글자 카드 (표시 전용) */
                              (() => {
                                const nm = String(product.product_name || "상품");
                                let ct = "";
                                try { const n = parseProductSuggestionNote((product as any).product_note); ct = String((n as any)?.category ?? (product as any).category ?? (product as any).product_category ?? ""); } catch { ct = ""; }
                                const autoUrl = productAutoThumbUrl(nm, ct);
                                // eslint-disable-next-line @next/next/no-img-element
                                return <img src={autoUrl || productNameThumbnail(nm, ct)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />;
                              })()
                            )}
                            {sold ? (
                              <span style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.55)", borderRadius: "inherit", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                                <span style={uiV2 ? { color: "white", fontSize: "15px", fontWeight: 700 } : { color: "white", fontSize: "11px", fontWeight: 800, letterSpacing: "0.1em" }}>{comingSoon ? "공개예정" : uiV2 ? "품절" : "SOLD OUT"}</span>
                              </span>
                            ) : null}
                            {/* [2026-12-04 베베픽 참고] 담은 상품은 사진 오른쪽 위에 「N개 담음」 — 몇 개 담았는지 목록에서 바로 보이게. 품절 덮개가 있으면 안 띄움. */}
                            {uiV2 && !sold && (cartQtyByProductId.get(String(product.id ?? "").trim()) || 0) > 0 ? (
                              <span aria-label={`장바구니에 ${cartQtyByProductId.get(String(product.id ?? "").trim())}개 담음`} style={{ position: "absolute", top: "8px", right: "8px", zIndex: 2, display: "inline-flex", alignItems: "center", gap: "4px", height: "28px", padding: "0 10px", boxSizing: "border-box", borderRadius: "9999px", border: "1.5px solid #FFFFFF", background: "#111111", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, lineHeight: 1, whiteSpace: "nowrap" }}>
                                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2 5 8.6l4.5-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                {cartQtyByProductId.get(String(product.id ?? "").trim())}개 담음
                              </span>
                            ) : null}
                            {/* [2026-09-02 사장님 지시] 방송 중 고정(위젯) 상품은 썸네일 사진 위에 「라이브 소개중」 뱃지 */}
                            {isBroadcastOn && pinned && uiV2 && listView !== "grid" ? (
                              <LiveBadgeCompactV2 />
                            ) : isBroadcastOn && pinned ? (
                              <span style={uiV2 ? { position: "absolute", top: "8px", left: "8px", zIndex: 2, display: "flex", alignItems: "center", gap: "5px", background: "#111111", color: "#FFFFFF", fontSize: "13px", fontWeight: 600, borderRadius: "9999px", padding: "4px 10px" } : { position: "absolute", top: "6px", left: "6px", zIndex: 2, display: "flex", alignItems: "center", gap: "4px", background: "#E8340A", color: "#fff", fontSize: "10px", fontWeight: 900, borderRadius: "999px", padding: "3px 8px", boxShadow: "0 2px 6px rgba(0,0,0,0.3)" }}>
                                <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: "#fff", animation: "shimmer 1.2s ease-in-out infinite" }} />
                                라이브 소개중
                              </span>
                            ) : null}
                          </CustomerPressButton>
                          {uiV2 && listView === "grid" && !sold ? (
                            /* [㉜ 1단계 보정] 「+ 담기」 — 사진 확대 버튼 «안»이 아니라 형제로 사진 위에 겹친다(버튼 안 버튼 금지).
                               겹침 층은 사진과 같은 정사각(위·왼쪽 0, 폭 100%, 1:1)이고 pointerEvents none → 버튼 밖을 누르면 아래 사진(확대)이 눌린다.
                               버튼은 기존 담기 버튼과 같은 함수·같은 품절 처리. 형제라 확대 버튼으로 이벤트가 안 올라가지만 stopPropagation 으로 한 번 더 막는다. */
                            <div style={{ position: "absolute", top: 0, left: 0, width: "100%", aspectRatio: "1 / 1", pointerEvents: "none", zIndex: 3 }}>
                              <CustomerPressButton
                                type="button"
                                disabled={sold}
                                aria-label={sold ? `${String(product.product_name || "상품")} 품절` : brandGroup ? `${String(product.product_name || "상품")} 상품 선택` : `${String(product.product_name || "상품")} 담기`}
                                onClick={(event) => { event.stopPropagation(); selectQuickGroupBuyProduct(product as BroadcastProduct); }}
                                style={{ position: "absolute", right: "6px", bottom: "6px", pointerEvents: "auto", padding: "2px", border: "none", background: "transparent", cursor: sold ? "not-allowed" : "pointer", fontFamily: "inherit" }}
                              >
                                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", height: "40px", padding: "0 16px", boxSizing: "border-box", borderRadius: "9999px", border: "1.5px solid #FFFFFF", background: sold ? "#F5F5F5" : "var(--theme-accent, #111111)", color: sold ? "#707072" : "#FFFFFF", fontSize: "15px", fontWeight: 600, lineHeight: 1, whiteSpace: "nowrap" }}>
                                  {sold ? (comingSoon ? "공개예정" : "품절") : brandGroup ? "상품 선택" : (
                                    <>
                                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5v11M1.5 7h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                                      담기
                                    </>
                                  )}
                                </span>
                              </CustomerPressButton>
                            </div>
                          ) : null}
                          <div style={listView === "grid" ? { minWidth: 0, flex: 1, display: "flex", flexDirection: "column" } : { minWidth: 0, flex: 1 }}>
                            {/* [2026-09-20 전면 정리] 배지는 «쌓기»가 아니라 «고르기».
                                실측: 폰 420px 격자에서 카드 폭 167px — 배지 4개면 배지 줄만 42px(2줄), 5~6개면 3줄.
                                업계 기준도 같은 방향(상품당 1개 권장, 카탈로그의 15~25%만 — 배지를 덕지덕지 붙이면
                                손님이 배지 자체를 안 본다). 우선순위는 lib/productBadgePriority.ts 한 곳에서만 정한다.
                                · 정보 배지(해외배송·업체배송·무료나눔·방송중 바로구매)는 개수 제한 밖 — 감추면 안 되는 사실
                                · 마케팅 배지는 상위 2개만. 사장님이 고른 배지 > 자동 배지
                                · 「🔥 N개 남음」만 예외적으로 1순위(구체적 수치 + 긴급성)
                                배지 «종류·문구·색»은 하나도 안 바꿨다. 몇 개를 보여줄지만 정한다. 표시 전용. */}
                            {(() => {
                              // 🔥 N개 남음 문구 — 켜졌는지 판단하려면 먼저 만들어야 한다
                              const lowNode = (() => {
                                if (sold) return null;
                                // 옵션 상품: 임박 옵션만 옵션별 표시(합산 금지) / 단일 상품: N개 남음 — 다른 고객 홀드 반영
                                const pidForLow = String(product.id ?? "");
                                const lowOpts = lowStockOptionsOrderProduct(product, (c, s) => Number(reservedByVariant[reservationVariantKey(pidForLow, c, s)] || 0));
                                if (lowOpts.length > 0) {
                                  // 가장 급한(재고 적은) 순으로 최대 2개만, "외 N" 같은 축약 표현은 헷갈려서 안 씀(사장님 지침)
                                  // [2026-09-20 사장님] 「66 4개 남음」은 숫자가 붙어 무슨 뜻인지 모른다 → 「66 사이즈 4개 남음」. 조합형(세부상품명이 color 칸)은 이름 그대로.
                                  const isComboLow = Boolean(readComboInfoOrderProduct(product));
                                  // [2026-09-20 사장님 캡쳐] 옵션이 하나뿐인 상품에 「🔥 기본 5개 남음」으로 떴다.
                                  //   «기본»은 옵션칸을 안 쓴다는 관리자 표시일 뿐, 고객에겐 뜻이 없다 → 이름 없이 「🔥 5개 남음」.
                                  const EMPTY_OPT = new Set(["", "기본", "없음", "단일", "-"]);
                                  const lowName = (o: { label: string; color: string; size: string }) => {
                                    if (isComboLow) return String(o.label).replace(/\s*\/\s*없음\s*/g, "").trim();
                                    const c = EMPTY_OPT.has(String(o.color || "").trim()) ? "" : String(o.color).trim();
                                    const z = EMPTY_OPT.has(String(o.size || "").trim()) ? "" : String(o.size).trim();
                                    if (z && c) return `${c} ${z} 사이즈`;
                                    if (z) return `${z} 사이즈`;
                                    return c;
                                  };
                                  const shown = [...lowOpts].sort((a, b) => a.stock - b.stock).slice(0, 2).map((o) => `${lowName(o)} ${o.stock}개`.trim()).join(" · ");
                                  return <span style={{ fontSize: "10px", fontWeight: 800, color: "#C0392B", background: "#FBEAE7", borderRadius: "5px", padding: "2px 6px" }}>🔥 {shown} 남음</span>;
                                }
                                const remain = lowStockRemainOrderProduct(product, Number(reservedByProduct[pidForLow] || 0));
                                return remain !== null ? <span style={{ fontSize: "10px", fontWeight: 800, color: "#C0392B", background: "#FBEAE7", borderRadius: "5px", padding: "2px 6px" }}>🔥 {remain}개 남음</span> : null;
                              })();

                              // 켜져 있는 배지 목록 — 그리는 순서도 이 배열 순서를 따른다
                              const all: Array<{ key: string; on: boolean; node: React.ReactNode; text?: string }> = [
                                { key: "low", on: Boolean(lowNode), node: lowNode },
                                /* [2026-09-20] 🏆 누적 판매 — products.sold_qty_total(집계 컬럼)을 그대로 읽는다.
                                   · 고객 페이지는 products를 select("*")로 이미 받고 있어 «추가 쿼리 0».
                                     주문 테이블을 화면에서 집계하지 않는다(그게 예전 과부하의 원인이었다).
                                   · 집계 기준은 새로 만들지 않고 재구매율·회원상세와 «같은» 판정을 쓴다.
                                     (입금확인/카드결제완료/출고 등 = 판매, 취소·환불·테스트·삭제 제외)
                                   · 컬럼이 아직 없으면 0 → 배지가 안 뜰 뿐, 오류 없음. */
                                /* 최다판매 — 판매 순위 상위 3%. 절대 수치가 아니라 «순위»라 작은 숫자로 초라해지지 않는다. */
                                { key: "topSeller", on: isTopSeller, text: "베스트", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 900, padding: "2px 6px", background: "#FFF4D6", color: "#8A5A00" }}>베스트</span> },
                                /* 요즘 잘나가요 — 최근 30일 판매. 숫자는 안 보여준다(한 달 치라 작게 보이면 역효과). */
                                { key: "trending", on: soldRecent, text: "급상승", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 800, padding: "2px 6px", background: "#E7F3EE", color: "#0F6E56" }}>급상승</span> },
                                /* [2026-09-20] 🔁 재구매 — 같은 사람이 2번 이상 산 상품. 단골 장사에서 가장 강한 증거.
                                   판정은 재구매율 리포트와 같은 기준(kakao_id 우선 · order_group_id 1건=1회 · 2건 이상).
                                   products.repeat_buyer_count 집계 컬럼을 그대로 읽는다 — 추가 쿼리 0. */
                                { key: "repeat", on: repeatBuyers >= REPEAT_BADGE_MIN_BUYERS, text: "재구매", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 800, padding: "2px 6px", background: "#F0E9FB", color: "#5B3A9B" }}>재구매</span> },
                                { key: "special", on: badges.includes("special"), text: "특가", node: <span style={{ fontSize: "10px", fontWeight: 900, color: "#9A6212", background: "#FFF4D6", borderRadius: "5px", padding: "2px 6px", animation: "shimmer 1.5s ease-in-out infinite" }}>특가</span> },
                                { key: "limit", on: badges.includes("limit"), text: "마감임박", node: <span style={{ fontSize: "10px", fontWeight: 800, color: "#854F0B", background: "#FBF1E0", borderRadius: "5px", padding: "2px 6px" }}>마감임박</span> },
                                { key: "pick", on: badges.includes("pick"), text: "💖 루루픽", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 700, padding: "2px 6px", background: "#FDEEF3", color: "#C2447A" }}>💖 루루픽</span> },
                                /* [2026-09-20] 지금 다른 손님이 장바구니에 담아둔 사람 수(15분 선점 기준).
                                   방송 중 가장 즉각적인 신호 — 「지금 누가 가져가고 있다」.
                                   품절된 상품엔 의미가 없으므로 끈다. 지어낸 숫자가 아니라 실제 선점 데이터. */
                                { key: "holding", on: !sold && holdingPeople >= HOLDING_MIN_PEOPLE, text: "여러 명이 담는 중", node: <span style={{ fontSize: "10px", fontWeight: 900, color: "#7A1E47", background: "#F7E4EC", borderRadius: "5px", padding: "2px 6px", animation: "shimmer 1.5s ease-in-out infinite" }}>여러 명이 담는 중</span> },
                                /* [2026-09-20] 「방송 중 N개 주문」은 «상품 카드에서 뺐다».
                                   사장님 지적: «7개 주문만 계속 관심받고 다른 상품은 소외야?»
                                   맞는 말이다. 상품마다 숫자를 붙이면 필연적으로 줄 세우기가 되고,
                                   안 붙은 상품은 «안 팔리는 상품»으로 읽힌다.
                                   → 같은 숫자를 «상품 목록 맨 위 한 줄»로 올렸다(6570행대).
                                     합계라서 소외되는 상품이 없고, 방송의 활기는 그대로 전달된다.
                                   상품 카드의 실시간 역동성은 「여러 명이 담는 중」이 맡는다 —
                                   이건 실시간으로 이 상품 저 상품 옮겨다녀 한 상품에 고정되지 않는다. */
                                { key: "recommend", on: !isBroadcastOn && pinned, text: "📌 추천", node: <span style={{ fontSize: "10px", fontWeight: 800, color: "#fff", background: "#7A1E47", borderRadius: "5px", padding: "2px 6px" }}>📌 추천</span> },
                                { key: "hot", on: badges.includes("hot") || autoHot, text: "인기", node: <span style={{ fontSize: "10px", fontWeight: 800, color: "#C0392B", background: "#FBEAE7", borderRadius: "5px", padding: "2px 6px", animation: "shimmer 1.5s ease-in-out infinite" }}>인기</span> },
                                { key: "new", on: badges.includes("new") || autoNew, text: "신상", node: <span style={{ fontSize: "10px", fontWeight: 800, color: "#0F6E56", background: "#E7F3EE", borderRadius: "5px", padding: "2px 6px" }}>신상</span> },
                                /* [무료나눔] 0원 선물 상품 배지 — 표시 전용 */
                                { key: "free", on: isFreeOrderProduct(product), text: "🎁 무료나눔", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 800, padding: "2px 6px", background: "#E7F3EE", color: "#0F6E56" }}>🎁 무료나눔</span> },
                                /* [2026-09-20] 무료배송 — 판매 실적과 «무관한» 축이라 한 개도 안 팔린 상품에도 붙는다.
                                   사장님: «잘 안 팔리는 상품도, 한 개도 안 팔린 상품도 노출되고 관심을 갖게 해야 하니»
                                   조사 결과 쿠팡(「무료배송」)·무신사(「무배당발」)도 판매 실적이 없는 상품에
                                   이 축(배송·재고·속성)의 배지를 붙인다.
                                   판정: 설정 배송비가 0원일 때만. 업체배송 상품은 배송비가 따로라 제외.
                                   ⚠️ 표시 전용 — 배송비 계산(generalShippingFee)은 읽기만 하고 안 건드린다. */
                                { key: "freeship", on: generalShippingFee <= 0 && productDeliveryLabel(product) !== "업체배송", text: "무료배송", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 800, padding: "2px 6px", background: "#EAF4FF", color: "#1D4ED8" }}>무료배송</span> },
                                /* [2026-07-10] 해외배송 배지 — 표시 전용(배송비 계산과 무관) */
                                { key: "overseas", on: badges.includes("overseas"), text: "✈️ 해외배송", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 700, padding: "2px 6px", background: "#EEF6F3", color: "#0F6E56" }}>✈️ 해외배송</span> },
                                /* [2026-07-23 사장님 지시] 업체배송 상품 카드 배지 — 표시 전용(배송비 계산과 무관) */
                                { key: "company", on: productDeliveryLabel(product) === "업체배송", text: "🚚 업체배송", node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 700, padding: "2px 6px", background: "#EEF2FA", color: "#3B5BA5" }}>🚚 업체배송</span> },
                                /* 바로구매 — 사장님 지침대로 방송 켜짐/꺼짐과 무관하게 항상 표시(정보 배지, 개수 제한 밖) */
                                { key: "direct", on: isInstantOrderProduct((parseProductSuggestionNote(product.product_note) as Record<string, unknown> | null)?.order_notice_mode, badges, productNoticeGlobal.mode, (product as any).in_shop), text: INSTANT_CARD_BADGE, node: <span style={{ borderRadius: "4px", fontSize: "10px", fontWeight: 700, padding: "2px 6px", background: "#E8F0FE", color: "#1D4ED8" }}>🛒 {INSTANT_CARD_BADGE}</span> },
                              ];
                              // [㉜] 새 모양 배지 — 흰 알약+hairline 13px(「특가」만 빨간 글자), 줄당 최대 3개(정보 배지 먼저, 남는 자리에 마케팅).
                              //   「N개 남음」은 배지가 아니라 가격 근처 글씨로(lowTextV2). 어떤 배지를 켤지 판정은 위 그대로.
                              if (uiS6) {
                                // [2026-10-23 16:06 사장님 「쇼핑몰 모드면 다 바로 구매 가능한데 일부에만 배지 붙은 게 이상」]
                                //   배지는 «예외»에만 단다(Baymard: 대부분에 붙으면 신호가 사라짐). 바로 주문 상품이 기본이라 카드엔 안 붙이고,
                                //   방송에서 접수해야 사는 상품에만 「방송 접수 후 주문」(회색). 2개 제한에 밀려 일부만 붙던 문제도 같이 없어짐.
                                //   → 16:11 사장님: 바로 주문/방송 접수 배지는 카드에서 «다» 뺀다. 알림은 옵션창 상품명 아래 빨간 한 줄로만.
                                const markKeys = all.filter((b) => b.on && b.key !== "direct").map((b) => b.key);
                                const pick = pickCardBadgesS6(markKeys);
                                const byKey = new Map<string, { key: string; text?: string }>(all.map((b) => [b.key, b] as const));
                                const textBadges = pick.map((k) => byKey.get(k)).filter((b): b is NonNullable<typeof b> => Boolean(b && b.text));
                                if (sold || textBadges.length === 0) return null;
                                return (
                                  <div style={{ display: "flex", gap: "8px", marginBottom: "4px", flexWrap: "wrap" }}>
                                    {/* [2026-10-23 사장님] 배지마다 색 — 연한 바탕+진한 글씨 알약(cardBadgeTone). 반짝임·움직임 없음(읽기 어려움·접근성) */}
                                    {textBadges.map((b) => { const tone = cardBadgeTone(b.key); return <span key={b.key} style={{ fontSize: "13px", fontWeight: 700, lineHeight: 1.4, color: tone.color, background: tone.bg, borderRadius: "4px", padding: "1px 6px" }}>{stripDecorativeEmojiV2(String(b.text))}</span>; })}
                                  </div>
                                );
                              }
                              if (uiV2) {
                                const onKeys = all.filter((b) => b.on && b.key !== "low").map((b) => b.key);
                                const infoKeys = new Set<string>(BADGE_INFO_KEYS);
                                const infoOn = onKeys.filter((k) => infoKeys.has(k)).slice(0, 3);
                                const promoOn = pickVisibleBadges(onKeys.filter((k) => !infoKeys.has(k)), Math.max(0, 3 - infoOn.length));
                                const show = new Set<string>([...infoOn, ...promoOn]);
                                const nodesV2 = all.filter((b) => show.has(b.key) && b.text);
                                if (nodesV2.length === 0) return null;
                                return (
                                  <div style={{ display: "flex", gap: "4px", marginBottom: "6px", flexWrap: "wrap" }}>
                                    {nodesV2.map((b) => <span key={b.key} style={v2Badge(b.key === "special")}>{uiS5 ? stripDecorativeEmojiV2(String(b.text)) : b.text}</span>)}
                                  </div>
                                );
                              }
                              const visible = pickVisibleBadges(all.filter((b) => b.on).map((b) => b.key));
                              const nodes = all.filter((b) => b.on && visible.has(b.key));
                              if (nodes.length === 0) return null;
                              return (
                                <div style={{ display: "flex", gap: "4px", marginBottom: "4px", flexWrap: "wrap" }}>
                                  {nodes.map((b) => <span key={b.key} style={{ display: "inline-flex" }}>{b.node}</span>)}
                                </div>
                              );
                            })()}
                            {/* [2026-09-11 manysell 실측 흡수] 상품명 13→15px(목록)·14px(격자) — 주 고객 중장년, 마켓오리진 16px 대비 우리가 작았다(표시 전용) */}
                            <div style={uiV2 ? { fontSize: listView === "grid" ? "16px" : "17px", fontWeight: 600, color: "#111111", lineHeight: 1.45, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" as const, wordBreak: "keep-all", overflowWrap: "break-word" as const } : listView === "grid"
                              ? { fontSize: "14px", fontWeight: 800, color: "#222", lineHeight: 1.35, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const, wordBreak: "keep-all", overflowWrap: "break-word" as const }
                              : { fontSize: "15px", fontWeight: 800, color: "#222", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{/* [2026-12-03 00:36 사장님 「[방송접수 필수], [바로구매 가능] 설정 가능하게」] 상품 폼 「바로구매」 버튼 2개 그대로 — 고른 쪽 배지가 상품명 앞에 */}<span style={{ display: "inline-block", marginRight: 6, padding: "1px 7px", borderRadius: 4, background: needsClaimBadge ? "#D30005" : "#1D4ED8", color: "#FFFFFF", fontSize: 14, fontWeight: 800, lineHeight: 1.45, verticalAlign: "1px", whiteSpace: "nowrap" }}>{needsClaimBadge ? "방송접수 필수" : "바로구매 가능"}</span>{product.product_name}</div>
                            {!brandGroup && !readComboInfoOrderProduct(product) ? (uiV2 ? (() => {
                              const colorLabels = getSelectableRegisteredOptions(product as BroadcastProduct, "color");
                              const adminColors = retainColorSwatches(readProductColorSwatches(product.product_note), colorLabels);
                              // 기존과 같은 노출 조건: 색상이 2개 이상이거나 관리자 지정 색이 있을 때
                              if (colorLabels.length <= 1 && !colorLabels.some((c) => adminColors[c])) return null;
                              return <ProductColorRowV2 items={resolveColorDisplay(colorLabels, adminColors)} />;
                            })() : <ProductColorSwatches value={retainColorSwatches(readProductColorSwatches(product.product_note),getSelectableRegisteredOptions(product,"color"))} />) : null}
                            {/* 바로구매 부가설명 — 사장님 지침: 배지만으론 신규 고객이 뜻을 모름.
                                [2026-09-20] 중복(위 띠 + 배지 + 이 줄)을 이유로 방송 OFF에서 잠깐 접었다가 되돌림.
                                  사장님이 직접 남긴 지침이 먼저다. 방송 켜짐/꺼짐과 무관하게 항상 표시한다.
                                  중복 문제는 «배지 개수 제한»(lib/productBadgePriority.ts)으로 해결한다. */}
                            {badges.includes("direct") && !uiS6 ? (<div style={uiV2 ? { fontSize: 13, color: "#707072", marginTop: 4, lineHeight: 1.45 } : { fontSize: 11, color: "#8A8A8A", marginTop: 2, lineHeight: 1.3 }}>방송 접수 없이 지금 바로 구매 가능</div>) : null}
                            {/* [2026-09-11 manysell 실측 흡수] 옵션 있는 상품은 「색상 3 · 사이즈 4」 한 줄 — 시트 열기 전에 내 사이즈가 있는지 보이게.
                                브랜드묶음·조합형은 자기 안내줄이 따로 있어 제외. 표시 전용(담기·재고·금액 무관) */}
                            {!brandGroup && !sold ? (() => {
                              const ci2 = readComboInfoOrderProduct(product);
                              if (ci2 && ci2.names.length > 1) return null;
                              // [2026-09-20 사장님] 「사이즈 2 · 색상 3」은 뜻을 모른다 → 값이 적으면 값을 그대로(「색상 블랙·아이보리·브라운」 「사이즈 55·66」),
                              //   많으면 「색상 5가지」. 표시 전용.
                              const colorVals = getSelectableRegisteredOptions(product as BroadcastProduct, "color");
                              const sizeVals = getSelectableRegisteredOptions(product as BroadcastProduct, "size");
                              // [2026-09-20 사장님] «제목이랑 뒤 내용 글씨 색이 똑같아서 구분이 안 됨»
                              //   맞는 지적 — 「색상 카멜·베이지」가 한 덩어리 회색이라 어디까지가 제목인지 안 보였다.
                              //   → 제목(색상/사이즈)은 «연한 회색 작은 글씨», 값은 «진하고 큰 글씨»로 갈라 놓는다.
                              //      (쿠팡·무신사 상품 스펙 표기와 같은 방식: 라벨 약하게 / 값 강하게)
                              //      값 사이 구분도 「카멜·베이지」→「카멜 · 베이지」로 띄워 읽기 쉽게. 표시 전용.
                              const lineOf = (label: string, vals: string[], max: number) =>
                                vals.length <= 1 ? null : { label, value: vals.length <= max ? vals.join(" · ") : `${vals.length}가지` };
                              const savedColors = readProductColorSwatches(product.product_note);
                              const parts = [uiV2 ? null : (colorVals.every(color=>savedColors[color]) ? null : lineOf("색상", colorVals, 4)), lineOf("사이즈", sizeVals, 5)]
                                .filter(Boolean) as Array<{ label: string; value: string }>;
                              if (parts.length === 0) return null;
                              return (
                                <div style={{ marginTop: 3, display: "grid", gap: 2 }}>
                                  {parts.map((p) => (
                                    <div key={p.label} style={{ display: "flex", alignItems: "baseline", gap: "5px", lineHeight: 1.3, minWidth: 0 }}>
                                      <span style={uiV2 ? { flexShrink: 0, fontSize: 13, fontWeight: 400, color: "#707072" } : { flexShrink: 0, fontSize: 10.5, fontWeight: 800, color: "#A79A92" }}>{p.label}</span>
                                      <span style={uiV2 ? { minWidth: 0, fontSize: 14, fontWeight: 600, color: "#39393B", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } : { minWidth: 0, fontSize: 12.5, fontWeight: 800, color: "#3B332D", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.value}</span>
                                    </div>
                                  ))}
                                </div>
                              );
                            })() : null}
                            {/* [조합형 옵션] 세부상품 개수 안내 — 표시 전용 */}
                            {(() => {
                              const ci = readComboInfoOrderProduct(product);
                              if (!ci || ci.names.length <= 1) return null;
                              return (
                                <div style={uiV2 ? { fontSize: 13, color: "#707072", marginTop: 4, lineHeight: 1.45 } : { fontSize: 11, color: "#8A8A8A", marginTop: 2, lineHeight: 1.3 }}>
                                  {brandGroup
                                    ? `세부상품 ${ci.names.length}가지 · 상품별 금액이 달라요`
                                    : `종류 ${ci.names.length}가지 · 눌러서 선택`}
                                </div>
                              );
                            })()}
                            {/* [2026-08-29 사장님 요청] 예전에는 "80"을 검색해도 브랜드 카드(버버리) 한 장만 떠서
                                정작 찾던 BB-80 이 안 보였다. → 검색어와 맞는 세부상품을 카드 안에 그대로 펼쳐,
                                누르면 그 상품이 이미 선택된 채로 열리게 한다. (표시 전용 — 재고·금액 계산 로직 무변경) */}
                            {(() => {
                              const dq = productSearchText.trim();
                              if (!dq) return null;
                              const nq = normalizeSuggestionText(dq);
                              if (!nq) return null;
                              const matchedDetails = detailProducts(product as unknown as Record<string, unknown>, { includeHidden: false })
                                .filter((d) => productSearchMatches(d.detailName, nq));
                              if (matchedDetails.length === 0) return null;
                              const shown = matchedDetails.slice(0, 12);
                              return (
                                <div style={{ marginTop: "8px", display: "grid", gap: "5px" }}>
                                  <div style={uiV2 ? { fontSize: "13px", fontWeight: 600, color: "#111111" } : { fontSize: "11px", fontWeight: 900, color: "#7A1E47" }}>
                                    &ldquo;{dq}&rdquo; 검색결과 {matchedDetails.length}개
                                  </div>
                                  {shown.map((d) => (
                                    <button
                                      key={`${String(product.id)}-${d.detailName}`}
                                      type="button"
                                      onClick={() => openRegisteredOptionSelectSheet(product as BroadcastProduct, d.detailName)}
                                      style={uiV2 ? { display: "flex", alignItems: "center", gap: "8px", width: "100%", padding: "6px", borderRadius: "8px", border: "1px solid #CACACB", background: "#FFFFFF", textAlign: "left", cursor: "pointer" } : { display: "flex", alignItems: "center", gap: "8px", width: "100%", padding: "6px", borderRadius: "10px", border: "1px solid #EFE3E8", background: "#FFFDFB", textAlign: "left", cursor: "pointer" }}
                                    >
                                      <span style={uiV2 ? { width: "38px", height: "38px", flexShrink: 0, borderRadius: 0, overflow: "hidden", background: "#F5F5F5" } : { width: "38px", height: "38px", flexShrink: 0, borderRadius: "8px", overflow: "hidden", background: "#F0EBE8" }}>
                                        {d.image ? <img src={d.image} alt="" loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : null}
                                      </span>
                                      <span style={uiV2 ? { flex: 1, minWidth: 0, fontSize: "14px", fontWeight: 600, color: "#111111", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } : { flex: 1, minWidth: 0, fontSize: "12px", fontWeight: 800, color: "#3F3438", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                        {orderDetailDisplayName(String(product.product_name ?? ""), d.detailName)}
                                      </span>
                                      <span style={uiV2 ? { flexShrink: 0, fontSize: "14px", fontWeight: 700, color: "#111111" } : { flexShrink: 0, fontSize: "12px", fontWeight: 900, color: "#7A1E47" }}>{won(Number(d.price) || 0)}</span>
                                    </button>
                                  ))}
                                  {matchedDetails.length > shown.length ? (
                                    <div style={uiV2 ? { fontSize: "13px", fontWeight: 400, color: "#707072" } : { fontSize: "10.5px", fontWeight: 700, color: "#8B7D83" }}>
                                      나머지 {matchedDetails.length - shown.length}개는 아래 [상품 선택]에서 볼 수 있어요
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })()}
                            {uiV2 ? (
                            <div style={listView === "grid"
                              ? { marginTop: "auto", paddingTop: "8px", display: "flex", flexDirection: "column", alignItems: "stretch", gap: "4px" }
                              : { marginTop: "8px", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "8px" }}>
                              <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                                {!hidePrice && !readComboInfoOrderProduct(product) && <ProductDiscountLabel tone="v2" note={product.product_note} actualPrice={Number(product.price || 0)} />}
                                {hidePrice ? null : <span style={{ fontSize: listView === "grid" ? "20px" : "19px", fontWeight: 700, color: "#111111", lineHeight: 1.35 }}>{(() => { const ci = readComboInfoOrderProduct(product); return brandGroup ? `최저가 ${won(Number(product.price || 0))}부터` : ci && ci.maxPlus > 0 ? won(Number(product.price || 0)) + "~" : won(Number(product.price || 0)); })()}</span>}
                                {lowTextV2 ? <span style={{ fontSize: "14px", fontWeight: 600, color: "#D30005", lineHeight: 1.4 }}>{lowTextV2}</span> : null}
                              </div>
{listView === "grid" || sold ? null : (
                              <CustomerPressButton
                                type="button"
                                disabled={sold}
                                onClick={() => selectQuickGroupBuyProduct(product as BroadcastProduct)}
                                style={{ flexShrink: 0, height: "44px", padding: "0 20px", borderRadius: "9999px", border: "none", background: sold ? "#F5F5F5" : "#111111", color: sold ? "#707072" : "#FFFFFF", fontSize: "15px", fontWeight: 600, cursor: sold ? "default" : "pointer" }}
                              >
                                {sold ? (comingSoon ? "공개예정" : "품절") : brandGroup ? "상품 선택" : "+ 담기"}
                              </CustomerPressButton>
                              )}
                            </div>
                            ) : (
                            <div style={listView === "grid"
                              ? { marginTop: "auto", paddingTop: "6px", display: "flex", flexDirection: "column", alignItems: "stretch", gap: "6px" }
                              : { marginTop: "6px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                              {!hidePrice && !readComboInfoOrderProduct(product) && <ProductDiscountLabel note={product.product_note} actualPrice={Number(product.price || 0)} />}
                              {hidePrice ? null : <span style={{ fontSize: "17px", fontWeight: 800, color: "#7A1E47" }}>{(() => { const ci = readComboInfoOrderProduct(product); return brandGroup ? `최저가 ${won(Number(product.price || 0))}부터` : ci && ci.maxPlus > 0 ? won(Number(product.price || 0)) + "~" : won(Number(product.price || 0)); })()}</span>}
                              <CustomerPressButton
                                type="button"
                                disabled={sold}
                                onClick={() => selectQuickGroupBuyProduct(product as BroadcastProduct)}
                                style={listView === "grid"
                                  ? { width: "100%", height: "40px", padding: "0 10px", borderRadius: "10px", border: "none", background: sold ? "#ccc" : "#7A1E47", color: "#fff", fontSize: "14px", fontWeight: 800, cursor: sold ? "default" : "pointer" }
                                  : { flexShrink: 0, height: "40px", padding: "0 18px", borderRadius: "10px", border: "none", background: sold ? "#ccc" : "#7A1E47", color: "#fff", fontSize: "14px", fontWeight: 800, cursor: sold ? "default" : "pointer" }}
                              >
                                {sold ? (comingSoon ? "공개예정" : "품절") : brandGroup ? "상품 선택" : "장바구니 담기"}
                              </CustomerPressButton>
                            </div>
                            )}
                          </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {directInputEnabled ? (
                  <button type="button" onClick={openDirectInputSheet} style={uiV2 ? { marginTop: "12px", width: "100%", minHeight: "48px", border: "1px solid #CACACB", background: "#FFFFFF", borderRadius: "9999px", padding: "0 16px", fontSize: "15px", fontWeight: 600, color: "#111111", cursor: "pointer" } : { marginTop: "12px", width: "100%", border: "1px solid #D9C5CC", background: "#fff", borderRadius: "14px", padding: "13px", fontSize: "14px", fontWeight: 800, color: "#7A1E47", cursor: "pointer" }}>+ 상품을 못 찾으셨나요? 직접 입력하기</button>
                ) : null}
                </div>
                {uiPc ? renderPcCartPanel() : null}
              </section>
            );
          })()}

          {/* [2026-11-09] 「방송 보며 주문」 화면 — 옵션 창·주문서 창(z 100)은 이 위로 올라온다 */}
          {liveWatchShown ? (
            <LiveWatchView
              showGuideOnEnter={liveNeverOrdered}
              entryNotice={liveEntryNotice}
              videoId={liveWatchVideoId}
              introReplay={introReplay}
              onReturnToProduct={returnToIntroProduct}
              onEndIntroReplay={() => { setIntroReplay(null); introProductReturnRef.current = null; }}
              broadcastId={broadcast?.id ? String(broadcast.id) : ""}
              onOpenProductForm={() => setLiveProductFormOpen(true)}
              title={String(broadcast?.broadcast_public_title || broadcast?.public_title || "").trim() || "루루동이 라이브"}
              paused={isBroadcastPaused}
              pausedText={livePausedText}
              viewers={liveViewers}
              siteViewers={liveSiteViewers}
              watchingViewers={liveWatchingViewers}
              pinned={liveWatchPinned}
              widgetEnabled={broadcast?.widget_card_enabled !== false}
              features={liveWatchSetting.features}
              widgetPin={broadcast?.widget_pin_mode === "pin" && broadcast?.widget_pin_product_id ? { productId: String(broadcast.widget_pin_product_id), detailName: String(broadcast.widget_pin_detail_name || "") } : null}
              items={liveWatchItems}
              cartCount={liveWatchCartCount}
              cartTotalText={won(liveWatchCartTotal)}
              orderToasts={liveOrderToasts}
              onOpenProduct={openLiveWatchProduct}
              onOpenCart={() => setOrderSheetOpen(true)}
              onSwitchToShop={() => chooseLiveView(false)}
              onGuideOpenChange={setLiveGuideOpen}
              menu={[
                { key: "notice", label: "공지", badge: noteUnread, onClick: () => { window.dispatchEvent(new Event("ruru-open-notice-box")); } },
                { key: "orders", label: "주문내역", onClick: () => openOrderLookupBottomSheet() },
                { key: "me", label: "내정보", sub: !customerPointLoading && !customerPointLoadFailed ? `포인트 ${Math.max(0, Number(customerPointBalance || 0)).toLocaleString()}P` : undefined, onClick: () => openCustomerInfoEditBottomSheet() },
                // [2026-12-05 셀빗 참고] 방송 화면 더보기에서 바로 방송 알림 켜기·끄기 — 기존 방송 알림 창(동의 안내·저장 함수 그대로)을 연다
                ...(hasSavedInfo ? [{ key: "alert", label: "방송 알림", sub: liveAlertOptin ? "받는 중" : "꺼짐", onClick: () => setAlertSheetOpen(true) }] : []),
                { key: "inquiry", label: "문의", onClick: () => setInquirySheetOpen(true) },
              ]}
              chat={liveChatEnabled && broadcast?.id ? {
                // [08:10] 내가 담은 «장바구니 담음» 공개 글은 내 화면에선 숨김(담은 사람 지문 = 이 화면 장바구니 열쇠) — 개인 문구만
                // [2026-11-13 14:36] 자동 테스트 글(avatar autotest)은 관리자·부관리자·테스트 계정 화면에만 — 일반 손님에겐 안 보임(실제로 안 산 구매 표시 금지)
                messages: privateChat.displayMessages.filter((m) => !m.botRef || !m.botRef.startsWith("c:") || cartRefOwner(m.botRef) !== cartOwnerTag(getCartSessionKey())),
                ownIds: privateChat.ownIds,
                identityVerified: privateChat.verified,
                canReviewDeleted: privateChat.canReviewDeleted,
                onVerifyIdentity: privateChat.verify,
                staffNeedsVerify: !viewAsCustomer && privateChat.staffNeedsVerify === true,
                onDeleteOwn: async (id) => {
                  const r = await privateChat.deleteOwn(id);
                  if (r.ok) { setLiveChatMessages(prev => prev.filter(m => m.id !== id)); setLiveChatPinned(prev => prev?.id === id ? null : prev); }
                  return r;
                },
                notice: liveChatNotice,
                pinned: liveChatPinned && privateChat.canReviewDeleted && privateChat.avatars[liveChatPinned.id] ? {...liveChatPinned,avatar:privateChat.avatars[liveChatPinned.id]} : liveChatPinned,
                canGrant: !viewAsCustomer && (privateChat.perms.owner || isChatOwnerPhone(liveWatchSetting, normalizePhone(customerPhone))),
                canPin: !viewAsCustomer && (privateChat.perms.owner || ["crown", "crown_pink"].includes(String(chatBadgeOf(liveWatchSetting, normalizePhone(customerPhone)) ?? ""))),
                canWrite: Boolean(readLiveChatKakaoId()) && Boolean(youtubeNickname.trim()),
                // [2026-11-15] 방송 화면 권한(설정 › 방송 화면 권한, 카카오 계정 기준)도 함께 — 서버가 다시 확인
                canModerate: !viewAsCustomer && (privateChat.perms.moderate || operatorTestAccount !== null || chatBadgeOf(liveWatchSetting, normalizePhone(customerPhone)) !== null),
                canManage: !viewAsCustomer && (privateChat.perms.host || operatorTestAccount !== null || isChatOwnerPhone(liveWatchSetting, normalizePhone(customerPhone))),
                // [2026-11-15] «자주 쓰는 말» 권한만 받은 회원 — 본인 목록(서버가 다시 확인)
                canQuickPhrases: !viewAsCustomer && privateChat.perms.phrases === true,
                // [2026-12-09] «방송 접수» 권한 회원(동쓰 등) — 접수 버튼·목록(서버가 다시 확인)
                canAccept: !viewAsCustomer && privateChat.perms.accept === true,
                emojis: liveChatEmojis,
                canEmoji: liveChatCanEmoji,
                onSend: async (body, target, manual) => {
                  const commandContext = privateChat.commandContext();
                  // 누르자마자 화면에 먼저 띄움(임시 번호) — 서버 답이 오면 진짜 글로 바꿈, 실패하면 뺌
                  const tempId = CHAT_TEMP_ID_BASE + Date.now();
                  const temp: LiveChatMessage = { id: tempId, broadcastId: String(broadcast.id), nickname: manual?.nickname || youtubeNickname.trim(), body: liveChatCanEmoji ? encodeEmojiTokens(body, liveChatEmojis).text : body, createdAt: new Date().toISOString(), hidden: false, badge: manual ? null : chatBadgeOf(liveWatchSetting, normalizePhone(customerPhone)) ?? (operatorTestAccount !== null ? "mod" : null), pinned: false, botRef: "", avatar: manual ? "" : (() => { try { return cleanKakaoPhotoUrl(window.localStorage.getItem("ruru_kakao_profile_image")); } catch { return ""; } })() };
                  if (!body.trimStart().startsWith("/")) setLiveChatMessages((prev) => mergeChat(prev, [temp]));
                  const dropTemp = () => setLiveChatMessages((prev) => prev.filter((x) => x.id !== tempId));
                  try {
                    const res = await fetch("/api/live-chat", { method: "POST", headers: { "Content-Type": "application/json", ...chatIdentityHeaders() }, body: JSON.stringify({ kakao_id: readLiveChatKakaoId(), bc: String(broadcast.id), body, target, manual }) });
                    const json = await res.json().catch(() => null);
                    if (json?.ok && json.message) {
                      const m = parseChatMessage(json.message);
                      if (json.privateCommand === true) { dropTemp(); if (m) privateChat.recordCommand(m, commandContext); }
                      else setLiveChatMessages((prev) => mergeChat(prev.filter((x) => x.id !== tempId), m ? [m] : []));
                      privateChat.refresh();
                    } else dropTemp();
                    return { ok: Boolean(json?.ok), message: typeof json?.introNotice === "string" ? json.introNotice : json?.message && typeof json.message === "string" ? json.message : undefined };
                  } catch { dropTemp(); return { ok: false, message: "못 보냈어요. 다시 눌러 주세요." }; }
                },
                onModerate: async (messageId: number, action: LiveChatAction) => {
                  try {
                    const res = await fetch("/api/live-chat", { method: "PATCH", headers: { "Content-Type": "application/json", ...chatIdentityHeaders() }, body: JSON.stringify({ kakao_id: readLiveChatKakaoId(), messageId, action }) });
                    const json = await res.json().catch(() => null);
                    if (json?.ok && isPenaltyAction(action)) {
                      setLiveChatMessages((prev) => prev.filter((x) => x.id !== messageId));
                      setLiveChatPinned((prev) => (prev && prev.id === messageId ? null : prev));
                    }
                    if (json?.ok && action === "unpin") setLiveChatPinned((prev) => (prev && prev.id === messageId ? null : prev));
                    if (json?.ok && action === "pin") setLiveChatPinned((prev) => liveChatMessages.find((x) => x.id === messageId) ?? prev);
                    if (json?.ok && (action === "grant" || action === "revoke")) {
                      // 설정이 바뀌었으니 다시 읽음(내 화면의 관리자 표시 계산용)
                      void supabase.from("settings").select("value").eq("key", LIVE_WATCH_KEY).maybeSingle().then(({ data }) => setLiveWatchSetting(parseLiveWatchSetting(data?.value)));
                    }
                    return { ok: Boolean(json?.ok), message: String(json?.message || "") };
                  } catch { return { ok: false, message: "처리 못 했어요." }; }
                },
              } : null}
            />
          ) : null}
          {liveWatchShown && liveProductFormOpen ? <LiveProductFormHost broadcastId={broadcast?.id ? String(broadcast.id) : ""} onClose={() => setLiveProductFormOpen(false)} /> : null}

          {orderSheetOpen && (
          <CustomerBottomSheet
            open
            onClose={() => { if (!submitting) setOrderSheetOpen(false); }}
            closeDisabled={submitting}
            title="주문서 확인"
            tone={uiS3 ? "v2" : undefined}
            subtitle={selectedItemEntries.length > 0 ? `담은 상품 ${selectedItemEntries.length}개` : undefined}
            bodyPadding="0"
            headerBelow={(
              <div style={uiS3 ? { padding: "10px 16px", borderBottom: "1px solid #E5E5E5", background: "#FFFFFF", overflowX: "auto" } : { padding: "9px 14px", borderBottom: "1px solid #F0EAE0", background: "#FBF5F7", overflowX: "auto" }}>
                <div style={uiS3 ? { display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", minWidth: "max-content", color: "#707072", fontSize: "13px", fontWeight: 400, whiteSpace: "nowrap" } : { display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", minWidth: "360px", color: "#7A1E47", fontSize: "10.5px", fontWeight: 900, whiteSpace: "nowrap" }}>
                  <span>상품 담기 완료 ✓</span><span style={s3s({ color: "#C9A8B5" })}>→</span><span style={uiS3 ? { color: "#111111", fontWeight: 700 } : undefined}>주문서 확인·제출</span><span style={s3s({ color: "#C9A8B5" })}>→</span><span>입금·결제</span>
                </div>
              </div>
            )}
            footer={(
              <>
                {operatorTestAccount ? (
                  <label
                    style={uiS3 ? {
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px",
                      marginBottom: "12px",
                      padding: adminTestOrderMode ? "11px 13px" : "10px 12px",
                      borderRadius: "8px",
                      border: adminTestOrderMode ? "1px solid #CACACB" : "2px solid #111111",
                      background: adminTestOrderMode ? "#F5F5F5" : "#FFFFFF",
                      cursor: "pointer",
                    } : {
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "10px",
                      marginBottom: "10px",
                      padding: "10px 12px",
                      borderRadius: "12px",
                      border: adminTestOrderMode ? "1.5px solid #C7B8D8" : "1.5px solid #E24A4A",
                      background: adminTestOrderMode ? "#F6F2FA" : "#FFF2F2",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={adminTestOrderMode}
                      onChange={(event) => setAdminTestOrderMode(event.target.checked)}
                      style={uiS3 ? { marginTop: "2px", width: "20px", height: "20px", flexShrink: 0, accentColor: "#111111" } : { marginTop: "2px", width: "18px", height: "18px", flexShrink: 0, accentColor: "#7A1E47" }}
                    />
                    <span style={uiS3 ? { fontSize: "14px", fontWeight: 700, lineHeight: 1.5, color: "#111111" } : { fontSize: "12.5px", fontWeight: 800, lineHeight: 1.5, color: adminTestOrderMode ? "#5B3E72" : "#B3261E" }}>
                      {adminTestOrderMode ? (
                        <>
                          🧪 테스트 주문으로 제출
                          <br />
                          <span style={s3s({ fontWeight: 700, color: "#7A6A80" })}>정산·입금확인·송장·피킹에서 제외됩니다. 실제 주문이면 체크를 해제하세요.</span>
                        </>
                      ) : (
                        <>
                          ⚠️ 실제 주문으로 접수됩니다
                          <br />
                          <span style={s3s({ fontWeight: 700 })}>정산·입금확인·송장에 그대로 포함됩니다.</span>
                        </>
                      )}
                    </span>
                  </label>
                ) : null}
                {/* [2026-08-29] 예전에는 이 체크칸이 스크롤 위쪽에 있어 손님이 못 보았고,
                    그래서 "마지막 확인 한 칸이 남았어요" 라는 안내문을 따로 띄워야 했다.
                    → 체크칸을 제출 버튼 바로 위(항상 보이는 자리)로 옮기고 안내문은 없앴다. */}
                {!customerBlockStatus.blocked && finalSubmitConfirmationEnabled ? (
                  <label data-final-confirm="true" style={uiS3 ? { display: "flex", alignItems: "center", gap: "12px", marginBottom: "12px", minHeight: "52px", boxSizing: "border-box", borderRadius: "8px", border: finalSubmitAcknowledged ? "2px solid #111111" : "1px solid #CACACB", background: "#FFFFFF", padding: finalSubmitAcknowledged ? "9px 13px" : "10px 14px", cursor: "pointer" } : s3s({ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px", borderRadius: "12px", border: finalSubmitAcknowledged ? "1.5px solid #7A1E47" : "1.5px solid #E0A96D", background: finalSubmitAcknowledged ? "#F9EEF3" : "#FFF7ED", padding: "11px 12px", cursor: "pointer" })}>
                    <input type="checkbox" checked={finalSubmitAcknowledged} onChange={(event) => setFinalSubmitAcknowledged(event.target.checked)} style={uiS3 ? { width: "22px", height: "22px", flexShrink: 0, accentColor: "#111111" } : { width: "21px", height: "21px", flexShrink: 0, accentColor: "#7A1E47" }} />
                    <span style={uiS3 ? { fontSize: "15px", fontWeight: 600, lineHeight: 1.45, color: "#111111", wordBreak: "keep-all" } : { fontSize: "13px", fontWeight: 900, lineHeight: 1.45, color: "#4B3540", wordBreak: "keep-all" }}>{liveOnlyCartNames.length > 0 ? "배송지·상품·옵션·수량, 방송에서 접수한 상품인지 확인했습니다" : "배송지·상품·옵션·수량을 확인했습니다"}</span>
                  </label>
                ) : null}
                {!customerBlockStatus.blocked && liveOnlyCartNames.length > 0 ? (
                  <div data-live-only-notice="true" style={{ marginBottom: "12px", borderRadius: "8px", background: "#FDECEC", padding: "10px 12px", fontSize: "14px", fontWeight: 700, lineHeight: 1.5, color: "#B3261E", wordBreak: "keep-all" }}>
                    {LIVE_ONLY_NOTICE_TEXT} 방송에서 접수하지 않았다면 빼 주세요
                    {liveOnlyCartEntries.map(({ index, item, option }) => (
                      <div key={`${index}-${item.product_name}`} style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ flex: 1, minWidth: 0, fontSize: "13px", fontWeight: 600, color: "#7A2A24", overflowWrap: "anywhere" }}>
                          {item.product_name}{option ? ` · ${option}` : ""} × {toNumber(item.qty)}개
                        </span>
                        <button type="button" onClick={() => guardChatItem(item, `${item.product_name} · ${toNumber(item.qty)}개 빼기`, "뺄게요", () => removeItem(index))} aria-label={`${item.product_name} 빼기`}
                          style={{ flexShrink: 0, height: "36px", padding: "0 14px", borderRadius: "9999px", border: "1px solid #B3261E", background: "#FFFFFF", color: "#B3261E", fontSize: "13px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" }}>
                          빼기
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <button
                  type="button"
                  data-at="submit"
                  aria-disabled={!finalSubmitReady}
                  onClick={() => {
                    // [2026-08-28 P0-1] 확인 체크가 안 되어 있으면 막기만 하지 말고 그 자리로 데려간다.
                    if (submitting || checkingPurchaseConsent || customerBlockStatus.blocked) return;
                    // [2026-12-08] 구독 여부를 안 골랐으면 그 자리로 데려가 빨간 테두리로 알려 준다
                    if (subscribeAnswerSaving || (subscribeAnswer === "yes" && subscribeStatusLoading)) return;
                    if (subscribeAskPending && selectedItemEntries.length > 0) {
                      setSubscribeAskHighlight(true);
                      document.querySelector<HTMLElement>('[data-subscribe-ask="true"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
                      showCustomerNotice("구독했어요 / 안 했어요 먼저 눌러 주세요.", "warning");
                      return;
                    }
                    if (!finalSubmitReady) {
                      const target = document.querySelector<HTMLElement>('[data-final-confirm="true"]');
                      target?.scrollIntoView({ behavior: "smooth", block: "center" });
                      showCustomerNotice("제출 버튼 바로 위 체크칸을 한 번 눌러 주세요.", "warning");
                      return;
                    }
                    void handleSubmitOrderClick();
                  }}
                  disabled={submitting || checkingPurchaseConsent || customerBlockStatus.blocked || (uiS3 && selectedItemEntries.length === 0)}
                  style={uiS3 ? { width: "100%", height: "52px", padding: "0 16px", background: submitting || checkingPurchaseConsent || customerBlockStatus.blocked || !finalSubmitReady || subscribeAskPending || selectedItemEntries.length === 0 ? "#E5E5E5" : "#111111", color: submitting || checkingPurchaseConsent || customerBlockStatus.blocked || !finalSubmitReady || subscribeAskPending || selectedItemEntries.length === 0 ? "#707072" : "#FFFFFF", border: "none", borderRadius: "9999px", fontSize: "16px", fontWeight: 600, cursor: submitting || checkingPurchaseConsent || customerBlockStatus.blocked ? "not-allowed" : "pointer" } : { width: "100%", padding: "14px", background: submitting || checkingPurchaseConsent || customerBlockStatus.blocked || !finalSubmitReady || subscribeAskPending ? "#cbd5e1" : "#7A1E47", color: "#fff", border: "none", borderRadius: "12px", fontSize: "15px", fontWeight: 700, cursor: submitting || checkingPurchaseConsent || customerBlockStatus.blocked ? "default" : "pointer" }}
                >
                  {customerBlockStatus.blocked ? "주문 제한됨" : submitting ? "제출 중..." : checkingPurchaseConsent ? "구매 조건 확인 중..." : uiS3 && selectedItemEntries.length === 0 ? "상품을 담아 주세요" : subscribeAnswerSaving ? "구독 확인 중..." : subscribeAskPending ? "구독 먼저 눌러 주세요" : `${won(finalPaymentAmount)} · 주문서 제출`}
                </button>
              </>
            )}
          >
                {/* [2026-11-02 사장님 「구독인증이 안 보여 — 놓치고 어제 주문도 깎아 달라」] 구독 인증 카드를 주문서 맨 위(받는 곳 위)로 — 스크롤 안 해도 보이게 */}
                {subscribeAskVisible && selectedItemEntries.length > 0 ? (
                  <div style={{ padding: "16px 16px 0" }}>
                    <SubscribeAskBlock
                      channelLabel={subscribeChannelList(subscribeConfig.channelName)[0]}
                      saveAmount={subscribePotentialAmount + shipCreditPotentialApplied}
                      shippingFee={shippingFee}
                      creditAmount={shipCreditPotentialApplied}
                      yesShippingFee={Math.max(0, shippingFee - subscribePotentialAmount)}
                      remoteDiscount={subscribeRemoteDiscount}
                      answer={subscribeAnswer}
                      saving={subscribeAnswerSaving}
                      error={subscribeAnswerError}
                      highlight={subscribeAskHighlight}
                      onYes={() => { void answerSubscribeYes(); }}
                      onNo={answerSubscribeNo}
                    />
                  </div>
                ) : null}
                {subscribeCaptureMode && subscribeShouldShow && selectedItemEntries.length > 0 ? (
                  <div style={{ padding: "16px 16px 0" }}>
                    <SubscribeFreeShipCard
                      variant="card"
                      channelName={subscribeConfig.channelName}
                      exampleUrl={subscribeConfig.exampleUrl}
                      groupsText={subscribeGroupsText}
                      once={subscribeConfig.mode === "once"}
                      verified={subscribeVerified}
                      waivedAmount={subscribeWaivedAmount}
                      potentialAmount={subscribePotentialAmount}
                      collapsible
                      kakaoId={subscribeKakaoId}
                      customerPhone={customerPhone}
                      youtubeNickname={youtubeNickname}
                      onVerified={onSubscribeVerified}
                    />
                  </div>
                ) : null}
                {subscribeWaiverOn && !subscribeStatusLoading && selectedItemEntries.length > 0 ? (
                  <div style={{ padding: "16px 16px 0" }}>
                    {/* [2026-11-26 사장님 「구독 무배 받는 손님은 누구나 알아보게」] 회색 → 초록 확인 상자(입금확인 색과 같은 초록) */}
                    <div role="status" style={{ display: "flex", gap: "10px", alignItems: "flex-start", background: "#E6F4EC", border: "1.5px solid #007D48", borderRadius: "12px", padding: "12px 14px", color: "#007D48", lineHeight: 1.45, wordBreak: "keep-all" }}>
                      <span aria-hidden="true" style={{ flexShrink: 0, width: "26px", height: "26px", borderRadius: "50%", background: "#007D48", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "15px", fontWeight: 800 }}>✓</span>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: "16px", fontWeight: 700 }}>구독 확인! 배송비 {shippingFee > 0 ? `${shippingFee.toLocaleString()}원만` : "0원"}</span>
                        <span style={{ display: "block", marginTop: "2px", fontSize: "13px", fontWeight: 500, color: "#1F5C3F" }}>
                          {shipCreditApplied > 0
                            ? `앞 주문 배송비 ${shipCreditApplied.toLocaleString()}원도 빼 드려요`
                            : shippingFee > 0 && isRemoteAreaShippingAddress && subscribeRemoteDiscount > 0
                              ? `기본 배송비 ${(subscribeWaivedAmount - subscribeRemoteDiscount).toLocaleString()}원 무료 + 제주·도서산간 추가 배송비 ${subscribeRemoteDiscount.toLocaleString()}원 할인 → ${shippingFee.toLocaleString()}원만 받아요${subscribeOnce ? " (1회)" : ""}`
                            : shippingFee > 0 && isRemoteAreaShippingAddress
                              ? `기본 배송비 ${subscribeWaivedAmount.toLocaleString()}원은 빠졌어요 · 제주·도서산간 추가 배송비 ${shippingFee.toLocaleString()}원만 받아요${subscribeOnce ? " (1회)" : ""}`
                              : `${subscribeWaivedAmount > 0 ? `${subscribeWaivedAmount.toLocaleString()}원 아꼈어요` : "배송비 무료예요"}${shippingFee > 0 ? " · 제주·도서산간 추가 배송비만 받아요" : ""}${subscribeOnce ? " (1회)" : ""}`}
                        </span>
                      </span>
                    </div>
                  </div>
                ) : null}
                {subscribeEndedNotice && selectedItemEntries.length > 0 ? (
                  <div style={{ padding: "16px 16px 0" }}>
                    <div role="note" style={{ background: "#F5F5F5", borderRadius: "8px", padding: "12px 14px", fontSize: "14px", fontWeight: 500, color: "#111111", lineHeight: 1.5, wordBreak: "keep-all" }}>
                      {subscribeEndedNotice}
                    </div>
                  </div>
                ) : null}
                {/* 🚚 배송지 카드 */}
                {/* [2026-09-20 사장님 「난독증도 이해하게 심플하게」] 배송지 = 받는 분·연락처 한 줄 + 주소 한 줄. 닉네임은 결제(입금자명) 줄로 옮김. */}
                <div style={uiS3 ? { margin: 0, border: "none", borderBottom: "1px solid #E5E5E5", borderRadius: 0, padding: "16px", background: "#FFFFFF" } : { margin: "12px 16px 0", border: "1px solid #E5E1DC", borderRadius: "12px", padding: "12px 14px", background: "#FAF8F6" }}>
                  <div style={uiS3 ? { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" } : { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                    <span style={uiS3 ? { fontSize: "15px", fontWeight: 700, color: "#111111" } : { fontSize: "13px", fontWeight: 800, color: "#1A1A1A" }}>{uiS3 ? "받는 곳" : "🚚 받는 곳"}</span>
                    <button type="button" onClick={() => { setFinalSubmitAcknowledged(false); openCustomerInfoEditBottomSheet("shipping_list"); }} style={uiS3 ? { flexShrink: 0, height: "40px", padding: "0 16px", border: "1px solid #CACACB", background: "#FFFFFF", color: "#111111", borderRadius: "9999px", fontSize: "14px", fontWeight: 600, cursor: "pointer" } : { border: "1px solid #D9C5CC", background: "#fff", color: "#7A1E47", borderRadius: "8px", padding: "4px 12px", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>변경</button>
                  </div>
                  <div style={uiS3 ? { fontSize: "16px", fontWeight: 600, color: "#111111", lineHeight: 1.5 } : { fontSize: "14px", fontWeight: 800, color: "#222", lineHeight: 1.5 }}>
                    {(recipientName.trim() || customerName.trim()) || "-"} · {formatPhone(recipientPhone.trim() || customerPhone) || "-"}
                  </div>
                  <div style={uiS3 ? { marginTop: "2px", fontSize: "15px", fontWeight: 400, color: "#39393B", lineHeight: 1.5, wordBreak: "keep-all" } : { marginTop: "2px", fontSize: "13px", fontWeight: 600, color: "#444", lineHeight: 1.5, wordBreak: "keep-all" }}>
                    {address.trim() ? `${address.trim()}${detailAddress.trim() ? " " + detailAddress.trim() : ""}` : "주소 미입력"}
                  </div>
                  {/* [2026-11-29 사장님] 제출 뒤 내정보에서 주소를 바꾸면 낸 주문서도 바뀌는 줄 아는 손님이 많음 → 제출 전에 확인 한 줄 */}
                  {uiS3 ? <div style={{ marginTop: "8px", fontSize: "14px", fontWeight: 600, color: "#D30005", lineHeight: 1.45, wordBreak: "keep-all" }}>주소는 지금 확인해 주세요. 제출한 뒤에 바꾸면 이 주문서엔 안 바뀌어요.</div> : null}
                </div>

                {/* [2026-08-30 손님 김지영2231 님 사례] 배송지 연락처만 화면에 보이고,
                    정작 제출을 막는 「주문자 번호」는 아무 데도 안 보였다.
                    손님은 배송지 연락처를 휴대폰으로 고쳐놓고 "고쳤는데 왜 안 되냐"며 막혔다.
                    → 주문자 번호를 항상 같이 보여주고, 휴대폰이 아니면 제출 누르기 전에 미리 잡아준다. */}
                {(() => {
                  const ordererPhone = normalizePhone(customerPhone);
                  const phoneOk = isOrderablePhone(ordererPhone);
                  const phoneIsMobile = isMobileOrderPhone(ordererPhone);
                  // [2026-09-20 심플하게] 정상 휴대폰이면 이 카드는 안 보인다. 문제(못 내는 번호·집전화)일 때만 그 자리에 뜬다.
                  if (phoneOk && phoneIsMobile) return null;
                  return (
                    <div style={s3s({ margin: "8px 16px 0", border: `1px solid ${phoneOk ? "#E5E1DC" : "#E0344B"}`, borderRadius: "12px", padding: "12px 14px", background: phoneOk ? "#FAF8F6" : "#FFF4F5" })}>
                      <div style={s3s({ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" })}>
                        <span style={s3s({ fontSize: "13px", fontWeight: 800, color: phoneOk ? "#1A1A1A" : "#B3202F" })}>
                          {uiS3 ? "주문하시는 분 연락처" : "📱 주문하시는 분 연락처"}
                        </span>
                        <button
                          type="button"
                          onClick={() => { setFinalSubmitAcknowledged(false); openCustomerInfoEditBottomSheet("info"); }}
                          style={s3s({ flexShrink: 0, border: phoneOk ? "1px solid #D9C5CC" : "none", background: phoneOk ? "#fff" : "#E0344B", color: phoneOk ? "#7A1E47" : "#fff", borderRadius: "8px", padding: "4px 12px", fontSize: "12px", fontWeight: 700, cursor: "pointer" })}
                        >
                          {phoneOk ? "변경" : "고치기"}
                        </button>
                      </div>
                      <div style={s3s({ marginTop: "6px", fontSize: "13px", fontWeight: 800, color: phoneOk ? "#444" : "#B3202F" })}>
                        {ordererPhone ? formatPhone(ordererPhone) : "번호 없음"}
                      </div>
                      {phoneOk ? (
                        phoneIsMobile ? (
                          <div style={s3s({ marginTop: "4px", fontSize: "11.5px", color: "#8A7A7D", lineHeight: 1.6 })}>
                            입금 확인과 주문 조회에 쓰는 번호예요. 위 배송지 연락처와 달라도 괜찮습니다.
                          </div>
                        ) : (
                          /* [2026-08-30] 집·사무실 전화도 주문은 되게 열었다.
                             다만 카드결제 링크와 방송 알림톡은 휴대폰으로만 가므로 미리 알려준다. */
                          <div style={s3s({ marginTop: "6px", fontSize: "11.5px", color: "#8A6A1E", background: "#FFF8E6", border: "1px solid #F0E0B0", borderRadius: "8px", padding: "8px 10px", lineHeight: 1.7 })}>
                            {uiS3 ? "집 전화로도 주문돼요. 카드결제 링크·방송 알림톡은 휴대폰 번호로만 보내드려요." : (
                              <>
                            <b>집·사무실 전화번호로 주문하셔도 됩니다.</b><br />
                            다만 이 번호로는 <b>카드결제 링크</b>와 <b>방송 시작 알림톡</b>을 보내드릴 수 없어요.<br />
                            필요하시면 휴대폰 번호로 바꿔주세요.
                              </>
                            )}
                          </div>
                        )
                      ) : (
                        <div style={s3s({ marginTop: "6px", fontSize: "12px", color: "#B3202F", fontWeight: 700, lineHeight: 1.7 })}>
                          이 번호로는 주문서를 낼 수 없어요.<br />
                          <b>위 「고치기」를 눌러 연락처를 고쳐주세요.</b><br />
                          휴대폰(010…) 또는 집·사무실 전화(02…, 031…) 모두 됩니다.
                          <br />
                          <span style={s3s({ color: "#8A7A7D", fontWeight: 600 })}>
                            ※ 배송지 연락처를 고쳐도 이 번호는 바뀌지 않아요.
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
            {selectedItemEntries.length === 0 ? (
              <div style={s3s({ padding: "40px 18px", textAlign: "center" })}>
                <p style={s3s({ fontSize: "14px", fontWeight: 800, color: "#1A1A1A" })}>아직 담은 상품이 없습니다.</p>
                <p style={s3s({ marginTop: "6px", fontSize: "12px", fontWeight: 600, color: "#6E655E", lineHeight: 1.6 })}>상품 목록에서 [담기]를 눌러 담아 주세요.</p>
                {/* [2026-11-12] 빈 주문서 — 글만 있던 것 → 상품 보러 가는 버튼(방송 화면이면 방송 상품 목록, 아니면 주문서만 닫음). 표시·이동만 */}
                <button type="button" onClick={() => { setOrderSheetOpen(false); if (liveWatchShown) { try { window.dispatchEvent(new Event("ruru-live-open-list")); } catch { /* 무시 */ } } }} style={s3s({ marginTop: "16px", height: "48px", padding: "0 24px", borderRadius: "9999px", border: "none", background: "#111111", color: "#FFFFFF", fontSize: "15px", fontWeight: 700, fontFamily: "inherit", cursor: "pointer" })}>{liveWatchShown ? "방송 상품 보기" : "상품 보러 가기"}</button>
              </div>
            ) : (
              <div>
                {selectedItemEntries.map(({ item, index }) => {
                  const matchedRegisteredProduct = findMatchedBroadcastProduct(item, broadcastProducts);
                  const itemIsRegisteredProduct = Boolean(item.product_id || matchedRegisteredProduct);
                  const imageUrl = matchedRegisteredProduct
                    ? orderItemDisplayImage(matchedRegisteredProduct, item)
                    : getOrderItemImageUrl(item);
                  // [2026-08-28 P0-3] 손님 화면에 "없음"을 찍지 않는다. 값이 있는 옵션만 이어붙인다.
                  // item.color/item.size 저장값은 그대로 — 재고키·주문저장·송장 로직 무변경(표시 전용).
                  const optionColorText = normalizeEmptyProductOptionValue(item.color);
                  const optionSizeText = normalizeEmptyProductOptionValue(item.size);
                  const itemHasNoOptions = !optionColorText && !optionSizeText;
                  const optionSummaryText = itemHasNoOptions
                    ? ""
                    : [optionColorText, optionSizeText].filter(Boolean).join(" / ");
                  const canInlineChangeQty = itemIsRegisteredProduct && itemHasNoOptions;
                  const itemSourceLabel = itemIsRegisteredProduct ? "선택상품" : "직접입력";
                  const itemAmount = toNumber(item.product_price) * toNumber(item.qty);

                  return (
                    <article
                      key={`selected-item-${index}`}
                      style={uiS3 ? { padding: "16px", borderBottom: "1px solid #E5E5E5", display: "flex", flexWrap: "wrap", columnGap: "12px", rowGap: 0, alignItems: "flex-start" } : { padding: "12px 18px", borderBottom: "0.5px solid #E5E1DC", display: "flex", gap: "10px", alignItems: "flex-start" }}
                    >
                      <div style={uiS3 ? { width: "72px", height: "72px", borderRadius: 0, background: "#F5F5F5", flexShrink: 0, overflow: "hidden" } : { width: "54px", height: "54px", borderRadius: "8px", background: "#F0EBE8", flexShrink: 0, overflow: "hidden" }}>
                        {imageUrl ? (
                          <img src={imageUrl} alt={item.product_name} style={s3s({ width: "100%", height: "100%", objectFit: "cover" })} />
                        ) : (
                          <div style={s3s({ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "9px", fontWeight: 800, color: "#6E655E", textAlign: "center", padding: "0 4px" })}>{itemSourceLabel}</div>
                        )}
                      </div>

                      <div style={uiS3 ? { display: "contents" } : { flex: 1, minWidth: 0 }}>
                        {/* [2026-09-20 사장님] 「옵션 변경이 단가 밑에 작게 있어 누르기 애매 → 삭제 앞에, 누르기 쉽게」
                            타사(manysell) 담은 상품 줄 실측: 이름 굵게 / 「단가 × N개」 회색 / 스테퍼 36px / 줄 합계 굵게 / [삭제] 64×40.
                            우리: 오른쪽 위 [옵션 변경][삭제] 같은 크기(40px), 아래 줄 스테퍼는 옵션 시트와 같은 모양(한 상자 −/N/+). */}
                        <div style={uiS3 ? { display: "contents" } : { display: "flex", alignItems: "flex-start", gap: "8px" }}>
                          <div style={uiS3 ? { flex: "1 1 0", minWidth: 0, order: 1 } : { flex: 1, minWidth: 0 }}>
                            {/* [2026-08-13] 상품명·옵션명이 잘리면 제출 전에 확인을 못 한다 → 2줄 줄바꿈 */}
                            <div style={uiS3 ? { fontSize: "16px", fontWeight: 600, color: "#111111", lineHeight: 1.4, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const, wordBreak: "keep-all", overflowWrap: "anywhere" } : { fontSize: "14px", fontWeight: 800, color: "#1A1A1A", lineHeight: 1.35, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const, wordBreak: "keep-all", overflowWrap: "anywhere" }}>{item.product_name || "상품명 없음"}{item.chat_source === "Y" ? <span style={s3s({ marginLeft: "5px", verticalAlign: "1px", display: "inline-block", padding: "1px 6px", borderRadius: "999px", background: "#E8F0FE", color: "#1D4ED8", fontSize: "10px", fontWeight: 800 })}>채팅주문</span> : null}</div>
                            <div style={uiS3 ? { fontSize: "14px", fontWeight: 400, color: "#707072", marginTop: "4px", lineHeight: 1.45, wordBreak: "keep-all", overflowWrap: "anywhere" } : { fontSize: "12px", color: "#6E655E", marginTop: "2px", lineHeight: 1.4, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const, wordBreak: "keep-all", overflowWrap: "anywhere" }}>{uiS3 && toNumber(item.qty) <= 1 ? (optionSummaryText || "") : <>{optionSummaryText ? `${optionSummaryText} · ` : ""}{won(toNumber(item.product_price))} × {toNumber(item.qty)}개</>}</div>
                          </div>
                          <div style={uiS3 ? { display: "flex", gap: "8px", flexShrink: 0, order: 5, marginLeft: "auto", marginTop: "12px" } : { display: "flex", gap: "6px", flexShrink: 0 }}>
                            {itemIsRegisteredProduct && !itemHasNoOptions ? (
                              <button type="button" onClick={() => guardChatItem(item, `${item.product_name} · 옵션 변경`, "바꿀게요", () => openSheetItemOptionEdit(index))}
                                style={uiS3 ? { height: "40px", padding: "0 14px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", color: "#111111", fontSize: "14px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" } : { height: "40px", padding: "0 12px", borderRadius: "10px", border: "1px solid #D9C5CC", background: "#fff", color: "#7A1E47", fontSize: "13px", fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}>
                                옵션 변경
                              </button>
                            ) : null}
                            <button type="button" onClick={() => guardChatItem(item, `${item.product_name} · ${toNumber(item.qty)}개 삭제`, "삭제할게요", () => removeItem(index))} aria-label="상품 삭제"
                              style={uiS3 ? { height: "40px", padding: "0 14px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", color: "#111111", fontSize: "14px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" } : { height: "40px", padding: "0 12px", borderRadius: "10px", border: "1px solid #F0DDD9", background: "#FDF6F4", color: "#C0554A", fontSize: "13px", fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap" }}>
                              삭제
                            </button>
                          </div>
                        </div>

                        <div style={uiS3 ? { display: "contents" } : { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "8px", gap: "8px" }}>
                          <div style={uiS3 ? { display: "grid", gridTemplateColumns: "44px 44px 44px", height: "44px", alignItems: "center", gap: "4px", order: 4, marginTop: "12px" } : { display: "grid", gridTemplateColumns: "40px 44px 40px", height: "40px", borderRadius: "10px", border: "1px solid #E8E2DD", overflow: "hidden" }}>
                            <button type="button" onClick={() => guardChatItem(item, `${item.product_name} · ${toNumber(item.qty)}개 → ${Math.max(1, toNumber(item.qty) - 1)}개`, "바꿀게요", () => changeSheetItemQty(index, -1))} aria-label="수량 줄이기"
                              style={uiS3 ? { width: "44px", height: "44px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", color: "#111111", fontSize: "20px", fontWeight: 600, cursor: "pointer" } : { borderRight: "1px solid #F0EAE0", border: "none", background: "#fff", color: "#555", fontSize: "18px", fontWeight: 800, cursor: "pointer" }}>−</button>
                            <div style={uiS3 ? { display: "flex", alignItems: "center", justifyContent: "center", fontSize: "17px", fontWeight: 700, color: "#111111" } : { display: "flex", alignItems: "center", justifyContent: "center", fontSize: "15px", fontWeight: 800, color: "#222", borderLeft: "1px solid #F0EAE0", borderRight: "1px solid #F0EAE0" }}>{toNumber(item.qty)}</div>
                            <button type="button" onClick={() => guardChatItem(item, `${item.product_name} · ${toNumber(item.qty)}개 → ${toNumber(item.qty) + 1}개`, "바꿀게요", () => changeSheetItemQty(index, 1))} aria-label="수량 늘리기"
                              style={uiS3 ? { width: "44px", height: "44px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", color: "#111111", fontSize: "20px", fontWeight: 600, cursor: "pointer" } : { border: "none", background: "#fff", color: "#7A1E47", fontSize: "18px", fontWeight: 800, cursor: "pointer" }}>+</button>
                          </div>
                          <span style={uiS3 ? { flexShrink: 0, order: 2, fontSize: "16px", fontWeight: 700, color: "#111111", lineHeight: 1.4 } : { flexShrink: 0, fontSize: "15px", fontWeight: 900, color: "#7A1E47" }}>{won(itemAmount)}</span>
                        </div>
                      </div>
                      {uiS3 ? <div aria-hidden="true" style={{ order: 3, flexBasis: "100%", height: 0 }} /> : null}
                    </article>
                  );
                })}
              </div>
            )}

            {/* [셀프 연결 · 사장님 확정 위치] 주문서 확인 안 — 채팅주문 손님만 여길 보니까 남들에겐 안 거슬림 */}
            {isBroadcastOn && chatUiEnabled && chatShowFind ? (
              <div style={s3s({ padding: "2px 18px 10px" })}>
                {chatFindOpen ? ( chatLinked ? (
                  <div style={s3s({ background: "#FFF6FA", border: "1.5px solid #E8A3C0", borderRadius: "12px", padding: "12px" })}>
                    <div style={s3s({ fontSize: "14px", fontWeight: 900, color: "#7A1E47" })}>{uiS3 ? "채팅 주문 다시 불러오기" : "🔄 채팅 주문 다시 불러오기"}</div>
                    <div style={s3s({ fontSize: "12px", fontWeight: 700, color: "#A96E86", margin: "4px 0 9px", lineHeight: 1.6 })}>회수되었거나 지워진 <b>내 채팅 주문</b>을 다시 담아드려요.</div>
                    <div style={s3s({ display: "flex", gap: "7px" })}>
                      <button type="button" onClick={() => void findMyChatOrders(undefined, true)} style={s3s({ flex: 1, height: "40px", border: "none", borderRadius: "10px", background: "#7A1E47", color: "#fff", fontSize: "13.5px", fontWeight: 900, cursor: "pointer" })}>내 주문 다시 담기</button>
                      <button type="button" onClick={() => setChatFindOpen(false)} style={s3s({ flexShrink: 0, height: "40px", padding: "0 12px", border: "none", borderRadius: "10px", background: "transparent", color: "#B08FA0", fontSize: "13px", fontWeight: 700, cursor: "pointer" })}>닫기</button>
                    </div>
                  </div>
                ) : (
                  <div style={s3s({ background: "#FFF6FA", border: "1.5px solid #E8A3C0", borderRadius: "12px", padding: "10px 12px" })}>
                    <div style={s3s({ fontSize: "14px", fontWeight: 900, color: "#7A1E47" })}>{uiS3 ? "채팅으로 주문하셨나요?" : "💬 채팅으로 주문하셨나요?"}</div>
                    <div style={s3s({ fontSize: "12px", fontWeight: 700, color: "#A96E86", margin: "4px 0 9px", lineHeight: 1.6 })}>채팅 닉네임 <b>한 글자</b>만 쳐도 이름이 떠요 — 고르면 <b>주문이 바로 담깁니다.</b></div>
                    <div style={s3s({ display: "flex", gap: "7px" })}>
                      <input value={chatFindName} onChange={(e) => onChatFindNameChange(e.target.value)} placeholder="채팅 닉네임 입력"
                        style={s3s({ flex: 1, minWidth: 0, height: "38px", borderRadius: "10px", border: "1px solid #E8D5DD", padding: "0 12px", fontSize: "14px", fontWeight: 700 })} />
                      <button type="button" onClick={() => void findMyChatOrders()} style={s3s({ flexShrink: 0, height: "38px", padding: "0 15px", border: "none", borderRadius: "10px", background: "#7A1E47", color: "#fff", fontSize: "13px", fontWeight: 900, cursor: "pointer" })}>찾기</button>
                      <button type="button" onClick={() => setChatFindOpen(false)} style={s3s({ flexShrink: 0, height: "38px", padding: "0 9px", border: "none", borderRadius: "10px", background: "transparent", color: "#B08FA0", fontSize: "13px", fontWeight: 700, cursor: "pointer" })}>닫기</button>
                    </div>
                    {chatFindSug.length > 0 ? (
                      <div style={s3s({ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "8px" })}>
                        {chatFindSug.map((n) => (
                          <button key={n} type="button"
                            onClick={() => { setChatFindName(n); setChatFindSug([]); void findMyChatOrders(n); }}
                            style={s3s({ padding: "7px 12px", border: "1px solid #E8A3C0", borderRadius: "999px", background: "#fff", color: "#7A1E47", fontSize: "13px", fontWeight: 800, cursor: "pointer" })}>
                            {n}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) ) : (
                  <button type="button" onClick={() => setChatFindOpen(true)}
                    style={s3s({ width: "100%", padding: "7px 0", border: "none", background: "transparent", color: "#B08FA0", fontSize: "12px", fontWeight: 700, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: "3px" })}>
                    {uiS3 ? "채팅으로 주문했는데 주문서에 안 보이나요?" : "💬 채팅으로 주문했는데 주문서에 안 보이나요?"}
                  </button>
                )}
              </div>
            ) : null}

            {/* [2026-09-20 사장님 「심플하게」] 결제 = 버튼 2개(라벨만) + 고른 쪽 밑에 한 줄.
                무통장: 「{닉네임} 이름으로 입금」 / 카드: 「제출하면 카톡으로 결제링크」 + 최소금액. 요청사항은 접어 둠. 계산·제출 로직 무변경. */}
            {uiS3 && selectedItemEntries.length === 0 ? null : (
            <section id="order-pay-section" style={uiS3 ? { padding: "16px", borderTop: "1px solid #E5E5E5" } : { padding: "14px 18px", borderTop: "0.5px solid #E5E1DC" }}>
              <div style={uiS3 ? { fontSize: "15px", fontWeight: 700, color: "#111111", marginBottom: "10px" } : { fontSize: "14px", fontWeight: 800, color: "#1A1A1A", marginBottom: "8px" }}>결제</div>
              <div style={s3s({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" })}>
                {(["무통장입금", "카드결제"] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(method);
                      setPayMissingHint(false);
                      if (method === "무통장입금") void syncCartReservationsRef.current();
                    }}
                    data-at={`pay-${method}`}
                    aria-pressed={uiS3 ? paymentMethod === method : undefined}
                    style={uiS3 ? { height: "52px", borderRadius: "8px", border: paymentMethod === method ? "1px solid #111111" : "1px solid #CACACB", background: paymentMethod === method ? "#111111" : "#FFFFFF", cursor: "pointer", fontSize: "15px", fontWeight: 600, color: paymentMethod === method ? "#FFFFFF" : "#111111", fontFamily: "inherit" } : { height: "48px", borderRadius: "12px", border: paymentMethod === method ? "2px solid #7A1E47" : "1px solid #E5E1DC", background: paymentMethod === method ? "#F9EEF3" : "#fff", cursor: "pointer", fontSize: "15px", fontWeight: 800, color: paymentMethod === method ? "#7A1E47" : "#444" }}
                  >
                    {method === "카드결제" ? `카드결제 +${cardRateForCustomer}%` : method}
                  </button>
                ))}
              </div>
              {payMissingHint && !paymentMethod ? (
                <div role="alert" style={{ marginTop: "8px", fontSize: "14px", fontWeight: 700, color: "#D30005" }}>결제 방법을 골라 주세요</div>
              ) : null}
              {uiS3 && !paymentMethod ? null : (
              <div style={uiS3 ? { marginTop: "10px", borderRadius: "8px", background: "#F5F5F5", border: "none", padding: "12px 14px", fontSize: "15px", fontWeight: 400, lineHeight: 1.6, color: "#39393B", wordBreak: "keep-all" } : { marginTop: "8px", borderRadius: "10px", background: "#FAF8F6", border: "1px solid #E5E1DC", padding: "9px 12px", fontSize: "13px", fontWeight: 800, lineHeight: 1.6, color: "#4B3540", wordBreak: "keep-all" }}>
                {paymentMethod === "카드결제" ? (
                  <>카드결제는 택배비 포함 {cardPaymentMinAmount.toLocaleString()}원 이상 가능해요. 제출하면 <b style={uiS3 ? { color: "#111111", fontWeight: 700 } : { color: "#7A1E47" }}>카카오톡으로 결제링크</b>를 보내드려요.</>
                ) : (
                  <>입금자명 <b style={uiS3 ? { color: "#111111", fontWeight: 700 } : { color: "#7A1E47" }}>「{youtubeNickname.trim() || customerName.trim() || "-"}」</b>{(() => { const n = (youtubeNickname.trim() || customerName.trim() || "-"); const c = n.charCodeAt(n.length - 1) - 0xac00; if (c < 0 || c > 11171) return "(으)로"; const j = c % 28; return j === 0 || j === 8 ? "로" : "으로"; })()} 입금해 주세요.</>
                )}
              </div>
              )}

              {paymentMethod === "무통장입금" && cartBankAccountOverride && finalPaymentAmount > 0 ? (
                <div style={s3s({ marginTop: "8px", borderRadius: "12px", border: "1.5px solid #E0C56E", background: "#FFFBEB", padding: "11px 12px" })}>
                  <div style={s3s({ display: "flex", alignItems: "center", gap: "10px" })}>
                    <div style={s3s({ flex: 1, minWidth: 0 })}>
                      <div style={s3s({ fontSize: "11px", fontWeight: 800, color: "#6E655E" })}>입금 계좌</div>
                      <div style={s3s({ marginTop: "2px", fontSize: "15px", fontWeight: 900, color: "#1A1A1A", wordBreak: "break-all" })}>
                        {cartBankAccountOverride.bankName} {cartBankAccountOverride.bankAccount}
                      </div>
                      <div style={s3s({ fontSize: "12px", fontWeight: 700, color: "#555" })}>예금주 {cartBankAccountOverride.bankHolder}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(cartBankAccountOverride.bankAccount);
                          showCustomerNotice("계좌번호를 복사했습니다.", "success");
                        } catch {
                          showCustomerNotice(cartBankAccountOverride.bankAccount);
                        }
                      }}
                      style={s3s({ flexShrink: 0, minHeight: "38px", borderRadius: "10px", border: "1px solid #D9C5CC", background: "#fff", padding: "0 12px", fontSize: "12px", fontWeight: 900, color: "#7A1E47" })}
                    >
                      복사
                    </button>
                  </div>
                  <div style={s3s({ marginTop: "8px", borderRadius: "9px", background: "#FFF3CD", padding: "8px 9px", fontSize: "11.5px", fontWeight: 900, lineHeight: 1.5, color: "#7A1E47", wordBreak: "keep-all" })}>
                    입금 계좌는 변경될 수 있습니다. 입금 전 이 화면의 계좌번호를 꼭 확인해 주세요.
                  </div>
                </div>
              ) : null}

              {/* [2026-09-20 사장님] 「접혀 있으면 난독증 손님은 모른다」 → 항상 펼쳐 둔다(작게). */}
              <label className="mt-3 block">
                <span className={uiS3 ? "mb-2 block" : "mb-2 block text-[13px] font-black tracking-[-0.04em] text-slate-700"} style={uiS3 ? { fontSize: "15px", fontWeight: 700, color: "#111111" } : undefined}>요청사항 <span style={uiS3 ? { fontSize: "14px", fontWeight: 400, color: "#707072" } : { fontWeight: 700, color: "#6E655E" }}>(선택)</span></span>
                <textarea
                  value={requestMemo}
                  onChange={(event) => setRequestMemo(event.target.value)}
                  placeholder="예) 문 앞에 놓아 주세요 / 배송 전 연락 주세요"
                  rows={2}
                  className={uiS3 ? "w-full resize-none" : "w-full resize-none rounded-[14px] border border-slate-200 bg-slate-50 p-3 text-[15px] font-bold leading-relaxed tracking-[-0.04em] outline-none focus:border-rose-deep"}
                  style={uiS3 ? { display: "block", boxSizing: "border-box", borderRadius: "16px", border: "1px solid #CACACB", background: "#FFFFFF", padding: "12px 16px", fontSize: "16px", fontWeight: 400, lineHeight: 1.5, color: "#111111", outlineColor: "#111111" } : undefined}
                />
              </label>
            </section>
            )}

            {/* [㉜ 3단계] 담은 상품 0개면 금액표(상품금액·총 입금금액·포인트 적립) 영역 숨김 — 표시만, 계산 무관 */}
            {uiS3 && selectedItemEntries.length === 0 ? null : (
            <section
              data-ruru-price-section="redesigned"
              style={uiS3 ? { padding: "16px", borderTop: "1px solid #E5E5E5" } : { padding: "16px 18px", borderTop: "0.5px solid #E5E1DC" }}
            >
              {/* [2026-09-20 심플하게] 「최종 확인 / 결제금액 확인 / …확인해 주세요」 설명 3줄 삭제 — 금액표만. */}
              {combineShippingCheckError && (
                <div role="status" className={uiS3 ? "mb-3" : "mb-3 text-[12px] font-bold text-red-700"} style={uiS3 ? { fontSize: "14px", fontWeight: 600, color: "#D30005", lineHeight: 1.5 } : undefined}>{combineShippingCheckError}</div>
              )}
              {!combineShippingCheckError && shippingNoticeText && (
                <div className={uiS3 ? "mb-3 break-keep" : "mb-3 break-keep text-[12px] font-bold leading-relaxed tracking-[-0.04em]"} style={uiS3 ? { fontSize: "14px", fontWeight: 600, lineHeight: 1.5, color: shippingFee > 0 ? "#39393B" : "#007D48" } : { color: shippingFee > 0 ? "#80522B" : "#0F6E56" }}>
                  {uiS3 ? null : <>{shippingFee > 0 ? "🚚" : "✅"} </>}{shippingNoticeText}
                </div>
              )}

              {/* [2026-11-10 08:06 사장님] 금액표 위 「구독 인증하면 배송비 N원 빠져요」 줄 삭제 — 주문서 맨 위 카드와 같은 말이라 중복 */}

              <div data-ruru-price-summary-wrapper="flat">
                <OrderPriceSummaryBox
                  tone={uiS3 ? "v2" : undefined}
                  productAmount={productAmount}
                  shippingFee={shippingFee}
                  shippingWaivedFrom={subscribeWaivedAmount > 0 ? shippingFeeBeforeSubscribe : undefined}
                  shippingWaivedLabel={shippingFee > 0 && isRemoteAreaShippingAddress ? (subscribeRemoteDiscount > 0 ? "구독 할인 · 기본 무료 + 제주·도서산간 추가 할인" : "구독 할인 · 제주·도서산간 추가분만") : "구독 무료배송"}
                  shipCreditAmount={shipCreditApplied}
                  cardExtra={cardExtra}
                  totalAmount={totalAmount}
                  paymentMethod={paymentMethod === "카드결제" ? "카드결제" : "무통장입금"}
                  customerPointBalance={customerPointBalance}
                  customerPointLoading={customerPointLoading}
                  customerPointLoadFailed={customerPointLoadFailed}
                  pointUseInput={commaNumberText(pointUseInput)}
                  pointUsedAmount={selectedPointUseAmount}
                  finalAmount={finalPaymentAmount}
                  pointEarnRate={pointEarnRateForDisplay}
                  showPointUse={customerPointBalance >= 1000 && totalAmount > 0}
                  onPointUseInputChange={(value) => setPointUseInput(onlyNumber(value))}
                  onUseAllPoints={() => setPointUseInput(String(Math.min(customerPointBalance, totalAmount)))}
                />
              </div>

              {!hasPrivacyConsent && !hasSavedOrderCustomerInfo && (
                <label id="order-privacy-consent" className={uiS3 ? "mt-4 flex cursor-pointer items-start gap-3" : "mt-4 flex cursor-pointer items-start gap-3 rounded-[22px] bg-rose-soft p-4 text-[13px] font-black leading-relaxed tracking-[-0.04em] text-rose-deep ring-1 ring-rose-line active:scale-[0.99]"} style={uiS3 ? { borderRadius: "8px", background: "#F5F5F5", padding: "16px", fontSize: "15px", fontWeight: 600, lineHeight: 1.5, color: "#111111" } : undefined}>
                  <input
                    type="checkbox"
                    checked={privacyConsentChecked}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setPrivacyConsentChecked(checked);
                      if (checked && typeof window !== "undefined") {
                        window.localStorage.setItem(PRIVACY_CONSENT_STORAGE_KEY, PRIVACY_CONSENT_VERSION);
                      }
                    }}
                    className={uiS3 ? "mt-0.5 h-5 w-5 shrink-0" : "mt-1 h-5 w-5 shrink-0 accent-rose-deep"}
                    style={uiS3 ? { accentColor: "#111111" } : undefined}
                  />
                  <span>
                    [필수] 개인정보 수집·이용 및 배송정보 제공 안내를 확인했습니다.
                    <br />
                    <span className={uiS3 ? undefined : "text-slate-500"} style={uiS3 ? { fontSize: "14px", fontWeight: 400, color: "#707072" } : undefined}>한 번 동의하면 다음부터 다시 묻지 않습니다.</span>
                  </span>
                </label>
              )}

              {/* [2026-09-20 심플하게] ⚠️ 배송지 확인 경고 상자 삭제 — 제출 버튼 위 체크칸(배송지·상품·옵션·수량 확인)이 같은 역할. */}

            </section>
            )}
          </CustomerBottomSheet>
          )}

            <CustomerMissingDetailAddressPanel
              open={missingDetailAddressConfirmOpen}
              onClose={() => setMissingDetailAddressConfirmOpen(false)}
              onConfirm={submitOrderWithoutDetailAddress}
            />

            {customerBlockStatus.blocked ? <CustomerBlockedNotice /> : null}

          {/* 상품 이미지 크게 보기 (lightbox) */}
          {lightboxImage ? (
            <div
              style={{ position: "fixed", inset: 0, zIndex: 150, display: lightboxZoom > 1 ? "block" : "flex", alignItems: lightboxZoom > 1 ? undefined : "center", justifyContent: lightboxZoom > 1 ? undefined : "center", background: "rgba(0,0,0,0.9)", padding: lightboxZoom > 1 ? "72px 0 104px" : "72px 20px 104px", overflow: "auto", touchAction: lightboxZoom > 1 ? "pan-x pan-y" : "none" }}
              onClick={closeLightbox}
              onWheel={(event) => {
                event.preventDefault();
                changeLightboxZoom(event.deltaY < 0 ? 0.5 : -0.5);
              }}
              onTouchStart={(event) => {
                if (event.touches.length >= 2) {
                  const first = event.touches[0];
                  const second = event.touches[1];
                  lightboxPinchRef.current = {
                    distance: Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
                    zoom: lightboxZoom,
                  };
                  lightboxTouchStartXRef.current = null;
                  return;
                }
                lightboxTouchStartXRef.current = event.touches[0]?.clientX ?? null;
              }}
              onTouchMove={(event) => {
                if (event.touches.length < 2 || !lightboxPinchRef.current) return;
                event.preventDefault();
                const first = event.touches[0];
                const second = event.touches[1];
                const distance = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
                const startDistance = Math.max(1, lightboxPinchRef.current.distance);
                setLightboxZoom(clampLightboxZoom(lightboxPinchRef.current.zoom * (distance / startDistance)));
              }}
              onTouchEnd={(event) => {
                if (lightboxPinchRef.current) {
                  if (event.touches.length < 2) lightboxPinchRef.current = null;
                  lightboxTouchStartXRef.current = null;
                  return;
                }
                if (lightboxZoom > 1 || lightboxTouchStartXRef.current === null) return;
                const endX = event.changedTouches[0]?.clientX ?? lightboxTouchStartXRef.current;
                const distance = endX - lightboxTouchStartXRef.current;
                lightboxTouchStartXRef.current = null;
                if (Math.abs(distance) >= 45) moveLightbox(distance > 0 ? -1 : 1);
              }}
            >
              <div onClick={(event) => event.stopPropagation()} style={{ position: "fixed", zIndex: 4, top: "14px", left: "14px", right: "72px", minHeight: "44px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", borderRadius: "12px", background: "rgba(20,16,18,0.72)", padding: "8px 12px", color: "#fff", backdropFilter: "blur(8px)" }}>
                <strong style={{ minWidth: 0, fontSize: "13px", lineHeight: 1.35, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" as const, wordBreak: "keep-all", overflowWrap: "anywhere" }}>{lightboxTitle || "상품 사진"}</strong>
                {lightboxImages.length > 1 ? <span style={{ flexShrink: 0, borderRadius: "999px", background: "rgba(255,255,255,0.16)", padding: "4px 8px", fontSize: "11px", fontWeight: 900 }}>사진 {lightboxIndex + 1} / {lightboxImages.length}</span> : null}
              </div>
              <button type="button" onClick={(event) => { event.stopPropagation(); closeLightbox(); }} aria-label="닫기" style={{ position: "fixed", zIndex: 5, top: "16px", right: "16px", width: "44px", height: "44px", borderRadius: "50%", border: "none", background: "rgba(255,255,255,0.2)", color: "#fff", fontSize: "22px", cursor: "pointer" }}>✕</button>
              {lightboxImages.length > 1 ? (
                <>
                  <button type="button" aria-label="이전 사진" onClick={(event) => { event.stopPropagation(); moveLightbox(-1); }} style={{ position: "fixed", zIndex: 3, left: "12px", top: "50%", transform: "translateY(-50%)", width: "48px", height: "58px", borderRadius: "16px", border: "1px solid rgba(255,255,255,0.26)", background: "rgba(0,0,0,0.38)", color: "#fff", fontSize: "30px", fontWeight: 900, cursor: "pointer" }}>‹</button>
                  <button type="button" aria-label="다음 사진" onClick={(event) => { event.stopPropagation(); moveLightbox(1); }} style={{ position: "fixed", zIndex: 3, right: "12px", top: "50%", transform: "translateY(-50%)", width: "48px", height: "58px", borderRadius: "16px", border: "1px solid rgba(255,255,255,0.26)", background: "rgba(0,0,0,0.38)", color: "#fff", fontSize: "30px", fontWeight: 900, cursor: "pointer" }}>›</button>
                </>
              ) : null}
              <div onClick={(event) => event.stopPropagation()} style={{ position: "fixed", zIndex: 4, left: "50%", bottom: "42px", transform: "translateX(-50%)", display: "flex", alignItems: "center", overflow: "hidden", border: "1px solid rgba(255,255,255,0.28)", borderRadius: "14px", background: "rgba(25,20,22,0.78)", boxShadow: "0 8px 24px rgba(0,0,0,0.28)" }}>
                <button type="button" aria-label="사진 축소" disabled={lightboxZoom <= 1} onClick={() => changeLightboxZoom(-0.5)} style={{ width: "44px", height: "42px", border: "none", borderRight: "1px solid rgba(255,255,255,0.18)", background: "transparent", color: lightboxZoom <= 1 ? "rgba(255,255,255,0.35)" : "#fff", fontSize: "24px", fontWeight: 900, cursor: lightboxZoom <= 1 ? "default" : "pointer" }}>−</button>
                <span style={{ minWidth: "66px", color: "#fff", textAlign: "center", fontSize: "13px", fontWeight: 900 }}>{Math.round(lightboxZoom * 100)}%</span>
                <button type="button" aria-label="사진 확대" disabled={lightboxZoom >= 4} onClick={() => changeLightboxZoom(0.5)} style={{ width: "44px", height: "42px", border: "none", borderLeft: "1px solid rgba(255,255,255,0.18)", background: "transparent", color: lightboxZoom >= 4 ? "rgba(255,255,255,0.35)" : "#fff", fontSize: "22px", fontWeight: 900, cursor: lightboxZoom >= 4 ? "default" : "pointer" }}>＋</button>
                <button type="button" onClick={() => setLightboxZoom(1)} style={{ height: "42px", padding: "0 13px", border: "none", borderLeft: "1px solid rgba(255,255,255,0.18)", background: "transparent", color: "#fff", fontSize: "12px", fontWeight: 900, cursor: "pointer" }}>맞춤</button>
              </div>
              <div style={{ position: "fixed", zIndex: 3, left: "50%", bottom: "14px", transform: "translateX(-50%)", color: "rgba(255,255,255,.88)", fontSize: "11px", fontWeight: 700, pointerEvents: "none", whiteSpace: "nowrap" }}>{lightboxImages.length > 1 && lightboxZoom <= 1 ? "좌우로 넘기기 · 두 손가락 확대" : "두 손가락 또는 ＋/−로 확대·축소"}</div>
              <img src={lightboxImage} alt={`${lightboxTitle || "상품"} ${lightboxIndex + 1}번째 사진`} draggable={false} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); setLightboxZoom((value) => value > 1 ? 1 : 2); }} style={{ display: "block", width: lightboxZoom > 1 ? `${lightboxZoom * 100}vw` : "auto", height: "auto", maxWidth: lightboxZoom > 1 ? "none" : "calc(100vw - 40px)", maxHeight: lightboxZoom > 1 ? "none" : "calc(100dvh - 176px)", flexShrink: 0, margin: lightboxZoom > 1 ? "0" : "auto", objectFit: "contain", borderRadius: lightboxZoom > 1 ? "0" : "12px", cursor: lightboxZoom > 1 ? "zoom-out" : "zoom-in", touchAction: lightboxZoom > 1 ? "pan-x pan-y" : "none", userSelect: "none" }} />
            </div>
          ) : null}

          {/* [UI] 담기 완료 — 차단형 모달 → 비차단 자동소멸 토스트 (방송 중 연속 담기 안 끊기게. 하단바가 담은 개수 표시 담당) */}
          {/* [2026-09-20 사장님 지적] 「주문서 확인」 버튼이 바로 아래 있는데 [담은 상품 보기]가 또 떠서 헷갈리고,
              토스트가 그 장바구니 바를 «덮고» 있었다.
              근거: Material Design 3 Snackbar 지침(직접 확인) — ①「자주 쓰는 터치 영역이나 내비게이션 앞에 두지 말 것」
              ②「아래쪽 다른 UI(도킹된 바 등)와 겹치면 위로 밀어 올릴 것」 ③ 동작 버튼은 있어도 하나, 필수가 아님.
              → 중복 버튼을 «버리고», 장바구니 바 위로 올려 아무것도 가리지 않게 했다. 담은 개수·금액·이동은 아래 바가 담당. */}
          {/* [㉜ 2단계] 새 모양은 CartAddFeedbackV2(사진 날아가기 + 바 위 한 줄). 기존 토스트는 스위치 꺼진 손님만. */}
          {uiV2 ? (() => {
            const added = cartAddedItem as Partial<OrderItem> | null;
            const addedId = String(added?.product_id ?? "");
            const addedProduct = addedId ? [...broadcastProducts, ...groupBuyQuickProductsFromCatalog].find((p) => String(p?.id ?? "") === addedId) : undefined;
            const opts = [normalizeEmptyProductOptionValue(String(added?.color ?? "")), normalizeEmptyProductOptionValue(String(added?.size ?? ""))].filter(Boolean).join(" / ");
            const qtyText = `${Math.max(1, Number(added?.qty) || 1)}개`;
            return (
              <CartAddFeedbackV2
                open={cartAddedOpen}
                nonce={cartFxNonce}
                productName={String(added?.product_name || "상품")}
                optionText={opts ? `${opts} · ${qtyText}` : qtyText}
                image={addedProduct ? orderItemDisplayImage(addedProduct, { product_name: added?.product_name, color: added?.color }) : ""}
              />
            );
          })() : null}
          {cartAddedOpen && !uiV2 && (
            <div
              role="status"
              aria-live="polite"
              style={{
                position: "fixed", left: "50%", transform: "translateX(-50%)",
                // 하단 탭(68) + 장바구니 바(약 56) + 여백 → 절대 겹치지 않는 높이
                bottom: "calc(134px + env(safe-area-inset-bottom))",
                zIndex: 140, width: "max-content", maxWidth: "92%",
                background: "rgba(52,20,31,0.94)", color: "#fff",
                borderRadius: "999px", padding: "10px 16px",
                display: "flex", alignItems: "center", gap: "8px",
                boxShadow: "0 8px 24px rgba(0,0,0,0.28)", pointerEvents: "none",
              }}
            >
              <span style={{ flexShrink: 0, width: "20px", height: "20px", borderRadius: "50%", background: "#0F6E56", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "12px", fontWeight: 900 }}>✓</span>
              <span style={{ minWidth: 0, fontSize: "13px", fontWeight: 800, lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {cartAddedItem ? `${String(cartAddedItem.product_name || "상품")} ${Number(cartAddedItem.qty) || 1}개 담았어요` : "주문서에 담았어요"}
              </span>
            </div>
          )}

          {/* [2026-09-20] 가운데 확인창 «한 벌»(CustomerDialog): ✕·배경·뒤로가기·ESC 동일, 1:1 [취소][동사]. 동작(a.run) 무변경. */}
          {chatGuardAction ? (
            <CustomerDialog
              open
              onClose={() => setChatGuardAction(null)}
              icon={uiS5 ? undefined : "⚠️"}
              title="잠깐만요!"
              primary={{ label: chatGuardAction.verb, onClick: () => { const a = chatGuardAction; setChatGuardAction(null); a.run(); } }}
            >
              <div style={s5s({ background: "#F9EEF3", borderRadius: "12px", padding: "10px 12px", fontSize: "13.5px", fontWeight: 800, color: "#7A1E47" })}>{chatGuardAction.label}</div>
              <div style={s5s({ marginTop: "10px" })}>임의로 수정·취소하시면 <b style={s5s({ color: "#3A2F34" })}>상품이 잘못 가거나 누락될 수 있어요.</b></div>
              <div style={s5s({ marginTop: "6px" })}>방송 채팅으로 <b style={s5s({ color: "#3A2F34" })}>루루언니에게 먼저 여쭤본 뒤</b> 바꿔 주세요{uiS5 ? "" : " 🙏"}</div>
            </CustomerDialog>
          ) : null}

          {chatNameChanged ? (
            <CustomerDialog
              open
              onClose={() => { setChatNameChanged(null); chatNameChangeDismissedRef.current = true; }}
              title={uiS5 ? "유튜브 이름이 바뀌셨네요!" : "📺 유튜브 이름이 바뀌셨네요!"}
              cancelLabel="나중에"
              primary={{ label: "똑같이 바꾸기", onClick: () => { void applyChatNameChange(); } }}
            >
              유튜브 이름이 <b style={s5s({ color: "#7A1E47" })}>{chatNameChanged}</b>(으)로 확인됐어요.<br />사이트 닉네임도 똑같이 바꿀까요?<br /><span style={s5s({ fontSize: "12.5px", color: "#999" })}>똑같아야 주문 확인과 입금 확인이 정확해요.</span>
            </CustomerDialog>
          ) : null}

          {giftConfirm ? (
            <CustomerDialog
              open
              onClose={() => finishGiftConfirm(false)}
              title="받는 분이 주문자와 달라요"
              cancelLabel="배송지 바꾸기"
              primary={{ label: "이분께 보내요", onClick: () => finishGiftConfirm(true) }}
            >
              <div style={s5s({ background: "#F5F5F5", borderRadius: "12px", padding: "10px 12px", fontSize: "14px", lineHeight: 1.5, color: "#111" })}>
                <div><b>받는 분</b> {giftConfirm.recipient}{giftConfirm.phone ? ` (${giftConfirm.phone})` : ""}</div>
                <div style={s5s({ marginTop: "4px", wordBreak: "keep-all" })}><b>주소</b> {giftConfirm.address || "-"}</div>
              </div>
              <div style={s5s({ marginTop: "10px" })}>선물처럼 이분께 보내는 주문이면 [이분께 보내요], 내가 받을 주문이면 [배송지 바꾸기]를 눌러 주세요.</div>
            </CustomerDialog>
          ) : null}

          {duplicateWarningOpen && (
            <CustomerDialog
              open
              onClose={() => { setDuplicateWarningOpen(false); setDuplicateWarningPendingAction(null); }}
              icon={uiS5 ? undefined : "🚨"}
              title="이미 주문서를 낸 상품이에요"
              cancelLabel="안 담을게요"
              primary={{ label: "하나 더 담기", onClick: () => { const action = duplicateWarningPendingAction; setDuplicateWarningOpen(false); setDuplicateWarningPendingAction(null); action?.(); } }}
            >
              같은 상품을 이미 주문하셨어요. 주문내역에서 확인할 수 있어요.
            </CustomerDialog>
          )}

          {registeredOptionSelectProduct && (() => {
            // [2026-09-20 사장님] 「사진 없는 상품은 위에 딱 붙어 답답하고 밑은 남아돈다」
            //   사진이 하나도 없는 «단순» 상품(브랜드묶음·조합형 아님)은 반 높이 시트 + 위 여백. 사진 있으면 전체 높이 그대로.
            const optionSheetHasPhoto = Boolean(registeredOptionBrandDetailPhotos[0] || registeredOptionComboPhotos[registeredOptionDetail] || pickOrderProductImageUrl(registeredOptionSelectProduct) || registeredOptionAllImages.length > 0);
            const optionSheetSimple = !registeredOptionBrandGroup && !registeredOptionComboInfo && !registeredOptionAxes3;
            const optionSheetHalf = !optionSheetHasPhoto && optionSheetSimple;
            const optionNoticeNote = (parseProductSuggestionNote(registeredOptionSelectProduct.product_note) || {}) as Record<string, unknown>;
            const optionNoticePresentation = resolveProductNoticePresentationFor({
              productMode: effectiveProductNoticeMode(optionNoticeNote.order_notice_mode, Array.isArray((registeredOptionSelectProduct as any).badge_types) && (registeredOptionSelectProduct as any).badge_types.length ? (registeredOptionSelectProduct as any).badge_types : [(registeredOptionSelectProduct as any).badge_type]),
              productCustom: optionNoticeNote.order_notice_custom,
              globalMode: productNoticeGlobal.mode,
              globalCustom: productNoticeGlobal.custom,
              inShop: (registeredOptionSelectProduct as any).in_shop,
            });
            return (
          <CustomerBottomSheet
            open={!introOptionsSuspended}
            size={optionSheetHalf ? "half" : "full"}
            onClose={closeRegisteredOptionSelectSheet}
            ariaLabel="옵션 선택"
            tone={uiV2 ? "v2" : undefined}
            stabilizeHeaderHeight
            headerHeightKey={registeredOptionSelectProduct.id}
            bodyDataAttr="data-registered-option-scroll"
            bodyPadding={optionSheetHasPhoto ? "0 16px 16px" : "16px 16px 16px"}
            onBodyScroll={(event) => {
              const collapsed = event.currentTarget.scrollTop > 200;
              if (collapsed !== registeredOptionHeroCollapsed) setRegisteredOptionHeroCollapsed(collapsed);
            }}
            headerLeft={registeredOptionHeroCollapsed || registeredOptionBrandPickStage ? (() => {
              const compactLogo = registeredOptionBrandPickStage; // [2026-11-08] 브랜드 고르기 단계 = 44px 로고(확대 없음)
              return (
                <>
                    {(() => {
                      // [2026-09-09 3순위 · 실측 기반] 대표사진 60 → 88px.
                      //   무신사(375px 화면)·지그재그 실측: 대표사진은 «화면 폭 100%»(375x450 / 375x375).
                      //   우리 시트는 «옵션 고르는 화면»이라 사진을 화면 폭으로 키우면 옵션이 화면 밖으로 밀린다
                      //   (방송 중 빠른 담기가 1순위) → 썸네일 46px 과 «확실히 구분»되는 88px 로 키우고,
                      //   대신 «지금 보는 사진 / 더 있음 / 확대»를 표시로 알린다.
                      const defaultHeroPhoto = registeredOptionBrandDetailPhotos[0] || registeredOptionComboPhotos[registeredOptionDetail] || pickOrderProductImageUrl(registeredOptionSelectProduct);
                      const selectedPhoto = registeredOptionHeroPhoto || defaultHeroPhoto;
                      return <div onClick={() => { if (selectedPhoto && !compactLogo) openLightbox(selectedPhoto, registeredOptionAllImages, registeredOptionPhotoTitle); }} style={sv({ position: "relative", width: compactLogo ? "44px" : "64px", height: compactLogo ? "44px" : "64px", flexShrink: 0, borderRadius: compactLogo ? "10px" : "14px", overflow: "hidden", background: "#F0EBE8", cursor: selectedPhoto ? "zoom-in" : "default" })}>
                      {selectedPhoto ? (
                        <img src={selectedPhoto} alt={registeredOptionDetail || registeredOptionSelectProduct.product_name} style={sv({ width: "100%", height: "100%", objectFit: "cover" })} />
                      ) : registeredOptionBrandGroup ? (
                        <div style={sv({ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "3px", background: "linear-gradient(145deg,#fff,#F7EFF2)", color: "#2F2026", textAlign: "center", padding: "5px" })}>
                          <span style={sv({ fontFamily: "Georgia, 'Times New Roman', serif", fontSize: "10px", fontWeight: 800, letterSpacing: "0.04em", lineHeight: 1.05 })}>{registeredOptionBrandGroup.brandEn || registeredOptionBrandGroup.brandKo}</span>
                          <span style={sv({ fontSize: "8px", fontWeight: 800, color: "#7A1E47" })}>{registeredOptionBrandGroup.brandKo}</span>
                        </div>
                      ) : null}
                      {/* [2026-09-09] 「눌러도 되는지 몰랐다」 → 확대 신호를 사진 위에 붙인다 (모바일엔 마우스 커서가 없다) */}
                      {selectedPhoto && !compactLogo ? <span style={sv({ position: "absolute", right: "4px", bottom: "4px", borderRadius: "999px", background: "rgba(0,0,0,0.72)", padding: "3px 7px", color: "#fff", fontSize: "10px", fontWeight: 900, lineHeight: 1 })}>{uiV2 ? "크게" : "🔍 크게"}</span> : null}
                    </div>;
                    })()}
                </>
              );
            })() : undefined}
            title={registeredOptionBrandPickStage ? <span style={{ fontSize: "20px", fontWeight: 700 }}>{registeredOptionSelectProduct.product_name}</span> : (registeredOptionDetail || registeredOptionSelectProduct.product_name)}
            subtitle={(
              <div style={sv({ minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" })}>
                {/* [16:11 사장님] 상품명 바로 아래 빨간 한 줄 — 「방송 접수 없이 바로 구매 가능!」/「방송 접수 완료 후 구매 가능!」(새 모양) */}
                {uiV2 && (!registeredOptionHeroCollapsed || registeredOptionBrandPickStage) && optionNoticePresentation.badge ? (
                  <div data-product-order-notice-line style={{ flexBasis: "100%", fontSize: "15px", fontWeight: 700, lineHeight: 1.4, color: "#D30005", wordBreak: "keep-all" }}>{optionNoticePresentation.badge}</div>
                ) : null}
                {(!registeredOptionComboInfo || registeredOptionDetail) && <ProductDiscountLabel tone={uiV2 ? "v2" : undefined} note={registeredOptionSelectProduct.product_note} actualPrice={registeredOptionUnitPrice} detail={registeredOptionDetail} />}
                {registeredOptionBrandGroup && registeredOptionDetail ? <span style={sv({ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "11px", fontWeight: 700, color: "#8A8A8A" })}>{registeredOptionBrandGroup.brandKo} ·</span> : null}
                {/* [2026-11-08] 브랜드 고르기 단계: 「세부상품 N가지 · 최저가 …」 한 줄(13/600 회색)을 빨간 안내 «위»에 */}
                {registeredOptionBrandPickStage && registeredOptionComboInfo ? <span style={{ order: -1, flexBasis: "100%", fontSize: "13px", fontWeight: 600, color: "#707072", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>세부상품 {registeredOptionComboInfo.names.length}가지 · 최저가 {won(registeredOptionPrice)}부터</span> : null}
                {registeredOptionBrandPickStage ? null : <span style={sv({ flexShrink: 0, fontSize: "15px", fontWeight: 800, color: "#7A1E47" })}>
                        {registeredOptionComboInfo
                          ? (registeredOptionBrandGroup ? registeredOptionDetail.trim() : registeredOptionColor.trim())
                            ? won(registeredOptionUnitPrice)
                            : registeredOptionComboInfo.maxPlus > 0
                              ? registeredOptionBrandGroup ? `최저가 ${won(registeredOptionPrice)}부터` : won(registeredOptionPrice) + "~"
                              : won(registeredOptionPrice)
                          : registeredOptionPrice > 0
                            ? won(registeredOptionPrice)
                            : registeredOptionSelectProduct && isFreeOrderProduct(registeredOptionSelectProduct)
                              ? (uiV2 ? "0원 · 무료나눔" : "0원 · 🎁 무료나눔")
                              : "가격 직접입력"}
                </span>}
                {!uiV2 && !registeredOptionHeroCollapsed && optionNoticePresentation.badge ? (
                  <span
                    data-product-order-notice-badge
                    style={uiV2 ? { flexShrink: 0, fontSize: "13px", fontWeight: 700, lineHeight: 1.4, color: "#39393B", background: "#F0F0F0", borderRadius: "4px", padding: "1px 6px", whiteSpace: "nowrap" } : sv({ flexShrink: 0, height: "22px", display: "inline-flex", alignItems: "center", border: "1px solid #E8CDD7", borderRadius: "999px", background: "#F8E9EE", padding: "0 7px", color: "#7A1E47", fontSize: "10.5px", fontWeight: 900, lineHeight: 1, letterSpacing: "-0.02em" })}
                  >{optionNoticePresentation.badge}</span>
                ) : null}
              </div>
            )}
            headerBelow={<>
              {liveWatchUsable && broadcast?.id && registeredOptionIntroTarget && !registeredOptionBrandPickStage ? <ProductIntroLink
                broadcastId={String(broadcast.id)} videoId={liveWatchVideoId}
                productId={registeredOptionIntroTarget.productId}
                detailName={registeredOptionIntroTarget.detailName}
                onWatch={intro => {
                  rememberIntroProductSelection();
                  setIntroReplay({
                    ...intro,
                    key: Date.now(),
                    name: registeredOptionIntroTarget.detailName || registeredOptionPhotoTitle,
                    imageUrl: registeredOptionHeroPhoto || registeredOptionBrandDetailPhotos[0] || registeredOptionComboPhotos[registeredOptionDetail] || pickOrderProductImageUrl(registeredOptionSelectProduct),
                    priceText: registeredOptionNeedsManualPrice && registeredOptionUnitPrice < 1 ? undefined : won(registeredOptionUnitPrice),
                  });
                  setIntroOptionsSuspended(true);
                  chooseLiveView(true);
                }}
              /> : null}
              {optionNoticePresentation.message ? (
              <div data-product-order-notice-message style={sv({ borderBottom: "1px solid #F0EAE0", background: "#FDF1E7", padding: "7px 16px", color: "#8A4B1A", fontSize: "11.5px", fontWeight: 800, lineHeight: 1.4, wordBreak: "keep-all" })}>
                {optionNoticePresentation.message}
              </div>
            ) : null}</>}
            // [2026-11-12 23:29] 브랜드 묶음에서 세부상품을 고르기 전엔 아래 칸(「세부상품을 먼저 선택」·수량 —)이 쓸모없이 목록을 가렸음 → 담은 게 없으면 숨김(새 모양만)
            footer={uiV2 && registeredOptionBrandPickStage && registeredOptionBrandCartEntries.length === 0 ? undefined : (
              <>
                {registeredOptionBrandCartEntries.length > 0 ? (
                  <section style={sv({ flexShrink: 0, maxHeight: "138px", overflowY: "auto", borderTop: "1px solid #D8EADF", background: "#F3FBF7", padding: "9px 14px" })}>
                    <div style={sv({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "6px" })}>
                      <strong style={sv({ fontSize: "12px", color: "#0F6E56" })}>✓ 이 브랜드에서 담은 상품</strong>
                      <span style={sv({ borderRadius: "999px", background: "#0F6E56", padding: "2px 8px", color: "#fff", fontSize: "10px", fontWeight: 900 })}>총 {registeredOptionBrandCartCount}개</span>
                    </div>
                    <div style={sv({ display: "grid", gap: "5px" })}>
                      {registeredOptionBrandCartEntries.map(({ item, itemIndex }, index) => {
                        // [2026-08-28 P0-3] "색상 없음"을 손님에게 보여주지 않는다(표시 전용).
                        const colorText = normalizeEmptyProductOptionValue(item.color);
                        const sizeText = normalizeEmptyProductOptionValue(item.size);
                        const qty = Math.max(1, Number(item.qty) || 1);
                        const optionSummary = [
                          colorText ? `색상 ${colorText}` : "",
                          sizeText ? `사이즈 ${sizeText}` : "",
                          `수량 ${qty}개`,
                        ].filter(Boolean).join(" · ");
                        return (
                          <div key={`brand-cart-summary-${index}`} style={sv({ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto", alignItems: "center", gap: "8px", borderRadius: "9px", background: "#fff", padding: "7px 9px", border: "1px solid #DDEEE4" })}>
                            <div style={sv({ minWidth: 0 })}>
                              <div style={sv({ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "11px", fontWeight: 900, color: "#263A31" })}>{item.product_name}</div>
                              <div style={sv({ marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "10px", fontWeight: 700, color: "#6B8074" })}>{optionSummary}</div>
                            </div>
                            <strong style={sv({ alignSelf: "center", fontSize: "11px", color: "#0F6E56" })}>{won(toNumber(item.product_price) * qty)}</strong>
                            <button
                              type="button"
                              aria-label={`${item.product_name} 주문서에서 삭제`}
                              onClick={() => guardChatItem(item, `${item.product_name} · ${qty}개 삭제`, "삭제할게요", () => {
                                removeItem(itemIndex);
                                showCustomerNotice(`${item.product_name}을(를) 주문서에서 삭제했어요.`, "info");
                              })}
                              style={sv({ minWidth: "42px", height: "28px", borderRadius: "8px", border: "1px solid #E3C6CD", background: "#FFF7F8", padding: "0 7px", color: "#A13A50", fontSize: "10px", fontWeight: 900, cursor: "pointer" })}
                            >삭제</button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                <div data-product-order-footer-summary style={uiV2 ? { flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", background: "#fff", padding: "0 0 12px" } : sv({ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", borderTop: "1px solid #F0EAE0", background: "#fff", padding: "8px 18px" })}>
                  {registeredOptionDetailSelected ? (
                    <>
                      <div style={sv({ display: "flex", flexDirection: "column", minWidth: 0 })}>
                        <span style={sv({ fontSize: "14px", fontWeight: 800, color: "#333" })}>수량</span>
                        {uiV2 ? (registeredOptionAvailableQty !== null && registeredOptionAvailableQty <= 10 ? (
                          <span style={{ fontSize: "14px", fontWeight: 600, whiteSpace: "nowrap", color: "#D30005" }}>
                            {registeredOptionAvailableQty > 0 ? `${registeredOptionAvailableQty}개 남음` : "품절"}
                          </span>
                        ) : null) : registeredOptionAvailableQty !== null ? (
                          <span style={{ fontSize: "10.5px", fontWeight: 800, whiteSpace: "nowrap", color: registeredOptionAvailableQty <= 3 ? "#C0392B" : "#0F6E56" }}>
                            {registeredOptionAvailableQty > 0 ? `최대 ${registeredOptionAvailableQty}개` : "지금 품절"}
                          </span>
                        ) : null}
                      </div>
                      <div style={uiV2 ? { display: "grid", gridTemplateColumns: "44px 44px 44px", height: "44px", alignItems: "center", gap: "4px" } : { display: "grid", gridTemplateColumns: "40px 44px 40px", height: "44px", borderRadius: "12px", border: "1px solid #E8E2DD", overflow: "hidden" }}>
                        <button type="button" onClick={() => setRegisteredOptionQty((c) => Math.max(1, c - 1))} style={uiV2 ? { width: "44px", height: "44px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", fontSize: "20px", fontWeight: 600, color: "#111111", cursor: "pointer" } : { borderRight: "1px solid #F0EAE0", background: "#fff", fontSize: "18px", fontWeight: 800, color: "#555", cursor: "pointer" }}>−</button>
                        <div style={uiV2 ? { display: "flex", alignItems: "center", justifyContent: "center", fontSize: "17px", fontWeight: 700, color: "#111111" } : { display: "flex", alignItems: "center", justifyContent: "center", fontSize: "16px", fontWeight: 800, color: "#222" }}>{registeredOptionQty}</div>
                        <button type="button" data-at="qty-plus" onClick={() => {
                          // [2026-09-11] 상한 = 「최대 N개」와 같은 숫자(재고 − 홀드). 재고연동 아니면 예전처럼 999.
                          const maxStock = registeredOptionAvailableQty === null ? 999 : Math.max(1, registeredOptionAvailableQty);
                          setRegisteredOptionQty((c) => Math.min(c + 1, maxStock));
                        }} style={uiV2 ? { width: "44px", height: "44px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", fontSize: "20px", fontWeight: 600, color: "#111111", cursor: "pointer" } : { borderLeft: "1px solid #F0EAE0", background: "#fff", fontSize: "18px", fontWeight: 800, color: "#7A1E47", cursor: "pointer" }}>+</button>
                      </div>
                      <div style={sv({ textAlign: "right" })}>
                        <div style={sv({ fontSize: "11px", fontWeight: 700, color: "#999" })}>선택금액</div>
                        <div style={sv({ fontSize: "16px", fontWeight: 800, color: "#222" })}>{registeredOptionTotalPrice > 0 ? won(registeredOptionTotalPrice) : "가격 직접입력"}</div>
                      </div>
                    </>
                  ) : registeredOptionBrandGroup && registeredOptionBrandCartCount > 0 ? (
                    <div style={sv({ width: "100%" })}>
                      <strong style={sv({ display: "block", fontSize: "13px", color: "#0F6E56" })}>이 브랜드에서 총 {registeredOptionBrandCartCount}개 담았어요</strong>
                    </div>
                  ) : (
                    <div style={sv({ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" })}>
                      <div>
                        <strong style={sv({ display: "block", fontSize: "13px", color: "#4A3D42" })}>세부상품을 먼저 선택해 주세요</strong>
                        <span style={sv({ display: "block", marginTop: "2px", fontSize: "10px", fontWeight: 700, color: "#9A8E93" })}>선택 후 수량과 금액이 표시됩니다</span>
                      </div>
                      <span style={sv({ flexShrink: 0, fontSize: "13px", fontWeight: 900, color: "#B2A9AD" })}>수량 — · 금액 —</span>
                    </div>
                  )}
                </div>

                <div data-product-order-footer-action style={uiV2 ? { flexShrink: 0, display: "grid", gridTemplateColumns: "1fr", background: "#fff", padding: 0 } : sv({ flexShrink: 0, display: "grid", gridTemplateColumns: "1fr", borderTop: "1px solid #F0EAE0", background: "#fff", padding: "8px 18px calc(10px + env(safe-area-inset-bottom))" })}>
                  {registeredOptionShowBrandDoneOnly ? (
                    <button type="button" onClick={closeRegisteredOptionSelectSheet} style={uiV2 ? { width: "100%", height: "52px", borderRadius: "9999px", border: "none", background: "#111111", fontSize: "16px", fontWeight: 600, color: "#FFFFFF", cursor: "pointer" } : { height: "44px", borderRadius: "14px", border: "none", background: "#7A1E47", fontSize: "14px", fontWeight: 800, color: "#fff", cursor: "pointer" }}>상품 선택 완료 · 총 {registeredOptionBrandCartCount}개</button>
                  ) : (
                    <>
                    {/* [2026-09-20] 왼쪽 「닫기」 삭제 — 닫기는 우상단 ✕(틀). 세부상품 화면에서 «목록으로»는 본문 맨 위 「‹ 종류 다시 고르기」. */}
                    {allOptionsSoldOut ? (
                    <button type="button" disabled style={uiV2 ? { width: "100%", height: "52px", borderRadius: "9999px", border: "none", background: "#F5F5F5", fontSize: "16px", fontWeight: 600, color: "#707072", cursor: "not-allowed" } : { height: "44px", borderRadius: "14px", border: "none", background: "#ccc", fontSize: "14px", fontWeight: 800, color: "#fff", cursor: "not-allowed" }}>품절</button>
                    ) : (
                    <CustomerPressButton
                      type="button"
                      data-at="sheet-add"
                      aria-disabled={!registeredOptionSelectionReady}
                      onClick={() => {
                        // [2026-08-28 P0-4] 비활성으로 막아두면 눌러도 아무 반응이 없어 손님이 이유를 모른 채 이탈했다.
                        //   → 누르면 무엇이 빠졌는지 빨간색으로 알려주고 그 자리로 스크롤한다.
                        if (!registeredOptionSelectionReady) {
                          setRegisteredOptionAttempted(true);
                          requestAnimationFrame(() => {
                            document.querySelector<HTMLElement>('[data-order-option-missing="true"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
                          });
                          return;
                        }
                        confirmRegisteredOptionSelectSheet();
                      }}
                      style={uiV2 ? { width: "100%", height: "52px", borderRadius: "9999px", border: "none", background: registeredOptionSelectionReady ? "#111111" : "#F5F5F5", fontSize: "16px", fontWeight: 600, color: registeredOptionSelectionReady ? "#FFFFFF" : "#707072", cursor: "pointer" } : { height: "44px", borderRadius: "14px", border: "none", background: registeredOptionSelectionReady ? "#7A1E47" : "#CFC4C8", fontSize: "14px", fontWeight: 800, color: "#fff", cursor: "pointer" }}
                    >{registeredOptionSelectionReady
                      ? (registeredOptionBrandGroup ? "선택상품 담기" : "장바구니 담기")
                      : registeredOptionCustomerDetailRequired && !normalizeCustomerDetailName(registeredOptionCustomerDetail)
                        ? "세부상품명을 입력해 주세요"
                        : registeredOptionAxes3 && !registeredOptionDetail.trim()
                          ? "세부상품을 먼저 선택"
                          : !registeredOptionColorSelected
                            ? (registeredOptionColorMode === "input"
                                ? (getCustomInputLabel(registeredOptionResolvedProduct || registeredOptionSelectProduct) ? "주문 내용을 입력해 주세요" : "색상을 입력해 주세요")
                                : "색상을 선택해 주세요")
                            : !registeredOptionSizeSelected
                              ? (registeredOptionSizeMode === "input" ? "사이즈를 입력해 주세요" : "사이즈를 선택해 주세요")
                              : registeredOptionNeedsManualPrice && registeredOptionManualPrice < 1 ? "금액을 입력해 주세요" : "옵션을 선택해 주세요"}</CustomerPressButton>
                    )}
                    </>
                  )}
                </div>
              </>
            )}
          >
                {/* [2026-10-03 사장님] 옵션이 첫 화면에 보이도록 대표사진 높이를 줄인다.
                    여러 장은 지그재그처럼 하단 점으로 위치를 알리고, 브라우저 기본 가로 스크롤+스냅으로
                    손가락을 따라 움직이게 한다. 확대·PC 화살표는 유지한다. */}
                {(() => {
                  const defaultHeroPhoto = registeredOptionBrandDetailPhotos[0] || registeredOptionComboPhotos[registeredOptionDetail] || pickOrderProductImageUrl(registeredOptionSelectProduct);
                  const selectedPhoto = registeredOptionHeroPhoto || defaultHeroPhoto;
                  if (!selectedPhoto || registeredOptionBrandPickStage) return null; // [2026-11-08] 브랜드 고르기 단계는 로고 대표사진 생략
                  return (
                    <div style={sv({ margin: registeredOptionBrandPickStage ? "0" : "12px 0 6px" })}>
                      <ProductPhotoCarousel
                        tone={uiV2 ? "v2" : undefined}
                        images={registeredOptionAllImages}
                        selectedPhoto={selectedPhoto}
                        alt={registeredOptionDetail || registeredOptionSelectProduct.product_name}
                        onPhotoChange={setRegisteredOptionHeroPhoto}
                        onOpen={(photo) => openLightbox(photo, registeredOptionAllImages, registeredOptionPhotoTitle)}
                      />
                    </div>
                  );
                })()}
                {/* [2026-09-20 사장님] 한눈에 정보 칩 — 긴 설명 대신 「면 100%」「국내배송」 같은 짧은 칩 (표시 전용) */}
                {registeredOptionSpecChips.length > 0 ? (
                  <div style={sv({ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "12px" })}>
                    {registeredOptionSpecChips.map((c) => (
                      <span key={`spec-${c}`} style={sv({ maxWidth: "100%", boxSizing: "border-box", overflowWrap: "anywhere", fontSize: "12px", fontWeight: 800, background: "#F5E6EB", color: "#7A1E47", borderRadius: "999px", padding: "6px 10px" })}>{c}</span>
                    ))}
                  </div>
                ) : null}
                {/* [2026-09-20] 세부상품(3단) 화면에서 «목록으로» — 예전엔 푸터 「닫기」가 이 역할을 겸했다. */}
                {registeredOptionAxes3 && registeredOptionDetail.trim() && registeredOptionEditIndex === null ? (
                  <button
                    type="button"
                    onClick={() => {
                      setRegisteredOptionDetail("");
                      setRegisteredOptionColor("");
                      setRegisteredOptionSize("");
                      setRegisteredOptionCustomerDetail("");
                      setRegisteredOptionQty(1);
                    }}
                    style={sv({ marginBottom: "10px", border: "1px solid #D9C5CC", background: "#fff", borderRadius: "999px", padding: "7px 12px", fontSize: "12px", fontWeight: 900, color: "#7A1E47", cursor: "pointer" })}
                  >‹ 종류 다시 고르기</button>
                ) : null}
                  {registeredOptionColorMode === "none" && registeredOptionSizeMode === "none" && !(registeredOptionSelectProduct && (readOrderAxes3(registeredOptionSelectProduct) || readComboInfoOrderProduct(registeredOptionSelectProduct))) && (registeredOptionCustomerDetailRequired || registeredOptionNeedsManualPrice) ? (
                    <div style={sv({ padding: "12px 16px 0", fontSize: "12px", color: "#6E655E" })}>
                      {/* [2026-08-29] 예전에는 색상·사이즈만 보고 "옵션이 없습니다. 수량만 선택"이라고 했는데,
                          세부상품명이나 금액을 손님이 직접 적어야 하는 상품에서도 같은 문구가 떠서 말이 안 맞았다.
                          → 이 상품에서 실제로 뭘 입력해야 하는지 그대로 알려준다. */}
                      {registeredOptionCustomerDetailRequired && registeredOptionNeedsManualPrice
                        ? "세부상품명과 금액, 수량을 입력해 주세요."
                        : registeredOptionCustomerDetailRequired
                          ? "세부상품명과 수량을 입력해 주세요."
                          : registeredOptionNeedsManualPrice
                            ? "금액과 수량을 입력해 주세요."
                            : null}
                    </div>
                  ) : null}

                  {/* [조합형 옵션] 종류 선택 — 검색(8종 초과 시) + 세부상품 목록(추가금·품절·N개 남음 표시) */}
                  {registeredOptionCustomerDetailRequired ? (
                    <div style={sv({ marginBottom: "16px" })}>
                      <div style={sv({ marginBottom: "7px", fontSize: "13px", fontWeight: 900, color: "#333" })}>
                        세부상품명 <span style={sv({ color: "#C0392B" })}>*</span>
                      </div>
                      <input
                        value={registeredOptionCustomerDetail}
                        maxLength={CUSTOMER_DETAIL_NAME_MAX_LENGTH}
                        onChange={(e) => setRegisteredOptionCustomerDetail(e.target.value)}
                        placeholder="세부상품명을 입력해 주세요"
                        autoComplete="off"
                        style={sv({
                          height: "46px",
                          width: "100%",
                          boxSizing: "border-box",
                          borderRadius: "14px",
                          border: `1.5px solid ${normalizeCustomerDetailName(registeredOptionCustomerDetail) ? "#D9C5CC" : "#E8B5B0"}`,
                          background: "#fff",
                          padding: "0 14px",
                          fontSize: "15px",
                          fontWeight: 700,
                          color: "#222",
                          outline: "none",
                        })}
                      />
                      <div style={sv({ marginTop: "5px", display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "11px", fontWeight: 700 })}>
                        <span style={sv({ color: normalizeCustomerDetailName(registeredOptionCustomerDetail) ? "#7A1E47" : "#C0392B" })}>
                          {normalizeCustomerDetailName(registeredOptionCustomerDetail)
                            ? "입력한 세부상품명이 주문서·송장·물건챙기기에 함께 표시됩니다."
                            : "세부상품명을 입력해 주세요."}
                        </span>
                        <span style={sv({ flexShrink: 0, color: "#A49A9E" })}>
                          {normalizeCustomerDetailName(registeredOptionCustomerDetail).length}/{CUSTOMER_DETAIL_NAME_MAX_LENGTH}
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {registeredOptionComboInfo ? (
                    <div style={sv({ marginBottom: "16px" })}>
                      {/* [2026-08-31 사장님 지시] 「◀ 다시 고르기」 줄 삭제 — 하단 「닫기」가 목록 복귀 역할, 중복이라 화면만 차지 */}
                      <div style={sv({ display: registeredOptionAxes3 && registeredOptionDetail.trim() ? "none" : "block" })}>
                      {/* [2026-08-12] 제목에 살 수 있는 개수를 먼저 보여준다 — 143가지 중 뭘 살 수 있는지 바로 알게 */}
                      {(() => {
                        const total = registeredOptionComboInfo.names.length;
                        const soldCount = registeredOptionComboInfo.names.filter((n) => {
                          const v = registeredOptionStockVariants.find((row: any) => String(row?.color ?? "").trim() === n && !String(row?.size ?? "").trim());
                          return v ? Number(v.stock ?? 0) <= 0 : false;
                        }).length;
                        return (
                          <div style={sv({ marginTop: registeredOptionBrandPickStage ? "12px" : undefined, marginBottom: "8px", fontSize: "14px", fontWeight: 800, color: "#333" })}>
                            {registeredOptionAxes3 ? `1단계 · ${registeredOptionAxes3.detailLabel}` : "종류"} 선택{" "}
                            <span style={sv({ fontSize: "12px", fontWeight: 700, color: "#6E655E" })}>
                              {soldCount > 0 ? `(판매중 ${total - soldCount}가지 · 품절 ${soldCount}가지)` : `(${total}가지)`}
                            </span>
                          </div>
                        );
                      })()}
                      {registeredOptionBrandGroup ? (() => {
                        const preferred = ["전체", "상의", "하의", "세트", "아우터"];
                        const present = Array.from(new Set(registeredOptionComboInfo.names
                          .map((name) => registeredOptionBrandGroup.detailCategories[name])
                          .filter(Boolean)));
                        const categories = preferred.filter((category) => category === "전체" || present.includes(category));
                        for (const category of present) if (!categories.includes(category)) categories.push(category);
                        return categories.length > 2 ? (
                          <div style={sv({ position: "relative", marginBottom: "8px" })}>
                            <div style={sv({ display: "flex", gap: "6px", overflowX: "auto", paddingRight: "22px", scrollbarWidth: "none" })}>
                              {categories.map((category) => {
                                const selected = registeredOptionDetailCategory === category;
                                return <button key={`detail-cat-${category}`} type="button" onClick={() => { setRegisteredOptionDetailCategory(category); setRegisteredOptionDetail(""); setRegisteredOptionColor(""); setRegisteredOptionSize(""); }} style={sv({ flexShrink: 0, minHeight: "36px", padding: "0 14px", borderRadius: "999px", border: selected ? "none" : "1px solid #D9C5CC", background: selected ? "#7A1E47" : "#fff", color: selected ? "#fff" : "#7A1E47", fontSize: "12px", fontWeight: 800, cursor: "pointer" })}>{category}</button>;
                              })}
                            </div>
                          </div>
                        ) : null;
                      })() : null}
                      {registeredOptionComboInfo.names.length > 8 ? (
                        <div style={sv({ position: "relative", marginBottom: "8px" })}>
                          <input
                            value={registeredOptionComboSearch}
                            onChange={(e) => setRegisteredOptionComboSearch(e.target.value)}
                            placeholder="상품번호·이름 검색 (예: 509, 블랙)"
                            style={sv({ height: "44px", width: "100%", boxSizing: "border-box", borderRadius: "12px", border: "1.5px solid #E8E2DD", background: "#fff", padding: "0 14px", fontSize: "14px", fontWeight: 700, color: "#222", outline: "none" })}
                          />
                          {registeredOptionComboSearch.trim() ? (
                            <button
                              type="button"
                              onClick={() => setRegisteredOptionComboSearch("")}
                              aria-label="검색어 지우기"
                              style={sv({ position: "absolute", right: "8px", top: "50%", transform: "translateY(-50%)", width: "28px", height: "28px", borderRadius: "50%", border: "none", background: "#F1ECEE", color: "#8A8A8A", fontSize: "15px", fontWeight: 800, cursor: "pointer", lineHeight: 1 })}
                            >×</button>
                          ) : null}
                        </div>
                      ) : null}
                      {/* [2026-08-12] 브랜드 칩 — 한 그룹에 브랜드가 2개 이상 섞였을 때만 뜬다.
                          「겔랑 향수」처럼 브랜드가 하나뿐인 그룹에서는 orderBrandChips 가 빈 배열이라 아무것도 안 나온다. */}
                      {registeredOptionComboInfo.names.length > 8 ? (() => {
                        const chips = orderBrandChips(registeredOptionComboInfo.names);
                        if (chips.length < 2) return null;
                        const cur = registeredOptionComboSearch.trim();
                        return (
                          <div style={sv({ position: "relative", marginBottom: "8px" })}>
                            <div style={sv({ display: "flex", gap: "6px", overflowX: "auto", paddingRight: "26px", scrollbarWidth: "none", msOverflowStyle: "none", WebkitOverflowScrolling: "touch" })}>
                            <button
                              type="button"
                              onClick={() => setRegisteredOptionComboSearch("")}
                              style={sv({ flexShrink: 0, whiteSpace: "nowrap", fontSize: "12px", fontWeight: 700, padding: "6px 11px", borderRadius: "999px", border: `1.5px solid ${!cur ? "#7A1E47" : "#E8E2DD"}`, background: !cur ? "#7A1E47" : "#fff", color: !cur ? "#fff" : "#555", cursor: "pointer" })}
                            >전체 {registeredOptionComboInfo.names.length}</button>
                            {chips.map(({ brand, count }) => {
                              const on = normalizeSuggestionText(cur) === normalizeSuggestionText(brand);
                              return (
                                <button
                                  key={`brand-${brand}`}
                                  type="button"
                                  onClick={() => setRegisteredOptionComboSearch((prev) => (normalizeSuggestionText(prev) === normalizeSuggestionText(brand) ? "" : brand))}
                                  style={sv({ flexShrink: 0, whiteSpace: "nowrap", fontSize: "12px", fontWeight: 700, padding: "6px 11px", borderRadius: "999px", border: `1.5px solid ${on ? "#7A1E47" : "#E8E2DD"}`, background: on ? "#7A1E47" : "#fff", color: on ? "#fff" : "#555", cursor: "pointer" })}
                                >{brand} {count}</button>
                              );
                            })}
                            </div>
                            <span style={sv({ position: "absolute", top: 0, right: 0, bottom: 0, width: "26px", background: "linear-gradient(90deg,rgba(255,255,255,0),#fff)", pointerEvents: "none" })} />
                          </div>
                        );
                      })() : null}
                      {(() => {
                        const info = registeredOptionComboInfo;
                        const pid = String(registeredOptionSelectProduct?.id ?? "");
                        const query = normalizeSuggestionText(registeredOptionComboSearch);
                        // 이름에 없어도 브랜드가 맞으면 걸리게 한다(예: "입생" 검색 → "입생로랑" 상품도 포함)
                        const list = info.names.filter((n) => {
                          if (registeredOptionBrandGroup && registeredOptionDetailCategory !== "전체" && registeredOptionBrandGroup.detailCategories[n] !== registeredOptionDetailCategory) return false;
                          if (!query) return true;
                          if (productSearchMatches(n, query)) return true;
                          const b = orderBrandOfDetailName(n);
                          return !!b && productSearchMatches(b, query);
                        });
                        const stockOf = (name: string): number | null => {
                          if (registeredOptionAxes3) {
                            // [3단] 그 세부상품에 속한 모든 (색상×사이즈) 재고 합 — 하나라도 남아 있으면 고를 수 있어야 한다
                            const prefix = name + ORDER_AXIS_JOIN;
                            const rows = registeredOptionStockVariants.filter((row: any) => {
                              const c = String(row?.color ?? "").trim();
                              return c === name || c.startsWith(prefix);
                            });
                            if (rows.length === 0) return null;
                            return rows.reduce((sum: number, row: any) => {
                              const rsv = pid ? Number(reservedByVariant[reservationVariantKey(pid, row.color, row.size)] || 0) : 0;
                              return sum + Math.max(0, Number(row.stock ?? 0) - Math.max(0, rsv));
                            }, 0);
                          }
                          const v = registeredOptionStockVariants.find((row: any) => String(row?.color ?? "").trim() === name && !String(row?.size ?? "").trim());
                          if (!v) return null; // 재고관리 OFF 등 — 품절/임박 표시 없음
                          const reserved = pid ? Number(reservedByVariant[reservationVariantKey(pid, name, "")] || 0) : 0;
                          return Math.max(0, Number(v.stock ?? 0) - Math.max(0, reserved));
                        };
                        if (list.length === 0) {
                          return (
                            <div style={sv({ padding: "18px 14px", textAlign: "center", border: "1px solid #F0EAE0", borderRadius: "12px" })}>
                              <div style={sv({ fontSize: "13px", fontWeight: 700, color: "#6E655E" })}>검색 결과가 없어요</div>
                              <button type="button" onClick={() => setRegisteredOptionComboSearch("")} style={sv({ marginTop: "10px", height: "36px", padding: "0 16px", borderRadius: "10px", border: "1.5px solid #E8E2DD", background: "#fff", fontSize: "13px", fontWeight: 800, color: "#7A1E47", cursor: "pointer" })}>전체 보기</button>
                            </div>
                          );
                        }
                        // [2026-11-11 사장님 「안에 들어가면 품절인데 밖에선 안 뜸」] 브랜드 묶음은 재고 숫자를 안 세는 상품이 많아
                        //   목록 줄이 품절을 몰랐다 → 그 세부상품의 모든 색상×사이즈가 «품절 체크»면 줄도 품절(사이즈 칸과 같은 판정, 표시만).
                        const manualOut = (name: string): boolean => {
                          const cfg = registeredOptionBrandGroup?.detailOptions[name];
                          if (!cfg || !registeredOptionSelectProduct) return false;
                          let target: unknown = registeredOptionSelectProduct;
                          try { target = resolveBrandOrderSelection(registeredOptionSelectProduct as unknown as Record<string,unknown>, name) ?? registeredOptionSelectProduct; } catch { /* 원래 상품 기준 */ }
                          return isDetailManuallySoldOut((target as { product_note?: unknown } | null)?.product_note, name, cfg.colors, cfg.sizes);
                        };
                        const sortedNames = [...list]
                          .map((n, i) => ({ n, i, out: (() => { const r = stockOf(n); return (r !== null && r <= 0) || manualOut(n); })() })) // [2026-11-12 사장님 「품절 상품은 밑으로 내려줘 기본으로」] 품절 체크 상품도 아래로(11/11 «자리 그대로» 대체)
                          .sort((a, b) => (a.out === b.out ? a.i - b.i : a.out ? 1 : -1))
                          .map(({ n }) => n);
                        // [2026-08-29] 같은 디자인 묶기(design_groups)는 사장님 지시로 되돌렸다.
                        //   묶음 기준이 확실하지 않아 손님 화면이 오히려 헷갈렸다. -> 예전처럼 낱개로만 보여준다.
                        const entries: Array<{ type: "single"; name: string }> = sortedNames.map((name) => ({ type: "single", name }));
                        const chooseDetail = (name: string, soldOut: boolean) => {
                          if (soldOut) return;
                          if (registeredOptionAxes3) {
                            setRegisteredOptionDetail((prev) => (prev === name ? "" : name));
                            setRegisteredOptionColor(""); setRegisteredOptionSize("");
                            setRegisteredOptionHeroPhoto(""); // 세부상품이 바뀌면 대표사진도 그 상품 기본사진으로
                            requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-registered-option-scroll="true"]')?.scrollTo({ top: 0, behavior: "smooth" }));
                          } else setRegisteredOptionColor((prev) => (prev === name ? "" : name));
                        };
                        const metaOf = (name: string) => {
                          const selected = (registeredOptionAxes3 ? registeredOptionDetail : registeredOptionColor) === name;
                          const remain = stockOf(name), soldOut = (remain !== null && remain <= 0) || manualOut(name);
                          const plus = Math.max(0, Math.floor(Number(info.pricing[name] || 0)));
                          const gallery = Array.from(new Set([...(registeredOptionBrandGroup?.detailPhotoSets[name] || []), registeredOptionComboPhotos[name] || ""].filter(Boolean)));
                          const cfg = registeredOptionBrandGroup?.detailOptions[name];
                          const knownColor = (cfg?.colors || []).map(v=>normalizeEmptyProductOptionValue(v)).find(Boolean) || "";
                          const priceView = detailPricePresentation(registeredOptionPrice, plus);
                          // [2026-09-03 사장님 요청] 세부상품도 사진 없으면 이름 인식 자동 그림 → 글자 카드 (표시 전용)
                          const autoCover = gallery[0] ? "" : (productAutoThumbUrl(name, "") || productNameThumbnail(name));
                          return { selected, remain, soldOut, plus, priceView, gallery: gallery.length ? gallery : [autoCover], cover: gallery[0] || autoCover, hasRealPhoto: Boolean(gallery[0]), knownColor, code: detailCode(name) };
                        };
                        // [2026-11-08 사장님] 브랜드 고르기 단계 = 세부상품 줄을 «작게 보기 카드»처럼 크게(사진 104px·이름 15/700·가격 16/700),
                        //   사진 자리 투명 버튼(줄 버튼의 «형제», 버튼 안 버튼 금지)으로 그 상품 사진만 확대. 품절·「N개 남음」(10개 이하) 표시.
                        if (registeredOptionBrandPickStage) {
                          const brandTitle = String(registeredOptionSelectProduct?.product_name ?? "");
                          return (
                            <div data-brand-pick-list style={sv({ display: "grid", gap: "12px" })}>
                              {entries.map((entry) => {
                                const name=entry.name, m=metaOf(name);
                                const label = orderDetailDisplayName(brandTitle, name);
                                const fewLeft = m.remain !== null && m.remain > 0 && m.remain <= 10;
                                return (
                                  <div key={name} style={sv({ position: "relative" })}>
                                    <button type="button" data-at="detail" data-at-v={name} onClick={()=>chooseDetail(name,m.soldOut)} disabled={m.soldOut} aria-label={`${label} ${m.priceView.actualLabel}${m.soldOut ? " 품절" : ""}`} style={sv({display:"flex",alignItems:"center",gap:"12px",width:"100%",padding:"8px",border:"1px solid #F0EAE0",borderRadius:"12px",background:"#FFFDFB",opacity:m.soldOut?.45:1,textAlign:"left"})}>
                                      {m.cover?<span style={sv({position:"relative",width:104,height:104,flexShrink:0,borderRadius:8,overflow:"hidden",background:"#F5F5F5"})}><img src={m.cover} alt="" loading="lazy" decoding="async" style={sv({width:104,height:104,objectFit:"cover"})}/>{m.soldOut?<span style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.45)",color:"#fff",fontSize:"15px",fontWeight:700}}>품절</span>:null}</span>:null}
                                      <span style={sv({flex:1,minWidth:0,display:"flex",flexDirection:"column",gap:"4px"})}>
                                        <span style={sv({fontSize:15,fontWeight:700,color:'#111111',lineHeight:1.35,overflowWrap:'anywhere'})}>{label}</span>
                                        {!m.selected&&<ProductDiscountLabel tone={uiV2 ? "v2" : undefined} note={registeredOptionSelectProduct.product_note} actualPrice={registeredOptionPrice+m.plus} detail={name}/>}
                                        <b style={sv({display:'block',fontSize:16,fontWeight:700,color:'#111111'})}>{m.priceView.actualLabel}</b>
                                        {fewLeft ? <span style={{ fontSize: "13px", fontWeight: 700, color: "#D30005" }}>{m.remain}개 남음</span> : null}
                                      </span>
                                      {/* [2026-11-08 사장님 「선택 버튼 같은 게 있어야」] 누르는 곳 표시 — 줄 자체가 버튼이라 글자 알약(span)으로. 품절은 회색 「품절」 */}
                                      <span aria-hidden="true" style={{ flexShrink: 0, alignSelf: "center", height: "40px", lineHeight: "40px", padding: "0 16px", borderRadius: "999px", background: m.soldOut ? "#E5E5E5" : "#111111", color: m.soldOut ? "#707072" : "#fff", fontSize: "15px", fontWeight: 600 }}>{m.soldOut ? "품절" : "선택"}</span>
                                    </button>
                                    {/* [2026-11-08 사장님 「크게 글자 말고 사진 누르면 커지게」] 사진 자리(8px 안쪽 104×104)에 투명 버튼을 덮어 사진 어디를 눌러도 확대 */}
                                    {m.hasRealPhoto && !m.soldOut ? (
                                      <button type="button" onClick={(e)=>{ e.stopPropagation(); openLightbox(m.gallery[0], m.gallery, label); }} aria-label={`${label} 사진 크게 보기`} style={{ position:"absolute", left:"8px", top:"8px", width:"104px", height:"104px", padding:0, border:"none", borderRadius:"8px", background:"transparent", cursor:"zoom-in" }} />
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        }
                        return (
                          <div style={sv({ display: "grid", gap: "9px" })}>
                            {entries.map((entry) => {
                              const name=entry.name, m=metaOf(name);
                              return <button key={name} type="button" data-at="detail" data-at-v={name} onClick={()=>chooseDetail(name,m.soldOut)} disabled={m.soldOut} style={sv({display:"flex",alignItems:"center",gap:"8px",width:"100%",padding:"9px",border:"1px solid #F0EAE0",borderRadius:"12px",background:m.selected?"#7A1E47":"#FFFDFB",opacity:m.soldOut?.45:1})}>{/* [2026-09-09 3순위] 예전엔 사진을 누르면 «확대창»이 떠서 «고르려던» 손님이 헷갈렸다(색상칩도 같은 문제였다).
                                  → 사진을 눌러도 그냥 «선택»된다. 확대는 위 대표사진(🔍 크게)이 맡는다. */}
                              {m.cover?<span style={sv({position:"relative",width:48,height:48,flexShrink:0})}><img src={m.cover} alt="" loading="lazy" decoding="async" style={sv({width:48,height:48,objectFit:"cover",borderRadius:8})}/></span>:null}
                              <span style={sv({flex:1,minWidth:0,textAlign:"left",fontSize:13,fontWeight:800,color:m.selected?'#fff':'#333',overflowWrap:'anywhere'})}>{orderDetailDisplayName(String(registeredOptionSelectProduct?.product_name??''),name)}</span>
                              <span style={sv({maxWidth:'48%',minWidth:0,textAlign:'right',lineHeight:1.4})}>
                                {!m.selected&&<ProductDiscountLabel tone={uiV2 ? "v2" : undefined} note={registeredOptionSelectProduct.product_note} actualPrice={registeredOptionPrice+m.plus} detail={name}/>}
                                <b style={sv({display:'block',fontSize:13,color:m.selected?'#F5D9E5':'#7A1E47'})}>{m.priceView.actualLabel}</b>
                              </span></button>;
                            })}
                          </div>
                        );
                      })()}
                      </div>
                    </div>
                  ) : null}

                  {registeredOptionDetailSelected && (!registeredOptionComboInfo || registeredOptionAxes3) && registeredOptionColorChoices.length > 0 ? (
                    <div style={sv({ marginBottom: "16px", opacity: registeredOptionAxes3 && !registeredOptionDetail.trim() ? 0.45 : 1, pointerEvents: registeredOptionAxes3 && !registeredOptionDetail.trim() ? "none" : "auto" })}>
                      <div style={sv({ marginBottom: "8px", fontSize: "14px", fontWeight: 800, color: "#333" })}>
                        색상
                        {/* [2026-09-09] 색상 사진이 실제로 있을 때만 안내 — 없는 상품엔 헛말이 되지 않게 */}
                        {registeredOptionColorChoices.some((c) => registeredOptionColorPhotos[c]) && !(registeredOptionAxes3 && !registeredOptionDetail.trim())
                          ? <span style={sv({ marginLeft: "5px", fontSize: "11px", fontWeight: 800, color: "#8A7F84" })}>— 누르면 위 사진이 그 색으로 바뀌어요</span>
                          : null}
                        {registeredOptionAxes3 && !registeredOptionDetail.trim()
                          ? <span style={sv({ marginLeft: "6px", fontSize: "12px", fontWeight: 700, color: "#6E655E" })}>— {registeredOptionAxes3.detailLabel}부터 선택</span>
                          : null}
                      </div>
                      {uiV2 && registeredOptionColorChoices.every((c) => registeredOptionColorSwatches[c] || colorNameSwatch(c)) ? (
                        /* [㉜ 2단계] 색 점 고르기 — 40px 점(관리자 색 → 이름표 자동 색), 고른 점은 검정 2px 링 + 흰 2px 틈, 점 아래 색상 이름. */
                        <div role="radiogroup" aria-label="색상" style={{ display: "flex", flexWrap: "wrap", gap: "12px 8px" }}>
                          {registeredOptionColorChoices.map((option) => {
                            const selected = registeredOptionColor === option;
                            const soldOut = isSoldOutColorSize(option, registeredOptionSize);
                            const hex = registeredOptionColorSwatches[option] || colorNameSwatch(option) || "#F5F5F5";
                            return (
                              <button key={`cd-${option}`} data-at="color" data-at-v={option} type="button" role="radio" aria-checked={selected} aria-label={soldOut ? `${option} 품절` : option} disabled={soldOut} onClick={() => { if (soldOut) return; const next = selected ? "" : option; setRegisteredOptionColor(next); if (!sizeKeepableForColor(next, registeredOptionSize)) setRegisteredOptionSize(""); const nextPhoto = next ? (registeredOptionColorPhotos[next] || "") : ""; setRegisteredOptionHeroPhoto(nextPhoto); }} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px", minWidth: "56px", maxWidth: "88px", padding: "4px", border: "none", background: "transparent", cursor: soldOut ? "not-allowed" : "pointer", opacity: soldOut ? 0.4 : 1, fontFamily: "inherit" }}>
                                <span aria-hidden="true" style={{ width: "40px", height: "40px", flexShrink: 0, borderRadius: "9999px", backgroundColor: hex, border: isLightSwatch(hex) ? "1px solid #CACACB" : "1px solid transparent", boxSizing: "border-box", boxShadow: selected ? "0 0 0 2px #FFFFFF, 0 0 0 4px #111111" : "none" }} />
                                <span style={{ fontSize: "13px", fontWeight: selected ? 700 : 400, color: selected ? "#111111" : "#39393B", lineHeight: 1.3, textAlign: "center", wordBreak: "keep-all", overflowWrap: "anywhere" }}>{soldOut ? `${option} (품절)` : option}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : registeredOptionColorChoices.length <= 4 ? (
                        <div style={sv({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" })}>
                          {registeredOptionColorChoices.map((option) => {
                            const selected = registeredOptionColor === option;
                            const soldOut = isSoldOutColorSize(option, registeredOptionSize);
                            return (
                              <button key={`c-${option}`} data-at="color" data-at-v={option} type="button" onClick={() => { if (soldOut) return; const next = selected ? "" : option; setRegisteredOptionColor(next); if (!sizeKeepableForColor(next, registeredOptionSize)) setRegisteredOptionSize(""); const nextPhoto = next ? (registeredOptionColorPhotos[next] || "") : ""; setRegisteredOptionHeroPhoto(nextPhoto); }} style={uiV2 ? { minHeight: "52px", borderRadius: "8px", border: selected ? "2px solid #111111" : "1px solid #CACACB", background: "#FFFFFF", color: "#111111", fontSize: "15px", fontWeight: 600, cursor: soldOut ? "not-allowed" : "pointer", opacity: soldOut ? 0.4 : 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", padding: selected ? "7px" : "8px", fontFamily: "inherit" } : { minHeight: "48px", borderRadius: "12px", border: `1.5px solid ${selected ? "#7A1E47" : "#E8E2DD"}`, background: selected ? "#7A1E47" : "#fff", color: selected ? "#fff" : "#444", fontSize: "14px", fontWeight: 800, cursor: "pointer", opacity: soldOut ? 0.4 : 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "7px", padding: "8px" }}>{registeredOptionColorPhotos[option] ? <img src={registeredOptionColorPhotos[option]} alt={option} loading="lazy" decoding="async" style={sv({ flexShrink: 0, width: "36px", height: "36px", objectFit: "cover", borderRadius: "10px", display: "block" })} /> : uiV2 ? (() => { const hx = registeredOptionColorSwatches[option] || colorNameSwatch(option); return hx ? <span aria-hidden="true" style={{ flexShrink: 0, width: "22px", height: "22px", borderRadius: "9999px", backgroundColor: hx, border: isLightSwatch(hx) ? "1px solid #CACACB" : "1px solid transparent", boxSizing: "border-box" }} /> : null; })() : <ColorSwatch hex={registeredOptionColorSwatches[option]}/>}<span style={sv({ overflowWrap: "anywhere", minWidth:0 })}>{soldOut ? option + " (품절)" : option}</span></button>
                            );
                          })}
                        </div>
                      ) : (
                        /* [2026-09-20 사장님] 5개 이상이면 폰이 띄우는 큰 글씨 목록(드롭다운). 칩이 34px로 쪼그라들던 문제 해결. */
                        <select
                          data-at="color-select"
                          value={registeredOptionColor}
                          onChange={(e) => { const next = e.target.value; setRegisteredOptionColor(next); if (!sizeKeepableForColor(next, registeredOptionSize)) setRegisteredOptionSize(""); setRegisteredOptionHeroPhoto(next ? (registeredOptionColorPhotos[next] || "") : ""); }}
                          style={uiV2 ? { width: "100%", height: "52px", borderRadius: "8px", border: registeredOptionColor ? "2px solid #111111" : "1px solid #CACACB", background: "#FFFFFF", padding: "0 14px", fontSize: "16px", fontWeight: 600, color: "#111111", fontFamily: "inherit" } : { width: "100%", height: "52px", borderRadius: "12px", border: `1.5px solid ${registeredOptionColor ? "#7A1E47" : "#E8E2DD"}`, background: "#fff", padding: "0 14px", fontSize: "15px", fontWeight: 800, color: registeredOptionColor ? "#7A1E47" : "#444" }}
                        >
                          <option value="">색상을 골라주세요 ({registeredOptionColorChoices.length}가지)</option>
                          {registeredOptionColorChoices.map((option) => {
                            const soldOut = isSoldOutColorSize(option, registeredOptionSize);
                            return <option key={`c-${option}`} data-at="color" data-at-v={option} value={option} disabled={soldOut}>{option}{soldOut ? " · 품절" : ""}</option>;
                          })}
                        </select>
                      )}
                      {!uiV2 && registeredOptionColorChoices.length > 4 && registeredOptionColorSwatches[registeredOptionColor] ? <ProductColorSwatches value={{[registeredOptionColor]:registeredOptionColorSwatches[registeredOptionColor]}}/> : null}
                      {/* [2026-08-28 P0-4] 문구가 사라질 때 아래 버튼이 위로 밀려 오클릭이 나던 문제 → 자리를 항상 잡아둔다 */}
                      <div data-order-option-missing={!registeredOptionColor.trim() ? "true" : undefined} style={sv({ marginTop: "6px", minHeight: "18px", fontSize: "12px", fontWeight: 700, color: registeredOptionAttempted ? "#C0392B" : "#817379" })}>{!registeredOptionColor.trim() && registeredOptionAttempted ? "색상을 선택해 주세요" : ""}</div>
                    </div>
                  ) : null}

                  {/* [UI] 옵션 없는 상품의 "없음" 죽은 칸 제거 — 안내 문구가 이미 있음 */}

                  {registeredOptionDetailSelected && registeredOptionColorMode === "input" ? (() => {
                    // [2026-09-03 사장님 요청] 칸 제목은 사장님이 정한 라벨(예: 상품숫자), 없으면 기존대로 "색상"
                    const rawLabel = getCustomInputLabel(registeredOptionResolvedProduct || registeredOptionSelectProduct);
                    // 예전 기본 제목(상품번호 · 옵션(색상·사이즈))으로 저장된 상품도 새 제목으로 보여 줌
                    const inputLabel = !rawLabel ? "색상" : /상품번호.*옵션/.test(rawLabel) ? "상품명(상품번호) · 색상 · 사이즈" : rawLabel;
                    return (
                    <CustomerManualField tone={uiV2 ? "v2" : undefined} id="registered-product-options" label={inputLabel} value={registeredOptionColor} onChange={setRegisteredOptionColor}
                      placeholder={inputLabel === "색상" ? "예: 베이지" : "예: 나이키후드티 블랙 S"}
                      help={inputLabel === "색상" ? "방송에서 안내한 색상을 직접 입력해 주세요." : "방송에서 본 상품명(상품번호)·색상·사이즈를 한 줄로 적어 주세요."}
                      error={registeredOptionAttempted && !registeredOptionColor.trim() ? (inputLabel === "색상" ? "색상을 입력해 주세요." : "주문 내용을 입력해 주세요.") : ""} />
                    );
                  })() : null}

                  {registeredOptionDetailSelected && registeredOptionSizeChoices.length > 0 ? (
                    <div style={sv({ marginBottom: "16px", opacity: registeredOptionAxes3 && !registeredOptionDetail.trim() ? 0.45 : 1, pointerEvents: registeredOptionAxes3 && !registeredOptionDetail.trim() ? "none" : "auto" })}>
                      <div style={sv({ marginBottom: "8px", display: "flex", alignItems: "center", gap: "8px" })}>
                        <span style={sv({ fontSize: "14px", fontWeight: 800, color: "#333" })}>사이즈</span>
                        {registeredOptionAxes3 && !registeredOptionDetail.trim()
                          ? <span style={sv({ fontSize: "12px", fontWeight: 700, color: "#6E655E" })}>— {registeredOptionAxes3.detailLabel}부터 선택</span>
                          : null}
                        {/* [2026-08-29] 치수가 등록된 상품에서만 나온다. 없으면 이 버튼 자체가 없다. */}
                        {registeredOptionSizeChart ? (
                          <button
                            type="button"
                            onClick={() => setSizeChartOpen(true)}
                            style={sv({ marginLeft: "auto", border: "1.5px solid #7A1E47", borderRadius: "999px", background: "#fff", color: "#7A1E47", padding: "5px 11px", fontSize: "12px", fontWeight: 900, cursor: "pointer", whiteSpace: "nowrap" })}
                          >
                            사이즈 실측 보기
                          </button>
                        ) : null}
                      </div>
                      {registeredOptionSizeChoices.length <= 4 ? (
                        <div style={sv({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" })}>
                          {registeredOptionSizeChoices.map((option) => {
                            const selected = registeredOptionSize === option;
                            const soldOut = isSoldOutColorSize(registeredOptionColor, option);
                            return (
                              uiV2 ? (() => {
                                const qtyLeft = registeredOptionColor.trim() || registeredOptionColorChoices.length === 0 ? availableQtyColorSize(registeredOptionColor, option) : null;
                                return <button key={`s-${option}`} data-at="size" data-at-v={option} type="button" onClick={() => { if (soldOut) return; setRegisteredOptionSize((prev) => prev === option ? "" : option); }} style={{ minHeight: "52px", borderRadius: "8px", border: selected ? "2px solid #111111" : "1px solid #CACACB", background: "#FFFFFF", color: "#111111", fontSize: "15px", fontWeight: 600, cursor: soldOut ? "not-allowed" : "pointer", opacity: soldOut ? 0.4 : 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2px", padding: selected ? "5px 7px" : "6px 8px", fontFamily: "inherit" }}><span>{soldOut ? sizeDisplayLabel(option) + " (품절)" : sizeDisplayLabel(option)}</span>{!soldOut && qtyLeft !== null && qtyLeft > 0 && qtyLeft <= 10 ? <span style={{ fontSize: "13px", fontWeight: 600, color: "#D30005" }}>{qtyLeft}개 남음</span> : null}</button>;
                              })() : <button key={`s-${option}`} data-at="size" data-at-v={option} type="button" onClick={() => { if (soldOut) return; setRegisteredOptionSize((prev) => prev === option ? "" : option); }} style={{ height: "48px", borderRadius: "12px", border: `1.5px solid ${selected ? "#7A1E47" : "#E8E2DD"}`, background: selected ? "#7A1E47" : "#fff", color: selected ? "#fff" : "#444", fontSize: "14px", fontWeight: 800, cursor: "pointer", opacity: soldOut ? 0.4 : 1 }}>{soldOut ? sizeDisplayLabel(option) + " (품절)" : sizeDisplayLabel(option)}</button>
                            );
                          })}
                        </div>
                      ) : (
                        /* [2026-09-20 사장님] 5개 이상이면 드롭다운 — 항목에 「L · 2개 남음」「2XL · 품절」(재고연동 상품만). */
                        <select
                          data-at="size-select"
                          value={registeredOptionSize}
                          onChange={(e) => setRegisteredOptionSize(e.target.value)}
                          style={uiV2 ? { width: "100%", height: "52px", borderRadius: "8px", border: registeredOptionSize ? "2px solid #111111" : "1px solid #CACACB", background: "#FFFFFF", padding: "0 14px", fontSize: "16px", fontWeight: 600, color: "#111111", fontFamily: "inherit" } : { width: "100%", height: "52px", borderRadius: "12px", border: `1.5px solid ${registeredOptionSize ? "#7A1E47" : "#E8E2DD"}`, background: "#fff", padding: "0 14px", fontSize: "15px", fontWeight: 800, color: registeredOptionSize ? "#7A1E47" : "#444" }}
                        >
                          <option value="">사이즈를 골라주세요 ({registeredOptionSizeChoices.length}가지)</option>
                          {registeredOptionSizeChoices.map((option) => {
                            const soldOut = isSoldOutColorSize(registeredOptionColor, option);
                            const qty = registeredOptionColor.trim() || registeredOptionColorChoices.length === 0 ? availableQtyColorSize(registeredOptionColor, option) : null;
                            return <option key={`s-${option}`} data-at="size" data-at-v={option} value={option} disabled={soldOut}>{sizeDisplayLabel(option)}{soldOut ? " · 품절" : optionQtyLabel(qty)}</option>;
                          })}
                        </select>
                      )}
                      {/* [2026-08-28 P0-4] 문구가 사라질 때 아래 버튼이 위로 밀려 오클릭이 나던 문제 → 자리를 항상 잡아둔다 */}
                      <div data-order-option-missing={!registeredOptionSize.trim() ? "true" : undefined} style={sv({ marginTop: "6px", minHeight: "18px", fontSize: "12px", fontWeight: 700, color: registeredOptionAttempted ? "#C0392B" : "#817379" })}>{!registeredOptionSize.trim() && registeredOptionAttempted ? "사이즈를 선택해 주세요" : ""}</div>
                      {/* [2026-09-20 사장님] 치수 칩 — 사이즈를 고르면 그 사이즈 열의 앞 3개 치수(가슴단면 57 …)를 바로 보여준다.
                          원천은 사이즈 실측표(size_charts) 그대로, 전체 표는 「사이즈 실측 보기」. 표시 전용. */}
                      {registeredOptionSizeChart && registeredOptionSize.trim() ? (() => {
                        const col = sizeColumnIndex(registeredOptionSizeChart, registeredOptionSize);
                        if (col < 0) return null;
                        const chips = registeredOptionSizeChart.rows
                          .map((row) => ({ label: row.label, value: String(row.values[col] ?? "").trim() }))
                          .filter((c) => c.value)
                          .slice(0, 3);
                        if (chips.length === 0) return null;
                        return (
                          <div style={sv({ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "2px" })}>
                            {chips.map((c) => (
                              <span key={c.label} style={sv({ fontSize: "12px", fontWeight: 800, background: "#F5E6EB", color: "#7A1E47", borderRadius: "999px", padding: "6px 10px" })}>
                                {c.label} {c.value}{registeredOptionSizeChart.unit}
                              </span>
                            ))}
                          </div>
                        );
                      })() : null}
                    </div>
                  ) : null}

                  {/* [UI] 옵션 없는 상품의 "없음" 죽은 칸 제거 — 안내 문구가 이미 있음 */}

                  {registeredOptionDetailSelected && registeredOptionSizeMode === "input" ? (
                    <div style={sv({ marginBottom: "16px" })}>
                      {/* [2026-09-03 재설계 4단계 · 표시 전용] 직접입력 칸 — 주황 점선+배지+예시 */}
                      <div style={sv({ marginBottom: "8px", display: "flex", alignItems: "center", gap: "6px" })}>
                        <span style={sv({ fontSize: "14px", fontWeight: 800, color: "#333" })}>사이즈</span>
                        <span style={sv({ background: "#9A6212", color: "#fff", fontSize: "10px", fontWeight: 900, borderRadius: "9999px", padding: "2px 8px" })}>{uiV2 ? "직접 입력" : "🖊 직접 입력"}</span>
                      </div>
                      <input value={registeredOptionSize} onChange={(e) => setRegisteredOptionSize(e.target.value)} placeholder="사이즈를 적어주세요 (예: 66, 프리)" style={sv({ height: "46px", width: "100%", boxSizing: "border-box", borderRadius: "14px", border: !registeredOptionSize.trim() ? "2px dashed #E2B64D" : "1.5px solid #E8E2DD", background: !registeredOptionSize.trim() ? "#FFFDF5" : "#fff", padding: "0 14px", fontSize: "15px", fontWeight: 700, color: "#222", outline: "none" })} />
                      {/* [2026-08-28 P0-4] 문구가 사라질 때 아래 버튼이 위로 밀려 오클릭이 나던 문제 → 자리를 항상 잡아둔다 */}
                      <div data-order-option-missing={!registeredOptionSize.trim() ? "true" : undefined} style={sv({ marginTop: "6px", minHeight: "18px", fontSize: "12px", fontWeight: 700, color: registeredOptionAttempted ? "#C0392B" : "#817379" })}>{!registeredOptionSize.trim() && registeredOptionAttempted ? "사이즈를 입력해 주세요" : ""}</div>
                    </div>
                  ) : null}

                  {registeredOptionDetailSelected && registeredOptionNeedsManualPrice ? (
                    <CustomerManualField tone={uiV2 ? "v2" : undefined} id="registered-product-amount" label="상품 1개 금액" numeric
                      value={registeredOptionManualPrice > 0 ? registeredOptionManualPrice.toLocaleString("ko-KR") : ""}
                      onChange={(value) => setRegisteredOptionManualPrice(Math.max(0, Number(value.replace(/[^0-9]/g, "")) || 0))}
                      placeholder="예: 59,000" help="방송에서 안내한 상품 1개 가격을 직접 입력해 주세요."
                      error={registeredOptionAttempted && registeredOptionManualPrice < 1 ? "금액을 입력해 주세요." : ""} />
                  ) : null}
                  {/* [2026-09-20 사장님] 「사진 N장 크게 보기 없애도 될 듯」 — 대표사진이 크게 뜨고 🔍 크게가 있으니 삭제. 설명 글이 있을 때만 「상품 상세」. */}
                  {registeredOptionDetailSelected && registeredOptionDescription && registeredOptionNeedsManualPrice ? (
                    <details style={sv({ marginTop: "16px", borderTop: "1px solid #F0EAE0", paddingTop: "12px", fontSize: "13px", color: "#555" })}>
                      <summary style={sv({ cursor: "pointer", padding: "8px 0", fontWeight: 700 })}>상품 안내</summary>
                      <div style={sv({ lineHeight: 1.7, whiteSpace: "pre-wrap", marginTop: "8px" })}>{registeredOptionDescription}</div>
                    </details>
                  ) : registeredOptionDetailSelected && registeredOptionDescription ? (
                    <div style={sv({ marginTop: "16px", borderTop: "1px solid #F0EAE0", paddingTop: "14px" })}>
                      {/* [2026-09-09 사장님 지적] 「위에 사진들이 나열돼 있는데 밑에 또 크게 띄울 필요가 있나?
                            중복 개념 아닌가? 결국 상세 설명은 사진들 끝에 있어서 글이 보이지도 않음」
                          맞는 지적이라 고쳤다. 예전엔 위 썸네일 줄과 «똑같은 사진 배열»을 여기서 전부
                          다시 크게 깔고, 설명 글을 그 «뒤»에 뒀다 → 사진 10장을 다 내려야 글이 나왔다.
                          바꾼 것: ① 설명 글을 맨 위로(바로 읽힌다) ② 사진 중복 나열 삭제
                                   ③ 사진은 위 썸네일 줄에 이미 다 있으므로 「모두 보기」 한 줄로 크게 본다
                          (무신사·29CM·쿠팡 모두 갤러리는 위, 상세 영역은 설명 글이 먼저다) */}
                      <div style={sv({ marginBottom: "10px", fontSize: "14px", fontWeight: 800, color: "#333" })}>상품 상세</div>
                      {registeredOptionDescription ? (
                        <div style={sv({ fontSize: "13px", color: "#555", lineHeight: 1.7, whiteSpace: "pre-wrap" })}>{registeredOptionDescription}</div>
                      ) : null}
                    </div>
                  ) : null}
                  {/* [2027-01-01 사장님] 구매 전 확인사항 — 상세설명 유무와 상관없이 세부상품을 고르면 항상 맨 아래(설정에서 끄면 숨김) */}
                  {registeredOptionDetailSelected ? <PurchaseCheckpointBox value={purchaseCheckpoint} /> : null}
          </CustomerBottomSheet>
            );
          })()}

          {directInputOpen && directInputItem && (
          <CustomerBottomSheet tone={uiS5 ? "v2" : undefined}
            open
            onClose={closeDirectInputSheet}
            title="상품 직접 입력"
            subtitle="추천에 없는 상품을 직접 입력"
            bottomInset={directInputProductSearchMode ? 0 : directInputKeyboardInset}
            bodyPadding="16px"
            bodyStyle={{ overflowX: "hidden" }}
            closeGuard={() => {
              // [2026-09-20] 입력 중이면 한 번 묻는다(✕·배경·뒤로가기 어느 쪽이든). 빈 칸이면 바로 닫힘.
              const typed = Boolean(String(directInputItem.product_name || "").trim() || Number(directInputItem.product_price) > 0);
              return !typed || directInputConfirm.ask({ title: "입력 중인 내용이 지워져요. 닫을까요?", confirmLabel: "닫기", run: closeDirectInputSheet });
            }}
            footer={(
              <CustomerPressButton type="button" onClick={confirmDirectInputSheet} style={s5s(csPrimaryButtonStyle(true))}>
                장바구니 담기
              </CustomerPressButton>
            )}
          >
                  <div className={c5s("grid min-w-0 gap-3 overflow-x-hidden")}>
                    <div data-ruru-product-search-area className={c5s(directInputProductSearchMode ? "sticky top-0 z-20 grid gap-2 rounded-b-2xl bg-white pb-2" : "grid gap-2")}>
                      <label className={c5s("min-w-0 grid gap-2")}>
                        <span className={c5s("text-[14px] font-black tracking-[-0.04em] text-slate-700")}>상품명</span>
                        <input
                          value={directInputItem.product_name}
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            updateItem(directInputTargetIndex, "product_name", nextValue);
                            setProductSearchText(nextValue);
                            setProductSearchOpenIndex(directInputTargetIndex);
                            setDirectInputProductSearchMode(true);
                          }}
                          onFocus={(event) => {
                            const target = event.currentTarget;
                            setProductSearchText(directInputItem.product_name);
                            setProductSearchOpenIndex(directInputTargetIndex);
                            setDirectInputProductSearchMode(true);

                            if (typeof window !== "undefined") {
                              window.setTimeout(() => {
                                target.scrollIntoView({ block: "start", behavior: "smooth" });
                              }, 80);
                            }
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.currentTarget.blur();
                              setDirectInputProductSearchMode(false);
                            }
                          }}
                          onBlur={() => {
                            if (typeof window !== "undefined") {
                              window.setTimeout(() => {
                                setDirectInputProductSearchMode(false);
                              }, 160);
                            } else {
                              setDirectInputProductSearchMode(false);
                            }
                          }}
                          placeholder="상품명을 입력해 주세요"
                          className={c5s("h-13 min-w-0 w-full rounded-[18px] border border-rose-deep bg-white px-4 text-[17px] font-black tracking-[-0.05em] text-slate-950 outline-none focus:border-rose-deep")}
                        />
                      </label>

                      {productSearchOpenIndex === directInputTargetIndex && productSearchText.trim().length > 0 ? (
                        <div className={c5s(directInputProductSearchMode ? "max-h-[32dvh] overscroll-contain overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-2" : "max-h-44 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-2")}>
                          <div className={c5s("px-3 py-2 text-[11px] font-bold tracking-[-0.03em] text-slate-400")}>
                            혹시 이 상품인가요? (눌러서 자동입력)
                          </div>

                          {filteredBroadcastProducts.length === 0 ? (
                            <div className={c5s("px-3 py-4 text-[13px] font-bold leading-5 text-slate-500")}>
                              추천 상품명이 없어요. 방송에서 안내한 상품명 그대로 입력해 주세요.
                            </div>
                          ) : (
                            <div className={c5s("space-y-1")}>
                              {filteredBroadcastProducts.map((product) => (
                                <button
                                  key={String(product.id)}
                                  type="button"
                                  onPointerDown={(event) => {
                                    event.preventDefault();
                                  }}
                                  onClick={() => {
                                    selectBroadcastProduct(directInputTargetIndex, product);
                                    setProductSearchText("");
                                    setProductSearchOpenIndex(null);
                                    setDirectInputProductSearchMode(false);

                                    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
                                      document.activeElement.blur();
                                    }
                                  }}
                                  className={c5s("w-full rounded-xl px-3 py-2 text-left hover:bg-white active:scale-[0.99]")}
                                >
                                  <div className={c5s("line-clamp-1 text-[13px] font-bold leading-5 tracking-[-0.04em] text-slate-600")}>
                                    {product.product_name}
                                  </div>
                                  <div className={c5s("mt-0.5 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400")}>
                                    <span className={c5s("min-w-0 truncate")}>
                                      {productSuggestionKeywords(product).slice(0, 3).join(", ") || "등록상품"}
                                    </span>
                                    <span className={c5s("shrink-0 text-slate-500")}>{won(Number(product.price || 0))}</span>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>

                    <div className={c5s("grid min-w-0 grid-cols-2 gap-3")}>
                      <label className={c5s("min-w-0 grid gap-2")}>
                        <span className={c5s("text-[14px] font-black tracking-[-0.04em] text-slate-700")}>옵션 / 색상</span>
                        <input
                          value={directInputItem.color}
                          onChange={(event) => updateItem(directInputTargetIndex, "color", event.target.value)}
                          placeholder="색상 (없으면 비워두세요)"
                          className={c5s("h-12 min-w-0 w-full rounded-[17px] border border-slate-200 bg-white px-4 text-[15px] font-bold tracking-[-0.04em] outline-none focus:border-rose-deep")}
                        />
                      </label>

                      <label className={c5s("min-w-0 grid gap-2")}>
                        <span className={c5s("text-[14px] font-black tracking-[-0.04em] text-slate-700")}>옵션 / 사이즈</span>
                        <input
                          value={directInputItem.size}
                          onChange={(event) => updateItem(directInputTargetIndex, "size", event.target.value)}
                          placeholder="사이즈 (없으면 비워두세요)"
                          className={c5s("h-12 min-w-0 w-full rounded-[17px] border border-slate-200 bg-white px-4 text-[15px] font-bold tracking-[-0.04em] outline-none focus:border-rose-deep")}
                        />
                      </label>
                    </div>

                    <div data-ruru-direct-input-amount-same-row="enabled" className={c5s("grid min-w-0 grid-cols-[0.82fr_1.18fr] gap-3")}>
                      <label className={c5s("min-w-0 grid gap-2")}>
                        <span className={c5s("text-[14px] font-black tracking-[-0.04em] text-slate-700")}>수량</span>
                        <div className={c5s("grid h-12 grid-cols-[42px_1fr_42px] overflow-hidden rounded-[17px] border border-slate-200 bg-white")}>
                          <button
                            type="button"
                            onClick={() => updateItem(directInputTargetIndex, "qty", String(Math.max(1, (toNumber(directInputItem.qty) || 1) - 1)))}
                            className={c5s("border-r border-slate-100 text-[18px] font-black text-slate-700")}
                          >
                            -
                          </button>
                          <input
                            value={directInputItem.qty}
                            onChange={(event) => updateItem(directInputTargetIndex, "qty", onlyNumber(event.target.value))}
                            inputMode="numeric"
                            className={c5s("min-w-0 text-center text-[16px] font-black tracking-[-0.04em] outline-none")}
                          />
                          <button
                            type="button"
                            onClick={() => updateItem(directInputTargetIndex, "qty", String((toNumber(directInputItem.qty) || 0) + 1))}
                            className={c5s("border-l border-slate-100 text-[18px] font-black text-rose-deep")}
                          >
                            +
                          </button>
                        </div>
                      </label>

                      <label className={c5s("min-w-0 grid gap-2")}>
                        <span className={c5s("text-[14px] font-black tracking-[-0.04em] text-slate-700")}>금액</span>
                        <div className={c5s("flex h-12 min-w-0 items-center rounded-[17px] border border-slate-200 bg-white px-3")}>
                          <input
                            value={directInputItem.product_price ? Number(directInputItem.product_price).toLocaleString("ko-KR") : ""}
                            onChange={(event) => updateItem(directInputTargetIndex, "product_price", onlyNumber(event.target.value))}
                            inputMode="numeric"
                            placeholder="0"
                            className={c5s("min-w-0 flex-1 text-right text-[14px] font-black tracking-[-0.04em] outline-none")}
                          />
                          <span className={c5s("ml-1.5 shrink-0 text-[13px] font-black text-slate-400")}>원</span>
                        </div>
                      </label>
                    </div>

                    <div className={c5s("rounded-2xl bg-rose-soft px-4 py-3 text-[13px] font-black leading-5 tracking-[-0.04em] text-rose-deep")}>
                      방송에서 안내받은 상품명, 옵션, 금액을 입력해 주세요. 색상·사이즈를 직접 입력해 주세요.
                    </div>

                  </div>
          </CustomerBottomSheet>
          )}
          {directInputConfirm.dialog}

          {/* [2026-08-12 리뉴얼 3단계] 하단 = 제출 바 + 탭 5개.
              · 제출 바: 담은 게 없으면 반투명 얇은 바, 담기면 불투명 보라 바(개수·금액·제출).
                onClick·disabled 조건은 기존과 100% 동일(setOrderSheetOpen → 주문서 시트).
              · 탭: 오른쪽 아이콘 레일에 있던 핸들러를 그대로 옮겨 담음. 화면에 떠다니는 버튼 0개. */}
          {!orderSheetOpen && (
          <>
            {(() => {
              if (uiPc) return null; // [2026-10-25] PC 는 오른쪽 「담은 상품」 칸이 대신함
              const cartCount = items.filter((it) => it.product_name.trim()).length;
              const isEmpty = cartCount === 0;
              const cartTotal = items.reduce((sum, it) => {
                const qty = Math.max(0, Math.floor(Number(String(it.qty || "").replace(/[^0-9]/g, "")) || 0));
                const price = Math.max(0, Math.floor(Number(String(it.product_price || "").replace(/[^0-9]/g, "")) || 0));
                return sum + qty * price;
              }, 0);
              if (isEmpty) {
                return (
                  // [2026-08-13 사장님 선택 B안] 빈 장바구니 바 — 흰색 반투명은 배경(2026-09-20 중성 오프화이트 #F6F4F2로 변경) 위에서
                  //   판도 글씨도 묻혀 안 읽혔다. 판은 오히려 더 연하게(로즈 10%), 글씨는 더 진하게(로즈).
                  //   담겼을 때 뜨는 진한 로즈 불투명 바와 확실히 구분되도록 농도를 낮게 유지한다. 표시 전용.
                  // [셀프 연결 진입로] 방송 중엔 빈 바를 누를 수 있게 — 누르면 주문서가 열리며 채팅주문 찾기 입력칸이 바로 펼쳐짐
                  isBroadcastOn && chatUiEnabled && chatShowFind ? (
                    <button type="button"
                      onClick={() => { setChatFindOpen(true); setOrderSheetOpen(true); window.setTimeout(() => document.getElementById("orderSheetSection")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }}
                      style={uiV2 ? withPcBar({ position: "fixed", left: 0, right: 0, bottom: "calc(68px + env(safe-area-inset-bottom))", zIndex: 39, background: "#FFFFFF", border: "none", borderTop: "1px solid #E5E5E5", padding: "14px 16px", textAlign: "center", fontSize: "15px", fontWeight: 400, color: "#707072", fontFamily: "inherit", cursor: "pointer" }) : { position: "fixed", left: "10px", right: "10px", bottom: "calc(70px + env(safe-area-inset-bottom))", zIndex: 39, background: "rgba(122,30,71,0.10)", backdropFilter: "blur(2.5px)", WebkitBackdropFilter: "blur(2.5px)", border: "1px solid rgba(122,30,71,0.22)", borderRadius: "12px", padding: "9px 14px", textAlign: "center", fontSize: "12px", fontWeight: 800, color: "#7A1E47", fontFamily: "inherit", cursor: "pointer" }}>
                      {uiS5 ? "담은 상품이 없어요 · 채팅주문 하셨나요?" : "🛒 담은 상품이 없어요 · 💬 채팅주문 하셨나요?"}
                    </button>
                  ) : (
                  uiV2 ? (
                    /* [2026-11-05 사장님 — 구아바 참고] 빈 장바구니 = 가운데 떠 있는 안내 알약. 누르면 상품 목록 맨 위로.
                       방송 중엔 화살표가 위아래로 살짝 움직임(동작 줄이기 설정이면 멈춤). 담기·장바구니 로직 무접촉 */
                    <EmptyCartNudge
                      animate={isBroadcastOn}
                      onClick={() => document.getElementById("ruru-shop-top")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      /* [2026-11-26 사장님] 기본은 «방송 접수 후 담기» — 바로 구매 상품만 있을 때만 「마음에 드는 상품」 */
                      label={isBroadcastOn || instantReadyCount < quickGroupBuyProducts.filter((p) => !isSoldOutOrderProduct(p)).length ? "방송에서 접수한 상품을 담아주세요" : "마음에 드는 상품을 담아주세요"}
                    />
                  ) : (
                    <div style={{ position: "fixed", left: "10px", right: "10px", bottom: "calc(70px + env(safe-area-inset-bottom))", zIndex: 39, background: "rgba(122,30,71,0.10)", backdropFilter: "blur(2.5px)", WebkitBackdropFilter: "blur(2.5px)", border: "1px solid rgba(122,30,71,0.22)", borderRadius: "12px", padding: "9px 14px", textAlign: "center", fontSize: "12px", fontWeight: 800, color: "#7A1E47", pointerEvents: "none" }}>
                      🛒 담은 상품이 없어요
                    </div>
                  )
                  )
                );
              }
              return (
                <button
                  type="button"
                  data-at="open-order"
                  onClick={() => { setOrderSheetOpen(true); window.setTimeout(() => document.getElementById("orderSheetSection")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }}
                  style={uiV2 ? withPcBar({ position: "fixed", left: 0, right: 0, bottom: "calc(68px + env(safe-area-inset-bottom))", zIndex: 39, display: "flex", alignItems: "center", gap: "12px", background: "#FFFFFF", border: "none", borderTop: "1px solid #E5E5E5", padding: "10px 16px", boxShadow: "0 -4px 12px rgba(0,0,0,0.06)", cursor: "pointer", fontFamily: "inherit" }) : { position: "fixed", left: "10px", right: "10px", bottom: "calc(70px + env(safe-area-inset-bottom))", zIndex: 39, display: "flex", alignItems: "center", gap: "10px", background: "#7A1E47", border: "none", borderRadius: "15px", padding: "11px 14px", boxShadow: "0 8px 22px rgba(122,30,71,0.35)", cursor: "pointer" }}
                >
                  {uiV2 ? (
                    <>
                      <span style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", alignItems: "flex-start", textAlign: "left" }}>
                        <span data-cart-bar-count style={{ display: "inline-block", transformOrigin: "left center", fontSize: "14px", fontWeight: 400, color: "#707072", whiteSpace: "nowrap" }}>담은 상품 {cartCount}개</span>
                        <span style={{ fontSize: "18px", fontWeight: 700, color: "#111111" }}>{cartTotal > 0 ? `${cartTotal.toLocaleString()}원` : ""}</span>
                      </span>
                      <span style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", height: "52px", padding: "0 24px", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 600 }}>주문서 확인</span>
                    </>
                  ) : (
                    <>
                  <span style={{ fontSize: "12px", fontWeight: 800, color: "#F5D9E5", whiteSpace: "nowrap" }}>🛒 담은 상품 {cartCount}개</span>
                  <span style={{ flex: 1, textAlign: "left", fontSize: "14px", fontWeight: 900, color: "#fff" }}>{cartTotal > 0 ? `${cartTotal.toLocaleString()}원` : ""}</span>
                  <span style={{ flexShrink: 0, fontSize: "13.5px", fontWeight: 900, color: "#7A1E47", background: "#fff", borderRadius: "10px", padding: "9px 14px" }}>주문서 확인 →</span>
                    </>
                  )}
                </button>
              );
            })()}

            {uiPc || liveWatchShown ? null : <nav style={uiV2 ? { position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 40, height: "calc(68px + env(safe-area-inset-bottom))", paddingBottom: "env(safe-area-inset-bottom)", background: "#FFFFFF", borderTop: "1px solid #E5E5E5", display: "grid", gridTemplateColumns: "repeat(5,1fr)" } : { position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 40, height: "calc(68px + env(safe-area-inset-bottom))", paddingBottom: "env(safe-area-inset-bottom)", background: "#fff", borderTop: "1px solid #EFE6DE", display: "grid", gridTemplateColumns: "repeat(5,1fr)" }}>
              {[
                { key: "home", label: "홈", icon: "🏠", onClick: () => window.scrollTo({ top: 0, behavior: "smooth" }) },
                // [2026-08-30 사장님 요청] 하단에 쪽지함 진입점. 공지와 쪽지를 한 곳에서 본다.
                { key: "notice", label: "공지·쪽지", icon: "📬", badge: noteUnread, onClick: () => { window.dispatchEvent(new Event("ruru-open-notice-box")); } },
                { key: "orders", label: "주문내역", icon: "📦", onClick: () => openOrderLookupBottomSheet() },
                { key: "inquiry", label: "문의", icon: "💬", onClick: () => setInquirySheetOpen(true) },
                { key: "me", label: "내정보", icon: "👤", onClick: () => openCustomerInfoEditBottomSheet() },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={tab.onClick}
                  style={uiV2 ? { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px", border: "none", background: "none", padding: 0, cursor: "pointer", fontSize: "13px", fontWeight: 600, color: "#39393B", fontFamily: "inherit" } : { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "3px", border: "none", background: "none", padding: 0, cursor: "pointer", fontSize: "10px", fontWeight: 800, color: "#B0A6A0" }}
                >
                  {/* [2026-09-20] 빨간 숫자 배지 — Material Design 3 Badge specs(16dp·모서리 8dp·error 색) 기준. 99 넘으면 99+ */}
                  <span style={{ position: "relative", fontSize: "19px", lineHeight: 1 }}>
                    {uiS5 ? (
                      <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block" }}>
                        {tab.key === "home" ? <><path d="M4 11l8-7 8 7" /><path d="M6 10v10h12V10" /></>
                          : tab.key === "notice" ? <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>
                          : tab.key === "orders" ? <><path d="M4 8l8-4 8 4v8l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8" /></>
                          : tab.key === "inquiry" ? <><path d="M4 6.5h16v9H9l-5 3.5z" /></>
                          : <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1-3.5 3.8-5 7-5s6 1.5 7 5" /></>}
                      </svg>
                    ) : tab.icon}
                    <CustomerNoteUnreadBadge count={Number((tab as { badge?: number }).badge) || 0} />
                  </span>
                  {tab.label}
                </button>
              ))}
            </nav>}
          </>
          )}
        </>
      )}

        {/* 신규·기존 고객 공통: 카카오 공식 주소검색 (기본주소 직접입력 불가). */}
        <CustomerToastNotice
          open={Boolean(customerNotice.message)}
          type={customerNotice.type}
          message={customerNotice.message}
          onClose={closeCustomerNotice}
        />

        {addressSearchOpen && typeof document !== "undefined" ? createPortal(
          /* Kakao guide: Safari/WebView fixed + inner scroll can block keyboard touches.
             Render iframe in document flow (not inside fixed CustomerBottomSheet),
             retaining order form state and the original search/selection callbacks. */
          <div
            data-ruru-postcode-document-overlay="true"
            role="dialog"
            aria-modal="true"
            aria-label="카카오 주소검색"
            style={{
              position: "absolute",
              top: postcodeOverlayTopRef.current,
              left: 0,
              right: 0,
              minHeight: "100svh",
              background: "#FFFFFF",
              zIndex: 3000,
              boxSizing: "border-box",
              paddingBottom: "max(20px, env(safe-area-inset-bottom))",
            }}
          >
            <div style={{ maxWidth: "560px", margin: "0 auto", background: "#FFFFFF" }}>
              <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "18px 16px 14px", borderBottom: "1px solid #E5E5E5" }}>
                <div>
                  <div style={{ fontSize: "18px", fontWeight: 800, color: "#111111" }}>카카오 주소검색</div>
                  <div style={{ fontSize: "13px", color: "#707072", marginTop: "4px" }}>도로명·지번·건물명을 검색해 주소를 선택하세요.</div>
                </div>
                <button type="button" aria-label="주소검색 닫기" onClick={() => requestCloseAddressSearch()}
                  style={{ width: "44px", height: "44px", flexShrink: 0, fontSize: "20px", border: "none", borderRadius: "50%", background: "#F5F5F5", cursor: "pointer", color: "#111111" }}>✕</button>
              </header>
              <div
                ref={postcodeDocumentFrameRef}
                data-ruru-postcode-frame="in-page"
                style={{ width: "100%", height: "520px", overflow: "visible", position: "relative" }}
              >
                <KakaoPostcodeEmbed
                  scriptUrl="https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js"
                  onComplete={handleAddressSearchComplete}
                  onClose={(state) => { if (state === "FORCE_CLOSE") requestCloseAddressSearch(); }}
                  onResize={(size) => {
                    const height = Number(size?.height);
                    if (postcodeDocumentFrameRef.current && Number.isFinite(height) && height > 0) {
                      // Expand the page rather than nesting another scroll box around the iframe.
                      postcodeDocumentFrameRef.current.style.height = `${Math.max(480, Math.min(2400, Math.ceil(height) + 16))}px`;
                    }
                  }}
                  autoClose={false}
                  style={{ width: "100%", height: "100%", display: "block" }}
                  errorMessage={
                    <div role="alert" style={{ padding: "28px 20px", textAlign: "center" }}>
                      <div style={{ fontSize: "16px", fontWeight: 800, color: "#111111" }}>카카오 주소검색을 불러오지 못했어요.</div>
                      <p style={{ marginTop: "10px", fontSize: "14px", color: "#475569", lineHeight: 1.7 }}>
                        인터넷 연결을 확인하거나, 카카오톡 오른쪽 위 메뉴에서 다른 브라우저로 열어 주세요.
                        기본주소는 반드시 검색 결과에서 선택해야 합니다.
                      </p>
                      <button type="button" onClick={() => requestCloseAddressSearch()}
                        style={{ marginTop: "16px", border: "none", borderRadius: "12px", background: "#111111", color: "#fff", fontSize: "15px", padding: "12px 24px" }}>닫기</button>
                    </div>
                  }
                />
              </div>
              <p style={{ fontSize: "13px", color: "#707072", padding: "14px 16px", lineHeight: 1.5 }}>
                기본주소는 검색으로 선택하고, 동·호수 등 상세주소는 검색창을 닫은 뒤 입력해 주세요.
              </p>
            </div>
          </div>,
          document.body
        ) : null}

        {howToOpen && !liveWatchShown && !liveBootCover ? (
          <CustomerBottomSheet tone={uiS5 ? "v2" : undefined}
            open
            onClose={() => closeHowTo(false)}
            title={uiS5 ? "주문 방법" : "📌 주문 방법"}
            bodyPadding="4px 0 16px"
            footer={<button type="button" onClick={() => closeHowTo(false)} style={s5s(csPrimaryButtonStyle(true))}>확인</button>}
          >
              {/* [2026-07-10] 3단계 내용은 관리자 설정(howto_steps)에서 수정. 설정이 없으면 기본 문구. */}
              <div style={s5s({ padding: "0 20px" })}>
                {howToSteps.map((step, i) => {
                  const last = i === howToSteps.length - 1;
                  return (
                    <div key={i} style={s5s({ display: "flex", alignItems: "flex-start", gap: "14px", padding: "13px 0", borderBottom: last ? "none" : "0.5px solid #E5E1DC" })}>
                      <span style={s5s({ width: "32px", height: "32px", borderRadius: "50%", background: "#7A1E47", color: "#fff", fontSize: "14px", fontWeight: 800, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" })}>{i + 1}</span>
                      <div style={s5s({ minWidth: 0 })}>
                        <div style={s5s({ fontSize: "14px", fontWeight: 700, color: "#1A1A1A" })}>{step.title}</div>
                        {step.desc ? <div style={s5s({ fontSize: "12px", color: "#6B6460", marginTop: "3px" })}>{step.desc}</div> : null}
                        {last && howToWarn.trim() ? (
                          <span style={s5s({ fontSize: "11px", color: "#C0392B", background: "#FFF0F0", borderRadius: "6px", padding: "4px 8px", display: "inline-block", marginTop: "4px", lineHeight: 1.6 })}>{howToWarn}</span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* [2026-09-20] 「확인」은 푸터(풀폭 1개)로. 「오늘 하루 열지 않기」는 본문 끝 글자 버튼. */}
              {howToNewOnly ? null : (
              <div style={s5s({ padding: "16px 20px 0", textAlign: "center" })}>
                <button
                  type="button"
                  onClick={() => closeHowTo(true)}
                  style={s5s({ border: "none", background: "none", fontSize: "13px", fontWeight: 700, color: "#6E655E", textDecoration: "underline", cursor: "pointer", padding: "8px" })}
                >
                  오늘 하루 열지 않기
                </button>
              </div>
              )}
          </CustomerBottomSheet>
        ) : null}

        {alertSheetOpen ? (
          <CustomerBottomSheet tone={uiS5 ? "v2" : undefined}
            open
            size="half"
            onClose={() => setAlertSheetOpen(false)}
            title={liveAlertOptin ? (uiS5 ? "방송 시작 알림을 받고 있어요" : "🔔 방송 시작 알림을 받고 있어요") : (uiS5 ? "방송 시작 알림을 받으시겠어요?" : "🔔 방송 시작 알림을 받으시겠어요?")}
            bodyPadding="14px 18px"
            footer={liveAlertOptin ? (
              <button type="button" disabled={liveAlertSaving} onClick={() => saveLiveAlertOptin(false)} style={s5s({ ...csCancelButtonStyle, opacity: liveAlertSaving ? 0.6 : 1 })}>{liveAlertSaving ? "처리 중..." : "알림 끄기"}</button>
            ) : (
              <button type="button" disabled={liveAlertSaving} onClick={() => saveLiveAlertOptin(true)} style={s5s(csPrimaryButtonStyle(!liveAlertSaving))}>{liveAlertSaving ? "처리 중..." : "방송 알림 받기"}</button>
            )}
          >
              {/* [2026-07-29] 카톡 로그인 시 알림이 기본 ON이므로, 켜져 있는 손님에겐 "자동으로 켜졌고 여기서 끌 수 있다"고 알려준다(카카오 채널 정책 대비 고지). */}
              <div style={s5s({ fontSize: "14px", color: "#39393B", lineHeight: 1.7, wordBreak: "keep-all" })}>
                {liveAlertOptin
                  ? "카카오톡 로그인을 하시면 방송 시작 알림이 자동으로 켜집니다. 라이브가 시작되면 카카오 알림톡으로 알려드려요. 원하지 않으시면 바로 아래 [알림 끄기] 버튼을 눌러 주세요."
                  : "신청하면 라이브 시작 때 카카오 알림톡으로 알려드려요. 신청 시 알림 수신에 동의하며, 언제든 끌 수 있어요."}
              </div>
          </CustomerBottomSheet>
        ) : null}

        {inquirySheetOpen ? (
          <CustomerBottomSheet tone={uiS5 ? "v2" : undefined}
            open
            size="half"
            onClose={() => setInquirySheetOpen(false)}
            title="문의하기"
            bodyPadding="14px 18px"
          >
              {/* [2026-07-10 사장님 지침] 카톡채널 = 1:1 문의 주 채널 → 가로 한 줄 단독 배치.
                  나머지(유튜브·밴드·인스타)는 아래 한 줄 3칸. 링크 주소는 전부 기존 그대로. */}
              {/* [2026-09-08] 문의 방식(채널/오픈채팅/카카오톡 ID)은 설정 › 상점 정보에서 정한다. 겉모습은 그대로. */}
              <ShopContactLink
                labelForm="long"
                style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "center", gap: "10px", padding: "13px 12px", borderRadius: "12px", border: "none", background: "#F5F5F5", textDecoration: "none", marginBottom: "8px" }}
              >
                {({ label }) => (
                  <>
                    {/* [2026-11-10 사장님] 네 버튼 같은 모양 — 각자 색 로고만. 카카오 = 노란 네모 + 갈색 말풍선 */}
                    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden focusable="false">
                      <rect width="26" height="26" rx="7" fill="#FEE500" />
                      <path fill="#3C1E1E" d="M13 6.5c-4.1 0-7.4 2.6-7.4 5.8 0 2.1 1.4 3.9 3.5 4.9-.15.55-.55 2-.63 2.3 0 0 0 .16.08.16h.16c.24-.08 2.2-1.45 2.75-1.85.5.08 1 .12 1.55.12 4.1 0 7.4-2.6 7.4-5.8S17.1 6.5 13 6.5z" />
                    </svg>
                    <span style={{ fontSize: "15px", color: "#111111", fontWeight: 700 }}>{label}</span>
                  </>
                )}
              </ShopContactLink>
              {/* [2026-09-20 사장님] 「카톡채널처럼 한 줄씩」 — 유튜브·밴드·인스타도 카톡 버튼과 같은 높이·폭의 한 줄 버튼. 링크 주소는 그대로. */}
              <div style={s5s({ display: "grid", gap: "8px" })}>
                {([
                  { href: "https://www.youtube.com/channel/UC8jr9s1rZBEIPPTBPAwYE5A", icon: "▶️", label: "유튜브 채널" },
                  { href: "https://band.us/@ruru8249", icon: "🎵", label: "밴드 (택배 송장 확인)" },
                  { href: "https://www.instagram.com/ruru8249_?igsh=MXR3Z2xnYmI1cG0ybQ==", icon: "📷", label: "인스타그램" },
                ] as const).map((link) => (
                  <a key={link.href} href={link.href} target="_blank" rel="noreferrer" onClick={link.href.includes("band.us") ? (e) => onBandLinkClick(e, link.href) : undefined} style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "center", gap: "10px", padding: "13px 12px", borderRadius: "12px", background: "#F5F5F5", textDecoration: "none" }}>
                    {/* [2026-11-10 사장님] 각 서비스 색 로고(유튜브 빨강·밴드 초록 b·인스타 무지개) */}
                    <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" style={{ display: "block", flexShrink: 0 }}>
                      {link.href.includes("youtube") ? (
                        <><rect x="1" y="5" width="24" height="16" rx="5" fill="#FF0000" /><path d="M10.5 9.5v7l6-3.5z" fill="#FFFFFF" /></>
                      ) : link.href.includes("instagram") ? (
                        <>
                          <defs>
                            <radialGradient id="ruru-ig-grad" cx="0.3" cy="1.07" r="1.2">
                              <stop offset="0" stopColor="#FFDD55" /><stop offset="0.1" stopColor="#FFDD55" /><stop offset="0.5" stopColor="#FF543E" /><stop offset="1" stopColor="#C837AB" />
                            </radialGradient>
                          </defs>
                          <rect width="26" height="26" rx="7" fill="url(#ruru-ig-grad)" />
                          <rect x="6" y="6" width="14" height="14" rx="4" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
                          <circle cx="13" cy="13" r="3.3" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
                          <circle cx="17.3" cy="8.7" r="1.1" fill="#FFFFFF" />
                        </>
                      ) : (
                        <><rect width="26" height="26" rx="7" fill="#06C755" /><text x="13" y="19" textAnchor="middle" fontSize="17" fontWeight="800" fill="#FFFFFF" fontFamily="Arial, Helvetica, sans-serif">b</text></>
                      )}
                    </svg>
                    <span style={{ fontSize: "15px", color: "#111111", fontWeight: 700 }}>{link.label}</span>
                  </a>
                ))}
              </div>
          </CustomerBottomSheet>
        ) : null}


        <CustomerPaymentGuideBottomSheet
          open={paymentGuideOpen}
          depositNickname={done?.nickname || youtubeNickname || customerName}
          bankName={activePaymentBankAccount.bankName}
          bankAccount={activePaymentBankAccount.bankAccount}
          bankHolder={activePaymentBankAccount.bankHolder}
          nicknameCopyDone={nicknameCopyDone}
          bankCopyDone={copyDone}
          onCopyNickname={copyDepositNickname}
          onCopyBankAccount={copyBankAccount}
          onClose={() => setPaymentGuideOpen(false)}
          onOpenOrderLookup={() => {
            setPaymentGuideOpen(false);
            openOrderLookupBottomSheet();
          }}
          isOrderComplete={Boolean(done)}
          paymentMethod={done?.paymentMethod || (paymentMethod === "카드결제" ? "카드결제" : "무통장입금")}
          items={done?.items || []}
          productAmount={done?.productAmount || 0}
          shippingFee={done?.shippingFee || 0}
          cardExtra={done?.cardExtra || 0}
          totalAmount={done?.totalAmount || 0}
          pointUsedAmount={done?.pointUsedAmount || 0}
          finalAmount={done?.finalAmount}
          recipientName={done?.recipientName}
          recipientPhone={done?.recipientPhone}
          shippingAddress={done?.shippingAddress}
          liveAlertOptin={liveAlertOptin}
          liveAlertSaving={liveAlertSaving}
          onLiveAlertRequest={() => { void saveLiveAlertOptin(true); }}
        />

        {firstInfoConfirm && isAutoLoggedIn && !customerInfoEditSheetOpen && (
          <FirstInfoConfirmOverlay
            customerName={customerName}
            customerPhone={formatPhone(customerPhone)}
            zipcode={zipcode}
            address={address}
            detailAddress={detailAddress}
            onConfirm={confirmFirstInfo}
            onEdit={() => openCustomerInfoEditBottomSheet("info")}
          />
        )}

        <CustomerInfoEditBottomSheet
          open={customerInfoEditSheetOpen}
          youtubeNickname={youtubeNickname}
          customerName={customerName}
          customerPhone={formatPhone(customerPhone)}
          youtubeNicknameError={youtubeNicknameError}
          onYoutubeNicknameChange={setYoutubeNickname}
          onCheckYoutubeNickname={(nick) => getDuplicateYoutubeNicknameMessage(nick, customerPhone)}
          onCustomerNameChange={setCustomerName}
          onCustomerPhoneChange={(value) => setCustomerPhone(normalizePhone(value))}
          shippingAddresses={shippingAddresses}
          onSaveShippingAddresses={saveShippingAddresses}
          onSelectShippingAddress={(addr, detail, name, phone, zipcode) => {
            setAddress(addr);
            setDetailAddress(detail);
            // 배송지 선택 시 받는사람(이름/연락처)만 갱신. 주문자(입금/포인트 매칭 기준)는 불변.
            if (name) setRecipientName(name);
            if (phone) setRecipientPhone(phone);
            if (zipcode) setZipcode(zipcode);
          }}
          onOpenAddressSearchForForm={(onPicked) => openAddressSearch(onPicked)}
          onClose={closeCustomerInfoEditBottomSheet}
          onSave={completeEditCustomerInfo}
          initialScreen={customerInfoEditInitialScreen}
        />

        <CustomerOrderLookupBottomSheet
          open={orderLookupOpen}
          groups={orderLookupVisibleGroups}
          activeFilter={orderLookupFilter}
          filters={ORDER_LOOKUP_FILTERS}
          hasMore={orderLookupHasMore}
          onFilterChange={(filter) => {
            setOrderLookupFilter(filter);
            setOrderLookupVisibleCount(10);
          }}
          onLoadMore={() => setOrderLookupVisibleCount((c) => c + 10)}
          onClose={() => { setOrderLookupOpen(false); setDupGuide(null); }}
          highlightGroupId={dupGuide?.groupId ?? null}
          onOpenPaymentGuide={(group) => {
            if (!group.bankAccount || group.bankAccountStatus === "conflict") return;
            setHistoricalPaymentBankAccount(group.bankAccount);
            setDone(null);
            setOrderLookupOpen(false);
            setDupGuide(null);
            setOrderSheetOpen(false);
            setPaymentGuideOpen(true);
          }}
        />

        {dupGuide && orderLookupOpen && !orderLookupLoading ? (
          <DuplicateOrderSpotlight
            info={dupGuide}
            zIndex={CS_SHEET_Z_STACKED + 5}
            onClose={() => { setDupGuide(null); }}
            onBuyAgain={() => {
              setDupGuide(null);
              setOrderLookupOpen(false);
              dupSkipRef.current = true;
              void handleSubmitOrderClick();
            }}
            onSubmitRest={() => {
              const dupSet = new Set(dupGuide.dupKeys ?? []);
              setDupGuide(null);
              setOrderLookupOpen(false);
              const next = items.filter((it) => !String(it.product_name ?? "").trim() || !dupSet.has(submittedItemKey(it.product_name, it.color, it.size)));
              // 바뀐 게 없거나 다 빠지면 다시 제출 안 함(엉뚱한 때 저절로 제출되는 일 방지)
              if (next.length === items.length || !next.some((it) => String(it.product_name ?? "").trim())) return;
              dupResubmitRef.current = true;
              setItems(next);
            }}
          />
        ) : null}

      {/* [2026-08-29] 사이즈 실측표 — 치수가 등록된 상품에서 「사이즈 실측 보기」를 눌렀을 때만 뜬다. */}
      <CustomerSizeChartSheet
        open={sizeChartOpen}
        title={orderDetailDisplayName(String(registeredOptionSelectProduct?.product_name ?? ""), registeredOptionDetailNameForChart)}
        chart={registeredOptionSizeChart}
        selectedSize={registeredOptionSize}
        onClose={() => setSizeChartOpen(false)}
      />

      <footer className="pt-8 pb-56 text-center text-[13px] font-normal text-[#707072]">
        <div className="mb-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <a href="/privacy" className="inline-block py-2 underline underline-offset-2">개인정보처리방침</a>
          <span aria-hidden="true">·</span>
          <a href="/terms" className="inline-block py-2 underline underline-offset-2">이용약관</a>
        </div>
        <p className="mb-2 font-normal leading-relaxed">
          본 서비스는 YouTube API Services를 이용합니다. 이용 시{" "}
          <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">YouTube 서비스 약관</a>{" "}
          및{" "}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Google 개인정보처리방침</a>
          이 함께 적용됩니다.
        </p>
        {FOOTER_TEXT}
      </footer>
    </OrderPageShell>
  );
}
