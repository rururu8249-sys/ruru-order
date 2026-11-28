"use client";

// [2026-11-29] 브라우저 기본 확인창(window.confirm) 대신 쓰는 «사이트 안 확인창» 한 벌.
//   closeGuard 는 바로 답해야 해서(동기) — 입력 중이면 false 를 돌려 닫기를 막고 이 확인창을 띄운다.
//   손님이 확인창에서 「닫기」 를 누르면 그때 원래 닫기(run)를 부른다.
//   표시·닫기 전용 — 돈·주문 로직 없음.

import { useRef, useState, type ReactNode } from "react";
import CustomerDialog from "./CustomerDialog";

type Ask = {
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  run: () => void;
};

export function useCustomerConfirm() {
  const [state, setState] = useState<Ask | null>(null);
  const openRef = useRef(false);

  /** 확인창을 띄운다. closeGuard 안에서 쓰면 그대로 return ask(...) — 늘 false. */
  const ask = (next: Ask) => {
    if (!openRef.current) {
      openRef.current = true;
      setState(next);
    }
    return false;
  };

  const close = () => {
    openRef.current = false;
    setState(null);
  };

  const dialog = (
    <CustomerDialog
      open={Boolean(state)}
      onClose={close}
      title={state?.title ?? ""}
      cancelLabel={state?.cancelLabel ?? "취소"}
      primary={state ? {
        label: state.confirmLabel,
        danger: state.danger,
        onClick: () => {
          const run = state.run;
          close();
          run();
        },
      } : undefined}
    >
      {state?.body ? <p style={{ margin: "8px 0 0", fontSize: "14px", lineHeight: 1.5, color: "#555", wordBreak: "keep-all" }}>{state.body}</p> : null}
    </CustomerDialog>
  );

  return { ask, dialog, isOpen: () => openRef.current };
}
