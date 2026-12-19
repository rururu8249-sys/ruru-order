"use client";

// components/admin-live/AdminLiveCustomerIssueRail.tsx
// 목적: 고객관리 오른쪽 고객이슈 패널
// 주의: 주문/입금/배송/정산 상태 변경 없음. 고객이슈 admin_tasks 조회/등록/수정만 처리.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { showAdminToast } from "@/lib/adminToast";
import IssueTracks from "./IssueTracks";
import IssueChecklist from "./IssueChecklist";
import { issueChecklist, issueStillOpen, checklistLeft, toggleIssueCheck, type CheckKey, type CheckItem } from "@/lib/issueChecklist";
import { ISSUE_STEP_LABEL, issueVendorReturn, isRefundKindTask, issueNextStep, issueTransferText, markIssueLedgerStep, resolveIssueWithLedger, type IssueStep } from "@/lib/issueActions";
import { splitIssueBody } from "@/lib/issueBodyMeta";
import { patchIssueTask, isImportantPriority, issuePhotoList, type IssueExtraItem } from "@/lib/issueTaskPatch";
import { IssuePhotoStrip } from "./IssuePhotoAttach";
import { exchangeNote } from "@/lib/exchangeOptionText";
import { CUSTOMER_TERMS } from "./adminLiveCustomerTerms";
import { formatKoreanPhone } from "@/lib/order/phone";
import { supabase } from "@/lib/supabase";
import { resolveOrderItemPhoto } from "@/lib/orderItemPhoto";
import { pickIssueProductRows } from "@/lib/issueProductLabel";
import PickingPullModal from "./PickingPullModal";
import { ISSUE_OPEN_EVENT, clearIssueOpenRequest, peekIssueOpenRequest, type IssueOpenRequest } from "@/lib/issueOpenRequest";
import { RefundProcessModal, type LedgerDetail } from "./AdminLiveRefundLedgerPanel";
import IssueRegisterModal, { type IssueRegisterSubmit } from "./IssueRegisterModal";
import { ledgerHasExchangePart, issueKindTaskType, productSnapshotFromItems, ledgerSummaryLine, pickPrimaryLedger, restoreSelectionFromSnapshot, listAmountParts, dateShortLabel, returnStagePrefix, issueStepTrail, issueProgressChips, type IssueChip } from "@/lib/refundLedger";

// [2026-09-26] refund_ledger 목록 요약 행(대표 선택·표시용). 같은 주문에 여러 개면 pickPrimaryLedger 로 1개.
type LedgerRow = {
  id: string; admin_task_id: string; order_lookup_code: string; created_at: string; updated_at: string;
  stage: string; kind: string; amount_final: number; method: string; done_at: string;
  bank: string; account_holder: string; exchange_option: string; account_number: string; account_last4: string;
  card_total: number; adjustments: Array<{ label: string; amount: number }>;
  product_snapshot: Array<{ productId?: string; productName?: string; color?: string; size?: string; qty?: number }>;
  return_requested_on: string; return_received_on: string;
  transferred_at?: string;
  /** [2026-12-10] 카드취소 요청·확인, 업체 반납 날짜 */
  card_cancel_requested_on?: string; card_cancel_done_on?: string; vendor_returned_on?: string;
};
import { bankDisplayName } from "@/lib/parseBankAccount";
import { ISSUE_FILTER_CHIPS, matchesIssueFilterChip } from "@/lib/issueFilter";
import { isCustomerIssueTask, isCustomerIssueResolved as isResolved, isCustomerIssueDeleted as isDeleted } from "@/lib/customerIssueStatus";

type AdminIssueTask = {
  id?: string | number | null;
  title?: string | null;
  body?: string | null;
  task_type?: string | null;
  status?: string | null;
  priority?: string | null;
  customer_id?: string | number | null;
  customer_nickname?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  created_at?: string | null;
  resolved_at?: string | null;
  completed_at?: string | null;
  is_resolved?: boolean | null;
  raw_payload?: Record<string, unknown> | null;
  related_product?: string | null;
  /** 어디서 만들어졌나 — "order_return_flow" 면 주문상세 반품/교환 등록으로 생긴 건 */
  source?: string | null;
  resolved_note?: string | null;
};

type CustomerIssueCustomerOption = {
  key: string;
  nickname: string;
  name: string;
  phone: string;
};

type Props = {
  customerOptions?: CustomerIssueCustomerOption[];
};

// [2026-09-23] 「지운 건」 탭 추가 — hide 는 DB 삭제가 아니라 status='deleted' 라 되살릴 수 있다.
type IssueTab = "open" | "all" | "resolved" | "deleted" | "vendor" | "money";
// [2026-12-03] 진행 중 이슈 경과일 — 실제 해결까지 중앙값 3~5일(운영 DB 실측) → 7일 넘으면 빨간 글자
const ISSUE_LATE_DAYS = 7;
function issueElapsedDays(createdAt: unknown, now: number = Date.now()): number | null {
  const t = Date.parse(String(createdAt ?? ""));
  if (!Number.isFinite(t)) return null;
  const kstDay = (ms: number) => Math.floor((ms + 9 * 3600 * 1000) / 86400000);
  return Math.max(0, kstDay(now) - kstDay(t));
}


// [2026-09-26] 고객이슈 표의 «단 하나의» grid 템플릿 — 머리글·모든 줄이 이 상수를 그대로 써서 칸이 어긋나지 않는다.
// [2026-11-26] 처리 칸 224 → 160px: 「열기」 삭제(줄 누르면 열림) → 출고 넘기기(76)·해결완료(72)
const ISSUE_GRID = "grid-cols-[36px_minmax(0,1fr)] xl:grid-cols-[36px_60px_184px_1fr_124px_160px]";

// [2026-09-26] 교환·환불 처리 대상인 이슈인가 — task_type(exchange/return/refund) 또는 유형 칩(교환/반품/환불).
//   이 줄에만 「환불 처리」 버튼·장부 요약을 붙인다.
export { isRefundKindTask };

const ISSUE_TYPE_OPTIONS: Array<[string, string]> = [
  ["exchange", "교환"],
  ["return", "반품"],
  ["refund", "환불"],
  ["purchase", "구매"],
  ["bad_customer", "진상"],
  ["shipping", "출고"],
  ["general", "기타"],
];

function clean(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function digitsOnly(value: unknown) {
  return clean(value).replace(/\D/g, "");
}

function formatPhone(value: unknown) {
  const digits = digitsOnly(value);

  if (digits) return formatKoreanPhone(digits);   // [2026-08-30] 표기 통일 (02-6490-6376)

  return clean(value) || "-";
}

function cleanMultiline(value: unknown) {
  return String(value ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => clean(line))
    .filter(Boolean)
    .join("\n")
    .trim();
}

function normalizePayload(payload: unknown): AdminIssueTask[] {
  const row = payload as {
    tasks?: AdminIssueTask[];
    adminTasks?: AdminIssueTask[];
    data?: AdminIssueTask[];
    items?: AdminIssueTask[];
  };

  if (Array.isArray(payload)) return payload as AdminIssueTask[];
  if (Array.isArray(row?.tasks)) return row.tasks;
  if (Array.isArray(row?.adminTasks)) return row.adminTasks;
  if (Array.isArray(row?.data)) return row.data;
  if (Array.isArray(row?.items)) return row.items;

  return [];
}

function taskKey(task: AdminIssueTask, index: number) {
  return clean(task.id) || `${clean(task.title)}-${clean(task.created_at)}-${index}`;
}

function rawValue(task: AdminIssueTask, keys: string[]) {
  const rawPayload = task.raw_payload || {};

  for (const key of keys) {
    const value = clean(rawPayload[key]);

    if (value) return value;
  }

  return "";
}

function rawArray(task: AdminIssueTask, key: string) {
  const rawPayload = task.raw_payload || {};
  const value = rawPayload[key];

  if (!Array.isArray(value)) return [];

  return value.map(clean).filter(Boolean);
}

function uniqueValues(values: string[]) {
  return Array.from(new Set(values.map(clean).filter(Boolean)));
}

function getNickname(task: AdminIssueTask) {
  return (
    clean(task.customer_nickname) ||
    rawValue(task, ["nickname", "youtube_nickname", "customer_nickname"]) ||
    clean(task.title).replace("[고객이슈]", "").split("-")[0]?.trim() ||
    "-"
  );
}

function getName(task: AdminIssueTask) {
  return clean(task.customer_name) || rawValue(task, ["name", "customer_name"]) || "-";
}

function getPhone(task: AdminIssueTask) {
  // [2026-09-21 버그] 화면엔 「전화번호 −」인데 등록 원문엔 번호가 멀쩡히 있었다.
  //   반품 접수로 자동 등록된 이슈는 admin_tasks 에 전화번호 «컬럼»을 안 넣고
  //   본문(body)에만 「전화번호: 010…」으로 적어둔다(order-return/route.ts 129행).
  //   → 컬럼이 비면 본문에서 뽑는다. 사장님이 전화를 걸어야 하는 정보라 안 보이면 안 된다.
  return (
    clean(task.customer_phone) ||
    rawValue(task, ["phone", "customer_phone"]) ||
    extractBodyField(task, "전화번호:") ||
    ""
  );
}

function getIssueTypes(task: AdminIssueTask) {
  const rawTypes = rawArray(task, "issue_types");
  const single = clean(task.task_type);
  const values = uniqueValues([...rawTypes, single]).filter((value) =>
    ISSUE_TYPE_OPTIONS.some(([key]) => key === value)
  );

  return values.length > 0 ? values : ["general"];
}

function getIssueTypeLabel(value: unknown) {
  const raw = clean(value) || "general";
  const found = ISSUE_TYPE_OPTIONS.find(([key]) => key === raw);

  return found?.[1] || raw;
}

function getIssueText(task: AdminIssueTask) {
  const text = cleanMultiline(task.body);

  if (!text) return clean(task.title).replace("[고객이슈]", "").trim() || "고객이슈 내용 없음";

  const lines = text
    .split(/\n+/)
    .map((line) => clean(line))
    .filter(Boolean);

  const contentLine =
    lines.find((line) => line.startsWith("내용:")) ||
    lines.find((line) => line.startsWith("메모:")) ||
    lines.find((line) => !line.includes(":")) ||
    lines[0] ||
    text;

  return contentLine.replace(/^(내용|메모):\s*/, "").trim();
}

// [2026-09-21 데이터 손실 버그] 사장님: 「수정하면 전화번호가 삭제됨」
//   원인: 수정창은 «메타줄을 걷어낸 메모»만 채우는데, 저장할 때 body 를 그 메모로
//     통째로 덮어써서 본문의 전화번호·닉네임·이름이 영구히 지워졌다.
//   자르고 합치는 규칙은 lib/issueBodyMeta.ts 한 곳에만 둔다(기준이 갈라지면 또 지워진다).
//   scripts/test-issue-body-meta.mjs 가 이를 지킨다.
function getFullMemo(task: AdminIssueTask) {
  // [2026-09-29] 메모 = 메타줄(자동날짜/유형/전화…)을 걷어낸 본문만. 메모 없으면 빈칸(자동날짜 줄이 새지 않게).
  //   getIssueText 폴백 제거 — 그건 목록 표시용이라 메타줄이 섞여 메모칸에 들어가면 안 된다.
  return splitIssueBody(cleanMultiline(task.body)).memo;
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function dateLabel(value: unknown) {
  const text = clean(value);

  if (!text) return "-";

  const date = new Date(text);

  if (Number.isNaN(date.getTime())) return text;

  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

  return `${date.getFullYear()}.${pad2(date.getMonth() + 1)}.${pad2(date.getDate())}(${weekdays[date.getDay()]}) ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}`;
}

// [2026-08-23 사장님 요청] 접힌 카드에서도 주문번호·대상상품이 보이게 — 클릭(전체 보기) 없이 핵심 파악.
function extractBodyField(task: AdminIssueTask, prefix: string) {
  const text = cleanMultiline(task.body);
  if (!text) return "";
  const line = text
    .split(/\n+/)
    .map((l) => clean(l))
    .find((l) => l.startsWith(prefix));
  return line ? line.slice(prefix.length).trim() : "";
}

// [2026-09-21] issueRows / IssueRow 제거 — 카드가 «6줄 표»를 그리던 함수들이다.
//   NN/g 「Accordions on Desktop」: 펼치는 데 드는 상호작용 비용이 쌓이고,
//   접힌 줄은 «내용을 알려주는 제목»이어야 한다. 표를 접어두는 건 둘 다 어긴 구조였다.

// [2026-09-24] 줄 버튼 생김새는 여기서만 정한다 — 탭마다 제각각이던 것을 하나로.
//   보조(수정·지우기·영구삭제): 흰 바탕 + 테두리, 글자색만 다르다.
//   주(해결완료·되살리기·미해결로): 채움(또는 테두리형 1종). 높이 32px · 최소너비로 자리가 흔들리지 않는다.
//   ⚠ 너비를 «고정»한다. min-width 로 두면 글자 수에 따라(지우기 3자 vs 영구삭제 4자)
//     탭마다 처리 칸 너비가 187/189/198px 로 어긋난다 — 실제로 렌더해서 재 보고 고친 값이다.
const SUB_BTN =
  "flex h-11 w-[64px] xl:h-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-[13px] font-semibold transition disabled:opacity-45";
const MAIN_BTN =
  "flex h-11 w-[72px] xl:h-9 shrink-0 items-center justify-center rounded-lg text-[13px] font-semibold transition hover:opacity-90 disabled:opacity-45";
/** 버튼이 없는 칸 — 자리를 비워 두어 탭을 옮겨도 처리 칸이 안 흔들린다 */

export function IssueCard({
  task,
  index,
  selected = false,
  onToggleSelect,
  onProcess,
  opening = false,
  onResolve,
  onRestore,
  onUnresolve,
  onPurge,
  busy = false,
  photos = [],
  onPhotoZoom,
  ledgerInfo = null,
  isRepresentativeIssue = false,
  repIssueDate = "",
  amount = null,
  onPull,
  onStep, onToggleImportant, checklist = [], onCheck,
}: {
  task: AdminIssueTask;
  index: number;
  /** [2026-09-25] 일괄 처리용 선택 상태 — 줄 맨 앞 체크박스 */
  selected?: boolean;
  onToggleSelect?: (task: AdminIssueTask) => void;
  /** [2026-09-27 ②] 「처리」 = 줄의 주 액션(처리창 열기). 수정·환불하기·삭제가 모두 이 창 안으로. */
  onProcess: (task: AdminIssueTask) => void;
  opening?: boolean;
  /** [2026-10-22] 「오늘 챙기기」 — 이 이슈의 대상 상품 줄을 오늘 주문서·송장·물건챙기기에 넣는 창 열기 */
  onPull?: (task: AdminIssueTask) => void;
  /** [2026-12-03 4단계] 진행 단계 버튼 — 회수 신청함 / 도착(그날 날짜 자동 기록, 금액 무접촉) */
  onStep?: (task: AdminIssueTask, ledgerId: string, step: IssueStep) => void | Promise<void>;
  /** [2026-12-19] 체크칸 한 줄(회수 신청·도착·업체 반납·돈) — 있으면 해결완료 버튼 대신 이것 */
  checklist?: CheckItem[];
  onCheck?: (task: AdminIssueTask, key: CheckKey) => void | Promise<void>;
  /** [2026-12-14] ☆/★ 중요 표시 켜고 끄기(priority high ↔ normal) */
  onToggleImportant?: (task: AdminIssueTask) => void | Promise<void>;
  onResolve: (task: AdminIssueTask) => void | Promise<void>;
  /** [2026-09-23] 「지운 건」 탭에서 되살리기 */
  onRestore?: (task: AdminIssueTask) => void | Promise<void>;
  /** [2026-09-24] 해결완료를 실수로 누른 건 미해결로 되돌리기 */
  onUnresolve?: (task: AdminIssueTask) => void | Promise<void>;
  /** [2026-09-24] 「지운 건」 영구삭제 — 되돌릴 수 없다 */
  onPurge?: (task: AdminIssueTask) => void | Promise<void>;
  busy?: boolean;
  /** [2026-09-23] 상품 사진 — 상품을 골라 등록한 이슈에만 붙는다. 없으면 빈 배열. */
  photos?: string[];
  onPhotoZoom?: (url: string) => void;
  /** [2026-09-26] 교환·환불 건의 장부 요약(있을 때만). 진행단계·최종환불액·방법. */
  ledgerInfo?: { id?: string; stage?: string; kind?: string; amount_final?: number; method?: string; done_at?: string; bank?: string; account_holder?: string; exchange_option?: string; account_number?: string; account_last4?: string; card_total?: number; adjustments?: Array<{ label: string; amount: number }>; return_requested_on?: string; return_received_on?: string; transferred_at?: string; card_cancel_requested_on?: string; card_cancel_done_on?: string; vendor_returned_on?: string } | null;
  /** [2026-09-26] 이 이슈가 주문의 «대표» 환불 기록인가(대표만 금액 요약, 나머지는 「같은 주문 처리 중」). */
  isRepresentativeIssue?: boolean;
  /** 대표 기록(대표 이슈) 등록일 — 다른 이슈 줄의 「M/D 이슈에서 처리 중」 표기용. */
  repIssueDate?: string;
  /** [③ 2026-09-27] 목록 금액 — head(합계)/sub(내역) 두 줄. 매칭 성공 시만, 없으면 null(「—」). */
  amount?: { head: string; sub: string } | null;
}) {
  // [2026-09-21 사장님] 「2번씩이나 클릭해야 하고 너무 보기 불편함.
  //   필요한 고객정보 닉네임·이름·전화번호·년월일·특이사항 보기 좋게 딱 안 돼?」
  //   맞는 지적이다. 접기/펼치기를 «아예 없앤다».
  //     NN/g 「Accordions on Desktop」 — 대부분의 내용을 다 봐야 하는 화면이면
  //     접지 말고 한 번에 보여라. 펼치는 상호작용 비용이 쌓여 부담이 된다.
  //   화면은 가로로 넓은데 세로로만 쌓고 있었다 → 관리자 화면답게 «표 한 줄»로 간다.
  //   (쿠팡 윙·스마트스토어 반품관리도 목록은 표다)
  const done = isResolved(task);
  const deleted = clean(task.status).toLowerCase() === "deleted";
  const isRefund = isRefundKindTask(task);
  // [2026-09-26] 💳 요약 — 대표 이슈만 금액. 같은 주문의 다른 이슈는 「같은 주문 — M/D 이슈에서 처리 중」.
  const ledgerLine = (() => {
    if (!isRefund || !ledgerInfo) return "";
    // 📦 반품 접수/도착(있으면) 맨 앞에.
    const rp = issueStepTrail(ledgerInfo) || returnStagePrefix(ledgerInfo?.return_requested_on, ledgerInfo?.return_received_on);
    if (isRepresentativeIssue) return [rp, ledgerSummaryLine(ledgerInfo, bankDisplayName(clean(ledgerInfo?.bank)))].filter(Boolean).join(" · ");
    const d = new Date(String(repIssueDate).includes("T") ? String(repIssueDate) : String(repIssueDate).replace(" ", "T"));
    const md = Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`;
    return [rp, `같은 주문 — ${md ? `${md} ` : ""}이슈에서 처리 중`].filter(Boolean).join(" · ");
  })();
  // 반품/교환 등록으로 만들어진 건인가 — 지울 때 포인트·반품기록까지 되돌려야 한다
  // [2026-12-03 고객이슈 재설계 4단계] 다음 단계 버튼 — 대표 환불·교환 기록이 있고 진행 중일 때만.
  //   회수가 없는 환불(품절·주문 취소 사유)에는 안 보인다. 날짜·단계만 기록, 금액·포인트 무접촉.
  const nextStep: IssueStep | null = issueNextStep(task, ledgerInfo, { representative: !!isRepresentativeIssue, deleted });
  // [2026-12-13] 「처리」 칸 = 칩(한 단계 회색 ✓ / 아직 안 한 일 주황 / 끝 초록). 다음 단계 버튼이 있으면 그 버튼이 «아직 안 한 일».
  const chips: IssueChip[] = !isRefund || !ledgerInfo ? []
    : isRepresentativeIssue ? issueProgressChips(ledgerInfo, bankDisplayName(clean(ledgerInfo?.bank)), { pendingButton: !!nextStep })
      : (() => { const d = new Date(String(repIssueDate).includes("T") ? String(repIssueDate) : String(repIssueDate).replace(" ", "T")); const m = Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()} `; return [{ tone: "done" as const, text: `같은 주문 ${m}이슈에서 처리` }]; })();
  const issueTypes = getIssueTypes(task);
  const nickname = getNickname(task);
  const name = getName(task);
  const phone = formatPhone(getPhone(task));
  const orderNo = extractBodyField(task, "주문번호:");
  const product = extractBodyField(task, "대상상품:") || clean(task.related_product);
  // [⑱ D] 기타 이슈에 따로 추가한 관련 상품(있으면 「➕ 추가:」 한 줄).
  const extra = extractBodyField(task, "추가상품:");
  // [2026-12-17] 환불 이슈 안에 같이 교환할 상품(있으면 「교환」 한 줄)
  const exchangeWith = extractBodyField(task, "교환상품:");
  // [2026-09-23 사장님] 「고객 이슈 들어가면 내용이 다 안보임 수정 눌러야만 전체 내용 확인 가능」
  //   원인은 칸 폭이나 줄 제한이 아니라 «읽는 함수»였다. getIssueText 는 본문을 줄로 쪼갠 뒤
  //   첫 줄 하나만 돌려준다(212~230행). 그래서 「불량 교환 완료 / 반품택배 미도착」의 둘째 줄이
  //   목록에선 아예 넘어오지 않았고, 수정창(getFullMemo)에서만 보였다.
  //   → 목록도 수정창과 «같은 함수»를 쓴다. 기준이 갈라지면 또 이런다.
  const memo = getFullMemo(task);
  // [2026-12-14 사장님 「중요 표시 눈에 띄게」] priority high·urgent = 중요 → 노란 형광펜·★ 배지
  const important = isImportantPriority(task.priority) && !deleted;
  const attached = issuePhotoList((task.raw_payload as Record<string, unknown> | null | undefined)?.photos);
  const exNote = isRefund && isRepresentativeIssue && ledgerInfo ? exchangeNote(ledgerInfo.exchange_option) : "";
  const vendor = isRefund && !deleted ? issueVendorReturn(task) : { needed: false, name: "" };
  // [2026-10-23 사장님 「환불건은 안 열어보고 밖에서 바로 복사 · 내용도 같이」] 미완료·계좌이체·금액·계좌번호 있는 대표 기록만
  const transferText = issueTransferText(task, ledgerInfo, { representative: !!isRepresentativeIssue, nickname: getNickname(task), name: getName(task), products: extractBodyField(task, "대상상품:") || clean(task.related_product) });

  // 유형은 «색»으로 가른다 — 환불과 교환은 처리 방법이 완전히 달라서 한눈에 갈라져야 한다.
  const typeTone = (type: string) =>
    type === "refund"
      ? "bg-danger-bg text-danger-tx"
      : type === "exchange"
        ? "bg-warn-bg text-warn-tx"
        : "bg-surface-2 text-ink-soft";

  // [2026-09-25 사장님] 「상품명과 이슈 내용이 한줄에 있어서 이슈 내용을 밑에칸으로 내려주고
  //   이모지를 붙이던 폰트색상을 달리하던 구분좀 쉽게」
  //   예전: `상품명 · 메모` 를 한 줄에 붙였다(join " · ") → 어디까지가 상품명인지 눈으로 갈라야 했다.
  //   지금: 윗줄 📦 상품명(검정·굵게) / 아랫줄 💬 이슈 내용(장미색·굵게). 같은 말이면 한 번만.
  const memoShown = memo && memo !== product ? memo : "";
  const detail = [product, memoShown].filter(Boolean).join(" · ");   // title(툴팁)·검색용 한 줄
  // [③] 메모 line-clamp-2 넘침 판정 — 넘치면 「…더보기」(처리창 열기)로만. 아코디언 부활 금지.
  const memoRef = useRef<HTMLDivElement>(null);
  const [memoOverflow, setMemoOverflow] = useState(false);
  useLayoutEffect(() => {
    const el = memoRef.current;
    const measure = () => setMemoOverflow(!!el && el.scrollHeight > el.clientHeight + 1);
    measure();
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [memoShown]);

  return (
    <div
      key={taskKey(task, index)}
      // [2026-09-25 사장님] 「왜 다 폰트를 희미하게 처리한거야?」
      //   예전: 해결된 줄 전체에 opacity-60 → 글자까지 흐려져 WCAG 대비(4.5:1) 아래로 떨어졌다.
      //   지금: 글자는 그대로 또렷하게. 상태는 «왼쪽 색 띠 + 연한 초록 배경»으로만 가른다.
      //   (물건챙기기의 다 챙긴 카드와 같은 방식 — bg-ok-bg)
      onClick={deleted ? undefined : () => onProcess(task)}
      data-issue-card
      className={`relative grid ${ISSUE_GRID} items-start gap-x-3 gap-y-3 max-md:gap-y-2 xl:gap-y-1 border-b border-line px-3 py-3 max-md:px-1 xl:py-2 transition hover:bg-surface-2 ${deleted ? "" : opening ? "cursor-wait bg-surface-2" : "cursor-pointer"} ${selected ? "bg-surface-3" : important ? "bg-[#FFFBE6]" : ""}`}
    >
      {important ? <span aria-hidden className="pointer-events-none absolute top-0 bottom-0 left-0 w-1 bg-[#F5C400]" /> : null}
      {/* [2026-10-21] 왼쪽 빨강/초록 띠 삭제 — 미해결 탭은 전부 빨강이라 뜻이 없었다. 해결 여부는 탭·버튼으로 */}

      {/* [2026-09-25 사장님] 「맨앞에 체크 박스」 — NN/g 일괄 작업 원칙: 줄 맨 앞 체크박스 + 머리줄 전체선택.
          32px 짜리 라벨로 감싸 손가락으로도 눌린다(체크박스 자체는 18px). */}
      <label className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg hover:bg-surface-2" title="이 건 선택" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect?.(task)}
          aria-label={`${nickname || name || "이 건"} 선택`}
          className="h-[18px] w-[18px] cursor-pointer accent-[var(--color-ink)] outline-none focus-visible:ring-2 focus-visible:ring-ink"
        />
      </label>

      {/* [③] 유형 60px — 배지 세로로 쌓기. [2026-12-03] 우선순위 배지 삭제(164건 중 4건만 사용 — 저장값은 그대로) */}
      <div className="flex flex-wrap gap-1 self-center max-md:hidden xl:flex-col xl:self-start">
        {issueTypes.map((type) => (
          <span key={type} className={`w-fit rounded px-1.5 py-0.5 text-[12px] font-semibold ${typeTone(type)}`}>
            {getIssueTypeLabel(type)}
          </span>
        ))}
      </div>

      {/* [③] 고객 184px — 닉네임 / 이름·전화 / 등록일·주문번호 세 줄 */}
      <div className="col-span-2 min-w-0 [overflow-wrap:anywhere] max-md:col-span-1 xl:col-span-1">
        {/* [10-25 폰] 유형 배지를 닉네임 줄 앞으로(따로 한 줄 쓰지 않게) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {issueTypes.map((type) => (
            <span key={type} className={`w-fit rounded px-1.5 py-0.5 text-[12px] font-semibold md:hidden ${typeTone(type)}`}>{getIssueTypeLabel(type)}</span>
          ))}
          <div className="text-[14px] xl:truncate xl:text-[13px] font-black text-ink" title={nickname}>{nickname || "-"}</div>
          {!deleted ? (
            <button type="button" onClick={(e) => { e.stopPropagation(); void onToggleImportant?.(task); }} aria-pressed={important} title={important ? "중요 표시 끄기" : "중요 표시"}
              className={`-my-1 inline-flex h-7 items-center rounded-full px-2 text-[12px] font-black ${important ? "bg-[#FFE45C] text-ink" : "text-ink-mute hover:bg-surface-2"}`}>
              {important ? "★ 중요" : "☆"}
            </button>
          ) : null}
          {opening ? <span className="text-[12px] font-semibold text-ink-mute">여는 중…</span> : null}
        </div>
        <div className="text-[12px] xl:truncate text-ink-soft">
          <span title={name}>{name || "-"}</span>
          <span className="text-ink-mute"> · </span>
          {phone ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(phone).then(() => showAdminToast("전화번호를 복사했어요.", "success")).catch(() => {}); }}
              className="-my-2 py-2 hover:text-ink hover:underline"
              title="눌러서 복사"
            >
              {phone}
            </button>
          ) : (
            <span className="text-ink-mute">번호 없음</span>
          )}
        </div>
        <div className="text-[12px] xl:truncate text-ink-mute">
          <span title={dateLabel(task.created_at)}>{dateShortLabel(task.created_at)}</span>
          {!done && !deleted ? (() => {
            const days = issueElapsedDays(task.created_at);
            return days === null ? null : <span className={days >= ISSUE_LATE_DAYS ? "font-semibold text-danger-tx" : ""}> · {days === 0 ? "오늘" : `${days}일째`}</span>;
          })() : null}
        </div>
        {/* [2026-12-13] 주문번호는 따로 한 줄 — 같은 줄이면 PC 칸에서 「…」로 잘려 안 보였음 */}
        {orderNo ? (
          <div className="text-[12px] text-ink-mute">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void navigator.clipboard?.writeText(orderNo).then(() => showAdminToast("주문번호를 복사했어요.", "success")).catch(() => {}); }}
              className="-my-2 py-2 tabular-nums hover:text-ink hover:underline"
              title="눌러서 복사"
            >
              {orderNo}
            </button>
          </div>
        ) : null}
      </div>

      {/* [③] 내용 1fr — 📦 상품 1줄 / 💬 메모 2줄(넘치면 더보기) / 💳 상태 1줄. 셋 다 없으면 「내용 없음」 */}
      <div data-issue-content className="col-span-2 flex min-w-0 flex-col items-start gap-2 max-md:flex-row xl:col-span-1 xl:flex-row">
        {/* 상품 사진 — 최대 3장, 누르면 크게(줄 클릭과 분리) */}
        {photos.length > 0 ? (
          <div className="flex shrink-0 gap-1">
            {photos.slice(0, 3).map((url, photoIndex) => (
              <button
                key={`${url}-${photoIndex}`}
                type="button"
                onClick={(e) => { e.stopPropagation(); onPhotoZoom?.(url); }}
                title="눌러서 크게 보기"
                className="relative h-11 w-11 overflow-hidden rounded-lg border border-line bg-surface-2"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="상품 사진" className="h-full w-full object-cover" loading="lazy" />
                {photoIndex === 2 && photos.length > 3 ? (
                  <span className="absolute inset-0 flex items-center justify-center bg-[var(--color-ink)]/60 text-[12px] font-black text-white">
                    +{photos.length - 2}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}

        <div className="w-full min-w-0 flex-1 text-[14px] xl:text-[12px] leading-5 [overflow-wrap:anywhere]" title={detail}>
          {/* 📦 상품 1줄 */}
          {product && !(extra && product === "상품 지정 없음") ? (
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="shrink-0 text-ink-mute" aria-hidden>상품</span>
              <span className="min-w-0 xl:truncate font-black text-ink" title={product}>{product}</span>
            </div>
          ) : null}
          {exchangeWith ? (
            <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5">
              <span className="shrink-0 rounded bg-warn-bg px-1.5 text-[12px] font-bold text-warn-tx">교환</span>
              <span className="min-w-0 xl:truncate font-bold text-ink-soft" title={exchangeWith}>{exchangeWith}</span>
            </div>
          ) : null}
          {/* [⑱ D] ➕ 추가 상품 1줄(truncate) */}
          {extra ? (
            <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5">
              <span className="shrink-0 text-ink-mute" aria-hidden>추가</span>
              <span className="min-w-0 xl:truncate font-bold text-ink-soft" title={extra}>{extra}</span>
            </div>
          ) : null}
          {/* 💬 메모 2줄 clamp + 넘치면 「…더보기」(처리창) */}
          {memoShown ? (
            <div className="mt-0.5 flex min-w-0 items-start gap-1.5">
              <span className="shrink-0 text-ink-mute" aria-hidden>메모</span>
              <div className="min-w-0 flex-1">
                <div ref={memoRef} className={`line-clamp-2 whitespace-pre-line break-words font-bold ${important ? "text-ink" : "text-ink-soft"}`}>{important ? <span className="rounded-sm bg-[#FFF1A8] px-0.5 [box-decoration-break:clone] [-webkit-box-decoration-break:clone]">{memoShown}</span> : memoShown}</div>
                {memoOverflow ? (
                  <button type="button" onClick={(e) => { e.stopPropagation(); onProcess(task); }} className="mt-0.5 min-h-9 text-[12px] font-semibold text-ink-soft hover:underline">…더보기</button>
                ) : null}
              </div>
            </div>
          ) : null}
          {/* [12-16 사장님 「한눈에·중복 없이」] 처리 = 물건 줄 / 돈 줄 — 지금 할 일은 주황 버튼 하나 */}
          {checklist.length > 0 && !deleted ? (
            <div className="mt-1.5">
              <IssueChecklist items={checklist} busy={busy}
                onCheck={(key) => { void onCheck?.(task, key); }}
                onBlocked={() => onProcess(task)}
                accountText={(() => { const m = checklist.find((c) => c.key === "money"); if (!m || m.done || m.blocked || !ledgerInfo?.account_number || clean(ledgerInfo?.method) !== "계좌이체") return ""; return [bankDisplayName(clean(ledgerInfo.bank)), clean(ledgerInfo.account_number), clean(ledgerInfo.account_holder)].filter(Boolean).join(" "); })()}
                transferText={transferText || undefined}
                onCopy={async () => { if (!transferText) return; try { await navigator.clipboard.writeText(transferText); showAdminToast(`이체정보·내용 복사했어요\n${transferText}`, "success"); } catch { showAdminToast("복사 실패:\n" + transferText, "warning"); } }} />
            </div>
          ) : chips.length > 0 || nextStep || vendor.needed ? (
            <div className="mt-1 text-[13px]" title={String(ledgerLine).replace(/📦\s?/gu, "")}>
              <IssueTracks chips={chips} nextStep={nextStep && onStep && ledgerInfo?.id ? nextStep : null} busy={busy}
                onStep={() => { if (nextStep && onStep && ledgerInfo?.id) void onStep(task, String(ledgerInfo.id), nextStep); }}
                vendor={{ needed: vendor.needed, name: vendor.name, returned: !!clean(ledgerInfo?.vendor_returned_on) }}
                transferText={transferText || undefined}
                onCopy={async () => { if (!transferText) return; try { await navigator.clipboard.writeText(transferText); showAdminToast(`이체정보·내용 복사했어요\n${transferText}`, "success"); } catch { showAdminToast("복사 실패:\n" + transferText, "warning"); } }} />
            </div>
          ) : null}
          {/* [12-14] 교환 «바꿀 상품» 둘째 줄부터 적은 메모 */}
          {exNote ? (
            <div className="mt-1 flex min-w-0 items-start gap-1.5">
              <span className="shrink-0 text-ink-mute" aria-hidden>교환</span>
              <div className={`line-clamp-3 min-w-0 whitespace-pre-line break-words font-bold ${important ? "text-ink" : "text-warn-tx"}`}>{important ? <span className="rounded-sm bg-[#FFF1A8] px-0.5 [box-decoration-break:clone] [-webkit-box-decoration-break:clone]">{exNote}</span> : exNote}</div>
            </div>
          ) : null}
          {/* [12-14] 첨부 사진(불량·특이사항) — 누르면 크게 */}
          {attached.length > 0 ? (
            <div className="mt-1.5 flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 text-ink-mute" aria-hidden>사진</span>
              <IssuePhotoStrip photos={attached} size={40} max={5} />
            </div>
          ) : null}
          {!product && !extra && !memoShown && chips.length === 0 && !nextStep && attached.length === 0 ? <span className="font-bold text-ink-mute">내용 없음</span> : null}
        </div>
      </div>

      {/* [③] 금액 124px — head(합계) 굵게 / sub(내역) 작게, 오른쪽 정렬·tabular. 없으면 「—」 */}
      <div className="col-span-2 min-w-0 border-t border-line pt-2 text-right max-md:flex max-md:flex-wrap max-md:items-baseline max-md:gap-x-2 max-md:border-0 max-md:pt-0 max-md:text-left xl:col-span-1 xl:border-0 xl:pt-0 [font-variant-numeric:tabular-nums]">
        <div className="text-[12px] text-ink-soft max-md:text-ink-mute xl:hidden">금액</div>
        {amount ? (
          <>
            <div className="text-[14px] font-black text-ink">{amount.head}</div>
            <div className="text-[12px] text-ink-mute">{amount.sub}</div>
          </>
        ) : (
          <span className="text-[14px] font-black text-ink-mute">—</span>
        )}
      </div>

      {/* ── 처리 ── [2026-09-24 사장님] 「여러 항목 레이아웃 디자인 UX등 일괄성 있게」
          예전엔 같은 «지우다»가 「등록취소」「지우기」「목록삭제」 세 이름이었고 탭마다 버튼 수도 달랐다.
          이제 어느 탭이든 «보조 · 보조 · 주» 세 칸 고정. 세 번째 칸만 상태에 따라 바뀐다.
            미해결  수정 · 삭제 · [해결완료]
            해결    수정 · 삭제 · [미해결로]
            삭제함   —  · 영구삭제 · [되살리기]
          [2026-09-25 사장님] 「지우기 말고 삭제로 변경요청」 — 「삭제 / 영구삭제」 는 한국 화면 표준 쌍이다
          (윈도우 휴지통·구글 드라이브). Polaris 로 치면 삭제=Remove(목록에서 빼되 보관), 영구삭제=Delete.
          탭 이름도 「지운 건」 → 「삭제함」 으로 맞췄다(버튼은 삭제인데 탭은 지운 건이면 또 어긋난다).
          생김새도 하나로: 보조 = 흰 바탕 + 테두리(글자색만 다름), 주 = 채움. 높이 32px 통일. */}
      <div className="col-span-2 flex flex-wrap justify-end gap-1.5 xl:col-span-1 xl:flex-nowrap xl:justify-start">
        {deleted ? (
          <>
            <button
              type="button"
              onClick={() => onPurge?.(task)}
              disabled={busy}
              title="되돌릴 수 없습니다 — 기록이 완전히 사라집니다"
              className={`${SUB_BTN} text-danger-tx hover:bg-danger-bg`}
            >
              {busy ? "처리중…" : "영구삭제"}
            </button>
            <button
              type="button"
              onClick={() => onRestore?.(task)}
              disabled={busy}
              className={`${MAIN_BTN} border border-line bg-surface text-ink hover:bg-surface-2`}
            >
              {busy ? "처리중…" : "되살리기"}
            </button>
          </>
        ) : (
          <>
            {/* [11-26 리뉴얼] 「열기」 버튼 삭제 — 줄 아무 데나 누르면 열린다(같은 onProcess). 버튼 = 출고 넘기기(있을 때) + 해결완료 */}
            {/* [2026-12-13] 주문 옮기기 = 다시 보낼 물건이 있는 교환·기타만(환불·해결완료엔 필요 없음). 빈 자리는 남겨 줄 맞춤 */}
            {onPull && !done && (!!exchangeWith || (!issueTypes.includes("refund") && !issueTypes.includes("return"))) ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onPull(task); }}
                disabled={busy}
                title="이 이슈 상품을 다른 방송·날짜 주문서로 옮겨 그때 같이 챙겨 보내기(주문·금액 무변경)"
                className={`${SUB_BTN} !w-[76px] whitespace-nowrap text-ink hover:bg-surface-2`}
              >
                주문 옮기기
              </button>
            ) : onPull ? <span className="hidden w-[76px] shrink-0 xl:block" aria-hidden /> : null}
            {checklist.length > 0 && checklistLeft(checklist).length > 0 ? null : done ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onUnresolve?.(task); }}
                disabled={busy}
                title="실수로 해결완료를 누르셨으면 여기서 미해결로 돌립니다"
                className={`${MAIN_BTN} border border-line bg-surface text-ink-soft hover:bg-surface-2`}
              >
                {busy ? "처리중…" : "미해결로"}
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onResolve(task); }}
                disabled={busy}
                className={`${MAIN_BTN} border border-line bg-surface text-ok-tx hover:bg-surface-2`}
              >
                {busy ? "처리중…" : "해결완료"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function AdminLiveCustomerIssueRail({ customerOptions = [] }: Props) {
  const [activeTab, setActiveTab] = useState<IssueTab>("open");
  // [2026-09-23] 지운 직후 5초 동안 뜨는 «되돌리기» 띠. 놓쳐도 「지운 건」 탭에서 되살릴 수 있다.
  const [undoTarget, setUndoTarget] = useState<AdminIssueTask | null>(null);
  // ── [2026-09-24 사장님 요청] 「고객이슈 뭐 필터 기능 그런거도 없고」 ──
  //   찾아본 기준: 반품 관리 대시보드(AfterShip Returns)는 필터를 기간/상태/사유·유형/항목으로 나눈다.
  //     그건 수천 건을 다루는 큰 쇼핑몰용이고, 우리는 전체 40건이라 그대로 가져오면 화면만 복잡해진다.
  //   NN/g 「Data Tables」: 필터는 «눈에 띄고, 빠르고, 켜져 있으면 표시가 나야» 한다. 개수 기준은 없다.
  //   → 우리 데이터에 실제로 있는 것만 둔다: «검색 한 칸» + «유형 칩».
  //     기간·우선순위는 지금 건수에서 값을 못 한다(등록일 내림차순 정렬 + 40건이면 눈으로 충분).
  //     필요해지면 칩 한 줄만 더 붙이면 되게 만들어 뒀다.
  const [keyword, setKeyword] = useState("");
  const [typeFilter, setTypeFilter] = useState("");   // "" = 전체
  // [2026-12-03 고객이슈 재설계 3단계] 정렬 — 진행 중은 오래된 순(묵은 것부터), 완료·삭제함은 최근 순이 기본(Zendesk 방식)
  const [sortMode, setSortMode] = useState<"" | "oldest" | "newest">("");
  const effectiveSort: "oldest" | "newest" = sortMode || (activeTab === "open" || activeTab === "vendor" || activeTab === "money" ? "oldest" : "newest");
  useEffect(() => {
    if (!undoTarget) return;
    const timer = window.setTimeout(() => setUndoTarget(null), 5000);
    return () => window.clearTimeout(timer);
  }, [undoTarget]);
  const [tasks, setTasks] = useState<AdminIssueTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [showMemoAdd, setShowMemoAdd] = useState(false);
  // [2026-09-21] 3 → 20. 카드가 세로로 길던 시절엔 3개도 화면을 다 먹었지만
  //   이제 한 줄짜리 표라 미해결 10건이 «한 페이지»에 다 들어간다(페이지 넘길 일이 없어진다).
  const issuePageSize = 20;
  const [issuePage, setIssuePage] = useState(1);
  // ── [2026-09-25 사장님] 「체크박스 … 전체선택 … 해결완료 여러건 한번에 … 지우기도 한번에」 ──
  //   찾아본 기준
  //     NN/g 「Bulk Actions: 3 Design Guidelines」: ① 전체선택 제공 ② 선택했을 때만 나타나는 작업 바
  //       ③ 끝나면 알림으로 결과 알리기.
  //     Helios 「Table multi-select」: 체크박스는 줄 맨 앞, 전체선택은 머리줄(=현재 페이지),
  //       작업 바는 표 바로 위에 「N건 선택」 + 버튼. 표가 바뀌면 선택을 리셋.
  //   ⚠ 돈 보호: 「자동」(반품 흐름) 건의 삭제는 포인트 반환이 걸려 있어 일괄에서 뺀다. 한 건씩만.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  useEffect(() => { setSelectedIds(new Set()); }, [activeTab, reloadKey, keyword, typeFilter]);
  // [②] 「처리」 창에서 열린 이슈(유형·메모 저장·삭제·헤더용). 환불 기록 item 은 refundModalItem.
  const [processTask, setProcessTask] = useState<AdminIssueTask | null>(null);

  useEffect(() => {
    let alive = true;

    const load = async () => {
      setLoading(true);

      try {
        const response = await fetch("/api/admin-v2/admin-tasks", { cache: "no-store" });
        const payload = await response.json().catch(() => null);
        const rows = normalizePayload(payload).filter(isCustomerIssueTask);

        if (alive) setTasks(rows);
      } catch {
        if (alive) setTasks([]);
      } finally {
        if (alive) setLoading(false);
      }
    };

    load();

    return () => {
      alive = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    const reload = () => setReloadKey((value) => value + 1);

    window.addEventListener("ruru-admin-task-updated", reload);

    return () => {
      window.removeEventListener("ruru-admin-task-updated", reload);
    };
  }, []);

  // 「지운 건」은 미해결·전체·해결 어디에도 안 섞인다. 예전과 같은 화면을 유지한다.
  const liveTasks = useMemo(() => tasks.filter((task) => !isDeleted(task)), [tasks]);
  const deletedTasks = useMemo(() => tasks.filter(isDeleted), [tasks]);

  // [12-16 사장님 「환불·교환 끝났어도 업체에 반납할 게 남은 건 따로」] 업체 반납 표시가 있는 이슈(반납 여부는 환불 기록에서 확인)
  // [2026-12-19] 체크칸 계산용 — 진행 중 환불·교환 이슈 + 업체 반납 표시 이슈는 페이지와 상관없이 환불 기록을 같이 읽는다
  const vendorTasks = useMemo(() => liveTasks.filter((task) => isRefundKindTask(task) && (!isResolved(task) || issueVendorReturn(task).needed)), [liveTasks]);
  const [vendorPendingIds, setVendorPendingIds] = useState<Set<string>>(new Set());
  /** 해결됐지만 체크칸이 남은 이슈(예전에 해결완료 눌러 둔 업체 반납 등) → 진행 중에 남긴다 */
  const [carryOpenIds, setCarryOpenIds] = useState<Set<string>>(new Set());
  const [moneyLeftIds, setMoneyLeftIds] = useState<Set<string>>(new Set());
  const isOpenTask = (task: AdminIssueTask) => !isResolved(task) || carryOpenIds.has(clean(task.id));
  const openCount = useMemo(() => liveTasks.filter(isOpenTask).length, [liveTasks, carryOpenIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const resolvedCount = useMemo(() => liveTasks.filter((task) => !isOpenTask(task)).length, [liveTasks, carryOpenIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabTasks = useMemo(() => {
    if (activeTab === "open") return liveTasks.filter(isOpenTask);
    if (activeTab === "resolved") return liveTasks.filter((task) => !isOpenTask(task));
    if (activeTab === "deleted") return deletedTasks;
    if (activeTab === "vendor") return liveTasks.filter((task) => vendorPendingIds.has(clean(task.id)));
    if (activeTab === "money") return liveTasks.filter((task) => moneyLeftIds.has(clean(task.id)));

    return liveTasks;
  }, [activeTab, liveTasks, deletedTasks, vendorPendingIds, moneyLeftIds, carryOpenIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // [2026-11-26 VER3] 유형 칩 숫자 — 지금 상태 칸(해야 할 일·끝난 일·삭제함) 안에서 센다(검색 무관).
  const typeCounts = useMemo(() => {
    const out: Record<string, number> = { all: tabTasks.length };
    for (const [key] of ISSUE_FILTER_CHIPS) if (key) out[key] = tabTasks.filter((task) => matchesIssueFilterChip(task, key)).length;
    return out;
  }, [tabTasks]);

  // 검색은 «화면에 보이는 글자»를 전부 본다 — 닉네임·이름·전화·상품·주문번호·메모.
  //   띄어쓰기와 하이픈을 지우고 비교한다(010-1234 로도, 01012340 로도 찾힌다).
  const searchKey = (value: unknown) => clean(value).replace(/[\s-]/g, "").toLowerCase();

  const visibleTasks = useMemo(() => {
    const word = searchKey(keyword);
    const filtered = tabTasks.filter((task) => {
      if (typeFilter && !matchesIssueFilterChip(task, typeFilter)) return false;
      if (!word) return true;
      const haystack = searchKey(
        [
          getNickname(task),
          getName(task),
          getPhone(task),
          extractBodyField(task, "주문번호:"),
          extractBodyField(task, "대상상품:"),
          clean(task.related_product),
          getFullMemo(task),
        ].join(" "),
      );
      return haystack.includes(word);
    });
    // 진행 중 = 등록일 기준, 완료 = 완료일(없으면 등록일) 기준
    const when = (task: AdminIssueTask) => {
      const raw = activeTab === "resolved" ? clean(task.resolved_at) || clean(task.created_at) : clean(task.created_at);
      const t = Date.parse(raw);
      return Number.isFinite(t) ? t : 0;
    };
    return [...filtered].sort((a, b) => (effectiveSort === "oldest" ? when(a) - when(b) : when(b) - when(a)));
  }, [tabTasks, keyword, typeFilter, activeTab, effectiveSort]);

  const filterOn = Boolean(clean(keyword) || typeFilter);

  useEffect(() => { setIssuePage(1); }, [keyword, typeFilter, activeTab, sortMode]);

  const issueTotalPages = Math.max(1, Math.ceil(visibleTasks.length / issuePageSize));
  const safeIssuePage = Math.min(Math.max(1, issuePage), issueTotalPages);
  const pageTasks = visibleTasks.slice((safeIssuePage - 1) * issuePageSize, safeIssuePage * issuePageSize);

  // ── 일괄 선택 파생값 ──
  const pageIds = pageTasks.map((t) => clean(t.id)).filter(Boolean);
  const selectedOnPage = pageIds.filter((id) => selectedIds.has(id));
  const allOnPageSelected = pageIds.length > 0 && selectedOnPage.length === pageIds.length;
  const someOnPageSelected = selectedOnPage.length > 0 && !allOnPageSelected;
  const selectedTasks = useMemo(() => tasks.filter((t) => selectedIds.has(clean(t.id))), [tasks, selectedIds]);
  // [2026-09-25 사장님] 머리줄 전체선택으로 «현재 페이지»가 다 켜지면 → 작업 바에서 «필터 결과 전체»를 한 번에 선택.
  const filteredIds = useMemo(() => visibleTasks.map((t) => clean(t.id)).filter(Boolean), [visibleTasks]);
  const canSelectWholeTab = allOnPageSelected && selectedIds.size < filteredIds.length;
  const selectWholeTab = () => setSelectedIds(new Set(filteredIds));

  // ── [2026-09-26] 교환·환불 장부(고객이슈 안에서 처리) ──
  //   같은 주문(order_lookup_code)의 refund_ledger 는 «주문번호»로 묶어 조회 → 대표 1개로 표시(이중 이체 방지).
  const [ledgerByOrder, setLedgerByOrder] = useState<Record<string, LedgerRow[]>>({});
  const [refundReloadTick, setRefundReloadTick] = useState(0);
  const [refundModalItem, setRefundModalItem] = useState<LedgerDetail | null>(null);
  const [refundModalMeta, setRefundModalMeta] = useState<{ openedFromOther: boolean; repDate: string }>({ openedFromOther: false, repDate: "" });
  // [12-16] 업체 반납 표시가 있는 이슈는 페이지와 상관없이 같이 읽는다(「업체 반납 대기」 칸 숫자용)
  const refundOrderCodesKey = Array.from(new Set([...pageTasks.filter(isRefundKindTask), ...vendorTasks].map((t) => extractBodyField(t, "주문번호:")).filter(Boolean))).sort().join(",");
  useEffect(() => {
    let alive = true;
    const codes = refundOrderCodesKey ? refundOrderCodesKey.split(",") : [];
    if (codes.length === 0) { setLedgerByOrder({}); return; }
    (async () => {
      const res = await fetch(`/api/admin-live/refund-ledger?orderCodes=${encodeURIComponent(codes.join(","))}`, { cache: "no-store" });
      const p = await res.json().catch(() => null);
      if (!alive || !p?.ok) return;
      const map: Record<string, LedgerRow[]> = {};
      for (const r of (p.items || []) as Array<Record<string, unknown>>) {
        const code = clean(r.order_lookup_code);
        if (!code) continue;
        (map[code] || (map[code] = [])).push({
          id: String(r.id), admin_task_id: clean(r.admin_task_id), order_lookup_code: code,
          created_at: String(r.created_at ?? ""), updated_at: String(r.updated_at ?? ""),
          stage: String(r.stage ?? ""), kind: String(r.kind ?? ""), amount_final: Number(r.amount_final) || 0,
          method: String(r.method ?? ""), done_at: String(r.done_at ?? ""), bank: String(r.bank ?? ""),
          account_holder: String(r.account_holder ?? ""), exchange_option: String(r.exchange_option ?? ""),
          account_number: String(r.account_number ?? ""), account_last4: String(r.account_last4 ?? ""),
          card_total: Number(r.card_total) || 0, adjustments: Array.isArray(r.adjustments) ? (r.adjustments as Array<{ label: string; amount: number }>) : [],
          product_snapshot: Array.isArray(r.product_snapshot) ? (r.product_snapshot as LedgerRow["product_snapshot"]) : [],
          return_requested_on: String(r.return_requested_on ?? ""), return_received_on: String(r.return_received_on ?? ""),
          transferred_at: String(r.transferred_at ?? ""),
          card_cancel_requested_on: String(r.card_cancel_requested_on ?? ""), card_cancel_done_on: String(r.card_cancel_done_on ?? ""), vendor_returned_on: String(r.vendor_returned_on ?? ""),
        });
      }
      setLedgerByOrder(map);
    })().catch(() => { /* 실패해도 목록은 정상, 요약만 생략 */ });
    return () => { alive = false; };
  }, [refundOrderCodesKey, refundReloadTick]);

  // [4] 삭제함(삭제된) 이슈의 admin_task_id 는 대표 선택에서 제외 — 지운 건의 기록이 목록/처리에 안 뜨게.
  const deletedTaskIds = useMemo(() => new Set(tasks.filter(isDeleted).map((t) => clean(t.id)).filter(Boolean)), [tasks]);
  // 주문번호별 «대표» 기록(계좌 있는 것 우선·최근순). 목록·처리창·복사·완료가 모두 이걸 쓴다.
  const primaryByOrder = useMemo(() => {
    const out: Record<string, LedgerRow | null> = {};
    for (const code of Object.keys(ledgerByOrder)) {
      const rows = ledgerByOrder[code].filter((r) => !deletedTaskIds.has(clean(r.admin_task_id)));
      out[code] = pickPrimaryLedger(rows);
    }
    return out;
  }, [ledgerByOrder, deletedTaskIds]);
  // [2026-12-19] 이슈마다 체크칸(대표 기록일 때만) — 목록 줄·「돈 보낼 것」「반납할 것」 칩·진행 중 판정이 같이 쓴다
  const checklistOf = (t: AdminIssueTask): CheckItem[] => {
    if (isDeleted(t)) return [];
    const pr = primaryByOrder[extractBodyField(t, "주문번호:")];
    return issueChecklist(t, pr, { representative: !!pr && clean(pr.admin_task_id) === clean(t.id) });
  };
  useEffect(() => {
    const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...b].every((id) => a.has(id));
    const vendorNext = new Set<string>(); const moneyNext = new Set<string>(); const carryNext = new Set<string>();
    for (const t of vendorTasks) {
      const items = checklistOf(t);
      if (!issueStillOpen(t, items)) continue;
      const left = checklistLeft(items);
      if (isResolved(t)) carryNext.add(clean(t.id));
      if (left.some((i) => i.key === "vendor")) vendorNext.add(clean(t.id));
      if (left.some((i) => i.key === "money" || i.key === "cardRequested" || i.key === "cardDone")) moneyNext.add(clean(t.id));
    }
    setVendorPendingIds((prev) => (same(prev, vendorNext) ? prev : vendorNext));
    setMoneyLeftIds((prev) => (same(prev, moneyNext) ? prev : moneyNext));
    setCarryOpenIds((prev) => (same(prev, carryNext) ? prev : carryNext));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendorTasks, primaryByOrder]);
  const checkIssue = async (task: AdminIssueTask, key: CheckKey) => {
    const pr = primaryByOrder[extractBodyField(task, "주문번호:")];
    if (!pr) return;
    setSaving(true);
    try {
      if (await toggleIssueCheck(task, pr as never, key, getNickname(task) || "손님")) { setRefundReloadTick((v) => v + 1); setReloadKey((v) => v + 1); }
    } finally {
      setSaving(false);
    }
  };

  // [2026-09-26] 목록 줄합계 — 주문번호가 있는 «모든» 페이지 줄의 주문 상품을 «주문번호로 한 번에» 조회(행마다 쿼리 금지).
  //   금액 = 매칭된 줄들의 줄합계(submitRowLineTotal 서버 계산) 합. 매칭 실패 시 생략(칸 비움).
  type OrderMeta = { lines: Array<Record<string, unknown>>; shippingFee: number; cardTotal: number; paymentMethod: string; orderDate: string };
  const [linesByOrder, setLinesByOrder] = useState<Record<string, OrderMeta>>({});
  const pageOrderCodesKey = Array.from(new Set(pageTasks.map((t) => extractBodyField(t, "주문번호:")).filter(Boolean))).sort().join(",");
  useEffect(() => {
    let alive = true;
    const codes = pageOrderCodesKey ? pageOrderCodesKey.split(",") : [];
    if (codes.length === 0) { setLinesByOrder({}); return; }
    (async () => {
      const res = await fetch(`/api/admin-live/order-lines?codes=${encodeURIComponent(codes.join(","))}`, { cache: "no-store" });
      const p = await res.json().catch(() => null);
      if (!alive || !p?.ok) return;
      const byCode = (p.byCode || {}) as Record<string, { lines?: Array<Record<string, unknown>>; shippingFee?: number; cardTotal?: number; paymentMethod?: string; orderDate?: string }>;
      const out: Record<string, OrderMeta> = {};
      for (const [code, e] of Object.entries(byCode)) out[code] = { lines: Array.isArray(e?.lines) ? e.lines : [], shippingFee: Number(e?.shippingFee) || 0, cardTotal: Number(e?.cardTotal) || 0, paymentMethod: String(e?.paymentMethod ?? ""), orderDate: String(e?.orderDate ?? "") };
      setLinesByOrder(out);
    })().catch(() => { /* 실패해도 목록 정상, 금액만 생략 */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageOrderCodesKey]);

  // [B5 → 2026-10-22 공용화] 이슈의 «대상 상품 줄» 매칭 — 목록 금액과 「오늘 챙기기」 미리 체크가 같은 규칙을 쓴다.
  //   [2026-12-17] 환불+교환이 한 기록에 같이 든 건: part "refund" = 환불 줄만(금액), "exchange" = 교환 줄만(주문 옮기기 미리 체크).
  const matchIssueLines = (t: AdminIssueTask, lines: Array<Record<string, unknown>>, primary: LedgerRow | null | undefined, part: "refund" | "exchange" = "refund"): Array<Record<string, unknown>> => {
    const lite = lines.map((l) => ({ id: clean(l.id), product_id: clean(l.product_id), product_name: clean(l.product_name), color: clean(l.color), size: clean(l.size), qty: Number(l.qty) || 1 }));
    if (primary && Array.isArray(primary.product_snapshot) && primary.product_snapshot.length > 0) {
      // 대표 기록 있으면 그 snapshot 을 «엄격 매처»(productId+이름/옵션)로 — 창과 완전히 같은 결과.
      const isEx = (e: unknown) => clean((e as { kind?: unknown })?.kind) === "교환";
      const snap = ledgerHasExchangePart(primary) ? primary.product_snapshot.filter((e) => (part === "exchange" ? isEx(e) : !isEx(e))) : primary.product_snapshot;
      const restored = restoreSelectionFromSnapshot(lite, snap);
      return lines.filter((l) => (restored[clean(l.id)] || 0) > 0);
    }
    // 기록 없음 — raw_payload 대상상품을 «같은 엄격 매처»로(productId includes 필터는 product_id 중복 시 과다매칭).
    const rawItems = (t.raw_payload && typeof t.raw_payload === "object" ? (t.raw_payload as { items?: unknown }).items : null);
    const rawSnap = Array.isArray(rawItems)
      ? rawItems.map((x) => { const o = x as Record<string, unknown>; return { productId: clean(o.productId ?? o.product_id), productName: clean(o.productName ?? o.product_name), color: clean(o.color), size: clean(o.size), qty: Number(o.qty) || 1 }; })
      : [];
    if (rawSnap.length > 0) {
      const restored = restoreSelectionFromSnapshot(lite, rawSnap);
      return lines.filter((l) => (restored[clean(l.id)] || 0) > 0);
    }
    return pickIssueProductRows(lines, extractBodyField(t, "대상상품:") || clean(t.related_product));
  };

  // [2026-12-03 고객이슈 재설계 4단계] 「회수 신청함」「도착」 — 환불 기록의 날짜·단계만 바꾼다(PATCH 는 금액을 안 보내면 금액을 안 건드림).
  // [2026-12-14] 목록 ☆/★ — 중요 표시만 바꿈(메모·상품 줄·유형 그대로, 페이지 유지)
  const toggleIssueImportant = async (task: AdminIssueTask) => {
    const next = !isImportantPriority(task.priority);
    const r = await patchIssueTask(task, { issueTypeKey: clean(task.task_type) || "general", memo: getFullMemo(task), important: next });
    if (!r.ok) { showAdminToast(r.message || "중요 표시 저장 실패", "error"); return; }
    showAdminToast(next ? "중요 표시했어요" : "중요 표시를 껐어요", "success");
    setReloadKey((v) => v + 1);
  };
  const markIssueStep = async (task: AdminIssueTask, ledgerId: string, step: IssueStep) => {
    setSaving(true);
    try {
      if (await markIssueLedgerStep(ledgerId, step, getNickname(task) || "손님")) setRefundReloadTick((v) => v + 1);
    } finally {
      setSaving(false);
    }
  };

  // [2026-10-22 사장님] 「출고 넘기기」 창(2026-10-23 이름 변경) — 이슈 대상 줄 미리 체크, 교환이면 사유 「교환 재발송」. 저장은 PickingPullModal(picking-pull 라우트).
  const [pullTask, setPullTask] = useState<AdminIssueTask | null>(null);
  const openPull = (task: AdminIssueTask) => {
    const code = extractBodyField(task, "주문번호:");
    if (!code) { showAdminToast("주문번호가 없는 이슈라 넘길 주문 상품이 없어요. 주문서에서 검색해 주문상세의 「주문 옮기기」를 써 주세요.", "warning"); return; }
    if (!linesByOrder[code]) { showAdminToast("주문 줄을 아직 불러오는 중이에요. 잠시 뒤 다시 눌러 주세요.", "warning"); return; }
    setPullTask(task);
  };

  // [B5] 목록 줄 금액 — 대표 기록이 있으면 그 기록 snapshot 줄합계(같은 항목집합), 없으면 raw_payload 대상상품 합계.
  const amountByTask = useMemo(() => {
    const map: Record<string, { head: string; sub: string }> = {};
    for (const t of pageTasks) {
      const code = extractBodyField(t, "주문번호:");
      const meta = code ? linesByOrder[code] : null;
      const lines = meta?.lines || [];
      if (lines.length === 0) continue;
      const primary = code ? primaryByOrder[code] : null;
      const matched = matchIssueLines(t, lines, primary);
      if (matched.length === 0) continue;
      map[clean(t.id)] = listAmountParts({
        productSum: matched.reduce((s, m) => s + (Number(m.lineTotal) || 0), 0),
        shippingFee: meta?.shippingFee || 0,
        allLineSum: lines.reduce((s, l) => s + (Number(l.lineTotal) || 0), 0),
        cardTotal: meta?.cardTotal || 0,
        isCard: String(meta?.paymentMethod ?? "").includes("카드"),
        matchedCount: matched.length,
        lineCount: lines.length,
        orderCode: code,
      });
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesByOrder, primaryByOrder, pageOrderCodesKey]);

  // [②] 「처리」 = 모든 줄의 주 액션. 환불 기록(있으면 대표)을 열거나 신규 item 합성 + 이슈 task 를 함께 담는다.
  // [2026-12-13 실화면] 줄을 눌러도 환불 기록을 읽는 2~3초 동안 아무 반응이 없었음 → 그 줄에 「여는 중…」, 두 번 누름 막기
  const [openingTaskId, setOpeningTaskId] = useState("");
  const openProcess = async (task: AdminIssueTask) => {
    if (openingTaskId) return;
    setOpeningTaskId(clean(task.id) || "x");
    try { await openProcessInner(task); } finally { setOpeningTaskId(""); }
  };
  const openProcessInner = async (task: AdminIssueTask) => {
    setProcessTask(task);
    const tid = clean(task.id);
    const orderCode = extractBodyField(task, "주문번호:");
    // [레이스 방지] 클라 캐시(primaryByOrder)가 아직 안 찼을 수 있으니, 이 주문의 기록을 «항상 서버에서 신선하게» 조회.
    let primary = orderCode ? primaryByOrder[orderCode] : null;
    let siblings = orderCode ? (ledgerByOrder[orderCode] || []) : [];
    if (orderCode) {
      try {
        const fr = await fetch(`/api/admin-live/refund-ledger?orderCodes=${encodeURIComponent(orderCode)}`, { cache: "no-store" });
        const fp = await fr.json().catch(() => null);
        if (fp?.ok && Array.isArray(fp.items)) {
          siblings = fp.items as LedgerRow[];
          primary = pickPrimaryLedger(fp.items as LedgerRow[]);
        } else if (!primary) {
          // 조회 실패 + 캐시도 없음 → '신규'로 오판하지 않고 중단.
          showAdminToast("환불 기록을 불러오지 못했어요. 다시 시도해 주세요.", "error");
          return;
        }
      } catch {
        if (!primary) { showAdminToast("환불 기록을 불러오지 못했어요. 다시 시도해 주세요.", "error"); return; }
      }
    }
    // 같은 주문에 이미 기록이 있으면 «대표»를 열어 편집(새 기록 생성 금지, 이중 이체 방지).
    if (primary?.id) {
      try {
        const res = await fetch(`/api/admin-live/refund-ledger?id=${encodeURIComponent(primary.id)}`, { cache: "no-store" });
        const p = await res.json().catch(() => null);
        if (p?.ok) {
          const item = { ...(p.item as LedgerDetail) };
          // 대표에 없는 계좌·차감 값을 형제 기록에서 보충(저장 눌러야 반영).
          const acctSib = siblings.find((s) => clean(s.id) !== clean(item.id) && (clean(s.account_number) || clean(s.bank)));
          if (acctSib) {
            if (!clean(item.bank)) item.bank = acctSib.bank;
            if (!clean(item.account_number)) item.account_number = acctSib.account_number;
            if (!clean(item.account_holder)) item.account_holder = acctSib.account_holder;
          }
          if ((!Array.isArray(item.adjustments) || item.adjustments.length === 0)) {
            const adjSib = siblings.find((s) => clean(s.id) !== clean(item.id) && Array.isArray(s.adjustments) && s.adjustments.length > 0);
            if (adjSib) item.adjustments = adjSib.adjustments;
          }
          setRefundModalItem(item);
          // [C4] 헤더 날짜 = «대표 이슈» 등록일(admin_tasks.created_at). 장부 행 생성일 아님.
          const repTaskId = clean(primary.admin_task_id);
          const repTask = repTaskId === tid ? task : (visibleTasks.find((t) => clean(t.id) === repTaskId) || task);
          setRefundModalMeta({ openedFromOther: repTaskId !== tid, repDate: clean(repTask.created_at) || clean(primary.created_at) });
          return;
        }
      } catch { /* fallthrough */ }
      showAdminToast("장부 항목을 불러오지 못했습니다.", "error");
      return;
    }
    // 첫 처리 — 저장 시 admin_task_id 로 새 행 생성(UNIQUE). 상품·주문번호·고객·사유는 고객이슈에서.
    const rawItems = (task.raw_payload && typeof task.raw_payload === "object" ? (task.raw_payload as Record<string, unknown>).items : undefined);
    setRefundModalItem({
      id: "",
      created_at: "",
      admin_task_id: tid,
      kind: clean(task.task_type).toLowerCase() === "exchange" ? "교환" : "반품",
      stage: "접수",
      method: "없음",
      amount_base: 0,
      amount_final: 0,
      adjustments: [],
      product_snapshot: productSnapshotFromItems(rawItems),
      nickname: getNickname(task),
      customer_name: getName(task),
      customer_phone: getPhone(task),
      order_lookup_code: orderCode,
      reason: splitIssueBody(task.body).memo,
    });
    setRefundModalMeta({ openedFromOther: false, repDate: "" });
  };

  // [2026-12-10 할 일 목록] 할 일 창에서 «이 이슈 열기·환불 처리·출고 넘기기»를 누르면 여기로 부탁이 온다.
  //   진행 중 탭 + 그 주문번호(없으면 닉네임)로 검색해 줄을 화면에 올린 뒤, 기존 openProcess / openPull 을 그대로 부른다.
  const [openReq, setOpenReq] = useState<IssueOpenRequest | null>(null);
  useEffect(() => {
    const grab = () => {
      const r = peekIssueOpenRequest();
      if (!r) return;
      setActiveTab("open");
      setTypeFilter("");
      setKeyword(r.orderCode || r.nickname || "");
      setOpenReq(r);
    };
    grab();
    window.addEventListener(ISSUE_OPEN_EVENT, grab);
    return () => window.removeEventListener(ISSUE_OPEN_EVENT, grab);
  }, []);
  useEffect(() => {
    if (!openReq || loading || tasks.length === 0) return;
    const task = tasks.find((t) => clean(t.id) === openReq.taskId);
    clearIssueOpenRequest(openReq.at);
    if (!task) { showAdminToast("그 고객이슈를 찾지 못했어요. 이미 끝났거나 지워졌을 수 있어요.", "warning"); setOpenReq(null); return; }
    if (openReq.action === "pull") {
      const code = extractBodyField(task, "주문번호:");
      if (code && !linesByOrder[code] && Date.now() - openReq.at < 15000) return; // 주문 줄 불러오는 중 — 다음 그림에서 다시
      setOpenReq(null);
      openPull(task);
      return;
    }
    setOpenReq(null);
    void openProcess(task);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReq, loading, tasks, linesByOrder]);

  // 주문번호 묶음 → 그 주문들의 «대표» 기록만(주문당 1줄). 이중 이체 방지.
  const fetchPrimariesForSelected = async (): Promise<Array<Record<string, unknown>>> => {
    const refundSel = selectedTasks.filter(isRefundKindTask);
    const codes = Array.from(new Set(refundSel.map((t) => extractBodyField(t, "주문번호:")).filter(Boolean)));
    if (codes.length === 0) return [];
    const res = await fetch(`/api/admin-live/refund-ledger?orderCodes=${encodeURIComponent(codes.join(","))}`, { cache: "no-store" });
    const p = await res.json().catch(() => null);
    const rows = (p?.ok ? p.items : []) as Array<Record<string, unknown>>;
    const byOrder: Record<string, Array<Record<string, unknown>>> = {};
    for (const r of rows) { const c = clean(r.order_lookup_code); if (c) (byOrder[c] || (byOrder[c] = [])).push(r); }
    return codes.map((c) => pickPrimaryLedger(byOrder[c])).filter((r): r is Record<string, unknown> => !!r);
  };

  // 이체 목록 복사 — 대표 기록 중 계좌이체·금액 있는 건만(주문당 1줄). 전체 계좌번호는 copyIds 1회.
  const copyTransferListBulk = async () => {
    if (selectedTasks.filter(isRefundKindTask).length === 0) { showAdminToast("선택한 교환·환불 건이 없어요."); return; }
    const primaries = await fetchPrimariesForSelected();
    const targets = primaries.filter((r) => String(r.method) === "계좌이체" && (Number(r.amount_final) || 0) > 0);
    if (targets.length === 0) { showAdminToast("계좌이체·금액이 있는 선택 건이 없어요."); return; }
    const detailById: Record<string, LedgerDetail> = {};
    try {
      const dRes = await fetch(`/api/admin-live/refund-ledger?copyIds=${encodeURIComponent(targets.map((r) => String(r.id)).join(","))}`, { cache: "no-store" });
      const dP = await dRes.json().catch(() => null);
      if (dP?.ok) for (const d of (dP.items as LedgerDetail[]) || []) detailById[clean(d.id)] = d;
    } catch { /* 실패해도 뒷4자리 없는 대로 */ }
    const lines = targets.map((r) => {
      const d = detailById[clean(r.id)] || null;
      const holder = clean(d?.account_holder) || clean(r.account_holder) || clean(r.customer_name) || clean(r.nickname);
      const rp = returnStagePrefix(r.return_requested_on, r.return_received_on);
      return [clean(d?.bank) || clean(r.bank), clean(d?.account_number), holder, `${(Number(r.amount_final) || 0).toLocaleString("ko-KR")}원`, rp].filter(Boolean).join(" ");
    });
    const textOut = lines.join("\n");
    try { await navigator.clipboard.writeText(textOut); showAdminToast(`이체 목록 ${targets.length}건 복사했어요 (은행 계좌 예금주 금액)`, "success"); }
    catch { showAdminToast("복사 실패 — 직접 복사하세요:\n\n" + textOut, "warning"); }
  };

  // 엑셀(CSV) — 대표 기록만(주문당 1줄), 계좌는 뒷4자리만.
  const downloadRefundExcel = async () => {
    if (selectedTasks.filter(isRefundKindTask).length === 0) { showAdminToast("선택한 교환·환불 건이 없어요."); return; }
    const rows = await fetchPrimariesForSelected();
    if (rows.length === 0) { showAdminToast("장부에 기록된 선택 건이 없어요(처리 전이면 먼저 「환불 처리」).", "warning"); return; }
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["접수일", "고객", "전화뒷4", "구분", "단계", "최종환불액", "방법", "계좌뒷4", "반품접수일", "반품도착일", "이체일", "완료일"];
    const body = rows.map((r) => [clean(r.created_at), clean(r.nickname) || clean(r.customer_name), clean(r.customer_phone).slice(-4), clean(r.kind), clean(r.stage), Number(r.amount_final) || 0, clean(r.method), clean(r.account_last4), clean(r.return_requested_on), clean(r.return_received_on), clean(r.transferred_at), clean(r.done_at)].map(esc).join(","));
    const csv = "﻿" + [header.map(esc).join(","), ...body].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `교환환불_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
  };
  const toggleSelect = (task: AdminIssueTask) => {
    const id = clean(task.id);
    if (!id) return;
    setSelectedIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  /** 머리줄 체크박스 = «현재 페이지» 전체 (Helios 기준). 다 켜져 있으면 끈다. */
  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (allOnPageSelected) pageIds.forEach((id) => n.delete(id));
      else pageIds.forEach((id) => n.add(id));
      return n;
    });
  };
  const clearSelection = () => setSelectedIds(new Set());
  // 머리줄 체크박스의 «일부 선택(▪)» 표시는 DOM 속성이라 ref 로 넣는다
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = someOnPageSelected; }, [someOnPageSelected]);

  /** 한 건 처리 함수들 — 확인창·알림·새로고침 없이 «서버 호출만». 일괄 루프가 쓴다. */
  // [2026-10-22 사장님] 삭제 연동 — 이슈를 삭제함으로 옮긴 뒤 주문의 반품 기록 메모(orders.return_*)도 정리(최신 이슈일 때만·포인트 무접촉).
  //   실패해도 삭제는 이미 됐으므로 조용히(주문상세 「기록 지우기」로 수습 가능).
  const clearOrderReturnRecord = async (id: string) => {
    try {
      await fetch("/api/admin-live/order-return/clear-record", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId: id }) });
    } catch { /* 표시 기록 정리 실패는 무시 */ }
  };
  const patchOne = async (id: string, body: Record<string, unknown>) => {
    const res = await fetch("/api/admin-v2/admin-tasks", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...body }) });
    const payload = await res.json().catch(() => null);
    return Boolean(res.ok && payload?.ok);
  };
  const purgeOne = async (id: string) => {
    const res = await fetch("/api/admin-v2/admin-tasks", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const payload = await res.json().catch(() => null);
    return Boolean(res.ok && payload?.ok);
  };
  /** 일괄 실행 — 한 건씩 차례로(서버 API 가 단건이라). 끝나면 성공/실패 건수를 한 번에 알린다(NN/g ③). */
  const runBulk = async (items: AdminIssueTask[], label: string, doOne: (id: string) => Promise<boolean>) => {
    if (items.length === 0) return;
    setSaving(true);
    let ok = 0; let fail = 0;
    try {
      for (const t of items) {
        const id = clean(t.id);
        if (!id) { fail += 1; continue; }
        if (await doOne(id)) ok += 1; else fail += 1;
      }
    } finally {
      setSaving(false);
    }
    setIssuePage(1);
    setReloadKey((value) => value + 1);   // 표가 바뀌므로 선택도 같이 비워진다(위 useEffect)
    window.dispatchEvent(new Event("ruru-admin-task-updated"));
    showAdminToast(`${label} ${ok}건 완료${fail > 0 ? ` · ${fail}건 실패` : ""}`, fail > 0 ? "warning" : "success");
  };

  const bulkResolve = async () => {
    const items = selectedTasks.filter((t) => !isDeleted(t) && !isResolved(t));
    if (items.length === 0) { showAdminToast("해결완료로 바꿀 미해결 건이 선택되지 않았어요."); return; }
    if (items.some(isRefundKindTask)) {
      showAdminToast("환불·반품·교환 건은 금액과 실제 처리 여부를 개별 확인한 뒤 해결완료해 주세요. 선택한 건은 아직 변경하지 않았습니다.", "warning");
      return;
    }
    const ok = await showAdminConfirm(`선택한 ${items.length}건을 해결완료 처리할까요?`, { title: "일괄 해결완료", confirmText: `${items.length}건 해결완료`, cancelText: "그만두기", tone: "info" });
    if (!ok) return;
    await runBulk(items, "해결완료", (id) => patchOne(id, { action: "resolve", resolved_note: "고객관리에서 일괄 해결완료" }));
  };
  const bulkUnresolve = async () => {
    const items = selectedTasks.filter((t) => !isDeleted(t) && isResolved(t));
    if (items.length === 0) { showAdminToast("미해결로 되돌릴 해결 건이 선택되지 않았어요."); return; }
    const ok = await showAdminConfirm(`선택한 ${items.length}건을 미해결로 되돌릴까요?`, { title: "일괄 미해결로", confirmText: `${items.length}건 미해결로`, cancelText: "그만두기", tone: "warning" });
    if (!ok) return;
    await runBulk(items, "미해결로", (id) => patchOne(id, { action: "restore", resolved_note: "고객관리에서 일괄 미해결로" }));
  };
  const bulkDelete = async () => {
    // [2026-09-27] 삭제 = 이슈 카드만 「삭제함」 이동(포인트·반품기록 무관). 반품 건 예외 없음.
    const items = selectedTasks.filter((t) => !isDeleted(t));
    if (items.length === 0) { showAdminToast("삭제할 건이 선택되지 않았어요.", "warning"); return; }
    const ok = await showAdminConfirm(
      `선택한 ${items.length}건을 삭제할까요?\n\n「삭제함」 탭으로 옮겨져서 언제든 되살릴 수 있어요.`,
      { title: "일괄 삭제", confirmText: `${items.length}건 삭제`, cancelText: "그만두기", tone: "warning" },
    );
    if (!ok) return;
    await runBulk(items, "삭제", async (id) => { const ok = await patchOne(id, { action: "hide", resolved_note: "고객관리에서 일괄 삭제" }); if (ok) await clearOrderReturnRecord(id); return ok; });
  };
  const bulkRestore = async () => {
    const items = selectedTasks.filter(isDeleted);
    if (items.length === 0) { showAdminToast("되살릴 건이 선택되지 않았어요."); return; }
    const fromReturnCancel = items.filter((t) => clean(t.resolved_note).startsWith("반품/교환 등록 취소")).length;
    const ok = await showAdminConfirm(
      `선택한 ${items.length}건을 되살릴까요?\n「진행 중」에서 다시 보입니다.` +
        (fromReturnCancel > 0 ? `\n\n⚠ ${fromReturnCancel}건은 «반품 등록 취소»로 삭제된 건이라 손님께 돌려드린 포인트·반품기록은 돌아오지 않고 이슈 줄만 되살아납니다.` : ""),
      { title: "일괄 되살리기", confirmText: `${items.length}건 되살리기`, cancelText: "그만두기", tone: "warning" },
    );
    if (!ok) return;
    await runBulk(items, "되살리기", (id) => patchOne(id, { action: "restore", resolved_note: "고객관리에서 일괄 되돌리기" }));
  };
  const bulkPurge = async () => {
    const items = selectedTasks.filter(isDeleted);
    if (items.length === 0) { showAdminToast("영구삭제할 건이 선택되지 않았어요."); return; }
    const ok = await showAdminConfirm(
      `선택한 ${items.length}건을 영구삭제할까요?\n\n이건 되돌릴 수 없습니다. 기록이 완전히 사라집니다.`,
      { title: "일괄 영구삭제", confirmText: `${items.length}건 영구삭제`, cancelText: "그만두기", tone: "danger" },
    );
    if (!ok) return;
    await runBulk(items, "영구삭제", purgeOne);
  };

  // ── [2026-09-23 사장님 요청] 「상품선택해서 했을 경우에는 상품 사진이 있는경우 같이 표시」 ──
  //   이슈에는 상품이 «글자»로만 남으므로 상품을 되찾아 사진을 붙인다. 화면에 보이는 페이지만.
  //     ① 새 이슈: raw_payload.items 에 상품 id 가 있다 → products 조회 1번으로 끝
  //     ② 옛 이슈: id 가 없다 → 주문번호로 orders 를 찾고, 「대상상품:」에 적힌 행만 고른다
  //        (pickIssueProductRows — 한 주문서의 다른 상품까지 딸려오면 엉뚱한 사진이 붙는다)
  //   ⚠ 읽기 전용. 사진 주소를 저장하지 않는다 — 상품 사진을 바꾸면 여기도 최신으로 따라온다.
  //   ⚠ 실패해도 목록은 그대로 뜬다. 사진은 «보조»다.
  const [issuePhotos, setIssuePhotos] = useState<Record<string, string[]>>({});
  const photoLookupKey = pageTasks
    .map((task, index) => {
      // [⑳ A] 추가상품(extra_items)의 productId 도 키에 넣어, 관련상품을 바꾸면 사진을 다시 불러온다.
      const extraIds = Array.isArray((task.raw_payload || {} as Record<string, unknown>).extra_items)
        ? ((task.raw_payload as Record<string, unknown>).extra_items as Record<string, unknown>[]).map((it) => clean(it.productId)).filter(Boolean).join(",")
        : "";
      return `${taskKey(task, index)}:${extractBodyField(task, "주문번호:")}:${extraIds}`;
    })
    .join("|");

  useEffect(() => {
    let stopped = false;
    if (pageTasks.length === 0) { setIssuePhotos({}); return; }

    (async () => {
      try {
        type Want = { key: string; rows: { productId: string; productName: string; color: string }[] };
        const wants: Want[] = [];
        const lookupCodes: string[] = [];
        const needOrderLookup: { key: string; code: string; target: string }[] = [];

        pageTasks.forEach((task, index) => {
          const key = taskKey(task, index);
          const raw = (task.raw_payload || {}) as { items?: unknown };
          const items = Array.isArray(raw.items) ? (raw.items as Record<string, unknown>[]) : [];

          if (items.length > 0) {
            wants.push({
              key,
              rows: items.map((it) => ({
                productId: clean(it.productId),
                productName: clean(it.productName),
                color: clean(it.color),
              })),
            });
            return;
          }

          const code = extractBodyField(task, "주문번호:");
          const target = extractBodyField(task, "대상상품:") || clean(task.related_product);
          // [⑳ A] '상품 지정 없음'은 대상 없음으로 본다 → 아래 추가상품(registered) 사진 경로로 내려감.
          if (code && target && target !== "상품 지정 없음") {
            needOrderLookup.push({ key, code, target });
            lookupCodes.push(code);
            return;
          }

          // [⑱ D] 대상 상품이 없는 기타 이슈 — 「추가한 등록상품」의 사진을 대신 붙인다(첫 등록상품).
          const extraItems = Array.isArray((task.raw_payload || {} as Record<string, unknown>).extra_items)
            ? ((task.raw_payload as Record<string, unknown>).extra_items as Record<string, unknown>[])
            : [];
          const regExtra = extraItems.filter((it) => clean(it.source) === "registered" && clean(it.productId));
          if (regExtra.length > 0) {
            wants.push({
              key,
              rows: regExtra.map((it) => ({
                productId: clean(it.productId),
                productName: clean(it.productName),
                color: clean(it.color),
              })),
            });
          }
        });

        // ② 옛 이슈 보충 — 주문번호로 한 번에
        if (lookupCodes.length > 0) {
          const { data } = await supabase
            .from("orders")
            .select("id, order_lookup_code, product_id, product_name, color, size, qty, is_deleted")
            .in("order_lookup_code", Array.from(new Set(lookupCodes)));
          if (stopped) return;

          const byCode = new Map<string, Record<string, unknown>[]>();
          for (const row of (data || []) as Record<string, unknown>[]) {
            if (row.is_deleted === true) continue;
            const code = clean(row.order_lookup_code);
            if (!code) continue;
            byCode.set(code, [...(byCode.get(code) || []), row]);
          }

          for (const need of needOrderLookup) {
            const picked = pickIssueProductRows(byCode.get(need.code) || [], need.target);
            if (picked.length === 0) continue;
            wants.push({
              key: need.key,
              rows: picked.map((row) => ({
                productId: clean(row.product_id),
                productName: clean(row.product_name),
                color: clean(row.color),
              })),
            });
          }
        }

        const productIds = Array.from(
          new Set(wants.flatMap((want) => want.rows.map((row) => row.productId)).filter(Boolean)),
        );
        if (productIds.length === 0) { if (!stopped) setIssuePhotos({}); return; }

        const { data: productRows } = await supabase.from("products").select("*").in("id", productIds);
        if (stopped) return;

        const byId = new Map<string, Record<string, unknown>>();
        for (const row of (productRows || []) as Record<string, unknown>[]) {
          byId.set(clean((row as { id?: unknown }).id), row);
        }

        const next: Record<string, string[]> = {};
        for (const want of wants) {
          const urls: string[] = [];
          for (const row of want.rows) {
            const productRow = byId.get(row.productId);
            if (!productRow) continue;
            // 사진 고르는 규칙은 주문상세와 같은 공용 함수 하나만 쓴다(엉뚱한 사진 금지)
            const found = resolveOrderItemPhoto(productRow, { productName: row.productName, color: row.color });
            if (found.url && !urls.includes(found.url)) urls.push(found.url);
          }
          if (urls.length > 0) next[want.key] = urls;
        }
        setIssuePhotos(next);
      } catch {
        if (!stopped) setIssuePhotos({});   // 사진은 보조 — 실패해도 목록은 정상
      }
    })();

    return () => { stopped = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoLookupKey]);

  const [issuePhotoPreview, setIssuePhotoPreview] = useState("");

  const closeAdd = () => setShowMemoAdd(false);

  // 탭 「+ 고객이슈 등록」 제출 — IssueRegisterModal(orderContext 없음)에서 넘어온 폼으로 admin-tasks 생성(포인트 무접촉).
  const saveIssueMemo = async (data: IssueRegisterSubmit) => {
    const memo = cleanMultiline(data.memo);

    if (!memo) {
      showAdminToast("고객이슈 메모 내용을 입력해주세요.");
      return;
    }

    setSaving(true);

    try {
      const nickname = clean(data.nickname);
      const name = clean(data.name);
      const phone = clean(data.phone);
      const issueTypes = data.taskTypes.length > 0 ? data.taskTypes : ["general"];
      const titleName = nickname || name || phone || "수동메모";

      const response = await fetch("/api/admin-v2/admin-tasks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          task_type: issueTypes[0] || "general",
          title: `[고객이슈] ${titleName}`,
          body: memo,
          customer_name: name,
          customer_nickname: nickname,
          priority: data.priority || "normal",
          source: "admin-live-customers",
          raw_payload: {
            nickname,
            name,
            phone,
            issue_types: issueTypes,
            memo,
            source: "admin-live-customers",
          },
        }),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.message || "고객이슈 메모 추가 실패");
      }

      // [⑱ E] 기타 이슈 「관련 상품」 — 생성 후 받은 task 로 patchIssueTask 보강(「추가상품:」 메타·extra_items).
      const extraItems = data.mode === "etc" ? (data.extraItems || []) : [];
      if (extraItems.length > 0 && payload?.task) {
        const r = await patchIssueTask(payload.task as Record<string, unknown>, { issueTypeKey: "general", memo, extraItems });
        if (!r.ok) showAdminToast(r.message || "관련 상품 저장 실패", "error");
      }

      closeAdd();
      setActiveTab("open");
      setIssuePage(1);
      setReloadKey((value) => value + 1);
      window.dispatchEvent(new Event("ruru-admin-task-updated"));
      showAdminToast("고객이슈 메모를 추가했습니다.");
    } catch (error) {
      showAdminToast(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const resolveIssueTask = async (task: AdminIssueTask) => {
    // [2026-12-08] 규칙은 lib/issueActions 한 곳(주문상세와 같은 코드). 성공하면 목록만 새로 읽음.
    if (!(await resolveIssueWithLedger(task))) return;
    setIssuePage(1);
    setReloadKey((value) => value + 1);
  };

  // [2026-09-27] 고객이슈 「삭제」는 이슈 카드만 「삭제함」으로. 포인트·반품기록은 주문상세 「반품 취소」에서만 되돌린다.

  // [2026-09-24 사장님 요청] 「지운건은 뭐 삭제 기능도 없고」
  //   ⚠ 되돌릴 수 없다. 서버는 status='deleted' 인 줄만 지운다(살아있는 이슈는 실수로도 안 지워진다).
  const purgeIssueTask = async (task: AdminIssueTask) => {
    const id = clean(task.id);
    if (!id) return;

    const who = getNickname(task) || getName(task) || "이 건";
    const ok = await showAdminConfirm(
      `${who} 건을 영구삭제할까요?\n\n이건 되돌릴 수 없습니다. 기록이 완전히 사라집니다.`,
      { title: "영구삭제", confirmText: "영구삭제", cancelText: "그만두기", tone: "danger" },
    );
    if (!ok) return;

    setSaving(true);
    try {
      const response = await fetch("/api/admin-v2/admin-tasks", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        showAdminToast("영구삭제 실패\n" + (payload?.message || "알 수 없는 오류"), "error");
        return;
      }
      setReloadKey((value) => value + 1);
      window.dispatchEvent(new Event("ruru-admin-task-updated"));
      showAdminToast("영구삭제했습니다.", "success");
    } finally {
      setSaving(false);
    }
  };

  // [2026-09-25 사장님] 「전체 비우기」 버튼 제거 — 삭제함 탭은 머리줄 전체선택 → 「이 탭 N건 전체 선택」 → 일괄 영구삭제(bulkPurge)로 대체.

  const restoreIssueTask = async (task: AdminIssueTask, silent = false) => {
    const id = clean(task.id);
    if (!id) return false;

    // ⚠ «반품 등록 취소»로 지운 건은 포인트가 이미 손님께 돌아갔고 반품기록도 지워졌다.
    //   이슈만 되살리면 화면과 실제가 어긋나므로, 무엇이 안 돌아오는지 분명히 알리고 확인받는다.
    if (clean(task.resolved_note).startsWith("반품/교환 등록 취소")) {
      const ok = await showAdminConfirm(
        "이 건은 «반품 등록 취소»로 삭제한 건입니다.\n\n" +
          "되살려도 다음은 자동으로 돌아오지 않습니다:\n" +
          "· 손님께 돌려드린 포인트\n" +
          "· 주문의 반품/교환 기록\n\n" +
          "고객이슈 줄만 다시 보이게 할까요?\n(반품을 다시 잡으시려면 주문상세에서 새로 등록해주세요)",
        { title: "되살리기", confirmText: "이슈만 되살리기", cancelText: "취소", tone: "warning" },
      );
      if (!ok) return false;
    }

    const response = await fetch("/api/admin-v2/admin-tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "restore", resolved_note: "고객관리에서 되돌리기" }),
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload?.ok) {
      showAdminToast("되돌리기 실패\n" + (payload?.message || "알 수 없는 오류"), "error");
      return false;
    }

    setReloadKey((value) => value + 1);
    window.dispatchEvent(new Event("ruru-admin-task-updated"));
    if (!silent) {
      showAdminToast("고객이슈를 되돌렸습니다. 「진행 중」에서 다시 보입니다.", "success");
    }
    return true;
  };

  /** 미해결 줄에서 «잘못 등록된 건» 지우기 */
  const deleteIssueTask = async (task: AdminIssueTask) => {
    const id = clean(task.id);
    if (!id) {
      showAdminToast("삭제할 고객이슈 ID가 없습니다.");
      return;
    }

    const who = getNickname(task) || getName(task) || "이 고객";

    // [2026-09-27 사장님 확정] 「삭제」 = 이슈 카드만 「삭제함」으로 이동. 포인트는 절대 안 건드린다.
    //   반품을 없던 일로 되돌리기(포인트 반환)는 주문상세의 「반품 취소」에서만.
    // [2026-10-22 사장님] 주문상세의 반품 기록 «메모»(orders.return_*)는 같이 정리(표시 전용 칸·최신 이슈일 때만).
    const ok = await showAdminConfirm(
      `${who} 님의 고객이슈를 삭제할까요?\n\n「삭제함」 탭으로 옮겨져서 언제든 되살릴 수 있어요.\n주문상세의 반품 기록 표시도 같이 지워져요(포인트는 그대로).`,
      { title: "고객이슈 삭제", confirmText: "삭제", cancelText: "그만두기", tone: "warning" },
    );
    if (!ok) return;

    setSaving(true);
    try {
      const response = await fetch("/api/admin-v2/admin-tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "hide", resolved_note: "고객관리에서 삭제" }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        showAdminToast("삭제 실패\n" + (payload?.message || "알 수 없는 오류"), "error");
        return;
      }

      await clearOrderReturnRecord(id); // [2026-10-22] 주문상세 반품 기록 메모도 함께(포인트 무접촉)
      setIssuePage(1);
      setReloadKey((value) => value + 1);
      window.dispatchEvent(new Event("ruru-admin-task-updated"));
      setUndoTarget(task);      // 5초 동안 «되돌리기» 띠를 띄운다
    } finally {
      setSaving(false);
    }
  };

  // [②] 고객이슈(admin-tasks) 유형·메모 저장 — 「처리」 창의 「저장」이 호출. 성공 여부 반환(창은 안 닫음).
  //   ⚠ 메타줄(전화번호·주문번호·대상상품·닉네임…) 보존 — body 통째 덮어쓰기 금지(mergeIssueBody).
  const patchIssueFields = async (
    task: AdminIssueTask,
    issueTypeKey: string,
    memoRaw: string,
    items?: Array<{ productId: string; productName: string; color: string; size: string; qty: number }>,
    extraItems?: IssueExtraItem[],
    vendorReturn?: { needed: boolean; name: string },
    more?: { important?: boolean; photos?: string[]; exchangeItems?: Array<{ productId: string; productName: string; color: string; size: string; qty: number }> },
  ): Promise<boolean> => {
    const id = clean(task.id);
    if (!id) { showAdminToast("고객이슈 ID가 없습니다.", "error"); return false; }
    // [⑰] 저장(fetch·메타줄·items 규칙)은 공용 lib patchIssueTask 로 통일. Rail 은 성공 시 목록 갱신만.
    const r = await patchIssueTask(task, { issueTypeKey, memo: memoRaw, items, exchangeItems: more?.exchangeItems, extraItems, vendorReturn, important: more?.important, photos: more?.photos });
    if (!r.ok) { showAdminToast(r.message || "고객이슈 저장 실패", "error"); return false; }
    setIssuePage(1);
    setReloadKey((value) => value + 1);
    window.dispatchEvent(new Event("ruru-admin-task-updated"));
    return true;
  };

  return (
    <aside className="flex flex-col">
        {/* [2026-09-21 사장님] 「고객 이슈 내용 등록 등…」
            예전엔 오른쪽 끝에 「+ 메모」 두 글자만 떠 있어, 이게 «새 고객이슈를 적는 곳»인지 알 수 없었다.
            (누르면 열리는 창 제목은 「고객이슈 메모 추가」다 — 버튼 이름이 창 이름과 달랐다)
            → 왼쪽에 이 화면이 뭘 하는 곳인지 한 줄, 버튼 이름도 창과 같게 맞춘다. */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {/* [2026-11-26 VER3 시안] 상태 칩 = 해야 할 일 · 끝난 일 · 삭제함, 검색·등록을 같은 줄로 */}
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="고객이슈 상태">
            {([
              ["open", "진행 중", openCount],
              ["money", "돈 보낼 것", moneyLeftIds.size],
              ["vendor", "반납할 것", vendorPendingIds.size],
              ["resolved", "완료", resolvedCount],
              ["deleted", "삭제함", deletedTasks.length],
            ] as const).filter(([key, , count]) => (key !== "vendor" && key !== "money") || count > 0 || activeTab === key).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => { setActiveTab(key as IssueTab); setSortMode(""); setIssuePage(1); }}
                className={`h-10 rounded-full border px-4 text-[14px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ink ${activeTab === key ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:bg-surface-2"}`}
              >
                {label} <span className="tabular-nums">{count}</span>
              </button>
            ))}
          </div>

          <label className="relative ml-auto flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-3 focus-within:border-ink sm:max-w-[320px]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="shrink-0 text-ink-mute"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              type="text"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="닉네임 · 이름 · 주문번호 · 상품"
              aria-label="고객이슈 찾기"
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-mute"
            />
            {keyword ? (
              <button
                type="button"
                onClick={() => setKeyword("")}
                aria-label="검색어 지우기"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-line text-[13px] font-bold text-ink-soft"
              >
                ×
              </button>
            ) : null}
          </label>

          <button
            type="button"
            onClick={() => setShowMemoAdd(true)}
            className="h-10 rounded-lg bg-ink px-4 text-[14px] font-bold text-white transition hover:opacity-90"
          >
            + 등록
          </button>

          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            aria-label="새로고침"
            className="h-10 rounded-lg px-2 text-[13px] font-semibold text-ink-soft hover:bg-surface-2"
          >
            <span className="max-md:hidden">새로고침</span><span aria-hidden className="text-[18px] md:hidden">↻</span>
          </button>
        </div>

      {/* [2026-09-23] 지운 직후 «되돌리기» 띠 — 5초. 놓쳐도 「지운 건」 탭에서 되살릴 수 있다. */}
      {undoTarget ? (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-ok-tx/35 bg-ok-bg px-3 py-2">
          <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-ok-tx">
            {getNickname(undoTarget) || getName(undoTarget) || "고객이슈"} 건을 삭제했습니다 · 「삭제함」 탭에 있어요
          </span>
          <button
            type="button"
            onClick={() => { const t = undoTarget; setUndoTarget(null); void restoreIssueTask(t); }}
            className="h-9 shrink-0 rounded-lg bg-[var(--color-ok-tx)] px-3 text-[12px] font-black text-white hover:opacity-90"
          >
            되돌리기
          </button>
        </div>
      ) : null}

      {/* ── 유형 칩 (숫자 = 지금 칸 안 건수). 켜져 있으면 「초기화」 ── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {ISSUE_FILTER_CHIPS.map(([key, label]) => {
            const on = typeFilter === key;
            return (
              <button
                key={key || "all"}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={`h-9 rounded-full border px-3 text-[13px] font-semibold ${
                  on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:bg-surface-2"
                }`}
              >
                {label} <span className="tabular-nums">{typeCounts[key || "all"] ?? 0}</span>
              </button>
            );
          })}
        </div>

        <select
          value={effectiveSort}
          onChange={(e) => setSortMode(e.target.value as "oldest" | "newest")}
          aria-label="정렬"
          className="ml-auto h-9 rounded-lg border border-line bg-surface px-2 text-[13px] font-semibold text-ink outline-none focus-visible:border-ink max-sm:h-11"
        >
          <option value="oldest">{activeTab === "resolved" ? "완료 오래된 순" : "오래된 순"}</option>
          <option value="newest">{activeTab === "resolved" ? "최근 완료순" : "최근 등록순"}</option>
        </select>

        {filterOn ? (
          <button
            type="button"
            onClick={() => { setKeyword(""); setTypeFilter(""); }}
            className="h-9 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2"
          >
            초기화
          </button>
        ) : null}

      </div>

      {filterOn ? (
        <div className="mt-2 text-[12px] font-bold text-ink-mute">
          찾은 결과 {visibleTasks.length.toLocaleString("ko-KR")}건
          {clean(keyword) ? ` · 검색 「${clean(keyword)}」` : ""}
          {typeFilter ? ` · 유형 「${getIssueTypeLabel(typeFilter)}」` : ""}
        </div>
      ) : null}

      {/* [2026-09-25] 일괄 작업 바 — 선택했을 때만 나타난다(NN/g ②). 표 바로 위, 「N건 선택」 + 탭에 맞는 버튼(Helios). */}
      {selectedIds.size > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2">
          <span className="text-[13px] font-bold text-ink">{selectedIds.size}건 선택</span>
          {canSelectWholeTab ? (
            <button type="button" onClick={selectWholeTab} className="h-8 rounded-lg px-2 text-[12px] font-semibold text-ink underline underline-offset-2 hover:bg-surface">이 탭 {visibleTasks.length.toLocaleString("ko-KR")}건 전체 선택</button>
          ) : null}
          <button type="button" onClick={clearSelection} className="h-8 rounded-lg px-2 text-[12px] font-black text-ink-soft hover:bg-surface">선택 해제</button>
          {/* [2026-09-26] 교환·환불 건 대상 — 이체 목록 복사(계좌이체·금액 있는 건, 이때만 전체 계좌)·엑셀(계좌 뒷4만) */}
          <button type="button" onClick={copyTransferListBulk} className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink hover:bg-surface-2">이체 목록 복사</button>
          <button type="button" onClick={downloadRefundExcel} className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] font-black text-ink-soft hover:bg-surface-2">엑셀</button>
          <div className="ml-auto flex items-center gap-1.5">
            {activeTab === "deleted" ? (
              <>
                <button type="button" onClick={bulkPurge} disabled={saving} className={`${SUB_BTN} text-danger-tx hover:bg-danger-bg`}>{saving ? "처리중…" : "영구삭제"}</button>
                <button type="button" onClick={bulkRestore} disabled={saving} className={`${MAIN_BTN} bg-ink text-white`}>{saving ? "처리중…" : "되살리기"}</button>
              </>
            ) : activeTab === "resolved" ? (
              <>
                <button type="button" onClick={bulkDelete} disabled={saving} className={`${SUB_BTN} text-danger-tx hover:bg-danger-bg`}>{saving ? "처리중…" : "삭제"}</button>
                <button type="button" onClick={bulkUnresolve} disabled={saving} className={`${MAIN_BTN} border border-line bg-surface text-ink-soft hover:bg-surface-2`}>{saving ? "처리중…" : "미해결로"}</button>
              </>
            ) : (
              <>
                <button type="button" onClick={bulkDelete} disabled={saving} className={`${SUB_BTN} text-danger-tx hover:bg-danger-bg`}>{saving ? "처리중…" : "삭제"}</button>
                <button type="button" onClick={bulkResolve} disabled={saving} className={`${MAIN_BTN} bg-ink text-white`}>{saving ? "처리중…" : "해결완료"}</button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* [2026-09-21] 표 머리글 — 어느 칸이 무엇인지 한 번만 적어두면 줄마다 「닉네임:」 같은 라벨이 필요 없다.
          예전 카드가 길었던 이유의 절반이 줄마다 반복되던 라벨이었다. */}
      <div className={`${selectedIds.size > 0 ? "mt-2" : "mt-4"} min-h-0 flex-1 overflow-y-auto overflow-x-auto rounded-xl border border-line max-md:rounded-none max-md:border-x-0`}>
        {loading ? (
          <div className="bg-surface-2 p-6 text-center text-sm font-black text-ink-mute">
            고객이슈 불러오는 중...
          </div>
        ) : visibleTasks.length === 0 ? (
          <div className="bg-surface-2 p-6 text-center text-sm font-black text-ink-mute">
            표시할 고객이슈가 없습니다.
          </div>
        ) : (
          <div className="min-w-0 xl:min-w-[820px]">
            <div className={`sticky top-0 z-10 grid ${ISSUE_GRID} items-center gap-x-3 border-b border-line bg-surface-2 px-3 py-2 text-[12px] font-semibold text-ink-mute`}>
              {/* 전체선택 = 이 페이지 전부. 일부만 켜져 있으면 ▪(indeterminate) */}
              <label className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg hover:bg-surface" title={allOnPageSelected ? "이 페이지 전체 선택 해제" : "이 페이지 전체 선택"}>
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allOnPageSelected}
                  onChange={toggleSelectAllOnPage}
                  aria-label="이 페이지 전체 선택"
                  className="h-[18px] w-[18px] cursor-pointer accent-[var(--color-ink)] outline-none focus-visible:ring-2 focus-visible:ring-ink"
                />
              </label>
              <span className="xl:hidden">이 페이지 전체 선택</span>
              <div className="hidden xl:block">유형</div>
              <div className="hidden xl:block">손님</div>
              <div className="hidden xl:block">무엇을</div>
              <div className="hidden text-right xl:block">금액</div>
              <div className="hidden xl:block" />
            </div>
            {pageTasks.map((task, index) => (
            <IssueCard
              key={taskKey(task, index)}
              task={task}
              index={index}
              selected={selectedIds.has(clean(task.id))}
              onToggleSelect={toggleSelect}
              photos={issuePhotos[taskKey(task, index)] || []}
              onPhotoZoom={setIssuePhotoPreview}
              onProcess={openProcess}
              opening={!!openingTaskId && openingTaskId === clean(task.id)}
              onPull={openPull}
              onStep={markIssueStep}
              onToggleImportant={toggleIssueImportant}
              checklist={checklistOf(task)}
              onCheck={checkIssue}
              onResolve={resolveIssueTask}
              onRestore={(t) => { void restoreIssueTask(t); }}
              onUnresolve={(t) => { void restoreIssueTask(t, true).then((ok) => { if (ok) showAdminToast("미해결로 되돌렸습니다.", "success"); }); }}
              onPurge={purgeIssueTask}
              busy={saving}
              ledgerInfo={primaryByOrder[extractBodyField(task, "주문번호:")] || null}
              isRepresentativeIssue={(() => { const pr = primaryByOrder[extractBodyField(task, "주문번호:")]; return !!pr && clean(pr.admin_task_id) === clean(task.id); })()}
              repIssueDate={(primaryByOrder[extractBodyField(task, "주문번호:")]?.created_at) || ""}
              amount={amountByTask[clean(task.id)] || null}
            />
          ))}
          </div>
        )}
      </div>

      {refundModalItem ? (
        <RefundProcessModal
          item={refundModalItem}
          openedFromOtherIssue={refundModalMeta.openedFromOther}
          repIssueDate={refundModalMeta.repDate}
          issueTypesInitial={processTask ? getIssueTypes(processTask) : []}
          issueBodyMemo={processTask ? getFullMemo(processTask) : ""}
          extraInitial={processTask ? (((processTask.raw_payload as Record<string, unknown> | null)?.extra_items as IssueExtraItem[]) || []) : []}
          vendorReturnInitial={processTask ? issueVendorReturn(processTask) : undefined}
          stepTask={processTask as unknown as Record<string, unknown> | null}
          onSaveIssue={processTask ? async ({ issueType, memo, items, exchangeItems, extraItems, vendorReturn, important, photos }) => {
            const key = issueKindTaskType(issueType);
            return patchIssueFields(processTask, key, memo, items, extraItems, vendorReturn, { important, photos, exchangeItems });
          } : undefined}
          onDelete={processTask ? () => { const t = processTask; setRefundModalItem(null); setProcessTask(null); void deleteIssueTask(t); } : undefined}
          onResolve={processTask && !isResolved(processTask) && !isDeleted(processTask) ? () => { const t = processTask; setRefundModalItem(null); setProcessTask(null); void resolveIssueTask(t); } : undefined}
          onClose={() => { setRefundModalItem(null); setProcessTask(null); }}
          onSaved={() => { setRefundModalItem(null); setProcessTask(null); setRefundReloadTick((v) => v + 1); setReloadKey((v) => v + 1); window.dispatchEvent(new Event("ruru-admin-task-updated")); }}
        />
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-2 p-2">
        <div className="text-xs font-black text-ink-mute">
          현재페이지 {pageTasks.length.toLocaleString("ko-KR")}건 · 전체 {visibleTasks.length.toLocaleString("ko-KR")}건
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="h-9 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-black text-ink-soft">
            {issuePageSize}개씩 보기
          </div>

          <button
            type="button"
            onClick={() => setIssuePage(Math.max(1, safeIssuePage - 1))}
            disabled={safeIssuePage <= 1}
            className="h-9 rounded-xl border border-line bg-surface px-3 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:opacity-40"
          >
            이전
          </button>

          <div className="ru-badge ru-badge-rose h-9 px-3 py-2">
            {safeIssuePage} / {issueTotalPages}
          </div>

          <button
            type="button"
            onClick={() => setIssuePage(Math.min(issueTotalPages, safeIssuePage + 1))}
            disabled={safeIssuePage >= issueTotalPages}
            className="h-9 rounded-xl border border-line bg-surface px-3 text-xs font-black text-ink-soft hover:bg-surface-2 disabled:opacity-40"
          >
            다음
          </button>
        </div>
      </div>

      <IssueRegisterModal
        open={showMemoAdd}
        onClose={closeAdd}
        saving={saving}
        customerOptions={customerOptions}
        onSubmit={saveIssueMemo}
      />


      {/* [2026-09-23] 상품 사진 크게 보기 — 주문상세와 같은 방식(배경 아무 데나 누르면 닫힘) */}
      {pullTask ? (() => {
        const code = extractBodyField(pullTask, "주문번호:");
        const meta = linesByOrder[code];
        const lines = meta?.lines || [];
        const matched = new Set(matchIssueLines(pullTask, lines, primaryByOrder[code], "exchange").map((l) => clean(l.id)));
        const typeLabel = getIssueTypes(pullTask).map(getIssueTypeLabel).filter(Boolean).join("·");
        return (
          <PickingPullModal
            orderNo={code}
            nickname={getNickname(pullTask)}
            name={getName(pullTask)}
            orderedAt={meta?.orderDate || null}
            lines={lines.map((l) => ({ id: clean(l.id), productName: clean(l.product_name) || "상품", option: [clean(l.color), clean(l.size)].filter((v) => v && v !== "없음").join(" / "), qty: Number(l.qty) || 1 }))}
            preselectIds={[...matched]}
            defaultReason={typeLabel === "교환" ? "교환 재발송" : `고객이슈${typeLabel ? ` ${typeLabel}` : ""}`}
            onClose={() => setPullTask(null)}
          />
        );
      })() : null}
      {issuePhotoPreview ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--color-ink)]/70 p-6"
          onClick={() => setIssuePhotoPreview("")}
          role="button"
          tabIndex={-1}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={issuePhotoPreview}
            alt="상품 사진 크게 보기"
            className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl"
          />
        </div>
      ) : null}
    </aside>
  );
}
