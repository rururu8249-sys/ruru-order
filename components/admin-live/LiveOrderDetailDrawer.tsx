"use client";

import OrderItemMemos from "./OrderItemMemos";
import ExtraDepositLinker from "./ExtraDepositLinker";
import { openChatLog } from "./YoutubeChatLogDrawer";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { showAdminToast } from "@/lib/adminToast";
import { cardPaymentStatusPatch } from "@/lib/cardPaymentStatusUpdate";
import { paymentStatusLabel } from "@/lib/orderLabels";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { LiveOrder, LiveOrderItem } from "./types";
import { isLiveOrderCanceled, useLiveOrderCancelRestore } from "./useLiveOrderCancelRestore";
import LiveOrderItemEditCard from "./LiveOrderItemEditCard";
import type { LiveOrderItemEditSaveResult } from "./useLiveOrderItemEdit";
import { useLiveOrderItemAdd, createInitialLiveOrderItemAddForm, type LiveOrderItemAddForm, type LiveOrderRegisteredAddInput } from "./useLiveOrderItemAdd";
import { useLiveOrderItemDelete } from "./useLiveOrderItemDelete";
import LiveOrderRegisteredProductPicker from "./LiveOrderRegisteredProductPicker";
import { buildCustomerOrderCopyText, buildOrderItemsCopyText, buildExtraDepositRequestNote, buildPaymentRequestNote, buildPaymentRequestKakao, paymentRequestToast } from "./liveOrderCustomerCopy";
import { resolveOrderItemPhoto } from "@/lib/orderItemPhoto";
import AdminLiveCustomerBlockReasonModal from "./AdminLiveCustomerBlockReasonModal";
import { requestAdminCustomerBlock } from "@/lib/adminCustomerBlock";
import { RefundProcessModal, type LedgerDetail } from "./AdminLiveRefundLedgerPanel";
import { issueKindTaskType, pickPrimaryLedger, issueProgressChips } from "@/lib/refundLedger";
import IssueTracks from "./IssueTracks";
import { bankDisplayName } from "@/lib/parseBankAccount";
import { splitIssueBody, fieldFromIssueBody } from "@/lib/issueBodyMeta";
import { patchIssueTask, type IssueExtraItem } from "@/lib/issueTaskPatch";
import PickingPullModal from "./PickingPullModal";
import { pickPullMovedToText, pullReasonForScreen, pulledForOf } from "@/lib/orderPickPull";
import { fetchExchangeMarks } from "@/lib/exchangeMarks";
import CardRepayModal from "./CardRepayModal";
import { issueMarkKind, issueTargetItemIds, isStrikeKind, targetTextFromReturnReason, type IssueMarkKind } from "@/lib/orderIssueMarks";
import { isIssueResolved, issueNextStep, issueVendorReturn, issueTransferText, markIssueLedgerStep, resolveIssueWithLedger, unresolveIssue, type IssueLedgerLike } from "@/lib/issueActions";

type Props = {
  order: LiveOrder;
  onOpenManualMatch?: (order: LiveOrder) => void;
  onClose?: () => void;
  onAfterStatusChange?: () => void | Promise<void>;
  /** [2026-11-01] 「일부 취소 · 카드 다시 결제」 뒤 카드결제 창(복사창+페이스터) 열기 */
  onOpenCardPay?: (order: LiveOrder) => void;
};

function money(value: unknown) {
  return `${Number(value || 0).toLocaleString()}원`;
}

function clean(value: unknown) {
  return String(value ?? "").trim();
}

function getItemName(item: LiveOrderItem) {
  return clean(item.productName) || "상품명 없음";
}

function getItemOption(item: LiveOrderItem) {
  return clean(item.optionText) || "옵션 없음";
}

function getCustomerAddress(order: LiveOrder) {
  const row = order as LiveOrder & {
    address?: string | null;
    detailAddress?: string | null;
    detail_address?: string | null;
    customerAddress?: string | null;
    shippingAddress?: string | null;
  };

  const baseAddress = clean(row.address) || clean(row.customerAddress) || clean(row.shippingAddress);
  const detailAddress = clean(row.detailAddress) || clean(row.detail_address);

  return [baseAddress, detailAddress].filter(Boolean).join(" ");
}

function getCustomerDeliveryMemo(order: LiveOrder) {
  const row = order as LiveOrder & {
    deliveryMemo?: string | null;
    requestMemo?: string | null;
    request_memo?: string | null;
    shippingMemo?: string | null;
    shipping_memo?: string | null;
    specialNote?: string | null;
    special_note?: string | null;
  };

  return (
    clean(row.deliveryMemo) ||
    clean(row.requestMemo) ||
    clean(row.request_memo) ||
    clean(row.shippingMemo) ||
    clean(row.shipping_memo) ||
    clean(row.specialNote) ||
    clean(row.special_note)
  );
}

function formatFullDateTime(value: string | null | undefined, fallback?: string | null) {
  if (!value) return fallback || "-";

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return fallback || value || "-";

  const weekdays = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");

  return `${yyyy}.${mm}.${dd} ${weekdays[date.getDay()]} ${hh}:${mi}`;
}

function getPaymentStatusLabel(order: LiveOrder) {
  // [2026-09-07] 표시 문구는 lib/orderLabels 사전 하나로 통일(자동/수동 구분은 툴팁으로)
  return paymentStatusLabel(order.paymentStatus);
}

function getPaymentStatusClass(order: LiveOrder) {
  // [2026-10-21] DESIGN-ADMIN 상태색: 미입금·매칭필요·카드미결제=주황 / 입금확인·카드결제완료=초록 / 취소 회색(표시만)
  if (order.paymentStatus === "canceled") return "bg-surface-2 text-ink-soft";
  if (["manual_match_needed", "unpaid", "card_unpaid"].includes(order.paymentStatus)) return "bg-warn-bg text-warn-tx";
  if (["manual_paid", "auto_paid", "paid", "card_paid"].includes(order.paymentStatus)) return "bg-ok-bg text-ok-tx";
  return "bg-surface-2 text-ink-soft";
}

export default function LiveOrderDetailDrawer({ order, onOpenManualMatch, onClose, onAfterStatusChange, onOpenCardPay }: Props) {
  // [2026-09-22 사장님 요청] 거파는 «주문을 보다가» 일어난다 → 이 화면에서 바로 차단.
  //   모달이 이 주문의 품목을 미리 체크해 띄운다. 저장은 회원목록과 같은 함수(lib/adminCustomerBlock.ts).
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockSaving, setBlockSaving] = useState(false);
  const [blockError, setBlockError] = useState("");
  // [2026-09-23 사장님] 「차단을 했는데도 주문서 클릭시 또 차단 가능하게 나옴」
  //   이 서랍은 차단 여부를 모르고 있었다. 읽기 전용 조회로 실제 상태를 가져온다.
  //   null = 아직 확인 중(그동안 버튼을 잠근다 — 모르는 채로 누르게 두지 않는다).
  const [blockedNow, setBlockedNow] = useState<boolean | null>(null);
  const [blockedReason, setBlockedReason] = useState("");
  const [blockCheckTick, setBlockCheckTick] = useState(0);
  const [cardStatusAction, setCardStatusAction] = useState<"" | "card-paid" | "card-unpaid">("");
  // [2026-11-01] 카드 주문 일부 취소 → 남은 상품만 다시 결제
  const [repayOpen, setRepayOpen] = useState(false);
  const [paymentCancelAction, setPaymentCancelAction] = useState(false);
  const [methodChanging, setMethodChanging] = useState(false);
  const [paymentCancelError, setPaymentCancelError] = useState("");
  const [manualConfirmAction, setManualConfirmAction] = useState(false);

  // 고객/배송 정보 인라인 편집 (돈 무관 필드만: 이름/전화/우편·주소·상세주소/배송메모)
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  // [2026-09-20 사장님 요청] 주문상세에서 닉네임 수정.
  //   ⚠️ youtube_nickname 은 «자동 입금확인 키»다(lib/admin-v2/autoPaymentMatch.ts 91·138행).
  //      orders.youtube_nickname == deposits.depositor_name(은행 입금자명) + 금액 일치 → 자동 입금확인.
  //      그래서 이 값을 고치는 건 «돈 로직에 닿는» 수정이다. 아래 저장 함수에 확인창·중복경고를 둔다.
  const [editNickname, setEditNickname] = useState("");
  const originalNicknameRef = useRef("");
  // [받는분 수정 · 2026-07-22 사장님 지시] 받는분(배송) 이름/연락처도 편집 폼에서 함께 수정 — recipient_* 는 배송/송장 전용 컬럼(입금·정산·포인트 무관)
  const [editRecipientName, setEditRecipientName] = useState("");
  const [editRecipientPhone, setEditRecipientPhone] = useState("");
  const [editZipcode, setEditZipcode] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editDetailAddress, setEditDetailAddress] = useState("");
  const [editMemo, setEditMemo] = useState("");

  const [localOrder, setLocalOrder] = useState(order);
  const [refreshingDetail, setRefreshingDetail] = useState(false);

  // 반품/교환 기록 (기록 전용 — 정산/입금/재고/포인트 계산과 무관, return_* 컬럼만 update)
  const [returnSaving, setReturnSaving] = useState(false);
  // [2026-09-27] 반품/교환 등록 = 고객이슈 등록 모달(IssueRegisterModal)을 orderContext 와 함께 연다.
  //   저장 시 서버(/api/admin-live/order-return)가 기록 + 고객이슈 자동등록 + (환불) 적립 포인트 회수까지 처리(회수 규칙 불변).
  const [issueRegisterOpen, setIssueRegisterOpen] = useState(false);
  const [issueEarnedPoints, setIssueEarnedPoints] = useState(0);
  // [E2] 위험 작업(입금확인 취소·주문서 자체 취소·손님 차단)은 화면 맨 아래 한 곳.
  //   [2026-10-23 사장님 「열기 귀찮아 그냥 열어놔」] 접힘 폐지 — 항상 펼침(각 버튼의 확인창은 그대로).
  const dangerOpen = true;
  // [2026-09-29 C] 이 주문 반품 이슈의 해결 여부(배지·「반품 취소」 숨김용) + task 원본(같은 처리창으로 열기용). 조회 실패는 무시.
  const [issueLatest, setIssueLatest] = useState<{ isResolved: boolean; resolvedAt: string; task: Record<string, unknown> | null } | null>(null);
  const [findTaskTick, setFindTaskTick] = useState(0);
  // [⑯ C] 기존 이슈를 «처리창»으로 열 때 담는 refund-ledger item(없으면 task 로 합성).
  const [issueProcessItem, setIssueProcessItem] = useState<LedgerDetail | null>(null);
  const [issueProcessTask, setIssueProcessTask] = useState<Record<string, unknown> | null>(null);
  // [2026-12-08 사장님 「주문상세에서 바로 고객이슈 처리」] 이 주문의 이슈 전부(등록 경로 무관) + 이 주문 환불 기록(대표 1개 판정용).
  const [issueList, setIssueList] = useState<Array<Record<string, unknown>>>([]);
  const [issueLedgers, setIssueLedgers] = useState<IssueLedgerLike[]>([]);
  const [issueBusy, setIssueBusy] = useState(false);
  const [issuePullTask, setIssuePullTask] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    setLocalOrder(order);
  }, [order]);

  // [2026-09-29 C] 서랍이 열릴 때(order 바뀔 때) 반품 이슈 해결 여부를 한 번 조회.
  useEffect(() => {
    const oo = order as Record<string, unknown>;
    const orderCode = String((order as LiveOrder).orderNo || oo.order_lookup_code || "").trim();
    if (!orderCode) { setIssueLatest(null); setIssueList([]); setIssueLedgers([]); return; }
    let alive = true;
    (async () => {
      try {
        const r = await fetch(`/api/admin-live/order-return/find-task?orderCode=${encodeURIComponent(orderCode)}`, { cache: "no-store" });
        const p = await r.json().catch(() => null);
        if (!alive) return;
        setIssueLatest(p?.ok && p.latest ? { isResolved: !!p.latest.isResolved, resolvedAt: String(p.latest.resolvedAt || ""), task: (p.latest.task as Record<string, unknown>) || null } : null);
        if (p?.ok && Array.isArray(p.issues)) setIssueList(p.issues as Array<Record<string, unknown>>);
        else setIssueList(p?.ok && p.latest?.task ? [p.latest.task as Record<string, unknown>] : []);
      } catch { /* 조회 실패는 무시 — 기존 표시 유지 */ }
      try {
        const lr = await fetch(`/api/admin-live/refund-ledger?orderCodes=${encodeURIComponent(orderCode)}`, { cache: "no-store" });
        const lp = await lr.json().catch(() => null);
        if (alive && lp?.ok && Array.isArray(lp.items)) setIssueLedgers(lp.items as IssueLedgerLike[]);
      } catch { /* 요약·단계 버튼만 생략 */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, findTaskTick]);

  // [2026-11-07] 지운 상품 줄 기록(결제취소·삭제) — 표시 전용, 금액 계산에 안 들어감
  const [removedItems, setRemovedItems] = useState<Array<{ id: number; order_id: number; kind: string; snapshot: Record<string, unknown>; card_total_before: number | null; removed_at: string | null; memo: string | null }>>([]);
  const [removedTick, setRemovedTick] = useState(0);
  useEffect(() => {
    const oo = order as Record<string, unknown>;
    const code = String((order as LiveOrder).orderNo || oo.order_lookup_code || "").trim();
    const gid = String((order as { groupId?: string }).groupId || oo.order_group_id || "").trim();
    if (!code && !gid) { setRemovedItems([]); return; }
    let alive = true;
    (async () => {
      try {
        const qs = new URLSearchParams();
        if (code) qs.set("code", code);
        if (gid) qs.set("groupId", gid);
        const r = await fetch(`/api/admin-live/order-removed-items?${qs.toString()}`, { cache: "no-store" });
        const p = await r.json().catch(() => null);
        if (!alive) return;
        setRemovedItems(p?.ok && Array.isArray(p.items) ? p.items : []);
      } catch { /* 조회 실패는 무시 */ }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, removedTick]);

  const handleItemSaved = async (result: LiveOrderItemEditSaveResult) => {
    setRefreshingDetail(true);

    try {
      setLocalOrder((previousOrder) => {
        const previousItems = Array.isArray(previousOrder.items) ? previousOrder.items : [];
        const nextItems = previousItems.map((item) => {
          if (String(item.id) !== String(result.rowId)) return item;

          return {
            ...item,
            productName: result.productName,
            color: result.color,
            size: result.size,
            optionText: [result.color, result.size].filter(Boolean).join(" / ") || "옵션 없음",
            qty: result.qty,
            unitPrice: result.unitPrice,
            amount: result.productTotal,
            productEditCount: Number(item.productEditCount || 0) + (result.productChanged ? 1 : 0),
            amountEditCount: Number(item.amountEditCount || 0) + (result.amountChanged ? 1 : 0),
          };
        });

        const nextTotalQty = nextItems.reduce((sum, item) => sum + Number(item.qty || 0), 0);
        const nextProductAmount = nextItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const nextTotalAmount = nextProductAmount + Number(previousOrder.shippingFee || 0);

        return {
          ...previousOrder,
          items: nextItems,
          totalQty: nextTotalQty,
          totalAmount: nextTotalAmount,
          itemSummary: nextItems
            .map((item) => [item.productName, item.color, item.size].filter(Boolean).join(" / "))
            .filter(Boolean)
            .join(" | "),
        };
      });

      await onAfterStatusChange?.();
    } finally {
      setRefreshingDetail(false);
    }
  };

  // 직접입력 상품 추가 (#3 1단계) — 재고 무관, 같은 그룹에 새 행 INSERT
  const [showAddForm, setShowAddForm] = useState(false);
  const [memoAdding, setMemoAdding] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [addForm, setAddForm] = useState<LiveOrderItemAddForm>(createInitialLiveOrderItemAddForm());
  const { adding, addDirectItem, addRegisteredItem } = useLiveOrderItemAdd();
  const { deletingId, deleteItem } = useLiveOrderItemDelete();

  const handleDeleteItem = async (item: LiveOrderItem) => {
    const ok = await deleteItem(Number(item.id), clean(item.productName) || "상품");
    if (!ok) return;
    setRemovedTick((t) => t + 1);

    setRefreshingDetail(true);
    try {
      setLocalOrder((previousOrder) => {
        const nextItems = (Array.isArray(previousOrder.items) ? previousOrder.items : []).filter(
          (it) => String(it.id) !== String(item.id)
        );
        const nextProductAmount = nextItems.reduce((sum, it) => sum + Number(it.amount || 0), 0);
        return {
          ...previousOrder,
          items: nextItems,
          totalQty: nextItems.reduce((sum, it) => sum + Number(it.qty || 0), 0),
          totalAmount: nextProductAmount + Number(previousOrder.shippingFee || 0),
        };
      });
      await onAfterStatusChange?.();
    } finally {
      setRefreshingDetail(false);
    }
  };

  const handleAddDirectItem = async () => {
    const result = await addDirectItem(localOrder, addForm);
    if (!result) return;

    setRefreshingDetail(true);
    try {
      setLocalOrder((previousOrder) => {
        const previousItems = Array.isArray(previousOrder.items) ? previousOrder.items : [];
        const newItem = {
          id: String(result.rowId),
          productName: result.productName,
          optionText: [result.color, result.size].filter(Boolean).join(" / ") || "옵션 없음",
          color: result.color,
          size: result.size,
          qty: result.qty,
          unitPrice: result.unitPrice,
          amount: result.productTotal,
        } as (typeof previousItems)[number];

        const nextItems = [...previousItems, newItem];
        const nextProductAmount = nextItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);

        return {
          ...previousOrder,
          items: nextItems,
          totalQty: nextItems.reduce((sum, item) => sum + Number(item.qty || 0), 0),
          totalAmount: nextProductAmount + Number(previousOrder.shippingFee || 0),
        };
      });

      setAddForm(createInitialLiveOrderItemAddForm());
      setShowAddForm(false);
      await onAfterStatusChange?.();
    } finally {
      setRefreshingDetail(false);
    }
  };

  const handleAddRegisteredItem = async (input: LiveOrderRegisteredAddInput): Promise<boolean> => {
    const result = await addRegisteredItem(localOrder, input);
    if (!result) return false;

    setRefreshingDetail(true);
    try {
      setLocalOrder((previousOrder) => {
        const previousItems = Array.isArray(previousOrder.items) ? previousOrder.items : [];
        const newItem = {
          id: String(result.rowId),
          productName: result.productName,
          optionText: [result.color, result.size].filter(Boolean).join(" / ") || "옵션 없음",
          color: result.color,
          size: result.size,
          qty: result.qty,
          unitPrice: result.unitPrice,
          amount: result.productTotal,
        } as (typeof previousItems)[number];

        const nextItems = [...previousItems, newItem];
        const nextProductAmount = nextItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);

        return {
          ...previousOrder,
          items: nextItems,
          totalQty: nextItems.reduce((sum, item) => sum + Number(item.qty || 0), 0),
          totalAmount: nextProductAmount + Number(previousOrder.shippingFee || 0),
        };
      });

      setShowPicker(false);
      await onAfterStatusChange?.();
    } finally {
      setRefreshingDetail(false);
    }
    return true;
  };

  // ─────────────────────────────────────────────────────────────
  // [배송비 수정 · 2026-07-22 사장님 지시] 제출된 주문의 배송비를 주문상세에서 자유롭게(0원~) 수정.
  //   - 상품수정(useLiveOrderItemEdit)과 동일 패턴: orders UPDATE + item_change_history 이력 누적.
  //   - 배송비를 실은 행(현재 배송비>0인 첫 행, 없으면 첫 행)에 새 배송비를 싣고,
  //     배송비가 나뉘어 실린 다른 행은 0으로 정리(그룹 배송비 = 행 합계라 합계가 정확히 새 값이 됨).
  //   - 각 수정 행의 adjusted_total_price/total_price = 상품금액+새배송비+카드추가금 재계산.
  //     final_amount(입금매칭 기대금액)는 기존값이 있을 때만 = 재계산 총액 - 그 행 포인트사용액.
  //   - 취소 행은 건드리지 않음. Bankda/정산 로직 무변경(그들이 읽는 컬럼 값만 정확히 갱신).
  // ─────────────────────────────────────────────────────────────
  const [shipEditOpen, setShipEditOpen] = useState(false);
  const [shipEditText, setShipEditText] = useState("");
  const [savingShipping, setSavingShipping] = useState(false);

  const CANCELED_ROW_RE = /주문서취소|주문취소|취소|환불|cancel|refund/i;

  const handleSaveShippingFee = async (feeOverride?: number, opts?: { skipConfirm?: boolean }) => {
    if (savingShipping) return false;
    const newFee = Math.max(0, Math.floor(Number(feeOverride ?? (Number(String(shipEditText).replace(/[^0-9]/g, "")) || 0))));
    const rowIds = (Array.isArray(localOrder.items) ? localOrder.items : [])
      .map((item) => Number(item.id))
      .filter((id) => Number.isFinite(id) && id > 0);
    if (rowIds.length === 0) {
      showAdminToast("수정할 주문 행을 찾지 못했습니다.", "warning");
      return false;
    }

    const currentFee = Number(localOrder.shippingFee || 0);
    const paidLikeStatuses = ["manual_paid", "auto_paid", "paid", "card_paid"];
    const paidWarning = paidLikeStatuses.includes(String((localOrder as { paymentStatus?: string }).paymentStatus || ""))
      ? "\n\n⚠️ 이미 입금/결제 확인된 주문입니다. 배송비를 바꾸면 확인된 입금액과 총액이 달라질 수 있으니 금액 차이를 꼭 확인하세요."
      : "";
    // [2026-10-28] 쓴 포인트가 새 주문 총액보다 커지면 남는 포인트는 어느 줄에도 못 빠진다(DB 트리거가 옮길 곳이 없음) → 미리 알림
    const pointUsedTotal = Number((localOrder as { pointUsedAmount?: unknown }).pointUsedAmount || 0) || 0;
    const productTotalNow = (Array.isArray(localOrder.items) ? localOrder.items : []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const pointOverflow = pointUsedTotal - (productTotalNow + newFee);
    const pointWarning = pointOverflow > 0
      ? `\n\n⚠️ 이 주문에 쓴 포인트 ${pointUsedTotal.toLocaleString("ko-KR")}원이 새 주문 금액보다 ${pointOverflow.toLocaleString("ko-KR")}원 많아요. 남는 포인트를 손님에게 돌려줄지 확인하세요.`
      : "";

    const ok = opts?.skipConfirm ? true : await showAdminConfirm(
      [
        "배송비를 수정할까요?",
        "",
        `현재 배송비: ${currentFee.toLocaleString("ko-KR")}원 → 새 배송비: ${newFee.toLocaleString("ko-KR")}원`,
        "총 결제예정금액과 입금매칭 기대금액이 새 배송비 기준으로 다시 계산됩니다.",
        "변경 전 값은 수정이력에 누적됩니다.",
      ].join("\n") + paidWarning + pointWarning,
    );
    if (!ok) return false;

    setSavingShipping(true);
    try {
      const { data: rows, error: loadError } = await supabase
        .from("orders")
        .select(
          "id, qty, product_price, adjusted_product_price, shipping_fee, adjusted_shipping_fee, vat_amount, total_price, adjusted_total_price, final_amount, point_used_amount, item_change_history, order_manage_status, admin_order_status_v2",
        )
        .in("id", rowIds);

      if (loadError || !Array.isArray(rows) || rows.length === 0) {
        showAdminToast("현재 주문값을 불러오지 못했습니다.\n\n" + (loadError?.message || ""), "error");
        return false;
      }

      const activeRows = rows.filter(
        (row) => !CANCELED_ROW_RE.test(`${row.order_manage_status ?? ""} ${row.admin_order_status_v2 ?? ""}`),
      );
      if (activeRows.length === 0) {
        showAdminToast("취소되지 않은 주문 행이 없어 배송비를 수정할 수 없습니다.", "warning");
        return false;
      }

      const feeOf = (row: { adjusted_shipping_fee?: unknown; shipping_fee?: unknown }) =>
        Number(row.adjusted_shipping_fee ?? row.shipping_fee ?? 0) || 0;
      const sortedActive = [...activeRows].sort((a, b) => Number(a.id) - Number(b.id));
      const carriers = sortedActive.filter((row) => feeOf(row) > 0);
      const target = carriers[0] ?? sortedActive[0];

      for (const row of sortedActive) {
        const nextRowFee = Number(row.id) === Number(target.id) ? newFee : carriers.some((c) => Number(c.id) === Number(row.id)) ? 0 : null;
        if (nextRowFee === null || nextRowFee === feeOf(row)) continue;

        const qty = Number(row.qty || 1) || 1;
        const rowProductAmount =
          row.adjusted_product_price !== null && row.adjusted_product_price !== undefined
            ? Number(row.adjusted_product_price) || 0
            : (Number(row.product_price) || 0) * qty;
        const cardExtra = Number(row.vat_amount ?? 0) || 0;
        const pointUsed = Number(row.point_used_amount ?? 0) || 0;
        const nextTotal = rowProductAmount + nextRowFee + cardExtra;

        const previousHistory = Array.isArray(row.item_change_history) ? row.item_change_history : [];
        const historyEntry = {
          changed_at: new Date().toISOString(),
          source: "admin-live-shipping-edit",
          row_id: Number(row.id),
          product_changed: false,
          amount_changed: true,
          before: {
            shipping_fee: Number(row.shipping_fee ?? 0) || 0,
            adjusted_shipping_fee: row.adjusted_shipping_fee ?? null,
            adjusted_total_price: Number(row.adjusted_total_price ?? row.total_price ?? 0) || 0,
            final_amount: row.final_amount ?? null,
          },
          after: {
            adjusted_shipping_fee: nextRowFee,
            adjusted_total_price: nextTotal,
            final_amount:
              row.final_amount !== null && row.final_amount !== undefined ? Math.max(0, nextTotal - pointUsed) : null,
          },
        };

        const patch: Record<string, unknown> = {
          adjusted_shipping_fee: nextRowFee,
          adjusted_total_price: nextTotal,
          total_price: nextTotal,
          item_change_history: [...previousHistory, historyEntry],
        };
        if (row.final_amount !== null && row.final_amount !== undefined) {
          patch.final_amount = Math.max(0, nextTotal - pointUsed);
        }

        const { error: updateError } = await supabase.from("orders").update(patch).eq("id", row.id);
        if (updateError) {
          showAdminToast("배송비 수정 실패\n\n" + updateError.message, "error");
          return false;
        }
      }

      setLocalOrder((previousOrder) => {
        const previousItems = Array.isArray(previousOrder.items) ? previousOrder.items : [];
        const nextProductAmount = previousItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);
        return { ...previousOrder, shippingFee: newFee, totalAmount: nextProductAmount + newFee };
      });
      setShipEditOpen(false);
      showAdminToast(`배송비가 ${newFee.toLocaleString("ko-KR")}원으로 수정됐습니다.`, "success");
      await onAfterStatusChange?.();
      return true;
    } finally {
      setSavingShipping(false);
    }
  };

  // [2026-11-23 사장님] 구독 인증이 어려워 사장님이 배송비를 수동 0원으로 처리한 손님 → «구독 무배 1회 사용»으로 기록.
  //   나중에 캡처 인증을 해도 두 번째 무료배송이 안 되게 막는 용도. 배송비·금액은 안 건드림(기록만).
  const [savingSubscribeMark, setSavingSubscribeMark] = useState(false);
  const subscribeMarked = (Array.isArray(localOrder.items) ? localOrder.items : []).some((item) => item.subscribeFreeShipAt);
  const handleSubscribeMark = async (action: "redeem" | "undo") => {
    if (savingSubscribeMark) return;
    const rowIds = (Array.isArray(localOrder.items) ? localOrder.items : []).map((item) => Number(item.id)).filter((id) => Number.isFinite(id) && id > 0);
    if (rowIds.length === 0) return showAdminToast("주문 줄을 찾지 못했습니다.", "warning");
    const currentFee = Number(localOrder.shippingFee || 0);
    const question = action === "redeem"
      ? [
          "구독 무료배송을 이 주문에 적용할까요?",
          "",
          currentFee > 0 ? `배송비 ${currentFee.toLocaleString("ko-KR")}원 → 0원` : "배송비는 이미 0원(그대로)",
          "+ 이 손님 «구독 무배 1회 사용» 기록",
          "",
          "기록되면 이 손님은 나중에 캡처 인증을 해도 무료배송이 또 되지 않아요.",
        ].join("\n")
      : "구독 무배 사용 기록을 지울까요?\n지우면 이 손님은 다시 구독 인증 무료배송을 받을 수 있어요. (배송비는 안 바뀜)";
    if (!(await showAdminConfirm(question))) return;
    setSavingSubscribeMark(true);
    try {
      const res = await fetch("/api/admin-live/subscribe-redeem", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rowIds, action }) });
      const json = await res.json().catch(() => null);
      if (!json?.ok) {
        // [2026-11-24 사장님 「내가 수동으로 하는 건 가능하게」] 이미 1회를 쓴 손님이라도 사장님 판단으로 배송비 0원은 할 수 있게 —
        //   기록(1회 사용)은 그대로 두고 배송비만 기존 「배송비 수정」 경로로 0원. 자동 혜택은 여전히 안 됨.
        if (action === "redeem" && currentFee > 0) {
          const force = await showAdminConfirm([
            String(json?.message || "1회 사용 기록을 못 남겼어요."),
            "",
            `그래도 사장님 판단으로 이 주문 배송비 ${currentFee.toLocaleString("ko-KR")}원 → 0원으로 할까요?`,
            "(기록 없이 배송비만 바뀌어요)",
          ].join("\n"));
          if (!force) return;
          const saved = await handleSaveShippingFee(0, { skipConfirm: true });
          if (saved) showAdminToast("배송비 0원으로 바꿨어요(사장님 수동). 손님에게 「배송비 뺐어요」라고 알려 주세요.", "success");
          return;
        }
        showAdminToast(json?.message || "처리 실패", "error");
        return;
      }
      const stamp = action === "redeem" ? new Date().toISOString() : null;
      setLocalOrder((prev) => ({ ...prev, items: (Array.isArray(prev.items) ? prev.items : []).map((item) => ({ ...item, subscribeFreeShipAt: stamp })) }));
      // 기록 뒤 배송비 0원 — 기존 「배송비 수정」과 같은 경로(확인창만 위에서 한 번에)
      if (action === "redeem" && currentFee > 0) {
        const saved = await handleSaveShippingFee(0, { skipConfirm: true });
        if (!saved) { showAdminToast("1회 사용은 기록됐지만 배송비 0원 저장이 안 됐어요. 위 「수정」에서 0원으로 바꿔 주세요.", "warning"); return; }
      }
      showAdminToast(action === "redeem" ? "구독 무료배송 적용 완료 — 손님에게 「배송비 뺐어요」라고 알려 주세요." : (json?.message || "기록을 지웠어요"), "success");
      await onAfterStatusChange?.();
    } finally {
      setSavingSubscribeMark(false);
    }
  };

  const orderForView = localOrder;
  const items = Array.isArray(orderForView.items) ? orderForView.items : [];
  const isCanceled = isLiveOrderCanceled(orderForView);
  // [2026-10-22 사장님] 환불·반품 이슈 대상 줄 취소선(표시 전용) — 이슈 카드(최신·삭제 아님) 기준, 없으면 return_reason 「대상:」 글자.
  const issueMarks = (() => {
    const task = issueLatest?.task as Record<string, unknown> | null | undefined;
    const returnStatus = String((order as any).returnStatus ?? "");
    if (!task && !returnStatus) return { kind: null as IssueMarkKind | null, ids: new Set<string>() };
    const kind = issueMarkKind({ task_type: task?.task_type, raw_payload: task?.raw_payload, returnStatus });
    const targetText = task ? fieldFromIssueBody(String(task.body ?? ""), "대상상품:") : targetTextFromReturnReason((order as any).returnReason);
    const ids = issueTargetItemIds(items.map((it) => ({ id: String(it.id), productId: it.productId, productName: it.productName, color: it.color, size: it.size, qty: it.qty })), { raw_payload: task?.raw_payload, targetText });
    return { kind, ids: new Set(ids) };
  })();
  // [2026-10-22 사장님] 지난 주문 줄을 다른 출고로 — [2026-10-23] «출고 넘기기»(넘길 방송·날짜를 고름). 저장은 picking-pull 라우트(돈 무접촉).
  const [pullOpen, setPullOpen] = useState(false);
  // [2026-10-23 14:57] 진행 중 교환 — 상품 카드 위에 「교환: A XS → S」(고객이슈 처리창에서 고른 바꿀 상품)
  const [exchangeMarks, setExchangeMarks] = useState<Map<string, string>>(new Map());
  const exchangeCode = String(order.orderNo || order.groupId || "");
  useEffect(() => {
    let alive = true;
    if (!exchangeCode) return;
    void fetchExchangeMarks([exchangeCode]).then((m) => { if (alive) setExchangeMarks(m); });
    return () => { alive = false; };
  }, [exchangeCode, findTaskTick]);
  const [unpullingId, setUnpullingId] = useState("");
  const unpullItem = async (item: LiveOrderItem) => {
    if (unpullingId) return;
    if (!(await showAdminConfirm("이 상품 옮기기를 취소할까요?\n옮긴 곳 주문서에서 빠지고 원래 주문서로 돌아가요. 주문·금액·입금은 바뀌지 않아요.", { title: "옮기기 취소", confirmText: "옮기기 취소", cancelText: "그만두기" }))) return;
    setUnpullingId(String(item.id));
    try {
      const res = await fetch("/api/admin-live/picking-pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "unpull", rowIds: [Number(item.id)] }) });
      const payload = await res.json().catch(() => null) as { ok?: boolean; message?: string } | null;
      if (!res.ok || !payload?.ok) throw new Error(payload?.message || "옮기기 취소에 실패했어요.");
      setLocalOrder((prev) => ({ ...prev, items: (prev.items || []).map((it) => String(it.id) === String(item.id) ? { ...it, pickPulledAt: null, pickPulledFor: null, pickPulledReason: null, pickPulledBroadcastId: null, pickPulledTarget: null } : it) }));
      showAdminToast("옮기기를 취소했어요.", "success");
      await onAfterStatusChange?.();
    } catch (error) {
      showAdminToast(error instanceof Error ? error.message : "옮기기 취소에 실패했어요.", "error");
    } finally { setUnpullingId(""); }
  };
  const productAmount = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const shippingFee = Number(orderForView.shippingFee || 0);

  const rawOrderForCardDisplay = order as any;
  const paymentMethodForCardDisplay = String(
    rawOrderForCardDisplay.paymentMethod ??
      rawOrderForCardDisplay.payment_method ??
      rawOrderForCardDisplay.payment_type ??
      ""
  );
  const isCardPaymentDisplay = paymentMethodForCardDisplay.includes("카드");
  const cardPaymentExtraAmount =
    Number(
      rawOrderForCardDisplay.cardExtraAmount ??
        rawOrderForCardDisplay.card_extra_amount ??
        rawOrderForCardDisplay.vat_amount ??
        rawOrderForCardDisplay.vatAmount ??
        0
    ) || 0;
  const cardPaymentExpectedTotal =
    Number(
      rawOrderForCardDisplay.cardPaymentTotalAmount ??
        rawOrderForCardDisplay.card_payment_total_amount ??
        rawOrderForCardDisplay.adjusted_total_price ??
        rawOrderForCardDisplay.adjustedTotalPrice ??
        rawOrderForCardDisplay.total_price ??
        rawOrderForCardDisplay.totalPrice ??
        rawOrderForCardDisplay.final_amount ??
        rawOrderForCardDisplay.finalAmount ??
        0
    ) ||
    productAmount + shippingFee + cardPaymentExtraAmount;

  const totalAmount = productAmount + shippingFee;
  const pointOriginalAmount =
    Number(
      (orderForView as any).pointOriginalAmount ??
        (orderForView as any).point_original_amount ??
        rawOrderForCardDisplay.pointOriginalAmount ??
        rawOrderForCardDisplay.point_original_amount ??
        0
    ) || totalAmount;
  const pointUsedAmount =
    Number(
      (orderForView as any).pointUsedAmount ??
        (orderForView as any).point_used_amount ??
        rawOrderForCardDisplay.pointUsedAmount ??
        rawOrderForCardDisplay.point_used_amount ??
        0
    ) || 0;
  const finalPaymentAmount =
    Number(
      (orderForView as any).finalAmount ??
        (orderForView as any).final_amount ??
        rawOrderForCardDisplay.finalAmount ??
        rawOrderForCardDisplay.final_amount ??
        0
    ) || (pointUsedAmount > 0 ? Math.max(0, pointOriginalAmount - pointUsedAmount) : totalAmount);
  const isCardOrder = String(orderForView.paymentMethod || "").includes("카드");
  const isCardPaid = orderForView.paymentStatus === "card_paid";
  const isCardUnpaid = orderForView.paymentStatus === "card_unpaid";

  const canCancelPaymentConfirm =
    ["paid", "auto_paid", "manual_paid"].includes(orderForView.paymentStatus) ||
    (orderForView.paymentStatus === "canceled" && Boolean(orderForView.paidAtFull));

  const showCardStatusActions = !isCanceled && isCardOrder && (isCardPaid || isCardUnpaid);

  // [2026-08-20 사장님 요청] 결제수단 전환 (무통장 ↔ 카드)
  //   금액 재계산은 RPC(admin_change_order_payment_method)가 주문 제출 공식과 동일하게 수행.
  //   [결정 A] 요율은 지금 설정값 / [결정 A] 입금확인·카드결제완료·취소 주문은 RPC가 막는다.
  //   화면에서도 같은 조건으로 버튼 자체를 숨겨 헛클릭을 없앤다.
  const canChangePaymentMethod = !isCanceled && !canCancelPaymentConfirm && !isCardPaid;
  const nextPaymentMethod = isCardOrder ? "무통장입금" : "카드결제";
  const customerAddressText = getCustomerAddress(orderForView);

  // [2026-09-23] 이 손님이 이미 차단돼 있는가 — 읽기 전용 조회(손님 화면이 쓰는 것과 같은 API).
  //   차단/해제 직후에도 바로 맞게 보이도록 blockCheckTick 으로 다시 조회한다.
  useEffect(() => {
    let stopped = false;
    const phone = clean(orderForView.phone).replace(/[^0-9]/g, "");
    if (phone.length < 9) { setBlockedNow(false); setBlockedReason(""); return; }
    setBlockedNow(null);
    (async () => {
      try {
        const res = await fetch(`/api/customer-block-check?phone=${encodeURIComponent(phone)}`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (stopped) return;
        setBlockedNow(Boolean(json?.blocked));
        setBlockedReason(String(json?.reason || "").trim());
      } catch {
        if (!stopped) { setBlockedNow(false); setBlockedReason(""); }
      }
    })();
    return () => { stopped = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderForView.phone, blockCheckTick]);

  // [2026-08-31 사장님 요청] 등록상품으로 주문된 항목은 작은 사진 표시, 누르면 크게 — 표시 전용(데이터 무변경)
  //   세부상품(3단) 주문이면 그 세부상품 사진을, 아니면 상품 대표사진을 쓴다. 실패해도 상세는 정상 표시.
  const [itemImages, setItemImages] = useState<Record<string, string>>({});
  // [2026-09-03 사장님 요청] 칸 제목 상품(예: 상품번호)은 주문 상세 편집칸 라벨도 그 제목으로 — 표시 전용(저장 필드는 color 그대로)
  const [itemColorLabels, setItemColorLabels] = useState<Record<string, string>>({});
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  useEffect(() => {
    let stopped = false;
    const ids = Array.from(new Set(items.map((it) => String(it.productId || "").trim()).filter(Boolean)));
    if (ids.length === 0) { setItemImages({}); setItemColorLabels({}); return; }
    (async () => {
      try {
        const { data } = await supabase.from("products").select("*").in("id", ids);
        if (stopped || !Array.isArray(data)) return;
        const byId = new Map<string, Record<string, unknown>>();
        for (const p of data as Record<string, unknown>[]) byId.set(String((p as { id?: unknown }).id ?? ""), p);
        const next: Record<string, string> = {};
        const nextLabels: Record<string, string> = {};
        for (const it of items) {
          const pid = String(it.productId || "").trim();
          if (!pid) continue;
          const prow = byId.get(pid);
          if (!prow) continue;
          // [2026-09-03] 칸 제목(custom_input_label) — note 파싱 실패해도 라벨만 생략(상세는 정상)
          try {
            const noteRaw = (prow as { product_note?: unknown }).product_note;
            const noteObj = typeof noteRaw === "string" ? JSON.parse(noteRaw) : noteRaw;
            const lb = String((noteObj as { custom_input_label?: unknown } | null)?.custom_input_label || "").trim();
            if (lb) nextLabels[String(it.id)] = lb;
          } catch { /* 표시 보조 */ }
          // [2026-08-31] 사진 매칭은 공용 규칙(lib/orderItemPhoto) 하나만 쓴다 —
          //   이름 수정·코드·괄호 차이까지 흡수, 못 찾으면 엉뚱한 사진 대신 표시 안 함.
          const r = resolveOrderItemPhoto(prow as Record<string, unknown>, {
            productName: it.productName,
            color: (it as { color?: string }).color,
          });
          if (r.url) next[String(it.id)] = r.url;
        }
        setItemImages(next);
        setItemColorLabels(nextLabels);
      } catch { /* 사진은 보조 표시 — 실패해도 상세는 정상 */ }
    })();
    return () => { stopped = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id, items.length]);

  // ── [2026-08-31 사장님 요청] 💰 돈 계산기(포스기) ──
  //   입금확인된 무통장 주문: 연결된 입금액 합 vs 화면의 최종 결제금액을 자동 비교해
  //   「딱 맞아요 / 더 냈어요(→포인트 돌려주기 버튼) / 부족해요(→추가입금 쪽지 버튼)」로 알려준다.
  //   조회는 읽기 전용 API, 포인트 지급은 기존 customer-points API(중복차단 sourceKey) 재사용.
  const [balanceInfo, setBalanceInfo] = useState<{ depositSum: number; depositCount: number; lastRefund: { amount: number; createdAt: string; sourceKey: string } | null; multiOrder?: { depositSum: number; depositCount: number; orderCount: number } | null } | null>(null);
  const [balanceWorking, setBalanceWorking] = useState(false);
  const balanceGroupId = String((orderForView as { groupId?: string }).groupId || "");
  const balanceEligible =
    ["manual_paid", "auto_paid", "paid"].includes(String(orderForView.paymentStatus || "")) &&
    !isCardPaymentDisplay &&
    balanceGroupId !== "";
  // 화면 맨 아래 「최종/총 결제금액」과 똑같은 값(줄 1470과 동일 식) — 사장님이 보는 숫자로 비교
  const balanceOrderTotal = pointUsedAmount > 0 ? finalPaymentAmount : cardPaymentExpectedTotal;
  const balanceRefundKey = `depositdiff:${balanceGroupId}:${balanceInfo?.depositSum ?? 0}:${balanceOrderTotal}`;
  const loadBalanceInfo = async () => {
    if (!balanceEligible) { setBalanceInfo(null); return; }
    try {
      const res = await fetch(`/api/admin-live/order-balance?groupId=${encodeURIComponent(balanceGroupId)}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (json?.ok) {
        setBalanceInfo({
          depositSum: Number(json.depositSum || 0),
          depositCount: Number(json.depositCount || 0),
          lastRefund: json.lastRefund || null,
          multiOrder: json.multiOrder || null,
        });
      } else {
        setBalanceInfo(null);
      }
    } catch { setBalanceInfo(null); /* 보조 표시 — 실패해도 상세는 정상 */ }
  };
  useEffect(() => {
    void loadBalanceInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id, orderForView.paymentStatus, balanceOrderTotal]);

  const handleRefundDiffAsPoints = async (diff: number) => {
    const phone = String(orderForView.phone || "").replace(/[^0-9]/g, "");
    if (!phone) { showAdminToast("전화번호가 없는 주문이라 포인트를 줄 수 없어요.", "error"); return; }
    const nick = String(orderForView.nickname || orderForView.name || "고객").trim();
    const ok = await showAdminConfirm(
      `${nick}님이 ${diff.toLocaleString()}원을 더 냈어요.\n\n이 돈을 포인트 ${diff.toLocaleString()}P로 돌려줄까요?\n(포인트는 다음 주문 때 돈처럼 쓸 수 있어요)`,
      { title: "차액 포인트로 돌려주기", confirmText: "돌려주기" },
    );
    if (!ok || balanceWorking) return;
    setBalanceWorking(true);
    try {
      const res = await fetch("/api/admin-live/customer-points", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          phone,
          action: "grant",
          amount: diff,
          reason: `주문 금액변경 차액 환급 (${orderForView.orderNo || balanceGroupId})`,
          source_key: balanceRefundKey,
          youtube_nickname: orderForView.nickname || "",
          customer_name: orderForView.name || "",
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        showAdminToast("포인트 돌려주기 실패\n\n" + (json?.message || `요청 실패(${res.status})`), "error");
        return;
      }
      showAdminToast(json.duplicate ? "이미 돌려준 건이라 다시 주지 않았어요." : `${nick}님께 ${diff.toLocaleString()}P를 돌려줬어요. 끝!`, "success");
      await loadBalanceInfo();
    } finally { setBalanceWorking(false); }
  };

  const handleRequestShortageDeposit = async (shortage: number) => {
    const phone = String(orderForView.phone || "").replace(/[^0-9]/g, "");
    if (!phone) { showAdminToast("전화번호가 없는 주문이라 쪽지를 보낼 수 없어요.", "error"); return; }
    const nick = String(orderForView.nickname || orderForView.name || "고객").trim();
    const note = buildExtraDepositRequestNote(nick, shortage, order);
    if (!(await showAdminConfirm(`${nick}님께 아래 쪽지를 보낼까요?\n\n${note.message}`, { title: "추가입금 요청 쪽지", confirmText: "보내기" }))) return;
    if (balanceWorking) return;
    setBalanceWorking(true);
    try {
      const res = await fetch("/api/admin-live/customer-note", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ phone, title: note.title, message: note.message }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) { showAdminToast("쪽지 보내기 실패\n\n" + (json?.message || `요청 실패(${res.status})`), "error"); return; }
      showAdminToast(json.duplicate || Number(json.sent) === 0 ? "조금 전에 이미 같은 쪽지를 보냈어요." : `${nick}님께 추가입금 요청 쪽지를 보냈어요.`, "success");
    } finally { setBalanceWorking(false); }
  };

  const customerDeliveryMemoText = getCustomerDeliveryMemo(orderForView);

  const { savingAction, cancelOrder, restoreOrder } = useLiveOrderCancelRestore({
    order: orderForView,
    onAfterStatusChange,
    onClose,
  });

  // 결제수단 전환 — ① dry_run 으로 바뀔 금액을 먼저 계산해 확인창에 보여주고 ② 승인 시 실제 반영.
  //   RPC 한 트랜잭션이라 중간 실패 시 전부 롤백. 상품/수량/배송비/재고/포인트사용액/입금내역은 무변경.
  const handleChangePaymentMethod = async () => {
    if (!canChangePaymentMethod || methodChanging) return;

    const rowIds = items.map((item) => Number(item.id)).filter((id) => Number.isFinite(id) && id > 0);
    const groupId = String((orderForView as any).groupId || "");

    if (rowIds.length === 0 && !groupId) {
      showAdminToast("대상 주문 행을 찾지 못했습니다.", "warning");
      return;
    }

    setMethodChanging(true);
    try {
      const call = async (dryRun: boolean) =>
        (supabase as any).rpc("admin_change_order_payment_method", {
          p_order_group_id: groupId || null,
          p_order_ids: rowIds.length > 0 ? rowIds : null,
          p_target_method: nextPaymentMethod,
          p_dry_run: dryRun,
        });

      const preview = await call(true);
      if (preview.error) {
        showAdminToast("결제수단 변경 불가\n\n" + preview.error.message, "error");
        return;
      }

      const before = Number(preview.data?.before_total || 0);
      const after = Number(preview.data?.after_total || 0);
      const diff = after - before;
      const rate = Number(preview.data?.customer_card_rate || 0);

      const confirmMessage = [
        `결제수단을 '${nextPaymentMethod}'(으)로 바꿀까요?`,
        "",
        `총 결제금액 ${money(before)} → ${money(after)}`,
        diff === 0
          ? "금액 변동 없음"
          : diff > 0
            ? `카드 수수료 +${money(diff)} (현재 설정 요율 ${rate}%)`
            : `카드 수수료 ${money(diff)} 제거`,
        "",
        "상품·수량·배송비·재고·사용포인트·입금내역은 그대로입니다.",
      ].join("\n");

      if (!(await showAdminConfirm(confirmMessage))) return;

      const applied = await call(false);
      if (applied.error) {
        showAdminToast("결제수단 변경 실패\n\n" + applied.error.message, "error");
        return;
      }

      showAdminToast(
        `결제수단을 ${nextPaymentMethod}(으)로 변경했습니다.\n총 결제금액 ${money(Number(applied.data?.after_total || after))}`,
        "success",
      );
      await onAfterStatusChange?.();
    } catch (error: any) {
      showAdminToast("결제수단 변경 오류\n\n" + (error?.message || String(error)), "error");
    } finally {
      setMethodChanging(false);
    }
  };

  const handlePaymentConfirmCancel = async () => {
    if (!canCancelPaymentConfirm || paymentCancelAction) return;

    // [2026-09-08 전수감사] ★ 이 화면의 다른 돈 액션은 전부 확인창을 거치는데 «이것만» 예외였다.
    //   방송 중 실수로 누르면 입금확인이 풀리고 화면까지 새로고침되어, 되돌리려면 입금을 다시 수동 매칭해야 한다.
    //   → 다른 돈 액션과 같은 확인창을 붙인다. (서버 API·입금 로직은 무변경)
    const view = orderForView as any;
    const who = String(view?.nickname || view?.customerName || "이 주문");
    const amountText = Number(view?.totalAmount || 0) > 0
      ? `${Number(view.totalAmount).toLocaleString("ko-KR")}원 `
      : "";
    const ok = await showAdminConfirm(
      [
        `${who}님의 ${amountText}입금확인을 취소할까요?`,
        "",
        "· 이 주문이 「미입금」으로 되돌아갑니다.",
        "· 정산의 「실제로 받은 돈」에서 이 금액이 빠집니다.",
        "· 되돌리려면 입금내역에서 다시 매칭해야 합니다.",
      ].join("\n"),
      { title: "입금확인 취소", confirmText: "입금확인 취소", tone: "danger" },
    );
    if (!ok) return;

    setPaymentCancelAction(true);
    setPaymentCancelError("");

    try {
      const currentOrder = orderForView as any;

      const response = await fetch("/api/admin-v2/payment-confirm-cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderGroupId:
            currentOrder.groupId ||
            currentOrder.orderGroupId ||
            currentOrder.order_group_id ||
            "",
          orderLookupCode:
            currentOrder.orderNumber ||
            currentOrder.orderLookupCode ||
            currentOrder.order_lookup_code ||
            "",
          orderIds: currentOrder.orderIds || currentOrder.order_ids || [],
        }),
      });

      const result = await response.json().catch(() => null);

      if (!response.ok || !result?.ok) {
        setPaymentCancelError(result?.message || "입금확인 취소 실패");
        return;
      }

      window.location.reload();
    } catch (error) {
      setPaymentCancelError(error instanceof Error ? error.message : String(error));
    } finally {
      setPaymentCancelAction(false);
    }
  };

  // 카카오(다음) 주소검색 — order/page.tsx와 동일 방식 재사용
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

  const openAddressSearch = async () => {
    try {
      await loadDaumPostcodeScript();
      if (!(window as any).daum?.Postcode) {
        showAdminToast("주소검색을 불러오지 못했습니다. 직접 입력해주세요.", "warning");
        return;
      }
      new (window as any).daum.Postcode({
        oncomplete: (data: any) => {
          setEditAddress(data.roadAddress || data.jibunAddress || "");
          setEditZipcode(data.zonecode || "");
        },
      }).open();
    } catch {
      showAdminToast("주소검색을 불러오지 못했습니다. 직접 입력해주세요.", "warning");
    }
  };

  // [2026-08-30] 편집을 시작할 때의 번호를 기억한다 — 저장 시 "번호가 바뀌었는지" 판단용.
  const originalPhoneRef = useRef("");

  const startEditCustomer = () => {
    const row = order as any;
    setEditName(clean(row.name) || clean(row.customerName) || clean(row.customer_name));
    // ⚠️ orderForView.nickname 은 «표시용»이라 youtube_nickname 이 비면 이름(customer_name)이 들어온다.
    //    그걸 그대로 프리필하면 «이름»이 자동 입금확인 키로 저장될 수 있다 → DB 원본만 본다.
    const startNick = clean((orderForView as any).youtubeNickname);
    originalNicknameRef.current = startNick;
    setEditNickname(startNick);
    const startPhone = clean(orderForView.phone) || clean(row.phone) || clean(row.customer_phone);
    originalPhoneRef.current = startPhone.replace(/[^0-9]/g, "");
    setEditPhone(startPhone);
    setEditZipcode(clean(row.zipcode) || clean(row.zip_code));
    setEditAddress(clean(row.address) || clean(row.customerAddress) || clean(row.shippingAddress));
    setEditDetailAddress(clean(row.detailAddress) || clean(row.detail_address));
    setEditMemo(clean(row.requestMemo) || clean(row.request_memo) || clean(row.deliveryMemo));
    // 받는분: 저장된 recipient 값 우선, 없으면 주문자 값으로 프리필
    setEditRecipientName(clean(orderForView.recipientName) || clean(row.recipient_name) || clean(row.name) || clean(row.customer_name));
    setEditRecipientPhone(clean(orderForView.recipientPhone) || clean(row.recipient_phone) || clean(orderForView.phone) || clean(row.customer_phone));
    setEditingCustomer(true);
  };

  // 고객/배송 정보 저장: 돈/입금/포인트 컬럼은 건드리지 않고 고객·주소·메모만 orders UPDATE.
  const handleSaveCustomerFields = async () => {
    if (savingCustomer) return;
    const rowIds = items.map((item) => Number(item.id)).filter((id) => Number.isFinite(id) && id > 0);
    if (rowIds.length === 0) {
      showAdminToast("저장할 주문 행을 찾지 못했습니다.", "warning");
      return;
    }
    const phoneDigits = editPhone.replace(/[^0-9]/g, "");

    // [2026-09-20 사장님 요청] 닉네임 수정 — «돈 로직에 닿는» 필드다. 바뀔 때만 확인창.
    //   근거(추정 아님): lib/admin-v2/autoPaymentMatch.ts
    //     22행 isUnpaidBankOrder  → 미입금·무통장 주문만 자동매칭 후보
    //     138행 group.nickname === depositName && group.amount === depositAmount
    //     141행 if (matchedGroups.length !== 1) continue;  → 후보가 2개면 «매칭 안 함»(오매칭 아님)
    //   11행 normalizeText = 공백제거 + 소문자. 그래서 중복검사도 대소문자 무시로 본다.
    //   같이 바뀌는 곳: 로젠 배송엑셀 주소 뒤 /닉네임(lib/admin-v2/rosenExportRules.ts), 이벤트 룰렛 매칭(lib/eventRoulette.ts).
    //   ⚠️ customers(회원정보) 는 건드리지 않는다 — 이 주문 1건만 고치는 게 목적이다.
    const beforeNick = originalNicknameRef.current.trim();
    const nextNick = editNickname.trim();
    const nickChanged = beforeNick !== nextNick;

    if (nickChanged) {
      const norm = (v: string) => v.trim().replace(/\s+/g, "").toLowerCase();
      let dupWarn = "";

      if (nextNick) {
        // 중복검사: 같은 닉네임을 쓰는 «다른» 미입금·무통장 주문이 있으면 자동입금확인이 멈춘다(141행).
        try {
          const { data: dupRows } = await supabase
            .from("orders")
            .select("id, youtube_nickname, payment_method, admin_order_status_v2, order_manage_status, is_deleted")
            .ilike("youtube_nickname", nextNick)
            .neq("is_deleted", true)
            .limit(50);

          const PAID = ["입금확인", "출고대기", "출고완료", "킵", "픽업예정", "주문취소", "환불"];
          const others = (dupRows || []).filter((r: any) => {
            if (rowIds.includes(Number(r.id))) return false;
            if (norm(String(r.youtube_nickname || "")) !== norm(nextNick)) return false;
            const st = String(r.admin_order_status_v2 || r.order_manage_status || "미설정").trim();
            if (PAID.includes(st)) return false;
            const pm = String(r.payment_method || "무통장입금").trim();
            if (pm && pm !== "무통장입금") return false;
            return true;
          });

          if (others.length > 0) {
            dupWarn =
              `\n\n⚠️ 같은 닉네임의 «미입금 무통장 주문»이 ${others.length}건 더 있습니다.\n` +
              "   금액까지 같으면 자동 입금확인이 «멈춥니다»(잘못 매칭되진 않고, 입금매칭에서 손으로 해야 합니다).";
          }
        } catch {
          dupWarn = "\n\n(중복 닉네임 검사는 못 했습니다 — 저장은 됩니다)";
        }
      }

      const emptyWarn = nextNick
        ? ""
        : "\n\n⚠️ 닉네임을 «비우면» 이 주문은 자동 입금확인 대상에서 빠집니다(입금매칭에서 손으로만 가능).";

      const ok = await showAdminConfirm(
        `닉네임을 바꿉니다.\n\n   「${beforeNick || "(없음)"}」 → 「${nextNick || "(비움)"}」\n\n` +
          "⚠️ 닉네임은 «자동 입금확인 키»입니다.\n" +
          "   은행 입금자명과 글자가 똑같아야 자동으로 입금확인됩니다.\n" +
          "   · 로젠 배송엑셀의 주소 뒤 /닉네임 도 같이 바뀝니다.\n" +
          "   · 이벤트 룰렛 당첨자 매칭도 이 닉네임을 씁니다.\n\n" +
          "이 주문만 바뀝니다(회원정보·지난 주문은 그대로)." +
          emptyWarn +
          dupWarn,
        { title: "닉네임 변경 — 입금확인에 영향", confirmText: "바꾸기" },
      );
      if (!ok) return;
    }

    setSavingCustomer(true);
    try {
      // ⚠️ youtube_nickname 은 «닉네임을 실제로 고쳤을 때만» 넣는다.
      //    주소만 고친 저장에서도 매번 덮어쓰면, 화면표시용 닉네임이 자동입금확인 키를 조용히 바꿔버린다.
      const customerPatch: Record<string, unknown> = {
        customer_name: editName.trim(),
        customer_phone: phoneDigits,
        phone: phoneDigits,
        zipcode: editZipcode.trim(),
        address: editAddress.trim(),
        detail_address: editDetailAddress.trim(),
        request_memo: editMemo.trim(),
        // [받는분 수정] 배송/송장 전용 컬럼 — 입금확인·정산·포인트 매칭은 customer_* 기준이라 무관
        recipient_name: editRecipientName.trim(),
        recipient_phone: editRecipientPhone.replace(/[^0-9]/g, ""),
      };
      if (nickChanged) customerPatch.youtube_nickname = nextNick;

      const { error } = await supabase
        .from("orders")
        .update(customerPatch)
        .in("id", rowIds);
      if (error) {
        showAdminToast("고객정보 저장 실패\n\n" + error.message, "error");
        return;
      }
      showAdminToast(nickChanged ? "저장됐습니다. 닉네임도 바뀌었습니다." : "고객/배송 정보가 저장됐습니다.", "success");
      originalNicknameRef.current = nextNick;
      setEditingCustomer(false);

      // [2026-08-30] 번호를 고쳤으면 회원정보까지 그냥 같이 바꾼다.
      //   왜 안 묻나: 사장님 지적 — "손님이 번호가 바껴서 바꾼건데 왜 또 물어보냐".
      //   맞는 말이다. 여기서 번호를 고치는 이유는 그 번호가 틀렸기 때문뿐이다.
      //   예전엔 orders 만 바뀌어서, 손님이 다시 로그인하면 회원정보의 옛 번호가
      //   주문서에 다시 채워졌다(루루짱929·히무0 실제 사례 — 고칠 때마다 원복).
      //   ⚠️ 실패해도 주문 저장은 이미 끝난 상태다. 실패 사실만 정확히 알린다.
      const beforePhone = originalPhoneRef.current;
      if (beforePhone && phoneDigits && beforePhone !== phoneDigits) {
        try {
          const res = await fetch("/api/admin-live/customer-phone-change", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ currentPhone: beforePhone, newPhone: phoneDigits, unifyOrders: true }),
          });
          const j = await res.json().catch(() => ({}));

          if (!res.ok || !j?.ok) {
            showAdminToast(
              "이 주문은 저장됐습니다.\n\n회원정보 번호는 못 바꿨습니다:\n" +
                (j?.message || `요청 실패(${res.status})`) +
                "\n\n그대로 두면 손님이 다시 로그인할 때 옛 번호가 나타납니다.",
              "error",
            );
          } else if (j.ordersUpdated) {
            showAdminToast(`회원정보와 지난 주문 ${j.ordersUpdated}건도 새 번호로 바꿨습니다.`, "success");
          } else {
            showAdminToast("회원정보도 새 번호로 바꿨습니다.", "success");
          }
        } catch (e) {
          showAdminToast(
            "이 주문은 저장됐습니다.\n\n회원정보 번호는 못 바꿨습니다:\n" +
              (e instanceof Error ? e.message : String(e)),
            "error",
          );
        }
        originalPhoneRef.current = phoneDigits;
      }

      // [2026-11-29 사장님 지시] 닉네임을 고쳤으면 회원정보 닉네임도 같이 바꾼다.
      //   예전엔 이 주문서만 바뀌어서, 손님이 다시 들어오거나 다음 주문을 넣으면 회원정보의 옛 닉네임이 도로 실렸다.
      //   회원 정본(customers)만 맞춘다 — 지난 주문들의 닉네임(입금 매칭 키)은 건드리지 않는다(ordersSync:false).
      if (nickChanged && nextNick && phoneDigits) {
        try {
          const res = await fetch("/api/admin-live/customer-update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ phone: phoneDigits, youtube_nickname: nextNick, ordersSync: false }),
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok || !j?.ok) {
            showAdminToast(
              "이 주문서 닉네임은 바뀌었습니다.\n\n회원정보 닉네임은 못 바꿨습니다:\n" +
                (j?.message || `요청 실패(${res.status})`) +
                "\n\n고객 › 회원 상세에서 닉네임을 한 번 더 고쳐 주세요.",
              "error",
            );
          }
        } catch (e) {
          showAdminToast("회원정보 닉네임은 못 바꿨습니다:\n" + (e instanceof Error ? e.message : String(e)), "error");
        }
      }

      await onAfterStatusChange?.();
    } finally {
      setSavingCustomer(false);
    }
  };

  // 반품/교환 기록 저장: return_* 컬럼만 update (주문상태/입금/정산/재고/포인트 로직 완전 무관·기록 전용)
  // [2026-08-13 사장님 지시] 진입 버튼 = [반품(환불)] [반품(교환)] 두 개만 상시 노출.
  //   버튼이 곧 유형 선택이므로 편집기 안의 유형 버튼은 없앴고, 접수하면 고객이슈 자동 등록(별도 등록 버튼 삭제).
  // 「환불·교환 등록」 열기 — 이 주문 적립 포인트(안내 문구용)를 읽어온 뒤 모달을 연다(읽기 전용·계산 무관).
  const openIssueRegister = async () => {
    // [⑬d] 처리창은 주문번호로 order-lines 를 불러오므로 주문번호 없으면 등록 불가.
    if (!String((order as LiveOrder).orderNo || (order as Record<string, unknown>).order_lookup_code || "").trim()) {
      showAdminToast("주문번호를 찾지 못해 고객이슈를 등록할 수 없어요.", "error");
      return;
    }
    // [⑯ C4] 이미 미해결 고객이슈가 있으면 기존 이슈를 열지 물어본다(중복 등록 방지).
    if (issueLatest?.task && !issueLatest.isResolved) {
      const openExisting = await showAdminConfirm("이미 등록된 고객이슈가 있어요.\n기존 이슈를 열까요?", { title: "고객이슈", confirmText: "기존 이슈 열기", cancelText: "새로 등록" });
      if (openExisting) { void openExistingIssue(issueLatest.task as Record<string, unknown>); return; }
    }
    const rowIds = items.map((item) => Number(item.id)).filter((id) => Number.isFinite(id) && id > 0);
    let earned = 0;
    if (rowIds.length > 0) {
      const { data } = await supabase.from("orders").select("point_earned_amount").in("id", rowIds);
      earned = (data || []).reduce((s, r) => s + (Number((r as { point_earned_amount?: number }).point_earned_amount) || 0), 0);
    }
    setIssueEarnedPoints(earned);
    setIssueRegisterOpen(true);
  };

  // [⑬] 처리창 초안 모드 제출 → 기존 order-return 등록 그대로 호출(환불이면 서버가 포인트 회수 — 회수 규칙 불변).
  //   생성된 taskId 를 돌려주면 처리창이 그 taskId 로 refund-ledger 를 이어서 저장한다.
  const createIssueFromOrder = async (
    data: { issueType: "refund" | "exchange" | "ship" | "etc"; memo: string; selectedRowIds: number[]; rowQty?: Record<string, number> },
  ): Promise<{ taskId: string } | null> => {
    if (returnSaving) return null;
    const refRowId = Number(items[0]?.id);
    const rowIds = data.selectedRowIds.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0);
    if (!Number.isFinite(refRowId) || refRowId <= 0) {
      showAdminToast("기준 주문 행을 찾지 못했습니다.", "warning");
      return null;
    }
    if (data.issueType !== "etc" && data.issueType !== "ship" && rowIds.length === 0) { // [⑯] 기타·출고는 0개 허용(출고는 처리창에서 따로 검사)
      showAdminToast("대상 상품을 1개 이상 선택해주세요.", "warning");
      return null;
    }
    setReturnSaving(true);
    try {
      const res = await fetch("/api/admin-live/order-return", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ mode: data.issueType, refRowId, rowIds, detail: data.memo.trim(), rowQty: data.rowQty || {} }),
      }).then((r) => r.json()).catch(() => null);

      if (!res?.ok) {
        showAdminToast("반품/교환 접수 실패\n\n" + (res?.message || "알 수 없는 오류"), "error");
        return null;
      }

      if (!res.issueRegistered || !String(res.taskId || "").trim()) {
        showAdminToast(res.message || "고객이슈 등록 결과를 확인하지 못했습니다. 기록을 확인해 주세요.", "error");
        return null;
      }

      // [B3] 토스트는 화면 라벨(환불/교환/기타)로 — res.modeLabel(반품…) 대신.
      const modeLabel = data.issueType === "refund" ? "환불" : data.issueType === "exchange" ? "교환" : data.issueType === "ship" ? "출고" : "기타";
      const lines = [`${modeLabel} 이슈 등록 완료`];
      if (res.issueRegistered) lines.push("고객이슈 자동 등록됨");
      if (Number(res.reclaimed) > 0) {
        const after = Number(res.balanceAfter);
        lines.push(
          `적립 포인트 ${Number(res.reclaimed).toLocaleString("ko-KR")}원 회수` +
            (Number.isFinite(after) ? ` → 잔액 ${after.toLocaleString("ko-KR")}원${after < 0 ? " (마이너스)" : ""}` : "")
        );
      } else if (res.reclaimNote) {
        lines.push(String(res.reclaimNote));
      }
      if (res.partial && res.message) lines.push(String(res.message));
      showAdminToast(lines.join("\n"), res.partial ? "warning" : "success");
      return { taskId: String(res.taskId || "") };
    } finally {
      setReturnSaving(false);
    }
  };

  // [⑯ C] 이미 등록된 고객이슈를 «처리창»으로 연다 — 그 주문의 대표 refund-ledger 를 불러오고(없으면 task 로 합성) 창을 띄운다.
  const synthIssueItem = (task: Record<string, unknown>, orderCode: string): LedgerDetail => ({
    id: "", created_at: "", admin_task_id: String(task.id ?? ""),
    kind: String(task.task_type) === "exchange" ? "교환" : "반품",
    stage: "접수", method: "없음", amount_base: 0, amount_final: 0, adjustments: [],
    product_snapshot: (task.raw_payload && typeof task.raw_payload === "object" ? (task.raw_payload as { items?: unknown }).items : []) as LedgerDetail["product_snapshot"],
    nickname: clean((orderForView as any).youtubeNickname) || clean(orderForView.nickname),
    customer_name: clean(orderForView.name), customer_phone: clean(orderForView.phone),
    order_lookup_code: orderCode, reason: splitIssueBody(String(task.body ?? "")).memo,
  } as LedgerDetail);
  // [2026-12-13 실화면] 열 때 환불 기록을 두 번 읽어 2~3초 걸림 → 그동안 「여는 중…」(두 번 누름 방지)
  const [openingIssueId, setOpeningIssueId] = useState("");
  const openExistingIssue = async (task: Record<string, unknown>) => {
    if (openingIssueId) return;
    setOpeningIssueId(String(task.id ?? "x"));
    try {
    const orderCode = String((order as LiveOrder).orderNo || (order as Record<string, unknown>).order_lookup_code || "").trim();
    let item = synthIssueItem(task, orderCode);
    try {
      const fr = await fetch(`/api/admin-live/refund-ledger?orderCodes=${encodeURIComponent(orderCode)}`, { cache: "no-store" });
      const fp = await fr.json().catch(() => null);
      const primary = fp?.ok && Array.isArray(fp.items) ? pickPrimaryLedger(fp.items) : null;
      if (primary?.id) {
        const dr = await fetch(`/api/admin-live/refund-ledger?id=${encodeURIComponent(String(primary.id))}`, { cache: "no-store" });
        const dp = await dr.json().catch(() => null);
        if (dp?.ok && dp.item) item = dp.item as LedgerDetail;
      }
    } catch { /* 조회 실패 시 task 합성본으로 */ }
    setIssueProcessTask(task);
    setIssueProcessItem(item);
    } finally { setOpeningIssueId(""); }
  };

  // 기록 지우기 — return_* 컬럼 null(기존) + [2026-10-22 사장님] 이 주문의 고객이슈 카드도 「삭제함」으로(되살릴 수 있음).
  //   포인트는 건드리지 않는다(포인트 되돌림은 「반품 취소」만).
  const handleClearReturn = async () => {
    if (returnSaving) return;
    const latestTaskId = String((issueLatest?.task as Record<string, unknown> | null)?.id ?? "").trim();
    if (!(await showAdminConfirm("이 고객이슈를 삭제할까요?\n\n고객이슈 탭 「삭제함」으로 옮겨져요(되살릴 수 있어요).\n회수한 포인트는 그대로예요.", { title: "이슈 삭제", confirmText: "삭제", cancelText: "그만두기", tone: "warning" }))) return;
    const rowIds = items.map((item) => Number(item.id)).filter((id) => Number.isFinite(id) && id > 0);
    if (rowIds.length === 0 && !latestTaskId) return;
    setReturnSaving(true);
    try {
      if (rowIds.length > 0) {
        const { error } = await supabase
          .from("orders")
          .update({ return_status: null, return_reason: null, return_amount: null, return_updated_at: null })
          .in("id", rowIds);
        if (error) {
          showAdminToast("이슈 삭제 실패\n\n" + error.message, "error");
          return;
        }
      }
      let issueNote = "";
      if (latestTaskId) {
        try {
          const res = await fetch("/api/admin-v2/admin-tasks", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: latestTaskId, action: "hide", resolved_note: "주문상세 기록 지우기" }) });
          const payload = await res.json().catch(() => null);
          issueNote = res.ok && payload?.ok ? " 고객이슈도 삭제함으로 옮겼어요." : " (고객이슈 카드는 못 옮겼어요 — 고객이슈 탭에서 삭제해 주세요)";
          if (res.ok && payload?.ok) window.dispatchEvent(new Event("ruru-admin-task-updated"));
        } catch { issueNote = " (고객이슈 카드는 못 옮겼어요 — 고객이슈 탭에서 삭제해 주세요)"; }
      }
      showAdminToast("이슈를 삭제했어요." + issueNote, "success");
      setFindTaskTick((v) => v + 1);
      await onAfterStatusChange?.();
    } finally {
      setReturnSaving(false);
    }
  };

  // [2026-09-27 사장님 확정] 반품을 «없던 일로» 되돌리기(포인트 반환) — 여기서만. 기존 order-return/undo 그대로 호출.
  //   고객이슈 「삭제」는 포인트를 절대 안 건드린다(카드만 지움). 되돌림은 이 「반품 취소」 링크에서만.
  const handleUndoReturn = async () => {
    if (returnSaving) return;
    const oo = order as Record<string, unknown>;
    // [A] LiveOrder 필드는 orderNo(어댑터 330행) — 옛 키(orderNumber/order_lookup_code)는 존재하지 않아 반품 취소가 항상 실패했음.
    const orderCode = String((order as LiveOrder).orderNo || (order as Record<string, unknown>).order_lookup_code || "").trim();
    if (!orderCode) { showAdminToast("주문번호를 찾지 못해 반품을 취소할 수 없어요.", "error"); return; }
    setReturnSaving(true);
    try {
      // 1) 이 주문의 활성 반품(order_return_flow) 이슈 찾기
      const fr = await fetch(`/api/admin-live/order-return/find-task?orderCode=${encodeURIComponent(orderCode)}`, { cache: "no-store" });
      const fp = await fr.json().catch(() => null);
      const taskId = fp?.ok ? String(fp.taskId || "") : "";
      if (!taskId) { showAdminToast("되돌릴 반품 고객이슈를 찾지 못했어요(이미 취소·해결됐을 수 있어요).", "warning"); return; }
      // 2) preview 로 돌려줄 포인트 확인(아무것도 안 바뀜)
      const pv = await fetch("/api/admin-live/order-return/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId, preview: true }) });
      const pvp = await pv.json().catch(() => null);
      if (!pv.ok || !pvp?.ok) { showAdminToast("등록 취소 실패: " + (pvp?.message || `오류 ${pv.status}`), "error"); return; }
      const refund = Number(pvp.willRefund || 0);
      const ok = await showAdminConfirm(
        `이 주문의 반품을 없던 일로 되돌릴까요?` + (refund > 0 ? `\n회수했던 포인트 ${refund.toLocaleString("ko-KR")}원이 손님께 돌아갑니다.` : `\n(돌려줄 포인트는 없어요.)`),
        { title: "등록 취소", confirmText: "등록 취소", cancelText: "그만두기", tone: "warning" },
      );
      if (!ok) return;
      // 3) 실제 되돌림(포인트 반환 + 반품기록 정리 + 이슈 삭제함 이동) — 기존 함수 그대로
      const res = await fetch("/api/admin-live/order-return/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId }) });
      const rp = await res.json().catch(() => null);
      if (!res.ok || !rp?.ok) { showAdminToast("등록 취소 실패: " + (rp?.message || `오류 ${res.status}`), "error"); return; }
      showAdminToast(String(rp.message || "반품을 취소했습니다."), "success");
      window.dispatchEvent(new Event("ruru-admin-task-updated"));
      await onAfterStatusChange?.();
    } catch (e) {
      showAdminToast("등록 취소 실패: " + (e instanceof Error ? e.message : "네트워크 오류"), "error");
    } finally {
      setReturnSaving(false);
    }
  };

  // [고객용 복사 · 2026-07-22 사장님 지시] 배송정보+주문내역+금액을 고객에게 붙여넣기 좋은 텍스트로 클립보드 복사.
  //   읽기 전용(어떤 데이터도 변경 없음). 금액 표기는 이 서랍 화면의 계산값(상품금액/배송비/카드추가금/포인트) 그대로.
  // [2026-08-31 사장님 요청] 주문 상세 안 결제알림 — 결제수단·입금상태별 쪽지 발송 (기존 쪽지 API 재사용, 데이터 무접촉)
  const [payRequestSending, setPayRequestSending] = useState(false);
  const sendPaymentRequest = async () => {
    const note = buildPaymentRequestNote(orderForView);
    if (!note) { showAdminToast("이미 결제·입금확인이 끝난 주문이에요 — 결제요청이 필요 없습니다."); return; }
    const phone = String(orderForView.phone || "").replace(/[^0-9]/g, "");
    if (!phone) { showAdminToast("전화번호가 없는 주문이라 쪽지를 보낼 수 없어요.", "error"); return; }
    if (!(await showAdminConfirm(`${orderForView.nickname || orderForView.name}님께 아래 쪽지를 보낼까요?\n\n${note.message}`, { title: "결제요청 쪽지", confirmText: "보내기" }))) return;
    if (payRequestSending) return;
    setPayRequestSending(true);
    try {
      const res = await fetch("/api/admin-live/customer-note", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ phone, title: note.title, message: note.message, kakao: buildPaymentRequestKakao(orderForView) ?? undefined }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) { showAdminToast("결제요청 쪽지 실패\n\n" + (json?.message || `요청 실패(${res.status})`), "error"); return; }
      showAdminToast(json.duplicate || Number(json.sent) === 0 ? "조금 전에 이미 같은 쪽지를 보냈어요." : paymentRequestToast(orderForView.nickname || orderForView.name, json.kakao), "success");
    } finally { setPayRequestSending(false); }
  };

  const copyCustomerOrderSummary = async () => {
    // [2026-08-31] 텍스트 생성은 liveOrderCustomerCopy.ts 로 분리 — 주문서 목록의 「주문서 복사」와 같은 형식.
    //   금액·문구 기준을 바꿀 땐 그 파일 한 곳만 고치면 두 버튼이 함께 바뀐다.
    const text = buildCustomerOrderCopyText(orderForView, order);
    try {
      await navigator.clipboard.writeText(text);
      showAdminToast("고객용 주문내역이 복사됐어요. 카톡 등에 그대로 붙여넣으세요.", "success");
    } catch {
      // 클립보드 권한 실패 시 폴백(구형 방식)
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
        showAdminToast("고객용 주문내역이 복사됐어요. 카톡 등에 그대로 붙여넣으세요.", "success");
      } catch {
        showAdminToast("복사에 실패했습니다. 다시 시도해주세요.", "error");
      }
    }
  };

  // 입금대기 → 수동 입금확인: 기존 입금확인 로직(/api/admin-v2/manual-payment-confirm-without-deposit) 재사용. 새 로직 없음.
  const handleManualConfirm = async () => {
    if (manualConfirmAction) return;

    const ok = await showAdminConfirm(
      [
        "이 주문을 수동 입금확인 처리할까요?",
        "",
        "통장 입금내역 없이 관리자가 직접 입금확인합니다.",
        "실제 입금이 확인된 경우에만 진행하세요.",
      ].join("\n"),
    );
    if (!ok) return;

    setManualConfirmAction(true);
    try {
      const currentOrder = orderForView as any;
      const orderIds =
        currentOrder.orderIds ||
        currentOrder.order_ids ||
        items.map((item) => item.id).filter(Boolean);
      const response = await fetch("/api/admin-v2/manual-payment-confirm-without-deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderGroupId:
            currentOrder.groupId ||
            currentOrder.orderGroupId ||
            currentOrder.order_group_id ||
            "",
          orderIds,
          expectedAmount: finalPaymentAmount || totalAmount,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) {
        showAdminToast("수동 입금확인 실패\n\n" + (result?.message || ""), "error");
        return;
      }
      showAdminToast("수동 입금확인 처리됐습니다.", "success");
      await onAfterStatusChange?.();
      // [2026-10-21 사장님 요청] 처리 후에도 주문상세 창을 닫지 않는다(바뀐 상태를 바로 확인)
    } finally {
      setManualConfirmAction(false);
    }
  };

  const handleCardPaymentStatusChange = async (
    nextStatus: "카드결제완료" | "주문확인전",
    action: "card-paid" | "card-unpaid"
  ) => {
    if (!isCardOrder) {
      showAdminToast("카드결제 주문에서만 처리할 수 있습니다.", "warning");
      return;
    }

    const rowIds = items
      .map((item) => Number(item.id))
      .filter((id) => Number.isFinite(id));

    if (rowIds.length === 0) {
      showAdminToast("상태 변경할 주문 ID가 없습니다.", "warning");
      return;
    }

    const confirmMessage =
      nextStatus === "카드결제완료"
        ? [
            "카드결제완료 처리할까요?",
            "",
            "실제 카드결제가 확인된 경우에만 진행하세요.",
            "주문상태만 카드결제완료로 변경합니다.",
          ].join("\n")
        : [
            "카드결제완료 상태를 카드미결제로 되돌릴까요?",
            "",
            "주문상태는 주문확인전으로 돌아갑니다.",
            "결제방식은 카드결제로 유지됩니다.",
            "금액/상품/배송/송장/자동입금 로직은 변경하지 않습니다.",
          ].join("\n");

    if (!(await showAdminConfirm(confirmMessage))) return;

    setCardStatusAction(action);

    try {
      const { error } = await supabase
        .from("orders")
        .update(cardPaymentStatusPatch(nextStatus))
        .in("id", rowIds);

      if (error) {
        showAdminToast("카드결제 상태 변경 실패\n\n" + error.message, "error");
        return;
      }

      showAdminToast(nextStatus === "카드결제완료" ? "카드결제완료 처리됐습니다." : "카드미결제로 되돌렸습니다.", "success");

      await onAfterStatusChange?.();
      // [2026-10-21 사장님 요청] 처리 후에도 주문상세 창을 닫지 않는다
    } finally {
      setCardStatusAction("");
    }
  };


  return (
    <aside className="flex h-full min-h-0 w-full flex-col bg-surface">
      {/* [2026-08-31] 상품 사진 크게 보기 — 아무 데나 누르면 닫힘 */}
      {imagePreviewUrl ? (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4" onClick={() => setImagePreviewUrl("")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imagePreviewUrl} alt="상품 사진 크게 보기" className="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl" />
          <button type="button" onClick={() => setImagePreviewUrl("")} className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-sm font-bold text-ink">✕ 닫기</button>
        </div>
      ) : null}

      {/* [2026-10-21 주문상세 단순화] 창 제목·닫기는 바깥 「주문상세」 창 머리 하나만 — 안쪽 중복 머리 삭제.
          맨 위 = 주문번호·날짜 + 입금상태 + 총 결제금액 + 「고객용 복사」「쪽지」. 핸들러는 그대로. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <section className="pb-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 text-[12px] leading-4 text-ink-mute">
              {order.orderNo || "주문번호 없음"} · {formatFullDateTime(order.createdAt, orderForView.submittedAt)}
            </div>
          </div>
          {/* [2026-11-26 VER3 시안 AdminOrderDetail] 머리: 닉네임 22·이름·상태·총액 22 (표시만) */}
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <b className="max-w-full truncate text-[22px] font-bold text-ink">{clean((orderForView as any).nickname) || order.name || "-"}</b>
            {order.name && clean((orderForView as any).nickname) && order.name !== clean((orderForView as any).nickname) ? <span className="text-[14px] text-ink-mute">{order.name}</span> : null}
            <span className={`rounded-lg px-2 py-1 text-[12px] font-semibold ${getPaymentStatusClass(orderForView)}`}>
              {getPaymentStatusLabel(orderForView)}{orderForView.paidAt ? ` ${orderForView.paidAt}` : ""}
            </span>
            <span className="ml-auto text-[22px] font-bold tabular-nums text-ink">{money(pointUsedAmount > 0 ? finalPaymentAmount : cardPaymentExpectedTotal)}</span>
          </div>
        </section>
        {/* [2026-12-08 08:44 사장님] 위 메모 상자 없앰 → 「주문 상품」 목록의 「+ 메모」(이 주문서에만·송장 상품목록에 같이 출력) */}


        {paymentCancelError ? (
          <div className="mt-2 rounded-xl border border-danger-tx bg-danger-bg px-3 py-2 text-[11px] font-bold leading-4 text-danger-tx">
            입금확인 취소 오류: {paymentCancelError}
          </div>
        ) : null}

        {/* [2026-10-21] 지금 할 일(입금확인·카드결제완료·입금매칭·복구) 버튼을 맨 위로 — 조건·핸들러 그대로 */}
        {/* 액션 버튼 (목업 B action-btns: 수동입금확인 green / 입금매칭 rose / 취소 red) — 기존 조건/핸들러 그대로 */}
        <div className="grid grid-cols-1 gap-2 empty:hidden">
          {canChangePaymentMethod ? (
            <button
              type="button"
              onClick={handleChangePaymentMethod}
              disabled={methodChanging}
              className="h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50"
            >
              {methodChanging ? "계산 중…" : `${nextPaymentMethod}${nextPaymentMethod === "카드결제" ? "로" : "으로"} 변경`}
            </button>
          ) : null}

          {/* [E2] 「입금확인 취소」는 화면 맨 아래 「⚠ 위험 작업」 접힘으로 이동. */}

          {showCardStatusActions ? (
            <>
              {isCardUnpaid ? (
                <button
                  type="button"
                  onClick={() => handleCardPaymentStatusChange("카드결제완료", "card-paid")}
                  disabled={Boolean(cardStatusAction)}
                  className="h-10 w-full rounded-lg bg-ink text-[14px] font-bold text-white disabled:bg-surface-3 disabled:text-ink-mute"
                >
                  {cardStatusAction === "card-paid" ? "처리중..." : "카드결제완료 처리"}
                </button>
              ) : null}

              {isCardPaid ? (
                <>
                  {/* [E1] 「카드결제완료 주문입니다…」 안내 문단 삭제 — 버튼 이름이 곧 설명. */}
                  <button
                    type="button"
                    onClick={() => handleCardPaymentStatusChange("주문확인전", "card-unpaid")}
                    disabled={Boolean(cardStatusAction)}
                    className="h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50"
                  >
                    {cardStatusAction === "card-unpaid" ? "처리중..." : "카드미결제로 되돌리기"}
                  </button>
                </>
              ) : null}

              {/* [2026-11-01] 상품 하나 취소 → 페이스터 전체 취소 → 남은 상품만 다시 결제 */}
              {items.length > 1 && onOpenCardPay ? (
                <button
                  type="button"
                  onClick={() => setRepayOpen(true)}
                  disabled={Boolean(cardStatusAction)}
                  className="h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50"
                >
                  일부 취소 · 카드 다시 결제
                </button>
              ) : null}
            </>
          ) : null}

          {!isCanceled && orderForView.paymentStatus === "unpaid" ? (
            <button
              type="button"
              onClick={handleManualConfirm}
              disabled={manualConfirmAction}
              className="h-10 w-full rounded-lg bg-ink text-[14px] font-bold text-white disabled:bg-surface-3 disabled:text-ink-mute"
            >
              {manualConfirmAction ? "처리중..." : "수동 입금확인"}
            </button>
          ) : null}

          {!isCanceled && orderForView.paymentStatus === "manual_match_needed" && onOpenManualMatch ? (
            <button
              type="button"
              onClick={() => onOpenManualMatch(order)}
              className="h-10 w-full rounded-lg bg-ink text-[14px] font-bold text-white disabled:bg-surface-3 disabled:text-ink-mute"
            >
              입금매칭에서 찾기
            </button>
          ) : null}

          {/* [2026-12-13] 취소 주문서도 입금매칭 열기(찾아보기만 — 확인 버튼은 패널에서 잠김) */}
          {isCanceled && !isCardOrder && onOpenManualMatch ? (
            <button
              type="button"
              onClick={() => onOpenManualMatch(order)}
              className="h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-ink hover:bg-surface-2"
            >
              입금매칭에서 찾기
            </button>
          ) : null}

          {isCanceled ? (
            <>
              <button
                type="button"
                onClick={restoreOrder}
                disabled={Boolean(savingAction)}
                className="h-10 w-full rounded-lg bg-ink text-[14px] font-bold text-white disabled:bg-surface-3 disabled:text-ink-mute"
              >
                {savingAction === "restore" ? "처리중..." : "주문서복구"}
              </button>

              {canCancelPaymentConfirm && !isCardOrder ? (
                <>
                  <div className="text-[12px] leading-4 text-warn-tx">취소된 주문인데 입금확인 기록이 남아 있어요. 정산에서 빼려면 아래 버튼.</div>
                  <button
                    type="button"
                    onClick={handlePaymentConfirmCancel}
                    disabled={paymentCancelAction}
                    className="h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-warn-tx hover:bg-surface-2 disabled:opacity-50"
                  >
                    {paymentCancelAction ? "처리중..." : "취소주문 입금기록 정리"}
                  </button>
                </>
              ) : null}
            </>
          ) : null /* [E2] 「주문서 자체 취소」는 화면 맨 아래 「⚠ 위험 작업」 접힘으로 이동. */}
        </div>

        {/* [2026-08-31 사장님 요청] 💰 돈 계산기 — 입금액 vs 주문금액 자동 비교, 버튼 한 번 처리 */}
        {/* [2026-10-21] 여러 주문을 합친 입금에 묶인 주문 — 이 주문만으로 차액 계산하면 틀리므로 계산기 대신 안내만(버튼 없음) */}
        {balanceEligible && balanceInfo?.multiOrder ? (
          <div className="mt-2 rounded-lg bg-surface-2 px-3 py-2 text-[13px] leading-5 text-ink-soft">
            주문 {balanceInfo.multiOrder.orderCount}건을 합친 입금 {money(balanceInfo.multiOrder.depositSum)}으로 함께 입금확인한 주문이에요.
            <div className="text-[12px] text-ink-mute">입금확인 취소하면 묶인 주문이 함께 취소돼요.</div>
          </div>
        ) : null}
        {balanceEligible && balanceInfo && balanceInfo.depositCount > 0 ? (() => {
          const diff = balanceInfo.depositSum - balanceOrderTotal;
          const refundDone = !!balanceInfo.lastRefund && balanceInfo.lastRefund.sourceKey === balanceRefundKey;
          if (diff === 0) {
            return (
              <div className="mt-2 rounded-lg bg-ok-bg px-3 py-2 text-[13px] font-semibold leading-5 text-ok-tx">
                받은 돈 {money(balanceInfo.depositSum)} = 주문 금액 {money(balanceOrderTotal)} — 딱 맞아요.
                {balanceInfo.depositCount > 1 ? <div className="mt-1"><ExtraDepositLinker groupId={balanceGroupId} nickname={String(orderForView.nickname || "")} mode="extras" onChanged={loadBalanceInfo} /></div> : null}
              </div>
            );
          }
          if (diff > 0) {
            return (
              <div className="mt-2 space-y-2 rounded-lg bg-warn-bg px-3 py-2.5 leading-5">
                <div className="text-[13px] font-bold text-warn-tx">손님이 {money(diff)} 더 냈어요.</div>
                {balanceInfo.depositCount > 1 ? <ExtraDepositLinker groupId={balanceGroupId} nickname={String(orderForView.nickname || "")} mode="extras" onChanged={loadBalanceInfo} /> : null}
                <div className="text-[12px] font-bold text-warn-tx">받은 돈 {money(balanceInfo.depositSum)} − 주문 금액 {money(balanceOrderTotal)} = {money(diff)}</div>
                {refundDone && balanceInfo.lastRefund ? (
                  <div className="rounded-lg bg-ok-bg px-2.5 py-1.5 text-[12px] font-bold text-ok-tx">이미 {money(balanceInfo.lastRefund.amount)}을 포인트로 돌려줬어요.</div>
                ) : (
                  <>
                    <button type="button" disabled={balanceWorking} onClick={() => void handleRefundDiffAsPoints(diff)} className="h-10 w-full rounded-lg bg-ink text-[14px] font-bold text-white disabled:bg-surface-3 disabled:text-ink-mute">
                      {balanceWorking ? "처리 중…" : `${money(diff)} 포인트로 돌려주기`}
                    </button>
                    {balanceInfo.lastRefund ? (
                      <div className="text-[12px] font-bold text-warn-tx">참고: 전에 이 주문으로 {money(balanceInfo.lastRefund.amount)}을 돌려준 기록이 있어요. 그 뒤 금액이 또 바뀐 경우에만 다시 누르세요.</div>
                    ) : null}
                    <div className="text-[12px] font-bold text-warn-tx">계좌로 돌려주실 땐 이 버튼 대신 아래 「고객이슈」 › 「+ 등록」에서 환불로 등록하세요.</div>
                  </>
                )}
              </div>
            );
          }
          return (
            <div className="mt-2 space-y-2 rounded-lg bg-danger-bg px-3 py-2.5 leading-5">
              <div className="text-[13px] font-bold text-danger-tx">받은 돈이 {money(-diff)} 부족해요.</div>
              <div className="text-[12px] font-bold text-danger-tx">주문 금액 {money(balanceOrderTotal)} − 받은 돈 {money(balanceInfo.depositSum)} = {money(-diff)}</div>
              <button type="button" disabled={balanceWorking} onClick={() => void handleRequestShortageDeposit(-diff)} className="h-10 w-full rounded-lg bg-ink text-[14px] font-bold text-white disabled:bg-surface-3 disabled:text-ink-mute">
                {balanceWorking ? "처리 중…" : `${money(-diff)} 더 입금해달라고 쪽지 보내기`}
              </button>
              {/* [2026-11-15] 차액이 들어오면 입금확인 취소 없이 이 주문에 붙이기 */}
              <ExtraDepositLinker groupId={balanceGroupId} nickname={String(orderForView.nickname || orderForView.name || "고객")} mode="short" onChanged={loadBalanceInfo} />
            </div>
          );
        })() : null}

        {/* [2026-10-21] 손님 — 주소·연락처·받는 분·배송메모를 한 곳에 */}
        <div className="mt-4 border-t border-line pt-3">
        {/* 배송주소 rose박스 + 고객정보 편집(기존 핸들러 유지) */}
        <section className="mb-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-ink-mute">손님</h3>
            {!isCanceled ? (
              editingCustomer ? (
                <button type="button" onClick={() => setEditingCustomer(false)} className="h-8 rounded-lg border border-line bg-surface px-3 text-[12px] font-semibold text-ink hover:bg-surface-2">취소</button>
              ) : (
                <button type="button" onClick={startEditCustomer} className="h-8 rounded-lg border border-line bg-surface px-3 text-[12px] font-semibold text-ink hover:bg-surface-2">수정</button>
              )
            ) : null}
          </div>

          {editingCustomer ? (
            <div className="grid gap-2">
              {/* [2026-09-20 사장님 요청] 닉네임 수정 — 자동 입금확인 키라서 제일 위 + 경고줄을 붙인다. */}
              <label className="grid gap-1 text-[12px] font-semibold text-ink-mute">닉네임 (유튜브)
                <input value={editNickname} onChange={(e) => setEditNickname(e.target.value)} placeholder="은행 입금자명과 똑같이" className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
                <span className="text-[12px] font-bold leading-4 text-warn-tx">입금자명과 글자가 같아야 자동 입금확인됩니다</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-[12px] font-semibold text-ink-mute">이름
                  <input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
                </label>
                <label className="grid gap-1 text-[12px] font-semibold text-ink-mute">전화
                  <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} inputMode="numeric" className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-[12px] font-semibold text-ink-mute">받는분 이름
                  <input value={editRecipientName} onChange={(e) => setEditRecipientName(e.target.value)} className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
                </label>
                <label className="grid gap-1 text-[12px] font-semibold text-ink-mute">받는분 연락처
                  <input value={editRecipientPhone} onChange={(e) => setEditRecipientPhone(e.target.value)} inputMode="numeric" className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
                </label>
              </div>
              <button type="button" onClick={() => { setEditRecipientName(editName.trim()); setEditRecipientPhone(editPhone.replace(/[^0-9]/g, "")); }} className="h-8 w-full rounded-lg border border-dashed border-line bg-surface text-[12px] font-bold text-ink-soft hover:bg-surface-2">
                받는분을 주문자와 동일하게
              </button>
              <div className="grid gap-1 text-[12px] font-semibold text-ink-mute">우편번호 · 주소
                <div className="flex gap-2">
                  <input value={editZipcode} onChange={(e) => setEditZipcode(e.target.value)} placeholder="우편번호" className="h-9 w-[96px] rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
                  <button type="button" onClick={openAddressSearch} className="h-9 shrink-0 rounded-lg border border-line bg-surface px-3 text-[12px] font-semibold text-ink hover:bg-surface-2">주소검색</button>
                </div>
                <input value={editAddress} onChange={(e) => setEditAddress(e.target.value)} placeholder="기본주소" className="mt-1 h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
                <input value={editDetailAddress} onChange={(e) => setEditDetailAddress(e.target.value)} placeholder="상세주소" className="mt-1 h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
              </div>
              <label className="grid gap-1 text-[12px] font-semibold text-ink-mute">배송메모
                <input value={editMemo} onChange={(e) => setEditMemo(e.target.value)} placeholder="배송 요청사항" className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-bold text-ink outline-none focus:border-ink" />
              </label>
              <button type="button" onClick={handleSaveCustomerFields} disabled={savingCustomer} className="mt-1 h-10 w-full rounded-lg bg-ink text-[14px] font-bold text-white disabled:bg-surface-3">
                {savingCustomer ? "저장중..." : "저장"}
              </button>
              <div className="text-[12px] leading-4 text-ink-mute">상품·금액은 아래 상품에서 바꿔요.</div>
            </div>
          ) : (
            <div className="whitespace-pre-wrap break-keep rounded-lg bg-surface-2 px-3 py-2 text-[14px] leading-5 text-ink">
              {customerAddressText || "주소 정보 없음"}
            </div>
          )}
        </section>
        {/* 고객정보 그리드 (목업 B: 닉네임/이름/연락처/결제방법) */}
        <div className="mb-3 grid grid-cols-2 gap-x-3 gap-y-2.5 px-1">
          {/* [2026-09-20] 닉네임 «원본»을 보여준다.
              예전엔 표시용 nickname(비면 이름으로 대체)을 그대로 띄워서,
              youtube_nickname 이 «실제로 비어 있는» 주문도 이름이 닉네임인 것처럼 보였다.
              그 주문은 자동 입금확인 후보에서 빠지므로(autoPaymentMatch 119행 group.nickname 필요)
              사장님이 그 사실을 화면에서 바로 알아야 한다 — 「매칭필요」의 흔한 원인. */}
          <Info label="닉네임" value={clean((orderForView as any).youtubeNickname) || "(없음 · 자동 입금확인 안 됨)"} strong />
          <Info label="이름(주문자)" value={order.name || "-"} />
          <Info label="연락처(주문자)" value={orderForView.phone || "-"} tel />
          <Info label="결제방법" value={orderForView.paymentMethod || "-"} />
          {/* [E4] 받는 분이 주문자와 같으면 두 칸 대신 한 칸으로. */}
          {(() => {
            const rName = clean((order as Record<string, unknown>).recipientName);
            const rPhone = clean((order as Record<string, unknown>).recipientPhone);
            if (!rName && !rPhone) return null;
            const same = (!rName || rName === clean(order.name)) && (!rPhone || rPhone === clean(orderForView.phone));
            if (same) return <Info label="받는 분" value="주문자와 동일" />;
            return (
              <>
                <Info label="받는 분(배송)" value={rName || order.name || "-"} strong />
                <Info label="받는분 연락처" value={rPhone || orderForView.phone || "-"} tel />
              </>
            );
          })()}
        </div>
        <section>
          <div className="mb-1 text-[12px] font-semibold text-ink-mute">배송메모</div>
          {/* [E5] 비면 회색 한 줄 */}
          {customerDeliveryMemoText ? (
            <div className="rounded-lg bg-surface-2 px-3 py-2 text-[13px] leading-5 text-ink">{customerDeliveryMemoText}</div>
          ) : (
            <div className="px-1 text-[13px] text-ink-mute">없음</div>
          )}
        </section>
        </div>

        <div className="mt-4 border-t border-line pt-3">
        {/* 주문 내역 (목업 B) */}
        <section className="mt-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-ink-mute">주문 상품 {items.length}</h3>
            <div className="flex items-center gap-2">
              {refreshingDetail ? (
                <span className="text-[12px] text-ink-mute">갱신 중…</span>
              ) : null}
              {!isCanceled ? (
                <>
                  {items.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setPullOpen(true)}
                      title="이 주문 상품을 다른 방송·날짜 주문서로 옮겨 그때 같이 챙겨 보내기(주문·금액 무변경)"
                      className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink hover:bg-surface-2"
                    >
                      주문 옮기기
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setShowPicker(false);
                      setShowAddForm((v) => !v);
                    }}
                    className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink hover:bg-surface-2"
                  >
                    {showAddForm ? "닫기" : "+ 직접입력"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMemoAdding((v) => !v)}
                    title="이 주문서에만 붙는 메모 — 상품 줄처럼 보이고 송장 출력 상품목록 끝에 같이 나와요"
                    className="h-8 rounded-lg border border-warn-tx/50 bg-warn-bg px-2.5 text-[12px] font-semibold text-warn-tx hover:opacity-80"
                  >
                    {memoAdding ? "닫기" : "+ 메모"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddForm(false);
                      setShowPicker((v) => !v);
                    }}
                    className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink hover:bg-surface-2"
                  >
                    {showPicker ? "닫기" : "+ 등록상품"}
                  </button>
                </>
              ) : null}
            </div>
          </div>
          <div className="space-y-2">
            {items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line"><div className="ru-empty"><div className="ru-empty-title">주문 품목이 없습니다.</div><div className="ru-empty-hint">위 「+ 등록상품」 또는 「+ 직접입력」으로 넣어주세요.</div></div></div>
            ) : (
              items.map((item, index) => {
                const pulledDay = pulledForOf({ pick_pulled_for: item.pickPulledFor ?? null, pick_pulled_at: item.pickPulledAt ?? null });
                return (
                <div key={`${item.id}-${index}`}>
                  {exchangeMarks.get(String(item.id)) ? (
                    <div className="mb-1 px-1 text-[13px] font-bold text-warn-tx">{exchangeMarks.get(String(item.id))}</div>
                  ) : null}
                  {pulledDay ? (
                    <div className="mb-1 flex flex-wrap items-center gap-1.5 px-1">
                      <span className="inline-flex items-center rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-semibold text-ink" title="이 상품은 옮긴 곳의 주문서·송장·물건챙기기에 들어가 있어요">{pickPullMovedToText(pulledDay, item.pickPulledTarget)}{pullReasonForScreen(item.pickPulledReason) ? ` · ${pullReasonForScreen(item.pickPulledReason)}` : ""}</span>
                      <button type="button" disabled={unpullingId === String(item.id)} onClick={() => void unpullItem(item)} className="h-9 rounded-lg border border-line bg-surface px-2 text-[12px] font-semibold text-ink-soft hover:bg-surface-2 disabled:opacity-40">{unpullingId === String(item.id) ? "취소 중…" : "옮기기 취소"}</button>
                    </div>
                  ) : null}
                <LiveOrderItemEditCard
                  item={item}
                  index={index}
                  issueMark={issueMarks.kind && issueMarks.ids.has(String(item.id)) ? { label: issueMarks.kind, strike: isStrikeKind(issueMarks.kind), resolved: !!issueLatest?.isResolved } : null}
                  disabled={isCanceled}
                  onAfterSave={handleItemSaved}
                  canDelete={!isCanceled && items.length > 1}
                  deleting={deletingId === String(item.id)}
                  onDelete={() => handleDeleteItem(item)}
                  imageUrl={itemImages[String(item.id)] || null}
                  colorLabel={itemColorLabels[String(item.id)] || ""}
                  onImageClick={(url) => setImagePreviewUrl(url)}
                />
                </div>
                );
              })
            )}
            <OrderItemMemos
              groupId={clean((orderForView as { groupId?: string }).groupId)}
              code={clean(order.orderNo)}
              kakaoId={clean(orderForView.kakao_id)}
              phone={clean(orderForView.phone)}
              nickname={clean((orderForView as any).youtubeNickname) || clean(orderForView.nickname)}
              adding={memoAdding && !isCanceled}
              onCloseAdd={() => setMemoAdding(false)}
            />
            {(() => {
              // [2026-11-07] 지운 상품 줄 — 줄 긋고 「결제취소/삭제」 표시(금액 합계에는 안 들어감). 아직 남아 있는 줄의 기록은 숨김.
              const live = new Set(items.map((it) => String(it.id)));
              const gone = removedItems.filter((r) => !live.has(String(r.order_id)));
              if (gone.length === 0) return null;
              return gone.map((r) => {
                const sn = r.snapshot || {};
                const name = clean(sn.product_name) || "상품";
                const opt = [clean(sn.color), clean(sn.size)].filter((v) => v && v !== "없음").join(" / ");
                const qty = Number(sn.qty || 1);
                const total = Number(sn.final_amount ?? sn.total_price ?? 0);
                const goods = Number(sn.adjusted_product_price ?? sn.product_price ?? 0);
                const card = r.kind === "card_repay";
                const d = r.removed_at ? new Date(r.removed_at) : null;
                const md = d && Number.isFinite(d.getTime()) ? `${d.getMonth() + 1}.${d.getDate()}` : "";
                return (
                  <div key={`removed-${r.id}`} className="rounded-2xl border border-dashed border-line bg-surface-2 px-3 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-lg bg-danger-bg px-2 py-0.5 text-[12px] font-semibold text-danger-tx">{card ? "결제취소" : "삭제"}</span>
                          <span className="text-[14px] font-semibold text-ink-mute line-through">{name}</span>
                        </div>
                        {opt ? <div className="mt-0.5 text-[13px] text-ink-mute line-through">{opt}</div> : null}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[13px] text-ink-mute">{qty}개</div>
                        <div className="text-[14px] font-semibold text-ink-mute line-through tabular-nums">{money(total)}</div>
                      </div>
                    </div>
                    <div className="mt-1 space-y-0.5 text-[12px] text-ink-mute">
                      <div>{card ? "카드 결제를 취소하고 뺀 상품" : "주문에서 삭제한 상품"}{md ? ` · ${md}` : ""}</div>
                      {goods > 0 && goods < total ? (
                        <div className="tabular-nums">상품값 {money(goods)} + 카드추가금 {money(total - goods)} = {money(total)}</div>
                      ) : null}
                      {card && Number(r.card_total_before || 0) > 0 ? (
                        <div className="tabular-nums">처음 카드결제 금액 {money(r.card_total_before)} (이 상품 포함)</div>
                      ) : null}
                    </div>
                  </div>
                );
              });
            })()}
          </div>

          {issuePullTask ? (() => {
            // [2026-12-08] 고객이슈 카드 「출고 넘기기」 — 이슈 대상 상품 미리 체크, 교환이면 사유 「교환 재발송」(고객이슈 탭과 같음)
            const t = issuePullTask;
            const kind = issueMarkKind({ task_type: t.task_type, raw_payload: t.raw_payload });
            // [2026-12-17] 환불 이슈 안에 교환할 상품이 같이 있으면 옮길 건 «교환 상품»
            const exRaw = (t.raw_payload as Record<string, unknown> | null | undefined)?.exchange_items;
            const pre = issueTargetItemIds(items.map((it) => ({ id: String(it.id), productId: it.productId, productName: it.productName, color: it.color, size: it.size, qty: it.qty })), Array.isArray(exRaw) && exRaw.length > 0 ? { raw_payload: { items: exRaw } } : { raw_payload: t.raw_payload, targetText: fieldFromIssueBody(String(t.body ?? ""), "대상상품:") });
            return (
              <PickingPullModal
                orderNo={order.orderNo || order.groupId}
                nickname={orderForView.nickname}
                name={orderForView.name}
                orderedAt={order.createdAt}
                lines={items.map((it) => ({ id: String(it.id), productName: getItemName(it), option: getItemOption(it), qty: Number(it.qty || 1), pulledFor: it.pickPulledFor ?? null, pulledAt: it.pickPulledAt ?? null, pulledTarget: it.pickPulledTarget ?? null }))}
                preselectIds={pre}
                defaultReason={kind === "교환" ? "교환 재발송" : `고객이슈${kind ? ` ${kind}` : ""}`}
                onClose={() => setIssuePullTask(null)}
                onDone={async () => { await onAfterStatusChange?.(); }}
              />
            );
          })() : null}
          {pullOpen ? (
            <PickingPullModal
              orderNo={order.orderNo || order.groupId}
              nickname={orderForView.nickname}
              name={orderForView.name}
              orderedAt={order.createdAt}
              lines={items.map((it) => ({ id: String(it.id), productName: getItemName(it), option: getItemOption(it), qty: Number(it.qty || 1), pulledFor: it.pickPulledFor ?? null, pulledAt: it.pickPulledAt ?? null, pulledTarget: it.pickPulledTarget ?? null }))}
              onClose={() => setPullOpen(false)}
              onDone={async () => { await onAfterStatusChange?.(); }}
            />
          ) : null}
          {showAddForm && !isCanceled ? (
            <div className="mt-2 space-y-2 rounded-xl border border-line bg-surface-2 p-3">
              <div className="text-[13px] font-semibold text-ink">직접입력 상품 · 재고 안 빠짐</div>
              <input
                value={addForm.productName}
                onChange={(e) => setAddForm((f) => ({ ...f, productName: e.target.value }))}
                placeholder="상품명"
                className="w-full rounded-lg border border-line px-2 py-1.5 text-[13px] outline-none focus:border-ink"
              />
              <div className="flex gap-2">
                <input
                  value={addForm.color}
                  onChange={(e) => setAddForm((f) => ({ ...f, color: e.target.value }))}
                  placeholder="색상(선택)"
                  className="flex-1 rounded-lg border border-line px-2 py-1.5 text-[13px] outline-none focus:border-ink"
                />
                <input
                  value={addForm.size}
                  onChange={(e) => setAddForm((f) => ({ ...f, size: e.target.value }))}
                  placeholder="사이즈(선택)"
                  className="flex-1 rounded-lg border border-line px-2 py-1.5 text-[13px] outline-none focus:border-ink"
                />
              </div>
              <div className="flex gap-2">
                <input
                  value={addForm.qty}
                  onChange={(e) => setAddForm((f) => ({ ...f, qty: e.target.value.replace(/[^\d]/g, "") }))}
                  inputMode="numeric"
                  placeholder="수량"
                  className="w-20 rounded-lg border border-line px-2 py-1.5 text-[13px] outline-none focus:border-ink"
                />
                <input
                  value={addForm.unitPrice}
                  onChange={(e) => setAddForm((f) => ({ ...f, unitPrice: e.target.value.replace(/[^\d]/g, "") }))}
                  inputMode="numeric"
                  placeholder="단가(원)"
                  className="flex-1 rounded-lg border border-line px-2 py-1.5 text-[13px] outline-none focus:border-ink"
                />
              </div>
              <button
                type="button"
                disabled={adding}
                onClick={handleAddDirectItem}
                className="h-10 w-full rounded-lg bg-ink px-3 text-[14px] font-bold text-white disabled:opacity-50"
              >
                {adding ? "추가 중..." : "이 주문에 추가"}
              </button>
            </div>
          ) : null}

          {showPicker && !isCanceled ? (
            <LiveOrderRegisteredProductPicker
              onAdd={handleAddRegisteredItem}
              onClose={() => setShowPicker(false)}
              adding={adding}
            />
          ) : null}
        </section>

        {/* 금액 요약 (목업 B) */}
        <div className="mt-3 border-t border-line pt-2">
          <div className="flex items-center justify-between py-1 text-[13px]"><span className="text-ink-soft">상품금액</span><span className="font-black text-ink">{money(productAmount)}</span></div>
          <div className="flex items-center justify-between py-1 text-[13px]">
            <span className="text-ink-soft">배송비</span>
            <span className="flex items-center gap-1.5">
              <span className="font-black text-ink">{money(shippingFee)}</span>
              {/* [배송비 수정] 취소 주문은 숨김 — 0원 포함 자유 입력 */}
              {!isCanceled ? (
                <button
                  type="button"
                  onClick={() => { setShipEditText(String(shippingFee)); setShipEditOpen((v) => !v); }}
                  className="h-9 rounded-lg border border-line bg-surface px-2 text-[12px] font-semibold text-ink hover:bg-surface-2"
                >
                  수정
                </button>
              ) : null}
            </span>
          </div>
          {shipEditOpen && !isCanceled ? (
            <div className="mb-1 flex items-center gap-1.5 rounded-lg bg-surface-2 px-2 py-1.5">
              <span className="text-[12px] font-bold text-ink-soft">새 배송비</span>
              <input
                value={shipEditText === "" ? "" : Number(String(shipEditText).replace(/[^0-9]/g, "") || 0).toLocaleString("ko-KR")}
                inputMode="numeric"
                onChange={(event) => setShipEditText(event.target.value.replace(/[^0-9]/g, ""))}
                className="w-24 rounded-lg border border-line px-2 py-1 text-right text-[12px] font-bold outline-none focus:border-ink"
                placeholder="0"
              />
              <span className="text-[12px] text-ink-soft">원 (0원 가능)</span>
              <button type="button" disabled={savingShipping} onClick={() => void handleSaveShippingFee()} className="ml-auto h-9 rounded-lg bg-ink px-2.5 text-[12px] font-bold text-white disabled:opacity-50">{savingShipping ? "저장중…" : "저장"}</button>
              <button type="button" disabled={savingShipping} onClick={() => setShipEditOpen(false)} className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-bold text-ink-soft">취소</button>
            </div>
          ) : null}
          {!isCanceled && !orderForView.isTestOrder ? (
            <div className="flex items-center justify-between py-1 text-[13px]">
              <span className="text-ink-soft">구독 무배</span>
              <span className="flex items-center gap-1.5">
                <span className={subscribeMarked ? "font-black text-ink" : "text-ink-mute"}>{subscribeMarked ? "적용됨" : "안 받음"}</span>
                <button
                  type="button"
                  disabled={savingSubscribeMark || savingShipping}
                  onClick={() => void handleSubscribeMark(subscribeMarked ? "undo" : "redeem")}
                  title={subscribeMarked ? "기록만 지움(배송비는 안 바뀜) · 손님이 직접 인증해 받은 건 못 지움" : "카톡으로 캡처 받았을 때 — 배송비 0원 + 1회 사용 기록을 한 번에"}
                  className={subscribeMarked ? "h-9 rounded-lg border border-line bg-surface px-2 text-[12px] font-semibold text-ink-soft hover:bg-surface-2 disabled:opacity-50" : "h-9 rounded-lg bg-ink px-2.5 text-[12px] font-bold text-white disabled:opacity-50"}
                >
                  {savingSubscribeMark ? "처리중…" : subscribeMarked ? "기록 지우기" : "구독 무배 적용"}
                </button>
              </span>
            </div>
          ) : null}
          {isCardPaymentDisplay && cardPaymentExtraAmount > 0 ? (
            <div className="flex items-center justify-between py-1 text-[13px]"><span className="text-ink-soft">카드추가금</span><span className="font-black text-ink">{money(cardPaymentExtraAmount)}</span></div>
          ) : null}
          {pointUsedAmount > 0 ? (
            <div className="flex items-center justify-between py-1 text-[13px]"><span className="text-ink-soft">포인트 사용</span><span className="font-bold text-ink">-{money(pointUsedAmount)}</span></div>
          ) : null}
          <div className="mt-1 flex items-center justify-between border-t border-line pt-2 text-[16px] font-bold">
            <span className="text-ink">{pointUsedAmount > 0 ? "최종 결제금액" : "총 결제금액"}</span>
            <span className="text-ink">{money(pointUsedAmount > 0 ? finalPaymentAmount : cardPaymentExpectedTotal)}</span>
          </div>
        </div>
        </div>

        <div className="mt-4 border-t border-line pt-3">
        {/* 고객이슈 — 등록은 「+ 고객이슈 등록」 버튼 하나로 고객이슈 등록 모달(IssueRegisterModal)을 연다. */}
        <section>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="text-[13px] font-semibold text-ink-mute">고객이슈</h3>
            {/* 등록 버튼은 아래 고정 줄 「고객이슈 등록」 하나 */}
          </div>
          {((order as any).returnStatus || issueLatest?.task || issueList.length > 0) ? (() => {
            // [2026-12-08 사장님 「주문상세에서 바로 고객이슈 처리」] 이 주문 이슈 전부를 카드로 — 카드마다 고객이슈 탭과 같은 버튼
            //   (회수 신청함/도착 · 이체정보 복사 · 출고 넘기기 · 해결완료/미해결로). 규칙은 lib/issueActions(탭과 같은 코드).
            const latestId = String((issueLatest?.task as Record<string, unknown> | null)?.id ?? "");
            const list: Array<Record<string, unknown> | null> = issueList.length > 0 ? [...issueList] : [(issueLatest?.task as Record<string, unknown> | null) || null];
            if (issueList.length > 0 && (order as any).returnStatus && !latestId) list.push(null); // 이슈 카드 없이 남은 옛 반품 기록
            list.sort((x, y) => {
              if (!x || !y) return 0;
              const rx = isIssueResolved(x) ? 1 : 0, ry = isIssueResolved(y) ? 1 : 0;
              if (rx !== ry) return rx - ry;
              return String(y.created_at ?? "").localeCompare(String(x.created_at ?? ""));
            });
            const liveIds = new Set(issueList.map((t) => String(t.id ?? "")).filter(Boolean));
            const primary = pickPrimaryLedger(issueLedgers.filter((r) => { const tid = String(r.admin_task_id ?? "").trim(); return !tid || liveIds.size === 0 || liveIds.has(tid); }) as never[]) as IssueLedgerLike | null;
            const who = clean((orderForView as any).youtubeNickname) || clean(orderForView.nickname) || "손님";
            const mdOf = (v: unknown) => { const d = new Date(String(v ?? "")); return Number.isFinite(d.getTime()) ? `${d.getMonth() + 1}.${d.getDate()}` : ""; };
            const afterIssueChange = async () => { setFindTaskTick((v) => v + 1); await onAfterStatusChange?.(); };
            return (
              <div className="space-y-2">
                {list.map((task, idx) => {
                  const typeText = task
                    ? issueMarkKind({ task_type: task.task_type, raw_payload: task.raw_payload })
                    : String((order as any).returnStatus || "고객이슈").replace("반품(환불)", "환불").replace("반품(교환)", "교환");
                  const tone = typeText.includes("환불") || typeText.includes("반품") ? "bg-danger-bg text-danger-tx" : typeText.includes("교환") ? "bg-warn-bg text-warn-tx" : "bg-surface-2 text-ink-soft";
                  const body = task ? String(task.body ?? "") : "";
                  const target = task ? fieldFromIssueBody(body, "대상상품:") : "";
                  const add = task ? fieldFromIssueBody(body, "추가상품:") : "";
                  const exWith = task ? fieldFromIssueBody(body, "교환상품:") : ""; // [2026-12-17] 환불 이슈 안에 같이 교환할 상품
                  const memo = task ? splitIssueBody(body).memo.split("\n").filter(Boolean).slice(0, 3).join("\n") : String((order as any).returnReason || "").replace(/^\[[^\]]*\]\s*/, "");
                  const hideTarget = !!add && (!target || target === "상품 지정 없음");
                  const resolved = task ? isIssueResolved(task) : !!issueLatest?.isResolved;
                  const resolvedMd = resolved ? mdOf(task?.resolved_at ?? issueLatest?.resolvedAt) : "";
                  const representative = !!task && !!primary && String(primary.admin_task_id ?? "").trim() === String(task.id ?? "");
                  const ledger = representative ? primary : null;
                  const nextStep = task ? issueNextStep(task, ledger, { representative }) : null;
                  const transferText = task ? issueTransferText(task, ledger, { representative, nickname: who, name: clean(orderForView.name), products: target || clean(task.related_product) }) : "";
                  // [2026-12-13] 처리 = 고객이슈 목록과 같은 칩(회색 한 단계 / 주황 아직 안 한 일 / 초록 끝). 다음 단계 버튼이 있으면 그게 «아직 안 한 일».
                  const chips = ledger ? issueProgressChips(ledger as never, bankDisplayName(clean(ledger.bank)), { pendingButton: !resolved && !!nextStep }) : [];
                  const isLatestReturn = !task || String(task.id ?? "") === latestId;
                  return (
                    <div key={String(task?.id ?? `r${idx}`)} className={`rounded-xl border border-line p-3 ${resolved ? "bg-surface-2" : "bg-surface"}`}>
                      <div className="flex items-center gap-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[12px] font-semibold ${tone}`}>{typeText}</span>
                        {resolved
                          ? <span className="rounded bg-ok-bg px-1.5 py-0.5 text-[12px] font-semibold text-ok-tx">해결완료{resolvedMd ? ` ${resolvedMd}` : ""}</span>
                          : null}
                        {task?.created_at ? <span className="text-[12px] text-ink-mute">{mdOf(task.created_at)} 등록</span> : null}
                        {task ? (
                          <button type="button" disabled={!!openingIssueId} onClick={() => void openExistingIssue(task)} className="ml-auto h-9 rounded-lg border border-line bg-surface px-3 text-[12px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-60">{openingIssueId === String(task.id ?? "") ? "여는 중…" : "열기"}</button>
                        ) : null}
                      </div>
                      <div className="mt-2 space-y-1 text-[13px] leading-5">
                        {task && !hideTarget && target && target !== "상품 지정 없음" ? <div className="flex gap-2"><span className="w-8 shrink-0 text-ink-mute">상품</span><span className="min-w-0 whitespace-pre-wrap text-ink">{target}</span></div> : null}
                        {exWith ? <div className="flex gap-2"><span className="w-8 shrink-0 font-bold text-warn-tx">교환</span><span className="min-w-0 whitespace-pre-wrap text-ink">{exWith}</span></div> : null}
                        {add ? <div className="flex gap-2"><span className="w-8 shrink-0 text-ink-mute">추가</span><span className="min-w-0 whitespace-pre-wrap text-ink">{add}</span></div> : null}
                        {memo ? <div className="flex gap-2"><span className="w-8 shrink-0 text-ink-mute">메모</span><span className="min-w-0 whitespace-pre-wrap text-ink">{memo}</span></div> : null}
                        {task ? (() => {
                          const vr = issueVendorReturn(task);
                          const canStep = !!(nextStep && ledger?.id);
                          return <IssueTracks chips={chips} nextStep={canStep ? nextStep : null} busy={issueBusy}
                            rowClass="flex min-w-0 items-start gap-2" labelClass="w-8 shrink-0 text-ink-mute"
                            onStep={async () => { if (!nextStep || !ledger?.id) return; setIssueBusy(true); try { if (await markIssueLedgerStep(String(ledger.id), nextStep, who)) await afterIssueChange(); } finally { setIssueBusy(false); } }}
                            vendor={{ needed: vr.needed, name: vr.name, returned: !!clean((ledger as Record<string, unknown> | null)?.vendor_returned_on) }}
                            transferText={!resolved && transferText ? transferText : undefined}
                            onCopy={async () => { try { await navigator.clipboard.writeText(transferText); showAdminToast(`이체정보·내용 복사했어요\n${transferText}`, "success"); } catch { showAdminToast("복사 실패:\n" + transferText, "warning"); } }} />;
                        })() : null}
                      </div>
                      {task ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
                          {!resolved && !isCanceled && items.length > 0 && (!typeText.includes("환불") || !!exWith) ? (
                            <button type="button" disabled={issueBusy} onClick={() => setIssuePullTask(task)}
                              title="이 이슈 상품을 다른 방송·날짜 주문서로 옮겨 그때 같이 챙겨 보내기(주문·금액 무변경)"
                              className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50">주문 옮기기</button>
                          ) : null}
                          {resolved ? (
                            <button type="button" disabled={issueBusy}
                              onClick={async () => { setIssueBusy(true); try { if (await unresolveIssue(task)) await afterIssueChange(); } finally { setIssueBusy(false); } }}
                              title="실수로 해결완료를 누르셨으면 여기서 미해결로 돌립니다"
                              className="ml-auto h-9 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink-soft hover:bg-surface-2 disabled:opacity-50">{issueBusy ? "처리중…" : "미해결로"}</button>
                          ) : (
                            <button type="button" disabled={issueBusy}
                              onClick={async () => { setIssueBusy(true); try { if (await resolveIssueWithLedger(task, { resolvedNote: "주문상세에서 해결완료 처리" })) await afterIssueChange(); } finally { setIssueBusy(false); } }}
                              className={`ml-auto h-9 rounded-lg px-3.5 text-[12px] font-semibold disabled:opacity-50 ${nextStep ? "border border-line bg-surface text-ok-tx hover:bg-surface-2" : "bg-ink text-white hover:opacity-90"}`}>{issueBusy ? "처리중…" : "해결완료"}</button>
                          )}
                        </div>
                      ) : null}
                      {isLatestReturn && ((order as any).returnStatus || latestId) ? (
                        <div className="mt-2 flex items-center justify-end gap-3">
                          <button type="button" disabled={returnSaving} onClick={() => void handleClearReturn()} title="이슈를 삭제함으로 옮겨요(되살릴 수 있음) — 포인트·정산·입금·재고는 그대로" className="min-h-9 text-[12px] text-ink-mute hover:text-ink disabled:opacity-50">이슈 삭제</button>
                          {issueLatest?.isResolved ? null : <button type="button" disabled={returnSaving} onClick={() => handleUndoReturn()} title="잘못 등록했을 때 — 이슈 삭제 + 회수한 적립 포인트를 손님에게 돌려줘요" className="min-h-9 text-[12px] text-ink-mute hover:text-ink disabled:opacity-50">등록 취소(포인트 되돌림)</button>}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })() : (
            <div className="px-1 text-[13px] text-ink-mute">없음</div>
          )}
        </section>
        </div>

        {/* [E2] 위험 작업 — 항상 펼침(2026-10-23). 입금확인 취소·주문서 자체 취소·이 손님 차단(핸들러·조건·확인창 그대로). */}
        <section id="order-detail-danger" className="mt-4 scroll-mt-2">
          <div className="px-1 text-[13px] font-semibold text-ink-soft">위험 작업</div>
          {dangerOpen ? (
            <div className="mt-2 space-y-2 rounded-lg border border-line p-3">
              {!isCanceled && canCancelPaymentConfirm ? (
                <button
                  type="button"
                  onClick={handlePaymentConfirmCancel}
                  disabled={paymentCancelAction}
                  className="h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50"
                >
                  {paymentCancelAction ? "처리중..." : "입금확인 취소"}
                </button>
              ) : null}

              {!isCanceled ? (
                <>
                  <button
                    type="button"
                    onClick={cancelOrder}
                    disabled={Boolean(savingAction)}
                    className="h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-danger-tx hover:bg-surface-2 disabled:opacity-50"
                  >
                    {savingAction === "cancel" ? "처리중..." : "주문서 자체 취소"}
                  </button>
                </>
              ) : null}

              {/* 이 손님 차단(또는 해제) — 조건·핸들러·확인창 그대로 */}
              <div>
                                {blockedNow === null ? (
                  <div className="mt-2 flex h-10 w-full items-center justify-center rounded-xl bg-surface-2 text-[12px] font-bold text-ink-mute">
                    차단 여부 확인 중…
                  </div>
                ) : blockedNow ? (
                  <>
                    <div className="mt-2 rounded-xl border border-danger-tx bg-danger-bg px-3 py-2">
                      <div className="text-[12px] font-bold text-danger-tx">이미 차단된 손님입니다</div>
                      {blockedReason ? (
                        <pre className="mt-1 whitespace-pre-wrap break-words text-[12px] font-bold leading-4 text-danger-tx">{blockedReason}</pre>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (blockSaving) return;
                        const who = clean(orderForView.nickname) || clean(orderForView.name) || "이 손님";
                        if (!(await showAdminConfirm(
                          `${who}의 차단을 해제할까요?\n\n해제하면 바로 주문서를 다시 쓸 수 있습니다.`,
                          { title: "차단 해제", confirmText: "차단 해제", cancelText: "그만두기", tone: "warning" },
                        ))) return;
                        setBlockSaving(true);
                        try {
                          await requestAdminCustomerBlock({ phone: clean(orderForView.phone), blocked: false, reason: "" });
                          setBlockCheckTick((v) => v + 1);
                          showAdminToast(`${who}의 차단을 해제했습니다.`, "success");
                        } catch (error) {
                          showAdminToast("차단 해제 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
                        } finally {
                          setBlockSaving(false);
                        }
                      }}
                      disabled={blockSaving}
                      className="mt-2 h-10 w-full rounded-xl border border-line bg-surface text-[13px] font-bold text-ink-soft hover:bg-surface-2 disabled:opacity-50"
                    >
                      {blockSaving ? "처리중…" : "차단 해제"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => { setBlockError(""); setBlockOpen(true); }}
                      className="mt-2 h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-semibold text-danger-tx hover:bg-surface-2"
                    >
                      이 손님 차단
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {/* [2026-11-26 VER3 시안 AdminOrderDetail] 아래 고정 줄 — 복사·쪽지·위험 작업(⋯ = 맨 아래로)·고객이슈 등록(주버튼). 핸들러 그대로 */}
      {/* [2026-12-13] 두 줄로 고정 — 예전엔 버튼이 넘쳐 「고객이슈 등록」만 혼자 아랫줄 오른쪽에 떨어졌음. 1줄 복사·기록, 2줄 고객이슈 등록(가로 꽉) */}
      <footer className="shrink-0 space-y-2 border-t border-line px-4 py-3">
        <div className="flex items-center gap-2">
            <button
              type="button"
              title="상품·옵션·수량만 복사"
              onClick={() => { void navigator.clipboard.writeText(buildOrderItemsCopyText(orderForView)).then(() => showAdminToast("주문내용이 복사됐어요.", "success"), () => showAdminToast("복사에 실패했어요. 다시 눌러 주세요.", "error")); }}
              className="h-11 min-w-0 flex-1 whitespace-nowrap rounded-[10px] border border-line bg-surface px-2 text-[13px] font-semibold text-ink hover:bg-surface-2"
            >
              내용 복사
            </button>
            <button
              type="button"
              title="주소·금액·입금 안내까지 복사"
              onClick={() => void copyCustomerOrderSummary()}
              className="h-11 min-w-0 flex-1 whitespace-nowrap rounded-[10px] border border-line bg-surface px-2 text-[13px] font-semibold text-ink hover:bg-surface-2"
            >
              상세 복사
            </button>
            {["unpaid", "manual_match_needed", "card_unpaid"].includes(orderForView.paymentStatus) ? (
              <button
                type="button"
                title="결제요청 쪽지 보내기"
                aria-label="결제요청 쪽지 보내기"
                disabled={payRequestSending}
                onClick={() => void sendPaymentRequest()}
                className="h-11 min-w-0 flex-1 whitespace-nowrap rounded-[10px] border border-line bg-surface px-2 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-35"
              >
                쪽지
              </button>
            ) : null}
            <button
              type="button"
              title="이 손님 유튜브 채팅 기록 보기"
              onClick={() => openChatLog(clean(orderForView.nickname), orderForView.broadcastId, orderForView.kakao_id, orderForView.phone)}
              className="h-11 min-w-0 flex-1 whitespace-nowrap rounded-[10px] border border-line bg-surface px-2 text-[13px] font-semibold text-ink hover:bg-surface-2"
            >
              채팅 기록
            </button>
        <button
          type="button"
          aria-label="더보기 — 입금확인 취소·주문서 취소·차단"
          title="위험 작업(입금확인 취소·주문서 취소·차단)으로 이동"
          onClick={() => document.getElementById("order-detail-danger")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          className="h-11 w-11 shrink-0 rounded-[10px] border border-line bg-surface text-[18px] text-ink hover:bg-surface-2"
        >
          ⋯
        </button>
        </div>
        <button
          type="button"
          onClick={() => void openIssueRegister()}
          className="h-11 w-full rounded-[10px] bg-ink px-4 text-[14px] font-bold text-white hover:opacity-90"
        >
          고객이슈 등록
        </button>
      </footer>

      <AdminLiveCustomerBlockReasonModal
        open={blockOpen}
        nickname={clean(orderForView.nickname)}
        name={clean(orderForView.name)}
        phone={clean(orderForView.phone)}
        kakaoId={clean(orderForView.kakao_id)}
        focusOrderKey={clean(orderForView.groupId)}
        focusOnly
        saving={blockSaving}
        errorMessage={blockError}
        onClose={() => { if (!blockSaving) { setBlockOpen(false); setBlockError(""); } }}
        onSubmit={async (reason) => {
          setBlockError("");
          setBlockSaving(true);
          try {
            await requestAdminCustomerBlock({ phone: clean(orderForView.phone), blocked: true, reason });
            setBlockOpen(false);
            setBlockCheckTick((v) => v + 1);   // 차단 직후 버튼이 «차단 해제»로 바뀌게
            showAdminToast(`차단했어요 · ${clean(orderForView.nickname) || clean(orderForView.name) || "이 손님"}`, "success");
          } catch (error) {
            setBlockError(error instanceof Error ? error.message : "차단 처리 실패");
          } finally {
            setBlockSaving(false);
          }
        }}
      />

      {/* [⑬] 주문상세 「+ 고객이슈 등록」 = 처리창(RefundProcessModal) 초안 모드. 손님·주문·상품·계좌·금액표까지 한 창. */}
      {issueRegisterOpen ? (
        <RefundProcessModal
          createMode
          earnedPoints={issueEarnedPoints}
          item={{
            id: "", created_at: "", admin_task_id: "", kind: "반품", stage: "접수", method: "없음",
            amount_base: 0, amount_final: 0, adjustments: [], product_snapshot: [],
            nickname: clean((orderForView as any).youtubeNickname) || clean(orderForView.nickname),
            customer_name: clean(orderForView.name), customer_phone: clean(orderForView.phone),
            order_lookup_code: String((order as LiveOrder).orderNo || (order as Record<string, unknown>).order_lookup_code || "").trim(),
            reason: "",
          } as LedgerDetail}
          issueTypesInitial={["refund"]}
          issueBodyMemo=""
          onCreateIssue={createIssueFromOrder}
          onClose={() => { if (!returnSaving) setIssueRegisterOpen(false); }}
          onSaved={async () => { setIssueRegisterOpen(false); setFindTaskTick((v) => v + 1); window.dispatchEvent(new Event("ruru-admin-task-updated")); await onAfterStatusChange?.(); }}
        />
      ) : null}

      {/* [⑯ C] 이미 등록된 고객이슈를 «같은 처리창»으로 열기(초안 아님). 저장은 admin-tasks 수정. */}
      {issueProcessItem && issueProcessTask ? (
        <RefundProcessModal
          item={issueProcessItem}
          issueTypesInitial={[String(issueProcessTask.task_type ?? "")]}
          issueBodyMemo={splitIssueBody(String(issueProcessTask.body ?? "")).memo}
          extraInitial={((issueProcessTask.raw_payload as Record<string, unknown> | null)?.extra_items as IssueExtraItem[]) || []}
          vendorReturnInitial={issueVendorReturn(issueProcessTask)}
          stepTask={issueProcessTask as unknown as Record<string, unknown>}
          onSaveIssue={async ({ issueType, memo, items, exchangeItems, extraItems, vendorReturn, important, photos }) => {
            const issueTypeKey = issueKindTaskType(issueType);
            const r = await patchIssueTask(issueProcessTask, { issueTypeKey, memo, items, exchangeItems, extraItems, vendorReturn, important, photos });
            if (!r.ok) showAdminToast("고객이슈 저장 실패\n\n" + (r.message || "알 수 없는 오류"), "error");
            return r.ok;
          }}
          onResolve={!isIssueResolved(issueProcessTask) ? () => {
            // [2026-12-08] 처리창 「해결완료」 — 고객이슈 탭과 같은 코드(lib/issueActions)
            const t = issueProcessTask; setIssueProcessItem(null); setIssueProcessTask(null);
            void resolveIssueWithLedger(t, { resolvedNote: "주문상세에서 해결완료 처리" }).then(async (ok) => { if (ok) { setFindTaskTick((v) => v + 1); await onAfterStatusChange?.(); } });
          } : undefined}
          onClose={() => { setIssueProcessItem(null); setIssueProcessTask(null); }}
          onSaved={async () => { setIssueProcessItem(null); setIssueProcessTask(null); setFindTaskTick((v) => v + 1); window.dispatchEvent(new Event("ruru-admin-task-updated")); await onAfterStatusChange?.(); }}
        />
      ) : null}
      {repayOpen && onOpenCardPay ? (
        <CardRepayModal
          order={orderForView}
          defaultRemoveIds={issueMarks.kind && isStrikeKind(issueMarks.kind) ? issueMarks.ids : new Set<string>()}
          onClose={() => setRepayOpen(false)}
          onReady={(next) => {
            setRepayOpen(false);
            setLocalOrder(next);
            onOpenCardPay(next);
          }}
          onAfterChange={onAfterStatusChange}
        />
      ) : null}
    </aside>
  );
}


function Info({ label, value, strong = false, tel = false }: { label: string; value: string; strong?: boolean; tel?: boolean }) {
  // [2026-10-25] 폰에서 연락처를 누르면 바로 전화 — 표시만(값 그대로, 하이픈만 넣어 보여줌).
  const digits = tel ? String(value || "").replace(/\D/g, "") : "";
  const telOk = digits.length >= 9 && digits.length <= 12;
  const shown = telOk && digits.length === 11 ? `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}` : value;
  return (
    <div className="min-w-0">
      <div className="text-[12px] font-semibold text-ink-mute">{label}</div>
      {telOk ? (
        <a
          href={`tel:${digits}`}
          className={["mt-0.5 inline-flex min-h-8 items-center truncate text-[14px] text-ink underline decoration-line underline-offset-4", strong ? "font-bold" : "font-medium"].join(" ")}
        >
          {shown}
        </a>
      ) : (
        <div className={["mt-0.5 truncate text-[14px] text-ink", strong ? "font-bold" : "font-medium"].join(" ")}>
          {value}
        </div>
      )}
    </div>
  );
}

function PriceRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-sm font-black text-ink-soft">{label}</span>
      <span className="text-base font-black text-ink">{money(value)}</span>
    </div>
  );
}
