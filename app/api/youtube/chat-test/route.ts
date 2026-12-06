// app/api/youtube/chat-test — [2026-12-07 00:30 사장님 「지금 테스트 할 수 있냐」] 유튜브 채팅 가져오기 «지금» 시험 화면(관리자만, DB 쓰기 0)
//   GET (아무 값 없이) → 시험 화면 HTML. 영상 주소를 넣고 시작하면 화면이 1~2초마다 ?step=1 로 서버를 불러
//   서버(Vercel)가 유튜브 채팅을 읽어 온 글을 «몇 초 늦게 왔는지»와 함께 위에서부터 보여줌. 사이트 채팅·DB 는 건드리지 않음.
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { extractVideoId, getServiceClient, readSetting, writeSetting } from "@/lib/youtube";
import { parseYtTestWatch, ytTestWatchActive, YT_TEST_BROADCAST_ID, YT_TEST_WATCH_KEY } from "@/lib/ytTestWatch";
import { mergeEmojiMap, scrapeStep } from "@/lib/youtubeChatScrape";
import { emojiImagesOf, YT_STANDARD_EMOJI_OWNER } from "@/lib/youtubeChatScrapeCore";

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
<div id="st">대기 중</div>
<div style="margin:12px 0 16px;padding:12px;border:1px solid #ddd;border-radius:12px;background:#fff">
<div style="font-weight:700;font-size:15px;margin-bottom:4px">주문서 사이트에서 실제 방송처럼 보기 (관리자만)</div>
<div style="color:#666;font-size:13px;line-height:1.5;margin-bottom:8px">위 칸의 라이브 주소로 «관리자만 보이는 시험 방송»을 켜요. 손님 화면은 그대로예요. 켜고 1분 안에 유튜브 채팅이 사이트 채팅으로 들어오기 시작해요. 60분 뒤 저절로 꺼져요.</div>
<div class="row"><button id="tw">시험 방송 켜기</button><button id="tws" class="stop">끄기</button></div>
<div id="twst" style="margin-top:8px;font-size:14px"></div></div>
<div id="list"></div></div>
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
const tw=document.getElementById("tw"),tws=document.getElementById("tws"),twst=document.getElementById("twst");
async function twPost(action){
  const url=document.getElementById("u").value.trim();
  if(action==="start"&&!url){twst.textContent="위 칸에 라이브 주소를 먼저 넣어 주세요";return;}
  twst.textContent="처리 중…";
  const r=await fetch("/api/youtube/chat-test",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,url})});
  const j=await r.json().catch(()=>({}));
  if(!j.ok){twst.textContent="안 됨: "+(j.reason||r.status);return;}
  if(action==="start"){const link=location.origin+"/order?yttest=1";twst.innerHTML='켜졌어요 ('+new Date(j.until).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"})+'까지). 관리자 로그인된 폰/PC에서 이 주소를 여세요:<br><a href="'+link+'" target="_blank" style="font-weight:700;word-break:break-all">'+link+'</a>';}
  else twst.textContent="껐어요. 시험 채팅도 지웠어요.";
}
tw.onclick=()=>twPost("start");tws.onclick=()=>twPost("stop");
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
  // 주문서 화면(관리자만)이 묻는 «시험 방송» — 켜져 있으면 방송 ON 처럼 보일 최소 정보
  if (sp.get("broadcast") === "1") {
    const tw = parseYtTestWatch(await readSetting(getServiceClient(), YT_TEST_WATCH_KEY));
    if (!ytTestWatchActive(tw)) return NextResponse.json({ ok: true, broadcast: null }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ ok: true, broadcast: { id: YT_TEST_BROADCAST_ID, status: "ON", public_title: "[시험] 유튜브 채팅 합치기", admin_subtitle: "", youtube_live_url: tw!.videoUrl, youtube_live_enabled: true, order_form_enabled: false, widget_card_enabled: false, is_deleted: false, started_at: new Date(tw!.until - 60 * 60_000).toISOString(), __ytTest: true } }, { headers: { "Cache-Control": "no-store" } });
  }
  if (sp.get("step") !== "1") return new NextResponse(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  const vid = extractVideoId(sp.get("v") || "");
  if (!vid) return NextResponse.json({ ok: false, reason: "영상 주소를 못 읽었어요" });
  const r = await scrapeStep(vid, sp.get("c") || "", sp.get("ver") || "", sp.get("key") || "");
  return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
}


// 시험 방송 켜기/끄기 — 관리자·같은 사이트에서만. 켤 때·끌 때 지난 시험 채팅(가짜 방송 번호)을 지움 → 다른 방송 글이 남지 않게
export async function POST(request: NextRequest) {
  const session = await verifyAdminSessionFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, reason: "관리자 로그인이 필요해요" }, { status: 401 });
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return NextResponse.json({ ok: false, reason: "다른 사이트 요청" }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; url?: string; emojis?: unknown };
  const sb = getServiceClient();
  const wipe = async () => {
    await sb.from("live_chat_messages").delete().eq("broadcast_id", YT_TEST_BROADCAST_ID);
    await sb.from("youtube_chat_log").delete().eq("broadcast_id", YT_TEST_BROADCAST_ID);
  };
  // [2026-12-07 01:15 사장님 「이모지 위에 마우스 올리면 이름 나오잖아 — 미리 다 저장」] 로그인한 유튜브 채팅 화면의 이모지 고르기 목록 전체를
  //   관리자 화면이 받아 한 번에 저장(서버는 로그인 없이 읽어 목록 전체를 못 받음). 이름·그림 주소 모양 검사 후 기존 표에 더함
  if (body.action === "emoji-import") {
    const list = Array.isArray(body.emojis) ? (body.emojis as unknown[]).slice(0, 3000) : [];
    const add: Record<string, string> = {};
    for (const e of list) emojiImagesOf([{ emoji: e as never }], add);
    await mergeEmojiMap(sb, add);
    // 손님 고르기 목록 = 유튜브 기본 묶음만, 유튜브 고르기 순서 그대로
    const picker: string[] = [];
    for (const e of list as Array<{ emojiId?: unknown; shortcuts?: unknown }>) {
      const name = Array.isArray(e?.shortcuts) ? String(e.shortcuts[0] || "") : "";
      if (String(e?.emojiId || "").startsWith(YT_STANDARD_EMOJI_OWNER) && add[name] && !picker.includes(name)) picker.push(name);
    }
    if (picker.length) await writeSetting(sb, "yt_emoji_picker", JSON.stringify(picker));
    return NextResponse.json({ ok: true, saved: Object.keys(add).length, picker: picker.length });
  }
  if (body.action === "stop") {
    await writeSetting(sb, YT_TEST_WATCH_KEY, JSON.stringify({ videoUrl: "", until: 0 }));
    await wipe();
    return NextResponse.json({ ok: true });
  }
  if (body.action === "start") {
    const url = String(body.url || "").trim();
    if (!extractVideoId(url)) return NextResponse.json({ ok: false, reason: "영상 주소를 못 읽었어요" });
    await wipe();
    // 사이트 채팅 사진 표(live_chat_public_profiles)가 «방송 표에 있는 방송»만 받아서, 숨김 방송 한 줄을 둠(삭제 표시·OFF → 손님·목록·정산엔 안 나옴)
    await sb.from("broadcasts").upsert({ id: YT_TEST_BROADCAST_ID, public_title: "[시험] 유튜브 채팅 합치기(관리자 시험 방송·삭제 표시)", status: "OFF", is_deleted: true, delete_memo: "관리자 시험 방송용 숨김 방송 — 지우지 말 것" }, { onConflict: "id", ignoreDuplicates: true });
    const until = Date.now() + 60 * 60_000;
    await writeSetting(sb, YT_TEST_WATCH_KEY, JSON.stringify({ videoUrl: url, until }));
    return NextResponse.json({ ok: true, until });
  }
  return NextResponse.json({ ok: false, reason: "알 수 없는 요청" }, { status: 400 });
}
