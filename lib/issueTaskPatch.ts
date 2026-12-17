// [2026-09-29] 고객이슈(admin_tasks) 저장 — 고객이슈 탭 「처리」와 주문상세 처리창이 «같은 함수»를 쓴다.
//   메타줄(전화번호·주문번호…) 보존 + items 주면 「대상상품:」 메타줄 교체·raw_payload.items 갱신(⑭ 규칙 그대로).
//   ⚠ admin_tasks 만 수정 — 돈/포인트/refund-ledger 무관.
import { splitIssueBody, mergeIssueBody } from "./issueBodyMeta";
import { issueProductSummary } from "./issueProductLabel";

type IssueTaskLike = {
  id?: unknown; title?: unknown; body?: unknown; priority?: unknown;
  customer_nickname?: unknown; customer_name?: unknown; raw_payload?: unknown;
};
export type IssueTaskItem = { productId: string; productName: string; color: string; size: string; qty: number };
// [2026-09-30] 기타 이슈에 «따로 추가한 관련 상품»(등록상품/직접입력). photo 는 저장 안 함(productId 로 매번 조회).
export type IssueExtraItem = { source: "registered" | "custom"; productId: string; productName: string; color: string; size: string; qty: number; unitPrice: number | null; photo?: string };

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const cleanMultiline = (v: unknown) =>
  String(v ?? "").split("\n").map((l) => l.replace(/[ \t]+/g, " ").trimEnd()).join("\n").trim();

/** [2026-12-14] 중요 표시 — high·urgent 면 중요. 안 바꾸면(undefined) 저장값 그대로, 켜면 high(urgent 는 유지), 끄면 normal. */
export function isImportantPriority(v: unknown): boolean {
  const p = clean(v);
  return p === "high" || p === "urgent";
}
export function nextPriority(current: unknown, important?: boolean): string {
  const cur = clean(current) || "normal";
  if (important === undefined) return cur;
  if (important) return isImportantPriority(cur) ? cur : "high";
  return isImportantPriority(cur) ? "normal" : cur;
}
/** [2026-12-14] 첨부 사진 — https 주소만, 겹치면 하나, 최대 10장. */
export const ISSUE_PHOTO_MAX = 10;
export function issuePhotoList(v: unknown): string[] {
  const arr = Array.isArray(v) ? v : [];
  const out: string[] = [];
  for (const x of arr) {
    const u = String(x ?? "").trim();
    if (/^https:\/\/\S+$/.test(u) && !out.includes(u)) out.push(u);
    if (out.length >= ISSUE_PHOTO_MAX) break;
  }
  return out;
}

export async function patchIssueTask(
  task: IssueTaskLike,
  { issueTypeKey, memo: memoRaw, items, exchangeItems, extraItems, vendorReturn, important, photos }: { issueTypeKey: string; memo: string; items?: IssueTaskItem[]; /** [2026-12-17] 환불 이슈 안에서 «교환»으로 고른 상품(대상상품엔 안 넣는다 — 취소선은 환불 상품에만). 주면 「교환상품:」 줄·raw_payload.exchange_items 를 새로 쓴다(0개면 지움) */ exchangeItems?: IssueTaskItem[]; extraItems?: IssueExtraItem[]; /** [2026-12-10] 업체에 반납해야 하는지(raw_payload.vendor_return) */ vendorReturn?: { needed: boolean; name: string }; /** [2026-12-14] 중요 표시(priority high) — 안 주면 그대로 */ important?: boolean; /** [2026-12-14] 첨부 사진 주소(raw_payload.photos) — 안 주면 그대로 */ photos?: string[] },
): Promise<{ ok: boolean; message?: string }> {
  const id = clean(task.id);
  if (!id) return { ok: false, message: "고객이슈 ID가 없습니다." };
  const memo = cleanMultiline(memoRaw);
  const issueTypes = [issueTypeKey || "general"];
  let metaLines = splitIssueBody(cleanMultiline(task.body)).metaLines;
  const rawExtra: Record<string, unknown> = {};
  if (items) {
    const summary = items.length
      ? issueProductSummary(items.map((i) => ({ product_name: i.productName, color: i.color, size: i.size, qty: i.qty })))
      : "상품 지정 없음";
    metaLines = metaLines.filter((l) => !l.startsWith("대상상품:")).concat(`대상상품: ${summary}`);
    rawExtra.items = items.map((i) => ({ productId: i.productId, productName: i.productName, color: i.color, size: i.size, qty: i.qty }));
  }
  if (exchangeItems) {
    metaLines = metaLines.filter((l) => !l.startsWith("교환상품:"));
    if (exchangeItems.length) {
      metaLines = metaLines.concat(`교환상품: ${issueProductSummary(exchangeItems.map((i) => ({ product_name: i.productName, color: i.color, size: i.size, qty: i.qty })))}`);
    }
    rawExtra.exchange_items = exchangeItems.map((i) => ({ productId: i.productId, productName: i.productName, color: i.color, size: i.size, qty: i.qty }));
  }
  if (extraItems) {
    // [2026-09-30] «추가상품:» 줄은 항상 새로 쓴다(0개면 줄 없음). raw_payload.extra_items 는 목록(photo 제외).
    metaLines = metaLines.filter((l) => !l.startsWith("추가상품:"));
    if (extraItems.length) {
      const summary = issueProductSummary(extraItems.map((i) => ({ product_name: i.productName, color: i.color, size: i.size, qty: i.qty })));
      metaLines = metaLines.concat(`추가상품: ${summary}`);
    }
    rawExtra.extra_items = extraItems.map((i) => ({ source: i.source, productId: i.productId, productName: i.productName, color: i.color, size: i.size, qty: i.qty, unitPrice: i.unitPrice }));
  }
  if (photos) rawExtra.photos = issuePhotoList(photos);
  if (vendorReturn) rawExtra.vendor_return = { needed: vendorReturn.needed === true, name: clean(vendorReturn.name).slice(0, 40) };
  const nextBody = mergeIssueBody(metaLines, memo);
  const titleFallback = `[고객이슈] ${clean(task.customer_nickname) || clean(task.customer_name) || "고객"}`;
  try {
    const response = await fetch("/api/admin-v2/admin-tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        action: "update",
        title: clean(task.title) || titleFallback,
        body: nextBody,
        task_type: issueTypes[0],
        priority: nextPriority(task.priority, important),
        raw_payload: {
          ...((task.raw_payload as Record<string, unknown>) || {}),
          issue_types: issueTypes,
          memo,
          edited_from: "admin-live",
          ...rawExtra,
        },
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) return { ok: false, message: payload?.message || "고객이슈 저장 실패" };
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
