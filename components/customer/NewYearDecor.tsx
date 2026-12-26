"use client";
// [2026-12-27 사장님 「연말 연초 2027년 분위기」] 손님 화면 «새해» 테마 장식 — 크리스마스(ChristmasDecor)와 따로 둠(크리스마스는 내년에 다시 씀).
//   첫 화면 띠: 「2027」의 0 이 연말엔 달, 1월 1일 0시(한국)부터 붉은 해. 붉은 양·복주머니. 방송 화면 아래 줄: 청사초롱 줄·가끔 지나가는 양.
//   그림은 전부 직접 그린 SVG. 장식만(손가락 통과·누르는 기능 없음). 움직임 규칙은 이 파일 안 <style>(배포 때 옛 CSS 가 남던 문제 회피).
import { useEffect, useMemo, useState } from "react";
import { msToNextNewYear, newYearScene } from "@/lib/newYearTheme";

const CSS = `
.ruru-ny-fleck { position: absolute; top: -14px; animation: ruruNyFall linear infinite; }
@keyframes ruruNyFall { from { transform: translate3d(0,-14px,0) rotate(0deg); } to { transform: translate3d(var(--drift,0px),105vh,0) rotate(var(--spin,360deg)); } }
.ruru-ny-burst { transform-box: fill-box; transform-origin: 50% 50%; animation: ruruNyBurst 4.8s ease-out infinite; }
@keyframes ruruNyBurst { 0% { transform: scale(.1); opacity: 0; } 8% { opacity: 1; } 34% { transform: scale(1); opacity: 1; } 58%,100% { transform: scale(1.08); opacity: 0; } }
.ruru-ny-star { animation: ruruNyStar 2.6s ease-in-out infinite; }
@keyframes ruruNyStar { 0%,100% { opacity: .95; } 50% { opacity: .3; } }
.ruru-ny-rise { animation: ruruNyRise 2.4s cubic-bezier(.2,.7,.2,1) both; }
@keyframes ruruNyRise { from { transform: translateY(34px); } to { transform: translateY(0); } }
.ruru-ny-glow { animation: ruruNyGlow 4s ease-in-out infinite; }
@keyframes ruruNyGlow { 0%,100% { opacity: .55; } 50% { opacity: .9; } }
.ruru-ny-run { left: 100%; animation: ruruNyRun 60s linear 8s infinite; }
@keyframes ruruNyRun { 0% { left: 100%; } 25% { left: -150px; } 100% { left: -150px; } }
.ruru-ny-hop { animation: ruruNyHop .36s ease-in-out infinite alternate; }
@keyframes ruruNyHop { from { transform: translateY(1px) rotate(2deg); } to { transform: translateY(-6px) rotate(-3deg); } }
.ruru-ny-leg-a, .ruru-ny-leg-b { transform-box: fill-box; transform-origin: 50% 0%; animation: ruruNyLegA .36s ease-in-out infinite alternate; }
.ruru-ny-leg-b { animation-name: ruruNyLegB; }
@keyframes ruruNyLegA { from { transform: rotate(-26deg); } to { transform: rotate(28deg); } }
@keyframes ruruNyLegB { from { transform: rotate(26deg); } to { transform: rotate(-26deg); } }
.ruru-ny-sway { transform-box: fill-box; transform-origin: 50% 0%; animation: ruruNySway 3.2s ease-in-out infinite alternate; }
@keyframes ruruNySway { from { transform: rotate(-5deg); } to { transform: rotate(5deg); } }
@media (prefers-reduced-motion: reduce) {
  .ruru-ny-fleck, .ruru-ny-run { display: none; }
  .ruru-ny-burst, .ruru-ny-star, .ruru-ny-rise, .ruru-ny-glow, .ruru-ny-sway { animation: none; }
}
`;

const FLECKS = ["#E3B04B", "#F1D48A", "#D9512F", "#E3B04B", "#3F5C94"];

/** 금빛 종이 조각이 드문드문(14개) 내려옴 — 크리스마스 눈(36개)보다 훨씬 적게, 상품이 주인공 */
export function NewYearFlecks() {
  const flecks = useMemo(
    () => Array.from({ length: 14 }, (_, i) => {
      const r = (n: number) => (Math.sin(i * 71.3 + n * 17.9) + 1) / 2;
      return { left: ((i + r(1) * 0.8) / 14) * 100, w: 4 + r(2) * 2, h: 7 + r(3) * 4, dur: 13 + r(4) * 10, delay: -r(5) * 23, drift: (r(6) - 0.5) * 90, spin: 360 + r(7) * 540, color: FLECKS[i % FLECKS.length] };
    }),
    []
  );
  return (
    <div aria-hidden="true" data-newyear-flecks style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 25, overflow: "hidden" }}>
      <style>{CSS}</style>
      {flecks.map((f, i) => (
        <span key={i} className="ruru-ny-fleck" style={{ left: `${f.left}%`, width: f.w, height: f.h, borderRadius: 1, background: f.color, opacity: 0.8, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ["--drift" as string]: `${f.drift}px`, ["--spin" as string]: `${f.spin}deg` }} />
      ))}
    </div>
  );
}

const RED_WOOL = { wool: "#D9512F", shade: "#B93E20", face: "#FFF1DC" };
const IVORY_WOOL = { wool: "#FFF6E6", shade: "#E9D6B8", face: "#4A3A34" };

/** 양 한 마리(발바닥 y=0, 왼쪽을 봄, 폭 약 34) */
function Sheep({ x, y, s = 1, flip = false, red = false, run = false }: { x: number; y: number; s?: number; flip?: boolean; red?: boolean; run?: boolean }) {
  const c = red ? RED_WOOL : IVORY_WOOL;
  const leg = red ? "#7E2A14" : "#4A3A34";
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <g className={run ? "ruru-ny-leg-a" : undefined}><path d="M-6 -8 V0 M7 -8 V0" stroke={leg} strokeWidth="2.6" strokeLinecap="round" /></g>
      <g className={run ? "ruru-ny-leg-b" : undefined}><path d="M-2 -8 V0 M11 -8 V0" stroke={leg} strokeWidth="2.6" strokeLinecap="round" /></g>
      <path d="M-9 -8 a5.4 5.4 0 0 1 -1 -9 a6 6 0 0 1 8 -6 a6.6 6.6 0 0 1 11 0 a6 6 0 0 1 8 6 a5.4 5.4 0 0 1 -1 9 a5 5 0 0 1 -8 1.6 a5.4 5.4 0 0 1 -9 0 a5 5 0 0 1 -8 -1.6 Z" fill={c.wool} />
      <path d="M-4 -14 a3 3 0 0 0 5 1 M5 -17 a3 3 0 0 0 5 1 M3 -10 a3 3 0 0 0 5 .6" stroke={c.shade} strokeWidth="1.3" strokeLinecap="round" fill="none" />
      <ellipse cx="-13" cy="-19" rx="5" ry="6.2" fill={c.face} transform="rotate(16 -13 -19)" />
      <path d="M-9 -22 q5 0 5.4 4 q-4.4 .6 -5.4 -4" fill={c.face} />
      <path d="M-16.4 -24 a3.4 3.4 0 0 1 3.4 -3 a3.6 3.6 0 0 1 5 2.6 a2.8 2.8 0 0 1 -3 2.6 q-3 1 -5.4 -2.2" fill={c.wool} />
      <path d="M-8.6 -25 a4 4 0 1 1 2.4 5" stroke="#E3B04B" strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="-14.6" cy="-19.6" r="1" fill={red ? "#33211B" : "#FFFFFF"} />
    </g>
  );
}

/** 복주머니(바닥 y=0, 폭 약 18) */
function LuckyPouch({ x, y, s = 1, color = "#C93A25" }: { x: number; y: number; s?: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-4 -15 Q-12 -8 -9.5 -2.5 Q-8.4 0 -5 0 H5 Q8.4 0 9.5 -2.5 Q12 -8 4 -15 Z" fill={color} />
      <path d="M-6 -20 L-3 -18.4 L0 -20.4 L3 -18.4 L6 -20 L4.2 -14.6 H-4.2 Z" fill={color} />
      <path d="M-4.8 -15 H4.8" stroke="#F1C65A" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M4 -14.6 q4 1 3.4 5" stroke="#F1C65A" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <circle cx="0" cy="-6.6" r="4" fill="#F1C65A" />
      <path d="M-1.9 -6.6 H1.9 M0 -8.5 V-4.7" stroke={color} strokeWidth="1.1" />
    </g>
  );
}

function Pine({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="#0C1630">
      <path d="M-1.6 0 Q-3.4 -14 1 -30 L3 -30 Q.6 -14 2.6 0 Z" />
      <ellipse cx="-7" cy="-21" rx="11" ry="4" /><ellipse cx="10" cy="-27" rx="11" ry="4" /><ellipse cx="0" cy="-34" rx="12" ry="4.6" />
    </g>
  );
}

function Firework({ x, y, r, color, delay }: { x: number; y: number; r: number; color: string; delay: number }) {
  const rays = 12;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="ruru-ny-burst" style={{ animationDelay: `${delay}s` }}>
        {Array.from({ length: rays }, (_, i) => {
          const a = (i / rays) * Math.PI * 2;
          const p = (k: number) => `${(Math.cos(a) * r * k).toFixed(2)} ${(Math.sin(a) * r * k).toFixed(2)}`;
          const [cx, cy] = p(1).split(" ");
          return <g key={i}><path d={`M${p(0.35)} L${p(0.8)}`} stroke={color} strokeWidth="1.5" strokeLinecap="round" /><circle cx={cx} cy={cy} r="1.4" fill={i % 2 ? "#FFF3CF" : color} /></g>;
        })}
      </g>
    </g>
  );
}

const STARS = [[-330, 6], [-268, 22], [-196, 4], [-122, 24], [-60, 6], [18, 30], [56, 12], [104, 34], [262, 32], [306, 10], [348, 26], [402, 8], [470, 26], [540, 6], [610, 24], [690, 10]];

/** 방송 상자 위 새해 띠(높이 112 — 크리스마스 띠와 같은 자리·같은 크기). 가운데 0~360 이 폰에서 보이는 자리. */
export function NewYearBanner() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // 켜 둔 채 새해가 되면 그 자리에서 해가 뜸(하루 안일 때만 예약)
    const left = msToNextNewYear(Date.now());
    if (left > 24 * 60 * 60 * 1000) return;
    const t = window.setTimeout(() => setNow(Date.now()), left + 300);
    return () => window.clearTimeout(t);
  }, []);
  const { phase, year, sheep, message } = newYearScene(now);
  const eve = phase === "eve";
  const digits = String(year).split("");
  const slots = [127, 163, 199, 231];
  return (
    <div data-newyear-banner={phase} role="img" aria-label={`${year} · ${message}`} style={{ position: "relative", height: 112, borderRadius: 14, overflow: "hidden", marginBottom: 10, background: eve ? "#131F40" : "#24345F" }}>
      <svg aria-hidden="true" viewBox="-360 -18 1080 114" width="100%" height="112" preserveAspectRatio="xMidYMax slice" style={{ display: "block" }}>
        <defs>
          <linearGradient id={`ruruNySky-${phase}`} x1="0" y1="0" x2="0" y2="1">
            {eve
              ? <><stop offset="0" stopColor="#0D1733" /><stop offset="0.75" stopColor="#24386B" /><stop offset="1" stopColor="#3A5088" /></>
              : <><stop offset="0" stopColor="#1C2C55" /><stop offset="0.34" stopColor="#3F4A78" /><stop offset="0.62" stopColor="#C8673F" /><stop offset="0.86" stopColor="#F5B257" /></>}
          </linearGradient>
          <radialGradient id={`ruruNyHalo-${phase}`}><stop offset="0" stopColor={eve ? "#FFF2C4" : "#FFD98A"} stopOpacity="0.85" /><stop offset="1" stopColor={eve ? "#FFF2C4" : "#FFB45E"} stopOpacity="0" /></radialGradient>
        </defs>
        <rect x="-360" y="-18" width="1080" height="114" fill={`url(#ruruNySky-${phase})`} />
        {eve ? <>
          {STARS.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r="1.1" fill="#FFFFFF" className="ruru-ny-star" style={{ animationDelay: `${i * 0.31}s` }} />)}
          <Firework x={44} y={27} r={18} color="#F1C65A" delay={0} />
          <Firework x={318} y={26} r={18} color="#F0775A" delay={1.5} />
          <Firework x={-74} y={28} r={24} color="#F0775A" delay={2.6} />
          <Firework x={-210} y={34} r={20} color="#F1C65A" delay={0.8} />
          <Firework x={430} y={30} r={24} color="#F1C65A" delay={3.1} />
          <Firework x={566} y={36} r={20} color="#8FB4F2" delay={2} />
        </> : <>
          <path d="M-330 44 h70 M-300 50 h96 M-110 38 h64 M-84 44 h40 M8 48 h54 M296 44 h58 M318 50 h60 M420 38 h76 M560 48 h84 M590 54 h60" stroke="#FFE3B0" strokeWidth="2.4" strokeLinecap="round" opacity="0.5" />
          <path d="M70 28 q5 -5 9 0 q4 -5 9 0 M92 20 q4 -4 7 0 q3 -4 7 0 M-150 22 q5 -5 9 0 q4 -5 9 0 M500 20 q5 -5 9 0 q4 -5 9 0" stroke="#FFF1D6" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </>}
        {/* 먼 산 */}
        <path d="M-360 74 L-300 56 L-246 70 L-180 52 L-110 72 L-50 58 L10 72 L62 60 L112 74 L180 68 L250 74 L304 58 L352 72 L420 54 L486 72 L560 54 L630 72 L690 58 L720 66 V96 H-360 Z" fill={eve ? "#1D2E5C" : "#8A4A48"} />
        {/* 2027 — 0 은 달(연말)·해(새해) */}
        <g fontSize="46" fontWeight="900" textAnchor="middle" fill="#FFF8E8" stroke={eve ? "#0D1733" : "#3A2B4A"} strokeOpacity="0.35" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">
          {digits.map((d, i) => (i === 1 && d === "0" ? null : <text key={i} x={slots[i]} y="66">{d}</text>))}
        </g>
        {digits[1] === "0" ? (
          <g className="ruru-ny-rise">
            <circle className="ruru-ny-glow" cx={slots[1]} cy="49.5" r="34" fill={`url(#ruruNyHalo-${phase})`} />
            <circle cx={slots[1]} cy="49.5" r="16.6" fill={eve ? "#FFEFB8" : "#DB3A22"} />
            {eve ? <g fill="#EBD48E" opacity="0.7"><circle cx={slots[1] - 5} cy="45" r="3" /><circle cx={slots[1] + 5} cy="53" r="4" /><circle cx={slots[1] + 4} cy="42" r="1.6" /></g> : null}
          </g>
        ) : null}
        {/* 앞 언덕 */}
        <path d="M-360 82 Q-300 72 -230 80 T-100 80 T20 79 Q100 70 180 77 T340 78 T470 80 T600 78 T720 80 V96 H-360 Z" fill={eve ? "#101B3A" : "#22305A"} />
        <Pine x={-322} y={80} /><Pine x={-140} y={81} s={0.8} /><Pine x={14} y={82} s={0.85} /><Pine x={346} y={81} s={0.9} /><Pine x={520} y={81} /><Pine x={690} y={81} s={0.85} />
        {sheep ? <>
          <Sheep x={66} y={78} s={1.05} red flip /><Sheep x={294} y={79} s={0.95} />
          <Sheep x={-262} y={80} s={0.95} flip /><Sheep x={-60} y={82} s={1.05} red flip /><Sheep x={420} y={81} s={1.05} red /><Sheep x={620} y={80} s={0.95} />
        </> : null}
        <LuckyPouch x={96} y={78} s={0.72} /><LuckyPouch x={266} y={80} s={0.72} color="#2F5DA8" />
        <LuckyPouch x={-214} y={82} s={0.85} /><LuckyPouch x={-24} y={83} s={0.8} color="#2F5DA8" /><LuckyPouch x={458} y={82} s={0.85} color="#2F5DA8" /><LuckyPouch x={578} y={81} s={0.8} />
      </svg>
      <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: 9, textAlign: "center", color: "#FFFFFF", fontSize: 15, fontWeight: 800, textShadow: "0 1px 2px rgba(0,0,0,0.45)", whiteSpace: "nowrap" }}>{message}</div>
    </div>
  );
}

/** 방송 보며 주문 아래 줄 윗변 — 금색 줄에 걸린 청사초롱(60px 간격, 자리·높이는 크리스마스 전구 줄과 같음) */
export function LiveNewYearLanterns() {
  return (
    <div aria-hidden="true" data-live-newyear-lanterns style={{ position: "absolute", left: 0, right: 0, top: -13, height: 28, pointerEvents: "none", overflow: "hidden" }}>
      <style>{CSS}</style>
      <svg width="100%" height="28" style={{ display: "block" }}>
        <defs>
          <pattern id="ruruNyString" width="60" height="12" patternUnits="userSpaceOnUse">
            <path d="M0 2 Q30 12 60 2" fill="none" stroke="#E3B04B" strokeWidth="1.6" />
            <circle cx="0" cy="2" r="2" fill="#F1D48A" /><circle cx="60" cy="2" r="2" fill="#F1D48A" />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill="url(#ruruNyString)" />
        {Array.from({ length: 34 }, (_, i) => (
          <g key={i} transform={`translate(${30 + i * 60} 7)`}>
            <g className="ruru-ny-sway" style={{ animationDelay: `${(i % 4) * -0.8}s` }}>
              <rect x="-4" y="0" width="8" height="2" rx="1" fill="#E3B04B" />
              <path d="M-5 2 H5 Q6.6 6 6 7.4 H-6 Q-6.6 6 -5 2 Z" fill="#D9412B" />
              <path d="M-6 7.4 H6 Q6.6 10 5 13 H-5 Q-6.6 10 -6 7.4 Z" fill="#3568B8" />
              <rect x="-2.2" y="3.4" width="4.4" height="7.6" rx="2.2" fill="#FFE9A8" opacity="0.85" />
              <rect x="-4" y="13" width="8" height="1.6" rx="0.8" fill="#E3B04B" />
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}

/** 1분에 한 번 약 15초 동안 지나가는 양 세 마리 + 새해 깃발(12/08 「부담 없는 시간 텀」 기준 그대로) */
export function LiveNewYearSheep() {
  const [scene] = useState(() => newYearScene(Date.now()));
  if (!scene.sheep) return null;
  return (
    <div aria-hidden="true" data-live-newyear-sheep style={{ position: "absolute", left: 0, right: 0, top: -62, height: 50, pointerEvents: "none", overflow: "hidden" }}>
      <div className="ruru-ny-run" style={{ position: "absolute", top: 10, height: 40 }}>
        <svg width="140" height="40" viewBox="-24 -46 168 48" style={{ display: "block", overflow: "visible", filter: "drop-shadow(0 1px 1.5px rgba(0,0,0,0.5))" }}>
          <g className="ruru-ny-hop"><Sheep x={0} y={0} red run /></g>
          <g className="ruru-ny-hop" style={{ animationDelay: "-.13s" }}><Sheep x={42} y={0} run /><LuckyPouch x={46} y={-23} s={0.8} /></g>
          <g className="ruru-ny-hop" style={{ animationDelay: "-.25s" }}>
            <Sheep x={86} y={0} red run />
            <path d="M92 -20 V-45" stroke="#F1D48A" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M92 -45 H132 L126 -37 L132 -29 H92 Z" fill="#F1C65A" />
            <text x="110" y="-32.6" textAnchor="middle" fontSize="12.5" fontWeight="900" fill="#8E1F10">{scene.year}</text>
          </g>
        </svg>
      </div>
    </div>
  );
}

/** LIVE 알약 왼쪽 위에 걸친 작은 복주머니 */
export function LiveNewYearPouch() {
  return (
    <svg aria-hidden="true" data-live-newyear-pouch width="20" height="21" viewBox="-11 -22 22 23" style={{ position: "absolute", left: -9, top: -10, transform: "rotate(-14deg)", pointerEvents: "none", zIndex: 1 }}>
      <LuckyPouch x={0} y={0} />
    </svg>
  );
}

/** 방송 화면 RURU 로고 오른쪽 작은 해돋이(크리스마스 트리 자리·크기 그대로) */
export function LiveNewYearSun() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" style={{ display: "block" }}>
      <path d="M7 .6V2.4 M2.2 3L3.4 4.2 M11.8 3L10.6 4.2" stroke="#F1C65A" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M2.8 10 a4.2 4.2 0 0 1 8.4 0 Z" fill="#E2472F" />
      <path d="M.8 10.4 H13.2 M3 12.8 H11" stroke="#F1C65A" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
