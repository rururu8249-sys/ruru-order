// lib/liveAccepts.ts
// [2026-12-08 사장님 06:43 「채팅에 주문 같은 글 누르면 방송접수자 목록에 — 나중에 주문서 들어오면 맞춰보게」]
//   방송 접수 목록 = 방송마다 settings 한 줄(live_accepts_v1:<방송id>)에 «채팅 글 번호» 목록만 둔다.
//   닉네임·글·카카오 계정은 서버가 채팅 표(live_chat_messages)에서 다시 읽는다(손님 개인정보를 settings 에 안 씀).
//   맞춰보기 = 그 방송 주문서와 «카카오 계정 같음 → 닉네임 같음 → 비슷한 닉네임» 순서. 읽기·표시만, 주문·돈 무접촉.
import { chatNickKey, similarAuthors } from "./youtubeChatLog";

export const LIVE_ACCEPTS_PREFIX = "live_accepts_v1:";
export const LIVE_ACCEPTS_MAX = 500;

export type AcceptEntry = { mid: number; addedAt: string };

export function liveAcceptsKey(broadcastId: string): string {
  return `${LIVE_ACCEPTS_PREFIX}${broadcastId}`;
}

export function parseAccepts(raw: unknown): AcceptEntry[] {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { return []; } }
  const items = v && typeof v === "object" && Array.isArray((v as { items?: unknown }).items) ? (v as { items: unknown[] }).items : [];
  const seen = new Set<number>();
  const out: AcceptEntry[] = [];
  for (const it of items) {
    const mid = Number((it as { mid?: unknown })?.mid);
    if (!Number.isInteger(mid) || mid <= 0 || seen.has(mid)) continue;
    seen.add(mid);
    out.push({ mid, addedAt: String((it as { addedAt?: unknown })?.addedAt ?? "") });
  }
  return out.slice(-LIVE_ACCEPTS_MAX);
}

export function serializeAccepts(items: AcceptEntry[]): string {
  return JSON.stringify({ v: 1, items: items.slice(-LIVE_ACCEPTS_MAX) });
}

export type AcceptOrderGroup = { code: string; nickname: string; name: string; createdAt: string; status: string; payment: string; canceled: boolean; items: string[]; kakaoId: string; sizes?: string[] };
export type AcceptMatch = { level: "same" | "similar" | "maybe" | "none"; how: "account" | "nickname" | "name" | ""; nickname: string; orders: AcceptOrderGroup[] };

/** 접수 글 하나 ↔ 그 방송 주문서. 취소된 주문서만 맞으면 그대로 보여 주되 canceled 표시. */
export function matchAccept(chat: { nickname: string; kakaoId: string }, groups: AcceptOrderGroup[]): AcceptMatch {
  const kakao = String(chat.kakaoId || "").trim();
  if (kakao && !kakao.startsWith("yt:") && !kakao.startsWith("bot:")) {
    const mine = groups.filter((g) => g.kakaoId && g.kakaoId === kakao);
    if (mine.length) return { level: "same", how: "account", nickname: mine[0].nickname, orders: mine };
  }
  const byNick = new Map<string, AcceptOrderGroup[]>();
  for (const g of groups) { const n = g.nickname.trim(); if (!n) continue; (byNick.get(n) || byNick.set(n, []).get(n)!).push(g); }
  const sims = similarAuthors(chat.nickname, [...byNick.keys()].map((author) => ({ author, count: byNick.get(author)!.length })), 3);
  if (!sims.length) {
    // [2026-12-08 07:30] 유튜브 닉네임에 실명을 쓰는 손님(@박수현-f8t) — 주문서 받는 사람 이름과 같으면 «확인 필요»
    const key = chatNickKey(chat.nickname);
    const byName = key.length >= 2 ? groups.filter((g) => !g.name.includes("*") && chatNickKey(g.name) === key) : [];
    if (byName.length) return { level: "maybe", how: "name", nickname: byName[0].nickname, orders: byName };
    return { level: "none", how: "", nickname: "", orders: [] };
  }
  const top = sims[0];
  return { level: top.same ? "same" : top.maybe ? "maybe" : "similar", how: "nickname", nickname: top.author, orders: byNick.get(top.author) || [] };
}

/**
 * [2026-12-09 사장님 00:19 「알아서 — 실무에서 쓰기 쉽게」] 채팅 글에 적은 사이즈가 맞춘 주문서에 없으면 알려 줌(표시만).
 *   신발 사이즈(215~300, 5 단위)·옷 글자 사이즈(XS~3XL·FREE)만 본다. 상품번호(PD-240·프240)는 사이즈로 안 봄.
 *   주문서에 같은 종류 사이즈가 하나도 없으면 비교 안 함(헛경고 방지).
 */
const LETTER_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "FREE"];
function shoeSizes(textRaw: string): string[] {
  const out: string[] = [];
  const re = /(\d{3})(?!\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(textRaw))) {
    const n = Number(m[1]);
    if (n < 215 || n > 300 || n % 5 !== 0) continue;
    const before = textRaw.slice(0, m.index);
    if (/[A-Za-z가-힣\-]$/.test(before) && !/사이즈$/.test(before)) continue;
    if (/^\d/.test(textRaw.slice(m.index - 1, m.index))) continue;
    out.push(String(n));
  }
  return out;
}
function letterSizes(textRaw: string): string[] {
  const up = textRaw.toUpperCase();
  return LETTER_SIZES.filter((s) => new RegExp(`(^|[^A-Z0-9])${s}(?![A-Z0-9])`).test(up));
}
export function acceptSizeMismatch(body: string, orders: AcceptOrderGroup[]): { chat: string[]; order: string[] } | null {
  const live = orders.filter((o) => !o.canceled);
  if (!live.length) return null;
  const orderSizes = [...new Set(live.flatMap((o) => o.sizes || []).map((s) => String(s).trim()).filter(Boolean))];
  if (!orderSizes.length) return null;
  const orderShoe = new Set(orderSizes.flatMap(shoeSizes));
  const orderLetter = new Set(orderSizes.flatMap(letterSizes));
  const chatShoe = [...new Set(shoeSizes(body))];
  const chatLetter = [...new Set(letterSizes(body))];
  const missShoe = orderShoe.size ? chatShoe.filter((s) => !orderShoe.has(s)) : [];
  const missLetter = orderLetter.size ? chatLetter.filter((s) => !orderLetter.has(s)) : [];
  if (!missShoe.length && !missLetter.length) return null;
  return { chat: [...missShoe, ...missLetter], order: orderSizes };
}
