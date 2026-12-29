import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Copy, Check, X, Loader2, RotateCcw, Info, Save, Undo2, Trash2, Wallet } from "lucide-react";
import { won } from "../lib/sales";
import { loadKey, changeKey, upsert, remove, FIELD } from "../lib/shoot";
import { newId } from "../lib/id";
import { Tab } from "./ui";
import SoSaved from "./SoSaved";
import { dayKey } from "../lib/journal";
import { fileToCsv, fileFromDrop } from "../lib/tabular";
import { parseOrder, findPrice, memoryKey, soLines, splitName, sameVendor, SO_TYPES, misongFor, misongOpt, orderKey, orderStamp, stampLabel, diffOrder, splitOpt, joinOpt, colorKey, vendorColors, colorMatch, optSize, sizeKey, vendorSizes, isFreeSize, misongOnlyRow, MISONG_OLD_DAYS } from "../lib/soOrder";
import { flowBoard, creditBoard, balanceRuns } from "../lib/pending";
import { todayISO } from "../lib/calc";
import { displayName } from "../lib/stock";
import { RESTOCK_CONF, DEFAULT_RESTOCK, restockFor, missingRestock, saleKey } from "../lib/restock";
import SoRestock from "./SoRestock";
import SoPendingSide from "./SoPendingSide";
import SoInbox from "./SoInbox";
import { SoRunBar, SoPlusBar } from "./SoRun";
import { WATCH_KEY, watchHit } from "../lib/supplyWatch";
import { SOLDOUT_KEY, bizDay, soldoutOf, soldoutText, cutPaid, keepOf, paidUsed, nightDays, markSoldout, clearSoldout } from "../lib/soSoldout";
import { useLiveKey } from "../lib/useLiveKey";

/**
 * 돈 › 매입 › SO+ 발주 변환 (lib/soOrder.js 머리말).
 * 이지어드민 발주 엑셀 → 줄마다 한 장 단가를 채워서 → SO+ '엑셀 붙여넣기' 칸 모양으로 복사.
 * 만들던 발주는 이 기기에 남는다(poclo_so_draft). 직접 고친 단가·매장명은 복사할 때 settings so_prices {prices, stores} 에 기억한다.
 */

const DRAFT = "poclo_so_draft";
const MEMORY = "so_prices";
const INDEX = "so_orders"; // 저장한 발주 목록(요약) — 한 발주 전체는 'so_order_<id>'
const VIEW = "poclo_so_view";
const SIDE = "poclo_so_side";
const readDraft = () => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) || "null");
    if (!d?.rows) return d;
    // 10/6 전에 만든 발주 — 도매 상품명에 붙은 위치·매장을 뗀다
    return {
      ...d,
      rows: d.rows.map((r) => {
        if (r.rawName != null) return r;
        const sp = splitName(r.name);
        return { ...r, rawName: r.name, name: sp.name, place: sp.place, parsedStore: sp.store };
      }),
    };
  } catch {
    return null;
  }
};

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const t = document.createElement("textarea");
      t.value = text;
      t.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand("copy");
      t.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

const FROM_TONE = {
  ledger: "text-emerald-700",
  pricing: "text-stone-500",
  memory: "text-sky-700",
};

/** 입금 (11/3) — 대납(삼촌이 현금) / 온라인 입금(우리가 이체). 온라인 입금만 메모에 남는다 */
const me = () => {
  try {
    return { sewon: "세원", jiwon: "지원" }[localStorage.getItem("poclo_journal_me")] || "";
  } catch {
    return "";
  }
};

function PayChip({ value, onChange }) {
  const opts = [
    ["cash", "대납"],
    ["online", "온라인 입금"],
  ];
  return (
    <span className="inline-flex overflow-hidden rounded-full border border-stone-200">
      {opts.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(value === k ? null : k)}
          className={
            "px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap " +
            (value === k ? (k === "cash" ? "bg-stone-900 text-white" : "bg-sky-700 text-white") : "bg-white text-stone-400 hover:text-stone-700")
          }
        >
          {label}
        </button>
      ))}
    </span>
  );
}

function MissChip({ value, onChange }) {
  const opts = [
    ["yes", "미송 가능"],
    ["no", "미송 X"],
  ];
  return (
    <span className="inline-flex overflow-hidden rounded-full border border-stone-200">
      {opts.map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(value === k ? null : k)}
          className={
            "px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap " +
            (value === k ? (k === "yes" ? "bg-stone-900 text-white" : "bg-rose-700 text-white") : "bg-white text-stone-400 hover:text-stone-700")
          }
        >
          {label}
        </button>
      ))}
    </span>
  );
}

// 저절로 뺀 줄의 이유 · 목록에서도 푸는 단추 (12/30)
const offWhy = (r) => (r.so?.drop || r.so?.paid ? soldoutText(r.so.drop || r.so.paid.x, r.so.paid?.n) : "저장할 때 이미 결제한 장수로 뺀 줄이에요");
const okLabel = (r) => (r.so.drop ? "이제 가능" : "결제 표시 지우기");
const okTitle = (r) => (r.so.drop ? "품절·날짜 표시를 지우고 다음 발주부터도 넣어요 (이미 결제한 장수는 계속 빼 드려요)" : "이미 받았거나 결제를 취소했을 때 — 앞으로 이 장수를 안 빼요");

/** 품절 목록에 걸렸는데 안 뺀 줄의 노란 표시 (12/30) — 날짜가 애매한 답 · 비슷한 옵션 · 되살렸거나 저장한 뒤 온 답 */
function SoldoutNote({ r, onDrop }) {
  const so = r.so;
  if (!so || (!so.drop && r.qty <= 0)) return null;
  const x = so.drop || so.ask || so.near[0];
  if (!x) return null;
  return (
    <div className="mt-0.5 w-fit rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold whitespace-normal text-amber-900">
      {so.drop ? (
        <>
          {soldoutText(x)} — 이 발주엔 넣은 채로 뒀어요
          <button type="button" onClick={onDrop} className="ml-1 underline decoration-dotted">
            빼기
          </button>
        </>
      ) : so.ask ? (
        <>{soldoutText(x)} — 언제 되는지 애매해서 안 뺐어요</>
      ) : (
        <>
          비슷한 옵션이 막혀 있어요: {x.name} {x.option} · {soldoutText(x)} — 똑같지 않아서 안 뺐어요
        </>
      )}
    </div>
  );
}

const squashKey = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();
const storeKey = (r) => squashKey(r.store || r.vendor);
const nameKey = (r) => storeKey(r) + "|" + squashKey(String(r.name || "").replace(/\s*\([^)]*\)\s*$/, ""));

// 색상 칸 폭 = 글자 폭(한글 1em · 그 밖 0.6em) — 칸이 글자보다 넓으면 '[ 아이보리 ]' 처럼 빈칸이 생긴다
const optWidth = (s) => Math.max(2, [...String(s || "")].reduce((w, c) => w + (/[가-힣ㄱ-ㅎ]/.test(c) ? 1 : 0.6), 0));

export default function SoOrderPage({ tx, vendors, pricing, online, onOpenTx }) {
  const [draft, setDraft] = useState(readDraft);
  // 옆 '미송 · 매입금' 칸 (11/29 세원) — 열어 둔 채로 두면 다음에도 열려 있다(기기마다)
  const [side, setSide] = useState(() => {
    try {
      return { open: localStorage.getItem(SIDE) === "1", tab: "pending", n: 0 };
    } catch {
      return { open: false, tab: "pending", n: 0 };
    }
  });
  const [memory, setMemory] = useState({});
  const [stores, setStores] = useState({}); // 제조사 → 지난번 적은 매장명
  const [colors, setColors] = useState({}); // '제조사|도매 상품|원래 색' → 거래처가 부르는 색 (10/13)
  const [sizes, setSizes] = useState({}); // '제조사|도매 상품|원래 사이즈(free)' → 거래처 사이즈 (11/25 노마드 Free → M)
  const [shootItems, setShootItems] = useState([]); // 신상 관리 상품 — 거래처 색상과 맞춰 보기 (10/13)
  const [soldout, setSoldout] = useState({ items: [] }); // 12/30 거래처 품절 · 나중에 되는 옵션(settings so_soldout, lib/soSoldout)
  const [watch, setWatch] = useState([]); // 12/4 품절·대체 확인할 상품(settings supply_watch)
  // 오늘출발 여유분 (11/8) — 옵션별 판매(settings opt_sales) · 재고(settings stock) · 계산 설정(이 기기)
  const [optSales, setOptSales] = useState(null);
  const [stockData, setStockData] = useState(null);
  const [restockConf, setRestockConfState] = useState(() => {
    try {
      return { ...DEFAULT_RESTOCK, ...JSON.parse(localStorage.getItem(RESTOCK_CONF) || "{}") };
    } catch {
      return DEFAULT_RESTOCK;
    }
  });
  const setRestockConf = (c) => {
    setRestockConfState(c);
    try {
      localStorage.setItem(RESTOCK_CONF, JSON.stringify(c));
    } catch {
      /* 기억 못 해도 된다 */
    }
  };
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [copied, setCopied] = useState("");
  const [allMemo, setAllMemo] = useState("");
  const file = useRef(null);
  const [runSig, setRunSig] = useState(""); // [발주 시작] 일이 넘어갈 때마다 바뀜 → '밤 자동 발주 파일' 칸 다시 읽기 (12/9)
  const [view, setViewState] = useState(() => {
    try {
      return localStorage.getItem(VIEW) || "make";
    } catch {
      return "make";
    }
  });
  const setView = (v) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW, v);
    } catch {
      /* 기억 못 해도 된다 */
    }
  };
  const [saved, setSaved] = useState([]);
  const [savedLoaded, setSavedLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    try {
      if (draft) localStorage.setItem(DRAFT, JSON.stringify(draft));
      else localStorage.removeItem(DRAFT);
    } catch {
      /* 이 기기에 못 남겨도 화면은 돈다 */
    }
  }, [draft]);

  const loadMemory = useCallback(async () => {
    try {
      const m = await loadKey(MEMORY, online, { prices: {} });
      setMemory(m.prices || {});
      setStores(m.stores || {});
      setColors(m.colors || {});
      setSizes(m.sizes || {});
    } catch {
      /* 기억한 단가 없이도 된다 */
    }
    try {
      setShootItems((await loadKey("shoot_items", online, { items: [] })).items || []);
    } catch {
      /* 신상 관리 없이도 된다 — 색상 비교만 빠진다 */
    }
    try {
      setWatch((await loadKey(WATCH_KEY, online, { items: [] })).items || []); // 12/4 품절·대체 확인할 상품(lib/supplyWatch)
    } catch {
      /* 없으면 표시만 빠진다 */
    }
    try {
      setSoldout(await loadKey(SOLDOUT_KEY, online, { items: [] }));
    } catch {
      setMsg("품절 목록을 못 읽어서 품절 상품을 저절로 못 뺐어요. 새로고침해 주세요.");
    }
    try {
      const [s, st] = await Promise.all([loadKey("opt_sales", online, null), loadKey("stock", online, null)]);
      setOptSales(s?.byDay ? s : null);
      setStockData(st || null);
    } catch {
      /* 판매·재고 없이도 된다 — 오늘출발 여유분만 빠진다 */
    }
  }, [online]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    loadMemory();
  }, [loadMemory]);
  // 파일을 연 뒤에 목록이 바뀌어도(사무실 PC가 새로 읽음 · 다른 사람이 누름) 바로 반영
  useLiveKey([SOLDOUT_KEY], online, (_k, v) => setSoldout(v || { items: [] }), { items: [] });
  const loadSaved = useCallback(async () => {
    try {
      setSaved((await loadKey(INDEX, online)).items || []);
    } catch {
      /* 목록을 못 읽어도 만들기는 된다 */
    } finally {
      setSavedLoaded(true);
    }
  }, [online]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    loadSaved();
  }, [loadSaved]);

  // 매장명: 직접 고친 값 → 괄호 안 매장명(지난번에 고쳐 둔 이름이 있으면 그것, 키 '@괄호 이름') → 지난번 그 제조사에 적은 매장명 → 제조사
  const autoStore = useCallback((r) => (r.parsedStore ? stores["@" + r.parsedStore] || r.parsedStore : stores[r.vendor] || r.vendor), [stores]);
  // 매장 위치 (10/6 세원: "매장명 밑에 해당 거래처 매장 위치, 복사 내용엔 안 들어가게") — 돈 › 거래처 주소 → 없으면 이지어드민 괄호 위치. 화면에만.
  const addrOf = useCallback((store) => (vendors || []).find((v) => v.address && sameVendor(v.name, store))?.address || "", [vendors]);
  const vname = useMemo(() => Object.fromEntries((vendors || []).map((v) => [v.id, v.name])), [vendors]);
  const soToday = bizDay(); // 자정~새벽 5시는 전날 밤 발주
  const withStore = useMemo(
    () =>
      (draft?.rows || []).map((r) => {
        const store = r.storeEdit || autoStore(r);
        // 색상: 직접 고친 색 → 지난번 그 상품·색에 고친 색 → 원래 색. 원래 옵션은 optionFile 로 남긴다(2차 발주 비교·미송 맞추기)
        const o = splitOpt(r.option);
        const remembered = colors[colorKey(r, o.color)];
        const color = r.colorEdit ?? remembered ?? o.color;
        // 신상 관리에 적힌 거래처 색상과 비교 — 없는 색이면 노랗게 + 거래처 색상 칩
        const vc = vendorColors(r, shootItems, vname);
        const colorOk = vc ? colorMatch(color, vc.list) : null;
        // 사이즈 (11/25 세원: 노마드 M,L 인데 우리는 M 을 Free 로 팔아 — SO+ 엔 거래처 사이즈로) — lib/soOrder '사이즈 넣기'
        // 직접 고른 사이즈 → 기억한 사이즈 → 신상 관리 실측이 한 사이즈뿐이면 그것 → 원래 그대로. 거래처 사이즈가 여럿인데 모르면 sizeNeed(복사 막힘)
        const sizeOrig = optSize(r.option);
        const vs = isFreeSize(sizeOrig) ? vendorSizes(r, shootItems, vname) : null;
        const sizeMem = sizes[sizeKey(r, sizeOrig)];
        const measured = vs?.measured.length === 1 ? vs.measured[0] : null;
        const sizeNow = r.sizeEdit ?? sizeMem ?? measured ?? sizeOrig;
        const sizeAuto = r.sizeEdit != null ? "" : sizeMem != null ? "memory" : measured ? "measure" : "";
        const sizeNeed = !!vs && r.sizeEdit == null && sizeMem == null && !measured;
        return {
          ...r,
          store,
          addr: addrOf(store) || r.place || "",
          optionFile: r.option,
          option: joinOpt({ ...o, color, rest: sizeNow ? `-${sizeNow}` : "" }),
          colorFrom: color !== o.color ? o.color : "",
          colorAuto: r.colorEdit == null && !!remembered,
          vc,
          colorOk,
          sizeOrig,
          sizeNow,
          sizeAuto,
          sizeNeed,
          vs,
        };
      }),
    [draft?.rows, autoStore, addrOf, colors, sizes, shootItems, vname],
  );

  // 줄마다 찾은 단가 — 장끼·판매가 목록이 바뀌면 다시 찾는다(직접 고친 값은 그대로)
  const found = useMemo(() => {
    const src = { tx, vendors, pricing, memory };
    return Object.fromEntries(withStore.map((r) => [r.id, findPrice(r, src)]));
  }, [withStore, tx, vendors, pricing, memory]);

  // 남은 미송 (돈 › 미송·매입금 과 같은 계산)
  const misong = useMemo(() => {
    // 같은 날 앞 차수 발주가 이미 쓴 미송은 빼고 (draft.misBefore — 2차·3차 발주)
    const before = draft?.misBefore || {};
    return flowBoard(tx || [], (id) => vname[id] || "", "pending")
      .groups.flatMap((g) => g.lines)
      .map((l) => ({ ...l, left: l.left - (before[l.key] || 0) }))
      .filter((l) => l.left > 0);
  }, [tx, vname, draft?.misBefore]);

  const priced = useMemo(
    () =>
      withStore.map((r) => {
        let f = found[r.id] || {};
        // 오늘출발 여유분으로 새로 넣은 줄(11/8)은 장끼·판매가 목록에 없으면 넥스트팩 원가·판매가 목록 공급가(priceHint)
        if (!(f.price > 0) && r.priceHint > 0) f = { price: r.priceHint, from: "pricing", note: "재고 원가·판매가 목록", alt: "" };
        const price = r.manual != null ? r.manual : f.price;
        return { ...r, price: price > 0 ? price : null, auto: f, so: soldoutOf(r, soldout.items, soToday) };
      }),
    [withStore, found, soldout.items, soToday],
  );
  // 거래처 품절 · 나중에 되는 옵션 (12/30 세원: "품절이라고 뜨는 상품들 발주 변환에서 걸러줘 · 월밤이면 자동으로 빠지게") — lib/soSoldout
  // draft.rows 를 고치지 않고 볼 때마다 계산한다 → 파일·붙여넣기·'빼기 취소'·나중에 바뀐 목록이 다 같이 반영된다.
  // soKeep {줄 id: 인정할 결제 장수} = 사람이 되살린 줄(0) · 저장한 줄(그때 값) — 이 줄은 저절로 안 뺀다.
  const soKeep = draft?.soKeep;
  const soBefore = draft?.soBefore;
  const soDropped = useMemo(() => priced.filter((r) => !r.off && r.so?.drop && soKeep?.[r.id] == null), [priced, soKeep]);
  // × 로 뺀 줄 (10/12 세원: "x 누르면 바로 없어지지 말고 맨 밑으로 내려갔다가 다시 살릴 수 있게, 최종적으로 확인할 때 지울 수 있게")
  // — 표 맨 아래 '뺀 줄'로 내려가고 복사·합계·미송·저장에서 빠진다. 되살리기 / 지우기(진짜로)
  const vendorAddr = useCallback((id) => (vendors || []).find((v) => v.id === id)?.address || "", [vendors]);
  const misOffKeys = draft?.misOff;
  const misStores = draft?.misStore;
  const { rows, misOffRows, soPaidOff } = useMemo(() => {
    const list = priced.filter((r) => !r.off && !soDropped.includes(r));
    // 같은 매장끼리 붙여서 (10/11 세원: "같은 거래처에서 같은 상품 다른 옵션이든 그냥 같은 거래처이면 바로 아래 보여주게")
    // 매장은 처음 나온 순서, 매장 안에서는 같은 상품끼리(처음 나온 순서), 나머지는 원래 순서. 복사 글도 이 순서
    const first = new Map();
    list.forEach((r, i) => {
      if (!first.has(storeKey(r))) first.set(storeKey(r), i);
      if (!first.has(nameKey(r))) first.set(nameKey(r), i);
    });
    const sorted = list
      .map((r, i) => ({ r, i }))
      .sort((a, b) => first.get(storeKey(a.r)) - first.get(storeKey(b.r)) || first.get(nameKey(a.r)) - first.get(nameKey(b.r)) || a.i - b.i)
      .map((x) => x.r);

    // 남은 미송 빼기 (10/11 세원: "발주 7장인데 미송 3개 빼서 4개 추가로 넣어야 하는 상황 — 저절로") — lib/soOrder.misongFor
    // 같은 상품·같은 색상·사이즈면 저절로 뺀다(misongOff 면 안 뺌), 옵션이 다르면 알려만 주고 '빼기'(misongForce)로.
    const left = new Map(misong.map((l) => [l.key, l.left]));
    const usedBy = new Map(); // 미송 줄 → 쓴 발주 줄
    const out = sorted.map((r) => {
      const m = misongFor(r, misong);
      const forced = m.loose.filter((l) => (r.misongForce || []).includes(l.key));
      const take = r.misongOff ? [] : [...m.exact, ...forced];
      // 살 장수 = 밀린 주문(파일) + 오늘출발 여유분(11/8, r.extra) — 남은 미송은 둘을 합친 데서 뺀다
      // ⭐ 11/15 세원: 남은 미송은 필요한 만큼이 아니라 **전부** 받아 온다("미송 23장 받기 … 그래야 삼촌이 다 받아오고 나머지 9장을 오늘배송으로").
      //   요청 14 · 미송 23 → 새로 사는 것 0 · '미송 23장 받기(결제함)/ 총 23장', 남는 9장은 재고(오늘출발)로.
      const need = r.qty + (r.extra || 0);
      let used = 0;
      const from = [];
      for (const l of take) {
        const can = left.get(l.key) || 0;
        if (can <= 0) continue;
        left.set(l.key, 0);
        used += can;
        from.push({ key: l.key, name: l.name, qty: can, date: l.lastDate });
        usedBy.set(l.key, r.id);
      }
      return { ...r, want: need, wantOrder: r.qty, qty: Math.max(0, need - used), misUsed: used, misSpare: Math.max(0, used - need), misFrom: from, misExact: m.exact, misLoose: m.loose };
    });
    // 옵션이 다른 미송은 아직 남았고 다른 줄이 안 쓴 것만 알려 준다
    // 넥스트팩에서 이미 결제한 미송(12/30) — 장부 미송이 덜 적혔으면 모자란 만큼만 더 뺀다(두 번 안 뺌). 다 빠진 줄은 '뺀 줄'로
    const cut = cutPaid(out, { keep: soKeep || {}, before: soBefore || {} });
    const paidOff = cut.filter((r) => r.soCut > 0 && r.qty <= 0 && !r.misUsed);
    const done = cut.filter((r) => !paidOff.includes(r)).map((r) => ({ ...r, misHint: r.misLoose.filter((l) => !usedBy.has(l.key) && (left.get(l.key) || 0) > 0 && !(r.misongForce || []).includes(l.key)) }));

    // 발주 줄이 안 쓴 남은 미송 → '미송만 받을 줄' (11/26 세원: "발주가 없어도 주문 건으로 뜨게 — 미송 건은") — lib/soOrder.misongOnlyRow
    // 매장명 = 직접 고친 이름 → 같은 거래처 발주 줄의 매장명 → 매입 장부 거래처 이름. 같은 매장 발주 줄 바로 뒤에 붙인다
    const today = dayKey();
    const offSet = new Set(misOffKeys || []);
    const extra = misong
      .filter((l) => (left.get(l.key) || 0) > 0)
      .map((l) => {
        const near = [...done, ...paidOff, ...soDropped].find((r) => sameVendor(l.vendor, r.store || r.vendor) || sameVendor(l.vendor, r.vendor));
        const store = (misStores || {})[l.vendor] || near?.store || l.vendor;
        return misongOnlyRow({ ...l, left: left.get(l.key) }, { store, addr: near?.addr || addrOf(store) || vendorAddr(l.vendorId), today });
      });
    const on = extra.filter((r) => !offSet.has(r.misKey));
    const placed = new Set();
    const merged = [];
    done.forEach((r, i) => {
      merged.push(r);
      const k = storeKey(r);
      if (i + 1 < done.length && storeKey(done[i + 1]) === k) return;
      for (const m of on) {
        if (placed.has(m.id) || storeKey(m) !== k) continue;
        merged.push(m);
        placed.add(m.id);
      }
    });
    const rest = on.filter((m) => !placed.has(m.id)).sort((a, b) => storeKey(a).localeCompare(storeKey(b), "ko") || a.name.localeCompare(b.name, "ko"));
    const misKeys = new Set(on.map((m) => m.misKey));
    return {
      // 옵션이 다른 미송이 아래 '미송 받기' 줄로 들어갔으면 힌트에 표시(이 줄로 합칠 수도 있게 '빼기'는 그대로)
      rows: [...merged, ...rest].map((r) => (r.misOnly ? r : { ...r, misHint: r.misHint.map((l) => (misKeys.has(l.key) ? { ...l, ownRow: true } : l)) })),
      misOffRows: extra.filter((r) => offSet.has(r.misKey)),
      soPaidOff: paidOff.map((r) => ({ ...r, qty: r.wantOrder })),
    };
  }, [priced, soDropped, soKeep, soBefore, misong, misOffKeys, misStores, addrOf, vendorAddr]);
  // 저절로 뺀 줄(품절·나중·이미 결제) 먼저, 그 아래 사람이 뺀 줄
  const autoOff = useMemo(() => [...soDropped, ...soPaidOff], [soDropped, soPaidOff]);
  const offRows = useMemo(() => [...autoOff, ...priced.filter((r) => r.off)], [autoOff, priced]);
  const setKeep = (id, v) =>
    setDraft((d) => {
      const next = { ...(d.soKeep || {}) };
      if (v == null) delete next[id];
      else next[id] = v;
      return { ...d, soKeep: next };
    });
  // 되살리기 — 이 발주에서만. 목록에 걸린 줄이면 다시 저절로 안 빠지게 표시를 남긴다
  const bringBack = (r) => {
    if (r.off) patchRow(r.id, { off: false });
    if (r.so?.drop || autoOff.includes(r)) setKeep(r.id, 0);
  };
  const saveSoldout = async (change, id) => {
    try {
      setSoldout(await changeKey(SOLDOUT_KEY, online, change, { items: [] }));
      if (id) setKeep(id, null);
    } catch (e) {
      setMsg(e.message || "품절 표시를 저장하지 못했어요.");
    }
  };
  const mark = (r, kind, until) => saveSoldout(markSoldout(r, kind, until, { by: me(), today: soToday, at: new Date().toISOString() }), r.id);
  // [이제 가능] — 품절·날짜를 푼다(결제한 장수는 그대로 빼 준다). 결제 때문에만 빠진 줄은 그 장수를 지운다
  const nowOk = (r) => saveSoldout(clearSoldout(r.so.hits.filter((x) => !x.off || !r.so.drop).map((x) => x.id), { by: me(), today: soToday, at: new Date().toISOString(), paid: !r.so.drop }), r.id);
  const misRows = rows.filter((r) => r.misOnly);
  const setMisOff = (keys, off) =>
    setDraft((d) => {
      const cur = new Set(d.misOff || []);
      for (const k of keys) {
        if (off) cur.add(k);
        else cur.delete(k);
      }
      return { ...d, misOff: [...cur] };
    });
  const setMisStore = (vendor, value) => setDraft((d) => ({ ...d, misStore: { ...(d.misStore || {}), [vendor]: value.trim() || undefined } }));
  const dropRows = (ids) => setDraft((d) => ({ ...d, rows: d.rows.filter((x) => !ids.includes(x.id)) }));

  // 오늘출발 여유분 (11/8, lib/restock.js) — 발주 줄마다 + 파일에 없는데 재고가 다 나간 잘 팔리는 옵션
  const restockItems = useMemo(() => {
    if (!optSales) return [];
    const src = { sales: optSales, stock: stockData, pricing, conf: restockConf };
    const fileItems = rows.filter((r) => !r.misOnly && !r.so?.drop).map((r) => {
      const opt = r.optionFile || r.option;
      const x = restockFor(src, r.shopName || r.name, opt);
      return { ...x, id: r.id, kind: r.restock && !r.wantOrder ? "new" : "file", name: displayName(r.shopName) || r.name, option: opt.replace(/^\[|\]$/g, ""), extra: r.extra || 0, order: r.wantOrder, canAdd: true };
    });
    const inFile = new Set(withStore.map((r) => saleKey(optSales, r)).filter(Boolean));
    // 품절 · 나중에 되는 옵션은 여유분으로도 안 권한다 (12/30)
    const missing = missingRestock(src, inFile).filter((x) => !soldoutOf(x.row || { vendor: "", name: "" }, soldout.items, soToday)?.drop).map((x) => ({ ...x, id: `rs-${x.key}`, kind: "new", name: displayName(x.name), extra: 0, order: 0, canAdd: !!x.row }));
    return [...fileItems, ...missing];
  }, [optSales, stockData, pricing, restockConf, rows, withStore, soldout.items, soToday]);
  const addRestock = (list) =>
    setDraft((d) => {
      let next = d.rows;
      for (const x of list) {
        if (next.some((r) => r.id === x.id)) next = next.map((r) => (r.id === x.id ? { ...r, extra: x.add, off: false } : r));
        else if (x.row) next = [...next, { ...x.row, id: x.id, qty: 0, extra: x.add, miss: null, manual: null, restock: true }];
      }
      return { ...d, rows: next };
    });
  const removeRestock = (x) => setDraft((d) => ({ ...d, rows: d.rows.flatMap((r) => (r.id !== x.id ? [r] : r.restock && !r.qty ? [] : [{ ...r, extra: 0 }])) }));

  /**
   * 파일 읽기 — 여러 개를 한 번에 넣으면 파일명 끝 시각이 늦은 것이 이번 발주, 바로 앞 것이 앞 차수.
   * 하나만 넣으면 저장한 발주 중 같은 요청일 · 더 이른 시각의 것을 찾아 앞 차수로 본다(diffOrder).
   */
  const read = async (input) => {
    const files = (Array.isArray(input) ? input : [input]).filter(Boolean);
    if (!files.length) return;
    setBusy(true);
    setMsg("");
    try {
      const parsed = [];
      for (const f of files) {
        const order = parseOrder(await fileToCsv(f));
        if (!order) throw new Error(`${f.name || "파일"} — 이지어드민 발주 파일 모양이 아니에요('제조사 · 공급처상품명' 머리 줄을 못 찾았어요).`);
        parsed.push({ f, order, stamp: orderStamp(f.name, order.title) });
      }
      parsed.sort((a, b) => a.stamp.localeCompare(b.stamp));
      const cur = parsed[parsed.length - 1];
      const { order, f } = cur;
      if (!order.rows.length) throw new Error("발주 줄이 하나도 없어요. 파일을 확인해 주세요.");
      const all = order.rows.map((r) => ({ ...r, miss: null, manual: null }));

      // 앞 차수 찾기
      let base = null;
      const misBefore = {};
      const soBefore = {};
      if (parsed.length > 1) {
        const p = parsed[parsed.length - 2];
        base = { label: stampLabel(p.f.name, p.order.title), rows: p.order.rows.map((r) => ({ k: orderKey(r), q: r.qty })) };
      } else if (cur.stamp) {
        const recs = (await Promise.all(saved.map((x) => loadKey(`so_order_${x.id}`, online, null).catch(() => null)))).filter(Boolean);
        const earlier = recs
          .filter((x) => (x.reqOn || x.on) === order.on && (x.stamp || orderStamp(x.file, x.title)) && (x.stamp || orderStamp(x.file, x.title)) < cur.stamp)
          .sort((a, b) => (a.stamp || orderStamp(a.file, a.title)).localeCompare(b.stamp || orderStamp(b.file, b.title)));
        const last = earlier[earlier.length - 1];
        if (last) {
          base = {
            label: stampLabel(last.file, last.title),
            // 저장할 때 남긴 파일 줄 그대로(fileRows) — 예전 저장은 줄마다 처음 요청 수량
            rows: last.fileRows || (last.rows || []).map((r) => ({ k: orderKey({ ...r, option: r.optionFile || r.option }), q: r.qtyFrom ?? r.want ?? r.qty })),
          };
          // 앞 차수들이 쓴 미송은 이미 쓴 것
          for (const x of earlier) for (const r of x.rows || []) for (const m of r.misFrom || []) misBefore[m.key] = (misBefore[m.key] || 0) + m.qty;
          for (const x of earlier) for (const [k, n] of Object.entries(x.soUsed || {})) soBefore[k] = (soBefore[k] || 0) + n;
        }
      }
      let rows = all;
      let diff = null;
      if (base) {
        const d = diffOrder(all, base.rows);
        rows = d.rows;
        diff = { label: base.label, dropped: d.dropped.length, less: d.less, kept: d.rows, all };
      }
      setDraft({
        ...order,
        file: f.name || "붙여넣은 표",
        at: new Date().toISOString(),
        type: "주문",
        rows,
        diff,
        misBefore,
        soBefore,
        stamp: cur.stamp,
        fileRows: all.map((r) => ({ k: orderKey(r), q: r.qty })),
      });
      setCopied("");
    } catch (e) {
      setMsg(e.message || "파일을 읽지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  // 표를 복사해 Ctrl+V 해도 된다 (이지어드민 화면·엑셀에서)
  useEffect(() => {
    const onPaste = (e) => {
      if (e.target.closest?.("input, textarea, select, [contenteditable=true]")) return;
      const text = e.clipboardData?.getData("text/plain") || "";
      if (!text.includes("\t") && !text.includes(",")) return;
      const order = parseOrder(text);
      if (!order?.rows.length) return;
      e.preventDefault();
      setDraft({ ...order, file: "붙여넣은 표", at: new Date().toISOString(), type: "주문", rows: order.rows.map((r) => ({ ...r, miss: null, manual: null })) });
      setCopied("");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const patchRow = (id, p) => setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) }));
  // 매장명을 고치면 같은 제조사·같은 매장으로 읽힌 다른 줄도 같이 (디벨롭 두 줄처럼)
  const setStore = (row, value) => {
    const v = value.trim();
    const before = autoStore(row);
    setDraft((d) => ({
      ...d,
      rows: d.rows.map((x) =>
        x.id === row.id || (x.vendor === row.vendor && autoStore(x) === before && !x.storeEdit) ? { ...x, storeEdit: v && v !== autoStore(x) ? v : null } : x,
      ),
    }));
  };
  // 색 고치기 — 같은 제조사·같은 도매 상품·같은 원래 색 줄을 같이. 원래 색으로 돌리면 기억도 지운다(복사할 때)
  const setColor = (row, value) => {
    const v = value.trim();
    const orig = splitOpt(row.optionFile || row.option).color;
    if (!v) return;
    setDraft((d) => ({
      ...d,
      rows: d.rows.map((x) => (x.vendor === row.vendor && x.name === row.name && splitOpt(x.option).color === orig ? { ...x, colorEdit: v === orig ? (colors[colorKey(x, orig)] ? orig : null) : v } : x)),
    }));
  };
  // 사이즈 고르기 (11/25) — 같은 제조사·같은 도매 상품·같은 원래 사이즈 줄을 같이(색은 상관없이). 복사할 때 기억 → 다음 발주부터 저절로.
  // 원래 사이즈를 고르면 '사이즈 없이 / 그대로'로 정한 것(기억도 그렇게)
  const setSize = (row, value) => {
    const v = String(value ?? "").trim();
    const k = sizeKey(row, row.sizeOrig ?? optSize(row.optionFile || row.option));
    setDraft((d) => ({ ...d, rows: d.rows.map((x) => (sizeKey(x, optSize(x.option)) === k ? { ...x, sizeEdit: v, sizeOpen: false } : x)) }));
  };
  const diffOff = () => setDraft((d) => ({ ...d, rows: d.diff.all, diff: { ...d.diff, off: true } }));
  const diffOn = () => setDraft((d) => ({ ...d, rows: d.diff.kept, diff: { ...d.diff, off: false } }));
  const allMiss = (v) => setDraft((d) => ({ ...d, rows: d.rows.map((r) => ({ ...r, miss: v })) }));
  const allPay = (v) => setDraft((d) => ({ ...d, rows: d.rows.map((r) => ({ ...r, pay: v })) }));

  const type = draft?.type || "주문";
  // 미송으로 다 채운 줄(주문 0장)도 SO+ 에 넣는다 — 수량 0 + 메모 '미송 N장 받기(결제함)'. 삼촌이 그 매장에 들르게 (10/12 세원)
  // 단가·미송 가능/X 고르기는 새로 사는 줄(live)만
  const live = useMemo(() => rows.filter((r) => r.qty > 0), [rows]);
  const lines = useMemo(() => soLines(rows, type), [rows, type]);
  const text = lines.join("\n");
  const pieces = live.reduce((s, r) => s + r.qty, 0);
  const total = live.reduce((s, r) => s + r.qty * (r.price || 0), 0);
  const noPrice = live.filter((r) => !r.price);
  const noMiss = live.filter((r) => !r.miss);
  const noPay = live.filter((r) => !r.pay);
  // 사이즈를 모르는 줄 — 미송만 받는 0장 줄도 거래처가 사이즈를 알아야 해서 전부 (11/25)
  const noSize = rows.filter((r) => r.sizeNeed);
  const misTaken = rows.filter((r) => r.misUsed > 0 && !r.misOnly);
  const differ = rows.filter((r) => r.manual == null && r.auto?.alt);

  // 날짜별 저장 (10/6 세원: "다 끝나면 날짜별로 저장") — 날짜 기본 = 이지어드민 요청일. 복사할 때도 저절로 저장(같은 발주는 덮어씀)
  const saveOn = draft?.saveOn || draft?.on || dayKey();
  const sig = `${saveOn}|${text}`;
  const isSaved = !!draft?.savedId && draft.savedSig === sig;
  const saveOrder = async () => {
    if (!draft || !rows.length) return false;
    setSaving(true);
    try {
      const id = draft.savedId || newId("so");
      const savedAt = new Date().toISOString();
      // 저장하는 qty = SO+ 에 넣은 수량(미송 뺀 것), want = 요청 수량
      const pick = ({ auto, misExact: _e, misLoose: _l, misHint: _h, vc: _vc, colorOk: _ok, vs: _vs, sizeNeed: _sn, sizeOpen: _so, so: _sold, soPaid: _sp, ...r }) => ({ ...r, soKeep: keepOf(r), note: r.manual != null ? "직접 적음" : auto?.note || "" });
      const stores = [...new Set(rows.map((r) => r.store || r.vendor))];
      const rec = {
        id,
        on: saveOn,
        reqOn: draft.on || "",
        title: draft.title || draft.file || "발주",
        file: draft.file || "",
        stamp: draft.stamp || orderStamp(draft.file, draft.title),
        fileRows: draft.fileRows || null,
        misBefore: draft.misBefore || {},
        misOff: draft.misOff || [],
        // '미송만 받을 줄' 매장명은 품절·나중으로 뺀 줄에서 따오기도 한다(뺀 줄은 저장이 안 됨) → 지금 이름을 같이 남긴다 (12/30)
        misStore: { ...(draft.misStore || {}), ...Object.fromEntries(misRows.map((r) => [r.vendor, r.store])) },
        soBefore: draft.soBefore || {},
        soUsed: paidUsed([...rows, ...soPaidOff]),
        type,
        savedAt,
        lines: lines.length,
        pieces,
        total,
        text,
        rows: rows.map(pick),
      };
      await changeKey(`so_order_${id}`, online, () => rec, {});
      const next = await changeKey(INDEX, online, upsert({ id, on: saveOn, title: rec.title, lines: rec.lines, pieces, total, stores, savedAt }));
      setSaved(next.items || []);
      // 저장한(SO+ 에 넣은) 줄은 나중에 품절 답이 와도 저절로 안 뺀다 — 이미 들어간 발주라 표시만 한다
      setDraft((d) => ({ ...d, savedId: id, savedSig: sig, savedAt, soKeep: { ...(d.soKeep || {}), ...Object.fromEntries(rows.filter((r) => !r.misOnly).map((r) => [r.id, keepOf(r)])) } }));
      return true;
    } catch (e) {
      setMsg(e.message || "저장하지 못했어요.");
      return false;
    } finally {
      setSaving(false);
    }
  };
  const openSaved = (rec) => {
    if (draft && !isSaved && !window.confirm("만들던 발주가 저장 안 된 채 바뀌어요. 저장한 발주를 불러올까요?")) return;
    const strip = (r) => {
      // 불러올 땐 요청 수량으로 — 미송은 지금 남은 걸로 다시 뺀다(두 번 빼지 않게)
      // 오늘출발 여유분(extra)은 따로 남아 있어서 수량은 밀린 주문(wantOrder)만 — 예전 저장은 want
      const out = { ...r, qty: r.wantOrder ?? r.want ?? r.qty, option: r.optionFile || r.option };
      for (const k of ["store", "addr", "price", "note", "want", "wantOrder", "misUsed", "misSpare", "misFrom", "misExact", "misLoose", "misHint", "optionFile", "colorFrom", "colorAuto", "vc", "colorOk", "sizeOrig", "sizeNow", "sizeAuto", "sizeNeed", "vs", "soCut", "soKeep"]) delete out[k];
      return out;
    };
    setDraft({
      title: rec.title,
      on: rec.reqOn || rec.on,
      file: rec.file,
      at: rec.savedAt,
      type: rec.type || "주문",
      // 미송만 받을 줄(11/26)은 저장값을 안 쓰고 지금 남은 미송으로 다시 만든다 — 두 번 안 들어가게
      rows: rec.rows.filter((r) => !r.misOnly).map(strip),
      stamp: rec.stamp,
      fileRows: rec.fileRows,
      misBefore: rec.misBefore || {},
      misOff: rec.misOff || [],
      misStore: rec.misStore || {},
      soBefore: rec.soBefore || {},
      soKeep: Object.fromEntries(rec.rows.filter((r) => !r.misOnly).map((r) => [r.id, r.soKeep || 0])),
      savedId: rec.id,
      saveOn: rec.on,
      savedSig: `${rec.on}|${rec.text}`,
      savedAt: rec.savedAt,
    });
    setCopied("");
    setView("make");
  };
  const deleteSaved = async (id) => {
    try {
      await changeKey(`so_order_${id}`, online, () => ({}), {});
      const next = await changeKey(INDEX, online, remove(id));
      setSaved(next.items || []);
      if (draft?.savedId === id) setDraft((d) => ({ ...d, savedId: null, savedSig: null }));
    } catch (e) {
      setMsg(e.message || "지우지 못했어요.");
    }
  };

  const copy = async () => {
    if (noMiss.length || noPay.length || noSize.length) return;
    const ok = await copyText(text);
    if (!ok) {
      setMsg("복사가 막혔어요. 아래 '복사되는 내용 보기'에서 직접 골라 복사해 주세요.");
      return;
    }
    const now = new Date();
    setCopied(`${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`);
    saveOrder();
    // 직접 적은 단가는 다음 발주 때 쓰게 기억 (장끼·판매가 목록에 없는 상품용)
    const mine = rows.filter((r) => r.manual > 0);
    // 매장명 기억 — 괄호에서 읽은 이름을 고쳤으면 '@괄호 이름' → 고친 이름, 제조사 → 매장명(다음 발주에 괄호가 없어도 그 매장으로)
    const named = {};
    for (const r of rows) {
      if (!r.store || r.misOnly) continue;
      if (r.parsedStore && r.storeEdit) named["@" + r.parsedStore] = r.store;
      if (r.storeEdit || r.store !== r.vendor) named[r.vendor] = r.store;
    }
    // 고친 색 기억 — 같은 상품·같은 색이면 다음 발주부터 저절로
    const colorNew = {};
    for (const r of rows) if (r.colorEdit != null) colorNew[colorKey(r, splitOpt(r.optionFile).color)] = r.colorEdit;
    const newColors = Object.entries(colorNew).filter(([k, v]) => colors[k] !== v);
    // 고른 사이즈 · 실측으로 채운 사이즈 기억 (11/25) — 복사했으면 그 사이즈가 맞다는 뜻
    const sizeNew = {};
    for (const r of rows) if (r.sizeEdit != null || r.sizeAuto === "measure") sizeNew[sizeKey(r, r.sizeOrig)] = r.sizeNow;
    const newSizes = Object.entries(sizeNew).filter(([k, v]) => sizes[k] !== v);
    const newNames = Object.entries(named).filter(([k, v]) => (stores[k] || (k.startsWith("@") ? k.slice(1) : k)) !== v);
    if (mine.length || newNames.length || newColors.length || newSizes.length) {
      try {
        const next = await changeKey(
          MEMORY,
          online,
          (v) => ({
            ...v,
            prices: { ...(v.prices || {}), ...Object.fromEntries(mine.map((r) => [memoryKey(r), { price: r.manual, on: dayKey(), name: r.name, vendor: r.store }])) },
            stores: { ...(v.stores || {}), ...named },
            colors: { ...(v.colors || {}), ...colorNew },
            sizes: { ...(v.sizes || {}), ...sizeNew },
          }),
          { prices: {} },
        );
        setMemory(next.prices || {});
        setStores(next.stores || {});
        setColors(next.colors || {});
        setSizes(next.sizes || {});
      } catch {
        /* 기억은 못 해도 복사는 됐다 */
      }
    }
  };

  // ---- 미송 · 매입금 (11/29 세원: "so+ 발주 변환 칸에서 미송, 매입금 많이 보는데 계속 왔다갔다 봐야 돼서 불편해")
  // 매장 칸에 그 거래처 매입금·잔액을 바로 적고, 머리 단추로 돈 › 미송·매입금 화면을 오른쪽에 띄운다(SoPendingSide).
  const credits = useMemo(
    () => new Map(creditBoard(tx || [], (id) => vname[id] || "", todayISO()).open.map((v) => [v.vendorId, v])),
    [tx, vname],
  );
  const balances = useMemo(() => {
    const m = new Map();
    for (const [id, runs] of balanceRuns(tx || [])) {
      const v = runs.at(-1)?.after || 0;
      if (v) m.set(id, v);
    }
    return m;
  }, [tx]);
  // 발주 줄 → 매입 장부 거래처 id. SO+ 매장명으로 먼저 찾고, 없으면 제조사 이름으로(제조사는 우리 머리말일 때가 있어서)
  const idsOf = useCallback(
    (r) => {
      if (r.vendorId) return [r.vendorId];
      const vs = vendors || [];
      let hit = r.store ? vs.filter((v) => sameVendor(v.name, r.store)) : [];
      if (!hit.length && r.vendor) hit = vs.filter((v) => sameVendor(v.name, r.vendor));
      return hit.map((v) => v.id);
    },
    [vendors],
  );
  // 이번 발주 매장 = 발주 줄 + 미송만 받을 줄의 거래처(삼촌이 들르는 곳). 발주를 안 넣었으면 비움(옆 칸은 전체)
  const orderIds = useMemo(() => {
    const ids = new Set();
    if (draft) for (const r of rows) for (const id of idsOf(r)) ids.add(id);
    return ids;
  }, [draft, rows, idsOf]);
  const moneyOf = (group) => {
    const ids = [...new Set(group.flatMap(idsOf))];
    const many = ids.length > 1;
    const out = [];
    for (const id of ids) {
      const c = credits.get(id);
      const b = balances.get(id);
      const who = many ? `${vname[id] || ""} ` : "";
      if (c) out.push({ id: "c" + id, kind: "credit", who, c });
      if (b) out.push({ id: "b" + id, kind: "bal", who, b });
    }
    return out;
  };
  const openSide = (tab) => {
    setSide((v) => ({ open: true, tab: tab || v.tab, n: v.n + 1 }));
    try {
      localStorage.setItem(SIDE, "1");
    } catch {
      /* 기억 못 해도 된다 */
    }
  };
  const closeSide = useCallback(() => {
    setSide((v) => ({ ...v, open: false }));
    try {
      localStorage.setItem(SIDE, "0");
    } catch {
      /* 기억 못 해도 된다 */
    }
  }, []);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const fs = [...(e.dataTransfer?.files || [])];
        read(fs.length > 1 ? fs : fileFromDrop(e.dataTransfer));
      }}
    >
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-stone-900">SO+ 발주 변환</h2>
          <p className="mt-0.5 text-sm text-stone-500">이지어드민 발주 엑셀을 넣으면 한 장 단가까지 채워서 SO+ '엑셀 붙여넣기' 칸 모양으로 복사해요. 수량 × 단가는 SO+ 가 곱해요.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (side.open ? closeSide() : openSide())}
            title="돈 › 미송·매입금 화면을 오른쪽에 띄워요 — 화면을 옮기지 않고 같이 봐요"
            className={
              "flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm font-semibold " +
              (side.open ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-stone-200 bg-white text-stone-700 hover:border-emerald-300 hover:text-emerald-800")
            }
          >
            <Wallet size={14} /> 미송 · 매입금 {side.open ? "닫기" : "보기"}
          </button>
          {draft && view === "make" && (
            <button
              type="button"
              onClick={() => (isSaved || window.confirm("지금 발주가 저장 안 됐어요. 비우고 새로 넣을까요?")) && setDraft(null)}
              className="flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-600 hover:border-rose-300 hover:text-rose-800"
            >
              <RotateCcw size={14} /> 새 발주 넣기
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="mb-3 flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {msg}
          <button type="button" onClick={() => setMsg("")} aria-label="닫기">
            <X size={14} />
          </button>
        </div>
      )}

      <div className="mb-3 flex gap-1 rounded-xl bg-stone-100 p-1">
        <Tab active={view === "make"} onClick={() => setView("make")}>
          발주 만들기
        </Tab>
        <Tab active={view === "saved"} onClick={() => setView("saved")}>
          저장한 발주 <span className="text-stone-400">{saved.length}</span>
        </Tab>
      </div>

      {/* 12/2 밤 자동 발주 파일 — 사무실 PC(ez_order.py)가 받아 둔 전표 엑셀. 불러오기 = 끌어다 놓은 것과 같음 */}
      {/* 12/2 세원 — 발주 버튼(사무실 PC 가 이지오토부터 이 칸까지) · components/SoRun.jsx */}
      {view === "make" && <SoRunBar online={online} onJob={setRunSig} />}
      {view === "make" && <SoInbox online={online} refresh={runSig} onFile={(f) => read([f])} confirmReplace={() => !draft || isSaved || window.confirm("지금 발주가 저장 안 됐어요. 비우고 이 파일을 넣을까요?")} />}

      {view === "saved" ? (
        <SoSaved items={saved} loaded={savedLoaded} online={online} onLoad={openSaved} onDelete={deleteSaved} copyText={copyText} />
      ) : !draft ? (
        <button
          type="button"
          onClick={() => file.current?.click()}
          className={
            "flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-14 text-center transition " +
            (drag ? "border-rose-400 bg-rose-50/60" : "border-stone-300 bg-white hover:border-rose-300")
          }
        >
          {busy ? <Loader2 size={28} className="animate-spin text-stone-400" /> : <FileSpreadsheet size={30} className="text-emerald-600" />}
          <span className="font-semibold text-stone-900">이지어드민 발주 엑셀 넣기</span>
          <span className="text-sm text-stone-500">끌어다 놓거나 눌러서 고르기 · request_stock_….xls · xlsx · csv · 표를 복사해 Ctrl+V 도 돼요</span>
        </button>
      ) : (
        <>
          {/* 발주 머리 */}
          <div className="mb-3 rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-semibold text-stone-900">{draft.title || draft.file}</div>
                <div className="text-xs text-stone-400">
                  {draft.on && `요청일 ${draft.on} · `}
                  {draft.file}
                </div>
              </div>
              <div className="text-right text-sm text-stone-600 tabular-nums">
                {lines.length}줄 · 총 {pieces}장 · 단가 합 <b className="text-stone-900">₩{won(total)}</b>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-1.5 text-stone-500">
                타입
                <select value={type} onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value }))} className={FIELD + " w-auto py-1.5"}>
                  {SO_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <input value={allMemo} onChange={(e) => setAllMemo(e.target.value)} placeholder="메모 — 예: 색상 바뀌면 전화 주세요" className={FIELD + " min-w-0 flex-1 py-1.5"} />
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, rows: d.rows.map((r) => ({ ...r, memo: allMemo })) }))}
                  className="shrink-0 rounded-lg border border-stone-200 px-3 py-1.5 text-stone-700 hover:border-rose-300"
                >
                  전체 적용
                </button>
              </span>
            </div>
          </div>

          {/* 앞 차수와 겹치는 줄 뺌 (10/11) */}
          {draft.diff && (
            <div className={"rounded-xl border px-4 py-3 text-sm " + (draft.diff.off ? "border-stone-200 bg-stone-50 text-stone-600" : "border-emerald-200 bg-emerald-50/70 text-emerald-900")}>
              {draft.diff.off ? (
                <span>
                  {draft.diff.label} 발주와 겹치는 줄도 전부 보여요.
                  <button type="button" onClick={diffOn} className="ml-2 font-semibold text-emerald-700 underline decoration-dotted">
                    다시 빼기
                  </button>
                </span>
              ) : (
                <>
                  <span className="font-semibold">{draft.diff.label} 발주와 겹치는 {draft.diff.dropped}줄을 뺐어요</span> — 새로 넣을 {draft.diff.kept.length}줄만 남겼어요.
                  <button type="button" onClick={diffOff} className="ml-2 text-xs text-stone-500 underline decoration-dotted">
                    빼기 취소
                  </button>
                  {draft.diff.less.length > 0 && (
                    <div className="mt-1 text-xs text-amber-800">
                      {draft.diff.label}보다 줄어든 줄 {draft.diff.less.length}개(안 넣음):{" "}
                      {draft.diff.less.map((x) => `${x.vendor} ${x.name} ${x.option} ${x.before}→${x.now}`).join(" · ")}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* 품절 · 나중에 되는 옵션 (12/30) */}
          {autoOff.length > 0 && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-950">
              <div>
                <span className="font-semibold">품절·나중 가능 {autoOff.length}줄을 뺐어요</span> — SO+ 에 안 들어가요. 표 맨 아래 '뺀 줄'에도 있어요.
              </div>
              <ul className="mt-1 space-y-0.5 text-xs break-keep">
                {autoOff.map((r) => (
                  <li key={r.id}>
                    <b className="font-semibold">
                      {r.store} {r.name} {r.option} {r.qty + (r.extra || 0)}장
                    </b>{" "}
                    — {offWhy(r)}
                    <span className="whitespace-nowrap">
                      <button type="button" onClick={() => bringBack(r)} title="이 발주에만 다시 넣어요 — 다음 발주부터는 또 빠져요" className="ml-2 font-semibold underline decoration-dotted">
                        되살리기
                      </button>
                      {r.so && (
                        <button type="button" onClick={() => nowOk(r)} title={okTitle(r)} className="ml-2 font-semibold underline decoration-dotted">
                          {okLabel(r)}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 오늘출발 여유분 (11/8) */}
          <div className="mt-3">
            <SoRestock
              items={restockItems}
              conf={restockConf}
              setConf={setRestockConf}
              hasSales={!!optSales}
              salesAt={optSales?.updated}
              stockAt={stockData?.nextpack?.at}
              onAdd={(x) => addRestock([x])}
              onAddAll={addRestock}
              onRemove={removeRestock}
            />
          </div>

          {/* 발주에 없는 남은 미송 (11/26 세원: "미송 잡힌 거 SO+에 발주가 없어도 주문 건으로 뜨게") */}
          {misRows.length + misOffRows.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-900">
              <span>
                오늘 발주 파일에 없는 <b>남은 미송 {misRows.length}줄({new Set(misRows.map((r) => r.store)).size}곳)</b>도 '미송만 받을 줄'로 넣었어요 — 수량 0 · '미송 N장 받기(결제함)'라 삼촌이 그 매장에 들러 받아 와요.
                {misRows.some((r) => r.misAge > MISONG_OLD_DAYS) && <span className="text-amber-700"> {MISONG_OLD_DAYS}일 넘은 미송이 있어요(노란 글씨) — 아직 받을 게 맞는지 봐 주세요.</span>}
                {misOffRows.length > 0 && <span className="text-stone-500"> 뺀 미송 {misOffRows.length}줄은 표 맨 아래.</span>}
              </span>
              <span className="ml-auto flex gap-1.5">
                {misRows.length > 0 && (
                  <button type="button" onClick={() => setMisOff(misRows.map((r) => r.misKey), true)} className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50">
                    전부 빼기
                  </button>
                )}
                {misOffRows.length > 0 && (
                  <button type="button" onClick={() => setMisOff(misOffRows.map((r) => r.misKey), false)} className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50">
                    전부 넣기
                  </button>
                )}
              </span>
            </div>
          )}

          {/* 줄 */}
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white">
            {/* 11/4 세원: "PC 에서만 쓰니까 옆으로 드래그 안 하게" — 본문 칸을 넓히고(App) 칸 여백을 줄임. 메모 칸은 좁으면 6rem 까지 줄어든다 */}
            <table className="w-full min-w-[960px] text-sm">
              <thead className="border-b border-stone-200 bg-stone-50 text-left text-xs text-stone-500">
                <tr>
                  <th className="px-2 py-2 font-medium">매장명</th>
                  <th className="px-2 py-2 font-medium">도매처 상품명</th>
                  <th className="px-2 py-2 font-medium">색상</th>
                  <th className="px-2 py-2 text-right font-medium">수량</th>
                  <th className="px-2 py-2 font-medium">한 장 단가</th>
                  <th className="px-2 py-2 text-right font-medium">금액</th>
                  <th className="px-2 py-2 font-medium">
                    <div>미송</div>
                    <div className="mt-0.5 flex gap-1">
                      <button type="button" onClick={() => allMiss("yes")} className="rounded-full border border-stone-200 bg-white px-1.5 text-[10px] text-stone-600 hover:border-stone-400">
                        전부 가능
                      </button>
                      <button type="button" onClick={() => allMiss("no")} className="rounded-full border border-stone-200 bg-white px-1.5 text-[10px] text-stone-600 hover:border-stone-400">
                        전부 X
                      </button>
                    </div>
                  </th>
                  <th className="px-2 py-2 font-medium">
                    <div>입금</div>
                    <div className="mt-0.5 flex gap-1">
                      <button type="button" onClick={() => allPay("cash")} className="rounded-full border border-stone-200 bg-white px-1.5 text-[10px] whitespace-nowrap text-stone-600 hover:border-stone-400">
                        전부 대납
                      </button>
                      <button type="button" onClick={() => allPay("online")} className="rounded-full border border-stone-200 bg-white px-1.5 text-[10px] whitespace-nowrap text-stone-600 hover:border-stone-400">
                        전부 온라인
                      </button>
                    </div>
                  </th>
                  <th className="px-2 py-2 font-medium">메모</th>
                  <th className="sticky right-0 w-9 bg-stone-50" />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((r, i) => {
                  const f = r.auto || {};
                  const edited = r.manual != null;
                  const top = i === 0 || storeKey(rows[i - 1]) !== storeKey(r);
                  let end = i;
                  while (top && end + 1 < rows.length && storeKey(rows[end + 1]) === storeKey(r)) end++;
                  const group = top ? rows.slice(i, end + 1) : null;
                  const sameItem = !top && nameKey(rows[i - 1]) === nameKey(r);
                  const storeCell = top ? (
                      <td rowSpan={group.length} className="bg-stone-50/70 px-2 py-2">
                        <input
                          key={r.store}
                          defaultValue={r.store}
                          onBlur={(e) => e.target.value.trim() !== r.store && (r.misOnly ? setMisStore(r.vendor, e.target.value) : setStore(r, e.target.value))}
                          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          aria-label={`${r.name} 매장명`}
                          title="SO+ 에 들어갈 매장명 — 고치면 같은 제조사 줄도 같이 바뀌어요"
                          className={
                            "w-28 rounded-lg border px-2 py-1 font-medium text-stone-900 outline-none focus:border-rose-600 " +
                            (r.storeEdit ? "border-rose-300 bg-rose-50/50" : "border-stone-200 bg-white")
                          }
                        />
                        <div className="mt-0.5 max-w-[8.5rem] space-y-px text-[11px] leading-tight text-stone-400">
                          {r.addr ? <div className="text-stone-600">{r.addr}</div> : <div className="text-amber-700">위치 모름</div>}
                          {r.store !== r.vendor && <div className="truncate">{r.misOnly ? "장부" : "제조사"} {r.vendor}</div>}
                          {group.length > 1 && (
                            <div className="pt-0.5 font-medium text-stone-500">
                              {group.length}줄 · {group.reduce((n, x) => n + x.qty, 0)}장
                            </div>
                          )}
                        </div>
                        {moneyOf(group).map((m) => {
                          if (m.kind === "credit") {
                            const { balance, expiry, daysLeft, expired } = m.c;
                            const tone = expired
                              ? "bg-rose-50 text-rose-800 ring-rose-200"
                              : daysLeft != null && daysLeft <= 7
                                ? "bg-amber-50 text-amber-900 ring-amber-200"
                                : "bg-emerald-50 text-emerald-800 ring-emerald-200";
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => openSide("credit")}
                                title={`매입금(차감권) ${won(balance)}원 남음${expiry ? ` · ${expiry}까지` : ""} — 누르면 원장`}
                                className={"mt-1 block max-w-[8.5rem] rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight font-semibold ring-1 ring-inset " + tone}
                              >
                                {m.who}매입금 {won(balance)}원
                                {expiry && <span className="font-normal"> · {expired ? "기한 지남" : `D-${daysLeft}`}</span>}
                              </button>
                            );
                          }
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => openSide("credit")}
                              title={m.b > 0 ? "장끼 당잔 — 덜 낸 돈(다음에 더 내요)" : "장끼 당잔 — 더 낸 돈(다음에 깎아요)"}
                              className={"mt-1 block max-w-[8.5rem] text-left text-[11px] leading-tight hover:underline " + (m.b > 0 ? "text-amber-700" : "text-emerald-700")}
                            >
                              {m.who}잔액 {won(Math.abs(m.b))}원 {m.b > 0 ? "덜 냄" : "더 냄"}
                            </button>
                          );
                        })}
                      </td>
                  ) : null;
                  if (r.misOnly) {
                    const old = r.misAge != null && r.misAge > MISONG_OLD_DAYS;
                    return (
                      <tr key={r.id} className={"group align-top bg-emerald-50/70 " + (top && i > 0 ? "border-t-2 border-t-stone-300" : "")}>
                        {storeCell}
                        <td className="max-w-[15rem] px-2 py-2">
                          <div className="font-medium text-stone-900">{r.name}</div>
                          <div className="mt-0.5 inline-flex items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">미송만 받을 줄 · 오늘 발주엔 없어요</div>
                          <div className={"mt-0.5 text-[11px] " + (old ? "font-semibold text-amber-700" : "text-stone-500")} title={r.misFrom.map((x) => `${x.name} ${x.qty}장`).join(" / ")}>
                            {r.misDate ? `${+r.misDate.slice(5, 7)}/${+r.misDate.slice(8, 10)} 잡음` : "잡은 날 모름"}
                            {r.misFirst && r.misFirst !== r.misDate ? ` (처음 ${+r.misFirst.slice(5, 7)}/${+r.misFirst.slice(8, 10)})` : ""}
                            {r.misAge != null ? ` · ${r.misAge}일 지남` : ""}
                            {old && " — 오래된 미송이에요, 아직 받을 게 맞는지 확인"}
                          </div>
                        </td>
                        <td className="px-2 py-2 whitespace-nowrap text-stone-700">{r.option || <span className="text-stone-400">옵션 없음</span>}</td>
                        <td className="px-2 py-2 text-right">
                          <div className="font-medium text-stone-900 tabular-nums">0</div>
                          <div className="mt-1 max-w-[7rem] text-right text-[11px] leading-tight font-semibold text-emerald-700">미송 {r.misUsed}장 받기</div>
                        </td>
                        <td className="px-2 py-2 text-[11px] text-emerald-700">결제함</td>
                        <td className="px-2 py-2" />
                        <td colSpan={2} className="px-2 py-2 text-[11px] text-stone-400">새로 사는 게 없어서 안 골라도 돼요</td>
                        <td className="px-2 py-2 text-[11px] text-stone-500">메모: 미송 {r.misUsed}장 받기(결제함)/ 총 {r.misUsed}장</td>
                        <td className="sticky right-0 bg-white py-2 pr-1.5 pl-1 shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.12)]">
                          <button type="button" onClick={() => setMisOff([r.misKey], true)} aria-label="이 미송 줄 빼기" title="이 미송 줄 빼기 — 맨 아래 '뺀 줄'로 내려가요(되살릴 수 있어요)" className="rounded-md p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700">
                            <X size={15} />
                          </button>
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={r.id} className={"group align-top " +(top && i > 0 ? "border-t-2 border-t-stone-300" : "") + (r.qty <= 0 ? " bg-emerald-50/40" : "")}>
                      {storeCell}
                      <td className="max-w-[15rem] px-2 py-2">
                        <div className={"font-medium " + (sameItem ? "text-stone-400" : "text-stone-900")} title={sameItem ? "바로 위와 같은 상품 · 다른 옵션" : undefined}>
                          {r.name}
                        </div>
                        {r.shopName && <div className="truncate text-xs text-stone-400">{r.shopName}</div>}
                        {r.restock && !r.wantOrder && <div className="text-[11px] font-semibold text-emerald-700">오늘출발용 — 발주 파일에 없던 줄</div>}
                        {(() => {
                          // 12/4 품절·대체 확인할 상품 — 자동으로 거래처를 바꾸지 않고 표시만(세원이 정함)
                          const w = watchHit(watch, { ours: r.shopName, supplier: r.rawName || r.name, vendor: r.vendor || r.store });
                          return w ? <div className="mt-0.5 w-fit rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold whitespace-normal text-amber-900">⚠ {w.note}</div> : null;
                        })()}
                        <SoldoutNote r={r} onDrop={() => setKeep(r.id, null)} />
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-stone-700">
                        {/* 10/13 세원: "상품등록할 때 거래처랑 다르게 적은 색이 있어" — 색만 고친다(사이즈는 그대로). 고치면 같은 상품·같은 색 줄도 같이, 복사할 때 기억 */}
                        <span className="inline-flex items-center gap-0.5">
                          {splitOpt(r.option).wrap && <span className="text-stone-400">[</span>}
                          <input
                            key={r.option}
                            defaultValue={splitOpt(r.option).color}
                            onBlur={(e) => setColor(r, e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            aria-label={`${r.name} 색상`}
                            title="거래처가 부르는 색으로 고쳐요 — 같은 상품·같은 색 줄도 같이, 다음 발주부터 저절로"
                            style={{ width: `calc(${optWidth(splitOpt(r.option).color)}em + 16px)` }}
                            className={"rounded-md border px-1.5 py-0.5 text-sm outline-none focus:border-rose-600 " + (r.colorOk === false ? "border-amber-400 bg-amber-50" : r.colorFrom ? "border-rose-300 bg-rose-50/50" : "border-transparent hover:border-stone-200")}
                          />
                          {/* 사이즈 (11/25) — 거래처 사이즈로 고칠 수 있다. 사이즈 없는 줄은 줄에 마우스를 올리면 '+사이즈' */}
                          {r.sizeNow || r.sizeOrig || r.vs || r.sizeOpen ? (
                            <>
                              {(r.sizeNow || r.sizeNeed || r.sizeOpen) && <span>-</span>}
                              <input
                                key={`${r.option}|${r.sizeNeed}`}
                                defaultValue={r.sizeNow}
                                autoFocus={!!r.sizeOpen}
                                placeholder={r.sizeNeed ? "?" : ""}
                                onBlur={(e) => (e.target.value.trim() !== r.sizeNow ? setSize(r, e.target.value) : r.sizeOpen && patchRow(r.id, { sizeOpen: false }))}
                                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                                aria-label={`${r.name} 사이즈`}
                                title={r.vs ? `거래처 사이즈 ${r.vs.list.join(" · ")} — SO+ 에 넣을 사이즈. 같은 상품 줄도 같이, 다음 발주부터 저절로` : "SO+ 에 넣을 사이즈 — 같은 상품 줄도 같이, 다음 발주부터 저절로"}
                                style={{ width: `calc(${optWidth(r.sizeNow || "M")}em + 16px)` }}
                                className={
                                  "rounded-md border px-1.5 py-0.5 text-sm outline-none focus:border-rose-600 " +
                                  (r.sizeNeed ? "border-amber-400 bg-amber-50" : r.sizeNow !== r.sizeOrig ? "border-rose-300 bg-rose-50/50" : "border-transparent hover:border-stone-200")
                                }
                              />
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => patchRow(r.id, { sizeOpen: true })}
                              title="거래처에 사이즈를 알려 줘야 하는 상품이면 — 같은 상품 줄도 같이, 다음 발주부터 저절로"
                              className="ml-0.5 text-[11px] text-stone-300 opacity-0 group-hover:opacity-100 hover:text-rose-700 focus:opacity-100"
                            >
                              +사이즈
                            </button>
                          )}
                          {splitOpt(r.option).wrap && <span className="text-stone-400">]</span>}
                          {r.colorOk && <Check size={13} className="ml-0.5 text-emerald-600" aria-label="거래처 색상과 같아요" title={`신상 관리 거래처 색상과 같아요 (${r.vc.list.join(", ")})`} />}
                        </span>
                        {r.colorOk === false && (
                          <div className="mt-1 max-w-[16rem] whitespace-normal rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
                            거래처 색상에 없어요 — 신상 관리 '{r.vc.item}'
                            <div className="mt-1 flex flex-wrap gap-1">
                              {r.vc.list.map((c) => (
                                <button key={c} type="button" onClick={() => setColor(r, c)} className="rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[11px] text-stone-700 hover:border-rose-400 hover:text-rose-700">
                                  {c}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {r.colorFrom && (
                          <button type="button" onClick={() => setColor(r, r.colorFrom)} title="원래 색으로" className="block text-[11px] text-stone-400 underline decoration-dotted">
                            {r.colorAuto ? "기억한 색 · " : ""}원래 {r.colorFrom}
                          </button>
                        )}
                        {/* 11/25 세원: "노마드는 M,L 인데 우리는 M 을 Free 로 — SO+ 에 안 뜨면 거래처가 못 내려 줘" */}
                        {r.sizeNeed && (
                          <div className="mt-1 max-w-[16rem] whitespace-normal rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
                            거래처는 {r.vs.list.join(" · ")} 로 팔아요 — 우리는 {r.sizeOrig || "사이즈 없이"}. SO+ 에 넣을 사이즈를 골라 주세요(신상 관리 '{r.vs.item}', 다음 발주부터 저절로)
                            <div className="mt-1 flex flex-wrap gap-1">
                              {r.vs.list.map((s) => (
                                <button key={s} type="button" onClick={() => setSize(r, s)} className="rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[11px] text-stone-700 hover:border-rose-400 hover:text-rose-700">
                                  {s}
                                </button>
                              ))}
                              <button type="button" onClick={() => setSize(r, r.sizeOrig)} className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[11px] text-stone-500 hover:border-stone-400">
                                {r.sizeOrig ? `${r.sizeOrig} 그대로` : "사이즈 없이"}
                              </button>
                            </div>
                          </div>
                        )}
                        {!r.sizeNeed && r.sizeNow !== r.sizeOrig && (
                          <button
                            type="button"
                            onClick={() => setSize(r, r.sizeOrig)}
                            title={r.vs ? `거래처 사이즈 ${r.vs.list.join(" · ")} · 누르면 원래대로` : "누르면 원래대로"}
                            className="block text-[11px] text-stone-400 underline decoration-dotted"
                          >
                            {r.sizeAuto === "memory" ? "기억한 사이즈 · " : r.sizeAuto === "measure" ? "신상 관리 실측 사이즈 · " : ""}원래 {r.sizeOrig || "사이즈 없음"}
                          </button>
                        )}
                        {/* 12/30 거래처에서 품절·○밤이라고 들으면 바로 — 목록에 남아 다음 발주부터 저절로 빠진다 */}
                        <div className="mt-1 flex items-center gap-1 text-[11px]">
                          <button
                            type="button"
                            onClick={() => mark(r, "품절")}
                            title="거래처 품절이에요 — 이 줄을 빼고, 다음 발주부터도 저절로 빼요"
                            className="rounded border border-stone-200 bg-white px-1.5 py-0.5 text-stone-500 hover:border-rose-300 hover:text-rose-700"
                          >
                            품절
                          </button>
                          <select
                            value=""
                            onChange={(e) => e.target.value && mark(r, "나중", e.target.value)}
                            aria-label={`${r.name} 언제 밤부터 되는지`}
                            title="고른 날 저녁 발주부터 다시 넣어요 — 그 전까지는 저절로 빼요"
                            className="rounded border border-stone-200 bg-white px-1 py-0.5 text-stone-500 hover:border-amber-400"
                          >
                            <option value="">○밤에 가능</option>
                            {nightDays(soToday).map((x) => (
                              <option key={x.on} value={x.on}>
                                {x.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right">
                        {/* 10/6 세원: "수량도 변경 가능하게" — 칸을 벗어나거나 엔터에 적용, 1 아래로는 안 내려간다(줄을 빼려면 ×) */}
                        <input
                          key={`${r.qty}|${r.misUsed}`}
                          defaultValue={r.qty}
                          inputMode="numeric"
                          onBlur={(e) => {
                            const n = parseInt(e.target.value.replace(/[^\d]/g, ""), 10);
                            if (Number.isNaN(n) || n < (r.misUsed ? 0 : 1)) {
                              e.target.value = String(r.qty);
                              return;
                            }
                            // 손으로 고치면 그 수량이 전부 — 오늘출발 여유분은 풀고 밀린 주문 칸에 넣는다
                            if (n !== r.qty) patchRow(r.id, { qty: n + r.misUsed + (r.soCut || 0), extra: 0, qtyFrom: r.qtyFrom ?? r.wantOrder });
                          }}
                          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          aria-label={`${r.name} 수량`}
                          className={
                            "w-14 rounded-lg border px-2 py-1 text-right text-stone-900 tabular-nums outline-none focus:border-rose-600 " +
                            (r.qtyFrom != null && r.qtyFrom !== r.qty ? "border-rose-300 bg-rose-50/50" : "border-stone-200 bg-white")
                          }
                        />
                        {r.qtyFrom != null && r.qtyFrom !== r.wantOrder && (
                          <button type="button" onClick={() => patchRow(r.id, { qty: r.qtyFrom, qtyFrom: null })} title="원래 수량으로" className="mt-0.5 block w-full text-right text-[11px] text-stone-400 underline decoration-dotted">
                            원래 {r.qtyFrom}
                          </button>
                        )}
                        {/* 오늘출발 여유분 (11/8) */}
                        {r.extra > 0 && (
                          <div className="mt-1 max-w-[7rem] text-right text-[11px] leading-tight text-emerald-700" title="밀린 주문 위에 더 사는 오늘출발용 재고 — 위 '오늘출발 여유분' 칸의 계산식">
                            {r.wantOrder > 0 ? `주문 ${r.wantOrder} + ` : ""}오늘출발 {r.extra}
                            <button type="button" onClick={() => removeRestock(r)} className="ml-1 text-stone-400 underline decoration-dotted">
                              빼기
                            </button>
                          </div>
                        )}
                        {r.prevQty > 0 && !draft.diff?.off && (
                          <div className="mt-1 text-right text-[11px] leading-tight text-stone-500" title="이지어드민 파일 수량 − 앞 차수 수량">
                            파일 {r.qtyFile} · 앞 차수 −{r.prevQty}
                          </div>
                        )}
                        {/* 남은 미송 (10/11) — 뺀 것 / 옵션이 달라 안 뺀 것 */}
                        {r.misUsed > 0 && (
                          <div
                            className="mt-1 max-w-[7rem] text-right text-[11px] leading-tight text-emerald-700"
                            title={r.misFrom.map((x) => `${x.name} ${x.qty}장 (${x.date} 잡음)`).join("\n")}
                          >
                            요청 {r.want} · 미송 {r.misUsed}장 다 받기
                            {r.misSpare > 0 && <div>남는 {r.misSpare}장은 재고(오늘출발)로</div>}
                            {r.qty <= 0 && <div className="font-semibold">미송으로 다 채워져요 — 수량 0 · '미송 받기' 메모로 넣어요(삼촌이 들르게)</div>}
                            <button type="button" onClick={() => patchRow(r.id, { misongOff: true, misongForce: null })} className="ml-1 text-stone-400 underline decoration-dotted">
                              안 빼기
                            </button>
                          </div>
                        )}
                        {r.soCut > 0 && (
                          <div className="mt-1 max-w-[7rem] text-right text-[11px] leading-tight text-amber-800" title={r.so?.paid ? soldoutText(r.so.paid.x, r.so.paid.n) : "넥스트팩에서 이미 결제한 미송"}>
                            요청 {r.want} · 이미 결제한 {r.soCut}장 빼고 새로 {r.qty}장만
                            <button type="button" onClick={() => setKeep(r.id, 0)} className="ml-1 text-stone-400 underline decoration-dotted">
                              안 빼기
                            </button>
                          </div>
                        )}
                        {r.misongOff && r.misExact.length > 0 && (
                          <div className="mt-1 max-w-[7rem] text-right text-[11px] leading-tight text-stone-500">
                            미송 {r.misExact.reduce((n, l) => n + l.left, 0)}장 있음
                            <button type="button" onClick={() => patchRow(r.id, { misongOff: false })} className="ml-1 text-emerald-700 underline decoration-dotted">
                              빼기
                            </button>
                          </div>
                        )}
                        {r.misHint.map((l) => (
                          <div key={l.key} className="mt-1 max-w-[7rem] text-right text-[11px] leading-tight text-amber-700" title={`${l.name} — 색상·사이즈가 달라서 안 뺐어요`}>
                            같은 상품 미송 {l.left}장{misongOpt(l.name) ? ` (${misongOpt(l.name)})` : ""}
                            {l.ownRow && <span className="text-stone-500"> — 아래 '미송 받기' 줄로 넣었어요(같은 옷이면 이 줄로 합치기)</span>}
                            <button type="button" onClick={() => patchRow(r.id, { misongOff: false, misongForce: [...(r.misongForce || []), l.key] })} className="ml-1 text-emerald-700 underline decoration-dotted">
                              {l.ownRow ? "합치기" : "빼기"}
                            </button>
                          </div>
                        ))}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          value={r.price ? String(r.price) : ""}
                          inputMode="numeric"
                          onChange={(e) => {
                            const v = e.target.value.replace(/[^\d]/g, "");
                            patchRow(r.id, { manual: v ? Number(v) : null });
                          }}
                          placeholder="단가"
                          aria-label={`${r.store} ${r.name} 한 장 단가`}
                          className={
                            "w-24 rounded-lg border px-2 py-1 text-right tabular-nums outline-none focus:border-rose-600 " +
                            (r.price ? "border-stone-300 bg-white" : "border-amber-400 bg-amber-50")
                          }
                        />
                        <div className="mt-0.5 text-[11px] leading-tight">
                          {edited ? (
                            <span className="text-rose-700">
                              직접 적음
                              {f.price > 0 && f.price !== r.manual && (
                                <button type="button" onClick={() => patchRow(r.id, { manual: null })} className="ml-1 underline decoration-dotted">
                                  찾은 값 {won(f.price)}
                                </button>
                              )}
                            </span>
                          ) : f.note ? (
                            <span className={FROM_TONE[f.from] || "text-stone-500"}>{f.note}</span>
                          ) : (
                            <span className="text-amber-700">못 찾음 — 적어 주세요</span>
                          )}
                          {!edited && f.alt && <div className="text-amber-700">{f.alt}</div>}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right whitespace-nowrap text-stone-500 tabular-nums">{r.price ? won(r.price * r.qty) : ""}</td>
                      <td className="px-2 py-2">
                        <MissChip value={r.miss} onChange={(v) => patchRow(r.id, { miss: v })} />
                      </td>
                      <td className="px-2 py-2">
                        <PayChip value={r.pay} onChange={(v) => patchRow(r.id, { pay: v })} />
                      </td>
                      <td className="px-2 py-2">
                        <input value={r.memo || ""} onChange={(e) => patchRow(r.id, { memo: e.target.value })} className="w-full min-w-24 rounded-lg border border-stone-200 px-2 py-1 text-xs outline-none focus:border-rose-600" />
                      </td>
                      <td className="sticky right-0 bg-white py-2 pr-1.5 pl-1 shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.12)]">
                        <button type="button" onClick={() => patchRow(r.id, { off: true })} aria-label="이 줄 빼기" title="이 줄 빼기 — 맨 아래 '뺀 줄'로 내려가요(되살릴 수 있어요)" className="rounded-md p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700">
                          <X size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {offRows.length + misOffRows.length > 0 && (
                  <tr className="border-t-2 border-t-stone-300 bg-stone-100/70">
                    <td colSpan={10} className="px-2 py-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-stone-600">뺀 줄 {offRows.length + misOffRows.length}개</span>
                        {/* 표가 넓어 오른쪽 끝은 잘려 보일 수 있어서 글 바로 옆에 */}
                        {offRows.length > 0 && (
                        <button
                          type="button"
                          onClick={() => window.confirm(`뺀 줄 ${offRows.length}개를 지울까요? 지우면 되살릴 수 없어요.`) && dropRows(offRows.map((r) => r.id))}
                          className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-600 hover:border-rose-300 hover:text-rose-700"
                        >
                          <Trash2 size={12} /> 전부 지우기
                        </button>
                        )}
                        <span className="text-stone-500">SO+ 에 안 넣어요 · 다시 넣으려면 '되살리기', 마지막에 확인하고 지워요</span>
                      </div>
                    </td>
                  </tr>
                )}
                {offRows.map((r) => (
                  <tr key={r.id} className="bg-stone-50/80 align-top text-stone-400">
                    <td className="px-2 py-2">
                      <div className="w-28 truncate font-medium">{r.store}</div>
                    </td>
                    <td className="max-w-[15rem] px-2 py-2">
                      <div className="font-medium line-through decoration-stone-300">{r.name}</div>
                      {autoOff.includes(r) && <div className="mt-0.5 text-[11px] font-medium text-amber-800">{offWhy(r)}</div>}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{r.option}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.qty}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.price ? won(r.price) : ""}</td>
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">{r.price ? won(r.price * r.qty) : ""}</td>
                    <td colSpan={3} className="px-2 py-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => bringBack(r)}
                          title={autoOff.includes(r) ? "이 발주에만 다시 넣어요 — 다음 발주부터는 또 빠져요" : undefined}
                          className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                        >
                          <Undo2 size={12} /> 되살리기
                        </button>
                        {autoOff.includes(r) && r.so && (
                          <button
                            type="button"
                            onClick={() => nowOk(r)}
                            title={okTitle(r)}
                            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            {okLabel(r)}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="sticky right-0 bg-stone-50 py-2 pr-1.5 pl-1 shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.12)]">
                      <button type="button" onClick={() => dropRows([r.id])} aria-label="이 줄 지우기" title="이 줄 지우기 — 되살릴 수 없어요" className="rounded-md p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-700">
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
                {misOffRows.map((r) => (
                  <tr key={r.id} className="bg-stone-50/80 align-top text-stone-400">
                    <td className="px-2 py-2">
                      <div className="w-28 truncate font-medium">{r.store}</div>
                    </td>
                    <td className="max-w-[15rem] px-2 py-2">
                      <div className="font-medium line-through decoration-stone-300">{r.name}</div>
                      <div className="text-[11px]">미송만 받을 줄 · 미송 {r.misUsed}장{r.misDate ? ` · ${+r.misDate.slice(5, 7)}/${+r.misDate.slice(8, 10)} 잡음` : ""}</div>
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{r.option}</td>
                    <td className="px-2 py-2 text-right tabular-nums">0</td>
                    <td className="px-2 py-2" />
                    <td className="px-2 py-2" />
                    <td colSpan={3} className="px-2 py-2">
                      <button
                        type="button"
                        onClick={() => setMisOff([r.misKey], false)}
                        className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                      >
                        <Undo2 size={12} /> 되살리기
                      </button>
                    </td>
                    <td className="sticky right-0 bg-stone-50 py-2 pr-1.5 pl-1" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 flex items-start gap-1 text-[11px] text-stone-400">
            <Info size={12} className="mt-px shrink-0" />
            단가는 같은 거래처 장끼의 가장 최근 단가(초록) → 판매가 목록 공급가 → 지난번 여기서 직접 적은 값 순으로 찾아요. 칸을 고치면 그 값으로, 비우면 다시 찾은 값으로.
          </p>

          {/* 복사 */}
          <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 text-sm">
                <div className="font-semibold text-stone-900">
                  SO+ 에 붙여넣기 · {lines.length}줄 · 총 {pieces}장
                </div>
                {misTaken.length > 0 && (
                  <div className="text-emerald-700">
                    남은 미송을 전부 받아요 — {misTaken.map((r) => `${r.store} ${r.name} ${r.misUsed}장${r.misSpare > 0 ? `(${r.misSpare}장 재고로)` : ""}`).join(" · ")}
                    {" — 수량 칸은 새로 주문하는 장수만, 메모는 '미송가능/ 미송 N장 같이 받기(결제함)/ 총 N장'이에요"}
                    {rows.some((r) => r.qty <= 0 && !r.misOnly) && ` (미송으로 다 채운 ${rows.filter((r) => r.qty <= 0 && !r.misOnly).length}줄은 수량 0 · 메모 '미송 N장 받기(결제함)/ 총 N장'으로 넣어요 — 삼촌이 매장에 들르게)`}
                  </div>
                )}
                {misRows.length > 0 && (
                  <div className="text-emerald-700">
                    오늘 발주엔 없는 남은 미송 {misRows.length}줄({new Set(misRows.map((r) => r.store)).size}곳)도 넣어요 — {misRows.map((r) => `${r.store} ${r.name}${r.option ? ` ${r.option}` : ""} ${r.misUsed}장`).join(" · ")}
                    {" — 수량 0 · 메모 '미송 N장 받기(결제함)/ 총 N장'(삼촌이 들러 받아 오게)"}
                  </div>
                )}
                {offRows.length + misOffRows.length > 0 && <div className="text-stone-500">뺀 줄 {offRows.length + misOffRows.length}개는 안 넣어요 — 표 맨 아래에서 되살리거나 지워요.</div>}
                {noMiss.length > 0 && <div className="text-amber-700">미송을 아직 안 고른 줄 {noMiss.length}개 — 표 머리 '전부 가능 / 전부 X' 또는 줄마다 골라 주세요.</div>}
                {noPay.length > 0 && <div className="text-amber-700">입금을 아직 안 고른 줄 {noPay.length}개 — 표 머리 '전부 대납 / 전부 온라인' 또는 줄마다 골라 주세요. 온라인 입금하는 거래처는 꼭 '온라인 입금'으로.</div>}
                {noSize.length > 0 && (
                  <div className="text-amber-700">
                    사이즈를 아직 안 고른 줄 {noSize.length}개 — 거래처는 사이즈가 여럿인데 우리는 한 사이즈(Free)로 팔아요. 색상 칸 아래에서 거래처 사이즈를 골라 주세요(다음 발주부터 저절로).
                  </div>
                )}
                {noPrice.length > 0 && <div className="text-amber-700">단가가 빈 줄 {noPrice.length}개 — 비운 채 복사하면 SO+ 에서 따로 넣어야 해요.</div>}
                {differ.length > 0 && <div className="text-stone-500">장끼 단가와 판매가 목록 공급가가 다른 상품 {differ.length}개 — 장끼(실제로 낸 값)로 넣었어요.</div>}
                {copied && (
                  <div className="flex items-center gap-1 text-emerald-700">
                    <Check size={14} /> {copied} 복사했어요 — SO+ › 엑셀 사입 관리 › 엑셀 붙여넣기 칸에 Ctrl+V → '변환'
                  </div>
                )}
                {draft.savedId &&
                  (isSaved ? (
                    <div className="flex items-center gap-1 text-emerald-700">
                      <Check size={14} /> {saveOn.slice(5, 7) * 1}/{saveOn.slice(8, 10) * 1} 발주로 저장됨 · '저장한 발주'에서 다시 볼 수 있어요
                    </div>
                  ) : (
                    <div className="text-amber-700">저장한 뒤 바뀐 게 있어요 — 다시 저장하거나 복사하면 덮어써요.</div>
                  ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-stone-500">
                  날짜
                  <input
                    type="date"
                    value={saveOn}
                    onChange={(e) => e.target.value && setDraft((d) => ({ ...d, saveOn: e.target.value }))}
                    className="rounded-lg border border-stone-200 px-2 py-1.5 text-sm text-stone-800"
                  />
                </label>
                <button
                  type="button"
                  disabled={saving || !lines.length}
                  onClick={saveOrder}
                  className="flex items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2.5 font-semibold text-stone-700 hover:border-rose-300 disabled:opacity-50"
                >
                  {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} 저장
                </button>
                <button
                  type="button"
                  disabled={!!noMiss.length || !!noPay.length || !!noSize.length || !lines.length}
                  onClick={copy}
                  className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-5 py-2.5 font-semibold text-white disabled:bg-stone-300"
                >
                  <Copy size={16} /> SO+ 모양으로 복사
                </button>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-stone-400">복사하면 이 날짜로 저장도 같이 돼요(같은 발주는 덮어써요). 저장한 발주는 위 '저장한 발주'에서 날짜별로 보고, 다시 복사하거나 불러와서 고쳐요.</p>
            {/* 12/2 세원 — 저장 뒤 SO+ 엑셀 붙여넣기 → 변환 → 매장 매칭 → 다시 변환까지(사무실 PC, 저장 단추는 안 누름) */}
            <SoPlusBar online={online} savedId={draft.savedId} title={draft.title} isSaved={isSaved} />
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-stone-500">복사되는 내용 보기</summary>
              <textarea readOnly value={text} rows={Math.min(14, lines.length + 1)} className="mt-2 w-full rounded-lg border border-stone-200 bg-stone-50 p-2 font-mono text-[11px] leading-5 text-stone-700" />
              <p className="mt-1 text-[11px] text-stone-400">
                열 순서: 매장명 · 타입 · 제품명(도매) · 색상 · 사이즈 · 수량 · 개당단가 · 메모 · 사진링크 · 코드 — 넥스트팩 변환기 때 SO+ 에 맞춰 둔 그대로예요. 제품명 뒤에 붙어 있던 '(위치 / 매장)'은 떼고 매장명 칸으로 옮겼어요. 같은 매장·상품·색상 줄은 수량을 합쳐요.
              </p>
            </details>
          </div>
        </>
      )}
      <input
        ref={file}
        type="file"
        accept=".xls,.xlsx,.csv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        multiple
        onChange={(e) => {
          const fs = [...(e.target.files || [])];
          e.target.value = "";
          read(fs.length > 1 ? fs : fs[0]);
        }}
      />
      {draft && view === "make" && (
        <p className="mt-3 text-center text-[11px] text-stone-400">
          다른 발주는 이 화면 아무 데나 파일을 끌어다 놓아도 돼요 ·{" "}
          <button type="button" onClick={() => file.current?.click()} className="underline decoration-dotted">
            파일 고르기
          </button>
        </p>
      )}
      {side.open && <SoPendingSide tx={tx} vendors={vendors} onOpenTx={onOpenTx} ids={orderIds} tab={side.tab} tabKey={side.n} onClose={closeSide} />}
    </div>
  );
}

