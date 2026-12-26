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
    message: eve ? "올해도 함께해 주셔서 고맙습니다" : "새해 복 많이 받으세요",
  };
}

/** 다음 1월 1일 0시(한국)까지 남은 ms */
export function msToNextNewYear(nowMs: number): number {
  const y = new Date(nowMs + KST_MS).getUTCFullYear() + 1;
  return Date.UTC(y, 0, 1) - KST_MS - nowMs;
}

/** 새해까지 남은 만큼(mark). calm = 평소 / count = 0시 전 10초 / first = 0시부터 30초(불꽃·첫 해) */
export type NewYearLiveMoment = { kind: "calm" | "count" | "first"; mark: string };

const FIRST_MS = 30 * 1000;

/** 이번 1월 1일 0시(한국)가 지난 뒤 흐른 ms */
function msSinceNewYear(nowMs: number): number {
  return nowMs - (Date.UTC(new Date(nowMs + KST_MS).getUTCFullYear(), 0, 1) - KST_MS);
}

export function newYearLiveMoment(nowMs: number): NewYearLiveMoment {
  const { phase } = newYearScene(nowMs);
  const since = msSinceNewYear(nowMs);
  if (since < FIRST_MS) return { kind: "first", mark: "" };
  if (phase === "new") return { kind: "calm", mark: "" };
  const left = msToNextNewYear(nowMs);
  if (left <= 10 * 1000) return { kind: "count", mark: String(Math.max(1, Math.ceil(left / 1000))) };
  const min = Math.ceil(left / 60000);
  const DAY = 24 * 60;
  // 31일 하루는 시간·분으로, 그 전엔 달력 날짜 차이(27일 → D-5)
  const amount = min <= 60 ? `${min}분` : min <= DAY ? `${Math.ceil(min / 60)}시간` : `D-${Math.ceil(min / DAY)}`;
  return { kind: "calm", mark: amount };
}

/** 무엇까지 남았는지 한 줄로 — 「2027년 새해까지 D-5」 / 새해엔 인사 */
export function newYearCountdownText(nowMs: number): string {
  const { phase, year } = newYearScene(nowMs);
  if (phase === "new") return `${year}년 새해 복 많이 받으세요`;
  const { kind, mark } = newYearLiveMoment(nowMs);
  return `${year}년 새해까지 ${mark}${kind === "count" ? "초" : ""}`;
}

/** 다음에 다시 볼 때까지 기다릴 ms — 0시 앞뒤만 촘촘히, 평소엔 1분에 한 번 */
export function newYearLiveWaitMs(nowMs: number): number {
  const left = msToNextNewYear(nowMs);
  if (left <= 10 * 1000) return (left % 1000) + 20;
  if (msSinceNewYear(nowMs) < FIRST_MS) return FIRST_MS - msSinceNewYear(nowMs) + 20;
  const toQuiet = ((40000 - (nowMs % 60000)) + 60000) % 60000 || 60000;
  return Math.max(20, Math.min(toQuiet, left - 10 * 1000));
}
