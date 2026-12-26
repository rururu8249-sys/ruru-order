// [2026-12-27 사장님 02:30 「양 그림도 성의 없다, 제대로 꾸며라」] 새해 테마 그림 모음 — 민화(일월오봉도·모란/매화 병풍) 말투로 직접 그린 SVG.
//   양: 구름무늬로 말린 털 + 마디 있는 금색 뿔 + 매화 한 송이. 산: 다섯 봉우리를 청록 띠로 겹쳐 칠함. 물결·소나무·매화 가지.
//   표시 전용(누르는 기능·데이터 없음). 좌표는 소수 2자리로 고정.
const f = (n: number) => n.toFixed(2);

/** 바깥에서 안으로 말리는 소용돌이 선 */
function spiral(cx: number, cy: number, r: number, turns = 1.35, start = 0, dir = 1): string {
  const N = 26;
  return Array.from({ length: N + 1 }, (_, i) => {
    const t = i / N;
    const a = start + dir * t * turns * Math.PI * 2;
    const q = r * (1 - 0.86 * t);
    return `${i ? "L" : "M"}${f(cx + Math.cos(a) * q)} ${f(cy + Math.sin(a) * q)}`;
  }).join("");
}

/** 끝으로 갈수록 가늘어지는 말린 뿔 — 채움 모양과 마디 선 */
function hornShape(cx: number, cy: number, r: number, w: number, start: number, turns: number, dir: number) {
  const N = 40;
  const out: string[] = [], inn: string[] = [], ribs: string[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = start + dir * t * turns * Math.PI * 2;
    const mid = r * (1 - 0.66 * t), half = (w / 2) * (1 - 0.8 * t);
    const c = Math.cos(a), s = Math.sin(a);
    out.push(`${f(cx + c * (mid + half))} ${f(cy + s * (mid + half))}`);
    inn.unshift(`${f(cx + c * (mid - half))} ${f(cy + s * (mid - half))}`);
    if (i > 1 && i < N - 8 && i % 5 === 0) ribs.push(`M${f(cx + c * (mid + half * 0.9))} ${f(cy + s * (mid + half * 0.9))}L${f(cx + c * (mid - half * 0.7))} ${f(cy + s * (mid - half * 0.7))}`);
  }
  return { fill: `M${out.join("L")}L${inn.join("L")}Z`, ribs: ribs.join("") };
}
const HORN = hornShape(-15.4, -35.6, 6.6, 5, -2.5, 1.32, 1);

type WoolDot = [number, number, number];
const ring = (cx: number, cy: number, rx: number, ry: number, n: number, r: number, from = 0): WoolDot[] =>
  Array.from({ length: n }, (_, i) => { const a = from + (i / n) * Math.PI * 2; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, r + (i % 2 ? 0.5 : 0)] as WoolDot; });
const BODY: WoolDot[] = [...ring(3, -21.5, 16.2, 8.6, 13, 5), [-14, -27, 6], [-12, -21, 6], [-15.4, -32, 5.4]];
const CURLS: [number, number, number, number, number][] = [
  [-9, -27, 4.2, 2.6, 1], [-0.6, -28, 4.3, 3.4, 1], [8, -28, 4.3, 3.6, 1], [15.6, -24.6, 4, 4.2, 1],
  [-10.4, -18.6, 4, 2.2, -1], [-2, -19.4, 4.4, 3, -1], [6.8, -19.6, 4.4, 3.2, -1], [14.4, -16.8, 3.6, 3.4, -1],
];

export type SheepTone = "red" | "ivory";
const TONES = {
  red: { wool: "#D8452B", line: "#8E1F12", curl: "#F7A98A", face: "#FFF0DC", leg: "#F3D3B4", hoof: "#6B1C12" },
  ivory: { wool: "#FFF7E8", line: "#A97B4E", curl: "#DDB98A", face: "#F6D9BC", leg: "#E9C6A2", hoof: "#5A3A2A" },
} as const;

/** 민화풍 양(발끝 y=0, 왼쪽을 봄, 폭 약 50·높이 약 45) */
export function MinhwaSheep({ x = 0, y = 0, s = 1, flip = false, tone = "red" }: { x?: number; y?: number; s?: number; flip?: boolean; tone?: SheepTone }) {
  const t = TONES[tone];
  const leg = (lx: number, back: boolean) => (
    <g key={lx}>
      <path d={back ? `M${lx - 2.6} -14 Q${lx + 3.4} -9 ${lx + 0.4} -5.4 L${lx + 0.2} -1 H${lx + 3.2} L${lx + 3.6} -5 Q${lx + 6} -10 ${lx + 4} -15 Z` : `M${lx - 1.9} -14 L${lx - 1.3} -1 H${lx + 1.6} L${lx + 2.2} -14 Z`} fill={t.leg} stroke={t.line} strokeWidth="0.7" strokeLinejoin="round" />
      <path d={back ? `M${lx} -2.4 h3.4 l.7 2.4 h-5 Z` : `M${lx - 1.4} -2.4 h3 l.7 2.4 h-4.4 Z`} fill={t.hoof} />
    </g>
  );
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      {leg(-4.6, false)}{leg(9.4, true)}
      <path d="M-7 -13.6 H-2 L-2.6 -9 H-6 Z M7 -14 H14 L12.8 -8.6 H10 Z" fill={t.line} opacity="0.28" />
      {leg(-10, false)}{leg(13.6, true)}
      {/* 꼬리 */}
      <circle cx="21.6" cy="-20" r="3.4" fill={t.wool} stroke={t.line} strokeWidth="1.3" />
      {/* 털 — 바깥 선은 덩어리 전체 둘레에만 */}
      <g stroke={t.line} strokeWidth="1.5">{BODY.map(([cx, cy, r], i) => <circle key={i} cx={f(cx)} cy={f(cy)} r={r} fill={t.wool} />)}</g>
      <g fill={t.wool}>{BODY.map(([cx, cy, r], i) => <circle key={i} cx={f(cx)} cy={f(cy)} r={r} />)}<ellipse cx="2" cy="-22" rx="16.4" ry="9.4" /></g>
      <g fill="none" stroke={t.curl} strokeWidth="1.15" strokeLinecap="round">{CURLS.map(([cx, cy, r, a, d], i) => <path key={i} d={spiral(cx, cy, r, 1.4, a, d)} />)}</g>
      {/* 귀(뿔 아래로 처짐) */}
      <path d="M-15.6 -33.4 Q-9.6 -33 -7.8 -28.4 Q-13.4 -27.4 -16.6 -31 Z" fill={t.face} stroke={t.line} strokeWidth="0.8" strokeLinejoin="round" />
      {/* 얼굴 — 길고 순한 옆얼굴 */}
      <path d="M-16.4 -39.6 Q-21.4 -41 -23.4 -36.6 Q-25 -32.4 -28 -29.4 Q-29.6 -26.6 -26.8 -25.4 Q-22.6 -24.4 -19 -27 Q-14.6 -30 -14.4 -35 Z" fill={t.face} stroke={t.line} strokeWidth="0.9" strokeLinejoin="round" />
      <g>
        <path d="M-22.6 -33.6 q1.5 -1.7 3.2 -.2" fill="none" stroke="#3A1C14" strokeWidth="1.15" strokeLinecap="round" />
        <path d="M-28 -28.4 q.9 .9 1.9 .2 M-26.6 -26.6 q1.6 .4 2.8 -.7" fill="none" stroke="#8A4B34" strokeWidth="0.8" strokeLinecap="round" />
        <circle cx="-20.2" cy="-30" r="1.9" fill="#F08A6A" opacity="0.55" />
      </g>
      {/* 뿔 */}
      <path d={HORN.fill} fill="#F0BE52" stroke="#8A5A12" strokeWidth="0.85" strokeLinejoin="round" />
      <path d={HORN.ribs} stroke="#B67C1E" strokeWidth="0.75" strokeLinecap="round" />
      {/* 이마 털 */}
      <g fill={t.wool} stroke={t.line} strokeWidth="0.9"><circle cx="-22" cy="-39.4" r="2.8" /><circle cx="-19.4" cy="-42" r="3.3" /><circle cx="-18.8" cy="-38.4" r="2.4" /></g>
      <g fill={t.wool}><circle cx="-22" cy="-39.4" r="2.5" /><circle cx="-19.4" cy="-42" r="3" /><circle cx="-18.8" cy="-38.4" r="2.1" /><circle cx="-20.2" cy="-40.2" r="2.4" /></g>
      <PlumFlower x={-9.6} y={-40.6} s={0.62} color={tone === "red" ? "#FFF4EC" : "#E4573D"} />
    </g>
  );
}

/** 매화 한 송이(반지름 약 5) */
export function PlumFlower({ x, y, s = 1, color = "#E4573D" }: { x: number; y: number; s?: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {[0, 1, 2, 3, 4].map((i) => { const a = -Math.PI / 2 + i * Math.PI * 0.4; return <circle key={i} cx={f(Math.cos(a) * 2.9)} cy={f(Math.sin(a) * 2.9)} r="2.35" fill={color} />; })}
      {[0, 1, 2, 3, 4].map((i) => { const a = -Math.PI / 2 + i * Math.PI * 0.4; return <path key={i} d={`M0 0L${f(Math.cos(a) * 2.6)} ${f(Math.sin(a) * 2.6)}`} stroke="#F6C445" strokeWidth="0.55" />; })}
      <circle r="1.1" fill="#F6C445" />
    </g>
  );
}

/** 오봉 — 위가 둥근 봉우리 하나를 청록 띠로 겹쳐 칠하고 금선을 넣음 */
export function Peak({ x, y, w, h, tones, gold }: { x: number; y: number; w: number; h: number; tones: readonly string[]; gold: string }) {
  const shape = (k: number, drop: number) => {
    const W = (w / 2) * k, top = y - h + drop;
    return `M${f(x - W)} ${y} C${f(x - W * 0.86)} ${f(y - (h - drop) * 0.42)} ${f(x - W * 0.62)} ${f(top + h * 0.2)} ${f(x - W * 0.34)} ${f(top + h * 0.05)} Q${f(x)} ${f(top - h * 0.05)} ${f(x + W * 0.36)} ${f(top + h * 0.07)} C${f(x + W * 0.66)} ${f(top + h * 0.24)} ${f(x + W * 0.84)} ${f(y - (h - drop) * 0.4)} ${f(x + W)} ${y} Z`;
  };
  return (
    <g>
      {tones.map((c, i) => <path key={i} d={shape(1 - i * 0.24, i * h * 0.17)} fill={c} stroke={gold} strokeWidth={i ? 0.7 : 1.1} strokeOpacity={i ? 0.55 : 0.9} />)}
    </g>
  );
}

/** 붉은 줄기 소나무(밑동 y=0) — 부채꼴 솔잎 덩어리 */
export function RedPine({ x, y, s = 1, flip = false, night = false }: { x: number; y: number; s?: number; flip?: boolean; night?: boolean }) {
  const leaf = night ? "#1E5A4C" : "#2B7A58", edge = night ? "#5E9C86" : "#8CC79C", trunk = night ? "#8E4530" : "#B4512F";
  const clump = (cx: number, cy: number, r: number, i: number) => (
    <g key={i} transform={`translate(${cx} ${cy})`}>
      <path d={`M${-r} 1.6 Q${-r * 1.08} ${-r * 0.5} ${-r * 0.48} ${-r * 0.52} Q0 ${-r * 1.02} ${r * 0.5} ${-r * 0.5} Q${r * 1.08} ${-r * 0.44} ${r} 1.6 Q0 4 ${-r} 1.6 Z`} fill={leaf} />
      <path d={[-0.72, -0.4, -0.1, 0.2, 0.5, 0.78].map((k) => `M${f(k * r * 0.5)} 1.6L${f(k * r)} ${f(-r * (0.62 - Math.abs(k) * 0.34))}`).join("")} stroke={edge} strokeWidth="0.7" strokeLinecap="round" opacity="0.8" />
    </g>
  );
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <path d="M-3 0 C-2.4 -12 5 -18 2 -31 C.6 -38 -5 -41 -4 -49 L-1.6 -49 C-2 -42 4.6 -39 5.6 -31 C7.6 -18 2 -12 3.4 0 Z" fill={trunk} />
      <path d="M2.6 -25 Q10 -28 14 -34 M1 -37 Q-7 -36 -13 -40" stroke={trunk} strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M-.4 -8 h2.4 M2 -15 h2.6 M3 -22 h2.4 M2.4 -29 h2.4" stroke="#6E2A17" strokeWidth="0.7" opacity="0.7" />
      {([[15, -34, 10], [-13, -40, 10], [5, -46, 9], [-4, -52, 11]] as const).map(([a, b, r], i) => clump(a, b, r, i))}
    </g>
  );
}

/** 매화 가지 — 오른쪽 위 모서리(x,y)에서 왼쪽 아래로 뻗음 */
export function PlumBranch({ x, y, s = 1, flip = false, color, wood }: { x: number; y: number; s?: number; flip?: boolean; color: string; wood: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <path d="M4 -4 C-6 6 -16 6 -24 14 C-30 20 -38 19 -46 26 M-14 7 C-16 14 -13 20 -17 27 M-27 17 C-34 12 -40 12 -47 8" fill="none" stroke={wood} strokeWidth="2.1" strokeLinecap="round" />
      <PlumFlower x={-8} y={6} s={1.05} color={color} /><PlumFlower x={-17} y={18} s={0.85} color={color} /><PlumFlower x={-28} y={15} s={1.1} color={color} /><PlumFlower x={-41} y={23} s={0.95} color={color} />
      {([[-17, 28], [-47, 27.4], [-47.6, 7.6], [-38, 11], [-20, 9]] as const).map(([a, b], i) => <circle key={i} cx={a} cy={b} r="1.7" fill={color} />)}
    </g>
  );
}

/** 물결 무늬(가로로 이어짐) — <defs> 안에 둠 */
export function WavePattern({ id, deep, line }: { id: string; deep: string; line: string }) {
  return (
    <pattern id={id} width="28" height="14" patternUnits="userSpaceOnUse" patternTransform="translate(0 2)">
      <rect width="28" height="14" fill={deep} />
      {([[0, 14], [28, 14], [14, 7], [0, 0], [28, 0], [14, 21]] as const).map(([cx, cy], i) => <g key={i} fill={deep} stroke={line} strokeWidth="0.9"><circle cx={cx} cy={cy} r="13" /><circle cx={cx} cy={cy} r="9.4" strokeOpacity="0.75" /><circle cx={cx} cy={cy} r="5.8" strokeOpacity="0.5" /></g>).slice(3, 5)}
      {([[14, 7], [0, 14], [28, 14]] as const).map(([cx, cy], i) => <g key={i} fill={deep} stroke={line} strokeWidth="0.9"><circle cx={cx} cy={cy} r="13" /><circle cx={cx} cy={cy} r="9.4" strokeOpacity="0.75" /><circle cx={cx} cy={cy} r="5.8" strokeOpacity="0.5" /></g>)}
      <g fill={deep} stroke={line} strokeWidth="0.9"><circle cx="14" cy="21" r="13" /><circle cx="14" cy="21" r="9.4" strokeOpacity="0.75" /></g>
    </pattern>
  );
}

/** 민화 구름(폭 약 74) — 말린 머리 셋에 꼬리 */
export function MinhwaCloud({ x, y, s = 1, flip = false, fill, line }: { x: number; y: number; s?: number; flip?: boolean; fill: string; line: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`} strokeLinecap="round" strokeLinejoin="round">
      <path d="M-36 6 C-26 7 -24 1 -17 1 C-17 -8 -5 -11 -1 -4 C3 -12 17 -10 17 0 C25 -3 31 3 27 8 C20 12 8 9 0 10 C-10 12 -24 10 -36 6 Z" fill={fill} stroke={line} strokeWidth="1" />
      <path d={spiral(-9, -1.6, 5.4, 1.2, 2.6, 1) + spiral(8.6, -1.4, 6, 1.25, 2.9, 1) + spiral(22, 4, 3.8, 1.1, 3.2, 1)} fill="none" stroke={line} strokeWidth="1" />
      <path d="M30 13 h12 M-20 15 h22" stroke={line} strokeWidth="1" fill="none" />
    </g>
  );
}
