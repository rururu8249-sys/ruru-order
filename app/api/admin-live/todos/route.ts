// [2026-12-10 메모·할 일 설계 2단계] 할 일 목록 — 설계서: 작업기록/2026-12-10_메모_할일_통합검색_설계서.md §3-3
//   GET  → { items, counts } : 진행 중 고객이슈의 다음 단계 + 할 일 메모 + 예전 AI 메모장 남은 할 일
//   GET ?count=1 → { counts } 만(메뉴 숫자 배지)
//   관리자 로그인 + 서버 전용 키. 읽기만 한다 — 주문·금액·입금·정산·배송·포인트·장부 쓰기 없음.
//   (단계 버튼·해결완료·체크는 화면이 기존 주소 refund-ledger·admin-tasks·admin-memos·assistant-memos 로 보낸다)
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { buildTodoItems, todoCounts } from "@/lib/adminTodo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("Supabase 관리자 환경변수가 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const LEDGER_COLS_OLD = "id,created_at,admin_task_id,order_lookup_code,stage,method,amount_final,done_at,transferred_at,return_requested_on,return_received_on,kind,product_snapshot";
// [2026-12-10] 카드취소 요청·확인, 업체 반납 날짜 칸 — SQL(refund_ledger_steps_20261210) 실행 전이면 옛 칸만 읽는다(할 일 목록이 멈추지 않게)
const LEDGER_COLS = `${LEDGER_COLS_OLD},card_cancel_requested_on,card_cancel_done_on,vendor_returned_on`;

export async function GET(request: NextRequest) {
  try {
    if (!(await verifyAdminSessionFromRequest(request))) {
      return NextResponse.json({ ok: false, message: "관리자 로그인이 필요합니다." }, { status: 401 });
    }
    const sb = admin();
    const countOnly = request.nextUrl.searchParams.get("count") === "1";

    const [tasksRes, memosRes, aiRes, vendorRes] = await Promise.all([
      sb.from("admin_tasks").select("*").or("status.is.null,status.not.in.(deleted,done)").is("resolved_at", null).order("created_at", { ascending: false }).limit(600),
      sb.from("admin_memos").select("id,created_at,scope,nickname,order_lookup_code,body,is_todo,done_at").eq("is_todo", true).is("done_at", null).is("deleted_at", null).order("created_at", { ascending: true }).limit(200),
      sb.from("admin_assistant_memos").select("id,created_at,kind,body,due_date,who,product,status").eq("kind", "todo").eq("status", "open").order("created_at", { ascending: true }).limit(200),
      // [12-16] 해결완료했지만 업체 반납 표시가 있는 이슈 — 반납 전이면 할 일에 남는다(판단은 buildTodoItems)
      sb.from("admin_tasks").select("*").or("status.eq.done,resolved_at.not.is.null").filter("raw_payload->vendor_return->>needed", "eq", "true").order("created_at", { ascending: false }).limit(200),
    ]);
    if (tasksRes.error) throw new Error(tasksRes.error.message);
    const tasks = (tasksRes.data || []) as Row[];
    if (!vendorRes.error) { const have = new Set(tasks.map((t) => String(t.id ?? ""))); for (const t of (vendorRes.data || []) as Row[]) if (!have.has(String(t.id ?? "")) && String(t.status ?? "") !== "deleted") tasks.push(t); }
    const memos = memosRes.error ? [] : ((memosRes.data || []) as Row[]);
    const aiMemos = aiRes.error ? [] : ((aiRes.data || []) as Row[]);

    // 장부: 이슈 주문번호들 + 이슈 id 로 연결된 것
    const codes = new Set<string>();
    const ids: string[] = [];
    for (const t of tasks) {
      ids.push(String(t.id ?? ""));
      const line = String(t.body ?? "").split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("주문번호:"));
      const code = line ? line.slice("주문번호:".length).trim() : "";
      if (code) codes.add(code);
    }
    const ledgers: Row[] = [];
    const seen = new Set<string>();
    const push = (rows: Row[] | null) => { for (const r of rows || []) { const k = String(r.id ?? ""); if (k && !seen.has(k)) { seen.add(k); ledgers.push(r); } } };
    let cols = LEDGER_COLS;
    const probe = await sb.from("refund_ledger").select(cols).limit(1);
    if (probe.error) cols = LEDGER_COLS_OLD;
    const codeList = [...codes];
    for (let i = 0; i < codeList.length; i += 100) {
      const { data, error } = await sb.from("refund_ledger").select(cols).in("order_lookup_code", codeList.slice(i, i + 100));
      if (error) throw new Error(error.message);
      push(data as unknown as Row[]);
    }
    const idList = ids.filter(Boolean);
    for (let i = 0; i < idList.length; i += 100) {
      const { data, error } = await sb.from("refund_ledger").select(cols).in("admin_task_id", idList.slice(i, i + 100));
      if (error) throw new Error(error.message);
      push(data as unknown as Row[]);
    }

    const items = buildTodoItems({ tasks, ledgers, memos, aiMemos });
    const counts = todoCounts(items);
    if (countOnly) return NextResponse.json({ ok: true, counts }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ ok: true, items, counts }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ ok: false, message: error instanceof Error ? error.message : "할 일 불러오기 실패" }, { status: 500 });
  }
}
