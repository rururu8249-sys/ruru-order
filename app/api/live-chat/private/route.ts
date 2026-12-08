import {adminTestChatRow} from "@/lib/adminTestChat";
import {publicChatRow} from '@/lib/chatPresentation';
import { NextRequest, NextResponse } from "next/server";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { getServiceClient } from "@/lib/youtube";
import { CHAT_TEMP_ID_BASE, parseChatMessage } from "@/lib/liveChat";
import { CHAT_SESSION_COOKIE, CHAT_STAFF_SESSION_AGE, chatCookieOptions, chatIdentityFromRequest, sameChatOrigin, signChatIdentity, verifiedChatRole } from "@/lib/liveChatSession";
import { memberRoleOf } from "@/lib/liveMemberRoles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie, X-Chat-Account, X-Chat-Session" } });
const fail = (message: string, status: number) => json({ ok: false, message }, status);
const columns = "id, broadcast_id, nickname, body, created_at, hidden_at, badge, pinned_at, avatar_url, public_avatar_id, public_avatar_version, public_avatar_key, bot_ref";

export async function GET(request: NextRequest) {
  const bc = request.nextUrl.searchParams.get("bc") || "";
  if (!UUID.test(bc)) return fail("방송 정보가 없어요.", 400);
  try {
    const identity = chatIdentityFromRequest(request);
    const admin = await verifyAdminSessionFromRequest(request);
    // [2026-12-09 동쓰 「PC 에 유튜브 채팅창·자주 쓰는 말이 안 나와」] 본인 확인(7일)이 지나면 권한이 조용히 사라졌음 →
    //   방송 화면 권한 표에 있는 계정이면 «다시 본인 확인» 안내를 띄우도록 staff 만 알려 줌(권한 내용·글은 안 줌)
    if (!identity && !admin) {
      const k = (request.nextUrl.searchParams.get("k") || "").trim();
      const staff = /^\d+$/.test(k) ? Boolean((await memberRoleOf(getServiceClient(), k))?.perms?.length) : false;
      return json({ ok: false, staff, message: "내 글 삭제와 삭제글 확인은 카카오 본인 확인 후 사용할 수 있어요." }, 401);
    }
    const sb = getServiceClient();
    const role = admin ? { isOwner: true, isMod: true, isManager: true, seeTest: true, persona: true } : await verifiedChatRole(sb, identity);
    // [2026-11-15] [테스트] 표시 = 방송 화면 권한 「테스트 표시 보기」(총관리자·방송 진행·관리자 시험 계정 포함)
    const seeTest = role.seeTest;
    // [2026-11-15 15:13 사장님 「연습은 실전처럼 — 일반 계정 손님 화면에도」] 관리자 «구매 얘기 모든 손님 화면에 보이기» 스위치
    const memoryPublic = await sb.from("settings").select("value").eq("key","live_automation_memory_public").maybeSingle().then(r=>String((r.data as {value?:unknown}|null)?.value??"").includes("on"),()=>false);
    const [own, deleted, hidden, commands, photos, testRows] = await Promise.all([
      identity ? sb.from("live_chat_messages").select("id").eq("broadcast_id", bc).eq("kakao_id", identity.sub).is("hidden_at", null).order("id", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
      role.isMod ? sb.from("live_chat_messages").select(columns).eq("broadcast_id", bc).eq("hidden_by", "author").not("hidden_at", "is", null).order("id", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
      sb.from("live_chat_messages").select("id").eq("broadcast_id", bc).not("hidden_at", "is", null).order("id", { ascending: false }).limit(200),
      identity ? sb.from("live_chat_messages").select(columns).eq("broadcast_id", bc).eq("kakao_id", identity.sub).eq("hidden_by", "command").not("hidden_at", "is", null).order("id", { ascending: false }).limit(200) : Promise.resolve({ data: [], error: null }),
      role.isManager ? sb.from("live_chat_messages").select("id, avatar_url").eq("broadcast_id",bc).is("automation_actor_id",null).or("badge.is.null,badge.neq.bot").order("id",{ascending:false}).limit(200) : Promise.resolve({data:[],error:null}),
      seeTest ? sb.from("live_chat_messages").select("id,nickname,body,badge,bot_ref,automation_actor_id,avatar_url").eq("broadcast_id",bc).is("hidden_at",null).or("automation_actor_id.not.is.null,avatar_url.eq.autotest").order("id",{ascending:false}).limit(200) : Promise.resolve({data:[],error:null}),
    ]);
    if (photos.error || testRows.error) return fail("프로필을 불러오지 못했어요.",503);
    const testMessages=seeTest?Object.fromEntries((testRows.data||[]).filter(r=>Boolean(r.automation_actor_id)||r.avatar_url==="autotest").map(r=>{const m=adminTestChatRow(r);return [r.id,{nickname:m.nickname,body:m.body}];})):{};
    const avatars=role.isManager?Object.fromEntries((photos.data||[]).filter(r=>/^https:\/\//.test(String(r.avatar_url||""))).map(r=>[r.id,r.avatar_url])):{};
    if (own.error || deleted.error || hidden.error || commands.error) return fail("채팅 권한 정보를 불러오지 못했어요.", 503);
    // Only this authenticated response may contain original deleted bodies.
    const deletedMessages = (deleted.data ?? []).map(row => {
      const message = parseChatMessage({ ...row, hidden_at: null, pinned_at: null });
      return message ? { ...message, deletedByAuthor: true } : null;
    }).filter(Boolean);
    const commandMessages = (commands.data ?? []).map(row => parseChatMessage(role.isMod ? { ...row, hidden_at: null, pinned_at: null } : publicChatRow({ ...row, hidden_at: null, pinned_at: null }))).filter(Boolean);
    const body = { ok: true, verified: Boolean(identity), canReviewDeleted: role.isMod, perms: admin ? null : { owner: role.isOwner, host: role.isManager, moderate: role.isMod, test: role.seeTest, persona: role.persona, memory: Boolean(role.memory), phrases: Boolean(role.phrases), accept: Boolean(role.accept) }, memoryPublic, avatars, testMessages, ownIds: (own.data ?? []).map(r => r.id), hiddenIds: (hidden.data ?? []).map(r => r.id), deletedMessages, commandMessages };
    const response = json(body);
    // [2026-12-09] 방송 일을 돕는 계정(권한 하나라도)은 화면을 쓰는 동안 본인 확인을 30일로 계속 늘림 — 같은 값으로 다시 서명
    const staffRole = !admin && identity && (role.isOwner || role.isManager || role.isMod || role.seeTest || role.persona || ("phrases" in role && role.phrases) || ("accept" in role && role.accept));
    if (staffRole && identity) try { response.cookies.set(CHAT_SESSION_COOKIE, signChatIdentity({ sub: identity.sub, phone: identity.phone, nonce: identity.nonce }, CHAT_STAFF_SESSION_AGE), chatCookieOptions(CHAT_STAFF_SESSION_AGE)); } catch { /* 늘리기 실패해도 권한 응답은 그대로 */ }
    return response;
  } catch { return fail("채팅 권한을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.", 503); }
}

export async function DELETE(request: NextRequest) {
  if (!sameChatOrigin(request)) return fail("잘못된 요청입니다.", 403);
  const identity = chatIdentityFromRequest(request);
  if (!identity) return fail("카카오 본인 확인 후 내 글을 삭제할 수 있어요.", 401);
  try {
    const raw = await request.json();
    const id = Number(raw.messageId);
    const bc = String(raw.bc || "");
    if (!Number.isSafeInteger(id) || id <= 0 || id >= CHAT_TEMP_ID_BASE || !UUID.test(bc)) return fail("글 번호를 확인해 주세요.", 400);
    const sb = getServiceClient();
    const found = await sb.from("live_chat_messages").select("id, hidden_at, badge").eq("id", id).eq("broadcast_id", bc).eq("kakao_id", identity.sub).maybeSingle();
    if (found.error) return fail("글을 확인하지 못했어요.", 503);
    if (!found.data || found.data.badge === "bot") return fail("본인이 쓴 글만 삭제할 수 있어요.", 403);
    if (!found.data.hidden_at) {
      const saved = await sb.from("live_chat_messages").update({ hidden_at: new Date().toISOString(), hidden_by: "author", pinned_at: null })
        .eq("id", id).eq("broadcast_id", bc).eq("kakao_id", identity.sub).is("hidden_at", null);
      if (saved.error) return fail("삭제하지 못했어요. 다시 시도해 주세요.", 503);
    }
    return json({ ok: true, message: "내 글을 삭제했어요." });
  } catch { return fail("삭제하지 못했어요.", 503); }
}
