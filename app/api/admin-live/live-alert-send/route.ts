import { affordableAlertCount, alertFitSummary } from "@/lib/solapiBalanceFit";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { SolapiMessageService } from "solapi";
import { createHmac } from "node:crypto";
import { selectAlertRecipients, sealAlertSelection, readAlertSelection, ALERT_SELECTION_POLICY } from "@/lib/liveAlertSelection";
import { readLiveAlertBlockPhones } from "@/lib/liveAlertBlockServer";
import { LIVE_ALERT_TEMPLATES_KEY, parseLiveAlertTemplates, resolveLiveAlertTemplateId } from "@/lib/liveAlertTemplates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL 없음");
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY 없음");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function normalizePhone(v: unknown): string {
  return String(v ?? "").replace(/[^0-9]/g, "");
}

function maskPhone(p: string): string {
  return p.length >= 8 ? `${p.slice(0, 3)}****${p.slice(-4)}` : p;
}

// 발송 대상 모드:
//   - "optin": 방송알림 신청(live_alert_optin=true) 회원만  (안전, 기본값)
//   - "all"  : 전체 회원 (신청 안 한 사람 포함) — 동의 미확인자에게 발송 = 카카오 채널 제재 위험
// 어느 모드든 "이 방송에서 이미 받은 사람"은 자동 제외(증분 발송). 재발송해도 중복 안 감.
type SendMode = "optin" | "all" | "priority";

export async function POST(request: NextRequest) {
  try {
    const session = await verifyAdminSessionFromRequest(request);
    if (!session) return NextResponse.json({ ok: false, error: "권한 없음" }, { status: 401 });

    const apiKey = process.env.SOLAPI_API_KEY;
    const apiSecret = process.env.SOLAPI_API_SECRET;
    const pfId = process.env.SOLAPI_PF_ID;
    const envTemplateId = process.env.SOLAPI_TEMPLATE_ID;
    const sender = process.env.SOLAPI_SENDER;
    if (!apiKey || !apiSecret || !pfId || !sender) {
      return NextResponse.json({ ok: false, error: "SOLAPI 환경변수 누락(KEY/SECRET/PF_ID/SENDER)" }, { status: 500 });
    }

    const body = await request.json().catch(() => ({} as any));
    const baseBroadcastId = String(body?.broadcastId ?? "").trim();
    // [2026-11-09 사장님 「오전에 켰다 쉬고 저녁에 다시 시작 — 알림 재전송이 안 된다」] 같은 방송이라도 «오늘 다시 알림»(again)이면
    //   받은 사람 기록을 «방송id#again-날짜» 따로 둬서 오늘 한 번 더 보낼 수 있게. 같은 날 다시 알림도 두 번째부턴 이미 받은 사람 제외(중복 방지 그대로).
    const againDay = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const broadcastId = baseBroadcastId && body?.again === true ? `${baseBroadcastId}#again-${againDay}` : baseBroadcastId;
    const dryRun = body?.dryRun === true;
    const mode: SendMode = body?.mode === "priority" ? "priority" : body?.mode === "all" ? "all" : "optin";
    const actor = String((session as any)?.sub ?? (session as any)?.name ?? "admin");
    if (!baseBroadcastId) return NextResponse.json({ok:false,error:"현재 방송을 선택해 주세요."},{status:400});

    const supabase = getSupabaseAdmin();
    // [2026-11-02] 발송 창에서 고른 템플릿 — 저장된 목록(+ Vercel 기존 템플릿)에 있는 것만. 안 고르면 기본값.
    //   설정을 못 읽으면 예전처럼 Vercel 템플릿만(고른 다른 ID 는 목록 확인이 안 되니 거절).
    let tplRaw:unknown=null;
    try{const {data:tplRows}=await supabase.from("settings").select("value").eq("key",LIVE_ALERT_TEMPLATES_KEY).limit(1);tplRaw=Array.isArray(tplRows)&&tplRows[0]?tplRows[0].value:null;}catch{tplRaw=null;}
    const templateId=resolveLiveAlertTemplateId(parseLiveAlertTemplates(tplRaw),envTemplateId,body?.templateId);
    if(!templateId)return NextResponse.json({ok:false,error:"알림톡 템플릿을 확인할 수 없어요. 설정 › 카톡 알림 › 방송 알림 템플릿을 확인해 주세요. 발송하지 않았습니다."},{status:400});
    const {data:broadcast,error:broadcastError}=await supabase.from("broadcasts").select("id,status").eq("id",baseBroadcastId).maybeSingle();
    if(broadcastError||!broadcast||String(broadcast.status).toUpperCase()!=="ON")return NextResponse.json({ok:false,error:"진행 중인 방송을 확인할 수 없습니다. 발송하지 않았습니다."},{status:409});

    // 이 방송에서 이미 받은 사람(성공 기록) — 증분 발송을 위해 제외 목록으로 사용
    // [2026-11-08 사장님 「솔라피 잔액 부족으로 실패했는데 다시 보낼 수가 없다」] 실패(fail)·예약만 남은(pending) 줄은
    //   «받은 사람»이 아니다 → status=success 만 센다. (예전엔 전부 세서 실패한 4,145명이 「이미 받음」으로 잠겼음)
    const received = new Set<string>();
    if (broadcastId) {
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("live_alert_recipients")
          .select("customer_phone")
          .eq("broadcast_id", broadcastId)
          .eq("status", "success")
          .order("id")
          .range(from, from + 999);
        if (error) return NextResponse.json({ok:false,error:"중복 발송 기록을 확인하지 못했습니다. 발송하지 않았습니다."},{status:503});
        if (!data || data.length === 0) break;
        for (const r of data) {
          const p = normalizePhone((r as any).customer_phone);
          if (p) received.add(p);
        }
        if (data.length < 1000) break;
      }
    }

    // [2026-11-01] 사장님이 «계속 제외»한 회원 — 어느 모드에서도 후보에서 뺀다. 못 읽으면 안 보낸다.
    let blocked: Set<string>;
    try { blocked = await readLiveAlertBlockPhones(supabase); }
    catch { return NextResponse.json({ok:false,error:"발송 제외 명단을 읽지 못했습니다. 발송하지 않았습니다."},{status:503}); }
    const blockedHit = new Set<string>();
    const customerIdByPhone = new Map<string, string>();
    // [2026-12-08 사장님 「차단된 회원들은 자동으로 알림 쏘는 거에서 제외」] 사이트 차단 회원(회원 차단 표시 + 전화번호 차단 목록)도
    //   «계속 제외»와 똑같이 모든 모드·직접 포함·이미 뽑은 명단에서 뺀다. 차단 목록을 못 읽으면 안 보낸다.
    const isBlockedFlag = (v: unknown) => ["true", "t", "y", "1"].includes(String(v ?? "").trim().toLowerCase());
    const siteBlocked = new Set<string>();
    const siteBlockedHit = new Set<string>(); // 이번 후보였을 차단 회원(화면 「차단 회원 N」)
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("customer_phone_blocks").select("phone,is_blocked").eq("is_blocked", true).order("phone").range(from, from + 999);
      if (error) return NextResponse.json({ ok: false, error: `차단 회원 명단을 읽지 못했습니다(${error.message}). 발송하지 않았습니다.` }, { status: 503 });
      for (const r of data || []) { const p = normalizePhone((r as any).phone); if (p) siteBlocked.add(p); }
      if (!data || data.length < 1000) break;
    }

    // 후보 회원(모드별) — 전화번호 + 이름(미리보기용)
    const candidates = new Map<string, string>(); // phone -> name
    const customerRows: any[] = [];
    for (let from = 0; ; from += 1000) {
      const q = supabase.from("customers").select("id,customer_phone,customer_name,live_alert_optin,live_alert_optin_at,is_blocked").order("id").range(from, from + 999);
      const { data, error } = await q;
      if (error) return NextResponse.json({ ok: false, error: `고객 조회 실패: ${error.message}` }, { status: 500 });
      if (!data || data.length === 0) break;
      for (const row of data) {
        const p = normalizePhone((row as any).customer_phone);
        if (p && isBlockedFlag((row as any).is_blocked)) siteBlocked.add(p);
        if (siteBlocked.has(p)) { if (mode === "all" || row.live_alert_optin === true) siteBlockedHit.add(p); continue; }
        if (blocked.has(p)) { if (mode === "all" || row.live_alert_optin === true) blockedHit.add(p); continue; }
        customerRows.push(row);
        if (p && !customerIdByPhone.has(p)) customerIdByPhone.set(p, String((row as any).id ?? ""));
        if (/^01[016789]\d{7,8}$/.test(p) && (mode === "all" || row.live_alert_optin === true) && !candidates.has(p)) candidates.set(p, String((row as any).customer_name ?? ""));
      }
      if (data.length < 1000) break;
    }

    // 차단 회원은 «계속 제외»와 같은 자리(blocked)에 합쳐 아래 모든 경로에서 빠지게 한다.
    for (const p of siteBlocked) { if (candidates.has(p)) siteBlockedHit.add(p); blocked.add(p); candidates.delete(p); }
    for (let i = customerRows.length - 1; i >= 0; i--) if (siteBlocked.has(normalizePhone(customerRows[i].customer_phone))) customerRows.splice(i, 1);
    // 대상 = 후보 − 이미 받은 사람
    // Explicit OFF wins if old duplicate customer records disagree.
    if(mode!=="all")for(const c of customerRows)if(c.live_alert_optin===false)candidates.delete(normalizePhone(c.customer_phone));
    let targets = Array.from(candidates.keys()).filter((p) => !received.has(p));
    let selected: ReturnType<typeof selectAlertRecipients> = [];
    let members: ReturnType<typeof selectAlertRecipients> = [];
    const memberId=(phone:string)=>createHmac("sha256",apiSecret).update(`recipient:${broadcastId}:${actor}:${phone}`).digest("base64url");
    const manualIds=new Set<string>();
    const excludedIds=new Set<string>();
    if(dryRun){
      for(const [key,set] of [["includeIds",manualIds],["excludeIds",excludedIds]] as const){
        const ids=body[key]??[];
        if(!Array.isArray(ids)||ids.length>10000||ids.some((id:unknown)=>typeof id!=="string"||id.length>100))return NextResponse.json({ok:false,error:"잘못된 회원 선택입니다."},{status:400});
        ids.forEach((id:string)=>set.add(id));
      }
      // 계속 제외된 회원은 «직접 포함»해도 빠진다(오류 대신 조용히 뺌)
      for(const p of blocked)manualIds.delete(memberId(p));
    }
    if(mode==="priority"&&dryRun){
      const limit=Number(body.limit),orderDays=Number(body.orderDays),recentDays=Number(body.recentDays);
      if(!Number.isInteger(limit)||limit<1||limit>10000||[orderDays,recentDays].some(n=>!Number.isInteger(n)||n<1||n>365))return NextResponse.json({ok:false,error:"발송 인원 1~10,000명, 기간 1~365일을 입력해 주세요."},{status:400});
      const orders:any[]=[];
      for(let from=0;;from+=1000){
        const {data,error}=await supabase.from("orders").select("id,customer_phone,phone,created_at,order_status,admin_order_status_v2,is_deleted,is_permanently_deleted,is_test_order").gte("created_at",new Date(Date.now()-orderDays*86400000).toISOString()).order("id").range(from,from+999);
        if(error)return NextResponse.json({ok:false,error:"주문 이력 조회 실패. 발송하지 않았습니다."},{status:503});
        orders.push(...(data||[]));if(!data||data.length<1000)break;
      }
      const options={limit,orderDays,recentDays,now:Date.now()};
      members=selectAlertRecipients(customerRows,orders,received,{...options,includeAllEligible:true});
      const byId=new Map(members.map(p=>[memberId(p.phone),p]));
      if([...manualIds].some(id=>!byId.has(id)||excludedIds.has(id)))return NextResponse.json({ok:false,error:"추가한 회원의 알림 동의 또는 발송 이력이 변경되었습니다. 명단을 다시 확인해 주세요."},{status:409});
      const pinned=[...manualIds].map(id=>byId.get(id)!);
      const cap=Math.floor(limit/20);
      if(pinned.length>limit||pinned.filter(p=>p.orderDays===0).length>cap)return NextResponse.json({ok:false,error:"최대 인원 또는 최근 주문 없는 회원 5% 제한을 초과합니다. 먼저 제외하거나 인원을 늘려주세요."},{status:409});
      if(body.selectionToken){
        let previous;
        try{previous=readAlertSelection(String(body.selectionToken),apiSecret,broadcastId,actor,Date.now());if(previous.mode!==mode||previous.policy!==ALERT_SELECTION_POLICY)throw new Error("선정 기준이 변경되었습니다. 명단을 다시 확인해 주세요.");previous.phones=previous.phones.filter(p=>!blocked.has(p));}
        catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:"명단 확인 실패"},{status:409});}
        const byPhone=new Map(members.map(p=>[p.phone,p]));
        if(previous.phones.some(p=>!byPhone.has(p)))return NextResponse.json({ok:false,error:"동의 또는 발송 이력이 변경되었습니다. 명단을 다시 확인해 주세요."},{status:409});
        selected=previous.phones.filter(p=>!excludedIds.has(memberId(p))&&!manualIds.has(memberId(p))).map(p=>byPhone.get(p)!);
        // [2026-11-08 사장님 「제외했다가 다시 포함 누르는데 왜 그대로야」] 제외 뒤 「다시 뽑기」로 명단이 다시 꽉 찼을 때
        //   「다시 포함」하면 1명 넘침 → 오류 대신 자동으로 뽑힌 맨 뒤(우선순위 낮은) 회원을 빼서 자리를 만든다. 직접 넣은 사람은 안 뺀다.
        const zeroOf=(list:typeof selected)=>list.filter(p=>p.orderDays===0).length;
        while(pinned.length+selected.length>limit&&selected.length)selected.pop();
        while(zeroOf(pinned)+zeroOf(selected)>cap){const i=selected.map(p=>p.orderDays===0).lastIndexOf(true);if(i<0)break;selected.splice(i,1);}
        selected=[...pinned,...selected];
      }else{
        const blocked=new Set([...received,...members.filter(p=>excludedIds.has(memberId(p.phone))||manualIds.has(memberId(p.phone))).map(p=>p.phone)]);
        const automatic=selectAlertRecipients(customerRows,orders,blocked,options);
        let slots=limit-pinned.length,zeroSlots=cap-pinned.filter(p=>p.orderDays===0).length;
        selected=[...pinned];
        for(const p of automatic){if(!slots)break;if(p.orderDays===0&&!zeroSlots)continue;selected.push(p);slots--;if(p.orderDays===0)zeroSlots--;}
      }
      if(selected.length>limit||selected.filter(p=>p.orderDays===0).length>cap)return NextResponse.json({ok:false,error:"정원입니다. 먼저 회원을 제외하거나 발송 인원을 늘려주세요. 최근 주문 없는 회원은 최대 5%입니다."},{status:409});
      targets=selected.map(p=>p.phone);
    }
    if(dryRun&&mode!=="priority"){
      members=selectAlertRecipients(customerRows,[],received,{limit:10000,orderDays:90,recentDays:30,now:Date.now(),includeAllEligible:true});
      const byId=new Map(members.map(p=>[memberId(p.phone),p]));
      if([...manualIds].some(id=>!byId.has(id)||excludedIds.has(id)))return NextResponse.json({ok:false,error:"추가할 수 없는 회원입니다. 알림 동의와 발송 이력을 확인해 주세요."},{status:409});
      if(body.selectionToken){
        try{const previous=readAlertSelection(String(body.selectionToken),apiSecret,broadcastId,actor,Date.now());previous.phones=previous.phones.filter(p=>!blocked.has(p));if(previous.mode!==mode||previous.phones.some(p=>!targets.includes(p)))throw new Error("동의 또는 발송 이력이 변경되었습니다. 명단을 다시 확인해 주세요.");targets=previous.phones;}
        catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:"명단 확인 실패"},{status:409});}
      }
      targets=[...new Set([...targets.filter(p=>!excludedIds.has(memberId(p))),...[...manualIds].map(id=>byId.get(id)!.phone)])];
    }
    if(!dryRun){
      let manifest;
      try{manifest=readAlertSelection(String(body.selectionToken||""),apiSecret,broadcastId,actor,Date.now());if(manifest.mode!==mode)throw new Error("발송 설정이 변경되었습니다. 명단을 다시 확인해 주세요.");}
      catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:"명단 확인 실패"},{status:409});}
      if(mode==="priority"&&manifest.policy!==ALERT_SELECTION_POLICY)return NextResponse.json({ok:false,error:"선정 기준이 변경되었습니다. 대상 선정 / 다시 뽑기를 눌러 명단을 확인해 주세요. 발송하지 않았습니다."},{status:409});
      // 미리보기 뒤에 «계속 제외»된 회원은 빼고 보낸다(다른 사람으로 채우지 않음)
      manifest.phones=manifest.phones.filter(p=>!blocked.has(p));
      const eligible=new Set(targets);
      // Never replace removed recipients with newly selected people behind the operator's back.
      if(manifest.phones.some(p=>!eligible.has(p)))return NextResponse.json({ok:false,error:"동의 또는 발송 이력이 변경되었습니다. 명단을 다시 확인해 주세요."},{status:409});
      targets=manifest.phones;
    }
    const targetCount = targets.length;
    const candidateCount = candidates.size;
    const receivedCount = received.size;

    if (dryRun) {
      if(targets.length>10000)return NextResponse.json({ok:false,error:"대상이 10,000명을 초과합니다. 인원 제한 모드를 사용해 주세요."},{status:400});
      const details=new Map(selected.map(s=>[s.phone,s]));
      const sample = targets.map((p) => {
        const detail=details.get(p);
        return {id:memberId(p),cid:customerIdByPhone.get(p)||"",manual:manualIds.has(memberId(p)),name:candidates.get(p)||"",phone:maskPhone(p),...(detail?{orderDays:detail.orderDays,recent:detail.recent}:{})};
      });
      const selectionToken=sealAlertSelection({broadcastId,actor,mode,policy:ALERT_SELECTION_POLICY,phones:targets,expires:Date.now()+15*60000},apiSecret);
      const selectionGroups=mode==="priority"?{
        frequent:selected.filter(p=>p.orderDays>=2).length,
        newBuyer:selected.filter(p=>p.orderDays===1).length,
        noRecentOrders:selected.filter(p=>p.orderDays===0).length,
        noRecentOrdersMax:Math.floor(Number(body.limit)/20),
      }:undefined;
      return NextResponse.json({ ok: true, dryRun: true, mode, candidateCount, receivedCount, blockedCount: blockedHit.size, siteBlockedCount: siteBlockedHit.size, targetCount, sample, selectionToken, selectionGroups, members:members.map(p=>({id:memberId(p.phone),cid:customerIdByPhone.get(p.phone)||"",name:p.name,phone:maskPhone(p.phone),orderDays:p.orderDays,recent:p.recent})) });
    }

    if (targetCount === 0) {
      return NextResponse.json({
        ok: true,
        mode,
        targetCount: 0,
        successCount: 0,
        failCount: 0,
        message: receivedCount > 0 ? "이 방송은 대상 전원이 이미 받았습니다." : "발송 대상이 없습니다.",
      });
    }

    // Unique broadcast/phone rows reserve delivery before contacting SOLAPI.
    // Retries and concurrent clicks cannot submit the same recipient twice.
    // [2026-11-08] 예전 실패(fail)·3분 넘게 남은 예약(pending — 서버가 중간에 죽은 흔적) 줄은 지워서 다시 보낼 수 있게.
    //   방금 생긴 pending(동시 클릭)은 그대로 둬 중복 발송을 막는다.
    {
      const stale = new Date(Date.now() - 3 * 60 * 1000).toISOString();
      const { error: e1 } = await supabase.from("live_alert_recipients").delete().eq("broadcast_id", broadcastId).eq("status", "fail");
      const { error: e2 } = await supabase.from("live_alert_recipients").delete().eq("broadcast_id", broadcastId).eq("status", "pending").lt("sent_at", stale);
      if (e1 || e2) return NextResponse.json({ok:false,error:"예전 실패 기록을 정리하지 못했습니다. 발송하지 않았습니다."},{status:503});
    }
    const claimedPhones:string[]=[];
    for(let i=0;i<targets.length;i+=500){
      const {data:claimed,error:claimError}=await supabase.from("live_alert_recipients").upsert(targets.slice(i,i+500).map(p=>({broadcast_id:broadcastId,customer_phone:p,status:"pending"})),{onConflict:"broadcast_id,customer_phone",ignoreDuplicates:true}).select("customer_phone");
      if(claimError)return NextResponse.json({ok:false,error:"발송 예약 기록에 실패했습니다. 발송하지 않았습니다. 일부 예약은 중복 방지를 위해 유지됩니다."},{status:503});
      claimedPhones.push(...(claimed||[]).map(r=>normalizePhone(r.customer_phone)));
    }
    if(!claimedPhones.length)return NextResponse.json({ok:false,error:"이미 발송 처리 중인 명단입니다. 중복 발송하지 않았습니다."},{status:409});

    const messageService = new SolapiMessageService(apiKey, apiSecret);
    const messages = claimedPhones.map((to) => ({
      to,
      from: sender,
      kakaoOptions: { pfId, templateId, variables: {}, disableSms: true },
    }));

    const failedPhones = new Set<string>();
    let status = "success";
    let memo = "";
    const rawResults: any[] = [];
    let fitErr = "";
    try {
      for (let i = 0; i < messages.length; i += 10000) {
        const part = messages.slice(i, i + 10000);
        const r: any = await messageService.send(part as any);
        rawResults.push(r);
        const fl = Array.isArray(r?.failedMessageList) ? r.failedMessageList : [];
        for (const f of fl) {
          const fp = normalizePhone((f as any)?.to);
          if (fp) failedPhones.add(fp);
        }
      }
    } catch (e: any) {
      const firstErr = String(e?.message ?? e).slice(0, 500);
      // [2026-11-09 사장님 「돈이 모자라면 금액에 맞게 발송해줘」] 잔액 부족이면 지금 돈으로 보낼 수 있는 만큼(명단 앞쪽=우선순위 순)만 한 번 더 보낸다.
      const fit = affordableAlertCount(firstErr, messages.length);
      if (fit > 0 && fit < messages.length) {
        const order = new Map(targets.map((p, i) => [p, i] as const));
        const part = [...messages].sort((a, b) => (order.get(a.to) ?? 1e9) - (order.get(b.to) ?? 1e9)).slice(0, fit);
        const sentSet = new Set(part.map((m) => m.to));
        try {
          const r: any = await messageService.send(part as any);
          rawResults.push({ error: firstErr }, r);
          for (const p of claimedPhones) if (!sentSet.has(p)) failedPhones.add(p);
          for (const f of Array.isArray(r?.failedMessageList) ? r.failedMessageList : []) {
            const fp = normalizePhone((f as any)?.to);
            if (fp) failedPhones.add(fp);
          }
          memo = `잔액에 맞춰 ${fit}명만 보냄 · 처음 시도: ${firstErr}`.slice(0, 500);
          fitErr = firstErr;
        } catch (e2: any) {
          status = "fail";
          memo = String(e2?.message ?? e2).slice(0, 500);
          for (const p of claimedPhones) failedPhones.add(p);
          rawResults.push({ error: firstErr }, { error: memo });
        }
      } else {
        status = "fail";
        memo = firstErr;
        for (const p of claimedPhones) failedPhones.add(p);
        rawResults.push({ error: memo });
      }
    }

    const successPhones = claimedPhones.filter((p) => !failedPhones.has(p));
    const successCount = successPhones.length;
    const failCount = claimedPhones.length - successCount;
    if (status !== "fail") status = failCount === 0 ? "success" : successCount === 0 ? "fail" : "partial";

    // [2026-11-08] 못 보낸 사람은 status=fail 로 남긴다(기록은 남고, 다음 발송 때 다시 보낼 수 있음)
    if (broadcastId && failedPhones.size > 0) {
      const failList = Array.from(failedPhones);
      for (let i = 0; i < failList.length; i += 500) {
        const { error: failErr } = await supabase
          .from("live_alert_recipients")
          .update({ status: "fail" })
          .eq("broadcast_id", broadcastId)
          .in("customer_phone", failList.slice(i, i + 500));
        if (failErr) console.warn("[live-alert] 실패 기록 갱신 실패:", failErr.message);
      }
    }

    // 성공한 수신자 기록(증분 발송 근거). 중복은 무시(유니크 인덱스 + ignoreDuplicates). broadcastId 있을 때만.
    if (broadcastId && successPhones.length > 0) {
      for (let i = 0; i < successPhones.length; i += 1000) {
        const rows = successPhones.slice(i, i + 1000).map((p) => ({
          broadcast_id: broadcastId,
          customer_phone: p,
          status: "success",
        }));
        const { error: recErr } = await supabase
          .from("live_alert_recipients")
          .upsert(rows, { onConflict: "broadcast_id,customer_phone" });
        if (recErr) console.warn("[live-alert] 수신자 기록 실패(예약 유지):", recErr.message);
      }
    }

    // 발송 요약 로그(기존 유지)
    const sentBy = String((session as any)?.name ?? (session as any)?.sub ?? (session as any)?.id ?? "admin");
    await supabase.from("live_alert_logs").insert({
      broadcast_id: baseBroadcastId || null,
      template_code: templateId,
      target_count: targetCount,
      success_count: successCount,
      fail_count: failCount,
      status,
      sent_by: sentBy,
      memo: (memo || `mode=${mode}`) + (broadcastId !== baseBroadcastId ? ` again=${againDay}` : ""),
      raw_result: rawResults,
    });

    const fitHint = /^잔액에 맞춰 (\d+)명만 보냄/.exec(memo);
    const failHint = fitHint
      ? `솔라피 돈이 모자라서 지금 돈에 맞춰 ${successCount.toLocaleString()}명에게만 보냈어요(솔라피는 부가세 10%를 더해서 빼 가요). 못 받은 ${failCount.toLocaleString()}명은 충전한 뒤 같은 창에서 다시 발송하면 받아요.`
      : /NotEnoughBalance|잔액/i.test(memo)
      ? `솔라피 잔액이 부족해서 한 명도 못 보냈어요. 솔라피에서 충전한 뒤 「다시 뽑기」 → 발송하면 같은 명단에 다시 보내요. (${memo.replace(/^NotEnoughBalance:\s*/,"").slice(0,120)})`
      : status === "fail"
        ? `발송이 실패했어요: ${memo || "솔라피가 전부 실패로 돌려줬어요"}. 실패한 사람은 「이미 받음」에서 빠지니 원인 해결 후 「다시 뽑기」 → 발송하면 돼요.`
        : status === "partial"
          ? `${failCount}명은 못 보냈어요(실패한 사람은 다음 발송 때 다시 보낼 수 있어요).`
          : undefined;
    const fitInfo = fitErr ? alertFitSummary(fitErr, claimedPhones.length, successCount) : null;
    return NextResponse.json({ ok: status !== "fail", mode, targetCount:claimedPhones.length, successCount, failCount, status, error: failHint, fit: fitInfo });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
  }
}
