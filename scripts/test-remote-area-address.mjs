// 제주·도서산간 판정 검수(2026-12-08) — 실제 주문 주소에서 잘못 걸리던 육지 주소 + 진짜 섬 주소
import assert from "node:assert/strict";
import { isRemoteAreaAddress, isRemoteAreaZip } from "../lib/order/shippingAddress.ts";

const yes = [
  ["63309", "제주특별자치도 제주시 연동 1", ""],
  ["63535", "제주특별자치도 서귀포시 중앙로 1", ""],
  ["40240", "경북 울릉군 울릉읍 도동길 1", ""],
  ["23103", "인천 옹진군 백령면 백령로 783", ""],
  ["23105", "인천 옹진군 대청면 대청로244번길 166", ""],
  ["58808", "전남 신안군 증도면 지도증도로 1766", ""], // 우편번호 목록엔 없어도 «신안군»
  ["07654", "제주특별자치도 서귀포시 가가로 14", "1층"], // 우편번호가 틀려도 «제주특별자치도»
  ["", "제주 서귀포시 대정읍 1", ""],
  ["", "경북 울릉군 북면 1", ""],
  ["", "전남 여수시 삼산면 거문도리 1", ""],
];
const no = [
  ["34553", "대전 동구 홍도동 9-26", "다올주택406호"],
  ["24340", "강원 춘천시 백령로67번길 10-7 (효자동)", "2층"],
  ["12954", "경기 하남시 대청로116번길 30-1", "107-1003"],
  ["50991", "경남 김해시 대청로261번길 7 (삼문동)", "101동 305호"],
  ["01395", "서울 도봉구 도봉로135길 15-3 (쌍문동, 북한산)", "c동201호"],
  ["06035", "서울 강남구 가로수길 1", ""],
  ["", "대전 동구 홍도동 1", ""],
  ["", "경기 하남시 대청로 1", ""],
  ["", "", ""],
];
for (const [z, a, d] of yes) assert.equal(isRemoteAreaAddress(z, a, d), true, `도서산간이어야 함: ${z} ${a}`);
for (const [z, a, d] of no) assert.equal(isRemoteAreaAddress(z, a, d), false, `육지여야 함: ${z} ${a}`);
assert.equal(isRemoteAreaZip("63000"), true);
assert.equal(isRemoteAreaZip("63644"), true);
assert.equal(isRemoteAreaZip("63645"), false);
assert.equal(isRemoteAreaZip("1234"), null);
console.log(`✅ 제주·도서산간 판정 검수 통과 (${yes.length + no.length + 4}개)`);
