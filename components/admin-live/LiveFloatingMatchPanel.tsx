"use client";
// 확정은 기존 API 2종 재사용 (매칭 로직 무변경)
// /api/admin-v2/manual-payment-match
// /api/admin-v2/manual-payment-confirm-without-deposit

import { useEffect, useMemo, useState } from "react";
import type { LiveOrder } from "./types";
import { showAdminToast } from "@/lib/adminToast";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { DEPOSIT_SETTLE_REASONS, depositMatchDecision } from "@/lib/depositSettle";
import {
  deriveLiveOrderMatchKeys,
  isUnmatchedLiveDeposit,
  liveDepositDateLabel,
  liveDepositNameScore,
  resolveLiveDepositDate,
  type LiveMatchDeposit,
} from "./LiveOrderTable";

type Props = {
  deposits: readonly any[];
  orders: LiveOrder[];
  onClose: () => void;
  onMatched: () => void | Promise<void>;
  onSearchFilter: (keyword: string) => void;
  selectedOrderForMatch?: LiveOrder | null;
  onClearSelectedOrder?: () => void;
  /** [2026-10-21 a4-3] 입금내역 상세에서 열 때 — 그 입금을 미리 체크하고 입금자명으로 검색(창 열릴 때 1번만) */
  initialDepositId?: number | null;
  initialSearch?: string;
  /** [2026-10-21 여러 주문 합친 입금] 같은 손님의 다른 미결제 주문을 찾을 전체 주문 목록(필터 무관) */
  allOrders?: LiveOrder[];
};

type Period = "today" | "7days" | "30days" | "all" | "custom";

const won = (v: number) => `${Number(v || 0).toLocaleString("ko-KR")}원`;


function inPeriod(dep: any, period: Period, calFrom: string, calTo: string): boolean {
  const d = resolveLiveDepositDate(dep).date;
  if (!d) return true;
  if (period === "today") {
    const t = new Date(); t.setHours(0,0,0,0);
    return d >= t;
  }
  if (period === "7days") {
    const t = new Date(); t.setDate(t.getDate() - 7); t.setHours(0,0,0,0);
    return d >= t;
  }
  if (period === "30days") {
    const t = new Date(); t.setDate(t.getDate() - 30); t.setHours(0,0,0,0);
    return d >= t;
  }
  if (period === "custom" && calFrom && calTo) {
    const from = new Date(calFrom + "T00:00:00");
    const to   = new Date(calTo   + "T23:59:59");
    return d >= from && d <= to;
  }
  return true; // all
}

// 입금 1건의 닉네임/이름 점수 (기존 3인자 시그니처 사용)
function depNameScore(dep: any, order: LiveOrder): number {
  return liveDepositNameScore(
    String(dep?.depositor_name || ""),
    order?.nickname || "",
    order?.name || "",
  );
}

// [2026-11-26 VER3] 입금 시각 「11.25 06:31」(표시만)
function depShortTime(dep: any) {
  const d = resolveLiveDepositDate(dep).date;
  if (!d) return String(dep?.deposited_time ?? "");
  return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function LiveFloatingMatchPanel({
  deposits, orders, onMatched, onSearchFilter,
  selectedOrderForMatch, onClearSelectedOrder,
  initialDepositId = null, initialSearch = "",
  allOrders,
}: Props) {
  const [period, setPeriod] = useState<Period>("all");
  const [calOpen, setCalOpen] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const [calFrom, setCalFrom] = useState(today.slice(0, 7) + "-01");
  const [calTo,   setCalTo]   = useState(today);
  // [2026-10-21 입금 통합] 「미매칭만/전체보기」 토글은 창 위 「입금매칭 / 입금내역」 칩이 대신한다 → 여기선 항상 미매칭만
  const [showAll] = useState(false);
  const [search, setSearch]   = useState(initialSearch);
  const [selectedDepIds, setSelectedDepIds] = useState<Set<number>>(() => new Set(initialDepositId != null && Number.isFinite(Number(initialDepositId)) ? [Number(initialDepositId)] : []));
  const [matchSaving, setMatchSaving] = useState(false);
  // [2026-10-27] 입금 「정리」 — 주문과 상관없는 입금(인증·중복·환불 끝)을 목록에서 빼기. 이유 고르는 줄을 연 입금 id
  const [settleOpenId, setSettleOpenId] = useState<number | null>(null);
  // [2026-10-27 사장님 「전체 정리 버튼」] 지금 보이는 목록 한 번에 정리 — 이유 고르는 줄 열림
  const [bulkSettleOpen, setBulkSettleOpen] = useState(false);

  const matchMode = !!selectedOrderForMatch;

  // [2026-11-15] 추가 입금 기다리는 주문(입금확인 뒤 금액이 늘어 차액이 남은 무통장 주문) — 같은 이름 입금이 오면 바로 붙이게
  type Shortage = { groupId: string; nickname: string; name: string; orderNo: string; total: number; linked: number; shortage: number };
  const [shortages, setShortages] = useState<Shortage[]>([]);
  // 붙인 입금은 전체 다시 불러오기(10초쯤)를 기다리지 않고 목록에서 바로 뺀다
  const [linkedDepIds, setLinkedDepIds] = useState<Set<number>>(new Set());
  async function loadShortages() {
    try {
      const res = await fetch("/api/admin-live/order-extra-deposit?list=shortage", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      setShortages(json?.ok && Array.isArray(json.items) ? json.items : []);
    } catch { setShortages([]); }
  }
  useEffect(() => { void loadShortages(); }, [deposits]);
  function shortageFor(dep: any): Shortage | null {
    const amt = Number(dep?.amount ?? 0);
    if (amt <= 0) return null;
    const hits = shortages.filter(o => liveDepositNameScore(String(dep?.depositor_name || ""), o.nickname, o.name) >= 75);
    if (hits.length === 0) return null;
    // [2026-12-13 사장님 「금액과 닉네임이 비슷할 때만 추천」] 금액이 부족한 만큼과 같을 때만
    return hits.find(o => o.shortage === amt) ?? null;
  }
  async function linkExtraDeposit(dep: any, target: Shortage) {
    if (matchSaving) return;
    const amt = Number(dep.amount ?? 0);
    const after = target.linked + amt;
    const diff = after - target.total;
    const ok = await showAdminConfirm(
      `${target.nickname || target.name}님 주문(${target.orderNo})에 이 입금 ${won(amt)}을 붙일까요?\n\n받은 돈 ${won(target.linked)} + ${won(amt)} = ${won(after)}\n주문 금액 ${won(target.total)} → ${diff === 0 ? "딱 맞아요" : diff < 0 ? `아직 ${won(-diff)} 부족` : `${won(diff)} 더 받음`}\n\n주문 상태(입금확인)는 그대로예요.`,
      { title: "추가 입금 연결", confirmText: "붙이기" },
    );
    if (!ok) return;
    setMatchSaving(true);
    try {
      const res = await fetch("/api/admin-live/order-extra-deposit", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ groupId: target.groupId, depositIds: [Number(dep.id)], selectedTotal: amt }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message || `요청 실패(${res.status})`);
      showAdminToast(json.kind === "exact" ? "추가 입금을 붙였어요. 딱 맞아요." : "추가 입금을 붙였어요.", "success");
      setLinkedDepIds(p => new Set(p).add(Number(dep.id)));
      setShortages(p => p.filter(o => o.groupId !== target.groupId));
      setMatchSaving(false);
      void Promise.all([onMatched(), loadShortages()]);
    } catch (e: any) {
      showAdminToast(`추가 입금 연결 실패\n${e?.message ?? e}`, "error");
    } finally {
      setMatchSaving(false);
    }
  }

  // 선택된 주문 기대 금액
  const { expectedAmount: baseExpectedAmount } = useMemo(() => {
    if (!selectedOrderForMatch) return { expectedAmount: 0 };
    return deriveLiveOrderMatchKeys(selectedOrderForMatch);
  }, [selectedOrderForMatch]);

  // [2026-10-21 여러 주문 합친 입금 — 수동 전용] 같은 손님(전화번호 또는 닉네임)의 다른 미결제 주문을 «사장님이 골라» 함께 확인.
  //   고른 주문이 없으면 아래 금액·확정 흐름은 예전과 똑같다.
  const [extraOrderIds, setExtraOrderIds] = useState<Set<string>>(new Set());
  useEffect(() => { setExtraOrderIds(new Set()); }, [selectedOrderForMatch?.id]);
  const sameCustomerOrders = useMemo(() => {
    const sel = selectedOrderForMatch;
    if (!sel) return [] as LiveOrder[];
    const digits = (v: unknown) => String(v ?? "").replace(/[^0-9]/g, "");
    const phone = digits(sel.phone);
    const nick = String(sel.youtubeNickname || "").trim();
    return (allOrders || orders)
      .filter(o => o.id !== sel.id && (o.groupId || o.id) !== (sel.groupId || sel.id))
      .filter(o => ["unpaid", "manual_match_needed"].includes(String(o.paymentStatus)))
      .filter(o => !String(o.paymentMethod || "").includes("카드"))
      .filter(o => (phone.length >= 8 && digits(o.phone) === phone) || (nick !== "" && String(o.youtubeNickname || "").trim() === nick))
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
      .slice(0, 10);
  }, [selectedOrderForMatch, allOrders, orders]);
  const extraOrders = sameCustomerOrders.filter(o => extraOrderIds.has(o.id));
  const expectedAmount = baseExpectedAmount + extraOrders.reduce((sum, o) => sum + deriveLiveOrderMatchKeys(o).expectedAmount, 0);
  function toggleExtraOrder(id: string) {
    setExtraOrderIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  // 필터링된 입금 목록
  const filtered = useMemo(() => {
    let list = [...deposits] as any[];

    // 기간
    list = list.filter(d => inPeriod(d, period, calFrom, calTo));

    // 미매칭/전체
    if (!showAll) list = list.filter(d => isUnmatchedLiveDeposit(d));
    if (linkedDepIds.size) list = list.filter(d => !linkedDepIds.has(Number(d.id)));

    // 검색
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(d => {
        const name = (d.depositor_name ?? "").toLowerCase();
        const amt  = String(d.amount ?? "");
        return name.includes(q) || amt.includes(q);
      });
    }

    // 최신순
    list.sort((a, b) => {
      const da = resolveLiveDepositDate(a).date?.getTime() ?? 0;
      const db = resolveLiveDepositDate(b).date?.getTime() ?? 0;
      return db - da;
    });

    return list;
  }, [deposits, period, calFrom, calTo, showAll, search, linkedDepIds]);

  // 날짜 그룹핑
  const grouped = useMemo(() => {
    // [2026-11-26 VER 3] 주문을 골라 열지 않았을 때: 짝(연결 추천·추가 입금)이 있는 입금을 맨 위 「짝을 찾았어요」 묶음으로.
    //   표시 순서만 — 추천 판정(findBestOrder·shortageFor)·연결/붙이기 버튼·서버 매칭 그대로.
    const pairs: any[] = [];
    const map = new Map<string, any[]>();
    for (const dep of filtered) {
      if (!matchMode && isUnmatchedLiveDeposit(dep) && (findBestOrder(dep) || shortageFor(dep))) { pairs.push(dep); continue; }
      // [2026-10-21 입금 통합] 날짜(요일)까지만 묶음 머리로 — 시각은 줄마다 이미 보인다(표시만)
      const label = (liveDepositDateLabel(dep) ?? "날짜 미상").replace(/^(\d{4}\.\d{2}\.\d{2}\([^)]+\)).*$/, "$1");
      if (!map.has(label)) map.set(label, []);
      map.get(label)!.push(dep);
    }
    // [2026-11-26 VER3 시안 AdminDeposit] 주문을 고르지 않았을 땐 날짜 머리 없이 두 묶음(짝을 찾았어요 / 주문 없는 입금)
    const rest: [string, any[]][] = matchMode ? Array.from(map.entries()) : (() => { const all = Array.from(map.values()).flat(); return all.length ? [[`주문 없는 입금`, all] as [string, any[]]] : []; })();
    return pairs.length > 0 ? [[`짝을 찾았어요 — 눌러서 연결 · ${pairs.length}건`, pairs] as [string, any[]], ...rest] : rest;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, matchMode, orders, allOrders, shortages]);

  const pairCount = !matchMode && grouped.length > 0 && String(grouped[0][0]).startsWith("짝을 찾았어요") ? grouped[0][1].length : 0;
  // (미매칭 건수는 창 위 「입금매칭 N」 칩이 보여준다 — 대시보드에서 같은 판정 isUnmatchedLiveDeposit 으로 센다)

  // 브라우징 모드: 전체 orders 기준 추천 (금액 정확일치 + 이름점수≥80)
  function findBestOrder(dep: any): LiveOrder | null {
    const amt = Number(dep.amount ?? 0);
    if (amt <= 0) return null;
    let best: LiveOrder | null = null;
    let bestScore = -1;
    for (const o of orders) {
      const status = o.paymentStatus;
      if (!["unpaid","manual_match_needed","card_unpaid"].includes(status)) continue;
      const { expectedAmount: oAmt } = deriveLiveOrderMatchKeys(o);
      if (oAmt !== amt) continue;
      const score = depNameScore(dep, o);
      if (score >= 80 && score > bestScore) { best = o; bestScore = score; }
    }
    return best;
  }

  // 매칭 모드: 선택된 주문 기준 추천 여부 (금액 정확일치 + 이름점수≥75)
  function isRecommended(dep: any): boolean {
    if (!selectedOrderForMatch) return false;
    const score = depNameScore(dep, selectedOrderForMatch);
    return score >= 75 && Number(dep.amount ?? 0) === expectedAmount;
  }

  // 체크박스 토글
  function toggleDep(id: number) {
    setSelectedDepIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // 선택 합계
  const selDeps = filtered.filter(d => selectedDepIds.has(Number(d.id)));
  const selTotal = selDeps.reduce((s, d) => s + Number(d.amount ?? 0), 0);
  // [2026-10-27] 주문서 1개 + 입금이 더 많으면(손님이 더 냄) 확인창 뒤 연결 허용 — 차액은 주문상세에서 포인트/환불.
  //   입금이 적거나 여러 주문 묶음이면 지금처럼 딱 맞아야 함(서버 manual-payment-match 도 여러 주문은 정확일치 검사).
  const matchDecision = depositMatchDecision(selTotal, expectedAmount, extraOrders.length > 0);
  // [2026-12-13 사장님 「취소된 주문서도 입금매칭 열어서 체크」] 취소 주문서는 «입금 찾아보기만» — 입금확인 버튼은 잠금
  //   (서버 수동매칭은 상태를 수동입금확인으로 바꿔 취소가 풀려 버림 → 복구는 주문상세 「주문서복구」로만)
  const selCanceled = selectedOrderForMatch?.paymentStatus === "canceled";
  const canConfirm = matchMode && !selCanceled && selDeps.length > 0 && matchDecision !== "blocked";

  // 확정: 입금 연결 (선택 합계 === 주문금액일 때만)
  async function handleConfirmWithDeposit() {
    if (!selectedOrderForMatch || matchSaving || !canConfirm) return;
    if (matchDecision === "over") {
      const extra = selTotal - expectedAmount;
      const ok = await showAdminConfirm(
        `입금 ${won(selTotal)}이 주문 금액 ${won(expectedAmount)}보다 ${won(extra)} 많아요.\n\n이 입금으로 입금확인할까요?\n남는 ${won(extra)}은 주문상세에서 포인트로 돌려주거나 계좌로 환불하세요.`,
        { title: "손님이 더 낸 입금", confirmText: "입금확인" },
      );
      if (!ok) return;
    }
    setMatchSaving(true);
    try {
      const { orderGroupId, orderIds: baseOrderIds } = deriveLiveOrderMatchKeys(selectedOrderForMatch);
      // 함께 고른 주문이 있으면 그 주문 줄 id 도 보낸다(서버가 주문 그룹 2개 이상이면 금액 정확일치·미결제만 다시 검사)
      const orderIds = extraOrders.length > 0
        ? [...baseOrderIds, ...extraOrders.flatMap(o => deriveLiveOrderMatchKeys(o).orderIds)]
        : baseOrderIds;
      const depositIds = selDeps.map(d => Number(d.id));
      const clientSelectedTotalAmount = selTotal;
      const res = await fetch("/api/admin-v2/manual-payment-match", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderGroupId, orderIds, depositIds, clientSelectedTotalAmount }),
      });
      if (!res.ok) throw new Error(await res.text());
      showAdminToast("입금 확인 완료 ", "success");
      onClearSelectedOrder?.();
      setSelectedDepIds(new Set());
      await onMatched();
    } catch (e: any) {
      showAdminToast(`입금확인 실패\n${e?.message ?? e}`, "error");
    } finally {
      setMatchSaving(false);
    }
  }

  // 확정: 금액 무시 수동확인
  async function handleConfirmWithoutDeposit() {
    if (!selectedOrderForMatch || matchSaving || extraOrders.length > 0 || selCanceled) return;
    setMatchSaving(true);
    try {
      const { orderGroupId, orderIds, expectedAmount: ea } = deriveLiveOrderMatchKeys(selectedOrderForMatch);
      const res = await fetch("/api/admin-v2/manual-payment-confirm-without-deposit", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderGroupId, orderIds, expectedAmount: ea }),
      });
      if (!res.ok) throw new Error(await res.text());
      showAdminToast("수동 입금확인 완료 ", "success");
      onClearSelectedOrder?.();
      setSelectedDepIds(new Set());
      await onMatched();
    } catch (e: any) {
      showAdminToast(`수동 입금확인 실패\n${e?.message ?? e}`, "error");
    } finally {
      setMatchSaving(false);
    }
  }

  // [2026-10-27] 입금 정리 — deposits.match_status 처리완료 + 「정리: 이유」만 (주문·금액·정산 무접촉, 입금내역 상세에서 되돌리기)
  async function settleDeposit(dep: any, reason: string) {
    if (matchSaving) return;
    const ok = await showAdminConfirm(
      `${dep.depositor_name ?? "-"} ${won(Number(dep.amount ?? 0))} 입금을 「${reason}」(으)로 정리할까요?\n\n입금매칭 목록에서 빠지고, 입금내역에는 남아요. 입금내역 상세에서 되돌릴 수 있어요.`,
      { title: "입금 정리", confirmText: "정리" },
    );
    if (!ok) return;
    setMatchSaving(true);
    try {
      const res = await fetch("/api/admin-live/deposit-settle", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ depositId: Number(dep.id), reason }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message || `요청 실패(${res.status})`);
      showAdminToast("입금을 정리했어요", "success");
      setSettleOpenId(null);
      await onMatched();
    } catch (e: any) {
      showAdminToast(`정리 실패\n${e?.message ?? e}`, "error");
    } finally {
      setMatchSaving(false);
    }
  }

  // [2026-10-27] 전체 정리 — 지금 목록(기간·검색 적용)에서 «주문이 있을 수 있는 입금»은 빼고 정리.
  //   빼는 것: 연결 추천 주문이 있는 입금 + 같은 이름(점수 80↑) 미입금 무통장 주문이 있는 입금.
  function hasPossibleOrder(dep: any): boolean {
    if (findBestOrder(dep)) return true;
    if (shortageFor(dep)) return true; // [2026-11-15] 추가 입금 기다리는 주문 손님 입금은 전체 정리에서 빼기
    return (allOrders || orders).some(o =>
      ["unpaid", "manual_match_needed"].includes(String(o.paymentStatus)) &&
      !String(o.paymentMethod || "").includes("카드") &&
      depNameScore(dep, o) >= 80);
  }
  const bulkTargets = useMemo(() => filtered.filter(d => isUnmatchedLiveDeposit(d) && !hasPossibleOrder(d)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, orders, allOrders, shortages]);
  const bulkKept = filtered.filter(d => isUnmatchedLiveDeposit(d)).length - bulkTargets.length;

  async function settleAll(reason: string) {
    if (matchSaving || bulkTargets.length === 0) return;
    const total = bulkTargets.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);
    const ok = await showAdminConfirm(
      `지금 보이는 입금 ${bulkTargets.length}건(합계 ${won(total)})을 「${reason}」(으)로 정리할까요?` +
      (bulkKept > 0 ? `\n\n같은 이름 미입금 주문이 있는 ${bulkKept}건은 빼고 남겨 둬요.` : "") +
      `\n\n입금매칭 목록에서 빠지고, 입금내역에는 남아요. 입금내역 상세에서 한 건씩 되돌릴 수 있어요.`,
      { title: "전체 정리", confirmText: `${bulkTargets.length}건 정리` },
    );
    if (!ok) return;
    setMatchSaving(true);
    try {
      const res = await fetch("/api/admin-live/deposit-settle", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ depositIds: bulkTargets.map(d => Number(d.id)), reason }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.message || `요청 실패(${res.status})`);
      showAdminToast(`입금 ${json.settled}건을 정리했어요${json.skipped ? ` · ${json.skipped}건은 그 사이 처리돼 건너뜀` : ""}`, "success");
      setBulkSettleOpen(false);
      await onMatched();
    } catch (e: any) {
      showAdminToast(`정리 실패\n${e?.message ?? e}`, "error");
    } finally {
      setMatchSaving(false);
    }
  }

  // 브라우징 모드: 입금 1건 즉시 확정 (findBestOrder가 금액 정확일치만 후보로 줌)
  async function confirmDepositToOrder(dep: any, order: LiveOrder) {
    if (matchSaving) return;
    setMatchSaving(true);
    try {
      const { orderGroupId, orderIds } = deriveLiveOrderMatchKeys(order);
      const clientSelectedTotalAmount = Number(dep.amount ?? 0);
      const res = await fetch("/api/admin-v2/manual-payment-match", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderGroupId, orderIds,
          depositIds: [Number(dep.id)],
          clientSelectedTotalAmount,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      showAdminToast("입금 확인 완료 ", "success");
      await onMatched();
    } catch (e: any) {
      showAdminToast(`입금확인 실패\n${e?.message ?? e}`, "error");
    } finally {
      setMatchSaving(false);
    }
  }

  const PERIOD_TABS: { key: Period; label: string }[] = [
    { key: "today",   label: "오늘" },
    { key: "7days",   label: "1주일" },
    { key: "30days",  label: "1개월" },
    { key: "all",     label: "전체" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface">

      {/* 검색 · 요약 · 기간 — [2026-11-26 VER3 시안 AdminDeposit] 기간 칩 5개 → 작은 고르기 하나 */}
      <div className="shrink-0 space-y-2.5 border-b border-line px-5 py-3.5">
        <label className="flex h-11 items-center gap-2 rounded-[10px] border border-line bg-surface px-3 focus-within:border-ink">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-ink-mute"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} aria-label="입금자명 또는 금액 검색"
            placeholder="입금자명 · 금액"
            className="min-w-0 flex-1 border-0 bg-transparent text-[16px] text-ink outline-none" />
        </label>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-mute">
          {!matchMode ? (
            <span className="min-w-0 flex-1">짝 찾은 입금 <b className="text-ok-tx">{pairCount}</b> · 주문 없는 입금 <b className="text-warn-tx">{Math.max(0, filtered.filter((d: any) => isUnmatchedLiveDeposit(d)).length - pairCount)}</b></span>
          ) : <span className="min-w-0 flex-1" />}
          <select aria-label="입금 기간" value={period === "custom" ? "custom" : period}
            onChange={e => { const v = e.target.value as Period; if (v === "custom") { setCalOpen(true); } else { setPeriod(v); setCalOpen(false); } }}
            className="h-9 rounded-lg border border-line bg-surface px-2 text-[13px] text-ink outline-none focus:border-ink">
            {PERIOD_TABS.map(t => <option key={t.key} value={t.key}>{t.key === "all" ? "전체 기간" : t.label}</option>)}
            <option value="custom">기간 선택</option>
          </select>
        </div>
        {calOpen && (
          <div className="flex items-center gap-1.5">
            <input type="date" aria-label="시작일" value={calFrom} onChange={e => setCalFrom(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line px-2 text-[13px]" />
            <span className="text-[13px] text-ink-mute">~</span>
            <input type="date" aria-label="종료일" value={calTo} onChange={e => setCalTo(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-line px-2 text-[13px]" />
            <button type="button" onClick={() => { setPeriod("custom"); setCalOpen(false); }}
              className="h-9 shrink-0 rounded-lg bg-ink px-3 text-[13px] font-bold text-white">적용</button>
          </div>
        )}
      </div>

      {/* 주문을 골라서 열었을 때: 연결할 주문 + 확정 버튼(스크롤해도 항상 보임) */}
      {matchMode && selectedOrderForMatch && (
        <div className="shrink-0 space-y-2 border-b border-line bg-surface-2 px-3 py-2">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-semibold text-ink-mute">연결할 주문{extraOrders.length > 0 ? ` ${extraOrders.length + 1}건 합계` : ""}</div>
              <div className="truncate text-[14px] font-bold text-ink">
                {selectedOrderForMatch.nickname ?? selectedOrderForMatch.name} · <span className="tabular-nums">{won(expectedAmount)}</span>
              </div>
            </div>
            <button type="button" onClick={() => { onClearSelectedOrder?.(); setSelectedDepIds(new Set()); }}
              className="h-9 shrink-0 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">주문 빼기</button>
          </div>
          {sameCustomerOrders.length > 0 && (
            <div className="rounded-lg border border-line bg-surface px-2.5 py-2">
              <div className="text-[12px] font-semibold text-ink-mute">같은 손님 다른 미결제 주문 · 한 번에 입금했으면 체크</div>
              {sameCustomerOrders.map(o => {
                const on = extraOrderIds.has(o.id);
                const amt = deriveLiveOrderMatchKeys(o).expectedAmount;
                return (
                  <label key={o.id} className="mt-1 flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                    <input type="checkbox" checked={on} onChange={() => toggleExtraOrder(o.id)} className="h-4 w-4 accent-[var(--color-ink)]" />
                    <span className="min-w-0 flex-1 truncate">{String(o.createdAt || "").slice(5, 16).replace("T", " ")} · {o.orderNo || "주문"}</span>
                    <span className="shrink-0 font-semibold tabular-nums">{won(amt)}</span>
                  </label>
                );
              })}
            </div>
          )}
          <div className={`text-[13px] font-semibold ${selDeps.length === 0 ? "text-ink-mute" : matchDecision === "exact" ? "text-ok-tx" : matchDecision === "over" ? "text-warn-tx" : "text-danger-tx"}`}>
            {selDeps.length === 0
              ? "아래에서 이 주문의 입금을 고르세요"
              : matchDecision === "exact"
                ? `고른 입금 ${won(selTotal)} · 주문 금액과 같아요`
                : matchDecision === "over"
                  ? `고른 입금 ${won(selTotal)} · ${won(selTotal - expectedAmount)} 더 냈어요 — 입금확인 뒤 주문상세에서 포인트로 돌려주세요`
                  : selTotal < expectedAmount
                    ? `고른 입금 ${won(selTotal)} · ${won(expectedAmount - selTotal)} 부족해요 — 더 입금받거나 주문 금액을 고친 뒤 확인`
                    : `고른 입금 ${won(selTotal)} · 여러 주문을 묶을 땐 금액이 딱 맞아야 해요`}
          </div>
          {selCanceled && (
            <div className="rounded-lg bg-warn-bg px-2.5 py-2 text-[13px] font-semibold text-warn-tx">
              취소한 주문서예요 · 입금은 찾아보기만 돼요. 입금확인하려면 주문상세에서 「주문서복구」 먼저
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={handleConfirmWithDeposit} disabled={!canConfirm || matchSaving}
              className="h-10 flex-1 rounded-lg bg-ink text-[14px] font-bold text-white disabled:cursor-not-allowed disabled:bg-line disabled:text-ink-mute">
              {matchSaving ? "처리 중…" : "입금확인"}
            </button>
            <button type="button" onClick={handleConfirmWithoutDeposit} disabled={matchSaving || extraOrders.length > 0 || selCanceled}
              title="입금 기록 없이 이 주문을 입금확인으로 바꿔요(금액 확인 안 함)"
              className="h-10 shrink-0 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50">
              입금 없이 확인
            </button>
          </div>
        </div>
      )}

      {/* [2026-10-27] 전체 정리 — 주문을 고르지 않았을 때만 */}
      {!matchMode && filtered.length > 0 && (
        <div className="shrink-0 border-b border-line px-5 py-2">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 text-[12px] text-ink-mute">
              {bulkTargets.length > 0
                ? (bulkKept > 0 ? `주문 있을 수 있는 ${bulkKept}건은 정리에서 빠져요` : "")
                : "모두 같은 이름 미입금 주문이 있어요 — 한 건씩 확인하세요"}
            </span>
            <button type="button" onClick={() => setBulkSettleOpen(v => !v)} disabled={matchSaving || bulkTargets.length === 0}
              aria-expanded={bulkSettleOpen}
              className="h-9 shrink-0 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50">
              전체 정리
            </button>
          </div>
          {bulkSettleOpen && bulkTargets.length > 0 && (
            <div className="mt-2">
              <div className="text-[12px] font-semibold text-ink-mute">정리 이유</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {DEPOSIT_SETTLE_REASONS.map(r => (
                  <button key={r} type="button" disabled={matchSaving} onClick={() => void settleAll(r)}
                    className="h-9 rounded-full border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50">{r}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 입금 목록 */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {grouped.length === 0 && (
          <div className="p-6 text-center text-[13px] text-ink-mute">
            {showAll ? "입금 없음" : "연결 안 된 입금이 없어요"}
          </div>
        )}
        {grouped.map(([dateLabel, deps]) => (
          <div key={dateLabel}>
            <div className="sticky top-0 z-[1] bg-surface px-5 pb-2 pt-4 text-[12px] font-bold text-ink-mute">
              {dateLabel}
            </div>
            {deps.map((dep: any) => {
              const pairCard = !matchMode && dateLabel.startsWith("짝을 찾았어요");
              const isMatched = !isUnmatchedLiveDeposit(dep);
              const depId = Number(dep.id);
              const checked = selectedDepIds.has(depId);
              const rec = matchMode ? isRecommended(dep) : !!findBestOrder(dep);
              const bestOrder = !matchMode ? findBestOrder(dep) : null;
              const extraTarget = !matchMode && !bestOrder && !isMatched ? shortageFor(dep) : null;
              const diff = matchMode ? Number(dep.amount ?? 0) - expectedAmount : 0;
              const selectable = matchMode && !isMatched;

              return (
                <div key={depId}
                  onClick={() => { if (selectable) toggleDep(depId); }}
                  role={selectable ? "checkbox" : undefined}
                  aria-checked={selectable ? checked : undefined}
                  tabIndex={selectable ? 0 : undefined}
                  onKeyDown={selectable ? (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggleDep(depId); } } : undefined}
                  className={`flex flex-wrap items-center gap-2.5 ${pairCard ? "mx-5 mb-2 rounded-xl border border-line px-3.5 py-3" : "mx-5 border-t border-line py-3"} ${selectable ? "cursor-pointer" : ""} ${checked ? "bg-surface-2" : ""} ${isMatched ? "opacity-50" : ""}`}>

                  {/* 체크 (주문을 골라 열었을 때 + 미매칭만) */}
                  {selectable && (
                    <div className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border-2 text-[11px] font-bold text-white ${checked ? "border-ink bg-ink" : "border-line bg-surface"}`}>{checked ? "✓" : ""}</div>
                  )}

                  {/* 입금 정보 */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="truncate text-[14px] font-bold text-ink">{dep.depositor_name ?? "-"}</span>
                      <span className="shrink-0 text-[12px] text-ink-mute tabular-nums">{depShortTime(dep)}</span>
                      {isMatched && (
                        <span className="shrink-0 rounded px-1.5 text-[11px] font-semibold text-ok-tx bg-ok-bg">매칭완료</span>
                      )}
                      {!isMatched && rec && (
                        <span className="shrink-0 rounded px-1.5 text-[11px] font-semibold text-ok-tx bg-ok-bg">추천</span>
                      )}
                    </div>
                    {/* 추천 연결 대상 — 누르기 전에 어느 주문에 붙는지 보이게(표시만) */}
                    {extraTarget && (
                      <div className="mt-0.5 truncate text-[12px] font-semibold text-warn-tx">
                        추가 입금? → {extraTarget.nickname || extraTarget.name} 주문 {won(extraTarget.shortage)} 부족
                      </div>
                    )}
                    {bestOrder && !isMatched && (
                      <div className="mt-1 truncate text-[13px] text-ink-soft">
                        주문 → <b className="text-ink">{bestOrder.nickname || bestOrder.name || "-"}</b>{bestOrder.name && bestOrder.nickname && bestOrder.name !== bestOrder.nickname ? ` · ${bestOrder.name}` : ""}
                      </div>
                    )}
                  </div>

                  {/* 금액 · 버튼 */}
                  <div className={`shrink-0 ${matchMode ? "text-right" : "flex items-center gap-2"}`}>
                    <div className={`font-bold tabular-nums text-ink ${pairCard ? "text-[16px]" : "text-[14px]"}`}>{won(Number(dep.amount ?? 0))}</div>
                    {matchMode && !isMatched && diff !== 0 && (
                      <div className="text-[12px] font-semibold tabular-nums text-danger-tx">
                        {diff > 0 ? "+" : ""}{Number(diff).toLocaleString("ko-KR")}
                      </div>
                    )}
                    {matchMode && !isMatched && diff === 0 && (
                      <div className="text-[12px] font-semibold text-ok-tx">금액 같음</div>
                    )}
                    {!matchMode && !isMatched && bestOrder && (
                      <button type="button" onClick={e => { e.stopPropagation(); confirmDepositToOrder(dep, bestOrder); }}
                        disabled={matchSaving}
                        className="h-11 rounded-[10px] bg-ok-tx px-4 text-[14px] font-bold text-white disabled:opacity-50">연결</button>
                    )}
                    {extraTarget && (
                      <button type="button" onClick={e => { e.stopPropagation(); void linkExtraDeposit(dep, extraTarget); }}
                        disabled={matchSaving}
                        className="h-11 rounded-[10px] bg-ok-tx px-4 text-[14px] font-bold text-white disabled:opacity-50">붙이기</button>
                    )}
                    {!matchMode && !isMatched && !bestOrder && !extraTarget && (
                      <button type="button" onClick={e => { e.stopPropagation(); onSearchFilter(dep.depositor_name ?? ""); }}
                        title="뒤 주문표를 이 입금자명으로 검색해요"
                        className="h-10 rounded-[10px] border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">주문 찾기</button>
                    )}
                    {!matchMode && !isMatched && (
                      <button type="button" onClick={e => { e.stopPropagation(); setSettleOpenId(settleOpenId === depId ? null : depId); }}
                        aria-expanded={settleOpenId === depId}
                        title="주문과 상관없는 입금(인증·중복·환불 끝)을 목록에서 빼요"
                        className="h-10 rounded-lg px-2 text-[13px] text-ink-mute hover:bg-surface-2 hover:text-ink">정리</button>
                    )}
                  </div>
                  {settleOpenId === depId && !matchMode && !isMatched && (
                    <div className="basis-full" onClick={e => e.stopPropagation()}>
                      <div className="mt-1 text-[12px] font-semibold text-ink-mute">정리 이유</div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {DEPOSIT_SETTLE_REASONS.map(r => (
                          <button key={r} type="button" disabled={matchSaving} onClick={() => void settleDeposit(dep, r)}
                            className="h-9 rounded-full border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2 disabled:opacity-50">{r}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

    </div>
  );
}
