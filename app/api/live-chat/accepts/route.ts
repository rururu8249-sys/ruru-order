// [2026-12-08 사장님 06:43] 방송 접수 목록 — 채팅 글을 «접수»로 표시하고, 그 방송 주문서와 맞춰 본다.
//   GET  ?bc=방송id                → 접수 목록 + 줄마다 맞는 주문서(카카오 계정 같음 → 닉네임 같음 → 비슷한 닉네임)
//   POST {bc, messageId, action}    → add / remove (settings 한 줄 live_accepts_v1:<방송id> 에 글 번호만, 값 비교로 겹침 방지)
//   [2026-12-17] GET ?bc=&catalog=1 → 접수 상품 고르기용 방송 상품(이름·색상·사이즈, 읽기만) / POST action lines → 그 접수에 «접수 상품 줄» 저장(관리자만 보는 기록, 주문·장바구니·재고 무접촉)
//   관리자 로그인 또는 «방송 접수» 권한(총관리자·보조). 바뀌면 소식 live_accepts:<방송id> → 다른 화면이 바로 다시 읽음. 주문·입금·돈 무접촉(주문은 읽기만), 채팅에 글 안 올림.
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/youtube";
import { verifyAdminSessionFromRequest } from "@/lib/admin-auth";
import { chatIdentityFromRequest, sameChatOrigin, verifiedChatRole } from "@/lib/liveChatSession";
import { siteChatPlainText } from "@/lib/siteChatLog";
import { pokeLiveSetting } from "@/lib/liveEvents";
import { cleanAcceptLines, liveAcceptsKey, matchAccept, parseAccepts, serializeAccepts, type AcceptOrderGroup, type AcceptOrderRow } from "@/lib/liveAccepts";
import { loadChatCommandProducts } from "@/lib/liveChatProductCommandServer";
import { detailProducts } from "@/lib/productDetailModel";
import { readOrderItemOptionChoices } from "@/lib/orderItemOptionChoices";
import { normalizeSizeLabel } from "@/lib/sizeNormalize";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (message: string, status = 400) => reply({ ok: false, message }, status);
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const text = (v: unknown) => String(v ?? "").trim();

async function authorized(request: NextRequest) {
  if (await verifyAdminSessionFromRequest(request)) return true;
  const identity = chatIdentityFromRequest(request);
  return identity ? Boolean((await verifiedChatRole(getServiceClient(), identity)).accept) : false;
}

type Db = ReturnType<typeof getServiceClient>;

async function fetchAll(q: () => any, max = 6000): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const ORDER_COLS = "id,order_lookup_code,youtube_nickname,customer_name,kakao_id,product_name,color,size,qty,created_at,admin_order_status_v2,order_manage_status,payment_method,broadcast_id,is_test_order";

/** 그 방송 주문서(주문에 적힌 방송 또는 방송 시간 안) → 주문서별 묶음 */
async function orderGroupsOfBroadcast(sb: Db, bc: string): Promise<AcceptOrderGroup[]> {
  const { data: b } = await sb.from("broadcasts").select("id,started_at,ended_at").eq("id", bc).maybeSingle();
  const start = text(b?.started_at);
  const end = text(b?.ended_at) || new Date().toISOString();
  const base = () => sb.from("orders").select(ORDER_COLS).neq("is_deleted", true);
  const [a, c] = await Promise.all([
    fetchAll(() => base().eq("broadcast_id", bc).order("id")),
    start ? fetchAll(() => base().gte("created_at", start).lte("created_at", end).order("id")) : Promise.resolve([]),
  ]);
  const rows = new Map<string, any>();
  for (const r of [...a, ...c]) rows.set(String(r.id), r);
  const groups = new Map<string, AcceptOrderGroup & { live: number }>();
  for (const r of [...rows.values()].sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)))) {
    const code = text(r.order_lookup_code) || `#${r.id}`;
    const canceled = `${text(r.admin_order_status_v2)} ${text(r.order_manage_status)}`.includes("취소");
    const g = groups.get(code) || { code, nickname: text(r.youtube_nickname), name: text(r.customer_name), createdAt: text(r.created_at), status: text(r.admin_order_status_v2), payment: text(r.payment_method), canceled: true, items: [], kakaoId: text(r.kakao_id), sizes: [] as string[], rows: [] as AcceptOrderRow[], live: 0 };
    if (!canceled) { g.live += 1; g.status = text(r.admin_order_status_v2) || g.status; }
    const opt = [r.color, r.size].map(text).filter((v) => v && v !== "없음").join("/");
    if (!canceled && text(r.size) && text(r.size) !== "없음") g.sizes!.push(text(r.size));
    g.rows!.push({ name: text(r.product_name), color: text(r.color) === "없음" ? "" : text(r.color), size: text(r.size) === "없음" ? "" : text(r.size), qty: Number(r.qty) || 1, canceled });
    g.items.push(`${text(r.product_name)}${opt ? ` ${opt}` : ""} ×${Number(r.qty) || 1}${canceled ? " (취소)" : ""}`);
    groups.set(code, g);
  }
  return [...groups.values()].map(({ live, ...g }) => ({ ...g, canceled: live === 0 }));
}

const uniq = (list: unknown[]) => [...new Set(list.map(text).filter((v) => v && v !== "없음"))];

/** 접수 상품 고르기 목록 — 채팅 상품 선택(/상품)과 같은 방송 상품, 옵션은 상품 행에서 읽기만 */
const LETTER_SIZES = new Set(["XS", "S", "M", "L", "XL", "2XL", "3XL"]);
function specChipSizes(row: Record<string, unknown>): string[] {
  let note: unknown = row.product_note;
  if (typeof note === "string") { try { note = JSON.parse(note); } catch { note = null; } }
  const chips = note && typeof note === "object" && Array.isArray((note as { spec_chips?: unknown }).spec_chips) ? (note as { spec_chips: unknown[] }).spec_chips : [];
  const out: string[] = [];
  for (const chip of chips) for (const part of String(chip ?? "").split(/[,/·\s]+/)) {
    const t = part.trim();
    if (!t) continue;
    const n = normalizeSizeLabel(t);
    if (LETTER_SIZES.has(n)) out.push(n);
    else if (/^\d{2,3}$/.test(t)) out.push(t);
    else return []; // 사이즈가 아닌 글이 섞인 칩(「블랙 S~M품절」 등)이면 안 씀
  }
  return out.length >= 2 ? uniq(out) : [];
}
async function acceptCatalog(sb: Db, bc: string) {
  const cands = await loadChatCommandProducts(sb, bc);
  const ids = [...new Set(cands.map((c) => c.productId))];
  const rows = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("products").select("*").in("id", ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const r of data || []) rows.set(String(r.id), r);
  }
  return cands.map((c) => {
    const row = rows.get(c.productId);
    let colors: string[] = [], sizes: string[] = [];
    if (row && c.detailName) {
      const d = detailProducts(row).find((x) => x.detailName === c.detailName);
      if (d) { colors = uniq(d.colors); sizes = uniq(d.sizes); }
    } else if (row) {
      const ch = readOrderItemOptionChoices(row as { product_note?: unknown });
      if (ch) { colors = uniq(ch.rows.map((r) => r.color)); sizes = uniq(ch.rows.map((r) => r.size)); }
    }
    // [2026-12-17 사장님 「한눈에 정보에 사이즈 표기 적어 둘 거」] 등록 사이즈가 없으면 한눈에 정보 칩 중 사이즈처럼 생긴 것(XS~3XL·숫자)을 고르기 버튼으로
    if (row && !sizes.length) sizes = specChipSizes(row);
    return { productId: c.productId, detailName: c.detailName, name: text(c.texts[0]) || c.detailName, texts: c.texts, imageUrl: c.imageUrl || "", soldOut: c.soldOut, colors, sizes };
  });
}

export async function GET(request: NextRequest) {
  if (!await authorized(request)) return fail("관리자만 볼 수 있어요.", 403);
  const bc = request.nextUrl.searchParams.get("bc") || "";
  if (!uuid.test(bc)) return fail("방송을 선택해 주세요.");
  const sb = getServiceClient();
  if (request.nextUrl.searchParams.get("catalog") === "1") {
    try { return reply({ ok: true, catalog: await acceptCatalog(sb, bc) }); }
    catch { return fail("방송 상품을 읽지 못했어요.", 503); }
  }
  try {
    const { data: srow, error: sErr } = await sb.from("settings").select("value").eq("key", liveAcceptsKey(bc)).maybeSingle();
    if (sErr) return fail("접수 목록을 읽지 못했어요.", 503);
    const entries = parseAccepts(srow?.value);
    if (!entries.length) return reply({ ok: true, items: [] });
    const { data: msgs, error: mErr } = await sb.from("live_chat_messages").select("id,broadcast_id,kakao_id,nickname,body,created_at,bot_ref").in("id", entries.map((e) => e.mid));
    if (mErr) return fail("채팅 글을 읽지 못했어요.", 503);
    const byId = new Map((msgs || []).map((m: any) => [Number(m.id), m]));
    const groups = await orderGroupsOfBroadcast(sb, bc);
    const items = entries.map((e) => {
      const m = byId.get(e.mid);
      if (!m) return null;
      const nickname = text(m.nickname);
      return {
        mid: e.mid, addedAt: e.addedAt, lines: e.lines || [], at: text(m.created_at), nickname,
        body: siteChatPlainText(text(m.body)), fromYoutube: text(m.bot_ref).startsWith("yt:"),
        match: matchAccept({ nickname, kakaoId: text(m.kakao_id) }, groups),
      };
    }).filter(Boolean);
    return reply({ ok: true, items });
  } catch (e) {
    return fail(e instanceof Error ? `읽지 못했어요: ${e.message}` : "읽지 못했어요.", 503);
  }
}

export async function POST(request: NextRequest) {
  if (!sameChatOrigin(request) || !await authorized(request)) return fail("관리자만 접수할 수 있어요.", 403);
  const raw = await request.json().catch(() => null);
  const bc = String(raw?.bc || ""), mid = Number(raw?.messageId), action = raw?.action === "remove" ? "remove" : raw?.action === "lines" ? "lines" : "add";
  const newLines = action === "lines" ? cleanAcceptLines(raw?.lines) : [];
  if (!uuid.test(bc) || !Number.isInteger(mid) || mid <= 0) return fail("잘못된 요청이에요.");
  const sb = getServiceClient();
  if (action !== "remove") {
    const { data: m } = await sb.from("live_chat_messages").select("id,broadcast_id").eq("id", mid).maybeSingle();
    if (!m || text(m.broadcast_id) !== bc) return fail("이 방송 채팅 글이 아니에요.", 404);
  }
  const key = liveAcceptsKey(bc);
  for (let i = 0; i < 5; i += 1) {
    const { data: cur, error } = await sb.from("settings").select("value").eq("key", key).maybeSingle();
    if (error) return fail("접수 목록을 읽지 못했어요.", 503);
    const oldRaw = cur ? String(cur.value ?? "") : "";
    const list = parseAccepts(oldRaw);
    const has = list.some((e) => e.mid === mid);
    const next = action === "lines"
      ? (has ? list.map((e) => e.mid === mid ? { mid: e.mid, addedAt: e.addedAt, ...(newLines.length ? { lines: newLines } : {}) } : e) : [...list, { mid, addedAt: new Date().toISOString(), ...(newLines.length ? { lines: newLines } : {}) }])
      : action === "add" ? (has ? list : [...list, { mid, addedAt: new Date().toISOString() }]) : list.filter((e) => e.mid !== mid);
    if (action !== "lines" && has === (action === "add")) return reply({ ok: true, accepted: action !== "remove", count: next.length });
    const newRaw = serializeAccepts(next);
    if (!cur) {
      const { error: insErr } = await sb.from("settings").insert({ key, value: newRaw });
      if (!insErr) { await pokeLiveSetting(`live_accepts:${bc}`); return reply({ ok: true, accepted: action !== "remove", count: next.length }); }
    } else {
      const { data: upd, error: upErr } = await sb.from("settings").update({ value: newRaw }).eq("key", key).eq("value", oldRaw).select("key");
      if (!upErr && Array.isArray(upd) && upd.length > 0) { await pokeLiveSetting(`live_accepts:${bc}`); return reply({ ok: true, accepted: action !== "remove", count: next.length }); }
    }
  }
  return fail("동시에 바뀌어서 저장하지 못했어요. 다시 눌러 주세요.", 409);
}
