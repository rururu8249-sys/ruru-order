// [2026-09-27] 주문상세 「반품 취소」용 — 이 주문의 «활성» order_return_flow 고객이슈 id 를 찾아준다(읽기 전용).
//   포인트/반품 되돌림은 기존 order-return/undo 가 taskId 로 수행한다. 이 라우트는 그 taskId 만 찾아줄 뿐,
//   어떤 돈·반품 기록도 바꾸지 않는다(admin_tasks SELECT 만). verifyAdminSession + service_role.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";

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

  const orderCode = clean(new URL(request.url).searchParams.get("orderCode")).slice(0, 120);
  if (!orderCode) return NextResponse.json({ ok: true, taskId: "", count: 0 });

  try {
    const supabase = getSupabaseAdminClient();
    // undo 와 같은 링크(이슈 body 의 「주문번호: {code}」) + source=order_return_flow. 되돌림 가능 조건(활성)만.
    // [2026-09-29] admin_tasks 에 is_resolved 컬럼 없음 → 09-27 이후 이 라우트가 항상 500(주문상세 「반품 취소」 실패 원인).
    //   해결 여부는 status="done" 또는 resolved_at 유무로 판단한다.
    const { data, error } = await supabase
      .from("admin_tasks")
      // [⑯ C1] 주문상세에서 «같은 처리창»으로 열 수 있게 task 행 전체(읽기 전용) 포함.
      .select("id, status, created_at, resolved_at, title, body, task_type, priority, raw_payload, customer_name, customer_nickname")
      .eq("source", "order_return_flow")
      .ilike("body", `%주문번호: ${orderCode}%`)
      .order("created_at", { ascending: false });
    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });

    const rows = (data as Array<Record<string, unknown>>) || [];
    const active = rows.filter((t) => {
      const st = clean(t.status).toLowerCase();
      return st !== "deleted" && st !== "done" && !clean(t.resolved_at);
    });
    // [2026-09-29] 해결완료 연동 — deleted 제외 최신 1건의 해결 여부(주문상세 배지·「반품 취소」 숨김용) + task 원본.
    const latestRow = rows.find((t) => clean(t.status).toLowerCase() !== "deleted") || null;
    const latest = latestRow
      ? {
          id: clean(latestRow.id),
          status: clean(latestRow.status),
          isResolved: clean(latestRow.status).toLowerCase() === "done" || !!clean(latestRow.resolved_at),
          resolvedAt: clean(latestRow.resolved_at),
          task: latestRow,
        }
      : null;
    // [2026-12-08 사장님 「주문상세에서 바로 고객이슈 처리」] 이 주문의 이슈 «전부»(등록 경로 무관, 삭제함 제외) — 주문상세 카드용(읽기만).
    //   위 taskId·latest(반품 취소·취소선용)는 그대로 order_return_flow 기준.
    let issues: Array<Record<string, unknown>> = [];
    const { data: allData, error: allError } = await supabase
      .from("admin_tasks")
      .select("id, status, created_at, resolved_at, title, body, task_type, priority, raw_payload, customer_name, customer_nickname, related_product, source")
      .ilike("body", `%주문번호: ${orderCode}%`)
      .order("created_at", { ascending: false })
      .limit(20);
    if (!allError) {
      issues = ((allData as Array<Record<string, unknown>>) || []).filter((t) => {
        if (clean(t.status).toLowerCase() === "deleted") return false;
        // 「주문번호: RURU-AB」 가 「RURU-ABC」 에도 걸리지 않게 줄 단위로 정확히 맞춤
        return String(t.body ?? "").split(/\r?\n/).some((l) => l.trim() === `주문번호: ${orderCode}` || l.trim() === `주문번호:${orderCode}`);
      });
    }
    return NextResponse.json({ ok: true, taskId: active[0] ? clean(active[0].id) : "", count: active.length, latest, issues });
  } catch (error) {
    return NextResponse.json({ ok: false, message: error instanceof Error ? error.message : "조회 실패" }, { status: 500 });
  }
}
