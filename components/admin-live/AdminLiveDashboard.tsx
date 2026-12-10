"use client";
const LIVE_ORDER_AUTO_REFRESH_ENABLED = true;
const LIVE_ORDER_BANKDA_EVENT_REFRESH_ENABLED = true;

const maybeSetLiveOrderAutoRefreshInterval = (
  handler: Parameters<typeof window.setInterval>[0],
  timeout?: number,
): number | null => {
  if (!LIVE_ORDER_AUTO_REFRESH_ENABLED) return null;
  return window.setInterval(handler, timeout);
};

const clearLiveOrderAutoRefreshInterval = (intervalId: number | null) => {
  if (intervalId !== null) window.clearInterval(intervalId);
};


import { showAdminConfirm } from "@/lib/adminConfirm";
import { showAdminToast } from "@/lib/adminToast";
import { primeAdminVoice, playOrderAlert, playDepositAlert } from "@/lib/adminVoice";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { subscribeLiveEvents } from "@/lib/liveEvents";
import AdminLiveCustomersPanel from "./AdminLiveCustomersPanel";
import AdminLivePaymentPanel from "./AdminLivePaymentPanel";
import AdminLiveSideDrawer from "./AdminLiveSideDrawer";
import AdminLiveAssistantDrawer from "./AdminLiveAssistantDrawer";
import AdminQuickPalette, { type PaletteCustomerRef } from "./AdminQuickPalette";
import AdminTodoDrawer from "./AdminTodoDrawer";
import { useTodoCounts } from "@/lib/adminTodoClient";
import YoutubeChatLogDrawer from "./YoutubeChatLogDrawer";
import { resolveAdminLiveDestination, transitionAdminLiveDrawer, resolveDrawerOrder, type AdminLiveDrawerState } from "./adminLiveDrawerState";
import AdminLiveSettlementPanel from "./AdminLiveSettlementPanel";
import AdminLiveSettingsPanel from "./AdminLiveSettingsPanel";
import AdminLiveSidebar from "./AdminLiveSidebar";
import LiveHeader from "./LiveHeader";
import LiveStatsCards from "./LiveStatsCards";
import TelegramReportSendModal from "./TelegramReportSendModal";
import { buildPulledVirtualOrders, ordersWithMovedForAllView, originalOrderIdOf, pulledOrdersForView, wholeMovedGroupIds } from "./liveOrderPickPull";
import { pullTargetLabelForBroadcast, pullTargetLabelForDate, type PickPullView } from "@/lib/orderPickPull";
import LiveStatsPanel from "./LiveStatsPanel";
import SalesAnalysisPanel from "./SalesAnalysisPanel";
import LiveIssueRailPanel from "./LiveIssueRailPanel";
import LiveBroadcastEndSummaryModal, { type LiveBroadcastEndMission, type LiveBroadcastEndSummary } from "./LiveBroadcastEndSummaryModal";
// [2026-09-08 4단계-B] 방송 시작 확인창(미션 설정 포함) + 콘솔 미션 게이지
import LiveBroadcastStartModal, { type BroadcastStartConfirmInput } from "./LiveBroadcastStartModal";
import LiveMissionGauge from "./LiveMissionGauge";
import LiveOrderTable, { isUnmatchedLiveDeposit, type LiveOrderFilters } from "./LiveOrderTable";
import LiveOrderDetailDrawer from "./LiveOrderDetailDrawer";
import LiveFloatingMatchPanel from "./LiveFloatingMatchPanel";
import CanceledDepositAlerts from "./CanceledDepositAlerts";
import { orderMatchesKeyword } from "@/lib/orderKeywordSearch";
import AdminLiveDepositModeChips from "./AdminLiveDepositModeChips";
import {
  activateBroadcast,
  endAdminLiveBroadcast,
  getActiveBroadcast,
  getShopOpen,
  isOrderInsideBroadcastTime,
  loadAdminLiveBroadcasts,
  setBroadcastWidgetCard,
  setBroadcastPaused,
  isBroadcastPausedNow,
  setBroadcastFeedPin,
  setShopOpen,
  updateAdminLiveBroadcast,
  type AdminLiveBroadcast,
} from "./liveBroadcastController";
import type { DepositRow, OrderGroup, OrderRow } from "@/lib/admin-v2/types";
import { ADMIN_LIVE_SUB_TABS, getAdminLiveTopMenu, isAdminLiveMenuKey, topMenuOf, type AdminLiveMenuKey } from "./adminLiveMenu";
// [2026-09-08 5단계 · 레이아웃 B] 오른쪽 접이식 방송 레일
import AdminLiveBroadcastRail from "./AdminLiveBroadcastRail";
import AdminLiveBottomNav from "./AdminLiveBottomNav";
import VisitStatsView from "./VisitStatsView";
import type { LiveOrder } from "./types";
import {
  buildAdminLiveOrderGroups,
  sortLiveOrdersByCreatedDesc,
  toAdminLiveOrder,
} from "./liveOrderAdapter";
import { useAutoBankdaPaymentSync } from "./useAutoBankdaPaymentSync";
import AdminLiveQuickProductDrawer from "./AdminLiveQuickProductDrawer";
import AdminLiveProductManagePopup, { type ProductManageTab } from "./AdminLiveProductManagePopup";
import AdminLiveCardPayPopup from "./AdminLiveCardPayPopup";
import AdminLiveEventRoulettePanel from "./AdminLiveEventRoulettePanel";
import type { EventWinnerCustomerRef } from "@/lib/eventCustomGift";
import { ADMIN_PREVIEW_DEFAULTS, readAdminUiPreview } from "@/lib/adminUiSwitch";
import {
  alwaysOrderFilterValue,
  buildAlwaysOrderOptions,
  getAlwaysOrderDateFromFilter,
  getAlwaysOrderDateKey,
  isAlwaysOrderLike,
} from "./alwaysOrderDateUtils";

type VideoRatio = "vertical" | "wide" | "auto";

const DEFAULT_FILTERS: LiveOrderFilters = {
  broadcast: "all",
  scope: "all",
  date: "all",
  customStartDate: "",
  customEndDate: "",
  status: "all",
  keyword: "",
};

// 실시간 주문서 필터를 새로고침 사이에 보존하기 위한 sessionStorage 키(보기 상태 전용).
const LIVE_ORDERS_FILTERS_KEY = "ruru_live_orders_filters";

function toDateKey(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMonthDay(value?: string | null) {
  const date = value ? new Date(value) : new Date();

  if (!Number.isFinite(date.getTime())) {
    const now = new Date();
    return `${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  }

  return `${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function formatKoreanWeekday(value?: string | null) {
  const date = value ? new Date(value) : new Date();
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

  if (!Number.isFinite(date.getTime())) {
    return weekdays[new Date().getDay()];
  }

  return weekdays[date.getDay()];
}

function stripExistingBroadcastPrefix(title: string) {
  return title
    .replace(/^\d{4}\s*(일요일|월요일|화요일|수요일|목요일|금요일|토요일)\s*/u, "")
    .replace(/^\d{4}\s*/u, "")
    .trim();
}

function formatBroadcastDisplayTitle(broadcast: AdminLiveBroadcast | null | undefined) {
  const baseDate = broadcast?.started_at || broadcast?.created_at || null;
  const mmdd = formatMonthDay(baseDate);
  const weekday = formatKoreanWeekday(baseDate);
  const rawTitle = String(broadcast?.public_title || broadcast?.admin_subtitle || "").trim();
  const cleanedTitle = stripExistingBroadcastPrefix(rawTitle) || "방송";

  return `${mmdd}(${weekday}) ${cleanedTitle}`;
}

function todayAlwaysOrderLabel() {
  return `${formatMonthDay()}(${formatKoreanWeekday()}) 공구·상시주문`;
}

function isPaid(order: LiveOrder) {
  return ["paid", "auto_paid", "manual_paid", "card_paid"].includes(order.paymentStatus);
}

function matchesStatus(order: LiveOrder, status: LiveOrderFilters["status"]) {
  if (status === "all") return true;
  if (status === "unpaid") return ["unpaid", "manual_match_needed", "card_unpaid"].includes(order.paymentStatus);
  if (status === "paid") return isPaid(order);
  if (status === "bank_paid") return ["paid", "auto_paid", "manual_paid"].includes(order.paymentStatus) && order.paymentMethod === "무통장입금";
  if (status === "ready") {
    // [2026-11-26 VER3] 출고대기: 결제완료 + 아직 택배출고 아님 (표시 필터)
    if (!isPaid(order)) return false;
    const ship = String((order as { shippingStatus?: unknown }).shippingStatus || "").trim();
    return !(/출고|발송|배송/.test(ship) && !/대기/.test(ship));
  }
  if (status === "shipped") {
    // 출고완료: 배송상태에 '출고/발송/배송' 포함 + '대기' 아님 (주문/입금/금액 로직과 무관한 표시 필터)
    const ship = String((order as { shippingStatus?: unknown }).shippingStatus || "").trim();
    return /출고|발송|배송/.test(ship) && !/대기/.test(ship);
  }
  return order.paymentStatus === status;
}

function localDateKey(value: string | null | undefined) {
  if (!value) return "";

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");

  return `${yyyy}-${mm}-${dd}`;
}

function normalizeDateInput(value: string) {
  const nextValue = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(nextValue) ? nextValue : "";
}

function matchesDate(order: LiveOrder, filters: LiveOrderFilters) {
  const dateFilter = filters.date;

  if (dateFilter === "all") return true;

  const orderDateKey = localDateKey(order.createdAt);
  if (!orderDateKey) return false;

  if (dateFilter === "custom") {
    const startDate = normalizeDateInput(filters.customStartDate);
    const endDate = normalizeDateInput(filters.customEndDate);

    if (!startDate && !endDate) return true;
    if (startDate && orderDateKey < startDate) return false;
    if (endDate && orderDateKey > endDate) return false;

    return true;
  }

  const now = new Date();
  const todayKey = localDateKey(now.toISOString());

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = localDateKey(yesterday.toISOString());

  if (dateFilter === "today") return orderDateKey === todayKey;
  if (dateFilter === "yesterday") return orderDateKey === yesterdayKey;

  const orderDate = new Date(order.createdAt || orderDateKey);
  if (!Number.isFinite(orderDate.getTime())) return false;

  if (dateFilter === "7days") {
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(now.getDate() - 7);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    return orderDate >= sevenDaysAgo;
  }

  if (dateFilter === "month") {
    return orderDate.getFullYear() === now.getFullYear() && orderDate.getMonth() === now.getMonth();
  }

  if (dateFilter === "lastmonth") {
    // 지난 달(전월) 1일~말일. 연초(1월)면 작년 12월로 넘어간다.
    const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return (
      orderDate.getFullYear() === lastMonthDate.getFullYear() &&
      orderDate.getMonth() === lastMonthDate.getMonth()
    );
  }

  return true;
}

function buildCriteriaLabel(filters: LiveOrderFilters) {
  const parts: string[] = [];

  if (filters.broadcast === "all") parts.push("방송 전체보기");
  else if (filters.broadcast === "none") parts.push(todayAlwaysOrderLabel());
  else parts.push("선택 방송");

  const dateLabelMap: Record<LiveOrderFilters["date"], string> = {
    all: "날짜 전체보기",
    today: "오늘",
    yesterday: "어제",
    "7days": "최근 7일",
    month: "이번 달",
    lastmonth: "지난 달",
    custom:
      filters.customStartDate || filters.customEndDate
        ? `기간 선택 ${filters.customStartDate || "시작일"}~${filters.customEndDate || "종료일"}`
        : "기간 선택",
  };
  parts.push(dateLabelMap[filters.date]);

  const statusLabelMap: Record<LiveOrderFilters["status"], string> = {
    all: "상태 전체보기",
    ready: "출고대기",
    unpaid: "미결제",
    paid: "결제완료",
    manual_match_needed: "매칭필요",
    bank_paid: "입금확인",
    card_paid: "카드결제완료",
    card_unpaid: "카드미결제",
    canceled: "주문서취소",
    shipped: "택배출고",
  };
  parts.push(statusLabelMap[filters.status]);

  if (filters.keyword.trim()) parts.push(`검색: ${filters.keyword.trim()}`);

  return parts.join(" · ");
}

// [2026-09-09 사장님 지적] 「작은 한정된 공간 안에서 스크롤을 움직이면서 봐야 한다는 자체가 숨막힌다」
//   그래서 «화면 안 스크롤(중첩 스크롤)»을 전 메뉴에서 없앤다.
//   · 예전: 바깥을 h-screen 으로 잠그고 각 화면에 자체 스크롤을 줬다 → 표가 몇 줄만 보임 + 스크롤바 2개
//   · 지금: 페이지가 통째로 스크롤한다(스크롤바 1개). 표는 내용만큼 길어진다.
//     사이드바와 오른쪽 방송레일은 원래 fixed 라 항상 화면 전체 높이 — 바닥 선은 그대로 맞는다.
//   (Shopify 관리자·스마트스토어 판매관리도 목록 화면은 전부 이 방식이다)
//   화면 틀은 이제 높이를 «정하지 않는다». 내용이 정한다.
const SCREEN_SHELL_HEIGHT = "";

// [2026-09-08] ?panel= 은 adminLiveMenu 의 화면 키 전부 허용(옛 주소 그대로 열림)
function isMenuKeyForUrl(value: string | null): value is AdminLiveMenuKey {
  return isAdminLiveMenuKey(value);
}

const ADMIN_SCREEN_KEY = "ruru_admin_screen";
const ADMIN_CUST_TAB_KEY = "ruru_admin_cust_tab";

function readMenuFromUrl(): AdminLiveMenuKey {
  if (typeof window === "undefined") return "orders";

  const params = new URLSearchParams(window.location.search);
  const panel = params.get("panel");

  // [2026-10-21 a4-1] 첫 화면 = 주문·입금(실시간 주문). 「방송」 메뉴 삭제 → ?panel=broadcast 는 주문·입금 + 방송 관리 창
  // [2026-11-27 사장님 요청] 같은 탭에서 새로고침하면 보던 화면 그대로(sessionStorage — 화면 기억일 뿐, 새 탭은 주문·입금)
  if (!isMenuKeyForUrl(panel)) {
    try {
      const saved = window.sessionStorage.getItem(ADMIN_SCREEN_KEY);
      if (saved && isAdminLiveMenuKey(saved) && saved !== "chatorder") return saved;
    } catch {}
    return "orders";
  }
  // [2026-10-21] 시스템 점검 화면은 메뉴에서 뺐다 → 옛 주소 ?panel=audit 는 설정으로
  if (panel === "audit") return "settings";
  if (panel === "broadcast") return "orders";
  if (panel === "chatorder") return "orders"; // [2026-11-27] 채팅주문 대기열 뺌
  return panel;
}

function readBroadcastManageFromUrl(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("panel") === "broadcast";
}


const BROADCAST_END_PAID_STATUSES = ["paid", "auto_paid", "manual_paid", "card_paid"];

function broadcastEndMoneyAmount(order: LiveOrder) {
  if (order.paymentStatus === "card_paid" && Number(order.cardPaymentTotalAmount || 0) > 0) {
    return Number(order.cardPaymentTotalAmount || 0);
  }

  return Number(order.totalAmount || 0);
}

function isBroadcastEndPaid(order: LiveOrder) {
  return BROADCAST_END_PAID_STATUSES.includes(order.paymentStatus);
}

function isBroadcastEndCanceled(order: LiveOrder) {
  return order.paymentStatus === "canceled";
}

function isExcludedFromSettlement(order: LiveOrder) {
  return order.excludeFromSettlement === true;
}

function normalizeBroadcastEndPhone(value: unknown) {
  return String(value ?? "").replace(/\D/g, "");
}

function formatBroadcastEndDate(value: string | null | undefined) {
  if (!value) return "-";

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";

  return date.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

function formatBroadcastEndTime(value: string | null | undefined) {
  if (!value) return "-";

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";

  return date.toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBroadcastEndDuration(startValue: string | null | undefined, endValue: string | null | undefined) {
  const startTime = startValue ? new Date(startValue).getTime() : NaN;
  const endTime = endValue ? new Date(endValue).getTime() : NaN;

  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime < startTime) {
    return "-";
  }

  const totalMinutes = Math.max(0, Math.round((endTime - startTime) / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours <= 0) return `${minutes.toLocaleString("ko-KR")}분`;
  return `${hours.toLocaleString("ko-KR")}시간 ${minutes.toLocaleString("ko-KR")}분`;
}

function isOrderInsideBroadcastEndSummary(order: LiveOrder, broadcast: AdminLiveBroadcast, endedAtIso: string) {
  if (order.broadcastId && String(order.broadcastId) === String(broadcast.id)) return true;

  const startValue = broadcast.started_at || broadcast.created_at || null;
  const orderTime = order.createdAt ? new Date(order.createdAt).getTime() : NaN;
  const startTime = startValue ? new Date(startValue).getTime() : NaN;
  const endTime = new Date(endedAtIso).getTime();

  if (!Number.isFinite(orderTime) || !Number.isFinite(startTime) || !Number.isFinite(endTime)) return false;

  return orderTime >= startTime && orderTime <= endTime;
}

function buildLiveBroadcastEndSummary({
  broadcast,
  orders,
  endedAtIso,
}: {
  broadcast: AdminLiveBroadcast;
  orders: LiveOrder[];
  endedAtIso: string;
}): LiveBroadcastEndSummary {
  const startValue = broadcast.started_at || broadcast.created_at || null;
  const broadcastOrders = orders.filter((order) => !isExcludedFromSettlement(order) && isOrderInsideBroadcastEndSummary(order, broadcast, endedAtIso));
  const activeOrders = broadcastOrders.filter((order) => !isBroadcastEndCanceled(order));
  const canceledOrders = broadcastOrders.filter(isBroadcastEndCanceled);
  const paidOrders = activeOrders.filter(isBroadcastEndPaid);
  const unpaidOrders = activeOrders.filter((order) => !isBroadcastEndPaid(order));
  const bankPaidOrders = paidOrders.filter((order) => order.paymentMethod === "무통장입금");
  const cardPaidOrders = paidOrders.filter((order) => order.paymentMethod === "카드결제" || order.paymentStatus === "card_paid");

  const currentPhones = Array.from(
    new Set(activeOrders.map((order) => normalizeBroadcastEndPhone(order.phone)).filter(Boolean))
  );

  const startTime = startValue ? new Date(startValue).getTime() : NaN;
  const previousPhones = new Set(
    orders
      .filter((order) => {
        if (isExcludedFromSettlement(order)) return false;
        const orderTime = order.createdAt ? new Date(order.createdAt).getTime() : NaN;
        return Number.isFinite(startTime) && Number.isFinite(orderTime) && orderTime < startTime;
      })
      .map((order) => normalizeBroadcastEndPhone(order.phone))
      .filter(Boolean)
  );

  const existingMemberCount = currentPhones.filter((phone) => previousPhones.has(phone)).length;
  const newMemberCount = Math.max(0, currentPhones.length - existingMemberCount);

  const sum = (list: LiveOrder[]) => {
    return list.reduce((total, order) => total + broadcastEndMoneyAmount(order), 0);
  };

  return {
    title: broadcast.public_title || broadcast.admin_subtitle || "루루동이LIVE",
    broadcastDateText: formatBroadcastEndDate(startValue || endedAtIso),
    startTimeText: formatBroadcastEndTime(startValue),
    endTimeText: formatBroadcastEndTime(endedAtIso),
    durationText: formatBroadcastEndDuration(startValue, endedAtIso),
    orderCount: broadcastOrders.length,
    activeOrderCount: activeOrders.length,
    canceledCount: canceledOrders.length,
    paidCount: paidOrders.length,
    paidAmount: sum(paidOrders),
    bankPaidCount: bankPaidOrders.length,
    bankPaidAmount: sum(bankPaidOrders),
    cardPaidCount: cardPaidOrders.length,
    cardPaidAmount: sum(cardPaidOrders),
    unpaidCount: unpaidOrders.length,
    unpaidAmount: sum(unpaidOrders),
    buyerCount: currentPhones.length,
    existingMemberCount,
    newMemberCount,
    visitorText: "접속 기록 확인 중",
    memberBasisText: "현재 불러온 주문 이력 기준",
  };
}


function buildLiveBroadcastEndPreviewSummary(): LiveBroadcastEndSummary {
  const endedAt = new Date();
  const startedAt = new Date(endedAt.getTime() - 1000 * 60 * 194);

  return {
    title: "미리보기 방송종료 요약",
    broadcastDateText: formatBroadcastEndDate(startedAt.toISOString()),
    startTimeText: formatBroadcastEndTime(startedAt.toISOString()),
    endTimeText: formatBroadcastEndTime(endedAt.toISOString()),
    durationText: formatBroadcastEndDuration(startedAt.toISOString(), endedAt.toISOString()),
    orderCount: 28,
    activeOrderCount: 27,
    canceledCount: 1,
    paidCount: 24,
    paidAmount: 1847000,
    bankPaidCount: 19,
    bankPaidAmount: 1462000,
    cardPaidCount: 5,
    cardPaidAmount: 385000,
    unpaidCount: 3,
    unpaidAmount: 214000,
    buyerCount: 18,
    existingMemberCount: 11,
    newMemberCount: 7,
    visitorText: "미리보기 샘플 · 실제 방문 기록 아님",
    memberBasisText: "미리보기 샘플",
  };
}


async function saveLiveBroadcastEndReport({
  broadcast,
  summary,
  endedAtIso,
}: {
  broadcast: AdminLiveBroadcast;
  summary: LiveBroadcastEndSummary;
  endedAtIso: string;
}) {
  const response = await fetch("/api/admin-live/broadcast-end-reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      broadcastId: broadcast.id,
      broadcastTitle: summary.title,
      startedAt: broadcast.started_at || broadcast.created_at || null,
      endedAt: endedAtIso,

      orderCount: summary.orderCount,
      activeOrderCount: summary.activeOrderCount,
      canceledCount: summary.canceledCount,

      paidCount: summary.paidCount,
      paidAmount: summary.paidAmount,

      bankPaidCount: summary.bankPaidCount,
      bankPaidAmount: summary.bankPaidAmount,

      cardPaidCount: summary.cardPaidCount,
      cardPaidAmount: summary.cardPaidAmount,

      unpaidCount: summary.unpaidCount,
      unpaidAmount: summary.unpaidAmount,

      buyerCount: summary.buyerCount,
      existingMemberCount: summary.existingMemberCount,
      newMemberCount: summary.newMemberCount,

      visitorCount: null,
      visitorNote: summary.visitorText,
    }),
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok || payload?.ok !== true) {
    throw new Error(payload?.message || "방송종료 리포트 저장 실패");
  }

  return payload.report;
}

export default function AdminLiveDashboard() {
  const [productHeaderTarget,setProductHeaderTarget]=useState<HTMLDivElement|null>(null);
  const [activeMenu, setActiveScreen] = useState<AdminLiveMenuKey>(() => resolveAdminLiveDestination(readMenuFromUrl()).screen);
  const [drawer, setDrawer] = useState<AdminLiveDrawerState>(() => resolveAdminLiveDestination(readMenuFromUrl()).drawer);
  // [2026-10-21 a4-1] 방송 관리 창(제목·URL·방송 화면 공지·알림 발송·상품 카드·쇼핑몰 열림) — 사이드바 방송 카드 「방송 관리」로 연다
  const [broadcastManageOpen, setBroadcastManageOpen] = useState<boolean>(() => readBroadcastManageFromUrl());
  // [2026-10-22 AI 비서 1단계] 「비서」 창(손님·주문·상품 찾기, 읽기 전용)
  const [assistantOpen, setAssistantOpen] = useState(false);
  // [2026-12-10] 어디서든 검색창(⌘K / Ctrl+K) — 손님·주문·고객이슈·메모 찾기 + 메모로 저장
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [todoOpen, setTodoOpen] = useState(false);
  const [paletteWriting, setPaletteWriting] = useState(false);
  const todoCounts = useTodoCounts();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K" || e.code === "KeyK")) {
        e.preventDefault();
        setPaletteWriting(false);
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // [2026-10-21 a4-3] 입금내역 상세 → 입금매칭 창을 그 입금으로 열 때 넘길 값(열 때 1번 읽고 닫으면 비움)
  const [matchInitial, setMatchInitial] = useState<{ depositId: number | null; search: string } | null>(null);
  const settingsGuardRef=useRef<null|(()=>Promise<boolean>)>(null);
  const registerSettingsGuard=useCallback((guard:null|(()=>Promise<boolean>))=>{settingsGuardRef.current=guard;},[]);
  const setActiveMenu = (menu: AdminLiveMenuKey) => {
    void (async()=>{
      if(activeMenu==="settings" && menu!=="settings" && settingsGuardRef.current && !(await settingsGuardRef.current())) return;
      const destination = resolveAdminLiveDestination(menu);
      setActiveScreen(destination.screen);
      setDrawer(destination.drawer);
    })();
  };
  const [customersInitialTab, setCustomersInitialTab] = useState<"members" | "ai-members" | "issues" | "chatlog" | "loyalty" | "link">(() => {
    if (typeof window === "undefined") return "members";
    try {
      const t = window.sessionStorage.getItem(ADMIN_CUST_TAB_KEY);
      if (t === "members" || t === "issues" || t === "chatlog" || t === "loyalty" || t === "link") return t;
    } catch {}
    return "members";
  });
  // [2026-10-21 a3-2] 계정 잇기 대기 수 — 상단 탭 배지용(패널이 알려줌)
  const [customersLinkPendingCount, setCustomersLinkPendingCount] = useState(0);
  // [2026-09-25] 고객·이슈 패널의 «현재» 탭 — 「고객이슈」 탭이면 위쪽 미해결 알림 띠를 숨긴다(중복 표시 방지).
  const [customersActiveTab, setCustomersActiveTab] = useState<"members" | "ai-members" | "issues" | "chatlog" | "loyalty" | "link" | "refund">("members");
  // [2026-09-21] 「바로 처리 →」 를 누른 «시각». 탭 이름만 넘기면 두 번째 클릭부터 안 먹는다
  //   (같은 값이라 화면이 바뀐 걸 모른다). 시각은 누를 때마다 달라지므로 매번 확실히 열린다.
  const [customersOpenTabAt, setCustomersOpenTabAt] = useState(0);
  const [eventCustomerRef, setEventCustomerRef] = useState<EventWinnerCustomerRef | null>(null);
  const [eventCustomerOpenAt, setEventCustomerOpenAt] = useState(0);
  // 고객이슈 미해결 건수 — 위 알림 띠가 읽은 값을 탭 배지에도 그대로 쓴다(조회 1번).
  const [openIssueCount, setOpenIssueCount] = useState(0);
  // [2026-09-08 5단계] 오른쪽 방송 레일 열림 — null 이면 "방송 중이면 열림, 아니면 접힘"(자동), 손잡이를 누르면 고정
  // [2026-09-08 사장님 지적] 「새로고침할 때마다 방송화면·채팅창이 자꾸 저절로 뜬다」
  //   원인: 열림 여부를 기억하지 않고 «방송 중이면 무조건 열림»으로 짰다(railOpenChoice ?? 방송중).
  //   수정: 사장님이 접으면 접힌 채로, 펼치면 펼친 채로 «기억»한다. 기본값은 접힘.
  const RAIL_KEY = "ruru_admin_rail_open";
  const [railOpenChoice, setRailOpenChoice] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try { return window.localStorage.getItem(RAIL_KEY) === "1"; } catch { return false; }
  });
  const setRailOpen = (next: boolean) => {
    setRailOpenChoice(next);
    try { window.localStorage.setItem(RAIL_KEY, next ? "1" : "0"); } catch { /* 무시 */ }
  };
  // 라이트/다크 테마 토글 — 관리자 루트에만 .dark 부여(다른 페이지 영향 0). localStorage 기억.
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    try {
      // [2026-11-27 사장님] 다크 모드 버튼 뺌 — 예전에 다크로 저장한 브라우저도 밝은 화면으로 되돌림
      if (localStorage.getItem("ruru_admin_theme") === "dark") localStorage.removeItem("ruru_admin_theme");
    } catch { /* 무시 */ }
  }, []);
  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try { localStorage.setItem("ruru_admin_theme", next); } catch { /* 무시 */ }
      return next;
    });
  };
  // [2026-10-21 a1-3] 관리자 새 색 미리보기 — ?preview=a1 켬 / ?preview=off 끔(그 브라우저만). 색 토큰만 바뀜(app/globals.css)
  const [previewA1, setPreviewA1] = useState<boolean>(ADMIN_PREVIEW_DEFAULTS.a1);
  useEffect(() => { setPreviewA1(readAdminUiPreview("a1")); }, []);
  // [2026-12-02 사장님 「유튜브 연결 안 끊기게」] 1분 기록기가 남긴 유튜브 연결 상태 — 끊기면 화면 위 빨간 띠(2분마다 가볍게 읽음, 구글 호출 없음)
  const [youtubeAuthDown, setYoutubeAuthDown] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch("/api/youtube/admin?state=1", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (alive) setYoutubeAuthDown(json?.auth?.ok === false);
      } catch { /* 네트워크 실패는 띠 판단에 안 씀 */ }
    };
    void check();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void check(); }, 120_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  // <html> 에 단다 — 바깥에 붙는 창(portal)·토스트도 같은 색을 받게. 관리자 화면을 떠나면 뗀다.
  useEffect(() => {
    document.documentElement.setAttribute("data-ruru-admin-ui", previewA1 ? "v2" : "v1");
    return () => document.documentElement.removeAttribute("data-ruru-admin-ui");
  }, [previewA1]);
  // 모바일 사이드바(드로어) 열림 상태 — 데스크탑(md+)에선 항상 보이므로 무관.
  const [navOpen, setNavOpen] = useState(false);
  // [2026-10-21 사장님] 화면에서 뺌·보존 — 정합성 점검 결과 창 state(runIntegrityCheck 와 함께 남겨 둠)
  /* eslint-disable @typescript-eslint/no-unused-vars */
  const [integrityOpen, setIntegrityOpen] = useState(false);
  const [integrityLoading, setIntegrityLoading] = useState(false);
  const [integrityResult, setIntegrityResult] = useState<any>(null);
  const [integrityRecentOnly, setIntegrityRecentOnly] = useState(true);
  const [auditExpanded, setAuditExpanded] = useState<Record<string, boolean>>({});
  /* eslint-enable @typescript-eslint/no-unused-vars */
  const [orders, setOrders] = useState<LiveOrder[]>([]);
  // [2026-09-13] 첫 조회가 끝났는지 — 아래 «자동입금확인 소리» 감지가 이 값을 봐야 해서 여기로 올렸다(선언 위치만 이동).
  const [loading, setLoading] = useState(true);
  // [2026-08-31 사장님 제보] 자동입금확인 소리가 아예 안 났다 — 소리 내던 LiveOpsStatusBox가
  //   화면 개편 때 빠지면서 기능째 사라져 있었음(실측: 어디에도 마운트 안 됨).
  //   → 항상 떠 있는 대시보드에서 감지: 주문 목록 갱신 시 "새로 자동입금확인된" 주문이 보이면 1회 알림.
  const knownAutoPaidRef = useRef<Set<string> | null>(null);
  const watchStartedAtRef = useRef(0);
  // [2026-12-04 사장님 「주문서 제출·카드결제 완료·무통장 수동·자동입금확인 때 소리가 잘 안 난다」]
  //   주문 띵동이 실시간 소식(INSERT) «하나에만» 기대고 있어, 소식이 끊기면(노트북 잠자기·연결 끊김) 목록엔 떠도 소리가 없었다.
  //   → 목록 갱신 때도 «처음 보는 최근 주문서»면 울린다. 실시간·목록 두 길이 같은 기록(아래 Set)을 봐서 한 주문서는 한 번만.
  const rungOrderGroupsRef = useRef<Set<string>>(new Set());
  const knownOrderGroupsRef = useRef<Set<string> | null>(null);
  const orderWatchStartedAtRef = useRef(0);
  useEffect(() => {
    // [2026-09-13 사장님 제보] 02:28:36 에 확인된 입금이 02:33 에 울렸다 — 그때 화면을 새로 열었기 때문.
    //   원인: 주문목록이 «빈 배열»인 채로 이 효과가 먼저 돌아 «첫 로드 기준»을 빈 목록으로 잡았다.
    //         그 뒤 진짜 목록이 들어오면 최근 5분 안에 확인된 건이 전부 «새 건»으로 보여 울렸다.
    //   수정: ① 첫 조회가 «끝난 뒤»에 기준을 잡고 ② 그 시각 이후에 확인된 건만 울린다(새로고침해도 지난 건은 조용).
    if (loading) return;
    // [2026-12-04 사장님] 자동입금확인뿐 아니라 무통장 수동 입금확인·카드결제 완료로 바뀐 순간에도 같은 입금 소리.
    //   판정은 화면 배지와 같은 paymentStatus 코드만 읽는다(돈·상태 변경 없음 — 소리 전용).
    const autoPaidRows = orders
      .filter((o) => o.paymentStatus === "auto_paid" || o.paymentStatus === "manual_paid" || o.paymentStatus === "card_paid")
      .map((o) => ({ id: String(o.id), paidAtFull: String(o.paidAtFull || "") }));
    if (knownAutoPaidRef.current === null) {
      knownAutoPaidRef.current = new Set(autoPaidRows.map((r) => r.id)); // 첫 로드 — 기존 건은 조용히 기억만
      watchStartedAtRef.current = Date.now();
      return;
    }
    const known = knownAutoPaidRef.current;
    const freshRows = autoPaidRows.filter((r) => !known.has(r.id));
    autoPaidRows.forEach((r) => known.add(r.id));
    if (freshRows.length === 0) return;
    // [2026-08-31 사장님 제보] 자동입금확인 안 됐는데 소리 남 — 기간·필터를 바꾸면
    //   예전부터 확인돼 있던 옛 주문이 "처음 보이는 것"으로 잡혀 울렸다.
    //   → 실제 확인시각(deposit_confirmed_at)이 최근 5분 이내인 건만 소리. 옛 건은 조용히 기억만.
    const FIVE_MIN = 5 * 60 * 1000;
    const now = Date.now();
    // 화면을 보기 시작한 뒤(watchStartedAt)에 확인된 건만 — 새로고침·필터변경으로 «지난 건»이 다시 울리는 것 차단.
    const sinceWatch = watchStartedAtRef.current - 5000; // 시계 오차 5초 여유
    const recentFresh = freshRows.filter((r) => {
      const t = new Date(r.paidAtFull).getTime();
      return Number.isFinite(t) && now - t < FIVE_MIN && t >= sinceWatch;
    });
    if (recentFresh.length === 0) return;
    try {
      if (window.localStorage.getItem("ruru_admin_sound_on") === "false") return;
    } catch { /* 무시 */ }
    playDepositAlert(recentFresh[0].id); // 띵동(크게) + 음성 "입금!" — 탭 2개여도 같은 건은 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, loading]);
  // [2026-12-04] 새 주문서 소리 — 목록 갱신 쪽 «보조 길». 실시간 소식으로 이미 울린 주문서(rungOrderGroupsRef)는 건너뛴다.
  //   화면을 연 뒤(orderWatchStartedAt)에 만들어진 최근 5분 주문서만 — 새로고침·필터 변경으로 지난 주문이 울리지 않게. 소리 전용.
  useEffect(() => {
    if (loading) return;
    const rows = orders.filter((o) => !o.pickPull && o.paymentStatus !== "canceled");
    if (knownOrderGroupsRef.current === null) {
      knownOrderGroupsRef.current = new Set(rows.map((o) => String(o.groupId || o.id)));
      orderWatchStartedAtRef.current = Date.now();
      return;
    }
    const known = knownOrderGroupsRef.current;
    const fresh = rows.filter((o) => !known.has(String(o.groupId || o.id)));
    rows.forEach((o) => known.add(String(o.groupId || o.id)));
    if (fresh.length === 0) return;
    const now = Date.now();
    const since = orderWatchStartedAtRef.current - 5000;
    const recent = fresh.filter((o) => {
      const t = new Date(String(o.createdAt || "")).getTime();
      return Number.isFinite(t) && now - t < 5 * 60 * 1000 && t >= since && !rungOrderGroupsRef.current.has(String(o.groupId || o.id));
    });
    if (recent.length === 0) return;
    recent.forEach((o) => rungOrderGroupsRef.current.add(String(o.groupId || o.id)));
    try {
      if (window.localStorage.getItem("ruru_admin_sound_on") === "false") return;
    } catch { /* 무시 */ }
    playOrderAlert(String(recent[0].groupId || recent[0].id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, loading]);
  // [표시 전용] 금액 단독 추천(amount_only_suggestions). 읽기 전용 dry_run으로만 채우며 확정/쓰기 없음.
  const [broadcasts, setBroadcasts] = useState<AdminLiveBroadcast[]>([]);
  const [broadcastProductCount, setBroadcastProductCount] = useState<number | null>(null);
  const [shopOpen, setShopOpenState] = useState(true);
  const [lastProductTab, setLastProductTab] = useState<ProductManageTab>("broadcast");
  const [lastProductSearch, setLastProductSearch] = useState("");
  const [savingBroadcast, setSavingBroadcast] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState("루루동이LIVE");
  const [broadcastYoutubeUrl, setBroadcastYoutubeUrl] = useState("");
  const [orderGroups, setOrderGroups] = useState<OrderGroup[]>([]);
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [cardPayOrder, setCardPayOrder] = useState<LiveOrder | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string>("");
  const orderDetailOpen = drawer.kind === "order";
  const matchPanelOpen = drawer.kind === "match";
  // [2026-10-21 입금 통합] 입금매칭·입금내역 = 같은 「입금」 창(칩으로 전환)
  const depositDrawerOpen = drawer.kind === "match" || drawer.kind === "deposits";
  const unmatchedDepositCount = useMemo(() => (deposits as any[]).filter((d) => isUnmatchedLiveDeposit(d)).length, [deposits]);
  const [selectedOrderForMatch, setSelectedOrderForMatch] = useState<LiveOrder | null>(null);
  const [videoRatio, setVideoRatio] = useState<VideoRatio>("vertical");
  const [loadError, setLoadError] = useState("");
  // 필터를 sessionStorage에 보존 → 브라우저 새로고침(F5)에도 보던 필터 유지(초기화 버튼 누르면 기본값=저장 삭제).
  // (운영/돈 데이터 아님, 화면 보기 상태. 기존 ruru_admin_sound_on 등 UI 상태 저장과 동일 관행)
  const [filters, setFilters] = useState<LiveOrderFilters>(() => {
    if (typeof window === "undefined") return DEFAULT_FILTERS;
    try {
      const raw = window.sessionStorage.getItem(LIVE_ORDERS_FILTERS_KEY);
      if (raw) return { ...DEFAULT_FILTERS, ...(JSON.parse(raw) as Partial<LiveOrderFilters>) };
    } catch {
      // ignore
    }
    return DEFAULT_FILTERS;
  });
  const filtersRestoredRef = useRef<boolean>(
    typeof window !== "undefined" && !!window.sessionStorage.getItem(LIVE_ORDERS_FILTERS_KEY)
  );
  const [broadcastEndSummary, setBroadcastEndSummary] = useState<LiveBroadcastEndSummary | null>(null);
  // [2026-10-22] 방송 종료 뒤 텔레그램 결산 보내기 창(포인트 사용금액 직접 입력 가능)
  const [tgEndModal, setTgEndModal] = useState<{ title: string; pointUsedActual: number } | null>(null);
  const [tgEndSending, setTgEndSending] = useState(false);
  const sendEndReport = async (pointUsedManual: number | null) => {
    if (tgEndSending) return;
    setTgEndSending(true);
    try {
      const r = await fetch("/api/admin-live/telegram", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send-report", auto: true, pointUsedManual }) });
      const j = await r.json().catch(() => null);
      if (j?.ok) { showAdminToast("방송 결산을 텔레그램으로 보냈어요.", "success"); setTgEndModal(null); }
      else showAdminToast("텔레그램 전송 실패\n\n" + (j?.reason || j?.error || "설정 › 텔레그램에서 봇 연결을 확인하세요"), "error");
    } catch (e) {
      showAdminToast("텔레그램 전송 실패\n\n" + (e instanceof Error ? e.message : String(e)), "error");
    } finally { setTgEndSending(false); }
  };
  // [2026-09-08] 방송 시작 확인창 — 헤더의 제목·URL 을 받아 두었다가 확인 시 시작한다
  const [broadcastStartDraft, setBroadcastStartDraft] = useState<{ title: string; youtubeUrl?: string } | null>(null);

  // [2026-08-11 부하개선] 기본은 최근 90일만(서버 스캔량 감소). 옛 입금 확인은 allPeriod=true(전체 기간 버튼).
  // [2026-11-26] 뱅크다 1분 동기화마다 onSynced 가 입금내역을 읽은 «직후» 같은 창의 동기화 이벤트가 또 읽어
  //   2번씩(각 2초·0.5MB) 받던 것(운영 실측) → 이벤트 쪽만 «방금(5초 안) 읽었으면» 건너뜀. onSynced·수동 새로고침은 그대로.
  const depositsLoadedAtRef = useRef(0);
  const loadDepositsFromServer = async (allPeriod?: boolean) => {
    depositsLoadedAtRef.current = Date.now();
    const response = await fetch(allPeriod ? "/api/admin-v2/deposits?days=all" : "/api/admin-v2/deposits", {
      method: "GET",
      cache: "no-store",
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.ok) {
      console.warn("[admin-live] 입금내역 불러오기 실패", result);
      setDeposits([]);
      return;
    }

    setDeposits((result.deposits || []) as DepositRow[]);
  };

  const syncBankdaDepositsOnly = async () => {
    const response = await fetch("/api/bankda/sync-and-auto-match", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.ok) {
      throw new Error(result?.message || "입금내역 조회에 실패했습니다.");
    }

    await loadDepositsFromServer();

    return result;
  };


  const loadBroadcasts = async () => {
    try {
      const rows = await loadAdminLiveBroadcasts();
      setBroadcasts(rows);
    } catch (error) {
      console.warn("[admin-live] 방송 목록 불러오기 실패", error);
      setBroadcasts([]);
    }
  };

  // [2026-10-21 사장님] 화면에서 뺌·보존 — 정합성 점검 버튼·결과 창은 지웠고 함수·state·app/api 는 남겨 둠(필요 시 다시 붙임)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const runIntegrityCheck = async () => {
    setIntegrityOpen(true);
    setIntegrityLoading(true);
    setIntegrityResult(null);
    try {
      const res = await fetch("/api/admin-v2/integrity-check", { method: "GET", cache: "no-store" });
      const data = await res.json();
      setIntegrityResult(data);
    } catch (e: any) {
      setIntegrityResult({ ok: false, error: e?.message || "점검 실패" });
    } finally {
      setIntegrityLoading(false);
    }
  };

  // [2026-08-11 부하개선] 실시간 증분 갱신용 — 마지막 조회의 원본 행을 들고 있다가,
  //   주문 1건이 바뀌면 그 행만 DB에서 가져와 교체하고 화면을 다시 조립한다(전체 재조회 제거).
  const rawOrderRowsRef = useRef<OrderRow[]>([]);

  // 원본 행 → 그룹/목록/선택 상태 반영 (loadOrders 꼬리와 동일 로직을 공용화 — 표시 결과 무변경)
  const [ordersLoadingMore, setOrdersLoadingMore] = useState(false);
  const applyRawOrderRows = (rows: OrderRow[]) => {
    rawOrderRowsRef.current = rows;
    const groups = sortLiveOrdersByCreatedDesc(buildAdminLiveOrderGroups(rows));
    const liveOrders = groups.map(toAdminLiveOrder);
    setOrderGroups(groups);
    setOrders(liveOrders);
    setSelectedOrderId((current) => {
      if (current && liveOrders.some((order) => order.id === current)) return current;
      return liveOrders.find((order) => order.paymentStatus === "manual_match_needed")?.id || liveOrders[0]?.id || "";
    });
  };

  // [2026-08-12 사장님] silent=true면 "불러오는 중" 화면 없이 조용히 데이터만 교체 —
  //   자동 갱신(Bankda 매칭·실시간 폴백·매칭 후 재조회)의 눈에 보이는 깜빡임 제거. 조회 로직 자체는 동일.
  const loadOrders = async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true;
    if (!silent) setLoading(true);
    setLoadError("");

    // 전체보기 / 지난달·기간선택(과거 범위) / 키워드 검색 시 .range로 전체 로드.
    // (키워드는 최근 500건 밖 주문도 검색해야 하고, 과거 기간은 500건 캡에 걸려 누락될 수 있으므로)
    const needsFullLoad =
      filters.broadcast === "all" ||
      filters.date === "lastmonth" ||
      filters.date === "custom" ||
      (filters.keyword?.trim() ?? "").length > 0;

    let data: any[] | null = null;
    let error: any = null;

    if (needsFullLoad) {
      // [2026-11-26] 예전: 1,000줄씩 «차례로» 7번 기다림(운영 실측 약 5.4초). 첫 장에서 전체 줄 수를 받고
      //   나머지 장은 4개씩 «동시에». 장 순서대로 이어 붙이므로 결과는 예전과 같다.
      const pageSize = 1000;
      const fetchPage = (from: number, withCount = false) => supabase
        .from("orders")
        .select("*", withCount ? { count: "exact" } : undefined)
        .neq("is_deleted", true)
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);
      const all: any[] = [];
      const first = await fetchPage(0, true);
      if (first.error) {
        error = first.error;
      } else {
        const firstRows = first.data || [];
        all.push(...firstRows);
        const total = typeof first.count === "number" ? first.count : null;
        if (firstRows.length >= pageSize) {
          // [2026-12-08 사장님 「주문서 목록 로딩이 너무 길어」] 최근 1,000줄을 먼저 보여 주고 나머지는 뒤에서 이어 받음
          //   (전체를 다 받으면 아래에서 예전처럼 한 번 더 그림 — 결과는 같음). 숫자 띠는 그동안 「불러오는 중」 표시.
          if (!silent) { applyRawOrderRows(firstRows as OrderRow[]); setLoading(false); setOrdersLoadingMore(true); }
          if (total !== null) {
            const starts: number[] = [];
            for (let from = pageSize; from < total; from += pageSize) starts.push(from);
            for (let i = 0; i < starts.length && !error; i += 4) {
              const pages = await Promise.all(starts.slice(i, i + 4).map((from) => fetchPage(from)));
              for (const page of pages) {
                if (page.error) { error = page.error; break; }
                all.push(...(page.data || []));
              }
            }
            // 세는 사이 새 주문이 들어와 마지막 장이 꽉 찼으면 끝날 때까지 이어서(예전 방식)
            let from = pageSize * (starts.length + 1);
            while (!error && all.length >= from) {
              const page = await fetchPage(from);
              if (page.error) { error = page.error; break; }
              const rows = page.data || [];
              all.push(...rows);
              if (rows.length < pageSize) break;
              from += pageSize;
            }
          } else {
            // 줄 수를 못 받으면 예전처럼 차례로
            let from = pageSize;
            while (true) {
              const page = await fetchPage(from);
              if (page.error) { error = page.error; break; }
              const rows = page.data || [];
              all.push(...rows);
              if (rows.length < pageSize) break;
              from += pageSize;
            }
          }
        }
      }
      if (!error) data = all;
    } else {
      const res = await supabase
        .from("orders")
        .select("*")
        .neq("is_deleted", true)
        .order("created_at", { ascending: false })
        .limit(500);
      data = res.data;
      error = res.error;

      // [㉕-A] 방송·날짜 선택 시 그 범위 줄 보충 조회 — 최근 500줄 밖 누락 방지(9/24 방송 91→51건 실측)
      if (!error) {
        try {
          const pageAll = async (build: (from: number, to: number) => any): Promise<any[]> => {
            const pageSize = 1000;
            let from = 0;
            const all: any[] = [];
            while (true) {
              const page = await build(from, from + pageSize - 1);
              if (page.error) throw page.error;
              const rows = page.data || [];
              all.push(...rows);
              if (rows.length < pageSize) break;
              from += pageSize;
            }
            return all;
          };
          // KST 하루(00:00~24:00) created_at 범위 줄 — 필터의 orderDateKey 판정과 같은 하루.
          const fetchDay = (dateKey: string) => {
            const startISO = `${dateKey}T00:00:00+09:00`;
            const endISO = new Date(new Date(startISO).getTime() + 24 * 60 * 60 * 1000).toISOString();
            return pageAll((from, to) =>
              supabase.from("orders").select("*").neq("is_deleted", true)
                .gte("created_at", startISO).lt("created_at", endISO)
                .order("created_at", { ascending: false }).range(from, to),
            );
          };

          // [2026-10-22 지난 주문 가져오기] 그날로 «가져온 줄»(pick_pulled_for=그날) + 그 줄이 속한 주문서 전체 줄.
          //   가져온 줄만 오면 원래 주문서가 반쪽으로 보이므로 같은 묶음(order_group_id/order_lookup_code) 줄을 함께 가져온다.
          // [2026-10-23 출고 넘기기] 방송으로 넘긴 줄은 pick_pulled_broadcast_id 로도 찾는다.
          const fetchPulledForDay = async (dateKey: string, broadcastId = ""): Promise<any[]> => {
            const pulled = await pageAll((from, to) => {
              const q = supabase.from("orders").select("*").neq("is_deleted", true);
              const scoped = broadcastId
                ? q.or(`pick_pulled_broadcast_id.eq.${broadcastId},pick_pulled_for.eq.${dateKey}`)
                : q.eq("pick_pulled_for", dateKey);
              return scoped.order("created_at", { ascending: false }).range(from, to);
            });
            if (pulled.length === 0) return [];
            const groupIds = Array.from(new Set(pulled.map((r: any) => String(r.order_group_id || "")).filter(Boolean)));
            const codes = Array.from(new Set(pulled.filter((r: any) => !r.order_group_id).map((r: any) => String(r.order_lookup_code || "")).filter(Boolean)));
            const siblings: any[] = [];
            if (groupIds.length) siblings.push(...await pageAll((from, to) => supabase.from("orders").select("*").neq("is_deleted", true).in("order_group_id", groupIds).range(from, to)));
            if (codes.length) siblings.push(...await pageAll((from, to) => supabase.from("orders").select("*").neq("is_deleted", true).in("order_lookup_code", codes).range(from, to)));
            return [...pulled, ...siblings];
          };
          let pulledDayKey = "";
          let pulledBroadcastId = "";

          const alwaysDate = getAlwaysOrderDateFromFilter(filters.broadcast); // "YYYY-MM-DD" | ""
          let supplemental: any[] = [];
          if (alwaysDate) {
            supplemental = await fetchDay(alwaysDate);
            pulledDayKey = alwaysDate;
          } else if (filters.broadcast === "none") {
            const todayKey = getAlwaysOrderDateKey(new Date().toISOString());
            if (todayKey) supplemental = await fetchDay(todayKey);
            pulledDayKey = todayKey || "";
          } else {
            // 특정 방송(current=활성 방송): broadcast_id 매칭 + 방송 시간대(started_at~ended_at/지금) 줄 — 필터 1181행과 같은 기준.
            const bc = filters.broadcast === "current"
              ? activeBroadcast
              : (broadcasts.find((b) => b.id === filters.broadcast) || null);
            if (bc) {
              const byId = await pageAll((from, to) =>
                supabase.from("orders").select("*").neq("is_deleted", true)
                  .eq("broadcast_id", bc.id)
                  .order("created_at", { ascending: false }).range(from, to),
              );
              let byTime: any[] = [];
              if (bc.started_at) {
                const startISO = new Date(bc.started_at).toISOString();
                const endISO = bc.ended_at ? new Date(bc.ended_at).toISOString() : new Date().toISOString();
                byTime = await pageAll((from, to) =>
                  supabase.from("orders").select("*").neq("is_deleted", true)
                    .gte("created_at", startISO).lte("created_at", endISO)
                    .order("created_at", { ascending: false }).range(from, to),
                );
              }
              supplemental = [...byId, ...byTime];
              pulledDayKey = toDateKey(bc.started_at || null);
              pulledBroadcastId = String(bc.id || "");
            }
          }
          if (pulledDayKey) {
            try { supplemental = [...supplemental, ...await fetchPulledForDay(pulledDayKey, pulledBroadcastId)]; } catch { /* 가져온 줄 보충 실패는 조용히(목록은 그대로) */ }
          }

          if (supplemental.length > 0) {
            const byIdMap = new Map<string, any>();
            for (const r of (data || [])) byIdMap.set(String((r as any).id), r);
            for (const r of supplemental) byIdMap.set(String((r as any).id), r);
            data = Array.from(byIdMap.values());
          }
        } catch {
          // 보충 실패 시 기존 500줄 결과만 사용(목록 비는 사고 금지 — setLoadError 건드리지 않음).
        }
      }
    }

    if (error) {
      // silent 갱신 실패 시엔 보이던 목록을 지우지 않는다(일시 오류로 화면이 비는 사고 방지)
      if (!silent) {
        setOrders([]);
        setOrderGroups([]);
      }
      setLoadError(error.message);
      setLoading(false);
      setOrdersLoadingMore(false);
      return;
    }

    applyRawOrderRows((data || []) as OrderRow[]);
    setLoading(false);
    setOrdersLoadingMore(false);
  };

  // [2026-08-11 부하개선] 변경된 주문 id만 조회해 원본 행에 병합 — 방송 피크 풀로드 폭풍 제거.
  //   실패·이상 상황은 전부 기존 loadOrders(전체 재조회)로 폴백 → 표시 누락 위험 0.
  const applyRealtimeOrderChanges = async (ids: string[]) => {
    try {
      const { data, error } = await supabase
        .from("orders")
        .select("*")
        .in("id", ids);
      if (error) { void loadOrders({ silent: true }); return; }
      const fetched = (data || []) as OrderRow[];
      const fetchedById = new Map(fetched.map((r: any) => [String(r.id), r]));
      const requested = new Set(ids.map(String));
      const next: OrderRow[] = [];
      for (const row of rawOrderRowsRef.current) {
        const rid = String((row as any).id);
        if (requested.has(rid)) {
          const nr: any = fetchedById.get(rid);
          requested.delete(rid);
          // 행이 사라졌거나(영구삭제) 삭제 플래그면 목록에서 제거
          if (!nr || nr.is_deleted === true) continue;
          next.push(nr);
        } else {
          next.push(row);
        }
      }
      // 새 주문(기존 목록에 없던 id)은 맨 앞에 추가 (created_at 정렬은 applyRawOrderRows가 담당)
      for (const rid of requested) {
        const nr: any = fetchedById.get(rid);
        if (nr && nr.is_deleted !== true) next.unshift(nr);
      }
      applyRawOrderRows(next);
    } catch {
      void loadOrders({ silent: true });
    }
  };

  useAutoBankdaPaymentSync({
    enabled: true,
    onSynced: async (detail) => {
      await loadDepositsFromServer();
      // 주문목록은 실제로 입금매칭이 생겼을 때(successCount>0)만 갱신한다.
      // 매 폴링마다 무조건 loadOrders 하던 것이 "원치 않는 자동 새로고침"의 원인이었음.
      // 새 고객 주문은 아래 supabase realtime 구독이 즉시 반영한다.
      if (detail && detail.successCount > 0) {
        await loadOrders({ silent: true });
      }
    },
  });

  useEffect(() => {
    void loadOrders();
    void loadDepositsFromServer();
    void loadBroadcasts();

    // 화면 15초 자동 폴링 제거 — 화면 갱신은 BANKDA 입금확인(useAutoBankdaPaymentSync 훅의 onSynced)
    // + 동기화 이벤트(ruru-admin-live-auto-bankda-synced) + 수동 새로고침 버튼으로만 수행.
    // ※ BANKDA 입금확인 setInterval(useAutoBankdaPaymentSync.ts)은 그대로 유지 — 건드리지 않음.
    const handleAutoBankdaSynced = () => {
      if (!LIVE_ORDER_BANKDA_EVENT_REFRESH_ENABLED) return;
      if (Date.now() - depositsLoadedAtRef.current < 5000) return;

      // 입금내역만 갱신. 주문목록은 onSynced(매칭 성공 시)+realtime 구독이 담당 → 매 폴링 새로고침 방지.
      void loadDepositsFromServer();
    };

    window.addEventListener("ruru-admin-live-auto-bankda-synced", handleAutoBankdaSynced);

    return () => {
      window.removeEventListener("ruru-admin-live-auto-bankda-synced", handleAutoBankdaSynced);
    };
  }, []);

  // 조회 범위 필터(전체보기/연·월) 전환 시 주문을 다시 불러온다(loadOrders가 그 시점 filters로 범위 결정).
  // 마운트 1회는 위 마운트 useEffect가 이미 loadOrders를 부르므로 스킵(중복 방지).
  const didMountOrdersScope = useRef(false);
  useEffect(() => {
    if (!didMountOrdersScope.current) {
      didMountOrdersScope.current = true;
      return;
    }
    void loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.broadcast, filters.date]);

  // 브라우저 음성 잠금 해제: 첫 사용자 클릭/키 입력 때 1회 무음 워밍업 → 이후 자동 알림 음성이 막히지 않음.
  useEffect(()=>{
    const reload=()=>void loadOrders({silent:true});
    window.addEventListener('event-custom-gift-added',reload);
    return ()=>window.removeEventListener('event-custom-gift-added',reload);
  });

  useEffect(() => {
    const prime = () => primeAdminVoice();
    window.addEventListener("pointerdown", prime, { once: true });
    window.addEventListener("keydown", prime, { once: true });
    return () => {
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
  }, []);

  // 실시간 주문 반영: orders INSERT/UPDATE 발생 시 주문목록을 재조회(디바운스 600ms로 연속 변경 묶음).
  // INSERT 시 즉시 알림 소리(720Hz beep). UPDATE는 소리 없이 재조회만.
  // 새 고객 주문/상태변경이 수동 새로고침 없이 즉시 화면에 뜨도록 한다. (BANKDA setInterval과 무관)
  useEffect(() => {
    let debounce: ReturnType<typeof setTimeout> | null = null;
    // [2026-08-11 부하개선] 이벤트마다 전체 재조회 → 바뀐 id만 모아 한 번에 증분 반영.
    //   id를 못 받는 이벤트가 하나라도 있으면(구버전 페이로드 등) 기존처럼 전체 재조회.
    const pendingIds = new Set<string>();
    let needFullReload = false;
    const flushChanges = () => {
      const ids = Array.from(pendingIds);
      pendingIds.clear();
      const full = needFullReload || ids.length === 0 || ids.length > 50;
      needFullReload = false;
      if (full) { void loadOrders({ silent: true }); return; }
      void applyRealtimeOrderChanges(ids);
    };
    const scheduleReload = (payload?: any) => {
      const id = payload?.new?.id ?? payload?.old?.id;
      if (id === undefined || id === null || id === "") needFullReload = true;
      else pendingIds.add(String(id));
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(flushChanges, 600);
    };
    // [2026-08-31 사장님 제보] 상품 2개짜리 주문서 = DB에 2행 INSERT → 띵동이 2번 났다
    //   → 같은 주문서(order_group_id)면 한 번만. 그룹값이 없으면 3초 안 연속 울림 방지로 대체.
    const seenToneGroups = rungOrderGroupsRef.current; // [2026-12-04] 목록 쪽 보조 길과 같은 기록 — 한 주문서 한 번만
    let lastToneAt = 0;
    const playNewOrderTone = (payload?: any) => {
      try {
        if (window.localStorage.getItem("ruru_admin_sound_on") === "false") return;
        const groupId = String(payload?.new?.order_group_id || "");
        const now = Date.now();
        if (groupId) {
          if (seenToneGroups.has(groupId)) return; // 같은 주문서의 다른 상품 행 — 소리 생략
          seenToneGroups.add(groupId);
          if (seenToneGroups.size > 500) seenToneGroups.clear(); // 메모리 상한
        } else if (now - lastToneAt < 3000) {
          return;
        }
        lastToneAt = now;
        // [2026-08-31 사장님 요청] 「띵동~ 주문~」 파일 재생(증폭) — 탭 2개여도 같은 주문은 한 번만
        playOrderAlert(groupId || String(payload?.new?.id || ""));
      } catch {
        /* 소리 실패 시 무시 */
      }
    };
    // [2026-11-09] DB CPU 줄이기 — postgres_changes 대신 DB 트리거 «소식»(lib/liveEvents). payload 모양({new, old}) 같음.
    //   소식엔 id·order_group_id 가 있어 띵동(주문서당 1번)·바뀐 id만 다시 읽기는 예전 그대로.
    const unsubscribe = subscribeLiveEvents(supabase, {
      onOrder: (e) => {
        const payload = { new: e.new, old: e.old };
        if (e.type === "INSERT") {
          playNewOrderTone(payload);
          scheduleReload(payload);
        } else {
          scheduleReload(payload);
        }
      },
      // [2026-11-10] 사이트 채팅 소식 → 오른쪽 채팅 칸(AdminSiteChatBox)으로 넘김(같은 소식 연결 하나로)
      onChat: (p) => {
        try { window.dispatchEvent(new CustomEvent("ruru-live-chat", { detail: p })); } catch { /* 무시 */ }
      },
      // Share this connection with the product list; a second subscription to
      // the same Supabase topic would reuse/remove this dashboard channel.
      onCatalog: (event) => {
        window.dispatchEvent(new CustomEvent("ruru-live-catalog", { detail: event }));
      },
    });
    return () => {
      if (debounce) clearTimeout(debounce);
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [2026-11-27 사장님 요청] 같은 탭 새로고침은 보던 화면·고객 탭 유지(sessionStorage), 새 탭은 주문·입금
  useEffect(() => {
    try { window.sessionStorage.setItem(ADMIN_SCREEN_KEY, activeMenu); } catch {}
  }, [activeMenu]);
  useEffect(() => {
    try { window.sessionStorage.setItem(ADMIN_CUST_TAB_KEY, customersActiveTab); } catch {}
  }, [customersActiveTab]);

  // [2026-10-22 사장님 요청] 메뉴를 바꿔도 주소줄에 ?panel= 을 안 남긴다 (주소는 깨끗하게, 화면 기억은 위 sessionStorage).
  //   ?panel= 읽기(readMenuFromUrl·옛 주소 broadcast/notice/audit)는 그대로라 링크로 여는 건 됨. 한 번 열린 뒤엔 주소에서 지운다.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("panel")) return;
    url.searchParams.delete("panel");
    const q = url.searchParams.toString();
    window.history.replaceState(null, "", `${url.pathname}${q ? `?${q}` : ""}${url.hash}`);
  }, [activeMenu, drawer.kind]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    const previewMode = url.searchParams.get("preview");

    if (previewMode !== "end-summary") return;

    setBroadcastEndSummary(buildLiveBroadcastEndPreviewSummary());
  }, []);

  const activeBroadcast = useMemo(() => getActiveBroadcast(broadcasts), [broadcasts]);
  // [2026-12-10] 첫 화면 주문 불러오기는 방송 목록보다 먼저 끝나 «현재 방송» 보충 조회(500줄 밖 이 방송 주문·이 방송으로 옮겨 온 주문)를 못 했다 →
  //   진행 중 방송을 처음 알게 되면(또는 바뀌면) «현재 방송» 화면일 때 한 번 조용히 다시 불러온다. 읽기만.
  const loadedForActiveBcRef = useRef<string>("");
  useEffect(() => {
    const id = activeBroadcast?.id ? String(activeBroadcast.id) : "";
    if (!id || loadedForActiveBcRef.current === id) return;
    loadedForActiveBcRef.current = id;
    if (filters.broadcast === "current") void loadOrdersLatestRef.current({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBroadcast?.id]);

  // 처음 방송 데이터 로딩 후 1회: 방송 중이면 기본 필터를 현재 방송으로 맞춘다(라이브 표준).
  // 사용자가 이미 필터를 바꿨으면(=초기 상태가 아니면) 건드리지 않는다.
  // 필터 변경 시 sessionStorage에 보존(기본값이면 삭제 → 다음 새 세션은 현재 방송 기본값으로 시작).
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (JSON.stringify(filters) === JSON.stringify(DEFAULT_FILTERS)) {
        window.sessionStorage.removeItem(LIVE_ORDERS_FILTERS_KEY);
      } else {
        window.sessionStorage.setItem(LIVE_ORDERS_FILTERS_KEY, JSON.stringify(filters));
      }
    } catch {
      // ignore
    }
  }, [filters]);

  const didInitBroadcastFilter = useRef(false);
  useEffect(() => {
    if (didInitBroadcastFilter.current) return;
    if (broadcasts.length === 0) return; // 방송 목록 로딩 전이면 대기
    didInitBroadcastFilter.current = true;
    if (filtersRestoredRef.current) return; // 새로고침으로 복원된 필터가 있으면 기본값으로 덮어쓰지 않음
    if (activeBroadcast) {
      // 방송 중: 범위=방송 + 현재 방송으로 맞춘다(새 UI 일관). 사용자가 아직 안 건드린 초기 상태일 때만.
      setFilters((prev) =>
        prev.broadcast === "all" && prev.scope === "all"
          ? { ...prev, scope: "broadcast", broadcast: "current" }
          : prev
      );
    }
    // 방송 중이 아니면 기본값(all=전체/최근) 유지
  }, [broadcasts, activeBroadcast]);

  useEffect(() => {
    if (!activeBroadcast) return;
    setBroadcastTitle(activeBroadcast.public_title || "루루동이LIVE");
    setBroadcastYoutubeUrl(activeBroadcast.youtube_live_url || "");
  }, [activeBroadcast?.id, activeBroadcast?.public_title, activeBroadcast?.youtube_live_url]);

  // 등록/수정 폼 닫힘 → 상품관리 팝업 자동 복귀
  useEffect(() => {
    const reopenManage = () => setActiveMenu("products");
    window.addEventListener("ruru-reopen-product-manage", reopenManage);
    return () => window.removeEventListener("ruru-reopen-product-manage", reopenManage);
  }, []);

  // ＋새 방송(껍데기) 생성 → broadcasts 배열 갱신(방송시작 draft 분기가 즉시 인지하도록)
  useEffect(() => {
    const onBroadcastListUpdated = () => void loadBroadcasts();
    window.addEventListener("ruru-broadcast-list-updated", onBroadcastListUpdated);
    return () => window.removeEventListener("ruru-broadcast-list-updated", onBroadcastListUpdated);
  }, []);
  // [2026-11-13] 테스트 주문 삭제 뒤 주문 목록 다시 읽기(지금 필터 그대로 — 최신 함수로)
  const loadOrdersLatestRef = useRef(loadOrders);
  loadOrdersLatestRef.current = loadOrders;
  useEffect(() => {
    const onRefresh = () => void loadOrdersLatestRef.current({ silent: true });
    window.addEventListener("ruru-admin-orders-refresh", onRefresh);
    return () => window.removeEventListener("ruru-admin-orders-refresh", onRefresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 쇼핑몰 열기/닫기 상태 — 마운트 시 settings.shop_open 읽기(기본 열림)
  useEffect(() => {
    void getShopOpen().then(setShopOpenState);
  }, []);

  const handleToggleShopOpen = async () => {
    const next = !shopOpen;
    setShopOpenState(next); // 낙관적
    try {
      await setShopOpen(next);
    } catch {
      setShopOpenState(!next); // 실패 시 롤백
      showAdminToast("쇼핑몰 상태 저장에 실패했어요.", "error");
    }
  };

  // [2026-07-12 사장님 지침] 위젯 상품카드 ON/OFF — 쇼핑몰 토글과 동일 패턴(낙관적 + 실패 롤백).
  //   broadcasts.widget_card_enabled 한 컬럼만 갱신. null/undefined = ON(기존 방송 호환).
  const widgetCardOn = activeBroadcast ? activeBroadcast.widget_card_enabled !== false : true;
  const handleToggleWidgetCard = async () => {
    if (!activeBroadcast?.id) return;
    const next = !widgetCardOn;
    setBroadcasts((prev) => prev.map((b) => (b.id === activeBroadcast.id ? { ...b, widget_card_enabled: next } : b)));
    try {
      await setBroadcastWidgetCard(activeBroadcast.id, next);
    } catch {
      setBroadcasts((prev) => prev.map((b) => (b.id === activeBroadcast.id ? { ...b, widget_card_enabled: !next } : b)));
      showAdminToast("위젯 상품카드 상태 저장에 실패했어요.", "error");
    }
  };

  // [2026-11-09 사장님 「방송 대기중 기능」] 잠시 멈춤/다시 시작 — broadcasts.paused_at 한 칸(낙관적 + 실패 롤백). 방송 ON 은 그대로.
  const broadcastPaused = isBroadcastPausedNow(activeBroadcast);
  const handleTogglePaused = async () => {
    if (!activeBroadcast?.id) return;
    const prevValue = activeBroadcast.paused_at ?? null;
    const nextValue = broadcastPaused ? null : new Date().toISOString();
    setBroadcasts((prev) => prev.map((b) => (b.id === activeBroadcast.id ? { ...b, paused_at: nextValue } : b)));
    try {
      await setBroadcastPaused(activeBroadcast.id, !broadcastPaused);
      showAdminToast(broadcastPaused ? "방송을 다시 시작했어요. 손님 화면에 「라이브 방송 중」으로 보여요." : "잠시 쉬는 중으로 바꿨어요. 상품·주문은 그대로예요.", "success");
    } catch {
      setBroadcasts((prev) => prev.map((b) => (b.id === activeBroadcast.id ? { ...b, paused_at: prevValue } : b)));
      showAdminToast("방송 상태 저장에 실패했어요. (DB 에 paused_at 칸이 없으면 supabase/sql/broadcasts_paused_at.sql 실행 필요)", "error");
    }
  };

  // [2026-09-12] 방송별 📌 고정 공지 저장 — broadcasts.feed_pin_text (서버 경로). 위젯은 broadcasts 실시간으로 바로 반영.
  const handleSaveFeedPin = async (text: string) => {
    if (!activeBroadcast?.id) throw new Error("방송 중에만 저장할 수 있습니다.");
    const saved = await setBroadcastFeedPin(activeBroadcast.id, text);
    const next = String(saved?.feed_pin_text ?? "");
    setBroadcasts((prev) => prev.map((b) => (b.id === activeBroadcast.id ? { ...b, feed_pin_text: next } : b)));
  };

  // 컨트롤타워 "상품 N개" — 활성 방송의 broadcast_products 연결 개수(읽기 전용 count)
  const loadBroadcastProductCount = async () => {
    if (!activeBroadcast?.id) {
      setBroadcastProductCount(null);
      return;
    }
    const { count, error } = await supabase
      .from("broadcast_products")
      .select("id", { count: "exact", head: true })
      .eq("broadcast_id", activeBroadcast.id);
    if (error) return;
    setBroadcastProductCount(count ?? 0);
  };

  useEffect(() => {
    void loadBroadcastProductCount();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBroadcast?.id]);

  // 상품 담기/빼기/순서 변경(ruru-live-product-updated) → 개수 즉시 갱신
  useEffect(() => {
    const onProductUpdated = () => void loadBroadcastProductCount();
    window.addEventListener("ruru-live-product-updated", onProductUpdated);
    return () => window.removeEventListener("ruru-live-product-updated", onProductUpdated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBroadcast?.id]);

  const broadcastOptions = useMemo(() => {
    const todayDateKey = getAlwaysOrderDateKey(new Date().toISOString());
    const alwaysOptions = buildAlwaysOrderOptions(orders as any[], todayDateKey);

    // 계단식: 선택된 기간(filters.date) 안에 시작된 방송만 노출. "전체(all)"면 모두.
    const broadcastInPeriod = (broadcast: AdminLiveBroadcast) => {
      if (filters.date === "all") return true;
      const baseDate = broadcast.started_at || broadcast.created_at || null;
      if (!baseDate) return true; // 날짜 없으면 일단 노출(누락 방지)
      // matchesDate는 order.createdAt 기준으로 기간을 판정하므로, 방송 시작일을 createdAt 자리에 넣어 동일 판정 재활용
      return matchesDate({ createdAt: baseDate } as LiveOrder, filters);
    };

    const visibleBroadcasts = broadcasts.filter(broadcastInPeriod);

    const options = visibleBroadcasts.map((broadcast) => ({
      value: broadcast.id,
      label: `방송: ${formatBroadcastDisplayTitle(broadcast)}`,
    }));

    const mergedOptions = [...alwaysOptions, ...options];

    return activeBroadcast
      ? [{ value: "current", label: "현재 방송" }, ...mergedOptions]
      : mergedOptions;
  }, [broadcasts, activeBroadcast, orders, filters.date, filters.customStartDate, filters.customEndDate]);

  // 방송 달력용 데이터: 방송별 (id, 날짜키 KST, 이름). 기간 제한 없이 전부 — 달력은 달 단위라 안 쌓임.
  const broadcastCalendar = useMemo(
    () =>
      broadcasts
        .map((broadcast) => ({
          id: broadcast.id,
          dateKey: getAlwaysOrderDateKey(broadcast.started_at || broadcast.created_at || ""),
          label: formatBroadcastDisplayTitle(broadcast),
          title: stripExistingBroadcastPrefix(String(broadcast.public_title || broadcast.admin_subtitle || "").trim()) || "방송",
          startedAt: broadcast.started_at,
          endedAt: broadcast.ended_at,
        }))
        .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.dateKey)),
    [broadcasts]
  );

  const shopOrderCalendar = useMemo(() => {
    const counts = new Map<string, number>();
    for (const order of orders as any[]) {
      if (!isAlwaysOrderLike(order)) continue;
      const dateKey = getAlwaysOrderDateKey(order.createdAt || order.created_at || "");
      if (!dateKey) continue;
      counts.set(dateKey, (counts.get(dateKey) || 0) + 1);
    }
    return [...counts.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([dateKey,count]) => ({ id: alwaysOrderFilterValue(dateKey), dateKey, label: `${dateKey.replace(/-/g,".")} 쇼핑몰 주문 · ${count}건`, count }));
  }, [orders]);

  // [㉕-B] 상태 칩 숫자용 — filteredOrders 와 같은 조건에서 matchesStatus 만 뺀 목록.
  //   (상태 필터를 걸면 목록엔 그 상태만 남지만, 칩 숫자는 «상태 무관 전체»로 세야 안 무너진다)
  // [㉚] 물건챙기기 범위 = 방송·범위·기간만(상태칩·검색 무관). 표 칩 숫자(filteredOrdersForCounts)는 여기에 검색만 더 건다.
  // [2026-10-22 지난 주문 가져오기] 가상 묶음(가져온 줄만) — 그날 주문서·송장·물건챙기기에만 붙는다. 숫자 띠·입금매칭엔 안 넣음.
  const pulledVirtualOrders = useMemo(() => {
    const list = buildPulledVirtualOrders(orderGroups);
    // [2026-10-25] 옮긴 주문엔 «어디서 옮겼는지» 이름 — 원래 방송(없으면 쇼핑몰 주문 날짜)
    return list.map((order) => {
      if (!order.pickPull?.whole) return order;
      const bc = order.broadcastId ? broadcasts.find((b) => String(b.id) === String(order.broadcastId)) : null;
      const fromLabel = bc
        ? pullTargetLabelForBroadcast((bc as any).public_title || (bc as any).title, (bc as any).started_at || (bc as any).created_at || null)
        : pullTargetLabelForDate(toDateKey(order.createdAt));
      return { ...order, pickPull: { ...order.pickPull, fromLabel } };
    });
  }, [orderGroups, broadcasts]);
  // [2026-10-25] 주문서 전부를 옮긴 주문 — 방송/날짜 화면에서 원래 자리를 뺀다(전체보기엔 그대로)
  const wholeMovedIds = useMemo(() => wholeMovedGroupIds(orderGroups), [orderGroups]);
  // [2026-12-10] movedAwayHere = 이 방송/날짜에서 시작했지만 주문서 전부를 다른 곳으로 옮긴 원래 주문 — 목록엔 안 보이고, 받은 돈 숫자만 여기(원래 방송)에서 센다(정산 메뉴와 같게)
  const pickingBase = useMemo(() => {
    const movedAwayHere: LiveOrder[] = [];
    const selectedAlwaysOrderDateForPull = getAlwaysOrderDateFromFilter(filters.broadcast);
    const selectedBroadcastForPull =
      filters.broadcast === "current" ? activeBroadcast : broadcasts.find((broadcast) => broadcast.id === filters.broadcast) || null;
    // [2026-10-23 출고 넘기기] 방송으로 보면 «그 방송으로 넘긴 것», 쇼핑몰 날짜로 보면 «그 날짜로 넘긴 것»
    const pullView: PickPullView =
      filters.broadcast === "all" ? { kind: "none" }
        : filters.broadcast === "none" ? { kind: "date", day: toDateKey(new Date().toISOString()) }
          : selectedAlwaysOrderDateForPull ? { kind: "date", day: selectedAlwaysOrderDateForPull }
            : selectedBroadcastForPull ? { kind: "broadcast", broadcastId: String(selectedBroadcastForPull.id), startedDay: toDateKey(selectedBroadcastForPull.started_at || null) }
              : { kind: "none" };
    const pullDayKey = pullView.kind === "date" ? pullView.day : pullView.kind === "broadcast" ? pullView.startedDay : "";
    const pulledForScope = pulledOrdersForView(pulledVirtualOrders, pullView).filter((order) => {
      // 범위(방송/쇼핑몰)는 원래 주문이 아니라 «넘긴 곳» 기준 — 쇼핑몰 주문을 방송 출고로 넘겼으면 방송 범위에 보인다
      const matchScope = filters.scope === "all" ? true : filters.scope === "shop" ? pullView.kind === "date" : pullView.kind === "broadcast";
      // 날짜 필터는 «넘긴 날짜» 기준(원래 주문일이 아니라 그 출고 날)
      return matchScope && matchesDate({ ...order, createdAt: `${pullDayKey}T12:00:00+09:00` }, filters);
    });
    const base = orders.filter((order) => {
      const selectedAlwaysOrderDate = getAlwaysOrderDateFromFilter(filters.broadcast);

      const selectedBroadcast =
        filters.broadcast === "current"
          ? activeBroadcast
          : broadcasts.find((broadcast) => broadcast.id === filters.broadcast) || null;

      const todayKey = toDateKey(new Date().toISOString());
      const orderDateKey = toDateKey(order.createdAt);

      const matchBroadcast =
        filters.broadcast === "all"
          ? true
          : filters.broadcast === "none"
            ? isAlwaysOrderLike(order as any) && orderDateKey === todayKey
            : selectedAlwaysOrderDate
              ? isAlwaysOrderLike(order as any) && orderDateKey === selectedAlwaysOrderDate
              : selectedBroadcast
              ? order.broadcastId === selectedBroadcast.id || isOrderInsideBroadcastTime(order.createdAt, selectedBroadcast)
              : false;

      // 범위(scope): 기존 방송 판정 위에 얹는 표시용 레이어. 돈/입금/방송 로직 무관.
      // all=제한없음, broadcast=방송주문만(상시 제외), shop=쇼핑몰 상시주문만
      const matchScope =
        filters.scope === "all"
          ? true
          : filters.scope === "shop"
            ? isAlwaysOrderLike(order as any)
            : !isAlwaysOrderLike(order as any);

      // [2026-10-25 완전 이동] 옮긴 주문은 원래 방송/날짜 화면에서 빠진다(옮긴 곳에서만 보임)
      const movedAway = pullView.kind !== "none" && wholeMovedIds.has(String(order.id));
      if (movedAway && matchBroadcast && matchScope && matchesDate(order, filters)) movedAwayHere.push(order);

      return (
        !movedAway &&
        matchBroadcast &&
        matchScope &&
        matchesDate(order, filters)
      );
    });
    // [2026-11-25] 전체보기 = 방송/날짜 화면과 같은 규칙(lib: ordersWithMovedForAllView) — 옮긴 줄은 «넘긴 날짜»로, 전부 옮긴 원래 주문은 뺌
    if (pullView.kind === "none") {
      return { list: ordersWithMovedForAllView(
        base,
        pulledVirtualOrders,
        wholeMovedIds,
        () => true,
        (order, pulledFor, toBroadcast) => {
          const matchScope = filters.scope === "all" ? true : filters.scope === "shop" ? !toBroadcast : toBroadcast;
          return matchScope && matchesDate({ ...order, createdAt: `${pulledFor}T12:00:00+09:00` }, filters);
        },
      ), movedAwayHere };
    }
    return { list: pulledForScope.length ? [...base, ...pulledForScope] : base, movedAwayHere };
  }, [orders, filters, broadcasts, activeBroadcast, pulledVirtualOrders, wholeMovedIds]);
  const pickingBaseOrders = pickingBase.list;

  // [2026-12-08] 검색 = 하이픈·띄어쓰기 무시·받는 분·전화 숫자·상품번호 별칭까지(lib/orderKeywordSearch)
  const filteredOrdersForCounts = useMemo(() => {
    const keyword = String(filters.keyword || "").trim();
    if (!keyword) return pickingBaseOrders;
    return pickingBaseOrders.filter((order) => orderMatchesKeyword(order, keyword));
  }, [pickingBaseOrders, filters.keyword]);
  // 지금 범위(방송·기간·상태) 밖에도 같은 검색 결과가 있으면 개수 — 「전체에서 찾기」 안내용
  const keywordEverywhereCount = useMemo(() => {
    const keyword = String(filters.keyword || "").trim();
    if (!keyword) return 0;
    return orders.filter((order) => !order.pickPull && orderMatchesKeyword(order, keyword)).length;
  }, [orders, filters.keyword]);

  const filteredOrders = useMemo(
    () => filteredOrdersForCounts.filter((order) => matchesStatus(order, filters.status)),
    [filteredOrdersForCounts, filters.status],
  );
  // [2026-12-10 사장님 「옮겼으면 주문서도 하나만」] 전체보기에선 일부 상품만 옮긴 주문이 원래 주문서 + 옮겨온 묶음 두 줄로 보였다 →
  //   원래 주문서가 같은 목록에 있으면 옮겨온 묶음 줄은 표에서만 숨김(원래 줄에 「○○로 옮김 · N개」 배지). 물건챙기기·송장·엑셀은 pickingBaseOrders/allWorkOrders 그대로.
  const tableOrders = useMemo(() => {
    if (filters.broadcast !== "all") return filteredOrders;
    const ids = new Set(filteredOrders.filter((o) => !o.pickPull).map((o) => String(o.id)));
    return filteredOrders.filter((o) => !(o.pickPull && !o.pickPull.whole && ids.has(String(originalOrderIdOf(o)))));
  }, [filteredOrders, filters.broadcast]);
  // [2026-10-22] 받은 돈 띠·입금매칭·이벤트는 가상 묶음(가져온 줄) 제외 — 돈 숫자 중복 금지
  //   [2026-10-25] 단 «옮긴 주문»(주문서 전부 이동)은 옮긴 곳에서 원래 주문 그대로 센다 — 원래 자리에선 빠지므로 한 번만 셈
  const filteredOrdersNoPull = useMemo(
    () => filteredOrders
      .map((order) => (order.pickPull?.whole ? orders.find((o) => o.id === originalOrderIdOf(order)) || order : order))
      .filter((order) => !order.pickPull),
    [filteredOrders, orders],
  );
  // [2026-11-28] 숫자 띠(받은 돈·미결제)는 상태 칩과 무관 — 「미입금」 칩을 눌러도 받은 돈이 0원으로 바뀌지 않게(같은 방송·기간·검색 기준)
  // [2026-12-10 사장님 「옮겨온 주문서는 정산금액에서 제외 · 괄호로 따로」] 방송/날짜 화면 숫자는 정산 메뉴처럼 «원래 방송» 기준:
  //   여기서 옮겨 나간 주문은 넣고(목록엔 안 보임), 여기로 옮겨 온 주문은 빼서 movedInOrders 로 괄호 표시만. 전체보기는 예전 그대로(한 번만 셈).
  const statsOrders = useMemo(() => {
    if (filters.broadcast === "all") {
      return filteredOrdersForCounts
        .map((order) => (order.pickPull?.whole ? orders.find((o) => o.id === originalOrderIdOf(order)) || order : order))
        .filter((order) => !order.pickPull);
    }
    const keyword = String(filters.keyword || "").trim();
    const away = keyword ? pickingBase.movedAwayHere.filter((order) => orderMatchesKeyword(order, keyword)) : pickingBase.movedAwayHere;
    return [...filteredOrdersForCounts.filter((order) => !order.pickPull), ...away];
  }, [filteredOrdersForCounts, orders, filters.broadcast, filters.keyword, pickingBase]);
  const movedInOrders = useMemo(
    () => (filters.broadcast === "all" ? [] : filteredOrdersForCounts.filter((o) => o.pickPull?.whole).map((o) => orders.find((x) => x.id === originalOrderIdOf(o)) || o).filter((o) => !o.pickPull)),
    [filteredOrdersForCounts, orders, filters.broadcast],
  );
  // [2026-10-25] 이 화면에 «옮겨 온» 주문(원래 주문 id) — 숫자 띠 괄호 표시용
  // [2026-11-28] 방송 «전체보기»에선 옮긴 곳·원래 곳이 한 화면이라 「옮겨 온 주문 포함」 안내를 안 붙임(숫자는 그대로)
  // [2026-11-28] 방송 «전체보기»에선 일부 줄만 넘긴 주문이 원래 주문서 + 넘겨받은 묶음으로 두 번 세져 상태 칩 숫자가 많던 것(결제완료 4,223 vs 실제 4,217) — 칩 숫자에서만 그 묶음을 뺌(목록·물건챙기기 그대로)
  const statusChipCountOrders = useMemo(
    () => (filters.broadcast === "all" ? filteredOrdersForCounts.filter((order) => !order.pickPull || order.pickPull.whole) : filteredOrdersForCounts),
    [filteredOrdersForCounts, filters.broadcast],
  );
  const toRealOrder = (order: LiveOrder): LiveOrder => (order.pickPull ? orders.find((o) => o.id === originalOrderIdOf(order)) || order : order);

  useEffect(() => {
    if (!filteredOrders.length) {
      setSelectedOrderId("");
      // [2026-10-21 사장님 요청] 목록이 잠깐 비거나(새로고침 중) 처리 후 필터에서 빠져도 주문상세 창은 닫지 않는다.
      //   (예전엔 여기서 창을 닫아 「저절로 꺼짐」 — 입금확인 취소·차단 등 처리 뒤 필터 결과가 0이 되면 닫혔다)
      return;
    }

    setSelectedOrderId((current) => {
      if (current && filteredOrders.some((order) => order.id === current)) return current;
      return filteredOrders.find((order) => order.paymentStatus === "manual_match_needed")?.id || filteredOrders[0].id;
    });
  }, [filteredOrders]);

  // [2026-10-21] 주문상세가 열린 동안 목록을 다시 불러오는 사이(잠깐 비거나 그 주문이 아직 안 들어옴)에도
  //   마지막으로 본 그 주문을 계속 보여준다 → 창이 비거나 닫히지 않게(표시만).
  const lastDrawerOrderRef = useRef<LiveOrder | null>(null);
  const selectedOrder = useMemo(() => {
    const found = resolveDrawerOrder(drawer, orders, filteredOrders, selectedOrderId);
    if (drawer.kind === "order") {
      if (found) lastDrawerOrderRef.current = found;
      else if (lastDrawerOrderRef.current?.id === drawer.orderId) return lastDrawerOrderRef.current;
    }
    return found;
  }, [drawer, orders, filteredOrders, selectedOrderId]);

  const closeOrderDetail = () => {
    setDrawer({kind: "closed"});
  };

  const openManualMatchForOrder = (order: LiveOrder) => {
    // 우측 입금매칭 패널을 해당 주문 매칭모드로 연다.
    setSelectedOrderForMatch(order);
    setDrawer({kind: "match", orderId: order.id});
  };

  // [2026-10-21 입금 통합] 「입금」 창 맨 위 칩(입금매칭 N / 입금내역) — 화면 전환만
  const depositModeChips = (
    <AdminLiveDepositModeChips
      mode={drawer.kind === "deposits" ? "ledger" : "match"}
      unmatchedCount={unmatchedDepositCount}
      onChange={(mode) => {
        // 고른 주문(selectedOrderForMatch)은 그대로 두고 칩만 바꾼다
        if (mode === "ledger") { setMatchInitial(null); setDrawer({kind: "deposits"}); }
        else setDrawer({kind: "match", orderId: selectedOrderForMatch?.id ?? null});
      }}
    />
  );

  const refreshAfterManualMatch = async () => {
    await loadOrders({ silent: true });
    await loadDepositsFromServer();
  };

  // [2026-09-08 4단계-B] 방송시작 = 확인창(LiveBroadcastStartModal)에서 미션까지 정하고 시작.
  //   ① 방송 ON(기존 로직 그대로) → ② 미션: 켜기면 "끄기 → 켜기" 두 번 저장해 시작시각·앵커를 이번 방송으로 새로 잡는다
  //   (지난 방송 미션이 켜진 채 남아 있으면 ON→ON 이라 시작시각이 안 바뀌어 옛 주문까지 세는 문제 방지).
  //   미션 저장 실패는 방송 시작을 막지 않는다(토스트로 안내).
  const startBroadcast = async (input: { title: string; youtubeUrl?: string }) => {
    setBroadcastStartDraft(input);
  };

  const saveMissionSettings = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/admin-live/mission", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    if (!res.ok || !j?.ok) throw new Error(j?.message || `HTTP ${res.status}`);
  };

  const confirmStartBroadcast = async (confirmInput: BroadcastStartConfirmInput) => {
    const input = broadcastStartDraft;
    if (!input) return;

    setSavingBroadcast(true);

    try {
      // No heuristic/latest-draft lookup: the operator must explicitly select an ID.
      const target = broadcasts.find((b) => b.id === confirmInput.broadcastId);
      if (!target || String(target.status || "").toUpperCase() !== "OFF" ||
          target.started_at || target.is_deleted === true) {
        throw new Error("선택한 방송이 이미 시작됐거나 목록에서 변경되었습니다. 새로고침 후 다시 선택해주세요.");
      }
      await activateBroadcast(target.id);
      setBroadcastStartDraft(null);

      // 미션 — 방송이 ON 이 된 다음에 저장해야 앵커가 이번 방송으로 잡힌다
      const mission = confirmInput.mission;
      try {
        if (mission) {
          const base = { goalType: mission.goalType, goalValue: mission.goalValue, rewardAmount: mission.rewardAmount, title: mission.title };
          await saveMissionSettings({ ...base, active: false });
          await saveMissionSettings({ ...base, active: true });
          showAdminToast(`미션 게이지 켜짐 · 목표 ${mission.goalValue.toLocaleString("ko-KR")}${mission.goalType === "amount" ? "원" : "개"}`, "success");
        } else {
          // 이번 방송은 미션 없음 — 지난 방송 미션이 켜진 채 남아 있으면 끈다(위젯·게이지가 엉뚱하게 뜨지 않게)
          const res = await fetch("/api/admin-live/mission", { cache: "no-store" });
          const j = (await res.json().catch(() => null)) as { ok?: boolean; active?: boolean; goalType?: string; goal?: number; reward?: number; title?: string } | null;
          if (j?.ok && j.active) {
            await saveMissionSettings({ active: false, goalType: j.goalType, goalValue: j.goal, rewardAmount: j.reward, title: j.title });
          }
        }
      } catch (error) {
        showAdminToast("방송은 시작됐지만 미션 설정 저장에 실패했어요. 이벤트 › 미션 탭에서 직접 켜 주세요.\n\n" + (error instanceof Error ? error.message : String(error)), "warning");
      }

      await loadBroadcasts();
      await loadOrders();
      setFilters((prev) => ({ ...prev, broadcast: "current" }));
    } catch (error) {
      showAdminToast("방송시작 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setSavingBroadcast(false);
    }
  };

  const saveBroadcast = async (input: { title: string; youtubeUrl?: string }) => {
    if (!activeBroadcast) {
      showAdminToast("수정할 현재 방송이 없습니다. 먼저 방송을 시작해주세요.", "warning");
      return false;
    }

    setSavingBroadcast(true);

    try {
      await updateAdminLiveBroadcast({
        broadcastId: activeBroadcast.id,
        title: input.title,
        youtubeUrl: input.youtubeUrl,
        expectedUrl: String(activeBroadcast.youtube_live_url || ""),
      });
      await loadBroadcasts();
      return true;
    } catch (error) {
      showAdminToast("방송 저장 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
      return false;
    } finally {
      setSavingBroadcast(false);
    }
  };

  const endBroadcast = async () => {
    if (!activeBroadcast) {
      showAdminToast("종료할 현재 방송이 없습니다.", "warning");
      return;
    }

    const ok = await showAdminConfirm(
      [
        "현재 방송을 종료할까요?",
        "",
        activeBroadcast.public_title || "방송제목 없음",
        "",
        "종료시간이 저장되고 현재 방송 상태가 OFF로 바뀝니다.",
      ].join("\n")
    );

    if (!ok) return;

    const endedAtIso = new Date().toISOString();
    const summary = buildLiveBroadcastEndSummary({
      broadcast: activeBroadcast,
      orders,
      endedAtIso,
    });

    setSavingBroadcast(true);

    try {
      // [2026-09-08 4단계-B] 미션 결과는 방송이 아직 ON 일 때 읽어야 한다(진행률은 ON 방송 기준으로만 계산됨)
      let missionSnap: { goalType: "count" | "amount"; goal: number; reward: number; title: string; current: number; pct: number } | null = null;
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 6000);
        const res = await fetch("/api/admin-live/mission", { cache: "no-store", signal: controller.signal });
        window.clearTimeout(timer);
        const j = (await res.json().catch(() => null)) as { ok?: boolean; active?: boolean; goalType?: string; goal?: number; reward?: number; title?: string; current?: number; pct?: number } | null;
        if (j?.ok && j.active && Number(j.goal || 0) > 0) {
          missionSnap = {
            goalType: j.goalType === "amount" ? "amount" : "count",
            goal: Number(j.goal || 0),
            reward: Number(j.reward || 0),
            title: String(j.title || ""),
            current: Number(j.current || 0),
            pct: Number(j.pct || 0),
          };
        }
      } catch {
        /* 미션 조회 실패 — 요약에 미션 없음으로 표시 */
      }

      await endAdminLiveBroadcast(activeBroadcast.id);

      // 미션도 함께 종료(mission_active=false → 위젯 숨김, 구간 끝 고정). 실패해도 방송 종료엔 영향 없음
      if (missionSnap) {
        let ended = false;
        try {
          await saveMissionSettings({ active: false, goalType: missionSnap.goalType, goalValue: missionSnap.goal, rewardAmount: missionSnap.reward, title: missionSnap.title });
          ended = true;
        } catch {
          ended = false;
        }
        const mission: LiveBroadcastEndMission = { ...missionSnap, achieved: missionSnap.pct >= 100, ended };
        summary.mission = mission;
      }

      // [2026-09-07] 방문자 수 — 접속 기록(visitor_visits)에서 이 방송 방문자만 읽어 표시(읽기 전용, 실패해도 종료엔 영향 없음)
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 6000);
        const res = await fetch("/api/admin-live/visit-stats", { cache: "no-store", signal: controller.signal });
        window.clearTimeout(timer);
        const json = await res.json().catch(() => null);
        const row = Array.isArray(json?.broadcasts)
          ? json.broadcasts.find((b: any) => String(b?.broadcastId ?? "") === String(activeBroadcast.id))
          : null;
        summary.visitorText = row
          ? `${Number(row.visitors) || 0}명 (방문 ${Number(row.visits) || 0}회)`
          : json?.available === false
            ? "접속 기록 없음"
            : "이 방송 접속 기록 없음";
      } catch {
        summary.visitorText = "접속 기록 확인 실패";
      }

      try {
        await saveLiveBroadcastEndReport({
          broadcast: activeBroadcast,
          summary,
          endedAtIso,
        });
      } catch (reportError) {
        showAdminToast(
          "방송종료는 완료됐지만 요약 리포트 저장에 실패했습니다.\n\n" +
            (reportError instanceof Error ? reportError.message : String(reportError)),
          "warning"
        );
      }

      await loadBroadcasts();
      await loadOrders();
      setBroadcastEndSummary(summary);

      // 방송 종료 → 텔레그램 결산(곁다리·실패해도 종료엔 영향 없음).
      // [2026-10-22 사장님] 보내기 전 작은 창에서 포인트 사용금액을 직접 넣을 수 있게(비우면 실제값). 자동발송 토글이 꺼져 있으면 창도 안 띄움.
      void (async () => {
        try {
          const st = await fetch("/api/admin-live/telegram", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
          if (!st?.ok || st.reportOnEnd === false) return;
          const bc = activeBroadcast;
          const paidInBroadcast = orders.filter((o) => (o.broadcastId === bc.id || isOrderInsideBroadcastTime(o.createdAt, bc)) && !o.pickPull && o.paymentStatus !== "canceled" && ["paid", "auto_paid", "manual_paid", "card_paid"].includes(o.paymentStatus));
          const pointUsedActual = paidInBroadcast.reduce((sum, o) => sum + Math.max(0, Number(o.pointUsedAmount || 0)), 0);
          setTgEndModal({ title: bc.public_title || "방송", pointUsedActual });
        } catch { /* 결산 창 못 띄워도 종료엔 영향 없음 */ }
      })();
    } catch (error) {
      showAdminToast("방송종료 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setSavingBroadcast(false);
    }
  };

  const criteriaLabel = buildCriteriaLabel({ ...filters, status: "all" }).replace(" · 상태 전체보기", "");  // [2026-11-28] 숫자 띠는 상태 칩 무관

  // 사이드바 예외 배지 (읽기 전용 카운트): 정산제외(테스트) 제외, 매칭필요/카드미결제 — 필터와 무관하게 로드된 전체 주문 기준
  // (취소 주문은 paymentStatus가 "canceled"라 아래 조건에 자연 제외됨)
  const badgeBase = orders.filter((o) => o.excludeFromSettlement !== true);
  const exceptionBadges = {
    needMatch: badgeBase.filter((o) => o.paymentStatus === "manual_match_needed").length,
    cardUnpaid: badgeBase.filter((o) => o.paymentMethod === "카드결제" && o.paymentStatus === "card_unpaid").length,
  };

  // [2026-09-08 5단계] 큰 메뉴·작은 탭·레일 열림(자동: 방송 중이면 열림)
  const activeTopMenu = getAdminLiveTopMenu(topMenuOf(activeMenu));
  const activeSubTabs = ADMIN_LIVE_SUB_TABS[activeTopMenu.key];
  const railOpen = railOpenChoice;   // 방송 중이라고 «저절로» 열지 않는다 — 사장님이 고른 상태를 그대로

  return (
    <div className={`min-h-screen bg-canvas text-ink ${theme === "dark" ? "dark" : ""}`} data-ruru-controltower-shell="layout-b-pages-rail-v4">
      <div className="flex min-h-screen">
        <AdminLiveSidebar
          activeMenu={activeMenu}
          theme={theme}
          onToggleTheme={toggleTheme}
          navOpen={navOpen}
          onCloseNav={() => setNavOpen(false)}
          exceptionBadges={exceptionBadges}
          onExceptionBadgeClick={(kind) => {
            // [UX 2026-07-06] 배지 클릭 = 그 예외 주문만 바로 보기: 주문·입금 › 실시간 주문 + 기간/범위 전체 + 해당 상태 필터
            setActiveMenu("orders");
            setNavOpen(false);
            setFilters((prev) => ({
              ...prev,
              broadcast: "all",
              scope: "all",
              date: "all",
              status: kind === "match" ? "manual_match_needed" : "card_unpaid",
            }));
          }}
          onMenuChange={(nextMenu) => {
            setActiveMenu(nextMenu);
          }}
          broadcastOn={Boolean(activeBroadcast)}
          onOpenVisitStats={() => { setActiveMenu("visits"); }}
          onOpenAssistant={() => setAssistantOpen(true)}
          onOpenSearch={() => setPaletteOpen(true)}
          onOpenTodos={() => setTodoOpen(true)}
          todoCounts={todoCounts}
          onOpenRail={() => setRailOpen(true)}
          broadcastCard={{
            title: activeBroadcast ? broadcastTitle : "",
            startedAt: activeBroadcast?.started_at || activeBroadcast?.created_at || null,
            saving: savingBroadcast,
            onStart: () => { void startBroadcast({ title: broadcastTitle, youtubeUrl: broadcastYoutubeUrl }); },
            onEnd: () => { void endBroadcast(); },
            onManage: () => setBroadcastManageOpen(true),
            paused: broadcastPaused,
            onTogglePause: () => { void handleTogglePaused(); },
          }}
        />

        <main className="flex min-w-0 flex-1 flex-col px-4 pb-20 pt-3 md:px-4 md:py-3">
          {/* [2026-11-27 사장님] 음성 자동화(예산) 띠 뺌 — 기록 0건·방송 중 10초마다 서버 조회하던 것(VoiceBudgetPanel 파일은 보존) */}
          {/* [2026-10-22 폰] 햄버거 「메뉴」 버튼 삭제 — 폰은 하단 5칸 메뉴(AdminLiveBottomNav), 「더보기」가 옛 사이드바 서랍을 연다 */}

          {/* [2026-09-08 5단계 · 레이아웃 B] 왼쪽 = 큰 메뉴 화면(통째로 전환) / 오른쪽 = 접이식 방송·채팅 레일 */}
          {/* [2026-09-08 사장님 지적] 메뉴마다 크기가 제각각이면 안 된다.
              → 모든 화면이 이 «하나의 틀» 안에 들어간다. 가로=화면 전체, 세로=화면 높이-헤더. 예외 없음. */}
          <div className="mx-auto flex w-full max-w-[1720px] flex-1 flex-col">
            <div className="flex min-w-0 flex-1 flex-col">
              {/* 화면 제목 + 작은 탭 */}
              {/* 페이지가 스크롤해도 화면 이름·탭은 위에 붙어 있다(내용이 뒤로 지나가도 가려지지 않게 배경 지정) */}
              <div className="sticky top-0 z-30 -mx-4 -mt-3 mb-2 flex flex-wrap items-end justify-between gap-2 border-b border-line bg-canvas px-4 pt-2 md:-mx-4 md:px-4">
                {/* 모바일은 모든 하위 화면을 선택 목록으로 제공하고, 데스크톱은 기존 탭을 유지한다. */}
                <div className={`flex w-full min-w-0 flex-wrap items-end gap-3 md:flex-nowrap ${activeMenu==='products'?'':'md:w-auto'}`}>
                  <h1 className="shrink-0 whitespace-nowrap pb-2 text-[20px] font-bold tracking-tight text-ink">{activeTopMenu.label}</h1>
                  {activeMenu==='products' && <div ref={setProductHeaderTarget} className="flex min-w-0 flex-1" />}
                  {activeSubTabs.length > 1 ? (
                    <>
                    <select
                      aria-label={`${activeTopMenu.label} 화면 선택`}
                      value={depositDrawerOpen?'payments':activeMenu==='reports'?'sales':activeMenu==='customers'?`customers:${customersActiveTab}`:activeMenu}
                      onChange={event=>{
                        const v = event.target.value;
                        if (v.startsWith("customers:")) { setCustomersInitialTab(v.slice(10) as "members" | "ai-members" | "issues" | "chatlog" | "loyalty" | "link"); setCustomersOpenTabAt(Date.now()); setActiveMenu("customers"); return; }
                        setActiveMenu(v as typeof activeMenu);
                      }}
                      className="mb-2 min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-base font-bold md:hidden"
                    >
                      {activeSubTabs.filter((tab) => tab.custTab !== "link" || customersLinkPendingCount > 0 || (activeMenu === "customers" && customersActiveTab === "link")).map(tab=>{ const v = tab.custTab ? `customers:${tab.custTab}` : tab.key; return <option key={v} value={v}>{tab.label}</option>; })}
                    </select>
                    <div className="hidden min-w-0 items-center gap-1 overflow-x-auto md:flex [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {activeSubTabs.filter((tab) => tab.custTab !== "link" || customersLinkPendingCount > 0 || (activeMenu === "customers" && customersActiveTab === "link")).map((tab) => {
                        const active = depositDrawerOpen ? tab.key === "payments"
                          : tab.custTab ? (activeMenu === "customers" && customersActiveTab === tab.custTab)
                          : tab.key === (activeMenu==='reports'?'sales':activeMenu);
                        // [2026-10-21 a3-2] 고객 탭 배지(미해결 이슈·계정 잇기 대기) — 패널 안 탭바가 숨겨져 여기서 보여준다
                        const badge = tab.custTab === "issues" ? openIssueCount : tab.custTab === "link" ? customersLinkPendingCount : 0;
                        return (
                          <button
                            key={tab.custTab ? `customers:${tab.custTab}` : tab.key}
                            type="button"
                            onClick={() => {
                              if (tab.custTab) { setCustomersInitialTab(tab.custTab); setCustomersOpenTabAt(Date.now()); }
                              setActiveMenu(tab.key);
                            }}
                            className={[
                              "-mb-px shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2 text-[14px] font-bold transition",
                              active ? "border-ink text-ink" : "border-transparent text-ink-mute hover:text-ink",
                            ].join(" ")}
                          >
                            {tab.label}
                            {badge > 0 ? <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[12px] font-semibold ${active ? "bg-ink text-white" : "bg-warn-bg text-warn-tx"}`}>{badge}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                    </>
                  ) : null}
                </div>
                {/* [2026-10-21 입금 통합] 머리줄 「입금매칭 열기」 버튼 삭제 — 「입금」 탭 하나로 연다 */}
              </div>

              {youtubeAuthDown ? (
                <div role="alert" className="mb-3 flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-danger-tx/40 bg-danger-bg px-4 py-3 text-sm font-black text-danger-tx">
                  <span>유튜브 연결이 끊겼어요 — 채팅 기록·주문 감사 글·시청자 수가 멈춰 있어요.</span>
                  <a href="/api/youtube/oauth-start" className="inline-flex h-11 shrink-0 items-center rounded-xl bg-danger-tx px-4 text-sm font-black text-white">다시 연결</a>
                </div>
              ) : null}

              {loadError && activeMenu === "orders" ? (
                <div className="mb-3 shrink-0 rounded-2xl border border-danger-tx/40 bg-danger-bg px-4 py-3 text-sm font-black text-danger-tx">
                  주문 데이터 불러오기 실패: {loadError}
                </div>
              ) : null}

              {/* ▼▼ 모든 메뉴 공통 틀 — 여기 안쪽만 화면마다 다르다 ▼▼ */}
              {/* [2026-10-22 폰] 폰은 판 1겹 — 바깥 틀 테두리·둥근 모서리 없음(안쪽 화면이 자기 판을 가짐) */}
              <div className={`w-full rounded-2xl border border-line bg-surface max-md:rounded-none max-md:border-0 max-md:bg-transparent ${SCREEN_SHELL_HEIGHT}`}>

              {/* ── 방송 › 방송 콘솔 ── */}
              {/* [2026-10-21 a4-1] 「방송」 화면 삭제 — 컨트롤타워(LiveHeader)는 아래 방송 관리 창으로, 숫자 띠·미션은 실시간 주문에 이미 있음, 라이브 현황(LiveStatsPanel)은 판매분석 위로 */}

              {/* ── 방송 › 채팅주문 대기열(판정 결과 확인 전용, 담기 없음) ── */}
              {/* [2026-11-27 사장님] 채팅주문 대기열 뺌(8/19 이후 사용 0) — 옛 주소 ?panel=chatorder 는 실시간 주문으로 */}

              {/* ── 방송 › 이벤트 (항상 마운트 → 명단·상태 유지. 탭이 아닐 땐 숨김) ── */}
              <div hidden={activeMenu !== "event"} className="h-full">
                <AdminLiveEventRoulettePanel
                  embedded
                  renderTrigger={false}
                  controlledOpen={activeMenu === "event"}
                  onRequestClose={() => { setActiveMenu("orders"); }}
                  activeBroadcastId={activeBroadcast?.id || null}
                  selectedBroadcastId={filters.broadcast === "current" ? activeBroadcast?.id || null : broadcasts.find((broadcast) => broadcast.id === filters.broadcast)?.id || null}
                  filteredOrderGroupIds={filteredOrdersNoPull.map((o) => String(o.groupId))}
                  onOpenCustomer={(customerRef) => {
                    const requestedAt = Date.now();
                    setEventCustomerRef(customerRef);
                    setEventCustomerOpenAt(requestedAt);
                    setCustomersInitialTab("members");
                    setCustomersOpenTabAt(requestedAt);
                    setActiveMenu("customers");
                  }}
                />
              </div>

              {/* ── 방송 › 방송 기록·리포트 (읽기 전용) ── */}
              {activeMenu === "reports" || activeMenu === "sales" ? (
                <div className="flex flex-col gap-3">
                  {/* [2026-10-21 a4-1] 라이브 현황(이번 방송 KPI·TOP) — 방송 메뉴에서 이리로. a4-2 에서 「판매·정산」 탭으로 정리 예정 */}
                  {/* [2026-11-28] 방송 없을 땐 빈 상자 안 보임 */}
                  {activeBroadcast?.id ? (
                  <div className="px-4 pt-4">
                    <LiveStatsPanel orders={orders} activeBroadcastId={activeBroadcast.id} onOpenReport={() => { setActiveMenu("reports"); }} />
                  </div>
                  ) : null}
                  <SalesAnalysisPanel initialBroadcastId={activeBroadcast?.id || null} />
                </div>
              ) : null}

              {/* ── 주문·입금 › 실시간 주문 ── */}
              {activeMenu === "orders" ? (
                <div className="flex flex-col gap-3 p-4 max-md:px-0 max-md:pt-1">{/* [2026-10-25 폰] 판 1겹 — 바깥 main 여백 16 만 */}
                  <div className="shrink-0">
                    <div className={ordersLoadingMore ? "opacity-50 transition-opacity" : "transition-opacity"} title={ordersLoadingMore ? "이전 주문까지 다 받으면 숫자가 맞춰져요" : undefined}><LiveStatsCards orders={statsOrders} criteriaLabel={criteriaLabel} movedInOrders={movedInOrders} /></div>
                  </div>
                  <div className="shrink-0">
                    <LiveMissionGauge
                      broadcastOn={Boolean(activeBroadcast)}
                      onOpenMission={() => { setActiveMenu("event"); }}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <LiveOrderTable
                      orders={tableOrders}
                      countBaseOrders={statusChipCountOrders}
                      pickingBaseOrders={pickingBaseOrders}
                      allWorkOrders={[...orders.filter(o=>!wholeMovedIds.has(String(o.id))),...pulledVirtualOrders]}
                      selectedPickingBroadcastId={filters.scope === "shop" ? null : filters.broadcast === "current" ? activeBroadcast?.id || null : broadcasts.find(b => b.id === filters.broadcast)?.id || null}
                      allBroadcastPickingOrders={(() => {
                        const bc = filters.broadcast === "current" ? activeBroadcast : broadcasts.find(b => b.id === filters.broadcast);
                        if (!bc || filters.scope === "shop") return undefined;
                        const id = String(bc.id);
                        const base = orders.filter(o => String(o.broadcastId || "") === id && !wholeMovedIds.has(String(o.id)));
                        const transferred = pulledOrdersForView(pulledVirtualOrders,{kind:"broadcast",broadcastId:id,startedDay:toDateKey(bc.started_at || null)});
                        return [...base,...transferred.filter(o => !base.some(b => String(b.id) === String(o.id)))];
                      })()}
                      allOrderCount={orders.length}
                      selectedOrderId={selectedOrder?.id || ""}
                      loading={loading}
                      filters={filters}
                      broadcastOptions={broadcastOptions}
                      broadcastCalendar={broadcastCalendar}
                      shopOrderCalendar={shopOrderCalendar}
                      broadcastStartedAt={activeBroadcast?.started_at || activeBroadcast?.created_at || null}
                      onSelectOrder={(picked) => {
                        // [2026-10-22] 가져온 줄 가상 묶음을 눌러도 «원래 주문» 상세를 연다(수정·입금은 원래 주문에서)
                        const order = toRealOrder(picked);
                        // 사이드 패널 단일 슬롯: 주문상세 열 때 입금매칭은 닫음
                        setSelectedOrderForMatch(null);
                        setSelectedOrderId(order.id);
                        setDrawer({kind: "order", orderId: order.id});
                      }}
                      onFiltersChange={setFilters}
                      keywordEverywhereCount={keywordEverywhereCount}
                      loadingMore={ordersLoadingMore}
                      onRefresh={loadOrders}
                      onOpenManualMatch={(order) => openManualMatchForOrder(toRealOrder(order))}
                      onOpenCardPay={(order) => setCardPayOrder(toRealOrder(order))}
                      onSelectForMatch={(picked) => { const order = toRealOrder(picked); setSelectedOrderForMatch(order); setDrawer({kind: "match", orderId: order.id}); }}
                    />
                  </div>
                </div>
              ) : null}

              {/* ── 주문·입금 › 정산 ── */}
              {activeMenu === "settlement" ? (
                <div className="p-5">
                  <AdminLiveSettlementPanel
                    orders={orders}
                    onGoToUnpaidOrders={() => {
                      // 미수금 줄 → 주문·입금 화면에서 «미입금 주문만» 바로 보기 (읽기 전용 이동, 돈 로직 무관)
                      setActiveMenu("orders");
                      setFilters((prev) => ({ ...prev, broadcast: "all", scope: "all", date: "all", status: "unpaid" }));
                    }}
                  />
                </div>
              ) : null}

              {/* ── 상품 ── */}
              {activeMenu === "products" ? (
                <AdminLiveProductManagePopup
                  key="products"
                  headerTarget={productHeaderTarget}
                  embedded
                  activeBroadcastId={activeBroadcast?.id || null}
                  onClose={() => {}}
                  initialTab={lastProductTab}
                  onTabChange={setLastProductTab}
                  initialSearch={lastProductSearch}
                  onSearchChange={setLastProductSearch}
                />
              ) : null}

              {/* ── 고객 › 회원·이슈·단골 ── */}
              {activeMenu === "customers" ? (
                <div className="flex h-full flex-col gap-3 p-4 max-md:px-0 max-md:pt-1">
                  {/* [2026-09-08] 방송 콘솔에 있던 「고객이슈」 요약 — 사람에 관한 건 고객 메뉴로
                      [2026-09-21 사장님] 「맨 위에 떠서 레이아웃이 이상함」 — 세로로 길던 레일을
                        «한 줄 띠»로 바꿨다. 미해결 0건이면 띠 자체가 안 뜬다.
                        자세한 내용은 아래 「고객이슈」 탭에서 본다(같은 내용을 두 번 안 보여준다). */}
                  {/* [2026-09-25] 「고객이슈」 탭 안에서는 아래 탭이 같은 내용을 보여주므로 위쪽 알림 띠를 숨긴다. */}
                  {/* [2026-10-21] 노란 「미해결 고객이슈」 띠는 화면에서 숨김(맨 위 「고객이슈 N」 배지가 대신). 숫자 세기용으로만 붙여 둔다 */}
                  {customersActiveTab !== "issues" ? (
                    <div className="hidden">
                      <LiveIssueRailPanel
                        variant="banner"
                        onCountChange={setOpenIssueCount}
                        onOpenAll={() => { setCustomersInitialTab("issues"); setCustomersOpenTabAt(Date.now()); }}
                      />
                    </div>
                  ) : null}
                  <div className="min-h-0 min-w-0 flex-1">
                    <AdminLiveCustomersPanel
                      embedded
                      orders={orders}
                      initialTab={customersInitialTab}
                      openTabAt={customersOpenTabAt}
                      openCustomerRef={eventCustomerRef}
                      openCustomerAt={eventCustomerOpenAt}
                      openIssueCount={openIssueCount}
                      onTabChange={setCustomersActiveTab}
                      hideTabBar
                      onLinkPendingCountChange={setCustomersLinkPendingCount}
                      onClose={() => setCustomersInitialTab("members")}
                    />
                  </div>
                </div>
              ) : null}

              {/* ── 옛 「쪽지·공지사항」 주소(?panel=notice) → 설정 › 공지사항 [2026-10-21] ── */}
              {activeMenu === "notice" ? (
                <div className="w-full">
                  <AdminLiveSettingsPanel
                    key="settings-from-notice"
                    initialTab="notices"
                    onOpenNotice={() => {}}
                    onOpenEvent={() => { setActiveMenu("event"); }}
                    onNavigationGuardChange={registerSettingsGuard}
                  />
                </div>
              ) : null}

              {/* ── 고객 › 접속 기록 (읽기 전용) ── */}
              {activeMenu === "visits" ? (
                <VisitStatsView embedded style={{ height: "100%" }} />
              ) : null}

              {/* ── 설정 ── */}
              {activeMenu === "settings" ? (
                <div className="w-full">
                  <AdminLiveSettingsPanel
                    onOpenNotice={() => { setActiveMenu("notice"); }}
                    onOpenEvent={() => { setActiveMenu("event"); }}
                    onNavigationGuardChange={registerSettingsGuard}
                  />
                </div>
              ) : null}

              </div>
              {/* ▲▲ 공통 틀 끝 ▲▲ */}
            </div>

            {/* 오른쪽 접이식 방송·채팅 레일 (어느 화면에서든) */}
            <AdminLiveBroadcastRail
              open={railOpen}
              onToggle={() => setRailOpen(!railOpen)}
              broadcastOn={Boolean(activeBroadcast)}
              videoRatio={videoRatio}
              youtubeUrl={activeBroadcast?.youtube_live_url || ""}
              activeBroadcastId={activeBroadcast?.id || null}
            />
          </div>

          {/* [2026-10-22 폰] 하단 5칸 메뉴 — md 미만만 */}
          <AdminLiveBottomNav
            activeMenu={activeMenu}
            onMenuChange={(k) => { setActiveMenu(k); setNavOpen(false); }}
            onOpenAssistant={() => setTodoOpen(true)}
            todoBadge={todoCounts?.total || 0}
            onMore={() => setNavOpen(true)}
            moreOpen={navOpen}
            badge={exceptionBadges.needMatch + exceptionBadges.cardUnpaid}
          />

          {/* [2026-12-08] 취소한 주문서 뒤에 들어온 입금 알림(읽기 전용) */}
          <CanceledDepositAlerts refreshKey={deposits.length} onOpen={(depositId, name) => {
            setMatchInitial({ depositId, search: name });
            setSelectedOrderForMatch(null);
            if (name) setFilters((prev) => ({ ...prev, keyword: name }));
            setDrawer({ kind: "match", orderId: null });
          }} />

          {/* 주문상세 / 입금매칭 — 우측 오버레이 드로어(슬라이드인, 위로 떠서 표를 밀지 않음). 단일 슬롯. */}
          {drawer.kind !== "closed" ? (
              <AdminLiveSideDrawer title={depositDrawerOpen ? "입금" : "주문상세"}
                width={depositDrawerOpen ? 560 : 420}
                onClose={() => { setDrawer({kind: "closed"}); setSelectedOrderForMatch(null); setMatchInitial(null); }}>
                {drawer.kind === "deposits" ? <>{depositModeChips}<div className="p-3"><AdminLivePaymentPanel presentation="drawer" deposits={deposits} orderGroups={orderGroups} onRefresh={loadDepositsFromServer} onBankdaSync={syncBankdaDepositsOnly}
                  onOpenMatch={(row) => {
                    // [a4-3] 입금내역(조회) → 입금매칭(처리): 주문 선택 없이, 이 입금을 체크한 채 연다. 매칭 API·판정은 입금매칭 창 그대로.
                    const id = Number(row?.id);
                    setMatchInitial({ depositId: Number.isFinite(id) ? id : null, search: String(row?.depositor_name ?? "").trim() });
                    setSelectedOrderForMatch(null);
                    // 입금매칭 창의 「주문 찾기」 버튼과 같은 동작: 뒤 주문표를 입금자명으로 검색해 주문을 바로 고르게
                    const name = String(row?.depositor_name ?? "").trim();
                    if (name) setFilters((prev) => ({ ...prev, keyword: name }));
                    setDrawer((current) => transitionAdminLiveDrawer(current, { kind: "match", orderId: null }));
                  }} /></div></> : matchPanelOpen ? (
                  <div className="flex h-full min-h-0 flex-col">
                  {depositModeChips}
                  <div className="flex min-h-0 flex-1 flex-col">
                  <LiveFloatingMatchPanel
                    key={matchInitial ? `dep-${matchInitial.depositId ?? "x"}` : "match"}
                    initialDepositId={matchInitial?.depositId ?? null}
                    initialSearch={matchInitial?.search ?? ""}
                    deposits={deposits}
                    orders={filteredOrdersNoPull}
                    allOrders={orders}
                    onClose={() => { setDrawer({kind: "closed"}); setSelectedOrderForMatch(null); setMatchInitial(null); }}
                    onMatched={refreshAfterManualMatch}
                    onSearchFilter={(keyword) => setFilters((prev) => ({ ...prev, keyword }))}
                    selectedOrderForMatch={selectedOrderForMatch}
                    onClearSelectedOrder={() => setSelectedOrderForMatch(null)}
                  />
                  </div>
                  </div>
                ) : selectedOrder && orderDetailOpen ? (
                  <LiveOrderDetailDrawer
                    order={selectedOrder}
                    onOpenManualMatch={openManualMatchForOrder}
                    onClose={closeOrderDetail}
                    onAfterStatusChange={() => loadOrders({ silent: true })}
                    onOpenCardPay={(o) => setCardPayOrder(o)}
                  />
                ) : null}
              </AdminLiveSideDrawer>
          ) : null}
          <style>{`@keyframes ruruSidePanelIn { from { opacity: 0; transform: translateX(24px); } to { opacity: 1; transform: translateX(0); } }`}</style>

          {/* 카드결제 복사창 (카드미결제 배지 → 페이스터) */}
          {cardPayOrder && (
            <AdminLiveCardPayPopup
              order={cardPayOrder}
              onClose={() => setCardPayOrder(null)}
              onAfterStatusChange={loadOrders}
              activeBroadcastId={activeBroadcast?.id ?? null}
            />
          )}

          {/* [2026-11-27 사장님] 채팅주문 읽기 루프(20초마다 서버 요청) 뺌 — 채팅주문 기능 안 씀(ChatOrderReaderLoop 파일 보존) */}

          {/* [2026-11-27] 유튜브 채팅 기록 창 — 주문상세·주문서 줄 「채팅」에서 창 이벤트로 열림 */}
          <YoutubeChatLogDrawer />

          {paletteOpen ? (
            <AdminQuickPalette
              onClose={() => { setPaletteOpen(false); setPaletteWriting(false); }}
              startInWriting={paletteWriting}
              onOpenCustomer={(ref: PaletteCustomerRef) => {
                const requestedAt = Date.now();
                setEventCustomerRef(ref);
                setEventCustomerOpenAt(requestedAt);
                setCustomersInitialTab("members");
                setCustomersOpenTabAt(requestedAt);
                setActiveMenu("customers");
              }}
              onShowInOrders={(keyword) => {
                setActiveMenu("orders");
                setFilters((prev) => ({ ...prev, broadcast: "all", scope: "all", date: "all", status: "all", keyword }));
              }}
              onOpenIssues={() => {
                setCustomersInitialTab("issues");
                setCustomersOpenTabAt(Date.now());
                setActiveMenu("customers");
              }}
              onOpenMemos={() => { setPaletteOpen(false); setAssistantOpen(true); }}
              onOpenTodos={() => { setPaletteOpen(false); setTodoOpen(true); }}
              todoTotal={todoCounts ? todoCounts.total : null}
            />
          ) : null}

          {todoOpen ? (
            <AdminTodoDrawer
              onClose={() => setTodoOpen(false)}
              onSearch={() => { setTodoOpen(false); setPaletteWriting(false); setPaletteOpen(true); }}
              onWrite={() => { setTodoOpen(false); setPaletteWriting(true); setPaletteOpen(true); }}
              onOldMemos={() => { setTodoOpen(false); setAssistantOpen(true); }}
              onGoIssues={() => {
                setCustomersInitialTab("issues");
                setCustomersOpenTabAt(Date.now());
                setActiveMenu("customers");
              }}
            />
          ) : null}

          {assistantOpen ? (
            <AdminLiveAssistantDrawer
              onClose={() => setAssistantOpen(false)}
              onShowInOrders={(keyword) => {
                // 실시간 주문서 검색칸에 넣고 기간·방송·상태 전체로(보기 전용)
                setActiveMenu("orders");
                setFilters((prev) => ({ ...prev, broadcast: "all", scope: "all", date: "all", status: "all", keyword }));
                setAssistantOpen(false);
              }}
            />
          ) : null}

          {/* [2026-10-21 a4-1] 방송 관리 창 — 옛 「방송」 메뉴의 컨트롤타워 그대로(핸들러 동일), 자리만 창으로 */}
          {broadcastManageOpen ? (
            <AdminLiveSideDrawer title="현재 방송 설정" width={560} onClose={() => setBroadcastManageOpen(false)}>
              <div className="space-y-3 p-3">
                <LiveHeader
                  activeBroadcast={activeBroadcast}
                  savingBroadcast={savingBroadcast}
                  videoRatio={videoRatio}
                  onVideoRatioChange={setVideoRatio}
                  onStartBroadcast={startBroadcast}
                  onEndBroadcast={endBroadcast}
                  onSaveBroadcast={saveBroadcast}
                  title={broadcastTitle}
                  onTitleChange={setBroadcastTitle}
                  youtubeUrl={broadcastYoutubeUrl}
                  onYoutubeUrlChange={setBroadcastYoutubeUrl}
                  productCount={broadcastProductCount ?? undefined}
                  shopOpen={shopOpen}
                  onToggleShopOpen={handleToggleShopOpen}
                  widgetCardOn={widgetCardOn}
                  onToggleWidgetCard={handleToggleWidgetCard}
                  onSaveFeedPin={handleSaveFeedPin}
                />
              </div>
            </AdminLiveSideDrawer>
          ) : null}

          <LiveBroadcastStartModal
            open={Boolean(broadcastStartDraft)}
            broadcastTitle={broadcastStartDraft?.title || broadcastTitle}
            drafts={broadcasts.filter((b) => String(b.status || "").toUpperCase() === "OFF" && !b.started_at && b.is_deleted !== true).map((b) => ({ id: b.id, title: b.public_title || "제목 없음" }))}
            saving={savingBroadcast}
            onCancel={() => setBroadcastStartDraft(null)}
            onConfirm={confirmStartBroadcast}
          />

          {tgEndModal ? (
            <TelegramReportSendModal
              title="방송 결산 텔레그램"
              scopeLabel={`${tgEndModal.title} · 방송 시작~종료`}
              pointUsedActual={tgEndModal.pointUsedActual}
              sending={tgEndSending}
              onClose={() => setTgEndModal(null)}
              onSend={sendEndReport}
            />
          ) : null}
          {broadcastEndSummary ? (
            <LiveBroadcastEndSummaryModal
              summary={broadcastEndSummary}
              onClose={() => setBroadcastEndSummary(null)}
              onOpenSettlement={() => {
                setBroadcastEndSummary(null);
                setActiveMenu("settlement");
              }}
            />
          ) : null}

          <AdminLiveQuickProductDrawer activeBroadcastId={activeBroadcast?.id || null} />
        </main>
      </div>
    </div>
  );
}
