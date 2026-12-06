// 유튜브 채팅 → 사이트 채팅(밀어주기) 순수 계산 검수 — 흘러오는 JSON 자르기·한도 단계·글 거르기
import assert from "node:assert/strict";
import { extractJsonObjects, mirrorModeFor, mirrorUnitsFromUsage, mirrorChatRowFromApi, pacificDayKey } from "../lib/youtubeChatMirrorCore.ts";

// ① 흘러오는 배열을 아무 데서나 잘라 넣어도 객체가 정확히 나와야 함(문자열 안 { } " \ 포함)
const responses = [
  { nextPageToken: "A1", items: [{ id: "m1", snippet: { type: "textMessageEvent", publishedAt: "2026-12-05T12:00:01Z", displayMessage: "안녕하세요 {중괄호} \"따옴표\" \\ 역슬래시" }, authorDetails: { channelId: "UC1", displayName: "@손님1" } }] },
  { nextPageToken: "A2", items: [] },
  { nextPageToken: "A3", items: [{ id: "m2", snippet: { type: "textMessageEvent", publishedAt: "2026-12-05T12:00:05Z", displayMessage: "]},{[ 장난 글자" }, authorDetails: { channelId: "UC2", displayName: "손님2" } }] },
];
const body = "[" + responses.map((r) => JSON.stringify(r)).join("\n,") + "]";
for (let trial = 0; trial < 300; trial += 1) {
  // 무작위 위치로 쪼개기
  const cuts = new Set();
  const n = 1 + (trial % 12);
  for (let k = 0; k < n; k += 1) cuts.add(Math.floor(Math.random() * body.length));
  const pts = [0, ...Array.from(cuts).sort((a, b) => a - b), body.length];
  let buf = ""; const got = [];
  for (let i = 0; i + 1 < pts.length; i += 1) {
    buf += body.slice(pts[i], pts[i + 1]);
    const { objects, rest } = extractJsonObjects(buf);
    buf = rest;
    for (const o of objects) got.push(JSON.parse(o));
  }
  assert.deepEqual(got, responses, `trial ${trial}`);
  assert.equal(buf.trim(), "", "끝나면 남는 글자 없음(] 만 버려짐)");
}
// 반쪽 객체는 기다림
{ const { objects, rest } = extractJsonObjects('[{"a":1},{"b":"x}'); assert.deepEqual(objects, ['{"a":1}']); assert.equal(rest, '{"b":"x}'); }

// ② 한도 단계 — 9,000 전 밀어주기, 9,000~9,999 20초 묻기, 10,000부터 멈춤
assert.equal(mirrorModeFor(0), "stream");
assert.equal(mirrorModeFor(8999), "stream");
assert.equal(mirrorModeFor(9000), "poll");
assert.equal(mirrorModeFor(9999), "poll");
assert.equal(mirrorModeFor(10000), "stop");
assert.equal(mirrorModeFor(NaN), "stream");

// ③ 오늘 쓴 점수 — test: 줄만, 채팅 5점·영상 1점, 기존 A 줄은 안 셈
assert.equal(mirrorUnitsFromUsage([
  { method: "test:liveChatMessages.streamList", calls: 100 },
  { method: "test:liveChatMessages.list", calls: 10 },
  { method: "test:videos.list", calls: 3 },
  { method: "liveChatMessages.insert", calls: 50 },
  { method: "liveChatMessages.list", calls: 99 },
]), 100 * 5 + 10 * 5 + 3);

// 실제 방송 계산: 밀어주기 10초마다 다시 붙음 → 1시간 360번 × 5 = 1,800 → 5시간 = 9,000(여기서 20초 묻기로 늦춤)
assert.equal(mirrorModeFor(360 * 5 * 5), "poll");
assert.equal(mirrorModeFor(360 * 5 * 4), "stream");

// ④ 글 거르기
const base = { id: "x1", snippet: { type: "textMessageEvent", publishedAt: "2026-12-05T12:00:10Z", displayMessage: "사이즈 있나요" }, authorDetails: { channelId: "UCa", displayName: "@손님" } };
const since = Date.parse("2026-12-05T12:00:00Z");
assert.deepEqual(mirrorChatRowFromApi(base, { botChannelId: "BOT", sinceMs: since }), { ref: "yt:x1", kakaoId: "yt:UCa", nickname: "@손님", body: "사이즈 있나요", badge: null });
assert.equal(mirrorChatRowFromApi({ ...base, authorDetails: { channelId: "BOT", displayName: "루루봇" } }, { botChannelId: "BOT", sinceMs: since }), null, "우리 봇 글 빼기");
assert.equal(mirrorChatRowFromApi({ ...base, snippet: { ...base.snippet, displayMessage: "🛒 OO님 주문 감사합니다" } }, { botChannelId: "", sinceMs: since }), null, "주문 알림 문구 빼기");
assert.equal(mirrorChatRowFromApi({ ...base, snippet: { ...base.snippet, publishedAt: "2026-12-05T11:59:00Z" } }, { botChannelId: "", sinceMs: since }), null, "기준 시각 전 글 빼기");
assert.equal(mirrorChatRowFromApi({ ...base, snippet: { ...base.snippet, type: "superChatEvent" } }, { botChannelId: "", sinceMs: since }), null, "글 아닌 이벤트 빼기");
assert.equal(mirrorChatRowFromApi({ ...base, snippet: { ...base.snippet, displayMessage: "   " } }, { botChannelId: "", sinceMs: since }), null, "빈 글 빼기");
assert.equal(mirrorChatRowFromApi({ ...base, authorDetails: { channelId: "UCa", displayName: "손님이름" } }, { botChannelId: "", sinceMs: since }).nickname, "@손님이름", "@ 붙이기");
assert.equal(mirrorChatRowFromApi({ ...base, snippet: { ...base.snippet, displayMessage: "가".repeat(500) } }, { botChannelId: "", sinceMs: since }).body.length, 200, "200자까지");

// ⑤ 유튜브 하루(태평양 자정 = 한국 오후 5시) — 12/5 16:59 KST 는 12/4, 17:00 KST 는 12/5
assert.equal(pacificDayKey(Date.parse("2026-12-05T07:59:00Z")), "2026-12-04");
assert.equal(pacificDayKey(Date.parse("2026-12-05T08:00:00Z")), "2026-12-05");

console.log("yt-chat-mirror OK");
