// lib/youtubeChatMirrorCore.ts
// [2026-12-05] 유튜브 채팅 → 사이트 채팅 «순수 계산»만(테스트 가능하게 서버 코드와 분리).
//   - 밀어주기(streamList) 응답은 JSON 배열이 조금씩 흘러온다: "[{…}" "\n,{…}" … "]" — 완성된 { } 덩어리만 골라낸다.
//   - 하루 한도(B 계정 10,000점)에 맞춰 읽는 방식을 고른다.
//   돈·주문 무관.

/** 흘러온 글자 덩어리(buf)에서 완성된 최상위 JSON 객체 글자들을 꺼내고 남은 꼬리(rest)를 돌려준다. 문자열 안의 { } 는 무시. */
export function extractJsonObjects(buf: string): { objects: string[]; rest: string } {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  let consumed = 0;
  for (let i = 0; i < buf.length; i += 1) {
    const ch = buf[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { if (depth > 0) inStr = true; continue; }
    if (ch === "{") { if (depth === 0) start = i; depth += 1; continue; }
    if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) { objects.push(buf.slice(start, i + 1)); start = -1; consumed = i + 1; }
      }
      continue;
    }
    if (depth === 0) consumed = i + 1; // 객체 밖의 [ , ] 공백은 버림
  }
  return { objects, rest: buf.slice(consumed) };
}

/** 하루 한도 쓰임에 따른 읽기 방식 — stream: 밀어주기 / poll: 20초마다 묻기 / stop: 오늘은 그만 */
export type MirrorMode = "stream" | "poll" | "stop";
export const MIRROR_DAILY_LIMIT = 10_000;
export const MIRROR_POLL_FROM = 9_000;
// [2026-12-05 12:29 사장님 「10000점 다 채우고 멈춰야지」] B 는 따로 쓰는 시험 계정이라 한도를 다 써도 A(실방송 봇·알림)엔 영향 없음 → 끝까지 씀.
//   우리 셈이 구글 셈과 조금 달라도, 구글이 한도 초과(403)로 거절하면 그 자리에서 멈춤.
export const MIRROR_STOP_FROM = 10_000;
export function mirrorModeFor(unitsToday: number): MirrorMode {
  const u = Math.max(0, Number(unitsToday) || 0);
  if (u >= MIRROR_STOP_FROM) return "stop";
  if (u >= MIRROR_POLL_FROM) return "poll";
  return "stream";
}

/** youtube_api_usage 의 "test:" 줄들 → 오늘 쓴 점수(유튜브 단가: streamList·list 5점, videos.list 1점) */
export function mirrorUnitsFromUsage(rows: Array<{ method?: string | null; calls?: number | null }>): number {
  let u = 0;
  for (const r of rows) {
    const m = String(r?.method || "");
    if (!m.startsWith("test:")) continue;
    const c = Math.max(0, Number(r?.calls) || 0);
    u += (/liveChatMessages\.(streamList|list)/.test(m) ? 5 : 1) * c;
  }
  return u;
}

/** 유튜브 하루(태평양 시간 자정에 새로 시작)의 날짜 — 한도 계산용. 표준시 UTC-8 로 센다
 *  (서머타임 기간엔 실제 리셋이 1시간 이르지만, 그 1시간은 어제 쓴 것까지 세므로 한도를 넘기는 쪽 오차는 없음) */
export function pacificDayKey(nowMs: number): string {
  return new Date(nowMs - 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 유튜브 글 1개 → 사이트 채팅에 넣을지 + 넣을 값. 우리 봇 글·글자 없는 글·기준 시각 전 글은 null */
export type MirrorChatInsert = { ref: string; kakaoId: string; nickname: string; body: string; badge: "crown" | "mod" | null };
export function mirrorChatRowFromApi(it: any, opts: { botChannelId: string; sinceMs: number }): MirrorChatInsert | null {
  const id = String(it?.id || "").trim();
  if (!id) return null;
  const type = String(it?.snippet?.type || "textMessageEvent");
  if (type !== "textMessageEvent") return null;
  const at = Date.parse(String(it?.snippet?.publishedAt || ""));
  if (!Number.isFinite(at) || at < opts.sinceMs) return null;
  const a = it?.authorDetails || {};
  const channel = String(a.channelId || "");
  const body = String(it?.snippet?.displayMessage || it?.snippet?.textMessageDetails?.messageText || "").trim().slice(0, 200);
  if (!body) return null;
  if (opts.botChannelId && channel === opts.botChannelId) return null; // 우리 봇 계정 글(주문 알림)은 사이트에 이미 있음
  if (/^\s*🛒/.test(body)) return null; // 주문 알림 문구(봇 채널을 몰라도)
  const raw = String(a.displayName || "").trim().slice(0, 39);
  return {
    ref: "yt:" + id,
    kakaoId: "yt:" + (channel || "unknown"),
    nickname: raw ? (raw.startsWith("@") ? raw : "@" + raw) : "@유튜브",
    body,
    // 유튜브 채널 주인(루루) 글은 왕관, 유튜브 채팅 관리자는 R 표시 — 사이트 채팅 표시와 같은 값
    badge: a.isChatOwner ? "crown" : a.isChatModerator ? "mod" : null,
  };
}
