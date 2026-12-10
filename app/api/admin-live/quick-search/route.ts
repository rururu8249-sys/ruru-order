// [2026-12-10] 어디서든 검색창(⌘K) — 설계서: 작업기록/2026-12-10_메모_할일_통합검색_설계서.md
//   GET  ?q=글자            → 손님 · 주문 · 고객이슈 · 메모를 종류별로(각 최대 6~8개)
//   GET  ?home=1            → 빈 검색창용: 남은 할 일 메모 수 + 최근 메모 5개
//   POST {detect: "메모 글"} → 글 속 «정확히 같은» 닉네임·주문번호로 손님 후보(메모 자동 연결용)
//   관리자 로그인 + 서버 전용 키. 읽기만 한다 — 주문·금액·입금·정산·배송·포인트 무접촉.

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { memoNameGroups, memoOrderCodes } from "@/lib/adminMemo";
import { fieldFromIssueBody, splitIssueBody } from "@/lib/issueBodyMeta";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MEMO_COLS = "id,created_at,scope,kakao_id,customer_phone,nickname,order_group_id,order_lookup_code,body,is_todo,done_at";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("Supabase 관리자 환경변수가 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
const unauthorized = () => NextResponse.json({ ok: false, message: "관리자 로그인이 필요합니다." }, { status: 401 });
const fail = (message: string, status = 500) => NextResponse.json({ ok: false, message }, { status });

/** PostgREST or() 안에 넣을 값 — 문법을 깨는 글자는 뺀다. */
function cleanTerm(v: unknown): string {
  return String(v ?? "").replace(/[%,()*\\"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
}
const like = (col: string, term: string) => `${col}.ilike."%${term}%"`;
const s = (v: unknown) => String(v ?? "").trim();

type Row = Record<string, unknown>;

export async function GET(request: NextRequest) {
  try {
    if (!(await verifyAdminSessionFromRequest(request))) return unauthorized();
    const sb = admin();
    const sp = request.nextUrl.searchParams;

    if (sp.get("home") === "1") {
      const [todo, recent] = await Promise.all([
        sb.from("admin_memos").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("is_todo", true).is("done_at", null),
        sb.from("admin_memos").select(MEMO_COLS).is("deleted_at", null).order("created_at", { ascending: false }).limit(5),
      ]);
      if (todo.error) return fail("할 일 조회 실패: " + todo.error.message);
      if (recent.error) return fail("메모 조회 실패: " + recent.error.message);
      return NextResponse.json({ ok: true, todoCount: todo.count || 0, memos: recent.data || [] });
    }

    const term = cleanTerm(sp.get("q"));
    if (term.length < 1) return NextResponse.json({ ok: true, customers: [], orders: [], issues: [], memos: [] });
    const digits = term.replace(/[^0-9]/g, "");
    const phoneTerm = digits.length >= 4 && digits.length === term.replace(/[\s-]/g, "").length ? digits : "";
    const codeTerm = term.toUpperCase();

    const customerOr = [like("youtube_nickname", term), like("customer_name", term), like("kakao_nickname", term)];
    if (phoneTerm) customerOr.push(like("customer_phone", phoneTerm));
    const orderOr = [like("order_lookup_code", codeTerm), like("youtube_nickname", term), like("customer_name", term), like("product_name", term)];
    if (phoneTerm) orderOr.push(like("customer_phone", phoneTerm));

    const [cust, ord, iss, mem] = await Promise.all([
      sb.from("customers").select("id,youtube_nickname,customer_name,customer_phone,kakao_id,last_order_at").or(customerOr.join(",")).order("last_order_at", { ascending: false, nullsFirst: false }).limit(6),
      sb.from("orders").select("id,order_group_id,order_lookup_code,youtube_nickname,customer_name,product_name,created_at,is_deleted").or(orderOr.join(",")).order("created_at", { ascending: false }).limit(80),
      sb.from("admin_tasks").select("id,task_type,status,customer_nickname,customer_name,related_product,body,created_at").neq("status", "deleted")
        .or([like("customer_nickname", term), like("customer_name", term), like("related_product", term), like("body", term)].join(","))
        .order("created_at", { ascending: false }).limit(6),
      sb.from("admin_memos").select(MEMO_COLS).is("deleted_at", null).or([like("body", term), like("nickname", term)].join(",")).order("created_at", { ascending: false }).limit(8),
    ]);
    const errs = [cust.error, ord.error, iss.error, mem.error].filter(Boolean);
    if (errs.length) return fail("검색 실패: " + errs.map((e) => e!.message).join(" / "));

    // 주문은 주문서(같은 주문번호) 하나로 묶는다 — 지운 줄은 뺌.
    const byGroup = new Map<string, { code: string; groupId: string; nickname: string; name: string; products: string[]; createdAt: string }>();
    for (const r of (ord.data || []) as Row[]) {
      if (r.is_deleted === true) continue;
      const key = s(r.order_group_id) || s(r.order_lookup_code) || s(r.id);
      const cur = byGroup.get(key);
      if (cur) {
        if (cur.products.length < 3 && s(r.product_name)) cur.products.push(s(r.product_name));
        continue;
      }
      if (byGroup.size >= 6) continue;
      byGroup.set(key, { code: s(r.order_lookup_code), groupId: s(r.order_group_id), nickname: s(r.youtube_nickname), name: s(r.customer_name), products: s(r.product_name) ? [s(r.product_name)] : [], createdAt: s(r.created_at) });
    }

    const issues = ((iss.data || []) as Row[]).map((r) => ({
      id: r.id, type: s(r.task_type), status: s(r.status), nickname: s(r.customer_nickname) || s(r.customer_name),
      product: s(r.related_product) || fieldFromIssueBody(r.body, "대상상품:"),
      code: fieldFromIssueBody(r.body, "주문번호:"),
      memo: splitIssueBody(r.body).memo.split("\n")[0]?.slice(0, 80) || "",
      createdAt: s(r.created_at),
    }));

    return NextResponse.json({ ok: true, customers: cust.data || [], orders: Array.from(byGroup.values()), issues, memos: mem.data || [] });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!(await verifyAdminSessionFromRequest(request))) return unauthorized();
    const b = (await request.json().catch(() => ({}))) as Row;
    const groups = memoNameGroups(String(b.detect ?? "").slice(0, 500));
    const codes = memoOrderCodes(String(b.detect ?? "").slice(0, 500));
    if (!groups.length && !codes.length) return NextResponse.json({ ok: true, candidates: [] });
    const sb = admin();
    const names = Array.from(new Set(groups.flat()));

    const [byNick, byCode] = await Promise.all([
      names.length ? sb.from("customers").select("id,youtube_nickname,customer_name,customer_phone,kakao_id,last_order_at").in("youtube_nickname", names).limit(40) : Promise.resolve({ data: [], error: null }),
      codes.length ? sb.from("orders").select("order_lookup_code,order_group_id,youtube_nickname,customer_name,customer_phone,kakao_id").in("order_lookup_code", codes).limit(20) : Promise.resolve({ data: [], error: null }),
    ]);
    if (byNick.error) return fail("손님 찾기 실패: " + byNick.error.message);
    if (byCode.error) return fail("주문 찾기 실패: " + byCode.error.message);

    type Cand = { kakao_id: string; customer_phone: string; nickname: string; name: string; via: string };
    const out: Cand[] = [];
    const seen = new Set<string>();
    const push = (c: Cand) => {
      const key = c.kakao_id ? `k:${c.kakao_id}` : `p:${c.customer_phone.replace(/[^0-9]/g, "")}`;
      if (key === "p:" || seen.has(key)) return;
      seen.add(key);
      out.push(c);
    };
    // 주문번호가 가장 확실 → 먼저
    for (const r of (byCode.data || []) as Row[]) {
      push({ kakao_id: s(r.kakao_id), customer_phone: s(r.customer_phone), nickname: s(r.youtube_nickname), name: s(r.customer_name), via: s(r.order_lookup_code) });
    }
    // 닉네임: 낱말마다 «먼저 맞는 것 하나»만
    const custRows = (byNick.data || []) as Row[];
    for (const g of groups) {
      for (const v of g) {
        const hit = custRows.filter((r) => s(r.youtube_nickname) === v);
        if (!hit.length) continue;
        for (const r of hit) push({ kakao_id: s(r.kakao_id), customer_phone: s(r.customer_phone), nickname: s(r.youtube_nickname), name: s(r.customer_name), via: v });
        break;
      }
    }
    return NextResponse.json({ ok: true, candidates: out.slice(0, 5) });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}
