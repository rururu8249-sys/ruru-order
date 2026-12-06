// [2026-11-14 19:57 사장님 «손님 채팅 프로필 사진(일반 손님·테스트 닉네임 둘 다) — 본인 색(배경·글씨)에 맞춰 루루면 「루」만 크게»]
//   사진이 없을 때 동그라미: 닉네임 첫 글자 하나만 크게, 배경 = 그 사람 색, 글씨 = 같은 색을 진하게.
//   「[테스트]」 같은 앞 표시·이모지·기호는 건너뛰고 첫 «글자»(한글·영문·숫자)를 씀. 영문은 대문자.
import {CHAT_COLORS,chatBaseColorIndex} from './liveChat';

export function avatarInitial(nick:string):string{
  const s=String(nick||'').normalize('NFC').replace(/^\s*\[[^\]]*\]\s*/,'');
  for(const ch of s){ if(/[\p{L}\p{N}]/u.test(ch)) return ch.toLocaleUpperCase('en'); }
  return '?';
}
/** 그 사람 색(#RRGGBB) → 동그라미 배경·글씨 색. 색을 모르면 닉네임으로 정해진 색 */
export function avatarColors(nick:string,color?:string):{bg:string;fg:string}{
  const base=/^#[0-9a-f]{6}$/i.test(color||'')?color!:CHAT_COLORS[chatBaseColorIndex(String(nick||'').replace(/^\s*\[[^\]]*\]\s*/,''))];
  // [2026-12-07 01:40 사장님 「프로필 촌스러워 — A(차분한 진한색)로」] 밝은 파스텔 배경+진한 글씨 → 그 사람 색의 «색상»만 살려
  //   채도 45%·밝기 36% 로 가라앉힌 배경 + 흰 글씨(유튜브 기본 프로필 느낌). 닉네임 글자 색(사람 색)은 그대로라 누가 누군지 구분은 같음.
  return {bg:mutedOf(base),fg:'#FFFFFF'};
}

/** #RRGGBB → 같은 색상, 채도 45%·밝기 36% */
export function mutedOf(hex:string):string{
  const n=parseInt(hex.slice(1),16);
  const r=((n>>16)&255)/255,g=((n>>8)&255)/255,b=(n&255)/255;
  const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;
  let h=0;
  if(d){ if(mx===r)h=((g-b)/d)%6; else if(mx===g)h=(b-r)/d+2; else h=(r-g)/d+4; h*=60; if(h<0)h+=360; }
  const s=d?0.45:0, l=0.36;
  const c=(1-Math.abs(2*l-1))*s, x=c*(1-Math.abs((h/60)%2-1)), m=l-c/2;
  const [r1,g1,b1]=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
  const to=(v:number)=>Math.round((v+m)*255).toString(16).padStart(2,'0');
  return `#${to(r1)}${to(g1)}${to(b1)}`.toUpperCase();
}
