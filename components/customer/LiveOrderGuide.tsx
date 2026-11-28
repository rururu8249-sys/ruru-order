"use client";

// [2026-11-29 사장님 01:43] 방송 보며 주문 — 「주문 방법」 단계 설명(1/5 · 양옆 화살표).
//   방송 화면 위에 반투명으로 깔려 뒤 방송이 비쳐 보인다. 그림 파일 없이 실제 버튼 모양을 작게 그려서 «어디를 누르는지» 보여준다.
//   문구는 실제 화면 글자(상품·상품 선택·장바구니 담기·주문서·주문서 제출·입금자명)와 같게.
import { useEffect, useRef, useState, type ReactNode } from "react";

type Spot = "chat" | "catalog" | "cart";

function MiniBar({ spot }: { spot: Spot }) {
  const ring = (on: boolean) => (on ? { outline: "3px solid #FFD400", outlineOffset: "2px" } : { opacity: 0.45 });
  return (
    <div aria-hidden="true" style={{ display: "flex", alignItems: "center", gap: "6px", padding: "8px", borderRadius: "12px", background: "#1F1F1F" }}>
      <span style={{ flex: 1, minWidth: 0, height: "36px", borderRadius: "9999px", background: "rgba(255,255,255,0.14)", color: "#DDDDDD", fontSize: "13px", display: "inline-flex", alignItems: "center", padding: "0 12px", ...ring(spot === "chat") }}>채팅하기…</span>
      <span style={{ height: "36px", padding: "0 12px", borderRadius: "9999px", background: "rgba(255,255,255,0.14)", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "4px", ...ring(spot === "catalog") }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2"><path d="M5 8h14l-1.2 12H6.2z" /><path d="M9 10V7a3 3 0 0 1 6 0v3" /></svg>상품
      </span>
      <span style={{ height: "36px", padding: "0 14px", borderRadius: "9999px", background: "#D30005", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, display: "inline-flex", alignItems: "center", ...ring(spot === "cart") }}>주문서</span>
    </div>
  );
}

function Chip({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", height: "36px", padding: "0 16px", borderRadius: "9999px", background: dark ? "#111111" : "#FFFFFF", color: dark ? "#FFFFFF" : "#111111", border: dark ? "none" : "1px solid #CACACB", fontSize: "13px", fontWeight: 700, outline: "3px solid #FFD400", outlineOffset: "2px" }}>{children}</span>
  );
}

const STEPS: { title: string; body: ReactNode; note?: ReactNode; demo: ReactNode }[] = [
  {
    title: "방송에서 먼저 접수해요",
    body: <>채팅에 <b>상품번호·색상·사이즈</b>와 함께 <b>「저요!」</b>를 남겨 주세요. 루루언니가 접수해 드리면 그다음 담아요.</>,
    note: <>재고가 실시간이라 접수가 먼저예요. 「방송 접수 없이 바로 구매 가능」 표시가 있는 상품은 바로 담아도 돼요.</>,
    demo: <><div style={{ marginBottom: "8px", padding: "8px 12px", borderRadius: "12px", background: "#F5F5F5", fontSize: "14px", color: "#111111" }}><b>나</b> PD-509 블랙 M 저요!</div><MiniBar spot="chat" /></>,
  },
  {
    title: "아래 「상품」을 눌러요",
    body: <>화면 아래 가방 그림 <b>「상품」</b>을 누르면 이 방송 상품이 나와요. 위 검색칸에 <b>상품번호</b>를 넣으면 바로 찾아요.</>,
    demo: <MiniBar spot="catalog" />,
  },
  {
    title: "옵션 고르고 담아요",
    body: <>그 상품의 <b>「상품 선택」</b>을 누르고 색상·사이즈·수량을 고른 뒤 <b>「장바구니 담기」</b>를 눌러요. 여러 개 담아도 돼요.</>,
    demo: <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}><Chip>상품 선택</Chip><span aria-hidden="true" style={{ color: "#707072" }}>→</span><Chip dark>장바구니 담기</Chip></div>,
  },
  {
    title: "주문서에서 확인해요",
    body: <>오른쪽 아래 빨간 <b>「주문서」</b>를 눌러요. <b>받는 분 이름·연락처·주소</b>와 담은 <b>상품·옵션·수량</b>이 맞는지 꼭 확인해요.</>,
    note: <>주소가 바뀌었으면 ⋮ 더보기의 「내정보」에서 먼저 고쳐 주세요.</>,
    demo: <MiniBar spot="cart" />,
  },
  {
    title: "결제 고르고 제출하면 끝",
    body: <><b>무통장</b>은 안내된 계좌로 <b>입금자명 = 내 닉네임</b>, 금액 그대로 입금하면 자동으로 확인돼요. <b>카드</b>는 제출하면 카카오톡으로 결제 링크가 와요.</>,
    note: <>마지막에 <b>「주문서 제출」</b>을 눌러야 주문이 접수돼요.</>,
    demo: <Chip dark>63,000원 · 주문서 제출</Chip>,
  },
];

export const LIVE_ORDER_GUIDE_STEPS = STEPS.length;

export default function LiveOrderGuide({ onClose, zIndex, initialStep = 0 }: { onClose: () => void; zIndex: number; initialStep?: number }) {
  const [i, setI] = useState(initialStep);
  const n = STEPS.length;
  const go = (d: number) => setI((v) => (v + d + n) % n);
  const touchX = useRef<number | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setI((v) => (v + 1) % n);
      else if (e.key === "ArrowLeft") setI((v) => (v - 1 + n) % n);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n]);
  const step = STEPS[i];
  const last = i === n - 1;
  const arrow = (dir: -1 | 1) => (
    <button type="button" aria-label={dir < 0 ? "이전 단계" : "다음 단계"} onClick={() => go(dir)}
      style={{ width: "44px", height: "44px", flexShrink: 0, border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", outline: "2px solid #FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} /></svg>
    </button>
  );
  return (
    <div role="dialog" aria-modal="true" aria-label="주문 방법" data-live-order-guide
      onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => { const s = touchX.current; touchX.current = null; const x = e.changedTouches[0]?.clientX; if (s == null || x == null) return; if (Math.abs(x - s) > 50) go(x < s ? 1 : -1); }}
      style={{ position: "fixed", inset: 0, zIndex, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px 20px" }}>
      <div style={{ position: "relative", width: "100%", maxWidth: "360px", minWidth: 0 }}>
      <div style={{ width: "100%", maxHeight: "calc(100dvh - 32px)", overflowY: "auto", boxSizing: "border-box", background: "#FFFFFF", color: "#111111", borderRadius: "16px", padding: "16px 20px 20px", boxShadow: "0 8px 32px rgba(0,0,0,0.35)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
          <span style={{ fontSize: "13px", fontWeight: 700, color: "#707072" }}>주문 방법</span>
          <button type="button" aria-label="주문 방법 닫기" onClick={onClose} style={{ width: "40px", height: "40px", margin: "-8px -10px -8px 0", border: "none", background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div aria-live="polite" style={{ minHeight: "260px", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
            <span aria-hidden="true" style={{ width: "32px", height: "32px", flexShrink: 0, borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
            <span style={{ fontSize: "20px", fontWeight: 700, wordBreak: "keep-all", lineHeight: 1.3 }}>{step.title}</span>
          </div>
          <div style={{ fontSize: "16px", lineHeight: 1.6, wordBreak: "keep-all", marginBottom: "16px" }}>{step.body}</div>
          <div style={{ marginBottom: step.note ? "12px" : 0 }}>{step.demo}</div>
          {step.note ? <div style={{ fontSize: "13px", lineHeight: 1.5, color: "#707072", wordBreak: "keep-all" }}>{step.note}</div> : null}
        </div>
        {/* [사장님 01:43] 양옆 화살표 · 가운데 n/N */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", margin: "16px 0" }}>
          {arrow(-1)}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
            <span style={{ fontSize: "15px", fontWeight: 700 }}>{i + 1} / {n}</span>
            <span aria-hidden="true" style={{ display: "flex", gap: "6px" }}>
              {STEPS.map((_, k) => <span key={k} style={{ width: k === i ? "18px" : "6px", height: "6px", borderRadius: "9999px", background: k === i ? "#111111" : "#CACACB", transition: "width 0.2s" }} />)}
            </span>
          </div>
          {arrow(1)}
        </div>
        <button type="button" onClick={last ? onClose : () => go(1)} style={{ width: "100%", height: "52px", border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>{last ? "시작하기" : "다음"}</button>
      </div>
      </div>
    </div>
  );
}
