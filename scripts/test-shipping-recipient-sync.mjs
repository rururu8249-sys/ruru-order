// [2026-12-18] 회원 이름·번호를 바꿀 때 기본 배송지의 받는 분이 따라가는 규칙
import assert from "node:assert";
import { followShippingRecipient, setDefaultShippingRecipient, shippingPhoneFormat } from "../lib/shippingRecipientSync.ts";

const base = [
  { name: "김수현", phone: "010-3929-6959", address: "부산 연제구", detailAddress: "105동401호", zipcode: "47608", isDefault: true },
  { name: "친정엄마", phone: "010-1111-2222", address: "서울", detailAddress: "1호", zipcode: "01234" },
];
// 이름 변경: 옛 이름과 같던 배송지만 따라감
let r = followShippingRecipient(base, { oldName: "김수현", newName: "주형임" });
assert.equal(r.list[0].name, "주형임"); assert.equal(r.list[1].name, "친정엄마"); assert.equal(r.changed, 1);
assert.equal(base[0].name, "김수현", "원본은 안 바뀜");
assert.equal(r.list[0].address, "부산 연제구"); assert.equal(r.list[0].isDefault, true);
// 번호 변경: 옛 번호와 같던 배송지만
r = followShippingRecipient(base, { oldPhone: "01039296959", newPhone: "01024390409" });
assert.equal(r.list[0].phone, "010-2439-0409"); assert.equal(r.list[1].phone, "010-1111-2222");
// 옛 값과 다르면 안 건드림(이미 회원 이름만 바뀐 뒤)
r = followShippingRecipient(base, { oldName: "주형임", newName: "주형임2" });
assert.equal(r.changed, 0);
// 빈 이름 배송지는 채움
r = followShippingRecipient([{ name: "", phone: "" }], { oldName: "가", newName: "나" });
assert.equal(r.list[0].name, "나");
// 배송지 없음
assert.deepEqual(followShippingRecipient(null, { oldName: "a", newName: "b" }), { list: [], changed: 0 });
// 직접 적기: 기본 배송지만, 빈 값은 안 바꿈
let s = setDefaultShippingRecipient(base, { name: "주형임", phone: "01024390409" });
assert.equal(s.changed, true); assert.equal(s.list[0].name, "주형임"); assert.equal(s.list[0].phone, "010-2439-0409");
assert.equal(s.list[1].name, "친정엄마"); assert.equal(s.list[0].zipcode, "47608");
s = setDefaultShippingRecipient(base, { name: "", phone: "" });
assert.equal(s.changed, false); assert.equal(s.list[0].name, "김수현");
s = setDefaultShippingRecipient(base, { name: "김수현", phone: "010-3929-6959" });
assert.equal(s.changed, false, "같은 값이면 변경 아님");
// 기본 표시가 없으면 첫 줄
s = setDefaultShippingRecipient([{ name: "a", phone: "1" }, { name: "b" }], { name: "c" });
assert.equal(s.list[0].name, "c"); assert.equal(s.list[1].name, "b");
assert.equal(setDefaultShippingRecipient([], { name: "c" }).changed, false);
assert.equal(shippingPhoneFormat("0212345678"), "0212345678");
console.log("shipping-recipient-sync ok");
