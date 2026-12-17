"use client";
// [2026-12-16 사장님 「한눈에·중복 없이·안 까먹게」] 고객이슈 «처리»를 두 줄로 나눈다.
//   물건 = 회수 신청 → 도착 → 업체 반납 (반납할 업체 이름은 이 줄 안에만)
//   돈   = 카드취소 요청·확인 / 보낼 돈·계좌 + 바로 옆 「복사」 (교환이면 「교환」 줄에 교환품)
//   지금 눌러야 할 것은 «주황 버튼 하나»만. 끝난 단계 = 회색 ✓, 끝난 결과 = 초록, 나머지는 글자.
//   값은 lib/refundLedger issueProgressChips·lib/issueActions 그대로(표시 전용, 저장·돈 무접촉).
import type { MouseEvent, ReactNode } from "react";
import type { IssueChip } from "@/lib/refundLedger";
import { ISSUE_STEP_LABEL, type IssueStep } from "@/lib/issueActions";
import { StepBox } from "./IssueProgressChips";

const GOODS_STEPS = ["회수 신청", "도착", "업체 반납"];
const isGoodsText = (t: string) => GOODS_STEPS.some((k) => t.startsWith(k));
const isGoodsStep = (s: IssueStep | null) => s === "requested" || s === "received" || s === "vendor";

function Done({ text }: { text: string }) {
  return <span className="whitespace-nowrap rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-semibold text-ink-soft">✓ {text}</span>;
}

export default function IssueTracks({
  chips, nextStep, onStep, busy = false, vendor, transferText, onCopy, showMoney = true, labelClass = "w-8 shrink-0 text-ink-mute", rowClass = "flex min-w-0 items-start gap-1.5",
}: {
  chips: IssueChip[];
  nextStep: IssueStep | null;
  onStep?: (e: MouseEvent) => void;
  busy?: boolean;
  /** 업체에 반납해야 하는 건이면 이름(빈 글자 = 이름 안 적음) */
  vendor?: { needed: boolean; name: string; returned: boolean };
  transferText?: string;
  onCopy?: (e: MouseEvent) => void;
  /** 처리창처럼 돈 칸이 따로 있으면 false(돈 줄 안 그림) */
  showMoney?: boolean;
  labelClass?: string;
  rowClass?: string;
}) {
  const vName = vendor?.name?.trim() || "";
  const stepBtn = (step: IssueStep, extra = ""): ReactNode => (
    <button type="button" disabled={busy || !onStep} onClick={(e) => { e.stopPropagation(); onStep?.(e); }}
      title="누르면 오늘 날짜로 체크돼요(잘못 누르면 열기 › 「정보 수정」에서 날짜 고치기·지우기)"
      className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-warn-tx bg-warn-bg px-2.5 text-[12px] font-bold text-warn-tx hover:opacity-90 disabled:opacity-50">
      <StepBox />{ISSUE_STEP_LABEL[step]}{extra}
    </button>
  );

  // ── 물건 ──
  const goodsDone = chips.filter((c) => c.tone === "done" && isGoodsText(c.text)).map((c) => (c.text.startsWith("업체 반납") && vName ? `${c.text} · ${vName}` : c.text));
  const goodsNext = isGoodsStep(nextStep) ? nextStep : null;
  // 아직 도착 전인데 업체 반납도 해야 하는 건 → 줄 끝에 «다음에 할 일»로 미리 보여 준다(까먹지 않게)
  const vendorAhead = !!vendor?.needed && !vendor.returned && goodsNext !== "vendor" && !goodsDone.some((t) => t.startsWith("업체 반납"));
  const showGoods = goodsDone.length > 0 || !!goodsNext || vendorAhead;

  // ── 돈 / 교환 ──
  const cardDone = chips.filter((c) => c.tone === "done" && !isGoodsText(c.text)).map((c) => c.text);
  const cardNext = nextStep && !isGoodsStep(nextStep) ? nextStep : null;
  const money = chips.filter((c) => c.tone !== "done");
  // 교환만이면 「교환」 줄, 환불(+교환 같이)이면 「돈」 줄
  const isExchange = money.length > 0 && money.every((c) => c.text.startsWith("교환품") || c.text.startsWith("재발송"));
  const showMoneyRow = showMoney && (cardDone.length > 0 || !!cardNext || money.length > 0 || !!transferText);

  if (!showGoods && !showMoneyRow) return null;
  return (
    <>
      {showGoods ? (
        <div className={rowClass}>
          <span className={labelClass} aria-hidden>물건</span>
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            {goodsDone.map((t, i) => <Done key={i} text={t} />)}
            {goodsNext ? stepBtn(goodsNext, goodsNext === "vendor" && vName ? ` · ${vName}` : "") : null}
            {vendorAhead ? <span className="whitespace-nowrap text-[12px] font-semibold text-ink-mute">→ 업체 반납{vName ? ` · ${vName}` : ""}</span> : null}
          </span>
        </div>
      ) : null}
      {showMoneyRow ? (
        <div className={`${rowClass} ${showGoods ? "mt-1" : ""}`}>
          <span className={labelClass} aria-hidden>{isExchange ? "교환" : "돈"}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            {cardDone.map((t, i) => <Done key={i} text={t} />)}
            {cardNext ? stepBtn(cardNext) : null}
            {money.map((c, i) => {
              if (c.tone === "result") return <span key={i} className="whitespace-nowrap rounded-full bg-ok-bg px-2 py-0.5 text-[12px] font-semibold text-ok-tx">{c.text}</span>;
              const cut = c.text.indexOf(" · ");
              const head = cut > 0 ? c.text.slice(0, cut) : c.text;
              const tail = cut > 0 ? c.text.slice(cut + 3) : "";
              const needInput = /입력 전/.test(c.text);
              const quiet = /해결완료만 남음/.test(c.text);
              return (
                <span key={i} className={`min-w-0 text-[13px] [overflow-wrap:anywhere] ${quiet ? "text-ink-mute" : needInput ? "font-bold text-warn-tx" : "text-ink"}`}>
                  <b className="font-bold">{head}</b>{tail ? <span className="font-normal text-ink-soft"> · {tail}</span> : null}
                </span>
              );
            })}
            {transferText && onCopy ? (
              <button type="button" onClick={(e) => { e.stopPropagation(); onCopy(e); }} title={transferText}
                className="h-8 shrink-0 whitespace-nowrap rounded-lg border border-line bg-surface px-2 text-[12px] font-semibold text-ink hover:bg-surface-2">복사</button>
            ) : null}
          </span>
        </div>
      ) : null}
    </>
  );
}
