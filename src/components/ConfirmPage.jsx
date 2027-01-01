/**
 * 홈 › 오늘 볼 것 (2026-12-23) — 저장 모양·규칙은 lib/confirmQueue.js 머리말.
 * 다른 창들이 만든 사진·영상·질문을 카드로 하나씩 보고 [OK] 또는 [고칠 말]만 누른다. 폰이 먼저, 넓으면 왼쪽 사진 · 오른쪽 글과 단추.
 * ⛔ 여기서 카페24·인스타에 올리는 일은 없다(답을 적기만). 전체 OK 단추도 만들지 않는다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Eye, Film, Maximize2, Play, Undo2 } from "lucide-react";
import { photoUrls, FIELD, loadKey, watchKeys } from "../lib/shoot";
import { todayYmd } from "../lib/dropBoard";
import { SORT_DAYS, todoCount } from "../lib/photoSort";
import { when } from "../lib/cs";
import { NO_WHERE, QUESTION, answerCard, answerText, byDay, dayHead, doneCards, fullOrder, kindCounts, okBlock, openCards, pickLabel, undoCard } from "../lib/confirmQueue";
import { BigSlides } from "./ContentBits";
import { ClipBig } from "./LoopClip";
import { Badge, Empty } from "./ui";
import VideoScrub from "./VideoScrub";

const RESIGN_MS = 3.5 * 60 * 60 * 1000; // 사진 주소는 4시간 — 그 전에 다시 받는다
const LOCK_MS = 700; // 답하면 다음 카드가 그 자리로 온다 — 이어진 손가락이 다음 카드 OK 를 누르지 않게
const DONE = { ok: ["OK", "emerald"], fix: ["고칠 말", "amber"], answered: ["답함", "stone"] };

const me = () => {
  try {
    return { sewon: "세원", jiwon: "지원" }[localStorage.getItem("poclo_journal_me")] || "";
  } catch {
    return "";
  }
};

const Btn = ({ className = "", ...p }) => (
  <button type="button" className={"min-h-12 rounded-xl px-4 text-base font-bold disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-400 " + className} {...p} />
);
const SOLID = "bg-rose-700 text-white hover:bg-rose-800";
const LINE = "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50";

const Broken = ({ video }) => (
  <span className="flex min-h-48 w-full flex-col items-center justify-center gap-1.5 bg-stone-100 px-4 text-center text-sm text-stone-500">
    <Film size={20} />
    {video ? "영상을 열지 못했어요" : "사진을 열지 못했어요"}
  </span>
);

/** 화면에 보일 때만 소리 없이 되풀이 — 누르면 멈춤·재생, 오른쪽 아래 = 크게 보기(소리도 거기서), 밑 막대 = 장면 옮기기 */
function QuietVideo({ src, label, tall, onBig, onBad }) {
  const ref = useRef(null);
  const held = useRef(false); // 손으로 멈춘 영상은 다시 보여도 저절로 안 튼다
  const shown = useRef(false); // 지금 반 넘게 보이는지
  const [near, setNear] = useState(false); // 가까이 왔을 때부터 받는다
  const [playing, setPlaying] = useState(false);
  const [ratio, setRatio] = useState(9 / 16);
  useEffect(() => {
    const v = ref.current;
    const soon = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "600px" });
    const seen = new IntersectionObserver(
      ([e]) => {
        shown.current = e.intersectionRatio >= 0.5;
        if (!shown.current) v.pause();
        else if (!held.current) v.play().catch(() => {});
      },
      { threshold: [0, 0.5] },
    );
    soon.observe(v);
    seen.observe(v);
    return () => {
      soon.disconnect();
      seen.disconnect();
    };
  }, []);
  const toggle = () => {
    const v = ref.current;
    held.current = !v.paused;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  return (
    <div>
      <div className={"relative mx-auto max-w-full overflow-hidden rounded-xl bg-stone-900 " + (tall ? "max-h-[68svh]" : "w-full")} style={{ aspectRatio: ratio, height: tall && ratio < 1 ? "68svh" : undefined }}>
        <video
          ref={ref}
          src={near ? src : undefined}
          muted
          loop
          playsInline
          preload="metadata"
          aria-label={label || "영상"}
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onError={() => near && onBad()}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
            if (shown.current && !held.current) v.play().catch(() => {});
          }}
          className="block h-full w-full cursor-pointer object-contain"
        />
        {!playing && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-stone-900 shadow-lg">
              <Play size={20} className="ml-0.5 fill-stone-900" />
            </span>
          </span>
        )}
        <button type="button" onClick={onBig} aria-label="영상 크게 보기" className="absolute right-1.5 bottom-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white">
          <Maximize2 size={16} />
        </button>
      </div>
      <VideoScrub videoRef={ref} className="mx-auto mt-1 max-w-md text-stone-500" />
    </div>
  );
}

/** 사진·영상 — 하나면 크게, 여러 개면 폰은 옆으로 밀고 넓으면 펼쳐 놓는다 */
function Media({ card, srcOf, pick, onPick, onBig }) {
  const [bad, setBad] = useState({});
  const [long, setLong] = useState({}); // 세로로 아주 긴 것(상세 상단) — 높이에 맞춰 줄이면 글씨를 못 읽어 폭에 맞춘다
  const { media, choose } = card;
  const many = media.length > 1 || choose;
  const kinds = media.some((m) => m.type === "video") ? "영상" : "사진";
  const one = (m) => {
    const src = srcOf(m);
    if (src === undefined) return <span className="block min-h-48 w-full animate-pulse rounded-xl bg-stone-100" />;
    if (!src || bad[m.id]) return <Broken video={m.type === "video"} />;
    const spoil = () => setBad((b) => ({ ...b, [m.id]: true }));
    if (m.type === "video") return <QuietVideo src={src} label={m.label} tall={!many} onBig={() => onBig(m)} onBad={spoil} />;
    return (
      <button type="button" onClick={() => onBig(m)} aria-label={`${m.label || "사진"} 크게 보기`} className="block w-full cursor-zoom-in overflow-hidden rounded-xl bg-stone-50">
        <img
          src={src}
          alt={m.label || card.title}
          width={m.w || undefined}
          height={m.h || undefined}
          loading="lazy"
          onError={spoil}
          onLoad={(e) => e.currentTarget.naturalHeight > e.currentTarget.naturalWidth * 2 && setLong((x) => ({ ...x, [m.id]: true }))}
          className={"mx-auto block h-auto w-full object-contain " + (long[m.id] || (m.w && m.h > m.w * 2) ? "@3xl:max-w-md" : many ? "max-h-[60svh]" : "max-h-[78svh]")}
        />
      </button>
    );
  };
  if (!choose && media.some((m) => m.from.length)) return <Compare media={media} one={one} />;
  if (!many) return <div>{one(media[0])}</div>;
  return (
    <div>
      <p className="mb-2 text-sm text-stone-500">
        {kinds} {media.length}개<span className="@3xl:hidden"> · 옆으로 밀어 보세요</span>
      </p>
      {/* 위아래·양옆 여백 = 고른 것 테두리가 안 잘리게 */}
      <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 py-1 @3xl:mx-0 @3xl:flex-wrap @3xl:overflow-visible @3xl:px-1">
        {media.map((m, i) => {
          const on = pick === m.id;
          const name = m.label || `${i + 1}번`;
          return (
            <li key={m.id} className={"flex shrink-0 snap-start flex-col " + (choose ? "w-[64%] @3xl:w-[calc(33.33%-0.5rem)]" : "w-[84%] @3xl:w-[calc(50%-0.375rem)]")}>
              <div className={"rounded-xl " + (on ? "ring-3 ring-rose-700 ring-offset-2" : "")}>{one(m)}</div>
              {(choose || m.label) && <p className="mt-2 mb-2 text-sm font-semibold text-stone-800">{name}</p>}
              {choose && (
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPick(on ? "" : m.id)}
                  className={"mt-auto flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border text-sm font-bold " + (on ? "border-rose-700 bg-rose-700 text-white" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-50")}
                >
                  {on && <Check size={16} />} {on ? "골랐어요" : "이걸로 고르기"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 만든 컷 ↔ 보고 만든 사진 — 디테일컷 한 장마다 나란히(12/27 세원 "한컷 한컷마다 어떤걸 보면서 만들었는지 비교") */
function Compare({ media, one }) {
  // 옆으로 긴 사진(실물 3칸 모음 등)은 반쪽 칸이면 너무 작다 → 컷 아래에 가로 전체로
  const isWide = (s) => s.w > s.h * 1.4;
  const shot = (s) => (
    <div key={s.id}>
      {one(s)}
      {s.label && <p className="mt-1 text-xs text-stone-500">{s.label}</p>}
    </div>
  );
  const head = (m) => <p className="mb-1 text-xs font-semibold text-stone-500">보고 만든 사진{m.from.length > 1 ? ` ${m.from.length}장` : ""}</p>;
  return (
    <div data-compare>
      <p className="mb-2 text-sm text-stone-500">사진 {media.length}장 · 컷마다 보고 만든 사진을 같이 놓았어요</p>
      <ul className="space-y-3">
        {media.map((m, i) => {
          const side = m.from.filter((s) => !isWide(s));
          const wide = m.from.filter(isWide);
          return (
            <li key={m.id} className="rounded-xl bg-stone-100 p-2.5" data-compare-row>
              <p className="mb-2 text-sm font-semibold text-stone-800">{m.label || `${i + 1}번`}</p>
              {!m.from.length ? (
                one(m)
              ) : (
                <>
                  <div className={side.length ? "grid grid-cols-2 items-start gap-2" : ""}>
                    <div className="min-w-0">
                      <p className="mb-1 text-xs font-semibold text-rose-700">만든 컷</p>
                      {one(m)}
                    </div>
                    {side.length > 0 && (
                      <div className="min-w-0">
                        {head(m)}
                        <div className="space-y-2">{side.map(shot)}</div>
                      </div>
                    )}
                  </div>
                  {wide.length > 0 && (
                    <div className="mt-2" data-compare-wide>
                      {!side.length && head(m)}
                      <div className="space-y-2">{wide.map(shot)}</div>
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const MODES = [
  ["order", "상세 순서", "맨 앞에 올 사진부터 차례로 눌러 주세요. 안 누른 사진은 원래 순서대로 뒤에 붙어요."],
  ["thumbs", "썸네일", "썸네일로 쓸 사진을 보여 줄 순서대로 눌러 주세요."],
  ["drop", "뺄 사진", "상세에서 뺄 사진을 눌러 주세요."],
];
const draftKey = (id) => `poclo_confirm_draft_${id}`;
const readDraft = (card) => {
  const base = { order: [], thumbs: [], drop: card.startDrop };
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(card.id)) || "null");
    const know = (v) => (Array.isArray(v) ? v.filter((id) => card.media.some((m) => m.id === id)) : []);
    return d ? { order: know(d.order), thumbs: know(d.thumbs), drop: know(d.drop) } : base;
  } catch {
    return base;
  }
};

/** 사진 고르기 — 다 깔아 놓고 눌러서 상세 순서·썸네일·뺄 사진을 정한다(12/29 세원 "순서랑 썸네일 고르게 오늘 볼것에 쫙 깔아줘") */
function Arrange({ card, srcOf, sel, onSel, onBig }) {
  const [mode, setMode] = useState("order");
  const [bad, setBad] = useState({});
  const { order, thumbs, drop } = sel;
  const flip = (v, id) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]);
  const tap = (id) => {
    if (mode === "thumbs") return onSel({ ...sel, thumbs: flip(thumbs, id) });
    if (mode === "drop") return onSel({ order: order.filter((x) => x !== id), thumbs, drop: flip(drop, id) });
    return onSel({ ...sel, order: flip(order, id), drop: drop.filter((x) => x !== id) });
  };
  const at = Object.fromEntries(card.media.map((m) => [m.id, m]));
  const row = mode === "thumbs" ? thumbs : fullOrder(card, order, drop);
  const count = { order: order.length, thumbs: thumbs.length, drop: drop.length };
  return (
    <div data-arrange>
      <div className="sticky top-0 z-10 -mx-1 bg-white px-1 pt-1 pb-2">
        <div role="group" aria-label="무엇을 고를지" className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1">
          {MODES.map(([k, name]) => (
            <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={"min-h-11 rounded-lg px-1 text-sm font-bold " + (mode === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
              {name}
              {count[k] > 0 && <span className="ml-1 text-rose-700 tabular-nums">{count[k]}</span>}
            </button>
          ))}
        </div>
        <div className="mt-2 flex min-h-11 items-center gap-2">
          <p className="min-w-0 flex-1 text-sm leading-snug text-stone-600">{MODES.find(([k]) => k === mode)[2]}</p>
          {count[mode] > 0 && (
            <button type="button" onClick={() => onSel({ ...sel, [mode]: [] })} className="min-h-11 shrink-0 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-700 hover:bg-stone-50">
              다시 고르기
            </button>
          )}
        </div>
      </div>
      <ul className="grid grid-cols-3 gap-2 pt-1 @3xl:grid-cols-4">
        {card.media.map((m, i) => {
          const src = srcOf(m);
          const n = order.indexOf(m.id) + 1;
          const t = thumbs.indexOf(m.id) + 1;
          const out = drop.includes(m.id);
          const on = mode === "order" ? n > 0 : mode === "thumbs" ? t > 0 : out;
          return (
            <li key={m.id} className="relative">
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${i + 1}번 사진${n ? `, 상세 ${n}번째` : ""}${t ? `, 썸네일 ${t}번째` : ""}${out ? ", 뺌" : ""}`}
                onClick={() => tap(m.id)}
                className={"relative block w-full overflow-hidden rounded-xl bg-stone-100 " + (on ? "ring-3 ring-rose-700" : "")}
              >
                {src && !bad[m.id] ? (
                  <img src={src} alt="" loading="lazy" onError={() => setBad((b) => ({ ...b, [m.id]: true }))} className={"block aspect-[3/4] w-full object-cover " + (out && mode !== "thumbs" ? "opacity-30" : "")} />
                ) : (
                  <span className={"flex aspect-[3/4] w-full items-center justify-center px-1 text-center text-xs text-stone-500 " + (src === undefined ? "animate-pulse" : "")}>{src === undefined ? "" : "사진을 열지 못했어요"}</span>
                )}
                {n > 0 && <span className="absolute top-1.5 left-1.5 flex h-8 min-w-8 items-center justify-center rounded-full bg-stone-900 px-1.5 text-base font-bold text-white tabular-nums">{n}</span>}
                {out && <span className="absolute top-1.5 left-1.5 rounded-full bg-stone-900 px-2.5 py-1 text-sm font-bold text-white">뺌</span>}
                {t > 0 && <span className="absolute bottom-1.5 left-1.5 rounded-full bg-rose-700 px-2 py-1 text-xs font-bold text-white tabular-nums">썸네일 {t}</span>}
              </button>
              <button type="button" onClick={() => onBig(m)} aria-label={`${i + 1}번 사진 크게 보기`} className="absolute top-0 right-0 flex h-11 w-11 items-start justify-end p-1.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/50 text-white">
                  <Maximize2 size={13} />
                </span>
              </button>
              {m.label && <p className="mt-1 text-xs text-stone-500">{m.label}</p>}
            </li>
          );
        })}
      </ul>
      {row.length > 0 && (
        <div className="mt-3 rounded-xl bg-stone-100 px-3 pt-2.5 pb-3" data-arrange-row>
          <p className="mb-2 text-sm font-semibold text-stone-800">{mode === "thumbs" ? `썸네일 ${row.length}장` : `상세에 올라갈 순서 · ${row.length}장`}</p>
          <ol className="-mx-3 flex gap-1.5 overflow-x-auto px-3">
            {row.map((id, i) => (
              <li key={id} className="w-14 shrink-0">
                {srcOf(at[id]) && !bad[id] ? <img src={srcOf(at[id])} alt="" loading="lazy" className="block aspect-[3/4] w-full rounded-md object-cover" /> : <span className="block aspect-[3/4] w-full rounded-md bg-stone-200" />}
                <span className={"mt-0.5 block text-center text-xs tabular-nums " + (mode !== "thumbs" && !order.includes(id) ? "text-stone-400" : "font-bold text-stone-800")}>{i + 1}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/** 견줘 볼 신마 사진 — 올린 사진 바로 아래 작은 줄. 누르면 크게, 옆으로 밀어 넘긴다 */
function Refs({ refs, onOpen }) {
  const [bad, setBad] = useState({});
  const shown = refs.urls.map((u, i) => [u, i]).filter(([u]) => !bad[u]);
  if (!shown.length) return null;
  return (
    <div className="mt-4 rounded-xl bg-stone-100 px-3 pt-2.5 pb-3" data-refs>
      <p className="mb-2 flex items-baseline gap-2 text-sm">
        <b className="text-stone-800">
          {refs.label} {refs.urls.length}장
        </b>
        <span className="text-stone-500">누르면 크게 보여요</span>
      </p>
      <ul className="-mx-3 flex snap-x scroll-px-3 gap-2 overflow-x-auto px-3">
        {shown.map(([u, i]) => (
          <li key={u} className="w-[30%] max-w-40 shrink-0 snap-start @3xl:w-28">
            <button type="button" onClick={() => onOpen(i)} aria-label={`${refs.label} ${i + 1}번 크게 보기`} className="block w-full cursor-zoom-in overflow-hidden rounded-lg bg-white">
              <img src={u} alt="" loading="lazy" onError={() => setBad((b) => ({ ...b, [u]: true }))} className="block aspect-[3/4] w-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 어디에 올라가는지 — 손님에게 보이는 카드는 눈에 띄게, 비었으면 노랗게 */
function Where({ card }) {
  if (card.public && !card.where)
    return (
      <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-900" data-where>
        <AlertTriangle size={17} className="mt-0.5 shrink-0" />
        <span className="min-w-0 text-sm">
          <b className="block">{NO_WHERE}</b>
          손님에게 보이는 것이라 지금은 OK를 누를 수 없어요.
        </span>
      </div>
    );
  if (card.public)
    return (
      <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-900" data-where>
        <Eye size={17} className="mt-0.5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-rose-700">OK하면 손님에게 보이게 돼요</span>
          <b className="block text-base leading-snug">{card.where}</b>
        </span>
      </div>
    );
  if (!card.where) return null;
  return (
    <p className="text-sm text-stone-600" data-where>
      <span className="text-stone-400">쓰는 곳</span> {card.where}
    </p>
  );
}

// 적던 고칠 말 — 종류를 바꿔 카드가 잠깐 빠졌다 와도 남게 (12/31)
const TYPED = new Map();

function Card({ card, srcOf, now, busy, onAnswer, onBig, onRef }) {
  const [pick, setPick] = useState("");
  const [option, setOption] = useState("");
  const [text, setText] = useState(() => TYPED.get(card.id) || "");
  const [fixing, setFixing] = useState(() => TYPED.has(card.id));
  const [sel, setSel] = useState(() => readDraft(card)); // 사진 고르기 — 고르다 나가도 이 기기에 남는다
  const onSel = (v) => {
    setSel(v);
    try {
      localStorage.setItem(draftKey(card.id), JSON.stringify(v));
    } catch {
      /* 저장 못 하면 이 화면에서만 */
    }
  };
  const question = card.kind === QUESTION;
  const why = okBlock(card, { pick, option, text, ...sel });
  const box = useRef(null);
  const wasFixing = useRef(fixing); // 적던 글이 남아 열린 채 다시 그려질 때는 화면을 끌고 가지 않는다
  useEffect(() => {
    if (fixing && !wasFixing.current) box.current?.focus();
    wasFixing.current = fixing;
  }, [fixing]);

  const area = (label, hint) => (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-stone-700">{label}</span>
      <textarea ref={box} rows={3} value={text} onChange={(e) => (setText(e.target.value), e.target.value ? TYPED.set(card.id, e.target.value) : TYPED.delete(card.id))} placeholder={hint} className={FIELD + " min-h-24 resize-y leading-relaxed"} />
    </label>
  );

  return (
    <article className="rounded-2xl border border-stone-200 bg-white p-4 @3xl:p-5" data-confirm-card={card.id}>
      <div className={"flex flex-col gap-4 " + (card.media.length ? "@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_20rem] @3xl:grid-rows-[auto_1fr] @3xl:gap-x-6" : "@3xl:mx-auto @3xl:max-w-2xl")}>
        <div className="flex min-w-0 flex-col gap-2 @3xl:col-start-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
            <Badge>{card.kind || "확인"}</Badge>
            <span>{[card.from && `${card.from} 창`, when(card.at, now)].filter(Boolean).join(" · ")}</span>
          </div>
          <h3 className="text-lg leading-snug font-bold text-stone-900">{card.title}</h3>
          {card.line && <p className="text-sm leading-relaxed whitespace-pre-line text-stone-600">{card.line}</p>}
          <Where card={card} />
        </div>

        {card.media.length > 0 && (
          <div className="min-w-0 @3xl:col-start-1 @3xl:row-span-2 @3xl:row-start-1">
            {card.arrange ? <Arrange card={card} srcOf={srcOf} sel={sel} onSel={onSel} onBig={(m) => onBig(card, m)} /> : <Media card={card} srcOf={srcOf} pick={pick} onPick={setPick} onBig={(m) => onBig(card, m)} />}
            {card.refs && <Refs refs={card.refs} onOpen={(i) => onRef(card, i)} />}
          </div>
        )}

        <div className="min-w-0 @3xl:sticky @3xl:top-4 @3xl:col-start-2 @3xl:self-start">
          {question ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-2" role="group" aria-label="고르기">
                {card.options.map((o) => {
                  const on = option === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setOption(on ? "" : o.id)}
                      className={"flex min-h-12 w-full items-center gap-2 rounded-xl border px-4 py-2 text-left text-base font-semibold " + (on ? "border-rose-700 bg-rose-700 text-white" : LINE)}
                    >
                      <span className="min-w-0 flex-1">{o.label}</span>
                      {on && <Check size={18} className="shrink-0" />}
                    </button>
                  );
                })}
              </div>
              {area(card.options.length ? "직접 쓰기" : "답", "다른 생각이 있으면 적어 주세요")}
              <Btn onClick={() => onAnswer(card, "answered", { option, text })} disabled={!!why || busy} className={"w-full " + SOLID}>
                보내기
              </Btn>
            </div>
          ) : fixing ? (
            <div className="flex flex-col gap-3">
              {area("고칠 말", "예: 두 번째 사진만 더 밝은 걸로 바꿔 주세요")}
              <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                <Btn onClick={() => setFixing(false)} className={LINE}>
                  닫기
                </Btn>
                <Btn onClick={() => onAnswer(card, "fix", { pick, text })} disabled={!text.trim() || busy} className={SOLID}>
                  보내기
                </Btn>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Btn onClick={() => setFixing(true)} className={LINE}>
                고칠 말
              </Btn>
              <Btn onClick={() => onAnswer(card, "ok", { pick, ...sel })} disabled={!!why || busy} className={SOLID}>
                OK
              </Btn>
            </div>
          )}
          {!fixing && (why ? why !== NO_WHERE : !!pick) && <p className="mt-2 text-center text-sm text-stone-500">{why || `고른 것: ${pickLabel(card, pick)}`}</p>}
        </div>
      </div>
    </article>
  );
}

/** 답한 카드 한 줄 — 되돌리기는 그 창이 아직 안 읽어 갔을 때만 */
function DoneRow({ card, now, busy, onUndo }) {
  const [label, tone] = DONE[card.status];
  const said = answerText(card);
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Badge tone={tone}>{label}</Badge>
          <b className="min-w-0 text-sm text-stone-800">{card.title}</b>
        </span>
        {said && <span className="mt-0.5 block text-sm break-words text-stone-600">{said}</span>}
        <span className="mt-0.5 block text-xs text-stone-400">{[card.kind, when(card.answer?.at, now), card.taken && `${card.from || "만든"} 창에서 읽어 갔어요`].filter(Boolean).join(" · ")}</span>
      </span>
      {!card.taken && (
        <button type="button" onClick={() => onUndo(card)} disabled={busy} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40">
          <Undo2 size={15} /> 되돌리기
        </button>
      )}
    </div>
  );
}

/** 드랍 날짜 제목 — '1/3 (일) · 3일 뒤 · 6개' */
function DayHead({ day, n, now }) {
  const h = day === "new" ? { text: "방금 새로 온 것", near: "" } : dayHead(day, now);
  return (
    <h3 className="flex items-baseline gap-2 pt-1 text-base font-bold text-stone-900" data-confirm-day={day}>
      {h.text}
      <span className="text-sm font-normal text-stone-500 tabular-nums">{[h.near, `${n}개`].filter(Boolean).join(" · ")}</span>
    </h3>
  );
}

/** 사진 순서는 여기서 안 정한다 — 몇 개 남았는지만 알리고 그 화면으로 (1/2 세원 "오늘 볼것에서 진행하면 상세 순서 변경하기가 너무 어려워서") */
function SortLine({ online, onPage }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const read = () =>
      loadKey(SORT_DAYS, online, { items: [] })
        .then((v) => setN(todoCount(v.items, todayYmd())))
        .catch(() => {});
    read();
    return watchKeys([SORT_DAYS], read, 15000);
  }, [online]);
  if (!n) return null;
  return (
    <button type="button" onClick={() => onPage("photoSort")} className="mb-4 flex min-h-12 w-full items-center gap-2 rounded-2xl border border-stone-200 bg-white px-4 text-left text-sm font-semibold text-stone-900 hover:border-stone-400" data-confirm-sort>
      <span className="min-w-0 flex-1">사진 순서 정할 상품 {n}개</span>
      <ChevronRight size={20} className="shrink-0 text-stone-400" />
    </button>
  );
}

export default function ConfirmPage({ q, onPage }) {
  const { value, ready, err, online, load, change } = q;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [last, setLast] = useState(null); // {id, next} 방금 답한 카드 — 그 자리에 한 줄로 남기고 다음 카드로 간다
  const [showDone, setShowDone] = useState(false);
  const [big, setBig] = useState(null);
  const [urls, setUrls] = useState({});
  const [now, setNow] = useState(() => Date.now());
  const lock = useRef(0);
  const spot = useRef(null);

  const open = useMemo(() => openCards(value), [value]);
  const done = useMemo(() => doneCards(value, now), [value, now]);
  const lastCard = last && done.find((c) => c.id === last.id);
  // 종류 고르기 (12/31) — 고른 종류를 다 보면 저절로 전체로. 다음에 열 땐 늘 전체부터(걸러 둔 채로 잊지 않게 기억하지 않는다)
  const [tab, setTab] = useState("");
  const kinds = useMemo(() => kindCounts(open), [open]);
  const kind = kinds.some(([k]) => k === tab) ? tab : "";
  // 보는 중에 새로 온 카드는 맨 아래에 따로 — 앞에 끼어들어 단추 자리가 밀리지 않게. 답하거나 종류를 바꾸면 제 날짜로
  const [known, setKnown] = useState(null);
  if (ready && !known) setKnown(new Set(open.map((c) => c.id)));
  const groups = useMemo(() => {
    const mine = open.filter((c) => !kind || (c.kind || "그 밖") === kind);
    const fresh = known ? mine.filter((c) => !known.has(c.id)) : [];
    return [...byDay(mine.filter((c) => !fresh.includes(c)), now), ...(fresh.length ? [{ day: "new", cards: fresh }] : [])];
  }, [open, kind, known, now]);
  const shown = useMemo(() => groups.flatMap((g) => g.cards), [groups]);
  const pickKind = (k) => {
    setTab(k);
    setKnown(null);
    setLast(null);
  };
  const lastBefore = lastCard && shown.some((c) => c.id === last.next) ? last.next : null;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  // 보관함 사진 주소 — 새 사진이 생기거나 3시간 반마다
  const keys = [...new Set(open.flatMap((c) => c.media.flatMap((m) => [m, ...m.from]).filter((m) => !m.url).map((m) => m.photo)))].sort().join("|");
  useEffect(() => {
    if (!keys) return;
    let alive = true;
    const list = keys.split("|");
    const read = () =>
      photoUrls(list, online)
        .then((r) => alive && setUrls((u) => ({ ...u, ...Object.fromEntries(list.map((k) => [k, r[k] || ""])) })))
        .catch(() => alive && setUrls((u) => ({ ...Object.fromEntries(list.map((k) => [k, ""])), ...u })));
    read();
    const t = setInterval(read, RESIGN_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [keys, online]);
  const srcOf = useCallback((m) => m.url || urls[m.photo], [urls]);

  // 답하면 방금 답한 줄이 화면 위로 → 바로 아래가 다음 카드
  useEffect(() => {
    if (last) spot.current?.scrollIntoView({ block: "start" });
  }, [last]);

  const run = async (fn, after) => {
    if (busy || Date.now() < lock.current) return;
    setBusy(true);
    setMsg("");
    try {
      after(await change(fn));
    } catch (e) {
      setMsg(`저장하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요. (${e?.message || e})`);
    } finally {
      lock.current = Date.now() + LOCK_MS;
      setBusy(false);
    }
  };

  const onAnswer = (card, status, draft) => {
    const at = new Date().toISOString();
    const i = shown.findIndex((c) => c.id === card.id);
    return run(answerCard(card.id, status, { ...draft, at, by: me() }), (v) => {
      setNow(Date.now());
      const saved = (v.items || []).find((x) => x.id === card.id);
      if (saved?.answer?.at === at) {
        // 고른 종류의 마지막 카드였으면 전체 맨 앞 카드로
        const left = openCards(v);
        const over = kind && !left.some((c) => (c.kind || "그 밖") === kind);
        if (over) setTab("");
        setKnown(null);
        setLast({ id: card.id, next: (over ? byDay(left)[0]?.cards[0]?.id : shown[i + 1]?.id) || null });
      }
      else setMsg(saved ? "다른 기기에서 먼저 답한 카드예요. 아래 '답한 것'에서 볼 수 있어요." : "그 사이 치워진 카드예요. 이 답은 저장하지 않았어요.");
    });
  };
  const onUndo = (card) =>
    run(undoCard(card.id), (v) => {
      const x = (v.items || []).find((c) => c.id === card.id);
      if (x?.status === "open") setLast((l) => (l?.id === card.id ? null : l));
      else setMsg(`${card.from || "만든"} 창에서 이미 읽어 가서 되돌릴 수 없어요. 그 창에 바로 말해 주세요.`);
    });

  const onBig = (card, m) => {
    const same = (card.choose ? card.media : card.media.flatMap((x) => [x, ...x.from])).filter((x) => x.type === m.type && srcOf(x));
    setBig({ type: m.type, at: Math.max(0, same.indexOf(m)), list: same.map((x) => ({ src: srcOf(x), title: x.label || card.title })) });
  };
  const onRef = (card, i) => setBig({ type: "image", at: i, list: card.refs.urls.map((src) => ({ src })) });
  const closeBig = useCallback(() => setBig(null), []);

  const justLine = lastCard && (
    <div ref={spot} className="scroll-mt-3 rounded-2xl border border-emerald-200 bg-emerald-50" data-confirm-last>
      <DoneRow card={lastCard} now={now} busy={busy} onUndo={onUndo} />
    </div>
  );
  const rest = lastCard ? done.filter((c) => c.id !== lastCard.id) : done;

  return (
    <div className="@container" data-confirm-page>
      <div className="mb-4">
        <h2 className="flex items-center gap-2 text-xl font-bold text-stone-900">
          오늘 볼 것
          {open.length > 0 && <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white tabular-nums">{open.length}</span>}
        </h2>
        <p className="mt-0.5 text-sm text-stone-500">보고 OK나 고칠 말만 눌러 주세요. 답은 만든 창이 읽어 가요.</p>
      </div>
      <SortLine online={online} onPage={onPage} />

      {msg && (
        <p role="alert" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          {msg}
        </p>
      )}
      {err && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="min-w-0 flex-1">{err}</span>
          <button type="button" onClick={() => load()} className="min-h-11 rounded-xl border border-amber-300 bg-white px-3 font-semibold">
            다시 읽기
          </button>
        </div>
      )}

      {kinds.length > 1 && (
        <div role="group" aria-label="종류 고르기" className="mb-4 flex flex-wrap gap-1.5" data-confirm-kinds>
          {[["", open.length], ...kinds].map(([k, n]) => (
            <button
              key={k || "all"}
              type="button"
              aria-pressed={kind === k}
              onClick={() => pickKind(k)}
              className={"min-h-11 rounded-full border px-4 text-sm font-semibold " + (kind === k ? "border-stone-800 bg-stone-800 text-white" : "border-stone-200 bg-white text-stone-700 hover:border-stone-400")}
            >
              {k || "전체"} <span className={"tabular-nums " + (kind === k ? "text-stone-300" : "text-stone-400")}>{n}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {/* flatMap — 한 줄로 펴야 앞 묶음이 비어도 카드가 새로 그려지지 않는다(적던 고칠 말이 안 지워짐) */}
        {groups.flatMap((g) =>
          g.cards.map((c, i) => (
            <div key={c.id} className="flex flex-col gap-4">
              {lastBefore === c.id && justLine}
              {i === 0 && (groups.length > 1 || g.day) && <DayHead day={g.day} n={g.cards.length} now={now} />}
              <Card card={c} srcOf={srcOf} now={now} busy={busy} onAnswer={onAnswer} onBig={onBig} onRef={onRef} />
            </div>
          )),
        )}
        {!lastBefore && justLine}
        {ready && !open.length && <Empty title="오늘 볼 것이 없어요" hint="새로 볼 것이 생기면 메뉴에 숫자가 떠요." />}
        {!ready && !err && <p className="py-12 text-center text-sm text-stone-400">불러오는 중</p>}
      </div>

      {rest.length > 0 && (
        <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white" data-confirm-done>
          <button type="button" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)} className="flex min-h-12 w-full items-center gap-2 px-4 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50">
            답한 것 <span className="text-stone-400 tabular-nums">{rest.length}</span>
            <span className="ml-auto text-xs font-normal text-stone-400">최근 14일</span>
            <ChevronDown size={16} className={"shrink-0 text-stone-400 " + (showDone ? "rotate-180" : "")} />
          </button>
          {showDone && (
            <ul className="border-t border-stone-100">
              {rest.map((c) => (
                <li key={c.id} className="border-t border-stone-100 first:border-t-0">
                  <DoneRow card={c} now={now} busy={busy} onUndo={onUndo} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {big?.type === "video" && <ClipBig clips={big.list} at={big.at} onClose={closeBig} scrub />}
      {big?.type === "image" && <BigSlides urls={big.list.map((x) => x.src)} start={big.at} onClose={closeBig} />}
    </div>
  );
}
