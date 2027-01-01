/**
 * 촬영 › 사진 순서 (2027-01-02) — 상품마다 상세 사진 순서·뺄 사진·썸네일을 정하고 [이대로 넣기]. 저장·PC 잇기는 lib/photoSort.js 머리말.
 * 세원: "사진 순서 erp에서 정할 수 있게 만들어 줄래? … 이것도 셀렉처럼 만드는게 나을까? … 상세 순서 변경하기가 너무 어려워서 드래그도 안되고"
 * 옮기는 길 셋 — 끌기(폰은 꾹 눌러서, lib/useGridDrag.js) · 누르는 순서대로 · 여러 장 골라 맨 앞/맨 뒤.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronLeft, ChevronRight, Undo2, X } from "lucide-react";
import { dayLabel, todayYmd } from "../lib/dropBoard";
import { loadKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { bigOf, smallOf, urlOf, waiting, who } from "../lib/photoPick";
import * as S from "../lib/photoSort";
import { useGridDrag } from "../lib/useGridDrag";
import { useUrls } from "../lib/usePhotoUrls";
import PhotoSlide from "./PhotoSlide";
import { Sheet, SheetHead } from "./ShootBits";
import { Badge, Empty } from "./ui";

const BADGE = { todo: ["stone", "아직"], going: ["amber", "넣는 중"], fail: ["rose", "못 넣었어요"], done: ["emerald", "끝"] };

export default function PhotoSortPage({ online }) {
  const [days, setDays] = useState(null);
  const [bad, setBad] = useState(false);
  const [marks, setMarks] = useState({});
  const [open, setOpen] = useState("");

  const list = useMemo(() => S.byDate(days, todayYmd()), [days]);
  const ids = useMemo(() => list.flatMap((d) => d.products.map((p) => p.id)), [list]);
  const idSig = ids.join("|");
  const read = useCallback(
    () =>
      loadKey(S.SORT_DAYS, online, { items: [] })
        .then((v) => (setDays(v.items || []), setBad(false)))
        .catch(() => setBad(true)),
    [online],
  );
  useEffect(() => {
    read();
    const offs = [onSettingsChange((k) => k === S.SORT_DAYS && read()), watchKeys([S.SORT_DAYS], read, 8000)];
    return () => offs.forEach((f) => f());
  }, [read]);
  useEffect(() => {
    if (!idSig) return;
    const all = idSig.split("|");
    const again = () => S.loadMarks(all, online).then(setMarks, () => {});
    again();
    const keys = all.map(S.sortMark);
    const offs = [onSettingsChange((k) => keys.includes(k) && again()), watchKeys(keys, again, 8000)];
    return () => offs.forEach((f) => f());
  }, [idSig, online]);
  // 여기서 고친 것은 서버를 다시 안 읽고 바로 목록에
  const onMark = useCallback((id, m) => setMarks((x) => (x[id]?.at === m.at && x[id]?.put === m.put ? x : { ...x, [id]: { at: m.at, put: m.put } })), []);
  useUrls(useMemo(() => list.flatMap((d) => d.products.filter((p) => p.cover).map((p) => smallOf(S.shelf(p.id), p.cover))), [list]), online);

  if (!days) return <Empty title={bad ? "목록을 못 읽었어요" : "불러오는 중"} hint={bad ? "인터넷을 확인하고 새로고침해 주세요" : ""} />;
  const shown = open && list.flatMap((d) => d.products).find((p) => String(p.id) === open);
  return (
    <section data-sort-page>
      <h2 className="text-xl font-bold text-stone-900">사진 순서</h2>
      <p className="mt-0.5 mb-5 text-sm text-stone-500">상세 사진 순서와 썸네일을 정하면 사무실 PC가 상품 폴더에 넣어요.</p>
      {!list.length && <Empty title="순서를 정할 상품이 아직 없어요" hint="사무실 PC에 상품 폴더가 준비되면 여기에 저절로 올라와요" />}
      {list.map((d) => {
        const left = d.products.filter((p) => S.stateOf(p, marks[p.id]).k !== "done").length;
        return (
          <div key={d.id} className="mb-6" data-sort-day={d.id}>
            <h3 className="mb-2 flex items-baseline gap-2 text-base font-semibold text-stone-900">
              {d.id < todayYmd() ? `지난 드랍 ${dayLabel(d.id)}` : `${dayLabel(d.id)} 드랍`}
              <span className={"text-sm tabular-nums " + (left ? "text-rose-700" : "font-normal text-stone-500")}>{left ? `${left}개 남음` : "다 끝났어요"}</span>
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {d.products.map((p) => {
                const st = S.stateOf(p, marks[p.id]);
                const src = p.cover && urlOf(smallOf(S.shelf(p.id), p.cover));
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => setOpen(String(p.id))} className="flex w-full items-center gap-3 rounded-2xl border border-stone-200 bg-white p-2.5 text-left hover:border-stone-400">
                      <span className="block h-[92px] w-[69px] shrink-0 overflow-hidden rounded-lg bg-stone-200">{src && <img src={src} alt="" className="h-full w-full object-cover" />}</span>
                      <span className="min-w-0 flex-1">
                        <b className="line-clamp-2 text-sm leading-snug font-semibold text-stone-900">{p.item}</b>
                        <span className="mt-0.5 block text-[13px] text-stone-500 tabular-nums">
                          {p.vendor ? `${p.vendor}, ` : ""}사진 {p.n}장
                        </span>
                        {st.touched && <span className="mt-0.5 block text-[13px] text-amber-800">{st.again ? "다시 고친 것을 아직 안 넣었어요" : "고치던 것이 있어요"}</span>}
                      </span>
                      <span className="shrink-0">
                        <Badge tone={BADGE[st.k][0]}>{BADGE[st.k][1]}</Badge>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {shown && <Work key={open} p={shown} online={online} onMark={onMark} onClose={() => setOpen("")} />}
    </section>
  );
}

const grid = "grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(136px,1fr))]";
const btn = "min-h-11 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-800 hover:border-stone-500 disabled:border-stone-200 disabled:text-stone-400";
const main = "min-h-12 flex-1 rounded-xl bg-rose-700 px-4 text-base font-bold text-white hover:bg-rose-800 disabled:bg-stone-200 disabled:text-stone-500";

/** 사진 한 칸 — num 은 몇 번째, tag 는 아래 띠 글, sel 은 골랐는지 */
const Cell = memo(function Cell({ zone, h, src, num, hot, tag, sel, faint, mark, small, act, actText, onTap, onAct, onDown }) {
  return (
    <li data-sort-cell={h} onPointerDown={onDown && ((e) => onDown(e, zone, h))} className={"relative select-none [-webkit-touch-callout:none] " + (faint ? "opacity-30" : "")}>
      {mark && <span className={"pointer-events-none absolute inset-y-0 z-10 w-1.5 rounded-full bg-rose-600 " + (mark === "l" ? "-left-[7px]" : "-right-[7px]")} data-sort-mark />}
      <button type="button" aria-pressed={sel} aria-label={num ? `${num}번째 사진` : "사진"} onClick={() => onTap(h)} className={"block aspect-[3/4] w-full overflow-hidden rounded-lg bg-stone-200 " + (onDown ? "cursor-grab active:cursor-grabbing " : "") + (sel ? "ring-3 ring-rose-600" : "")}>
        {src && <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className="pointer-events-none h-full w-full object-cover" />}
      </button>
      {num > 0 && <span className={"pointer-events-none absolute top-1 left-1 flex items-center justify-center rounded-full font-bold tabular-nums " + (hot ? "h-8 min-w-8 bg-rose-700 px-1.5 text-base text-white" : "h-6 min-w-6 bg-stone-900/75 px-1.5 text-xs text-white")}>{num}</span>}
      {tag && <span className="pointer-events-none absolute inset-x-0 bottom-0 rounded-b-lg bg-rose-700 py-1 text-center text-[11px] leading-tight font-bold text-white">{tag}</span>}
      {act &&
        (small ? (
          <button type="button" data-nodrag aria-label={actText} onClick={() => onAct(h)} className="absolute top-0 right-0 flex h-9 w-9 items-start justify-end p-1">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-stone-900/75 text-white">
              <X size={14} />
            </span>
          </button>
        ) : (
          <button type="button" data-nodrag onClick={() => onAct(h)} className="absolute top-0 right-0 flex h-11 min-w-14 items-start justify-end p-1">
            <span className="rounded-full bg-stone-900/75 px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap text-white">{actText}</span>
          </button>
        ))}
    </li>
  );
});

function Work({ p, online, onClose, onMark }) {
  const [doc, setDoc] = useState(null);
  const [mk, setMk] = useState({ mark: null, state: "ok" });
  const [bad, setBad] = useState(false);
  const [tab, setTab] = useState("detail"); // 'detail' | 'thumb'
  const [mode, setMode] = useState(""); // '' | 'tap'(누르는 순서대로) | 'pick'(여러 장 고르기)
  const [taps, setTaps] = useState([]);
  const [base, setBase] = useState(null); // 누르는 동안은 사진 자리를 안 옮긴다 — 시작할 때 모습
  const [sel, setSel] = useState(() => new Set());
  const [past, setPast] = useState([]);
  const [at, setAt] = useState(null);
  const [asking, setAsking] = useState(false);
  const [say, setSay] = useState(null); // {t, bad}
  const store = useRef(null);
  const scroller = useRef(null);
  const key = S.sortKey(p.id);

  useEffect(() => {
    const M = S.openSort(p.id, online, (x) => {
      if (x.other) setPast([]); // 다른 기기에서 고친 것이 들어오면 여기 되돌리기는 비운다(남의 것을 지우지 않게)
      setMk(x);
      onMark(p.id, x.mark);
    });
    store.current = M;
    const read = () =>
      loadKey(key, online, {})
        .then((v) => (setDoc(v), setBad(false)))
        .catch(() => setBad(true));
    read();
    M.read().catch(() => setBad(true));
    const off = watchKeys([key], read, 6000);
    const keep = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      M.close();
      off();
      document.body.style.overflow = keep;
    };
  }, [p.id, key, online, onMark]);

  const ready = !!(doc?.groups && mk.mark);
  const folder = useMemo(() => (doc?.groups ? S.view(doc, null) : null), [doc]);
  const v = useMemo(() => (ready ? S.view(doc, mk.mark) : null), [ready, doc, mk.mark]);
  const labels = useMemo(() => Object.fromEntries((doc?.groups || []).map((g) => [g.key, g.label || (g.key ? g.key : "기본 사진")])), [doc]);
  const home = useMemo(() => S.homeOf(doc), [doc]);
  const shelf = useMemo(() => S.shelf(p.id), [p.id]);
  const all = useMemo(() => [...new Set([...home.keys(), ...(doc?.thumbs || [])])].sort(), [home, doc]);
  useUrls(useMemo(() => all.map((h) => smallOf(shelf, h)), [all, shelf]), online);
  const small = (h) => urlOf(smallOf(shelf, h));

  const save = (next) => store.current.edit(next, who());
  const change = (next) => {
    if (S.sameView(next, v)) return;
    setPast((x) => [...x.slice(-49), v]);
    setSay(null);
    save(next);
  };
  const tapTo = (t) => {
    setTaps(t);
    save(S.tapped(base, t));
  };
  const undo = () => {
    if (mode === "tap") return taps.length ? tapTo(taps.slice(0, -1)) : undefined;
    if (!past.length) return;
    setPast(past.slice(0, -1));
    setSay(null);
    save(past[past.length - 1]);
  };
  const startTap = () => {
    setBase(v);
    setTaps([]);
    setMode("tap");
  };
  const endTap = () => {
    if (taps.length) setPast((x) => [...x.slice(-49), base]);
    setMode("");
    setTaps([]);
  };
  const endPick = () => {
    setMode("");
    setSel(new Set());
  };
  useEffect(() => {
    const k = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const look = mode === "tap" ? base : v;
  const flat = useMemo(() => (look ? look.groups.flatMap((k) => look.order[k]) : []), [look]);
  const D = useGridDrag({
    scroller,
    idsOf: (h) => (tab === "detail" && mode === "pick" && sel.has(h) ? v.groups.flatMap((k) => v.order[k]).filter((x) => sel.has(x) && home.get(x) === home.get(h)) : [h]),
    onDrop: ({ zone, ids, before }) => change(zone === "t:" ? S.putThumb(v, ids[0], before) : S.put(v, zone.slice(2), ids, before)),
  });

  // 사진 칸은 자주 안 그리게 늘 같은 함수를 받는다
  const fn = useRef({});
  useLayoutEffect(() => {
    fn.current = {
      tap(h) {
        if (D.justDragged()) return;
        if (mode === "tap") tapTo(taps.includes(h) ? taps.filter((x) => x !== h) : [...taps, h]);
        else if (mode === "pick") setSel((s) => (s.has(h) ? new Set([...s].filter((x) => x !== h)) : new Set([...s, h])));
        else setAt(flat.indexOf(h));
      },
      out: (h) => change(S.takeOut(v, new Set([h]))),
      back: (h) => change(S.putBack(v, h, home.get(h))),
      thumb: (h) => !D.justDragged() && change(S.flipThumb(v, h)),
    };
  });
  const onTap = useCallback((h) => fn.current.tap(h), []);
  const onOut = useCallback((h) => fn.current.out(h), []);
  const onBack = useCallback((h) => fn.current.back(h), []);
  const onThumb = useCallback((h) => fn.current.thumb(h), []);

  const put = mk.mark?.put;
  const busy = waiting(put);
  const [slow, setSlow] = useState("");
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setSlow(put.id), 45000);
    return () => clearTimeout(t);
  }, [busy, put?.id]);

  const body = () => {
    const n = S.shownCount(v);
    const many = v.groups.length > 1;
    const same = S.sameView(v, folder);
    const isDone = same && !busy && put?.state !== "fail" && (!!p.doneAt || put?.state === "done");
    const failed = put?.state === "fail" && put.of === mk.mark.at;
    const line = say
      ? say.t
      : mk.state === "retry"
        ? "저장을 못 했어요. 저절로 다시 보내는 중이에요"
        : busy
          ? slow === put.id
            ? "사무실 PC가 꺼져 있으면 켜질 때 저절로 넣어요"
            : "사무실 PC가 상품 폴더에 넣는 중이에요"
          : failed
            ? `못 넣었어요. ${put.msg || "다시 눌러 주세요"}`
            : S.settled(mk.mark)
              ? doneLine(put, p)
              : mk.mark.at && !same
                ? "고친 것은 저장됐어요. 상품 폴더에는 아직 안 넣었어요"
                : "";
    const red = say?.bad || mk.state === "retry" || (failed && !say);
    const markAt = (zone, h) => (D.mark?.zone === zone && D.mark.h === h ? D.mark.side : "");
    const gone = (h) => !!D.drag?.ids.has(h);
    return (
      <>
        <div role="group" aria-label="무엇을 정할까요" className="grid shrink-0 grid-cols-2 gap-1 bg-white px-3 py-2">
          {[
            ["detail", `상세 순서 ${n}장`],
            ["thumb", p.noThumb ? "썸네일" : `썸네일 ${v.thumbs.length}장`],
          ].map(([k, t]) => (
            <button
              key={k}
              type="button"
              aria-pressed={tab === k}
              onClick={() => {
                if (mode === "tap") endTap();
                else endPick();
                setTab(k);
                scroller.current.scrollTop = 0;
              }}
              className={"min-h-11 rounded-xl text-sm font-bold tabular-nums " + (tab === k ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-700")}
            >
              {t}
            </button>
          ))}
        </div>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-8" data-sort-scroll>
          {tab === "detail" ? (
            <>
              {mode === "tap" ? (
                <p className="sticky top-0 z-20 -mx-3 mb-2 bg-amber-100 px-3 py-2.5 text-sm font-semibold text-amber-950">원하는 순서대로 누르세요. 안 누른 사진은 지금 순서대로 뒤에 붙어요.</p>
              ) : mode === "pick" ? (
                <p className="sticky top-0 z-20 -mx-3 mb-2 bg-amber-100 px-3 py-2.5 text-sm font-semibold text-amber-950">{sel.size ? `${sel.size}장 골랐어요. 그중 하나를 끌면 같이 옮겨져요.` : "옮길 사진을 모두 누르세요."}</p>
              ) : (
                <div className="mb-3">
                  <div className="grid grid-cols-3 gap-2 sm:flex">
                    <button type="button" onClick={startTap} className={btn + " px-1 sm:px-4"}>
                      누르는 순서대로
                    </button>
                    <button type="button" onClick={() => setMode("pick")} className={btn + " px-1 sm:px-4"}>
                      여러 장 고르기
                    </button>
                    <button type="button" disabled={same} onClick={() => (change(folder), setSay({ t: "처음 순서로 돌려놨어요. 위쪽 되돌리기를 누르면 고친 순서로 돌아가요" }))} className={btn + " px-1 sm:px-4"}>
                      처음 순서로
                    </button>
                  </div>
                  <p className="mt-2 text-[13px] text-stone-500">
                    <span className="hidden [@media(pointer:coarse)]:inline">꾹 눌러서 끌면 옮겨져요. 짧게 누르면 크게 보여요.</span>
                    <span className="[@media(pointer:coarse)]:hidden">마우스로 끌면 옮겨져요. 누르면 크게 보여요.</span>
                  </p>
                </div>
              )}
              {look.groups.map((k, gi) => (
                <div key={k} className="mb-6">
                  {many && (
                    <div className="mb-2 flex items-center gap-2">
                      <h3 className="mr-auto min-w-0 text-base font-semibold text-stone-900">
                        {labels[k]} <span className="text-sm font-normal text-stone-500 tabular-nums">{look.order[k].length}장</span>
                      </h3>
                      {!mode && (
                        <>
                          <button type="button" disabled={!gi} onClick={() => change(S.moveGroup(v, k, -1))} className={btn + " flex items-center gap-1"}>
                            <ArrowUp size={16} /> 위로
                          </button>
                          <button type="button" disabled={gi === look.groups.length - 1} onClick={() => change(S.moveGroup(v, k, 1))} className={btn + " flex items-center gap-1"}>
                            <ArrowDown size={16} /> 아래로
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  <ul className={grid} data-sort-zone={"d:" + k}>
                    {look.order[k].map((h, i) => {
                      const t = mode === "tap" ? taps.filter((x) => home.get(x) === k).indexOf(h) + 1 : 0;
                      return (
                        <Cell
                          key={h}
                          zone={"d:" + k}
                          h={h}
                          src={small(h)}
                          num={mode === "tap" ? t : i + 1}
                          hot={mode === "tap"}
                          tag={!mode && h === flat[0] ? "상세 표지가 돼요" : ""}
                          sel={mode === "tap" ? t > 0 : sel.has(h)}
                          faint={gone(h)}
                          mark={markAt("d:" + k, h)}
                          act={!mode}
                          actText="빼기"
                          onTap={onTap}
                          onAct={onOut}
                          onDown={mode === "tap" ? undefined : D.onDown}
                        />
                      );
                    })}
                  </ul>
                  {!look.order[k].length && <p className="rounded-xl bg-stone-100 px-3 py-4 text-sm text-stone-500">사진을 모두 뺐어요.</p>}
                </div>
              ))}
              {!mode && v.out.length > 0 && (
                <div className="mt-8 border-t border-stone-200 pt-4" data-sort-out>
                  <h3 className="text-base font-semibold text-stone-900">
                    뺀 사진 <span className="tabular-nums">{v.out.length}</span>장
                  </h3>
                  <p className="mb-2 text-[13px] text-stone-500">지운 게 아니에요. 누르면 {many ? "그 색 " : "상세 "}맨 뒤로 다시 들어가요.</p>
                  <ul className={grid}>
                    {v.out.map((h) => (
                      <Cell key={h} h={h} src={small(h)} tag="" act actText="다시 넣기" onTap={onBack} onAct={onBack} />
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : p.noThumb ? (
            <p className="mt-6 rounded-2xl bg-stone-100 px-4 py-6 text-center text-[15px] text-stone-700">잡화는 누끼 썸네일을 따로 써요.</p>
          ) : (
            <>
              <div className="mt-1 mb-6 flex items-start gap-3 sm:gap-6">
                <Preview shelf={shelf} list={v.thumbs} online={online} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold text-stone-900">
                    고른 썸네일 <span className="tabular-nums">{v.thumbs.length}</span>장
                  </h3>
                  <p className="mb-2 text-[13px] text-stone-500">{v.thumbs.length ? "끌면 순서가 바뀌어요." : "아래 상세 사진에서 눌러 고르세요."}</p>
                  <ul className="grid grid-cols-3 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(104px,1fr))]" data-sort-zone="t:">
                    {v.thumbs.map((h, i) => (
                      <Cell key={h} zone="t:" h={h} src={small(h)} num={i + 1} faint={gone(h)} mark={markAt("t:", h)} small act actText="썸네일에서 빼기" onTap={noop} onAct={onThumb} onDown={D.onDown} />
                    ))}
                  </ul>
                </div>
              </div>
              {[...v.groups.map((k) => [many ? labels[k] : "상세 사진에서 고르기", v.order[k]]), ["상세에서 뺀 사진", v.out]]
                .filter((x) => x[1].length)
                .map(([t, hs]) => (
                  <div key={t} className="mb-6">
                    <h3 className="mb-2 text-base font-semibold text-stone-900">{t}</h3>
                    <ul className={grid}>
                      {hs.map((h) => (
                        <Cell key={h} h={h} src={small(h)} num={v.thumbs.indexOf(h) + 1} hot sel={v.thumbs.includes(h)} onTap={onThumb} />
                      ))}
                    </ul>
                  </div>
                ))}
            </>
          )}
        </div>
        <footer className="shrink-0 border-t border-stone-200 bg-white px-3 pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
          {line && !mode && (
            <p role="status" className={"mb-1.5 text-center text-sm " + (red ? "font-semibold text-rose-700" : "text-stone-600")}>
              {line}
            </p>
          )}
          {mode === "tap" ? (
            <div className="flex gap-2">
              <button type="button" disabled={!taps.length} onClick={() => tapTo([])} className={btn + " min-h-12"}>
                처음부터 다시
              </button>
              <button type="button" onClick={endTap} className={main}>
                {taps.length ? `다 눌렀어요 ${taps.length}장` : "그만두기"}
              </button>
            </div>
          ) : mode === "pick" ? (
            <div className="grid grid-cols-4 gap-2 sm:flex">
              {[
                ["맨 앞으로", () => S.toEnd(v, sel, true)],
                ["맨 뒤로", () => S.toEnd(v, sel, false)],
                ["빼기", () => S.takeOut(v, sel)],
              ].map(([t, f]) => (
                <button key={t} type="button" disabled={!sel.size} onClick={() => (change(f()), setSel(new Set()))} className={btn + " min-h-12 px-1 sm:px-5"}>
                  {t}
                </button>
              ))}
              <button type="button" onClick={endPick} className="min-h-12 rounded-xl bg-stone-900 px-1 text-sm font-bold text-white sm:ml-auto sm:px-6">
                그만
              </button>
            </div>
          ) : (
            <button type="button" disabled={busy || isDone || !n} onClick={() => (setSay(null), setAsking(true))} className={main + " w-full"}>
              {busy ? "넣는 중" : isDone ? "상품 폴더에 넣었어요" : "이대로 넣기"}
            </button>
          )}
        </footer>
        {at != null && flat.length > 0 && (
          <Big
            shelf={shelf}
            list={flat}
            start={Math.min(at, flat.length - 1)}
            online={online}
            onFront={(h) => change(S.toEnd(v, new Set([h]), true))}
            onOut={(h) => change(S.takeOut(v, new Set([h])))}
            onClose={() => setAt(null)}
          />
        )}
        {asking && (
          <Sheet onClose={() => setAsking(false)}>
            <SheetHead title="상품 폴더에 넣기" onClose={() => setAsking(false)} />
            <div className="space-y-2 px-4 py-4 text-[15px] leading-relaxed text-stone-700">
              <p>
                <b className="text-stone-900">상세 사진 {n}장</b>을 지금 보이는 순서로 맞춰요.
                {v.out.length > 0 && ` 뺀 사진 ${v.out.length}장은 지우지 않고 따로 둬요.`}
              </p>
              {!p.noThumb &&
                (v.thumbs.length ? (
                  <p>
                    <b className="text-stone-900">썸네일 {v.thumbs.length}장</b>
                    {v.thumbs.length > 1 ? "은 움직이는 그림으로 만들어요." : "을 넣어요."}
                  </p>
                ) : (
                  <p className="rounded-xl bg-amber-50 px-3 py-2.5 font-semibold text-amber-900">썸네일을 아직 안 골랐어요. 상세 순서만 넣고 싶으면 그대로 넣어 주세요.</p>
                ))}
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-2 px-4 pb-4">
              <button type="button" onClick={() => setAsking(false)} className={btn + " min-h-12 px-5 font-bold"}>
                닫기
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsking(false);
                  store.current.ask(v, doc, who()).catch((e) => setSay({ t: e.message || "보내지 못했어요. 다시 눌러 주세요", bad: true }));
                }}
                className={main}
              >
                넣기
              </button>
            </div>
          </Sheet>
        )}
        {D.drag && (
          <div ref={D.ghost} className="pointer-events-none fixed top-0 left-0 z-50" style={{ transform: `translate(${D.drag.x}px, ${D.drag.y}px)` }} data-sort-ghost>
            <div className="relative -translate-x-1/2 -translate-y-2/3 rotate-2" style={{ width: D.drag.w }}>
              {small(D.drag.h) && <img src={small(D.drag.h)} alt="" className="aspect-[3/4] w-full rounded-lg object-cover opacity-90 shadow-2xl" />}
              {D.drag.ids.size > 1 && <span className="absolute -top-2 -right-2 flex h-8 min-w-8 items-center justify-center rounded-full bg-rose-700 px-2 text-sm font-bold text-white">{D.drag.ids.size}</span>}
            </div>
          </div>
        )}
      </>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-40 flex flex-col bg-stone-50 pt-[env(safe-area-inset-top)] text-stone-800" data-sort-work>
      <header className="flex shrink-0 items-center gap-1 border-b border-stone-200 bg-white py-1.5 pr-3 pl-1">
        <button type="button" onClick={onClose} aria-label="상품 목록으로" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-stone-100">
          <ArrowLeft size={22} />
        </button>
        <h2 className="line-clamp-2 min-w-0 flex-1 text-sm leading-tight font-semibold text-stone-900">
          {p.item}
          {p.vendor && <span className="ml-1.5 font-normal text-stone-500">{p.vendor}</span>}
        </h2>
        <button type="button" disabled={mode === "tap" ? !taps.length : !past.length} onClick={undo} className={btn + " flex shrink-0 items-center gap-1.5"}>
          <Undo2 size={17} /> 되돌리기
        </button>
      </header>
      {ready ? (
        body()
      ) : (
        <div className="flex-1 p-6">
          <Empty title={bad ? "사진 목록을 못 읽었어요" : doc && !doc.groups ? "사진을 올리는 중이에요" : "불러오는 중"} hint={bad ? "인터넷을 확인하고 다시 열어 주세요" : doc && !doc.groups ? "사무실 PC가 다 올리면 저절로 보여요" : ""} />
        </div>
      )}
    </div>,
    document.body,
  );
}

const noop = () => {};
const doneLine = (r, p) =>
  ["상품 폴더에 넣었어요", r.n && `상세 ${r.n}장`, r.out > 0 && `뺀 사진 ${r.out}장`, !p.noThumb && r.thumbs > 0 && (r.gif === 0 && r.thumbs > 1 ? `썸네일 ${r.thumbs}장(움직이는 그림은 못 만들었어요)` : `썸네일 ${r.thumbs}장`)].filter(Boolean).join(" · ");

/** 썸네일 미리 보기 — 3:4 로 가운데를 잘라 2.5초씩 */
function Preview({ shelf, list, online }) {
  const [at, setAt] = useState(0);
  useUrls(useMemo(() => list.map((h) => bigOf(shelf, h)), [list, shelf]), online);
  useEffect(() => {
    if (list.length < 2) return;
    const t = setInterval(() => setAt((i) => i + 1), 2500);
    return () => clearInterval(t);
  }, [list.length]);
  const i = list.length ? at % list.length : 0;
  return (
    <figure className="w-[112px] shrink-0 sm:w-[240px]" data-sort-preview={list[i] || ""}>
      <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-stone-200">
        {list.map((h, k) => {
          const src = urlOf(bigOf(shelf, h)) || urlOf(smallOf(shelf, h));
          return src && <img key={h} src={src} alt="" className={"absolute inset-0 h-full w-full object-cover " + (k === i ? "" : "invisible")} />;
        })}
        {!list.length && <span className="absolute inset-0 flex items-center justify-center px-2 text-center text-[13px] text-stone-500">고르면 여기에 미리 보여요</span>}
      </div>
      {list.length > 0 && (
        <figcaption className="mt-1.5 text-center text-[13px] text-stone-500 tabular-nums">
          미리 보기 {i + 1}/{list.length}
        </figcaption>
      )}
    </figure>
  );
}

/** 한 장씩 크게 — 옆으로 밀어 넘기기 */
function Big({ shelf, list, start, online, onFront, onOut, onClose }) {
  const [at, setAt] = useState(start);
  const [said, setSaid] = useState("");
  const box = useRef(null);
  const pin = useRef(start);
  const i = Math.min(at, list.length - 1);
  const from = Math.max(0, Math.floor((i - 4) / 30) * 30);
  useUrls(useMemo(() => list.slice(from, from + 70).map((h) => bigOf(shelf, h)), [list, from, shelf]), online, 70);
  useLayoutEffect(() => {
    pin.current = i;
  }, [i]);
  useLayoutEffect(() => {
    const el = box.current;
    const fit = () => (el.scrollLeft = pin.current * el.clientWidth);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 맨 앞으로·빼기로 사진이 자리를 바꾸면 브라우저가 옛 사진을 따라가서, 보던 자리로 다시 맞춘다
  useLayoutEffect(() => {
    box.current.scrollLeft = pin.current * box.current.clientWidth;
  }, [list]);
  const go = (n) => {
    const to = Math.min(list.length - 1, Math.max(0, n));
    setAt(to);
    setSaid("");
    box.current.scrollLeft = to * box.current.clientWidth;
  };
  useEffect(() => {
    const k = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(i + 1);
      else if (e.key === "ArrowLeft") go(i - 1);
      else return;
      e.stopPropagation();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  const h = list[i];
  const side = "flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-white disabled:opacity-30";
  const act = "min-h-12 flex-1 rounded-full border border-white/40 px-4 text-base font-bold text-white hover:bg-white/10 disabled:opacity-40 sm:max-w-48";
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black pt-[env(safe-area-inset-top)] text-white" data-sort-big={h}>
      <div className="flex shrink-0 items-center gap-2 py-1 pr-1 pl-4">
        <span className="text-sm tabular-nums">
          {i + 1} / {list.length}
        </span>
        {said && (
          <span role="status" className="flex items-center gap-1 text-sm font-semibold text-amber-300">
            <Check size={16} /> {said}
          </span>
        )}
        <button type="button" onClick={onClose} aria-label="닫기" className="ml-auto flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
          <X size={24} />
        </button>
      </div>
      <div
        ref={box}
        onScroll={(e) => {
          const n = Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1));
          if (n !== pin.current && list[n]) {
            setAt(n);
            setSaid("");
          }
        }}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain [scrollbar-width:none]"
      >
        {list.map((x, k) => (
          <div key={x} className="relative h-full w-full shrink-0 snap-center snap-always">
            {Math.abs(k - i) <= 2 && <PhotoSlide small={urlOf(smallOf(shelf, x))} big={urlOf(bigOf(shelf, x))} name={`${k + 1}번째 사진`} />}
          </div>
        ))}
      </div>
      <div className="flex shrink-0 items-center justify-center gap-2 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={() => go(i - 1)} disabled={!i} aria-label="앞 사진" className={side}>
          <ChevronLeft size={26} />
        </button>
        <button
          type="button"
          onClick={() => {
            onFront(h);
            go(0);
            setSaid("맨 앞으로 옮겼어요");
          }}
          disabled={!i}
          className={act}
        >
          맨 앞으로
        </button>
        <button
          type="button"
          onClick={() => {
            if (list.length === 1) onClose();
            onOut(h);
            setSaid("뺐어요");
          }}
          className={act}
        >
          빼기
        </button>
        <button type="button" onClick={() => go(i + 1)} disabled={i === list.length - 1} aria-label="다음 사진" className={side}>
          <ChevronRight size={26} />
        </button>
      </div>
    </div>
  );
}
