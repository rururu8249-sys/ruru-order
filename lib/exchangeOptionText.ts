// [2026-12-14 사장님 「교환 내용 칸 메모장처럼 줄바꿈」] 교환 «바꿀 상품»(refund_ledger.exchange_option)은 여러 줄로 적을 수 있다.
//   첫 줄 = 무엇에서 무엇으로(송장·물건챙기기·목록 칩에 쓰는 줄), 둘째 줄부터 = 메모(목록·처리창에만).
//   예전 한 줄 기록은 그대로 첫 줄로 읽힌다.
const s = (v: unknown) => String(v ?? "").replace(/\r\n?/g, "\n");
export function exchangeMain(v: unknown): string {
  return s(v).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
}
export function exchangeNote(v: unknown): string {
  const lines = s(v).split("\n");
  const first = lines.findIndex((l) => l.trim());
  if (first < 0) return "";
  return lines.slice(first + 1).map((l) => l.trimEnd()).join("\n").trim();
}
