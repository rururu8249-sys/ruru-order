"use client";
// components/customer/YoutubeHandleField.tsx
// [2026-11-29 사장님 04:25] 유튜브 닉네임 입력 = 앞에 «@» 고정 표시 + 예시 채팅 그림.
//   - AtPrefixInput: 칸 맨 앞에 회색 @ 가 붙박이. 손님은 뒤에 핸들명만. 넘기는 값엔 @ 없음(stripLeadingAt).
//   - YoutubeChatHandleExample: 실제 유튜브 라이브 채팅처럼 2~3줄, 첫 줄 닉네임 자리만 노란 칸 + 「예시」.
//   표시 전용 — 저장·중복 확인·입금 매칭 로직 무접촉.
import type { CSSProperties, KeyboardEvent } from "react";
import { EXAMPLE_HANDLES, stripLeadingAt } from "@/lib/youtubeHandleInput";

type AtPrefixInputProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  /** 바깥 칸(테두리·높이·둥글기) */
  boxStyle?: CSSProperties;
  /** 글자 크기·굵기·색 */
  textStyle?: CSSProperties;
  invalid?: boolean;
};

export function AtPrefixInput({ id, value, onChange, placeholder = "본인 닉네임(핸들명)", autoFocus, onKeyDown, boxStyle, textStyle, invalid }: AtPrefixInputProps) {
  const shown = stripLeadingAt(value);
  return (
    <label
      htmlFor={id}
      style={{
        display: "flex",
        alignItems: "center",
        width: "100%",
        boxSizing: "border-box",
        height: 48,
        borderRadius: 24,
        border: invalid ? "2px solid #D30005" : "1px solid #CACACB",
        background: "#FFFFFF",
        padding: "0 16px",
        cursor: "text",
        ...boxStyle,
      }}
    >
      <span aria-hidden="true" style={{ flex: "0 0 auto", marginRight: 2, fontSize: 17, fontWeight: 700, color: "#9A9A9C", ...pick(textStyle) }}>@</span>
      <input
        id={id}
        value={shown}
        onChange={(e) => onChange(stripLeadingAt(e.target.value))}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-label="유튜브 닉네임(@핸들명)"
        style={{ flex: 1, minWidth: 0, height: "100%", border: "none", outline: "none", background: "transparent", padding: 0, fontSize: 17, fontWeight: 600, color: "#111111", ...textStyle }}
      />
    </label>
  );
}

function pick(s?: CSSProperties): CSSProperties {
  if (!s) return {};
  return { fontSize: s.fontSize };
}

const LINES: { handle: string; msg: string; color: string }[] = [
  { handle: EXAMPLE_HANDLES[0], msg: "블랙 M 저요!", color: "#E57373" },
  { handle: EXAMPLE_HANDLES[1], msg: "언니 2번 색 보여주세요", color: "#64B5F6" },
  { handle: EXAMPLE_HANDLES[2], msg: "입금했어요~", color: "#81C784" },
];

/** 유튜브 라이브 채팅 예시(지어낸 이름). 첫 줄 닉네임만 노란 칸 + 「예시」. */
export function YoutubeChatHandleExample({ compact = false }: { compact?: boolean }) {
  const lines = compact ? LINES.slice(0, 2) : LINES;
  return (
    <figure style={{ margin: 0 }} aria-label="유튜브 라이브 채팅 예시 그림">
      <div style={{ borderRadius: 16, background: "#0F0F0F", padding: "12px 12px 10px", position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#FFFFFF" }}>실시간 채팅</span>
          <span style={{ borderRadius: 6, background: "#D30005", padding: "2px 8px", fontSize: 13, fontWeight: 700, color: "#FFFFFF" }}>예시</span>
        </div>
        {lines.map((l, i) => (
          <div key={l.handle} style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "5px 0" }}>
            <span aria-hidden="true" style={{ flex: "0 0 auto", width: 24, height: 24, borderRadius: "50%", background: l.color, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "#FFFFFF" }}>{l.handle.slice(0, 1)}</span>
            <span style={{ minWidth: 0, fontSize: 14, lineHeight: "22px", wordBreak: "keep-all" }}>
              <span
                style={
                  i === 0
                    ? { display: "inline-block", border: "2px solid #FFD400", borderRadius: 6, padding: "0 4px", marginRight: 6, color: "#FFD400", fontWeight: 700, background: "rgba(255,212,0,0.12)" }
                    : { marginRight: 6, color: "#AAAAAA", fontWeight: 500 }
                }
              >
                @{l.handle}
              </span>
              <span style={{ color: "#FFFFFF" }}>{l.msg}</span>
            </span>
          </div>
        ))}
      </div>
      <figcaption style={{ marginTop: 8, fontSize: 13, lineHeight: 1.5, color: "#39393B", wordBreak: "keep-all" }}>
        <b style={{ color: "#111111" }}>노란 칸 자리</b>에 보이는 이름이 닉네임(@핸들명)이에요. 그림 속 이름은 <b style={{ color: "#D30005" }}>예시</b>예요 —
        방송 채팅에 보이는 <b style={{ color: "#111111" }}>본인 닉네임(@핸들명)</b>을 써 주세요.
      </figcaption>
    </figure>
  );
}
