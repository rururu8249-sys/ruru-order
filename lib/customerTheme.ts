// [2026-11-26 전면 리뉴얼 VER 3] 손님 화면 색 테마 — 관리자 설정 › 주문서 표시 «손님 화면 테마».
//   settings customer_theme 한 칸: "basic"(따뜻한 흰+초록, 기본) / "winter"(겨울·크리스마스) / "newyear"(새해 — 2026-12-27 추가, 크리스마스는 그대로 두고 골라 켬).
//   색·장식만 바꾼다 — 담기·금액·주문 제출 무관. 브라우저에서 ?preview=tb·tc·td·notheme 를 직접 고른 경우 그 고른 값이 우선.
export const CUSTOMER_THEME_KEY = "customer_theme";
export type CustomerTheme = "basic" | "winter" | "newyear";
export type CustomerThemeAttr = "" | "b" | "winter" | "newyear";

export function parseCustomerTheme(value: unknown): CustomerTheme {
  const v = String(value ?? "").trim();
  return v === "winter" || v === "newyear" ? v : "basic";
}

/** 화면에 붙일 data-ruru-theme 값. explicit = 이 브라우저가 ?preview= 로 직접 고른 적 있음. */
export function resolveCustomerThemeAttr(setting: CustomerTheme, explicit: boolean, previewTb: boolean, previewTc: boolean, previewTd = false): CustomerThemeAttr {
  if (explicit) return previewTd ? "newyear" : previewTc ? "winter" : previewTb ? "b" : "";
  return setting === "basic" ? "b" : setting;
}
