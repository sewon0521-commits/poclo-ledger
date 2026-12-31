import { useEffect, useMemo, useState } from "react";
import { RotateCcw, RefreshCw, Copy, Check, ExternalLink, ChevronDown, ChevronRight, TriangleAlert, ChartColumn, ListChecks, Truck, Send } from "lucide-react";
import { loadKey, changeKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { costText } from "../lib/smsCost";
import { orderAdminUrl, when } from "../lib/cs";
import { todayStr } from "../lib/orderTrack";
import { newId } from "../lib/id";
import { pickItems, pickRows, c24JobsByReturn, C24_CS, refundQueue, returnRows, returnSummary, exchStock, draftOf, draftBlank, draftBlanks, smsDraft, SMS_KINDS, rateOf, pct, won, md, shortName, naverLabel, reasonParts, jobsByReturn, npFail, npReasonOf, NP_REASONS, KIND, KIND_TONE, CLS, STAGE_LABEL, STALE, DONE_KEEP } from "../lib/returns";
import { Sheet, SheetHead } from "./ShootBits";

/**
 * CS 관리 › 반품·교환 (lib/returns.js 머리말 — 11/24 방향성 창 전달, 1단계).
 * 사무실 PC(returns_track.py)가 10분마다 모은 반품·교환·취소를 한 줄씩 + 판단 초안(사유·배송비·7일·교환 재고·안내 글).
 * 세원 버튼은 ERP 기록만(넥스트팩 회수 접수함 · 입고됨 · 메모 · 사유 고침). 환불·손님에게 보내기·넥스트팩 입력은 안 한다.
 */

// 12/6 delay_send = 문자 [보내기] 일감(반품 손님 문자도 같은 길, purpose 'return') · cs_worker = 사무실 PC 가 반품 문자 보내기를 아는지(caps returnSms)
const KEYS = ["returns_live", "returns_stats", "returns_marks", "stock", "cs_templates", "np_returns", "np_pickup", "orders_track", "c24_return", "delay_send", "cs_worker"];
const FALLBACK = { returns_marks: { marks: {} }, stock: null, cs_templates: null, returns_live: null, returns_stats: null, np_returns: null, np_pickup: { items: [] }, orders_track: null, c24_return: { items: [] }, delay_send: { items: [] }, cs_worker: {} };
function useReturnsData(online) {
  const [d, setD] = useState({});
  useEffect(() => {
    let alive = true;
    const load = (k) =>
      loadKey(k, online, FALLBACK[k] ?? null)
        .then((v) => alive && setD((s) => ({ ...s, [k]: v })))
        .catch(() => {});
    KEYS.forEach(load);
    const off = onSettingsChange((k) => KEYS.includes(k) && load(k));
    const offs = KEYS.map((k) => watchKeys([k], () => load(k), 20000));
    return () => {
      alive = false;
      off();
      offs.forEach((f) => f());
    };
  }, [online]);
  const reload = (k) => loadKey(k, online, FALLBACK[k] ?? null).then((v) => setD((s) => ({ ...s, [k]: v })));
  return { ...d, reload, setD };
}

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

const VIEW_KEY = "poclo_returns_view";
const hit = (x, f) => (f === "open" ? x.stage !== "done" : f === "stale" ? x.stale : x.stage === f);
const CHANNEL_TONE = { 카페24: "bg-sky-50 text-sky-800 ring-sky-200", 네이버페이: "bg-green-50 text-green-800 ring-green-200", 톡체크아웃: "bg-yellow-50 text-yellow-900 ring-yellow-200" };
const STAGE_TONE = { req: "bg-amber-100 text-amber-900", pickup: "bg-sky-100 text-sky-900", check: "bg-violet-100 text-violet-900", refund: "bg-orange-100 text-orange-900", done: "bg-emerald-100 text-emerald-800" };

export default function ReturnsBoard({ online }) {
  const D = useReturnsData(online);
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem(VIEW_KEY) || "list";
    } catch {
      return "list";
    }
  });
  const pickView = (v) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* 무시 */
    }
  };
  const [filter, setFilter] = useState("open");
  const [open, setOpen] = useState(() => new Set());
  const [msg, setMsg] = useState("");
  const today = todayStr();
  const live = D.returns_live;
  const marks = useMemo(() => D.returns_marks?.marks || {}, [D.returns_marks]);
  const methods = useMemo(() => Object.fromEntries((D.orders_track?.rows || []).map((o) => [o.id, o.method || ""])), [D.orders_track]);
  const ctx = useMemo(() => ({ npRows: D.np_returns?.rows || [], jobs: jobsByReturn(D.np_pickup), methods, c24Jobs: c24JobsByReturn(D.c24_return) }), [D.np_returns, D.np_pickup, methods, D.c24_return]);
  const list = useMemo(() => (live ? returnRows(live, marks, today, ctx) : []), [live, marks, today, ctx]);
  const [pickOf, setPickOf] = useState(null);
  const npLive = D.np_pickup?.mode === "live";
  /** 넥스트팩 수거 접수 맡기기 — np_pickup 줄 + cs_queue 일감(사무실 PC 가 어사이드 넥스트팩 탭에서) */
  const queuePickup = async (x, form) => {
    const id = newId("np");
    const item = { id, rid: x.id, order: x.order, name: x.name, kind: form.kind, items: form.items, reason: form.reason, memo: form.memo, ...(form.swap ? { swap: form.swap } : {}), at: new Date().toISOString(), status: "queued" };
    await changeKey("np_pickup", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []).slice(-80), item] }), { items: [] });
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id, kind: "np_pickup", at: item.at }] }), { items: [] });
    D.reload("np_pickup");
    setMsg(npLive ? "사무실 PC에 맡겼어요 — 이미 들어가 있는지 먼저 확인하고, 없을 때만 접수해요. 1~2분 뒤 결과가 떠요." : "넥스트팩 미리보기를 맡겼어요 — 사무실 PC가 칸만 채워 보고 신청은 안 눌러요(세원 확인 뒤 켜요).");
  };
  // 11/30 세원 — 카페24 자사몰 반품접수 · 반품 처리(차감)를 ERP 버튼으로(lib/returns c24Of 머리말 · 사무실 PC c24_return.py)
  const [acceptOf, setAcceptOf] = useState(null);
  const c24Live2 = !!D.c24_return?.live2;
  const queueC24 = async (x, kind, extra) => {
    const id = newId("c24");
    const item = { id, rid: x.id, order: x.order, claim: x.cc || "", kind, name: x.name, items: x.items.map((it) => ({ n: it.n, o: it.o, q: it.q })), at: new Date().toISOString(), status: "queued", ...extra };
    await changeKey("c24_return", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []).slice(-80), item] }), { items: [] });
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id, kind: "c24_return", at: item.at }] }), { items: [] });
    D.reload("c24_return");
    setMsg(
      kind === "refund"
        ? extra?.step === "live"
          ? "카페24 환불 처리를 사무실 PC에 맡겼어요 — 1~2분 뒤 결과(결제사 취소 T)가 떠요."
          : extra?.step === "check"
            ? "결제사 취소 상태 다시 읽기를 맡겼어요 — 1분쯤 뒤 바뀌어요."
            : "환불 미리보기를 맡겼어요 — 사무실 PC가 카페24 반품 금액만 읽고 아무것도 안 눌러요. 1분쯤 뒤 [확인 창 열기]가 떠요."
        : kind === "accept"
        ? "카페24 반품접수를 사무실 PC에 맡겼어요 — 다른 화면으로 가도 돼요. 1분쯤 뒤 결과가 떠요."
        : c24Live2
          ? "카페24 반품 처리를 맡겼어요 — 1분쯤 뒤 결과가 떠요. 결제 취소(환불)는 세원이 카페24에서."
          : "반품 처리 미리보기를 맡겼어요 — 사무실 PC가 차감 금액만 넣어 보고 확인은 안 눌러요.",
    );
  };
  const processC24 = (x) => {
    const p = x.c24?.process;
    if (!p?.deduct) return;
    if (c24Live2 && !window.confirm(`환불액에서 ${won(p.deduct)} 차감하고 카페24 '반품 처리' 확인까지 누를까요?\n(${x.name || "손님"} · ${x.order})\n\n결제 취소(돈 돌려주기)는 안 해요 — 세원이 카페24 주문상세에서.`)) return;
    queueC24(x, "process", { deduct: p.deduct });
  };
  const liveC24 = async () => {
    if (!window.confirm("미리보기가 맞았어요? 다음부터 [카페24 반품 처리]를 누르면 사무실 PC가 카페24 확인까지 눌러요(결제 취소는 여전히 세원이).")) return;
    await changeKey("c24_return", online, (v) => ({ ...(v || {}), live2: true }), { items: [] });
    D.reload("c24_return");
  };
  // 12/6 [환불 처리] — 미리보기(preview) → 확인 창 → 세원이 한 번 더(live) · 결과 다시 읽기(check). lib/returns refundOf 머리말
  const [refundSheet, setRefundSheet] = useState(null);
  const queueRefund = (x, step, extra = {}) => queueC24(x, "refund", { step, ...extra });
  // 12/25 '환불 마무리' — 카페24 '반품 처리'까지 끝난 줄을 확인 창 한 번으로 한꺼번에(lib/returns refundQueue 머리말)
  const [batch, setBatch] = useState(null);
  const caps = D.cs_worker?.caps || [];
  const pcOn = !!D.cs_worker?.at && minutesAgo(D.cs_worker.at) < 3;
  const many = caps.includes("c24RefundMany");
  const queue = useMemo(() => refundQueue(list, D.c24_return), [list, D.c24_return]);
  const goBatch = async (rows) => {
    const at = new Date().toISOString();
    const b = newId("rb");
    const items = rows.map((q) => ({
      id: newId("c24"), rid: q.x.id, order: q.x.order, claim: q.x.cc, kind: "refund", step: "live", batch: b, name: q.x.name,
      items: q.x.items.map((it) => ({ n: it.n, o: it.o, q: it.q })), at, status: "queued", expect: { total: q.pv.total, amounts: q.pv.amounts, at: q.pv.at },
    }));
    // 두 번 눌러도 같은 반품이 두 번 안 들어가게 — 이미 맡겼거나 끝난 클레임은 뺀다
    let put = [];
    await changeKey("c24_return", online, (v) => {
      const cur = (v || {}).items || [];
      put = items.filter((i) => !cur.some((j) => j.claim === i.claim && j.kind === "refund" && j.step === "live" && ["queued", "running", "done"].includes(j.status)));
      return { ...(v || {}), items: [...cur.slice(-80), ...put] };
    }, { items: [] });
    if (put.length) await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), ...put.map((i) => ({ id: i.id, kind: "c24_return", at }))] }), { items: [] });
    D.reload("c24_return");
    setBatch(null);
    setMsg(put.length ? `${put.length}건 환불을 사무실 PC에 맡겼어요 — 한 건에 1~3분씩 차례로 해요. 다른 화면으로 가도 돼요.` : "이미 맡긴 건이라 다시 안 넣었어요.");
  };
  const npRefresh = async () => {
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id: newId("q"), kind: "np_recent", at: new Date().toISOString() }] }), { items: [] });
    setMsg("넥스트팩 최근 신청 다시 읽기를 맡겼어요 — 1분쯤 뒤 바뀌어요.");
  };
  const sum = returnSummary(list);
  const months = D.returns_stats?.months || [];
  const thisMonth = months[months.length - 1];
  const shown = list.filter((x) => hit(x, filter));
  const count = { open: sum.open, req: sum.req, pickup: sum.pickup, check: sum.check, refund: sum.refund, stale: sum.stale, done: sum.done };

  const refresh = async () => {
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id: newId("q"), kind: "returns", at: new Date().toISOString() }] }), { items: [] });
    setMsg("사무실 PC에 반품·교환 새로 읽기를 맡겼어요 — 1분쯤 뒤 바뀌어요.");
  };
  /** ERP 기록(returns_marks) — null 이면 그 칸을 지운다 */
  const mark = async (id, patch) => {
    const apply = (v) => {
      const all = { ...((v || {}).marks || {}) };
      const cur = { ...(all[id] || {}) };
      for (const [k, val] of Object.entries(patch)) {
        if (val == null || val === "") delete cur[k];
        else cur[k] = val;
      }
      if (Object.keys(cur).length) all[id] = cur;
      else delete all[id];
      return { ...(v || {}), marks: all };
    };
    D.setD((s) => ({ ...s, returns_marks: apply(s.returns_marks) })); // 화면 먼저
    try {
      await changeKey("returns_marks", online, apply, { marks: {} });
    } catch (e) {
      setMsg("저장하지 못했어요 — " + (e?.message || e));
    }
    D.reload("returns_marks");
  };
  const toggle = (id) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section className="rounded-2xl border border-stone-200 bg-white">
      {/* 11/28 세원 "반품·교환 왤캐 눈에 안 들어오지? 가독성 좋게" — 머리는 제목·보기만, 숫자는 아래 '지금 할 일' 칸으로 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 pb-3">
        <RotateCcw size={17} className="text-rose-700" />
        <h3 className="text-base font-bold text-stone-900">카페24·네이버 반품·교환</h3>
        {thisMonth && <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600">이번 달 반품률 <b className="text-stone-900">{pct(rateOf(thisMonth))}</b></span>}
        <nav className="ml-auto flex gap-1 rounded-xl bg-stone-100 p-1 text-sm" aria-label="반품·교환 보기">
          {[
            ["list", "한 건씩", ListChecks],
            ["stats", "통계", ChartColumn],
          ].map(([k, label, Icon]) => (
            <button key={k} type="button" onClick={() => pickView(k)} className={"flex items-center gap-1 rounded-lg px-3 py-1 font-semibold " + (view === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
              <Icon size={13} /> {label}
            </button>
          ))}
        </nav>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-3 text-[11px] text-stone-400">
        <span>{live?.at ? `카페24 ${when(live.at)} 읽음` : "자료를 읽는 중…"}</span>
        {D.np_returns?.at && <span>· 넥스트팩 {when(D.np_returns.at)}</span>}
        {D.np_returns?.error && (
          <span className="text-rose-600" title={D.np_returns.error}>
            · 넥스트팩 읽기 실패
          </span>
        )}
        <button type="button" onClick={refresh} className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800">
          <RefreshCw size={11} /> 새로 읽기
        </button>
        <button type="button" onClick={npRefresh} className="rounded-lg px-1.5 py-0.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800">
          넥스트팩 다시 읽기
        </button>
        <span className="ml-auto text-stone-400">환불·손님 연락은 세원이 누른 것만 해요</span>
      </div>
      {msg && <p className="mx-4 mb-2 rounded-lg bg-stone-100 px-3 py-1.5 text-xs text-stone-700">{msg}</p>}
      {view === "stats" ? (
        <Stats stats={D.returns_stats} />
      ) : (
        <>
          <RefundQueue rows={queue} waiting={list.filter((x) => x.stage === "refund" && x.refund?.step2 && minutesAgo(x.mark.refund?.on) < 360)} ready={many && pcOn} why={!many ? "사무실 PC 일꾼이 예전 코드예요 — 다시 켜야 돼요" : !pcOn ? "사무실 PC가 꺼져 있어요" : ""} onGo={setBatch} />
          <TodoTiles count={count} filter={filter} setFilter={setFilter} />
          {!live ? (
            <p className="px-4 pb-4 text-sm text-stone-400">{live === null ? "아직 모은 자료가 없어요 — 사무실 PC 가 10분 안에 처음 모아요." : "불러오는 중…"}</p>
          ) : !shown.length ? (
            <p className="px-4 pb-4 text-sm text-stone-500">{filter === "open" ? "지금 진행 중인 반품·교환이 없어요." : "여기에 해당하는 건이 없어요."}</p>
          ) : (
            <ul className="space-y-2.5 px-3 pb-4 sm:px-4">
              {shown.map((x) => (
                <Row key={x.id} x={x} open={open.has(x.id)} onToggle={() => toggle(x.id)} mark={mark} stock={D.stock} tpl={D.cs_templates} send={{ online, worker: D.cs_worker, jobs: (D.delay_send?.items || []).filter((j) => j.purpose === "return" && j.rid === x.id), reload: () => (D.reload("delay_send"), D.reload("returns_marks")) }} onPickup={() => setPickOf(x)} c24={{ live2: c24Live2, onAccept: () => setAcceptOf(x), onProcess: () => processC24(x), onLive: liveC24, refund: { worker: D.cs_worker, onPreview: () => queueRefund(x, "preview"), onOpen: () => setRefundSheet(x.id), onCheck: (since) => queueRefund(x, "check", { since }) } }} />
              ))}
            </ul>
          )}
        </>
      )}
      {refundSheet && list.find((r) => r.id === refundSheet) && (
        <RefundSheet
          x={list.find((r) => r.id === refundSheet)}
          onClose={() => setRefundSheet(null)}
          live={(D.cs_worker?.caps || []).includes("c24RefundLive")}
          onGo={(x, j) => queueRefund(x, "live", { expect: { total: j.preview.total, amounts: j.preview.amounts, at: j.preview.at }, previewId: j.id }).then(() => setRefundSheet(null))}
        />
      )}
      {batch && <RefundBatchSheet rows={batch} onClose={() => setBatch(null)} onGo={goBatch} />}
      {acceptOf && <AcceptSheet x={acceptOf} onClose={() => setAcceptOf(null)} onGo={(cs) => queueC24(acceptOf, "accept", { cs }).then(() => setAcceptOf(null))} />}
      {pickOf && <PickupSheet x={pickOf} live={npLive} ex={marks[pickOf.id]?.ex} exPc={(D.cs_worker?.caps || []).includes("exPart")} onClose={() => setPickOf(null)} onGo={(f) => queuePickup(pickOf, f).then(() => setPickOf(null))} />}
    </section>
  );
}

/** 11/28 '지금 할 일' 칸 — 누르면 그것만 거른다(예전 단계 띠 + 거르기 칩을 하나로) */
const TILES = [
  { k: "open", label: "진행 중", hint: "끝나지 않은 것 전부", tone: "stone" },
  { k: "req", label: "넥스트팩 회수 접수", hint: "세원이 접수 단추", tone: "amber", act: true },
  { k: "pickup", label: "회수 중", hint: "기사님이 가지러 감", tone: "sky" },
  { k: "check", label: "입고·검수", hint: "검수 뒤 환불·교환", tone: "violet" },
  { k: "refund", label: "환불하러 감", hint: "카페24에서 환불", tone: "orange", act: true },
  { k: "stale", label: "오래 멈춤", hint: "기준보다 늦어짐", tone: "rose", act: true },
  { k: "done", label: `완료(${DONE_KEEP}일)`, hint: "환불·교환 끝", tone: "emerald" },
];
const TILE_TONE = {
  stone: ["text-stone-900", "ring-stone-800 bg-stone-50"],
  amber: ["text-amber-700", "ring-amber-500 bg-amber-50"],
  sky: ["text-sky-700", "ring-sky-500 bg-sky-50"],
  violet: ["text-violet-700", "ring-violet-500 bg-violet-50"],
  orange: ["text-orange-700", "ring-orange-500 bg-orange-50"],
  rose: ["text-rose-700", "ring-rose-500 bg-rose-50"],
  emerald: ["text-emerald-700", "ring-emerald-500 bg-emerald-50"],
};
function TodoTiles({ count, filter, setFilter }) {
  return (
    <div className="grid grid-cols-3 gap-2 px-4 pb-4 sm:grid-cols-7">
      {TILES.map((t) => {
        const n = count[t.k] ?? 0;
        const on = filter === t.k;
        const [num, ring] = TILE_TONE[t.tone];
        const hot = t.act && n > 0;
        return (
          <button
            key={t.k}
            type="button"
            onClick={() => setFilter(t.k)}
            className={"rounded-xl px-3 py-2.5 text-left ring-1 transition-colors " + (on ? "ring-2 " + ring : hot ? "bg-white ring-stone-200 hover:bg-stone-50" : "bg-white ring-stone-200 hover:bg-stone-50")}
          >
            <span className="block truncate text-xs font-semibold text-stone-600">{t.label}</span>
            <span className={"block text-2xl leading-tight font-bold tabular-nums " + (n ? num : "text-stone-300")}>{n}</span>
            <span className={"block truncate text-[11px] " + (hot ? "font-semibold " + num : "text-stone-400")}>{hot ? "할 일 있어요" : t.hint}</span>
          </button>
        );
      })}
    </div>
  );
}

const BAR = { req: "border-l-amber-400", pickup: "border-l-sky-400", check: "border-l-violet-400", refund: "border-l-orange-400", done: "border-l-emerald-400" };
const NEXT = {
  req: "넥스트팩 회수 접수가 필요해요",
  pickup: "기사님이 가지러 가는 중",
  check: "넥스트팩 검수 뒤 환불·교환은 세원이 카페24·네이버에서",
  refund: "카페24에서 차감 → [확인]까지만 (카드·간편결제 환불은 맨 위에서 한 번에)",
  done: "끝났어요",
};
function Row({ x, open, onToggle, mark, stock, tpl, onPickup, c24, send }) {
  const waitText = x.stage === "done" ? `${md(x.since)} 끝` : `${md(x.since)}부터 평일 ${x.waited}일째`;
  const bad = x.stage === "req" && !x.np ? npFail(x.job) : null; // 12/23 수거 신청이 안 된 줄 — 이유를 쉬운 말로(lib/returns npFail)
  const staleWhy = x.stale ? (x.np?.state === "redo" ? "넥스트팩 다시 신청 필요" : bad ? bad.head : x.job?.status === "error" ? "넥스트팩 접수 실패" : STALE[x.stage] != null ? `오래 멈춤 — 기준 ${STALE[x.stage]}일` : "오래 멈춤") : "";
  return (
    <li className={"rounded-xl border border-l-4 border-stone-200 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] " + (x.stale ? "border-l-rose-500" : BAR[x.stage] || "border-l-stone-300")}>
      <div className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-start sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
            <b className="mr-0.5 text-base leading-tight text-stone-900">{x.name || "손님"}</b>
            <span className={"rounded-md px-1.5 py-0.5 font-bold ring-1 ring-inset " + KIND_TONE[x.kind]}>{KIND[x.kind]}</span>
            <span className={"rounded-full px-2.5 py-0.5 font-bold " + STAGE_TONE[x.stage]}>{STAGE_LABEL[x.stage]}</span>
            <span className={"tabular-nums " + (x.stale ? "font-bold text-rose-700" : "text-stone-500")}>
              {waitText}
              {staleWhy && ` · ${staleWhy}`}
            </span>
          </div>
          <ul className="space-y-0.5">
            {x.items.map((it, i) => (
              <li key={i} className="flex flex-wrap items-center gap-1.5">
                <span className="min-w-0 text-[15px] font-semibold break-keep text-stone-800">{shortName(it.n)}</span>
                {it.o && <span className="rounded-md bg-stone-800 px-1.5 py-px text-xs font-semibold text-white">{it.o}</span>}
                {it.q > 1 && <span className="text-sm text-stone-500">×{it.q}</span>}
              </li>
            ))}
          </ul>
          <Reason text={x.reason} cls={x.kind !== "C" ? x.cls : null} />
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-500">
            <span className={"rounded px-1.5 py-px font-semibold ring-1 ring-inset " + (CHANNEL_TONE[x.channel] || CHANNEL_TONE.카페24)}>{x.channel}</span>
            <a href={orderAdminUrl(x.order)} target="_blank" rel="noreferrer" className="font-mono text-[11px] hover:text-rose-700 hover:underline">
              {x.order}
            </a>
            <NpChip x={x} />
            {x.nps && <span className="text-green-800">{naverLabel(x.nps)}</span>}
            {x.mark.memo && <span className="text-stone-700">메모: {x.mark.memo}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:w-56 sm:items-end">
          {bad ? (
            <p title={bad.raw} className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 ring-1 ring-rose-200">
              <b>{bad.head}</b> — {bad.text}
            </p>
          ) : (
            <p className={"text-xs sm:text-right " + (x.needNp ? "font-semibold text-amber-800" : "text-stone-500")}>{NEXT[x.stage] || x.how}</p>
          )}
          <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
            <Actions x={x} mark={mark} onPickup={onPickup} rf={c24?.refund} />
          </div>
          {x.c24 && c24 && <C24Box x={x} {...c24} />}
          <button type="button" onClick={onToggle} className="flex items-center gap-0.5 self-start rounded-lg px-1.5 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-100 hover:text-stone-800 sm:self-end">
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} 판단 보기
          </button>
        </div>
      </div>
      {open && <Judge x={x} mark={mark} stock={stock} tpl={tpl} send={send} />}
    </li>
  );
}

function Reason({ text, cls }) {
  const { body, pick } = reasonParts(text);
  return (
    <div className="mt-1.5 flex flex-wrap items-start gap-1.5">
      {cls && <span className={"shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold " + (cls === "change" ? "bg-stone-100 text-stone-600" : "bg-rose-100 text-rose-800")}>{CLS[cls]}</span>}
      {body || pick ? (
        <p className="line-clamp-2 min-w-0 rounded-lg bg-stone-50 px-2.5 py-1 text-sm text-stone-700">
          {body && `“${body}”`}
          {pick && <span className="ml-1 text-xs text-stone-500">고른 사유: {pick}</span>}
        </p>
      ) : (
        <span className="text-xs text-stone-400">손님이 사유를 안 적었어요</span>
      )}
    </div>
  );
}

const nowIso = () => new Date().toISOString();
const JOB = {
  queued: ["사무실 PC 대기", "bg-sky-100 text-sky-900"],
  running: ["넥스트팩 접수 중…", "bg-sky-100 text-sky-900"],
  preview: ["미리보기 끝 · 신청 안 함", "bg-stone-100 text-stone-700"],
  done: ["넥스트팩 접수됨", "bg-emerald-100 text-emerald-800"],
  error: ["넥스트팩 접수 실패", "bg-rose-100 text-rose-800"],
};
/** 넥스트팩 쪽 상태 — 최근 신청에서 맞춘 줄 · ERP 버튼으로 맡긴 접수 */
function NpChip({ x }) {
  const out = [];
  if (x.np) {
    // 11/28 넥스트팩 새 '반품 내역' — 상태 글(양품·검수 전·이동 중·불량 …)을 그대로, 양품화 결과(grade)로 색
    const t = x.np.stat ? `넥스트팩 ${x.np.stat}` : x.np.state === "done" ? "넥스트팩 수거 완료" : x.np.state === "visit" ? `넥스트팩 ${md(x.np.visit)} 방문 예정` : x.np.state === "redo" ? "넥스트팩 다시 신청 필요" : `넥스트팩 ${x.np.note || "접수됨"}`;
    const bad = x.np.state === "redo" || x.np.grade === "bad" || x.np.grade === "hold";
    out.push(
      <span key="np" title={x.np.note} className={"rounded-full px-2 py-px text-[11px] font-semibold " + (bad ? "bg-rose-100 text-rose-800" : x.np.grade === "wait" ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800")}>
        {t}
      </span>,
    );
  }
  // 11/30 넥스트팩 반품 내역에 이 주문이 보이면(x.np) 접수된 것 — PC 가 신청 직후 목록에서 못 봐 '실패'로 적었어도 안 띄운다(11/29 김화영 주문)
  // 12/23 아직 '회수 접수 필요'인 줄의 실패는 단추 위 빨간 글이 대신한다(같은 말 두 번 안 뜨게)
  if (x.job && !(x.np && ["done", "error"].includes(x.job.status)) && !(x.stage === "req" && x.job.status === "error")) {
    const [label, tone] = x.job.status === "done" && x.job.already ? ["넥스트팩에 이미 들어가 있었어요", JOB.done[1]] : JOB[x.job.status] || [x.job.status, "bg-stone-100 text-stone-600"];
    out.push(
      <span key="job" title={x.job.error || ""} className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + tone}>
        {label}
      </span>,
    );
  }
  return out;
}

function Actions({ x, mark, onPickup, rf }) {
  if (x.kind === "C") return null;
  const busy = x.job && ["queued", "running"].includes(x.job.status);
  if (x.stage === "req")
    return (
      <>
        {!x.mark.np && (
          <button type="button" onClick={() => mark(x.id, { np: { on: nowIso() } })} className="text-[11px] text-stone-400 hover:text-stone-700" title="넥스트팩에서 직접 접수했으면 기록만 남겨요">
            직접 접수했어요
          </button>
        )}
        <button type="button" disabled={busy} onClick={onPickup} className="flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50">
          <Truck size={12} /> {busy ? "넥스트팩 접수 맡김" : !x.np && x.job?.status === "error" ? "수거 다시 신청" : "넥스트팩 수거 접수"}
        </button>
      </>
    );
  if (x.stage === "pickup")
    return (
      <>
        {x.mark.np && (
          <button type="button" onClick={() => mark(x.id, { np: null })} className="text-[11px] text-stone-400 hover:text-stone-700">
            {md(x.mark.np.on)} 직접 접수 기록 · 되돌리기
          </button>
        )}
        <button type="button" onClick={() => mark(x.id, { arrived: { on: nowIso() } })} className="rounded-lg border border-violet-300 px-2.5 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-50">
          입고됐어요
        </button>
        {x.refund?.auto && <RefundGo x={x} mark={mark} rf={rf} />}
      </>
    );
  if (x.stage === "check")
    return (
      <>
        {x.mark.arrived && !x.col && (
          <button type="button" onClick={() => mark(x.id, { arrived: null })} className="text-[11px] text-stone-400 hover:text-stone-700">
            {md(x.mark.arrived.on)} 입고 표시 · 되돌리기
          </button>
        )}
        {x.refund && <RefundGo x={x} mark={mark} rf={rf} />}
      </>
    );
  if (x.stage === "refund") return x.refund ? <RefundGo x={x} mark={mark} rf={rf} /> : null;
  if (x.stage === "done" && ["live", "check"].includes(x.c24Job?.refund?.step)) return <RefundResult j={x.c24Job.refund} onCheck={rf?.onCheck} />;
  return null;
}

/**
 * [환불하러 가기] (12/4 세원 — lib/returns refundOf 머리말). 돈은 카페24 화면에서 세원이 — 여기선 주문번호 복사 + 카페24 화면 새 탭 + '환불하러 감' 칸으로.
 * 새 탭은 누른 그 순간에 열어야 막히지 않아서 저장보다 먼저 연다.
 */
function RefundGo({ x, mark, rf }) {
  const [copied, setCopied] = useState(false);
  const r = x.refund;
  const going = x.stage === "refund";
  const go = () => {
    window.open(r.url, "_blank", "noopener");
    copyText(x.order).then((ok) => {
      setCopied(ok);
      if (ok) setTimeout(() => setCopied(false), 2000);
    });
    if (!going) mark(x.id, { refund: { on: nowIso() } });
  };
  return (
    <div className={"w-full rounded-xl border px-3 py-2 text-left " + (going ? "border-orange-200 bg-orange-50" : "border-emerald-200 bg-emerald-50/70")}>
      <p className="text-[11px] font-semibold text-stone-500">넥스트팩 {x.np?.stat || "양품"} · {going ? `${md(x.mark.refund.on)} 환불하러 감` : r.go ? "환불할 차례" : "카페24 반품 처리됨"}</p>
      {!r.auto && x.deduct && <Deduct d={x.deduct} />}
      {r.amount != null && (
        <p className={"mt-0.5 text-stone-700 " + (r.auto ? "text-sm" : "text-xs")}>
          {r.auto ? "카페24 총 환불액 " : "환불 약 "}<b className={"text-stone-900 tabular-nums " + (r.auto ? "text-lg" : "")}>{won(r.amount)}</b>
          {!r.auto && <span className="text-stone-500"> (쿠폰·할인은 카페24가 더 빼요)</span>}
        </p>
      )}
      <p className="text-[11px] text-stone-600">{r.how}</p>
      {r.cash && <p className="text-[11px] font-semibold text-amber-800">{r.cash}</p>}
      {r.auto && <RefundAuto x={x} rf={rf} />}
      {r.go && (
      <>
      <button type="button" onClick={go} className={"mt-1.5 flex w-full items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold " + (going ? "border border-orange-300 bg-white text-orange-800 hover:bg-orange-100" : "bg-emerald-700 text-white hover:bg-emerald-800")}>
        <ExternalLink size={12} /> {going ? "카페24 다시 열기" : "환불하러 가기"}
        {r.step2 && x.deduct?.deduct ? ` · ${won(x.deduct.deduct)} 빼기` : ""}
      </button>
      <p className="mt-1 text-[10px] text-stone-400">{copied ? `주문번호 ${x.order} 복사했어요` : r.auto ? "직접 하려면 — 주문번호 복사 + 카페24 화면 새 탭" : "누르면 카페24가 새 탭으로 — 차감하고 [확인]까지만 하면 돼요"}</p>
      </>
      )}
      {going && (
        <button type="button" onClick={() => mark(x.id, { refund: null })} className="mt-0.5 text-[10px] text-stone-400 hover:text-stone-700">
          입고·검수로 되돌리기
        </button>
      )}
    </div>
  );
}

/** 12/25 카페24에서 환불액에서 뺄 돈 — 주문번호를 눌러 7만 원 넘게 샀는지 안 봐도 되게 크게 */
function Deduct({ d }) {
  if (d.deduct == null)
    return (
      <div className="mt-1 rounded-lg bg-rose-100 px-2.5 py-1.5">
        <p className="text-sm font-bold text-rose-800">뺄 돈 — 확인 필요</p>
        <p className="text-[11px] text-rose-800">{d.check}</p>
      </div>
    );
  return (
    <div className="mt-1 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-stone-200">
      <p className="text-[11px] font-semibold text-stone-500">환불액에서 뺄 돈</p>
      <p className="text-2xl leading-tight font-extrabold text-rose-700 tabular-nums">{d.deduct ? won(d.deduct) : "0원 · 안 빼요"}</p>
      <p className="text-[11px] text-stone-600">{d.why}</p>
    </div>
  );
}

const Q_TONE = { ready: "bg-emerald-100 text-emerald-800", differ: "bg-amber-100 text-amber-900", wait: "bg-stone-100 text-stone-600", stop: "bg-stone-100 text-stone-600", busy: "bg-sky-100 text-sky-900", done: "bg-emerald-600 text-white", error: "bg-rose-100 text-rose-800" };
const Q_LABEL = { ready: "환불할 수 있어요", differ: "뺀 돈 확인", wait: "금액 읽는 중", stop: "직접 해 주세요", busy: "환불하는 중", done: "환불 끝", error: "멈췄어요" };
/**
 * 환불 마무리 (12/25 세원) — 카페24에서 차감·[확인]까지 끝낸 자사몰 반품. 체크된 줄만 확인 창으로.
 * 뺀 배송비가 규칙과 다르거나 전에 멈춘 줄은 체크를 꺼 둔다(세원이 켜면 넣을 수 있음).
 */
function RefundQueue({ rows, waiting, ready, why, onGo }) {
  const [flip, setFlip] = useState({}); // 세원이 바꾼 체크만
  if (!rows.length && !waiting.length) return null;
  const can = (q) => ["ready", "differ", "error"].includes(q.state) && q.pv && q.total > 0;
  const on = (q) => can(q) && (flip[q.x.cc] ?? q.state === "ready");
  const picked = rows.filter(on);
  const sum = picked.reduce((n, q) => n + q.total, 0);
  return (
    <div className="mx-4 mb-4 rounded-2xl border-2 border-rose-200 bg-rose-50/60 p-3.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h4 className="text-base font-bold text-stone-900">환불 마무리</h4>
        <p className="text-xs text-stone-600">카페24에서 차감하고 [확인]까지 누른 반품 — 수거완료·환불완료는 사무실 PC가 해요</p>
      </div>
      {rows.length > 0 && (
        <ul className="mt-2 divide-y divide-rose-100 rounded-xl bg-white">
          {rows.map((q) => (
            <li key={q.x.id} className="flex items-start gap-2.5 px-3 py-2">
              <input type="checkbox" aria-label={`${q.x.name || "손님"} 환불에 넣기`} disabled={!can(q)} checked={on(q)} onChange={(e) => setFlip((f) => ({ ...f, [q.x.cc]: e.target.checked }))} className="mt-1 h-4 w-4 shrink-0 accent-rose-700 disabled:opacity-30" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <b className="text-sm text-stone-900">{q.x.name || "손님"}</b>
                  <span className="min-w-0 truncate text-xs text-stone-500">{q.x.items.map((it) => shortName(it.n) + (it.q > 1 ? ` ×${it.q}` : "")).join(" · ")}</span>
                  <span className={"rounded-full px-2 py-px text-[11px] font-semibold " + Q_TONE[q.state]}>{Q_LABEL[q.state]}</span>
                </p>
                {q.state === "error" && (
                  <p className="text-xs font-semibold text-stone-800">
                    {when(q.live.endAt || q.live.at)}에 멈췄어요{q.noPay ? " · 환불은 안 나갔어요" : ""} — 왼쪽을 체크하고 다시 누르면 돼요
                  </p>
                )}
                {q.differ && <p className="text-xs font-semibold text-amber-800">{q.differ}</p>}
                {q.text && <p className={"text-[11px] " + (q.state === "error" ? "text-stone-500" : "text-amber-800")}>{q.text}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-bold text-stone-900 tabular-nums">{q.total != null ? won(q.total) : "—"}</p>
                {q.cut != null && <p className="text-[11px] text-stone-500 tabular-nums">배송비 {won(q.cut + q.far)} 뺌</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && <p className="mt-2 text-xs text-stone-600">카페24에서 [확인]을 누르면 1분쯤 뒤 여기에 떠요: {waiting.map((x) => x.name || "손님").join(", ")}</p>}
      {rows.some(can) && (
        <>
          <button type="button" disabled={!ready || !picked.length} onClick={() => onGo(picked)} className="mt-2.5 w-full rounded-xl bg-rose-700 px-4 py-3 text-base font-bold text-white hover:bg-rose-800 disabled:opacity-40">
            {picked.length ? `${picked.length}건 한 번에 환불 · ${won(sum)}` : "환불할 줄을 골라 주세요"}
          </button>
          {why && <p className="mt-1 text-xs font-semibold text-amber-800">{why}</p>}
        </>
      )}
    </div>
  );
}
/** 확인 창 한 번 — 손님·뺀 배송비·환불액·합계를 보고 누르면 돈이 나간다 */
function RefundBatchSheet({ rows, onClose, onGo }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const sum = rows.reduce((n, q) => n + q.total, 0);
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`${rows.length}건 환불할까요?`} onClose={onClose} />
      <div className="space-y-3 overflow-y-auto p-4 text-sm">
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200">
          {rows.map((q) => (
            <li key={q.x.id} className="flex items-start justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <p className="font-semibold text-stone-900">{q.x.name || "손님"}</p>
                <p className="truncate text-xs text-stone-500">{(q.pv.items || []).map((it) => `${shortName(it.n)}${it.q > 1 ? ` ×${it.q}` : ""}`).join(" · ")}</p>
                <p className="text-xs text-stone-500">
                  상품 {won(q.pv.orderPrice)} − 배송비 {won(q.cut)}
                  {q.far ? ` − 도서·산간 배송비 ${won(q.far)}` : ""}
                  {q.pv.orderPrice - q.cut - q.far - q.total > 0 ? ` − 쿠폰·할인 ${won(q.pv.orderPrice - q.cut - q.far - q.total)}` : ""}
                </p>
                {(q.differ || (q.state === "differ" && q.text)) && <p className="text-xs font-semibold text-amber-800">{q.differ || q.text}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="font-bold text-stone-900 tabular-nums">{won(q.total)}</p>
                <p className="text-xs text-stone-500">{q.pv.amounts?.[0]?.method === "point" ? "간편결제 취소" : "카드 취소"}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="flex justify-between text-lg font-bold text-stone-900">
          <span>합계 {rows.length}건</span>
          <span className="tabular-nums">{won(sum)}</span>
        </p>
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-900">누르면 사무실 PC가 한 건씩 수거완료 → 환불완료를 눌러요. 손님에게 돈이 나가고 되돌릴 수 없어요. 카페24 금액이 위와 1원이라도 다르면 그 건만 멈춰요.</p>
        {err && <p className="text-xs font-semibold text-rose-700">{err}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 px-4 py-3">
        <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-stone-500">
          닫기
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onGo(rows);
            } catch (e) {
              setErr("맡기지 못했어요 — " + (e?.message || e));
              setBusy(false);
            }
          }}
          className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-40"
        >
          {rows.length}건 {won(sum)} 환불하기
        </button>
      </div>
    </Sheet>
  );
}

/**
 * 12/6 [환불 처리] 칸 — 반품처리중(R3x) 카페24 카드 결제 줄. 사무실 PC c24_return.refund(③ 머리말).
 *  ① [환불 처리] = 미리보기 맡김(카페24 반품 API 만 읽음) → ② [확인 창 열기] → RefundSheet 에서 세원이 한 번 더 → ③ live(수거완료 → 환불 처리 창 [환불완료처리]) → 결제사 취소 T(부분이면 M + 취소일) 확인.
 *  12/7 실제 실행 켬 — 사무실 PC 가 카페24 확인 창 글을 보고 PG 취소 확인 창만 '확인'(다른 창은 '취소'하고 멈춤), 화면 총 환불액이 미리보기와 1원이라도 다르면 안 누름.
 */
const PREVIEW_MIN = 110; // 미리보기 뒤 이 분이 지나면 다시(사무실 PC 는 2시간 넘으면 안 함)
/** 결제사 취소 끝 = 전체 취소 T 또는 부분 취소 M + 취소일(반품은 보통 부분 취소라 M) — c24_return.pg_ok 와 같은 규칙 */
const pgDone = (pg) => pg?.status === "T" || (pg?.status === "M" && !!pg?.date);
const pgText = (pg) => (pg?.status === "T" ? "결제사 취소 끝(T)" : pg?.status === "M" ? (pg?.date ? "결제사 부분 취소 끝(M)" : "결제사 부분 취소 — 취소일 아직(M)") : pg?.status === "F" ? "결제사 취소 아직(F)" : "결제사 취소 기록 아직 없음");
function RefundAuto({ x, rf }) {
  const a = x.refund.auto;
  const j = x.c24Job?.refund;
  const caps = rf?.worker?.caps || [];
  const pcOn = !!rf?.worker?.at && minutesAgo(rf.worker.at) < 3;
  const busy = c24Busy(j);
  const pv = j?.status === "preview" && j.step !== "live" ? j.preview : null;
  const old = pv && minutesAgo(pv.at) > PREVIEW_MIN;
  const block = a.block || (!caps.includes("c24Refund") ? "사무실 PC 일꾼(PocloReels)이 예전 코드예요 — 다시 켜야 돼요" : !pcOn ? "사무실 PC가 꺼져 있어요" : "");
  const live = j?.step === "live" || (j?.step === "check" && j.status !== "error");
  return (
    <div className="mt-1.5 space-y-1 rounded-lg border border-rose-200 bg-white px-2.5 py-2">
      <p className="text-[11px] font-bold text-rose-800">이 건만 환불 처리 — 수거완료 → 환불(결제 취소)</p>
      {live && j.status !== "error" && !busy ? (
        <RefundResult j={j} onCheck={rf?.onCheck} />
      ) : busy ? (
        <p className="text-[11px] font-semibold text-sky-800">{j.step === "live" ? "사무실 PC가 카페24에서 환불 처리 중… (1~2분)" : j.step === "check" ? "결제사 취소 상태 읽는 중…" : "사무실 PC가 미리보기 중… (아무것도 안 누름)"}</p>
      ) : pv && !old ? (
        pv.stops?.length ? (
          <>
            <p className="text-[11px] font-semibold text-rose-800">세원이 직접 — {pv.stops.join(" · ")}</p>
            <button type="button" disabled={!!block} onClick={rf?.onPreview} className="text-[11px] font-semibold text-stone-600 underline disabled:opacity-40">
              다시 미리보기
            </button>
          </>
        ) : (
          <button type="button" onClick={rf?.onOpen} className="w-full rounded-lg bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800">
            확인 창 열기 · 카드 {won(pv.total)}
          </button>
        )
      ) : (
        <>
          {j?.status === "error" && <p className="text-[11px] font-semibold text-rose-700">{j.step === "live" ? "환불 처리 멈춤" : "미리보기 실패"} — {j.error}</p>}
          {old && <p className="text-[11px] text-amber-800">미리보기가 오래됐어요 — 다시 해 주세요</p>}
          <button type="button" disabled={!!block} onClick={rf?.onPreview} title={block} className="w-full rounded-lg bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-40">
            환불 처리 (미리보기부터)
          </button>
          {block ? <p className="text-[11px] font-semibold text-amber-800">{block}</p> : <p className="text-[10px] text-stone-400">먼저 금액만 읽어 와요 — 실제 환불은 확인 창에서 한 번 더 눌러야</p>}
        </>
      )}
    </div>
  );
}
/** 환불 처리 결과 — 결제사 취소(T, 부분 취소면 M + 취소일)까지 */
function RefundResult({ j, onCheck }) {
  const pg = j.result?.pg;
  const ok = pgDone(pg);
  return (
    <div className="space-y-0.5 text-[11px]">
      <p className={"font-semibold " + (ok ? "text-emerald-700" : "text-amber-800")}>
        {j.doneAt ? `${md(j.doneAt)} ${hm(j.doneAt)} ` : ""}{j.step === "check" && !j.result?.refunded ? "결과 다시 읽음" : "카페24 환불 처리함"} · {pgText(pg)}
        {pg?.date ? ` · ${md(pg.date)}` : ""}
      </p>
      {j.note && <p className="font-semibold text-amber-800">{j.note}</p>}
      {!ok && onCheck && (
        <button type="button" onClick={() => onCheck(j.at)} className="font-semibold text-stone-600 underline">
          결제사 취소 다시 확인
        </button>
      )}
    </div>
  );
}
/** 마지막 확인 창 — 미리보기(카페24 반품 API) 금액 그대로 보여 주고, 체크해야 [환불 처리 맡기기] */
function RefundSheet({ x, live, onClose, onGo }) {
  const j = x.c24Job?.refund;
  const pv = j?.status === "preview" ? j.preview : null;
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const row = (label, v, strong) =>
    v ? (
      <div className={"flex justify-between gap-3 " + (strong ? "text-base font-bold text-stone-900" : "text-stone-700")}>
        <span>{label}</span>
        <span className="tabular-nums">{won(v)}</span>
      </div>
    ) : null;
  const OTHER = { additional_shipping_fee: "추가 배송비", return_regional_surcharge: "도서산간 반품비", refund_regional_surcharge: "도서산간 환불", defer_commission: "후불 수수료", partner_discount_amount: "제휴 할인", add_discount_amount: "추가 할인", member_grade_discount_amount: "회원 등급 할인", shipping_discount_amount: "배송비 할인" };
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`카페24 환불 처리 · ${x.name || "손님"}`} onClose={onClose} />
      {!pv ? (
        <p className="p-4 text-sm text-stone-500">미리보기가 없어요 — 줄의 [환불 처리]부터 눌러 주세요.</p>
      ) : (
        <div className="space-y-3 overflow-y-auto p-4 text-sm">
          <p className="text-xs text-stone-500">
            주문 <span className="font-mono">{x.order}</span> · 클레임 <span className="font-mono">{pv.claim}</span> · 카페24 {(pv.status || []).join(", ")} {(pv.pickup || []).filter(Boolean).join(", ")}
          </p>
          <ul className="space-y-1">
            {(pv.items || []).map((it, i) => (
              <li key={i} className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-stone-900">{shortName(it.n)}</span>
                {it.o && <span className="rounded bg-stone-800 px-1.5 py-px text-[11px] font-semibold text-white">{String(it.o).replace(/^[^=]*=/, "")}</span>}
                <span className="text-xs text-stone-500">
                  {it.q}장 · {won(it.price)}
                </span>
              </li>
            ))}
          </ul>
          <div className="space-y-1 rounded-xl bg-stone-50 px-3 py-2.5">
            {row("상품 금액", pv.orderPrice)}
            {row("쿠폰 회수", pv.coupon)}
            {row("반품 배송비 차감", pv.returnShip)}
            {Object.entries(pv.other || {}).map(([k, v]) => (
              <div key={k}>{row(OTHER[k] || k, v)}</div>
            ))}
            <div className="border-t border-stone-200 pt-1">{row("총 환불액", pv.total, true)}</div>
            <p className="text-xs text-stone-600">
              환불 방식: {(pv.methods || []).join(", ") || "?"} · {(pv.amounts || []).map((a) => `${a.method === "card" ? "카드" : a.method} ${won(a.amount)}`).join(" + ")}
            </p>
            <p className="text-[11px] text-stone-400">카페24 {when(pv.at)} 읽음</p>
          </div>
          <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-900">
            <p className="font-semibold">누르면 사무실 PC가 카페24에서 이렇게 해요</p>
            <p>① 반품관리 '반품처리중'에서 이 줄 체크 → [수거완료]</p>
            <p>② 환불 처리 창 → [환불완료처리] — 손님에게 {won(pv.total)} 결제 취소</p>
            <p>③ 결제사 취소(부분 취소 M·전체 T)·취소일을 확인해서 이 줄에 남겨요</p>
            <p className="mt-1 text-rose-700">카페24 화면 총 환불액이 {won(pv.total)}과 1원이라도 다르면 안 누르고 멈춰요.</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold text-stone-800">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="h-4 w-4 accent-rose-700" />
            손님 · 상품 · 총 환불액 {won(pv.total)} 확인했어요
          </label>
          {!live && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              아직 못 맡겨요 — 사무실 PC가 카페24 환불 화면을 확인하기 전이에요(세원이 어사이드에서 카페24 관리자 로그인 → ERP 창이 화면 확인). 그 전엔 위 금액대로 카페24에서 직접 해 주세요.
            </p>
          )}
        </div>
      )}
      <div className="flex justify-end gap-2 border-t border-stone-200 px-4 py-3">
        <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-stone-500">
          닫기
        </button>
        {pv && (
          <button
            type="button"
            disabled={!ok || busy || !live}
            onClick={async () => {
              setBusy(true);
              await onGo(x, j);
            }}
            className="rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-40"
          >
            카드 {won(pv.total)} 환불 처리 맡기기
          </button>
        )}
      </div>
    </Sheet>
  );
}

const C24_JOB = {
  queued: ["사무실 PC 대기", "bg-sky-100 text-sky-900"],
  running: ["카페24 처리 중…", "bg-sky-100 text-sky-900"],
  preview: ["미리보기 끝 · 확인 안 누름", "bg-stone-100 text-stone-700"],
  done: ["카페24 처리됨", "bg-emerald-100 text-emerald-800"],
  error: ["카페24 처리 실패", "bg-rose-100 text-rose-800"],
};
const c24Busy = (j) => j && ["queued", "running"].includes(j.status);
const csName = (k) => (C24_CS.find(([c]) => c === k) || [])[1] || k;
function C24Chip({ j, what }) {
  if (!j) return null;
  const [label, tone] = C24_JOB[j.status] || [j.status, "bg-stone-100 text-stone-600"];
  return (
    <span title={j.error || j.note || ""} className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + tone}>
      {what} · {label}
    </span>
  );
}
/** 11/30 카페24 자사몰 — ① 반품접수 단추 · ② 넥스트팩 양품 뒤 반품 처리(차감 금액 크게). 계산은 lib/returns c24Of */
function C24Box({ x, live2, onAccept, onProcess, onLive }) {
  const c = x.c24;
  const ja = x.c24Job?.accept;
  const jp = x.c24Job?.process;
  const p = c.process;
  return (
    <div className="flex w-full flex-col items-stretch gap-1.5 sm:items-end">
      {c.accept && (
        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          {ja && <C24Chip j={ja} what="반품접수" />}
          <button type="button" disabled={c24Busy(ja)} onClick={onAccept} className="rounded-lg bg-stone-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-stone-900 disabled:opacity-50">
            {c24Busy(ja) ? "반품접수 맡김" : "카페24 반품접수"}
          </button>
        </div>
      )}
      {!c.accept && ja?.status === "done" && <span className="text-[11px] text-emerald-700 sm:text-right">카페24 반품접수함 · {csName(ja.cs)}</span>}
      {ja?.status === "error" && <span className="text-[11px] text-rose-700 sm:text-right">{ja.error}</span>}
      {/* 12/4 양품 완료 줄은 [환불하러 가기](RefundGo)가 먼저 — 자동 반품 처리 칸은 맡긴 기록이 있을 때만 */}
      {p && (jp || (p.ready && !x.refund)) && (
        <div className={"w-full rounded-xl border px-3 py-2 text-left " + (p.check ? "border-rose-200 bg-rose-50" : "border-emerald-200 bg-emerald-50/70")}>
          <p className="text-[11px] font-semibold text-stone-500">넥스트팩 {p.stat || "양품"} · 카페24 반품 처리</p>
          {p.check ? (
            <p className="mt-0.5 text-xs font-semibold text-rose-800">확인 필요 — {p.check}</p>
          ) : (
            <>
              <p className="mt-0.5 text-sm text-stone-700">
                환불액에서 <b className="text-lg text-stone-900 tabular-nums">{won(p.deduct)}</b> 차감
              </p>
              <p className="text-[11px] text-stone-500">{p.why}</p>
              <button type="button" disabled={c24Busy(jp)} onClick={onProcess} className="mt-1.5 w-full rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                {c24Busy(jp) ? "맡김 — 처리 중" : live2 ? "카페24 반품 처리" : "반품 처리 미리보기"}
              </button>
              <p className="mt-1 text-[10px] text-stone-400">결제 취소(돈 돌려주기)는 세원이 카페24 주문상세에서</p>
            </>
          )}
          {jp && (
            <div className="mt-1.5 space-y-0.5">
              <C24Chip j={jp} what="반품 처리" />
              {jp.preview?.before != null && (
                <p className="text-[11px] text-stone-600 tabular-nums">
                  총 환불액 {won(jp.preview.before)} → {won(jp.preview.after)}
                </p>
              )}
              {jp.note && <p className="text-[11px] font-semibold text-amber-800">{jp.note}</p>}
              {jp.status === "error" && <p className="text-[11px] text-rose-700">{jp.error}</p>}
              {!live2 && jp.status === "preview" && (
                <button type="button" onClick={onLive} className="text-[11px] font-semibold text-emerald-800 underline">
                  미리보기 맞아요 — 다음부터 확인까지 누르기
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** ① 카페24 반품접수 — 구분 고르기(보통 고객변심 · 불량이면 상품불량). 오배송·불량 사유는 미리 안 고름 */
function AcceptSheet({ x, onClose, onGo }) {
  const a = x.c24?.accept || {};
  const [cs, setCs] = useState(a.cs || "");
  const [busy, setBusy] = useState(false);
  const { body, pick } = reasonParts(x.reason);
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`카페24 반품접수 · ${x.name || "손님"}`} onClose={onClose} />
      <div className="space-y-4 overflow-y-auto p-4 text-sm">
        <p className="text-xs text-stone-500">
          주문 <span className="font-mono">{x.order}</span> · 사무실 PC가 카페24 관리자에서 반품 처리 → 반품접수 → 구분 → 확인까지 눌러요. 환불은 안 해요.
        </p>
        <ul className="space-y-1">
          {x.items.map((it, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-stone-900">{shortName(it.n)}</span>
              {it.o && <span className="rounded bg-stone-800 px-1.5 py-px text-[11px] font-semibold text-white">{it.o}</span>}
              <span className="text-xs text-stone-500">{it.q}장</span>
            </li>
          ))}
        </ul>
        <div className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-700">
          손님 사유: {body && body !== "." ? `“${body}”` : "적지 않음"}
          {pick && <span className="ml-1 text-stone-500">· 고른 사유 {pick}</span>}
        </div>
        {a.check && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{a.check}</p>}
        <div>
          <p className="mb-1 text-xs font-semibold text-stone-700">반품 접수 구분</p>
          <div className="flex gap-1">
            {C24_CS.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setCs(k)} className={"rounded-full px-3 py-1 text-xs font-semibold " + (cs === k ? "bg-rose-700 text-white" : "bg-stone-100 text-stone-600")}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 px-4 py-3">
        <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-stone-500">
          닫기
        </button>
        <button
          type="button"
          disabled={busy || !cs}
          onClick={async () => {
            setBusy(true);
            await onGo(cs);
          }}
          className="rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
        >
          {cs ? `${csName(cs)}로 반품접수 맡기기` : "구분을 골라 주세요"}
        </button>
      </div>
    </Sheet>
  );
}

/** 넥스트팩 수거 접수 — 넥스트팩 '반품 교환 신청' 칸 그대로(종류 · 상품 · 반품 사유 · 메모). 수거지·연락처·상자·수거일은 넥스트팩이 주문으로 채운다 */
function PickupSheet({ x, live, ex, exPc, onClose, onGo }) {
  const [kind, setKind] = useState(x.kind === "E" ? "exchange" : "return");
  const [rows, setRows] = useState(() => pickRows(x, ex)); // 12/31 1+1 두 벌은 색마다 따로 고른다
  const flip = (i, k) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, on: r.on.map((v, m) => (m === k ? !v : v)) } : r)));
  const [reason, setReason] = useState(() => npReasonOf(x));
  // 보내는 때 — 변심은 손님 안내 글대로 받은 뒤(후교환), 불량·오배송은 새 옷 먼저(선교환). 바꿀 수 있음(12/29)
  const [swap, setSwap] = useState(() => (x.cls === "change" ? "후교환" : "선교환"));
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const items = pickItems(rows, kind);
  const oldPc = !exPc && items.some((i) => i.full);
  const noColor = kind === "exchange" && rows.some((r) => r.colors.length && !r.on.some(Boolean));
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`넥스트팩 수거 접수 · ${x.name || "손님"}`} onClose={onClose} />
      <div className="space-y-4 overflow-y-auto p-4 text-sm">
        {!live && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            지금은 <b>미리보기</b>예요 — 사무실 PC가 넥스트팩 칸만 채워 보고 신청 단추는 안 눌러요. 세원이 확인하면 실제 접수를 켜요.
          </p>
        )}
        <p className="text-xs text-stone-500">
          주문 <span className="font-mono">{x.order}</span> · {x.channel}
        </p>
        <div>
          <p className="mb-1 text-xs font-semibold text-stone-700">종류</p>
          <div className="flex gap-1">
            {[
              ["return", "반품 수거"],
              ["exchange", "교환 수거"],
            ].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setKind(k)} className={"rounded-full px-3 py-1 text-xs font-semibold " + (kind === k ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-600")}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold text-stone-700">상품</p>
          <ul className="space-y-1">
            {rows.flatMap(({ it, colors, on }, i) =>
              (colors.length ? colors : [it.o]).map((o, k) => (
                <li key={`${i}-${k}`}>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={on[k]} onChange={() => flip(i, k)} />
                    <span className="min-w-0 truncate">{shortName(it.n)}</span>
                    {o && <span className="rounded bg-stone-800 px-1.5 py-px text-[11px] font-semibold text-white">{o}</span>}
                    <span className="text-xs text-stone-500">{it.q}장</span>
                  </label>
                </li>
              )),
            )}
          </ul>
          {rows.some((r) => r.colors.length) && (
            <p className={"mt-1.5 text-xs " + (noColor ? "font-semibold text-amber-800" : "text-stone-500")}>
              {noColor ? "1+1 두 벌이에요 — 교환할 색만 골라 주세요." : "1+1 두 벌은 색마다 따로 골라요. 안 고른 색은 손님이 그대로 가지고 계세요."}
            </p>
          )}
          {rows.some((r) => r.same) && <p className="mt-1.5 text-xs text-stone-500">같은 색 두 장은 여기서 한 장만 나눌 수 없어요 — 한 장만이면 넥스트팩에서 직접 신청해 주세요.</p>}
          {oldPc && <p className="mt-1.5 text-xs font-semibold text-amber-800">사무실 PC 일꾼(PocloReels)이 예전 코드예요 — 다시 켜야 한 색만 신청할 수 있어요.</p>}
        </div>
        {kind === "exchange" && (
          <div>
            <p className="mb-1 text-xs font-semibold text-stone-700">보내는 때</p>
            <div className="flex flex-wrap gap-1">
              {[
                ["선교환", "새 옷 먼저 (선교환)"],
                ["후교환", "받은 뒤 보내기 (후교환)"],
              ].map(([k, label]) => (
                <button key={k} type="button" aria-pressed={swap === k} onClick={() => setSwap(k)} className={"rounded-full px-3 py-1 text-xs font-semibold " + (swap === k ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-600")}>
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-stone-500">보낼 상품은 카페24 교환 접수에 적힌 것 그대로 골라요. 교환 접수가 없거나, 다른 상품·같은 색 두 장이면 신청하지 않고 알려 드려요.</p>
          </div>
        )}
        <div>
          <p className="mb-1 text-xs font-semibold text-stone-700">{kind === "exchange" ? "교환" : "반품"} 사유 (넥스트팩 칸)</p>
          <div className="flex flex-wrap gap-1">
            {NP_REASONS.map((r) => (
              <button key={r} type="button" onClick={() => setReason(r)} className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (reason === r ? "bg-rose-700 text-white" : "bg-stone-100 text-stone-600")}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold text-stone-700">메모 (기사님께 · 비워도 돼요)</p>
          <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 문 앞에 두었어요" className="w-full rounded-lg border border-stone-200 px-2 py-1.5 text-sm" />
        </div>
        <p className="text-xs text-stone-500">수거지·연락처·상자·수거일(보통 다음 날 10~17시)은 넥스트팩이 주문으로 채워요. 수거 1건마다 넥스트팩 택배비 2,500원 + 검수비가 넥스트팩 정산에 붙어요. 결제·입금 단추는 누르지 않아요.</p>
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 px-4 py-3">
        <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-stone-500">
          닫기
        </button>
        <button
          type="button"
          disabled={busy || !items.length || oldPc || noColor}
          onClick={async () => {
            setBusy(true);
            await onGo({ kind, items, reason, memo: memo.trim(), ...(kind === "exchange" ? { swap } : {}) });
          }}
          className="rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
        >
          {live ? "넥스트팩에 접수 맡기기" : "미리보기 맡기기"}
        </button>
      </div>
    </Sheet>
  );
}

/** 펼친 판단 초안 — 사유 · 배송비 · 7일 · 교환 재고 · 안내 글 · 메모 */
/**
 * 12/6 세원 "반품의 손님 문자 초안 보내는거 이거 어떻게 보내? 버튼 없어?" — 계좌 결제 손님 문자 [보내기]:
 * 확인 창(받는 사람·주문번호·글 전체) → settings delay_send {purpose:'return', rid, orders:[주문번호], text} + cs_queue delay_send →
 * 사무실 PC(poclo-cafe24 delay_send.py)가 주문을 다시 읽고(반품·교환 품목 있는지, 오늘 이미 보냈는지) 카페24 문자(LMS)로 → returns_marks[줄].sms.
 * 전화번호는 어디에도 안 남김. 자동 발송 없음 — 세원이 누른 것만.
 */
const minutesAgo = (iso) => (Date.now() - new Date(iso || 0).getTime()) / 60000;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2764}\u{1F90D}]/u;
function SmsSend({ x, text, blank, send }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const caps = send?.worker?.caps || [];
  const pcOn = !!send?.worker?.at && minutesAgo(send.worker.at) < 3;
  const last = [...(send?.jobs || [])].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  const running = last && ["queued", "running"].includes(last.status);
  const block = blank ? "빈칸을 채워야 보낼 수 있어요" : !caps.includes("returnSms") ? "사무실 PC 일꾼(PocloReels)이 예전 코드예요 — 다시 켜야 보내져요(그 전엔 [글 복사]로)" : !pcOn ? "사무실 PC가 꺼져 있어요" : "";
  const go = async () => {
    if (block || busy) return;
    if (!window.confirm(`${x.name || "손님"}님께 카페24 문자를 보낼까요?\n문자 ${costText(1)}\n주문번호: ${x.order}\n\n${text}\n\n[확인]을 누르면 사무실 PC가 바로 보내요(오늘 이미 보냈으면 안 보내요).`)) return;
    setBusy(true);
    setMsg("");
    try {
      const id = newId("rsms");
      const at = new Date().toISOString();
      await changeKey("delay_send", send.online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []).slice(-60), { id, purpose: "return", rid: x.id, orders: [x.order], text, title: "[포클로] 반품 안내", by: "ERP", at, status: "queued" }] }), { items: [] });
      await changeKey("cs_queue", send.online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id, kind: "delay_send", at }] }), { items: [] });
      setMsg("보내기를 사무실 PC에 맡겼어요 — 1분쯤 뒤 결과가 떠요.");
      send.reload?.();
    } catch (e) {
      setMsg("맡기지 못했어요 — " + (e?.message || "다시 눌러 주세요"));
    } finally {
      setBusy(false);
    }
  };
  const r = last?.results?.[0];
  return (
    <div className="space-y-1">
      <button type="button" onClick={go} disabled={!!block || busy || running} title={block} className="flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-40">
        <Send size={12} /> {running ? "보내는 중…" : "문자 보내기"}
      </button>
      {!running && <p className="text-[11px] text-stone-500 tabular-nums">한 통에 {costText(1)}</p>}
      {block && !blank && <p className="font-semibold text-amber-800">{block}</p>}
      {EMOJI_RE.test(text) && <p className="text-amber-800">문자에 이모지(🤍 등)가 있으면 깨져 보일 수 있어요 — 지우고 보내는 걸 추천해요.</p>}
      {x.mark.sms && <p className="font-semibold text-emerald-700">{md(x.mark.sms.on)} {hm(x.mark.sms.on)} 문자 보냄</p>}
      {last && !running && r && r.status !== "sent" && <p className={r.status === "error" ? "font-semibold text-rose-700" : "text-amber-800"}>{r.status === "error" ? "못 보냈어요" : "안 보냈어요"} — {r.why}</p>}
      {last && last.status === "error" && !r && <p className="font-semibold text-rose-700">못 보냈어요 — {last.error}</p>}
      {msg && <p className="text-stone-600">{msg}</p>}
    </div>
  );
}
const hm = (iso) => {
  const d = new Date(iso || "");
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function Judge({ x, mark, stock, tpl, send }) {
  // 11/24 세원: 문자는 계좌이체(무통장) 손님만 — 그때 문자 초안, 나머지는 '필요할 때 보기'로 접어 둔다
  const sms = x.pay?.mode === "sms";
  const [smsKind, setSmsKind] = useState("account"); // 11/25 세원: 계좌이체 손님은 환불 계좌 받기(②)가 기본
  const [showDraft, setShowDraft] = useState(false);
  const base = useMemo(() => (sms ? smsDraft(x, smsKind) : draftOf(x, tpl || {})), [x, tpl, sms, smsKind]);
  const [edited, setEdited] = useState(null); // null = 초안 그대로(자료가 바뀌면 같이 바뀜)
  const text = edited ?? base;
  const touched = edited != null;
  const [copied, setCopied] = useState(false);
  const [memo, setMemo] = useState(x.mark.memo || "");
  const stocks = x.kind === "E" ? exchStock(x, stock) : [];
  const npOn = x.mark.np?.on || x.job?.doneAt || (x.np ? x.np.since : "");
  const steps = [
    ["요청", x.req],
    ["넥스트팩 접수", npOn],
    ["회수", x.col || x.mark.arrived?.on || (x.np?.state === "done" ? x.np.since : "")],
    [x.kind === "E" ? "교환 완료" : "환불", x.ref || x.exd],
  ];
  const blank = draftBlank(text);
  const pv = x.job?.preview;
  const draftOpen = sms || showDraft;
  return (
    <div className="mx-2 mt-2 grid gap-3 rounded-xl border border-stone-200 bg-stone-50/60 p-3 text-xs lg:grid-cols-2">
      <div className="space-y-3">
        {x.kind !== "C" && (
          <ol className="flex flex-wrap items-center gap-1 text-[11px]">
            {steps.map(([label, at], i) => (
              <li key={label} className="flex items-center gap-1">
                {i > 0 && <ChevronRight size={11} className="text-stone-300" />}
                <span className={"rounded-full px-2 py-0.5 " + (at ? "bg-emerald-100 font-semibold text-emerald-800" : "bg-white text-stone-400 ring-1 ring-stone-200")}>
                  {label} {at ? md(at) : ""}
                </span>
              </li>
            ))}
          </ol>
        )}
        {(x.np || x.job) && (
          <div>
            <p className="mb-1 font-semibold text-stone-800">넥스트팩</p>
            {x.np && (
              <p className={x.np.state === "redo" ? "font-semibold text-rose-700" : "text-stone-700"}>
                최근 신청: {x.np.kind === "exchange" ? "교환 수거" : "반품 수거"} · {x.np.option} {x.np.qty}장 · {x.np.note}
                <span className="text-stone-400"> (이름·상품으로 맞춤)</span>
              </p>
            )}
            {x.job && (
              <div className="mt-1 rounded-lg bg-white p-2 ring-1 ring-stone-200">
                <p className="text-stone-700">
                  ERP 버튼 {md(x.job.at)} · {JOB[x.job.status]?.[0] || x.job.status}
                  {x.job.error && <span className="text-rose-700"> — {npFail(x.job)?.text || x.job.error}</span>}
                </p>
                {npFail(x.job) && npFail(x.job).raw !== npFail(x.job).text && <p className="mt-0.5 text-[11px] break-all text-stone-400">원문: {npFail(x.job).raw.slice(0, 160)}</p>}
                {pv && (
                  <ul className="mt-1 space-y-0.5 text-stone-600">
                    <li>
                      {pv.kind === "exchange" ? "교환 수거" : "반품 수거"}{pv.swap && ` · ${pv.swap}`} · 사유 {pv.reason}
                      {pv.when && ` · 수거일 ${pv.when}`}
                    </li>
                    {(pv.rows || []).map((r, i) => (
                      <li key={i} className={r.pick ? "text-stone-800" : "text-stone-400 line-through"}>
                        {r.pick ? "✓" : "–"} {shortName(r.product)} [{r.opt}] {r.qty}장{r.send && ` → 보낼 것 [${r.send}]`}
                      </li>
                    ))}
                    <li>
                      {pv.fee || ""}
                      {pv.canSubmit != null && (pv.canSubmit ? " · 신청 단추 켜짐" : " · 신청 단추 꺼짐")}
                      {pv.addr === false && " · ⚠ 수거지 비어 있음"}
                    </li>
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
        {x.kind !== "C" && (
          <div>
            <p className="mb-1 font-semibold text-stone-800">사유 구분</p>
            <div className="flex flex-wrap items-center gap-1">
              {Object.entries(CLS).map(([k, label]) => (
                <button key={k} type="button" onClick={() => mark(x.id, { cls: k === x.cls && x.clsFixed ? null : k })} className={"rounded-full px-2.5 py-1 font-semibold " + (x.cls === k ? (k === "change" ? "bg-stone-800 text-white" : "bg-rose-700 text-white") : "bg-white text-stone-600 ring-1 ring-stone-200 hover:ring-rose-300")}>
                  {label}
                </button>
              ))}
              <span className="text-stone-500">· 갈래 {x.grp}</span>
              {x.clsFixed && (
                <button type="button" onClick={() => mark(x.id, { cls: null })} className="text-stone-400 underline hover:text-stone-700">
                  직접 고침 · 자동 판단은 {CLS[x.autoCls] || "변심"} — 되돌리기
                </button>
              )}
            </div>
            {x.flag && (
              <p className="mt-1 flex items-start gap-1 text-amber-800">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" /> {x.flag}
              </p>
            )}
          </div>
        )}
        <div>
          <p className="mb-1 font-semibold text-stone-800">배송비</p>
          <p className="text-stone-800">
            <b className={x.fee.who === "손님" ? "text-stone-900" : "text-emerald-700"}>
              {x.fee.who === "손님" ? `손님 부담 ${won(x.fee.amount)}` : x.fee.who === "포클로" ? "포클로 부담" : "배송비 없음"}
            </b>{" "}
            — {x.fee.why}
          </p>
          {x.pay && (
            <p className="mt-0.5">
              <span className={"mr-1 rounded-full px-2 py-0.5 font-semibold " + (x.pay.mode === "sms" ? "bg-amber-100 text-amber-900" : x.pay.mode === "unknown" ? "bg-rose-100 text-rose-800" : "bg-emerald-50 text-emerald-800")}>{x.pay.label}</span>
              <span className="text-stone-600">{x.pay.text}</span>
            </p>
          )}
          {x.fee.notes.map((n) => (
            <p key={n} className="text-stone-500">
              · {n}
            </p>
          ))}
        </div>
        {x.w7 && (
          <div>
            <p className="mb-1 font-semibold text-stone-800">받은 지 7일 안</p>
            <p className={x.w7.ok === false ? "font-semibold text-rose-700" : x.w7.ok ? "text-emerald-700" : "text-amber-800"}>{x.w7.text}</p>
          </div>
        )}
        {stocks.length > 0 && (
          <div>
            <p className="mb-1 font-semibold text-stone-800">교환 재고 (넥스트팩{stocks[0].at ? ` ${md(stocks[0].at)} 기준` : ""} · 목록에 없으면 0)</p>
            {stocks.map((s) => (
              <div key={s.name} className="mb-1">
                <p className="text-stone-600">
                  {shortName(s.name)} — 받은 옵션 {s.option || "—"}
                  {s.sizes.length > 0 && <span className="ml-1 text-violet-800">· 손님 글에 {s.sizes.join(", ")}</span>}
                </p>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {s.list.length ? (
                    s.list.map((o) => (
                      <span key={o.option} className={"rounded-md px-1.5 py-0.5 tabular-nums ring-1 ring-inset " + (s.want.includes(o.option) ? "bg-violet-100 font-bold text-violet-900 ring-violet-300" : o.avail > 0 ? "bg-white text-stone-700 ring-stone-200" : "bg-stone-100 text-stone-400 ring-stone-200")}>
                        {o.option} {o.avail > 0 ? `${o.avail}장` : `0${o.hold ? ` (밀린 주문 ${o.hold})` : ""}`}
                        {o.rack ? ` · 렉 ${o.rack}` : ""}
                      </span>
                    ))
                  ) : (
                    <span className="text-stone-400">넥스트팩 현재고에 이 상품이 없어요(재고 0)</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <div>
          <p className="mb-1 font-semibold text-stone-800">메모 (ERP 에만)</p>
          <input value={memo} onChange={(e) => setMemo(e.target.value)} onBlur={() => memo !== (x.mark.memo || "") && mark(x.id, { memo: memo.trim() || null })} placeholder="예: 사진 받음 · 환불 11/26" className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs" />
        </div>
        <p className="text-stone-500">
          회수·상품교환·반품예정·환불정보는 이지어드민 C/S 창(오른쪽 위 헤드폰)에서 · 반품 승인·환불은 카페24·네이버페이센터에서(세원).{" "}
          <a href={orderAdminUrl(x.order)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-stone-700 hover:text-rose-700">
            카페24 주문 열기 <ExternalLink size={11} />
          </a>
        </p>
      </div>
      {x.kind !== "C" &&
        (draftOpen ? (
          <div className="flex flex-col gap-1.5">
            <p className="font-semibold text-stone-800">
              {sms ? "손님 문자 초안" : "손님 안내 글 초안"} <span className="font-normal text-stone-500">— 틀(0원) · {sms ? "고쳐서 [문자 보내기] 또는 복사" : "복사해서 카톡·톡톡으로"}</span>
            </p>
            {sms && (
              <div className="flex flex-wrap gap-1">
                {SMS_KINDS.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setSmsKind(k);
                      setEdited(null);
                    }}
                    className={"rounded-full px-2.5 py-1 font-semibold " + (smsKind === k ? "bg-stone-800 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <textarea value={text} onChange={(e) => setEdited(e.target.value)} rows={10} className="w-full flex-1 rounded-lg border border-stone-200 bg-white p-2 text-xs leading-relaxed text-stone-800" />
            {blank && (
              <p className="text-amber-800">
                대괄호 칸을 지우고 알맞은 말로 바꿔 주세요: <b>{draftBlanks(text).join(", ")}</b>
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={blank}
                onClick={async () => {
                  if (await copyText(text)) {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }
                }}
                className="flex items-center gap-1 rounded-lg bg-stone-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-900 disabled:opacity-40"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "복사했어요" : "글 복사"}
              </button>
              {touched && (
                <button type="button" onClick={() => setEdited(null)} className="text-stone-400 hover:text-stone-700">
                  처음 초안으로
                </button>
              )}
              {sms && <SmsSend x={x} text={text} blank={blank} send={send} />}
              {!sms && (
                <button type="button" onClick={() => setShowDraft(false)} className="text-stone-400 hover:text-stone-700">
                  접기
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-1.5 text-stone-500">
            <p className="font-semibold text-stone-800">손님 문자</p>
            <p>{x.pay?.mode === "deduct" ? "카드 등 결제 — 환불금에서 배송비를 빼고 환불해서 문자는 필요 없어요." : x.pay?.mode === "naver" ? "네이버페이가 배송비를 빼고 환불해서 문자는 필요 없어요." : "문자는 계좌이체(무통장) 손님에게만 보내요."}</p>
            <button type="button" onClick={() => setShowDraft(true)} className="rounded-lg bg-white px-2.5 py-1 font-semibold text-stone-600 ring-1 ring-stone-200 hover:ring-rose-300">
              그래도 안내 글 보기
            </button>
          </div>
        ))}
    </div>
  );
}

/** 통계 — 월별 반품률 · 상품별 · 사유 (소싱·상세페이지 고칠 곳 찾기) */
function Stats({ stats }) {
  if (stats === undefined) return <p className="px-4 pb-4 text-sm text-stone-400">불러오는 중…</p>;
  if (!stats) return <p className="px-4 pb-4 text-sm text-stone-500">아직 통계가 없어요 — 사무실 PC 가 하루 한 번(아침 6시 뒤) 셉니다.</p>;
  const months = stats.months || [];
  const prods = stats.products || [];
  const reasons = stats.reasons || [];
  const maxRate = Math.max(1, ...prods.filter((p) => p.sold >= 10).map((p) => (p.ret / p.sold) * 100));
  const maxReason = Math.max(1, ...reasons.map((r) => r.n));
  const totalReason = reasons.reduce((s, r) => s + r.n, 0);
  return (
    <div className="space-y-5 px-4 pb-4">
      <div>
        <p className="mb-1 text-sm font-bold text-stone-900">월별</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-xs tabular-nums">
            <thead>
              <tr className="border-b border-stone-200 text-left text-[11px] text-stone-500">
                <th className="py-1.5 pr-2 font-medium">달(주문일)</th>
                <th className="py-1.5 pr-2 text-right font-medium">주문</th>
                <th className="py-1.5 pr-2 text-right font-medium">판매 수량</th>
                <th className="py-1.5 pr-2 text-right font-medium">상품금액</th>
                <th className="py-1.5 pr-2 text-right font-medium">반품</th>
                <th className="py-1.5 pr-2 font-medium">반품률</th>
                <th className="py-1.5 pr-2 text-right font-medium">교환</th>
                <th className="py-1.5 text-right font-medium">취소</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => {
                const r = rateOf(m);
                return (
                  <tr key={m.m} className="border-b border-stone-100">
                    <td className="py-1.5 pr-2 font-semibold text-stone-800">{Number(m.m.slice(5))}월</td>
                    <td className="py-1.5 pr-2 text-right">{m.orders}</td>
                    <td className="py-1.5 pr-2 text-right">{m.sold}</td>
                    <td className="py-1.5 pr-2 text-right">{Math.round(m.amount / 10000).toLocaleString("ko-KR")}만</td>
                    <td className="py-1.5 pr-2 text-right">
                      {m.ret}장 <span className="text-stone-400">({m.retClaims}건)</span>
                    </td>
                    <td className="py-1.5 pr-2">
                      <span className="flex items-center gap-1.5">
                        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-stone-100">
                          <span className="block h-full rounded-full bg-rose-600" style={{ width: `${Math.min(100, (r || 0) * 6)}%` }} />
                        </span>
                        <b className="text-stone-800">{pct(r)}</b>
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-right">{m.exch}</td>
                    <td className="py-1.5 text-right">{m.cancel}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-[11px] text-stone-400">반품률 = 반품 수량 ÷ 판매 수량(결제 뒤 취소 뺀 것) · 주문한 달 기준 · {stats.since?.slice(5).replace("-", "/")}부터 · {when(stats.at)} 셈</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <p className="mb-1 text-sm font-bold text-stone-900">상품별 — 반품 많은 순</p>
          <ul className="space-y-1">
            {prods
              .filter((p) => p.ret > 0)
              .slice(0, 15)
              .map((p) => {
                const r = p.sold ? (p.ret / p.sold) * 100 : null;
                const enough = p.sold >= 10;
                return (
                  <li key={p.pno} className="grid grid-cols-[minmax(0,1fr)_6rem_3.5rem] items-center gap-2 text-xs">
                    <span className="truncate text-stone-800" title={p.n}>
                      {p.n}
                    </span>
                    <span className="h-2 overflow-hidden rounded-full bg-stone-100">{enough && <span className={"block h-full rounded-full " + (r >= 10 ? "bg-rose-600" : "bg-rose-300")} style={{ width: `${(r / maxRate) * 100}%` }} />}</span>
                    <span className="text-right tabular-nums text-stone-700">
                      {enough ? <b className={r >= 10 ? "text-rose-700" : ""}>{pct(r, 0)}</b> : <span className="text-stone-400">—</span>}
                    </span>
                    <span className="col-span-3 -mt-1 text-[10px] text-stone-400 tabular-nums">
                      반품 {p.ret}장 · 판매 {p.sold}장{p.exch ? ` · 교환 ${p.exch}` : ""}
                      {!enough && " · 10장 넘게 판 것만 % 표시"}
                    </span>
                  </li>
                );
              })}
          </ul>
        </div>
        <div>
          <p className="mb-1 text-sm font-bold text-stone-900">사유 갈래 (반품 {totalReason}건)</p>
          <ul className="space-y-1.5">
            {reasons.map((r) => (
              <li key={r.grp} className="text-xs">
                <div className="grid grid-cols-[6rem_minmax(0,1fr)_3rem] items-center gap-2">
                  <span className={"font-semibold " + (r.grp === "불량" || r.grp === "오배송" ? "text-rose-700" : "text-stone-800")}>{r.grp}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-stone-100">
                    <span className={"block h-full rounded-full " + (r.grp === "불량" || r.grp === "오배송" ? "bg-rose-600" : "bg-stone-500")} style={{ width: `${(r.n / maxReason) * 100}%` }} />
                  </span>
                  <span className="text-right tabular-nums text-stone-700">{r.n}건</span>
                </div>
                {r.ex?.length > 0 && <p className="mt-0.5 line-clamp-2 pl-[6.5rem] text-[10px] text-stone-400">{r.ex.map((e) => `“${e}”`).join(" ")}</p>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-stone-400">카페24 사유 코드 + 손님이 쓴 글로 나눴어요(짐작). 사이즈·핏 · 재질·두께 · 사진·색 다름이 많은 상품은 상세페이지 실측·소재·사진을 먼저 봐요.</p>
        </div>
      </div>
    </div>
  );
}
