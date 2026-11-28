"use client";

// [2026-11-29 사장님 01:53] 방송 보며 주문 — 「주문 방법」 = 실제 화면의 버튼을 하나씩 비추고 화살표로 가리키며 설명(1/N · 양옆 화살표 · 닫기 X).
//   방송 화면은 그대로 두고 어둡게 깐 뒤, 설명할 버튼 자리만 밝게 뚫고 노란 테두리 + 화살표 + 설명 카드.
//   가리킬 버튼은 LiveWatchView 의 data-tour / data-live-catalog-button / data-live-widget-hotspot / data-featured-product-card / data-live-guide-open 표시로 찾는다.
//   화면에 없는 버튼(채팅 꺼짐·소개 상품 없음 등)은 그 단계를 건너뛴다. 문구는 실제 화면 글자와 같게.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Step = { sel: string; also?: string; title: string; body: ReactNode };

// [2026-11-29 08:22 사장님] 채팅은 유튜브 라이브 채팅·우리 사이트 채팅 둘 다 → 「유튜브 채팅창 또는 여기」. 중요한 말은 빨간색(R).
const R = ({ children }: { children: ReactNode }) => <b style={{ color: "#D30005" }}>{children}</b>;

const STEPS: Step[] = [
  {
    sel: '[data-tour="chat"]',
    title: "채팅으로 먼저 접수해요",
    body: <><b>유튜브 채팅창</b> 또는 <b>여기</b>에 <R>상품번호·색상·사이즈 + 「저요!」</R>를 써 주세요. <R>루루언니가 접수한 뒤에</R> 상품을 담아 주세요. <span style={{ color: "#707072" }}>(재고가 실시간으로 바뀌어서 접수가 먼저예요)</span></>,
  },
  {
    sel: "[data-featured-product-card]",
    title: "지금 소개하는 상품",
    body: <>방송에서 지금 소개 중인 상품이에요. 접수가 끝났으면 오른쪽 <b>「상품 선택」</b>을 눌러 바로 담을 수 있어요.</>,
  },
  {
    sel: "[data-live-catalog-button]",
    title: "「상품」에서 골라 담아요",
    body: <>접수가 끝나면 여기를 누르고 <b>상품번호</b>로 찾아요. <b>「상품 선택」</b> → 색상·사이즈·수량 고르기 → <R>「장바구니 담기」</R>.</>,
  },
  {
    sel: '[data-tour="cart"]',
    title: "「주문서」에서 확인·제출",
    body: <>다 담았으면 여기를 눌러 <b>주소·상품</b>을 확인하고 결제 방법을 고른 뒤 <R>「주문서 제출」</R>을 눌러요. 무통장은 <R>입금자명 = 내 닉네임</R>, 카드는 <b>카톡으로 결제 링크</b>가 가요.<br /><R>주소는 꼭 제출 전에 확인!</R> 제출한 뒤 내정보에서 바꾸면 이미 낸 주문서엔 안 바뀌어요.</>,
  },
  {
    sel: '[data-tour="more"]',
    title: "주소 바꾸기·주문 확인",
    body: <>주소는 <R>주문서 제출 전에</R> 여기 ⋮ → <b>「내정보」</b>에서 바꿔요. 이미 낸 주문서 주소는 <R>카톡채널</R>로 알려 주세요. 낸 주문은 <b>「주문내역」</b>에서 볼 수 있어요.</>,
  },
  {
    sel: "[data-live-guide-open]",
    title: "다시 보고 싶으면",
    body: <>언제든 여기 <b>「주문 방법」</b>을 누르면 이 설명이 다시 나와요.</>,
  },
  {
    sel: "[data-live-widget-hotspot]",
    also: "[data-live-widget-hotspot-label]",
    title: "꿀팁 · 지금 소개 중인 상품 바로 보기",
    body: <>방송 화면에 뜬 <b>상품 사진</b>이나 <b>「상품 보기」</b>를 누르면 <R>지금 소개 중인 상품</R>이 바로 열려요. 전체 상품은 아래 <b>「상품」</b>에서 볼 수 있어요.</>,
  },
];

type Box = { x: number; y: number; w: number; h: number };

function findVisible(sel: string): HTMLElement | null {
  const list = Array.from(document.querySelectorAll<HTMLElement>(sel));
  for (const el of list) {
    if (el.closest("[data-live-order-guide]")) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < window.innerHeight) return el;
  }
  return null;
}

export default function LiveOrderGuide({ onClose, zIndex }: { onClose: () => void; zIndex: number }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [vw, setVw] = useState(390);
  const [vh, setVh] = useState(800);
  const touchX = useRef<number | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // 지금 화면에 있는 버튼만 단계로(열 때 한 번 정함)
  useEffect(() => {
    const t = window.setTimeout(() => {
      const found = STEPS.filter((st) => findVisible(st.sel));
      if (found.length === 0) { closeRef.current(); return; }
      setSteps(found);
    }, 60);
    return () => window.clearTimeout(t);
  }, []);

  const n = steps.length;
  const step = steps[i];
  useEffect(() => {
    if (!step) return;
    const measure = () => {
      setVw(window.innerWidth); setVh(window.innerHeight);
      const el = findVisible(step.sel);
      if (!el) { setBox(null); return; }
      let r: { left: number; top: number; width: number; height: number } = el.getBoundingClientRect();
      const extra = step.also ? findVisible(step.also) : null;
      if (extra) {
        const e = extra.getBoundingClientRect();
        const left = Math.min(r.left, e.left), top = Math.min(r.top, e.top);
        r = { left, top, width: Math.max(r.left + r.width, e.right) - left, height: Math.max(r.top + r.height, e.bottom) - top };
      }
      setBox((b) => (b && Math.abs(b.x - r.left) < 1 && Math.abs(b.y - r.top) < 1 && Math.abs(b.w - r.width) < 1 && Math.abs(b.h - r.height) < 1 ? b : { x: r.left, y: r.top, w: r.width, h: r.height }));
    };
    measure();
    const iv = window.setInterval(measure, 400);
    window.addEventListener("resize", measure);
    return () => { window.clearInterval(iv); window.removeEventListener("resize", measure); };
  }, [step]);

  const go = (d: number) => { if (n > 0) setI((v) => (v + d + n) % n); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (n === 0) return;
      if (e.key === "ArrowRight") setI((v) => (v + 1) % n);
      else if (e.key === "ArrowLeft") setI((v) => (v - 1 + n) % n);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n]);

  // 카드 자리 — 가리킬 버튼이 화면 아래쪽이면 위에, 위쪽이면 아래에
  const layout = useMemo(() => {
    if (!box) return null;
    const pad = 6;
    const hole = { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 };
    const cx = box.x + box.w / 2;
    const below = box.y + box.h / 2 < vh / 2;
    const cardW = Math.min(360, vw - 24);
    const cardLeft = Math.max(12, Math.min(vw - cardW - 12, cx - cardW / 2));
    const ARROW = 44;
    return {
      hole, cx, below, cardW, cardLeft,
      arrowTop: below ? hole.y + hole.h + 4 : hole.y - ARROW - 4,
      cardTop: below ? hole.y + hole.h + ARROW + 8 : undefined,
      cardBottom: below ? undefined : vh - (hole.y - ARROW - 8),
    };
  }, [box, vw, vh]);

  if (!step) return <div data-live-order-guide style={{ position: "fixed", inset: 0, zIndex, background: "rgba(0,0,0,0.62)" }} />;
  const last = i === n - 1;
  const navBtn = (dir: -1 | 1) => (
    <button type="button" aria-label={dir < 0 ? "이전 설명" : "다음 설명"} onClick={() => go(dir)}
      style={{ width: "44px", height: "44px", flexShrink: 0, border: "none", borderRadius: "9999px", background: "#F5F5F5", color: "#111111", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} /></svg>
    </button>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="주문 방법" data-live-order-guide
      onTouchStart={(e) => { touchX.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => { const s = touchX.current; touchX.current = null; const x = e.changedTouches[0]?.clientX; if (s == null || x == null) return; if (Math.abs(x - s) > 50) go(x < s ? 1 : -1); }}
      style={{ position: "fixed", inset: 0, zIndex }}>
      <style>{"@keyframes ruruTourBob{0%,100%{transform:translateY(0)}50%{transform:translateY(6px)}}@keyframes ruruTourBobUp{0%,100%{transform:translateY(0) rotate(180deg)}50%{transform:translateY(-6px) rotate(180deg)}}@media (prefers-reduced-motion: reduce){[data-tour-arrow]{animation:none!important}}"}</style>
      {/* 어둡게 + 가리키는 버튼 자리만 밝게 뚫음(설명 중엔 누르지 않게 판이 위에 있음) */}
      {layout ? (
        <div aria-hidden="true" style={{ position: "fixed", left: layout.hole.x, top: layout.hole.y, width: layout.hole.w, height: layout.hole.h, borderRadius: "14px", boxShadow: "0 0 0 9999px rgba(0,0,0,0.62)", outline: "3px solid #FFD400", transition: "left 0.25s, top 0.25s, width 0.25s, height 0.25s" }} />
      ) : <div aria-hidden="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.62)" }} />}
      {layout ? (
        <svg data-tour-arrow aria-hidden="true" width="44" height="44" viewBox="0 0 44 44" style={{ position: "fixed", left: layout.cx - 22, top: layout.arrowTop, filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.5))", animation: `${layout.below ? "ruruTourBobUp" : "ruruTourBob"} 1.2s ease-in-out infinite` }}>
          <path d="M16 2h12v20h10L22 42 6 22h10z" fill="#FFD400" stroke="#111111" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      ) : null}
      <div style={{ position: "fixed", left: layout ? layout.cardLeft : 12, right: layout ? undefined : 12, top: layout ? layout.cardTop : "30%", bottom: layout ? layout.cardBottom : undefined, width: layout ? layout.cardW : undefined, boxSizing: "border-box", background: "#FFFFFF", color: "#111111", borderRadius: "16px", padding: "14px 16px 16px", boxShadow: "0 8px 32px rgba(0,0,0,0.4)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "6px" }}>
          <span style={{ fontSize: "17px", fontWeight: 700, wordBreak: "keep-all" }}>{step.title}</span>
          <button type="button" aria-label="닫기" onClick={onClose} style={{ flexShrink: 0, width: "40px", height: "40px", marginRight: "-8px", border: "none", borderRadius: "9999px", background: "transparent", color: "#707072", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div aria-live="polite" style={{ fontSize: "15px", lineHeight: 1.6, wordBreak: "keep-all", marginBottom: "12px" }}>{step.body}</div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          {navBtn(-1)}
          <span style={{ flex: 1, textAlign: "center", fontSize: "15px", fontWeight: 700 }}>{i + 1} / {n}</span>
          {/* [2026-11-29 사장님 03:35] 「다음」 버튼은 › 와 같아 뺌 — 마지막 장만 › 자리에 「시작하기」 */}
          {last ? (
            <button type="button" onClick={onClose} style={{ flexShrink: 0, height: "44px", padding: "0 20px", border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "15px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>시작하기</button>
          ) : navBtn(1)}
        </div>
      </div>
    </div>
  );
}
