// [2026-11-29 사장님 04:57] 이벤트 «직접 적기» 명단 — 붙여넣은 닉네임이 회원인지 확인(읽기만).
//   딱 맞음(초록) / 비슷함(주황, 후보 보여 줌) / 회원 아님(회색).
//   회원 닉네임(customers.youtube_nickname)만 읽음 — 돈·포인트·주문 무접촉, 전화번호는 뒤 4자리만.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { matchLevel } from "@/lib/eventChatRoster";

export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE || "";
  if (!url || !key) throw new Error("Supabase 관리자 환경변수가 설정되지 않았습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

type Member = { nickname: string; name: string; phoneTail: string };

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionFromRequest(request))) {
    return NextResponse.json({ ok: false, message: "관리자 로그인이 필요합니다." }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const names: string[] = Array.from(
    new Set<string>((Array.isArray(body?.nicknames) ? body.nicknames : []).map((v: unknown) => String(v ?? "").trim()).filter(Boolean)),
  ).slice(0, 500);
  if (names.length === 0) return NextResponse.json({ ok: true, results: {} });

  const supabase = admin();
  const members: Member[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from("customers")
      .select("youtube_nickname,customer_name,customer_phone")
      .not("youtube_nickname", "is", null)
      .range(from, from + 999);
    if (error) return NextResponse.json({ ok: false, message: "회원 목록을 못 읽었어요." }, { status: 500 });
    for (const row of data || []) {
      const nickname = String(row.youtube_nickname || "").trim();
      if (!nickname) continue;
      members.push({
        nickname,
        name: String(row.customer_name || "").trim(),
        phoneTail: String(row.customer_phone || "").replace(/\D/g, "").slice(-4),
      });
    }
    if (!data || data.length < 1000) break;
  }

  const results: Record<string, { level: "exact" | "similar" | "none"; members: Member[] }> = {};
  for (const name of names) {
    const exact = members.filter((m) => matchLevel(name, m.nickname) === "exact");
    if (exact.length > 0) {
      results[name] = { level: "exact", members: exact.slice(0, 5) };
      continue;
    }
    const similar = members.filter((m) => matchLevel(name, m.nickname) === "similar");
    results[name] = { level: similar.length > 0 ? "similar" : "none", members: similar.slice(0, 5) };
  }
  return NextResponse.json({ ok: true, results });
}
