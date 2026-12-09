import { NextRequest, NextResponse } from "next/server";
import { sendKakaoNotify } from "@/lib/kakaoNotifyServer";
import { cartProductSummary } from "@/lib/kakaoNotify";
import { createClient } from "@supabase/supabase-js";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { checkoutReminderCopy } from "@/lib/cartHoldDetail";
import { parseShopInfo, SHOP_INFO_KEYS, type ShopBankAccountId } from "@/lib/shopInfo";
import { buildCartHoldSummary } from "@/lib/cartHoldSummary";
import { sweepExpiredCartHolds } from "@/lib/cartHoldSweep";
import { extendedHoldExpiry } from "@/lib/cartHoldExtend";
import { readAutomationAdminActivity } from "@/lib/liveAutomationAdminActivity";
import { readExposedProductIds } from "@/lib/cartExposureServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL 없음");
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY 없음");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
const cleanKey = (v: unknown) => String(v ?? "").trim().slice(0, 80);
const digits = (v: unknown) => String(v ?? "").replace(/[^0-9]/g, "");

async function loadBankAccounts(supabase: ReturnType<typeof getSupabaseAdmin>) {
  const { data, error } = await supabase.from("settings").select("key,value").in("key", [...SHOP_INFO_KEYS]);
  if (error) throw new Error("입금계좌 설정 조회 실패: " + error.message);
  return parseShopInfo((data || []) as Array<{ key: string; value: unknown }>).bankAccounts.filter((account) => account.enabled);
}

async function activeBroadcastProductIds(supabase: ReturnType<typeof getSupabaseAdmin>) {
  const { data: bcs } = await supabase
    .from("broadcasts")
    .select("id,public_title,started_at,status,is_deleted")
    .order("started_at", { ascending: false })
    .limit(20);
  const active = ((bcs || []) as Record<string, unknown>[]).find(
    (b) => b.is_deleted !== true && String(b.status || "").toUpperCase() === "ON",
  );
  if (!active?.id) return { title: "", id: "", ids: null as Set<string> | null };
  const { data: bps } = await supabase
    .from("broadcast_products")
    .select("product_id,is_visible")
    .eq("broadcast_id", active.id)
    .limit(500);
  return {
    id: String(active.id),
    title: String(active.public_title ?? "").trim(),
    ids: new Set(((bps || []) as Record<string, unknown>[])
      .filter((b) => b.is_visible !== false)
      .map((b) => String(b.product_id ?? ""))
      .filter(Boolean)),
  };
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSessionFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, error: { message: "관리자 인증이 필요합니다." } }, { status: 401 });
  try {
    const supabase = getSupabaseAdmin();
    const searchParams = new URL(request.url).searchParams;
    const scopeAll = searchParams.get("scope") === "all";
    const summaryOnly = searchParams.get("summary") === "1";
    // [㉛] 담김 현황을 볼 때마다 만료 줄을 먼저 서버에서 정리(비움 기록 expired + 삭제). 실패해도 목록은 정상.
    // [2026-11-26] 실시간 주문서 위 숫자(summary)는 10초마다 와서 매번 정리까지 하면 2초씩 걸렸다(운영 실측).
    //   숫자는 아래에서 «아직 안 끝난 줄(expires_at > 지금)»만 세므로 정리 없이도 같은 값 → summary 땐 정리 생략
    //   (정리는 담김 현황 창을 열 때·5분 cron 이 그대로 함).
    if (!summaryOnly) {
      try { await sweepExpiredCartHolds(supabase); } catch { /* 무시 */ }
    }
    let broadcastTitle = "";
    let broadcastId = ""; // [2026-11-29] 장바구니 손님 채팅 배지용(읽기만)
    let allowedProductIds: Set<string> | null = null;
    // [2026-11-26] 방송 상품·담김 줄·자동 테스트 활동을 «동시에» 읽음(서로 안 기다림, 결과 같음)
    const activePromise = scopeAll ? null : activeBroadcastProductIds(supabase);
    const automationPromise = readAutomationAdminActivity(supabase);
    automationPromise.catch(() => {}); // 일찍 return 할 때 «처리 안 된 실패» 경고 방지(아래 await 에서는 그대로 실패)

    const nowIso = new Date().toISOString();
    const resultPromise = summaryOnly
      ? await supabase
          .from("cart_reservations")
          .select("session_key,product_id,qty")
          .gt("expires_at", nowIso)
          .order("expires_at", { ascending: true })
          .limit(2000)
      : await supabase
          .from("cart_reservations")
          .select("*")
          .gt("expires_at", nowIso)
          .order("expires_at", { ascending: true })
          .limit(2000);
    const [result, active] = await Promise.all([resultPromise, activePromise]);
    if (active) {
      broadcastTitle = active.title;
      broadcastId = active.id;
      allowedProductIds = active.ids;
    }
    const { data, error } = result;
    if (error) return NextResponse.json({ ok: false, error: { message: error.message } }, { status: 500 });

    const automation = await automationPromise;
    let rows = [...(data || []), ...automation.holds] as Record<string, unknown>[];
    // [2026-12-10] 지금 방송 상품만 볼 때 빠지는 장바구니(지난 방송·판매 안 하는 상품) 손님 수 — 화면에 «보기» 안내용
    let otherSessions = 0;
    if (allowedProductIds) {
      const hiddenKeys = new Set<string>();
      const shownKeys = new Set<string>();
      for (const r of rows) {
        const key = String(r.session_key ?? "");
        if (allowedProductIds.has(String(r.product_id ?? ""))) shownKeys.add(key); else hiddenKeys.add(key);
      }
      otherSessions = Array.from(hiddenKeys).filter((k) => !shownKeys.has(k)).length;
      rows = rows.filter((r) => allowedProductIds!.has(String(r.product_id ?? "")));
    }

    // 실시간 주문 상단 버튼은 상세 고객·상품·계좌 정보를 필요로 하지 않는다.
    // 경량 집계 응답을 사용해 10초 갱신 중에도 DB와 브라우저 부담을 최소화한다.
    if (summaryOnly) {
      return NextResponse.json({
        ok: true,
        summary: buildCartHoldSummary(rows),
        scope: allowedProductIds ? "broadcast" : "all",
        broadcastTitle,
      }, {
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      });
    }

    const ids = Array.from(new Set(rows.map((r) => String(r.product_id ?? "")).filter(Boolean)));
    const names: Record<string, string> = {};
    if (ids.length > 0) {
      const { data: prods, error: prodErr } = await supabase.from("products").select("id, product_name").in("id", ids);
      if (prodErr) return NextResponse.json({ ok: false, error: { message: "상품명 조회 실패: " + prodErr.message } }, { status: 500 });
      for (const p of (prods || []) as Record<string, unknown>[]) names[String(p.id)] = String(p.product_name ?? "").trim();
    }

    const phones = Array.from(new Set(rows.map((r) => String(r.customer_phone ?? "")).filter(Boolean)));
    const who: Record<string, { nickname: string; name: string }> = {};
    if (phones.length > 0) {
      const { data: ords } = await supabase.from("orders").select("*").in("customer_phone", phones).limit(500);
      for (const o of (ords || []) as Record<string, unknown>[]) {
        const ph = String(o.customer_phone ?? "").trim();
        if (!ph) continue;
        const prev = who[ph] || { nickname: "", name: "" };
        who[ph] = {
          nickname: prev.nickname || String((o.youtube_nickname as string) || (o.nickname as string) || "").trim(),
          name: prev.name || String((o.customer_name as string) || (o.name as string) || "").trim(),
        };
      }
      // [2026-08-30] 서울번호는 옛 표기(026-4906-376)와 새 표기(02-6490-6376)가 섞여 저장된다.
      const hyphs = (d: string) => {
        const out = [d];
        if (d.length === 11) out.push(`${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`);
        if (d.length === 10) {
          out.push(`${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`);
          if (d.startsWith("02")) out.push(`${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`);
        }
        if (d.length === 9 && d.startsWith("02")) out.push(`${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`);
        return out;
      };
      const phoneVariants = Array.from(new Set(phones.flatMap((p) => hyphs(p))));
      const { data: custs } = await supabase.from("customers").select("customer_phone,youtube_nickname,customer_name").in("customer_phone", phoneVariants).limit(500);
      for (const c of (custs || []) as Record<string, unknown>[]) {
        const ph = String(c.customer_phone ?? "").replace(/[^0-9]/g, "");
        if (!ph) continue;
        const prev = who[ph] || { nickname: "", name: "" };
        who[ph] = { nickname: prev.nickname || String(c.youtube_nickname ?? "").trim(), name: prev.name || String(c.customer_name ?? "").trim() };
      }
    }

    // [2026-12-10] 지금 손님 화면에서 담을 수 없는 상품(방송 OFF+진열 없음·지난 방송 상품)인지 — 표시 전용
    const exposed = await readExposedProductIds(supabase).catch(() => null);
    const holds = rows.map((r) => {
      const ph = String(r.customer_phone ?? "");
      const fallbackProductName = names[String(r.product_id ?? "")] || "상품";
      const snapshotName = String(r.product_name ?? "").trim();
      const rawPrice = r.unit_price;
      const unitPrice = rawPrice === null || rawPrice === undefined || String(rawPrice).trim() === "" ? null : Math.max(0, Math.floor(Number(rawPrice) || 0));
      return {
        isTest: Boolean(r.automation_actor_id),
        sessionKey: String(r.session_key ?? ""),
        kakaoId: String(r.kakao_id ?? "").trim(),
        phone: ph,
        nickname: String(r.nickname ?? "").trim() || who[ph]?.nickname || "",
        name: String(r.customer_name ?? "").trim() || who[ph]?.name || "",
        productId: String(r.product_id ?? ""),
        productName: snapshotName || fallbackProductName,
        fallbackProductName,
        detailName: String(r.detail_name ?? "").trim(),
        unitPrice,
        legacySnapshot: !snapshotName,
        color: String(r.color ?? ""),
        size: String(r.size ?? ""),
        qty: Number(r.qty) || 0,
        expiresAt: String(r.expires_at ?? ""),
        createdAt: String(r.created_at ?? ""),
        lastSyncedAt: String(r.last_synced_at ?? ""),
        listed: exposed ? exposed.has(String(r.product_id ?? "")) : true,
      };
    });

    const sessions = new Map<string, { cartStartedAt: string; cartExpiresAt: string; phone: string; kakaoId: string }>();
    for (const hold of holds) {
      const startedMs = new Date(hold.createdAt).getTime();
      const expiresMs = new Date(hold.expiresAt).getTime();
      const current = sessions.get(hold.sessionKey);
      if (!current || (Number.isFinite(startedMs) && startedMs < new Date(current.cartStartedAt).getTime())) {
        sessions.set(hold.sessionKey, {
          cartStartedAt: hold.createdAt,
          cartExpiresAt: !current || (Number.isFinite(expiresMs) && expiresMs > new Date(current.cartExpiresAt).getTime())
            ? hold.expiresAt
            : current.cartExpiresAt,
          phone: digits(hold.phone) || current?.phone || "",
          kakaoId: hold.kakaoId || current?.kakaoId || "",
        });
      } else {
        if (Number.isFinite(expiresMs) && expiresMs > new Date(current.cartExpiresAt).getTime()) current.cartExpiresAt = hold.expiresAt;
        if (!current.phone && hold.phone) current.phone = digits(hold.phone);
        if (!current.kakaoId && hold.kakaoId) current.kakaoId = hold.kakaoId;
      }
    }

    const sessionKeys = Array.from(sessions.keys());
    const groupMeta: Record<string, Record<string, unknown>> = {};
    for (const [key, value] of sessions) {
      groupMeta[key] = {
        cartStartedAt: value.cartStartedAt,
        isRegistered: false,
        validOrderCount: 0,
        lastOrderAt: "",
        overrideAccount: null,
      };
    }

    if (sessionKeys.length > 0) {
      const identities = Array.from(sessions.entries()).map(([sessionKey, value]) => ({ sessionKey, phone: value.phone, kakaoId: value.kakaoId }));
      const { data: memberRows, error: memberError } = await supabase.rpc("admin_cart_customer_order_meta", { p_identities: identities });
      if (memberError) throw new Error("장바구니 고객 주문이력 조회 실패: " + memberError.message);
      for (const row of (memberRows || []) as Record<string, unknown>[]) {
        const key = cleanKey(row.session_key);
        if (!key || !groupMeta[key]) continue;
        groupMeta[key].isRegistered = row.is_registered === true;
        groupMeta[key].validOrderCount = Math.max(0, Number(row.valid_order_count) || 0);
        groupMeta[key].lastOrderAt = String(row.last_order_at ?? "");
      }

      const { data: overrideRows, error: overrideError } = await supabase
        .from("cart_bank_account_overrides")
        .select("session_key,cart_started_at,cart_expires_at,account_id,bank_name,bank_account,bank_holder,assigned_at")
        .in("session_key", sessionKeys)
        .eq("status", "active")
        .gt("cart_expires_at", new Date().toISOString())
        .order("assigned_at", { ascending: false });
      if (overrideError) throw new Error("장바구니 지정계좌 조회 실패: " + overrideError.message);
      for (const row of (overrideRows || []) as Record<string, unknown>[]) {
        const key = cleanKey(row.session_key);
        const current = sessions.get(key);
        if (!key || !current || groupMeta[key].overrideAccount) continue;
        const overrideStart = new Date(String(row.cart_started_at ?? "")).getTime();
        const overrideExpiry = new Date(String(row.cart_expires_at ?? "")).getTime();
        const currentStart = new Date(current.cartStartedAt).getTime();
        if (!Number.isFinite(overrideStart) || !Number.isFinite(overrideExpiry) || overrideStart > currentStart || overrideExpiry <= Date.now()) continue;
        groupMeta[key].overrideAccount = {
          id: String(row.account_id ?? ""),
          bankName: String(row.bank_name ?? ""),
          bankAccount: String(row.bank_account ?? ""),
          bankHolder: String(row.bank_holder ?? ""),
          assignedAt: String(row.assigned_at ?? ""),
        };
      }
    }

    const bankAccounts = await loadBankAccounts(supabase);

    // [2026-08-30 사장님 지적] "클릭해도 아무 반응없음" — 실제로는 발송됐는데
    //   보냈는지·손님이 봤는지 화면에서 확인할 방법이 없어 안 된 것처럼 보였다.
    //   → 장바구니마다 마지막 알림의 발송/확인 상태를 같이 내려준다. (읽기 전용)
    const alertBySession: Record<string, { sentAt: string; seenAt: string }> = {};
    try {
      const sessionKeys = Array.from(new Set(rows.map((r) => String(r.session_key ?? "")).filter(Boolean))).slice(0, 250);
      if (sessionKeys.length > 0) {
        const { data: alertRows } = await supabase
          .from("customer_site_alerts")
          .select("target_session_key, created_at, seen_at")
          .in("target_session_key", sessionKeys)
          .eq("kind", "checkout_reminder")
          .order("created_at", { ascending: false })
          .limit(1000);
        for (const a of (alertRows || []) as Record<string, unknown>[]) {
          const k = String(a.target_session_key ?? "");
          if (!k || alertBySession[k]) continue;   // 최신순이라 첫 줄이 마지막 알림
          alertBySession[k] = { sentAt: String(a.created_at ?? ""), seenAt: String(a.seen_at ?? "") };
        }
      }
    } catch {
      /* 알림 상태 표시는 보조 기능 — 실패해도 담김 목록은 정상 표시 */
    }

    return NextResponse.json({
      ok: true,
      holds,
      groupMeta,
      bankAccounts,
      alerts: alertBySession,
      scope: allowedProductIds ? "broadcast" : "all",
      broadcastTitle,
      broadcastId,
      otherSessions,
      broadcastOn: Boolean(broadcastId),
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: { message: String(e?.message ?? e) } }, { status: 500 });
  }
}

async function sendReminders(supabase: ReturnType<typeof getSupabaseAdmin>, requestedKeys: string[], sentBy: string) {
  const keys = Array.from(new Set(requestedKeys.map(cleanKey).filter((k) => k.length >= 6))).slice(0, 250);
  if (keys.length === 0) return { sent: 0, skipped: 0 };
  const nowIso = new Date().toISOString();
  const { data: holdRows, error } = await supabase
    .from("cart_reservations")
    .select("*")
    .in("session_key", keys)
    .gt("expires_at", nowIso)
    .limit(4000);
  if (error) throw new Error(error.message);

  const targets = new Map<string, { phone: string | null; expiresAt: string }>();
  // [2026-10-26] 카톡 알림톡 변수용(닉네임·상품 이름) — 읽기만
  const kakaoInfo = new Map<string, { nickname: string; products: string[] }>();
  for (const row of (holdRows || []) as Record<string, unknown>[]) {
    const key = cleanKey(row.session_key);
    if (!key) continue;
    const info = kakaoInfo.get(key) || { nickname: "", products: [] };
    info.nickname = info.nickname || String(row.nickname ?? "").trim();
    const pname = String(row.product_name ?? "").trim() || String(row.detail_name ?? "").trim();
    if (pname) info.products.push(pname);
    kakaoInfo.set(key, info);
    const expiresAt = String(row.expires_at ?? "");
    const prev = targets.get(key);
    if (!prev || new Date(expiresAt).getTime() < new Date(prev.expiresAt).getTime()) {
      targets.set(key, { phone: String(row.customer_phone ?? "").replace(/[^0-9]/g, "") || null, expiresAt });
    }
  }
  if (targets.size === 0) return { sent: 0, skipped: keys.length };

  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString();
  const targetKeys = Array.from(targets.keys());
  const { data: recent } = await supabase
    .from("customer_site_alerts")
    .select("target_session_key")
    .in("target_session_key", targetKeys)
    .eq("kind", "checkout_reminder")
    .gte("created_at", cutoff);
  const recentlySent = new Set(((recent || []) as Record<string, unknown>[]).map((r) => cleanKey(r.target_session_key)).filter(Boolean));
  const copy = checkoutReminderCopy();
  const rows = targetKeys.filter((key) => !recentlySent.has(key)).map((key) => ({
    target_session_key: key,
    customer_phone: targets.get(key)?.phone || null,
    kind: "checkout_reminder",
    title: copy.title,
    message: copy.message,
    is_active: true,
    expires_at: targets.get(key)?.expiresAt || new Date(Date.now() + 4 * 60 * 60_000).toISOString(),
    sent_by: sentBy,
  }));
  if (rows.length > 0) {
    await supabase.from("customer_site_alerts").update({ is_active: false }).in("target_session_key", rows.map((r) => r.target_session_key)).eq("kind", "checkout_reminder").eq("is_active", true);
    const { error: insertError } = await supabase.from("customer_site_alerts").insert(rows);
    if (insertError) throw new Error(insertError.message);
  }
  // [2026-10-26 사장님 「사이트 닫으면 모른다」] 쪽지가 새로 간 손님에게만 카톡 알림톡(주문서 제출 안내)도 — 템플릿 ID 설정돼 있을 때만.
  //   2분 안 중복은 위에서 이미 빠짐. 실패해도 쪽지는 그대로.
  let kakao: { status: string; sent: number; message?: string } | undefined;
  if (rows.length > 0) {
    const kakaoTargets = rows.filter((r) => r.customer_phone).map((r) => {
      const info = kakaoInfo.get(r.target_session_key) || { nickname: "", products: [] };
      return { phone: r.customer_phone, vars: { 닉네임: info.nickname || "고객", 상품: cartProductSummary(info.products) || "방송 상품" } };
    });
    kakao = kakaoTargets.length
      ? await sendKakaoNotify(supabase, "cart", kakaoTargets, sentBy).catch((e) => ({ status: "fail", sent: 0, message: String(e?.message ?? e) }))
      : { status: "no_phone", sent: 0 };
  }
  return { sent: rows.length, skipped: keys.length - rows.length, kakao };
}

// [㉛] 관리자 비우기 = 영구 비움 기록(cart_clear_marks). 세션키 + 그 세션의 kakao_id(우선)·전화로 기록해
//   다른 탭·다른 브라우저(세션키가 달라도 같은 손님)에서도 옛 장바구니가 되살아나지 않게 한다. 표시용 선점 전용.
//   기록 성공 = true. 실패(테이블 없음 등)면 false → 호출부가 예전 3분 회수 지시로 대신한다.
async function writeAdminClearMarks(supabase: any, keys: string[], reason: "admin_clear" | "admin_clear_all"): Promise<boolean> {
  try {
    const { data: rows } = await supabase.from("cart_reservations").select("session_key,kakao_id,customer_phone").in("session_key", keys).limit(5000);
    const bySession = new Map<string, { kakao: string; phone: string }>();
    for (const row of (rows || []) as Record<string, unknown>[]) {
      const key = cleanKey(row.session_key);
      const prev = bySession.get(key) || { kakao: "", phone: "" };
      bySession.set(key, {
        kakao: prev.kakao || String(row.kakao_id ?? "").trim(),
        phone: prev.phone || String(row.customer_phone ?? "").replace(/[^0-9]/g, ""),
      });
    }
    const marks = keys.map((key) => ({
      reason, session_key: key,
      kakao_id: bySession.get(key)?.kakao || null,
      customer_phone: bySession.get(key)?.phone || null,
    }));
    const { error } = await supabase.from("cart_clear_marks").insert(marks);
    return !error;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSessionFromRequest(request);
  if (!session) return NextResponse.json({ ok: false, error: { message: "관리자 인증이 필요합니다." } }, { status: 401 });
  try {
    const body = await request.json().catch(() => ({} as any));
    const action = String(body?.action || "").trim();
    const supabase = getSupabaseAdmin();
    if(['clear-all','remind-all','apply-hold'].includes(action)&&Array.isArray(body.sessionKeys)&&!body.sessionKey){
      body.sessionKeys=body.sessionKeys.filter((key:unknown)=>!cleanKey(key).startsWith('live-auto:'));
      if(body.sessionKeys.length===0)return NextResponse.json({ok:true,cleared:0,sent:0,extended:0,sessions:0});
    }
    const requestedKeys=[body?.sessionKey,...(Array.isArray(body?.sessionKeys)?body.sessionKeys:[])].map(cleanKey);
    if(requestedKeys.some(key=>key.startsWith('live-auto:'))){
      return NextResponse.json({ok:false,error:{message:'자동 실행 장바구니는 자동 실행을 중지하면 비워집니다.'}},{status:409});
    }

    if (action === "set-bank-override") {
      const sessionKey = cleanKey(body?.sessionKey);
      const accountId = String(body?.accountId || "default").trim();
      if (!sessionKey) return NextResponse.json({ ok: false, error: { message: "장바구니 식별값이 없습니다." } }, { status: 400 });
      if (accountId !== "default" && accountId !== "primary" && accountId !== "secondary") {
        return NextResponse.json({ ok: false, error: { message: "선택한 계좌가 올바르지 않습니다." } }, { status: 400 });
      }

      const account = accountId === "default"
        ? null
        : (await loadBankAccounts(supabase)).find((item) => item.id === (accountId as ShopBankAccountId)) || null;
      if (accountId !== "default" && !account) {
        return NextResponse.json({ ok: false, error: { message: "선택한 계좌가 없거나 비활성 상태입니다." } }, { status: 409 });
      }

      const { data: assigned, error } = await supabase.rpc("admin_set_cart_bank_override", {
        p_session_key: sessionKey,
        p_account_id: account?.id || null,
        p_bank_name: account?.bankName || null,
        p_bank_account: account?.bankAccount || null,
        p_bank_holder: account?.bankHolder || null,
        p_assigned_by: String((session as any)?.username || (session as any)?.id || "admin").slice(0, 80),
      });
      if (error) {
        const message = error.message || "장바구니 계좌 저장 실패";
        const status = message.includes("비었거나 만료") ? 409 : 500;
        return NextResponse.json({ ok: false, error: { message } }, { status });
      }
      return NextResponse.json({ ok: true, account: (assigned as any)?.account || null });
    }

    if (action === "remind" || action === "remind-all") {
      const requested = action === "remind" ? [body?.sessionKey] : (Array.isArray(body?.sessionKeys) ? body.sessionKeys : []);
      const result = await sendReminders(supabase, requested, String((session as any)?.username || (session as any)?.id || "admin").slice(0, 80));
      return NextResponse.json({ ok: true, ...result });
    }

    // [2026-11-06] 지금 유지시간 설정을 이미 담긴 장바구니에도 적용(늘리기만). sessionKey 하나 / sessionKeys 여러 개 / 없으면 전체.
    if (action === "apply-hold") {
      const { data: hs } = await supabase.from("settings").select("value").eq("key", "cart_hold_minutes").maybeSingle();
      const minutes = Math.min(43200, Math.max(10, Math.round(Number((hs as any)?.value) || 15)));
      const one = cleanKey(body?.sessionKey);
      const keys = one ? [one] : Array.from(new Set(((Array.isArray(body?.sessionKeys) ? body.sessionKeys : []) as unknown[]).map(cleanKey).filter((k) => k.length >= 6))).slice(0, 250);
      const now = new Date();
      let q = supabase.from("cart_reservations").select("id,session_key,created_at,expires_at").gt("expires_at", now.toISOString()).limit(2000);
      if (keys.length > 0) q = q.in("session_key", keys);
      const { data: rows, error: readError } = await q;
      if (readError) return NextResponse.json({ ok: false, error: { message: readError.message } }, { status: 500 });
      let extended = 0;
      const sessionMax = new Map<string, string>();
      for (const row of (rows || []) as Array<Record<string, unknown>>) {
        const next = extendedHoldExpiry(row.created_at, row.expires_at, minutes, now);
        if (!next) continue;
        const { data: done, error } = await supabase.from("cart_reservations").update({ expires_at: next })
          .eq("id", row.id as any).eq("expires_at", row.expires_at as any).select("id");
        if (error) return NextResponse.json({ ok: false, extended, error: { message: error.message } }, { status: 500 });
        if ((done || []).length > 0) {
          extended += 1;
          const sk = String(row.session_key ?? "");
          if (!sessionMax.has(sk) || sessionMax.get(sk)! < next) sessionMax.set(sk, next);
        }
      }
      // 장바구니에 지정해 둔 입금 계좌도 같이 늘림(안 늘리면 옛 만료 시각에 지정이 풀림)
      for (const [sk, next] of sessionMax) {
        await supabase.from("cart_bank_account_overrides").update({ cart_expires_at: next })
          .eq("session_key", sk).eq("status", "active").lt("cart_expires_at", next);
      }
      return NextResponse.json({ ok: true, extended, sessions: sessionMax.size, minutes });
    }

    // [2026-08-31 사장님 요청] 일괄 비우기 — clear 와 동일 로직을 여러 세션에 적용 (표시용 선점만, 재고·주문·돈 무접촉)
    if (action === "clear-all") {
      const keys = Array.from(new Set(((Array.isArray(body?.sessionKeys) ? body.sessionKeys : []) as unknown[]).map(cleanKey).filter((k) => k.length >= 6))).slice(0, 250);
      if (keys.length === 0) return NextResponse.json({ ok: false, error: { message: "sessionKeys 없음" } }, { status: 400 });
      const marked = await writeAdminClearMarks(supabase, keys, "admin_clear_all"); // 지우기 «전»에 kakao_id·전화를 읽어 둔다
      const { error } = await supabase.from("cart_reservations").delete().in("session_key", keys);
      if (error) return NextResponse.json({ ok: false, error: { message: error.message } }, { status: 500 });
      const nowIso = new Date().toISOString();
      await supabase.from("cart_bank_account_overrides").update({ status: "cancelled", cancelled_at: nowIso }).in("session_key", keys).eq("status", "active");
      for (const key of marked ? [] : keys) { // [㉛] 영구 기록이 됐으면 예전 3분 회수 지시는 쓰지 않는다
        try {
          const rk = `cart_revoke_${key}`.slice(0, 250);
          const { data: ex } = await supabase.from("settings").select("key").eq("key", rk).limit(1);
          if (Array.isArray(ex) && ex.length > 0) await supabase.from("settings").update({ value: nowIso }).eq("key", rk);
          else await supabase.from("settings").insert({ key: rk, value: nowIso });
        } catch { /* 회수 지시 실패해도 비우기 자체는 유지 */ }
      }
      return NextResponse.json({ ok: true, cleared: keys.length });
    }

    const sessionKey = cleanKey(body?.sessionKey);
    if (action !== "clear") return NextResponse.json({ ok: false, error: { message: "알 수 없는 action" } }, { status: 400 });
    if (!sessionKey) return NextResponse.json({ ok: false, error: { message: "sessionKey 없음" } }, { status: 400 });

    const marked = await writeAdminClearMarks(supabase, [sessionKey], "admin_clear"); // 지우기 «전»에 kakao_id·전화를 읽어 둔다
    const { error } = await supabase.from("cart_reservations").delete().eq("session_key", sessionKey);
    await supabase.from("cart_bank_account_overrides").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("session_key", sessionKey).eq("status", "active");
    if (!marked) { // [㉛] 영구 기록이 안 됐을 때만 예전 3분 회수 지시로 대신
      try {
        const rk = `cart_revoke_${sessionKey}`.slice(0, 250);
        const { data: ex } = await supabase.from("settings").select("key").eq("key", rk).limit(1);
        if (Array.isArray(ex) && ex.length > 0) await supabase.from("settings").update({ value: new Date().toISOString() }).eq("key", rk);
        else await supabase.from("settings").insert({ key: rk, value: new Date().toISOString() });
      } catch { /* 회수 지시 실패해도 해제 자체는 유지 */ }
    }
    if (error) return NextResponse.json({ ok: false, error: { message: error.message } }, { status: 500 });
    return NextResponse.json({ ok: true, cleared: true });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: { message: String(e?.message ?? e) } }, { status: 500 });
  }
}
