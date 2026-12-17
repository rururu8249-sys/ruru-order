import { normalizeSizeLabel } from "@/lib/sizeNormalize";
// lib/liveAccepts.ts
// [2026-12-08 사장님 06:43 「채팅에 주문 같은 글 누르면 방송접수자 목록에 — 나중에 주문서 들어오면 맞춰보게」]
//   방송 접수 목록 = 방송마다 settings 한 줄(live_accepts_v1:<방송id>)에 «채팅 글 번호» 목록만 둔다.
//   닉네임·글·카카오 계정은 서버가 채팅 표(live_chat_messages)에서 다시 읽는다(손님 개인정보를 settings 에 안 씀).
//   맞춰보기 = 그 방송 주문서와 «카카오 계정 같음 → 닉네임 같음 → 비슷한 닉네임» 순서. 읽기·표시만, 주문·돈 무접촉.
import { chatNickKey, similarAuthors } from "./youtubeChatLog";

export const LIVE_ACCEPTS_PREFIX = "live_accepts_v1:";
export const LIVE_ACCEPTS_MAX = 500;

/** [2026-12-17 사장님 00:49 「접수 누르면 상품·옵션·사이즈·수량을 내가 적어 두고, 주문서 들어오면 맞춰 보기」] 관리자만 보는 접수 상품 줄 */
export type AcceptLine = { productId: string; name: string; color: string; size: string; qty: number };
export const ACCEPT_LINES_MAX = 10;
export type AcceptEntry = { mid: number; addedAt: string; lines?: AcceptLine[] };

const lineText = (v: unknown, max = 80) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
export function cleanAcceptLines(raw: unknown): AcceptLine[] {
  if (!Array.isArray(raw)) return [];
  const out: AcceptLine[] = [];
  for (const it of raw) {
    const name = lineText((it as { name?: unknown })?.name);
    if (!name) continue;
    const qty = Math.floor(Number((it as { qty?: unknown })?.qty));
    out.push({ productId: lineText((it as { productId?: unknown })?.productId, 40), name, color: lineText((it as { color?: unknown })?.color, 40), size: lineText((it as { size?: unknown })?.size, 40), qty: Number.isFinite(qty) && qty >= 1 ? Math.min(qty, 99) : 1 });
    if (out.length >= ACCEPT_LINES_MAX) break;
  }
  return out;
}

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
    const lines = cleanAcceptLines((it as { lines?: unknown })?.lines);
    out.push({ mid, addedAt: String((it as { addedAt?: unknown })?.addedAt ?? ""), ...(lines.length ? { lines } : {}) });
  }
  return out.slice(-LIVE_ACCEPTS_MAX);
}

export function serializeAccepts(items: AcceptEntry[]): string {
  return JSON.stringify({ v: 1, items: items.slice(-LIVE_ACCEPTS_MAX) });
}

export type AcceptOrderGroup = { code: string; nickname: string; name: string; createdAt: string; status: string; payment: string; canceled: boolean; items: string[]; kakaoId: string; sizes?: string[]; rows?: AcceptOrderRow[] };
export type AcceptOrderRow = { name: string; color: string; size: string; qty: number; canceled: boolean };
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

/**
 * [2026-12-17] 접수 상품 줄 ↔ 맞춘 주문서 상품 줄. 표시만 — 주문·돈 무접촉.
 *   이름은 띄어쓰기·하이픈·대소문자 무시하고 같거나 한쪽이 다른 쪽을 품으면 같은 상품. 사이즈·색상은 «둘 다 적혀 있을 때만» 비교.
 *   lines[].state: ok(주문서에 있음) · qty(수량 다름) · missing(주문서에 없음) / extra = 주문서에만 있는 상품(접수 기록 없음)
 */
const optKey = (v: unknown) => { const t = String(v ?? "").replace(/[\s\-_./]/g, "").toLowerCase(); return t === "없음" || t === "free" || t === "프리" ? "" : t; };
const sizeKeys = (v: unknown): string[] => {
  const raw = String(v ?? "");
  const m = raw.match(/^([^()（）]+)[(（]([^()（）]+)[)）]\s*$/u);
  const base = m ? [raw, m[1], m[2]] : [raw];
  // 손님이 「엑라 1」「엑스라지」처럼 적은 사이즈도 XL 과 같은 사이즈로(끝의 수량 숫자 한 자리는 떼고 한 번 더 봄)
  const more = base.flatMap((v) => [normalizeSizeLabel(v), normalizeSizeLabel(v.replace(/\s*\d\s*(개)?\s*$/u, ""))]);
  const out = [...base, ...more].map(optKey).filter(Boolean);
  return [...new Set(out)];
};
const nameKey = (v: unknown) => String(v ?? "").replace(/\([^)]*\)/g, "").replace(/[\s\-_./]/g, "").toLowerCase();
function sameItem(line: { name: string; color: string; size: string }, row: { name: string; color: string; size: string }): boolean {
  const a = nameKey(line.name), b = nameKey(row.name);
  if (!a || !b) return false;
  // 주문 줄은 «MC-319 블랙»처럼 이름에 색이 붙기도, 색 칸에 따로 있기도 함 → 이름+색을 합친 글자로도 비교
  const rowFull = b + optKey(row.color), lineFull = a + optKey(line.color);
  const nameOk = a === b || lineFull === rowFull || lineFull === b || a === rowFull || (a.length >= 4 && b.length >= 4 && (rowFull.includes(a) || lineFull.includes(b)));
  if (!nameOk) return false;
  // 「M(66)」「L(100)」처럼 글자+숫자로 저장된 사이즈는 M · 66 어느 쪽으로 적어도 같은 사이즈
  const ls = sizeKeys(line.size), rs = sizeKeys(row.size);
  if (ls.length && rs.length && !ls.some((k) => rs.includes(k))) return false;
  const lc = optKey(line.color), rc = optKey(row.color);
  if (lc && rc && lc !== rc && !rowFull.includes(lc) && !lineFull.includes(rc)) return false;
  return true;
}
export type AcceptLineState = AcceptLine & { state: "ok" | "qty" | "missing"; orderedQty: number };
export type AcceptCompare = { lines: AcceptLineState[]; extra: AcceptOrderRow[] };
export function compareAcceptLines(lines: AcceptLine[], orders: AcceptOrderGroup[]): AcceptCompare {
  const rows = orders.filter((o) => !o.canceled).flatMap((o) => o.rows || []).filter((r) => !r.canceled);
  const used = new Set<number>();
  const out: AcceptLineState[] = lines.map((line) => {
    let orderedQty = 0;
    rows.forEach((r, i) => { if (!used.has(i) && sameItem(line, r)) { used.add(i); orderedQty += r.qty; } });
    return { ...line, orderedQty, state: orderedQty === 0 ? "missing" : orderedQty === line.qty ? "ok" : "qty" };
  });
  return { lines: out, extra: rows.filter((_, i) => !used.has(i)) };
}

/** 채팅 글에서 사이즈·색상·수량 짐작(미리 채우기용 — 관리자가 보고 고침). 상품은 부르는 쪽이 pickProductForChat 으로 찾는다. */
export function guessAcceptOptions(body: string, colors: string[], sizes: string[]): { color: string; size: string; qty: number } {
  const text = String(body || "");
  const flat = text.replace(/\s/g, "").toLowerCase();
  const SIZE_WORDS: Record<string, string[]> = { XS: ["엑스스몰", "xs"], S: ["스몰", "에스"], M: ["미디움", "미듐", "엠"], L: ["라지", "엘"], XL: ["엑스라지", "엑라", "xl"], "2XL": ["투엑라", "투엑스라지", "xxl", "2xl"], "3XL": ["쓰리엑라", "xxxl", "3xl"] };
  let size = "";
  const bySpec = sizes.slice().sort((a, b) => b.length - a.length);
  for (const z of bySpec) {
    const zk = z.replace(/\s/g, "").toLowerCase();
    const base = zk.replace(/\(.*\)/, "");
    const up = base.toUpperCase();
    if (/^\d+$/.test(base)) { if (new RegExp(`(^|[^0-9a-z\\-])${base}(?![0-9])`, "i").test(text.replace(/\s+/g, " "))) { size = z; break; } continue; }
    const words = SIZE_WORDS[up];
    if (words && words.some((w) => /^[a-z0-9]+$/.test(w) ? new RegExp(`(^|[^a-z0-9])${w}(?![a-z0-9])`, "i").test(text) : flat.includes(w))) { size = z; break; }
    if (!words && base.length >= 2 && flat.includes(base)) { size = z; break; }
    if (words && new RegExp(`(^|[^A-Za-z0-9])${up}(?![A-Za-z0-9])`).test(text.toUpperCase())) { size = z; break; }
  }
  let color = "";
  for (const c of colors.slice().sort((a, b) => b.length - a.length)) { const ck = c.replace(/\s/g, "").toLowerCase(); if (ck.length >= 2 && flat.includes(ck)) { color = c; break; } }
  const q = text.match(/(\d{1,2})\s*(개|장|벌|켤레|족)/);
  const qty = q ? Math.min(Math.max(Number(q[1]) || 1, 1), 99) : 1;
  return { color, size, qty };
}

/** [2026-12-17 사장님 20:16 「여러 개 시키는 사람 접수가 어렵다」] 채팅 글에 나온 색상 전부(「네이비 엑라1. 흰색 엑라 1」 → 네이비·화이트). 미리 채우기용. */
const COLOR_WORDS: Record<string, string[]> = {
  블랙: ["블랙", "검정", "검은", "까만", "깜장", "black"], 화이트: ["화이트", "흰색", "흰", "하양", "하얀", "white"], 네이비: ["네이비", "남색", "곤색", "navy"],
  그레이: ["그레이", "회색", "grey", "gray"], 베이지: ["베이지", "beige"], 브라운: ["브라운", "갈색", "밤색", "brown"], 아이보리: ["아이보리", "ivory"], 크림: ["크림"],
  레드: ["레드", "빨강", "빨간", "red"], 핑크: ["핑크", "분홍", "pink"], 블루: ["블루", "파랑", "파란", "blue"], 그린: ["그린", "초록", "녹색", "green"], 카키: ["카키", "khaki"],
  옐로우: ["옐로우", "노랑", "노란", "yellow"], 퍼플: ["퍼플", "보라", "purple"], 차콜: ["차콜", "charcoal"], 와인: ["와인", "버건디"], 오렌지: ["오렌지", "주황"],
};
export function guessAcceptColors(body: string, colors: string[]): string[] {
  const flat = String(body || "").replace(/\s/g, "").toLowerCase();
  const found: { c: string; at: number }[] = [];
  for (const c of colors) {
    const ck = c.replace(/\s/g, "").toLowerCase();
    if (!ck) continue;
    const words = new Set<string>(ck.length >= 2 ? [ck] : []);
    for (const [canon, list] of Object.entries(COLOR_WORDS)) if (ck === canon || list.includes(ck)) for (const w of [canon, ...list]) words.add(w);
    let at = -1;
    for (const w of words) { if (w.length < 2 && w !== "흰") continue; const i = flat.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
    if (at >= 0) found.push({ c, at });
  }
  return found.sort((a, b) => a.at - b.at).map((x) => x.c);
}
