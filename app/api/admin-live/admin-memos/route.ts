// [2026-12-03] 관리자 메모(손님 메모 · 주문 메모) — 관리자 로그인 + 서버 전용 키로만 읽고 쓴다.
//   admin_memos 표는 손님 공개 키로 못 읽게 잠겨 있다(supabase/sql/admin_memos_20261203.sql).
//   GET  ?q=닉네임            → 빠른 메모용 손님 찾기(customers 읽기만)
//   GET  ?keys=k:..,p:..&groups=..&codes=..  → 그 손님·주문 메모
//   GET  ?recent=1            → 최근 손님 메모
//   POST {scope, kakaoId, phone, nickname, groupId, code, body} → 메모 추가
//   DELETE ?id=               → 메모 삭제(지운 표시만)
//   PATCH {id, body}          → 메모 글만 고치기(2026-12-09)
//   [2026-12-10] scope "note" = 손님 없는 메모 · todo 체크 · PATCH {id, done} 끝냄/되돌림 · GET ?recent=1 은 모든 메모 · ?todos=1 남은 할 일
//   주문·금액·입금·정산·배송·포인트 무접촉. orders·customers 에는 쓰지 않는다.

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { cleanMemoBody, cleanMemoId, cleanMemoPhone } from "@/lib/adminMemo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLS = "id,created_at,scope,kakao_id,customer_phone,nickname,order_group_id,order_lookup_code,body,is_todo,done_at";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("Supabase 관리자 환경변수가 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
const unauthorized = () => NextResponse.json({ ok: false, message: "관리자 로그인이 필요합니다." }, { status: 401 });
const fail = (message: string, status = 500) => NextResponse.json({ ok: false, message }, { status });
const list = (v: string | null, max: number, clean: (s: string) => string) =>
  Array.from(new Set(String(v || "").split(",").map((s) => clean(s)).filter(Boolean))).slice(0, max);

export async function GET(request: NextRequest) {
  try {
    if (!(await verifyAdminSessionFromRequest(request))) return unauthorized();
    const sp = request.nextUrl.searchParams;
    const sb = admin();

    const q = String(sp.get("q") || "").trim().replace(/[%,()*\\]/g, "").slice(0, 30);
    if (sp.has("q")) {
      if (q.length < 1) return NextResponse.json({ ok: true, customers: [] });
      const { data, error } = await sb
        .from("customers")
        .select("id,youtube_nickname,customer_name,customer_phone,kakao_id,last_order_at")
        .or(`youtube_nickname.ilike.%${q}%,customer_name.ilike.%${q}%`)
        .order("last_order_at", { ascending: false, nullsFirst: false })
        .limit(8);
      if (error) return fail("손님 찾기 실패: " + error.message);
      return NextResponse.json({ ok: true, customers: data || [] });
    }

    if (sp.get("recent") === "1") {
      const { data, error } = await sb.from("admin_memos").select(COLS).is("deleted_at", null).order("created_at", { ascending: false }).limit(30);
      if (error) return fail("메모 조회 실패: " + error.message);
      return NextResponse.json({ ok: true, memos: data || [] });
    }

    if (sp.get("todos") === "1") {
      const { data, error } = await sb.from("admin_memos").select(COLS).is("deleted_at", null).eq("is_todo", true).is("done_at", null).order("created_at", { ascending: true }).limit(200);
      if (error) return fail("할 일 조회 실패: " + error.message);
      return NextResponse.json({ ok: true, memos: data || [] });
    }

    const keys = list(sp.get("keys"), 300, (s) => s.trim());
    const kakaoIds = keys.filter((k) => k.startsWith("k:")).map((k) => cleanMemoId(k.slice(2))).filter(Boolean);
    const phones = keys.filter((k) => k.startsWith("p:")).map((k) => cleanMemoPhone(k.slice(2))).filter(Boolean);
    const groups = list(sp.get("groups"), 100, (s) => cleanMemoId(s, 120));
    const codes = list(sp.get("codes"), 100, (s) => cleanMemoId(s, 120));

    const reads: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>[] = [];
    const base = () => sb.from("admin_memos").select(COLS).is("deleted_at", null).order("created_at", { ascending: true }).limit(500);
    if (kakaoIds.length) reads.push(base().eq("scope", "customer").in("kakao_id", kakaoIds));
    if (phones.length) reads.push(base().eq("scope", "customer").in("customer_phone", phones));
    if (groups.length) reads.push(base().eq("scope", "order").in("order_group_id", groups));
    if (codes.length) reads.push(base().eq("scope", "order").in("order_lookup_code", codes));
    const results = await Promise.all(reads);
    const byId = new Map<number, unknown>();
    for (const r of results) {
      if (r.error) return fail("메모 조회 실패: " + r.error.message);
      for (const row of r.data || []) byId.set(Number((row as { id: number }).id), row);
    }
    return NextResponse.json({ ok: true, memos: Array.from(byId.values()) });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await verifyAdminSessionFromRequest(request);
    if (!session) return unauthorized();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const scope = b.scope === "order" ? "order" : b.scope === "customer" ? "customer" : b.scope === "note" ? "note" : "";
    const body = cleanMemoBody(b.body);
    const kakaoId = cleanMemoId(b.kakaoId) || null;
    const phone = cleanMemoPhone(b.phone) || null;
    const groupId = cleanMemoId(b.groupId, 120) || null;
    const code = cleanMemoId(b.code, 120) || null;
    if (!scope) return fail("메모 종류가 없어요.", 400);
    if (!body) return fail("메모 내용을 적어 주세요.", 400);
    if (scope === "customer" && !kakaoId && !phone) return fail("손님을 찾지 못했어요.", 400);
    if (scope === "order" && !groupId && !code) return fail("주문을 찾지 못했어요.", 400);
    const row = {
      scope, body,
      kakao_id: scope === "note" ? null : kakaoId, customer_phone: scope === "note" ? null : phone,
      nickname: scope === "note" ? null : cleanMemoId(b.nickname, 60) || null,
      order_group_id: scope === "order" ? groupId : null,
      order_lookup_code: scope === "order" ? code : null,
      created_by: String((session as Record<string, unknown>)?.username || "admin").slice(0, 80),
      is_todo: b.todo === true,
    };
    const { data, error } = await admin().from("admin_memos").insert(row).select(COLS).single();
    if (error) return fail("메모 저장 실패: " + error.message);
    return NextResponse.json({ ok: true, memo: data });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (!(await verifyAdminSessionFromRequest(request))) return unauthorized();
    const id = Math.floor(Number(request.nextUrl.searchParams.get("id")));
    if (!Number.isFinite(id) || id <= 0) return fail("지울 메모가 없어요.", 400);
    const { error } = await admin().from("admin_memos").update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null);
    if (error) return fail("메모 삭제 실패: " + error.message);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!(await verifyAdminSessionFromRequest(request))) return unauthorized();
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const id = Math.floor(Number(b.id));
    if (!Number.isFinite(id) || id <= 0) return fail("고칠 메모가 없어요.", 400);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof b.done === "boolean") patch.done_at = b.done ? new Date().toISOString() : null;
    if (typeof b.todo === "boolean") patch.is_todo = b.todo;
    if (b.body !== undefined) {
      const body = cleanMemoBody(b.body);
      if (!body) return fail("메모 내용을 적어 주세요.", 400);
      patch.body = body;
    }
    if (Object.keys(patch).length === 1) return fail("바꿀 내용이 없어요.", 400);
    const { data, error } = await admin().from("admin_memos").update(patch).eq("id", id).is("deleted_at", null).select(COLS).maybeSingle();
    if (error) return fail("메모 수정 실패: " + error.message);
    if (!data) return fail("이미 지워진 메모예요.", 404);
    return NextResponse.json({ ok: true, memo: data });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}
