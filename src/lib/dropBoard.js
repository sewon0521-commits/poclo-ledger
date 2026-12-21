// 드랍 보드 (2026-12-21) — 촬영 › 드랍 보드 (components/DropBoard.jsx)
// 세원(12/21 02시): "블럭으로 움직일 수 있게 만들어봐봐 아니면 ERP에 보드 만들어."
//   · 칸 = 드랍 날짜(일·월·화 18:00, 이번 주 + 앞으로 2주) + '날짜 미정'. 지난 날은 접어 둔다.
//   · 카드 = 신상 관리 › 코디(shoot_codis) 하나 — 대표 사진 · 옷 이름 · 모델 · 새 상품 수 · 판매가 빈칸 수.
//   · 칸 안 위 → 아래 = 등록 순서. 맨 아래 카드가 마지막에 등록돼 카페24 목록 맨 위에 온다.
//   · ★ 메인은 날짜마다 하나, 날짜마다 메모 한 줄.
// 저장: settings drop_board {days:[{date, codis:[코디 id…], main: id|null, memo}], undated:[id…], models:{코디 id: '주현'}}
//   다른 창(총괄매니저·상품등록)은 읽기만 한다. 이 보드에서 카페24 등록·진열이 일어나지 않는다.
//   쓰기는 lib/shoot changeKey(updated_at 조건부) — 아래 바꾸기 함수는 여러 번 불릴 수 있어 순수하게 둔다.
// 모델: 보드의 models 가 먼저, 없으면 같은 촬영일의 촬영 관리(shoot_days) models(성 떼고 — 김태은 → 태은).
//   12/18 촬영은 shoot_days models 가 비어 있어 보드 models 로 '주현'을 적어 둔다.

// 12/21 오후 (세원 "드랍보드를 우리 사진도 넣어줄 수 있어? 헷갈려." — 총괄매니저 창 전달)
//   우리 사진 = settings drop_board_photos {at, by, codis: {코디 id: {src, folder, fuzzy, counts:{raw, acut, bj}, paths:[…], sig}}}
//     poclo-cafe24/drop_photos.py 가 촬영 폴더에서 4장(보정본 → A컷 → 원본 고르게)을 골라 reels 버킷 dropboard/… 에 올린다. 이 화면은 읽기만.
//   취소 = drop_board.canceled [{id, on, why, was:[예전 날짜 | 'undated']}] — 보드·'안 놓은 코디'에서 빠진다. 되살리면 예전 날짜(오늘 이후면) 또는 날짜 미정으로.
export const KEY = "drop_board";
export const PHOTOS_KEY = "drop_board_photos";
export const EMPTY = { days: [], undated: [], models: {}, canceled: [] };
export const UNDATED = "undated";
export const TRAY = "tray";

const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayYmd = () => ymd(new Date());
const at0 = (s) => new Date(`${s}T00:00:00`);
export const addDays = (s, n) => {
  const d = at0(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
/** 그 날이 든 주의 일요일 */
export const weekOf = (s) => addDays(s, -at0(s).getDay());
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
export const dow = (s) => DOW[at0(s).getDay()];
export const dayLabel = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))} (${dow(s)})`;
/** 오늘부터 며칠 뒤 */
export const daysUntil = (s, today) => Math.round((at0(s) - at0(today)) / 86400000);

/** 드랍 날짜 칸 — 이번 주(일요일 시작)부터 weeks 주, 일·월·화 */
export function dropDates(today, weeks = 3) {
  const sun = weekOf(today);
  const out = [];
  for (let w = 0; w < weeks; w++) for (const k of [0, 1, 2]) out.push(addDays(sun, w * 7 + k));
  return out;
}

/** 취소 목록 모양 맞추기 — id 있는 것만, 같은 id 는 먼저 것 */
function normCanceled(list) {
  const ids = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x === "object" && x.id && !ids.has(x.id) && ids.add(x.id))
    .map((x) => ({ ...x, id: String(x.id), on: String(x.on || ""), why: String(x.why || ""), was: Array.isArray(x.was) ? x.was.filter(Boolean).map(String) : [] }));
}

/** 읽은 값을 모양에 맞춘다 — 한 코디는 보드에 한 번만(먼저 나온 자리), 취소한 코디는 보드에 안 둔다 */
export function normBoard(v) {
  const canceled = normCanceled(v?.canceled);
  const seen = new Set(canceled.map((x) => x.id));
  const uniq = (list) => (Array.isArray(list) ? list : []).filter((id) => id && !seen.has(id) && seen.add(id));
  const days = (Array.isArray(v?.days) ? v.days : [])
    .filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.date || ""))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => {
      const codis = uniq(x.codis);
      return { date: x.date, codis, main: codis.includes(x.main) ? x.main : null, memo: String(x.memo || "") };
    });
  const undated = uniq(v?.undated);
  const models = v?.models && typeof v.models === "object" ? { ...v.models } : {};
  return { ...(v || {}), days, undated, models, canceled };
}
export const canceledIds = (board) => new Set((board.canceled || []).map((x) => x.id));

/** 코디가 보드 어디에 있나 → 'YYYY-MM-DD' | 'undated' | null */
export function whereIs(board, id) {
  for (const x of board.days) if (x.codis.includes(id)) return x.date;
  return board.undated.includes(id) ? UNDATED : null;
}
export const onBoard = (board) => new Set([...board.days.flatMap((x) => x.codis), ...board.undated]);

const tidy = (days) => days.filter((x) => x.codis.length || x.main || x.memo).sort((a, b) => a.date.localeCompare(b.date));
const withDay = (days, date) => (days.some((x) => x.date === date) ? days : [...days, { date, codis: [], main: null, memo: "" }]);

/** 코디 옮기기 — to = 날짜 | 'undated' | 'tray'(보드에서 빼기), before = 그 칸에서 이 코디 앞에(없으면 맨 아래) */
export const moveCodi = (id, to, before = null) => (v) => {
  const b = normBoard(v);
  const fromDay = b.days.find((x) => x.codis.includes(id));
  const wasMain = !!fromDay && fromDay.main === id;
  let days = b.days.map((x) => (x.codis.includes(id) ? { ...x, codis: x.codis.filter((c) => c !== id), main: x.main === id ? null : x.main } : x));
  let undated = b.undated.filter((c) => c !== id);
  const put = (list) => {
    const at = before && before !== id ? list.indexOf(before) : -1;
    return at < 0 ? [...list, id] : [...list.slice(0, at), id, ...list.slice(at)];
  };
  if (to === UNDATED) undated = put(undated);
  else if (to && to !== TRAY) {
    days = withDay(days, to).map((x) => (x.date === to ? { ...x, codis: put(x.codis), main: x.main || (wasMain ? id : null) } : x));
  }
  return { ...b, days: tidy(days), undated };
};

/** 코디 취소 — 보드에서 빼고 canceled 에 {id, on, why, was:[예전 자리]} (이미 취소면 그대로) */
export const cancelCodi = (id, why, today) => (v) => {
  const b = normBoard(v);
  if (b.canceled.some((x) => x.id === id)) return b;
  const at = whereIs(b, id);
  const days = b.days.map((x) => (x.codis.includes(id) ? { ...x, codis: x.codis.filter((c) => c !== id), main: x.main === id ? null : x.main } : x));
  return {
    ...b,
    days: tidy(days),
    undated: b.undated.filter((c) => c !== id),
    canceled: [...b.canceled, { id, on: today, why: String(why || "").trim(), was: at ? [at] : [] }],
  };
};

/** 되살리기 — canceled 에서 빼고 예전 날짜(오늘 이후)면 그 날 맨 아래, 아니면 날짜 미정 */
export const restoreCodi = (id, today) => (v) => {
  const b = normBoard(v);
  const it = b.canceled.find((x) => x.id === id);
  if (!it) return b;
  const back = { ...b, canceled: b.canceled.filter((x) => x.id !== id) };
  const date = it.was.find((x) => /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= today);
  return moveCodi(id, date || UNDATED)(back);
};

/** ★ 메인 — 날짜마다 하나, 같은 걸 누르면 끈다 */
export const toggleMain = (date, id) => (v) => {
  const b = normBoard(v);
  return { ...b, days: b.days.map((x) => (x.date === date ? { ...x, main: x.main === id ? null : x.codis.includes(id) ? id : x.main } : x)) };
};

export const setMemo = (date, memo) => (v) => {
  const b = normBoard(v);
  return { ...b, days: tidy(withDay(b.days, date).map((x) => (x.date === date ? { ...x, memo: String(memo || "").trim() } : x))) };
};

/** 모델 고치기 — 빈 글이면 보드에서 지워 촬영 관리 값으로 */
export const setModel = (id, name) => (v) => {
  const b = normBoard(v);
  const models = { ...b.models };
  if (name) models[id] = name;
  else delete models[id];
  return { ...b, models };
};

// ---------------------------------------------------------------- 카드에 보이는 것
/** 김태은 → 태은 (세 글자 한글 이름만 성을 뗀다) */
export const shortModel = (n) => {
  const s = String(n || "").trim();
  return /^[가-힣]{3}$/.test(s) ? s.slice(1) : s;
};
/** 촬영일 → 모델들 (촬영 관리 shoot_days) */
export function modelsByDate(shootDays) {
  const m = {};
  for (const x of shootDays || []) {
    if (!x?.on) continue;
    const names = (x.models || []).map(shortModel).filter(Boolean);
    if (names.length) m[x.on] = [...new Set([...(m[x.on] || []), ...names])];
  }
  return m;
}
export const autoModel = (c, byDate) => (byDate[c?.shootDate] || []).join("·");
export const modelOf = (c, board, byDate) => board.models[c?.id] || autoModel(c, byDate);

/** 카드 숫자 — 새 상품 = 카페24 번호가 없는 상품, 판매가 빈칸 = 새 상품 중 판매가가 없는 것 */
export function codiStats(its) {
  const fresh = its.filter((x) => !x.c24No);
  return { fresh: fresh.length, noPrice: fresh.filter((x) => !Number(x.sellPrice)).length };
}

/** 보이는 옷 이름 — 우리 상품명이 있으면 머리표·(Ncolor) 떼고, 없으면 신상 관리 상품명 */
export const itemLabel = (x) =>
  String(x?.pocloName || "")
    .replace(/^\s*\[[^\]]*\]\s*/, "")
    .replace(/\s*\((\d+\s*colou?r|one\s*colou?r)\)\s*$/i, "")
    .trim() || x?.name || "";

/** 코디 촬영 날짜(없으면 만든 날) */
export const codiDate = (c) => c?.shootDate || c?.codiOn || (c?.createdAt ? ymd(new Date(c.createdAt)) : "");

// ---------------------------------------------------------------- 계획 보기 (12/21 저녁 — 세원 "드랍보드 너가 html 만들어준것처럼 디벨롭가능해? 이게 더 가독성이 좋아.")
// 총괄매니저 '드랍 계획' HTML(poclo-cafe24/확인판/드랍계획_보드기준_*.html, 만드는 코드 drop_html4.py)과 같은 셈:
//   상품마다 꼬리표 — new 새 상품(판매가·실측 있나) · before 앞 코디에 먼저 나옴 · old 판매 중(카페24 번호 있음 → 사진만 더함) · acc 잡화(등록은 따로)
//   보드 순서(날짜 순 → 날짜 미정)로 처음 나온 자리가 '등록하는 자리'. 날짜의 새 상품 수 = new 만(잡화·먼저 나온 것·판매 중 빼고).
export const ACC_KIND = "신발·잡화";
const ORDER = { new: 0, before: 1, old: 2, acc: 3 };
/** 실측 칸에 값이 하나라도 있나 */
export const hasMeasure = (x) => Object.values(x?.measure?.v || {}).some((r) => Object.values(r || {}).some((v) => String(v ?? "").trim()));
/** 상품 상태 → { codis: {코디 id: [{x, st, first}]}, days: {날짜|'undated': {fresh, noPrice, noMeasure}} } — itemsOf(코디 id) = 그 코디 상품들 */
export function planOf(board, itemsOf) {
  const seen = new Map(); // 상품 id → {col, n}
  const codis = {};
  const days = {};
  const cols = [...board.days.map((x) => [x.date, x.codis]), [UNDATED, board.undated]];
  for (const [col, list] of cols) {
    const s = { fresh: 0, noPrice: 0, noMeasure: 0 };
    list.forEach((id, i) => {
      const rows = [];
      const mine = new Set();
      for (const x of itemsOf(id) || []) {
        if (!x?.id || mine.has(x.id)) continue;
        mine.add(x.id);
        const first = seen.get(x.id) || null;
        const st = x.c24No ? "old" : x.kind === ACC_KIND ? "acc" : first ? "before" : "new";
        if (!first) seen.set(x.id, { col, n: i + 1 });
        if (st === "new") {
          s.fresh += 1;
          if (!Number(x.sellPrice)) s.noPrice += 1;
          if (!hasMeasure(x)) s.noMeasure += 1;
        }
        const where = first && (first.col === col ? `${first.n}번 코디에 먼저` : `${first.col === UNDATED ? "날짜 미정" : dayLabel(first.col)}에 먼저 등록`);
        rows.push({ x, st, first: where || "" });
      }
      codis[id] = rows
        .map((r, k) => [r, k])
        .sort((a, b) => ORDER[a[0].st] - ORDER[b[0].st] || a[1] - b[1])
        .map(([r]) => r);
    });
    days[col] = s;
  }
  return { codis, days };
}
/** 요약 줄에 쓰는 코디 이름 — 첫 새 상품 이름 + ' 코디' */
export const codiShort = (rows) => {
  const r = (rows || []).find((y) => y.st === "new");
  return `${r ? itemLabel(r.x) : "기존 상품"} 코디`;
};
/** 촬영 폴더 이름 '261204_이름(색) + 이름(색)' → {이름: 색} (색 안에 괄호가 또 있어도) */
export function folderColors(folder) {
  const m = {};
  for (const part of String(folder || "").replace(/^\d{6}_/, "").split(" + ")) {
    const t = part.trim();
    if (!t.endsWith(")")) continue;
    let depth = 0;
    for (let i = t.length - 1; i >= 0; i--) {
      if (t[i] === ")") depth += 1;
      else if (t[i] === "(" && --depth === 0) {
        m[t.slice(0, i).trim()] = t.slice(i + 1, -1).trim();
        break;
      }
    }
  }
  return m;
}
