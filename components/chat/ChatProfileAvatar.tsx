"use client";
import type {CSSProperties} from 'react';
import {avatarInitial,avatarColors} from '@/lib/chatAvatarInitial';
// [2026-11-14 20:06 사장님 «테스트만 글자면 진짜 사람과 구분됨 — 모두 첫 글자로 통일»]
//   채팅 프로필 = 모든 손님(진짜·테스트)·손님 화면·관리자 화면 똑같이: 본인 색 동그라미 + 닉네임 첫 글자 하나.
//   카카오 사진·랜덤 그림은 채팅에 안 씀(src 는 알림 봇 구분에만 사용). 알림 봇은 고정 글씨 사진 2개(RU/AI) 그대로.
const OWNER_RU_NICKS=new Set(['루루동이','루루실장']);
// [2026-12-07 01:35 사장님 「유튜브 프로필 사진도 그대로」] 유튜브에서 가져온 글만 photo(유튜브 그림 서버 주소)를 받아 사진으로 — 사이트 손님은 그대로 첫 글자
export function ChatProfileAvatar({src,nick,size=24,frame,color,style,photo}:{src:string;nick:string;size?:number|string;frame?:string;color?:string;style?:CSSProperties;photo?:string}){
 const notice=/^notice:(cart|order|paid|guide):(\d+)$/.exec(src);
 const box:CSSProperties={width:size,height:size,borderRadius:'50%',flexShrink:0,display:'inline-block',overflow:'hidden',verticalAlign:'middle',boxSizing:'border-box',...(frame?{border:'2px solid '+frame}:{}),...style};
 if(notice){
  // [2026-11-15 03:58 사장님] 알림 닉네임 프로필은 전부 «AI» 글씨로 통일(주문알림·입금요정도)
  const url='/chat-notice-ai.svg';
  return <img src={url} alt="" loading="lazy" style={{...box,objectFit:'cover',background:'#EEE'}} />;
 }
 if(photo&&/^https:\/\/[a-z0-9.-]+\.(ggpht|googleusercontent|ytimg)\.com\//.test(photo)){
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={photo} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} style={{...box,objectFit:'cover',background:'#333'}} />;
 }
 const c=avatarColors(nick,color);
 // [2026-11-15 03:58 사장님] 루루동이·루루실장 계정 프로필 글씨는 «RU»
 const ru=OWNER_RU_NICKS.has(String(nick||'').trim());
 if(ru)return <span aria-hidden="true" style={{...box,display:'inline-flex',alignItems:'center',justifyContent:'center',background:c.bg,color:c.fg,fontWeight:800,textAlign:'center',textShadow:'none',letterSpacing:'-0.02em',lineHeight:typeof size==='number'?size+'px':size,fontSize:typeof size==='number'?Math.round(size*.46):'.46em'}}>RU</span>;
 return <span aria-hidden="true" style={{...box,display:'inline-flex',alignItems:'center',justifyContent:'center',background:c.bg,color:c.fg,fontWeight:800,textAlign:'center',textShadow:'none',lineHeight:typeof size==='number'?size+'px':size,fontSize:typeof size==='number'?Math.round(size*.62):'.62em'}}>{avatarInitial(nick)}</span>;
}
