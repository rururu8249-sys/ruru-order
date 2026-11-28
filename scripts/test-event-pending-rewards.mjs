// [2026-11-29] 이벤트 포인트 지급 대기 — 목록 고르기·금액 읽기
import assert from "node:assert/strict";
import { pickPendingWinners, pointAmountFromNote } from "../lib/eventPendingRewards.ts";

assert.equal(pointAmountFromNote("포인트 1,000P"), 1000);
assert.equal(pointAmountFromNote("룰렛 당첨 · 포인트 3,000 P"), 3000);
assert.equal(pointAmountFromNote("이벤트 당첨"), 0);
assert.equal(pointAmountFromNote(""), 0);

const now = Date.parse("2026-11-29T00:00:00Z");
const base = { event_id: "e", nickname: "a", winner_at: "2026-11-28T10:00:00Z", is_reward_done: false, is_test: false, winner_note: "포인트 1,000P" };
const list = pickPendingWinners([
  { ...base, id: "ok" },
  { ...base, id: "done", is_reward_done: true },
  { ...base, id: "test", is_test: true },
  { ...base, id: "gift", custom_gift_name: "양말" },
  { ...base, id: "nopoint", winner_note: "이벤트 당첨" },
  { ...base, id: "old", winner_at: "2026-09-01T00:00:00Z" },
], now);
assert.deepEqual(list.map((w) => w.id), ["ok", "nopoint"]);
console.log("event pending rewards tests passed");
