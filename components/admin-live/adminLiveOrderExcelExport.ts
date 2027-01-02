import { showAdminToast } from "@/lib/adminToast";
import { isPickPullKind, pickPullBadgeText } from "@/lib/orderPickPull";
import { formatOrderOptionText, stripNoneOptionParts } from "@/lib/orderOptionText";
import { compareOrderOptions } from "@/lib/orderOptionSort";
import ExcelJS from "exceljs";
import type { LiveOrder, LiveOrderItem } from "./types";
import { paymentStatusLabel } from "@/lib/orderLabels";
import { buildPickingExportRows, type PickingAttentionExportRow } from "@/lib/orderPickingExportRows";

type ExportMeta = {
  filterLabel: string;
  /** [2026-12-13] 사무실·별도 재고로 챙긴 줄 — 「챙김」 칸에 ✓ 대신 「사무실」(창고 판매분과 구분) */
  officeItemIds?: Set<string>;
  /** [2026-10-23] 진행 중 교환 — 주문 행 id → 「교환: A XS → S」(lib/exchangeMarks). 송장 상품명에 붙인다 */
  exchangeByItemId?: Map<string, string>;
  /** [2026-12-08] 이 주문 메모 — 주문 열쇠(묶음 id·주문번호) → 메모 한 줄. 송장 상품명 맨 끝에 「[메모: …]」 */
  memoByOrderKey?: Map<string, string>;
  /** [2027-01-02] 손님이 금액을 직접 적는 상품(낙찰상품 등) 줄 id — 송장 상품명 뒤에 「[금액 N원]」 */
  directPriceItemIds?: Set<string>;
  // [2026-09-20] 물건챙기기 엑셀 줄 순서 — 팝업 화면과 같게. product: 상품명→색상→사이즈→시간 / nickname: 닉네임→시간 / time: 시간
  rowOrder?: "product" | "nickname" | "time";
  visibleItemIds?: string[];
  attentionItemIds?: string[];
  exceptions?: import("@/lib/orderPickingExceptions").PickingExceptionRow[];
  cancellations?: import("@/lib/orderPickingExceptions").PickingCancellationRow[];
  /** [2026-11-25] 이벤트 선물 빼고 2개 이상(수량 포함) 산 손님 — 닉네임 칸을 손님마다 다른 연한 색으로 (표시 전용) */
  colorMultiBuyers?: boolean;
  /** [2026-11-26] 방송 목록(시작~종료). 있으면 「방송」 칸을 붙이고, 방송이 2개 이상 섞이면 방송마다 시트를 따로 만든다 — 자정 넘긴 방송 대조용 */
  broadcastRanges?: PickBroadcastRange[];
};

export type PickBroadcastRange = { id: string; title: string; startedAt: string | null; endedAt: string | null; deleted?: boolean };

const KST_WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
function kstDayLabel(iso: string | null | undefined): { key: string; label: string } {
  const t = new Date(String(iso || "")).getTime();
  if (!Number.isFinite(t)) return { key: "", label: "" };
  const d = new Date(t + 9 * 3600_000);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0"), dd = String(d.getUTCDate()).padStart(2, "0");
  return { key: `${d.getUTCFullYear()}-${mm}-${dd}`, label: `${mm}.${dd}(${KST_WEEKDAYS[d.getUTCDay()]})` };
}

/**
 * [2026-11-26 사장님 「방송이 자정 넘어가면 기간 엑셀에서 날짜로 거를 때 꼬인다」] 주문 → 어느 방송 몫인지.
 *   관리자 방송별 보기와 같은 기준: ①다른 출고로 옮긴 줄이면 옮긴 곳 ②주문에 적힌 방송 ③방송 시간 안에 들어온 주문(방송 기록이 빈 주문)
 *   ④그 밖은 주문 날짜의 쇼핑몰 주문. 날짜가 아니라 방송으로 묶으니 새벽 1시 주문도 전날 시작한 방송 몫이다.
 */
export function pickBroadcastGroup(order: Pick<LiveOrder, "broadcastId" | "createdAt" | "pickPull">, ranges: readonly PickBroadcastRange[]): { key: string; label: string; sort: string } {
  const byId = (id: string) => ranges.find((r) => r.id === id);
  const fromRange = (r: PickBroadcastRange) => { const day = kstDayLabel(r.startedAt); return { key: `b:${r.id}`, label: `${day.label} ${r.title}`.trim(), sort: `${r.startedAt || ""}` }; };
  const pull = order.pickPull;
  if (pull) {
    const bid = String(pull.broadcastId ?? "").trim();
    const r = bid ? byId(bid) : undefined;
    if (r) return fromRange(r);
    const day = kstDayLabel(`${pull.pulledFor}T12:00:00+09:00`);
    return { key: `s:${day.key}`, label: `${day.label} 쇼핑몰 주문`, sort: `${day.key}T23:59` };
  }
  const own = order.broadcastId ? byId(String(order.broadcastId)) : undefined;
  if (own) return fromRange(own);
  const t = new Date(String(order.createdAt || "")).getTime();
  if (Number.isFinite(t)) {
    const inside = ranges.filter((r) => { const a = new Date(String(r.startedAt || "")).getTime(); const b = r.endedAt ? new Date(r.endedAt).getTime() : Date.now(); return Number.isFinite(a) && t >= a && t <= b; });
    const pick = inside.find((r) => !r.deleted) || inside[0];
    if (pick) return fromRange(pick);
  }
  const day = kstDayLabel(order.createdAt);
  return { key: `s:${day.key}`, label: `${day.label} 쇼핑몰 주문`.trim(), sort: `${day.key}T23:59` };
}

/** 엑셀 시트 이름 — 31자·금지 글자(: \ / ? * [ ]) 빼고, 같은 이름이면 (2) */
function safeSheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[:\\/?*\[\]]/g, " ").replace(/\s+/g, " ").trim() || "방송").slice(0, 28);
  let out = base; let n = 2;
  while (used.has(out)) out = `${base.slice(0, 25)} (${n++})`;
  used.add(out);
  return out;
}

/** [2026-11-25] 이벤트 선물 줄 — 룰렛 당첨 연결이 있거나, 0원이면서 이름에 이벤트·선물·당첨·사은품. (최근 선물 줄은 연결 없이 0원 「이벤트 당첨자」 등으로 들어감 — 실데이터 확인) */
export function isEventGiftItem(item: Pick<LiveOrderItem, "eventGiftWinnerId" | "productName"> & { amount?: number | null }): boolean {
  if (String(item.eventGiftWinnerId ?? "").trim()) return true;
  return Number(item.amount || 0) === 0 && /이벤트|선물|당첨|사은품/.test(String(item.productName || ""));
}

/** 닉네임 칸 색 — 미입금(분홍)·추가 작업(주황)과 겹치지 않는 연한 색 8개를 돌려 씀 */
export const MULTI_BUYER_COLORS = ["FFDBEAFE", "FFD1FAE5", "FFEDE9FE", "FFFEF9C3", "FFCCFBF1", "FFE0F2FE", "FFECFCCB", "FFE2E8F0"] as const;

type WorkbookRow = Array<string | number | null>;

const ROSEN_HEADER_COMBINED: WorkbookRow = [
  "수하인명",
  null,
  "수하인주소",
  "수하인전화번호",
  "수하인핸드폰번호",
  "택배수량",
  "택배운임",
  "운임구분",
  "품목명",
  null,
  "배송메세지",
  null,
];

const ROSEN_HEADER_SPLIT: WorkbookRow = [
  "수하인명",
  null,
  "수하인주소1",
  "수하인주소2",
  "수하인전화번호",
  "수하인핸드폰번호",
  "택배수량",
  "택배운임",
  "운임구분",
  "품목명",
  null,
  "배송메세지",
];

function clean(value: unknown) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function safeFileDate() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");
  return `${yyyy}${mm}${dd}_${hh}${mi}`;
}

function fullDateTime() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mi = String(now.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

function paymentLabel(order: LiveOrder) {
  // [2026-09-07] 관리자확인용 시트의 결제상태 글자 — lib/orderLabels 사전과 동일(로젠 업로드 시트에는 이 열이 없음)
  return paymentStatusLabel(order.paymentStatus);
}

function itemOption(item: LiveOrderItem) {
  // [2026-08-31 사장님 지시] 송장에도 "없음" 그대로 안 나가게 — 없음 숨기고 「사이즈 6」 표기
  return formatOrderOptionText(item.color, item.size) || stripNoneOptionParts(item.optionText);
}

function itemName(item: LiveOrderItem) {
  return clean(item.productName) || "상품명없음";
}

function itemQty(item: LiveOrderItem) {
  const qty = Number(item.qty || 0);
  return Number.isFinite(qty) && qty > 0 ? qty : 1;
}

function itemText(item: LiveOrderItem) {
  const option = itemOption(item);
  const name = itemName(item);
  const qty = itemQty(item);

  return option ? `${name}(${option}) x${qty}개` : `${name} x${qty}개`;
}

function totalQty(order: LiveOrder) {
  return (order.items || []).reduce((sum, item) => sum + itemQty(item), 0);
}

// 송장 만들 때만 잠깐 담아 두는 교환 표식(exportLiveOrdersForRosen 안에서 넣고 끝나면 비움)
let rosenExchange: Map<string, string> | undefined;
let rosenMemo: Map<string, string> | undefined;
let rosenDirectPrice: Set<string> | undefined;
function directPriceMark(it: LiveOrderItem): string {
  if (!rosenDirectPrice?.has(String(it.id))) return "";
  const unit = Number(it.unitPrice ?? 0) > 0 ? Number(it.unitPrice) : Math.round(Number(it.amount || 0) / itemQty(it));
  if (!(unit > 0)) return "";
  const qty = itemQty(it);
  return qty > 1 ? ` [금액 ${unit.toLocaleString("ko-KR")}원 x${qty} = ${(unit * qty).toLocaleString("ko-KR")}원]` : ` [금액 ${unit.toLocaleString("ko-KR")}원]`;
}
function itemSummary(order: LiveOrder, exchange: Map<string, string> | undefined = rosenExchange) {
  const items = order.items || [];
  // [2026-10-22 → 10-23 출고 넘기기] 넘겨받은 묶음이면 상품명 맨 앞에 「[넘겨받은 주문 10.18(토) · 사유]」 — 송장에서도 바로 알아보게
  const pullMark = order.pickPull && !order.pickPull.whole ? `[${pickPullBadgeText(order.createdAt, order.pickPull.reason)}] ` : "";
  if (!items.length) return pullMark + (clean(order.orderSummary) || "상품명없음 x1개");
  // 상품 전체 출력, 상품 사이는 #. [2026-10-22 사장님] 맨 끝 「(총 N개)」는 뺀다 — 로젠 상품명 칸에 자꾸 끼어 거슬림(총수량은 관리자확인용 시트 칸에 따로 있음).
  const memo = rosenMemo?.get(String(order.groupId || "")) || rosenMemo?.get(String(order.orderNo || "")) || "";
  return `${pullMark}${items.map((it) => { const ex = exchange?.get(String(it.id)); const base = itemText(it) + directPriceMark(it); return ex ? `${base} [${ex}]` : base; }).join(" # ")}${memo ? ` # [메모: ${memo}]` : ""}`;
}

// 수하인명/닉네임 칼럼 + 주소 뒤 "/닉네임" 에 쓰는 표시 이름: 유튜브 닉네임 우선(운영자가 방송 시청자와 매칭하는 기준).
//   없으면 받는사람/주문자명 fallback(옛 주문 호환).
function labelName(order: LiveOrder) {
  return clean(order.nickname || (order as any).recipientName || order.name || "");
}

function phoneText(order: LiveOrder) {
  // 받는사람 연락처 우선, 없으면 주문자 전화 — 옛 주문 호환.
  return clean((order as any).recipientPhone || order.phone);
}

function baseAddress(order: LiveOrder) {
  const row = order as LiveOrder & {
    address?: string | null;
    detailAddress?: string | null;
  };

  return [row.address, row.detailAddress].map(clean).filter(Boolean).join(" ");
}

function recipientAddress(order: LiveOrder) {
  const address = baseAddress(order);
  const nickname = labelName(order);

  if (!address) return nickname ? `/${nickname}` : "";
  if (!nickname) return address;

  return `${address} /${nickname}`;
}

function splitAddress(order: LiveOrder) {
  const row = order as LiveOrder & {
    address?: string | null;
    detailAddress?: string | null;
  };

  const nickname = labelName(order);
  const address1 = clean(row.address);
  const detail = clean(row.detailAddress);
  const address2Base = detail || "";
  const address2 = nickname
    ? [address2Base, `/${nickname}`].filter(Boolean).join(" ")
    : address2Base;

  if (!address1) {
    return {
      address1: recipientAddress(order),
      address2: "",
    };
  }

  return {
    address1,
    address2,
  };
}

function deliveryMemoText(order: LiveOrder) {
  // 로젠 K열 배송메세지는 고객이 주문서에 작성한 배송메모만 사용합니다.
  // 상품명, 관리자메모, 특이사항, 과거 상품메모는 절대 넣지 않습니다.
  return clean((order as LiveOrder & { deliveryMemo?: string | null }).deliveryMemo);
}

function rosenRowCombined(order: LiveOrder): WorkbookRow {
  const phone = phoneText(order);

  return [
    labelName(order),
    null,
    recipientAddress(order),
    phone,
    phone,
    1,
    2750,
    "010",
    itemSummary(order),
    null,
    deliveryMemoText(order),
    null,
  ];
}

function rosenRowSplit(order: LiveOrder): WorkbookRow {
  const phone = phoneText(order);
  const address = splitAddress(order);

  return [
    labelName(order),
    null,
    address.address1,
    address.address2,
    phone,
    phone,
    1,
    2750,
    "010",
    itemSummary(order),
    null,
    deliveryMemoText(order),
  ];
}

function addSheetMetaRows(title: string, meta: ExportMeta, rowCount: number): WorkbookRow[] {
  return [
    [title],
    [`필터조건: ${meta.filterLabel || "전체보기"}`],
    [`생성일시: ${fullDateTime()}`],
    [`대상건수: ${rowCount.toLocaleString("ko-KR")}건`],
    [],
  ];
}

function createWorkbook() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ruru-order-app";
  workbook.created = new Date();
  workbook.modified = new Date();
  return workbook;
}

function setColumnWidths(sheet: ExcelJS.Worksheet, widths: number[]) {
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
}

function styleRosenSheet(sheet: ExcelJS.Worksheet, rowCount: number, columnCount: number, splitAddress: boolean) {
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, rowCount), column: columnCount },
  };

  setColumnWidths(
    sheet,
    splitAddress
      ? [18, 8, 34, 26, 18, 18, 12, 12, 12, 48, 8, 34]
      : [18, 8, 48, 18, 18, 12, 12, 12, 48, 8, 34, 8]
  );

  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    row.height = rowNumber === 1 ? 22 : 24;

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const isLongTextColumn = splitAddress
        ? [3, 4, 10, 12].includes(colNumber)
        : [3, 9, 11].includes(colNumber);

      cell.alignment = {
        vertical: "middle",
        horizontal: rowNumber === 1 ? "center" : isLongTextColumn ? "left" : "center",
        wrapText: true,
      };

      if (rowNumber === 1) {
        cell.font = { bold: true };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFEFF6FF" },
        };
      }

      // 전화·핸드폰·운임구분 칸을 @(텍스트강제) 대신 General로 둠.
      // 값이 이미 문자열이라 앞자리 0은 유지되고, 택배 합배송(이름+연락처+주소) 인식이 정상화됨.
      // (원래 @ 형식이라 로젠 프로그램이 차수를 갈라 합포장이 안 묶이던 문제 해결)
    });
  });
}

function styleFilterSheet(sheet: ExcelJS.Worksheet, headerRowNumber: number, rowCount: number, columnCount: number) {
  sheet.views = [{ state: "frozen", ySplit: headerRowNumber }];
  sheet.autoFilter = {
    from: { row: headerRowNumber, column: 1 },
    to: { row: Math.max(headerRowNumber, rowCount), column: columnCount },
  };

  setColumnWidths(sheet, [18, 18, 16, 18, 44, 48, 10, 18, 24, 20, 34]);

  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.alignment = {
        vertical: "middle",
        horizontal: [5, 6, 11].includes(colNumber) ? "left" : "center",
        wrapText: true,
      };

      if (rowNumber === headerRowNumber) {
        cell.font = { bold: true };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFEFF6FF" },
        };
      }
    });
  });
}

function addRows(sheet: ExcelJS.Worksheet, rows: WorkbookRow[]) {
  rows.forEach((row) => sheet.addRow(row));
}

function appendRosenSheet(workbook: ExcelJS.Workbook, sheetName: string, rows: WorkbookRow[], splitAddress: boolean) {
  const sheet = workbook.addWorksheet(sheetName);
  addRows(sheet, rows);
  styleRosenSheet(sheet, rows.length, 12, splitAddress);
}

function appendRosenSheets(workbook: ExcelJS.Workbook, orders: LiveOrder[]) {
  const combinedRows: WorkbookRow[] = [ROSEN_HEADER_COMBINED, ...orders.map(rosenRowCombined)];
  const splitRows: WorkbookRow[] = [ROSEN_HEADER_SPLIT, ...orders.map(rosenRowSplit)];

  appendRosenSheet(workbook, "주소통합_제목필터", combinedRows, false);
  appendRosenSheet(workbook, "주소분리_제목필터", splitRows, true);
  appendRosenSheet(workbook, "엑셀파일첫행-제목있음", combinedRows, false);
  appendRosenSheet(workbook, "엑셀파일첫행-제목있음(주소1,2로분리)", splitRows, true);
}

function appendRosenCheckSheet(workbook: ExcelJS.Workbook, orders: LiveOrder[], meta: ExportMeta) {
  const headers = [
    "주문번호",
    "닉네임",
    "이름",
    "전화번호",
    "주소",
    "상품명",
    "총수량",
    "결제상태",
    "방송명",
    "배송메모",
  ];

  const rows: WorkbookRow[] = [
    ...addSheetMetaRows("택배송장 확인용", meta, orders.length),
    headers,
    ...orders.map((order) => [
      clean(order.orderNo || order.groupId || order.id),
      labelName(order),
      clean(order.name),
      phoneText(order),
      recipientAddress(order),
      itemSummary(order),
      totalQty(order),
      paymentLabel(order),
      clean(order.broadcastName),
      deliveryMemoText(order),
    ]),
  ];

  const sheet = workbook.addWorksheet("관리자확인용");
  addRows(sheet, rows);
  styleFilterSheet(sheet, 6, rows.length, headers.length);
}

async function writeWorkbook(workbook: ExcelJS.Workbook, fileName: string) {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

function isRosenExportExcluded(order: LiveOrder) {
  return order.excludeFromShipping === true;
}

function isPickingExportExcluded(order: LiveOrder) {
  return order.excludeFromPicking === true;
}

export async function exportLiveOrdersForRosen(orders: LiveOrder[], meta: ExportMeta) {
  rosenExchange = meta.exchangeByItemId;
  rosenMemo = meta.memoByOrderKey;
  rosenDirectPrice = meta.directPriceItemIds;
  try { await exportLiveOrdersForRosenInner(orders, meta); } finally { rosenExchange = undefined; rosenMemo = undefined; rosenDirectPrice = undefined; }
}

async function exportLiveOrdersForRosenInner(orders: LiveOrder[], meta: ExportMeta) {
  const exportOrders = orders.filter((order) => !isRosenExportExcluded(order));

  if (!exportOrders.length) {
    showAdminToast("내보낼 주문이 없습니다. 필터 조건을 확인해주세요.");
    return;
  }

  const workbook = createWorkbook();
  appendRosenSheets(workbook, exportOrders);
  appendRosenCheckSheet(workbook, exportOrders, meta);

  await writeWorkbook(workbook, `rozen_${safeFileDate()}.xlsx`);
}

export async function exportLiveOrdersForPicking(orders: LiveOrder[], meta: ExportMeta, pickedIds?: Set<string>) {
  const exportOrders = orders.filter((order) => !isPickingExportExcluded(order));

  if (!exportOrders.length && !meta.exceptions?.length && !meta.cancellations?.length) {
    showAdminToast("내보낼 주문이 없습니다. 필터 조건을 확인해주세요.");
    return;
  }

  // 상품금액은 주문에 저장된 값(item.amount, 상품행 없으면 order.productAmount) 표시 전용 — 재계산 안 함.
  //   (2026-07-16의 「챙김」 칸은 2026-09-01 사장님 지시로 삭제 — 팝업 체크로 충분)
  // [2026-08-31 사장님 지시]
  //   ① 상품금액에 쉼표(199,000) — 엑셀 표시형식만, 값은 숫자 그대로.
  //   ② 「미결제 포함」으로 뽑을 때 미입금 줄은 진한 핑크 배경 + 「결제」 칸에 '미입금' 표기.
  //      판정은 물건챙기기 팝업과 같은 기준(PAID_STATUSES). 화면 표시·엑셀 스타일만, 돈 데이터 무접촉.
  const PICKING_PAID_STATUSES = ["paid", "auto_paid", "manual_paid", "card_paid"];
  const isUnpaidOrder = (order: LiveOrder) => !PICKING_PAID_STATUSES.includes(clean(order.paymentStatus));
  // [2026-08-31 사장님 피드백] 처음엔 미입금이 있을 때만 「결제」 칸을 만들었는데,
  //   칸이 파일마다 있다 없다 하니 "카드결제가 누락됐나?" 하는 불안만 낳았다.
  //   → 항상 넣는다. 전부 완료면 전부 '완료'로 보일 뿐이다.
  const hasUnpaid = true;

  // [2026-09-01 사장님 지시] 맨 끝에 빈 「비고」 칸 추가. (「챙김」 칸은 ㉖에서 ✓/빈칸으로 다시 넣음 — 챙긴 줄도 엑셀에 나오므로)
  // [2026-09-01 사장님 지시] 첫 칸에 「날짜」(주문일 MM.DD) — 헤더 아래 데이터 줄부터 채움
  // [㉖] 맨 끝 「챙김」 칸 — 챙겼으면 ✓, 아니면 빈칸. pickedIds(창의 현재 챙김)가 있으면 그것, 없으면 주문의 picked_at(다시 챙기기 대기는 제외).
  const headers: WorkbookRow = ["날짜", "닉네임", "상품명", "옵션", "수량", "상품금액", "결제", "비고", "챙김"];
  // [2026-11-26] 방송 목록이 오면 맨 끝 「방송」 칸 — 엑셀에서 날짜 대신 이 칸으로 거르면 방송별 엑셀과 줄 수가 같다
  const ranges = meta.broadcastRanges || null;
  if (ranges) headers.push("방송");
  const orderDateLabel = (order: LiveOrder) => {
    const src = order.createdAt || order.submittedAt;
    if (!src) return "";
    const d = new Date(src);
    if (isNaN(d.getTime())) return "";
    // 요일·시간까지 포함 — 같은 날 여러 방송·주문 구분용 (예: 08.27(목) 01:44)
    const wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()];
    return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}(${wd}) ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  // [2026-09-20 사장님 지시] 줄 순서를 팝업 화면과 맞춘다. 엑셀에서 「상품명」으로 정렬해도 같은 상품 안 옵션이
  //   「베이지 55 · 베이지 66 · 베이지 55」로 흩어지지 않게, 상품별일 땐 여기서 상품→색상→사이즈→시간 순으로 미리 줄 세운다.
  //   (엑셀 정렬은 같은 값끼리 원래 순서를 유지하므로, 파일 자체가 이 순서면 어떤 칸으로 정렬해도 옵션이 모여 있다)
  const orderTime = (order: LiveOrder) => { const t = new Date(order.createdAt || order.submittedAt || "").getTime(); return Number.isFinite(t) ? t : 0; };
  const nicknameRank = (s: string) => { const c = (s || "").trim().charAt(0); if (/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(c)) return 0; if (/[a-zA-Z]/.test(c)) return 1; if (/[0-9]/.test(c)) return 2; return 3; };
  const rowOrder = meta.rowOrder || "time";
  const orderedOrders = [...exportOrders];
  if (rowOrder === "nickname") {
    orderedOrders.sort((a, b) => nicknameRank(labelName(a)) - nicknameRank(labelName(b)) || labelName(a).localeCompare(labelName(b), "ko") || orderTime(a) - orderTime(b));
  } else if (rowOrder === "time") {
    orderedOrders.sort((a, b) => orderTime(a) - orderTime(b));
  }

  const exportStateOrders = pickedIds ? orderedOrders.map((order) => ({
    ...order,
    items: (order.items || []).map((item) => pickedIds.has(String(item.id)) ? {
      ...item,
      pickedAt: item.pickedAt || "confirmed-in-current-workspace",
      repickResolvedAt: item.repickRequiredAt ? item.repickRequiredAt : item.repickResolvedAt,
    } : item),
  })) : orderedOrders;
  const builtRows = buildPickingExportRows(exportStateOrders, meta.visibleItemIds, meta.attentionItemIds);
  const mainByItemId = new Map(builtRows.mainRows.map((row) => [row.itemId, row]));
  const attentionByItemId = new Map(builtRows.attentionRows.map((row) => [row.itemId, row]));
  const visible = meta.visibleItemIds ? new Set(meta.visibleItemIds.map(String)) : null;
  type RowWithKey = { row: WorkbookRow; office?: boolean; unpaid: boolean; attention: boolean; product: string; color: string; size: string; time: number; orderKey: string; gift: boolean; group: { key: string; label: string; sort: string } | null };
  const keyedRows: RowWithKey[] = [];

  orderedOrders.forEach((order) => {
    const unpaid = isUnpaidOrder(order);
    const items = order.items || [];

    if (!items.length) {
      if (visible && !visible.has(String(order.id))) return;
      const row: WorkbookRow = [
        orderDateLabel(order),
        labelName(order),
        clean(order.orderSummary) || "상품명없음",
        "",
        1,
        Number(order.productAmount || 0),
      ];
      if (hasUnpaid) row.push(unpaid ? "미입금" : "완료");
      row.push(""); // 비고 — 사장님이 손으로 적는 빈칸
      row.push(meta.officeItemIds?.has(String(order.id)) ? "사무실" : pickedIds?.has(String(order.id)) ? "✓" : "");
      const groupNoItem = ranges ? pickBroadcastGroup(order, ranges) : null;
      if (groupNoItem) row.push(groupNoItem.label);
      keyedRows.push({ row, office: Boolean(meta.officeItemIds?.has(String(order.id))), unpaid, attention: false, product: clean(order.orderSummary) || "상품명없음", color: "", size: "", time: orderTime(order), orderKey: String(order.groupId || order.id), gift: false, group: groupNoItem });
      return;
    }

    items.forEach((item) => {
      const built = mainByItemId.get(String(item.id));
      if (!built) return;
      const row: WorkbookRow = [
        orderDateLabel(order),
        labelName(order),
        itemName(item),
        itemOption(item),
        itemQty(item),
        Number(item.amount || 0),
      ];
      if (hasUnpaid) row.push(unpaid ? "미입금" : "완료");
      const attention = attentionByItemId.get(String(item.id));
      // [2026-10-22 → 10-23] 넘겨받은 줄은 본 시트에 남기고 비고 칸에 「넘겨받은 주문 10.18(토) · 사유」(추가 작업 시트로 안 보냄)
      const pullKind = isPickPullKind(built.kind) ? built.kind : "";
      row.push(attention?.kind === "상품 변경 · 다시 챙기기"
        ? `이전 주문 상품 변경 · 다시 챙기기\n변경 전: ${attention.before || "기록 없음"}\n변경 후: ${attention.current}`
        : attention ? "결제 후 추가 챙기기" : pullKind);
      const picked = pickedIds ? pickedIds.has(String(item.id)) : Boolean(item.pickedAt) && built.kind !== "상품 변경 · 다시 챙기기";
      row.push(meta.officeItemIds?.has(String(item.id)) ? "사무실" : picked ? "✓" : "");
      const group = ranges ? pickBroadcastGroup(order, ranges) : null;
      if (group) row.push(group.label);
      keyedRows.push({ row, office: Boolean(meta.officeItemIds?.has(String(item.id))), unpaid, attention: built.kind !== "일반" && !pullKind, product: itemName(item), color: clean(item.color), size: clean(item.size), time: orderTime(order), orderKey: String(order.groupId || order.id), gift: isEventGiftItem(item), group });
    });
  });

  if (rowOrder === "product") {
    keyedRows.sort((a, b) => a.product.localeCompare(b.product, "ko") || compareOrderOptions(a, b) || a.time - b.time);
  }
  // Each pending item belongs to exactly one sheet. Changed/late-paid items
  // are actionable only in the separate attention sheet, never duplicated here.
  const ordinaryRows = keyedRows.filter((row) => !row.attention);
  // [2026-12-13 23:04 사장님 「사무실 재고가 있으면 창고에서 돈 내고 또 가져올 필요 없음」]
  //   창고 시트(첫 시트·방송별)엔 창고에서 가져올 줄만 — 업체 주문 장수가 맞게. 사무실 재고 줄은 「사무실 재고」 시트로 따로.
  //   닉네임별 합계는 손님이 산 것 전부라 그대로(산 상품 줄에 「(사무실)」 표시).
  const warehouseRows = ordinaryRows.filter((row) => !row.office);
  const officeRows = ordinaryRows.filter((row) => row.office);
  // [2026-11-25] 2개 이상 산 손님 색 — 이 시트 줄 기준·선물 빼고 수량 합. 색은 시트에 처음 나온 순서로 돌려 줘서 붙어 있는 손님끼리 다름
  const nickOf = (k: RowWithKey) => String(k.row[1] ?? "").trim() || "(닉네임 없음)";
  const multiBuyerColor = new Map<string, string>();
  if (meta.colorMultiBuyers) {
    const buyQty = new Map<string, number>();
    for (const k of ordinaryRows) if (!k.gift) buyQty.set(nickOf(k), (buyQty.get(nickOf(k)) || 0) + (Number(k.row[4] ?? 0) || 0));
    for (const k of ordinaryRows) {
      const nick = nickOf(k);
      if ((buyQty.get(nick) || 0) >= 2 && !multiBuyerColor.has(nick)) multiBuyerColor.set(nick, MULTI_BUYER_COLORS[multiBuyerColor.size % MULTI_BUYER_COLORS.length]);
    }
  }

  // [2026-09-20 사장님 지시] 맨 위 합계 3줄(상품값 합계·실제 받은 돈·설명) 삭제 — 팝업 상단에 같은 숫자가 있고,
  //   엑셀에선 1행부터 표가 시작되는 게 정렬·필터에 편하다. (08-31 에 넣었던 것을 되돌림)
  const headerRowNumber = 1;
  void addSheetMetaRows; // 다른 엑셀(택배송장 확인용)에서 계속 사용 — 물건챙기기만 안 씀

  const workbook = createWorkbook();
  // [2026-11-26] 시트 쓰기를 함수로 — 「물건챙기기」(전체) 와 방송별 시트가 같은 모양·색
  const writePickSheet = (sheetName: string, rowsK: RowWithKey[]) => {
  const itemRows: WorkbookRow[] = rowsK.map((k) => k.row);
  const unpaidRowFlags: boolean[] = rowsK.map((k) => k.unpaid);
  const attentionRowFlags: boolean[] = rowsK.map((k) => k.attention);
  const rows: WorkbookRow[] = [
    headers,
    ...itemRows,
  ];

  const sheet = workbook.addWorksheet(sheetName);
  addRows(sheet, rows);
  // 필터 범위 = 헤더~마지막 데이터 줄까지만 (위 합계 3줄은 범위 밖 = 고정)
  styleFilterSheet(sheet, headerRowNumber, headerRowNumber + itemRows.length, headers.length);
  // Picking-only widths/alignment: the shared formatter also serves shipping exports.
  setColumnWidths(sheet, ranges ? [22, 18, 24, 30, 7, 14, 10, 52, 8, 28] : [22, 18, 24, 30, 7, 14, 10, 52, 8]);
  sheet.eachRow((row, rowNumber) => {
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    });
    if (rowNumber > headerRowNumber) {
      let lines = 1;
      row.eachCell((cell, column) => {
        const width = Math.max(1, (sheet.getColumn(column).width || 10) - 2);
        const cellLines = String(cell.value ?? "").split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(Array.from(line).reduce((n, c) => n + (/[^\x00-\x7F]/.test(c) ? 2 : 1), 0) / width)), 0);
        lines = Math.max(lines, cellLines);
      });
      row.height = Math.max(24, lines * 18 + 6);
    }
  });

  // 데이터 줄 스타일 — 헤더 다음부터.
  const firstDataRow = headerRowNumber + 1;
  itemRows.forEach((_, index) => {
    const row = sheet.getRow(firstDataRow + index);
    row.getCell(6).numFmt = "#,##0"; // 상품금액 쉼표
    if (unpaidRowFlags[index]) {
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        if (colNumber > headers.length) return;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF48FB1" } }; // 진한 핑크
        cell.font = { bold: true, color: { argb: "FF7A1E2E" } };
      });
    } else if (attentionRowFlags[index]) {
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        if (colNumber > headers.length) return;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF1D6" } };
        if (colNumber === 8) cell.font = { bold: true, color: { argb: "FF9A3412" } };
      });
    }
    const nickColor = multiBuyerColor.get(nickOf(rowsK[index]));
    if (nickColor) {
      const cell = row.getCell(2);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: nickColor } };
      cell.font = { bold: true, color: { argb: "FF111111" } };
    }
  });
  };
  // [2026-11-26] 방송마다 묶기 — 이름 「11.21(토) 해외명품고퀄의류14」, 방송 시작 순
  const groupList: { label: string; sort: string; rows: RowWithKey[] }[] = [];
  if (ranges) {
    const groups = new Map<string, { label: string; sort: string; rows: RowWithKey[] }>();
    for (const k of warehouseRows) {
      if (!k.group) continue;
      const g = groups.get(k.group.key) || { label: k.group.label, sort: k.group.sort, rows: [] };
      g.rows.push(k);
      groups.set(k.group.key, g);
    }
    groupList.push(...[...groups.values()].sort((a, b) => a.sort.localeCompare(b.sort)));
  }
  // [2026-11-26 사장님 「첫 시트 제목 — 방송 하나면 방송 날짜·제목, 기간이면 기간」] 첫 시트(전부 쭉) 이름
  //   방송 하나 = 「11.21(토) 해외명품고퀄의류14」 · 여럿 = 「11.06(금)~11.22(일) 전체」 · 방송 목록 없으면 예전 「물건챙기기」
  const used = new Set<string>(["닉네임별 합계", "변경 및 추가", "고객이슈·특이사항", "사무실 재고"]);
  const dayOf = (label: string) => label.split(" ")[0] || label;
  const firstName = groupList.length === 1 ? groupList[0].label
    : groupList.length > 1 ? `${dayOf(groupList[0].label)}~${dayOf(groupList[groupList.length - 1].label)} 전체`
    : "물건챙기기";
  writePickSheet(safeSheetName(firstName, used), warehouseRows);
  if (groupList.length > 1) for (const g of groupList) writePickSheet(safeSheetName(g.label, used), g.rows);
  if (officeRows.length) writePickSheet("사무실 재고", officeRows);

  // [2026-11-25 사장님 「닉네임별 구매 개수 파악」] 두 번째 시트 「닉네임별 합계」 — 위 «물건챙기기» 시트 줄을 그대로 닉네임마다 묶은 것(표시 전용·재계산 없음).
  //   개수·금액은 위 시트의 수량·상품금액 칸 합. 미입금 줄은 따로 셈. 정렬 = 총 개수 많은 순.
  {
    type Sum = { nick: string; orders: Set<string>; qty: number; amount: number; unpaidQty: number; lines: string[] };
    const byNick = new Map<string, Sum>();
    for (const k of ordinaryRows) {
      const nick = String(k.row[1] ?? "").trim() || "(닉네임 없음)";
      const qty = Number(k.row[4] ?? 0) || 0;
      const amount = Number(k.row[5] ?? 0) || 0;
      const sum = byNick.get(nick) || { nick, orders: new Set<string>(), qty: 0, amount: 0, unpaidQty: 0, lines: [] };
      sum.orders.add(k.orderKey);
      sum.qty += qty;
      sum.amount += amount;
      if (k.unpaid) sum.unpaidQty += qty;
      const option = String(k.row[3] ?? "").trim();
      sum.lines.push(`${String(k.row[2] ?? "").trim()}${option ? ` ${option}` : ""} ×${qty}${k.unpaid ? " (미입금)" : ""}${k.office ? " (사무실)" : ""}`);
      byNick.set(nick, sum);
    }
    const sums = [...byNick.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount || a.nick.localeCompare(b.nick, "ko"));
    const summaryHeaders: WorkbookRow = ["닉네임", "주문서", "총 개수", "상품금액 합", "미입금 개수", "산 상품"];
    const summarySheet = workbook.addWorksheet("닉네임별 합계");
    addRows(summarySheet, [
      summaryHeaders,
      ...sums.map((sm) => [sm.nick, sm.orders.size, sm.qty, sm.amount, sm.unpaidQty || "", sm.lines.join("\n")] as WorkbookRow),
      ["합계", sums.reduce((n, sm) => n + sm.orders.size, 0), sums.reduce((n, sm) => n + sm.qty, 0), sums.reduce((n, sm) => n + sm.amount, 0), sums.reduce((n, sm) => n + sm.unpaidQty, 0) || "", `${sums.length}명`],
    ]);
    styleFilterSheet(summarySheet, 1, sums.length + 1, summaryHeaders.length);
    setColumnWidths(summarySheet, [20, 9, 9, 14, 11, 60]);
    summarySheet.eachRow((row, rowNumber) => {
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        cell.alignment = { horizontal: col === 6 ? "left" : "center", vertical: "middle", wrapText: true };
      });
      if (rowNumber > 1) {
        row.getCell(4).numFmt = "#,##0";
        const lines = String(row.getCell(6).value ?? "").split("\n").length;
        row.height = Math.max(24, lines * 16 + 8);
      }
    });
    sums.forEach((sm, i) => {
      const nickColor = multiBuyerColor.get(sm.nick);
      if (!nickColor) return;
      const cell = summarySheet.getRow(i + 2).getCell(1);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: nickColor } };
      cell.font = { bold: true, color: { argb: "FF111111" } };
    });
    const totalRow = summarySheet.getRow(sums.length + 2);
    totalRow.eachCell({ includeEmpty: true }, (cell) => { cell.font = { bold: true }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F1F1" } }; });
  }

  const attentionHeaders: WorkbookRow = ["고객", "방송", "최초 주문일시", "변경·취소/결제일시", "변경 전", "변경 후", "비고"];
  const appendAttentionSheet = (name: string, attentionRows: (PickingAttentionExportRow | import("@/lib/orderPickingExceptions").PickingCancellationRow)[]) => {
    const attentionSheet = workbook.addWorksheet(name);
    addRows(attentionSheet, [
      attentionHeaders,
      ...attentionRows.map((row) => [row.customer, row.broadcast, row.orderedAt || "기록 없음", `${row.kind === "상품 변경 · 다시 챙기기" ? "변경" : row.kind === "주문 취소 · 출고 제외" ? "취소" : "결제"}: ${row.attentionAt || "기록 없음"}`, row.before, row.current, row.kind]),
    ]);
    styleFilterSheet(attentionSheet, 1, Math.max(1, attentionRows.length + 1), attentionHeaders.length);
    setColumnWidths(attentionSheet, [18, 24, 22, 28, 36, 36, 26]);
    attentionRows.forEach((_, index) => {
      attentionSheet.getRow(index + 2).eachCell({ includeEmpty: true }, (cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF1D6" } };
      });
    });
  };
  appendAttentionSheet("변경 및 추가", [...builtRows.attentionRows, ...(meta.cancellations || [])]);
  const exceptionSheet = workbook.addWorksheet("고객이슈·특이사항");
  const exceptionHeaders: WorkbookRow = ["등록일", "고객", "방송", "상품·옵션", "처리할 내용", "처리 상태", "메모"];
  const exceptions = meta.exceptions || [];
  addRows(exceptionSheet, [exceptionHeaders, ...exceptions.map(row => [row.date, row.customer, row.broadcast || "주문 연결 없음", row.product, row.action, row.status, row.memo])]);
  styleFilterSheet(exceptionSheet, 1, exceptions.length + 1, exceptionHeaders.length);
  setColumnWidths(exceptionSheet, [22, 18, 24, 36, 24, 22, 52]);
  // Multi-line descriptions must be readable without manually resizing Excel rows.
  for (const detailSheet of [workbook.getWorksheet("변경 및 추가")!, exceptionSheet]) {
    detailSheet.eachRow((row, index) => {
      if (index === 1) return;
      let lines = 1;
      row.eachCell({ includeEmpty: true }, (cell, column) => {
        cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
        const width = Math.max(1, (detailSheet.getColumn(column).width || 10) - 2);
        lines = Math.max(lines, String(cell.value ?? "").split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(Array.from(line).reduce((n, c) => n + (/[^\x00-\x7F]/.test(c) ? 2 : 1), 0) / width)), 0));
      });
      row.height = Math.max(30, lines * 18 + 8);
    });
  }

  // [2026-09-01 사장님 지시] 파일명 = 방송이름+날짜+루루
  //   방송 필터: "0827(목) 해외원정방송 1부" → 해외원정방송1부0827루루.xlsx
  //   쇼핑몰 모드(방송 외 주문): "0901(화) 공구·상시주문" → 방송외주문0901루루.xlsx
  //   방송 전체보기: 날짜 없음 → 전체주문{오늘MMDD}루루.xlsx
  const broadcastPart = String(meta.filterLabel || "").split(" · ")[0].replace(/^방송:\s*/, "").trim();
  const dateMatch = broadcastPart.match(/^(\d{4})\([월화수목금토일]\)\s*/);
  const now = new Date();
  const todayMmdd = `${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const fileDate = dateMatch ? dateMatch[1] : todayMmdd;
  let fileBase = broadcastPart.replace(/^(\d{4})\([월화수목금토일]\)\s*/, "").trim();
  // 가운뎃점이 ·(U+00B7)·ㆍ(U+318D) 등 어떤 문자여도 잡히게 「상시주문」으로 판정
  if (fileBase.includes("상시주문")) fileBase = "방송외주문";
  if (!fileBase || fileBase === "전체보기") fileBase = "전체주문";
  fileBase = fileBase.replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, "");

  await writeWorkbook(workbook, `${fileBase}${fileDate}루루.xlsx`);
}
