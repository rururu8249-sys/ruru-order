// [2026-11-29 사장님 04:25·04:31·04:57] 이벤트 참가자 명단 = 유튜브 채팅 «붙여넣기».
//   - 사장님이 이벤트 시간 동안의 채팅을 끌어서 복사·붙여넣기 → 줄마다 닉네임과 글을 나눔.
//   - 「참가 조건 글자」(예: 저요)를 적으면 그 글자를 쓴 사람만 남김(띄어쓰기 무시).
//   - 같은 닉네임은 한 명. 화면·추첨에만 쓰고 돈 계산과 무관(순수 함수).

export type ChatRosterLine = { author: string; message: string };

const HANDLE_START = /^\s*[@＠]([^\s@＠:：]+)\s*[:：]?\s*(.*)$/;

/** 붙여넣은 채팅 → [닉네임, 글] 줄들.
 *  모양 ① 「@닉네임 글」 한 줄 ② 「@닉네임」 줄 다음 줄에 글 ③ @ 없는 일반 목록(줄·쉼표 = 닉네임만) */
export function parseChatLines(raw: string): ChatRosterLine[] {
  const text = String(raw ?? "").replace(/\r/g, "");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const hasHandle = lines.some((l) => HANDLE_START.test(l));
  if (!hasHandle) {
    return text
      .split(/\n|,/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((author) => ({ author, message: "" }));
  }
  const out: ChatRosterLine[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(HANDLE_START);
    if (!m) continue;
    const author = m[1].trim();
    let message = (m[2] || "").trim();
    if (!message) {
      const next = lines[i + 1];
      if (next && !HANDLE_START.test(next)) {
        message = next;
        i += 1;
      }
    }
    if (author) out.push({ author, message });
  }
  return out;
}

const squash = (v: string) => String(v ?? "").replace(/\s+/g, "").toLowerCase();

/** 조건 글자를 쓴 사람만, 처음 나온 순서대로, 같은 닉네임은 한 번. 조건이 비면 전부. */
export function pickChatParticipants(raw: string, condition = ""): string[] {
  const want = squash(condition);
  const lines = parseChatLines(raw);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const line of lines) {
    if (want && !squash(line.message).includes(want)) continue;
    const name = line.author.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    result.push(name);
  }
  return result;
}

/** 닉네임 비교용 키 — @·띄어쓰기·하이픈·밑줄·점 무시, 소문자 */
export function rosterNickKey(v: string): string {
  return String(v ?? "")
    .replace(/^[@＠]+/, "")
    .toLowerCase()
    .replace(/[\s\-_.·]/g, "");
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    diff += 1;
    if (diff > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else { i += 1; j += 1; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}

export type RosterMatchLevel = "exact" | "similar" | "none";

/** 붙여넣은 닉네임 vs 회원 닉네임.
 *  exact = 같은 글자(@ 빼고) / similar = 꾸밈 무시 같음·한쪽이 다른 쪽 포함(3글자↑)·한 글자 차이(3글자↑) */
export function matchLevel(input: string, member: string): RosterMatchLevel {
  const a = String(input ?? "").replace(/^[@＠]+/, "").trim();
  const b = String(member ?? "").replace(/^[@＠]+/, "").trim();
  if (!a || !b) return "none";
  if (a === b) return "exact";
  const ka = rosterNickKey(a);
  const kb = rosterNickKey(b);
  if (!ka || !kb) return "none";
  if (ka === kb) return "similar";
  if (ka.length >= 3 && kb.length >= 3) {
    if (ka.includes(kb) || kb.includes(ka)) return "similar";
    if (editDistanceAtMostOne(ka, kb)) return "similar";
  }
  return "none";
}
