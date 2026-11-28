// node --experimental-strip-types scripts/test-live-widget-hotspot.mjs
import assert from "node:assert/strict";
import { normalizeWidgetHotspot, widgetHotspotValue, hotspotOpensList, WIDGET_HOTSPOT_DRAFT } from "../lib/liveWidgetHotspot.ts";
assert.deepEqual(normalizeWidgetHotspot({ x: 0.7, y: 0.2, w: 0.2, h: 0.2 }), { x: 0.7, y: 0.2, w: 0.2, h: 0.2 }, "정상값");
assert.deepEqual(normalizeWidgetHotspot('{"x":0.7,"y":0.2,"w":0.2,"h":0.2}'), { x: 0.7, y: 0.2, w: 0.2, h: 0.2 }, "저장 글자");
assert.equal(normalizeWidgetHotspot(""), null, "빈값 = 누름 칸 없음");
assert.equal(normalizeWidgetHotspot("abc"), null, "깨진 값");
assert.equal(normalizeWidgetHotspot({ x: "a", y: 0, w: 0.2, h: 0.2 }), null, "숫자 아님");
assert.deepEqual(normalizeWidgetHotspot({ x: 0.95, y: 0.95, w: 0.2, h: 0.2 }), { x: 0.8, y: 0.8, w: 0.2, h: 0.2 }, "밖으로 나간 것 안으로");
assert.deepEqual(normalizeWidgetHotspot({ x: 0.5, y: 0.5, w: 0.001, h: 3 }), { x: 0.5, y: 0, w: 0.06, h: 1 }, "크기 최소·최대");
assert.equal(widgetHotspotValue(null), "", "지우기");
assert.deepEqual(JSON.parse(widgetHotspotValue(WIDGET_HOTSPOT_DRAFT)), WIDGET_HOTSPOT_DRAFT, "저장 왕복");
assert.equal(hotspotOpensList(false, 10_000, 12_000), false, "바뀐 지 2초 — 바로 열기");
assert.equal(hotspotOpensList(false, 10_000, 10_800), true, "막 바뀜 — 목록");
assert.equal(hotspotOpensList(true, 0, 99_999), true, "품절 — 목록");
console.log("live-widget-hotspot 12 통과");
