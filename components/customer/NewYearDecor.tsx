"use client";
// [2026-12-27 사장님 「연말 연초 2027년 분위기」] 손님 화면 «새해» 테마 장식 — 크리스마스(ChristmasDecor)와 따로 둠(크리스마스는 내년에 다시 씀).
//   첫 화면 띠: 우리 전통 그림 일월오봉도(다섯 봉우리·소나무·물결) + 「2027」의 0 이 연말엔 달, 1월 1일 0시(한국)부터 붉은 해. 민화풍 양(NewYearArt). 방송 화면 아래 줄: 산등성이 지평선에서 1분에 한 번 달(연말)·해(새해)가 떠오름, 1월 1일 0시엔 10초 세기 → 불꽃 → 첫 해(02:26 사장님 「크리스마스를 그대로 양으로 바꾼 거냐, 창의적으로」 → 초롱 줄·뛰는 양 폐기).
//   그림은 전부 직접 그린 SVG. 장식만(손가락 통과·누르는 기능 없음). 움직임 규칙은 이 파일 안 <style>(배포 때 옛 CSS 가 남던 문제 회피).
import { useEffect, useMemo, useState } from "react";
import { msToNextNewYear, newYearLiveMoment, newYearLiveWaitMs, newYearScene } from "@/lib/newYearTheme";
import { MinhwaCloud, MinhwaSheep, Peak, PlumBranch, RedPine, WavePattern } from "@/components/customer/NewYearArt";

const CSS = `
.ruru-ny-fleck { position: absolute; top: -14px; animation: ruruNyFall linear infinite; }
@keyframes ruruNyFall { from { transform: translate3d(0,-14px,0) rotate(0deg); } to { transform: translate3d(var(--drift,0px),105vh,0) rotate(var(--spin,360deg)); } }
.ruru-ny-burst { filter: drop-shadow(0 0 2px rgba(0,0,0,.35)); transform-box: fill-box; transform-origin: 50% 50%; animation: ruruNyBurst 4.8s ease-out infinite; }
@keyframes ruruNyBurst { 0% { transform: scale(.1); opacity: 0; } 8% { opacity: 1; } 34% { transform: scale(1); opacity: 1; } 58%,100% { transform: scale(1.08); opacity: 0; } }
.ruru-ny-star { animation: ruruNyStar 2.6s ease-in-out infinite; }
@keyframes ruruNyStar { 0%,100% { opacity: .95; } 50% { opacity: .3; } }
.ruru-ny-rise { animation: ruruNyRise 2.4s cubic-bezier(.2,.7,.2,1) both; }
@keyframes ruruNyRise { from { transform: translateY(34px); } to { transform: translateY(0); } }
.ruru-ny-glow { animation: ruruNyGlow 4s ease-in-out infinite; }
@keyframes ruruNyGlow { 0%,100% { opacity: .55; } 50% { opacity: .9; } }
.ruru-ny-orb { animation: ruruNyOrb 60s linear infinite; }
@keyframes ruruNyOrb { 0% { transform: translateY(48px); animation-timing-function: cubic-bezier(.2,.65,.25,1); } 7% { transform: translateY(0); } 23% { transform: translateY(-2px); animation-timing-function: cubic-bezier(.6,0,.8,.4); } 29%,100% { transform: translateY(48px); } }
.ruru-ny-dawn { animation: ruruNyDawn 60s linear infinite; }
@keyframes ruruNyDawn { 0% { opacity: 0; } 7%,23% { opacity: 1; } 29%,100% { opacity: 0; } }
.ruru-ny-peek { animation: ruruNyPeek 60s linear infinite; }
@keyframes ruruNyPeek { 0%,6% { transform: translateY(34px); animation-timing-function: cubic-bezier(.2,1.3,.4,1); } 9.5%,21% { transform: translateY(0); animation-timing-function: ease-in; } 24%,100% { transform: translateY(34px); } }
.ruru-ny-tick { animation: ruruNyTick 1s ease-out both; }
@keyframes ruruNyTick { 0% { transform: scale(1.5); opacity: 0; } 22% { transform: scale(1); opacity: 1; } 100% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  .ruru-ny-fleck, .ruru-ny-horizon-sky { display: none; }
  .ruru-ny-burst, .ruru-ny-star, .ruru-ny-rise, .ruru-ny-glow { animation: none; }
}
`;

const FLECKS = ["#F2A79A", "#E4573D", "#F7C9BE", "#F1C65A", "#EE8E7C"];

/** 매화 꽃잎이 드문드문(14개) 내려옴 — 크리스마스 눈(36개)보다 훨씬 적게, 상품이 주인공 */
export function NewYearFlecks() {
  const flecks = useMemo(
    () => Array.from({ length: 14 }, (_, i) => {
      const r = (n: number) => (Math.sin(i * 71.3 + n * 17.9) + 1) / 2;
      return { left: ((i + r(1) * 0.8) / 14) * 100, w: 7 + r(2) * 3, h: 8 + r(3) * 3, dur: 13 + r(4) * 10, delay: -r(5) * 23, drift: (r(6) - 0.5) * 90, spin: 360 + r(7) * 540, color: FLECKS[i % FLECKS.length] };
    }),
    []
  );
  return (
    <div aria-hidden="true" data-newyear-flecks style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: -1, overflow: "hidden" }}>
      <style>{CSS}</style>
      {flecks.map((f, i) => (
        <span key={i} className="ruru-ny-fleck" style={{ left: `${f.left}%`, width: f.w, height: f.h, borderRadius: "50% 50% 50% 12%", background: f.color, opacity: 0.55, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, ["--drift" as string]: `${f.drift}px`, ["--spin" as string]: `${f.spin}deg` }} />
      ))}
    </div>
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

const STARS = [[-330, 16], [-268, 42], [-196, 14], [-122, 40], [-60, 18], [22, 46], [60, 40], [104, 40], [250, 42], [306, 52], [402, 18], [470, 44], [540, 16], [610, 42], [690, 20]];
const NIGHT = { sky: ["#0C1633", "#1B2C5E", "#3A4F8C"], peaks: ["#12394A", "#1C5662", "#2F7C78"], far: "#223568", gold: "#D9B25A", wave: "#14305A", foam: "#A9C6E8", bank: "#0F2F3A", cloud: "#2A3E74", cloudLine: "#8FA6DA", ink: "#FFFFFF" };
const DAWN = { sky: ["#F0B45A", "#F8D592", "#FCEBC8"], peaks: ["#17595F", "#25807A", "#62B096"], far: "#D79A62", gold: "#F3D27C", wave: "#1D5C82", foam: "#EAF6F2", bank: "#174A4C", cloud: "#FFF6E2", cloudLine: "#D98F4E", ink: "#16244A" };

/** 첫 화면 맨 위 새해 풍경 — 머리말 바로 아래에서 화면 양끝까지(폰 140 / PC 최대 260). 일월오봉도 구성. 가운데 0~360 이 폰에서 보이는 자리. */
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
  const slots = [120, 161, 201, 237];
  const c = eve ? NIGHT : DAWN;
  return (
    <div data-newyear-banner={phase} role="img" aria-label={`${year} · ${message}`} style={{ position: "relative", width: "100vw", marginLeft: "calc(50% - 50vw)", marginTop: -8, marginBottom: 12, height: "clamp(140px, 14vw, 260px)", overflow: "hidden", background: c.sky[1] }}>
      <svg aria-hidden="true" viewBox="-360 0 1080 132" width="100%" height="100%" preserveAspectRatio="xMidYMax slice" style={{ display: "block" }}>
        <defs>
          <linearGradient id={`ruruNySky-${phase}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c.sky[0]} /><stop offset="0.55" stopColor={c.sky[1]} /><stop offset="1" stopColor={c.sky[2]} /></linearGradient>
          <radialGradient id={`ruruNyHalo-${phase}`}><stop offset="0.35" stopColor={eve ? "#FFF2C4" : "#FFFFFF"} stopOpacity={eve ? 0.7 : 0.55} /><stop offset="1" stopColor={eve ? "#FFF2C4" : "#FFF3D0"} stopOpacity="0" /></radialGradient>
          <WavePattern id={`ruruNyWave-${phase}`} deep={c.wave} line={c.foam} />
        </defs>
        <rect x="-360" y="0" width="1080" height="132" fill={`url(#ruruNySky-${phase})`} />
        {eve ? STARS.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={i % 3 ? 0.9 : 1.4} fill="#FFFFFF" className="ruru-ny-star" style={{ animationDelay: `${i * 0.31}s` }} />) : null}
        <g opacity={eve ? 0.55 : 0.9}>
          <MinhwaCloud x={40} y={50} s={0.62} fill={c.cloud} line={c.cloudLine} /><MinhwaCloud x={316} y={54} s={0.58} flip fill={c.cloud} line={c.cloudLine} />
          <MinhwaCloud x={-90} y={50} s={1} fill={c.cloud} line={c.cloudLine} /><MinhwaCloud x={446} y={46} s={1} flip fill={c.cloud} line={c.cloudLine} /><MinhwaCloud x={-296} y={44} s={0.9} fill={c.cloud} line={c.cloudLine} /><MinhwaCloud x={664} y={48} s={0.9} flip fill={c.cloud} line={c.cloudLine} />
        </g>
        {/* 먼 산 → 다섯 봉우리(일월오봉도) */}
        <path d="M-360 98 L-318 78 L-270 94 L-214 70 L-156 92 L-96 76 L-40 96 L20 82 H340 L404 94 L462 72 L524 92 L586 74 L640 94 L690 78 L720 88 V132 H-360 Z" fill={c.far} opacity="0.75" />
        <Peak x={74} y={120} w={92} h={56} tones={c.peaks} gold={c.gold} /><Peak x={286} y={120} w={92} h={56} tones={c.peaks} gold={c.gold} />
        <Peak x={126} y={120} w={96} h={72} tones={c.peaks} gold={c.gold} /><Peak x={234} y={120} w={96} h={72} tones={c.peaks} gold={c.gold} />
        <Peak x={180} y={120} w={104} h={84} tones={c.peaks} gold={c.gold} />
        <Peak x={-232} y={122} w={110} h={58} tones={c.peaks} gold={c.gold} /><Peak x={-160} y={122} w={100} h={44} tones={c.peaks} gold={c.gold} />
        <Peak x={592} y={122} w={110} h={58} tones={c.peaks} gold={c.gold} /><Peak x={520} y={122} w={100} h={44} tones={c.peaks} gold={c.gold} />
        {/* 2027 — 0 은 달(연말)·해(새해) */}
        {digits[1] === "0" ? (
          <g className="ruru-ny-rise">
            <circle className="ruru-ny-glow" cx={slots[1]} cy="71" r="36" fill={`url(#ruruNyHalo-${phase})`} />
            <circle cx={slots[1]} cy="71" r="18.4" fill={eve ? "#FFEFB8" : "#DC3521"} stroke={eve ? "#E8C869" : "#FFE2A6"} strokeWidth="1.6" />
            {eve ? <g fill="#EBD48E" opacity="0.7"><circle cx={slots[1] - 6} cy="66" r="3.4" /><circle cx={slots[1] + 5} cy="75" r="4.4" /><circle cx={slots[1] + 4} cy="62" r="1.8" /></g> : null}
          </g>
        ) : null}
        <g fontSize="50" fontWeight="900" textAnchor="middle" fill="#FFF8E8" stroke="#0E2436" strokeOpacity="0.7" strokeWidth="4" paintOrder="stroke" strokeLinejoin="round">
          {digits.map((d, i) => (i === 1 && d === "0" ? null : <text key={i} x={slots[i]} y="89">{d}</text>))}
        </g>
        {/* 물결과 양옆 언덕 */}
        <rect x="-360" y="112" width="1080" height="20" fill={`url(#ruruNyWave-${phase})`} />
        <g fill={c.bank} stroke={c.gold} strokeWidth="1.1">
          <path d="M-20 134 C-16 116 10 111 40 113 S96 118 112 134 Z" /><path d="M252 134 C262 119 292 112 322 113 S374 117 380 134 Z" />
          <path d="M-350 134 C-340 116 -300 112 -262 114 S-150 116 -120 134 Z" /><path d="M430 134 C450 116 500 112 560 114 S690 114 716 134 Z" />
        </g>
        <RedPine x={13} y={116} s={0.98} night={eve} /><RedPine x={350} y={117} s={0.9} flip night={eve} />
        <RedPine x={-326} y={118} s={1.1} night={eve} /><RedPine x={-150} y={118} s={0.85} flip night={eve} /><RedPine x={462} y={118} s={0.85} night={eve} /><RedPine x={688} y={118} s={1.1} flip night={eve} />
        {sheep ? <>
          <MinhwaSheep x={64} y={118} s={0.92} flip tone="red" /><MinhwaSheep x={311} y={118} s={0.86} tone="ivory" />
          <MinhwaSheep x={-262} y={119} s={1.05} flip tone="red" /><MinhwaSheep x={-204} y={120} s={0.72} flip tone="ivory" /><MinhwaSheep x={566} y={119} s={0.72} tone="red" /><MinhwaSheep x={624} y={119} s={1.05} tone="ivory" />
        </> : null}
      </svg>
      {/* 매화 가지 — 화면 폭과 상관없이 늘 오른쪽 위 모서리 */}
      <svg aria-hidden="true" width="54" height="36" viewBox="-52 -3 52 34" style={{ position: "absolute", right: 0, top: 0 }}><PlumBranch x={0} y={0} s={0.9} color={eve ? "#F58A78" : "#DC4632"} wood={eve ? "#5B4038" : "#6B3A26"} /></svg>
      <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: "clamp(13px, 1.3vw, 24px)", textAlign: "center", color: c.ink, fontSize: "clamp(15px, 1.5vw, 24px)", fontWeight: 800, textShadow: eve ? "0 1px 2px rgba(0,0,0,0.45)" : "0 0 4px rgba(255,240,205,0.9)", whiteSpace: "nowrap" }}>{message}</div>
    </div>
  );
}

/** 상품 목록 뒤 바탕 — 한지색에 아주 옅은 구름, 화면 맨 아래 옅은 산(움직이지 않음·글자 읽기 우선) */
export function NewYearBackdrop() {
  return (
    <div aria-hidden="true" data-newyear-backdrop style={{ position: "fixed", inset: 0, zIndex: -1, pointerEvents: "none", overflow: "hidden", background: "linear-gradient(#FBF5E8, #FCF9F2 45%, #F6EEDC)" }}>
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0 }}>
        <defs>
          <pattern id="ruruNyCloudBg" width="300" height="240" patternUnits="userSpaceOnUse">
            <g opacity="0.34"><MinhwaCloud x={62} y={60} s={1.1} fill="none" line="#DDB676" /><MinhwaCloud x={214} y={176} s={1.35} flip fill="none" line="#DDB676" /></g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#ruruNyCloudBg)" />
      </svg>
      <svg width="100%" height="150" viewBox="-360 0 1080 210" preserveAspectRatio="none" style={{ position: "absolute", left: 0, bottom: 0, opacity: 0.13 }}>
        {[[-300, 96], [-190, 130], [-90, 92], [40, 116], [180, 150], [318, 118], [440, 90], [550, 132], [662, 98]].map(([x, h], i) => <Peak key={i} x={x} y={212} w={170} h={h} tones={DAWN.peaks} gold="#C98F3A" />)}
      </svg>
    </div>
  );
}

/** PC 방송 화면(달·남은 날은 여기 큰 달 하나로, 아래 줄 달은 숨김) — 세로 영상(9:16) 양옆 검은 빈칸을 밤 풍경으로. 영상 칸(cqh 기준) 안쪽은 절대 안 덮음, 움직이지 않음 */
export function LiveNewYearSides() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(Date.now()), newYearLiveWaitMs(now));
    return () => window.clearTimeout(t);
  }, [now]);
  const { mark } = newYearLiveMoment(now);
  const eve = newYearScene(now).phase === "eve";
  const c = eve ? NIGHT : DAWN;
  const sky = eve ? ["#070D1F", "#111C3E", "#1C2C5C"] : ["#0B1430", "#33264E", "#8A3F3A"];
  const width = "max(0px, calc((100% - 56.25cqh) / 2))";
  return (
    <>
      {(["left", "right"] as const).map((side) => {
        const right = side === "right";
        const id = `ruruNySide-${side}`;
        return (
          <svg key={side} aria-hidden="true" data-live-newyear-side={side} viewBox="0 0 260 780" preserveAspectRatio="xMidYMax slice" style={{ position: "absolute", [side]: 0, top: 0, width, height: "100%", pointerEvents: "none" }}>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={sky[0]} /><stop offset="0.55" stopColor={sky[1]} /><stop offset="1" stopColor={sky[2]} /></linearGradient>
              <radialGradient id={`${id}g`}><stop offset="0" stopColor={eve ? "#FFEFB0" : "#FF9A5C"} stopOpacity="0.4" /><stop offset="1" stopColor={eve ? "#FFEFB0" : "#FF9A5C"} stopOpacity="0" /></radialGradient>
              <WavePattern id={`${id}w`} deep={eve ? "#14224A" : "#1C3A55"} line={eve ? "#4C64A0" : "#6E93A8"} />
            </defs>
            <rect width="260" height="780" fill={`url(#${id})`} />
            {Array.from({ length: 22 }, (_, i) => { const q = (n: number) => (Math.sin(i * 41.7 + n * 23.1 + (right ? 9 : 0)) + 1) / 2; return <circle key={i} cx={q(1) * 260} cy={q(2) * 400} r={0.7 + q(3) * 0.9} fill="#FFF3CF" opacity={0.25 + q(4) * 0.5} />; })}
            {right ? <><circle cx="130" cy="372" r="100" fill={`url(#${id}g)`} /><circle cx="130" cy="372" r="40" fill={eve ? "#FBE7A2" : "#E0301E"} stroke={eve ? "#E3B04B" : "#FFC98A"} strokeWidth="1.5" /></> : null}
            <g opacity="0.75">
              <MinhwaCloud x={right ? 176 : 92} y={right ? 404 : 330} s={1.7} flip={right} fill={eve ? "#22315F" : "#4A3458"} line={eve ? "#8FA6DA" : "#E0A071"} />
              <MinhwaCloud x={right ? 64 : 190} y={right ? 250 : 440} s={1.2} flip={!right} fill={eve ? "#1B294F" : "#33264E"} line={eve ? "#6F86BC" : "#B97E6A"} />
            </g>
            <Peak x={30} y={740} w={190} h={right ? 170 : 230} tones={c.peaks} gold="#C99A45" />
            <Peak x={236} y={740} w={190} h={right ? 230 : 170} tones={c.peaks} gold="#C99A45" />
            <Peak x={134} y={740} w={170} h={128} tones={c.peaks} gold="#C99A45" />
            <rect y="700" width="260" height="80" fill={`url(#${id}w)`} />
            <RedPine x={right ? 196 : 64} y={716} s={2.5} flip={right} night={eve} />
            <rect width="260" height="780" fill="#000000" opacity="0.22" />
            {right && mark ? <text x="130" y="381" textAnchor="middle" fontSize={mark.length > 4 ? 19 : 25} fontWeight="900" fill="#16244A">{mark}</text> : null}
          </svg>
        );
      })}
    </>
  );
}

const RIDGE_W = 480;
const RIDGE_BACK = "M0 13 L34 7 L62 11 L104 3 L150 11 L188 6 L232 12 L282 4 L330 11 L368 7 L410 12 L446 6 L480 13 V22 H0 Z";
const RIDGE_FRONT = "M0 17 Q30 10 66 15 T140 13 Q176 8 214 15 T300 14 Q336 9 372 14 Q404 17 432 13 T480 17";

/** 방송 보며 주문 아래 줄 윗변 = 산등성이 지평선. 버튼 줄이 산이 되고, 그 뒤에서 해·달이 뜨고, 산 뒤에서 양이 빼꼼 올라와 바라봄. 남은 날은 달 안에(채팅 글을 안 가리게).
 *  시각(분)에 맞춰 돌아서 보고 있는 손님 모두 같은 순간에 봄. 1분 중 약 17초만, 오른쪽에서만(채팅 글은 왼쪽, 「인사하기 · 보내기」 버튼은 안 가림). */
export function LiveNewYearHorizon({ wide = false }: { wide?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(Date.now()), newYearLiveWaitMs(now));
    return () => window.clearTimeout(t);
  }, [now]);
  const [offset] = useState(() => -(Date.now() % 60000));
  const { phase, sheep } = newYearScene(now);
  const moment = newYearLiveMoment(now);
  const eve = phase === "eve";
  const special = moment.kind !== "calm"; // 10초 세기·첫 해: 계속 떠 있음
  const loop = special ? { animation: "none" } : { animationDelay: `${offset}ms` };
  return (
    <div aria-hidden="true" data-live-newyear-horizon={moment.kind} style={{ position: "absolute", left: 0, right: 0, bottom: "100%", height: moment.kind === "first" ? 190 : 72, pointerEvents: "none", overflow: "hidden" }}>
      <style>{CSS}</style>
      <div className="ruru-ny-horizon-sky">
        {moment.kind === "first" ? (
          <svg width="100%" height="150" viewBox="0 0 390 150" preserveAspectRatio="xMidYMax meet" style={{ position: "absolute", left: 0, top: 0 }}>
            <Firework x={70} y={62} r={40} color="#F1C65A" delay={0} /><Firework x={190} y={44} r={34} color="#F0775A" delay={0.7} />
            <Firework x={306} y={66} r={42} color="#F1C65A" delay={1.4} /><Firework x={128} y={104} r={26} color="#8FB4F2" delay={2.1} /><Firework x={250} y={106} r={26} color="#F0775A" delay={2.8} />
          </svg>
        ) : null}
        {wide ? null : <><svg className="ruru-ny-dawn" width="260" height="72" viewBox="0 0 260 72" style={{ position: "absolute", right: 0, bottom: 0, ...loop }}>
          <defs><radialGradient id={`ruruNyDawn-${phase}`} cx="0.6" cy="0.92" r="0.5"><stop offset="0" stopColor={eve ? "#FFF0BC" : "#FF9A4A"} stopOpacity="0.6" /><stop offset="1" stopColor={eve ? "#FFF0BC" : "#FF9A4A"} stopOpacity="0" /></radialGradient></defs>
          <rect width="260" height="72" fill={`url(#ruruNyDawn-${phase})`} />
        </svg>
        <svg className="ruru-ny-orb" width="48" height="48" viewBox="-24 -24 48 48" style={{ position: "absolute", right: 80, bottom: 12, ...loop }}>
          <circle r="20.5" fill={eve ? "#FFEFB8" : "#DC3521"} stroke={eve ? "#E8C869" : "#FFD98F"} strokeWidth="1.5" />
          {eve ? <g fill="#F0DC9C"><circle cx="-10" cy="-10" r="3.4" /><circle cx="11" cy="8" r="4.2" /><circle cx="6" cy="-14" r="1.8" /></g> : null}
          {moment.mark ? <text key={moment.mark} className={moment.kind === "count" ? "ruru-ny-tick" : undefined} style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }} x="0" y={moment.kind === "count" ? 8.5 : 5} textAnchor="middle" fontSize={moment.kind === "count" ? 25 : moment.mark.length > 4 ? 12 : 15} fontWeight="900" fill="#16244A">{moment.mark}</text> : null}
        </svg></>}
        {sheep ? <svg className="ruru-ny-peek" width="46" height="42" viewBox="-31 -47 58 53" style={{ position: "absolute", right: 122, bottom: 5, ...loop }}><MinhwaSheep flip tone={eve ? "ivory" : "red"} x={-4} /></svg> : null}
        {moment.kind === "first" ? <div style={{ position: "absolute", left: 0, right: 0, top: 70, textAlign: "center" }}><span style={{ display: "inline-block", padding: "9px 18px", borderRadius: 9999, background: "#16244A", border: "1.5px solid #E3B04B", color: "#FFF1CF", fontSize: 18, fontWeight: 900, whiteSpace: "nowrap" }}>{newYearScene(now).year}년 새해 복 많이 받으세요</span></div> : null}
      </div>
      {/* 산등성이 — 앞산은 버튼 줄과 같은 색이라 버튼 줄이 산으로 이어져 보임 */}
      <svg width="100%" height="22" style={{ position: "absolute", left: 0, bottom: -1, display: "block" }}>
        <defs>
          <pattern id="ruruNyRidge" width={RIDGE_W} height="22" patternUnits="userSpaceOnUse">
            <path d={RIDGE_BACK} fill="#33477C" />
            <path d={`${RIDGE_FRONT} V22 H0 Z`} fill="#16244A" />
            <path d={RIDGE_FRONT} fill="none" stroke="#E3B04B" strokeWidth="1.2" opacity="0.85" />
          </pattern>
        </defs>
        <rect width="100%" height="22" fill="url(#ruruNyRidge)" />
      </svg>
    </div>
  );
}
