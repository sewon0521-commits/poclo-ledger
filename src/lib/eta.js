// 상품 한 줄(고유네임 + 옵션)의 넥스트팩 재고 · 입고 예정 줄 고르기 — lib/cs(etaFor) · lib/late(itemEta) · lib/inbound(자동 입고 예정)가 같이 쓴다.
// 12/6 세원 "입고예정일 정하는거 디벨롭해줘" 때 cs.js 안에 흩어져 있던 맞춤을 여기로 모았다(가져오는 곳끼리 서로 부르지 않게 — 이 파일은 아무것도 안 가져온다).

/** 우리 상품명 → 고유네임(앞 [꼬리표] 떼고 첫 낱말) */
export const codeOf = (name) => (String(name || "").replace(/^\s*(\[[^\]]*\]\s*)+/, "").trim().split(/\s+/)[0] || "");

/**
 * 주문 옵션 → 색들. 1+1 은 두 색이 다 와야 나간다.
 *   '네이비' → [네이비] · '백멜란지, 1+1 할인!=그레이' → [백멜란지, 그레이] · '그레이, 1+1 할인!=선택안함' → [그레이]
 *   '블랙, 사이즈=XL, 기모여부=기모 X' → [블랙] · '' → ['']
 */
export const colorsOf = (opt) => [...new Set(piecesOf(opt))];
/** 한 벌에 드는 장마다 색 — 1+1 로 같은 색을 고르면 두 번('블랙, 1+1 할인!=블랙' → [블랙, 블랙]). 12/23 재고 나눠 주기(lib/shipToday)가 장수를 셀 때 */
export function piecesOf(opt) {
  const parts = String(opt || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const out = [];
  if (parts[0] && !parts[0].includes("=")) out.push(parts[0]);
  for (const p of parts.slice(1)) {
    const m = p.match(/1\+1[^=]*=\s*(.+)$/);
    if (m && !/선택\s*안\s*함/.test(m[1])) out.push(m[1].trim());
  }
  return out.length ? out : [""];
}
/** '블랙, 사이즈=XL' → 'XL' */
export const sizeOf = (opt) => ((String(opt || "").match(/사이즈\s*=\s*([^,]+)/) || [])[1] || "").trim();

/** 넥스트팩 옵션 '블랙-XL-기모 X' → 색 '블랙' */
export const optColor = (o) => String(o || "").split("-")[0].trim();
const nameHas = (name, code) => !!code && (codeOf(name) === code || ` ${String(name || "")} `.includes(` ${code} `));

/**
 * 넥스트팩 현재고에서 그 상품·색(·사이즈) — 출고는 넥스트팩에서만(11/11).
 * 현재고 파일은 1장 이상인 옵션만 있다 → 줄이 없으면 창고 0.
 * ok = 재고가 있고 가용이 0 이상(이미 잡힌 주문까지 다 덮음 — 12/6 투톤 그레이 재고 2 · 가용 0) · short = 가용이 마이너스면 모자란 장수(투톤 네이비 −21)
 */
export function stockOf(stock, code, color = "", size = "") {
  const rows = (stock?.nextpack?.rows || []).filter(
    (r) => nameHas(r.name, code) && (!color || optColor(r.option) === color || String(r.option || "").includes(color)) && (!size || String(r.option || "").split("-").some((p) => p.trim() === size)),
  );
  const qty = rows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const avail = rows.reduce((s, r) => s + (Number(r.avail ?? r.qty) || 0), 0);
  return { listed: rows.length > 0, qty, avail, ok: rows.length > 0 && qty > 0 && avail >= 0, short: rows.length && avail < 0 ? -avail : 0, rows };
}

export const isAuto = (x) => !!x?.auto;

// ── 날짜 범위 (12/20 세원 "하루만 딱 정하지 말고 안 정해진 일정은 며칠~며칠까지 이렇게") ──
// 'date' 줄에 끝 날 dateTo 를 더할 수 있다(date = 시작). dateTo 가 없거나 시작보다 늦지 않으면 하루짜리 — 예전 줄은 그대로 읽힌다.
// '지난 날' 판정 · 자동 정리 · 1+1 늦는 색 고르기 · 발송기한 계산은 **끝 날** 기준(시작이 지나도 끝 전이면 아직 유효).
/** 범위 줄이면 끝 날 'YYYY-MM-DD', 아니면 '' */
export const etaTo = (x) => (x?.status === "date" && x.date && x.dateTo && x.dateTo > x.date ? x.dateTo : "");
/** 'date' 줄의 마지막 날 — 범위면 끝, 하루면 그날, 날짜 줄이 아니면 '' */
export const etaEnd = (x) => (x?.status === "date" && x.date ? etaTo(x) || x.date : "");
const mdOf = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/**
 * 손님 글·초안에 넣는 날 — '12/22' · 범위 '12/22~26' · 달이 넘어가면 '12/30~1/2'.
 * from(오늘)을 주면 이미 지난 시작은 오늘부터('12/19~23' → 12/21 에 '12/21~23', 끝 날이면 '12/23'). 끝도 지났으면 적힌 그대로.
 */
export function etaSpan(x, from = "") {
  if (x?.status !== "date" || !x.date) return "";
  const end = etaTo(x);
  if (!end) return mdOf(x.date);
  const start = from && from > x.date && from <= end ? from : x.date;
  if (start >= end) return mdOf(end);
  return `${mdOf(start)}~${start.slice(5, 7) === end.slice(5, 7) ? Number(end.slice(8, 10)) : mdOf(end)}`;
}
/**
 * inbound_eta 에서 그 상품·색의 줄 — 세원이 적은 줄이 먼저(색 줄 → '모든 색' 줄), 없을 때만 자동 추정 줄.
 * 색 맞춤은 예전과 같이 '옵션 글에 그 색 글자가 들어 있으면'.
 */
export function pickRow(inbound, code, color = "") {
  const rows = (inbound?.items || []).filter((x) => x.code && x.code === code);
  const hitColor = (x) => x.option && (x.option === color || (!!color && String(color).includes(x.option)));
  return (
    rows.find((x) => !isAuto(x) && x.option && x.option === color) || // 12/23 똑같은 색 줄이 먼저('네이비' 줄이 '멜란지그레이(네이비)' 줄을 가리지 않게)
    rows.find((x) => !isAuto(x) && hitColor(x)) || rows.find((x) => !isAuto(x) && !x.option) || rows.find((x) => isAuto(x) && hitColor(x)) || rows.find((x) => isAuto(x) && !x.option) || null
  );
}
