// [2026-12-13] 고객이슈 「처리」 칩 — 고객이슈 목록·주문상세·처리창이 같은 모양.
//   회색 ✓ = 한 단계 / 주황 = 아직 안 한 일 / 초록 = 끝. 값은 lib/refundLedger issueProgressChips(표시 전용).
//   between = 다음 단계 버튼 — 끝난 단계(회색) 바로 뒤, 남은 일(주황) 앞에 둔다(왼쪽부터 일 순서대로 읽히게).
import type { ReactNode } from "react";
import type { IssueChip } from "@/lib/refundLedger";

function Chip({ c }: { c: IssueChip }) {
  return (
    // [12-14] 긴 글(예전 한 줄 교환 메모)은 화면 밖으로 안 나가게 줄바꿈
    <span className={`${c.text.length > 28 ? "max-w-full rounded-lg [overflow-wrap:anywhere]" : "whitespace-nowrap rounded-full"} px-2 py-0.5 text-[12px] font-semibold ${c.tone === "done" ? "bg-surface-2 text-ink-soft" : c.tone === "next" ? "bg-warn-bg text-warn-tx" : "bg-ok-bg text-ok-tx"}`}>
      {c.tone === "done" ? "✓ " : ""}{c.text}
    </span>
  );
}

export default function IssueProgressChips({ chips, between, className = "" }: { chips: IssueChip[]; between?: ReactNode; className?: string }) {
  if (chips.length === 0 && !between) return null;
  const done = chips.filter((c) => c.tone === "done");
  const rest = chips.filter((c) => c.tone !== "done");
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`}>
      {done.map((c, i) => <Chip key={`d${i}`} c={c} />)}
      {between}
      {rest.map((c, i) => <Chip key={`r${i}`} c={c} />)}
    </span>
  );
}

/** [12-16] 다음 단계 버튼 앞 빈 네모 — «아직 안 함, 누르면 체크». 한 단계는 ✓ 회색 칩. */
export function StepBox({ light = false }: { light?: boolean }) {
  return <span aria-hidden className={`inline-block h-3.5 w-3.5 shrink-0 rounded-[3px] border-2 ${light ? "border-white" : "border-current"}`} />;
}
