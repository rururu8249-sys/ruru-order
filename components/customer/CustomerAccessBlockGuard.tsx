'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {usePathname} from 'next/navigation';
import ShopContactLink from '@/components/customer/ShopContactLink';
import type {PublicBlockDetails} from '@/lib/customerBlockPublic';

/** Customers are always checked through the existing server block decision.
 * Details are rendered ONLY if the server has attached a sanitized, verified
 * Kakao-owner projection. No customer-side notes or order lookup is performed.
 */
type BlockState={checking:boolean;blocked:boolean;phone:string;details:PublicBlockDetails|null};
const INITIAL:BlockState={checking:false,blocked:false,phone:'',details:null};
const ROUTES=new Set(['/','/home','/order','/myorder','/group-buy','/notice']);
const digits=(s:unknown)=>String(s||'').replace(/\D/g,'');

function storedPhone(){
  if(typeof window==='undefined')return '';
  const direct=digits(window.localStorage.getItem('ruru_customer_phone'));
  if(direct)return direct;
  try{
    const session=JSON.parse(window.localStorage.getItem('ruru_customer_session')||'null');
    return digits(session?.customer_phone);
  }catch{return '';}
}
function clearLogin(){
  void fetch('/api/live-chat/session',{method:'DELETE',keepalive:true}).catch(()=>{});
  window.dispatchEvent(new Event('ruru-chat-logout'));
  [
    'ruru_customer_session','ruru_customer_phone','ruru_youtube_nickname',
    'ruru_customer_name','ruru_customer_zipcode','ruru_customer_address',
    'ruru_customer_detail_address','ruru_kakao_id','ruru_chat_identity',
    'ruru_kakao_nickname','ruru_customer_session_version',
    'ruru_youtube_nickname_confirm_version',
  ].forEach(key=>window.localStorage.removeItem(key));
}
function guarded(pathname:string|null){
  const path=pathname||'/';
  if(path.startsWith('/admin')||path.startsWith('/api')||path.startsWith('/auth/kakao'))return false;
  return ROUTES.has(path);
}

export default function CustomerAccessBlockGuard(){
  const pathname=usePathname();
  const shouldGuard=useMemo(()=>guarded(pathname),[pathname]);
  const [state,setState]=useState<BlockState>(INITIAL);
  const panelRef=useRef<HTMLElement>(null);

  useEffect(()=>{
    if(!shouldGuard){setState(INITIAL);return;}
    const phone=storedPhone();
    if(phone.length<9||phone.length>11){setState(INITIAL);return;}
    let live=true;
    setState({checking:true,blocked:false,phone,details:null});
    (async()=>{
      try{
        const response=await fetch(`/api/customer-block-check?phone=${encodeURIComponent(phone)}`,{
          cache:'no-store',credentials:'same-origin',
        });
        const payload=await response.json().catch(()=>null);
        if(!live)return;
        if(!response.ok||!payload?.ok){setState(INITIAL);return;}
        const blocked=payload.blocked===true;
        setState({checking:false,blocked,phone,details:blocked&&payload.details?payload.details as PublicBlockDetails:null});
      }catch{if(live)setState(INITIAL);}
    })();
    return ()=>{live=false;};
  },[shouldGuard,pathname]);

  useEffect(()=>{
    if(!state.blocked)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    panelRef.current?.focus();
    return ()=>{document.body.style.overflow=previous;};
  },[state.blocked]);

  if(!shouldGuard||!state.blocked)return null;
  // [2026-12-08 사장님] 차단 회원에게는 «이용 제한» 안내 대신 크롬 «사이트에 연결할 수 없음» 오류처럼 보이게.
  //   차단 판정(서버)·로그아웃 함수는 그대로. 화면 모양만 바꿈. 카카오톡 채널 문의는 남겨 둠.
  const host=typeof window!=='undefined'?window.location.host:'ruru-order.vercel.app';
  const blue='#1A73E8';
  return (
    <div className="fixed inset-0 z-[9999] overflow-y-auto bg-white" role="presentation" style={{fontFamily:'system-ui,-apple-system,"Segoe UI",Roboto,"Malgun Gothic","Apple SD Gothic Neo",sans-serif',color:'#202124'}}>
      <section ref={panelRef} tabIndex={-1} aria-labelledby="customer-block-title" className="outline-none" style={{maxWidth:600,margin:'0 auto',padding:'14vh 24px 48px'}}>
        <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#202124" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 2.75h9.5L19 7.25v14H5z"/><path d="M14.5 2.75v4.5H19"/>
          <circle cx="9.6" cy="12.4" r="0.55" fill="#202124" stroke="none"/><circle cx="14.4" cy="12.4" r="0.55" fill="#202124" stroke="none"/>
          <path d="M9.2 17.2c1.6-1.5 4-1.5 5.6 0" strokeLinecap="round"/>
        </svg>
        <h1 id="customer-block-title" style={{margin:'40px 0 16px',fontSize:24,fontWeight:400,lineHeight:1.3,color:'#202124'}}>사이트에 연결할 수 없음</h1>
        <p style={{margin:0,fontSize:15,lineHeight:1.6,color:'#5F6368'}}><strong style={{color:'#202124',fontWeight:600}}>{host}</strong>에서 응답하는 데 시간이 너무 오래 걸립니다.</p>
        <p style={{margin:'16px 0 8px',fontSize:15,color:'#5F6368'}}>다음 방법을 시도해 보세요.</p>
        <ul style={{margin:0,paddingLeft:24,fontSize:15,lineHeight:1.9,color:'#5F6368',listStyle:'disc'}}>
          <li>연결 확인</li>
          <li style={{color:blue}}>프록시 및 방화벽 확인</li>
          <li><ShopContactLink labelForm="long" style={{color:blue,textDecoration:'none'}}>{()=>'카카오톡 채널로 문의하기'}</ShopContactLink></li>
        </ul>
        <p style={{margin:'24px 0 0',fontSize:12,color:'#5F6368',letterSpacing:'0.02em'}}>ERR_CONNECTION_TIMED_OUT</p>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap',marginTop:48}}>
          <ShopContactLink labelForm="long" style={{display:'inline-flex',alignItems:'center',justifyContent:'center',background:'#FEE500',color:'#191919',border:0,borderRadius:4,padding:'10px 20px',fontSize:14,fontWeight:600,textDecoration:'none',minHeight:40}}>{()=>'카카오톡 채널 문의'}</ShopContactLink>
          <button type="button" onClick={()=>window.location.reload()} style={{background:'#fff',color:blue,border:'1px solid #DADCE0',borderRadius:4,padding:'10px 24px',fontSize:14,fontWeight:500,cursor:'pointer',minHeight:40}}>새로고침</button>
        </div>
        <button type="button" onClick={()=>{clearLogin();window.location.href='/';}} style={{marginTop:40,background:'none',border:0,padding:0,fontSize:12,color:'#9AA0A6',cursor:'pointer'}}>다른 계정으로 로그인</button>
      </section>
    </div>
  );
}
