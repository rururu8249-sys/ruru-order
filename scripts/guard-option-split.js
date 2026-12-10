#!/usr/bin/env node
/**
 * 옵션 구분 규칙 안전가드 — 2026-09-08 신설
 *
 * 사장님 지침: 「쉼표만 옵션 구분이야. / ~ 다른 게 들어가면 구분되게 하면 안 돼」
 *   사이즈 「XS/S」는 «한 묶음 사이즈»의 이름이지 두 개가 아니다.
 *
 * 왜 필요한가:
 *   이 규칙이 예전엔 8곳에 «각자» 적혀 있었다(관리자 상품등록·상품관리·손님 주문서·
 *   방송 위젯·채팅공지·등록상품 고르기…). 한 곳만 고치면 관리자에서 저장한 옵션이
 *   손님 화면에서 다르게 쪼개진다 — 실제로 그 사고가 났다.
 *   이제 lib/optionSplit.ts 한 곳에서만 정하고, 다른 곳에 다시 생기면 여기서 잡는다.
 *
 * 실행: node scripts/guard-option-split.js   (npm run guard 에 포함)
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SCAN = ["app", "components", "lib"];
// 옵션을 나누는 split 인데 쉼표·줄바꿈 말고 다른 문자가 들어간 것
const BAD_SPLIT = /\.split\(\s*\/\[[^\]]*[/|·][^\]]*\][^)]*\)/g;

// 옵션이 «아닌» 것을 나누는 곳은 정상 — 이유와 함께 등록한다
const ALLOW = [
  // (2026-10-21 a2-1) 엑셀 대량등록 삭제로 엑셀 배지 칸 예외 항목도 뺌
  // 알림 문장 금지어 추출. 상품 옵션 목록은 읽거나 변경하지 않는다.
  { file: "lib/liveAutomationDirector.ts", expression: String.raw`n.replace(/[A-Za-z]{1,4}-?\d+/g,' ').split(/[\s·()（）,/\[\]!~]+/)` },
  // 상품명에서 품목명만 추출. color/size 값은 아래 cleanOpt에서 원문 보존.
  { file: "lib/liveAutomationLines.ts", expression: String.raw`p.replace(hit[0],' ').replace(/[A-Za-z]{1,4}\s*-?\s*\d+/g,' ').replace(/\([^)]*\)/g,' ').split(/[\s/·,]+/)` },
  // 손님 채팅의 상품 검색 낱말 추출. BotCandidate.sizes를 나누지 않는다.
  { file: "lib/liveChatBot.ts", expression: String.raw`String(body || "")
    .split(/[\s,.!?~·/]+/)` },
  // (2026-12-10) 관리자 메모 글에서 닉네임 후보 낱말 추출(정확히 같은 닉네임만 연결). 상품 옵션 아님.
  { file: "lib/adminMemo.ts", expression: String.raw`text(body).split(/[\s,.!?·…~"'“”‘’()\[\]{}<>/|:;]+/)` },
];

const files = [];
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
  }
}
SCAN.forEach((d) => walk(path.join(ROOT, d)));

const hits = [];
for (const file of files) {
  const rel = path.relative(ROOT, file);
  if (!SCAN.some((d) => rel.startsWith(d + path.sep))) continue;
  const source = fs.readFileSync(file, "utf8");
  const lines = source.split("\n");
  // 예외는 수신자까지 확인한 정확한 표현식의 범위에만 적용한다.
  // 주변 코드나 같은 줄의 다른 split은 각각 검사한다.
  const allowedRanges = ALLOW.filter(a => a.file === rel).flatMap(a => {
    const start = source.indexOf(a.expression);
    return start < 0 ? [] : [[start, start + a.expression.length]];
  });
  for (const match of source.matchAll(BAD_SPLIT)) {
    if (allowedRanges.some(([start, end]) => match.index >= start && match.index + match[0].length <= end)) continue;
    const line = source.slice(0, match.index).split("\n").length;
    hits.push({ rel, line, text: lines[line - 1].trim().slice(0, 120) });
  }
}

if (hits.length === 0) {
  console.log(`✅ 옵션 구분 규칙 통과 — 쉼표(와 줄바꿈)만 구분자, / | · 는 이름의 일부`);
  process.exit(0);
}
console.error(`❌ 옵션을 / | · 로 나누는 코드 ${hits.length}건 — 「XS/S」가 두 개로 갈라집니다\n`);
for (const h of hits) console.error(`   ${h.rel}:${h.line}  ${h.text}`);
console.error(`\n옵션을 나눌 땐 lib/optionSplit.ts 의 splitOptionText / toOptionList 를 쓰세요.`);
console.error(`옵션이 아닌 값을 나누는 거라면 scripts/guard-option-split.js 의 ALLOW 에 이유와 함께 등록하세요.`);
process.exit(1);
