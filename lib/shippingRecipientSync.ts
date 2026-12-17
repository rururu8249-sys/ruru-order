// lib/shippingRecipientSync.ts
// [2026-12-18 사장님 「회원 이름·번호를 바꿨는데 기본 배송지 이름·연락처는 그대로」]
//   customers.shipping_addresses(배송지 목록) 의 «받는 분 이름·연락처» 만 다루는 순수 함수.
//   손님 주문서의 「받는 분」은 기본 배송지의 이름·연락처에서 채워진다(app/order/page.tsx).
//   그래서 회원 이름·번호만 바꾸면 다음 주문 송장에 옛 이름·옛 번호가 찍힌다.
// ⚠️ 판단만 한다. DB 를 쓰지 않는다. 주소·우편번호·기본 여부는 건드리지 않는다.

type Entry = Record<string, unknown>;

const text = (v: unknown) => String(v ?? "").trim();
const digits = (v: unknown) => String(v ?? "").replace(/[^0-9]/g, "");

/** 배송지 연락처 저장 모양(휴대폰은 010-0000-0000, 그 밖은 숫자만) */
export function shippingPhoneFormat(raw: unknown): string {
  const d = digits(raw);
  if (/^01\d{9}$/.test(d)) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  return d;
}

/**
 * 회원 이름·번호가 바뀔 때 배송지의 받는 분도 따라가게 한다.
 *   이름: 배송지 이름이 «옛 회원 이름과 같거나 비어 있을 때만» 새 이름으로.
 *   번호: 배송지 연락처가 «옛 회원 번호와 같을 때만» 새 번호로.
 *   (선물처럼 받는 사람이 다른 배송지는 안 건드린다)
 */
export function followShippingRecipient(
  list: unknown,
  change: { oldName?: unknown; newName?: unknown; oldPhone?: unknown; newPhone?: unknown },
): { list: Entry[]; changed: number } {
  const arr: Entry[] = Array.isArray(list) ? list.map((e) => ({ ...(e as Entry) })) : [];
  const oldName = text(change.oldName);
  const newName = text(change.newName);
  const oldPhone = digits(change.oldPhone);
  const newPhone = digits(change.newPhone);
  let changed = 0;
  for (const e of arr) {
    let hit = false;
    if (newName && newName !== text(e.name) && (text(e.name) === "" || (oldName && text(e.name) === oldName))) {
      e.name = newName;
      hit = true;
    }
    if (newPhone && oldPhone && digits(e.phone) === oldPhone && newPhone !== oldPhone) {
      e.phone = shippingPhoneFormat(newPhone);
      hit = true;
    }
    if (hit) changed += 1;
  }
  return { list: arr, changed };
}

/** 관리자가 기본 배송지의 받는 분 이름·연락처를 직접 적었을 때. 빈 값은 «안 바꿈». 배송지가 없으면 안 만든다. */
export function setDefaultShippingRecipient(
  list: unknown,
  next: { name?: unknown; phone?: unknown },
): { list: Entry[]; changed: boolean } {
  const arr: Entry[] = Array.isArray(list) ? list.map((e) => ({ ...(e as Entry) })) : [];
  if (arr.length === 0) return { list: arr, changed: false };
  let idx = arr.findIndex((e) => e?.isDefault === true);
  if (idx < 0) idx = 0;
  const name = text(next.name);
  const phone = digits(next.phone);
  let changed = false;
  if (name && name !== text(arr[idx].name)) { arr[idx].name = name; changed = true; }
  if (phone && phone !== digits(arr[idx].phone)) { arr[idx].phone = shippingPhoneFormat(phone); changed = true; }
  return { list: arr, changed };
}
