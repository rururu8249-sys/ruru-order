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

export const DEFAULT_PURCHASE_CHECKPOINT: PurchaseCheckpoint = {
  enabled: true,
  title: "구매 전 꼭 확인해 주세요",
  items: [
    {
      title: "교환·반품이 어려운 경우",
      body: "택을 떼거나 폴리백(비닐)을 버린 경우, 착용·세탁·사용 흔적이나 냄새·오염이 있으면 교환·반품이 어려워요.",
      strong: "받으시면 택을 떼기 전에 상품부터 먼저 확인해 주세요.",
    },
    {
      title: "교환·반품비",
      body: "사이즈가 안 맞거나 마음이 바뀐 경우\n국내 상품 10,000원 · 해외 상품 30,000원 (반품 배송비 포함)\n불량·오배송은 루루동이가 부담해요. 받으신 날부터 7일 안에 카톡채널로 알려 주세요.",
      strong: "해외배송 상품은 현지에서 따로 주문하는 상품이라 단순변심 교환·반품이 어려울 수 있어요.",
    },
    {
      title: "병행수입 상품 안내",
      body: "백화점·공식 매장과 같은 브랜드라도 생산 시기·공장에 따라 택·라벨·마감이 조금 다를 수 있어요. 국내 A/S는 받을 수 없어요.",
      strong: "",
    },
    {
      title: "사이즈 안내",
      body: "추천 사이즈와 실측은 참고용이에요. 손으로 잰 치수라 1~2cm 차이가 날 수 있어요.",
      strong: "",
    },
  ],
};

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
    items,
  };
}

export function serializePurchaseCheckpoint(v: PurchaseCheckpoint): string {
  return JSON.stringify(parsePurchaseCheckpoint(JSON.stringify(v)));
}

/** 손님 화면에 보일지 — 꺼졌거나 항목이 0개면 안 보임 */
export function shouldShowPurchaseCheckpoint(v: PurchaseCheckpoint | null | undefined): boolean {
  return Boolean(v && v.enabled && v.items.length > 0);
}
