import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock3, Copy, Check, ExternalLink, RefreshCw, MessageSquareText, Truck, X, Send, AlertTriangle } from "lucide-react";
import { loadKey, changeKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { pollEvery } from "../lib/poll";
import { orderAdminUrl, when } from "../lib/cs";
import SplitFirst from "./SplitFirst";
import { lateRows, lateSummary, lateStages, npayUrgent, npaySoon, delayDraft, draftBlank, md, plainName, colorOf, NPAY_SOON, NOTICE_DAYS, BLANK_SRC, NOTICE_KINDS, fillNotice } from "../lib/late";
import { shipPlan, withShip, etaAsks, stockBusy } from "../lib/shipToday";
import { costLine } from "../lib/smsCost";
import { SmsCost, useSmsBalance } from "./SmsCost";
import { autoDraft, defaultKind, draftKey, isNpay, noticeVals, pcBlock, queueSends, sendBusy, sendJobs } from "../lib/lateDraft";
import { stockOf } from "../lib/eta";
import { todayStr } from "../lib/orderTrack";
import { newId } from "../lib/id";
import { Sheet, SheetHead } from "./ShootBits";
import LateStages from "./LateStages";
import { useInboundPlan } from "../lib/useInbound";
import { vendorEdit, vendorClear, putEtaDay } from "../lib/inbound";
import { StockBar, ShipTabs, EtaAsk, SendBar, SendSheet } from "./LateShip";

// 12/4 세원 "늦는 주문 화면 일단 변경 진행해봐 지금보다 나은지 한번 보고 진행하자" — 단계별 보기(새) / 예전 표, 기기마다 기억
const VIEW_KEY = "poclo_late_view";
const readView = () => {
  try {
    return localStorage.getItem(VIEW_KEY) === "table" ? "table" : "stage";
  } catch {
    return "stage";
  }
};

/**
 * CS 관리 › 늦는 주문 (lib/late.js 머리말 — 11/20 세원 "늦는 주문이 흩어져 있음").
 * 주문 하나에 한 줄: 주문일·며칠째 · 상품·옵션(늦는 옵션) · 입고·출고 예정 · 채널 · 네이버 발송기한 · 손님 안내 여부.
 * 안내 안 한 줄엔 [안내 초안](세원 틀만). 보내기는 없다 — 복사해서 세원이 보내고 '보냈어요', 또는 그 주문의 답할 문의 카드에 초안으로.
 * 네이버페이 주문형은 아래 '네이버페이 발송지연' 칸에서 처리(상세사유가 손님 안내) — 카페24 문자는 만들지 않는다(12/20 세원).
 * 12/23 이지어드민 재고를 오래 기다린 주문부터 나눠 줘 오늘 나갈지 계산하고(lib/shipToday) 1차·2차 안내 글을 저절로 만들어 둔다(lib/lateDraft). 보내기는 세원이 고른 것만([고른 N건 보내기]).
 */

const WD = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (d) => {
  const x = new Date(`${d}T00:00:00`);
  return Number.isNaN(x.getTime()) ? d : `${x.getMonth() + 1}/${x.getDate()} (${WD[x.getDay()]})`;
};
const FILTERS = [
  ["all", "전체"],
  ["need", "안내 안 한 것"],
  ["redo", "다시 안내?"],
  ["npay", "네이버 기한 임박"],
  ["done", "안내함"],
];
const hitFilter = (x, f) =>
  f === "all" ? true : f === "need" ? x.state === "need" : f === "redo" ? x.state === "done" && !!x.stale : f === "npay" ? npaySoon(x) : f === "done" ? x.state === "done" : true;
const PLACE_TONE = { 카페24: "bg-sky-50 text-sky-800 ring-sky-200", 네이버페이: "bg-green-50 text-green-800 ring-green-200", 톡체크아웃: "bg-yellow-50 text-yellow-900 ring-yellow-200" };

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const t = document.createElement("textarea");
      t.value = text;
      t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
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

/** 이 화면이 읽는 자료 — 화면이 떠 있는 동안 바뀐 키만 다시 */
// 12/4 delay_drafts = 세원이 고친 안내 글(주문 'o:주문번호' · 묶음 'g:고유네임|색') · delay_send = [보내기] 일감과 결과 · cs_worker = 사무실 PC 가 [보내기]를 아는지(caps delaySend)
const KEYS = ["orders_track_live", "npay_delay", "delay_sms", "delay_sent_manual", "inbound_eta", "stock", "delay_drafts", "delay_send", "cs_worker", "supply_watch", "ez_stock", "cs_queue", "settle_rules"];
// 12/23 ez_stock = 이지어드민 재고 읽기 상태(사무실 PC) · cs_queue = 재고 읽기를 맡겼는지 · settle_rules = 세원이 더한 쉬는 날
const EMPTY = { stock: null, delay_drafts: { items: {} }, cs_worker: {}, ez_stock: null, settle_rules: null };
function useLateData(online) {
  const [d, setD] = useState({});
  const [done, setDone] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = (k) => loadKey(k, online, k in EMPTY ? EMPTY[k] : { items: [] }).then((v) => alive && setD((s) => ({ ...s, [k]: v }))).catch(() => {});
    KEYS.forEach(load);
    // 처리 끝나 따로 옮겨 둔 문의(cs_done_YYYYMM) — 이번 달·지난달
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const k1 = `cs_done_${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
    const k2 = `cs_done_${prev.getFullYear()}${String(prev.getMonth() + 1).padStart(2, "0")}`;
    Promise.all([k1, k2].map((k) => loadKey(k, online, { items: [] }).catch(() => ({ items: [] })))).then((vs) => alive && setDone(vs.flatMap((v) => v.items || [])));
    const again = (k) => {
      if (!KEYS.includes(k)) return;
      load(k);
      if (k === "ez_stock") load("stock"); // 재고 읽기가 끝났으면 재고도 바로
    };
    const off1 = onSettingsChange(again);
    const off2 = watchKeys(KEYS, again, 20000);
    return () => {
      alive = false;
      off1();
      off2();
    };
  }, [online]);
  const reload = useCallback((k) => loadKey(k, online, k in EMPTY ? EMPTY[k] : { items: [] }).then((v) => setD((s) => ({ ...s, [k]: v }))), [online]);
  return { ...d, done, reload };
}

export default function LateOrders({ online, inbox = [], saveCard, openCard, tx = [], vendors = [] }) {
  const D = useLateData(online);
  const [filter, setFilter] = useState("all");
  const [draftOf, setDraftOf] = useState(null);
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const today = todayStr();
  const live = D.orders_track_live;
  // 12/6 입고 예정 자동 — 세원 줄이 없는 색은 SO+ 발주·장끼로 추정(앰버 '추정'), 넥스트팩이 덮은 줄은 정리. 저장이 닿기 전에도 이 값으로 본다
  const IP = useInboundPlan({ online, inbound: D.inbound_eta, stock: D.stock, live, tx, vendors, today, onSaved: () => D.reload("inbound_eta") });
  const inbound = IP.effective || D.inbound_eta;
  // 12/7 세원 "늦는 주문에서 거래처 안 맞는 곳이 너무 많아 직접 바꿀 수 있게 · 색상도 옵션별로" — 묶음 머리의 거래처 단추(입고 예정과 같은 inbound_eta.vendorOf)
  const planLines = IP.plan?.lines;
  const lineMap = useMemo(() => new Map((planLines || []).map((l) => [`${l.code}|${l.color}`, l])), [planLines]);
  const [vBusy, setVBusy] = useState(false);
  const vSave = async (e) => {
    if (!e) return;
    setVBusy(true);
    try {
      await changeKey("inbound_eta", online, e.fn, { items: [] });
      await D.reload("inbound_eta");
      setMsg(`${e.text} — 입고 예정 탭 '바뀐 것'에서 되돌릴 수 있어요.`);
    } catch (err) {
      setMsg(err?.message || "거래처를 저장 못 했어요 — 한 번 더 눌러 주세요.");
    } finally {
      setVBusy(false);
    }
  };
  const vend = {
    vendors,
    tx,
    busy: vBusy,
    lineOf: (g) => (g.line ? lineMap.get(`${g.line.eta?.code || ""}|${g.color}`) || null : null),
    save: (ls, scope, v) => vSave(vendorEdit(ls, scope, v)),
    reset: (ls) => vSave(vendorClear(ls)),
  };
  const list = useMemo(
    () =>
      live
        ? lateRows({ rows: live.rows || [], sent: live.sent, npay: D.npay_delay, sms: D.delay_sms, manual: D.delay_sent_manual, cs: [...inbox, ...D.done], inbound, stock: D.stock, today })
        : [],
    [live, D.npay_delay, D.delay_sms, D.delay_sent_manual, D.done, inbound, D.stock, inbox, today],
  );
  const sum = lateSummary(list);
  const [view, setView] = useState(readView);
  const pickView = (v) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* 무시 */
    }
  };
  // 12/23 재고 나눠 주기 — 출고 전 주문 전부에 오래된 순으로. 그 결과로 '되는/늦는'을 정하고 안내 글을 만든다
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const holidays = D.settle_rules?.holidays;
  const plan = useMemo(() => (live && D.stock !== undefined ? shipPlan({ rows: live.rows || [], stock: D.stock, today, now, holidays: holidays || [] }) : null), [live, D.stock, today, now, holidays]);
  const shipList = useMemo(() => withShip(list, plan, { inbound, today }), [list, plan, inbound, today]);
  const stages = useMemo(() => lateStages(shipList, today), [shipList, today]);
  const [only, setOnly] = useState(""); // 오늘 다 나감 · 일부만 · 못 나감 거르기
  const seenStages = useMemo(() => (only ? lateStages(shipList.filter((x) => x.ship.verdict === only), today) : stages), [only, shipList, stages, today]);
  const savedDrafts = D.delay_drafts?.items;
  const drafts = useMemo(() => {
    const busy = sendBusy(D.delay_send, today);
    return [...stages.first, ...stages.second].flatMap((g) => g.rows).map((x) => ({ x, d: autoDraft(x, { drafts: savedDrafts || {}, busy, today }) }));
  }, [stages, D.delay_send, savedDrafts, today]);
  const draftMap = useMemo(() => new Map(drafts.map((o) => [o.x.id, o.d])), [drafts]);
  const asks = useMemo(() => etaAsks(drafts.map((o) => o.x), plainName, shipList), [drafts, shipList]);
  const [picks, setPicks] = useState({}); // 손댄 주문만 {주문번호: true/false} — 나머지는 초안의 기본(추정·확인할 것이 있으면 꺼짐)
  const pickOn = (id) => {
    const d = draftMap.get(id);
    return !!d && !d.skip && !d.block.length && (picks[id] ?? d.on);
  };
  const chosen = drafts.filter((o) => pickOn(o.x.id));
  const [sending, setSending] = useState(null); // 확인 창 — 연 때의 고른 주문
  const ship = {
    plan,
    filtered: !!only,
    draftOf: (id) => draftMap.get(id) || null,
    on: pickOn,
    pick: (id) => setPicks((s) => ({ ...s, [id]: !pickOn(id) })),
    pickMany: (ids, v) => setPicks((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, v])) })),
  };
  const saveEta = async (a, day, to) => {
    setVBusy(true);
    try {
      const keep = stockOf(D.stock, a.code, a.color).ok; // 다른 사이즈 재고 때문에 '입고됨'으로 보고 바로 지우지 않게
      await changeKey("inbound_eta", online, (w) => putEtaDay(w, a, day, to, keep), { items: [] });
      await D.reload("inbound_eta");
      setMsg(`${a.name}${a.color ? ` ${a.color}` : ""} 입고일을 적었어요 · 기다리는 주문 ${a.orders}건에 들어갔어요. 입고 예정 탭 '바뀐 것'에서 되돌릴 수 있어요.`);
    } catch (err) {
      setMsg(err?.message || "입고일을 저장 못 했어요 · 한 번 더 눌러 주세요.");
    } finally {
      setVBusy(false);
    }
  };
  // 이지어드민 재고 새로 읽기 — 사무실 PC 에 맡긴다(같은 일감이 있으면 또 넣지 않음)
  const [askedAt, setAskedAt] = useState(0);
  const ezBusy = stockBusy(D.ez_stock, (D.cs_queue?.items || []).some((x) => x.kind === "ez_stock"), askedAt, now);
  const reload = D.reload;
  useEffect(() => {
    if (!ezBusy) return;
    return pollEvery(() => {
      if (document.visibilityState !== "visible") return null;
      setNow(Date.now());
      return Promise.all(["ez_stock", "cs_queue", "stock"].map((k) => reload(k)));
    }, 6000);
  }, [ezBusy, reload]);
  const askStock = async () => {
    const job = { id: newId("q"), kind: "ez_stock", at: new Date().toISOString() };
    try {
      await changeKey(
        "cs_queue",
        online,
        (v) => {
          const items = (v || {}).items || [];
          return items.some((x) => x.kind === "ez_stock") ? { ...(v || {}), items } : { ...(v || {}), items: [...items, job] };
        },
        { items: [] },
      );
      setAskedAt(Date.now());
      setNow(Date.now());
      await D.reload("cs_queue");
    } catch (e) {
      setMsg(`맡기지 못했어요 · 다시 눌러 주세요. (${e?.message || e})`);
    }
  };
  const urgent = useMemo(() => npayUrgent(D.npay_delay, today), [D.npay_delay, today]);
  // 단계별 보기의 [안내 초안] — 주문 하나({row}) 또는 늦는 상품 묶음({group}: 같은 초안을 묶음 주문 전부에)
  const draftFrom = (a) => {
    if (a.row) return setDraftOf(a.split ? { ...a.row, __split: true } : a.row);
    const g = { ...a.group, rows: a.group.rows.filter((x) => !isNpay(x)) }; // 네이버페이 주문엔 문자를 안 보낸다
    setDraftOf({ id: `group:${g.key}`, gkey: g.key, title: `${g.name}${g.color ? " " + g.color : ""}`, head: `${g.name}${g.color ? `(${g.color})` : ""}`, stage: g.rows[0]?.stage, rows: g.rows, lines: g.line ? [g.line] : [], sched: g.line?.eta.sched || "", mixed: g.rows.every((x) => x.mixed), open: [], room: null });
  };
  const shown = list.filter((x) => hitFilter(x, filter));
  const count = { all: sum.all, need: sum.need, redo: sum.redo, npay: sum.npaySoon, done: list.filter((x) => x.state === "done").length };
  const refresh = async () => {
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id: newId("q"), kind: "orders", at: new Date().toISOString() }] }), { items: [] });
    setMsg("사무실 PC에 주문 새로 읽기를 맡겼어요 — 1분쯤 뒤 바뀌어요.");
  };
  const toggle = (id) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const dropManual = async (mid) => {
    if (!mid || !window.confirm("이 '보냈어요' 기록을 지울까요? (손님에게 간 글은 그대로예요)")) return;
    await changeKey("delay_sent_manual", online, (v) => ({ ...v, items: (v.items || []).filter((m) => m.id !== mid) }));
    D.reload("delay_sent_manual");
  };

  return (
    <>
    <StockBar plan={plan} stock={D.stock} ez={D.ez_stock} worker={D.cs_worker} busy={ezBusy} onAsk={askStock} now={now} />
    {live && inbound && D.stock !== undefined && <SplitFirst online={online} live={live} inbound={inbound} stock={D.stock} worker={D.cs_worker} today={today} />}
    <section className="rounded-2xl border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 pb-2">
        <Clock3 size={15} className="text-rose-700" />
        <span className="text-sm font-bold text-stone-900">늦는 주문</span>
        {view === "stage" ? (
          <span className="flex flex-wrap items-center gap-x-2.5 text-sm text-stone-700 tabular-nums">
            <span>{sum.all}건</span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-600" />
              <b className={stages.counts.first ? "text-rose-800" : "text-stone-500"}>1차 {stages.counts.first}</b>
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-orange-500" />
              <b className={stages.counts.second ? "text-orange-800" : "text-stone-500"}>2차 {stages.counts.second}</b>
            </span>
            <span className="flex items-center gap-1 text-stone-500">
              <span className="h-2 w-2 rounded-full bg-stone-400" />
              안내함·대기 {stages.counts.rest}
            </span>
            {urgent.length > 0 && <b className="text-rose-700">네이버 기한 급함 {urgent.length}</b>}
          </span>
        ) : (
          <span className="text-sm text-stone-700 tabular-nums">
            {sum.all}건 · <b className={sum.need ? "text-amber-700" : "text-stone-500"}>안내 안 한 것 {sum.need}건</b>
            {sum.redo > 0 && <> · <b className="text-amber-700">다시 안내? {sum.redo}건</b></>} · <b className={sum.npaySoon ? "text-rose-700" : "text-stone-500"}>네이버 기한 임박 {sum.npaySoon}건</b>
          </span>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
          <span className="flex rounded-lg bg-stone-100 p-0.5" role="group" aria-label="늦는 주문 보기">
            {[
              ["stage", "단계별"],
              ["table", "예전 표"],
            ].map(([k, label]) => (
              <button key={k} type="button" onClick={() => pickView(k)} aria-pressed={view === k} className={"rounded-md px-2 py-1 text-xs font-semibold " + (view === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
                {label}
              </button>
            ))}
          </span>
          {live?.at ? `주문 ${when(live.at)} 읽음` : "주문 자료를 읽는 중…"}
          <button type="button" onClick={refresh} className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-stone-500 hover:text-stone-800">
            <RefreshCw size={12} /> 새로 읽기
          </button>
        </span>
      </div>
      {view === "stage" ? (
        <>
          {msg && <p className="mx-4 mb-2 rounded-lg bg-stone-100 px-3 py-1.5 text-xs text-stone-700">{msg}</p>}
          <SendResults v={D.delay_send} />
          {!live ? (
            <p className="px-4 pb-4 text-sm text-stone-400">불러오는 중…</p>
          ) : (
            <>
              {plan?.known && (
                <>
                  <ShipTabs list={shipList} plan={plan} value={only} onChange={setOnly} />
                  <EtaAsk asks={asks} today={today} busy={vBusy} onSave={saveEta} />
                  <SendBar drafts={drafts} chosen={chosen} onOpen={() => setSending(chosen)} />
                </>
              )}
              <LateStages stages={seenStages} urgent={urgent} onDraft={draftFrom} openCard={openCard} dropManual={dropManual} watch={D.supply_watch?.items || []} vend={vend} ship={ship} />
            </>
          )}
        </>
      ) : (
      <>
      <p className="px-4 pb-2 text-xs text-stone-500">
        카페24 출고 전 주문(네이버페이 주문형·톡체크아웃 포함) 중 결제 다음 날부터 평일 2일↑이거나 입고 예정상 늦을 게 정해진 것. 평일 {NOTICE_DAYS}일↑이면 안내해요 · 리오더 안내를 보고 산 주문은 결제 후 7일 넘을 때만.
      </p>
      <div className="flex flex-wrap gap-1 px-4 pb-2">
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (filter === k ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200")}>
            {label} {count[k] ?? 0}
          </button>
        ))}
      </div>
      {msg && <p className="mx-4 mb-2 rounded-lg bg-stone-100 px-3 py-1.5 text-xs text-stone-700">{msg}</p>}
      {!live ? (
        <p className="px-4 pb-4 text-sm text-stone-400">불러오는 중…</p>
      ) : !shown.length ? (
        <p className="px-4 pb-4 text-sm text-stone-500">{filter === "all" ? "지금 늦는 주문이 없어요." : "여기에 해당하는 주문이 없어요."}</p>
      ) : (
        <div className="px-2 pb-3 sm:px-4">
          <div className="hidden grid-cols-[6rem_minmax(0,1fr)_9rem_5.5rem_7rem_11rem_6.5rem] gap-3 border-b border-stone-200 px-2 pb-1.5 text-[11px] font-medium text-stone-500 lg:grid">
            <span>주문일 · 며칠째</span>
            <span>상품 · 옵션</span>
            <span>입고·출고 예정</span>
            <span>채널</span>
            <span>네이버 발송기한</span>
            <span>손님 안내</span>
            <span />
          </div>
          <ul className="divide-y divide-stone-100">
            {shown.map((x) => (
              <Row key={x.id} x={x} open={open.has(x.id)} onToggle={() => toggle(x.id)} onDraft={() => setDraftOf(x)} openCard={openCard} dropManual={dropManual} />
            ))}
          </ul>
        </div>
      )}
      </>
      )}
      {sending && (
        <SendSheet
          list={sending}
          online={online}
          worker={D.cs_worker}
          plan={plan}
          today={today}
          now={now}
          onClose={() => setSending(null)}
          onSent={(t) => {
            setMsg(t);
            D.reload("delay_send");
          }}
        />
      )}
      {draftOf && (
        <DraftSheet
          row={draftOf.rows || draftOf.stage ? draftOf : shipList.find((x) => x.id === draftOf.id) || draftOf}
          today={today}
          now={now}
          splitFirst={!!draftOf.__split}
          inbox={inbox}
          online={online}
          onClose={() => setDraftOf(null)}
          saveCard={saveCard}
          openCard={openCard}
          drafts={D.delay_drafts?.items || {}}
          onDraftSaved={() => D.reload("delay_drafts")}
          worker={D.cs_worker}
          onSent={(t) => {
            setMsg(t);
            D.reload("delay_sent_manual");
            D.reload("delay_send");
          }}
        />
      )}
    </section>
    </>
  );
}

function StateChip({ x }) {
  if (x.state === "done")
    return (
      <span className="flex flex-col gap-0.5">
        <span className="w-fit rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800" title={x.notice.note}>
          {x.notice.via} {md(x.notice.on)} 안내함
        </span>
        {x.stale && <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">다시 안내? {x.stale}</span>}
      </span>
    );
  if (x.state === "planned") return <span className="w-fit rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">{x.planned.via} · {x.planned.note}</span>;
  if (x.state === "board") return <span className="w-fit rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-600" title="상품명 리오더 꼬리표(순차 출고)를 보고 산 주문 — 세원 11/11">리오더 안내 보고 주문 · {md(x.boardUntil)} 지나면 안내</span>;
  if (x.state === "watch") return <span className="w-fit rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-600">아직 평일 {x.days}일째 · 3일째부터 안내</span>;
  return <span className="w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">안내 안 함</span>;
}

function Row({ x, open, onToggle, onDraft, openCard, dropManual }) {
  const late = x.days >= NOTICE_DAYS;
  const np = x.np;
  const naver = x.place === "네이버페이";
  const canDraft = ["need", "watch", "board"].includes(x.state) || !!x.stale;
  return (
    <li className={"px-2 py-2.5 " + (x.state === "need" ? "bg-amber-50/40" : "")}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 lg:grid-cols-[6rem_minmax(0,1fr)_9rem_5.5rem_7rem_11rem_6.5rem] lg:items-start">
        {/* 주문일 · 며칠째 */}
        <div className="col-span-2 flex items-baseline gap-2 lg:col-span-1 lg:block">
          <span className="text-sm font-semibold text-stone-900 tabular-nums">{dayLabel(x.payDay)}</span>
          <span className={"text-xs font-semibold tabular-nums lg:block " + (late ? "text-rose-700" : "text-amber-700")}>{x.why}</span>
        </div>
        {/* 상품 · 옵션 */}
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <ul className="space-y-0.5">
            {x.lines.map((l, i) => (
              <li key={i} className="flex flex-wrap items-center gap-1 text-sm">
                <span className={"min-w-0 truncate " + (l.ship ? "text-stone-400 line-through" : "text-stone-900")}>{l.n}</span>
                {l.o && <span className="rounded bg-stone-800 px-1.5 py-px text-[11px] font-semibold text-white">{l.o}</span>}
                {l.q > 1 && <span className="text-xs text-stone-500">×{l.q}</span>}
                {l.ship ? (
                  <span className="text-[11px] text-stone-400">출고됨</span>
                ) : l.late ? (
                  <span className="rounded-full bg-rose-100 px-1.5 py-px text-[10px] font-bold text-rose-800">늦는 옵션</span>
                ) : ["ok", "due"].includes(l.eta.tone) ? (
                  <span className="rounded-full bg-emerald-100 px-1.5 py-px text-[10px] font-bold text-emerald-800">{l.eta.tone === "ok" ? "바로 가능" : "나갔는지 확인"}</span>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-[11px] text-stone-500">
            {x.name || "손님"}
            {x.tel4 ? ` · ${x.tel4}` : ""} ·{" "}
            <a href={orderAdminUrl(x.id)} target="_blank" rel="noreferrer" className="whitespace-nowrap font-mono hover:text-rose-700 hover:underline">
              {x.id}
            </a>
            {x.mixed && <span className="ml-1 whitespace-nowrap rounded-full bg-sky-50 px-1.5 py-px font-semibold text-sky-800">섞인 주문 — 가능한 것부터?</span>}
          </p>
        </div>
        {/* 입고·출고 예정 */}
        <div className="text-xs text-stone-700">
          <span className="text-[10px] text-stone-400 lg:hidden">입고·출고 예정 </span>
          {x.lines
            .filter((l) => !l.ship && !["ok"].includes(l.eta.tone))
            .map((l, i) => (
              <span key={i} className={"block " + (l.eta.tone === "none" ? "text-rose-700" : "")}>
                {l.eta.label}
              </span>
            ))}
          {x.lines.every((l) => l.ship || l.eta.tone === "ok") && <span className="text-emerald-700">재고 있음 — 출고 대기</span>}
        </div>
        {/* 채널 */}
        <div className="text-right lg:text-left">
          <span className={"inline-block rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset " + (PLACE_TONE[x.place] || PLACE_TONE.카페24)}>{x.place}</span>
        </div>
        {/* 네이버 발송기한 */}
        <div className="text-xs tabular-nums">
          {np ? (
            np.done ? (
              <span className="text-emerald-700">처리함 · 기한 {md(np.doneDeadline)}</span>
            ) : np.deadline ? (
              <span className={np.dday <= NPAY_SOON ? "font-bold text-rose-700" : "text-stone-600"}>
                {md(np.deadline)} {np.dday < 0 ? "지남" : np.dday === 0 ? "오늘" : `D-${np.dday}`}
                {np.queued ? " · 처리 맡김" : ""}
              </span>
            ) : (
              <span className="text-stone-400">—</span>
            )
          ) : x.place === "톡체크아웃" ? (
            <span className="text-stone-500">톡체크아웃 센터에서</span>
          ) : naver ? (
            <span className="text-stone-400">목록에 없음</span>
          ) : (
            <span className="text-stone-300 lg:inline hidden">—</span>
          )}
        </div>
        {/* 손님 안내 */}
        <div className="col-span-2 flex flex-wrap items-center gap-1 lg:col-span-1">
          <StateChip x={x} />
          {x.open.length > 0 && (
            <button type="button" onClick={() => openCard?.(x.open[0].csId)} className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100">
              답할 문의 있음 →
            </button>
          )}
          {x.contacts.filter((c) => c.kind !== "room").length > 0 && (
            <button type="button" onClick={onToggle} className="text-[11px] text-stone-400 hover:text-stone-700">
              {open ? "접기" : `연락 ${x.contacts.filter((c) => c.kind !== "room").length}`}
            </button>
          )}
        </div>
        {/* 버튼 */}
        <div className="col-span-2 flex justify-end lg:col-span-1">
          {naver && np && !np.done ? (
            // 주소 #… 로 가면 App 이 화면을 바꾸므로(#cs 등) 스크롤로만
            <button type="button" onClick={() => document.getElementById("npay-delay")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="flex items-center gap-1 rounded-lg border border-green-300 px-2.5 py-1.5 text-xs font-semibold text-green-800 hover:bg-green-50">
              <Truck size={12} /> 발송지연 칸
            </button>
          ) : canDraft ? (
            <button type="button" onClick={onDraft} className={"flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold " + (x.state === "need" || x.stale ? "bg-rose-700 text-white hover:bg-rose-800" : "border border-stone-200 text-stone-600 hover:border-rose-300")}>
              <MessageSquareText size={12} /> 안내 초안
            </button>
          ) : null}
        </div>
      </div>
      {open && (
        <ul className="mt-2 space-y-1 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
          {x.contacts
            .filter((c) => c.kind !== "room")
            .map((c, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-2">
                <span className="font-semibold text-stone-800">{c.via}</span>
                <span className="tabular-nums">{c.on ? when(c.on) : ""}</span>
                <span className="min-w-0 truncate text-stone-500">{c.note}</span>
                <span className="text-[10px] text-stone-400">{{ notice: "안내", planned: "보낼 예정", other: "다른 얘기", open: "답할 문의" }[c.kind] || ""}</span>
                {c.csId && (
                  <button type="button" onClick={() => openCard?.(c.csId)} className="text-rose-700 hover:underline">
                    카드 보기
                  </button>
                )}
                {c.mid && c.by === "ERP" && (
                  <button type="button" onClick={() => dropManual(c.mid)} className="text-stone-400 hover:text-rose-700" aria-label="기록 지우기">
                    <X size={11} />
                  </button>
                )}
              </li>
            ))}
        </ul>
      )}
    </li>
  );
}

/**
 * 12/4 [보내기] 결과 — 최근 12시간 delay_send 일감: 보내는 중 · 보냄 N · 안 보냄(출고됨 등) · 실패(빨강). 닫으면 이 기기에서 숨김.
 */
const SEEN_SEND = "poclo_delay_send_seen";
function SendResults({ v }) {
  const [seen, setSeen] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(SEEN_SEND) || "[]"));
    } catch {
      return new Set();
    }
  });
  const [now] = useState(() => Date.now());
  // 12/23 한꺼번에 보내기는 글마다 일감이 따로라 batch 로 묶어 한 줄로 보인다
  const sums = new Map();
  for (const x of v?.items || []) {
    const id = x.batch || x.id;
    if (seen.has(id) || now - new Date(x.at || 0).getTime() >= 12 * 3600e3) continue;
    const o = sums.get(id);
    if (!o) {
      sums.set(id, { ...x, id });
      continue;
    }
    const live = [o, x].find((y) => ["queued", "running"].includes(y.status));
    sums.set(id, { ...o, orders: [...(o.orders || []), ...(x.orders || [])], results: [...(o.results || []), ...(x.results || [])], status: live ? live.status : [o, x].some((y) => y.status === "error") ? "error" : "done", error: [...new Set([o.error, x.error].filter(Boolean))].join("; ") });
  }
  const list = [...sums.values()].slice(-5).reverse();
  if (!list.length) return null;
  const hide = (id) =>
    setSeen((s) => {
      const n = new Set(s);
      n.add(id);
      try {
        localStorage.setItem(SEEN_SEND, JSON.stringify([...n].slice(-80)));
      } catch {
        /* 무시 */
      }
      return n;
    });
  return (
    <div className="mx-4 mb-3 space-y-1.5">
      {list.map((x) => {
        const rs = x.results || [];
        const sent = rs.filter((r) => r.status === "sent");
        const skip = rs.filter((r) => r.status === "skip");
        const bad = rs.filter((r) => r.status === "error");
        const busy = ["queued", "running"].includes(x.status);
        const red = x.status === "error" || bad.length > 0;
        return (
          <div key={x.id} role={red ? "alert" : "status"} className={"flex flex-wrap items-start gap-x-2 gap-y-0.5 rounded-xl border px-3 py-2 text-xs " + (red ? "border-rose-300 bg-rose-50 text-rose-900" : busy ? "border-sky-200 bg-sky-50 text-sky-900" : "border-emerald-200 bg-emerald-50 text-emerald-900")}>
            {red ? <AlertTriangle size={13} className="mt-0.5 shrink-0" /> : busy ? <RefreshCw size={13} className="mt-0.5 shrink-0 animate-spin" /> : <Check size={13} className="mt-0.5 shrink-0" />}
            <span className="min-w-0 flex-1">
              <b>문자 {x.orders?.length || 0}건</b> · {when(x.at)} 맡김 ·{" "}
              {busy ? "사무실 PC가 보내는 중…" : `보냄 ${sent.length}${skip.length ? ` · 안 보냄 ${skip.length}` : ""}${bad.length ? ` · 실패 ${bad.length}` : ""}`}
              {x.status === "error" && x.error && !rs.length && <span className="block font-semibold">못 보냈어요 — {x.error}</span>}
              {[...skip, ...bad].map((r) => (
                <span key={r.order} className="block">
                  <span className="font-mono">{r.order}</span> — {r.status === "skip" ? "안 보냄" : "실패"}: {r.why}
                </span>
              ))}
            </span>
            {!busy && (
              <button type="button" onClick={() => hide(x.id)} className="shrink-0 text-stone-400 hover:text-stone-700" aria-label="닫기">
                <X size={13} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

const VIAS = ["문자", "카톡", "톡톡", "전화"];
/** 12/4 세원 맨 앞 줄 "[포클로] 상품명(색) 배송 안내드려요!" — 묶음은 묶음 상품, 주문 하나는 대표 늦는 상품 */
function headLine(row) {
  if (row.head) return `[포클로] ${row.head} 배송 안내드려요!`;
  const l = row.lead || (row.wait || [])[0] || (row.lines || []).find((x) => !x.ship && !x.eta?.stockOk) || (row.lines || []).find((x) => !x.ship);
  if (!l) return "[포클로] 배송 안내드려요!";
  const c = colorOf(l.o);
  return `[포클로] ${plainName(l.n)}${c ? `(${c})` : ""} 배송 안내드려요!`;
}
const BLANK_RE = new RegExp(`(${BLANK_SRC})`);
function DraftSheet({ row, today, now, inbox, online, onClose, saveCard, openCard, onSent, drafts = {}, worker = {}, onDraftSaved, splitFirst = false }) {
  const key = draftKey(row);
  const saved = drafts[key]?.text || null;
  const vals = useMemo(() => noticeVals(row), [row]);
  // 12/4 세원 OK 문구 ①②③ 중 기본 — 고른 종류는 고친 글과 같이 남는다(예전 11/11 틀은 '예전 글'로만)
  const [kind, setKind] = useState(() => (splitFirst ? "split" : drafts[key]?.kind || defaultKind(row, vals)));
  const [reorder, setReorder] = useState(false);
  const [partial, setPartial] = useState(!!row.mixed);
  const [sched, setSched] = useState(row.sched || "");
  const [edited, setEdited] = useState(saved); // 손으로 고친 글(있으면 이걸 씀) — 12/4 고친 글은 delay_drafts 에 남아 다시 열면 그대로
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveSt, setSaveSt] = useState("");
  const base = useMemo(() => (kind === "old" ? `${headLine(row)}\n${delayDraft(row, { reorder, partial, when: sched })}` : fillNotice(kind, vals)), [row, reorder, partial, sched, kind, vals]);
  const text = edited ?? base;
  const blank = draftBlank(text);
  // 고친 글 저장(멈추고 0.8초 뒤) — null 이면 지움(기본 글로)
  const timer = useRef(null);
  const persist = (t) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await changeKey(
          "delay_drafts",
          online,
          (v) => {
            const items = { ...((v || {}).items || {}) };
            if (t == null) delete items[key];
            else items[key] = { text: t.slice(0, 2000), kind, at: new Date().toISOString() };
            return { ...(v || {}), items };
          },
          { items: {} },
        );
        setSaveSt(t == null ? "" : "고친 글 저장됨");
        onDraftSaved?.();
      } catch (e) {
        setSaveSt("저장 못 함 — " + (e?.message || ""));
      }
    }, 800);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const regen = () => {
    setEdited(null);
    if (saved) persist(null);
  };
  // 묶음에서 보낼 주문 고르기(기본 전부)
  const [pick, setPick] = useState(() => new Set((row.rows || [row]).map((t) => t.id)));
  const npayBlock = !row.rows && isNpay(row) ? "네이버페이 주문은 문자를 보내지 않아요. 아래 '네이버페이 발송지연' 칸에서 처리해 주세요" : ""; // 12/20 세원
  // 12/4 세원 확정: 입고일이 ERP 입고 예정에 비었거나 지났으면 보내지 않는다(1차 ①②) — 입고 예정을 먼저 고친다
  const inBlock = ["split", "wait"].includes(kind) && vals.inBad ? `입고일 확인 필요 — 입고 예정에 적어 주세요 (${vals.inRaw || "비어 있음"})` : "";
  const [hapo, setHapo] = useState(false); // [먼저 보내기] — 이지어드민 합포 제외를 세원·지원이 했는지(skill: 이지어드민은 사람이 누름)
  const hapoBlock = kind === "split" && !row.rows && !hapo ? "이지어드민에서 합포 제외를 먼저 하고 '합포 제외 했어요'를 켜 주세요" : "";
  const sendBlock = npayBlock || (blank ? "빈칸을 채워야 보낼 수 있어요" : inBlock || hapoBlock || (!pick.size ? "보낼 주문을 골라 주세요" : pcBlock(worker, now)));
  const bal = useSmsBalance(online, worker, !npayBlock);
  const jobIds = useRef(new Map()); // 글 → 일감 번호 — 실패해 다시 눌러도 같은 번호
  const send = async () => {
    if (sendBlock) return;
    const orders = (row.rows || [row]).filter((t) => pick.has(t.id));
    const ask = `${orders.length}명에게 카페24 문자를 보낼까요?\n${costLine(orders.length, bal)}\n주문번호: ${orders.map((t) => t.id).join(", ")}\n\n${text}\n\n[확인]을 누르면 사무실 PC가 바로 보내요. 보내기 직전에 주문을 다시 읽어 출고·취소됐거나 오늘 이미 문자 보낸 주문은 빼요.`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    try {
      const r = await queueSends(online, sendJobs(orders.map((t) => ({ id: t.id, text, key })), { ids: jobIds.current }), today);
      onSent(r.sent ? `문자 ${r.sent}건 보내기를 사무실 PC에 맡겼어요 — 1분쯤 뒤 결과가 위에 떠요.${r.skipped ? ` 이미 맡겼거나 오늘 보낸 ${r.skipped}건은 뺐어요.` : ""}` : "이미 맡겼거나 오늘 문자를 보낸 주문이라 다시 보내지 않았어요.");
      onClose();
    } catch (e) {
      window.alert("맡기지 못했어요 — " + (e?.message || "다시 눌러 주세요"));
    } finally {
      setBusy(false);
    }
  };
  // 그 주문의 '답할 문의' 카드(초안을 넣을 수 있는 것)
  const card = useMemo(() => {
    const id = row.open[0]?.csId;
    return id ? inbox.find((y) => y.id === id) : null;
  }, [row, inbox]);
  const copy = async () => {
    if (blank) return;
    const ok = await copyText(text);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 1500);
  };
  // 12/4 묶음 초안(단계별 보기) — row.rows 가 있으면 같은 글을 그 주문들(고른 것) 전부에 보낸 것으로 적는다
  const targets = (row.rows || [row]).filter((t) => !row.rows || pick.has(t.id));
  const markSent = async (via) => {
    const ask = row.rows
      ? `이 묶음 주문 ${targets.length}건에 ${via}로 안내를 보냈다고 적을까요?\n${targets.map((t) => `${t.name || "손님"} ${t.id}`).join("\n")}`
      : `${row.name || "손님"} 주문(${row.id})에 ${via}로 안내를 보냈다고 적을까요?`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    try {
      const on = new Date().toISOString();
      const recs = targets.map((t) => ({ id: newId("ds"), order: t.id, on, via, note: row.rows ? `늦는 주문 묶음 안내 (ERP · ${row.title})` : "늦는 주문 안내 (ERP)", by: "ERP", text: text.slice(0, 800) }));
      await changeKey("delay_sent_manual", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), ...recs] }), { items: [] });
      onSent(row.rows ? `${row.title} 주문 ${recs.length}건 — '${via} 안내함'으로 적었어요.` : `${row.id} — '${via} 안내함'으로 적었어요.`);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  const toCard = async () => {
    if (!card || blank) return;
    setBusy(true);
    try {
      const at = new Date().toISOString();
      await saveCard({ ...card, draft: text, aiDraft: text, blanks: [], fills: {}, dups: [], confirmed: false, status: "ready", error: "", type: card.type || "배송", draftedAt: at, basis: ((card.basis || "") + " · 늦는 주문 안내 초안(세원 틀)").replace(/^ · /, "") });
      onSent(`${card.customer || "손님"} 문의 카드에 초안을 넣었어요 — '문의 답하기'에서 보고 보내 주세요.`);
      onClose();
      openCard?.(card.id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose} wide>
      <SheetHead title={row.rows ? `묶음 안내 초안 · ${row.title} · 주문 ${targets.length}건` : `안내 초안 · ${row.name || "손님"} · ${row.id}`} onClose={onClose} />
      <div className="space-y-3 overflow-y-auto px-4 py-3">
        {row.rows ? (
          <div className="rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-700">
            <p>
              늦는 상품 <b className="text-stone-900">{row.title}</b>
              {row.lines[0] ? ` — ${row.lines[0].eta.check ? "입고일 확인 필요 · " + row.lines[0].eta.check : row.lines[0].eta.label}` : ""}
            </p>
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-stone-600">
              {row.rows.map((t) => (
                <li key={t.id} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={pick.has(t.id)}
                    onChange={() =>
                      setPick((s) => {
                        const n = new Set(s);
                        if (n.has(t.id)) n.delete(t.id);
                        else n.add(t.id);
                        return n;
                      })
                    }
                    className="accent-rose-700"
                    aria-label={`${t.id} 보낼 주문`}
                  />
                  {t.name || "손님"} · <span className="font-mono">{t.id}</span> · 결제 {dayLabel(t.payDay)} · {t.place}
                  {t.ready?.length ? ` · 먼저 보낼 수 있음 ${t.ready.length}개` : ""}
                  {t.wait?.length > 1 ? ` · 다른 늦는 상품 ${t.wait.length - 1}개` : ""}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-amber-800">같은 글이 묶음 주문 전부에 가요 — 주문마다 다른 상품이 섞여 있으면 그 주문은 따로 초안을 써 주세요.</p>
          </div>
        ) : (
          <ul className="space-y-0.5 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-700">
            {row.lines.map((l, i) => (
              <li key={i}>
                <b className="text-stone-900">{l.n}</b> {l.o} {l.q > 1 ? `×${l.q}` : ""} — {l.ship ? "출고됨" : l.eta.stockOk ? "넥스트팩 재고 있음" : l.eta.check ? `입고일 확인 필요 · ${l.eta.check}` : l.eta.label}
              </li>
            ))}
            <li className="text-stone-500">
              결제 {dayLabel(row.payDay)} · {row.why} · {row.place}
            </li>
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="글 종류">
          {NOTICE_KINDS.filter(([k]) => k !== "split" || !row.rows).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setEdited(null);
                if (saved) persist(null);
              }}
              aria-pressed={kind === k}
              className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (kind === k ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200")}
            >
              {label}
            </button>
          ))}
          <span className={"ml-auto text-[11px] " + (vals.inBad ? "font-semibold text-rose-700" : vals.inEst ? "font-semibold text-amber-800" : "text-stone-500")}>
            입고일(ERP 입고 예정): {vals.inRaw || "비어 있음"}
            {vals.inEst && !vals.inBad && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-px text-amber-900">추정 — 맞는지 확인하고 보내기</span>}
          </span>
        </div>
        {kind === "split" && !row.rows && (
          <div className={"rounded-xl border px-3 py-2 text-xs " + (hapo ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
            <p className="font-semibold">먼저 보내기 — 되는 상품 {vals.ready || "없음"} · 남는 상품 {vals.late || "없음"}</p>
            <p className="mt-0.5">이지어드민에서 합포 제외는 세원·지원이 직접: 오른쪽 위 C/S(헤드폰) → 주문번호 검색 → 먼저 보낼 상품 체크 → 합포제외(1+1 은 두 장 따로). 두 번째 택배비는 우리가 내요.</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => copyText(row.id)} className="rounded-lg border border-amber-300 bg-white px-2 py-1 font-semibold text-amber-900 hover:bg-amber-100">
                주문번호 {row.id} 복사
              </button>
              <label className="flex items-center gap-1.5 font-semibold">
                <input type="checkbox" checked={hapo} onChange={(e) => setHapo(e.target.checked)} className="accent-emerald-700" /> 합포 제외 했어요
              </label>
            </div>
          </div>
        )}
        {kind === "old" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-1.5">
            <span className="text-xs text-stone-500">(일정)</span>
            <input value={sched} onChange={(e) => (setSched(e.target.value), regen())} placeholder="예: 11/23~27" className={"w-32 rounded-lg border px-2 py-1 text-sm " + (sched ? "border-stone-200" : "border-amber-300 bg-amber-50")} />
          </label>
          {row.mixed && (
            <label className="flex items-center gap-1.5 text-xs text-stone-700">
              <input type="checkbox" checked={partial} onChange={(e) => (setPartial(e.target.checked), regen())} className="accent-rose-700" />
              부분 배송 한 줄 ('가능한 것부터 먼저 보내 드릴까요?')
            </label>
          )}
          <label className="flex items-center gap-1.5 text-xs text-stone-700" title="11/17 세원이 고친 리오더 표기 상품판 둘째 줄 — 나머지는 틀 그대로">
            <input type="checkbox" checked={reorder} onChange={(e) => (setReorder(e.target.checked), regen())} className="accent-rose-700" />
            리오더판 둘째 줄 (11/17 세원 문구)
          </label>
        </div>
        )}
        {kind === "old" && reorder && <p className="text-[11px] text-amber-800">리오더판 둘째 줄의 '다음주 중'은 세원 문구 그대로예요 — 일정이 다르면 아래 글에서 고쳐 주세요.</p>}
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
          <span>아래 글을 바로 고쳐도 돼요 — 고친 글은 이 {row.rows ? "묶음" : "주문"}에 남아요.</span>
          {saveSt && <span className="text-emerald-700">{saveSt}</span>}
          {edited != null && (
            <button type="button" onClick={regen} className="ml-auto text-stone-500 underline-offset-2 hover:text-rose-700 hover:underline">
              기본 글로 되돌리기
            </button>
          )}
        </div>
        <textarea
          value={text}
          onChange={(e) => {
            setEdited(e.target.value);
            persist(e.target.value);
          }}
          rows={14}
          className={"w-full rounded-xl border px-3 py-2 text-sm leading-relaxed outline-none focus:border-rose-600 " + (blank ? "border-rose-400 bg-rose-50/30" : "border-stone-200")}
        />
        {blank && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
            <p className="font-semibold">빈칸이 남아 있어서 보내기·복사가 막혀 있어요{row.sched ? "" : " — 거래처 입고 예정에 아직 날짜가 없어요(입고 예정 탭)"}.</p>
            <p className="mt-1 leading-relaxed whitespace-pre-wrap text-stone-700">
              {text.split(BLANK_RE).map((part, i) =>
                BLANK_RE.test(part) ? (
                  <mark key={i} className="rounded bg-rose-600 px-0.5 font-bold text-white">
                    {part}
                  </mark>
                ) : (
                  <span key={i}>{part}</span>
                ),
              )}
            </p>
          </div>
        )}
        <p className="text-[11px] leading-relaxed text-stone-500">
          {kind === "old" ? "예전 세원 틀(11/11) + 맨 앞 줄(12/4)" : "세원 OK 문구(12/4) — ( ) 칸만 채워요"} · 카페24 문자라 네이버 문단 없음 · 취소 권하는 말 없음. [보내기]는 사무실 PC가 카페24 문자(LMS)로 보내요 — 보내기 직전에 주문을 다시 읽어 출고·취소된 주문은 빼요.
        </p>
        {!npayBlock && <SmsCost count={pick.size} bal={bal} />}
        <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
          <button type="button" onClick={send} disabled={!!sendBlock || busy} title={sendBlock} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-stone-300">
            <Send size={14} /> 보내기{row.rows ? ` (${pick.size}건)` : ""}
          </button>
          <button type="button" onClick={copy} disabled={blank} className="flex items-center gap-1.5 rounded-xl bg-stone-800 px-3 py-2 text-sm font-semibold text-white hover:bg-stone-900 disabled:bg-stone-300">
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "복사했어요" : "글 복사"}
          </button>
          {card && (
            <button type="button" onClick={toCard} disabled={blank || busy} className="flex items-center gap-1.5 rounded-xl border border-rose-300 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
              <MessageSquareText size={14} /> 이 주문 문의 카드에 초안으로
            </button>
          )}
          {row.room?.url && (
            <a href={row.room.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-sm text-stone-700 hover:border-rose-300">
              <ExternalLink size={13} /> {row.room.ch === "naver" ? "톡톡" : "카톡"} 방 열기
            </a>
          )}
          {sendBlock && !blank && <span className="w-full text-[11px] font-semibold text-amber-800">{sendBlock}</span>}
          <span className="ml-auto flex flex-wrap items-center gap-1 text-xs text-stone-500">
            보냈어요(직접):
            {VIAS.map((v) => (
              <button key={v} type="button" disabled={busy} onClick={() => markSent(v)} className="rounded-lg border border-stone-200 px-2 py-1 font-semibold text-stone-700 hover:border-emerald-400 hover:text-emerald-800">
                {v}
              </button>
            ))}
          </span>
        </div>
      </div>
    </Sheet>
  );
}
