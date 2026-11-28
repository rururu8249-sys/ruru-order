// lib/adminToast.ts
// 목적: 관리자 화면의 단순 alert를 브라우저 팝업 대신 화면 안 토스트로 표시
// 주의: UI 전용. 주문금액, 입금, 배송, 정산, 상태변경 로직 없음.

type AdminToastType = "info" | "success" | "warning" | "error";

// DESIGN-ADMIN: 흰 판·이모지 없음·색은 왼쪽 막대와 첫 글자 색으로만(2026-11-29)
const TYPE_STYLE: Record<AdminToastType, { bar: string; color: string }> = {
  info: { bar: "#111111", color: "#111111" },
  success: { bar: "#007D48", color: "#007D48" },
  warning: { bar: "#9E5A00", color: "#9E5A00" },
  error: { bar: "#D30005", color: "#D30005" },
};

// 개발자 오류 문장(영어·DB 오류)을 사장님이 알아보는 말로. 원래 뜻을 모르면 그대로 둔다.
const FRIENDLY: Array<[RegExp, string]> = [
  [/failed to fetch|networkerror|network request failed|load failed|fetch failed/i, "인터넷 연결이 끊겼어요. 잠시 뒤 다시 눌러 주세요."],
  [/timeout|timed out|aborted|abort/i, "응답이 늦어요. 잠시 뒤 다시 눌러 주세요."],
  [/duplicate key|unique constraint|already exists/i, "이미 있는 값이라 저장하지 못했어요."],
  [/jwt|unauthorized|\b401\b|not authenticated|invalid api key/i, "로그인이 풀렸어요. 새로고침 후 다시 로그인해 주세요."],
  [/permission denied|forbidden|\b403\b|row-level security/i, "권한이 없어 처리하지 못했어요."],
  [/violates foreign key/i, "연결된 다른 기록이 있어 처리하지 못했어요."],
  [/violates not-null|null value in column/i, "빠진 값이 있어 저장하지 못했어요."],
  [/\b5\d\d\b|internal server error|bad gateway|service unavailable/i, "서버가 잠시 바빠요. 잠시 뒤 다시 눌러 주세요."],
  [/unexpected token|json/i, "서버 응답을 읽지 못했어요. 새로고침 후 다시 해 주세요."],
];

function pickJsonMessage(line: string): string {
  // 서버가 {"error":"…"} 를 그대로 던진 경우 그 안의 글만 꺼낸다
  const at = line.indexOf("{");
  if (at < 0) return line;
  try {
    const obj = JSON.parse(line.slice(at));
    const msg = obj?.error ?? obj?.message ?? obj?.msg;
    if (typeof msg === "string" && msg.trim()) return (line.slice(0, at) + msg).trim();
  } catch {
    /* JSON 아님 — 그대로 */
  }
  return line;
}

function friendlyLine(line: string): string {
  for (const [re, msg] of FRIENDLY) if (re.test(line)) return msg;
  return line;
}

export function friendlyErrorText(text: string): string {
  // 한글이 섞인 줄(우리 서버가 만든 안내)은 그대로, 영어로만 된 부분만 바꾼다
  return text
    .split("\n")
    .map((raw) => {
      const line = pickJsonMessage(raw);
      if (!line.trim()) return line;
      if (!/[가-힣]/.test(line)) return friendlyLine(line);
      // 「입금확인 실패: Failed to fetch」 처럼 앞은 한글·뒤는 영어인 줄
      const m = line.match(/^(.*[가-힣][^:]*):\s*([^가-힣]+)$/);
      if (m) {
        const tail = friendlyLine(m[2].trim());
        return tail === m[2].trim() ? line : `${m[1]}\n${tail}`;
      }
      return line;
    })
    .join("\n");
}

function resolveType(message: string, type?: AdminToastType): AdminToastType {
  if (type) return type;

  if (
    message.includes("완료") ||
    message.includes("저장했습니다") ||
    message.includes("복사했습니다") ||
    message.includes("등록했습니다")
  ) {
    return "success";
  }

  if (
    message.includes("실패") ||
    message.includes("오류") ||
    message.includes("없습니다") ||
    message.includes("확인해주세요")
  ) {
    return "error";
  }

  if (
    message.includes("입력") ||
    message.includes("선택") ||
    message.includes("먼저")
  ) {
    return "warning";
  }

  return "info";
}

export function showAdminToast(message: unknown, type?: AdminToastType) {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const text = String(message ?? "").trim();

  if (!text) return;

  const toastType = resolveType(text, type);
  const style = TYPE_STYLE[toastType];
  const shown = friendlyErrorText(text);

  let container = document.getElementById("ruru-admin-toast-root");

  if (!container) {
    container = document.createElement("div");
    container.id = "ruru-admin-toast-root";
    container.style.position = "fixed";
    container.style.right = "16px";
    container.style.bottom = "calc(16px + env(safe-area-inset-bottom))";
    container.style.left = "auto";
    container.style.zIndex = "9999";
    container.style.display = "grid";
    container.style.gap = "8px";
    container.style.maxWidth = "min(420px, calc(100vw - 32px))";
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  toast.setAttribute("role", toastType === "error" ? "alert" : "status");
  toast.style.display = "flex";
  toast.style.alignItems = "flex-start";
  toast.style.gap = "12px";
  toast.style.border = "1px solid #E5E5E5";
  toast.style.borderLeft = `4px solid ${style.bar}`;
  toast.style.background = "#FFFFFF";
  toast.style.color = "#111111";
  toast.style.borderRadius = "12px";
  toast.style.padding = "12px 12px 12px 16px";
  toast.style.boxShadow = "0 8px 24px rgba(0,0,0,.08)";
  toast.style.fontSize = "14px";
  toast.style.fontWeight = "600";
  toast.style.lineHeight = "1.5";
  toast.style.whiteSpace = "pre-line";
  toast.style.wordBreak = "keep-all";

  const body = document.createElement("div");
  const lines = shown.split("\n");
  const head = document.createElement("div");
  head.textContent = lines[0];
  head.style.color = style.color;
  head.style.fontWeight = "700";
  body.appendChild(head);
  const rest = lines.slice(1).join("\n").trim();
  if (rest) {
    const sub = document.createElement("div");
    sub.textContent = rest;
    sub.style.color = "#39393B";
    sub.style.fontWeight = "500";
    sub.style.fontSize = "13px";
    sub.style.marginTop = "4px";
    body.appendChild(sub);
  }
  body.style.minWidth = "0";
  body.style.flex = "1";

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "닫기";
  close.setAttribute("aria-label", "알림 닫기");
  close.style.flexShrink = "0";
  close.style.border = "1px solid #CACACB";
  close.style.borderRadius = "8px";
  close.style.background = "#FFFFFF";
  close.style.color = "#111111";
  close.style.height = "32px";
  close.style.padding = "0 12px";
  close.style.fontSize = "12px";
  close.style.fontWeight = "600";
  close.style.cursor = "pointer";

  const removeToast = () => {
    toast.remove();
    if (container && container.childElementCount === 0) {
      container.remove();
    }
  };

  close.addEventListener("click", removeToast);

  toast.appendChild(body);
  toast.appendChild(close);
  container.appendChild(toast);

  window.setTimeout(removeToast, toastType === "error" ? 7000 : 3600);
}
