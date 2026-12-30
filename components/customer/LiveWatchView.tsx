"use client";
import { showAdminConfirm } from "@/lib/adminConfirm";
import {ChatProfileAvatar} from "@/components/chat/ChatProfileAvatar";
import {notificationPresentation,staffAvatarFrame} from "@/lib/chatPresentation";
// [2026-11-09] 「방송 보며 주문」 ②단계 화면 — 주문서 위에 덮는 방송 화면(손님용).
//   참고: 오늘만셀러(onmlive)·모루라이브 — 세로 영상 꽉 차게, 아래에 «지금 소개 중» 상품 카드,
//   맨 아래 줄 [상품 목록][주문서 확인], 「OO님 주문했어요」 알림.
//   이 화면은 «보여 주기·고르기»만 한다. 담기·장바구니·주문서·결제는 부모(주문 페이지)의 기존 함수가 그대로 처리한다.
//   z-index 60: 아래 메뉴(40)·장바구니 바(39) 위, 옵션 창·주문서 창(100) 아래 → 옵션 창이 방송 위로 올라온다.

import { ProductIntroManager } from "./ProductIntroManager";
import { useRpsGame } from '@/components/rps/useRpsGame';
import { RpsWidget } from '@/components/rps/RpsWidget';
import { RpsAdmin } from '@/components/rps/RpsAdmin';
import { useLiveFeaturedProducts, streamDelayFromIngestion } from "@/lib/useLiveFeaturedProducts";
import { useReplayProductCard } from "@/lib/useReplayProductCard";
import { LiveFeaturedProductCard } from "./LiveFeaturedProductCard";
import LiveOrderGuide from "./LiveOrderGuide";
import { chatIdentityHeaders, verifyChatAccount } from "@/lib/useLiveChatPrivate";
import ChatQuickPhrases, { QUICK_PHRASE_COLUMN } from "@/components/customer/ChatQuickPhrases";
import type { WidgetProductTarget } from "@/lib/widgetProductLibrary";
import { useEffect, useMemo, useRef, useState, type ReactNode, Fragment } from "react";
import {
  LIVE_WATCH_GUIDE_SEEN_KEY,
  LIVE_EDGE_TOLERANCE_SECONDS,
  liveWatchList,
  youtubeCommand,
  youtubeEmbedUrl,
  type LiveWatchFeatures,
  type LiveWatchItem,
} from "@/lib/liveWatch";
import { isKakaoInAppBrowser } from "@/lib/youtubeChannelLink";
import { openOrderInExternalBrowser } from "@/components/customer/KakaoExternalOpen";
import { useCustomerOverlayClose } from "@/components/customer/CustomerBottomSheet";
import { parseBotRef } from "@/lib/liveChatBot";
import { LiveXmasGarland, LiveXmasHat, LiveXmasSleigh, LiveXmasSnowDrift } from "@/components/customer/ChristmasDecor";
import { LIVE_BAR_RISE, LiveNewYearBar, LiveNewYearSides } from "@/components/customer/NewYearDecor";
import { LIVE_CHAT_MAX_LEN, chatColors, type LiveChatAction, type LiveChatMessage, type LiveChatPenalty } from "@/lib/liveChat";
import { EMOJI_MAX_PER_MSG, chatBodyAsText, countEmojiTokens, encodeEmojiTokens, type ChatEmoji } from "@/lib/liveChatEmoji";
import { emojiTriggerLength } from "@/lib/chatEmojiComposer";
import ChatRichInput, { type ChatRichInputHandle } from "@/components/customer/ChatRichInput";
import { lastTypedWord, suggestEmojis } from "@/lib/liveChatEmojiSuggest";
import { useIsDesktop } from "@/lib/useIsDesktop";
import { setLiveWatching } from "@/lib/presenceActivity";
import { useChatAutoScroll } from "@/lib/useChatAutoScroll";
import { useProductIntroPlayer } from "@/lib/useProductIntroPlayer";
import type { IntroReplayRequest } from "@/lib/productIntro";
import { invalidateProductIntroCatalog, loadProductIntroCatalog } from "@/lib/productIntroCatalogClient";
import { useLiveGreeting } from "@/lib/useLiveGreeting";
import { useLiveResume } from "@/lib/useLiveResume";
import { ChatBodyView, YtChatBody, emojiMapOf } from "@/components/customer/ChatBodyView";
import { useYtChatAssets } from "@/lib/useYtChatAssets";
import { useYtChatMode } from "@/lib/useYtChatMode";
import { ChatModeSelect } from "@/components/chat/ChatModeSelect";
import { ytEmojiTabOf, type YtEmojiTab } from "@/lib/youtubeChatScrapeCore";
import { ChatProductPicker } from "@/components/customer/ChatProductPicker";
import { useLiveAccepts } from "@/lib/useLiveAccepts";
import LiveAcceptPanel, { acceptStatus } from "@/components/customer/LiveAcceptPanel";
import { widgetTargetKey } from "@/lib/widgetProductLibrary";
import type { ChatProductSelection } from "@/lib/liveChatProductCommand";
import { ChatProductThumb } from "./ChatProductThumb";
import { chatProductPhoto } from "@/lib/chatProductPhoto";
import { LiveWelcomeChip } from "./LiveWelcomeChip";
import { AUTO_TEST_AVATAR } from "@/lib/autoTestOrder";
import { useManualAutomationChat } from "@/lib/useManualAutomationChat";
import type { ManualChatSelection } from "@/lib/liveAutomationManualChat";
import { AutomationNicknamePicker } from "./AutomationNicknamePicker";
import { WIDGET_HOTSPOT_DRAFT, hotspotOpensList, normalizeWidgetHotspot, type WidgetHotspot } from "@/lib/liveWidgetHotspot";
import { WIDGET_DISPLAY_ENCODER_MS, displayAt, parseDisplayLog, type DisplayEntry } from "@/lib/widgetDisplayLog";
import { featuredFromTargets } from "@/lib/liveFeaturedProducts";

export type LiveWatchPinned = {
  productId: string;
  detailName: string;
  name: string;
  imageUrl: string;
  priceText: string;
  soldOut: boolean;
  /** 세부상품을 아직 안 고른 브랜드 묶음 — 버튼 「상품 선택」 */
  brand?: boolean;
};

export type LiveWatchOrderToast = { key: string; nickname: string };

type Props = {
  /** [2026-11-29 사장님] 관리자 — 방송 보면서 바로 상품 등록 창 열기(버튼·⌥N) */
  onOpenProductForm?: () => void;
  showGuideOnEnter?: boolean;
  /** [2026-12-05 셀빗 참고] 방송 입장 전 필독 공지(관리자 방송 화면 설정) — 비면 안 뜸. 방송마다 한 번, 문구가 바뀌면 다시 한 번 */
  entryNotice?: string;
  videoId: string;
  title: string;
  introReplay?: IntroReplayRequest | null;
  onReturnToProduct?: () => void;
  onEndIntroReplay?: () => void;
  paused: boolean;
  pausedText: string;
  /** [2026-11-10] 유튜브 동시 시청자 수(1분마다 갱신) — 없으면 숫자 안 보임 */
  viewers?: number | null;
  /** [07:18·07:28 사장님] 사이트 접속 수(최근 2분) — 유튜브 숫자와 같이 모든 손님에게 */
  siteViewers?: number | null;
  showSiteViewers?: boolean;
  /** [2026-11-12 사장님 22:34] 방송 화면을 지금 열어 둔 사람 수(눈 그림) — 모든 손님 */
  watchingViewers?: number | null;
  /** 방송 번호 — 인사하기를 방송마다 다시 띄우려고 */
  broadcastId?: string;
  pinned: LiveWatchPinned | null;
  widgetEnabled?: boolean;
  /** [2026-11-12] 방송 화면 부가 기능 켬/끔(방송 관리 창) */
  features?: LiveWatchFeatures;
  widgetPin?: WidgetProductTarget | null;
  items: LiveWatchItem[];
  cartCount: number;
  cartTotalText: string;
  orderToasts: LiveWatchOrderToast[];
  onOpenProduct: (productId: string, detailName?: string) => void;
  onOpenCart: () => void;
  onSwitchToShop: () => void;
  /** 처음 쓰는 법 창이 열렸는지 — 다른 안내 팝업이 그동안 기다리게 */
  onGuideOpenChange?: (open: boolean) => void;
  /** 오른쪽 세로 메뉴(공지·주문내역·내정보·문의) — 주문서 아래 메뉴와 같은 동작 */
  menu?: { key: string; label: string; badge?: number; sub?: string; onClick: () => void }[];
  /** [2026-11-10 ③] 사이트 채팅 — 없으면(꺼짐) 채팅 줄·입력 안 보임 */
  chat?: {
    messages: LiveChatMessage[];
    notice: string;
    /** 로그인(카카오)·닉네임 있는 손님만 쓰기 */
    canWrite: boolean;
    /** 관리자(시험 계정·허용 번호) — 글을 길게 누르면 지우기·금지 */
    canModerate: boolean;
    /** [2026-11-13] 그 밖의 관리(상품 선택·소개영상·카드·자주 쓰는 말·보는 사람·PC 두 칸) — 총관리자·관리자 시험 계정만. 채팅 관리자(R)는 일반 손님 화면 */
    canManage?: boolean;
    /** [2026-11-15] 자주 쓰는 말만 쓰는 회원(본인 목록) */
    canQuickPhrases?: boolean;
    /** [2026-12-09] 방송 접수 권한 회원 */
    canAccept?: boolean;
    onSend: (body: string, target?: ChatProductSelection, manual?: ManualChatSelection) => Promise<{ ok: boolean; message?: string }>;
    /** 고정 댓글(없으면 null) */
    pinned: LiveChatMessage | null;
    /** 총관리자 — 길게 눌러 채팅 관리자 지정·해제 */
    canGrant: boolean;
    /** [2026-11-13] 자동 테스트 글에 TEST 표시 — 관리자·부계정 관리자 화면만(손님은 모름) */
    /** 왕관 표시 두 사람만 — 길게 눌러 고정 댓글 */
    canPin: boolean;
    onModerate: (messageId: number, action: LiveChatAction) => Promise<{ ok: boolean; message?: string }>;
    /** [2026-11-10] 이모티콘 — 켜진 목록(채팅 그림 그리기용, 누구나) */
    emojis?: ChatEmoji[];
    /** 이 손님이 이모티콘을 쓸 수 있는지(서버 판정) — 아니면 입력칸 웃는 얼굴 표시가 안 보임 */
    canEmoji?: boolean;
    ownIds?: number[];
    identityVerified?: boolean;
    canReviewDeleted?: boolean;
    onVerifyIdentity?: () => void;
    /** [2026-12-09] 방송 일을 돕는 계정인데 본인 확인이 지나 관리 도구가 꺼진 상태 */
    staffNeedsVerify?: boolean;
    onDeleteOwn?: (id: number) => Promise<{ ok: boolean; message?: string }>;
  } | null;
};

const SHEET_Z = 70;

function readGuideSeen(): boolean {
  try { return window.localStorage.getItem(LIVE_WATCH_GUIDE_SEEN_KEY) === "1"; } catch { return true; }
}
function writeGuideSeen() {
  try { window.localStorage.setItem(LIVE_WATCH_GUIDE_SEEN_KEY, "1"); } catch { /* 저장 못 해도 화면은 그대로 */ }
}

const IconGridDark = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2"><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></svg>
);
const TOP_ICON_BTN = { width: "44px", height: "44px", padding: 0, border: "none", background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" } as const;
// [2026-11-26 VER3 시안 LiveClean] 위 오른쪽 = 소리 · ⋯ · ✕ 만, 영상이 밝아도 보이게 반투명 검정 동그라미
const TOP_ROUND_BTN = { ...TOP_ICON_BTN, position: "relative", width: "40px", height: "40px", borderRadius: "9999px", background: "rgba(0,0,0,0.35)" } as const;
const IconSoundOff = () => (
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 9l6 6M22 9l-6 6" /></svg>
);
const IconChat = () => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.8"><path d="M4 5h16v11H9l-5 4z" /></svg>
);
const IconSmile = ({ color = "#707072", size = 24 }: { color?: string; size?: number }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5c1 1.3 2.2 2 3.5 2s2.5-.7 3.5-2" /><circle cx="9" cy="10" r="0.6" fill={color} /><circle cx="15" cy="10" r="0.6" fill={color} /></svg>
);
const IconSoundOn = ({ color = "#FFFFFF" }: { color?: string }) => (
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 9a4 4 0 010 6" /><path d="M19 6a8 8 0 010 12" /></svg>
);
const MenuIcon = ({ k }: { k: string }) => {
  const p = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "#FFFFFF", strokeWidth: 1.8 } as const;
  if (k === "notice") return <svg aria-hidden="true" {...p}><rect x="3" y="5" width="18" height="14" rx="1" /><path d="M3 7l9 6 9-6" /></svg>;
  if (k === "orders") return <svg aria-hidden="true" {...p}><path d="M12 3l8 4v10l-8 4-8-4V7z" /><path d="M4 7l8 4 8-4M12 11v10" /></svg>;
  if (k === "chatview") return <svg aria-hidden="true" {...p}><path d="M3 6h10M8 6v13M13 11h8M17 11v8" /></svg>;
  if (k === "install") return <svg aria-hidden="true" {...p}><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M12 7v7M9 11l3 3 3-3" /></svg>;
  if (k === "share") return <svg aria-hidden="true" {...p}><path d="M14 5v4C7 10 4 14 3 20c2.5-3.5 6-5 11-5v4l7-7z" /></svg>;
  if (k === "guide") return <svg aria-hidden="true" {...p}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .6-1.5 1.2-1.5 2.3" /><path d="M12 17h.01" /></svg>;
  if (k === "close") return <svg aria-hidden="true" {...p}><path d="M5 15l7-7 7 7" /></svg>;
  if (k === "rps") return <svg aria-hidden="true" {...p}><rect x="3" y="7" width="18" height="11" rx="4" /><path d="M7.5 10.5v4M5.5 12.5h4M15 11.5h.01M18 13.5h.01" strokeLinecap="round" /></svg>;
  if (k === "inquiry") return <svg aria-hidden="true" {...p}><path d="M4 5h16v11H9l-5 4z" /></svg>;
  if (k === "alert") return <svg aria-hidden="true" {...p}><path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z" /><path d="M10 20a2 2 0 004 0" /></svg>;
  if (k === "chathide") return <svg aria-hidden="true" {...p}><path d="M5 4h14a2 2 0 012 2v9a2 2 0 01-2 2h-8l-5 4v-4H5a2 2 0 01-2-2V6a2 2 0 012-2z" /><path d="M7.5 9h9M7.5 12.5h6" /></svg>;
  if (k === "hotspot") return <svg aria-hidden="true" {...p}><rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 2.5" /><path d="M12 9v6M9 12h6" /></svg>;
  if (k === "reload") return <svg aria-hidden="true" {...p}><path d="M20 11a8 8 0 00-14.3-4.9L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0014.3 4.9L20 16" /><path d="M20 20v-4h-4" /></svg>;
  return <svg aria-hidden="true" {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>;
};
// 닉네임 뒤 표시 — 금색 왕관(총관리자) / 분홍 왕관 / R 동그라미(채팅 관리자). 우리 가게 표시라 직접 그림.
function ChatBadge({ badge, palette }: { badge: LiveChatMessage["badge"]; palette?: ReturnType<typeof notificationPresentation> }) {
  if (!badge) return null;
  if (badge === "bot") {
    // 루루동이AI — 손님 글과 헷갈리지 않게 파란 「AI」 표시
    return <span aria-label="루루동이 자동 안내" style={{ display: "inline-flex", alignItems: "center", verticalAlign: "0.1em", margin: "0 4px 0 4px", height: "1.15em", padding: "0 0.35em", borderRadius: "9999px", background: palette?.badge || "#3B82F6", color: palette?.ink || "#FFFFFF", fontSize: "0.72em", fontWeight: 800, textShadow: "none", lineHeight: 1 }}>AI</span>;
  }
  const st = { display: "inline-block", verticalAlign: "-0.18em", margin: "0 4px 0 2px", width: "1.15em", height: "1.15em", flexShrink: 0 } as const;
  if (badge === "mod") {
    return (
      <svg aria-label="채팅 관리자" role="img" viewBox="0 0 20 20" style={st}>
        <circle cx="10" cy="10" r="9" fill="#E8587A" stroke="#FFFFFF" strokeWidth="1.2" />
        <text x="10" y="14.4" textAnchor="middle" fontSize="12" fontWeight="800" fill="#FFFFFF" fontFamily="sans-serif">R</text>
      </svg>
    );
  }
  const fill = badge === "crown_pink" ? "#FF7EB0" : "#F5C242";
  return (
    <svg aria-label="총관리자" role="img" viewBox="0 0 20 20" style={st}>
      <path d="M2 14.5 L3 5.5 L7 9.5 L10 3.5 L13 9.5 L17 5.5 L18 14.5 Z" fill={fill} stroke="#000000" strokeOpacity="0.35" strokeWidth="0.8" />
      <rect x="2" y="15" width="16" height="2.4" rx="0.6" fill={fill} />
    </svg>
  );
}
// 닉네임 앞 동그란 사진 — 카카오 프로필 사진, 없거나 못 불러오면 닉네임 첫 글자(그 사람 색)
// 글자를 상자 없이 영상 위에 바로 — 어떤 화면에서도 읽히게 진한 그림자
// [08:50 사장님 「닉네임 흐리멍텅·블러 같다」] 번지는 그림자 대신 1px 또렷한 테두리 그림자
// [09:08 사장님 「밝은 배경에서 흐리멍텅」] 번지는 그림자 대신 또렷한 1px 테두리 + 아래 옅은 그림자
// [12:41 사장님 「유튜브 글씨는 깔끔한데 우리는 도트 폰트처럼 거칠다」] 원인: 위·아래·좌·우 1px 딱딱한 그림자 4개가 글자 가장자리를 계단처럼 깎음
//   → 유튜브 앱처럼 테두리 없이 부드러운 그림자 한 겹(가장자리 그대로 매끈) + 아래로 살짝
// [12:49 사장님 「뒤에 물체 없으면 블러 같다」] 3px 번짐을 빼고 얇은 그림자 두 겹만(글자 둘레가 뿌옇게 안 보이게)
// 유튜브 캡처 확대: 글자 아래에 아주 얇은 어두운 테두리만(번짐 거의 없음) → 같은 정도로
// [2026-12-30 11:02 사장님 「채팅글 잘 보이게」] 밝은 벽·비닐 위에서도 읽히게 가까운 그림자를 진하게 + 옅은 번짐(글 상자는 방송을 가려서 안 씀)
const CHAT_TEXT_SHADOW = "0 1px 2px rgba(0,0,0,0.85), 0 0 5px rgba(0,0,0,0.55)";
// 닉네임 연한 색 — 사람 색(#RRGGBB)을 흰색과 반쯤 섞음(파스텔). 모르는 값이면 흐린 흰색
function softNickColor(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "rgba(255,255,255,0.8)";
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * 0.45);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}
// 유튜브 앱 글꼴 = 안드로이드 Roboto + 한글 Noto Sans CJK(시스템), 아이폰 시스템 글꼴 — 같은 글꼴을 이 화면에 지정(웹 글꼴 내려받기 없음)
const LIVE_FONT = 'Roboto, "Noto Sans CJK KR", "Noto Sans KR", -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const IconClose = ({ color = "#111111" }: { color?: string }) => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
);

// 채팅 설정(이 폰에만 기억) — 글자 크기·굵게·채팅창 높이
type ChatView = { size: "base" | "mid" | "big"; bold: boolean; height: "base" | "low" | "high" };
const CHAT_VIEW_KEY = "ruru_live_chat_view_v1";
const CHAT_VIEW_DEFAULT: ChatView = { size: "base", bold: false, height: "base" };
// [2026-11-10 04:09] 기본 15px — 유튜브 앱 채팅 글자와 비슷하게(사장님 「유튜브랑 비슷하게」)
// [08:39 사장님 「유튜브 라이브 채팅과 글자 크기·굵기·줄 간격·여백 모두 같게」] 유튜브 앱 라이브 채팅 기준: 글자 14 · 줄 높이 20 · 줄 사이 8 · 사진 24 · 사진과 이름 사이 12 · 닉네임·글은 사람마다 정해진 색(08:50 다시)
const CHAT_SIZES: Record<ChatView["size"], string> = { base: "14px", mid: "16px", big: "18px" };
const CHAT_LINE_H: Record<ChatView["size"], string> = { base: "20px", mid: "22px", big: "25px" };
const CHAT_HEIGHTS: Record<ChatView["height"], string> = { base: "24dvh", low: "14dvh", high: "36dvh" };
// 우리 재생 막대(유튜브 막대 대신) — 위치·길이는 유튜브가 보내 주는 재생 정보, 옮기기는 seekTo 명령
function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
type SeekFunc = "playVideo" | "pauseVideo" | "seekTo";
function LiveSeekControls(props: { getPos: () => { t: number; d: number; playing: boolean; live: boolean; atLiveHead: boolean | null }; send: (func: SeekFunc, args?: unknown[]) => void; onHold: (hold: boolean) => void }) {
  const { getPos, send, onHold } = props;
  const [pos, setPos] = useState(() => getPos());
  const [drag, setDrag] = useState<number | null>(null); // 끄는 중 위치(0~1)
  const pending = useRef<{ t: number; until: number; playing?: boolean } | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const getPosRef = useRef(getPos);
  useEffect(() => { getPosRef.current = getPos; });
  useEffect(() => {
    const tick = () => {
      const p = getPosRef.current();
      const pd = pending.current;
      if (pd && Date.now() < pd.until) setPos({ ...p, t: pd.t >= 0 ? pd.t : p.t, playing: pd.playing ?? p.playing });
      else { pending.current = null; setPos(p); }
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, []);
  const hasDur = pos.d > 0;
  const frac = drag != null ? drag : hasDur ? Math.min(1, Math.max(0, pos.t / pos.d)) : 0;
  const shownT = drag != null && hasDur ? drag * pos.d : pos.t;
  const seekTo = (t: number) => {
    const target = Math.max(0, hasDur ? Math.min(t, pos.live ? pos.d : pos.d - 1) : t);
    send("seekTo", [target, true]);
    pending.current = { t: target, until: Date.now() + 1500 };
    setPos((p) => ({ ...p, t: target }));
  };
  const fracAt = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? Math.min(1, Math.max(0, (clientX - r.left) / r.width)) : 0;
  };
  const togglePlay = () => {
    const next = !pos.playing;
    send(next ? "playVideo" : "pauseVideo");
    pending.current = { t: -1, until: Date.now() + 1500, playing: next };
    setPos((p) => ({ ...p, playing: next }));
  };
  const behind = pos.live && hasDur ? pos.d - shownT : 0;
  const atLiveHead = drag != null ? behind < LIVE_EDGE_TOLERANCE_SECONDS : (pos.atLiveHead ?? (behind < LIVE_EDGE_TOLERANCE_SECONDS));
  const rightText = pos.live ? (atLiveHead ? "실시간" : `-${fmtTime(behind)}`) : hasDur ? fmtTime(pos.d) : "";
  const roundBtn = (size: number) => ({ width: `${size}px`, height: `${size}px`, borderRadius: "9999px", border: "none", background: "rgba(0,0,0,0.45)", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0, pointerEvents: "auto" as const });
  return (
    <div
      onPointerDown={() => onHold(true)}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      style={{ position: "absolute", left: 0, right: 0, top: 0, height: "calc(100% - 84px - env(safe-area-inset-bottom))", pointerEvents: "none", zIndex: 3 }}
    >
      {/* 가운데 — 10초 뒤로 · 멈춤/재생 · 10초 앞으로 */}
      <div style={{ position: "absolute", left: 0, right: 0, top: "50%", transform: "translateY(-50%)", display: "flex", justifyContent: "center", alignItems: "center", gap: "40px", pointerEvents: "none" }}>
        <button type="button" aria-label="10초 뒤로" onClick={() => seekTo(pos.t - 10)} style={roundBtn(52)}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><text x="12" y="15.5" textAnchor="middle" fontSize="7" fill="#FFFFFF" stroke="none" fontWeight="700">10</text></svg>
        </button>
        <button type="button" aria-label={pos.playing ? "멈춤" : "재생"} onClick={togglePlay} style={roundBtn(68)}>
          {pos.playing ? (
            <svg width="30" height="30" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
          ) : (
            <svg width="30" height="30" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
          )}
        </button>
        <button type="button" aria-label="10초 앞으로" onClick={() => seekTo(pos.t + 10)} style={roundBtn(52)}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 4v5h-5" /><text x="12" y="15.5" textAnchor="middle" fontSize="7" fill="#FFFFFF" stroke="none" fontWeight="700">10</text></svg>
        </button>
      </div>
      {/* 아래 — 시간 + 막대(끌어서 옮김) */}
      {hasDur ? (
        <div style={{ position: "absolute", left: "16px", right: "16px", bottom: "12px", pointerEvents: "none" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px", fontWeight: 600, color: "#FFFFFF", textShadow: "0 1px 2px rgba(0,0,0,0.8)", fontVariantNumeric: "tabular-nums", marginBottom: "2px" }}>
            <span>{fmtTime(shownT)}</span>
            <span style={{ color: pos.live && atLiveHead ? "#FF4E45" : "#FFFFFF" }}>{rightText}</span>
          </div>
          <div
            ref={trackRef}
            role="slider"
            aria-label="재생 위치"
            aria-valuemin={0}
            aria-valuemax={Math.round(pos.d)}
            aria-valuenow={Math.round(shownT)}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(fracAt(e.clientX)); }}
            onPointerMove={(e) => { if (drag != null) setDrag(fracAt(e.clientX)); }}
            onPointerUp={(e) => { const f = drag != null ? drag : fracAt(e.clientX); setDrag(null); seekTo(f * pos.d); }}
            onPointerCancel={() => setDrag(null)}
            style={{ position: "relative", height: "36px", touchAction: "none", pointerEvents: "auto", cursor: "pointer" }}
          >
            <div style={{ position: "absolute", left: 0, right: 0, top: "16px", height: drag != null ? "6px" : "4px", marginTop: drag != null ? "-1px" : 0, borderRadius: "9999px", background: "rgba(255,255,255,0.35)" }} />
            <div style={{ position: "absolute", left: 0, top: "16px", width: `${frac * 100}%`, height: drag != null ? "6px" : "4px", marginTop: drag != null ? "-1px" : 0, borderRadius: "9999px", background: "#FF0033" }} />
            <div style={{ position: "absolute", left: `${frac * 100}%`, top: "18px", width: drag != null ? "20px" : "14px", height: drag != null ? "20px" : "14px", transform: "translate(-50%, -50%)", borderRadius: "9999px", background: "#FF0033" }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function readChatView(): ChatView {
  try {
    const o = JSON.parse(window.localStorage.getItem(CHAT_VIEW_KEY) || "{}") as Partial<ChatView>;
    return {
      size: o.size === "mid" || o.size === "big" ? o.size : "base",
      bold: o.bold === true,
      height: o.height === "low" || o.height === "high" ? o.height : "base",
    };
  } catch { return CHAT_VIEW_DEFAULT; }
}

// 맨 아래 동그란 버튼(그림 + 아래 글자) — 오늘만셀러처럼
function BarBtn(props: { label: string; badge?: number; badgeRed?: boolean; onClick: () => void; children: ReactNode }) {
  const n = props.badge || 0;
  return (
    <button type="button" data-tour={props.label === "주문서" ? "cart" : undefined} onClick={props.onClick} aria-label={n > 0 ? `${props.label} ${n}개` : props.label} style={{ flexShrink: 0, width: "44px", padding: 0, border: "none", background: "transparent", color: "#FFFFFF", fontFamily: "inherit", display: "flex", flexDirection: "column", alignItems: "center", gap: "4px", cursor: "pointer" }}>
      <span style={{ position: "relative", width: "40px", height: "40px", borderRadius: "9999px", background: "rgba(255,255,255,0.14)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        {props.children}
        {n > 0 ? (
          <span aria-hidden="true" style={{ position: "absolute", top: "-6px", right: "-8px", minWidth: "20px", height: "20px", padding: "0 5px", boxSizing: "border-box", borderRadius: "9999px", background: props.badgeRed ? "#D30005" : "#FFFFFF", color: props.badgeRed ? "#FFFFFF" : "#111111", fontSize: "13px", fontWeight: 700, lineHeight: "20px", textAlign: "center" }}>{n > 99 ? "99+" : n}</span>
        ) : null}
      </span>
      <span style={{ fontSize: "13px", fontWeight: 600, lineHeight: 1 }}>{props.label}</span>
    </button>
  );
}

function IconEyeSmall({ size = 14, color = "#FFFFFF" }: { size?: number; color?: string }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
}

// [2026-11-15 06:09 사장님 「원본영상 절대 건들지 말 것」] 자르기·키우기 없음 — 영상은 원본 그대로. 유튜브 공유·로고는 워터마크 그림이 덮음.
const YT_EDGE_CROP = 0;

export default function LiveWatchView(props: Props) {
  // Live view splits by available width, including unfolded foldables and landscape phones.
  const isDesktop = useIsDesktop(720);
  // [2026-11-12] 관리자 유튜브 채팅창 나란히 — 넓은 PC(1024↑)에서만
  const isWidePc = useIsDesktop(1024);
  // 이 화면이 열려 있는 동안 접속 신호에 «방송 보는 중» 표식(닫히면 다음 신호에서 빠짐)
  useEffect(() => { setLiveWatching(true); return () => setLiveWatching(false); }, []);
  const { videoId, title, paused, pausedText, pinned, items, cartCount, cartTotalText, orderToasts } = props;
  useEffect(() => {
    if (props.broadcastId && videoId) void loadProductIntroCatalog(props.broadcastId, videoId).catch(() => {});
  }, [props.broadcastId, videoId]);
  const noticeBadge = props.menu?.find((m) => m.key === "notice")?.badge || 0;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [soundPromptDone, setSoundPromptDone] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [listMode, setListMode] = useState<"all" | "featured">("all");
  useEffect(() => { setListOpen(false); setListMode("all"); setQuery(""); }, [props.broadcastId]);
  // [11/12 사장님 「위젯은 바로 바뀌는데 카드는 간헐적으로 다름」] 영상은 몇 초 늦게 보이는데 카드는 지금 시각으로 돌아 앞서 나갔다.
  // 유튜브가 알려 주는 «지금 보는 장면이 들어온 시각»(ingestionTime)으로 늦은 만큼 카드 시계도 늦춘다.
  const [streamDelayMs, setStreamDelayMs] = useState(0);
  const liveFeatured = useLiveFeaturedProducts(props.broadcastId || "", items, props.widgetEnabled !== false, streamDelayMs);
  const [replayListSnapshot, setReplayListSnapshot] = useState<LiveWatchItem[] | null>(null);
  // [2026-11-13 00:46 사장님 「별로인 작동 방식이면 수정보완」] 담아도 상품 목록은 그대로(검색어·보던 자리 유지) — 여러 개 담는 손님이
  //   매번 「상품」을 다시 누르지 않게. 담은 게 있으면 목록 맨 아래 검정 「주문서 보기 · N개」 버튼. (11/12 «담으면 방송 화면으로» 대체)
  // 폰 «뒤로» → 사이트에서 나가지 말고 상품 목록만 닫힘(옵션 창과 같은 방문 기록 규칙).
  useCustomerOverlayClose({ open: listOpen, onClose: () => setListOpen(false) });
  // [2026-11-12] 빈 주문서 「방송 상품 보기」 → 상품 목록 열기
  useEffect(() => {
    const open = () => { setQuery(""); setListMode("all"); setListOpen(true); };
    window.addEventListener("ruru-live-open-list", open);
    return () => window.removeEventListener("ruru-live-open-list", open);
  }, []);
  const openProductList = (mode: "all" | "featured") => {
    setReplayListSnapshot(mode === "featured" && replayFeatured.replay ? [...featured.products] : null);
    setQuery(""); setListMode(mode); setListOpen(true);
  };
  const [query, setQuery] = useState("");
  // [2026-11-12 그립 참고] 상품 목록 창 「구매 가능만」 — 품절 숨김(이 화면만, 저장 안 함)
  const [buyableOnly, setBuyableOnly] = useState(false);
  // [2026-11-29 사장님] 상품 목록 사진 누르면 크게 보기
  const [zoomImg, setZoomImg] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  // 영상을 누르면 유튜브 막대(돌려보기)가 나온다. 막대가 우리 위·아래 띠·채팅에 안 가리게 영상 칸을 띠 사이에만 둔다.
  const embedSrc = useMemo(() => youtubeEmbedUrl(videoId, typeof window !== "undefined" ? window.location.origin : undefined, { controls: false }), [videoId]);

  useEffect(() => { setGuideOpen(!readGuideSeen()); }, []);
  // [2026-11-29 사장님 01:56] 주문 이력이 없는 손님은 방송 화면에 들어올 때마다 한 번 자동으로(건너뛰기 가능)
  const guideAutoShown = useRef(false);
  useEffect(() => {
    if (props.showGuideOnEnter && !guideAutoShown.current) { guideAutoShown.current = true; setGuideOpen(true); }
  }, [props.showGuideOnEnter]);
  // [2026-12-05 셀빗 참고] 입장 전 필독 공지 — 아래에서 올라오고 「라이브 입장하기」로 닫음. 본 표시는 이 브라우저에만(방송 번호 + 문구 지문).
  //   열려 있는 동안 주문 방법 안내·소리 켜기 안내는 기다린다(겹치지 않게). 표시 전용 — 주문·돈 무관.
  const entryText = String(props.entryNotice ?? "").trim();
  const entrySeenKey = `ruru_live_entry_seen:${props.broadcastId || ""}`;
  const entryStamp = useMemo(() => { let h = 0; for (let i = 0; i < entryText.length; i += 1) h = (h * 31 + entryText.charCodeAt(i)) | 0; return `${entryText.length}:${h}`; }, [entryText]);
  const [entryOpen, setEntryOpen] = useState(false);
  useEffect(() => {
    if (!entryText || !props.broadcastId) { setEntryOpen(false); return; }
    let seen = "";
    try { seen = window.localStorage.getItem(entrySeenKey) || ""; } catch { seen = ""; }
    setEntryOpen(seen !== entryStamp);
  }, [entryText, entryStamp, entrySeenKey, props.broadcastId]);
  const closeEntry = () => { try { window.localStorage.setItem(entrySeenKey, entryStamp); } catch { /* 저장 못 해도 이번엔 닫힘 */ } setEntryOpen(false); };
  useCustomerOverlayClose({ open: entryOpen, onClose: closeEntry });
  const onGuideOpenChange = props.onGuideOpenChange;
  useEffect(() => { onGuideOpenChange?.(guideOpen || entryOpen); }, [guideOpen, entryOpen, onGuideOpenChange]);
  // 방송 화면이 떠 있는 동안 뒤 쇼핑몰 화면이 밀려 올라오지 않게(폰에서 꾹 눌러 올리면 아래 메뉴가 튀어나오던 것)
  //   [04:47 근본 수정] 예전엔 html·body 글자 칸(style.overflow)에 직접 hidden 을 넣고 닫을 때 «넣기 전 값»으로 되돌렸는데,
  //   접속 차단 확인(CustomerAccessBlockGuard)도 같은 칸을 잠갔다 풀어서 순서가 엇갈리면 닫은 뒤 «hidden»이 되살아나 스크롤이 안 됐다.
  //   이제 칸은 안 건드리고, 방송 화면 안에 넣은 <style> 한 줄로만 잠금 → 방송 화면이 사라지면 잠금도 같이 사라짐.
  // ── 사이트 채팅 ──
  const chat = props.chat ?? null;
  const [operatorMode, setOperatorMode] = useState(true);
  const viewCanManage = Boolean(operatorMode && chat?.canManage);
  // [2026-12-09 사장님] 방송 접수 — 총관리자 + «방송 접수» 권한 회원(동쓰)
  const viewCanAccept = Boolean(viewCanManage || (operatorMode && chat?.canAccept));
  const [clearingChatScreen, setClearingChatScreen] = useState(false);
  // [2026-12-09 사장님 00:19 「실무에서 쓰기 쉽게」] 되돌리기 어려운 버튼이라 채팅 머리에서 빼고 ⋯ 더보기 안으로
  const clearChatScreen = async () => {
            if (!props.broadcastId || !(await showAdminConfirm('채팅 기록은 지워지지 않고, 새 채팅은 그대로 보여요.', { title: '지금까지 채팅을 모든 화면에서 숨길까요?', confirmText: '숨기기', tone: 'warning' }))) return;
            setClearingChatScreen(true);
            try {
              const r = await fetch('/api/live-chat/clear-screen', {
                method: 'POST',
                headers: {'Content-Type': 'application/json', ...chatIdentityHeaders()},
                body: JSON.stringify({bc: props.broadcastId}),
              });
              const j = await r.json().catch(() => ({}));
              setChatHint(j.message || (r.ok ? '채팅 화면을 비웠어요.' : '채팅 화면을 비우지 못했어요.'));
            } catch { setChatHint('네트워크 오류로 채팅 화면을 비우지 못했어요.'); }
            finally { setClearingChatScreen(false); }
  };
  const viewerMode = Boolean(chat?.canManage && !operatorMode);
  // [2026-11-29 사장님] 관리자 단축키 ⌥N(윈도우 Alt+N) = 상품 등록 창. 맥 Option+N 은 글자(˜)가 되므로 e.code 로 본다.
  const openProductFormRef = useRef(props.onOpenProductForm);
  openProductFormRef.current = props.onOpenProductForm;
  useEffect(() => {
    if (!viewCanManage) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.code !== "KeyN" || !openProductFormRef.current) return;
      e.preventDefault();
      openProductFormRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewCanManage]);
  // Viewer preview must display the same public chat (including test actors).
  // Only staff-only command receipts and deleted entries remain hidden.
  // The [테스트] prefix is presentation-only and removed below, not the message.
  // [2026-12-07 16:57] 주요 채팅 / 실시간 채팅(유튜브처럼) — 주요 채팅이면 유튜브가 걸러 낸 유튜브 글만 숨김
  const ytChatMode = useYtChatMode(props.broadcastId || "");
  const hasYtRows = useMemo(() => (chat?.messages ?? []).some((m) => m.badge !== "bot" && (m.botRef || "").startsWith("yt:")), [chat?.messages]);
  // [2026-12-08 07:01 사장님 「과거 글을 다 볼 수 없네」] 관리자 — 이전 글 더 보기(방송 화면은 최근 80개만 들고 있음)
  const [olderChat, setOlderChat] = useState<{ bc: string; list: LiveChatMessage[]; more: boolean; loading: boolean }>({ bc: "", list: [], more: true, loading: false });
  const olderList = olderChat.bc === (props.broadcastId || "") ? olderChat.list : [];
  const loadOlderChat = async () => {
    const bc = props.broadcastId || "";
    const firstId = [...olderList, ...(chat?.messages ?? [])].filter(m => m.id < 1e12).reduce((a, m) => Math.min(a, m.id), Number.MAX_SAFE_INTEGER);
    if (!bc || !Number.isFinite(firstId) || firstId === Number.MAX_SAFE_INTEGER || olderChat.loading) return;
    setOlderChat(o => ({ ...(o.bc === bc ? o : { bc, list: [], more: true }), loading: true }));
    try {
      const r = await fetch(`/api/live-chat?bc=${encodeURIComponent(bc)}&before=${firstId}`, { cache: "no-store" });
      const p = await r.json().catch(() => null);
      const got: LiveChatMessage[] = Array.isArray(p?.messages) ? p.messages : [];
      setOlderChat(o => ({ bc, list: [...got, ...(o.bc === bc ? o.list : [])], more: Boolean(p?.more), loading: false }));
      if (!r.ok) setChatHint("이전 글을 못 불러왔어요.");
    } catch { setOlderChat(o => ({ ...o, loading: false })); setChatHint("이전 글을 못 불러왔어요."); }
  };
  const visibleChatMessages = useMemo(() => {
    const cur = chat?.messages ?? [];
    const curIds = new Set(cur.map(m => m.id));
    const merged = olderList.length ? [...olderList.filter(m => !curIds.has(m.id)), ...cur] : cur;
    const rows = merged.filter((m) => ytChatMode.show(m));
    if (!viewerMode) return rows;
    return rows.filter(m => !m.privateCommand && !m.deletedByAuthor);
  }, [chat?.messages, olderList, viewerMode, ytChatMode.show]);
  const [composeOpen, setComposeOpen] = useState(false);
  const manualChat = useManualAutomationChat(props.broadcastId || "", Boolean(chat?.canWrite && !viewerMode));
  // PC는 상시 입력칸. 폰 쓰기 창을 연 채 PC 폭으로 바뀌면 방문 기록도 기존 정리 절차로 되돌린다.
  useEffect(() => { if (isDesktop) setComposeOpen(false); setEmojiOpen(false); }, [isDesktop]);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const chatTapRef = useRef<{ x: number; y: number; t: number } | null>(null);
  // [04:55 사장님] 채팅 쓰는 중 폰 «뒤로» → 사이트에서 나가지 말고 쓰기 창만 닫고 방송 화면으로.
  //   쓰기 창을 열 때 방문 기록을 하나 쌓아 두고, 뒤로가 오면 그 기록만 지우며 창을 닫음.
  useEffect(() => {
    if (!composeOpen) return;
    try { window.history.pushState({ ...(window.history.state || {}), ruruCompose: 1 }, ""); } catch { return; }
    const onPop = () => setComposeOpen(false);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // 뒤로 말고 다른 방법(보내기·바깥 누르기)으로 닫았으면 쌓아 둔 기록을 치움
      try { if (window.history.state && window.history.state.ruruCompose) window.history.back(); } catch { /* 무시 */ }
    };
  }, [composeOpen]);
  // [2026-11-10 08:04 사장님 영상 「채팅 쓰면 순간 겹쳐지며 위아래로 올라갔다 내려감」] 원인 실측(영상 한 장씩):
  //   키보드가 뜨면 카톡 안 브라우저가 화면 높이를 줄여 채팅 줄·쉬는 중 글이 «찌그러져» 겹쳐 보이고, 키보드가 내려가는 동안 그게 보였다 «툭» 원래대로.
  //   [08:17 사장님 「보내기 누르니 방송 화면이 사라지고 소리만」] 처음엔 방송 화면 높이를 고정했는데(frozenH) 그 뒤 이 증상이 보고돼 되돌림.
  //   → 화면 크기는 브라우저 그대로 두고, 쓰기 창이 열린 동안·키보드가 다 내려갈 때까지(최대 0.8초) 채팅 줄·쉬는 중 글만 잠깐 숨겼다가 부드럽게 다시 보임.
  //   [08:31 사장님 「보내면 글자 튕김·스프링 느낌 그대로」] 채팅 줄을 숨겼다 다시 보이는 게 «깜빡·튕김»으로 보여 채팅 줄은 늘 그대로 두고,
  //   겹쳐 보이던 «쉬는 중 글»만 숨김(채팅은 아래에 붙어 키보드와 같이 내려감).
  const [settling, setSettling] = useState(false);
  // [08:52 사장님 「방송 화면 좌우 여백이 남아, 베젤처럼」] 키보드가 뜨면 화면 높이가 줄어 세로 영상이 높이에 맞춰 작아지고
  //   좌우에 검은 띠가 생겼음. → 영상(iframe)만 키보드 뜨기 전 높이를 유지(화면 틀은 그대로라 화면이 밀리지 않음) — 유튜브 앱처럼
  //   키보드가 영상 아래쪽을 덮을 뿐 영상 크기는 그대로.
  const videoBaseH = useRef(0);
  useEffect(() => {
    const keep = () => { if (!composeOpen && !settling) videoBaseH.current = window.innerHeight; };
    keep();
    window.addEventListener("resize", keep);
    return () => window.removeEventListener("resize", keep);
  }, [composeOpen, settling]);
  const freezeVideo = (composeOpen || settling) && videoBaseH.current > 0;
  useEffect(() => {
    if (composeOpen) { setSettling(true); return; }
    if (!settling) return;
    const vv = window.visualViewport;
    let start = 0;
    const done = () => {
      setSettling(false);
      // 키보드 때문에 문서가 밀려 있으면 제자리로(방송 화면이 화면 밖으로 밀린 채 남지 않게)
      try { if (window.scrollY !== 0) window.scrollTo(0, 0); } catch { /* 무시 */ }
    };
    const base = window.innerHeight;
    const check = () => { if (window.innerHeight > base + 40 || (vv && vv.height >= window.innerHeight - 4 && Date.now() - start > 250)) done(); };
    start = Date.now();
    const t = window.setTimeout(done, 800);
    window.addEventListener("resize", check);
    vv?.addEventListener("resize", check);
    return () => { window.clearTimeout(t); window.removeEventListener("resize", check); vv?.removeEventListener("resize", check); };
  }, [composeOpen, settling]);
  const [draft, setDraft] = useState("");
  // [2026-11-10] 이모티콘 — 입력칸 오른쪽 웃는 얼굴(쓸 수 있는 손님만) → 키보드 자리에 이모티콘 판
  const emojiItems = useMemo(() => chat?.emojis ?? [], [chat?.emojis]);
  const emojiMap = useMemo(() => emojiMapOf(emojiItems), [emojiItems]);
  const canEmoji = Boolean(chat?.canEmoji) && emojiItems.length > 0;
  // [2026-12-07] 유튜브 글 그림 이모지·프로필 사진(화면에 나온 것만, 채팅 뷰어와 같은 훅)
  const { emojiMap: ytEmojiMap, photos: ytPhotos, addEmojis: addYtEmojis } = useYtChatAssets(chat?.messages ?? []);
  // [2026-12-08 사장님 01:57 「관리자가 손님 페이지로 볼 때 유튜브 채팅창 그냥 다시 보이게」] 12/07 «가져오기 되면 유튜브 채팅창 숨김» 폐기 —
  //   관리자(채팅 관리 권한) 넓은 PC는 늘 [유튜브 채팅 | 사이트 채팅] 두 칸. 사이트 칸은 기본으로 유튜브에서 가져온 글을 빼서(왼쪽에 이미 있음)
  //   두 칸이 겹치지 않게, 「유튜브 글도 보기」로 켜면 같이(이 PC 기억 — 화면 편의값).
  // [2026-12-08 사장님 06:43] 방송 접수 목록 — 관리자 모드(사장님)만. 채팅 글에 마우스 올리면 「접수」, 위 「접수 N」 = 목록·주문서 맞춰 보기
  const [acceptOpen, setAcceptOpen] = useState(false);
  const accepts = useLiveAccepts(props.broadcastId, viewCanAccept, acceptOpen);
  // [2026-12-17] 접수 누르면 접수 창이 열리고 그 글의 «상품 적기» 칸이 바로 뜸
  const [acceptEditMid, setAcceptEditMid] = useState<number | null>(null);
  const acceptTodo = useMemo(() => accepts.items.filter((x) => (x.nickname || x.body) && (acceptStatus(x) === "wait" || acceptStatus(x) === "check")).length, [accepts.items]);
  const adminDual = Boolean(isWidePc && (viewCanManage || (!chat?.canManage && chat?.canQuickPhrases)) && videoId);
  const [siteShowYt, setSiteShowYtState] = useState(false);
  useEffect(() => { try { setSiteShowYtState(localStorage.getItem("ruru_site_chat_show_yt") === "1"); } catch { /* 무시 */ } }, []);
  const setSiteShowYt = (v: boolean) => { setSiteShowYtState(v); try { localStorage.setItem("ruru_site_chat_show_yt", v ? "1" : "0"); } catch { /* 무시 */ } };
  // [2026-12-07 01:17 사장님 「손님들도 그 이모지를 쓸 수 있게 · 탭으로 정렬」] 유튜브 기본 이모지 고르기 목록(순서·그림) — 처음 한 번
  const [ytPicker, setYtPicker] = useState<Array<{ name: string; url: string }>>([]);
  useEffect(() => {
    let stop = false;
    void fetch("/api/live-chat/emoji?yt=1&picker=1").then((r) => r.json()).then((j) => {
      if (stop || !j?.ok || !Array.isArray(j.picker)) return;
      const list = (j.picker as Array<{ name?: unknown; url?: unknown }>).filter((x) => typeof x?.name === "string" && typeof x?.url === "string").map((x) => ({ name: String(x.name), url: String(x.url) }));
      setYtPicker(list);
      if (list.length) addYtEmojis(Object.fromEntries(list.map((x) => [x.name, x.url])));
    }).catch(() => {});
    return () => { stop = true; };
  }, []);
  const canPickEmoji = canEmoji || ytPicker.length > 0;
  const [emojiTab, setEmojiTab] = useState<"ruru" | YtEmojiTab>("ruru");
  const shownEmojiTab: "ruru" | YtEmojiTab = !canEmoji && emojiTab === "ruru" ? "face" : emojiTab;
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiSearchWord, setEmojiSearchWord] = useState("");
  // [2026-11-13] 이모티콘은 입력칸 안 글 사이에 그림으로(여러 개·최대 5개) — 글은 «:이름:» 표식 그대로
  const composedDraft = draft.trim();
  // [14:42 사장님 영상 「이모티콘 넣고 입력칸 다시 누르면 화면 꺼짐」] 원인: 입력칸을 누르는 순간(포커스) 이모티콘 판이 사라져
  //   쓰기 창이 232px 낮아지고, 같은 손가락의 «클릭»이 그 자리(이제 바깥 어두운 곳)에 떨어져 창이 닫혔음.
  //   → 바깥 누르기로 닫는 건 «누르기 시작도 바깥»일 때만.
  const composeDownOnBackdrop = useRef(false);
  const [composeHint, setComposeHint] = useState("");
  const inputRef = useRef<ChatRichInputHandle | null>(null);
  const draftEmojiCount = canEmoji ? countEmojiTokens(composedDraft, emojiItems) : 0;
  // 커서 앞 글(추천 낱말 계산용)
  const [beforeCaretText, setBeforeCaretText] = useState("");
  const selectEmoji = (e: ChatEmoji, replaceTrigger = false) => {
    if (sending) return;
    const el = inputRef.current;
    if (!el) return;
    if (countEmojiTokens(draft, emojiItems) + 1 > EMOJI_MAX_PER_MSG) { setComposeHint(`이모티콘은 한 번에 ${EMOJI_MAX_PER_MSG}개까지예요.`); return; }
    const cut = replaceTrigger ? emojiTriggerLength(el.textBeforeCaret(), e) : 0;
    if (draft.length - cut + e.name.length + 2 > LIVE_CHAT_MAX_LEN) { setComposeHint("글이 너무 길어요."); return; }
    setComposeHint("");
    el.insertEmoji(e, cut);
    if (replaceTrigger) setEmojiSearchWord("");
  };
  // [2026-12-07] 유튜브 이모지 넣기 — 입력칸엔 그림, 보내는 글엔 «:이름:»(유튜브와 같은 이름 → 사이트·관리자 화면 모두 그림)
  const selectYtEmoji = (x: { name: string; url: string }) => {
    if (sending) return;
    const el = inputRef.current;
    if (!el) return;
    if (draft.length + x.name.length > LIVE_CHAT_MAX_LEN) { setComposeHint("글이 너무 길어요."); return; }
    if ((draft.match(/:[A-Za-z0-9_\-]{1,60}:/g) || []).length >= 10) { setComposeHint("유튜브 이모지는 한 번에 10개까지예요."); return; }
    setComposeHint("");
    el.insertEmoji({ id: "yt" + x.name, name: x.name.replace(/^:|:$/g, ""), url: x.url });
  };
  // Recommendations replace their trigger; the selected image stays separate from typed text.
  const [suggestHiddenFor, setSuggestHiddenFor] = useState("");
  const typedWord = canEmoji && (composeOpen || isDesktop) ? lastTypedWord(beforeCaretText) : "";
  const wordSuggests = typedWord ? suggestEmojis(typedWord, emojiItems) : [];
  const pickerWord = emojiSearchWord || typedWord;
  const pickerSuggests = pickerWord ? suggestEmojis(pickerWord, emojiItems) : [];
  const showSuggestRow = wordSuggests.length > 0 && !emojiOpen && typedWord !== suggestHiddenFor && draftEmojiCount < EMOJI_MAX_PER_MSG;
  const suggestRowRef = useRef<HTMLDivElement | null>(null);
  const [keyboardEmojiId, setKeyboardEmojiId] = useState<string | null>(null);
  const focusSuggestion = (index: number) => {
    const buttons = suggestRowRef.current?.querySelectorAll<HTMLButtonElement>("button");
    if (!buttons?.length) return;
    const button = buttons[(index + buttons.length) % buttons.length];
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const composingRef = useRef(false);
  const openCompose = (withEmoji: boolean) => {
    if (withEmoji) inputRef.current?.blur();
    setEmojiOpen(withEmoji && canPickEmoji); setComposeHint(""); if (!isDesktop) setComposeOpen(true);
  };
  useEffect(() => { if (!composeHint) return; const t = window.setTimeout(() => setComposeHint(""), 2500); return () => window.clearTimeout(t); }, [composeHint]);
  const [sending, setSending] = useState(false);
  const [chatHint, setChatHint] = useState("");
  const [cardOffLocal, setCardOffLocal] = useState<{ bc: string; off: boolean } | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  // [2026-11-29 사장님] 영상 속 위젯 자리 누름 칸 — 관리자가 맞춘 위치(저장 직후엔 이 화면 값 먼저)
  const [hotspotLocal, setHotspotLocal] = useState<{ v: WidgetHotspot | null } | null>(null);
  const [hotspotEdit, setHotspotEdit] = useState<WidgetHotspot | null>(null);
  const [hotspotBusy, setHotspotBusy] = useState(false);
  const hotspotDrag = useRef<{ mode: "move" | "size"; px: number; py: number; start: WidgetHotspot } | null>(null);
  const featuredChangedAt = useRef(0);
  // [2026-11-27 사장님] 가위바위보 게임 뺌(11/12 이후 사용 0) — 방송 보는 손님마다 10초마다 묻던 게임 상태 조회도 끔
  const rps = useRpsGame(false, false);
  const [rpsAdminOpen, setRpsAdminOpen] = useState(false);
  const [rpsLaunchKey, setRpsLaunchKey] = useState<string | null>(null);
  const rpsSetupKey = `${rps.state?.id ?? 'none'}:${rps.state?.revision ?? 0}`;
  const rpsShowSetup = rpsLaunchKey === rpsSetupKey;
  const rpsActive = (!!rps.state?.id && rps.state.status !== 'closed' && (!rps.state.broadcastId || rps.state.broadcastId === props.broadcastId)) || (rpsShowSetup && rps.admin && !!rps.setup?.revision && (!rps.state?.id || rps.state.status === 'closed'));
  const rpsOverlayRef = useRef<HTMLDivElement>(null);
  const [rpsOverlayBottom, setRpsOverlayBottom] = useState(0);
  useEffect(() => {
    if (!rpsActive || isDesktop || !rpsOverlayRef.current) return;
    const box = rpsOverlayRef.current;
    const measure = () => setRpsOverlayBottom(Math.ceil(box.offsetTop + box.offsetHeight));
    const observer = new ResizeObserver(measure);
    observer.observe(box); if (box.parentElement) observer.observe(box.parentElement);
    window.addEventListener('resize', measure); measure();
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [rpsActive, isDesktop]);
  useEffect(() => {
    try { if (sessionStorage.getItem('ruru-rps-admin-return') === '1') { sessionStorage.removeItem('ruru-rps-admin-return'); queueMicrotask(() => setRpsAdminOpen(true)); } } catch {}
  }, []);
  const [moreOpen, setMoreOpen] = useState(false);
  const [focus, setFocus] = useState(false);
  // [2026-11-26 VER3 시안 LiveXmas] 손님 화면 테마가 겨울이면 아래 줄만 크리스마스 색(영상·채팅은 그대로)
  const [season, setSeason] = useState<"" | "winter" | "newyear">("");
  const xmas = season === "winter";
  const newYear = season === "newyear"; // [2026-12-27] 새해 테마 — 아래 줄 보랏빛 남색 + 폰은 그 위 한 줄에 「새해까지 D-5」
  useEffect(() => {
    const root = typeof document !== "undefined" ? document.documentElement : null;
    if (!root?.dataset) return;
    const read = () => { const t = root.dataset.ruruTheme; setSeason(t === "winter" || t === "newyear" ? t : ""); };
    read();
    if (typeof MutationObserver === "undefined") return;
    const mo = new MutationObserver(read);
    mo.observe(root, { attributes: true, attributeFilter: ["data-ruru-theme"] });
    return () => mo.disconnect();
  }, []);
  const [chatViewOpen, setChatViewOpen] = useState(false);
  const [installHintOpen, setInstallHintOpen] = useState(false);
  // [2026-11-13] 폰 «뒤로» → 사이트에서 나가지 않고 열려 있는 창만 닫힘(상품 목록과 같은 규칙)
  useCustomerOverlayClose({ open: moreOpen, onClose: () => setMoreOpen(false) });
  useCustomerOverlayClose({ open: chatViewOpen, onClose: () => setChatViewOpen(false) });
  useCustomerOverlayClose({ open: installHintOpen, onClose: () => setInstallHintOpen(false) });
  const [chatView, setChatView] = useState<ChatView>(CHAT_VIEW_DEFAULT);
  const [standalone, setStandalone] = useState(false);
  useEffect(() => {
    setChatView(readChatView());
    try { setStandalone(window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true); } catch { /* 무시 */ }
  }, []);
  const updateChatView = (patch: Partial<ChatView>) => {
    setChatView((prev) => {
      const next = { ...prev, ...patch };
      try { window.localStorage.setItem(CHAT_VIEW_KEY, JSON.stringify(next)); } catch { /* 기억 못 해도 지금 화면엔 적용 */ }
      return next;
    });
  };
  // 앱 설치 — 설치 창을 띄울 수 있으면 바로(PWAInstallBanner 가 모아 둔 것), 아니면 방법 안내
  const installApp = async () => {
    // [2026-11-10 04:09] 카톡 채널에서 연 화면(카톡 안 브라우저)은 앱 설치가 안 됨 → 폰 기본 브라우저(크롬·삼성인터넷·사파리)로 이 화면을 열어 줌.
    //   거기서 다시 「앱 설치」를 누르면 설치 창이 뜬다. (카카오가 제공하는 주소 kakaotalk://web/openExternal)
    if (isKakaoInAppBrowser(navigator.userAgent)) {
      openOrderInExternalBrowser("/order", true); // 로그인 정보 같이 넘김 + 넘어가자마자 「설치하기」 창 → 다시 로그인 안 해도 됨
      return;
    }
    const w = window as unknown as { __ruruPwaPrompt?: { prompt: () => void; userChoice: Promise<unknown> } | null };
    const ev = w.__ruruPwaPrompt;
    if (ev) {
      try { ev.prompt(); await ev.userChoice; w.__ruruPwaPrompt = null; return; } catch { /* 아래 안내로 */ }
    }
    setInstallHintOpen(true);
  };
  // 공유 — 폰 공유 창(카톡 등), 안 되면 주소 복사
  const shareLive = async () => {
    const url = `${window.location.origin}/order`;
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string; url?: string }) => Promise<void> };
    if (typeof nav.share === "function") {
      try { await nav.share({ title: "루루동이 라이브", text: `${title || "루루동이 라이브"} 방송 중이에요`, url }); return; } catch { return; }
    }
    try { await navigator.clipboard.writeText(url); setChatHint("주소를 복사했어요. 카톡에 붙여 넣어 보내 주세요."); } catch { setChatHint(url); }
  };
  const [modTarget, setModTarget] = useState<LiveChatMessage | null>(null);
  const [chatMenu, setChatMenu] = useState<{ message: LiveChatMessage; x: number; y: number; canManage: boolean } | null>(null);
  useEffect(() => {
    if (!chat?.canReviewDeleted) setChatMenu(prev => prev?.message.deletedByAuthor ? null : prev);
  }, [chat?.canReviewDeleted]);
  const chatMenuFocus = useRef<HTMLElement | null>(null);
  const closeChatMenu = () => {
    setChatMenu(null);
    chatMenuFocus.current?.focus({ preventScroll: true });
  };
  const openChatMenu = (message: LiveChatMessage, x: number, y: number, canManage: boolean) => {
    endPress();
    // 폰의 길게 누르기 뒤 contextmenu가 따라와도 관리 창 위에 복사 창을 겹치지 않는다.
    if (canManage && (!isDesktop || modTarget)) {
      setModTarget(message);
      setBanConfirm(false);
      setChatMenu(null);
      return;
    }
    chatMenuFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setChatMenu({ message, x: Math.max(8, Math.min(x, window.innerWidth - 228)), y: Math.max(8, Math.min(y, window.innerHeight - 152)), canManage });
  };
  const copyChatMessage = async () => {
    if (!chatMenu) return;
    try {
      await navigator.clipboard.writeText(chatBodyAsText(chatMenu.message.body));
      setChatHint("채팅글을 복사했어요.");
    } catch {
      setChatHint("복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.");
    }
    closeChatMenu();
  };
  const [pinOpen, setPinOpen] = useState(false);
  const pinTextRef = useRef<HTMLSpanElement | null>(null);
  const [banConfirm, setBanConfirm] = useState(false);
  useCustomerOverlayClose({ open: !!modTarget, onClose: () => { setModTarget(null); setBanConfirm(false); } });
  const pressTimer = useRef<number | null>(null);
  const {open: greetOpen, dismiss: closeGreet} = useLiveGreeting(props.broadcastId || videoId, Boolean(chat?.canWrite));
  const [greetingAnchor, setGreetingAnchor] = useState<{afterId: number | null} | null>(null);
  useEffect(() => {
    if (!greetOpen) { setGreetingAnchor(null); return; }
    setGreetingAnchor(anchor => anchor ?? {afterId: chat?.messages.at(-1)?.id ?? null});
  }, [greetOpen, chat?.messages]);
  const chatRows = useMemo(
    () => (adminDual && !siteShowYt ? visibleChatMessages.filter((m) => !(m.badge !== "bot" && (m.botRef || "").startsWith("yt:"))) : visibleChatMessages),
    [adminDual, siteShowYt, visibleChatMessages],
  );
  const hasChat = chatRows.length > 0;
  const chatColorMap = useMemo(() => chatColors(chatRows), [chatRows]);
  // 80개 상한에서도 내용 변경·그림 로드·화면 크기를 추적. 사용자가 지난 글을 읽을 때만 멈춘다.
  const { boxRef: chatBoxRef, contentRef: chatContentRef, atBottom: chatAtBottom, followLatest: chatToBottom } = useChatAutoScroll(
    chatRows, `${isDesktop}:${focus}:${chatView.size}:${chatView.height}:${chatView.bold}:${viewerMode}:${siteShowYt}`,
    Boolean(chat && (hasChat || isDesktop || greetOpen)),
  );
  useEffect(() => {
    if (!chatHint) return;
    const t = window.setTimeout(() => setChatHint(""), 3000);
    return () => window.clearTimeout(t);
  }, [chatHint]);
  const [introManage, setIntroManage] = useState<string | null>(null);
  const [introChosen, setIntroChosen] = useState<string[]>([]);
  const productPickerOpen = Boolean(!manualChat.selected && viewCanManage && draft.trimStart().startsWith("/"));
  const sendChat = async (bodyOverride?: string, target?: ChatProductSelection) => {
    if (!chat || sending) return;
    const body = (bodyOverride ?? composedDraft).trim();
    if (!body) return;
    // Keep a batch selection visible until the server confirms it; retries retain the checks.
    const batch = target && "targets" in target;
    setSending(true);
    setComposeHint("");
    const previousDraft = draft, previousEmojiOpen = emojiOpen;
    if (!batch) { setDraft(""); setBeforeCaretText(""); setEmojiOpen(false); setComposeOpen(false); }
    // [2026-11-12 22:46 사장님] 인사하기 줄은 「보내기」를 눌러야만 사라짐 — 채팅을 써도 그대로
    const commandTarget = batch && target.mode === "replace" ? { ...target, intro: await introPlayer.capture() } : target;
    const r = await (manualChat.selected && !viewerMode && !batch
      ? manualChat.send(body, (text, identity) => chat.onSend(text, undefined, identity))
      : chat.onSend(body, commandTarget)).catch(() => ({ ok: false, message: "못 보냈어요. 다시 눌러 주세요." }));
    if (!r.ok && !batch) {
      setDraft(previousDraft); setEmojiOpen(previousEmojiOpen);
      if (!isDesktop) setComposeOpen(true);
    }
    if (r.ok && batch && target.mode === "replace" && props.broadcastId) {
      invalidateProductIntroCatalog(props.broadcastId, videoId);
      void loadProductIntroCatalog(props.broadcastId, videoId).catch(() => {});
    }
    setSending(false);
    // [2026-11-14 23:10 사장님] PC 에서 엔터로 보내면 입력칸이 잠깐 잠겨(readOnly) 커서가 빠졌음 → 보낸 뒤 입력칸에 커서를 다시 둠
    if (isDesktop && !batch) requestAnimationFrame(() => requestAnimationFrame(() => inputRef.current?.focus()));
    if (r.ok && r.message) setChatHint(r.message);
    if (batch) {
      if (r.ok) { setDraft(""); setComposeOpen(false); }
      else setComposeHint(r.message || "못 보냈어요. 선택을 유지했으니 다시 눌러 주세요.");
    } else if (!r.ok) { setChatHint(r.message || "못 보냈어요."); }
    return Boolean(r.ok);
  };
  // [2026-11-10 04:17 사장님] 화면 빈 곳(영상)을 누르면 «돌려보기 모드» — 채팅·카드가 흐려지고 손가락이 그대로 유튜브 막대로 감.
  //   영상은 유튜브 화면(다른 사이트)이라 누른 걸 직접 못 듣는다 → 누르면 그 화면으로 «포커스»가 넘어가는 순간(창 blur)을 보고 안다.
  //   4초 동안 더 안 누르면 원래대로. 다음 누름도 알아채려고 포커스를 우리 화면으로 바로 돌려 놓는다.
  //   [04:33 보정] 돌려보기 중 한 번 더 빈 곳을 누르면 바로 원래대로(유튜브 앱처럼). 막대를 끌거나 멈춤/재생을 누른 것과 구별하려고
  //   누른 뒤 1.2초 동안 재생 위치·상태가 «건너뛰었는지» 본다 — 건너뛰었으면 막대 조작(돌려보기 유지), 그대로면 빈 곳 누름(원래대로).
  // [09:22 사장님 「터치가 먹혔다 안 먹혔다 · 어두워지는데 재생바 안 나옴」] 원인: 유튜브 화면을 누른 걸 «포커스가 넘어갔는지»로
  //   짐작했고, 유튜브 막대는 유튜브가 따로 켜고 끄니(누를 때마다 켬/끔·3초 뒤 저절로 숨김) 우리 어두운 화면과 자주 어긋났음.
  //   이제 유튜브 막대는 끄고(controls=0), 영상 위 투명 판이 누름을 직접 받아 «우리 막대»(재생 위치·멈춤/재생·10초 앞뒤)를 띄움 → 늘 같이 움직임.
  //   한 번 누르면 켜짐, 다시 누르면 꺼짐, 3.5초 손 안 대면 꺼짐(멈춤 중엔 계속 보임).
  const [seekMode, setSeekMode] = useState(false);
  const seekTimer = useRef(0);
  const pausedRef = useRef(false);
  const clearSeekTimer = () => { if (seekTimer.current) { window.clearTimeout(seekTimer.current); seekTimer.current = 0; } };
  const restartSeekTimer = () => {
    clearSeekTimer();
    seekTimer.current = window.setTimeout(() => {
      seekTimer.current = 0;
      if (pausedRef.current) return; // 멈춤 중엔 막대 그대로
      setSeekMode(false);
    }, 3500);
  };
  const toggleSeek = () => {
    if (seekMode) { clearSeekTimer(); setSeekMode(false); return; }
    setSeekMode(true);
    restartSeekTimer();
  };
  useEffect(() => () => clearSeekTimer(), []);
  const sendGreet = async () => {
    if (!chat) return;
    closeGreet();
    const r = await (manualChat.selected && !viewerMode ? manualChat.send("👋", (text, identity) => chat.onSend(text, undefined, identity)) : chat.onSend("👋")).catch(() => ({ ok: false, message: "못 보냈어요." }));
    if (!r.ok) setChatHint(r.message || "못 보냈어요.");
  };
  const startPress = (m: LiveChatMessage) => {
    if (m.deletedByAuthor || m.privateCommand || (!chat?.canModerate && !chat?.ownIds?.includes(m.id))) return;
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      if (!viewerMode && chat?.canModerate) setModTarget(m);
      else openChatMenu(m, downAt.current?.x ?? 16, downAt.current?.y ?? window.innerHeight - 160, false);
    }, 500);
  };
  const endPress = () => { if (pressTimer.current) { window.clearTimeout(pressTimer.current); pressTimer.current = null; } };

  // ── 카톡 안 브라우저가 «페이지 스크롤»로 알아듣지 않게 ──
  //   손가락을 끌면 카톡 브라우저가 위 주소창·아래 ←→ 줄을 꺼내며 화면이 줄어들었다(사장님 영상 11/10 02:46).
  //   ①채팅 칸은 브라우저 스크롤 대신 우리가 직접 위아래로 움직인다(touchmove 막고 scrollTop 만 바꿈)
  //   ②그 밖의 방송 화면(위·아래 띠 등)도 끌기는 막는다 — 단 상품 목록처럼 원래 내려 보는 칸(data-live-scroll)은 그대로
  //   ③끌기 시작하면 길게 누르기(관리) 취소 — 올려 보다가 관리 창이 뜨지 않게
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bottomBarRef = useRef<HTMLDivElement | null>(null);
  const [bottomBarHeight, setBottomBarHeight] = useState<number | null>(null);
  const [sideGap, setSideGap] = useState(999);
  const videoAreaRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const bar = bottomBarRef.current;
    if (!bar || isDesktop) return;
    const measure = () => setBottomBarHeight(Math.ceil(bar.getBoundingClientRect().height));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    // 안쪽 여백만 바뀌어도(테마가 늦게 켜질 때) 다시 재게 border-box 로
    observer.observe(bar, { box: "border-box" });
    return () => observer.disconnect();
  }, [isDesktop]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let startY = 0;
    let startTop = 0;
    let inChat: HTMLElement | null = null;
    let moved = false;
    // [2026-11-10 04:09 사장님 「위아래로 훑을 때 딱딱 끊기고 부자연스러움」]
    //   손가락만큼만 움직이고 손을 떼면 바로 멈춰서 딱딱했다 → 손 뗄 때 빠르기를 재서 폰처럼 «미끄러지듯» 이어서 멈춤(관성).
    let lastY = 0;
    let lastT = 0;
    let velocity = 0; // 화면 px / ms (아래로 끌면 +)
    let raf = 0;
    const stopGlide = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
    const glide = (el: HTMLElement, v0: number) => {
      stopGlide();
      let v = v0;
      let prev = performance.now();
      const step = (now: number) => {
        const dt = Math.min(32, now - prev);
        prev = now;
        el.scrollTop -= v * dt;
        v *= Math.pow(0.95, dt / 16);
        const atEdge = el.scrollTop <= 0 || el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
        if (Math.abs(v) < 0.02 || atEdge) { raf = 0; return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      stopGlide();
      startY = t.clientY;
      lastY = t.clientY;
      lastT = e.timeStamp || performance.now();
      velocity = 0;
      moved = false;
      const box = chatBoxRef.current;
      inChat = box && e.target instanceof Node && box.contains(e.target) ? box : null;
      startTop = inChat ? inChat.scrollTop : 0;
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      const dy = t.clientY - startY;
      if (!moved && Math.abs(dy) > 8) { moved = true; endPress(); }
      if (inChat) {
        inChat.scrollTop = startTop - dy;
        const now = e.timeStamp || performance.now();
        const dt = now - lastT;
        if (dt > 0) velocity = 0.8 * ((t.clientY - lastY) / dt) + 0.2 * velocity;
        lastY = t.clientY;
        lastT = now;
        if (e.cancelable) e.preventDefault();
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target && target.closest("[data-live-scroll]")) return;
      if (e.cancelable) e.preventDefault();
    };
    const onEnd = (e: TouchEvent) => {
      if (!inChat || !moved) return;
      const now = e.timeStamp || performance.now();
      // 손을 멈췄다 뗐으면(0.1초 넘게 가만) 미끄러지지 않음
      if (now - lastT > 100 || Math.abs(velocity) < 0.1) return;
      glide(inChat, Math.max(-4, Math.min(4, velocity)));
    };
    root.addEventListener("touchstart", onStart, { passive: true });
    root.addEventListener("touchmove", onMove, { passive: false });
    root.addEventListener("touchend", onEnd, { passive: true });
    root.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      stopGlide();
      root.removeEventListener("touchstart", onStart);
      root.removeEventListener("touchmove", onMove);
      root.removeEventListener("touchend", onEnd);
      root.removeEventListener("touchcancel", onEnd);
    };
  }, []);
  const moderate = async (action: LiveChatAction) => {
    if (!chat || !modTarget) return;
    if (action === "ban" && !banConfirm) { setBanConfirm(true); return; }
    const id = modTarget.id;
    setModTarget(null);
    setBanConfirm(false);
    const r = await chat.onModerate(id, action).catch(() => ({ ok: false, message: "처리 못 했어요." }));
    setChatHint(r.message || (r.ok ? "처리했어요." : "처리 못 했어요."));
  };

  // [2026-11-10 사장님 「방송 화면 닫고 나오면 스크롤 안 먹힘」] 여기 있던 두 번째 body 잠금은 지움 —
  //   위 잠금(html·body)과 겹쳐 닫을 때 «잠긴 값»으로 되돌려 쇼핑몰 화면 스크롤이 계속 막혔다. 잠금은 위 하나만.

  const sendToPlayer = (cmd: string) => {
    try { iframeRef.current?.contentWindow?.postMessage(cmd, "https://www.youtube.com"); } catch { /* 플레이어 준비 전이면 무시 */ }
  };
  // 유튜브 자막 끄기 명령 묶음(자막 모듈 내리기 + 자막 언어 비우기). 실패해도 무시.
  const ccOffAt = useRef(0);
  const captionsOff = () => {
    sendToPlayer(JSON.stringify({ event: "command", func: "unloadModule", args: ["captions"] }));
    sendToPlayer(JSON.stringify({ event: "command", func: "unloadModule", args: ["cc"] }));
    sendToPlayer(JSON.stringify({ event: "command", func: "setOption", args: ["captions", "track", {}] }));
  };
  // ── 돌려보다가 「실시간으로 돌아가기」 ──
  //   유튜브 재생 정보(infoDelivery)가 재생 막대와 같은 실시간 허용 범위를 벗어나면 버튼을 띄운다.
  //   실시간 이동은 막대를 끝으로 끌 때처럼 seekTo, 영상 새로고침은 별도 버튼으로 처리한다.
  const [reloadKey, setReloadKey] = useState(0);
  const replayFeatured = useReplayProductCard({iframe: iframeRef, broadcastId: props.broadcastId || "", videoId, playerKey: reloadKey, paused, enabled: props.widgetEnabled !== false, items});
  const featured = replayFeatured.replay ? replayFeatured : liveFeatured;
  // [2026-11-29 03:45 사장님 «다시보기도 위젯 누르면 그때 상품»] 방송 위젯이 남긴 «보인 상품 기록» + 유튜브 방송 시작 시각
  const [replayDisplay, setReplayDisplay] = useState<{ key: string; start: number | null; log: DisplayEntry[] } | null>(null);
  const replayDisplayKey = replayFeatured.replay && props.broadcastId && videoId ? `${props.broadcastId}:${videoId}` : "";
  useEffect(() => {
    if (!replayDisplayKey) return;
    const [bc, v] = replayDisplayKey.split(":");
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/live-watch/widget-log?bc=${encodeURIComponent(bc)}&v=${encodeURIComponent(v)}`);
        const j = await r.json();
        if (alive && r.ok && j?.ok) setReplayDisplay({ key: replayDisplayKey, start: Number.isFinite(Number(j.start)) && Number(j.start) > 0 ? Number(j.start) : null, log: parseDisplayLog(j.log) });
      } catch { /* 못 받으면 목록으로 */ }
    };
    void load();
    const timer = window.setInterval(load, 60000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [replayDisplayKey]);
  const featuredKey = featured.current ? `${featured.current.id}|${featured.current.detailName || ""}` : "";
  useEffect(() => { featuredChangedAt.current = featuredKey ? Date.now() : 0; }, [featuredKey]);
  const liveResume = useLiveResume(iframeRef, `${videoId}:${reloadKey}`);
  const introPlayer = useProductIntroPlayer(iframeRef, videoId, reloadKey, props.introReplay, liveResume.onAction);
  // Dismiss only this banner; keep the replay controller and playback intact.
  const [dismissedIntroKey, setDismissedIntroKey] = useState<number | null>(null);
  const showIntroBanner = Boolean(props.introReplay && props.introReplay.key !== dismissedIntroKey);
  // Each entry/new player starts muted. Dismiss the large prompt only after
  // this iframe confirms unmute; a later deliberate mute keeps just the icon.
  useEffect(() => {
    setMuted(true);
    setSoundPromptDone(false);
    const onSoundMessage = (e: MessageEvent) => {
      if (e.origin !== "https://www.youtube.com" || e.source !== iframeRef.current?.contentWindow) return;
      try {
        const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if ((data?.event === "infoDelivery" || data?.event === "initialDelivery") && typeof data.info?.muted === "boolean") {
          setMuted(data.info.muted);
          if (!data.info.muted) setSoundPromptDone(true);
        }
      } catch { /* Ignore unrelated/malformed player messages. */ }
    };
    window.addEventListener("message", onSoundMessage);
    return () => window.removeEventListener("message", onSoundMessage);
  }, [videoId, reloadKey]);
  // [09:08 사장님 「좌우 여백」] 화면이 9:16 보다 넓으면(카톡 브라우저 등) 세로 영상 좌우에 검은 띠 → 영상을 그만큼 키워 꽉 채움(위아래 조금 잘림, 최대 1.12배).
  // 돌려보기 중엔 원래 크기(유튜브 막대가 잘리지 않게).
  const [videoScale, setVideoScale] = useState(1);
  const [iframeH, setIframeH] = useState(0);
  const [videoFrame, setVideoFrame] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    const el = iframeRef.current;
    if (!el) return;
    const calc = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      const s = w / (h * 9 / 16);
      setVideoScale(Math.min(1.12, Math.max(1, s))); // 07:17 사장님: 좌우 검은 띠 없게 키움(로고·워터마크도 같은 칸 안이라 같이 맞춰짐)
      setIframeH(h - YT_EDGE_CROP * 2);
      // [2026-11-15] 9:16 영상이 실제로 그려지는 칸(검은 띠 뺀 자리) — PC 쉬는 중 안내 상자를 영상 속 채널 배너 위에 맞추려고
      const fw = Math.min(w, h * 9 / 16);
      const fh = fw * 16 / 9;
      setVideoFrame({ x: el.offsetLeft + (w - fw) / 2, y: el.offsetTop + (h - fh) / 2, w: fw, h: fh });
      // [2026-12-30] 새해 장식 자리 — PC 영상 양옆 빈칸 폭(버튼 줄 높이가 바뀌어도 값이 안 흔들리게 바깥 칸 기준)
      const area = videoAreaRef.current;
      if (area) setSideGap((area.clientWidth - ((area.clientHeight - 72) * 9) / 16) / 2);
    };
    calc();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(calc) : null;
    ro?.observe(el);
    window.addEventListener("resize", calc);
    return () => { ro?.disconnect(); window.removeEventListener("resize", calc); };
  }, [videoId, reloadKey]);
  // [2026-11-15 사장님] 쉬는 중 안내 — 폰은 위 줄 아래, PC 는 영상 속 채널 배너 자리를 덮음
  const pausedNotice = paused && !(rpsActive && !focus);
  const PAUSED_BOX: React.CSSProperties = { padding: "8px 12px", borderRadius: "12px", background: "rgba(17,17,17,0.94)", border: "1px solid rgba(255,255,255,0.18)", lineHeight: 1.35, textAlign: "center", opacity: settling ? 0 : 1, transition: "opacity 0.2s" };
  // 폰은 영상을 가운데 기준으로 키우므로(videoScale) 실제 영상 칸도 같이 키워 계산 → 영상 속 채널 배너 위를 덮음
  const pausedScale = isDesktop ? 1 : videoScale;
  const pausedFrame = videoFrame ? { x: videoFrame.x + videoFrame.w / 2 - (videoFrame.w * pausedScale) / 2, y: videoFrame.y + videoFrame.h / 2 - (videoFrame.h * pausedScale) / 2, w: videoFrame.w * pausedScale, h: videoFrame.h * pausedScale } : null;
  const pausedLines = (
    <>
              <div style={{ fontSize: "13px", fontWeight: 700, color: "#FFD54F", wordBreak: "keep-all" }}>지금은 라이브 방송 중이 아니에요</div>
              <div style={{ marginTop: "2px", fontSize: "15px", fontWeight: 700, color: "#FFFFFF", whiteSpace: "pre-line", wordBreak: "keep-all", overflowWrap: "anywhere" }}>{pausedText}</div>
              <div style={{ marginTop: "2px", fontSize: "13px", fontWeight: 400, color: "#CCCCCC" }}>상품은 지금도 구매할 수 있어요</div>
    </>
  );
  const [behindLive, setBehindLive] = useState(false);
  // [08:35 사장님 「녹화 영상인데 왜 실시간으로 돌아가기가 떠」] 녹화 영상은 길이(duration) 전체가 끝이라 늘 «30초 넘게 뒤»로 잡혔음.
  //   이제 «진짜 라이브»일 때만: 유튜브가 알려 주는 isLive, 또는 영상 길이가 시간 따라 계속 늘어날 때(라이브는 길이가 자람).
  const playerInfo = useRef<{ t: number; d: number; state: number; live: boolean; d0: number; d0at: number; seekableEnd: number | null; atLiveHead: boolean | null }>({ t: 0, d: 0, state: -1, live: false, d0: 0, d0at: 0, seekableEnd: null, atLiveHead: null });
  const lastTick = useRef<{ t: number; at: number; state: number }>({ t: 0, at: 0, state: -1 });
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== "https://www.youtube.com" || e.source !== iframeRef.current?.contentWindow) return;
      let data: { event?: string; info?: Record<string, unknown> } | null = null;
      try { data = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
      if (!data || data.event !== "infoDelivery" || !data.info) return;
      // [13:28 사장님 「아직도 자막 나옴」] 처음 40초만 끄던 것 → 재생 정보가 올 때마다(5초에 한 번까지) 계속 끔.
      //   라이브는 중간에 유튜브가 자동 자막을 새로 만들어 붙이거나 다시 연결하며 자막이 되살아날 수 있음.
      const nowCc = Date.now();
      if (nowCc - ccOffAt.current > 5000) { ccOffAt.current = nowCc; captionsOff(); }
      const info = data.info;
      const cur = playerInfo.current;
      if (typeof info.currentTime === "number") {
        // 재생 위치 기억(우리 막대가 0.25초마다 이걸로 지금 위치를 셈)
        const now = Date.now();
        lastTick.current = { t: info.currentTime, at: now, state: typeof info.playerState === "number" ? info.playerState : cur.state };
        cur.t = info.currentTime;
      }
      if (typeof info.duration === "number") {
        cur.d = info.duration;
        const nowMs = Date.now();
        if (!cur.d0at) { cur.d0 = info.duration; cur.d0at = nowMs; }
        else if (nowMs - cur.d0at > 4000 && info.duration - cur.d0 >= 2) cur.live = true; // 4초 넘게 지나 길이가 2초 넘게 늘었음 = 라이브
      }
      const vd = info.videoData as { isLive?: unknown } | undefined;
      if (typeof vd?.isLive === "boolean") cur.live = vd.isLive;
      if (typeof info.playerState === "number") { cur.state = info.playerState; pausedRef.current = info.playerState === 2; }
      // 실제 라이브 응답에서 duration(5767초)과 이동 가능한 끝(2170초)이 달랐다.
      // progressState는 현재 DVR 범위와 실제 실시간 도착 여부. 부분 응답에서도 마지막 값을 유지한다.
      const progress = info.progressState as { seekableEnd?: unknown; isAtLiveHead?: unknown } | undefined;
      if (typeof progress?.seekableEnd === "number" && Number.isFinite(progress.seekableEnd) && progress.seekableEnd > 0) cur.seekableEnd = progress.seekableEnd;
      if (typeof progress?.isAtLiveHead === "boolean") cur.atLiveHead = progress.isAtLiveHead;
      const ingestion = (info.progressState as { ingestionTime?: unknown } | undefined)?.ingestionTime;
      if (e.origin === "https://www.youtube.com" && e.source === iframeRef.current?.contentWindow) {
        const delay = streamDelayFromIngestion(ingestion, Date.now());
        if (delay !== null) setStreamDelayMs((prev) => (Math.abs(prev - delay) >= 400 ? delay : prev));
      }
      const end = cur.seekableEnd ?? cur.d;
      const behind = cur.live && [1, 2, 3].includes(cur.state) && end > 0 && cur.t >= 0 &&
        (cur.atLiveHead !== null ? !cur.atLiveHead : end - cur.t >= LIVE_EDGE_TOLERANCE_SECONDS);
      setBehindLive((prev) => (prev === behind ? prev : behind));
      if (e.origin === "https://www.youtube.com" && e.source === iframeRef.current?.contentWindow) liveResume.onInfo(info);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);
  const listenPlayer = () => {
    lastTick.current = { t: 0, at: 0, state: -1 };
    // 플레이어에게 «재생 정보 보내 줘» 요청(몇 번 시도 — 준비가 늦을 수 있음)
    [300, 1500, 4000].forEach((ms) => window.setTimeout(() => sendToPlayer(JSON.stringify({ event: "listening", id: 1, channel: "widget" })), ms));
    // [13:18 사장님 캡처] 유튜브 자동 자막이 저절로 켜져 채팅 위에 겹침 → 자막 모듈 끄기(손님 유튜브 계정 설정이 켜져 있어도).
    //   플레이어 준비가 늦거나 라이브 중 자막이 다시 붙을 수 있어 여러 번 보냄(명령만 — 실패해도 무시)
    [800, 2500, 6000, 15000, 40000].forEach((ms) => window.setTimeout(captionsOff, ms));
  };
  const reloadPlayer = () => {
    playerInfo.current = { t: 0, d: 0, state: -1, live: false, d0: 0, d0at: 0, seekableEnd: null, atLiveHead: null };
    lastTick.current = { t: 0, at: 0, state: -1 };
    setBehindLive(false);
    setMuted(true);
    setReloadKey((k) => k + 1);
  };
  const backToLive = () => {
    const { live, d, seekableEnd } = playerInfo.current;
    const target = seekableEnd ?? Math.max(0, d - 1);
    if (!live || !Number.isFinite(target) || target <= 0) return;
    introPlayer.cancel();
    props.onEndIntroReplay?.();
    liveResume.onAction("live");
    // 최신 재생 가능 끝으로 이동. 1초를 빼면 유튜브가 DVR 재생으로 남길 수 있다.
    sendToPlayer(youtubeCommand("seekTo", [target, true]));
    sendToPlayer(youtubeCommand("playVideo"));
    // 소리·플레이어를 유지하고, 실시간 도착 표시는 실제 infoDelivery 응답으로만 갱신한다.
  };

  const turnSoundOn = () => {
    liveResume.onAction("playVideo");
    sendToPlayer(youtubeCommand("unMute"));
    sendToPlayer(youtubeCommand("playVideo"));
    setMuted(false);
  };

  const panelProducts = replayListSnapshot ?? featured.products;
  const listItems = useMemo(() => {
    const list = liveWatchList(listMode === "featured" ? panelProducts : items, query);
    return buyableOnly ? list.filter((it) => !it.soldOut) : list;
  }, [items, panelProducts, query, listMode, buyableOnly]);
  const totalCount = useMemo(() => items.reduce((n, it) => n + (it.count && it.count > 0 ? it.count : 1), 0), [items]);
  const thumbUrl = (pinned?.imageUrl || items.find((it) => it.pinned)?.imageUrl || items.find((it) => it.imageUrl)?.imageUrl || "");
  const latestToast = orderToasts.length > 0 ? orderToasts[orderToasts.length - 1] : null;

  const closeGuide = () => { writeGuideSeen(); setGuideOpen(false); };
  useCustomerOverlayClose({ open: guideOpen, onClose: closeGuide });

  // 사장님 유튜브 비교 화면처럼 넓은 PC에서는 채팅에 약 1/3을 배정한다.
  // [2026-11-12 사장님 22:34] 관리자(채팅 관리 권한)는 넓은 PC에서 유튜브 채팅창을 사이트 채팅 옆에 나란히 — 두 칸이면 조금 좁게
  // [2026-12-07 01:53] (12/08 폐기 — 관리자는 늘 두 칸, 위 adminDual 주석 참고)
  //   가져오기가 끊기면(2번 연속 확인) 자동으로 예전처럼 유튜브 채팅창 + 사이트 채팅 두 칸.
  //   [17:29] 처음 열 땐 한 채팅창으로 시작(예전엔 두 칸으로 시작했다가 15~30초 뒤 사라져 깜빡였음) — 끊긴 상태면 첫 확인(1초 안쪽)에 바로 두 칸.
  const desktopChatWidth = adminDual ? "clamp(260px, 24vw, 440px)" : isWidePc ? "clamp(280px, 35vw, 560px)" : "clamp(260px, 33vw, 330px)";
  // [2026-12-30 사장님 「방송화면 양·D-n 안 나와」] 채팅 두 칸·좁은 창이면 영상 옆 빈칸이 없어 새해 장식이 통째로 사라졌음 → 그땐 폰처럼 버튼 줄 위에
  const newYearBarOnPc = newYear && isDesktop && sideGap < 150;
  const videoBottomGap = 72;
  const videoRight = isDesktop && !focus ? (adminDual ? `calc(${desktopChatWidth} * 2)` : desktopChatWidth) : 0;
  // [11:46 사장님] 자주 쓰는 말 판이 열려 있으면 영상 칸을 그만큼 좁혀 영상이 왼쪽으로 가고, 판은 영상과 채팅 사이 빈칸에(영상 안 가림)
  const [quickOpen, setQuickOpen] = useState(false);
  const quickShown = isDesktop && !!(viewCanManage || (!chat?.canManage && chat?.canQuickPhrases)) && !focus;
  const videoAreaRight = quickShown && quickOpen ? `calc(${videoRight || "0px"} + ${QUICK_PHRASE_COLUMN}px)` : videoRight;
  const [pageHost, setPageHost] = useState("");
  useEffect(() => { setPageHost(window.location.hostname); }, []);
  // [2026-11-12] 관리자 — 숫자 누르면 «지금 방송 보는 사람» 목록(10초마다 새로)
  const [watchersOpen, setWatchersOpen] = useState(false);
  type WatcherRow = { key: string; nickname: string; name: string; member: boolean; lastSeenAt: string; staff?: boolean; test?: boolean };
  type WatcherTest = { site: number; watching: number; rows: Array<WatcherRow & { live?: boolean }>; orderedNicks: string[] };
  const [watchers, setWatchers] = useState<{ state: "loading" | "ready" | "error"; message?: string; total?: number; watching?: number; rows: WatcherRow[]; others: WatcherRow[]; test?: WatcherTest }>({ state: "loading", rows: [], others: [] });
  useEffect(() => {
    if (!watchersOpen) return;
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch("/api/live-chat/watchers", { cache: "no-store", headers: { ...chatIdentityHeaders() } });
        const j = await r.json().catch(() => null);
        if (!alive) return;
        if (!r.ok || !j?.ok) {
          setWatchers({ state: "error", message: j?.message || "목록을 읽지 못했어요.", rows: [], others: [] });
          if (r.status === 403) verifyChatAccount();
          return;
        }
        setWatchers({ state: "ready", total: j.total, watching: j.watching, rows: Array.isArray(j.rows) ? j.rows : [], others: Array.isArray(j.others) ? j.others : [], test: j.test && typeof j.test === "object" ? j.test : undefined });
      } catch { if (alive) setWatchers((w) => ({ ...w, state: "error", message: "목록을 읽지 못했어요." })); }
    };
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 10000);
    return () => { alive = false; window.clearInterval(t); };
  }, [watchersOpen]);
  // [2026-11-12 사장님] 사이트 상품 카드 켬/끔 — 채팅 관리자만(서버가 다시 확인). 유튜브 위젯·순환은 그대로.
  const cardAdmin = Boolean(viewCanManage && props.broadcastId);
  const siteCardOff = cardOffLocal && cardOffLocal.bc === props.broadcastId ? cardOffLocal.off : liveFeatured.siteCardOff;
  const setSiteCard = async (off: boolean) => {
    if (!props.broadcastId || cardBusy) return;
    setCardBusy(true);
    const bc = props.broadcastId;
    try {
      const r = await fetch("/api/live-chat/site-card", { method: "POST", headers: { "Content-Type": "application/json", ...chatIdentityHeaders() }, body: JSON.stringify({ bc, off }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { setCardOffLocal({ bc, off }); setChatHint(j.message || (off ? "사이트 상품 카드를 껐어요" : "사이트 상품 카드를 켰어요")); }
      else if (r.status === 403) { setChatHint("카카오 본인 확인 후 다시 눌러 주세요."); verifyChatAccount(); }
      else setChatHint(j.message || "저장하지 못했어요.");
    } catch { setChatHint("저장하지 못했어요. 다시 시도해 주세요."); }
    finally { setCardBusy(false); }
  };
  const pinnedProductCard = siteCardOff
    ? (cardAdmin ? <button type="button" onClick={() => void setSiteCard(false)} disabled={cardBusy} aria-label="사이트 상품 카드 켜기 (관리자)"
        style={{ pointerEvents: "auto", width: "100%", minHeight: 40, borderRadius: 12, border: "1px dashed rgba(255,255,255,0.5)", background: "rgba(0,0,0,0.45)", color: "#FFFFFF", fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>
        상품 카드 꺼짐 · 손님에게 안 보여요 · <span style={{ textDecoration: "underline" }}>켜기</span>
      </button> : null)
    // [2026-11-12 22:46 사장님 「옆으로 넘기는 거 이상해 — 그 자리에서 바뀌게」] 넘겨 보기 폐기, 카드 1장이 제자리에서 바뀜
    : <LiveFeaturedProductCard product={featured.current} count={featured.products.length} label={replayFeatured.replay ? "지금 보는 상품" : undefined} onOpen={props.onOpenProduct} onShowProducts={() => openProductList("featured")} onHide={cardAdmin ? () => void setSiteCard(true) : undefined} />;
  // [2026-11-29 사장님] 영상 속 위젯 자리 누름 칸 — 다시보기·돌려보기·소개영상·게임 중엔 영상 속 위젯이 지금 상품과 달라 숨김
  const widgetHotspot = hotspotLocal ? hotspotLocal.v : liveFeatured.hotspot;
  // [2026-11-29 03:42 사장님 「다시보기도 되게」] 다시보기: 그 시각에 «소개»로 고정돼 있던 상품을 알면 그 상품, 모르면(위젯이 돌던 구간) 방송 상품 목록 — 엉뚱한 상품을 바로 열지 않음
  const hotspotShown = Boolean(widgetHotspot && pausedFrame && (replayFeatured.replay ? items.length > 0 : featured.current && !behindLive) && !showIntroBanner && !seekMode && !rpsActive && !hotspotEdit && props.widgetEnabled !== false);
  // [2026-11-29 04:06 사장님] 위젯 누름 칸이 있으면 채팅 위 상품 카드는 폰·PC·다시보기 모두 뺌(영상 속 위젯을 누르면 됨)
  const hideCardForHotspot = Boolean(widgetHotspot && props.widgetEnabled !== false);
  const openHotspotProduct = () => {
    if (replayFeatured.replay) {
      // ① 위젯이 남긴 기록: 영상 시각 → 실제 시각(유튜브 방송 시작 + 초) → 그때 위젯에 보인 상품
      const rd = replayDisplay && replayDisplay.key === replayDisplayKey ? replayDisplay : null;
      if (rd?.start && rd.log.length) {
        const tick = lastTick.current;
        const sec = tick.at ? tick.t + (tick.state === 1 ? (Date.now() - tick.at) / 1000 : 0) : null;
        const hit = sec == null ? null : displayAt(rd.log, rd.start + sec * 1000 - WIDGET_DISPLAY_ENCODER_MS);
        const item = hit ? featuredFromTargets(items, [hit])[0] : null;
        if (item && !item.soldOut) { props.onOpenProduct(item.id, item.detailName); return; }
      }
      // ② 소개 기록(그 시각 «소개»로 고정돼 있던 상품) ③ 모르면 방송 상품 목록
      const r = replayFeatured.current;
      if (r && !r.soldOut) props.onOpenProduct(r.id, r.detailName);
      else openProductList("all");
      return;
    }
    const cur = featured.current;
    if (!cur) return;
    if (hotspotOpensList(Boolean(cur.soldOut), featuredChangedAt.current, Date.now()) || featured.products.length < 1) openProductList("featured");
    else props.onOpenProduct(cur.id, cur.detailName);
  };
  const saveHotspot = async (rect: WidgetHotspot | null) => {
    if (hotspotBusy) return;
    setHotspotBusy(true);
    try {
      const r = await fetch("/api/live-chat/site-card", { method: "POST", headers: { "Content-Type": "application/json", ...chatIdentityHeaders() }, body: JSON.stringify({ hotspot: rect }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { setHotspotLocal({ v: normalizeWidgetHotspot(j.hotspot) }); setHotspotEdit(null); setChatHint(j.message || "저장했어요"); }
      else if (r.status === 403) { setChatHint("카카오 본인 확인 후 다시 눌러 주세요."); verifyChatAccount(); }
      else setChatHint(j.message || "저장하지 못했어요.");
    } catch { setChatHint("저장하지 못했어요. 다시 시도해 주세요."); }
    finally { setHotspotBusy(false); }
  };
  const onHotspotPointerDown = (mode: "move" | "size") => (e: React.PointerEvent) => {
    if (!hotspotEdit) return;
    e.preventDefault(); e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* 무시 */ }
    hotspotDrag.current = { mode, px: e.clientX, py: e.clientY, start: hotspotEdit };
  };
  const onHotspotPointerMove = (e: React.PointerEvent) => {
    const d = hotspotDrag.current;
    if (!d || !pausedFrame || pausedFrame.w <= 0 || pausedFrame.h <= 0) return;
    const dx = (e.clientX - d.px) / pausedFrame.w, dy = (e.clientY - d.py) / pausedFrame.h;
    const next = d.mode === "move" ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy } : { ...d.start, w: d.start.w + dx, h: d.start.h + dy };
    const n = normalizeWidgetHotspot(next);
    if (n) setHotspotEdit(n);
  };
  const onHotspotPointerUp = () => { hotspotDrag.current = null; };
  // 한 벌의 입력 폼을 PC 채팅 아래 또는 폰 쓰기 시트에만 렌더한다.
  const greetingRow = chat?.canWrite && greetOpen ? (
          // Local row at the entry position; new chat pushes it up naturally.
          <div data-live-greeting onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} style={{ flexShrink: 0, pointerEvents: "auto", display: "flex", alignItems: "center", gap: "8px", width: "100%", boxSizing: "border-box", minHeight: "40px", padding: "4px 6px 4px 10px", borderRadius: "10px", background: "rgba(40,40,40,0.82)", color: "#FFFFFF" }}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, transform: "rotate(-18deg)" }}>
              <path d="M18 11V6a2 2 0 0 0-4 0" /><path d="M14 10V4a2 2 0 0 0-4 0v2" /><path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
              <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
            </svg>
            <span style={{ flex: 1, minWidth: 0, fontSize: "13px", fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>실시간 채팅에서 인사하기</span>
            <button type="button" onClick={() => void sendGreet()} style={{ flexShrink: 0, height: "36px", padding: "0 14px", border: "none", borderRadius: "9999px", background: "#FFFFFF", color: "#0F0F0F", fontSize: "13px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>보내기</button>
          </div>
  ) : null;

  const composer = (
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); if (productPickerOpen) return; if (composingRef.current) { composingRef.current = false; inputRef.current?.blur(); } if (draftEmojiCount > EMOJI_MAX_PER_MSG) { setComposeHint(`이모티콘은 한 번에 ${EMOJI_MAX_PER_MSG}개까지예요.`); return; } setEmojiOpen(false); void sendChat(inputRef.current?.text() || undefined); }}
            style={{ position: "relative", width: "100%", maxWidth: "560px", margin: "0 auto", background: isDesktop ? "#0F0F0F" : "#FFFFFF", padding: isDesktop ? "12px 0 calc(12px + env(safe-area-inset-bottom))" : emojiOpen ? "12px 16px 0" : "12px 16px calc(12px + env(safe-area-inset-bottom))", borderRadius: isDesktop ? 0 : "16px 16px 0 0", boxSizing: "border-box", ...(isDesktop ? { position: "relative", flexShrink: 0, order: 5, borderTop: "1px solid #333333", pointerEvents: "auto" } : {}) }}
          >
            {productPickerOpen && props.broadcastId ? <ChatProductPicker broadcastId={props.broadcastId} query={draft.trimStart().slice(1)} busy={sending} onClose={() => setDraft("")} onApply={(products, mode, replaceIntro) => {
              setEmojiOpen(false);
              void (async () => {
                const targets = products.map(p => ({ productId: p.productId, detailName: p.detailName }));
                const point = replaceIntro ? await introPlayer.capture() : null;
                if (replaceIntro && !point) { setComposeHint("현재 영상 시간을 확인할 수 없어요. 영상 재생 후 다시 시도해 주세요."); return; }
                const ok = await sendChat(`/선택 상품 ${products.length}개`, { targets, mode });
                if (!ok) { setComposeHint("상품 적용 실패 · 현재 위젯 상태를 확인해 주세요."); return; }
                if (!replaceIntro || mode !== "replace" || !point) return;
                try {
                  const response = await fetch("/api/live-chat/product-intro/manage", { method: "POST", headers: { "Content-Type": "application/json", ...chatIdentityHeaders() }, body: JSON.stringify({ bc: props.broadcastId, videoId: point.videoId, targets, action: "change", capture: point }) });
                  const data = await response.json().catch(() => null);
                  if (!response.ok || !data?.ok) { setChatHint(`상품 변경 완료 · 소개영상 위치 저장 실패: ${data?.message || "확인 필요"}`); return; }
                  invalidateProductIntroCatalog(props.broadcastId!, videoId);
                  void loadProductIntroCatalog(props.broadcastId!, videoId).catch(() => {});
                  setChatHint("상품 및 소개영상 위치 변경 완료");
                } catch { setChatHint("상품 변경 완료 · 영상 위치 저장 실패. 영상 위치만 재확인해 주세요."); }
              })();
            }} /> : null}
            {composeHint ? <div role="status" style={{ marginBottom: "8px", fontSize: "13px", fontWeight: 600, color: "#D30005" }}>{composeHint}</div> : null}
            {showSuggestRow && !productPickerOpen ? (
              // Select a picture, replace its trigger, and open the keyboard-sized drawer.
              <div role="group" aria-label={`「${typedWord}」 어울리는 이모티콘`} style={{ display: "flex", alignItems: "center", gap: "4px", marginBottom: "8px", background: "#F5F5F5", borderRadius: "12px", padding: "2px 2px 2px 6px" }}>
                <div ref={suggestRowRef} data-live-scroll="1" style={{ flex: 1, minWidth: 0, display: "flex", gap: "2px", overflowX: "auto", overscrollBehavior: "contain", scrollbarWidth: "none" }}>
                  {wordSuggests.map((e, index) => (
                    <button
                      key={e.id}
                      type="button"
                      onPointerDown={(ev) => ev.preventDefault()}
                      onMouseDown={(ev) => ev.preventDefault()}
                      onClick={() => selectEmoji(e, true)}
                      onFocus={() => setKeyboardEmojiId(e.id)}
                      onBlur={() => setKeyboardEmojiId(null)}
                      onKeyDown={isDesktop ? (ev) => {
                        if (ev.nativeEvent.isComposing || composingRef.current || ev.keyCode === 229) { if (ev.key === "Enter") ev.preventDefault(); return; }
                        if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") { ev.preventDefault(); focusSuggestion(index + (ev.key === "ArrowLeft" ? -1 : 1)); }
                        else if (ev.key === "Escape" || ev.key === "ArrowDown") { ev.preventDefault(); inputRef.current?.focus(); }
                        else if (ev.key === "ArrowUp") ev.preventDefault();
                        else if (ev.key === "Enter") {
                          ev.preventDefault();
                          if (sending || ev.repeat) return;
                          selectEmoji(e, true);
                          inputRef.current?.focus();
                        }
                      } : undefined}
                      aria-label={`이모티콘 ${e.name} 넣기`}
                      style={{ flexShrink: 0, width: "52px", height: "52px", border: "none", borderRadius: "10px", background: keyboardEmojiId === e.id ? "#E0E7FF" : "transparent", outline: keyboardEmojiId === e.id ? "2px solid #2563EB" : undefined, outlineOffset: "-2px", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={e.url} alt="" draggable={false} style={{ width: "44px", height: "44px", objectFit: "contain", pointerEvents: "none" }} />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onPointerDown={(ev) => ev.preventDefault()}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => setSuggestHiddenFor(typedWord)}
                  aria-label="추천 이모티콘 닫기"
                  style={{ flexShrink: 0, width: "44px", height: "44px", border: "none", background: "transparent", color: "#707072", fontSize: "18px", lineHeight: 1, cursor: "pointer", padding: 0 }}
                >
                  ✕
                </button>
              </div>
            ) : null}
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <div data-tour={isDesktop ? "chat" : undefined} style={{ flex: 1, minWidth: 0, height: "48px", boxSizing: "border-box", border: isDesktop ? "1px solid #555555" : "1px solid #E5E5E5", borderRadius: "9999px", display: "flex", alignItems: "center", background: isDesktop ? "#272727" : "#FFFFFF" }}>
                <ChatRichInput
                  ref={inputRef}
                  autoFocus={!isDesktop && !emojiOpen}
                  value={draft}
                  emojis={emojiItems}
                  readOnly={sending}
                  maxLength={LIVE_CHAT_MAX_LEN}
                  placeholder="채팅 입력"
                  color={isDesktop ? "#FFFFFF" : "#111111"}
                  placeholderColor={isDesktop ? "#AAAAAA" : "#707072"}
                  onChange={(text, before) => { setDraft(text.slice(0, LIVE_CHAT_MAX_LEN)); setBeforeCaretText(before); setEmojiSearchWord(""); if (text.trimStart().startsWith("/")) setEmojiOpen(false); }}
                  onCaret={setBeforeCaretText}
                  onFocus={() => setEmojiOpen(false)}
                  onEnter={() => inputRef.current?.element()?.closest("form")?.requestSubmit()}
                  onKeyDown={isDesktop ? (e) => {
                    if (e.nativeEvent.isComposing || composingRef.current || e.keyCode === 229) return;
                    if (e.key === "ArrowUp" && showSuggestRow) { e.preventDefault(); focusSuggestion(0); }
                    if (e.key === "Escape") { setEmojiOpen(false); inputRef.current?.focus(); }
                  } : undefined}
                  onCompositionStart={() => { composingRef.current = true; }}
                  onCompositionEnd={() => { composingRef.current = false; }}
                  style={{ padding: canPickEmoji ? "0 4px 0 16px" : "0 16px" }}
                />
                {canPickEmoji ? (
                  <button
                    type="button"
                    aria-label={emojiOpen ? (isDesktop ? "이모티콘 닫기" : "키보드") : "이모티콘"}
                    aria-pressed={emojiOpen}
                    onClick={() => {
                      if (emojiOpen) { setEmojiOpen(false); inputRef.current?.focus(); }
                      else { inputRef.current?.blur(); setEmojiOpen(true); }
                    }}
                    style={{ flexShrink: 0, width: "44px", height: "44px", border: "none", background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}
                  >
                    {emojiOpen ? <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={isDesktop ? "#FFFFFF" : "#111111"} strokeWidth="1.8" strokeLinecap="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10" /></svg> : <IconSmile color={isDesktop ? "#FFFFFF" : "#707072"} />}
                  </button>
                ) : null}
              </div>
              <button type="submit" disabled={sending || productPickerOpen || !composedDraft.trim()} style={{ flexShrink: 0, height: "48px", padding: "0 18px", border: "none", borderRadius: "9999px", background: isDesktop ? (sending || productPickerOpen || !composedDraft.trim() ? "#272727" : "#FFFFFF") : sending || productPickerOpen || !composedDraft.trim() ? "#E5E5E5" : "#111111", color: isDesktop ? (sending || productPickerOpen || !composedDraft.trim() ? "#AAAAAA" : "#111111") : sending || productPickerOpen || !composedDraft.trim() ? "#707072" : "#FFFFFF", fontSize: "15px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>
                {sending ? "보내는 중" : "보내기"}
              </button>
            </div>
            {emojiOpen && canPickEmoji ? (
              <div data-emoji-drawer style={{ margin: isDesktop ? "8px 0 0" : "12px -16px 0", borderTop: "1px solid #E5E5E5", background: "#FFFFFF", borderRadius: "12px", overflow: "hidden" }}>
                {/* [2026-12-07] 이모티콘 탭 — 루루(가게 이모티콘, 쓸 수 있는 손님만) · 유튜브 얼굴 · 손·몸 · 동물·물건 */}
                {ytPicker.length > 0 ? (
                  <div role="tablist" aria-label="이모티콘 종류" style={{ display: "flex", gap: "6px", padding: "8px 12px 0", overflowX: "auto" }}>
                    {([...(canEmoji ? [["ruru", "루루"]] : []), ["face", "얼굴"], ["body", "손·몸"], ["etc", "동물·물건"]] as Array<["ruru" | YtEmojiTab, string]>).map(([k, label]) => (
                      <button key={k} type="button" role="tab" aria-selected={shownEmojiTab === k} onClick={() => setEmojiTab(k)}
                        style={{ flexShrink: 0, height: "36px", padding: "0 14px", borderRadius: "9999px", border: "none", fontSize: "14px", fontWeight: 700, cursor: "pointer", background: shownEmojiTab === k ? "#111111" : "#F5F5F5", color: shownEmojiTab === k ? "#FFFFFF" : "#39393B" }}>{label}</button>
                    ))}
                  </div>
                ) : null}
                <div data-live-scroll="1" style={{ height: "min(232px, 35dvh)", overflowY: "auto", overscrollBehavior: "contain", padding: "8px 12px calc(12px + env(safe-area-inset-bottom))", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(60px, 1fr))", gap: "4px", alignContent: "start" }}>
                  {shownEmojiTab !== "ruru" ? ytPicker.filter((x) => ytEmojiTabOf(x.name) === shownEmojiTab).map((x) => (
                    <button key={x.name} type="button" onClick={() => selectYtEmoji(x)} aria-label={`유튜브 이모지 ${x.name}`} title={x.name} style={{ height: "60px", border: "none", borderRadius: "12px", background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={x.url} alt="" draggable={false} referrerPolicy="no-referrer" style={{ width: "40px", height: "40px", objectFit: "contain" }} />
                    </button>
                  )) : null}
                  {/* 쓰다 만 낱말이 있으면 맨 위에 어울리는 것부터(카톡 이모티콘 «검색»처럼) */}
                  {shownEmojiTab === "ruru" && pickerSuggests.length > 0 ? (
                    <>
                      <div style={{ gridColumn: "1 / -1", fontSize: "13px", fontWeight: 600, color: "#707072", padding: "2px 4px 0" }}>「{pickerWord}」 어울리는 이모티콘</div>
                      {pickerSuggests.map((e) => (
                        <button key={`s-${e.id}`} type="button" onClick={() => selectEmoji(e, true)} aria-label={`이모티콘 ${e.name}`} title={e.name} style={{ height: "60px", border: "none", borderRadius: "12px", background: "#F5F5F5", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={e.url} alt="" draggable={false} style={{ width: "48px", height: "48px", objectFit: "contain" }} />
                        </button>
                      ))}
                      <div style={{ gridColumn: "1 / -1", fontSize: "13px", fontWeight: 600, color: "#707072", padding: "6px 4px 0" }}>전체</div>
                    </>
                  ) : null}
                  {shownEmojiTab === "ruru" ? emojiItems.map((e) => (
                    <button key={e.id} type="button" onClick={() => selectEmoji(e)} aria-label={`이모티콘 ${e.name}`} title={e.name} style={{ height: "60px", border: "none", borderRadius: "12px", background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={e.url} alt="" draggable={false} style={{ width: "48px", height: "48px", objectFit: "contain" }} />
                    </button>
                  )) : null}
                </div>
              </div>
            ) : null}
          </form>
  );

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="region"
      aria-label="방송 보며 주문"
      data-live-watch-root="1"
      // [07:32 사장님] 채팅 그림(이모티콘·프로필)을 꾹 눌러도 «이미지 저장» 창이 안 뜨게 — 그림에서만 막음(글자 입력칸 붙여넣기는 그대로)
      onContextMenu={(e) => { if ((e.target as HTMLElement | null)?.tagName === "IMG") e.preventDefault(); }}
      data-live-watch="true"
      style={{ WebkitTouchCallout: "none", position: "fixed", inset: 0, zIndex: 60, background: "#000000", color: "#FFFFFF", overflow: "hidden", fontFamily: LIVE_FONT, textRendering: "optimizeLegibility", overscrollBehavior: "none", outline: "none" }}
    >
      {/* PC 영상 영역 / 폰은 기존 화면 전체 배치 */}
      <div ref={videoAreaRef} data-live-video="1" style={isDesktop ? { position: "absolute", left: 0, right: videoAreaRight, top: 0, bottom: 0, overflow: "hidden" } : { display: "contents" }}>
      {/* [2026-11-15 06:09] 영상은 원본 크기 그대로(자르기·키우기 없음). */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, width: "100%", height: freezeVideo ? `calc(${videoBaseH.current}px - 72px - env(safe-area-inset-bottom))` : `calc(100% - ${videoBottomGap}px - env(safe-area-inset-bottom))`, overflow: "hidden", containerType: "size", background: "#000000", transform: isDesktop || videoScale === 1 ? "none" : `scale(${videoScale})`, transformOrigin: "50% 50%", transition: "transform 0.2s" }}>
        <iframe
          ref={iframeRef}
          key={`${videoId}-${reloadKey}`}
          onLoad={listenPlayer}
          src={embedSrc}
          title={`${title || "라이브 방송"} 영상`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          style={{ position: "absolute", left: 0, top: -YT_EDGE_CROP, width: "100%", height: `calc(100% + ${YT_EDGE_CROP * 2}px)`, border: 0, background: "#000000" }}
        />
        {/* [2026-12-27] 새해 테마 PC — 세로 영상 양옆 검은 빈칸에만 양·구름 풍경 */}
        {newYear && isDesktop ? <LiveNewYearSides skyOnly={newYearBarOnPc} /> : null}
        {/* 워터마크(사장님 06:08 「강아지 왼쪽 필수·오른쪽 글씨」) — 영상은 그대로, 그림만 위에.
            유튜브 공유·나중에 보기(왼쪽 아래)·YouTube 로고(오른쪽 아래)는 iframe 크기와 상관없이 가장자리 고정 px(실측)라 그림도 고정 px.
            강아지: 불투명, 아래 가장자리에서 빼꼼(가슴은 칸 밖) → 공유 버튼 완전히 덮음.
            RURU: 유튜브 로고와 같은 크기·자리, 얇은 글씨 반투명 워터마크(yt-cover-ruru-v3, 06:18). 06:28 로고 실측(폰 77×20·오른쪽 38·아래 23)과 같은 크기·자리, 진하게 앞에 + 그 자리만 부드러운 흐림. */}
        {/* [2026-11-29 사장님 06:23·06:32 연한 쪽] 아래 붓 막대 — 강아지 쪽은 거의 투명, 오른쪽(RURU·유튜브 로고 자리)으로 갈수록 진해짐. 채팅은 그대로 위에 스며듦(채팅보다 뒤). */}
        <img aria-hidden="true" src="/live-brush-band.png" alt="" draggable={false} style={{ position: "absolute", left: 0, bottom: 0, width: "100%", height: isDesktop ? 56 : 46, pointerEvents: "none" }} />
        <img aria-hidden="true" src="/yt-cover-dog-v2.png" alt="" draggable={false} style={{ position: "absolute", left: isDesktop ? 18 : 14, bottom: isDesktop ? -16 : -12, width: isDesktop ? 124 : 106, height: "auto", pointerEvents: "none" }} />
        {/* 06:51 폰 캡처 실측: 로고(재생 상자+YouTube) 폭 약 85·높이 약 19px — RURU 글자도 같은 폭·높이·자리(전엔 15px 오른쪽으로 쏠리고 더 컸음), 그 자리만 흐림 판 */}
        <div aria-hidden="true" style={{ position: "absolute", right: "calc(min(57px, 12cqw) - 20px)", bottom: 11, width: 150, height: 44, backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", WebkitMaskImage: "radial-gradient(closest-side, #000 70%, transparent)", maskImage: "radial-gradient(closest-side, #000 70%, transparent)", pointerEvents: "none" }} />
        {/* 07:15 사장님: 유튜브 로고와 같은 크기·자리에 우리 로고(R + RURU#2)를 늘 표시 — 유튜브 로고가 사라져도 유지 */}
        {/* [2026-11-29 06:38] RURU 글자 틈으로 유튜브 재생 상자가 비치지 않게 — 그 자리만 붓과 같은 색으로 진하게(가장자리 흐리게) */}
        {/* [2026-11-29 06:43] 유튜브 로고 전체(오른쪽 끝까지)를 덮는 흐린 어두운 판 */}
        {/* [2026-11-29 08:25 사장님] 둥근 흐림 판 → 양쪽 끝이 붓 자국인 판(아래 붓 막대 그림에서 잘라 만듦) */}
        <img aria-hidden="true" src="/ruru-logo-brush.png" alt="" draggable={false} style={{ position: "absolute", right: isDesktop ? "calc(min(57px, 12cqw) - 8px)" : "calc(min(57px, 12cqw) - 24px)", bottom: isDesktop ? 15 : 11, width: 132, height: 36, opacity: 0.95, pointerEvents: "none" }} />
        {/* [2026-11-29 06:43] RURU 작게·반투명(방송 화면과 하나로), 겨울 테마면 마지막 U 에 산타 모자 */}
        <img aria-hidden="true" src="/yt-cover-ruru-stitch-v2.png" alt="" draggable={false} style={{ position: "absolute", right: isDesktop ? "calc(min(57px, 12cqw) + 31px)" : "calc(min(57px, 12cqw) + 15px)", bottom: isDesktop ? 31 : 27, width: 64, height: 16, opacity: 0.72, pointerEvents: "none" }} />
        {/* [2026-11-29 08:22 사장님] 산타 모자 뺌 → 마지막 U 오른쪽에 작은 크리스마스 트리 */}
        {xmas ? (
          <svg aria-hidden="true" viewBox="0 0 12 16" style={{ position: "absolute", right: isDesktop ? "calc(min(57px, 12cqw) + 17px)" : "calc(min(57px, 12cqw) + 1px)", bottom: isDesktop ? 31 : 27, width: 12, height: 16, opacity: 0.9, pointerEvents: "none" }}>
            <path d="M6 0.6l0.8 1.6 1.7 0.2-1.3 1.1 0.4 1.7L6 4.3 4.4 5.2l0.4-1.7-1.3-1.1 1.7-0.2z" fill="#F5C542" />
            <path d="M6 3.6L9.2 8H7.6L10.6 12.2H1.4L4.4 8H2.8z" fill="#2E8B57" />
            <rect x="5" y="12.2" width="2" height="2.6" fill="#8B5A2B" />
            <circle cx="4.6" cy="9.6" r="0.8" fill="#E53935" />
            <circle cx="7.6" cy="10.8" r="0.8" fill="#F5C542" />
            <circle cx="6.4" cy="7.2" r="0.7" fill="#E53935" />
          </svg>
        ) : null}
      </div>

      {/* 위 줄 — LIVE·제목 / 방송 화면 닫기(→ 상품 사진으로 보는 화면) */}
      {/* 돌려보기 중 — 영상 전체를 반투명 검정으로 어둡게(유튜브 막대는 빨강·흰색이라 그대로 보임) */}
      <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, pointerEvents: "none", background: "rgba(0,0,0,0.45)", opacity: seekMode ? 1 : 0, transition: "opacity 0.2s" }} />
      {/* 영상 위 투명 판 — 빈 곳 누름을 우리가 직접 받음(유튜브로 손가락이 안 감) */}
      <div aria-hidden="true" onClick={toggleSeek} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, background: "transparent", WebkitTapHighlightColor: "transparent" }} />
      {seekMode ? (
        <LiveSeekControls
          getPos={() => {
            const cur = playerInfo.current;
            const tick = lastTick.current;
            const t = tick.at > 0 && cur.state === 1 ? tick.t + (Date.now() - tick.at) / 1000 : cur.t;
            const d = cur.live ? (cur.seekableEnd ?? cur.d) : cur.d;
            return { t: d > 0 ? Math.min(t, d) : t, d, playing: cur.state === 1, live: cur.live, atLiveHead: cur.atLiveHead };
          }}
          send={(func, args) => { liveResume.onAction(func, args); sendToPlayer(youtubeCommand(func, args || [])); }}
          onHold={(hold) => { if (hold) clearSeekTimer(); else restartSeekTimer(); }}
        />
      ) : null}
      {props.introReplay && showIntroBanner ? (
        <div data-product-intro-replay style={{ position: "absolute", top: "calc(84px + env(safe-area-inset-top))", left: 12, right: 12, margin: "0 auto", maxWidth: 440, borderRadius: 14, background: "rgba(17,17,17,0.92)", padding: 12, zIndex: 3, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 13, color: "#FFFFFF" }}>
          <button type="button" aria-label="소개영상 배너 닫기" title="배너만 닫기 · 영상은 계속 재생" onClick={() => setDismissedIntroKey(props.introReplay!.key)} style={{ position: "absolute", top: 6, right: 6, width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", border: "none", borderRadius: 10, background: "transparent", color: "#FFFFFF", cursor: "pointer" }}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
          <div data-product-intro-summary style={{ flex: "1 1 100%", minWidth: 0, paddingRight: 38, display: "flex", alignItems: "center", gap: 10 }}>
            {props.introReplay.imageUrl ? <img key={props.introReplay.imageUrl} data-product-intro-photo src={props.introReplay.imageUrl} alt={props.introReplay.name} width={44} height={44} onError={event => { event.currentTarget.style.display = "none"; }} style={{ width: 44, height: 44, flexShrink: 0, objectFit: "contain", borderRadius: 8, background: "#FFFFFF" }} /> : null}
            <div style={{ minWidth: 0, flex: 1, lineHeight: 1.5 }}>
              <div title={props.introReplay.name} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 700 }}>{props.introReplay.name}</div>
              <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 8 }}>
                {props.introReplay.priceText ? <strong data-product-intro-price style={{ whiteSpace: "nowrap" }}>{props.introReplay.priceText}</strong> : null}
                <span role="status" style={{ fontSize: 12, color: "#DDDDDD" }}>{introPlayer.status === "loading" ? "소개영상으로 이동 중…" : introPlayer.status === "unavailable" ? "소개영상 재생 불가" : "소개영상 보는 중"}</span>
              </div>
            </div>
          </div>
          <button type="button" onClick={props.onReturnToProduct} style={{ flex: "1 1 0", minWidth: 0, minHeight: 44, alignSelf: "stretch", wordBreak: "keep-all", padding: "8px 10px", lineHeight: 1.35, borderRadius: 10, border: "1px solid #FFFFFF", background: "#FFFFFF", color: "#111111", font: "inherit", fontWeight: 700, cursor: "pointer" }}><span aria-hidden="true">← </span>상품 선택으로 돌아가기</button>
          {behindLive ? <button type="button" onClick={backToLive} style={{ flex: "1 1 0", minWidth: 0, minHeight: 44, alignSelf: "stretch", wordBreak: "keep-all", padding: "8px 10px", lineHeight: 1.35, borderRadius: 10, border: "1px solid #999999", background: "#333333", color: "#FFFFFF", font: "inherit", fontWeight: 600, cursor: "pointer" }}><span aria-hidden="true">● </span>실시간 방송으로 돌아가기</button> : null}
        </div>
      ) : null}
      <div data-live-seek={seekMode ? "1" : "0"} style={{ position: "absolute", left: 0, right: 0, top: 0, padding: "calc(8px + env(safe-area-inset-top)) 16px 8px", display: "flex", alignItems: paused ? "flex-start" : "center", justifyContent: "space-between", gap: "8px", pointerEvents: "none", background: seekMode ? "none" : "linear-gradient(rgba(0,0,0,0.55), rgba(0,0,0,0))", zIndex: 4 }}>
        {/* [07:32 사장님 「숫자 넣으니 제목이 사라짐」] 첫 줄 LIVE·숫자, 둘째 줄 제목(제목이 늘 보이게) */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "4px", minWidth: 0, opacity: seekMode ? 0 : 1, transition: "opacity 0.2s" }}>
          {/* [07:05 사장님] LIVE + 시청자 수(유튜브 동시 시청자) — 오늘만셀러처럼 한 알약 */}
          {/* [2026-11-29 사장님 01:43] LIVE 옆 「주문 방법」 — 누르면 단계 설명(영상은 안 가림) */}
          <span style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: "6px" }}>
          {xmas && !paused ? <LiveXmasHat /> : null}
          <span style={{ display: "inline-flex", alignItems: "stretch", height: "28px", borderRadius: "9999px", overflow: "hidden", fontSize: "13px", fontWeight: 700, flexShrink: 0 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "0 10px", background: paused ? "#707072" : "#D30005" }}>
              <span aria-hidden="true" style={{ width: "6px", height: "6px", borderRadius: "9999px", background: "#FFFFFF" }} />{paused ? "쉬는 중" : "LIVE"}
            </span>
            {/* [2026-11-12 사장님 22:34] 숫자는 «방송 화면을 지금 보는 사람»만, 눈 그림(모바일·PC 모두) — 유튜브 숫자는 여기서 뺌 */}
            {props.watchingViewers != null ? (
              <span aria-label={`방송 보는 사람 ${props.watchingViewers}명`} style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "0 10px 0 8px", background: "rgba(0,0,0,0.5)" }}>
                <IconEyeSmall />
                {props.watchingViewers.toLocaleString("ko-KR")}
              </span>
            ) : null}
          </span>
          <button type="button" aria-label="주문 방법" onClick={() => setGuideOpen(true)} data-live-guide-open style={{ height: "36px", padding: "0 12px", border: "none", borderRadius: "9999px", background: "#FFD400", color: "#111111", fontSize: "13px", fontWeight: 700, fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer", pointerEvents: seekMode ? "none" : "auto", flexShrink: 0, position: "relative" }}>
            <span aria-hidden="true" style={{ position: "absolute", inset: "-8px -4px" }} />
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .6-1.5 1.2-1.5 2.3" /><path d="M12 17h.01" /></svg><span data-guide-label>주문 방법</span>
            <style>{"@media (max-width: 359px){[data-guide-label]{display:none}}"}</style>
          </button>
          </span>
          {/* [2026-11-15 사장님 03:25] 쉬는 동안엔 제목 대신 진한 안내 상자(위쪽 채널 배너 자리 — 사이트 손님은 이미 채널로 들어옴). 라이브로 착각 안 하게 첫 줄 고정 문구 */}
          {pausedNotice ? null : (
            <span style={{ maxWidth: "100%", fontSize: "13px", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textShadow: "0 1px 2px rgba(0,0,0,0.6)" }}>{title || "라이브 방송"}</span>
          )}
          {/* [2026-11-12] 처음/오랜만에 오신 선물 — 받을 손님에게만 보임(서버 설정 꺼지면 안 보임) */}
          {/* 소개영상 안내 띠가 뜰 땐 겹치지 않게 숨김(초 세기·상태는 유지) */}
          <span style={{ display: showIntroBanner ? "none" : "contents" }}><LiveWelcomeChip /></span>
        </div>
          {/* 오른쪽 위 — [2026-11-26 VER3] 소리 · ⋮(더보기) · 닫기(X = 쇼핑몰 화면). 새로고침·채팅 숨기기는 더보기 안 */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0, pointerEvents: "auto" }}>
            <button type="button" onClick={muted ? turnSoundOn : () => { sendToPlayer(youtubeCommand("mute")); setMuted(true); }} aria-label={muted ? "소리 켜기" : "소리 끄기"} aria-pressed={!muted} style={TOP_ROUND_BTN}>
              {muted ? <IconSoundOff /> : <IconSoundOn />}
            </button>
            <button type="button" data-tour="more" onClick={() => setMoreOpen(true)} aria-label={noticeBadge ? `더보기 · 새 글 ${noticeBadge}개` : "더보기"} style={TOP_ROUND_BTN}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="#FFFFFF"><circle cx="12" cy="5" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="12" cy="19" r="1.9" /></svg>
              {noticeBadge ? <span aria-hidden="true" style={{ position: "absolute", top: "-2px", right: "-2px", minWidth: "18px", height: "18px", padding: "0 4px", boxSizing: "border-box", borderRadius: "9999px", background: "#D30005", color: "#FFFFFF", fontSize: "11px", fontWeight: 700, lineHeight: "18px", textAlign: "center" }}>{noticeBadge > 99 ? "99+" : noticeBadge}</span> : null}
            </button>
            <button type="button" onClick={props.onSwitchToShop} aria-label="방송 화면 닫기" style={TOP_ROUND_BTN}>
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
      </div>

      {pausedNotice && pausedFrame ? (
        <div role="status" data-live-paused-box style={{ position: "absolute", left: pausedFrame.x + pausedFrame.w * 0.02, top: `max(calc(52px + env(safe-area-inset-top)), ${Math.round(pausedFrame.y + pausedFrame.h * 0.075)}px)`, width: Math.max(220, pausedFrame.w * 0.58), minHeight: pausedFrame.h * 0.135, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "center", pointerEvents: "none", zIndex: 3, ...PAUSED_BOX }}>
          {pausedLines}
        </div>
      ) : null}

      {/* [2026-11-29 사장님] 영상 속 상품 위젯 자리 — 투명 누름 칸 + 아래 반투명 「상품 보기」(위젯을 두 번 그리지 않음) */}
      {hotspotShown && widgetHotspot && pausedFrame ? (() => {
        const L = pausedFrame.x + pausedFrame.w * widgetHotspot.x, T = pausedFrame.y + pausedFrame.h * widgetHotspot.y;
        const W = pausedFrame.w * widgetHotspot.w, H = pausedFrame.h * widgetHotspot.h;
        return <>
          <button type="button" data-live-widget-hotspot onClick={openHotspotProduct} aria-label={`${featured.current?.name || "지금 소개 중인 상품"} 상품 보기`}
            style={{ position: "absolute", left: L, top: T, width: W, height: H, padding: 0, border: "none", background: "transparent", cursor: "pointer", zIndex: 3, WebkitTapHighlightColor: "transparent" }} />
          <button type="button" data-live-widget-hotspot-label onClick={openHotspotProduct} tabIndex={-1} aria-hidden="true"
            style={{ position: "absolute", left: L + W / 2, top: T + H + 6, transform: "translateX(-50%)", height: 32, padding: "0 14px", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 9999, background: "rgba(0,0,0,0.5)", color: "#FFFFFF", fontSize: 13, fontWeight: 700, fontFamily: "inherit", whiteSpace: "nowrap", cursor: "pointer", zIndex: 3, display: "inline-flex", alignItems: "center", gap: 4 }}>
            상품 보기<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        </>;
      })() : null}

      {/* [2026-11-29 사장님] 위젯 위치 맞추기(관리자) — 네모를 끌어 옮기고 오른쪽 아래 모서리로 크기 조절 */}
      {hotspotEdit && pausedFrame ? (() => {
        const L = pausedFrame.x + pausedFrame.w * hotspotEdit.x, T = pausedFrame.y + pausedFrame.h * hotspotEdit.y;
        const W = pausedFrame.w * hotspotEdit.w, H = pausedFrame.h * hotspotEdit.h;
        return <>
          <div aria-hidden="true" onClick={e => e.stopPropagation()} style={{ position: "absolute", inset: 0, zIndex: 20, background: "rgba(0,0,0,0.25)" }} />
          <div data-live-hotspot-edit onPointerDown={onHotspotPointerDown("move")} onPointerMove={onHotspotPointerMove} onPointerUp={onHotspotPointerUp} onPointerCancel={onHotspotPointerUp}
            style={{ position: "absolute", left: L, top: T, width: W, height: H, zIndex: 21, boxSizing: "border-box", border: "2px dashed #FFD400", background: "rgba(255,212,0,0.18)", touchAction: "none", cursor: "move" }}>
            <span style={{ position: "absolute", left: 4, top: 4, padding: "2px 6px", borderRadius: 4, background: "#FFD400", color: "#111111", fontSize: 12, fontWeight: 700 }}>위젯 자리</span>
            <span role="presentation" onPointerDown={onHotspotPointerDown("size")} onPointerMove={onHotspotPointerMove} onPointerUp={onHotspotPointerUp} onPointerCancel={onHotspotPointerUp}
              style={{ position: "absolute", right: -14, bottom: -14, width: 28, height: 28, borderRadius: 9999, background: "#FFD400", border: "2px solid #111111", touchAction: "none", cursor: "nwse-resize" }} />
          </div>
          <div style={{ position: "absolute", left: 12, right: 12, top: "calc(56px + env(safe-area-inset-top))", zIndex: 22, margin: "0 auto", maxWidth: 420, padding: "10px 12px", borderRadius: 12, background: "rgba(17,17,17,0.92)", color: "#FFFFFF", fontSize: 13, lineHeight: 1.45, textAlign: "center", wordBreak: "keep-all" }}>
            노란 네모를 영상 속 상품 위젯 위에 맞춰 주세요<br />끌면 옮겨지고, 오른쪽 아래 동그라미로 크기를 바꿔요
          </div>
          <div style={{ position: "absolute", left: 12, right: 12, bottom: "calc(92px + env(safe-area-inset-bottom))", zIndex: 22, margin: "0 auto", maxWidth: 420, display: "flex", gap: 8 }}>
            <button type="button" onClick={() => setHotspotEdit(null)} disabled={hotspotBusy} style={{ flex: 1, height: 44, borderRadius: 12, border: "1px solid #555555", background: "#2C2C2E", color: "#FFFFFF", fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>취소</button>
            {widgetHotspot ? <button type="button" onClick={() => void saveHotspot(null)} disabled={hotspotBusy} style={{ flex: 1, height: 44, borderRadius: 12, border: "1px solid #555555", background: "#2C2C2E", color: "#FF8A80", fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>누름 칸 끄기</button> : null}
            <button type="button" onClick={() => void saveHotspot(hotspotEdit)} disabled={hotspotBusy} style={{ flex: 1, height: 44, borderRadius: 12, border: "none", background: "#FFFFFF", color: "#111111", fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>{hotspotBusy ? "저장 중…" : "저장"}</button>
          </div>
        </>;
      })() : null}

      {/* [2026-11-29 사장님 01:43] 소리 켜기 = 가운데 큰 버튼 대신 오른쪽 위 스피커를 화살표로 가리키고 아래에 글씨(영상 안 가림) */}
      {!soundPromptDone && !guideOpen && !entryOpen && !showIntroBanner && !seekMode && !(rpsActive && !focus) ? (
        <button type="button" aria-label="방송 소리 켜기" onClick={turnSoundOn} data-live-sound-hint
          style={{ position: "absolute", top: "calc(56px + env(safe-area-inset-top))", right: `${16 + 40 + 8 + 40 + 8 + 20 - 28}px`, zIndex: 4, display: "flex", flexDirection: "column", alignItems: "flex-end", padding: 0, border: "none", background: "transparent", fontFamily: "inherit", cursor: "pointer", animation: "ruruSoundHint 1.4s ease-in-out infinite" }}>
          <span aria-hidden="true" style={{ width: "56px", display: "flex", justifyContent: "center" }}>
            <svg width="24" height="22" viewBox="0 0 24 22" fill="#FFFFFF" style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.5))" }}><path d="M12 0l11 12h-6.5v10h-9V12H1z" /></svg>
          </span>
          <span style={{ marginTop: "2px", padding: "8px 14px", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "15px", fontWeight: 700, whiteSpace: "nowrap", boxShadow: "0 2px 12px rgba(0,0,0,0.4)" }}>눌러서 소리 켜기</span>
          <style>{"@keyframes ruruSoundHint{0%,100%{transform:translateY(0)}50%{transform:translateY(4px)}}@media (prefers-reduced-motion: reduce){[data-live-sound-hint]{animation:none!important}}"}</style>
        </button>
      ) : null}

      {/* 돌려보는 중 → 지금 방송으로 */}
      {/* 실시간 스트림으로 건너뛰기 — 유튜브 라이브처럼 오른쪽 아래 흰 알약(돌려보기 중에도 보임) */}
      {!showIntroBanner && (behindLive || liveResume.needsTap) ? (
        <button type="button" onClick={backToLive} style={{ position: "absolute", right: "12px", bottom: "calc(140px + env(safe-area-inset-bottom))", height: "40px", padding: "0 16px", border: "none", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "14px", fontWeight: 600, fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: "8px", cursor: "pointer", whiteSpace: "nowrap", zIndex: 2, boxShadow: "0 2px 8px rgba(0,0,0,0.25)" }}>
          <svg aria-hidden="true" width="18" height="14" viewBox="0 0 18 14" fill="#111111"><path d="M0 0l8 7-8 7zM9 0l8 7-8 7z" /></svg>{liveResume.needsTap ? "눌러서 실시간 방송 재생" : "실시간 스트림으로 건너뛰기"}
        </button>
      ) : null}

      {/* 잠시 쉬는 중 안내는 위쪽 제목 자리 상자로 옮김(2026-11-15) */}

      </div>

      {/* 아래쪽 — 채팅 · 주문 알림 · 소개 중 상품 카드(돌려보기 중엔 숨김 — 유튜브 막대를 가리지 않게) */}
      {/* 돌려보기 모드 — 안의 모든 것이 손가락을 막지 않게(유튜브 막대로 그대로) */}
      <style>{`[data-live-seek="1"], [data-live-seek="1"] * { pointer-events: none !important; }`}</style>
      <style>{`html, body { overflow: hidden !important; overscroll-behavior: none !important; }`}</style>
      <style>{`
        [data-live-notice] { max-height: 64px; overflow-y: auto; }
        @media (max-height: 500px) {
          [data-live-chat-heading] { display: none !important; }
          [data-live-notice] { max-height: 36px; }
          [data-featured-product-card] [data-featured-label] { display: none; }
          [data-featured-product-card] [data-featured-image] { height: 44px !important; width: 44px !important; }
        }
        @media (min-width: 640px) and (max-width: 800px) {
          [data-live-catalog-button] { width: 176px !important; gap: 6px !important; }
          [data-live-catalog-button] img { width: 28px !important; height: 36px !important; }
        }
        @media (max-width: 639px) and (max-height: 500px) {
          [data-live-chat-panel]:not([data-live-rps-layout="1"]) { max-height: calc(100dvh - 160px) !important; }
          [data-live-notice] { display: none; }
        }
      `}</style>
      {/* 13:03 사장님 유튜브 캡처 11장 실측: 유튜브도 채팅 뒤(화면 아래 약 45%)를 위에서 아래로 점점 어둡게 깖
          (흰 털 화면 밝기 206 → 맨 아래 80 ≈ 검정 60%). 채팅 칸 위부터만, 손가락 통과, 집중모드·돌려보기엔 숨김 */}
      <div aria-hidden="true" style={{ display: isDesktop || focus || seekMode ? "none" : "block", position: "absolute", left: 0, right: 0, bottom: 0, height: `calc(${CHAT_HEIGHTS[chatView.height]} + 170px + env(safe-area-inset-bottom))`, background: "linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.22) 30%, rgba(0,0,0,0.45) 65%, rgba(0,0,0,0.6) 100%)", pointerEvents: "none" }} />
      {/* [2026-11-12 사장님 22:34] 관리자 — 유튜브 채팅창을 사이트 채팅 옆에 나란히(넓은 PC만) */}
      {adminDual && isDesktop && !focus && pageHost ? (
        <div data-live-yt-chat-panel="1" style={{ position: "absolute", top: 0, bottom: 0, right: desktopChatWidth, width: desktopChatWidth, display: "flex", flexDirection: "column", borderLeft: "1px solid #333333", borderTop: "3px solid #FF0033", background: "#0F0F0F", boxSizing: "border-box", zIndex: 3 }}>
          <div style={{ flexShrink: 0, padding: "20px 16px 16px", borderBottom: "1px solid #333333", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0, fontSize: "16px", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              <svg aria-hidden="true" width="22" height="16" viewBox="0 0 15 11" style={{ flexShrink: 0 }}><rect width="15" height="11" rx="3" fill="#FF0033" /><path d="M6 3.2v4.6L10 5.5z" fill="#FFFFFF" /></svg>유튜브 채팅
            </span>
            {viewCanManage && props.onOpenProductForm ? <button type="button" onClick={() => props.onOpenProductForm?.()} title="단축키 ⌥ Option + N (윈도우 Alt + N)" aria-label="상품 등록 창 열기"
              style={{ flexShrink: 0, height: "32px", padding: "0 12px", border: "none", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "13px", fontWeight: 700, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>+ 상품 등록</button> : null}
            <span aria-label={`유튜브 시청자 ${props.viewers ?? "-"}명`} style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: "6px", height: "32px", padding: "0 10px", border: "1px solid #444444", borderRadius: "9999px", background: "#1F1F1F", fontSize: "13px", fontWeight: 600 }}>
              <svg aria-hidden="true" width="16" height="12" viewBox="0 0 16 12"><rect width="16" height="12" rx="3" fill="#FF0000" /><path d="M6.5 3.5v5l4-2.5z" fill="#FFFFFF" /></svg>
              {props.viewers != null ? props.viewers.toLocaleString("ko-KR") : "-"}
            </span>
          </div>
          <iframe title="루루동이 유튜브 채팅창" src={`https://www.youtube.com/live_chat?v=${encodeURIComponent(videoId)}&embed_domain=${encodeURIComponent(pageHost)}&dark_theme=1`} style={{ flex: 1, minHeight: 0, width: "100%", border: 0, background: "#0F0F0F" }} />
        </div>
      ) : null}
      {watchersOpen ? (
        <div role="dialog" aria-label="지금 방송 보는 사람" onClick={() => setWatchersOpen(false)} style={{ position: "absolute", inset: 0, zIndex: 60, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(400px, 100%)", maxHeight: "80vh", display: "flex", flexDirection: "column", background: "#FFFFFF", color: "#111111", borderRadius: "16px", overflow: "hidden" }}>
            <div style={{ padding: "16px 16px 12px", borderBottom: "1px solid #E5E5E5", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "16px", fontWeight: 700 }}>지금 접속 {watchers.total ?? props.siteViewers ?? "-"}명{watchers.test ? <span style={{ fontSize: "13px", fontWeight: 600, color: "#707072" }}> (실제) · 테스트 {watchers.test.site}명</span> : null}</div>
                <div style={{ fontSize: "13px", color: "#707072", marginTop: "2px" }}>방송 보는 중 {watchers.watching ?? props.watchingViewers ?? "-"} · 사이트만 {watchers.state === "ready" ? watchers.others.length : "-"} · 10초마다 새로</div>
              </div>
              <button type="button" onClick={() => setWatchersOpen(false)} style={{ flexShrink: 0, height: "36px", padding: "0 14px", border: "1px solid #E5E5E5", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "13px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>닫기</button>
            </div>
            <div style={{ overflowY: "auto", padding: "4px 0" }}>
              {watchers.state === "error" ? <div style={{ padding: "16px", fontSize: "13px", color: "#D30005" }}>{watchers.message}</div>
                : watchers.state === "loading" && !watchers.rows.length ? <div style={{ padding: "16px", fontSize: "13px", color: "#707072" }}>불러오는 중…</div>
                : (["live", "site"] as const).map((sec) => {
                  const list = sec === "live" ? watchers.rows : watchers.others;
                  return (
                    <div key={sec}>
                      <div style={{ position: "sticky", top: 0, padding: "10px 16px 6px", background: "#F5F5F5", fontSize: "13px", fontWeight: 700, color: "#111111" }}>
                        {sec === "live" ? "방송 화면 보는 중" : "사이트만 접속 · 방송 화면은 안 봄"} {list.length}명
                      </div>
                      {!list.length ? <div style={{ padding: "10px 16px", fontSize: "13px", color: "#707072" }}>없어요</div> : list.map((w) => (
                        <div key={w.key} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 16px", borderBottom: "1px solid #F0F0F0", fontSize: "14px" }}>
                          <span style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{w.nickname || "닉네임 없음"}</span>
                          {w.name ? <span style={{ color: "#707072", whiteSpace: "nowrap" }}>{w.name}</span> : null}
                          {w.test || w.staff ? <span style={{ marginLeft: "auto", flexShrink: 0, height: "24px", lineHeight: "24px", padding: "0 8px", borderRadius: "8px", background: w.test ? "#111111" : "#FFE066", color: w.test ? "#FFFFFF" : "#332600", fontSize: "12px", fontWeight: 600 }}>{w.test ? "테스트" : "관리자"}</span>
                            : !w.member ? <span style={{ marginLeft: "auto", flexShrink: 0, fontSize: "12px", color: "#707072" }}>{w.nickname ? "회원 확인 안 됨" : "로그인 전"}</span> : null}
                        </div>
                      ))}
                    </div>
                  );
                })}
              {watchers.test ? (
                <div>
                  <div style={{ position: "sticky", top: 0, padding: "10px 16px 6px", background: "#F5F5F5", fontSize: "13px", fontWeight: 700, color: "#111111" }}>
                    테스트 {watchers.test.site}명 · 방송 화면 {watchers.test.watching} <span style={{ fontWeight: 400, color: "#707072" }}>(위 숫자와 손님 화면 숫자에는 안 들어가요)</span>
                  </div>
                  {watchers.test.rows.length ? watchers.test.rows.map((w) => (
                    <div key={`t-${w.key}`} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 16px", borderBottom: "1px solid #F0F0F0", fontSize: "14px" }}>
                      <span style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{w.nickname}</span>
                      <span style={{ color: "#707072", whiteSpace: "nowrap", fontSize: "12px" }}>{w.name}{w.live === false ? " · 사이트만" : ""}</span>
                      <span style={{ marginLeft: "auto", flexShrink: 0, fontSize: "12px", fontWeight: 700, color: "#707072" }}>TEST</span>
                    </div>
                  )) : <div style={{ padding: "10px 16px", fontSize: "13px", color: "#707072" }}>지금은 없어요</div>}
                  {watchers.test.orderedNicks.length ? <div style={{ padding: "10px 16px", fontSize: "12px", color: "#707072" }}>이번 방송 테스트 주문 닉네임 {watchers.test.orderedNicks.length}개 · {watchers.test.orderedNicks.slice(0, 20).join(", ")}</div> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <div data-live-chat-panel="1" data-live-rps-layout={rpsActive ? "1" : "0"} data-live-seek={!isDesktop && seekMode ? "1" : "0"} style={{ display: focus ? "none" : "flex", position: "absolute", left: isDesktop ? "auto" : "16px", right: isDesktop ? 0 : "16px", bottom: isDesktop ? 0 : bottomBarHeight === null ? "calc(78px + env(safe-area-inset-bottom))" : `${bottomBarHeight + (newYear ? LIVE_BAR_RISE : 4)}px`, flexDirection: "column", gap: "8px", pointerEvents: isDesktop ? "auto" : "none", opacity: !isDesktop && seekMode ? 0.06 : 1, transition: "opacity 0.2s", ...(isDesktop ? { top: 0, width: desktopChatWidth, padding: "0 16px", boxSizing: "border-box", borderLeft: "1px solid #333333", ...(adminDual ? { borderTop: "3px solid #3EA6FF" } : {}), background: "#0F0F0F", minHeight: 0 } : { maxHeight: rpsActive ? rpsOverlayBottom ? `max(0px, calc(100% - ${rpsOverlayBottom + (bottomBarHeight ?? 78) + 16}px))` : "28dvh" : "min(52dvh, 460px)" }) }}>
        {chat?.staffNeedsVerify && !focus ? (
          <button type="button" onClick={() => chat.onVerifyIdentity?.()} data-live-staff-verify style={{ flexShrink: 0, margin: isDesktop ? "12px 0 0" : 0, minHeight: 44, width: "100%", border: "1px solid #E0B400", borderRadius: 8, background: "#FFF6CC", color: "#111", fontSize: 14, fontWeight: 600, fontFamily: "inherit", padding: "10px 12px", textAlign: "left", cursor: "pointer", pointerEvents: "auto" }}>
            관리 도구가 꺼져 있어요 · 눌러서 카카오 본인 확인
            <span style={{ display: "block", fontSize: 12, fontWeight: 400, color: "#5A5A5A", marginTop: 2 }}>확인하면 유튜브 채팅창·자주 쓰는 말·접수가 다시 나와요</span>
          </button>
        ) : null}
        {isDesktop ? <div data-live-chat-heading style={{ flexShrink: 0, padding: "20px 0 16px", borderBottom: "1px solid #333333", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0, ...(adminDual ? { flexWrap: "wrap", rowGap: "10px" } : {}) }}>
          {adminDual ? (
            <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0, flex: "1 1 100%" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "16px", fontWeight: 700, whiteSpace: "nowrap" }}>
                <span aria-hidden="true" style={{ width: "10px", height: "10px", borderRadius: "9999px", background: "#3EA6FF", flexShrink: 0 }} />사이트 채팅
              </span>
              {hasYtRows ? (
                <button type="button" aria-pressed={siteShowYt} onClick={() => setSiteShowYt(!siteShowYt)} title={siteShowYt ? "유튜브에서 가져온 글도 같이 보는 중" : "유튜브 글은 왼쪽 칸에서 — 눌러서 같이 보기"}
                  style={{ flexShrink: 0, height: "28px", padding: "0 10px", borderRadius: "9999px", border: siteShowYt ? "1px solid #FF0033" : "1px solid #3A3A3A", background: siteShowYt ? "rgba(255,0,51,0.15)" : "#1F1F1F", color: siteShowYt ? "#FFFFFF" : "#AAAAAA", fontSize: "12px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
                  {siteShowYt ? "유튜브 글 같이 보는 중" : "유튜브 글도 보기"}
                </button>
              ) : null}
            </span>
          ) : hasYtRows ? <ChatModeSelect mode={ytChatMode.mode} onChange={ytChatMode.setMode} /> : <span style={{ fontSize: "16px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>루루동이 실시간 채팅</span>}
          {/* [2026-12-07 17:29·17:32 사장님 「PC로 일하면서 방송 체크하려고」] 관리자(채팅 관리 권한) PC 화면만 — 지금 방송 유튜브 화면을 새 창으로 */}
          {videoId && chat?.canManage ? <button type="button" onClick={() => window.open(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, "_blank", "noopener")} aria-label="유튜브 라이브로 가기" title="유튜브 라이브로 가기"
            style={{ flexShrink: 0, minHeight: 36, padding: "6px 10px", border: "1px solid #3A3A3A", borderRadius: 8, background: "#1F1F1F", color: "#F1F1F1", fontWeight: 700, fontSize: 12, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <svg aria-hidden="true" width="18" height="13" viewBox="0 0 15 11"><rect width="15" height="11" rx="3" fill="#FF0033" /><path d="M6 3.2v4.6L10 5.5z" fill="#FFFFFF" /></svg>유튜브
          </button> : null}
          {chat?.canManage ? <button type="button" onClick={() => { setOperatorMode(v => !v); setQuickOpen(false); setWatchersOpen(false); setModTarget(null); setChatMenu(null); }} aria-label={operatorMode ? "시청자 모드로 보기" : "관리자 모드로 돌아가기"} style={{ fontSize: 12, padding: "6px 9px", border: "1px solid #555", borderRadius: 8, background: operatorMode ? "#303030" : "#fff", color: operatorMode ? "#fff" : "#111", cursor: "pointer", whiteSpace: "nowrap" }}>{operatorMode ? "시청자 모드" : "관리자 복귀"}</button> : null}
          {viewCanAccept ? <button type="button" onClick={() => setAcceptOpen((v) => !v)} aria-pressed={acceptOpen} aria-label="방송 접수 목록 보기" title="채팅 글에 마우스를 올리고 「접수」를 누르면 여기에 모여요"
            style={{ flexShrink: 0, minHeight: 36, padding: "6px 10px", border: acceptOpen ? "1px solid #FFFFFF" : "1px solid #2E6B43", borderRadius: 8, background: acceptOpen ? "#FFFFFF" : "#16301F", color: acceptOpen ? "#111111" : "#8BE0A8", fontWeight: 700, fontSize: 12, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
            접수 {accepts.items.length}{acceptTodo ? <span style={{ marginLeft: 6, padding: "1px 6px", borderRadius: 9999, background: "#D30005", color: "#FFFFFF" }}>할 일 {acceptTodo}</span> : null}
          </button> : null}
          {/* [2026-11-12] 관리자 — 방송 보는 중 / 사이트 전체, 누르면 누가 보는지 */}
          {viewCanManage ? <button type="button" onClick={() => setWatchersOpen(true)} aria-label="지금 방송 보는 사람 목록 보기"
            style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: "6px", height: "32px", padding: "0 10px", border: "1px solid #444444", borderRadius: "9999px", background: "#1F1F1F", color: "#FFFFFF", fontSize: "13px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
            <IconEyeSmall size={14} />{props.watchingViewers ?? "-"}<span style={{ color: "#AAAAAA", fontWeight: 400 }}>· 사이트 {props.siteViewers ?? "-"}</span>
          </button> : null}
        </div> : null}
        {latestToast ? (
          <div role="status" aria-atomic="true" style={{ display: "flex", flexShrink: 0 }}>
            <span key={latestToast.key} className="ruru-live-watch-toast" style={{ display: "inline-flex", alignItems: "center", height: "32px", maxWidth: "100%", padding: "0 12px", borderRadius: "9999px", background: "rgba(0,0,0,0.55)", fontSize: "13px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {latestToast.nickname}님 구매 감사합니다
            </span>
          </div>
        ) : null}
        {chat && chat.notice ? (
          <div data-live-notice style={{ flexShrink: 0, alignSelf: "flex-start", maxWidth: "100%", padding: "6px 12px", borderRadius: "12px", background: "rgba(0,0,0,0.6)", fontSize: "13px", fontWeight: 600, lineHeight: 1.45, wordBreak: "keep-all", overflowWrap: "anywhere" }}>
            <span style={{ color: "#FFD43B", marginRight: "6px" }}>공지</span>{chat.notice}
          </div>
        ) : null}
        {chat && (chat.messages.length > 0 || isDesktop || greetOpen) ? (
          <div style={{ position: "relative", width: "100%", minHeight: 0, display: "flex", flexDirection: "column", ...(isDesktop ? { flex: 1, order: 3 } : {}) }}>
          <div
            ref={chatBoxRef}
            role="log"
            aria-label="채팅"
            aria-live="polite"
            tabIndex={0}
            // [09:39 사장님 「빈 곳 톡 잘 안 먹힘」] 글 줄이 화면 폭 끝까지라 «빈 곳»이 줄 사이 8px 뿐이었음 →
            //   채팅 칸 어디든(글 줄 포함) 짧게 «톡» 누르면 재생 막대. 끌기(8px↑)·길게 누르기(0.45초↑, 관리 창)·「담기 ›」 줄은 제외.
            onPointerDown={(e) => { chatTapRef.current = { x: e.clientX, y: e.clientY, t: Date.now() }; }}
            onClick={(e) => {
              const d = chatTapRef.current;
              chatTapRef.current = null;
              if (isDesktop || !d || modTarget) return;
              if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || Date.now() - d.t > 450) return;
              toggleSeek();
            }}
            style={{ minHeight: 0, pointerEvents: "auto", overscrollBehavior: "contain", maxHeight: isDesktop ? "none" : CHAT_HEIGHTS[chatView.height], height: isDesktop ? "100%" : undefined, overflowY: "auto", scrollbarWidth: isDesktop ? "thin" : "none", display: "flex", flexDirection: "column", gap: "8px", maskImage: isDesktop ? "none" : "linear-gradient(transparent, #000 24px)", WebkitMaskImage: isDesktop ? "none" : "linear-gradient(transparent, #000 24px)", padding: "16px 0 0 0", boxSizing: "border-box", width: "100%" }}
          >
            <div ref={chatContentRef} style={{ display: "flex", flexDirection: "column", gap: "8px", flexShrink: 0 }}>
            {viewCanManage && (chat?.messages.length ?? 0) >= 40 && (olderChat.bc !== (props.broadcastId || "") || olderChat.more) ? (
              <button type="button" disabled={olderChat.loading} onClick={() => void loadOlderChat()}
                style={{ alignSelf: "center", height: 32, padding: "0 14px", borderRadius: 9999, border: "1px solid #444", background: "#1F1F1F", color: "#DDDDDD", fontSize: 12, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", pointerEvents: "auto" }}>
                {olderChat.loading ? "불러오는 중…" : "이전 글 더 보기"}
              </button>
            ) : null}
            {greetingAnchor?.afterId === null ? greetingRow : null}
            {chatRows.map((m) => { const palette=notificationPresentation(m); const color = m.badge === "bot" ? "#FFFFFF" : (chatColorMap.get(m.id) || "#FFFFFF");
              const displayNick = viewerMode ? m.nickname.replace(/^\[테스트\]\s*/, "") : m.nickname;
              // 루루동이AI — 이 화면에만 끼운 알림 줄(번호가 소수)은 관리 창 없음 / 상품 안내 줄은 누르면 그 상품 옵션 창
              const localLine = !Number.isInteger(m.id);
              const canMod = !viewerMode && chat.canModerate && !localLine && !m.deletedByAuthor && !m.privateCommand;
              const canPress = canMod || (!m.deletedByAuthor && !m.privateCommand && Boolean(chat.ownIds?.includes(m.id)));
              const botProduct = m.badge === "bot" && !m.deletedByAuthor ? parseBotRef(m.botRef) : null;
              const fromYoutube = m.badge !== "bot" && (m.botRef || "").startsWith("yt:");
              return (
              <Fragment key={m.id}><div
                data-chat-id={m.id}
                onPointerDown={(e) => { downAt.current = { x: e.clientX, y: e.clientY }; if (canPress && e.button === 0) startPress(m); }}
                onPointerMove={(e) => { const d = downAt.current; if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) endPress(); }}
                onPointerUp={canPress ? endPress : undefined}
                onPointerLeave={canPress ? endPress : undefined}
                onPointerCancel={canPress ? endPress : undefined}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openChatMenu(m, e.clientX, e.clientY, canMod); }}
                onClick={botProduct ? (e) => {
                  e.stopPropagation(); // 「담기 ›」 줄은 상품 창만(재생 막대 안 띄움)
                  const d = downAt.current;
                  if (modTarget || (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8)) return; // 길게 누름·끌기는 열지 않음
                  props.onOpenProduct(botProduct.productId, botProduct.detailName || undefined);
                } : undefined}
                role={botProduct ? "button" : undefined}
                style={{ cursor: botProduct ? "pointer" : undefined, pointerEvents: "auto", touchAction: "pan-y", display: "flex", alignItems: "flex-start", gap: "12px", maxWidth: "100%", color, fontSize: !isDesktop && chatView.size === "base" ? "15px" : CHAT_SIZES[chatView.size], fontWeight: chatView.bold ? 700 : isDesktop ? 400 : 500, WebkitFontSmoothing: "antialiased", letterSpacing: "normal", lineHeight: !isDesktop && chatView.size === "base" ? "21px" : CHAT_LINE_H[chatView.size], wordBreak: "break-word", textShadow: isDesktop ? "none" : CHAT_TEXT_SHADOW, userSelect: viewCanManage ? "none" : "auto", WebkitUserSelect: viewCanManage ? "none" : "auto" }}
              >
                {/* 유튜브처럼 [사진][닉네임 · 표시 · 글] — 글이 길어 다음 줄로 가면 사진 밑이 아니라 닉네임 시작 자리에 맞춰 내려감.
                    상자 없이 글자만 — 닉네임과 글은 같은 색(사람마다 정해진 색, 바로 위 다른 사람과는 절대 같은 색 안 됨).
                    관리자는 글 줄을 길게 누르면 관리 창(고정은 왕관 두 사람만) */}
                <ChatProfileAvatar src={palette?.avatar || m.avatar} nick={palette?.nickname || displayNick} frame={palette?.frame || staffAvatarFrame(m.badge)} color={palette ? undefined : color} photo={fromYoutube ? ytPhotos[m.nickname] : undefined} />
                <span style={{ minWidth: 0, flex: 1, opacity: m.deletedByAuthor ? 0.55 : 1 }}>
                  {m.deletedByAuthor ? <span style={{ display: "block", fontSize: 12, color: "#ccc", marginBottom: 3 }}>작성자가 삭제한 글 · 관리자에게만 표시</span> : null}
                  {m.privateCommand ? <span style={{ display: "block", fontSize: 12, color: "#a8c7fa", marginBottom: 3 }}>나만 보이는 명령어</span> : null}
                  {/* [12:54 사장님 「유튜브랑 똑같이」] 사장님 유튜브 캡처에서 잰 값: 닉네임 흐린 흰색(약 80%)·보통 굵기, 글 흰색·보통 굵기 */}
                  {/* [13:44 사장님 「닉네임만 연한 색」] 닉네임만 사람마다 정해진 색을 흰색과 반쯤 섞은 연한 색(글은 흰색 그대로), 루루동이 안내는 흐린 흰색 */}
                  <span style={{ fontWeight: chatView.bold ? 700 : isDesktop ? 400 : 600, color: palette?.nick || softNickColor(color) }}>{displayNick}</span>
                  <ChatBadge badge={m.badge} palette={palette} />
                  {/* [2026-12-06] 유튜브 채팅에서 가져온 글 — 닉네임 옆 작은 유튜브 표시(사이트 손님 글과 구분) */}
                  {fromYoutube ? <svg role="img" aria-label="유튜브 채팅" width="15" height="11" viewBox="0 0 15 11" style={{ display: "inline-block", marginLeft: "5px", verticalAlign: "-1px" }}><rect width="15" height="11" rx="3" fill="#FF0033" /><path d="M6 3.2v4.6L10 5.5z" fill="#FFFFFF" /></svg> : null}
                  {botProduct ? <ChatProductThumb src={chatProductPhoto(props.items, botProduct)} name="안내 상품 사진" /> : null}
                  <span style={{ marginLeft: m.badge || fromYoutube ? "4px" : "8px", color: "#FFFFFF" /* 글은 유튜브처럼 늘 흰색 — 연한 색 글은 밝은 배경에서 안 읽힘(12:49), 닉네임만 사람 색 */ }}>{fromYoutube ? <YtChatBody body={m.body} map={ytEmojiMap} /> : <ChatBodyView body={m.body} emojis={emojiMap} ytMap={ytEmojiMap} />}</span>
                  {botProduct ? (
                    <span style={{ display: "inline", marginLeft: "6px", color: "inherit", fontSize: "1em", fontWeight: 500, textDecoration: "underline", textUnderlineOffset: "3px", whiteSpace: "nowrap" }}>‹ 담기</span>
                  ) : null}
                {viewCanAccept && !localLine && m.badge !== "bot" && !m.deletedByAuthor && !m.privateCommand ? (() => { /* [2026-12-17] 채팅 관리자(R)·왕관 글도 접수 가능 — 에이치_더블처럼 관리자 표시가 있는 손님도 주문함 */
                  const on = accepts.acceptedIds.has(m.id);
                  return (
                    <button type="button" data-accept-btn={on ? "on" : "off"} disabled={accepts.busyIds.has(m.id)}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={async (e) => { e.stopPropagation(); const r = await accepts.toggle(m.id, !on); if (r.ok && !on) { setAcceptEditMid(m.id); setAcceptOpen(true); } setChatHint(r.ok ? (on ? `${displayNick} 접수 취소` : `${displayNick} 접수 · 오른쪽에서 상품을 적어 주세요`) : (r.message || "저장하지 못했어요.")); }}
                      aria-label={on ? `${displayNick} 접수 취소` : `${displayNick} 접수`}
                      title={on ? "누르면 접수 취소" : "방송 접수 목록에 넣기"}
                      style={{ display: "inline-flex", alignItems: "center", verticalAlign: "middle", marginLeft: 8, height: 26, padding: "0 10px", borderRadius: 9999, border: on ? "1px solid #2E6B43" : "1px solid #555", background: on ? "#16301F" : "#262626", color: on ? "#8BE0A8" : "#FFFFFF", fontSize: 12, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
                      {on ? "✓ 접수" : "접수"}
                    </button>
                  );
                })() : null}
                </span>
              </div>{greetingAnchor?.afterId === m.id ? greetingRow : null}</Fragment>
            ); })}
            </div>
          </div>
          {!chatAtBottom ? (
            // 유튜브처럼 채팅 가운데 아래 흰 동그라미 화살표 — 누르면 맨 아래(새 글)로
            <button type="button" onClick={chatToBottom} aria-label="새 글 보기" style={{ pointerEvents: "auto", position: "absolute", left: "50%", bottom: "4px", transform: "translateX(-50%)", width: "40px", height: "40px", border: "none", borderRadius: "9999px", background: "#FFFFFF", boxShadow: "0 2px 8px rgba(0,0,0,0.35)", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
              <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
            </button>
          ) : null}
          </div>
        ) : null}
        {chat && chat.pinned ? (
          // 고정 댓글 — PC는 채팅 목록 위, 폰은 입력 줄 바로 위. 누르면 전체 글 펼침/접기.
          //   왕관 표시 두 사람은 길게 누르면 고정 해제 등 관리 창
          <div
            role="button"
            tabIndex={0}
            aria-expanded={pinOpen}
            aria-label="고정 댓글"
            data-live-scroll={isDesktop ? "1" : undefined}
            onClick={() => {
              if (modTarget) return;
              // [14:52 사장님 「고정인데 누를 때마다 왜 움직여」] 다 보이는 글은 눌러도 그대로(펼칠 게 있을 때만 펼침)
              const el = pinTextRef.current;
              if (!pinOpen && el && el.scrollWidth <= el.clientWidth + 1) return;
              setPinOpen((v) => !v);
            }}
            onPointerDown={!viewerMode && chat.canPin ? (e) => { if (e.button === 0) startPress(chat.pinned!); } : undefined}
            onPointerUp={!viewerMode && chat.canPin ? endPress : undefined}
            onPointerLeave={!viewerMode && chat.canPin ? endPress : undefined}
            onPointerCancel={!viewerMode && chat.canPin ? endPress : undefined}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openChatMenu(chat.pinned!, e.clientX, e.clientY, !viewerMode && chat.canPin && Number.isInteger(chat.pinned!.id)); }}
            style={{ ...(isDesktop ? { order: 2, flexShrink: 0, maxHeight: "30%", overflowY: "auto" } : {}), pointerEvents: "auto", display: "flex", alignItems: isDesktop && pinOpen ? "flex-start" : "center", gap: "8px", width: "100%", boxSizing: "border-box", minHeight: "44px", padding: "8px 12px", borderRadius: "22px", background: "rgba(28,28,28,0.88)", color: "#FFFFFF", fontSize: CHAT_SIZES[chatView.size], lineHeight: 1.45, cursor: "pointer", userSelect: "none", WebkitUserSelect: "none" }}
          >
            <ChatProfileAvatar src={chat.pinned.avatar} nick={chat.pinned.nickname} frame={staffAvatarFrame(chat.pinned.badge)} />
            <span style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", height: "24px", padding: "0 8px", borderRadius: "9999px", background: "rgba(255,255,255,0.16)", fontSize: "13px", fontWeight: 700, whiteSpace: "nowrap", maxWidth: "40%", overflow: "hidden", textOverflow: "ellipsis" }}>
              {chat.pinned.nickname}<ChatBadge badge={chat.pinned.badge} />
            </span>
            {/* 줄 높이 = 이모티콘 높이(2em) — 한 줄로 접혀 있어도 이모티콘 위아래가 안 잘리고, 펼쳐도 줄 높이가 같아 안 움직임 */}
            <span ref={pinTextRef} style={{ flex: 1, minWidth: 0, lineHeight: "2em", padding: "0.15em 0", fontWeight: chatView.bold ? 700 : 500, ...(pinOpen ? { wordBreak: "break-word" } : { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }) }}><ChatBodyView body={chat.pinned.body} emojis={emojiMap} /></span>
          </div>
        ) : null}
        <div style={{order: isDesktop ? 4 : undefined, flexShrink: 0}}>{rpsActive || hideCardForHotspot ? null : pinnedProductCard}</div>
        {isDesktop && !chat ? <div style={{ flex: 1 }} /> : null}
        {isDesktop && chat?.canWrite && !focus ? composer : null}
      </div>

      {rpsActive && !focus && <div ref={rpsOverlayRef} data-live-rps-overlay className="rps-live-overlay" style={{left:isDesktop?16:12,right:isDesktop?videoAreaRight:12,paddingRight:isDesktop?16:0}}><RpsWidget key={rps.state?.id} game={rps} showSetup={rpsShowSetup} broadcastId={props.broadcastId} onAdmin={() => setRpsAdminOpen(true)}/></div>}
      {rpsAdminOpen && !viewerMode && (rps.admin || chat?.canGrant) && <RpsAdmin game={rps} broadcastId={props.broadcastId} onSaved={() => { if (!rps.state?.id || rps.state.status === 'closed') setRpsLaunchKey(rpsSetupKey); }} onClose={() => setRpsAdminOpen(false)}/>}

      {/* 맨 아래 줄 — [2026-11-26 VER3 시안 LiveClean] 폰 = [채팅하기…][상품 N][주문서 N] 알약 3개(유튜브 앱처럼), 더보기는 위 오른쪽 ⋯ 로.
          겨울 테마면 아래 줄만 짙은 초록 + 금색 선, 주문서 빨강(영상은 안 가림). PC 는 예전 넓은 상품 버튼 + 주문서. */}
      <div ref={bottomBarRef} data-live-bottom-bar style={{ position: "absolute", left: 0, right: isDesktop ? videoAreaRight : 0, bottom: 0, padding: newYearBarOnPc ? "28px 12px calc(8px + env(safe-area-inset-bottom))" : isDesktop ? "8px 12px calc(8px + env(safe-area-inset-bottom))" : newYear ? "28px 12px calc(10px + env(safe-area-inset-bottom))" : "10px 12px calc(10px + env(safe-area-inset-bottom))", display: "flex", flexWrap: isDesktop ? "wrap" : "nowrap", alignItems: "center", justifyContent: isDesktop ? "center" : undefined, gap: isDesktop ? "16px" : "8px", background: xmas ? "#123A2C" : newYear ? (isDesktop && !newYearBarOnPc ? "#34386F" : "linear-gradient(transparent 12px, #34386F 22px)") : isDesktop ? "#000000" : "#0F0F0F", borderTop: xmas ? "2px solid #C9A24A" : undefined }}>
        {xmas ? <LiveXmasSnowDrift /> : null}
        {xmas ? <LiveXmasGarland /> : null}
        {xmas ? <LiveXmasSleigh /> : null}
        {newYear ? <LiveNewYearBar wide={isDesktop && !newYearBarOnPc} /> : null}
        {isDesktop ? (
        <button type="button" data-live-catalog-button onClick={() => openProductList("all")} aria-label={`방송 상품 목록 보기 (${totalCount}개)`} style={{ position: "relative", flexShrink: 0, width: isDesktop ? "208px" : "52px", height: "52px", padding: isDesktop ? "4px 12px 4px 4px" : 0, border: "2px solid #FFFFFF", borderRadius: "12px", background: "#F5F5F5", fontFamily: "inherit", cursor: "pointer", ...(isDesktop ? { display: "flex", alignItems: "center", gap: "10px", color: "#111111" } : {}) }}>
          {thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumbUrl} alt="" style={{ width: isDesktop ? "40px" : "100%", height: "100%", objectFit: "cover", display: "block", borderRadius: "10px" }} />
          ) : (
            <span style={{ display: "flex", width: isDesktop ? "40px" : "100%", height: "100%", alignItems: "center", justifyContent: "center" }}><IconGridDark /></span>
          )}
          {isDesktop ? <>
            <span style={{ fontSize: "16px", fontWeight: 700, whiteSpace: "nowrap" }}>상품 목록</span>
            <span style={{ marginLeft: "auto", fontSize: "14px", fontWeight: 600, whiteSpace: "nowrap" }}>{totalCount > 999 ? "999+" : totalCount}개</span>
          </> : <span aria-hidden="true" style={{ position: "absolute", top: "-8px", right: "-8px", minWidth: "24px", height: "24px", padding: "0 6px", boxSizing: "border-box", borderRadius: "9999px", background: "#FFFFFF", color: "#111111", fontSize: "13px", fontWeight: 700, lineHeight: "24px", textAlign: "center", boxShadow: "0 0 0 1px rgba(0,0,0,0.15)" }}>{totalCount > 999 ? "999+" : totalCount}</span>}
        </button>
        ) : (
          <>
            {chat && chat.canWrite && !focus ? (
              <div data-tour="chat" style={{ flex: 1, minWidth: 0, height: "44px", borderRadius: "9999px", background: xmas || newYear ? "rgba(255,255,255,0.14)" : "#272727", display: "flex", alignItems: "center", overflow: "hidden" }}>
                <button type="button" onClick={() => openCompose(false)} style={{ flex: 1, minWidth: 0, height: "100%", border: "none", background: "transparent", color: "#AAAAAA", fontSize: "14px", fontWeight: 500, fontFamily: "inherit", cursor: "pointer", display: "inline-flex", alignItems: "center", padding: canEmoji ? "0 0 0 16px" : "0 16px", textAlign: "left", whiteSpace: "nowrap", overflow: "hidden" }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>채팅하기…</span>
                </button>
                {canPickEmoji ? (
                  <button type="button" onClick={() => openCompose(true)} aria-label="이모티콘" style={{ flexShrink: 0, width: "44px", height: "100%", border: "none", background: "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
                    <IconSmile color="#FFFFFF" />
                  </button>
                ) : null}
              </div>
            ) : <span style={{ flex: 1 }} />}
            <button type="button" data-live-catalog-button onClick={() => openProductList("all")} aria-label={`방송 상품 목록 보기 (${totalCount}개)`} style={{ flexShrink: 0, height: "44px", padding: "0 14px", border: "none", borderRadius: "9999px", background: xmas || newYear ? "rgba(255,255,255,0.14)" : "#272727", color: "#FFFFFF", fontSize: "14px", fontWeight: 700, fontFamily: "inherit", display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", whiteSpace: "nowrap" }}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M5 8h14l-1.2 12H6.2z" /><path d="M9 10V7a3 3 0 0 1 6 0v3" /></svg>
              {/* [2026-11-29 리뉴얼 9차] 그림만 있을 땐 작은 화면에서 휴지통처럼 보였음(390 렌더 실측) → 「상품」 글자 함께 */}
              상품 {totalCount > 999 ? "999+" : totalCount}
            </button>
            <button type="button" data-tour="cart" onClick={props.onOpenCart} aria-label={cartCount > 0 ? `주문서 ${cartCount}개` : "주문서"} style={{ flexShrink: 0, height: "44px", padding: "0 16px", border: "none", borderRadius: "9999px", background: xmas ? "#C0262D" : newYear ? "#F1C65A" : "#FFFFFF", color: xmas ? "#FFFFFF" : "#111111", fontSize: "14px", fontWeight: 800, fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
              주문서{cartCount > 0 ? ` ${cartCount > 99 ? "99+" : cartCount}` : ""}
            </button>
          </>
        )}
        {isDesktop ? (
          <BarBtn label="주문서" badge={cartCount} badgeRed onClick={props.onOpenCart}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="#FFFFFF"><path d="M6 8h12l1 13H5zM9 8V7a3 3 0 016 0v1" stroke="#FFFFFF" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          </BarBtn>
        ) : null}
      </div>

      {/* 더보기 — [2026-11-12 23:29 사장님 「더보기 메뉴도 그렇고」] 영상 위에 글자만 떠 있어 뒤 화면·인사하기 줄과 겹쳐 읽기 어려웠음
          → 아래에서 올라오는 어두운 판 + 두 칸 큰 버튼(그림 왼쪽·글자 오른쪽). 손님이 자주 쓰는 것(주문내역·공지)부터. */}
      {moreOpen ? (
        <div role="dialog" aria-modal="true" aria-label="더보기" onClick={() => setMoreOpen(false)} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "flex-end", justifyContent: isDesktop ? "flex-start" : "center" }}>
          <div data-live-more-panel onClick={(e) => e.stopPropagation()} style={{ boxSizing: "border-box", width: isDesktop ? "360px" : "100%", maxWidth: "560px", ...(isDesktop ? { marginLeft: `calc((100% - ${videoAreaRight || "0px"}) / 2 - 180px)`, marginBottom: "84px", borderRadius: "16px" } : { borderRadius: "16px 16px 0 0" }), background: "#1C1C1E", color: "#FFFFFF", padding: isDesktop ? "8px 12px 12px" : "8px 12px calc(12px + env(safe-area-inset-bottom))" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: "44px", padding: "0 4px 4px" }}>
              <span style={{ fontSize: "16px", fontWeight: 700 }}>더보기</span>
              <button type="button" onClick={() => setMoreOpen(false)} aria-label="더보기 닫기" style={{ width: "44px", height: "44px", marginRight: "-8px", border: "none", background: "transparent", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>
            {manualChat.available && !viewerMode ? (
              <div data-live-more-nickname-picker style={{ margin: "0 0 10px", padding: "10px 12px", borderRadius: "12px", background: "#2C2C2E" }}>
                <div style={{ marginBottom: 6, fontSize: 13, fontWeight: 700, color: "#D1D1D6" }}>관리자 · 보내는 닉네임</div>
                <AutomationNicknamePicker state={manualChat} dark disabled={sending} />
              </div>
            ) : null}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              {(() => {
                const base = (props.menu || []).map((m) => ({ key: m.key, label: m.key === "inquiry" ? "문의하기" : m.key === "notice" ? "공지\u2060·\u2060쪽지" : m.label, onClick: m.onClick, badge: m.key === "notice" ? noticeBadge : 0, sub: m.sub }));
                const rank = (k: string) => { const i = ["orders", "notice", "me", "alert", "inquiry"].indexOf(k); return i < 0 ? 9 : i; };
                return [
                  ...base.slice().sort((x, y) => rank(x.key) - rank(y.key)),
                  { key: "guide", label: "주문 방법", onClick: () => setGuideOpen(true), badge: 0 },
                  ...(chat ? [{ key: "chathide", label: focus ? "채팅 보이기" : "채팅 숨기기", onClick: () => { const next = !focus; setFocus(next); setChatHint(next ? "채팅을 숨겼어요. 더보기에서 다시 켤 수 있어요." : "채팅을 다시 보여 드려요."); }, badge: 0 }] : []),
                  { key: "reload", label: "방송 새로고침", onClick: reloadPlayer, badge: 0 },
                  ...(chat ? [{ key: "chatview", label: hasYtRows ? "채팅 설정" : "채팅 글자 크기", sub: hasYtRows ? (ytChatMode.mode === "top" ? "주요 채팅" : "실시간 채팅") : undefined, onClick: () => setChatViewOpen(true), badge: 0 }] : []),
                  ...(viewCanManage && props.broadcastId && videoId ? [{ key: "hotspot", label: "위젯 위치 맞추기", onClick: () => { setFocus(false); setSeekMode(false); setHotspotEdit(widgetHotspot ?? WIDGET_HOTSPOT_DRAFT); }, badge: 0 }] : []),
                  ...(viewCanManage && props.onOpenProductForm ? [{ key: "product-form", label: "상품 등록", onClick: () => props.onOpenProductForm?.(), badge: 0 }] : []),
                  ...(viewCanManage && props.broadcastId ? [{ key: "clear-chat", label: clearingChatScreen ? "비우는 중…" : "채팅 화면 비우기", onClick: () => { void clearChatScreen(); }, badge: 0 }] : []),
                  ...(chat?.canManage ? [{ key: "operator-mode", label: operatorMode ? "시청자 모드" : "관리자 복귀", onClick: () => { setOperatorMode(v => !v); setQuickOpen(false); setModTarget(null); setChatMenu(null); }, badge: 0 }] : []),
                  { key: "share", label: "방송 공유", onClick: shareLive, badge: 0 },
                  ...(standalone ? [] : [{ key: "install", label: "앱 설치", onClick: installApp, badge: 0 }]),
                ];
              })().map((m) => (
                <button key={m.key} type="button" onClick={() => { setMoreOpen(false); m.onClick(); }} style={{ display: "flex", alignItems: "center", gap: "10px", minHeight: "56px", padding: "0 12px", border: "none", borderRadius: "12px", background: "#2C2C2E", color: "#FFFFFF", fontSize: "15px", fontWeight: 600, fontFamily: "inherit", textAlign: "left", cursor: "pointer" }}>
                  <MenuIcon k={m.key} />
                  <span style={{ flex: 1, minWidth: 0, wordBreak: "keep-all" }}>{m.label}{"sub" in m && m.sub ? <span style={{ display: "block", marginTop: "2px", fontSize: "13px", fontWeight: 700, color: "#FFD400" }}>{m.sub}</span> : null}</span>
                  {m.badge ? <span aria-label={`새 글 ${m.badge}개`} style={{ flexShrink: 0, minWidth: "22px", height: "22px", padding: "0 6px", boxSizing: "border-box", borderRadius: "9999px", background: "#D30005", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, lineHeight: "22px", textAlign: "center" }}>{m.badge > 99 ? "99+" : m.badge}</span> : null}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* 채팅 설정 — 글자 크기·굵게·채팅창 높이(이 폰에만 기억) */}
      {chatViewOpen ? (
        <div role="dialog" aria-modal="true" aria-label="채팅 설정" onClick={() => setChatViewOpen(false)} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "calc(16px + env(safe-area-inset-top)) 16px 16px" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: "440px", background: "#FFFFFF", color: "#111111", borderRadius: "16px", padding: "20px" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px", marginBottom: "16px" }}>
              <div>
                <div style={{ fontSize: "20px", fontWeight: 700 }}>채팅 설정</div>
                <div style={{ fontSize: "13px", color: "#707072", marginTop: "4px" }}>방송 중 채팅 글을 보기 편하게 바꿔요.</div>
              </div>
              <button type="button" onClick={() => setChatViewOpen(false)} aria-label="닫기" style={{ width: "40px", height: "40px", border: "none", borderRadius: "9999px", background: "#F5F5F5", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}><IconClose /></button>
            </div>
            {/* [2026-12-07 17:12 사장님 「손님 폰이든 PC든 유튜브처럼 주요/실시간 고르기」] 유튜브 글이 들어오는 방송일 때만 */}
            {hasYtRows ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minHeight: "52px" }}>
                <span style={{ fontSize: "16px", fontWeight: 600, whiteSpace: "nowrap", flexShrink: 0 }}>채팅 보기</span>
                <div style={{ display: "flex", gap: "6px", minWidth: 0 }}>
                  {([["top", "주요 채팅"], ["live", "실시간 채팅"]] as const).map(([v, t]) => {
                    const on = ytChatMode.mode === v;
                    return <button key={v} type="button" aria-pressed={on} onClick={() => ytChatMode.setMode(v)} style={{ height: "40px", minWidth: "48px", padding: "0 10px", whiteSpace: "nowrap", borderRadius: "9999px", border: on ? "2px solid #111111" : "1px solid #E5E5E5", background: "#FFFFFF", color: on ? "#111111" : "#707072", fontSize: "14px", fontWeight: on ? 700 : 500, fontFamily: "inherit", cursor: "pointer" }}>{t}</button>;
                  })}
                </div>
              </div>
            ) : null}
            {([
              ["글자 크기", "size", [["base", "기본"], ["mid", "중간"], ["big", "크게"]]],
              ["채팅창 높이", "height", [["base", "기본"], ["low", "낮게"], ["high", "높게"]]],
            ] as const).map(([label, field, opts]) => (
              <div key={field} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minHeight: "52px" }}>
                <span style={{ fontSize: "16px", fontWeight: 600, whiteSpace: "nowrap", flexShrink: 0 }}>{label}</span>
                <div style={{ display: "flex", gap: "6px", minWidth: 0 }}>
                  {opts.map(([v, t]) => {
                    const on = chatView[field] === v;
                    return (
                      <button key={v} type="button" aria-pressed={on} onClick={() => updateChatView({ [field]: v } as Partial<ChatView>)} style={{ height: "40px", minWidth: "48px", padding: "0 10px", whiteSpace: "nowrap", borderRadius: "9999px", border: on ? "2px solid #111111" : "1px solid #E5E5E5", background: "#FFFFFF", color: on ? "#111111" : "#707072", fontSize: "14px", fontWeight: on ? 700 : 500, fontFamily: "inherit", cursor: "pointer" }}>{t}</button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minHeight: "52px" }}>
              <span style={{ fontSize: "16px", fontWeight: 600 }}>굵게</span>
              <button type="button" role="switch" aria-checked={chatView.bold} aria-label="채팅 글 굵게" onClick={() => updateChatView({ bold: !chatView.bold })} style={{ position: "relative", width: "52px", height: "32px", border: "none", borderRadius: "9999px", background: chatView.bold ? "#111111" : "#E5E5E5", cursor: "pointer", padding: 0 }}>
                <span aria-hidden="true" style={{ position: "absolute", top: "3px", left: chatView.bold ? "23px" : "3px", width: "26px", height: "26px", borderRadius: "9999px", background: "#FFFFFF", transition: "left 0.15s" }} />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 앱 설치 안내(설치 창을 못 띄우는 폰) */}
      {installHintOpen ? (
        <div role="dialog" aria-modal="true" aria-label="앱 설치" onClick={() => setInstallHintOpen(false)} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: "360px", background: "#FFFFFF", color: "#111111", borderRadius: "16px", padding: "24px 20px 20px" }}>
            <div style={{ fontSize: "20px", fontWeight: 700, marginBottom: "12px", wordBreak: "keep-all" }}>휴대폰 홈 화면에 루루동이 추가</div>
            <div style={{ fontSize: "16px", lineHeight: 1.6, wordBreak: "keep-all" }}>
              다음부터 아이콘 한 번 누르면 바로 열려요.<br /><br />
              <b>아이폰</b>: 사파리 아래 <b>공유</b> 버튼 → <b>홈 화면에 추가</b><br />
              <b>안드로이드</b>: 크롬 오른쪽 위 <b>⋮</b> → <b>홈 화면에 추가</b>
            </div>
            <div style={{ fontSize: "13px", color: "#707072", lineHeight: 1.5, marginTop: "12px", wordBreak: "keep-all" }}>카카오톡 안에서 열었으면, 오른쪽 위 메뉴에서 «다른 브라우저로 열기» 뒤에 해 주세요.</div>
            <button type="button" onClick={() => setInstallHintOpen(false)} style={{ width: "100%", height: "52px", marginTop: "20px", border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>확인</button>
          </div>
        </div>
      ) : null}

      {/* 관리자 PC — 자주 쓰는 말(영상 칸 왼쪽 아래) */}
      {quickShown && chat ? <ChatQuickPhrases own={!chat.canManage} right={videoRight} onOpenChange={setQuickOpen} onNotice={setChatHint} onSendSite={(phrase) => chat.onSend(phrase).catch(() => ({ ok: false, message: "사이트 채팅에 못 보냈어요" }))} /> : null}

      {/* 채팅 안내(보냄 실패·금지 등) */}
      {chatHint ? (
        <div role="status" style={{ position: "absolute", left: "16px", right: videoAreaRight ? `calc(${videoAreaRight} + 16px)` : "16px", bottom: "calc(90px + env(safe-area-inset-bottom))", display: "flex", justifyContent: "center", pointerEvents: "none", zIndex: 2 }}>
          {/* [2026-11-13 사장님] PC 는 오른쪽 채팅 칸(관리자는 두 칸)에 가려 글이 잘리던 것 → 영상 칸 안에서만 가운데, 길면 줄바꿈 */}
          <span style={{ maxWidth: "100%", boxSizing: "border-box", padding: "8px 14px", borderRadius: "20px", background: "#111111", color: "#FFFFFF", fontSize: "14px", fontWeight: 600, lineHeight: 1.4, textAlign: "center", wordBreak: "keep-all", overflowWrap: "anywhere" }}>{chatHint}</span>
        </div>
      ) : null}

      {/* 채팅 쓰기 줄 — 쓸 수 있는 손님은 입력칸 오른쪽 웃는 얼굴 → 키보드 자리에 이모티콘 판 */}
      {!isDesktop && composeOpen && chat ? (
        <div role="dialog" aria-modal="true" aria-label="채팅 쓰기" onPointerDown={(e) => { composeDownOnBackdrop.current = e.target === e.currentTarget; }} onClick={(e) => { if (e.target === e.currentTarget && composeDownOnBackdrop.current) setComposeOpen(false); composeDownOnBackdrop.current = false; }} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z, background: "transparent", display: "flex", alignItems: "flex-end" }}>
          {composer}
        </div>
      ) : null}

      {/* 오른쪽 클릭 — 손님은 복사, 관리자는 기존 관리 창도 열 수 있다. */}
      {acceptOpen && viewCanAccept ? (
        <LiveAcceptPanel items={accepts.items} error={accepts.error} busyIds={accepts.busyIds} onReload={() => void accepts.reload()} onClose={() => { setAcceptOpen(false); setAcceptEditMid(null); }}
          catalog={accepts.catalog} editMid={acceptEditMid} onSaveLines={async (mid, lines) => { const r = await accepts.saveLines(mid, lines); if (!r.ok) setChatHint(r.message || "저장하지 못했어요."); }}
          onRemove={async (mid) => { const r = await accepts.toggle(mid, false); if (!r.ok) setChatHint(r.message || "저장하지 못했어요."); }} />
      ) : null}
      {viewCanAccept ? <style>{`[data-accept-btn="off"]{opacity:0;transition:opacity .12s}[data-chat-id]:hover [data-accept-btn="off"],[data-accept-btn="off"]:focus-visible{opacity:1}@media (hover:none){[data-accept-btn="off"]{display:none}}`}</style> : null}
      {chatMenu ? (
        <div onPointerDown={(e) => { if (e.target === e.currentTarget) closeChatMenu(); }} onContextMenu={(e) => { e.preventDefault(); closeChatMenu(); }} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z + 3 }}>
          <div role="dialog" aria-label="채팅글 메뉴" onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeChatMenu(); }
            if (e.key === "Tab") {
              const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
              const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
              e.preventDefault(); buttons[(index + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
            }
          }} style={{ position: "absolute", left: chatMenu.x, top: chatMenu.y, width: "220px", padding: "6px", boxSizing: "border-box", border: "1px solid #555", borderRadius: "12px", background: "#272727", boxShadow: "0 8px 24px rgba(0,0,0,0.4)" }}>
            <button autoFocus type="button" onClick={() => void copyChatMessage()} style={{ width: "100%", minHeight: "44px", border: "none", borderRadius: "8px", background: "transparent", color: "#FFF", fontSize: "15px", fontFamily: "inherit", textAlign: "left", padding: "10px 12px", cursor: "pointer" }}>글 복사하기</button>
            {!chatMenu.message.deletedByAuthor && !chatMenu.message.privateCommand && chat?.ownIds?.includes(chatMenu.message.id) && chat.onDeleteOwn ? <button type="button" onClick={async () => { const id = chatMenu.message.id; closeChatMenu(); const r = await chat.onDeleteOwn!(id); setChatHint(r.message || (r.ok ? "내 글을 삭제했어요." : "삭제하지 못했어요.")); }} style={{ width: "100%", minHeight: 44, border: 0, borderRadius: 8, background: "transparent", color: "#ffb4b4", textAlign: "left", padding: "10px 12px", fontSize: 15 }}>내 글 삭제하기</button> : null}
            {viewCanAccept && Number.isInteger(chatMenu.message.id) && chatMenu.message.badge !== "bot" && !chatMenu.message.privateCommand ? (() => { const mid = chatMenu.message.id; const on = accepts.acceptedIds.has(mid); return <button type="button" onClick={async () => { closeChatMenu(); const r = await accepts.toggle(mid, !on); if (r.ok && !on) { setAcceptEditMid(mid); setAcceptOpen(true); } setChatHint(r.ok ? (on ? "접수 취소" : "접수 · 오른쪽에서 상품을 적어 주세요") : (r.message || "저장하지 못했어요.")); }} style={{ width: "100%", minHeight: "44px", border: "none", borderRadius: "8px", background: "transparent", color: on ? "#FFFFFF" : "#8BE0A8", fontSize: "15px", fontFamily: "inherit", textAlign: "left", padding: "10px 12px", cursor: "pointer" }}>{on ? "접수 취소" : "방송 접수"}</button>; })() : null}
            {!viewerMode && chatMenu.canManage ? <button type="button" onClick={() => { setModTarget(chatMenu.message); setBanConfirm(false); setChatMenu(null); }} style={{ width: "100%", minHeight: "44px", border: "none", borderRadius: "8px", background: "transparent", color: "#FFF", fontSize: "15px", fontFamily: "inherit", textAlign: "left", padding: "10px 12px", cursor: "pointer" }}>채팅 관리</button> : null}
          </div>
        </div>
      ) : null}

      {/* 관리자 — 글 길게 누르면 */}
      {modTarget && chat && !viewerMode ? (
        <div role="dialog" aria-modal="true" aria-label="채팅 관리" onClick={() => { setModTarget(null); setBanConfirm(false); }} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z + 2, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "flex-end" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: "560px", margin: "0 auto", background: "#FFFFFF", color: "#111111", borderRadius: "16px 16px 0 0", padding: "16px 16px calc(16px + env(safe-area-inset-bottom))" }}>
            <div style={{ fontSize: "15px", fontWeight: 700, marginBottom: "4px", display: "flex", alignItems: "center" }}>{modTarget.nickname}<ChatBadge badge={modTarget.badge} /></div>
            <div style={{ fontSize: "14px", color: "#707072", marginBottom: "12px", wordBreak: "break-word" }}><ChatBodyView body={modTarget.body} emojis={emojiMap} /></div>
            {!banConfirm ? (() => {
              const isPinned = chat.pinned?.id === modTarget.id;
              const isOwnerTarget = modTarget.badge === "crown" || modTarget.badge === "crown_pink";
              const rows: [LiveChatAction, string][] = chat.canPin ? [[isPinned ? "unpin" : "pin", isPinned ? "고정 해제" : "이 글 고정하기"]] : [];
              if (chat.canGrant && !isOwnerTarget) rows.push(modTarget.badge === "mod" ? ["revoke", "채팅 관리자에서 해제"] : ["grant", "채팅 관리자로 지정"]);
              return rows.map(([a, label]) => (
                <button key={a} type="button" onClick={() => void moderate(a)} style={{ width: "100%", height: "52px", marginBottom: "8px", border: "1px solid #E5E5E5", borderRadius: "12px", background: "#FFFFFF", color: "#111111", fontSize: "16px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>{label}</button>
              ));
            })() : null}
            {([
              // [07:35 사장님] 30초 금지 없앰 · 문구 = 유튜브(삭제·시간 제한·숨기기)처럼 «채팅 삭제»를 앞에
              ["hide", "채팅 삭제"],
              ["mute5m", "채팅 삭제 · 5분 채팅 금지"],
              ["ban", banConfirm ? "정말 차단할까요? 사이트에 다시 못 들어와요" : "채팅 삭제 · 사이트 접속 차단"],
            ] as [LiveChatPenalty, string][]).filter(([a]) => !banConfirm || a === "ban").map(([a, label]) => (
              <button key={a} type="button" onClick={() => void moderate(a)} style={{ width: "100%", height: "52px", marginBottom: "8px", border: "1px solid #E5E5E5", borderRadius: "12px", background: "#FFFFFF", color: a === "ban" ? "#D30005" : "#111111", fontSize: "16px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>{label}</button>
            ))}
            <button type="button" onClick={() => { setModTarget(null); setBanConfirm(false); }} style={{ width: "100%", height: "52px", border: "none", borderRadius: "12px", background: "#F5F5F5", color: "#111111", fontSize: "16px", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>취소</button>
          </div>
        </div>
      ) : null}

      {introManage !== null && viewCanManage && props.broadcastId ? <ProductIntroManager key={props.broadcastId} broadcastId={props.broadcastId} initialQuery={introManage} initialChosen={introChosen} capture={introPlayer.capture} onClose={() => { setIntroManage(null); setIntroChosen([]); }} /> : null}

      {/* 상품 목록 창 */}
      {listOpen ? (
        <div role="dialog" aria-modal="true" aria-label={listMode === "featured" ? "지금 소개하는 상품" : "방송 상품"} onClick={() => setListOpen(false)} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "flex-end" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: "560px", margin: "0 auto", height: "72dvh", background: "#FFFFFF", color: "#111111", borderRadius: "16px 16px 0 0", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "8px 8px 8px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
                <span style={{ fontSize: "17px", fontWeight: 700 }}>{listMode === "featured" ? "지금 소개하는 상품" : "방송 상품"}</span>
                <span style={{ fontSize: "13px", fontWeight: 600, color: "#707072" }}>{listMode === "featured" ? `${panelProducts.length}개` : `총 ${totalCount}개`}</span>
              </span>
              <button type="button" onClick={() => setListOpen(false)} aria-label="닫기" style={{ width: "44px", height: "44px", border: "none", borderRadius: "9999px", background: "#F5F5F5", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><IconClose /></button>
            </div>
            {viewCanManage && props.broadcastId ? <div style={{padding:"0 16px 10px",flexShrink:0}}><button type="button" onClick={() => { setIntroChosen([]); setIntroManage(""); }} style={{width:"100%",minHeight:44,border:"1px solid #ddd",borderRadius:10,background:"#f5f5f5",color:"#111",fontSize:14,fontWeight:700,cursor:"pointer"}}>관리자 · 소개영상 등록 / 위젯 순환</button></div> : null}
            {listMode === "featured" ? <div style={{padding: "0 16px 10px", flexShrink: 0}}>
              <p style={{fontSize: 13, color: "#666", margin: "0 0 8px"}}>전체 {totalCount}개 중 소개 중인 상품이에요.</p>
              <button type="button" onClick={() => openProductList("all")} style={{width: "100%", minHeight: 44, borderRadius: 10, border: "1px solid #d5d5d5", background: "#f5f5f5", color: "#111", fontSize: 15, fontWeight: 700, cursor: "pointer"}}>전체 상품 {totalCount}개 보기 →</button>
            </div> : null}
            <div style={{ padding: "0 16px 8px", display: "flex", alignItems: "center", gap: "10px" }}>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="상품번호·이름 검색 (예: 509)"
                aria-label="방송 상품 찾기"
                style={{ flex: 1, minWidth: 0, boxSizing: "border-box", height: "48px", padding: "0 16px", border: "1px solid #E5E5E5", borderRadius: "9999px", fontSize: "16px", fontFamily: "inherit", outline: "none", color: "#111111", background: "#FFFFFF" }}
              />
              {/* [2026-11-12 그립 참고] 품절 숨기기 */}
              <button type="button" role="checkbox" aria-checked={buyableOnly} onClick={() => setBuyableOnly((v) => !v)} style={{ flexShrink: 0, height: "44px", padding: "0 4px", border: "none", background: "transparent", display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "14px", fontWeight: 600, color: "#111111", fontFamily: "inherit", cursor: "pointer", whiteSpace: "nowrap" }}>
                <span aria-hidden="true" style={{ width: "20px", height: "20px", borderRadius: "9999px", border: buyableOnly ? "none" : "1.5px solid #CACACB", background: buyableOnly ? "#111111" : "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  {buyableOnly ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}
                </span>
                구매 가능만
              </button>
            </div>
            <div data-live-scroll="1" style={{ flex: 1, overflowY: "auto", overscrollBehavior: "contain", padding: "0 16px calc(16px + env(safe-area-inset-bottom))" }}>
              {listItems.length === 0 ? (
                <div style={{ padding: "32px 0", textAlign: "center", fontSize: "15px", color: "#707072" }}>{query ? "찾는 상품이 없어요" : buyableOnly ? "지금 구매할 수 있는 상품이 없어요" : listMode === "featured" ? "지금 소개 중인 상품이 없어요. 전체 상품을 확인해 주세요." : "방송 상품이 아직 없어요"}</div>
              ) : listItems.map((it) => { const no = items.findIndex((x) => x.id === it.id) + 1; const showNumber = listMode === "all" && !it.detailName && no > 0; return (
                <div key={`${it.id}|${it.detailName || ""}`} onClick={() => { if (!it.soldOut) props.onOpenProduct(it.id, it.detailName); }} style={{ display: "flex", alignItems: "center", gap: "12px", padding: "12px 0", borderBottom: "1px solid #E5E5E5", cursor: it.soldOut ? "default" : "pointer" }}>
                  <button type="button" onClick={(e) => { e.stopPropagation(); if (it.comingSoon) return; if (it.imageUrl) { setZoomImg(it.imageUrl); return; } if (!it.soldOut) props.onOpenProduct(it.id, it.detailName); }} aria-label={it.imageUrl ? `${it.name} 사진 크게 보기` : `${showNumber ? `${no}번 ` : ""}${it.name} 상품 선택`} style={{ width: "64px", height: "64px", flexShrink: 0, padding: 0, border: "none", background: "#F5F5F5", overflow: "hidden", cursor: it.imageUrl ? "zoom-in" : it.soldOut ? "default" : "pointer", position: "relative" }}>
                    {showNumber ? <span aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, zIndex: 1, minWidth: "22px", height: "20px", padding: "0 5px", boxSizing: "border-box", background: "rgba(0,0,0,0.7)", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{no}</span> : null}
                    {it.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.imageUrl} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                    ) : null}
                    {it.comingSoon ? <span aria-hidden="true" style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.55)", color: "#FFFFFF", fontSize: "13px", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>공개예정</span> : null}
                  </button>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                    {it.pinned ? <span style={{ fontSize: "13px", fontWeight: 600, color: "#D30005" }}>지금 소개 중</span> : null}
                    <span style={{ fontSize: "15px", fontWeight: 600, lineHeight: 1.35, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{it.name}</span>
                    {it.priceText ? <span style={{ fontSize: "15px", fontWeight: 700 }}>{it.priceText}</span> : null}
                  </div>
                  <button type="button" disabled={it.soldOut} onClick={(e) => { e.stopPropagation(); props.onOpenProduct(it.id, it.detailName); }} style={{ flexShrink: 0, height: "40px", minWidth: "64px", padding: "0 14px", border: "none", borderRadius: "9999px", background: it.soldOut ? "#E5E5E5" : "#111111", color: it.soldOut ? "#707072" : "#FFFFFF", fontSize: "14px", fontWeight: 600, fontFamily: "inherit", cursor: it.soldOut ? "default" : "pointer" }}>
                    {it.comingSoon ? "공개예정" : it.soldOut ? "품절" : "상품 선택"}
                  </button>
                </div>
              ); })}
            </div>
            {cartCount > 0 ? (
              <div style={{ flexShrink: 0, padding: "10px 16px calc(10px + env(safe-area-inset-bottom))", borderTop: "1px solid #E5E5E5", background: "#FFFFFF" }}>
                <button type="button" onClick={() => { setListOpen(false); props.onOpenCart(); }} style={{ width: "100%", height: "52px", border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>
                  주문서 보기 · {cartCount}개 담김{cartTotalText ? ` · ${cartTotalText}` : ""}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
      {zoomImg ? (
        <div role="dialog" aria-modal="true" aria-label="상품 사진 크게 보기" onClick={() => setZoomImg(null)} style={{ position: "fixed", inset: 0, zIndex: SHEET_Z + 3, background: "rgba(0,0,0,0.88)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoomImg} alt="" style={{ maxWidth: "100%", maxHeight: "86vh", objectFit: "contain", borderRadius: "8px" }} />
          <button type="button" aria-label="닫기" onClick={() => setZoomImg(null)} style={{ position: "absolute", top: "calc(12px + env(safe-area-inset-top))", right: "12px", width: "44px", height: "44px", borderRadius: "9999px", border: "none", background: "rgba(255,255,255,0.9)", color: "#111111", fontSize: "22px", lineHeight: 1, cursor: "pointer" }}>✕</button>
        </div>
      ) : null}

      {/* 처음 한 번 + 왼쪽 위 「주문 방법」 — 단계 설명(1/5 · 양옆 화살표, 뒤 방송 비쳐 보임) */}
      {guideOpen && !entryOpen ? <LiveOrderGuide onClose={closeGuide} zIndex={SHEET_Z + 1} /> : null}

      {/* [2026-12-05 셀빗 참고] 입장 전 필독 공지 — 뒤 방송이 흐리게 비치고 아래에서 흰 판이 올라옴. 닫는 길은 「라이브 입장하기」(뒤로가기도 같음). */}
      {entryOpen ? (
        <div role="dialog" aria-modal="true" aria-labelledby="live-entry-title" style={{ position: "fixed", inset: 0, zIndex: SHEET_Z + 2, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div style={{ width: "100%", maxWidth: "520px", maxHeight: "82vh", display: "flex", flexDirection: "column", background: "#FFFFFF", color: "#111111", borderRadius: "20px 20px 0 0", padding: "20px 20px calc(16px + env(safe-area-inset-bottom))", boxSizing: "border-box" }}>
            <h2 id="live-entry-title" style={{ margin: 0, fontSize: "18px", fontWeight: 700, lineHeight: 1.4, textAlign: "center" }}>루루동이 방송에 오신 걸 환영해요!</h2>
            <p style={{ margin: "4px 0 0", fontSize: "15px", color: "#707072", textAlign: "center" }}>입장 전에 꼭 읽어 주세요</p>
            <div data-live-entry-body style={{ marginTop: "14px", flex: 1, minHeight: 0, overflowY: "auto", borderRadius: "12px", background: "#F5F5F5", padding: "14px 16px", fontSize: "15px", lineHeight: 1.7, whiteSpace: "pre-wrap", wordBreak: "keep-all", overflowWrap: "anywhere" }}>{entryText}</div>
            <button type="button" onClick={closeEntry} autoFocus style={{ marginTop: "14px", width: "100%", minHeight: "52px", border: "none", borderRadius: "9999px", background: "#111111", color: "#FFFFFF", fontSize: "16px", fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>라이브 입장하기</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
