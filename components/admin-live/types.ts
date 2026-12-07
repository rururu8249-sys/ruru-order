export type LiveOrderPaymentStatus =
  | "paid"
  | "unpaid"
  | "manual_match_needed"
  | "auto_paid"
  | "manual_paid"
  | "card_paid"
  | "card_unpaid"
  | "canceled";

export type LiveOrderItemChangeHistory = {
  changed_at?: string;
  source?: string;
  row_id?: number;
  product_changed?: boolean;
  amount_changed?: boolean;
  before?: {
    product_name?: string;
    color?: string;
    size?: string;
    qty?: number;
    product_price?: number;
    adjusted_product_price?: number;
    adjusted_total_price?: number;
    final_amount?: number | null;
  };
  after?: {
    product_name?: string;
    color?: string;
    size?: string;
    qty?: number;
    product_price?: number;
    adjusted_product_price?: number;
    adjusted_total_price?: number;
    final_amount?: number | null;
  };
};

export type LiveOrderItem = {
  id: string;
  // [2026-08-31] 등록상품 주문이면 products.id — 주문상세 사진 표시용(표시 전용)
  productId?: string | null;
  eventGiftWinnerId?: string | null;
  productName: string;
  optionText: string;
  color?: string;
  size?: string;
  qty: number;
  unitPrice?: number;
  amount: number;
  inventoryDeductionStatus?: string | null;
  inventoryDeductionMemo?: string | null;
  inventoryDeductedAt?: string | null;
  inventoryRestoreStatus?: string | null;
  inventoryRestoreMemo?: string | null;
  inventoryRestoredAt?: string | null;
  productEditCount?: number;
  amountEditCount?: number;
  changeHistory?: LiveOrderItemChangeHistory[];
  // [㉕-C] 물건챙기기·출력 기록(표시 전용). picked=②봉투 담음·collected=①모음.
  pickedAt?: string | null;
  collectedAt?: string | null;
  // [a2-3] 주문 시점 원가(1개 단가·표시 전용)
  costPriceSnapshot?: number | null;
  invoicePrintedAt?: string | null;
  pickingListPrintedAt?: string | null;
  repickRequiredAt?: string | null;
  repickBefore?: {
    product_name?: string | null;
    color?: string | null;
    size?: string | null;
    qty?: number | null;
  } | null;
  repickResolvedAt?: string | null;
  // [2026-10-22 지난 주문 가져오기] orders.pick_pulled_* (표시·챙기기 전용, 돈 무관)
  pickPulledAt?: string | null;
  pickPulledFor?: string | null;
  pickPulledReason?: string | null;
  /** [2026-10-23] 출고 넘기기 — 넘긴 방송 id(쇼핑몰 날짜면 없음)·넘긴 곳 이름 */
  pickPulledBroadcastId?: string | null;
  pickPulledTarget?: string | null;
  /** [2026-11-01] 구독 인증 무료배송으로 들어온 주문 줄(표시 전용) */
  subscribeFreeShipAt?: string | null;
  /** [2026-12-08] 구독 본인 응답 — 이 주문서에서 뺀 앞 주문서 배송비 / (앞 주문서 쪽) 돌려준 다음 주문서. 표시 전용 */
  subscribeShipCreditAmount?: number | null;
  subscribeShipCreditedTo?: string | null;
};

/** [2026-10-22] 오늘 주문서에 «가져온 줄만» 묶어 보여주는 가상 묶음 표식. 원래 주문엔 없음(undefined). */
export type LiveOrderPickPull = {
  pulledFor: string;
  pulledAt: string | null;
  reason: string;
  /** [2026-10-23] 넘긴 방송 id(쇼핑몰 날짜면 "") · 넘긴 곳 이름 */
  broadcastId?: string;
  target?: string;
  /** 원래 주문 LiveOrder.id(=groupId) — 주문상세·입금매칭은 이걸로 원래 주문을 연다 */
  originalOrderId: string;
  /** [2026-10-25] 주문서 전부를 옮김 — 원래 자리에서 빠지고 여기서 일반 주문처럼(받은 돈도 여기서) */
  whole?: boolean;
  /** 옮기기 전 자리 이름(「10.22(목) 남녀공용의류」) — 표시용 */
  fromLabel?: string;
};

export type LiveOrder = {
  id: string;
  groupId: string;
  rowIds: number[];
  orderNo: string;
  paymentStatus: LiveOrderPaymentStatus;
  paymentLabel: string;
  shippingStatus?: string | null;
  createdAt: string | null;
  submittedAt: string;
  paidAt: string | null;
  paidAtFull: string | null;
  nickname: string;
  // [2026-09-20] orders.youtube_nickname «원본». nickname 은 비었을 때 이름으로 대체되므로
  //   «자동 입금확인 키»를 편집할 때는 반드시 이 원본을 봐야 한다(빈값과 이름을 구분).
  youtubeNickname?: string;
  name: string;
  phone: string;
  recipientName?: string | null;
  recipientPhone?: string | null;
  kakao_id?: string | null; // [2026-08-31] 고객목록 카카오 기준 묶기용 — 어댑터가 실어 나른다
  zipcode?: string | null;
  address?: string | null;
  detailAddress?: string | null;
  paymentMethod: "무통장입금" | "카드결제" | string;
  broadcastId: string | null;
  broadcastName: string | null;
  orderSummary: string;
  productAmount: number;
  shippingFee: number;
  totalAmount: number;
  pointOriginalAmount?: number;
  pointUsedAmount?: number;
  finalAmount?: number;
  cardExtraAmount?: number;
  cardPaymentTotalAmount?: number;
  memo: string;
  deliveryMemo?: string | null;
  isTestOrder?: boolean;
  testOrderReason?: string | null;
  operatorTestPhone?: string | null;
  excludeFromSettlement?: boolean;
  excludeFromPaymentMatch?: boolean;
  excludeFromShipping?: boolean;
  excludeFromPicking?: boolean;
  /** 반품/교환 기록 (기록 전용 — 정산/입금/재고 계산과 무관) */
  returnStatus?: string | null;
  returnReason?: string | null;
  returnAmount?: number | null;
  /** [2026-10-22] 주문 제출 때 배정된 입금계좌 스냅샷(orders.payment_bank_* — 손님이 본 계좌). 없으면 null. 표시·복사 전용 */
  paymentBank?: { bankName: string; bankAccount: string; bankHolder: string } | null;
  /** [2026-10-22] 지난 주문 가져오기 가상 묶음이면 채워짐(받은 돈·입금매칭 계산에서 제외) */
  pickPull?: LiveOrderPickPull;
  items: LiveOrderItem[];
};
