// app/api/subscribe-verify/route.ts
// [2026-11-01] 손님 「구독중」 캡처 인증 — GET: 인증돼 있나 / POST: 캡처 올려 AI 확인.
//   돈 계산은 하지 않는다(기록만). 배송비는 주문 제출 서버가 이 기록 + 설정 시간으로 다시 판단한다.
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { callGeminiJson } from "@/lib/geminiJson";
import { buildSubscribeCheckPrompt, isSubscribeFreeShipActive, judgeSubscribeShot, parseAiJudge } from "@/lib/subscribeFreeShip";
import {
  SUBSCRIBE_PROOF_BUCKET,
  cleanKakaoId,
  ensureSubscribeProofBucket,
  isKakaoSubscribeVerified,
  readSubscribeFreeShipConfig,
  readSubscribeBenefitStatus,
  resolveSubscribeBenefitWindow,
} from "@/lib/subscribeFreeShipServer";
import { loadSubscribeShipCredit } from "@/lib/subscribeShipCreditServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_TRIES_PER_DAY = 8;

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "";
  if (!url || !key) throw new Error("Supabase 환경변수가 없습니다.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status });

export async function GET(request: NextRequest) {
  try {
    const kakaoId = cleanKakaoId(new URL(request.url).searchParams.get("kakao_id"));
    if (!kakaoId) return NextResponse.json({ ok: true, verified: false });
    const status = await readSubscribeBenefitStatus(db(), kakaoId);
    return NextResponse.json({ ok: true, ...status });
  } catch {
    return NextResponse.json({ ok: true, verified: false });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const kakaoId = cleanKakaoId(body?.kakao_id);
    if (!kakaoId) return fail("카카오 로그인 후 올려 주세요.");
    const supabase = db();

    // [2026-12-08] 앞 주문서 배송비 돌려받기 미리보기(표시용 — 실제 금액은 주문 제출 서버가 같은 함수로 다시 계산).
    //   주소는 개인정보라 주소창(URL)이 아니라 POST 본문으로만 받는다. 금액·앞 주문서 개수만 돌려준다.
    if (body?.action === "credit") {
      const credit = await loadSubscribeShipCredit(supabase, {
        kakaoId,
        phone: String(body?.customer_phone || ""),
        address: String(body?.address || ""),
        detailAddress: String(body?.detail_address || ""),
        assumeSubscribed: body?.assume === true,
      });
      return NextResponse.json({ ok: true, amount: credit.amount, count: credit.sources.length });
    }

    const config = await readSubscribeFreeShipConfig(supabase);
    if (!isSubscribeFreeShipActive(config)) return fail("지금은 구독 인증 무료배송 시간이 아니에요.");
    // [2026-11-23 사장님] 수동으로 무배 처리된 손님(redemptions)이 나중에 캡처를 올려도 «새 인증»이 되지 않게
    // [2026-11-26] 1회 방식일 때만 막음 — 계속 방식(기본)은 받은 손님도 인증 가능.
    if (config.mode === "once") {
      const { data: used } = await supabase.from("subscribe_free_ship_redemptions").select("kakao_id").eq("kakao_id", kakaoId).maybeSingle();
      if (used) return NextResponse.json({ ok: false, used: true, message: "구독 무료배송 혜택은 한 번만 드려요. 이미 받으신 계정이에요." }, { status: 400 });
    }
    if (await isKakaoSubscribeVerified(supabase, kakaoId)) {
      const status = await readSubscribeBenefitStatus(supabase, kakaoId);
      return NextResponse.json({ ok: true, ...status, reason: "" });
    }
    const { data: canceledHistory } = await supabase.from("subscribe_verifications")
      .select("id").eq("kakao_id", kakaoId).eq("status", "canceled").limit(1);
    if (canceledHistory?.length) return fail("이전에 인증한 계정입니다. 인증 상태 변경은 고객센터로 문의해 주세요.");

    // [2026-12-08 사장님 「캡처 올리기 어려워하는 손님이 많다」] 주문서 제출 창의 「구독했어요」 버튼 = 본인 응답.
    //   캡처 없이 «통과» 기록을 남긴다(관리자 목록에 「본인 응답」으로 보임). 배송비는 주문 제출 서버가 이 기록으로 다시 판단.
    if (body?.mode === "self") {
      // [2026-12-08] 관리자가 «캡처 사진 올려 인증»을 고른 동안엔 버튼 응답을 받지 않는다(옛 화면이 열려 있어도 서버가 막음)
      if (config.verifyMethod === "capture") return fail("지금은 구독 화면 캡처로만 인증해요. 새로고침 후 캡처를 올려 주세요.", 409);
      const selfPhone = String(body?.customer_phone || "").replace(/[^0-9]/g, "").slice(0, 11) || null;
      const selfNickname = String(body?.youtube_nickname || "").trim().slice(0, 60) || null;
      const selfWindow = await resolveSubscribeBenefitWindow(supabase);
      const { error: selfError } = await supabase.from("subscribe_verifications").insert({
        kakao_id: kakaoId,
        customer_phone: selfPhone,
        youtube_nickname: selfNickname,
        channel_name: config.channelName,
        status: "verified",
        reason: null,
        ai_note: "본인 응답(주문서에서 「구독했어요」)",
        image_path: null,
        image_hash: null,
        benefit_window_start_at: selfWindow.startAt,
        benefit_window_end_at: selfWindow.endAt,
        benefit_broadcast_id: selfWindow.broadcastId,
      });
      if (selfError) return fail("잠시 문제가 생겼어요. 다시 눌러 주세요.", 500);
      const selfStatus = await readSubscribeBenefitStatus(supabase, kakaoId);
      return NextResponse.json({ ok: true, ...selfStatus, reason: "" });
    }

    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { count } = await supabase
      .from("subscribe_verifications")
      .select("id", { count: "exact", head: true })
      .eq("kakao_id", kakaoId)
      .gte("created_at", since);
    if ((count || 0) >= MAX_TRIES_PER_DAY) return NextResponse.json({ ok: false, limit: true, message: `오늘 올릴 수 있는 ${MAX_TRIES_PER_DAY}번을 다 썼어요. 카톡채널로 캡처를 보내 주시면 확인해 드려요.` }, { status: 429 });

    const image = String(body?.image || "");
    const m = image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return fail("사진 파일만 올릴 수 있어요.");
    const mime = m[1];
    const base64 = m[2];
    const bytes = Buffer.from(base64, "base64");
    if (bytes.length < 2000) return fail("사진을 읽지 못했어요. 다시 올려 주세요.");
    if (bytes.length > 4 * 1024 * 1024) return fail("사진이 너무 커요. 화면 캡처 그대로 올려 주세요.");
    const hash = createHash("sha256").update(bytes).digest("hex");

    // 같은 사진을 다른 손님이 이미 쓴 경우
    const { data: sameShot } = await supabase
      .from("subscribe_verifications")
      .select("kakao_id")
      .eq("image_hash", hash)
      .neq("kakao_id", kakaoId)
      .limit(1);
    const phone = String(body?.customer_phone || "").replace(/[^0-9]/g, "").slice(0, 11) || null;
    const nickname = String(body?.youtube_nickname || "").trim().slice(0, 60) || null;

    let ok = false;
    let reason = "";
    let aiNote = "";
    if (Array.isArray(sameShot) && sameShot.length > 0) {
      reason = "이미 다른 분이 올린 사진이에요. 직접 찍은 캡처를 올려 주세요.";
      aiNote = "duplicate_image";
    } else {
      const ai = await callGeminiJson(
        [{ text: buildSubscribeCheckPrompt(config.channelName) }, { inline_data: { mime_type: mime, data: base64 } }],
        { timeoutMs: 15000, maxTokens: 400 },
      );
      if (!ai.text) return fail("사진 확인이 잠시 안 돼요. 조금 뒤 다시 올려 주세요.", 503);
      const parsed = parseAiJudge(ai.text);
      const judged = judgeSubscribeShot(parsed, config.channelName);
      ok = judged.ok;
      reason = judged.reason;
      aiNote = parsed ? `채널:${parsed.channel_name || "-"} · 버튼:${parsed.button_text || "-"}${parsed.bell_icon ? " · 종" : ""} · 소속:${parsed.button_belongs === false ? "아님" : "맞음"}` : "읽기 실패";
    }

    // 캡처 보관(사장님 확인용) — 실패해도 인증 결과는 그대로
    let imagePath: string | null = null;
    try {
      await ensureSubscribeProofBucket(supabase);
      const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
      const now = new Date();
      const path = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${kakaoId}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from(SUBSCRIBE_PROOF_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
      if (!error) imagePath = path;
    } catch {
      imagePath = null;
    }

    // Successful certification consumes the *opportunity to certify again*, not the
    // shipping waiver itself. Claiming a waived order happens transactionally in the RPC.
    const benefitWindow = ok ? await resolveSubscribeBenefitWindow(supabase) : null;
    const { error: insertError } = await supabase.from("subscribe_verifications").insert({
      kakao_id: kakaoId,
      customer_phone: phone,
      youtube_nickname: nickname,
      channel_name: config.channelName,
      status: ok ? "verified" : "rejected",
      reason: ok ? null : reason,
      ai_note: aiNote.slice(0, 300),
      image_path: imagePath,
      image_hash: hash,
      benefit_window_start_at: ok ? benefitWindow?.startAt ?? null : null,
      benefit_window_end_at: ok ? benefitWindow?.endAt ?? null : null,
      benefit_broadcast_id: ok ? benefitWindow?.broadcastId ?? null : null,
    });
    if (insertError) return fail("인증 기록을 저장하지 못했어요. 잠시 뒤 다시 올려 주세요.", 500);

    return NextResponse.json({ ok: true, verified: ok, reason, available: ok, everVerified: ok });
  } catch {
    return fail("사진 확인 중 문제가 생겼어요. 잠시 뒤 다시 올려 주세요.", 500);
  }
}
