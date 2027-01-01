// 촬영 › 드랍 보드 (2026-12-21) — 규칙·저장 모양은 lib/dropBoard.js 머리말
// 끌기: 마우스는 카드 아무 곳이나(단추·고르기 칸 빼고) 5px 넘게 움직이면 시작, 폰은 카드를 0.4초 꾹 누르면 시작(12/26 — 세원 "폰에서도 꾹눌러서 드래그 되게").
//   꾹 누르기 전에 10px 넘게 움직이면 보통 화면 밀기, 짧게 누르면 사진 크게 보기. 들었다 제자리에 놓으면 아무것도 안 바뀐다.
//   놓을 자리 = 손가락이 든 칸(날짜 칸은 카드 격자 — 같은 줄이면 카드 가운데 왼쪽이면 그 앞, 세로 칸은 카드 중간선 위면 그 앞)
//   또는 위 날짜 칩(그 날 맨 뒤로). 화면 끝 70px 안이면 저절로 내려간다.
// 저장: 누르면 내 화면 먼저 바꾸고(낙관적) changeKey(updated_at 조건부)를 하나씩 차례로 — 다 끝나면 서버 최신으로 맞춘다.
//   다른 창·다른 사람이 고치면 방송 + 4초 확인으로 다시 읽는다(끄는 중·저장 중이면 끝난 뒤).
// 우리 사진(12/21): drop_board_photos 가 있으면 카드에 사진 석 장 크게(넷째는 +1) + '원본·A컷·보정본 몇 장 · 위 사진 = …' · fuzzy 면 촬영 폴더 이름 경고.
//   없으면 ERP 상품 사진. 사진 주소는 reels 버킷 서명(4시간) → 3시간 반마다 다시 받는다.
//   크게 보기는 맨 위(DropBoard)에서 그린다 — 카드 안에 두면 포털 안 누르기가 카드의 끌기로 번진다.
// 취소(12/21): 옮기기 고르기 '이 코디 취소…'(이유 한 줄) → 오른쪽 '취소한 코디' 칸, 되살리기 = 예전 날짜(오늘 이후) 또는 날짜 미정.
// 계획 보기(12/21 저녁 — 세원 "드랍보드 너가 html 만들어준것처럼 디벨롭가능해? 이게 더 가독성이 좋아."):
//   총괄매니저 '드랍 계획' HTML 모양 — 머리(마지막 변경 · 새 상품 모두 · 날짜별 한 줄) · 날짜 칩 줄(위에 붙음, 끌어다 놓기도) ·
//   주 묶음 → 날짜 칸(가로로 넓게, 카드 격자) · 카드 = 'n/N 등록' · 모델 · ★ · 보정 · 사진 · 사진 상태 · 상품 줄(작은 사진 · 이름(색) · 꼬리표).
//   꼬리표 셈은 lib/dropBoard planOf. '안 놓은 코디'·'취소한 코디'는 예전처럼 작은 카드로 오른쪽(좁은 화면은 아래).
// 상품 창(1/1 세원 "드랍 보드에서도 상품 클릭하면 신상관리에서 보여지는게 보여졌으면, 당연히 연동가능하게"): 상품 줄을 누르면 신상 관리와 같은 창
//   (ShootItems ItemWindow) — 같은 목록에 저장하니 판매가·실측을 넣으면 보드 꼬리표도 바로 바뀐다. 카드를 끄는 데는 그대로 쓰게 단추 대신 role="button".
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Star, ChevronDown, ChevronRight, Loader2, Plus, X, ArrowUpDown, Maximize2, RotateCcw, AlertTriangle } from "lucide-react";
import { loadKey, loadLatest, changeKey, onSettingsChange, watchKeys, codiItems, wearPart, photoUrls, NONAME, md } from "../lib/shoot.js";
import * as B from "../lib/dropBoard.js";
import { Photo } from "./ShootBits.jsx";
import { BigSlides } from "./ContentBits.jsx";
import { ItemWindow } from "./ShootItems.jsx";

const DAYS_KEY = "shoot_days";
const RECENT = 30; // '안 놓은 코디'는 최근 30일 촬영만 — 그 앞은 '예전 코디까지'
const isHttp = (u) => /^https?:\/\//.test(u || "");
const srcOf = (x, urls) => urls?.[x.photo] || x.photoUrl || (isHttp(x.photo) ? x.photo : "") || (x.photos || []).find(isHttp) || "";
/** 대표 사진 — 아우터가 있으면 아우터, 아니면 사진 있는 첫 상품 */
function coverOf(its, urls) {
  const pick = its.find((x) => wearPart(x) === "아우터" && srcOf(x, urls)) || its.find((x) => srcOf(x, urls));
  return pick ? srcOf(pick, urls) : "";
}
const PHOTOS_EMPTY = { codis: {} };
const RESIGN_MS = 3.5 * 60 * 60 * 1000; // 서명 주소는 4시간 — 그 전에 다시
const isDirect = (p) => /^(https?:|data:|blob:)/.test(p || "");
/** 사진 고른 곳 → 그 곳 장 수 (drop_photos counts: bj 보정본 · acut A컷 · raw 원본) */
const SRC_COUNT = { 보정본: "bj", A컷: "acut", "원본 참고": "raw" };
const SRC_TONE = { 보정본: "bg-emerald-50 text-emerald-700", A컷: "bg-sky-50 text-sky-700" };
const SRC_SAY = { 보정본: "보정본", A컷: "A컷", "원본 참고": "원본에서 고른 참고 컷" };
function oursOf(p, purls) {
  if (!p || !Array.isArray(p.paths)) return null;
  const urls = p.paths.map((x) => (isDirect(x) ? x : purls[x])).filter(Boolean);
  if (!urls.length) return null;
  const src = String(p.src || "");
  const counts = p.counts || {};
  const n = counts[SRC_COUNT[src]];
  const folder = String(p.folder || "");
  const tip = [
    folder && `촬영 폴더: ${folder}`,
    `보정본 ${counts.bj ?? "?"} · A컷 ${counts.acut ?? "?"} · 원본 ${counts.raw ?? "?"} · 보드에 ${p.paths.length}장`,
    p.fuzzy && "촬영 폴더 이름이 코디와 조금 달라요(옷이 조금 다를 수 있음)",
  ]
    .filter(Boolean)
    .join("\n");
  return { urls, src, n: Number.isFinite(n) ? n : null, fuzzy: !!p.fuzzy, tip, counts, folder };
}
const weekName = (sun, today) => {
  const n = Math.round(B.daysUntil(sun, B.weekOf(today)) / 7);
  return n === 0 ? "이번 주" : n === 1 ? "다음 주" : `${n}주 뒤`;
};
const won = (v) => `${Number(v).toLocaleString("ko-KR")}원`;
/** 'M/D HH:MM' (이 기기 시각) */
const stamp = (iso) => {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${t.getMonth() + 1}/${t.getDate()} ${p(t.getHours())}:${p(t.getMinutes())}`;
};
const secId = (k) => `drop-${k}`;

// 폰 꾹 누르기(이벤트 달력 lib/barDrag.js 와 같은 값)
const HOLD = 400;
const SLOP_TOUCH = 10;

export default function DropBoard({ d, online, vendors = [], onVendor }) {
  const today = B.todayYmd();
  const [board, setBoardState] = useState(() => B.normBoard(B.EMPTY));
  const boardRef = useRef(board);
  const setBoard = (b) => {
    boardRef.current = b;
    setBoardState(b);
  };
  const [boardAt, setBoardAt] = useState(null); // 보드 마지막 변경(서버 updated_at)
  const [days, setDays] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [weeks, setWeeks] = useState(3);
  const [pastOpen, setPastOpen] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const [photos, setPhotos] = useState(PHOTOS_EMPTY);
  const [purls, setPurls] = useState({});
  const purlsRef = useRef({});
  const [view, setView] = useState(null); // {urls, at} 크게 보기
  const [cancelOpen, setCancelOpen] = useState(false);
  const [item, setItem] = useState(null); // 누른 상품 — 신상 관리 창

  const onlineRef = useRef(online);
  const pending = useRef(0); // 보내는 중인 저장 수
  const chain = useRef(Promise.resolve());
  const dragging = useRef(false);
  const dirty = useRef(false); // 끄는 중·저장 중에 바뀌었다는 소식이 왔다 → 끝난 뒤 다시 읽기
  const dropAt = useRef(0); // 마지막으로 끌어 놓은 때 — 바로 뒤 누르기(크게 보기)는 끌기 끝이라 무시

  // ---------------------------------------------------------------- 읽기
  useEffect(() => {
    let off = false;
    Promise.all([loadLatest(B.KEY, online, B.EMPTY), loadKey(DAYS_KEY, online, { items: [] }), loadKey(B.PHOTOS_KEY, online, PHOTOS_EMPTY).catch(() => PHOTOS_EMPTY)])
      .then(([r, sd, ph]) => {
        if (off) return;
        setBoard(B.normBoard(r?.value || B.EMPTY));
        setBoardAt(r?.at || null);
        setDays(sd?.items || []);
        setPhotos(ph?.codis ? ph : PHOTOS_EMPTY);
        setLoaded(true);
      })
      .catch((e) => {
        if (off) return;
        setErr(`드랍 보드를 읽지 못했어요 (${e.message}). 새로고침해 주세요.`);
        setLoaded(true);
      });
    return () => {
      off = true;
    };
  }, [online]);

  const reload = async (key, at) => {
    if (key === B.KEY) {
      if (dragging.current || pending.current) {
        dirty.current = true;
        return;
      }
      const r = await loadLatest(B.KEY, onlineRef.current, B.EMPTY, at);
      if (r.skip || r.older || dragging.current || pending.current) return;
      setBoard(B.normBoard(r.value));
      if (r.at || at) setBoardAt(r.at || at);
    } else if (key === DAYS_KEY) {
      const r = await loadLatest(DAYS_KEY, onlineRef.current, { items: [] }, at);
      if (!r.skip && !r.older) setDays(r.value?.items || []);
    } else if (key === B.PHOTOS_KEY) {
      const r = await loadLatest(B.PHOTOS_KEY, onlineRef.current, PHOTOS_EMPTY, at);
      if (!r.skip && !r.older && r.value?.codis) setPhotos(r.value);
    }
  };
  const reloadRef = useRef(reload);
  useEffect(() => {
    const hear = (k, at) => {
      if (k === B.KEY || k === DAYS_KEY || k === B.PHOTOS_KEY) reloadRef.current(k, at).catch(() => {});
    };
    const a = onSettingsChange(hear);
    const b = watchKeys([B.KEY, DAYS_KEY, B.PHOTOS_KEY], hear);
    return () => {
      a();
      b();
    };
  }, []);
  // 우리 사진 주소 — 보관 이름(reels 버킷)마다 서명 주소. 새 이름만 받고, 3시간 반마다 전부 다시(서명은 4시간)
  const sign = async (keys) => {
    const got = {};
    for (let i = 0; i < keys.length; i += 300) {
      const part = keys.slice(i, i + 300);
      const m = await photoUrls(part, online).catch(() => ({}));
      for (const k of part) got[k] = m[k] || "";
    }
    return got;
  };
  const signRef = useRef(sign);
  useLayoutEffect(() => {
    signRef.current = sign;
  });
  useEffect(() => {
    const all = new Set();
    for (const p of Object.values(photos.codis || {})) for (const k of p?.paths || []) if (k && !isDirect(k)) all.add(k);
    const need = [...all].filter((k) => !purlsRef.current[k]); // 못 받았던 것("")도 다시
    if (!need.length) return;
    let off = false;
    signRef.current(need).then((got) => {
      if (off) return;
      purlsRef.current = { ...purlsRef.current, ...got };
      setPurls(purlsRef.current);
    });
    return () => {
      off = true;
    };
  }, [photos, online]);
  useEffect(() => {
    const t = setInterval(() => {
      const keys = Object.keys(purlsRef.current);
      if (!keys.length) return;
      signRef.current(keys).then((got) => {
        purlsRef.current = { ...purlsRef.current, ...got };
        setPurls(purlsRef.current);
      });
    }, RESIGN_MS);
    return () => clearInterval(t);
  }, []);

  const settle = () => {
    if (dirty.current && !pending.current && !dragging.current) {
      dirty.current = false;
      reloadRef.current(B.KEY, null).catch(() => {});
    }
  };

  // ---------------------------------------------------------------- 쓰기 (fn = lib/dropBoard 의 순수 바꾸기 함수)
  const act = (fn) => {
    const before = boardRef.current;
    const next = B.normBoard(fn(before));
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    setBoard(next);
    pending.current += 1;
    setSaving(true);
    chain.current = chain.current.then(async () => {
      try {
        const saved = await changeKey(B.KEY, onlineRef.current, fn, B.EMPTY);
        pending.current -= 1;
        setBoardAt(new Date().toISOString());
        if (!pending.current) {
          if (!dragging.current) setBoard(B.normBoard(saved));
          setSaving(false);
          settle();
        }
      } catch (e) {
        pending.current -= 1;
        setErr(`저장하지 못했어요 — ${e.message}`);
        if (!pending.current) {
          setSaving(false);
          const v = await loadKey(B.KEY, onlineRef.current, B.EMPTY).catch(() => null);
          if (v) setBoard(B.normBoard(v));
        }
      }
    });
  };

  // ---------------------------------------------------------------- 카드에 보일 것
  const info = useMemo(() => {
    const m = {};
    for (const c of d.codis || []) {
      const its = codiItems(c, d.items);
      const name = c.name && c.name !== NONAME ? c.name : its.map(B.itemLabel).filter(Boolean).join(" + ") || NONAME;
      const rec = photos.codis?.[c.id];
      m[c.id] = { c, its, name, stats: B.codiStats(its), cover: coverOf(its, d.urls), date: B.codiDate(c), ours: oursOf(rec, purls), hasRec: !!rec, folderColors: B.folderColors(rec?.folder) };
    }
    return m;
  }, [d.codis, d.items, d.urls, photos, purls]);
  const plan = useMemo(() => B.planOf(board, (id) => info[id]?.its || []), [board, info]);
  const byDate = useMemo(() => B.modelsByDate(days), [days]);
  const known = useMemo(() => {
    const s = new Set(["태은", "주현"]);
    Object.values(byDate).forEach((ns) => ns.forEach((n) => s.add(n)));
    Object.values(board.models || {}).forEach((n) => n && s.add(n));
    return [...s];
  }, [byDate, board.models]);

  // 칸 — 앞으로의 드랍 날짜(일·월·화) + 보드에 따로 적힌 날짜, 지난 날은 접어 둔다
  const upcoming = useMemo(() => {
    const s = new Set(B.dropDates(today, weeks).filter((x) => x >= today));
    board.days.forEach((x) => x.date >= today && s.add(x.date));
    return [...s].sort();
  }, [today, weeks, board.days]);
  const past = board.days.filter((x) => x.date < today);
  const rows = useMemo(() => {
    const m = new Map();
    for (const date of upcoming) {
      const w = B.weekOf(date);
      if (!m.has(w)) m.set(w, []);
      m.get(w).push(date);
    }
    return [...m.entries()];
  }, [upcoming]);
  const dayOf = (date) => board.days.find((x) => x.date === date) || { date, codis: [], main: null, memo: "" };

  const placed = useMemo(() => B.onBoard(board), [board]);
  const gone = useMemo(() => B.canceledIds(board), [board]);
  const trayAll = useMemo(
    () =>
      Object.values(info)
        .filter((o) => !placed.has(o.c.id) && !gone.has(o.c.id) && o.stats.fresh > 0 && (o.c.done || (o.c.shootDate && o.c.shootDate <= today)))
        .sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [info, placed, gone, today],
  );
  const cut = B.addDays(today, -RECENT);
  const trayRecent = trayAll.filter((o) => (o.date || "") >= cut);
  const tray = (showOld ? trayAll : trayRecent).map((o) => o.c.id);

  // ---------------------------------------------------------------- 끌기
  const colEls = useRef({}); // 칸 key → 요소 ('@날짜' = 위 날짜 칩)
  const ghostRef = useRef(null);
  const drag = useRef(null);
  const [dragView, setDragView] = useState(null); // {id, x, y, w}
  const [over, setOver] = useState(null); // {col, before, chip}
  const overRef = useRef(null);
  // window 에 붙였다 떼는 손잡이는 늘 같은 함수여야 해서 한 번만 만든다 — 최신 end·start·track 은 fns 로
  const fns = useRef(null);
  const [win] = useState(() => {
    const move = (e) => {
      const g = drag.current;
      if (!g || e.pointerId !== g.pointerId) return;
      g.x = e.clientX;
      g.y = e.clientY;
      const far = Math.hypot(g.x - g.sx, g.y - g.sy);
      if (far >= SLOP_TOUCH) g.moved = true;
      if (!g.started) {
        // 폰: 꾹 누르기 전에 움직였으면 화면을 미는 것 → 끌기 그만둠
        if (g.touch) {
          if (g.moved) fns.current.end(false);
          return;
        }
        if (far < 5) return;
        fns.current.start(g);
      }
      e.preventDefault();
      fns.current.track();
    };
    const up = (e) => {
      if (drag.current && e.pointerId === drag.current.pointerId) fns.current.end(true);
    };
    const cancel = () => fns.current.end(false);
    return {
      on() {
        window.addEventListener("pointermove", move, { passive: false });
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", cancel);
      },
      off() {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
      },
    };
  });

  const locate = (x, y) => {
    const inside = (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    const els = Object.entries(colEls.current).filter(([, el]) => el);
    // 위 날짜 칩이 먼저(칸 위에 떠 있다) → 그 날 맨 뒤
    for (const [key, el] of els) if (key[0] === "@" && inside(el.getBoundingClientRect())) return { col: key.slice(1), before: null, chip: true };
    for (const [key, el] of els) {
      if (key[0] === "@" || !inside(el.getBoundingClientRect())) continue;
      const grid = el.hasAttribute("data-grid");
      const cards = [...el.querySelectorAll("[data-card]")].filter((c) => c.dataset.card !== drag.current?.id);
      let before = null;
      for (const c of cards) {
        const cr = c.getBoundingClientRect();
        const hit = grid ? y < cr.top || (y <= cr.bottom && x < cr.left + cr.width / 2) : y < cr.top + cr.height / 2;
        if (hit) {
          before = c.dataset.card;
          break;
        }
      }
      return { col: key, before, chip: false };
    }
    return null;
  };
  const track = () => {
    const g = drag.current;
    if (!g) return;
    if (ghostRef.current) ghostRef.current.style.transform = `translate(${g.x - g.dx}px, ${g.y - g.dy}px) rotate(1.5deg)`;
    const o = locate(g.x, g.y);
    const a = overRef.current;
    if (o?.col !== a?.col || o?.before !== a?.before || o?.chip !== a?.chip) {
      overRef.current = o;
      setOver(o);
    }
  };
  const start = (g) => {
    g.started = true;
    dragging.current = true;
    document.body.style.userSelect = "none";
    setDragView({ id: g.id, x: g.x - g.dx, y: g.y - g.dy, w: g.w });
    const loop = () => {
      const h = drag.current;
      if (!h?.started) return;
      const edge = 70;
      let v = 0;
      if (h.y < edge) v = -Math.ceil((edge - h.y) / 4);
      else if (h.y > window.innerHeight - edge) v = Math.ceil((h.y - (window.innerHeight - edge)) / 4);
      if (v) {
        window.scrollBy(0, v);
        track();
      }
      h.raf = requestAnimationFrame(loop);
    };
    g.raf = requestAnimationFrame(loop);
    track();
  };
  const end = (drop) => {
    const g = drag.current;
    drag.current = null;
    win.off();
    if (!g) return;
    clearTimeout(g.timer);
    if (g.raf) cancelAnimationFrame(g.raf);
    document.body.style.userSelect = "";
    const o = overRef.current;
    overRef.current = null;
    setOver(null);
    setDragView(null);
    dragging.current = false;
    if (g.started) dropAt.current = Date.now();
    if (drop && g.started && o && (g.moved || !g.touch)) act(B.moveCodi(g.id, o.col, o.before));
    settle();
  };
  useLayoutEffect(() => {
    onlineRef.current = online;
    reloadRef.current = reload;
    fns.current = { end, start, track };
  });
  const setCol = useCallback((k, el) => {
    if (el) colEls.current[k] = el;
    else delete colEls.current[k];
  }, []);

  const onDown = (e, id) => {
    if (drag.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const t = e.target;
    if (t.closest("button, select, input, textarea, a, label")) return;
    const touch = e.pointerType !== "mouse";
    const r = e.currentTarget.getBoundingClientRect();
    // 끄는 그림은 작은 카드(폭 300 안쪽) — 큰 카드를 잡아도 손가락 바로 옆에 붙게
    const w = Math.min(r.width, 300);
    const g = { id, pointerId: e.pointerId, touch, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, dx: Math.min(e.clientX - r.left, w - 24), dy: Math.min(e.clientY - r.top, 28), w, started: false, moved: false };
    drag.current = g;
    if (touch)
      g.timer = setTimeout(() => {
        if (drag.current !== g) return;
        try {
          navigator.vibrate?.(12);
        } catch {
          /* 진동이 없는 기기 */
        }
        fns.current.start(g);
      }, HOLD);
    win.on();
  };
  useEffect(() => {
    // 폰에서 끄는 동안 화면이 같이 밀리지 않게 — 손가락이 닿기 전에 붙어 있어야 아이폰에서도 먹는다
    const hold = (e) => {
      if (drag.current?.started && e.cancelable) e.preventDefault();
    };
    // 꾹 누르면 뜨는 사진·글 메뉴 막기(윈도우 터치는 손을 뗀 뒤에 뜬다)
    const menu = (e) => {
      if (drag.current?.touch || Date.now() - dropAt.current < 400) e.preventDefault();
    };
    window.addEventListener("touchmove", hold, { passive: false });
    window.addEventListener("contextmenu", menu);
    return () => {
      window.removeEventListener("touchmove", hold);
      window.removeEventListener("contextmenu", menu);
      win.off();
      clearTimeout(drag.current?.timer);
      drag.current = null;
      document.body.style.userSelect = "";
    };
  }, [win]);
  /** 크게 보기 — 방금 끌어 놓았으면(놓으면서 생긴 누르기) 안 연다 */
  const openView = (urls, at = 0) => {
    if (!urls?.length || Date.now() - dropAt.current < 400) return;
    setView({ urls, at });
  };
  const openItem = (x) => {
    if (Date.now() - dropAt.current < 400) return;
    setItem(x);
  };
  const closeItem = useCallback(() => setItem(null), []);
  const goTo = (k) => document.getElementById(secId(k))?.scrollIntoView({ behavior: "smooth", block: "start" });

  // 옮기기 고르기 칸 (끌기가 어려운 폰용)
  const moveBy = (id, col, list, how) => {
    const i = list.indexOf(id);
    if (how === "up") {
      if (i > 0) act(B.moveCodi(id, col, list[i - 1]));
    } else if (how === "down") {
      if (i >= 0 && i < list.length - 1) act(B.moveCodi(id, col, list[i + 2] || null));
    } else if (how === "cancel") {
      const why = window.prompt("이 코디를 취소할까요? 이유 한 줄 (예: 세원 — 이 코디는 안 함)");
      if (why == null) return;
      act(B.cancelCodi(id, why, today));
      setCancelOpen(true);
    } else act(B.moveCodi(id, how, null));
  };

  if (!d.loaded || !loaded)
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-stone-400">
        <Loader2 size={16} className="animate-spin" /> 드랍 보드를 불러오는 중…
      </div>
    );

  const ctx = { info, plan, board, byDate, known, upcoming, act, moveBy, onDown, over, dragId: dragView?.id, setCol, today, openView, openItem, goTo, urls: d.urls };
  const empty = !board.days.length && !board.undated.length;
  const totalNew = upcoming.reduce((s, x) => s + (plan.days[x]?.fresh || 0), 0) + (plan.days[B.UNDATED]?.fresh || 0);
  const lines = upcoming
    .map(dayOf)
    .filter((x) => x.codis.length)
    .slice(0, 3);

  return (
    <div className="pb-16">
      {/* 머리 — 마지막 변경 · 새 상품 모두 · 날짜별 한 줄 */}
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-stone-900">드랍 보드</h1>
          <p className="mt-1 text-sm text-stone-500">
            {boardAt && (
              <>
                보드 마지막 변경 <b className="font-semibold text-rose-700">{stamp(boardAt)}</b> ·{" "}
              </>
            )}
            새 상품 모두 <b className="font-semibold text-stone-800">{totalNew}</b>개
            <span className="text-stone-400"> · 잡화·판매 중·앞에 먼저 나온 상품은 안 셌어요</span>
          </p>
        </div>
        <span className={"inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs " + (saving ? "bg-amber-50 text-amber-700" : "bg-stone-100 text-stone-500")}>
          {saving ? (
            <>
              <Loader2 size={12} className="animate-spin" /> 저장 중
            </>
          ) : online ? (
            "저장됨 · 둘이 같이 봐요"
          ) : (
            "이 기기에만 저장"
          )}
        </span>
      </div>

      <div className="mb-2 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-[13px] leading-relaxed text-stone-700">
        {lines.map((x) => (
          <button key={x.date} type="button" onClick={() => goTo(x.date)} className="block w-full text-left hover:text-stone-950">
            <span className="text-stone-400">· </span>
            <b className="font-semibold text-rose-700">{B.dayLabel(x.date)}</b> ={" "}
            {x.codis.map((id, i) => (
              <span key={id}>
                {i > 0 && <span className="text-stone-300"> · </span>}
                {x.main === id && <span className="text-amber-500">★</span>}
                {B.codiShort(plan.codis[id])}
              </span>
            ))}
            {x.memo && <span className="text-rose-700"> — {x.memo}</span>}
          </button>
        ))}
        <p className="text-stone-500">
          <span className="text-stone-400">· </span>하루 안에서는 <b className="font-semibold text-stone-700">1번부터 등록 → 마지막이 카페24 목록 맨 위</b>. ★ = 그날 메인. 드랍은 일·월·화 18:00.
        </p>
      </div>
      <p className="mb-1 text-xs text-stone-400">카드를 끌어 옮기세요(폰은 카드를 꾹 눌러서 끌기) — 위 날짜 칩에 놓아도 그 날 맨 뒤로 가요. 상품을 누르면 신상 관리 창이 떠요(고치면 신상 관리에도 똑같이 저장). 이 보드에서는 카페24 등록·진열이 일어나지 않아요.</p>

      {err && (
        <div className="my-2 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <span className="flex-1">{err}</span>
          <button type="button" onClick={() => setErr("")} aria-label="닫기" className="text-rose-400 hover:text-rose-700">
            <X size={16} />
          </button>
        </div>
      )}

      {/* 날짜 칩 줄 — 위에 붙어 있고, 누르면 그 날로 · 끌어다 놓으면 그 날 맨 뒤로 */}
      <nav aria-label="드랍 날짜" className="sticky top-0 z-30 -mx-4 flex gap-1.5 overflow-x-auto border-b border-stone-200/80 bg-stone-50/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
        {upcoming.map((x) => (
          <Chip key={x} k={x} ctx={ctx} label={B.dayLabel(x)} n={plan.days[x]?.fresh || 0} today={x === today} empty={!dayOf(x).codis.length} />
        ))}
        <Chip k={B.UNDATED} ctx={ctx} label="날짜 미정" n={plan.days[B.UNDATED]?.fresh || 0} empty={!board.undated.length} />
        <Chip k={B.TRAY} ctx={ctx} label="안 놓은 코디" n={tray.length} unit="코디" empty={!tray.length} />
      </nav>

      {empty && (
        <div className="mt-3 rounded-xl border border-dashed border-stone-300 bg-white px-4 py-3 text-sm text-stone-500">
          아직 보드가 비어 있어요. '안 놓은 코디'에서 카드를 날짜 칸이나 위 날짜 칩으로 끌어다 놓으세요.
        </div>
      )}

      <div className="mt-3 xl:flex xl:items-start xl:gap-4">
        <div className="min-w-0 flex-1 space-y-4">
          {past.length > 0 && (
            <section>
              <button type="button" onClick={() => setPastOpen((v) => !v)} className="flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-stone-800">
                {pastOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                이미 드랍한 날 {past.length}
                <span className="font-normal text-stone-400">· {past.map((x) => B.dayLabel(x.date)).join(", ")}</span>
              </button>
              {pastOpen && (
                <div className="mt-2 space-y-4">
                  {past.map((x) => (
                    <DaySection key={x.date} day={x} ctx={ctx} past />
                  ))}
                </div>
              )}
            </section>
          )}

          {rows.map(([sun, dates]) => (
            <div key={sun} className="pt-2">
              <h2 className="mb-1 px-1 text-sm font-semibold text-stone-500">
                {weekName(sun, today)} <span className="font-normal text-stone-400">· {md(sun)} 주</span>
              </h2>
              <div className="space-y-4">
                {dates.map((date) => (
                  <DaySection key={date} day={dayOf(date)} ctx={ctx} />
                ))}
              </div>
            </div>
          ))}

          <DaySection undated day={{ date: B.UNDATED, codis: board.undated, main: null, memo: "" }} ctx={ctx} />

          <button type="button" onClick={() => setWeeks((w) => w + 1)} className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-600 hover:bg-stone-50">
            <Plus size={15} /> 한 주 더
          </button>
        </div>

        <aside id={secId(B.TRAY)} className="mt-6 scroll-mt-16 space-y-3 xl:sticky xl:top-16 xl:mt-0 xl:max-h-[calc(100vh-5rem)] xl:w-[300px] xl:shrink-0 xl:overflow-y-auto xl:pb-4">
          <Column
            k={B.TRAY}
            list={tray}
            ctx={ctx}
            head={<ColTitle title="안 놓은 코디" sub={`${tray.length}개`} />}
            hint={showOld ? "촬영했는데 보드에 없는 코디(새 상품이 남은 것)" : `최근 ${RECENT}일 촬영 중 보드에 없는 코디 · 여기로 끌면 보드에서 빠져요`}
            foot={
              trayAll.length > trayRecent.length && (
                <button type="button" onClick={() => setShowOld((v) => !v)} className="mt-1 w-full rounded-lg py-1.5 text-xs text-stone-500 hover:bg-stone-100">
                  {showOld ? "최근 것만 보기" : `예전 코디까지 ${trayAll.length - trayRecent.length}개 더`}
                </button>
              )
            }
          />
          {board.canceled.length > 0 && <CanceledBox ctx={ctx} open={cancelOpen} setOpen={setCancelOpen} />}
        </aside>
      </div>

      {view && <BigSlides urls={view.urls} start={view.at} onClose={() => setView(null)} swipeClose />}
      {item && <ItemWindow key={item.id} item={item} d={d} online={online} vendors={vendors} onVendor={onVendor} onClose={closeItem} />}

      {dragView && (
        <div ref={ghostRef} className="pointer-events-none fixed left-0 top-0 z-50" style={{ width: dragView.w, transform: `translate(${dragView.x}px, ${dragView.y}px) rotate(1.5deg)` }}>
          <CardBody id={dragView.id} ctx={ctx} ghost />
        </div>
      )}
    </div>
  );
}

/** 위 날짜 칩 — 누르면 그 날로, 끌어다 놓으면 그 날 맨 뒤 */
function Chip({ k, ctx, label, n, unit, today, empty }) {
  const { over, dragId, setCol, goTo } = ctx;
  const here = !!dragId && over?.chip && over.col === k;
  const set = useCallback((el) => setCol(`@${k}`, el), [setCol, k]);
  return (
    <button
      ref={set}
      type="button"
      onClick={() => goTo(k)}
      className={
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] transition-colors " +
        (here
          ? "border-rose-500 bg-rose-50 text-rose-800 ring-2 ring-rose-200"
          : dragId
            ? "border-dashed border-stone-400 bg-white text-stone-700"
            : today
              ? "border-rose-300 bg-white text-stone-800 hover:bg-rose-50"
              : "border-stone-200 bg-white text-stone-700 hover:bg-stone-100") +
        (empty && !here ? " opacity-60" : "")
      }
      title={unit ? `${label} ${n}${unit === "코디" ? "개" : ""}` : `${label} · 새 상품 ${n}개`}
    >
      {label}
      <b className={"font-semibold tabular-nums " + (n ? "text-rose-700" : "text-stone-400")}>{n}</b>
    </button>
  );
}

function ColTitle({ title, sub, badge, badgeTone }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[15px] font-semibold text-stone-900">{title}</span>
      {badge && <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + badgeTone}>{badge}</span>}
      {sub && <span className="ml-auto text-xs text-stone-400">{sub}</span>}
    </div>
  );
}

/** 날짜 칸(또는 날짜 미정) — 가로로 넓게, 카드 격자 */
function DaySection({ day, ctx, past, undated }) {
  const { info, plan, today, act, over, dragId, setCol } = ctx;
  const k = undated ? B.UNDATED : day.date;
  const n = undated ? null : B.daysUntil(day.date, today);
  const badge = undated ? "" : past ? "지난 날" : n === 0 ? "오늘 18:00" : n === 1 ? "내일" : `D-${n}`;
  const tone = past ? "bg-stone-100 text-stone-500" : n === 0 ? "bg-rose-600 text-white" : n <= 2 ? "bg-rose-50 text-rose-700" : "bg-stone-100 text-stone-600";
  const s = plan.days[k] || { fresh: 0, noPrice: 0, noMeasure: 0 };
  const main = day.main && info[day.main];
  const mainNotLast = day.main && day.codis[day.codis.length - 1] !== day.main;
  const here = !!dragId && over?.col === k;
  const set = useCallback((el) => setCol(k, el), [setCol, k]);
  const list = day.codis;
  return (
    <section
      id={secId(k)}
      ref={set}
      data-col={k}
      data-grid=""
      className={"scroll-mt-16 rounded-2xl p-1 transition-colors sm:p-2 " + (here ? "bg-rose-50/70 ring-2 ring-rose-200 " : "") + (past ? "opacity-80" : "")}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-1">
        <h3 className="text-lg font-bold text-stone-900">{undated ? "날짜 미정" : B.dayLabel(day.date)}</h3>
        {!undated && <span className="text-xs text-stone-400">18:00 드랍</span>}
        {badge && <span className={"self-center rounded-full px-2 py-0.5 text-[11px] font-semibold " + tone}>{badge}</span>}
        <span className="ml-auto text-sm text-stone-600">
          {list.length > 0 && <span className="text-stone-400">코디 {list.length} · </span>}새 상품 <b className="text-base font-bold tabular-nums text-rose-700">{s.fresh}</b>개
        </span>
      </div>
      {undated && <p className="px-1 text-[11px] text-stone-400">날짜를 아직 못 정한 코디 — 날짜 칸이나 위 날짜 칩으로 끌어 옮겨요</p>}
      {list.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5 px-1 text-xs">
          {!undated &&
            (main ? (
              <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-amber-700">
                <Star size={12} className="shrink-0 fill-amber-400 text-amber-500" />
                <span className="truncate">메인 · {main.name}</span>
              </span>
            ) : (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700">메인 미정</span>
            ))}
          {s.noPrice > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">판매가 빔 {s.noPrice}</span>}
          {s.noMeasure > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">실측 빔 {s.noMeasure}</span>}
        </div>
      )}
      {mainNotLast && <p className="mt-1 px-1 text-[11px] text-amber-700">★ 메인이 맨 뒤가 아니에요 — 마지막 카드가 카페24 목록 맨 위예요.</p>}
      {!undated && (
        <div className="px-1">
          <MemoInput value={day.memo} onSave={(v) => act(B.setMemo(day.date, v))} />
        </div>
      )}
      <div className="mt-2 grid items-start gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]">
        {list.map((id, i) => (
          <PlanCard key={id} id={id} col={k} idx={i} list={list} ctx={ctx} isDate={!undated} isMain={day.main === id} mark={here && !over.chip && over.before === id && dragId !== id} />
        ))}
        {here && over.before == null && (
          <div className="flex min-h-24 items-center justify-center rounded-2xl border-2 border-dashed border-rose-400 bg-rose-50 text-xs font-medium text-rose-700">{list.length ? "여기 맨 뒤로" : "여기로"}</div>
        )}
        {!list.length && !here && (
          <p className="rounded-2xl border border-dashed border-stone-300 py-6 text-center text-xs text-stone-400">{undated ? "비어 있어요" : "여기로 끌어다 놓기 (또는 위 날짜 칩에 놓기)"}</p>
        )}
      </div>
    </section>
  );
}

function MemoInput({ value, onSave }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? value ?? "";
  const done = () => {
    if (draft != null && draft.trim() !== (value || "")) onSave(draft);
    setDraft(null);
  };
  return (
    <input
      value={shown}
      onFocus={() => setDraft(value || "")}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(null);
          requestAnimationFrame(() => e.target.blur());
        }
      }}
      placeholder="메모 한 줄"
      className={
        "mt-1.5 w-full rounded-lg border border-transparent px-2 py-1 text-[13px] outline-none placeholder:text-stone-400 hover:border-stone-200 focus:border-rose-500 focus:bg-white focus:text-stone-800 " +
        (value ? "bg-rose-50/60 font-medium text-rose-700" : "bg-stone-100/70 text-stone-700")
      }
    />
  );
}

const MODEL_TONE = { 태은: "bg-[#5a6f8c] text-white", 주현: "bg-[#a0607a] text-white" };
/** 모델 칩 — 누르면 고르기(보드에 적은 값이 먼저, 없으면 촬영 관리) */
function ModelChip({ id, ctx, ghost }) {
  const { board, byDate, known, info, act } = ctx;
  const own = board.models[id] || "";
  const auto = B.autoModel(info[id]?.c, byDate);
  const model = own || auto;
  return (
    <span className="relative inline-flex">
      <span className={"rounded-md px-2 py-0.5 text-[12px] font-medium " + (model ? MODEL_TONE[model] || "bg-stone-200 text-stone-800" : "bg-amber-50 text-amber-700")}>{model || "모델?"}</span>
      {!ghost && (
        <select
          aria-label="모델"
          value={own}
          onChange={(e) => {
            let v = e.target.value;
            if (v === "__new") {
              v = (window.prompt("모델 이름") || "").trim();
              if (!v) return;
            }
            act(B.setModel(id, v ? B.shortModel(v) : ""));
          }}
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          <option value="">{auto ? `자동 · ${auto} (촬영 관리)` : "자동 · 촬영 관리에 없음"}</option>
          {known.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          <option value="__new">직접 적기…</option>
        </select>
      )}
    </span>
  );
}

/** 옮기기 고르기 (폰용 · 위/아래 · 날짜 · 빼기 · 취소) */
function MoveSelect({ id, col, idx, list, ctx }) {
  const { upcoming, moveBy } = ctx;
  return (
    <span className="relative inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] text-stone-500 hover:bg-stone-100">
      <ArrowUpDown size={11} /> 옮기기
      <select aria-label="옮기기" value="" onChange={(e) => e.target.value && moveBy(id, col, list, e.target.value)} className="absolute inset-0 cursor-pointer opacity-0">
        <option value="">옮기기</option>
        {col !== B.TRAY && idx > 0 && <option value="up">앞으로 한 칸</option>}
        {col !== B.TRAY && idx < list.length - 1 && <option value="down">뒤로 한 칸</option>}
        <optgroup label="날짜로">
          {upcoming
            .filter((x) => x !== col)
            .map((x) => (
              <option key={x} value={x}>
                {B.dayLabel(x)}
              </option>
            ))}
        </optgroup>
        {col !== B.UNDATED && <option value={B.UNDATED}>날짜 미정</option>}
        {col !== B.TRAY && <option value={B.TRAY}>보드에서 빼기</option>}
        <option value="cancel">이 코디 취소…</option>
      </select>
    </span>
  );
}

/** 보정 칩 — 보정본 0 = 보정 전 · 8장 넘으면 보정 들어감 */
function RetouchChip({ bj }) {
  if (bj == null) return null;
  const [txt, tone] = bj >= 8 ? ["보정 들어감", "border-emerald-200 text-emerald-700"] : bj > 0 ? [`보정 ${bj}장`, "border-amber-200 text-amber-700"] : ["보정 전", "border-red-200 text-red-700"];
  return <span className={"rounded-md border bg-white px-1.5 py-0.5 text-[11px] font-medium " + tone}>{txt}</span>;
}

/** 날짜 칸 카드 — 총괄매니저 드랍 계획 HTML 모양 */
function PlanCard({ id, col, idx, list, ctx, isDate, isMain, mark }) {
  const { info, plan, act, onDown, openView, dragId } = ctx;
  const o = info[id];
  const lifted = dragId === id;
  if (!o)
    return (
      <div data-card={id} className="flex items-center gap-2 rounded-2xl border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-xs text-stone-500">
        <span className="flex-1">찾을 수 없는 코디예요(지워졌거나 아직 못 읽음).</span>
        <button type="button" onClick={() => act(B.moveCodi(id, B.TRAY))} className="rounded-md px-2 py-1 text-stone-600 hover:bg-stone-200">
          보드에서 빼기
        </button>
      </div>
    );
  const { c, cover, date, ours, hasRec, folderColors } = o;
  const rows = plan.codis[id] || [];
  const last = isDate && idx === list.length - 1;
  const shots = ours ? ours.urls : [];
  const cnt = ours?.counts || {};
  return (
    <div
      data-card={id}
      onPointerDown={(e) => onDown(e, id)}
      className={
        "relative min-w-0 cursor-grab select-none [-webkit-touch-callout:none] rounded-2xl bg-white p-3 active:cursor-grabbing " +
        (isMain ? "border-2 border-amber-300 " : "border border-stone-200 hover:border-stone-300 ") +
        (lifted ? "opacity-30" : "")
      }
    >
      {mark && <span className="pointer-events-none absolute -left-2 bottom-2 top-2 w-1 rounded-full bg-rose-500" />}
      <div className="flex flex-wrap items-center gap-1.5">
        {isDate ? (
          <span className="text-[12px] text-stone-500">
            <b className="font-semibold text-stone-700">
              {idx + 1}/{list.length}
            </b>{" "}
            등록{last && list.length > 1 ? " · 목록 맨 위" : ""}
          </span>
        ) : (
          <span className="text-[12px] text-stone-400">날짜 미정</span>
        )}
        <ModelChip id={id} ctx={ctx} />
        {isDate && (
          <button
            type="button"
            onClick={() => act(B.toggleMain(col, id))}
            aria-label={isMain ? "메인 끄기" : "메인으로"}
            title={isMain ? "메인 끄기" : "이 날 메인으로"}
            className={"inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[12px] font-semibold " + (isMain ? "bg-amber-50 text-amber-700" : "text-stone-300 hover:bg-stone-100 hover:text-amber-500")}
          >
            <Star size={13} className={isMain ? "fill-amber-400 text-amber-500" : ""} />
            {isMain && "메인"}
          </button>
        )}
        <RetouchChip bj={ours ? (cnt.bj ?? null) : null} />
        <span className="ml-auto">
          <MoveSelect id={id} col={col} idx={idx} list={list} ctx={ctx} />
        </span>
      </div>

      {/* 사진 — 석 장 크게(넷째부터는 +N), 누르면 크게 보기 */}
      {shots.length ? (
        <div className="mt-2 grid grid-cols-3 gap-1">
          {shots.slice(0, 3).map((u, i) => (
            <div
              key={i}
              onClick={() => openView(shots, i)}
              className="relative cursor-zoom-in overflow-hidden rounded-lg"
            >
              <Photo url={u} className="aspect-[3/4] w-full [&_img]:pointer-events-none" />
              {i === 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openView(shots, 0);
                  }}
                  aria-label="우리 사진 크게 보기"
                  title="크게 보기"
                  className="absolute right-1 top-1 rounded-md bg-black/45 p-1 text-white hover:bg-black/70"
                >
                  <Maximize2 size={12} />
                </button>
              )}
              {i === 2 && shots.length > 3 && <span className="pointer-events-none absolute bottom-1 right-1 rounded-md bg-black/55 px-1.5 text-[11px] font-semibold leading-5 text-white">+{shots.length - 3}</span>}
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2.5 rounded-xl bg-stone-50 p-2">
          <div onClick={() => cover && openView([cover], 0)}>
            <Photo url={cover} className="h-20 w-[60px] rounded-lg [&_img]:pointer-events-none" />
          </div>
          <p className="text-[12px] leading-snug text-stone-500">
            {hasRec ? "우리 사진을 아직 못 불러왔어요." : c.done ? "우리 사진 없음 — 촬영 폴더를 못 찾았어요(폴더 이름이 다르거나 아직 정리 전)." : "아직 안 찍은 코디 — 촬영 폴더 없음."}
            <br />
            <span className="text-stone-400">아래는 ERP 상품 사진이에요.</span>
          </p>
        </div>
      )}
      <p className="mt-1.5 text-[11px] leading-snug text-stone-400" title={ours?.tip || ""}>
        {date && <>{md(date)} 촬영 · </>}
        {ours ? (
          <>
            원본 {cnt.raw ?? "?"}장 · A컷 {cnt.acut ?? "?"}장 · 보정본 {cnt.bj ?? "?"}장 · 위 사진 = <span className="text-stone-500">{SRC_SAY[ours.src] || ours.src || "우리 사진"}</span>
          </>
        ) : (
          "우리 사진 없음"
        )}
      </p>
      {ours?.fuzzy && (
        <p className="mt-1 flex items-start gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] leading-snug text-amber-800">
          <AlertTriangle size={12} className="mt-px shrink-0" />
          <span>촬영 폴더 옷이 ERP 코디와 조금 달라요: {ours.folder.replace(/^\d{6}_/, "")}</span>
        </p>
      )}

      {/* 상품 줄 — 새 상품 → 먼저 나온 것 → 판매 중 → 잡화 */}
      <div className="mt-2 space-y-1.5">
        {rows.map((r) => (
          <ProdRow key={r.x.id} r={r} color={(c.colors?.[r.x.id] || []).join(" · ") || folderColors[r.x.name] || ""} ctx={ctx} />
        ))}
        {!rows.length && <p className="text-[12px] text-stone-400">상품이 없어요.</p>}
      </div>
    </div>
  );
}

const TAG = "rounded-md border bg-white px-1.5 py-px text-[11px] leading-[18px]";
function ProdRow({ r, color, ctx }) {
  const { x, st, first } = r;
  const url = srcOf(x, ctx.urls);
  const dim = st === "acc" || st === "before";
  const name = x.pocloName || x.name;
  return (
    <div
      role="button"
      tabIndex={0}
      data-prod={x.id}
      aria-label={`${name} — 신상 관리 창 열기`}
      onClick={() => ctx.openItem(x)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        ctx.openItem(x);
      }}
      className={"flex cursor-pointer items-start gap-2.5 rounded-xl bg-stone-50 p-1.5 outline-none transition-colors hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-rose-300 " + (dim ? "opacity-75" : "")}
    >
      <Photo url={url} className={(dim ? "h-10 w-10" : "h-[54px] w-[54px]") + " shrink-0 rounded-lg [&_img]:pointer-events-none"} />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold leading-snug text-stone-800 [overflow-wrap:anywhere] [word-break:keep-all]">{name}</p>
        {x.pocloName && <p className="text-[11px] leading-snug text-stone-400">{x.name}</p>}
        {color && <p className="text-[12px] leading-snug text-stone-600">{color}</p>}
        <div className="mt-0.5 flex flex-wrap gap-1">
          {st === "new" && (
            <>
              <span className={TAG + " border-rose-300 font-semibold text-rose-700"}>새 상품</span>
              <span className={TAG + (Number(x.sellPrice) ? " border-emerald-200 text-emerald-700" : " border-red-200 font-semibold text-red-700")}>{Number(x.sellPrice) ? `판매가 ${won(x.sellPrice)}` : "판매가 빔"}</span>
              <span className={TAG + (B.hasMeasure(x) ? " border-emerald-200 text-emerald-700" : " border-red-200 font-semibold text-red-700")}>{B.hasMeasure(x) ? "실측 있음" : "실측 빔"}</span>
            </>
          )}
          {st === "before" && <span className={TAG + " border-stone-200 text-stone-500"}>{first}</span>}
          {st === "old" && <span className={TAG + " border-violet-200 text-violet-700"}>판매 중 {x.c24No}번 · 사진만 더함</span>}
          {st === "acc" && <span className={TAG + " border-stone-200 text-stone-500"}>잡화 · 등록은 따로</span>}
        </div>
      </div>
      <ChevronRight size={15} className="mt-0.5 shrink-0 text-stone-300" />
    </div>
  );
}

/** '안 놓은 코디'처럼 세로로 쌓는 칸 — 작은 카드 */
function Column({ k, list, ctx, head, hint, foot }) {
  const { over, dragId, setCol } = ctx;
  const here = !!dragId && over?.col === k && !over.chip;
  const line = <div className="my-1 h-1 rounded-full bg-rose-500" />;
  const set = useCallback((el) => setCol(k, el), [setCol, k]);
  return (
    <div ref={set} data-col={k} className={"rounded-2xl border bg-white p-3 transition-colors " + (here ? "border-rose-400 ring-2 ring-rose-200 " : "border-stone-200 ")}>
      {head}
      {hint && <p className="mt-0.5 text-[11px] text-stone-400">{hint}</p>}
      <div className="mt-2 min-h-14 space-y-1.5">
        {list.map((id, i) => (
          <div key={id}>
            {here && over.before === id && dragId !== id && line}
            <div data-card={id} onPointerDown={(e) => ctx.onDown(e, id)} className={"cursor-grab select-none [-webkit-touch-callout:none] active:cursor-grabbing " + (dragId === id ? "opacity-30" : "")}>
              <CardBody id={id} col={k} idx={i} list={list} ctx={ctx} />
            </div>
          </div>
        ))}
        {here && over.before == null && line}
        {!list.length && !here && <p className="rounded-xl border border-dashed border-stone-200 py-4 text-center text-xs text-stone-400">비어 있어요</p>}
      </div>
      {foot}
    </div>
  );
}

/** 작은 카드 — '안 놓은 코디' · 끄는 그림 */
function CardBody({ id, col, idx, list, ctx, ghost }) {
  const { info, act, openView } = ctx;
  const o = info[id];
  if (!o)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-3 py-2 text-xs text-stone-500">
        <span className="flex-1">찾을 수 없는 코디예요(지워졌거나 아직 못 읽음).</span>
        {!ghost && (
          <button type="button" onClick={() => act(B.moveCodi(id, B.TRAY))} className="rounded-md px-2 py-1 text-stone-600 hover:bg-stone-200">
            보드에서 빼기
          </button>
        )}
      </div>
    );
  const { name, stats, cover, date, ours } = o;
  const url = ours?.urls[0] || cover;
  return (
    <div className={"flex gap-2.5 rounded-xl border bg-white p-2 " + (ghost ? "border-rose-300 shadow-xl" : "border-stone-200 hover:border-stone-300")}>
      <div className="relative shrink-0" onClick={() => !ghost && ours && openView(ours.urls, 0)}>
        <Photo url={url} className="h-20 w-[60px] rounded-lg [&_img]:pointer-events-none" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug text-stone-800" title={name}>
          {name}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
          <ModelChip id={id} ctx={ctx} ghost={ghost} />
          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">새 상품 {stats.fresh}</span>
          {stats.fresh > 0 &&
            (stats.noPrice > 0 ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">판매가 빈칸 {stats.noPrice}</span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">판매가 ✓</span>
            ))}
          {ours && (
            <span className={"rounded-full px-2 py-0.5 " + (SRC_TONE[ours.src] || "bg-stone-100 text-stone-500")} title={ours.tip}>
              {ours.src || "우리 사진"}
              {ours.n != null ? ` ${ours.n}장` : ""}
            </span>
          )}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-400">
          {date && <span>{md(date)} 촬영</span>}
          {!ghost && (
            <span className="ml-auto">
              <MoveSelect id={id} col={col} idx={idx} list={list} ctx={ctx} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** 취소한 코디 — 안 놓은 코디에 안 나온다. 되살리기 = 예전 날짜(오늘 이후)면 그 칸, 아니면 날짜 미정 */
function CanceledBox({ ctx, open, setOpen }) {
  const { board, info, act, today } = ctx;
  const list = [...board.canceled].reverse();
  const place = (w) => (w === B.UNDATED ? "날짜 미정" : /^\d{4}-\d{2}-\d{2}$/.test(w) ? B.dayLabel(w) : w);
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-3">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-1 text-left">
        {open ? <ChevronDown size={16} className="text-stone-400" /> : <ChevronRight size={16} className="text-stone-400" />}
        <span className="text-[15px] font-semibold text-stone-900">취소한 코디</span>
        <span className="ml-auto text-xs text-stone-400">{list.length}개</span>
      </button>
      <p className="mt-0.5 text-[11px] text-stone-400">안 놓은 코디에 안 나와요{open ? "" : " · 펼쳐서 되살리기"}</p>
      {open && (
        <ul className="mt-2 space-y-1.5">
          {list.map((x) => {
            const o = info[x.id];
            const was = x.was.map(place).join(", ");
            return (
              <li key={x.id} className="flex gap-2 rounded-xl border border-stone-200 p-2">
                <Photo url={o?.ours?.urls?.[0] || o?.cover} className="h-12 w-9 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-xs font-medium text-stone-700" title={o?.name || x.id}>
                    {o?.name || x.id}
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-400">
                    {x.on ? `${md(x.on)} 취소` : "취소"}
                    {x.why ? ` · ${x.why}` : ""}
                  </p>
                  {was && <p className="text-[11px] text-stone-400">예전 자리 {was}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => act(B.restoreCodi(x.id, today))}
                  title="예전 날짜가 아직 안 지났으면 그 칸으로, 아니면 날짜 미정으로"
                  className="inline-flex shrink-0 items-center gap-0.5 self-center rounded-lg border border-stone-200 px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-50"
                >
                  <RotateCcw size={11} /> 되살리기
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
