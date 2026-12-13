// [2026-12-13 사장님] 같은 상품·옵션 주문서 또 내기 → 제출 대신 주문내역에서 가리키기
import { matchSubmittedDuplicate } from "../lib/submittedDuplicate.ts";
import { readFile } from "node:fs/promises";
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, e, m) { if (JSON.stringify(a) !== JSON.stringify(e)) throw new Error(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(e)}`); }

const cart = [{ product_name: "뉴발란스9060", color: "브라운", size: "240" }];
// 무통장 미입금 → 찾음
eq(matchSubmittedDuplicate(cart, [{ order_group_id: "G1", product_name: "뉴발란스9060", color: "브라운", size: "240", payment_method: "무통장입금", order_manage_status: "주문확인전" }]),
  { groupId: "G1", payment: "무통장입금", paid: false, dupKeys: ["뉴발란스9060|브라운|240"] }, "무통장 미입금 중복");
// 카드 미결제
eq(matchSubmittedDuplicate(cart, [{ order_group_id: "G2", product_name: "뉴발란스9060", color: "브라운", size: "240", payment_method: "카드결제", admin_order_status_v2: "카드미결제" }]),
  { groupId: "G2", payment: "카드결제", paid: false, dupKeys: ["뉴발란스9060|브라운|240"] }, "카드 미결제 중복");
// 입금확인
eq(matchSubmittedDuplicate(cart, [{ order_group_id: "G3", product_name: "뉴발란스9060", color: "브라운", size: "240", payment_method: "무통장입금", admin_order_status_v2: "자동입금확인" }])?.paid, true, "입금확인 = paid");
// 취소된 주문서는 무시
eq(matchSubmittedDuplicate(cart, [{ order_group_id: "G4", product_name: "뉴발란스9060", color: "브라운", size: "240", order_manage_status: "주문취소" }]), null, "취소 무시");
// 옵션 다르면 아님 (사이즈)
eq(matchSubmittedDuplicate(cart, [{ order_group_id: "G5", product_name: "뉴발란스9060", color: "브라운", size: "245" }]), null, "사이즈 다름");
// 색상 다르면 아님
eq(matchSubmittedDuplicate(cart, [{ order_group_id: "G6", product_name: "뉴발란스9060", color: "그레이", size: "240" }]), null, "색상 다름");
// 같은 브랜드 product_id 만 같고 상품명 다르면 아님(product_id 단독 금지)
eq(matchSubmittedDuplicate([{ product_name: "PD-202", color: "블랙", size: "M" }], [{ order_group_id: "G7", product_id: 677, product_name: "PD-206", color: "블랙", size: "M" }]), null, "브랜드 id 같아도 상품 다르면 아님");
// 「없음」 = 빈칸 같게
eq(matchSubmittedDuplicate([{ product_name: "가방", color: "검정", size: "" }], [{ order_group_id: "G8", product_name: "가방", color: "검정", size: "없음" }])?.groupId, "G8", "없음=빈칸");
// 빈 장바구니
eq(matchSubmittedDuplicate([], [{ order_group_id: "G9", product_name: "가방" }]), null, "빈 장바구니");
// 최신순 첫 번째 살아있는 주문서
eq(matchSubmittedDuplicate(cart, [
  { order_group_id: "NEW", product_name: "뉴발란스9060", color: "브라운", size: "240", order_manage_status: "주문취소" },
  { order_group_id: "OLD", product_name: "뉴발란스9060", color: "브라운", size: "240" },
])?.groupId, "OLD", "취소 건너뛰고 살아있는 주문서");

assert(true,"");
// 주문 페이지 연결 확인(제출 버튼 → 확인 → 주문내역 열기, 「하나 더」만 건너뜀)
const page = await readFile(new URL("../app/order/page.tsx", import.meta.url), "utf8");
assert(page.includes("const dup = await findSubmittedDuplicate();"), "제출 전에 중복 확인");
assert(/if \(dup\) \{\s*setDupGuide\(dup\);\s*setOrderLookupFilter\("전체"\);\s*void loadOrderLookupOrders\(\);\s*return;/.test(page), "중복이면 제출 안 하고 주문내역 열기");
assert(page.includes("dupSkipRef.current = true;"), "하나 더 살게요만 건너뜀");
const sheet = await readFile(new URL("../components/customer/CustomerOrderLookupBottomSheet.tsx", import.meta.url), "utf8");
assert(sheet.includes("입금 계좌 확인하기"), "주문내역 입금 계좌 버튼 문구");
assert(sheet.includes("data-dup-target"), "가리킬 주문서 표시");
const spot = await readFile(new URL("../components/customer/DuplicateOrderSpotlight.tsx", import.meta.url), "utf8");
assert(spot.includes("이미 낸 주문서예요") && spot.includes("정말 하나 더 사요?"), "스포트라이트 문구");
console.log("submitted-duplicate OK");

// [10:40] 장바구니 일부만 겹칠 때 — 겹친 키만 돌려준다
{
  const m2 = matchSubmittedDuplicate;
  const r = m2(
    [{ product_name: "A", color: "블랙", size: "M" }, { product_name: "B", color: "없음", size: "" }],
    [{ order_group_id: "G1", product_name: "A", color: "블랙", size: "M", admin_order_status_v2: "자동입금확인" }],
  );
  if (!r || r.dupKeys.length !== 1 || r.dupKeys[0] !== "A|블랙|M") throw new Error("dupKeys 부분 겹침 실패 " + JSON.stringify(r));
  const r2 = m2(
    [{ product_name: "A", color: "블랙", size: "L" }],
    [{ order_group_id: "G1", product_name: "A", color: "블랙", size: "M", admin_order_status_v2: "자동입금확인" }],
  );
  if (r2) throw new Error("옵션 다르면 중복 아님 실패");
  console.log("OK 부분 겹침·옵션 다름");
}
{
  const page2 = await readFile(new URL("../app/order/page.tsx", import.meta.url), "utf8");
  const spot2 = await readFile(new URL("../components/customer/DuplicateOrderSpotlight.tsx", import.meta.url), "utf8");
  assert(page2.includes("onSubmitRest=") && page2.includes("dupResubmitRef.current = true"), "나머지만 주문 연결");
  assert(spot2.includes("이건 빼고 나머지") && spot2.includes("이미 낸 상품:"), "나머지만 주문 버튼 문구");
  console.log("OK 나머지만 주문 연결");
}
