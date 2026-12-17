// [2026-12-16] 손님이 적은 사이즈 → XS·S·M·L·XL·2XL 로 통일 (오타·숫자 호칭 포함)
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require("typescript");
const fs = require("node:fs");
const src = fs.readFileSync(new URL("../lib/sizeNormalize.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} }; new Function("module", "exports", "require", js)(mod, mod.exports, require);
const { normalizeSizeLabel: n, normalizeSizesInText: t } = mod.exports;
const cases=[["엑라","XL"],["엑스라지","XL"],["X L","XL"],["xl","XL"],["x-large","XL"],["투엑라","2XL"],["XXL","2XL"],["2xl","2XL"],["투 엑스라지","2XL"],["스몰","S"],["s","S"],["S사이즈","S"],["미듐","M"],["MIDIUM","M"],["엠","M"],["medium","M"],["라지","L"],["Large","L"],["엑스스몰","XS"],["xs","XS"],["엑라(105)","XL(105)"],["프리","프리"],["66","M(66)"],["55","S(55)"],["77","L(77)"],["44","XS(44)"],["88","XL(88)"],["66사이즈","M(66)"],["77 사이즈","L(77)"],["55반","55반"],["엑라 1","XL"],["엑라1","XL"],["엑라 1개","XL"],["라지 하나","L"],["스몰 2","S 2개"],["엑라 2개","XL 2개"],["XL 1","XL"],["m1","M"],["블랙 1","블랙 1"],["3XL","3XL"],["2XL","2XL"],["2x","2XL"],["66반","66반"],["99","99"],["33","33"],["230","230"],["  m  ","M"],
 // 오타·띄어쓰기
 ["엑스라디","XL"],["엑스 라 지","XL"],["엑스라쥐","XL"],["엑스러지","XL"],["익스라지","XL"],["엑스라지요","XL"],["액라","XL"],["엑스라지!","XL"],["엑스라짖","XL"],["엑스라지사이즈","XL"],
 ["미디윰","M"],["미디엄","M"],["메듐","M"],["미 듐","M"],["midum","M"],["meduim","M"],["미듐사이즈","M"],
 ["스물","S"],["스 몰","S"],["smal","S"],["스몰사이즈","S"],["라쥐","L"],["lrage","L"],
 ["투엑스","2XL"],["2엑라","2XL"],["엑엑라","2XL"],["더블엑스","2XL"],["투엑스라쥐","2XL"],["xx-large","2XL"],["XX L","2XL"],
 ["엑스 스몰","XS"],["엑스스물","XS"],["XXXL","3XL"],["쓰리엑스","3XL"],
 // 숫자 호칭
 ["85","XS(85)"],["90","S(90)"],["95","M(95)"],["100","L(100)"],["105","XL(105)"],["110","2XL(110)"],["115","3XL(115)"],["100사이즈","L(100)"],["105호","XL(105)"],["120","120"],["99","99"],
 // 엉뚱한 낱말은 그대로
 ["블랙","블랙"],["라이트","라이트"],["엑스트라","엑스트라"]];
let bad=0;for(const [a,b] of cases){const r=n(a); if(r!==b){bad++;console.log("FAIL",a,r,b)}}
const tc=[["나이키 후드 블랙 엑라","나이키 후드 블랙 XL"],["PD-202 블랙 엑스 라지","PD-202 블랙 XL"],["엠보 니트 베이지 미듐","엠보 니트 베이지 M"],["블랙/엑라, 화이트/스몰","블랙/XL, 화이트/S"],["샤넬 가방 블랙","샤넬 가방 블랙"],["투 엑라 블랙","2XL 블랙"],
 ["나이키 후드 블랙 100","나이키 후드 블랙 L(100)"],["블랙/105","블랙/XL(105)"],["MX 100 블랙","MX 100 블랙"],["PD-100 블랙","PD-100 블랙"],["100","100"],["후드 95사이즈 블랙","후드 M(95) 블랙"],["후드 블랙 엑스라디","후드 블랙 XL"],["나이키 후드 블랙 66","나이키 후드 블랙 M(66)"],["블랙/77","블랙/L(77)"],["후드 55사이즈 블랙","후드 S(55) 블랙"],["MX 66 블랙","MX 66 블랙"],["PD-55 블랙","PD-55 블랙"],["66","66"],["후드 블랙 55반","후드 블랙 55반"]];
for(const [a,b] of tc){const r=t(a); if(r!==b){bad++;console.log("FAIL",a,"→",r,"want",b)}}
if (bad) { console.log(`${bad} fail`); process.exit(1); } console.log("size-normalize ok");
