// 서버가 멈췄을 때 하던 일 지키기 (12/23)
// 세원: "데이터 안날라가게좀 해줘.... 지금까지 다 했어서.." — 21:41 부터 서버가 멈춰 신상 관리에서 누른 게 화면에만 있었고, 새로고침하면서 사라졌다.
//   · 저장이 끝나지 않은 변경을 상품마다 '바뀐 칸'만 이 기기에 적어 둔다(작다) → 저장이 끝나면 지운다
//   · 새로고침·창 닫기 뒤 다시 열면 남아 있는 것을 보여 주고, 세원이 [살려서 저장]을 누르면 서버 최신 위에 그 칸만 얹는다
//   · 그새 다른 사람이 같은 칸을 고쳤으면 그 칸은 덮지 않는다
// 이름에 draft 를 넣어 lib/localCache.js 가 자리를 낼 때 지우지 않게 한다.
import { safeSet } from "./localCache";

const HEAD = "poclo_draft_unsaved_";
const STALE = 3 * 60000; // 다른 탭이 아직 저장을 시도하는 중일 수 있다 — 3분 넘게 소식이 없으면 남은 것으로 본다

// 탭마다 따로 — 새로고침해도 같은 탭이면 같은 이름(sessionStorage)
function tabId() {
  try {
    let t = sessionStorage.getItem("poclo_tab");
    if (!t) sessionStorage.setItem("poclo_tab", (t = Math.random().toString(36).slice(2, 9)));
    return t;
  } catch {
    return "x";
  }
}
const tab = typeof window === "undefined" ? "x" : tabId();
const nameOf = (key, t = tab) => `${HEAD}${key}__${t}`;
const read = (name) => {
  try {
    return JSON.parse(localStorage.getItem(name) || "null");
  } catch {
    return null;
  }
};
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** 바뀐 줄만 — { id: { base:{칸:전}, next:{칸:후} } | { add:줄 } | { gone:true, base:줄 } } */
export function diffItems(before = [], after = []) {
  const was = new Map(before.map((x) => [x.id, x]));
  const now = new Map(after.map((x) => [x.id, x]));
  const out = {};
  for (const [id, x] of now) {
    const o = was.get(id);
    if (!o) {
      out[id] = { add: x };
      continue;
    }
    if (o === x) continue;
    const base = {},
      next = {};
    for (const k of new Set([...Object.keys(o), ...Object.keys(x)]))
      if (!same(o[k], x[k])) {
        base[k] = o[k] ?? null;
        next[k] = x[k] ?? null;
      }
    if (Object.keys(next).length) out[id] = { base, next };
  }
  for (const [id, o] of was) if (!now.has(id)) out[id] = { gone: true, base: { stage: o.stage ?? null } };
  return out;
}

/** 앞서 적어 둔 것(a) 위에 새 변경(b) — 처음 값(base)은 맨 처음 것을 지킨다 */
export function mergeDiff(a = {}, b = {}) {
  const out = { ...a };
  for (const [id, y] of Object.entries(b)) {
    const x = out[id];
    if (!x || y.add) out[id] = y;
    else if (y.gone) {
      if (x.add) delete out[id];
      else out[id] = { gone: true, base: { ...y.base, ...x.base } };
    } else if (x.add) out[id] = { add: { ...x.add, ...y.next } };
    else out[id] = { base: { ...y.base, ...x.base }, next: { ...x.next, ...y.next } };
  }
  return out;
}

/** 서버 최신 목록 위에 얹는다 — 그새 남이 고친 칸은 그대로 둔다 */
export const applyDiff = (diff) => (v) => {
  let items = v.items || [];
  const have = new Set(items.map((x) => String(x.id)));
  const adds = Object.entries(diff)
    .filter(([id, d]) => d.add && !have.has(id))
    .map(([, d]) => d.add);
  items = items
    .filter((x) => {
      const d = diff[x.id];
      return !(d?.gone && same(d.base?.stage, x.stage));
    })
    .map((x) => {
      const d = diff[x.id];
      if (!d?.next) return x;
      const n = { ...x };
      for (const k of Object.keys(d.next)) if (same(x[k], d.base[k])) n[k] = d.next[k];
      return n;
    });
  return { ...v, items: [...adds, ...items] };
};

/** 저장을 보내기 전에 적어 둔다 */
export function noteUnsaved(key, before, after) {
  const d = diffItems(before, after);
  if (!Object.keys(d).length) return;
  const cur = read(nameOf(key));
  safeSet(nameOf(key), JSON.stringify({ at: cur?.at || Date.now(), beat: Date.now(), items: mergeDiff(cur?.items, d) }), { evict: true });
}
export function clearUnsaved(key, name = nameOf(key)) {
  try {
    localStorage.removeItem(name);
  } catch {
    /* 무시 */
  }
}
/** 살리기 시작 — 남은 것을 이 탭 것으로 옮겨 적는다(저장이 끝나야 지워진다. 살리는 중에 또 새로고침해도 남게) */
export function adoptUnsaved(x) {
  const own = nameOf(x.key);
  const cur = x.name === own ? null : read(own);
  safeSet(own, JSON.stringify({ at: x.at, beat: Date.now(), items: mergeDiff(x.items, cur?.items) }), { evict: true });
  if (x.name !== own) clearUnsaved(x.key, x.name);
}
/** 아직 저장을 시도하는 중이라고 알린다(다른 탭이 남은 것으로 보지 않게) */
export function beatUnsaved(key) {
  const cur = read(nameOf(key));
  if (cur) safeSet(nameOf(key), JSON.stringify({ ...cur, beat: Date.now() }));
}

/** 화면을 열 때 — 저장 못 하고 남은 것 [{ name, key, at, items, n }]. sending(key) = 이 탭이 지금 보내는 중이면 남은 게 아니다 */
export function leftovers(keys, sending = () => false) {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name.startsWith(HEAD)) continue;
      const [key, t] = name.slice(HEAD.length).split("__");
      const v = read(name);
      const n = Object.keys(v?.items || {}).length;
      if (!keys.includes(key) || !n) continue;
      if (t === tab && sending(key)) continue;
      if (t !== tab && Date.now() - (v.beat || 0) < STALE) continue;
      out.push({ name, key, at: v.at, items: v.items, n });
    }
  } catch {
    /* 못 읽으면 없는 것으로 */
  }
  return out.sort((a, b) => a.at - b.at);
}
