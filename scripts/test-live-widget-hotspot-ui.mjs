import assert from 'node:assert/strict';
import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import {createUiLoader} from './admin-ui-test-loader.mjs';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const store = {getItem:()=> '1', setItem(){}, removeItem(){}};
globalThis.window = {location:{origin:'https://example.com'},innerHeight:800,innerWidth:390, localStorage:store, sessionStorage:store, addEventListener(){},removeEventListener(){},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){}};
globalThis.document = {addEventListener(){},removeEventListener(){},hidden:false};
globalThis.localStorage = store;
const blank = ()=>{};
let desktop = false;
const products = [{id:'10',detailName:'LOE-111 블랙',name:'LOE-111 블랙',imageUrl:'https://example.com/one.jpg',priceText:'190,000원',soldOut:false,pinned:false},{id:'20',name:'가방',imageUrl:'',priceText:'20,000원',soldOut:false,pinned:false}];
let current = products[0];
let featured = products;
let hotspot = null;
let replay={replay:false,products:[],current:null};
const load = createUiLoader({
// [2026-11-26] LiveWatchView → useManualAutomationChat 가 진짜 supabase 를 불러 시험용 저장소('1')로 세션 검사를 끝없이 돌던 것 → 가짜 supabase
 '@/lib/supabase':{supabase:{channel(){const c={on(){return c;},subscribe(){return c;}};return c;},removeChannel:async()=>{},from(){const q={select(){return q;},eq(){return q;},in(){return q;},order(){return q;},limit(){return q;},maybeSingle:async()=>({data:null}),then(r){return Promise.resolve({data:[]}).then(r);}};return q;}}},
 '@/components/customer/KakaoExternalOpen':{openOrderInExternalBrowser:blank},
 '@/lib/useIsDesktop':{useIsDesktop:()=>desktop},
 '@/lib/useLiveFeaturedProducts':{useLiveFeaturedProducts:()=>({products:featured,current,hotspot})},
 '@/lib/useReplayProductCard':{useReplayProductCard:()=>replay},
 '@/lib/useChatAutoScroll':{useChatAutoScroll:()=>({boxRef:{current:null},contentRef:{current:null},atBottom:true,followLatest:blank})},
 '@/lib/useLiveResume':{useLiveResume:()=>({onAction:blank,returnToLive:blank})},
 '@/lib/useProductIntroPlayer':{useProductIntroPlayer:()=>({})},
 '@/lib/productIntroCatalogClient':{loadProductIntroCatalog:async()=>[],invalidateProductIntroCatalog:blank},
});
const View = load('components/customer/LiveWatchView.tsx').default;
const calls=[];
const props={videoId:'abcdefghijk',title:'시험 방송',broadcastId:'one',paused:false,pausedText:'',pinned:null,items:[{id:'10',name:'로에베',brand:true,count:152,priceText:'최저가',imageUrl:'',soldOut:false,pinned:false,details:[]},products[1]],cartCount:0,cartTotalText:'0원',orderToasts:[],onOpenProduct:(...x)=>calls.push(x),onOpenCart:blank,onSwitchToShop:blank};
// [2026-11-29] 영상 속 위젯 자리 누름 칸 시뮬 — 폰 390×(700) 영상 칸, 9:16 영상
globalThis.fetch = async (url, init) => { fetchCalls.push([url, init && JSON.parse(init.body)]); return { ok: true, status: 200, json: async () => ({ ok: true, hotspot: JSON.parse(init.body).hotspot, message: '위젯 위치를 저장했어요' }) }; };
const fetchCalls = [];
const nodeMock = el => el.type === 'iframe' ? { clientWidth: 390, clientHeight: 700, offsetLeft: 0, offsetTop: 0, contentWindow: { postMessage(){} } } : { getBoundingClientRect:()=>({top:0,left:0,width:0,height:72,bottom:72,right:0}), scrollTo(){}, addEventListener(){}, removeEventListener(){}, focus(){}, contains:()=>false, querySelector:()=>null, querySelectorAll:()=>[], style:{}, offsetHeight:72, clientHeight:72, scrollHeight:72 };
let tree;
const text=node=>typeof node==='string'?node:Array.isArray(node)?node.map(text).join(''):node?.children?.map(text).join('')??'';
const click=async n=>act(async()=>n.props.onClick({stopPropagation(){},preventDefault(){}}));
const spot=()=>tree.root.findAllByProps({'data-live-widget-hotspot':true});
const card=()=>tree.root.findAllByProps({'data-featured-product-card':true});
await act(async()=>{tree=Renderer.create(React.createElement(View,props),{createNodeMock:nodeMock});});
assert.equal(spot().length,0,'위치 안 정했으면 누름 칸 없음');
assert.equal(card().length,1,'위치 안 정했으면 카드 그대로');
hotspot={x:0.685,y:0.205,w:0.225,h:0.205};
featured=[products[0]];current=products[0];
await act(async()=>tree.update(React.createElement(View,props)));
assert.equal(spot().length,1,'폰 — 누름 칸 생김');
assert.equal(card().length,0,'폰 — 채팅 위 카드 빠짐');
const st=spot()[0].props.style;
// 390×700 칸에 9:16 영상 = 폭 390·높이 693.3 → 위 3.3, scale(최대 1.12, 390/(700*9/16)=0.99 → 1)
assert.ok(Math.abs(st.left-390*0.685)<1 && Math.abs(st.width-390*0.225)<1,'위치 = 영상 칸 비율');
assert.ok(text(tree.toJSON()).includes('상품 보기'),'아래 「상품 보기」 글씨');
// 막 바뀐 상품이면 목록으로(잘못 누름 방지) → 시간 흐른 뒤엔 바로 그 상품
const realNow=Date.now; Date.now=()=>realNow()+5000;
await click(spot()[0]);
assert.deepEqual(calls.pop(),['10','LOE-111 블랙'],'누르면 지금 상품 바로 열림');
Date.now=realNow;
current=products[1];featured=products;
await act(async()=>tree.update(React.createElement(View,props)));
await click(spot()[0]);
assert.equal(calls.length,0,'막 바뀐 순간엔 바로 열지 않음');
assert.equal(tree.root.findAllByProps({role:'dialog'})[0].props['aria-label'],'지금 소개하는 상품','대신 소개 중 상품 목록');
await click(tree.root.findByProps({'aria-label':'닫기'}));
// 다시보기 — 누름 칸 숨기고 카드(지금 보는 상품) 그대로
replay={replay:true,products:[products[0]],current:products[0]};
await act(async()=>tree.update(React.createElement(View,props)));
assert.equal(spot().length,1,'다시보기에도 누름 칸');
assert.equal(card().length,0,'다시보기도 카드 뺌(11/29 04:06 사장님)');
calls.length=0; await click(spot()[0]);
assert.deepEqual(calls[0]?.slice(0,1),[products[0].id],'다시보기: 그 시각 소개 상품 바로 열림');
replay={replay:true,products:[],current:null};
await act(async()=>tree.update(React.createElement(View,props)));
calls.length=0; await click(spot()[0]);
assert.equal(calls.length,0,'다시보기·소개 기록 없음: 바로 열지 않음');
assert.equal(tree.root.findAllByProps({role:'dialog'}).length>0,true,'대신 방송 상품 목록');
await click(tree.root.findByProps({'aria-label':'닫기'}));
replay={replay:false,products:[],current:null};
// 위젯 꺼짐/소개 상품 없음
current=null;featured=[];
await act(async()=>tree.update(React.createElement(View,props)));
assert.equal(spot().length,0,'소개 상품 없으면 누름 칸 없음');
// PC — 누름 칸은 있고 카드도 그대로
current=products[0];featured=[products[0]];desktop=true;
await act(async()=>tree.update(React.createElement(View,props)));
assert.equal(card().length,0,'PC도 카드 뺌(11/29 04:06 사장님)');
desktop=false;
await act(async()=>tree.update(React.createElement(View,props)));

// 관리자 — 더보기 › 위젯 위치 맞추기 → 끌어 옮기기·크기 → 저장
const adminProps={...props,chat:{messages:[],notice:'',canWrite:false,canModerate:true,canManage:true,canGrant:false,canPin:false,pinned:null,onSend:async()=>({ok:true}),onModerate:async()=>({ok:true})}};
hotspot=null;current=products[0];featured=[products[0]];
await act(async()=>tree.update(React.createElement(View,adminProps)));
await click(tree.root.findByProps({'aria-label':'더보기'}));
const menu=tree.root.findByProps({role:'dialog','aria-label':'더보기'});
const item=menu.findAllByType('button').find(n=>text(n).includes('위젯 위치 맞추기'));
assert.ok(item,'관리자 더보기에 위젯 위치 맞추기');
await click(item);
const box=()=>tree.root.findByProps({'data-live-hotspot-edit':true});
const ev=(x,y)=>({clientX:x,clientY:y,pointerId:1,preventDefault(){},stopPropagation(){},currentTarget:{setPointerCapture(){}}});
assert.ok(Math.abs(box().props.style.left-390*0.685)<1,'처음 위치 = 캡처에서 잰 출발점');
await act(async()=>box().props.onPointerDown(ev(300,200)));
await act(async()=>box().props.onPointerMove(ev(261,200)));   // 왼쪽으로 39px = 0.1
await act(async()=>box().props.onPointerUp());
assert.ok(Math.abs(box().props.style.left-390*0.585)<1,'끌면 옮겨짐');
const handle=box().findAllByProps({role:'presentation'})[0];
await act(async()=>handle.props.onPointerDown(ev(0,0)));
await act(async()=>handle.props.onPointerMove(ev(39,0)));    // 폭 +0.1
await act(async()=>handle.props.onPointerUp());
assert.ok(Math.abs(box().props.style.width-390*0.325)<1,'모서리로 크기 바뀜');
const save=tree.root.findAllByType('button').find(n=>text(n)==='저장');
await click(save);
const [url,body]=fetchCalls.pop();
assert.equal(url,'/api/live-chat/site-card');
assert.ok(Math.abs(body.hotspot.x-0.585)<0.001 && Math.abs(body.hotspot.w-0.325)<0.001,'저장 값');
assert.equal(tree.root.findAllByProps({'data-live-hotspot-edit':true}).length,0,'저장 뒤 편집 닫힘');
assert.equal(spot().length,1,'저장한 위치로 누름 칸 바로 생김');
console.log('live-widget-hotspot-ui 통과');
process.exit(0);
