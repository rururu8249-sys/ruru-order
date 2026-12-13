// [2026-12-08 사장님 요청] 주문서를 취소한 뒤에 들어온 입금 알림 — 읽기 전용(deposits·orders SELECT 만, 쓰기 0).
//   최근 3일 «주문과 연결 안 된 미확인 입금» 중, 그 입금보다 먼저 만든(2일 안) 취소 주문서와
//   금액이 같고 + 입금자명이 닉네임·이름과 비슷할 때만 후보로 돌려준다(2026-12-13 사장님 기준).
//   같은 손님의 살아 있는 미입금 주문서(같은 금액)가 있으면 그 주문 입금이라 알림 안 함. 판정·매칭·돈 무접촉.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { findCanceledOrderCandidates, type CanceledGroup, type LooseDeposit } from "@/lib/canceledDepositAlert";

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE || "";
  if (!supabaseUrl || !serviceRoleKey) throw new Error("Supabase 관리자 환경변수가 설정되지 않았습니다.");
  return createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

const clean = (v: unknown) => String(v ?? "").trim();

export async function GET(request: NextRequest) {
  const adminSession = await verifyAdminSessionFromRequest(request);
  if (!adminSession) return NextResponse.json({ ok: false, message: "관리자 로그인이 필요합니다." }, { status: 401 });
  try {
    const supabase = getSupabaseAdminClient();
    const now = Date.now();
    const depSince = new Date(now - 3 * 86400000).toISOString();
    const ordSince = new Date(now - 6 * 86400000).toISOString();
    const { data: deps, error: e1 } = await supabase
      .from("deposits")
      .select("id, depositor_name, amount, created_at, match_status, confirmed_at, match_order_group_id")
      .gte("created_at", depSince)
      .is("confirmed_at", null)
      .is("match_order_group_id", null)
      .order("created_at", { ascending: false })
      .limit(200);
    if (e1) return NextResponse.json({ ok: false, message: e1.message }, { status: 500 });
    const loose: LooseDeposit[] = ((deps as Array<Record<string, unknown>>) || [])
      .filter((d) => { const s = clean(d.match_status); return !s || s === "미확인" || s === "미매칭"; })
      .map((d) => ({ id: Number(d.id), name: clean(d.depositor_name), amount: Number(d.amount) || 0, at: clean(d.created_at) }));
    if (loose.length === 0) return NextResponse.json({ ok: true, alerts: [] });

    const { data: ords, error: e2 } = await supabase
      .from("orders")
      .select("order_group_id, order_lookup_code, youtube_nickname, customer_name, created_at, final_amount, total_price, admin_order_status_v2, order_manage_status")
      .gte("created_at", ordSince)
      .or("admin_order_status_v2.ilike.%취소%,order_manage_status.ilike.%취소%")
      .limit(2000);
    if (e2) return NextResponse.json({ ok: false, message: e2.message }, { status: 500 });
    const byGroup = new Map<string, CanceledGroup>();
    for (const r of (ords as Array<Record<string, unknown>>) || []) {
      const g = clean(r.order_group_id) || clean(r.order_lookup_code);
      if (!g) continue;
      const cur = byGroup.get(g) || { groupId: g, orderNo: clean(r.order_lookup_code), nickname: clean(r.youtube_nickname), name: clean(r.customer_name), createdAt: clean(r.created_at), amount: 0 };
      cur.amount += Number(r.final_amount ?? r.total_price) || 0;
      if (clean(r.created_at) && clean(r.created_at) < cur.createdAt) cur.createdAt = clean(r.created_at);
      byGroup.set(g, cur);
    }
    // 같은 손님의 살아 있는 미입금 주문서(취소·삭제 아님, 입금확인 시각 없음) — 그쪽 입금이면 알림 안 띄움
    const { data: opens, error: e3 } = await supabase
      .from("orders")
      .select("order_group_id, order_lookup_code, youtube_nickname, customer_name, created_at, final_amount, total_price, admin_order_status_v2, order_manage_status, is_deleted")
      .gte("created_at", ordSince)
      .is("deposit_confirmed_at", null)
      .limit(3000);
    if (e3) return NextResponse.json({ ok: false, message: e3.message }, { status: 500 });
    const openByGroup = new Map<string, CanceledGroup>();
    for (const r of (opens as Array<Record<string, unknown>>) || []) {
      if (r.is_deleted === true) continue;
      if (/취소/.test(clean(r.admin_order_status_v2)) || /취소/.test(clean(r.order_manage_status))) continue;
      const g = clean(r.order_group_id) || clean(r.order_lookup_code);
      if (!g) continue;
      const cur = openByGroup.get(g) || { groupId: g, orderNo: clean(r.order_lookup_code), nickname: clean(r.youtube_nickname), name: clean(r.customer_name), createdAt: clean(r.created_at), amount: 0 };
      cur.amount += Number(r.final_amount ?? r.total_price) || 0;
      openByGroup.set(g, cur);
    }
    const alerts = findCanceledOrderCandidates(loose, [...byGroup.values()], 2, [...openByGroup.values()]);
    return NextResponse.json({ ok: true, alerts }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ ok: false, message: err instanceof Error ? err.message : "조회 실패" }, { status: 500 });
  }
}
