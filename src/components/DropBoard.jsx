// 촬영 › 드랍 보드 (2026-12-21) — 규칙·저장 모양은 lib/dropBoard.js 머리말
// 끌기: 마우스는 카드 아무 곳이나(단추·고르기 칸 빼고) 5px 넘게 움직이면 시작, 폰은 사진(손잡이)을 잡고 끈다.
//   놓을 자리 = 손가락이 든 칸 + 그 칸 카드 중간선 위면 그 카드 앞. 화면 끝 70px 안이면 저절로 내려간다.
// 저장: 누르면 내 화면 먼저 바꾸고(낙관적) changeKey(updated_at 조건부)를 하나씩 차례로 — 다 끝나면 서버 최신으로 맞춘다.
//   다른 창·다른 사람이 고치면 방송 + 4초 확인으로 다시 읽는다(끄는 중·저장 중이면 끝난 뒤).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Star, ChevronDown, ChevronRight, Loader2, Plus, X, ArrowUpDown } from "lucide-react";
import { loadKey, loadLatest, changeKey, onSettingsChange, watchKeys, codiItems, wearPart, NONAME, md } from "../lib/shoot.js";
import * as B from "../lib/dropBoard.js";
import { Photo } from "./ShootBits.jsx";

const DAYS_KEY = "shoot_days";
const RECENT = 30; // '안 놓은 코디'는 최근 30일 촬영만 — 그 앞은 '예전 코디까지'
const isHttp = (u) => /^https?:\/\//.test(u || "");
const srcOf = (x, urls) => urls?.[x.photo] || x.photoUrl || (isHttp(x.photo) ? x.photo : "") || (x.photos || []).find(isHttp) || "";
/** 대표 사진 — 아우터가 있으면 아우터, 아니면 사진 있는 첫 상품 */
function coverOf(its, urls) {
  const pick = its.find((x) => wearPart(x) === "아우터" && srcOf(x, urls)) || its.find((x) => srcOf(x, urls));
  return pick ? srcOf(pick, urls) : "";
}
const weekName = (sun, today) => {
  const n = Math.round(B.daysUntil(sun, B.weekOf(today)) / 7);
  return n === 0 ? "이번 주" : n === 1 ? "다음 주" : `${n}주 뒤`;
};

export default function DropBoard({ d, online }) {
  const today = B.todayYmd();
  const [board, setBoardState] = useState(() => B.normBoard(B.EMPTY));
  const boardRef = useRef(board);
  const setBoard = (b) => {
    boardRef.current = b;
    setBoardState(b);
  };
  const [days, setDays] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [weeks, setWeeks] = useState(3);
  const [pastOpen, setPastOpen] = useState(false);
  const [showOld, setShowOld] = useState(false);

  const onlineRef = useRef(online);
  const pending = useRef(0); // 보내는 중인 저장 수
  const chain = useRef(Promise.resolve());
  const dragging = useRef(false);
  const dirty = useRef(false); // 끄는 중·저장 중에 바뀌었다는 소식이 왔다 → 끝난 뒤 다시 읽기

  // ---------------------------------------------------------------- 읽기
  useEffect(() => {
    let off = false;
    Promise.all([loadKey(B.KEY, online, B.EMPTY), loadKey(DAYS_KEY, online, { items: [] })])
      .then(([b, sd]) => {
        if (off) return;
        setBoard(B.normBoard(b));
        setDays(sd?.items || []);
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
    } else if (key === DAYS_KEY) {
      const r = await loadLatest(DAYS_KEY, onlineRef.current, { items: [] }, at);
      if (!r.skip && !r.older) setDays(r.value?.items || []);
    }
  };
  const reloadRef = useRef(reload);
  useEffect(() => {
    const hear = (k, at) => {
      if (k === B.KEY || k === DAYS_KEY) reloadRef.current(k, at).catch(() => {});
    };
    const a = onSettingsChange(hear);
    const b = watchKeys([B.KEY, DAYS_KEY], hear);
    return () => {
      a();
      b();
    };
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
      m[c.id] = { c, its, name, stats: B.codiStats(its), cover: coverOf(its, d.urls), date: B.codiDate(c) };
    }
    return m;
  }, [d.codis, d.items, d.urls]);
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
  const trayAll = useMemo(
    () =>
      Object.values(info)
        .filter((o) => !placed.has(o.c.id) && o.stats.fresh > 0 && (o.c.done || (o.c.shootDate && o.c.shootDate <= today)))
        .sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [info, placed, today],
  );
  const cut = B.addDays(today, -RECENT);
  const trayRecent = trayAll.filter((o) => (o.date || "") >= cut);
  const tray = (showOld ? trayAll : trayRecent).map((o) => o.c.id);

  // ---------------------------------------------------------------- 끌기
  const colEls = useRef({});
  const ghostRef = useRef(null);
  const drag = useRef(null);
  const [dragView, setDragView] = useState(null); // {id, x, y, w}
  const [over, setOver] = useState(null); // {col, before}
  const overRef = useRef(null);
  // window 에 붙였다 떼는 손잡이는 늘 같은 함수여야 해서 한 번만 만든다 — 최신 end·start·track 은 fns 로
  const fns = useRef(null);
  const [win] = useState(() => {
    const move = (e) => {
      const g = drag.current;
      if (!g || e.pointerId !== g.pointerId) return;
      g.x = e.clientX;
      g.y = e.clientY;
      if (!g.started) {
        if (Math.hypot(g.x - g.sx, g.y - g.sy) < 5) return;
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
    for (const [key, el] of Object.entries(colEls.current)) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const cards = [...el.querySelectorAll("[data-card]")].filter((c) => c.dataset.card !== drag.current?.id);
      let before = null;
      for (const c of cards) {
        const cr = c.getBoundingClientRect();
        if (y < cr.top + cr.height / 2) {
          before = c.dataset.card;
          break;
        }
      }
      return { col: key, before };
    }
    return null;
  };
  const track = () => {
    const g = drag.current;
    if (!g) return;
    if (ghostRef.current) ghostRef.current.style.transform = `translate(${g.x - g.dx}px, ${g.y - g.dy}px) rotate(1.5deg)`;
    const o = locate(g.x, g.y);
    const a = overRef.current;
    if (o?.col !== a?.col || o?.before !== a?.before) {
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
    if (g.raf) cancelAnimationFrame(g.raf);
    document.body.style.userSelect = "";
    const o = overRef.current;
    overRef.current = null;
    setOver(null);
    setDragView(null);
    dragging.current = false;
    if (drop && g.started && o) act(B.moveCodi(g.id, o.col, o.before));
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
    if (touch && !t.closest("[data-handle]")) return;
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { id, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, started: false };
    win.on();
    if (touch) {
      e.preventDefault();
      start(drag.current);
    }
  };
  useEffect(
    () => () => {
      win.off();
      document.body.style.userSelect = "";
    },
    [win],
  );

  // 옮기기 고르기 칸 (끌기가 어려운 폰용)
  const moveBy = (id, col, list, how) => {
    const i = list.indexOf(id);
    if (how === "up") {
      if (i > 0) act(B.moveCodi(id, col, list[i - 1]));
    } else if (how === "down") {
      if (i >= 0 && i < list.length - 1) act(B.moveCodi(id, col, list[i + 2] || null));
    } else act(B.moveCodi(id, how, null));
  };

  if (!d.loaded || !loaded)
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-stone-400">
        <Loader2 size={16} className="animate-spin" /> 드랍 보드를 불러오는 중…
      </div>
    );

  const ctx = { info, board, byDate, known, upcoming, act, moveBy, onDown, over, dragId: dragView?.id, setCol, today };
  const empty = !board.days.length && !board.undated.length;

  return (
    <div className="pb-16">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-stone-900">드랍 보드</h1>
          <p className="mt-1 text-sm text-stone-500">
            칸 안 위 → 아래 = 등록 순서 · <b className="font-semibold text-stone-700">맨 아래 카드가 카페24 목록 맨 위</b>에 와요. 드랍은 일·월·화 18:00.
          </p>
          <p className="mt-0.5 text-xs text-stone-400">카드를 끌어 옮기세요(폰은 사진을 잡고). 이 보드에서는 카페24 등록·진열이 일어나지 않아요.</p>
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

      {err && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <span className="flex-1">{err}</span>
          <button type="button" onClick={() => setErr("")} aria-label="닫기" className="text-rose-400 hover:text-rose-700">
            <X size={16} />
          </button>
        </div>
      )}

      {empty && (
        <div className="mb-3 rounded-xl border border-dashed border-stone-300 bg-white px-4 py-3 text-sm text-stone-500">
          아직 보드가 비어 있어요. '안 놓은 코디'에서 카드를 날짜 칸으로 끌어다 놓으세요.
        </div>
      )}

      <div className="xl:flex xl:items-start xl:gap-4">
        <div className="min-w-0 flex-1 space-y-5">
          {past.length > 0 && (
            <section>
              <button type="button" onClick={() => setPastOpen((v) => !v)} className="flex items-center gap-1 text-sm font-medium text-stone-500 hover:text-stone-800">
                {pastOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                이미 드랍한 날 {past.length}
                <span className="font-normal text-stone-400">· {past.map((x) => B.dayLabel(x.date)).join(", ")}</span>
              </button>
              {pastOpen && (
                <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-3">
                  {past.map((x) => (
                    <DayColumn key={x.date} day={x} ctx={ctx} past />
                  ))}
                </div>
              )}
            </section>
          )}

          {rows.map(([sun, dates]) => (
            <section key={sun}>
              <h2 className="mb-2 text-sm font-semibold text-stone-700">
                {weekName(sun, today)} <span className="font-normal text-stone-400">· {md(sun)} 주</span>
              </h2>
              <div className="grid grid-cols-1 gap-3 md:[grid-template-columns:repeat(var(--n),minmax(0,1fr))]" style={{ "--n": dates.length }}>
                {dates.map((date) => (
                  <DayColumn key={date} day={dayOf(date)} ctx={ctx} />
                ))}
              </div>
            </section>
          ))}

          <button type="button" onClick={() => setWeeks((w) => w + 1)} className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-600 hover:bg-stone-50">
            <Plus size={15} /> 한 주 더
          </button>
        </div>

        <aside className="mt-6 space-y-3 xl:sticky xl:top-4 xl:mt-0 xl:max-h-[calc(100vh-2rem)] xl:w-[300px] xl:shrink-0 xl:overflow-y-auto xl:pb-4">
          <Column k={B.UNDATED} list={board.undated} ctx={ctx} head={<ColTitle title="날짜 미정" sub={`${board.undated.length}개`} />} hint="날짜를 아직 못 정한 코디" />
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
        </aside>
      </div>

      {dragView && (
        <div ref={ghostRef} className="pointer-events-none fixed left-0 top-0 z-50" style={{ width: dragView.w, transform: `translate(${dragView.x}px, ${dragView.y}px) rotate(1.5deg)` }}>
          <CardBody id={dragView.id} ctx={ctx} ghost />
        </div>
      )}
    </div>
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

function DayColumn({ day, ctx, past }) {
  const { info, today, act } = ctx;
  const n = B.daysUntil(day.date, today);
  const badge = past ? "지난 날" : n === 0 ? "오늘 18:00" : n === 1 ? "내일" : `D-${n}`;
  const tone = past ? "bg-stone-100 text-stone-500" : n === 0 ? "bg-rose-600 text-white" : n <= 2 ? "bg-rose-50 text-rose-700" : "bg-stone-100 text-stone-600";
  const its = day.codis.map((id) => info[id]).filter(Boolean);
  const fresh = its.reduce((s, o) => s + o.stats.fresh, 0);
  const noPrice = its.reduce((s, o) => s + o.stats.noPrice, 0);
  const main = day.main && info[day.main];
  const mainNotLast = day.main && day.codis[day.codis.length - 1] !== day.main;
  const head = (
    <>
      <ColTitle title={B.dayLabel(day.date)} badge={badge} badgeTone={tone} sub={day.codis.length ? `코디 ${day.codis.length} · 새 상품 ${fresh}` : ""} />
      {day.codis.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          {main ? (
            <span className="inline-flex min-w-0 items-center gap-1 text-amber-700">
              <Star size={12} className="shrink-0 fill-amber-400 text-amber-500" />
              <span className="truncate">{main.name}</span>
            </span>
          ) : (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700">메인 미정</span>
          )}
          {noPrice > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">판매가 빈칸 {noPrice}</span>}
        </div>
      )}
      {mainNotLast && <p className="mt-1 text-[11px] text-amber-700">★ 메인이 맨 아래가 아니에요 — 맨 아래가 카페24 목록 맨 위예요.</p>}
      <MemoInput value={day.memo} onSave={(v) => act(B.setMemo(day.date, v))} />
    </>
  );
  return <Column k={day.date} list={day.codis} ctx={ctx} head={head} isDate main={day.main} dim={past} />;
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
      className="mt-2 w-full rounded-lg border border-transparent bg-stone-50 px-2 py-1 text-xs text-stone-700 outline-none placeholder:text-stone-400 hover:border-stone-200 focus:border-rose-500 focus:bg-white"
    />
  );
}

function Column({ k, list, ctx, head, hint, foot, isDate, main, dim }) {
  const { over, dragId, setCol } = ctx;
  const here = over?.col === k;
  const line = <div className="my-1 h-1 rounded-full bg-rose-500" />;
  return (
    <div
      ref={(el) => setCol(k, el)}
      data-col={k}
      className={
        "rounded-2xl border bg-white p-3 transition-colors " +
        (here ? "border-rose-400 ring-2 ring-rose-200 " : "border-stone-200 ") +
        (dim ? "opacity-80" : "")
      }
    >
      {head}
      {hint && <p className="mt-0.5 text-[11px] text-stone-400">{hint}</p>}
      <div className="mt-2 min-h-14 space-y-1.5">
        {list.map((id, i) => (
          <div key={id}>
            {here && over.before === id && dragId !== id && line}
            <Card id={id} col={k} idx={i} list={list} ctx={ctx} isDate={isDate} isMain={main === id} lifted={dragId === id} />
          </div>
        ))}
        {here && over.before == null && line}
        {!list.length && !here && <p className="rounded-xl border border-dashed border-stone-200 py-4 text-center text-xs text-stone-400">{isDate ? "여기로 끌어다 놓기" : "비어 있어요"}</p>}
      </div>
      {foot}
    </div>
  );
}

function Card({ id, col, idx, list, ctx, isDate, isMain, lifted }) {
  return (
    <div data-card={id} onPointerDown={(e) => ctx.onDown(e, id)} className={"cursor-grab select-none active:cursor-grabbing " + (lifted ? "opacity-30" : "")}>
      <CardBody id={id} col={col} idx={idx} list={list} ctx={ctx} isDate={isDate} isMain={isMain} />
    </div>
  );
}

function CardBody({ id, col, idx, list, ctx, isDate, isMain, ghost }) {
  const { info, board, byDate, known, upcoming, act, moveBy } = ctx;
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
  const { c, name, stats, cover, date } = o;
  const own = board.models[id] || "";
  const auto = B.autoModel(c, byDate);
  const model = own || auto;
  return (
    <div className={"flex gap-2.5 rounded-xl border bg-white p-2 " + (ghost ? "border-rose-300 shadow-xl" : isMain ? "border-amber-300 bg-amber-50/40" : "border-stone-200 hover:border-stone-300")}>
      <div data-handle className="relative shrink-0 touch-none">
        <Photo url={cover} className="h-20 w-[60px] rounded-lg [&_img]:pointer-events-none" />
        {isDate && <span className="absolute left-1 top-1 rounded-md bg-black/60 px-1.5 text-[11px] font-semibold leading-5 text-white">{idx + 1}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-1">
          <p className="line-clamp-2 flex-1 text-[13px] font-medium leading-snug text-stone-800" title={name}>
            {name}
          </p>
          {isDate && !ghost && (
            <button
              type="button"
              onClick={() => act(B.toggleMain(col, id))}
              aria-label={isMain ? "메인 끄기" : "메인으로"}
              title={isMain ? "메인 끄기" : "이 날 메인으로"}
              className={"-mr-1 -mt-1 rounded-lg p-1.5 " + (isMain ? "text-amber-500" : "text-stone-300 hover:bg-stone-100 hover:text-amber-500")}
            >
              <Star size={16} className={isMain ? "fill-amber-400" : ""} />
            </button>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
          <span className="relative inline-flex">
            <span className={"rounded-full px-2 py-0.5 font-medium " + (model ? "bg-stone-100 text-stone-700" : "bg-amber-50 text-amber-700")}>{model || "모델?"}</span>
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
          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">새 상품 {stats.fresh}</span>
          {stats.fresh > 0 &&
            (stats.noPrice > 0 ? (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">판매가 빈칸 {stats.noPrice}</span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">판매가 ✓</span>
            ))}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-400">
          {date && <span>{md(date)} 촬영</span>}
          {!ghost && (
            <span className="relative ml-auto inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-stone-500 hover:bg-stone-100">
              <ArrowUpDown size={11} /> 옮기기
              <select
                aria-label="옮기기"
                value=""
                onChange={(e) => e.target.value && moveBy(id, col, list, e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                <option value="">옮기기</option>
                {col !== B.TRAY && idx > 0 && <option value="up">위로 한 칸</option>}
                {col !== B.TRAY && idx < list.length - 1 && <option value="down">아래로 한 칸</option>}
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
              </select>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
