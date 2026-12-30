"use client";
// [2026-12-27 사장님 「귀여운 거·제대로 참고해서」] 손님 화면 «새해» 테마 장식 — 크리스마스(ChristmasDecor)와 따로 둠(크리스마스는 내년에 다시 씀).
//   빨간 니트 목도리를 두른 복슬 양 인형 + 털 숫자 2027 + 솜구름. 그림은 블렌더로 직접 만든 것(public/newyear, 만드는 코드 scripts/newyear-art) — 남의 그림 아님.
//   연말 = 노을빛 저녁 하늘 + 「새해까지 D-5」, 1월 1일 0시(한국)부터 = 맑은 하늘 + 「새해 복 많이 받으세요」 자동.
//   장식만(손가락 통과·누르는 기능 없음). 움직임 규칙은 이 파일 안 <style>(배포 때 옛 CSS 가 남던 문제 회피).
import { useEffect, useState, type CSSProperties } from "react";
import { newYearCountdownText, newYearLiveMoment, newYearLiveWaitMs, newYearScene } from "@/lib/newYearTheme";

const CSS = `
.ruru-ny-sheep { transform-origin: 50% 100%; animation: ruruNySheep 5s ease-in-out infinite; }
@keyframes ruruNySheep { 0%,56%,100% { transform: rotate(0deg); } 64%,80% { transform: rotate(3deg); } 72%,88% { transform: rotate(-2deg); } }
.ruru-ny-float { animation: ruruNyFloat 9s ease-in-out infinite alternate; }
@keyframes ruruNyFloat { from { transform: translateX(-8px); } to { transform: translateX(10px); } }
.ruru-ny-star { animation: ruruNyStar 3s ease-in-out infinite; }
@keyframes ruruNyStar { 0%,100% { opacity: .9; } 50% { opacity: .25; } }
.ruru-ny-fw { opacity: 0; animation: ruruNyFw 4.2s ease-out infinite; }
@keyframes ruruNyFw { 0% { transform: scale(.12); opacity: 0; } 7% { opacity: 1; } 28% { transform: scale(1); opacity: 1; } 55% { opacity: .85; } 82%,100% { transform: scale(1.04) translateY(5%); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .ruru-ny-sheep, .ruru-ny-float, .ruru-ny-star { animation: none; } .ruru-ny-fw { animation: none; opacity: .9; } }
`;

const BAR_SHEEP_W = 94, BAR_SHEEP_H = 60;
// 왼쪽은 강아지(레옹이) 자리라 양은 오른쪽 끝, RURU 글씨 바로 옆(줄여 그려서 -17px 이면 화면 끝에 딱 붙음)
const BAR_SHEEP_RIGHT = "-17px";
// [2026-12-30 사장님 「공간이 남아 채팅이 올라가고 방송 화면이 좁아진다」] 양은 60% 크기로, 구름은 버튼 줄 바로 위 한 줄 높이만
const BAR_SHEEP_SCALE = 0.6;
/** 방송 화면 폰에서 버튼 줄 위로 비워 둘 높이 — 구름 윗면만큼만. 양 머리는 오른쪽 끝에서 채팅 칸과 살짝 겹침(손가락은 통과) */
export const LIVE_BAR_RISE = 8;
// 구름 그림에서 움푹한 곳(왼쪽에서 47.5%)이 양 자리에 오게 맞춤
const BAR_CLOUD_W = "(211% - 20px)";
const CLOUD_FADE = "linear-gradient(#000 68%, transparent)";
// 손 흔드는 그림 5칸: 0 가만히 · 1 웃는 눈 · 2~4 손 올림. 60초 한 바퀴 — 3초 뒤 올라와 약 4초 흔들고 내려감
const POP_FRAMES = (() => {
  const at = (sec: number, f: number) => `${(sec / 60 * 100).toFixed(3)}% { background-position-x: ${f * 25}%; }`;
  const wave = Array.from({ length: 24 }, (_, i) => at(0.7 + i * 0.16, [2, 3, 4, 4, 3, 2][i % 6]));
  return [at(0, 0), at(0.55, 2), ...wave, at(4.55, 1), at(5.6, 0), at(20, 1), at(20.9, 0), at(33, 1), at(33.9, 0), at(47, 1), at(47.9, 0), at(60, 0)].join(" ");
})();
const POP_CSS = `
.ruru-ny-pop { transform: translateY(11px); animation: ruruNyPop 60s ease-in-out 3s infinite, ruruNyPopFrame 60s step-end 3s infinite; }
@keyframes ruruNyPop { 0% { transform: translateY(11px); } 1% { transform: translateY(-1px); } 1.3%,8.9% { transform: translateY(1px); } 10%,100% { transform: translateY(11px); } }
@keyframes ruruNyPopFrame { ${POP_FRAMES} }
@media (prefers-reduced-motion: reduce) { .ruru-ny-pop { animation: none; } }
`;

const SKY = {
  eve: { bg: "linear-gradient(#3d4187, #6a64a6 46%, #b983a6 78%, #eab3a8)", ink: "#FFFFFF", shadow: "0 1px 6px rgba(40,34,90,0.55)" },
  new: { bg: "radial-gradient(46% 60% at 60% 62%, rgba(255,246,214,0.95), rgba(255,240,205,0) 70%), linear-gradient(#2b74b5, #6db4e6 42%, #c9e8fa)", ink: "#17305E", shadow: "0 1px 6px rgba(255,255,255,0.8)" },
} as const;
const STARS = [[6, 20], [15, 44], [27, 12], [36, 34], [48, 14], [58, 8], [69, 26], [79, 10], [88, 38], [95, 16]];

function Art({ name, style, className }: { name: string; style: CSSProperties; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/newyear/${name}.webp`} alt="" draggable={false} className={className} style={{ display: "block", maxWidth: "none", ...style }} />;
}

/** 남은 시간이 바뀔 때마다 다시 그림(0시 앞뒤는 1초마다) */
function useNewYearNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(Date.now()), newYearLiveWaitMs(now));
    return () => window.clearTimeout(t);
  }, [now]);
  return now;
}

/** 털 숫자 그림은 2027 만 있음 — 다른 해에는 글자로 */
function YearNumber({ year, height, ink }: { year: number; height: string; ink: string }) {
  return year === 2027 ? <Art name="year-2027" style={{ height, width: "auto" }} /> : <span style={{ fontSize: height, lineHeight: 1, fontWeight: 900, color: ink }}>{year}</span>;
}

/** 첫 화면 맨 위 새해 풍경 — 머리말 바로 아래, 화면 양끝까지. 크기는 --u(폰 1 → PC 1.5) 하나로 같이 커짐 */
export function NewYearBanner() {
  const now = useNewYearNow();
  const { phase, year, sheep, message } = newYearScene(now);
  const eve = phase === "eve";
  const sky = SKY[phase];
  const mark = newYearLiveMoment(now).mark;
  const u = (n: number) => `calc(var(--u) * ${n})`;
  return (
    <div data-newyear-banner={phase} role="img" aria-label={eve ? `${newYearCountdownText(now)}. ${message}` : `${year}년 ${message}`}
      style={{ ["--u" as string]: "clamp(0.9px, 0.12vw + 0.5px, 1.5px)", position: "relative", width: "100vw", marginLeft: "calc(50% - 50vw)", marginTop: -8, marginBottom: 14, height: u(186), overflow: "hidden", background: sky.bg }}>
      <style>{CSS}</style>
      {eve ? STARS.map(([x, y], i) => <span key={i} className="ruru-ny-star" style={{ position: "absolute", left: `${x}%`, top: `${y}%`, width: i % 3 ? 2 : 3, height: i % 3 ? 2 : 3, borderRadius: "50%", background: "#FFF6E0", animationDelay: `${i * 0.4}s` }} />) : null}
      <div className="ruru-ny-float" style={{ position: "absolute", left: "3%", top: u(14), opacity: 0.92 }}><Art name="cloud" style={{ width: u(62) }} /></div>
      <div className="ruru-ny-float" style={{ position: "absolute", right: "-3%", top: u(4), animationDelay: "-4s", opacity: 0.92 }}><Art name="cloud" style={{ width: u(80) }} /></div>
      <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: u(12), display: "flex", justifyContent: "center", alignItems: "flex-end", gap: u(6) }}>
        {sheep ? <Art name="sheep" className="ruru-ny-sheep" style={{ height: u(146), width: "auto", flexShrink: 0, marginLeft: u(-6) }} /> : null}
        <div style={{ textAlign: "center", color: sky.ink, textShadow: sky.shadow, paddingBottom: u(20), whiteSpace: "nowrap" }}>
          <div style={{ display: "flex", justifyContent: "center" }}><YearNumber year={year} height={u(76)} ink={sky.ink} /></div>
          {eve ? (
            <div style={{ marginTop: u(4), fontSize: u(19), fontWeight: 800, lineHeight: 1.2, letterSpacing: "-0.02em" }}>새해까지 <span style={{ fontSize: u(29), fontWeight: 900 }}>{mark}</span></div>
          ) : (
            <div style={{ marginTop: u(8), fontSize: u(20), fontWeight: 900, lineHeight: 1.25, letterSpacing: "-0.03em" }}>{message}</div>
          )}
        </div>
      </div>
      <Art name="clouds" style={{ position: "absolute", left: "50%", top: `calc(100% - ${u(34)})`, width: "max(100%, 1100px)", transform: "translateX(-50%)" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: u(14), background: "linear-gradient(rgba(255,255,255,0), #FFFFFF)" }} />
    </div>
  );
}

/** PC 방송 화면 — 세로 영상(9:16) 양옆 검은 빈칸을 같은 하늘로. 영상 칸 안쪽은 절대 안 덮음. skyOnly = 빈칸이 좁아 양·글은 버튼 줄 위로 간 때 */
export function LiveNewYearSides({ skyOnly = false }: { skyOnly?: boolean }) {
  const now = useNewYearNow();
  const { phase, year, sheep, message } = newYearScene(now);
  const eve = phase === "eve";
  const moment = newYearLiveMoment(now);
  const width = "max(0px, calc((100% - 56.25cqh) / 2))";
  const bg = eve ? "linear-gradient(#1d1f4a, #3a3b78 48%, #7c5f92 80%, #b98298)" : "linear-gradient(#17456f, #3f83b8 50%, #8fc2e2)";
  const panel: CSSProperties = { position: "absolute", top: 0, bottom: 0, width, overflow: "hidden", pointerEvents: "none", background: bg, containerType: "inline-size" };
  const stars = eve ? STARS.map(([x, y], i) => <span key={i} className="ruru-ny-star" style={{ position: "absolute", left: `${x}%`, top: `${8 + y}%`, width: 2 + (i % 2), height: 2 + (i % 2), borderRadius: "50%", background: "#FFF6E0", animationDelay: `${i * 0.4}s` }} />) : null;
  const sea = (shift: string) => <Art name="clouds" style={{ position: "absolute", left: shift, top: "85%", width: 1400 }} />;
  return (
    <>
      <div aria-hidden="true" data-live-newyear-side="left" style={{ ...panel, left: 0 }}>
        <style>{CSS}</style>{stars}
        <Art name="cloud" className="ruru-ny-float" style={{ position: "absolute", left: "10%", top: "34%", width: "46cqw" }} />
        <Art name="cloud" className="ruru-ny-float" style={{ position: "absolute", right: "6%", top: "56%", width: "30cqw", animationDelay: "-5s" }} />
        {sea("-140px")}
      </div>
      <div aria-hidden="true" data-live-newyear-side="right" style={{ ...panel, right: 0 }}>
        {stars}
        {skyOnly ? null : <div style={{ position: "absolute", left: 0, right: 0, bottom: "11%", display: "flex", flexDirection: "column", alignItems: "center", color: "#FFFFFF", textAlign: "center", textShadow: "0 1px 6px rgba(20,18,60,0.6)" }}>
          <YearNumber year={year} height="min(30cqw, 120px)" ink="#FFFFFF" />
          <div style={{ marginTop: 8, fontSize: "min(9cqw, 32px)", fontWeight: 800, lineHeight: 1.25, wordBreak: "keep-all" }}>{eve ? <>새해까지 <span style={{ fontSize: "1.45em", fontWeight: 900 }}>{moment.mark}{moment.kind === "count" ? "초" : ""}</span></> : message}</div>
          {sheep ? <Art name="sheep" className="ruru-ny-sheep" style={{ width: "min(74cqw, 300px)", marginTop: 10 }} /> : null}
        </div>}
        {sea("-700px")}
      </div>
    </>
  );
}

/** 방송 화면 폰 — 버튼 줄 위에 솜구름 + 구름 뒤에서 내다보는 양. 1분에 한 번 쑥 올라와 손을 흔들고 내려감, 가끔 웃음.
 *  채팅 자리를 안 뺏게 구름은 글 한 줄 높이(LIVE_BAR_RISE 만 비움), 양은 작게.
 *  wide(PC, 영상 옆 빈칸이 넉넉할 때)는 옆 풍경에 같은 글이 있어 줄을 안 그림. 0시부터 30초는 폰·PC 모두 버튼 줄 위로 불꽃 */
export function LiveNewYearBar({ wide = false }: { wide?: boolean }) {
  const now = useNewYearNow();
  const { sheep } = newYearScene(now);
  const { kind } = newYearLiveMoment(now);
  return (
    <div aria-hidden="true" data-live-newyear-bar={kind} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <style>{CSS + POP_CSS}</style>
      {kind === "first" ? (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: "100%", height: wide ? 460 : 340, overflow: "hidden" }}>
          {([["gold", "2%", "6%", 0], ["rose", "46%", "0%", 0.9], ["pearl", "24%", "36%", 1.9], ["gold", "56%", "40%", 2.8]] as const).map(([c, left, top, delay], i) => <Art key={i} name={`fw-${c}`} className="ruru-ny-fw" style={{ position: "absolute", left, top, width: wide ? 260 : "min(52%, 220px)", animationDelay: `${delay}s` }} />)}
        </div>
      ) : null}
      {wide ? null : (
        <>
          {sheep ? <div style={{ position: "absolute", right: BAR_SHEEP_RIGHT, width: BAR_SHEEP_W, bottom: "calc(100% - 12px)", height: BAR_SHEEP_H, overflow: "hidden", transform: `scale(${BAR_SHEEP_SCALE})`, transformOrigin: "50% 100%" }}>
            <div className="ruru-ny-pop" style={{ width: BAR_SHEEP_W, height: BAR_SHEEP_H, backgroundImage: "url(/newyear/sheep-wave.webp)", backgroundSize: "500% 100%", backgroundRepeat: "no-repeat" }} />
          </div> : null}
          <div style={{ position: "absolute", left: 0, right: 0, top: -9, height: 43, overflow: "hidden", WebkitMaskImage: CLOUD_FADE, maskImage: CLOUD_FADE }}>
            <Art name="clouds" className="ruru-ny-float" style={{ position: "absolute", left: `calc(100% - ${BAR_SHEEP_RIGHT} - ${BAR_SHEEP_W / 2 - 8}px - 0.475 * ${BAR_CLOUD_W})`, top: 0, width: `calc(${BAR_CLOUD_W})` }} />
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 5, height: 20, display: "flex", alignItems: "center", justifyContent: "center", color: "#2B2C63", fontSize: 13, fontWeight: 900, letterSpacing: "-0.02em", whiteSpace: "nowrap" }}>{newYearCountdownText(now)}</div>
        </>
      )}
    </div>
  );
}
