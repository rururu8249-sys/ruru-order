// components/customer/PurchaseCheckpointBox.tsx
// [2027-01-01] 옵션 창 상세설명 밑 «구매 전 꼭 확인해 주세요» — 표시 전용(관리자 설정 › 주문서 표시에서 켜고 끔·문구 고침).
//   DESIGN.md: 흰·회색·검정, 13px 이상, 그림자 없음. 중요한 문장만 연한 주황 바탕(#FFF4E0)으로 형광펜처럼.
import { shouldShowPurchaseCheckpoint, type PurchaseCheckpoint } from "@/lib/purchaseCheckpoint";

function CheckIcon() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 18 18" fill="none" style={{ flexShrink: 0, marginTop: 2 }}>
      <rect x="1" y="1" width="16" height="16" rx="3" stroke="#111111" strokeWidth="1.6" />
      <path d="M5 9.2l2.6 2.6L13 6.4" stroke="#111111" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function PurchaseCheckpointBox({ value }: { value: PurchaseCheckpoint | null | undefined }) {
  if (!shouldShowPurchaseCheckpoint(value)) return null;
  const v = value as PurchaseCheckpoint;
  return (
    <section aria-label={v.title} data-purchase-checkpoint style={{ marginTop: 16, background: "#F5F5F5", borderRadius: 12, padding: "16px 14px" }}>
      <div style={{ textAlign: "center", marginBottom: 14 }}>
        <span style={{ display: "inline-block", background: "#111111", color: "#FFFFFF", borderRadius: 999, padding: "7px 16px", fontSize: 15, fontWeight: 700, letterSpacing: "-0.02em" }}>
          {v.title}
        </span>
      </div>
      <div style={{ display: "grid", gap: 14 }}>
        {v.items.map((it, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
            <CheckIcon />
            <div style={{ minWidth: 0 }}>
              {it.title ? <div style={{ fontSize: 15, fontWeight: 700, color: "#111111", lineHeight: 1.4 }}>{it.title}</div> : null}
              {it.body ? <div style={{ marginTop: 4, fontSize: 14, color: "#4B4B4B", lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "keep-all" }}>{it.body}</div> : null}
              {it.strong ? (
                <div style={{ marginTop: 4, fontSize: 14, lineHeight: 1.6, wordBreak: "keep-all" }}>
                  <span style={{ background: "#FFF4E0", color: "#111111", fontWeight: 700, padding: "1px 2px", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>{it.strong}</span>
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
