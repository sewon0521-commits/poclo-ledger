/**
 * 촬영 › 사진 셀렉 (2027-01-01) — 폰에서 촬영 원본을 넘겨 보며 별로 고르고 [A컷에 넣기]. 저장·PC 잇기는 lib/photoPick.js 머리말.
 * 세원: "혹시 사진 셀렉하는거 폰에서도 가능하게 할 수 있나??" (PC 는 바탕화면 '사진 셀렉', 별은 서로 이어진다)
 * [A컷 한번에 넣기]·[이보토에 넣기] = PhotoPickBulk (1/1 세원 "erp 사진셀렉 칸에도 A컷 한번에 넣기. 이보토 넣기 버튼")
 * [보정본 내보내기]도 PhotoPickBulk — 사무실 PC가 outOn 을 적어 둔 때만 보인다(이보토에서 내보내는 부분이 아직이면 숨김)
 * 첫 화면 = 드랍 보드 순서(1/1 세원 "사진 셀렉에서 드랍보드 순서대로 만들어줘"), 위 단추로 촬영일별로도 본다. 보드에서 옮기면 여기도 따라 바뀐다.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Star, X } from "lucide-react";
import { EMPTY, KEY as BOARD_KEY, todayYmd } from "../lib/dropBoard";
import { loadKey, md, onSettingsChange, watchKeys } from "../lib/shoot";
import { DAYS_KEY, NO_DAYS, bare, bigOf, byDrop, docKey, openMarks, outLeft, request, sendLeft, signUrls, smallOf, starred, urlOf, waiting } from "../lib/photoPick";
import PhotoPickBulk from "./PhotoPickBulk";
import { Sheet, SheetHead } from "./ShootBits";
import { Empty } from "./ui";

const GROUPS = [
  ["", "고를 코디"],
  ["2. 업데이트 예정", "업데이트 예정"],
  ["1. 완료", "완료"],
];
const who = () => {
  try {
    return { sewon: "세원", jiwon: "지원" }[localStorage.getItem("poclo_journal_me")] || "";
  } catch {
    return "";
  }
};

/** 보관 이름들의 주소를 받아 두고, 오면 다시 그린다 */
function useUrls(keys, online, chunk = 200) {
  const [, tick] = useState(0);
  const sig = keys.length ? `${keys.length}|${keys[0]}|${keys[keys.length - 1]}` : "";
  useEffect(() => {
    let stop = false;
    (async () => {
      for (let i = 0; i < keys.length && !stop; i += chunk) {
        const part = keys.slice(i, i + chunk);
        if (part.every(urlOf)) continue;
        for (let n = 0; n < 4 && !stop; n++) {
          try {
            await signUrls(part, online);
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 1500 * (n + 1)));
          }
        }
        if (!stop) tick((x) => x + 1);
      }
    })();
    return () => {
      stop = true;
    };
  }, [sig, online]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function PhotoPickPage({ online }) {
  const [days, setDays] = useState(null);
  const [bad, setBad] = useState(false);
  const [board, setBoard] = useState(EMPTY);
  const [day, setDay] = useState(""); // "" = 드랍 순서
  const [open, setOpen] = useState(null); // {id, date, day}
  const [bulk, setBulk] = useState(""); // "put" | "evo" | "out"
  const [outOn, setOutOn] = useState(false);
  const [mine, setMine] = useState({}); // 방금 고르고 나온 코디의 별 수 — PC 가 새로 적기 전까지

  const read = useCallback(
    () =>
      loadKey(DAYS_KEY, online, NO_DAYS)
        .then((v) => {
          setDays(v.items || []);
          setOutOn(!!v.outOn);
          setMine({});
          setBad(false);
        })
        .catch(() => setBad(true)),
    [online],
  );
  const readBoard = useCallback(
    () =>
      loadKey(BOARD_KEY, online, EMPTY)
        .then(setBoard)
        .catch(() => {}), // 못 읽으면 모두 '날짜 안 정함'으로 보인다
    [online],
  );
  useEffect(() => {
    sendLeft(online);
    read();
    readBoard();
    const again = (k) => (k === DAYS_KEY ? read() : k === BOARD_KEY && readBoard());
    const offs = [onSettingsChange(again), watchKeys([DAYS_KEY, BOARD_KEY], again, 8000)];
    return () => offs.forEach((f) => f());
  }, [online, read, readBoard]);

  const cur = day && days?.find((d) => d.id === day);
  const groups = useMemo(() => {
    if (!days) return [];
    if (!cur) return byDrop(days, board, todayYmd());
    return GROUPS.map(([g, title]) => ({ key: g, title, list: cur.codis.filter((c) => (c.g || "") === g).map((c) => ({ ...c, day: cur.id, date: cur.date })), away: [] })).filter((x) => x.list.length);
  }, [days, board, cur]);
  useUrls(useMemo(() => groups.flatMap((x) => x.list.filter((c) => c.cover).map((c) => smallOf(c, c.cover))), [groups]), online);

  if (!days) return <Empty title={bad ? "목록을 못 읽었어요" : "불러오는 중"} hint={bad ? "인터넷을 확인하고 새로고침해 주세요" : ""} />;
  if (!days.length) return <Empty title="고를 촬영본이 아직 없어요" hint="사무실 PC에 촬영본 폴더가 생기면 여기에 저절로 올라와요" />;
  const all = byDrop(days, board, todayYmd()).flatMap((x) => x.list);
  const toPut = all.filter((c) => c.left > 0 || (mine[c.id] ?? c.stars) !== c.stars);
  const toEvo = all.filter((c) => c.evo > 0);
  const toOut = outOn ? all.filter(outLeft) : [];
  const shown = open && days.find((d) => d.id === open.day)?.codis.find((c) => c.id === open.id);
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-bold text-stone-900">사진 셀렉</h2>
        {[["", "드랍 순서"], ...days.filter((d) => !d.old).map((d) => [d.id, `${md(d.date)} 촬영`])].map(([id, t]) => {
          const on = id === (cur ? cur.id : "");
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => setDay(id)} className={"min-h-11 rounded-full border px-4 text-sm font-semibold " + (on ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-600")}>
              {t}
            </button>
          );
        })}
      </div>
      <div className="mb-5 grid grid-cols-2 gap-2 sm:flex">
        {[
          ["put", "A컷 한번에 넣기", toPut.length],
          ["evo", "이보토에 넣기", toEvo.length],
          ...(outOn ? [["out", "보정본 내보내기", toOut.length]] : []),
        ].map(([k, t, n]) => (
          <button key={k} type="button" onClick={() => setBulk(k)} className={"flex min-h-12 items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 text-sm font-bold text-stone-900 hover:border-stone-500 " + (k === "out" ? "col-span-2" : "")}>
            {t}
            {n > 0 && <span className={"rounded-full px-2 py-0.5 text-xs tabular-nums " + (k === "out" ? "bg-stone-200 text-stone-700" : "bg-rose-700 text-white")}>{n}</span>}
          </button>
        ))}
      </div>
      {groups.map(({ key, title, list, away }) => {
        return (
          <div key={key} className="mb-6" data-pick-group={key}>
            <h3 className={"mb-2 font-semibold " + (cur ? "text-sm text-stone-500" : "text-base text-stone-900")}>
              {title} {(cur || key === "rest") && list.length}
              {away.length > 0 && <span className="ml-2 text-[13px] font-normal text-stone-500">{away.join("·")}번 코디는 촬영 사진이 아직 없어요</span>}
            </h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {list.map((c) => {
                const stars = mine[c.id] ?? c.stars;
                const src = c.cover && urlOf(smallOf(c, c.cover));
                return (
                  <li key={c.id}>
                    <button type="button" disabled={!c.ready} onClick={() => setOpen({ id: c.id, date: c.date, day: c.day })} className="flex w-full items-center gap-3 rounded-2xl border border-stone-200 bg-white p-2.5 text-left hover:border-stone-400 disabled:opacity-60">
                      <span className="block h-[92px] w-[69px] shrink-0 overflow-hidden rounded-lg bg-stone-200">{src && <img src={src} alt="" className="h-full w-full object-cover" />}</span>
                      <span className="min-w-0 flex-1">
                        <b className="line-clamp-3 text-sm leading-snug font-semibold text-stone-900">
                          {c.no ? `${c.no}. ` : ""}
                          {c.name}
                        </b>
                        <span className="mt-1 flex flex-wrap gap-x-2 text-[13px] text-stone-500 tabular-nums">
                          {!cur && <span>{md(c.date)} 촬영</span>}
                          {c.ready < c.n ? <span>사진 올리는 중 {c.ready}/{c.n}</span> : <span>사진 {c.n}장</span>}
                          {stars > 0 && <span className="font-semibold text-amber-700">★ {stars}장</span>}
                          {c.acut > 0 && <span className="font-semibold text-emerald-700">A컷 {c.acut}장</span>}
                          {c.acut > 0 && c.evo === 0 && <span>{outOn && c.out?.n > 0 && !outLeft(c) ? "보정본 내보냄" : "이보토에 있음"}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {shown && <Work key={open.id} codi={{ ...open, name: shown.name, ready: shown.ready, acut: shown.acut, evo: shown.evo, out: outOn ? shown.out : null }} online={online} onClose={(n) => (n != null && setMine((v) => ({ ...v, [open.id]: n })), setOpen(null))} />}
      {bulk && <PhotoPickBulk kind={bulk} list={{ put: toPut, evo: toEvo, out: toOut }[bulk]} by={who()} online={online} onClose={() => setBulk("")} />}
    </section>
  );
}

const Cell = memo(function Cell({ i, f, src, on, inA, onOpen, onStar }) {
  return (
    <li className="relative" data-pick-cell={f.n}>
      <button type="button" onClick={() => onOpen(i)} aria-label={`${bare(f.n)} 크게 보기`} className={"block aspect-[3/4] w-full overflow-hidden rounded-lg bg-stone-200 " + (on ? "ring-3 ring-amber-400" : "")}>
        {src && <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
      </button>
      {inA && <span className="absolute top-1 left-1 rounded-md bg-emerald-700 px-1.5 py-0.5 text-[11px] font-bold text-white">A컷</span>}
      <button type="button" aria-pressed={on} aria-label={`${bare(f.n)} 별`} onClick={() => onStar(f.n)} className="absolute right-0 bottom-0 flex h-12 w-12 items-end justify-end p-1.5">
        <span className={"flex h-8 w-8 items-center justify-center rounded-full " + (on ? "bg-amber-400 text-stone-900" : "bg-black/45 text-white")}>
          <Star size={17} className={on ? "fill-stone-900" : ""} />
        </span>
      </button>
    </li>
  );
});

function Work({ codi, online, onClose }) {
  const [doc, setDoc] = useState(null);
  const [mk, setMk] = useState({ m: null, put: null, evo: null, out: null, state: "ok" });
  const [only, setOnly] = useState(null); // ★ 고른 것만 볼 때의 이름들(누른 순간의 것 — 별을 빼도 그 자리에 남게)
  const [at, setAt] = useState(null);
  const [asking, setAsking] = useState(false);
  const [evoOpen, setEvoOpen] = useState(""); // "evo" | "out"
  const [say, setSay] = useState("");
  const marks = useRef(null);
  const key = docKey(codi);
  const [bad, setBad] = useState(false);

  useEffect(() => {
    const M = openMarks(codi, online, setMk);
    marks.current = M;
    const read = () =>
      loadKey(key, online, { files: [] })
        .then((v) => (setDoc(v), setBad(false)))
        .catch(() => setBad(true));
    read();
    M.read().catch(() => setBad(true));
    const off = watchKeys([key], read, 8000);
    const keep = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      M.close();
      off();
      document.body.style.overflow = keep;
    };
  }, [key, online]); // eslint-disable-line react-hooks/exhaustive-deps

  const files = useMemo(() => (doc?.files || []).map(([n, h]) => ({ n, h })), [doc]);
  const have = useMemo(() => new Set(files.map((f) => f.n)), [files]);
  const stars = useMemo(() => new Set([...starred(mk.m)].filter((n) => have.has(n))), [mk.m, have]);
  const inA = useMemo(() => new Set(doc?.a || []), [doc]);
  const list = useMemo(() => (only ? files.filter((f) => only.has(f.n)) : files), [files, only]);
  useUrls(useMemo(() => files.map((f) => smallOf(codi, f.h)), [files]), online); // eslint-disable-line react-hooks/exhaustive-deps

  const now = useRef(stars);
  now.current = stars;
  const star = useCallback((n) => marks.current?.star(n, !now.current.has(n)), []);
  const openAt = useCallback((i) => setAt(i), []);

  const ready = doc && mk.m;
  const put = mk.put;
  const busy = waiting(put);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const t = setTimeout(() => setSlow(true), 45000);
    return () => clearTimeout(t);
  }, [busy, put?.id]);

  const line = say || (mk.state === "retry" ? "저장을 못 했어요. 저절로 다시 보내는 중이에요" : busy ? (slow ? "사무실 PC가 꺼져 있으면 켜질 때 저절로 넣어요" : "사무실 PC가 A컷 폴더에 넣는 중이에요") : put?.state === "done" ? doneLine(put) : put?.state === "fail" ? "A컷에 넣지 못했어요. 다시 눌러 주세요" : "");
  const add = [...stars].filter((n) => !inA.has(n)).length;
  const side = "min-h-12 shrink-0 rounded-xl border border-stone-300 bg-white px-4 text-sm font-bold text-stone-900 disabled:border-stone-200 disabled:text-stone-400 " + (codi.evo > 0 && codi.out?.n > 0 ? "grow sm:grow-0" : ""); // 둘 다 보이면 폰에선 한 줄을 나눠 쓴다

  return createPortal(
    <div className="fixed inset-0 z-40 flex flex-col bg-stone-50 pt-[env(safe-area-inset-top)] text-stone-800" data-pick-work>
      <header className="flex shrink-0 items-center gap-1 border-b border-stone-200 bg-white py-1.5 pr-3 pl-1">
        <button type="button" onClick={() => onClose(ready ? stars.size : null)} aria-label="코디 목록으로" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-stone-100">
          <ArrowLeft size={22} />
        </button>
        <h2 className="line-clamp-2 min-w-0 flex-1 text-sm leading-tight font-semibold text-stone-900">{codi.name}</h2>
      </header>
      {!ready ? (
        <div className="flex-1 p-6">
          <Empty title={bad ? "사진 목록을 못 읽었어요" : "불러오는 중"} hint={bad ? "인터넷을 확인하고 다시 열어 주세요" : ""} />
        </div>
      ) : (
        <>
          <div role="group" aria-label="보기" className="grid shrink-0 grid-cols-2 gap-1 bg-white px-3 py-2">
            {[
              [false, `전체 ${files.length}`],
              [true, `★ 고른 것 ${stars.size}`],
            ].map(([k, t]) => (
              <button key={t.slice(0, 2)} type="button" aria-pressed={!!only === k} onClick={() => setOnly(k ? new Set(stars) : null)} className={"min-h-11 rounded-xl text-sm font-bold tabular-nums " + (!!only === k ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600")}>
                {t}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-1 pb-6" data-pick-grid>
            {list.length ? (
              <ul className="grid grid-cols-3 gap-2 p-1 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
                {list.map((f, i) => (
                  <Cell key={f.n} i={i} f={f} src={urlOf(smallOf(codi, f.h))} on={stars.has(f.n)} inA={inA.has(f.n)} onOpen={openAt} onStar={star} />
                ))}
              </ul>
            ) : (
              <Empty title="아직 고른 사진이 없어요" hint="사진 오른쪽 아래 별을 누르면 여기에 모여요" />
            )}
          </div>
          <footer className="shrink-0 border-t border-stone-200 bg-white px-3 pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            {line && (
              <p role="status" className={"mb-1.5 text-center text-sm " + (mk.state === "retry" || put?.state === "fail" || say ? "font-semibold text-rose-700" : "text-stone-600")}>
                {line}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {inA.size > 0 && codi.evo != null && (codi.evo > 0 || waiting(mk.evo) || !codi.out?.n) && (
                <button type="button" disabled={!codi.evo || waiting(mk.evo)} onClick={() => setEvoOpen("evo")} className={side}>
                  {waiting(mk.evo) ? "이보토에 넣는 중" : codi.evo ? "이보토에 넣기" : "이보토에 있음"}
                </button>
              )}
              {codi.out?.n > 0 && (
                <button type="button" disabled={!outLeft(codi) || waiting(mk.out)} onClick={() => setEvoOpen("out")} className={side}>
                  {waiting(mk.out) ? "내보내는 중" : outLeft(codi) ? "보정본 내보내기" : "보정본 내보냄"}
                </button>
              )}
              <button type="button" disabled={busy || (!stars.size && !inA.size)} onClick={() => (setSay(""), setAsking(true))} className="min-h-12 min-w-40 flex-1 rounded-xl bg-rose-700 text-base font-bold text-white hover:bg-rose-800 disabled:bg-stone-200 disabled:text-stone-400">
                {busy ? "넣는 중" : `A컷에 넣기 ${stars.size}장`}
              </button>
            </div>
          </footer>
        </>
      )}
      {at != null && list.length > 0 && <Viewer codi={codi} list={list} start={Math.min(at, list.length - 1)} stars={stars} inA={inA} online={online} onStar={star} onClose={() => setAt(null)} />}
      {evoOpen && <PhotoPickBulk kind={evoOpen} list={[codi]} by={who()} online={online} one onClose={() => setEvoOpen("")} />}
      {asking && (
        <Sheet onClose={() => setAsking(false)}>
          <SheetHead title="A컷 폴더에 넣기" onClose={() => setAsking(false)} />
          <div className="space-y-2 px-4 py-4 text-[15px] leading-relaxed text-stone-700">
            <p>
              <b className="text-stone-900">고른 사진 {stars.size}장</b>을 사무실 PC의 A컷 폴더에 복사해요.
              {add < stars.size && ` 이미 있는 ${stars.size - add}장은 그대로 둬요.`}
            </p>
            <p>여기서 넣었다가 별을 뺀 사진은 A컷에서도 빠져요. 촬영 원본은 옮기거나 지우지 않아요.</p>
          </div>
          <div className="grid grid-cols-[auto_1fr] gap-2 px-4 pb-4">
            <button type="button" onClick={() => setAsking(false)} className="min-h-12 rounded-xl border border-stone-300 bg-white px-5 font-bold text-stone-700">
              닫기
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(false);
                marks.current.ask(request(who(), stars.size)).catch((e) => setSay(e.message || "보내지 못했어요. 다시 눌러 주세요"));
              }}
              className="min-h-12 rounded-xl bg-rose-700 font-bold text-white hover:bg-rose-800"
            >
              {add ? `${add}장 넣기` : "A컷 맞추기"}
            </button>
          </div>
        </Sheet>
      )}
    </div>,
    document.body,
  );
}

const doneLine = (p) => {
  const did = [p.added && `${p.added}장 넣음`, p.gone && `${p.gone}장 뺌`].filter(Boolean).join(" · ") || "바뀐 것 없음";
  return `${did} · A컷 폴더에 모두 ${p.total}장${p.bad ? ` · ${p.bad}장은 못 넣었어요` : ""}`;
};

/** 한 장씩 크게 — 옆으로 밀어 넘기고, 사진을 누르면 그 자리를 확대, 아래 큰 별 */
function Viewer({ codi, list, start, stars, inA, online, onStar, onClose }) {
  const [at, setAt] = useState(start);
  const [zoom, setZoom] = useState(null);
  const box = useRef(null);
  const pane = useRef(null);
  const from = Math.max(0, Math.floor((at - 4) / 30) * 30);
  useUrls(useMemo(() => list.slice(from, from + 70).map((f) => bigOf(codi, f.h)), [list, from]), online, 70); // eslint-disable-line react-hooks/exhaustive-deps

  const pin = useRef(at);
  pin.current = at;
  useLayoutEffect(() => {
    const el = box.current;
    const fit = () => (el.scrollLeft = pin.current * el.clientWidth);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const go = (d) => {
    const i = Math.min(list.length - 1, Math.max(0, pin.current + d));
    setZoom(null);
    setAt(i);
    box.current.scrollLeft = i * box.current.clientWidth;
  };
  const f = list[at];
  const on = stars.has(f.n);
  useEffect(() => {
    const k = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (zoom) setZoom(null);
        else onClose();
      } else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) onStar(list[pin.current].n);
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });
  useLayoutEffect(() => {
    const el = pane.current;
    if (!zoom || !el) return;
    el.scrollLeft = zoom.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = zoom.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);
  const tap = (e) => {
    const im = e.currentTarget.querySelector("img");
    if (!im) return;
    const r = im.getBoundingClientRect();
    const k = Math.min(r.width / (im.naturalWidth || 3), r.height / (im.naturalHeight || 4));
    const w = (im.naturalWidth || 3) * k;
    const h = (im.naturalHeight || 4) * k;
    const c = (v) => Math.min(1, Math.max(0, v));
    setZoom({ x: c((e.clientX - r.left - (r.width - w) / 2) / w), y: c((e.clientY - r.top - (r.height - h) / 2) / h) });
  };
  const side = "flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/10 text-white disabled:opacity-30";
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black pt-[env(safe-area-inset-top)] text-white" data-pick-viewer>
      <div className="flex shrink-0 items-center gap-2 py-1 pr-1 pl-4">
        <span className="text-sm tabular-nums">
          {at + 1} / {list.length}
          <span className="ml-2 text-white/60">{bare(f.n)}</span>
        </span>
        {inA.has(f.n) && <span className="rounded-md bg-emerald-700 px-1.5 py-0.5 text-xs font-bold">A컷</span>}
        <span className="ml-auto text-sm font-semibold text-amber-300 tabular-nums">★ {stars.size}</span>
        <button type="button" onClick={onClose} aria-label="닫기" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
          <X size={24} />
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={box}
          onScroll={(e) => {
            const i = Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1));
            if (i !== pin.current && list[i]) setAt(i);
          }}
          className="flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain [scrollbar-width:none]"
        >
          {list.map((x, i) => (
            <div key={x.n} onClick={tap} className="relative h-full w-full shrink-0 snap-center snap-always cursor-zoom-in">
              {Math.abs(i - at) <= 2 && <Slide small={urlOf(smallOf(codi, x.h))} big={urlOf(bigOf(codi, x.h))} name={bare(x.n)} />}
            </div>
          ))}
        </div>
        {zoom && (
          <div ref={pane} onClick={() => setZoom(null)} className="absolute inset-0 cursor-zoom-out overflow-auto overscroll-contain bg-black" data-pick-zoom>
            <img src={urlOf(bigOf(codi, f.h)) || urlOf(smallOf(codi, f.h))} alt={bare(f.n)} className="block h-auto w-[250%] max-w-none sm:w-[150%]" />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="button" onClick={() => go(-1)} disabled={!at} aria-label="앞 사진" className={side}>
          <ChevronLeft size={28} />
        </button>
        <button type="button" aria-pressed={on} onClick={() => onStar(f.n)} className={"flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-full text-base font-bold sm:max-w-xs " + (on ? "bg-amber-400 text-stone-900" : "border border-white/40 text-white")} data-pick-star>
          {on ? <Check size={20} strokeWidth={3} /> : <Star size={20} />} {on ? "골랐어요" : "고르기"}
        </button>
        <button type="button" onClick={() => go(1)} disabled={at === list.length - 1} aria-label="다음 사진" className={side}>
          <ChevronRight size={28} />
        </button>
      </div>
    </div>
  );
}

function Slide({ small, big, name }) {
  const [ok, setOk] = useState(false);
  return (
    <>
      {small && !ok && <img src={small} alt="" className="absolute inset-0 h-full w-full object-contain" />}
      {big && <img src={big} alt={name} draggable={false} onLoad={() => setOk(true)} className={"absolute inset-0 h-full w-full object-contain " + (ok ? "" : "opacity-0")} />}
    </>
  );
}
