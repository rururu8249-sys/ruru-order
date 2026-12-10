// components/admin-live/AdminLiveSidebar.tsx
// [2026-09-08 5단계 · 레이아웃 B] 큰 메뉴 5개(방송 / 주문·입금 / 상품 / 고객 / 설정). 누르면 화면이 통째로 바뀐다.
//   · 예외 배지(매칭필요·카드미결제)는 「주문·입금」에 붙는다.
//   · 카톡 문의·카드결제는 어느 화면에서든 쓰므로 여기 고정. 알림음은 설정 › 알림음 탭으로 옮겼다(2026-09-08 사장님 요청).
//   · 실시간 접속 위젯은 그대로(방송 중 바로 보는 숫자).
import { ADMIN_VERSION, ADMIN_VERSION_NOTE } from "@/lib/adminVersion";
import { useEffect, useState } from "react";
import { ADMIN_LIVE_TOP_MENUS, topMenuOf, type AdminLiveMenuKey } from "./adminLiveMenu";
import AdminLiveLogoutButton from "./AdminLiveLogoutButton";
// [2026-09-08] 페이스터는 opener 가 남은 창에서 안 열린다 → 공용 여는 함수 사용(AdminLiveCardPayPopup 상단 주석 참고)
import { openPayster } from "./AdminLiveCardPayPopup";
import AdminLiveMenuIcon from "./AdminLiveMenuIcon";
import { CONTACT_TYPE_SHORT, adminChatTarget } from "@/lib/shopInfo";
import { useShopInfo } from "@/lib/useShopInfo";
import { showAdminToast } from "@/lib/adminToast";
import AdminLiveSidebarPresence from "./AdminLiveSidebarPresence";
import AdminLiveSidebarYtChat from "./AdminLiveSidebarYtChat";
import AutoTestOrderSettings from "./AutoTestOrderSettings";

type Props = {
  activeMenu: AdminLiveMenuKey;
  onMenuChange: (menuKey: AdminLiveMenuKey) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  navOpen?: boolean;
  onCloseNav?: () => void;
  /** 예외 배지 (읽기 전용): 매칭필요/카드미결제 건수 — 주문·입금 메뉴에 표시 */
  exceptionBadges?: { needMatch: number; cardUnpaid: number };
  /** 배지 클릭 시 해당 상태 필터로 바로 이동 (match=매칭필요, card=카드미결제) */
  onExceptionBadgeClick?: (kind: "match" | "card") => void;
  /** 방송 중 표시(사이드바 상단 점) */
  broadcastOn?: boolean;
  /** 「접속 기록 보기」 → 고객 › 접속 기록 화면으로 (예전엔 사이드바 안 팝업이었다) */
  onOpenVisitStats?: () => void;
  /** [2026-10-22 AI 비서] 「비서」 창 열기 — 손님·주문·상품 찾기 */
  onOpenAssistant?: () => void;
  onOpenTodos?: () => void;
  todoCounts?: { total: number; late: number; today: number } | null;
  /** [2026-12-10] 어디서든 검색창(⌘K) */
  onOpenSearch?: () => void;
  /** [2026-10-22 폰] 폰에선 오른쪽 「방송·채팅」 손잡이를 숨기므로 여기(더보기 서랍)에서 연다 */
  onOpenRail?: () => void;
  /** [2026-10-21 a4-1] 방송 카드 — 「방송」 큰 메뉴를 없애고 시작·종료·관리를 여기로 */
  broadcastCard?: {
    title: string;
    startedAt: string | null;
    saving: boolean;
    onStart: () => void;
    onEnd: () => void;
    onManage: () => void;
    /** [2026-11-09] 잠시 쉬는 중(방송 ON 그대로·표시만) */
    paused?: boolean;
    onTogglePause?: () => void;
  };
};

// [a4-1] 경과 시간 「1시간 23분」 — 표시 전용
function elapsedLabel(startedAt: string | null, now: number): string {
  if (!startedAt) return "";
  const t = new Date(startedAt).getTime();
  if (!Number.isFinite(t) || t > now) return "";
  const min = Math.floor((now - t) / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h}시간 ${m}분` : `${m}분`;
}

export default function AdminLiveSidebar({
  activeMenu,
  onMenuChange,
  theme,
  onToggleTheme,
  navOpen = false,
  onCloseNav,
  exceptionBadges,
  onExceptionBadgeClick,
  broadcastOn = false,
  onOpenVisitStats,
  onOpenAssistant,
  onOpenTodos,
  todoCounts,
  onOpenSearch,
  onOpenRail,
  broadcastCard,
}: Props) {
  // [a4-1] 방송 중 경과 시간은 1분마다 갱신(방송 중일 때만)
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!broadcastOn) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, [broadcastOn]);
  const activeTop = topMenuOf(activeMenu);
  const shopInfo = useShopInfo();
  const chatTarget = adminChatTarget(shopInfo);

  // [2026-09-08 사장님 지적] 카톡·카드결제·알림음은 어느 화면에 있든 쓰는 것 → 사이드바 고정
  const openKakao = () => {
    if (chatTarget.kind === "id") {
      navigator.clipboard?.writeText(chatTarget.id).catch(() => {});
      showAdminToast(`카카오톡 ID「${chatTarget.id}」를 복사했어요. 카카오톡에서 친구 목록을 확인하세요.`, "success");
      return;
    }
    const aw = window.screen.availWidth || 1600;
    const ah = window.screen.availHeight || 1000;
    const W = Math.min(1700, Math.round(aw * 0.92));
    const H = Math.min(1050, Math.round(ah * 0.92));
    const left = Math.max(0, Math.round((aw - W) / 2));
    const top = Math.max(0, Math.round((ah - H) / 2));
    const w = window.open(chatTarget.url, "ruruKakaoConsult", `popup=yes,width=${W},height=${H},left=${left},top=${top}`);
    if (w) { try { w.resizeTo(W, H); w.moveTo(left, top); w.focus(); } catch { /* 무시 */ } }
  };

  return (
    <>
      {/* 모바일: 드로어 열렸을 때 뒤 어둡게(클릭하면 닫힘). 데스크탑(md+)에선 숨김 */}
      {navOpen ? (
        <button
          type="button"
          aria-label="메뉴 닫기"
          onClick={onCloseNav}
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
        />
      ) : null}

      <aside
        className={[
          "fixed inset-y-0 left-0 z-40 flex w-[280px] shrink-0 flex-col overflow-y-auto border-r border-line bg-surface px-3 py-3 transition-transform duration-200 md:w-[220px] lg:w-[256px] xl:w-[280px]",
          "md:sticky md:top-0 md:h-dvh md:self-start md:z-auto md:translate-x-0",
          navOpen ? "translate-x-0" : "-translate-x-full",
        ].join(" ")}
      >
        <div className="mb-3 flex items-center gap-2 px-1">
          {/* [2026-10-22 사장님 요청] 로고 = 홈 버튼: 첫 화면(주문·입금)으로. 메뉴 버튼과 같은 onMenuChange 경로 */}
          <button
            type="button"
            onClick={() => { onMenuChange("orders"); onCloseNav?.(); }}
            aria-label="홈으로 (주문·입금)"
            title="홈으로"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-xl text-left outline-none transition hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ink"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink text-white">
              <AdminLiveMenuIcon menu="broadcast" className="h-[17px] w-[17px]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5"><span className="truncate text-lg font-black tracking-tight text-ink">루루동이LIVE</span><span className="shrink-0 rounded bg-ink px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-wide text-white" title={ADMIN_VERSION_NOTE}>VER {ADMIN_VERSION}</span></div>
              <div className="flex items-center gap-1.5 text-[12px] font-bold text-ink-mute">
                <span className={`inline-block h-2 w-2 rounded-full ${broadcastOn ? "bg-danger-tx" : "bg-line"}`} />
                {broadcastOn ? "방송 중" : "방송 대기"}
              </div>
            </div>
          </button>
          {/* 모바일 닫기 버튼 */}
          <button
            type="button"
            onClick={onCloseNav}
            className="ml-auto rounded-lg p-1 text-ink-mute hover:bg-surface-2 md:hidden"
            aria-label="메뉴 닫기"
          >
            ✕
          </button>
        </div>

        <nav className="space-y-1">
          {ADMIN_LIVE_TOP_MENUS.map((menu) => {
            const active = menu.key === activeTop;
            const showBadges = menu.key === "orders" && exceptionBadges && (exceptionBadges.needMatch > 0 || exceptionBadges.cardUnpaid > 0);

            return (
              <div
                key={menu.key}
                className={[
                  // [2026-09-08 수정] 배지를 라벨 옆에 두면 좁은 사이드바에서 「주문·입금」 글자가 세로로 눌린다.
                  //   → 위: 아이콘+이름 한 줄 / 아래: 배지 한 줄. 이름은 절대 줄바꿈하지 않는다.
                  "flex min-h-11 w-full flex-col gap-1 rounded-xl px-2.5 py-2 text-left transition",
                  active
                    ? "bg-surface-2 text-ink"
                    : "text-ink-soft hover:bg-surface-2 hover:text-ink",
                ].join(" ")}
              >
                <button type="button" aria-current={active ? "page" : undefined}
                  onClick={() => { onMenuChange(menu.defaultKey); onCloseNav?.(); }}
                  className="flex w-full items-center gap-3 text-left rounded-lg focus-visible:outline-2 focus-visible:outline-ink">
                  <span
                    className={[
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                      active ? "bg-ink text-white" : "bg-surface-2 text-ink-soft",
                    ].join(" ")}
                    aria-hidden
                  >
                    <AdminLiveMenuIcon menu={menu.key} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block whitespace-nowrap text-[14px] font-bold">{menu.label}</span>
                  </span>
                </button>
                {showBadges ? (
                  <span className="flex flex-wrap items-center gap-1 pl-12">
                    {exceptionBadges.needMatch > 0 ? (
                      <button
                        type="button"
                        title={`입금자명·금액이 주문과 자동으로 안 맞아 수동 확인이 필요한 주문 ${exceptionBadges.needMatch}건 — 클릭하면 해당 주문만 보여요`}
                        onClick={() => { onExceptionBadgeClick?.("match"); onCloseNav?.(); }}
                        className="inline-flex min-h-9 cursor-pointer items-center whitespace-nowrap rounded-full bg-warn-bg px-3 text-[12px] font-bold text-warn-tx hover:ring-2 hover:ring-warn-tx/30"
                      >매칭필요 {exceptionBadges.needMatch} ›</button>
                    ) : null}
                    {exceptionBadges.cardUnpaid > 0 ? (
                      <button
                        type="button"
                        title={`카드결제 선택 후 아직 결제완료 처리 전인 주문 ${exceptionBadges.cardUnpaid}건 — 클릭하면 해당 주문만 보여요`}
                        onClick={() => { onExceptionBadgeClick?.("card"); onCloseNav?.(); }}
                        className="inline-flex min-h-9 cursor-pointer items-center whitespace-nowrap rounded-full bg-warn-bg px-3 text-[12px] font-bold text-warn-tx hover:ring-2 hover:ring-warn-tx/30"
                      >카드미결제 {exceptionBadges.cardUnpaid} ›</button>
                    ) : null}
                  </span>
                ) : null}
              </div>
            );
          })}
        </nav>

        {/* [2026-10-21 a4-1] 방송 카드 — 대기: [방송 시작] · 방송 중: 제목·경과·[방송 종료]. 「방송 관리」= 제목·URL·방송 화면 공지·알림 발송 창 */}
        {broadcastCard ? (
          <section data-ruru-broadcast-workspace="v2" className="mt-3 shrink-0 rounded-2xl border border-line bg-surface p-3">
            <div className="flex items-center gap-2">
              <span className={`inline-block h-2 w-2 rounded-full ${broadcastOn && !broadcastCard.paused ? "bg-danger-tx" : "bg-line"}`} />
              <span className="text-[13px] font-bold text-ink">{broadcastOn ? (broadcastCard.paused ? "잠시 쉬는 중" : "방송 중") : "방송 대기"}</span>
              {broadcastOn ? <span className="ml-auto text-[12px] font-semibold text-ink-mute">{elapsedLabel(broadcastCard.startedAt, nowMs)}</span> : null}
            </div>
            {broadcastOn && broadcastCard.title ? <div className="mt-1 truncate text-[13px] font-semibold text-ink-soft" title={broadcastCard.title}>{broadcastCard.title}</div> : null}
            {/* [2026-11-09 사장님 「껐다 켰다 귀찮다」·13:55 「버튼 3개 한 줄 별로」] 방송 중: 1줄 [잠시 멈춤 ↔ 다시 시작] 전체 폭(방송 중 제일 자주 누르는 버튼), 2줄 [방송 종료][방송 관리]. 멈춤은 status 안 바꿈(표시만) */}
            {broadcastOn && broadcastCard.onTogglePause ? (
              <button type="button" disabled={broadcastCard.saving} onClick={() => broadcastCard.onTogglePause?.()} title={broadcastCard.paused ? "손님 화면에 다시 「라이브 방송 중」" : "방송은 켜 둔 채 손님 화면에 「잠시 쉬는 중」(상품·주문 그대로)"} className={broadcastCard.paused ? "mt-2 h-10 w-full rounded-lg bg-ink text-[13px] font-bold text-white transition disabled:opacity-50" : "mt-2 h-10 w-full rounded-lg border border-line bg-surface text-[13px] font-bold text-ink transition hover:bg-surface-2 disabled:opacity-50"}>{broadcastCard.paused ? "▶ 다시 시작" : "잠시 멈춤"}</button>
            ) : null}
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {broadcastOn ? (
                <button type="button" disabled={broadcastCard.saving} onClick={() => { broadcastCard.onEnd(); onCloseNav?.(); }} className="h-9 rounded-lg border border-line bg-surface text-[13px] font-bold text-danger-tx transition hover:bg-surface-2 disabled:opacity-50">방송 종료</button>
              ) : (
                <button type="button" disabled={broadcastCard.saving} onClick={() => { broadcastCard.onStart(); onCloseNav?.(); }} className="h-9 rounded-lg bg-ink text-[13px] font-bold text-white transition disabled:opacity-50">방송 시작</button>
              )}
              <button type="button" onClick={() => { broadcastCard.onManage(); onCloseNav?.(); }} className="h-9 rounded-lg border border-line bg-surface text-[13px] font-bold text-ink transition hover:bg-surface-2">방송 설정</button>
            </div>
          </section>
        ) : null}
        {/* Independent automation card: no nested controls inside the broadcast card. */}
        {broadcastOn ? <AutoTestOrderSettings /> : null}

        {/* [2026-08-29 사장님 요청] 실시간 접속자 — 사이드바에서 바로 보이게 */}
        <AdminLiveSidebarPresence onOpenVisitStats={() => { onOpenVisitStats?.(); onCloseNav?.(); }} />
        <AdminLiveSidebarYtChat />

        {/* [2026-09-08] 늘 쓰는 것 — 카톡 문의 · 카드결제 (알림음은 설정 › 알림음) */}
        <section className="mt-3 shrink-0">
          {onOpenSearch ? (
            <button
              type="button"
              onClick={() => { onOpenSearch(); onCloseNav?.(); }}
              className="mb-1.5 flex h-10 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-[13px] text-ink-mute transition hover:bg-surface-2 active:scale-[0.98]"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <span className="flex-1 text-left">검색 · 메모</span>
              <span suppressHydrationWarning className="text-[12px] tabular-nums">{typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K"}</span>
            </button>
          ) : null}
          {onOpenTodos ? (
            <button
              type="button"
              onClick={() => { onOpenTodos(); onCloseNav?.(); }}
              className={`mb-1.5 flex h-10 w-full items-center gap-2 rounded-xl border px-3 text-[13px] font-semibold transition active:scale-[0.98] ${todoCounts?.late ? "border-danger-tx/40 bg-danger-bg text-danger-tx" : "border-line bg-surface text-ink hover:bg-surface-2"}`}
            >
              <span className="flex-1 text-left">{todoCounts && todoCounts.total === 0 ? "오늘 할 일 없음" : "할 일"}</span>
              {todoCounts && todoCounts.total > 0 ? (
                <span className="tabular-nums">{todoCounts.total}{todoCounts.late ? ` · 늦음 ${todoCounts.late}` : ""}</span>
              ) : null}
            </button>
          ) : null}
          {onOpenAssistant ? (
            <button
              type="button"
              onClick={() => { onOpenAssistant(); onCloseNav?.(); }}
              className="mb-1.5 flex h-10 w-full items-center justify-center rounded-xl bg-ink text-[13px] font-bold text-white transition active:scale-[0.98]"
            >
              메모
            </button>
          ) : null}
          {onOpenRail ? (
            <button
              type="button"
              onClick={() => { onOpenRail(); onCloseNav?.(); }}
              className="mb-1.5 flex h-11 w-full items-center justify-center rounded-xl border border-line bg-surface text-[13px] font-bold text-ink transition hover:bg-surface-2 active:scale-[0.98] md:hidden"
            >
              방송 화면·채팅{broadcastOn ? " · LIVE" : ""}
            </button>
          ) : null}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={openKakao}
              title="손님이 남긴 카톡 문의에 답하는 관리자 채팅창을 엽니다 (설정 › 상점 정보에서 주소 변경)"
              className="flex h-10 items-center justify-center gap-1 rounded-xl border border-line bg-surface text-[13px] font-bold text-ink transition hover:bg-surface-2 active:scale-[0.98]"
            >
              {CONTACT_TYPE_SHORT[shopInfo.contactType]}
            </button>
            <button
              type="button"
              onClick={() => openPayster(shopInfo.paysterUrl)}
              title="페이스터 문자결제 페이지를 새 창으로 엽니다"
              className="flex h-10 items-center justify-center gap-1 rounded-xl border border-line bg-surface text-[13px] font-bold text-ink transition hover:bg-surface-2 active:scale-[0.98]"
            >
              카드결제
            </button>
            {/* [2026-11-26 사장님 「관리자페이지에서 손님이 보는 주문서 페이지를 볼 수 있는 메뉴」] 같은 창 이름으로 열어 여러 번 눌러도 탭 하나 */}
            <button
              type="button"
              onClick={() => { const w = window.open("/order", "ruru-customer-order"); w?.focus(); }}
              title="손님이 보는 주문서 페이지를 새 탭으로 엽니다(관리자 계정이면 관리자용 화면 그대로)"
              className="col-span-2 flex h-10 items-center justify-center gap-1 rounded-xl border border-line bg-surface text-[13px] font-bold text-ink transition hover:bg-surface-2 active:scale-[0.98]"
            >
              손님 주문서 열기
            </button>
          </div>
        </section>

        <div className="mt-auto space-y-2 pt-4">
          {/* [2026-11-27 사장님] 다크 모드 버튼 뺌 */}
          <AdminLiveLogoutButton />
        </div>
      </aside>
    </>
  );
}
