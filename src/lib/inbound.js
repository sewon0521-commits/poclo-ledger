// 입고 예정 자동 (2026-12-06, 포클로_방향성 창 전달)
// 세원: "입고예정일 정하는거 디벨롭해줘. 내가 항상 쓰는게 존나 비효율적이야" — 상품마다 손으로 날짜를 적고, 지난 날짜가 그대로 남아 늦는 주문 1차 문자 [보내기]가 막혔다
//   (볼륨 조거 11/27 지남 · 투톤 네이비 '입고 완료'인데 넥스트팩 −20 · 테디 아이보리 12/2 지남).
//
// 주문이 기다리는 상품·색(카페24 출고 전 주문)마다:
//   ① 넥스트팩 재고가 덮으면 끝(입고 완료) — 가용이 마이너스면 'N장 모자람'(완료 아님)
//   ② 세원이 적은 줄이 있으면 그게 먼저(날짜가 지났으면 '날짜 지난 것'으로 모아 +1일·+3일·+7일·미정)
//   ③ 없으면 추정 = 마지막 SO+ 발주(최근 21일) 뒤 장끼의 마지막 일(미송 잡힘 → + 그 거래처 평소 미송 걸린 날 · 사입·미송 받음 → +1일),
//      장끼가 아직 없으면 발주일 +1일. 발주가 없고 남은 미송만 있으면 미송 잡은 날 + 평소 걸린 날. 주말이면 월요일.
//      추정이 이미 지났으면 날짜를 지어내지 않는다('추정 지남' — 세원이 정함).
// 추정은 inbound_eta 에 {auto:true} 줄로 저장해 CS 초안·사무실 PC 도 같이 본다. 세원이 적은 줄이 생기면 그 색의 자동 줄은 빠진다.
// 자동 정리 = 넥스트팩 재고가 덮은 세원 줄 · '지금 출고 가능'인데 모자란 줄을 지우고 hist 에 남긴다(되돌리기 — 되돌린 줄은 keep 이라 다시 안 지움).
// 숫자(12/6 장끼 10/1~ 분석): 미송 → 받음 중앙값 3일(오웰티·슈퍼땅콩 3.5~4) · SO+ 발주 → 넥스트팩 대부분 다음 날.
import { codeOf, colorsOf, sizeOf, stockOf, pickRow, isAuto, etaTo, etaEnd } from "./eta";
import { flowBoard } from "./pending";
import { vendorScore, misongFor, splitOpt } from "./soOrder";
//
// 거래처 직접 고치기 (2026-12-07 세원 "cs관리 늦는 주문에서 거래처 안맞는 곳이 너무 많아서 직접 바꿀 수 있게 해주고 색상도 옵션별로 변경할 수 있게"):
//   inbound_eta.vendorOf = {'고유네임': {vendorId, name, at, by}, '고유네임|색': {…}} — 색 줄이 먼저, 없으면 상품(모든 색) 줄, 없으면 자동 찾기.
//   자동 찾기 = SO+ 발주 매장명 → 제조사 → 넥스트팩 제조사 이름으로 거래처를 찾되, 여럿이 맞으면 가장 같은 것(vendorScore) · 같으면 장끼가 많은 곳.
//   (예전엔 이름 조각 하나만 같아도 목록 첫 거래처 — '주식회사 디바샵' → '주식회사 좋아 JOA'.)
//   고친 거래처는 미송 걸린 날·장끼 찾기(추정)에도 쓰인다. 고칠 때마다 hist 에 남아 되돌린다(before 의 vkey).

export const MISONG_LEAD = 3; // 거래처 기록이 없을 때 미송 잡힘 → 넥스트팩
export const ORDER_LEAD = 1; // SO+ 발주(삼촌 사입) → 넥스트팩
export const LOOK_DAYS = 21; // 이만큼 안의 SO+ 발주만 본다
export const HIST_MAX = 40;
const UNSHIP = ["N10", "N20", "N21", "N22"];
const WD = ["일", "월", "화", "수", "목", "금", "토"];

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
/** 토·일이면 월요일로 */
export const weekdayOn = (day) => {
  const w = new Date(`${day}T00:00:00`).getDay();
  return w === 6 ? addDays(day, 2) : w === 0 ? addDays(day, 1) : day;
};
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);
export const mdw = (day) => {
  if (!day) return "";
  const d = new Date(`${day}T00:00:00`);
  return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`;
};
const md = (day) => (day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : "");
/** 입고 예정 줄의 날 — '12/22(월)' · 범위(12/20 dateTo) '12/22(월)~26(금)' · 달이 넘어가면 '12/30(수)~1/2(토)' */
export const mdwSpan = (x) => {
  const to = etaTo(x);
  if (!to) return mdw(x?.date || "");
  const b = mdw(to);
  return `${mdw(x.date)}~${x.date.slice(0, 7) === to.slice(0, 7) ? b.replace(/^\d+\//, "") : b}`;
};
const squash = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};
/** '[주문UP] 투톤 후리스 나그랑 티 (4color)' → '투톤 후리스 나그랑 티' · '볼륨 … 팬츠 (3color) (12/9~10 순차 출고)' → '볼륨 … 팬츠' */
export const plainName = (n) =>
  String(n || "")
    .replace(/^\s*(\[[^\]]*\]\s*)+/, "")
    .replace(/(\s*\([^()]*\))+\s*$/, "") // 끝 괄호들 — (3color) (12/9~10 순차 출고)
    .trim();

/**
 * 거래처마다 미송 잡힘 → 받음 걸린 날(중앙값) — 장끼 미송 줄(잡은 날)과 미송 출고 줄(받은 날)을 먼저 잡은 것부터 한 장씩 맞춘다.
 * → {by: {vendorId: {days, n}}, all: 전체 중앙값|null}
 */
export function misongLeads(tx, vendorName = () => "") {
  const by = {};
  const all = [];
  for (const g of flowBoard(tx || [], vendorName, "pending").groups)
    for (const l of g.lines) {
      const unit = (list) => list.flatMap((t) => Array(Math.min(Math.max(t.qty || 1, 1), 30)).fill(t.date)).sort();
      const takes = unit(l.takenDates);
      const outs = unit(l.outDates);
      const seen = new Set();
      for (let i = 0; i < Math.min(takes.length, outs.length); i++) {
        const k = `${takes[i]}|${outs[i]}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const d = daysBetween(takes[i], outs[i]);
        if (d < 0 || d > 30) continue;
        (by[l.vendorId] ||= []).push(d);
        all.push(d);
      }
    }
  const out = {};
  for (const [v, a] of Object.entries(by)) out[v] = { days: median(a), n: a.length };
  return { by: out, all: median(all) };
}

/** 장끼 품목 '레트로후리스나그랑티/ 네이비' ↔ 도매 상품명·색 */
function txHit(itemName, wkey, color) {
  const [base, ...rest] = String(itemName || "").split("/");
  const b = squash(base);
  if (!b || !wkey) return false;
  const same = b === wkey || (b.length >= 3 && wkey.startsWith(b)) || (wkey.length >= 3 && b.startsWith(wkey));
  if (!same) return false;
  const opt = squash(rest.join("/"));
  return !opt || !color || opt.includes(squash(color));
}

/** SO+ 발주 줄(최근) → '고유네임|색' 마다 [{on, qty, want, misUsed, store, vendor, wname, title, oid}] 최근 것 먼저 */
function soIndex(orders, today) {
  const from = addDays(today, -LOOK_DAYS);
  const idx = new Map();
  for (const o of [...(orders || [])].sort((a, b) => String(b.on || "").localeCompare(String(a.on || "")) || String(b.stamp || "").localeCompare(String(a.stamp || "")))) {
    const on = o.reqOn || o.on || "";
    if (!on || on < from) continue;
    for (const r of o.rows || []) {
      if (r.off) continue;
      const code = codeOf(r.shopName);
      if (!code) continue;
      const color = splitOpt(r.optionFile || r.option).color.trim();
      const k = `${code}|${color}`;
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push({ on, qty: Number(r.qty) || 0, want: Number(r.want ?? r.qty) || 0, misUsed: Number(r.misUsed) || 0, store: r.store || "", vendor: r.vendor || "", wname: r.name || r.rawName || "", title: o.title || "", oid: o.id || "" });
    }
  }
  return idx;
}

/** 세원이 고친 거래처 — 색 줄('고유네임|색')이 먼저, 없으면 상품 줄('고유네임') → {vendorId, name, at, by, scope: 'color'|'code'} | null */
export function vendorFixOf(inbound, code, color) {
  const m = inbound?.vendorOf || {};
  const c = color ? m[`${code}|${color}`] : null;
  if (c?.vendorId || c?.name) return { ...c, scope: "color" };
  const p = m[code];
  return p?.vendorId || p?.name ? { ...p, scope: "code" } : null;
}

/**
 * 거래처 고치기 — scope 'color' = 그 색만, 'code' = 모든 색(그 상품의 색 줄은 지움). vendor = {id, name} · null = 자동 찾기로 되돌림.
 * targets [{code, color, scope?}] (묶음이면 여럿, 줄마다 scope 를 주면 그게 먼저). hist 에 바꾸기 전 값을 남긴다.
 */
export function setVendor(w, targets, scope, vendor, why, at = new Date().toISOString(), by = "ERP") {
  const vendorOf = { ...(w?.vendorOf || {}) };
  const before = [];
  const keep = (vkey) => !before.some((b) => b.vkey === vkey) && before.push({ vkey, v: vendorOf[vkey] || null });
  for (const t of targets) {
    if (!t?.code) continue;
    const sc = t.scope || scope; // 되돌리기는 줄마다 고친 범위로
    const vkey = sc === "color" && t.color ? `${t.code}|${t.color}` : t.code;
    keep(vkey);
    if (vkey === t.code)
      for (const k of Object.keys(vendorOf))
        if (k.startsWith(`${t.code}|`)) {
          keep(k);
          delete vendorOf[k];
        }
    if (vendor) vendorOf[vkey] = { vendorId: vendor.id || "", name: vendor.name || "", at, by };
    else delete vendorOf[vkey];
  }
  if (!before.length) return w;
  return { ...(w || {}), vendorOf, hist: [{ id: `h${Date.now().toString(36)}`, at, by, why, before }, ...(w?.hist || [])].slice(0, HIST_MAX) };
}

/** 화면 단추용 — 줄들(입고 예정 줄 · 늦는 주문 묶음의 줄)에 거래처 v 를 scope 로. {fn(w), text} 또는 null(할 것 없음) */
export function vendorEdit(ls, scope, v) {
  const t = [...new Map((ls || []).filter((l) => l?.code).map((l) => [scope === "color" ? `${l.code}|${l.color}` : l.code, l])).values()];
  if (!t.length || !v) return null;
  const head = `${t[0].name || t[0].code}${scope === "color" && t[0].color ? ` ${t[0].color}` : ""}${t.length > 1 ? ` 외 ${t.length - 1}개` : scope === "code" && t[0].color ? " 모든 색" : ""}`;
  return { fn: (w) => setVendor(w, t.map((l) => ({ code: l.code, color: l.color })), scope, { id: v.id, name: v.name }, `${head} — 거래처 ${v.name}`), text: `${head} 거래처 → ${v.name}` };
}
/** 고친 거래처 지우고 자동 찾기로 — {fn, text} 또는 null */
export function vendorClear(ls) {
  const t = (ls || []).filter((l) => l?.vendorFix).map((l) => ({ code: l.code, color: l.color, scope: l.vendorFix.scope }));
  if (!t.length) return null;
  const head = `${ls[0].name || ls[0].code}${t.length > 1 ? ` 외 ${t.length - 1}개` : ""}`;
  return { fn: (w) => setVendor(w, t, "code", null, `${head} — 고친 거래처 지움(자동 찾기로)`), text: `${head} 고친 거래처 지움 — 자동 찾기로` };
}

/** 이 색이 끝났나 — 세원 줄이 덮는 색이면 그 줄 */
const manualOf = (inbound, code, color) => {
  const r = pickRow(inbound, code, color);
  return r && !isAuto(r) ? r : null;
};

/**
 * 입고 예정 계획 — 주문이 기다리는 상품·색마다 한 줄.
 * live = settings orders_track_live · orders = SO+ 저장한 발주 [{id, on, reqOn, stamp, title, rows}] · tx = 장끼 · vendors = 거래처
 * → {lines:[{key, code, color, name, orders, pieces, since, stock, manual, est, why, base, vendor, vendorId, so, state}], autoRows, cleanup:[{row, why}], leads, ready}
 *   state: done(재고가 덮음) · set(세원 날짜) · past(세원 날짜 지남) · later(대략) · unknown(미정) · nowShort('지금 가능'인데 모자람) · now · est(추정) · late(추정도 지남) · none(근거 없음)
 */
export function inboundPlan({ inbound, stock, live, orders, tx = [], vendors = [], today, stockFresh = true }) {
  const vmap = new Map((vendors || []).map((v) => [v.id, v.name]));
  const vName = (id) => vmap.get(id) || "";
  const leads = misongLeads(tx, vName);
  const openLines = flowBoard(tx || [], vName, "pending").groups.flatMap((g) => g.lines.filter((l) => l.left > 0));
  const so = soIndex(orders, today);
  // 거래처 자동 찾기 — 이름마다 가장 같은 거래처(점수 같으면 장끼가 많은 곳), 앞 이름에서 찾으면 끝
  const txN = new Map();
  for (const t of tx || []) if (t.vendorId) txN.set(t.vendorId, (txN.get(t.vendorId) || 0) + 1);
  const vendorIdOf = (...names) => {
    for (const n of names.filter(Boolean)) {
      let best = null;
      for (const x of vendors || []) {
        const s = vendorScore(x.name, n);
        if (s && (!best || s > best.s || (s === best.s && (txN.get(x.id) || 0) > (txN.get(best.id) || 0)))) best = { s, id: x.id };
      }
      if (best) return best.id;
    }
    return "";
  };

  // ① 주문이 기다리는 상품·색
  const need = new Map();
  for (const r of live?.rows || []) {
    if (!r?.paid) continue;
    for (const i of r.items || []) {
      if (!UNSHIP.includes(i.s)) continue;
      const code = codeOf(i.n);
      if (!code) continue;
      const opt = String(i.o || "");
      const pay = String(r.pay || r.at || "").slice(0, 10);
      for (const color of colorsOf(opt)) {
        const k = `${code}|${color}`;
        if (!need.has(k)) need.set(k, { key: k, code, color, size: sizeOf(opt), name: plainName(i.n), orders: new Set(), pieces: 0, since: "" });
        const n = need.get(k);
        n.orders.add(r.id);
        n.pieces += Number(i.q) || 1;
        if (pay && (!n.since || pay < n.since)) n.since = pay;
      }
    }
  }

  const lines = [];
  for (const n of need.values()) {
    const st = stockOf(stock, n.code, n.color, n.size);
    const manual = manualOf(inbound, n.code, n.color);
    const sos = so.get(n.key) || [];
    const last = sos.find((x) => x.qty > 0 || x.misUsed > 0) || null;
    const sr = st.rows[0] || null;
    const store = last?.store || sr?.maker || "";
    const autoId = vendorIdOf(last?.store, last?.vendor, sr?.maker);
    const vendorAuto = vName(autoId) || store || "";
    const fix = vendorFixOf(inbound, n.code, n.color); // 세원이 고친 거래처가 먼저
    const vendorId = fix ? fix.vendorId || "" : autoId;
    const vendor = fix ? vName(fix.vendorId) || fix.name || "" : vendorAuto;
    const vendorHow = fix ? (fix.scope === "color" ? "이 색만 고침" : "모든 색 고침") : last?.store ? `SO+ 발주 매장 '${last.store}'` : sr?.maker ? `넥스트팩 제조사 '${sr.maker}'` : "";
    const wname = last?.wname || sr?.supplyName || "";
    const vl = (vendorId ? leads.by[vendorId]?.days : null) ?? leads.all ?? MISONG_LEAD;
    const vlead = Math.max(1, Math.min(vl, 10));
    // 남은 미송(장끼) — 이 상품·색 (거래처를 고쳤으면 고친 이름으로)
    const mis = wname ? misongFor({ name: wname, store: fix ? vendor : store, vendor: fix ? vendor : last?.vendor || store, option: `[${n.color}]` }, openLines).exact : [];
    const misAt = mis.flatMap((l) => l.takenDates.map((t) => t.date)).sort().pop() || "";
    // 발주 뒤 장끼에 찍힌 마지막 일
    let ev = null;
    if (last && vendorId && wname) {
      const wkey = squash(String(wname).replace(/\s*\([^)]*\)\s*$/, ""));
      for (const t of tx || []) {
        if (t.vendorId !== vendorId || !t.date || t.date < last.on) continue;
        for (const it of t.items || []) {
          if (!["buy", "pending", "pendingOut"].includes(it.kind || "buy") || !txHit(it.name, wkey, n.color)) continue;
          if (!ev || t.date >= ev.date) ev = { date: t.date, kind: it.kind || "buy" };
        }
      }
    }
    let est = "";
    let why = "";
    let base = "";
    if (last && last.qty > 0) {
      if (ev?.kind === "pending") [est, why, base] = [addDays(ev.date, vlead), `${md(last.on)} 발주 → ${md(ev.date)} 미송 + 보통 ${vlead}일`, "misong"];
      else if (ev) [est, why, base] = [addDays(ev.date, ORDER_LEAD), `${md(last.on)} 발주 → ${md(ev.date)} ${ev.kind === "pendingOut" ? "미송 받음" : "사입"} + ${ORDER_LEAD}일`, "bought"];
      else [est, why, base] = [addDays(last.on, ORDER_LEAD), `${md(last.on)} 발주 + 보통 ${ORDER_LEAD}일 (장끼 아직)`, "order"];
    } else if (misAt) [est, why, base] = [addDays(misAt, vlead), `${md(misAt)} 미송 잡힘 + 보통 ${vlead}일`, "misong"];
    else if (last) [est, why, base] = [addDays(last.on, vlead), `${md(last.on)} 발주(남은 미송 받기) + 보통 ${vlead}일`, "misong"];
    if (est) est = weekdayOn(est);

    let state;
    if (st.ok) state = "done";
    else if (manual) {
      if (manual.status === "date") state = manual.date && etaEnd(manual) >= today ? "set" : "past"; // 범위 줄은 끝 날까지 유효(12/20)
      else if (manual.status === "later") state = "later";
      else if (manual.status === "now") state = st.short ? "nowShort" : "now";
      else state = "unknown";
    } else if (est) state = est >= today ? "est" : "late";
    else state = "none";
    lines.push({ ...n, orders: n.orders.size, stock: st, manual, est, why, base, vendor, vendorId, vendorFix: fix, vendorAuto, vendorHow, store, so: last, vlead, state });
  }

  // ② 자동 추정 줄 — 세원 줄이 없고, 재고가 안 덮고, 추정이 오늘 이후인 색만
  const autoRows = lines
    .filter((l) => l.state === "est")
    .map((l) => ({ id: `auto|${l.code}|${l.color}`, code: l.code, option: l.color, status: "date", date: l.est, memo: "", auto: true, why: l.why, by: "자동" }));

  // ③ 자동 정리 — 재고가 덮은 세원 줄 · '지금 출고 가능'인데 모자란 줄 (넥스트팩 현재고가 오래됐으면 안 함)
  const cleanup = [];
  if (stockFresh)
    for (const x of inbound?.items || []) {
      if (isAuto(x) || x.keep || !x.code) continue;
      if (x.option) {
        const s = stockOf(stock, x.code, x.option);
        if (s.ok) cleanup.push({ row: x, why: `넥스트팩 입고 — 재고 ${s.qty}장${s.avail ? ` · 가용 ${s.avail}` : ""}` });
        else if (x.status === "now" && s.short) cleanup.push({ row: x, why: `'지금 출고 가능'인데 넥스트팩 ${s.short}장 모자람` });
      } else {
        // '모든 색' 줄 — 넥스트팩에 그 상품 줄이 있고 전부 덮였고, 그 상품을 기다리는 색이 하나도 없을 때만
        const s = stockOf(stock, x.code);
        const waiting = lines.some((l) => l.code === x.code && l.state !== "done");
        if (s.listed && s.rows.every((r) => (Number(r.avail ?? r.qty) || 0) >= 0 && (Number(r.qty) || 0) > 0) && !waiting && lines.some((l) => l.code === x.code)) cleanup.push({ row: x, why: "넥스트팩 입고 — 기다리는 색 없음" });
      }
    }

  const rank = { past: 0, late: 1, nowShort: 2, none: 3, unknown: 4, est: 5, later: 6, set: 7, now: 8, done: 9 };
  lines.sort((a, b) => rank[a.state] - rank[b.state] || b.orders - a.orders || a.code.localeCompare(b.code));
  return { lines, autoRows, cleanup, leads };
}

/** 계획을 inbound_eta 값에 — 세원 줄은 그대로(정리할 것만 빼고 hist 에), 자동 줄은 통째로 새로(날짜·근거가 같으면 예전 줄 그대로) */
export function applyPlan(w, plan, at = new Date().toISOString()) {
  const items = w?.items || [];
  const drop = new Set(plan.cleanup.map((c) => c.row.id));
  const prev = new Map(items.filter(isAuto).map((x) => [x.id, x]));
  const manual = items.filter((x) => !isAuto(x) && !drop.has(x.id));
  const autos = plan.autoRows.map((r) => {
    const p = prev.get(r.id);
    return p && p.date === r.date && p.why === r.why ? p : { ...r, at };
  });
  const hist = plan.cleanup.length ? [{ id: `h${Date.now().toString(36)}`, at, by: "자동 정리", why: plan.cleanup.map((c) => `${c.row.code} ${c.row.option || "모든 색"} — ${c.why}`).join(" · "), before: plan.cleanup.map((c) => ({ id: c.row.id, row: c.row })) }, ...(w?.hist || [])].slice(0, HIST_MAX) : w?.hist || [];
  return { ...(w || {}), items: [...manual, ...autos], hist };
}
/** 저장할 게 있나 — 정리할 줄이 있거나 자동 줄(id·날짜·근거)이 다르면 */
export function planChanged(w, plan) {
  if (plan.cleanup.length) return true;
  const have = (w?.items || []).filter(isAuto).map((x) => `${x.id}|${x.date}|${x.why}`).sort().join("\n");
  const want = plan.autoRows.map((x) => `${x.id}|${x.date}|${x.why}`).sort().join("\n");
  return have !== want;
}

/**
 * 세원이 누른 것(한 줄·묶음) — targets [{line}] 마다 그 줄이 쓰는 세원 줄(없으면 '고유네임|색' 새 줄)을 patch 로 바꾸고, 같은 색 자동 줄은 뺀다.
 * patch(line) → {status, date, memo?} · hist 에 바꾸기 전 줄을 남겨 되돌린다.
 */
export function editLines(w, targets, patch, why, at = new Date().toISOString(), by = "ERP") {
  let items = [...(w?.items || [])];
  const before = [];
  for (const l of targets) {
    const id = l.manual?.id || `${l.code}|${l.color}`;
    const cur = items.find((x) => x.id === id) || null;
    if (!before.some((b) => b.id === id)) before.push({ id, row: cur });
    const p = patch(l, cur);
    if (!p) continue;
    const row = { ...(cur || { id, code: l.code, option: l.manual ? l.manual.option || "" : l.color, memo: "" }), ...p, at, by };
    if (row.status !== "date") row.date = "";
    if (!etaTo(row)) delete row.dateTo; // 12/20 범위 — 날짜 줄이 아니거나 끝이 시작보다 늦지 않으면 하루짜리
    items = items.filter((x) => x.id !== id && !(isAuto(x) && x.code === row.code && (!row.option || x.option === row.option)));
    items.push(row);
  }
  const hist = [{ id: `h${Date.now().toString(36)}`, at, by, why, before }, ...(w?.hist || [])].slice(0, HIST_MAX);
  return { ...(w || {}), items, hist };
}
/** 기록 하나 되돌리기 — 그때 줄로(없던 줄은 지움). 자동 정리를 되돌린 줄은 keep(다시 자동으로 안 지움) */
export function undoHist(w, hid) {
  const h = (w?.hist || []).find((x) => x.id === hid);
  if (!h) return w;
  let items = [...(w?.items || [])];
  const vendorOf = { ...(w?.vendorOf || {}) };
  for (const b of h.before || []) {
    if (b.vkey) {
      // 거래처 고친 것(setVendor)
      if (b.v) vendorOf[b.vkey] = b.v;
      else delete vendorOf[b.vkey];
      continue;
    }
    items = items.filter((x) => x.id !== b.id);
    if (b.row) items.push(h.by === "자동 정리" ? { ...b.row, keep: true } : b.row);
  }
  return { ...w, items, vendorOf, hist: (w.hist || []).filter((x) => x.id !== hid) };
}

/** 세원 줄 지우기(그 색은 자동 추정으로 돌아감) — hist 에 남겨 되돌린다 */
export function dropRows(w, ids, why, at = new Date().toISOString(), by = "ERP") {
  const items = w?.items || [];
  const before = ids.map((id) => ({ id, row: items.find((x) => x.id === id) || null })).filter((b) => b.row);
  if (!before.length) return w;
  return { ...(w || {}), items: items.filter((x) => !ids.includes(x.id)), hist: [{ id: `h${Date.now().toString(36)}`, at, by, why, before }, ...(w?.hist || [])].slice(0, HIST_MAX) };
}
/** 직접 넣기 — 같은 id 줄은 바꾸고, 같은 상품·색 자동 줄은 뺀다(hist 에 예전 줄) */
export function putRow(w, row, why, at = new Date().toISOString(), by = "ERP") {
  const items = w?.items || [];
  const cur = items.find((x) => x.id === row.id) || null;
  const next = items.filter((x) => x.id !== row.id && !(isAuto(x) && x.code === row.code && (!row.option || x.option === row.option)));
  return { ...(w || {}), items: [...next, row], hist: [{ id: `h${Date.now().toString(36)}`, at, by, why, before: [{ id: row.id, row: cur }] }, ...(w?.hist || [])].slice(0, HIST_MAX) };
}

// 날짜를 바꾸면 메모에 적힌 예전 날짜('밤 입고 → 11/20 출고' · '12/08~10 출고 예정')는 지운다 — 손님 글이 메모의 날짜를 먼저 읽어서(scheduleText) 새 날짜와 엇갈린다. 되돌리기로 돌아옴
export const clearOldDay = (cur) => (/\d{1,2}\s*\/\s*\d{1,2}/.test(cur?.memo || "") ? { memo: "" } : {});

/** 늦는 주문 화면에서 적은 입고일(12/23) — 상품+색 하나 {code, color, name}. 그 색만 적는다('모든 색' 줄은 그대로). keep = 다른 사이즈 재고 때문에 자동 정리가 바로 지우지 않게 */
export function putEtaDay(w, { code, color, name }, day, to = "", keep = false) {
  const cur = (w?.items || []).find((x) => !isAuto(x) && x.code === code && (x.option || "") === color) || null;
  const what = `${name || code}${color ? ` ${color}` : ""} — ${to > day ? `${md(day)}~${md(to)}` : mdw(day)} 입고`;
  return editLines(w, [{ code, color, manual: cur }], (l, c) => ({ status: "date", date: day, dateTo: to > day ? to : "", ...clearOldDay(c), ...(keep ? { keep: true } : {}) }), what);
}

/** +N일 — 지금 날짜가 오늘 이후면 거기서, 지났거나 없으면 오늘에서 */
export const bumpDate = (cur, n, today) => addDays(cur && cur >= today ? cur : today, n);
