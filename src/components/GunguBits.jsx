import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, CopyPlus, Images, ImagePlus, Loader2, Pin, PinOff, X } from "lucide-react";
import { md } from "../lib/shoot";
import { todayISO } from "../lib/calc";
import { useGungu, gunguOf, addGungu, dropGungu, capGungu, flipGunguDone, gunguTally } from "../lib/gungu";
import { newId } from "../lib/id";
import { clipImages, filesOf } from "../lib/pasteImages";
import { guidePhoto } from "../lib/modelGuide";
import { usePoseUrls } from "../lib/usePoseUrls";
import { Photo } from "./ShootBits";
import { BigSlides, SlideViewer } from "./ContentBits";
import RefPick from "./RefPick";

/**
 * 1군 구도 · 이날 고정 (12/18, lib/gungu 머리말) — 룩북 영상처럼 그날 촬영 코디 전부에 고정하는 사진 묶음.
 *   GunguBox = 촬영 날 창 › 포즈 판 머리(넣기·빼기·설명·크게 보기·촬영 레퍼런스에서·다른 촬영 날로 복사·고정 빼기).
 *   GunguRun = 촬영 시작(폰) 코디 머리 아래 '1군 구도 · 고정 n/N' 줄 → 누르면 크게 넘겨 보며 사진마다 '이 코디 찍음'.
 *   사진을 넣는 건 세원 — 이 칸은 비어서 시작한다. 저장은 settings shoot_gungu 만(촬영 줄·코디 줄 안 건드림).
 */

const pretty = (day) => {
  if (!day) return "";
  const t = new Date(day + "T00:00:00");
  return `${md(day)} (${"일월화수목금토"[t.getDay()]})`;
};

/** 포즈 판 머리 칸 */
export function GunguBox({ s, d, codis = [], online, dates = [] }) {
  const day = s.on || "";
  const G = useGungu(online);
  const g = gunguOf(G.all, day);
  const [pending, setPending] = useState([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [big, setBig] = useState(null);
  const [picking, setPicking] = useState(false);
  const [copying, setCopying] = useState(false);
  const [over, setOver] = useState(false);
  const fileRef = useRef(null);
  const boxRef = useRef(null);
  const hot = useRef(false);
  const { urlOf, setFresh } = usePoseUrls(
    g.photos.map((p) => p.key),
    online,
    d,
  );
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 3500);
    return () => clearTimeout(t);
  }, [msg]);

  const change = (fn) =>
    G.change(day, fn).catch((e) => {
      setErr(e.message || "저장하지 못했어요. 잠시 뒤 다시 해 주세요.");
    });

  const add = async (files) => {
    const imgs = [...(files || [])].filter((f) => f.type?.startsWith("image/"));
    if (!imgs.length || !day) return;
    setErr("");
    for (const f of imgs) {
      const pv = URL.createObjectURL(f);
      setPending((p) => [...p, pv]);
      try {
        const key = await guidePhoto(f, online);
        if (!key.startsWith("data:")) setFresh(key, pv);
        const id = newId("gg");
        await change((x) => addGungu(x, [{ id, key, cap: "" }]));
      } catch (e) {
        setErr(e.message || "사진을 넣지 못했어요.");
      }
      setPending((p) => p.filter((u) => u !== pv));
    }
  };
  const addRef = useRef(add);
  useEffect(() => {
    addRef.current = add;
  });

  // Ctrl+V — 이 칸에 마우스를 올렸거나 이 칸 안을 눌렀을 때만(글 칸 안 붙여넣기·다른 칸 붙여넣기는 안 가로챈다)
  useEffect(() => {
    const onPaste = (e) => {
      if (e.defaultPrevented) return;
      const inBox = boxRef.current && boxRef.current.contains(document.activeElement);
      if (!hot.current && !inBox) return;
      if (e.target?.closest?.("input, textarea, [contenteditable=true]")) return;
      const c = clipImages(e.clipboardData);
      if (!c.files.length && !c.urls.length) return;
      e.preventDefault();
      e.stopPropagation();
      filesOf(c).then((fs) => addRef.current(fs));
    };
    window.addEventListener("paste", onPaste, true);
    return () => window.removeEventListener("paste", onPaste, true);
  }, []);

  const pickDone = (refIds) => {
    const fromRef = d.refs.filter((r) => refIds.includes(r.id) && r.photo);
    change((x) => {
      let n = x;
      for (const p of x.photos) if (p.refId && !refIds.includes(p.refId)) n = dropGungu(n, p.id);
      const had = new Set(n.photos.map((p) => p.refId).filter(Boolean));
      return addGungu(
        n,
        fromRef.filter((r) => !had.has(r.id)).map((r) => ({ id: "gg" + r.id, key: r.photo, cap: "", refId: r.id })),
      );
    });
    setPicking(false);
  };

  const remove = (p) => {
    const marked = Object.values(g.done || {}).some((ids) => ids.includes(p.id));
    if (marked && !window.confirm("이 사진은 '찍음' 표시가 있어요. 그래도 뺄까요?")) return;
    change((x) => dropGungu(x, p.id));
  };
  const unpin = () => {
    if (!window.confirm(`${pretty(day)} 1군 구도 사진 ${g.photos.length}장을 고정에서 뺄까요? (코디마다 찍음 표시도 같이 지워져요)`)) return;
    change(() => ({ photos: [], done: {} }));
  };
  const copyTo = async (to) => {
    if (!to || to === day) return;
    const list = g.photos.map((p) => ({ ...p, id: newId("gg") }));
    try {
      await G.change(to, (x) => addGungu(x, list));
      setMsg(`${pretty(to)} 촬영에 ${list.length}장 복사했어요 (이미 있던 사진은 빼고).`);
      setCopying(false);
    } catch (e) {
      setErr(e.message || "복사하지 못했어요.");
    }
  };

  // 사진마다 몇 코디에서 찍었나
  const shotBy = (id) => Object.entries(g.done || {}).filter(([cid, ids]) => ids.includes(id) && codis.some((c) => c.id === cid)).length;
  const others = useMemo(() => {
    const today = todayISO();
    const list = [...new Set(dates.filter((x) => x && x !== day))];
    const up = list.filter((x) => x >= today).sort();
    const past = list.filter((x) => x < today).sort().reverse();
    return [...up, ...past].slice(0, 8);
  }, [dates, day]);

  return (
    <div
      ref={boxRef}
      onPointerEnter={() => (hot.current = true)}
      onPointerLeave={() => (hot.current = false)}
      onDragOver={(e) => {
        if (!day) return;
        const t = [...e.dataTransfer.types];
        if (!t.includes("Files") && !t.includes("text/uri-list") && !t.includes("text/html")) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={(e) => {
        if (!day) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const c = clipImages(e.dataTransfer);
        filesOf(c).then(add);
      }}
      className={"mb-2 rounded-xl border px-3 py-2 transition-colors " + (over ? "border-rose-400 bg-rose-50" : g.photos.length ? "border-amber-200 bg-amber-50/60" : "border-dashed border-stone-300 bg-stone-50/60")}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-stone-800">
          <Pin size={14} className="text-amber-600" /> 1군 구도 · 이날 고정
          {g.photos.length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 tabular-nums">{g.photos.length}장</span>}
        </div>
        {day && (
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-700 hover:border-rose-300">
              <ImagePlus size={12} /> 사진 고르기
            </button>
            {d.refs?.length > 0 && (
              <button type="button" onClick={() => setPicking(true)} className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-700 hover:border-rose-300">
                <Images size={12} /> 촬영 레퍼런스에서
              </button>
            )}
            {g.photos.length > 0 && (
              <>
                <button type="button" onClick={() => setCopying((v) => !v)} className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2 py-1 text-[11px] font-semibold text-stone-700 hover:border-rose-300">
                  <CopyPlus size={12} /> 다른 촬영 날로 복사
                </button>
                <button type="button" onClick={unpin} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-stone-500 hover:bg-white hover:text-rose-700">
                  <PinOff size={12} /> 고정 빼기
                </button>
              </>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                add(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        )}
      </div>
      {!day ? (
        <p className="mt-1 text-xs text-stone-500">촬영일을 먼저 넣으면 1군 구도 사진을 이날 촬영에 고정할 수 있어요.</p>
      ) : (
        <p className="mt-0.5 text-[11px] leading-relaxed text-stone-500">
          {pretty(day)} 촬영 코디 전부에 고정돼요 · 촬영 시작에서 코디마다 보여요 · 이 칸에 마우스를 올리고 Ctrl+V 하거나 사진을 끌어다 놓아도 돼요
        </p>
      )}

      {copying && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-white px-2.5 py-2 text-[11px]">
          <span className="font-semibold text-stone-700">어느 촬영 날로?</span>
          {others.map((x) => (
            <button key={x} type="button" onClick={() => copyTo(x)} className="rounded-full border border-stone-200 px-2 py-0.5 font-semibold text-stone-700 hover:border-rose-300 hover:text-rose-700">
              {pretty(x)}
            </button>
          ))}
          <input type="date" aria-label="복사할 날짜" className="rounded-md border border-stone-200 px-1.5 py-0.5 text-[11px]" onChange={(e) => e.target.value && copyTo(e.target.value)} />
          <button type="button" onClick={() => setCopying(false)} className="ml-auto text-stone-400 hover:text-stone-700" aria-label="닫기">
            <X size={13} />
          </button>
        </div>
      )}

      {(g.photos.length > 0 || pending.length > 0) && (
        <div className="mt-2 flex flex-wrap items-start gap-2">
          {g.photos.map((p, i) => {
            const n = shotBy(p.id);
            return (
              <div key={p.id} className="group relative w-20">
                <div className="relative">
                  <Photo url={urlOf(p.key)} className="aspect-[3/4] w-full rounded-lg" onClick={() => setBig(i)} />
                  <span className="pointer-events-none absolute left-1 top-1 rounded bg-black/55 px-1 text-[10px] font-semibold text-white tabular-nums">{i + 1}</span>
                  {codis.length > 0 && n > 0 && (
                    <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-emerald-600/90 px-1 text-[10px] font-semibold text-white tabular-nums">
                      찍음 {n}/{codis.length}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => remove(p)}
                    aria-label="이 사진 빼기"
                    className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white opacity-80 hover:bg-rose-700 hover:opacity-100"
                  >
                    <X size={11} />
                  </button>
                </div>
                <CapInput value={p.cap || ""} onSave={(v) => change((x) => capGungu(x, p.id, v))} />
              </div>
            );
          })}
          {pending.map((u) => (
            <div key={u} className="relative w-20">
              <img src={u} alt="" className="aspect-[3/4] w-full rounded-lg object-cover opacity-50" />
              <Loader2 size={16} className="absolute inset-0 m-auto animate-spin text-stone-600" />
            </div>
          ))}
        </div>
      )}
      {day && !g.photos.length && !pending.length && (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-stone-300 bg-white/70 py-3 text-xs text-stone-500 hover:border-rose-300 hover:text-rose-700"
        >
          <ImagePlus size={14} /> 콤비 같은 1군 구도 사진을 넣어 주세요
        </button>
      )}
      {msg && <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">{msg}</p>}
      {err && <p className="mt-1.5 text-[11px] font-semibold text-rose-700">{err}</p>}

      {big != null && <BigSlides urls={g.photos.map((p) => urlOf(p.key))} start={big} onClose={() => setBig(null)} />}
      {picking && <RefPick d={d} picked={g.photos.map((p) => p.refId).filter(Boolean)} onDone={pickDone} onClose={() => setPicking(false)} />}
    </div>
  );
}

/** 사진 아래 설명 한 줄 — 칸을 벗어나거나 엔터면 저장 */
function CapInput({ value, onSave }) {
  const [v, setV] = useState(value);
  const [was, setWas] = useState(value);
  if (value !== was) {
    setWas(value);
    setV(value);
  }
  const save = () => v.trim() !== value && onSave(v.trim());
  return (
    <input
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      placeholder="설명"
      className="mt-1 w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-[10px] text-stone-600 placeholder:text-stone-300 hover:border-stone-200 focus:border-rose-300 focus:bg-white focus:outline-none"
    />
  );
}

/** 촬영 시작(폰) — 코디 머리 아래 얇은 줄. 사진이 없으면 안 그린다 */
export function GunguRun({ day, codi, d, online }) {
  const G = useGungu(online);
  const g = gunguOf(G.all, day);
  const [open, setOpen] = useState(null);
  const { urlOf } = usePoseUrls(
    g.photos.map((p) => p.key),
    online,
    d,
  );
  if (!day || !codi || !g.photos.length) return null;
  const t = gunguTally(g, codi.id);
  const mine = new Set(g.done?.[codi.id] || []);
  const flip = (pid) => G.change(day, (x) => flipGunguDone(x, codi.id, pid)).catch(() => {});
  return (
    <>
      <div className="flex items-center gap-2 overflow-x-auto rounded-xl bg-amber-50 px-2 py-1.5">
        <button type="button" onClick={() => setOpen(0)} className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-amber-800">
          <Pin size={12} /> 1군 구도 · 고정
          <span className={"rounded-full px-1.5 tabular-nums " + (t.done === t.all ? "bg-emerald-600 text-white" : "bg-amber-200 text-amber-900")}>
            {t.done}/{t.all}
          </span>
        </button>
        <div className="flex gap-1">
          {g.photos.map((p, i) => (
            <button key={p.id} type="button" onClick={() => setOpen(i)} className="relative w-9 shrink-0 overflow-hidden rounded-md bg-stone-100" aria-label={`1군 구도 ${i + 1}번 크게`}>
              <img src={urlOf(p.key)} alt="" className="aspect-[3/4] w-full object-cover" />
              {mine.has(p.id) && (
                <span className="absolute inset-0 flex items-center justify-center bg-emerald-600/45 text-white">
                  <Check size={14} strokeWidth={3} />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      {open != null && <GunguBig g={g} urlOf={urlOf} mine={mine} start={open} onFlip={flip} onClose={() => setOpen(null)} />}
    </>
  );
}

/** 크게 넘겨 보기 + 사진마다 '이 코디 찍음' (촬영 시작 z-[60] 위) */
function GunguBig({ g, urlOf, mine, start, onFlip, onClose }) {
  const [at, setAt] = useState(start);
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const p = g.photos[Math.min(at, g.photos.length - 1)];
  if (!p) return null;
  const done = mine.has(p.id);
  return createPortal(
    <div className="fixed inset-0 z-[70] flex flex-col bg-black text-white">
      <div className="flex shrink-0 items-center justify-between px-3 py-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <Pin size={14} className="text-amber-300" /> 1군 구도 · 고정
          <span className="text-xs font-normal text-white/60 tabular-nums">
            {at + 1} / {g.photos.length}
          </span>
        </span>
        <button type="button" onClick={onClose} aria-label="닫기" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20">
          <X size={18} />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <SlideViewer urls={g.photos.map((x) => urlOf(x.key))} start={start} onAt={setAt} className="h-full w-full" />
      </div>
      <div className="shrink-0 space-y-2 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2">
        {p.cap && <p className="text-center text-sm text-white/85">{p.cap}</p>}
        <button
          type="button"
          onClick={() => onFlip(p.id)}
          className={"flex w-full items-center justify-center gap-1.5 rounded-2xl py-3 text-sm font-semibold " + (done ? "bg-emerald-600 text-white" : "bg-white text-stone-900")}
        >
          <Check size={16} strokeWidth={3} /> {done ? "이 코디 찍음" : "이 코디에서 찍었어요"}
        </button>
      </div>
    </div>,
    document.body,
  );
}
