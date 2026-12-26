// [2026-12-27] 손님 화면 «새해» 테마 — 어느 해 인사를 보여 줄지(한국 시간 기준, 표시 전용).
//   7~12월 = 연말(다음 해를 기다림) / 1~6월 = 연초(올해 인사). 1월 1일 0시(한국)에 저절로 바뀐다.
//   양 그림은 양띠 해(2027·2039…)에만 — 다른 해에 다시 켜도 틀린 띠가 안 나오게.
export type NewYearScene = { phase: "eve" | "new"; year: number; sheep: boolean; message: string };

const KST_MS = 9 * 60 * 60 * 1000;

export function newYearScene(nowMs: number): NewYearScene {
  const kst = new Date(nowMs + KST_MS);
  const eve = kst.getUTCMonth() >= 6;
  const year = kst.getUTCFullYear() + (eve ? 1 : 0);
  return {
    phase: eve ? "eve" : "new",
    year,
    sheep: year % 12 === 2027 % 12,
    message: eve ? `${year - 1}년, 함께해 주셔서 고맙습니다` : "새해 복 많이 받으세요",
  };
}

/** 다음 1월 1일 0시(한국)까지 남은 ms */
export function msToNextNewYear(nowMs: number): number {
  const y = new Date(nowMs + KST_MS).getUTCFullYear() + 1;
  return Date.UTC(y, 0, 1) - KST_MS - nowMs;
}
