// [2026-12-08] 취소한 주문서 뒤에 들어온 입금 찾기 — 순수 함수(표시용 후보만, 돈 판정 아님).
export type LooseDeposit = { id: number; name: string; amount: number; at: string };
export type CanceledGroup = { groupId: string; orderNo: string; nickname: string; name: string; createdAt: string; amount: number };
export type CanceledDepositAlert = { deposit: LooseDeposit; candidates: Array<CanceledGroup & { why: "금액" | "이름" | "금액·이름" }> };

const norm = (s: string) => String(s || "").replace(/[\s_\-.()·]/g, "").toLowerCase();

export function nameLooksSame(depositName: string, nickname: string, name: string): boolean {
  const d = norm(depositName);
  if (d.length < 2) return false;
  for (const x of [norm(nickname), norm(name)]) {
    if (x.length < 2) continue;
    if (d === x || d.includes(x) || x.includes(d)) return true;
  }
  return false;
}

// [2026-12-13 사장님 「금액과 닉네임이 비슷할 때만」·「1~2일 안 취소 기준」]
//   후보 = 금액 같고 + 입금자명이 닉네임·이름과 비슷한 취소 주문서(입금 전 2일 안 주문)만.
//   같은 손님의 «살아 있는 미입금 주문서»가 같은 금액으로 있으면 그쪽 입금이라 알림 안 띄움.
export function findCanceledOrderCandidates(
  deposits: LooseDeposit[],
  groups: CanceledGroup[],
  windowDays = 2,
  openGroups: CanceledGroup[] = [],
): CanceledDepositAlert[] {
  const out: CanceledDepositAlert[] = [];
  for (const dep of deposits) {
    const at = Date.parse(dep.at);
    if (!Number.isFinite(at) || dep.amount <= 1) continue; // 1원 인증 입금 제외
    const hasOpen = openGroups.some((g) => g.amount > 0 && g.amount === dep.amount && nameLooksSame(dep.name, g.nickname, g.name));
    if (hasOpen) continue;
    const cands: CanceledDepositAlert["candidates"] = [];
    for (const g of groups) {
      const ca = Date.parse(g.createdAt);
      if (!Number.isFinite(ca) || ca > at || at - ca > windowDays * 86400000) continue;
      const byAmount = g.amount > 0 && g.amount === dep.amount;
      const byName = nameLooksSame(dep.name, g.nickname, g.name);
      if (!byAmount || !byName) continue;
      cands.push({ ...g, why: "금액·이름" });
    }
    if (cands.length === 0) continue;
    cands.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    out.push({ deposit: dep, candidates: cands.slice(0, 3) });
  }
  return out;
}
