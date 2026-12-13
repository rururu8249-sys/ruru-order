// 자동입금확인 «추가» 매칭 키 — 닉네임의 한글 부분만.
// 예) "구르미oo-oo" → "구르미", "루비79" → "루비".
// 손님이 입금자명을 한글 이름만 쓰는 경우(구르미)를 잡기 위함.
// - 한글이 2글자 이상일 때만, 원래 닉네임에 한글 말고 다른 글자가 섞여 있을 때만 돌려줌
//   (순수 한글 닉네임은 원래 키와 같으니 빈 값).
// - 이 키로 같은 금액 주문이 2건 이상이거나, 한 주문/입금에 후보가 2개 이상이면
//   기존 1:1 규칙에서 자동처리 제외 → 입금매칭 «추천»으로 남음.
export function koreanOnlyMatchName(value: unknown): string {
  const raw = String(value ?? "").trim().replace(/^@+/, "");
  if (!raw) return "";
  const korean = raw.replace(/[^가-힣]/g, "");
  if (korean.length < 2) return "";
  const compactRaw = raw.replace(/[\s\-_.·・]/g, "").toLowerCase();
  if (korean === compactRaw) return "";
  return korean;
}
