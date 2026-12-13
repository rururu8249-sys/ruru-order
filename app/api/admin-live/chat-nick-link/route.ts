import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { paidGroupRowIds } from "@/lib/chatNickLink";

// [2026-11-29 사장님 「닉네임 바꿨다는데 연결해 주는 기능 · 연결하면 사이트 닉네임도 유튜브와 같게」]
//   채팅 기록 창에서 «이 채팅 닉네임 = 이 주문 손님»이라고 연결하면:
//   ① 회원정보(customers.youtube_nickname)를 유튜브 채팅 닉네임으로 바꾸고 변경 이력을 남김
//   ② 그 손님 주문서 닉네임을 같이 바꿈
//   [2026-12-13 사장님 「입금확인 매칭 전에 연결하면 안 바뀜 — 바뀌게」] 입금 전 주문서도 바꿈(11/29 «결제 끝난 것만» 규칙 폐기).
//      자동입금확인은 입금자명=주문 닉네임 완전일치라, 손님이 옛 닉네임으로 입금하면 자동 대신 입금매칭 «추천»으로 뜸(잘못 연결되는 일은 없음).
//   돈·금액·상태·입금·포인트 칸 무접촉. 관리자 로그인 + same-origin.

export const dynamic = "force-dynamic";

const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status });
const text = (v: unknown) => String(v ?? "").trim();
const digits = (v: unknown) => String(v ?? "").replace(/[^0-9]/g, "");

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE || "";
  if (!url || !key) throw new Error("Supabase 관리자 환경변수가 설정되지 않았습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function phoneVariants(d: string): string[] {
  const set = new Set<string>([d]);
  if (d.length === 11) set.add(`${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`);
  else if (d.length === 10) {
    set.add(`${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`);
    if (d.startsWith("02")) set.add(`${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`);
  } else if (d.length === 9 && d.startsWith("02")) set.add(`${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`);
  return [...set];
}

type Row = Record<string, unknown>;
const isCanceledRow = (r: Row) => `${text(r.admin_order_status_v2)} ${text(r.order_manage_status)}`.includes("취소") || r.is_deleted === true;

export async function POST(request: NextRequest) {
  try {
    const session = await verifyAdminSessionFromRequest(request);
    if (!session) return fail("관리자 로그인이 필요합니다.", 401);
    if (request.headers.get("origin") !== request.nextUrl.origin) return fail("잘못된 요청입니다.", 403);

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const kakaoId = text(body.kakaoId);
    const phone = digits(body.phone);
    const newNick = text(body.nickname).replace(/^@+/, "").trim();
    if (!newNick) return fail("바꿀 닉네임이 없습니다.");
    if (newNick.length > 40) return fail("닉네임이 너무 깁니다.");
    if (!kakaoId && !phone) return fail("이 주문 손님을 찾을 정보(카카오 계정·전화번호)가 없습니다.");

    const sb = admin();
    const cols = "id, kakao_id, customer_phone, youtube_nickname, customer_history";
    let cur: Row | null = null;
    if (kakaoId) {
      const { data, error } = await sb.from("customers").select(cols).eq("kakao_id", kakaoId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) return fail("회원 조회 실패: " + error.message, 500);
      cur = (data as Row) || null;
    }
    if (!cur && phone) {
      const { data, error } = await sb.from("customers").select(cols).in("customer_phone", phoneVariants(phone)).limit(1).maybeSingle();
      if (error) return fail("회원 조회 실패: " + error.message, 500);
      cur = (data as Row) || null;
    }
    if (!cur) return fail("이 주문 손님의 회원정보를 찾지 못했어요.", 404);

    const oldNick = text(cur.youtube_nickname);
    // 다른 회원이 이미 쓰는 닉네임이면 멈춤(입금 자동매칭이 헷갈림)
    const { data: same, error: sameErr } = await sb.from("customers").select("id, customer_name").eq("youtube_nickname", newNick).neq("id", cur.id as string).limit(3);
    if (sameErr) return fail("닉네임 확인 실패: " + sameErr.message, 500);
    if (Array.isArray(same) && same.length > 0) {
      return fail(`「${newNick}」은(는) 다른 회원이 이미 쓰는 닉네임이라 연결하지 않았어요.`, 409);
    }

    let customerChanged = false;
    if (newNick !== oldNick) {
      const prevHist = Array.isArray(cur.customer_history) ? (cur.customer_history as unknown[]) : [];
      const hist = { field: "youtube_nickname", old_value: oldNick, new_value: newNick, changed_at: new Date().toISOString(), note: "채팅 기록에서 연결" };
      const { error: upErr } = await sb.from("customers").update({ youtube_nickname: newNick, customer_history: [...prevHist, hist] }).eq("id", cur.id as string);
      if (upErr) return fail("회원 닉네임 수정 실패: " + upErr.message, 500);
      customerChanged = true;
    }

    // 결제 끝난 주문서만 표시 닉네임 같이 — 이 회원 카카오 계정 주문 + 지금 전화번호 주문
    const orderCols = "id, order_lookup_code, admin_order_status_v2, order_manage_status, is_deleted, youtube_nickname";
    const rowsById = new Map<string, Row>();
    const ck = text(cur.kakao_id);
    const cp = digits(cur.customer_phone);
    if (ck) {
      const { data, error } = await sb.from("orders").select(orderCols).eq("kakao_id", ck).limit(2000);
      if (error) return NextResponse.json({ ok: true, customerChanged, ordersUpdated: 0, unpaidChanged: 0, warning: "회원 닉네임은 바꿨지만 주문서 조회에 실패했어요: " + error.message });
      for (const r of (data as Row[]) || []) rowsById.set(text(r.id), r);
    }
    if (cp) {
      const { data, error } = await sb.from("orders").select(orderCols).in("customer_phone", phoneVariants(cp)).limit(2000);
      if (error) return NextResponse.json({ ok: true, customerChanged, ordersUpdated: 0, unpaidChanged: 0, warning: "회원 닉네임은 바꿨지만 주문서 조회에 실패했어요: " + error.message });
      for (const r of (data as Row[]) || []) rowsById.set(text(r.id), r);
    }
    const all = [...rowsById.values()];
    const ids = all.filter((r) => r.is_deleted !== true && text(r.youtube_nickname) !== newNick).map((r) => text(r.id)).filter(Boolean);
    const paidSet = new Set(paidGroupRowIds(all));
    // 바뀐 입금 전 주문서 수(안내용)
    const unpaidCodes = new Set(all.filter((r) => ids.includes(text(r.id)) && !paidSet.has(text(r.id)) && !isCanceledRow(r)).map((r) => text(r.order_lookup_code) || text(r.id)));

    let ordersUpdated = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200);
      const { error } = await sb.from("orders").update({ youtube_nickname: newNick }).in("id", part);
      if (error) {
        return NextResponse.json({ ok: true, customerChanged, ordersUpdated, unpaidChanged: unpaidCodes.size, warning: "회원 닉네임은 바꿨지만 주문서 일부를 못 바꿨어요: " + error.message });
      }
      ordersUpdated += part.length;
    }

    return NextResponse.json({ ok: true, customerChanged, oldNick, newNick, ordersUpdated, unpaidChanged: unpaidCodes.size });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), 500);
  }
}
