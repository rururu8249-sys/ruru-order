// [2026-12-16] 손님이 적은 사이즈 → XS·S·M·L·XL·2XL 로 통일
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require("typescript");
const fs = require("node:fs");
const src = fs.readFileSync(new URL("../lib/sizeNormalize.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} }; new Function("module", "exports", "require", js)(mod, mod.exports, require);
const { normalizeSizeLabel: n, normalizeSizesInText: t } = mod.exports;
const cases=[["엑라","XL"],["엑스라지","XL"],["X L","XL"],["xl","XL"],["x-large","XL"],["투엑라","2XL"],["XXL","2XL"],["2xl","2XL"],["투 엑스라지","2XL"],["스몰","S"],["s","S"],["S사이즈","S"],["미듐","M"],["MIDIUM","M"],["엠","M"],["medium","M"],["라지","L"],["Large","L"],["엑스스몰","XS"],["xs","XS"],["엑라(105)","XL(105)"],["100","100"],["프리","프리"],["66","66"],["230","230"],["  m  ","M"]];
let bad=0;for(const [a,b] of cases){const r=n(a); if(r!==b){bad++;console.log("FAIL",a,r,b)}}
const tc=[["나이키 후드 블랙 엑라","나이키 후드 블랙 XL"],["PD-202 블랙 엑스 라지","PD-202 블랙 XL"],["엠보 니트 베이지 미듐","엠보 니트 베이지 M"],["블랙/엑라, 화이트/스몰","블랙/XL, 화이트/S"],["샤넬 가방 블랙","샤넬 가방 블랙"],["투 엑라 블랙","2XL 블랙"]];
for(const [a,b] of tc){const r=t(a); if(r!==b){bad++;console.log("FAIL",a,"→",r,"want",b)}}
if (bad) { console.log(`${bad} fail`); process.exit(1); } console.log("size-normalize ok");
