// lib/youtubeChatLog.ts
// [2026-11-27] 유튜브 채팅 기록 — «채팅으로 주문했다»고 하는 손님 확인용(사장님 15:02).
//   1분 기록기(lib/liveMetricsServer)가 읽은 유튜브 채팅을 youtube_chat_log 표에 그대로 저장하고,
//   관리자 「채팅 기록」 화면이 닉네임으로 찾아 본다. 여기는 «순수 함수»만(저장·조회 없음).
//   - 주문 같은 말 판정: 강조 표시용. 돈·주문·재고 판단에는 절대 쓰지 않는다.
//   - 의심 목록: «주문 같은 말을 했는데 그 방송 주문서에 같은 닉네임이 없음».
import { extractCodes } from "@/lib/liveMetrics";

export const YOUTUBE_CHAT_LOG_TABLE = "youtube_chat_log";

export type ChatLogRow = {
  message_id: string;
  broadcast_id: string | null;
  live_chat_id: string | null;
  channel_id: string | null;
  author_name: string;
  is_owner: boolean;
  is_bot: boolean;
  message: string;
  order_like: boolean;
  published_at: string;
};

/** 닉네임 비교용 — @·공백·하이픈 꼬리표(-f2h) 떼고 소문자 */
export function chatNickKey(name: string): string {
  let s = String(name || "").normalize("NFC").trim();
  s = s.replace(/^@+/, "");
  // 유튜브 핸들 뒤에 저절로 붙는 꼬리표(예: 루루맘-f2h, 홍길동-x9k2) — 영문·숫자 2~5자
  // [2026-11-29 실측 @시로-2] 한 글자 꼬리표(-2·-0)도 꾸밈으로 봄
  s = s.replace(/-[a-z0-9]{1,5}$/i, "");
  return s.replace(/[\s._\-·]/g, "").toLowerCase();
}

// 주문할 때 손님들이 실제로 쓰는 말(유튜브 채팅 실측 말투 + 사장님 방송 관례)
const ORDER_WORDS = [
  "저요", "저여", "저용", "저두요", "저도요", "주세요", "주문", "구매", "살게", "살래", "살께", "할게요", "할께요",
  "담아", "담을게", "찜", "예약", "입금", "결제", "카결", "계좌", "접수", "콜", "ㅈㅇ", "줘요", "주셔요", "가져갈게",
  "구입", "사고싶", "살수", "살 수",
];
const SIZE_OR_COLOR = /(?:^|[^A-Za-z])(?:XXL|XL|XS|S|M|L|FREE|F)(?![A-Za-z])|블랙|화이트|베이지|그레이|네이비|브라운|아이보리|카키|핑크|레드|블루|그린|차콜|크림|와인|오트밀|\d{3}\s*(?:mm|사이즈|호)?/i;

// 방송에서 보여 달라·알려 달라는 부탁(주문 아님)
const REQUEST_NOT_ORDER = /(?:보여|올려|입어|입어봐|신어|신어봐|들어봐|대봐|재|재봐|알려|비춰|돌려|틀어|읽어|봐|설명해|말해|확인해|다시해)주(?:세요|세여|셔요|실래요|시면)/g;

export type OrderLikeResult = { orderLike: boolean; reasons: string[] };

/** 주문 같은 말인지(강조용). reasons = 화면에 보여 줄 근거 낱말 */
export function orderLikeReasons(text: string): OrderLikeResult {
  const s = String(text || "");
  const reasons: string[] = [];
  for (const c of extractCodes(s)) reasons.push(c);
  // [2026-11-29 실측] 「올려주세요·보여주세요·입어봐주세요」처럼 «보여 달라» 부탁은 주문이 아님 → 그 말은 빼고 봄
  const compact = s.replace(/\s+/g, "").replace(REQUEST_NOT_ORDER, "");
  for (const w of ORDER_WORDS) {
    const wc = w.replace(/\s+/g, "");
    if (compact.includes(wc) && !reasons.includes(w)) reasons.push(w);
  }
  // 「509 블랙 M」처럼 번호 + 색·사이즈
  if (!reasons.length && /(?:^|\D)\d{2,4}(?:번)?(?:\D|$)/.test(s) && SIZE_OR_COLOR.test(s.replace(/\d{2,4}(?:번)?/, " "))) {
    reasons.push("번호+옵션");
  }
  return { orderLike: reasons.length > 0, reasons };
}

/** 유튜브 liveChatMessages 응답 한 줄 → 저장할 줄(못 쓰면 null) */
export function chatLogRowFromApi(
  it: any,
  ctx: { broadcastId: string; liveChatId: string; botChannelId: string },
): ChatLogRow | null {
  const id = String(it?.id || "").trim();
  const at = String(it?.snippet?.publishedAt || "");
  if (!id || !Number.isFinite(Date.parse(at))) return null;
  const a = it?.authorDetails || {};
  const message = String(it?.snippet?.displayMessage || it?.snippet?.textMessageDetails?.messageText || "").slice(0, 1000);
  const channel = String(a.channelId || "");
  const isOwner = Boolean(a.isChatOwner);
  const isBot = Boolean(ctx.botChannelId && channel === ctx.botChannelId) || /^\s*🛒/.test(message);
  return {
    message_id: id,
    broadcast_id: ctx.broadcastId || null,
    live_chat_id: ctx.liveChatId || null,
    channel_id: channel || null,
    author_name: String(a.displayName || "").slice(0, 100),
    is_owner: isOwner,
    is_bot: isBot,
    message,
    order_like: !isOwner && !isBot && orderLikeReasons(message).orderLike,
    published_at: new Date(Date.parse(at)).toISOString(),
  };
}

/** 채팅 닉네임과 주문 닉네임이 같은 사람인지(완전 같음 또는 한쪽이 다른 쪽을 품음, 2글자 이상) */
export function nickMatches(chatKey: string, orderKey: string): boolean {
  if (!chatKey || !orderKey) return false;
  if (chatKey === orderKey) return true;
  const short = chatKey.length <= orderKey.length ? chatKey : orderKey;
  const long = short === chatKey ? orderKey : chatKey;
  return short.length >= 2 && long.includes(short);
}

export type SuspectInput = {
  messages: Array<Pick<ChatLogRow, "author_name" | "channel_id" | "message" | "published_at" | "is_owner" | "is_bot" | "order_like">>;
  orderNicks: string[]; // 그 방송 주문서 닉네임(취소 포함 — 주문서를 낸 적이 있는지만 봄)
  orderChannelIds?: string[]; // 채널로 이어진 회원의 주문(있으면 확실한 같은 사람)
};

export type Suspect = {
  author: string;
  channelId: string | null;
  orderLikeCount: number;
  firstAt: string;
  lastAt: string;
  samples: string[];
  similar: string[]; // 비슷한 주문 닉네임(같은 사람일 수 있음)
};

/** 주문 같은 말을 했는데 그 방송 주문서에 같은 닉네임이 없는 사람 */
export function findSuspects(input: SuspectInput): Suspect[] {
  const orderKeys = input.orderNicks.map((n) => ({ raw: n, key: chatNickKey(n) })).filter((o) => o.key);
  const chSet = new Set((input.orderChannelIds || []).filter(Boolean));
  const byAuthor = new Map<string, Suspect & { key: string }>();
  for (const m of input.messages) {
    if (m.is_owner || m.is_bot || !m.order_like) continue;
    const key = m.channel_id ? `c:${m.channel_id}` : `n:${chatNickKey(m.author_name)}`;
    const cur = byAuthor.get(key);
    if (cur) {
      cur.orderLikeCount += 1;
      if (m.published_at < cur.firstAt) cur.firstAt = m.published_at;
      if (m.published_at > cur.lastAt) cur.lastAt = m.published_at;
      if (cur.samples.length < 3) cur.samples.push(m.message);
    } else {
      byAuthor.set(key, {
        key, author: m.author_name, channelId: m.channel_id ?? null, orderLikeCount: 1,
        firstAt: m.published_at, lastAt: m.published_at, samples: [m.message], similar: [],
      });
    }
  }
  const out: Suspect[] = [];
  for (const s of byAuthor.values()) {
    if (s.channelId && chSet.has(s.channelId)) continue;
    const ck = chatNickKey(s.author);
    if (orderKeys.some((o) => o.key === ck)) continue;
    const similar = orderKeys.filter((o) => nickMatches(ck, o.key) || similarAuthors(o.key, [{ author: ck, count: 1 }], 1).length > 0).map((o) => o.raw);
    const { key: _k, ...rest } = s;
    void _k;
    out.push({ ...rest, similar: [...new Set(similar)].slice(0, 3) });
  }
  return out.sort((a, b) => (a.firstAt < b.firstAt ? -1 : 1));
}

/** 글자 하나 다름(빼기·더하기·바꾸기) 이하인지 — 짧은 닉네임 오타·꾸밈 글자용 */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}

/** 느슨한 비슷함(확인 필요) — 짧은 쪽 글자가 순서대로 긴 쪽에 다 들어 있고 첫 글자 같음, 또는 앞부분 3글자 이상 같음 */
function looselySimilar(a: string, b: string): boolean {
  const short = a.length <= b.length ? a : b;
  const long = short === a ? b : a;
  if (short.length < 3 || short[0] !== long[0]) return false;
  let pre = 0;
  while (pre < short.length && short[pre] === long[pre]) pre++;
  if (pre >= 3) return true;
  if (long.length - short.length > 4) return false;
  let i = 0;
  for (const ch of long) if (i < short.length && ch === short[i]) i++;
  return i === short.length;
}

// [2026-11-29 사장님 「루비79 · ruby79 못 찾음 — 유도리 있게」] 한글 닉네임과 영어 닉네임을 소리로 비교
const RR_I = ["g","kk","n","d","tt","r","m","b","pp","s","ss","","j","jj","ch","k","t","p","h"];
const RR_V = ["a","ae","ya","yae","eo","e","yeo","ye","o","wa","wae","oe","yo","u","wo","we","wi","yu","eu","ui","i"];
const RR_F = ["","k","k","k","n","n","n","t","l","k","m","l","l","l","p","l","m","p","p","t","t","ng","t","t","k","t","p","t"];
function romanizeHangul(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)! - 0xac00;
    if (c >= 0 && c < 11172) out += RR_I[Math.floor(c / 588)] + RR_V[Math.floor((c % 588) / 28)] + RR_F[c % 28];
    else out += ch;
  }
  return out;
}
/** 소리 열쇠 — 영어 철자 차이(y/i·l/r·f/p·b/p·g/k·d/t·oo/u·ee/i)를 하나로, 숫자는 따로 */
function soundKey(k: string): { letters: string; digits: string } | null {
  const digits = (k.match(/\d/g) || []).join("");
  let s = romanizeHangul(k).toLowerCase().replace(/[^a-z]/g, "");
  if (/[^a-z]/.test(s)) return null;
  s = s.replace(/eo/g, "o").replace(/eu/g, "u").replace(/ae/g, "e").replace(/ph/g, "p").replace(/ck/g, "k")
    .replace(/oo/g, "u").replace(/ee/g, "i").replace(/y/g, "i").replace(/l/g, "r").replace(/f/g, "p")
    .replace(/v/g, "b").replace(/b/g, "p").replace(/[cqg]/g, "k").replace(/d/g, "t").replace(/z/g, "j")
    .replace(/(.)\1+/g, "$1");
  return s.length >= 3 ? { letters: s, digits } : null;
}
function crossScriptSimilar(a: string, b: string): boolean {
  const ha = /[\uac00-\ud7a3]/.test(a), hb = /[\uac00-\ud7a3]/.test(b);
  const la = /[a-z]/.test(a), lb = /[a-z]/.test(b);
  if (!((ha && lb && !hb) || (hb && la && !ha))) return false; // 한쪽 한글 · 다른 쪽 영어일 때만
  const x = soundKey(a), y = soundKey(b);
  if (!x || !y || x.digits !== y.digits) return false;
  return x.letters === y.letters || (Math.min(x.letters.length, y.letters.length) >= 5 && withinOneEdit(x.letters, y.letters));
}

export type SimilarAuthor = { author: string; count: number; same: boolean; maybe?: boolean; tier?: number; gap?: number };

/** 꼬리표를 떼지 않은 열쇠(@앨리스-j1m → 앨리스j1m) */
function fullNickKey(name: string): string {
  return String(name || "").normalize("NFC").trim().replace(/^@+/, "").replace(/[\s._\-·]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}
/** 3글자 이하 한글 한 글자 차이는 바뀐 글자의 첫소리(초성)가 같을 때만 가깝다고 봄(루루맘 ↔ 루리맘 O · 고덕이 ↔ 고양이 X) */
function closeShortEdit(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) >= 4 || a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    const ca = a.charCodeAt(i) - 0xac00, cb = b.charCodeAt(i) - 0xac00;
    if (ca < 0 || ca > 11171 || cb < 0 || cb > 11171) return true;
    return Math.floor(ca / 588) === Math.floor(cb / 588);
  }
  return true;
}

/** [2026-11-28 사장님 「주문서 눌렀을 때 비슷한 닉네임 찾기 쉽게」]
 *  그 방송 채팅 닉네임 중 찾는 닉네임과 같은 사람일 수 있는 것(공백·@·꼬리표·특수문자 무시,
 *  한쪽이 다른 쪽을 품거나 3글자 이상이면 한 글자 차이까지). same = 꾸밈 글자만 다른 완전 같은 닉네임. */
// [2026-11-29 사장님 「바니업 · 바니upup 비슷한데 못 찾음」] 영어로 쓴 말을 한글 읽기로 바꾸고 반복(upup·업업)은 하나로
const LATIN_READ: Array<[RegExp, string]> = [
  [/up/g, "업"], [/love/g, "러브"], [/mom/g, "맘"], [/baby/g, "베이비"], [/happy/g, "해피"], [/lucky/g, "럭키"],
  [/sweet/g, "스위트"], [/candy/g, "캔디"], [/honey/g, "허니"], [/bunny/g, "바니"], [/star/g, "스타"], [/sun/g, "썬"],
  [/moon/g, "문"], [/rose/g, "로즈"], [/lily/g, "릴리"], [/mimi/g, "미미"], [/coco/g, "코코"], [/lulu/g, "루루"],
  [/ruru/g, "루루"], [/jjang/g, "짱"], [/ss/g, "쓰"],
];
function nickVariants(k: string): string[] {
  const collapse = (s: string) => s.replace(/(.{1,3}?)\1+/gu, "$1");
  let r = k;
  for (const [re, ko] of LATIN_READ) r = r.replace(re, ko);
  return [...new Set([k, collapse(k), r, collapse(r)].filter((v) => v.length >= 2))];
}

export function similarAuthors(query: string, authors: Array<{ author: string; count: number }>, limit = 8): SimilarAuthor[] {
  const strip = (s: string) => chatNickKey(s).replace(/[^\p{L}\p{N}]/gu, "");
  const qk = strip(query);
  if (!qk) return [];
  // [2026-11-29 사장님 「꿀 도 못 찾음」] 한 글자 닉네임은 꾸밈(@·꼬리표 -z8e)만 다른 «같은» 닉네임만 찾음
  if (qk.length < 2) {
    return authors
      .filter((a) => strip(a.author) === qk)
      .map((a) => ({ author: a.author, count: a.count, same: true }))
      .sort((x, y) => y.count - x.count)
      .slice(0, limit);
  }
  const qv = nickVariants(qk);
  const out: SimilarAuthor[] = [];
  for (const a of authors) {
    const k = strip(a.author);
    if (!k) continue;
    // [2026-11-29 실측 앨리스j1m ↔ @앨리스-j1m] 손님이 꼬리표까지 붙여 닉네임으로 쓴 경우도 같은 닉네임
    const same = k === qk || fullNickKey(a.author) === qk;
    const kv = nickVariants(k);
    const contained = !same && kv.some((x) => qv.some((y) => x === y || nickMatches(x, y)));
    const oneEdit = !same && !contained && kv.some((x) => qv.some((y) => y.length >= 3 && x.length >= 3 && withinOneEdit(x, y)));
    // [2026-11-29 실측 고덕이 ↔ @고양이] 3글자 한 글자 차이는 바뀐 글자 첫소리가 같을 때만 «비슷», 아니면 «확인 필요»
    if (oneEdit && !closeShortEdit(k, qk)) { out.push({ author: a.author, count: a.count, same: false, maybe: true }); continue; }
    if (same || contained || oneEdit || crossScriptSimilar(k, qk)) {
      // 가까운 순: 찾는 닉네임을 품은 채팅(힝구리 → 힝구리1) > 채팅이 찾는 닉네임 안에(힝구리 → 힝구) > 한 글자 차이·영어
      const tier = same ? 0 : contained ? (k.includes(qk) ? 1 : 2) : 3;
      out.push({ author: a.author, count: a.count, same, tier, gap: Math.abs(k.length - qk.length) } as SimilarAuthor);
      continue;
    }
    // [2026-11-29 사장님 「choi_xx · choida_xx 못 찾음 — 확정 못 해도 확인 필요 표시라도」] 느슨하게: 확인 필요
    if (kv.some((x) => qv.some((y) => looselySimilar(x, y)))) out.push({ author: a.author, count: a.count, same: false, maybe: true });
  }
  return out
    .sort((x, y) => Number(y.same) - Number(x.same) || Number(!!x.maybe) - Number(!!y.maybe)
      || (x.tier ?? 9) - (y.tier ?? 9) || (x.gap ?? 0) - (y.gap ?? 0) || y.count - x.count)
    .slice(0, limit)
    .map(({ tier: _t, gap: _g, ...rest }) => rest);
}
