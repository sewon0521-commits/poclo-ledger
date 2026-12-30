import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, BookOpen, CalendarDays, Check, Clock, Copy, ExternalLink, Film, FolderHeart, FolderOpen, Footprints, ImagePlus, Link2, Loader2, Lock, MapPin, Play, Plus, RefreshCw, Shirt, Sun, Trash2, Unlock, Users, X } from "lucide-react";
import { FIELD, md, loadKey, changeKey, upsert, remove, codiName, codiItems, codiFileName, photoUrls, fixUrl, onSettingsChange, watchKeys } from "../lib/shoot";
import { clipImages, filesOf } from "../lib/pasteImages";
import { BigSlides } from "./ContentBits";
import { newId } from "../lib/id";
import { AUTO_FROM, hoursText, personOfModel, usualMinutes } from "../lib/partTime";
import { daySig, loadPeople, syncWorks } from "../lib/partTimeSync";
import { dayKey } from "../lib/journal";
import { stylingLine } from "../lib/styling";
import { useLookbook, lookOf, lookItems, videoTally } from "../lib/lookbook";
import { buildSheet, createSheet, updateSheet, sheetLink, sheetDm, SHEET_DAYS, SheetError, PREP_PARTS, hasPrep, dayPlace } from "../lib/shootSheet";
import { useWeather, WeatherRow } from "./ShootPlan";
import { Photo, CheckList } from "./ShootBits";
import StylingSheet from "./Styling";
import { MemoEditor } from "./SourcingMemo";
import { useSort, reorder, Grip } from "./CutBits";
import { guidePhoto, GUIDE_KEY, DEFAULT_GUIDE, filledItems } from "../lib/modelGuide";
import ModelGuideSheet from "./ModelGuideEditor";
import { REFS_KEY, clothsOf, refItems, refFileKeys, countsOf } from "../lib/modelRefs";
import { signedUrls } from "../lib/refClips";
import { ClothTabs, GuideSections } from "./BaseGuide";
import { ClipBig } from "./LoopClip";
import PoseBoard from "./PoseBoard";
import { posePool, shotsOf, POSES_KEY } from "../lib/poses";
import { usePoseAi, poseAiVer } from "../lib/poseReco";
import { runOrder, codiLabel } from "../lib/shootOrder";
import PosesTab from "./PosesTab";
import { ShootRun, CodiPoseSheet } from "./PoseRun";
import VideoRefsBox from "./VideoRefsBox";
// 12/14 세원 "모델 레퍼런스 … 하나로 합쳐줘" → 촬영 관리 세 번째 탭(ModelRefsPage 도 이 파일의 CopyBtn·Models 를 쓴다 — 그리는 때만 써서 서로 불러도 괜찮다)
import ModelRefsPage from "./ModelRefsPage";

/**
 * 촬영 › 촬영 관리 (10/25) — 세원: "소싱 관리랑 촬영 관리랑 따로 나눠야 할 것 같기도 하고. 모델분들도 다른 건 다 못 보게 하고 촬영 관리만 볼 수 있게"
 *   → 소싱 관리(무엇을 살지)와 나눠, 촬영일마다 그날 찍을 코디 · 스타일링 · 시간·장소·모델을 한 곳에.
 *   모델에게는 계정 대신 '촬영 시트 링크'(lib/shootSheet.js — 고른 칸만 담은 스냅숏, 로그인 없이 #sheet=<토큰>).
 *
 * 촬영일 = 코디들의 촬영일(shoot_codis.shootDate) + 직접 만든 촬영(settings shoot_days).
 * settings shoot_days {items:[{id, on, time, place, models:[이름], modelNote, prep:{bring, ask, info}, memo, cuts:[{id,text,done}], videos:[…], sheetToken, sheetAt, sheetClosed, createdAt}]}
 *   modelNote = 모델에게 전할 말의 인사 한 줄(예전 '모델에게 한 줄') · prep = 준비하실 것 / 미리 알려 주세요 / 참고해 주세요(10/27, 한 줄에 하나씩)
 *   코디만 있는 날은 창을 열고 무언가 고칠 때 그 날짜 줄이 생긴다.
 *
 * 10/26 같은 날 여러 촬영 — 세원: "같은 날 다른 모델을 쓸 수도 있어서, 10/28(수)에 황다현·이주현을 촬영하는데 이걸 나눠야 할 것 같아. 이런 날이 많지는 않겠지만."
 *   → 촬영 한 줄 = 날짜 + 모델(들) + 시간 + 시트 링크. 같은 날 여러 줄이면 카드도 여러 개(예전엔 날짜마다 첫 줄만 보여서 둘째 줄이 숨었다).
 *   코디는 shootDate 로 날짜에 붙고, 같은 날 촬영이 둘 이상이면 shoot_codis.shootId 로 어느 촬영인지 고른다(`shootOf`).
 *   shootId 가 없거나 그날 촬영이 아니면 그날 **처음 만든 촬영**(createdAt) — 촬영이 하나뿐인 날은 예전과 똑같다.
 *   촬영 시트 링크도 촬영마다 따로라 모델마다 자기 코디만 본다. 촬영 창 '같은 날 다른 모델 촬영 추가'로 만든다.
 *
 * 10/26 세원: "촬영 관리도 마찬가지로(소싱 관리처럼) 메모" → 촬영 창의 '메모(우리만 봐요)' 칸을 노션식 편집기로(kind 'day'). 예전 글 메모는 그대로 보인다.
 *   (같은 날 만든 '촬영일 · 메모' 탭은 세원 "촬영 관리도 빼, 어차피 안 쓸 것 같아"로 뺐다 — 세원이 말한 메모는 창 안 메모였다. shoot_memo 는 비어 있었음)
 */

const DAYS_KEY = "shoot_days";

// 스튜디오 목록 (11/2 세원: "촬영 관리 → 장소에 스튜디오 선택할 수 있게") — settings shoot_studios {items:[{id, name, address}]}
// 맨 위가 새 촬영의 기본 장소. 고르면 장소 칸에 '이름 (주소)' 글자 그대로 들어간다 — 모델 시트가 괄호 안 주소로 지도 링크를 만든다(SheetPage mapUrl).
// 이미 정한 촬영의 장소는 글자로 남아 있어서, 목록을 고치거나 빼도 안 바뀐다.
const STUDIOS_KEY = "shoot_studios";
const FIRST_STUDIOS = [{ id: "st_ubery", name: "우베리 스튜디오", address: "서울 서대문구 북아현로 100, 2층" }];
const placeOf = (st) => (st.address ? `${st.name} (${st.address})` : st.name);

const wd = (d) => (d ? "일월화수목금토"[new Date(d + "T00:00:00").getDay()] : "");
const dday = (d) => {
  if (!d) return "";
  const n = Math.round((new Date(d + "T00:00:00") - new Date(dayKey() + "T00:00:00")) / 86400000);
  return n === 0 ? "오늘" : n === 1 ? "내일" : n > 0 ? `D-${n}` : `${-n}일 전`;
};
const timeText = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시${m ? ` ${m}분` : ""}`;
};

// ---------------------------------------------------------------- 같은 날 여러 촬영 (10/26)

/** 그날 촬영들 — 처음 만든 순서 */
const sameDay = (rows, on) => (on ? rows.filter((x) => x.on === on).sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || "") || a.id.localeCompare(b.id)) : []);
/** 코디가 어느 촬영인지 — shootId 가 그날 촬영이면 그것, 아니면 그날 처음 만든 촬영(없으면 null) */
const shootOf = (c, rows) => {
  const list = sameDay(rows, c.shootDate);
  return list.find((r) => r.id === c.shootId) || list[0] || null;
};
/** 이 촬영의 코디 — rows 에 이 촬영이 없으면(아직 저장 전인 날) 그날 코디 전부 */
const codisOf = (row, codis, rows) => {
  const dayCodis = codis.filter((c) => row.on && c.shootDate === row.on);
  if (!rows.some((r) => r.id === row.id)) return sameDay(rows, row.on).length ? [] : dayCodis;
  return dayCodis.filter((c) => shootOf(c, rows)?.id === row.id);
};
/** '황다현 · 오후 12시' */
const shootLabel = (r) => [(r.models || []).filter(Boolean).join(", ") || "모델 미정", timeText(r.time)].filter(Boolean).join(" · ");
/** 촬영의 코디 순서(10/27) — codiOrder 에 있는 건 그 순서, 없는 건(새로 붙은 코디) 원래 순서대로 뒤에 */
const inOrder = (codis, order = []) => {
  const at = new Map(order.map((id, i) => [id, i]));
  return codis.map((c, i) => [c, at.has(c.id) ? at.get(c.id) : order.length + i]).sort((a, b) => a[1] - b[1]).map(([c]) => c);
};

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  }
}
export function CopyBtn({ text, children, primary }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }
      }}
      className={
        "flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold " +
        (primary ? "bg-rose-700 text-white hover:bg-rose-800" : "border border-stone-200 bg-white text-stone-700 hover:border-rose-300 hover:text-rose-800")
      }
    >
      {done ? <Check size={12} /> : <Copy size={12} />} {done ? "복사했어요" : children}
    </button>
  );
}

/** shoot_days 읽고 쓰기 (서버 최신을 읽어 한 줄만 바꿔 쓰기 — lib/shoot changeKey) */
function useDays(online) {
  const [items, setItems] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("poclo_" + DAYS_KEY) || "null")?.items || [];
    } catch {
      return [];
    }
  });
  const [msg, setMsg] = useState("");
  // 11/24 열려 있는 동안에도 새로 — 예전엔 처음 한 번만 읽어서, 휴대폰에 열어 둔 화면은 PC 에서 새로 만든 촬영 · 고른 포즈를 몰랐다.
  //   그 상태로 날짜 카드를 누르면 빈 '모델 미정' 촬영 창이 열리고 '촬영 시작'에 고른 포즈 대신 추천이 나왔다(세원 "촬영 시작을 누르면 다른 사진이 나오는 버그").
  useEffect(() => {
    let alive = true;
    const load = () =>
      loadKey(DAYS_KEY, online)
        .then((v) => alive && setItems(v.items || []))
        .catch(() => alive && setMsg("촬영 목록을 불러오지 못했어요. 인터넷을 확인해 주세요."));
    load();
    const off = onSettingsChange((k) => k === DAYS_KEY && load());
    const stop = watchKeys([DAYS_KEY], (k) => k === DAYS_KEY && load());
    return () => {
      alive = false;
      off();
      stop();
    };
  }, [online]);
  const sig = useRef("");
  const change = useCallback(
    async (fn) => {
      try {
        const next = await changeKey(DAYS_KEY, online, fn);
        setItems(next.items || []);
        // 12/30 세원 "촬영 올라오면 자동으로 파트타이머 관리에 근무 만들어줘" — 날짜·시각·모델이 바뀐 저장이면 근무도 맞춘다.
        //   못 맞춰도 촬영 저장은 된 것 — 파트타이머 관리를 열 때 다시 맞춘다.
        const j = daySig(next.items);
        if (j !== sig.current)
          syncWorks(online)
            .then(() => (sig.current = j))
            .catch(() => {});
      } catch (e) {
        setMsg(e.message || "저장하지 못했어요.");
      }
    },
    [online],
  );
  return { items, msg, setMsg, save: (it) => change(upsert(it)), drop: (id) => change(remove(id)) };
}

/** 스튜디오 목록 — 저장한 적 없으면 처음 목록. change(목록 → 새 목록)는 서버 최신 위에서 돈다 */
function useStudios(online) {
  const [items, setItems] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("poclo_" + STUDIOS_KEY) || "null")?.items || [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    let alive = true;
    loadKey(STUDIOS_KEY, online)
      .then((v) => alive && setItems(v.items || []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [online]);
  const change = useCallback(
    async (fn) => {
      const next = await changeKey(STUDIOS_KEY, online, (v) => ({ ...v, items: fn((v.items || []).length ? v.items : FIRST_STUDIOS) }));
      setItems(next.items || []);
    },
    [online],
  );
  return { list: items.length ? items : FIRST_STUDIOS, change };
}

/** 장소 — 스튜디오를 눌러 고르거나 직접 적는다. '+ 스튜디오'에서 더하기 · 이름·주소 고치기 · 맨 위로(기본) · 빼기 */
function StudioPick({ value, onChange, studios }) {
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState("");
  const [addr, setAddr] = useState("");
  const [err, setErr] = useState("");
  const list = studios.list;
  const run = async (fn) => {
    setErr("");
    try {
      await studios.change(fn);
      return true;
    } catch (e) {
      setErr(e.message || "스튜디오 목록을 저장하지 못했어요.");
      return false;
    }
  };
  const add = async () => {
    const n = name.trim();
    if (!n) return;
    if (list.some((st) => st.name === n)) return setErr(`'${n}'은 이미 목록에 있어요.`);
    const st = { id: newId("st"), name: n, address: addr.trim() };
    if (!(await run((l) => [...l, st]))) return;
    onChange(placeOf(st));
    setName("");
    setAddr("");
  };
  const fix = (st, patch) => {
    const next = { ...st, ...patch };
    if (!next.name.trim()) return;
    if (next.name !== st.name && list.some((x) => x.id !== st.id && x.name === next.name)) return setErr(`'${next.name}'은 이미 목록에 있어요.`);
    // 지금 이 촬영이 그 스튜디오면 장소 글자도 같이
    if (value === placeOf(st)) onChange(placeOf(next));
    run((l) => l.map((x) => (x.id === st.id ? next : x)));
  };
  const chip = "flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium";
  const small = "rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-rose-600";
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {list.map((st) => {
          const on = value === placeOf(st);
          return (
            <button key={st.id} type="button" aria-pressed={on} title={st.address || undefined} onClick={() => onChange(placeOf(st))} className={chip + " " + (on ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-700 hover:border-rose-300 hover:text-rose-800")}>
              {on && <Check size={12} />} {st.name}
            </button>
          );
        })}
        <button type="button" aria-expanded={edit} onClick={() => setEdit((v) => !v)} className={chip + " border-dashed border-stone-300 text-stone-500 hover:border-rose-300 hover:text-rose-800"}>
          {edit ? (
            "편집 닫기"
          ) : (
            <>
              <Plus size={12} /> 스튜디오
            </>
          )}
        </button>
      </div>
      <input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder="목록에 없는 곳은 직접 적기 (예: 한강공원)" aria-label="장소" className={FIELD + " mt-2"} />
      {edit && (
        <div className="mt-2 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-2.5">
          <p className="text-[11px] text-stone-500">맨 위 스튜디오가 새 촬영의 기본 장소예요. 주소는 모델 시트에서 지도 링크가 돼요. 이미 정한 촬영 장소는 목록을 고쳐도 안 바뀌어요.</p>
          {list.map((st, i) => (
            <div key={`${st.id}:${st.name}:${st.address}`} className="flex items-center gap-1.5">
              <input defaultValue={st.name} aria-label={`${st.name} 이름`} onBlur={(e) => e.target.value.trim() !== st.name && fix(st, { name: e.target.value.trim() })} onKeyUp={(e) => e.key === "Enter" && e.currentTarget.blur()} className={small + " w-32 shrink-0 font-semibold sm:w-40"} />
              <input defaultValue={st.address} aria-label={`${st.name} 주소`} placeholder="주소 (선택)" onBlur={(e) => e.target.value.trim() !== (st.address || "") && fix(st, { address: e.target.value.trim() })} onKeyUp={(e) => e.key === "Enter" && e.currentTarget.blur()} className={small + " w-0 min-w-0 flex-1"} />
              <button type="button" disabled={i === 0} onClick={() => run((l) => [l[i], ...l.filter((_, k) => k !== i)])} aria-label={`${st.name} 맨 위로(기본)`} title="맨 위로 — 새 촬영의 기본 장소" className="shrink-0 rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-30">
                <ArrowUp size={14} />
              </button>
              <button type="button" disabled={list.length === 1} onClick={() => window.confirm(`'${st.name}'을 목록에서 뺄까요? 이미 정한 촬영 장소는 그대로예요.`) && run((l) => l.filter((x) => x.id !== st.id))} aria-label={`${st.name} 빼기`} className="shrink-0 rounded p-1 text-stone-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-200 pt-2">
            {/* 한글은 엔터 keydown 이 조합 끝내기로 먹혀서 keyup 에서 넣는다 */}
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyUp={(e) => e.key === "Enter" && add()} placeholder="새 스튜디오 이름" aria-label="새 스튜디오 이름" className={small + " w-32 shrink-0 sm:w-40"} />
            <input value={addr} onChange={(e) => setAddr(e.target.value)} onKeyUp={(e) => e.key === "Enter" && add()} placeholder="주소 (선택)" aria-label="새 스튜디오 주소" className={small + " w-0 min-w-0 flex-1"} />
            <button type="button" disabled={!name.trim()} onClick={add} className="shrink-0 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:bg-stone-300">
              더하기
            </button>
          </div>
          {err && <p className="text-xs text-rose-700">{err}</p>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 모델 레퍼런스 고르기 (11/2)
// 세원: "촬영 관리에 모델에게 보낼 가이드를 모델 레퍼런스로 변경해줘. 모델 레퍼런스 고르면 바로 보이게."
// 촬영 줄에 refSetIds:[모음 id] — 고르면 이 창에 바로 모델이 보는 모양으로 펼쳐지고, 촬영 시트를 만들거나 새로 보낼 때 같이 들어간다(buildSheet refs).
// 모음 자체는 촬영 › 모델 레퍼런스에서 만든다(settings model_refs). 예전 '모델에게 보낼 가이드'(guidePhotos·guideLinks)는 있던 촬영에서만 접어서 보인다.

/** model_refs 읽기만 — 화면을 열 때 한 번 */
// 11/17 촬영 관리 › 포즈 — settings shoot_poses (lib/poses '포즈 칸'). 포즈판·모델 시트·포즈 탭이 같이 쓴다
function usePoses(online) {
  const [lib, setLib] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("poclo_" + POSES_KEY) || "null") || { items: [] };
    } catch {
      return { items: [] };
    }
  });
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(
    () =>
      loadKey(POSES_KEY, online)
        .then((x) => (setLib(x || { items: [] }), setLoaded(true)))
        .catch(() => setLoaded(true)),
    [online],
  );
  useEffect(() => {
    load();
    const off = onSettingsChange((k) => k === POSES_KEY && load());
    const stop = watchKeys([POSES_KEY], load, 6000);
    return () => {
      off();
      stop();
    };
  }, [load]);
  const change = useCallback(async (fn) => setLib(await changeKey(POSES_KEY, online, fn)), [online]);
  return { lib, loaded, change };
}

function useRefList(online) {
  const [v, setV] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("poclo_" + REFS_KEY) || "null") || {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    let alive = true;
    loadKey(REFS_KEY, online)
      .then((x) => alive && setV(x))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [online]);
  // 11/16 포즈 판에서 포즈 카드 OK · 빼기 (서버 최신 위에서 — lib/poses setPoseOk)
  const change = useCallback(async (fn) => setV(await changeKey(REFS_KEY, online, fn)), [online]);
  return { items: v.items || [], cloths: clothsOf(v), change };
}

function RefSetBox({ s, set, refs, online, d }) {
  const ids = s.refSetIds || [];
  const picked = ids.map((id) => refs.items.find((x) => x.id === id)).filter(Boolean);
  const toggle = (id) => set({ refSetIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  const [urls, setUrls] = useState({});
  const [big, setBig] = useState(null);
  const [clipBig, setClipBig] = useState(null);
  const wantKey = picked
    .flatMap(refFileKeys)
    .filter((k) => k && !k.startsWith("data:") && !(k in urls))
    .join("|");
  useEffect(() => {
    if (!wantKey) return;
    const ks = wantKey.split("|");
    // 못 받은 건 빈 값으로 남겨 다시 안 묻는다
    signedUrls(ks, online)
      .then((m) => setUrls((u) => ({ ...u, ...Object.fromEntries(ks.map((k) => [k, ""])), ...m })))
      .catch(() => {});
  }, [wantKey, online]);
  const urlOf = (k) => (k.startsWith("data:") ? k : urls[k] || d.urls[k] || "");
  const chip = "flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium";
  return (
    <div className="rounded-xl border border-stone-200 p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-sm font-semibold text-stone-800">
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <FolderHeart size={15} className="text-rose-700" /> 모델 레퍼런스
        </span>
        <span className="text-xs font-normal text-stone-400">고른 모음이 촬영 시트에 같이 가요</span>
      </div>
      {refs.items.length === 0 ? (
        <p className="text-xs text-stone-500">아직 모음이 없어요. 촬영 › 모델 레퍼런스에서 만들면 여기서 골라요.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {refs.items.map((x) => {
            const on = ids.includes(x.id);
            const n = countsOf(x);
            return (
              <button key={x.id} type="button" aria-pressed={on} onClick={() => toggle(x.id)} className={chip + " " + (on ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-700 hover:border-rose-300 hover:text-rose-800")}>
                {on && <Check size={12} />} {x.title || "이름 없는 모음"}
                <span className={"font-normal tabular-nums " + (on ? "text-rose-100" : "text-stone-400")}>
                  사진 {n.photos} · 영상 {n.videos}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {picked.length > 0 && s.sheetToken && !s.sheetClosed && <p className="mt-2 text-xs text-amber-800">이미 만든 링크엔 아래 '내용 새로 보내기'를 눌러야 들어가요.</p>}
      {picked.map((x) => {
        const items = refItems(x, refs.cloths, urlOf);
        return (
          <div key={x.id} className="mt-3 space-y-3 rounded-xl bg-stone-50 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-stone-900">{x.title || "이름 없는 모음"}</div>
                {(x.note || "").trim() && <p className="mt-0.5 text-xs whitespace-pre-line text-stone-500">{x.note.trim()}</p>}
              </div>
              <button type="button" onClick={() => toggle(x.id)} className="shrink-0 text-xs font-medium text-stone-400 hover:text-rose-700">
                빼기
              </button>
            </div>
            {items.length ? (
              <ClothTabs items={items} order={refs.cloths}>
                {(g) => <GuideSections items={g.items} onBig={(u, k) => setBig({ u, k })} onClip={(clips, k) => setClipBig({ clips, k })} />}
              </ClothTabs>
            ) : (
              <p className="text-xs text-stone-500">이 모음엔 아직 담은 사진·영상이 없어요.</p>
            )}
          </div>
        );
      })}
      {big && <BigSlides urls={big.u} start={big.k} onClose={() => setBig(null)} />}
      {clipBig && <ClipBig clips={clipBig.clips} at={clipBig.k} onClose={() => setClipBig(null)} />}
    </div>
  );
}

/** 모델 이름 칩 — 적고 엔터 */
export function Models({ value = [], onChange }) {
  const [typed, setTyped] = useState("");
  const add = () => {
    const v = typed.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setTyped("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((m) => (
        <span key={m} className="flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800">
          {m}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== m))} aria-label={`${m} 빼기`} className="hit relative -my-1 -mr-1.5 p-1 text-rose-400 hover:text-rose-800">
            <X size={14} />
          </button>
        </span>
      ))}
      <input
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), add())}
        onBlur={add}
        placeholder="모델 이름 (엔터)"
        className="w-36 rounded-full border border-dashed border-stone-300 px-3 py-1.5 text-xs outline-none focus:border-rose-400"
      />
    </div>
  );
}

/** 모델 빠른 고르기 + 파트타이머 근무 안내 (12/30) — 파트타이머 관리 사람 이름을 눌러서 넣는다 */
function ModelPick({ day, online, onChange }) {
  const [pt, setPt] = useState(null); // {people, works}
  useEffect(() => {
    let alive = true;
    loadPeople(online)
      .then((v) => alive && setPt(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [online]);
  const value = (day.models || []).filter(Boolean);
  const people = (pt?.people || []).filter((p) => !p.hidden && p.kind === "model");
  const rest = people.filter((p) => !value.some((m) => personOfModel(people, m)?.id === p.id));
  const auto = pt && day.on >= AUTO_FROM;
  return (
    <>
      {rest.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {rest.map((p) => (
            <button key={p.id} type="button" onClick={() => onChange([...value, p.name])} className="flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:border-rose-300 hover:text-rose-800">
              <Plus size={11} /> {p.name}
            </button>
          ))}
        </div>
      )}
      {auto && !value.length && <p className="mt-1.5 text-xs text-amber-800">모델을 고르면 파트타이머 관리에 근무가 저절로 들어가요.</p>}
      {auto &&
        value.map((m) => {
          const p = personOfModel(pt.people, m);
          return p ? (
            <p key={m} className="mt-1 text-xs text-stone-500">
              {p.name} 근무가 파트타이머 관리에 저절로 들어가요 · {hoursText(usualMinutes(pt.works, p))}(지난 근무 기준)
            </p>
          ) : (
            <p key={m} className="mt-1 text-xs text-amber-800">
              {m} 님은 파트타이머에 아직 없어요 — 모델 계약서에 서명하면 근무도 저절로 들어가요.
            </p>
          );
        })}
    </>
  );
}

/**
 * 촬영본 폴더 이름 한 줄 (12/18 세원: "코디 만들 때 옵션까지 고르고, 촬영 관리로 넘어오면 그날 코디에 쫙 들어와 있는 거 파일명 똑같이")
 * = lib/shoot codiFileName('261218_상품(색) + 상품(색)', 입는 순서). 색을 안 고른 상품은 화면에만 '(색?)' — 복사는 codiFileName 그대로.
 * 총괄매니저가 poclo-cafe24/shoot_folders.py 로 같은 규칙(codiFileName·WEAR_ORDER·wearPart)을 옮겨 OneDrive 폴더를 만든다 — 규칙을 바꾸면 알려 줄 것.
 */
function FolderLine({ c, d }) {
  const [done, setDone] = useState(false);
  const its = codiItems(c, d.items);
  if (!its.length) return null;
  const on = String(c.doneOn || c.shootDate || "").replace(/-/g, "").slice(2);
  const parts = its.flatMap((x) => {
    const cs = (c.colors?.[x.id] || []).filter(Boolean);
    return cs.length ? cs.map((col) => ({ id: x.id + col, name: x.name, col })) : [{ id: x.id, name: x.name, col: "" }];
  });
  const file = codiFileName(c, d.items);
  const miss = parts.some((x) => !x.col);
  return (
    <div className="mt-1 flex min-w-0 items-start gap-1.5 px-1 text-[11px]">
      <FolderOpen size={12} className="mt-0.5 shrink-0 text-stone-400" />
      <span className="min-w-0 flex-1 break-all text-stone-600" data-folder-line title={miss ? "색을 안 고른 상품이 있어요 — 촬영 › 코디에서 고치기(연필)로 골라요" : file}>
        {on ? `${on}_` : <span className="text-amber-700">(촬영일?)_</span>}
        {parts.map((x, i) => (
          <span key={x.id}>
            {i > 0 && " + "}
            {x.name}
            {x.col ? `(${x.col})` : <span className="font-semibold text-amber-700">(색?)</span>}
          </span>
        ))}
      </span>
      <button
        type="button"
        onClick={async () => {
          if (await copyText(file)) {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          }
        }}
        aria-label="폴더 이름 복사"
        className={"flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium " + (done ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-stone-200 bg-white text-stone-500 hover:border-rose-300 hover:text-rose-800")}
      >
        {done ? <Check size={11} /> : <Copy size={11} />} {done ? "복사함" : "복사"}
      </button>
    </div>
  );
}

/** 그날 코디 카드 — 누르면 스타일링. 같은 날 촬영이 둘 이상이면(rows) 아래에 '누구 촬영' 고르기 */
function CodiRow({ c, d, onStyle, rows, onMove, look, pose }) {
  const its = codiItems(c, d.items);
  const line = stylingLine(c.styling, d.items);
  // 11/6 찍을 컷 · 영상 칸을 뺐다가 11/7 찍을 영상만 되살림 — 그날 룩북(필수) + 이 코디 것, 끝낸 수 / 전체
  const vt = videoTally(c.styling, look);
  // 10/29 모델 시트에 가는 참고 영상(자른 장면 + 인스타 주소) · 참고 사진 수
  const nVid = (c.styling?.clips?.length || 0) + (c.styling?.refVideos?.length || 0);
  const nPic = new Set([...(c.styling?.refIds || []), ...(c.refIds || [])]).size;
  const tally = [
    vt.all > 0 && `찍을 영상 ${vt.done}/${vt.all}`,
    nVid && `참고 영상 ${nVid}`,
    nPic && `참고 사진 ${nPic}`,
    pose, // 11/16 포즈 판에서 고른 포즈 — '포즈 P1·P3·P7 (추천)'
  ]
    .filter(Boolean)
    .join(" · ");
  const card = (
    <button type="button" onClick={onStyle} className="flex w-full min-w-0 gap-3 rounded-xl border border-stone-200 bg-white p-2.5 text-left hover:border-rose-300">
      <span className="flex shrink-0 gap-1">
        {/* 11/18 폰(640px 아래)은 사진 2장 — 이름 칸이 너무 좁아 글자가 잘렸다 */}
        {its.slice(0, 3).map((x, i) => (
          <Photo key={x.id} url={d.urls[x.photo] || x.photoUrl} className={"aspect-[3/4] w-11 rounded-md" + (i === 2 ? " max-sm:hidden" : "")} />
        ))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm break-words font-semibold text-stone-900">{codiName(c, d.items)}</span>
        {line ? (
          <span className="mt-0.5 block truncate text-xs text-rose-800">{line}</span>
        ) : (
          <span className="mt-0.5 block text-xs text-amber-700">스타일링 정하기 — 헤어 · 신발 · 악세서리</span>
        )}
        {tally && <span className="mt-0.5 block text-[11px] font-medium break-words text-stone-500">{tally}</span>}
        {c.uploadOn && <span className="block text-[11px] text-stone-400">{md(c.uploadOn)} 업로드</span>}
      </span>
    </button>
  );
  if (!(rows?.length > 1))
    return (
      <div className="min-w-0">
        {card}
        <FolderLine c={c} d={d} />
      </div>
    );
  return (
    <div className="min-w-0">
      {card}
      <FolderLine c={c} d={d} />
      <label className="mt-1 flex min-w-0 items-center gap-1.5 px-1 text-[11px] text-stone-500">
        <Users size={12} className="shrink-0 text-stone-400" /> 누구 촬영
        <select
          value={shootOf(c, rows)?.id || ""}
          onChange={(e) => onMove(c, e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-stone-200 bg-white px-1.5 py-1 text-xs text-stone-700 outline-none focus:border-rose-500"
        >
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {shootLabel(r)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

// ---------------------------------------------------------------- 모델에게 보낼 가이드 (10/27)
// 세원: "촬영 창에 '모델에게 보낼 가이드' 칸 — 가이드 사진 여러 장(Ctrl+V·끌어다 놓기·고르기, 저장소가 1GB 넘었으니 긴 변 1600px jpg),
//   레퍼런스 링크 여러 개(이름 + 주소). 촬영 시트에 '영상 가이드'로 코디 위에, 사진은 누르면 크게. '내용 새로 보내기' 하면 같이."
// 10/27 세원: "순서를 코디 → 가이드로" · "레퍼런스가 인스타 릴스·게시물이면 단추 대신 시트 안에서 바로 영상" → SheetPage.GuideCard·IgEmbed
// 촬영 줄에 guidePhotos:[보관 키] · guideLinks:[{id, name, url}]. 세로로 아주 긴 안내 이미지는 폭 1080 까지만 줄인다(putPhoto tallWidth — 글씨가 읽히게).
// 이 기기 저장 모드면 사진은 작은 data URL 로(시험용).

const GUIDE_URLS = new Map(); // 보관 키 → 서명 주소(4시간) · 이 탭에서만
// 사진 보관(guidePhoto)은 lib/modelGuide.js — 모델 기본 가이드(10/29)와 같이 쓴다
const hostOf = (u) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

function GuideBox({ s, set, online }) {
  const photos = useMemo(() => s.guidePhotos || [], [s.guidePhotos]);
  const links = s.guideLinks || [];
  const [urls, setUrls] = useState({});
  const [pending, setPending] = useState([]); // 올리는 중 미리 보기
  const [err, setErr] = useState("");
  const [big, setBig] = useState(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const boxRef = useRef(null);
  const hot = useRef(false);
  const fileRef = useRef(null);
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);

  // 서명 주소 — 없는 것만
  const sig = photos.filter((k) => !k.startsWith("data:") && !GUIDE_URLS.has(k)).join("|");
  useEffect(() => {
    const want = sig ? sig.split("|") : [];
    if (!want.length) return;
    let alive = true;
    photoUrls(want, online)
      .then((m) => {
        for (const k of want) GUIDE_URLS.set(k, m[k] || "");
        if (alive) setUrls((u) => ({ ...u, ...m }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [sig, online]);
  const src = (k) => (k.startsWith("data:") ? k : urls[k] || GUIDE_URLS.get(k) || "");

  const add = async (files) => {
    const imgs = [...files].filter((f) => f.type?.startsWith("image/"));
    if (!imgs.length) return;
    setErr("");
    const previews = imgs.map((f) => URL.createObjectURL(f));
    setPending((p) => [...p, ...previews]);
    for (let i = 0; i < imgs.length; i++) {
      try {
        const k = await guidePhoto(imgs[i], online);
        if (!k.startsWith("data:")) GUIDE_URLS.set(k, previews[i]); // 서명 주소 받기 전에도 바로 보이게
        latest.current = [...latest.current, k];
        set({ guidePhotos: latest.current });
      } catch (e) {
        setErr(e.message || "사진을 넣지 못했어요.");
      }
      setPending((p) => p.filter((u) => u !== previews[i]));
    }
  };

  // Ctrl+V — 이 칸에 마우스를 올렸거나 이 칸을 눌렀을 때만(글 칸 안 붙여넣기는 안 가로챈다)
  useEffect(() => {
    const onPaste = (e) => {
      const inBox = boxRef.current && boxRef.current.contains(document.activeElement);
      if (!hot.current && !inBox) return;
      const t = e.target;
      if (t?.closest?.("input, textarea, [contenteditable=true]")) return;
      const c = clipImages(e.clipboardData);
      if (!c.files.length && !c.urls.length) return;
      e.preventDefault();
      e.stopPropagation();
      filesOf(c).then(add);
    };
    window.addEventListener("paste", onPaste, true);
    return () => window.removeEventListener("paste", onPaste, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const addLink = () => {
    const u = fixUrl(url);
    if (!u) {
      setErr("주소를 다시 확인해 주세요 (예: instagram.com/reel/…).");
      return;
    }
    set({ guideLinks: [...links, { id: newId("gl"), name: name.trim(), url: u }] });
    setName("");
    setUrl("");
    setErr("");
  };

  return (
    <div
      ref={boxRef}
      tabIndex={-1}
      onMouseEnter={() => (hot.current = true)}
      onMouseLeave={() => (hot.current = false)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        filesOf(clipImages(e.dataTransfer)).then(add);
      }}
      className="rounded-xl border border-stone-200 p-3 outline-none focus-within:border-rose-300"
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-sm font-semibold text-stone-800">
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <Film size={15} className="text-rose-700" /> 모델에게 보낼 가이드
        </span>
        <span className="text-xs font-normal text-stone-400">시트 코디 아래 '영상 가이드' · 인스타 링크는 시트 안 영상으로</span>
      </div>
      <p className="mb-2 text-xs text-stone-500">가이드 사진 · 레퍼런스 링크 — 이 칸에 마우스를 올리고 Ctrl+V, 끌어다 놓기, 사진 고르기. 바꾼 뒤엔 시트에서 '내용 새로 보내기'.</p>
      {(photos.length > 0 || pending.length > 0) && (
        <div className="mb-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
          {photos.map((k, i) => (
            <span key={k.slice(0, 80) + i} className="group relative shrink-0">
              <button type="button" onClick={() => setBig(i)} className="block h-28 w-20 overflow-hidden rounded-lg bg-stone-100" aria-label="크게 보기">
                {src(k) && <img src={src(k)} alt="" className="h-full w-full object-cover object-top" />}
              </button>
              <button
                type="button"
                onClick={() => window.confirm("이 가이드 사진을 뺄까요?") && set({ guidePhotos: photos.filter((_, j) => j !== i) })}
                aria-label="사진 빼기"
                className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white opacity-0 group-hover:opacity-100 max-sm:opacity-80"
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {pending.map((u) => (
            <span key={u} className="relative block h-28 w-20 shrink-0 overflow-hidden rounded-lg bg-stone-100">
              <img src={u} alt="" className="h-full w-full object-cover object-top opacity-60" />
              <Loader2 size={16} className="absolute inset-0 m-auto animate-spin text-white drop-shadow" />
            </span>
          ))}
        </div>
      )}
      <button type="button" onClick={() => fileRef.current?.click()} className="mb-2 flex items-center gap-1 rounded-lg border border-dashed border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 hover:border-rose-300 hover:text-rose-800">
        <ImagePlus size={13} /> 가이드 사진 고르기
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          add(e.target.files || []);
          e.target.value = "";
        }}
      />
      {links.length > 0 && (
        <ul className="mb-2 space-y-1">
          {links.map((l) => (
            <li key={l.id} className="flex min-w-0 items-center gap-1.5 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs">
              <Link2 size={12} className="shrink-0 text-stone-400" />
              <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-medium text-stone-800 hover:text-rose-800">
                {l.name || hostOf(l.url)} <span className="font-normal text-stone-400">{l.name ? hostOf(l.url) : ""}</span>
              </a>
              <button type="button" onClick={() => set({ guideLinks: links.filter((x) => x.id !== l.id) })} aria-label="링크 빼기" className="shrink-0 p-0.5 text-stone-400 hover:text-rose-700">
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1.5">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="레퍼런스 이름 (예: 거울셀카 걷기)" className="min-w-0 flex-1 basis-36 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-rose-600" />
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), addLink())}
          placeholder="주소 (instagram.com/reel/…)"
          className="min-w-0 flex-[2] basis-48 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-rose-600"
        />
        <button type="button" onClick={addLink} disabled={!url.trim()} className="flex items-center gap-1 rounded-lg bg-stone-800 px-3 py-1.5 text-xs font-semibold text-white disabled:bg-stone-300">
          <Plus size={12} /> 링크
        </button>
      </div>
      {err && <p className="mt-1.5 text-xs text-rose-700">{err}</p>}
      {big != null && <BigSlides urls={photos.map(src)} start={big} onClose={() => setBig(null)} />}
    </div>
  );
}

/** 시트 코디 이름 한 줄 — 치는 동안은 화면에만, 엔터·칸을 벗어나면 저장 */
function SheetNameRow({ n, auto, value, onSave }) {
  const [v, setV] = useState(value); // 저장된 말이 바뀌면 줄을 새로 그린다(key)
  const save = () => {
    const t = v.trim();
    if (t !== value) onSave(t === auto ? "" : t);
  };
  return (
    <li className="flex items-center gap-2">
      <span className="w-11 shrink-0 font-semibold text-rose-700">코디 {n}</span>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.currentTarget.blur()}
        placeholder={auto || "옷 이름 — 예: 티셔츠 + 카프리팬츠 + 퍼자켓"}
        aria-label={`코디 ${n} 시트 이름`}
        className="min-w-0 flex-1 rounded-md border border-stone-200 px-2 py-1 text-xs text-stone-800 outline-none placeholder:text-stone-500 focus:border-rose-600"
      />
      {value && (
        <button type="button" onClick={() => onSave("")} className="shrink-0 text-[11px] text-stone-500 hover:text-rose-700">
          자동으로
        </button>
      )}
    </li>
  );
}

/** 모델에게 보낼 촬영 시트 링크 */
function SheetLink({ day, set, codis, d, online, refs, poses }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const today = dayKey();
  // 10/29 모델 기본 가이드 — 모든 시트에 같이 간다. 몇 칸인지 보여 주고 여기서도 고친다
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideN, setGuideN] = useState(null);
  useEffect(() => {
    if (guideOpen) return;
    let alive = true;
    loadKey(GUIDE_KEY, online, null)
      .then((v) => alive && setGuideN(filledItems(v ? v.items : DEFAULT_GUIDE.items).map((x) => (x.title || "").trim() || "제목 없는 칸")))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [guideOpen, online]);
  const run = async (what) => {
    setBusy(what);
    setErr("");
    try {
      if (what === "make") {
        const data = await buildSheet(day, codis, d, online, (day.refSetIds || []).map((id) => refs.items.find((x) => x.id === id)).filter(Boolean), refs.cloths, poses.lib);
        const token = await createSheet(online, data);
        set({ sheetToken: token, sheetAt: new Date().toISOString(), sheetClosed: false });
      } else if (what === "refresh") {
        const data = await buildSheet(day, codis, d, online, (day.refSetIds || []).map((id) => refs.items.find((x) => x.id === id)).filter(Boolean), refs.cloths, poses.lib);
        await updateSheet(online, day.sheetToken, { data, closed: false });
        set({ sheetAt: new Date().toISOString(), sheetClosed: false });
      } else if (what === "close") {
        await updateSheet(online, day.sheetToken, { closed: true });
        set({ sheetClosed: true });
      } else if (what === "open") {
        await updateSheet(online, day.sheetToken, { closed: false });
        set({ sheetClosed: false });
      }
    } catch (e) {
      setErr(e instanceof SheetError && e.code === "missing" ? "missing" : e.message || "하지 못했어요.");
    } finally {
      setBusy("");
    }
  };
  const age = day.sheetAt ? Math.round((new Date(today + "T00:00:00") - new Date(dayKey(new Date(day.sheetAt)) + "T00:00:00")) / 86400000) : 0;
  const old = age >= SHEET_DAYS - 1;
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
      <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-stone-800">
        <Link2 size={15} className="text-rose-700" /> 모델에게 보낼 촬영 시트
      </div>
      <p className="mb-2 text-xs text-stone-500">
        모델은 로그인 없이 이 날 <b>시간·장소 · 전할 말 · 찍을 코디(작은 상품 사진 · OK 난 포즈) · 촬영 기본 가이드 · 고른 모델 레퍼런스</b>만 봐요. 코디 사진·참고 사진·참고 영상·상품 이름·가격·거래처는 안 들어가요(코디는 찍을 때 우리가 디렉).
      </p>
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-stone-200">
        <BookOpen size={13} className="shrink-0 text-rose-700" />
        <span className="min-w-0 flex-1 text-stone-600">
          촬영 기본 가이드{guideN ? (guideN.length ? ` ${guideN.length}칸 — ${guideN.join(" · ")}` : " — 비어 있어요") : ""}
        </span>
        <button type="button" onClick={() => setGuideOpen(true)} className="shrink-0 font-semibold text-rose-700 hover:underline">
          고치기
        </button>
      </div>
      {guideOpen && <ModelGuideSheet online={online} onClose={() => setGuideOpen(false)} />}
      {/* 10/29 밤 찍을 코디 미리 보기 — 코디마다 상품 사진을 아주 작게 줄여서(거래처 워터마크 안 읽히게). 이름·가격·거래처는 안 감 */}
      <label className="mb-2 flex cursor-pointer items-start gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs text-stone-600 ring-1 ring-stone-200">
        <input type="checkbox" checked={day.sheetPeek !== false} onChange={(e) => set({ sheetPeek: e.target.checked })} className="mt-0.5 accent-rose-700" />
        <span>
          <b className="font-semibold text-stone-800">찍을 코디 미리 보기</b> 같이 보내기 — 코디마다 상품 사진만 작게(이름·가격·거래처 없이, 확대해도 워터마크 안 읽히게)
        </span>
      </label>
      {/* 11/18 밤 시트의 코디 이름 줄 — 세원: "만약 코디2면 티셔츠 + 카프리팬츠 + 퍼자켓 이렇게 그냥 진행". 옷 말로 자동, 못 읽은 건 여기서 고친다(비우면 자동) */}
      {codis.length > 0 && (
        <div className="mb-2 rounded-lg bg-white px-2.5 py-2 text-xs ring-1 ring-stone-200">
          <div className="mb-1.5 text-stone-600">
            <b className="font-semibold text-stone-800">시트에 보이는 코디 이름</b> — 상의 + 하의 + 아우터 옷 말로 자동(상품명·거래처 X). 고치면 그 말로, 비우면 다시 자동
          </div>
          <ul className="space-y-1">
            {codis.map((c, i) => (
              <SheetNameRow
                key={`${c.id}|${day.sheetNames?.[c.id] || ""}`}
                n={i + 1}
                auto={codiLabel(c, d.items)}
                value={day.sheetNames?.[c.id] || ""}
                onSave={(v) => {
                  const next = { ...(day.sheetNames || {}) };
                  if (v) next[c.id] = v;
                  else delete next[c.id];
                  set({ sheetNames: next });
                }}
              />
            ))}
          </ul>
        </div>
      )}
      {err === "missing" ? (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          촬영 시트 준비가 아직 안 됐어요 — Supabase SQL 을 한 번 실행해 주세요:{" "}
          <a href="https://supabase.com/dashboard/project/prbsdwmlnigpjcfkvivd/sql/new" target="_blank" rel="noreferrer" className="font-semibold underline">
            SQL Editor 열기
          </a>{" "}
          → <b>poclo-ledger/supabase/shoot_sheets.sql</b> 전부 붙여넣고 Run.
        </div>
      ) : err ? (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</p>
      ) : null}
      {!day.sheetToken ? (
        <button
          type="button"
          disabled={!!busy || !day.on}
          onClick={() => run("make")}
          className="mt-1 flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white disabled:bg-stone-300"
        >
          {busy === "make" ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} 모델에게 보낼 링크 만들기
        </button>
      ) : (
        <div className="mt-1 space-y-2">
          <div className={"flex items-center gap-2 rounded-lg border bg-white px-2.5 py-2 " + (day.sheetClosed ? "border-stone-200 opacity-60" : "border-stone-200")}>
            <input readOnly value={sheetLink(day.sheetToken)} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 bg-transparent text-xs text-stone-700 outline-none" />
            {day.sheetClosed ? (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-500">
                <Lock size={11} /> 닫힘
              </span>
            ) : (
              <a href={sheetLink(day.sheetToken)} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-rose-700">
                열어 보기 <ExternalLink size={11} />
              </a>
            )}
          </div>
          {!day.sheetClosed && (
            <div className="flex flex-wrap gap-1.5">
              <CopyBtn text={sheetLink(day.sheetToken)}>링크 복사</CopyBtn>
              <CopyBtn primary text={sheetDm(day.models?.[0], day.sheetToken, day.on, today)}>
                DM 문구 복사
              </CopyBtn>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button type="button" disabled={!!busy} onClick={() => run("refresh")} className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-medium text-stone-700 hover:border-rose-300 disabled:opacity-50">
              {busy === "refresh" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} 내용 새로 보내기
            </button>
            {day.sheetClosed ? (
              <button type="button" disabled={!!busy} onClick={() => run("open")} className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-medium text-stone-700 disabled:opacity-50">
                <Unlock size={12} /> 다시 열기
              </button>
            ) : (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => window.confirm("링크를 닫을까요? 모델이 더 이상 못 열어요.") && run("close")}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium text-stone-500 hover:text-rose-700 disabled:opacity-50"
              >
                <Lock size={12} /> 링크 닫기
              </button>
            )}
            {day.sheetAt && <span className="text-stone-400">마지막으로 보낸 내용 {md(dayKey(new Date(day.sheetAt)))}</span>}
          </div>
          <p className={"text-[11px] " + (old ? "font-semibold text-amber-700" : "text-stone-400")}>
            코디·스타일링을 바꿨으면 '내용 새로 보내기'를 눌러야 모델 화면에 반영돼요. 사진은 보낸 날로부터 {SHEET_DAYS}일 동안 보여요{old ? " — 곧 사진이 안 보여요, 새로 보내 주세요" : ""}.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * 모델에게 전할 말 (10/27) — 세원: "준비하실 것 · 미리 알려 주세요 · 참고해 주세요는 내가 적는 걸로 따로 빼서 코디 바로 위에. 모델에게 한 줄을 내가 말한 걸로 바꾸는 거지."
 * 인사 한 줄(modelNote — 예전 '모델에게 한 줄') + 세 칸(prep {bring, ask, info}, 한 줄에 하나씩 → 시트에서 점 목록). 비어 있으면 지난 촬영 것을 불러올 수 있다(매번 비슷해서).
 */
function ModelPrep({ s, set, rows }) {
  const empty = !hasPrep(s);
  const prev = empty
    ? rows.filter((r) => r.id !== s.id && hasPrep(r)).sort((a, b) => (b.on || "").localeCompare(a.on || "") || (b.createdAt || "").localeCompare(a.createdAt || ""))[0]
    : null;
  const put = (k, v) => set({ prep: { ...(s.prep || {}), [k]: v } });
  return (
    <div className="rounded-xl border border-stone-200 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-semibold text-stone-800">모델에게 전할 말</span>
        <span className="text-xs text-stone-400">촬영 시트 코디 바로 위에 가요 · 한 줄에 하나씩 적으면 점 목록</span>
        {prev && (
          <button type="button" onClick={() => set({ prep: { ...prev.prep } })} className="ml-auto rounded-full border border-dashed border-rose-300 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50">
            지난 촬영({md(prev.on)}{(prev.models || []).filter(Boolean).length ? ` · ${prev.models.filter(Boolean).join(", ")}` : ""}) 내용 불러오기
          </button>
        )}
      </div>
      <label className="block text-xs font-medium text-stone-500">
        인사 한 줄 (선택)
        <input value={s.modelNote || ""} onChange={(e) => set({ modelNote: e.target.value })} placeholder="예: 28일 찍을 코디예요! 궁금한 점은 DM 주세요" className={FIELD + " mt-1"} />
      </label>
      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {PREP_PARTS.map((p) => (
          <label key={p.k} className="block text-xs font-medium text-stone-500">
            {p.title}
            <textarea value={s.prep?.[p.k] || ""} onChange={(e) => put(p.k, e.target.value)} placeholder={p.hint} rows={4} className={FIELD + " mt-1 resize-y leading-relaxed"} />
          </label>
        ))}
      </div>
    </div>
  );
}

/** 촬영 창 — 고치는 대로 저장. rows = 촬영 전체(같은 날 다른 촬영 찾기), onOpen = 다른 촬영 열기, onAddSibling = 같은 날 새 촬영 */
// 바깥 촬영 칸 (11/17) — 장소 · 그날 날씨(소싱 관리와 같은 Open-Meteo 서울) · 바깥용 포즈(이 촬영 포즈 모음 = 아래 포즈 판과 같은 카드)
function OutdoorBox({ s, set, poseList: all }) {
  const w = useWeather([s.on]);
  const o = s.outdoor || {};
  // 11/17 저녁 포즈 칸 폴더 — 야외 폴더 카드만(포즈판 추천도 이 카드에서)
  const poseList = all.filter((k) => k.place === "out");
  return (
    <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
      <label className="block text-xs font-medium text-stone-500">
        바깥 장소
        <input
          value={o.place || ""}
          onChange={(e) => set({ outdoor: { ...o, on: true, place: e.target.value } })}
          placeholder="예: 연남동 경의선숲길 (서울 마포구 연남동 239-49)"
          aria-label="바깥 장소"
          className={FIELD + " mt-1"}
        />
        <span className="mt-1 block text-[11px] font-normal text-stone-400">모델 시트엔 이 장소가 가요 — 주소를 괄호 안에 적으면 지도 링크가 돼요. 비우면 스튜디오 장소({s.place || "없음"})가 가요.</span>
      </label>
      <div className="rounded-lg bg-white px-3">
        <WeatherRow label="그날 날씨" date={s.on} w={s.on ? w[s.on] : undefined} />
      </div>
      <div>
        <div className="mb-1 text-xs font-medium text-stone-500">바깥용 포즈</div>
        {poseList.length ? (
          <>
            <div className="flex flex-wrap gap-1">
              {poseList.map((c) => (
                <span key={c.id} className={"rounded-full border px-2 py-0.5 text-[11px] font-medium " + (c.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-stone-200 bg-white text-stone-700")}>
                  {c.title.startsWith(c.code) ? c.title : `${c.code} ${c.title}`.trim()}
                </span>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-stone-400">포즈 칸 '야외' 폴더 카드예요. 아래 포즈 판이 이 카드로 먼저 추천하고, 코디마다 '+ 포즈'로 더 골라요. 초록 = OK(모델 시트에 감).</p>
          </>
        ) : (
          <p className="text-[11px] text-stone-400">야외 포즈가 아직 없어요 — 위 '포즈' 탭 › 야외 폴더에서 만들어요.</p>
        )}
      </div>
    </div>
  );
}

function DaySheet({ day: start, d, online, rows = [], studios, refs, poses, onSave, onRemove, onClose, onOpen, onAddSibling, canRemove, startRun }) {
  const [s, setS] = useState(start);
  const latest = useRef(s);
  const timer = useRef(null);
  const saved = useRef(JSON.stringify(start));
  const [styling, setStyling] = useState(null);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const j = JSON.stringify(latest.current);
    if (j === saved.current) return;
    saved.current = j;
    onSave(latest.current);
  }, [onSave]);
  useEffect(() => () => flush(), [flush]);
  const set = (v) => {
    const n = { ...latest.current, ...v };
    latest.current = n;
    setS(n);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  };
  // 11/24 다른 기기에서 고친 이 촬영(포즈 고르기 · 찍음 표시 …)을 열린 창에도 — 이 창에 저장 전 고침이 없을 때만(있으면 내 것을 먼저 저장)
  const server = rows.find((r) => r.id === s.id);
  const serverJ = server ? JSON.stringify(server) : "";
  useEffect(() => {
    if (!serverJ || serverJ === saved.current || JSON.stringify(latest.current) !== saved.current) return;
    const v = JSON.parse(serverJ);
    saved.current = serverJ;
    latest.current = v;
    setS(v);
  }, [serverJ]);
  // 이 창에서 고친 것(아직 저장 전)까지 넣은 촬영 목록
  // 11/18 밤 "ERP 렉" — 목록·코디·포즈 계산은 바뀔 때만 다시(예전엔 누를 때마다 코디 전부의 추천·찍는 순서를 처음부터)
  const all = useMemo(() => (rows.some((r) => r.id === s.id) ? rows.map((r) => (r.id === s.id ? s : r)) : rows), [rows, s]);
  // 10/27 세원: "촬영 관리에서 이 촬영 코디 순서를 변경하게" — 손잡이(⋮⋮)로 끌어 옮기면 s.codiOrder, 시트 링크도 이 순서
  const codis = useMemo(() => inOrder(codisOf(s, d.codis, all), s.codiOrder), [s, d.codis, all]);
  const sort = useSort((from, to) => set({ codiOrder: reorder(codis.map((c) => c.id), from, to) }));
  const dayRows = sameDay(all, s.on);
  const siblings = dayRows.filter((r) => r.id !== s.id);
  const others = siblings.length ? d.codis.filter((c) => s.on && c.shootDate === s.on && !codis.includes(c)) : [];
  const [showOthers, setShowOthers] = useState(false);
  const moveCodi = (c, rowId) => d.saveCodis(upsert({ ...c, shootId: rowId }));
  const addSibling = () => {
    // 이 촬영이 아직 저장 전이면(코디만 있던 날) 먼저 저장 — 안 그러면 그날 코디가 전부 새 촬영으로 간다
    if (!rows.some((r) => r.id === s.id)) {
      saved.current = JSON.stringify(latest.current);
      onSave(latest.current);
    } else flush();
    onAddSibling(latest.current);
  };
  const styled = codis.filter((c) => stylingLine(c.styling, d.items)).length;
  const live = styling && d.codis.find((c) => c.id === styling.id);
  // 11/7 그날 룩북 영상(코디 전부 필수) — 스타일링 창 › 참고 영상 › 룩북 영상에서 넣는다
  const lb = useLookbook(online);
  const look = lookOf(lb.all, s.on);
  const nLook = lookItems(look).length;
  // 11/16 포즈 판 — 이 촬영 포즈 카드(lib/poses). 코디 줄 · 스타일링 창에 고른 포즈를 같이 보여 준다
  const poseList = useMemo(() => posePool(null, poses.lib).cards, [poses.lib]);
  const [run, setRun] = useState(!!startRun);
  const [codiPose, setCodiPose] = useState(null); // 이 코디 포즈 창 — 코디 id
  const aiv = poseAiVer(); // 11/24 사진 낱말이 새로 오면 추천도 다시(포즈 판 · 촬영 날 화면과 같게)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shotsBy = useMemo(() => new Map(poseList.length ? codis.map((c) => [c.id, shotsOf(s, c, poseList, d.items)]) : []), [s, codis, poseList, d.items, aiv]);
  const poseLine = (c) => {
    if (!poseList.length) return "";
    const { shots, auto } = shotsBy.get(c.id) || shotsOf(s, c, poseList, d.items);
    if (!shots.length) return "포즈 안 고름";
    const codes = [...new Set(shots.map((x) => (x.own ? "" : x.code)).filter(Boolean))];
    const own = shots.filter((x) => x.own).length;
    const nd = shots.filter((x) => x.done).length;
    // 11/18 폰: 'TOP·1·TOP·2·TOP·3·SELFIE·1…' 이 띄어쓰기 없이 길어 카드 밖으로 나갔다 → 묶음마다 수로 ('TOP 3 · SELFIE 3 · BTM 7')
    const groups = [];
    for (const k of codes) {
      const g = String(k).split("·")[0];
      const o = groups.find((y) => y.g === g);
      if (o) o.n++;
      else groups.push({ g, n: 1, first: k });
    }
    const gText = groups.map((y) => (y.n > 1 ? `${y.g} ${y.n}` : y.first)).join(" · ");
    return `포즈 ${gText}${own ? `${codes.length ? " + " : ""}이 코디만 ${own}` : ""}${auto ? " (추천)" : ""} · ${nd ? `찍음 ${nd}/${shots.length}` : `${shots.length}장`}`;
  };
  // 11/17 밤 촬영 날 화면과 같은 수 — 겹마다 다시 찍는 상의 포즈까지(lib/shootOrder)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const runs = useMemo(() => (poseList.length ? codis.map((c) => runOrder(s, c, poseList, d.items).shots) : []), [s, codis, poseList, d.items, aiv]);
  const totalShots = runs.reduce((n, l) => n + l.length, 0);
  const doneShots = runs.reduce((n, l) => n + l.filter((x) => x.done).length, 0);
  const liveCodiPose = codiPose && codis.find((c) => c.id === codiPose);
  return (
    <div className="backdrop-in fixed inset-0 z-40 flex items-center justify-center bg-stone-900/45 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4">
      <button type="button" aria-label="닫기" onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="sheet relative z-10 flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl sm:max-h-[94vh]">
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-stone-200 px-4 py-3">
          <div className="min-w-0">
            <div className="text-lg font-bold text-stone-900">
              {s.on ? `${md(s.on)}(${wd(s.on)}) 촬영` : "날짜 미정"}
              {siblings.length > 0 && <span className="text-rose-800"> · {(s.models || []).filter(Boolean).join(", ") || "모델 미정"}</span>}{" "}
              {s.on && <span className="ml-1 text-sm font-semibold text-rose-700">{dday(s.on)}</span>}
            </div>
            <p className="text-xs text-stone-400">고치는 대로 저장돼요</p>
          </div>
          <button type="button" onClick={onClose} aria-label="닫기" className="hit relative -m-1 p-1 text-stone-400 hover:text-stone-700">
            <X size={20} />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          {/* 11/16 밤 촬영 날 화면 — 폰에서 코디 하나씩 포즈 사진 크게 보며 찍음 ✓ */}
          {poseList.length > 0 && codis.length > 0 && (
            <button type="button" onClick={() => setRun(true)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-rose-700 px-4 py-3 text-left text-white hover:bg-rose-800">
              <span>
                <span className="block text-sm font-bold">촬영 시작</span>
                <span className="block text-xs text-rose-100">
                  코디 {codis.length}개 · 포즈 사진 {totalShots}장{doneShots ? ` · 찍음 ${doneShots}` : ""} — 폰에서 코디 하나씩, 안쪽 옷부터 입으면서
                </span>
              </span>
              <Play size={20} className="shrink-0" />
            </button>
          )}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="block text-xs font-medium text-stone-500">
              촬영일
              <input type="date" value={s.on || ""} onChange={(e) => set({ on: e.target.value })} className={FIELD + " mt-1"} />
            </label>
            <label className="block text-xs font-medium text-stone-500">
              시작 시각
              <input type="time" value={s.time || ""} onChange={(e) => set({ time: e.target.value })} className={FIELD + " mt-1"} />
            </label>
          </div>
          {/* 11/17 세원: 바깥 촬영 — "고르면 생기고 안 고르면 사라지게". 끄면 숨기기만(바깥 장소 글자는 남아서 다시 켜면 그대로), 스튜디오 장소도 그대로 남는다 */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-stone-500">{s.outdoor?.on ? "장소 · 바깥 촬영" : "장소"}</span>
              <button
                type="button"
                aria-pressed={!!s.outdoor?.on}
                onClick={() => set({ outdoor: { ...(s.outdoor || {}), on: !s.outdoor?.on } })}
                title="고르면 바깥 장소 · 그날 날씨 · 바깥용 포즈 칸이 나와요. 끄면 칸만 숨고 적은 건 남아요."
                className={"flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold " + (s.outdoor?.on ? "border-sky-600 bg-sky-600 text-white" : "border-stone-200 bg-white text-stone-600 hover:border-sky-300 hover:text-sky-800")}
              >
                {s.outdoor?.on ? <Check size={12} /> : <Sun size={12} />} 바깥 촬영
              </button>
            </div>
            {s.outdoor?.on ? <OutdoorBox s={s} set={set} poseList={poseList} /> : <StudioPick value={s.place || ""} onChange={(place) => set({ place })} studios={studios} />}
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-stone-500">모델</div>
            <Models value={s.models || []} onChange={(v) => set({ models: v })} />
            <ModelPick day={s} online={online} onChange={(v) => set({ models: v })} />
          </div>
          {s.on && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-stone-50 px-3 py-2 text-xs">
              {siblings.length > 0 ? (
                <>
                  <span className="font-medium text-stone-500">같은 날 다른 촬영</span>
                  {siblings.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        flush();
                        onOpen(r);
                      }}
                      className="flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 font-medium text-stone-700 hover:border-rose-300 hover:text-rose-800"
                    >
                      <Users size={11} /> {shootLabel(r)}
                    </button>
                  ))}
                </>
              ) : (
                <span className="text-stone-400">같은 날 다른 모델도 찍으면 촬영을 나눠요 — 코디·시트 링크가 모델마다 따로</span>
              )}
              <button type="button" onClick={addSibling} className="flex items-center gap-1 rounded-full border border-dashed border-rose-300 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50">
                <Plus size={11} /> 같은 날 다른 모델 촬영
              </button>
            </div>
          )}
          <ModelPrep s={s} set={set} rows={rows} />
          <RefSetBox s={s} set={set} refs={refs} online={online} d={d} />
          {/* 예전 '모델에게 보낼 가이드' — 담아 둔 촬영에서만(시트에도 그대로 같이 간다) */}
          {((s.guidePhotos || []).length > 0 || (s.guideLinks || []).length > 0) && (
            <details className="rounded-xl border border-stone-200 px-3 py-2">
              <summary className="cursor-pointer text-xs font-semibold text-stone-500 select-none">
                예전 가이드 · 사진 {(s.guidePhotos || []).length} · 링크 {(s.guideLinks || []).length} <span className="font-normal text-stone-400">시트에 같이 가요</span>
              </summary>
              <div className="mt-2">
                <GuideBox s={s} set={set} online={online} />
              </div>
            </details>
          )}

          <div className="rounded-xl border border-stone-200 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-stone-800">
              <Shirt size={15} className="text-rose-700" /> {siblings.length ? "이 촬영 코디" : "그날 코디"}{" "}
              {codis.length > 0 && <span className="font-normal text-stone-400">{codis.length}개 · 스타일링 {styled}/{codis.length}</span>}
              {codis.length > 1 && (
                <span className="ml-auto">
                  <CopyBtn text={codis.map((c) => codiFileName(c, d.items)).join("\n")}>폴더 이름 전부</CopyBtn>
                </span>
              )}
            </div>
            {nLook > 0 && (
              <p className="mb-2 flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
                <Film size={12} className="shrink-0" /> 룩북 영상 {nLook}개 — 이날 코디 전부 필수로 찍어요 (코디를 누르면 찍을 영상 맨 위)
              </p>
            )}
            {codis.length ? (
              <div className="space-y-2">
                {codis.length > 1 && <p className="text-[11px] text-stone-400">왼쪽 ⋮⋮ 를 끌어 찍는 순서를 바꿔요 — 모델 시트도 이 순서예요</p>}
                {codis.map((c, i) => (
                  <div
                    key={c.id}
                    ref={sort.ref(i)}
                    style={sort.styleOf(i)}
                    className={"flex min-w-0 items-start gap-1.5 bg-white " + (sort.dragging === i ? "rounded-xl shadow-lg ring-1 ring-stone-200" : "")}
                  >
                    <div className="flex w-7 shrink-0 flex-col items-center gap-0.5 pt-2">
                      <span className="text-xs font-bold text-rose-700 tabular-nums">{i + 1}</span>
                      {codis.length > 1 && <Grip onPointerDown={(e) => sort.start(e, i)} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <CodiRow c={c} d={d} onStyle={() => setStyling(c)} rows={dayRows} onMove={moveCodi} look={look} pose={poseLine(c)} />
                    </div>
                  </div>
                ))}
              </div>
            ) : siblings.length ? (
              <p className="text-xs text-stone-400">아직 이 촬영 코디가 없어요 — 아래 '같은 날 다른 촬영 코디'에서 '누구 촬영'을 이 촬영으로 바꿔요.</p>
            ) : (
              <p className="text-xs text-stone-400">촬영 › 코디에서 촬영일을 {s.on ? md(s.on) : "이날"}로 정한 코디가 여기 떠요. 누르면 헤어·신발·악세서리를 골라요.</p>
            )}
            {others.length > 0 && (
              <div className="mt-3 border-t border-stone-100 pt-2.5">
                <button type="button" onClick={() => setShowOthers(!showOthers)} className="text-xs font-semibold text-stone-500 hover:text-rose-800">
                  같은 날 다른 촬영 코디 {others.length}개 {showOthers ? "접기" : "보기"}
                </button>
                {showOthers && (
                  <div className="mt-2 grid grid-cols-1 gap-2 opacity-90 sm:grid-cols-2">
                    {others.map((c) => (
                      <CodiRow key={c.id} c={c} d={d} onStyle={() => setStyling(c)} rows={dayRows} onMove={moveCodi} look={look} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 11/16 포즈 판 — 줄 = 이 촬영 코디, 칸 = 포즈 카드(모델 레퍼런스). 옷 종류로 추천을 깔아 두고 세원은 바꾸기만 */}
          <PoseBoard s={s} set={set} codis={codis} d={d} poses={poses} online={online} onRun={() => setRun(true)} onCodi={(c) => setCodiPose(c.id)} dates={rows.map((x) => x.on).filter(Boolean)} />

          {/* 11/18 촬영 날 겹 영상 칸을 누르면 나오는 기본 참고 영상(코디에 참고 영상이 없을 때) */}
          <VideoRefsBox online={online} />

          {/* 10/27 세원: "찍을 컷, 찍을 영상 그걸 이 촬영 코디 안에 각각" → 11/6 "스타일링에 찍을 컷, 찍을 영상 없애도 될 듯"(코디마다 칸도 뺌).
              예전에 촬영 전체로 적어 둔 것만 아래에 남겨 보여 준다(지우면 사라짐). */}
          {((s.cuts || []).length > 0 || (s.videos || []).length > 0) && (
            <div className="space-y-2 rounded-xl bg-stone-50 p-3">
              <p className="text-xs text-stone-500">
                <b className="font-semibold text-stone-700">예전에 촬영 전체로 적은 찍을 컷 · 영상</b> — 이제는 안 쓰는 칸이에요. 필요 없으면 지워도 돼요.
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {(s.cuts || []).length > 0 && <CheckList title="찍을 컷 (촬영 전체)" list={s.cuts} onChange={(v) => set({ cuts: v })} placeholder="+ 컷 엔터" />}
                {(s.videos || []).length > 0 && <CheckList title="찍을 영상 (촬영 전체)" list={s.videos} onChange={(v) => set({ videos: v })} placeholder="+ 영상 엔터" />}
              </div>
            </div>
          )}

          <SheetLink day={s} set={set} codis={codis} d={d} online={online} refs={refs} poses={poses} />

          <div>
            <div className="mb-1 text-xs font-medium text-stone-500">메모 (우리만 봐요)</div>
            <div className="rounded-xl border border-stone-200 bg-white">
              <MemoEditor key={start.id} initial={start.memo || ""} onSave={(t) => set({ memo: t })} online={online} kind="day" compact />
            </div>
          </div>
        </div>
        <footer className="flex shrink-0 items-center justify-between border-t border-stone-200 px-4 py-2.5">
          {canRemove ? (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("이 촬영을 지울까요? (코디는 그대로 남아요)")) {
                  saved.current = JSON.stringify(latest.current);
                  onRemove(s.id);
                  onClose();
                }
              }}
              className="flex items-center gap-1 text-xs text-stone-400 hover:text-rose-600"
            >
              <Trash2 size={13} /> 지우기
            </button>
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className="rounded-xl bg-rose-700 px-5 py-2 text-sm font-semibold text-white">
            닫기
          </button>
        </footer>
      </div>
      {live && <StylingSheet codi={live} d={d} online={online} dayCodis={codis} onClose={() => setStyling(null)} />}
      {run && codis.length > 0 && poseList.length > 0 && (
        <ShootRun s={s} set={set} codis={codis} d={d} cards={poseList} online={online} onClose={() => setRun(false)} onCodi={(c) => setCodiPose(c.id)} />
      )}
      {liveCodiPose && <CodiPoseSheet s={s} set={set} c={liveCodiPose} n={codis.indexOf(liveCodiPose) + 1} d={d} cards={poseList} online={online} onClose={() => setCodiPose(null)} codis={codis} onGo={(x) => setCodiPose(x.id)} lib={poses.lib} />}
    </div>
  );
}

// 촬영일 미정 코디 (10/25 세원: "신상 관리에서 코디 짜면 촬영 관리에서 바로 업뎃되게") — 신상 관리 코디는 촬영일이 '(선택)'이라
// 비워 두면 촬영 관리에 안 나왔다. 촬영 전·촬영일 없는 코디를 맨 위에 모으고, 여기서 촬영일을 정하면 그날 카드로 들어간다.
function UndatedCodis({ codis, d, onStyle }) {
  const [busy, setBusy] = useState("");
  if (!codis.length) return null;
  const setDate = async (c, on) => {
    if (!on) return;
    setBusy(c.id);
    try {
      await d.saveCodis(upsert({ ...c, shootDate: on }));
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5">
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-sm font-bold text-amber-900">촬영일 미정 코디 {codis.length}</h3>
        <span className="text-xs text-amber-800/80">신상 관리에서 짠 코디가 바로 여기로 와요 · 촬영일을 정하면 그날 카드로 옮겨져요</span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {codis.map((c) => {
          const its = codiItems(c, d.items);
          const line = stylingLine(c.styling, d.items);
          return (
            <div key={c.id} className="flex gap-2.5 rounded-xl border border-stone-200 bg-white p-2.5">
              <button type="button" onClick={() => onStyle(c)} className="flex shrink-0 gap-1" title="스타일링 고르기">
                {its.slice(0, 3).map((x) => (
                  <Photo key={x.id} url={d.urls[x.photo] || x.photoUrl} className="aspect-[3/4] w-12 rounded-md" />
                ))}
              </button>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <button type="button" onClick={() => onStyle(c)} className="line-clamp-2 text-left text-[13px] leading-snug font-semibold text-stone-900 hover:text-rose-800">
                  {codiName(c, d.items)}
                </button>
                <span className={"truncate text-[11px] " + (line ? "text-emerald-700" : "text-stone-400")}>{line ? `스타일링 · ${line}` : "스타일링 아직"}</span>
                <label className="mt-auto flex items-center gap-1.5 text-[11px] text-stone-500">
                  촬영일
                  <input
                    type="date"
                    disabled={busy === c.id}
                    onChange={(e) => setDate(c, e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-rose-600"
                  />
                  {busy === c.id && <Loader2 size={12} className="animate-spin" />}
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function ShootDays({ d, online }) {
  const days = useDays(online);
  const studios = useStudios(online);
  const refs = useRefList(online);
  const poses = usePoses(online);
  usePoseAi(online); // 11/18 진짜 추천 — 포즈 카드 사진 낱말(사무실 PC 가 적어 둠). 바뀌면 다시 그린다
  // 11/17 위 탭 — 촬영 · 포즈 (세원: "촬영 관리 안에 소싱관리처럼 '포즈' 버튼") — 기기마다 기억
  const [tab, setTabRaw] = useState(() => {
    try {
      const v = localStorage.getItem("poclo_shoot_days_view");
      return v === "poses" || v === "refs" ? v : "days";
    } catch {
      return "days";
    }
  });
  const setTab = (t) => {
    setTabRaw(t);
    try {
      localStorage.setItem("poclo_shoot_days_view", t);
    } catch {
      /* 시크릿 창 */
    }
  };
  const [open, setOpen] = useState(null); // 날짜 또는 기록 id
  const [styling, setStyling] = useState(null); // 촬영일 미정 코디 id
  const [guide, setGuide] = useState(false); // 모델 기본 가이드 고치기 창
  const [runFirst, setRunFirst] = useState(false); // 목록 카드 '촬영 시작' → 촬영 창을 촬영 날 화면부터
  const today = dayKey();
  const undated = useMemo(() => d.codis.filter((c) => !c.shootDate && !c.done), [d.codis]);
  const liveStyling = styling && d.codis.find((c) => c.id === styling);
  // 촬영일 = 직접 만든 촬영(같은 날 여러 개면 카드도 여러 개 — 10/26) + 촬영이 아직 없는 코디 촬영일
  const list = useMemo(() => {
    const rows = days.items.filter((x) => x.on).map((rec) => ({ on: rec.on, rec, codis: codisOf(rec, d.codis, days.items), n: sameDay(days.items, rec.on).length }));
    const had = new Set(rows.map((r) => r.on));
    for (const on of new Set(d.codis.map((c) => c.shootDate).filter(Boolean))) if (!had.has(on)) rows.push({ on, rec: null, codis: d.codis.filter((c) => c.shootDate === on), n: 1 });
    const byTime = (a, b) => (a.rec?.time || "99").localeCompare(b.rec?.time || "99") || (a.rec?.createdAt || "").localeCompare(b.rec?.createdAt || "");
    const noDate = days.items.filter((x) => !x.on).map((rec) => ({ on: "", rec, codis: [], n: 1 }));
    const up = [...noDate, ...rows.filter((r) => r.on >= today).sort((a, b) => a.on.localeCompare(b.on) || byTime(a, b))];
    const past = rows.filter((r) => r.on < today).sort((a, b) => b.on.localeCompare(a.on) || byTime(a, b));
    return { up, past };
  }, [days.items, d.codis, today]);
  // 새 촬영 장소 = 스튜디오 목록 맨 위
  const home = placeOf(studios.list[0]);
  const blank = (on) => ({ id: newId("sd"), on, time: "12:00", place: home, models: [], modelNote: "", memo: "", cuts: [], videos: [], createdAt: new Date().toISOString() });
  // 11/24 날짜 카드에서 연 빈 창(그날 촬영 기록을 아직 못 읽었을 때) — 그날 기록이 들어오면 그 기록으로 바꿔 연다(빈 창에서 고친 게 없을 때만 — 고치면 저장돼서 목록에 있다)
  const [draftId, setDraftId] = useState(null);
  const openDay = open && (days.items.find((x) => x.id === open.id) || (open.id === draftId && days.items.find((x) => x.on && x.on === open.on)) || open);
  // 같은 날 다른 모델 촬영 — 시간은 비워 두고 장소는 그대로
  const addSibling = (from) => {
    const x = { ...blank(from.on), time: "", place: from.place || home, ...(from.outdoor ? { outdoor: from.outdoor } : {}) };
    days.save(x);
    setOpen(x);
  };

  const card = (r) => {
    const rec = r.rec || {};
    const styled = r.codis.filter((c) => stylingLine(c.styling, d.items)).length;
    const who = (rec.models || []).filter(Boolean).join(", ");
    // 같은 날 같은 모델 촬영이 또 있으면(잘못 두 번 만든 것일 수 있음) 알려 준다
    const dup = r.rec && r.n > 1 && who && days.items.some((x) => x.id !== rec.id && x.on === r.on && (x.models || []).filter(Boolean).join(", ") === who);
    // 11/16 밤 촬영 날 화면 바로 열기 — 오늘·다가오는 촬영에 코디와 포즈 카드가 있으면
    const canRun = r.on >= today && r.codis.length > 0 && posePool(rec.on ? rec : { on: r.on }, poses.lib).cards.length > 0;
    const openIt = () => {
      const rec = r.rec || days.items.find((x) => x.on && x.on === r.on);
      if (rec) return setOpen(rec);
      const b = blank(r.on);
      setDraftId(b.id);
      setOpen(b);
    };
    return (
      <div
        key={rec.id || r.on}
        role="button"
        tabIndex={0}
        onClick={openIt}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), openIt())}
        className="cursor-pointer rounded-2xl border border-stone-200 bg-white p-4 text-left transition hover:border-rose-300 hover:shadow-sm"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 text-lg font-bold text-stone-900 tabular-nums">
            {r.on ? `${md(r.on)}(${wd(r.on)}) 촬영` : "날짜 미정"}
            {r.n > 1 && <span className="block truncate text-sm font-semibold text-rose-800">{who || "모델 미정"} · 같은 날 {r.n}팀</span>}
          </span>
          {r.on && <span className={"shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold " + (r.on === today ? "bg-rose-700 text-white" : r.on > today ? "bg-rose-50 text-rose-800" : "bg-stone-100 text-stone-500")}>{dday(r.on)}</span>}
        </div>
        <div className="mt-1.5 space-y-0.5 text-xs text-stone-600">
          {rec.time && (
            <div className="flex items-center gap-1">
              <Clock size={12} className="text-stone-400" /> {timeText(rec.time)}
            </div>
          )}
          {(dayPlace(rec) || rec.outdoor?.on) && (
            <div className="flex items-center gap-1 truncate">
              <MapPin size={12} className="shrink-0 text-stone-400" /> {rec.outdoor?.on && <span className="shrink-0 rounded-full bg-sky-50 px-1.5 text-[10px] font-semibold text-sky-700">바깥</span>}
              <span className="truncate">{rec.outdoor?.on ? rec.outdoor.place || "바깥 장소 미정" : rec.place}</span>
            </div>
          )}
          {(rec.models || []).length > 0 && (
            <div className="flex items-center gap-1">
              <Users size={12} className="text-stone-400" /> {rec.models.join(", ")}
            </div>
          )}
          {rec.id && rec.on >= AUTO_FROM && !(rec.models || []).length && (
            <div className="flex items-center gap-1 font-medium text-amber-800">
              <Users size={12} /> 모델을 고르면 근무가 저절로 들어가요
            </div>
          )}
        </div>
        <div className="mt-2.5 flex gap-1 overflow-hidden">
          {inOrder(r.codis, rec.codiOrder).slice(0, 4).flatMap((c) => codiItems(c, d.items).slice(0, 1)).map((x) => (
            <Photo key={x.id} url={d.urls[x.photo] || x.photoUrl} className="aspect-[3/4] w-10 shrink-0 rounded-md" />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
          <span>코디 {r.codis.length}</span>
          {r.codis.length > 0 && <span className={styled < r.codis.length ? "text-amber-700" : "text-emerald-700"}>스타일링 {styled}/{r.codis.length}</span>}
          {rec.sheetToken && <span className={"flex items-center gap-0.5 " + (rec.sheetClosed ? "text-stone-400" : "text-rose-700")}>{rec.sheetClosed ? <Lock size={11} /> : <Link2 size={11} />} 시트 {rec.sheetClosed ? "닫힘" : "보냄"}</span>}
        </div>
        {dup && <div className="mt-1.5 text-[11px] text-amber-700">같은 날 {who} 촬영이 또 있어요 — 잘못 두 번 만든 거면 하나는 지워 주세요</div>}
        {canRun && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setRunFirst(true);
              openIt();
            }}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-700 py-2 text-sm font-semibold text-white hover:bg-rose-800"
          >
            <Play size={14} /> 촬영 시작
          </button>
        )}
      </div>
    );
  };

  return (
    <div>
      {/* 11/18 폰: 설명이 단추 옆 좁은 칸에 끼던 것 → 폰은 설명 아래로 단추 */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-stone-900">촬영 관리</h2>
          <p className="mt-0.5 text-sm text-stone-500">촬영일마다 그날 코디 · 스타일링(헤어·신발·악세서리) · 시간·장소·모델. 모델에게는 로그인 없이 보는 촬영 시트 링크로 보내요.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
          {/* 10/29 모든 촬영 시트에 같이 가는 '촬영 기본 가이드'(동선 · 찍을 영상 · 포즈 …) */}
          <button type="button" onClick={() => setGuide(true)} className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-medium text-stone-700 hover:border-rose-300 hover:text-rose-800">
            <BookOpen size={16} /> 모델 기본 가이드
          </button>
          {tab === "days" && (
            <button
              type="button"
              onClick={() => {
                const t = new Date();
                t.setDate(t.getDate() + 1);
                const x = blank(dayKey(t));
                days.save(x);
                setOpen(x);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2.5 text-sm font-semibold text-white"
            >
              <Plus size={16} /> 새 촬영
            </button>
          )}
        </div>
      </div>
      {/* 11/17 위 탭 — 소싱 관리('소싱 회차 · 쇼만마 코디 노트')와 같은 모양 */}
      <div className="mb-4 flex gap-1 rounded-xl bg-stone-100 p-1 text-sm">
        {[
          ["days", "촬영", <CalendarDays key="i" size={15} />],
          ["poses", "포즈", <Footprints key="i" size={15} />],
          ["refs", "모델 레퍼런스", <FolderHeart key="i" size={15} />],
        ].map(([k, label, icon]) => (
          <button
            key={k}
            type="button"
            aria-pressed={tab === k}
            onClick={() => setTab(k)}
            className={"flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 font-medium whitespace-nowrap sm:px-3 " + (tab === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}
          >
            {icon} {label}
            {k === "poses" && (poses.lib.items || []).length > 0 && <span className={tab === k ? "text-rose-700" : "text-stone-400"}>{(poses.lib.items || []).length}</span>}
          </button>
        ))}
      </div>
      {tab === "refs" ? (
        <ModelRefsPage d={d} online={online} embedded />
      ) : tab === "poses" ? (
        <PosesTab poses={poses} d={d} online={online} />
      ) : (
      <>
      {days.msg && (
        <p className="mb-3 flex items-center justify-between rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {days.msg}
          <button type="button" onClick={() => days.setMsg("")} aria-label="닫기">
            <X size={14} />
          </button>
        </p>
      )}
      <UndatedCodis codis={undated} d={d} onStyle={(c) => setStyling(c.id)} />
      {!list.up.length && !list.past.length ? (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center text-sm text-stone-400">
          <CalendarDays size={20} className="mx-auto mb-2 text-stone-300" />
          촬영 › 코디에서 촬영일을 정하거나 '새 촬영'을 누르면 여기에 촬영일이 생겨요.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.up.map(card)}</div>
          {list.past.length > 0 && (
            <>
              <div className="mt-5 mb-2 text-xs font-semibold text-stone-400">지난 촬영</div>
              <div className="grid grid-cols-1 gap-3 opacity-80 sm:grid-cols-2 lg:grid-cols-3">{list.past.map(card)}</div>
            </>
          )}
        </>
      )}
      </>
      )}
      {open && openDay && (
        <DaySheet
          key={openDay.id}
          day={openDay}
          d={d}
          online={online}
          rows={days.items}
          studios={studios}
          refs={refs}
          poses={poses}
          onOpen={(r) => setOpen(r)}
          onAddSibling={addSibling}
          canRemove={days.items.some((x) => x.id === openDay.id)}
          startRun={runFirst}
          onSave={days.save}
          onRemove={days.drop}
          onClose={() => {
            setOpen(null);
            setRunFirst(false);
          }}
        />
      )}
      {liveStyling && <StylingSheet codi={liveStyling} d={d} online={online} onClose={() => setStyling(null)} />}
      {guide && <ModelGuideSheet online={online} onClose={() => setGuide(false)} />}
    </div>
  );
}

