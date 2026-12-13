"use client";
// components/customer/SubscribeAskBlock.tsx
// [2026-12-08 사장님 「캡처 올리기를 어려워하는 손님이 너무 많다 — 제출 단계에서 구독했어요/안 했어요로」]
//   주문서 제출 창 맨 위 질문 하나. 버튼 안에 «배송비가 얼마가 되는지»를 같이 적어서 글을 안 읽어도 고를 수 있게.
//   고르기 전엔 제출 버튼이 막힌다(page.tsx). 「구독했어요」 = 본인 응답 저장(서버) → 배송비는 주문 제출 서버가 다시 계산.
//   「유튜브에서 구독하기」는 인앱 브라우저가 아니라 유튜브 앱(나야루루 채널)으로 연다.
import {
  YOUTUBE_CHANNEL_APP_LINK,
  YOUTUBE_CHANNEL_WEB_URL,
  detectYoutubeDevice,
  isKakaoInAppBrowser,
  kakaoOpenExternalUrl,
  youtubeChannelUrlFor,
} from "@/lib/youtubeChannelLink";

type Props = {
  /** 구독 채널 이름(설정 첫 번째, 예: 나야루루) — 제목은 「나야루루(루루동이) 유튜브 채널 구독하셨어요?」 */
  channelLabel: string;
  /** 「구독했어요」면 이번 주문서에서 빠지는 금액(배송비 + 앞 주문서 배송비) */
  saveAmount: number;
  /** 지금 배송비(안 했어요일 때 그대로 내는 금액) */
  shippingFee: number;
  /** 빠지는 금액 중 앞 주문서 배송비(돌려받기) */
  creditAmount: number;
  /** 「구독했어요」면 남는 배송비(제주·도서산간 추가금을 안 빼 주는 설정일 때만 0원보다 큼) */
  yesShippingFee?: number;
  /** [2026-12-13] 제주·도서산간 추가 배송비에서 더 깎아 주는 금액(0이면 없음) */
  remoteDiscount?: number;
  answer: "yes" | "no" | null;
  saving: boolean;
  error: string;
  highlight: boolean;
  onYes: () => void;
  onNo: () => void;
};

const won = (n: number) => `${Math.max(0, Math.round(n)).toLocaleString()}원`;

export function openOurYoutubeChannelInApp(): void {
  if (typeof window === "undefined") return;
  const ua = navigator.userAgent || "";
  const device = detectYoutubeDevice(ua, navigator.maxTouchPoints || 0);
  if (device === "pc") {
    window.open(YOUTUBE_CHANNEL_WEB_URL, "_blank", "noopener");
    return;
  }
  // 카톡 안 브라우저는 앱을 직접 못 연다 → 카카오 공식 «밖으로 보내기»로 유튜브 주소를 폰에 넘기면 유튜브 앱이 연다(/youtube 와 같은 방법)
  if (isKakaoInAppBrowser(ua)) {
    window.location.href = kakaoOpenExternalUrl(YOUTUBE_CHANNEL_APP_LINK);
    return;
  }
  window.location.href = youtubeChannelUrlFor(device); // 안드로이드: 앱 없으면 웹 / 아이폰: youtube://
  if (device === "ios") {
    window.setTimeout(() => {
      if (document.visibilityState === "visible") window.location.href = YOUTUBE_CHANNEL_WEB_URL;
    }, 1500);
  }
}

function Choice({ selected, title, sub, onClick, disabled }: { selected: boolean; title: string; sub: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      style={{
        width: "100%",
        minHeight: "60px",
        padding: "10px 16px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        borderRadius: "12px",
        border: selected ? "2px solid #111111" : "1px solid #CACACB",
        background: selected ? "#111111" : "#FFFFFF",
        color: selected ? "#FFFFFF" : "#111111",
        cursor: disabled ? "default" : "pointer",
        fontFamily: "inherit",
        textAlign: "left",
        wordBreak: "keep-all",
      }}
    >
      <span style={{ fontSize: "17px", fontWeight: 700 }}>{title}</span>
      <span style={{ fontSize: "15px", fontWeight: 600, color: selected ? "#FFFFFF" : "#39393B", textAlign: "right" }}>{sub}</span>
    </button>
  );
}

export default function SubscribeAskBlock({ channelLabel, saveAmount, shippingFee, creditAmount, yesShippingFee = 0, remoteDiscount = 0, answer, saving, error, highlight, onYes, onNo }: Props) {
  const yesSub = saving
    ? "확인 중…"
    : creditAmount > 0 && saveAmount > creditAmount
      ? `${won(saveAmount)} 빠져요`
      : creditAmount > 0
        ? `${won(creditAmount)} 돌려받기`
        : yesShippingFee > 0 && remoteDiscount > 0
          ? `배송비 ${won(yesShippingFee)}만 (제주·도서산간 특별 할인)`
          : yesShippingFee > 0
          ? `배송비 ${won(yesShippingFee)} (제주·도서산간 추가분만)`
          : `배송비 ${won(yesShippingFee)}`;
  const noSub = shippingFee > 0 ? `배송비 ${won(shippingFee)}` : "배송비 그대로";
  return (
    <section
      data-subscribe-ask="true"
      aria-label="유튜브 구독 여부"
      style={{
        border: highlight ? "2px solid #D30005" : "1px solid #E5E5E5",
        borderRadius: "12px",
        padding: "16px",
        background: "#FFFFFF",
      }}
    >
      <div style={{ fontSize: "18px", fontWeight: 700, color: "#111111", lineHeight: 1.4, wordBreak: "keep-all" }}>
        {channelLabel}{channelLabel.includes("루루동이") ? "" : "(루루동이)"} 유튜브 채널 구독하셨어요?
      </div>
      <div style={{ marginTop: "4px", fontSize: "15px", fontWeight: 500, color: "#39393B", lineHeight: 1.5, wordBreak: "keep-all" }}>
        {yesShippingFee > 0 && remoteDiscount > 0 && saveAmount - creditAmount - remoteDiscount > 0
          ? `구독하면 기본 배송비 ${won(saveAmount - creditAmount - remoteDiscount)} 무료 + 제주·도서산간 추가 배송비 ${won(remoteDiscount)} 할인 → 배송비 ${won(yesShippingFee)}만 내요`
          : yesShippingFee > 0 && saveAmount - creditAmount > 0
          ? `구독하면 기본 배송비 ${won(saveAmount - creditAmount)} 빠져요. 제주·도서산간은 추가 배송비 ${won(yesShippingFee)}만 내요`
          : "구독하면 배송비 0원!"}
      </div>
      <div style={{ marginTop: "12px", display: "grid", gap: "8px" }}>
        <Choice selected={answer === "yes"} title="구독했어요" sub={yesSub} onClick={onYes} disabled={saving} />
        <Choice selected={answer === "no"} title="안 했어요" sub={noSub} onClick={onNo} disabled={saving} />
      </div>
      {error ? (
        <div role="alert" style={{ marginTop: "8px", fontSize: "14px", fontWeight: 600, color: "#D30005", lineHeight: 1.5 }}>{error}</div>
      ) : highlight ? (
        <div role="alert" style={{ marginTop: "8px", fontSize: "14px", fontWeight: 600, color: "#D30005", lineHeight: 1.5 }}>둘 중 하나 눌러 주세요</div>
      ) : null}
      <button
        type="button"
        onClick={openOurYoutubeChannelInApp}
        style={{ marginTop: "10px", minHeight: "44px", padding: "0 4px", border: "none", background: "transparent", color: "#111111", fontSize: "15px", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: "3px", cursor: "pointer", fontFamily: "inherit" }}
      >
        지금 구독하러 가기 ›
      </button>
    </section>
  );
}
