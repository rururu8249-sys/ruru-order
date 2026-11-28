"use client";

// [2026-11-29 사장님 04:51·04:52] 처음 가입한 손님은 카카오에서 불러온 이름·연락처·배송지를
//   한 번 직접 확인해야 쇼핑으로 들어간다(닫기 없음). 「맞아요」 = 확인만(저장은 로그인 때 이미 됨),
//   「수정할게요」 = 기존 내정보 창을 연다(저장도 기존 경로). 표시·이동만 — 주문·돈 무접촉.

type Props = {
  customerName: string;
  customerPhone: string;
  zipcode: string;
  address: string;
  detailAddress: string;
  onConfirm: () => void;
  onEdit: () => void;
};

function Row({ label, value, warn }: { label: string; value: string; warn?: string }) {
  return (
    <div style={{ padding: "14px 0", borderBottom: "1px solid #E5E5E5" }}>
      <p style={{ margin: 0, fontSize: "13px", color: "#707072" }}>{label}</p>
      <p style={{ margin: "4px 0 0", fontSize: "17px", fontWeight: 600, color: value ? "#111111" : "#B0B0B2", lineHeight: 1.45, wordBreak: "keep-all" }}>
        {value || "비어 있어요"}
      </p>
      {warn ? <p style={{ margin: "4px 0 0", fontSize: "14px", fontWeight: 600, color: "#D30005" }}>{warn}</p> : null}
    </div>
  );
}

export default function FirstInfoConfirmOverlay({ customerName, customerPhone, zipcode, address, detailAddress, onConfirm, onEdit }: Props) {
  const fullAddress = [zipcode ? `(${zipcode})` : "", address].filter(Boolean).join(" ");
  const missing = !customerName.trim() || !customerPhone.trim() || !address.trim();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-info-confirm-title"
      style={{ position: "fixed", inset: 0, zIndex: 90, background: "#FFFFFF", display: "flex", flexDirection: "column", color: "#111111" }}
    >
      <div style={{ flex: 1, overflowY: "auto", padding: "28px 20px 16px", maxWidth: "480px", width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
        <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>🏠 루루동이 집구석 LIVE</p>
        <h1 id="first-info-confirm-title" style={{ margin: "18px 0 0", fontSize: "24px", fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.02em", wordBreak: "keep-all" }}>
          배송 정보가 맞는지 확인해 주세요
        </h1>
        <p style={{ margin: "8px 0 0", fontSize: "16px", lineHeight: 1.5, color: "#39393B", wordBreak: "keep-all" }}>
          카카오톡에서 불러온 정보예요. 이 주소로 상품이 배송돼요.
        </p>
        <div style={{ marginTop: "12px" }}>
          <Row label="받는 분 이름" value={customerName} />
          <Row label="연락처" value={customerPhone} />
          <Row label="주소" value={fullAddress} />
          <Row label="상세주소(동·호수)" value={detailAddress} warn={detailAddress.trim() ? undefined : "동·호수가 있으면 꼭 적어 주세요"} />
        </div>
      </div>
      <div style={{ flex: "none", borderTop: "1px solid #E5E5E5", padding: "12px 20px calc(16px + env(safe-area-inset-bottom))", maxWidth: "480px", width: "100%", margin: "0 auto", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "8px" }}>
        {missing ? (
          <p style={{ margin: 0, fontSize: "14px", fontWeight: 600, color: "#D30005", textAlign: "center" }}>비어 있는 칸을 먼저 채워 주세요</p>
        ) : null}
        <button
          type="button"
          onClick={onConfirm}
          disabled={missing}
          style={{ height: "52px", border: "none", borderRadius: "9999px", background: missing ? "#E5E5E5" : "#111111", color: missing ? "#707072" : "#FFFFFF", fontSize: "16px", fontWeight: 700, cursor: missing ? "default" : "pointer" }}
        >
          맞아요, 다음
        </button>
        <button
          type="button"
          onClick={onEdit}
          style={{ height: "52px", border: "1.5px solid #111111", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "16px", fontWeight: 700, cursor: "pointer" }}
        >
          수정할게요
        </button>
      </div>
    </div>
  );
}
