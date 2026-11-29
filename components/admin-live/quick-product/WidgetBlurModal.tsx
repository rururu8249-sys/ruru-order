"use client";
// [2026-11-29 사장님] 방송 화면 캡처(1:1)를 상품 사진으로 올릴 때 상품 위젯 자리만 흐리게.
//   자동으로 찾지 않는다(잘못 흐릴 수 있음) — 네모를 사장님이 맞추고, 그 자리는 이 브라우저가 기억(화면 편의값).
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";

type Rect = { x: number; y: number; w: number; h: number }; // 그림 안 비율 0~1
const KEY = "ruru_widget_blur_rect_v1";
const DEFAULT_RECT: Rect = { x: 0.6, y: 0.05, w: 0.36, h: 0.36 };
const MIN = 0.06;

function clampRect(r: Rect): Rect {
  const w = Math.min(1, Math.max(MIN, r.w));
  const h = Math.min(1, Math.max(MIN, r.h));
  return { w, h, x: Math.min(1 - w, Math.max(0, r.x)), y: Math.min(1 - h, Math.max(0, r.y)) };
}

function readRect(): Rect {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || "null");
    if (v && [v.x, v.y, v.w, v.h].every((n: unknown) => typeof n === "number" && Number.isFinite(n))) return clampRect(v);
  } catch {}
  return DEFAULT_RECT;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("사진을 열 수 없어요")); };
    img.src = url;
  });
}

// 그 자리를 아주 작게 줄였다가 다시 키워서 흐리게(모든 브라우저에서 됨 — canvas filter 는 사파리 일부에서 안 됨).
async function blurFile(file: File, r: Rect): Promise<File> {
  const img = await loadImage(file);
  const W = img.naturalWidth, H = img.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0);
  const rx = Math.round(r.x * W), ry = Math.round(r.y * H);
  const rw = Math.max(1, Math.round(r.w * W)), rh = Math.max(1, Math.round(r.h * H));
  const sw = Math.max(1, Math.round(rw / 24)), sh = Math.max(1, Math.round(rh / 24));
  const small = document.createElement("canvas");
  small.width = sw; small.height = sh;
  const sctx = small.getContext("2d");
  if (!sctx) return file;
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(canvas, rx, ry, rw, rh, 0, 0, sw, sh);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, sw, sh, rx, ry, rw, rh);
  const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.92));
  if (!blob) return file;
  const name = (file.name || "capture").replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg" });
}

export default function WidgetBlurModal({
  files,
  onCancel,
  onConfirm,
}: {
  files: File[];
  onCancel: () => void;
  onConfirm: (blurred: File[]) => void;
}) {
  const [src, setSrc] = useState("");
  const [rect, setRect] = useState<Rect>(DEFAULT_RECT);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ kind: "move" | "size"; sx: number; sy: number; start: Rect } | null>(null);

  useEffect(() => {
    setRect(readRect());
    const url = URL.createObjectURL(files[0]);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [files]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const begin = (kind: "move" | "size") => (e: ReactPointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { kind, sx: e.clientX, sy: e.clientY, start: rect };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current, box = boxRef.current;
    if (!d || !box) return;
    const b = box.getBoundingClientRect();
    const dx = (e.clientX - d.sx) / b.width, dy = (e.clientY - d.sy) / b.height;
    setRect(clampRect(d.kind === "move"
      ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy }
      : { ...d.start, w: d.start.w + dx, h: d.start.h + dy }));
  };
  const end = () => { drag.current = null; };

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      try { window.localStorage.setItem(KEY, JSON.stringify(rect)); } catch {}
      const out: File[] = [];
      for (const f of files) out.push(await blurFile(f, rect));
      onConfirm(out);
    } catch {
      setBusy(false);
    }
  };

  const pct = (n: number) => `${n * 100}%`;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
      <div style={{ background: "#fff", borderRadius: "12px", padding: "16px", width: "min(520px, 100%)", maxHeight: "92vh", overflow: "auto", boxShadow: "0 12px 40px rgba(0,0,0,0.25)" }}>
        <div style={{ fontSize: "18px", fontWeight: 700, color: "#111" }}>위젯 자리 흐리게</div>
        <div style={{ fontSize: "13px", color: "#707072", marginTop: "4px" }}>
          네모를 끌어서 옮기고, 오른쪽 아래 동그라미로 크기를 맞추세요. 맞춘 자리는 다음에도 그대로 나와요.
          {files.length > 1 ? ` 사진 ${files.length}장에 같은 자리로 적용돼요.` : ""}
        </div>
        <div ref={boxRef} style={{ position: "relative", marginTop: "12px", width: "100%", userSelect: "none", touchAction: "none", background: "#F5F5F5", borderRadius: "8px", overflow: "hidden" }}>
          {src ? <img src={src} alt="" draggable={false} style={{ display: "block", width: "100%", height: "auto", pointerEvents: "none" }} /> : <div style={{ aspectRatio: "1 / 1" }} />}
          <div
            onPointerDown={begin("move")}
            style={{ position: "absolute", left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h), border: "2px solid #FFD400", background: "rgba(255,255,255,0.12)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", cursor: "move", boxSizing: "border-box" }}
          >
            <div
              onPointerDown={begin("size")}
              aria-label="크기 바꾸기"
              style={{ position: "absolute", right: "-12px", bottom: "-12px", width: "24px", height: "24px", borderRadius: "50%", background: "#FFD400", border: "2px solid #111", cursor: "nwse-resize" }}
            />
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "16px" }}>
          <button type="button" onClick={onCancel} disabled={busy} style={{ height: "40px", padding: "0 16px", borderRadius: "8px", border: "1px solid #E5E5E5", background: "#fff", color: "#111", fontSize: "14px", fontWeight: 600, cursor: "pointer" }}>취소</button>
          <button type="button" onClick={() => void confirm()} disabled={busy || !src} style={{ height: "40px", padding: "0 16px", borderRadius: "8px", border: "none", background: "#111", color: "#fff", fontSize: "14px", fontWeight: 700, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
            {busy ? "흐리게 하는 중…" : "흐리게 해서 올리기"}
          </button>
        </div>
      </div>
    </div>
  );
}
