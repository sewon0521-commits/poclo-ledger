import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus, X, Loader2, ImagePlus, Trash2, Pencil, Check, CalendarDays, FolderInput, Store, Crop, Search, Copy, Palette, Columns2 } from "lucide-react";
import { DEFAULT_TAGS, FIELD, md, loadKey, loadLatest, changeKey, onSettingsChange, watchKeys, upsert, remove, putPhoto, photoUrls, shopsOf, hasCut, cutLabel, subsOf, CUT_SEP, NONAME, codiAuto, codiName, codiFileName, codiItems, codiOpts, autoOpt, codiNoOpt } from "../lib/shoot";
import { onReturn } from "../lib/poll";
import { CutFilter, CutPicker, CutEditor } from "./CutBits";
import { newId } from "../lib/id";
import { Sheet, SheetHead, Chips, Photo, Viewer } from "./ShootBits";
import Pipeline, { ItemCard } from "./ShootItems";
import { normalize, moveTo, DEFAULT_MSGS, shootsOf, withShoots, stageName, sourcedOf } from "../lib/sinsang";
import { dayKey, dayTitle } from "../lib/journal";
import { FolderBar, CategoryEditor, FolderPicker } from "./FolderBits";
import ShootPlan from "./ShootPlan";
import ShootDays from "./ShootDays";
import ModelRefsPage from "./ModelRefsPage";
import DropBoard from "./DropBoard";
import CodiGoods, { GoodsBar } from "./CodiGoods";
import { hasGoods } from "../lib/styling";
import { clipImages, filesOf } from "../lib/pasteImages";
import { queueChange, withPending, usePending, useStuck, saveMark, hasPending } from "../lib/saveQueue";
import { noteUnsaved, clearUnsaved, adoptUnsaved, beatUnsaved, leftovers, applyDiff } from "../lib/unsaved";
import { folderIdOf, withChildren, pathName, ordered } from "../lib/reelFolders";
import { ReelKitCtx } from "../lib/refClips";

/**
 * 촬영 갈래 (2026-09-30) — lib/shoot.js 머리말 참고.
 *   촬영 목록: 상품 블록(신상마켓 링크 · 사진 · 이름 · 거래처 · 위치 · 가격 · 상태 · 촬영일) → 코디(상품 + 참고 사진) → 촬영 날 폰으로 넘겨 보기
 *   촬영 레퍼런스: 옷 종류 × 컷 종류 꼬리표로 모으고 칩 두 줄로 골라 본다 (폰에서 2열)
 * 폰에서 보기 쉬운 게 먼저 — 큰 사진, 누르면 전체 화면 넘겨 보기.
 */


// ---------------------------------------------------------------- 공통 조각

// 촬영 세 화면(신상 관리·촬영 레퍼런스·소싱 관리)을 오갈 때마다 처음부터 다시 받지 않게 (10/15 세원: "촬영 목록 3개 전부 렉 걸려, 무한로딩") —
// 예전엔 화면을 바꿀 때마다 상품 목록 전체(약 640KB)를 다시 받고 다 받을 때까지 '불러오는 중'이었다.
// 이제 받은 것을 이 탭에 들고 있다가(없으면 이 기기 사본) 바로 보여 주고, 60초가 지났을 때만 뒤에서 새로 읽는다.
// 그 사이 상대가 고친 건 방송·4초 확인(onSettingsChange·watchKeys)이 그 키만 받아 온다. 사진 주소도 들고 있는다.
const MEM = { at: 0, d: null, urls: {}, inflight: null };
// 이 기기 사본은 마지막으로 서버에서 읽은 지 30분 안일 때만 먼저 보여 준다 (10/27 세원: "새로고침하면 예전에 진행했던 게 갑자기 떠" —
// 며칠 묵은 사본이 먼저 보였다가 서버 것으로 바뀌었다). 그보다 오래되면 서버에서 받을 때까지 '불러오는 중'.
const LOADED_AT = "poclo_shoot_loaded_at";
const COPY_FRESH = 30 * 60 * 1000;
const cachedKey = (k, fb) => {
  try {
    return JSON.parse(localStorage.getItem("poclo_" + k) || "null") || fb;
  } catch {
    return fb;
  }
};
function firstData() {
  if (MEM.d) return MEM.d;
  let at = 0;
  try {
    at = Number(localStorage.getItem(LOADED_AT)) || 0;
  } catch {
    /* 없으면 오래된 것으로 */
  }
  if (Date.now() - at > COPY_FRESH) return null;
  const it = cachedKey("shoot_items", null);
  if (!it) return null;
  return {
    items: it.items || [],
    codis: cachedKey("shoot_codis", {}).items || [],
    refs: cachedKey("shoot_refs", {}).items || [],
    tags: { ...DEFAULT_TAGS, ...cachedKey("shoot_tags", {}) },
    msgs: { ...DEFAULT_MSGS, ...cachedKey("shoot_msg", {}) },
    refusals: cachedKey("sample_refusals", {}).items || [],
    folders: cachedKey("shoot_folders", {}).items || [],
  };
}

const TAB_BUS = "poclo-shoot-tab"; // 같은 탭 칸끼리 저장 알리기 (10/29 창 나누기)

function useData(online) {
  const [boot] = useState(firstData);
  const [me] = useState(() => newId("p"));
  const [items, setItems] = useState(boot?.items || []);
  const [codis, setCodis] = useState(boot?.codis || []);
  const [refs, setRefs] = useState(boot?.refs || []);
  const [tags, setTags] = useState(boot?.tags || DEFAULT_TAGS);
  const [msgs, setMsgs] = useState(boot?.msgs || DEFAULT_MSGS);
  const [refusals, setRefusals] = useState(boot?.refusals || []);
  const [folders, setFolders] = useState(boot?.folders || []);
  const [urls, setUrls] = useState(MEM.urls);
  const [msg, setMsg] = useState("");
  const [loaded, setLoaded] = useState(!!boot);
  // 들고 있는 것도 늘 최신으로
  useEffect(() => {
    if (loaded) MEM.d = { items, codis, refs, tags, msgs, refusals, folders };
  }, [loaded, items, codis, refs, tags, msgs, refusals, folders]);
  useEffect(() => {
    MEM.urls = urls;
  }, [urls]);

  const load = useCallback(async () => {
    if (MEM.d && Date.now() - MEM.at < 60000) {
      setLoaded(true);
      return;
    }
    // 읽는 동안 내가 저장한 키는 그 답을 버린다(누르기 전 값이라 되돌린다 — lib/saveQueue '저장 표시')
    // 11/18 밤 "ERP 렉" — 촬영 화면을 옮겨 다니면(촬영 → 촬영 관리) 다 읽기 전에 칸이 새로 떠서 상품 목록(약 1.3MB)을 두 번 받았다 → 읽는 중이면 그 읽기를 같이 쓴다
    if (!MEM.inflight || MEM.inflight.online !== online)
      MEM.inflight = {
        online,
        m0: Object.fromEntries(["shoot_items", "shoot_codis", "shoot_refs", "sample_refusals"].map((k) => [k, saveMark(k)])),
        // 목록 넷은 loadLatest — 방송·4초 확인이 부른 읽기와 합친다(1.6MB 를 두 번 받지 않게), 늦게 온 예전 답은 older (12/8)
        p: Promise.all([
          loadLatest("shoot_items", online),
          loadLatest("shoot_codis", online),
          loadLatest("shoot_refs", online),
          loadKey("shoot_tags", online, DEFAULT_TAGS),
          loadKey("shoot_folders", online),
          loadKey("shoot_msg", online, DEFAULT_MSGS),
          loadLatest("sample_refusals", online),
        ]),
      };
    const job = MEM.inflight;
    const m0 = job.m0;
    const fresh = (k, x) => saveMark(k) === m0[k] && !x.older && !x.skip;
    try {
      const [a, b, c, t, f, m, r] = await job.p.finally(() => {
        if (MEM.inflight === job) MEM.inflight = null;
      });
      // 서버 값 위에 아직 저장 중인 변경을 얹는다 (lib/saveQueue — 저장 중에 새로 읽어도 예전 상태가 안 뜨게)
      if (fresh("sample_refusals", r)) setRefusals(withPending("sample_refusals", r.value).items || []);
      setMsgs({ ...DEFAULT_MSGS, ...m });
      let fs = f.items || [];
      if (!fs.length) {
        // 처음 — 옷 종류를 상위 목록으로 깔아 둔다(세원이 고치고 지운다)
        fs = DEFAULT_TAGS.clothes.map((name) => ({ id: newId("f"), name, parent: null }));
        await changeKey("shoot_folders", online, (v) => ((v.items || []).length ? v : { items: fs }));
      }
      setFolders(fs);
      if (fresh("shoot_items", a)) setItems(withPending("shoot_items", a.value).items || []);
      if (fresh("shoot_codis", b)) setCodis(withPending("shoot_codis", b.value).items || []);
      if (fresh("shoot_refs", c)) setRefs(withPending("shoot_refs", c.value).items || []);
      setTags({ ...DEFAULT_TAGS, ...t });
      MEM.at = Date.now();
      try {
        localStorage.setItem(LOADED_AT, String(MEM.at));
      } catch {
        /* 기억 못 해도 된다 */
      }
    } catch {
      setMsg("촬영 목록을 불러오지 못했어요. 인터넷을 확인해 주세요.");
    } finally {
      setLoaded(true);
    }
  }, [online]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    load();
    return onReturn(load, 60000); // 촬영 자료 전체(2MB↑)라 1분에 한 번 — 그 사이 바뀐 건 아래 watchKeys 가 4초 안에 (12/23)
  }, [load]);

  // 둘이 같이 쓰기 (10/14 세원: "지원이랑 샘플 포장하는데 포장 완료나 거래처 반납을 한 명이 누르면 다른 쪽이 바로 보이게")
  // 상대가 저장하면 방송으로 바로, 방송을 놓쳐도 4초 안에 — 바뀐 키만 다시 읽는다 (lib/shoot '둘이 같이 쓰기')
  useEffect(() => {
    if (!online) return;
    const sets = { shoot_items: setItems, shoot_codis: setCodis, shoot_refs: setRefs, sample_refusals: setRefusals };
    // 11/25 세원 "소싱관리 → 촬영 레퍼런스도 바로바로 지원이랑 동기화" — 촬영 레퍼런스 목록(폴더)·컷 종류·쇼핑몰 이름·카톡 글 틀도 듣는다.
    // 이 셋은 통째로 쓰는 값이라 받은 그대로 넣는다(목록이 비어 온 건 처음 깔기 전이라 안 덮음)
    const whole = {
      shoot_tags: [DEFAULT_TAGS, (v) => setTags({ ...DEFAULT_TAGS, ...v })],
      shoot_folders: [{ items: [] }, (v) => (v?.items || []).length && setFolders(v.items)],
      shoot_msg: [DEFAULT_MSGS, (v) => setMsgs({ ...DEFAULT_MSGS, ...v })],
    };
    // 12/8: 같은 키 읽기는 하나로 합치고(loadLatest), 늦게 온 예전 답은 버린다 — '반납 완료로 옮긴 게 되돌아오던 것'
    const again = (key, at) => {
      if (whole[key]) {
        loadLatest(key, online, whole[key][0], at)
          .then((r) => !r.skip && !r.older && whole[key][1](r.value))
          .catch(() => {});
        return;
      }
      if (!sets[key]) return;
      const m0 = saveMark(key);
      loadLatest(key, online, { items: [] }, at)
        .then((r) => !r.skip && !r.older && saveMark(key) === m0 && sets[key](withPending(key, r.value).items || []))
        .catch(() => {});
    };
    const off = onSettingsChange(again);
    const stop = watchKeys([...Object.keys(sets), ...Object.keys(whole)], again);
    return () => {
      off();
      stop();
    };
  }, [online]);

  // 같은 탭의 다른 칸 (10/29 창 나누기 — 왼쪽 신상 관리 · 오른쪽 코디). 각 칸이 데이터를 따로 들고 있고, 방송은 내 탭 저장을 안 알려 준다 →
  // 저장할 때 바꾸는 함수(누른 즉시)와 저장된 값(끝나면)을 탭 안에 알리고, 다른 칸이 받아 맞춘다(서버를 다시 안 읽는다).
  useEffect(() => {
    const lists = { shoot_items: setItems, shoot_codis: setCodis, shoot_refs: setRefs, sample_refusals: setRefusals };
    const hear = (e) => {
      const x = e.detail;
      if (!x || x.from === me) return;
      if (lists[x.key]) {
        if (x.fn)
          lists[x.key]((cur) => {
            try {
              return x.fn({ items: cur }).items || cur;
            } catch {
              return cur;
            }
          });
        else if (x.items) lists[x.key](x.items);
      } else if (x.key === "shoot_tags") setTags({ ...DEFAULT_TAGS, ...x.value });
      else if (x.key === "shoot_msg") setMsgs({ ...DEFAULT_MSGS, ...x.value });
      else if (x.key === "shoot_folders") setFolders(x.value?.items || []);
    };
    window.addEventListener(TAB_BUS, hear);
    return () => window.removeEventListener(TAB_BUS, hear);
  }, [me]);
  const tell = (key, detail) => window.dispatchEvent(new CustomEvent(TAB_BUS, { detail: { key, from: me, ...detail } }));

  // 사진 주소 — 없는 것만 한 번에
  const keys = useMemo(
    () => [...new Set([...items.map((x) => x.photo), ...refs.map((x) => x.photo)].filter(Boolean))],
    [items, refs],
  );
  useEffect(() => {
    // 못 받은 사진은 빈 값으로 남겨 다시 안 묻는다 (10/21 — 예전엔 없는 파일이 하나라도 있으면 화면이 바뀔 때마다 끝없이 다시 물어 멈추거나 느려졌다)
    const want = keys.filter((k) => !(k in urls)).slice(0, 300);
    if (!want.length) return;
    let alive = true;
    photoUrls(want, online)
      .then((m) => alive && setUrls((u) => ({ ...u, ...Object.fromEntries(want.map((k) => [k, ""])), ...m })))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [keys, urls, online]);

  // 누르면 내 화면은 바로 바뀌고(서버를 기다리지 않는다), 저장이 끝나면 서버 최신(상대가 그새 고친 것 포함)으로 맞춘다
  // 10/27: 서버 저장은 키마다 줄을 세워 모아서 한 번에(lib/saveQueue), 맞출 때도 아직 저장 중인 변경을 얹는다 — 예전 상태가 잠깐 뜨던 것
  const save = (key, set) => async (fn) => {
    set((cur) => {
      try {
        const next = fn({ items: cur }).items || cur;
        if (online && next !== cur) noteUnsaved(key, cur, next); // 저장이 끝날 때까지 바뀐 칸을 이 기기에 (12/23, lib/unsaved)
        return next;
      } catch {
        return cur;
      }
    });
    tell(key, { fn });
    try {
      const next = await queueChange(key, online, fn, undefined, { keep: true });
      if (!hasPending(key)) clearUnsaved(key);
      const items = withPending(key, next).items || [];
      set(items);
      tell(key, { items });
    } catch (e) {
      setMsg(e.message || "저장하지 못했어요.");
      loadKey(key, online)
        .then((v) => {
          const items = withPending(key, v).items || [];
          set(items);
          tell(key, { items }); // 다른 칸도 누르기 전으로
        })
        .catch(() => {});
    }
  };
  const saveTags = async (fn) => {
    try {
      const next = await changeKey("shoot_tags", online, fn, DEFAULT_TAGS);
      setTags({ ...DEFAULT_TAGS, ...next });
      tell("shoot_tags", { value: next });
    } catch (e) {
      setMsg(e.message || "저장하지 못했어요.");
    }
  };

  return {
    items,
    codis,
    refs,
    tags,
    urls,
    msg,
    setMsg,
    loaded,
    saveItems: save("shoot_items", setItems),
    saveCodis: save("shoot_codis", setCodis),
    saveRefs: save("shoot_refs", setRefs),
    saveTags,
    // 샘플 거절 기록 (lib/sinsang.js)
    refusals,
    saveRefusals: save("sample_refusals", setRefusals),
    msgs,
    // 샘플 요청 글 틀 {first, again}
    saveMsgs: async (next) => {
      try {
        const v = await changeKey("shoot_msg", online, () => next, DEFAULT_MSGS);
        setMsgs({ ...DEFAULT_MSGS, ...v });
        tell("shoot_msg", { value: v });
      } catch (e) {
        setMsg(e.message || "저장하지 못했어요.");
      }
    },
    folders,
    // 카테고리 편집이 op(list) 로 부른다 (릴스와 같은 부품)
    saveFolders: async (op) => {
      try {
        const next = await changeKey("shoot_folders", online, (v) => ({ ...v, items: op(v.items || []) }));
        setFolders(next.items || []);
        tell("shoot_folders", { value: next });
      } catch (e) {
        setMsg(e.message || "목록을 저장하지 못했어요.");
      }
    },
  };
}

// ---------------------------------------------------------------- 촬영 레퍼런스

/** 폴더 고르기 칸 — 상위 › 하위 › 세부를 들여쓰기로 */
function FolderSelect({ folders, value, onChange }) {
  return (
    <select value={value || ""} onChange={(e) => onChange(e.target.value || null)} className={FIELD}>
      <option value="">미분류</option>
      {ordered(folders).map((f) => (
        <option key={f.id} value={f.id}>
          {f.depth ? `${"　".repeat(f.depth)}└ ${f.name}` : f.name}
        </option>
      ))}
    </select>
  );
}

/** 예전(9/30 첫 판) 사진은 옷 종류 꼬리표만 있다 — 같은 이름의 상위 폴더로 보이게 */
const withFolder = (r) => (r.folderId || r.folder ? r : { ...r, folder: (r.clothes || [])[0] || "" });

/** 같은 사진인가 (같은 캡처를 두 번 붙여넣은 것) — 크기가 같을 때만 바이트를 맞대 본다 */
async function sameImage(a, b) {
  if (a.size !== b.size || a.type !== b.type) return false;
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  const u = new Uint8Array(x);
  const v = new Uint8Array(y);
  for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return false;
  return true;
}

const LAST_SHOP = "poclo_ref_last_shop"; // 넣기 창에서 마지막에 고른 쇼핑몰 — 같은 쇼핑몰을 이어서 캡처하니까

/** 쇼핑몰 줄 — 누르면 그 쇼핑몰 사진만 (10/6 세원: "같은 경쟁사 쇼핑몰 사진들이 많이 겹칠 텐데, 클릭하면 각 쇼핑몰을 모으게") */
function ShopRow({ shops, counts, none, total, value, onChange }) {
  const chip = (key, label, n) => (
    <button
      key={key || "all"}
      type="button"
      onClick={() => onChange(value === key ? "" : key)}
      className={
        "flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium " +
        (value === key ? "border-rose-700 bg-rose-700 text-white" : n ? "border-stone-200 bg-white text-stone-600 hover:border-stone-300" : "border-stone-100 bg-white text-stone-300")
      }
    >
      {label}
      <span className={value === key ? "text-rose-200" : "text-stone-400"}>{n}</span>
    </button>
  );
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
      <span className="mr-1 flex w-14 shrink-0 items-center gap-1 text-xs text-stone-400">
        <Store size={12} /> 쇼핑몰
      </span>
      {shops.length ? (
        <>
          {chip("", "전체", total)}
          {shops.map((s) => chip(s, s, counts[s] || 0))}
          {none > 0 && chip("__none", "쇼핑몰 없음", none)}
        </>
      ) : (
        <span className="text-xs text-stone-400">사진을 넣을 때 쇼핑몰을 고르거나, 사진을 골라 아래 '쇼핑몰 지정'을 누르면 여기서 쇼핑몰별로 모아 봐요.</span>
      )}
    </div>
  );
}

function RefUpload({ tags, shops = [], folders, online, initialFiles, initialFolder, initialShop, onDone, onAddTag, onClose }) {
  const [files, setFiles] = useState(initialFiles || []);
  const [flash, setFlash] = useState("");
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);
  // 창이 열려 있는 동안 붙여넣기·끌어다 놓기를 계속하면 여기에 쌓인다 (10/6 세원: "하나씩 캡처·복사하면서 연속으로 붙여넣기 — 지금은 하나 붙이면 저장하고 또 해야 돼")
  const addFiles = async (list) => {
    const fresh = [];
    let dup = 0;
    for (const f of list.filter((x) => x.type.startsWith("image/"))) {
      let same = false;
      for (const g of [...filesRef.current, ...fresh]) if (await sameImage(f, g)) same = true;
      if (same) dup += 1;
      else fresh.push(f);
    }
    if (fresh.length) setFiles((p) => [...p, ...fresh]);
    setFlash(dup && !fresh.length ? "같은 사진이라 또 넣지 않았어요" : `${filesRef.current.length + fresh.length}장째 붙였어요${dup ? ` · 같은 사진 ${dup}장은 뺐어요` : ""}`);
  };
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(""), 2500);
    return () => clearTimeout(t);
  }, [flash]);
  useEffect(() => {
    const onPaste = (e) => {
      const clip = clipImages(e.clipboardData);
      // 메모·장소 칸에 글을 붙일 때는 그대로 — 사진 파일이 왔을 때만 가로챈다
      const inField = e.target.closest?.("input, textarea");
      if (inField ? !clip.files.length : !clip.files.length && !clip.urls.length) return;
      e.preventDefault();
      filesOf(clip).then(addFiles);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const [folderId, setFolderId] = useState(initialFolder || null);
  const [shop, setShop] = useState(() => {
    if (initialShop) return initialShop;
    try {
      const last = localStorage.getItem(LAST_SHOP) || "";
      return shops.includes(last) ? last : "";
    } catch {
      return "";
    }
  });
  const [cuts, setCuts] = useState([]);
  const [place, setPlace] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState("");
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const go = async () => {
    const made = [];
    for (const [i, f] of files.entries()) {
      setBusy(`올리는 중 ${i + 1}/${files.length}`);
      const photo = await putPhoto(f, online);
      made.push({ id: newId("r"), photo, folderId, cuts, place, shop, memo, createdAt: new Date().toISOString() });
    }
    try {
      localStorage.setItem(LAST_SHOP, shop);
    } catch {
      /* 기억 못 해도 된다 */
    }
    await onDone(made);
    setBusy("");
  };

  return (
    <Sheet onClose={onClose}>
      <SheetHead title="레퍼런스 사진 넣기" onClose={onClose} />
      <div
        className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          // 바깥 화면의 끌어다 놓기(새 창 열기)로 번지지 않게 여기서 끝낸다 — 다른 창 사진(주소)도 받는다
          const clip = clipImages(e.dataTransfer);
          e.preventDefault();
          e.stopPropagation();
          if (clip.files.length || clip.urls.length) filesOf(clip).then(addFiles);
        }}
      >
        <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-stone-300 py-5 text-center text-sm text-stone-500 hover:border-rose-300">
          <ImagePlus size={22} />
          {files.length ? (
            <>
              <span className="font-semibold text-stone-800">{files.length}장 모였어요</span>
              <span className="text-xs">캡처하고 계속 Ctrl+V 하면 여기에 쌓여요 · 더 고르거나 끌어다 놓기도 돼요</span>
            </>
          ) : (
            "사진 고르기 · 끌어다 놓기 · Ctrl+V (여러 장, 캡처도 돼요)"
          )}
          <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => addFiles(Array.from(e.target.files || []))} />
        </label>
        {flash && <p className="-mt-2 text-center text-xs font-medium text-emerald-700">{flash}</p>}
        {previews.length > 0 && (
          <div className="grid grid-cols-4 gap-1.5">
            {previews.map((u, i) => (
              <div key={u} className="relative aspect-[3/4] overflow-hidden rounded-lg bg-stone-100">
                <img src={u} alt="" className="h-full w-full object-cover" />
                <button type="button" onClick={() => setFiles((p) => p.filter((_, k) => k !== i))} aria-label="빼기" className="absolute top-1 right-1 rounded-full bg-black/60 p-0.5 text-white">
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-stone-500">어느 목록에 넣을까요?</span>
          <FolderSelect folders={folders} value={folderId} onChange={setFolderId} />
        </label>
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-stone-500">어느 쇼핑몰 사진이에요? (선택 — 마지막에 고른 쇼핑몰이 미리 골라져 있어요)</div>
          <Chips
            list={shops}
            value={shop}
            onChange={setShop}
            addLabel="+ 쇼핑몰"
            addPrompt="쇼핑몰 이름 — 예: 페트리코어"
            onAdd={(t) => {
              onAddTag("shops", t);
              setShop(t);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-stone-500">컷 종류 (선택 · 여러 개 가능)</div>
          <CutPicker
            tags={tags}
            value={cuts}
            onChange={setCuts}
            onAdd={(t) => {
              onAddTag("cuts", t);
              setCuts((c) => [...c, t]);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-stone-500">장소 (선택)</div>
          <Chips list={tags.places} value={place} onChange={setPlace} onAdd={(t) => onAddTag("places", t)} />
        </div>
        <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="메모 (선택) — 예: 다리 꼬는 포즈, 가방 한쪽 어깨" className={FIELD} />
        <p className="text-[11px] text-stone-400">고른 목록·꼬리표는 이번에 넣는 사진 전부에 붙어요. 나중에 사진마다 옮기거나 고칠 수 있어요. 다 모은 뒤 아래 단추를 한 번만 누르면 돼요.</p>
      </div>
      <footer className="shrink-0 border-t border-stone-200 p-3">
        <button type="button" disabled={!files.length || !!busy} onClick={go} className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-700 py-3 font-semibold text-white disabled:bg-stone-300">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
          {busy || `${files.length || ""}장 넣기`}
        </button>
      </footer>
    </Sheet>
  );
}

function RefEdit({ refItem, tags, shops = [], folders, url, onSave, onRemove, onClose, onAddTag }) {
  const [r, setR] = useState({ ...refItem, folderId: folderIdOf(refItem, folders) });
  return (
    <Sheet onClose={onClose}>
      <SheetHead title="레퍼런스 고치기" onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <Photo url={url} className="mx-auto aspect-[3/4] w-40 rounded-xl" />
        <div className="text-xs font-semibold text-stone-500">목록</div>
        <FolderSelect folders={folders} value={r.folderId} onChange={(v) => setR({ ...r, folderId: v, folder: "" })} />
        <div className="text-xs font-semibold text-stone-500">쇼핑몰</div>
        <Chips
          list={shops}
          value={r.shop || ""}
          onChange={(v) => setR({ ...r, shop: v })}
          addLabel="+ 쇼핑몰"
          addPrompt="쇼핑몰 이름 — 예: 페트리코어"
          onAdd={(t) => {
            onAddTag("shops", t);
            setR({ ...r, shop: t });
          }}
        />
        <div className="text-xs font-semibold text-stone-500">컷 종류</div>
        <CutPicker
          tags={tags}
          value={r.cuts || []}
          onChange={(v) => setR({ ...r, cuts: v })}
          onAdd={(t) => {
            onAddTag("cuts", t);
            setR({ ...r, cuts: [...(r.cuts || []), t] });
          }}
        />
        <div className="text-xs font-semibold text-stone-500">장소</div>
        <Chips list={tags.places} value={r.place} onChange={(v) => setR({ ...r, place: v })} onAdd={(t) => onAddTag("places", t)} />
        <input value={r.memo || ""} onChange={(e) => setR({ ...r, memo: e.target.value })} placeholder="메모" className={FIELD} />
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-stone-200 p-3">
        <button type="button" onClick={() => window.confirm("이 사진을 지울까요?") && onRemove(r.id)} className="flex items-center gap-1 text-xs text-stone-400 hover:text-rose-600">
          <Trash2 size={13} /> 지우기
        </button>
        <button type="button" onClick={() => onSave(r)} className="rounded-xl bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white">
          저장
        </button>
      </footer>
    </Sheet>
  );
}

/**
 * 촬영 레퍼런스 — 목록(폴더)은 릴스 기획처럼 세원이 만든다 (9/30 세원: "콘텐츠처럼 목록을 만들고 편집,
 * 사진을 묶어서든 개별로든 드래그 앤 드롭으로 넣으면 그때 목록 선택"). 화면 어디에 끌어다 놔도 넣기 창이 열린다.
 * 컷 종류는 폴더와 따로 칩으로 — '하의 폴더 안에서 앉은 컷만'.
 */
/**
 * 여러 장 고르기 (10/3 세원: "체크박스 만들어서 한 번에 옮길 수 있게. 마우스 꾹 누르고 드래그, 쉬프트 누르고 한 번에, 컨트롤 누르고 각각")
 * 윈도우 탐색기처럼 — 빈 곳·사진 위 어디서든 눌러 끌면 네모 안 사진이 잡힌다(Ctrl 누른 채면 더하기).
 * 클릭: Ctrl = 하나씩 넣고 빼기 · Shift = 마지막에 누른 것부터 여기까지 · 고른 게 있으면 그냥 눌러도 넣고 빼기(없으면 크게 보기).
 * 폰: 사진을 꾹 누르면 고르기 시작. Esc = 해제, Ctrl+A = 보이는 것 전부.
 */
function useMarquee(gridRef, ids, picked, setPicked) {
  const [box, setBox] = useState(null); // {x, y, w, h} 화면 기준
  const drag = useRef(null);
  const moved = useRef(false);

  const onPointerDown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if (e.target.closest("button, a, input, select, label")) return;
    moved.current = false;
    drag.current = { x: e.clientX, y: e.clientY + window.scrollY, add: e.ctrlKey || e.metaKey, base: new Set(picked) };
    const move = (ev) => {
      const g = drag.current;
      if (!g) return;
      const y = ev.clientY + window.scrollY;
      if (!moved.current && Math.hypot(ev.clientX - g.x, y - g.y) < 6) return;
      moved.current = true;
      ev.preventDefault();
      // 화면 끝에 닿으면 저절로 내려간다
      if (ev.clientY > window.innerHeight - 40) window.scrollBy(0, 18);
      else if (ev.clientY < 40) window.scrollBy(0, -18);
      const r = { x: Math.min(g.x, ev.clientX), y: Math.min(g.y, y), w: Math.abs(ev.clientX - g.x), h: Math.abs(y - g.y) };
      setBox({ ...r, y: r.y - window.scrollY });
      const hit = new Set(g.add ? g.base : []);
      for (const el of gridRef.current?.querySelectorAll("[data-ref]") || []) {
        const c = el.getBoundingClientRect();
        const top = c.top + window.scrollY;
        if (c.left < r.x + r.w && c.right > r.x && top < r.y + r.h && top + c.height > r.y) hit.add(el.dataset.ref);
      }
      setPicked(hit);
    };
    const up = () => {
      drag.current = null;
      setBox(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // 끌고 난 뒤 손을 떼면 click 이 한 번 더 온다 — 그건 무시
  const wasDrag = () => {
    const m = moved.current;
    moved.current = false;
    return m;
  };
  return { box, onPointerDown, wasDrag, ids };
}

function RefsView({ d, online }) {
  const [sel, setSel] = useState("all");
  const [cut, setCut] = useState("");
  const [shop, setShop] = useState(""); // "" 전체 · "__none" 쇼핑몰 없음 · 쇼핑몰 이름
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(null); // {files, folder}
  const [edit, setEdit] = useState(null);
  const [view, setView] = useState(null);
  const [editCats, setEditCats] = useState(false);
  const [editCuts, setEditCuts] = useState(false); // 컷 종류 편집 (10/7)
  const [dropping, setDropping] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState("");
  const anchor = useRef(null);
  const grid = useRef(null);
  const press = useRef(null);

  const folders = d.folders;
  const refs = useMemo(() => d.refs.map(withFolder), [d.refs]);
  const shops = useMemo(() => shopsOf(d.tags, d.refs), [d.tags, d.refs]);
  // 쇼핑몰 빼고 거른 것 — 쇼핑몰 줄의 숫자는 지금 보는 목록·컷 안에서 센다
  const base = useMemo(() => {
    const ids = sel === "all" || sel === "none" ? null : new Set(withChildren(sel, folders));
    const n = q.trim().toLowerCase();
    return refs.filter((r) => {
      const f = folderIdOf(r, folders);
      if (sel === "none" && f) return false;
      if (ids && !ids.has(f)) return false;
      if (!hasCut(r, cut)) return false;
      return !n || `${r.memo || ""} ${(r.cuts || []).join(" ")} ${r.place || ""} ${r.shop || ""}`.toLowerCase().includes(n);
    });
  }, [refs, folders, sel, cut, q]);
  const shopCount = useMemo(() => {
    const m = {};
    for (const r of base) if (r.shop) m[r.shop] = (m[r.shop] || 0) + 1;
    return m;
  }, [base]);
  const shown = useMemo(() => (shop ? base.filter((r) => (shop === "__none" ? !r.shop : r.shop === shop)) : base), [base, shop]);
  const ids = useMemo(() => shown.map((r) => r.id), [shown]);
  const mq = useMarquee(grid, ids, picked, setPicked);
  // 목록을 바꾸면 안 보이게 된 것은 고른 데서 뺀다
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    setPicked((p) => (p.size ? new Set([...p].filter((id) => ids.includes(id))) : p));
  }, [ids]);
  // 고른 게 있을 때 빈 곳(배경)을 누르면 풀린다 (10/8 세원: "드래그로 한 번에 잡고 배경 누르면 체크 풀리게")
  // 사진·단추·아래 막대·떠 있는 창을 누른 건 빼고, 눌러 끈 것(네모 잡기)도 뺀다
  useEffect(() => {
    if (!picked.size) return;
    let at = null;
    const down = (e) => {
      at = null;
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target.closest?.("[data-ref], button, a, input, select, textarea, label, [role=button], [data-keep], .sheet, .backdrop-in")) return;
      at = { x: e.clientX, y: e.clientY };
    };
    const up = (e) => {
      const a = at;
      at = null;
      if (a && Math.hypot(e.clientX - a.x, e.clientY - a.y) < 6) setPicked(new Set());
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
    };
  }, [picked.size]);
  useEffect(() => {
    const key = (e) => {
      if (e.target.closest?.("input, textarea, select")) return;
      if (e.key === "Escape" && picked.size) setPicked(new Set());
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyA" && ids.length) {
        e.preventDefault();
        setPicked(new Set(ids));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [picked, ids]);

  const toggle = (id) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pickRange = (to, add) => {
    const a = ids.indexOf(anchor.current ?? to);
    const b = ids.indexOf(to);
    const [lo, hi] = a < 0 ? [b, b] : [Math.min(a, b), Math.max(a, b)];
    setPicked((p) => new Set([...(add ? p : []), ...ids.slice(lo, hi + 1)]));
  };
  const clickCard = (e, r, i) => {
    if (mq.wasDrag()) return;
    if (e.shiftKey) pickRange(r.id, e.ctrlKey || e.metaKey);
    else if (e.ctrlKey || e.metaKey || picked.size) {
      toggle(r.id);
      anchor.current = r.id;
    } else setView(i);
    if (!e.shiftKey) anchor.current = r.id;
  };
  // 폰 — 꾹 누르면 고르기 시작
  const touchStart = (e, r) => {
    if (e.pointerType === "mouse") return;
    clearTimeout(press.current?.t);
    press.current = {
      x: e.clientX,
      y: e.clientY,
      t: setTimeout(() => {
        press.current = { done: true };
        toggle(r.id);
        anchor.current = r.id;
        navigator.vibrate?.(15);
      }, 450),
    };
  };
  const touchMove = (e) => {
    const p = press.current;
    if (p?.t && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) clearTimeout(p.t);
  };
  const touchEnd = () => clearTimeout(press.current?.t);

  const moveAll = async (folderId) => {
    const n = picked.size;
    setBusy("옮기는 중…");
    try {
      await d.saveRefs((v) => ({ ...v, items: (v.items || []).map((x) => (picked.has(x.id) ? { ...x, folderId, folder: "" } : x)) }));
      setPicked(new Set());
      setBusy(`${n}장을 '${folderId ? pathName(folderId, folders) : "미분류"}'(으)로 옮겼어요`);
      setTimeout(() => setBusy(""), 3000);
    } catch {
      setBusy("");
    }
  };
  // 고른 사진에 쇼핑몰 달기 · 빼기
  const shopAll = async (v) => {
    let name = v === "__none" ? "" : v;
    if (v === "__new") {
      const t = window.prompt("쇼핑몰 이름 — 예: 페트리코어");
      if (!t?.trim()) return;
      name = t.trim();
      addTag("shops", name);
    }
    const n = picked.size;
    setBusy("쇼핑몰 다는 중…");
    try {
      await d.saveRefs((x) => ({ ...x, items: (x.items || []).map((r) => (picked.has(r.id) ? { ...r, shop: name } : r)) }));
      setPicked(new Set());
      setBusy(name ? `${n}장에 '${name}'을(를) 달았어요` : `${n}장에서 쇼핑몰을 뺐어요`);
      setTimeout(() => setBusy(""), 3000);
    } catch {
      setBusy("");
    }
  };
  // 고른 사진의 컷을 한 번에 정하기 (10/8 세원: "사진들 선택해서 컷 종류도 한 번에") — 고른 컷 하나로 바꾼다, '컷 빼기'는 비우기
  const cutAll = async (v) => {
    let cut = v === "__none" ? "" : v;
    if (v === "__new") {
      const t = window.prompt("새 컷 이름 — 예: 뒤돌아보기");
      if (!t?.trim()) return;
      cut = t.trim();
      if (!(d.tags.cuts || []).includes(cut)) addTag("cuts", cut);
    }
    const n = picked.size;
    setBusy("컷 정하는 중…");
    try {
      await d.saveRefs((x) => ({ ...x, items: (x.items || []).map((r) => (picked.has(r.id) ? { ...r, cuts: cut ? [cut] : [] } : r)) }));
      setPicked(new Set());
      setBusy(cut ? `${n}장을 '${cutLabel(cut)}' 컷으로 정했어요` : `${n}장에서 컷을 뺐어요`);
      setTimeout(() => setBusy(""), 3000);
    } catch {
      setBusy("");
    }
  };
  const removeAll = async () => {
    if (!window.confirm(`고른 사진 ${picked.size}장을 지울까요?`)) return;
    await d.saveRefs((v) => ({ ...v, items: (v.items || []).filter((x) => !picked.has(x.id)) }));
    setPicked(new Set());
  };

  const addTag = (group, t) => d.saveTags((v) => ({ ...DEFAULT_TAGS, ...v, [group]: [...new Set([...(v[group] || DEFAULT_TAGS[group]), t])] }));
  const here = sel !== "all" && sel !== "none" ? sel : null;
  // 복사한 사진을 Ctrl+V 하면 바로 넣기 창 (10/4 세원: "레퍼런스에서 가져온 사진 복사 붙여넣기하면 넣어지게")
  useEffect(() => {
    const onPaste = (e) => {
      if (adding || e.target.closest?.("input, textarea")) return;
      const clip = clipImages(e.clipboardData);
      if (!clip.files.length && !clip.urls.length) return;
      e.preventDefault();
      filesOf(clip).then((files) => files.length && setAdding({ files, folder: here }));
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [adding, here]);

  return (
    <div
      className="relative min-h-[70vh]"
      onDragOver={(e) => {
        const t = [...e.dataTransfer.types];
        if (!t.includes("Files") && !t.includes("text/uri-list") && !t.includes("text/html")) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={(e) => {
        // 다른 창의 사진을 바로 끌어 와도(주소로 온다) 들어가게
        const clip = clipImages(e.dataTransfer);
        setDropping(false);
        if (!clip.files.length && !clip.urls.length) return;
        e.preventDefault();
        filesOf(clip).then((files) => files.length && setAdding({ files, folder: here }));
      }}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-stone-900">촬영 레퍼런스</h2>
          <p className="mt-0.5 text-sm text-stone-500">착용샷 참고 사진을 목록별로 모아요. 사진을 복사해서 Ctrl+V 하거나 화면에 끌어다 놓으면 바로 넣을 수 있어요.</p>
          <p className="mt-0.5 hidden text-xs text-stone-400 sm:block">여러 장 고르기: 왼쪽 위 네모 · 빈 곳에서 눌러 끌어 네모로 잡기 · Ctrl(하나씩)·Shift(한 번에) 클릭 — 고른 뒤 빈 곳을 누르면 풀려요</p>
        </div>
        <button type="button" onClick={() => setAdding({ files: [], folder: here })} className="flex shrink-0 items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2.5 text-sm font-semibold text-white">
          <ImagePlus size={16} /> 사진 넣기
        </button>
      </div>

      <FolderBar items={refs} folders={folders} sel={sel} onSel={setSel} onEdit={() => setEditCats(true)} q={q} setQ={setQ} searchPlaceholder="메모·컷·쇼핑몰 검색">
        <div className="mt-2 border-t border-stone-100 pt-2">
          <CutFilter tags={d.tags} value={cut} onChange={setCut} onEdit={() => setEditCuts(true)} />
        </div>
        <div className="mt-2 border-t border-stone-100 pt-2">
          <ShopRow shops={shops} counts={shopCount} none={base.filter((r) => !r.shop).length} total={base.length} value={shop} onChange={setShop} />
        </div>
      </FolderBar>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center text-sm text-stone-400">
          {d.refs.length ? (shop ? "이 목록·쇼핑몰에 맞는 사진이 없어요." : "이 목록에 사진이 아직 없어요.") : "사진을 여기로 끌어다 놓거나 '사진 넣기'로 참고 사진을 모아 보세요. 인스타 캡처도 돼요."}
        </p>
      ) : (
        <div ref={grid} onPointerDown={mq.onPointerDown} className="grid select-none grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((r, i) => (
            <div
              key={r.id}
              data-ref={r.id}
              onPointerDown={(e) => touchStart(e, r)}
              onPointerMove={touchMove}
              onPointerUp={touchEnd}
              onPointerCancel={touchEnd}
              onContextMenu={(e) => picked.size && e.preventDefault()}
              onClickCapture={(e) => {
                // 고르는 중이거나 Ctrl·Shift 를 누르면 사진을 크게 보지 않고 고르기
                if (e.target.closest("button, a")) return;
                if (press.current?.done) {
                  press.current = null;
                  e.stopPropagation();
                  return;
                }
                e.stopPropagation();
                clickCard(e, r, i);
              }}
              className={"group relative rounded-xl transition-shadow " + (picked.has(r.id) ? "ring-[3px] ring-rose-600 ring-offset-1" : "")}
            >
              <Photo url={d.urls[r.photo]} className={"aspect-[3/4] w-full rounded-xl [&_img]:pointer-events-none " + (picked.has(r.id) ? "opacity-85" : "")} />
              <button
                type="button"
                aria-label={picked.has(r.id) ? "고른 것에서 빼기" : "고르기"}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.shiftKey) pickRange(r.id, true);
                  else toggle(r.id);
                  anchor.current = r.id;
                }}
                className={
                  "absolute top-1.5 left-1.5 flex h-6 w-6 items-center justify-center rounded-md border-2 shadow-sm transition-opacity " +
                  (picked.has(r.id)
                    ? "border-rose-600 bg-rose-600 text-white opacity-100"
                    : "border-white bg-black/20 text-transparent " + (picked.size ? "opacity-100" : "opacity-70 sm:opacity-0 sm:group-hover:opacity-100"))
                }
              >
                <Check size={14} strokeWidth={3} />
              </button>
              <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap gap-1 rounded-b-xl bg-gradient-to-t from-black/60 to-transparent p-1.5 pt-6">
                {r.shop && <span className="rounded bg-rose-700/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">{r.shop}</span>}
                <span className="rounded bg-white/85 px-1.5 py-0.5 text-[10px] font-semibold text-stone-800">{pathName(folderIdOf(r, folders), folders).split(" › ").pop()}</span>
                {(r.cuts || []).slice(0, 2).map((t) => (
                  <span key={t} className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] text-stone-700">
                    {cutLabel(t)}
                  </span>
                ))}
              </span>
              <span className="absolute top-1.5 right-1.5 flex gap-1">
                <span className="rounded-md bg-white/90 shadow-sm">
                  <FolderPicker item={r} folders={folders} onMove={(id) => d.saveRefs(upsert({ id: r.id, folderId: id, folder: "" }))} />
                </span>
                <button type="button" onClick={() => setEdit(r)} aria-label="고치기" className="flex h-7 w-7 items-center justify-center rounded-md bg-white/90 text-stone-600 shadow-sm">
                  <Pencil size={13} />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      {mq.box && (
        <div
          className="pointer-events-none fixed z-30 rounded-sm border border-rose-500 bg-rose-500/10"
          style={{ left: mq.box.x, top: mq.box.y, width: mq.box.w, height: mq.box.h }}
        />
      )}

      {(picked.size > 0 || busy) && (
        <div data-keep className="fixed inset-x-0 bottom-3 z-30 flex justify-center px-3">
          <div className="sheet flex max-w-full flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white px-3 py-2.5 text-sm shadow-xl">
            {busy && !picked.size ? (
              <span className="px-1 text-stone-700">{busy}</span>
            ) : (
              <>
                <span className="px-1 font-semibold text-stone-900">{picked.size}장 고름</span>
                <label className="flex items-center gap-1.5 rounded-lg bg-rose-700 px-2.5 py-1.5 font-semibold text-white">
                  <FolderInput size={15} />
                  <select
                    value=""
                    disabled={!!busy}
                    onChange={(e) => e.target.value && moveAll(e.target.value === "__none" ? null : e.target.value)}
                    className="max-w-[11rem] cursor-pointer bg-transparent font-semibold text-white outline-none [&>option]:text-stone-800"
                  >
                    <option value="">목록으로 옮기기</option>
                    {ordered(folders).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.depth ? `${"　".repeat(f.depth)}└ ${f.name}` : f.name}
                      </option>
                    ))}
                    <option value="__none">미분류</option>
                  </select>
                </label>
                <label className="flex items-center gap-1.5 rounded-lg border border-stone-200 px-2.5 py-1.5 font-semibold text-stone-700">
                  <Store size={15} />
                  <select
                    value=""
                    disabled={!!busy}
                    onChange={(e) => e.target.value && shopAll(e.target.value)}
                    className="max-w-[9rem] cursor-pointer bg-transparent font-semibold outline-none"
                  >
                    <option value="">쇼핑몰 지정</option>
                    {shops.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    <option value="__new">+ 새 쇼핑몰…</option>
                    <option value="__none">쇼핑몰 빼기</option>
                  </select>
                </label>
                <label className="flex items-center gap-1.5 rounded-lg border border-stone-200 px-2.5 py-1.5 font-semibold text-stone-700">
                  <Crop size={15} />
                  <select value="" disabled={!!busy} onChange={(e) => e.target.value && cutAll(e.target.value)} className="max-w-[9rem] cursor-pointer bg-transparent font-semibold outline-none">
                    <option value="">컷 정하기</option>
                    {(d.tags.cuts || []).flatMap((c) => [
                      <option key={c} value={c}>
                        {c}
                      </option>,
                      ...subsOf(d.tags, c).map((x) => (
                        <option key={c + x} value={`${c}${CUT_SEP}${x}`}>
                          {`　└ ${x}`}
                        </option>
                      )),
                    ])}
                    <option value="__new">+ 새 컷…</option>
                    <option value="__none">컷 빼기</option>
                  </select>
                </label>
                <button type="button" onClick={() => setPicked(new Set(ids))} className="rounded-lg px-2 py-1.5 text-stone-600 hover:bg-stone-100">
                  전부 고르기
                </button>
                <button type="button" onClick={removeAll} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-stone-600 hover:bg-rose-50 hover:text-rose-700">
                  <Trash2 size={14} /> 지우기
                </button>
                <button type="button" onClick={() => setPicked(new Set())} aria-label="고르기 끝" className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700">
                  <X size={16} />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {dropping && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl border-4 border-dashed border-rose-400 bg-rose-50/80 text-lg font-semibold text-rose-800">
          여기에 놓으면 넣기 창이 열려요
        </div>
      )}

      {adding && (
        <RefUpload
          tags={d.tags}
          shops={shops}
          folders={folders}
          online={online}
          initialFiles={adding.files}
          initialFolder={adding.folder}
          initialShop={shop && shop !== "__none" ? shop : ""}
          onAddTag={addTag}
          onClose={() => setAdding(null)}
          onDone={async (made) => {
            await d.saveRefs((v) => ({ ...v, items: [...made, ...(v.items || [])] }));
            setAdding(null);
          }}
        />
      )}
      {edit && (
        <RefEdit
          refItem={edit}
          tags={d.tags}
          shops={shops}
          folders={folders}
          url={d.urls[edit.photo]}
          onAddTag={addTag}
          onClose={() => setEdit(null)}
          onSave={async (r) => {
            await d.saveRefs(upsert(r));
            setEdit(null);
          }}
          onRemove={async (id) => {
            await d.saveRefs(remove(id));
            setEdit(null);
          }}
        />
      )}
      {editCuts && (
        <CutEditor
          tags={d.tags}
          refs={d.refs}
          onSaveTags={d.saveTags}
          onSaveRefs={d.saveRefs}
          onClose={() => {
            setEditCuts(false);
            setCut("");
          }}
        />
      )}
      {editCats && (
        <div className="backdrop-in fixed inset-0 z-40 flex items-center justify-center bg-stone-900/45 p-2 sm:p-4">
          <button type="button" aria-label="닫기" onClick={() => setEditCats(false)} className="absolute inset-0 cursor-default" />
          <div className="sheet relative z-10 w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
            <CategoryEditor
              items={refs}
              folders={folders}
              onChange={d.saveFolders}
              onClose={() => setEditCats(false)}
              openKey="poclo_shoot_cats_open"
              noun="사진"
              topHint="상위 목록 이름 — 예: 하의"
            />
          </div>
        </div>
      )}
      {view != null && <Viewer slides={shown.map((r) => ({ url: d.urls[r.photo] }))} start={view} onClose={() => setView(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- 촬영 목록 — 코디

// 코디 날짜 (10/25 세원: "코디에 코디한 날을 없애고 촬영일, 업로드 날짜를 넣어야 할 것 같아") — shootDate(촬영일) · uploadOn(업로드 날짜).
// 예전 codiOn(코디한 날, 10/14)은 데이터에 남겨 두고 안 쓴다. 소싱 관리 '이날 코디'는 업로드 날짜로, 촬영 관리는 촬영일로 묶는다.
const CODI_STAGES = [
  ["pickup", "픽업 요청"],
  ["arrived", "입고·픽"],
  ["pick", "촬영"],
  ["shot", "등록"],
  // 10/27 세원: "코디 만들기에 업데이트 완료까지 포함해줘" — 잘 팔린 상품 아더컬러·재촬영. 코디·촬영 끝은 업데이트 완료 상품의 단계를 안 되돌린다(request·arrived·pick 만 옮김).
  ["done", "업데이트 완료"],
];
const chip = (on) => "shrink-0 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap " + (on ? "border-stone-800 bg-stone-800 text-white" : "border-stone-200 bg-white text-stone-600 hover:border-stone-300");

function CodiEdit({ codi, d, onClose }) {
  const [c, setC] = useState({ name: "", itemIds: [], refIds: [], shootDate: "", uploadOn: "", memo: "", ...codi });
  const [tab, setTab] = useState("items");
  const [folder, setFolder] = useState(null);
  const [cut, setCut] = useState("");
  const [shop, setShop] = useState("");
  // 상품 고르기 (10/14 세원: "코디 만들기 누르면 요청·보류·드랍 상품까지 전부 들어가서 찾기가 너무 어려워 · 상품이 거래처명을 넣어야 겨우 나와")
  // 예전엔 찾기 칸에 치면 모든 단계(요청·보류·드랍까지)를 뒤졌다 → 이제 단계 칩(기본 입고·픽 + 촬영) 안에서만 찾고,
  // 옷 종류 · 소싱한 날 칩으로 좁힌다. 고른 상품은 늘 맨 앞. 요청 단계는 '픽업 요청'을 켠 것만(아직 안 온 상품은 코디에 못 넣으니까).
  const [q, setQ] = useState("");
  const qBox = useRef(null);
  const [stages, setStages] = useState(() => {
    try {
      const v = JSON.parse(localStorage.getItem("poclo_codi_stages") || "null");
      return Array.isArray(v) && v.length ? v : ["arrived", "pick"];
    } catch {
      return ["arrived", "pick"];
    }
  });
  const flipStage = (k) => {
    const next = stages.includes(k) ? stages.filter((x) => x !== k) : [...stages, k];
    if (!next.length) return;
    setStages(next);
    setFront(c.itemIds);
    try {
      localStorage.setItem("poclo_codi_stages", JSON.stringify(next));
    } catch {
      /* 기억 못 해도 된다 */
    }
  };
  const [kindF, setKindF] = useState("");
  const [dayF, setDayF] = useState("");
  // 누르는 동안 자리를 안 옮긴다 (12/31 세원: "지원이 악세를 고를때 스크롤이 올라가서 불편하데") — 예전엔 누르면 그 카드가 맨 앞으로 튀고
  // 위쪽 '고른 상품 옵션' 줄이 늘어 화면이 밀렸다. 고른 상품을 맨 앞에 모으는 건 창을 열 때와 단계·종류·소싱한 날·찾기를 바꿀 때만.
  const [front, setFront] = useState(() => codi.itemIds || []);
  const scroller = useRef(null);
  const grid = useRef(null);
  const gridWas = useRef(null);
  const pickItem = (id) => {
    gridWas.current = grid.current?.getBoundingClientRect().top ?? null;
    toggleItem(id);
  };
  useLayoutEffect(() => {
    if (gridWas.current == null || !grid.current || !scroller.current) return;
    scroller.current.scrollTop += grid.current.getBoundingClientRect().top - gridWas.current;
    gridWas.current = null;
  }, [c.itemIds]);
  const toggle = (k, id) => setC((p) => ({ ...p, [k]: p[k].includes(id) ? p[k].filter((x) => x !== id) : [...p[k], id] }));
  const today = dayKey();
  const bare = (t) => String(t || "").toLowerCase().replace(/\s+/g, "");
  const words = q.trim().split(/\s+/).filter(Boolean).map(bare);
  const all = d.items.map(normalize);
  const stageOf = (x) => (x.stage === "request" ? (x.pickup ? "pickup" : "") : x.stage);
  const pool = all.filter((x) => stages.includes(stageOf(x)));
  const hit = (x) => !words.length || words.every((w) => bare([x.name, x.fullName, x.pocloName, x.vendor, x.place, x.kind, x.colors, x.sizes, x.fabric, x.memo].join(" ")).includes(w));
  const kindCount = (k) => pool.filter((x) => (!k || x.kind === k) && (!dayF || sourcedOf(x) === dayF)).length;
  const poolDays = [...new Set(pool.map(sourcedOf).filter(Boolean))].sort((a, b) => b.localeCompare(a));
  const chosen = c.itemIds.map((id) => all.find((x) => x.id === id)).filter(Boolean);
  // 상품을 넣으면 옵션(색)이 하나뿐일 때 미리 골라 두고, 빼면 그 상품 옵션도 지운다 (12/18)
  const toggleItem = (id) =>
    setC((p) => {
      const colors = { ...(p.colors || {}) };
      if (p.itemIds.includes(id)) {
        delete colors[id];
        return { ...p, itemIds: p.itemIds.filter((v) => v !== id), colors };
      }
      if (!colors[id]?.length) {
        const auto = autoOpt(all.find((x) => x.id === id));
        if (auto.length) colors[id] = auto;
      }
      return { ...p, itemIds: [...p.itemIds, id], colors };
    });
  const items = [
    ...front.map((id) => all.find((x) => x.id === id)).filter(Boolean),
    ...pool.filter((x) => !front.includes(x.id) && (c.itemIds.includes(x.id) || ((!kindF || x.kind === kindF) && (!dayF || sourcedOf(x) === dayF) && hit(x)))),
  ];
  const noOptN = codiNoOpt(c, d.items).length;
  // 찾는 말이 다른 단계에만 있으면 알려 준다
  const elsewhere = words.length ? all.filter((x) => x.stage !== "trash" && !stages.includes(stageOf(x)) && hit(x)) : [];
  const inFolder = folder ? new Set(withChildren(folder, d.folders)) : null;
  const refs = d.refs
    .map(withFolder)
    .filter((r) => (!inFolder || inFolder.has(folderIdOf(r, d.folders))) && hasCut(r, cut) && (!shop || r.shop === shop));
  const shops = shopsOf(d.tags, d.refs);
  return (
    <Sheet onClose={onClose} wide>
      <SheetHead title={codi.id ? "코디 고치기" : "코디 만들기"} onClose={onClose} />
      <div className="shrink-0 space-y-2 border-b border-stone-100 p-4">
        <input
          value={c.name === NONAME ? "" : c.name}
          onChange={(e) => setC({ ...c, name: e.target.value })}
          placeholder={codiAuto(c, d.items) ? `비우면 '${codiAuto(c, d.items)}'` : "코디 이름 — 비우면 상품 이름으로(상품 + 상품)"}
          className={FIELD}
        />
        {/* 촬영일 · 업로드 날짜 (10/25) — 촬영일은 촬영 관리에, 업로드 날짜는 소싱 관리 '이날 코디'에 뜬다 */}
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-[11px] font-medium text-stone-500">
            촬영일
            <input type="date" value={c.shootDate || ""} onChange={(e) => setC({ ...c, shootDate: e.target.value })} className={FIELD + " mt-0.5 py-1.5"} />
          </label>
          <label className="block text-[11px] font-medium text-stone-500">
            업로드 날짜
            <input type="date" value={c.uploadOn || ""} onChange={(e) => setC({ ...c, uploadOn: e.target.value })} className={FIELD + " mt-0.5 py-1.5"} />
          </label>
        </div>
        <input value={c.memo} onChange={(e) => setC({ ...c, memo: e.target.value })} placeholder="메모 — 장소·소품·찍을 컷" className={FIELD} />
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1 text-sm">
          {[
            ["items", `상품 ${c.itemIds.length}`],
            ["refs", `참고 사진 ${c.refIds.length}`],
          ].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={"flex-1 rounded-lg py-1.5 font-medium " + (tab === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500")}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto p-4 [overflow-anchor:none]" data-codi-scroll>
        {tab === "items" && <CodiOpts c={c} setC={setC} d={d} />}
        {tab === "items" && (
          <div className="relative mb-3">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-stone-400" />
            <input
              ref={qBox}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setFront(c.itemIds);
              }}
              onKeyDown={(e) => e.key === "Escape" && q && (e.stopPropagation(), setQ(""), setFront(c.itemIds))}
              placeholder="상품 찾기 — 상품명 · 신마 상품명 · 거래처 · 색상"
              className={FIELD + " pl-9 text-sm"}
            />
            {q && (
              // 칸에서 커서가 안 빠지게 — 빠지면 한글 입력이 영어로 돌아간다(10/12)
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQ("");
                  setFront(c.itemIds);
                  qBox.current?.focus();
                }}
                aria-label="지우기"
                className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700"
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}
        {tab === "items" && (
          <div className="mb-3 space-y-1.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
              <span className="shrink-0 text-xs font-medium text-stone-500">단계</span>
              {CODI_STAGES.map(([k, label]) => (
                <button key={k} type="button" onClick={() => flipStage(k)} aria-pressed={stages.includes(k)} className={chip(stages.includes(k))}>
                  {stages.includes(k) && <Check size={11} className="mr-0.5 inline" />}
                  {label} <span className={stages.includes(k) ? "text-stone-300" : "text-stone-400"}>{all.filter((x) => stageOf(x) === k).length}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
              <span className="shrink-0 text-xs font-medium text-stone-500">종류</span>
              {["", ...DEFAULT_TAGS.clothes].map((k) => (
                <button key={k || "all"} type="button" onClick={() => (setKindF(k), setFront(c.itemIds))} className={chip(kindF === k)}>
                  {k || "전체"} <span className={kindF === k ? "text-stone-300" : "text-stone-400"}>{kindCount(k)}</span>
                </button>
              ))}
            </div>
            {poolDays.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                <span className="shrink-0 text-xs font-medium text-stone-500">소싱한 날</span>
                {["", ...poolDays].map((k) => (
                  <button key={k || "all"} type="button" onClick={() => (setDayF(k), setFront(c.itemIds))} className={chip(dayF === k)}>
                    {k ? dayTitle(k).replace(/^(\d+)월 (\d+)일/, "$1/$2") : "전체"}{" "}
                    <span className={dayF === k ? "text-stone-300" : "text-stone-400"}>{pool.filter((x) => (!k || sourcedOf(x) === k) && (!kindF || x.kind === kindF)).length}</span>
                  </button>
                ))}
              </div>
            )}
            <p className={"text-[11px] " + (chosen.length ? "text-rose-700" : "text-stone-400")}>{chosen.length ? `고른 상품 ${chosen.length}개` : "누르면 골라져요"}</p>
          </div>
        )}
        {tab === "items" ? (
          items.length ? (
            <div ref={grid} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {items.map((x) => (
                <ItemCard key={x.id} x={x} url={d.urls[x.photo] || x.photoUrl} today={today} selectable selected={c.itemIds.includes(x.id)} onOpen={() => pickItem(x.id)} />
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-stone-400">
              {q ? `'${q}'에 맞는 상품이 고른 단계에 없어요.` : "고른 단계·종류에 상품이 없어요. 위 칩을 바꿔 보세요."}
              {elsewhere.length > 0 && (
                <span className="mt-1 block text-xs text-amber-700">
                  다른 단계에 {elsewhere.length}개 있어요 ({[...new Set(elsewhere.map((x) => (x.stage === "request" ? "요청(픽업 전)" : stageName(x.stage))))].join(" · ")}) —{" "}
                  {elsewhere.every((x) => CODI_STAGES.some(([k]) => k === stageOf(x))) ? "위 '단계'에서 켜면 보여요" : "코디에 넣으려면 그 상품을 먼저 입고·픽으로"}
                </span>
              )}
            </p>
          )
        ) : (
          <div className="space-y-2">
            <FolderSelect folders={d.folders} value={folder} onChange={setFolder} />
            <CutFilter tags={d.tags} value={cut} onChange={setCut} />
            {shops.length > 0 && <Chips list={shops} value={shop} onChange={setShop} all="쇼핑몰 전체" />}
            {refs.length ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {refs.map((r) => {
                  const on = c.refIds.includes(r.id);
                  return (
                    <button key={r.id} type="button" onClick={() => toggle("refIds", r.id)} className={"relative block overflow-hidden rounded-xl " + (on ? "ring-2 ring-rose-600" : "")}>
                      <Photo url={d.urls[r.photo]} className="aspect-[3/4] w-full" />
                      <span className={"absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 " + (on ? "border-rose-700 bg-rose-700 text-white" : "border-white bg-black/20 text-transparent")}>
                        <Check size={14} />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-stone-400">촬영 레퍼런스에 사진을 넣으면 여기서 골라요.</p>
            )}
          </div>
        )}
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-stone-200 p-3">
        {codi.id ? (
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm("이 코디를 지울까요? (상품·사진은 그대로)")) return;
              await d.saveCodis(remove(codi.id));
              onClose();
            }}
            className="flex items-center gap-1 text-xs text-stone-400 hover:text-rose-600"
          >
            <Trash2 size={13} /> 지우기
          </button>
        ) : (
          <span />
        )}
        {/* 자리를 안 옮기니 맨 위 옵션 칸이 안 보인다 — 아직 안 고른 게 있으면 여기서 알려 주고, 누르면 그 칸으로(12/31) */}
        {tab === "items" && noOptN > 0 && (
          <button
            type="button"
            onClick={() => scroller.current?.scrollTo({ top: 0, behavior: "smooth" })}
            className="ml-auto min-h-10 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-800"
          >
            색 안 고른 상품 {noOptN} ↑
          </button>
        )}
        <button
          type="button"
          disabled={!c.itemIds.length}
          onClick={async () => {
            // 이름을 비우면 상품 이름으로 (10/11 세원: "이름 없는 코디 말고 상품 + 상품 + 상품")
            const nm = c.name.trim() === NONAME ? "" : c.name.trim();
            // 옵션(색)은 코디에 남은 상품 것만 (12/18)
            const colors = Object.fromEntries(Object.entries(c.colors || {}).filter(([id, v]) => c.itemIds.includes(id) && v?.length));
            const saved = { ...c, colors, name: nm, id: c.id || newId("c"), createdAt: c.createdAt || new Date().toISOString() };
            await d.saveCodis(upsert(saved));
            // 코디에 넣은 상품은 '촬영' 단계로(픽), 촬영일도 같이
            await d.saveItems((v) => ({
              ...v,
              items: (v.items || []).map((raw) => {
                const x = normalize(raw);
                if (!saved.itemIds.includes(x.id) || !["request", "arrived", "pick"].includes(x.stage)) return raw;
                return { ...moveTo(x, "pick", today), shootDate: saved.shootDate || x.shootDate || "" };
              }),
            }));
            onClose();
          }}
          className="rounded-xl bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white disabled:bg-stone-300"
        >
          저장
        </button>
      </footer>
    </Sheet>
  );
}

/**
 * 코디 만들기 · 고치기 — 고른 상품마다 옵션(색) 고르기 (12/18 세원: "지원이가 파일을 하나씩 만들어서 폰에 있는 사진들 옮기고 파일명 변경하고 하니까
 * 스트레스 받아해. 그냥 코디 만들 때부터 상품만 선택하지 말고 옵션까지 선택할 수 있게") — 코디 colors {상품 id: [색]}(촬영 끝 색 고르기와 같은 칸).
 * 입고된 색(초록 점)이 앞. 아래에 촬영본 폴더 이름 '261214_상품(색) + 상품(색)' 미리 보기·복사 — 촬영 관리 그날 코디에도 같은 줄.
 */
function CodiOpts({ c, setC, d }) {
  const [typed, setTyped] = useState({});
  const [copied, setCopied] = useState(false);
  const its = codiItems(c, d.items);
  if (!its.length) return null;
  const setOpt = (id, fn) => setC((p) => ({ ...p, colors: { ...(p.colors || {}), [id]: fn(p.colors?.[id] || []) } }));
  const flip = (id, col) => setOpt(id, (cur) => (cur.includes(col) ? cur.filter((v) => v !== col) : [...cur, col]));
  const add = (id) => {
    const v = (typed[id] || "").trim();
    if (!v) return;
    setOpt(id, (cur) => (cur.includes(v) ? cur : [...cur, v]));
    setTyped((t) => ({ ...t, [id]: "" }));
  };
  const file = codiFileName(c, d.items);
  const missing = codiNoOpt(c, d.items);
  return (
    <section className="mb-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3" aria-label="고른 상품 옵션">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2">
        <h4 className="text-xs font-semibold text-stone-800">고른 상품 옵션 — 어떤 색으로 찍어요?</h4>
        <span className="flex items-center gap-1 text-[11px] text-stone-400">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> 입고된 색
        </span>
      </div>
      <div className="space-y-2">
        {its.map((x) => {
          const { arrived, all } = codiOpts(x);
          const mine = (c.colors?.[x.id] || []).filter(Boolean);
          const opts = [...new Set([...all, ...mine])];
          return (
            <div key={x.id} className="flex gap-2.5" data-codi-opt={x.id}>
              <Photo url={d.urls[x.photo] || x.photoUrl} className="aspect-[3/4] w-9 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-stone-900" title={x.name}>
                  {x.name}
                  {!mine.length && <span className="ml-1.5 text-[11px] font-normal text-amber-700">옵션 골라 주세요</span>}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {opts.map((col) => {
                    const on = mine.includes(col);
                    return (
                      <button
                        key={col}
                        type="button"
                        onClick={() => flip(x.id, col)}
                        aria-pressed={on}
                        className={
                          "flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium " +
                          (on ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-600 hover:border-rose-300")
                        }
                      >
                        {arrived.includes(col) && <span className={"h-1.5 w-1.5 rounded-full " + (on ? "bg-white" : "bg-emerald-500")} />}
                        {col}
                      </button>
                    );
                  })}
                  <input
                    value={typed[x.id] || ""}
                    onChange={(e) => setTyped((t) => ({ ...t, [x.id]: e.target.value }))}
                    onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), add(x.id))}
                    onBlur={() => add(x.id)}
                    placeholder="직접 (예: 블랙S)"
                    className="w-28 rounded-full border border-dashed border-stone-300 bg-white px-2.5 py-1 text-xs outline-none focus:border-rose-400"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 border-t border-stone-200 pt-2">
        <div className="text-[11px] font-semibold text-stone-500">촬영본 폴더 이름</div>
        <div className="mt-0.5 flex items-start gap-2">
          <span className="min-w-0 flex-1 text-[13px] break-all text-stone-900" data-codi-folder>
            {file}
          </span>
          <button
            type="button"
            onClick={async () => {
              if (await copyPlain(file)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }
            }}
            className={"flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium " + (copied ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-stone-200 bg-white text-stone-600 hover:border-rose-300")}
          >
            {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "복사했어요" : "복사"}
          </button>
        </div>
        {(!c.shootDate || missing.length > 0) && (
          <p className="mt-1 text-[11px] text-amber-700">
            {[!c.shootDate && "촬영일을 넣으면 앞에 날짜(YYMMDD)가 붙어요", missing.length > 0 && `옵션 안 고른 상품 ${missing.length}개는 색 없이 들어가요`].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
    </section>
  );
}

/** 복사 — 막히면 예전 방식 */
async function copyPlain(text) {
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

/**
 * 촬영 색상 고르기 (10/11 세원: "촬영을 다 진행하면 각 상품명 뒤에 어떤 색상 촬영했는지 쓰거든? 그것도 최적화")
 * 상품마다 그 상품 색상 칩(여러 개 — 두 색 찍으면 두 조각) + 직접 적기('블랙S'). 아래에 파일 이름 미리 보기·복사.
 * done 이면 '촬영 완료로 옮기기', 아니면(이미 완료) '저장'.
 */
function ShotSheet({ c, d, finish, onSave, onClose }) {
  const its = codiItems(c, d.items);
  const [cols, setCols] = useState(() =>
    Object.fromEntries(
      its.map((x) => {
        if (c.colors?.[x.id]?.length) return [x.id, c.colors[x.id]];
        return [x.id, autoOpt(x)];
      }),
    ),
  );
  const [typed, setTyped] = useState({});
  const [copied, setCopied] = useState(false);
  const toggle = (id, col) => setCols((p) => ({ ...p, [id]: (p[id] || []).includes(col) ? p[id].filter((x) => x !== col) : [...(p[id] || []), col] }));
  const add = (id) => {
    const v = (typed[id] || "").trim();
    if (!v) return;
    setCols((p) => ({ ...p, [id]: (p[id] || []).includes(v) ? p[id] : [...(p[id] || []), v] }));
    setTyped((p) => ({ ...p, [id]: "" }));
  };
  const today = dayKey();
  const preview = { ...c, colors: cols, doneOn: c.doneOn || (finish ? today : c.doneOn) };
  const file = codiFileName(preview, d.items);
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={finish ? "촬영 끝 — 어떤 색상 찍었나요?" : "찍은 색상"} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {its.map((x) => {
          const mine = cols[x.id] || [];
          const opts = [...new Set([...codiOpts(x).all, ...mine])];
          return (
            <div key={x.id} className="flex gap-3">
              <Photo url={d.urls[x.photo] || x.photoUrl} className="aspect-[3/4] w-14 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-stone-900">{x.name}</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {opts.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => toggle(x.id, col)}
                      aria-pressed={mine.includes(col)}
                      className={
                        "rounded-full border px-2.5 py-1 text-xs font-medium " +
                        (mine.includes(col) ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 text-stone-600 hover:border-rose-300")
                      }
                    >
                      {col}
                    </button>
                  ))}
                  <input
                    value={typed[x.id] || ""}
                    onChange={(e) => setTyped((p) => ({ ...p, [x.id]: e.target.value }))}
                    onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add(x.id)}
                    onBlur={() => add(x.id)}
                    placeholder="직접 (예: 블랙S)"
                    className="w-28 rounded-full border border-dashed border-stone-300 px-2.5 py-1 text-xs outline-none focus:border-rose-400"
                  />
                </div>
              </div>
            </div>
          );
        })}
        <div className="rounded-xl bg-stone-50 px-3 py-2.5">
          <div className="text-[11px] font-semibold text-stone-500">촬영본 폴더 이름</div>
          <div className="mt-0.5 text-sm break-all text-stone-900">{file}</div>
          <button
            type="button"
            onClick={async () => setCopied(await copyPlain(file))}
            className="mt-1.5 flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:border-rose-300"
          >
            {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />} {copied ? "복사했어요" : "폴더 이름 복사"}
          </button>
        </div>
      </div>
      <footer className="flex shrink-0 justify-end gap-2 border-t border-stone-200 p-3">
        <button type="button" onClick={onClose} className="rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-medium text-stone-600">
          그만두기
        </button>
        <button type="button" onClick={() => onSave(cols)} className="rounded-xl bg-rose-700 px-5 py-2.5 text-sm font-semibold text-white">
          {finish ? "촬영 완료로 옮기기" : "저장"}
        </button>
      </footer>
    </Sheet>
  );
}

function CodiCard({ c, d, onEdit, onShow, onShot, onUndo, onRename, onGoods }) {
  const its = codiItems(c, d.items);
  const rs = c.refIds.map((id) => d.refs.find((x) => x.id === id)).filter(Boolean);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lineCopied, setLineCopied] = useState(false);
  const auto = codiAuto(c, d.items);
  const title = codiName(c, d.items);
  const custom = !!c.name && c.name !== NONAME;
  const noOpt = codiNoOpt(c, d.items);
  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
      <button type="button" onClick={onShow} className="flex w-full gap-1 overflow-x-auto p-2 [scrollbar-width:none]">
        {its.map((x) => (
          <Photo key={x.id} url={d.urls[x.photo] || x.photoUrl} className="aspect-[3/4] w-20 shrink-0 rounded-lg" />
        ))}
        {rs.length > 0 && <span className="mx-0.5 w-px shrink-0 self-stretch bg-stone-200" />}
        {rs.map((r) => (
          <Photo key={r.id} url={d.urls[r.photo]} className="aspect-[3/4] w-16 shrink-0 rounded-lg opacity-90" />
        ))}
      </button>
      <div className="flex items-start justify-between gap-2 border-t border-stone-100 px-3 py-2">
        <div className="min-w-0 flex-1">
          {/* 제목을 누르면 바로 고치기 (10/11 세원: "연필 눌러야 수정되던데 그냥 제목 누르면 변경") — 비우면 상품 이름으로 */}
          {editing ? (
            <input
              autoFocus
              defaultValue={custom ? c.name : ""}
              placeholder={auto || "코디 이름"}
              onBlur={(e) => {
                const v = e.target.value.trim();
                setEditing(false);
                if (v !== (custom ? c.name : "")) onRename(v === auto ? "" : v);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
                if (e.key === "Escape") setEditing(false);
              }}
              className="w-full rounded-lg border border-rose-400 px-2 py-1 text-sm font-semibold text-stone-900 outline-none"
            />
          ) : (
            <button type="button" onClick={() => setEditing(true)} title="눌러서 이름 고치기 — 비우면 상품 이름으로" className="block w-full text-left">
              <span className="line-clamp-2 text-sm font-semibold text-stone-900 hover:text-rose-800">{title}</span>
            </button>
          )}
          {/* 11/17 세원 "이름 밑에 '유니 울 라운드 니트 + 기모에그긴팔T + …' 이거 버튼 하나만 누르면 복사" — 모든 코디 카드. 이름을 안 지었으면 제목이 곧 상품 줄 */}
          {auto && (
            <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
              {custom && <span className="min-w-0 truncate text-[11px] text-stone-400">{auto}</span>}
              <button
                type="button"
                onClick={async () => {
                  if (await copyPlain(auto)) {
                    setLineCopied(true);
                    setTimeout(() => setLineCopied(false), 1500);
                  }
                }}
                title={`복사: ${auto}`}
                aria-label="상품 이름 줄 복사"
                className={"flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium " + (lineCopied ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-stone-200 text-stone-500 hover:border-rose-300 hover:text-rose-800")}
              >
                {lineCopied ? <Check size={11} /> : <Copy size={11} />} {lineCopied ? "복사했어요" : custom ? "복사" : "상품 이름 복사"}
              </button>
            </span>
          )}
          <span className="block truncate text-[11px] text-stone-500">
            {c.shootDate ? `${md(c.shootDate)} 촬영` : "촬영일 미정"}
            {c.uploadOn && ` · ${md(c.uploadOn)} 업로드`} · 상품 {its.length} · 참고 사진 {rs.length}
            {c.done && c.doneOn && ` · ${md(c.doneOn)} 완료`}
            {c.memo && ` · ${c.memo}`}
          </span>
          {!c.done && noOpt.length > 0 && <span className="block truncate text-[11px] text-amber-700">옵션 안 고름 · {noOpt.map((x) => x.name).join(", ")}</span>}
        </div>
        <span className="flex shrink-0 items-center gap-1">
          {c.done ? (
            <>
              <button type="button" onClick={onShot} title="찍은 색상 고치기" className="flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-600 hover:border-rose-300">
                <Palette size={12} /> 색상
              </button>
              <button
                type="button"
                onClick={async () => setCopied(await copyPlain(codiFileName(c, d.items)))}
                title={codiFileName(c, d.items)}
                className="flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-600 hover:border-rose-300"
              >
                {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />} 폴더 이름
              </button>
              <button type="button" onClick={onUndo} title="촬영 전으로 되돌리기" className="rounded-lg px-1.5 py-1 text-[11px] text-stone-400 hover:text-stone-700">
                되돌리기
              </button>
            </>
          ) : (
            <>
              {/* 12/18 촬영 전에도 폴더 이름 — 코디 만들 때 고른 옵션(색)으로 */}
              <button
                type="button"
                onClick={async () => setCopied(await copyPlain(codiFileName(c, d.items)))}
                title={codiFileName(c, d.items)}
                className="flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-600 hover:border-rose-300"
              >
                {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />} 폴더 이름
              </button>
              <button type="button" onClick={onShot} className="rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-600 hover:border-emerald-300">
                촬영 끝
              </button>
            </>
          )}
          <button type="button" onClick={onEdit} aria-label="코디 고치기" title="상품·참고 사진 고치기" className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700">
            <Pencil size={14} />
          </button>
        </span>
      </div>
      {!c.done && <GoodsBar c={c} d={d} onOpen={onGoods} />}
    </div>
  );
}

// 신상 관리(상품) · 촬영 › 코디(only = "codis") — 10/29 세원: "신상 관리에서 상품, 코디 창 나누기로 보고 싶은데" → 코디를 따로 연 화면,
// 같은 날 "코디 나눠졌으면 그냥 신상 관리에서 코디 없애 줘" → 신상 관리의 상품|코디 탭을 없앴다(신상 관리 = 상품만). 창 나누기로 왼쪽 상품 · 오른쪽 코디.
// onOther(k) = 반대쪽 칸에 k 화면 열기(App — 넓은 화면만), openPages = 지금 두 칸에 열린 화면(이미 열린 건 단추를 숨긴다)
function ListView({ d, online, vendors, onVendor, dealt, only = "", onOther, openPages = [] }) {
  const tab = only || "items";
  const [codiEdit, setCodiEdit] = useState(null);
  const [show, setShow] = useState(null);
  const [shot, setShot] = useState(null); // 촬영 색상 고르기 {c, finish}
  // 촬영 전 / 촬영 완료 (10/11 세원: "촬영 완료 누른 건 촬영 완료 칸을 따로 — 너무 많아지면 복잡하니까")
  const [codiTab, setCodiTab] = useState("todo");
  const today = dayKey();

  // 촬영 전은 촬영 날짜가 가까운 것부터, 촬영 완료는 최근에 끝낸 것부터
  const todo = d.codis.filter((c) => !c.done).sort((a, b) => (a.shootDate || "9").localeCompare(b.shootDate || "9"));
  const doneList = d.codis.filter((c) => c.done).sort((a, b) => String(b.doneOn || b.shootDate || "").localeCompare(String(a.doneOn || a.shootDate || "")));
  // 촬영일로 거르기 (10/25 — 예전 '코디한 날' 칩 자리). 촬영 전은 가까운 날부터, 촬영 완료는 최근부터, 촬영일 없는 코디는 '촬영일 없음'
  const [cDay, setCDay] = useState("");
  const base = codiTab === "done" ? doneList : todo;
  const cDays = useMemo(() => {
    const m = new Map();
    for (const c of base) m.set(c.shootDate || "none", (m.get(c.shootDate || "none") || 0) + 1);
    const dated = [...m.entries()].filter(([k]) => k !== "none").sort((a, b) => (codiTab === "done" ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0])));
    return m.has("none") ? [...dated, ["none", m.get("none")]] : dated;
  }, [base, codiTab]);
  const cday = cDays.some(([k]) => k === cDay) ? cDay : "";
  const inDay = cday ? base.filter((c) => (c.shootDate || "none") === cday) : base;
  // 신발·잡화를 아직 안 고른 코디만 (12/31) — 다 고르면 저절로 전부 보인다
  const [bareOnly, setBareOnly] = useState(false);
  const [goodsId, setGoodsId] = useState("");
  const bare = codiTab === "todo" ? inDay.filter((c) => !hasGoods(c, d.items)) : [];
  const codis = bareOnly && bare.length ? bare : inDay;
  const goodsCodi = goodsId ? todo.find((c) => c.id === goodsId) : null;
  const short = (k) => dayTitle(k).replace(/^(\d+)월 (\d+)일/, "$1/$2");
  /** 촬영 끝 — 색상 저장, 상품은 '등록' 단계로, 상품의 촬영 차수에도 찍은 색상 */
  const finishShot = async (c, cols) => {
    const doneOn = c.doneOn || today;
    await d.saveCodis(upsert({ ...c, done: true, doneOn, colors: cols }));
    const on = c.shootDate || doneOn;
    await d.saveItems((v) => ({
      ...v,
      items: (v.items || []).map((raw) => {
        if (!c.itemIds.includes(raw.id)) return raw;
        const x = normalize(raw);
        let next = ["request", "arrived", "pick"].includes(x.stage) ? moveTo(x, "shot", today) : raw;
        const got = (cols[x.id] || []).join(", ");
        if (got) {
          const rounds = shootsOf(next);
          const i = rounds.findIndex((r) => r.on === on);
          const blank = rounds.length === 1 && !rounds[0].on && !rounds[0].opts;
          const nr = i >= 0 ? rounds.map((r, k) => (k === i && !r.opts ? { ...r, opts: got } : r)) : blank ? [{ on, opts: got }] : [...rounds, { on, opts: got }];
          next = { ...next, ...withShoots(nr) };
        }
        return next;
      }),
    }));
  };
  const days = [...new Set(d.codis.filter((c) => c.shootDate && !c.done).map((c) => c.shootDate))].sort();
  const src = (x) => d.urls[x.photo] || x.photoUrl;

  const showCodi = (c) => {
    const its = codiItems(c, d.items);
    const rs = c.refIds.map((id) => d.refs.find((x) => x.id === id)).filter(Boolean);
    setShow({ slides: [...its.map((x) => ({ url: src(x) })), ...rs.map((r) => ({ url: d.urls[r.photo] }))], footer: `${codiName(c, d.items)} — 상품 ${its.length}장 다음에 참고 사진 ${rs.length}장${c.memo ? ` · ${c.memo}` : ""}` });
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-stone-900">{only ? "코디" : "신상 관리"}</h2>
          <p className="mt-0.5 text-sm text-stone-500">
            {only
              ? "상의 + 하의 같은 상품 묶음 · 촬영일 · 촬영 끝. 넓은 화면에선 '상품 옆에 열기'로 신상 관리를 보면서 짜요."
              : "샘플·사입 요청부터 입고, 픽, 촬영, 상품등록, 반납·결제까지 상품 한 장이 단계를 옮겨 다녀요. 코디는 촬영 › 코디."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* 10/29 세원: "신상 관리에서 상품, 코디 창 나누기로 보고 싶은데" — 반대쪽 칸에 코디(또는 상품)를 연다 */}
          {onOther && !openPages.includes(only ? "shoot" : "shootCodis") && (
            <button
              type="button"
              onClick={() => onOther(only ? "shoot" : "shootCodis")}
              title={only ? "신상 관리(상품)를 옆 칸에 열어요" : "코디를 오른쪽 칸에 열어요 — 왼쪽은 상품"}
              className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-medium text-stone-700 hover:border-rose-300 hover:text-rose-800"
            >
              <Columns2 size={16} /> {only ? "상품 옆에 열기" : "코디 옆에 열기"}
            </button>
          )}
          {tab === "codis" && (
            <button type="button" onClick={() => setCodiEdit({})} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2.5 text-sm font-semibold text-white">
              <Plus size={16} /> 코디 만들기
            </button>
          )}
        </div>
      </div>

      {tab === "items" ? (
        <Pipeline d={d} online={online} vendors={vendors} onVendor={onVendor} dealt={dealt} />
      ) : (
        <>
          {days.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
              <CalendarDays size={14} /> 다가오는 촬영:
              {days.map((dt) => (
                <span key={dt} className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-800">
                  {md(dt)} · 코디 {d.codis.filter((c) => c.shootDate === dt && !c.done).length}
                </span>
              ))}
            </div>
          )}
          <div className="mb-3 flex gap-1 self-start rounded-xl bg-stone-100 p-1 text-sm">
            {[
              ["todo", `촬영 전 ${todo.length}`],
              ["done", `촬영 완료 ${doneList.length}`],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setCodiTab(k)}
                className={"rounded-lg px-3.5 py-1.5 font-medium " + (codiTab === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500")}
              >
                {label}
              </button>
            ))}
          </div>
          {cDays.length > 1 && (
            <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
              <span className="shrink-0 text-xs font-medium text-stone-500">촬영일</span>
              {[["", "전체", base.length], ...cDays.map(([k, n]) => [k, k === "none" ? "촬영일 없음" : short(k), n])].map(([k, label, n]) => (
                <button
                  key={k || "all"}
                  type="button"
                  onClick={() => setCDay(k)}
                  aria-pressed={cday === k}
                  title={k === "none" ? "촬영일을 아직 안 정한 코디" : k ? `${dayTitle(k)} 촬영 코디만` : "코디 전부"}
                  className={chip(cday === k)}
                >
                  {label} <span className={cday === k ? "text-stone-300" : "text-stone-400"}>{n}</span>
                </button>
              ))}
            </div>
          )}
          {bare.length > 0 && (
            <button type="button" onClick={() => setBareOnly(!bareOnly)} aria-pressed={bareOnly} className={"mb-3 " + chip(bareOnly)}>
              신발·잡화 안 고른 코디만 <span className={bareOnly ? "text-stone-300" : "text-stone-400"}>{bare.length}</span>
            </button>
          )}
          {codis.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center text-sm text-stone-400">
              {codiTab === "done"
                ? "아직 촬영 완료한 코디가 없어요. '촬영 전' 코디의 '촬영 끝'을 누르면 찍은 색상을 고르고 여기로 옮겨져요."
                : "'코디 만들기'로 상의 + 하의 같은 상품 묶음에 참고 사진을 붙여 두면, 촬영 때 폰으로 한 장씩 넘겨 봐요."}
            </p>
          ) : (
            // 칸 수는 화면 폭이 아니라 이 칸 폭으로(@container, 10/29) — 창을 나눠 좁아지면 한 줄에 하나. 떠 있는 창은 이 안에 두지 않는다
            <div className="@container">
            <div className="grid gap-3 @2xl:grid-cols-2">
              {codis.map((c) => (
                <CodiCard
                  key={c.id}
                  c={c}
                  d={d}
                  onShow={() => showCodi(c)}
                  onEdit={() => setCodiEdit(c)}
                  onShot={() => setShot({ c, finish: !c.done })}
                  onUndo={() => d.saveCodis(upsert({ ...c, done: false }))}
                  onRename={(name) => d.saveCodis(upsert({ ...c, name }))}
                  onGoods={() => setGoodsId(c.id)}
                />
              ))}
            </div>
            </div>
          )}
        </>
      )}

      {codiEdit && <CodiEdit codi={codiEdit} d={d} onClose={() => setCodiEdit(null)} />}
      {goodsCodi && <CodiGoods c={goodsCodi} list={todo.filter((x) => (x.shootDate || "") === (goodsCodi.shootDate || ""))} d={d} onMove={setGoodsId} onClose={() => setGoodsId("")} />}
      {shot && (
        <ShotSheet
          c={shot.c}
          d={d}
          finish={shot.finish}
          onClose={() => setShot(null)}
          onSave={async (cols) => {
            if (shot.finish) {
              await finishShot(shot.c, cols);
              setCodiTab("done");
            } else await d.saveCodis(upsert({ ...shot.c, colors: cols }));
            setShot(null);
          }}
        />
      )}
      {show && <Viewer slides={show.slides} footer={show.footer} onClose={() => setShow(null)} />}
    </div>
  );
}

// 서버가 멈췄을 때 저장 못 하고 남은 변경 — 새로고침한 뒤에도 살린다 (12/23, lib/unsaved)
const SAVE_KEYS = ["shoot_items", "shoot_codis", "shoot_refs", "sample_refusals"];
const SAVE_NAME = { shoot_items: "상품", shoot_codis: "코디", shoot_refs: "레퍼런스", sample_refusals: "샘플 거절" };
function Leftover({ d }) {
  const [list, setList] = useState(() => leftovers(SAVE_KEYS, hasPending));
  if (!list.length || !d.loaded) return null;
  const how = { shoot_items: d.saveItems, shoot_codis: d.saveCodis, shoot_refs: d.saveRefs, sample_refusals: d.saveRefusals };
  const drop = () => {
    list.forEach((x) => clearUnsaved(x.key, x.name));
    setList([]);
  };
  const keep = () => {
    list.forEach((x) => {
      adoptUnsaved(x);
      how[x.key](applyDiff(x.items));
    });
    setList([]);
  };
  const at = new Date(list[0].at);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span className="min-w-0 flex-1">
        {at.getMonth() + 1}/{at.getDate()} {String(at.getHours()).padStart(2, "0")}:{String(at.getMinutes()).padStart(2, "0")}부터 저장하지 못한 변경이 남아 있어요 — {list.map((x) => `${SAVE_NAME[x.key]} ${x.n}개`).join(" · ")}
      </span>
      <button type="button" onClick={keep} className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white">
        살려서 저장
      </button>
      <button type="button" onClick={() => window.confirm("저장하지 못한 변경을 버릴까요? 되돌릴 수 없어요.") && drop()} className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs">
        버리기
      </button>
    </div>
  );
}

export default function ShootPage({ view, online, vendors = [], onVendor, dealt, reelKit, onOther, openPages = [] }) {
  const d = useData(online);
  const saving = usePending();
  const stuck = useStuck();
  // 저장이 밀린 동안 '이 탭이 아직 보내는 중'이라고 적어 둔다
  useEffect(() => {
    if (!saving) return undefined;
    const t = setInterval(() => SAVE_KEYS.forEach(beatUnsaved), 30000);
    return () => clearInterval(t);
  }, [saving]);
  // 10/29 스타일링 창이 릴스 기획 라이브러리에서 참고 영상을 고른다 (RefClips.jsx)
  return (
    <ReelKitCtx.Provider value={reelKit || null}>
    <div>
      {/* 서버 저장이 남아 있으면 작게 (10/27 — 저장은 뒤에서 하니, 끝나기 전에 새로고침·창 닫기 하지 않게. 그땐 브라우저도 한 번 묻는다) */}
      {saving > 0 && (
        <div role="status" className="pointer-events-none fixed bottom-4 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-stone-900/85 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg md:left-auto md:right-24 md:translate-x-0">
          <Loader2 size={12} className="animate-spin" /> {stuck ? `서버가 답하지 않아 ${saving}개가 저장을 기다려요 — 저절로 다시 보내니 이 창을 닫지 마세요` : `저장 중${saving > 1 ? ` · ${saving}개` : ""}`}
        </div>
      )}
      {online && <Leftover d={d} />}
      {d.msg && (
        <p className="mb-3 flex items-center justify-between rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {d.msg}
          <button type="button" onClick={() => d.setMsg("")} aria-label="닫기">
            <X size={14} />
          </button>
        </p>
      )}
      {!d.loaded ? (
        <div className="flex h-60 items-center justify-center text-stone-300">
          <Loader2 size={20} className="animate-spin" />
        </div>
      ) : view === "refs" ? (
        <RefsView d={d} online={online} />
      ) : view === "plan" ? (
        <ShootPlan d={d} online={online} reelKit={reelKit} vendors={vendors} />
      ) : view === "days" ? (
        <ShootDays d={d} online={online} />
      ) : view === "modelRefs" ? (
        <ModelRefsPage d={d} online={online} />
      ) : view === "drop" ? (
        <DropBoard d={d} online={online} vendors={vendors} onVendor={onVendor} />
      ) : (
        <ListView d={d} online={online} vendors={vendors} onVendor={onVendor} dealt={dealt} only={view === "codis" ? "codis" : ""} onOther={onOther} openPages={openPages} />
      )}
    </div>
    </ReelKitCtx.Provider>
  );
}

