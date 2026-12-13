"use client";

// [2026-12-13 사장님] 같은 상품·옵션으로 주문서를 또 내려는 손님 → 제출하지 않고 주문내역을 열어,
//   이미 낸 주문서 카드만 밝게 뚫고 노란 테두리 + 화살표로 가리키며 아주 짧게 설명한다.
//   뚫린 자리(주문서 카드)는 그대로 눌린다 → 「입금 계좌 확인하기」를 바로 누를 수 있다.
//   표시 전용 — 주문·돈 로직 없음. 「하나 더 살게요」를 두 번 눌러야만 onBuyAgain(원래 제출 흐름)으로 간다.
import { useEffect, useState } from "react";

export type DuplicateOrderInfo = {
  groupId: string;
  payment: "무통장입금" | "카드결제";
  paid: boolean;
  /** 장바구니에서 이미 낸 주문서와 겹친 상품 이름(옵션 포함) */
  dupLabels?: string[];
  /** 겹치지 않은 나머지 상품 수 — 1 이상이면 「겹친 상품 빼고 나머지만 내기」 */
  restCount?: number;
};

type Box = { x: number; y: number; w: number; h: number };

export default function DuplicateOrderSpotlight({
  info,
  zIndex,
  onClose,
  onBuyAgain,
  onSubmitRest,
}: {
  info: DuplicateOrderInfo;
  zIndex: number;
  onClose: () => void;
  onBuyAgain: () => void;
  onSubmitRest?: () => void;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const [vh, setVh] = useState(800);
  const [vw, setVw] = useState(390);
  const [askAgain, setAskAgain] = useState(false);

  useEffect(() => {
    const measure = () => {
      setVw(window.innerWidth);
      setVh(window.innerHeight);
      const el = document.querySelector<HTMLElement>("[data-dup-target]");
      if (!el) { setBox(null); return; }
      const r = el.getBoundingClientRect();
      setBox((b) => (b && Math.abs(b.x - r.left) < 1 && Math.abs(b.y - r.top) < 1 && Math.abs(b.w - r.width) < 1 && Math.abs(b.h - r.height) < 1 ? b : { x: r.left, y: r.top, w: r.width, h: r.height }));
    };
    measure();
    const iv = window.setInterval(measure, 250);
    window.addEventListener("resize", measure);
    return () => { window.clearInterval(iv); window.removeEventListener("resize", measure); };
  }, []);

  const line = info.paid
    ? "결제까지 끝난 주문이에요."
    : info.payment === "카드결제"
      ? "카드 결제 링크는 카톡으로 가요. 조금 늦게 와도 주문은 된 거예요."
      : "아래 「입금 계좌 확인하기」를 누르고 입금만 하시면 돼요.";

  const rest = onSubmitRest ? Math.max(0, info.restCount ?? 0) : 0;
  const labels = info.dupLabels ?? [];
  const dim = "rgba(0,0,0,0.66)";
  const pad = 6;
  const hole = box ? { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), w: Math.min(vw, box.w + pad * 2), h: box.h + pad * 2 } : null;
  // 카드는 주문서 카드와 안 겹치게 화면 위/아래 중 넓은 쪽에
  const cardAtTop = hole ? hole.y + hole.h / 2 > vh / 2 : false;

  return (
    <div data-dup-spotlight style={{ position: "fixed", inset: 0, zIndex, pointerEvents: "none" }}>
      {hole ? (
        <>
          <div style={{ position: "fixed", left: 0, top: 0, width: "100%", height: hole.y, background: dim, pointerEvents: "auto" }} />
          <div style={{ position: "fixed", left: 0, top: hole.y + hole.h, width: "100%", bottom: 0, background: dim, pointerEvents: "auto" }} />
          <div style={{ position: "fixed", left: 0, top: hole.y, width: hole.x, height: hole.h, background: dim, pointerEvents: "auto" }} />
          <div style={{ position: "fixed", left: hole.x + hole.w, top: hole.y, right: 0, height: hole.h, background: dim, pointerEvents: "auto" }} />
          <div style={{ position: "fixed", left: hole.x, top: hole.y, width: hole.w, height: hole.h, border: "4px solid #FFD400", borderRadius: "18px", boxSizing: "border-box", pointerEvents: "none" }} />
          <div
            aria-hidden="true"
            style={{
              position: "fixed",
              left: hole.x + hole.w / 2 - 22,
              top: cardAtTop ? hole.y - 52 : hole.y + hole.h + 4,
              width: 44,
              height: 48,
              color: "#FFD400",
              fontSize: "44px",
              lineHeight: "48px",
              textAlign: "center",
              fontWeight: 900,
              transform: cardAtTop ? "none" : "rotate(180deg)",
              pointerEvents: "none",
            }}
          >
            ▼
          </div>
        </>
      ) : (
        <div style={{ position: "fixed", inset: 0, background: dim, pointerEvents: "auto" }} />
      )}

      <div
        role="dialog"
        aria-label="이미 낸 주문서"
        style={{
          position: "fixed",
          left: 12,
          right: 12,
          margin: "0 auto",
          maxWidth: 420,
          ...(cardAtTop ? { top: "max(16px, env(safe-area-inset-top))" } : { bottom: "max(16px, env(safe-area-inset-bottom))" }),
          background: "#FFFFFF",
          borderRadius: "20px",
          padding: "20px",
          boxShadow: "0 8px 30px rgba(0,0,0,0.3)",
          pointerEvents: "auto",
        }}
      >
        {askAgain ? (
          <>
            <div style={{ fontSize: "20px", fontWeight: 800, color: "#111111" }}>정말 하나 더 사요?</div>
            <div style={{ marginTop: "6px", fontSize: "16px", fontWeight: 600, color: "#39393B", lineHeight: 1.5, wordBreak: "keep-all" }}>{rest > 0 ? "이미 낸 상품까지 한 번 더 주문돼요." : "같은 상품이 한 번 더 주문돼요."}</div>
            <div style={{ marginTop: "16px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <button type="button" onClick={() => setAskAgain(false)} style={{ minHeight: "52px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", fontSize: "16px", fontWeight: 700, color: "#111111", cursor: "pointer" }}>아니요</button>
              <button type="button" onClick={onBuyAgain} style={{ minHeight: "52px", borderRadius: "9999px", border: "none", background: "#111111", fontSize: "16px", fontWeight: 700, color: "#FFFFFF", cursor: "pointer" }}>네, 하나 더</button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: "22px", fontWeight: 800, color: "#D30005" }}>이미 낸 주문서예요</div>
            <div style={{ marginTop: "8px", fontSize: "17px", fontWeight: 700, color: "#111111", lineHeight: 1.5, wordBreak: "keep-all" }}>{line}</div>
            {rest > 0 ? (
              <>
                <div style={{ marginTop: "10px", padding: "10px 12px", borderRadius: "12px", background: "#F5F5F5", fontSize: "15px", fontWeight: 700, color: "#111111", lineHeight: 1.5, wordBreak: "keep-all" }}>
                  이미 낸 상품: {labels.join(", ")}
                </div>
                <button type="button" onClick={onSubmitRest} style={{ marginTop: "14px", width: "100%", minHeight: "56px", borderRadius: "9999px", border: "none", background: "#111111", fontSize: "18px", fontWeight: 700, color: "#FFFFFF", cursor: "pointer" }}>이건 빼고 나머지 {rest}개만 주문</button>
                <button type="button" onClick={onClose} style={{ marginTop: "10px", width: "100%", minHeight: "48px", borderRadius: "9999px", border: "1px solid #CACACB", background: "#FFFFFF", fontSize: "16px", fontWeight: 700, color: "#111111", cursor: "pointer" }}>확인했어요</button>
              </>
            ) : (
              <>
                <div style={{ marginTop: "4px", fontSize: "16px", fontWeight: 600, color: "#39393B", wordBreak: "keep-all" }}>주문서를 다시 내지 않으셔도 돼요.</div>
                <button type="button" onClick={onClose} style={{ marginTop: "16px", width: "100%", minHeight: "56px", borderRadius: "9999px", border: "none", background: "#111111", fontSize: "18px", fontWeight: 700, color: "#FFFFFF", cursor: "pointer" }}>확인했어요</button>
              </>
            )}
            <button type="button" onClick={() => setAskAgain(true)} style={{ marginTop: "10px", width: "100%", minHeight: "40px", border: "none", background: "transparent", fontSize: "14px", fontWeight: 600, color: "#707072", textDecoration: "underline", textUnderlineOffset: "3px", cursor: "pointer" }}>똑같은 걸 하나 더 살게요</button>
          </>
        )}
      </div>
    </div>
  );
}
