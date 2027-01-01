// 촬영 › 사진 순서 (2027-01-02) — 상세 사진 순서·뺄 사진·썸네일을 고른다. 화면 = components/PhotoSortPage.jsx
// 세원: "사진 순서 erp에서 정할 수 있게 만들어 줄래? 우리 상품 등록할 때 필요한게 셀렉, 보정, 상세 사진 순서 변경, 썸네일 사진 거르고 순서 변경."
//
//   sort_days          {items:[{id:'2027-01-03', products:[{id, item, vendor, n, cover, noThumb, doneAt}]}]}                          사무실 PC 만 씀
//   sort_<상품 id>     {id, item, groups:[{key, label, files:[[파일 이름, h]]}], out:[[파일 이름, h, 묶음 key]], thumbs:[h]}           PC 만 씀 = 지금 폴더 모습
//   sortm_<상품 id>    {groups:[key], order:{key:[h]}, out:[h], thumbs:[h], at, by, put:{id, state, at, by, of, doc, …}}              화면이 씀(put 의 진행은 PC 가)
// 사진 = 보관함 reels 의 pick/s_<상품 id>/<h>_t·_b.jpg. h 는 파일 내용으로 만들어 이름이 바뀌어도 그대로다.
// put.of = 누를 때의 at(그 뒤에 또 고쳤는지), put.doc = 누를 때의 폴더 모습(PC 가 폴더를 다시 읽었는지) — 기기마다 시계가 달라 시각끼리 견주지 않는다.
// ⛔ 상품 폴더를 바꾸는 건 사람이 [이대로 넣기]를 눌렀을 때 PC 가 한다. 뺀 사진도 지우지 않고 따로 둔다.
import { isRemote, supabase } from "./supabase";
import { newId } from "./id";
import { changeKey, loadKey, onSettingsChange, watchKeys } from "./shoot";

export const SORT_DAYS = "sort_days";
export const sortKey = (id) => `sort_${id}`;
export const sortMark = (id) => `sortm_${id}`;
/** 사진 셀렉의 smallOf·bigOf 에 그대로 넣는 값 */
export const shelf = (id) => ({ day: `s_${id}` });

// ───────────── 폴더 모습 + 고른 것 → 화면에 보일 모습 {groups:[key], order:{key:[h]}, out:[h], thumbs:[h]}
const uniq = (a) => [...new Set(a)];
/** 사진마다 어느 묶음인지 */
export function homeOf(doc) {
  const m = new Map();
  for (const g of doc?.groups || []) for (const [, h] of g.files || []) if (!m.has(h)) m.set(h, g.key);
  for (const [, h, k] of doc?.out || []) if (!m.has(h)) m.set(h, (doc.groups || []).some((g) => g.key === k) ? k : (doc.groups?.[0]?.key ?? ""));
  return m;
}
export const docSig = (doc) => {
  const s = JSON.stringify([(doc?.groups || []).map((g) => [g.key, (g.files || []).map((f) => f[1])]), (doc?.out || []).map((f) => f[1]), doc?.thumbs || []]);
  let n = 5381;
  for (let i = 0; i < s.length; i++) n = ((n * 33) ^ s.charCodeAt(i)) >>> 0;
  return n.toString(36);
};
/** 넣고 나서 더 고치지 않았나 */
export const settled = (mark) => mark?.put?.state === "done" && (!mark.put.of || mark.put.of === mark.at);

export function view(doc, mark) {
  const home = homeOf(doc);
  const keys = (doc?.groups || []).map((g) => g.key);
  const folder = {
    groups: keys,
    order: Object.fromEntries((doc?.groups || []).map((g) => [g.key, uniq((g.files || []).map((f) => f[1])).filter((h) => home.get(h) === g.key)])),
    out: uniq((doc?.out || []).map((f) => f[1])).filter((h) => !(doc.groups || []).some((g) => (g.files || []).some((f) => f[1] === h))),
    thumbs: uniq(doc?.thumbs || []),
  };
  // 넣은 뒤 PC 가 폴더를 다시 읽었으면 폴더가 맞다(그 뒤에 폴더에서 직접 바꾼 것도 보인다)
  if (!mark?.order || (settled(mark) && mark.put.doc && mark.put.doc !== docSig(doc))) return folder;
  const out = uniq(mark.out || []).filter((h) => home.has(h));
  const gone = new Set(out);
  const order = {};
  const seen = new Set(out);
  for (const k of keys) {
    order[k] = uniq(mark.order[k] || []).filter((h) => home.get(h) === k && !gone.has(h));
    order[k].forEach((h) => seen.add(h));
  }
  // 여기서 본 적 없는 사진 — 폴더에 있으면 그 묶음 맨 뒤, 뺀 사진 칸에 있으면 그 칸
  for (const k of keys) for (const h of folder.order[k]) if (!seen.has(h)) order[k].push(h);
  for (const h of folder.out) if (!seen.has(h)) out.push(h);
  const inFolder = new Set(folder.thumbs);
  return {
    groups: [...uniq(mark.groups || []).filter((k) => keys.includes(k)), ...keys.filter((k) => !(mark.groups || []).includes(k))],
    order,
    out,
    thumbs: uniq(mark.thumbs || []).filter((h) => home.has(h) || inFolder.has(h)),
  };
}
export const sameView = (a, b) => JSON.stringify([a.groups, a.groups.map((k) => a.order[k]), [...a.out].sort(), a.thumbs]) === JSON.stringify([b.groups, b.groups.map((k) => b.order[k]), [...b.out].sort(), b.thumbs]);
export const shownCount = (v) => v.groups.reduce((n, k) => n + v.order[k].length, 0);

// ───────────── 바꾸기 — 모두 새 모습을 돌려준다
/** 고른 사진들을 before 앞으로(null = 맨 뒤). 고른 것끼리의 앞뒤는 그대로 */
export function put(v, key, ids, before) {
  const pick = new Set(ids);
  const list = v.order[key] || [];
  const moving = list.filter((h) => pick.has(h));
  let stop = before;
  if (stop && pick.has(stop)) stop = list.slice(list.indexOf(stop)).find((h) => !pick.has(h)) ?? null; // 고른 사진 바로 앞에 놓으면 그 자리
  const rest = list.filter((h) => !pick.has(h));
  const at = stop ? rest.indexOf(stop) : rest.length;
  return { ...v, order: { ...v.order, [key]: [...rest.slice(0, at), ...moving, ...rest.slice(at)] } };
}
/** 고른 사진들을 저마다 제 묶음의 맨 앞·맨 뒤로 */
export const toEnd = (v, ids, front) =>
  v.groups.reduce((a, k) => {
    const mine = a.order[k].filter((h) => ids.has(h));
    return mine.length ? put(a, k, mine, front ? (a.order[k].find((h) => !ids.has(h)) ?? null) : null) : a;
  }, v);
export const takeOut = (v, ids) => ({ ...v, order: Object.fromEntries(v.groups.map((k) => [k, v.order[k].filter((h) => !ids.has(h))])), out: [...v.out, ...v.groups.flatMap((k) => v.order[k].filter((h) => ids.has(h)))] });
export const putBack = (v, h, key) => ({ ...v, out: v.out.filter((x) => x !== h), order: { ...v.order, [key]: [...v.order[key], h] } });
export function moveGroup(v, key, d) {
  const g = [...v.groups];
  const i = g.indexOf(key);
  if (i < 0 || i + d < 0 || i + d >= g.length) return v; // key 가 '' 인 묶음도 있다
  [g[i], g[i + d]] = [g[i + d], g[i]];
  return { ...v, groups: g };
}
/** 누른 순서가 앞, 안 누른 사진은 있던 순서대로 뒤 */
export const tapped = (v, taps) => ({ ...v, order: Object.fromEntries(v.groups.map((k) => [k, [...taps.filter((h) => v.order[k].includes(h)), ...v.order[k].filter((h) => !taps.includes(h))]])) });
export const flipThumb = (v, h) => ({ ...v, thumbs: v.thumbs.includes(h) ? v.thumbs.filter((x) => x !== h) : [...v.thumbs, h] });
export const putThumb = (v, h, before) => ({ ...v, thumbs: put({ order: { t: v.thumbs } }, "t", [h], before).order.t });

// ───────────── 저장 — 바꾸면 바로 보이고 0.6초 모아서 보낸다. 못 보낸 것은 이 기기에 남겼다가 다시
const LEFT = "sort_unsent_";
const readLeft = (id) => {
  try {
    return JSON.parse(localStorage.getItem(LEFT + id) || "null");
  } catch {
    return null;
  }
};
const writeLeft = (id, v) => {
  try {
    if (v) localStorage.setItem(LEFT + id, JSON.stringify(v));
    else localStorage.removeItem(LEFT + id);
  } catch {
    /* 자리가 없으면 이 화면이 떠 있는 동안만 */
  }
};

/** 한 상품 → { read, edit, ask, close }. on({mark, state, other}) — state = 'ok' | 'saving' | 'retry', other = 다른 기기에서 고친 것이 들어옴 */
export function openSort(id, online, on) {
  const key = sortMark(id);
  let server = null;
  let left = readLeft(id);
  let timer = null;
  let job = null;
  let closed = false;
  let state = "ok";
  const mine = new Set(); // 여기서 고친 시각들
  const tell = (other = false) => !closed && server && on({ mark: left ? { ...server, ...left } : server, state, other });
  const read = async () => {
    const v = await loadKey(key, online, {});
    // 다른 기기에서 그 뒤에 더 고쳤으면 그게 맞다
    if (!server && left && v.at && v.at > left.at) writeLeft(id, (left = null));
    const other = !!server && v.at !== server.at && !mine.has(v.at);
    server = v;
    tell(other);
  };
  const send = async () => {
    clearTimeout(timer);
    timer = null;
    if (job) return job.then(() => (left ? send() : true));
    if (closed && readLeft(id)?.at !== left?.at) return true; // 닫은 뒤 다시 열어 더 고쳤으면 그 화면이 보낸다
    const batch = left;
    if (!batch) return true;
    job = (async () => {
      state = "saving";
      tell();
      try {
        server = await changeKey(key, online, (v) => ({ ...v, ...batch }), {});
        if (left === batch) writeLeft(id, (left = null));
        state = "ok";
        return true;
      } catch {
        state = "retry";
        timer = setTimeout(send, 5000);
        return false;
      } finally {
        job = null;
        tell();
      }
    })();
    return job;
  };
  const again = () => read().catch(() => {});
  const offs = [onSettingsChange((k) => k === key && again()), watchKeys([key], again, 4000)];
  const hide = () => document.visibilityState === "hidden" && send();
  document.addEventListener("visibilitychange", hide);
  if (left) timer = setTimeout(send, 1500);
  const edit = (v, by) => {
    left = { groups: v.groups, order: v.order, out: v.out, thumbs: v.thumbs, at: new Date().toISOString(), by };
    mine.add(left.at);
    writeLeft(id, left);
    clearTimeout(timer);
    timer = setTimeout(send, 600);
    tell();
    return left.at;
  };
  return {
    read,
    edit,
    /** 지금 보이는 모습을 통째로 먼저 저장한 뒤 PC 에 부탁 */
    async ask(v, doc, by) {
      const of = edit(v, by);
      if (!(await send()) || left) throw new Error("순서를 아직 다 저장하지 못했어요. 잠깐 뒤에 다시 눌러 주세요.");
      server = await changeKey(key, online, (x) => ({ ...x, put: { id: newId("p"), state: "ask", at: new Date().toISOString(), by, of, doc: docSig(doc) } }), {});
      tell();
    },
    close() {
      send();
      closed = true;
      document.removeEventListener("visibilitychange", hide);
      offs.forEach((f) => f());
    },
  };
}

// ───────────── 첫 화면 — 상품마다 지금 어디까지 왔나
/** 상품들의 {id: {at, put}} — 순서 전체는 안 받는다 */
export async function loadMarks(ids, online) {
  const out = {};
  if (!ids.length) return out;
  if (!(isRemote && online)) {
    for (const id of ids) {
      const v = await loadKey(sortMark(id), online, {});
      out[id] = { at: v.at, put: v.put };
    }
    return out;
  }
  const { data, error } = await supabase.from("settings").select("key, at:value->>at, put:value->put").in("key", ids.map(sortMark));
  if (error) throw error;
  for (const r of data || []) out[r.key.slice(6)] = { at: r.at, put: r.put };
  return out;
}
/** 'todo' 아직 · 'going' 넣는 중 · 'fail' 못 넣음 · 'done' 끝. touched = 고치던 것이 있음 */
export function stateOf(p, mark) {
  const s = mark?.put?.state;
  if (s === "ask" || s === "doing") return { k: "going" };
  if (s === "fail" && mark.put.of === mark.at) return { k: "fail" };
  const touched = !!mark?.at && !settled(mark);
  if (touched) return { k: "todo", touched, again: !!p.doneAt };
  return { k: p.doneAt || s === "done" ? "done" : "todo" };
}
/** 가까운 드랍 날짜부터, 지난 날짜는 아래에 */
export function byDate(days, today) {
  const d = (days || []).filter((x) => x.products?.length);
  return [...d.filter((x) => x.id >= today).sort((a, b) => a.id.localeCompare(b.id)), ...d.filter((x) => x.id < today).sort((a, b) => b.id.localeCompare(a.id))];
}
/** 오늘 볼 것에 띄울 '정할 상품' 수 */
export const todoCount = (days, today) => (days || []).filter((d) => d.id >= today).reduce((n, d) => n + (d.products || []).filter((p) => !p.doneAt).length, 0);
