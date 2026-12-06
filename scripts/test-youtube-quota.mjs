// 유튜브 점수 셈 + 막혔을 때 A 20초 예비 검수
import assert from "node:assert/strict";
import { createUiLoader } from "./admin-ui-test-loader.mjs";
import { ytMethodOf, ytUnitCost, ytUnitsFromUsage, fallbackIntervalMs } from "../lib/youtubeQuotaCore.ts";

const urls = [
  ["https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=X", "GET", "videos.list", 1],
  ["https://www.googleapis.com/youtube/v3/liveChat/messages?part=snippet", "POST", "liveChatMessages.insert", 20],
  ["https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=a", "GET", "liveChatMessages.list", 5],
  ["https://youtube.googleapis.com/youtube/v3/liveChat/messages/stream?liveChatId=a", "GET", "liveChatMessages.streamList", 5],
  ["https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet&id=X", "GET", "liveBroadcasts.list", 1],
  ["https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", "GET", "channels.list", 1],
  ["https://www.googleapis.com/youtube/v3/search?q=a", "GET", "search.list", 100],
];
const load0 = createUiLoader({});
const { ytMethodOfLocal } = load0("lib/youtube.ts");
for (const [u, m, want, cost] of urls) {
  assert.equal(ytMethodOf(u, m), want, u);
  assert.equal(ytMethodOfLocal(u, m), want, "lib/youtube.ts 안의 같은 규칙: " + u);
  assert.equal(ytUnitCost("a:" + want), cost);
}
// 오늘 점수: a: 줄만(B 의 test:·옛 줄 제외)
assert.equal(ytUnitsFromUsage([
  { method: "a:videos.list", calls: 300 }, { method: "a:liveChatMessages.list", calls: 60 }, { method: "a:liveChatMessages.insert", calls: 100 },
  { method: "test:liveChatMessages.list", calls: 99 }, { method: "liveChatMessages.insert", calls: 50 },
]), 300 + 300 + 2000);
// 간격: 8,500 전 20초 · 9,500 전 60초 · 그 뒤 멈춤
assert.equal(fallbackIntervalMs(0), 20_000); assert.equal(fallbackIntervalMs(8_499), 20_000);
assert.equal(fallbackIntervalMs(8_500), 60_000); assert.equal(fallbackIntervalMs(9_499), 60_000);
assert.equal(fallbackIntervalMs(9_500), 0);
// 9/27급 5시간 방송 계산: 20초 읽기 900/시간 × 5 = 4,500 + 1분 기록기 videos 300 + 주문 알림 199×20 = 3,980 → 8,780 (10,000 안)
assert.ok(900 * 5 + 300 + 199 * 20 < 10_000);

// 막혔을 때 A 예비 실행 흐름
const settings = new Map();
const usage = []; // {day, method, calls}
const chat = [];
let nextId = 1;
function builder(table) {
  const f = []; let op = "select", payload = null, like = null;
  const rows = () => (table === "youtube_api_usage" ? usage : table === "live_chat_messages" ? chat : []).filter((r) => f.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)) && (!like || String(r.method).startsWith(like)));
  const q = {
    select() { return q; }, eq(k, v) { f.push([k, v]); return q; }, neq() { return q; }, in(k, v) { f.push([k, v]); return q; }, is() { return q; }, gte() { return q; }, order() { return q; }, limit() { return q; },
    like(_k, p) { like = p.replace(/%$/, ""); return q; },
    async maybeSingle() {
      if (table === "broadcasts") return { data: { id: "bc-1", youtube_live_url: "https://youtube.com/live/VID1" } };
      return { data: rows()[0] || null };
    },
    update(v) { op = "update"; payload = v; return q; },
    async insert(rs) { const arr = Array.isArray(rs) ? rs : [rs]; for (const r of arr) (table === "youtube_api_usage" ? usage : chat).push({ id: nextId++, created_at: new Date().toISOString(), ...r }); return { error: null }; },
    async upsert() { return { error: null }; },
    then(res) { if (op === "update") { for (const r of rows()) Object.assign(r, payload); return res({ data: [], error: null }); } return res({ data: rows(), error: null }); },
  };
  return q;
}
const sb = { from: (t) => builder(t) };
let polls = 0;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes("/liveChat/messages")) {
    polls += 1;
    return { ok: true, status: 200, json: async () => ({ nextPageToken: "P" + polls, pollingIntervalMillis: 3000, items: polls === 1 ? [{ id: "LCC.a1", snippet: { type: "textMessageEvent", publishedAt: new Date().toISOString(), displayMessage: "이거 주세요" }, authorDetails: { channelId: "UC7", displayName: "@손님7" } }] : [] }) };
  }
  throw new Error("예상 못한 주소 " + u);
};
const load = createUiLoader({
  "@/lib/youtube": {
    getServiceClient: () => sb,
    readSetting: async (_s, k) => settings.get(k) || "",
    writeSetting: async (_s, k, v) => { settings.set(k, v); },
    extractVideoId: (u) => (String(u).includes("VID1") ? "VID1" : ""),
    readRefreshToken: async () => "RT", getAccessToken: async () => "AT",
    resolveVideoLiveChatId: async () => "LC1",
    readTestRefreshToken: async () => ({ token: "", updatedAt: "" }), getTestAccessToken: async () => "", getYoutubeTestClientId: () => "",
  },
});
const { runYoutubeChatFallbackA } = load("lib/youtubeChatFallbackA.ts");
const r = await runYoutubeChatFallbackA(50_000 /* 20초 간격이면 2~3번 */);
assert.equal(r.ok, true, JSON.stringify(r));
assert.equal(r.intervalMs, 20_000);
assert.ok(r.polls >= 2 && r.polls <= 3, "20초 간격: " + r.polls);
assert.deepEqual(chat.filter((m) => m.bot_ref === "yt:LCC.a1").map((m) => m.nickname), ["@손님7"], "사이트 채팅에 들어감");
assert.ok(Number(settings.get("yt_mirror_alive_ms")) > 0, "1분 기록기는 쉼");
assert.equal(usage.find((u) => u.method === "a:liveChatMessages.list").calls, r.polls, "부른 만큼 셈");
// 점수가 9,500 넘으면 안 읽음
usage.push({ id: nextId++, day: new Date(Date.now() - 8 * 3600_000).toISOString().slice(0, 10), method: "a:liveChatMessages.insert", calls: 480 });
const before = polls;
const r2 = await runYoutubeChatFallbackA(50_000);
assert.equal(r2.ok, false); assert.equal(polls, before, "멈춤 — 주문 알림 몫 남김");
console.log("youtube-quota OK");
