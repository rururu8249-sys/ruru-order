"use client";
// [2026-12-19 사장님 「정말 심플하고 사용하기 쉽게」] 고객이슈 할 일 = 체크칸 한 줄.
//   빈 칸 = 아직 안 함(누르면 체크), 초록 칸 = 끝(날짜). 다 체크되면 저절로 완료(lib/issueChecklist).
//   금액·계좌가 아직 없으면 그 칸 대신 주황 글자 → 누르면 처리창(입력하러).
import type { MouseEvent } from "react";
import type { CheckItem, CheckKey } from "@/lib/issueChecklist";

export default function IssueChecklist({
  items, busy = false, onCheck, onBlocked, transferText, onCopy, accountText,
}: {
  items: CheckItem[];
  busy?: boolean;
  onCheck: (key: CheckKey) => void;
  onBlocked?: () => void;
  transferText?: string;
  onCopy?: (e: MouseEvent) => void;
  /** 돈 보내기 전이면 보낼 계좌(은행 계좌 예금주) — 칸 옆에 회색으로 */
  accountText?: string;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {items.map((it) => {
        if (it.blocked) {
          return (
            <button key={it.key} type="button" disabled={busy}
              onClick={(e) => { e.stopPropagation(); onBlocked?.(); }}
              title="눌러서 금액·계좌 넣기"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-dashed border-warn-tx px-2.5 text-[13px] font-bold text-warn-tx hover:bg-warn-bg disabled:opacity-50">
              {it.blocked} ›
            </button>
          );
        }
        return (
          <button key={it.key} type="button" disabled={busy} aria-pressed={it.done}
            onClick={(e) => { e.stopPropagation(); onCheck(it.key); }}
            title={it.done ? "체크됨 — 잘못 눌렀으면 다시 눌러 지우기" : "누르면 오늘 날짜로 체크"}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-[13px] font-semibold disabled:opacity-50 ${it.done ? "border-ok-tx/40 bg-ok-bg text-ok-tx" : "border-line bg-surface text-ink hover:border-ink"}`}>
            <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-2 text-[12px] leading-none ${it.done ? "border-ok-tx bg-ok-tx text-white" : "border-ink-mute"}`}>{it.done ? "✓" : ""}</span>
            {it.label}{it.done && it.date ? <span className="font-normal opacity-80">{it.date}</span> : null}
          </button>
        );
      })}
      {accountText ? <span className="min-w-0 text-[13px] text-ink-soft [overflow-wrap:anywhere]">{accountText}</span> : null}
      {transferText && onCopy ? (
        <button type="button" onClick={(e) => { e.stopPropagation(); onCopy(e); }} title={transferText}
          className="h-9 shrink-0 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink-soft hover:bg-surface-2">계좌 복사</button>
      ) : null}
    </div>
  );
}
