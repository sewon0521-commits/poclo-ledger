// 목록을 한 줄씩 저장 (2026-12-24) — 서버 쪽은 supabase/list_rows.sql
//
// 12/23 밤 서버가 멈췄다. 신상 관리 상품 1,233개가 한 덩어리(2.1MB)라 단추 하나에도 통째로 읽고 통째로 썼고, 작은 서버의 메모리가 넘쳤다.
// 이제 바뀐 상품 줄만 보내고(약 2KB), 다른 화면은 그 뒤에 바뀐 줄만 받는다. 부르는 쪽(shoot.js loadKey·changeKey)은 그대로 {items} 를 받는다.
//   · base[key] = 이 창이 들고 있는 서버 값(줄마다 글자 그대로 s · 화면에 주는 물건 o). 늘 서버의 한 순간(at)과 같다
//   · pull — at 뒤에 바뀐 줄만 받아 합친다. 줄 수가 서버와 다르면 전부 다시 받는다
//   · push — change({items}) 를 적용해 달라진 줄·지운 줄만 보낸다. 그새 누가 썼으면 받아서 다시 적용한다
//   · 서버가 아직 옛 방식이면(split 아님) null — 부르는 쪽이 옛 방식으로 한다
import { newId } from "./id";

export const SPLIT = new Set(["shoot_items"]);
const base = {}; // key → { at, gen, rows: Map(id → {p, s, o}) }

const ms = (t) => Date.parse(t);
const sorted = (b) => [...b.rows.values()].sort((x, y) => x.p - y.p);
/** 화면에 줄 값 — 안 바뀐 줄은 같은 물건 그대로(다시 안 그리게) */
const valueOf = (b) => ({ items: sorted(b).map((r) => r.o) });

function put(b, id, p, v) {
  const s = JSON.stringify(v);
  const old = b.rows.get(id);
  if (old && old.s === s) old.p = p;
  else b.rows.set(id, { p, s, o: JSON.parse(s) });
}

/** 이 기기 사본에서 시작 — 처음에도 바뀐 줄만 받게 */
export function seedRows(key, copy) {
  if (base[key] || !copy?.at || !copy.gen || !Array.isArray(copy.items) || copy.p?.length !== copy.items.length) return;
  const b = { at: copy.at, gen: copy.gen, rows: new Map() };
  copy.items.forEach((v, i) => v?.id && put(b, v.id, copy.p[i], v));
  if (b.rows.size === copy.items.length) base[key] = b;
}
/** 이 기기에 남길 사본 */
export function copyOf(key) {
  const b = base[key];
  if (!b) return null;
  const rows = sorted(b);
  return { items: rows.map((r) => r.o), p: rows.map((r) => r.p), at: b.at, gen: b.gen };
}
export const forgetRows = (key) => delete base[key];

async function pull(db, key, full = false) {
  const from = full ? null : base[key];
  const { data, error } = await db.rpc("rows_load", { p_list: key, ...(from ? { p_since: from.at } : {}) }, { get: true });
  if (error) throw error;
  if (!data?.split) return null;
  // 기다리는 사이에 더 새 값을 받았으면(내 저장 등) 늦게 온 답은 버린다
  const now = base[key];
  if (now && now.gen === data.gen && ms(data.at) < ms(now.at)) return now;
  if (from && from.gen !== data.gen) return pull(db, key, true); // 다시 옮긴 목록 — 처음부터
  const keep = from && now && now.gen === data.gen ? now : null;
  if (from && !keep) return pull(db, key, true);
  const b = { at: data.at, gen: data.gen, rows: keep ? new Map(keep.rows) : new Map() };
  for (const r of data.rows || []) {
    if (r.g) b.rows.delete(r.i);
    else put(b, r.i, r.p, r.v);
  }
  if (b.rows.size !== data.n) {
    if (full || !from) throw new Error("상품 목록을 다 받지 못했어요. 잠시 뒤 다시 열어 주세요.");
    return pull(db, key, true);
  }
  base[key] = b;
  return b;
}

/** 서버 최신 → { value, at } · 아직 옛 방식이면 null */
export async function loadRows(db, key) {
  const b = await pull(db, key);
  return b && { value: valueOf(b), at: b.at };
}

/** 새 순서의 자리 번호 — 남은 줄의 순서가 그대로면 새 줄만 사이에 끼운다 */
export function places(items, rows) {
  const p = items.map((x) => rows.get(x.id)?.p ?? null);
  let last = -Infinity;
  const kept = p.every((v) => v === null || (v > last && ((last = v), true)));
  if (!kept) return items.map((_, i) => i);
  for (let i = 0; i < p.length; i++) {
    if (p[i] !== null) continue;
    let j = i;
    while (j < p.length && p[j] === null) j++;
    const a = i ? p[i - 1] : null;
    const z = j < p.length ? p[j] : null;
    const n = j - i;
    for (let k = 0; k < n; k++) p[i + k] = a === null && z === null ? k : a === null ? z - n + k : z === null ? a + 1 + k : a + ((z - a) * (k + 1)) / (n + 1);
    // 너무 촘촘해지면 전부 새로 매긴다
    if (a !== null && z !== null && (z - a) / (n + 1) < 1e-6) return items.map((_, q) => q);
    i = j - 1;
  }
  return p;
}

/** 바뀐 것만 뽑기 → { put: [{i,p,v}], del: [id] } */
export function diffRows(rows, items) {
  const ids = new Set();
  for (const x of items) {
    if (!x?.id || ids.has(x.id)) throw new Error("상품 번호가 비었거나 겹쳐서 저장하지 않았어요.");
    ids.add(x.id);
  }
  const p = places(items, rows);
  const list = [];
  items.forEach((x, i) => {
    const r = rows.get(x.id);
    if (!r || r.p !== p[i] || r.s !== JSON.stringify(x)) list.push({ i: x.id, p: p[i], v: x });
  });
  return { put: list, del: [...rows.keys()].filter((id) => !ids.has(id)) };
}

/**
 * change({items}) 를 적용해 바뀐 줄만 저장 → { value, at } · 아직 옛 방식이면 null
 * opt.mine = Set — 답을 못 받은 저장의 이름표. 같은 묶음을 다시 보낼 때 같은 이름표를 써서 두 번 들어가지 않는다
 */
export async function pushRows(db, key, change, opt = {}) {
  const tag = (opt.mine && [...opt.mine][0]) || newId("w");
  let b = base[key] || (await pull(db, key));
  if (!b) return null;
  for (let round = 0; round < 8; round++) {
    // 바꾸는 함수가 받은 것을 직접 고쳐도 되게 새로 풀어서 준다
    const next = change({ items: sorted(b).map((r) => JSON.parse(r.s)) }) || {};
    if (!Array.isArray(next.items)) throw new Error("상품 목록이 비어 있어서 저장하지 않았어요.");
    const d = diffRows(b.rows, next.items);
    if (!d.put.length && !d.del.length && !opt.mine?.size) return { value: valueOf(b), at: b.at };
    opt.mine?.add(tag);
    const { data, error } = await db.rpc("rows_save", { p_list: key, p_base: b.at, p_put: d.put, p_del: d.del, p_tag: tag });
    if (error) throw error;
    if (data?.split === false) return null;
    if (data?.ok && !data.dup) {
      const now = base[key];
      // 기다리는 사이에 이 창이 더 새 값을 받았으면(그 안에 내 저장도 들어 있다) 그걸 쓴다
      if (now && now.gen === b.gen && ms(now.at) >= ms(data.at)) return { value: valueOf(now), at: now.at };
      const nb = { at: data.at, gen: b.gen, rows: new Map(b.rows) };
      d.del.forEach((id) => nb.rows.delete(id));
      d.put.forEach((r) => put(nb, r.i, r.p, r.v));
      base[key] = nb;
      if (nb.rows.size !== data.n) return { ...(await pull(db, key, true).then((x) => ({ value: valueOf(x), at: x.at }))) };
      return { value: valueOf(nb), at: nb.at };
    }
    const fresh = await pull(db, key);
    if (!fresh) return null;
    if (data?.dup) return { value: valueOf(fresh), at: fresh.at };
    b = fresh;
    if (round) await new Promise((r) => setTimeout(r, 40 + Math.random() * 160));
  }
  throw new Error("둘이 동시에 고치는 중이라 저장이 밀렸어요. 한 번 더 눌러 주세요.");
}
