// lib/youtubeChatScrapeCore.ts — 유튜브 채팅 «화면 주소로 읽기»(긁어 오기) 순수 계산(시험 가능)
// [2026-12-06 23:55 사장님 「근본적으로 우선 긁어 와서 주문서 사이트 방송 보면서 채팅하는 거」]
//   공식 API(점수) 대신 유튜브 채팅 화면이 쓰는 주소(youtubei/v1/live_chat/get_live_chat)를 읽는다 → 점수 0, 1~2초 간격.
//   여기서는 받은 응답을 «공식 API 글 모양»으로 바꿔서, 기존 저장·사이트 넣기 코드(youtubeChatMirror handleItems)를 그대로 쓴다.
//   유튜브가 내부 모양을 바꾸면 여기만 고치면 됨. 이상한 덩어리는 버리고 절대 throw 하지 않는다.

export type ScrapePageInfo = { apiKey: string; clientVersion: string; continuation: string; replay: boolean; liveContinuation: string; topContinuation: string };

/** 채팅 화면(https://www.youtube.com/live_chat?v=…) HTML 에서 이어 읽기 표·키·버전을 꺼냄. 못 찾으면 빈 값 */
export function parseLiveChatPage(html: string): ScrapePageInfo {
  const s = String(html || "");
  const pick = (re: RegExp) => { const m = re.exec(s); return m ? m[1] : ""; };
  const apiKey = pick(/["']INNERTUBE_API_KEY["']\s*:\s*["']([^"']+)["']/);
  const clientVersion = pick(/["']INNERTUBE_CLIENT_VERSION["']\s*:\s*["']([\d.]+)["']/) || pick(/["']clientVersion["']\s*:\s*["']([\d.]+)["']/);
  // 채팅 이어 읽기 표 — 채팅용 묶음 안의 continuation 을 먼저, 없으면 첫 continuation
  const continuation =
    pick(/["'](?:invalidationContinuationData|timedContinuationData|reloadContinuationData)["']\s*:\s*\{[^{}]*?["']continuation["']\s*:\s*["']([^"']+)["']/) ||
    pick(/["']continuation["']\s*:\s*["']([^"']+)["']/);
  const replay = /["']isReplay["']\s*:\s*true/.test(s);
  // [2026-12-07 16:57 사장님 「주요 채팅 / 실시간 채팅 고를 수 있게」] 채팅 화면 위 고르기(0번 = 주요 채팅, 1번 = 실시간 채팅)의 이어 읽기 표.
  //   그냥 열면 «주요 채팅»(유튜브가 걸러 낸 것)이라, 모든 글은 «실시간 채팅» 표로 읽고 주요 채팅 표는 «주요에 든 글» 표시용으로만 읽음
  let liveContinuation = "", topContinuation = "";
  const subs = jsonAfter(s, '"subMenuItems":');
  if (Array.isArray(subs)) {
    const contOf = (x: any) => String(x?.continuation?.reloadContinuationData?.continuation || "");
    topContinuation = contOf(subs[0]);
    liveContinuation = contOf(subs[1]);
  }
  return { apiKey, clientVersion, continuation, replay, liveContinuation, topContinuation };
}

/** 글자 안 «key» 바로 뒤의 JSON 값 하나(배열·객체)를 괄호 짝 맞춰 읽음. 없거나 깨지면 null */
export function jsonAfter(s: string, key: string): unknown {
  const at0 = s.indexOf(key);
  if (at0 < 0) return null;
  const at = at0 + key.length;
  let depth = 0, inStr = false, esc = false;
  for (let i = at; i < s.length && i < at + 200_000; i += 1) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "[" || ch === "{") depth += 1;
    else if (ch === "]" || ch === "}") { depth -= 1; if (depth === 0) { try { return JSON.parse(s.slice(at, i + 1)); } catch { return null; } } }
  }
  return null;
}

/** [2026-12-07] «주요 채팅에 안 든 글» 고르기 — 실시간 채팅으로 받은 글 중 8초가 지나도록 주요 채팅에 안 나온 글.
 *  주요 채팅 표를 최근 6초 안에 못 읽었으면 아무것도 고르지 않음(못 읽은 걸 «안 든 글»로 오해하지 않게) */
export function pickNotTop(pending: Map<string, number>, topSeen: Set<string>, nowMs: number, topOkAt: number): string[] {
  const out: string[] = [];
  for (const [id, at] of pending) {
    if (topSeen.has(id)) { pending.delete(id); continue; }
    if (nowMs - topOkAt > 6_000) continue;
    if (nowMs - at >= 8_000) { out.push(id); pending.delete(id); }
  }
  return out;
}

type Run = { text?: string; emoji?: { emojiId?: string; shortcuts?: string[]; isCustomEmoji?: boolean; image?: { thumbnails?: Array<{ url?: string }> } } };

/** [2026-12-07 사장님 「유튜브 아이콘이 글씨로 나와」] 유튜브 전용 그림 이모지(:face-purple-crying: 등) → 그림 주소. 글엔 :이름: 으로 두고 화면이 그림으로 바꿈 */
export function emojiImagesOf(runs: unknown, out: Record<string, string>): void {
  if (!Array.isArray(runs)) return;
  for (const r of runs as Run[]) {
    const e = r?.emoji;
    if (!e || !e.isCustomEmoji) continue;
    const name = String(e.shortcuts?.[0] || "");
    const th = e.image?.thumbnails || [];
    const url = String(th[th.length - 1]?.url || th[0]?.url || "");
    if (/^:[A-Za-z0-9_\-]{1,60}:$/.test(name) && /^https:\/\/[a-z0-9.-]+\.(ggpht|googleusercontent|gstatic|ytimg)\.com\//.test(url)) out[name] = url;
  }
}

/** 글 조각(글자·이모지)을 한 줄로 — 기본 이모지는 그 글자, 채널 전용 이모지는 :이름: */
export function runsToText(runs: unknown): string {
  if (!Array.isArray(runs)) return "";
  let out = "";
  for (const r of runs as Run[]) {
    if (r && typeof r.text === "string") out += r.text;
    else if (r && r.emoji) {
      const e = r.emoji;
      out += e.isCustomEmoji ? String(e.shortcuts?.[0] || "") : String(e.emojiId || e.shortcuts?.[0] || "");
    }
  }
  return out;
}

const RENDERERS = ["liveChatTextMessageRenderer", "liveChatPaidMessageRenderer"] as const;

/** [2026-12-07 01:35 사장님 「유튜브 프로필 사진도 사이트 채팅에 그대로」] 유튜브 프로필 사진 주소(유튜브 그림 서버만) */
export function photoOf(thumbs: unknown): string {
  const th = Array.isArray(thumbs) ? (thumbs as Array<{ url?: string }>) : [];
  const url = String(th[th.length - 1]?.url || th[0]?.url || "");
  return isYtImageUrl(url) ? url : "";
}
export function isYtImageUrl(url: string): boolean {
  return /^https:\/\/[a-z0-9.-]+\.(ggpht|googleusercontent|ytimg)\.com\//.test(String(url || ""));
}

/** 한 «글 넣기» 묶음 → 공식 API 글 모양. 글이 아닌 것(가입 알림·스티커 등)은 null */
export function apiLikeFromAction(action: any): any | null {
  const item = action?.addChatItemAction?.item;
  if (!item) return null;
  let r: any = null;
  for (const k of RENDERERS) if (item[k]) { r = item[k]; break; }
  if (!r) return null;
  const id = String(r.id || "").trim();
  const usec = Number(r.timestampUsec);
  const text = runsToText(r.message?.runs).trim();
  if (!id || !Number.isFinite(usec) || !text) return null;
  let owner = false, moderator = false;
  for (const b of Array.isArray(r.authorBadges) ? r.authorBadges : []) {
    const t = b?.liveChatAuthorBadgeRenderer?.icon?.iconType;
    if (t === "OWNER") owner = true;
    if (t === "MODERATOR") moderator = true;
  }
  return {
    id,
    snippet: { type: "textMessageEvent", publishedAt: new Date(usec / 1000).toISOString(), displayMessage: text },
    authorDetails: { channelId: String(r.authorExternalChannelId || ""), displayName: String(r.authorName?.simpleText || ""), isChatOwner: owner, isChatModerator: moderator, profileImageUrl: photoOf(r.authorPhoto?.thumbnails) },
  };
}

export type ScrapeBatch = { items: any[]; deletedIds: string[]; removedAuthors: string[]; continuation: string; timeoutMs: number; ended: boolean; emojis: Record<string, string> };

/** get_live_chat 응답 하나 → 글·지운 글·다음 이어 읽기 표 */
export function parseGetLiveChat(json: any): ScrapeBatch {
  const c = json?.continuationContents?.liveChatContinuation;
  const out: ScrapeBatch = { items: [], deletedIds: [], removedAuthors: [], continuation: "", timeoutMs: 0, ended: false, emojis: {} };
  if (!c) { out.ended = true; return out; }
  for (const a of Array.isArray(c.actions) ? c.actions : []) {
    const it = apiLikeFromAction(a);
    if (it) {
      out.items.push(it);
      const item = a?.addChatItemAction?.item || {};
      emojiImagesOf((item.liveChatTextMessageRenderer || item.liveChatPaidMessageRenderer)?.message?.runs, out.emojis);
      continue;
    }
    const del = a?.markChatItemAsDeletedAction?.targetItemId || a?.removeChatItemAction?.targetItemId;
    if (del) out.deletedIds.push(String(del));
    const byAuthor = a?.markChatItemsByAuthorAsDeletedAction?.externalChannelId || a?.removeChatItemByAuthorAction?.externalChannelId;
    if (byAuthor) out.removedAuthors.push(String(byAuthor));
  }
  const cont = Array.isArray(c.continuations) ? c.continuations[0] : null;
  const d = cont?.invalidationContinuationData || cont?.timedContinuationData || cont?.reloadContinuationData || null;
  if (d?.continuation) { out.continuation = String(d.continuation); out.timeoutMs = Number(d.timeoutMs) || 0; }
  else out.ended = true; // 이어 읽기 표가 없으면 방송 끝
  return out;
}

/** 다음 읽기까지 쉬는 시간 — 유튜브가 알려 준 값이 있어도 1~2초 안(실시간), 이상하면 1.5초 */
export function scrapeWaitMs(timeoutMs: number): number {
  const t = Number(timeoutMs);
  if (!Number.isFinite(t) || t <= 0) return 1500;
  return Math.max(1000, Math.min(2000, t));
}

/** [2026-12-07 01:10 사장님 「하나하나 분석해서 미리 다 적용」] 채팅 화면 HTML 안의 «이모지 고르기 목록» 전체에서
 *  유튜브 전용 그림 이모지(:이름: → 그림 주소)를 한 번에 모음 → 처음 쓰이는 이모지도 바로 그림으로. 기본 유니코드 이모지는 글자 그대로라 제외 */
export function emojisFromPage(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const s = String(html || "");
  let from = 0;
  for (let guard = 0; guard < 5000; guard += 1) {
    const at = s.indexOf('{"emojiId":', from);
    if (at < 0) break;
    // 중괄호 짝 맞춰 객체 하나 잘라 읽기(문자열 안 괄호 무시)
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = at; i < s.length && i < at + 8000; i += 1) {
      const ch = s[i];
      if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth += 1;
      else if (ch === "}") { depth -= 1; if (depth === 0) { end = i; break; } }
    }
    from = at + 10;
    if (end < 0) continue;
    try {
      const e = JSON.parse(s.slice(at, end + 1));
      emojiImagesOf([{ emoji: e }], out);
    } catch { /* 이상한 덩어리 무시 */ }
  }
  return out;
}

/** 유튜브 기본 이모지 묶음(누구나 쓰는 것) — 다른 채널 멤버 전용 이모지는 손님 고르기에서 뺌 */
export const YT_STANDARD_EMOJI_OWNER = "UCkszU2WH9gy1mb0dV-11UJg/";
/** [2026-12-07 01:17 사장님 「종류가 많으니 탭으로 정렬」] 고르기 탭: 얼굴 / 손·몸 / 동물·물건 */
export type YtEmojiTab = "face" | "body" | "etc";
export function ytEmojiTabOf(name: string): YtEmojiTab {
  const n = String(name || "").replace(/^:|:$/g, "");
  if (n.startsWith("face-")) return "face";
  if (/^(hand|body|person|eyes|text)-/.test(n)) return "body";
  return "etc";
}
