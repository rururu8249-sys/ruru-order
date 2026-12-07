"use client";
// [2026-11-26] 손님 주문서 «겨울 시안(?preview=tc)» 장식 — 눈 내림 + 크리스마스 띠(트리·사슴·산타 썰매·선물·별).
// 그림은 전부 직접 그린 간단한 SVG. 장식만(누르는 기능 없음·손가락 통과). 동작 줄이기 설정이면 눈 멈춤.
import { useMemo } from "react";

export function ChristmasSnow() {
  const flakes = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => {
        const r = (n: number) => ((Math.sin(i * 97.13 + n * 13.7) + 1) / 2);
        return { left: r(1) * 100, size: 4 + r(2) * 7, dur: 7 + r(3) * 9, delay: -r(4) * 16, drift: (r(5) - 0.5) * 60, op: 0.55 + r(6) * 0.4 };
      }),
    []
  );
  return (
    <div aria-hidden="true" data-xmas-snow="true" style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 25, overflow: "hidden" }}>
      {flakes.map((f, i) => (
        <span
          key={i}
          className="ruru-xmas-flake"
          style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: f.op, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ["--drift" as string]: `${f.drift}px` }}
        />
      ))}
    </div>
  );
}

function Tree({ x, s = 1 }: { x: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${78 - 70 * s}) scale(${s})`}>
      <rect x="21" y="60" width="8" height="10" fill="#7a4a24" />
      <polygon points="25,4 4,34 46,34" fill="#1f6b3a" />
      <polygon points="25,16 0,50 50,50" fill="#1a5c32" />
      <polygon points="25,30 -4,64 54,64" fill="#164f2b" />
      <polygon points="25,-4 27.6,2 34,2 29,6 31,12 25,8.5 19,12 21,6 16,2 22.4,2" fill="#ffd34d" />
      <circle cx="18" cy="28" r="2.6" fill="#e23b3b" className="ruru-xmas-twinkle" />
      <circle cx="32" cy="40" r="2.6" fill="#ffd34d" className="ruru-xmas-twinkle" style={{ animationDelay: "0.6s" }} />
      <circle cx="14" cy="52" r="2.6" fill="#4aa3ff" className="ruru-xmas-twinkle" style={{ animationDelay: "1.1s" }} />
      <circle cx="36" cy="56" r="2.6" fill="#e23b3b" className="ruru-xmas-twinkle" style={{ animationDelay: "0.3s" }} />
      <circle cx="25" cy="44" r="2.6" fill="#ffffff" className="ruru-xmas-twinkle" style={{ animationDelay: "0.9s" }} />
    </g>
  );
}

function Gift({ x, color, ribbon }: { x: number; color: string; ribbon: string }) {
  return (
    <g transform={`translate(${x} 62)`}>
      <rect x="0" y="0" width="16" height="14" rx="1.5" fill={color} />
      <rect x="6.5" y="0" width="3" height="14" fill={ribbon} />
      <rect x="0" y="5" width="16" height="3" fill={ribbon} />
      <path d="M8 0 C3 -6 1 -1 8 0 C15 -1 13 -6 8 0" fill={ribbon} />
    </g>
  );
}

function Reindeer({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 34)`}>
      <path d="M6 4 L3 -6 M3 -2 L-1 -6 M8 4 L11 -6 M11 -2 L15 -6" stroke="#8a5a32" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <ellipse cx="22" cy="20" rx="14" ry="8" fill="#a8703f" />
      <ellipse cx="7" cy="9" rx="6" ry="5" fill="#a8703f" />
      <rect x="10" y="10" width="5" height="9" fill="#a8703f" />
      <circle cx="2" cy="10" r="2" fill="#5a3a20" />
      <circle cx="7" cy="7" r="1" fill="#2b1b10" />
      <rect x="11" y="26" width="3" height="12" fill="#8a5a32" />
      <rect x="17" y="26" width="3" height="12" fill="#8a5a32" />
      <rect x="27" y="26" width="3" height="12" fill="#8a5a32" />
      <rect x="32" y="26" width="3" height="12" fill="#8a5a32" />
      <path d="M10 15 Q22 22 34 15" stroke="#c0262d" strokeWidth="2.2" fill="none" />
      <circle cx="22" cy="19" r="1.8" fill="#ffd34d" />
    </g>
  );
}

function Santa({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 30)`}>
      {/* 썰매 */}
      <path d="M0 34 Q4 44 14 44 L46 44" stroke="#ffd34d" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M4 22 L40 22 Q44 22 44 26 L44 36 L8 36 Q4 36 4 32 Z" fill="#c0262d" />
      <path d="M4 26 L44 26" stroke="#ffd34d" strokeWidth="1.6" />
      {/* 산타 */}
      <rect x="16" y="6" width="16" height="18" rx="6" fill="#d8312f" />
      <rect x="16" y="15" width="16" height="3" fill="#2b2b2b" />
      <circle cx="24" cy="2" r="7" fill="#f3c8a8" />
      <path d="M17 4 Q24 16 31 4 Q28 10 24 10 Q20 10 17 4" fill="#ffffff" />
      <path d="M16 -1 Q24 -14 33 -2 Z" fill="#d8312f" />
      <rect x="15" y="-2" width="19" height="3.5" rx="1.7" fill="#ffffff" />
      <circle cx="34" cy="-7" r="2.6" fill="#ffffff" />
      <circle cx="21.5" cy="1" r="0.9" fill="#2b1b10" />
      <circle cx="26.5" cy="1" r="0.9" fill="#2b1b10" />
      {/* 선물 자루 */}
      <path d="M32 10 Q44 6 42 22 L32 22 Z" fill="#7a4a24" />
    </g>
  );
}

/** 방송 상자 위 크리스마스 띠(높이 96). */
export function ChristmasBanner() {
  return (
    <div data-xmas-banner="true" aria-hidden="true" style={{ position: "relative", height: 112, borderRadius: 14, overflow: "hidden", marginBottom: 10, background: "linear-gradient(180deg,#0f2f22 0%,#173f2c 70%,#1d4a34 100%)" }}>
      {/* [2026-11-28] 넓은 화면(PC)에서 위가 잘려 산타·선물이 안 보이던 것 → 그림을 양옆으로 넓게(가운데 0~360은 폰 그대로) */}
      <svg viewBox="-360 -18 1080 114" width="100%" height="112" preserveAspectRatio="xMidYMax slice" style={{ display: "block" }}>
        {/* 별·달 */}
        <circle cx="268" cy="20" r="9" fill="#fff6cf" />
        <circle cx="272" cy="17" r="8" fill="#173f2c" />
        {[[40, 14], [96, 8], [150, 20], [210, 10], [236, 26], [344, 12], [-300, 12], [-210, 22], [-120, 8], [-40, 18], [400, 16], [470, 8], [560, 22], [650, 10]].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="1.3" fill="#ffffff" className="ruru-xmas-twinkle" style={{ animationDelay: `${i * 0.35}s` }} />
        ))}
        {/* 눈 언덕 */}
        <path d="M-360 76 Q-300 66 -240 78 T-120 76 T0 80 Q60 66 120 78 T240 76 T360 74 T480 78 T600 74 T720 78 L720 96 L-360 96 Z" fill="#ffffff" />
        <Tree x={-340} s={0.8} />
        <Tree x={-280} s={1} />
        <Gift x={-220} color="#2f7d4f" ribbon="#ffd34d" />
        <Gift x={-202} color="#c0262d" ribbon="#ffffff" />
        <Tree x={-150} s={0.75} />
        <Tree x={-90} s={0.95} />
        <Gift x={-40} color="#ffd34d" ribbon="#c0262d" />
        <Tree x={380} s={0.9} />
        <Gift x={440} color="#c0262d" ribbon="#ffd34d" />
        <Gift x={458} color="#2f7d4f" ribbon="#ffffff" />
        <Tree x={500} s={0.7} />
        <Tree x={560} s={1} />
        <Gift x={620} color="#ffd34d" ribbon="#2f7d4f" />
        <Tree x={660} s={0.8} />
        <Tree x={10} s={0.95} />
        <Tree x={52} s={0.7} />
        <Gift x={96} color="#c0262d" ribbon="#ffd34d" />
        <Gift x={114} color="#2f7d4f" ribbon="#ffffff" />
        <g className="ruru-xmas-sleigh">
          <Reindeer x={150} />
          <path d="M184 52 L200 56" stroke="#ffd34d" strokeWidth="1.2" />
          <Santa x={200} />
        </g>
        <Tree x={300} s={0.85} />
      </svg>
      <div style={{ position: "absolute", left: 0, right: 0, top: 8, textAlign: "center", color: "#ffffff", fontSize: 15, fontWeight: 800, letterSpacing: "0.04em", textShadow: "0 1px 2px rgba(0,0,0,0.4)" }}>
        🎄 Merry Christmas 🎅
      </div>
    </div>
  );
}

// [2026-11-29 사장님 05:09 「방송화면에서 초록·빨간 버튼만 하면 크리스마스냐」] 방송 보며 주문 화면 전용 장식.
//   영상이 정신없지 않게 — 눈은 적고 작게(16개), 아래 줄 위 가랜드 전구, LIVE 위 산타 모자. 전부 손가락 통과·장식만.
export function LiveXmasSnow() {
  const flakes = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => {
        const r = (n: number) => ((Math.sin(i * 53.71 + n * 9.3) + 1) / 2);
        return { left: r(1) * 100, size: 4 + r(2) * 5, dur: 10 + r(3) * 10, delay: -r(4) * 20, drift: (r(5) - 0.5) * 40, op: 0.6 + r(6) * 0.35 };
      }),
    []
  );
  return (
    <div aria-hidden="true" data-live-xmas-snow style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
      {flakes.map((f, i) => (
        <span key={i} className="ruru-xmas-flake" style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: f.op, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ["--drift" as string]: `${f.drift}px` }} />
      ))}
    </div>
  );
}

const GARLAND_LIGHTS = ["#ff4d4d", "#ffd34d", "#5ee08a", "#4aa3ff"];

/** 아래 줄 윗변에 걸린 솔잎 가랜드 + 반짝이는 전구(60px 무늬 반복) */
export function LiveXmasGarland() {
  return (
    <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: -13, height: 26, pointerEvents: "none", overflow: "hidden" }}>
    <svg data-live-xmas-garland width="100%" height="26" style={{ display: "block", overflow: "hidden" }}>
      <defs>
        <pattern id="ruruLiveGarland" width="60" height="20" patternUnits="userSpaceOnUse">
          <path d="M0 6 Q15 14 30 6 T60 6" fill="none" stroke="#1f6b3a" strokeWidth="5" strokeLinecap="round" />
          <path d="M0 6 Q15 14 30 6 T60 6" fill="none" stroke="#2f8a4e" strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" />
          <path d="M0 6 Q15 14 30 6 T60 6" fill="none" stroke="#C9A24A" strokeWidth="0.8" />
          {/* [2026-12-08 사장님 06:06] 전구 줄 위에 소복이 쌓인 눈 — 솔잎 윗면을 따라 울퉁불퉁한 흰 덩어리 */}
          <path d="M-2 3.2 Q15 11.2 30 3.2 T62 3.2" fill="none" stroke="#F4F8FB" strokeWidth="3.4" strokeLinecap="round" strokeDasharray="9 3 5 2 12 3" />
          <circle cx="8" cy="4.6" r="2.1" fill="#F4F8FB" />
          <circle cx="23" cy="5.2" r="1.8" fill="#F4F8FB" />
          <circle cx="38" cy="5.4" r="2.2" fill="#F4F8FB" />
          <circle cx="52" cy="4.4" r="1.7" fill="#F4F8FB" />
          <circle cx="30" cy="2.2" r="0.7" fill="#ffffff" />
        </pattern>
      </defs>
      <rect x="0" y="0" width="100%" height="20" fill="url(#ruruLiveGarland)" />
      {Array.from({ length: 40 }, (_, i) => (
        <g key={i} transform={`translate(${15 + i * 30} ${i % 2 === 0 ? 10 : 6})`}>
          <rect x="-1.5" y="-1" width="3" height="3" rx="0.6" fill="#8a8a8a" />
          <ellipse cx="0" cy="-1.4" rx="2.4" ry="1.2" fill="#F4F8FB" />
          <ellipse cx="0" cy="5" rx="3" ry="4.2" fill={GARLAND_LIGHTS[i % 4]} className="ruru-xmas-twinkle" style={{ animationDelay: `${(i % 5) * 0.32}s`, filter: `drop-shadow(0 0 3px ${GARLAND_LIGHTS[i % 4]})` }} />
        </g>
      ))}
    </svg>
    </div>
  );
}

/** LIVE 알약 왼쪽 위에 살짝 걸친 산타 모자 */
export function LiveXmasHat() {
  return (
    <svg aria-hidden="true" data-live-xmas-hat width="26" height="22" viewBox="0 0 26 22" style={{ position: "absolute", left: -8, top: -9, transform: "rotate(-22deg)", pointerEvents: "none", zIndex: 1 }}>
      <path d="M3 17 C5 8 12 2 20 4 C17 7 16 11 17 17 Z" fill="#C0262D" />
      <rect x="1" y="15" width="19" height="5" rx="2.5" fill="#FFFFFF" />
      <circle cx="21.5" cy="5" r="3" fill="#FFFFFF" />
    </svg>
  );
}

// [2026-12-08 사장님 04:20 「전구 + 눈 쌓인 모습 + 루돌프 여러 마리가 끄는 산타 썰매(선물 가득), 작고 거슬리지 않게」]
//   방송 보며 주문 화면 아래 줄 전용. 전부 손가락 통과·장식만, 「동작 줄이기」 폰에선 썰매 안 보임.

/** 아래 줄 맨 아래에 쌓인 눈(높이 9px — 버튼 아래 여백 안, 버튼을 안 가림) */
export function LiveXmasSnowDrift() {
  return (
    <svg aria-hidden="true" data-live-xmas-drift width="100%" height="9" style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "block", pointerEvents: "none" }}>
      <defs>
        <pattern id="ruruLiveDrift" width="90" height="9" patternUnits="userSpaceOnUse">
          <path d="M0 9 L0 6 Q8 1 18 4 Q28 7 36 3 Q46 -1 56 4 Q64 7 72 3 Q82 0 90 6 L90 9 Z" fill="#F4F8FB" />
          <circle cx="36" cy="3.5" r="0.8" fill="#ffffff" />
          <circle cx="70" cy="4" r="0.7" fill="#ffffff" />
        </pattern>
      </defs>
      <rect x="0" y="0" width="100%" height="9" fill="url(#ruruLiveDrift)" opacity="0.92" />
    </svg>
  );
}


/** 전구 줄 위로 가끔(약 40초에 한 번, 14초 동안) 지나가는 작은 산타 썰매 — 루돌프 3마리·선물 가득 */
// [2026-12-08 08:01 사장님 「루돌프 달리는 느낌도 안 나고 선물도 안 풍성」] 다리가 번갈아 뛰는 순록 3마리(맨 앞 빨간 코 반짝),
//   몸이 들썩이고, 썰매 뒤로 선물 더미가 수북 + 반짝이 꼬리. 크기 약 1.5배. 동작 줄이기 설정이면 숨김(기존 그대로).
function RunningDeer({ x, lead = false, delay = 0 }: { x: number; lead?: boolean; delay?: number }) {
  const d = `${delay}s`;
  return (
    <g transform={`translate(${x} 30)`}>
      <g className="ruru-deer-bounce" style={{ animationDelay: d }}>
        {/* 뒷다리(뒤로 박차기) */}
        <g className="ruru-deer-leg-b" style={{ animationDelay: d }}>
          <path d="M31 20 L39 31 L42 31" stroke="#6e4422" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M35 19 L44 28 L47 28" stroke="#7d4e29" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
        {/* 앞다리(앞으로 뻗기) */}
        <g className="ruru-deer-leg-a" style={{ animationDelay: d }}>
          <path d="M13 21 L5 30 L2 29" stroke="#6e4422" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M17 22 L11 32 L8 32" stroke="#7d4e29" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
        {/* 꼬리·몸 */}
        <path d="M37 13 Q43 9 42 15" fill="#f4e6d2" />
        <ellipse cx="24" cy="16" rx="15" ry="7.5" fill="#a8703f" transform="rotate(-8 24 16)" />
        <ellipse cx="25" cy="19" rx="10" ry="3.4" fill="#d9b48a" transform="rotate(-8 25 19)" />
        {/* 목·머리 */}
        <path d="M11 13 Q7 6 8 1 L14 2 Q15 8 17 11 Z" fill="#a8703f" />
        <ellipse cx="7" cy="1" rx="6.5" ry="4.6" fill="#a8703f" transform="rotate(-12 7 1)" />
        <ellipse cx="1.5" cy="3" rx="3" ry="2.4" fill="#c08a55" />
        <circle cx="7.6" cy="-0.6" r="1.1" fill="#2b1b10" />
        <path d="M10 -3 L13 -6" stroke="#8a5a32" strokeWidth="1.6" strokeLinecap="round" />
        {/* 뿔 */}
        <path d="M8 -4 L5 -14 M5.6 -11 L1 -15 M6.6 -8 L2.5 -9 M10 -4 L12 -14 M11.6 -11 L16 -15 M11 -8 L15 -8" stroke="#7a4f2b" strokeWidth="1.7" strokeLinecap="round" fill="none" />
        {/* 코 — 맨 앞은 루돌프 빨간 코 */}
        {lead ? <circle className="ruru-rudolph-nose" cx="-1.2" cy="2.6" r="3" fill="#ff2b2b" /> : <circle cx="-1" cy="2.6" r="2" fill="#3a2414" />}
        {/* 마구·방울 */}
        <path d="M12 9 Q22 16 35 9" stroke="#c0262d" strokeWidth="2.4" fill="none" />
        <circle cx="23" cy="13.4" r="2" fill="#ffd34d" stroke="#b8860b" strokeWidth="0.6" />
      </g>
    </g>
  );
}

function PileGift({ x, y, w, h, color, ribbon }: { x: number; y: number; w: number; h: number; color: string; ribbon: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="0" y="0" width={w} height={h} rx="1.4" fill={color} stroke="rgba(0,0,0,0.18)" strokeWidth="0.6" />
      <rect x={w / 2 - 1.2} y="0" width="2.4" height={h} fill={ribbon} />
      <rect x="0" y={h / 2 - 1.2} width={w} height="2.4" fill={ribbon} />
      <path d={`M${w / 2} 0 q-4 -5 -6 -1 q2 2 6 1 q4 -5 6 -1 q-2 2 -6 1`} fill={ribbon} />
    </g>
  );
}

const SLEIGH_CSS = `
[data-live-xmas-sleigh] .ruru-sleigh-run2 { left: 100%; animation: ruruSleighRun2 60s linear 8s infinite; }
@keyframes ruruSleighRun2 { 0% { left: 100%; } 23% { left: -140px; } 100% { left: -140px; } }
[data-live-xmas-sleigh] .ruru-deer-bounce { animation: ruruDeerBounce2 .3s ease-in-out infinite alternate; }
@keyframes ruruDeerBounce2 { from { transform: translateY(1px) rotate(2deg); } to { transform: translateY(-6px) rotate(-4deg); } }
[data-live-xmas-sleigh] .ruru-deer-leg-a, [data-live-xmas-sleigh] .ruru-deer-leg-b { transform-box: fill-box; animation: ruruDeerLegA2 .3s ease-in-out infinite alternate; }
[data-live-xmas-sleigh] .ruru-deer-leg-a { transform-origin: 80% 0%; }
[data-live-xmas-sleigh] .ruru-deer-leg-b { transform-origin: 15% 0%; animation-name: ruruDeerLegB2; }
@keyframes ruruDeerLegA2 { from { transform: rotate(-35deg); } to { transform: rotate(38deg); } }
@keyframes ruruDeerLegB2 { from { transform: rotate(36deg); } to { transform: rotate(-34deg); } }
[data-live-xmas-sleigh] .ruru-rudolph-nose { animation: ruruRudolphNose2 .8s ease-in-out infinite; }
@keyframes ruruRudolphNose2 { 0%,100% { opacity: 1; } 50% { opacity: 0.45; } }
[data-live-xmas-sleigh] .ruru-santa-wave { transform-box: fill-box; transform-origin: 100% 100%; animation: ruruSantaWave2 .6s ease-in-out infinite alternate; }
@keyframes ruruSantaWave2 { from { transform: rotate(-14deg); } to { transform: rotate(18deg); } }
[data-live-xmas-sleigh] .ruru-sleigh-sparkle { animation: ruruSleighSparkle2 .4s ease-in-out infinite alternate; }
@keyframes ruruSleighSparkle2 { from { opacity: 0.3; transform: translateX(0); } to { opacity: 1; transform: translateX(5px); } }
[data-live-xmas-sleigh] .ruru-sled-bob { animation: ruruDeerBounce2 .3s ease-in-out infinite alternate; animation-delay: -.15s; }
@media (prefers-reduced-motion: reduce) { [data-live-xmas-sleigh] { display: none; } }
`;

// [2026-12-08 08:38 사장님 「부담 없는 시간 텀」] 1분에 한 번, 약 14초 지나가고 46초 쉼(첫 등장은 들어온 지 8초 뒤).
//   방송 영상·상품이 주인공이라 장식은 «가끔 눈에 띄는» 정도 — 화면의 77%는 비어 있음.
export function LiveXmasSleigh() {
  return (
    <div aria-hidden="true" data-live-xmas-sleigh style={{ position: "absolute", left: 0, right: 0, top: -50, height: 46, pointerEvents: "none", overflow: "hidden" }}>
      <style>{SLEIGH_CSS}</style>
      <div className="ruru-sleigh-run2" style={{ position: "absolute", top: 0, height: 46 }}>
        <svg width="118" height="46" viewBox="-8 -32 286 112" style={{ display: "block", overflow: "visible", filter: "drop-shadow(0 1px 1.5px rgba(0,0,0,0.45))" }}>
          {/* 고삐 */}
          <path d="M14 34 Q60 44 104 34 Q130 30 150 44" stroke="#ffd34d" strokeWidth="1.3" fill="none" />
          <path d="M58 34 Q90 40 150 46" stroke="#ffd34d" strokeWidth="1.1" fill="none" opacity="0.8" />
          <RunningDeer x={0} lead delay={0} />
          <RunningDeer x={46} delay={-0.11} />
          <RunningDeer x={92} delay={-0.22} />
          {/* 선물 더미·썰매·산타 — 순록 박자에 맞춰 덜컹 */}
          <g className="ruru-sled-bob">
          <g>
            <PileGift x={186} y={14} w={20} h={16} color="#2f7d4f" ribbon="#ffd34d" />
            <PileGift x={204} y={18} w={18} h={14} color="#4aa3ff" ribbon="#ffffff" />
            <PileGift x={190} y={-2} w={16} h={16} color="#ffd34d" ribbon="#c0262d" />
            <PileGift x={205} y={2} w={17} h={16} color="#e0457b" ribbon="#ffd34d" />
            <PileGift x={196} y={-16} w={15} h={14} color="#9b59d0" ribbon="#ffffff" />
            <PileGift x={210} y={-12} w={13} h={14} color="#2f7d4f" ribbon="#ff5a5a" />
            <PileGift x={203} y={-27} w={12} h={11} color="#ff5a5a" ribbon="#ffd34d" />
            <path d="M176 30 Q170 4 186 2 Q196 14 190 32 Z" fill="#8a5428" />
            <path d="M178 6 Q184 0 188 6" stroke="#5a3418" strokeWidth="1.5" fill="none" />
          </g>
          {/* 썰매 */}
          <path d="M144 58 Q148 68 162 68 L226 68 Q236 68 238 58" stroke="#ffd34d" strokeWidth="2.8" fill="none" strokeLinecap="round" />
          <path d="M150 58 L150 66 M220 58 L220 66" stroke="#ffd34d" strokeWidth="2" />
          <path d="M146 34 Q144 30 150 30 L222 30 Q232 30 232 40 L232 52 Q232 58 226 58 L156 58 Q146 58 146 48 Z" fill="#c0262d" />
          <path d="M146 40 L232 40" stroke="#ffd34d" strokeWidth="2" />
          <path d="M146 34 Q138 30 140 24 Q144 22 146 28" fill="#c0262d" stroke="#ffd34d" strokeWidth="1.4" />
          {/* 산타 */}
          <g transform="translate(152 0)">
            <rect x="4" y="12" width="22" height="20" rx="8" fill="#d8312f" />
            <rect x="4" y="22" width="22" height="3.4" fill="#2b2b2b" />
            <rect x="13" y="22" width="4" height="3.4" fill="#ffd34d" />
            <circle cx="15" cy="6" r="8" fill="#f3c8a8" />
            <path d="M7 7 Q15 22 23 7 Q20 14 15 14 Q10 14 7 7" fill="#ffffff" />
            <path d="M6 2 Q15 -16 26 0 Z" fill="#d8312f" />
            <rect x="5" y="0.5" width="21" height="4" rx="2" fill="#ffffff" />
            <circle cx="27" cy="-6" r="3" fill="#ffffff" />
            <circle cx="12" cy="5" r="1" fill="#2b1b10" />
            <circle cx="18" cy="5" r="1" fill="#2b1b10" />
            <circle cx="10" cy="8.5" r="1.6" fill="#f29a9a" opacity="0.7" />
            {/* 손 흔드는 팔 */}
            <g className="ruru-santa-wave">
              <path d="M5 16 Q-3 10 -4 2" stroke="#d8312f" strokeWidth="5" strokeLinecap="round" fill="none" />
              <circle cx="-4" cy="1" r="3" fill="#ffffff" />
            </g>
          </g>
          </g>
          {/* 반짝이 꼬리 */}
          <g className="ruru-sleigh-sparkle">
            <path d="M246 44 L262 44 M244 52 L268 52 M248 60 L258 60" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
            <path d="M266 34 l2 4 l4 2 l-4 2 l-2 4 l-2 -4 l-4 -2 l4 -2 z" fill="#ffe680" />
            <path d="M274 52 l1.4 2.8 l2.8 1.4 l-2.8 1.4 l-1.4 2.8 l-1.4 -2.8 l-2.8 -1.4 l2.8 -1.4 z" fill="#ffffff" />
          </g>
        </svg>
      </div>
    </div>
  );
}

