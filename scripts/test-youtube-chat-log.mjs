// scripts/test-youtube-chat-log.mjs — 유튜브 채팅 기록(주문 같은 말 판정·닉네임 맞추기·의심 목록·저장 줄 변환) 순수 검사
import assert from "node:assert/strict";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
const load = createUiLoader();
const { chatNickKey, orderLikeReasons, chatLogRowFromApi, nickMatches, findSuspects, similarAuthors } = load("lib/youtubeChatLog.ts");

// 닉네임 맞추기 키
assert.equal(chatNickKey("@루루맘-f2h"), "루루맘");
assert.equal(chatNickKey("  루루 맘 "), "루루맘");
assert.equal(chatNickKey("@Lucy_Kim"), "lucykim");
assert.equal(nickMatches("루루맘", "루루맘"), true);
assert.equal(nickMatches("루루맘", "루루맘가방"), true);
assert.equal(nickMatches("a", "abc"), false);

// 주문 같은 말
const yes = [
  "저요", "MX-101 블랙 M 주세요", "mx101 하나요", "509 블랙 M", "235 저도요", "카결할게요", "입금했어요",
  "버버리 가디건 주문이요", "프라다 콜", "찜이요", "240 브라운 살게요",
];
for (const t of yes) assert.equal(orderLikeReasons(t).orderLike, true, `주문 같은 말이어야 함: ${t}`);
const no = ["언니 예뻐요", "안녕하세요", "오늘 날씨 춥네요", "ㅋㅋㅋㅋ", "160에 50인데 몇 입어요?", "다음 방송 언제해요"];
for (const t of no) assert.equal(orderLikeReasons(t).orderLike, false, `수다여야 함: ${t}`);
assert.deepEqual(orderLikeReasons("MX-101 블랙 주세요").reasons.slice(0, 2), ["MX-101", "주세요"]);

// 유튜브 응답 → 저장 줄
const ctx = { broadcastId: "bc1", liveChatId: "lc1", botChannelId: "BOT" };
const row = chatLogRowFromApi({ id: "m1", snippet: { publishedAt: "2026-11-27T12:00:01Z", displayMessage: "509 블랙 M 주세요" }, authorDetails: { displayName: "@루루맘-f2h", channelId: "UC1" } }, ctx);
assert.equal(row.message_id, "m1"); assert.equal(row.author_name, "@루루맘-f2h"); assert.equal(row.order_like, true); assert.equal(row.is_bot, false);
const owner = chatLogRowFromApi({ id: "m2", snippet: { publishedAt: "2026-11-27T12:00:02Z", displayMessage: "주문서 제출해 주세요" }, authorDetails: { displayName: "나야루루", channelId: "OWN", isChatOwner: true } }, ctx);
assert.equal(owner.is_owner, true); assert.equal(owner.order_like, false, "사장님 글은 강조 안 함");
const bot = chatLogRowFromApi({ id: "m3", snippet: { publishedAt: "2026-11-27T12:00:03Z", displayMessage: "🛒 루루맘님 주문 감사합니다" }, authorDetails: { displayName: "주문Ai", channelId: "BOT" } }, ctx);
assert.equal(bot.is_bot, true); assert.equal(bot.order_like, false);
assert.equal(chatLogRowFromApi({ id: "", snippet: {} }, ctx), null);
assert.equal(chatLogRowFromApi({ id: "x", snippet: { publishedAt: "nope" } }, ctx), null);

// 의심 목록 — 주문 같은 말 했는데 주문서에 같은 닉네임 없음
const msgs = [
  { author_name: "@루루맘-f2h", channel_id: "UC1", message: "509 블랙 M 주세요", published_at: "2026-11-27T12:00:01Z", is_owner: false, is_bot: false, order_like: true },
  { author_name: "@꽃님이", channel_id: "UC2", message: "저요 저요", published_at: "2026-11-27T12:01:00Z", is_owner: false, is_bot: false, order_like: true },
  { author_name: "@꽃님이", channel_id: "UC2", message: "235 브라운 살게요", published_at: "2026-11-27T12:05:00Z", is_owner: false, is_bot: false, order_like: true },
  { author_name: "@수다쟁이", channel_id: "UC3", message: "언니 예뻐요", published_at: "2026-11-27T12:02:00Z", is_owner: false, is_bot: false, order_like: false },
  { author_name: "@채널손님", channel_id: "UC4", message: "MX-101 주세요", published_at: "2026-11-27T12:03:00Z", is_owner: false, is_bot: false, order_like: true },
  { author_name: "@꽃님", channel_id: "UC5", message: "저요", published_at: "2026-11-27T12:04:00Z", is_owner: false, is_bot: false, order_like: true },
];
const sus = findSuspects({ messages: msgs, orderNicks: ["루루맘", "꽃님이네"], orderChannelIds: ["UC4"] });
assert.deepEqual(sus.map((s) => s.author), ["@꽃님이", "@꽃님"], "주문서 있는 루루맘·채널 연결 손님·수다는 빠짐");
assert.equal(sus[0].orderLikeCount, 2);
assert.equal(sus[0].firstAt, "2026-11-27T12:01:00Z");
assert.deepEqual(sus[0].similar, ["꽃님이네"], "비슷한 주문 닉네임은 힌트로");
assert.deepEqual(sus[1].similar, ["꽃님이네"]);

const au = [
  { author: "@루루맘-f2h", count: 5 }, { author: "@루루 맘♡", count: 3 }, { author: "@루루맘마", count: 2 },
  { author: "@루리맘", count: 1 }, { author: "@꽃님이", count: 9 }, { author: "@루", count: 4 },
];
const sim = similarAuthors("루루맘", au);
assert.deepEqual(sim.map((x) => x.author), ["@루루맘-f2h", "@루루 맘♡", "@루루맘마", "@루리맘"], "꼬리표·공백·하트·한 글자 차이");
assert.equal(sim[0].same, true); assert.equal(sim[1].same, true); assert.equal(sim[2].same, false);
assert.deepEqual(similarAuthors("루", au).map((x) => x.author), ["@루"], "한 글자는 꾸밈만 다른 같은 닉네임만");
assert.deepEqual(similarAuthors("꽃님", au).map((x) => x.author), ["@꽃님이"]);
{
  const au2 = [{ author: "@바니upup", count: 5 }, { author: "@바나나우유", count: 3 }, { author: "@업업이", count: 2 }];
  assert.deepEqual(similarAuthors("바니업", au2).map((x) => x.author), ["@바니upup"], "바니업 ↔ 바니upup");
  assert.deepEqual(similarAuthors("바니upup", [{ author: "바니업", count: 1 }]).map((x) => x.author), ["바니업"], "거꾸로도");
  const au3 = [{ author: "@ruby79-g6q", count: 4 }, { author: "Ruby_79", count: 1 }, { author: "ruby80", count: 2 }, { author: "rabbit79", count: 2 }, { author: "루비", count: 1 }];
  assert.deepEqual(similarAuthors("루비79", au3).map((x) => x.author).sort(), ["@ruby79-g6q", "Ruby_79", "루비"].sort(), "루비79 ↔ ruby79 (숫자 다르면 안 붙음)");
  assert.deepEqual(similarAuthors("ruby79", [{ author: "루비79", count: 1 }, { author: "로빈79", count: 1 }]).map((x) => x.author), ["루비79"], "거꾸로·엉뚱한 이름 안 붙음");
  assert.deepEqual(similarAuthors("딸기맘", [{ author: "ttalgimom", count: 1 }, { author: "dalgi", count: 1 }]).map((x) => x.author), ["ttalgimom"], "딸기맘 ↔ ttalgimom");
  const c = similarAuthors("choi_xx", [{ author: "@choida_xx", count: 1 }, { author: "@오로라-r4j", count: 2 }, { author: "@김선경0", count: 1 }]);
  assert.deepEqual(c.map((x) => [x.author, !!x.maybe]), [["@choida_xx", true]], "choi_xx → choida_xx 확인 필요");
  assert.deepEqual(similarAuthors("꿀", [{ author: "@꿀-z8e", count: 2 }, { author: "@꿀벌", count: 1 }]).map((x) => [x.author, x.same]), [["@꿀-z8e", true]], "한 글자 꿀 ↔ @꿀-z8e");
  // [2026-11-29 실측 남녀공용의류 방송] 장바구니·주문서 닉네임 ↔ 채팅
  assert.deepEqual(similarAuthors("앨리스j1m", [{ author: "@앨리스-j1m", count: 12 }]).map((x) => [x.author, x.same]), [["@앨리스-j1m", true]], "꼬리표까지 붙여 쓴 닉네임 = 같음");
  assert.deepEqual(similarAuthors("시로", [{ author: "@시로-2", count: 4 }]).map((x) => x.same), [true], "한 글자 꼬리표 -2");
  assert.deepEqual(similarAuthors("고덕이", [{ author: "@고양이-m5e8w", count: 5 }]).map((x) => [x.same, !!x.maybe]), [[false, true]], "고덕이 ↔ 고양이 = 확인 필요만");
  assert.deepEqual(similarAuthors("힝구리", [{ author: "@힝구-v7i", count: 33 }, { author: "@힝구리1", count: 2 }]).map((x) => x.author), ["@힝구리1", "@힝구-v7i"], "찾는 닉네임을 품은 쪽 먼저");
  assert.equal(similarAuthors("힝구리", [{ author: "@힝구-v7i", count: 33 }])[0].tier, undefined, "정렬용 값은 밖으로 안 나감");
  assert.deepEqual(similarAuthors("보라해쥬", [{ author: "@꾸리꾸리_s", count: 3 }, { author: "@오로라-r4j", count: 1 }]), [], "엉뚱한 닉네임은 안 뜸");
}
// [2026-11-29] 보여 달라는 부탁은 주문 아님 · 주문은 그대로
for (const t of ["바지한번 올려주세요", "뒤에도 보여주세요", "총장 재주세요", "한번 입어봐주세요"]) assert.equal(orderLikeReasons(t).orderLike, false, `주문 아님: ${t}`);
for (const t of ["509 블랙 M 주세요", "MX-101 하나 주세요", "올려주세요 저요"]) assert.equal(orderLikeReasons(t).orderLike, true, `주문: ${t}`);
console.log("test-youtube-chat-log OK");
