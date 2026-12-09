// ── [2026-08-31 사장님 요청] 고객용 주문내역 복사 텍스트 ──
//   주문 상세 서랍(LiveOrderDetailDrawer)의 「고객용 복사」와 주문서 목록의 「주문서 복사」가
//   같은 텍스트를 쓰도록 한 곳으로 분리했다. 읽기 전용 — 어떤 데이터도 변경하지 않는다.
//   금액 계산은 서랍 화면 표시값과 동일한 기준(상품금액/배송비/카드추가금/포인트).
import type { LiveOrder } from "./types";
import { formatOrderOptionText } from "@/lib/orderOptionText";
import { formatKoreanPhone } from "@/lib/order/phone";
// [2026-09-08] 입금계좌 문구는 설정 › 상점 정보에서 온다(하드코딩 제거). 아직 못 읽었으면 예전 값.
import { acceptedAccountDigits, bankLine, guideBankAccount, isAcceptedBankAccount } from "@/lib/shopInfo";
import type { ShopInfo } from "@/lib/shopInfo";
import { getShopInfoSnapshot } from "@/lib/useShopInfo";

// [2026-10-22 사장님 요청] 복사·쪽지의 입금계좌 = ①그 주문에 배정돼 손님이 본 계좌(orders.payment_bank_* 스냅샷)
//   → ②없으면(옛 주문) 설정 라우팅이 «전체 공통»으로 가리키는 계좌 → ③그것도 없으면 기존 계좌.
//   전에는 항상 ③(기존 계좌)만 써서 설정을 농협으로 바꿔도 복사 문구는 하나은행이던 것. 표시·문구 전용(돈 무관).
export function bankLineForOrder(order: Pick<LiveOrder, "paymentBank"> | null | undefined, info: ShopInfo = getShopInfoSnapshot()): string {
  const snap = order?.paymentBank;
  // [2026-10-24] 기록된 계좌가 지금 입금받는 계좌가 아니면(새마을 — 사장님 「이제 입금 못 받아」) 지금 안내 계좌로.
  if (snap && snap.bankName && snap.bankAccount && snap.bankHolder && isAcceptedBankAccount(snap, acceptedAccountDigits(info))) return bankLine(snap);
  return bankLine(guideBankAccount(info));
}

function money(value: unknown) {
  return `${Number(value || 0).toLocaleString()}원`;
}

function clean(value: unknown) {
  return String(value ?? "").trim();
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

// [고객용 복사 · 2026-07-22 사장님 지시] 배송정보+주문내역+금액을 고객에게 붙여넣기 좋은 텍스트로.
//   orderForView: 화면에 보이는 주문(상세 서랍은 로컬 수정본을 넘긴다). rawOrder: 원본(스네이크 필드 보조).
// 상세 서랍과 동일한 금액 계산 (LiveOrderDetailDrawer 442~493과 같은 기준) — 복사·결제요청이 함께 쓴다.
function computeAmounts(orderForView: LiveOrder, rawOrder?: LiveOrder) {
  const raw = (rawOrder ?? orderForView) as unknown as Record<string, unknown>;
  const view = orderForView as unknown as Record<string, unknown>;
  const items = Array.isArray(orderForView.items) ? orderForView.items : [];
  const productAmount = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const shippingFee = Number(orderForView.shippingFee || 0);
  const paymentMethodText = String(raw.paymentMethod ?? raw.payment_method ?? raw.payment_type ?? "");
  const isCardPaymentDisplay = paymentMethodText.includes("카드");
  const cardPaymentExtraAmount =
    Number(raw.cardExtraAmount ?? raw.card_extra_amount ?? raw.vat_amount ?? raw.vatAmount ?? 0) || 0;
  const cardPaymentExpectedTotal =
    Number(
      raw.cardPaymentTotalAmount ??
        raw.card_payment_total_amount ??
        raw.adjusted_total_price ??
        raw.adjustedTotalPrice ??
        raw.total_price ??
        raw.totalPrice ??
        raw.final_amount ??
        raw.finalAmount ??
        0
    ) ||
    productAmount + shippingFee + cardPaymentExtraAmount;
  const totalAmount = productAmount + shippingFee;
  const pointUsedAmount =
    Number(view.pointUsedAmount ?? view.point_used_amount ?? raw.pointUsedAmount ?? raw.point_used_amount ?? 0) || 0;
  const payableTotal = isCardPaymentDisplay
    ? cardPaymentExpectedTotal
    : Math.max(0, totalAmount - (pointUsedAmount > 0 ? pointUsedAmount : 0));
  return { items, productAmount, shippingFee, isCardPaymentDisplay, cardPaymentExtraAmount, payableTotal };
}

// [2026-12-08 사장님 요청] 상세 복사를 짧게 — 주문내역·배송지는 꼭, 맨 끝에 손님이 직접 입금확인 보는 방법.
//   금액 계산(computeAmounts)·입금계좌(bankLineForOrder)는 예전 그대로. 표시·문구 전용(데이터 무변경).
export const CUSTOMER_SELF_CHECK_URL = "https://ruru-order.vercel.app/myorder";

function pointUsedOf(orderForView: LiveOrder, rawOrder?: LiveOrder) {
  const view = orderForView as unknown as Record<string, unknown>;
  const raw = (rawOrder ?? orderForView) as unknown as Record<string, unknown>;
  return Number(view.pointUsedAmount ?? view.point_used_amount ?? raw.pointUsedAmount ?? raw.point_used_amount ?? 0) || 0;
}

// [2026-12-09 22:58 사장님 「카톡에서 더보기로 넘어감 — 쓸데없는 말·주문번호 빼고 담백하게, 팩트만」]
//   표시·문구 전용. 금액 계산(computeAmounts)·입금계좌(bankLineForOrder)·입금 상태 판정은 예전 그대로.
function orderedAtText(o: LiveOrder): string {
  const t = Date.parse(String(o.createdAt || ""));
  if (!Number.isFinite(t)) return "";
  const k = new Date(t + 9 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const wd = ["일", "월", "화", "수", "목", "금", "토"][k.getUTCDay()];
  return `${pad(k.getUTCMonth() + 1)}.${pad(k.getUTCDate())}(${wd}) ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`;
}

// [2026-12-10 00:13 사장님 「폰에서 보기 좋게 — 문단·정렬」] 한 줄에 한 가지만, 줄 앞에 제목 그림.
//   폰 카톡 폭(약 20자)에서 숫자·계좌가 중간에 안 꺾이게 짧은 줄로 나눔. 표시·문구 전용.
function bankParts(line: string): string[] {
  const m = line.match(/^(.*?)\s+([0-9][0-9-]*)\s*\((.+)\)\s*$/);
  if (!m) return [line];
  return [`${m[1]} ${m[2]}`, `예금주 ${m[3]}`];
}

// 주문 상품 + 금액
function orderBodyLines(orderForView: LiveOrder, rawOrder?: LiveOrder): string[] {
  const { items, shippingFee, isCardPaymentDisplay, cardPaymentExtraAmount, payableTotal } = computeAmounts(orderForView, rawOrder);
  const lines: string[] = [];
  for (const item of items) {
    const opt = formatOrderOptionText(item.color, item.size); // [2026-08-31] 없음 숨김·「사이즈 6」 표기
    lines.push(`🛍 ${item.productName}`);
    if (opt) lines.push(opt);
    lines.push(`${Number(item.qty) || 1}개 · ${money(Number(item.amount) || 0)}`);
  }
  lines.push("");
  lines.push(`배송비 ${money(shippingFee)}`);
  if (isCardPaymentDisplay && cardPaymentExtraAmount > 0) lines.push(`카드수수료 ${money(cardPaymentExtraAmount)}`);
  const pointUsed = pointUsedOf(orderForView, rawOrder);
  if (pointUsed > 0) lines.push(`포인트 -${money(pointUsed)}`);
  lines.push(`💰 총 ${money(payableTotal)}`);
  return lines;
}

// 입금 상태(완료면 한 줄, 미입금이면 계좌 안내)
function payLines(orderForView: LiveOrder, rawOrder?: LiveOrder): string[] {
  const { payableTotal } = computeAmounts(orderForView, rawOrder);
  const ps = String(orderForView.paymentStatus || "");
  if (ps === "card_paid") return ["✅ 카드결제 완료"];
  if (["paid", "auto_paid", "manual_paid"].includes(ps)) return ["✅ 입금확인 완료"];
  if (ps === "unpaid" || ps === "manual_match_needed") {
    return ["", "💳 입금계좌", ...bankParts(bankLineForOrder(orderForView)), `입금액 ${money(payableTotal)}`, "(입금 후 10~30분 안에 자동 확인)"];
  }
  if (ps === "card_unpaid") return ["", "💳 카드결제", "카톡으로 온 결제 링크에서", "결제해 주세요"];
  return [];
}

function shipKey(o: LiveOrder) {
  return [String(o.recipientName || o.name || "").trim(), String(o.recipientPhone || o.phone || "").replace(/[^0-9]/g, ""), getCustomerAddress(o)].join("|");
}

// 받는 분·주소·메모
function shipLines(o: LiveOrder): string[] {
  const name = String(o.recipientName || "").trim() || String(o.name || "").trim();
  const phone = String(o.recipientPhone || "").trim() || String(o.phone || "").trim();
  const addressText = getCustomerAddress(o);
  const zip = String(o.zipcode || "").trim();
  const lines: string[] = ["📍 배송지", [name, phone ? formatKoreanPhone(phone) : ""].filter(Boolean).join(" · ")];
  if (addressText) lines.push(`${zip ? `(${zip}) ` : ""}${addressText}`);
  if (String(o.deliveryMemo || "").trim()) lines.push(`메모: ${String(o.deliveryMemo).trim()}`);
  return lines;
}

function guideLines(): string[] {
  return ["🔎 주문·입금 확인", "사이트 ⋮ → 주문내역", CUSTOMER_SELF_CHECK_URL];
}

export function buildCustomerOrderCopyText(orderForView: LiveOrder, rawOrder?: LiveOrder): string {
  const o = orderForView;
  const who = clean(o.nickname) || clean(o.name) || "손님";
  const when = orderedAtText(o);
  const lines = [
    `[루루동이] ${who}님 주문`,
    ...(when ? [when] : []),
    "",
    ...orderBodyLines(o, rawOrder),
    ...payLines(o, rawOrder),
    "",
    ...shipLines(o),
    "",
    ...guideLines(),
  ];
  return lines.join("\n");
}

// [2026-12-08] 여러 주문서 상세를 한 번에 — 받는 곳이 같으면 배송지는 한 번만.
const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
export function buildManyCustomerOrderCopyText(orders: LiveOrder[]): string {
  if (orders.length === 0) return "";
  if (orders.length === 1) return buildCustomerOrderCopyText(orders[0]);
  const sameShip = orders.every((o) => shipKey(o) === shipKey(orders[0]));
  const who = clean(orders[0].nickname) || clean(orders[0].name) || "손님";
  const sameWho = orders.every((o) => (clean(o.nickname) || clean(o.name)) === (clean(orders[0].nickname) || clean(orders[0].name)));
  const out: string[] = [];
  out.push(sameWho ? `[루루동이] ${who}님 주문 ${orders.length}건` : `[루루동이] 주문 ${orders.length}건`);
  orders.forEach((o, idx) => {
    out.push("", "━━━━━━━━━━");
    const when = orderedAtText(o);
    const num = CIRCLED[idx] || `${idx + 1})`;
    const label = [sameWho ? "" : `${clean(o.nickname) || clean(o.name) || "손님"}님`, when].filter(Boolean).join(" ");
    out.push(`${num}${label ? ` ${label}` : ""}`, "");
    out.push(...orderBodyLines(o));
    out.push(...payLines(o));
    if (!sameShip) out.push("", ...shipLines(o));
  });
  out.push("", "━━━━━━━━━━");
  if (sameShip) out.push(...shipLines(orders[0]), "");
  out.push(...guideLines());
  return out.join("\n");
}

// ── [2026-08-31 사장님 요청] 제출된 주문서 「결제요청」 쪽지 문구 ──
//   결제수단·입금상태에 맞는 문구. 이미 확인 끝났거나 취소된 주문이면 null(보낼 필요 없음).
//   발송은 기존 쪽지 API(/api/admin-live/customer-note) 재사용 — 주문/입금/정산 데이터 무접촉.
export function buildPaymentRequestNote(order: LiveOrder): { title: string; message: string } | null {
  const ps = String(order.paymentStatus || "");
  if (["paid", "auto_paid", "manual_paid", "card_paid", "canceled"].includes(ps)) return null;
  const { payableTotal } = computeAmounts(order);
  const nick = String(order.nickname || order.name || "고객").trim();

  if (ps === "card_unpaid") {
    // [2026-08-31 사장님 지시] 카드결제 링크는 카카오톡으로 간다 — 어디서 뭘 누르면 되는지 구체적으로.
    // [2026-09-03 사장님 정정] 링크 발신자는 「루루동이」가 아니라 결제업체 「페이스터」 — 실제 발신자명으로 안내(모르는 업체라 안 누를까 봐 안심 문구 포함).
    return {
      title: "💳 카드결제 안내",
      message: `${nick}님, 주문서 잘 받았어요! 카드결제가 아직 완료 전이에요.\n\n결제하실 금액: ${money(payableTotal)}\n\n📱 카카오톡으로 카드결제 링크를 보내드렸어요.\n카카오톡을 열어 결제업체 「페이스터」가 보낸 메시지의 링크를 누르고, 안내에 따라 결제를 완료해주세요.\n(페이스터는 루루동이가 쓰는 카드결제 업체예요 — 안심하고 결제하셔도 돼요)\n\n결제가 확인되면 바로 주문 처리해드릴게요 🙂 링크가 안 보이시면 방송 채팅이나 쪽지로 말씀해주세요.`,
    };
  }
  // 무통장 (unpaid / manual_match_needed)
  return {
    title: "💳 입금 안내",
    // 계좌는 설정 › 상점 정보 값
    message: `${nick}님, 주문서 잘 받았어요! 아직 입금 확인 전이에요.\n\n💳 입금계좌: ${bankLineForOrder(order)}\n입금하실 금액: ${money(payableTotal)}\n\n※ 이미 입금하셨다면 확인까지 보통 10분, 늦어도 30분 걸려요. 조금만 기다려주세요 🙂`,
  };
}

// [2026-10-26] 결제요청 쪽지와 같이 보내는 카톡 알림톡(입금 안내) 변수 — 무통장 미입금만. 카드 미결제는 결제 링크가
//   이미 카톡으로 가서 안 보냄. 금액·계좌는 위 쪽지와 같은 값(표시 전용). 템플릿 ID 가 없으면 서버가 쪽지만 보낸다.
export function buildPaymentRequestKakao(order: LiveOrder): { kind: "unpaid"; vars: Record<string, string> } | null {
  const ps = String(order.paymentStatus || "");
  if (["paid", "auto_paid", "manual_paid", "card_paid", "canceled", "card_unpaid"].includes(ps)) return null;
  const { payableTotal } = computeAmounts(order);
  return {
    kind: "unpaid",
    vars: {
      닉네임: String(order.nickname || order.name || "고객").trim(),
      주문번호: String(order.orderNo || "").trim(),
      금액: money(payableTotal),
      계좌: bankLineForOrder(order),
    },
  };
}

/** 쪽지 + 카톡 결과 토스트 문구 */
export function paymentRequestToast(who: string, kakao: { status?: string; sent?: number } | null | undefined): string {
  const base = `${who}님께 결제요청 쪽지를 보냈어요.`;
  if (!kakao) return base;
  if (kakao.status === "sent" && Number(kakao.sent) > 0) return `${who}님께 결제요청 쪽지 + 카톡 알림을 보냈어요.`;
  if (kakao.status === "not_configured") return base;
  if (kakao.status === "no_phone") return `${base}
카톡은 휴대폰 번호가 아니라 못 보냈어요.`;
  return `${base}
카톡 알림은 실패했어요(설정 › 카톡 알림 확인).`;
}

// [2026-08-31 사장님 요청 · 돈 계산기] 주문 금액이 바뀌어 입금이 부족할 때 보내는 추가입금 쪽지.
//   계좌는 설정 › 상점 정보 값.
export function buildExtraDepositRequestNote(nick: string, shortage: number, order?: Pick<LiveOrder, "paymentBank"> | null): { title: string; message: string } {
  return {
    title: "💳 추가 입금 안내",
    message: `${nick}님, 주문 내용이 바뀌어서 금액이 조금 달라졌어요.\n\n더 입금하실 금액: ${money(shortage)}\n💳 입금계좌: ${bankLineForOrder(order)}\n\n입금해주시면 바로 확인해드릴게요 🙂`,
  };
}

// ── [2026-11-15 사장님 「주문서 복사 — 간단하게 주문내용만, 상세 복사 등등」] ──
//   「주문내용 복사」 = 닉네임 + 상품·옵션·수량만(금액·주소·계좌 없음). 업체 주문·손님 확인용.
//   「상세 복사」 = 위 buildCustomerOrderCopyText(주소·금액·입금 안내) 그대로.
//   여러 주문 선택 → 한 번에 주문내용 복사. 읽기 전용.
export function buildOrderItemsCopyText(order: LiveOrder, opts: { withHeader?: boolean } = {}): string {
  const items = Array.isArray(order.items) ? order.items : [];
  const lines: string[] = [];
  const who = [clean(order.nickname), clean(order.name) && clean(order.name) !== clean(order.nickname) ? `(${clean(order.name)})` : ""].filter(Boolean).join(" ");
  if (opts.withHeader !== false) lines.push(`${who || "손님"} 주문내용`);
  let totalQty = 0;
  for (const item of items) {
    const qty = Number(item.qty) || 1;
    totalQty += qty;
    const opt = formatOrderOptionText(item.color, item.size);
    lines.push(`- ${clean(item.productName)}${opt ? ` (${opt})` : ""} ${qty}개`);
  }
  if (items.length > 1) lines.push(`총 ${totalQty}개`);
  return lines.join("\n");
}

export function buildManyOrderItemsCopyText(orders: LiveOrder[]): string {
  return orders.map((o) => buildOrderItemsCopyText(o)).join("\n\n");
}
