// lib/issueOpenRequest.ts
// [2026-12-10 할 일 목록] 다른 화면(할 일 창)에서 «이 고객이슈를 고객이슈 탭에서 열어 줘»를 부탁하는 작은 다리.
//   고객이슈 탭(AdminLiveCustomerIssueRail)이 아직 안 그려졌을 수 있어 부탁을 잠깐 들고 있다가, 탭이 뜨면 가져간다.
//   화면 메모리만(저장 안 함). 20초 지나면 버림.
export type IssueOpenRequest = {
  taskId: string;
  action: "process" | "pull" | "open";
  orderCode?: string;
  nickname?: string;
  at: number;
};

export const ISSUE_OPEN_EVENT = "ruru-issue-open-request";
let pending: IssueOpenRequest | null = null;

export function requestIssueOpen(req: Omit<IssueOpenRequest, "at">) {
  pending = { ...req, at: Date.now() };
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ISSUE_OPEN_EVENT));
}

/** 부탁을 «보기만»(지우지 않음). 탭이 한 번 그려졌다 다시 그려져도 부탁이 안 사라지게. */
export function peekIssueOpenRequest(): IssueOpenRequest | null {
  if (!pending || Date.now() - pending.at > 20000) { pending = null; return null; }
  return pending;
}

/** 처리한 부탁만 지움(그 사이 새 부탁이 왔으면 그대로 둠). */
export function clearIssueOpenRequest(at: number) {
  if (pending && pending.at === at) pending = null;
}
