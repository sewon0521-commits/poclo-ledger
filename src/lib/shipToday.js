// 늦는 주문 › 오늘 나갈 수 있나 (2026-12-23 세원 "이지어드민 재고 끌어와서 넣어주고 이 주문건이 오늘 나갈 수 있을지 계산해서 CS만들어주게")
// 이지어드민 정상재고를 **출고 전 주문 전부**(늦는 것만이 아님 — 카페24·네이버페이·톡체크아웃)에 오래 기다린 주문부터 한 장씩 나눠 준다(11/11 세원 "들어온 재고는 가장 오래 기다린 주문부터").
//   · 가용재고(avail)는 이미 접수된 주문까지 뺀 값이고 그 주문들도 여기 줄에 있으므로 정상재고(qty)로 나눈다
//   · 1+1 은 두 색 각각 한 장(같은 색이면 2장), 수량만큼 곱함. 한 줄에 필요한 장수를 다 못 채우면 그 줄은 못 나가고 재고도 안 쓴다(다음 주문으로)
//   · 상품·색·사이즈 맞추기는 lib/eta(stockOf) 그대로. 한 줄이 두 옵션에 걸리면(글자가 들어 있는 색 · 이름에 그 낱말이 든 다른 상품) 제 이름의 주문이 쓰고, 같은 장을 두 번 세지 않는다
//   · 송장이 이미 나온 줄은 창고가 챙긴 것이라 먼저 빼고 '나감'으로 본다
// 출고는 넥스트팩에서만(11/11) — 사무실 렉 재고는 안 본다. 창고 마감 시각은 모르므로 말하지 않는다.
import { codeOf, piecesOf, sizeOf, optColor, stockOf } from "./eta";
import { UNSHIP, itemEta } from "./late";
import { holidaySet, isBiz, rollBiz } from "./settle";

export const STALE_HOURS = 6; // 재고를 읽은 지 이만큼 넘었거나 오늘 읽은 게 아니면 노랑

const pad = (n) => String(n).padStart(2, "0");
const dayStr = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const md = (day) => (day ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : "");
const isClaim = (s) => /^[CRE]/.test(s || "");
const num = (v) => Math.max(0, Number(v) || 0);

/** 오늘이 출고일인가 — 주말·공휴일(정산 달력과 같은 쉬는 날 + 세원이 더한 날)은 출고 없음 → {day(오늘이거나 다음 출고일), isToday} */
export function shipDayOf(today, extra = []) {
  const hol = holidaySet({ holidays: extra });
  return { day: rollBiz(today, hol), isToday: isBiz(today, hol) };
}

/**
 * 나눠 주기 → {known, at, stale, day, isToday, orders: Map(주문번호 → {verdict, lines}), options: Map(옵션 → …), counts}
 *   verdict: all(다 나감) · part(일부만) · none(못 나감) · unknown(재고 자료 없음)
 *   lines  = 출고 전 상품 줄 [{i(취소·반품 뺀 상품 줄 차례 — lateRows 의 lines 와 같음), can, need, got, opts, short:[모자란 옵션], turn, ahead, inv, near}]
 *            turn = 그 옵션을 못 받은 줄끼리 몇 번째 · ahead = 그 앞에서 아직 못 받은 장수 (모자란 옵션이 둘이면 더 밀린 쪽)
 *            near = 사이즈 글자가 달라 못 맞춘 재고(이름만 다르고 같은 옵션일 수 있어 사람이 볼 것)
 *   options = 옵션 → {key, code, color, size, qty(정상재고), need(기다리는 장수), short(모자란 장수), lines}
 */
export function shipPlan({ rows = [], stock, today, now = Date.now(), holidays = [] }) {
  const all = stock?.nextpack?.rows || [];
  const at = stock?.nextpack?.at || "";
  const t = Date.parse(at);
  const known = all.length > 0;
  const { day, isToday } = shipDayOf(today, holidays);
  const stale = !known || !Number.isFinite(t) || dayStr(t) !== today || now - t > STALE_HOURS * 3600e3;

  // ① 줄 세우기 — 결제 시각 오래된 순, 같으면 주문번호
  const timeOf = (r) => Date.parse(r.pay || r.at || "") || 0;
  const queue = rows
    .filter((r) => r?.paid && r.id)
    .map((r) => ({
      r,
      lines: (r.items || [])
        .filter((it) => !isClaim(it.s))
        .map((it, i) => ({ it, i }))
        .filter(({ it }) => UNSHIP.includes(it.s))
        .map(({ it, i }) => ({ i, code: codeOf(it.n), size: sizeOf(it.o), pieces: piecesOf(it.o), q: Math.max(1, Number(it.q) || 1), inv: !!it.t })),
    }))
    .filter((x) => x.lines.length)
    .sort((a, b) => timeOf(a.r) - timeOf(b.r) || String(a.r.id).localeCompare(String(b.r.id)));

  // ② 옵션마다 쓸 재고 줄 — 이름·색이 똑같은 줄이 먼저, 글자가 들어 있기만 한 줄은 제 이름의 주문이 따로 없을 때만
  const codes = new Set();
  const colors = new Set();
  for (const r of rows)
    for (const it of r?.items || []) {
      const code = codeOf(it.n);
      codes.add(code);
      for (const c of piecesOf(it.o)) colors.add(`${code}|${c}`);
    }
  const options = new Map();
  const optOf = (code, color, size) => {
    const key = `${code}|${color}|${size}`;
    let o = options.get(key);
    if (o) return o;
    const hit = stockOf(stock, code, color, size).rows;
    const same = hit.filter((r) => codeOf(r.name) === code && (!color || optColor(r.option) === color));
    const from = same.length ? same : hit.filter((r) => (codeOf(r.name) === code || !codes.has(codeOf(r.name))) && (!color || optColor(r.option) === color || !colors.has(`${code}|${optColor(r.option)}`)));
    const near = from.length || !size ? [] : stockOf(stock, code, color).rows.filter((r) => codeOf(r.name) === code && String(r.option || "").split(/[\s\-()]+/).includes(size));
    o = { key, code, color, size, from, near: near.map((r) => ({ option: r.option, qty: num(r.qty) })), qty: from.reduce((s, r) => s + num(r.qty), 0), need: 0, lines: 0, wLines: 0, wPieces: 0 };
    options.set(key, o);
    return o;
  };

  // ③ 나눠 주기
  const left = new Map(all.map((r) => [r, num(r.qty)]));
  const give = (l) => {
    const cnt = new Map();
    for (const c of l.pieces) {
      const o = optOf(l.code, c, l.size);
      cnt.set(o, (cnt.get(o) || 0) + l.q);
    }
    const took = [];
    const opts = [];
    for (const [o, need] of cnt) {
      let miss = need;
      for (const r of o.from) {
        const k = Math.min(left.get(r) || 0, miss);
        if (k <= 0) continue;
        left.set(r, left.get(r) - k);
        took.push([r, k]);
        miss -= k;
      }
      opts.push({ key: o.key, color: o.color, size: o.size, need, miss });
      o.need += need;
      o.lines += 1;
    }
    const need = opts.reduce((s, o) => s + o.need, 0);
    const can = l.inv || opts.every((o) => !o.miss);
    if (!can) for (const [r, k] of took) left.set(r, left.get(r) + k);
    return { i: l.i, code: l.code, need, got: can ? need : 0, can, inv: l.inv, opts, short: can ? [] : opts.filter((o) => o.miss), turn: 0, ahead: 0, near: can ? [] : opts.filter((o) => o.miss).flatMap((o) => options.get(o.key).near) };
  };
  const done = new Map();
  if (known) for (const x of queue) for (const l of x.lines) if (l.inv) done.set(l, give(l)); // 송장 나온 줄 먼저
  const orders = new Map();
  const counts = { all: 0, part: 0, none: 0, unknown: 0, orders: queue.length };
  for (const x of queue) {
    const lines = known
      ? x.lines.map((l) => {
          const g = done.get(l) || give(l);
          if (!g.can) {
            const at = g.short.map((o) => options.get(o.key)).sort((a, b) => b.wPieces - a.wPieces)[0];
            g.turn = at.wLines + 1;
            g.ahead = at.wPieces;
            for (const o of g.opts) {
              const p = options.get(o.key);
              p.wLines += 1;
              p.wPieces += o.need;
            }
          }
          return g;
        })
      : x.lines.map((l) => ({ i: l.i, code: l.code, need: l.pieces.length * l.q, got: 0, can: null, inv: l.inv, opts: [], short: [], turn: 0, ahead: 0, near: [] }));
    const ok = lines.filter((l) => l.can).length;
    const verdict = !known ? "unknown" : ok === lines.length ? "all" : ok ? "part" : "none";
    counts[verdict] += 1;
    orders.set(x.r.id, { verdict, lines });
  }
  const opts = new Map([...options].map(([k, o]) => [k, { key: k, code: o.code, color: o.color, size: o.size, qty: o.qty, need: o.need, short: Math.max(0, o.need - o.qty), lines: o.lines }]));
  return { known, at, stale, day, isToday, orders, options: opts, counts };
}

/** 판정 글 — 출고일이 아니면 '12/28 다 나감'처럼 다음 출고일로 */
export function verdictText(v, plan) {
  const d = plan?.isToday === false ? md(plan.day) : "오늘";
  return v === "all" ? `${d} 다 나감` : v === "part" ? `${d} 일부만 나감` : v === "none" ? `${d} 못 나감` : "재고 모름";
}
/** 오늘이 출고 없는 날이면 한 줄 */
export const noShipText = (plan) => (plan?.isToday === false ? `오늘은 출고가 없는 날 — 다음 출고일 ${md(plan.day)}` : "");

/**
 * lateRows 결과에 나눠 주기 결과를 얹는다 — '되는 / 늦는'(eta.stockOk)을 그 주문이 **실제로 받은 재고**로 바꾸고, 못 받은 줄의 입고일은 모자란 색의 입고 예정 줄로.
 * x.ship = {verdict, lines} · 줄마다 l.go(나눠 준 결과) · 못 받은 줄은 l.lack = 모자란 색마다 {code, color, eta}. 재고 자료가 없으면 예전 그대로(verdict unknown).
 */
export function withShip(list, plan, { inbound, today }) {
  return list.map((x) => {
    const ship = plan?.orders.get(x.id) || { verdict: "unknown", lines: [] };
    if (ship.verdict === "unknown") return { ...x, ship };
    const by = new Map(ship.lines.map((l) => [l.i, l]));
    const lines = x.lines.map((l, i) => {
      const go = by.get(i);
      if (l.ship || !go) return l;
      if (go.can) return { ...l, go, eta: { ...l.eta, tone: "ok", stockOk: true, check: "", short: 0 } };
      const lack = go.short.map((o) => {
        const eta = itemEta(inbound, null, { n: l.full || l.n, o: `${o.color}${o.size ? `, 사이즈=${o.size}` : ""}` }, today);
        return { code: go.code, color: o.color, eta: { ...eta, stockOk: false, short: plan.options.get(o.key)?.short || o.miss, lack: o.color } };
      });
      // 모자란 색이 둘이면 날짜가 없거나 지난 색이 먼저(그걸 알아야 보낼 수 있다), 다 있으면 가장 늦은 날
      const bad = lack.find((s) => !s.eta.inDay || s.eta.inPast);
      const last = [...lack].sort((a, b) => String(b.eta.inBy).localeCompare(String(a.eta.inBy)))[0];
      return { ...l, go, lack, eta: { ...l.eta, ...(bad || last).eta, opt: l.eta.opt, est: lack.some((s) => s.eta.est) } };
    });
    const un = lines.filter((l) => !l.ship);
    const wait = un.filter((l) => !l.eta.stockOk);
    return { ...x, ship, lines, mixed: wait.length > 0 && wait.length < un.length, sched: [...new Set(wait.map((l) => l.eta.sched).filter(Boolean))].join(", ") };
  });
}

/** 입고일을 적어야 하는 상품+색 — 못 나가는 주문들의 모자란 색 중 입고일이 비었거나 지난 것, 상품+색마다 한 줄 [{key, code, color, name, orders(그 색을 기다리는 주문 수 — all 에서 셈), why}] 많이 기다리는 순 */
export function etaAsks(list, plainName = (n) => n, all = list) {
  const m = new Map();
  for (const x of list)
    for (const l of x.lines)
      for (const s of l.lack || []) {
        if (s.eta.inDay && !s.eta.inPast) continue;
        const key = `${s.code}|${s.color}`;
        if (!m.has(key)) m.set(key, { key, code: s.code, color: s.color, name: plainName(l.n), ids: new Set(), why: s.eta.inDay ? `적힌 날(${s.eta.inDay})이 지났어요` : "입고일을 몰라요" });
      }
  for (const x of all) for (const l of x.lines) for (const s of l.lack || []) m.get(`${s.code}|${s.color}`)?.ids.add(x.id);
  return [...m.values()].map(({ ids, ...a }) => ({ ...a, orders: ids.size })).sort((a, b) => b.orders - a.orders || a.key.localeCompare(b.key));
}

const LONG_RUN = 20 * 60000; // 읽기 시작한 지 이만큼 지나도 소식이 없으면 다시 누를 수 있게
/** 읽기를 맡겼거나 읽는 중인가 — asked = 이 화면에서 맡긴 시각(ms) */
export function stockBusy(ez, queued, asked, now) {
  const started = Date.parse(ez?.startedAt || ez?.at || "") || 0;
  if (ez?.status === "running" && now - started < LONG_RUN) return "run";
  if (queued) return "ask";
  if (ez?.status === "wait") return "wait"; // 다른 일(발주·소싱)이 끝나기를 기다리는 중 — 이유는 why
  return asked && started < asked - 60000 && now - asked < LONG_RUN ? "ask" : "";
}
