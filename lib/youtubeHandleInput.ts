// lib/youtubeHandleInput.ts
// [2026-11-29 사장님 04:25·04:28] 닉네임(유튜브 핸들명) 입력 칸 앞 «@» 는 화면 표시만.
//   저장값엔 @ 를 넣지 않는다 — youtube_nickname 은 입금자명 자동 매칭에도 쓰는 값이라(돈 키),
//   손님이 @까지 쳐도 맨 앞 @ 만 떼고 넘긴다. 가운데 글자·이미 저장된 값은 건드리지 않는다.

/** 입력값 맨 앞의 @(전각 ＠ 포함)와 그 앞 공백만 뗀다. */
export function stripLeadingAt(value: string): string {
  return String(value ?? "").replace(/^\s*[@＠]+/, "");
}

/** 안내 그림에 쓰는 «지어낸» 예시 핸들(실제 손님 아님). 이걸 그대로 쓰면 막는다. */
export const EXAMPLE_HANDLES = ["루루팬-x1y", "행복한하루-7k2", "봄날의꽃"] as const;

const norm = (v: string) => stripLeadingAt(v).trim().toLowerCase().replace(/[\s\-_.]/g, "");

/** 손님이 예시 핸들을 그대로 따라 썼는지. */
export function isExampleHandle(value: string): boolean {
  const n = norm(value);
  if (!n) return false;
  return EXAMPLE_HANDLES.some((h) => norm(h) === n);
}

export const EXAMPLE_HANDLE_MESSAGE = "그건 예시 닉네임이에요. 방송 채팅에 보이는 «본인» 닉네임(@핸들명)을 써 주세요.";
