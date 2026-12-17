// 1군 구도 · 이날 고정 (12/18) — 세원(방향성 창 전달): "우리 erp 촬영 관리 포즈판에 그날 코디 룩북 영상처럼 그날 촬영에 고정할 수 있게 만들어줘.
//   우리 1군 구도를 찾았잖아? 콤비 사진을 쭉 넣을거야. 일단 만들어줘. 사진은 내가 넣을게. 그리고 지금 지원이 촬영 만지고 있어서 잘 진행해줘 안날라가게."
//
// settings shoot_gungu {days: {'YYYY-MM-DD': {photos:[{id, key, cap, refId?}], done:{[코디 id]: [사진 id…]}, at}}}
//   촬영일(촬영 줄 on)마다 하나 — 룩북(lib/lookbook)과 같은 방식. 같은 날 촬영이 둘(모델 둘)이어도 그날 코디 전부에 든다.
//   넣는 곳 = 촬영 관리 › 촬영 날 창 › 포즈 판 머리(GunguBits.GunguBox). 보는 곳 = 촬영 시작(PoseRun.ShootRun) 코디마다 '1군 구도 · 고정'.
//   코디마다 찍었는지도 이 키 안 done 에 둔다 — 촬영 줄(shoot_days)·코디(shoot_codis)는 안 건드린다(지원이 촬영 화면을 쓰는 중이라 그 줄을 통째로 다시 쓰지 않게).
//   사진도 찍음도 다 빼면 그 날짜 줄을 지운다.
//   쓰기는 changeKey(조건부 쓰기) — 둘이 같이 고쳐도 서로 안 지운다. 바뀌면 방송·4초 확인으로 다른 화면도 다시 읽는다.
import { useCallback, useEffect, useState } from "react";
import { loadKey, changeKey, onSettingsChange, watchKeys } from "./shoot";

export const GUNGU_KEY = "shoot_gungu";
const FALLBACK = { days: {} };

/** 그날 1군 구도 {photos, done} (날짜가 없거나 비었으면 빈 것) */
export const gunguOf = (all, day) => {
  const g = (day && all?.days?.[day]) || {};
  return { photos: g.photos || [], done: g.done || {} };
};

/** 사진 더하기 — 같은 사진(key)이 이미 있으면 안 더한다. 순수 함수 */
export const addGungu = (g, list) => {
  const have = new Set(g.photos.map((p) => p.key));
  const more = list.filter((p) => p?.key && !have.has(p.key) && have.add(p.key));
  return { ...g, photos: [...g.photos, ...more] };
};

/** 사진 빼기 — 그 사진의 찍음 표시도 같이 */
export const dropGungu = (g, id) => {
  const done = {};
  for (const [cid, ids] of Object.entries(g.done || {})) {
    const left = ids.filter((x) => x !== id);
    if (left.length) done[cid] = left;
  }
  return { ...g, photos: g.photos.filter((p) => p.id !== id), done };
};

/** 설명 고치기 */
export const capGungu = (g, id, cap) => ({ ...g, photos: g.photos.map((p) => (p.id === id ? { ...p, cap } : p)) });

/** 순서 옮기기 — id 를 to 번째로 */
export const moveGungu = (g, id, to) => {
  const list = g.photos.filter((p) => p.id !== id);
  const p = g.photos.find((x) => x.id === id);
  if (!p) return g;
  list.splice(Math.max(0, Math.min(to, list.length)), 0, p);
  return { ...g, photos: list };
};

/** 이 코디에서 이 사진 찍음 켜고 끄기 */
export const flipGunguDone = (g, codiId, photoId) => {
  const mine = g.done?.[codiId] || [];
  const next = mine.includes(photoId) ? mine.filter((x) => x !== photoId) : [...mine, photoId];
  const done = { ...(g.done || {}) };
  if (next.length) done[codiId] = next;
  else delete done[codiId];
  return { ...g, done };
};

/** 이 코디 찍은 수 / 전체 */
export const gunguTally = (g, codiId) => {
  const ids = new Set(g.photos.map((p) => p.id));
  return { done: (g.done?.[codiId] || []).filter((x) => ids.has(x)).length, all: g.photos.length };
};

// 한 탭 안의 화면들(포즈 판 · 촬영 시작)이 같은 값을 본다
let cache = null;
const subs = new Set();
const share = (v) => {
  cache = v;
  subs.forEach((f) => f(v));
};
const readLocal = () => {
  try {
    return JSON.parse(localStorage.getItem("poclo_" + GUNGU_KEY) || "null") || FALLBACK;
  } catch {
    return FALLBACK;
  }
};

/** {all, change(day, fn)} — fn(그날 1군 구도) → 새 것. fn 은 여러 번 불릴 수 있다(조건부 쓰기 다시 하기) — 순수하게 */
export function useGungu(online) {
  const [all, setAll] = useState(() => cache || readLocal());
  useEffect(() => {
    subs.add(setAll);
    let alive = true;
    const pull = () =>
      loadKey(GUNGU_KEY, online, FALLBACK)
        .then((v) => alive && share(v))
        .catch(() => {});
    pull();
    const off = onSettingsChange((k) => k === GUNGU_KEY && pull());
    const stop = watchKeys([GUNGU_KEY], (k) => k === GUNGU_KEY && pull());
    return () => {
      alive = false;
      subs.delete(setAll);
      off();
      stop();
    };
  }, [online]);
  const change = useCallback(
    async (day, fn) => {
      if (!day) return;
      const at = new Date().toISOString();
      const apply = (v) => {
        const n = fn(gunguOf(v, day));
        const days = { ...(v?.days || {}) };
        const done = Object.fromEntries(Object.entries(n.done || {}).filter(([, ids]) => ids?.length));
        if (!(n.photos || []).length && !Object.keys(done).length) delete days[day];
        else days[day] = { photos: n.photos || [], done, at };
        return { ...(v || {}), days };
      };
      share(apply(cache || readLocal())); // 화면 먼저
      try {
        share(await changeKey(GUNGU_KEY, online, apply, FALLBACK));
      } catch (e) {
        loadKey(GUNGU_KEY, online, FALLBACK)
          .then(share)
          .catch(() => {});
        throw e;
      }
    },
    [online],
  );
  return { all, change };
}
