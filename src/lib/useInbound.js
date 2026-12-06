// 입고 예정 자동(12/6, lib/inbound.js 머리말) — 화면이 쓰는 갈고리.
// useInboundData = 입고 예정 탭이 읽는 것(inbound_eta · stock · orders_track_live) · useSoRecent = 최근 SO+ 저장한 발주 · useInboundPlan = 계획 + 자동 저장
// 자동 저장(추정 줄 · 넥스트팩이 덮은 줄 정리)은 재료가 다 왔을 때만 하고, 한 탭에서 1분에 한 번까지(같은 내용이면 10분) — 두 기기가 같이 열어도 서로 덮어쓰며 돌지 않게.
import { useEffect, useMemo, useState } from "react";
import { loadKey, changeKey, onSettingsChange, watchKeys } from "./shoot";
import { inboundPlan, applyPlan, planChanged, addDays, LOOK_DAYS } from "./inbound";

const FRESH_HOURS = 12; // 넥스트팩 현재고가 이보다 오래됐으면 자동 정리(지우기)는 쉰다
const SO_CACHE = new Map(); // 'id|savedAt' → 저장한 발주 한 개(열 때마다 다시 안 받게)

/** 넥스트팩 현재고가 믿을 만큼 새로운가 → {fresh, at} */
export function stockAge(stock) {
  const at = stock?.nextpack?.at || "";
  const t = Date.parse(at);
  const fresh = !!(stock?.nextpack?.rows || []).length && Number.isFinite(t) && Date.now() - t < FRESH_HOURS * 3600e3;
  return { fresh, at };
}

const KEYS = ["inbound_eta", "stock", "orders_track_live"];
const FALLBACK = { inbound_eta: { items: [] }, stock: null, orders_track_live: null };
/** 입고 예정 탭이 읽는 것 — 화면이 떠 있는 동안 바뀐 키만 다시 */
export function useInboundData(online) {
  const [d, setD] = useState({});
  useEffect(() => {
    let alive = true;
    const load = (k) =>
      loadKey(k, online, FALLBACK[k])
        .then((v) => alive && setD((s) => ({ ...s, [k]: v })))
        .catch(() => {});
    KEYS.forEach(load);
    const off1 = onSettingsChange((k) => KEYS.includes(k) && load(k));
    const off2 = watchKeys(KEYS, load, 20000);
    return () => {
      alive = false;
      off1();
      off2();
    };
  }, [online]);
  const set = (k, v) => setD((s) => ({ ...s, [k]: v }));
  const reload = (k) => loadKey(k, online, FALLBACK[k]).then((v) => set(k, v));
  return { inbound: d.inbound_eta || null, stock: d.stock || null, live: d.orders_track_live || null, set, reload };
}

/** 최근(LOOK_DAYS + 이틀) SO+ 저장한 발주 전체 — 하나라도 못 받으면 예전 것 그대로(빠진 채 계산해 추정 줄을 지우지 않게) */
export function useSoRecent(online, today) {
  const [orders, setOrders] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const idx = await loadKey("so_orders", online, { items: [] });
      const from = addDays(today, -LOOK_DAYS - 2);
      let failed = false;
      const recs = await Promise.all(
        (idx?.items || [])
          .filter((x) => x?.id && x.on && x.on >= from)
          .map(async (x) => {
            const k = `${x.id}|${x.savedAt || ""}`;
            if (SO_CACHE.has(k)) return SO_CACHE.get(k);
            try {
              const r = await loadKey(`so_order_${x.id}`, online, null);
              if (!r?.rows) return null; // 지운 발주
              const v = { ...r, id: x.id, on: r.on || x.on, title: r.title || x.title };
              SO_CACHE.set(k, v);
              return v;
            } catch {
              failed = true;
              return null;
            }
          }),
      );
      if (alive && !failed) setOrders(recs.filter(Boolean));
    };
    load().catch(() => {});
    const off1 = onSettingsChange((k) => k === "so_orders" && load().catch(() => {}));
    const off2 = watchKeys(["so_orders"], () => load().catch(() => {}), 60000);
    return () => {
      alive = false;
      off1();
      off2();
    };
  }, [online, today]);
  return orders;
}

let lastWrite = 0;
let lastSig = "";
const sigOf = (p) => `${p.autoRows.map((r) => `${r.id}|${r.date}|${r.why}`).join(",")}#${p.cleanup.map((c) => c.row.id).join(",")}`;

/**
 * 계획 + 자동 저장. effective = 자동 줄을 넣고 정리할 줄을 뺀 inbound_eta(저장이 닿기 전에도 화면은 이걸로).
 * onSaved(next) — 자동 저장이 끝나면(내가 쓴 건 방송이 나한테 안 와서 직접 받는다).
 */
export function useInboundPlan({ online, inbound, stock, live, tx, vendors, today, write = true, onSaved }) {
  const orders = useSoRecent(online, today);
  const { fresh } = stockAge(stock);
  const ready = !!(inbound && stock && live?.rows?.length && orders && tx?.length && vendors?.length);
  const plan = useMemo(() => (ready ? inboundPlan({ inbound, stock, live, orders, tx, vendors, today, stockFresh: fresh }) : null), [ready, inbound, stock, live, orders, tx, vendors, today, fresh]);
  const effective = useMemo(() => (plan ? applyPlan(inbound, plan, "") : inbound), [inbound, plan]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!write || !plan || !planChanged(inbound, plan)) return;
    const sig = sigOf(plan);
    const gap = Date.now() - lastWrite;
    const wait = Math.max(60000 - gap, sig === lastSig ? 600000 - gap : 0);
    if (wait > 0) {
      const t = setTimeout(() => setTick((n) => n + 1), wait + 500);
      return () => clearTimeout(t);
    }
    lastWrite = Date.now();
    lastSig = sig;
    changeKey(
      "inbound_eta",
      online,
      (w) => {
        const p = inboundPlan({ inbound: w, stock, live, orders, tx, vendors, today, stockFresh: fresh });
        return planChanged(w, p) ? applyPlan(w, p) : w;
      },
      { items: [] },
    )
      .then((next) => onSaved?.(next))
      .catch(() => {});
    // onSaved 는 매번 새 함수라 일부러 뺌
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [write, plan, inbound, online, tick]);
  return { plan, effective: effective || inbound, ready, fresh, orders };
}
