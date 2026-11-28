// lib/siteChatLog.ts
// [2026-11-29 사장님 「사이트 주문서 채팅창에 글 쓰고 주문한 경우는?」]
//   사이트 채팅(live_chat_messages)을 «채팅 기록» 화면이 유튜브 채팅과 같은 모양으로 보이게 바꾸는 순수 함수.
//   사이트 채팅 글엔 카카오 계정 번호가 같이 저장돼 있어서 → 닉네임을 바꿔도 «같은 사람»으로 주문과 바로 이어진다.
//   읽기·표시 전용. 돈·주문·입금 판정에 쓰지 않는다.
import { orderLikeReasons } from "@/lib/youtubeChatLog";

export const SITE_CHAT_TABLE = "live_chat_messages";
export const SITE_CHAT_COLS = "id,broadcast_id,kakao_id,nickname,body,created_at,hidden_at,hidden_by,badge,avatar_url,bot_ref";

/** 채팅 기록 화면이 쓰는 한 줄(유튜브 줄과 같은 칸 + 사이트 전용 칸) */
export type SiteChatMsg = {
  message_id: string;
  broadcast_id: string | null;
  channel_id: string | null; // "k:카카오번호" — 같은 사람 묶기용(화면엔 안 보임)
  author_name: string;
  is_owner: boolean;
  is_bot: boolean;
  message: string;
  order_like: boolean;
  published_at: string;
  who: string; // "관리자" · "알림" · "가상 손님" · ""
  deleted: string; // "" · "손님이 지운 글" · "관리자가 지운 글"
};

/** 사이트 채팅 이모티콘 표식(아이디:이름) → 「:이름:」 */
export function siteChatPlainText(body: string): string {
  return String(body || "").replace(/[^:]*:([^]*)/g, (_m, name) => `:${name}:`).replace(/[]/g, "");
}

export function isSiteStaffBadge(badge: unknown): boolean {
  return badge === "crown" || badge === "crown_pink" || badge === "mod";
}

/** live_chat_messages 한 줄 → 채팅 기록 줄. 관리자 명령(/상품 등) 글은 null(보여 줄 대화 아님) */
export function siteRowToMsg(r: Record<string, unknown>): SiteChatMsg | null {
  const hiddenBy = String(r.hidden_by ?? "");
  if (r.hidden_at && hiddenBy === "command") return null;
  const kakao = String(r.kakao_id ?? "");
  const badge = r.badge ?? null;
  const isAutoTest = String(r.avatar_url ?? "") === "autotest";
  const isNotice = kakao.startsWith("bot:") || badge === "bot";
  const staff = isSiteStaffBadge(badge);
  const text = siteChatPlainText(String(r.body ?? ""));
  const bot = isNotice || isAutoTest;
  return {
    message_id: `s${String(r.id ?? "")}`,
    broadcast_id: r.broadcast_id ? String(r.broadcast_id) : null,
    channel_id: kakao && !isNotice ? `k:${kakao}` : null,
    author_name: String(r.nickname ?? ""),
    is_owner: staff,
    is_bot: bot,
    message: text,
    // 알림·관리자 글은 주문 같은 말로 안 셈(강조용 판정이라 손님 글만)
    order_like: !bot && !staff ? orderLikeReasons(text).orderLike : false,
    published_at: String(r.created_at ?? ""),
    who: staff ? "관리자" : isNotice ? "알림" : isAutoTest ? "가상 손님" : "",
    deleted: !r.hidden_at ? "" : hiddenBy === "author" ? "손님이 지운 글" : hiddenBy === "autotest" ? "" : "관리자가 지운 글",
  };
}

export function siteRowsToMsgs(rows: Array<Record<string, unknown>>): SiteChatMsg[] {
  const out: SiteChatMsg[] = [];
  for (const r of rows) {
    // 가상 손님 시험 글을 지운 것(hidden_by autotest)은 기록에서도 뺀다 — 시험 정리분
    if (r.hidden_at && String(r.hidden_by ?? "") === "autotest") continue;
    const m = siteRowToMsg(r);
    if (m) out.push(m);
  }
  return out;
}
