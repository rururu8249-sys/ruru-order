// 자동입금확인 «닉네임 한글» 추가 키 시뮬레이션 — 실제 route 코드로 buildCandidates 실행
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm';
import { createRequire } from 'node:module'; import ts from 'typescript';
import { createUiLoader } from './admin-ui-test-loader.mjs';
const require = createRequire(import.meta.url);
const load = createUiLoader();
const routeFile = path.resolve('app/api/admin-v2/auto-payment-match/run/route.ts');
const src = ts.transpileModule(fs.readFileSync(routeFile,'utf8')+'\n;(module as any).exports.__buildCandidates = buildCandidates;',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
const req=s=>{ if(s.startsWith('@/')){const b=path.resolve(s.slice(2));return load([b+'.ts',b+'.tsx'].find(f=>fs.existsSync(f)));} return require(s); };
vm.runInThisContext('(function(require,module,exports){'+src+'\n})',{filename:routeFile})(req,mod,mod.exports);
const build = mod.exports.__buildCandidates;
const { koreanOnlyMatchName } = load(path.resolve('lib/autoMatchKoreanName.ts'));
let pass=0, fail=0; const ok=(c,m)=>{ if(c){pass++;} else {fail++; console.log('FAIL',m);} };
let oid=1, did=1;
const O=(nick,amt,extra={})=>({id:oid,order_group_id:'G'+(oid++),youtube_nickname:nick,customer_name:extra.name||'',final_amount:amt,payment_method:'무통장입금',deposit_status:'미입금',created_at:'2026-12-13T10:00:00Z',...extra});
const D=(name,amt)=>({id:did++,depositor_name:name,amount:amt,match_status:'미확인',deposited_at:'2026-12-13T11:00:00Z'});
const run=(orders,deps)=>build(orders,deps);

// 순수 함수
ok(koreanOnlyMatchName('구르미oo-oo')==='구르미','구르미oo-oo');
ok(koreanOnlyMatchName('루비79')==='루비','루비79');
ok(koreanOnlyMatchName('구르미')==='','순수 한글은 빈값');
ok(koreanOnlyMatchName('ruby79')==='','한글 없음');
ok(koreanOnlyMatchName('김a')==='','한글 1글자');
ok(koreanOnlyMatchName('@리로rr')==='리로','@ 제거');

// 1) 구르미 사례: 자동확인
let r=run([O('구르미oo-oo',58000)],[D('구르미',58000)]);
ok(r.candidates.length===1 && r.candidates[0].match_basis==='닉네임 한글','구르미 → 자동');
// 2) 금액 다르면 안 됨
r=run([O('구르미oo-oo',58000)],[D('구르미',57000)]); ok(r.candidates.length===0,'금액 다름');
// 3) 순수 "구르미" 손님이 같은 금액 주문 → 둘 다 막힘(추천으로)
r=run([O('구르미oo-oo',58000),O('구르미',58000)],[D('구르미',58000)]); ok(r.candidates.length===0,'같은 이름 2명 → 막힘');
// 4) 한글 같은 다른 손님 둘(구르미1, 구르미22) 같은 금액 → 막힘
r=run([O('구르미1',58000),O('구르미22',58000)],[D('구르미',58000)]); ok(r.candidates.length===0,'한글 같은 2명 → 막힘');
// 5) 같은 금액 입금 2건 → 막힘
r=run([O('구르미oo-oo',58000)],[D('구르미',58000),D('구르미',58000)]); ok(r.candidates.length===0,'입금 2건 → 막힘');
// 6) 원래 닉네임으로 입금 + 한글로도 입금(둘 다 같은 금액) → 한 주문 후보 2개 → 막힘
r=run([O('구르미oo-oo',58000)],[D('구르미oo-oo',58000),D('구르미',58000)]); ok(r.candidates.length===0,'한 주문 후보 2개 → 막힘');
// 7) 기존 동작 그대로: 완전일치
r=run([O('리로rr',30000)],[D('리로rr',30000)]); ok(r.candidates.length===1 && r.candidates[0].match_basis==='닉네임','기존 완전일치 유지');
// 8) 기존 동작: 고객명 매칭
r=run([O('happy01',30000,{name:'김수현'})],[D('김수현',30000)]); ok(r.candidates.length===1 && r.candidates[0].match_basis==='고객명','기존 고객명 유지');
// 9) 영어 닉네임은 새 키 없음 → 다른 사람 한글 입금에 안 붙음
r=run([O('ruby79',30000)],[D('루비',30000)]); ok(r.candidates.length===0,'영어 닉네임 무관');
// 10) 입금이 주문보다 먼저면 막힘(날짜 가드 유지)
r=run([O('구르미oo-oo',58000,{created_at:'2026-12-13T12:00:00Z'})],[D('구르미',58000)]); ok(r.candidates.length===0,'주문 전 입금 → 막힘');
// 11) 한글 키가 다른 손님의 «고객명»과 겹침 → 막힘
r=run([O('구르미oo-oo',58000),O('xyz',58000,{name:'구르미'})],[D('구르미',58000)]); ok(r.candidates.length===0,'고객명과 겹침 → 막힘');
console.log(`auto-match-korean-name: ${pass} pass, ${fail} fail`); if(fail) process.exit(1);
