// [2026-12-16 사장님] 손님이 사이즈를 직접 적을 때 어떻게 적든 주문서엔 한 가지로:
//   XS · S · M · L · XL · 2XL · 3XL
// 대·소문자, 띄어쓰기, 하이픈, 점, 끝의 「사이즈」는 무시한다. 오타는 별칭 목록 + 한글 자모 한 글자 차이까지 알아듣는다.
// 숫자: 85~115(5 단위, 한국 의류 호칭)만 「L(100)」처럼 글자+원래 숫자로. 230·26 등은 그대로.
// [2026-12-17 사장님 「55 66 77 로 적는 애들 — 평균 사이즈로」] 여성복 호칭 44 XS · 55 S · 66 M · 77 L · 88 XL 도 「M(66)」처럼.
//   「55반」「66반」은 두 사이즈 사이라 적은 그대로 둔다.

const ALIASES: Record<string, string[]> = {
  XS: ["xs", "xsmall", "extrasmall", "xsm", "엑스스몰", "엑스몰", "엑스에스", "엑스스", "엑스스물", "엑스스멀", "엑스쓰몰", "엑쓰스몰", "익스스몰", "엑스쓰", "엑에스"],
  S: ["s", "small", "smal", "smoll", "sm", "스몰", "에스", "스물", "스멀", "쓰몰", "스모", "스몰르", "스뭘", "스몬", "s사이즈", "에쓰", "스"],
  M: ["m", "medium", "midium", "medum", "mediun", "meduim", "midum", "mideum", "midi", "med", "md", "미디움", "미듐", "미디엄", "미디", "미디윰", "미디욤", "미듐ㅁ", "미듐", "미디음", "미디엉", "메듐", "메디움", "메디엄", "미티움", "미뒴", "미딤", "엠"],
  L: ["l", "large", "lage", "larg", "lrage", "laege", "lg", "라지", "라아지", "라쥐", "라즈", "라지이", "레지", "렁지", "엘"],
  XL: ["xl", "xlarge", "extralarge", "1xl", "xlg", "x라지", "엑라", "엑스라지", "엑스엘", "엑엘", "엑스라", "엑스라쥐", "엑스라디", "엑스러지", "엑스라즈", "엑수라지", "엑쓰라지", "익스라지", "엑스라지이", "엑스라아지", "엑스레지", "엑라지", "엑라쥐", "엑나", "액라", "액스라지", "액스엘", "엑스엘사이즈", "x라쥐"],
  "2XL": ["2xl", "xxl", "2x", "xxlarge", "2xlarge", "xxlg", "xx", "2엑스", "2엑스엘", "2엑라", "2엑스라지", "투엑라", "투엑스라지", "투엑스엘", "투엑스", "투엑", "투엑엘", "투액라", "투엑스라쥐", "투엑스라디", "엑엑라", "엑엑스라지", "엑스엑스라지", "엑스엑스엘", "엑스엑스", "더블엑스", "더블엑스라지", "더블엑라", "두엑라", "두엑스라지", "이엑라", "이엑스라지", "2액라"],
  "3XL": ["3xl", "xxxl", "3x", "3xlarge", "xxx", "쓰리엑라", "쓰리엑스라지", "쓰리엑스엘", "쓰리엑스", "3엑라", "3엑스라지", "3엑스", "삼엑라", "삼엑스라지", "트리플엑스", "엑스엑스엑스", "엑엑엑"],
};

// 한국 의류 숫자 호칭(상의 기준) — 85 XS · 90 S · 95 M · 100 L · 105 XL · 110 2XL · 115 3XL
const NUMBER_SIZE: Record<string, string> = { "85": "XS", "90": "S", "95": "M", "100": "L", "105": "XL", "110": "2XL", "115": "3XL",
  "44": "XS", "55": "S", "66": "M", "77": "L", "88": "XL" };

const LOOKUP = new Map<string, string>();
for (const [canon, list] of Object.entries(ALIASES)) {
  for (const a of list) LOOKUP.set(a.normalize("NFC").toLowerCase(), canon);
}

function keyOf(raw: string): string {
  return String(raw || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s\-_.·~!?]/g, "")
    .replace(/(사이즈|싸이즈|사이주|size|사이즈요|요)$/u, "")
    .replace(/(사이즈|싸이즈|size)$/u, "");
}

// ── 한글 자모 한 글자 차이(오타) ──
const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
const JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
function jamo(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.charCodeAt(0) - 0xac00;
    if (c >= 0 && c < 11172) out += CHO[Math.floor(c / 588)] + JUNG[Math.floor((c % 588) / 28)] + JONG[c % 28];
    else out += ch;
  }
  return out;
}
function within1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    diff += 1; if (diff > 1) return false;
    if (a.length > b.length) i += 1; else if (b.length > a.length) j += 1; else { i += 1; j += 1; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}
// 오타 비교는 세 글자 이상 한글 별칭·다섯 글자 이상 영어 별칭만(짧은 말은 엉뚱한 낱말과 겹침)
const FUZZY: { j: string; canon: string; hangul: boolean }[] = [];
for (const [k, canon] of LOOKUP) {
  const hangul = /[가-힣]/.test(k);
  if ((hangul && [...k].length >= 3) || (!hangul && /^[a-z]+$/.test(k) && k.length >= 5)) FUZZY.push({ j: hangul ? jamo(k) : k, canon, hangul });
}
function fuzzyHit(key: string): string | undefined {
  if (!key) return undefined;
  const hangul = /[가-힣]/.test(key);
  if (hangul && [...key].length < 3) return undefined;
  if (!hangul && !(/^[a-z]+$/.test(key) && key.length >= 5)) return undefined;
  const kj = hangul ? jamo(key) : key;
  const hits = new Set<string>();
  for (const f of FUZZY) if (f.hangul === hangul && within1(kj, f.j)) hits.add(f.canon);
  return hits.size === 1 ? [...hits][0] : undefined; // 두 사이즈에 다 가까우면 모름
}
function lookup(raw: string): string | undefined {
  const k = keyOf(raw);
  return LOOKUP.get(k) ?? fuzzyHit(k);
}
// 글 안에서는 다른 뜻이 있는 말(미디 스커트 등)은 사이즈로 안 보고, 오타는 네 글자 이상만
const TEXT_SKIP = new Set(["미디", "midi", "md", "med", "sm", "lg", "xx", "xxx", "스", "엘", "에스", "에쓰", "스모", "레지", "미디어"]);
// [2026-12-18 사장님 「투엑가」] 세 글자 오타는 줄의 «마지막 낱말»(사이즈 자리)일 때만 알아듣는다 — 중간 낱말은 상품명일 수 있어 네 글자 이상만
function lookupInText(raw: string, last = false): string | undefined {
  const k = keyOf(raw);
  if (TEXT_SKIP.has(k)) return undefined;
  const hit = LOOKUP.get(k);
  if (hit) return hit;
  if (/[가-힣]/.test(k) && [...k].length < (last ? 3 : 4)) return undefined;
  return fuzzyHit(k);
}
function numberSize(raw: string): string | undefined {
  const k = keyOf(raw).replace(/호$/u, "");
  const c = NUMBER_SIZE[k];
  return c ? `${c}(${k})` : undefined;
}

/** 칸 전체가 사이즈 한 개일 때: 알아들으면 통일된 글자, 아니면 적은 그대로(앞뒤 공백만 뗌). */
export function normalizeSizeLabel(raw: string, color?: string): string {
  let trimmed = String(raw ?? "").trim();
  if (!trimmed) return trimmed;
  // [2026-12-17 사장님 「베이지 미듐」] 사이즈 칸에 색상까지 같이 적은 것 — 고른 색상과 같은 낱말은 뗀다
  const ck = String(color ?? "").replace(/\s/g, "").toLowerCase();
  if (ck && ck !== "없음") {
    const kept = trimmed.split(/[\s,/]+/).filter((w) => w && w.replace(/\s/g, "").toLowerCase() !== ck);
    if (kept.length && kept.join(" ") !== trimmed) trimmed = kept.join(" ");
    // 붙여 쓴 「베이지미듐」「미듐베이지」
    const glued = trimmed.replace(/\s/g, "");
    const low = glued.toLowerCase();
    const rest = low.startsWith(ck) ? glued.slice(ck.length) : low.endsWith(ck) ? glued.slice(0, glued.length - ck.length) : "";
    if (rest && (lookupInText(rest) || numberSize(rest))) trimmed = rest;
  }
  const hit = lookup(trimmed);
  if (hit) return hit;
  const num = numberSize(trimmed);
  if (num) return num;
  // [2026-12-17 사장님 「엑라 1」] 사이즈 뒤에 수량을 붙여 적은 것 — 「엑라 1」「엑라1개」「라지 하나」 → XL · L, 2개 이상이면 「XL 2개」로 숫자는 남김
  const q = trimmed.match(/^(.*?[^\d\s])\s*(\d|하나|한개|한 개|두개|두 개)\s*(개|장|벌)?\s*(요|주세요)?$/u);
  if (q) {
    const head = lookup(q[1]);
    if (head) {
      const n = q[2] === "하나" || q[2].startsWith("한") ? 1 : q[2].startsWith("두") ? 2 : Number(q[2]);
      return n <= 1 ? head : `${head} ${n}개`;
    }
  }
  // 「엑라(105)」「m (66)」 — 괄호 앞만 바꾸고 괄호는 그대로
  const m = trimmed.match(/^([^()（）]+?)\s*([(（].*)$/u);
  if (m) {
    const head = lookup(m[1]);
    if (head) return `${head}${m[2]}`;
  }
  // 「베이지 미듐」「블랙 엑스 라지」 — 낱말 여러 개 중 사이즈 낱말만 바꾼다(다른 낱말은 그대로)
  const words = trimmed.split(/\s+/);
  if (words.length >= 2) {
    const out: string[] = [];
    let changed = false;
    for (let i = 0; i < words.length; i += 1) {
      const two = i + 1 < words.length && !lookup(words[i]) ? lookup(words[i] + words[i + 1]) : undefined;
      if (two) { out.push(two); i += 1; changed = true; continue; }
      const one = lookupInText(words[i], i === words.length - 1) ?? numberSize(words[i]);
      if (one) { out.push(one); changed = true; } else out.push(words[i]);
    }
    if (changed) return out.join(" ");
  }
  return trimmed;
}

/** 한 줄 글 안의 사이즈 낱말만 바꾼다(「나이키 후드 블랙 엑라」 → 「나이키 후드 블랙 XL」).
 *  띄어쓰기·쉼표·슬래시로 나뉜 낱말 단위로만 본다 — 낱말 안의 글자(예: 「엠보」 의 엠)는 안 건드린다.
 *  「엑스 라지」「투 엑라」처럼 띄어 쓴 두 낱말도 합쳐 본다.
 *  숫자(100 등)는 상품번호일 수 있어 «마지막 낱말»이거나 「100사이즈」처럼 사이즈라고 붙였을 때만. */
export function normalizeSizesInText(raw: string): string {
  const text = String(raw ?? "");
  if (!text.trim()) return text;
  const parts = text.split(/([\s,/]+)/);
  let lastWord = -1;
  for (let i = parts.length - 1; i >= 0; i -= 1) if (parts[i] && !/^[\s,/]+$/.test(parts[i])) { lastWord = i; break; }
  let firstWord = -1;
  for (let i = 0; i < parts.length; i += 1) if (parts[i] && !/^[\s,/]+$/.test(parts[i])) { firstWord = i; break; }
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    if (!p || /^[\s,/]+$/.test(p)) { out.push(p); continue; }
    // 띄어 쓴 두 낱말(엑스 라지 · 투 엑라 · x large)
    const next = parts[i + 2];
    if (next && /^\s+$/.test(parts[i + 1] || "")) {
      const two = lookupInText(p + next);
      if (two && !lookupInText(p)) { out.push(two); i += 2; continue; }
    }
    const hit = lookupInText(p, i === lastWord);
    if (hit) { out.push(hit); continue; }
    if (/^\d+$/.test(p.trim()) || /(사이즈|싸이즈|size|호)$/iu.test(p)) {
      const sized = /(사이즈|싸이즈|size|호)$/iu.test(p) || (i === lastWord && i !== firstWord) || parts[i - 1] === "/";
      const num = sized ? numberSize(p) : undefined;
      if (num) { out.push(num); continue; }
    }
    out.push(/[(（]/.test(p) ? normalizeSizeLabel(p) : p);
  }
  return out.join("");
}
