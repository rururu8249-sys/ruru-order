// [2026-12-13] 고객이슈 「처리」 칩 — 고객이슈 목록·주문상세·처리창이 같은 모양.
//   회색 ✓ = 한 단계 / 주황 = 아직 안 한 일 / 초록 = 끝. 값은 lib/refundLedger issueProgressChips(표시 전용).
import type { IssueChip } from "@/lib/refundLedger";

export default function IssueProgressChips({ chips, className = "" }: { chips: IssueChip[]; className?: string }) {
  if (chips.length === 0) return null;
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`}>
      {chips.map((c, i) => (
        <span key={i} className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-[12px] font-semibold ${c.tone === "done" ? "bg-surface-2 text-ink-soft" : c.tone === "next" ? "bg-warn-bg text-warn-tx" : "bg-ok-bg text-ok-tx"}`}>
          {c.tone === "done" ? "✓ " : ""}{c.text}
        </span>
      ))}
    </span>
  );
}
