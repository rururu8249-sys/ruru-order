// [2026-12-08] 구독 인증 방식(버튼 답하기 / 캡처 사진) — 설정 읽기 + 서버가 캡처 방식일 때 버튼 응답을 막는지
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSubscribeFreeShip, DEFAULT_SUBSCRIBE_FREE_SHIP } from "../lib/subscribeFreeShip.ts";

assert.equal(DEFAULT_SUBSCRIBE_FREE_SHIP.verifyMethod, "self");
assert.equal(parseSubscribeFreeShip(null).verifyMethod, "self");
assert.equal(parseSubscribeFreeShip(JSON.stringify({ enabled: true })).verifyMethod, "self", "옛 저장값(칸 없음) = 버튼 방식");
assert.equal(parseSubscribeFreeShip(JSON.stringify({ verifyMethod: "capture" })).verifyMethod, "capture");
assert.equal(parseSubscribeFreeShip(JSON.stringify({ verifyMethod: "CAPTURE" })).verifyMethod, "self", "이상한 값 = 버튼 방식");
assert.equal(parseSubscribeFreeShip([{ key: "subscribe_free_ship_v1", value: JSON.stringify({ verifyMethod: "capture", mode: "once" }) }]).verifyMethod, "capture");

const route = readFileSync(new URL("../app/api/subscribe-verify/route.ts", import.meta.url), "utf8");
const selfAt = route.indexOf('body?.mode === "self"');
const guardAt = route.indexOf('config.verifyMethod === "capture"', selfAt);
const insertAt = route.indexOf('from("subscribe_verifications").insert', selfAt);
assert.ok(selfAt > 0 && guardAt > selfAt && guardAt < insertAt, "캡처 방식이면 본인 응답 저장 전에 막아야 함");
assert.ok(route.indexOf("readSubscribeFreeShipConfig(supabase)") < selfAt, "설정은 본인 응답 처리 전에 읽어야 함");

const page = readFileSync(new URL("../app/order/page.tsx", import.meta.url), "utf8");
assert.ok(/subscribeAskVisible = !subscribeCaptureMode &&/.test(page), "캡처 방식이면 질문(제출 막기) 안 보임");
assert.ok(/subscribeCaptureMode && subscribeShouldShow && selectedItemEntries\.length > 0 \? \(\s*<div[^>]*>\s*<SubscribeFreeShipCard/.test(page), "캡처 방식이면 캡처 카드");
console.log("✅ 구독 인증 방식 테스트 통과");
