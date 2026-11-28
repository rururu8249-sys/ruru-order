"use client";
// [2026-11-29 사장님 05:20] 이벤트 «포인트 지급 대기» — 자동 지급이 멈춘 당첨자(비슷한 닉네임·회원 아님·같은 닉네임 여러 명)를
//   사장님이 회원을 골라 한 명씩 또는 한꺼번에 지급. 회원이 아니던 당첨자가 나중에 가입하면 「가입했어요」로 알려 줌.
//   돈이 나가는 곳은 기존 /api/admin-live/customer-points 하나(source_key event_winner:<당첨 줄> — 서버가 두 번째 지급 거부).
//   지급 전: ①이 당첨 줄이 이미 지급완료인지 DB 다시 확인 ②같은 당첨 키로 나간 기록 ③당첨 뒤 같은 회원에게 같은 금액 지급 기록(손으로 준 것) — 있으면 멈추고 묻는다.
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { showAdminToast } from "@/lib/adminToast";
import { showAdminConfirm } from "@/lib/adminConfirm";
import type { EventWinnerCustomerRef } from "@/lib/eventCustomGift";
import { pickPendingWinners, pointAmountFromNote } from "@/lib/eventPendingRewards";

export type PendingWinner = {
  id: string;
  event_id: string;
  nickname: string;
  winner_note: string;
  winner_at: string;
  is_reward_done: boolean;
  is_test: boolean;
  custom_gift_name?: string | null;
  customer_name?: string | null;
  customer_ref?: EventWinnerCustomerRef | null;
  identity_status?: "resolved" | "ambiguous" | "not_found";
};

type Member = { nickname: string; name: string; phone: string };
type Check = { paid: boolean; sameGrantAt: string | null; grantAmount?: number };

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const dash = (p: string) => (p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : p);
const won = (n: number) => `${n.toLocaleString("ko-KR")}P`;
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => null)) as T & { message?: string };
  if (!res.ok) throw new Error(data?.message || "요청 실패");
  return data;
}

export default function EventPendingRewards({ winners, defaultAmount, onChanged }: { winners: PendingWinner[]; defaultAmount: number; onChanged: () => void | Promise<void> }) {
  const pending = useMemo(() => pickPendingWinners(winners), [winners]);
  const [chosen, setChosen] = useState<Record<string, Member | null>>({});
  const [joined, setJoined] = useState<Record<string, Member[]>>({});
  const [checks, setChecks] = useState<Record<string, Check>>({});
  const [searchFor, setSearchFor] = useState<string>("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Member[]>([]);
  const [busy, setBusy] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  // 금액: 사장님이 고친 값 → 당첨 메모의 「포인트 N P」 → 지금 이벤트 화면의 포인트 금액
  const amountOf = (w: PendingWinner) => {
    if (w.id in amounts) return Number(String(amounts[w.id]).replace(/[^0-9]/g, "")) || 0;
    return pointAmountFromNote(w.winner_note) || (defaultAmount > 0 ? defaultAmount : 0);
  };

  const memberOf = (w: PendingWinner): Member | null => {
    if (w.id in chosen) return chosen[w.id];
    const ref = w.customer_ref;
    if (ref && digits(ref.phone).length >= 10) return { nickname: ref.nick || w.nickname, name: w.customer_name || "", phone: digits(ref.phone) };
    const j = joined[w.nickname];
    return j && j.length === 1 ? j[0] : null;
  };

  // 회원과 이어지지 않은 당첨자 → 지금은 같은 닉네임 회원이 생겼는지(가입했는지)
  const unlinkedKey = pending.filter((w) => !w.customer_ref).map((w) => w.nickname).join("\n");
  useEffect(() => {
    const names = unlinkedKey ? Array.from(new Set(unlinkedKey.split("\n"))) : [];
    if (names.length === 0) return;
    let alive = true;
    postJson<{ ok: boolean; results: Record<string, Member[]> }>("/api/admin-live/event-pending-reward", { action: "lookup", nicknames: names })
      .then((r) => { if (alive && r.ok) setJoined(r.results || {}); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [unlinkedKey]);

  // 지급 전 이력 확인(이미 나갔는지·손으로 준 기록)
  const checkKey = pending.map((w) => `${w.id}:${memberOf(w)?.phone || ""}`).join(",");
  useEffect(() => {
    const items = pending.map((w) => ({ winnerId: w.id, eventId: w.event_id, phone: memberOf(w)?.phone || "", amount: amountOf(w), winnerAt: w.winner_at }));
    if (items.length === 0) return;
    let alive = true;
    postJson<{ ok: boolean; results: Record<string, Check> }>("/api/admin-live/event-pending-reward", { action: "check", items })
      .then((r) => { if (alive && r.ok) setChecks(r.results || {}); })
      .catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkKey]);

  useEffect(() => {
    const q = query.trim();
    if (!searchFor || q.length < 1) { setFound([]); return; }
    let alive = true;
    const t = setTimeout(() => {
      postJson<{ ok: boolean; members: Member[] }>("/api/admin-live/event-pending-reward", { action: "search", query: q })
        .then((r) => { if (alive && r.ok) setFound(r.members || []); })
        .catch(() => undefined);
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [query, searchFor]);

  const markDone = async (winnerId: string) => {
    for (let i = 0; i < 3; i++) {
      const r = await postJson<{ ok: boolean }>("/api/admin-live/event-roulette", { action: "mark_reward_done", winnerId, isRewardDone: true }).catch(() => ({ ok: false }));
      if (r.ok) return true;
      await new Promise((res) => setTimeout(res, 700));
    }
    return false;
  };

  /** 한 명 지급. 돈은 기존 포인트 주소로만, 당첨 줄 키로 두 번 안 나감. 결과: paid / skipped(이미 지급) / 오류는 throw */
  const payOne = async (w: PendingWinner, m: Member): Promise<"paid" | "skipped"> => {
    const { data } = await supabase.from("event_roulette_winners").select("is_reward_done").eq("id", w.id).maybeSingle();
    if ((data as { is_reward_done?: boolean } | null)?.is_reward_done) return "skipped";
    const amount = amountOf(w);
    if (amount <= 0) throw new Error("지급할 포인트 금액을 적어 주세요");
    const r = await postJson<{ ok: boolean; duplicate?: boolean; message?: string }>("/api/admin-live/customer-points", {
      phone: m.phone,
      action: "grant",
      amount,
      reason: w.winner_note || "이벤트 당첨",
      youtube_nickname: m.nickname || w.nickname,
      customer_visible: true,
      source_key: `event_winner:${w.id}`,
    });
    if (!r.ok) throw new Error(r.message || "포인트 지급 실패");
    const marked = await markDone(w.id);
    if (!marked) showAdminToast(`${w.nickname} 포인트는 나갔는데 「지급완료」 표시가 안 됐어요. 지난 당첨 기록에서 배지를 눌러 주세요.`, "warning");
    return r.duplicate ? "skipped" : "paid";
  };

  const payRow = async (w: PendingWinner) => {
    const m = memberOf(w);
    if (!m || busy) return;
    const amount = amountOf(w);
    if (amount <= 0 && !checks[w.id]?.paid) { showAdminToast("지급할 포인트 금액을 적어 주세요.", "warning"); return; }
    const c = checks[w.id];
    if (c?.paid) {
      const ok = await showAdminConfirm(`${w.nickname} 당첨 포인트는 이미 나간 기록이 있어요.\n돈은 더 안 나가고 「지급완료」로만 표시할게요.`, { title: "이미 지급됨", confirmText: "완료로 표시", cancelText: "취소", tone: "info" });
      if (!ok) return;
      setBusy(true);
      try { if (await markDone(w.id)) showAdminToast(`${w.nickname} 지급완료로 표시했어요.`, "success"); await onChanged(); } finally { setBusy(false); }
      return;
    }
    const warn = c?.sameGrantAt ? `\n\n⚠ 당첨 뒤 ${dayLabel(c.sameGrantAt)}에 이 회원에게 ${won(c.grantAmount || 0)} 이벤트·직접 지급 기록이 있어요(다시 뽑기로 이미 줬을 수 있어요). 그게 이 당첨 포인트라면 「취소」 후 「지급 안 함」을 눌러 주세요.` : "";
    const ok = await showAdminConfirm(`${m.nickname || "닉네임 없음"} · ${m.name || "이름 없음"} · ${dash(m.phone)}\n이 회원에게 ${won(amount)} 지급할까요?${warn}`, { title: `${w.nickname} 포인트 지급`, confirmText: `${won(amount)} 지급`, cancelText: "취소", tone: c?.sameGrantAt ? "warning" : "info" });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await payOne(w, m);
      showAdminToast(res === "paid" ? `${w.nickname}님에게 ${won(amount)} 지급했어요.` : `${w.nickname}님은 이미 지급된 건이라 다시 안 줬어요.`, res === "paid" ? "success" : "info");
    } catch (e) {
      showAdminToast(`${w.nickname} 지급 실패\n${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setBusy(false);
      await onChanged();
    }
  };

  const skipRow = async (w: PendingWinner) => {
    if (busy) return;
    const ok = await showAdminConfirm(`${w.nickname} 당첨을 포인트 지급 없이 「지급완료」로 표시할까요?\n포인트가 아닌 선물이거나, 이미 손으로 준 경우에 쓰세요. 돈은 안 나가요.`, { title: "지급 안 함", confirmText: "완료로 표시", cancelText: "취소", tone: "info" });
    if (!ok) return;
    setBusy(true);
    try { if (await markDone(w.id)) showAdminToast(`${w.nickname} 지급완료로 표시했어요.`, "success"); await onChanged(); } finally { setBusy(false); }
  };

  // 한꺼번에: 회원이 정해졌고, 이미 나간 기록·손으로 준 흔적이 없는 줄만
  const bulkRows = pending.filter((w) => memberOf(w) && amountOf(w) > 0 && !checks[w.id]?.paid && !checks[w.id]?.sameGrantAt && checks[w.id]);
  const bulkSum = bulkRows.reduce((s, w) => s + amountOf(w), 0);
  const payBulk = async () => {
    if (busy || bulkRows.length === 0) return;
    const list = bulkRows.map((w) => `· ${w.nickname} → ${memberOf(w)!.nickname || memberOf(w)!.name} ${won(amountOf(w))}`).join("\n");
    const ok = await showAdminConfirm(`${bulkRows.length}명에게 모두 ${won(bulkSum)} 지급할까요?\n\n${list}`, { title: "한꺼번에 지급", confirmText: `${bulkRows.length}명 지급`, cancelText: "취소", tone: "info" });
    if (!ok) return;
    setBusy(true);
    let paid = 0; let skipped = 0; const failed: string[] = [];
    for (const w of bulkRows) {
      try { (await payOne(w, memberOf(w)!)) === "paid" ? paid++ : skipped++; }
      catch (e) { failed.push(`${w.nickname}(${e instanceof Error ? e.message : String(e)})`); }
    }
    setBusy(false);
    showAdminToast(`지급 ${paid}명${skipped ? ` · 이미 지급 ${skipped}명` : ""}${failed.length ? `\n실패: ${failed.join(", ")}` : ""}`, failed.length ? "warning" : "success");
    await onChanged();
  };

  if (pending.length === 0) return null;

  const status = (w: PendingWinner, m: Member | null) => {
    if (w.customer_ref && m && !(w.id in chosen)) return { text: "회원 연결됨", bg: "#E6F4EA", fg: "#0F6E56" };
    if (!w.customer_ref && !(w.id in chosen) && (joined[w.nickname]?.length || 0) > 0) {
      const n = joined[w.nickname].length;
      // 주문 기록으로 못 찾던 손님(회원 아니었음)이 지금 회원 = 가입했어요. 같은 닉네임 주문이 여럿이라 멈췄던 건 회원 닉네임으로 찾음
      if (n > 1) return { text: `같은 닉네임 회원 ${n}명`, bg: "#FFF1E0", fg: "#9A4B00" };
      return w.identity_status === "not_found" ? { text: "가입했어요", bg: "#E6F4EA", fg: "#0F6E56" } : { text: "회원 닉네임으로 찾음", bg: "#E6F4EA", fg: "#0F6E56" };
    }
    if (m) return { text: "직접 고름", bg: "#F5F5F5", fg: "#39393B" };
    if (w.identity_status === "ambiguous") return { text: "같은 닉네임 여러 명", bg: "#FFF1E0", fg: "#9A4B00" };
    return { text: "회원 못 찾음", bg: "#F5F5F5", fg: "#707072" };
  };

  return (
    <section data-event-pending-rewards style={{ background: "#FFFFFF", borderRadius: "16px", padding: "16px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
        <span style={{ fontSize: "16px", fontWeight: 700 }}>포인트 지급 대기 {pending.length}명</span>
        <span style={{ fontSize: "12px", color: "#707072" }}>포인트가 아직 안 나간 당첨자예요(최근 60일). 회원·금액을 확인하고 지급하거나, 포인트가 아닌 선물이면 「지급 안 함」.</span>
        {bulkRows.length > 1 ? (
          <button type="button" disabled={busy} onClick={() => void payBulk()} style={{ marginLeft: "auto", height: "36px", padding: "0 16px", border: "none", borderRadius: "8px", background: "#111111", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.5 : 1 }}>
            회원 정해진 {bulkRows.length}명 한꺼번에 지급 · {won(bulkSum)}
          </button>
        ) : null}
      </div>
      {pending.map((w) => {
        const m = memberOf(w);
        const st = status(w, m);
        const c = checks[w.id];
        const amount = amountOf(w);
        const multi = !w.customer_ref && !(w.id in chosen) && (joined[w.nickname]?.length || 0) > 1;
        return (
          <div key={w.id} style={{ borderTop: "1px solid #E5E5E5", padding: "12px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "13px" }}>
              <span style={{ color: "#707072", width: "76px", flexShrink: 0 }}>{dayLabel(w.winner_at)}</span>
              <b style={{ fontSize: "14px" }}>{w.nickname}</b>
              <span style={{ fontSize: "12px", fontWeight: 600, padding: "2px 8px", borderRadius: "8px", background: st.bg, color: st.fg }}>{st.text}</span>
              <span style={{ color: "#707072" }}>{w.winner_note || "이벤트 당첨"}</span>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                <input aria-label={`${w.nickname} 지급 포인트`} inputMode="numeric" value={w.id in amounts ? amounts[w.id] : (amount > 0 ? amount.toLocaleString("ko-KR") : "")} placeholder="금액" onChange={(e) => { const d = e.target.value.replace(/[^0-9]/g, ""); setAmounts((p) => ({ ...p, [w.id]: d ? Number(d).toLocaleString("ko-KR") : "" })); }} style={{ width: "88px", height: "32px", padding: "0 8px", border: "1px solid #CACACB", borderRadius: "8px", fontSize: "13px", textAlign: "right" }} />
                <span style={{ fontWeight: 700 }}>P</span>
              </label>
              {m ? <span style={{ color: "#39393B" }}>→ {m.nickname || "닉네임 없음"} · {m.name || "이름 없음"} · {dash(m.phone)}</span> : null}
              <span style={{ marginLeft: "auto", display: "flex", gap: "6px" }}>
                <button type="button" disabled={busy} onClick={() => void skipRow(w)} title="포인트가 아닌 선물이거나 이미 손으로 줬을 때 — 돈은 안 나가고 지급완료로만 표시" style={{ height: "36px", padding: "0 12px", border: "none", borderRadius: "8px", background: "transparent", color: "#707072", fontSize: "13px", cursor: "pointer" }}>지급 안 함</button>
                <button type="button" onClick={() => { setSearchFor(searchFor === w.id ? "" : w.id); setQuery(m ? "" : w.nickname); }} style={{ height: "36px", padding: "0 12px", border: "1px solid #CACACB", borderRadius: "8px", background: "#FFFFFF", fontSize: "13px", cursor: "pointer" }}>{m ? "회원 바꾸기" : "회원 찾기"}</button>
                <button type="button" disabled={!m || busy || !c || (amount <= 0 && !c?.paid)} onClick={() => void payRow(w)} style={{ height: "36px", padding: "0 16px", border: "none", borderRadius: "8px", background: m && c && (amount > 0 || c?.paid) ? "#111111" : "#CACACB", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, cursor: m && c && !busy ? "pointer" : "default" }}>{c?.paid ? "완료로 표시" : "지급"}</button>
              </span>
            </div>
            {c?.paid ? <div style={{ fontSize: "12px", color: "#0F6E56", marginTop: "4px" }}>이 당첨 포인트는 이미 나간 기록이 있어요 — 「완료로 표시」만 누르면 돼요.</div> : null}
            {c?.sameGrantAt ? <div style={{ fontSize: "12px", color: "#9A4B00", marginTop: "4px" }}>당첨 뒤 {dayLabel(c.sameGrantAt)}에 이 회원에게 {won(c.grantAmount || 0)} 이벤트·직접 지급 기록이 있어요(다시 뽑기로 이미 줬을 수 있어요). 이 당첨 포인트라면 「지급 안 함」을 눌러 주세요.</div> : null}
            {multi ? (
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "6px" }}>
                {joined[w.nickname].map((jm) => (
                  <button key={jm.phone} type="button" onClick={() => setChosen((p) => ({ ...p, [w.id]: jm }))} style={{ height: "32px", padding: "0 12px", border: "1px solid #CACACB", borderRadius: "8px", background: "#FFFFFF", fontSize: "12px", cursor: "pointer" }}>{jm.name || "이름 없음"} · {jm.phone.slice(-4)}</button>
                ))}
              </div>
            ) : null}
            {searchFor === w.id ? (
              <div style={{ marginTop: "8px", padding: "12px", background: "#F5F5F5", borderRadius: "8px" }}>
                <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="닉네임 · 이름 · 전화 뒤 4자리" style={{ width: "100%", height: "36px", padding: "0 12px", border: "1px solid #CACACB", borderRadius: "8px", fontSize: "13px", boxSizing: "border-box" }} />
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "6px" }}>
                  {found.length === 0 ? <span style={{ fontSize: "12px", color: "#707072" }}>{query.trim() ? "맞는 회원이 없어요." : "찾을 말을 적어 주세요."}</span> : found.map((fm) => (
                    <button key={fm.phone} type="button" onClick={() => { setChosen((p) => ({ ...p, [w.id]: fm })); setSearchFor(""); }} style={{ textAlign: "left", minHeight: "36px", padding: "8px 12px", border: "1px solid #E5E5E5", borderRadius: "8px", background: "#FFFFFF", fontSize: "13px", cursor: "pointer" }}>
                      <b>{fm.nickname || "닉네임 없음"}</b> · {fm.name || "이름 없음"} · {dash(fm.phone)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
