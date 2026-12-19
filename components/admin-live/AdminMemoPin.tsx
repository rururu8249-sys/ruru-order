"use client";

// [2026-12-03] 주문서 줄 닉네임 옆 「메모」 배지 — PC 표는 누르면 아래에 내용, 폰 카드는 배지만(카드 누르면 주문상세에 메모가 보임).
import { useState } from "react";
import { isSupplierMemo, supplierMemoText, type AdminMemo } from "@/lib/adminMemo";

export default function AdminMemoPin({ memos: all, expand = true }: { memos: AdminMemo[]; expand?: boolean }) {
  const [open, setOpen] = useState(false);
  // [2026-12-19] 발주 기록(「[발주]」 주문 메모)은 초록 배지로 따로 — 노란 메모 수에 안 셈
  const supplier = all.filter(isSupplierMemo);
  const memos = all.filter((m) => !isSupplierMemo(m));
  const sup = supplier.length ? <span title={supplier.map(supplierMemoText).join(" / ")} className="ml-1 inline-flex h-5 shrink-0 items-center rounded-lg bg-ok-bg px-1.5 align-middle text-[11px] font-semibold text-ok-tx max-sm:h-6">{supplierMemoText(supplier[supplier.length - 1])}</span> : null;
  if (!memos.length) return sup;
  if (!expand) return <>{sup}<span className="inline-flex h-6 shrink-0 items-center rounded-lg bg-warn-bg px-1.5 text-[11px] font-semibold text-warn-tx">메모{memos.length > 1 ? ` ${memos.length}` : ""}</span></>;
  return (
    <>
      {sup}
      <button type="button" aria-expanded={open} aria-label={`메모 ${memos.length}개 ${open ? "닫기" : "보기"}`}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="ml-1 inline-flex h-5 shrink-0 items-center rounded-lg bg-warn-bg px-1.5 align-middle text-[11px] font-semibold text-warn-tx max-sm:h-7">
        메모{memos.length > 1 ? ` ${memos.length}` : ""}
      </button>
      {open ? (
        <span onClick={(e) => e.stopPropagation()} className="mt-1 block w-full whitespace-pre-wrap break-words rounded-lg bg-warn-bg px-2 py-1 text-left text-[12px] font-normal leading-4 text-warn-tx">
          {memos.map((m) => (m.scope === "order" ? "이 주문: " : "") + m.body).join("\n")}
        </span>
      ) : null}
    </>
  );
}
