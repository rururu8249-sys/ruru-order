import {notificationPresentation} from './chatPresentation';
// [2026-11-10] 「방송 보며 주문」 ③단계 — 사이트 채팅(유튜브 채팅과 따로). 순수 계산만.
//   설정 읽기, 글 다듬기·금지어 가리기, 금지 시간, 소식(Broadcast) 모양 읽기.
//   돈·주문·장바구니와 무관.

export const LIVE_CHAT_KEY = "live_chat_v1";
export const LIVE_CHAT_MAX_LEN = 100;
/** 한 사람이 다음 글을 쓰기까지 기다리는 시간 */
export const LIVE_CHAT_MIN_GAP_MS = 1000;
/** 처음 열 때 불러오는 글 수 */
export const LIVE_CHAT_RECENT = 50;

export type LiveChatSetting = {
  /** 채팅 켜기(방송 보며 주문 화면 안에서만 보인다) */
  enabled: boolean;
  /** 채팅 맨 위 고정 공지(비우면 안 보임) */
  notice: string;
  /** 사장님이 더 넣은 금지어 */
  words: string[];
  /** [2026-12-05 셀빗 참고] 방송 화면 «입장 전 필독 공지»(여러 줄, 비우면 안 뜸) — 채팅 켜짐과 무관하게 방송 화면에 처음 들어올 때 한 번 */
  entry: string;
};

export const LIVE_CHAT_ENTRY_MAX = 600;
export const LIVE_CHAT_DEFAULT: LiveChatSetting = { enabled: true, notice: "", words: [], entry: "" };

/** 기본 금지어 — 욕·비하 흔한 말(글자 사이 띄어쓰기·기호는 무시하고 찾는다). */
export const LIVE_CHAT_DEFAULT_WORDS: string[] = [
  "시발", "씨발", "씨빨", "시빨", "ㅅㅂ", "ㅆㅂ", "씨바", "시바", "쓰벌", "십새", "씹",
  "병신", "븅신", "ㅂㅅ", "ㅄ", "개새", "개색", "개세끼", "개쉐", "새끼", "색끼", "쌔끼",
  "좆", "존나", "졸라", "ㅈㄴ", "미친놈", "미친년", "미친x", "ㅁㅊ", "닥쳐", "꺼져",
  "지랄", "ㅈㄹ", "염병", "엠병", "니애미", "니미", "느금", "애미", "애비", "패드립",
  "등신", "또라이", "돌아이", "멍청이", "찐따", "한남", "김치녀", "된장녀", "틀딱", "급식충",
  "fuck", "shit", "bitch",
];

function cleanWord(w: unknown): string {
  return String(w ?? "").trim().slice(0, 30);
}

export function parseLiveChatSetting(raw: unknown): LiveChatSetting {
  let v: unknown = raw;
  if (typeof v === "string") {
    const t = v.trim();
    if (!t) return { ...LIVE_CHAT_DEFAULT, words: [] };
    try { v = JSON.parse(t); } catch { return { ...LIVE_CHAT_DEFAULT, words: [] }; }
  }
  if (!v || typeof v !== "object") return { ...LIVE_CHAT_DEFAULT, words: [] };
  const o = v as Record<string, unknown>;
  const words = Array.isArray(o.words)
    ? Array.from(new Set(o.words.map(cleanWord).filter(Boolean))).slice(0, 200)
    : [];
  return {
    enabled: o.enabled !== false,
    notice: String(o.notice ?? "").trim().slice(0, 120),
    words,
    entry: String(o.entry ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, LIVE_CHAT_ENTRY_MAX),
  };
}

export function serializeLiveChatSetting(s: LiveChatSetting): string {
  return JSON.stringify(parseLiveChatSetting(s));
}

/** 줄바꿈·연속 공백을 한 칸으로, 앞뒤 공백 제거, 길이 제한 */
export function cleanChatBody(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u2028\u2029\uFEFF]/g, " ")
    // [2026-11-10] 이모티콘 표식 글자(\uE000~\uF8FF)는 서버만 만든다 — 손님 글에서는 지움
    .replace(/[\uE000-\uF8FF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LIVE_CHAT_MAX_LEN);
}

const SKIP = /[\s.,·\-_~!?*'"`^+=|/\\()[\]{}<>@#$%&:;0-9]/;

/** 금지어를 «글자 사이 띄어쓰기·기호 무시»로 찾아 그 글자를 *로 바꾼다. 바뀐 게 있으면 hit=true. */
export function maskBannedWords(body: string, words: string[]): { text: string; hit: boolean } {
  const chars = Array.from(body);
  // 비교용: 건너뛸 글자를 뺀 글자들과 원래 위치
  const keep: { ch: string; idx: number }[] = [];
  chars.forEach((ch, idx) => { if (!SKIP.test(ch)) keep.push({ ch: ch.toLowerCase(), idx }); });
  const flat = keep.map((k) => k.ch).join("");
  const masked = new Set<number>();
  for (const raw of words) {
    const w = Array.from(String(raw || "").toLowerCase()).filter((ch) => !SKIP.test(ch)).join("");
    if (!w) continue;
    let from = 0;
    for (;;) {
      const at = flat.indexOf(w, from);
      if (at < 0) break;
      const len = Array.from(w).length;
      // flat 은 글자 배열을 이어 붙인 것 — 글자 단위 위치로 바꾼다
      const before = Array.from(flat.slice(0, at)).length;
      for (let i = before; i < before + len; i++) masked.add(keep[i].idx);
      from = at + w.length;
    }
  }
  if (masked.size === 0) return { text: body, hit: false };
  return { text: chars.map((ch, i) => (masked.has(i) ? "*" : ch)).join(""), hit: true };
}

/** 금지 시간 고르기 — 관리자가 길게 눌러 고르는 것 */
export type LiveChatPenalty = "hide" | "mute30s" | "mute5m" | "ban";
/** 길게 눌러 하는 일 전체 — 지우기·금지(위) + 고정·고정 해제(채팅 관리자) + 채팅 관리자 지정·해제(총관리자만) */
export type LiveChatAction = LiveChatPenalty | "pin" | "unpin" | "grant" | "revoke";
export const LIVE_CHAT_ACTIONS: LiveChatAction[] = ["hide", "mute30s", "mute5m", "ban", "pin", "unpin", "grant", "revoke"];
export function isPenaltyAction(a: LiveChatAction): a is LiveChatPenalty {
  return a === "hide" || a === "mute30s" || a === "mute5m" || a === "ban";
}
export function penaltyUntil(p: LiveChatPenalty, now = Date.now()): string | null | undefined {
  if (p === "mute30s") return new Date(now + 30 * 1000).toISOString();
  if (p === "mute5m") return new Date(now + 5 * 60 * 1000).toISOString();
  if (p === "ban") return null;
  return undefined; // hide = 금지 없음
}

/** 금지 기록 줄 하나가 지금 유효한지 */
export function banActive(row: { until_at?: string | null; lifted_at?: string | null }, now = Date.now()): boolean {
  if (row.lifted_at) return false;
  if (row.until_at == null) return true;
  const t = Date.parse(String(row.until_at));
  return Number.isFinite(t) && t > now;
}

/** 남은 금지 시간 안내 */
export function banMessage(row: { until_at?: string | null }, now = Date.now()): string {
  if (row.until_at == null) return "채팅을 쓸 수 없어요.";
  const sec = Math.max(1, Math.ceil((Date.parse(String(row.until_at)) - now) / 1000));
  if (sec < 60) return `${sec}초 뒤에 다시 쓸 수 있어요.`;
  return `${Math.ceil(sec / 60)}분 뒤에 다시 쓸 수 있어요.`;
}

export type LiveChatMessage = {
  id: number;
  broadcastId: string;
  nickname: string;
  body: string;
  createdAt: string;
  hidden: boolean;
  /** 닉네임 뒤 표시(글 쓸 때 정해짐) — crown 금색 왕관 / crown_pink 분홍 왕관 / mod R 동그라미 / bot 루루동이AI */
  badge: "crown" | "crown_pink" | "mod" | "bot" | null;
  /** 고정 댓글 */
  pinned: boolean;
  /** 닉네임 앞 카카오 프로필 사진(https, 없으면 "" → 첫 글자 동그라미) */
  avatar: string;
  /** 루루동이AI 글이면 표시(p:상품id|세부상품 = 누르면 옵션 창) */
  botRef: string;
  /** Private, authenticated response only; never parsed from public realtime. */
  deletedByAuthor?: boolean;
  /** Sender receipt/private author history only; never parsed from public realtime. */
  privateCommand?: boolean;
};

/** 서버 줄 또는 소식(Broadcast) → 화면용 글. 모양이 이상하면 null. */
export function parseChatMessage(raw: unknown): LiveChatMessage | null {
  const p = (raw && typeof raw === "object" ? raw : null) as Record<string, unknown> | null;
  if (!p) return null;
  const id = Number(p.id);
  const broadcastId = String(p.broadcast_id ?? p.broadcastId ?? "");
  if (!Number.isFinite(id) || id <= 0 || !broadcastId) return null;
  const hidden = p.hidden === true || Boolean(p.hidden_at);
  const presentation=notificationPresentation({id,badge:p.badge,body:String(p.body || ""),botRef:String(p.bot_ref ?? p.botRef ?? "")});
  return {
    id,
    broadcastId,
    nickname: presentation?.nickname || String(p.nickname ?? "").slice(0, 40) || "손님",
    // 이모티콘 표식(한 개 최대 20글자)이 들어가 100글자를 넘을 수 있어 300까지
    body: hidden ? "" : String(p.body ?? "").slice(0, 300),
    createdAt: String(p.created_at ?? p.createdAt ?? ""),
    hidden,
    badge: p.badge === "crown" || p.badge === "crown_pink" || p.badge === "mod" || p.badge === "bot" ? p.badge : null,
    pinned: !hidden && (p.pinned === true || Boolean(p.pinned_at)),
    botRef: String(p.bot_ref ?? p.botRef ?? "").slice(0, 300),
    avatar: presentation?.avatar || (() => { const a = String(p.avatar_url ?? p.avatar ?? "").trim(); return a === "autotest" || /^public2?:[0-9]{1,4}(?::[a-f0-9-]{36})?$/i.test(a) ? a : /^https:\/\//i.test(a) ? a.slice(0, 500) : ""; })(), // "autotest" = 자동 테스트 글 표식(그림 아님)
  };
}

/** 채팅 글 색 — 밝은 색 10개. 사람마다 정해진 색(닉네임으로 계산)이지만,
 *  바로 위 글이 «다른 사람인데 같은 색»이면 다음 색으로 밀어 위아래가 절대 겹치지 않게. 글 번호 → 색. */
export const CHAT_COLORS = ["#FFD43B", "#8CE99A", "#74C0FC", "#FFA8C5", "#B197FC", "#FFA94D", "#63E6BE", "#FF8787", "#C0EB75", "#99E9F2"];
export function chatBaseColorIndex(nick: string): number {
  let h = 0;
  for (const ch of String(nick || "")) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return h % CHAT_COLORS.length;
}
// [2026-11-14 20:45 사장님 «아래위 상황 파악 후 색상 안 겹치게»] 번호만 다르면 통과하던 것 → 색 «느낌»(색상환 각도)으로 비교.
//   분홍·빨강, 노랑·주황처럼 비슷한 색도 위아래(바로 위 다른 사람 + 그 위 다른 사람)와 안 붙게 고름.
//   같은 사람이 이어 쓰면 같은 색, 목록 안에서 이미 쓴 색이 괜찮으면 그 색을 그대로(사람마다 색이 자꾸 바뀌지 않게).
const CHAT_HUES = CHAT_COLORS.map((hex) => {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
});
export function chatHueGap(a: number, b: number): number {
  const d = Math.abs(CHAT_HUES[a] - CHAT_HUES[b]) % 360;
  return Math.min(d, 360 - d);
}
const NEAR_GAP = 50; // 바로 위 다른 사람과 이 각도보다 가까우면 «비슷한 색»
const NEAR_GAP2 = 30; // 두 줄 위 다른 사람
// [2026-11-15 08:31·08:47 사장님] 「프로필·닉네임 색은 그 사람이 쓰던 색 그대로 — 한 방송·비슷한 시간대 동안만.
//   색은 몇 개뿐이니 몇 달씩 한 사람 전용은 아님. 앞뒤로 겹쳐 헷갈릴 때만 그 글만 다른 색」
//   ① 사람 색(PERSON_COLOR): 처음 나올 때 «최근에 말한 다른 사람들이 안 쓰는 색» 중에서 정해 기억(닉네임 기본색 우선)
//   ② 그 사람이 한동안(글 300개 넘게) 말이 없으면 기억을 놓아 그 색을 다른 사람이 쓸 수 있음
//   ③ 바로 위·두 줄 위와 비슷하면 그 글만 다른 색(사람 색은 그대로) ④ 한 번 보인 글 색은 기억(CHAT_COLOR_MEMO) — 스크롤해도 안 바뀜
const CHAT_COLOR_MEMO = new Map<number, number>();
const PERSON_COLOR = new Map<string, { idx: number; last: number }>();
const PERSON_IDLE_GAP = 300;
export function chatColors(list: { id: number; nickname: string }[]): Map<number, string> {
  const out = new Map<number, string>();
  let prevNick = "";
  let prevIdx = -1;
  let prev2Idx = -1;
  const score = (i: number) => Math.min(prevIdx < 0 ? 999 : chatHueGap(i, prevIdx), prev2Idx < 0 ? 999 : chatHueGap(i, prev2Idx) + (NEAR_GAP - NEAR_GAP2));
  const ok = (i: number) => (prevIdx < 0 || chatHueGap(i, prevIdx) >= NEAR_GAP) && (prev2Idx < 0 || chatHueGap(i, prev2Idx) >= NEAR_GAP2);
  const personColor = (nick: string, id: number): number => {
    const had = PERSON_COLOR.get(nick);
    if (had && id - had.last <= PERSON_IDLE_GAP) { had.last = Math.max(had.last, id); return had.idx; }
    // 최근(글 번호 기준) 말한 다른 사람들이 쓰는 색은 피함
    const busy = new Set<number>();
    for (const [n, v] of PERSON_COLOR) if (n !== nick && id - v.last <= 60 && v.last <= id + 60) busy.add(v.idx);
    const base = chatBaseColorIndex(nick);
    let idx = base;
    for (let k = 0; k < CHAT_COLORS.length; k++) { const c = (base + k) % CHAT_COLORS.length; if (!busy.has(c)) { idx = c; break; } }
    PERSON_COLOR.set(nick, { idx, last: id });
    if (PERSON_COLOR.size > 2000) PERSON_COLOR.delete(PERSON_COLOR.keys().next().value as string);
    return idx;
  };
  for (const m of list) {
    let idx: number;
    const memo = CHAT_COLOR_MEMO.get(m.id);
    const own = personColor(m.nickname, m.id);
    if (m.nickname === prevNick && prevIdx >= 0) idx = prevIdx; // 같은 사람이 이어 쓰면 같은 색
    else {
      if (memo !== undefined) idx = memo;
      else {
        idx = -1;
        if (ok(own)) idx = own;
        if (idx < 0) for (let k = 1; k < CHAT_COLORS.length; k++) { const c = (own + k) % CHAT_COLORS.length; if (ok(c)) { idx = c; break; } }
        if (idx < 0) { idx = own; for (let c = 0; c < CHAT_COLORS.length; c++) if (score(c) > score(idx)) idx = c; }
      }
      prev2Idx = prevIdx;
    }
    if (memo === undefined && m.id < CHAT_TEMP_ID_BASE) {
      CHAT_COLOR_MEMO.set(m.id, idx);
      if (CHAT_COLOR_MEMO.size > 3000) CHAT_COLOR_MEMO.delete(CHAT_COLOR_MEMO.keys().next().value as number);
    }
    out.set(m.id, CHAT_COLORS[idx]);
    prevNick = m.nickname;
    prevIdx = idx;
  }
  return out;
}

/** 목록에 새 글 합치기 — 같은 번호는 바꾸고, 지운 글은 빼고, 번호 순, 최근 N개만 */
/** 보내자마자 화면에 먼저 띄우는 임시 글 번호(이 값 이상) */
export const CHAT_TEMP_ID_BASE = 9_000_000_000_000;
export function mergeChat(list: LiveChatMessage[], incoming: LiveChatMessage[], keep = 80): LiveChatMessage[] {
  // [2026-11-10 08:50 사장님 「글씨가 복제됐다 사라지고 튕김」] 서버 소식이 보낸 사람 답보다 먼저 오면
  //   임시 글 + 진짜 글이 잠깐 두 줄로 보이고, 그사이 온 다른 글(자동 안내)이 임시 글 위로 끼었다가 순서가 바뀌었음.
  //   → 진짜 글(같은 닉네임·같은 내용)이 들어오는 순간 그 임시 글을 바로 뺌.
  const real = incoming.filter((m) => m.id < CHAT_TEMP_ID_BASE);
  const map = new Map<number, LiveChatMessage>();
  for (const m of list) {
    if (m.id >= CHAT_TEMP_ID_BASE && real.some((r) => r.nickname === m.nickname && r.body === m.body)) continue;
    map.set(m.id, m);
  }
  for (const m of incoming) map.set(m.id, m);
  return Array.from(map.values())
    .filter((m) => !m.hidden)
    .sort((a, b) => a.id - b.id)
    .slice(-keep);
}
