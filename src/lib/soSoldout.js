// 거래처 품절 · 나중에 되는 옵션 — 발주에서 저절로 빼기 (2026-12-30)
//
// 세원: "SO+나 넥스트팩에 품절이라고 뜨는 상품들있지? 그거 발주 변환에서 걸러줘. 계속 들어간다 발주가."
//       "니고 숏비니는 현재 미송 월밤이야. 이거 월밤이면 자동으로 빠지게 …"
//
// settings so_soldout {at, items:[{id, vendor, name(도매), ours(우리 이름), option, kind, until, on, why, paid, from, off, …}]}
//   넥스트팩·SO+ 줄은 사무실 PC(poclo-cafe24 np_soldout.py)가 적고, 사람이 누른 [품절]·[○밤에 가능]은 여기서 from "손"으로 적는다.
//   kind 품절 = 계속 뺌 · 나중 = until 저녁 전까지만 뺌 · 확인 = 날짜가 애매해 표시만 · 결제 = 날짜는 없고 돈만 낸 것
//   paid(미송결제한 장수)는 날짜와 상관없이 입고가 찍힐 때까지 그 장수만큼 새로 안 산다(두 번 사지 않게).
//   off = 사람이 [이제 가능]으로 푼 것. paid 까지 푼 건 off.paid
import { dayKey, shiftDay } from "./journal";
import { wholesaleKey, shopKey, nameHit, sameVendor, optTokens, isFreeSize } from "./soOrder";

export const SOLDOUT_KEY = "so_soldout";

/** 발주 날짜 — 자정~새벽 5시는 전날 밤 발주 */
export const bizDay = (now = new Date()) => dayKey(new Date(now.getTime() - 5 * 3600000));

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const parts = (k) => String(k || "").split("-").map(Number);
export const weekOf = (k) => {
  const [y, m, d] = parts(k);
  return WEEK[new Date(y, m - 1, d).getDay()];
};
const md = (k) => (k ? `${parts(k)[1]}/${parts(k)[2]}` : "");

/** [○밤에 가능]에서 고를 날 — 내일부터 7일 */
export const nightDays = (today) => Array.from({ length: 7 }, (_, i) => shiftDay(today, i + 1)).map((on) => ({ on, label: `${weekOf(on)}밤 (${md(on)})` }));

const optSet = (s) => [...new Set(optTokens(s).filter((t) => !isFreeSize(t)))];
const within = (a, b) => a.every((x) => b.some((y) => x === y || (x.length >= 2 && y.length >= 2 && (x.startsWith(y) || y.startsWith(x)))));
/** 옵션 — 2 색·사이즈까지 같음 / 1 애매함(사이즈가 한쪽에만 · 멜란/멜란지) / 0 다름 */
function optHit(a, b) {
  const x = optSet(a);
  const y = optSet(b);
  if (x.length === y.length && x.every((t) => y.includes(t))) return 2;
  if (!x.length || !y.length) return 1;
  return within(x, y) || within(y, x) ? 1 : 0;
}

/** 이 발주 줄과 목록 한 줄 — 2 거래처·상품·색·사이즈가 다 같음(뺌) / 1 비슷함(표시만) / 0 다름 */
function hit(row, x) {
  if (!sameVendor(x.vendor, row.store || row.vendor) && !sameVendor(x.vendor, row.vendor)) return 0;
  const w = wholesaleKey(row.name);
  const s = shopKey(row.shopName);
  let n = 0;
  for (const name of [x.name, x.ours]) {
    const k = shopKey(name);
    if (!k) continue;
    if (k === w || wholesaleKey(name) === w || (s && k === s)) n = 2;
    else if (w && nameHit(k, w)) n = Math.max(n, 1); // 앞부분만 같거나 품번만 다른 이름은 다른 옷일 수 있다
  }
  if (!n) return 0;
  // 색을 거래처 말로 고친 줄(10/13)은 고친 색·원래 색 둘 다로 맞춰 본다
  return Math.min(n, Math.max(optHit(x.option, row.option), row.optionFile ? optHit(x.option, row.optionFile) : 0));
}

const said = (x) => (x.from === "손" ? `${x.by || "직접"} 표시` : `${x.from}${x.why ? ` "${x.why}"` : ""}`);
/** 화면에 적을 이유 */
export function soldoutText(x, paid = 0) {
  const p = paid > 0 ? ` · 이미 ${paid}장 결제함` : "";
  if (x.kind === "품절") return `품절 ${md(x.on)} · ${said(x)}${p}`;
  if (x.kind === "나중") return `${md(x.until)}(${weekOf(x.until)}) 밤부터 가능 · ${said(x)} ${md(x.on)}${p}`;
  if (x.kind === "확인") return `${md(x.on)} ${said(x)}`;
  return `이미 ${paid || x.paid}장 결제함 · ${said(x)} ${md(x.on)}`;
}

/**
 * 발주 줄 하나에 걸리는 것 → 없으면 null
 *   drop  지금 빼야 하는 목록 줄(품절 · 아직 안 된 나중) — 답이 여럿이면 가장 최근 답, 같은 날이면 사람이 누른 것
 *   paid  {id, n} 이미 결제한 장수   ask 날짜가 애매한 답(표시만)   near 비슷하지만 색·사이즈·이름이 달라 안 뺀 것
 *   hits  딱 맞은 목록 줄 전부([이제 가능]이 이걸 푼다)
 */
export function soldoutOf(row, items, today) {
  const hits = [];
  const near = [];
  const blocks = (x) => !x.off && (x.kind === "품절" || (x.kind === "나중" && today < x.until));
  for (const x of items || []) {
    if (!x || (x.off && !(x.paid > 0))) continue;
    const h = hit(row, x);
    if (h === 2) hits.push(x);
    else if (h === 1 && blocks(x)) near.push(x);
  }
  if (!hits.length && !near.length) return null;
  const last = hits
    .filter((x) => !x.off && (x.kind === "품절" || x.kind === "나중"))
    .sort((a, b) => String(b.on).localeCompare(String(a.on)) || (b.from === "손") - (a.from === "손") || String(b.at || "").localeCompare(String(a.at || "")))[0];
  const p = hits.filter((x) => x.paid > 0 && !x.off?.paid).sort((a, b) => b.paid - a.paid)[0];
  const drop = last && blocks(last) ? last : null;
  return {
    drop,
    paid: p ? { id: p.id, n: p.paid, x: p } : null,
    ask: drop ? null : hits.find((x) => x.kind === "확인" && !x.off) || null,
    near: drop ? [] : near,
    hits,
  };
}

/**
 * 이미 결제한 장수만큼 새로 살 수량 줄이기 — 매입 장부 남은 미송(misUsed)이 같은 줄에서 이미 빼고 있으면 **큰 쪽 하나만**.
 * rows = 미송까지 뺀 줄(want 요청 · misUsed · qty), keep = {줄 id: 이 줄에서 인정할 결제 장수}(되살린 줄 0 · 저장한 줄은 그때 값),
 * before = {목록 id: 같은 날 앞 차수가 이미 쓴 장수}. 같은 옵션이 여러 줄이면 앞줄부터 나눠 쓴다.
 */
export function cutPaid(rows, { keep = {}, before = {} } = {}) {
  const left = new Map();
  return rows.map((r) => {
    const p = r.so?.paid;
    const kept = keep[r.id];
    if (!p && !(kept > 0)) return r;
    const id = p?.id || `keep:${r.id}`;
    const have = kept != null ? kept : left.has(id) ? left.get(id) : Math.max(0, p.n - (before[id] || 0));
    const used = r.misUsed || 0;
    // '미송 안 빼기'를 누른 줄은 결제한 것도 안 뺀다 — 사람이 새로 사기로 한 것
    const cut = r.misongOff && r.misExact?.length ? 0 : Math.min(r.qty, Math.max(0, have - used));
    if (kept == null) left.set(id, Math.max(0, have - used - cut));
    return { ...r, qty: r.qty - cut, soCut: cut, soPaid: p?.id || "" };
  });
}
/** 저장할 때 남길 값 — 나중에 목록이 바뀌어도 이미 넣은 발주는 그대로 있게 */
export const keepOf = (r) => (r.soCut > 0 ? (r.misUsed || 0) + r.soCut : 0);
/** 이 발주가 쓴 결제 장수 {목록 id: 장수} — 같은 날 다음 차수가 두 번 빼지 않게 */
export function paidUsed(rows) {
  const out = {};
  for (const r of rows) if (r.soPaid && (r.misUsed || 0) + (r.soCut || 0) > 0) out[r.soPaid] = (out[r.soPaid] || 0) + (r.misUsed || 0) + (r.soCut || 0);
  return out;
}

const plain = (option) => String(option || "").trim().replace(/^\[|\]$/g, "");
/** 사람이 누른 [품절]·[○밤에 가능] → settings 고치기 함수. 같은 옵션을 다시 누르면 덮어쓴다 */
export function markSoldout(row, kind, until, { by, today, at }) {
  const option = plain(row.option);
  const id = `me:${[row.vendor, row.name, option].map((s) => String(s || "").replace(/\s+/g, "").toLowerCase()).join("|")}`;
  const item = { id, vendor: row.store || row.vendor, name: row.name, ours: row.shopName || "", option, kind, until: until || "", on: today, why: "", paid: 0, from: "손", by, at };
  return (v) => ({ ...v, items: [item, ...(v.items || []).filter((x) => x.id !== id)] });
}
/** [이제 가능] → 이 옵션에 걸린 목록 줄을 푼다. paid = 결제한 장수까지 지우기 */
export function clearSoldout(ids, { by, today, at, paid = false }) {
  const off = { by, at, on: today, ...(paid ? { paid: true } : {}) };
  return (v) => ({ ...v, items: (v.items || []).map((x) => (ids.includes(x.id) ? { ...x, off } : x)) });
}
