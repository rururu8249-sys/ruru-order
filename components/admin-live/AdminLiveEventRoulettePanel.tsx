"use client";
import {useEventCustomGift} from './useEventCustomGift';
import EventCustomGiftStatus from './EventCustomGiftStatus';
import { formatEventWinnerLabel, type EventWinnerCustomerRef } from "@/lib/eventCustomGift";

import { showAdminToast } from "@/lib/adminToast";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { supabase } from "@/lib/supabase";
import { pickChatParticipants } from "@/lib/eventChatRoster";
import { resolveOwnerPhoneBySteps, type PhoneResolveResult, type PhoneRow } from "@/lib/nicknameOwnerPhone";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import AdminLiveMissionPanel from "./AdminLiveMissionPanel";
import AdminEventWidgetPreview from "./AdminEventWidgetPreview";
import AdminLiveEventSoundboard from "./AdminLiveEventSoundboard"; // [2026-08-12] 효과음 재생 버튼(표시·재생 전용)

type RouletteMode = "live" | "test" | "preview";

import AdminLiveEventTabs from "./AdminLiveEventTabs";
import EventPendingRewards from "./EventPendingRewards";

const FIXED_OVERLAY_TOKEN = "roulette_luludongi_live";
const FIXED_CLAW_OVERLAY_TOKEN = "claw_luludongi_live";
const FIXED_SURVIVAL_OVERLAY_TOKEN = "survival_luludongi_live";
const FIXED_RACE_OVERLAY_TOKEN = "race_luludongi_live"; // [2026-07-26] 달리기 대회

// ── [2026-09-13] 닉네임 → 전화번호: «한 명으로 확정될 때만» 돌려준다 ────────────
// 왜 바꿨나 (실측, 2026-09-13 DB)
//   · 회원표(customers)에 같은 youtube_nickname 을 쓰는 «서로 다른 손님»이 18쌍(36명) 있다.
//     예) 신디 = 김애경(01031805071) / 나금혜(01087648075)  ·  sunny = 유동 / 김선혜
//   · 주문표(orders)의 닉네임도 오타·대리입력 때문에 번호가 갈리는 경우가 15건 있다.
//     예) kek81025 = 01083210812(2건) / 01083210512(1건, 한 자리 오타)
//   예전 코드는 각 단계에서 .limit(1) 로 «첫 줄»을 그대로 썼다 → 「신디」가 당첨되면
//   김애경·나금혜 중 아무나에게 포인트가 나갈 수 있었다. 돈이 엉뚱한 사람에게 가는 길이다.
//
// 새 규칙 (돈 관련이라 «안전한 쪽»으로만 바뀐다)
//   · 조회 순서는 기존과 동일: ① 주문 닉네임 → ② 회원 닉네임 → ③ 회원 카카오닉네임.
//   · 각 단계에서 서로 다른 번호가 2개 이상 나오면 «누구인지 모른다» → 그 자리에서 멈춘다.
//     (다음 단계로 넘어가지 않는다. 넘어가면 또 다른 아무나를 고르게 된다.)
//   · 결과적으로 이 변경은 «자동지급을 안 하게» 될 뿐, «다른 사람에게 지급»되는 일은 없다.
//     멈추면 사장님이 회원상세에서 직접 지급하면 된다.
const dashPhone = (p: string) =>
  p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}`
  : p.length === 10 ? `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}`
  : p;

const resolveWinnerPhoneStrict = async (nick: string, orderIds: string[] = []): Promise<PhoneResolveResult> => {
  const ids = (orderIds || []).map((v) => String(v || "").trim()).filter(Boolean).slice(0, 200);
  return resolveOwnerPhoneBySteps([
    // ⓪ [2026-09-13 사장님 지적] 당첨자의 «바로 그 주문서» — 명단을 만든 그 주문 줄이다.
    //    닉네임으로 DB 전체를 뒤지는 것보다 정확하다(5월에 다른 손님이 쓴 같은 닉네임에 안 걸린다).
    //    여기서 번호가 갈리면 = 같은 닉네임 두 손님이 한 칸으로 합쳐진 것 → 멈추고 사장님께 알린다.
    ...(ids.length > 0
      ? [async () => {
          const { data } = await supabase.from("orders").select("customer_phone").in("id", ids);
          return (data || []) as PhoneRow[];
        }]
      : []),
    // 아래는 주문서를 못 찾을 때(수동 명단 등)만 쓰는 예비 경로 — 기존 순서 그대로
    async () => {
      const { data } = await supabase
        .from("orders").select("customer_phone")
        .eq("youtube_nickname", nick)
        .order("created_at", { ascending: false }).limit(200);
      return (data || []) as PhoneRow[];
    },
    async () => {
      const { data } = await supabase
        .from("customers").select("customer_phone")
        .eq("youtube_nickname", nick)
        .order("last_order_at", { ascending: false }).limit(50);
      return (data || []) as PhoneRow[];
    },
    async () => {
      const { data } = await supabase
        .from("customers").select("customer_phone")
        .eq("kakao_nickname", nick).limit(50);
      return (data || []) as PhoneRow[];
    },
  ]);
};

type RouletteBroadcast = {
  id: string;
  title: string;
  label: string;
  status?: string;
  started_at?: string | null;
  ended_at?: string | null;
  has_started?: boolean;
};

type RouletteParticipant = {
  nickname: string;
  order_count?: number;
  qty_sum?: number;
  amount_sum?: number;
  /** [2026-09-08] 결제완료 금액(응모권 근거) · 응모권 장수(= weight) */
  paid_amount_sum?: number;
  tickets?: number;
  order_ids?: string[];
  /** [2026-09-13] 이 한 칸에 섞인 «서로 다른 번호» 수. 2 이상 = 같은 닉네임 다른 손님이 합쳐진 칸 */
  person_count?: number;
  weight?: number;
};

type RouletteEvent = {
  custom_gift_name?: string | null;
  id?: string;
  title: string;
  overlay_token?: string;
  overlay_api_path?: string;
  mode: RouletteMode;
  is_test: boolean;
  status: "idle" | "spinning" | "result" | "closed";
  event_date?: string | null;
  source_date?: string | null;
  participants?: RouletteParticipant[];
  participant_count?: number;
  winner_nickname?: string | null;
  winner_note?: string | null;
  winner_order_ids?: string[];
  spin_started_at?: string | null;
  spin_duration_ms?: number | null;
  result_at?: string | null;
};

type RouletteWinner = {
  custom_gift_name?:string|null;
  id: string;
  event_id: string;
  nickname: string;
  winner_note: string;
  winner_at: string;
  is_reward_done: boolean;
  reward_done_at?: string | null;
  is_test: boolean;
  memo?: string | null;
  created_at?: string;
  customer_name?: string | null;
  customer_ref?: EventWinnerCustomerRef | null;
  identity_status?: "resolved" | "ambiguous" | "not_found";
};

type BroadcastsPayload = {
  ok: boolean;
  message?: string;
  broadcasts?: RouletteBroadcast[];
};

type ParticipantsPayload = {
  ok: boolean;
  message?: string;
  mode?: RouletteMode;
  source_date?: string;
  participant_count?: number;
  participants?: RouletteParticipant[];
};

type EventPayload = {
  ok: boolean;
  message?: string;
  event?: RouletteEvent;
  saved?: boolean;
  winnerId?: string; // spin_event 응답: 방금 만든 당첨자 레코드 id(배지 마킹용, 재조회 없이 사용)
};

// resolve_survival_event 응답: 생존자 K명 + 각 당첨자 레코드 id(지급/마킹용)
type SurvivalResolvePayload = {
  ok: boolean;
  message?: string;
  event?: RouletteEvent;
  winner_count?: number;
  survivors?: string[];
  winners?: { nickname: string; winnerId: string; orderIds?: string[] }[];
};

type EventsPayload = {
  ok: boolean;
  message?: string;
  events?: RouletteEvent[];
};

type AdminLiveEventRoulettePanelProps = {
  buttonLabel?: string;
  buttonClassName?: string;
  renderTrigger?: boolean;
  controlledOpen?: boolean;
  onRequestClose?: () => void;
  /** [2026-09-08 5단계] 페이지 안에 그대로(방송 › 이벤트 탭). 팝업 껍데기·✕ 없음 */
  embedded?: boolean;
  activeBroadcastId?: string | number | null;
  selectedBroadcastId?: string | number | null;
  filteredOrderGroupIds?: string[]; // 주문서 화면 필터로 현재 보이는 주문 group_id 목록(룰렛 참가자 기준)
  onOpenCustomer?: (customer: EventWinnerCustomerRef) => void;
};

type WinnersPayload = {
  ok: boolean;
  message?: string;
  winners?: RouletteWinner[];
};

function todayText() {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);

  return kst.toISOString().slice(0, 10);
}

function money(value: unknown) {
  const amount = Math.floor(Number(value || 0));

  return `${amount.toLocaleString("ko-KR")}원`;
}

function dateTime(value: unknown) {
  const raw = String(value || "");

  if (!raw) return "-";

  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;

  return date.toLocaleString("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// 년월일(요일) 시간 — 예: 2026.06.06(금) 21:40
function dateTimeFull(value: unknown) {
  const raw = String(value || "");
  if (!raw) return "-";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  const yy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const wd = ["일", "월", "화", "수", "목", "금", "토"][d.getDay()];
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${yy}.${mm}.${dd}(${wd}) ${hh}:${mi}`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });

  const payload = (await response.json().catch(() => null)) as T & { message?: string };

  if (!response.ok) {
    throw new Error(payload?.message || "룰렛 요청 실패");
  }

  return payload;
}

function buildOverlayUrl(_event: RouletteEvent | null) {
  if (typeof window === "undefined") return "";

  return "https://ruru-order.vercel.app/event-roulette/live?token=roulette_luludongi_live&scale=0.72&v=b50";
}

function buildClawOverlayUrl() {
  if (typeof window === "undefined") return "";

  return `${window.location.origin}/event-claw/overlay?token=${encodeURIComponent(FIXED_CLAW_OVERLAY_TOKEN)}`;
}

function buildSurvivalOverlayUrl() {
  if (typeof window === "undefined") return "";

  return `${window.location.origin}/event-survival/live?token=${encodeURIComponent(FIXED_SURVIVAL_OVERLAY_TOKEN)}`;
}

function buildRaceOverlayUrl() {
  if (typeof window === "undefined") return "";

  return `${window.location.origin}/event-race/live?token=${encodeURIComponent(FIXED_RACE_OVERLAY_TOKEN)}`;
}

async function copyText(value: string) {
  if (!value) {
    showAdminToast("복사할 위젯주소가 없습니다.", "warning");
    return;
  }

  try {
    await navigator.clipboard.writeText(value);
    showAdminToast("방송용 위젯주소를 복사했습니다.", "success");
  } catch {
    showAdminToast("복사 실패. 주소를 직접 선택해서 복사해주세요.", "error");
  }
}

export default function AdminLiveEventRoulettePanel({
  buttonLabel = "이벤트",
  buttonClassName = "inline-flex h-9 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--color-cardpay)] px-3 text-xs font-black text-white shadow-sm transition hover:bg-[var(--color-cardpay)]",
  renderTrigger = true,
  controlledOpen,
  onRequestClose,
  embedded = false,
  activeBroadcastId,
  selectedBroadcastId,
  filteredOrderGroupIds,
  onOpenCustomer,
}: AdminLiveEventRoulettePanelProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;

  // 주문서 화면 필터로 현재 보이는 주문 group_id (룰렛 참가자 기준). 항상 최신값을 ref로 보관(스테일 클로저 방지).
  const filteredIdsRef = useRef<string[] | null>(Array.isArray(filteredOrderGroupIds) ? filteredOrderGroupIds : null);
  filteredIdsRef.current = Array.isArray(filteredOrderGroupIds) ? filteredOrderGroupIds : null;
  const closePanel = () => {
    if (controlledOpen !== undefined) onRequestClose?.();
    else setInternalOpen(false);
  };
  // [2026-09-08] 테스트/운영 토글 삭제 → 기본 운영. 테스트는 「테스트로 해보기」 버튼이 한 판만 test 로 돌린다.
  const [mode, setMode] = useState<RouletteMode>("live");
  const [sourceDate] = useState(todayText);
  const [broadcasts, setBroadcasts] = useState<RouletteBroadcast[]>([]);
  const [broadcastId, setBroadcastId] = useState("");
  // [2026-11-26 사장님 「실시간 주문서 필터로 손님 목록 불러오는 게 연동 안 되고 느림 → 이벤트 자체 필터」]
  //   명단 기준을 이벤트 화면에서 직접 고른다: 방송 하나(기본 = 지금/최근 방송) 또는 예전처럼 «주문서 화면 그대로»("").
  //   방송을 고르면 서버가 그 방송 시간 주문만 읽는다(주문서 필터가 «전체»여도 수천 명을 끌어오지 않음 — 실측 2,130명·6.7초).
  const [rosterScope, setRosterScope] = useState<string>("");
  const rosterScopeRef = useRef("");
  rosterScopeRef.current = rosterScope;
  const [title, setTitle] = useState("🎁 루루동이 선물 이벤트");
  const [winnerNote, setWinnerNote] = useState("이벤트 당첨");
  const [participants, setParticipants] = useState<RouletteParticipant[]>([]);
  const [currentEvent, setCurrentEvent] = useState<RouletteEvent | null>(null);
  const [publishingRoster,setPublishingRoster] = useState(false);
  const [events, setEvents] = useState<RouletteEvent[]>([]);
  const [winners, setWinners] = useState<RouletteWinner[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  // [2026-09-08] 기본 탭 서바이벌(실사용 최다). 탭 순서: 서바이벌·달리기·룰렛·인형뽑기·미션
  const [eventTab, setEventTab] = useState<"roulette" | "claw" | "mission" | "survival" | "race">("survival");
  const [participantSource, setParticipantSource] = useState<"auto" | "paid" | "manual">("auto");
  const [manualParticipantText, setManualParticipantText] = useState("");
  // [2026-11-29] 채팅 붙여넣기 «참가 조건 글자»(예: 저요) + 회원 확인 결과(읽기만)
  const [chatCondition, setChatCondition] = useState("");
  const [rosterMatch, setRosterMatch] = useState<Record<string, { level: "exact" | "similar" | "none"; members: { nickname: string; name: string; phoneTail: string }[] }>>({});
  const [fixedWinnerNickname, setFixedWinnerNickname] = useState("");
  const [clawResultType, setClawResultType] = useState<"capsule" | "doll">("capsule");
  const [showParticipantList, setShowParticipantList] = useState(false);
  const [giftType, setGiftType] = useState<"point" | "custom">("point");
  const [giftWinners,setGiftWinners]=useState<{winnerId:string;isTest:boolean;customGiftName:string|null}[]>([]);
  const customGifts=useEventCustomGift(giftWinners);
  const registerGiftResult=(payload:EventPayload & {winners?:{winnerId:string}[]})=>{
    const e=payload.event;
    if(!e?.custom_gift_name||e.is_test||e.mode!=='live')return;
    const ids=payload.winners?.map(w=>w.winnerId)||(payload.winnerId?[payload.winnerId]:[]);
    setGiftWinners(previous=>[...previous,...ids.filter(id=>id&&!previous.some(w=>w.winnerId===id)).map(winnerId=>({winnerId,isTest:false,customGiftName:e.custom_gift_name||null}))]);
  };
  const [giftPointAmount, setGiftPointAmount] = useState("");
  // 서바이벌(생존게임) 전용 상태 — 다른 탭 로직에는 영향 없음
  const [survivorCount, setSurvivorCount] = useState(1); // 최종 생존자(당첨자) 수 K
  const [fixedSurvivorNicknames, setFixedSurvivorNicknames] = useState<string[]>([]); // 미리 지정한 고정 당첨자(다중, 최대 K)
  // 시안 신규 UI 상태 (추첨 로직 무변경 — 표시/선택용)
  const [excludeDailyDup, setExcludeDailyDup] = useState(true);
  // [2026-09-08] 구매 응모권 규칙 — 켜면 "1장 + 결제완료 금액 unit원마다 1장, 최대 max장". 서버에 그대로 보내고 서버가 계산.
  //   (예전 useWeight 토글은 어디에도 안 보내져서 장식이었고, 서버는 항상 1~1.8배 가중치를 걸고 있었음)
  // [2026-09-09 사장님 지시] 「수동을 작성 하는거 없애라. 자동으로 손님들 분석해서 당첨 잘되게」
  //   → 숫자 입력칸(만원 단위·최대 장수)을 «전부 삭제». 켜기/끄기 하나만 남는다.
  //     장수는 서버가 그날 명단을 보고 계산한다(오늘 얼마 샀나 + 과거에 몇 번 왔나).
  const [ticketEnabled, setTicketEnabled] = useState(false);
  // 사장님이 직접 바꾼 뒤에만 저장·재조회한다(처음 불러온 값 반영 중엔 아무것도 안 함 — 저장값 덮어쓰기 방지)
  const ticketTouchedRef = useRef(false);
  useEffect(() => {
    // 마운트 직후 한 번, 저장해 둔 규칙을 읽어 온다(서버 렌더와 어긋나지 않게 다음 틱에서 반영)
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem("ruru_event_ticket_rule");
        if (!raw) return;
        const j = JSON.parse(raw) as { enabled?: boolean };
        if (typeof j.enabled === "boolean") setTicketEnabled(j.enabled);
        // [2026-09-09] 숫자 규칙은 없어졌다 — 켜짐/꺼짐만 기억한다
      } catch { /* 저장된 규칙 없음 */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  // [2026-09-09] 서버로 나가는 규칙 — 켜짐 여부와 «자동» 표시만. 숫자는 안 보낸다.
  const ticketRuleBody = useMemo(() => ({
    useWeight: ticketEnabled,
    ticketAuto: true,
  }), [ticketEnabled]);
  const ticketRuleKey = JSON.stringify(ticketRuleBody);
  const [listPeriod, setListPeriod] = useState<"today" | "week" | "month" | "date">("today");
  const [listDate, setListDate] = useState("");


  const [browserReady, setBrowserReady] = useState(false);
  useEffect(() => { setBrowserReady(true); }, []);
  const overlayUrl = useMemo(() => browserReady ? buildOverlayUrl(currentEvent) : "", [browserReady, currentEvent]);
  const clawOverlayUrl = useMemo(() => browserReady ? buildClawOverlayUrl() : "", [browserReady]);
  const survivalOverlayUrl = useMemo(() => browserReady ? buildSurvivalOverlayUrl() : "", [browserReady]);
  const raceOverlayUrl = useMemo(() => browserReady ? buildRaceOverlayUrl() : "", [browserReady]);

  const manualParticipants = useMemo<RouletteParticipant[]>(() => {
    const seen = new Set<string>();

    return manualParticipantText
      .split(/\r?\n|,/)
      .map((name) => name.trim())
      .filter(Boolean)
      .filter((nickname) => {
        if (seen.has(nickname)) return false;
        seen.add(nickname);
        return true;
      })
      .map((nickname) => ({
        nickname,
        order_count: 0,
        qty_sum: 0,
        amount_sum: 0,
        order_ids: [],
        weight: 1,
      }));
  }, [manualParticipantText]);

  const finalParticipants = participantSource === "manual" ? manualParticipants : participants;

  // [2026-11-29] 직접 적은 명단이 회원인지 확인(읽기만·0.6초 뒤 한 번). 추첨 순서·지급과 무관.
  const manualNamesKey = participantSource === "manual" ? manualParticipants.map((p) => p.nickname).join("\n") : "";
  useEffect(() => {
    if (!manualNamesKey) { setRosterMatch({}); return; }
    let alive = true;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/admin-live/event-roster-match", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nicknames: manualNamesKey.split("\n") }),
        });
        const json = await res.json().catch(() => null);
        if (alive && json?.ok) setRosterMatch(json.results || {});
      } catch { /* 확인 못 하면 표시만 생략 */ }
    }, 600);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [manualNamesKey]);
  // [2026-09-08] 전체 응모권 장수 — 칩의 확률 표시용
  // [2026-09-08 사장님 지적] 「명단이 ㄱㄴㄷ 순도 아니고 닉네임 확인도 어렵다」
  //   ⚠ finalParticipants 는 추첨 API 본문(participants)으로 그대로 나간다 → 순서를 바꾸면 안 된다.
  //   그래서 «화면에서 고를 때만» 쓰는 복사본을 따로 만든다(정렬·검색). 추첨 결과·확률과 무관.
  const [nickFilter, setNickFilter] = useState("");
  const pickList = useMemo(() => {
    const sorted = [...finalParticipants].sort((a, b) =>
      String(a.nickname ?? "").localeCompare(String(b.nickname ?? ""), "ko", { numeric: true }),
    );
    const q = nickFilter.trim().toLowerCase();
    return q ? sorted.filter((p) => String(p.nickname ?? "").toLowerCase().includes(q)) : sorted;
  }, [finalParticipants, nickFilter]);

  const totalTickets = finalParticipants.reduce((sum, p) => sum + Math.max(1, Math.floor(Number(p.tickets ?? p.weight ?? 1)) || 1), 0);
  // [2026-09-09] 「1장 4명 · 2장 2명 · 3장 1명」 — 돌리기 «전»에 눈으로 확인하는 결과 미리보기
  const ticketPreview = useMemo(() => {
    const byTickets = new Map<number, number>();
    for (const p of finalParticipants) {
      const t = Math.max(1, Math.floor(Number(p.tickets ?? p.weight ?? 1)) || 1);
      byTickets.set(t, (byTickets.get(t) || 0) + 1);
    }
    const rows = Array.from(byTickets.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([tickets, count]) => ({ tickets, count }));
    return { rows, total: finalParticipants.length };
  }, [finalParticipants]);
  const selectedWinnerNickname =
    fixedWinnerNickname.trim() ||
    finalParticipants[0]?.nickname ||
    currentEvent?.winner_nickname ||
    "";

  const recentEvents = events.slice(0, 3);
  const recentWinners = winners.slice(0, 100);
  const autoParticipantCount = participants.length;
  // 「주문서 제출자 전체 / 결제완료한 사람만」 각각의 마지막 결과를 기억 → 다시 누르면 즉시 보여주고 뒤에서 갱신.
  //   추첨에 쓰이는 값은 서버 응답 그대로다(캐시는 화면 표시용 첫 그림일 뿐, 갱신되면 덮어씀).
  const participantCacheRef = useRef<{ auto: RouletteParticipant[] | null; paid: RouletteParticipant[] | null }>({ auto: null, paid: null });
  const manualParticipantCount = manualParticipants.length;

  // 명단(소스 전환·재로드 포함)이 바뀌어 고정 당첨자가 현재 명단에 없으면 자동 해제(유령 고정값 방지).
  // 비교는 칩 클릭 토글과 동일하게 닉네임 정확 일치. 명단에 있으면 그대로 유지.
  useEffect(() => {
    if (!fixedWinnerNickname) return;
    if (!finalParticipants.some((p) => p.nickname === fixedWinnerNickname)) {
      setFixedWinnerNickname("");
    }
  }, [finalParticipants, fixedWinnerNickname]);

  // 룰렛 휠 색상(시안 팔레트) + conic-gradient (참가자 N등분)


  // 이벤트목록 기간필터 (오늘/이번주/이번달/날짜선택) — winner_at 기준
  //   [2026-10-22 P2] 기간을 서버에서 조회(listWinners)해 최근 100건 밖 날짜도 보인다. 아래 클라 필터는 같은 기준 안전망.
  //   ※ winners(최근 100건)는 포인트 중복지급 가드가 쓰므로 그대로 둔다 — 이 목록은 화면 표시 전용.
  const winnerListRange = useMemo(() => {
    const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const now = new Date();
    if (listPeriod === "today") return { from: startOf(now), to: 0 };
    if (listPeriod === "week") return { from: startOf(now) - ((now.getDay() + 6) % 7) * 86400000, to: 0 };
    if (listPeriod === "month") return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: 0 };
    if (listPeriod === "date" && listDate) {
      const [y, m, d] = listDate.split("-").map(Number);
      const from = new Date(y, (m || 1) - 1, d || 1).getTime();
      return { from, to: from + 86400000 };
    }
    return null;
  }, [listPeriod, listDate]);
  const [listWinners, setListWinners] = useState<RouletteWinner[] | null>(null);
  useEffect(() => {
    if (!open || !winnerListRange) { setListWinners(null); return; }
    let alive = true;
    const qs = new URLSearchParams({ action: "winners", includeTest: "true", from: new Date(winnerListRange.from).toISOString() });
    if (winnerListRange.to) qs.set("to", new Date(winnerListRange.to).toISOString());
    requestJson<WinnersPayload>(`/api/admin-live/event-roulette?${qs.toString()}`)
      .then((payload) => { if (alive) setListWinners(payload.ok ? payload.winners || [] : null); })
      .catch(() => { if (alive) setListWinners(null); });
    return () => { alive = false; };
    // winners 가 다시 불러와지면(새 당첨) 목록도 다시 조회
  }, [open, winnerListRange, winners]);
  const filteredWinners = useMemo(() => {
    const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const now = new Date();
    let from = 0;
    let to = Number.MAX_SAFE_INTEGER;
    if (listPeriod === "today") {
      from = startOf(now);
    } else if (listPeriod === "week") {
      const day = (now.getDay() + 6) % 7; // 월요일 시작
      from = startOf(now) - day * 86400000;
    } else if (listPeriod === "month") {
      from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    } else if (listPeriod === "date" && listDate) {
      const picked = new Date(listDate);
      from = startOf(picked);
      to = from + 86400000;
    }
    return (listWinners ?? recentWinners).filter((w) => {
      const raw = String(w.winner_at || "");
      const t = raw ? new Date(raw).getTime() : 0;
      if (!Number.isFinite(t) || t === 0) return listPeriod === "today" ? false : true;
      return t >= from && t < to;
    });
  }, [listWinners, recentWinners, listPeriod, listDate]);

  // The broadcast widget is the only visual playback engine.
  const [centerWinner, setCenterWinner] = useState("");
  const rewardScheduledKeyRef = useRef("");

  // Completion belongs to the admin action, never to a canvas/iframe load or RAF.
  // Multi-winner actions already pay each winner immediately using winner row IDs.
  useEffect(() => {
    const event = currentEvent;
    if (!event?.winner_nickname || event.status !== "result") return;
    // Persisted reward type wins over a selector edited during an async draw.
    if (event.custom_gift_name) return;
    const multi = /^(survival|race)_/.test(event.overlay_token || "") || eventTab === "survival" || eventTab === "race";
    if (multi) return;
    const key = `${event.id || ""}|${event.winner_nickname}|${event.result_at || ""}`;
    if (rewardScheduledKeyRef.current === key) return;
    rewardScheduledKeyRef.current = key;
    const amount = Number(giftPointAmount || 0);
    const type = giftType;
    const reason = (winnerNote || title || "이벤트 당첨").trim();
    const live = (event.mode || mode) === "live";
    const orderIds = Array.isArray(event.winner_order_ids) ? event.winner_order_ids : [];
    const timer = window.setTimeout(() => {
      if (type !== "point" || amount <= 0) return;
      if (live) void grantPointToWinner(event.winner_nickname!, amount, reason, event.id || "", orderIds);
      else showAdminToast("테스트 모드라 포인트 자동지급은 건너뜁니다.", "info");
    }, 4000 + Math.random() * 2000);
    return () => window.clearTimeout(timer);
    // Gift settings are captured when the server result is accepted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEvent?.winner_nickname, currentEvent?.status, currentEvent?.result_at, currentEvent?.id]);

  useEffect(() => {
    setCenterWinner(currentEvent?.status === "result" ? currentEvent.winner_nickname || "" : "");
  }, [currentEvent?.id, currentEvent?.status, currentEvent?.winner_nickname]);
  // 같은 이벤트(event.id)에 대해 이번 세션에서 이미 지급했는지 기록(effect 재실행 중복지급 방지)
  const grantedEventIdsRef = useRef<Set<string>>(new Set());

  // spin_event 응답이 준 당첨자 레코드 id(eventId→winnerId). 배지 마킹 시 재조회(race/RLS) 대신 직접 사용.
  const winnerIdByEventRef = useRef<Map<string, string>>(new Map());

  // 당첨자 닉네임 → orders 최신 주문 전화번호 매핑 → 기존 포인트 API로 자동지급
  // 중복지급 가드: ① 이번 세션 ref ② 영구 게이트 is_reward_done. 지급 성공 시 is_reward_done=true로 잠금.
  const grantPointToWinner = async (nickname: string, amount: number, reason: string, eventId = "", orderIds: string[] = []) => {
    const evId = String(eventId || "").trim();

    if (evId) {
      // 이번 세션에서 이미 지급/진행 중이면 skip
      if (grantedEventIdsRef.current.has(evId)) return;
      // 이미 지급완료(is_reward_done) 표시된 이벤트면 skip (재로드/다른탭 포함)
      const alreadyPaid = winners.some((w) => String(w.event_id) === evId && w.is_reward_done);
      if (alreadyPaid) {
        grantedEventIdsRef.current.add(evId);
        return;
      }
      // 동시/연속 재실행 선점 잠금 (지급 실패 시 catch에서 해제)
      grantedEventIdsRef.current.add(evId);
    }

    try {
      const nick = String(nickname || "").trim();
      // 전화번호 조회: ① 주문(orders) 닉네임 → ② 고객(customers) 닉네임 → ③ 고객 카카오닉네임.
      //   카카오 간편로그인은 customers에 전화번호가 항상 저장되므로, orders에 없어도 여기서 찾는다.
      //   [2026-09-13] 번호가 갈리면(같은 닉네임 다른 손님) «아무나 고르지 않고» 멈춘다 — 위 주석 참고.
      const found = await resolveWinnerPhoneStrict(nick, orderIds);
      if (!found.ok) {
        if (evId) grantedEventIdsRef.current.delete(evId); // 지급 안 됐으니 잠금 해제
        showAdminToast(
          found.reason === "ambiguous"
            ? `⚠️ 「${nick}」 자동지급을 멈췄습니다.\n같은 닉네임으로 주문한 손님이 ${found.phones.length}명이라 누구인지 확정할 수 없어요.\n후보: ${found.phones.map(dashPhone).join(" / ")}\n→ 회원상세에서 맞는 손님에게 직접 지급해주세요.`
            : `${nick}의 전화번호를 어디서도 찾지 못해 자동지급을 건너뜁니다.`,
          "warning",
        );
        return;
      }
      const phone = found.phone;
      // [2026-08-30] 중복지급 근본 차단 — 이 이벤트의 당첨자 줄 하나당 평생 1회.
      //   winnerId 를 알면 그걸로, 아직 모르면 eventId 로 키를 만든다(둘 다 1이벤트 1당첨자 전제).
      const rouletteWinnerId = evId ? winnerIdByEventRef.current.get(evId) : "";
      const rouletteSourceKey = rouletteWinnerId
        ? `event_winner:${rouletteWinnerId}`
        : evId
          ? `event_pick:${evId}`
          : "";

      const payload = await requestJson<{ ok: boolean; message?: string; duplicate?: boolean }>("/api/admin-live/customer-points", {
        method: "POST",
        body: JSON.stringify({
          phone,
          action: "grant",
          amount,
          reason: reason || "이벤트 당첨",
          youtube_nickname: nickname,
          customer_visible: true,
          ...(rouletteSourceKey ? { source_key: rouletteSourceKey } : {}),
        }),
      });
      if (!payload.ok) throw new Error(payload.message || "포인트 지급 실패");
      if (payload.duplicate) {
        showAdminToast(`${nickname}님은 이미 지급된 건이라 다시 지급하지 않았습니다.`, "info");
      } else {
        showAdminToast(`${nickname}님에게 ${amount.toLocaleString("ko-KR")}P 자동지급 완료.`, "success");
      }

      // 지급 성공 → 해당 당첨자 레코드 is_reward_done=true (영구 중복지급 게이트). 기존 mark_reward_done API 재사용.
      //   winnerId는 spin 응답이 직접 줌(winnerIdByEventRef) → 재조회(race/RLS) 불필요. 없을 때만 event_id로 재조회(최대 3회).
      if (evId) {
        // [2026-07-10 버그수정] 마킹이 실패하면 "돈은 나갔는데 잠금이 안 걸린" 상태가 되어 재실행 시 중복지급된다.
        //   (2026-07-05 쥬쥬엉니 2,000P 실제 발생) → 마킹을 3회 재시도하고, winnerId를 못 구하면
        //   서버가 eventId로 직접 찾아 마킹하는 폴백(mark_reward_done_by_event)을 쓴다. 돈 API는 무변경.
        const winnerId: string | undefined = winnerIdByEventRef.current.get(evId) || undefined;
        let marked = false;
        for (let i = 0; i < 3 && !marked; i++) {
          const body = winnerId
            ? { action: "mark_reward_done", winnerId, isRewardDone: true }
            : { action: "mark_reward_done_by_event", eventId: evId, nickname };
          const markRes = await requestJson<{ ok: boolean; message?: string }>("/api/admin-live/event-roulette", {
            method: "POST",
            body: JSON.stringify(body),
          }).catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
          marked = !!markRes.ok;
          if (!marked) await new Promise((r) => setTimeout(r, 700));
        }
        if (marked) {
          await loadEventsAndWinners();
        } else {
          // 포인트는 이미 지급됨(재지급 X). 배지 마킹만 실패 → 세션 잠금은 유지하고 운영자에게 알린다.
          showAdminToast(`⚠️ ${nickname} 포인트는 지급됐지만 '지급완료' 배지 표시에 실패했어요. 중복지급 방지를 위해 배지를 직접 눌러 지급완료로 바꿔주세요.`, "warning");
          await loadEventsAndWinners();
        }
      }
    } catch (e) {
      if (evId) grantedEventIdsRef.current.delete(evId); // 실패 시 잠금 해제(재시도 허용)
      showAdminToast("포인트 자동지급 실패\n\n" + (e instanceof Error ? e.message : String(e)), "error");
    }
  };

  // ── 서바이벌(생존게임) 전용 지급 ─────────────────────────────────────────
  // 왜 별도 함수인가: 위 grantPointToWinner는 "이벤트당 당첨자 1명" 전제라 dedup 키가 eventId다.
  //   서바이벌은 한 이벤트에 생존자 K명이라 그대로 쓰면 1명 지급 후 나머지가 전부 skip된다.
  //   → 돈이 나가는 API·전화번호 조회는 100% 동일하게 쓰고, 중복 가드 키만 winnerId(당첨자 행) 단위로 바꿈.
  //   ⚠ 기존 grantPointToWinner / 룰렛 / 인형뽑기 지급 로직은 무변경.
  const grantedWinnerIdsRef = useRef<Set<string>>(new Set()); // 세션 중복지급 가드(당첨자 행 단위)

  // 닉네임 → 전화번호 (grantPointToWinner와 «동일한» 판정 = 한 명으로 확정될 때만, 읽기 전용)
  const findWinnerPhone = async (nick: string, orderIds: string[] = []) => resolveWinnerPhoneStrict(nick, orderIds);

  // 생존자 K명에게 각각 amount 포인트 지급. 한 명 실패해도 나머지는 계속 진행.
  //   중복지급 방지 2중: ① 세션 ref(winnerId) ② DB의 is_reward_done(그 당첨자 행) 확인 후 지급, 성공 시 즉시 잠금.
  const grantPointToSurvivors = async (
    survivorWinners: { nickname: string; winnerId: string; orderIds?: string[] }[],
    amount: number,
    reason: string
  ) => {
    const paid: string[] = [];
    const skipped: string[] = [];
    const failed: string[] = [];

    for (const w of survivorWinners) {
      const nick = String(w.nickname || "").trim();
      const winnerId = String(w.winnerId || "").trim();

      if (!nick || !winnerId) {
        failed.push(`${nick || "?"}(당첨 레코드 없음)`);
        continue;
      }
      if (grantedWinnerIdsRef.current.has(winnerId)) {
        skipped.push(nick);
        continue;
      }

      // 영구 게이트: 이 당첨자 행이 이미 지급완료면 skip (재실행/새로고침/다른 탭 포함)
      const { data: wRow } = await supabase
        .from("event_roulette_winners").select("is_reward_done")
        .eq("id", winnerId).maybeSingle();
      if ((wRow as { is_reward_done?: boolean } | null)?.is_reward_done) {
        grantedWinnerIdsRef.current.add(winnerId);
        skipped.push(nick);
        continue;
      }

      grantedWinnerIdsRef.current.add(winnerId); // 선점 잠금(실패 시 아래에서 해제)

      try {
        const found = await findWinnerPhone(nick, w.orderIds || []);
        if (!found.ok) {
          grantedWinnerIdsRef.current.delete(winnerId); // 지급 안 됐으니 해제
          failed.push(
            found.reason === "ambiguous"
              ? `${nick}(같은 닉네임으로 주문한 손님 ${found.phones.length}명 — 확정 불가, 수동지급 필요)`
              : `${nick}(전화번호 없음)`,
          );
          continue;
        }
        const phone = found.phone;

        // [2026-08-30] 중복지급 근본 차단 — 당첨자 줄(winnerId) 하나당 평생 1회.
        //   화면 잠금(is_reward_done)이 실패해도 서버가 두 번째 지급을 거부한다.
        //   (2026-08-29 쩡이 2,000P 중복 사고의 실제 원인이 그 잠금 실패였다)
        const payload = await requestJson<{ ok: boolean; message?: string; duplicate?: boolean }>("/api/admin-live/customer-points", {
          method: "POST",
          body: JSON.stringify({
            phone,
            action: "grant",
            amount,
            reason: reason || "서바이벌 생존",
            youtube_nickname: nick,
            customer_visible: true,
            source_key: `event_winner:${winnerId}`,
          }),
        });
        if (!payload.ok) throw new Error(payload.message || "포인트 지급 실패");
        if (payload.duplicate) {
          // 서버가 막았다 = 이미 나간 건. 잠금만 맞춰주고 넘어간다(돈 무변동).
          grantedWinnerIdsRef.current.add(winnerId);
          skipped.push(nick);
          void requestJson("/api/admin-live/event-roulette", {
            method: "POST",
            body: JSON.stringify({ action: "mark_reward_done", winnerId, isRewardDone: true }),
          }).catch(() => undefined);
          continue;
        }

        // 지급 성공 → 그 당첨자 행만 지급완료로 잠금(영구 중복지급 게이트)
        //   [2026-07-10] 마킹 실패 = 중복지급 위험 → 3회 재시도(룰렛과 동일 정책)
        let marked = false;
        for (let i = 0; i < 3 && !marked; i++) {
          const markRes = await requestJson<{ ok: boolean; message?: string }>("/api/admin-live/event-roulette", {
            method: "POST",
            body: JSON.stringify({ action: "mark_reward_done", winnerId, isRewardDone: true }),
          }).catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
          marked = !!markRes.ok;
          if (!marked) await new Promise((r) => setTimeout(r, 700));
        }
        if (!marked) {
          // 포인트는 이미 지급됨(재지급 X). 배지 표시만 실패 → 운영자가 직접 배지 클릭하도록 안내.
          showAdminToast(`⚠️ ${nick} 포인트는 지급됐지만 '지급완료' 배지 표시에 실패했어요. 중복지급 방지를 위해 배지를 직접 눌러주세요.`, "warning");
        }
        paid.push(nick);
      } catch (e) {
        grantedWinnerIdsRef.current.delete(winnerId); // 실패 시 잠금 해제(재시도 허용)
        failed.push(`${nick}(${e instanceof Error ? e.message : String(e)})`);
      }
    }

    await loadEventsAndWinners();

    const lines = [`⛈️ 서바이벌 포인트 지급 결과`];
    if (paid.length) lines.push(`✅ 지급 ${paid.length}명: ${paid.join(", ")} (각 ${amount.toLocaleString("ko-KR")}P)`);
    if (skipped.length) lines.push(`⏭️ 이미 지급됨 ${skipped.length}명: ${skipped.join(", ")}`);
    if (failed.length) lines.push(`❌ 실패 ${failed.length}명: ${failed.join(", ")}\n→ 실패한 사람은 회원상세에서 수동 지급해주세요.`);
    showAdminToast(lines.join("\n"), failed.length ? "warning" : "success");
  };

  const openEventPanel = () => {
    setInternalOpen(true);
  };

  // 초기화: 참가자 + 당첨고정 + 당첨자발표(현재 이벤트) 동시 리셋. 기록/목록은 건드리지 않음.
  // [2026-09-09 4순위 전수감사] 「↺ 초기화」에 확인창이 없었다.
  //   이 버튼은 탭(🎯 미션 …)과 「✕ 닫기」 «사이»에 끼어 있고 크기도 작다(padding 4px 8px).
  //   방송 중에 잘못 누르면 불러온 명단·직접 적은 참가자·고정 당첨자가 «한 번에» 사라진다.
  //   (같은 종류의 오클릭 위험을 2026-09-08 감사에서 「지급완료 옆 삭제」로 한 번 고쳤다 — 여기가 남아 있었다)
  //   → 지울 게 «있을 때만» 물어본다. 이미 비어 있으면 예전처럼 그냥 넘어간다(불필요한 확인창 금지).
  const resetEvent = async () => {
    const losing: string[] = [];
    if (participants.length > 0) losing.push(`명단 ${participants.length}명`);
    if (manualParticipantText.trim()) losing.push("직접 적은 참가자");
    if (fixedWinnerNickname.trim()) losing.push(`고정 당첨자 「${fixedWinnerNickname.trim()}」`);

    if (losing.length > 0) {
      const ok = await showAdminConfirm(
        `${losing.join(" · ")}\n\n이걸 전부 지우고 처음으로 되돌릴까요?\n(이미 지급한 포인트·당첨 기록은 그대로 남습니다)`,
        { title: "이벤트 화면 초기화", confirmText: "초기화", cancelText: "그대로 두기", tone: "warning" },
      );
      if (!ok) return;
    }

    setParticipants([]);
    setManualParticipantText("");
    setFixedWinnerNickname("");
    setCurrentEvent(null);
    setCenterWinner(""); // 「취소」를 누르면 여기까지 안 오므로 화면이 그대로 남는다
  };

  const changeBroadcast = (nextBroadcastId: string) => {
    setBroadcastId(nextBroadcastId);
    void loadParticipants(mode, sourceDate, nextBroadcastId);
  };

  // 참가자 기준 = 주문서 화면 필터로 보이는 주문(우선) / 없으면 현재 활성 방송.
  const liveBroadcastId = selectedBroadcastId != null ? String(selectedBroadcastId) : activeBroadcastId != null ? String(activeBroadcastId) : "";
  const hasFilteredOrders = Array.isArray(filteredOrderGroupIds) && filteredOrderGroupIds.length > 0;
  const canLoadParticipants = !!rosterScope || hasFilteredOrders || !!liveBroadcastId;

  const changeParticipantSource = (source: "auto" | "paid" | "manual") => {
    setParticipantSource(source);

    // 이미 한 번 불러온 기준이면 캐시를 먼저 그려 «즉시» 반응하게 한다(그 다음 아래에서 최신값 재조회).
    if (source === "auto" || source === "paid") {
      const cached = participantCacheRef.current[source];
      if (cached) setParticipants(cached);
    }

    if (source === "auto" || source === "paid") {
      if (!canLoadParticipants) {
        showAdminToast("불러올 주문이 없습니다.\n\n방송을 시작했거나 주문서에 주문이 보이는 상태여야 참가자를 불러올 수 있어요.", "warning");
        return;
      }
      void loadParticipants(mode, sourceDate, liveBroadcastId, source === "paid");
    }
  };

  // 채팅 붙여넣기 → @닉네임만 추출(중복 제거). @가 없으면 줄/쉼표 단위로 처리.
  const parseChatNicknames = (raw: string) => {
    const atTokens = raw.match(/@[^\s,@]+/g);
    const source = atTokens && atTokens.length > 0 ? atTokens.map((t) => t.slice(1)) : raw.split(/\r?\n|,/);
    const seen = new Set<string>();
    const result: string[] = [];
    for (const token of source) {
      const name = token.trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      result.push(name);
    }
    return result;
  };

  const handleManualPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.getData("text");
    if (!pasted.includes("@")) return; // 일반 붙여넣기는 그대로
    event.preventDefault();
    const existing = manualParticipantText.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
    // [2026-11-29] 줄마다 닉네임·글을 나누고, 조건 글자가 있으면 그 글자를 쓴 사람만
    const picked = pickChatParticipants(pasted, chatCondition);
    if (chatCondition.trim()) showAdminToast(`「${chatCondition.trim()}」 쓴 사람 ${picked.length}명을 넣었어요`, "success");
    const merged = parseChatNicknames([...existing, ...picked].join("\n"));
    setManualParticipantText(merged.join("\n"));
  };

  const addManualSample = () => {
    const current = manualParticipantText.trim();

    if (!current) {
      setManualParticipantText("눈누난나\n뽀글이\n오랑이");
      return;
    }

    setManualParticipantText(`${current}\n새참가자`);
  };

  const startClawEvent = async (runMode: RouletteMode = mode) => {
    if (finalParticipants.length === 0) {
      showAdminToast("참가자 명단이 없습니다. 자동 명단을 불러오거나 수동 참가자를 입력해주세요.", "warning");
      return;
    }

    setCurrentEvent(null); // 이전 당첨자 표시 제거 후 새 게임
    setSpinning(true);

    try {
      const createPayload = await requestJson<EventPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "create_event",
          giftType,
          winnerNote,
          mode: runMode,
          sourceDate,
          broadcastId: rosterScope || liveBroadcastId || broadcastId,
          title,
          participantSource,
          participants: finalParticipants,
          eventKind: "claw",
          excludeDailyDup,
          ...ticketRuleBody,
        }),
      });

      if (!createPayload.ok || !createPayload.event) {
        throw new Error(createPayload.message || "인형뽑기 이벤트 생성 실패");
      }

      const eventId = createPayload.event.id;

      if (!eventId) {
        setCurrentEvent(createPayload.event);
        setParticipants(createPayload.event.participants || finalParticipants);
        showAdminToast("인형뽑기 미리보기 이벤트를 불러왔습니다.", "success");
        return;
      }

      const spinPayload = await requestJson<EventPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "spin_event",
          eventId,
          winnerNote,
          fixedWinnerNickname: fixedWinnerNickname.trim(),
          participantSource,
          participants: finalParticipants,
        
          manualParticipantText,
        }),
      });

      if (!spinPayload.ok || !spinPayload.event) {
        throw new Error(spinPayload.message || "인형뽑기 시작 실패");
      }

      if (spinPayload.event.id && spinPayload.winnerId) winnerIdByEventRef.current.set(String(spinPayload.event.id), String(spinPayload.winnerId));
      setCurrentEvent(spinPayload.event);
      registerGiftResult(spinPayload);
      setParticipants(spinPayload.event.participants || createPayload.event.participants || finalParticipants);
      await loadEventsAndWinners();
      showAdminToast(`인형뽑기 당첨자: ${spinPayload.event.winner_nickname || "-"}`, "success");
    } catch (error) {
      showAdminToast("인형뽑기 시작 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setSpinning(false);
    }
  };


  const loadBroadcasts = async () => {
    try {
      const payload = await requestJson<BroadcastsPayload>("/api/admin-live/event-roulette?action=broadcasts");

      if (!payload.ok) {
        throw new Error(payload.message || "방송리스트 조회 실패");
      }

      const list = payload.broadcasts || [];
      setBroadcasts(list);

      return list;
    } catch (error) {
      showAdminToast("방송리스트 조회 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
      return [];
    }
  };

  const loadParticipants = async (nextMode = mode, nextSourceDate = sourceDate, nextBroadcastId = broadcastId, paidOnly = false) => {
    setBroadcastId(nextBroadcastId);
    setLoading(true);

    try {
      // 참가자 = 주문서 화면 필터로 보이는 주문 기준. group_id 목록을 POST로 보냄(배열이면 그 기준, null이면 서버가 방송 fallback).
      //   group_id가 많아 URL 길이 초과 위험이 있어 POST 사용. 서버가 동일한 dedup·중복당첨제외·가중치 로직으로 빌드.
      const payload = await requestJson<ParticipantsPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "participants",
          mode: nextMode,
          sourceDate: nextSourceDate,
          broadcastId: (rosterScopeRef.current || nextBroadcastId) || undefined,
          paidOnly: paidOnly || undefined,
          excludeDailyDup,
          // 방송을 골랐으면 주문서 화면 목록은 안 보냄(서버가 그 방송 시간 주문만 읽음)
          orderGroupIds: rosterScopeRef.current ? undefined : (filteredIdsRef.current ?? undefined),
          ...ticketRuleBody,
        }),
      });

      if (!payload.ok) {
        throw new Error(payload.message || "참여자 조회 실패");
      }

      const nextRows = payload.participants || [];
      participantCacheRef.current[paidOnly ? "paid" : "auto"] = nextRows;
      setParticipants(nextRows);
      // 목록·인원수는 즉시 표시하고 로딩 해제(버벅임 방지). 미리보기 이벤트 생성(추가 서버 왕복)은
      //   화면을 막지 않게 백그라운드로 — 룰렛 휠은 잠시 뒤 채워짐. 추첨/지급 로직은 무변경.
      setLoading(false);
    } catch (error) {
      showAdminToast("룰렛 참여자 조회 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
      setLoading(false);
    }
  };

  // [2026-09-08] 응모권 규칙이 바뀌면 명단(장수)을 다시 불러오고 규칙을 기억해 둔다(수동 입력은 전원 1장이라 제외)
  useEffect(() => {
    if (!ticketTouchedRef.current) return;
    try { window.localStorage.setItem("ruru_event_ticket_rule", JSON.stringify({ enabled: ticketEnabled })); } catch { /* 무시 */ }
    if (!open) return;
    if (participantSource !== "auto" && participantSource !== "paid") return;
    // [2026-09-09] 예전엔 «글자를 칠 때마다» 0.5초 뒤 조회가 나갔다. 이제 규칙이 «적용»될 때만 바뀌므로
    //   기다릴 이유가 없다 — 바로 한 번 불러온다. (켜기/끄기 토글도 같은 경로)
    void loadParticipants(mode, sourceDate, liveBroadcastId, participantSource === "paid");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketRuleKey]);

  // 주문서 화면 필터(보이는 주문)가 바뀌면 자동/입금완료 참가자를 다시 불러온다(수동 입력 모드는 제외).
  const filterFirstRunRef = useRef(false);
  const filteredKey = Array.isArray(filteredOrderGroupIds) ? filteredOrderGroupIds.join(",") : "";
  useEffect(() => {
    if (!open) return;
    if (!filterFirstRunRef.current) {
      filterFirstRunRef.current = true;
      return; // 첫 마운트는 bootstrap 로드가 처리(중복 호출 방지)
    }
    if (participantSource !== "auto" && participantSource !== "paid") return;
    if (rosterScopeRef.current) return; // 이벤트에서 방송을 직접 골랐으면 주문서 필터를 따라가지 않음
    void loadParticipants(mode, sourceDate, liveBroadcastId, participantSource === "paid");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredKey, liveBroadcastId]);

  const loadEventsAndWinners = async () => {
    try {
      const [eventsPayload, winnersPayload] = await Promise.all([
        requestJson<EventsPayload>("/api/admin-live/event-roulette?action=events&includeTest=true"),
        requestJson<WinnersPayload>("/api/admin-live/event-roulette?action=winners&includeTest=true"),
      ]);

      if (eventsPayload.ok) setEvents(eventsPayload.events || []);
      if (winnersPayload.ok) setWinners(winnersPayload.winners || []);
    } catch (error) {
      showAdminToast("룰렛 기록 조회 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    }
  };

  useEffect(() => {
    if (!open) return;

    const bootstrap = async () => {
      const list = await loadBroadcasts();
      // [2026-11-26] 아직 안 켠 준비 방송(주문 0명)이 맨 위로 와 기본값이 되던 것 → 실제로 시작한 방송 중 최신을 기본으로.
      const nextBroadcastId = liveBroadcastId || broadcastId || list.find((b) => b.has_started)?.id || list[0]?.id || "";

      if (nextBroadcastId) {
        setBroadcastId(nextBroadcastId);
      }
      // 명단 기준 기본값 = 지금/최근 방송(처음 한 번만). 사장님이 바꾼 값은 그대로 둔다.
      if (!rosterScopeRef.current && nextBroadcastId) {
        rosterScopeRef.current = nextBroadcastId;
        setRosterScope(nextBroadcastId);
      }

      await loadParticipants(mode, sourceDate, nextBroadcastId);
      await loadEventsAndWinners();
    };

    void bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);


  const spinEvent = async () => {
    if (!currentEvent?.id) {
      showAdminToast("먼저 테스트 또는 실제 운영 룰렛 이벤트를 만들어주세요.", "warning");
      return;
    }

    if (!String(currentEvent.overlay_token || "").startsWith("roulette_")) {
      setCurrentEvent(null);
      setSpinning(false);
      showAdminToast("현재 선택된 이벤트가 룰렛이 아닙니다. 룰렛 만들기를 먼저 눌러주세요.", "warning");
      return;
    }

    setSpinning(true);

    try {
      const payload = await requestJson<EventPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "spin_event",
          eventId: currentEvent.id,
          winnerNote,
          fixedWinnerNickname: fixedWinnerNickname.trim(),
          participantSource,
          participants: finalParticipants,
        
          manualParticipantText,
        }),
      });

      if (!payload.ok || !payload.event) {
        throw new Error(payload.message || "룰렛 시작 실패");
      }

      if (payload.event.id && payload.winnerId) winnerIdByEventRef.current.set(String(payload.event.id), String(payload.winnerId));
      setCurrentEvent(payload.event);
      registerGiftResult(payload);
      await loadEventsAndWinners();
      showAdminToast(`당첨자: ${payload.event.winner_nickname || "-"}`, "success");
    } catch (error) {
      showAdminToast("룰렛 시작 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setSpinning(false);
    }
  };


  // 명단 조회는 읽기 전용. 명시적으로 방송에 표시할 때만 지급 없는 대기 이벤트를 만든다.
  const previewSignatureRef = useRef("");
  const ensureRoulettePreviewEvent = async (nextParticipants: RouletteParticipant[]) => {
    if (eventTab === 'mission' || spinning || publishingRoster) return;
    if (nextParticipants.length === 0) return;

    // 명단(닉네임+응모권 장수)과 방송·제목·규칙이 그대로면 위젯에 띄울 내용도 그대로다 → 서버에 안 간다.
    const signature = JSON.stringify([
      nextParticipants.map((p) => `${p.nickname}:${Math.max(1, Math.floor(Number(p.tickets ?? p.weight ?? 1)) || 1)}`),
      broadcastId,
      title,
      excludeDailyDup,
      ticketRuleKey,
      eventTab,
    ]);
    if (previewSignatureRef.current === signature && currentEvent?.status === 'idle') return;

    setPublishingRoster(true);
    try {
      const createPayload = await requestJson<EventPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "create_event",
          title,
          // [2026-09-08] 명단을 불러올 때 방송 위젯에 휠을 미리 띄우려고 만드는 "대기" 이벤트 — 항상 테스트 기록으로.
          //   (기본 모드가 운영으로 바뀌면서 운영 대기 행이 쌓이는 걸 막음. 실제 추첨은 돌리기 때 새 이벤트를 만든다)
          mode: "test",
          sourceDate,
          broadcastId: rosterScope || liveBroadcastId || broadcastId,
          participants: nextParticipants,
          eventKind: eventTab,
          excludeDailyDup,
          ...ticketRuleBody,
        }),
      });

      if (!createPayload.ok || !createPayload.event) {
        throw new Error(createPayload.message || "룰렛 미리보기 이벤트 생성 실패");
      }

      previewSignatureRef.current = signature;
      setCurrentEvent(createPayload.event);
      setParticipants(createPayload.event.participants || nextParticipants);
      // [2026-09-09] 여기서 기록(이벤트목록·당첨자)까지 다시 불러오느라 왕복이 2회 더 나갔다.
      //   이건 «테스트 대기 이벤트»라 목록에 즉시 보일 필요가 없다 → 아래 「새로고침」 버튼에 맡긴다.
    } catch (error) {
      previewSignatureRef.current = ""; // 실패했으면 다음에 다시 시도한다
      showAdminToast(
        "룰렛 미리보기 생성 실패\\n\\n" + (error instanceof Error ? error.message : String(error)),
        "error"
      );
    } finally {
      setPublishingRoster(false);
    }
  };

  // 서바이벌(생존게임) 실행.
  //   ① create_event(eventKind:"survival")로 이벤트 생성 → ② resolve_survival_event로 서버가 생존자 K명 확정
  //   (고정 당첨자 우선 → 나머지 가중치 랜덤). 방송 위젯은 그 결과를 폴링해 연출을 재생한다.
  //   포인트 지급은 여기서 하지 않는다(Phase 4에서 기존 grant 흐름 연결).
  const startSurvivalEvent = async (runMode: RouletteMode = mode) => {
    if (finalParticipants.length === 0) {
      showAdminToast("참가자 명단이 없습니다. 자동 명단을 불러오거나 수동 참가자를 입력해주세요.", "warning");
      return;
    }
    if (survivorCount < 1 || survivorCount >= finalParticipants.length) {
      showAdminToast(`생존자 수는 1명 이상, 참가자 수(${finalParticipants.length}명)보다 적어야 합니다.`, "warning");
      return;
    }
    if (fixedSurvivorNicknames.length > survivorCount) {
      showAdminToast(`고정 당첨자(${fixedSurvivorNicknames.length}명)가 생존자 수(${survivorCount}명)보다 많습니다.`, "warning");
      return;
    }

    // [2026-07-26] 달리기(race)는 서바이벌과 동일 엔진 — 탭에 따라 eventKind/문구만 다름.
    const isRace = eventTab === "race";
    const kindLabel = isRace ? "달리기 대회" : "서바이벌";
    const winnerWord = isRace ? "당첨자" : "생존자";

    // 실제 돈이 나가므로 총 지급액을 먼저 확인시킨다(운영모드 + 포인트 선물일 때만).
    const gAmountPre = Number(String(giftPointAmount || "").replace(/[^0-9]/g, "")) || 0;
    if (runMode === "live" && giftType === "point" && gAmountPre > 0) {
      const totalPre = gAmountPre * survivorCount;
      const okStart = await showAdminConfirm(
        `${kindLabel}을 시작합니다.\n\n${winnerWord} ${survivorCount}명 × ${gAmountPre.toLocaleString("ko-KR")}P` +
        `\n= 총 ${totalPre.toLocaleString("ko-KR")}P 가 실제로 지급됩니다.\n\n진행할까요?`,
        { title: "이벤트 시작", confirmText: "시작", cancelText: "취소", tone: "warning" },
      );
      if (!okStart) return;
    }

    setCurrentEvent(null); // 이전 결과 표시 제거 후 새 판
    setSpinning(true);

    try {
      const createPayload = await requestJson<EventPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "create_event",
          giftType,
          winnerNote,
          mode: runMode,
          sourceDate,
          broadcastId: rosterScope || liveBroadcastId || broadcastId,
          title,
          participantSource,
          participants: finalParticipants,
          eventKind: isRace ? "race" : "survival",
          excludeDailyDup,
          ...ticketRuleBody,
        }),
      });

      if (!createPayload.ok || !createPayload.event) {
        throw new Error(createPayload.message || `${kindLabel} 이벤트 생성 실패`);
      }

      const eventId = createPayload.event.id;

      const resolvePayload = await requestJson<SurvivalResolvePayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "resolve_survival_event",
          eventId,
          winnerCount: survivorCount,
          fixedNicknames: fixedSurvivorNicknames,
          winnerNote,
          participants: finalParticipants,
          excludeDailyDup,
        }),
      });

      if (!resolvePayload.ok) {
        throw new Error(resolvePayload.message || "서바이벌 생존자 확정 실패");
      }

      setCurrentEvent(resolvePayload.event || null);
      registerGiftResult(resolvePayload);
      const survivors = resolvePayload.survivors || [];
      showAdminToast(
        `${kindLabel} ${winnerWord} ${survivors.length}명 확정!\n${survivors.join(", ")}\n\n방송 위젯에서 연출이 시작됩니다.`,
        "success"
      );

      // 포인트 자동지급 — 룰렛과 동일한 게이트: 운영(live) 모드 + 선물=포인트 + 금액>0 일 때만.
      //   생존자는 서버가 이미 확정했으므로 연출 종료를 기다리지 않고 바로 지급한다(연출이 끊겨도 지급 누락 없음).
      const gAmount = Number(String(giftPointAmount || "").replace(/[^0-9]/g, "")) || 0;
      if (giftType === "point" && gAmount > 0 && runMode === "live") {
        await grantPointToSurvivors(resolvePayload.winners || [], gAmount, winnerNote || (isRace ? "달리기 당첨" : "서바이벌 생존"));
      } else {
        if (giftType === "point" && gAmount > 0) {
          showAdminToast("테스트 모드라 포인트 자동지급은 건너뜁니다.", "info");
        }
        void loadEventsAndWinners();
      }
    } catch (error) {
      showAdminToast("서바이벌 실행 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setSpinning(false);
    }
  };

  const startRouletteOneClick = async (runMode: RouletteMode = mode) => {
    if (finalParticipants.length === 0) {
      showAdminToast("먼저 주문서 명단을 불러오거나 수동 참가자를 입력해주세요.", "warning");
      return;
    }

    if (spinning) {
      return;
    }

    setCurrentEvent(null); // 이전 당첨자 표시 제거 후 새 게임
    setSpinning(true);

    try {
      const createPayload = await requestJson<EventPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "create_event",
          giftType,
          winnerNote,
          title,
          mode: runMode,
          sourceDate,
          broadcastId: rosterScope || liveBroadcastId || broadcastId,
          participantSource,
          participants: finalParticipants,
          manualParticipantText,
          eventKind: "roulette",
          ...ticketRuleBody,
        }),
      });

      if (!createPayload.ok || !createPayload.event) {
        throw new Error(createPayload.message || "룰렛 이벤트 생성 실패");
      }

      setCurrentEvent(createPayload.event);
      setParticipants(createPayload.event.participants || finalParticipants);

      const spinPayload = await requestJson<EventPayload>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "spin_event",
          eventId: createPayload.event.id,
          winnerNote,
          fixedWinnerNickname: fixedWinnerNickname.trim(),
          participantSource,
          participants: finalParticipants,
          manualParticipantText,
        }),
      });

      if (!spinPayload.ok || !spinPayload.event) {
        throw new Error(spinPayload.message || "룰렛 시작 실패");
      }

      if (spinPayload.event.id && spinPayload.winnerId) winnerIdByEventRef.current.set(String(spinPayload.event.id), String(spinPayload.winnerId));
      setCurrentEvent(spinPayload.event);
      registerGiftResult(spinPayload);
      setParticipants(spinPayload.event.participants || createPayload.event.participants || finalParticipants);
      await loadEventsAndWinners();
      showAdminToast(`당첨자: ${spinPayload.event.winner_nickname || "-"}`, "success");
    } catch (error) {
      showAdminToast("룰렛 시작 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setSpinning(false);
    }
  };


  const markRewardDone = async (winner: RouletteWinner, isRewardDone: boolean) => {
    // [2026-09-08] 지급대기→지급완료는 즉시, 지급완료→지급대기(되돌리기)만 확인창 — 되돌리기는 드물고 실수 가능성 높음
    if (!isRewardDone) {
      const ok = await showAdminConfirm(
        `${winner.nickname || "당첨자"}의 「지급완료」 체크를 해제해 다시 「지급대기」로 되돌립니다.\n포인트가 회수되는 건 아니고, 표시만 바뀝니다.`,
        { title: "지급완료 되돌리기", confirmText: "되돌리기", cancelText: "취소", tone: "warning" },
      );
      if (!ok) return;
    }
    try {
      const payload = await requestJson<{ ok: boolean; message?: string }>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "mark_reward_done",
          winnerId: winner.id,
          isRewardDone,
        }),
      });

      if (!payload.ok) {
        throw new Error(payload.message || "지급완료 처리 실패");
      }

      await loadEventsAndWinners();
      showAdminToast(isRewardDone ? "지급완료 체크했습니다." : "지급완료 체크를 해제했습니다.", "success");
    } catch (error) {
      showAdminToast("지급완료 처리 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    }
  };

  const deleteRouletteEvent = async (
    event: {
      id?: string | null;
      title?: string | null;
      mode?: string | null;
      is_test?: boolean | null;
      winner_nickname?: string | null;
    },
    sourceLabel: string,
  ) => {
    if (!event?.id) {
      showAdminToast("삭제할 룰렛 이벤트 ID가 없습니다.", "warning");
      return;
    }

    const isLive = event.mode === "live" || event.is_test === false;
    const confirmMessage = isLive
      ? `운영 룰렛 이벤트를 삭제합니다.\n\n이벤트: ${event.title || sourceLabel}\n당첨자: ${event.winner_nickname || "-"}\n\n이 룰렛 이벤트와 연결 당첨자 기록이 당첨자 관리에서 모두 삭제됩니다.\n이미 지급/고객 안내한 내용은 별도로 확인해야 합니다.\n\n정말 삭제할까요?`
      : `테스트 룰렛 이벤트를 삭제할까요?\n\n${event.title || sourceLabel}`;

    const okDelete = await showAdminConfirm(confirmMessage, { title: "이벤트 삭제", confirmText: "삭제", cancelText: "취소", tone: "danger" });
    if (!okDelete) return;

    try {
      const payload = await requestJson<{ ok: boolean; message?: string }>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "delete_event",
          eventId: event.id,
          allowLiveDelete: isLive,
          liveConfirmText: isLive ? "운영이벤트삭제" : "",
        }),
      });

      if (!payload.ok) {
        throw new Error(payload.message || "룰렛 이벤트 삭제 실패");
      }

      if (currentEvent?.id && currentEvent.id === event.id) {
        setCurrentEvent(null);
      }

      showAdminToast("룰렛 이벤트를 삭제했습니다.", "success");
      await loadEventsAndWinners();
    } catch (error) {
      showAdminToast("룰렛 이벤트 삭제 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    }
  };

  const deleteWinnerRecord = async (winner: RouletteWinner) => {
    if (!winner?.event_id) {
      showAdminToast("연결된 룰렛 이벤트 ID가 없어 당첨자 기록만 삭제할 수 없습니다.", "warning");
      return;
    }

    await deleteRouletteEvent(
      {
        id: winner.event_id,
        title: `${winner.nickname} 당첨 룰렛`,
        mode: winner.is_test ? "test" : "live",
        is_test: winner.is_test,
        winner_nickname: winner.nickname,
      },
      winner.is_test ? "테스트 당첨 룰렛" : "운영 당첨 룰렛",
    );
  };


  const deleteAllTestRecords = async () => {
    const okClean = await showAdminConfirm("테스트 룰렛 이벤트와 테스트 당첨 기록을 모두 삭제할까요?\n\n운영 기록은 삭제하지 않습니다.", { title: "테스트 기록 정리", confirmText: "삭제", cancelText: "취소", tone: "danger" });
    if (!okClean) return;

    try {
      const payload = await requestJson<{ ok: boolean; message?: string }>("/api/admin-live/event-roulette", {
        method: "POST",
        body: JSON.stringify({
          action: "delete_test_records",
        }),
      });

      if (!payload.ok) {
        throw new Error(payload.message || "테스트 기록 삭제 실패");
      }

      if (currentEvent?.is_test) {
        setCurrentEvent(null);
      }

      showAdminToast("테스트 룰렛 기록을 삭제했습니다.", "success");
      await loadEventsAndWinners();
    } catch (error) {
      showAdminToast("테스트 기록 삭제 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    }
  };


  // 돌리기 가드: 운영모드 + 선물=포인트인데 금액이 0/빈칸이면 자동지급이 안 되므로 먼저 경고(막기).
  //   → "당첨 내용(포인트)" 안 채우고 돌려서 당첨자가 포인트 못 받는 사고 방지. (지급/grant 로직은 무변경)
  // [2026-09-08] testRun=true 면 이 한 판만 테스트(포인트 안 나감, 테스트 기록으로 저장). 평소는 운영.
  const startSpin = async (testRun = false) => {
    const runMode: RouletteMode = testRun ? "test" : "live";
    setMode(runMode);
    const amt = Number(String(giftPointAmount || "").replace(/[^0-9]/g, "")) || 0;
    if (runMode === "live" && giftType === "point" && amt <= 0) {
      const okZero = await showAdminConfirm("당첨자에게 줄 포인트 금액이 비어 있어요 (0P).\n이대로 돌리면 포인트 자동지급이 안 됩니다.\n\n‘당첨 내용(포인트)’에 금액을 먼저 입력하세요.\n\n그래도 그냥 돌릴까요?", { title: "포인트 금액 없음", confirmText: "그냥 돌리기", cancelText: "취소", tone: "warning" });
      if (!okZero) { setMode("live"); return; }
    }
    // 룰렛·인형뽑기: 운영 + 포인트 > 0 이면 서바이벌과 같은 시작 확인창(당첨자 1명에게 실제 지급)
    if (runMode === "live" && giftType === "point" && amt > 0 && (eventTab === "roulette" || eventTab === "claw")) {
      const okStart = await showAdminConfirm(
        `${eventTab === "roulette" ? "룰렛" : "인형뽑기"}을 시작합니다.\n\n당첨자 1명에게 ${amt.toLocaleString("ko-KR")}P 가 실제로 지급됩니다.\n\n진행할까요?`,
        { title: "이벤트 시작", confirmText: "시작", cancelText: "취소", tone: "warning" },
      );
      if (!okStart) return;
    }
    try {
      // [2026-07-26] 달리기(race)는 서바이벌과 동일 실행 함수 사용(startSurvivalEvent가 탭 감지).
      await (eventTab === "roulette" ? startRouletteOneClick(runMode) : (eventTab === "survival" || eventTab === "race") ? startSurvivalEvent(runMode) : startClawEvent(runMode));
    } finally {
      // 다음 판은 다시 운영
      setMode("live");
    }
  };
  // [2026-07-26] K명 당첨 방식(서바이벌·달리기 공용) 판정 — UI 게이팅에 사용.
  const isKWinnerTab = eventTab === "survival" || eventTab === "race";
  const widgetUrl = eventTab === "roulette" ? overlayUrl : eventTab === "survival" ? survivalOverlayUrl : eventTab === "race" ? raceOverlayUrl : clawOverlayUrl;
  const historyRef = useRef<HTMLDetailsElement | null>(null);
  // [2026-11-27 VER3] 오늘 당첨 요약(표시만) — 운영 기록만, 포인트는 당첨 내용 「포인트 N P」 글자에서
  const todaySummary = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const list = recentWinners.filter((w) => !w.is_test && new Date(String(w.winner_at || "")).getTime() >= start.getTime());
    let points = 0;
    for (const w of list) { const m = String(w.winner_note || "").match(/포인트\s*([\d,]+)\s*P/); if (m) points += Number(m[1].replace(/,/g, "")) || 0; }
    const hm = (v: string) => { const d = new Date(v); return Number.isFinite(d.getTime()) ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : ""; };
    const names = list.slice(0, 6).map((w) => `${w.nickname}${hm(String(w.winner_at || "")) ? ` (${hm(String(w.winner_at || ""))})` : ""}`).join(" · ") + (list.length > 6 ? ` 외 ${list.length - 6}명` : "");
    return { count: list.length, points, names };
  }, [recentWinners]);
  const periodChips: { key: "today" | "week" | "month" | "date"; label: string }[] = [
    { key: "today", label: "오늘" },
    { key: "week", label: "이번주" },
    { key: "month", label: "이번달" },
    { key: "date", label: "날짜선택" },
  ];

  return (
    <>
      {renderTrigger ? (
        <button type="button" onClick={openEventPanel} className={buttonClassName}>
          {buttonLabel}
        </button>
      ) : null}

      {open ? (
        <div style={embedded ? { width: "100%", height: "100%" } : { position: "fixed", inset: 0, zIndex: 130, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(2,6,23,0.55)", padding: "12px" }}>
          <div className="ruru-event-sian" style={embedded ? { width: "100%", height: "100%", overflowY: "auto", overflowX: "auto" } : { width: "680px", maxWidth: "100%", flexShrink: 0, height: "88vh", overflowY: "auto", overflowX: "auto" }}>
            <div className="body" style={{ minHeight: "100%", boxSizing: "border-box", background: "#F5F5F5", border: 0, padding: "24px", color: "#111111" }}>

              {/* [2026-11-27 VER3 시안 «이벤트»] 머리 = 제목 + 게임 칩 + 초기화 · 지난 당첨 기록 */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
                <h2 style={{ margin: "0 8px 0 0", fontSize: "22px", fontWeight: 800, whiteSpace: "nowrap", color: "var(--color-ink)" }}>이벤트</h2>
                <AdminLiveEventTabs active={eventTab} disabled={publishingRoster || spinning} onSelect={(tab) => { setEventTab(tab); setCurrentEvent(null); setSpinning(false); setCenterWinner(""); }} />
                <span style={{ marginLeft: "auto", display: "flex", gap: "8px", alignItems: "center" }}>
                  <button type="button" disabled={publishingRoster || spinning} onClick={() => { void resetEvent(); }} style={{ height: "40px", border: "1px solid #CACACB", borderRadius: "999px", background: "#FFFFFF", padding: "0 16px", fontSize: "14px", color: "#111111" }}>초기화</button>
                  <button type="button" onClick={() => { const el = historyRef.current; if (el) { el.open = true; el.scrollIntoView({ behavior: "smooth", block: "start" }); } }} style={{ height: "40px", border: "1px solid #CACACB", borderRadius: "999px", background: "#FFFFFF", padding: "0 16px", fontSize: "14px", color: "#111111" }}>지난 당첨 기록</button>
                  {embedded ? null : <button type="button" aria-label="닫기" onClick={closePanel} style={{ height: "40px", width: "40px", border: "1px solid #CACACB", borderRadius: "999px", background: "#FFFFFF", fontSize: "16px", color: "#111111" }}>✕</button>}
                </span>
              </div>

              {eventTab === "mission" ? (
                <AdminLiveMissionPanel />
              ) : (
              <>
              <style>{` .event-v3-wrap { container-type: inline-size; } .event-v3-grid { display:grid; grid-template-columns:minmax(0,1fr); gap:16px; margin-bottom:16px; } @container (min-width: 900px) { .event-v3-grid { grid-template-columns:minmax(0,1fr) 440px; } } .event-v3-names { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; align-content:start; } @container (min-width: 640px) { .event-v3-names { grid-template-columns:repeat(6,minmax(0,1fr)); } } `}</style>
              <div className="event-v3-wrap">
              <div className="event-v3-grid">
                {/* 왼쪽 검정 판 — 참가자 명단(방송 화면에 이대로) · 게임 중엔 방송 위젯 화면 */}
                <section style={{ minWidth: 0, background: "#111111", borderRadius: "16px", padding: "24px", display: "flex", flexDirection: "column", gap: "16px", color: "#FFFFFF" }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: "12px", flexWrap: "wrap" }}>
                    <h3 style={{ margin: 0, fontSize: "22px", fontWeight: 800 }}>참가자 명단</h3>
                    <span style={{ fontSize: "14px", color: "#CACACB" }}>방송 화면에 이대로 보여요</span>
                    <b style={{ marginLeft: "auto", fontSize: "24px", color: "#FFD76A" }}>{loading && participantSource !== "manual" ? "…" : `${finalParticipants.length}명`}</b>
                  </div>
                  {currentEvent ? (
                    <div style={{ background: "#FFFFFF", borderRadius: "12px", display: "flex", justifyContent: "center", padding: "8px 0" }}>
                      <AdminEventWidgetPreview kind={eventTab} eventId={currentEvent?.status === 'result' || currentEvent?.status === 'spinning' ? currentEvent.id : undefined} participants={finalParticipants.map(p=>p.nickname)} />
                    </div>
                  ) : finalParticipants.length === 0 ? (
                    <div style={{ flex: 1, minHeight: "160px", display: "flex", alignItems: "center", justifyContent: "center", color: "#CACACB", fontSize: "14px", textAlign: "center" }}>
                      {canLoadParticipants || participantSource === "manual" ? "오른쪽에서 누가 참가하는지 골라 주세요" : "불러올 주문이 없어요 · 방송을 시작하거나 주문서에 주문이 보여야 해요"}
                    </div>
                  ) : (
                    <div className="event-v3-names" style={{ flex: 1 }}>
                      {(finalParticipants.length > 36 ? finalParticipants.slice(0, 35) : finalParticipants).map((p, i) => (
                        <div key={`nm-${p.nickname}-${i}`} title={p.nickname} style={{ background: "#2A2A2C", borderRadius: "8px", height: "36px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "13px", fontWeight: 700, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", padding: "0 4px", minWidth: 0 }}>{p.nickname}</div>
                      ))}
                      {finalParticipants.length > 36 ? <div style={{ background: "#2A2A2C", borderRadius: "8px", height: "36px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "13px", fontWeight: 700, color: "#CACACB" }}>외 {finalParticipants.length - 35}명</div> : null}
                    </div>
                  )}

                  {/* 결과는 공간을 차지하는 별도 행. 긴 이름도 시작 버튼 위에 겹치지 않는다. */}
                  {centerWinner && currentEvent?.winner_nickname === centerWinner ? (
                    <div role="status" aria-live="polite" style={{ minWidth: 0, borderRadius: "12px", background: "#FFFFFF", color: "#111111", padding: "12px", textAlign: "center" }}>
                      <div style={{ color: "#707072", fontSize: "13px", fontWeight: 700 }}>당첨자</div>
                      <div style={{ marginTop: "4px", fontSize: "24px", fontWeight: 800, lineHeight: 1.2, wordBreak: "keep-all", overflowWrap: "anywhere" }}>{centerWinner}</div>
                      <div style={{ marginTop: "4px", color: "#39393B", fontSize: "13px", fontWeight: 700, overflowWrap: "anywhere" }}>{currentEvent?.winner_note || "이벤트 당첨"}</div>
                    </div>
                  ) : null}

                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <button type="button" onClick={()=>void ensureRoulettePreviewEvent(finalParticipants)} disabled={spinning || publishingRoster || finalParticipants.length===0} style={{ height: "52px", border: "1px solid #707072", borderRadius: "12px", background: "transparent", color: "#FFFFFF", padding: "0 16px", fontSize: "14px", opacity: spinning || publishingRoster || finalParticipants.length===0 ? 0.45 : 1 }}>{publishingRoster?'명단 표시 중…':'방송에 명단 표시'}</button>
                    <button type="button" onClick={() => void startSpin(true)} disabled={spinning || publishingRoster || finalParticipants.length === 0} title="포인트가 나가지 않고 테스트 기록으로만 남습니다" style={{ height: "52px", border: "1px solid #707072", borderRadius: "12px", background: "transparent", color: "#FFFFFF", padding: "0 16px", fontSize: "14px", opacity: spinning || publishingRoster || finalParticipants.length === 0 ? 0.45 : 1 }}>시험으로 해보기 · 포인트 안 나감</button>
                    <button type="button" onClick={() => void startSpin(false)} disabled={spinning || publishingRoster || finalParticipants.length === 0} style={{ marginLeft: "auto", height: "52px", border: 0, borderRadius: "12px", background: "#FFFFFF", color: "#111111", padding: "0 32px", fontSize: "18px", fontWeight: 800, opacity: spinning || publishingRoster || finalParticipants.length === 0 ? 0.45 : 1 }}>
                      {spinning ? "진행중..." : giftType === "point" && Number(giftPointAmount || 0) > 0 ? `시작 · ${isKWinnerTab ? `${survivorCount}명에게 ` : "당첨자에게 "}${Number(giftPointAmount).toLocaleString("ko-KR")}P 지급` : "시작"}
                    </button>
                  </div>
                </section>

                {/* 오른쪽 흰 판 — ① 누가 참가 ② 선물 · 더 보기 · 오늘 당첨 */}
                <fieldset disabled={publishingRoster} style={{ margin: 0, minWidth: 0, border: 0, background: "#FFFFFF", borderRadius: "16px", padding: "20px", display: "flex", flexDirection: "column", gap: "20px" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#707072" }}>① 누가 참가해요?</div>
                    <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px", color: "#39393B" }}>명단 기준 방송
                      <select
                        aria-label="이벤트 명단 기준"
                        value={rosterScope}
                        onChange={(e) => {
                          const next = e.target.value;
                          rosterScopeRef.current = next;
                          setRosterScope(next);
                          participantCacheRef.current = { auto: null, paid: null };
                          if (participantSource === "auto" || participantSource === "paid") {
                            void loadParticipants(mode, sourceDate, next || liveBroadcastId, participantSource === "paid");
                          }
                        }}
                        style={{ width: "100%", height: "44px", border: "1px solid #CACACB", borderRadius: "8px", padding: "0 12px", background: "#FFFFFF", fontSize: "16px", color: "#111111" }}
                      >
                        {broadcasts.map((b) => <option key={b.id} value={b.id}>{b.label || b.title}</option>)}
                        <option value="">주문서 화면 그대로(필터 따라감)</option>
                      </select>
                    </label>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      {([["auto", "주문한 사람"], ["paid", "결제완료만"], ["manual", "직접 적기"]] as const).map(([key, label]) => {
                        const on = participantSource === key;
                        const count = on ? (key === "manual" ? manualParticipantCount : loading ? "…" : autoParticipantCount) : null;
                        return (
                          <button key={key} type="button" aria-pressed={on} onClick={() => changeParticipantSource(key)} disabled={key !== "manual" && !canLoadParticipants}
                            style={{ height: "40px", border: on ? 0 : "1px solid #CACACB", borderRadius: "999px", background: on ? "#111111" : "#FFFFFF", color: on ? "#FFFFFF" : "#111111", padding: "0 16px", fontSize: "14px", fontWeight: on ? 700 : 400, opacity: key !== "manual" && !canLoadParticipants ? 0.45 : 1 }}>
                            {label}{count != null ? ` ${count}` : ""}
                          </button>
                        );
                      })}
                    </div>
                    {participantSource === "manual" ? (
                      <>
                      <input value={chatCondition} onChange={(e) => setChatCondition(e.target.value)}
                        placeholder="참가 조건 글자 (예: 저요) — 비우면 붙여넣은 사람 전부"
                        style={{ width: "100%", height: "40px", fontSize: "16px", border: "1px solid #CACACB", borderRadius: "8px", padding: "0 8px", background: "#FFFFFF", boxSizing: "border-box" }} />
                      <textarea value={manualParticipantText} onChange={(e) => setManualParticipantText(e.target.value)} onPaste={handleManualPaste}
                        placeholder={"닉네임을 쉼표로 나눠 적어 주세요. 채팅을 붙여넣으면 @닉네임만 골라요."}
                        style={{ width: "100%", height: "80px", resize: "none", fontSize: "16px", border: "1px solid #CACACB", borderRadius: "8px", padding: "8px", background: "#FFFFFF", boxSizing: "border-box" }} />
                      {manualParticipants.length > 0 ? (() => {
                        const tone = { exact: { bg: "#E6F4EA", fg: "#0F6E56", label: "회원" }, similar: { bg: "#FFF1E0", fg: "#9A4B00", label: "비슷" }, none: { bg: "#F5F5F5", fg: "#707072", label: "회원 아님" } } as const;
                        const counts = { exact: 0, similar: 0, none: 0 };
                        manualParticipants.forEach((p) => { const lv = rosterMatch[p.nickname]?.level; if (lv) counts[lv] += 1; });
                        return (
                          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                            <div style={{ fontSize: "12px", color: "#707072" }}>회원 {counts.exact} · 비슷 {counts.similar} · 회원 아님 {counts.none} · 비슷·회원 아님은 당첨돼도 포인트가 자동으로 안 나가요(직접 확인)</div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", maxHeight: "160px", overflowY: "auto" }}>
                              {manualParticipants.map((p) => {
                                const m = rosterMatch[p.nickname];
                                const t = m ? tone[m.level] : tone.none;
                                const hint = m && m.members.length > 0 ? m.members.map((x) => `${x.nickname}${x.name ? ` · ${x.name}` : ""}${x.phoneTail ? ` · ${x.phoneTail}` : ""}`).join("\n") : "";
                                return (
                                  <span key={p.nickname} title={hint || undefined} style={{ display: "inline-flex", alignItems: "center", gap: "4px", height: "28px", padding: "0 8px", borderRadius: "999px", background: t.bg, color: t.fg, fontSize: "12px", fontWeight: 600 }}>
                                    {p.nickname}{m ? ` · ${m.level === "similar" && m.members[0] ? `${m.members[0].nickname}?` : t.label}` : ""}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })() : null}
                      </>
                    ) : (
                      <div style={{ fontSize: "12px", color: "#707072" }}>{rosterScope ? "고른 방송 시간의 주문 기준 · 같은 손님은 한 명" : "주문서 화면 필터 기준 · 같은 손님은 한 명"}</div>
                    )}
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "12px", borderTop: "1px solid #E5E5E5", paddingTop: "16px" }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#707072" }}>② 선물</div>
                    {isKWinnerTab ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ flex: 1, fontSize: "16px" }}>{eventTab === "race" ? "당첨자(등수) 수" : "당첨자 수"}</span>
                        <button type="button" aria-label="줄이기" onClick={() => setSurvivorCount((v) => Math.max(1, v - 1))} style={{ width: "44px", height: "44px", border: "1px solid #CACACB", borderRadius: "8px", background: "#FFFFFF", fontSize: "20px" }}>−</button>
                        <input aria-label="당첨자 수" inputMode="numeric" value={survivorCount}
                          onChange={(e) => { const d = Number(e.target.value.replace(/[^0-9]/g, "")) || 1; setSurvivorCount(Math.min(Math.max(1, d), Math.max(1, finalParticipants.length - 1))); }}
                          style={{ width: "48px", height: "44px", border: 0, textAlign: "center", fontSize: "20px", fontWeight: 700, background: "transparent" }} />
                        <button type="button" aria-label="늘리기" onClick={() => setSurvivorCount((v) => Math.min(v + 1, Math.max(1, finalParticipants.length - 1)))} style={{ width: "44px", height: "44px", border: "1px solid #CACACB", borderRadius: "8px", background: "#FFFFFF", fontSize: "20px" }}>+</button>
                      </div>
                    ) : null}
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <span style={{ flex: 1, fontSize: "16px" }}>선물</span>
                      {([["point", "포인트"], ["custom", "상품·직접 적기"]] as const).map(([key, label]) => {
                        const on = giftType === key;
                        return (
                          <button key={key} type="button" aria-pressed={on} onClick={() => { setGiftType(key); if (key === "point") setWinnerNote(`포인트 ${Number(giftPointAmount || 0).toLocaleString("ko-KR")}P`); }}
                            style={{ height: "40px", border: on ? 0 : "1px solid #CACACB", borderRadius: "999px", background: on ? "#111111" : "#FFFFFF", color: on ? "#FFFFFF" : "#111111", padding: "0 16px", fontSize: "14px", fontWeight: on ? 700 : 400 }}>{label}</button>
                        );
                      })}
                    </div>
                    {giftType === "point" ? (
                      <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "14px", color: "#39393B" }}>
                        <input placeholder="당첨 내용(포인트)" inputMode="numeric" value={giftPointAmount ? Number(giftPointAmount).toLocaleString("ko-KR") : ""}
                          onChange={(e) => { const d = e.target.value.replace(/[^0-9]/g, ""); setGiftPointAmount(d); setWinnerNote(`포인트 ${Number(d || 0).toLocaleString("ko-KR")}P`); }}
                          style={{ flex: 1, minWidth: 0, height: "44px", border: "1px solid #CACACB", borderRadius: "8px", padding: "0 12px", fontSize: "16px", textAlign: "right" }} />
                        P · 한 명당
                      </label>
                    ) : (
                      <input placeholder="당첨 내용" value={winnerNote} maxLength={40} onChange={(e) => setWinnerNote(e.target.value)}
                        style={{ width: "100%", height: "44px", border: "1px solid #CACACB", borderRadius: "8px", padding: "0 12px", fontSize: "16px", boxSizing: "border-box" }} />
                    )}
                    <EventCustomGiftStatus states={customGifts.states} retry={customGifts.retry} />
                    <button type="button" role="switch" aria-checked={excludeDailyDup} onClick={() => setExcludeDailyDup((v) => !v)} style={{ display: "flex", alignItems: "center", gap: "8px", border: 0, background: "transparent", padding: 0, fontSize: "16px", color: "#111111", textAlign: "left", minHeight: "44px" }}>
                      <span style={{ flex: 1 }}>오늘 당첨된 사람 빼기</span>
                      <span style={{ width: "48px", height: "28px", borderRadius: "999px", background: excludeDailyDup ? "#007D48" : "#CACACB", position: "relative", display: "inline-block", flexShrink: 0 }}><span style={{ position: "absolute", left: excludeDailyDup ? "23px" : "3px", top: "3px", width: "22px", height: "22px", borderRadius: "50%", background: "#FFFFFF" }} /></span>
                    </button>
                  </div>

                  <details style={{ borderTop: "1px solid #E5E5E5", paddingTop: "16px" }}>
                    <summary style={{ fontSize: "14px", fontWeight: 700, cursor: "pointer", minHeight: "32px" }}>더 보기 · 단골 확률 · 당첨 고정 · 효과음 · 위젯 주소</summary>
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
                      <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px", color: "#39393B" }}>이벤트 제목 (방송 화면에 보여요)
                        <input placeholder="이벤트 제목" value={title} maxLength={30} onChange={(e) => setTitle(e.target.value)} style={{ height: "44px", border: "1px solid #CACACB", borderRadius: "8px", padding: "0 12px", fontSize: "16px" }} />
                      </label>
                      {/* [2026-09-08] 구매 응모권 — 실제로 서버에 전달되어 추첨 확률이 된다 */}
                      <div style={{ background: "#F5F5F5", borderRadius: "8px", padding: "12px" }}>
                        <button type="button" role="switch" aria-checked={ticketEnabled} onClick={() => { ticketTouchedRef.current = true; setTicketEnabled((v) => !v); }} style={{ display: "flex", width: "100%", minHeight: "40px", alignItems: "center", gap: "8px", border: 0, background: "transparent", padding: 0, fontSize: "14px", fontWeight: 700, color: "#111111", textAlign: "left" }}>
                          <span style={{ flex: 1 }}>많이 산 손님 · 단골 당첨 확률 올리기</span>
                          <span style={{ width: "40px", height: "24px", borderRadius: "999px", background: ticketEnabled ? "#007D48" : "#CACACB", position: "relative", display: "inline-block", flexShrink: 0 }}><span style={{ position: "absolute", left: ticketEnabled ? "19px" : "3px", top: "3px", width: "18px", height: "18px", borderRadius: "50%", background: "#FFFFFF" }} /></span>
                        </button>
                        <div style={{ marginTop: "8px", fontSize: "12px", color: "#707072", lineHeight: 1.6 }}>
                          {ticketEnabled ? <>오늘 많이 산 손님·자주 오는 단골에게 응모권을 더 줘요(한 사람 최대 5장, 미입금 주문은 안 늘어요).{ticketPreview.total > 0 ? <><br /><b style={{ color: "#111111" }}>지금 명단 → {ticketPreview.rows.map((r) => `${r.tickets}장 ${r.count}명`).join(" · ")}</b>{loading ? " (계산 중…)" : ""}</> : null}</> : "꺼짐 — 모두 같은 확률이에요."}
                        </div>
                      </div>
                      {/* 당첨 고정 */}
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "14px", fontWeight: 700 }}>당첨 고정{isKWinnerTab ? ` · 최대 ${survivorCount}명` : ""}</span>
                          <input placeholder="닉네임 찾기" value={nickFilter} onChange={(e) => setNickFilter(e.target.value)} style={{ marginLeft: "auto", width: "140px", height: "36px", border: "1px solid #CACACB", borderRadius: "8px", padding: "0 8px", fontSize: "14px" }} />
                          {nickFilter ? <button type="button" onClick={() => setNickFilter("")} style={{ height: "36px", border: "1px solid #CACACB", borderRadius: "8px", background: "#FFFFFF", padding: "0 8px", fontSize: "13px" }}>지우기</button> : null}
                        </div>
                        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", maxHeight: "160px", overflowY: "auto" }}>
                          {finalParticipants.length === 0 ? (
                            <span style={{ fontSize: "13px", color: "#707072" }}>참가자를 먼저 골라 주세요.</span>
                          ) : pickList.length === 0 ? (
                            <span style={{ fontSize: "13px", color: "#707072" }}>「{nickFilter}」와 맞는 닉네임이 없어요.</span>
                          ) : (
                            pickList.map((p, i) => {
                              const on = isKWinnerTab ? fixedSurvivorNicknames.includes(p.nickname) : fixedWinnerNickname === p.nickname;
                              const myTickets = Math.max(1, Math.floor(Number(p.tickets ?? p.weight ?? 1)) || 1);
                              const ticketTail = ticketEnabled && totalTickets > 0 ? ` ×${myTickets}장 · ${Math.round((myTickets / totalTickets) * 1000) / 10}%` : "";
                              const toggleFixed = () => {
                                if (isKWinnerTab) {
                                  setFixedSurvivorNicknames((prev) =>
                                    prev.includes(p.nickname)
                                      ? prev.filter((n) => n !== p.nickname)
                                      : prev.length >= survivorCount
                                        ? prev
                                        : [...prev, p.nickname]
                                  );
                                } else {
                                  setFixedWinnerNickname(on ? "" : p.nickname);
                                }
                              };
                              // [2026-09-13] 같은 닉네임으로 «서로 다른 손님»이 주문하면 한 칸으로 합쳐진다. 표시만 해서 알려준다.
                              const mixed = Number(p.person_count || 0) >= 2;
                              return (
                                <span key={`fix-${p.nickname}-${i}`} className={`nick ${on ? "win" : ""}`} onClick={toggleFixed} title={mixed ? `⚠ 이 이름으로 주문한 손님이 ${p.person_count}명입니다(번호가 다름). 당첨되면 자동지급이 멈추고 수동지급 안내가 뜹니다.` : (ticketEnabled ? `결제완료 ${Number(p.paid_amount_sum || 0).toLocaleString("ko-KR")}원` : undefined)}>{on ? "고정 · " : ""}{p.nickname}{mixed ? <span style={{ color: "#f59e0b", fontSize: "12px", fontWeight: 700 }}> ⚠{p.person_count}명</span> : null}{ticketTail ? <span style={{ color: "var(--mut2)", fontSize: "12px" }}>{ticketTail}</span> : null}</span>
                              );
                            })
                          )}
                        </div>
                        <div style={{ fontSize: "12px", color: "#707072" }}>{isKWinnerTab
                            ? (fixedSurvivorNicknames.length > 0 ? `고정 ${fixedSurvivorNicknames.length}/${survivorCount}명 — ${fixedSurvivorNicknames.join(", ")}` : "아무도 고정 안 함 (전원 추첨)")
                            : (fixedWinnerNickname ? `고정: ${fixedWinnerNickname}` : "아무도 고정 안 함 (전원 추첨)")}</div>
                      </div>
                      {/* [2026-08-12] 효과음 사운드보드 — 서바이벌/달리기 탭에서만. 재생 전용(추첨·지급 무관) */}
                      {isKWinnerTab && <AdminLiveEventSoundboard kind={eventTab === "race" ? "race" : "survival"} />}
                      {/* 위젯주소 */}
                      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", color: "#707072", flexShrink: 0 }}>방송 위젯 주소</span>
                        <span style={{ flex: 1, minWidth: 0, fontSize: "12px", color: "#707072", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{widgetUrl || "준비중"}</span>
                        <button type="button" onClick={() => void copyText(widgetUrl)} disabled={!widgetUrl} style={{ height: "36px", border: "1px solid #CACACB", borderRadius: "8px", background: "#FFFFFF", padding: "0 12px", fontSize: "13px" }}>복사</button>
                      </div>
                    </div>
                  </details>

                  <div style={{ marginTop: "auto", background: "#F5F5F5", borderRadius: "12px", padding: "12px 16px", fontSize: "13px", color: "#39393B", lineHeight: 1.6 }}>
                    {todaySummary.count > 0 ? <>오늘 당첨 <b>{todaySummary.count}명</b>{todaySummary.points > 0 ? <> · 포인트 <b>{todaySummary.points.toLocaleString("ko-KR")}P</b></> : null}<br /><span style={{ color: "#707072" }}>{todaySummary.names}</span></> : <span style={{ color: "#707072" }}>오늘 당첨 기록 없음</span>}
                  </div>
                </fieldset>
              </div>
              </div>
              {/* [2026-11-29] 자동 지급이 멈춘 당첨자 — 회원 골라 직접 지급 */}
              <EventPendingRewards winners={winners} defaultAmount={Number(String(giftPointAmount || "").replace(/[^0-9]/g, "")) || 0} onChanged={loadEventsAndWinners} />
              {/* 이벤트 목록 */}
              <details ref={historyRef} style={{ background: "#FFFFFF", borderRadius: "16px", padding: "16px 20px" }}>
                <summary style={{ fontSize: "16px", fontWeight: 700, cursor: "pointer", minHeight: "32px" }}>지난 당첨 기록</summary>
              <div style={{ paddingTop: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
                  <span className="seclabel" style={{ margin: 0 }}>이벤트 목록 <span className="note">지난 기록</span></span>
                  {periodChips.map((chip) => (
                    <button type="button" key={chip.key} aria-pressed={listPeriod === chip.key} style={{ height: "36px", padding: "0 16px", borderRadius: "999px", border: listPeriod === chip.key ? "1px solid #111111" : "1px solid #CACACB", background: listPeriod === chip.key ? "#111111" : "#FFFFFF", color: listPeriod === chip.key ? "#FFFFFF" : "#39393B", fontSize: "13px", fontWeight: 600, cursor: "pointer" }} onClick={() => setListPeriod(chip.key)}>{chip.label}</button>
                  ))}
                  {listPeriod === "date" ? (
                    <input type="date" className="ipt" style={{ height: "36px" }} value={listDate} onChange={(e) => setListDate(e.target.value)} />
                  ) : null}
                  <span style={{ marginLeft: "auto", display: "flex", gap: "4px" }}>
                    <button className="btn" style={{ height: "36px", padding: "0 12px" }} onClick={() => void loadEventsAndWinners()}>새로고침</button>
                    <button className="btn" style={{ height: "36px", padding: "0 12px" }} onClick={() => void deleteAllTestRecords()}>테스트 기록 정리</button>
                  </span>
                </div>
                {filteredWinners.length === 0 ? (
                  <div className="note" style={{ textAlign: "center", padding: "20px 0" }}>이 기간엔 당첨 기록이 없어요. 위에서 「이번달」을 눌러 보세요.</div>
                ) : (
                  filteredWinners.map((w) => (
                    <div key={`winner-${w.id}`} className="row">
                      <span className="note" style={{ width: "120px", flexShrink: 0 }}>{dateTimeFull(w.winner_at)}</span>
                      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {w.is_test ? "테스트" : "운영"} · {(() => { const ev = events.find((e) => e.id === w.event_id); const token = ev?.overlay_token || ""; return token.startsWith("roulette") ? "룰렛" : token.startsWith("claw") ? "인형뽑기" : token.startsWith("survival") ? "서바이벌" : token.startsWith("race") ? "달리기" : "이벤트"; })()} · 당첨{" "}
                        {w.customer_ref && onOpenCustomer ? (
                          <button
                            type="button"
                            onClick={() => onOpenCustomer(w.customer_ref!)}
                            title="회원 상세 열기"
                            style={{ border: 0, padding: 0, background: "transparent", color: "var(--rose-deep)", fontWeight: 900, textDecoration: "underline", cursor: "pointer" }}
                          >
                            {formatEventWinnerLabel(w.nickname, w.customer_name)}
                          </button>
                        ) : (
                          <b title={w.identity_status === "ambiguous" ? "같은 닉네임의 회원이 여러 명이라 자동 연결하지 않았습니다." : undefined}>
                            {formatEventWinnerLabel(w.nickname, w.customer_name)}
                          </b>
                        )}{" "}· {w.winner_note || "이벤트 당첨"}
                      </span>
                      {w.custom_gift_name&&!w.is_test?<button type="button" className="btn" onClick={()=>{
                        setGiftWinners(previous=>previous.some(x=>x.winnerId===w.id)?previous:[...previous,{winnerId:w.id,isTest:false,customGiftName:w.custom_gift_name||null}]);
                        void customGifts.retry(w.id);
                      }}>{w.is_reward_done?'경품 등록 확인':'경품 등록·재시도'}</button>:<button type="button" className={`badge ${w.is_reward_done ? "b-ok" : "b-card"}`} style={{ cursor: "pointer", flexShrink: 0, border: "1px solid transparent" }} onClick={() => markRewardDone(w, !w.is_reward_done)} title={w.is_reward_done ? "누르면 지급대기로 되돌립니다(확인창)" : "누르면 지급완료로 표시합니다"}>{w.is_reward_done ? "✓ 지급완료" : "지급대기 → 완료로"}</button>}
                      {/* [2026-09-08 전수감사] 예전엔 <span> 텍스트라 자주 누르는 「지급완료」 배지 바로 옆에서 오클릭되기 쉬웠다.
                            → 버튼으로 바꾸고 사이를 띄운다. (확인창은 원래 있었다) */}
                        <button type="button" className="btn" style={{ flexShrink: 0, marginLeft: "8px", color: "var(--color-danger-tx)", borderColor: "var(--color-danger-tx)" }} onClick={() => void deleteWinnerRecord(w)}>삭제</button>
                    </div>
                  ))
                )}
              </div>
              </details>
              </>
              )}

            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
