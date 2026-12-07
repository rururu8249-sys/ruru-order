// 유튜브 채팅 «화면 주소로 읽기» 검수 — 응답 읽기(순수) + 실제 실행 흐름(가짜 유튜브·가짜 DB)
//   ① 채팅 화면에서 키·버전·이어 읽기 표 ② 글·이모지·슈퍼챗·주인 표시·지운 글·방송 끝 ③ 1분 회차: 사이트 넣기·중복 없음·지운 글 숨김·이어 읽기 저장
//   ④ 유튜브가 막으면 ok:false(→ 예비로) ⑤ 공식 API 로 이미 들어온 같은 글은 또 안 넣음
import assert from "node:assert/strict";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
import { parseLiveChatPage, parseGetLiveChat, runsToText, scrapeWaitMs, emojisFromPage, pickNotTop } from "../lib/youtubeChatScrapeCore.ts";
import { mirrorChatRowFromApi } from "../lib/youtubeChatMirrorCore.ts";

// ① 채팅 화면
const page = `<script>ytcfg.set({"INNERTUBE_API_KEY":"AIzaTEST","INNERTUBE_CLIENT_VERSION":"2.20261201.01.00"});</script>
<script>var ytInitialData = {"contents":{"liveChatRenderer":{"continuations":[{"invalidationContinuationData":{"invalidationId":{"objectSource":1},"timeoutMs":10000,"continuation":"CONT_A"}}],"actions":[]}}};</script>`;
assert.deepEqual(parseLiveChatPage(page), { apiKey: "AIzaTEST", clientVersion: "2.20261201.01.00", continuation: "CONT_A", replay: false, liveContinuation: "", topContinuation: "" });
// 주요 채팅 / 실시간 채팅 고르기(0번 주요, 1번 실시간) 표
const page2 = page.replace('"actions":[]', '"actions":[],"header":{"liveChatHeaderRenderer":{"viewSelector":{"sortFilterSubMenuRenderer":{"subMenuItems":[{"title":"주요 채팅","selected":true,"continuation":{"reloadContinuationData":{"continuation":"TOP_A"}}},{"title":"실시간 채팅","selected":false,"continuation":{"reloadContinuationData":{"continuation":"LIVE_A"}}}]}}}}');
assert.equal(parseLiveChatPage(page2).liveContinuation, "LIVE_A");
assert.equal(parseLiveChatPage(page2).topContinuation, "TOP_A");
// 주요 채팅에 안 든 글 고르기: 8초 지나도 주요에 없으면 고름 · 주요를 6초 넘게 못 읽었으면 안 고름
{
  const pend = new Map([["a", 0], ["b", 0], ["c", 5_000]]);
  const top = new Set(["a"]);
  assert.deepEqual(pickNotTop(pend, top, 9_000, 8_500), ["b"]);
  assert.equal(pend.has("a"), false); assert.equal(pend.has("c"), true, "아직 8초 안 됨");
  const pend2 = new Map([["x", 0]]);
  assert.deepEqual(pickNotTop(pend2, new Set(), 20_000, 1_000), [], "주요 채팅을 못 읽는 중엔 안 고름");
}
assert.equal(parseLiveChatPage(page.replace('"actions"', '"isReplay":true,"actions"')).replay, true);
assert.equal(parseLiveChatPage("<html>로봇이 아닙니다</html>").continuation, "");

// ② 응답
const usec = (iso) => String(Date.parse(iso) * 1000);
const text = (id, name, ch, iso, runs, badges) => ({ addChatItemAction: { item: { liveChatTextMessageRenderer: { id, authorName: { simpleText: name }, authorExternalChannelId: ch, timestampUsec: usec(iso), message: { runs }, authorPhoto: { thumbnails: [] }, ...(badges ? { authorBadges: badges } : {}) } } } });
const resp = (actions, cont = "CONT_NEXT", timeoutMs = 1000) => ({ continuationContents: { liveChatContinuation: { continuations: cont ? [{ timedContinuationData: { timeoutMs, continuation: cont } }] : [], actions } } });

assert.equal(runsToText([{ text: "예뻐요 " }, { emoji: { emojiId: "😍", shortcuts: [":heart_eyes:"] } }, { emoji: { emojiId: "UCx/abc", shortcuts: [":루루하트:"], isCustomEmoji: true } }]), "예뻐요 😍:루루하트:");
const b = parseGetLiveChat(resp([
  text("w1", "@꽃님", "UC2", "2026-12-06T12:00:05Z", [{ text: "509 블랙 M 주세요" }]),
  text("w2", "@나야루루", "UCOWN", "2026-12-06T12:00:06Z", [{ text: "네~ 확인할게요" }], [{ liveChatAuthorBadgeRenderer: { icon: { iconType: "OWNER" } } }]),
  { addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: "w3", authorName: { simpleText: "@부자님" }, authorExternalChannelId: "UC3", timestampUsec: usec("2026-12-06T12:00:07Z"), message: { runs: [{ text: "응원해요" }] }, purchaseAmountText: { simpleText: "₩1,000" }, authorPhoto: { thumbnails: [] } } } } },
  { addChatItemAction: { item: { liveChatMembershipItemRenderer: { id: "w4" } } } },
  { markChatItemAsDeletedAction: { targetItemId: "w0" } },
  { removeChatItemByAuthorAction: { externalChannelId: "UCBAD" } },
  { addLiveChatTickerItemAction: {} },
]));
assert.equal(b.items.length, 3, "글 3개(가입 알림·띠 제외)");
assert.deepEqual(b.items[0], { id: "w1", snippet: { type: "textMessageEvent", publishedAt: "2026-12-06T12:00:05.000Z", displayMessage: "509 블랙 M 주세요" }, authorDetails: { channelId: "UC2", displayName: "@꽃님", isChatOwner: false, isChatModerator: false, profileImageUrl: "" } });
assert.equal(b.items[1].authorDetails.isChatOwner, true);
assert.deepEqual(b.deletedIds, ["w0"]);
assert.deepEqual(b.removedAuthors, ["UCBAD"]);
assert.equal(b.continuation, "CONT_NEXT");
assert.equal(b.ended, false);
// 유튜브 프로필 사진 — 유튜브 그림 서버 주소만, 가장 큰 것
const bp = parseGetLiveChat(resp([{ addChatItemAction: { item: { liveChatTextMessageRenderer: { id: "p1", authorName: { simpleText: "@사진님" }, authorExternalChannelId: "UCp", timestampUsec: usec("2026-12-06T12:00:09Z"), message: { runs: [{ text: "안녕" }] }, authorPhoto: { thumbnails: [{ url: "https://yt4.ggpht.com/s32" }, { url: "https://yt4.ggpht.com/s64" }] } } } } }, { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: "p2", authorName: { simpleText: "@이상" }, authorExternalChannelId: "UCq", timestampUsec: usec("2026-12-06T12:00:09Z"), message: { runs: [{ text: "x" }] }, authorPhoto: { thumbnails: [{ url: "https://evil.example.com/a.png" }] } } } } }]));
assert.equal(bp.items[0].authorDetails.profileImageUrl, "https://yt4.ggpht.com/s64");
assert.equal(bp.items[1].authorDetails.profileImageUrl, "", "다른 서버 주소는 안 씀");
// 유튜브 그림 이모지 → :이름: 글 + 그림 주소 표
const be = parseGetLiveChat(resp([text("w9", "@랑쥐효니", "UC8", "2026-12-06T12:00:09Z", [{ text: "ㅠ" }, { emoji: { emojiId: "UCx/a", shortcuts: [":face-purple-crying:"], isCustomEmoji: true, image: { thumbnails: [{ url: "https://yt3.ggpht.com/small" }, { url: "https://yt3.ggpht.com/big" }] } } }, { emoji: { emojiId: "😍", shortcuts: [":heart_eyes:"], image: { thumbnails: [{ url: "https://x.example.com/no" }] } } }])]));
assert.equal(be.items[0].snippet.displayMessage, "ㅠ:face-purple-crying:😍");
assert.deepEqual(be.emojis, { ":face-purple-crying:": "https://yt3.ggpht.com/big" }, "기본 이모지·이상한 주소는 표에 안 넣음");
// 채팅 화면의 이모지 고르기 목록 전체를 미리 — 유튜브 그림만, 문자열 안 괄호·따옴표 무시
const pageEmoji = '<script>var x = {"emojis":[{"emojiId":"UCkszU/a","shortcuts":[":face-purple-crying:"],"searchTerms":["cry {sad}"],"image":{"thumbnails":[{"url":"https://yt3.ggpht.com/a=w24"},{"url":"https://yt3.ggpht.com/a=w48"}]},"isCustomEmoji":true},{"emojiId":"😀","shortcuts":[":grinning:"],"image":{"thumbnails":[{"url":"https://www.youtube.com/s/x.svg"}]}},{"emojiId":"UCkszU/b","shortcuts":[":hand-pink-waving:"],"image":{"thumbnails":[{"url":"https://yt3.ggpht.com/b\\u003dw48"}]},"isCustomEmoji":true}]};</script>';
assert.deepEqual(emojisFromPage(pageEmoji), { ":face-purple-crying:": "https://yt3.ggpht.com/a=w48", ":hand-pink-waving:": "https://yt3.ggpht.com/b=w48" });
assert.deepEqual(emojisFromPage("<html>없음</html>"), {});
assert.equal(parseGetLiveChat(resp([], "")).ended, true, "이어 읽기 표 없으면 방송 끝");
assert.equal(parseGetLiveChat({}).ended, true);
assert.equal(parseGetLiveChat(null).ended, true);
assert.equal(scrapeWaitMs(10000), 2000); assert.equal(scrapeWaitMs(300), 1000); assert.equal(scrapeWaitMs(0), 1500); assert.equal(scrapeWaitMs(NaN), 1500);
// 사이트 글 모양 — 주인은 왕관, 이름에 @
const since = Date.parse("2026-12-06T12:00:00Z");
assert.deepEqual(mirrorChatRowFromApi(b.items[1], { botChannelId: "", sinceMs: since }), { ref: "yt:w2", kakaoId: "yt:UCOWN", nickname: "@나야루루", body: "네~ 확인할게요", badge: "crown" });

// ③~⑤ 실제 실행 흐름 — 가짜 DB(live_chat_messages 만 진짜처럼)
const settings = new Map();
const chat = []; // live_chat_messages
const chatLog = [];
let nextId = 1;
function builder(table) {
  const f = { eq: [], in: [], is: [], gte: [] };
  let op = "select", payload = null;
  const rows = () => (table === "live_chat_messages" ? chat : []).filter((r) =>
    f.eq.every(([k, v]) => r[k] === v) && f.in.every(([k, vs]) => vs.includes(r[k])) && f.is.every(([k, v]) => (r[k] ?? null) === v) && f.gte.every(([k, v]) => String(r[k]) >= String(v)));
  const q = {
    select() { return q; }, eq(k, v) { f.eq.push([k, v]); return q; }, neq() { return q; }, in(k, v) { f.in.push([k, v]); return q; }, is(k, v) { f.is.push([k, v]); return q; },
    gte(k, v) { f.gte.push([k, v]); return q; }, lte() { return q; }, order() { return q; }, limit() { return q; }, like() { return q; },
    async maybeSingle() {
      if (table === "broadcasts") return { data: { id: "bc-1", youtube_live_url: "https://youtube.com/live/VID1", started_at: "2026-12-06T11:00:00Z" } };
      return { data: null };
    },
    update(v) { op = "update"; payload = v; return q; },
    async upsert(rs) { if (table === "youtube_chat_log") for (const r of rs) if (!chatLog.some((x) => x.message_id === r.message_id)) chatLog.push(r); return { error: null }; },
    async insert(rs) { for (const r of rs) chat.push({ id: nextId++, created_at: new Date().toISOString(), hidden_at: null, ...r }); return { error: null }; },
    then(res) {
      if (op === "update") { const hit = rows(); for (const r of hit) Object.assign(r, payload); return res({ data: hit.map((r) => ({ id: r.id })), error: null }); }
      return res({ data: rows(), error: null });
    },
  };
  return q;
}
const sb = { from: (t) => builder(t) };
let ytMode = "ok";
const calls = [];
let poll = 0;
const T = (s) => new Date(Date.now() + s * 1000).toISOString();
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  calls.push(u);
  if (u.includes("/live_chat?")) {
    if (ytMode === "blocked") return { ok: true, status: 200, text: async () => "<html>unusual traffic … not a robot</html>" };
    return { ok: true, status: 200, text: async () => page };
  }
  if (u.includes("get_live_chat")) {
    if (ytMode === "403") return { ok: false, status: 403, json: async () => ({}) };
    const body = JSON.parse(init.body);
    assert.equal(body.context.client.clientVersion, "2.20261201.01.00");
    poll += 1;
    const acts = poll === 1 ? [text("w10", "@꽃님", "UC2", T(-2), [{ text: "사이즈 있나요" }]), text("w11", "@루루맘", "UC5", T(-1), [{ text: "주문했어요" }])]
      : poll === 2 ? [text("w10", "@꽃님", "UC2", T(-3), [{ text: "사이즈 있나요" }]) /* 같은 글 또 옴 */, { markChatItemAsDeletedAction: { targetItemId: "w11" } }]
      : poll === 3 ? [text("Cw9dup", "@별님", "UC9", T(-1), [{ text: "방금 api로 온 글" }])]
      : [];
    return { ok: true, status: 200, json: async () => resp(acts, "CONT_" + (poll + 1), 1000) };
  }
  throw new Error("예상 못한 주소 " + u);
};
const load = createUiLoader({
  "@/lib/youtube": {
    getServiceClient: () => sb,
    readSetting: async (_s, k) => settings.get(k) || "",
    writeSetting: async (_s, k, v) => { settings.set(k, v); },
    extractVideoId: (u) => (String(u).includes("VID1") ? "VID1" : ""),
    readTestRefreshToken: async () => ({ token: "", updatedAt: "" }), getTestAccessToken: async () => "", getYoutubeTestClientId: () => "",
  },
});
const { runYoutubeChatScrape } = load("lib/youtubeChatScrape.ts");

// 공식 API 로 이미 들어온 «같은 사람·같은 글»(번호만 다름) — ⑤ 안 넣어야 함
chat.push({ id: nextId++, broadcast_id: "bc-1", kakao_id: "yt:UC9", body: "방금 api로 온 글", bot_ref: "yt:LCC.api-original", created_at: new Date().toISOString(), hidden_at: null });
const origFetch = globalThis.fetch;

const r = await runYoutubeChatScrape(9_000);
assert.equal(r.ok, true, JSON.stringify(r));
const site = chat.filter((m) => String(m.bot_ref).startsWith("yt:w"));
assert.deepEqual(site.map((m) => [m.nickname, m.body]), [["@꽃님", "사이즈 있나요"], ["@루루맘", "주문했어요"]], "새 글 2개만, 같은 글은 한 번만");
assert.ok(chat.find((m) => m.bot_ref === "yt:w11").hidden_at, "유튜브에서 지운 글은 사이트에서도 숨김");
assert.equal(chat.filter((m) => m.kakao_id === "yt:UC9").length, 1, "다른 방식으로 이미 들어온 같은 글은 또 안 넣음");
const state = JSON.parse(settings.get("yt_scrape_state"));
assert.equal(state.videoId, "VID1"); assert.match(state.continuation, /^CONT_\d+$/); assert.notEqual(state.continuation, "CONT_A");
assert.ok(Number(settings.get("yt_mirror_alive_ms")) > 0, "1분 기록기(A)가 쉬도록 살아 있음 표시");
assert.equal(settings.get("yt_scrape_lock_until"), "0");
assert.ok(chatLog.length >= 2, "채팅 기록에도 저장");
const last = JSON.parse(settings.get("yt_scrape_last"));
assert.equal(last.ok, true); assert.ok(last.lagMs != null && last.lagMs < 10_000);

// 다음 회차는 채팅 화면을 다시 안 열고 이어 읽음
const pageCalls = calls.filter((u) => u.includes("/live_chat?")).length;
await runYoutubeChatScrape(4_000);
assert.equal(calls.filter((u) => u.includes("/live_chat?")).length, pageCalls, "이어 읽기 표로 바로 이어 감");

// ④ 막힘: 읽기 403 → 이어 읽기 표 지우고 ok:false, 다음 회차는 화면부터(그것도 막히면 이유 남김)
ytMode = "403";
const r403 = await runYoutubeChatScrape(4_000);
assert.equal(r403.ok, false);
assert.equal(JSON.parse(settings.get("yt_scrape_state")).continuation, "");
ytMode = "blocked";
const rb = await runYoutubeChatScrape(4_000);
assert.equal(rb.ok, false); assert.match(rb.reason, /막음/);
assert.match(JSON.parse(settings.get("yt_scrape_last")).reason, /막음/);
assert.equal(settings.get("yt_scrape_lock_until"), "0");
void origFetch;
console.log("yt-chat-scrape OK");
