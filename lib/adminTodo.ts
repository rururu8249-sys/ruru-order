// lib/adminTodo.ts
// [2026-12-10 메모·할 일 설계 2단계] «할 일» 한 목록 — 설계서: 작업기록/2026-12-10_메모_할일_통합검색_설계서.md §3-3
//   ① 진행 중 고객이슈의 «다음 단계»(사장님이 적지 않아도 자동) ② 「할 일이에요」로 적은 메모 ③ 예전 AI 메모장의 남은 할 일.
//   기준은 «고객이슈 상태»(이슈가 끝났으면 장부가 남아 있어도 안 뜸). 다음 단계 규칙은 lib/issueActions 그대로 씀.
//   순수 함수 — 읽은 행을 받아 줄을 만든다. 돈·주문·장부 쓰기 없음.
import { isCustomerIssueDeleted, isCustomerIssueResolved, isCustomerIssueTask } from "./customerIssueStatus";
import { ISSUE_STEP_LABEL, ISSUE_STEP_QUESTION, issueBodyField, issueNextStep, isRefundKindTask, issueVendorReturn, vendorReturnPending } from "./issueActions";
import { splitIssueBody } from "./issueBodyMeta";
import { pickPrimaryLedger, ledgerHasExchangePart } from "./refundLedger";

export type TodoAction =
  | "requested"   // 회수 신청함 — 장부 날짜·단계만
  | "received"    // 도착했어요 — 장부 날짜·단계만
  | "vendor"      // 업체 반납함 — 장부 날짜만(2026-12-10)
  | "cardRequested" // 카드취소 요청함 — 장부 날짜만(2026-12-10)
  | "cardDone"    // 카드취소 확인 — 장부 날짜만(2026-12-10)
  | "process"     // 고객이슈 처리 창 열기(환불 처리·처리 시작)
  | "pull"        // 출고 넘기기 창 열기(교환품 보내기)
  | "resolve"     // 해결완료(기존 규칙 — 확인창)
  | "open"        // 고객이슈 열기
  | "memo"        // 할 일 메모 체크
  | "ai";         // 예전 AI 메모장 할 일 체크

export type TodoGroup = "late" | "today" | "rest";

export type TodoItem = {
  key: string;
  source: "issue" | "memo" | "ai";
  id: string;
  kind: string;            // 교환 · 환불 · 기타 · 메모
  nickname: string;
  product: string;
  orderCode: string;
  createdAt: string;
  ageDays: number;
  group: TodoGroup;
  question: string;
  action: TodoAction;
  actionLabel: string;
  /** 처리 창·출고 넘기기 줄은 버튼 옆에 「해결완료」도 둔다(보낸 뒤 끝내기). */
  canResolve: boolean;
  ledgerId?: string;
  /** 해결완료·단계 버튼이 쓰는 이슈 원본(필요한 칸만). */
  task?: { id: string; body: string; task_type: string | null; raw_payload: Record<string, unknown> | null; status: string; resolved_at: string | null };
};

type Row = Record<string, unknown>;
const s = (v: unknown) => String(v ?? "").trim();

export const TODO_LATE_DAYS = 7;

/** 한국 날짜 YYYY-MM-DD. */
export function kstDate(iso: unknown, now?: number): string {
  const t = iso === undefined ? (now ?? Date.now()) : Date.parse(String(iso ?? "").includes("T") ? String(iso) : String(iso ?? "").replace(" ", "T"));
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 9 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** 한국 날짜 기준 «며칠째»(오늘 = 0). */
export function kstDayDiff(fromIso: unknown, now: number): number {
  const a = kstDate(fromIso), b = kstDate(undefined, now);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000));
}

function groupOf(ageDays: number, dueDate?: string, now?: number): TodoGroup {
  if (dueDate) {
    const today = kstDate(undefined, now);
    if (dueDate < today) return "late";
    if (dueDate === today) return "today";
    return "rest";
  }
  if (ageDays >= TODO_LATE_DAYS) return "late";
  if (ageDays === 0) return "today";
  return "rest";
}

function isExchangeTask(task: Row): boolean {
  const raw = task.raw_payload as Row | null;
  const extra = raw && Array.isArray(raw.issue_types) ? (raw.issue_types as unknown[]) : [];
  return [task.task_type, ...extra].some((v) => s(v).toLowerCase() === "exchange");
}

function nicknameOf(task: Row): string {
  const raw = (task.raw_payload as Row | null) || {};
  return s(task.customer_nickname) || s(raw.nickname) || s(raw.youtube_nickname) || s(raw.customer_nickname)
    || s(task.title).replace("[고객이슈]", "").split("-")[0].trim() || "손님";
}

function firstMemoLine(task: Row): string {
  return splitIssueBody(String(task.body ?? "")).memo.split("\n").map((l) => l.trim()).find(Boolean) || "";
}

/** 이슈 한 건 → 할 일 한 줄(진행 중·고객이슈만, 아니면 null). */
export function issueTodo(task: Row, ledgersForTask: Row[], now: number): TodoItem | null {
  if (!isCustomerIssueTask(task) || isCustomerIssueDeleted(task)) return null;
  // [12-16 사장님 「안 까먹게」] 해결완료한 건은 업체 반납이 남았을 때만 할 일에 남긴다
  const resolvedVendorOnly = isCustomerIssueResolved(task);
  const id = s(task.id);
  if (!id) return null;
  const orderCode = issueBodyField(task, "주문번호:");
  const product = issueBodyField(task, "대상상품:") || s(task.related_product);
  const createdAt = s(task.created_at);
  const ageDays = kstDayDiff(createdAt, now);
  const base = {
    key: `issue:${id}`, source: "issue" as const, id, nickname: nicknameOf(task), product, orderCode, createdAt, ageDays,
    group: groupOf(ageDays, undefined, now), canResolve: false,
    task: { id, body: String(task.body ?? ""), task_type: (task.task_type as string | null) ?? null, raw_payload: (task.raw_payload as Record<string, unknown> | null) ?? null, status: s(task.status), resolved_at: (task.resolved_at as string | null) ?? null },
  };

  if (!isRefundKindTask(task as { task_type?: string | null; raw_payload?: Record<string, unknown> | null })) {
    if (resolvedVendorOnly) return null;
    return { ...base, kind: "기타", question: firstMemoLine(task) || product || "내용 확인", action: "resolve", actionLabel: "해결완료" };
  }

  const exchange = isExchangeTask(task);
  const kind = exchange ? "교환" : "환불";
  const primary = pickPrimaryLedger(ledgersForTask);
  // [12-16] 업체 반납이 남았으면(해결완료·돈 보냄이어도) 그게 할 일 — 목록 버튼과 같은 규칙
  if (primary && (!s(primary.admin_task_id) || s(primary.admin_task_id) === id) && vendorReturnPending(task as never, primary)) {
    const vn = issueVendorReturn(task as never).name;
    return { ...base, kind, question: `${vn ? `${vn}에 ` : "업체에 "}반납했나요?`, action: "vendor", actionLabel: ISSUE_STEP_LABEL.vendor, ledgerId: s(primary.id) };
  }
  if (resolvedVendorOnly) return null;
  if (!primary) {
    return { ...base, kind, question: `${kind} 처리 시작 전이에요`, action: "process", actionLabel: "열기", canResolve: false };
  }
  if (s(primary.admin_task_id) && s(primary.admin_task_id) !== id) {
    return { ...base, kind, question: "같은 주문의 다른 이슈에서 처리 중", action: "open", actionLabel: "열기", ledgerId: s(primary.id) };
  }
  const stage = s(primary.stage);
  if (s(primary.done_at) || stage === "완료" || stage === "거절·취소" || s(primary.transferred_at)) {
    return { ...base, kind, question: "해결완료만 남음", action: "resolve", actionLabel: "해결완료", ledgerId: s(primary.id) };
  }
  const step = issueNextStep(task, primary, { representative: true });
  if (step) return { ...base, kind, question: ISSUE_STEP_QUESTION[step], action: step, actionLabel: ISSUE_STEP_LABEL[step], ledgerId: s(primary.id) };
  // 카드취소까지 확인했으면 남은 건 해결완료뿐
  if (s(primary.method) === "카드취소" && s(primary.card_cancel_done_on)) return { ...base, kind, question: "해결완료만 남음", action: "resolve", actionLabel: "해결완료", ledgerId: s(primary.id) };
  if (exchange) return { ...base, kind, question: "교환품 보냈나요?", action: "pull", actionLabel: "주문 옮기기", canResolve: true, ledgerId: s(primary.id) };
  // [2026-12-17] 환불 + 교환 같이 든 이슈 — 둘 다 남은 일
  if (ledgerHasExchangePart(primary)) return { ...base, kind, question: "돈 보내고, 교환품도 보냈나요?", action: "process", actionLabel: "환불 처리", canResolve: true, ledgerId: s(primary.id) };
  return { ...base, kind, question: "돈 보냈나요?", action: "process", actionLabel: "환불 처리", canResolve: true, ledgerId: s(primary.id) };
}

/** 할 일 메모(admin_memos is_todo·안 끝남). */
export function memoTodo(m: Row, now: number): TodoItem | null {
  if (m.is_todo !== true || s(m.done_at)) return null;
  const id = s(m.id);
  if (!id) return null;
  const createdAt = s(m.created_at);
  const ageDays = kstDayDiff(createdAt, now);
  return {
    key: `memo:${id}`, source: "memo", id, kind: "메모", nickname: s(m.nickname), product: "", orderCode: s(m.order_lookup_code),
    createdAt, ageDays, group: groupOf(ageDays, undefined, now), question: s(m.body), action: "memo", actionLabel: "끝냄", canResolve: false,
  };
}

/** 예전 AI 메모장의 남은 할 일(kind todo·status open) — 원본은 안 지우고 보여만 줌. */
export function aiTodo(m: Row, now: number): TodoItem | null {
  if (s(m.kind) !== "todo" || s(m.status) !== "open") return null;
  const id = s(m.id);
  if (!id) return null;
  const createdAt = s(m.created_at);
  const ageDays = kstDayDiff(createdAt, now);
  const due = /^\d{4}-\d{2}-\d{2}$/.test(s(m.due_date)) ? s(m.due_date) : "";
  return {
    key: `ai:${id}`, source: "ai", id, kind: "메모", nickname: s(m.who), product: s(m.product), orderCode: "",
    createdAt, ageDays, group: groupOf(ageDays, due || undefined, now), question: s(m.body), action: "ai", actionLabel: "끝냄", canResolve: false,
  };
}

const GROUP_ORDER: Record<TodoGroup, number> = { late: 0, today: 1, rest: 2 };

/** 전부 합쳐 «늦은 것 → 오늘 → 나머지», 묶음 안은 오래된 순. */
export function buildTodoItems(input: { tasks: Row[]; ledgers: Row[]; memos: Row[]; aiMemos: Row[]; now?: number }): TodoItem[] {
  const now = input.now ?? Date.now();
  // 장부는 «주문번호» 기준 묶음(고객이슈 탭 primaryByOrder 와 같음), 주문번호 없으면 이슈 id 로 연결된 것.
  const byOrder = new Map<string, Row[]>();
  const byTask = new Map<string, Row[]>();
  for (const l of input.ledgers) {
    const code = s(l.order_lookup_code);
    if (code) byOrder.set(code, [...(byOrder.get(code) || []), l]);
    const tid = s(l.admin_task_id);
    if (tid) byTask.set(tid, [...(byTask.get(tid) || []), l]);
  }
  const items: TodoItem[] = [];
  for (const t of input.tasks) {
    const code = issueBodyField(t, "주문번호:");
    const rows = code ? (byOrder.get(code) || []) : (byTask.get(s(t.id)) || []);
    const it = issueTodo(t, rows, now);
    if (it) items.push(it);
  }
  for (const m of input.memos) { const it = memoTodo(m, now); if (it) items.push(it); }
  for (const m of input.aiMemos) { const it = aiTodo(m, now); if (it) items.push(it); }
  return items.sort((a, b) => {
    if (GROUP_ORDER[a.group] !== GROUP_ORDER[b.group]) return GROUP_ORDER[a.group] - GROUP_ORDER[b.group];
    const ta = Date.parse(a.createdAt) || 0, tb = Date.parse(b.createdAt) || 0;
    return ta - tb;
  });
}

export function todoCounts(items: TodoItem[]): { total: number; late: number; today: number } {
  return { total: items.length, late: items.filter((i) => i.group === "late").length, today: items.filter((i) => i.group === "today").length };
}
