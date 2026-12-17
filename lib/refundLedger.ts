// [2026-09-26] 교환·환불 장부 1단계 — 순수 로직(라우트·UI·테스트 공유).
//   ⚠️ 돈을 움직이지 않는다. 금액 합산·계좌 마스킹·고객이슈→장부 매핑 같은 «계산/표시»만.
//   포인트 지급/회수는 이 파일에서 절대 하지 않는다(1단계 원칙).

import { exchangeMain } from "./exchangeOptionText";
import { isExcludedHolder } from "./parseBankAccount";

export const REFUND_STAGES = ["접수", "회수 대기", "도착·검수", "처리 필요", "완료", "거절·취소"] as const;
export type RefundStage = (typeof REFUND_STAGES)[number];

export const REFUND_KINDS = ["교환", "반품", "재발송"] as const;
export type RefundKind = (typeof REFUND_KINDS)[number];

export const REFUND_METHODS = ["계좌이체", "포인트", "교환재발송", "카드취소", "없음"] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

// [2026-09-26] 저장 단계값 → 목록·요약 표시(처리창 상태 2칩과 통일). 저장값은 안 건드림.
export function stageDisplay(stage: unknown, kind?: unknown): string {
  const s = String(stage ?? "").trim();
  const k = String(kind ?? "").trim();
  if (s === "접수" || s === "회수 대기") return "반품 대기";
  if (s === "도착·검수" || s === "처리 필요") return "반품 도착";
  if (s === "완료") return k === "교환" || k === "재발송" ? "재발송완료" : "환불완료";
  if (s === "거절·취소") return "종료";
  return s;
}

// [2026-09-27] 반품 사유 = 3칩. reason 필드에 "단순변심" / "상품문제" / "기타" 저장(전자상거래법 18조 — 변심은 소비자 반품비 부담).
export const REASON_CHIPS = ["단순변심", "사이즈", "불량", "오배송", "기타", "손님 변심", "상품문제", "상품 문제"] as const; // (옛 데이터 인식용)
export const REASON_FAULT_CHIPS = [
  { value: "단순변심", sub: "" },
  { value: "상품문제", sub: "" },
  { value: "기타", sub: "" },
] as const;
export type ReasonChip = "단순변심" | "상품문제" | "기타" | "";
// 저장된 reason → 3칩 매핑. 매칭 안 되면 ""(미선택) — 메모성 긴 값은 그대로 둠. (옛 "상품 문제"/"불량"/"오배송" → "상품문제")
export function reasonChipFromStored(reason: unknown): ReasonChip {
  const r = String(reason ?? "").trim();
  if (r === "단순변심" || r === "손님 변심" || r === "사이즈") return "단순변심";
  if (r === "상품문제" || r === "상품 문제" || r === "불량" || r === "오배송") return "상품문제";
  if (r === "기타") return "기타";
  return "";
}

// [2026-09-27] 처리창 「📋 복사」 = 카톡 붙여넣기용 여러 줄 텍스트(순수 함수·표시 전용).
export type KakaoCopyInput = {
  shopName?: string; nickname?: string; name?: string; orderCode?: string; orderDateLong?: string;
  products: Array<{ name: string; opt?: string; qty?: number }>;
  returnReceivedLong?: string; returnRequestedLong?: string;
  reasonChip?: string; memo?: string;
  method: string; // 계좌이체 | 카드취소 | 포인트 | 없음
  productSum: number; shipIncluded: number; deductTotal: number; amountFinal: number;
  cardTotal?: number; cardRefundBack?: number;
  bankName?: string; account?: string; holder?: string;
};
export function buildKakaoCopy(o: KakaoCopyInput): string {
  const won = (n: unknown) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
  const c = (n: unknown) => Math.round(Number(n) || 0).toLocaleString("ko-KR");
  const t = (v: unknown) => String(v ?? "").trim();
  const shop = t(o.shopName) || "루루동이";
  const lines: string[] = [];
  lines.push(`🧾 환불 안내 · ${shop}`);
  lines.push(`${t(o.nickname) || "손님"}${t(o.name) ? ` (${t(o.name)})` : ""} 님`);
  lines.push(`주문 ${t(o.orderCode) || "-"}${t(o.orderDateLong) ? ` · ${t(o.orderDateLong)}` : ""}`);
  lines.push("");
  for (const p of Array.isArray(o.products) ? o.products : []) {
    const qty = Math.max(1, Math.round(Number(p.qty)) || 1);
    lines.push(`📦 ${t(p.name)}${t(p.opt) ? ` ${t(p.opt)}` : ""}${qty >= 2 ? ` ×${qty}` : ""}`);
  }
  if (t(o.returnReceivedLong)) lines.push(`📦 반품 도착 ${t(o.returnReceivedLong)}`);
  else if (t(o.returnRequestedLong)) lines.push(`📦 반품 접수 ${t(o.returnRequestedLong)}`);
  const reasonBits = [t(o.reasonChip), t(o.memo)].filter(Boolean);
  if (reasonBits.length) lines.push(`사유 ${reasonBits.join(" · ")}`);
  lines.push("");
  if (o.method === "카드취소") {
    lines.push(`💳 카드 결제 ${won(o.cardTotal)} 전체 취소`);
    if ((Math.round(Number(o.cardRefundBack)) || 0) > 0) lines.push(`💰 따로 입금해 주실 반품비 ${won(o.cardRefundBack)}`);
  } else {
    const showBreakdown = (Array.isArray(o.products) ? o.products.length : 0) > 1 || (Number(o.shipIncluded) || 0) > 0 || (Number(o.deductTotal) || 0) > 0;
    if (showBreakdown) {
      const parts = [`상품 ${c(o.productSum)}`];
      if ((Number(o.shipIncluded) || 0) > 0) parts.push(`배송비 ${c(o.shipIncluded)}`);
      let bd = parts.join(" + ");
      if ((Number(o.deductTotal) || 0) > 0) bd += ` − 반품비 ${c(o.deductTotal)}`;
      lines.push(bd);
    }
    if (o.method === "포인트") {
      lines.push(`💰 포인트 ${won(o.amountFinal)}으로 돌려드려요`);
    } else {
      lines.push(`💰 최종 환불금액 ${won(o.amountFinal)}`);
      const acct = [t(o.bankName), t(o.account), t(o.holder)].filter(Boolean).join(" ");
      if (acct) lines.push(`🏦 ${acct}`);
    }
  }
  return lines.join("\n");
}

// [2026-09-26 7차보완] 합배송 짝 판정(순수 비교) — 주소키는 호출부에서 shippingAddressKey 로 계산해 넘긴다.
//   같은 손님(kakao_id 또는 전화) + 같은 주소키 + 같은 방송(또는 같은 날)이면 같이 배송된 주문으로 본다.
//   배송비를 «낸 쪽»이든 «빠진 쪽»이든 대칭으로 잡힌다(주소키가 같으므로).
export type CombinePeerSelf = { code: string; addr: string; kakao: string; phones: string[]; broadcast: string; day: string; paymentMethod: string };
export type CombinePeerOther = { code: string; addr: string; kakao: string; phone: string; broadcast: string; day: string; paymentMethod: string };
export function isCombinedShipmentPeer(mine: CombinePeerSelf, other: CombinePeerOther): boolean {
  const oc = String(other.code ?? "").trim();
  if (!oc || oc === String(mine.code ?? "").trim()) return false;
  if (!mine.addr || String(other.addr ?? "") !== mine.addr) return false; // 주소를 모르거나 다르면 아님
  const sameCust = (!!mine.kakao && String(other.kakao ?? "") === mine.kakao) || (Array.isArray(mine.phones) && mine.phones.includes(String(other.phone ?? "")));
  if (!sameCust) return false;
  // [정정] 결제방법이 다르면 합배송 아님(카드결제 별도 주문이 무통장 주문과 섞이던 오판 방지).
  if (String(mine.paymentMethod ?? "").trim() !== String(other.paymentMethod ?? "").trim()) return false;
  return Boolean((mine.broadcast && String(other.broadcast ?? "") === mine.broadcast) || (mine.day && String(other.day ?? "") === mine.day));
}

// [2026-09-26] 같은 주문에 환불 기록이 여러 개면 «대표» 1개 선택(이중 이체 방지).
//   ①계좌번호/카드취소 정보가 있는 것 우선 → ②가장 최근 updated_at(없으면 created_at). 순수 함수.
export function ledgerHasPayoutInfo(r: Record<string, unknown> | null | undefined): boolean {
  if (!r) return false;
  if (String(r.method ?? "") === "카드취소") return true;
  return !!String(r.account_number ?? "").trim() || !!String(r.account_last4 ?? "").trim();
}
export function pickPrimaryLedger<T extends Record<string, unknown>>(rows: T[] | null | undefined): T | null {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  if (list.length === 0) return null;
  // [2026-09-27] 결정적 정렬 — ①계좌/카드 정보 있는 것 ②«생성»이 최근인 것(created_at, 저장해도 안 바뀜)
  //   ③완전 동률이면 id 문자열 비교. updated_at 은 저장할 때마다 바뀌어 대표가 뒤바뀌던 원인이라 정렬키에서 뺀다.
  const created = (r: Record<string, unknown>) => {
    const t = Date.parse(String(r.created_at ?? ""));
    return Number.isNaN(t) ? 0 : t;
  };
  return [...list].sort((a, b) => {
    const aa = ledgerHasPayoutInfo(a) ? 1 : 0;
    const bb = ledgerHasPayoutInfo(b) ? 1 : 0;
    if (aa !== bb) return bb - aa;
    const ca = created(a), cb = created(b);
    if (ca !== cb) return cb - ca; // 최근 생성 우선(생성 시각은 저장으로 안 변함 → 대표 고정)
    return String(a.id ?? "").localeCompare(String(b.id ?? "")); // 완전 결정적
  })[0];
}

// [2026-09-26 카드 단순화] 카드 「다시 받을 돈」 = 차감 + 남기는 상품값(부분반품). 전체반품이면 남기는 상품=0 → 차감 그대로.
//   ⚠️ «총액 − amount_final» 역산이 아니다(옛 저장 base 값에 오염되던 버그 방지).
export function cardRefundBackAmount(deductTotal: unknown, keptProductTotal: unknown): number {
  const d = Math.max(0, Math.round(Number(deductTotal)) || 0);
  const k = Math.max(0, Math.round(Number(keptProductTotal)) || 0);
  return d + k;
}

// [2026-09-27] 저장된 product_snapshot → 주문 줄별 «복원 수량». 매칭은 ①productId(둘 다 있을 때)
//   ②상품명+옵션(색/사이즈, "없음"은 빈값). productId 문자/숫자·"없음" 때문에 매칭 실패해 자동 체크로
//   떨어지던 버그(김미성 PD-206) 방지. 저장 기록이면 이 결과만 쓰고 절대 자동 체크하지 않는다.
type SnapEntry = { lineId?: unknown; productId?: unknown; productName?: unknown; color?: unknown; size?: unknown; qty?: unknown };
type OrderLineLite = { id: string; product_id: string; product_name: string; color: string; size: string; qty: number };

// [2026-09-27] 저장 snapshot 을 «현재 체크된 줄»에서 생성 — lineId(주문 행 id)까지 담아 다음 복원이 정확하게.
// [2026-12-17 사장님 「신칠라는 환불, 가디건은 교환 — 한 이슈에 같이」] kinds[줄 id]==="교환" 인 줄에만 kind:"교환" 을 붙인다(환불 줄은 예전 모양 그대로).
export function buildSnapshotFromSelection(
  lines: Array<{ id: unknown; product_id: unknown; product_name: unknown; color: unknown; size: unknown; qty: unknown }>,
  sel: Record<string, number>,
  kinds?: Record<string, string>,
): Array<{ lineId: string; productId: string; productName: string; color: string; size: string; qty: number; kind?: "교환" }> {
  const out: Array<{ lineId: string; productId: string; productName: string; color: string; size: string; qty: number; kind?: "교환" }> = [];
  for (const l of Array.isArray(lines) ? lines : []) {
    const id = String(l.id ?? "").trim();
    const q = Math.max(0, Math.round(Number(sel?.[id])) || 0);
    if (q <= 0) continue;
    out.push({ lineId: id, productId: String(l.product_id ?? "").trim(), productName: String(l.product_name ?? "").trim(), color: String(l.color ?? "").trim(), size: String(l.size ?? "").trim(), qty: q, ...(kinds?.[id] === "교환" ? { kind: "교환" as const } : {}) });
  }
  return out;
}
/** 저장 snapshot 에서 «교환» 줄의 주문 행 id 목록(환불 기록 안에 같이 든 교환 상품). */
export function snapshotExchangeLineIds(snapshot: unknown): string[] {
  return (Array.isArray(snapshot) ? snapshot : [])
    .filter((e) => String((e as { kind?: unknown })?.kind ?? "").trim() === "교환")
    .map((e) => String((e as { lineId?: unknown }).lineId ?? "").trim())
    .filter(Boolean);
}
/** 환불 기록인데 교환할 상품도 같이 든 건(환불+교환 한 이슈). 교환만인 기록(kind 교환)은 false. */
export function ledgerHasExchangePart(l: { kind?: unknown; product_snapshot?: unknown } | null | undefined): boolean {
  if (!l) return false;
  const k = String(l.kind ?? "").trim();
  if (k === "교환" || k === "재발송") return false;
  return (Array.isArray(l.product_snapshot) ? l.product_snapshot : []).some((e) => String((e as { kind?: unknown })?.kind ?? "").trim() === "교환");
}
export function restoreSelectionFromSnapshot(lines: OrderLineLite[], snapshot: SnapEntry[] | null | undefined): Record<string, number> {
  const norm = (v: unknown) => { const s = String(v ?? "").trim(); return s === "없음" ? "" : s; };
  const optKey = (c: unknown, s: unknown) => `${norm(c)}|${norm(s)}`;
  const snaps = (Array.isArray(snapshot) ? snapshot : []).map((s) => ({
    lineId: String(s.lineId ?? "").trim(),
    pid: String(s.productId ?? "").trim(),
    name: String(s.productName ?? "").trim(),
    opt: optKey(s.color, s.size),
    qty: Math.max(1, Math.round(Number(s.qty)) || 1),
  }));
  const lineList = (Array.isArray(lines) ? lines : []).map((l) => ({
    id: String(l.id),
    pid: String(l.product_id ?? "").trim(),
    name: String(l.product_name ?? "").trim(),
    opt: optKey(l.color, l.size),
    qty: Math.max(1, Math.round(Number(l.qty)) || 1),
  }));
  const out: Record<string, number> = {};
  for (const l of lineList) out[l.id] = 0;
  // [2026-09-27] «1:1» 배정 — snapshot 항목당 아직 안 쓴 줄 하나만 claim(체크 ≤ snapshot 수).
  //   ⚠ productId 가 여러 줄에 중복될 수 있어(예: 사이즈 변형이 같은 product_id) «productId 만»으로 첫 줄을
  //     잡으면 엉뚱한 줄(PD-202)이 선택된다 → 이름/옵션이 함께 맞는 줄을 먼저 고른다.
  //   우선순위: ①lineId(주문 행 id) ②pid+이름+옵션 ③이름+옵션 ④이름(단, «옵션 없는 줄»만).
  //   ⚠ pid 단독·pid+이름(옵션 무시) 매칭은 금지 — products.id 가 브랜드 단위라 과다매칭. 이름 단독도 옵션 있는 줄엔 옵션 일치 요구.
  const used = new Set<string>();
  const free = (l: { id: string }) => !used.has(l.id);
  for (const s of snaps) {
    const pick =
      lineList.find((l) => free(l) && s.lineId && l.id === s.lineId) || // ① lineId 정확 일치 — 가장 강함
      lineList.find((l) => free(l) && s.pid && l.pid && s.pid === l.pid && s.name && s.name === l.name && s.opt === l.opt) || // ② pid+이름+옵션
      lineList.find((l) => free(l) && s.name && s.name === l.name && s.opt === l.opt) || // ③ 이름+옵션 완전 일치
      lineList.find((l) => free(l) && s.name && s.name === l.name && l.opt === ""); // ④ 이름 단독 — 옵션 없는 줄만
    if (pick) { used.add(pick.id); out[pick.id] = Math.min(s.qty, pick.qty); }
  }
  return out;
}

// [2026-09-27] 초기 체크 상태를 «한 번에» 결정(레이스 방지). ledger(대표 기록)+주문 줄이 둘 다 도착한 뒤 딱 한 번 호출.
//   hasLedger → 저장 snapshot 만으로 복원(자동 체크 금지). snapshot 이 줄과 하나도 안 맞으면 0개 + matchedNone=true(raw_payload 대체 금지).
//   hasLedger 아님(신규) → snapshot(=raw_payload 대상)으로 자동 체크(productId 매칭, 대상 없으면 전체).
export function deriveInitialSelection(opts: {
  hasLedger: boolean;
  snapshot: SnapEntry[] | null | undefined;
  lines: OrderLineLite[];
}): { sel: Record<string, number>; matchedNone: boolean } {
  const lines = Array.isArray(opts.lines) ? opts.lines : [];
  const snap = Array.isArray(opts.snapshot) ? opts.snapshot : [];
  if (opts.hasLedger) {
    const sel = restoreSelectionFromSnapshot(lines, snap);
    const anyChecked = Object.values(sel).some((v) => v > 0);
    return { sel, matchedNone: snap.length > 0 && !anyChecked };
  }
  // 신규 — 대상 정보 없으면 전부 체크, 있으면 «엄격 매처»(productId+이름/옵션)로 자동 체크.
  //   ⚠ products.id 는 브랜드 단위(677=프라다)라 product_id 만으로 자동 체크하면 같은 브랜드 다른 상품까지 켜진다.
  if (snap.length === 0) {
    const sel: Record<string, number> = {};
    for (const l of lines) sel[String(l.id)] = Math.max(1, Math.round(Number(l.qty)) || 1);
    return { sel, matchedNone: false };
  }
  return { sel: restoreSelectionFromSnapshot(lines, snap), matchedNone: false };
}

// [2026-09-26 7차] 전체 반품 판정 — 모든 줄이 «전체 수량»으로 선택됐는가(배송비·카드추가금 자동 체크 기준).
export function isFullReturnSel(sels: Array<{ qty: unknown; selectedQty: unknown }>): boolean {
  const arr = Array.isArray(sels) ? sels : [];
  if (arr.length === 0) return false;
  return arr.every((s) => (Math.round(Number(s.selectedQty)) || 0) === (Math.round(Number(s.qty)) || 0) && (Math.round(Number(s.qty)) || 0) > 0);
}

// [2026-09-26 6차] 옵션 표기에서 「없음」 제거 — "없음/12"→"12", "없음" 단독→"".
export function optionLabelNoNone(color: unknown, size: unknown): string {
  const one = (v: unknown) => { const s = String(v ?? "").trim(); return s && s !== "없음" ? s : ""; };
  return [one(color), one(size)].filter(Boolean).join("/");
}

// [2026-09-26 5차] 고객이슈 목록 버튼 글자 — 교환만 「교환하기」, 반품/환불 섞이면 「환불하기」(기록·단계 무관).
export function refundListButtonLabel(rawTypes: unknown): string {
  const arr = Array.isArray(rawTypes) ? rawTypes.map((x) => String(x ?? "").toLowerCase()) : [];
  const isExchangeOnly = arr.includes("exchange") && !arr.some((x) => x === "return" || x === "refund");
  return isExchangeOnly ? "교환하기" : "환불하기";
}

// [2026-09-27] 날짜(YYYY-MM-DD) → "MM.DD(요일)" / "YYYY.MM.DD (요일)". 표시 전용.
function ymdToDate(v: unknown): Date | null {
  const raw = String(v ?? "").trim();
  if (!raw) return null;
  const d = new Date(raw.includes("T") ? raw : `${raw.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function dateShortKo(v: unknown): string {
  const d = ymdToDate(v);
  if (!d) return "";
  const p2 = (n: number) => String(n).padStart(2, "0");
  const wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()] || "";
  return `${p2(d.getMonth() + 1)}.${p2(d.getDate())}(${wd})`;
}
export function dateLongKo(v: unknown): string {
  const d = ymdToDate(v);
  if (!d) return "";
  const p2 = (n: number) => String(n).padStart(2, "0");
  const wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()] || "";
  return `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())} (${wd})`;
}
// 목록 💳 앞머리: 도착 있으면 「📦 도착 MM.DD(요일)」, 접수만 있으면 「📦 접수 …」, 둘 다 없으면 "".
/** [2026-12-10 사장님 「반품 신청·도착·업체 반납·카드취소 요청 했는지 헷갈려」] 지금까지 찍힌 단계 날짜를 한 줄로.
 *  예: 「회수 신청 12.03(목) · 도착 12.05(토) · 업체 반납 12.06(일) · 카드취소 요청 12.06(일)」. 없으면 "". 표시 전용. */
export function issueStepTrail(l: { return_requested_on?: unknown; return_received_on?: unknown; vendor_returned_on?: unknown; card_cancel_requested_on?: unknown; card_cancel_done_on?: unknown } | null | undefined): string {
  if (!l) return "";
  const parts: Array<[string, unknown]> = [["회수 신청", l.return_requested_on], ["도착", l.return_received_on], ["업체 반납", l.vendor_returned_on], ["카드취소 요청", l.card_cancel_requested_on], ["카드취소 확인", l.card_cancel_done_on]];
  return parts.map(([k, v]) => { const d = dateShortKo(v); return d ? `${k} ${d}` : ""; }).filter(Boolean).join(" · ");
}

/** [2026-12-13 사장님 「반납했지만 아직 출고 안 한 것 표시·문장 헷갈림」] 목록 「처리」 칸을 칩으로.
 *  done = 한 단계(회색 ✓) / next = 아직 안 한 일(주황) / result = 끝난 결과(초록). 표시 전용 — 계산·저장 무관.
 *  pendingButton=true 면(다음 단계 버튼이 따로 있으면) next 칩은 만들지 않는다(버튼과 중복). */
export type IssueChip = { tone: "done" | "next" | "result"; text: string };
export function issueProgressChips(li: (LedgerSummaryInput & { return_requested_on?: unknown; return_received_on?: unknown; vendor_returned_on?: unknown; card_cancel_requested_on?: unknown; card_cancel_done_on?: unknown; transferred_at?: unknown }) | null | undefined, bankName: string, opts?: { pendingButton?: boolean }): IssueChip[] {
  if (!li) return [];
  const s = (v: unknown) => String(v ?? "").trim();
  const md = (v: unknown) => { const d = ymdToDate(v); return d ? `${d.getMonth() + 1}/${d.getDate()}` : ""; };
  const mdAt = (v: unknown) => { const raw = s(v); if (!raw) return ""; const d = new Date(raw.includes("T") ? raw : raw.replace(" ", "T")); return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`; };
  const out: IssueChip[] = [];
  const steps: Array<[string, unknown]> = [["회수 신청", li.return_requested_on], ["도착", li.return_received_on], ["업체 반납", li.vendor_returned_on], ["카드취소 요청", li.card_cancel_requested_on], ["카드취소 확인", li.card_cancel_done_on]];
  for (const [k, v] of steps) { const d = md(v); if (d) out.push({ tone: "done", text: `${k} ${d}` }); }
  const stage = s(li.stage);
  const completed = !!s(li.done_at) || stage === "완료" || stage === "거절·취소";
  const isExchange = s(li.kind) === "교환" || s(li.kind) === "재발송";
  const method = s(li.method);
  const amt = Math.round(Number(li.amount_final)) || 0;
  const won = `${amt.toLocaleString("ko-KR")}원`;
  const dd = mdAt(li.done_at);
  if (completed) {
    if (stage === "거절·취소") out.push({ tone: "result", text: "종료" });
    else if (isExchange) out.push({ tone: "result", text: `재발송 ${dd}`.trim() });
    else if (method === "없음") out.push({ tone: "result", text: "환불 없이 종료" });
    else if (method === "카드취소") out.push({ tone: "result", text: `카드취소 끝 ${dd}`.trim() });
    else if (method === "포인트") out.push({ tone: "result", text: `포인트 ${won} 지급 ${dd}`.trim() });
    else { const last4 = s(li.account_last4); out.push({ tone: "result", text: `${won} 보냄 ${dd}`.trim() + (last4 ? ` · ${s(bankName) ? `${s(bankName)} ` : ""}****${last4}` : "") }); }
    if (stage !== "거절·취소" && ledgerHasExchangePart(li)) out.push({ tone: "result", text: "교환품 보냄" });
    return out;
  }
  // [2026-12-13 실화면] 다음 단계 버튼이 있어도 «남은 일»(보낼 돈·계좌·교환품 출고)은 보여 준다 — 숨기면 계좌가 안 보였음. pendingButton 은 «해결완료만 남음»만 숨김.
  if (isExchange) {
    const opt = exchangeMain(li.exchange_option); // [12-14] 첫 줄만 칩에(둘째 줄부터는 메모로 따로)
    out.push({ tone: "next", text: `교환품 출고 전${opt ? ` · ${opt}` : ""}` });
  } else if (method === "카드취소") {
    if (!opts?.pendingButton) out.push({ tone: "next", text: "해결완료만 남음" });
  } else if (method === "포인트") {
    out.push({ tone: "next", text: amt > 0 ? `포인트 ${won} 지급 전` : "포인트 금액 입력 전" });
  } else if (method === "없음") {
    if (!opts?.pendingButton) out.push({ tone: "next", text: "해결완료만 남음" });
  } else {
    const acct = s(li.account_number);
    if (s(li.transferred_at)) out.push({ tone: "next", text: `${won} 보냄 · 해결완료만 남음` });
    else if (amt <= 0) out.push({ tone: "next", text: "환불 금액 입력 전" });
    else if (!acct) out.push({ tone: "next", text: `${won} · 계좌 입력 전` });
    else out.push({ tone: "next", text: `${won} 보내기 전 · ${[s(bankName), acct, isExcludedHolder(li.account_holder) ? "예금주 확인" : s(li.account_holder)].filter(Boolean).join(" ")}` });
  }
  // [2026-12-17] 환불 기록에 교환할 상품도 같이 있으면 — 교환품 보내기도 남은 일로 보여 준다(까먹지 않게)
  if (!isExchange && ledgerHasExchangePart(li)) {
    const opt = exchangeMain(li.exchange_option);
    out.push({ tone: "next", text: `교환품 출고 전${opt ? ` · ${opt}` : ""}` });
  }
  return out;
}

export function returnStagePrefix(requestedOn: unknown, receivedOn: unknown): string {
  const recv = dateShortKo(receivedOn);
  if (recv) return `📦 도착 ${recv}`;
  const req = dateShortKo(requestedOn);
  if (req) return `📦 접수 ${req}`;
  return "";
}

// 완료일 짧은 표기 "MM.DD(요일)" — 💳 요약 전용(표시만).
function doneShortKo(v: unknown): string {
  const raw = String(v ?? "").trim();
  if (!raw) return "";
  const d = new Date(raw.includes("T") ? raw : raw.replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return "";
  const p2 = (n: number) => String(n).padStart(2, "0");
  const wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()] || "";
  return `${p2(d.getMonth() + 1)}.${p2(d.getDate())}(${wd})`;
}

// [2026-09-27] 목록 줄 금액 문구(4케이스). 계산 불변 — 값만 조합.
export function listAmountLine(o: {
  productSum: number; shippingFee: number; allLineSum: number; cardTotal: number;
  isCard: boolean; matchedCount: number; lineCount: number; orderCode?: string;
}): string {
  const w = (n: number) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
  const c = (n: number) => Math.round(Number(n) || 0).toLocaleString("ko-KR");
  const prod = Math.round(Number(o.productSum) || 0);
  const ship = Math.max(0, Math.round(Number(o.shippingFee) || 0));
  const isFull = o.matchedCount === o.lineCount && o.lineCount > 0;
  const orderTotal = o.isCard ? (Math.round(Number(o.cardTotal) || 0) || Math.round(Number(o.allLineSum) || 0)) : (Math.round(Number(o.allLineSum) || 0) + ship);
  // [C5 2026-09-27] 주문번호는 목록 줄에 이미 별도 표시 → 여기선 붙이지 않음(중복 제거).
  if (isFull && ship > 0 && !o.isCard) return `상품 ${c(prod)} + 배송비 ${c(ship)} = ${w(prod + ship)}`;
  if (isFull && ship === 0 && !o.isCard) return `${w(prod)} (무료배송)`;
  return `상품 ${w(prod)} · 주문 ${o.lineCount}개 중 ${o.matchedCount}개 (총 결제 ${w(orderTotal)})`;
}

// [③ 2026-09-27] 목록 금액 = 위(head)/아래(sub) 두 줄로. 값 공식은 listAmountLine 과 글자 그대로 동일(새 공식 없음).
export function listAmountParts(o: {
  productSum: number; shippingFee: number; allLineSum: number; cardTotal: number;
  isCard: boolean; matchedCount: number; lineCount: number; orderCode?: string;
}): { head: string; sub: string } {
  // [2026-12-13 사장님 「문장 헷갈림」] 아래 줄은 꼭 필요한 한 가지만: 배송비 포함 / 주문 N개 중 M개 / 카드 결제액. 무료배송은 안 씀.
  const w = (n: number) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
  const prod = Math.round(Number(o.productSum) || 0);
  const ship = Math.max(0, Math.round(Number(o.shippingFee) || 0));
  const isFull = o.matchedCount === o.lineCount && o.lineCount > 0;
  if (!isFull) return { head: w(prod), sub: `주문 ${o.lineCount}개 중 ${o.matchedCount}개` };
  if (o.isCard) return { head: w(prod), sub: `카드 결제 ${w(Math.round(Number(o.cardTotal) || 0) || Math.round(Number(o.allLineSum) || 0))}` };
  if (ship > 0) return { head: w(prod + ship), sub: `배송비 ${ship.toLocaleString("ko-KR")} 포함` };
  return { head: w(prod), sub: "" };
}

// [③ 2026-09-27] 목록 등록일 짧게 — 올해면 M/D(요일), 다른 해면 YYYY.M/D(요일). 유효하지 않으면 "".
export function dateShortLabel(value: unknown, now: Date = new Date()): string {
  const d = ymdToDate(value);
  if (!d) return "";
  const wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()] || "";
  const md = `${d.getMonth() + 1}/${d.getDate()}(${wd})`;
  return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}.${md}`;
}

// [2026-09-27] 처리창 기준 줄(항상). 「주문 총 결제 83,000원 = 상품 79,000 + 배송비 4,000」 (0이면 무료배송, 일부면 반품 개수).
export function baseSummaryLine(o: {
  orderTotal: number; productAll: number; shippingFee: number; isPartial: boolean; lineCount: number; selectedCount: number;
}): string {
  const w = (n: number) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
  const c = (n: number) => Math.round(Number(n) || 0).toLocaleString("ko-KR");
  const ship = Math.max(0, Math.round(Number(o.shippingFee) || 0));
  let t = `주문 총 결제 ${w(o.orderTotal)} = 상품 ${c(o.productAll)}`;
  t += ship > 0 ? ` + 배송비 ${c(ship)}` : " · 무료배송";
  if (o.isPartial) t += ` · ${o.lineCount}개 중 ${o.selectedCount}개 반품`;
  return t;
}

// [C5 2026-09-27] 카드 주문 기준 줄 — 「카드 결제 1,052,980원 · 상품 986,000 · 무료배송 · 4개 중 1개 반품」.
//   카드총액은 부가세·포인트가 반영된 실제 결제액이라 «=» 로 상품+배송비와 같지 않다 → · 로 나열만.
export function cardBaseSummaryLine(o: {
  cardTotal: number; productAll: number; shippingFee: number; isPartial: boolean; lineCount: number; selectedCount: number;
}): string {
  const w = (n: number) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;
  const c = (n: number) => Math.round(Number(n) || 0).toLocaleString("ko-KR");
  const ship = Math.max(0, Math.round(Number(o.shippingFee) || 0));
  let t = `카드 결제 ${w(o.cardTotal)} · 상품 ${c(o.productAll)}`;
  t += ship > 0 ? ` + 배송비 ${c(ship)}` : " · 무료배송";
  if (o.isPartial) t += ` · ${o.lineCount}개 중 ${o.selectedCount}개 반품`;
  return t;
}

export type LedgerSummaryInput = {
  kind?: unknown; method?: unknown; amount_final?: unknown; stage?: unknown;
  done_at?: unknown; bank?: unknown; account_holder?: unknown; exchange_option?: unknown;
  account_number?: unknown; account_last4?: unknown; card_total?: unknown; adjustments?: unknown;
  product_snapshot?: unknown;
};
// [2026-09-26 6차] 💳 요약 문구 — 사람말. 값 없으면 "".
//   bankName = 은행 전체이름(호출부에서 bankDisplayName 적용).
//   미완료 계좌이체는 계좌번호 «전체»(라우트가 미완료만 전체 반환), 완료는 «****뒤4»(30일 경과 시 뒤4도 없음).
export function ledgerSummaryLine(li: LedgerSummaryInput | null | undefined, bankName: string): string {
  if (!li) return "";
  const s = (v: unknown) => String(v ?? "").trim();
  const amt = Math.round(Number(li.amount_final)) || 0;
  const wonTxt = `${amt.toLocaleString("ko-KR")}원`;
  const stage = s(li.stage);
  const completed = !!s(li.done_at) || stage === "완료" || stage === "거절·취소";
  const isExchange = s(li.kind) === "교환" || s(li.kind) === "재발송";
  const method = s(li.method);
  const bn = s(bankName);
  // 카드 총결제액(없으면 amount_final 로 대체).
  const cardTotal = Math.max(0, Math.round(Number(li.card_total)) || 0) || amt;
  // [정정] 다시 받을 돈 = 저장된 «차감»(adjustments 음수 합의 절댓값). 총액−amount_final 역산 금지(옛 base 오염 방지).
  const deductTotal = (Array.isArray(li.adjustments) ? li.adjustments : []).reduce((sc, a) => {
    const amount = Math.round(Number((a as { amount?: unknown })?.amount)) || 0;
    return amount < 0 ? sc - amount : sc;
  }, 0);
  const refundBack = cardRefundBackAmount(deductTotal, 0);
  if (completed) {
    const dd = doneShortKo(li.done_at);
    if (isExchange) return `재발송함${dd ? ` · ${dd}` : ""}`;
    if (method === "없음") return "환불 없이 종료";
    if (method === "카드취소") return `카드 전체 취소함${refundBack > 0 ? ` · 반품비 ${refundBack.toLocaleString("ko-KR")}원 받음` : ""}${dd ? ` · ${dd}` : ""}`;
    const last4 = s(li.account_last4);
    const acctSeg = last4 ? `${bn ? `${bn} ` : ""}****${last4}` : bn;
    return `${wonTxt} 보냄${dd ? ` · ${dd}` : ""}${acctSeg ? ` · ${acctSeg}` : ""}`;
  }
  if (isExchange) return `교환 · 바꿀 옵션 ${exchangeMain(li.exchange_option) || "안 정함"}`;
  if (method === "카드취소" && cardTotal > 0) return `카드 전체 취소 ${cardTotal.toLocaleString("ko-KR")}원${refundBack > 0 ? ` · 반품비 ${refundBack.toLocaleString("ko-KR")}원` : ""}`;
  if (method === "포인트" && amt > 0) return `포인트로 돌려줄 금액 ${wonTxt}`;
  if (method === "계좌이체" && amt > 0) {
    // [6차] 옛 예금주(입니다 등)는 노출 금지 → 「예금주 확인 필요」
    const holderTxt = isExcludedHolder(li.account_holder) ? "예금주 확인 필요" : s(li.account_holder);
    const acct = [bn, s(li.account_number), holderTxt].filter(Boolean).join(" ");
    // 차감이 있으면 (base − 차감) 내역 표시. base = amount_final + 차감(= amount_base).
    const bd = deductTotal > 0 ? ` (${(amt + deductTotal).toLocaleString("ko-KR")} − 차감 ${deductTotal.toLocaleString("ko-KR")})` : "";
    return `보낼 돈 ${wonTxt}${bd}${acct ? ` · ${acct}` : ""}`;
  }
  return ""; // 아직 처리 전(값 없음) → 표시 안 함
}

export type RefundAdjustment = { label: string; amount: number };

/** [2026-10-23] 은행 앱에 붙여넣는 이체정보 한 줄: 「국민은행 46130204112708 홍채윤 69,000원」 — 목록·처리창 공용 */
export function transferCopyText(bankName: string, account: unknown, holder: unknown, amount: unknown): string {
  const s = (v: unknown) => String(v ?? "").trim();
  const amt = Math.round(Number(amount)) || 0;
  return [s(bankName), s(account).replace(/[^0-9]/g, ""), isExcludedHolder(holder) ? "" : s(holder), amt > 0 ? `${amt.toLocaleString("ko-KR")}원` : ""].filter(Boolean).join(" ");
}

/** [2026-10-23 14:44 사장님 「내용도 같이 복사돼야지 — 무슨 상품·왜 환불인지」] 이체정보 + 내용 여러 줄.
 *  1줄 = 은행 앱에 붙여넣는 이체정보, 그 아래 = 누구·주문번호 / 상품 / 사유 / 금액 계산. 빈 줄은 뺀다. */
export function transferCopyBlock(d: { bankName: string; account: unknown; holder: unknown; amount: unknown; nickname?: unknown; name?: unknown; orderCode?: unknown; products?: unknown; memo?: unknown; base?: unknown; deduct?: unknown; shipping?: unknown }): string {
  const s = (v: unknown) => String(v ?? "").trim();
  const n = (v: unknown) => Math.max(0, Math.round(Number(v)) || 0);
  const won = (v: number) => `${v.toLocaleString("ko-KR")}원`;
  const who = [s(d.nickname), s(d.name) && s(d.name) !== s(d.nickname) ? `(${s(d.name)})` : ""].join("");
  const amt = n(d.amount);
  const deduct = n(d.deduct);
  const base = n(d.base) || amt + deduct;
  const ship = n(d.shipping);
  const calc = deduct > 0 || ship > 0
    ? `${won(base - ship)}${ship > 0 ? ` + 배송비 ${won(ship)}` : ""}${deduct > 0 ? ` − 차감 ${won(deduct)}` : ""} = ${won(amt)}`
    : `환불 ${won(amt)}`;
  return [
    transferCopyText(d.bankName, d.account, d.holder, amt),
    [who, s(d.orderCode)].filter(Boolean).join(" · "),
    s(d.products),
    s(d.memo),
    calc,
  ].filter(Boolean).join("\n");
}

/** [2026-10-25 사장님 「자주 쓰는 내용·사유 중복 — 하나로」] 고객이슈 창의 «사유» 칩 한 줄.
 *  칩 하나가 ①메모 첫머리(memo) ②환불·교환 사유(reason — 상품문제면 반품비 0, 단순변심이면 반품비 칸) 둘 다 정한다.
 *  reason 값·뜻은 예전 사유 칩(단순변심/상품문제/기타)과 같다 — 금액 계산 무변경. 출고·기타는 사유 칸이 없다(환불 기록 없음).
 *  ship = 출고(누락 상품 픽업 후 출고·추가 주문건 확인) — 저장만 한다(출고 넘기기는 따로). */
export type IssueKind = "refund" | "exchange" | "ship" | "etc";
export type IssueMemoPreset = { label: string; memo: string; reason?: "단순변심" | "상품문제" | "기타"; /** 예전 칩이 남긴 메모 첫머리 — 다시 열 때 이 칩으로 보여 준다 */ alias?: string[] };
// [2026-10-26 사장님 확정] 환불 6 · 교환 4 · 출고 3. reason(반품비 판정)은 예전 칩과 같은 뜻으로 이어 붙임 — 금액 계산 무변경.
export const ISSUE_MEMO_PRESETS: Record<IssueKind, IssueMemoPreset[]> = {
  // [2026-12-10 사장님 「품절·맘대로 주문(재고 없음)·불량·단순변심 / 교환은 변심·불량·재고 없어 다른 걸로」 + 지난 기록 222건 실측]
  //   메모 첫머리(memo)는 예전 문구 그대로 둬서 옛 기록도 같은 칩으로 보인다. 품절·주문취소·재고없음 = 돌려받을 물건 없음(회수 단계 건너뜀).
  refund: [
    { label: "품절·재고없음", memo: "품절 상품 환불", reason: "상품문제", alias: ["품절상품 환불", "품절상품 주문", "품절상품주문 환불"] },
    { label: "주문취소", memo: "주문 취소 환불", reason: "단순변심", alias: ["물건 챙기기 전 환불"] },
    { label: "불량·오배송", memo: "상품불량 환불", reason: "상품문제", alias: ["불량·하자 환불", "오배송 환불"] },
    // [2026-12-13 사장님 조아라 「출고했는데 옷이 안 왔대 — 분실 사고 환불」] 돌려받을 물건 없음(회수·도착·업체 반납 건너뜀) · 사업자 쪽 사고라 반품비 0
    { label: "분실·미수령", memo: "배송 분실 환불", reason: "상품문제", alias: ["분실 환불", "미수령 환불"] },
    { label: "단순변심", memo: "단순변심 환불", reason: "단순변심" },
    { label: "기타", memo: "", reason: "기타" },
  ],
  exchange: [
    { label: "단순변심", memo: "단순변심 교환", reason: "단순변심", alias: ["사이즈 교환", "색상 교환"] },
    { label: "불량·오배송", memo: "상품불량 교환", reason: "상품문제", alias: ["불량 교환", "오배송 교환"] },
    { label: "재고없어 다른상품", memo: "재고 없음 다른 상품 교환", reason: "상품문제" },
    { label: "기타", memo: "", reason: "기타" },
  ],
  // 출고 이슈 = «확인이 먼저인 기록». 저장만 — 출고 넘기기는 목록·주문상세 버튼으로 따로.
  ship: [
    { label: "방종후 주문건", memo: "방송 종료 후 주문건" },
    { label: "추가주문", memo: "추가 주문건", alias: ["추가 주문건 — 확인 먼저"] },
    { label: "기타", memo: "" },
  ],
  // [2026-12-13 사장님 지난 기타 이슈 실측 — 「늦게 입금확인 픽업 후 출고」·「반품건 들어오면 출고」·누락] 기타 = 대부분 «나중에 보낼 것» 기록
  etc: [
    { label: "누락 상품 출고", memo: "누락 상품 — 픽업 후 출고" },
    { label: "늦은 입금 출고", memo: "늦은 입금 — 픽업 후 출고" },
    { label: "반품 오면 출고", memo: "반품 들어오면 출고" },
    { label: "기타", memo: "" },
  ],
};

/** 다시 열 때 어떤 사유 칩이 눌려 있었는지 — 메모 첫 줄이 칩 문구(또는 예전 문구)로 시작하면 그 칩, 아니면 저장된 사유와 이름이 같은 칩(단순변심·기타). 못 고르면 "". */
export function presetFromSaved(kind: IssueKind, memo: unknown, reason: unknown): string {
  const list = ISSUE_MEMO_PRESETS[kind] || [];
  const first = String(memo ?? "").split("\n")[0].trim();
  const starts = (m: string) => Boolean(m) && (first === m || first.startsWith(`${m} · `));
  const byMemo = first ? list.find((p) => starts(p.memo) || (p.alias || []).some(starts)) : undefined;
  if (byMemo) return byMemo.label;
  const r = String(reason ?? "").trim();
  const byReason = r ? list.find((p) => p.label === r && p.reason === r) : undefined;
  if (byReason) return byReason.label;
  // 메모에 칩 낱말(불량·오배송·품절…)이 들어 있고 사유도 맞으면 그 칩(예: 「팔 단면이 다름 불량 교환」 + 상품문제 → 상품불량)
  const WORDS: Record<string, string[]> = { "불량·오배송": ["불량", "하자", "오배송"], "품절·재고없음": ["품절"], "분실·미수령": ["분실", "미수령", "사라졌"], "재고없어 다른상품": ["재고"], 주문취소: ["취소"], 단순변심: ["변심", "사이즈", "색상"] };
  const byWord = first ? list.find((p) => (!r || p.reason === r) && p.label !== "기타" && (WORDS[p.label] || [p.label]).some((w) => first.includes(w))) : undefined;
  return byWord ? byWord.label : "";
}

/** 고객이슈 유형 → admin_tasks.task_type (shipping 은 서버가 이미 받는 값 — DB 변경 없음). */
export function issueKindTaskType(kind: IssueKind): string {
  return kind === "refund" ? "refund" : kind === "exchange" ? "exchange" : kind === "ship" ? "shipping" : "general";
}
/** admin_tasks 유형들 → 창의 유형. */
export function issueKindFromTaskTypes(types: readonly unknown[], fallbackKind?: string): IssueKind {
  const t = (types || []).map((x) => String(x ?? "").trim().toLowerCase());
  if (t.includes("exchange")) return "exchange";
  if (t.includes("refund") || t.includes("return")) return "refund";
  if (t.includes("shipping")) return "ship";
  if (t.includes("general")) return "etc";
  return fallbackKind === "교환" ? "exchange" : "refund";
}

export function isValidStage(v: unknown): v is RefundStage {
  return typeof v === "string" && (REFUND_STAGES as readonly string[]).includes(v);
}
export function isValidKind(v: unknown): v is RefundKind {
  return typeof v === "string" && (REFUND_KINDS as readonly string[]).includes(v);
}
export function isValidMethod(v: unknown): v is RefundMethod {
  return typeof v === "string" && (REFUND_METHODS as readonly string[]).includes(v);
}

export function digitsOnly(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

/** 계좌번호 뒷 4자리(목록·엑셀에 노출하는 유일한 계좌 정보). */
export function accountLast4(account: unknown): string {
  const d = digitsOnly(account);
  return d.length >= 4 ? d.slice(-4) : d;
}

/** 조정줄을 정규화 — label 문자열 + amount 정수(차감은 음수). 깨진 값은 버린다. */
export function normalizeAdjustments(input: unknown): RefundAdjustment[] {
  if (!Array.isArray(input)) return [];
  const out: RefundAdjustment[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const label = String((raw as { label?: unknown }).label ?? "").trim().slice(0, 120);
    const amount = Math.round(Number((raw as { amount?: unknown }).amount));
    if (!Number.isFinite(amount) || amount === 0) {
      if (!label) continue;
    }
    out.push({ label, amount: Number.isFinite(amount) ? amount : 0 });
  }
  return out;
}

/**
 * 최종 환불액 = 상품금액(base) + 조정줄 합(차감은 음수). 음수면 0으로 막는다.
 * ⚠️ 서버가 이 함수로 «다시 계산»해서 저장한다. 클라이언트가 보낸 amount_final 은 믿지 않는다.
 */
export function computeAmountFinal(base: unknown, adjustments: unknown): number {
  const b = Math.round(Number(base));
  const safeBase = Number.isFinite(b) ? b : 0;
  const adjSum = normalizeAdjustments(adjustments).reduce((s, a) => s + a.amount, 0);
  return Math.max(0, safeBase + adjSum);
}

// ── [2026-09-26] 처리 창 입력 보조(표시·입력 전용, 저장은 서버가 amount_final 재계산) ──

/** 숫자에 천단위 쉼표 — "69000" → "69,000" */
export function formatComma(n: unknown): string {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? v.toLocaleString("ko-KR") : "0";
}

/** 쉼표·문자 섞인 입력에서 숫자만 → 양의 정수(부호는 버튼으로 받으므로 여기선 절대값). */
export function parseAmountInput(s: unknown): number {
  const d = String(s ?? "").replace(/[^0-9]/g, "");
  return d ? Number(d) : 0;
}

/** 교환은 금액 대신 옵션/송장을 받는다 → 금액 영역이 필요 없다. */
export function kindNeedsAmount(kind: unknown): boolean {
  return String(kind ?? "").trim() !== "교환";
}

/** 처리 창 조정 줄(부호 버튼 + 양수 금액) */
export type RefundAdjRow = { label: string; sign: "차감" | "추가"; amount: number };

/** 화면 줄 → 저장형(차감은 음수). 기존 adjustments 형식 유지. 라벨·금액 둘 다 없으면 버림. */
export function adjRowsToStored(rows: RefundAdjRow[]): RefundAdjustment[] {
  if (!Array.isArray(rows)) return [];
  const out: RefundAdjustment[] = [];
  for (const r of rows) {
    const label = String(r?.label ?? "").trim().slice(0, 120);
    const abs = Math.abs(Math.round(Number(r?.amount)) || 0);
    const amount = r?.sign === "차감" ? -abs : abs;
    if (!label && amount === 0) continue;
    out.push({ label, amount });
  }
  return out;
}

/** 저장형(음수/양수) → 화면 줄(부호 버튼 + 양수). 기존 값 편집용. */
export function storedToAdjRows(adjs: unknown): RefundAdjRow[] {
  return normalizeAdjustments(adjs).map((a) => ({
    label: a.label,
    sign: a.amount < 0 ? "차감" : "추가",
    amount: Math.abs(a.amount),
  }));
}

// ── [2026-09-26] 「돌려받을 상품」 선택 → 환불 상품금액(amount_base) 계산 ──
//   ⚠️ 돈을 만들지 않는다. 이미 계산된 줄 합계(submitRowLineTotal 기준)를 «고른 만큼» 더할 뿐.
//   포인트 사용/할인은 «자동 차감하지 않는다»(안내만) — 여기 계산에 절대 넣지 않는다.
export type RefundLineSel = { lineTotal: number; qty: number; unit: number; selectedQty: number };

/** 한 줄의 환불 금액 — 전량이면 정확한 줄 합계(반올림 오차 방지), 일부면 단가×고른수량. */
export function lineRefundAmount(sel: RefundLineSel): number {
  const qty = Math.max(0, Math.round(Number(sel?.qty)) || 0);
  const picked = Math.max(0, Math.min(Math.round(Number(sel?.selectedQty)) || 0, qty));
  if (picked === 0) return 0;
  const lineTotal = Math.max(0, Math.round(Number(sel?.lineTotal)) || 0);
  if (picked === qty) return lineTotal;
  const unit = Math.max(0, Math.floor(Number(sel?.unit)) || 0);
  return Math.max(0, unit * picked);
}

/** 상품금액(amount_base) = 고른 줄들의 합 (+ 배송비 체크 시 배송비). 포인트/할인 미반영. */
export function computeRefundBase(sels: RefundLineSel[], includeShipping: boolean, shippingFee: unknown): number {
  const items = (Array.isArray(sels) ? sels : []).reduce((s, x) => s + lineRefundAmount(x), 0);
  const ship = includeShipping ? Math.max(0, Math.round(Number(shippingFee)) || 0) : 0;
  return items + ship;
}

/** done_at 이후 N일(기본 30) 지났으면 전체 계좌번호를 가려야 한다. */
export function shouldHideAccountNumber(doneAt: unknown, now: number, days = 30): boolean {
  const s = String(doneAt ?? "").trim();
  if (!s) return false;
  const t = new Date(s.includes("T") ? s : s.replace(" ", "T")).getTime();
  if (Number.isNaN(t)) return false;
  return now - t > days * 24 * 60 * 60 * 1000;
}

/** 고객이슈 status → 장부 단계 (이전용). */
export function stageFromIssueStatus(status: unknown): RefundStage {
  const s = String(status ?? "").trim().toLowerCase();
  if (s === "done" || s.includes("resolve") || s.includes("완료") || s.includes("해결")) return "완료";
  if (s === "deleted" || s.includes("삭제") || s.includes("취소")) return "거절·취소";
  return "접수";
}

/** 고객이슈 task_type → 장부 구분 (이전용). exchange→교환, refund/return→반품, 그 외→반품. */
export function kindFromTaskType(taskType: unknown): RefundKind {
  const t = String(taskType ?? "").trim().toLowerCase();
  if (t === "exchange" || t.includes("교환")) return "교환";
  if (t === "reship" || t.includes("재발송")) return "재발송";
  return "반품"; // refund / return / 그 외
}

/** 고객이슈 raw_payload.items → 장부 product_snapshot 배열. */
export function productSnapshotFromItems(items: unknown): Array<{ productId: string; productName: string; color: string; size: string; qty: number }> {
  if (!Array.isArray(items)) return [];
  return items.map((raw) => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    return {
      productId: String(r.productId ?? r.product_id ?? "").trim(),
      productName: String(r.productName ?? r.product_name ?? "").trim(),
      color: String(r.color ?? "").trim(),
      size: String(r.size ?? "").trim(),
      qty: Math.max(1, Math.round(Number(r.qty)) || 1),
    };
  });
}

/** 고객이슈 1건(admin_tasks) → 장부 줄 초안(이전용). admin_task_id 는 UNIQUE 라 재실행해도 중복 안 생김. */
export function mapIssueToLedgerDraft(
  task: Record<string, unknown>,
  orderAmountBase: number,
): {
  admin_task_id: string;
  kind: RefundKind;
  stage: RefundStage;
  reason: string;
  amount_base: number;
  product_snapshot: ReturnType<typeof productSnapshotFromItems>;
} {
  const rawPayload = (task.raw_payload && typeof task.raw_payload === "object" ? task.raw_payload : {}) as Record<string, unknown>;
  return {
    admin_task_id: String(task.id ?? "").trim(),
    kind: kindFromTaskType(task.task_type),
    stage: stageFromIssueStatus(task.status),
    reason: String(task.body ?? task.title ?? "").trim().slice(0, 2000),
    amount_base: Math.max(0, Math.round(Number(orderAmountBase)) || 0),
    product_snapshot: productSnapshotFromItems(rawPayload.items),
  };
}
