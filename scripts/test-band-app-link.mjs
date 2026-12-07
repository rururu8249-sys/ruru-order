// [2026-12-08] 밴드 주소 → 밴드 앱으로 여는 주소(기기·카톡 안 여부별)
import assert from "node:assert/strict";
import { bandAppHref, isBandUrl, RURU_BAND_URL } from "../lib/bandAppLink.ts";
assert.equal(isBandUrl(RURU_BAND_URL), true);
assert.equal(isBandUrl("https://www.youtube.com/x"), false);
assert.equal(isBandUrl("https://evilband.us.example.com"), false);
// 카톡 안(안드로이드·아이폰) → 카카오 밖으로 열기로 https 주소 넘김
for (const dev of ["android", "ios"]) {
  const h = bandAppHref(RURU_BAND_URL, dev, true);
  assert.equal(h, "kakaotalk://web/openExternal?url=" + encodeURIComponent(RURU_BAND_URL));
}
// 안드로이드(카톡 밖) → intent + 밴드 앱 패키지 + 없으면 웹
const a = bandAppHref(RURU_BAND_URL, "android", false);
assert.ok(a.startsWith("intent://band.us/@ruru8249#Intent;scheme=https;package=com.nhn.android.band;"));
assert.ok(a.includes("S.browser_fallback_url=" + encodeURIComponent(RURU_BAND_URL)));
// 아이폰(카톡 밖) → https 그대로(유니버설 링크)
assert.equal(bandAppHref(RURU_BAND_URL, "ios", false), RURU_BAND_URL);
// PC → 기본 링크(새 창)
assert.equal(bandAppHref(RURU_BAND_URL, "pc", false), null);
assert.equal(bandAppHref(RURU_BAND_URL, "pc", true), null);
// 밴드 주소가 아니면 손대지 않음
assert.equal(bandAppHref("https://www.instagram.com/x", "android", false), null);
console.log("✅ 밴드 앱 열기 주소 시험 통과");
