// lib/bandAppLink.ts
// [2026-12-08 사장님 06:09 「인앱 말고 밴드 어플 자체로 실행되게」] 네이버 밴드 주소를 누르면 폰의 밴드 앱이 열리게 하는 규칙 한 곳.
//   · 카톡 안 브라우저: 카톡이 페이지가 앱을 직접 여는 걸 막음 → 카카오 「밖으로 열기」로 폰에 https 주소를 넘김
//     → 폰이 밴드 앱으로 연다(안드로이드 앱 링크·아이폰 유니버설 링크, 앱이 없으면 기본 브라우저). 유튜브와 같은 방식(11/26).
//   · 안드로이드(카톡 밖): intent 로 밴드 앱(com.nhn.android.band), 없으면 인터넷 주소.
//   · 아이폰(카톡 밖): https 주소 그대로 이동 = 유니버설 링크로 밴드 앱(없으면 웹).
//   · PC: 새 창.
// 표시·이동 전용. 돈/주문/입금/배송 로직 무관.
import { detectYoutubeDevice, isKakaoInAppBrowser, kakaoOpenExternalUrl, type YoutubeDevice } from "./youtubeChannelLink";

export const RURU_BAND_URL = "https://band.us/@ruru8249";

export function isBandUrl(url: string): boolean {
  try {
    return /(^|\.)band\.us$/i.test(new URL(url.trim()).hostname);
  } catch {
    return false;
  }
}

/** 기기·브라우저에 맞는 «밴드 앱으로 열기» 주소. null 이면 기본 링크 동작(PC 새 창 등) */
export function bandAppHref(url: string, device: YoutubeDevice, inKakao: boolean): string | null {
  const u = url.trim();
  if (!u || !isBandUrl(u) || device === "pc") return null;
  if (inKakao) return kakaoOpenExternalUrl(u);
  if (device === "android") {
    const rest = u.replace(/^https?:\/\//, "");
    return `intent://${rest}#Intent;scheme=https;package=com.nhn.android.band;S.browser_fallback_url=${encodeURIComponent(u)};end`;
  }
  return u; // 아이폰 — 유니버설 링크
}

/** 밴드 앱 열기(버튼 onClick 용). PC 면 새 창. */
export function openBandApp(url: string = RURU_BAND_URL): void {
  if (typeof window === "undefined") return;
  const ua = navigator.userAgent || "";
  const device = detectYoutubeDevice(ua, navigator.maxTouchPoints || 0);
  const href = bandAppHref(url, device, isKakaoInAppBrowser(ua));
  if (!href) {
    window.open(url, "_blank", "noopener");
    return;
  }
  window.location.href = href;
}

/** <a href={밴드 주소}> 의 onClick — 폰이면 기본 이동을 막고 밴드 앱으로. PC 는 그대로(새 창). */
export function onBandLinkClick(e: { preventDefault: () => void }, url: string = RURU_BAND_URL): void {
  try {
    if (typeof window === "undefined") return;
    const ua = navigator.userAgent || "";
    const device = detectYoutubeDevice(ua, navigator.maxTouchPoints || 0);
    const href = bandAppHref(url, device, isKakaoInAppBrowser(ua));
    if (!href) return;
    e.preventDefault();
    window.location.href = href;
  } catch { /* 기본 링크 동작 유지 */ }
}
