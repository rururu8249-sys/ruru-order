"use client";
import DiscountDisplayEditor from './DiscountDisplayEditor';
import {resolveProductDiscount,renameDiscountDetail,type DiscountDisplay,type DiscountSetting} from '@/lib/productDiscount';

import { ChangeEvent, type CSSProperties, DragEvent, type MouseEvent as ReactMouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { adminCatalogWrite } from "@/lib/adminCatalogWrite";
import { showAdminToast } from "@/lib/adminToast";
// [2026-09-22] 상품별 주문 안내 문구 — 문구 원문·모드는 lib 한 곳에서만 정한다(설정 화면과 같은 파일)
import {
  PRODUCT_NOTICE_MAX_LEN,
  effectiveProductNoticeMode,
  parseProductNoticeProductMode,
  type ProductNoticeProductMode,
} from "@/lib/productOrderNotice";
import { showAdminConfirm } from "@/lib/adminConfirm";
import { resolveProductImageUrl } from "./productImageUrl";
import { compressProductImage, isHeicLikeImage } from "./compressProductImage";
import ProductImageNoticeToggle from "./ProductImageNoticeToggle";
import WidgetBlurModal from "./WidgetBlurModal";
import { noticeBatchLabel } from "./productImageNoticeClient";
import {
  addDetailRow as addDetailRowState,
  removeDetailRow as removeDetailRowState,
  renameDetail as renameDetailState,
  setDetailAxis as setDetailAxisState,
  type BrandDetailState,
} from "@/lib/brandDetailTableOps";
import { brandWordmarkThumbnail, normalizeBrandKorean, productAutoThumbUrl, productNameThumbnail } from "@/lib/brandWordmarkThumbnail";
import { detailCode } from "@/lib/productDetailModel";
import { splitOptionText } from "@/lib/optionSplit";
import { linkedSourceInfo, resolveDetailInfo, normalizeDetailChips, type DetailInfo } from '@/lib/productDetailInfo';
import BrandDetailInfoEditor from './BrandDetailInfoEditor';
import ColorSwatchEditor from './ColorSwatchEditor';
import {readProductColorSwatches, retainColorSwatches, type ColorSwatchMap} from '@/lib/productColorSwatches';
import { readAdminUiPreview } from "@/lib/adminUiSwitch";
import { detectOptionRenames, mergeOptionRenames } from "@/lib/optionRenames";

type ProductRow = Record<string, unknown>;

type QuickProductFastFormProps = {
  activeBroadcastId: string | number | null;
  initialProduct?: ProductRow | null;
  initialDetailName?: string;
  onClose?: () => void;
};

type VariantStockRow = {
  key: string;
  color: string;   // 저장 키 (3단이면 "세부상품 / 색상"으로 합쳐진 값)
  size: string;
  stock: number;
  manual_soldout?: boolean;
  limit_qty?: number | null; // [2026-11-14] 재고관리 꺼진 상품의 옵션별 판매 가능 수량(비우면 무제한)
  detail: string;  // 표시용 — 1번 축(세부상품) 값
  colorOnly: string; // 표시용 — 2번 축(색상) 값
};

type BrandDetailOptionConfig = {
  colors: string[];
  sizes: string[];
  variants: Array<{ color: string; size: string }>;
};

type BrandDetailEditDraft = {
  swatches?: ColorSwatchMap;
  discount: DiscountSetting;
  info: DetailInfo;
  originalName: string;
  name: string;
  category: string;
  plus: string;
  hidden: boolean;
  photos: string[];
  variants: Array<{ color: string; size: string }>;
  colorsText: string;   // [2026-09-03] 본문 옵션과 같은 쉼표 입력 — 조합은 적용 시 자동 생성
  sizesText: string;
};

// [2026-08-11 사장님 지침] 라벨 드롭다운(맛/용량/브랜드) 제거 — 실제로 쓸 일이 없고 방송 중 고를 게 하나 더 늘 뿐.
//   관리자 화면은 "세부상품" 고정 표기, 손님 화면 제목은 "종류 선택"으로 통일(기존 조합형 상품과 동일 문구).
const DETAIL_LABEL_FIXED = "종류";
// 옵션 값 구분자 — 3단일 때 "세부상품 / 색상"을 stock_variants.color 한 칸에 합쳐 넣는다.
//   (재고 키가 (color,size) 2칸뿐이라 DB·재고차감 RPC를 안 건드리고 3단을 지원하기 위한 방식)
const AXIS_JOIN = " / ";

type ImagePickerProps = {
  label: string;
  value: string[];
  maxFiles: number;
  uploadKind: "cover" | "detail";
  mode: "cover" | "detail" | "strip";
  onChange: (nextValue: string[]) => void;
  triggerRef?: { current: (() => void) | null };
  /** [2026-10-21 a2-2b] 새 배치(v2) 전용 — 머리줄(제목·N/10)·아래 안내 글 생략(폼 섹션이 대신 보여줌) */
  compact?: boolean;
};

const COLOR_PRESETS = ["없음", "블랙", "화이트", "베이지", "그린", "네이비", "그레이"];
const SIZE_PRESETS = ["없음", "FREE", "XS-XXL", "90-115", "신발 220-290"];

function onlyNumber(value: string) {
  return String(value || "").replace(/[^0-9]/g, "");
}

function moneyNumber(value: string) {
  return Number(onlyNumber(value) || 0);
}

function formatNumberWithComma(value: string | number) {
  const digits = onlyNumber(String(value || ""));

  if (!digits) return "";

  return Number(digits).toLocaleString("ko-KR");
}

function normalizeTextareaText(value: string) {
  return String(value || "")
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t");
}

// [2026-09-08] 쉼표(와 줄바꿈)만 구분. 「XS/S」는 한 묶음 사이즈의 «이름»이다.
//   규칙은 lib/optionSplit.ts 한 곳에서만 정한다(예전엔 8곳에 따로 적혀 서로 달라질 수 있었다).
function splitOptions(value: string) {
  return splitOptionText(value);
}

function unique(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function normalizeBrandRecordKeys<T>(source: Record<string, T> | null | undefined) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return {} as Record<string, T>;
  return Object.fromEntries(Object.entries(source).map(([key, value]) => [normalizeBrandKorean(key), value]));
}

function normalizePresetOptions(preset: string) {
  if (preset === "XS-XXL") return ["XS", "S", "M", "L", "XL", "XXL"];
  if (preset === "90-115") return ["90", "95", "100", "105", "110", "115"];

  if (preset === "신발 220-290") {
    return Array.from({ length: 15 }, (_, index) => String(220 + index * 5));
  }

  return [preset];
}

function pickString(row: ProductRow | null | undefined, keys: string[], fallback = "") {
  if (!row) return fallback;

  for (const key of keys) {
    const value = row[key];

    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }

  return fallback;
}

function pickNumber(row: ProductRow | null | undefined, keys: string[], fallback = 0) {
  if (!row) return fallback;

  for (const key of keys) {
    const value = row[key];

    if (typeof value === "number" && Number.isFinite(value)) return value;

    if (typeof value === "string") {
      const parsed = Number(value.replace(/[^0-9.-]/g, ""));
      if (Number.isFinite(parsed)) return parsed;
    }
  }

  return fallback;
}

function pickBoolean(row: ProductRow | null | undefined, keys: string[], fallback = false) {
  if (!row) return fallback;

  for (const key of keys) {
    const value = row[key];

    if (typeof value === "boolean") return value;

    if (typeof value === "string") {
      const normalized = value.toLowerCase().trim();

      if (["true", "1", "yes", "y", "on", "visible", "판매중", "노출"].includes(normalized)) return true;
      if (["false", "0", "no", "n", "off", "hidden", "숨김"].includes(normalized)) return false;
    }
  }

  return fallback;
}

function pickArray(row: ProductRow | null | undefined, keys: string[]) {
  if (!row) return [];

  for (const key of keys) {
    const value = row[key];

    if (Array.isArray(value)) {
      return value.map((item) => String(item || "").trim()).filter(Boolean);
    }

    if (typeof value === "string" && value.trim()) {
      return splitOptionText(value);
    }
  }

  return [];
}

function pickImageArray(row: ProductRow | null | undefined, keys: string[]) {
  if (!row) return [];

  for (const key of keys) {
    const value = row[key];

    if (Array.isArray(value)) {
      return value.map((item) => String(item || "").trim()).filter(Boolean);
    }

    if (typeof value === "string" && value.trim()) {
      const trimmed = value.trim();

      if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
        try {
          const parsed = JSON.parse(trimmed);

          if (Array.isArray(parsed)) {
            return parsed.map((item) => String(item || "").trim()).filter(Boolean);
          }
        } catch {
          return [trimmed];
        }
      }

      return [trimmed];
    }
  }

  return [];
}

type ParsedProductNote = Record<string, unknown> & {
      // 고객 주문서 상단 카테고리 버튼에 이 상품의 카테고리를 노출할지 여부.
      // false여도 상품 자체는 '전체' 목록에서 정상 노출된다.
      customer_category_visible?: boolean;
      stock_mode?: "total" | "option";
      stock_variants?: Array<{ color?: string; size?: string; stock?: number; manual_soldout?: boolean; limit_qty?: number | null; limit_qty_at?: string | null }>;
      stock_management_enabled?: boolean;
      registered_order_enabled?: boolean;
      name_suggestion_enabled?: boolean;
      // 일반 등록상품에서 손님이 주문 시 세부상품명을 한 줄 직접 입력하는 모드.
      // 기존 combo/brand_group 상품은 orders.product_name이 재고 식별자라 이 플래그를 사용하지 않는다.
      customer_detail_input_enabled?: boolean;
      suggestion_keywords?: string[];
      purchase_limit_enabled?: boolean;
      purchase_limit_qty?: number;
      // [2026-09-22] 이 상품만의 주문 안내 문구. 없으면 «기본값 따름»(설정 → 주문서 표시)
      order_notice_mode?: string;
      order_notice_custom?: string;
      // [조합형 옵션 · 2026-07-22] 세부상품(종류) 모드 — 세부상품명은 stock_variants의 color 자리에 저장(재고 RPC 무변경 재사용)
      combo_mode?: boolean;
      option_label?: string;
      option_pricing?: Record<string, number>; // { 세부상품명: 추가금(원, 0 이상) }
      discount_display?: DiscountDisplay;
      combo_hidden?: string[]; // 등록만 하고 고객 노출 막은 세부상품명(가격 미정 등)
      // [2026-08-10 옵션 통합] 축 정의 — 고객 화면이 몇 단으로 보여줄지 판단하는 원천
      option_axes?: Array<{ key: "detail" | "color" | "size"; label: string; values: string[] }>;
      combo_detail_values?: string[]; // 1번 축(세부상품) 노출 값 — 3단일 때 color_options는 색상이 차지하므로 별도 보관
      // [2026-08-11] 세부상품별 대표사진 { 세부상품명: 이미지URL } — 스마트스토어/쿠팡의 옵션별 이미지와 같은 개념
      detail_photos?: Record<string, string>;
      // 엑셀 브랜드 대표상품은 세부상품 하나에 사진이 여러 장일 수 있다.
      detail_photo_sets?: Record<string, string[]>;
      brand_group?: {
        enabled?: boolean;
        brand_ko?: string;
        brand_en?: string;
        detail_categories?: Record<string, string>;
        detail_options?: Record<string, BrandDetailOptionConfig>;
        detail_info?: Record<string, DetailInfo>;
      };
      // [무료나눔 · 2026-07-22] true면 0원 상품(선물). 가격 비움(손님 직접입력)과 구분되는 명시 플래그
      free_product?: boolean;
      // [a2-3 2026-10-21] 원가(창고 입금가·1개 단가). 정산 「상품 원가(자동)」용. 비우면 키 없음. 브랜드 묶음 옛 세부상품은 cost_by_detail{세부상품명: 원가}
      cost_price?: number;
      cost_by_detail?: Record<string, number>;
      // 한눈에 정보 — 표시 전용. 입력 내용을 자르지 않고 긴 문구는 줄바꿈한다.
      spec_chips?: string[];
      // [2026-11-29 사장님] 공개예정 — 손님 카드 사진 가운데 「공개예정」·담기 막기·0원이면 가격 숨김. 끄면 키 생략.
      coming_soon?: boolean;
      // [2026-08-29] 사이즈 실측표 — SQL로만 넣는 표시 전용 데이터. 폼은 만지지 않고 저장 시 그대로 보존만 한다.
      size_charts?: Record<string, unknown>;
};

// 쉼표/줄바꿈 구분, 빈 항목과 중복만 제거. 입력한 내용을 잘라내지 않는다.
export function normalizeSpecChips(text: string): string[] {
  return normalizeDetailChips(String(text ?? "").split(/[,\n]/));
}

function parseProductNote(row: ProductRow | null | undefined): ParsedProductNote | null {
  if (!row) return null;
  const raw = row.product_note ?? row.note ?? row.memo;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as ParsedProductNote;
  if (typeof raw !== "string" || !raw.trim()) return null;

  try {
    return JSON.parse(raw) as ParsedProductNote;
  } catch {
    return null;
  }
}

// [2026-08-10 옵션 통합] 1~3축 조합 생성.
//   저장 키는 기존과 동일하게 (color, size) 2칸 — 세부상품이 있으면 color 칸에 "세부상품 / 색상"으로 합친다.
//   · 세부상품만        → color="A-1",        size=""      (= 기존 조합형과 100% 동일)
//   · 색상만            → color="블랙",       size=""      (= 기존과 100% 동일)
//   · 색상+사이즈       → color="블랙",       size="M"     (= 기존과 100% 동일)
//   · 세부+색상+사이즈  → color="A-1 / 블랙", size="M"     (신규)
// [2026-08-11 재고 보존] 옵션 글자를 살짝 고쳐도(예: 225(US55) → 225(US5.5)) 재고가 0으로 리셋되지 않게
//   마침표·공백·대소문자를 무시한 "느슨한 키"로 한 번 더 찾는다. 정확히 일치하는 키가 항상 우선이라 오배정 위험 없음.
function looseVariantKey(key: string) {
  return String(key || "").replace(/[.\s]/g, "").toLowerCase();
}

function buildVariantRows(details: string[], colors: string[], sizes: string[], previous: VariantStockRow[]) {
  const safeDetails = details.length ? details : [""];
  const safeColors = colors.length ? colors : [""];
  const safeSizes = sizes.length ? sizes : [""];
  const previousMap = new Map(previous.map((row) => [row.key, row.stock]));
  // 느슨한 키 → 재고. 같은 느슨한 키가 여러 개면 첫 번째만(모호하면 안 쓰도록 중복은 무시)
  const looseMap = new Map<string, number | null>();
  // [2026-08-12 재고 보존 ③] 느슨일치로 가져온 게 "이전 어느 행"이었는지도 기억한다(중복이면 null).
  const looseOwner = new Map<string, string | null>();
  for (const row of previous) {
    const lk = looseVariantKey(row.key);
    if (looseMap.has(lk)) { looseMap.set(lk, null); looseOwner.set(lk, null); } // 중복 → 모호하므로 폴백 포기
    else { looseMap.set(lk, row.stock); looseOwner.set(lk, row.key); }
  }
  // [2026-08-12 재고 보존 ③] 이미 소비한 이전 행 / 아직 못 찾은 새 행 추적
  const usedPrevKeys = new Set<string>();
  const matchedFlags: boolean[] = [];
  const rows: VariantStockRow[] = [];

  for (const detail of safeDetails) {
    for (const colorOnly of safeColors) {
      for (const size of safeSizes) {
        const color = [detail, colorOnly].filter(Boolean).join(AXIS_JOIN);
        const key = `${color || "__EMPTY_COLOR__"}__${size || "__EMPTY_SIZE__"}`;
        const exact = previousMap.get(key);
        const loose = exact === undefined ? looseMap.get(looseVariantKey(key)) : undefined;
        // [2026-08-12 재고 보존 ②] 색상/사이즈를 "🚫 사용 안 함"(값 "없음")으로 바꾸면 축이 하나 늘어나
        //   열쇠가 "A / 없음__없음" 이 되어, 저장돼 있던 "A____EMPTY_SIZE__" 과 안 맞아 재고가 전부 0으로
        //   리셋되던 문제(향수·화장품 같은 조합형 상품에서 발생). 어제 넣은 느슨한 키는 마침표·공백·대소문자만
        //   무시해서 축 개수가 달라지는 이 경우를 못 잡았다.
        //   → "없음"을 빈 값으로 본 열쇠로 한 번 더 찾는다. 정확일치·느슨일치가 항상 우선이라 기존 동작 무변경.
        const noneAsEmpty = (v: string) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
        const altColor = [noneAsEmpty(detail), noneAsEmpty(colorOnly)].filter(Boolean).join(AXIS_JOIN);
        const altKey = `${altColor || "__EMPTY_COLOR__"}__${noneAsEmpty(size) || "__EMPTY_SIZE__"}`;
        const alt = exact === undefined && (loose === undefined || loose === null) && altKey !== key
          ? previousMap.get(altKey)
          : undefined;
        const resolved = exact ?? loose ?? alt;
        // [2026-08-12 재고 보존 ③] 어떤 이전 행을 써버렸는지 기록 — 자리 승계에서 중복 사용 방지
        if (exact !== undefined) usedPrevKeys.add(key);
        else if (loose !== undefined && loose !== null) {
          const owner = looseOwner.get(looseVariantKey(key));
          if (owner) usedPrevKeys.add(owner);
        } else if (alt !== undefined) usedPrevKeys.add(altKey);
        const ownerKey = exact !== undefined ? key : loose !== undefined && loose !== null ? looseOwner.get(looseVariantKey(key)) : alt !== undefined ? altKey : undefined;
        const manual_soldout = previous.find(row => row.key === ownerKey)?.manual_soldout === true;
        const limit_qty = previous.find(row => row.key === ownerKey)?.limit_qty ?? null;
        rows.push({ key, color, size, stock: resolved ?? 0, manual_soldout, limit_qty, detail, colorOnly });
        matchedFlags.push(resolved !== undefined && resolved !== null);
      }
    }
  }

  // ── [2026-08-12 재고 보존 ③] 4순위: 자리 승계 ────────────────────────
  //   옵션 "글자"만 고친 경우(차지블베이지 → 차지블베이 → …)를 살린다.
  //   못 찾은 새 행 수 == 아직 안 쓰인 이전 행 수 일 때만, 순서대로 1:1 로 재고를 옮긴다.
  //   (이 조건은 곧 "조합 개수가 그대로"라는 뜻 — 옵션을 추가/삭제하면 승계하지 않는다.)
  const unmatchedIdx: number[] = [];
  for (let i = 0; i < rows.length; i += 1) if (!matchedFlags[i]) unmatchedIdx.push(i);
  if (unmatchedIdx.length > 0) {
    const leftovers = previous.filter((row) => !usedPrevKeys.has(row.key));
    if (leftovers.length === unmatchedIdx.length) {
      unmatchedIdx.forEach((rowIdx, k) => {
        const carried = Number(leftovers[k]?.stock ?? 0);
        rows[rowIdx] = { ...rows[rowIdx], manual_soldout: leftovers[k]?.manual_soldout === true, limit_qty: leftovers[k]?.limit_qty ?? null };
        if (Number.isFinite(carried) && carried > 0) rows[rowIdx] = { ...rows[rowIdx], stock: carried };
      });
    }
  }

  return rows;
}

function getMissingColumn(errorMessage: string) {
  const patterns = [
    /Could not find the '([^']+)' column/i,
    /column "([^"]+)" does not exist/i,
    /Could not find column '([^']+)'/i,
  ];

  for (const pattern of patterns) {
    const match = errorMessage.match(pattern);

    if (match?.[1]) return match[1];
  }

  return "";
}

async function insertProductSchemaSafe(payload: Record<string, unknown>) {
  const requiredColumns = new Set(["product_name"]);
  const workingPayload = { ...payload };
  const removedColumns: string[] = [];

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { data, error } = await adminCatalogWrite({
      table: "products",
      op: "insert",
      values: workingPayload,
      select: "id",
      single: true,
    });

    if (!error) {
      return { data, removedColumns };
    }

    const missingColumn = getMissingColumn(error.message || "");

    if (!missingColumn || !(missingColumn in workingPayload)) {
      throw error;
    }

    if (requiredColumns.has(missingColumn)) {
      throw new Error(
        `products.${missingColumn} 컬럼이 없어서 상품명을 저장할 수 없습니다. Supabase products 스키마 확인이 필요합니다.`,
      );
    }

    delete workingPayload[missingColumn];
    removedColumns.push(missingColumn);
  }

  throw new Error("products 저장 재시도 횟수를 초과했습니다.");
}

async function updateProductSchemaSafe(productId: string, payload: Record<string, unknown>, expectedVersion: string) {
  if (!/^[a-f0-9]{32}$/.test(expectedVersion)) throw new Error('최신 상품 상태가 없습니다. 편집창을 다시 열어주세요.');
  const requiredColumns = new Set(["product_name"]);
  const workingPayload = { ...payload };
  const removedColumns: string[] = [];

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { data, error } = await adminCatalogWrite({
      table: "products",
      op: "update",
      values: workingPayload,
      filters: [{ type: "eq", col: "id", val: productId }],
      select: "id",
      single: true,
      expectedVersion,
    });

    if (!error) {
      return { data, removedColumns };
    }

    const missingColumn = getMissingColumn(error.message || "");

    if (!missingColumn || !(missingColumn in workingPayload)) {
      throw error;
    }

    if (requiredColumns.has(missingColumn)) {
      throw new Error(
        `products.${missingColumn} 컬럼이 없어서 상품명을 저장할 수 없습니다. Supabase products 스키마 확인이 필요합니다.`,
      );
    }

    delete workingPayload[missingColumn];
    removedColumns.push(missingColumn);
  }

  throw new Error("products 수정 재시도 횟수를 초과했습니다.");
}

function ImagePicker({
  label,
  value,
  maxFiles,
  uploadKind,
  mode,
  onChange,
  triggerRef,
  compact = false,
}: ImagePickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  // 외부(폼의 '⬆ 사진 직접 올림' 버튼)에서 파일 선택을 열 수 있도록 트리거 노출
  useEffect(() => {
    if (!triggerRef) return;
    triggerRef.current = () => inputRef.current?.click();
    return () => {
      triggerRef.current = null;
    };
  }, [triggerRef]);
  const [uploading, setUploading] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const c = () => setIsMobile(typeof window !== "undefined" && window.innerWidth <= 640);
    c(); window.addEventListener("resize", c);
    return () => window.removeEventListener("resize", c);
  }, []);

  const uploadFiles = async (files: FileList | File[]) => {
    const safeFiles = Array.from(files).filter((file) => file.type.startsWith("image/") || isHeicLikeImage(file));

    if (safeFiles.length === 0) {
      showAdminToast("이미지 파일만 등록할 수 있습니다.", "error");
      return;
    }

    setUploading(true);

    try {
      const uploaded: string[] = [];

      for (const file of safeFiles.slice(0, maxFiles)) {
        const optimizedFile = await compressProductImage(file, uploadKind);
        const formData = new FormData();
        formData.append("file", optimizedFile);
        formData.append("kind", uploadKind);

        const response = await fetch("/api/admin-live/product-images/upload", {
          method: "POST",
          body: formData,
        });

        const payload = await response.json().catch(() => null);

        if (!response.ok || payload?.ok === false) {
          throw new Error(payload?.message || "이미지 업로드 실패");
        }

        const imageValue = String(payload?.url || payload?.publicUrl || payload?.path || "");

        if (imageValue) uploaded.push(imageValue);
      }

      const nextValue = unique([...value, ...uploaded]).slice(0, maxFiles);
      onChange(nextValue);
      // [2026-09-24 2차] 이 묶음에 안내문구가 들어갔는지 바로 알려준다(합성이라 나중에 못 뺀다).
      if (uploaded.length > 0) {
        showAdminToast(`사진 ${uploaded.length}장 올렸어요${await noticeBatchLabel()}`, "success");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "이미지 업로드 실패";
      showAdminToast("이미지 업로드 실패\n\n" + message, "error");
    } finally {
      setUploading(false);
    }
  };

  // [2026-11-29 사장님] 캡처(⌘⇧5 → 클립보드)한 사진을 폼 아무 데서나 ⌘V 로 넣기 — 대표 사진 줄(strip)만.
  //   세부상품 표가 먼저 받아 쓰면(preventDefault) 여기선 안 받는다.
  // [2026-11-29 사장님] 「위젯 가리기」 체크 → 다음에 넣는 사진은 흐릴 자리를 맞춘 뒤 올림, 올리면 체크 저절로 풀림.
  const [blurOn, setBlurOn] = useState(false);
  const [blurPending, setBlurPending] = useState<File[] | null>(null);
  // [2026-11-29 사장님] 올린 사진 누르면 크게 보기(← → 넘기기·Esc/바깥 닫기)
  const [zoomAt, setZoomAt] = useState<number | null>(null);
  useEffect(() => {
    if (zoomAt === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomAt(null);
      else if (e.key === "ArrowRight") setZoomAt((i) => (i === null || value.length === 0 ? i : (i + 1) % value.length));
      else if (e.key === "ArrowLeft") setZoomAt((i) => (i === null || value.length === 0 ? i : (i - 1 + value.length) % value.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomAt, value.length]);
  const takeFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (mode === "strip" && blurOn) {
      const imgs = list.filter((file) => file.type.startsWith("image/") && !isHeicLikeImage(file));
      if (imgs.length > 0) { setBlurPending(imgs.slice(0, maxFiles)); return; }
    }
    void uploadFiles(list);
  };
  const uploadFilesRef = useRef(takeFiles);
  uploadFilesRef.current = takeFiles;
  useEffect(() => {
    if (mode !== "strip") return;
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const files = Array.from(event.clipboardData?.files || []).filter((f) => String(f.type || "").startsWith("image/"));
      if (files.length === 0) return;
      event.preventDefault();
      void uploadFilesRef.current(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [mode]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      takeFiles(event.target.files);
    }

    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();

    if (event.dataTransfer.files) {
      takeFiles(event.dataTransfer.files);
    }
  };

  const removeImage = (index: number) => {
    onChange(value.filter((_, removeIndex) => removeIndex !== index));
  };

  const coverImage = value[0] || "";

  if (mode === "cover") {
    return (
      <div className="min-w-0">
        {label ? (
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[12px] font-black text-ink">{label}</span>
            <span className="text-[12px] font-black text-ink-mute">{value.length}/{maxFiles}</span>
          </div>
        ) : null}

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* 목업 .photo-box : 120×120 정사각형 */}
        <div style={{ position: "relative", width: "120px", height: "120px" }}>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
            style={{ width: "120px", height: "120px", border: coverImage ? "1px solid var(--color-line)" : "1.5px dashed var(--color-line)", borderRadius: "8px", background: "var(--color-surface-2)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px", cursor: "pointer", overflow: "hidden", color: "var(--color-ink-mute)", fontSize: "12px", textAlign: "center", padding: 0 }}
          >
            {coverImage ? (
              <img src={resolveProductImageUrl(coverImage)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <>
                <span style={{ lineHeight: 1.3 }}>{uploading ? "업로드 중..." : <>클릭 또는<br />드래그</>}</span>
              </>
            )}
          </button>

          {coverImage ? (
            <button
              type="button"
              onClick={() => onChange([])}
              style={{ position: "absolute", right: "6px", top: "6px", borderRadius: "9999px", background: "rgba(0,0,0,0.55)", color: "#fff", fontSize: "12px", fontWeight: 700, padding: "2px 8px", border: "none", cursor: "pointer" }}
            >
              삭제
            </button>
          ) : null}
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", marginTop: "6px", fontSize: "12px", fontWeight: 700, color: "var(--color-rose-deep)", background: "var(--color-rose-soft)", border: "1px solid var(--color-rose-line)", borderRadius: "8px", padding: "6px 8px", cursor: "pointer" }}>
          촬영하기
          <input type="file" accept="image/*" capture="environment" hidden onChange={handleFileChange} />
        </label>
      </div>
    );
  }

  // [2026-09-03 재설계 1단계] 한 줄 사진(최대 10장) — 첫 장이 대표, 다른 장의 ☆을 누르면 대표로.
  //   저장 형식은 그대로: 폼 쪽에서 첫 장 → image_url, 나머지 → detail_image_urls 로 분리한다.
  if (mode === "strip") {
    return (
      <div className="min-w-0">
        {compact ? null : (
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[12px] font-black text-ink">{label || "사진"}</span>
            <span className="text-[12px] font-black text-ink-mute">{value.length}/{maxFiles}</span>
          </div>
        )}
        <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFileChange} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {value.map((image, index) => (
            <div key={`${image}-${index}`} style={{ position: "relative", width: "74px", height: "74px", flexShrink: 0 }}>
              <img src={resolveProductImageUrl(image)} alt="" title="누르면 크게 보기" onClick={() => setZoomAt(index)} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "8px", border: index === 0 ? "2px solid var(--color-rose-deep)" : "1px solid var(--color-line)", boxSizing: "border-box", cursor: "zoom-in" }} />
              {index === 0 ? (
                <span style={{ position: "absolute", top: "4px", left: "4px", background: "var(--color-rose-deep)", color: "#fff", fontSize: "11px", fontWeight: 900, borderRadius: "9999px", padding: "2px 6px", pointerEvents: "none" }}>★ 대표</span>
              ) : (
                <button type="button" title="이 사진을 대표로" onClick={() => onChange([value[index], ...value.filter((_, i) => i !== index)])} style={{ position: "absolute", top: "3px", left: "3px", background: "rgba(255,255,255,0.92)", color: "var(--color-rose-deep)", fontSize: "12px", fontWeight: 900, borderRadius: "9999px", padding: "1px 6px", border: "1px solid var(--color-rose-line)", cursor: "pointer" }}>☆</button>
              )}
              <button type="button" onClick={() => removeImage(index)} style={{ position: "absolute", top: "3px", right: "3px", width: "16px", height: "16px", background: "rgba(0,0,0,0.55)", color: "#fff", borderRadius: "50%", fontSize: "12px", display: "flex", alignItems: "center", justifyContent: "center", border: "none", cursor: "pointer", padding: 0 }}>×</button>
            </div>
          ))}
          {value.length < maxFiles ? (
            <button type="button" onClick={() => inputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={handleDrop} style={{ width: "74px", height: "74px", borderRadius: "8px", border: "2px dashed var(--color-rose-line)", background: "var(--color-rose-soft)", color: "var(--color-rose-deep)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2px", fontSize: "12px", fontWeight: 800, cursor: "pointer", flexShrink: 0 }}>
              <span style={{ fontSize: "20px", lineHeight: 1 }}>＋</span>
              <span>{uploading ? "업로드 중" : "추가"}</span>
            </button>
          ) : null}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "6px", flexWrap: "wrap" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "12px", fontWeight: 700, color: "var(--color-rose-deep)", background: "var(--color-rose-soft)", border: "1px solid var(--color-rose-line)", borderRadius: "8px", padding: "6px 8px", cursor: "pointer" }}>
            촬영하기
            <input type="file" accept="image/*" capture="environment" hidden onChange={handleFileChange} />
          </label>
          <label title="체크한 뒤 넣는 사진은 위젯 자리를 흐리게 해서 올려요 · 올리면 체크가 풀려요" style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 700, color: blurOn ? "#111" : "var(--color-ink-mute)", border: blurOn ? "2px solid #111" : "1px solid var(--color-line)", borderRadius: "8px", padding: blurOn ? "5px 8px" : "6px 9px", cursor: "pointer", background: "#fff" }}>
            <input type="checkbox" checked={blurOn} onChange={(e) => setBlurOn(e.target.checked)} style={{ width: "14px", height: "14px", accentColor: "#111" }} />
            위젯 가리기
          </label>
          {compact ? null : <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>첫 장이 대표 사진 · 다른 사진의 ☆을 누르면 대표가 바뀝니다</span>}
        </div>
        {zoomAt !== null && value[zoomAt] && typeof document !== "undefined" ? createPortal(
          <div onClick={() => setZoomAt(null)} style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(0,0,0,0.85)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "16px", gap: "12px" }}>
            <img src={resolveProductImageUrl(value[zoomAt])} alt="" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "100%", maxHeight: "80vh", objectFit: "contain", borderRadius: "8px", background: "#fff" }} />
            <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: "12px", color: "#fff", fontSize: "14px", fontWeight: 600 }}>
              {value.length > 1 ? <button type="button" aria-label="이전 사진" onClick={() => setZoomAt((zoomAt - 1 + value.length) % value.length)} style={{ width: "44px", height: "44px", borderRadius: "50%", border: "none", background: "rgba(255,255,255,0.2)", color: "#fff", fontSize: "20px", cursor: "pointer" }}>‹</button> : null}
              <span>{zoomAt + 1} / {value.length}{zoomAt === 0 ? " · 대표" : ""}</span>
              {value.length > 1 ? <button type="button" aria-label="다음 사진" onClick={() => setZoomAt((zoomAt + 1) % value.length)} style={{ width: "44px", height: "44px", borderRadius: "50%", border: "none", background: "rgba(255,255,255,0.2)", color: "#fff", fontSize: "20px", cursor: "pointer" }}>›</button> : null}
              <button type="button" onClick={() => setZoomAt(null)} style={{ height: "40px", padding: "0 16px", borderRadius: "8px", border: "none", background: "#fff", color: "#111", fontSize: "14px", fontWeight: 700, cursor: "pointer" }}>닫기</button>
            </div>
          </div>,
          document.body,
        ) : null}
        {blurPending && typeof document !== "undefined" ? createPortal(
          <WidgetBlurModal
            files={blurPending}
            onCancel={() => setBlurPending(null)}
            onConfirm={(blurred) => { setBlurPending(null); setBlurOn(false); void uploadFiles(blurred); }}
          />,
          document.body,
        ) : null}
      </div>
    );
  }

  return (
    <div className="min-w-0">
      {label ? (
        <div style={{ fontSize: "12px", fontWeight: 500, color: "var(--color-ink-mute)", marginBottom: "6px" }}>{label}</div>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleFileChange}
      />

      {/* 목업 .detail-photos : 5칸 그리드 */}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${isMobile ? 3 : 5}, 1fr)`, gap: "6px" }}>
        {Array.from({ length: maxFiles }, (_, index) => {
          const image = value[index] || "";
          const isAddSlot = index === value.length;
          return (
            <div key={`${image || "empty"}-${index}`} style={{ position: "relative", aspectRatio: "1" }}>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={handleDrop}
                style={{ width: "100%", height: "100%", borderRadius: "8px", border: image ? "1px solid var(--color-line)" : "1px dashed var(--color-line)", background: "var(--color-surface-2)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2px", fontSize: "12px", color: "var(--color-ink-mute)", cursor: "pointer", overflow: "hidden", padding: 0 }}
              >
                {image ? (
                  <img src={resolveProductImageUrl(image)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "8px" }} />
                ) : isAddSlot ? (
                  <>
                    <span style={{ fontSize: "20px" }}>＋</span>
                    <span>{uploading ? "업로드" : "추가"}</span>
                  </>
                ) : (
                  <span style={{ opacity: 0.5 }}>사진 없음</span>
                )}
              </button>

              {image ? (
                <div
                  onClick={() => removeImage(index)}
                  style={{ position: "absolute", top: "3px", right: "3px", width: "16px", height: "16px", background: "rgba(0,0,0,0.5)", color: "#fff", borderRadius: "50%", fontSize: "11px", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
                >
                  ×
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", marginTop: "6px", fontSize: "12px", fontWeight: 700, color: "var(--color-rose-deep)", background: "var(--color-rose-soft)", border: "1px solid var(--color-rose-line)", borderRadius: "8px", padding: "6px 8px", cursor: "pointer" }}>
        촬영하기
        <input type="file" accept="image/*" capture="environment" hidden onChange={handleFileChange} />
      </label>
      <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", textAlign: "right", marginTop: "4px" }}>{value.length} / {maxFiles}</div>
    </div>
  );
}

// [2026-11-26] 판매 가능 수량 줄 찾는 열쇠(불러온 값 ↔ 저장할 값). «없음»=빈칸, 한글 브랜드 이름 맞춤.
const limitKeyOf = (color: unknown, size: unknown) => {
  const nm = (v: unknown) => { const t = normalizeBrandKorean(String(v ?? "").trim()); return t === "없음" ? "" : t; };
  return `${nm(color)}|${nm(size)}`;
};

export default function QuickProductFastForm({
  activeBroadcastId,
  initialProduct = null,
  initialDetailName = "",
  onClose,
}: QuickProductFastFormProps) {
  const [category, setCategory] = useState("");
  const [customerCategoryVisible, setCustomerCategoryVisible] = useState(true);
  const [badgeTypes, setBadgeTypes] = useState<string[]>([]);
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const c = () => setIsMobile(typeof window !== "undefined" && window.innerWidth <= 640);
    c(); window.addEventListener("resize", c);
    return () => window.removeEventListener("resize", c);
  }, []);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryText, setNewCategoryText] = useState("");
  const [productName, setProductName] = useState("");
  const [priceText, setPriceText] = useState("");
  // [a2-3] 원가(창고 입금가) — product_note.cost_price 에만 저장(컬럼 없음). 정산 표시 전용.
  const [costText, setCostText] = useState("");
  // [2026-08-10 0단계] 기본 ON — 방송 상품은 거의 전부 재고관리가 필요한데 기본이 꺼져 있어
  //   재고를 입력하고도 무제한으로 저장되는 사고가 있었다(8/10 오버셀과 같은 경로).
  // [2026-09-03 사장님 지시] 새 상품 기본값 OFF — 기존 상품은 로드 시 저장된 값을 그대로 복원(보호)
  const [stockManagementEnabled, setStockManagementEnabled] = useState(false);
  const [shippingType, setShippingType] = useState("normal");
  // [2026-09-03 사장님 요청] 손님 직접입력 칸의 제목(예: 상품숫자) — 비우면 기존대로 "색상". note.custom_input_label 로 저장.
  const [customInputLabel, setCustomInputLabel] = useState("");
  const [customInputEnabled, setCustomInputEnabled] = useState(false);
  const effectiveCustomInputLabel = customInputEnabled ? customInputLabel.trim() || "상품번호 · 옵션(색상·사이즈)" : "";
  // [2026-09-03 사장님 요청] 색상별 사진(선택) — 색상 옵션마다 작은 사진 1장.
  //   note.color_photos 새 키로만 저장(ADD only) — 기존 저장 형식·다른 키는 무변경.
  const [colorPhotos, setColorPhotos] = useState<Record<string, string>>({});
  const [colorSwatches, setColorSwatches] = useState<ColorSwatchMap>({});
  const [detailColorSwatches, setDetailColorSwatches] = useState<Record<string, ColorSwatchMap>>({});
  const [colorPhotoUploading, setColorPhotoUploading] = useState("");
  const colorPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const colorPhotoTargetRef = useRef("");
  const [isVisible, setIsVisible] = useState(true);
  const [isPinned, setIsPinned] = useState(false);
  const [registeredOrderEnabled, setRegisteredOrderEnabled] = useState(true);
  const [nameSuggestionEnabled, setNameSuggestionEnabled] = useState(true);
  const [customerDetailInputEnabled, setCustomerDetailInputEnabled] = useState(false);
  // 개인당 구매제한(카톡 계정=전화번호 기준 누적, OFF할 때까지 방송 무관 계속 적용). 재고와 별개.
  const [purchaseLimitEnabled, setPurchaseLimitEnabled] = useState(false);
  const [purchaseLimitText, setPurchaseLimitText] = useState("1");
  const [suggestionKeywordsText, setSuggestionKeywordsText] = useState("");
  const [specChipsText, setSpecChipsText] = useState(""); // [2026-09-20] 한눈에 정보 칩 (쉼표 구분)
  const [comingSoon, setComingSoon] = useState(false); // [2026-11-29] 공개예정
  const [linkedInfoMode, setLinkedInfoMode] = useState<DetailInfo['mode']>('custom');
  const linkedBrandParent = initialProduct?.__linked_brand_parent as ProductRow | undefined;
  // [2026-09-22 사장님] 「특정상품에 개별로」 — 이 상품만의 주문 안내 문구.
  //   기본은 «기본값 따름» → 상품을 100개 올려도 매번 고를 필요가 없다. 다른 상품만 골라서 바꾼다.
  const [orderNoticeMode, setOrderNoticeMode] = useState<ProductNoticeProductMode>("live_only"); // [51] 새 상품 기본 = 방송 접수 후 구매
  const [orderNoticeCustom, setOrderNoticeCustom] = useState("");

  const [coverImages, setCoverImages] = useState<string[]>([]);
  const [detailImages, setDetailImages] = useState<string[]>([]);

  const [colorText, setColorText] = useState("");
  const [sizeText, setSizeText] = useState("");

  const [stockMode, setStockMode] = useState<"total" | "option">("total");
  const [totalStockText, setTotalStockText] = useState("0");
  const [variantRows, setVariantRows] = useState<VariantStockRow[]>([]);

  // [2026-08-10 옵션 통합] 탭 제거 — 옵션 슬롯 3개(세부상품/색상/사이즈) 중 값을 넣은 것만 축으로 사용.
  //   세부상품만 = 기존 "조합형"과 저장 결과 동일 / 색상+사이즈 = 기존과 동일 / 셋 다 = 신규 3단
  const [detailText, setDetailText] = useState("");
  const [detailLabel, setDetailLabel] = useState(DETAIL_LABEL_FIXED);
  const [detailPlus, setDetailPlus] = useState<Record<string, string>>({}); // 세부상품명 → 추가금(문자)
  const [detailHidden, setDetailHidden] = useState<string[]>([]);           // 고객에게 숨길 세부상품명
  // [2026-08-11] 세부상품별 대표사진 — 손님이 종류를 고를 때 사진으로 구분할 수 있게(업계 표준: 옵션별 이미지)
  const [detailPhotos, setDetailPhotos] = useState<Record<string, string>>({});
  const [detailPreviewImage, setDetailPreviewImage] = useState("");
  const [brandGroupDetailPhotoSets, setBrandGroupDetailPhotoSets] = useState<Record<string, string[]>>({});
  const [brandGroupDetailCategories, setBrandGroupDetailCategories] = useState<Record<string, string>>({});
  const [brandGroupDetailOptions, setBrandGroupDetailOptions] = useState<Record<string, BrandDetailOptionConfig>>({});
  const [brandGroupDetailInfo, setBrandGroupDetailInfo] = useState<Record<string, DetailInfo>>({});
  const [discountDisplay,setDiscountDisplay]=useState<DiscountDisplay>({enabled:false,original_price:0,details:{}});
  const [brandDetailSection, setBrandDetailSection] = useState<'basic'|'options'|'info'>('basic');
  const [brandDetailEditDraft, setBrandDetailEditDraft] = useState<BrandDetailEditDraft | null>(null);
  const [brandDetailSearch, setBrandDetailSearch] = useState("");
  const [brandDetailCategoryFilter, setBrandDetailCategoryFilter] = useState("전체");
  const [detailPhotoUploading, setDetailPhotoUploading] = useState("");
  // [2026-08-29 사장님 요청] 세부상품 사진을 모달 안 열고 카드에 바로 끌어다 놓기 / 붙여넣기
  // [2026-08-29] 저장 안 하고 닫으면 입력이 통째로 날아가던 문제 — 값이 바뀌었으면 확인하고 닫는다.
  const [formTouched, setFormTouched] = useState(false);
  // [2026-08-29 사장님 요청] 등록하면서 손님 화면이 어떻게 보이는지 바로 확인
  // [2026-09-20] 미리보기는 «확인용»이라 기본 접힘 — 펼쳐진 채로 시작해 화면을 크게 먹었다(실측).
  const [previewOpen, setPreviewOpen] = useState(false);
  const [photoHoverTarget, setPhotoHoverTarget] = useState("");  // 붙여넣기(Ctrl+V) 대상 카드
  const bulkDetailPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const bulkDetailPhotoTargetRef = useRef("");
  const [brandDetailPhotoUploading, setBrandDetailPhotoUploading] = useState(false);
  const brandDetailPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const detailPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const detailPhotoTargetRef = useRef("");

  // [무료나눔 · 2026-07-22] 0원 상품 플래그 — note.free_product (가격 비움=직접입력과 구분)
  const [freeProductEnabled, setFreeProductEnabled] = useState(false);

  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [sizePresetOpen, setSizePresetOpen] = useState(false);
  const [colorPresetOpen, setColorPresetOpen] = useState(false);
  const colorPresetRef = useRef<HTMLDivElement>(null);
  const sizePresetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: globalThis.MouseEvent) => {
      if (colorPresetRef.current && !colorPresetRef.current.contains(e.target as Node)) setColorPresetOpen(false);
      if (sizePresetRef.current && !sizePresetRef.current.contains(e.target as Node)) setSizePresetOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);
  const [nameError, setNameError] = useState(false);
  // [2026-08-11] 방송 중 속도 — 거의 안 건드리는 카테고리·뱃지가 옵션/재고를 화면 밖으로 밀어내던 문제.
  //   기본 접힘 → 사진·이름·가격 다음에 바로 옵션·재고가 오게 한다. (값은 전부 기본값이 있어 안 펴도 등록 가능)
  const coverUploadRef = useRef<(() => void) | null>(null);

  // 팝업 드래그(헤더 잡고 이동)
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const onHeaderMouseDown = (e: ReactMouseEvent) => {
    if ((e.target as HTMLElement)?.closest("button")) return; // ✕ 버튼 등은 드래그 제외
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startY: e.clientY, baseX: dragOffset.x, baseY: dragOffset.y };
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setDragOffset({
        x: dragRef.current.baseX + (ev.clientX - dragRef.current.startX),
        y: dragRef.current.baseY + (ev.clientY - dragRef.current.startY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const editingProductId = pickString(initialProduct, ["id", "product_id", "uuid"], "");
  const isEditMode = Boolean(editingProductId);
  const initialProductNote = useMemo(() => parseProductNote(initialProduct), [initialProduct]);
  const isBrandGroupEdit = initialProductNote?.brand_group?.enabled === true;
  // [2026-08-29 사장님 요청] "무슨 상품이든 등록할 수 있어야 한다"
  //   예전에는 브랜드 묶음 상품(버버리·몽클레어처럼 세부상품 여러 개)을 엑셀로만 만들 수 있었다.
  //   → 폼에서도 새로 만들 수 있게 스위치를 둔다. 저장 형태는 엑셀로 만든 것과 완전히 같다.
  // [2026-08-29 개선 A] 세부상품 "실제 판매가"를 직접 입력 — 추가금은 시스템이 역산한다.
  //   치는 도중(예: "1" → "12" → "129000")에 값이 튀지 않도록 입력 중인 글자를 따로 들고 있는다.
  const [salePriceDraft, setSalePriceDraft] = useState<Record<string, string>>({});
  const [nameDraft, setNameDraft] = useState<Record<string, string>>({});
  const [bulkRowBusy, setBulkRowBusy] = useState(false);
  const [bulkNamesOpen, setBulkNamesOpen] = useState(false);
  const [bulkNamesText, setBulkNamesText] = useState("");
  const [rowDropTarget, setRowDropTarget] = useState("");
  // [2026-11-06 사장님 「세부상품 사진 클릭하면 왜 확대 안 돼」] 사진 있는 줄은 누르면 크게 보기(여러 장 넘기기),
  //   사진 추가·대표사진 빼기는 크게 보기 창 안 버튼으로. 사진 없는 줄은 예전처럼 누르면 사진 고르기. 끌어놓기·우클릭 그대로.
  const [detailZoom, setDetailZoom] = useState<{ name: string; idx: number } | null>(null);
  const bulkRowPhotoInputRef = useRef<HTMLInputElement | null>(null);
  // [2026-09-03 화면 통합] 단품/묶음 갈래 선택 제거 — 세부상품을 추가하면 자동으로 묶음이 된다.
  //   (스마트스토어 방식: 미리 고르지 않고, 옵션을 넣으면 옵션상품) 저장 로직은 기존 그대로.
  //   옛 조합형(세부상품 텍스트 축) 상품을 수정할 때만 예외적으로 묶음 아님.
  const [legacyComboLoaded, setLegacyComboLoaded] = useState(false);
  // [2026-09-03 최종 구조] 기본 화면 = 사진·이름·가격·배송·세부상품·등록. 나머지는 「자세히」 뒤로.
  //   세부상품이 있거나 수정 모드면 자동으로 펼쳐져 숨는 것 없음. 표시 전용 — 값·저장 무변경.
  const [detailPanelOpen, setDetailPanelOpen] = useState(false);
  // [2026-10-21 a2-2] 새 배치 미리보기(?preview=a2) — 폼이 열릴 때 1회 읽음 · 「더 보기」 열림은 이 화면 안에서만(저장 안 함)
  const [formV2] = useState(() => readAdminUiPreview("a2"));
  const [v2MoreOpen, setV2MoreOpen] = useState(false);
  const [brandKoText, setBrandKoText] = useState("");
  const [brandEnText, setBrandEnText] = useState("");
  // brandGroupNew/brandGroupActive 는 details 정의 이후(아래)에서 파생 계산
  const effectiveBrandKo = isBrandGroupEdit
    ? String(initialProductNote?.brand_group?.brand_ko || productName || "브랜드")
    : (brandKoText.trim() || productName.trim() || "브랜드");
  const effectiveBrandEn = isBrandGroupEdit
    ? String(initialProductNote?.brand_group?.brand_en || "")
    : brandEnText.trim();
  // [2026-08-16 사장님 요청] 재고를 3가지로 나눠 보여준다 — 실재고 / 담김(주문서 제출 전 선점) / 지금 판매가능
  //   담김은 cart_reservations(표시용 선점)에서 읽는다. 읽기 전용 — 재고·주문·돈 로직 무접촉.
  const [heldByVariant, setHeldByVariant] = useState<Record<string, number>>({});
  const limitLoadedRef = useRef<Record<string, { qty: number; at: string | null }>>({});
  // [2026-12-04 사장님 「1개 팔렸는데 왜 1로 보여」] 칸에는 «남은 수량»을 보여 준다. 사장님이 칸을 직접 고친 줄만 여기 기록 —
  //   고친 줄은 저장 때 «지금부터 그 숫자만큼»(입력 시각 = 지금)으로 저장(예전 수량과 같은 숫자를 넣어도 새로 시작).
  const [limitEditedKeys, setLimitEditedKeys] = useState<Record<string, true>>({});
  const [heldTotal, setHeldTotal] = useState(0);
  useEffect(() => {
    if (!editingProductId) return;
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/cart-reservations?ids=${encodeURIComponent(editingProductId)}&exclude=none`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (stop || !json?.ok) return;
        const by: Record<string, number> = {};
        for (const [k, v] of Object.entries(json.byVariant || {})) {
          const parts = String(k).split("|");
          by[`${parts[1] || ""}|${parts[2] || ""}`] = Number(v) || 0;
        }
        setHeldByVariant(by);
        setHeldTotal(Number((json.byProduct || {})[editingProductId] || 0));
      } catch { /* 표시 전용 — 실패해도 재고 편집에 영향 없음 */ }
    };
    void load();
    const t = setInterval(load, 20000);
    return () => { stop = true; clearInterval(t); };
  }, [editingProductId]);
  // [2026-11-24 사장님 「수량이 있는데 왜 품절이래?」] 판매 가능 수량(limit_qty)을 적은 옵션은 «몇 개 팔렸는지»가 폼에 안 보여
  //   한도가 찬 걸 재고가 남은 줄 알았음 → 주문 표에서 팔린 수를 읽어 「팔림 N / 수량 M」(DB 함수 ruru_option_limit_remaining 과 같은 제외 규칙). 표시 전용.
  const [soldByVariant, setSoldByVariant] = useState<Record<string, number>>({});
  const [soldRows, setSoldRows] = useState<Array<{ key: string; qty: number; at: number }>>([]);
  useEffect(() => {
    if (!editingProductId || stockManagementEnabled) return;
    let stop = false;
    const load = async () => {
      try {
        const { data, error } = await supabase.from("orders").select("product_name,color,size,qty,order_status,order_manage_status,admin_order_status_v2,is_deleted,is_test_order,created_at").eq("product_id", editingProductId).limit(5000);
        if (stop || error || !Array.isArray(data)) return;
        const nm = (v: unknown) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
        const by: Record<string, number> = {};
        const list: Array<{ key: string; qty: number; at: number }> = [];
        for (const o of data as Array<Record<string, unknown>>) {
          if (o.is_deleted === true || o.is_test_order === true) continue;
          if (/취소|환불|cancel|refund/i.test(`${o.order_status ?? ""} ${o.order_manage_status ?? ""} ${o.admin_order_status_v2 ?? ""}`)) continue;
          const key = `${nm(o.product_name)}|${nm(o.color)}|${nm(o.size)}`;
          by[key] = (by[key] || 0) + Math.max(1, Number(o.qty) || 1);
          list.push({ key, qty: Math.max(1, Number(o.qty) || 1), at: Date.parse(String(o.created_at || "")) || 0 });
        }
        setSoldByVariant(by);
        setSoldRows(list);
      } catch { /* 표시 전용 */ }
    };
    void load();
    const t = setInterval(load, 20000);
    return () => { stop = true; clearInterval(t); };
  }, [editingProductId, stockManagementEnabled]);
  const soldOf = (detail: string, color: string, size: string, sinceIso?: string | null) => {
    const nm = (v: unknown) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
    // 입력 시각이 있으면 그 뒤 주문만(DB 함수 ruru_option_limit_remaining 과 같은 기준)
    const since = sinceIso ? Date.parse(sinceIso) : NaN;
    if (Number.isFinite(since)) {
      const tail = `|${nm(color)}|${nm(size)}`;
      return soldRows.reduce((sum, r) => ((detail ? r.key === `${nm(detail)}${tail}` : r.key.endsWith(tail)) && r.at >= since ? sum + r.qty : sum), 0);
    }
    // 브랜드 묶음(세부상품)은 product_name 이 세부상품명, 단품은 product_name 과 무관 → 단품은 색·사이즈만 합산
    if (detail) return Number(soldByVariant[`${nm(detail)}|${nm(color)}|${nm(size)}`] || 0);
    return Object.entries(soldByVariant).reduce((sum, [k, v]) => (k.endsWith(`|${nm(color)}|${nm(size)}`) ? sum + v : sum), 0);
  };
  const heldOf = (color: string, size: string) => {
    const nm = (v: string) => { const t = String(v ?? "").trim(); return t === "없음" ? "" : t; };
    return Number(heldByVariant[`${nm(color)}|${nm(size)}`] || 0);
  };

  const orderExposureMode =
    !isVisible ? "hidden" : registeredOrderEnabled ? "card_and_search" : "search_only";

  const applyOrderExposureMode = (mode: "card_and_search" | "search_only" | "hidden") => {
    if (mode === "card_and_search") {
      setIsVisible(true);
      setRegisteredOrderEnabled(true);
      setNameSuggestionEnabled(true);
      return;
    }

    if (mode === "search_only") {
      setIsVisible(true);
      setRegisteredOrderEnabled(false);
      setNameSuggestionEnabled(true);
      return;
    }

    setIsVisible(false);
    setRegisteredOrderEnabled(false);
    setNameSuggestionEnabled(false);
  };

  const orderExposureOptions = [
    { value: "card_and_search", label: "카드+검색", desc: "카드 표시 + 상품명 검색" },
    { value: "search_only", label: "검색만", desc: "카드 숨김 + 상품명 검색" },
    { value: "hidden", label: "숨김", desc: "카드/검색 모두 제외" },
  ] as const;

  useEffect(() => {
    if (!initialProduct) return;

    const productNote = parseProductNote(initialProduct);
    // [2026-11-26 사장님 긴급] 판매 가능 수량은 «입력한 시각»부터 센다 — 불러온 수량·입력 시각을 기억(저장 때 바뀐 줄만 새 시각)
    limitLoadedRef.current = {};
    setLimitEditedKeys({});
    for (const row of productNote?.stock_variants || []) {
      if (typeof row?.limit_qty !== "number") continue;
      limitLoadedRef.current[limitKeyOf(row.color, row.size)] = { qty: Math.floor(row.limit_qty), at: typeof row.limit_qty_at === "string" ? row.limit_qty_at : null };
    }
    const noteVariants = (productNote?.stock_variants || []).map((row) => ({
      ...row,
      color: normalizeBrandKorean(String(row.color || "")),
      size: normalizeBrandKorean(String(row.size || "")),
    }));
    const normalizedPhotoSets = normalizeBrandRecordKeys<string[]>(
      productNote?.detail_photo_sets && typeof productNote.detail_photo_sets === "object" ? productNote.detail_photo_sets : {},
    );
    const normalizedDetailCategories = normalizeBrandRecordKeys<string>(
      productNote?.brand_group?.detail_categories && typeof productNote.brand_group.detail_categories === "object" ? productNote.brand_group.detail_categories : {},
    );
    const normalizedDetailOptions = normalizeBrandRecordKeys<BrandDetailOptionConfig>(
      productNote?.brand_group?.detail_options && typeof productNote.brand_group.detail_options === "object" ? productNote.brand_group.detail_options : {},
    );
    setStockManagementEnabled(productNote?.stock_management_enabled !== false);
    setDiscountDisplay(productNote?.discount_display||{enabled:false,original_price:0,details:{}});
    setPurchaseLimitEnabled(productNote?.purchase_limit_enabled === true);
    setPurchaseLimitText(String(productNote?.purchase_limit_qty && productNote.purchase_limit_qty > 0 ? productNote.purchase_limit_qty : 1));
    setRegisteredOrderEnabled(productNote?.registered_order_enabled !== false);
    setNameSuggestionEnabled(productNote?.name_suggestion_enabled !== false);
    setCustomerDetailInputEnabled(productNote?.customer_detail_input_enabled === true);
    setSuggestionKeywordsText(Array.isArray(productNote?.suggestion_keywords) ? productNote.suggestion_keywords.join(", ") : "");
    setComingSoon(productNote?.coming_soon === true);
    setSpecChipsText(Array.isArray(productNote?.spec_chips) ? productNote.spec_chips.map((v) => String(v ?? "").trim()).filter(Boolean).join(", ") : "");
    const sourceInfo = linkedSourceInfo(initialProduct);
    setLinkedInfoMode(sourceInfo.mode);
    if (linkedBrandParent || productNote?.linked_detail_info) setSpecChipsText(sourceInfo.chips.join(','));
    // [2026-09-22] 이 상품만의 주문 안내 문구. 키가 없는 예전 상품은 «기본값 따름»으로 읽힌다.
    setOrderNoticeMode(parseProductNoticeProductMode(productNote?.order_notice_mode));
    setOrderNoticeCustom(String(productNote?.order_notice_custom || "").trim());
    setCustomInputLabel(String((productNote as { custom_input_label?: unknown } | null)?.custom_input_label || "").trim());
    setCustomInputEnabled(Boolean(String((productNote as { custom_input_label?: unknown } | null)?.custom_input_label || "").trim()));
    {
      // [2026-09-03] 색상별 사진 로드 — 값이 있는 것만(없으면 빈 맵 → 기존 상품 무변화)
      const rawColorPhotos = (productNote as { color_photos?: unknown } | null)?.color_photos;
      const nextColorPhotos: Record<string, string> = {};
      if (rawColorPhotos && typeof rawColorPhotos === "object" && !Array.isArray(rawColorPhotos)) {
        for (const key of Object.keys(rawColorPhotos as Record<string, unknown>)) {
          const url = String((rawColorPhotos as Record<string, unknown>)[key] ?? "").trim();
          if (url) nextColorPhotos[String(key).trim()] = url;
        }
      }
      setColorPhotos(nextColorPhotos);
    }
    setColorSwatches(readProductColorSwatches(productNote));
    const rawDetailSwatches = productNote?.detail_color_swatches;
    setDetailColorSwatches(rawDetailSwatches && typeof rawDetailSwatches === 'object' && !Array.isArray(rawDetailSwatches)
      ? Object.fromEntries(Object.keys(rawDetailSwatches).filter(key=>!['__proto__','constructor','prototype'].includes(key)).map(key=>[key,readProductColorSwatches(productNote,key)])) : {});
    setBrandGroupDetailPhotoSets(normalizedPhotoSets);
    setBrandGroupDetailCategories(normalizedDetailCategories);
    setBrandGroupDetailOptions(normalizedDetailOptions);
    const restoredDetailInfo = normalizeBrandRecordKeys<DetailInfo>(productNote?.brand_group?.detail_info || {});
    setBrandGroupDetailInfo(restoredDetailInfo);
    setBrandDetailSection('basic');
    setBrandDetailEditDraft(null);
    setBrandDetailSearch("");
    setBrandDetailCategoryFilter("전체");
    setFormTouched(false);
    setLegacyComboLoaded(false);
    setBrandKoText("");
    setBrandEnText("");

    setCategory(normalizeBrandKorean(String((productNote as { category?: unknown } | null)?.category || "")));
    setCustomerCategoryVisible(productNote?.customer_category_visible !== false);
    const _bt = Array.isArray((initialProduct as any)?.badge_types)
      ? (initialProduct as any).badge_types.filter(Boolean).map((x: any) => String(x))
      : ((initialProduct as any)?.badge_type && (initialProduct as any).badge_type !== "none" ? [String((initialProduct as any).badge_type)] : []);
    setBadgeTypes(_bt);
    { const em = effectiveProductNoticeMode(productNote?.order_notice_mode, _bt); setOrderNoticeMode(em === "inherit" ? "live_only" : em); } // [㊺-2] 옛 바로구매 배지 상품은 「바로 구매 가능」으로 미리 선택 · [51] 기본값 따름은 「방송 접수 후 구매」로
    setProductName(normalizeBrandKorean(pickString(initialProduct, ["product_name", "name", "title"], "")));
    setPriceText(formatNumberWithComma(pickNumber(initialProduct, ["price", "sale_price", "selling_price"], 0)));
    setShippingType(pickString(initialProduct, ["shipping_type", "delivery_type"], "normal"));
    // is_visible 컬럼이 schema-safe로 빠진 경우에도 status("숨김"/"판매중")로 정확히 복원
    setIsVisible(pickBoolean(initialProduct, ["is_visible", "visible", "status"], true));
    setIsPinned(pickBoolean(initialProduct, ["is_pinned", "pinned"], false));
    setCoverImages(pickImageArray(initialProduct, ["image_url", "cover_image_url", "main_image_url"]).slice(0, 1));
    setDetailImages(pickImageArray(initialProduct, ["detail_image_urls", "detail_images", "images"]).slice(0, 9)); // [2026-09-03 재설계 1단계] 한 줄 10장(대표1+상세9)
    setColorText(pickArray(initialProduct, ["color_options", "colors"]).map(normalizeBrandKorean).join(", "));
    setSizeText(pickArray(initialProduct, ["size_options", "sizes"]).map(normalizeBrandKorean).join(", "));
    setDescription(linkedBrandParent || productNote?.linked_detail_info ? sourceInfo.description : normalizeTextareaText(pickString(initialProduct, ["product_description", "description", "detail_description"], "")));

    if (noteVariants.length > 0) {
      setStockMode("option");
      setVariantRows(
        noteVariants.map((row) => {
          const savedColor = row.color || "";
          // 3단으로 저장된 경우 color 칸이 "세부상품 / 색상" 형태 → 표시용으로만 분해(저장 키는 그대로)
          const sepAt = savedColor.indexOf(AXIS_JOIN);
          return {
            key: `${savedColor || "__EMPTY_COLOR__"}__${row.size || "__EMPTY_SIZE__"}`,
            color: savedColor,
            size: row.size || "",
            stock: Number(row.stock || 0),
            manual_soldout: row.manual_soldout === true,
            limit_qty: typeof row.limit_qty === "number" && row.limit_qty >= 0 ? row.limit_qty : null,
            detail: sepAt >= 0 ? savedColor.slice(0, sepAt) : savedColor,
            colorOnly: sepAt >= 0 ? savedColor.slice(sepAt + AXIS_JOIN.length) : "",
          };
        }),
      );
    } else {
      setStockMode("total");
      setTotalStockText(String(pickNumber(initialProduct, ["stock", "total_stock"], 0) || 0));
      setVariantRows([]);
    }

    // [무료나눔] 플래그 복원
    setFreeProductEnabled(productNote?.free_product === true);
    setCostText(Number(productNote?.cost_price) > 0 ? formatNumberWithComma(String(Math.round(Number(productNote?.cost_price)))) : "");

    // [2026-08-10 옵션 통합] 수정 모드 복원 — 축(세부상품/색상/사이즈) 되살리기
    const pricing = normalizeBrandRecordKeys<unknown>(
      productNote?.option_pricing && typeof productNote.option_pricing === "object"
        ? (productNote.option_pricing as Record<string, unknown>)
        : {},
    );
    const hiddenList = Array.isArray(productNote?.combo_hidden)
      ? productNote.combo_hidden.map((x) => normalizeBrandKorean(String(x ?? "").trim())) : [];
    const axes = Array.isArray(productNote?.option_axes) ? productNote.option_axes : null;

    let restoredDetails: string[] = [];
    if (axes && axes.length > 0) {
      // 신규 형식 — 축 정의를 그대로 복원
      const find = (k: string) => axes.find((a) => a?.key === k);
      const dv = find("detail");
      const cv = find("color");
      const sv = find("size");
      restoredDetails = Array.isArray(dv?.values) ? dv!.values.map((x) => normalizeBrandKorean(String(x ?? "").trim())).filter(Boolean) : [];
      setDetailText(restoredDetails.join(", "));
      setDetailLabel(String(dv?.label || DETAIL_LABEL_FIXED));
      setColorText(Array.isArray(cv?.values) ? cv!.values.map((x) => normalizeBrandKorean(String(x ?? ""))).join(", ") : "");
      setSizeText(Array.isArray(sv?.values) ? sv!.values.map((x) => normalizeBrandKorean(String(x ?? ""))).join(", ") : "");
    } else if (productNote?.combo_mode === true) {
      // 옛 조합형 — 세부상품명이 color_options / stock_variants.color 에 들어있다
      const stockNames: string[] = [];
      for (const row of noteVariants) {
        const nm = String(row.color ?? "").trim();
        if (nm && !stockNames.includes(nm)) stockNames.push(nm);
      }
      const exposed = pickArray(initialProduct, ["color_options", "colors"]).filter((n) => stockNames.includes(n));
      const rest = stockNames.filter((n) => !exposed.includes(n));
      restoredDetails = [...exposed, ...rest];
      setDetailText(restoredDetails.join(", "));
      setDetailLabel(String(productNote?.option_label || DETAIL_LABEL_FIXED));
      setColorText("");
      setSizeText("");
    } else {
      // 옛 색상·사이즈 — 위(685~686행)에서 이미 colorText/sizeText 를 채웠으므로 세부상품만 비운다
      setDetailText("");
      setDetailLabel(DETAIL_LABEL_FIXED);
    }
    setLegacyComboLoaded(restoredDetails.length > 0 && !isBrandGroupEdit);

    const nextPlus: Record<string, string> = {};
    for (const name of restoredDetails) {
      nextPlus[name] = String(Math.max(0, Math.floor(Number(pricing[name]) || 0)));
    }
    setDetailPlus(nextPlus);
    setDetailHidden(hiddenList.filter((n) => restoredDetails.includes(n)));
    const photosRaw = normalizeBrandRecordKeys<unknown>(
      productNote?.detail_photos && typeof productNote.detail_photos === "object"
        ? (productNote.detail_photos as Record<string, unknown>)
        : {},
    );
    const nextPhotos: Record<string, string> = {};
    for (const name of restoredDetails) {
      const directUrl = String(photosRaw[name] ?? "").trim();
      const setUrl = Array.isArray(normalizedPhotoSets[name]) ? String(normalizedPhotoSets[name][0] || "").trim() : "";
      const url = directUrl || setUrl;
      if (url) nextPhotos[name] = url;
    }
    setDetailPhotos(nextPhotos);
    // 목록에서 선택한 정확한 세부상품만 연다. 복원된 데이터로 구성해
    // 첫 렌더의 빈 옵션/가격을 편집창에 넣지 않는다. 저장 로직은 기존 그대로.
    const target = normalizeBrandKorean(initialDetailName.trim());
    if (isBrandGroupEdit && target && restoredDetails.includes(target)) {
      const config = normalizedDetailOptions[target] || { colors: [], sizes: [], variants: [] };
      setBrandDetailEditDraft({
        discount:productNote?.discount_display?.details?.[target]||{enabled:false,original_price:0},
        info: restoredDetailInfo[target] ? {...restoredDetailInfo[target],chips:[...restoredDetailInfo[target].chips]} : {mode:'inherit',chips:[],description:''},
        originalName: target,
        name: target,
        category: normalizedDetailCategories[target] || "",
        plus: nextPlus[target] || "0",
        hidden: hiddenList.includes(target),
        photos: [...(normalizedPhotoSets[target] || (nextPhotos[target] ? [nextPhotos[target]] : []))],
        variants: config.variants?.length
          ? config.variants.map((variant) => ({ color: String(variant.color || "없음"), size: String(variant.size || "없음") }))
          : [{ color: "없음", size: "없음" }],
        colorsText: (config.colors || []).filter((v) => v !== "없음").join(", "),
        sizesText: (config.sizes || []).filter((v) => v !== "없음").join(", "),
      });
    }
  }, [initialProduct, initialDetailName]);

  const details = useMemo(() => unique(splitOptions(detailText)), [detailText]);

  const brandGroupNew = !isBrandGroupEdit && !legacyComboLoaded && details.length > 0;
  const brandGroupActive = isBrandGroupEdit || brandGroupNew;
  // [2026-09-20 사장님 «상품등록이 너무 복잡하다»] 실측: 새 등록 폼은 6칸으로 간결한데,
  //   «상품 수정»에 들어가면 isEditMode 때문에 «자세히»가 강제로 펼쳐져 폼 높이 1,696px(약 1.9화면)에
  //   입력칸 13 + 버튼 22개가 한꺼번에 쏟아졌다. 정작 수정은 «한 가지»만 고치는 일이 대부분이다.
  //   근거: NN/g Progressive Disclosure — 「자주 쓰는 것만 앞에, 나머지는 한 단계 뒤로」 「단계는 2단을 넘기지 말 것」.
  //   → 수정도 새 등록과 «같은 화면»에서 시작한다. 지금 설정은 접힌 줄에 요약으로 보여주므로 안 보고도 안다.
  //   단, 세부상품(조합형·브랜드묶음) 상품은 그 편집이 본론이라 예전처럼 펼친다.
  const effectiveDetailOpen = detailPanelOpen || details.length > 0 || legacyComboLoaded;
  const brandWordmarkImage = brandGroupActive
    ? brandWordmarkThumbnail(effectiveBrandEn, effectiveBrandKo)
    : "";
  const colors = useMemo(() => unique(splitOptions(colorText)), [colorText]);
  const sizes = useMemo(() => unique(splitOptions(sizeText)), [sizeText]);
  const customerDetailInputUnavailable = details.length > 0 || brandGroupActive;
  const brandGroupDetailPhotoCount = Object.values(brandGroupDetailPhotoSets).reduce((sum, photos) => sum + photos.length, 0);
  const brandDetailCategories = useMemo(
    () => unique(details.map((name) => String(brandGroupDetailCategories[name] || "").trim()).filter(Boolean)),
    [details, brandGroupDetailCategories],
  );
  // 사용 중인 축 개수(1~3). 0이면 옵션 없는 단일 상품.
  // [2026-09-03 정합] "없음"은 실제 축이 아니다 — 없음만 있으면 그 축은 안 쓰는 것
  const realColors = colors.filter((c) => c !== "없음");
  const realSizes = sizes.filter((c) => c !== "없음");
  const usedAxisCount = (details.length ? 1 : 0) + (realColors.length ? 1 : 0) + (realSizes.length ? 1 : 0);

  const noneOptionAutofillEnabled = colorText.trim() === "없음" && sizeText.trim() === "없음";

  const toggleNoneOptionAutofill = () => {
    if (noneOptionAutofillEnabled) {
      setColorText((current) => current.trim() === "없음" ? "" : current);
      setSizeText((current) => current.trim() === "없음" ? "" : current);
      return;
    }

    setColorText("없음");
    setSizeText("없음");
  };

  const resolvedVariantRows = useMemo(() => {
    if (stockMode !== "option") return [];
    // 브랜드 대표상품은 세부상품마다 허용 색상·사이즈가 다르다.
    // 전체 색상×전체 사이즈를 곱하면 존재하지 않는 수천 개 조합이 생기므로 저장된 실제 조합만 사용한다.
    if (brandGroupActive) return variantRows;
    return buildVariantRows(details, colors, sizes, variantRows);
  }, [details, colors, sizes, stockMode, variantRows, brandGroupActive]);

  const totalStock = useMemo(() => {
    if (stockMode === "option") {
      return resolvedVariantRows.reduce((sum, row) => sum + Number(row.stock || 0), 0);
    }

    return moneyNumber(totalStockText);
  }, [resolvedVariantRows, stockMode, totalStockText]);

  // 옵션(세부상품/색상/사이즈)이 하나라도 있으면 옵션별(option) 재고, 없으면 단순 총(total) 재고로 자동 전환.
  useEffect(() => {
    setStockMode(details.length > 0 || colors.length > 0 || sizes.length > 0 ? "option" : "total");
  }, [details.length, colors.length, sizes.length]);

  const applyColorPreset = (preset: string) => {
    setColorText((current) => {
      const currentOptions = splitOptions(current);
      const isSelected = currentOptions.includes(preset);
      const nextOptions = isSelected
        ? currentOptions.filter((option) => option !== preset)
        : unique([...currentOptions, preset]);

      return nextOptions.join(", ");
    });
  };

  const applySizePreset = (preset: string) => {
    setSizeText((current) => {
      const presetOptions = normalizePresetOptions(preset);
      const currentOptions = splitOptions(current);
      const isSelected = presetOptions.every((option) => currentOptions.includes(option));
      const nextOptions = isSelected
        ? currentOptions.filter((option) => !presetOptions.includes(option))
        : unique([...currentOptions, ...presetOptions]);

      return nextOptions.join(", ");
    });
  };

  // 방송화면 캡처: getDisplayMedia 화면공유 → canvas 캡처 → coverImages 세팅
  const captureBroadcastScreen = async () => {
    try {
      const md = navigator.mediaDevices as MediaDevices & {
        getDisplayMedia?: (c?: MediaStreamConstraints) => Promise<MediaStream>;
      };
      if (!md?.getDisplayMedia) {
        showAdminToast("이 브라우저는 화면 캡처를 지원하지 않습니다.", "warning");
        return;
      }
      const stream = await md.getDisplayMedia({ video: true });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 350));
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
      stream.getTracks().forEach((t) => t.stop());
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      setCoverImages([dataUrl]);
      showAdminToast("방송화면을 캡처했어요. (사진에 자동 설정)", "success");
    } catch {
      showAdminToast("화면 캡처를 취소했어요.", "info");
    }
  };

  // [2026-08-11] 프리셋 버튼/항목 공용 스타일 — 세부상품 슬롯과 톤 통일 + 다중선택임을 눈에 보이게
  // [2026-08-11 사장님 지침] 프리셋 드롭다운을 맥 기본 메뉴 느낌으로 — 어두운 라운드 패널 + 왼쪽 ✓
  // [2026-08-11] 색상/사이즈 칸 상태 안내 — 비우면 "손님 직접입력"(필수), "없음"이면 옵션 자체를 안 씀.
  //   page.tsx getRegisteredOptionMode(610~637행) 기준: 값 있으면 select / "없음"이면 none / 비면 input.
  // [2026-09-03 사장님 요청] "비우면 직접입력 · 없음이면 안 씀"이 눈에 안 보여 헷갈린다 →
  //   스마트스토어처럼 방식(손님이 적어요/안 써요)을 누르는 칩으로 보여준다. 저장값은 기존 그대로("" / "없음").
  const optionModeChip = (on: boolean, label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} style={{ padding: "4px 8px", borderRadius: "999px", fontSize: "12px", fontWeight: 900, whiteSpace: "nowrap", cursor: "pointer", border: on ? "1.5px solid var(--color-rose-deep)" : "1px solid var(--color-line)", background: on ? "var(--color-rose-soft)" : "#fff", color: on ? "var(--color-rose-deep)" : "var(--color-ink-mute)", flexShrink: 0 }}>{label}</button>
  );

  const presetBtn = (count: number): CSSProperties => ({
    padding: "6px 12px", borderRadius: "8px", fontSize: "11px", fontWeight: 800,
    background: count > 0 ? "var(--color-rose-deep)" : "var(--color-warn-bg)",
    color: count > 0 ? "#fff" : "var(--color-warn-tx)",
    border: "none", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0, minWidth: "62px", textAlign: "center",
  });
  const presetMenu: CSSProperties = {
    position: "absolute", top: "100%", right: 0, marginTop: "6px", zIndex: 10,
    background: "rgba(58,54,52,0.97)", backdropFilter: "blur(12px)",
    borderRadius: "12px", border: "1px solid rgba(255,255,255,0.14)",
    boxShadow: "0 10px 28px rgba(0,0,0,0.32)", padding: "4px", minWidth: "178px", overflow: "hidden",
  };
  const presetHint: CSSProperties = {
    padding: "6px 12px 8px", fontSize: "11px", fontWeight: 700,
    color: "rgba(255,255,255,0.55)", borderBottom: "1px solid rgba(255,255,255,0.12)", marginBottom: "4px",
  };
  const presetItem = (on: boolean): CSSProperties => ({
    display: "flex", alignItems: "center", gap: "8px", padding: "8px 12px", fontSize: "13px",
    fontWeight: on ? 800 : 500, cursor: "pointer", borderRadius: "8px",
    color: "#fff", background: on ? "rgba(255,255,255,0.16)" : "transparent",
  });

  // [2026-12-08] 옛 «재고관리 켬» 상품 → 남은 수량 칸 방식으로: 지금 재고 숫자를 그대로 남은 수량에 넣고 스위치 끔(저장 때 지금 시각 기준).
  const convertToLimitMode = () => {
    const keys: Record<string, true> = {};
    const next = resolvedVariantRows.map((v) => { keys[limitKeyOf(v.color, v.size)] = true; return { ...v, limit_qty: Math.max(0, Math.floor(Number(v.stock || 0))) }; });
    setVariantRows(next);
    setLimitEditedKeys((prev) => ({ ...prev, ...keys }));
    setStockManagementEnabled(false);
    setFormTouched(true);
  };
  const updateVariantStock = (targetKey: string, stock: number) => {
    const baseRows = brandGroupActive ? variantRows : buildVariantRows(details, colors, sizes, variantRows);
    const nextRows = baseRows.map((row) =>
      row.key === targetKey ? { ...row, stock } : row,
    );

    setVariantRows(nextRows);
  };

  // [2026-08-10] 조합이 많아지면(3단은 최대 수십 줄) 한 칸씩 못 채우므로 일괄 적용을 둔다.
  const [bulkStockText, setBulkStockText] = useState("10");
  const applyBulkStock = () => {
    const n = Math.max(0, Math.floor(Number(String(bulkStockText).replace(/[^0-9]/g, "")) || 0));
    const baseRows = brandGroupActive ? variantRows : buildVariantRows(details, colors, sizes, variantRows);
    setVariantRows(baseRows.map((row) => ({ ...row, stock: n })));
  };

  const openBrandDetailEditor = (name: string) => {
    const config = brandGroupDetailOptions[name] || { colors: [], sizes: [], variants: [] };
    const variants = Array.isArray(config.variants) && config.variants.length > 0
      ? config.variants.map((variant) => ({ color: String(variant.color || "없음"), size: String(variant.size || "없음") }))
      : [{ color: "없음", size: "없음" }];
    setBrandDetailEditDraft({
      discount: discountDisplay.details?.[name]||{enabled:false,original_price:0},
      info: brandGroupDetailInfo[name] ? {...brandGroupDetailInfo[name],chips:[...brandGroupDetailInfo[name].chips]} : {mode:'inherit',chips:[],description:''},
      originalName: name,
      swatches: {...(detailColorSwatches[name] || colorSwatches)},
      name,
      category: String(brandGroupDetailCategories[name] || ""),
      plus: String(Math.max(0, Number(detailPlus[name]) || 0)),
      hidden: detailHidden.includes(name),
      photos: [...(brandGroupDetailPhotoSets[name] || (detailPhotos[name] ? [detailPhotos[name]] : []))],
      variants,
      colorsText: (config.colors || []).filter((v) => v !== "없음").join(", "),
      sizesText: (config.sizes || []).filter((v) => v !== "없음").join(", "),
    });
  };

  // [2026-08-29 사장님 요청] 예전에는 브랜드 상품에 세부상품을 "새로 추가"할 방법이 아예 없었다.
  //   (엑셀로 만든 것만 수정 가능 = 새 상품이 들어오면 엑셀을 다시 돌려야 했다)
  //   → 같은 수정창을 빈 상태로 열어서 새로 하나 만들 수 있게 한다.
  const openBrandDetailEditorForNew = () => {
    setBrandDetailSection('basic');
    // 이미 있는 세부상품의 색상·사이즈 구성을 기본값으로 가져온다(대부분 같은 구성이라 손이 덜 감).
    const sample = details.map((n) => brandGroupDetailOptions[n]).find((cfg) => cfg && (cfg.variants || []).length > 0);
    const variants = sample && Array.isArray(sample.variants) && sample.variants.length > 0
      ? sample.variants.map((v) => ({ color: String(v.color || "없음"), size: String(v.size || "없음") }))
      : [{ color: "없음", size: "없음" }];
    setBrandDetailEditDraft({
      discount:{enabled:false,original_price:0},
      info: {mode:'inherit',chips:[],description:''},
      originalName: "",          // 빈 값 = 새로 만드는 중
      name: "",
      category: brandDetailCategoryFilter !== "전체" ? brandDetailCategoryFilter : "",
      plus: "0",
      hidden: false,
      photos: [],
      variants,
      colorsText: (sample?.colors || []).filter((v) => v !== "없음").join(", "),
      sizesText: (sample?.sizes || []).filter((v) => v !== "없음").join(", "),
    });
  };

  const applyBrandDetailEditor = (): boolean => {
    if (!brandDetailEditDraft) return false;
    const oldName = brandDetailEditDraft.originalName;
    const nextName = brandDetailEditDraft.name.trim();
    const actualPrice=moneyNumber(priceText)+Math.max(0,Number(brandDetailEditDraft.plus)||0);
    if(brandDetailEditDraft.discount.enabled&&!resolveProductDiscount({discount_display:brandDetailEditDraft.discount},actualPrice)){showAdminToast('원래 판매가는 실제 판매가보다 큰 금액이어야 합니다.','error');return false;}
    if (!nextName) {
      showAdminToast("세부상품명을 입력해주세요.", "error");
      return false;
    }
    if (nextName !== oldName && details.includes(nextName)) {
      showAdminToast("같은 세부상품명이 이미 있어요.", "error");
      return false;
    }
    const isNewDetail = !oldName;
    // [2026-11-08 사장님 「MC-315 상품명 수정했더니 순환에서 사라짐」] 세부상품 창에서 이름을 바꿔도 순환 목록이 따라가게 기록
    //   (표 인라인 수정(renameDetailEverywhere)만 기록하고 이 창은 안 하고 있었음).
    if (!isNewDetail && nextName !== oldName) detailRenamesRef.current.push({ from: oldName.trim(), to: nextName });
    // [2026-09-03 사장님 확정] 본문·표와 같은 방식: 색상/사이즈를 쉼표로 적으면 조합은 자동 생성.
    //   (표 인라인 수정(setDetailAxisValues)과 동일 규칙 — 기존 수량은 아래에서 조합 키로 살린다)
    const colorsList = unique(splitOptions(brandDetailEditDraft.colorsText)).filter((v) => v && v !== "없음");
    const sizesList = unique(splitOptions(brandDetailEditDraft.sizesText)).filter((v) => v && v !== "없음");
    const nextVariants = (colorsList.length ? colorsList : ["없음"]).flatMap((c) =>
      (sizesList.length ? sizesList : ["없음"]).map((sz) => ({ color: c, size: sz })),
    );

    const moveKey = <T,>(source: Record<string, T>, value: T | undefined) => {
      const next = { ...source };
      delete next[oldName];
      if (value !== undefined) next[nextName] = value;
      return next;
    };
    const colors = unique(nextVariants.map((variant) => variant.color));
    const sizes = unique(nextVariants.map((variant) => variant.size));
    // 새로 만든 것이면 목록 끝에 더하고, 이름만 바꾼 것이면 그 자리에서 갈아끼운다.
    setDetailText(
      isNewDetail
        ? [...details, nextName].join(", ")
        : details.map((name) => (name === oldName ? nextName : name)).join(", "),
    );
    setDetailPlus((prev) => moveKey(prev, String(Math.max(0, Number(brandDetailEditDraft.plus) || 0))));
    setDetailPhotos((prev) => moveKey(prev, brandDetailEditDraft.photos[0] || undefined));
    setBrandGroupDetailPhotoSets((prev) => moveKey(prev, brandDetailEditDraft.photos.length ? [...brandDetailEditDraft.photos] : undefined));
    setBrandGroupDetailCategories((prev) => moveKey(prev, brandDetailEditDraft.category.trim()));
    setBrandGroupDetailOptions((prev) => moveKey(prev, { colors, sizes, variants: nextVariants }));
    setBrandGroupDetailInfo((prev) => moveKey(prev, {...brandDetailEditDraft.info,chips:normalizeDetailChips(brandDetailEditDraft.info.chips)}));
    setDetailColorSwatches(prev=>moveKey(prev,brandDetailEditDraft.swatches ?? prev[oldName]));
    setDiscountDisplay(prev=>{const rows={...prev.details};delete rows[oldName];rows[nextName]=brandDetailEditDraft.discount;return {...prev,details:rows};});
    setDetailHidden((prev) => {
      const withoutEdited = prev.filter((name) => name !== oldName && name !== nextName);
      return brandDetailEditDraft.hidden
        ? [...withoutEdited, nextName]
        : withoutEdited;
    });

    const previousRows = variantRows.filter((row) => row.detail === oldName);
    const remainingRows = variantRows.filter((row) => row.detail !== oldName);
    const editedRows = nextVariants.map((variant) => {
      const previous = previousRows.find((row) => String(row.colorOnly || "없음") === variant.color && String(row.size || "없음") === variant.size);
      const storedColor = [nextName, variant.color].filter(Boolean).join(AXIS_JOIN);
      return {
        key: `${storedColor || "__EMPTY_COLOR__"}__${variant.size || "__EMPTY_SIZE__"}`,
        color: storedColor,
        size: variant.size === "없음" ? "" : variant.size,
        stock: Number(previous?.stock || 0),
        manual_soldout: previous?.manual_soldout === true,
        limit_qty: previous?.limit_qty ?? null,
        detail: nextName,
        colorOnly: variant.color,
      };
    });
    setVariantRows([...remainingRows, ...editedRows]);
    setBrandDetailEditDraft(null);
    setFormTouched(true);
    return true;
  };

  // [2026-08-11] 세부상품 사진 업로드 — 기존 상품사진과 동일한 압축·업로드 API 재사용
  const pickDetailPhoto = (name: string) => {
    detailPhotoTargetRef.current = name;
    detailPhotoInputRef.current?.click();
  };

  const handleDetailPhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const name = detailPhotoTargetRef.current;
    if (!file || !name) return;

    setDetailPhotoUploading(name);
    try {
      const optimizedFile = await compressProductImage(file, "cover");
      const formData = new FormData();
      formData.append("file", optimizedFile);
      formData.append("kind", "cover");
      const response = await fetch("/api/admin-live/product-images/upload", { method: "POST", body: formData });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok === false) throw new Error(payload?.message || "이미지 업로드 실패");
      const url = String(payload?.url || payload?.publicUrl || payload?.path || "").trim();
      if (!url) throw new Error("이미지 주소를 받지 못했어요");
      setDetailPhotos((prev) => ({ ...prev, [name]: url }));
      setBrandGroupDetailPhotoSets((prev) => { const existing=Array.isArray(prev[name])?prev[name]:[]; return { ...prev, [name]: [url, ...existing.filter((item)=>item!==url)] }; });
    } catch (error) {
      showAdminToast("세부상품 사진 업로드 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setDetailPhotoUploading("");
    }
  };

  // [2026-08-29 개선 A] 판매가를 입력하면 추가금을 역산해서 저장한다.
  //   저장되는 값은 예전과 똑같이 "추가금"이다. 계산식(실제가 = 대표가 + 추가금)은 바뀌지 않는다.
  //   대표가보다 낮은 판매가는 추가금이 음수가 되어 저장할 수 없으므로 적용하지 않고 빨간 글씨로 알린다.
  const applySalePrice = (detailName: string, typed: string) => {
    setFormTouched(true);
    setSalePriceDraft((prev) => ({ ...prev, [detailName]: typed }));
    const digits = String(typed || "").replace(/[^0-9]/g, "");
    if (!digits) {
      setDetailPlus((prev) => ({ ...prev, [detailName]: "" }));
      return;
    }
    const sale = Number(digits) || 0;
    const base = moneyNumber(priceText);
    if (sale < base) return;                       // 음수 추가금은 만들지 않는다
    setDetailPlus((prev) => ({ ...prev, [detailName]: String(sale - base) }));
  };

  const clearSalePriceDraft = (detailName: string) => {
    setSalePriceDraft((prev) => { const next = { ...prev }; delete next[detailName]; return next; });
  };

  // [2026-08-29] 저장하지 않고 닫으려 하면 한 번 물어본다(예전에는 그냥 날아갔다).
  const requestClose = async () => {
    if (!formTouched) { onClose?.(); return; }
    const ok = await showAdminConfirm(
      "저장하지 않고 닫을까요?\n\n지금까지 바꾼 내용(사진 포함)은 저장되지 않습니다.",
      { title: "저장 안 하고 닫기", confirmText: "닫기", cancelText: "계속 편집", tone: "danger" },
    );
    if (ok) onClose?.();
  };

  // [2026-08-29] 사진 파일 여러 장을 한 번에 올리는 공용 함수.
  //   기존 업로드 API·압축 로직을 그대로 쓴다(경로/버킷/용량 규칙 무변경).
  const uploadImageFiles = async (files: File[], kind: "cover" | "detail") => {
    const urls: string[] = [];
    for (const file of files) {
      const optimizedFile = await compressProductImage(file, kind);
      const formData = new FormData();
      formData.append("file", optimizedFile);
      formData.append("kind", kind);
      const response = await fetch("/api/admin-live/product-images/upload", { method: "POST", body: formData });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok === false) throw new Error(payload?.message || "이미지 업로드 실패");
      const url = String(payload?.url || payload?.publicUrl || payload?.path || "").trim();
      if (!url) throw new Error("이미지 주소를 받지 못했어요");
      urls.push(url);
    }
    return urls;
  };

  // [2026-08-29] 세부상품 카드에 사진 여러 장 붙이기 (드래그·붙여넣기·파일선택 공통).
  //   첫 장이 대표사진이 되고, 이미 사진이 있으면 뒤에 이어붙인다.
  const addDetailPhotos = async (name: string, fileList: File[], options?: { quiet?: boolean }) => {
    const files = fileList.filter((file) => file && String(file.type || "").startsWith("image/"));
    if (!name || files.length === 0) return;
    if (detailPhotoUploading) return;

    setDetailPhotoUploading(name);
    // 올리기 «직전»에 한 번 읽어 이 묶음 전체에 쓴다 — 중간에 체크를 눌러도 이 묶음 안내가 안 흔들린다.
    const batchLabel = await noticeBatchLabel();
    try {
      const urls = await uploadImageFiles(files, "cover");
      if (urls.length === 0) return;
      setBrandGroupDetailPhotoSets((prev) => {
        const existing = Array.isArray(prev[name]) ? prev[name] : [];
        return { ...prev, [name]: Array.from(new Set([...existing, ...urls])) };
      });
      setDetailPhotos((prev) => (prev[name] ? prev : { ...prev, [name]: urls[0] }));
      setFormTouched(true);
      // [2026-09-24 2차] 「사진 몽땅 끌어놓기」는 장수만큼 이 함수를 부른다 → 그때는 조용히 돌리고
      //   끝나고 한 번만 알린다(예전에는 10장이면 알림이 10번 떴다).
      if (!options?.quiet) {
        showAdminToast(`${name} — 사진 ${urls.length}장 추가됐어요${batchLabel}.\n아직 저장 전이니 아래 [저장]을 눌러 주세요.`, "success");
      }
    } catch (error) {
      showAdminToast("세부상품 사진 업로드 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
    } finally {
      setDetailPhotoUploading("");
    }
  };

  const handleBulkDetailPhotoInput = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    const name = bulkDetailPhotoTargetRef.current;
    bulkDetailPhotoTargetRef.current = "";
    await addDetailPhotos(name, files);
  };

  const removeDetailPhoto = (name: string) => {
    setFormTouched(true);
    const current = String(detailPhotos[name] || "").trim();
    const remaining = (brandGroupDetailPhotoSets[name] || []).filter((url) => url && url !== current);
    setBrandGroupDetailPhotoSets((prev) => { const next={...prev}; if(remaining.length)next[name]=remaining; else delete next[name]; return next; });
    setDetailPhotos((prev) => { const next={...prev}; if(remaining[0])next[name]=remaining[0]; else delete next[name]; return next; });
  };

  const handleBrandDetailPhotoFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []); event.target.value = "";
    if (!brandDetailEditDraft || files.length === 0) return;
    setBrandDetailPhotoUploading(true);
    try {
      const urls: string[] = [];
      for (const file of files) {
        const optimizedFile = await compressProductImage(file, "detail");
        const formData = new FormData(); formData.append("file", optimizedFile); formData.append("kind", "detail");
        const response = await fetch("/api/admin-live/product-images/upload", { method: "POST", body: formData });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.ok === false) throw new Error(payload?.message || "이미지 업로드 실패");
        const url = String(payload?.url || payload?.publicUrl || payload?.path || "").trim(); if (!url) throw new Error("이미지 주소를 받지 못했어요"); urls.push(url);
      }
      setBrandDetailEditDraft(prev => prev ? { ...prev, photos: Array.from(new Set([...prev.photos, ...urls])) } : prev);
    } catch (error) { showAdminToast("세부상품 상세사진 업로드 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error"); } finally { setBrandDetailPhotoUploading(false); }
  };

  const toggleDetailHidden = (name: string) => {
    setDetailHidden((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  };

  // ── [2026-08-29] 표에서 바로 고치기 위한 공용 함수들 ─────────────────────
  //   예전에는 세부상품 하나 고치려면 카드클릭 → 창 → 적용 → 저장 을 왕복해야 했다.
  //   아래 함수들이 그 왕복 없이 표 안에서 바로 값을 바꾼다.
  //   ⚠️ 저장되는 형태(option_pricing · detail_options · stock_variants)는 창에서 고칠 때와 완전히 동일하다.

  // [2026-08-29] 표 편집의 "계산"은 lib/brandDetailTableOps.ts 로 빼놨다.
  //   화면 안에 있으면 시뮬레이션 검사를 돌릴 수 없기 때문이다.
  //   (scripts/test-brand-detail-table.mjs 가 이 함수들을 그대로 돌려서 검사한다)
  const collectDetailState = (): BrandDetailState => ({
    details,
    detailPlus,
    detailPhotos,
    photoSets: brandGroupDetailPhotoSets,
    categories: brandGroupDetailCategories,
    options: brandGroupDetailOptions,
    detailInfo: brandGroupDetailInfo,
    hidden: detailHidden,
    variantRows,
  });

  const applyDetailState = (next: BrandDetailState) => {
    setFormTouched(true);
    setDetailText(next.details.join(", "));
    setDetailPlus(next.detailPlus);
    setDetailPhotos(next.detailPhotos);
    setBrandGroupDetailPhotoSets(next.photoSets);
    setBrandGroupDetailCategories(next.categories);
    setBrandGroupDetailOptions(next.options);
    setBrandGroupDetailInfo(next.detailInfo || {});
    setDetailHidden(next.hidden);
    setVariantRows(next.variantRows);
  };

  // 세부상품 이름 바꾸기 — 이름이 재고 키의 앞부분이라 관련된 곳을 전부 같이 옮겨야 한다.
  // [2026-11-07] 이번 수정에서 바꾼 세부상품 이름 — 저장되면 위젯 순환 목록도 새 이름으로 따라가게.
  const detailRenamesRef = useRef<{ from: string; to: string }[]>([]);
  const renameDetailEverywhere = (oldName: string, rawNext: string) => {
    const result = renameDetailState(collectDetailState(), oldName, rawNext);
    if (!result.ok) {
      if (result.reason !== "같은 이름입니다") showAdminToast(result.reason, "error");
      return false;
    }
    detailRenamesRef.current.push({ from: oldName.trim(), to: normalizeBrandKorean(rawNext.trim()) });
    applyDetailState(result.state);
    setDiscountDisplay(prev=>renameDiscountDetail(prev,oldName,normalizeBrandKorean(rawNext.trim())));
    setDetailColorSwatches(prev=>{const next={...prev};delete next[oldName];if(Object.hasOwn(prev,oldName))next[normalizeBrandKorean(rawNext.trim())]=prev[oldName];return next;});
    return true;
  };

  // 색상 / 사이즈를 쉼표로 적으면 그 세부상품의 조합을 다시 만든다 (기존 수량은 살린다).
  const setDetailAxisValues = (name: string, axis: "colors" | "sizes", raw: string) => {
    applyDetailState(setDetailAxisState(collectDetailState(), name, axis, raw));
  };

  // 표에 새 줄 추가 — 색상·사이즈는 바로 윗줄 것을 물려받는다(대부분 같은 구성이라 손이 덜 감).
  const addDetailRow = (rawName?: string, salePrice?: number) => {
    const result = addDetailRowState(collectDetailState(), {
      name: rawName,
      salePrice,
      basePrice: moneyNumber(priceText),
    });
    applyDetailState(result.state);
    return result.name;
  };

  // 표에서 줄 지우기 (창 안 열고)
  const removeDetailRow = async (target: string) => {
    if (details.length <= 1) {
      showAdminToast("마지막 상품은 지울 수 없어요.\n상품 자체를 감추려면 아래 [고객 노출]을 끄세요.", "warning");
      return;
    }
    const confirmed = await showAdminConfirm(
      `"${target}" 을(를) 목록에서 뺄까요?\n\n손님 화면에서는 사라지지만 이미 들어온 주문은 그대로 있습니다.`,
      { title: "상품 빼기", confirmText: "빼기", cancelText: "취소", tone: "danger" },
    );
    if (!confirmed) return;
    const result = removeDetailRowState(collectDetailState(), target);
    if (!result.ok) { showAdminToast(result.reason, "warning"); return; }
    applyDetailState(result.state);
    setDetailColorSwatches(prev=>{const next={...prev};delete next[target];return next;});
  };

  // 사진 여러 장을 한꺼번에 놓으면 → 장수만큼 줄을 만들고 파일 이름을 상품명으로 쓴다.
  //   거래처 사진이 보통 "BB-39.jpg" 처럼 코드명으로 오기 때문에 이게 제일 빠르다.
  const addRowsFromPhotoFiles = async (fileList: File[]) => {
    const files = fileList.filter((f) => f && String(f.type || "").startsWith("image/"));
    if (files.length === 0) return;
    setBulkRowBusy(true);
    const batchLabel = await noticeBatchLabel();
    try {
      for (const file of files) {
        const bare = String(file.name || "").replace(/\.[A-Za-z0-9]+$/, "").trim();
        const name = addDetailRow(bare || undefined);
        await addDetailPhotos(name, [file], { quiet: true });
      }
      showAdminToast(`사진 ${files.length}장으로 상품 ${files.length}줄을 만들었어요${batchLabel}.\n가격만 채우고 저장하세요.`, "success");
    } finally {
      setBulkRowBusy(false);
    }
  };

  const deleteBrandDetail = async () => {
    if (!brandDetailEditDraft) return;

    const target = brandDetailEditDraft.originalName;

    if (details.length <= 1) {
      showAdminToast(
        "마지막 세부상품은 삭제할 수 없어요.\n대표상품 자체의 숨김 기능을 사용해주세요.",
        "warning",
      );
      return;
    }

    const ok = await showAdminConfirm(
      `"${target}" 세부상품을 삭제할까요?\n\n고객 상품선택에서는 제거되지만 기존 주문내역은 삭제하지 않습니다.\n등록된 원본 사진 파일도 안전을 위해 물리 삭제하지 않습니다.`,
      {
        title: "세부상품 삭제",
        confirmText: "삭제",
        cancelText: "취소",
        tone: "danger",
      },
    );

    if (!ok) return;

    const removeKey = <T,>(source: Record<string, T>) => {
      const next = { ...source };
      delete next[target];
      return next;
    };

    setDetailText(details.filter((name) => name !== target).join(", "));
    setDetailPlus((prev) => removeKey(prev));
    setDetailPhotos((prev) => removeKey(prev));
    setBrandGroupDetailPhotoSets((prev) => removeKey(prev));
    setBrandGroupDetailCategories((prev) => removeKey(prev));
    setBrandGroupDetailOptions((prev) => removeKey(prev));
    setBrandGroupDetailInfo((prev) => removeKey(prev));
    setDetailColorSwatches((prev) => removeKey(prev));
    setDiscountDisplay(prev=>({...prev,details:removeKey(prev.details||{})}));
    setDetailHidden((prev) => prev.filter((name) => name !== target));
    setVariantRows((prev) => prev.filter((row) => row.detail !== target));
    setBrandDetailEditDraft(null);

    showAdminToast(
      `"${target}" 삭제 내용을 편집화면에 반영했습니다.\n상품 수정창 아래의 '저장' 버튼을 눌러야 최종 반영됩니다.`,
      "warning",
    );
  };

  // 세부상품별로 조합 행을 묶어서 보여주기 위한 그룹 (세부상품 미사용이면 단일 그룹)
  const variantGroups = useMemo(() => {
    if (details.length === 0) return [{ detail: "", rows: resolvedVariantRows }];
    return details.map((detail) => ({ detail, rows: resolvedVariantRows.filter((row) => row.detail === detail) }));
  }, [details, resolvedVariantRows]);

  const resetForm = () => {
    setColorSwatches({});
    setDetailColorSwatches({});
    setCategory("");
    setCustomerCategoryVisible(true);
    setProductName("");
    setPriceText("");
    setCostText("");
    setShippingType("normal");
    setIsVisible(true);
    setIsPinned(false);
    setCoverImages([]);
    setDetailImages([]);
    setColorText("");
    setSizeText("");
    setStockMode("total");
    setTotalStockText("0");
    setVariantRows([]);
    setDescription("");
    setSpecChipsText("");
    // [2026-09-22] 새 상품은 «기본값 따름» — 등록할 때마다 고를 필요가 없다
    // [51 2026-10-20] 바로구매는 상품 등록 버튼 2개로 하나 — 새 상품 기본 = 「방송 접수 후 구매」
    setOrderNoticeMode("live_only");
    setOrderNoticeCustom("");
    setFreeProductEnabled(false);
    setStockManagementEnabled(false); // [2026-09-03 사장님 지시] 새 상품 폼 초기화도 기본 OFF
    setCustomerDetailInputEnabled(false);
    setCustomInputEnabled(false);
    setCustomInputLabel("");
    setDetailText("");
    setDetailLabel(DETAIL_LABEL_FIXED);
    setDetailPlus({});
    setDetailHidden([]);
    setDetailPhotos({});
    setBrandGroupDetailPhotoSets({});
    setBrandGroupDetailCategories({});
    setBrandGroupDetailOptions({});
    setBrandGroupDetailInfo({});
    setDiscountDisplay({ enabled: false, original_price: 0, details: {} });
    setBrandDetailEditDraft(null);
    setBrandDetailSearch("");
    setBrandDetailCategoryFilter("전체");
    setFormTouched(false);
    setLegacyComboLoaded(false);
    setBrandKoText("");
    setBrandEnText("");
    setBulkStockText("10");
  };

  const saveProduct = async () => {
    const wasPinned = pickBoolean(initialProduct, ["is_pinned", "pinned"], false);
    const previousPinnedAt = pickString(initialProduct, ["pinned_at"], "");
    const nextPinnedAt = isPinned
      ? wasPinned
        ? previousPinnedAt || new Date().toISOString()
        : new Date().toISOString()
      : null;

    const name = productName.trim();
    // [무료나눔] 켜져 있으면 가격 0 고정(입력값 무시) — 0원 제출 허용은 note.free_product 플래그로 판별
    const price = freeProductEnabled ? 0 : moneyNumber(priceText);
    if(!brandGroupActive&&discountDisplay.enabled&&!resolveProductDiscount({discount_display:discountDisplay},price)){
      showAdminToast('원래 판매가는 실제 판매가보다 큰 금액이어야 합니다.','error');return;
    }
    for(const detail of details){
      if(discountDisplay.details?.[detail]?.enabled&&!resolveProductDiscount({discount_display:discountDisplay},price+Math.max(0,Number(detailPlus[detail])||0),detail)){
        showAdminToast(`${detail}: 원래 판매가는 실제 판매가보다 큰 금액이어야 합니다.`,'error');return;
      }
    }
    // product_type: 수정은 기존 값 보존(기존 group_buy 17개 덮어쓰기 금지).
    // 신규는 방송 중이면 "broadcast"(방송상품), 방송 OFF면 "group_buy"(상시판매)로 등록 → 방송 안 해도 상품 등록 가능.
    const resolvedProductType = isEditMode
      ? pickString(initialProduct, ["product_type", "type"], "broadcast") || "broadcast"
      : activeBroadcastId
        ? "broadcast"
        : "group_buy";

    if (!name) {
      setNameError(true);
      return;
    }

    if (price < 0) {
      showAdminToast("판매가를 입력해주세요.", "error");
      return;
    }

    if (resolvedProductType === "broadcast" && !activeBroadcastId && !isEditMode) {
      showAdminToast("방송상품은 방송 시작 후 등록할 수 있습니다.", "error");
      return;
    }

    // [2026-08-10 옵션 통합] 축 검증
    const detailActive = details.length > 0;
    const exposedDetails = details.filter((name) => !detailHidden.includes(name));

    if (detailActive && exposedDetails.length === 0) {
      showAdminToast("모든 세부상품이 숨김 상태예요. 최소 1개는 노출을 켜주세요.\n(상품 자체를 숨기려면 아래 '고객 노출'을 꺼주세요)", "error");
      return;
    }

    // 3단(세부상품+색상)일 때는 두 값을 " / "로 합쳐 재고 키를 만든다 → 값 안에 "/"가 있으면 키가 깨진다.
    if (detailActive && colors.length > 0) {
      const bad = [...details, ...colors].find((v) => v.includes("/"));
      if (bad) {
        showAdminToast(`옵션 값에 "/" 를 쓸 수 없어요: ${bad}\n(세부상품과 색상을 함께 쓰면 "세부상품 / 색상"으로 재고를 관리해서 충돌합니다)`, "error");
        return;
      }
    }

    // [2026-12-08 사장님 「숫자 넣으면 그게 재고 — 하나로」] 재고관리 스위치를 없앴으므로 «꺼져 있는데 숫자 남음» 확인창도 뺌(꺼진 상품은 «남은 수량» 칸만 씀).

    // [2026-08-29] 브랜드 묶음으로 켜두고 세부상품을 하나도 안 만들면
    //   손님 화면에 "고를 게 없는 브랜드 카드"만 뜬다. 저장 전에 막는다.
    if (brandGroupNew && details.length === 0) {
      showAdminToast(
        "브랜드 묶음 상품은 세부상품이 1개 이상 있어야 합니다.\n\n아래 [세부상품 관리]의 [＋ 세부상품 추가]로 먼저 만들어 주세요.",
        "error",
      );
      return;
    }

    setSaving(true);

    try {
      // [2026-08-10 옵션 통합] 저장 키는 항상 (color, size) 2칸 — 3단이면 color 칸에 "세부상품 / 색상"이 이미 합쳐져 있다.
      //   축1(세부상품만)·축2(색상+사이즈)는 기존과 완전히 동일한 형태로 저장된다(회귀 0).
      const limitSavedAt = new Date().toISOString();
      const variantStockPayload = resolvedVariantRows.map((row) => ({
        color: row.color,
        size: row.size,
        stock: Number(row.stock || 0),
        manual_soldout: row.manual_soldout === true,
        ...(typeof row.limit_qty === "number" && row.limit_qty >= 0 ? (() => {
          const qty = Math.floor(row.limit_qty);
          const before = limitLoadedRef.current[limitKeyOf(row.color, row.size)];
          const at = limitEditedKeys[limitKeyOf(row.color, row.size)] ? limitSavedAt : before && before.qty === qty ? before.at : limitSavedAt;
          return at ? { limit_qty: qty, limit_qty_at: at } : { limit_qty: qty };
        })() : {}),
      }));

      // 축 정의는 "세부상품 + (색상 또는 사이즈)" 3단 이상일 때만 기록 →
      //   기존 축1·축2 상품의 note 키 구성이 지금과 100% 동일하게 유지된다.
      const brandColors = unique(Object.values(brandGroupDetailOptions).flatMap((config) => config.colors || []));
      const brandSizes = unique(Object.values(brandGroupDetailOptions).flatMap((config) => config.sizes || []));
      const needAxes = detailActive && (brandGroupActive || colors.length > 0 || sizes.length > 0);
      const optionAxesPayload = needAxes
        ? [
            { key: "detail" as const, label: detailLabel, values: details },
            ...((brandGroupActive ? brandColors : colors).length > 0 ? [{ key: "color" as const, label: "색상", values: brandGroupActive ? brandColors : colors }] : []),
            ...((brandGroupActive ? brandSizes : sizes).length > 0 ? [{ key: "size" as const, label: "사이즈", values: brandGroupActive ? brandSizes : sizes }] : []),
          ]
        : null;

      // 브랜드 대표상품의 엑셀 전용 구조는 일반 수정폼에서 새로 만들 수 없는 데이터다.
      // 수정 저장 시 세부상품별 옵션·다중사진·가져오기 식별자를 반드시 보존한다.
      const preservedBrandNote = brandGroupActive
        ? {
            brand_group: {
              ...(initialProductNote?.brand_group || {}),
              // [2026-08-29] 폼에서 새로 만드는 브랜드 묶음도 엑셀로 만든 것과 같은 형태로 저장한다.
              enabled: true,
              brand_ko: normalizeBrandKorean(String(initialProductNote?.brand_group?.brand_ko || effectiveBrandKo || name)),
              ...(effectiveBrandEn ? { brand_en: effectiveBrandEn } : {}),
              detail_categories: brandGroupDetailCategories,
              detail_options: brandGroupDetailOptions,
              detail_info: brandGroupDetailInfo,
            },
            detail_photo_sets: brandGroupDetailPhotoSets,
            // [2026-08-29] 같은 디자인 묶기는 사장님 지시로 되돌렸다.
            //   여기서 design_groups 를 다시 넣지 않으므로, 이 상품을 한 번 저장하면
            //   예전에 남아 있던 묶음 데이터도 함께 사라진다(추가 작업 불필요).
            ...(initialProductNote?.import_batch ? { import_batch: initialProductNote.import_batch } : {}),
            ...(initialProductNote?.vendor_code ? { vendor_code: initialProductNote.vendor_code } : {}),
            ...(initialProductNote?.import_source ? { import_source: initialProductNote.import_source } : {}),
          }
        : {};

      const productNote = JSON.stringify({
        discount_display:discountDisplay,
        ...preservedBrandNote,
        ...((linkedBrandParent || initialProductNote?.linked_detail_info) ? {linked_detail_info:{mode:linkedInfoMode,chips:normalizeDetailChips(specChipsText.split(/[,\n]/)),description:normalizeTextareaText(description)}} : {}),
        stock_mode: stockMode,
        stock_variants: variantStockPayload,
        stock_management_enabled: stockManagementEnabled,
        purchase_limit_enabled: purchaseLimitEnabled,
        purchase_limit_qty: purchaseLimitEnabled ? Math.max(1, Number(purchaseLimitText) || 1) : 0,
        // [2026-09-22] 이 상품만의 주문 안내 문구. «기본값 따름»이면 키를 안 만든다(기존 note 구성 무변화)
        ...(orderNoticeMode !== "inherit"
          ? {
              order_notice_mode: orderNoticeMode,
              ...(orderNoticeMode === "custom" ? { order_notice_custom: orderNoticeCustom.trim().slice(0, PRODUCT_NOTICE_MAX_LEN) } : {}),
            }
          : {}),
        registered_order_enabled: registeredOrderEnabled,
        // 고객 세부상품명 직접입력은 일반 상품 전용.
        // 기존 세부상품 조합형/브랜드 대표상품은 product_name이 재고 식별자라 저장 단계에서도 강제로 OFF한다.
        customer_detail_input_enabled: !detailActive && !brandGroupActive && customerDetailInputEnabled,
        // [조합형] 직접입력 추천 제외(추가금 누락 방지) / [무료나눔] 추천 제외(직접입력 경로는 0원 금지 정책이라 혼선 방지)
        name_suggestion_enabled: detailActive || freeProductEnabled ? false : nameSuggestionEnabled,
        suggestion_keywords: suggestionKeywordsText
          .split(",")
          .map((keyword) => keyword.trim())
          .filter(Boolean),
        category: category.trim(),
        customer_category_visible: customerCategoryVisible,
        free_product: freeProductEnabled,
        // [a2-3] 원가 — 넣었을 때만 키 생성. 브랜드 부모의 cost_by_detail 은 폼에 칸이 없어 있던 그대로 보존
        ...(moneyNumber(costText) > 0 ? { cost_price: moneyNumber(costText) } : {}),
        ...(initialProductNote?.cost_by_detail && typeof initialProductNote.cost_by_detail === "object" ? { cost_by_detail: initialProductNote.cost_by_detail } : {}),
        ...(effectiveCustomInputLabel ? { custom_input_label: effectiveCustomInputLabel } : {}),
        ...(comingSoon ? { coming_soon: true } : {}),
        // [2026-09-20] 한눈에 정보 칩 — 비어 있으면 키 생략(기존 상품 note 구성 무변화)
        ...(() => {
          const chips = normalizeSpecChips(specChipsText);
          return chips.length > 0 ? { spec_chips: chips } : {};
        })(),
        // [2026-09-20] 사이즈 실측표는 폼에 입력칸이 없어 재저장 때 지워지던 문제 → 있던 그대로 보존(표시 전용)
        ...(initialProductNote?.size_charts && typeof initialProductNote.size_charts === "object" ? { size_charts: initialProductNote.size_charts } : {}),
        ...(() => {
          const kept = retainColorSwatches(colorSwatches, brandGroupActive ? brandColors : colors);
          const scoped = Object.fromEntries(details.filter(name=>Object.hasOwn(detailColorSwatches,name)).map(name=>[name,retainColorSwatches(detailColorSwatches[name],brandGroupActive ? brandGroupDetailOptions[name]?.colors || [] : colors)]));
          return {...(Object.keys(kept).length ? {color_swatches:kept} : {}),...(Object.keys(scoped).length ? {detail_color_swatches:scoped} : {})};
        })(),
        // [2026-09-03] 색상별 사진 — 실제로 사진 넣은 색상만, 지금 색상 목록에 남아 있는 것만 저장(없으면 키 생략)
        ...(() => {
          const keptColorPhotos = Object.fromEntries(
            colors.filter((c) => c !== "없음" && colorPhotos[c]).map((c) => [c, colorPhotos[c]]),
          );
          return Object.keys(keptColorPhotos).length > 0 ? { color_photos: keptColorPhotos } : {};
        })(),
        ...(detailActive
          ? {
              combo_mode: true,
              option_label: detailLabel,
              option_pricing: Object.fromEntries(
                details.map((name) => [name, Math.max(0, Math.floor(Number(String(detailPlus[name] ?? "0").replace(/[^0-9]/g, "")) || 0))]),
              ),
              combo_hidden: details.filter((name) => detailHidden.includes(name)),
              // [2026-08-11] 세부상품별 대표사진 — 실제로 사진을 넣은 것만 저장(없으면 키 자체를 안 만듦)
              ...(details.some((name) => detailPhotos[name])
                ? { detail_photos: Object.fromEntries(details.filter((name) => detailPhotos[name]).map((name) => [name, detailPhotos[name]])) }
                : {}),
            }
          : {}),
        ...(optionAxesPayload ? { option_axes: optionAxesPayload, combo_detail_values: exposedDetails } : {}),
        // [2026-10-27] 옵션 이름만 바꾼 기록 — 옛 이름 주문을 고치거나 취소할 때 재고 RPC 가 지금 이름 줄을 찾는다(없으면 키 생략)
        ...(() => {
          const renames = mergeOptionRenames(
            (initialProductNote as { option_renames?: unknown } | null)?.option_renames,
            isEditMode ? detectOptionRenames(initialProductNote?.stock_variants || [], variantStockPayload) : [],
            variantStockPayload,
          );
          return renames.length > 0 ? { option_renames: renames } : {};
        })(),
      });

      // [2026-09-03] 새 상품 + 뱃지 미선택 → ⚡특가/💖루루픽 중 «랜덤 1개» 자동으로 붙이던 것 — 삭제.
      // [2026-09-20 사장님 승인] 뺀 이유 둘
      //   ① 랜덤 「특가」는 실제로 할인한 게 아닌데 특가라고 붙는 것이라 «거짓 표시»다.
      //      표시광고법 「거짓·과장」(사실과 다르게 표시) — 시정조치·과징금 +
      //      2년 이하 징역 또는 1억 5천만원 이하 벌금. 다크패턴 규제도 2025-02-14 시행 중.
      //      손님이 한 번 눈치채면 「N개 남음」(실재고) 같은 진짜 배지까지 안 믿게 된다.
      //   ② 랜덤 「💖루루픽」은 «사장님이 직접 고른 상품»이라는 뜻을 희석한다.
      //      판매 상위 3%는 이제 「베스트」가 맡으므로 역할도 겹친다.
      //   그리고 이제 배지를 하나도 안 골라도 자동으로 붙는 게 8종이라 카드가 비지 않는다
      //   (신상 30일 · 무료배송 · N개 남음 · 여러 명이 담는 중 · 베스트 · 인기 · 급상승 · 재구매).
      //   → 사장님이 «고른 것»만 저장한다. 안 고르면 빈 배열 그대로.
      const resolvedBadgeTypes = badgeTypes;

      const payload: Record<string, unknown> = {
        product_name: name,
        price,
        stock: totalStock,
        status: isVisible ? "판매중" : "숨김",
        product_type: resolvedProductType,
        badge_types: resolvedBadgeTypes,
        badge_type: resolvedBadgeTypes[0] ?? null,
        shipping_type: shippingType,
        combine_shipping: shippingType === "vendor" ? "N" : "Y",
        sort_order: 0,
        is_pinned: isPinned,
        pinned_at: nextPinnedAt,
        // 브랜드 대표 썸네일은 화면에서 워드마크로 대체하되, 기존 상품사진 URL은 다른 화면과의 호환을 위해 보존한다.
        image_url: coverImages[0] || null,
        // color_options: 3단이면 "색상" 목록, 세부상품만 쓰면 노출 세부상품명(= 기존 조합형과 동일)
        color_options: brandGroupActive
          ? exposedDetails
          : (detailActive && colors.length === 0 ? exposedDetails : colors),
        size_options: brandGroupActive ? brandSizes : sizes,
        color_option_enabled: brandGroupActive ? true : (detailActive ? true : colors.length > 0),
        size_option_enabled: brandGroupActive
          ? brandSizes.some((value) => value !== "없음")
          : sizes.length > 0,
        product_description: normalizeTextareaText(description).trim() || null,
        // 브랜드 대표상품은 이 배열에 전체 세부사진이 함께 들어 있다. 일반폼의 5장 제한으로 잘라 저장하지 않는다.
        detail_image_urls: brandGroupActive
          ? Array.from(new Set(Object.values(brandGroupDetailPhotoSets).flat().filter(Boolean)))
          : detailImages,
        is_visible: isVisible,
        is_soldout: false,
        product_note: productNote,
      };

      const result = isEditMode
        ? await updateProductSchemaSafe(editingProductId, payload, String(initialProduct?.__catalog_edit_version ?? ''))
        : await insertProductSchemaSafe(payload);

      const productId = result.data?.id;

      if (!isEditMode && resolvedProductType === "broadcast" && activeBroadcastId && productId) {
        const { error: linkError } = await adminCatalogWrite({
          table: "broadcast_products",
          op: "insert",
          values: {
            broadcast_id: activeBroadcastId,
            product_id: productId,
            sort_order: 0,
          },
        });

        if (linkError) {
          showAdminToast(
            "상품은 저장됐지만 방송 연결은 실패했습니다.\n\n" + linkError.message,
            "error",
          );
        }
      }

      const savedRenames = detailRenamesRef.current.splice(0);
      if (isEditMode && savedRenames.length > 0) {
        // [2026-11-09] 상품 창의 줄 체크(옛 이름 키)도 새 이름으로 따라가게 — 상품은 이미 저장됐으니 API 결과와 무관하게 알림
        window.dispatchEvent(new CustomEvent("ruru-widget-rotation-renamed", { detail: { productId: String(editingProductId ?? ""), renames: savedRenames } }));
        // 순환 목록 이름 맞추기 — 실패해도 상품 저장은 이미 끝남(안내만).
        try {
          const res = await fetch("/api/admin-live/widget-library", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "renameRotationDetail", productId: editingProductId, renames: savedRenames }),
          });
          if (!res.ok) throw new Error(String(res.status));
          window.dispatchEvent(new Event("ruru-widget-rotation-updated"));
        } catch {
          showAdminToast("상품은 저장됐어요. 위젯 순환 목록의 바뀐 이름은 맞추지 못했어요 — 순환에서 다시 체크해 주세요.", "warning");
        }
      }

      window.dispatchEvent(new Event("ruru-live-product-updated"));

      if (result.removedColumns.length > 0) {
        showAdminToast(
          `상품 저장 완료\n\nDB에 없는 선택 컬럼은 제외됐습니다: ${result.removedColumns.join(", ")}`,
          "success",
        );
      } else {
        showAdminToast(isEditMode ? "상품 수정 완료" : "상품 저장 완료", "success");
      }

      if (!isEditMode) {
        resetForm();
      }

      onClose?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : "상품 저장 실패";
      showAdminToast("상품 저장 실패\n\n" + message, "error");
    } finally {
      setSaving(false);
    }
  };

  const choiceButton = "h-9 rounded-xl px-3.5 text-[12px] font-black transition active:scale-[0.98]";
  const inactiveChoice = "bg-surface-3 text-ink-soft hover:opacity-90";

  // 카테고리 칩: 기본(신발/의류/잡화) + 직접 추가한 것 + (수정 모드 등) 현재값이 커스텀이면 포함
  const PRESET_CATEGORIES = ["신발", "의류", "잡화"];
  const categoryChips = Array.from(
    new Set([
      ...PRESET_CATEGORIES,
      ...customCategories,
      ...(category && !PRESET_CATEGORIES.includes(category) ? [category] : []),
    ]),
  ).sort((a, b) => a.localeCompare(b, "ko", { numeric: true }));
  const confirmAddCategory = () => {
    const name = newCategoryText.trim();
    if (!name) return;
    if (!PRESET_CATEGORIES.includes(name)) {
      setCustomCategories((prev) => Array.from(new Set([...prev, name])));
    }
    setCategory(name);
    setNewCategoryText("");
    setAddingCategory(false);
  };
  const removeCustomCategory = (c: string) => {
    setCustomCategories((prev) => prev.filter((x) => x !== c));
    setCategory((cur) => (cur === c ? "" : cur));
  };

  // === ruru-product-form-mockup.html 스타일 1:1 ===
  const sectionLabel: CSSProperties = { fontSize: "12px", fontWeight: 500, color: "var(--color-ink-mute)", marginBottom: "6px" };
  const fieldLabel: CSSProperties = { display: "block", fontSize: "12px", color: "var(--color-ink-mute)", fontWeight: 500, marginBottom: "4px" };
  const fieldInput: CSSProperties = { width: "100%", fontSize: "13px", padding: "8px 12px", border: "1px solid var(--color-line)", borderRadius: "8px", background: "var(--color-surface)", color: "var(--color-ink)", outline: "none" };
  // [2026-09-20] «자세히» 안이 10덩어리 한 줄로 쏟아져 어디가 어디인지 안 보였다.
  //   접는 단계를 또 만들면 3단이 되어 더 헷갈리므로(NN/g: 2단계 초과 금지),
  //   «제목 줄»로 눈으로만 묶는다. 칸·동작은 하나도 안 바뀐다.
  const groupTitle = (no: string, text: string, hint: string) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: "6px", margin: "20px 0 8px", paddingBottom: "6px", borderBottom: "2px solid var(--color-rose-line)" }}>
      <span style={{ fontSize: "12px", fontWeight: 900, color: "var(--color-rose-deep)" }}>{no} {text}</span>
      <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)" }}>{hint}</span>
    </div>
  );

  const optRow: CSSProperties = { display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" };
  const optLabel: CSSProperties = { fontSize: "13px", color: "var(--color-ink)", minWidth: "36px" };
  const optInput: CSSProperties = { flex: 1, fontSize: "13px", padding: "6px 8px", border: "1px solid var(--color-line)", borderRadius: "8px", background: "var(--color-surface)", outline: "none" };
  const togglePill = (kind: "on-select" | "on-input" | "off"): CSSProperties => ({
    padding: "4px 8px",
    borderRadius: "20px",
    fontSize: "11px",
    fontWeight: 500,
    cursor: "pointer",
    border: "none",
    ...(kind === "on-select"
      ? { background: "var(--color-ok-bg)", color: "var(--color-ok-tx)" }
      : kind === "on-input"
        ? { background: "var(--color-info-bg)", color: "var(--color-info-tx)" }
        : { background: "var(--color-line-soft)", color: "var(--color-ink-mute)" }),
  });
  const presetTag = (sel: boolean): CSSProperties => ({ padding: "4px 8px", borderRadius: "8px", fontSize: "11px", background: sel ? "var(--color-rose-deep)" : "var(--color-warn-bg)", color: sel ? "#fff" : "var(--color-warn-tx)", cursor: "pointer", border: "none" });
  const toggleRow: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 0", borderTop: "1px solid var(--color-line)" };
  const tgStyle = (on: boolean): CSSProperties => ({ width: "40px", height: "22px", borderRadius: "12px", background: on ? "var(--color-ok-tx)" : "var(--color-line)", position: "relative", cursor: "pointer", flexShrink: 0 });
  const tgKnob = (on: boolean): CSSProperties => ({ position: "absolute", width: "18px", height: "18px", background: "var(--color-surface)", borderRadius: "50%", top: "2px", ...(on ? { right: "2px" } : { left: "2px" }) });

  // [2026-10-21 a2-2] 재고 입력 격자 — 기존 화면(아래 optionStockSection)과 새 배치(?preview=a2)가 «같은 JSX»를 쓴다. 계산·핸들러 무변경, 자리만 옮김.
  const stockGrid = (
              stockManagementEnabled || stockMode === "option" ? (
                stockMode === "option" ? (
                  <div style={{ marginTop: "8px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                      <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-ink)" }}>조합 {resolvedVariantRows.length}개</span>
                      {stockManagementEnabled ? <span style={{ fontSize: "12px", color: "var(--color-ink-mute)", display: "flex", alignItems: "center", gap: "4px" }}>
                        전체
                        <input style={{ fontSize: "12px", padding: "4px 6px", border: "1px solid var(--color-line)", borderRadius: "4px", textAlign: "right", width: "46px" }} type="text" inputMode="numeric" value={bulkStockText} onFocus={(e) => { const t = e.currentTarget; requestAnimationFrame(() => t.select()); }} onChange={(e) => setBulkStockText(e.target.value.replace(/[^0-9]/g, ""))} />
                        개
                        <button type="button" onClick={applyBulkStock} style={{ border: "1.5px dashed var(--color-rose-deep)", background: "var(--color-surface)", color: "var(--color-rose-deep)", fontSize: "12px", fontWeight: 800, borderRadius: "8px", padding: "4px 8px", cursor: "pointer" }}>일괄적용</button>
                      </span> : <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>남은 수량 칸: 비우면 무제한 · 숫자를 넣으면 지금부터 그만큼만 판매</span>}
                    </div>

                    <div style={{ background: "var(--color-surface-2)", borderRadius: "8px", padding: "8px", maxHeight: "260px", overflowY: "auto", border: "1px solid var(--color-line)" }}>
                      {variantGroups.map((group) => (
                        <div key={`grp-${group.detail || "__none__"}`} style={{ marginBottom: "4px" }}>
                          {group.detail ? (
                            <div style={{ display: "grid", gridTemplateColumns: "36px 1fr 100px 34px", gap: "6px", alignItems: "center", background: "var(--color-rose-soft)", borderRadius: "8px", padding: "4px 8px", marginBottom: "4px" }}>
                              {/* [2026-08-11] 세부상품별 대표사진 — 손님이 종류 고를 때 사진으로 구분 (스마트스토어·쿠팡의 옵션별 이미지와 동일 개념) */}
                              <button
                                type="button"
                                onClick={() => pickDetailPhoto(group.detail)}
                                title={detailPhotos[group.detail] ? "사진 바꾸기 (우클릭하면 삭제)" : "이 세부상품 사진 넣기"}
                                onContextMenu={(e) => {
                                  // [2026-08-29] 예전에는 우클릭하면 확인 없이 바로 지워져서 실수로 날아갔다.
                                  e.preventDefault();
                                  if (!detailPhotos[group.detail]) return;
                                  void (async () => {
                                    const ok = await showAdminConfirm(`"${group.detail}" 대표사진을 뺄까요?`, { title: "세부상품 사진 빼기", confirmText: "빼기", cancelText: "취소", tone: "danger" });
                                    if (ok) removeDetailPhoto(group.detail);
                                  })();
                                }}
                                style={{ width: "36px", height: "36px", borderRadius: "8px", border: detailPhotos[group.detail] ? "none" : "1.5px dashed var(--color-rose-line)", background: detailPhotos[group.detail] ? `center/cover no-repeat url(${JSON.stringify(resolveProductImageUrl(detailPhotos[group.detail]))})` : "var(--color-surface)", cursor: "pointer", padding: 0, fontSize: "14px", fontWeight: 800, color: "var(--color-rose-line)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden" }}
                              >
                                {detailPhotoUploading === group.detail ? "…" : detailPhotos[group.detail] ? "" : "＋"}
                              </button>
                              <span style={{ minWidth: 0, opacity: detailHidden.includes(group.detail) ? 0.5 : 1 }}>
                                <span style={{ display: "block", fontSize: "12px", fontWeight: 800, color: "var(--color-rose-deep)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {group.detail}
                                </span>
                                {/* [2026-08-29 사장님 요청] 추가금만 보이면 실제로 얼마에 팔리는지 모른 채 등록하게 된다.
                                    실제 판매가 = 대표가 + 추가금 (엑셀 대량등록 화면과 같은 기준) */}
                                {(() => {
                                  const realPrice = moneyNumber(priceText) + Math.max(0, Number(detailPlus[group.detail]) || 0);
                                  if (realPrice <= 0) return null;
                                  return (
                                    <span style={{ display: "block", marginTop: "1px", fontSize: "12px", fontWeight: 900, color: "var(--color-ok-tx)" }}>
                                      판매가 {realPrice.toLocaleString("ko-KR")}원
                                    </span>
                                  );
                                })()}
                              </span>
                              {/* [2026-08-29 개선 A] 예전에는 "추가금"만 넣어서 실제로 얼마에 팔리는지
                                  머릿속으로 더해야 했다. → 팔 금액을 그대로 넣고, 추가금은 시스템이 역산한다.
                                  저장되는 값·계산식은 예전과 동일(실제가 = 대표가 + 추가금). */}
                              {(() => {
                                const base = moneyNumber(priceText);
                                const plusNow = Math.max(0, Number(detailPlus[group.detail]) || 0);
                                const draft = salePriceDraft[group.detail];
                                const shown = draft !== undefined
                                  ? formatNumberWithComma(draft)
                                  : (detailPlus[group.detail] === "" ? "" : formatNumberWithComma(String(base + plusNow)));
                                const typedNum = Number(String(draft ?? "").replace(/[^0-9]/g, "")) || 0;
                                const tooLow = draft !== undefined && String(draft).trim() !== "" && typedNum < base;
                                return (
                                  <span style={{ display: "flex", flexDirection: "column", gap: "1px" }}>
                                    <input
                                      style={{ fontSize: "11px", padding: "4px 6px", border: `1px solid ${tooLow ? "var(--color-danger-tx)" : "var(--color-rose-line)"}`, borderRadius: "4px", textAlign: "right", width: "100%", background: "var(--color-surface)", fontWeight: 800 }}
                                      type="text" inputMode="numeric" placeholder="판매가"
                                      title="손님이 실제로 내는 금액. 대표가와의 차액이 추가금으로 자동 저장됩니다."
                                      value={shown}
                                      onFocus={(e) => { const t = e.currentTarget; requestAnimationFrame(() => t.select()); }}
                                      onChange={(e) => applySalePrice(group.detail, e.target.value)}
                                      onBlur={() => clearSalePriceDraft(group.detail)}
                                    />
                                    <span style={{ fontSize: "12px", fontWeight: 800, color: tooLow ? "var(--color-danger-tx)" : "var(--color-ink-soft)", textAlign: "right", whiteSpace: "nowrap" }}>
                                      {tooLow ? "대표가보다 낮음" : `추가금 +${plusNow.toLocaleString("ko-KR")}`}
                                    </span>
                                  </span>
                                );
                              })()}
                              <button type="button" title={detailHidden.includes(group.detail) ? "숨김 — 누르면 노출" : "노출 중 — 누르면 숨김"} onClick={() => toggleDetailHidden(group.detail)} style={{ border: "1px solid var(--color-line)", background: "var(--color-surface)", cursor: "pointer", fontSize: "12px", fontWeight: 700, padding: "2px 6px", borderRadius: "8px", color: "var(--color-ink)" }}>
                                {detailHidden.includes(group.detail) ? "숨김" : "보임"}
                              </button>
                            </div>
                          ) : null}

                          {group.rows.map((row) => {
                            const displayColor = String(row.colorOnly || "").trim() === "없음" ? "" : row.colorOnly;
                            const label = [displayColor, row.size].filter(Boolean).join(" / ");
                            const heldQty = heldOf(String(row.color ?? row.colorOnly ?? ""), String(row.size ?? ""));
                            const sellable = Math.max(0, Number(row.stock || 0) - heldQty);
                            const soldOut = row.manual_soldout === true || (stockManagementEnabled && sellable <= 0);
                            return (
                              <div key={row.key} style={{ display: "grid", gridTemplateColumns: stockManagementEnabled ? "minmax(0, 1fr) 74px 70px" : "minmax(0, 1fr) 74px 70px", gap: "8px", alignItems: "center", padding: "6px 0 6px " + (group.detail ? "12px" : "2px") }}>
                                <span style={{ fontSize: "12px", color: soldOut ? "var(--color-danger-tx)" : "var(--color-ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {label || (group.detail ? "재고" : "기본")}
                                </span>
                                {stockManagementEnabled ? <input aria-label={`${label || "기본"} 재고 수량`} style={{ fontSize: "12px", padding: "4px 8px", border: "1px solid var(--color-line)", borderRadius: "8px", textAlign: "right", width: "100%" }} type="number" min={0} inputMode="numeric" value={row.stock} onFocus={(e) => { const t = e.currentTarget; requestAnimationFrame(() => t.select()); }} onChange={(e) => updateVariantStock(row.key, Math.max(0, Number(e.target.value) || 0))} /> : <input aria-label={`${[group.detail, label].filter(Boolean).join(" / ") || "기본"} 판매 가능 수량`} title="비우면 무제한 · 숫자를 넣으면 그 수량만 팔려요" placeholder="무제한" style={{ fontSize: "12px", padding: "4px 8px", border: "1px solid var(--color-line)", borderRadius: "8px", textAlign: "right", width: "100%" }} type="text" inputMode="numeric" value={(() => { if (typeof row.limit_qty !== "number") return ""; const lk = limitKeyOf(row.color, row.size); if (limitEditedKeys[lk] || !editingProductId) return String(row.limit_qty); const la = limitLoadedRef.current[lk]; const since = la && la.qty === row.limit_qty ? la.at : null; return String(Math.max(0, row.limit_qty - soldOf(String(group.detail || ""), String(row.color ?? row.colorOnly ?? ""), String(row.size ?? ""), since))); })()} onChange={(e) => { const raw = e.target.value.replace(/[^0-9]/g, ""); const next = raw === "" ? null : Math.min(9999, Number(raw)); setLimitEditedKeys((prev) => ({ ...prev, [limitKeyOf(row.color, row.size)]: true })); setVariantRows(resolvedVariantRows.map(v => v.key === row.key ? { ...v, limit_qty: next } : v)); }} />}
                                <label style={{ minHeight: "36px", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", borderRadius: "8px", background: row.manual_soldout ? "var(--color-danger-bg)" : "transparent", color: row.manual_soldout ? "var(--color-danger-tx)" : "var(--color-ink-mute)", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>
                                  <input type="checkbox" aria-label={`${[group.detail, label].filter(Boolean).join(" / ") || "기본"} 품절`} checked={row.manual_soldout === true}
                                    onChange={(e) => { const checked = e.target.checked; setVariantRows(resolvedVariantRows.map(v => v.key === row.key ? {...v, manual_soldout: checked} : v)); }}
                                    style={{ width: "16px", height: "16px", accentColor: "var(--color-danger-tx)" }} />
                                  품절
                                </label>
                                {!row.manual_soldout && stockManagementEnabled && sellable <= 0 ? <span style={{ gridColumn: "1 / -1", fontSize: "12px", color: "var(--color-danger-tx)" }}>재고 소진 · 자동 품절</span> : null}
                                {!stockManagementEnabled && typeof row.limit_qty === "number" && limitEditedKeys[limitKeyOf(row.color, row.size)] ? (
                                  <span style={{ gridColumn: "1 / -1", fontSize: "12px", color: "var(--color-ink-mute)", paddingLeft: group.detail ? "12px" : "2px" }}>저장하면 지금부터 {row.limit_qty}개 판매</span>
                                ) : null}
                                {!stockManagementEnabled && typeof row.limit_qty === "number" && editingProductId && !limitEditedKeys[limitKeyOf(row.color, row.size)] ? (() => {
                                  const limitAt = limitLoadedRef.current[limitKeyOf(row.color, row.size)];
                                  const sinceAt = limitAt && limitAt.qty === row.limit_qty ? limitAt.at : null;
                                  const sold = soldOf(String(group.detail || ""), String(row.color ?? row.colorOnly ?? ""), String(row.size ?? ""), sinceAt);
                                  const left = Math.max(0, row.limit_qty - sold - heldQty);
                                  return (
                                    <span style={{ gridColumn: "1 / -1", fontSize: "12px", fontWeight: left <= 0 ? 700 : 400, color: left <= 0 ? "var(--color-danger-tx)" : "var(--color-ink-mute)", paddingLeft: group.detail ? "12px" : "2px" }}>
                                      {left <= 0 ? `다 팔림 · 자동 품절 (처음 적은 수량 ${row.limit_qty}개 · 팔림 ${sold}개${heldQty > 0 ? ` · 담김 ${heldQty}개` : ""}) — 더 팔려면 칸에 숫자를 넣어 주세요` : `처음 적은 수량 ${row.limit_qty}개 · 팔림 ${sold}개${heldQty > 0 ? ` · 담김 ${heldQty}개(지금 판매가능 ${left}개)` : ""}`}
                                    </span>
                                  );
                                })() : null}
                                {stockManagementEnabled && heldQty > 0 ? (
                                  <span style={{ gridColumn: "1 / -1", marginTop: "1px", fontSize: "12px", fontWeight: 700, color: "var(--color-warn-tx)", paddingLeft: group.detail ? "12px" : "2px" }}>
                                    담김 {heldQty}개 · 지금 판매가능 <b style={{ color: sellable > 0 ? "var(--color-ok-tx)" : "var(--color-danger-tx)" }}>{sellable}개</b>
                                  </span>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>

                    {stockManagementEnabled ? <div style={{ marginTop: "6px", fontSize: "12px", color: "var(--color-ink-mute)", display: "flex", justifyContent: "space-between" }}>
                      <span>
                        실재고 <b style={{ color: "var(--color-ink)" }}>{totalStock.toLocaleString("ko-KR")}</b>개
                        {heldTotal > 0 ? <> · 담김 <b style={{ color: "var(--color-warn-tx)" }}>{heldTotal}</b>개 · 판매가능 <b style={{ color: "var(--color-ok-tx)" }}>{Math.max(0, totalStock - heldTotal).toLocaleString("ko-KR")}</b>개</> : null}
                      </span>
                      <span>{resolvedVariantRows.filter((row) => Number(row.stock || 0) <= 0).length > 0 ? `품절 ${resolvedVariantRows.filter((row) => Number(row.stock || 0) <= 0).length}개` : ""}</span>
                    </div> : null}
                  </div>
                ) : (
                  <div style={{ background: "var(--color-surface-2)", borderRadius: "8px", padding: "8px", marginTop: "8px", display: "flex", alignItems: "center", gap: "8px", border: "1px solid var(--color-line)" }}>
                    <span style={{ fontSize: "12px", color: "var(--color-ink)", flex: 1 }}>총 재고 수량</span>
                    <input style={{ fontSize: "12px", padding: "4px 8px", border: "1px solid var(--color-line)", borderRadius: "8px", textAlign: "right", width: "80px" }} type="number" min={0} inputMode="numeric" value={totalStockText} onFocus={(e) => { const t = e.currentTarget; requestAnimationFrame(() => t.select()); }} onChange={(e) => setTotalStockText(e.target.value)} />
                    <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>개</span>
                    {heldTotal > 0 ? (
                      <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-warn-tx)", whiteSpace: "nowrap" }}>담김 {heldTotal} · 판매가능 {Math.max(0, (Number(totalStockText) || 0) - heldTotal)}</span>
                    ) : null}
                  </div>
                )
              ) : null
  );

  // [2026-09-03 재설계] 옵션·세부상품·재고 섹션 — 단품에선 원래 자리, 묶음에선 브랜드 이름 바로 아래(주인공)로.
  const optionStockSection = (
          <div style={{ marginBottom: "12px" }}>
            <div style={{ border: "1px solid var(--color-line)", borderRadius: "8px", padding: "12px", background: "var(--color-surface-2)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>
                  {brandGroupActive
                    ? <>세부상품 <span style={{ color: "var(--color-rose-deep)", fontWeight: 800 }}>{details.length}개</span></>
                    : <>옵션 <span style={{ color: "var(--color-rose-deep)", fontWeight: 800 }}>{usedAxisCount > 0 ? `${usedAxisCount}단` : "없음"}</span></>}
                </span>
                <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>{brandGroupActive ? "색상·사이즈·가격은 세부상품마다 따로" : "값을 쓰면 손님이 골라요"}</span>
              </div>

              {/* 슬롯 1 — 옛 조합형(세부상품 텍스트 축) — 그런 상품을 수정할 때만 보인다. 새 상품은 아래 [＋ 세부상품 추가]로 */}
              <div style={brandGroupActive || !legacyComboLoaded ? { ...optRow, display: "none" } : optRow}>
                <span style={optLabel}>세부상품</span>
                <input style={optInput} type="text" placeholder="A-1, A-2, A-3 (쉼표로 구분)" value={detailText} onChange={(e) => { setFormTouched(true); setDetailText(e.target.value); }} />
                {!detailText.trim() ? <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)", whiteSpace: "nowrap" }}>사용 안 함</span> : null}
              </div>

              {/* 슬롯 2 — 색상 */}
              <div style={brandGroupActive ? { ...optRow, display: "none" } : optRow}>
                <span style={optLabel}>색상</span>
                {/* [2026-09-20 사장님] 「안 써요」일 땐 「없음」 글자 대신 «기본»으로 — 저장값은 기존 그대로("없음" = 재고 키라 못 바꿈). 누르면 색상 입력으로 */}
                {effectiveCustomInputLabel && realColors.length === 0 ? (
                  <>
                    <span style={{ ...optInput, background: "var(--color-surface-2)", color: "var(--color-ink-mute)" }}>사용 안 함 — 아래 고객 직접입력칸을 사용합니다</span>
                    <button type="button" aria-label="색상 사용 안 함" aria-pressed={true} disabled style={{ border: "1px solid var(--color-rose-deep)", borderRadius: "999px", padding: "8px 12px", color: "var(--color-rose-deep)", background: "var(--color-rose-light)" }}>안 써요</button>
                  </>
                ) : <>
                {splitOptions(colorText).length > 0 && splitOptions(colorText).every((x) => x === "없음") ? (
                  <button type="button" onClick={() => { setFormTouched(true); setColorText(""); }} title="누르면 색상을 넣을 수 있어요" style={{ ...optInput, textAlign: "left", cursor: "pointer", background: "var(--color-surface-2)", color: "var(--color-ink)", fontWeight: 800 }}>
                    기본 <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)" }}>— 색상 하나뿐 · 손님이 고를 게 없어요</span>
                  </button>
                ) : (
                  <input style={optInput} type="text" placeholder="화이트, 블랙, 베이지" value={colorText} onChange={(e) => setColorText(e.target.value)} />
                )}
                <div ref={colorPresetRef} style={{ position: "relative", display: "inline-block" }}>
                  <button type="button" onClick={() => setColorPresetOpen((v) => !v)} style={presetBtn(colors.length)}>
                    프리셋{colors.length > 0 ? ` ${colors.length}` : ""} ▾
                  </button>
                  {colorPresetOpen ? (
                    <div style={presetMenu}>
                      <div style={presetHint}>여러 개 고를 수 있어요</div>
                      {COLOR_PRESETS.map((preset) => {
                        const on = splitOptions(colorText).includes(preset);
                        return (
                          <div key={preset} onClick={() => applyColorPreset(preset)} style={presetItem(on)}>
                            <span style={{ width: "13px", flexShrink: 0, fontWeight: 900 }}>{on ? "✓" : ""}</span>{preset === "없음" ? "사용 안 함" : preset}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
                {colorText.includes("/") ? <span title="쉼표(,)만 옵션을 나눕니다. / 는 이름의 일부로 저장됩니다." style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-info-tx)", whiteSpace: "nowrap" }}>ⓘ / 는 한 이름으로 묶여요</span> : null}
                <div style={{ display: "flex", gap: "4px", alignItems: "center", flexShrink: 0 }}>
                  {optionModeChip(colorText.trim() === "", "손님이 적어요", () => { setFormTouched(true); setColorText(""); })}
                  {optionModeChip(splitOptions(colorText).length > 0 && splitOptions(colorText).every((x) => x === "없음"), "안 써요", () => { setFormTouched(true); setColorText("없음"); })}
                </div>
                </>}
              </div>


              {!brandGroupActive ? <ColorSwatchEditor labels={colors} value={colorSwatches} onChange={next=>{setFormTouched(true);setColorSwatches(next);}} /> : null}
              {!brandGroupActive && details.length > 0 ? details.map(detail=><div key={`swatches-${detail}`}><span style={{fontSize:12,fontWeight:700}}>{detail}</span><ColorSwatchEditor labels={colors} value={detailColorSwatches[detail] || colorSwatches} onChange={next=>{setFormTouched(true);setDetailColorSwatches(prev=>({...prev,[detail]:next}));}}/></div>) : null}
              {/* [2026-09-03 사장님 요청] 색상별 사진(선택) — 색상마다 작은 사진 1장. 손님 색상 버튼 앞에 떠서 클릭하면 확대 */}
              {!brandGroupActive && colors.filter((c) => c !== "없음").length > 0 ? (
                <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", flexWrap: "wrap", margin: "0 0 8px", padding: "8px 8px", background: "var(--color-surface-2)", border: "1px dashed var(--color-line)", borderRadius: "8px" }}>
                  <input ref={colorPhotoInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={async (event) => {
                    const file = (event.target.files || [])[0];
                    event.target.value = "";
                    const target = colorPhotoTargetRef.current;
                    colorPhotoTargetRef.current = "";
                    if (!file || !target) return;
                    setColorPhotoUploading(target);
                    try {
                      const urls = await uploadImageFiles([file], "cover");
                      if (urls[0]) { setFormTouched(true); setColorPhotos((prev) => ({ ...prev, [target]: urls[0] })); }
                    } catch (error) {
                      showAdminToast("색상 사진 업로드 실패\n\n" + (error instanceof Error ? error.message : String(error)), "error");
                    } finally {
                      setColorPhotoUploading("");
                    }
                  }} />
                  <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-ink-soft)", lineHeight: "38px", flexShrink: 0 }}>색상별 사진 <span style={{ fontWeight: 700 }}>(선택)</span></span>
                  {colors.filter((c) => c !== "없음").map((c) => (
                    <div key={`cp-${c}`} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "2px", width: "46px" }}>
                      <div style={{ position: "relative", width: "38px", height: "38px" }}>
                        <button type="button" title={colorPhotos[c] ? `${c} 사진 바꾸기` : `${c} 사진 넣기`} onClick={() => { colorPhotoTargetRef.current = c; colorPhotoInputRef.current?.click(); }} disabled={colorPhotoUploading !== ""} style={{ width: "38px", height: "38px", padding: 0, borderRadius: "8px", border: colorPhotos[c] ? "1px solid var(--color-line)" : "1.5px dashed var(--color-line)", background: "var(--color-surface)", cursor: "pointer", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
                          {colorPhotoUploading === c
                            ? <span style={{ fontSize: "12px", fontWeight: 900, color: "var(--color-warn-tx)" }}>…</span>
                            : colorPhotos[c]
                              ? <img src={resolveProductImageUrl(colorPhotos[c])} alt={c} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                              : <span style={{ fontSize: "14px", fontWeight: 800, color: "var(--color-line)" }}>＋</span>}
                        </button>
                        {colorPhotos[c] && colorPhotoUploading !== c ? (
                          <button type="button" title="사진 빼기" onClick={() => { setFormTouched(true); setColorPhotos((prev) => { const next = { ...prev }; delete next[c]; return next; }); }} style={{ position: "absolute", top: "-6px", right: "-6px", width: "16px", height: "16px", padding: 0, borderRadius: "999px", border: "none", background: "var(--color-rose-deep)", color: "#fff", fontSize: "12px", fontWeight: 900, lineHeight: "16px", cursor: "pointer" }}>×</button>
                        ) : null}
                      </div>
                      <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)", maxWidth: "46px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c}</span>
                    </div>
                  ))}
                  <span style={{ fontSize: "12px", color: "var(--color-ink-mute)", lineHeight: "38px" }}>누르면 사진이 올라가고, 손님 색상 버튼에 떠요</span>
                </div>
              ) : null}

              {/* 슬롯 3 — 사이즈 */}
              <div style={brandGroupActive ? { ...optRow, display: "none" } : optRow}>
                <span style={optLabel}>사이즈</span>
                {splitOptions(sizeText).length > 0 && splitOptions(sizeText).every((x) => x === "없음") ? (
                  <button type="button" onClick={() => { setFormTouched(true); setSizeText(""); }} title="누르면 사이즈를 넣을 수 있어요" style={{ ...optInput, textAlign: "left", cursor: "pointer", background: "var(--color-surface-2)", color: "var(--color-ink)", fontWeight: 800 }}>
                    기본 <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)" }}>— 사이즈 하나뿐 · 손님이 고를 게 없어요</span>
                  </button>
                ) : (
                  <input style={optInput} type="text" placeholder="쉼표로 구분 — 예: XS/S, M/L, XL/XXL" value={sizeText} onChange={(e) => setSizeText(e.target.value)} />
                )}
                <div ref={sizePresetRef} style={{ position: "relative", display: "inline-block" }}>
                  <button type="button" onClick={() => setSizePresetOpen((v) => !v)} style={presetBtn(sizes.length)}>
                    프리셋{sizes.length > 0 ? ` ${sizes.length}` : ""} ▾
                  </button>
                  {sizePresetOpen ? (
                    <div style={presetMenu}>
                      <div style={presetHint}>여러 개 고를 수 있어요</div>
                      {SIZE_PRESETS.map((preset) => {
                        const on = normalizePresetOptions(preset).some((o) => splitOptions(sizeText).includes(o));
                        return (
                          <div key={preset} onClick={() => applySizePreset(preset)} style={presetItem(on)}>
                            <span style={{ width: "13px", flexShrink: 0, fontWeight: 900 }}>{on ? "✓" : ""}</span>{preset === "없음" ? "사용 안 함" : preset}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
                {sizeText.includes("/") ? <span title="쉼표(,)만 옵션을 나눕니다. XS/S 는 한 묶음 사이즈로 저장됩니다." style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-info-tx)", whiteSpace: "nowrap" }}>ⓘ / 는 한 사이즈로 묶여요</span> : null}
                <div style={{ display: "flex", gap: "4px", alignItems: "center", flexShrink: 0 }}>
                  {optionModeChip(sizeText.trim() === "", "손님이 적어요", () => { setFormTouched(true); setSizeText(""); })}
                  {optionModeChip(splitOptions(sizeText).length > 0 && splitOptions(sizeText).every((x) => x === "없음"), "안 써요", () => { setFormTouched(true); setSizeText("없음"); })}
                </div>
              </div>

              {/* ── [2026-08-29 재설계] 이 브랜드의 상품 — 표에서 바로 고친다 ──
                  예전: 카드 클릭 → 창 뜸 → 고침 → [변경내용 적용] → 창 닫음 → 또 [저장]  (상품 20개면 20번)
                  지금: 표에서 칸을 누르면 그 자리에서 고쳐진다. 창은 색상·사이즈를 세밀하게 손볼 때만 연다.
                  저장되는 형태는 창에서 고칠 때와 완전히 동일하다. */}
              {/* 독립된 고객 직접입력 설정. 기존 custom_input_label/color 저장 경로는 주문 호환성을 위해 유지한다. */}
              {!brandGroupActive && realColors.length === 0 ? (
                <div style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-line)", borderRadius: "12px", padding: "12px", marginTop: "12px" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 800, fontSize: "13px" }}>
                    <input type="checkbox" aria-label="고객 직접입력 사용" checked={customInputEnabled} onChange={(e) => {
                      setFormTouched(true);
                      setCustomInputEnabled(e.target.checked);
                      if (e.target.checked && !customInputLabel.trim()) setCustomInputLabel("상품번호 · 옵션(색상·사이즈)");
                      if (!e.target.checked && colorText.trim() === "") setColorText("없음");
                    }} />
                    고객 직접입력
                  </label>
                  <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", marginTop: "6px", lineHeight: 1.6 }}>상품번호와 옵션을 고객이 한 칸에 적습니다. 색상 선택칸과는 별도입니다.</div>
                  {customInputEnabled ? <div style={{ display: "grid", gap: "6px", marginTop: "8px" }}>
                    <label htmlFor="product-custom-input-label" style={{ fontSize: "12px", fontWeight: 700 }}>입력칸 제목</label>
                    <input id="product-custom-input-label" aria-label="직접입력 칸 제목" style={optInput} type="text" placeholder="상품번호 · 옵션(색상·사이즈)" value={customInputLabel} onChange={(e) => { setFormTouched(true); setCustomInputLabel(e.target.value); }} />
                    <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>고객 입력 예: BB-60 / 베이지 / M · 입력 내용은 주문서에 저장됩니다.</span>
                  </div> : null}
                </div>
              ) : null}


              {brandGroupActive ? (
                <div style={{ marginTop: "8px", borderTop: "1px solid var(--color-line)", paddingTop: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "8px" }}>
                    <span style={{ fontSize: "13px", fontWeight: 900, color: "var(--color-ink)" }}>이 브랜드의 상품</span>
                    <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-ok-tx)" }}>{details.length}개 · 사진 {brandGroupDetailPhotoCount}장</span>
                  </div>

                  {/* 사진 몽땅 놓기 — 장수만큼 줄이 생기고 파일 이름이 상품명이 된다 */}
                  <div
                    onDragOver={(event) => { event.preventDefault(); setRowDropTarget("__bulk__"); }}
                    onDragLeave={() => setRowDropTarget((prev) => (prev === "__bulk__" ? "" : prev))}
                    onDrop={(event) => {
                      event.preventDefault();
                      setRowDropTarget("");
                      void addRowsFromPhotoFiles(Array.from(event.dataTransfer?.files || []));
                    }}
                    onClick={() => bulkRowPhotoInputRef.current?.click()}
                    style={{
                      cursor: "pointer", textAlign: "center", borderRadius: "12px", padding: "16px 12px", marginBottom: "8px",
                      border: `2px dashed ${rowDropTarget === "__bulk__" ? "var(--color-ok-tx)" : "var(--color-rose-line)"}`,
                      background: rowDropTarget === "__bulk__" ? "var(--color-ok-bg)" : "var(--color-rose-soft)",
                    }}
                  >
                    <div style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-rose-deep)" }}>
                      {bulkRowBusy ? "사진 올리는 중…" : "사진 몽땅 끌어놓기 — 장수만큼 줄 생성 · 파일명=상품명"}
                    </div>
                  </div>

                  {details.length === 0 ? (
                    <div style={{ padding: "16px 12px", textAlign: "center", border: "2px dashed var(--color-rose-deep)", borderRadius: "12px", background: "var(--color-rose-soft)", marginBottom: "8px" }}>
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); openBrandDetailEditorForNew(); }}
                        style={{ border: "none", borderRadius: "8px", background: "var(--color-rose-deep)", color: "#fff", padding: "12px 24px", fontSize: "14px", fontWeight: 900, cursor: "pointer" }}
                      >세부상품 추가</button>
                      <div style={{ marginTop: "8px", fontSize: "12px", fontWeight: 700, color: "var(--color-ok-tx)" }}>
                        사진 없어도 됩니다 — 손님에게는 <b>상품명 자동 그림</b>이 나가요 (화장품→화장품 그림)
                      </div>
                    </div>
                  ) : (
                    <div
                      onPaste={(event) => {
                        const files = Array.from(event.clipboardData?.files || []).filter((f) => String(f.type || "").startsWith("image/"));
                        if (files.length === 0) return;
                        event.preventDefault();
                        // 마우스가 어느 줄 위에 있으면 그 줄에, 아니면 새 줄을 만든다.
                        if (photoHoverTarget) void addDetailPhotos(photoHoverTarget, files);
                        else void addRowsFromPhotoFiles(files);
                      }}
                      style={{ border: "1px solid var(--color-line)", borderRadius: "12px", overflow: "hidden", background: "var(--color-surface)" }}
                    >
                      {/* [2026-08-29 사장님 지시] "숨김처리 된거 어떻게 풀어?"
                          원인: 표 minWidth 560px = 팝업 폭이라 맨 오른쪽 👁/🚫 칸이 잘려
                                가로 스크롤을 해야만 보였다. → 마지막 칸을 오른쪽에 고정(sticky)하고
                                숨김 줄에는 「숨김」 딱지를 붙인다. 위에 숨김 개수 + [전부 노출] 도 둔다. */}
                      {details.some((n) => detailHidden.includes(n)) ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", padding: "8px 8px", borderBottom: "1px solid var(--color-rose-line)", background: "var(--color-rose-soft)" }}>
                          <span style={{ fontSize: "12px", fontWeight: 900, color: "var(--color-rose-deep)" }}>
                            숨김 {details.filter((n) => detailHidden.includes(n)).length}개 — 손님에게 안 보입니다
                          </span>
                          <button
                            type="button"
                            onClick={() => { setFormTouched(true); setDetailHidden([]); }}
                            style={{ marginLeft: "auto", border: "1px solid var(--color-ok-bg)", borderRadius: "8px", background: "var(--color-ok-bg)", color: "var(--color-ok-tx)", padding: "4px 12px", fontSize: "12px", fontWeight: 900, cursor: "pointer" }}
                          >숨김 해제</button>
                        </div>
                      ) : null}
                      <div style={{ overflowX: "auto" }}>
                        {/* [2026-09-03 사장님 요청] 옆 스크롤 제거 — 색상·사이즈는 상품명 아래 둘째 줄(두줄 구조) */}
                        <table style={{ borderCollapse: "collapse", width: "100%" }}>
                          <thead>
                            <tr style={{ background: "var(--color-rose-soft)" }}>
                              {["사진", "상품명 · 색상·사이즈", "판매가", "노출·수정"].map((h, i) => (
                                <th
                                  key={`h-${i}`}
                                  style={{
                                    textAlign: i === 2 ? "right" : i === 3 ? "center" : "left", fontSize: "12px", fontWeight: 900,
                                    color: "var(--color-ink-mute)", letterSpacing: "0.04em", padding: "8px 8px", whiteSpace: "nowrap",
                                    width: i === 0 ? "56px" : i === 2 ? "104px" : i === 3 ? "96px" : undefined,
                                  }}
                                >{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {details.map((name) => {
                              const photos = brandGroupDetailPhotoSets[name] || (detailPhotos[name] ? [detailPhotos[name]] : []);
                              const thumbnail = photos[0] || detailPhotos[name] || "";
                              const off = detailHidden.includes(name);
                              const base = moneyNumber(priceText);
                              const plusNow = Math.max(0, Number(detailPlus[name]) || 0);
                              const draft = salePriceDraft[name];
                              const shownPrice = draft !== undefined
                                ? formatNumberWithComma(draft)
                                : (detailPlus[name] === "" ? "" : formatNumberWithComma(String(base + plusNow)));
                              const typedNum = Number(String(draft ?? "").replace(/[^0-9]/g, "")) || 0;
                              const tooLow = draft !== undefined && String(draft).trim() !== "" && typedNum < base;
                              const cfg = brandGroupDetailOptions[name] || { colors: [], sizes: [], variants: [] };
                              const cellStyle: CSSProperties = {
                                width: "100%", height: "34px", padding: "0 8px", borderRadius: "8px",
                                border: "1.5px solid transparent", background: "transparent",
                                color: "var(--color-ink)", fontSize: "12px", fontWeight: 700, outline: "none",
                              };
                              return (
                                <tr
                                  key={`row-${name}`}
                                  onMouseEnter={() => setPhotoHoverTarget(name)}
                                  onMouseLeave={() => setPhotoHoverTarget((prev) => (prev === name ? "" : prev))}
                                  style={{ borderTop: "1px solid var(--color-rose-line)", opacity: off ? 0.45 : 1, background: photoHoverTarget === name ? "var(--color-rose-soft)" : "transparent" }}
                                >
                                  <td style={{ padding: "6px 8px" }}>
                                    <div
                                      title={thumbnail ? "누르면 크게 보기 · 사진 끌어놓기 · 우클릭하면 대표사진 빼기" : "누르면 사진 고르기 · 사진 끌어놓기"}
                                      onClick={() => {
                                        if (thumbnail) { setDetailZoom({ name, idx: 0 }); return; }
                                        bulkDetailPhotoTargetRef.current = name; bulkDetailPhotoInputRef.current?.click();
                                      }}
                                      onContextMenu={(event) => {
                                        event.preventDefault();
                                        if (!thumbnail) return;
                                        void (async () => {
                                          const ok = await showAdminConfirm(`"${name}" 대표사진을 뺄까요?`, { title: "사진 빼기", confirmText: "빼기", cancelText: "취소", tone: "danger" });
                                          if (ok) removeDetailPhoto(name);
                                        })();
                                      }}
                                      onDragOver={(event) => { event.preventDefault(); setRowDropTarget(name); }}
                                      onDragLeave={() => setRowDropTarget((prev) => (prev === name ? "" : prev))}
                                      onDrop={(event) => {
                                        event.preventDefault();
                                        setRowDropTarget("");
                                        void addDetailPhotos(name, Array.from(event.dataTransfer?.files || []));
                                      }}
                                      style={{
                                        position: "relative", width: "46px", height: "46px", borderRadius: "8px", cursor: "pointer",
                                        overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center",
                                        border: rowDropTarget === name ? "2px dashed var(--color-ok-tx)" : thumbnail ? "1px solid var(--color-line)" : "1.5px dashed var(--color-rose-line)",
                                        background: rowDropTarget === name ? "var(--color-ok-bg)" : thumbnail ? "var(--color-line-soft)" : "var(--color-surface-2)",
                                        fontSize: "14px", fontWeight: 800, color: "var(--color-rose-line)",
                                      }}
                                    >
                                      {detailPhotoUploading === name ? "…" : thumbnail ? (
                                        <>
                                          <img src={resolveProductImageUrl(thumbnail)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                          {photos.length > 1 ? (
                                            <span style={{ position: "absolute", right: "2px", bottom: "2px", background: "rgba(0,0,0,0.72)", color: "#fff", fontSize: "11px", fontWeight: 900, borderRadius: "4px", padding: "1px 4px" }}>{photos.length}</span>
                                          ) : null}
                                        </>
                                      ) : (
                                        /* [2026-09-03 사장님 요청] 사진 없어도 상품명 자동 그림 — 손님 화면과 동일. 클릭하면 사진 올리기 */
                                        <>
                                          <img src={productAutoThumbUrl(name, "") || productNameThumbnail(name)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                          <span style={{ position: "absolute", right: "2px", bottom: "2px", background: "rgba(123,45,67,0.85)", color: "#fff", fontSize: "11px", fontWeight: 900, borderRadius: "4px", padding: "1px 4px" }}>자동</span>
                                        </>
                                      )}
                                    </div>
                                  </td>

                                  <td style={{ padding: "6px 8px" }}>
                                    {/* 숨김 줄은 흐리게만 하면 눈에 안 띈다 — 딱지를 붙여 확실히 보이게 */}
                                    {off ? (
                                      <span style={{ display: "inline-block", marginBottom: "4px", borderRadius: "999px", background: "var(--color-danger-bg)", color: "var(--color-rose-deep)", fontSize: "11px", fontWeight: 900, padding: "2px 8px" }}>
                                        숨김 · 손님에게 안 보임
                                      </span>
                                    ) : null}
                                    <input
                                      style={cellStyle}
                                      value={nameDraft[name] ?? name}
                                      placeholder="상품명"
                                      onChange={(event) => setNameDraft((prev) => ({ ...prev, [name]: event.target.value }))}
                                      onBlur={(event) => {
                                        const next = event.target.value;
                                        setNameDraft((prev) => { const copy = { ...prev }; delete copy[name]; return copy; });
                                        renameDetailEverywhere(name, next);
                                      }}
                                      onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }}
                                    />
                                    <div style={{ display: "flex", gap: "6px", alignItems: "center", marginTop: "2px" }}>
                                      <span style={{ fontSize: "12px", fontWeight: 900, color: "var(--color-ink-mute)", flexShrink: 0 }}>색상</span>
                                      <input
                                        style={{ ...cellStyle, height: "26px", fontSize: "12px", fontWeight: 700, flex: 1, minWidth: 0 }}
                                        placeholder="없음"
                                        defaultValue={(cfg.colors || []).join(", ")}
                                        key={`c-${name}-${(cfg.colors || []).join(",")}`}
                                        onBlur={(event) => setDetailAxisValues(name, "colors", event.target.value)}
                                        onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }}
                                      />
                                      <span style={{ fontSize: "12px", fontWeight: 900, color: "var(--color-ink-mute)", flexShrink: 0 }}>사이즈</span>
                                      <input
                                        style={{ ...cellStyle, height: "26px", fontSize: "12px", fontWeight: 700, flex: 1, minWidth: 0 }}
                                        placeholder="없음"
                                        defaultValue={(cfg.sizes || []).join(", ")}
                                        key={`s-${name}-${(cfg.sizes || []).join(",")}`}
                                        onBlur={(event) => setDetailAxisValues(name, "sizes", event.target.value)}
                                        onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }}
                                      />
                                    </div>
                                    <ColorSwatchEditor labels={cfg.colors || []} value={detailColorSwatches[name] || colorSwatches} onChange={next=>{setFormTouched(true);setDetailColorSwatches(prev=>({...prev,[name]:next}));}} />
                                  </td>

                                  <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                                    <input
                                      style={{ ...cellStyle, textAlign: "right", fontWeight: 800, borderColor: tooLow ? "var(--color-danger-tx)" : "transparent" }}
                                      inputMode="numeric"
                                      placeholder="판매가"
                                      title="손님이 실제로 내는 금액"
                                      value={shownPrice}
                                      onFocus={(event) => { const t = event.currentTarget; requestAnimationFrame(() => t.select()); }}
                                      onChange={(event) => applySalePrice(name, event.target.value)}
                                      onBlur={() => clearSalePriceDraft(name)}
                                    />
                                    <div style={{ fontSize: "12px", fontWeight: 800, textAlign: "right", paddingRight: "8px", color: tooLow ? "var(--color-danger-tx)" : "var(--color-ink-mute)" }}>
                                      {tooLow ? "대표가보다 낮음" : `추가금 +${plusNow.toLocaleString("ko-KR")}`}
                                    </div>
                                  </td>

                                  <td style={{ padding: "6px 8px", whiteSpace: "nowrap", textAlign: "center", verticalAlign: "top" }}>
                                    <button
                                      type="button"
                                      title={off ? "숨김 — 누르면 손님에게 보임" : "보이는 중 — 누르면 숨김"}
                                      onClick={() => { setFormTouched(true); toggleDetailHidden(name); }}
                                      style={{ height: "28px", padding: "0 8px", borderRadius: "8px", cursor: "pointer", fontSize: "12px", fontWeight: 700, border: "1px solid var(--color-line)", background: off ? "var(--color-surface-2)" : "var(--color-surface)", color: off ? "var(--color-ink-mute)" : "var(--color-ink)" }}
                                    >{off ? "숨김" : "보임"}</button>
                                    <button
                                      type="button"
                                      title="사진·이름·가격·색상·사이즈를 창에서 자세히 수정"
                                      onClick={() => openBrandDetailEditor(name)}
                                      style={{ marginLeft: "4px", height: "28px", padding: "0 8px", borderRadius: "8px", cursor: "pointer", fontSize: "12px", fontWeight: 800, border: "1px solid var(--color-rose-line)", background: "var(--color-surface)", color: "var(--color-ink-mute)" }}
                                    >수정</button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      {detailZoom && typeof document !== "undefined" ? (() => {
                        const zName = detailZoom.name;
                        const zPhotos = (brandGroupDetailPhotoSets[zName] || (detailPhotos[zName] ? [detailPhotos[zName]] : [])).filter(Boolean);
                        if (zPhotos.length === 0) return null;
                        const zIdx = ((detailZoom.idx % zPhotos.length) + zPhotos.length) % zPhotos.length;
                        const go = (d: number) => setDetailZoom({ name: zName, idx: zIdx + d });
                        const btn: CSSProperties = { height: "40px", padding: "0 16px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "#fff", color: "var(--color-ink)", fontSize: "14px", fontWeight: 700, cursor: "pointer" };
                        const arrow: CSSProperties = { position: "absolute", top: "50%", transform: "translateY(-50%)", width: "44px", height: "44px", borderRadius: "999px", border: "none", background: "rgba(0,0,0,0.55)", color: "#fff", fontSize: "24px", cursor: "pointer" };
                        return createPortal(
                          <div
                            role="dialog"
                            aria-label={`${zName} 사진 크게 보기`}
                            tabIndex={-1}
                            ref={(el) => el?.focus()}
                            onClick={() => setDetailZoom(null)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") setDetailZoom(null);
                              if (event.key === "ArrowLeft" && zPhotos.length > 1) go(-1);
                              if (event.key === "ArrowRight" && zPhotos.length > 1) go(1);
                            }}
                            style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(0,0,0,0.78)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px", padding: "16px", outline: "none" }}
                          >
                            <div onClick={(event) => event.stopPropagation()} style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
                              <img src={resolveProductImageUrl(zPhotos[zIdx])} alt={zName} style={{ maxWidth: "90vw", maxHeight: "72vh", objectFit: "contain", borderRadius: "8px", background: "#fff" }} />
                              {zPhotos.length > 1 ? (
                                <>
                                  <button type="button" aria-label="이전 사진" onClick={() => go(-1)} style={{ ...arrow, left: "8px" }}>‹</button>
                                  <button type="button" aria-label="다음 사진" onClick={() => go(1)} style={{ ...arrow, right: "8px" }}>›</button>
                                </>
                              ) : null}
                            </div>
                            <div onClick={(event) => event.stopPropagation()} style={{ color: "#fff", fontSize: "14px", fontWeight: 700, textAlign: "center" }}>
                              {zName}{zPhotos.length > 1 ? ` · ${zIdx + 1} / ${zPhotos.length}` : ""}{zIdx === 0 ? " · 대표사진" : ""}
                            </div>
                            <div onClick={(event) => event.stopPropagation()} style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "center" }}>
                              <button
                                type="button"
                                style={btn}
                                onClick={() => { bulkDetailPhotoTargetRef.current = zName; setDetailZoom(null); bulkDetailPhotoInputRef.current?.click(); }}
                              >사진 추가</button>
                              <button
                                type="button"
                                style={{ ...btn, color: "var(--color-danger-tx)" }}
                                onClick={() => {
                                  void (async () => {
                                    const ok = await showAdminConfirm(`"${zName}" 대표사진을 뺄까요?`, { title: "사진 빼기", confirmText: "빼기", cancelText: "취소", tone: "danger" });
                                    if (ok) { removeDetailPhoto(zName); setDetailZoom(null); }
                                  })();
                                }}
                              >대표사진 빼기</button>
                              <button type="button" style={{ ...btn, background: "#111", color: "#fff", border: "none" }} onClick={() => setDetailZoom(null)}>닫기</button>
                            </div>
                          </div>,
                          document.body,
                        );
                      })() : null}

                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center", padding: "8px 8px", borderTop: "1px solid var(--color-rose-line)", background: "var(--color-rose-soft)" }}>
                        <button
                          type="button"
                          onClick={openBrandDetailEditorForNew}
                          style={{ border: "none", borderRadius: "8px", background: "var(--color-rose-deep)", color: "#fff", padding: "8px 12px", fontSize: "12px", fontWeight: 900, cursor: "pointer" }}
                        >＋ 세부상품 추가</button>
                        <button
                          type="button"
                          onClick={() => {
                            const last = details[details.length - 1];
                            if (!last) { addDetailRow(); return; }
                            const base = moneyNumber(priceText);
                            const plus = Math.max(0, Number(detailPlus[last]) || 0);
                            addDetailRow(undefined, base + plus);
                          }}
                          style={{ border: "1px solid var(--color-rose-line)", borderRadius: "8px", background: "var(--color-surface)", color: "var(--color-ink)", padding: "8px 12px", fontSize: "12px", fontWeight: 800, cursor: "pointer" }}
                        >윗줄 복제</button>
                        <button
                          type="button"
                          onClick={() => { setBulkNamesText(""); setBulkNamesOpen(true); }}
                          style={{ border: "1px solid var(--color-rose-line)", borderRadius: "8px", background: "var(--color-surface)", color: "var(--color-ink)", padding: "8px 12px", fontSize: "12px", fontWeight: 800, cursor: "pointer" }}
                        >여러 개 붙여넣기</button>
                        <span style={{ marginLeft: "auto", fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)" }}>칸을 누르면 바로 고쳐집니다</span>
                      </div>
                    </div>
                  )}

                  <div style={{ marginTop: "8px", fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)", lineHeight: 1.6 }}>
                    사진칸: 끌어놓기·클릭·붙여넣기(Ctrl+V) 다 됩니다 · 우클릭=사진 빼기 · [수정]=창에서 자세히
                  </div>
                </div>
              ) : null}

              {usedAxisCount === 0 && !brandGroupActive ? (
                <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-warn-tx)", padding: "2px 2px 0", lineHeight: 1.6 }}>
                  {(() => {
                    // 실제 손님 화면 그대로: 비움=손님이 적어요(필수), 없음=안 씀. 칸 제목은 없음이어도 뜬다.
                    const label = effectiveCustomInputLabel;
                    const colorAsks = colors.length === 0 || label !== "";
                    const sizeAsks = sizes.length === 0;
                    const asks = [colorAsks ? `「${label || "색상"}」` : "", sizeAsks ? "「사이즈」" : ""].filter(Boolean).join("과 ");
                    return asks
                      ? <>{asks} — <b>손님이 적어야 담을 수 있어요.</b></>
                      : <>옵션 없이 등록됩니다 — 손님은 <b>수량만</b> 고릅니다.</>;
                  })()}
                </div>
              ) : null}

              {/* ── 재고관리 (옵션 박스 안으로 이동 — 재고 표 바로 위) ──
                  [2026-09-03] 묶음인데 세부상품이 아직 없으면 "총 재고 0개"는 소음 — 세부상품 생기면 나타남 (표시만) */}
              {brandGroupActive && details.length === 0 ? null : (<>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--color-line)", marginTop: "8px", paddingTop: "8px" }}>
                <div>
                  <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--color-ink)" }}>재고관리</div>
                  <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", marginTop: "1px" }}>{stockManagementEnabled ? "옛 재고 방식 — 남은 수량 방식으로 바꿔 주세요" : "남은 수량 칸: 비우면 무제한 · 숫자를 넣으면 그만큼만 판매"}</div>
                </div>
                {stockManagementEnabled ? (stockMode === "option"
                  ? <button type="button" onClick={convertToLimitMode} style={{ border: "none", background: "var(--color-ink)", color: "#fff", fontSize: "12px", fontWeight: 700, borderRadius: "8px", padding: "8px 12px", cursor: "pointer" }}>남은 수량 방식으로 바꾸기</button>
                  : <div onClick={() => setStockManagementEnabled((v) => !v)} style={tgStyle(stockManagementEnabled)}><span style={tgKnob(stockManagementEnabled)} /></div>) : null}
              </div>

              {/* 🔴 사고 방지 — 재고를 넣었는데 재고관리가 꺼져 있으면 무제한으로 저장된다 */}
              {false && !stockManagementEnabled && totalStock > 0 ? (
                <div style={{ background: "var(--color-danger-bg)", border: "1px solid var(--color-danger-bg)", color: "var(--color-danger-tx)", fontSize: "12px", fontWeight: 700, borderRadius: "8px", padding: "8px 12px", marginTop: "8px", lineHeight: 1.6 }}>
                  재고를 입력했는데 <b>재고관리가 꺼져 있어요.</b>
                  <div style={{ fontWeight: 400, marginTop: "2px" }}>이대로 등록하면 <b>무제한으로 팔립니다.</b></div>
                  <button type="button" onClick={() => setStockManagementEnabled(true)} style={{ marginTop: "6px", border: "none", background: "var(--color-rose-deep)", color: "#fff", fontSize: "12px", fontWeight: 800, borderRadius: "8px", padding: "4px 12px", cursor: "pointer" }}>재고관리 켜기</button>
                </div>
              ) : null}

              {/* ── 재고 입력 ── */}
              {stockGrid}

              {/* 세부상품 사진 업로드용 숨은 input (그룹 헤더 사진칸이 이걸 부름) */}
              <input ref={detailPhotoInputRef} type="file" accept="image/*" onChange={handleDetailPhotoChange} style={{ display: "none" }} />

              {/* 저장 형태 안내 — 사장님이 "지금과 같은지" 바로 확인할 수 있게 */}
              {usedAxisCount > 0 ? (
                <div style={{ background: "var(--color-rose-soft)", border: "1px solid var(--color-rose-line)", color: "var(--color-rose-deep)", fontSize: "11px", borderRadius: "8px", padding: "8px 8px", marginTop: "8px", lineHeight: 1.7 }}>
                  {details.length > 0 && realColors.length > 0
                    ? <>3단 — 손님은 <b>세부상품 → 색상 → 사이즈</b> 순으로 고릅니다. 재고는 <b>&quot;세부상품 / 색상&quot; + 사이즈</b>로 관리돼요.</>
                    : details.length > 0
                      ? <>손님은 <b>세부상품</b>만 고릅니다. (예전 &quot;세부상품 조합형&quot;과 <b>완전히 같은 방식</b>)</>
                      : <>손님은 <b>{[realColors.length ? "색상" : "", realSizes.length ? "사이즈" : ""].filter(Boolean).join(" → ")}</b>을(를) 고릅니다. (예전 &quot;색상·사이즈&quot;와 <b>완전히 같은 방식</b>)</>}
                  {details.length > 0 ? (
                    <>
                      <br />추가금은 <b>세부상품</b>별로 넣습니다 · 「보임」을 누르면 그 세부상품만 손님에게 숨겨져요.
                      <br /><b>＋ 네모칸</b>을 누르면 <b>세부상품마다 사진</b>을 넣을 수 있어요 (손님이 사진 보고 고름) · 사진 위 <b>우클릭</b>하면 삭제.
                    </>
                  ) : null}
                </div>
              ) : null}
              </>)}

              {/* [2026-09-03] 개인당 구매제한 — ⚙고급에 넣었더니 사장님이 못 찾음 → 재고 바로 아래 원위치 */}
              {/* 개인당 구매제한 (카톡 계정=전화번호 기준, 끌 때까지 계속 적용) */}
              <div style={toggleRow}>
                <div>
                  <div style={{ fontSize: "13px", color: "var(--color-ink)" }}>개인당 구매제한</div>
                  <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", marginTop: "1px" }}>{purchaseLimitEnabled ? "한 사람(카톡 계정)이 이 상품을 정해진 개수까지만" : "(끄면 제한 없음)"}</div>
                </div>
                <div onClick={() => setPurchaseLimitEnabled((v) => !v)} style={tgStyle(purchaseLimitEnabled)}><span style={tgKnob(purchaseLimitEnabled)} /></div>
              </div>

              {purchaseLimitEnabled ? (
                <div style={{ background: "var(--color-surface-2)", borderRadius: "8px", padding: "8px", marginTop: "8px", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "12px", color: "var(--color-ink)", flex: 1 }}>1인당 최대</span>
                  <input style={{ fontSize: "12px", padding: "4px 8px", border: "1px solid var(--color-line)", borderRadius: "8px", textAlign: "right", width: "80px" }} type="number" min={1} inputMode="numeric" value={purchaseLimitText} onFocus={(e) => { const t = e.currentTarget; requestAnimationFrame(() => t.select()); }} onChange={(e) => setPurchaseLimitText(e.target.value)} />
                  <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>개</span>
                </div>
              ) : null}
            </div>
          </div>
  );

  // [2026-10-21 a2-11 버그] 세부상품 추가/수정 창 — 새 배치(v2) 폼은 위에서 먼저 return 하는데 이 창이 옛 폼 안에만 있어
  //   v2 폼에서 「+ 세부상품 추가」를 눌러도 아무것도 안 떴다. 두 폼이 같이 쓰도록 여기로 올림(내용 무변경).
  // [2026-10-21 a2-12] 세부상품 추가/수정 창 — DESIGN-ADMIN 기준으로 모양·문구만 정리(핸들러·draft 저장·plus 역산·사진 업로드 무변경).
  //   밑줄 탭(기본정보·사진·옵션·정보·설명) · 라벨 13/600 위 + 설명 12 mute 1줄 · 주버튼 1개(검정 「추가」/「적용」) ·
  //   「추가하고 계속」·「취소」·「숨김」은 보조(흰 1px 36px) · 「삭제」는 보조+빨간 글자 · 초록 바탕·굵기 800/900·＋/▸/★/☆ 글리프 없음.
  const brandDetailEditorModal = brandDetailEditDraft ? (() => {
    const mSecondary: CSSProperties = { height: "36px", padding: "0 12px", border: "1px solid var(--color-line)", borderRadius: "8px", background: "var(--color-surface)", color: "var(--color-ink)", fontSize: "13px", fontWeight: 600, cursor: "pointer" };
    const mPrimary: CSSProperties = { height: "40px", padding: "0 16px", border: "none", borderRadius: "8px", background: "var(--color-ink)", color: "#fff", fontSize: "13px", fontWeight: 700, cursor: "pointer" };
    const mLabel: CSSProperties = { display: "block", fontSize: "13px", fontWeight: 600, color: "var(--color-ink)" };
    const mHint: CSSProperties = { marginTop: "4px", fontSize: "12px", color: "var(--color-ink-mute)", lineHeight: 1.5 };
    const mInput: CSSProperties = { ...fieldInput, marginTop: "4px", height: "36px", boxSizing: "border-box" };
    const isEditing = Boolean(brandDetailEditDraft.originalName);
    return (
    <div style={{ position: "fixed", inset: 0, zIndex: 100002, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}>
      <div role="dialog" aria-modal="true" aria-label={isEditing ? "세부상품 수정" : "세부상품 추가"} style={{ width: "min(620px, 94vw)", maxHeight: "88vh", display: "flex", flexDirection: "column", borderRadius: "12px", overflow: "hidden", background: "var(--color-surface)", boxShadow: "0 8px 24px rgba(0,0,0,0.08)" }}>
        <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--color-line)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: "16px", fontWeight: 700, color: "var(--color-ink)" }}>{isEditing ? "세부상품 수정" : "세부상품 추가"}</span>
          <button type="button" aria-label="닫기" onClick={() => setBrandDetailEditDraft(null)} style={{ width: "36px", height: "36px", border: "none", background: "transparent", fontSize: "20px", color: "var(--color-ink-mute)", cursor: "pointer" }}>×</button>
        </div>
        <div style={{ overflowY: "auto", padding: "0 16px 16px" }}>
          <nav aria-label="세부상품 편집 항목" style={{ display: "flex", gap: "16px", borderBottom: "1px solid var(--color-line)", marginBottom: "16px" }}>
            {([['basic', '기본정보'], ['options', '사진·옵션'], ['info', '정보·설명']] as const).map(([key, label]) => {
              const on = brandDetailSection === key;
              return (
                <button key={key} type="button" aria-pressed={on} onClick={() => setBrandDetailSection(key)}
                  style={{ height: "40px", padding: 0, border: "none", borderBottom: on ? "2px solid var(--color-ink)" : "2px solid transparent", marginBottom: "-1px", background: "transparent", fontSize: "13px", fontWeight: 600, color: on ? "var(--color-ink)" : "var(--color-ink-mute)", cursor: "pointer" }}>
                  {label}
                </button>
              );
            })}
          </nav>
          {brandDetailSection==='info' && <BrandDetailInfoEditor value={brandDetailEditDraft.info} onChange={info=>setBrandDetailEditDraft(prev=>prev?{...prev,info}:prev)} parentPreview={{chips:normalizeSpecChips(specChipsText),description}} />}
          <div style={{display:brandDetailSection==='options'?'block':'none',marginBottom: "16px" }}>
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "8px", marginBottom: "8px" }}>
              <div>
                <span style={mLabel}>사진 {brandDetailEditDraft.photos.length}장</span>
                <div style={mHint}>첫 장이 대표 · 「대표로」 누르면 바뀜</div>
              </div>
              <button type="button" disabled={brandDetailPhotoUploading} onClick={() => brandDetailPhotoInputRef.current?.click()} style={{ ...mSecondary, flexShrink: 0 }}>{brandDetailPhotoUploading ? "업로드 중…" : "사진 추가"}</button>
            </div>
            <input ref={brandDetailPhotoInputRef} type="file" accept="image/*" multiple onChange={handleBrandDetailPhotoFiles} style={{ display:"none" }} />
            {/* [2026-09-03] 사진 조작을 단품 한 줄 10장과 동일하게 통일 — 첫 장 대표, 「대표로」 누르면 맨 앞으로, 화살표 제거 */}
            {brandDetailEditDraft.photos.length ? <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>{brandDetailEditDraft.photos.map((photo, index) => (
              <div key={`${photo}-${index}`} style={{ position: "relative", width: "88px", height: "88px", flexShrink: 0 }}>
                <button type="button" onClick={() => setDetailPreviewImage(resolveProductImageUrl(photo))} style={{ width: "100%", height: "100%", padding: 0, border: index === 0 ? "2px solid var(--color-ink)" : "1px solid var(--color-line)", borderRadius: "8px", overflow: "hidden", background: "var(--color-line-soft)", cursor: "zoom-in", boxSizing: "border-box" }}>
                  <img src={resolveProductImageUrl(photo)} alt={`${brandDetailEditDraft.name} 사진 ${index + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </button>
                {index === 0 ? (
                  <span style={{ position: "absolute", top: "4px", left: "4px", background: "var(--color-ink)", color: "#fff", fontSize: "11px", fontWeight: 600, borderRadius: "8px", padding: "2px 6px", pointerEvents: "none" }}>대표</span>
                ) : (
                  <button type="button" title="이 사진을 대표로" onClick={() => setBrandDetailEditDraft((prev) => { if (!prev) return prev; const a = [prev.photos[index], ...prev.photos.filter((_, i) => i !== index)]; return { ...prev, photos: a }; })} style={{ position: "absolute", top: "3px", left: "3px", background: "rgba(255,255,255,0.92)", color: "var(--color-ink)", fontSize: "12px", fontWeight: 600, borderRadius: "8px", padding: "1px 6px", border: "1px solid var(--color-line)", cursor: "pointer" }}>대표로</button>
                )}
                <button type="button" aria-label="사진 삭제" onClick={() => setBrandDetailEditDraft((prev) => prev ? { ...prev, photos: prev.photos.filter((_, i) => i !== index) } : prev)} style={{ position: "absolute", top: "3px", right: "3px", width: "20px", height: "20px", background: "rgba(0,0,0,0.55)", color: "#fff", borderRadius: "50%", fontSize: "12px", display: "flex", alignItems: "center", justifyContent: "center", border: "none", cursor: "pointer", padding: 0 }}>×</button>
              </div>
            ))}</div> : <div style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>아직 사진이 없어요.</div>}
          </div>
          <div style={{display:brandDetailSection==='basic'?'block':'none'}}>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 160px", gap: "12px" }}>
            <label style={mLabel}>상품명
              <input value={brandDetailEditDraft.name} onChange={(event) => setBrandDetailEditDraft((prev) => prev ? { ...prev, name: event.target.value } : prev)} placeholder="예: 폴로 자켓" style={mInput} />
            </label>
            <label style={mLabel}>상품구분 (선택)
              <input value={brandDetailEditDraft.category} onChange={(event) => setBrandDetailEditDraft((prev) => prev ? { ...prev, category: event.target.value } : prev)} placeholder="상의, 하의, 세트…" style={mInput} />
            </label>
          </div>
          <div style={{ marginTop: "12px" }}>
            {/* [2026-08-29 개선 A] 팔 금액을 그대로 넣는다. 추가금은 시스템이 역산해서 저장한다(표시에서는 「추가금」 용어 안 씀). */}
            {(() => {
              const base = moneyNumber(priceText);
              const plusNow = Math.max(0, Number(brandDetailEditDraft.plus) || 0);
              const draft = salePriceDraft["__modal__"];
              const shown = draft !== undefined ? formatNumberWithComma(draft) : formatNumberWithComma(String(base + plusNow));
              const typedNum = Number(String(draft ?? "").replace(/[^0-9]/g, "")) || 0;
              const tooLow = draft !== undefined && String(draft).trim() !== "" && typedNum < base;
              return (
                <label style={mLabel}>판매가
                  <div style={{ position: "relative", maxWidth: isMobile ? "100%" : "240px" }}>
                    <input
                      value={shown}
                      inputMode="numeric"
                      style={{ ...mInput, paddingRight: "32px", fontWeight: 600, borderColor: tooLow ? "var(--color-danger-tx)" : undefined }}
                      onChange={(event) => {
                        const typed = event.target.value;
                        setSalePriceDraft((prev) => ({ ...prev, __modal__: typed }));
                        const digits = String(typed || "").replace(/[^0-9]/g, "");
                        if (!digits) { setBrandDetailEditDraft((prev) => (prev ? { ...prev, plus: "0" } : prev)); return; }
                        const sale = Number(digits) || 0;
                        if (sale < base) return;   // 음수 추가금은 만들지 않는다
                        setBrandDetailEditDraft((prev) => (prev ? { ...prev, plus: String(sale - base) } : prev));
                      }}
                      onBlur={() => setSalePriceDraft((prev) => { const next = { ...prev }; delete next.__modal__; return next; })}
                    />
                    <span style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(calc(-50% + 2px))", color: "var(--color-ink-mute)", fontSize: "12px" }}>원</span>
                  </div>
                  <div style={{ ...mHint, color: tooLow ? "var(--color-danger-tx)" : "var(--color-ink-mute)" }}>
                    {tooLow
                      ? `대표 상품 판매가(${base.toLocaleString("ko-KR")}원)보다 낮게는 안 돼요`
                      : base > 0
                        ? `손님이 내는 금액 그대로 · 대표 상품 판매가 ${base.toLocaleString("ko-KR")}원 이상`
                        : "손님이 내는 금액 그대로 적으세요"}
                  </div>
                </label>
              );
            })()}
          </div>

          </div>
          {brandDetailSection==='basic'&&<DiscountDisplayEditor value={brandDetailEditDraft.discount} actualPrice={moneyNumber(priceText)+Math.max(0,Number(brandDetailEditDraft.plus)||0)} onChange={discount=>setBrandDetailEditDraft(prev=>prev?{...prev,discount}:prev)}/>}
          <div style={{display:brandDetailSection==='options'?'block':'none'}}>
          <div style={{ borderTop: "1px solid var(--color-line)", paddingTop: "16px" }}>
            <span style={mLabel}>색상·사이즈</span>
            <div style={mHint}>쉼표로 여러 개 · 없으면 비워 두세요 · 조합과 재고 줄은 자동(기존 수량 유지)</div>
          </div>
          {/* [2026-09-03 사장님 확정] 본문 옵션과 같은 형식 — 쉼표로 여러 개, 조합·재고 줄은 자동 */}
          <label style={{ ...mLabel, marginTop: "12px" }}>색상
            <input value={brandDetailEditDraft.colorsText} onChange={(event) => setBrandDetailEditDraft((prev) => prev ? { ...prev, colorsText: event.target.value } : prev)} placeholder="화이트, 블랙, 베이지" style={mInput} />
          </label>
          <ColorSwatchEditor key={brandDetailEditDraft.originalName || 'new'} labels={splitOptions(brandDetailEditDraft.colorsText)} value={brandDetailEditDraft.swatches ?? detailColorSwatches[brandDetailEditDraft.originalName] ?? colorSwatches} onChange={swatches=>setBrandDetailEditDraft(prev=>prev?{...prev,swatches}:prev)}/>
          <label style={{ ...mLabel, marginTop: "12px" }}>사이즈
            <input value={brandDetailEditDraft.sizesText} onChange={(event) => setBrandDetailEditDraft((prev) => prev ? { ...prev, sizesText: event.target.value } : prev)} placeholder="220, 230, 240" style={mInput} />
          </label>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "12px 16px", borderTop: "1px solid var(--color-line)", background: "var(--color-surface-2)", flexWrap: "wrap" }}>
          {/* 새로 만드는 중일 때는 지울 게 없으므로 삭제 버튼을 숨긴다 */}
          {isEditing ? (
            <button type="button" onClick={() => void deleteBrandDetail()} style={{ ...mSecondary, color: "var(--color-danger-tx)" }}>
              삭제
            </button>
          ) : <span />}

          <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              aria-pressed={brandDetailEditDraft.hidden}
              onClick={() =>
                setBrandDetailEditDraft((prev) =>
                  prev ? { ...prev, hidden: !prev.hidden } : prev
                )
              }
              title={
                brandDetailEditDraft.hidden
                  ? "손님 화면에 다시 보이게"
                  : "데이터는 두고 손님 화면에서만 숨김"
              }
              style={{ ...mSecondary, background: brandDetailEditDraft.hidden ? "var(--color-line-soft)" : "var(--color-surface)", color: brandDetailEditDraft.hidden ? "var(--color-ink-soft)" : "var(--color-ink)" }}
            >
              {brandDetailEditDraft.hidden ? "숨김 해제" : "숨김"}
            </button>

            <button type="button" onClick={() => setBrandDetailEditDraft(null)} style={mSecondary}>
              취소
            </button>

            {!isEditing ? (
              <button
                type="button"
                title="이 세부상품을 추가하고, 빈 창을 바로 다시 연다"
                onClick={() => { if (applyBrandDetailEditor()) openBrandDetailEditorForNew(); }}
                style={mSecondary}
              >
                추가하고 계속
              </button>
            ) : null}
            <button type="button" onClick={applyBrandDetailEditor} style={mPrimary}>
              {isEditing ? "적용" : "추가"}
            </button>
          </div>
        </div>
      </div>
    </div>
    );
  })() : null;

  // [2026-10-21 a2-2] 상품 등록 폼 새 배치(?preview=a2 · lib/adminUiSwitch). 렌더 배치·문구·스타일만 — state·saveProduct·payload·업로드·재고 계산 무변경.
  //   단품(브랜드 묶음·옛 조합형·연결 세부상품 아님)일 때만. 그 밖의 상품은 아래 기존 화면 그대로.
  //   여기서 안 그리는 칸(색상별 사진·견본색·한눈에 정보·실측표·추천 키워드·직접입력칸 제목 등)도 state 는 그대로라 저장값이 유지된다.
  if (formV2 && !brandGroupActive && !legacyComboLoaded && details.length === 0 && !linkedBrandParent) {
    const v2Section = "border-t border-line pt-4 mt-4 first:mt-0 first:border-t-0 first:pt-0";
    const v2Label = "block text-[13px] font-semibold text-ink mb-1";
    const v2Hint = "mt-1 text-[12px] text-ink-mute";
    const v2Input = "w-full h-11 rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-ink";
    const v2Switch = (on: boolean, onToggle: () => void, label: string, disabled = false) => (
      <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onToggle}
        className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? "bg-ink" : "bg-line"} ${disabled ? "opacity-50" : ""}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-surface transition-all ${on ? "left-6" : "left-1"}`} />
      </button>
    );
    const v2Row = (title: string, hint: string, control: React.ReactNode) => (
      <div className="flex items-center justify-between gap-3 py-2">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{title}</div>
          <div className="text-[12px] text-ink-mute">{hint}</div>
        </div>
        {control}
      </div>
    );
    const colorOff = splitOptions(colorText).length > 0 && splitOptions(colorText).every((x) => x === "없음");
    const sizeOff = splitOptions(sizeText).length > 0 && splitOptions(sizeText).every((x) => x === "없음");
    const instant = orderNoticeMode === "instant";
    return (
      <div
        className="ruru-product-sian"
        style={{ position: "fixed", inset: 0, zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", background: "transparent", padding: "16px" }}
      >
        {/* 모달 틀(위치·끌기·그림자)은 기존과 같고 폭만 640 */}
        <div style={{ width: "640px", maxWidth: "100%", maxHeight: "calc(100vh - 32px)", display: "flex", flexDirection: "column", background: "var(--color-surface)", borderRadius: "12px", boxShadow: "0 0 0 2px var(--color-ink), 0 8px 40px rgba(0,0,0,0.35)", overflow: "hidden", transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }}>
          <div onMouseDown={onHeaderMouseDown} className="flex cursor-grab select-none items-center justify-between border-b border-line bg-surface px-4 py-3">
            <h2 className="m-0 text-base font-bold text-ink">{isEditMode ? "상품 수정" : "상품 등록"}</h2>
            <button type="button" aria-label="닫기" onClick={() => { void requestClose(); }} className="h-10 w-10 rounded-xl text-[20px] leading-none text-ink-mute hover:bg-surface-2">×</button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <section className={v2Section}>
              <span className={v2Label}>사진</span>
              <ProductImageNoticeToggle />
              <ImagePicker
                label=""
                value={[...coverImages, ...detailImages]}
                maxFiles={10}
                uploadKind="cover"
                mode="strip"
                compact
                onChange={(next) => { setFormTouched(true); setCoverImages(next.slice(0, 1)); setDetailImages(next.slice(1, 10)); }}
                triggerRef={coverUploadRef}
              />
              <div className={v2Hint}>첫 장이 대표 · ☆ 누르면 대표 바꿈 · 최대 10장</div>
            </section>

            <section className={v2Section}>
              <label className={v2Label} htmlFor="v2-product-name">상품명 <span className="text-danger-tx">*</span></label>
              <input
                id="v2-product-name"
                className={`${v2Input} ${nameError ? "border-danger-tx" : ""}`}
                type="text"
                placeholder="예: 스웨이드 로퍼"
                value={productName}
                onChange={(e) => { setFormTouched(true); setProductName(e.target.value); if (nameError) setNameError(false); }}
              />
              {nameError ? <div className="mt-1 text-[12px] text-danger-tx">상품명을 넣어 주세요</div> : null}
              <div className={v2Hint}>브랜드 상품은 전체 상품 › 세부관리</div>
              <label className="mt-2 inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-[14px] font-semibold text-ink">
                <input type="checkbox" checked={comingSoon} onChange={(e) => { setFormTouched(true); setComingSoon(e.target.checked); }} className="h-4 w-4 accent-[#111]" />
                공개예정
                <span className="text-[12px] font-normal text-ink-mute">손님 사진 가운데 「공개예정」 · 담기 안 됨 · 가격 0원이면 가격 숨김</span>
              </label>
            </section>

            <section className={v2Section}>
              <label className={v2Label} htmlFor="v2-product-price">판매가</label>
              <div className="relative">
                <input
                  id="v2-product-price"
                  className={`${v2Input} pr-8 text-right tabular-nums ${freeProductEnabled ? "opacity-50" : ""}`}
                  type="text"
                  inputMode="numeric"
                  placeholder="59,000"
                  value={freeProductEnabled ? "0" : priceText}
                  disabled={freeProductEnabled}
                  onChange={(e) => { setFormTouched(true); setPriceText(formatNumberWithComma(e.target.value)); }}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-ink-mute">원</span>
              </div>
              <div className={v2Hint}>{freeProductEnabled ? "무료나눔 — 0원 고정" : "손님이 실제로 내는 금액 · 비우면 손님이 적음"}</div>
            </section>

            {/* [a2-3 2026-10-21] 원가 — 손님 화면엔 안 나옴. 정산 「상품 원가(자동)」에 주문 시점 값으로 들어감 */}
            <section className={v2Section}>
              <label className={v2Label} htmlFor="v2-product-cost">입금가 <span className="text-[12px] font-normal text-ink-mute">(선택)</span></label>
              <div className="relative">
                <input
                  id="v2-product-cost"
                  className={`${v2Input} pr-8 text-right tabular-nums`}
                  type="text"
                  inputMode="numeric"
                  placeholder="미입력"
                  value={costText}
                  onChange={(e) => { setFormTouched(true); setCostText(formatNumberWithComma(e.target.value)); }}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-ink-mute">원</span>
              </div>
              <div className={v2Hint}>창고(업체)에 내는 1개 값 · 손님에겐 안 보임 · 정산 「입금가 뺀 남는 돈」에 씀</div>
            </section>

            <section className={v2Section}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={v2Label} htmlFor="v2-product-colors">색상</label>
                  {colorOff ? (
                    <div className={`${v2Input} flex items-center bg-surface-2 text-ink-mute`}>사용 안 함</div>
                  ) : (
                    <input id="v2-product-colors" className={v2Input} type="text" placeholder="화이트, 블랙, 베이지" value={colorText} onChange={(e) => setColorText(e.target.value)} />
                  )}
                  <label className="mt-1 flex items-center gap-2 text-[12px] text-ink-soft">
                    <input type="checkbox" checked={colorOff} onChange={(e) => { setFormTouched(true); setColorText(e.target.checked ? "없음" : ""); }} className="h-4 w-4 accent-ink" />
                    사용 안 함
                  </label>
                  <div className={v2Hint}>{colorText.trim() === "" ? "쉼표로 구분 · 비우면 손님이 적음" : "쉼표로 구분"}</div>
                </div>
                <div>
                  <label className={v2Label} htmlFor="v2-product-sizes">사이즈</label>
                  {sizeOff ? (
                    <div className={`${v2Input} flex items-center bg-surface-2 text-ink-mute`}>사용 안 함</div>
                  ) : (
                    <input id="v2-product-sizes" className={v2Input} type="text" placeholder="S, M, L" value={sizeText} onChange={(e) => setSizeText(e.target.value)} />
                  )}
                  <label className="mt-1 flex items-center gap-2 text-[12px] text-ink-soft">
                    <input type="checkbox" checked={sizeOff} onChange={(e) => { setFormTouched(true); setSizeText(e.target.checked ? "없음" : ""); }} className="h-4 w-4 accent-ink" />
                    사용 안 함
                  </label>
                  <div className={v2Hint}>{sizeText.trim() === "" ? "쉼표로 구분 · 비우면 손님이 적음" : "쉼표로 구분"}</div>
                </div>
              </div>
              {/* [2026-10-23] 새 배치에 빠져 있던 「색상 표시」(손님 카드 색 점) — 옛 폼과 같은 부품·같은 저장(colorSwatches → product_note.color_swatches). 「브라이트」처럼 이름으로 색을 모르는 색상은 여기서 직접·사진에서 고름 */}
              {!colorOff ? <ColorSwatchEditor labels={colors} value={colorSwatches} onChange={next=>{setFormTouched(true);setColorSwatches(next);}} /> : null}
            </section>

            <section className={v2Section}>
              {stockManagementEnabled
                ? v2Row("옛 재고 방식", "재고가 0이 되면 품절 · 아래 버튼으로 «남은 수량» 칸 방식으로 바꿔 주세요", stockMode === "option" ? <button type="button" onClick={convertToLimitMode} className="h-9 shrink-0 rounded-lg bg-ink px-3 text-[13px] font-bold text-white">남은 수량 방식으로 바꾸기</button> : v2Switch(stockManagementEnabled, () => setStockManagementEnabled((v) => !v), "옵션별 재고 관리"))
                : v2Row("남은 수량", "비우면 무제한 · 숫자를 넣으면 그만큼만 판매 · 0이면 품절", null)}
              {/* 격자는 기존 화면과 같은 JSX(stockGrid) — 계산·핸들러 무변경이라 스타일도 기존 그대로 둔다 */}
              {stockGrid}
            </section>

            {/* [2026-10-25 사장님] 새 배치에 빠져 있던 「한눈에 정보」 칩 — 옛 폼과 같은 state·저장(specChipsText → product_note.spec_chips, 비우면 키 생략). 손님 옵션 창 사진 아래 칩 */}
            <section className={v2Section}>
              <label className={v2Label} htmlFor="v2-spec-chips">한눈에 정보 (선택)</label>
              <input
                id="v2-spec-chips"
                value={specChipsText}
                onChange={(e) => { setFormTouched(true); setSpecChipsText(e.target.value); }}
                placeholder="쉼표로 구분 · 예: 면 100%, 블랙 S~M 품절"
                className={v2Input}
              />
              {(() => {
                const chips = normalizeSpecChips(specChipsText);
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {chips.map((c) => (
                      <span key={c} className="rounded-full bg-surface-2 px-2 py-1 text-[12px] font-semibold text-ink [overflow-wrap:anywhere]">{c}</span>
                    ))}
                    <span className="text-[12px] text-ink-mute">{chips.length === 0 ? "손님 옵션 창 사진 아래에 보여요 · 지우면 안 보여요" : `${chips.length}개 · 손님 옵션 창에 보여요 · 지우려면 글자를 지우고 저장`}</span>
                  </div>
                );
              })()}
            </section>

            <section className={v2Section}>
              <span className={v2Label}>분류</span>
              <div className="flex flex-wrap gap-2">
                {categoryChips.map((c) => {
                  const on = category === c;
                  const isCustom = !PRESET_CATEGORIES.includes(c);
                  return (
                    <span key={c} className={`inline-flex h-9 items-center rounded-full border text-[13px] ${on ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink-soft"}`}>
                      <button type="button" aria-pressed={on} onClick={() => setCategory((cur) => (cur === c ? "" : c))} className={`inline-flex h-full items-center ${isCustom ? "pl-3 pr-1" : "px-3"}`}>{c}</button>
                      {isCustom ? <button type="button" aria-label={`${c} 삭제`} onClick={() => removeCustomCategory(c)} className="inline-flex h-full items-center pl-1 pr-3 leading-none">×</button> : null}
                    </span>
                  );
                })}
                {!addingCategory ? (
                  <button type="button" onClick={() => setAddingCategory(true)} className="h-9 rounded-full border border-dashed border-line bg-surface px-3 text-[13px] text-ink-mute hover:bg-surface-2">추가</button>
                ) : null}
              </div>
              {addingCategory ? (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    autoFocus
                    aria-label="분류 이름"
                    placeholder="분류 이름"
                    value={newCategoryText}
                    onChange={(e) => setNewCategoryText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmAddCategory(); } }}
                    className={v2Input}
                  />
                  <button type="button" onClick={confirmAddCategory} className="h-11 shrink-0 rounded-xl bg-ink px-4 text-[13px] font-bold text-white">추가</button>
                  <button type="button" onClick={() => { setAddingCategory(false); setNewCategoryText(""); }} className="h-11 shrink-0 rounded-xl border border-line bg-surface px-4 text-[13px] text-ink hover:bg-surface-2">취소</button>
                </div>
              ) : null}
              <label className="mt-2 flex items-center gap-2 text-[12px] text-ink-soft">
                <input type="checkbox" checked={customerCategoryVisible} onChange={(e) => setCustomerCategoryVisible(e.target.checked)} className="h-4 w-4 accent-ink" />
                손님 분류 버튼에 표시
              </label>
            </section>

            <section className={v2Section}>
              <span className={v2Label}>배송</span>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1" role="group" aria-label="배송">
                {([["normal", "일반"], ["vendor", "업체1"], ["vendor2", "업체2"]] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={shippingType === value} onClick={() => setShippingType(value)}
                    className={`h-10 rounded-lg text-[13px] font-semibold ${shippingType === value ? "bg-surface text-ink" : "text-ink-mute hover:text-ink"}`}>{label}</button>
                ))}
              </div>
            </section>

            {/* [2026-10-21 a2-5] 브랜드 묶음(예: 나이키 아래 세부상품 여러 개) 진입로 — a2-2 새 배치에서 빠져 있던 것.
                누르면 details 가 생겨 이 폼은 기존 묶음 화면으로 넘어간다(기존 openBrandDetailEditorForNew 그대로). */}
            <section className={v2Section}>
              {v2Row("세부상품 여러 개로 묶기", "브랜드 하나 아래 상품 여러 개 · 상품별 가격·사진", (
                <button type="button" onClick={openBrandDetailEditorForNew}
                  className="h-9 shrink-0 rounded-lg border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">
                  + 세부상품 추가
                </button>
              ))}
            </section>

            {realColors.length === 0 ? (
              <section className={v2Section}>
                {v2Row("손님이 상품번호·옵션 직접 적기", "색상 칸 대신 글로 적음 · 주문서 옵션 칸에 저장", v2Switch(customInputEnabled, () => {
                  const next = !customInputEnabled;
                  setFormTouched(true);
                  setCustomInputEnabled(next);
                  if (next && !customInputLabel.trim()) setCustomInputLabel("상품번호 · 옵션(색상·사이즈)");
                  if (!next && colorText.trim() === "") setColorText("없음");
                }, "손님이 상품번호·옵션 직접 적기"))}
              </section>
            ) : null}

            <section className={v2Section}>
              <button type="button" aria-expanded={v2MoreOpen} onClick={() => setV2MoreOpen((v) => !v)} className="flex h-11 w-full items-center justify-between rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink hover:bg-surface-2">
                더 보기 <span aria-hidden>{v2MoreOpen ? "▴" : "▾"}</span>
              </button>
              {v2MoreOpen ? (
                <div className="mt-3 space-y-4">
                  <div>
                    <span className={v2Label}>바로구매</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" aria-pressed={instant} onClick={() => { setFormTouched(true); setOrderNoticeMode("instant"); setBadgeTypes((prev) => prev.includes("direct") ? prev : [...prev, "direct"]); }}
                        className={`h-10 rounded-xl border text-[13px] font-semibold ${instant ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink-soft hover:bg-surface-2"}`}>바로구매 가능</button>
                      <button type="button" aria-pressed={!instant} onClick={() => { setFormTouched(true); setOrderNoticeMode("live_only"); setBadgeTypes((prev) => prev.filter((x) => x !== "direct")); }}
                        className={`h-10 rounded-xl border text-[13px] font-semibold ${!instant ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink-soft hover:bg-surface-2"}`}>방송 접수 후 구매</button>
                    </div>
                    <div className={v2Hint}>{instant ? "방송 접수 없이 바로 주문" : "방송에서 접수한 손님만 주문"}</div>
                  </div>

                  <div>
                    <span className={v2Label}>수동 뱃지</span>
                    <div className="flex flex-wrap gap-4">
                      {([["special", "특가"], ["limit", "마감임박"], ["pick", "루루픽"], ["overseas", "해외배송"]] as const).map(([value, label]) => (
                        <label key={value} className="flex items-center gap-2 text-[13px] text-ink">
                          <input type="checkbox" checked={badgeTypes.includes(value)} onChange={() => setBadgeTypes((prev) => (prev.includes(value) ? prev.filter((x) => x !== value) : [...prev, value]))} className="h-4 w-4 accent-ink" />
                          {label}
                        </label>
                      ))}
                    </div>
                    <div className={v2Hint}>신상·급상승·베스트·인기는 자동 · 업체배송은 배송에서 고르면 자동</div>
                  </div>

                  <div>
                    <label className={v2Label} htmlFor="v2-product-description">상세설명</label>
                    <textarea id="v2-product-description" className="min-h-24 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:border-ink" placeholder="선택" value={description} onChange={(e) => { setFormTouched(true); setDescription(e.target.value); }} />
                  </div>

                  <div>
                    <span className={v2Label}>할인표시</span>
                    <DiscountDisplayEditor value={discountDisplay} actualPrice={moneyNumber(priceText)} onChange={value=>{setDiscountDisplay(prev=>({...prev,...value}));setFormTouched(true);}}/>
                  </div>

                  <div>
                    {v2Row("1인 구매제한", purchaseLimitEnabled ? "한 사람(카톡 계정)당 개수 제한" : "제한 없음", v2Switch(purchaseLimitEnabled, () => setPurchaseLimitEnabled((v) => !v), "1인 구매제한"))}
                    {purchaseLimitEnabled ? (
                      <div className="flex items-center gap-2">
                        <span className="flex-1 text-[13px] text-ink">1인당 최대</span>
                        <input aria-label="1인당 최대 개수" className="h-10 w-24 rounded-xl border border-line bg-surface px-3 text-right text-sm tabular-nums text-ink outline-none" type="number" min={1} inputMode="numeric" value={purchaseLimitText} onFocus={(e) => { const t = e.currentTarget; requestAnimationFrame(() => t.select()); }} onChange={(e) => setPurchaseLimitText(e.target.value)} />
                        <span className="text-[13px] text-ink-mute">개</span>
                      </div>
                    ) : null}
                  </div>

                  <div>
                    {v2Row("고객 노출", isVisible ? "손님 주문서에 보임" : "숨김 — 손님에게 안 보임", v2Switch(isVisible, () => setIsVisible((v) => !v), "고객 노출"))}
                    {v2Row("무료나눔", freeProductEnabled ? "0원 — 손님에게 선물" : "끔", v2Switch(freeProductEnabled, () => setFreeProductEnabled((v) => !v), "무료나눔"))}
                    {/* [2026-10-21 a2-7] DB 실측: 이 토글을 켠 상품 1개(상품번호 직접 적기 8개·90일 주문 324건과 겹침 0). 새 폼에선 이미 켜진 상품에만 보여 끌 수 있게 — 새로 켜는 길은 없앰(저장 로직 무변경) */}
                    {customerDetailInputEnabled && v2Row("세부상품명 손님 직접입력", customerDetailInputUnavailable ? "세부상품 선택형에는 못 씀" : "손님이 적은 글이 상품명이 됨 · 송장·물건챙기기에 그 이름", v2Switch(!customerDetailInputUnavailable && customerDetailInputEnabled, () => setCustomerDetailInputEnabled((v) => !v), "세부상품명 손님 직접입력", customerDetailInputUnavailable))}
                  </div>
                </div>
              ) : null}
            </section>
          </div>

          <div className="flex shrink-0 justify-end gap-2 border-t border-line bg-surface px-4 py-3">
            <button type="button" onClick={() => void saveProduct()} disabled={saving} className="h-[52px] rounded-xl bg-ink px-8 text-sm font-bold text-white disabled:opacity-50">{saving ? "저장 중…" : "저장"}</button>
          </div>
        </div>
        {brandDetailEditorModal}
      </div>
    );
  }

  return (
    <div
      className="ruru-product-sian"
      style={{ position: "fixed", inset: 0, zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", background: "transparent", padding: "16px" }}
    >
      {/* .modal */}
      <div style={{ width: "560px", maxWidth: "100%", maxHeight: "calc(100vh - 32px)", display: "flex", flexDirection: "column", background: "var(--color-surface)", borderRadius: "12px", boxShadow: "0 0 0 2px var(--color-rose-deep), 0 8px 40px rgba(0,0,0,0.35)", overflow: "hidden", transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }}>

        {/* .modal-hd */}
        <div onMouseDown={onHeaderMouseDown} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderBottom: "1px solid var(--color-line)", background: "var(--color-surface-2)", cursor: "grab", userSelect: "none" }}>
          <h2 style={{ fontSize: "14px", fontWeight: 500, color: "var(--color-ink)", margin: 0 }}>{isEditMode ? "상품 수정" : "+ 새 상품 등록"}</h2>
          <span onClick={() => { void requestClose(); }} style={{ fontSize: "20px", color: "var(--color-ink-mute)", cursor: "pointer", lineHeight: 1 }}>×</span>
        </div>

        {/* .modal-body */}
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 16px" }}>

          {/* [2026-09-24] 사진에 안내문구를 넣을지 — 이 화면에서 올리는 «모든» 사진에 적용된다.
                기본값은 설정 › 상품사진 문구. 여러 장을 한 번에 골라도 전부 같은 값으로 들어간다. */}
          <ProductImageNoticeToggle />

          {/* .top-row : 사진(120) + 필드 */}
          <div style={{ display: "grid", gridTemplateColumns: (isMobile || !brandGroupActive) ? "1fr" : "120px 1fr", gap: "12px", marginBottom: "12px" }}>
            {/* [2026-08-29] 모바일에선 1열로 떨어지는데 폭이 120px 로 고정돼 있어 화면이 어색했다 */}
            {/* [2026-09-09 사장님 지적] 사진 10장이 «세로 한 줄»로 쌓이고 오른쪽이 통째로 비었다.
                  원인: 바로 위 그리드는 브랜드상품이 아니면 «1열(1fr)» 인데, 이 칸 폭만 120px 로
                  고정돼 있어 74px 사진이 한 줄에 하나씩만 들어갔다. 그리드 조건과 폭을 맞춘다. */}
            <div style={{ width: isMobile || !brandGroupActive ? "100%" : "120px" }}>
              {brandGroupActive ? (
                // [2026-08-29] 예전에는 브랜드 상품이면 글자 썸네일로 고정돼 사진을 올릴 수가 없었다.
                //   → 사진을 올리면 그 사진을, 안 올리면 지금처럼 글자 썸네일을 쓴다.
                coverImages.length > 0 ? (
                  <div>
                    <ImagePicker label="" value={coverImages} maxFiles={1} uploadKind="cover" mode="cover" onChange={(next) => { setFormTouched(true); setCoverImages(next); }} triggerRef={coverUploadRef} />
                    <div style={{ marginTop: "4px", textAlign: "center", fontSize: "12px", lineHeight: 1.3, fontWeight: 800, color: "var(--color-ok-tx)" }}>
                      올린 사진이 대표로 쓰입니다<br />
                      <span style={{ color: "var(--color-ink-mute)", fontWeight: 700 }}>지우면 글자 썸네일로 돌아감</span>
                    </div>
                  </div>
                ) : (
                  <div>
                    <img
                      src={brandWordmarkImage}
                      alt={`${effectiveBrandKo} 대표 썸네일`}
                      style={{ width: isMobile ? "100%" : "120px", maxWidth: "220px", height: "120px", display: "block", objectFit: "cover", borderRadius: "8px", border: "1px solid var(--color-rose-line)", background: "var(--color-surface-2)" }}
                    />
                    <div style={{ marginTop: "6px" }}>
                      <ImagePicker label="" value={coverImages} maxFiles={1} uploadKind="cover" mode="cover" onChange={(next) => { setFormTouched(true); setCoverImages(next); }} triggerRef={coverUploadRef} />
                    </div>
                    <div style={{ marginTop: "4px", textAlign: "center", fontSize: "12px", lineHeight: 1.3, fontWeight: 800, color: "var(--color-rose-deep)" }}>
                      브랜드 글자 썸네일 자동 적용<br />
                      <span style={{ color: "var(--color-ink-mute)", fontWeight: 700 }}>사진을 올리면 그걸 씁니다</span>
                    </div>
                  </div>
                )
              ) : (
                // [2026-09-03 재설계 1단계] 대표(1)+상세(5) 분리 → 한 줄 최대 10장, 첫 장이 대표(★로 변경)
                //   저장은 기존 그대로: 첫 장 → image_url(coverImages), 나머지 → detail_image_urls(detailImages)
                <ImagePicker
                  label="사진 (최대 10장 — 첫 장이 대표)"
                  value={[...coverImages, ...detailImages]}
                  maxFiles={10}
                  uploadKind="cover"
                  mode="strip"
                  onChange={(next) => { setFormTouched(true); setCoverImages(next.slice(0, 1)); setDetailImages(next.slice(1, 10)); }}
                  triggerRef={coverUploadRef}
                />
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div>
                <label style={fieldLabel}>상품명 <span style={{ color: "var(--color-rose-deep)", marginLeft: "2px" }}>*</span></label>
                <input
                  style={{ ...fieldInput, borderColor: nameError ? "var(--color-danger-tx)" : "var(--color-line)" }}
                  type="text"
                  placeholder="예: 스웨이드 로퍼"
                  value={productName}
                  onChange={(e) => { setFormTouched(true); setProductName(e.target.value); if (nameError) setNameError(false); }}
                />
                {nameError ? <div style={{ marginTop: "4px", fontSize: "12px", color: "var(--color-danger-tx)" }}>상품명은 필수입니다</div> : null}
              </div>
              <div>
                <label style={fieldLabel}>{brandGroupActive ? <>대표가 <span style={{ fontSize: "12px", fontWeight: 400, color: "var(--color-ink-mute)" }}>(세부상품 판매가의 기준 — 판매가 = 대표가 + 추가금)</span></> : <>가격 <span style={{ fontSize: "12px", fontWeight: 400, color: "var(--color-ink-mute)" }}>(비우면 손님 직접입력)</span></>}</label>
                <div style={{ position: "relative" }}>
                  <input style={{ ...fieldInput, paddingRight: "32px", opacity: freeProductEnabled ? 0.45 : 1 }} type="text" inputMode="numeric" placeholder="59,000" value={freeProductEnabled ? "0" : priceText} disabled={freeProductEnabled} onChange={(e) => { setFormTouched(true); setPriceText(formatNumberWithComma(e.target.value)); }} />
                  <span style={{ position: "absolute", right: "11px", top: "50%", transform: "translateY(-50%)", fontSize: "13px", color: "var(--color-ink-mute)", pointerEvents: "none" }}>원</span>
                </div>
                {/* [2026-08-29] 세부상품 판매가는 "대표가 + 추가금"이라 대표가를 바꾸면 같이 움직인다.
                    모르고 바꾸면 여러 상품 값이 한꺼번에 틀어지므로 미리 알려준다. */}
                {details.length > 0 && !freeProductEnabled ? (
                  <div style={{ marginTop: "4px", fontSize: "12px", fontWeight: 800, color: "var(--color-warn-tx)", lineHeight: 1.45 }}>
                    ⚠ 이 값을 바꾸면 세부상품 {details.length}개의 판매가가 <b>같이 움직입니다</b> (판매가 = 이 값 + 추가금)
                  </div>
                ) : null}
                {!brandGroupActive ? (
                  <div style={{ marginTop: "8px" }}>
                    <label style={fieldLabel}>입금가 <span style={{ fontSize: "12px", fontWeight: 400, color: "var(--color-ink-mute)" }}>(선택 · 창고에 내는 1개 값 · 손님에겐 안 보임)</span></label>
                    <div style={{ position: "relative" }}>
                      <input style={{ ...fieldInput, paddingRight: "32px" }} type="text" inputMode="numeric" placeholder="미입력" value={costText} onChange={(e) => { setFormTouched(true); setCostText(formatNumberWithComma(e.target.value)); }} />
                      <span style={{ position: "absolute", right: "11px", top: "50%", transform: "translateY(-50%)", fontSize: "13px", color: "var(--color-ink-mute)", pointerEvents: "none" }}>원</span>
                    </div>
                  </div>
                ) : null}
                {!brandGroupActive&&<DiscountDisplayEditor value={discountDisplay} actualPrice={moneyNumber(priceText)} onChange={value=>{setDiscountDisplay(prev=>({...prev,...value}));setFormTouched(true);}}/>}
              </div>
              <div>
                <label style={fieldLabel}>배송</label>
                <select style={fieldInput} value={shippingType} onChange={(e) => setShippingType(e.target.value)}>
                  <option value="normal">일반배송 (기본)</option>
                  <option value="vendor">업체배송 1</option>
                  <option value="vendor2">업체배송 2</option>
                </select>
              </div>
            </div>
          </div>


              {/* [2026-09-03 화면 통합] 세부상품 진입로 — 넣는 순간 자동으로 묶음 상품이 된다 (갈래 선택 없음) */}
          <input
            ref={bulkRowPhotoInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ""; void addRowsFromPhotoFiles(files); }}
            style={{ display: "none" }}
          />
          {!brandGroupActive && !legacyComboLoaded && details.length === 0 ? (
            <div
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => { event.preventDefault(); void addRowsFromPhotoFiles(Array.from(event.dataTransfer?.files || [])); }}
              style={{ marginTop: "6px", border: "1.5px dashed var(--color-rose-line)", borderRadius: "8px", background: "var(--color-rose-soft)", padding: "8px", textAlign: "center" }}
            >
              <button
            type="button"
            onClick={openBrandDetailEditorForNew}
            style={{ border: "none", borderRadius: "8px", background: "var(--color-rose-deep)", color: "#fff", padding: "8px 16px", fontSize: "13px", fontWeight: 900, cursor: "pointer" }}
              >세부상품 추가</button>
              <div
            onClick={() => bulkRowPhotoInputRef.current?.click()}
            style={{ marginTop: "6px", fontSize: "11px", fontWeight: 700, color: "var(--color-ink-mute)", cursor: "pointer" }}
              >사진 여러 장 끌어놓으면 장수만큼 생성</div>
            </div>
          ) : null}

          {/* [2026-09-03 최종 구조] 자세히 — 미리보기·옵션·재고·구매제한·노출·고급을 한 줄 뒤로 */}
          {!effectiveDetailOpen ? (
            <button
              type="button"
              onClick={() => setDetailPanelOpen(true)}
              style={{ width: "100%", marginBottom: "12px", padding: "12px 12px", border: "1px dashed var(--color-rose-line)", borderRadius: "8px", background: "var(--color-surface)", color: "var(--color-rose-deep)", fontSize: "12px", fontWeight: 800, cursor: "pointer", textAlign: "left" }}
            >
              ▾ 자세히 열기 — 옵션(색상·사이즈) · 재고 · 노출 · 카테고리 · 뱃지 · 설명
              <span style={{ display: "block", marginTop: "4px", fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)" }}>
                지금 설정 · {(() => { const parts = [effectiveCustomInputLabel && realColors.length === 0 ? "색상 안 씀" : colors.length === 0 ? "색상 손님이 적음" : colors.every((c) => c === "없음") ? "색상 안 씀" : `색상 ${realColors.length}개`, sizes.length === 0 ? "사이즈 손님이 적음" : sizes.every((c) => c === "없음") ? "사이즈 안 씀" : `사이즈 ${realSizes.length}개`, effectiveCustomInputLabel && realColors.length === 0 ? `고객 직접입력: ${effectiveCustomInputLabel}` : "", stockManagementEnabled ? "재고 관리함" : "재고 안 셈", isVisible ? "손님에게 보임" : "숨김"]; return parts.filter(Boolean).join(" · "); })()}
              </span>
            </button>
          ) : null}

          {effectiveDetailOpen ? (<>
          {/* [2026-08-29 사장님 요청] 손님 화면 미리보기
              예전에는 등록을 마치고 주문서를 직접 열어봐야 어떻게 보이는지 알 수 있었다.
              → 지금 입력 중인 값 그대로, 손님 상품목록에 나올 카드를 그 자리에서 보여준다.
              ⚠️ 표시 전용이다. 저장되는 값과 계산식은 건드리지 않는다. */}
          <div style={{ marginBottom: "12px", border: "1px solid var(--color-rose-line)", borderRadius: "8px", background: "var(--color-rose-soft)", overflow: "hidden" }}>
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "8px 12px", border: "none", background: "transparent", cursor: "pointer" }}
            >
              <span style={{ fontSize: "12px", fontWeight: 900, color: "var(--color-rose-deep)" }}>손님 화면 미리보기</span>
              <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-ink-mute)" }}>{previewOpen ? "접기 ▲" : "펴기 ▼"}</span>
            </button>

            {previewOpen ? (() => {
              // 손님 목록 카드와 같은 기준으로 값 만들기
              const basePrice = freeProductEnabled ? 0 : moneyNumber(priceText);
              const plusList = details.map((n) => Math.max(0, Number(detailPlus[n]) || 0));
              const minPlus = plusList.length > 0 ? Math.min(...plusList) : 0;
              const maxPlus = plusList.length > 0 ? Math.max(...plusList) : 0;
              const lowest = basePrice + minPlus;

              const priceText2 = brandGroupActive
                ? `최저가 ${lowest.toLocaleString("ko-KR")}원 부터 ~`
                : freeProductEnabled
                  ? "0원 · 무료나눔"
                  : basePrice > 0
                    ? maxPlus > 0
                      ? `${lowest.toLocaleString("ko-KR")}원 ~`
                      : `${basePrice.toLocaleString("ko-KR")}원`
                    : "가격 직접입력";

              const uploadedCover = resolveProductImageUrl(coverImages[0] || "");
              // [2026-09-03] 미리보기도 실제 손님 화면과 동일한 폴백: 사진 → (브랜드 워드마크) → 자동 그림 → 글자 카드
              const autoThumb = productAutoThumbUrl(productName.trim(), category.trim()) || productNameThumbnail(productName.trim() || "상품", category.trim());
              const cover = brandGroupActive
                ? (uploadedCover || brandWordmarkImage)
                : (resolveProductImageUrl(coverImages[0] || detailImages[0] || Object.values(detailPhotos)[0] || "") || autoThumb);

              const badgeChip = (bg: string, color: string, text: string) => (
                <span key={text} style={{ fontSize: "11px", fontWeight: 800, color, background: bg, borderRadius: "4px", padding: "2px 4px" }}>{text}</span>
              );

              return (
                <div style={{ padding: "0 12px 12px" }}>
                  <div style={{ border: "1px solid var(--color-line-soft)", borderRadius: "12px", background: "var(--color-surface)", padding: "12px", display: "flex", gap: "8px", alignItems: "center" }}>
                    <div style={{ width: "68px", height: "68px", flexShrink: 0, borderRadius: "8px", overflow: "hidden", background: "var(--color-line-soft)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <img src={cover} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "4px" }}>
                        {badgeTypes.includes("new") ? badgeChip("var(--color-ok-bg)", "var(--color-ok-tx)", "신상") : null}
                        {badgeTypes.includes("hot") ? badgeChip("var(--color-danger-bg)", "var(--color-danger-tx)", "급상승") : null}
                        {badgeTypes.includes("special") ? badgeChip("var(--color-warn-bg)", "var(--color-warn-tx)", "특가") : null}
                        {badgeTypes.includes("limit") ? badgeChip("var(--color-warn-bg)", "var(--color-warn-tx)", "마감임박") : null}
                        {badgeTypes.includes("pick") ? badgeChip("var(--color-rose-soft)", "var(--color-rose-deep)", "루루픽") : null}
                        {badgeTypes.includes("direct") ? badgeChip("var(--color-info-bg)", "var(--color-info-tx)", "바로구매") : null}
                        {badgeTypes.includes("overseas") ? badgeChip("var(--color-ok-bg)", "var(--color-ok-tx)", "해외배송") : null}
                        {freeProductEnabled ? badgeChip("var(--color-ok-bg)", "var(--color-ok-tx)", "무료나눔") : null}
                        {shippingType !== "normal" ? badgeChip("var(--color-info-bg)", "var(--color-info-tx)", "업체배송") : null}
                      </div>
                      <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--color-ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {productName.trim() || "상품명을 입력하세요"}
                      </div>
                      {details.length > 1 ? (
                        <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", marginTop: "2px" }}>
                          {brandGroupActive
                            ? `세부상품 ${details.length - detailHidden.length}가지 · 상품별 금액이 달라요`
                            : `종류 ${details.length}가지 · 눌러서 선택`}
                        </div>
                      ) : null}
                      <div style={{ marginTop: "4px", fontSize: "14px", fontWeight: 800, color: "var(--color-rose-deep)" }}>{priceText2}</div>
                    </div>
                    <div style={{ flexShrink: 0, height: "30px", padding: "0 12px", borderRadius: "8px", background: "var(--color-rose-deep)", color: "#fff", fontSize: "11px", fontWeight: 800, display: "flex", alignItems: "center" }}>
                      {details.length > 1 || colors.length > 0 || sizes.length > 0 ? "상품 선택" : "장바구니 담기"}
                    </div>
                  </div>

                  {/* 손님이 못 보는 상태를 미리 알려준다 */}
                  <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "4px" }}>
                    {!productName.trim() ? <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-danger-tx)" }}>· 상품명이 없으면 저장되지 않습니다</span> : null}
                    {!brandGroupActive && !uploadedCover && !detailImages[0] ? <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-ok-tx)" }}>· 사진이 없으면 상품명에 맞는 자동 그림이 나갑니다 (위 미리보기 그대로 · 사진 올리면 교체)</span> : null}
                    {!isVisible ? <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-warn-tx)" }}>· 고객 노출이 꺼져 있어 손님 화면에 아예 안 보입니다</span> : null}
                    {details.length > 0 && detailHidden.length === details.length ? <span style={{ fontSize: "12px", fontWeight: 800, color: "var(--color-danger-tx)" }}>· 세부상품이 전부 숨김이라 손님이 고를 수 있는 게 없습니다</span> : null}
                  </div>
                </div>
              );
            })() : null}
          </div>

          {groupTitle("①", "옵션 · 재고 · 노출", "손님이 고르는 것 · 몇 개 파는지")}
          {optionStockSection}

          {/* 고객노출 / 구매제한 */}
          <div style={{ marginBottom: "12px" }}>
            <div style={toggleRow}>
              <div>
                <div style={{ fontSize: "13px", color: "var(--color-ink)" }}>고객 노출</div>
                <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", marginTop: "1px" }}>손님 주문 페이지에 표시</div>
              </div>
              <div onClick={() => setIsVisible((v) => !v)} style={tgStyle(isVisible)}><span style={tgKnob(isVisible)} /></div>
            </div>

          </div>

          {/* [2026-09-03 재설계 순서 확정] ⚙ 고급 설정은 시안대로 맨 아래(등록 버튼 위) — 방송 중 쓰는 옵션·재고가 먼저 보이게 */}
          {groupTitle("②", "분류 · 뱃지", "손님 목록에서 어떻게 보일지")}
          {/* 카테고리 */}
          <div style={{ marginBottom: "12px" }}>
            <div style={sectionLabel}>카테고리</div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {categoryChips.map((c) => {
                const on = category === c;
                const isCustom = !PRESET_CATEGORIES.includes(c);
                return (
                  <div
                    key={c}
                    onClick={() => setCategory((cur) => (cur === c ? "" : c))}
                    style={{ padding: "6px 12px", borderRadius: "20px", border: "1px solid " + (on ? "var(--color-rose-line)" : "var(--color-line)"), fontSize: "12px", cursor: "pointer", color: on ? "var(--color-rose-deep)" : "var(--color-ink-mute)", background: on ? "var(--color-rose-soft)" : "#fff", fontWeight: on ? 500 : 400, display: "flex", alignItems: "center", gap: "4px" }}
                  >
                    {c}
                    {isCustom ? (
                      <span onClick={(e) => { e.stopPropagation(); removeCustomCategory(c); }} style={{ fontSize: "14px", color: "var(--color-rose-deep)", lineHeight: 1, marginLeft: "2px" }}>×</span>
                    ) : null}
                  </div>
                );
              })}
              {!addingCategory ? (
                <div onClick={() => setAddingCategory(true)} style={{ padding: "6px 12px", borderRadius: "20px", border: "1px dashed var(--color-line)", fontSize: "12px", cursor: "pointer", color: "var(--color-ink-mute)", background: "var(--color-surface)" }}>+ 추가</div>
              ) : null}
            </div>
            {addingCategory ? (
              <div style={{ display: "flex", gap: "6px", marginTop: "6px", alignItems: "center" }}>
                <input
                  autoFocus
                  placeholder="카테고리명"
                  value={newCategoryText}
                  onChange={(e) => setNewCategoryText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmAddCategory(); } }}
                  style={{ flex: 1, fontSize: "13px", padding: "8px 8px", border: "1px solid var(--color-rose-deep)", borderRadius: "8px", outline: "none" }}
                />
                <button type="button" onClick={confirmAddCategory} style={{ padding: "8px 12px", borderRadius: "8px", background: "var(--color-rose-deep)", color: "#fff", border: "none", fontSize: "12px", cursor: "pointer" }}>확인</button>
                <button type="button" onClick={() => { setAddingCategory(false); setNewCategoryText(""); }} style={{ padding: "8px 8px", borderRadius: "8px", border: "1px solid var(--color-line)", background: "var(--color-surface)", fontSize: "12px", cursor: "pointer", color: "var(--color-ink-mute)" }}>취소</button>
              </div>
            ) : null}
            <label
              style={{
                marginTop: "8px",
                padding: "8px 12px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                border: "1px solid var(--color-line)",
                borderRadius: "8px",
                background: "var(--color-rose-soft)",
                cursor: "pointer",
              }}
            >
              <span style={{ minWidth: 0 }}>
                <span style={{ display: "block", fontSize: "12px", fontWeight: 800, color: "var(--color-ink)" }}>고객 카테고리 버튼에 표시</span>
                <span style={{ display: "block", marginTop: "2px", fontSize: "12px", lineHeight: 1.45, color: "var(--color-ink-mute)" }}>
                  꺼도 상품은 ‘전체’ 목록에서 정상적으로 보여요.
                </span>
              </span>
              <input
                type="checkbox"
                checked={customerCategoryVisible}
                onChange={(event) => setCustomerCategoryVisible(event.target.checked)}
                aria-label="고객 카테고리 버튼에 표시"
                style={{ width: "20px", height: "20px", flexShrink: 0, accentColor: "var(--color-rose-deep)", cursor: "pointer" }}
              />
            </label>
          </div>

          {/* 상품 뱃지 */}
          <div style={{ marginBottom: "12px" }}>
            <div style={sectionLabel}>상품 뱃지</div>
            <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", marginBottom: "6px", lineHeight: 1.6 }}>
              손님 상품 목록에 표시되는 뱃지 · <b style={{ color: "var(--color-ok-tx)" }}>배지를 하나도 안 골라도 자동으로 붙습니다</b> — 신상(등록 7일) · 급상승(담김 많거나 판매 상위 10%) · 루루픽(판매 상위 3%) · 「N개 남음」(재고) · 「방송 중 N개 주문」(실시간) · 「판매 N개」 · 「재구매 N명」. 배지는 «더» 강조하고 싶을 때만 누르세요.
              <br />해외배송 뱃지는 직접 골라야 붙습니다
            </div>
            <style>{`@keyframes shimmer{0%,100%{opacity:1}50%{opacity:0.6}}`}</style>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {/* [2026-07-10] 해외배송 배지 추가 (표시 전용 — 배송비/배송 로직과 무관) */}
              {([["none", "없음"], ["new", "신상"], ["hot", "급상승"], ["special", "특가"], ["limit", "마감임박"], ["pick", "루루픽"], ["overseas", "해외배송"]] as const).map(([v, l]) => {
                const on = v === "none" ? badgeTypes.length === 0 : badgeTypes.includes(v);
                return (
                  <div
                    key={v}
                    onClick={() =>
                      v === "none"
                        ? setBadgeTypes([])
                        : setBadgeTypes((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]))
                    }
                    style={{ padding: "6px 12px", borderRadius: "8px", border: "1px solid " + (on ? "var(--color-rose-deep)" : "var(--color-line)"), fontSize: "12px", fontWeight: 600, cursor: "pointer", color: on ? "#fff" : "var(--color-ink-soft)", background: on ? "var(--color-rose-deep)" : "#fff", animation: v === "hot" ? "shimmer 1.5s ease-in-out infinite" : undefined }}
                  >
                    {l}
                  </div>
                );
              })}
            </div>
          </div>
          {/* [2026-09-22 사장님] 「특정상품에 개별로」 — 이 상품만의 주문 안내 문구.
                손님 상품창의 «수량·금액 줄 바로 위»에 한 줄로 뜬다.
                기본은 «기본값 따름»(설정 → 주문서 표시) → 등록할 때마다 고를 필요가 없고,
                다른 상품만 골라서 바꾼다. 저장 자리는 product_note JSON(키 2개) — DB 변경 없음.
                ⚠ 표시 전용 — 주문을 «막지» 않는다. */}
          <div style={{ marginBottom: "12px" }}>
            <div style={sectionLabel}>상품명 앞 배지</div>
            {/* [2026-12-03 00:48 사장님 「상품등록 수정에서 내가 선택할 수 있게」] ③ 「안 건드려도 됩니다」 칸 안에 묻혀 있던 바로구매 버튼을
                ② 상품 뱃지 바로 아래로 올리고, 버튼 글자를 손님 카드에 붙는 배지 그대로(방송접수 필수 / 바로구매 가능)로. 저장 키·판정 무변경. */}
            {/* [51 2026-10-20 사장님] 바로구매는 이 버튼 2개로 하나 — 손님 화면 판정(isInstantOrderProduct)·저장 키(order_notice_mode)는 그대로.
                고른 값: 「바로구매 가능」=instant(+배지 direct) / 「방송 접수 후 구매」=live_only(배지 direct 뺌). 그 외 옛 값(off·custom)은 「방송 접수 후 구매」 쪽으로 보인다. */}
            {(() => {
              const instant = orderNoticeMode === "instant";
              const btn = (on: boolean, tone: string): CSSProperties => ({ flex: 1, height: "44px", boxSizing: "border-box", borderRadius: "8px", fontSize: "14px", fontWeight: on ? 800 : 600, cursor: "pointer", border: on ? `1px solid ${tone}` : "1px solid var(--color-line)", background: on ? tone : "var(--color-surface)", color: on ? "#fff" : "var(--color-ink-soft)" });
              return (
                <>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button type="button" aria-pressed={!instant} style={btn(!instant, "var(--color-danger-tx)")} onClick={() => { setFormTouched(true); setOrderNoticeMode("live_only"); setBadgeTypes((prev) => prev.filter((x) => x !== "direct")); }}>방송접수 필수</button>
                    <button type="button" aria-pressed={instant} style={btn(instant, "var(--color-info-tx)")} onClick={() => { setFormTouched(true); setOrderNoticeMode("instant"); setBadgeTypes((prev) => prev.includes("direct") ? prev : [...prev, "direct"]); }}>바로구매 가능</button>
                  </div>
                  <div style={{ marginTop: "6px", fontSize: "12px", color: "var(--color-ink-mute)" }}>
                    {instant ? "손님 상품명 앞 파란 「바로구매 가능」 배지 + 옵션창 「방송 접수 없이 바로 구매 가능!」" : "손님 상품명 앞 빨간 「방송접수 필수」 배지 + 옵션창 「방송 접수 완료 후 구매 가능!」"}
                  </div>
                  <div style={{ marginTop: "2px", fontSize: "12px", color: "var(--color-ink-mute)" }}>쇼핑몰에 진열한 상품은 이 설정과 상관없이 항상 「바로 주문」이에요</div>
                </>
              );
            })()}
          </div>

          {groupTitle("③", "설명 · 가끔 쓰는 것", "안 건드려도 됩니다")}
          {/* [2026-09-03 재설계 6단계] 방송 중 안 만지는 것들을 ⚙ 고급 설정 안으로 — 기능은 전부 그대로 */}
          <div style={{ marginBottom: "12px" }}>
            <div style={{ ...toggleRow, opacity: customerDetailInputUnavailable ? 0.55 : 1 }}>
              <div style={{ minWidth: 0, paddingRight: "8px" }}>
                <div style={{ fontSize: "13px", color: "var(--color-ink)", fontWeight: 800 }}>세부상품명 고객 직접입력</div>
                <div style={{ fontSize: "12px", color: "var(--color-ink-mute)", marginTop: "1px", lineHeight: 1.45 }}>
                  {customerDetailInputUnavailable
                    ? "등록된 세부상품 선택형에는 사용할 수 없음"
                    : customerDetailInputEnabled
                      ? "손님이 주문할 때 세부상품명을 직접 입력 · 주문서/송장/물건챙기기에 함께 표시"
                      : "(끄면 세부상품명 직접입력 칸 없음)"}
                </div>
              </div>
              <div
                onClick={() => {
                  if (customerDetailInputUnavailable) {
                    showAdminToast("이미 등록된 세부상품을 고르는 상품에는 고객 직접입력을 함께 사용할 수 없어요.", "warning");
                    return;
                  }
                  setCustomerDetailInputEnabled((v) => !v);
                }}
                style={tgStyle(!customerDetailInputUnavailable && customerDetailInputEnabled)}
              ><span style={tgKnob(!customerDetailInputUnavailable && customerDetailInputEnabled)} /></div>
            </div>

          </div>

          {/* [2026-09-03] 무료나눔 — 가끔 쓰는 기능이라 ⚙고급으로 (켜면 가격 0 고정, 기능 동일) */}
          <div style={{ marginBottom: "12px" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", fontWeight: 800, color: freeProductEnabled ? "var(--color-ok-tx)" : "var(--color-ink)", cursor: "pointer" }}>
              <input type="checkbox" checked={freeProductEnabled} onChange={(e) => setFreeProductEnabled(e.target.checked)} style={{ accentColor: "var(--color-ok-tx)" }} />
              무료나눔 상품 (0원 — 손님에게 선물)
            </label>
          </div>

          {/* [2026-09-20] 한눈에 정보 칩 — 손님이 긴 설명을 안 읽어도 되게 짧은 칩으로 (표시 전용) */}
          {linkedBrandParent ? <div style={{marginBottom:16}}><BrandDetailInfoEditor
            value={{mode:linkedInfoMode,chips:specChipsText.split(/[,\n]/),description}}
            parentPreview={resolveDetailInfo(linkedBrandParent)}
            onChange={info=>{setFormTouched(true);setLinkedInfoMode(info.mode);setSpecChipsText(info.chips.join(','));setDescription(info.description);}}
          /></div> : <div style={{ marginBottom: "12px" }}>
            <div style={sectionLabel}>한눈에 정보 (선택)</div>
            <input
              value={specChipsText}
              onChange={(e) => { setFormTouched(true); setSpecChipsText(e.target.value); }}
              placeholder="쉼표로 구분 · 예: 면 100%, 국내배송, 세탁기 가능"
              style={{ width: "100%", height: "36px", boxSizing: "border-box", fontSize: "13px", padding: "0 12px", border: "1px solid var(--color-line)", borderRadius: "8px", background: "var(--color-surface)", outline: "none" }}
            />
            {(() => {
              const chips = normalizeSpecChips(specChipsText);
              return (
                <div style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", minHeight: "20px" }}>
                  {chips.map((c) => (
                    <span key={c} style={{ maxWidth: "100%", boxSizing: "border-box", overflowWrap: "anywhere", fontSize: "12px", fontWeight: 800, background: "var(--color-rose-soft)", color: "var(--color-rose-deep)", borderRadius: "20px", padding: "4px 8px" }}>{c}</span>
                  ))}
                  <span style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}>
                    {chips.length === 0 ? "쉼표로 구분해 주세요 · 손님 옵션 창 위쪽에 보여요" : `${chips.length}개 · 손님 옵션 창에 이렇게 보여요`}
                  </span>
                </div>
              );
            })()}
          </div>}

          {/* 상세설명 */}
          {!linkedBrandParent && <div style={{ marginBottom: "12px" }}>
            <div style={sectionLabel}>상세설명</div>
            <textarea
              style={{ width: "100%", fontSize: "13px", padding: "8px 12px", border: "1px solid var(--color-line)", borderRadius: "8px", minHeight: "90px", resize: "vertical", background: "var(--color-surface)", fontFamily: "inherit", outline: "none" }}
              placeholder="상품 상세 설명 (선택)"
              value={description}
              onChange={(e) => { setFormTouched(true); setDescription(e.target.value); }}
            />
          </div>}

          </>) : null}

        </div>

        {/* footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderTop: "1px solid var(--color-line)", background: "var(--color-surface-2)", flexShrink: 0 }}>
          <div style={{ fontSize: "12px", color: "var(--color-ink-mute)" }}><span style={{ color: "var(--color-warn-tx)" }}>빠른등록:</span> 사진·이름·가격만 넣고 바로 — 나머지는 [자세히]에서 필요할 때만</div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" onClick={() => void saveProduct()} disabled={saving} style={{ padding: "8px 24px", borderRadius: "8px", background: saving ? "var(--color-line)" : isEditMode ? "var(--color-ok-tx)" : "var(--color-rose-deep)", color: "#fff", border: "none", fontSize: "13px", fontWeight: 500, cursor: saving ? "not-allowed" : "pointer" }}>{saving ? "저장 중..." : isEditMode ? "저장" : "등록"}</button>
          </div>
        </div>

      </div>

      {/* [2026-08-29] 이름 여러 개 붙여넣기 — 거래처 목록을 그대로 긁어 넣을 때 */}
      {bulkNamesOpen ? (
        <div
          onClick={(event) => { if (event.target === event.currentTarget) setBulkNamesOpen(false); }}
          style={{ position: "fixed", inset: 0, zIndex: 130, background: "rgba(20,12,16,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}
        >
          <div style={{ width: "min(440px, 94vw)", borderRadius: "12px", overflow: "hidden", background: "var(--color-surface)", boxShadow: "0 20px 60px rgba(0,0,0,0.28)" }}>
            <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--color-line)", fontSize: "14px", fontWeight: 900, color: "var(--color-ink)" }}>이름 여러 개 붙여넣기</div>
            <div style={{ padding: "16px" }}>
              <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)", marginBottom: "8px", lineHeight: 1.6 }}>
                한 줄에 하나씩 넣으세요. <b>이름, 판매가</b> 로 써도 됩니다.
              </div>
              <textarea
                value={bulkNamesText}
                onChange={(event) => setBulkNamesText(event.target.value)}
                placeholder={"BB-39 코트, 179000\nBB-40 코트, 179000\nBB-41 코트"}
                style={{ width: "100%", height: "140px", padding: "12px 12px", borderRadius: "8px", border: "1.5px solid var(--color-rose-line)", background: "var(--color-surface)", color: "var(--color-ink)", fontSize: "13px", fontWeight: 600, outline: "none", resize: "vertical", lineHeight: 1.6 }}
              />
              <div style={{ marginTop: "8px", fontSize: "12px", fontWeight: 700, color: "var(--color-ink-mute)", lineHeight: 1.6 }}>
                색상·사이즈는 <b>맨 아랫줄 상품과 똑같이</b> 채워집니다. 나중에 표에서 고치면 됩니다.
              </div>
            </div>
            <div style={{ padding: "12px 16px", borderTop: "1px solid var(--color-line)", background: "var(--color-surface-2)", display: "flex", gap: "8px", justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setBulkNamesOpen(false)} style={{ padding: "8px 12px", borderRadius: "8px", border: "1px solid var(--color-rose-line)", background: "var(--color-surface)", color: "var(--color-ink)", fontSize: "12px", fontWeight: 800, cursor: "pointer" }}>취소</button>
              <button
                type="button"
                onClick={() => {
                  const base = moneyNumber(priceText);
                  const rowsToAdd = bulkNamesText.split(/\r?\n+/).map((line) => line.trim()).filter(Boolean);
                  if (rowsToAdd.length === 0) { setBulkNamesOpen(false); return; }
                  rowsToAdd.forEach((line) => {
                    const parts = line.split(",");
                    const nm = String(parts[0] || "").trim();
                    const sale = Number(String(parts[1] || "").replace(/[^0-9]/g, "")) || 0;
                    addDetailRow(nm || undefined, sale > base ? sale : undefined);
                  });
                  setBulkNamesOpen(false);
                  showAdminToast(`${rowsToAdd.length}줄을 추가했어요. 사진과 가격을 채우고 저장하세요.`, "success");
                }}
                style={{ padding: "8px 16px", borderRadius: "8px", border: "none", background: "var(--color-rose-deep)", color: "#fff", fontSize: "12px", fontWeight: 900, cursor: "pointer" }}
              >추가</button>
            </div>
          </div>
        </div>
      ) : null}

      {brandDetailEditorModal}

      {detailPreviewImage ? (
        <div
          role="button"
          tabIndex={0}
          aria-label="확대 사진 닫기"
          onClick={() => setDetailPreviewImage("")}
          onKeyDown={(event) => { if (event.key === "Escape" || event.key === "Enter") setDetailPreviewImage(""); }}
          style={{ position: "fixed", inset: 0, zIndex: 100003, background: "rgba(0,0,0,0.78)", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px", cursor: "zoom-out" }}
        >
          <img src={detailPreviewImage} alt="세부상품 확대 사진" style={{ maxWidth: "min(92vw, 920px)", maxHeight: "90vh", objectFit: "contain", borderRadius: "12px", background: "var(--color-surface)", boxShadow: "0 18px 60px rgba(0,0,0,0.4)" }} />
        </div>
      ) : null}
    </div>
  );
}
