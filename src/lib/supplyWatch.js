// 품절·대체 확인할 상품 (2026-12-04 세원 "블리스 바렛은 일단 주문 안들어올 것 같아서 이것도 대기. 이건 나중에 주문들어오면 그때 진행하자." — 방향성 창 전달)
// settings supply_watch {items:[{id, name(우리 상품명), productNo, vendor(거래처), supplier(도매 상품명), note(띄울 글), alt(대체 후보), at, by, off}]}
// 이 상품이 이지어드민 발주(SO+ 발주 변환 · 밤 발주 파일)나 늦는 주문에 들어오면 그 줄에 노란 표시 — 자동으로 거래처를 바꾸지는 않는다(세원이 정함).
// 사무실 PC 발주 알림도 같은 규칙(poclo-cafe24 ez_order.watch_hit · excel_watch).
export const WATCH_KEY = "supply_watch";

const sq = (s) =>
  String(s || "")
    .replace(/^\s*(\[[^\]]*\]\s*)+/, "")
    .replace(/\(\s*(\d+|one)\s*colou?r\s*\)/gi, "")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

/**
 * 걸리는 확인 상품 하나(없으면 null).
 * 도매 상품명(supplier)을 아는 줄(발주) = 도매 상품명이 맞거나 거래처 + 우리 상품명이 맞을 때 — 같은 우리 상품을 다른 거래처에서 받는 줄은 안 걸림.
 * 우리 상품명만 아는 줄(늦는 주문) = 우리 상품명이 맞을 때.
 */
export function watchHit(list, { ours = "", supplier = "", vendor = "" } = {}) {
  const o = sq(ours);
  const s = sq(supplier);
  const v = sq(vendor);
  for (const w of list || []) {
    if (!w || w.off) continue;
    const nameOk = !!w.name && !!o && o.includes(sq(w.name));
    const supOk = !!w.supplier && !!s && s.includes(sq(w.supplier));
    const venOk = !!w.vendor && !!v && v.includes(sq(w.vendor));
    if (supplier ? supOk || (venOk && nameOk) : nameOk) return w;
  }
  return null;
}
