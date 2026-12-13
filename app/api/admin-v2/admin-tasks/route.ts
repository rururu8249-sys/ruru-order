// app/api/admin-v2/admin-tasks/route.ts
// 목적: 고객 이슈/오늘할일 admin_tasks를 서버 권한으로 조회/등록/완료 처리
// 주의: 브라우저에 service_role 키 노출 없음. 주문/입금/배송/정산 상태 변경 없음.

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { syncAfterIssueChange } from "@/lib/issueSyncServer";

function getSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL 환경변수가 없습니다.");
  }

  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY 환경변수가 없습니다.");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function cleanText(value: unknown, maxLength = 5000) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function normalizeTaskType(value: unknown) {
  const raw = cleanText(value, 80) || "general";
  const allowed = new Set([
    "product",
    "payment",
    "shipping",
    "address",
    "exchange",
    "refund",
    "return",
    "complaint",
    "general",
  ]);

  return allowed.has(raw) ? raw : "general";
}

function normalizePriority(value: unknown) {
  const raw = cleanText(value, 40) || "normal";
  return ["low", "normal", "high", "urgent"].includes(raw) ? raw : "normal";
}

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from("admin_tasks")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(240);

    if (error) {
      return NextResponse.json(
        { ok: false, message: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      tasks: data || [],
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const body = await request.json().catch(() => null);

    const taskType = normalizeTaskType(body?.task_type);
    const title = cleanText(body?.title, 300);
    const bodyText = cleanText(body?.body, 8000);
    const customerName = cleanText(body?.customer_name, 200);
    const customerNickname = cleanText(body?.customer_nickname, 200);
    const relatedProduct = cleanText(body?.related_product, 500);
    const source = cleanText(body?.source, 80) || "manual";
    const priority = normalizePriority(body?.priority);
    const customerId =
      Number.isFinite(Number(body?.customer_id)) && Number(body?.customer_id) > 0
        ? Number(body?.customer_id)
        : null;

    if (!title) {
      return NextResponse.json(
        { ok: false, message: "제목이 없어 고객 이슈를 등록할 수 없습니다." },
        { status: 400 }
      );
    }

    if (!bodyText) {
      return NextResponse.json(
        { ok: false, message: "메모 또는 이슈 내용이 없어 등록할 수 없습니다." },
        { status: 400 }
      );
    }

    const insertPayload = {
      task_type: taskType,
      title,
      body: bodyText,
      customer_id: customerId,
      customer_name: customerName || null,
      customer_nickname: customerNickname || null,
      related_product: relatedProduct || null,
      source,
      status: "open",
      priority,
      raw_payload:
        body?.raw_payload && typeof body.raw_payload === "object"
          ? body.raw_payload
          : {},
    };

    const { data, error } = await supabase
      .from("admin_tasks")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { ok: false, message: error.message },
        { status: 500 }
      );
    }

    // [2026-12-13] 이슈 카드 = 진짜 기록 → 주문서 배지·물건챙기기 표시를 이 카드 기준으로 다시 맞춤(실패해도 등록은 그대로)
    await syncAfterIssueChange(supabase, data as Record<string, unknown>, "create");

    return NextResponse.json({
      ok: true,
      task: data,
      message: "고객 이슈 등록 완료",
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}

// [2026-09-24 사장님 요청] 「지운건은 뭐 삭제 기능도 없고」
//   지금까지 «지우기»는 status='deleted' 로 숨기기만 했다. 「지운 건」 탭에 쌓이기만 한다.
//   여기서 «영구삭제»를 한다 — DB 에서 진짜 지운다. 되돌릴 수 없다.
//   ⚠ 안전장치: status='deleted' 인 줄만 지운다. 미해결·해결 건은 실수로도 안 지워진다.
export async function DELETE(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const body = await request.json().catch(() => null);

    const id = cleanText(body?.id, 160);
    const purgeAll = body?.purgeAll === true;

    if (!id && !purgeAll) {
      return NextResponse.json({ ok: false, message: "지울 고객 이슈를 정하지 못했습니다." }, { status: 400 });
    }

    // ⚠ 항상 status='deleted' 조건을 건다. 이 한 줄이 «살아있는 이슈»를 지키는 방어선이다.
    let query = supabase.from("admin_tasks").delete().eq("status", "deleted");
    if (!purgeAll) query = query.eq("id", id);

    const { data, error } = await query.select("id");

    if (error) {
      return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
    }

    const removed = Array.isArray(data) ? data.length : 0;

    return NextResponse.json({
      ok: true,
      removed,
      message: removed > 0 ? `${removed}건을 영구삭제했습니다.` : "지울 건이 없습니다.",
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const body = await request.json().catch(() => null);

    const id = cleanText(body?.id ?? body?.task_id ?? body?.taskId, 160);
    const action = cleanText(body?.action, 80);
    const resolvedNote = cleanText(body?.resolved_note, 2000);

    if (!id) {
      return NextResponse.json(
        { ok: false, message: "처리할 고객 이슈 ID가 없습니다." },
        { status: 400 }
      );
    }

    // [2026-09-23] restore = 지운 건을 다시 미해결로. hide 가 DB 삭제가 아니라 status 만 바꾸므로 되살릴 수 있다.
    if (!["resolve", "hide", "update", "restore"].includes(action)) {
      return NextResponse.json(
        { ok: false, message: "지원하지 않는 처리 방식입니다." },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();

    const updatePayload =
      action === "restore"
        ? {
            status: "open",
            resolved_at: null,
            resolved_note: resolvedNote || "관리자 되돌리기",
            updated_at: nowIso,
          }
        : action === "hide"
        ? {
            status: "deleted",
            updated_at: nowIso,
            resolved_note: resolvedNote || "관리자 숨김삭제 처리",
          }
        : action === "update"
          ? {
              ...(body?.title !== undefined ? { title: cleanText(body?.title, 300) } : {}),
              ...(body?.body !== undefined ? { body: cleanText(body?.body, 8000) } : {}),
              ...(body?.task_type !== undefined ? { task_type: normalizeTaskType(body?.task_type) } : {}),
              ...(body?.priority !== undefined ? { priority: normalizePriority(body?.priority) } : {}),
              ...(body?.raw_payload && typeof body.raw_payload === "object" ? { raw_payload: body.raw_payload } : {}),
              updated_at: nowIso,
            }
          : {
              status: "done",
              resolved_at: nowIso,
              updated_at: nowIso,
              resolved_note: resolvedNote || "관리자 해결완료 처리",
            };

    const { data, error } = await supabase
      .from("admin_tasks")
      .update(updatePayload)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { ok: false, message: error.message },
        { status: 500 }
      );
    }

    // [2026-12-13] 지우기·해결완료·되살리기·수정 뒤 사본(주문서 배지·환불 장부 단계)을 이 카드 기준으로 다시 맞춤
    await syncAfterIssueChange(supabase, data as Record<string, unknown>, action as "hide" | "resolve" | "restore" | "update");

    return NextResponse.json({
      ok: true,
      task: data,
      message: action === "update" ? "고객 이슈 수정 완료" : "고객 이슈 처리 완료",
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
