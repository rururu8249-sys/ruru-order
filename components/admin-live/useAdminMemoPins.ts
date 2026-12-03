"use client";

// [2026-12-03] 주문서 줄 「메모」 배지 — 지금 보이는 주문들의 손님 메모·주문 메모를 한 번에 읽는다.
//   읽기 전용. 실패하면 배지만 안 보인다(주문서는 그대로).
import { useCallback, useEffect, useMemo, useState } from "react";
import { customerMemoKey, memoBelongsToCustomer, memoBelongsToOrder, type AdminMemo } from "@/lib/adminMemo";
import { ADMIN_MEMOS_CHANGED, fetchAdminMemos } from "@/lib/adminMemoClient";

type PinOrder = { kakao_id?: string | null; phone?: string | null; groupId?: string | null; orderNo?: string | null };

export function useAdminMemoPins(orders: readonly PinOrder[]) {
  const sig = useMemo(() => {
    const keys = new Set<string>(), groups = new Set<string>(), codes = new Set<string>();
    for (const o of orders) {
      const k = customerMemoKey(o.kakao_id, o.phone);
      if (k) keys.add(k);
      if (o.groupId) groups.add(String(o.groupId));
      if (o.orderNo) codes.add(String(o.orderNo));
    }
    return JSON.stringify([[...keys].sort(), [...groups].sort(), [...codes].sort()]);
  }, [orders]);
  const [memos, setMemos] = useState<AdminMemo[]>([]);

  const load = useCallback(async () => {
    const [keys, groups, codes] = JSON.parse(sig) as string[][];
    if (!keys.length && !groups.length && !codes.length) { setMemos([]); return; }
    try { setMemos(await fetchAdminMemos({ keys, groups, codes })); } catch { /* 배지만 생략 */ }
  }, [sig]);

  useEffect(() => {
    void load();
    const on = () => void load();
    window.addEventListener(ADMIN_MEMOS_CHANGED, on);
    return () => window.removeEventListener(ADMIN_MEMOS_CHANGED, on);
  }, [load]);

  return useCallback((o: PinOrder) => memos.filter((m) => memoBelongsToCustomer(m, o.kakao_id, o.phone) || memoBelongsToOrder(m, o.groupId, o.orderNo)), [memos]);
}
