// components/customer/CustomerOrderLookupBottomSheet.tsx
// 목적: 주문서 화면 안에서 사용하는 고객 주문조회 바텀시트 (order_group_id 단위 그룹 표시 + 무한 스크롤)
// 주의: UI 전용. DB, API, 주문저장, 입금매칭, 정산, 배송 로직 없음. (시안 딥로즈 #7B2D43 인라인)

import { useEffect, useRef, type CSSProperties } from "react";
import type { OrderBankAccountSnapshot } from "@/lib/orderBankAccount";
// [2026-09-20] 바텀시트 «한 벌» 틀(높이·헤더·✕·닫기 5종). 조회·필터·무한스크롤 로직은 그대로.
import CustomerBottomSheet from "@/components/customer/CustomerBottomSheet";
import { useCustomerStageRestyle } from "@/lib/useCustomerUiStage";

import type { CustomerOrderFilter } from "@/lib/customerOrderStatusView";
import { onBandLinkClick } from "@/lib/bandAppLink";

// [㊲] /myorder 와 같은 이름: 전체·입금대기·입금확인·출고완료·주문취소
export type CustomerOrderLookupFilter = "전체" | CustomerOrderFilter;

const BAND_TRACKING_URL = "https://band.us/@ruru8249";

export type CustomerOrderLookupGroupProduct = {
  name: string;
  optionText?: string;
  quantityText?: string;
  amountText?: string;
};

export type CustomerOrderLookupGroup = {
  id: string | number;
  orderCode?: string;
  dateText: string;
  statusLabel: CustomerOrderLookupFilter;
  statusDisplayText: string;
  deliveryLabel?: string;
  paymentMethodLabel?: string;
  productAmountText?: string;
  shippingFeeText?: string;
  cardExtraText?: string;
  // [2026-07-18] 포인트 사용액 표시 (예: "-2,000원") — 상품금액과 결제금액 차이 설명용
  pointUsedText?: string;
  totalAmountText: string;
  products: CustomerOrderLookupGroupProduct[];
  // [송장 표시] 관리자가 등록한 송장 — 있으면 카드에 배송조회 버튼 노출
  trackingNumber?: string;
  trackingCompany?: string;
  bankAccountStatus?: "snapshot" | "legacy" | "conflict";
  bankAccount?: OrderBankAccountSnapshot;
};

const trackingUrlOf = (num?: string, company?: string) => {
  const n = String(num || "").trim();
  if (!n) return "";
  const c = String(company || "").trim();
  return !c || c.includes("로젠")
    ? `https://www.ilogen.com/web/personal/trace/${encodeURIComponent(n)}`
    : `https://search.naver.com/search.naver?query=${encodeURIComponent(`${c} ${n}`)}`;
};

type CustomerOrderLookupBottomSheetProps = {
  open: boolean;
  groups: CustomerOrderLookupGroup[];
  activeFilter: CustomerOrderLookupFilter;
  filters: readonly CustomerOrderLookupFilter[];
  hasMore: boolean;
  onFilterChange: (filter: CustomerOrderLookupFilter) => void;
  onLoadMore: () => void;
  onClose: () => void;
  onOpenPaymentGuide: (group: CustomerOrderLookupGroup) => void;
  // [2026-12-13] 이미 낸 주문서와 같은 걸 또 내려 할 때 — 그 주문서 카드에 표시(data-dup-target)하고 그 자리로 스크롤
  highlightGroupId?: string | null;
};

// 시안 배지색(정확 hex): 결제완료 초록#0F6E56 / 출고완료 파랑#185FA5 / 결제대기 노랑#854F0B / 주문취소 빨강#C0392B / 그 외 회색
// (무통장 입금대기·카드 카결대기는 모두 결제대기=노랑, 무통장·카드 완료는 모두 결제완료=초록으로 묶임)
const paymentChipStyle = (statusLabel: CustomerOrderLookupFilter): CSSProperties => {
  if (statusLabel === "입금확인") return { background: "#E1F5EE", color: "#0F6E56" };
  if (statusLabel === "출고완료") return { background: "#E6F1FB", color: "#185FA5" };
  if (statusLabel === "입금대기") return { background: "#FAEEDA", color: "#854F0B" };
  if (statusLabel === "주문취소") return { background: "#FBEAE7", color: "#C0392B" };
  return { background: "#EEEEEE", color: "#888888" };
};

// [㊲] 새 모양(5단계) 배지 색 — DESIGN.md §9(연한 바탕 + 진한 글자), 주문취소·환불은 회색(사장님 지시). 글자는 그대로.
const paymentChipStyleV2 = (statusLabel: CustomerOrderLookupFilter): CSSProperties => {
  if (statusLabel === "입금확인") return { background: "#E6F4EC", color: "#007D48" };
  if (statusLabel === "출고완료") return { background: "#111111", color: "#FFFFFF" };
  if (statusLabel === "입금대기") return { background: "#FFF4E0", color: "#9E5A00" };
  return { background: "#F5F5F5", color: "#39393B" };
};

const chipBaseStyle: CSSProperties = { borderRadius: "999px", padding: "4px 10px", fontSize: "11px", fontWeight: 800 };

export default function CustomerOrderLookupBottomSheet({
  open,
  groups,
  activeFilter,
  filters,
  hasMore,
  onFilterChange,
  onLoadMore,
  onClose,
  onOpenPaymentGuide,
  highlightGroupId,
}: CustomerOrderLookupBottomSheetProps) {
  // [㉜ 5단계] ?preview=s5 에서만 새 모양(로즈→흑백·13px 미만→13px·그림자 정리). 꺼지면 원래 스타일 그대로.
  const { on: v5, s: s5, c: c5 } = useCustomerStageRestyle("s5");
  const scrollRef = useRef<HTMLDivElement>(null);

  // 스크롤 끝 근처 도달 시 추가 로드
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || !hasMore) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
      onLoadMore();
    }
  };

  // 필터 변경 등으로 목록이 줄면 스크롤을 맨 위로
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeFilter]);

  useEffect(() => {
    if (!open || !highlightGroupId) return;
    const t = window.setTimeout(() => {
      const el = scrollRef.current?.querySelector<HTMLElement>("[data-dup-target]");
      el?.scrollIntoView({ block: "start" });
    }, 120);
    return () => window.clearTimeout(t);
  }, [open, highlightGroupId, groups.length]);

  if (!open) return null;

  return (
    <CustomerBottomSheet tone={v5 ? "v2" : undefined}
      open
      onClose={onClose}
      title="주문내역"
      subtitle="최근 14일 · 해외배송 30일"
      bodyRef={scrollRef}
      onBodyScroll={handleScroll}
      bodyPadding="8px 16px"
      headerBelow={(
        <div style={s5({ padding: "10px 16px 8px" })}>
            <div style={s5({ marginTop: "14px", display: "grid", gridTemplateColumns: `repeat(${filters.length}, 1fr)`, borderRadius: "14px", background: "#F5F1F2", padding: "4px", gap: "2px" })}>
              {filters.map((filter) => {
                const selected = activeFilter === filter;
                return (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => onFilterChange(filter)}
                    style={s5({ minHeight: "38px", borderRadius: "11px", border: "none", padding: "0 4px", fontSize: "12px", fontWeight: 800, cursor: "pointer", background: selected ? "#7B2D43" : "transparent", color: selected ? "#fff" : "#888", whiteSpace: "nowrap" })}
                  >
                    {filter}
                  </button>
                );
              })}
            </div>
        </div>
      )}
      footer={(
        <div style={s5({ display: "grid", rowGap: "6px" })}>
            {/* [2026-11-29 사장님] 밴드는 초록 동그라미가 상징 — 흑백 바꾸기(s5)를 안 거치고 밴드 초록 그대로. */}
            <a
              href={BAND_TRACKING_URL}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => onBandLinkClick(e, BAND_TRACKING_URL)}
              style={{ display: "flex", minHeight: "52px", alignItems: "center", gap: "10px", borderRadius: "14px", border: "1px solid #C8E6C9", background: "#EAF6EA", padding: "8px 12px", textDecoration: "none" }}
            >
              <div style={{ display: "flex", height: "36px", width: "36px", flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: "50%", background: "#06C755", fontSize: "18px", fontWeight: 900, color: "#fff", fontFamily: "Arial, sans-serif" }}>b</div>
              <p style={{ margin: 0, minWidth: 0, flex: 1, wordBreak: "keep-all", fontSize: "15px", fontWeight: 700, lineHeight: 1.35, color: "#1B5E20" }}>
                루루동이 밴드가입
                <span style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "#2E7D32" }}>[택배송장, 이벤트, 공지, 후기]</span>
              </p>
              <div style={{ flexShrink: 0, fontSize: "20px", fontWeight: 700, color: "#2E7D32" }}>›</div>
            </a>
        </div>
      )}
    >
            {groups.length > 0 ? (
              <div style={s5({ display: "grid", gap: "10px" })}>
                {groups.map((group) => {
                  const orderMeta = [group.orderCode, group.dateText].filter(Boolean).join(" · ");

                  return (
                    <article key={group.id} data-dup-target={highlightGroupId && String(group.id) === String(highlightGroupId) ? "1" : undefined} style={s5({ borderRadius: "16px", background: "#fff", border: "1px solid #E8E2DD", padding: "12px 16px" })}>
                      <div style={s5({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" })}>
                        <div style={s5({ display: "flex", minWidth: 0, alignItems: "center", gap: "6px" })}>
                          <span style={v5 ? { ...chipBaseStyle, fontSize: "13px", fontWeight: 600, ...paymentChipStyleV2(group.statusLabel) } : { ...chipBaseStyle, ...paymentChipStyle(group.statusLabel) }}>{group.statusDisplayText}</span>
                        </div>
                        {group.paymentMethodLabel ? (
                          <span style={s5({ flexShrink: 0, fontSize: "11px", fontWeight: 800, color: "#7B2D43" })}>{group.paymentMethodLabel}</span>
                        ) : null}
                      </div>

                      <div style={s5({ marginTop: "10px", display: "grid", gap: "6px" })}>
                        {group.products.map((product, productIndex) => {
                          const optionLine = [product.optionText, product.quantityText].filter(Boolean).join(" · ");
                          return (
                            <div key={`${group.id}-${productIndex}`} style={s5({ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "10px" })}>
                              <div style={s5({ minWidth: 0, flex: 1 })}>
                                <p style={s5({ wordBreak: "break-all", whiteSpace: "normal", fontSize: "13px", fontWeight: 800, lineHeight: 1.3, letterSpacing: "-0.04em", color: "#222" })}>
                                  {product.name || "주문상품"}
                                  {optionLine ? <span style={s5({ fontWeight: 700, color: "#999" })}> {optionLine}</span> : null}
                                </p>
                              </div>
                              {product.amountText ? (
                                <span style={s5({ flexShrink: 0, fontSize: "13px", fontWeight: 800, letterSpacing: "-0.05em", color: "#7B2D43" })}>{product.amountText}</span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>

                      <div style={s5({ marginTop: "10px", borderTop: "1px solid #F0EBE6", paddingTop: "8px" })}>
                        <p style={s5({ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "11px", fontWeight: 800, color: "#999", marginBottom: "8px" })}>
                          {orderMeta || "-"}
                        </p>
                        <div style={s5({ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#666", marginBottom: "3px" })}>
                          <span>상품금액</span>
                          <span style={s5({ fontWeight: 700, color: "#444" })}>{group.productAmountText ?? group.totalAmountText}</span>
                        </div>
                        <div style={s5({ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#666", marginBottom: group.cardExtraText ? "3px" : "6px" })}>
                          <span>배송비</span>
                          <span style={s5({ fontWeight: 700, color: "#444" })}>{group.shippingFeeText ?? "-"}</span>
                        </div>
                        {group.cardExtraText ? (
                          <div style={s5({ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#666", marginBottom: "6px" })}>
                            <span>카드수수료</span>
                            <span style={s5({ fontWeight: 700, color: "#444" })}>{group.cardExtraText}</span>
                          </div>
                        ) : null}
                        {group.pointUsedText ? (
                          <div style={s5({ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "#666", marginBottom: "6px" })}>
                            <span>포인트 사용</span>
                            <span style={s5({ fontWeight: 700, color: "#0F6E56" })}>{group.pointUsedText}</span>
                          </div>
                        ) : null}
                        <div style={s5({ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderTop: "1px solid #F0EBE6", paddingTop: "6px" })}>
                          <span style={s5({ fontSize: "13px", fontWeight: 800, color: "#222" })}>결제금액</span>
                          <span style={s5({ fontSize: "18px", fontWeight: 800, letterSpacing: "-0.07em", color: "#7B2D43" })}>{group.totalAmountText}</span>
                        </div>
                        {!["주문취소", "입금확인", "출고완료"].includes(group.statusLabel) && group.paymentMethodLabel === "무통장입금" && group.bankAccountStatus === "conflict" ? (
                          <div style={s5({ marginTop: "8px", borderRadius: "10px", background: "#FBEAE7", padding: "9px 10px", fontSize: "12px", fontWeight: 800, lineHeight: 1.5, color: "#C0392B" })}>
                            이 주문의 입금계좌 정보를 확인할 수 없습니다. 카톡채널로 문의해 주세요.
                          </div>
                        ) : null}
                        {/* [㊲] 취소·환불 주문엔 입금 계좌 버튼 숨김 · [2026-11-29] 이미 입금확인·출고완료된 주문도 숨김(더 낼 돈 없음) */}
                        {!["주문취소", "입금확인", "출고완료"].includes(group.statusLabel) && group.paymentMethodLabel === "무통장입금" && group.bankAccount ? (
                          <button
                            type="button"
                            onClick={() => onOpenPaymentGuide(group)}
                            style={{ marginTop: "10px", display: "flex", minHeight: "48px", width: "100%", alignItems: "center", justifyContent: "center", borderRadius: "9999px", border: "none", background: "#111111", padding: "0 16px", fontSize: "16px", fontWeight: 700, color: "#FFFFFF", cursor: "pointer" }}
                          >
                            입금 계좌 확인하기
                          </button>
                        ) : null}
                        {/* [2026-12-13 사장님] 카드 링크가 늦어 주문서를 또 내는 손님 → 기다리면 된다고 */}
                        {group.statusLabel === "입금대기" && group.paymentMethodLabel === "카드결제" ? (
                          <div style={{ marginTop: "10px", borderRadius: "12px", background: "#FFF4E0", padding: "10px 12px", fontSize: "14px", fontWeight: 700, lineHeight: 1.5, color: "#9E5A00", wordBreak: "keep-all" }}>
                            카드 결제 링크는 카톡으로 보내드려요. 조금 늦게 와도 주문은 된 거예요.
                          </div>
                        ) : null}
                        {group.trackingNumber ? (
                          <a
                            href={trackingUrlOf(group.trackingNumber, group.trackingCompany)}
                            target="_blank"
                            rel="noreferrer"
                            style={s5({ marginTop: "8px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", borderRadius: "12px", background: "#EBF2FE", border: "1px solid #D3E2FC", padding: "9px 12px", textDecoration: "none" })}
                          >
                            <span style={s5({ minWidth: 0, fontSize: "12px", fontWeight: 800, color: "#1D4ED8", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}>
                              {v5 ? null : "🚚 "}{group.trackingCompany || "로젠택배"} {group.trackingNumber}
                            </span>
                            <span style={s5({ flexShrink: 0, fontSize: "12px", fontWeight: 800, color: "#1D4ED8" })}>배송조회 ›</span>
                          </a>
                        ) : null}
                      </div>
                    </article>
                  );
                })}

                {hasMore ? (
                  <div style={s5({ padding: "12px 0", textAlign: "center", fontSize: "12px", fontWeight: 700, color: "#6E655E" })}>
                    더 불러오는 중…
                  </div>
                ) : null}
              </div>
            ) : (
              <div style={s5({ borderRadius: "16px", background: "#FAF6F2", padding: "20px", textAlign: "center", border: "1px solid #E8E2DD" })}>
                <p style={s5({ fontSize: "15px", fontWeight: 800, letterSpacing: "-0.05em", color: "#555" })}>{activeFilter === "전체" ? "최근 주문내역이 없습니다." : "선택한 상태의 주문내역이 없습니다."}</p>
                {/* [2026-11-26] 「전체」인데 «다른 상태를 눌러»라고 하던 어색한 안내 → 전체일 땐 숨김 */}
                {activeFilter === "전체" ? null : <p style={s5({ marginTop: "4px", fontSize: "12px", fontWeight: 700, color: "#999" })}>다른 상태를 눌러 확인해 주세요.</p>}
                {/* [2026-08-31 실사고: 하루한켠_log 님] 주문·DB·조회 전부 정상인데 손님 화면만 비어 있었다.
                    원인: 다른 브라우저(네이버앱 등)에 카카오 연결 전 옛 로그인 정보가 남아 조회 열쇠가 어긋남.
                    서버는 고칠 게 없고, 손님이 그 브라우저에서 카카오 로그인만 다시 하면 해결된다.
                    → 빈 화면에서 스스로 해결할 수 있게 안내를 붙인다. */}
                <p style={s5({ marginTop: "10px", fontSize: "12px", fontWeight: 700, color: "#7A1E47", lineHeight: 1.6 })}>
                  주문하셨는데 안 보이나요?<br />
                  화면 아래 「내정보」에서 로그아웃 후 <b>카카오 로그인을 다시 한 번</b> 해주세요.<br />
                  (다른 앱·브라우저에는 예전 정보가 남아 있을 수 있어요)
                </p>
              </div>
            )}
    </CustomerBottomSheet>
  );
}
