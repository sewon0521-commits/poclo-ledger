// 촬영 갈래 (2026-09-30) — 촬영 목록(동대문클릭처럼 상품 블록 → 코디) + 촬영 레퍼런스(착용샷 참고 사진).
//
// 세원: "노션에 주먹구구로 레퍼런스 모아서 촬영 때마다 보면서 하는데 힘들다. 딱 보고 '이 착용샷은 이 사진 보면서 찍겠구나' 하는 공간."
//       "나중에 신상마켓이랑 연동할 수 있게, 동대문클릭처럼 촬영 목록을."
// 예전 노션 흐름(9/6 구술): 샘플 요청 → 입고 → 샘플 픽(코디 짠 것) → 코디 촬영 관리(촬영 완료). 반납·보류.
//
// 저장 (settings, 모두 {items}):
//   shoot_items  상품 블록 [{id, name, vendor, place, kind, price, url, photo, status, shootDate, options, size, memo, createdAt}]
//   shoot_codis  코디      [{id, name, itemIds, refIds, shootDate, memo, done, createdAt}]
//   shoot_refs   레퍼런스  [{id, photo, folderId, cuts:[], place, shop, memo, createdAt}]  (shop = 사진을 가져온 쇼핑몰, 10/6)
//   shoot_tags   꼬리표    {clothes:[], cuts:[], cutSubs:{}, places:[], shops:[]}  (세원이 더하고 빼고 이름을 바꾼다 — 컷은 '컷 편집')
// 사진은 Storage 'reels' 버킷의 shoot/<id>.jpg (긴 변 1400).
// 신상마켓 링크(url)는 지금은 적어만 둔다 — 연동하면 이 칸에서 사진·이름·거래처·위치·가격을 채운다.

import { isRemote, supabase } from "./supabase";
import { DATED, safeSet } from "./localCache";
import { newId } from "./id";
import { pollEvery } from "./poll";
import { copyOf, loadRows, pushRows, seedRows, SPLIT } from "./rowStore";
import { guessMeasureCat } from "./measure";

export const DEFAULT_TAGS = {
  clothes: ["상의", "하의", "원피스·세트", "아우터", "신발·잡화"],
  cuts: ["전신 정면", "측면·뒷모습", "워킹", "앉은 컷", "상반신", "디테일", "거울 셀카", "소품·연출"],
  places: ["실내", "거리", "카페", "계단·벽"],
  shops: [], // 사진을 가져온 쇼핑몰 (10/6) — 레퍼런스의 shop
  cutSubs: {}, // 세부 컷 (10/7) {'거울 셀카': ['정면', '측면']} — 사진에는 '거울 셀카 › 정면'
};

// 컷 — '거울 셀카' 로 거르면 '거울 셀카 › 정면' 같은 세부 컷 사진까지 (components/CutBits.jsx)
export const CUT_SEP = " › ";
export const subsOf = (tags, top) => (top && tags?.cutSubs?.[top]) || [];
export const hasCut = (r, cut) => !cut || (r.cuts || []).some((c) => c === cut || c.startsWith(cut + CUT_SEP));
export const cutLabel = (c) => String(c || "").replace(CUT_SEP, "·");

/** 쇼핑몰 이름 목록 — 꼬리표에 있는 것 + 사진에 달린 것 (먼저 만든 순서) */
export const shopsOf = (tags, refs) => [...new Set([...(tags?.shops || []), ...(refs || []).map((r) => r.shop).filter(Boolean)])];

export const FIELD = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-600";
export const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : "");
/** 링크 칸 — https:// 없이 적어도 붙여 준다, 주소가 아니면 "" */
export const fixUrl = (u) => {
  const t = String(u || "").trim();
  if (!t) return "";
  try {
    return new URL(/^https?:\/\//i.test(t) ? t : "https://" + t).href;
  } catch {
    return "";
  }
};
export const won = (n) => (Number(n) ? Number(n).toLocaleString("ko-KR") + "원" : "");

const local = (key) => `poclo_${key}`;

// ---------------------------------------------------------------- 둘이 같이 쓰기 (10/14)
// 세원: "지원이랑 샘플 포장하는데 연동이 안 되는지 느린지 안 돼. 포장 완료나 거래처 반납을 한 명이 누르면 다른 쪽이 바로 보이게"
// 예전엔 ① 화면이 떠 있는 동안 서버를 다시 안 읽었고(탭을 다시 볼 때만) ② 둘이 거의 같이 누르면 읽기→쓰기 사이에 끼어 한쪽 것이 지워질 수 있었다.
//   · 쓸 때 updated_at 을 같이 쓰고, 읽은 뒤 그새 누가 썼으면(updated_at 이 다르면) 다시 읽어 다시 적용한다(최대 6번) — 동시에 눌러도 안 지워진다
//   · 쓰면 실시간 방송(broadcast — 표 설정이 필요 없다)으로 '이 키 바뀜'을 알린다 → 같은 화면을 보는 쪽이 그 키만 다시 읽는다
//   · 방송을 놓쳐도 화면이 떠 있는 동안 몇 초마다 updated_at 만(아주 작다) 보고 바뀌었으면 다시 읽는다(watchKeys)
const seen = {}; // key → 마지막으로 읽거나 쓴 updated_at
const me = newId("c");
let live = null;
const hearers = new Set();
function liveChannel() {
  if (live || !isRemote) return live;
  live = supabase
    .channel("poclo-settings", { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "changed" }, ({ payload }) => {
      if (!payload || payload.from === me) return;
      hearers.forEach((f) => f(payload.key, payload.at));
    })
    .subscribe();
  return live;
}
function announce(key, at) {
  try {
    liveChannel()?.send({ type: "broadcast", event: "changed", payload: { key, at, from: me } });
  } catch {
    /* 방송이 안 돼도 상대 화면이 몇 초 안에 알아서 다시 읽는다(watchKeys) */
  }
}
/** 다른 사람이 settings 키를 고치면 cb(key) — 끄는 함수를 돌려준다 */
export function onSettingsChange(cb) {
  liveChannel();
  hearers.add(cb);
  return () => hearers.delete(cb);
}
/** 화면이 떠 있는 동안 every ms 마다 keys 의 updated_at 만 본다 — 바뀌었으면 cb(key) */
export function watchKeys(keys, cb, every = 4000) {
  if (!isRemote) return () => {};
  let stop = false;
  // 앞 확인의 답이 와야 다음을 보낸다 — 서버가 느릴 때 4초마다 쌓여 통째로 멈췄다 (12/23, lib/poll.js)
  const tick = async () => {
    if (stop || document.visibilityState !== "visible") return;
    const { data, error } = await supabase.from("settings").select("key, updated_at").in("key", keys);
    if (stop) return;
    if (error) throw error;
    for (const r of data || []) {
      if (seen[r.key] && r.updated_at && !same(r.updated_at, seen[r.key])) {
        seen[r.key] = r.updated_at;
        cb(r.key, r.updated_at);
      } else if (!seen[r.key]) seen[r.key] = r.updated_at;
    }
  };
  const off = pollEvery(tick, every);
  return () => {
    stop = true;
    off();
  };
}
const same = (a, b) => a && b && Date.parse(a) === Date.parse(b);

export async function loadKey(key, online, fallback = { items: [] }) {
  return (await loadKeyAt(key, online, fallback)).value;
}

// 화면에 이미 들어간 값의 updated_at (읽어서 넣었거나 내가 써서 넣은 것) — 방송으로 온 시각이 이보다 이르면 다시 안 읽는다
const got = {};
const later = (a, b) => !!a && (!b || Date.parse(a) > Date.parse(b));

// 한 줄씩 저장하는 목록의 이 기기 사본 (12/24) — 화면을 열 때 사본에서 시작해 그 뒤에 바뀐 줄만 받는다.
// 2MB 라 저장할 때마다 쓰지 않고 잠잠해지면 한 번(창을 닫을 때도)
const seeded = new Set();
function seedFrom(key) {
  if (seeded.has(key)) return;
  seeded.add(key);
  try {
    seedRows(key, JSON.parse(localStorage.getItem(local(key)) || "null"));
  } catch {
    /* 사본이 없거나 깨졌으면 전부 받는다 */
  }
}
const copyLater = {};
const writeCopy = (key) => {
  clearTimeout(copyLater[key]);
  delete copyLater[key];
  const c = copyOf(key);
  if (c) safeSet(local(key), JSON.stringify(c));
};
if (typeof window !== "undefined") window.addEventListener("pagehide", () => Object.keys(copyLater).forEach(writeCopy));
function rowsIn(key, r) {
  if (later(r.at, seen[key]) || !seen[key]) seen[key] = r.at;
  if (later(r.at, got[key])) got[key] = r.at;
  clearTimeout(copyLater[key]);
  copyLater[key] = setTimeout(() => writeCopy(key), 3000);
  return r.value;
}

/** loadKey 와 같은데 { value, older, at } — older 면 이미 더 새 값을 갖고 있으니(늦게 온 답) 화면에 넣지 말 것 */
async function loadKeyAt(key, online, fallback = { items: [] }) {
  if (!(isRemote && online)) {
    try {
      return { value: JSON.parse(localStorage.getItem(local(key)) || "null") || fallback, older: false, at: null };
    } catch {
      return { value: fallback, older: false, at: null };
    }
  }
  if (SPLIT.has(key)) {
    // 한 줄씩 저장하는 목록 — 바뀐 줄만 받는다 (12/24, lib/rowStore.js). 서버가 아직 옛 방식이면 null → 아래 옛 방식
    seedFrom(key);
    const r = await loadRows(supabase, key);
    if (r) return { value: rowsIn(key, r), older: false, at: r.at };
  }
  const { data, error } = await supabase.from("settings").select("value, updated_at").eq("key", key).maybeSingle();
  if (error) throw error;
  // 읽기를 보낸 사이에 내가 더 새로 썼으면(답이 늦게 옴) 마지막 시각·이 기기 사본을 예전 값으로 되돌리지 않는다 (10/27)
  const older = !!(data?.updated_at && seen[key] && Date.parse(data.updated_at) < Date.parse(seen[key]));
  if (data?.updated_at && !older) {
    seen[key] = data.updated_at;
    if (later(data.updated_at, got[key])) got[key] = data.updated_at;
  }
  const v = data?.value || fallback;
  // 이 기기 사본 — 가득 차면 안 남긴다(서버엔 있다). 날짜별 사본(tracker_2026-10-23 …)은 아예 안 남긴다 — 하나에 400K 넘게 쌓여 로그인 자리까지 막았다 (11/14, lib/localCache.js)
  if (!older && !DATED.test(key)) safeSet(local(key), JSON.stringify(v));
  return { value: v, older, at: data?.updated_at || null };
}

// ---------------------------------------------------------------- 다시 읽기 한 줄로 (12/8)
// 세원: "ERP 렉 심하고 샘플 반납 막 사라지고" — 상대가 저장하면 방송 + 4초 확인이 **둘 다** 같은 키(shoot_items 약 1.6MB)를 다시 받았고,
// 빨리 여러 번 누르면 읽기가 여러 개 겹쳐 **늦게 온 예전 답이 화면을 되돌렸다**(방금 반납 완료로 옮긴 카드가 반납·결제 예정에 다시 뜨거나, 옮긴 게 안 보임).
//   · 키마다 읽기는 하나만 — 읽는 중에 또 바뀌었다는 소식이 오면 끝난 뒤 한 번 더 읽는다(그 사이 소식은 한 번으로 합침)
//   · 이미 화면에 든 값보다 이르거나 같은 소식이면 안 읽는다
//   · 늦게 온 예전 답(older)은 화면에 넣지 않는다 — 부르는 쪽이 r.older 를 보고 건너뛴다
const heard = {}; // key → 들은 가장 늦은 updated_at
const reading = {}; // key → { p, rerun, knew }
/** 서버 최신을 읽는다(같은 키 읽기는 합친다) → { value, older, skip } — skip·older 면 화면을 안 바꾼다 */
export function loadLatest(key, online, fallback = { items: [] }, at = null) {
  if (at && later(at, heard[key])) heard[key] = at;
  const job = reading[key];
  if (job) {
    // 읽기를 보낸 뒤에 생긴 변경일 수 있으면 끝나고 한 번 더
    if (!at || !job.knew || later(at, job.knew)) job.rerun = true;
    return job.p;
  }
  if (at && got[key] && !later(at, got[key])) return Promise.resolve({ skip: true, older: false, value: null, at });
  const j = { rerun: false, knew: null };
  j.p = (async () => {
    try {
      let r;
      for (let round = 0; round < 3; round++) {
        j.rerun = false;
        j.knew = heard[key] || null;
        r = await loadKeyAt(key, online, fallback);
        // 들은 것보다 이른 값이 왔으면(서버 복제가 늦음 등) 한 번 더
        if (!j.rerun && !(heard[key] && r.at && Date.parse(r.at) < Date.parse(heard[key]))) break;
      }
      return r;
    } finally {
      if (reading[key] === j) delete reading[key];
    }
  })();
  reading[key] = j;
  return j.p;
}

/** 서버 최신을 읽어 change(value) 로 바꿔 쓴다 (둘이 동시에 고쳐도 서로 안 지워지게 — 위 '둘이 같이 쓰기') */
// opt.mine = Set — 답을 못 받은 쓰기의 시각들. 다시 읽었더니 그 시각이면 그 쓰기는 들어간 것이라 또 적용하지 않는다 (12/23, lib/saveQueue 다시 보내기)
export async function changeKey(key, online, change, fallback = { items: [] }, opt = {}) {
  // 이 기기 저장 모드면 이게 진짜 장부라 그대로 쓰고, 공유 장부면 사본이라 자리가 없으면 안 남긴다(로그인 자리를 지키려고 — lib/localCache.js)
  const keep = (next) => {
    if (!(isRemote && online)) {
      try {
        localStorage.setItem(local(key), JSON.stringify(next));
      } catch {
        /* 무시 */
      }
    } else if (!DATED.test(key)) safeSet(local(key), JSON.stringify(next));
  };
  if (!(isRemote && online)) {
    const next = change(await loadKey(key, online, fallback));
    keep(next);
    return next;
  }
  if (SPLIT.has(key)) {
    seedFrom(key);
    const r = await pushRows(supabase, key, change, opt);
    if (r) {
      const v = rowsIn(key, r);
      announce(key, r.at);
      return v;
    }
  }
  for (let round = 0; round < 6; round++) {
    const { data, error } = await supabase.from("settings").select("value, updated_at").eq("key", key).maybeSingle();
    if (error) throw error;
    if (data && opt.mine && [...opt.mine].some((t) => same(t, data.updated_at))) {
      seen[key] = data.updated_at;
      got[key] = data.updated_at;
      keep(data.value);
      announce(key, data.updated_at);
      return data.value;
    }
    const next = change(data?.value || fallback);
    const at = new Date().toISOString();
    let ok = false;
    if (!data) {
      const { error: e } = await supabase.from("settings").insert({ key, value: next, updated_at: at });
      if (e && e.code !== "23505") throw e; // 23505 = 그새 누가 먼저 만듦 → 다시
      ok = !e;
    } else {
      // 읽은 뒤로 아무도 안 썼을 때만 쓴다
      const { data: rows, error: e } = await supabase.from("settings").update({ value: next, updated_at: at }).eq("key", key).eq("updated_at", data.updated_at).select("key");
      if (e) {
        opt.mine?.add(at);
        throw e;
      }
      ok = (rows || []).length > 0;
    }
    if (ok) {
      seen[key] = at;
      got[key] = at;
      keep(next);
      announce(key, at);
      return next;
    }
    await new Promise((r) => setTimeout(r, 60 + Math.random() * 200));
  }
  throw new Error("둘이 동시에 고치는 중이라 저장이 밀렸어요. 한 번 더 눌러 주세요.");
}

/** 목록 한 줄 넣기/고치기 · 지우기 */
export const upsert = (item) => (v) => {
  const items = v.items || [];
  return { ...v, items: items.some((x) => x.id === item.id) ? items.map((x) => (x.id === item.id ? { ...x, ...item } : x)) : [item, ...items] };
};
export const remove = (id) => (v) => ({ ...v, items: (v.items || []).filter((x) => x.id !== id) });

/** 사진 줄여서 보관 → 보관 이름 */
// opt.edge = 긴 변(기본 1400) · opt.tallWidth = 세로로 아주 긴 안내 이미지(높이 > 폭 × 2.5)는 긴 변 대신 폭만 이만큼까지
//   (10/27 촬영 가이드 1080×5564 — 긴 변 1600 으로 줄이면 폭 311px 이라 글씨를 못 읽는다)
export async function putPhoto(file, online, opt = {}) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error(`${file.name || "사진"} 을(를) 열지 못했어요.`));
      i.src = url;
    });
    const tall = opt.tallWidth && img.naturalHeight > img.naturalWidth * 2.5;
    const s = tall ? Math.min(1, opt.tallWidth / img.naturalWidth) : Math.min(1, (opt.edge || 1400) / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    const key = `shoot/${newId("s")}.jpg`;
    if (!(isRemote && online)) return null;
    const { error } = await supabase.storage.from("reels").upload(key, blob, { upsert: true, contentType: "image/jpeg" });
    if (error) throw new Error(`사진을 보관하지 못했어요 (${error.message}).`);
    return key;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 보관 이름들 → 볼 수 있는 주소 (4시간) */
export async function photoUrls(keys, online) {
  if (!(isRemote && online) || !keys.length) return {};
  const { data } = await supabase.storage.from("reels").createSignedUrls(keys, 60 * 60 * 4);
  return Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

// ---------------------------------------------------------------- 코디 이름 (10/11)
//
// 세원: "코디 이름을 '이름 없는 코디' 말고 기모면모달보트넥언발긴팔티 + 로이 하이넥 집업 + 쭈리 라운드 팬츠 이런 식으로. 파일 만들 때도 이렇게 만드는데
// 촬영을 다 진행하면 각 상품명 뒤에 어떤 색상 촬영했는지 쓰거든? 그것도 최적화." — 촬영본 폴더 이름이 '260828_나그랑Y(라이트블루) + 마카롱9031(블랙S)'.
// codi.name = 직접 지은 이름(비면 상품 이름으로), codi.colors = {상품 id: [찍은 색상…]} — 한 상품을 두 색으로 찍으면 '소프트유넥(차콜) + 소프트유넥(레드)'.

export const NONAME = "이름 없는 코디";
/** 상품의 색상 글 → 낱낱 ('블랙, 아이보리' → [블랙, 아이보리]) */
export const colorList = (x) =>
  String(x?.colors || "")
    .split(/[,/·\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
// 코디에서 고를 옵션(색) (12/18 세원: "코디 만들 때부터 상품만 선택하지 말고 옵션까지 선택할 수 있게 — 그게 촬영 관리로 넘어오면
//  그날 코디에 쫙 들어와 있는 거 파일명 똑같이 해서 파일 만들어 줘") → 코디의 colors {상품 id: [색]} 에 미리 담는다(촬영 끝 색 고르기와 같은 칸).
// 입고된 색상(arrivedOpts — 샘플로 실제 온 색)을 먼저, 그다음 거래처 색상(colors). 'Free'·'240'·'S~L' 같은 사이즈 글자는 뺀다.
const SIZE_LIKE = /^(free|f|프리|원사이즈|one ?size|x{0,3}[sml]|x{1,3}l|\d{2,3}(\s*[~-]\s*\d{2,3})?|[sml]\s*[~-]\s*x{0,2}[sml])$/i;
const optSplit = (t) =>
  String(t || "")
    .split(/[,/·\n]+/)
    .map((s) => s.trim())
    .filter((s) => s && !SIZE_LIKE.test(s));
export function codiOpts(x) {
  const arrived = [...new Set(optSplit(x?.arrivedOpts))];
  const all = [...new Set([...arrived, ...optSplit(x?.colors)])];
  return { arrived, all };
}
/** 상품을 코디에 넣을 때 미리 골라 줄 옵션 — 고를 게 하나뿐이면 그것 */
export function autoOpt(x) {
  const { arrived, all } = codiOpts(x);
  if (arrived.length === 1) return [arrived[0]];
  if (!arrived.length && all.length === 1) return [all[0]];
  return [];
}
/** 옵션(색)을 아직 안 고른 코디 상품 */
export const codiNoOpt = (c, items) => codiItems(c, items).filter((x) => !(c?.colors?.[x.id] || []).filter(Boolean).length);
// 코디 안 상품 순서 (10/12 세원: "이름을 이너, 상의, 아우터, 하의, 신발, 가방, 기타 이 순서대로")
// 원피스·세트는 상의 다음(위에 아우터를 걸치니까). 같은 자리끼리는 코디에 넣은 순서 그대로
export const WEAR_ORDER = ["이너", "상의", "원피스·세트", "아우터", "하의", "신발", "가방", "기타"];
const INNER = /나시|캐미|민소매|슬리브리스|뷔스티에|(?<!자)이너|탱크|브라렛/;
const BAG = /가방|백$|백\s|크로스백|숄더백|토트|에코백|파우치|클러치/;
const OUTER = /자켓|재킷|코트|점퍼|야상|패딩|바람막이|트렌치|블레이저|무스탕/;
/** 상품이 코디에서 어느 자리인지 — 종류(kind)를 먼저, 없으면 이름으로 짐작 */
export function wearPart(x) {
  const k = x?.kind || "";
  const t = `${x?.name || ""} ${x?.fullName || ""}`.toLowerCase();
  if (WEAR_ORDER.includes(k) && k !== "상의") return k;
  if (k === "상의") return INNER.test(t) ? "이너" : "상의";
  if (k === "하의") return "하의";
  const g = guessMeasureCat(x);
  if (g === "shoes") return "신발";
  if (g === "set") return "원피스·세트";
  if (g === "etc" || k === "신발·잡화") return BAG.test(t) ? "가방" : "기타";
  if (g === "sleeveless") return "이너";
  if (g === "bottom" || g === "skirt") return "하의";
  return OUTER.test(t) ? "아우터" : "상의";
}
/** 코디 상품 — 입는 순서로 */
export function codiItems(c, items) {
  return (c?.itemIds || [])
    .map((id) => (items || []).find((x) => x.id === id))
    .filter(Boolean)
    .map((x, i) => ({ x, i, r: WEAR_ORDER.indexOf(wearPart(x)) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((o) => o.x);
}
/** 코디 조각 — 상품명(색상), 입는 순서로 */
export function codiParts(c, items) {
  return codiItems(c, items)
    .flatMap((x) => {
      const cs = (c.colors?.[x.id] || []).filter(Boolean);
      return cs.length ? cs.map((col) => `${x.name}(${col})`) : [x.name];
    });
}
export const codiAuto = (c, items) => codiParts(c, items).join(" + ");
/** 보이는 코디 이름 — 직접 지은 이름이 없으면 상품 이름들로 */
export const codiName = (c, items) => (c?.name && c.name !== NONAME ? c.name : codiAuto(c, items) || NONAME);
/** 촬영본 폴더·파일 이름 — '261011_상품(색상) + 상품(색상)' */
export function codiFileName(c, items) {
  const on = String(c?.doneOn || c?.shootDate || "").replace(/-/g, "").slice(2);
  return (on ? on + "_" : "") + codiParts(c, items).join(" + ");
}
