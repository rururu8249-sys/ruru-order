// [2026-12-13] 고객이슈 카드 기준으로 주문서 배지(orders.return_*) 한꺼번에 다시 맞추기 — 관리자만.
//   POST { dryRun?: boolean } → 바뀔 주문 목록(dryRun) 또는 실제로 맞춤. 돈·포인트·입금·주문상태 칸 없음.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { bodyField, decideOrderMark, orderMarkSame } from "@/lib/issueSync";
import { syncOrderMarkForCode } from "@/lib/issueSyncServer";

export const dynamic = "force-dynamic";
type Row = Record<string, unknown>;

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("Supabase 관리자 환경변수가 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function POST(request: NextRequest) {
  try {
    if (!(await verifyAdminSessionFromRequest(request))) return NextResponse.json({ ok: false, message: "관리자 로그인이 필요합니다." }, { status: 401 });
    const body = (await request.json().catch(() => ({}))) as Row;
    const dryRun = body.dryRun !== false;
    const sb = admin();
    const { data: tasks, error } = await sb.from("admin_tasks").select("id,created_at,status,source,task_type,body,related_product").ilike("body", "%주문번호: RURU-%").limit(5000);
    if (error) throw new Error(error.message);
    const byCode = new Map<string, Row[]>();
    for (const t of (tasks || []) as Row[]) { const c = bodyField(t.body, "주문번호:"); if (c) byCode.set(c, [...(byCode.get(c) || []), t]); }
    const codes = [...byCode.keys()];
    const changes: Array<{ code: string; from: string | null; to: string | null; fromTarget: string; toTarget: string }> = [];
    for (let i = 0; i < codes.length; i += 200) {
      const chunk = codes.slice(i, i + 200);
      const { data: rows, error: rErr } = await sb.from("orders").select("order_lookup_code,is_deleted,return_status,return_reason").in("order_lookup_code", chunk);
      if (rErr) throw new Error(rErr.message);
      for (const code of chunk) {
        const mark = decideOrderMark(code, byCode.get(code) || []);
        if (!mark) continue;
        const live = ((rows || []) as Row[]).filter((r) => r.order_lookup_code === code && r.is_deleted !== true);
        const diff = live.find((r) => !orderMarkSame(r, mark));
        if (diff) changes.push({ code, from: (diff.return_status as string | null) ?? null, to: mark.return_status, fromTarget: String(diff.return_reason ?? "").match(/대상:\s*([^\n]*)/)?.[1] ?? "", toTarget: String(mark.return_reason ?? "").match(/대상:\s*([^\n]*)/)?.[1] ?? "" });
      }
    }
    if (!dryRun) for (const c of changes) await syncOrderMarkForCode(sb, c.code);
    return NextResponse.json({ ok: true, dryRun, count: changes.length, changes });
  } catch (e) {
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
