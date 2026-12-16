// [2026-12-16 사장님] 손님이 사이즈를 직접 적을 때 어떻게 적든 주문서엔 한 가지로:
//   XS · S · M · L · XL · 2XL · 3XL
// 글자로 부르는 사이즈만 바꾼다. 숫자(90·95·100·55·230·26)는 상품마다 뜻이 달라 적은 그대로 둔다.
// 대·소문자, 띄어쓰기, 하이픈, 점, 끝의 「사이즈」는 무시한다.

const ALIASES: Record<string, string[]> = {
  XS: ["xs", "xsmall", "extrasmall", "엑스스몰", "엑스몰", "엑스에스", "엑스스"],
  S: ["s", "small", "스몰", "에스", "스물"],
  M: ["m", "medium", "midium", "medum", "mediun", "미디움", "미듐", "미디엄", "미디", "미듐사이즈", "엠"],
  L: ["l", "large", "lage", "larg", "라지", "라아지", "엘"],
  XL: ["xl", "xlarge", "extralarge", "1xl", "엑라", "엑스라지", "엑스엘", "엑엘", "엑스라"],
  "2XL": ["2xl", "xxl", "2x", "xxlarge", "2xlarge", "투엑라", "투엑스라지", "투엑스엘", "투엑스", "엑엑라", "2엑라", "2엑스라지", "투엑엘"],
  "3XL": ["3xl", "xxxl", "3x", "3xlarge", "쓰리엑라", "쓰리엑스라지", "쓰리엑스엘", "쓰리엑스", "3엑라", "3엑스라지"],
};

const LOOKUP = new Map<string, string>();
for (const [canon, list] of Object.entries(ALIASES)) {
  for (const a of list) LOOKUP.set(a, canon);
}

function keyOf(raw: string): string {
  return String(raw || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s\-_.·]/g, "")
    .replace(/(사이즈|size)$/u, "");
}

/** 칸 전체가 사이즈 한 개일 때: 알아들으면 통일된 글자, 아니면 적은 그대로(앞뒤 공백만 뗌). */
export function normalizeSizeLabel(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return trimmed;
  const hit = LOOKUP.get(keyOf(trimmed));
  if (hit) return hit;
  // 「엑라(105)」「m (66)」 — 괄호 앞만 바꾸고 괄호는 그대로
  const m = trimmed.match(/^([^()（）]+?)\s*([(（].*)$/u);
  if (m) {
    const head = LOOKUP.get(keyOf(m[1]));
    if (head) return `${head}${m[2]}`;
  }
  return trimmed;
}

/** 한 줄 글 안의 사이즈 낱말만 바꾼다(「나이키 후드 블랙 엑라」 → 「나이키 후드 블랙 XL」).
 *  띄어쓰기·쉼표·슬래시로 나뉜 낱말 단위로만 본다 — 낱말 안의 글자(예: 「엠보」 의 엠)는 안 건드린다.
 *  「엑스 라지」「투 엑라」처럼 띄어 쓴 두 낱말도 합쳐 본다. 한 글자 영문(s·m·l)은 대문자로만 바꾼다. */
export function normalizeSizesInText(raw: string): string {
  const text = String(raw ?? "");
  if (!text.trim()) return text;
  const parts = text.split(/([\s,/]+)/);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i];
    if (!p || /^[\s,/]+$/.test(p)) { out.push(p); continue; }
    // 띄어 쓴 두 낱말(엑스 라지 · 투 엑라 · x large)
    const next = parts[i + 2];
    if (next && /^\s+$/.test(parts[i + 1] || "")) {
      const two = LOOKUP.get(keyOf(p + next));
      if (two && !LOOKUP.has(keyOf(p))) { out.push(two); i += 2; continue; }
    }
    out.push(LOOKUP.has(keyOf(p)) ? normalizeSizeLabel(p) : (/[(（]/.test(p) ? normalizeSizeLabel(p) : p));
  }
  return out.join("");
}
