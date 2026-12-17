"use client";

// components/admin-live/AdminLiveCustomersPanel.tsx
// 목적: 실시간 관리자 고객관리 화면
// 주의: 1차는 조회/화면 구성 전용. 고객 차단 저장, 메모 저장, 주문/입금/배송/정산 로직 없음.

import AdminMemoBox from "./AdminMemoBox";
import LinkOldAccountBox from "./LinkOldAccountBox";
import { useEffect, useMemo, useRef, useState } from "react";
import AdminLiveAiMembersPanel from "./AdminLiveAiMembersPanel";
import { NOTE_PRESETS } from "@/lib/customerNotePresets";
import { BULK_POINT_MAX_MESSAGE, BULK_POINT_MAX_PER_PERSON, useBulkPointGrant, type BulkGrantResult } from "./useBulkPointGrant";

// 일괄지급 사유 프리셋(고객에게 보이는 문구). "직접입력" 선택 시 직접 작성.
import AdminLiveLinkRequestsPanel, { LINK_REQUESTS_CHANGED_EVENT } from "@/components/admin-live/AdminLiveLinkRequestsPanel";
import YoutubeChatLogPanel from "./YoutubeChatLogPanel";

const BULK_POINT_REASON_PRESETS = ["방송 이벤트 당첨", "단골 감사", "리뷰 감사", "오지급 보정", "직접입력"];
import { supabase } from "@/lib/supabase";
import { buildCustomerIdentityResolver, type CustomerIdentityRef } from "@/lib/customerIdentity";
import { showAdminToast } from "@/lib/adminToast";
import AdminLiveLoyaltyReport, { type LoyaltyCustomerRef } from "./AdminLiveLoyaltyReport";
import { showAdminConfirm } from "@/lib/adminConfirm";
import type { LiveOrder } from "./types";
import AdminLiveCustomerIssueRail from "./AdminLiveCustomerIssueRail";
import AdminLivePhoneBlockPanel from "./AdminLivePhoneBlockPanel";
import AdminLiveCustomerBlockReasonModal from "./AdminLiveCustomerBlockReasonModal";
import AdminLiveCustomerPointPanel from "./AdminLiveCustomerPointPanel";
import CustomerFullOrderHistory, { type CustomerFullOrderStats } from "./CustomerFullOrderHistory";
import MemberAccessHistory from "./MemberAccessHistory";
import {EMPTY_LIFETIME_STATS,type LifetimeStats} from "@/lib/customerLifetimeStats";
import { CUSTOMER_TERMS } from "./adminLiveCustomerTerms";
import { formatKoreanPhone } from "@/lib/order/phone";
import { parseBlockReason, blockReasonSummary } from "@/lib/customerBlockReason";
import { requestAdminCustomerBlock } from "@/lib/adminCustomerBlock";
import { useAdminModalFocus } from "./useAdminModalFocus";
import MemberFilterToolbar, { type MemberSortMode, type MemberStatusFilter } from "./MemberFilterToolbar";

type Props = {
  orders: LiveOrder[];
  onClose?: () => void;
  // [2026-09-08] loyalty(단골 리포트)도 바깥에서 바로 열 수 있게(예전엔 타입에 빠져 있었음)
  initialTab?: "members" | "ai-members" | "issues" | "chatlog" | "loyalty" | "link";
  /** [2026-09-21] «탭을 열어달라»는 요청 시각(Date.now()).
   *   initialTab 만으로는 못 연다 — useState 는 «처음 한 번»만 초깃값을 읽기 때문에
   *   이미 떠 있는 화면에서 prop 이 바뀌어도 탭이 안 바뀌었다(사장님: 「전체 보기 눌러도 반응 없음」).
   *   값이 «매번 달라지는» 시각을 같이 보내 요청 때마다 확실히 전환한다.
   *   (탭 이름만 비교하면 같은 탭을 두 번째로 요청할 때 또 안 먹는 함정이 생긴다) */
  openTabAt?: number;
  /** 이벤트 기록에서 당첨자 이름을 눌렀을 때 정확한 회원 상세를 연다. */
  openCustomerRef?: LoyaltyCustomerRef | null;
  openCustomerAt?: number;
  /** [2026-09-21] 「고객이슈」 탭 배지에 쓸 미해결 건수.
   *   위쪽 알림 띠가 이미 admin_tasks 를 읽으므로 그 값을 받아 쓴다(조회를 두 번 하지 않는다). */
  openIssueCount?: number;
  /** [2026-09-08 5단계] 페이지 안에 그대로(고객 메뉴). 팝업 껍데기·✕ 없음 */
  embedded?: boolean;
  /** [2026-09-25] 현재 탭을 바깥에 알린다 — 「고객이슈」 탭에선 위쪽 미해결 알림 띠를 숨기려고. */
  onTabChange?: (tab: "members" | "ai-members" | "issues" | "chatlog" | "loyalty" | "link" | "refund") => void;
  /** [2026-10-21 a3-2] 바깥(상단 탭 줄)이 탭을 그리면 패널 안 탭바는 숨긴다 */
  hideTabBar?: boolean;
  /** [2026-10-21 a3-2] 계정 잇기 대기 건수를 바깥 탭 배지에 알린다 */
  onLinkPendingCountChange?: (n: number) => void;
};

type LooseLiveOrder = LiveOrder & Record<string, any>;

type CustomerSummary = {
  key: string;
  profileId?: string;
  nickname: string;
  name: string;
  phone: string;
  address: string;
  orderCount: number;
  totalAmount: number;
  // [2026-09-25] 결제완료(isPaid) 주문 금액만 합산 — 목록 「누적 결제」에 상세와 같은 기준으로 표시(판정 로직 무변경, 합산 대상만 결제완료로).
  paidAmount: number;
  paidCount: number;
  unpaidCount: number;
  manualNeededCount: number;
  latestOrderAt: string;
  // [2026-08-13] 정렬 세분화용 — 가입일(customers.created_at) / 최근 접속(customers.last_login_at).
  //   주문에서만 만들어진 행은 빈 문자열이고, 회원 프로필 병합 단계에서 채워진다.
  joinedAt: string;
  lastLoginAt: string;
  blocked: boolean;
  blockReason: string;
  orders: LooseLiveOrder[];
  // [2026-09-05] 회원의 정체성 = 카카오ID. 주문/프로필에서 처음 만난 kakao_id. 없으면 "카카오 미연동"(전화번호만 남은 옛 회원).
  kakaoId: string;
  // [2026-09-25] 표시 전용 — 카카오 프로필 사진(=profile_image_url, 640px) · 방송알림 신청여부(null=설정한 적 없음)
  kakaoProfileImage: string;
  liveAlertOptin: boolean | null;
};

type CustomerProfile = {
  id?: string | number | null;
  youtube_nickname?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  zipcode?: string | null;
  address?: string | null;
  detail_address?: string | null;
  shipping_addresses?: Array<{ name?: string; phone?: string; address?: string; detailAddress?: string; zipcode?: string; isDefault?: boolean }> | null;
  is_blocked?: boolean | null;
  block_reason?: string | null;
  customer_memo?: string | null;
  live_alert_optin?: boolean | null;
  live_alert_optin_at?: string | null;
  last_order_at?: string | null;
  created_at?: string | null;
  kakao_id?: string | null;
  kakao_nickname?: string | null;
  kakao_profile_image?: string | null;
  first_login_at?: string | null;
  last_login_at?: string | null;
  customer_history?: Array<{ field: string; old_value: string; new_value: string; changed_at: string; note?: string }> | null;
};

// [2026-08-29] 변경이력 항목명을 한글로 — 영문 컬럼명이 그대로 보이면 방송 중에 읽기 어렵다(표시 전용).
const CUSTOMER_HISTORY_FIELD_LABEL: Record<string, string> = {
  customer_name: "이름",
  customer_phone: "전화번호",
  address: "주소",
  detail_address: "상세주소",
  zipcode: "우편번호",
  youtube_nickname: "유튜브 닉네임",
  customer_phone_change_skipped: "전화번호 변경 보류",
  ship_name: "받는 분 이름(기본 배송지)",
  ship_phone: "받는 분 연락처(기본 배송지)",
};
const customerHistoryFieldLabel = (field: unknown) => {
  const key = String(field ?? "").trim();
  return CUSTOMER_HISTORY_FIELD_LABEL[key] || key || "변경";
};

type SortMode = MemberSortMode;
type StatusFilter = MemberStatusFilter;

type BlockOverride = {
  blocked: boolean;
  reason: string;
};

type BlockModalTarget = CustomerSummary;

// ── 차단목록 카드 ── [2026-09-22 사장님 요청 「눌렀을때만 내용이 보이고」]
//   예전엔 사유가 항상 펼쳐진 통짜 덩어리라 목록을 훑을 수가 없었다.
//   접힌 줄에는 «누구인지»만 남기고(사장님 확정), 사유·품목·주소는 눌러야 펼쳐진다.
//   여러 장을 동시에 펼칠 수 있다 — 한 장만 열리는 아코디언은 비교를 막는다(NN/g).
//   차단 날짜는 접힌 줄 오른쪽에 작게. 처음 말씀하신 「몇월 몇일」을 목록에서 바로 보시라고 둔 것.
function BlockedCardHead({
  title, sub, blockedAt, parts, summary, open, onToggle,
}: {
  title: string; sub: string; blockedAt: string;
  parts: ReturnType<typeof parseBlockReason>; summary: string;
  open: boolean; onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className={`flex w-full items-center gap-3 px-4 py-3 text-left ${open ? "bg-danger-bg/60" : "bg-danger-bg/30 hover:bg-danger-bg/50"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-[14px] font-black text-ink">{title}</span>
          {parts.label ? (
            <span className="shrink-0 rounded-lg bg-[var(--color-danger-tx)] px-2 py-0.5 text-[11px] font-black text-white">{parts.label}</span>
          ) : null}
          {parts.items.length > 0 ? (
            <span className="shrink-0 text-[12px] font-black text-danger-tx">품목 {parts.items.length}개</span>
          ) : null}
        </span>
        <span className="mt-0.5 block truncate text-[12px] font-bold text-ink-soft">{sub}</span>
        {!open && summary ? (
          <span className="mt-0.5 block truncate text-[12px] font-bold text-ink-mute">{summary}</span>
        ) : null}
      </span>
      <span className="shrink-0 whitespace-nowrap text-right">
        <span className="block text-[12px] font-black text-ink-mute">
          {blockedAt ? formatOrderDateTime(blockedAt) : "날짜 기록 없음"}
        </span>
        <span className="mt-0.5 block text-[12px] font-black text-ink-soft">{open ? "▴ 접기" : "▾ 펼치기"}</span>
      </span>
    </button>
  );
}

function BlockedCardBody({
  parts, address, children,
}: {
  parts: ReturnType<typeof parseBlockReason>; address: string; children: React.ReactNode;
}) {
  const empty = !parts.label && parts.items.length === 0 && !parts.memo;
  return (
    <div className="border-t border-line px-4 py-3">
      {empty ? (
        <div className="text-[12px] font-bold text-ink-mute">차단사유가 적혀 있지 않습니다.</div>
      ) : (
        <>
          {parts.items.length > 0 ? (
            <div>
              <div className="text-[12px] font-black text-ink-soft">거파 품목</div>
              <ul className="mt-1 space-y-1">
                {parts.items.map((item, index) => (
                  <li key={`${item}-${index}`} className="rounded-lg bg-surface-2 px-3 py-2 text-[12px] font-bold leading-5 text-ink">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {parts.memo ? (
            <div className={parts.items.length > 0 ? "mt-3" : ""}>
              <div className="text-[12px] font-black text-ink-soft">메모</div>
              <div className="mt-1 break-keep text-[12px] font-bold leading-5 text-danger-tx">{parts.memo}</div>
            </div>
          ) : null}
        </>
      )}

      {address ? (
        <div className="mt-3 break-keep text-[12px] font-bold leading-5 text-ink-mute">{address}</div>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">{children}</div>
    </div>
  );
}


type DirectPhoneBlock = {
  phone: string;
  reason: string;
  created_at?: string;
  updated_at?: string;
};

type BlockedCustomerListItem =
  | {
      type: "phone";
      key: string;
      block: DirectPhoneBlock;
    }
  | {
      type: "customer";
      key: string;
      customer: CustomerSummary;
    };

const CUSTOMER_PAGE_SIZE = 20;

// [2026-09-26] 회원 목록 표(PC)의 «단 하나의» grid 템플릿 — 머리글·모든 줄이 이 상수를 그대로 써서 칸이 절대 어긋나지 않는다.
//   [체크 44 · 사진 44 · 닉네임/이름 1fr · 연락처/로그인 176 · 상태 1.3fr · 누적주문 84 · 누적결제 116 · 마지막주문 136 · 포인트 88 · 처리 132]
const MEMBER_GRID = "grid-cols-[44px_44px_minmax(150px,1fr)_176px_minmax(160px,1.3fr)_84px_116px_136px_88px_132px]";

// [2026-09-25] 카카오 «실제» 프로필 사진인지 — 기본 프로필(사진 안 올린 사람)은 URL에 default_profile 이 들어간다 → 사진 없음 취급.
function isRealKakaoPhoto(url: unknown): boolean {
  const u = String(url ?? "").trim();
  if (!u || !/^https?:\/\//i.test(u)) return false;
  if (/default_profile|profile_nophoto|anonymous/i.test(u)) return false;
  return true;
}

function money(value: unknown) {
  return `${Number(value || 0).toLocaleString("ko-KR")}원`;
}

function clean(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function digitsOnly(value: unknown) {
  return clean(value).replace(/\D/g, "");
}

function readFirst(row: Record<string, any>, keys: string[]) {
  for (const key of keys) {
    const value = clean(row[key]);
    if (value) return value;
  }

  return "";
}

// [2026-08-30] 표기는 lib/order/phone.ts 로 통일 (02-6490-6376 처럼 지역번호도 제대로)
function formatPhone(value: unknown) {
  const digits = digitsOnly(value);
  if (!digits) return clean(value) || "-";
  return formatKoreanPhone(digits) || clean(value) || "-";
}

function orderPhone(order: LooseLiveOrder) {
  return readFirst(order, ["phone", "customerPhone", "customer_phone", "buyer_phone", "mobile", "tel"]);
}

function orderNickname(order: LooseLiveOrder) {
  return readFirst(order, ["nickname", "youtubeNickname", "youtube_nickname", "customerNickname", "customer_nickname"]) || "-";
}

function orderName(order: LooseLiveOrder) {
  return readFirst(order, ["name", "customerName", "customer_name", "buyer_name"]) || "-";
}

function orderBaseAddress(order: LooseLiveOrder) {
  return readFirst(order, [
    "address",
    "customerAddress",
    "customer_address",
    "shipping_address",
    "receiver_address",
    "delivery_address",
    "road_address",
    "base_address",
  ]);
}

function orderDetailAddress(order: LooseLiveOrder) {
  return readFirst(order, [
    "detail_address",
    "address_detail",
    "customer_detail_address",
    "detailAddress",
    "shipping_detail_address",
    "receiver_detail_address",
  ]);
}

function orderFullAddress(order: LooseLiveOrder) {
  const base = orderBaseAddress(order);
  const detail = orderDetailAddress(order);

  return [base, detail].filter(Boolean).join(" ").trim();
}

function parseDateCandidate(value: unknown) {
  const raw = clean(value);
  if (!raw) return "";

  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) return "";

  return date.toISOString();
}

function orderCreatedRawValue(order: LooseLiveOrder) {
  return (
    readFirst(order, [
      "created_at",
      "createdAt",
      "order_date",
      "orderDate",
      "submitted_at",
      "submittedAtRaw",
      "createdDate",
      "rawCreatedAt",
    ]) ||
    readFirst(order, [
      "deposit_confirmed_at",
      "depositConfirmedAt",
      "paid_at",
      "paidAtRaw",
    ])
  );
}

function orderSubmittedTimeValue(order: LooseLiveOrder) {
  return readFirst(order, ["submittedAt", "paidAt"]);
}

function weekdayKo(date: Date) {
  return ["일", "월", "화", "수", "목", "금", "토"][date.getDay()] || "";
}

function formatOrderDateTime(value: unknown, fallbackTime = "") {
  const raw = clean(value);

  if (!raw) return fallbackTime || "-";

  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T");
  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) {
    return fallbackTime || raw || "-";
  }

  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  const day = weekdayKo(date);

  return `${yyyy}.${mm}.${dd}(${day}) ${hh}:${mi}`;
}


function orderCreatedSortValue(order: LooseLiveOrder) {
  return parseDateCandidate(orderCreatedRawValue(order)) || orderSubmittedTimeValue(order);
}

// [2026-09-25] 고객이슈 표 등록일과 같은 «두 줄» 날짜 — 1줄 2026.09.25(금) / 2줄 06:48. 값 없으면 {"-",""}.
function dateTwoLine(value: unknown): { line1: string; line2: string } {
  const s = formatOrderDateTime(value);
  if (!s || s === "-") return { line1: "-", line2: "" };
  const sp = s.indexOf(") ");
  if (sp !== -1) return { line1: s.slice(0, sp + 1), line2: s.slice(sp + 2) };
  const i = s.lastIndexOf(" ");
  return i === -1 ? { line1: s, line2: "" } : { line1: s.slice(0, i), line2: s.slice(i + 1) };
}

function orderAmount(order: LooseLiveOrder) {
  const direct = Number(order.totalAmount ?? order.total_amount ?? order.final_amount ?? order.adjusted_total_price ?? order.total_price ?? 0);

  if (Number.isFinite(direct) && direct > 0) return direct;

  return Number(order.productAmount || 0) + Number(order.shippingFee || 0);
}

function orderSummary(order: LooseLiveOrder) {
  return clean(order.orderSummary) || clean(order.memo) || clean(order.product_name) || clean(order.productName) || "주문내역 없음";
}

function orderRawStatusText(order: LooseLiveOrder) {
  return clean(order.paymentStatus || order.payment_status || order.order_manage_status || order.admin_order_status_v2);
}

function isPaid(order: LooseLiveOrder) {
  const status = orderRawStatusText(order);

  if (/manual_match_needed|입금확인 필요|입금매칭 필요|수동확인|unpaid|미입금|입금대기|결제대기|card_unpaid|카드 미결제/i.test(status)) {
    return false;
  }

  return /paid|입금확인|자동입금확인|수동입금확인|카드결제완료|결제완료/i.test(status);
}

function isManualNeeded(order: LooseLiveOrder) {
  const status = orderRawStatusText(order);
  return /manual_match_needed|입금확인 필요|입금매칭 필요|수동확인/i.test(status);
}

function isUnpaid(order: LooseLiveOrder) {
  const status = orderRawStatusText(order);
  return /unpaid|미입금|입금대기|결제대기|카드 미결제|card_unpaid/i.test(status) || isManualNeeded(order);
}

function isBlockedOrder(order: LooseLiveOrder) {
  return Boolean(
    order.is_blocked ||
      order.blocked ||
      order.customer_blocked ||
      clean(order.block_reason) ||
      clean(order.customer_block_reason)
  );
}

function blockReason(order: LooseLiveOrder) {
  return clean(order.block_reason) || clean(order.customer_block_reason);
}

function orderKakaoId(order: LooseLiveOrder) {
  return readFirst(order, ["kakao_id", "kakaoId"]);
}

// [2026-08-29] 같은 사람이 여러 명으로 갈라지던 문제 수정.
//   전화번호만 보던 것을 "카카오ID 또는 전화번호로 이어지면 한 사람"으로 바꾼다.
//   resolve 는 lib/customerIdentity 의 합치기 전용 식별자(쪼개지 않음).
function buildCustomerKey(order: LooseLiveOrder, resolve: (ref: CustomerIdentityRef) => string) {
  const identity = resolve({ kakaoId: orderKakaoId(order), phone: orderPhone(order) });
  if (identity) return identity;

  const nickname = orderNickname(order);
  const name = orderName(order);

  return `name:${nickname}:${name}`;
}

function customerProfileFullAddress(profile: CustomerProfile) {
  return [clean(profile.zipcode), clean(profile.address), clean(profile.detail_address)].filter(Boolean).join(" ").trim();
}

function customerProfileKey(profile: CustomerProfile, resolve: (ref: CustomerIdentityRef) => string) {
  // 주문 쪽과 반드시 같은 규칙을 써야 프로필이 엉뚱한 행으로 떨어지지 않는다.
  const identity = resolve({ kakaoId: profile.kakao_id, phone: profile.customer_phone });
  if (identity) return identity;

  return `profile:${clean(profile.id) || clean(profile.customer_name) || clean(profile.youtube_nickname) || "unknown"}`;
}



function CustomerDetailDrawer({
  customer,
  profile,
  page,
  setPage,
  onClose,
  onBlockAction,
  onEditBlockReason,
  blockedAt,
  blockSaving,
  blockStatus,
  onSaved,
}: {
  customer: CustomerSummary | null;
  profile?: CustomerProfile | null;
  page: number;
  setPage: (value: number) => void;
  onClose: () => void;
  onBlockAction: (customer: CustomerSummary) => void | Promise<void>;
  onEditBlockReason?: (customer: CustomerSummary) => void;
  blockedAt?: string;
  blockSaving: boolean;
  blockStatus: "loading" | "ready" | "error";
  onSaved?: (patch: Partial<CustomerProfile>) => void;
}) {
  const [avatarZoom, setAvatarZoom] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // [2026-09-09] 위 3칸(누적 주문·누적 결제·미입금)에 쓸 «전 기간» 집계.
  //   아래 CustomerFullOrderHistory 가 DB를 전 기간 조회한 결과를 그대로 받아 쓴다. null = 아직 불러오는 중.
  const [fullStats, setFullStats] = useState<CustomerFullOrderStats | null>(null);
  const [historyState,setHistoryState]=useState<'loading'|'ready'|'error'>('loading');
  const [historyRefreshKey,setHistoryRefreshKey]=useState(0);
  const [detailTab,setDetailTab]=useState<'overview'|'orders'|'points'|'activity'>('overview');
  useEffect(()=>{setDetailTab('overview');setFullStats(null);},[customer?.key]);
  const [editSaving, setEditSaving] = useState(false);
  // [2026-09-05 사장님 요청 · 카카오 원본] 로그인 때 카카오가 준 진짜 이름/번호(customers.kakao_account_* / kakao_shipping_*).
  //   손님이 우리 화면에서 바꿔도 여기서 원본 확인. 별도 조회 — 칸이 아직 없으면(SQL 전) 조용히 숨김.
  const [kakaoRaw, setKakaoRaw] = useState<{ accountName: string; accountPhone: string; shippingName: string; shippingPhone: string; syncedAt: string } | null>(null);
  useEffect(() => {
    let alive = true;
    setKakaoRaw(null);
    const id = profile?.id;
    if (id === null || id === undefined || id === "") return;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("customers")
          .select("kakao_account_name, kakao_account_phone, kakao_shipping_name, kakao_shipping_phone, kakao_raw_synced_at")
          .eq("id", id)
          .limit(1);
        if (!alive || error) return;
        const r = (data?.[0] || {}) as Record<string, unknown>;
        const next = {
          accountName: clean(r.kakao_account_name),
          accountPhone: clean(r.kakao_account_phone),
          shippingName: clean(r.kakao_shipping_name),
          shippingPhone: clean(r.kakao_shipping_phone),
          syncedAt: clean(r.kakao_raw_synced_at),
        };
        if (next.accountName || next.accountPhone || next.shippingName || next.shippingPhone) setKakaoRaw(next);
      } catch { /* 칸 없음/조회 실패 → 표시 안 함 */ }
    })();
    return () => { alive = false; };
  }, [profile?.id]);
  const [fNick, setFNick] = useState("");
  const [fName, setFName] = useState("");
  const [fZip, setFZip] = useState("");
  const [fAddr, setFAddr] = useState("");
  const [fDetail, setFDetail] = useState("");
  // [2026-08-30 사장님 지시] 전화번호를 화면에서 바꿀 수 있게 한다.
  //   예전엔 식별키라 잠가놔서 사장님이 매번 SQL 을 돌려야 했다.
  //   번호는 포인트·합배송·입금매칭의 기준이라 전용 API 로만 처리한다.
  const [phoneEditOpen, setPhoneEditOpen] = useState(false);
  const [fNewPhone, setFNewPhone] = useState("");
  // [2026-12-18] 기본 배송지의 받는 분 이름·연락처(손님 주문서 「받는 분」에 들어가는 값)
  const [fShipName, setFShipName] = useState("");
  const [fShipPhone, setFShipPhone] = useState("");
  const [fUnifyOrders, setFUnifyOrders] = useState(true);
  const [phoneSaving, setPhoneSaving] = useState(false);
  // [2026-08-30 사장님 요청] 사이트 안 쪽지 보내기 (카톡·웹푸시 제약 없이 접속만 하면 보인다)
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [noteSending, setNoteSending] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(Date.now());
  const backdropDownRef = useRef(false);
  const activeDetailRef = useRef(true);
  useEffect(() => {
    activeDetailRef.current = true;
    return () => { activeDetailRef.current = false; };
  }, []);
  useAdminModalFocus(detailRef, onClose, !!customer);
  useAdminModalFocus(avatarRef, () => setAvatarZoom(false), avatarZoom);

  if (!customer) return null;

  const defaultShipping = Array.isArray(profile?.shipping_addresses)
    ? (profile!.shipping_addresses.find((a: any) => a?.isDefault) ?? profile!.shipping_addresses[0] ?? null)
    : null;

  const openEdit = () => {
    setFNick(clean(profile?.youtube_nickname) || (customer.nickname === "닉네임 미입력" ? "" : customer.nickname));
    setFName(clean(profile?.customer_name) || (customer.name === "이름 없음" ? "" : customer.name));
    setFZip(clean((defaultShipping as any)?.zipcode) || clean(profile?.zipcode));
    setFAddr(clean((defaultShipping as any)?.address) || clean(profile?.address));
    setFDetail(clean((defaultShipping as any)?.detailAddress) || clean(profile?.detail_address));
    setFShipName(clean((defaultShipping as any)?.name));
    setFShipPhone(formatPhone(clean((defaultShipping as any)?.phone)) || clean((defaultShipping as any)?.phone));
    setFNewPhone("");
    setFUnifyOrders(true);
    setPhoneEditOpen(false);
    setEditOpen(true);
  };

  // 쪽지 보내기 — 손님이 사이트에 들어오면 팝업으로 뜨고, 놓쳐도 쪽지함에 남는다.
  const sendCustomerNote = async () => {
    const targetPhone = digitsOnly(customer?.phone || profile?.customer_phone || "");
    const msg = clean(noteText);
    if (!targetPhone) { showAdminToast("이 손님 전화번호를 찾지 못했습니다.", "warning"); return; }
    if (!msg) { showAdminToast("보낼 내용을 적어주세요.", "warning"); return; }

    setNoteSending(true);
    try {
      const res = await fetch("/api/admin-live/customer-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ phone: targetPhone, message: msg, hours: 12 }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) throw new Error(j?.message || `요청 실패(${res.status})`);
      showAdminToast("쪽지를 보냈습니다. 손님이 사이트에 들어오면 바로 뜹니다.", "success");
      setNoteText("");
      setNoteOpen(false);
    } catch (e) {
      showAdminToast("쪽지 발송 실패\n\n" + (e instanceof Error ? e.message : String(e)), "error");
    } finally {
      setNoteSending(false);
    }
  };

  // 전화번호 변경 — 서버 API 가 중복 검사 · 회원 변경 · 주문 통일을 한 번에 처리한다.
  const savePhoneChange = async () => {
    const currentPhone = digitsOnly(customer?.phone || profile?.customer_phone || "");
    const nextPhone = digitsOnly(fNewPhone);

    if (!currentPhone) { showAdminToast("지금 번호를 찾지 못했습니다.", "warning"); return; }
    if (!nextPhone) { showAdminToast("새 전화번호를 입력해주세요.", "warning"); return; }
    if (nextPhone.length < 9 || nextPhone.length > 11) { showAdminToast("전화번호는 숫자 9~11자리여야 합니다.", "warning"); return; }
    if (nextPhone === currentPhone) { showAdminToast("지금 번호와 같습니다.", "warning"); return; }

    // [2026-08-30 사장님 지시] "난독증 환자도 이해되게" — 짧은 말로.
    const ok = await showAdminConfirm(
      [
        "이 손님 전화번호를 바꿉니다.",
        "",
        `${formatPhone(currentPhone)}   →   ${formatPhone(nextPhone)}`,
        "",
        fUnifyOrders
          ? "지난 주문도 새 번호로 같이 바뀝니다."
          : "지난 주문은 옛 번호 그대로 둡니다.\n(택배비가 다시 붙을 수 있어요)",
        "포인트도 새 번호로 따라옵니다.",
      ].join("\n"),
      { title: "전화번호 바꾸기", confirmText: "바꾸기" },
    );
    if (!ok) return;

    setPhoneSaving(true);
    try {
      const res = await fetch("/api/admin-live/customer-phone-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ currentPhone, newPhone: nextPhone, unifyOrders: fUnifyOrders }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j?.ok) throw new Error(j?.message || `요청 실패(${res.status})`);

      showAdminToast(
        `전화번호를 ${formatPhone(nextPhone)} 로 바꿨습니다.` +
          (j.ordersUpdated ? ` (주문 ${j.ordersUpdated}건 통일)` : "") +
          (j.warning ? `\n\n${j.warning}` : ""),
        j.warning ? "warning" : "success",
      );
      setPhoneEditOpen(false);
      setEditOpen(false);
      onSaved?.({ customer_phone: nextPhone });
      if (activeDetailRef.current) onClose();
    } catch (e) {
      showAdminToast("전화번호 변경 실패\n\n" + (e instanceof Error ? e.message : String(e)), "error");
    } finally {
      setPhoneSaving(false);
    }
  };

  // 카카오(다음) 우편번호 검색 — LiveOrderDetailDrawer/order page와 동일 방식. 주소·우편번호를 채운다(상세주소는 직접 입력).
  const loadDaumPostcodeScript = () =>
    new Promise<void>((resolve, reject) => {
      if (typeof window === "undefined") return reject();
      if ((window as any).daum?.Postcode) return resolve();
      const existing = document.querySelector<HTMLScriptElement>("script[data-daum-postcode='true']");
      if (existing) {
        existing.addEventListener("load", () => resolve());
        existing.addEventListener("error", reject);
        return;
      }
      const script = document.createElement("script");
      script.src = "https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
      script.async = true;
      script.dataset.daumPostcode = "true";
      script.onload = () => resolve();
      script.onerror = reject;
      document.body.appendChild(script);
    });

  const searchEditAddress = async () => {
    try {
      await loadDaumPostcodeScript();
      if (!(window as any).daum?.Postcode) {
        showAdminToast("주소검색을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.", "warning");
        return;
      }
      new (window as any).daum.Postcode({
        oncomplete: (data: any) => {
          setFAddr(data.roadAddress || data.jibunAddress || "");
          setFZip(data.zonecode || "");
        },
      }).open();
    } catch {
      showAdminToast("주소검색을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.", "warning");
    }
  };

  const saveEdit = async () => {
    const phoneDigits = String(customer.phone || "").replace(/[^0-9]/g, "");
    if (!phoneDigits) { showAdminToast("전화번호가 없어 수정할 수 없습니다.", "error"); return; }
    if (!clean(fNick)) { showAdminToast("닉네임은 비울 수 없습니다(식별이 안 됩니다).", "warning"); return; }
    const ok = await showAdminConfirm(
      [
        "이 회원의 정보를 수정할까요?",
        "",
        `닉네임: ${clean(fNick)}`,
        `이름: ${clean(fName)}`,
        `주소: ${[clean(fZip) ? `(${clean(fZip)})` : "", clean(fAddr), clean(fDetail)].filter(Boolean).join(" ") || "(변경 없음)"}`,
        ...(defaultShipping ? [`받는 분: ${clean(fShipName) || "(변경 없음)"} · ${clean(fShipPhone) || "(변경 없음)"}`] : []),
        "",
        "※ 닉네임/이름은 이 회원의 주문서 표시에도 반영됩니다.",
        "※ 미입금 주문은 입금 자동매칭 기준(입금자명)도 새 닉네임으로 바뀝니다.",
        "전화번호는 [번호 변경]에서 바꿉니다.",
      ].join("\n")
    );
    if (!ok) return;
    setEditSaving(true);
    try {
      const res = await fetch("/api/admin-live/customer-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phoneDigits,
          youtube_nickname: clean(fNick),
          customer_name: clean(fName),
          zipcode: clean(fZip),
          address: clean(fAddr),
          detail_address: clean(fDetail),
          ...(defaultShipping ? { ship_name: clean(fShipName), ship_phone: clean(fShipPhone) } : {}),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!j?.ok) throw new Error(j?.message || "수정 실패");
      showAdminToast(`회원 정보를 수정했습니다.${j.ordersUpdated ? ` (주문서 ${j.ordersUpdated}건 반영)` : ""} 다시 열면 새 값으로 보여요.`, "success");
      setEditOpen(false);
      onSaved?.({
        youtube_nickname: clean(fNick),
        customer_name: clean(fName),
        zipcode: clean(fZip),
        address: clean(fAddr),
        detail_address: clean(fDetail),
      });
      // 드로어의 customer(CustomerSummary)는 별도 state라 즉시 갱신이 어려움 → 저장 후 닫아 stale 표시 방지.
      //   목록은 onSaved의 reloadTick으로 새로고침되고, 다시 열면 새 값으로 보인다.
      if (activeDetailRef.current) onClose();
    } catch (e) {
      showAdminToast("수정 실패\n\n" + (e instanceof Error ? e.message : String(e)), "error");
    } finally {
      setEditSaving(false);
    }
  };

  const avatarChar = (customer.nickname || customer.name || "?").trim().charAt(0) || "?";

  return (
    <div
      onMouseDown={(event) => { backdropDownRef.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (event.target === event.currentTarget && backdropDownRef.current && Date.now() - openedAtRef.current > 600) onClose();
        backdropDownRef.current = false;
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
    >
      {avatarZoom && clean(profile?.kakao_profile_image) ? (
        <div ref={avatarRef} onClick={event => { if (event.target === event.currentTarget) setAvatarZoom(false); }} role="dialog" aria-modal="true" aria-label="프로필 사진" tabIndex={-1} className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-black/80 p-4">
          <img src={clean(profile?.kakao_profile_image)} alt={customer.nickname || customer.name || "프로필"} className="max-h-[75dvh] max-w-full rounded-xl object-contain" />
          <button type="button" onClick={() => setAvatarZoom(false)} className="min-h-11 rounded-lg border border-white px-4 text-sm text-white">사진 닫기</button>
        </div>
      ) : null}
      <div ref={detailRef} data-member-detail role="dialog" aria-modal="true" aria-label="회원 상세" tabIndex={-1}
        style={{ outline: "none" }}
        className="flex h-dvh w-full max-w-[720px] min-w-0 flex-col overflow-hidden border-l border-line bg-surface text-ink shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
        <header className="flex min-h-11 shrink-0 items-center gap-2 border-b border-line px-4 pt-[env(safe-area-inset-top)] sm:py-2">
          <h2 className="text-base font-bold">회원 상세</h2>
          <button type="button" onClick={() => { setDetailTab("overview"); if (editOpen) setEditOpen(false); else openEdit(); }}
            className="ml-auto min-h-11 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-surface-2 sm:min-h-9">{editOpen ? "취소" : "정보 수정"}</button>
          <button type="button" aria-label="회원 상세 닫기" title="닫기" onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-2">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </header>

        <div data-member-detail-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(16px,env(safe-area-inset-bottom))] [overflow-wrap:anywhere]">
          <div className="mb-4 flex items-start gap-3">
            {clean(profile?.kakao_profile_image) ? (
              <button type="button" aria-label="프로필 사진 확대" onClick={() => setAvatarZoom(true)} className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-surface-2">
                <img src={clean(profile?.kakao_profile_image)} alt="" className="h-full w-full object-cover" />
              </button>
            ) : (
              <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xl font-bold text-ink-soft">{avatarChar}</span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 break-words text-base font-bold">{customer.nickname}</h3>
                {customer.blocked ? <span className="rounded-lg bg-danger-bg px-2 py-1 text-xs font-semibold text-danger-tx">차단</span> : null}
                {blockStatus !== "ready" ? <span className="rounded-lg bg-surface-2 px-2 py-1 text-xs text-ink-mute">{blockStatus === "loading" ? "차단 확인 중" : "차단 확인 필요"}</span> : null}
                {profile?.live_alert_optin ? <span title={profile.live_alert_optin_at ? `신청일 ${new Date(profile.live_alert_optin_at).toLocaleDateString("ko-KR")}` : "방송알림 신청"} className="rounded-lg bg-surface-2 px-2 py-1 text-xs font-semibold text-ink-soft">방송알림</span> : null}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-ink-soft">
                <span>{customer.name || "이름 없음"}</span>
                <span aria-hidden="true">·</span>
                {customer.phone ? <a href={`tel:${digitsOnly(customer.phone)}`} className="inline-flex min-h-11 items-center tabular-nums sm:min-h-0">{formatPhone(customer.phone)}</a> : <span>전화번호 없음</span>}
              </div>
              <p className="mt-1 text-xs tabular-nums text-ink-mute">최근 로그인 {profile?.last_login_at ? formatOrderDateTime(profile.last_login_at) : "기록 없음"}</p>
            </div>
          </div>

          {/* All three values come from the same successful full-history read. */}
          <dl className="mb-4 grid grid-cols-[1fr_1.6fr_1fr] divide-x divide-line rounded-xl bg-surface-2 py-3 text-right tabular-nums">
            <div className="min-w-0 px-3">
              <dt className="text-xs text-ink-mute">누적 주문</dt>
              <dd className="mt-1 break-words text-base font-bold sm:text-xl">{fullStats ? `${fullStats.all.toLocaleString("ko-KR")}건` : historyState === "error" ? "—" : "…"}</dd>
            </div>
            <div className="min-w-0 px-3">
              <dt className="text-xs text-ink-mute">누적 결제</dt>
              <dd className="mt-1 break-words text-base font-bold sm:text-xl">{fullStats ? money(fullStats.paidAmount) : historyState === "error" ? "—" : "…"}</dd>
            </div>
            <div className="min-w-0 px-3">
              <dt className="text-xs text-ink-mute">미입금</dt>
              <dd className={`mt-1 break-words text-base font-bold sm:text-xl ${fullStats && fullStats.unpaid > 0 ? "text-warn-tx" : "text-ink"}`}>{fullStats ? `${fullStats.unpaid.toLocaleString("ko-KR")}건` : historyState === "error" ? "—" : "…"}</dd>
            </div>
          </dl>

          {historyState === 'error' && detailTab !== 'orders' ? <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-danger-tx">
            <span>주문 실적을 불러오지 못했습니다.</span>
            <button type="button" onClick={() => setHistoryRefreshKey(value => value + 1)} className="min-h-11 rounded-lg border border-line px-3 text-ink">다시 조회</button>
          </div> : null}
          <div role="tablist" aria-label="회원 상세 메뉴" className="sticky top-0 z-20 -mx-4 mb-4 flex gap-2 border-b border-line bg-surface px-4">
            {([["overview", "기본 정보"], ["orders", "주문 이력"], ["points", "포인트"], ["activity", "접속·변경 기록"]] as const).map(([value, label]) =>
              <button key={value} role="tab" aria-selected={detailTab === value} type="button" onClick={() => setDetailTab(value)}
                className={`min-h-11 min-w-0 flex-1 border-b-2 px-1 text-[13px] font-semibold ${detailTab === value ? 'border-ink text-ink' : 'border-transparent text-ink-soft hover:text-ink'}`}>{label}</button>)}
          </div>

          {detailTab === "overview" && !editOpen ? <dl className="mb-4 grid grid-cols-[80px_minmax(0,1fr)] gap-x-3 gap-y-3 border-b border-line pb-4 text-[13px]">
            <dt className="text-ink-mute">카카오</dt><dd className="break-words">{profile?.kakao_nickname || "닉네임 기록 없음"}</dd>
            <dt className="text-ink-mute">마지막 주문</dt><dd className="tabular-nums">{fullStats ? fullStats.latestOrderAt ? formatOrderDateTime(fullStats.latestOrderAt) : "없음" : historyState === "error" ? "조회 실패" : "…"}</dd>
            <dt className="text-ink-mute">기본 주소</dt><dd className="break-words">{customer.address || "주소 없음"}</dd>
          </dl> : null}
          {/* [2026-12-03] 손님 메모(관리자만) — 이 손님 주문서 줄에 「메모」 배지로 다시 보인다 */}
          {detailTab === "overview" && !editOpen ? (
            <AdminMemoBox kakaoId={clean(profile?.kakao_id) || clean(customer.kakaoId)} phone={clean(customer.phone)} nickname={clean(customer.nickname)} />
          ) : null}
          {/* [2026-09-26] 차단 회원일 때만 — 차단 정보 상자(기존 BlockedCardBody 재사용). 새 차단/해제 로직 없음. */}
          {detailTab === "overview" && !editOpen && customer.blocked ? (() => {
            const parts = parseBlockReason(customer.blockReason);
            return (
              <div className="mb-3 overflow-hidden rounded-xl border border-rose-line bg-danger-bg/40">
                <div className="flex items-center justify-between gap-2 px-4 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[var(--color-danger-tx)] px-2 py-0.5 text-[11px] font-black text-white">차단{parts.label ? ` · ${parts.label}` : ""}</span>
                    {parts.items.length > 0 ? <span className="text-[12px] font-black text-danger-tx">품목 {parts.items.length}개</span> : null}
                  </div>
                  <span className="shrink-0 text-[12px] font-black text-ink-mute">{clean(blockedAt) ? formatOrderDateTime(blockedAt) : ""}</span>
                </div>
                <BlockedCardBody parts={parts} address="">
                  <button
                    type="button"
                    onClick={() => onEditBlockReason?.(customer)}
                    disabled={blockSaving || blockStatus !== "ready"}
                    className="min-h-11 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50 sm:min-h-9"
                  >
                    사유 수정
                  </button>
                  <button
                    type="button"
                    disabled={blockSaving || blockStatus !== "ready"}
                    onClick={() => onBlockAction(customer)}
                    className="min-h-11 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink-soft hover:bg-surface-2 disabled:opacity-50 sm:min-h-9"
                  >
                    {blockSaving ? "처리 중…" : CUSTOMER_TERMS.unblock}
                  </button>
                </BlockedCardBody>
              </div>
            );
          })() : null}

          {/* 정보 수정 폼 (닉네임/이름/주소 교정 + [📞 번호 변경] 전용 블록) */}
          {detailTab === "overview" && editOpen ? (
            <div className="mb-4">
              <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink)", marginBottom: "8px" }}>회원 정보 수정 <span style={{ fontWeight: 700, color: "var(--color-ink-mute)" }}>(기본배송지 기준)</span></div>
              {([
                { label: "닉네임(유튜브 핸들명)", val: fNick, set: setFNick, ph: "예: @rur8249" },
                { label: "이름", val: fName, set: setFName, ph: "주문자 이름" },
              ] as const).map((f) => (
                <label key={f.label} style={{ display: "block", marginBottom: "8px" }}>
                  <span style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "var(--color-ink-soft)", marginBottom: "4px" }}>{f.label}</span>
                  <input value={f.val} onChange={(e) => f.set(e.target.value)} placeholder={f.ph}
                    style={{ width: "100%", height: "44px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", padding: "0 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)" }} />
                </label>
              ))}

              {/* 주소: 우편번호 검색으로 채움(읽기전용) + 상세주소 직접 입력 */}
              <div style={{ marginBottom: "8px" }}>
                <span style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "var(--color-ink-soft)", marginBottom: "4px" }}>주소 (기본배송지)</span>
                <div style={{ display: "flex", gap: "8px", marginBottom: "8px" }}>
                  <input aria-label="우편번호" value={fZip} readOnly placeholder="우편번호"
                    style={{ width: "112px", height: "44px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface-2)", padding: "0 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)" }} />
                  <button type="button" onClick={searchEditAddress}
                    style={{ flex: 1, height: "44px", borderRadius: "8px", border: "none", background: "var(--color-surface)", color: "var(--color-ink)", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>주소 검색</button>
                </div>
                <input aria-label="기본 주소" value={fAddr} readOnly placeholder="주소 검색을 눌러 선택하세요"
                  style={{ width: "100%", height: "44px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface-2)", padding: "0 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)", marginBottom: "8px" }} />
                <input aria-label="상세 주소" value={fDetail} onChange={(e) => setFDetail(e.target.value)} placeholder="상세주소 (동/호수 등 직접 입력)"
                  style={{ width: "100%", height: "44px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", padding: "0 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)" }} />
              </div>

              {/* [2026-12-18] 받는 분(기본 배송지) — 손님 주문서 「받는 분」에 들어가는 이름·연락처 */}
              {defaultShipping ? (
                <div style={{ marginBottom: "8px" }}>
                  <span style={{ display: "block", fontSize: "12px", fontWeight: 700, color: "var(--color-ink-soft)", marginBottom: "4px" }}>받는 분 (기본 배송지) · 다음 주문부터 적용</span>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <input aria-label="받는 분 이름" value={fShipName} onChange={(e) => setFShipName(e.target.value)} placeholder="받는 분 이름"
                      style={{ flex: 1, minWidth: 0, height: "44px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", padding: "0 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)" }} />
                    <input aria-label="받는 분 연락처" value={fShipPhone} onChange={(e) => setFShipPhone(e.target.value)} inputMode="numeric" placeholder="받는 분 연락처"
                      style={{ flex: 1, minWidth: 0, height: "44px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", padding: "0 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)" }} />
                  </div>
                </div>
              ) : null}

              {/* [2026-08-30] 전화번호 변경 — 식별키라 전용 API 로만 처리한다.
                  손님이 번호를 잘못 넣은 경우가 실제로 반복돼서(루루짱929, 히무0) 화면에서 바로 고치게 한다. */}
              <div className="my-4 border-t border-line pt-3">
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink-soft)" }}>전화번호</span>
                  <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--color-ink)" }}>{formatPhone(customer.phone) || "-"}</span>
                  <button
                    type="button"
                    onClick={() => { setPhoneEditOpen((v) => !v); setNoteOpen(false); setFNewPhone(""); }}
                    style={{ marginLeft: "auto", height: "44px", padding: "0 12px", borderRadius: "8px", border: "1px solid var(--color-rose-line)", background: phoneEditOpen ? "var(--color-surface-2)" : "var(--color-rose-soft)", color: "var(--color-rose-deep)", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
                  >{phoneEditOpen ? "취소" : "번호 변경"}</button>
                </div>

                {phoneEditOpen ? (
                  <div style={{ marginTop: "8px" }}>
                    <input
                      aria-label="새 전화번호"
                      value={fNewPhone}
                      onChange={(e) => setFNewPhone(e.target.value)}
                      inputMode="numeric"
                      placeholder="새 전화번호 (숫자만, 예: 01000000000)"
                      style={{ width: "100%", height: "44px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", padding: "0 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)", boxSizing: "border-box" }}
                    />
                    <label style={{ display: "flex", minHeight: "44px", alignItems: "center", gap: "8px", margin: "8px 0", cursor: "pointer", userSelect: "none" }}>
                      <input
                        type="checkbox"
                        checked={fUnifyOrders}
                        onChange={(e) => setFUnifyOrders(e.target.checked)}
                        style={{ width: "16px", height: "16px", accentColor: "var(--color-rose-deep)", cursor: "pointer" }}
                      />
                      <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink)" }}>지난 주문도 같이 바꾸기 <b style={{ color: "var(--color-rose-deep)" }}>(권장)</b></span>
                    </label>
                    <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)", lineHeight: 1.8, marginBottom: "8px" }}>
                      포인트가 따라가며, 다른 회원의 번호는 사용할 수 없습니다.
                    </div>
                    <button
                      type="button"
                      onClick={savePhoneChange}
                      disabled={phoneSaving}
                      style={{ width: "100%", height: "44px", borderRadius: "8px", border: "none", background: "var(--color-rose-deep)", color: "#fff", fontSize: "14px", fontWeight: 600, cursor: phoneSaving ? "not-allowed" : "pointer", opacity: phoneSaving ? 0.6 : 1 }}
                    >{phoneSaving ? "변경 중…" : "전화번호 변경"}</button>
                  </div>
                ) : null}
              </div>

              {/* 쪽지 보내기 — 사이트 안 알림. 접속만 하면 카톡 인앱브라우저·아이폰 모두 보인다. */}
              <div className="my-4 border-t border-line pt-3">
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink-soft)" }}>쪽지 보내기</span>
                  <button
                    type="button"
                    onClick={() => { setNoteOpen((v) => !v); setPhoneEditOpen(false); setNoteText(""); }}
                    style={{ marginLeft: "auto", height: "44px", padding: "0 12px", borderRadius: "8px", border: "1px solid var(--color-line)", background: noteOpen ? "var(--color-surface-2)" : "var(--color-surface)", color: "var(--color-ink-soft)", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}
                  >{noteOpen ? "취소" : "쓰기"}</button>
                </div>
                {noteOpen ? (
                  <div style={{ marginTop: "8px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                      {NOTE_PRESETS.map((pre) => (
                        <button
                          key={pre.label}
                          type="button"
                          onClick={() => setNoteText(pre.text)}
                          title={pre.text}
                          style={{ minHeight: "44px", border: "1px solid var(--color-line)", borderRadius: "999px", background: "var(--color-rose-soft)", color: "var(--color-rose-deep)", padding: "4px 8px", fontSize: "12px", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
                        >{pre.label}</button>
                      ))}
                    </div>
                    <textarea
                      aria-label="쪽지 내용"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="예) 주문서 제출만 하시면 됩니다"
                      rows={3}
                      style={{ width: "100%", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", padding: "8px 12px", fontSize: "16px", fontWeight: 700, color: "var(--color-ink)", boxSizing: "border-box", resize: "none", lineHeight: 1.6 }}
                    />
                    <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)", lineHeight: 1.7, margin: "6px 0 8px" }}>
                      접속 시 표시되고 쪽지함에 12시간 보관됩니다.
                    </div>
                    <button
                      type="button"
                      onClick={sendCustomerNote}
                      disabled={noteSending || !clean(noteText)}
                      style={{ width: "100%", height: "44px", borderRadius: "8px", border: "none", background: "var(--color-rose-deep)", color: "#fff", fontSize: "14px", fontWeight: 600, cursor: noteSending ? "not-allowed" : "pointer", opacity: noteSending || !clean(noteText) ? 0.5 : 1 }}
                    >{noteSending ? "보내는 중…" : "쪽지 보내기"}</button>
                  </div>
                ) : null}
              </div>

              <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-warn-tx)", lineHeight: 1.6, margin: "4px 0 8px" }}>
                닉네임·이름은 주문서에도 반영됩니다. 변경 범위는 저장 전 확인하세요.
              </div>
            </div>
          ) : null}

          {/* 등록 배송지 (고객이 등록한 customers.shipping_addresses 배열 — 읽기 전용) */}
          {detailTab === "overview" && Array.isArray(profile?.shipping_addresses) && profile.shipping_addresses.length > 0 ? (
            <div style={{ marginBottom: "12px" }}>
              <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink)", marginBottom: "8px" }}>등록 배송지 ({profile.shipping_addresses.length}건)</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {[...profile.shipping_addresses]
                  .sort((a, b) => (b?.isDefault ? 1 : 0) - (a?.isDefault ? 1 : 0))
                  .map((addr, index) => {
                    const fullAddr = [
                      clean(addr?.zipcode) ? `(${clean(addr?.zipcode)})` : "",
                      clean(addr?.address),
                      clean(addr?.detailAddress),
                    ].filter(Boolean).join(" ");
                    return (
                      <div key={`${clean(addr?.name)}-${index}`} className="border-b border-line py-3">
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink)" }}>{clean(addr?.name) || "이름 없음"}</span>
                          {clean(addr?.phone) ? <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>{formatPhone(clean(addr?.phone))}</span> : null}
                          {addr?.isDefault ? <span style={{ marginLeft: "auto", fontSize: "12px", fontWeight: 600, color: "#fff", background: "var(--color-rose-deep)", borderRadius: "8px", padding: "2px 8px" }}>기본</span> : null}
                        </div>
                        <div style={{ fontSize: "12px", color: "var(--color-ink-soft)" }}>{fullAddr || "주소 없음"}</div>
                      </div>
                    );
                  })}
              </div>
            </div>
          ) : null}

          {detailTab === "overview" && !editOpen && !customer.blocked ? (
            <section aria-label="회원 관리" className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <div>
                <h3 className="text-sm font-semibold text-ink">회원 관리</h3>
                <p className="mt-1 text-xs text-ink-mute">{blockStatus === "ready" ? "정상 회원" : blockStatus === "loading" ? "차단 상태 확인 중" : "차단 상태 확인 필요"}</p>
              </div>
              <button type="button" onClick={() => onBlockAction(customer)} disabled={blockSaving || blockStatus !== "ready"}
                className="min-h-11 rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-danger-tx hover:bg-surface-2 disabled:opacity-50 sm:min-h-9">
                {blockSaving ? "처리 중…" : CUSTOMER_TERMS.block}
              </button>
              <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <p className="text-xs text-ink-mute">손님이 «카톡 바꿨어요» 하면 예전 계정 번호로 합쳐요.</p>
                <LinkOldAccountBox kakaoId={clean(profile?.kakao_id) || clean(customer.kakaoId)} label={clean(customer.nickname)} onMerged={() => setHistoryRefreshKey((k) => k + 1)} />
              </div>
            </section>
          ) : null}

          {/* 주문 이력 — [2026-09-05] 전 기간 DB 직접 조회(카카오ID 우선, 전화 폴백) + 정렬/필터/주문서 펼치기 */}
          <div className={detailTab === "orders" ? "" : "hidden"}>
            <CustomerFullOrderHistory
              kakaoId={clean(profile?.kakao_id) || clean(customer.kakaoId)}
              phone={customer.phone}
              onStats={setFullStats}
              onLoadState={setHistoryState}
              refreshKey={historyRefreshKey}
            />
          </div>

          {/* 포인트 (기존 패널 유지 — 보유포인트 표시 + 🪙 지급) */}
          {detailTab === "points" ? (
            <div style={{ marginTop: "12px" }}>
              <AdminLiveCustomerPointPanel customer={customer} />
            </div>
          ) : null}

          {detailTab === "activity" ? <>
            <dl className="mb-4 grid grid-cols-[80px_minmax(0,1fr)] gap-x-3 gap-y-3 border-b border-line pb-4 text-[13px]">
              <dt className="text-ink-mute">첫 로그인</dt><dd className="tabular-nums">{profile?.first_login_at ? formatOrderDateTime(profile.first_login_at) : "기록 없음"}</dd>
              {kakaoRaw ? <>
                <dt className="text-ink-mute">카카오 원본</dt>
                <dd className="break-words">
                  {[kakaoRaw.accountName, kakaoRaw.accountPhone ? formatPhone(kakaoRaw.accountPhone) : ""].filter(Boolean).join(" · ") || "기록 없음"}
                  {kakaoRaw.accountName && customer.name && kakaoRaw.accountName !== clean(customer.name) ? <span className="ml-2 rounded-lg bg-warn-bg px-2 py-1 text-xs text-warn-tx">이름 다름</span> : null}
                  {kakaoRaw.accountPhone && digitsOnly(customer.phone) && kakaoRaw.accountPhone !== digitsOnly(customer.phone) ? <span className="ml-2 rounded-lg bg-warn-bg px-2 py-1 text-xs text-warn-tx">번호 다름</span> : null}
                </dd>
                {kakaoRaw.shippingName || kakaoRaw.shippingPhone ? <><dt className="text-ink-mute">원본 배송지</dt><dd className="break-words">{[kakaoRaw.shippingName, kakaoRaw.shippingPhone ? formatPhone(kakaoRaw.shippingPhone) : ""].filter(Boolean).join(" · ")}</dd></> : null}
                {kakaoRaw.syncedAt ? <><dt className="text-ink-mute">원본 수신</dt><dd className="tabular-nums">{formatOrderDateTime(kakaoRaw.syncedAt)}</dd></> : null}
              </> : null}
            </dl>
            <MemberAccessHistory kakaoId={clean(profile?.kakao_id) || clean(customer.kakaoId)} />
          </> : null}

          {/* 정보 변경 이력 */}
          {detailTab === "activity" && profile?.customer_history && profile.customer_history.length > 0 ? (
            <div style={{ marginTop: "16px" }}>
              <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink)", marginBottom: "8px" }}>정보 변경 이력</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {[...profile.customer_history]
                  .sort((a, b) => String(b.changed_at).localeCompare(String(a.changed_at)))
                  .map((h, index) => (
                    <div key={`${h.field}-${h.changed_at}-${index}`} className="border-b border-line py-3">
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--color-ink-soft)" }}>{customerHistoryFieldLabel(h.field)}</span>
                        <span style={{ marginLeft: "auto", fontSize: "12px", color: "var(--color-ink-mute)" }}>{formatOrderDateTime(h.changed_at)}</span>
                      </div>
                      <div style={{ fontSize: "12px", color: "var(--color-ink-soft)" }}>
                        <span style={{ color: "var(--color-ink-mute)" }}>{h.old_value || "(없음)"}</span>
                        <span style={{ margin: "0 4px", color: "var(--color-ink-mute)", fontWeight: 600 }}>→</span>
                        <span style={{ color: "var(--color-ink)", fontWeight: 700 }}>{h.new_value || "(없음)"}</span>
                      </div>
                      {h.note ? (
                        <div style={{ marginTop: "4px", fontSize: "12px", fontWeight: 700, color: "var(--color-danger-tx)" }}>{h.note}</div>
                      ) : null}
                    </div>
                  ))}
              </div>
            </div>
          ) : null}

        </div>
        {detailTab === "overview" && editOpen ? (
          <footer className="flex shrink-0 items-center justify-end border-t border-line bg-surface px-4 py-2 pb-[max(8px,env(safe-area-inset-bottom))]">
            <button type="button" onClick={saveEdit} disabled={editSaving} className={`min-h-[52px] w-full rounded-lg px-4 text-sm font-semibold disabled:opacity-50 sm:min-h-11 sm:w-auto ${phoneEditOpen || noteOpen ? "border border-line bg-surface text-ink" : "bg-ink text-surface"}`}>{editSaving ? "저장 중…" : "저장"}</button>
          </footer>
        ) : null}
      </div>
    </div>
  );
}

// [2026-08-30 사장님 요청] "많이 쓰는 멘트는 자동 프리셋"
//   방송 중에 타이핑할 시간이 없다. 눌러서 넣고 필요하면 고쳐 쓴다.
//   ⚠️ 문구만이다. 누르는 순간 나가지 않는다 — 입력창에 채워질 뿐이고 [보내기]를 눌러야 발송된다.

export default function AdminLiveCustomersPanel({ orders, onClose, initialTab = "members", openTabAt = 0, openCustomerRef = null, openCustomerAt = 0, openIssueCount = 0, embedded = false, onTabChange, hideTabBar = false, onLinkPendingCountChange }: Props) {
  // [2026-09-09] «계정 연결 요청» 탭 추가 — 손님이 카톡을 바꿔 회원이 갈라졌을 때 들어오는 요청함
  // [2026-09-26] 교환·환불은 «고객이슈 안»에서 처리(별도 탭 없음). refund 관련 탭/리스너 제거.
  const [custTab, setCustTab] = useState<"members" | "ai-members" | "issues" | "chatlog" | "loyalty" | "link">(initialTab);
  // [2026-09-21] 바깥(고객이슈 알림 띠 등)에서 탭 열기 요청이 오면 실제로 전환하고 그 자리로 스크롤한다.
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openTabAt) return;
    setCustTab(initialTab);
    // 탭이 그려진 뒤에 스크롤 — 안 그러면 옛 위치로 간다
    const timer = window.setTimeout(() => {
      tabBarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [openTabAt, initialTab]);
  // [2026-09-25] 현재 탭을 바깥에 알린다 — 「고객이슈」 탭이면 위쪽 미해결 알림 띠를 숨기려고.
  useEffect(() => { onTabChange?.(custTab); }, [custTab, onTabChange]);
  // [2026-09-11] «계정 잇기» 대기 건수 배지 — 자동 감지가 올린 줄을 사장님이 놓치지 않게 (건수만 1번 조회)
  const [linkPendingCount, setLinkPendingCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      fetch("/api/admin-live/customer-link-requests?count=1", { cache: "no-store" })
        .then((res) => res.json().catch(() => null))
        .then((json) => { if (alive && json?.ok) setLinkPendingCount(Number(json.pendingCount || 0)); })
        .catch(() => {});
    };
    refresh();
    // 합침·아님·되돌림 직후에도 배지가 바로 바뀌게 (패널이 쏘는 이벤트)
    window.addEventListener(LINK_REQUESTS_CHANGED_EVENT, refresh);
    return () => { alive = false; window.removeEventListener(LINK_REQUESTS_CHANGED_EVENT, refresh); };
  }, [custTab]);
  useEffect(() => { onLinkPendingCountChange?.(linkPendingCount); }, [linkPendingCount, onLinkPendingCountChange]);
  const [phoneBlockOpen, setPhoneBlockOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("latest");
  const [page, setPage] = useState(1);
  // [2026-09-25] 현재 페이지 20명만 «묶어서» 조회하는 추가정보(포인트 잔액 · 미해결 이슈 수). 회원별 개별 쿼리 금지 — Nano 부하 최소.
  const [pagePoints, setPagePoints] = useState<Record<string, number>>({});
  const [pageOpenIssues, setPageOpenIssues] = useState<Record<string, number>>({});
  // [2026-09-25] 목록에서 카카오 사진 클릭 시 크게 보기(profile_image_url 640px). 표시 전용.
  const [photoZoom, setPhotoZoom] = useState<string>("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<CustomerProfile | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [blockOverrides, setBlockOverrides] = useState<Record<string, BlockOverride>>({});
  // [2026-09-22] 차단목록 = 접힌 카드. 여러 개를 동시에 펼칠 수 있게 «펼친 것만» 기억한다(NN/g 아코디언 기준).
  const [expandedBlocks, setExpandedBlocks] = useState<string[]>([]);
  const toggleExpandedBlock = (key: string) =>
    setExpandedBlocks((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  const [blockModalTarget, setBlockModalTarget] = useState<BlockModalTarget | null>(null);
  const [blockSaving, setBlockSaving] = useState(false);
  const [blockErrorMessage, setBlockErrorMessage] = useState("");
  const [showBlockedCustomers, setShowBlockedCustomers] = useState(false);
  const [blockedCustomerKeywordDraft, setBlockedCustomerKeywordDraft] = useState("");
  const [blockedCustomerKeyword, setBlockedCustomerKeyword] = useState("");
  const [blockedCustomerPageSize, setBlockedCustomerPageSize] = useState(10);
  const [blockedCustomerPage, setBlockedCustomerPage] = useState(1);
  const blockedListRef = useRef<HTMLDivElement>(null);
  const closeBlockedList = () => {
    setShowBlockedCustomers(false);
    setBlockedCustomerKeywordDraft("");
    setBlockedCustomerKeyword("");
    setBlockedCustomerPage(1);
  };
  useAdminModalFocus(blockedListRef, closeBlockedList, showBlockedCustomers);
  const [directPhoneBlocks, setDirectPhoneBlocks] = useState<DirectPhoneBlock[]>([]);
  const [blockLoadStatus, setBlockLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [customerProfiles, setCustomerProfiles] = useState<CustomerProfile[]>([]);
  const [profileLoadStatus,setProfileLoadStatus]=useState<"loading"|"ready"|"error">("loading");
  const [profileRowsLoaded,setProfileRowsLoaded]=useState<number|null>(null);

  // 주문 있는 고객만 — 기본 OFF(모든 고객 표시: 아직 주문 안 한 가망고객도 보임). 구매자만 보고 싶을 때만 켜는 선택 토글.
  const [buyersOnly, setBuyersOnly] = useState(false);
  // 일괄 포인트지급 — 선택(전화번호 숫자 기준) + 모달
  const [selectedPhones, setSelectedPhones] = useState<Set<string>>(new Set());
  const [reloadTick, setReloadTick] = useState(0); // 회원정보 수정 후 목록 재조회 트리거
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkAmount, setBulkAmount] = useState("");
  const [bulkReasonPreset, setBulkReasonPreset] = useState(BULK_POINT_REASON_PRESETS[0]);
  const [bulkReasonCustom, setBulkReasonCustom] = useState("");
  const [bulkMemo, setBulkMemo] = useState("");
  const [bulkVisible, setBulkVisible] = useState(true);
  const [bulkResult, setBulkResult] = useState<BulkGrantResult | null>(null);
  const { running: bulkRunning, grant: bulkGrant } = useBulkPointGrant();

  useEffect(() => {
    let alive = true;

    const loadDirectPhoneBlocks = async () => {
      setBlockLoadStatus("loading");
      try {
        const response = await fetch("/api/admin-live/customer-block", {
          method: "GET",
          cache: "no-store",
        });

        const payload = await response.json().catch(() => null);

        if (!alive) return;
        if (!response.ok || !payload?.ok || payload.tableReady === false || !Array.isArray(payload.blocks)) throw new Error("차단 조회 실패");

        setDirectPhoneBlocks(
          payload.blocks
            .filter((block: any) => digitsOnly(block?.phone))
            .map((block: any) => ({
              phone: digitsOnly(block.phone),
              reason: clean(block.reason),
              created_at: clean(block.created_at),
              updated_at: clean(block.updated_at),
            }))
        );
        setBlockLoadStatus("ready");
      } catch {
        if (alive) setBlockLoadStatus("error");
      }
    };

    loadDirectPhoneBlocks();

    return () => {
      alive = false;
    };
  }, [reloadTick]);

  useEffect(() => {
    let alive = true;

    const loadCustomerProfiles = async () => {
      setProfileLoadStatus("loading");
      setProfileRowsLoaded(null);
      // [2026-08-12] 회원이 1,000명을 넘으면 옛 회원이 목록·검색에서 통째로 누락되던 문제 수정.
      //   Supabase는 한 번에 최대 1,000행만 돌려주므로 1,000명씩 나눠 전부 받아온다.
      //   표시 전용(SELECT만) — 주문/입금/정산/배송/포인트 로직과 무관.
      const PAGE_SIZE = 1000;
      const collected: CustomerProfile[] = [];
      let complete = false;

      // [2026-11-28] 첫 장에서 전체 줄 수를 받고 나머지 장은 4장씩 동시에(순서·결과 같음). 줄 수를 못 받으면 예전처럼 한 장씩.
      const COLS = "id, youtube_nickname, customer_name, customer_phone, zipcode, address, detail_address, shipping_addresses, is_blocked, block_reason, customer_memo, last_order_at, created_at, kakao_id, kakao_nickname, kakao_profile_image, first_login_at, last_login_at, customer_history, live_alert_optin, live_alert_optin_at";
      const fetchPage = (from: number, withCount: boolean) => supabase
        .from("customers")
        .select(COLS, withCount ? { count: "exact" } : undefined)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + PAGE_SIZE - 1);
      const failLoad = (message: string) => {
        console.warn("[admin-live] customers 테이블 불러오기 실패", message);
        setCustomerProfiles([]);
        setProfileLoadStatus("error");
      };

      const first = await fetchPage(0, true);
      if (!alive) return;
      if (first.error) { failLoad(first.error.message); return; }
      const firstChunk = (first.data || []) as CustomerProfile[];
      collected.push(...firstChunk);
      const total = typeof first.count === "number" ? first.count : null;
      if (firstChunk.length < PAGE_SIZE) {
        complete = true;
      } else if (total !== null) {
        const starts: number[] = [];
        for (let from = PAGE_SIZE; from < Math.min(total, 50000); from += PAGE_SIZE) starts.push(from);
        let failed = false;
        for (let i = 0; i < starts.length && !failed; i += 4) {
          const results = await Promise.all(starts.slice(i, i + 4).map((from) => fetchPage(from, false)));
          if (!alive) return;
          for (const r of results) {
            if (r.error) { failLoad(r.error.message); failed = true; break; }
            collected.push(...((r.data || []) as CustomerProfile[]));
          }
        }
        if (failed) return;
        // 세는 사이 회원이 늘었으면 남은 장을 예전처럼 이어서
        let from = starts.length ? starts[starts.length - 1] + PAGE_SIZE : PAGE_SIZE;
        complete = collected.length < from;
        while (!complete && from < 50000) {
          const r = await fetchPage(from, false);
          if (!alive) return;
          if (r.error) { failLoad(r.error.message); return; }
          const chunk = (r.data || []) as CustomerProfile[];
          collected.push(...chunk);
          if (chunk.length < PAGE_SIZE) complete = true;
          from += PAGE_SIZE;
        }
      } else {
        for (let from = PAGE_SIZE; from < 50000; from += PAGE_SIZE) {
          const r = await fetchPage(from, false);
          if (!alive) return;
          if (r.error) { failLoad(r.error.message); return; }
          const chunk = (r.data || []) as CustomerProfile[];
          collected.push(...chunk);
          if (chunk.length < PAGE_SIZE) { complete = true; break; }
        }
      }
      // 같은 회원이 두 장에 걸쳐 들어오면(세는 사이 새 회원) 한 번만
      const seenIds = new Set<string>();
      for (let i = collected.length - 1; i >= 0; i -= 1) {
        const key = String(collected[i].id);
        if (seenIds.has(key)) collected.splice(i, 1); else seenIds.add(key);
      }

      if (!alive) return;
      if (!complete) { setProfileLoadStatus("error"); return; }

      setProfileRowsLoaded(collected.length);
      setCustomerProfiles(collected.filter((profile) => digitsOnly(profile.customer_phone) || clean(profile.customer_name) || clean(profile.youtube_nickname)));
      setProfileLoadStatus("ready");
    };

    void loadCustomerProfiles().catch(() => {
      if (alive) { setProfileLoadStatus("error"); setProfileRowsLoaded(null); }
    });

    return () => {
      alive = false;
    };
  }, [reloadTick]);

  const [lifetimeById,setLifetimeById]=useState<Record<string,LifetimeStats>|null>(null);
  const [lifetimeStatus,setLifetimeStatus]=useState<'loading'|'ready'|'error'>('loading');
  const [lifetimeAudit,setLifetimeAudit]=useState<{rows:number;profiles:number;unmatched:number;ambiguous:number}|null>(null);
  useEffect(()=>{
    let alive=true;
    setLifetimeStatus('loading');setLifetimeById(null);
    (async()=>{
      const response=await fetch('/api/admin-live/customer-lifetime',{cache:'no-store'});
      const payload=await response.json().catch(()=>null);
      if(!response.ok||!payload?.ok||payload.version!=='full-history-v1')throw new Error(payload?.message||'전체 실적 조회 실패');
      if(!alive)return;
      setLifetimeById(payload.byProfile||{});
      setLifetimeAudit({rows:Number(payload.orderRows)||0,profiles:Number(payload.profileCount)||0,unmatched:Number(payload.unmatchedRows)||0,ambiguous:Number(payload.ambiguousRows)||0});
      setLifetimeStatus('ready');
    })().catch(()=>{if(alive){setLifetimeStatus('error');setLifetimeById(null);}});
    return()=>{alive=false;};
  },[reloadTick]);
  const memberStatsReady=lifetimeStatus==='ready' && lifetimeById!==null && profileLoadStatus==='ready' && lifetimeAudit?.profiles===profileRowsLoaded;

  const customers = useMemo<CustomerSummary[]>(() => {
    const map = new Map<string, CustomerSummary>();
    const directPhoneBlockMap = new Map(
      directPhoneBlocks.map((block) => [digitsOnly(block.phone), block.reason] as const).filter(([phone]) => Boolean(phone))
    );

    // [2026-08-29] 주문과 회원 프로필에 들어 있는 카카오ID·전화번호를 모두 모아
    //   "이어지는 것끼리 한 사람"으로 묶는 식별자를 만든다. 묶기만 하므로 고객 수가 늘지 않는다.
    // Profiles define identity. Orders may have another Kakao account's reused phone:
    // never union two accounts merely because an order contained the same phone.
    const resolveIdentity = buildCustomerIdentityResolver(
      customerProfiles.map((profile) => ({kakaoId:profile.kakao_id,phone:profile.customer_phone})),
    );

    (orders as LooseLiveOrder[]).forEach((order) => {
      const key = buildCustomerKey(order, resolveIdentity);
      const current = map.get(key);
      const amount = orderAmount(order);
      const latestOrderAt = orderCreatedSortValue(order);
      const phoneKey = digitsOnly(orderPhone(order));
      const override = phoneKey ? blockOverrides[phoneKey] : undefined;
      const directBlockReason = phoneKey ? directPhoneBlockMap.get(phoneKey) : undefined;
      const orderBlocked = override ? override.blocked : Boolean(directBlockReason) || isBlockedOrder(order);
      const orderBlockReason = override ? override.reason : directBlockReason || blockReason(order);

      if (!current) {
        map.set(key, {
          key,
          profileId: "",
          nickname: orderNickname(order),
          name: orderName(order),
          phone: orderPhone(order),
          address: orderFullAddress(order),
          orderCount: 1,
          totalAmount: amount,
          paidAmount: isPaid(order) ? amount : 0,
          paidCount: isPaid(order) ? 1 : 0,
          unpaidCount: isUnpaid(order) ? 1 : 0,
          manualNeededCount: isManualNeeded(order) ? 1 : 0,
          latestOrderAt,
          joinedAt: "",
          lastLoginAt: "",
          blocked: orderBlocked,
          blockReason: orderBlockReason,
          orders: [order],
          kakaoId: orderKakaoId(order),
          kakaoProfileImage: "",
          liveAlertOptin: null,
        });

        return;
      }

      if (!current.kakaoId) current.kakaoId = orderKakaoId(order);
      current.orderCount += 1;
      current.totalAmount += amount;
      current.paidAmount += isPaid(order) ? amount : 0;
      current.paidCount += isPaid(order) ? 1 : 0;
      current.unpaidCount += isUnpaid(order) ? 1 : 0;
      current.manualNeededCount += isManualNeeded(order) ? 1 : 0;
      current.blocked = current.blocked || orderBlocked;
      current.blockReason = current.blockReason || orderBlockReason;
      current.orders.push(order);

      if (!current.address) {
        current.address = orderFullAddress(order);
      }

      if (!current.latestOrderAt || latestOrderAt > current.latestOrderAt) {
        current.latestOrderAt = latestOrderAt;
      }
    });

    customerProfiles.forEach((profile) => {
      const key = customerProfileKey(profile, resolveIdentity);
      const phoneKey = digitsOnly(profile.customer_phone);
      const current = map.get(key);
      const override = phoneKey ? blockOverrides[phoneKey] : undefined;
      const directBlockReason = phoneKey ? directPhoneBlockMap.get(phoneKey) : undefined;
      const profileBlocked = override ? override.blocked : Boolean(directBlockReason);
      const profileBlockReason = profileBlocked ? override?.reason || directBlockReason || clean(profile.block_reason) : "";
      const profileAddress = customerProfileFullAddress(profile);
      const profileLatestAt = clean(profile.last_order_at) || clean(profile.created_at);

      if (current) {
        if (clean(profile.youtube_nickname)) {
          current.nickname = clean(profile.youtube_nickname);
        } else if (!current.nickname || current.nickname === "-") {
          current.nickname = "닉네임 미입력";
        }

        if (clean(profile.customer_name)) {
          current.name = clean(profile.customer_name);
        } else if (!current.name || current.name === "-") {
          current.name = "이름 없음";
        }

        if (clean(profile.customer_phone)) {
          current.phone = clean(profile.customer_phone);
        }

        if (profileAddress) {
          current.address = profileAddress;
        }

        current.blocked = current.blocked || profileBlocked;
        current.blockReason = current.blockReason || profileBlockReason;

        if (!current.latestOrderAt && profileLatestAt) {
          current.latestOrderAt = profileLatestAt;
        }

        current.joinedAt = clean(profile.created_at) || current.joinedAt;
        current.profileId = clean(profile.id) || current.profileId;
        current.lastLoginAt = clean(profile.last_login_at) || current.lastLoginAt;
        if (!current.kakaoId) current.kakaoId = clean(profile.kakao_id);
        current.kakaoProfileImage = clean(profile.kakao_profile_image) || current.kakaoProfileImage;
        if (typeof profile.live_alert_optin === "boolean") current.liveAlertOptin = profile.live_alert_optin;

        return;
      }

      map.set(key, {
        key,
        profileId: clean(profile.id),
        nickname: clean(profile.youtube_nickname) || "닉네임 미입력",
        name: clean(profile.customer_name) || "이름 없음",
        phone: clean(profile.customer_phone),
        address: profileAddress,
        orderCount: 0,
        totalAmount: 0,
        paidAmount: 0,
        paidCount: 0,
        unpaidCount: 0,
        manualNeededCount: 0,
        latestOrderAt: profileLatestAt,
        joinedAt: clean(profile.created_at),
        lastLoginAt: clean(profile.last_login_at),
        blocked: profileBlocked,
        blockReason: profileBlockReason,
        orders: [],
        kakaoId: clean(profile.kakao_id),
        kakaoProfileImage: clean(profile.kakao_profile_image),
        liveAlertOptin: typeof profile.live_alert_optin === "boolean" ? profile.live_alert_optin : null,
      });
    });

    if (lifetimeById) {
      for (const c of map.values()) {
        if (!c.profileId) continue; // profile-less legacy rows are a separate audit concern
        const summary = lifetimeById[c.profileId] || EMPTY_LIFETIME_STATS;
        c.orderCount=summary.all;
        c.totalAmount=summary.totalAmount;
        c.paidAmount=summary.paidAmount;
        c.paidCount=summary.paid;
        c.unpaidCount=summary.unpaid;
        c.manualNeededCount=summary.manualNeededCount;
        c.latestOrderAt=summary.latestOrderAt;
      }
    }
    return Array.from(map.values());
  }, [blockOverrides, customerProfiles, directPhoneBlocks, orders,lifetimeById]);

  const filteredCustomers = useMemo(() => {
    // Only filters that need block state wait for this independent read.
    if ((statusFilter === "normal" || statusFilter === "blocked") && blockLoadStatus !== "ready") return [];
    const searchText = keyword.replace(/\s+/g, "").toLowerCase();

    return customers
      .filter((customer) => {
        const haystack = [
          customer.nickname,
          customer.name,
          customer.phone,
          formatPhone(customer.phone),
          customer.address,
        ]
          .join(" ")
          .replace(/\s+/g, "")
          .toLowerCase();

        if (searchText && !haystack.includes(searchText)) return false;
        // 주문 있는 고객만(기본 OFF) — 검증된 전 기간 주문 수로만 필터링한다.
        if (buyersOnly && !memberStatsReady) return false;
        if (buyersOnly && memberStatsReady && customer.orderCount <= 0) return false;
        if (statusFilter === "normal") return !customer.blocked;
        if (statusFilter === "blocked") return customer.blocked;
        if (statusFilter === "attention") return memberStatsReady && (customer.manualNeededCount > 0 || customer.unpaidCount > 0);
        if (statusFilter === "nokakao") return !customer.kakaoId;

        return true;
      })
      .sort((a, b) => {
        if (sortMode === "amount") return memberStatsReady ? b.paidAmount - a.paidAmount : b.latestOrderAt.localeCompare(a.latestOrderAt);
        if (sortMode === "orders") return memberStatsReady ? b.orderCount - a.orderCount : b.latestOrderAt.localeCompare(a.latestOrderAt);
        if (sortMode === "nickname") return a.nickname.localeCompare(b.nickname, "ko");
        // 가입일/최근접속: 값이 없는 회원(옛 데이터)은 항상 뒤로 보낸다.
        if (sortMode === "joinedDesc") {
          if (!a.joinedAt && !b.joinedAt) return 0;
          if (!a.joinedAt) return 1;
          if (!b.joinedAt) return -1;
          return b.joinedAt.localeCompare(a.joinedAt);
        }
        if (sortMode === "joinedAsc") {
          if (!a.joinedAt && !b.joinedAt) return 0;
          if (!a.joinedAt) return 1;
          if (!b.joinedAt) return -1;
          return a.joinedAt.localeCompare(b.joinedAt);
        }
        if (sortMode === "lastLogin") {
          if (!a.lastLoginAt && !b.lastLoginAt) return 0;
          if (!a.lastLoginAt) return 1;
          if (!b.lastLoginAt) return -1;
          return b.lastLoginAt.localeCompare(a.lastLoginAt);
        }
        if (sortMode === "oldLogin") {
          // [2026-09-05 사장님 요청] 과거접속순 — 오래 안 들어온 손님부터 (접속 기록 없는 손님이 맨 위)
          if (!a.lastLoginAt && !b.lastLoginAt) return 0;
          if (!a.lastLoginAt) return -1;
          if (!b.lastLoginAt) return 1;
          return a.lastLoginAt.localeCompare(b.lastLoginAt);
        }
        return b.latestOrderAt.localeCompare(a.latestOrderAt);
      });
  }, [customers, keyword, sortMode, statusFilter, buyersOnly, memberStatsReady, blockLoadStatus]);

  const filterNeedsStats = buyersOnly || statusFilter === "attention";
  const filterStatsPending = filterNeedsStats && !memberStatsReady;
  const filterBlocksPending = (statusFilter === "normal" || statusFilter === "blocked") && blockLoadStatus !== "ready";
  const filterDataPending = filterStatsPending || filterBlocksPending;
  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / CUSTOMER_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const visibleCustomers = filteredCustomers.slice((safePage - 1) * CUSTOMER_PAGE_SIZE, safePage * CUSTOMER_PAGE_SIZE);

  // ── 일괄 포인트지급: 선택 헬퍼 ──
  const pageSelectablePhones = visibleCustomers.map((c) => digitsOnly(c.phone)).filter(Boolean);

  // [2026-09-25] 현재 페이지 20명분 «추가정보»(포인트 잔액 · 미해결 이슈 수)를 한 번에 묶어서 조회.
  //   ⚠ customer_point_balances / admin_tasks 는 RLS 로 anon(브라우저 supabase)에겐 안 열린다 → 서버 라우트(service_role)로 조회.
  //   표시 전용 — 돈/포인트 로직과 무관. 회원별 개별 쿼리 금지(Nano 부하). 실패해도 목록은 정상(배지만 생략).
  const pagePhoneKey = Array.from(new Set(pageSelectablePhones)).sort().join(",");
  useEffect(() => {
    let alive = true;
    const digits = pagePhoneKey ? pagePhoneKey.split(",") : [];
    if (digits.length === 0) { setPagePoints({}); setPageOpenIssues({}); return; }
    (async () => {
      const res = await fetch("/api/admin-live/customer-list-extra", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phones: digits }),
      });
      const payload = await res.json().catch(() => null);
      if (!alive || !payload?.ok) return;
      setPagePoints((payload.points as Record<string, number>) || {});
      setPageOpenIssues((payload.openIssues as Record<string, number>) || {});
    })().catch(() => { /* 조회 실패는 조용히 무시 — 배지만 안 뜬다(목록은 정상) */ });
    return () => { alive = false; };
  }, [pagePhoneKey]);
  const allPageSelected = pageSelectablePhones.length > 0 && pageSelectablePhones.every((p) => selectedPhones.has(p));

  const toggleSelectPhone = (phone: string) => {
    const key = digitsOnly(phone);
    if (!key) return;
    setSelectedPhones((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleSelectAllPage = () => {
    setSelectedPhones((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageSelectablePhones.forEach((p) => next.delete(p));
      else pageSelectablePhones.forEach((p) => next.add(p));
      return next;
    });
  };
  const clearSelection = () => setSelectedPhones(new Set());
  // 선택된 회원(이름 표시용) — 전화번호 기준
  const selectedCustomersList = customers.filter((c) => selectedPhones.has(digitsOnly(c.phone)));

  const openBulk = () => {
    setBulkAmount("");
    setBulkReasonPreset(BULK_POINT_REASON_PRESETS[0]);
    setBulkReasonCustom("");
    setBulkMemo("");
    setBulkVisible(true);
    setBulkResult(null);
    setBulkOpen(true);
  };

  const submitBulkGrant = async () => {
    const amount = Number(String(bulkAmount).replace(/[^\d]/g, "")) || 0;
    if (amount <= 0) return;
    // [2026-09-08] 단골리포트와 같은 1인당 상한
    if (amount > BULK_POINT_MAX_PER_PERSON) {
      showAdminToast(BULK_POINT_MAX_MESSAGE, "error");
      return;
    }
    const reason = bulkReasonPreset === "직접입력" ? bulkReasonCustom.trim() : bulkReasonPreset;
    if (!reason) {
      showAdminToast("지급 사유를 골라 주세요.", "error");
      return;
    }
    const byPhone = new Map(customers.map((c) => [digitsOnly(c.phone), c]));
    const targets = Array.from(selectedPhones)
      .map((p) => {
        const c = byPhone.get(p);
        return c ? { phone: p, label: c.nickname || c.name || p } : null;
      })
      .filter((t): t is { phone: string; label: string } => Boolean(t));
    if (targets.length === 0) return;
    // [2026-09-08] N명에게 동시에 나가는 돈 — 되돌리려면 N번 회수해야 하므로 확인창
    const ok = await showAdminConfirm(
      `${targets.length}명에게 ${amount.toLocaleString("ko-KR")}P씩, 총 ${(amount * targets.length).toLocaleString("ko-KR")}P를 지급합니다.\n사유: ${reason}\n\n되돌리려면 한 명씩 회수해야 합니다. 진행할까요?`,
      { title: "포인트 일괄지급", confirmText: `${targets.length}명에게 지급`, cancelText: "취소", tone: "warning" },
    );
    if (!ok) return;
    const result = await bulkGrant(targets, {
      amount,
      reason,
      adminMemo: bulkMemo.trim(),
      customerVisible: bulkVisible,
    });
    setBulkResult(result);
    if (result.success > 0) clearSelection();
  };

  const normalCustomers = customers.filter((customer) => !customer.blocked);
  // [2026-09-22 사장님 요청 「몇월 몇일 차단했는지도」]
  //   차단할 때마다 customer_phone_blocks 에 updated_at 과 함께 저장된다(customer-block/route.ts).
  //   이미 불러와 들고 있던 값이라 DB 변경 없이 전화번호로 맞춰 쓰면 된다.
  //   ⚠ 이 테이블이 생기기 전에 차단한 분은 행이 없어 날짜를 모른다 → 「날짜 기록 없음」으로 정직하게 표시.
  const blockedAtByPhone = useMemo(
    () => new Map(directPhoneBlocks.map((block) => [digitsOnly(block.phone), clean(block.updated_at) || clean(block.created_at)])),
    [directPhoneBlocks],
  );
  // [2026-09-25] 회원 한 줄에 쓰는 파생값 — 표(PC)·카드(모바일) 두 렌더가 같이 쓴다(중복 계산 방지).
  const memberRowInfo = (customer: CustomerSummary) => {
    const phoneDigits = digitsOnly(customer.phone);
    const hasPhoto = isRealKakaoPhoto(customer.kakaoProfileImage);
    const pts = phoneDigits ? pagePoints[phoneDigits] : undefined;
    const openIssues = phoneDigits ? (pageOpenIssues[phoneDigits] || 0) : 0;
    // [버그수정] 최근주문은 «주문이 있을 때만». latestOrderAt 은 0건 회원이면 가입일(created_at)로 폴백돼 있어 그대로 쓰면 안 됨.
    const orderTwo = customer.orderCount > 0 ? dateTwoLine(customer.latestOrderAt) : { line1: "-", line2: "" };
    // 연락처 아래 줄에 붙일 「로그인 MM.DD HH:mm」 (없으면 빈 문자열)
    const loginShort = (() => {
      const s = clean(customer.lastLoginAt);
      if (!s) return "";
      const dt = new Date(s.includes("T") ? s : s.replace(" ", "T"));
      if (Number.isNaN(dt.getTime())) return "";
      const p2 = (n: number) => String(n).padStart(2, "0");
      return `${p2(dt.getMonth() + 1)}.${p2(dt.getDate())} ${p2(dt.getHours())}:${p2(dt.getMinutes())}`;
    })();
    const blockedAt = customer.blocked && phoneDigits ? (blockedAtByPhone.get(phoneDigits) || "") : "";
    const blockSummary = customer.blocked ? blockReasonSummary(customer.blockReason) : "";
    const bp = customer.blocked ? parseBlockReason(customer.blockReason) : null;
    const blockFull = bp ? [bp.label, bp.items.join(", "), bp.memo].filter(Boolean).join(" · ") : "";
    // [2026-09-26] 차단 표시용 — 1줄 배지(유형)+차단일(MM.DD), 2줄 품목요약/메모, hover 전체
    const blockedAtShort = (() => {
      if (!blockedAt) return "";
      const dt = new Date(blockedAt.includes("T") ? blockedAt : blockedAt.replace(" ", "T"));
      if (Number.isNaN(dt.getTime())) return "";
      const p2 = (n: number) => String(n).padStart(2, "0");
      return `${p2(dt.getMonth() + 1)}.${p2(dt.getDate())}`;
    })();
    let blockLine2 = "";
    if (bp) {
      if (bp.items.length > 0) blockLine2 = bp.items[0] + (bp.items.length > 1 ? ` 외 ${bp.items.length - 1}개` : "");
      else if (bp.memo) blockLine2 = bp.memo.split("\n")[0];
    }
    const blockTitle = bp
      ? [
          bp.label ? `유형: ${bp.label}` : "",
          bp.items.length ? `품목: ${bp.items.join(", ")}` : "",
          bp.memo ? `메모: ${bp.memo}` : "",
          blockedAt ? `차단일시: ${formatOrderDateTime(blockedAt)}` : "",
        ].filter(Boolean).join("\n")
      : "";
    const initial = (customer.nickname || customer.name || "?").trim().charAt(0);
    return { phoneDigits, hasPhoto, pts, openIssues, orderTwo, loginShort, blockedAt, blockedAtShort, blockSummary, blockFull, blockParts: bp, blockLine2, blockTitle, initial };
  };
  const blockedCustomers = customers.filter((customer) => customer.blocked);
  const customerPhoneKeys = new Set(customers.map((customer) => digitsOnly(customer.phone)).filter(Boolean));
  const standalonePhoneBlocks = directPhoneBlocks.filter((block) => {
    const phoneKey = digitsOnly(block.phone);

    return phoneKey && !customerPhoneKeys.has(phoneKey);
  });
  const blockedTotalCount = blockedCustomers.length + standalonePhoneBlocks.length;
  const filteredBlockedCustomers = blockedCustomers.filter((customer) => {
    const searchText = blockedCustomerKeyword.replace(/\s+/g, "").toLowerCase();

    if (!searchText) return true;

    return [
      customer.nickname,
      customer.name,
      customer.phone,
      formatPhone(customer.phone),
      customer.address,
      customer.blockReason,
    ]
      .join(" ")
      .replace(/\s+/g, "")
      .toLowerCase()
      .includes(searchText);
  });
  const filteredStandalonePhoneBlocks = standalonePhoneBlocks.filter((block) => {
    const searchText = blockedCustomerKeyword.replace(/\s+/g, "").toLowerCase();

    if (!searchText) return true;

    return [
      block.phone,
      formatPhone(block.phone),
      block.reason,
    ]
      .join(" ")
      .replace(/\s+/g, "")
      .toLowerCase()
      .includes(searchText);
  });
  const filteredBlockedTotalCount = filteredBlockedCustomers.length + filteredStandalonePhoneBlocks.length;
  const blockedCustomerRows: BlockedCustomerListItem[] = [
    ...filteredStandalonePhoneBlocks.map((block) => ({
      type: "phone" as const,
      key: `phone-block-${digitsOnly(block.phone)}`,
      block,
    })),
    ...filteredBlockedCustomers.map((customer) => ({
      type: "customer" as const,
      key: `customer-${customer.key}`,
      customer,
    })),
  ];
  const blockedCustomerTotalPages = Math.max(1, Math.ceil(blockedCustomerRows.length / blockedCustomerPageSize));
  const safeBlockedCustomerPage = Math.min(Math.max(1, blockedCustomerPage), blockedCustomerTotalPages);
  const visibleBlockedCustomerRows = blockedCustomerRows.slice(
    (safeBlockedCustomerPage - 1) * blockedCustomerPageSize,
    safeBlockedCustomerPage * blockedCustomerPageSize
  );
  const visibleStandalonePhoneBlocks = visibleBlockedCustomerRows.flatMap((item) =>
    item.type === "phone" ? [item.block] : []
  );
  const visibleBlockedCustomers = visibleBlockedCustomerRows.flatMap((item) =>
    item.type === "customer" ? [item.customer] : []
  );
  const attentionCustomers = customers.filter((customer) => customer.manualNeededCount > 0 || customer.unpaidCount > 0);

  const openDetail = (customer: CustomerSummary) => {
    setSelectedCustomer(customer);
    setDetailPage(1);
    // [2026-09-05 정체성 통일] 프로필 매칭은 카카오ID 우선. 전화번호는 카카오ID가 없을 때만(옛 회원) 폴백.
    const kakaoKey = clean(customer.kakaoId);
    const phoneKey = digitsOnly(customer.phone);
    const byKakao = kakaoKey ? customerProfiles.find((p) => clean(p.kakao_id) === kakaoKey) || null : null;
    const profile = byKakao
      || (phoneKey ? customerProfiles.find((p) => digitsOnly(p.customer_phone) === phoneKey && (!kakaoKey || !clean(p.kakao_id))) || null : null);
    setSelectedProfile(profile);
  };

  // [2026-09-05] 단골 리포트 명단/TOP10 닉네임 클릭 → 회원 상세. 카카오ID 우선, 전화 폴백, 마지막에 닉네임.
  const openDetailFromLoyalty = (ref: LoyaltyCustomerRef) => {
    const kakaoKey = clean(ref.kakao);
    const phoneKey = digitsOnly(ref.phone);
    const nickKey = clean(ref.nick).toLowerCase();
    const found =
      (kakaoKey ? customers.find((c) => clean(c.kakaoId) === kakaoKey) : undefined) ||
      (phoneKey ? customers.find((c) => digitsOnly(c.phone) === phoneKey) : undefined) ||
      (nickKey ? customers.find((c) => clean(c.nickname).toLowerCase() === nickKey) : undefined);
    if (!found) {
      showAdminToast("회원 목록에서 못 찾았습니다. (주문 없는 회원이거나 표시 범위 밖)", "info");
      return;
    }
    openDetail(found);
  };

  useEffect(() => {
    if (!openCustomerAt || !openCustomerRef) return;
    const kakaoKey = clean(openCustomerRef.kakao);
    const phoneKey = digitsOnly(openCustomerRef.phone);
    const nickKey = clean(openCustomerRef.nick).toLowerCase();
    const nicknameMatches = nickKey
      ? customers.filter((customer) => clean(customer.nickname).toLowerCase() === nickKey)
      : [];
    const found =
      (kakaoKey ? customers.find((customer) => clean(customer.kakaoId) === kakaoKey) : undefined) ||
      (phoneKey ? customers.find((customer) => digitsOnly(customer.phone) === phoneKey) : undefined) ||
      (nicknameMatches.length === 1 ? nicknameMatches[0] : undefined);

    if (!found) {
      showAdminToast(
        nicknameMatches.length > 1
          ? "같은 닉네임의 회원이 여러 명이라 회원 상세를 자동으로 열지 않았습니다."
          : "회원 정보를 찾지 못했습니다.",
        "info",
      );
      return;
    }
    const timer = window.setTimeout(() => openDetail(found), 0);
    // openCustomerAt is the request token; customer data is already present in the dashboard order snapshot.
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCustomerAt]);

  const applyBlockResult = (result: { phone: string; blocked: boolean; reason: string }) => {
    const phoneKey = digitsOnly(result.phone);
    if (!phoneKey) return;

    setBlockOverrides((current) => ({
      ...current,
      [phoneKey]: {
        blocked: result.blocked,
        reason: result.reason,
      },
    }));

    setSelectedCustomer((current) => {
      if (!current || digitsOnly(current.phone) !== phoneKey) return current;

      return {
        ...current,
        blocked: result.blocked,
        blockReason: result.reason,
      };
    });

    setDirectPhoneBlocks((current) => {
      const rest = current.filter((block) => digitsOnly(block.phone) !== phoneKey);

      if (!result.blocked) return rest;

      const hasCustomer = customers.some((customer) => digitsOnly(customer.phone) === phoneKey);

      if (hasCustomer) return rest;

      return [
        {
          phone: phoneKey,
          reason: result.reason,
          updated_at: new Date().toISOString(),
        },
        ...rest,
      ];
    });
  };

  const requestCustomerBlock = async (customer: CustomerSummary, blocked: boolean, reason: string) => {
    const phoneKey = digitsOnly(customer.phone);

    setBlockErrorMessage("");

    if (!phoneKey) {
      setBlockErrorMessage("전화번호가 없어 차단 처리할 수 없습니다.");
      return false;
    }

    if (blocked && !reason.trim()) {
      setBlockErrorMessage("차단사유를 입력해주세요.");
      return false;
    }

    setBlockSaving(true);

    try {
      // [2026-09-22] 저장은 lib/adminCustomerBlock.ts 한 곳 — 주문상세에서도 같은 함수를 쓴다.
      await requestAdminCustomerBlock({ phone: phoneKey, blocked, reason });

      applyBlockResult({
        phone: phoneKey,
        blocked,
        reason: blocked ? reason.trim() : "",
      });

      // [2026-09-08] 결과는 토스트로(예전 상태 문구는 화면 어디에도 안 그려지고 있었음)
      showAdminToast(`${customer.nickname} 고객을 ${blocked ? "차단" : "차단해제"}했습니다.`, "success");
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "차단 처리 실패";
      setBlockErrorMessage(message);
      // 차단해제는 사유 모달이 없어서 인라인 에러가 보일 자리가 없다 → 토스트
      if (!blocked) showAdminToast("차단해제 실패\n\n" + message, "error");
      return false;
    } finally {
      setBlockSaving(false);
    }
  };

  const handleCustomerBlockButton = async (customer: CustomerSummary) => {
    setBlockErrorMessage("");

    if (customer.blocked) {
      // [2026-09-08] 차단해제 확인창 — 목록 행에서 「차단」과 나란히 있어 오클릭 쉬움. 해제되면 바로 주문 가능.
      const ok = await showAdminConfirm(
        `${customer.nickname || customer.name || customer.phone} 고객의 차단을 해제합니다.\n해제 즉시 주문서 작성이 다시 가능해집니다.`,
        { title: "차단 해제", confirmText: "차단 해제", cancelText: "취소", tone: "warning" },
      );
      if (!ok) return;
      await requestCustomerBlock(customer, false, "");
      return;
    }

    setBlockModalTarget(customer);
  };

  const submitCustomerBlockReason = async (reason: string) => {
    if (!blockModalTarget) return;

    const ok = await requestCustomerBlock(blockModalTarget, true, reason);

    if (ok) {
      setBlockModalTarget(null);
    }
  };

  return (
    <div data-member-workspace className={embedded ? "h-full w-full" : "fixed inset-0 z-40 flex items-center justify-center bg-[var(--color-ink-soft)]/40 p-4"} onClick={embedded ? undefined : (e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={embedded ? "flex h-full w-full flex-col overflow-hidden bg-surface max-md:bg-transparent" : "flex h-[88vh] w-full max-w-[640px] flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl"}>
        {embedded ? null : (
          <div className="flex items-center justify-between border-b border-rose-line px-5 py-3 shrink-0">
            <span className="text-[14px] font-black text-ink">고객</span>
            <button type="button" onClick={() => onClose?.()} className="text-ink-mute hover:text-ink text-lg leading-none">✕</button>
          </div>
        )}
        <div className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto p-4 max-md:p-0">
          {/* [2026-09-21 사장님] 「고객 메뉴 레이아웃이 너무 별로」 — 순서를 바로잡았다.
              예전: 통계요약 → ⛔전화번호 차단 → 탭바 → 내용
                회원 목록 보러 들어왔는데 «빨간 차단 상자»가 탭보다 먼저 눈에 들어왔다.
              지금: 탭바 → (회원 목록 탭일 때만) 통계요약 + ⛔차단 → 목록
                무엇을 보는 화면인지가 맨 위에서 먼저 정해진다. */}
          {/* ── 1층: 탭 (무엇을 보는 화면인지 먼저) ── */}
          <div ref={tabBarRef} className={hideTabBar ? "hidden" : "flex gap-1 overflow-x-auto border-b border-rose-line"}>
            {([
              ["members", "회원 목록", 0],
              ["issues", "고객이슈", openIssueCount],
              ["chatlog", "채팅 기록", 0],
              ["loyalty", "단골 리포트", 0],
              ["link", "계정 잇기", linkPendingCount],
            ] as const).map(([key, label, badge]) => {
              const on = custTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCustTab(key)}
                  aria-pressed={on}
                  className={`min-h-11 shrink-0 whitespace-nowrap rounded-t-lg px-3 py-1.5 text-xs font-black transition md:min-h-9 ${on ? "bg-rose-deep text-white" : "text-ink-soft hover:bg-rose-soft hover:text-rose-deep"}`}
                >
                  {label}
                  {badge > 0 ? (
                    <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-black ${on ? "bg-white text-rose-deep" : "bg-warn-bg text-warn-tx"}`}>{badge}</span>
                  ) : null}
                </button>
              );
            })}
          </div>

      {custTab === "ai-members" ? <AdminLiveAiMembersPanel /> : null}
      {custTab === "link" ? <AdminLiveLinkRequestsPanel /> : null}
      {custTab === "chatlog" ? <YoutubeChatLogPanel /> : null}


      {custTab === "loyalty" ? (
        <div className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <AdminLiveLoyaltyReport onOpenCustomer={openDetailFromLoyalty} />
        </div>
      ) : null}

      <div className={custTab === "members" ? "" : "hidden"}>
        <div className="min-w-0">
          <MemberFilterToolbar
            keyword={keyword} status={statusFilter} sort={sortMode} buyersOnly={buyersOnly}
            profileReady={profileLoadStatus === "ready"} blockReady={blockLoadStatus === "ready"} statsReady={memberStatsReady}
            counts={{ all: customers.length, normal: normalCustomers.length, blocked: blockedCustomers.length,
              attention: attentionCustomers.length, blockedTotal: blockedTotalCount, standalone: standalonePhoneBlocks.length }}
            onKeyword={value => { setKeyword(value); setPage(1); }}
            onStatus={value => { setStatusFilter(value); setPage(1); }}
            onSort={value => { setSortMode(value); setPage(1); }}
            onBuyersOnly={value => { setBuyersOnly(value); setPage(1); }}
            onReset={() => { setKeyword(""); setStatusFilter("all"); setSortMode("latest"); setBuyersOnly(false); setPage(1); }}
            onBlockedList={() => { setBlockedCustomerKeywordDraft(""); setBlockedCustomerKeyword(""); setBlockedCustomerPage(1); setShowBlockedCustomers(true); }}
            onPhoneBlock={() => setPhoneBlockOpen(value => !value)} phoneBlockOpen={phoneBlockOpen}
          />
          {phoneBlockOpen ? <fieldset disabled={blockLoadStatus !== "ready"} aria-label="전화번호 차단 입력" className="mt-3 min-w-0 border-0 border-t border-line p-0 pt-3 disabled:opacity-50"><AdminLivePhoneBlockPanel onSaved={applyBlockResult} /></fieldset> : null}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-mute">
            <span role="status" className={lifetimeStatus === 'error' || profileLoadStatus === 'error' || blockLoadStatus === 'error' ? 'text-danger-tx' : ''}>
              {blockLoadStatus === 'error' ? '차단 정보를 확인하지 못했습니다. 다시 조회해 주세요.' : blockLoadStatus === 'loading' ? '차단 정보를 확인하는 중…' : lifetimeStatus === 'loading' || profileLoadStatus === 'loading' ? '전체 기간 실적을 확인하는 중…' : memberStatsReady ? `전체 기간 · 검색결과 ${filteredCustomers.length.toLocaleString('ko-KR')}명` : '실적을 확인하지 못했습니다. 다시 조회해 주세요.'}
            </span>
            <button type="button" disabled={lifetimeStatus === 'loading' || profileLoadStatus === 'loading' || blockLoadStatus === 'loading'} onClick={() => setReloadTick(value => value + 1)} className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-ink disabled:opacity-40 sm:min-h-9">{memberStatsReady && blockLoadStatus === 'ready' ? "새로고침" : "다시 조회"}</button>
          </div>

          {/* [2026-09-26] 선택했을 때만 뜨는 작업 바(고객이슈 작업 바와 같은 모양). 전체선택은 표 머리글 체크박스로. */}
          {selectedPhones.size > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-rose-line bg-rose-soft px-3 py-2">
              <span className="text-[12px] font-black text-rose-deep">{selectedPhones.size}명 선택</span>
              <button type="button" onClick={clearSelection} className="h-8 rounded-lg px-2 text-[12px] font-black text-ink-soft hover:bg-surface">선택 해제</button>
              <button
                type="button"
                onClick={openBulk}
                className="ml-auto h-8 rounded-lg bg-rose-deep px-3 text-[12px] font-black text-white"
              >
                포인트 일괄 지급
              </button>
            </div>
          ) : null}

            {/* [2026-09-25] PC(넓을 때)=고객이슈 탭과 같은 표 · 좁은 화면=카드(지금 모양 유지) */}
            {visibleCustomers.length === 0 ? (
              <div className="mt-3 ru-empty"><div className="ru-empty-title">{profileLoadStatus === "loading" || (filterBlocksPending && blockLoadStatus === "loading") || (filterStatsPending && lifetimeStatus === "loading") ? "회원 목록을 불러오는 중…" : profileLoadStatus === "error" || filterDataPending ? "필터 결과를 확인하지 못했습니다." : "이 조건에 맞는 고객이 없습니다."}</div><div className="ru-empty-hint">{profileLoadStatus === "loading" || (filterBlocksPending && blockLoadStatus === "loading") || (filterStatsPending && lifetimeStatus === "loading") ? "잠시만 기다려 주세요." : profileLoadStatus === "error" || filterDataPending ? "다시 조회해 주세요." : "검색어와 필터를 확인해 주세요."}</div></div>
            ) : (
              <>
                {/* ── PC: 표 (xl 이상) — 머리글·모든 줄이 MEMBER_GRID 하나를 공유(칸 어긋남 0) · 숫자칸 오른쪽정렬 · 차단은 absolute 빨간 막대(칸폭 영향 없음) ── */}
                <div className="mt-3 hidden overflow-x-auto rounded-xl border border-line xl:block">
                  <div className="min-w-[1180px]">
                    <div className={`sticky top-0 z-10 grid ${MEMBER_GRID} items-center gap-x-3 border-b border-line bg-surface-2 px-3 py-2 text-xs font-semibold text-ink-mute`}>
                      <label className="flex items-center justify-center" title={allPageSelected ? "이 페이지 전체 선택 해제" : "이 페이지 전체 선택"}>
                        <input type="checkbox" checked={allPageSelected} onChange={toggleSelectAllPage} className="h-4 w-4 accent-rose-deep" aria-label="이 페이지 전체 선택" />
                      </label>
                      <span>사진</span>
                      <span>닉네임 / 이름</span>
                      <span>연락처 / 로그인</span>
                      <span>상태</span>
                      <span className="text-right">누적 주문</span>
                      <span className="text-right">누적 결제</span>
                      <span>마지막 주문</span>
                      <span className="text-right">포인트</span>
                      <span className="text-right">처리</span>
                    </div>
                    {visibleCustomers.map((customer) => {
                      const d = memberRowInfo(customer);
                      return (
                        <div key={customer.key} className={`relative grid ${MEMBER_GRID} items-center gap-x-3 border-b border-line px-3 py-2.5 text-[13px] transition-colors ${customer.blocked ? "bg-danger-bg/40" : "bg-surface hover:bg-rose-soft/30"}`}>
                          {customer.blocked ? <span className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[var(--color-danger-tx)]" aria-hidden /> : null}
                          {d.phoneDigits ? (
                            <input type="checkbox" checked={selectedPhones.has(d.phoneDigits)} onChange={() => toggleSelectPhone(customer.phone)} className="h-4 w-4 accent-rose-deep" title="일괄지급 선택" />
                          ) : <span />}
                          {d.hasPhoto ? (
                            <button type="button" onClick={() => setPhotoZoom(customer.kakaoProfileImage)} className="h-9 w-9 overflow-hidden rounded-full border border-line" title="사진 크게 보기">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={customer.kakaoProfileImage} alt="" className="h-full w-full object-cover" loading="lazy" />
                            </button>
                          ) : (
                            <button type="button" onClick={() => openDetail(customer)} className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-black ${customer.blocked ? "bg-surface-3 text-ink-mute" : "bg-rose-soft text-rose-deep"}`}>{d.initial}</button>
                          )}
                          {/* 닉네임·이름 (두 줄) */}
                          <button type="button" onClick={() => openDetail(customer)} className="min-w-0 rounded text-left">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13px] font-black text-ink">{customer.nickname || "—"}</span>
                              {!customer.kakaoId ? <span className="shrink-0 rounded bg-warn-bg px-1 py-0.5 text-[11px] font-black text-warn-tx" title="카카오 로그인 기록이 없는 옛 회원(전화번호만)">미연동</span> : null}
                            </div>
                            {customer.name ? <div className="truncate text-[12px] text-ink-mute">{customer.name}</div> : null}
                          </button>
                          {/* 연락처 / 로그인 (두 줄) */}
                          <div className="min-w-0 text-xs leading-tight">
                            <div className="truncate text-ink-soft">{customer.phone ? formatPhone(customer.phone) : "-"}</div>
                            <div className="truncate text-ink-mute">{d.loginShort ? `로그인 ${d.loginShort}` : "로그인 -"}</div>
                          </div>
                          {/* 상태 (가장 넓게 · 여러 배지 줄바꿈 허용 · 차단은 사유 요약+hover 전체) */}
                          <div className="flex min-w-0 flex-wrap items-center gap-1">
                            {blockLoadStatus !== "ready" ? <span className="rounded bg-surface-2 px-1 py-0.5 text-xs text-ink-mute">{blockLoadStatus === "loading" ? "차단 확인 중" : "차단 확인 필요"}</span> : null}
                            {customer.blocked ? (
                              <div className="min-w-0" title={d.blockTitle || "차단됨"}>
                                <div className="flex items-center gap-1">
                                  <span className="shrink-0 rounded bg-[var(--color-danger-tx)] px-1.5 py-0.5 text-[13px] font-black text-white">차단{d.blockParts?.label ? ` · ${d.blockParts.label}` : ""}</span>
                                  {d.blockedAtShort ? <span className="shrink-0 text-[12px] font-bold text-ink-mute">{d.blockedAtShort}</span> : null}
                                </div>
                                {d.blockLine2 ? <div className="mt-0.5 truncate text-[13px] text-ink-soft">{d.blockLine2}</div> : null}
                              </div>
                            ) : (customer.unpaidCount > 0 || d.openIssues > 0 || customer.liveAlertOptin === false) ? (
                              <>
                                {memberStatsReady && customer.unpaidCount > 0 ? <span className="rounded bg-warn-bg px-1 py-0.5 text-[11px] font-black text-warn-tx" title="상세와 같은 기준 — 아직 입금 전(자동매칭 실패 포함)">미입금 {customer.unpaidCount}건</span> : null}
                                {d.openIssues > 0 ? <span className="rounded bg-danger-bg px-1 py-0.5 text-[11px] font-black text-danger-tx" title="미해결 고객이슈">이슈 {d.openIssues}</span> : null}
                                {customer.liveAlertOptin === false ? <span className="rounded bg-surface-2 px-1 py-0.5 text-xs font-semibold text-ink-mute" title="방송 알림 미신청">알림OFF</span> : null}
                              </>
                            ) : null}
                          </div>
                          {/* 누적 주문 (오른쪽) */}
                          <span className="text-right font-semibold tabular-nums text-ink">{memberStatsReady ? `${customer.orderCount}건` : "…"}</span>
                          {/* 누적 결제(결제완료만, 오른쪽) */}
                          <span className="text-right font-semibold tabular-nums text-ink">{memberStatsReady ? money(customer.paidAmount) : "…"}</span>
                          {/* 마지막 주문 (두 줄 · 없으면 -) */}
                          <div className="text-xs leading-tight text-ink-soft">
                            <div className="truncate">{memberStatsReady ? d.orderTwo.line1 : '…'}</div>
                            {memberStatsReady && d.orderTwo.line2 ? <div className="truncate text-ink-mute">{d.orderTwo.line2}</div> : null}
                          </div>
                          {/* 포인트 (오른쪽) */}
                          <span className="text-right font-semibold tabular-nums text-rose-deep">{d.pts ? `${d.pts.toLocaleString("ko-KR")}P` : "-"}</span>
                          {/* 처리 (오른쪽) */}
                          <div className="flex items-center justify-end gap-1.5">
                            {/* [2026-11-28] 위험 동작(차단)은 줄마다 안 둠 — 회원 상세 › 기본 정보 «차단 관리»에서. 차단된 회원만 줄에서 바로 해제 */}
                            {customer.blocked ? <button type="button" onClick={() => handleCustomerBlockButton(customer)} disabled={blockSaving || blockLoadStatus !== "ready"} className="min-h-9 shrink-0 rounded-lg border border-line px-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-surface-2 disabled:opacity-40">{CUSTOMER_TERMS.unblock}</button> : null}
                            <button type="button" onClick={() => openDetail(customer)} className="min-h-9 shrink-0 rounded-lg px-2 text-[13px] font-semibold text-ink hover:bg-surface-2">열기</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* ── 좁은 화면: 카드(지금 모양 유지) ── */}
                {/* [2026-10-22 폰] 카드 2줄 고정(DESIGN-ADMIN §13): [체크·사진·닉네임 이름·배지 ·›] / [전화 · 마지막 주문 · 누적 결제 · 주문 수 · 포인트]. 카드 탭=상세. 차단/해제는 상세 창(차단 정보 상자)에서 */}
                <div data-member-cards className="mt-3 flex flex-col gap-2 xl:hidden">
                  {visibleCustomers.map((customer) => {
                    const d = memberRowInfo(customer);
                    return (
                      <div key={customer.key} role="button" tabIndex={0} onClick={() => openDetail(customer)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(customer); } }}
                        className={`relative min-h-11 rounded-xl border px-3 py-2.5 transition-colors ${customer.blocked ? "border-line bg-danger-bg/40" : "border-line bg-surface active:bg-surface-2"}`}>
                        {customer.blocked ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 rounded-l-xl bg-danger-tx" /> : null}
                        <div className="flex items-center gap-2">
                          {d.phoneDigits ? (
                            <input type="checkbox" checked={selectedPhones.has(d.phoneDigits)} onChange={() => toggleSelectPhone(customer.phone)} onClick={(e) => e.stopPropagation()} className="h-5 w-5 shrink-0 accent-ink" title="일괄지급 선택" />
                          ) : <span className="w-5 shrink-0" />}
                          {d.hasPhoto ? (
                            <button type="button" onClick={(e) => { e.stopPropagation(); setPhotoZoom(customer.kakaoProfileImage); }} className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-line" title="사진 크게 보기">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={customer.kakaoProfileImage} alt="" className="h-full w-full object-cover" loading="lazy" />
                            </button>
                          ) : (
                            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold ${customer.blocked ? "bg-surface-3 text-ink-mute" : "bg-surface-2 text-ink"}`}>{d.initial}</span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="min-w-0 break-words text-[14px] font-bold text-ink">{customer.nickname || "—"}</span>
                              {customer.name ? <span className="text-[13px] text-ink-soft">{customer.name}</span> : null}
                              {customer.blocked ? <span className="rounded bg-[var(--color-danger-tx)] px-1.5 py-0.5 text-[11px] font-bold text-white" title={d.blockTitle || "차단됨"}>차단{d.blockParts?.label ? ` · ${d.blockParts.label}` : ""}</span> : null}
                              {blockLoadStatus !== "ready" ? <span className="rounded-lg bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink-mute">{blockLoadStatus === "loading" ? "차단 확인 중" : "차단 확인 필요"}</span> : null}
                              {memberStatsReady && customer.unpaidCount > 0 ? <span className="rounded-lg bg-warn-bg px-1.5 py-0.5 text-[11px] font-bold text-warn-tx">미입금 {customer.unpaidCount}</span> : null}
                              {d.openIssues > 0 ? <span className="rounded-lg bg-danger-bg px-1.5 py-0.5 text-[11px] font-bold text-danger-tx">이슈 {d.openIssues}</span> : null}
                              {customer.liveAlertOptin === false ? <span className="rounded-lg bg-surface-2 px-1.5 py-0.5 text-[11px] font-bold text-ink-mute">알림OFF</span> : null}
                              {!customer.kakaoId ? <span className="rounded-lg bg-surface-2 px-1.5 py-0.5 text-[11px] font-bold text-ink-mute">카카오 미연동</span> : null}
                            </div>
                            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-[12px] text-ink-soft tabular-nums">
                              <span className="basis-full"><span className="text-ink-mute">연락처 </span>{customer.phone ? <a href={`tel:${d.phoneDigits}`} onClick={event => event.stopPropagation()} className="inline-flex min-h-11 items-center">{formatPhone(customer.phone)}</a> : "-"}</span>
                              <span className="basis-full"><span className="text-ink-mute">마지막 주문 </span>{memberStatsReady ? d.orderTwo.line1 : "…"}</span>
                              <span><span className="text-ink-mute">누적 결제 </span><strong className="font-bold text-ink tabular-nums">{memberStatsReady ? money(customer.paidAmount) : "…"}</strong></span>
                              <span><span className="text-ink-mute">주문 수 </span>{memberStatsReady ? `${customer.orderCount}건` : "…"}</span>
                              {d.pts ? <span className="font-bold text-ink">{d.pts.toLocaleString("ko-KR")}P</span> : null}
                            </div>
                            {customer.blocked && d.blockLine2 ? <div className="mt-0.5 truncate text-[12px] text-ink-soft">{d.blockLine2}</div> : null}
                          </div>
                          <span aria-hidden="true" className="shrink-0 text-[18px] text-ink-mute">›</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

          {/* [2026-09-25] 카카오 사진 크게 보기 — 640px 원본. 배경/✕ 클릭으로 닫힘. */}
          {photoZoom ? (
            <div
              className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-6"
              onClick={() => setPhotoZoom("")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoZoom} alt="카카오 프로필 사진" className="max-h-[80vh] max-w-[80vw] rounded-2xl object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
              <button type="button" onClick={() => setPhotoZoom("")} className="absolute right-5 top-5 rounded-full bg-white/90 px-3 py-1 text-sm font-black text-ink shadow" aria-label="닫기">✕</button>
            </div>
          ) : null}

          <div className="mt-4 flex items-center justify-between">
            <div className="text-xs font-black text-ink-soft">
              총 {profileLoadStatus === "ready" && !filterDataPending ? filteredCustomers.length.toLocaleString("ko-KR") : "…"}명
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage(Math.max(1, safePage - 1))}
                className="min-h-11 rounded-lg border border-line px-3 text-sm text-ink-soft disabled:opacity-40"
              >
                이전
              </button>
              <div className="px-2 text-sm tabular-nums text-ink-soft">
                {safePage} / {totalPages}
              </div>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage(Math.min(totalPages, safePage + 1))}
                className="min-h-11 rounded-lg border border-line px-3 text-sm text-ink-soft disabled:opacity-40"
              >
                다음
              </button>
            </div>
          </div>

          {/* 일괄 포인트지급 모달 */}
          {bulkOpen ? (
            <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/40 p-4" onClick={() => !bulkRunning && setBulkOpen(false)}>
              <div className="w-[min(460px,94vw)] rounded-2xl bg-surface p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
                <div className="mb-1 text-[16px] font-black text-ink">포인트 일괄 지급</div>
                <div className="mb-2 text-xs font-bold text-ink-soft">선택한 {selectedPhones.size}명에게 같은 금액을 지급합니다.</div>

                {/* 받는 사람 목록 */}
                {selectedCustomersList.length > 0 && !bulkResult ? (
                  <div className="mb-3 max-h-24 overflow-y-auto rounded-xl border border-line bg-surface-2 p-2">
                    <div className="flex flex-wrap gap-1">
                      {selectedCustomersList.map((c) => (
                        <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-1 text-[11px] font-black text-ink ring-1 ring-line">
                          {c.nickname || c.name || formatPhone(c.phone)}
                          <button type="button" onClick={() => toggleSelectPhone(c.phone)} className="leading-none text-ink-mute hover:text-danger-tx" title="선택 해제">✕</button>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {!bulkResult ? (
                  <>
                    <label className="block">
                      <span className="text-xs font-black text-ink-soft">1인당 지급 포인트</span>
                      <input value={bulkAmount} onChange={(e) => setBulkAmount(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" placeholder="예: 5000"
                        className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-black outline-none focus:border-rose-deep" />
                    </label>

                    <label className="mt-3 block">
                      <span className="text-xs font-black text-ink-soft">지급 사유 (고객에게 보임)</span>
                      <select value={bulkReasonPreset} onChange={(e) => setBulkReasonPreset(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-black outline-none focus:border-rose-deep">
                        {BULK_POINT_REASON_PRESETS.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </label>
                    {bulkReasonPreset === "직접입력" ? (
                      <input value={bulkReasonCustom} onChange={(e) => setBulkReasonCustom(e.target.value)} placeholder="사유 직접 입력"
                        className="mt-2 h-11 w-full rounded-xl border border-line px-3 text-sm font-bold outline-none focus:border-rose-deep" />
                    ) : null}

                    <label className="mt-3 block">
                      <span className="text-xs font-black text-ink-soft">내부 메모 (관리자만, 선택)</span>
                      <input value={bulkMemo} onChange={(e) => setBulkMemo(e.target.value)} placeholder="관리자만 참고할 내용"
                        className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-sm font-bold outline-none focus:border-rose-deep" />
                    </label>

                    <label className="mt-3 flex items-center gap-2 rounded-xl bg-rose-soft/40 px-3 py-2 text-[12px] font-black text-rose-deep">
                      <input type="checkbox" checked={bulkVisible} onChange={(e) => setBulkVisible(e.target.checked)} className="h-4 w-4 accent-rose-deep" />
                      고객 화면 포인트 알림에 표시
                    </label>

                    <div className="mt-3 rounded-xl border border-line bg-warn-bg px-3 py-2 text-[11px] font-bold leading-5 text-warn-tx">
                      {selectedPhones.size}명 × {(Number(bulkAmount.replace(/[^\d]/g, "")) || 0).toLocaleString("ko-KR")}P = 합계 {((Number(bulkAmount.replace(/[^\d]/g, "")) || 0) * selectedPhones.size).toLocaleString("ko-KR")}P 지급(회수 아님).
                    </div>

                    <div className="mt-4 flex justify-end gap-2">
                      <button type="button" onClick={() => setBulkOpen(false)} disabled={bulkRunning} className="rounded-xl border border-line px-4 py-2.5 text-sm font-black text-ink-soft disabled:opacity-50">취소</button>
                      <button type="button" onClick={submitBulkGrant} disabled={bulkRunning || (Number(bulkAmount.replace(/[^\d]/g, "")) || 0) <= 0}
                        className="rounded-xl bg-rose-deep px-5 py-2.5 text-sm font-black text-white disabled:opacity-50">
                        {bulkRunning ? "지급 중..." : `${selectedPhones.size}명에게 지급`}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-xl border border-line bg-ok-bg px-3 py-3 text-sm font-black text-ok-tx">
                      {bulkResult.success}명 지급 완료{bulkResult.failed.length > 0 ? ` · ${bulkResult.failed.length}명 실패` : ""}
                    </div>
                    {bulkResult.failed.length > 0 ? (
                      <div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-danger-tx bg-danger-bg p-2 text-[12px] font-bold leading-5 text-danger-tx">
                        {bulkResult.failed.map((f, i) => <div key={i}>{f.label}: {f.reason}</div>)}
                      </div>
                    ) : null}
                    <div className="mt-4 flex justify-end">
                      <button type="button" onClick={() => { setBulkOpen(false); setBulkResult(null); }} className="rounded-xl bg-rose-deep px-5 py-2.5 text-sm font-black text-white">닫기</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
        </div>

        <div className={custTab === "issues" ? "" : "hidden"}>
        <AdminLiveCustomerIssueRail
          customerOptions={customers.map((customer) => ({
            key: customer.key,
            nickname: customer.nickname,
            name: customer.name,
            phone: customer.phone,
          }))}
        />
      </div>

      {showBlockedCustomers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-ink-soft)]/35 px-4">
          <div ref={blockedListRef} role="dialog" aria-modal="true" aria-label="차단 목록" tabIndex={-1} style={{ outline: "none" }} className="max-h-[84dvh] w-full max-w-[720px] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <div className="text-[12px] font-black tracking-[0.18em] text-danger-tx">BLOCKED CUSTOMERS</div>
                <h2 className="mt-1 text-2xl font-black tracking-[-0.04em] text-ink">
                  차단 고객 목록 {blockedTotalCount.toLocaleString("ko-KR")}명
                </h2>
                <p className="mt-1 text-sm font-bold text-ink-soft">
                  현재 주문 데이터와 차단 저장 결과 기준으로 표시합니다.
                </p>
              </div>

              <button
                type="button"
                onClick={closeBlockedList}
                aria-label="차단 목록 닫기"
                className="min-h-11 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-black text-ink-soft hover:bg-surface-2"
              >
                닫기
              </button>
            </div>

            <div className="mt-4 rounded-2xl border border-line bg-surface-2 p-3">
              <div className="grid gap-2 md:grid-cols-[1fr_96px_96px]">
                <input
                  value={blockedCustomerKeywordDraft}
                  onChange={(event) => setBlockedCustomerKeywordDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      setBlockedCustomerKeyword(blockedCustomerKeywordDraft);
                      setBlockedCustomerPage(1);
                    }
                  }}
                  placeholder="닉네임 / 이름 / 전화번호 / 주소 / 차단사유 검색"
                  className="h-11 rounded-xl border border-line bg-surface px-3 text-sm font-black text-ink outline-none focus:border-danger-tx/35 focus:ring-4 focus:ring-[var(--color-danger-tx)]/25"
                />

                <button
                  type="button"
                  onClick={() => {
                    setBlockedCustomerKeyword(blockedCustomerKeywordDraft);
                    setBlockedCustomerPage(1);
                  }}
                  className="h-11 rounded-xl bg-rose-deep px-3 text-sm font-black text-white transition hover:opacity-90"
                >
                  검색
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBlockedCustomerKeywordDraft("");
                    setBlockedCustomerKeyword("");
                    setBlockedCustomerPage(1);
                  }}
                  className="h-11 rounded-xl border border-line bg-surface px-3 text-sm font-black text-ink-soft hover:bg-surface-2"
                >
                  초기화
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-ink-mute">
                  현재페이지 {visibleBlockedCustomerRows.length.toLocaleString("ko-KR")}명 · 검색결과{" "}
                  {filteredBlockedTotalCount.toLocaleString("ko-KR")}명 / 전체 {blockedTotalCount.toLocaleString("ko-KR")}명
                </div>

                {/* [2026-09-08] 한 페이지에 다 들어가면 「몇 개 보기」·페이지 버튼은 눌러도 변화가 없다 → 감춘다 */}
                <div className={`flex flex-wrap items-center gap-2 ${blockedCustomerTotalPages <= 1 ? "hidden" : ""}`}>
                  <select
                    value={blockedCustomerPageSize}
                    onChange={(event) => {
                      setBlockedCustomerPageSize(Number(event.target.value));
                      setBlockedCustomerPage(1);
                    }}
                    className="ru-select ru-input-sm"
                  >
                    <option value={10}>10개씩</option>
                    <option value={20}>20개씩</option>
                    <option value={50}>50개씩</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setBlockedCustomerPage(Math.max(1, safeBlockedCustomerPage - 1))}
                    disabled={safeBlockedCustomerPage <= 1}
                    className="h-9 rounded-xl border border-line bg-surface px-3 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:opacity-40"
                  >
                    이전
                  </button>

                  <div className="ru-badge ru-badge-rose h-9 px-3 py-2">
                    {safeBlockedCustomerPage} / {blockedCustomerTotalPages}
                  </div>

                  <button
                    type="button"
                    onClick={() => setBlockedCustomerPage(Math.min(blockedCustomerTotalPages, safeBlockedCustomerPage + 1))}
                    disabled={safeBlockedCustomerPage >= blockedCustomerTotalPages}
                    className="h-9 rounded-xl border border-line bg-surface px-3 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:opacity-40"
                  >
                    다음
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              {blockedTotalCount === 0 ? (
                <div className="rounded-2xl border border-line bg-surface-2 px-4 py-8 text-center text-sm font-black text-ink-mute">
                  차단 고객이 없습니다.
                </div>
              ) : filteredBlockedTotalCount === 0 ? (
                <div className="rounded-2xl border border-line bg-surface-2 px-4 py-8 text-center text-sm font-black text-ink-mute">
                  검색 결과가 없습니다.
                </div>
              ) : (
                <>
                  {visibleStandalonePhoneBlocks.map((block) => {
                    const cardKey = `phone-block-${digitsOnly(block.phone)}`;
                    const open = expandedBlocks.includes(cardKey);
                    const parts = parseBlockReason(block.reason);
                    const blockedAt = clean(block.updated_at) || clean(block.created_at);
                    return (
                      <div key={cardKey} className="overflow-hidden rounded-2xl border border-danger-tx bg-surface">
                        <BlockedCardHead
                          title="전화번호 전용 차단"
                          sub={formatPhone(block.phone)}
                          blockedAt={blockedAt}
                          parts={parts}
                          summary={blockReasonSummary(block.reason)}
                          open={open}
                          onToggle={() => toggleExpandedBlock(cardKey)}
                        />
                        {open ? (
                          <BlockedCardBody parts={parts} address="">
                            <button
                              type="button"
                              onClick={() =>
                                handleCustomerBlockButton({
                                  key: cardKey,
                                  nickname: "전화번호 전용",
                                  name: "-",
                                  phone: block.phone,
                                  address: "",
                                  orderCount: 0,
                                  totalAmount: 0,
                                  paidAmount: 0,
                                  paidCount: 0,
                                  unpaidCount: 0,
                                  manualNeededCount: 0,
                                  latestOrderAt: "",
                                  joinedAt: "",
                                  lastLoginAt: "",
                                  blocked: true,
                                  blockReason: block.reason,
                                  orders: [],
                                  kakaoId: "",
                                  kakaoProfileImage: "",
                                  liveAlertOptin: null,
                                })
                              }
                              disabled={blockSaving}
                              className="h-10 rounded-xl border border-line bg-surface px-3 text-[12px] font-black text-ink-soft hover:bg-surface-2 disabled:opacity-50"
                            >
                              차단해제
                            </button>
                          </BlockedCardBody>
                        ) : null}
                      </div>
                    );
                  })}

                  {visibleBlockedCustomers.map((customer) => {
                    const cardKey = `blocked-${customer.key}`;
                    const open = expandedBlocks.includes(cardKey);
                    const parts = parseBlockReason(customer.blockReason);
                    const blockedAt = blockedAtByPhone.get(digitsOnly(customer.phone)) || "";
                    return (
                      <div key={cardKey} className="overflow-hidden rounded-2xl border border-danger-tx bg-surface">
                        <BlockedCardHead
                          title={customer.nickname}
                          sub={`${customer.name} · ${formatPhone(customer.phone)}`}
                          blockedAt={blockedAt}
                          parts={parts}
                          summary={blockReasonSummary(customer.blockReason)}
                          open={open}
                          onToggle={() => toggleExpandedBlock(cardKey)}
                        />
                        {open ? (
                          <BlockedCardBody parts={parts} address={customer.address}>
                            <button
                              type="button"
                              onClick={() => {
                                openDetail(customer);
                                setShowBlockedCustomers(false);
                              }}
                              className="h-10 rounded-xl border border-line bg-surface px-3 text-[12px] font-black text-ink hover:bg-surface-2"
                            >
                              회원 상세
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCustomerBlockButton(customer)}
                              disabled={blockSaving}
                              className="h-10 rounded-xl border border-line bg-surface px-3 text-[12px] font-black text-ink-soft hover:bg-surface-2 disabled:opacity-50"
                            >
                              차단해제
                            </button>
                          </BlockedCardBody>
                        ) : null}
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <CustomerDetailDrawer
        key={selectedCustomer?.key || "closed"}
        customer={selectedCustomer ? (customers.find(c=>c.key===selectedCustomer.key)||selectedCustomer) : null}
        profile={selectedProfile}
        page={detailPage}
        setPage={setDetailPage}
        onClose={() => { setSelectedCustomer(null); setSelectedProfile(null); }}
        onBlockAction={handleCustomerBlockButton}
        onEditBlockReason={(c) => setBlockModalTarget(c)}
        blockedAt={selectedCustomer ? (blockedAtByPhone.get(digitsOnly(selectedCustomer.phone)) || "") : ""}
        blockSaving={blockSaving}
        blockStatus={blockLoadStatus}
        onSaved={() => { setReloadTick((tick) => tick + 1); }}
      />

      <AdminLiveCustomerBlockReasonModal
        open={Boolean(blockModalTarget)}
        nickname={blockModalTarget?.nickname || ""}
        name={blockModalTarget?.name || ""}
        phone={blockModalTarget?.phone || ""}
        kakaoId={blockModalTarget?.kakaoId || ""}
        defaultReason={blockModalTarget?.blockReason || ""}
        saving={blockSaving}
        errorMessage={blockErrorMessage}
        onClose={() => {
          if (!blockSaving) {
            setBlockModalTarget(null);
            setBlockErrorMessage("");
          }
        }}
        onSubmit={submitCustomerBlockReason}
      />
        </div>
      </div>
    </div>
  );
}
