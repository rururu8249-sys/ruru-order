"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LiveOrder } from "./types";
import { exportLiveOrdersForPicking, exportLiveOrdersForRosen } from "./adminLiveOrderExcelExport";
import LivePickingPanel from "./LivePickingPanel";
import WorkScopePickerModal from "./WorkScopePickerModal";
import type {WorkScopeChoice,WorkScopeKind} from "@/lib/adminWorkScope";
import { fetchExchangeMarks } from "@/lib/exchangeMarks";
import LiveCartHoldsModal from "./LiveCartHoldsModal";
import { supabase } from "@/lib/supabase";
import { resolveOrderItemPhoto } from "@/lib/orderItemPhoto";
import { showAdminToast } from "@/lib/adminToast";
type LiveOrderCancelViewFilterValue = "all" | "active" | "canceled"; // 취소보기 필터 UI는 제거됨(항상 "all"). 표시 로직 무변경.
import AdminLiveEventRoulettePanel from "./AdminLiveEventRoulettePanel";
import { openPaysterRightHalf } from "./AdminLiveCardPayPopup";
import { paymentStatusDetail, shippingStatusLabel } from "@/lib/orderLabels";
import BroadcastCalendarPicker, { type BroadcastCalendarItem } from "./BroadcastCalendarPicker";
import { useLiveOrderShipped } from "./useLiveOrderShipped";
import { buildCustomerOrderCopyText, buildManyCustomerOrderCopyText, buildManyOrderItemsCopyText, buildOrderItemsCopyText, buildPaymentRequestNote, buildPaymentRequestKakao, paymentRequestToast } from "./liveOrderCustomerCopy";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { useAdminMemoPins } from "./useAdminMemoPins";
import AdminMemoPin, { SupplierMemoPin } from "./AdminMemoPin";
import { isAutoTestRow } from "@/lib/autoTestOrder";
import { pickingProgress, isPickingComplete, pickingScope } from "@/lib/orderPicking";
import ProductPagination from "./ProductPagination";
import { pullInText, pickPullMovedFromText, pickPullMovedToText } from "@/lib/orderPickPull";
import { pulledAwayTargets } from "./liveOrderPickPull";
import { ChatLogMatchBadge, useChatLogMatch } from "./ChatLogMatchBadge";
import { AcceptMatchBadge, useAcceptMatch } from "./AcceptMatchBadge";
import { fetchOrderMemoTexts } from "./OrderItemMemos";
import { directPriceItemIds as directPriceItemIdsOf } from "@/lib/directPriceItems";
import { issueMarkKind, issueTargetItemIds, isStrikeKind, targetTextFromReturnReason, refundShipState } from "@/lib/orderIssueMarks";

// 총금액 표시 전용: 포인트 사용 주문은 실결제금액(상품금액 + 택배비 - 사용포인트)으로 표시한다.
// - 단일상품: final_amount에 포인트가 이미 반영돼 기존 값과 동일(변화 없음)
// - 다중상품: final_amount 합이 포인트 차감 전이라 정가로 보이던 문제를 "표시 단계에서만" 바로잡음
// order.totalAmount 자체는 바꾸지 않으므로 매출 합계·매칭 기대금액 등 다른 로직에는 영향 없음.
// 카드결제는 기존 표시(카드금액/부가세 포함)를 유지.
function displayPayableAmount(order: LiveOrder): number {
  const base = Number(order.totalAmount || 0) || Number(order.finalAmount || 0);
  const point = Number(order.pointUsedAmount || 0);
  const isCard = String(order.paymentMethod || "").includes("카드");
  if (point <= 0 || isCard) return base;
  const gross = Number(order.productAmount || 0) + Number(order.shippingFee || 0);
  return gross > 0 ? Math.max(0, gross - point) : base;
}

// 현재 페이지를 새로고침 사이에 보존하기 위한 sessionStorage 키(보기 상태 전용).
const LIVE_ORDERS_PAGE_KEY = "ruru_live_orders_page";

export type LiveOrderDateFilter = "all" | "today" | "yesterday" | "7days" | "month" | "lastmonth" | "custom";
export type LiveOrderScopeFilter = "all" | "broadcast" | "shop";
export type LiveOrderStatusFilter =
  | "all"
  | "paid"
  | "unpaid"
  | "manual_match_needed"
  | "bank_paid"
  | "card_unpaid"
  | "card_paid"
  | "canceled"
  | "shipped"
  | "ready";

export type LiveOrderFilters = {
  broadcast: string;
  scope: LiveOrderScopeFilter;
  date: LiveOrderDateFilter;
  customStartDate: string;
  customEndDate: string;
  status: LiveOrderStatusFilter;
  keyword: string;
};

type BroadcastOption = {
  value: string;
  label: string;
};

type SortMode = "latest" | "nickname_asc" | "nickname_desc";

function money(value: number) {
  return `${Number(value || 0).toLocaleString("ko-KR")}원`;
}

function normalizeText(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function todayAlwaysOrderLabel() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

  return `${mm}${dd}(${weekdays[now.getDay()]}) 공구·상시주문`;
}

function buildItemText(item: LiveOrder["items"][number]) {
  return normalizeText(`${item.productName} ${item.optionText}`);
}

function getTotalQty(order: LiveOrder) {
  return (order.items || []).reduce((sum, item) => sum + Number(item.qty || 0), 0);
}


function getVisibleOrderSummaryParts(order: LiveOrder) {
  const items = order.items || [];

  if (!items.length) {
    return {
      parts: [order.orderSummary || "-"],
      hiddenCount: 0,
    };
  }

  const itemTexts = items.map(buildItemText).filter(Boolean);

  if (itemTexts.length <= 1) {
    return {
      parts: [itemTexts[0] || order.orderSummary || "-"],
      hiddenCount: 0,
    };
  }

  const maxChars = 70;
  const visible: string[] = [];
  let usedLength = 0;

  itemTexts.forEach((itemText) => {
    const nextLength = usedLength + itemText.length + (visible.length > 0 ? 3 : 0);

    if (nextLength <= maxChars) {
      visible.push(itemText);
      usedLength = nextLength;
    }
  });

  if (visible.length === 0) {
    return {
      parts: [itemTexts[0]],
      hiddenCount: itemTexts.length - 1,
    };
  }

  return {
    parts: visible,
    hiddenCount: itemTexts.length - visible.length,
  };
}

// 시각 = 오늘이면 「09:04」, 그 밖은 「2026.11.25」/「09:04」 두 줄(2027-01-02 변경, VER3 한 줄 표기 대체)
function orderTimeText(src?: string | null) {
  if (!src) return "-";
  const d = new Date(src);
  if (isNaN(d.getTime())) return src;
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) return `${hh}:${mi}`;
  const md = `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  // [2027-01-02 사장님 「2027년 표기 누락·날짜 깨짐」] 다른 해는 88px 칸에 안 들어가 잘렸음 → 「2026.12.30」/「22:09」 두 줄.
  // 올해도 연도 표시(01.01 만 보이면 몇 년인지 헷갈림) — 오늘 것만 시각만.
  // [2027-01-02 19:58 사장님] 「2027.01.01(금)」처럼 요일까지.
  const wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()];
  return `${d.getFullYear()}.${md}(${wd})\n${hh}:${mi}`;
}
// [2026-12-01 사장님 「주문내역 칸이 남아도는데 표시할 수 있는 만큼」] 상품을 줄마다(최대 3줄) — 이름 · 옵션 · 개수. 넘치면 「외 N개」. 표시 전용.
const ORDER_LINE_MAX = 3;
function itemOptionText(it: NonNullable<LiveOrder["items"]>[number]) {
  const parts = [it.color, it.size].map((v) => String(v ?? "").trim()).filter((v) => v && v !== "없음");
  // [2026-12-02 사장님] 색·사이즈 없는 상품의 자리표시 「옵션」 글자는 빼고 개수만
  const raw = String(it.optionText || "").replace(/없음/g, "").replace(/^[\s/·]+|[\s/·]+$/g, "").trim();
  return parts.length ? parts.join(" / ") : (raw === "옵션" ? "" : raw);
}
function OrderItemLines({ order }: { order: LiveOrder }) {
  const items = order.items || [];
  if (items.length === 0) {
    return <div className="min-w-0 truncate text-[14px] font-medium text-ink">{String(order.orderSummary || "-")}</div>;
  }
  const shown = items.slice(0, ORDER_LINE_MAX);
  const rest = items.length - shown.length;
  // [2026-12-02 사장님 「아보카도는 왜 표시되다 말아」] 고객이슈(교환·반품·환불·기타) 표시 주문도 상품 줄마다 — 유형 배지는 첫 줄 앞, 취소선은 대상 줄에만(renderOrderSummary 와 같은 판정)
  const mark = (() => {
    const returnStatus = String((order as any).returnStatus ?? "");
    if (!returnStatus) return null;
    const kind = issueMarkKind({ returnStatus });
    const ids = new Set(issueTargetItemIds(items.map((it) => ({ id: String(it.id), productId: it.productId, productName: it.productName, color: it.color, size: it.size, qty: it.qty })), { targetText: targetTextFromReturnReason((order as any).returnReason) }));
    return { kind, ids, strike: isStrikeKind(kind) };
  })();
  return (
    <>
      {shown.map((it, i) => {
        const opt = itemOptionText(it);
        const struck = !!mark && mark.strike && mark.ids.has(String(it.id ?? ""));
        // [2026-12-04 사장님 「단톤만 넘겼는데 다른 상품도 같이 넘어와」] DB는 고른 줄만 넘어가 있었음(실측) — 원래 주문 쪽에서 어느 줄을 넘겼는지 안 보였던 게 문제.
        //   원래 주문(가상 묶음 아님)에서 다른 출고로 넘긴 줄만 회색 + 「넘김」 표시. 표시 전용.
        const pulledAway = !order.pickPull && Boolean(it.pickPulledFor || it.pickPulledAt);
        return (
          <div key={String(it.id ?? i)} className={`min-w-0 truncate text-[14px] font-medium leading-[20px] ${struck ? "text-ink-mute line-through" : pulledAway ? "text-ink-mute" : "text-ink"}`} title={`${String(it.productName || "").trim()}${opt ? ` · ${opt}` : ""} · ${Number(it.qty || 1)}개${pulledAway ? " · 다른 출고로 넘긴 상품" : ""}`}>
            {pulledAway ? <span className="mr-1.5 inline-block rounded bg-surface-2 px-1 align-middle text-[11px] font-black leading-[18px] text-ink-soft">옮김</span> : null}
            {i === 0 && mark ? <span className={`mr-1.5 inline-block rounded px-1 align-middle text-[11px] font-black leading-[18px] no-underline ${mark.kind === "교환" ? "bg-warn-bg text-warn-tx" : mark.kind === "출고" ? "bg-surface-2 text-ink-soft" : "bg-danger-bg text-danger-tx"}`}>{mark.kind}{mark.ids.size > 1 ? ` ${mark.ids.size}` : ""}</span> : null}
            {String(it.productName || "-").trim()}
            <span className="text-[12px] font-normal text-ink-mute"> · {opt ? `${opt} · ` : ""}{Number(it.qty || 1)}개</span>
          </div>
        );
      })}
      {rest > 0 ? <div className="text-[12px] font-black text-ink-soft">외 {rest}개</div> : null}
    </>
  );
}

function renderOrderSummary(order: LiveOrder, wrap = false) {
  const { parts, hiddenCount } = getVisibleOrderSummaryParts(order);
  // [UI 2026-07-06] 여러 상품을 한 칸에 다 구겨넣으면 각각 "룰..."로 뭉개져 아무것도 못 읽음
  // → 첫 상품은 온전히 + "외 N개"로 표시. 전체 목록은 hover(title)와 주문상세에서 확인.
  const firstPart = parts[0] || "-";
  const restCount = hiddenCount + Math.max(0, parts.length - 1);
  const fullText = [...parts].join(", ") + (hiddenCount > 0 ? ` 외 ${hiddenCount}개` : "");
  // [2026-10-22 사장님] 환불·반품 기록이 있는 주문은 그 대상 줄에 취소선(표시 전용) — 첫 상품이 대상이면 줄 긋고, 대상이 뒤에 숨은 상품이면 빨간 라벨로 알림(유형 배지는 닉네임 칸 returnBadge 가 이미 표시)
  const mark = (() => {
    const returnStatus = String((order as any).returnStatus ?? "");
    if (!returnStatus) return null;
    const kind = issueMarkKind({ returnStatus });
    const ids = new Set(issueTargetItemIds((order.items || []).map((it) => ({ id: String(it.id), productId: it.productId, productName: it.productName, color: it.color, size: it.size, qty: it.qty })), { targetText: targetTextFromReturnReason((order as any).returnReason) }));
    if (ids.size === 0) return null;
    return { kind, strikeFirst: isStrikeKind(kind) && ids.has(String(order.items?.[0]?.id ?? "")), count: ids.size };
  })();

  return (
    <span className={wrap ? "inline-flex min-w-0 max-w-full flex-wrap items-start gap-x-2 gap-y-1 whitespace-normal" : "inline-flex min-w-0 max-w-full items-center gap-2 overflow-hidden whitespace-nowrap"} title={fullText}>
      {mark && !mark.strikeFirst ? <span className={`inline-block shrink-0 rounded px-1 text-[11px] font-black leading-[18px] ${mark.kind === "교환" ? "bg-warn-bg text-warn-tx" : mark.kind === "출고" ? "bg-surface-2 text-ink-soft" : "bg-danger-bg text-danger-tx"}`}>{mark.kind}{mark.count > 1 ? ` ${mark.count}` : ""}</span> : null}
      <span className={`${wrap ? "min-w-0 break-words [overflow-wrap:anywhere]" : "truncate"}${mark?.strikeFirst ? " line-through text-ink-mute" : ""}`}>{firstPart}</span>
      {restCount > 0 && (
        <span className="shrink-0 font-black text-ink-soft">외 {restCount}개</span>
      )}
    </span>
  );
}

// [2026-08-31 사장님 지시] 「매칭필요」「카드미결제」 배지 옆에 같은 뜻의 버튼이 또 있어 중복이었다.
//   → 배지 자체를 누르면 입금매칭/카드결제가 열린다(핸들러가 넘어온 경우). 다른 상태 배지는 표시 전용 그대로.
function statusBadge(order: LiveOrder, actions?: { onMatch?: () => void; onCardPay?: () => void }) {
  // 시안 ① 팔레트(딥로즈 테마): 입금확인=green / 매칭필요=amber / 대기·미결제=red / 취소=muted / 카드완료=blue
  const base = { borderRadius: "8px", padding: "4px 8px", fontSize: "11px", fontWeight: 800, display: "inline-block" } as const;
  const green = { background: "var(--color-ok-bg)", color: "var(--color-ok-tx)" };
  const amber = { background: "var(--color-warn-bg)", color: "var(--color-warn-tx)" };
  const red = { background: "var(--color-danger-bg)", color: "var(--color-danger-tx)" };
  const blue = { background: "var(--color-info-bg)", color: "var(--color-info-tx)" };
  const muted = { background: "var(--color-surface-3)", color: "var(--color-ink-soft)" };

  if (order.paymentStatus === "canceled") {
    // [2026-12-13] 무통장 취소 주문서도 배지 누르면 입금매칭(찾아보기만 — 확인 버튼은 패널에서 잠김)
    if (actions?.onMatch && !String(order.paymentMethod || "").includes("카드")) {
      return (
        <button type="button" title="누르면 입금매칭이 열립니다(찾아보기만)" onClick={(e) => { e.stopPropagation(); actions.onMatch?.(); }}
          style={{ ...base, ...muted, border: "1px solid var(--color-line)", cursor: "pointer", display: "inline-flex", alignItems: "center", minHeight: "32px" }}>
          주문서취소
        </button>
      );
    }
    return <span style={{ ...base, ...muted }}>주문서취소</span>;
  }
  if (order.paymentStatus === "manual_match_needed") {
    if (actions?.onMatch) {
      return (
        <button type="button" title="누르면 입금매칭이 열립니다" onClick={(e) => { e.stopPropagation(); actions.onMatch?.(); }}
          style={{ ...base, ...amber, border: "1px solid var(--color-warn-tx)", cursor: "pointer", display: "inline-flex", alignItems: "center", minHeight: "32px" }}>
          매칭필요
        </button>
      );
    }
    return <span style={{ ...base, ...amber }}>매칭필요</span>;
  }
  if (order.paymentStatus === "card_unpaid") {
    if (actions?.onCardPay) {
      return (
        <button type="button" title="누르면 카드결제 창이 열립니다" onClick={(e) => { e.stopPropagation(); actions.onCardPay?.(); }}
          style={{ ...base, ...red, border: "1px solid var(--color-danger-tx)", cursor: "pointer", display: "inline-flex", alignItems: "center", minHeight: "32px" }}>
          카드미결제
        </button>
      );
    }
    return <span style={{ ...base, ...red }}>카드미결제</span>;
  }
  if (order.paymentStatus === "unpaid") {
    return <span style={{ ...base, ...red }}>미입금</span>;
  }
  if (order.paymentStatus === "card_paid") {
    return <span style={{ ...base, ...blue }}>카드결제완료</span>;
  }
  // [2026-09-09 사장님 요청] 자동/수동을 배지에서 다시 구분한다(예전 방식 복귀).
  //   어느 쪽으로 확인된 건지 표에서 바로 보여야 사고를 잡는다. 돈 판정은 코드로 하므로 무관.
  if (order.paymentStatus === "auto_paid") {
    return <span style={{ ...base, ...green }} title={paymentStatusDetail("auto_paid")}>자동입금확인</span>;
  }
  if (order.paymentStatus === "manual_paid") {
    return <span style={{ ...base, ...green }} title={paymentStatusDetail("manual_paid")}>수동입금확인</span>;
  }
  return <span style={{ ...base, ...green }}>입금확인</span>;
}

// [2026-10-22 → 2026-10-23 «출고 넘기기»] 표시 전용 배지 두 가지.
//   받는 쪽(넘겨받은 묶음): 「넘겨받은 주문 10.11(토) · 늦게 입고」
//   보낸 쪽(원래 주문):    「10.22(목) 남녀공용의류 출고로 넘김」
function pickPullBadge(order: LiveOrder) {
  // [2026-10-25 완전 이동] 주문서 전부를 옮긴 주문 — 옮겨 온 곳에선 「○○에서 옮김」(원래 자리엔 안 보임)
  if (order.pickPull?.whole) {
    return (
      <span className="inline-flex max-w-full items-center whitespace-normal break-keep rounded-[8px] text-left leading-snug border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-ink-soft" title={`원래 주문일 ${order.createdAt || ""} · 이 주문서는 여기로 옮겨 왔어요(원래 자리 화면에선 빠짐 · 받은 돈은 원래 방송에 셈)`}>
        {pickPullMovedFromText(order.pickPull.fromLabel, order.pickPull.reason)}
      </span>
    );
  }
  if (order.pickPull) {
    return (
      <span className="inline-flex max-w-full items-center whitespace-normal break-keep rounded-[8px] text-left leading-snug border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-ink-soft" title={`원래 주문일 ${order.createdAt || ""} · 이 상품만 여기로 옮겨 와 같이 보내요(금액은 원래 주문에)`}>
        {pullInText(order.createdAt, order.pickPull.reason, (order.items || []).reduce((n, it) => n + Math.max(1, Number(it.qty) || 1), 0))}
      </span>
    );
  }
  const targets = pulledAwayTargets(order);
  if (!targets.length) return null;
  const pulledQty = (order.items || []).filter((it) => it.pickPulledFor || it.pickPulledAt).length;
  const movedWhole = targets.length === 1 && pulledQty >= (order.items || []).length;
  return (
    <span className="inline-flex max-w-full items-center whitespace-normal break-keep rounded-[8px] text-left leading-snug border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-ink-soft" title="이 주문 상품을 다른 방송·날짜 주문서로 옮겨 그때 챙겨 보내요">
      {movedWhole
        ? pickPullMovedToText(/^\d{4}-\d{2}-\d{2}$/.test(targets[0]) ? targets[0] : "", /^\d{4}-\d{2}-\d{2}$/.test(targets[0]) ? "" : targets[0])
        : <>{targets.map((t) => pickPullMovedToText(/^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "", /^\d{4}-\d{2}-\d{2}$/.test(t) ? "" : t)).join(" · ")}{pulledQty < (order.items || []).length ? ` · ${pulledQty}개` : ""}</>}
    </span>
  );
}

// [2026-11-01] 구독 인증 무료배송 주문(표시 전용 — 배송비 계산은 손님 화면·서버가 이미 끝냄)
function subscribeBadge(order: LiveOrder) {
  // [2026-12-08] 구독 본인 응답 — 앞 주문서 배송비를 이 주문서에서 뺐으면 금액까지 한 배지로 / 앞 주문서 쪽은 회색 «돌려줌»
  const credit = Math.max(0, ...(order.items || []).map((it) => Number(it.subscribeShipCreditAmount) || 0));
  if (credit > 0) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full border border-ok-tx bg-ok-bg px-2 py-0.5 text-[11px] font-bold text-ok-tx" title="구독했어요(본인 응답) — 같은 방송 앞 주문서에서 낸 배송비를 이 주문서 금액에서 뺐어요">
        구독 무배 · 앞 배송비 −{credit.toLocaleString()}
      </span>
    );
  }
  if ((order.items || []).some((it) => it.subscribeShipCreditedTo)) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-ink-mute" title="이 주문서 배송비는 같은 방송 다음 주문서에서 돌려줬어요 — 이 주문서를 취소·환불할 때 배송비는 빼고 돌려주세요">
        배송비 다음 주문서에서 돌려줌
      </span>
    );
  }
  if (!(order.items || []).some((it) => it.subscribeFreeShipAt)) return null;
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-ok-tx bg-ok-bg px-2 py-0.5 text-[11px] font-bold text-ok-tx" title="유튜브 구독 인증으로 배송비 무료 적용된 주문 — 캡처는 설정 › 결제·배송 › 구독 인증 무료배송 기록에서">
      구독 무배
    </span>
  );
}

function returnBadge(order: LiveOrder) {
  // 반품/교환 기록 배지 (기록 전용 표시 — 정산/입금/상태 판정 무관)
  const raw = String(order.returnStatus || "").trim();
  if (!raw) return null;
  // [2026-12-13] 고객이슈와 같은 이름·색: 「반품(환불)」→환불(빨강) · 「반품(교환)」→교환(주황) · 그 밖 회색
  const s = raw.replace("반품(환불)", "환불").replace("반품(교환)", "교환");
  const tone = s.includes("환불") || s.includes("반품") ? "border-danger-tx bg-danger-bg text-danger-tx" : s.includes("교환") ? "border-warn-tx bg-warn-bg text-warn-tx" : "border-line bg-surface-2 text-ink-soft";
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[12px] font-semibold ${tone}`} title={order.returnReason || undefined}>
      {s}
    </span>
  );
}

function testOrderBadge(order: LiveOrder) {
  // 테스트 주문 배지는 화면에서 숨김(칸 차지 방지). isTestOrder 판정/필터/정산제외 로직은 그대로 유지됨.
  return null;
  if (!order.isTestOrder) return null;

  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full border border-danger-tx bg-danger-bg px-2 py-1 text-[11px] font-black text-danger-tx"
      title={[
        order.testOrderReason || "운영자 테스트 계정 주문",
        order.operatorTestPhone ? `전화번호 ${order.operatorTestPhone}` : "",
        order.excludeFromSettlement ? "정산제외 예정" : "",
        order.excludeFromPaymentMatch ? "입금확인 제외 예정" : "",
        order.excludeFromShipping ? "송장제외 예정" : "",
        order.excludeFromPicking ? "피킹제외 예정" : "",
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      테스트 주문
    </span>
  );
}

function inventoryStatusBadge(order: LiveOrder) {
  const items = order.items || [];
  const restoredItem = items.find((item) => {
    const status = normalizeText(item.inventoryRestoreStatus).toLowerCase();
    return status === "restored_total" || status === "restored_option" || Boolean(item.inventoryRestoredAt);
  });

  if (restoredItem) {
    return (
      <span
        className="inline-flex shrink-0 items-center rounded-full border border-info-tx/35 bg-info-bg px-2 py-1 text-[11px] font-black text-info-tx"
        title={restoredItem.inventoryRestoreMemo || restoredItem.inventoryRestoreStatus || "주문취소 재고복구 완료"}
      >
        재고복구완료
      </span>
    );
  }

  const deductedItem = items.find((item) => {
    const status = normalizeText(item.inventoryDeductionStatus).toLowerCase();
    return status === "deducted_total" || status === "deducted_option" || Boolean(item.inventoryDeductedAt);
  });

  if (deductedItem) {
    // [UI 2026-07-06] 정상(차감완료)은 무표시 — 전 행에 초록 배지가 반복되면 정보가 아니라 소음.
    // 예외(재고차감제외·복구됨 등)만 아래에서 배지로 표시해 눈에 띄게. 판정 로직은 무변경.
    return null;
  }

  const skippedItem = items.find((item) => {
    const status = normalizeText(item.inventoryDeductionStatus).toLowerCase();
    return status.startsWith("skipped_");
  });

  if (skippedItem) {
    return (
      <span
        className="inline-flex shrink-0 items-center rounded-full border border-line bg-surface-2 px-2 py-1 text-[11px] font-black text-ink-soft"
        title={skippedItem.inventoryDeductionMemo || skippedItem.inventoryDeductionStatus || "재고차감 제외"}
      >
        재고차감제외
      </span>
    );
  }

  return null;
}


// 인라인/플로팅 매칭 패널 공용 입금 타입/헬퍼 (ManualPaymentMatchDrawer와 동일 기준 — 표시·정렬용. 확정은 기존 API 호출)
export type LiveMatchDeposit = {
  id?: number | string;
  depositor_name?: string;
  amount?: number;
  deposited_time?: string;
  created_at?: string;
  match_status?: string;
  confirmed_at?: string | null;
};

export function isUnmatchedLiveDeposit(d: LiveMatchDeposit) {
  const status = String(d.match_status || "").trim();
  if (!status || status === "미확인" || status === "미매칭") return !d.confirmed_at;
  return !(Boolean(d.confirmed_at) || ["수동입금확인", "자동입금확인", "입금확인", "매칭완료", "처리완료", "완료"].includes(status));
}

export function liveDepositNameScore(depositName: string, nickname: string, customerName: string) {
  const norm = (s: string) => String(s || "").replace(/\s+/g, "").toLowerCase();
  const d = norm(depositName);
  const n = norm(nickname);
  const c = norm(customerName);
  if (!d) return 0;
  if (n && d === n) return 100;
  if (c && d === c) return 95;
  if (n && (d.includes(n) || n.includes(d))) return 80;
  if (c && (d.includes(c) || c.includes(d))) return 75;
  return 0;
}

const LIVE_WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// deposited_time이 "HH:MM[:SS]" 시간만이면 날짜는 created_at에서, 시간은 deposited_time에서 (드로어 getDepositTimeLabel과 동일 기준)
export function resolveLiveDepositDate(d: LiveMatchDeposit): { date: Date | null; timeText: string } {
  const raw = String(d.deposited_time || "").trim();
  const createdRaw = String(d.created_at || "").trim();
  let timeText = "";
  let dateSource = raw;
  if (/^\d{1,2}:\d{2}$/.test(raw)) {
    timeText = raw.length === 4 ? `0${raw}` : raw;
    dateSource = createdRaw;
  } else if (/^\d{1,2}:\d{2}:\d{2}$/.test(raw)) {
    timeText = raw.slice(0, 5);
    dateSource = createdRaw;
  }
  const dt = new Date((dateSource || createdRaw || raw).replace(" ", "T"));
  if (Number.isNaN(dt.getTime())) return { date: null, timeText };
  if (!timeText) timeText = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  return { date: dt, timeText };
}

// 날짜 형식: 2026.06.05(금) 20:54
export function liveDepositDateLabel(d: LiveMatchDeposit) {
  const { date, timeText } = resolveLiveDepositDate(d);
  if (!date) return String(d.deposited_time || d.created_at || "-").trim() || "-";
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}.${mm}.${dd}(${LIVE_WEEKDAYS[date.getDay()]}) ${timeText || "-"}`;
}

// 오늘(로컬) 입금 여부
export function isLiveDepositToday(d: LiveMatchDeposit) {
  const { date } = resolveLiveDepositDate(d);
  if (!date) return false;
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

// 주문의 매칭 키(그룹/행ID/금액) — 인라인/플로팅 공용
export function deriveLiveOrderMatchKeys(order: LiveOrder) {
  const o = order as any;
  const orderIds = (o.orderIds || o.order_ids || (Array.isArray(order.items) ? order.items.map((i: any) => Number(i.id)) : []))
    .map((v: any) => Number(v))
    .filter((v: number) => Number.isFinite(v) && v > 0);
  const orderGroupId = o.groupId || o.orderGroupId || o.order_group_id || order.id || "";
  const expectedAmount = Number(order.totalAmount || 0) || Number(order.finalAmount || 0) || 0;
  return { orderIds, orderGroupId, expectedAmount };
}

// 물건챙기기와 주문목록은 picked_at 하나로 챙김을 판정한다.
const PICK_PAID_STATUSES = ["paid", "auto_paid", "manual_paid", "card_paid"];
function pickStateOf(order: LiveOrder) {
  return pickingProgress(order.items || []);
}
function hasInvoicePrinted(order: LiveOrder) { return (order.items || []).some((it) => Boolean(it.invoicePrintedAt)); }
function firstInvoicePrintedAt(order: LiveOrder) { for (const it of order.items || []) { if (it.invoicePrintedAt) return it.invoicePrintedAt; } return ""; }
function hasPickingListPrinted(order: LiveOrder) { return (order.items || []).some((it) => Boolean(it.pickingListPrintedAt)); }
function firstPickingListPrintedAt(order: LiveOrder) { for (const it of order.items || []) { if (it.pickingListPrintedAt) return it.pickingListPrintedAt; } return ""; }
function isShippedComplete(order: LiveOrder) { return String((order as { shippingStatus?: unknown }).shippingStatus || "").trim() === "출고완료"; }
function matchesWorkFilter(order: LiveOrder, wf: string) {
  if (!PICK_PAID_STATUSES.includes(order.paymentStatus ?? "")) return false; // 작업 현황은 결제완료 기준
  const shipped = isShippedComplete(order);
  if (wf === "shipped") return shipped;
  if (wf === "printed") return hasInvoicePrinted(order) && !shipped;
  const { total, got } = pickStateOf(order);
  if (wf === "none") return !isPickingComplete({ total, got });
  if (wf === "done") return isPickingComplete({ total, got });
  return true;
}

// [㉕-C] 작업 칩(표시 전용). 챙김 상태 · 송장출력 · 물건챙기기 엑셀.
function PickChip({ order }: { order: LiveOrder }) {
  const { total, got } = pickStateOf(order);
  if (isPickingComplete({ total, got })) {
    return <span className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-ok-bg px-1.5 py-0.5 text-[11px] font-black leading-none text-ok-tx">✓ 챙김</span>;
  }
  if (got > 0) {
    return <span className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-rose-soft px-1.5 py-0.5 text-[11px] font-black leading-none text-rose-deep">안 챙김 · {got}/{total}개 확인</span>;
  }
  return <span className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-surface-2 px-1.5 py-0.5 text-[11px] font-black leading-none text-ink-mute">안 챙김</span>;
}
function InvoiceChip({ order }: { order: LiveOrder }) {
  if (!hasInvoicePrinted(order)) return null;
  const at = firstInvoicePrintedAt(order);
  return <span title={at ? `송장 처음 출력: ${new Date(at).toLocaleString("ko-KR")}` : "송장 출력함"} className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-info-bg px-1.5 py-0.5 text-[11px] font-black leading-none text-[var(--color-info-tx)]">송장출력</span>;
}
function PickingListChip({ order }: { order: LiveOrder }) {
  if (!hasPickingListPrinted(order)) return null;
  const at = firstPickingListPrintedAt(order);
  return <span title={at ? `물건챙기기 엑셀: ${new Date(at).toLocaleString("ko-KR")}` : "물건챙기기 엑셀 받음"} className="inline-flex items-center justify-center whitespace-nowrap rounded-lg bg-surface-2 px-1.5 py-0.5 text-[11px] font-black leading-none text-ink-mute">엑셀</span>;
}

type Props = {
  orders: LiveOrder[];
  /** [㉕-B] 상태 칩 숫자용 — matchesStatus 만 뺀 목록(상태 필터 걸어도 칩 숫자가 안 무너지게). 없으면 기존 orders 기준. */
  countBaseOrders?: LiveOrder[];
  /** [㉚] 물건챙기기 범위용 — 방송·범위·기간만 적용(상태칩·검색 무관). 없으면 countBaseOrders → orders. */
  pickingBaseOrders?: LiveOrder[];
  /** Full exact-broadcast range for packing, independent of selected calendar date. */
  allBroadcastPickingOrders?: LiveOrder[];
  allWorkOrders?: LiveOrder[];
  selectedPickingBroadcastId?: string | null;
  allOrderCount: number;
  selectedOrderId: string;
  onSelectOrder: (order: LiveOrder) => void;
  onOpenManualMatch?: (order: LiveOrder) => void;
  onOpenCardPay?: (order: LiveOrder) => void;
  onRefresh?: () => void | Promise<void>;
  loading?: boolean;
  filters: LiveOrderFilters;
  onFiltersChange: (filters: LiveOrderFilters) => void;
  /** [2026-12-08] 검색어가 지금 범위 밖 주문에도 맞는 개수(전체 주문 기준) */
  keywordEverywhereCount?: number;
  /** [2026-12-08] 최근 1,000줄 먼저 보여 준 뒤 나머지 받는 중 */
  loadingMore?: boolean;
  broadcastOptions: BroadcastOption[];
  broadcastCalendar?: BroadcastCalendarItem[];
  shopOrderCalendar?: BroadcastCalendarItem[];
  broadcastStartedAt?: string | null;
  onSelectForMatch?: (order: LiveOrder) => void;
};




export default function LiveOrderTable({
  orders,
  countBaseOrders,
  pickingBaseOrders,
  allBroadcastPickingOrders,
  allWorkOrders,
  selectedPickingBroadcastId,
  allOrderCount,
  selectedOrderId,
  onSelectOrder,
  onOpenManualMatch,
  onOpenCardPay,
  onRefresh,
  loading = false,
  filters,
  onFiltersChange,
  keywordEverywhereCount,
  loadingMore,
  broadcastOptions,
  broadcastCalendar = [],
  shopOrderCalendar = [],
  broadcastStartedAt,
  onSelectForMatch,
}: Props) {
  // 현재 페이지를 새로고침(F5) 사이에 보존(보기 상태 전용). 1페이지면 저장 삭제 → 초기화 시 자연 정리.
  const [page, setPage] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    const v = Number(window.sessionStorage.getItem(LIVE_ORDERS_PAGE_KEY));
    return Number.isFinite(v) && v >= 1 ? v : 1;
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (page <= 1) window.sessionStorage.removeItem(LIVE_ORDERS_PAGE_KEY);
    else window.sessionStorage.setItem(LIVE_ORDERS_PAGE_KEY, String(page));
  }, [page]);
  const [pendingKeyword, setPendingKeyword] = useState(filters.keyword);
  const [sortMode, setSortMode] = useState<SortMode>("latest");
  const [pageSize, setPageSize] = useState(20); // [2026-10-21 a5-6] 기본 20건(사장님)
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [isMobile, setIsMobile] = useState(false);
  // [2026-10-22 폰] 기간·범위·상태 필터는 「필터」 버튼으로 접었다 편다(검색칸은 항상). PC 무관
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  useEffect(() => {
    const c = () => setIsMobile(typeof window !== "undefined" && window.innerWidth <= 640);
    c(); window.addEventListener("resize", c);
    return () => window.removeEventListener("resize", c);
  }, []);
  // [2026-09-08] 이 표 안에 있던 입금매칭 코드(드래그 드롭 핸들러·confirmWithDeposit·confirmWithoutDeposit·deriveOrderMatchKeys)는
  //   전부 제거. 드래그 시작(입금 목록 draggable)이 2026-06-14 4c6a8f6에서 사라진 뒤 어디서도 호출되지 않던 죽은 코드였고,
  //   아무 글자를 끌어다 놓아도 입금 id와 맞으면 확인창 없이 매칭되는 구멍이었다.
  //   입금 연결은 「입금매칭」 패널(LiveFloatingMatchPanel, 금액 일치일 때만 활성)로만 한다. API 무변경.
  // [2026-08-31 사장님 요청] 닉네임 밑 「모아 복사」를 없애고 — 그 주문서 한 건을
  //   주문 상세의 「고객용 복사」와 같은 형식(주소·입금상태·계좌 안내 포함)으로 바로 복사한다.
  //   표시·클립보드 전용 — 주문/입금/정산 데이터는 일절 변경하지 않는다.
  // [2026-08-31 사장님 요청] 제출된 주문서에 결제요청 — 결제수단·입금상태별 문구를 쪽지로 보낸다.
  //   발송은 기존 쪽지 API(/api/admin-live/customer-note) 재사용. 주문/입금/정산 데이터 무접촉.
  const [payRequestSending, setPayRequestSending] = useState("");
  const sendPaymentRequest = async (order: LiveOrder) => {
    const note = buildPaymentRequestNote(order);
    if (!note) { showAdminToast("이미 결제·입금확인이 끝난 주문이에요 — 결제요청이 필요 없습니다."); return; }
    const phone = String(order.phone || "").replace(/[^0-9]/g, "");
    if (!phone) { showAdminToast("전화번호가 없는 주문이라 쪽지를 보낼 수 없어요.", "error"); return; }
    if (!(await showAdminConfirm(`${order.nickname || order.name}님께 아래 쪽지를 보낼까요?\n\n${note.message}`, { title: "결제요청 쪽지", confirmText: "보내기" }))) return;
    if (payRequestSending) return;
    setPayRequestSending(order.id);
    try {
      const res = await fetch("/api/admin-live/customer-note", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ phone, title: note.title, message: note.message, kakao: buildPaymentRequestKakao(order) ?? undefined }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) { showAdminToast("결제요청 쪽지 실패\n\n" + (json?.message || `요청 실패(${res.status})`), "error"); return; }
      showAdminToast(json.duplicate || Number(json.sent) === 0 ? "조금 전에 이미 같은 쪽지를 보냈어요." : paymentRequestToast(order.nickname || order.name, json.kakao), "success");
    } finally { setPayRequestSending(""); }
  };

  const copyOrderForCustomer = async (order: LiveOrder) => {
    const text = buildCustomerOrderCopyText(order);
    try {
      await navigator.clipboard.writeText(text);
      showAdminToast(`${order.nickname || order.name} 주문서(상세)가 복사됐어요\n\n카톡 등에 붙여넣기 하세요.`, "success");
    } catch {
      showAdminToast("복사에 실패했어요. 한 번 더 눌러주세요.", "error");
    }
  };
  // [2026-12-08] 선택한 여러 주문서 상세를 한 번에(같은 손님 여러 주문서 → 한 덩어리)
  const copyManyOrdersForCustomer = async (list: LiveOrder[]) => {
    if (list.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildManyCustomerOrderCopyText(list));
      showAdminToast(list.length === 1 ? `${list[0].nickname || list[0].name} 주문서(상세)가 복사됐어요.` : `주문서 ${list.length}건 상세가 한 번에 복사됐어요.`, "success");
    } catch {
      showAdminToast("복사에 실패했어요. 한 번 더 눌러주세요.", "error");
    }
  };
  // [2026-11-15] 주문내용만(상품·옵션·수량) — 한 건 / 선택한 여러 건
  const copyOrderItemsOnly = async (list: LiveOrder[]) => {
    if (list.length === 0) return;
    const text = list.length === 1 ? buildOrderItemsCopyText(list[0]) : buildManyOrderItemsCopyText(list);
    try {
      await navigator.clipboard.writeText(text);
      showAdminToast(list.length === 1 ? `${list[0].nickname || list[0].name} 주문내용이 복사됐어요.` : `주문 ${list.length}건 주문내용이 복사됐어요.`, "success");
    } catch {
      showAdminToast("복사에 실패했어요. 한 번 더 눌러주세요.", "error");
    }
  };

  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState<"" | "rozen" | "picking">("");
  const [exportConfirm, setExportConfirm] = useState<"" | "rozen" | "picking">("");
  const [pickingOpen, setPickingOpen] = useState(false);
  const [workPickerKind,setWorkPickerKind] = useState<""|"invoice"|"picking">("");
  const [pickingChosenLabel,setPickingChosenLabel] = useState("");
  const [pickingIncludeUnpaid,setPickingIncludeUnpaid] = useState(true);
  const [pickingCanceledCount,setPickingCanceledCount] = useState(0);
  const [invoiceScopeOrders,setInvoiceScopeOrders] = useState<LiveOrder[]|null>(null);
  const [invoiceScopeMeta,setInvoiceScopeMeta] = useState<{kind:WorkScopeKind;label:string}>({kind:'current',label:'현재 필터'});
  type InvoiceHistory={id:string;created_at:string;scope_label:string;export_mode:string;order_count:number;line_count:number;order_snapshot:Array<{groupId:string;orderNo:string;items:Array<{product:string;option:string;qty:number}>}>};
  const [invoiceHistory,setInvoiceHistory] = useState<InvoiceHistory[]>([]);
  const [invoiceHistoryOpen,setInvoiceHistoryOpen]=useState(false);
  const [invoiceHistoryError,setInvoiceHistoryError]=useState("");
  const [invoiceHistoryBusy,setInvoiceHistoryBusy]=useState(false);
  const readInvoiceHistory=async()=>{
    setInvoiceHistoryBusy(true);setInvoiceHistoryError('');
    try {const res=await fetch('/api/admin-live/invoice-export-history',{cache:'no-store'});
      const j=await res.json();if(!res.ok||!j.ok)throw Error(j.message||'출력 이력 조회 실패');
      setInvoiceHistory(Array.isArray(j.history)?j.history:[]);
    }catch(e){setInvoiceHistoryError(e instanceof Error?e.message:'조회 실패');}
    finally{setInvoiceHistoryBusy(false)}
  };
  // Keep the opened work batch visible even when a live completion changes workFilter.
  // Resolve current order data by ID, so cancellations/payment updates still apply.
  const [pickingOrderIds, setPickingOrderIds] = useState<Set<string>>(new Set());
  // [2026-11-05 사장님 「선택한 주문서만 체크해서 물건챙기기」] 연 순간 체크한 주문이 있으면 그 주문만(필터·기간 무관), 없으면 필터 범위.
  const [pickingSelectedOrders, setPickingSelectedOrders] = useState<LiveOrder[] | null>(null);
  // [2026-07-13] 담김 현황(장바구니 선점) 팝업 — 표시 전용, 주문/돈 로직 무관
  const [cartHoldsOpen, setCartHoldsOpen] = useState(false);
  const [cartHoldSummary, setCartHoldSummary] = useState({ cartCount: 0, totalQty: 0 });
  const [cartHoldSummaryReady, setCartHoldSummaryReady] = useState(false);
  const [cartHoldCountChanged, setCartHoldCountChanged] = useState(false);
  const cartHoldSignatureRef = useRef("");
  const cartHoldPulseTimerRef = useRef<number | null>(null);

  const refreshCartHoldSummary = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    try {
      const response = await fetch("/api/admin-live/cart-holds?summary=1", { cache: "no-store" });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.ok) return;
      const next = {
        cartCount: Math.max(0, Math.floor(Number(json.summary?.cartCount) || 0)),
        totalQty: Math.max(0, Math.floor(Number(json.summary?.totalQty) || 0)),
      };
      const nextSignature = `${next.cartCount}:${next.totalQty}`;
      const previousSignature = cartHoldSignatureRef.current;
      cartHoldSignatureRef.current = nextSignature;
      setCartHoldSummary(next);
      setCartHoldSummaryReady(true);

      // 첫 조회는 현재 상태를 보여주기만 하고, 이후 실제 수량 변화만 짧게 강조한다.
      if (previousSignature && previousSignature !== nextSignature) {
        setCartHoldCountChanged(true);
        if (cartHoldPulseTimerRef.current !== null) window.clearTimeout(cartHoldPulseTimerRef.current);
        cartHoldPulseTimerRef.current = window.setTimeout(() => setCartHoldCountChanged(false), 1800);
      }
    } catch {
      // 보조 집계 실패가 주문 목록 사용을 막지 않게 하고 다음 주기에 다시 시도한다.
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void refreshCartHoldSummary(), 0);
    const timer = window.setInterval(() => void refreshCartHoldSummary(), 10_000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshCartHoldSummary();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      if (cartHoldPulseTimerRef.current !== null) window.clearTimeout(cartHoldPulseTimerRef.current);
    };
  }, [refreshCartHoldSummary]);

  const [cancelViewFilter, setCancelViewFilter] = useState<LiveOrderCancelViewFilterValue>("all");
  // 안 챙김에는 아직 일부만 챙긴 주문도 포함한다. 별도 중간 작업 단계는 없다.
  const [workFilter, setWorkFilter] = useState<"" | "none" | "done" | "printed" | "shipped">("");

  // 필터/정렬 변경 시 1페이지로. 단, 첫 마운트(새로고침으로 복원된 페이지)에는 리셋하지 않음.
  const cancelViewMountedRef = useRef(false);
  useEffect(() => {
    if (!cancelViewMountedRef.current) { cancelViewMountedRef.current = true; return; }
    setPage(1);
  }, [cancelViewFilter]);

  const filterChangeMountedRef = useRef(false);
  useEffect(() => {
    if (!filterChangeMountedRef.current) { filterChangeMountedRef.current = true; return; }
    setPage(1);
  }, [filters.broadcast, filters.scope, filters.date, filters.customStartDate, filters.customEndDate, filters.status, filters.keyword, sortMode, pageSize, workFilter]);

  // [㉕-B] 필터가 바뀌면 선택 초기화 — 안 보이는 주문이 선택된 채 남아 엉뚱하게 출고 처리되는 사고 방지.
  const selectionResetMountedRef = useRef(false);
  useEffect(() => {
    if (!selectionResetMountedRef.current) { selectionResetMountedRef.current = true; return; }
    setSelectedOrderIds(new Set());
  }, [filters.broadcast, filters.scope, filters.date, filters.customStartDate, filters.customEndDate, filters.status, filters.keyword, workFilter]);

  useEffect(() => {
    setPendingKeyword(filters.keyword);
  }, [filters.keyword]);

  const baseOrders = useMemo(() => {
    if (!broadcastStartedAt) return orders;
    // [버그수정 2026-07-06] 방송묶음 컷(방송 시작 이후만 표시)은 "현재 방송 + 기간 전체(기본 화면)"일 때만 적용.
    // 기존엔 방송 ON이면 필터를 바꿔도 무조건 잘라서 과거 주문 확인이 불가능했음(사장님 제보).
    // 방송/기간 필터 중 하나라도 바꾸면 컷 해제 → 방송 중에도 지난 주문 조회 가능. 표시 전용 — 돈 로직 무관.
    if (filters.broadcast !== "current" || filters.date !== "all") return orders;
    const startMs = new Date(broadcastStartedAt).getTime();
    if (Number.isNaN(startMs)) return orders;
    // [2026-12-10] 옮겨 온 주문(가상 묶음)은 원래 주문 시각이 방송 시작 전이라도 보여야 함 — 시작 컷 예외
    return orders.filter((order) => {
      if (order.pickPull) return true;
      const created = order.createdAt ? new Date(order.createdAt).getTime() : NaN;
      return !Number.isNaN(created) && created >= startMs;
    });
  }, [orders, broadcastStartedAt, filters.broadcast, filters.date]);
  // [㉚] 물건챙기기 범위 = 주문서에서 고른 방송·범위·기간(상태칩·작업현황·검색 무관). 창 안 방송 선택은 없다.
  const pickingSourceOrders = pickingBaseOrders || countBaseOrders || orders;
  const pickingScopeOrders = useMemo(() => pickingScope(pickingSourceOrders, broadcastStartedAt, filters.broadcast === 'current' && filters.date === 'all'), [pickingSourceOrders, broadcastStartedAt, filters.broadcast, filters.date]);
  // 창에는 취소·챙기기 제외 주문도 함께 넘긴다(누락 대조 「취소/제외」 숫자·엑셀 취소 시트용 — 창 목록엔 안 나옴). 시작 컷은 pickingScope 와 같은 규칙.
  const pickingModalSourceOrders = useMemo(() => {
    const start = broadcastStartedAt && filters.broadcast === 'current' && filters.date === 'all' ? Date.parse(broadcastStartedAt) : NaN;
    return pickingSourceOrders.filter(order => !Number.isFinite(start) || Boolean(order.pickPull) || Date.parse(order.createdAt || '') >= start);
  }, [pickingSourceOrders, broadcastStartedAt, filters.broadcast, filters.date]);
  // 주문서 필터가 전체 방송·전체 기간이면 범위가 너무 넓다 → 창은 열리되 목록 대신 안내만.
  const pickingScopeTooWide = filters.broadcast === 'all' && filters.date === 'all';
  // [2026-11-26] 물건챙기기 엑셀 「방송」 칸·방송별 시트 — 주문을 날짜가 아니라 방송으로 묶는 데 쓰는 방송 시작~종료 목록
  const pickingBroadcastRanges = useMemo(() => broadcastCalendar.filter((b) => b.startedAt).map((b) => ({ id: b.id, title: b.title || b.label, startedAt: b.startedAt ?? null, endedAt: b.endedAt ?? null })), [broadcastCalendar]);

  // [㉕-B] 칩 숫자 기준 — countBaseOrders(상태 무관)가 있으면 목록과 같은 «방송 컷 + 취소보기» 처리 후 센다.
  //   없으면 기존과 동일하게 baseOrders 로 센다(동작 유지). 목록·페이지·엑셀·선택 로직은 orders 그대로.
  const countSource = useMemo(() => {
    if (!countBaseOrders) return baseOrders;
    let cut = countBaseOrders;
    if (broadcastStartedAt && filters.broadcast === "current" && filters.date === "all") {
      const startMs = new Date(broadcastStartedAt).getTime();
      if (!Number.isNaN(startMs)) {
        cut = cut.filter((order) => {
          if (order.pickPull) return true;
          const created = order.createdAt ? new Date(order.createdAt).getTime() : NaN;
          return !Number.isNaN(created) && created >= startMs;
        });
      }
    }
    if (cancelViewFilter === "active") return cut.filter((order) => order.paymentStatus !== "canceled");
    if (cancelViewFilter === "canceled") return cut.filter((order) => order.paymentStatus === "canceled");
    return cut;
  }, [countBaseOrders, baseOrders, broadcastStartedAt, filters.broadcast, filters.date, cancelViewFilter]);

  const counts = useMemo(() => {
    const paid = countSource.filter((order) =>
      ["paid", "auto_paid", "manual_paid", "card_paid"].includes(order.paymentStatus)
    ).length;
    const bankPaid = countSource.filter((order) =>
      ["paid", "auto_paid", "manual_paid"].includes(order.paymentStatus) && order.paymentMethod === "무통장입금"
    ).length;
    const manual = countSource.filter((order) => order.paymentStatus === "manual_match_needed").length;
    const canceled = countSource.filter((order) => order.paymentStatus === "canceled").length;
    const unpaid = countSource.filter((order) =>
      ["unpaid", "manual_match_needed", "card_unpaid"].includes(order.paymentStatus)
    ).length;
    // 표시용 분해 카운트(입금대기 칩 보조설명) — 기존 unpaid 합산식/manual 정의는 그대로.
    const pureUnpaid = countSource.filter((order) => order.paymentStatus === "unpaid").length;
    const cardUnpaid = countSource.filter((order) => order.paymentStatus === "card_unpaid").length;
    const shipped = countSource.filter((order) => {
      if (order.paymentStatus === "canceled") return false;
      const ship = String((order as { shippingStatus?: unknown }).shippingStatus || "").trim();
      return /출고|발송|배송/.test(ship) && !/대기/.test(ship);
    }).length;

    // [2026-11-26 VER3 시안] 출고대기 = 결제완료인데 아직 택배출고 아님(표시 필터)
    const ready = countSource.filter((order) => {
      if (!["paid", "auto_paid", "manual_paid", "card_paid"].includes(order.paymentStatus)) return false;
      const ship = String((order as { shippingStatus?: unknown }).shippingStatus || "").trim();
      return !(/출고|발송|배송/.test(ship) && !/대기/.test(ship));
    }).length;
    return {
      ready,
      // 'Normal orders' never includes cancelled forms; the canceled chip is separate.
      total: countSource.filter((order) => order.paymentStatus !== "canceled").length,
      paid,
      unpaid,
      manual,
      bankPaid,
      canceled,
      shipped,
      pureUnpaid,
      cardUnpaid,
    };
  }, [countSource]);

  const sortedOrders = useMemo(() => {
    const list = [...baseOrders];

    if (sortMode === "nickname_asc") {
      return list.sort((a, b) => a.nickname.localeCompare(b.nickname, "ko-KR"));
    }

    if (sortMode === "nickname_desc") {
      return list.sort((a, b) => b.nickname.localeCompare(a.nickname, "ko-KR"));
    }

    return list.sort((a, b) => {
      const aTime = new Date(a.createdAt || 0).getTime() || 0;
      const bTime = new Date(b.createdAt || 0).getTime() || 0;
      return bTime - aTime;
    });
  }, [baseOrders, sortMode]);

  const cancelViewFilteredOrders = useMemo(() => {
    // Status 'all' means all NORMAL orders. Canceled forms are available
    // only through the independent '주문서취소' status filter.
    if (filters.status === "all" || cancelViewFilter === "active") {
      return sortedOrders.filter((order) => order.paymentStatus !== "canceled");
    }

    if (cancelViewFilter === "canceled") {
      return sortedOrders.filter((order) => order.paymentStatus === "canceled");
    }

    return sortedOrders;
  }, [sortedOrders, cancelViewFilter, filters.status]);

  const cancelFilteredActiveCount = sortedOrders.filter((order) => order.paymentStatus !== "canceled").length;

  // [㉕-C] 작업 현황 줄 숫자 — cancelViewFilteredOrders 의 «결제완료» 기준(workFilter 무관·항상 전체).
  const workCounts = useMemo(() => {
    const paidList = cancelViewFilteredOrders.filter((o) => PICK_PAID_STATUSES.includes(o.paymentStatus ?? ""));
    let none = 0, done = 0, printed = 0, shipped = 0;
    for (const o of paidList) {
      const shp = isShippedComplete(o);
      if (shp) shipped++;
      const { total, got } = pickStateOf(o);
      if (isPickingComplete({ total, got })) done++;
      else none++;
      if (hasInvoicePrinted(o) && !shp) printed++;
    }
    return { paid: paidList.length, none, done, printed, shipped };
  }, [cancelViewFilteredOrders]);

  // [㉕-C] 목록/페이지/엑셀에 쓰는 최종 목록 — workFilter 켜지면 마지막 단계로 한 번만 거른다.
  const workFilteredOrders = useMemo(
    () => (workFilter ? cancelViewFilteredOrders.filter((o) => matchesWorkFilter(o, workFilter)) : cancelViewFilteredOrders),
    [cancelViewFilteredOrders, workFilter]
  );

  const totalPages = Math.max(1, Math.ceil(workFilteredOrders.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleOrders = workFilteredOrders.slice((safePage - 1) * pageSize, safePage * pageSize);
  const chatMatch = useChatLogMatch(visibleOrders);
  const acceptMatch = useAcceptMatch(visibleOrders);
  // [2026-12-03] 손님·주문 메모 배지(읽기 전용)
  const memosOf = useAdminMemoPins(visibleOrders);
  // [2026-11-26 VER3 시안 Main] 주문 줄 사진 — 이 화면에 보이는 주문의 첫 상품만, 주문상세와 같은 규칙(resolveOrderItemPhoto). 상품 행은 한 번 읽으면 기억. 표시 전용.
  const [orderPhotos, setOrderPhotos] = useState<Record<string, string>>({});
  const productRowCache = useRef<Map<string, Record<string, unknown> | null>>(new Map());
  const visiblePhotoKey = visibleOrders.map((o) => `${o.id}:${o.items?.[0]?.productId ?? ""}`).join(",");
  useEffect(() => {
    if (isMobile) return;
    let stop = false;
    const firsts = visibleOrders.map((o) => ({ id: String(o.id), it: o.items?.[0] })).filter((x) => x.it && String(x.it.productId || "").trim());
    const need = Array.from(new Set(firsts.map((x) => String(x.it!.productId).trim()))).filter((pid) => !productRowCache.current.has(pid));
    (async () => {
      try {
        if (need.length) {
          const { data } = await supabase.from("products").select("*").in("id", need);
          for (const pid of need) productRowCache.current.set(pid, null);
          for (const row of (data || []) as Record<string, unknown>[]) productRowCache.current.set(String(row.id ?? ""), row);
        }
        if (stop) return;
        const next: Record<string, string> = {};
        for (const x of firsts) {
          const row = productRowCache.current.get(String(x.it!.productId).trim());
          if (!row) continue;
          const r = resolveOrderItemPhoto(row, { productName: x.it!.productName, color: x.it!.color });
          if (r.url) next[x.id] = r.url;
        }
        setOrderPhotos(next);
      } catch { /* 사진은 보조 표시 */ }
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visiblePhotoKey, isMobile]);

  const exportableOrders = useMemo(
    () => workFilteredOrders.filter((order) => order.paymentStatus !== "canceled"),
    [workFilteredOrders]
  );
  const invoiceCandidates = invoiceScopeOrders || exportableOrders;
  const paidOnlyExportOrders = invoiceCandidates.filter((order) =>
    ["paid", "auto_paid", "manual_paid", "card_paid"].includes(order.paymentStatus ?? "")
  );
  // [㉕-C] 송장 «새로 출력» 대상 — 결제완료 중 아직 송장 안 뽑았고 출고완료도 아닌 것.
  const newInvoiceExportOrders = paidOnlyExportOrders.filter((o) => !hasInvoicePrinted(o) && !isShippedComplete(o));
  const alreadyPrintedPaidCount = paidOnlyExportOrders.filter((o) => hasInvoicePrinted(o)).length;
  // 송장 확인창 안내용 — 상품이 전부 환불·반품 대상인 결제완료 주문서(runExport 가 실제로 뺌)
  const refundSkipInvoice = paidOnlyExportOrders.filter((o) => o.excludeFromShipping !== true && refundShipState(o as any).state === "all");

  const allVisibleSelected = visibleOrders.length > 0 && visibleOrders.every((o) => selectedOrderIds.has(String(o.id)));
  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedOrderIds((prev) => { const n = new Set(prev); visibleOrders.forEach((o) => n.delete(String(o.id))); return n; });
    } else {
      setSelectedOrderIds((prev) => { const n = new Set(prev); visibleOrders.forEach((o) => n.add(String(o.id))); return n; });
    }
  };
  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const selectedExportOrders = invoiceCandidates.filter((o) => selectedOrderIds.has(String(o.id)) && o.paymentStatus !== "canceled");
  // 물건챙기기 «선택 모드» 대상 — 체크한 주문 그대로(취소 줄도 넘겨 창의 「취소/제외」 대조에 쓰고, 목록에선 창이 뺀다).
  const pickingSelectedFromTable = useMemo(() => orders.filter((o) => selectedOrderIds.has(String(o.id))), [orders, selectedOrderIds]);

  const updateFilter = <K extends keyof LiveOrderFilters>(key: K, value: LiveOrderFilters[K]) => {
    onFiltersChange({
      ...filters,
      [key]: value,
    });
  };

  const applyKeyword = () => {
    updateFilter("keyword", pendingKeyword.trim());
  };

  const resetFilters = () => {
    setPendingKeyword("");
    setWorkFilter(""); // [2026-12-08] 작업 현황 거르기도 같이 풂
    setSortMode("latest");
    setPageSize(10);
    onFiltersChange({
      broadcast: "all",
      scope: "all",
      date: "all",
      customStartDate: "",
      customEndDate: "",
      status: "all",
      keyword: "",
    });
  };

  const toggleNicknameSort = () => {
    setSortMode((current) => {
      if (current === "latest") return "nickname_asc";
      if (current === "nickname_asc") return "nickname_desc";
      return "latest";
    });
  };

  const sortLabel =
    sortMode === "nickname_asc" ? "닉네임 ↑" : sortMode === "nickname_desc" ? "닉네임 ↓" : "최신순";

  const refreshOrders = async () => {
    if (!onRefresh) return;

    setRefreshing(true);

    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  // 출고완료 처리 / 해제 (선택 주문 일괄) — 주문상태만 변경, 돈/입금/포인트/정산 무변경
  const { savingAction: shippedSaving, markShipped, unmarkShipped } = useLiveOrderShipped({
    onAfterStatusChange: refreshOrders,
  });
  const handleMarkShipped = async () => {
    const ok = await markShipped(selectedExportOrders);
    if (ok) setSelectedOrderIds(new Set());
  };
  const handleUnmarkShipped = async () => {
    const ok = await unmarkShipped(selectedExportOrders);
    if (ok) setSelectedOrderIds(new Set());
  };
  // [㉕-C] 송장출력 표시만 지운다(주문·입금·출고 상태는 그대로). 재출력은 항상 가능하니 표시만 초기화.
  const [unmarkingInvoice, setUnmarkingInvoice] = useState(false);
  const handleUnmarkInvoice = async () => {
    const targets = selectedExportOrders;
    if (targets.length === 0) return;
    if (!(await showAdminConfirm(`선택한 ${targets.length}건의 송장출력 표시를 지울까요?\n(주문·입금·출고 상태는 그대로예요)`))) return;
    setUnmarkingInvoice(true);
    try {
      const ids = targets.map((o) => Number(o.id)).filter((n) => Number.isFinite(n) && n > 0);
      for (let i = 0; i < ids.length; i += 500) {
        const { error } = await supabase.from("orders").update({ invoice_printed_at: null }).in("id", ids.slice(i, i + 500));
        if (error) throw error;
      }
      setSelectedOrderIds(new Set());
      void onRefresh?.();
    } catch (e: any) {
      showAdminToast("송장출력 표시 지우기에 실패했어요\n\n" + (e?.message || e), "error");
    } finally {
      setUnmarkingInvoice(false);
    }
  };


  // [2026-11-13] 자동 테스트 주문서 영구 삭제 — 선택한 것 중 «자동 테스트» 주문서만 서버로(서버가 한 번 더 확인, 일반 주문은 절대 안 지움)
  const [deletingTest, setDeletingTest] = useState(false);
  const selectedAutoTestOrders = pickingSelectedFromTable.filter((o) => isAutoTestRow({ is_test_order: o.isTestOrder === true, test_order_reason: o.testOrderReason, operator_test_phone: o.operatorTestPhone }));
  const handleDeleteAutoTest = async () => {
    const targets = selectedAutoTestOrders;
    if (targets.length === 0) return;
    if (!(await showAdminConfirm(`자동 테스트 주문서 ${targets.length}건을 영구 삭제할까요?\n되돌릴 수 없어요. 일반 주문은 지워지지 않아요.`, { title: "테스트 주문 삭제", confirmText: "영구 삭제" }))) return;
    setDeletingTest(true);
    try {
      const res = await fetch("/api/admin-live/auto-test-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", groupIds: targets.map((o) => String(o.groupId || o.id)) }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message || "삭제 실패");
      showAdminToast(`테스트 주문서 ${json.groups}건을 지웠어요${json.skipped?.length ? ` · ${json.skipped.length}건은 건너뜀` : ""}`, "success");
      setSelectedOrderIds(new Set());
      void onRefresh?.();
    } catch (e: any) {
      showAdminToast("테스트 주문 삭제 실패\n\n" + (e?.message || e), "error");
    } finally {
      setDeletingTest(false);
    }
  };

  const currentFilterLabel = useMemo(() => {
    const broadcastLabel =
      filters.broadcast === "all"
        ? "방송: 전체보기"
        : filters.broadcast === "none"
          ? todayAlwaysOrderLabel()
          : broadcastOptions.find((option) => option.value === filters.broadcast)?.label || "선택 방송";

    const dateLabelMap: Record<LiveOrderDateFilter, string> = {
      all: "날짜: 전체보기",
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

    const statusLabelMap: Record<LiveOrderStatusFilter, string> = {
      all: "상태: 전체보기",
    ready: "출고대기",
      paid: "결제완료",
      unpaid: "미결제",
      manual_match_needed: "매칭필요",
      bank_paid: "입금확인",
      card_unpaid: "카드미결제",
      card_paid: "카드결제완료",
      canceled: "주문서취소",
      shipped: "택배출고",
    };

    return [
      broadcastLabel,
      dateLabelMap[filters.date],
      statusLabelMap[filters.status],
      filters.keyword ? `검색: ${filters.keyword}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }, [broadcastOptions, filters]);
  // [㉚] 물건챙기기 「작업 범위」 = 주문서 필터 이름 그대로(상태·검색·기본값 「날짜: 전체보기」·「방송+쇼핑몰」은 뺀다).
  //   「현재 방송」은 실제 방송 이름으로 바꾼다(엑셀 파일명이 이 이름의 첫 부분을 쓴다 — 예: 롱샴랜덤박스1016루루.xlsx).
  const pickingCurrentBroadcastLabel = filters.broadcast === 'current'
    ? Array.from(new Set(pickingModalSourceOrders.map(order => order.broadcastId).filter(Boolean))).map(id => broadcastCalendar.find(item => item.id === id)?.label).filter(Boolean).join(', ')
    : '';
  const pickingScopeLabel = currentFilterLabel.split(' · ')
    .filter(part => !['상태: 전체보기','결제완료','미결제','매칭필요','입금확인','카드미결제','카드결제완료','주문서취소','택배출고','날짜: 전체보기'].includes(part) && !part.startsWith('검색:'))
    .map(part => (part === '현재 방송' && pickingCurrentBroadcastLabel ? `방송: ${pickingCurrentBroadcastLabel}` : part))
    .join(' · ') + (filters.scope === 'shop' ? ' · 쇼핑몰 주문' : filters.scope === 'broadcast' ? ' · 방송 주문' : '');

  const runExport = async (kind: "rozen" | "picking", selected: LiveOrder[], label: string, exportMode:'new'|'paid'|'selected'|'all'='paid') => {
    // [2026-12-18 사장님 「환불건 살려뒀는데 송장이 그대로 나옴」] 송장: 전부 환불·반품인 주문서는 빼고, 일부만이면 그 상품 줄만 상품명에서 뺌(주문·돈 무접촉)
    const refundSkipped:LiveOrder[]=[];const refundUnknown:LiveOrder[]=[];let refundPartial=0;
    const eligible=kind==='rozen'?selected.filter(o=>o.excludeFromShipping!==true).flatMap(o=>{
      const r=refundShipState(o as any);
      if(r.state==='all'){refundSkipped.push(o);return [];}
      if(r.state==='unknown')refundUnknown.push(o);
      if(r.state==='partial'){refundPartial+=1;const keep=new Set(r.keepItemIds);return [{...o,items:o.items.filter(it=>keep.has(String(it.id)))}];}
      return [o];
    }):selected;
    const refundNote=()=>{
      const names=(list:LiveOrder[])=>list.slice(0,5).map(o=>String(o.nickname||o.name||o.orderNo||'')).join(', ')+(list.length>5?` 외 ${list.length-5}건`:'');
      const lines=[refundSkipped.length?`환불 등록된 주문 ${refundSkipped.length}건은 송장에서 뺐어요 · ${names(refundSkipped)}`:'',refundPartial?`일부 환불 ${refundPartial}건은 환불 상품만 빼고 뽑았어요`:'',refundUnknown.length?`환불 이슈가 있는데 어느 상품인지 못 찾은 주문 ${refundUnknown.length}건은 그대로 뽑았어요 — 확인하세요 · ${names(refundUnknown)}`:''].filter(Boolean);
      if(lines.length)showAdminToast(lines.join('\n'),'warning');
    };
    if(!eligible.length){if(refundSkipped.length)refundNote();else showAdminToast('내보낼 주문이 없습니다.','warning');return;}
    setExporting(kind);
    try {
      if(kind==='rozen'){
        const exchangeByItemId=await fetchExchangeMarks(eligible.map(o=>String(o.orderNo||o.groupId||'')));
        const memoByOrderKey=await fetchOrderMemoTexts(eligible.map(o=>({groupId:o.groupId,orderNo:o.orderNo,id:o.id})));
        // [2027-01-02] 손님이 금액을 직접 적는 상품(낙찰상품 등) — 송장 상품명에 금액도 같이(읽기만·실패하면 금액 없이 그대로)
        let directPriceItemIds:Set<string>|undefined;
        try{
          const allItems=eligible.flatMap(o=>o.items);
          const pids=Array.from(new Set(allItems.map(it=>String(it.productId||'')).filter(Boolean)));
          const rows:{id:unknown;price?:unknown;product_note?:unknown}[]=[];
          for(let i=0;i<pids.length;i+=200){const {data}=await supabase.from('products').select('id,price,product_note').in('id',pids.slice(i,i+200));if(data)rows.push(...data);}
          directPriceItemIds=directPriceItemIdsOf(allItems,rows);
        }catch{directPriceItemIds=undefined;}
        await exportLiveOrdersForRosen(eligible,{filterLabel:label,exchangeByItemId,memoByOrderKey,directPriceItemIds});
        // This event is recorded only AFTER the Excel file was generated successfully.
        const snapshot=eligible.map(o=>({groupId:String(o.groupId||o.id),orderNo:String(o.orderNo||o.groupId||o.id),
          items:o.items.map(it=>({product:String(it.productName||'상품'),option:String(it.optionText||[it.color,it.size].filter(Boolean).join(' ')),qty:Number(it.qty)||1}))}));
        try{
          const resp=await fetch('/api/admin-live/invoice-export-history',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({scopeKind:invoiceScopeMeta.kind,scopeLabel:label||invoiceScopeMeta.label,exportMode,orders:snapshot})});
          const audit=await resp.json().catch(()=>null);
          if(!resp.ok||!audit?.ok)throw Error(audit?.message||'송장 출력 이력 저장 실패');
          if(invoiceHistoryOpen)void readInvoiceHistory();
        }catch(e){showAdminToast('송장 엑셀은 생성됐지만 출력 이력 저장에 실패했어요.\n'+(e instanceof Error?e.message:String(e)),'warning');}
        const ids=[...new Set(eligible.flatMap(o=>o.rowIds).filter(n=>Number.isSafeInteger(n)&&n>0))];
        try{
          const now=new Date().toISOString();
          for(let i=0;i<ids.length;i+=500){const {error}=await supabase.from('orders').update({invoice_printed_at:now}).is('invoice_printed_at',null).in('id',ids.slice(i,i+500));if(error)throw Error(error.message);}
          if(ids.length)void onRefresh?.();
        }catch(e){showAdminToast('송장은 생성됐지만 주문별 최초 출력 표시 저장에 실패했어요.','warning');}
        refundNote();
      }else{
        await exportLiveOrdersForPicking(eligible,{filterLabel:label});
      }
    }catch(e){showAdminToast('엑셀 생성 실패\n'+(e instanceof Error?e.message:String(e)),'error');}
    finally{setExporting('');setInvoiceScopeOrders(null)}
  };

  return (
    <>
    {workPickerKind ? <WorkScopePickerModal
      work={workPickerKind} currentLabel={workPickerKind==='picking'?pickingScopeLabel:currentFilterLabel} allOrders={allWorkOrders || pickingSourceOrders}
      currentOrders={workPickerKind==='invoice'?workFilteredOrders:(pickingScopeTooWide?[]:pickingModalSourceOrders)}
      selectedOrders={pickingSelectedFromTable} broadcasts={broadcastCalendar} shopDates={shopOrderCalendar}
      onClose={()=>setWorkPickerKind('')}
      onConfirm={(selection:WorkScopeChoice)=>{
        const kind=workPickerKind;setWorkPickerKind('');
        if(kind==='picking'){
          setPickingChosenLabel(selection.label);setPickingIncludeUnpaid(selection.includeUnpaid!==false);setPickingCanceledCount(selection.canceledCount||0);setPickingSelectedOrders(selection.orders);setPickingOpen(true);
        }else{
          setInvoiceScopeOrders(selection.orders);setInvoiceScopeMeta({kind:selection.kind,label:selection.label});
          setInvoiceHistoryOpen(false);setExportConfirm('rozen');
        }
      }}/>:null}
    {cartHoldsOpen ? <LiveCartHoldsModal onClose={() => { setCartHoldsOpen(false); void refreshCartHoldSummary(); }} /> : null}

    {pickingOpen ? (
          pickingSelectedOrders ? (
            <LivePickingPanel orders={pickingSelectedOrders} broadcastRanges={pickingBroadcastRanges} filterLabel={pickingChosenLabel||`선택한 주문 ${pickingSelectedOrders.length}건`} selectedCount={pickingSelectedOrders.length} scopeLocked initialShowUnpaid={pickingIncludeUnpaid} canceledCount={pickingCanceledCount} onClose={() => { setPickingOpen(false); setPickingSelectedOrders(null); setPickingChosenLabel(""); void onRefresh?.(); }} />
          ) : (
            <LivePickingPanel
              orders={pickingScopeTooWide ? [] : pickingModalSourceOrders.filter(order => pickingOrderIds.has(String(order.id)))}
              fullBroadcastOrders={allBroadcastPickingOrders}
              broadcastRanges={pickingBroadcastRanges}
              broadcastId={selectedPickingBroadcastId || null}
              filterLabel={pickingScopeLabel} scopeTooWide={pickingScopeTooWide}
              onClose={() => { setPickingOpen(false); void onRefresh?.(); }} />
          )
    ) : null}
    {exportConfirm !== "" ? (
      <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setExportConfirm("")}>
        <div style={{ background: "var(--color-surface)", borderRadius: "16px", padding: "24px 32px", minWidth: "340px", boxShadow: "0 8px 40px rgba(0,0,0,0.18)" }} onClick={(e) => e.stopPropagation()}>
          <div style={{ fontSize: "16px", fontWeight: 900, color: "var(--color-ink)", marginBottom: "12px" }}>
            {exportConfirm === "rozen" ? "송장 출력" : "물건챙기기"}
          </div>
          <div style={{ fontSize: "13px", color: "var(--color-ink-soft)", marginBottom: "20px", lineHeight: 1.8 }}>
            <div>선택한 범위: <b>{invoiceScopeMeta.label}</b> · {invoiceCandidates.length.toLocaleString("ko-KR")}건</div>
            <div style={{ fontSize: "14px" }}>돈 받은 것(결제완료): <b style={{ color: "var(--color-ok-tx)", fontSize: "16px" }}>{paidOnlyExportOrders.length.toLocaleString("ko-KR")}건</b></div>
            {exportConfirm === "rozen" && refundSkipInvoice.length > 0 ? (
              <div style={{ fontSize: "13px", color: "var(--color-danger-tx)", fontWeight: 700 }}>환불 등록된 주문 {refundSkipInvoice.length.toLocaleString("ko-KR")}건은 빼고 출력해요 · {refundSkipInvoice.slice(0, 5).map((o) => String(o.nickname || o.name || "")).join(", ")}{refundSkipInvoice.length > 5 ? " 외" : ""}</div>
            ) : null}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {/* [㉕-C] 송장 출력만: 맨 위 기본 = 아직 안 뽑은 결제완료. 그 아래 테두리 = 이미 뽑은 것까지 모두 다시. */}
            {exportConfirm === "rozen" ? (
              <button type="button"
                disabled={newInvoiceExportOrders.length === 0}
                onClick={() => { setExportConfirm(""); void runExport("rozen", newInvoiceExportOrders, invoiceScopeMeta.label+" · 새로 출력", "new"); }}
                style={{ padding: "12px 16px", borderRadius: "8px", border: "none", background: "var(--color-ok-tx)", color: "#fff", fontWeight: 800, cursor: newInvoiceExportOrders.length === 0 ? "default" : "pointer", fontSize: "14px", opacity: newInvoiceExportOrders.length === 0 ? 0.4 : 1, textAlign: "left" }}>
                새로 출력 (아직 안 뽑은 결제완료 {newInvoiceExportOrders.length.toLocaleString("ko-KR")}건)
                <div style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85, marginTop: "2px" }}>이미 출력했거나 출고완료된 건은 빼요</div>
              </button>
            ) : null}

            {/* 결제완료 전체 — rozen 에선 «다시 출력»(테두리), picking 에선 기본 추천(녹색/맨 위) */}
            <button type="button"
              disabled={paidOnlyExportOrders.length === 0}
              onClick={() => { const kind = exportConfirm as "rozen" | "picking"; setExportConfirm(""); void runExport(kind, paidOnlyExportOrders, invoiceScopeMeta.label+" · 결제완료", "paid"); }}
              style={exportConfirm === "rozen"
                ? { padding: "8px 16px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", color: "var(--color-ink-soft)", fontWeight: 800, cursor: paidOnlyExportOrders.length === 0 ? "default" : "pointer", fontSize: "14px", opacity: paidOnlyExportOrders.length === 0 ? 0.4 : 1, textAlign: "left" }
                : { padding: "12px 16px", borderRadius: "8px", border: "none", background: "var(--color-ok-tx)", color: "#fff", fontWeight: 800, cursor: paidOnlyExportOrders.length === 0 ? "default" : "pointer", fontSize: "14px", opacity: paidOnlyExportOrders.length === 0 ? 0.4 : 1, textAlign: "left" }}>
              {exportConfirm === "rozen"
                ? <>이미 출력한 {alreadyPrintedPaidCount.toLocaleString("ko-KR")}건까지 모두 다시 출력 (결제완료 {paidOnlyExportOrders.length.toLocaleString("ko-KR")}건)
                    <div style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85, marginTop: "2px" }}>이미 출력한 {alreadyPrintedPaidCount.toLocaleString("ko-KR")}건도 다시 나와요</div></>
                : <>돈 받은 것만 출력 ({paidOnlyExportOrders.length.toLocaleString("ko-KR")}건)
                    <div style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85, marginTop: "2px" }}>입금확인·카드결제 완료분만</div></>}
            </button>

            {selectedExportOrders.length > 0 ? (
              <button type="button"
                onClick={() => { const kind = exportConfirm as "rozen" | "picking"; setExportConfirm(""); void runExport(kind, selectedExportOrders, invoiceScopeMeta.label+` · 선택 ${selectedExportOrders.length}건`, "selected"); }}
                style={{ padding: "8px 16px", borderRadius: "8px", border: "none", background: "var(--color-rose-deep)", color: "#fff", fontWeight: 800, cursor: "pointer", fontSize: "14px", textAlign: "left" }}>
                ✓ 선택한 {selectedExportOrders.length.toLocaleString("ko-KR")}건 출력
              </button>
            ) : null}

            {/* 미결제 포함 전체 — 작게/경고색/아래 */}
            <button type="button"
              onClick={() => { const kind = exportConfirm as "rozen" | "picking"; setExportConfirm(""); void runExport(kind, invoiceCandidates, invoiceScopeMeta.label+" · 미결제 포함", "all"); }}
              style={{ padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--color-warn-tx)", background: "var(--color-warn-bg)", color: "var(--color-warn-tx)", fontWeight: 700, cursor: "pointer", fontSize: "12px", textAlign: "left" }}>
              ⚠️ 미결제 포함 전체 ({invoiceCandidates.length.toLocaleString("ko-KR")}건)
              <div style={{ fontSize: "12px", fontWeight: 600, opacity: 0.9, marginTop: "2px" }}>돈 안 들어온 주문도 포함됩니다</div>
            </button>

            {exportConfirm==='rozen'?<div className="rounded-lg border border-line p-2 text-sm text-ink">
              <button type="button" className="flex min-h-10 w-full items-center justify-between text-left font-bold" onClick={()=>{if(!invoiceHistoryOpen)void readInvoiceHistory();setInvoiceHistoryOpen(v=>!v)}}>
                <span>최근 송장 엑셀 출력 이력</span><span>{invoiceHistoryOpen?'접기 −':'보기 +'}</span>
              </button>
              {invoiceHistoryOpen?<div className="max-h-48 space-y-2 overflow-y-auto border-t border-line pt-2 text-xs">
                {invoiceHistoryBusy?<p>조회 중…</p>:invoiceHistoryError?<p className="text-danger-tx">{invoiceHistoryError}</p>:
                invoiceHistory.length?invoiceHistory.map(h=><div key={h.id} className="rounded-lg bg-surface-2 p-2">
                  <p className="font-bold">{new Date(h.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · {h.order_count}건</p>
                  <p className="mt-0.5 break-words">{h.scope_label} · {h.export_mode==='new'?'새로 출력':h.export_mode==='paid'?'결제완료':h.export_mode==='selected'?'선택 출력':'미결제 포함'}</p>
                  <p className="mt-0.5 break-words text-ink-soft">{(h.order_snapshot||[]).slice(0,6).map(o=>`${o.orderNo}: ${o.items.map(it=>it.product).join('/')}`).join(' · ')}{h.order_count>6?' …':''}</p>
                </div>):<p className="text-ink-mute">아직 출력 이력이 없어요.</p>}
              </div>:null}
            </div>:null}
            <button type="button" onClick={() => setExportConfirm("")}
              style={{ padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", color: "var(--color-ink-soft)", fontWeight: 700, cursor: "pointer", fontSize: "13px" }}>
              취소
            </button>
          </div>
        </div>
      </div>
    ) : null}
    <section className="ru-screen rounded-2xl border border-line bg-surface p-4 shadow-sm max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none">
      <div className="mb-3 flex shrink-0 flex-col gap-3">
        {/* [2026-11-26 VER3 시안 Main] PC 첫 줄 = 검색 · 방송 · 필터 · 물건챙기기 · 송장 출력(+장바구니). 폰은 아래 예전 배치 */}
        {!isMobile ? (
          <div className="flex flex-wrap items-center gap-2 [&>button]:h-11 [&>button]:rounded-[10px] [&>button]:px-3.5 [&>button]:text-[14px] [&>button]:font-semibold [&>button]:text-ink">
            <label className="flex h-11 min-w-[180px] flex-[1_1_200px] items-center gap-2 rounded-[10px] border border-line bg-surface px-3 focus-within:border-ink">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-ink-mute"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input
                aria-label="주문 검색"
                className="min-w-0 flex-1 border-0 bg-transparent text-[14px] text-ink outline-none"
                value={pendingKeyword}
                onChange={(event) => setPendingKeyword(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") applyKeyword(); if (event.key === "Escape") { setPendingKeyword(""); updateFilter("keyword", ""); } }}
                onBlur={() => { if (pendingKeyword !== filters.keyword) applyKeyword(); }}
                placeholder="닉네임 · 이름 · 전화 · 상품번호"
              />
              {pendingKeyword || filters.keyword ? (
                <button type="button" aria-label="검색어 지우기" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPendingKeyword(""); updateFilter("keyword", ""); }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-mute hover:bg-surface-2 hover:text-ink">✕</button>
              ) : null}
            </label>
            <select aria-label="주문 범위" className="h-11 rounded-[10px] border border-line bg-surface px-3 text-[14px] font-semibold text-ink outline-none focus:border-ink"
              value={filters.scope}
              onChange={(event) => {
                const next = event.target.value as LiveOrderScopeFilter;
                onFiltersChange({ ...filters, scope: next, broadcast: next === "broadcast" ? filters.broadcast : "all" });
              }}
            >
              <option value="all">전체 주문</option>
              <option value="broadcast">방송 주문</option>
              <option value="shop">쇼핑몰 주문</option>
            </select>
            {filters.scope === "broadcast" && (
              <BroadcastCalendarPicker items={broadcastCalendar} value={filters.broadcast} onPick={(broadcastId) => onFiltersChange({ ...filters, scope: "broadcast", broadcast: broadcastId })} />
            )}
            {filters.scope === "shop" && (
              <BroadcastCalendarPicker items={shopOrderCalendar} value={filters.broadcast} allLabel="쇼핑몰 전체" onPick={(dateFilter) => onFiltersChange({ ...filters, scope: "shop", broadcast: dateFilter })} />
            )}
            <button type="button" onClick={() => setMobileFiltersOpen((v) => !v)} aria-expanded={mobileFiltersOpen}
              className={`border ${mobileFiltersOpen || workFilter || filters.date !== "all" ? "border-ink !bg-ink !text-white" : "border-line bg-surface hover:bg-surface-2"}`}>
              필터{filters.date !== "all" || workFilter ? " ●" : ""}
            </button>
            {filters.date !== "all" || filters.status !== "all" || filters.keyword || workFilter || filters.scope !== "all" ? (
              <button type="button" onClick={resetFilters} title="검색·범위·기간·상태·작업현황 모두 처음으로" className="border border-line bg-surface !text-ink-soft hover:bg-surface-2">
                초기화
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setWorkPickerKind("picking")}
              disabled={(allWorkOrders||pickingSourceOrders).length===0}
              aria-label={pickingSelectedFromTable.length > 0 ? `물건챙기기 — 선택한 주문 ${pickingSelectedFromTable.length}건` : "물건챙기기 — 주문서 범위"}
              className={pickingSelectedFromTable.length > 0
                ? "rounded-xl border-2 border-ink bg-surface px-3 py-2 text-xs font-black text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                : "rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"}
              title={pickingSelectedFromTable.length > 0 ? "체크한 주문만 챙겨요(필터·기간과 상관없이)" : "주문서 필터 범위를 챙겨요 · 주문을 체크하면 그 주문만"}
            >
              {pickingSelectedFromTable.length > 0 ? `물건챙기기 · 선택 ${pickingSelectedFromTable.length}건` : "물건챙기기"}
            </button>
  
          <button
              type="button"
              onClick={() => setWorkPickerKind("invoice")}
              disabled={exporting !== "" || (allWorkOrders||pickingSourceOrders).length === 0}
              className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
              title="현재 필터 조건 그대로 로젠 송장 엑셀을 내보냅니다"
            >
              {exporting === "rozen" ? "내보내는중..." : "송장 출력"}
            </button>
  
            <button
              type="button"
              onClick={() => { setCartHoldsOpen(true); setCartHoldCountChanged(false); }}
              className={`relative inline-flex items-center gap-1.5 rounded-xl border bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 ${cartHoldCountChanged ? "border-danger-tx ring-2 ring-danger-tx/30" : "border-line"}`}
              title={cartHoldSummaryReady
                ? `주문서 제출 전 장바구니 ${cartHoldSummary.cartCount}명 · 상품 ${cartHoldSummary.totalQty}개`
                : "장바구니에 담기만 하고 아직 주문서 제출 안 한 고객 목록을 봅니다"}
            >
              <span>장바구니</span>
              <span className="whitespace-nowrap text-[12px] text-ink-mute">
                {cartHoldSummaryReady ? `${cartHoldSummary.cartCount}명` : "확인 중"}
              </span>
              {cartHoldSummaryReady && cartHoldSummary.totalQty > 0 ? (
                <span
                  aria-label={`담긴 상품 ${cartHoldSummary.totalQty}개`}
                  className={`absolute -right-2 -top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-tx px-1 text-[11px] font-black leading-none text-white shadow ${cartHoldCountChanged ? "animate-pulse" : ""}`}
                >
                  {cartHoldSummary.totalQty > 99 ? "99+" : cartHoldSummary.totalQty}
                </span>
              ) : null}
            </button>
  
              
  
            <button
              type="button"
              onClick={toggleNicknameSort}
              className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2"
            >
              {sortLabel}
            </button>
  
            <button
              type="button"
              onClick={refreshOrders}
              disabled={!onRefresh || refreshing}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-ink-soft hover:opacity-90 active:bg-surface-2 active:scale-[0.94] transition-all duration-75 disabled:opacity-40"
              title="주문 새로고침"
            >
              {refreshing ? "…" : "↻"}
            </button>
          </div>
        ) : null}
        {/* [2026-10-22 폰] 상태 칩은 한 줄 가로 스크롤(DESIGN-ADMIN §13). PC 는 줄바꿈 그대로 */}
        <div className="flex flex-wrap items-center gap-2 max-md:w-full max-md:flex-nowrap max-md:overflow-x-auto max-md:pb-1 max-md:[scrollbar-width:none] max-md:[&>button]:shrink-0 max-md:[&>button]:whitespace-nowrap">
        {([
          ["전체", counts.total, "all"],
          ["미입금", counts.unpaid, "unpaid"],
          ["매칭필요", counts.manual, "manual_match_needed"],
          ["결제완료", counts.paid, "paid"],
          ["출고대기", counts.ready, "ready"],
          ["택배출고", counts.shipped, "shipped"],
          ["취소", counts.canceled, "canceled"],
        ] as [string, number, LiveOrderStatusFilter][]).map(([label, count, status]) => {
          // [2026-11-26 VER3 시안] 칩 = 36px 알약, 고른 것 검정·나머지 흰 바탕 회색 선. 미입금은 매칭필요·카드미결제 포함(아래 숫자 겹침 = 원래 설계)
          const active = filters.status === status;
          return (
            <button
              key={label}
              type="button"
              onClick={() => updateFilter("status", status)}
              aria-pressed={active}
              className={`h-9 whitespace-nowrap rounded-full px-3.5 text-[13px] ${active ? "bg-ink font-bold text-white" : "border border-line bg-surface text-ink hover:bg-surface-2"}`}
            >
              {label} <b className="tabular-nums">{count.toLocaleString("ko-KR")}</b>
            </button>
          );
        })}
        </div>

        {selectedOrderIds.size > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-ink px-3 py-2 text-white [&>button]:h-9">
          {selectedOrderIds.size > 0 && (
            <span className="text-[14px] font-bold text-white">{selectedOrderIds.size}건 선택</span>
          )}
          {selectedOrderIds.size > 0 && (
            <>
              <button
                type="button"
                onClick={() => void copyOrderItemsOnly(workFilteredOrders.filter((o) => selectedOrderIds.has(String(o.id)) && !(o.pickPull && !o.pickPull.whole)))}
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink hover:bg-surface-2"
                title="선택한 주문의 상품·옵션·수량만 한 번에 복사"
              >
                주문내용 복사
              </button>
              <button
                type="button"
                onClick={() => void copyManyOrdersForCustomer(workFilteredOrders.filter((o) => selectedOrderIds.has(String(o.id)) && !(o.pickPull && !o.pickPull.whole)))}
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink hover:bg-surface-2"
                title="선택한 주문서 상세(주문내역·배송지)를 한 번에 복사"
              >
                상세 복사
              </button>
              <button
                type="button"
                onClick={handleMarkShipped}
                disabled={shippedSaving !== ""}
                className="rounded-xl border border-info-tx bg-info-bg px-3 py-2 text-xs font-black text-[var(--color-info-tx)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                title="선택한 결제완료 주문을 택배출고로 바꿉니다 (출고시간 기록, 손님 주문조회에 배송출발로 표시)"
              >
                {shippedSaving === "ship" ? "처리중..." : "택배출고 처리"}
              </button>
              <button
                type="button"
                onClick={handleUnmarkShipped}
                disabled={shippedSaving !== ""}
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                title="잘못 누른 택배출고를 해제합니다 (출고대기로 되돌림)"
              >
                {shippedSaving === "unship" ? "해제중..." : "택배출고 해제"}
              </button>
              <button
                type="button"
                onClick={handleUnmarkInvoice}
                disabled={unmarkingInvoice}
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                title="선택한 주문의 송장출력 표시만 지웁니다 (주문·입금·출고 상태는 그대로). 재출력은 항상 가능해요."
              >
                {unmarkingInvoice ? "지우는중..." : "송장출력 해제"}
              </button>
              {selectedAutoTestOrders.length > 0 && (
                <button
                  type="button"
                  onClick={handleDeleteAutoTest}
                  disabled={deletingTest}
                  className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-danger hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                  title="선택한 것 중 자동 테스트 주문서만 영구 삭제합니다"
                >
                  {deletingTest ? "지우는중..." : `테스트 주문 삭제 ${selectedAutoTestOrders.length}`}
                </button>
              )}
            </>
          )}
            <button type="button" onClick={() => setSelectedOrderIds(new Set())} className="ml-auto rounded-xl px-2 text-[13px] font-semibold text-white/80 hover:text-white">선택 해제</button>
          </div>
        ) : null}
        {isMobile ? (
        <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto max-md:flex-nowrap max-md:justify-start max-md:overflow-x-auto max-md:pb-1 max-md:[scrollbar-width:none] max-md:[&>button]:h-10 max-md:[&>button]:shrink-0 max-md:[&>button]:whitespace-nowrap">
          <button
            type="button"
            onClick={() => setWorkPickerKind("picking")}
            disabled={(allWorkOrders||pickingSourceOrders).length===0}
            aria-label={pickingSelectedFromTable.length > 0 ? `물건챙기기 — 선택한 주문 ${pickingSelectedFromTable.length}건` : "물건챙기기 — 주문서 범위"}
            className={pickingSelectedFromTable.length > 0
              ? "rounded-xl border-2 border-ink bg-surface px-3 py-2 text-xs font-black text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
              : "rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"}
            title={pickingSelectedFromTable.length > 0 ? "체크한 주문만 챙겨요(필터·기간과 상관없이)" : "주문서 필터 범위를 챙겨요 · 주문을 체크하면 그 주문만"}
          >
            {pickingSelectedFromTable.length > 0 ? `물건챙기기 · 선택 ${pickingSelectedFromTable.length}건` : "물건챙기기"}
          </button>

          <button
            type="button"
            onClick={() => setWorkPickerKind("invoice")}
            disabled={exporting !== "" || (allWorkOrders||pickingSourceOrders).length === 0}
            className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
            title="현재 필터 조건 그대로 로젠 송장 엑셀을 내보냅니다"
          >
            {exporting === "rozen" ? "내보내는중..." : "송장 출력"}
          </button>

          <button
            type="button"
            onClick={() => { setCartHoldsOpen(true); setCartHoldCountChanged(false); }}
            className={`relative inline-flex items-center gap-1.5 rounded-xl border bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2 ${cartHoldCountChanged ? "border-danger-tx ring-2 ring-danger-tx/30" : "border-line"}`}
            title={cartHoldSummaryReady
              ? `주문서 제출 전 장바구니 ${cartHoldSummary.cartCount}명 · 상품 ${cartHoldSummary.totalQty}개`
              : "장바구니에 담기만 하고 아직 주문서 제출 안 한 고객 목록을 봅니다"}
          >
            <span>장바구니</span>
            <span className="whitespace-nowrap text-[12px] text-ink-mute">
              {cartHoldSummaryReady ? `${cartHoldSummary.cartCount}명` : "확인 중"}
            </span>
            {cartHoldSummaryReady && cartHoldSummary.totalQty > 0 ? (
              <span
                aria-label={`담긴 상품 ${cartHoldSummary.totalQty}개`}
                className={`absolute -right-2 -top-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger-tx px-1 text-[11px] font-black leading-none text-white shadow ${cartHoldCountChanged ? "animate-pulse" : ""}`}
              >
                {cartHoldSummary.totalQty > 99 ? "99+" : cartHoldSummary.totalQty}
              </span>
            ) : null}
          </button>

            

          <button
            type="button"
            onClick={toggleNicknameSort}
            className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft hover:bg-surface-2"
          >
            {sortLabel}
          </button>

          <button
            type="button"
            onClick={refreshOrders}
            disabled={!onRefresh || refreshing}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-ink-soft hover:opacity-90 active:bg-surface-2 active:scale-[0.94] transition-all duration-75 disabled:opacity-40"
            title="주문 새로고침"
          >
            {refreshing ? "…" : "↻"}
          </button>
        </div>
        ) : null}
      </div>


      {/* [2026-10-22 폰] 검색 한 줄 + 「필터」 버튼(아래 필터 묶음 접기/펼치기). PC 는 안 보임 */}
      {isMobile ? (
        <div className="mb-2 flex items-center gap-2">
          <input className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-[16px] font-semibold text-ink outline-none focus:border-ink"
            inputMode="search" value={pendingKeyword} onChange={(event) => setPendingKeyword(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") applyKeyword(); }} placeholder="닉네임·상품·금액 검색" />
          <button type="button" onClick={applyKeyword} className="h-11 shrink-0 rounded-xl border border-line bg-surface px-3 text-[13px] font-bold text-ink">검색</button>
          <button type="button" onClick={() => setMobileFiltersOpen((v) => !v)} aria-expanded={mobileFiltersOpen}
            className={`h-11 shrink-0 rounded-xl border px-3 text-[13px] font-bold ${mobileFiltersOpen || workFilter || filters.date !== "all" || filters.scope !== "all" || filters.status !== "all" ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink"}`}>
            필터
          </button>
        </div>
      ) : null}
      <div className={`mb-3 w-full flex-wrap items-center gap-2 ${!mobileFiltersOpen ? "hidden" : "flex"} ${isMobile ? "" : "rounded-xl bg-surface-2 p-3"}`}>
        {/* [1] 기간 */}
        <select className="h-10 w-full flex-none rounded-xl border border-line bg-surface px-2 text-[13px] font-bold text-ink outline-none transition focus:border-ink max-md:h-11 sm:w-[120px]"
          value={filters.date}
          onChange={(event) => updateFilter("date", event.target.value as LiveOrderDateFilter)}
        >
          <option value="all">기간: 전체</option>
          <option value="today">오늘</option>
          <option value="yesterday">어제</option>
          <option value="7days">최근 7일</option>
          <option value="month">이번 달</option>
          <option value="lastmonth">지난 달</option>
          <option value="custom">기간 선택</option>
        </select>

        {filters.date === "custom" && (
          <>
            <input className="h-11 w-full flex-none sm:w-[120px] sm:min-w-[120px] sm:max-w-[120px] rounded-xl border border-line bg-surface px-2 text-[12px] font-black text-ink outline-none transition focus:border-info-tx focus:ring-4 focus:ring-info-bg"
              type="date"
              value={filters.customStartDate}
              onChange={(event) => updateFilter("customStartDate", event.target.value)}
              aria-label="시작일"
            />
            <input className="h-11 w-full flex-none sm:w-[120px] sm:min-w-[120px] sm:max-w-[120px] rounded-xl border border-line bg-surface px-2 text-[12px] font-black text-ink outline-none transition focus:border-info-tx focus:ring-4 focus:ring-info-bg"
              type="date"
              value={filters.customEndDate}
              onChange={(event) => updateFilter("customEndDate", event.target.value)}
              aria-label="종료일"
            />
          </>
        )}

        {isMobile ? (<>
        {/* [2] 범위 */}
        <select className="h-10 w-full flex-none rounded-xl border border-line bg-surface px-2 text-[13px] font-bold text-ink outline-none transition focus:border-ink max-md:h-11 sm:w-[130px]"
          value={filters.scope}
          onChange={(event) => {
            const next = event.target.value as LiveOrderScopeFilter;
            // 범위가 '방송'이 아니면 선택해둔 특정 방송을 전체로 되돌린다(빈 화면 방지).
            onFiltersChange({
              ...filters,
              scope: next,
              broadcast: next === "broadcast" ? filters.broadcast : "all",
            });
          }}
        >
          <option value="all">범위: 전체</option>
          <option value="broadcast">방송 주문</option>
          <option value="shop">쇼핑몰(상시) 주문</option>
        </select>

        {filters.scope === "broadcast" && (
          <BroadcastCalendarPicker
            items={broadcastCalendar}
            value={filters.broadcast}
            onPick={(broadcastId) => onFiltersChange({ ...filters, scope: "broadcast", broadcast: broadcastId })}
          />
        )}
        {filters.scope === "shop" && (
          <BroadcastCalendarPicker
            items={shopOrderCalendar}
            value={filters.broadcast}
            allLabel="쇼핑몰 전체"
            onPick={(dateFilter) => onFiltersChange({ ...filters, scope: "shop", broadcast: dateFilter })}
          />
        )}

        </>) : null}
        {/* [3] 상태 */}
        <select className="h-10 w-full flex-none rounded-xl border border-line bg-surface px-2 text-[13px] font-bold text-ink outline-none transition focus:border-ink max-md:h-11 sm:w-[128px]"
          value={filters.status}
          onChange={(event) => updateFilter("status", event.target.value as LiveOrderStatusFilter)}
        >
          <option value="all">상태: 전체보기</option>
          <option value="paid">결제완료</option>
          <option value="unpaid">미결제 (미입금·매칭필요·카드미결제)</option>
          <option value="manual_match_needed">매칭필요</option>
          <option value="bank_paid">입금확인</option>
          <option value="card_unpaid">카드미결제</option>
          <option value="card_paid">카드결제완료</option>
          <option value="canceled">주문서취소</option>
          <option value="shipped">택배출고</option>
          <option value="ready">출고대기</option>
        </select>

        {isMobile ? (
          <button type="button" onClick={() => { resetFilters(); setMobileFiltersOpen(false); }} className="h-11 w-full rounded-xl border border-line bg-surface text-[13px] font-bold text-ink-soft">필터 초기화</button>
        ) : null}
      </div>

      {/* [㉕-C] 작업 현황 줄 — 결제완료 기준 챙김/송장출력/출고 진행. 숫자 누르면 그 상태만 걸러 보기(토글). */}
      {/* [10-25 폰] 첫 주문이 화면 중간에서 시작하던 것 — 폰에선 「필터」를 열었거나 작업 현황으로 거르는 중일 때만 보임 */}
      <div className={`mb-2 ${!mobileFiltersOpen && !workFilter ? "hidden" : "flex"} flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl bg-surface-2 px-3 py-2 text-[12px] font-black text-ink-soft max-md:flex-nowrap max-md:overflow-x-auto max-md:whitespace-nowrap max-md:[scrollbar-width:none]`}>
        <span className="text-ink-mute">작업 현황</span>
        <span>결제완료 {workCounts.paid.toLocaleString()}</span>
        {([
          ["안 챙김", workCounts.none, "none"],
          ["✓ 챙김", workCounts.done, "done"],
          ["송장출력", workCounts.printed, "printed"],
          ["택배출고", workCounts.shipped, "shipped"],
        ] as [string, number, "none" | "done" | "printed" | "shipped"][]).map(([label, n, key]) => (
          <Fragment key={key}>
            <span className="text-ink-mute">│</span>
            <button
              type="button"
              onClick={() => setWorkFilter((prev) => (prev === key ? "" : key))}
              className={`rounded-lg px-1.5 py-0.5 ${workFilter === key ? "bg-rose-deep text-white" : "hover:bg-line/40"}`}
            >
              {label} {n.toLocaleString()}{workFilter === key ? " ✕ 해제" : ""}
            </button>
          </Fragment>
        ))}
        {workFilter === "printed" ? <span className="text-ink-mute">· 전체 선택 → 택배출고 처리로 한 번에 바꿀 수 있어요</span> : null}
      </div>

      {/* [2026-09-08] h-[1180px] 고정 → 부모가 준 높이를 채운다. 창 크기·모니터가 달라도 항상 맞음 */}
      <div className="ru-screen-scroll rounded-xl border border-line max-md:rounded-none max-md:border-0">
            {/* 헤더 행 (모바일 카드형에선 숨김) */}
            {!isMobile && (
            /* [2026-08-29] 방송 중 아래로 스크롤하면 제목줄이 사라져 어느 칸이 금액인지 헷갈리던 문제.
               제목줄을 맨 위에 고정한다. 배경을 불투명으로 바꿔야 주문 행이 비쳐 보이지 않는다.
               표시 전용 — 주문·금액·입금 데이터와 무관. */
            <div className="sticky top-0 z-20 grid min-w-[900px] grid-cols-[40px_124px_168px_minmax(0,1fr)_120px_132px_120px] gap-0 border-b border-line bg-surface-2 text-[12px] font-semibold text-ink-mute">
              <span className="flex items-center justify-center py-2.5">
                <input type="checkbox" aria-label="이 페이지 전체 선택" checked={allVisibleSelected} onChange={toggleSelectAll} className="h-4 w-4 cursor-pointer accent-[var(--color-ink)]" />
              </span>
              {/* [2026-11-26 VER3 시안 Main] 시각 · 닉네임(이름) · 주문(사진·상품·옵션) · 금액 · 결제 · 출고 */}
              <span className="whitespace-nowrap px-2 py-2.5 text-left">시각</span>
              <span className="whitespace-nowrap px-2 py-2.5 text-left">닉네임</span>
              <span className="whitespace-nowrap px-2 py-2.5 text-left">주문</span>
              <span className="whitespace-nowrap px-2 py-2.5 text-right">금액</span>
              <span className="whitespace-nowrap px-2 py-2.5 text-left">결제</span>
              <span className="whitespace-nowrap px-3 py-2.5 text-left">출고</span>
            </div>
            )}

            {/* 주문 행 목록 */}
            <div className="divide-y divide-line">
              {loading ? (
                <div className="px-3 py-10 text-center text-sm font-black text-ink-mute">실제 주문 데이터를 불러오는 중입니다.</div>
              ) : visibleOrders.length === 0 ? (
                filters.keyword && (keywordEverywhereCount ?? 0) > 0 ? (
                  <div className="ru-empty"><div className="ru-empty-title">이 범위엔 「{filters.keyword}」 주문이 없어요</div>
                    <button type="button" onClick={() => { setWorkFilter(""); onFiltersChange({ ...filters, broadcast: "all", scope: "all", date: "all", customStartDate: "", customEndDate: "", status: "all" }); }}
                      className="mt-3 h-10 rounded-xl bg-ink px-4 text-[14px] font-bold text-white">전체 주문에서 찾기 · {keywordEverywhereCount}건</button></div>
                ) : (
                <div className="ru-empty"><div className="ru-empty-title">이 조건의 주문이 없어요</div><div className="ru-empty-hint">위 기간·방송·상태를 「전체」로 바꾸면 다른 주문도 보여요.</div></div>
                )
              ) : (
                visibleOrders.map((order) => {
                  const selected = order.id === selectedOrderId;
                  if (isMobile) {
                    // [2026-10-22 폰] 카드 3줄 고정: [체크·닉네임 이름 · 시각] / [상품 요약(2줄까지) · 금액] / [배지·챙김·복사·쪽지]. 탭=주문상세(기존 onSelectOrder)
                    const when = (() => {
                      const src = order.createdAt || order.submittedAt;
                      if (!src) return "-";
                      const d = new Date(src);
                      if (isNaN(d.getTime())) return src;
                      const mm = String(d.getMonth() + 1).padStart(2, "0");
                      const dd = String(d.getDate()).padStart(2, "0");
                      const hh = String(d.getHours()).padStart(2, "0");
                      const mi = String(d.getMinutes()).padStart(2, "0");
                      return `${mm}.${dd} ${hh}:${mi}`;
                    })();
                    return (
                      <div key={order.id} onClick={() => onSelectOrder(order)}
                        className={`mb-2 rounded-xl border border-line bg-surface px-3 py-2.5 ${order.paymentStatus === "manual_match_needed" ? "border-l-[3px] border-l-rose-deep" : ""}`}>
                        <div className="flex items-center gap-2">
                          <input type="checkbox" checked={selectedOrderIds.has(String(order.id))} onChange={() => toggleSelectOrder(String(order.id))} onClick={(e) => e.stopPropagation()} className="h-5 w-5 shrink-0 accent-[var(--color-ink)]" />
                          <span className="min-w-0 truncate text-[14px] font-bold text-ink">{order.isTestOrder ? "[테스트]" : ""}{order.nickname}</span>
                          {order.name ? <span className="shrink-0 text-[13px] text-ink-soft">{order.name}</span> : null}
                          <AdminMemoPin memos={memosOf(order)} expand={false} />
                          <span className="ml-auto shrink-0 text-[12px] text-ink-mute tabular-nums">{when}</span>
                        </div>
                        <div className="mt-1 flex items-start gap-2">
                          <div className="min-w-0 flex-1"><div className="text-[14px] leading-snug text-ink [&_*]:!whitespace-normal line-clamp-2">{renderOrderSummary(order,true)}</div><SupplierMemoPin memos={memosOf(order)} /></div>
                          <div className="shrink-0 text-right">
                            <div className="text-[16px] font-bold text-ink tabular-nums">{money(displayPayableAmount(order))}</div>
                            <div className="text-[12px] text-ink-mute">{getTotalQty(order)}개 · 택배비 {money(Number(order.shippingFee || 0))}</div>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {pickPullBadge(order)}
                          {subscribeBadge(order)}
                          <AcceptMatchBadge order={order} map={acceptMatch} />
                          <ChatLogMatchBadge order={order} map={chatMatch} quiet />
                          {statusBadge(order, {
                            onMatch: onSelectForMatch ? () => onSelectForMatch(order) : undefined,
                            onCardPay: onOpenCardPay ? () => { openPaysterRightHalf(); onOpenCardPay(order); } : undefined,
                          })}
                          <PickChip order={order} />
                          <InvoiceChip order={order} />
                          {(order as any).shippingStatus ? (
                            <span className={`inline-flex items-center justify-center whitespace-nowrap rounded-lg px-1.5 py-0.5 text-[11px] font-black leading-none ${String((order as any).shippingStatus) === "출고완료" ? "bg-info-bg text-[var(--color-info-tx)]" : "bg-surface-2 text-ink-soft"}`}>{shippingStatusLabel((order as any).shippingStatus)}</span>
                          ) : null}
                          <span className="ml-auto flex items-center gap-1.5">
                            {!(order.pickPull && !order.pickPull.whole) && ["unpaid", "manual_match_needed", "card_unpaid"].includes(order.paymentStatus) ? (
                              <button type="button" title="결제요청 쪽지 보내기" aria-label="결제요청 쪽지 보내기" disabled={payRequestSending === order.id} onClick={() => void sendPaymentRequest(order)}
                                className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-bold text-ink-soft disabled:opacity-40">쪽지</button>
                            ) : null}
                            {order.pickPull && !order.pickPull.whole ? null : (
                              <>
                                <button type="button" onClick={() => void copyOrderItemsOnly([order])} title="상품·옵션·수량만 복사"
                                  className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-bold text-ink">주문내용 복사</button>
                                <button type="button" onClick={() => void copyOrderForCustomer(order)} title="주소·금액·입금 안내까지 복사"
                                  className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-bold text-ink">상세 복사</button>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <Fragment key={order.id}>
                    <div
                      // [2026-11-27 사장님 「닉네임을 눌러야만 열림」] 줄 아무 데나 눌러도 주문상세(쇼피파이처럼).
                      //   줄 안 버튼·체크·링크를 누른 것과 글자를 끌어 고른 것은 제외 — 그 버튼 동작 그대로.
                      onClick={(e) => {
                        const t = e.target as HTMLElement;
                        if (t.closest("button,a,input,select,textarea,label,[role=button]")) return;
                        if (typeof window !== "undefined" && String(window.getSelection?.() || "").length > 0) return;
                        onSelectOrder(order);
                      }}
                      className={`group grid min-h-[60px] min-w-[900px] cursor-pointer grid-cols-[40px_124px_168px_minmax(0,1fr)_120px_132px_120px] gap-0 items-center text-[14px] transition ${selected ? "bg-surface-2" : "hover:bg-surface-2"} ${order.paymentStatus === "manual_match_needed" ? "shadow-[inset_3px_0_0_var(--color-warn-tx)]" : ""}`}
                    >
                      <div className="flex items-center justify-center py-2" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`${order.nickname} 주문 선택`} checked={selectedOrderIds.has(String(order.id))} onChange={() => toggleSelectOrder(String(order.id))} className="h-4 w-4 cursor-pointer accent-[var(--color-ink)]" />
                      </div>
                      {/* 시각 — 오늘이면 시:분만 */}
                      <div className="whitespace-pre-line px-2 py-2 text-[13px] leading-5 text-ink-mute tabular-nums">{orderTimeText(order.createdAt || order.submittedAt)}</div>
                      {/* 닉네임 · 이름 */}
                      <div className="min-w-0 px-2 py-2 text-left">
                        <button type="button" onClick={() => onSelectOrder(order)} className="max-w-full truncate text-left text-[14px] font-bold text-ink underline-offset-2 hover:underline">
                          {order.isTestOrder ? "[테스트]" : ""}{order.nickname}
                        </button>
                        <AdminMemoPin memos={memosOf(order)} />
                        {order.name ? <div className="truncate text-[12px] text-ink-mute">{order.name}</div> : null}
                        <div className="flex flex-wrap gap-1 mt-0.5">
                            <AcceptMatchBadge order={order} map={acceptMatch} />
                          <ChatLogMatchBadge order={order} map={chatMatch} quiet />
                            {pickPullBadge(order)}
                            {subscribeBadge(order)}
                            {inventoryStatusBadge(order)}
                            {testOrderBadge(order)}
                            {returnBadge(order)}
                          </div>
                      </div>
                      {/* 주문 — 사진 · 첫 상품(외 N개) · 옵션 · 개수 */}
                      <div className="relative flex min-w-0 items-center gap-2.5 px-2 py-2">
                        {order.pickPull && !order.pickPull.whole ? null : (
                        <div className="absolute right-2 top-1/2 z-[1] -translate-y-1/2 hidden gap-1 rounded-lg bg-surface-2 p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); void copyOrderItemsOnly([order]); }}
                            title="상품·옵션·수량만 복사"
                            className="rounded-lg border border-line bg-surface px-1.5 py-0.5 text-[12px] font-bold text-ink hover:bg-surface-2"
                          >
                            주문내용
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); void copyOrderForCustomer(order); }}
                            title="이 주문서 한 건을 상세 안 열고 고객용 형식(주소·입금상태·계좌 안내 포함)으로 복사"
                            className="rounded-lg border border-line bg-surface px-1.5 py-0.5 text-[12px] font-bold text-ink hover:bg-surface-2"
                          >
                            상세 복사
                          </button>
                        </div>
                        )}
                        {orderPhotos[String(order.id)] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={orderPhotos[String(order.id)]} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-surface-2 object-cover" loading="lazy" />
                        ) : <span aria-hidden="true" className="h-9 w-9 shrink-0 rounded-lg bg-surface-2" />}
                        <div className="min-w-0">
                          <OrderItemLines order={order} />
                        </div>
                        <SupplierMemoPin memos={memosOf(order)} />
                      </div>
                      {/* 금액 */}
                      <div className="px-2 py-2 text-right text-[14px] font-bold text-ink tabular-nums">
                        {money(displayPayableAmount(order))}
                        {(() => {
                          // [2026-08-31 사장님 지적] 보라 줄이 위 총금액과 같은 값을 반복했음 → 카드라서 더 붙은 추가금(+)만 작게 표시
                          if (!String((order as any).paymentMethod || "").includes("카드")) return null;
                          const extra = Number((order as any).cardExtraAmount || 0)
                            || Math.max(0, Number((order as any).cardPaymentTotalAmount || 0) - Number(order.productAmount || 0) - Number(order.shippingFee || 0));
                          if (extra <= 0) return null;
                          return <div className="text-[12px] font-black text-[var(--color-cardpay)]">+{money(extra)}</div>;
                        })()}
                        {Number(order.pointUsedAmount || 0) > 0 ? <div className="text-[12px] font-normal text-ok-tx">포인트 -{money(Number(order.pointUsedAmount || 0))}</div> : null}
                        {/* [2026-12-01 사장님 「배송비 왜 안 나와」] VER3 6칸 표에서 빠진 택배비 — 금액 아래 작게(표시 전용, 계산 무변경) */}
                        <div className="text-[12px] font-normal text-ink-mute">택배비 {money(Number(order.shippingFee || 0))}</div>
                      </div>
                      {/* 결제 */}
                      <div className="px-2 py-2 text-left">
                        <div>{statusBadge(order, {
                          onMatch: onSelectForMatch ? () => onSelectForMatch(order) : undefined,
                          onCardPay: onOpenCardPay ? () => { openPaysterRightHalf(); onOpenCardPay(order); } : undefined,
                        })}</div>
                        {order.paidAt && <div className="mt-0.5 text-[12px] text-ink-mute">{order.paidAt}</div>}
                        {!(order.pickPull && !order.pickPull.whole) && ["unpaid", "manual_match_needed", "card_unpaid"].includes(order.paymentStatus) ? (
                          <button type="button" title="결제요청 쪽지 보내기" aria-label="결제요청 쪽지 보내기" disabled={payRequestSending === order.id} onClick={(e) => { e.stopPropagation(); void sendPaymentRequest(order); }} className="mt-1 inline-flex h-8 items-center rounded-lg border border-line bg-surface px-2 text-[12px] font-semibold text-ink-soft transition hover:bg-surface-2 disabled:opacity-40">
                            쪽지
                          </button>
                        ) : null}
                      </div>
                      {/* 출고 — 출고 상태 + 챙김·송장 */}
                      <div className="flex flex-col items-start gap-1 px-3 py-2">
                        {(order as any).shippingStatus ? (
                          <span className={`inline-flex items-center whitespace-nowrap rounded-lg px-2 py-1 text-[12px] font-semibold leading-none ${String((order as any).shippingStatus) === "출고완료" ? "bg-info-bg text-[var(--color-info-tx)]" : "bg-surface-2 text-ink-soft"}`}>{shippingStatusLabel((order as any).shippingStatus)}</span>
                        ) : null}
                        <span className="flex flex-wrap gap-1"><PickChip order={order} /><InvoiceChip order={order} /><PickingListChip order={order} /></span>
                      </div>
                    </div>
                    </Fragment>
                  );
                })
              )}
            </div>
      </div>

      {loadingMore ? <div role="status" className="mt-1 text-center text-[12px] text-ink-mute">이전 주문 더 불러오는 중…</div> : null}
      {/* [2026-10-21 a5-6] 페이지 넘김 = 상품 목록과 같은 부품(ProductPagination). 페이지 계산(totalPages·safePage·visibleOrders)은 그대로. */}
      {workFilteredOrders.length > 0 ? (
      <div className="mt-1 flex-shrink-0">
        <ProductPagination
          page={safePage}
          pageCount={totalPages}
          total={workFilteredOrders.length}
          start={workFilteredOrders.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
          end={Math.min(workFilteredOrders.length, safePage * pageSize)}
          size={pageSize}
          sizes={[10, 20, 50, 100]}
          unit="건"
          extra={counts.canceled > 0 ? `취소 ${counts.canceled.toLocaleString("ko-KR")}건은 빼고 셌어요` : undefined}
          label="주문 목록 페이지 이동"
          onPage={setPage}
          onSize={setPageSize}
        />
      </div>
      ) : null}
    </section>
    </>
  );
}
