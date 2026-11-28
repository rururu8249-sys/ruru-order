// scripts/test-site-chat-log.mjs — 사이트 채팅 → 채팅 기록 줄 변환·의심 목록(카카오 계정 기준) 순수 검사
import assert from "node:assert/strict";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
const load = createUiLoader();
const { siteRowToMsg, siteRowsToMsgs, siteChatPlainText } = load("lib/siteChatLog.ts");
const { findSuspects } = load("lib/youtubeChatLog.ts");

const base = { broadcast_id: "b1", created_at: "2026-11-28T11:00:00Z", hidden_at: null, hidden_by: null, badge: null, avatar_url: null, bot_ref: null };
// 손님 주문 말
const a = siteRowToMsg({ ...base, id: 1, kakao_id: "111", nickname: "루루맘", body: "MX-101 블랙 M 저요" });
assert.equal(a.message_id, "s1");
assert.equal(a.channel_id, "k:111");
assert.equal(a.order_like, true);
assert.equal(a.is_bot, false);
assert.equal(a.deleted, "");
// 이모티콘 표식 → :이름:
assert.equal(siteChatPlainText("좋아요 e12:하트"), "좋아요 :하트:");
// 손님이 지운 글 = 보이되 표시
const del = siteRowToMsg({ ...base, id: 2, kakao_id: "111", nickname: "루루맘", body: "저요 취소", hidden_at: "x", hidden_by: "author" });
assert.equal(del.deleted, "손님이 지운 글");
const adm = siteRowToMsg({ ...base, id: 3, kakao_id: "222", nickname: "욕쟁이", body: "음", hidden_at: "x", hidden_by: "admin" });
assert.equal(adm.deleted, "관리자가 지운 글");
// 관리자 명령은 안 보임
assert.equal(siteRowToMsg({ ...base, id: 4, kakao_id: "999", nickname: "루루동이", body: "/509", hidden_at: "x", hidden_by: "command", badge: "crown" }), null);
// 알림 봇·가상 손님·관리자 글은 주문 같은 말로 안 셈
const bot = siteRowToMsg({ ...base, id: 5, kakao_id: "bot:ruru", nickname: "루루동이", body: "🛒 루*맘님 주문 감사합니다!", badge: "bot" });
assert.equal(bot.is_bot, true); assert.equal(bot.order_like, false); assert.equal(bot.channel_id, null); assert.equal(bot.who, "알림");
const fake = siteRowToMsg({ ...base, id: 6, kakao_id: "990000000077", nickname: "푸딩", body: "PD-202 블랙 저요", avatar_url: "autotest" });
assert.equal(fake.is_bot, true); assert.equal(fake.order_like, false); assert.equal(fake.who, "가상 손님");
const staff = siteRowToMsg({ ...base, id: 7, kakao_id: "888", nickname: "루루실장", body: "509 블랙 접수했어요", badge: "crown" });
assert.equal(staff.is_owner, true); assert.equal(staff.order_like, false); assert.equal(staff.who, "관리자");
// 가상 손님 시험 정리 글은 아예 뺌
assert.equal(siteRowsToMsgs([{ ...base, id: 8, kakao_id: "1", nickname: "x", body: "저요", hidden_at: "x", hidden_by: "autotest" }]).length, 0);

// 의심 목록 — 닉네임이 달라도 카카오 계정 주문이 있으면 빠짐
const msgs = siteRowsToMsgs([
  { ...base, id: 10, kakao_id: "111", nickname: "새닉네임", body: "509 블랙 M 저요" }, // 주문서 닉네임은 옛 닉 — 계정은 같음
  { ...base, id: 11, kakao_id: "333", nickname: "주문안한분", body: "MX-102 주세요" },
  { ...base, id: 12, kakao_id: "333", nickname: "주문안한분", body: "저요 저요" },
]).filter((m) => m.order_like);
const s = findSuspects({ messages: msgs, orderNicks: ["옛닉네임"], orderChannelIds: ["k:111"] });
assert.equal(s.length, 1);
assert.equal(s[0].author, "주문안한분");
assert.equal(s[0].orderLikeCount, 2);
assert.equal(s[0].channelId, "k:333");
console.log("test-site-chat-log OK");
