/**
 * 우리 레퍼런스 (2026-12-16) — 릴스 기획 › 세 번째 탭.
 * 세원: "우리 릴스 레퍼런스 다 모아두는 곳 erp 릴스 기획 칸하나 만들어서 넣자. 만드는 영상이 너무 많아서. 캡컷_릴스 칸이랑 매니저랑 협업해줘"
 * → 소재(메타 광고)·릴스를 만들 때 **따라갈 우리 영상**(1군 본보기 · 후킹 1군 구도 · 세원 최종본)을 영상과 같이 한 곳에.
 *   남의 릴스를 모으는 '레퍼런스 라이브러리'와는 따로. 세원은 한눈에 보고, 캡컷_릴스 창은 여기서 골라 만든다.
 *
 * 저장
 *   settings our_reels      {items:[요약]} — 목록(가볍게). 한 줄 = 아래 ITEM
 *   settings our_reel_<id>  {cuts, subs, sfx, canvas, duration, at} — CapCut 에서 읽은 편집 자세히(상세를 열 때만 읽는다)
 *   Storage reels/ours/<id>.mp4 · ours/<id>-thumb.jpg
 * 넣는 길: ① 사무실 PC poclo-cafe24/our_reel_put.py (캡컷_릴스 창 — CapCut draft 에서 컷·자막·효과음까지, 영상은 H.264 로 줄여서)
 *          ② 이 화면 '영상 넣기'(파일 그대로, 50MB 한도 — 컷표 없음)
 * 상태: 기준(⭐ 세원이 정함) · 후보(새로 들어온 것) · 참고 · 하지 말 것. 이은 광고가 1군이면 '1군 후보'를 저절로 표시하고, 기준으로 올리는 건 세원.
 * 1군 판정은 소재 성적표와 같은 규칙(lib/creatives gunOf — 링크 CPC 200 미만 + 클릭 후 1일 구매 1↑ + 1일 ROAS 2.7↑, 광고비 1만↑).
 *
 * ITEM {id, title, capcut, file, state, frame, model, product, shootDate, room, seconds, music, hook,
 *       sewonFix, sewonQuote, note, ads:[{id,name}], refId, refFile, video, thumb, thumbAt, nCuts, nSubs,
 *       addedAt, by, baseAt}
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Film, Star, Copy, Check, X, Trash2, Search, Upload, Link2, ChevronDown, Loader2, Info, Clapperboard, Plus, Pencil } from "lucide-react";
import { loadKey, changeKey, onSettingsChange, watchKeys, upsert, remove, FIELD, md } from "../lib/shoot";
import { readStats, GUN } from "../lib/creatives";
import { newId } from "../lib/id";
import { isRemote, supabase } from "../lib/supabase";
import { EditableTitle } from "./ContentBits";

const KEY = "our_reels";
export const OUR_COUNT_KEY = "poclo_our_reels_n"; // 탭 이름의 개수(릴스 기획이 이 키를 안 읽어도 되게)

const STATES = {
  base: { label: "⭐ 기준", cls: "bg-amber-400 text-amber-950" },
  cand: { label: "후보", cls: "bg-sky-100 text-sky-800" },
  ref: { label: "참고", cls: "bg-stone-200 text-stone-700" },
  dont: { label: "하지 말 것", cls: "bg-rose-100 text-rose-800" },
};
const STATE_ORDER = ["base", "cand", "ref", "dont"];
// 캡컷_릴스 창이 쓰는 틀 이름 (12/16)
const FRAMES = ["후킹 1군", "다가왔다 물러나기", "설명형", "pov 정보형", "체크리스트", "흰 상자", "후기형", "기획형", "실루엣", "대본판"];
const GUN_RANK = { gun1: 4, gun2: 3, comp: 2, power: 1 };
const MAX_MB = 50;

const sec = (s) => (s == null || s === "" ? "" : `${Math.round(Number(s) * 10) / 10}초`);
const t2 = (s) => (s == null ? "" : (Math.round(Number(s) * 100) / 100).toFixed(2));
const won = (n) => (n == null ? "—" : Math.round(n).toLocaleString("ko-KR") + "원");
const titleOf = (x) => x.title || x.capcut || "이름 없는 영상";
const dayOf = (x) => x.shootDate || String(x.addedAt || "").slice(0, 10);

/** 이은 광고 중 가장 좋은 판정 */
function bestGun(rows) {
  let g = "";
  for (const r of rows) if (r.gun && (GUN_RANK[r.gun] || 0) > (GUN_RANK[g] || 0)) g = r.gun;
  return g;
}

/** 영상 파일 → 0.5초 장면 썸네일 + 길이 */
async function grabThumb(file, at = 0.5) {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    await new Promise((ok, bad) => {
      v.onloadedmetadata = ok;
      v.onerror = () => bad(new Error("영상을 못 읽었어요"));
    });
    const dur = v.duration || 0;
    v.currentTime = Math.min(at, Math.max(0, dur - 0.1));
    await new Promise((ok) => {
      v.onseeked = ok;
      setTimeout(ok, 3000);
    });
    const w = 360;
    const h = Math.round(w * (v.videoHeight && v.videoWidth ? v.videoHeight / v.videoWidth : 16 / 9));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d").drawImage(v, 0, 0, w, h);
    const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.82));
    return { blob, seconds: dur ? Math.round(dur * 10) / 10 : null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function CopyBtn({ text, label }) {
  const [done, setDone] = useState(false);
  if (!text) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-xs text-stone-600 hover:bg-stone-50"
    >
      {done ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
      {label}
    </button>
  );
}

function Chip({ on, onClick, children, tone = "stone" }) {
  const onCls = tone === "amber" ? "bg-amber-400 text-amber-950" : "bg-stone-900 text-white";
  return (
    <button
      type="button"
      onClick={onClick}
      className={"shrink-0 rounded-full px-3 py-1 text-xs font-medium " + (on ? onCls : "bg-white text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50")}
    >
      {children}
    </button>
  );
}

export default function OurReels({ online, putFile, fileUrl, fileUrls, library = [], onOpenRef, onCount }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [stats, setStats] = useState(null); // 소재 성적(meta_ad_stats) — 이 탭을 열 때만
  const [statsAt, setStatsAt] = useState("");
  const [thumbs, setThumbs] = useState({});
  const [stateF, setStateF] = useState("all");
  const [frameF, setFrameF] = useState("");
  const [modelF, setModelF] = useState("");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await loadKey(KEY, online, { items: [] }));
      setErr("");
    } catch (e) {
      setErr(`목록을 못 읽었어요 (${e.message || e})`);
    }
  }, [online]);
  useEffect(() => {
    load();
    const off = onSettingsChange((k) => k === KEY && load());
    const stop = watchKeys([KEY], () => load(), 5000);
    return () => {
      off();
      stop();
    };
  }, [load]);
  useEffect(() => {
    let alive = true;
    loadKey("meta_ad_stats", online, {})
      .then((v) => {
        if (!alive) return;
        setStats(readStats(v));
        setStatsAt(v?.at || "");
      })
      .catch(() => alive && setStats([]));
    return () => {
      alive = false;
    };
  }, [online]);

  const items = useMemo(() => data?.items || [], [data]);
  useEffect(() => {
    if (data) {
      onCount?.(items.length);
      try {
        localStorage.setItem(OUR_COUNT_KEY, String(items.length));
      } catch {
        /* 무시 */
      }
    }
  }, [data, items.length, onCount]);

  const byAd = useMemo(() => new Map((stats || []).map((o) => [String(o.id), o])), [stats]);
  const adRowsOf = useCallback((x) => (x.ads || []).map((a) => byAd.get(String(a.id)) || { id: a.id, name: a.name, missing: true }), [byAd]);

  const save = useCallback(
    async (patchOrItem) => {
      setData((d) => upsert(patchOrItem)(d || { items: [] }));
      try {
        setData(await changeKey(KEY, online, upsert(patchOrItem), { items: [] }));
      } catch (e) {
        setErr(e.message || "저장하지 못했어요");
        load();
      }
    },
    [online, load],
  );
  const patch = useCallback((id, p) => save({ id, ...p }), [save]);

  const drop = useCallback(
    async (x) => {
      setOpenId(null);
      setData((d) => remove(x.id)(d || { items: [] }));
      try {
        setData(await changeKey(KEY, online, remove(x.id), { items: [] }));
        if (isRemote && online) {
          const keys = [x.video, x.thumb].filter(Boolean);
          if (keys.length) await supabase.storage.from("reels").remove(keys);
          await supabase.from("settings").delete().eq("key", `our_reel_${x.id}`);
        }
      } catch (e) {
        setErr(e.message || "지우지 못했어요");
        load();
      }
    },
    [online, load],
  );

  // 썸네일 — 보이는 카드 전부를 한 번에 서명
  const thumbKey = (x) => (x.thumb ? `${x.thumb}|${x.thumbAt || ""}` : "");
  useEffect(() => {
    const want = items.filter((x) => x.thumb && thumbs[thumbKey(x)] === undefined).slice(0, 100);
    if (!want.length || !fileUrls) return;
    let alive = true;
    fileUrls(want.map((x) => x.thumb))
      .then((map) => {
        if (!alive) return;
        setThumbs((t) => ({ ...t, ...Object.fromEntries(want.map((x) => [thumbKey(x), map[x.thumb] || null])) }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [items, fileUrls, thumbs]);

  const decorated = useMemo(
    () =>
      items.map((x) => {
        const rows = adRowsOf(x);
        const gun = bestGun(rows);
        return { x, rows, gun, gun1Cand: gun === "gun1" && x.state !== "base" };
      }),
    [items, adRowsOf],
  );

  const frames = useMemo(() => [...new Set([...FRAMES, ...items.map((x) => x.frame).filter(Boolean)])].filter((f) => items.some((x) => x.frame === f)), [items]);
  const models = useMemo(() => [...new Set(items.map((x) => x.model).filter(Boolean))], [items]);
  const counts = useMemo(() => {
    const c = { all: items.length, gun1: 0 };
    for (const d of decorated) {
      c[d.x.state || "cand"] = (c[d.x.state || "cand"] || 0) + 1;
      if (d.gun1Cand) c.gun1 += 1;
    }
    return c;
  }, [items, decorated]);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return decorated
      .filter(({ x, gun1Cand }) => {
        const st = x.state || "cand";
        if (stateF === "gun1" ? !gun1Cand : stateF !== "all" && st !== stateF) return false;
        if (frameF && x.frame !== frameF) return false;
        if (modelF && x.model !== modelF) return false;
        if (words.length) {
          const hay = [x.title, x.capcut, x.file, x.frame, x.model, x.product, x.note, x.sewonFix, x.sewonQuote, x.hook, x.music, ...(x.ads || []).map((a) => a.name)].join(" ").toLowerCase();
          if (!words.every((w) => hay.includes(w))) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const s = STATE_ORDER.indexOf(a.x.state || "cand") - STATE_ORDER.indexOf(b.x.state || "cand");
        if (s) return s;
        return dayOf(b.x).localeCompare(dayOf(a.x));
      });
  }, [decorated, stateF, frameF, modelF, q]);

  const open = openId ? decorated.find((d) => d.x.id === openId) : null;

  if (!data) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-stone-50 px-4 py-6 text-sm text-stone-500">
        <Loader2 size={16} className="animate-spin" /> 우리 레퍼런스를 불러오는 중…
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-xl text-sm leading-relaxed text-stone-600">
          소재(메타 광고)·릴스 만들 때 <b className="font-semibold text-stone-800">따라갈 우리 영상</b>이에요. 남의 릴스는 '레퍼런스 라이브러리'에.
          캡컷_릴스 창이 CapCut 프로젝트에서 컷·자막까지 읽어 넣고, <b className="font-semibold text-stone-800">⭐ 기준</b>은 세원이 정해요.
        </p>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-2 text-sm font-medium text-white hover:bg-rose-800"
        >
          <Upload size={15} /> 영상 넣기
        </button>
      </div>

      {err && (
        <p className="mb-3 flex items-start gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <Info size={14} className="mt-0.5 shrink-0" /> {err}
        </p>
      )}

      <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
        <Chip on={stateF === "all"} onClick={() => setStateF("all")}>전체 {counts.all}</Chip>
        {STATE_ORDER.map((k) => (
          <Chip key={k} on={stateF === k} onClick={() => setStateF(stateF === k ? "all" : k)} tone={k === "base" ? "amber" : "stone"}>
            {STATES[k].label} {counts[k] || 0}
          </Chip>
        ))}
        {counts.gun1 > 0 && (
          <Chip on={stateF === "gun1"} onClick={() => setStateF(stateF === "gun1" ? "all" : "gun1")} tone="amber">
            👑 1군 후보 {counts.gun1}
          </Chip>
        )}
      </div>
      {(frames.length > 0 || models.length > 0) && (
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
          {frames.map((f) => (
            <Chip key={f} on={frameF === f} onClick={() => setFrameF(frameF === f ? "" : f)}>
              {f}
            </Chip>
          ))}
          {frames.length > 0 && models.length > 0 && <span className="mx-1 w-px shrink-0 bg-stone-200" />}
          {models.map((m) => (
            <Chip key={m} on={modelF === m} onClick={() => setModelF(modelF === m ? "" : m)}>
              {m}
            </Chip>
          ))}
        </div>
      )}
      <div className="relative mb-4">
        <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-stone-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQ("")}
          placeholder="찾기 — CapCut 이름 · 상품 · 틀 · 광고 이름 · 메모"
          className={FIELD + " pl-9"}
        />
      </div>

      {!items.length ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 px-5 py-10 text-center">
          <Clapperboard size={28} className="mx-auto text-stone-400" />
          <p className="mt-2 text-sm font-medium text-stone-700">아직 넣은 우리 영상이 없어요</p>
          <p className="mt-1 text-xs leading-relaxed text-stone-500">
            1군 본보기·후킹 1군 구도 같은 기준 영상부터 넣어 주세요. 캡컷_릴스 창이 사무실 PC 도구로 넣으면 컷표·자막까지 같이 들어와요.
          </p>
        </div>
      ) : !shown.length ? (
        <p className="rounded-xl bg-stone-50 px-4 py-6 text-center text-sm text-stone-500">고른 조건에 맞는 영상이 없어요.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map(({ x, rows, gun, gun1Cand }) => (
            <Card
              key={x.id}
              x={x}
              rows={rows}
              gun={gun}
              gun1Cand={gun1Cand}
              thumb={thumbs[thumbKey(x)]}
              onOpen={() => setOpenId(x.id)}
              onDelete={() => window.confirm(`'${titleOf(x)}' 을(를) 우리 레퍼런스에서 지울까요? 보관한 영상도 같이 지워져요 (원본 파일·CapCut 은 그대로).`) && drop(x)}
            />
          ))}
        </div>
      )}

      {open && (
        <Detail
          key={open.x.id}
          d={open}
          online={online}
          fileUrl={fileUrl}
          thumb={thumbs[thumbKey(open.x)]}
          stats={stats}
          statsAt={statsAt}
          library={library}
          onOpenRef={onOpenRef}
          onPatch={(p) => patch(open.x.id, p)}
          onDelete={() => drop(open.x)}
          onClose={() => setOpenId(null)}
        />
      )}
      {adding && (
        <AddSheet
          online={online}
          putFile={putFile}
          onClose={() => setAdding(false)}
          onSave={async (it) => {
            await save(it);
            setAdding(false);
            setOpenId(it.id);
          }}
        />
      )}
    </div>
  );
}

function Card({ x, rows, gun, gun1Cand, thumb, onOpen, onDelete }) {
  const st = STATES[x.state || "cand"];
  const top = rows.filter((r) => !r.missing).sort((a, b) => (GUN_RANK[b.gun] || 0) - (GUN_RANK[a.gun] || 0) || b.spend - a.spend)[0];
  // 카드 안에 지우기 단추가 있어서 카드는 button 이 아니라 div role=button (버튼 안 버튼 금지)
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onOpen())}
      className="group cursor-pointer overflow-hidden rounded-xl bg-white text-left ring-1 ring-stone-200 hover:ring-stone-400 focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:outline-none"
    >
      <div className={"relative aspect-[9/16] bg-stone-100 " + (x.state === "base" ? "ring-2 ring-amber-400 ring-inset" : "")}>
        {thumb ? (
          <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-stone-300">
            <Film size={30} />
          </div>
        )}
        <span className={"absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold " + st.cls}>{st.label}</span>
        {gun && <span className={"absolute top-1.5 right-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold " + GUN[gun][1]}>{GUN[gun][0]}</span>}
        {gun1Cand && (
          <span className="absolute inset-x-1.5 bottom-7 rounded-md bg-amber-400/95 px-2 py-0.5 text-center text-[11px] font-semibold text-amber-950">1군 후보 — 기준으로 올릴까요?</span>
        )}
        {x.seconds ? <span className="absolute right-1.5 bottom-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white tabular-nums">{sec(x.seconds)}</span> : null}
        {x.nCuts ? <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white">컷 {x.nCuts}</span> : null}
      </div>
      <div className="space-y-0.5 p-2">
        <div className="flex items-start gap-1">
          <p className="line-clamp-2 min-w-0 flex-1 text-[13px] leading-snug font-medium text-stone-900">{titleOf(x)}</p>
          <button
            type="button"
            aria-label="우리 레퍼런스에서 지우기"
            title="지우기"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="-mt-0.5 -mr-1 shrink-0 rounded-md p-1 text-stone-300 hover:bg-rose-50 hover:text-rose-600 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          >
            <Trash2 size={14} />
          </button>
        </div>
        <p className="truncate text-xs text-stone-500">{[x.frame, x.model, x.product].filter(Boolean).join(" · ") || "틀·모델 아직 없음"}</p>
        {top ? (
          <p className="truncate text-[11px] text-stone-500 tabular-nums">
            링크 CPC {top.lcpc == null ? "—" : won(top.lcpc)} · 1일 ROAS {top.roas1.toFixed(2)}
          </p>
        ) : (
          <p className="truncate text-[11px] text-stone-400">{x.capcut || "광고 성적 없음"}</p>
        )}
      </div>
    </div>
  );
}

function Row({ k, children }) {
  return (
    <div className="flex gap-3 py-1 text-sm">
      <span className="w-16 shrink-0 text-stone-400">{k}</span>
      <span className="min-w-0 flex-1 break-words text-stone-800">{children}</span>
    </div>
  );
}

/** 칸 벗어나면 저장하는 글 칸 */
function NoteField({ label, value, onSave, placeholder, rows = 2 }) {
  const [v, setV] = useState(value || "");
  useEffect(() => setV(value || ""), [value]);
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-stone-500">{label}</span>
      <textarea
        rows={rows}
        value={v}
        placeholder={placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v.trim() !== (value || "").trim() && onSave(v.trim())}
        className={FIELD + " resize-y leading-relaxed"}
      />
    </label>
  );
}

function Detail({ d, online, fileUrl, thumb, stats, statsAt, library, onOpenRef, onPatch, onDelete, onClose }) {
  const { x, rows } = d;
  const [video, setVideo] = useState(null);
  const [edit, setEdit] = useState(false);
  const [more, setMore] = useState(null); // our_reel_<id> — 펼칠 때 읽음
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    if (x.video && fileUrl) fileUrl(x.video).then((u) => alive && setVideo(u || null));
    return () => {
      alive = false;
    };
  }, [x.video, x.thumbAt, fileUrl]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  useEffect(() => {
    if (!moreOpen || more) return;
    loadKey(`our_reel_${x.id}`, online, {})
      .then((v) => setMore(v || {}))
      .catch(() => setMore({}));
  }, [moreOpen, more, x.id, online]);

  const ref = x.refId ? library.find((l) => l.id === x.refId) : null;
  const st = x.state || "cand";

  return (
    <div className="backdrop-in fixed inset-0 z-40 flex items-center justify-center bg-stone-900/45 p-2 sm:p-4">
      <button type="button" aria-label="닫기" onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="sheet relative z-10 flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center gap-2 border-b border-stone-100 px-4 py-3">
          <div className="min-w-0 flex-1">
            <EditableTitle value={titleOf(x)} onChange={(t) => onPatch({ title: t })} />
          </div>
          <button type="button" onClick={onClose} aria-label="닫기" className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100">
            <X size={18} />
          </button>
        </div>
        <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,320px)_1fr] lg:overflow-hidden">
          <div className="bg-stone-950 p-3 lg:overflow-y-auto">
            <div className="mx-auto aspect-[9/16] max-h-[70vh] overflow-hidden rounded-xl bg-stone-900">
              {video ? (
                <video key={video} src={video} poster={thumb || undefined} controls playsInline loop className="h-full w-full object-contain" />
              ) : thumb ? (
                <img src={thumb} alt="" className="h-full w-full object-contain" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-stone-500">
                  <Film size={30} />
                  <span className="text-xs">{x.video ? "영상을 불러오는 중…" : "보관한 영상이 없어요"}</span>
                </div>
              )}
            </div>
            {x.file && (
              <p className="mt-2 text-center text-[11px] break-all text-stone-400" title={x.file}>
                {x.file}
              </p>
            )}
          </div>

          <div className="space-y-5 p-4 lg:overflow-y-auto">
            {/* 상태 */}
            <div>
              <div className="flex flex-wrap gap-1.5">
                {STATE_ORDER.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onPatch({ state: k, baseAt: k === "base" ? new Date().toISOString() : x.baseAt || null })}
                    className={"rounded-full px-3 py-1.5 text-xs font-semibold " + (st === k ? STATES[k].cls + " ring-2 ring-stone-900/10" : "bg-white text-stone-500 ring-1 ring-stone-200 hover:bg-stone-50")}
                  >
                    {STATES[k].label}
                  </button>
                ))}
              </div>
              {d.gun1Cand && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <Star size={13} className="mt-0.5 shrink-0" /> 이은 광고가 1군이에요. 기준으로 올릴지는 세원이 정해요.
                </p>
              )}
            </div>

            {/* 정보 */}
            <section>
              <div className="mb-1 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-stone-900">정보</h3>
                <button type="button" onClick={() => setEdit((e) => !e)} className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800">
                  <Pencil size={12} /> {edit ? "닫기" : "고치기"}
                </button>
              </div>
              {edit ? (
                <InfoForm x={x} onSave={(p) => (onPatch(p), setEdit(false))} />
              ) : (
                <div className="divide-y divide-stone-100">
                  <Row k="CapCut">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{x.capcut || "—"}</span>
                      <CopyBtn text={x.capcut} label="이름 복사" />
                    </span>
                  </Row>
                  {x.file && (
                    <Row k="완성 파일">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-xs break-all text-stone-600">{x.file}</span>
                        <CopyBtn text={x.file} label="경로 복사" />
                      </span>
                    </Row>
                  )}
                  <Row k="틀">{x.frame || "—"}</Row>
                  <Row k="모델">{x.model || "—"}</Row>
                  <Row k="상품">{x.product || "—"}</Row>
                  <Row k="촬영">{[x.shootDate && md(x.shootDate), x.room].filter(Boolean).join(" · ") || "—"}</Row>
                  <Row k="길이">{sec(x.seconds) || "—"}</Row>
                  {x.hook && <Row k="훅">{x.hook}</Row>}
                  {x.music && <Row k="음악">{x.music}</Row>}
                  <Row k="넣은 날">
                    {String(x.addedAt || "").slice(0, 10) ? md(String(x.addedAt).slice(0, 10)) : "—"}
                    {x.by ? ` · ${x.by}` : ""}
                  </Row>
                </div>
              )}
            </section>

            {/* 세원 */}
            <section className="space-y-3">
              <NoteField label="세원이 고친 점 (한 줄)" value={x.sewonFix} onSave={(v) => onPatch({ sewonFix: v })} placeholder="예: 훅 2초로 줄임 · 셀카 컷 뺌" />
              <NoteField label="세원 원문" value={x.sewonQuote} onSave={(v) => onPatch({ sewonQuote: v })} placeholder="세원이 한 말 그대로" />
              <NoteField label="메모" value={x.note} onSave={(v) => onPatch({ note: v })} placeholder="따라 할 때 볼 것" />
            </section>

            {/* 성적 */}
            <AdsBox x={x} rows={rows} stats={stats} statsAt={statsAt} onPatch={onPatch} />

            {/* 따라 한 레퍼 */}
            <RefBox x={x} refItem={ref} library={library} onOpenRef={onOpenRef} onPatch={onPatch} />

            {/* CapCut 편집 자세히 */}
            <section>
              <button type="button" onClick={() => setMoreOpen((o) => !o)} className="flex w-full items-center justify-between text-left">
                <h3 className="text-sm font-semibold text-stone-900">
                  CapCut 편집 자세히{" "}
                  <span className="font-normal text-stone-400">{x.nCuts || x.nSubs ? `컷 ${x.nCuts || 0} · 자막 ${x.nSubs || 0}` : "(PC 도구로 넣은 것만)"}</span>
                </h3>
                <ChevronDown size={16} className={"text-stone-400 transition-transform " + (moreOpen ? "rotate-180" : "")} />
              </button>
              {moreOpen && <EditTables more={more} />}
            </section>

            <div className="flex justify-end border-t border-stone-100 pt-3">
              <button
                type="button"
                onClick={() => window.confirm(`'${titleOf(x)}' 을(를) 우리 레퍼런스에서 지울까요? 보관한 영상도 같이 지워져요 (원본 파일·CapCut 은 그대로).`) && onDelete()}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-50"
              >
                <Trash2 size={13} /> 지우기
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoForm({ x, onSave }) {
  const [f, setF] = useState({
    capcut: x.capcut || "",
    file: x.file || "",
    frame: x.frame || "",
    model: x.model || "",
    product: x.product || "",
    shootDate: x.shootDate || "",
    room: x.room || "",
    hook: x.hook || "",
    music: x.music || "",
  });
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const L = ({ k, label, ...p }) => (
    <label className="block">
      <span className="mb-1 block text-xs text-stone-500">{label}</span>
      <input value={f[k]} onChange={set(k)} className={FIELD} {...p} />
    </label>
  );
  return (
    <div className="space-y-2.5 rounded-xl bg-stone-50 p-3">
      <div className="grid gap-2.5 sm:grid-cols-2">
        {L({ k: "capcut", label: "CapCut 프로젝트 이름 (정확히)" })}
        {L({ k: "frame", label: "틀", list: "our-frames" })}
        {L({ k: "model", label: "모델", list: "our-models" })}
        {L({ k: "product", label: "상품" })}
        {L({ k: "shootDate", label: "촬영 날짜", type: "date" })}
        {L({ k: "room", label: "촬영 방" })}
      </div>
      {L({ k: "file", label: "완성 파일 경로" })}
      {L({ k: "hook", label: "훅 (첫 줄)" })}
      {L({ k: "music", label: "음악" })}
      <datalist id="our-frames">
        {FRAMES.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="our-models">
        {["주현", "태은", "지원"].map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onSave(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])))}
          className="rounded-lg bg-stone-900 px-3 py-1.5 text-sm font-medium text-white"
        >
          저장
        </button>
      </div>
    </div>
  );
}

function AdsBox({ x, rows, stats, statsAt, onPatch }) {
  const [q, setQ] = useState("");
  const [picking, setPicking] = useState(false);
  const linked = useMemo(() => new Set((x.ads || []).map((a) => String(a.id))), [x.ads]);
  // 추천: 광고 이름의 날짜가 CapCut 이름 앞 4자리와 같거나, 상품 첫 낱말이 들어간 것
  // 광고 이름은 '1216 - 콤비 …' 꼴이 많고 '(9:16) 261101 - 테디 …' 도 있어서 둘 다 (12/16 시험에서 잡음)
  const hints = useMemo(() => {
    const out = [];
    const mmdd = /^(\d{4})_/.exec(x.capcut || "")?.[1];
    if (mmdd) out.push("26" + mmdd, mmdd + " -");
    const w = String(x.product || "").split(/\s+/).find((s) => s.length >= 2);
    if (w) out.push(w);
    return out;
  }, [x.capcut, x.product]);
  const cand = useMemo(() => {
    const list = (stats || []).filter((o) => !linked.has(String(o.id)));
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = words.length
      ? list.filter((o) => words.every((w) => String(o.name || "").toLowerCase().includes(w)))
      : list.filter((o) => hints.some((h) => String(o.name || "").includes(h)));
    return hit.sort((a, b) => b.spend - a.spend).slice(0, 8);
  }, [stats, q, hints, linked]);

  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">
          성적 <span className="font-normal text-stone-400">— 1군이 된 근거</span>
        </h3>
        <button type="button" onClick={() => setPicking((p) => !p)} className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800">
          <Plus size={12} /> 광고 잇기
        </button>
      </div>
      {rows.length ? (
        <div className="overflow-x-auto rounded-xl ring-1 ring-stone-200">
          <table className="w-full min-w-[520px] text-xs tabular-nums">
            <thead className="bg-stone-50 text-stone-500">
              <tr>
                <th className="px-2.5 py-1.5 text-left font-medium">광고</th>
                <th className="px-2 py-1.5 text-right font-medium">광고비</th>
                <th className="px-2 py-1.5 text-right font-medium">링크 CPC</th>
                <th className="px-2 py-1.5 text-right font-medium">1일 구매</th>
                <th className="px-2 py-1.5 text-right font-medium">1일 ROAS</th>
                <th className="px-2 py-1.5 font-medium">판정</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="max-w-[220px] truncate px-2.5 py-1.5 text-stone-700" title={r.name}>
                    {r.name}
                  </td>
                  {r.missing ? (
                    <td colSpan={5} className="px-2 py-1.5 text-stone-400">
                      지금 성적 자료에 없는 광고예요
                    </td>
                  ) : (
                    <>
                      <td className="px-2 py-1.5 text-right">{won(r.spend)}</td>
                      <td className="px-2 py-1.5 text-right">{r.lcpc == null ? "—" : won(r.lcpc)}</td>
                      <td className="px-2 py-1.5 text-right">{r.pu1 || 0}</td>
                      <td className="px-2 py-1.5 text-right">{r.roas1.toFixed(2)}</td>
                      <td className="px-2 py-1.5">{r.gun ? <span className={"rounded-full px-1.5 py-0.5 text-[11px] " + GUN[r.gun][1]}>{GUN[r.gun][0]}</span> : <span className="text-stone-300">—</span>}</td>
                    </>
                  )}
                  <td className="px-1.5 py-1.5 text-right">
                    <button
                      type="button"
                      aria-label="광고 빼기"
                      onClick={() => onPatch({ ads: (x.ads || []).filter((a) => String(a.id) !== String(r.id)) })}
                      className="rounded p-0.5 text-stone-300 hover:bg-stone-100 hover:text-stone-600"
                    >
                      <X size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-xl bg-stone-50 px-3 py-2.5 text-xs text-stone-500">
          이은 광고가 없어요. CapCut 이름과 메타 광고 이름은 저절로 안 이어져서 '광고 잇기'로 골라 줘요.
        </p>
      )}
      <p className="mt-1 text-[11px] text-stone-400">
        기준: 광고비 1만 원↑ · 링크 CPC 200원 미만 + 클릭 후 1일 구매 1건↑ + 1일 ROAS 2.7↑ = 👑 1군{statsAt ? ` · 성적 ${md(String(statsAt).slice(0, 10))} 기준` : ""}
      </p>
      {picking && (
        <div className="mt-2 rounded-xl bg-stone-50 p-2.5">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="광고 이름으로 찾기 (예: 261216 콤비)" className={FIELD} />
          {stats == null ? (
            <p className="mt-2 text-xs text-stone-500">성적을 불러오는 중…</p>
          ) : !cand.length ? (
            <p className="mt-2 text-xs text-stone-500">{q ? "맞는 광고가 없어요" : "추천할 광고가 없어요 — 이름으로 찾아 주세요"}</p>
          ) : (
            <ul className="mt-2 divide-y divide-stone-200/70">
              {!q && <li className="pb-1 text-[11px] text-stone-400">추천 — 광고 이름에 {hints.join(" · ")}</li>}
              {cand.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => onPatch({ ads: [...(x.ads || []), { id: String(o.id), name: o.name }] })}
                    className="flex w-full items-center gap-2 py-1.5 text-left text-xs hover:bg-white"
                  >
                    <span className="min-w-0 flex-1 truncate text-stone-700">{o.name}</span>
                    <span className="shrink-0 text-stone-500 tabular-nums">
                      {won(o.spend)} · CPC {o.lcpc == null ? "—" : Math.round(o.lcpc)} · ROAS {o.roas1.toFixed(2)}
                    </span>
                    {o.gun && <span className={"shrink-0 rounded-full px-1.5 py-0.5 text-[10px] " + GUN[o.gun][1]}>{GUN[o.gun][0]}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function RefBox({ x, refItem, library, onOpenRef, onPatch }) {
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const cand = useMemo(() => {
    const w = q.trim().toLowerCase();
    if (!w) return [];
    return library.filter((l) => String(l.title || "").toLowerCase().includes(w)).slice(0, 8);
  }, [library, q]);
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-stone-900">따라 한 레퍼</h3>
        <button type="button" onClick={() => setPicking((p) => !p)} className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800">
          <Link2 size={12} /> {refItem ? "바꾸기" : "라이브러리에서 잇기"}
        </button>
      </div>
      {refItem ? (
        <div className="flex items-center gap-2 rounded-xl bg-stone-50 px-3 py-2">
          <span className="min-w-0 flex-1 truncate text-sm text-stone-800">{refItem.title}</span>
          {onOpenRef && (
            <button type="button" onClick={() => onOpenRef(refItem)} className="shrink-0 rounded-md bg-white px-2 py-1 text-xs text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50">
              열기
            </button>
          )}
          <button type="button" aria-label="잇기 풀기" onClick={() => onPatch({ refId: "" })} className="shrink-0 rounded p-0.5 text-stone-400 hover:text-stone-700">
            <X size={13} />
          </button>
        </div>
      ) : x.refFile ? (
        <div className="flex items-center gap-2 rounded-xl bg-stone-50 px-3 py-2">
          <span className="min-w-0 flex-1 text-xs break-all text-stone-600">{x.refFile}</span>
          <CopyBtn text={x.refFile} label="경로 복사" />
        </div>
      ) : (
        <p className="rounded-xl bg-stone-50 px-3 py-2.5 text-xs text-stone-500">아직 안 이었어요.</p>
      )}
      {picking && (
        <div className="mt-2 rounded-xl bg-stone-50 p-2.5">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="레퍼런스 라이브러리에서 제목으로 찾기" className={FIELD} />
          {cand.length > 0 && (
            <ul className="mt-2 divide-y divide-stone-200/70">
              {cand.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onPatch({ refId: l.id });
                      setPicking(false);
                      setQ("");
                    }}
                    className="w-full truncate py-1.5 text-left text-xs text-stone-700 hover:bg-white"
                  >
                    {l.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function EditTables({ more }) {
  if (!more) return <p className="mt-2 text-xs text-stone-500">불러오는 중…</p>;
  const cuts = more.cuts || [];
  const subs = more.subs || [];
  const sfx = more.sfx || [];
  if (!cuts.length && !subs.length && !sfx.length) {
    return <p className="mt-2 rounded-xl bg-stone-50 px-3 py-2.5 text-xs text-stone-500">CapCut 에서 읽은 컷표가 없어요. 캡컷_릴스 창이 사무실 PC 도구로 넣으면 생겨요.</p>;
  }
  const th = "px-2 py-1.5 text-left font-medium";
  const td = "px-2 py-1.5";
  return (
    <div className="mt-2 space-y-3 text-xs tabular-nums">
      {cuts.length > 0 && (
        <div className="overflow-x-auto rounded-xl ring-1 ring-stone-200">
          <table className="w-full min-w-[480px]">
            <thead className="bg-stone-50 text-stone-500">
              <tr>
                <th className={th}>컷</th>
                <th className={th}>시작~끝</th>
                <th className={th}>원본</th>
                <th className={th}>원본 초</th>
                <th className={th}>확대</th>
                <th className={th}>위치</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {cuts.map((c, i) => (
                <tr key={i} className={c.overlay ? "bg-violet-50/50" : ""}>
                  {/* 컷 번호는 본 영상만 1, 2, 3 … (겹친 그림은 번호에 안 셈) */}
                  <td className={td}>{c.overlay ? "겹침" : cuts.slice(0, i + 1).filter((k) => !k.overlay).length}</td>
                  <td className={td}>
                    {t2(c.t)}~{t2(c.end)}
                  </td>
                  <td className={td + " max-w-[160px] truncate"} title={c.src}>
                    {c.src}
                  </td>
                  <td className={td}>{t2(c.srcT)}</td>
                  <td className={td}>{c.scale == null ? "" : `×${Math.round(c.scale * 100) / 100}`}</td>
                  <td className={td}>{c.x == null ? "" : `${Math.round(c.x * 100) / 100}, ${Math.round(c.y * 100) / 100}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {subs.length > 0 && (
        <div className="overflow-x-auto rounded-xl ring-1 ring-stone-200">
          <table className="w-full min-w-[480px]">
            <thead className="bg-stone-50 text-stone-500">
              <tr>
                <th className={th}>자막 시각</th>
                <th className={th}>글</th>
                <th className={th}>위치 y</th>
                <th className={th}>크기</th>
                <th className={th}>글꼴</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {subs.map((s, i) => (
                <tr key={i}>
                  <td className={td + " whitespace-nowrap"}>
                    {t2(s.t)}~{t2(s.end)}
                  </td>
                  <td className={td + " whitespace-pre-wrap text-stone-800"}>{s.text}</td>
                  <td className={td}>{s.y == null ? "" : Math.round(s.y * 100) / 100}</td>
                  <td className={td}>{s.size ?? ""}</td>
                  <td className={td + " max-w-[120px] truncate"} title={s.font}>
                    {s.font}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sfx.length > 0 && (
        <div className="rounded-xl bg-stone-50 px-3 py-2">
          <p className="mb-1 font-medium text-stone-600">효과음 · 소리</p>
          <ul className="space-y-0.5 text-stone-700">
            {sfx.map((s, i) => (
              <li key={i}>
                {t2(s.t)}초 · {s.name}
                {s.music ? " (음악)" : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AddSheet({ online, putFile, onClose, onSave }) {
  const [file, setFile] = useState(null);
  const [f, setF] = useState({ capcut: "", title: "", frame: "", model: "", product: "", state: "cand" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const inputRef = useRef(null);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const tooBig = file && file.size > MAX_MB * 1024 * 1024;

  const submit = async () => {
    if (!f.capcut.trim() && !f.title.trim() && !file) return setMsg("CapCut 이름이나 제목, 영상 중 하나는 있어야 해요.");
    if (tooBig) return setMsg(`영상이 ${MAX_MB}MB 넘어요. 사무실 PC 도구(캡컷_릴스 창)로 넣으면 줄여서 넣어요.`);
    setBusy(true);
    setMsg("");
    const id = newId("o");
    const it = {
      id,
      title: f.title.trim() || f.capcut.trim() || (file ? file.name.replace(/\.[^.]+$/, "") : ""),
      capcut: f.capcut.trim(),
      frame: f.frame.trim(),
      model: f.model.trim(),
      product: f.product.trim(),
      state: f.state,
      ads: [],
      addedAt: new Date().toISOString(),
      by: "ERP",
    };
    try {
      if (file) {
        const ext = (/\.([a-z0-9]+)$/i.exec(file.name)?.[1] || "mp4").toLowerCase();
        let shot = null;
        try {
          shot = await grabThumb(file);
        } catch {
          /* 썸네일 없이도 넣는다 */
        }
        if (shot) it.seconds = shot.seconds;
        const okV = online && putFile ? await putFile(`ours/${id}.${ext}`, file, file.type || "video/mp4") : false;
        if (okV) {
          it.video = `ours/${id}.${ext}`;
          if (shot?.blob && (await putFile(`ours/${id}-thumb.jpg`, shot.blob, "image/jpeg"))) {
            it.thumb = `ours/${id}-thumb.jpg`;
            it.thumbAt = Date.now();
          }
        } else {
          it.note = "영상은 보관하지 못했어요(공유 장부 로그인·저장소 확인).";
        }
      }
      await onSave(it);
    } catch (e) {
      setMsg(e.message || "넣지 못했어요");
      setBusy(false);
    }
  };

  return (
    <div className="backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-stone-900/45 p-2 sm:p-4">
      <button type="button" aria-label="닫기" onClick={() => !busy && onClose()} className="absolute inset-0 cursor-default" />
      <div className="sheet relative z-10 w-full max-w-md overflow-hidden rounded-2xl bg-white p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold text-stone-900">우리 영상 넣기</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="닫기" className="rounded-lg p-1 text-stone-500 hover:bg-stone-100">
            <X size={18} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const v = [...(e.dataTransfer.files || [])].find((x) => x.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(x.name));
            if (v) setFile(v);
          }}
          className="mb-3 flex w-full flex-col items-center gap-1 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-3 py-5 text-sm text-stone-600 hover:bg-stone-100"
        >
          <Upload size={18} />
          {file ? (
            <span className="max-w-full truncate font-medium text-stone-800">
              {file.name} · {(file.size / 1024 / 1024).toFixed(1)}MB
            </span>
          ) : (
            <span>완성 영상 고르기 · 끌어다 놓기 (선택)</span>
          )}
          {tooBig && <span className="text-xs text-rose-700">{MAX_MB}MB 넘어요</span>}
        </button>
        <input ref={inputRef} type="file" accept="video/*,.mov,.mp4,.m4v" className="hidden" onChange={(e) => e.target.files?.[0] && setFile(e.target.files[0])} />
        <div className="space-y-2.5">
          <input value={f.capcut} onChange={set("capcut")} placeholder="CapCut 프로젝트 이름 (예: 1216_완료_2)" className={FIELD} />
          <input value={f.title} onChange={set("title")} placeholder="제목 (비우면 CapCut 이름)" className={FIELD} />
          <div className="grid grid-cols-2 gap-2.5">
            <input value={f.frame} onChange={set("frame")} list="our-frames-add" placeholder="틀" className={FIELD} />
            <input value={f.model} onChange={set("model")} list="our-models-add" placeholder="모델" className={FIELD} />
          </div>
          <input value={f.product} onChange={set("product")} placeholder="상품 (예: 콤비 후리스 나그랑티)" className={FIELD} />
          <div className="flex flex-wrap gap-1.5">
            {STATE_ORDER.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setF((o) => ({ ...o, state: k }))}
                className={"rounded-full px-3 py-1 text-xs font-semibold " + (f.state === k ? STATES[k].cls : "bg-white text-stone-500 ring-1 ring-stone-200")}
              >
                {STATES[k].label}
              </button>
            ))}
          </div>
          <datalist id="our-frames-add">
            {FRAMES.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="our-models-add">
            {["주현", "태은", "지원"].map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-stone-400">
          여기서 넣으면 파일 그대로 보관해요(컷표 없음). CapCut 컷·자막까지 같이 넣고 폰에서도 잘 나오게 줄이려면 캡컷_릴스 창의 사무실 PC 도구로.
        </p>
        {msg && <p className="mt-2 text-xs text-rose-700">{msg}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-3 py-2 text-sm text-stone-600 hover:bg-stone-100">
            그만
          </button>
          <button type="button" onClick={submit} disabled={busy || tooBig} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
            {busy && <Loader2 size={14} className="animate-spin" />} 넣기
          </button>
        </div>
      </div>
    </div>
  );
}
