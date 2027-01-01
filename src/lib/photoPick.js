// 촬영 › 사진 셀렉 (2027-01-01) — 세원: "혹시 사진 셀렉하는거 폰에서도 가능하게 할 수 있나??"
//
// 사무실 PC(poclo-cafe24/photo_sync.py)가 촬영본 사진을 작게 줄여 보관함(reels 버킷 pick/<날짜>/<이름>_t·_b.jpg)에 올리고 목록을 적는다.
//   pick_days                {items:[{id:'261230', date, codis:[{id, g, name, n, ready, videos, stars, acut, left, evo, out, cover, dc}], old}], outOn}   PC 만 씀
//                            dc = 신상 관리 코디 번호 · left = 별과 A컷이 다른 장수 · evo = A컷 중 이보토에 없는 장수 · out = {n: 이보토에 남은 장수, out: 이미 내보낸 장수} · old = 예전 촬영본(드랍 날이 잡힌 코디만)
//   pick_<코디>_<날짜>       {name, files:[[파일 이름, 보관 이름]], a:[A컷 폴더에 있는 파일 이름]}                          PC 만 씀
//   pickm_<코디>_<날짜>      {m:{파일 이름:[1|0, 시각]}, put:{id, state:'ask'|'doing'|'done'|'fail', …}, evo:{같은 꼴}, out:{같은 꼴}}     폰·PC 같이 씀
// 별은 사진마다 마지막에 누른 것이 이긴다. PC 의 '사진 셀렉' 창에서 준 별도 여기로 온다.
// 이보토에 넣기(evo)도 사람이 누를 때만 — 사무실 PC 에서 이보토 창이 앞으로 뜬다 (1/1 세원 "다른 일을 하고있을 때 이보토가 계속 켜지넹")
// 보정본 내보내기(out)도 같다. outOn 이 있을 때만 단추가 보인다(사무실 PC photo_sync.py OUT_ON)
// ⛔ A컷 폴더에 복사하는 건 사람이 [A컷에 넣기]를 눌렀을 때 PC 가 한다. 원본은 옮기거나 지우지 않는다.
import { isRemote, supabase } from "./supabase";
import { dayLabel, normBoard } from "./dropBoard";
import { newId } from "./id";
import { changeKey, loadKey, onSettingsChange, watchKeys } from "./shoot";

export const DAYS_KEY = "pick_days";
export const NO_DAYS = { items: [] };
// 끝에 날짜를 붙여 이 기기 사본을 남기지 않는다(lib/localCache DATED)
export const docKey = (c) => `pick_${c.id}_${c.date}`;
export const markKey = (c) => `pickm_${c.id}_${c.date}`;
export const smallOf = (c, h) => `pick/${c.day}/${h}_t.jpg`;
export const bigOf = (c, h) => `pick/${c.day}/${h}_b.jpg`;
/** 누가 눌렀나 — 업무일지에서 고른 사람 */
export const who = () => {
  try {
    return { sewon: "세원", jiwon: "지원" }[localStorage.getItem("poclo_journal_me")] || "";
  } catch {
    return "";
  }
};
export const bare = (n) => String(n || "").replace(/\.[^.]+$/, "");

export const starred = (m) => new Set(Object.keys(m || {}).filter((n) => m[n]?.[0]));
export const newer = (a, b) => {
  const out = { ...a };
  for (const [n, v] of Object.entries(b || {})) if (!out[n] || out[n][1] <= v[1]) out[n] = v;
  return out;
};

/**
 * 드랍 보드 순서로 묶기 (1/1 세원 "사진 셀렉에서 드랍보드 순서대로 만들어줘") → [{key, title, list:[{…코디, day, date, no}], away:[번호]}]
 * 가까운 드랍 날짜부터, 날짜 안은 보드 위 → 아래 그대로(no = 보드에서 몇 번째). 날짜 없는 코디 → 지난 드랍 순으로 아래에.
 * away = 보드엔 있는데 여기 사진이 없는 번호(아직 안 찍은 코디)
 */
export function byDrop(days, board, today) {
  const b = normBoard(board);
  const all = days.flatMap((d) => d.codis.map((c) => ({ ...c, day: d.id, date: d.date })));
  const of = (ids, drop) => ids.map((id, i) => all.filter((c) => c.dc === id).map((c) => ({ ...c, no: i + 1, drop })));
  const drops = b.days
    .map((d) => {
      const hit = of(d.codis, d.date);
      return { key: d.date, title: dayLabel(d.date), list: hit.flat(), away: hit.flatMap((x, i) => (x.length ? [] : [i + 1])) };
    })
    .filter((d) => d.list.length);
  const put = new Set(drops.flatMap((d) => d.list.map((c) => c.id)));
  const at = new Map(b.undated.map((id, i) => [id, i]));
  const rank = (c) => (c.name === "기타" ? 2e3 : (at.get(c.dc) ?? 1e3));
  const rest = all.filter((c) => !put.has(c.id)).sort((x, y) => rank(x) - rank(y));
  return [
    ...drops.filter((d) => d.key >= today).map((d) => ({ ...d, title: `${d.title} 드랍` })),
    ...(rest.length ? [{ key: "rest", title: "드랍 날짜 안 정함", list: rest, away: [] }] : []),
    ...drops.filter((d) => d.key < today).reverse().map((d) => ({ ...d, title: `지난 드랍 ${d.title}` })),
  ];
}

// ───────────── 사무실 PC 에 부탁 — kind = 'put'(A컷에 넣기) | 'evo'(이보토에 넣기) | 'out'(보정본 내보내기)
export const request = (by, n) => ({ id: newId("p"), state: "ask", at: new Date().toISOString(), by, n });
export const askFor = (codi, online, kind, req) => changeKey(markKey(codi), online, (v) => ({ ...v, [kind]: req }), { m: {} });
export const waiting = (r) => r?.state === "ask" || r?.state === "doing";
/** 이보토에서 아직 안 내보낸 장수 */
export const outLeft = (c) => Math.max(0, (c.out?.n || 0) - (c.out?.out || 0));

// ───────────── 사진 주소 — 4시간짜리라 3시간 반까지 다시 쓴다
const URLS = new Map(); // 보관 이름 → [주소, 받은 시각]
const FRESH = 3.5 * 3600 * 1000;
export const urlOf = (k) => {
  const v = URLS.get(k);
  return v && Date.now() - v[1] < FRESH ? v[0] : undefined;
};
export async function signUrls(keys, online) {
  const need = keys.filter((k) => !urlOf(k));
  if (!need.length) return;
  if (!(isRemote && online)) {
    need.forEach((k) => URLS.set(k, ["/" + k, Date.now()]));
    return;
  }
  const { data, error } = await supabase.storage.from("reels").createSignedUrls(need, 4 * 3600);
  if (error) throw error;
  for (const d of data || []) if (d.signedUrl) URLS.set(d.path, [d.signedUrl, Date.now()]);
}

// ───────────── 별 — 누르면 바로 보이고, 0.6초 모아서 저장. 못 보낸 것은 이 기기에 남겼다가 다시 보낸다
const LEFT = "pick_unsent_";
const readLeft = (key) => {
  try {
    return JSON.parse(localStorage.getItem(LEFT + key) || "null") || {};
  } catch {
    return {};
  }
};
const writeLeft = (key, v) => {
  try {
    if (Object.keys(v).length) localStorage.setItem(LEFT + key, JSON.stringify(v));
    else localStorage.removeItem(LEFT + key);
  } catch {
    /* 자리가 없으면 이 화면이 떠 있는 동안만 */
  }
};

/** 한 코디의 별 → { get, star, ask, flush, close }. on({m, put, state}) — state = 'ok' | 'saving' | 'retry' */
export function openMarks(codi, online, on) {
  const key = markKey(codi);
  const empty = { m: {} };
  let server = empty;
  let left = readLeft(key);
  let timer = null;
  let job = null;
  let closed = false;
  let state = "ok";
  const tell = () => !closed && on({ m: newer(server.m, left), put: server.put || null, evo: server.evo || null, out: server.out || null, state });
  const read = async () => {
    server = await loadKey(key, online, empty);
    tell();
  };
  const send = async () => {
    clearTimeout(timer);
    timer = null;
    if (job) return job.then(() => (Object.keys(left).length ? send() : true));
    const batch = { ...left };
    if (!Object.keys(batch).length) return true;
    job = (async () => {
      state = "saving";
      tell();
      try {
        server = await changeKey(key, online, (v) => ({ ...v, m: newer(v.m, batch) }), empty);
        for (const [n, v] of Object.entries(batch)) if (left[n] === v) delete left[n];
        writeLeft(key, left);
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
  const offs = [onSettingsChange((k) => k === key && read().catch(() => {})), watchKeys([key], () => read().catch(() => {}), 4000)];
  const hide = () => document.visibilityState === "hidden" && send();
  document.addEventListener("visibilitychange", hide);
  if (Object.keys(left).length) timer = setTimeout(send, 600);
  return {
    read,
    star(n, yes) {
      left = { ...left, [n]: [yes ? 1 : 0, Date.now()] };
      writeLeft(key, left);
      if (!job) {
        clearTimeout(timer);
        timer = setTimeout(send, 600);
      } else job.then(() => !timer && (timer = setTimeout(send, 300)));
      tell();
    },
    /** 별을 먼저 다 보낸 뒤 PC 에 부탁 — 덜 보낸 채로 부탁하면 빠진 사진이 생긴다 */
    async ask(put) {
      if (!(await send()) || Object.keys(left).length) throw new Error("별을 아직 다 저장하지 못했어요. 잠깐 뒤에 다시 눌러 주세요.");
      server = await changeKey(key, online, (v) => ({ ...v, put }), empty);
      tell();
    },
    close() {
      closed = true;
      send();
      document.removeEventListener("visibilitychange", hide);
      offs.forEach((f) => f());
    },
  };
}

/** 저번에 못 보내고 닫힌 별 — 화면을 열 때 다시 보낸다 */
export function sendLeft(online) {
  let keys = [];
  try {
    keys = Object.keys(localStorage).filter((k) => k.startsWith(LEFT + "pickm_"));
  } catch {
    return;
  }
  for (const k of keys) {
    const key = k.slice(LEFT.length);
    const batch = readLeft(key);
    if (!Object.keys(batch).length) continue;
    changeKey(key, online, (v) => ({ ...v, m: newer(v.m, batch) }), { m: {} })
      .then(() => {
        const now = readLeft(key);
        for (const [n, v] of Object.entries(batch)) if (now[n]?.[1] === v[1]) delete now[n];
        writeLeft(key, now);
      })
      .catch(() => {});
  }
}
