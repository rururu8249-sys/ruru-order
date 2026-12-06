// app/api/youtube/chat-test — [2026-12-07 00:30 사장님 「지금 테스트 할 수 있냐」] 유튜브 채팅 가져오기 «지금» 시험 화면(관리자만, DB 쓰기 0)
//   GET (아무 값 없이) → 시험 화면 HTML. 영상 주소를 넣고 시작하면 화면이 1~2초마다 ?step=1 로 서버를 불러
//   서버(Vercel)가 유튜브 채팅을 읽어 온 글을 «몇 초 늦게 왔는지»와 함께 위에서부터 보여줌. 사이트 채팅·DB 는 건드리지 않음.
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { extractVideoId } from "@/lib/youtube";
import { scrapeStep } from "@/lib/youtubeChatScrape";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 20;

const PAGE = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>유튜브 채팅 가져오기 시험</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;margin:0;background:#fafafa;color:#111}
.wrap{max-width:720px;margin:0 auto;padding:20px 16px}
h1{font-size:20px;margin:0 0 6px}p.h{color:#666;font-size:14px;margin:0 0 14px;line-height:1.5}
.row{display:flex;gap:8px}input{flex:1;height:44px;border:1px solid #ccc;border-radius:10px;padding:0 12px;font-size:15px}
button{height:44px;border:0;border-radius:10px;padding:0 18px;font-size:15px;font-weight:700;background:#111;color:#fff;cursor:pointer}
button.stop{background:#e5e5e5;color:#111}
#st{margin:14px 0 8px;font-size:15px;font-weight:700}#st.ok{color:#0F6E56}#st.bad{color:#B3261E}
#list{display:flex;flex-direction:column;gap:6px}
.m{background:#fff;border:1px solid #eee;border-radius:10px;padding:8px 12px;font-size:14px;line-height:1.45}
.m b{margin-right:6px}.lag{float:right;color:#888;font-size:12px}.lag.fast{color:#0F6E56;font-weight:700}
</style></head><body><div class="wrap">
<h1>유튜브 채팅 가져오기 시험</h1>
<p class="h">지금 <b>라이브 중인</b> 유튜브 영상 주소를 넣고 시작을 누르세요(우리 방송이 아니어도 됨).<br>그 영상 유튜브 채팅에 직접 글을 쓰면, 우리 서버를 거쳐 여기 몇 초 만에 뜨는지 볼 수 있어요. 사이트 채팅·주문은 건드리지 않아요.</p>
<div class="row"><input id="u" placeholder="예) https://youtube.com/live/XXXX"><button id="go">시작</button></div>
<div id="st">대기 중</div><div id="list"></div></div>
<script>
let run=false,cont="",ver="",key="",vid="",seen=new Set(),first=true,got=0;
const st=document.getElementById("st"),list=document.getElementById("list"),go=document.getElementById("go");
function setSt(t,c){st.textContent=t;st.className=c||"";}
async function step(){
  if(!run)return;
  try{
    const r=await fetch("/api/youtube/chat-test?step=1&v="+encodeURIComponent(vid)+"&c="+encodeURIComponent(cont)+"&ver="+encodeURIComponent(ver)+"&key="+encodeURIComponent(key),{cache:"no-store"});
    const j=await r.json();
    if(!j.ok){setSt("안 됨: "+(j.reason||r.status),"bad");run=false;go.textContent="시작";go.className="";return;}
    cont=j.cont;ver=j.ver;key=j.key;
    const now=Date.now();
    for(const m of j.items){ if(seen.has(m.id))continue; seen.add(m.id);
      const lag=Math.max(0,(now-Date.parse(m.at))/1000); got++;
      const d=document.createElement("div");d.className="m";
      d.innerHTML='<span class="lag'+(first?'':(lag<6?' fast':''))+'">'+(first?'(지난 글)':lag.toFixed(1)+'초 늦게')+'</span><b></b><span></span>';
      d.querySelector("b").textContent=(m.owner?"👑 ":"")+m.name;d.querySelector("span:last-child").textContent=m.text;
      list.prepend(d);
    }
    first=false;
    setSt("● 받는 중 · 받은 글 "+got+"개","ok");
    if(!cont){setSt("방송이 끝났어요","bad");run=false;return;}
    setTimeout(step,j.waitMs||1500);
  }catch(e){setSt("오류: "+e,"bad");setTimeout(step,3000);}
}
go.onclick=()=>{
  if(run){run=false;go.textContent="시작";go.className="";setSt("멈춤");return;}
  vid=document.getElementById("u").value.trim(); if(!vid)return;
  cont="";ver="";key="";seen=new Set();first=true;got=0;list.innerHTML="";
  run=true;go.textContent="멈춤";go.className="stop";setSt("연결 중…");step();
};
</script></body></html>`;

export async function GET(request: NextRequest) {
  const session = await verifyAdminSessionFromRequest(request);
  if (!session) return new NextResponse("관리자 로그인이 필요해요. 관리자 페이지에 로그인한 크롬에서 열어 주세요.", { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const sp = request.nextUrl.searchParams;
  if (sp.get("step") !== "1") return new NextResponse(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  const vid = extractVideoId(sp.get("v") || "");
  if (!vid) return NextResponse.json({ ok: false, reason: "영상 주소를 못 읽었어요" });
  const r = await scrapeStep(vid, sp.get("c") || "", sp.get("ver") || "", sp.get("key") || "");
  return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
}
