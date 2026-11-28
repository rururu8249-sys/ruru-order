// [2026-11-29 사장님 05:20] 이벤트 «포인트 지급 대기» 목록용 — 읽기만(돈·포인트 쓰기 없음).
//   search : 회원 찾기(닉네임·이름 일부 / 전화 뒤 자리) → 지급할 회원 고르기
//   lookup : 회원 아니던 당첨자 닉네임이 지금은 회원인지(딱 맞는 닉네임) → «가입했어요» 알림
//   check  : 지급 전에 이미 나간 흔적이 있는지 — ①같은 당첨 키(event_winner/event_pick) ②당첨 뒤 같은 회원에게 같은 금액 지급
//   실제 지급은 기존 /api/admin-live/customer-points(source_key 중복 차단) 를 화면이 부른다.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE || "";
  if (!url || !key) throw new Error("Supabase 관리자 환경변수가 설정되지 않았습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const clean = (v: unknown) => String(v ?? "").trim();
const digits = (v: unknown) => clean(v).replace(/\D/g, "");
const dash = (p: string) => (p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : p);

type Member = { nickname: string; name: string; phone: string };
type CustomerRow = { youtube_nickname: string | null; customer_name: string | null; customer_phone: string | null };

const toMember = (r: CustomerRow): Member | null => {
  const phone = digits(r.customer_phone);
  if (phone.length < 10) return null;
  return { nickname: clean(r.youtube_nickname), name: clean(r.customer_name), phone };
};

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionFromRequest(request))) {
    return NextResponse.json({ ok: false, message: "관리자 로그인이 필요합니다." }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const action = clean(body?.action);
  const supabase = admin();
  const select = "youtube_nickname,customer_name,customer_phone";

  if (action === "search") {
    const q = clean(body?.query).slice(0, 40);
    if (q.length < 1) return NextResponse.json({ ok: true, members: [] });
    const qd = digits(q);
    const like = `%${q.replace(/[%_,()]/g, "")}%`;
    const found: CustomerRow[] = [];
    const byText = await supabase.from("customers").select(select)
      .or(`youtube_nickname.ilike.${like},customer_name.ilike.${like}`).limit(20);
    if (byText.error) return NextResponse.json({ ok: false, message: "회원을 못 찾았어요." }, { status: 500 });
    found.push(...((byText.data || []) as CustomerRow[]));
    if (qd.length >= 4) {
      const byPhone = await supabase.from("customers").select(select)
        .like("customer_phone", `%${qd.slice(-4)}`).limit(50);
      if (!byPhone.error) found.push(...((byPhone.data || []) as CustomerRow[]).filter((r) => digits(r.customer_phone).endsWith(qd)));
    }
    const seen = new Set<string>();
    const members = found.map(toMember).filter((m): m is Member => !!m && !seen.has(m.phone) && !!seen.add(m.phone)).slice(0, 10);
    return NextResponse.json({ ok: true, members });
  }

  if (action === "lookup") {
    const names = Array.from(new Set<string>((Array.isArray(body?.nicknames) ? body.nicknames : []).map(clean).filter(Boolean))).slice(0, 200);
    const results: Record<string, Member[]> = {};
    for (let i = 0; i < names.length; i += 50) {
      const part = names.slice(i, i + 50);
      const { data, error } = await supabase.from("customers").select(select).in("youtube_nickname", part).limit(500);
      if (error) return NextResponse.json({ ok: false, message: "회원 확인 실패" }, { status: 500 });
      for (const r of (data || []) as CustomerRow[]) {
        const m = toMember(r);
        if (!m) continue;
        (results[m.nickname] ||= []).push(m);
      }
    }
    return NextResponse.json({ ok: true, results });
  }

  if (action === "check") {
    type Item = { winnerId: string; eventId: string; phone: string; amount: number; winnerAt: string };
    const items: Item[] = (Array.isArray(body?.items) ? body.items : []).slice(0, 100).map((v: Record<string, unknown>) => ({
      winnerId: clean(v?.winnerId), eventId: clean(v?.eventId), phone: digits(v?.phone),
      amount: Math.floor(Number(v?.amount) || 0), winnerAt: clean(v?.winnerAt),
    }));
    const keys = items.flatMap((it) => [it.winnerId && `event_winner:${it.winnerId}`, it.eventId && `event_pick:${it.eventId}`]).filter(Boolean) as string[];
    const paidKeys = new Set<string>();
    for (let i = 0; i < keys.length; i += 100) {
      const { data, error } = await supabase.from("customer_point_ledger").select("source_key").in("source_key", keys.slice(i, i + 100));
      if (error) return NextResponse.json({ ok: false, message: "지급 이력 확인 실패" }, { status: 500 });
      for (const r of data || []) paidKeys.add(clean((r as { source_key?: string }).source_key));
    }
    // 당첨 뒤 2일 안에 이 회원에게 들어간 포인트 지급(금액 무관) — 손으로 이미 준 흔적. 당첨 줄엔 금액이 안 남아 금액으로 못 맞춤.
    const results: Record<string, { paid: boolean; sameGrantAt: string | null; grantAmount: number }> = {};
    for (const it of items) {
      const paid = paidKeys.has(`event_winner:${it.winnerId}`) || (!!it.eventId && paidKeys.has(`event_pick:${it.eventId}`));
      let sameGrantAt: string | null = null;
      let grantAmount = 0;
      const from = Date.parse(it.winnerAt);
      if (!paid && it.phone.length >= 10 && Number.isFinite(from)) {
        const { data } = await supabase.from("customer_point_ledger").select("created_at,amount,source_key,reason")
          .in("customer_phone", [it.phone, dash(it.phone)]).eq("change_type", "grant")
          .gte("created_at", new Date(from).toISOString()).lt("created_at", new Date(from + 2 * 86400000).toISOString())
          .order("created_at", { ascending: true }).limit(10);
        // 다른 이벤트 당첨 지급(다시 뽑기 등) 또는 손으로 준 것만. 주문 자동적립·시청 선물은 뺌
        const manual = ((data || []) as { created_at?: string; amount?: number; source_key?: string | null; reason?: string | null }[]).find((r) => {
          const key = clean(r.source_key);
          if (key) return key.startsWith("event_winner:") || key.startsWith("event_pick:");
          return !clean(r.reason).includes("자동적립");
        });
        if (manual) { sameGrantAt = clean(manual.created_at) || null; grantAmount = Number(manual.amount) || 0; }
      }
      results[it.winnerId] = { paid, sameGrantAt, grantAmount };
    }
    return NextResponse.json({ ok: true, results });
  }

  return NextResponse.json({ ok: false, message: "알 수 없는 요청" }, { status: 400 });
}
