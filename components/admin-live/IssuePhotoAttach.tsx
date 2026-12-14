"use client";
// [2026-12-14 사장님 「불량건·특이사항 사진 첨부 — 끌어다 놓기」] 고객이슈 사진 칸.
//   끌어다 놓기 · 눌러서 고르기 · 붙여넣기(Ctrl/⌘+V) — 폰은 누르면 사진첩/카메라.
//   브라우저에서 긴 변 1600px JPEG 로 줄여 올림(아이폰 HEIC 는 JPEG 로 바꿔서). 저장은 부모가(raw_payload.photos).
//   올리기는 기존 사진 업로드 주소(/api/admin-live/product-images/upload, 관리자 로그인 필요) kind=issue → issues/ 폴더.
import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { convertHeicToJpeg, isHeicLikeImage } from "./quick-product/compressProductImage";
import { ISSUE_PHOTO_MAX } from "@/lib/issueTaskPatch";

async function shrinkToJpeg(file: File): Promise<File> {
  if (isHeicLikeImage(file)) file = await convertHeicToJpeg(file);
  if (!file.type.startsWith("image/")) throw new Error("사진 파일만 올릴 수 있어요.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("사진을 읽지 못했어요."));
      el.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return file;
    const scale = Math.min(1, 1600 / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) return file;
    const base = (file.name || "issue").replace(/\.[^.]+$/, "") || "issue";
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function IssuePhotoAttach({ photos, onChange }: { photos: string[]; onChange: (next: string[]) => void }) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const latest = useRef(photos);
  latest.current = photos;

  const addFiles = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/") || isHeicLikeImage(f));
    if (imgs.length === 0) { setError("사진 파일만 올릴 수 있어요."); return; }
    const room = ISSUE_PHOTO_MAX - latest.current.length;
    if (room <= 0) { setError(`사진은 ${ISSUE_PHOTO_MAX}장까지예요.`); return; }
    setError("");
    const take = imgs.slice(0, room);
    if (imgs.length > room) setError(`사진은 ${ISSUE_PHOTO_MAX}장까지라 ${imgs.length - room}장은 뺐어요.`);
    setBusy((n) => n + take.length);
    for (const f of take) {
      try {
        const small = await shrinkToJpeg(f);
        const fd = new FormData();
        fd.append("file", small);
        fd.append("kind", "issue");
        const res = await fetch("/api/admin-live/product-images/upload", { method: "POST", body: fd });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok || !json?.url) throw new Error(String(json?.message || "사진 올리기 실패"));
        const next = [...latest.current, String(json.url)];
        latest.current = next;
        onChange(next);
      } catch (e) {
        setError(e instanceof Error ? e.message : "사진 올리기 실패 — 다시 시도해 주세요.");
      } finally {
        setBusy((n) => n - 1);
      }
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDrag(false);
    void addFiles(Array.from(e.dataTransfer.files || []));
  };
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const files = Array.from(e.clipboardData.files || []);
    if (files.length === 0) return;
    e.preventDefault();
    void addFiles(files);
  };

  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[13px] font-semibold text-ink-mute">사진 (선택) · {photos.length}/{ISSUE_PHOTO_MAX}</div>
      <div
        role="button"
        tabIndex={0}
        aria-label="사진 첨부 — 끌어다 놓거나 눌러서 고르기"
        onClick={() => fileRef.current?.click()}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileRef.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        onPaste={onPaste}
        className={`flex min-h-[64px] cursor-pointer flex-wrap items-center gap-2 rounded-xl border-[1.5px] border-dashed p-2 outline-none focus-visible:ring-2 focus-visible:ring-ink ${drag ? "border-ink bg-surface-2" : "border-line bg-surface"}`}
      >
        {photos.map((url, i) => (
          <span key={url} className="relative h-16 w-16 shrink-0">
            <button type="button" onClick={(e) => { e.stopPropagation(); setZoom(url); }} className="h-16 w-16 overflow-hidden rounded-lg border border-line bg-surface-2" aria-label={`사진 ${i + 1} 크게 보기`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="h-full w-full object-cover" />
            </button>
            <button type="button" onClick={(e) => { e.stopPropagation(); onChange(photos.filter((p) => p !== url)); }} aria-label={`사진 ${i + 1} 빼기`} className="absolute -top-2 -right-2 flex h-7 w-7 items-center justify-center rounded-full bg-ink text-[14px] font-bold text-white">×</button>
          </span>
        ))}
        {busy > 0 ? <span className="flex h-16 w-16 items-center justify-center rounded-lg bg-surface-2 text-[12px] font-semibold text-ink-mute">올리는 중</span> : null}
        <span className="min-w-0 flex-1 px-1 text-[13px] leading-5 text-ink-mute">
          {photos.length === 0 ? "사진을 여기로 끌어다 놓거나 눌러서 고르세요 · 복사한 사진은 붙여넣기" : "더 넣으려면 끌어다 놓거나 누르기"}
        </span>
      </div>
      {error ? <div className="mt-1 text-[13px] font-semibold text-danger-tx">{error}</div> : null}
      <input ref={fileRef} type="file" accept="image/*,.heic,.heif" multiple className="hidden" onChange={(e) => { const fs = Array.from(e.target.files || []); e.target.value = ""; void addFiles(fs); }} />
      {zoom ? (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="첨부 사진" className="max-h-full max-w-full rounded-lg object-contain" />
          <button type="button" onClick={() => setZoom(null)} aria-label="닫기" className="absolute top-4 right-4 h-11 w-11 rounded-full bg-white text-[22px] font-bold text-ink">×</button>
        </div>
      ) : null}
    </div>
  );
}

/** 읽기 화면·목록용 — 작은 사진 줄(누르면 크게). 사진 없으면 아무것도 안 그림. */
export function IssuePhotoStrip({ photos, size = 56, max = 10 }: { photos: string[]; size?: number; max?: number }) {
  const [zoom, setZoom] = useState<number | null>(null);
  if (photos.length === 0) return null;
  const shown = photos.slice(0, max);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((url, i) => (
          <button key={url} type="button" onClick={(e) => { e.stopPropagation(); setZoom(i); }} style={{ width: size, height: size }} className="relative overflow-hidden rounded-lg border border-line bg-surface-2" aria-label={`첨부 사진 ${i + 1} 크게 보기`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
            {i === shown.length - 1 && photos.length > shown.length ? <span className="absolute inset-0 flex items-center justify-center bg-[var(--color-ink)]/60 text-[12px] font-black text-white">+{photos.length - shown.length}</span> : null}
          </button>
        ))}
      </div>
      {zoom !== null ? (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4" onClick={(e) => { e.stopPropagation(); setZoom(null); }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[zoom]} alt="첨부 사진" className="max-h-full max-w-full rounded-lg object-contain" />
          {photos.length > 1 ? (
            <>
              <button type="button" onClick={(e) => { e.stopPropagation(); setZoom((zoom - 1 + photos.length) % photos.length); }} aria-label="이전 사진" className="absolute top-1/2 left-3 h-11 w-11 -translate-y-1/2 rounded-full bg-white text-[20px] font-bold text-ink">‹</button>
              <button type="button" onClick={(e) => { e.stopPropagation(); setZoom((zoom + 1) % photos.length); }} aria-label="다음 사진" className="absolute top-1/2 right-3 h-11 w-11 -translate-y-1/2 rounded-full bg-white text-[20px] font-bold text-ink">›</button>
              <span className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-white px-3 py-1 text-[13px] font-bold text-ink">{zoom + 1} / {photos.length}</span>
            </>
          ) : null}
          <button type="button" onClick={(e) => { e.stopPropagation(); setZoom(null); }} aria-label="닫기" className="absolute top-4 right-4 h-11 w-11 rounded-full bg-white text-[22px] font-bold text-ink">×</button>
        </div>
      ) : null}
    </>
  );
}
