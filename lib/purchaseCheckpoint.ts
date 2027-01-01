// lib/purchaseCheckpoint.ts
// [2027-01-01 사장님 「타 사이트처럼 상품정보 밑에 구매 전 체크포인트가 항상 보이게 + 켜기/끄기」]
//   옵션 창 상세설명 밑 «구매 전 꼭 확인해 주세요» 칸. settings purchase_checkpoint_v1 한 칸(JSON)에 저장.
//   표시 전용 — 주문·금액·담기와 무관. 기본 문구는 사이트 공지(교환·반품·배송·상품 특성)를 짧게 줄인 것.

export const PURCHASE_CHECKPOINT_KEY = "purchase_checkpoint_v1";
export const PURCHASE_CHECKPOINT_MAX_ITEMS = 6;

export type PurchaseCheckpointItem = {
  /** 굵은 제목 한 줄 */
  title: string;
  /** 설명(줄바꿈 가능) */
  body: string;
  /** 형광펜처럼 칠해 보이는 중요한 한 문장(선택) */
  strong: string;
};

export type PurchaseCheckpoint = {
  enabled: boolean;
  title: string;
  items: PurchaseCheckpointItem[];
};

// [2027-01-01 12:50 사장님] 제목 「교환·반품」 + 사장님 문장(단순변심은 판매 구조상 어려울 수 있음 · 가능할 시 국내 1만/해외 3만 비용)
// [13:36 사장님] 해외배송 형광펜 「사이즈를 꼭 확인하고 주문해 주세요」 → 「신중한 구매 부탁드려요」.
//   + 병행수입 = 상품 디테일·마감 차이 안내를 자세히 · 10:28 판이 너무 줄어 벤치마킹 내용(받으시면 확인·사이즈·색감) 다시 보강.
export const DEFAULT_PURCHASE_CHECKPOINT: PurchaseCheckpoint = {
  enabled: true,
  title: "구매 전 꼭 확인해 주세요",
  items: [
    {
      title: "교환·반품",
      body: "불량 상품을 제외하고, 단순변심으로 인한 교환·반품은 판매 구조상 어려울 수 있어요.\n(불량·오배송 상품을 제외한 교환·반품이 가능할 시 국내 상품 10,000원 · 해외 상품 30,000원 비용 발생)",
      strong: "택을 떼거나 착용·세탁한 상품은 교환·반품이 어려워요.",
    },
    {
      title: "병행수입 상품",
      body: "백화점·공식 매장과 같은 브랜드라도 생산 시기·공장·유통 경로에 따라 상품 디테일(택·라벨·로고·단추·부자재)과 마감(봉제·실밥·접착)에 조금씩 차이가 있을 수 있어요.\n포장·구성품이 국내 공식 판매 상품과 다를 수 있고, 브랜드 공식 A/S는 받기 어려워요.",
      strong: "미리 알려 드리는 상품 특성이라 디테일·마감 차이만으로는 교환·반품이 어려워요.",
    },
    {
      title: "해외배송 상품",
      body: "평균 2~3주 걸려요. 현지 주문·통관에 따라 늦어질 수 있어요.\n주문이 들어오면 해외 업체에 따로 주문하는 상품이라 단순변심·사이즈 교환·반품이 어려워요.",
      strong: "신중한 구매 부탁드려요.",
    },
    {
      title: "받으시면 먼저 확인해 주세요",
      body: "상품을 확인하려고 포장을 여는 건 괜찮아요.\n문제가 있으면 받으신 날부터 7일 안에 카톡채널로 먼저 문의해 주세요. 불량·오배송은 사진을 함께 보내 주세요.",
      strong: "",
    },
    {
      title: "사이즈·색감",
      body: "추천 사이즈와 실측은 참고용이에요. 손으로 잰 치수라 1~2cm 차이가 날 수 있어요.\n휴대폰 화면·조명에 따라 실제 색감이 조금 달라 보일 수 있어요.",
      strong: "",
    },
  ],
};

/** 2027-01-01 12:50 기본 문구(5개) — 안 고치고 저장했으면 새 기본 문구로 */
const OLD_DEFAULT_ITEMS_V4: PurchaseCheckpointItem[] = [
    {
      title: "교환·반품",
      body: "불량 상품을 제외하고, 단순변심으로 인한 교환·반품은 판매 구조상 어려울 수 있어요.\n(불량·오배송 상품을 제외한 교환·반품이 가능할 시 국내 상품 10,000원 · 해외 상품 30,000원 비용 발생)",
      strong: "택을 떼거나 착용·세탁한 상품은 교환·반품이 어려워요.",
    },
    {
      title: "병행수입 상품",
      body: "백화점·공식 매장과 같은 브랜드라도 생산 시기·공장·유통 경로에 따라 상품 디테일(택·라벨·로고·단추·부자재)과 마감(봉제·실밥·접착)에 조금씩 차이가 있을 수 있어요.\n포장·구성품이 국내 공식 판매 상품과 다를 수 있고, 브랜드 공식 A/S는 받기 어려워요.",
      strong: "미리 알려 드리는 상품 특성이라 디테일·마감 차이만으로는 교환·반품이 어려워요.",
    },
    {
      title: "해외배송 상품",
      body: "평균 2~3주 걸려요. 현지 주문·통관에 따라 늦어질 수 있어요.\n주문이 들어오면 해외 업체에 따로 주문하는 상품이라 단순변심·사이즈 교환·반품이 어려워요.",
      strong: "사이즈를 꼭 확인하고 주문해 주세요.",
    },
    {
      title: "받으시면 먼저 확인해 주세요",
      body: "상품을 확인하려고 포장을 여는 건 괜찮아요.\n문제가 있으면 받으신 날부터 7일 안에 카톡채널로 먼저 문의해 주세요. 불량·오배송은 사진을 함께 보내 주세요.",
      strong: "",
    },
    {
      title: "사이즈·색감",
      body: "추천 사이즈와 실측은 참고용이에요. 손으로 잰 치수라 1~2cm 차이가 날 수 있어요.\n휴대폰 화면·조명에 따라 실제 색감이 조금 달라 보일 수 있어요.",
      strong: "",
    },
];

/** 2027-01-01 10:28 기본 문구(4개) — 안 고치고 저장했으면 새 기본 문구로 */
const OLD_DEFAULT_ITEMS_V3: PurchaseCheckpointItem[] = [
    {
      title: "교환·반품은 원칙적으로 어려워요",
      body: "부득이한 경우 받으신 날부터 7일 안에 카톡채널로 먼저 문의해 주세요.",
      strong: "택을 떼거나 착용·세탁한 상품은 교환·반품이 안 돼요.",
    },
    {
      title: "병행수입 상품",
      body: "공식 매장 상품과 택·라벨·마감이 조금 다를 수 있고, 공식 A/S는 받기 어려워요.",
      strong: "",
    },
    {
      title: "해외배송 상품",
      body: "평균 2~3주 걸려요. 해외에서 따로 주문하는 상품이라 교환·반품이 어려워요.",
      strong: "사이즈를 꼭 확인하고 주문해 주세요.",
    },
    {
      title: "사이즈·색감",
      body: "실측은 1~2cm 차이가 날 수 있고, 화면에 따라 색감이 조금 달라 보일 수 있어요.",
      strong: "",
    },
];

/** 2027-01-01 09:5x 기본 문구(6개) — 안 고치고 저장했으면 새 기본 문구로 */
const OLD_DEFAULT_ITEMS_V2: PurchaseCheckpointItem[] = [
    {
      title: "받으시면 먼저 확인해 주세요",
      body: "상품을 확인하려고 포장을 여는 건 괜찮아요.\n다만 택을 떼거나 착용·세탁·사용해서 흔적·냄새·오염이 생기면 교환·반품이 어려워요.",
      strong: "택은 마음에 드는지 확인한 뒤에 떼 주세요.",
    },
    {
      title: "교환·반품 신청",
      body: "받으신 날부터 7일 안에 카톡채널로 알려 주세요.\n받으신 그대로(택·폴리백·박스 포함) 다시 포장해 두시면 회수 접수를 도와드려요.\n불량·오배송은 사진을 함께 보내 주세요.",
      strong: "",
    },
    {
      title: "교환·반품비",
      body: "사이즈가 안 맞거나 마음이 바뀐 경우 (반품 배송비 포함)\n국내 상품 10,000원 · 해외 상품 30,000원\n불량·오배송·설명과 다른 상품은 루루동이가 부담해요.",
      strong: "",
    },
    {
      title: "해외배송 상품",
      body: "평균 2~3주 걸려요. 현지 주문·통관에 따라 늦어질 수 있어요.\n주문이 들어오면 해외 업체에 따로 주문하는 상품이라 단순변심·사이즈 교환·반품이 어려울 수 있어요.",
      strong: "해외배송 상품은 사이즈를 꼭 확인하고 주문해 주세요.",
    },
    {
      title: "병행수입 상품 안내",
      body: "백화점·공식 매장과 같은 브랜드라도 생산 시기·공장에 따라 택·라벨·포장·마감이 조금 다를 수 있어요.\n브랜드 공식 A/S센터 수리는 받기 어려워요.",
      strong: "미리 알려 드리는 상품 특성이라 이런 차이만으로는 교환·반품이 어려워요.",
    },
    {
      title: "사이즈·색감 안내",
      body: "추천 사이즈와 실측은 참고용이에요. 손으로 잰 치수라 1~2cm 차이가 날 수 있어요.\n휴대폰 화면·조명에 따라 실제 색감이 조금 달라 보일 수 있어요.",
      strong: "",
    },
  ];

/** 첫 배포(2027-01-01) 기본 문구 — 사장님이 안 고치고 저장만 했으면 새 기본 문구로 바꿔 보여 줌 */
const OLD_DEFAULT_ITEMS_V1: PurchaseCheckpointItem[] = [
  { title: "교환·반품이 어려운 경우", body: "택을 떼거나 폴리백(비닐)을 버린 경우, 착용·세탁·사용 흔적이나 냄새·오염이 있으면 교환·반품이 어려워요.", strong: "받으시면 택을 떼기 전에 상품부터 먼저 확인해 주세요." },
  { title: "교환·반품비", body: "사이즈가 안 맞거나 마음이 바뀐 경우\n국내 상품 10,000원 · 해외 상품 30,000원 (반품 배송비 포함)\n불량·오배송은 루루동이가 부담해요. 받으신 날부터 7일 안에 카톡채널로 알려 주세요.", strong: "해외배송 상품은 현지에서 따로 주문하는 상품이라 단순변심 교환·반품이 어려울 수 있어요." },
  { title: "병행수입 상품 안내", body: "백화점·공식 매장과 같은 브랜드라도 생산 시기·공장에 따라 택·라벨·마감이 조금 다를 수 있어요. 국내 A/S는 받을 수 없어요.", strong: "" },
  { title: "사이즈 안내", body: "추천 사이즈와 실측은 참고용이에요. 손으로 잰 치수라 1~2cm 차이가 날 수 있어요.", strong: "" },
];

const sameItems = (a: PurchaseCheckpointItem[], b: PurchaseCheckpointItem[]) =>
  a.length === b.length && a.every((x, i) => x.title === b[i].title && x.body === b[i].body && x.strong === b[i].strong);

const clip = (v: unknown, max: number) => String(v ?? "").replace(/\r\n/g, "\n").slice(0, max);

/** 저장값 → 화면값. 값이 없거나 깨졌으면 기본 문구(켜짐). */
export function parsePurchaseCheckpoint(raw: unknown): PurchaseCheckpoint {
  if (raw === null || raw === undefined || String(raw).trim() === "") return DEFAULT_PURCHASE_CHECKPOINT;
  let obj: any = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch { return DEFAULT_PURCHASE_CHECKPOINT; }
  }
  if (!obj || typeof obj !== "object") return DEFAULT_PURCHASE_CHECKPOINT;
  const items = Array.isArray(obj.items)
    ? obj.items
        .map((it: any) => ({ title: clip(it?.title, 60).trim(), body: clip(it?.body, 400).trim(), strong: clip(it?.strong, 200).trim() }))
        .filter((it: PurchaseCheckpointItem) => it.title || it.body || it.strong)
        .slice(0, PURCHASE_CHECKPOINT_MAX_ITEMS)
    : DEFAULT_PURCHASE_CHECKPOINT.items;
  return {
    enabled: obj.enabled !== false,
    title: clip(obj.title, 40).trim() || DEFAULT_PURCHASE_CHECKPOINT.title,
    items: sameItems(items, OLD_DEFAULT_ITEMS_V1) || sameItems(items, OLD_DEFAULT_ITEMS_V2) || sameItems(items, OLD_DEFAULT_ITEMS_V3) || sameItems(items, OLD_DEFAULT_ITEMS_V4) ? DEFAULT_PURCHASE_CHECKPOINT.items : items,
  };
}

export function serializePurchaseCheckpoint(v: PurchaseCheckpoint): string {
  return JSON.stringify(parsePurchaseCheckpoint(JSON.stringify(v)));
}

/** 손님 화면에 보일지 — 꺼졌거나 항목이 0개면 안 보임 */
export function shouldShowPurchaseCheckpoint(v: PurchaseCheckpoint | null | undefined): boolean {
  return Boolean(v && v.enabled && v.items.length > 0);
}
