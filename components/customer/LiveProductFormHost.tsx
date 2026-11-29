"use client";

// [2026-11-29 사장님] 방송 보며 주문 화면(관리자)에서 바로 상품 등록 창.
//   관리자 페이지와 같은 등록 폼(QuickProductFastForm)을 그대로 띄운다 — 저장 경로·검사 무변경.
//   data-ruru-admin-ui="v2": 관리자 색 그대로 / data-live-chat-input: 주문 화면 복사 방지가 입력칸을 막지 않게.
//   저장은 관리자 로그인이 필요하다(로그인 안 된 브라우저면 폼이 실패 안내).

import QuickProductFastForm from "@/components/admin-live/quick-product/QuickProductFastForm";

export default function LiveProductFormHost({ broadcastId, onClose }: { broadcastId: string; onClose: () => void }) {
  return (
    <div data-ruru-admin-ui="v2" data-live-chat-input="" style={{ position: "relative", zIndex: 95 }}>
      <QuickProductFastForm activeBroadcastId={broadcastId || null} initialProduct={null} initialDetailName="" onClose={onClose} />
    </div>
  );
}
