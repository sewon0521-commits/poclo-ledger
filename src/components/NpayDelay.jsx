import { useEffect, useMemo, useState } from "react";
import { Truck, RefreshCw, ChevronDown, AlertTriangle } from "lucide-react";
import { changeKey, loadKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { when, DELAY_TEMPLATE, fillDelay, scheduleText, codeOf, mdKo, kstToday, delayTextProblems, npayDefaultDeadline } from "../lib/cs";
import { Sheet, SheetHead } from "./ShootBits";

/**
 * CS 관리 위 '네이버페이 발송지연' (11/10 세원: "네이버 페이센터에서 발송기한이 있거든? 발송지연 안내 자동화 — 매일 보고 답변해야 돼서 너무 귀찮아")
 * 사무실 PC(poclo-cafe24/npay_delay.py)가 3시간마다 어사이드로 '배송준비 지연 · 배송준비' 목록을 읽어 settings npay_delay 에 쓴다.
 * 여기서 고르고 날짜·글을 고친 뒤 [발송지연 처리] → cs_queue {kind:'npay_delay', ids} → PC 가 네이버페이센터 '발송지연 안내' 창에 넣고 확인.
 * ⚠ 한 주문에 한 번만 되고 상세사유는 손님에게 보인다 — 누를 때만 나간다.
 */

// 12/8 한국 시각으로(예전엔 브라우저 시계) — '오늘이거나 지난 날짜' 막기가 이 날을 쓴다
const today = () => kstToday();
const dday = (d) => (d ? Math.round((new Date(d + "T00:00:00") - new Date(today() + "T00:00:00")) / 864e5) : 99);
const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : "");
// 상품명 앞 [꼬리표] · 뒤 (4color) — 네이버 목록이 잘라 보낸 '… 퍼자켓 (' 같은 열린 괄호도 뗀다
const clean = (p) =>
  String(p || "")
    .replace(/^\s*(\[[^\]]*\]\s*)+/, "")
    .replace(/\s*\(\d+\s*co[^)]*\)?\s*$/i, "")
    .replace(/\s*\([^)]*$/, "")
    .trim();

/**
 * 12/3 세원 "네이버페이 지연 보기가 너무 헷갈려.. 나눠주던가" — 테디 아이보리 3건이 기한 12/2를 넘겼는데 한 목록에 섞여 아무도 못 봤다.
 * 칸: 기한 지남(빨강) · 오늘·내일 기한(노랑) · 나중 · 처리 중(맡김·다른 창) · 처리함·사라짐(접어 둠).
 */
const GROUPS = [
  { key: "over", label: "기한 지남", hint: "발송기한이 이미 지났어요 — 제일 먼저", tone: "border-rose-300 bg-rose-50", head: "text-rose-800", chip: "bg-rose-700 text-white", dot: "bg-rose-600" },
  { key: "soon", label: "오늘·내일 기한", hint: "오늘 안에 처리해야 기한을 안 넘겨요", tone: "border-amber-300 bg-amber-50", head: "text-amber-900", chip: "bg-amber-500 text-white", dot: "bg-amber-500" },
  { key: "later", label: "나중", hint: "기한이 모레 이후 — 급하지 않아요", tone: "border-stone-200 bg-white", head: "text-stone-700", chip: "bg-stone-200 text-stone-700", dot: "bg-stone-400" },
  { key: "sched", label: "처리 예약", hint: "정한 날 10시에 사무실 PC가 처리 — 직전에 다시 읽어 출고된 건 안 해요", tone: "border-violet-200 bg-violet-50/50", head: "text-violet-800", chip: "bg-violet-100 text-violet-800", dot: "bg-violet-500" },
  { key: "busy", label: "처리 중", hint: "사무실 PC에 맡겼거나 다른 창이 처리 중", tone: "border-sky-200 bg-sky-50/50", head: "text-sky-800", chip: "bg-sky-100 text-sky-800", dot: "bg-sky-500" },
];
const isBusy = (x) => x.status === "queued" || x.status === "elsewhere" || x.status === "scheduled"; // elsewhere = 다른 창이 직접 처리 중(11/10 테디)
const groupOf = (x) => (x.status === "scheduled" ? "sched" : isBusy(x) ? "busy" : dday(x.deadline) < 0 ? "over" : dday(x.deadline) <= 1 ? "soon" : "later");
// 12/4 처리 예약 (세원 "월이 기한인 사람들은 그 전날에 해줘. 그대신 영업일 기준 3일 전이면 문자는 먼저 보내주자")
//   [고른 N건 처리 예약] → 줄 status 'scheduled' · runOn · newDeadline · detail(지금 글 그대로) · schedAt · schedBy
//   → 사무실 PC(cs_worker.npay_sched)가 runOn 날 10시에 다시 읽고 아직 배송준비인 것만 처리, 결과 한 줄은 npay_delay_notice(kind 'sched').
const WDS = ["일", "월", "화", "수", "목", "금", "토"];
const addDay = (d, n) => {
  const x = new Date(d + "T00:00:00");
  x.setDate(x.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
/** 기본 처리일 = 기한 전날(기한이 월요일이면 일요일) — 오늘보다 앞이면 오늘 */
const runDefault = (x) => {
  const d = x.deadline ? addDay(x.deadline, -1) : today();
  return d < today() ? today() : d;
};
const dayKo = (d) => (d ? `${md(d)} (${WDS[new Date(d + "T00:00:00").getDay()]})` : "");

export default function NpayDelay({ online, always = false, replied = null }) {
  const [v, setV] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  const [dates, setDates] = useState({});
  const [detail, setDetail] = useState(""); // 세원 틀(11/11) — () 칸은 줄마다 채움
  const [sched, setSched] = useState({}); // 줄마다 (일정)·(예상일자)
  const [inbound, setInbound] = useState(null);
  const [open, setOpen] = useState(true);
  const [msg, setMsg] = useState("");
  const [showText, setShowText] = useState(false); // 손님에게 보이는 글 — 고른 줄이 있으면 늘 펼침
  const [showPast, setShowPast] = useState(false); // 처리함·사라짐

  useEffect(() => {
    let alive = true;
    const load = () => loadKey("npay_delay", online, { items: [] }).then((x) => alive && setV(x)).catch(() => {});
    loadKey("inbound_eta", online, { items: [] }).then((x) => alive && setInbound(x)).catch(() => {});
    load();
    const off1 = onSettingsChange((k) => k === "npay_delay" && load());
    const off2 = watchKeys(["npay_delay"], load, 20000);
    return () => {
      alive = false;
      off1();
      off2();
    };
  }, [online]);

  const [runOn, setRunOn] = useState(""); // 12/4 처리 예약 날 — 비우면 줄마다 기한 전날
  const [ask, setAsk] = useState(null); // 12/8 처리 전 확인 창 {mode: 'now'|'sched', ids}
  const items = useMemo(() => (v?.items || []).filter((x) => ["new", "queued", "error", "elsewhere", "scheduled"].includes(x.status)).sort((a, b) => (a.deadline || "").localeCompare(b.deadline || "")), [v]);
  const past = useMemo(
    () => (v?.items || []).filter((x) => x.status === "done" || x.status === "gone").sort((a, b) => (b.doneAt || b.deadline || "").localeCompare(a.doneAt || a.deadline || "")),
    [v],
  );
  const byGroup = useMemo(() => {
    const g = { over: [], soon: [], later: [], sched: [], busy: [] };
    for (const x of items) g[groupOf(x)].push(x);
    return g;
  }, [items]);
  const doneN = past.filter((x) => x.status === "done").length;
  const goneN = past.length - doneN;
  if (!v || (!always && !items.length && !v.error)) return null;
  // 11/11 세원 배송지연 틀 — 네이버 문단 포함, (일정)=출고 예정 · (2주뒤)=새 발송기한 · (예상일자)=실제 예상일
  const base = detail || fillDelay(DELAY_TEMPLATE, { naver: true }).replace(/\(2주뒤\)|\(일정\)|\(예상일자\)/g, (m) => m);
  const whenOf = (x) => sched[x.id] ?? scheduleText(inbound, codeOf(x.product), x.option);
  const busy = isBusy;
  // ⭐ 12/8 세원 "1달로 변경해달라했는데 2주로 고정돼있어서" — 새 발송기한 기본 = 처리하는 날 + 1달(처리 예약이면 처리할 날 + 1달).
  //   손으로 고친 날(dates)이 먼저. 맡김·예약 줄은 그때 정한 날 그대로. 예전 '처음 읽은 날 + 14일'(x.newDeadline)은 안 씀.
  const onOf = (x, mode = "now") => (mode === "sched" && runOf(x) > today() ? runOf(x) : today());
  const ndOf = (x, mode = "now") => (busy(x) ? x.newDeadline : dates[x.id] || npayDefaultDeadline(onOf(x, mode), x));
  const textOf = (x, mode = "now") => fillDelay(base, { when: whenOf(x), until: mdKo(ndOf(x, mode)), expect: whenOf(x), naver: true });
  const picked = items.filter((x) => sel.has(x.id) && !busy(x));
  const pickAll = (list, on) =>
    setSel((s) => {
      const n = new Set(s);
      for (const x of list) {
        if (on) n.add(x.id);
        else n.delete(x.id);
      }
      return n;
    });
  const toggle = (id) => setSel((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  // 12/8 사고(지난 날짜 · '바로에 출고' 글이 8줄 나감) 뒤: 줄마다 문제를 먼저 찾고, 하나라도 있으면 처리 단추를 끈다.
  // mode 'sched' 면 처리할 날 기준으로 본다(그날 손님이 보는 글이니까).
  const runOf = (x) => runOn || runDefault(x);
  const probsOf = (x, mode = "now") => {
    const on = onOf(x, mode);
    const pre = on !== today() ? `처리할 날(${md(on)}) 기준 — ` : "";
    const out = [];
    const w = String(whenOf(x) || "").trim();
    const t = textOf(x, mode);
    if (!w) out.push({ at: "when", msg: "출고 예정(일정) 칸이 비었어요 — 입고 예정 탭에 입고일을 적거나, 이 줄의 '출고 예정' 칸에 직접 적어 주세요" });
    for (const m of delayTextProblems(t, on)) {
      if (!w && /^안 채운 칸/.test(m)) continue; // 위 줄과 같은 말
      out.push({ at: /^안 채운 칸/.test(m) && !/\(일정\)|\(예상일자\)/.test(m) ? "text" : "when", msg: pre + m });
    }
    if (t.length > 500) out.push({ at: "text", msg: `상세사유가 ${t.length}자예요 — 500자까지라 아래 '손님에게 보이는 상세사유'를 줄여 주세요` });
    const nd = ndOf(x, mode);
    if (!nd) out.push({ at: "date", msg: "새 발송기한이 비었어요 — 이 줄의 '새 발송기한' 칸에 날짜를 넣어 주세요" });
    else if (nd <= on) out.push({ at: "date", msg: `${pre}새 발송기한(${md(nd)})이 ${nd === on ? "그날" : "이미 지난 날"}이에요 — '새 발송기한' 칸을 뒤로 미뤄 주세요` });
    return out;
  };
  const askRows = ask ? items.filter((x) => ask.ids.includes(x.id) && !busy(x)) : [];
  const go = () => {
    if (!picked.length) return;
    setMsg("");
    setAsk({ mode: "now", ids: picked.map((x) => x.id) });
  };
  const doGo = async (rows) => {
    if (!rows.length || rows.some((x) => probsOf(x, "now").length)) return;
    const ids = rows.map((x) => x.id);
    setAsk(null);
    const pick = new Map(rows.map((x) => [x.id, { newDeadline: ndOf(x, "now"), detail: textOf(x, "now") }]));
    const at = new Date().toISOString();
    // 12/8 서버 최신에서 아직 처리 전(new·error)인 줄만 맡긴다 — 그새 다른 곳에서 처리함·맡김이 된 줄을 다시 queued 로 돌리지 않게(네이버 발송지연은 주문당 1번)
    await changeKey("npay_delay", online, (w) => ({
      ...w,
      items: (w.items || []).map((x) => (pick.has(x.id) && ["new", "error"].includes(x.status) ? { ...x, status: "queued", ...pick.get(x.id), error: "", askedAt: at } : x)),
    }));
    await changeKey("cs_queue", online, (q) => ({ ...q, items: [...(q.items || []), { id: `npay-${Date.now()}`, kind: "npay_delay", ids, at: new Date().toISOString() }] }));
    setSel(new Set());
    setMsg(`${ids.length}건을 사무실 PC에 맡겼어요 — 네이버페이센터에서 처리하고 다시 읽어 확인해요(몇 분).`);
    loadKey("npay_delay", online, { items: [] }).then(setV);
  };
  const schedule = () => {
    if (!picked.length) return;
    setMsg("");
    setAsk({ mode: "sched", ids: picked.map((x) => x.id) });
  };
  const doSchedule = async (rows) => {
    if (!rows.length || (runOn && runOn < today()) || rows.some((x) => probsOf(x, "sched").length)) return;
    setAsk(null);
    const at = new Date().toISOString();
    const pick = new Map(rows.map((x) => [x.id, { runOn: runOf(x), newDeadline: ndOf(x, "sched"), detail: textOf(x, "sched") }]));
    await changeKey("npay_delay", online, (w) => ({
      ...w,
      items: (w.items || []).map((x) => (pick.has(x.id) && ["new", "error"].includes(x.status) ? { ...x, status: "scheduled", ...pick.get(x.id), error: "", schedAt: at, schedBy: "ERP" } : x)),
    }));
    setSel(new Set());
    setMsg(`${pick.size}건 처리 예약했어요 — 그날 10시에 사무실 PC가 처리해요.`);
    loadKey("npay_delay", online, { items: [] }).then(setV);
  };
  const unschedule = async (x) => {
    if (!window.confirm(`${clean(x.product)} ${x.option} — ${dayKo(x.runOn)} 처리 예약을 취소할까요?`)) return;
    await changeKey("npay_delay", online, (w) => ({
      ...w,
      items: (w.items || []).map((y) => {
        if (y.id !== x.id || y.status !== "scheduled") return y;
        const rest = { ...y, status: "new" };
        delete rest.runOn;
        delete rest.schedAt;
        delete rest.schedBy;
        return rest;
      }),
    }));
    loadKey("npay_delay", online, { items: [] }).then(setV);
  };
  const rescan = async () => {
    await changeKey("cs_queue", online, (q) => ({ ...q, items: [...(q.items || []).filter((j) => j.kind !== "npay_scan"), { id: "npay_scan", kind: "npay_scan", at: new Date().toISOString() }] }));
    setMsg("다시 읽기를 맡겼어요 — 1~2분 뒤 바뀌어요.");
  };

  const row = (x) => {
    const d = dday(x.deadline);
    // 12/8 고칠 곳 — 처리 중이 아닌 줄만. '일정 칸 빔'만 있는 줄은 노란 칸으로 이미 보이니 고른 줄일 때만 글로
    const pr = busy(x) ? [] : probsOf(x);
    const prShow = pr.filter((p) => sel.has(x.id) || !/^출고 예정\(일정\) 칸이 비었어요/.test(p.msg));
    const whenBad = pr.some((p) => p.at === "when" && !/^출고 예정\(일정\) 칸이 비었어요/.test(p.msg));
    const dateBad = pr.some((p) => p.at === "date");
    return (
      <tr key={x.id} className={busy(x) ? "opacity-60" : ""}>
        <td className="py-1.5 pr-2 pl-2">
          <input type="checkbox" disabled={busy(x)} checked={sel.has(x.id)} onChange={() => toggle(x.id)} className="accent-rose-700" aria-label={`${clean(x.product)} ${x.option} 고르기`} />
        </td>
        <td className="py-1.5 pr-2">
          <span className="font-medium text-stone-900">{clean(x.product)}</span> <span className="text-stone-500">{x.option}</span>
          {(() => {
            // 11/11 같은 손님이 최근 3일 안에 개별 답장을 받았으면 표시(네이버 발송기한 연장은 그래도 필요해서 빼지는 않음)
            const r = replied?.({ buyer: x.buyer, products: [x.product] });
            return r ? <span className="ml-1 rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800" title="같은 손님 같아요 — 이름 첫 글자·상품으로 맞춤">{r.label}</span> : null;
          })()}
          {prShow.length > 0 && (
            <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-snug font-semibold text-rose-700" title={prShow.map((p) => p.msg).join(String.fromCharCode(10))}>
              <AlertTriangle size={11} className="mt-px shrink-0" />
              <span className="line-clamp-2">
                고칠 곳: {prShow[0].msg}
                {prShow.length > 1 ? ` 외 ${prShow.length - 1}` : ""}
              </span>
            </span>
          )}
        </td>
        <td className="truncate py-1.5 pr-2 whitespace-nowrap text-stone-500">{x.buyer}</td>
        <td className="py-1.5 pr-2 text-xs text-stone-500 tabular-nums">{(x.paidAt || "").slice(5, 10).replace(".", "/")}</td>
        <td className={"py-1.5 pr-2 text-xs font-semibold tabular-nums whitespace-nowrap " + (d < 0 ? "text-rose-700" : d <= 1 ? "text-amber-700" : "text-stone-600")}>
          {md(x.deadline)} {d < 0 ? `${-d}일 지남` : d === 0 ? "오늘" : d === 1 ? "내일" : `D-${d}`}
        </td>
        <td className="py-1.5 pr-2">
          <input type="date" value={ndOf(x) || ""} disabled={busy(x)} title={busy(x) || dates[x.id] ? "" : "기본 = 오늘 + 1달 (처리 예약이면 처리할 날 + 1달)"} onChange={(e) => setDates((s) => ({ ...s, [x.id]: e.target.value }))} className={"rounded-lg border px-1.5 py-0.5 text-xs " + (dateBad ? "border-rose-400 bg-rose-50 text-rose-800" : "border-stone-200 bg-white")} />
        </td>
        <td className="py-1.5 pr-2">
          <input value={whenOf(x) || ""} disabled={busy(x)} onChange={(e) => setSched((s) => ({ ...s, [x.id]: e.target.value }))} placeholder="예: 다음 주 주중" className={"w-28 rounded-lg border px-1.5 py-0.5 text-xs " + (whenBad ? "border-rose-400 bg-rose-50 text-rose-800" : whenOf(x) ? "border-stone-200 bg-white" : "border-amber-300 bg-amber-50")} />
        </td>
        <td className="py-1.5 pr-2 text-xs">
          {x.status === "scheduled" ? (
            <span className="flex flex-wrap items-center gap-x-1 font-semibold text-violet-800" title={`예약 ${x.schedAt ? when(x.schedAt) : ""}${x.schedBy ? " · " + x.schedBy : ""} · 새 기한 ${md(x.newDeadline)}`}>
              {dayKo(x.runOn)} 10시 처리 예약됨
              <button type="button" onClick={() => unschedule(x)} className="font-normal text-stone-500 underline-offset-2 hover:text-rose-700 hover:underline">
                취소
              </button>
            </span>
          ) : x.status === "elsewhere" ? <span className="text-stone-500" title={x.note}>다른 창이 처리 중</span> : x.status === "queued" ? <span className="text-sky-700">처리 중…</span> : x.status === "error" ? <span className="text-rose-700" title={x.error}>다시 확인</span> : <span className="text-stone-400">처리 전</span>}
        </td>
      </tr>
    );
  };
  const waiting = items.length - byGroup.busy.length - byGroup.sched.length;
  const textOpen = showText || picked.length > 0;
  const pickedBad = picked.filter((x) => probsOf(x).length).length;

  // 12/8 처리 전 확인 창 — 주문마다 새 기한 · 사유 · 손님에게 갈 글 전체. 고칠 곳이 하나라도 있으면 '이대로' 단추가 꺼진다(예전엔 window.confirm 에 첫 주문 글만)
  const confirmSheet = () => {
    const sched = ask.mode === "sched";
    const rows = askRows;
    const probs = new Map(rows.map((x) => [x.id, probsOf(x, ask.mode)]));
    const bad = rows.filter((x) => probs.get(x.id).length).length;
    const runBad = sched && !!runOn && runOn < today();
    const late = sched ? rows.filter((x) => x.deadline && runOf(x) > x.deadline) : [];
    const ok = rows.length > 0 && !bad && !runBad;
    const close = () => setAsk(null);
    return (
      <Sheet onClose={close} wide>
        <SheetHead title={sched ? `발송지연 처리 예약 ${rows.length}건 — 손님에게 갈 글 확인` : `발송지연 ${rows.length}건 — 손님에게 갈 글 확인`} onClose={close} />
        <div className="space-y-3 overflow-y-auto px-4 py-3">
          <p className="rounded-xl bg-stone-50 px-3 py-2 text-xs leading-relaxed text-stone-700">
            {sched ? "정한 날 10시에 사무실 PC가 다시 읽어 아직 배송준비인 것만 처리해요(나간 건 안 함). " : "누르면 사무실 PC가 네이버페이센터에서 바로 처리해요. "}
            발송지연은 한 주문에 한 번만 되고, 처리 뒤엔 날짜·글을 못 고쳐요. 아래 글이 손님에게 그대로 보여요.
            <span className="mt-0.5 block text-stone-500">오늘(한국 시각) {dayKo(today())}</span>
          </p>
          {bad > 0 && (
            <p className="flex items-start gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
              <AlertTriangle size={14} className="mt-px shrink-0" />
              {rows.length}건 중 {bad}건에 고칠 곳이 있어서 처리할 수 없어요 — 창을 닫고 줄의 빨간 칸을 고친 뒤 다시 눌러 주세요.
            </p>
          )}
          {runBad && <p className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">처리할 날({md(runOn)})이 오늘보다 앞이에요 — 아래 '처리할 날'을 고쳐 주세요.</p>}
          {late.length > 0 && (
            <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              처리할 날이 발송기한보다 뒤인 줄이 {late.length}건 있어요 — 그날엔 이미 기한이 지나 있어요. 그래도 예약하려면 그대로 누르세요.
            </p>
          )}
          {!rows.length && <p className="rounded-xl bg-stone-50 px-3 py-3 text-sm text-stone-500">고른 줄이 이미 처리 중이거나 목록에서 빠졌어요 — 창을 닫아 주세요.</p>}
          <ol className="space-y-2.5">
            {rows.map((x, i) => {
              const pr = probs.get(x.id);
              const nd = ndOf(x, ask.mode);
              const t = textOf(x, ask.mode);
              return (
                <li key={x.id} className={"rounded-xl border " + (pr.length ? "border-rose-300" : "border-stone-200")}>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-stone-100 px-3 py-2">
                    <span className="text-xs font-semibold text-stone-400 tabular-nums">{i + 1}</span>
                    <span className="text-sm font-semibold text-stone-900">{clean(x.product)}</span>
                    <span className="text-xs text-stone-500">{x.option}</span>
                    <span className="text-xs text-stone-400">{x.buyer}</span>
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-3 py-2 text-xs">
                    <dt className="text-stone-500">새 발송기한</dt>
                    <dd className={"font-semibold " + (pr.some((p) => p.at === "date") ? "text-rose-700" : "text-stone-900")}>
                      {nd ? dayKo(nd) : "없음"} <span className="font-normal text-stone-400">(지금 기한 {md(x.deadline)})</span>
                    </dd>
                    <dt className="text-stone-500">사유</dt>
                    <dd className="text-stone-900">상품준비중</dd>
                    {sched && (
                      <>
                        <dt className="text-stone-500">처리할 날</dt>
                        <dd className="text-stone-900">{dayKo(runOf(x))} 10시</dd>
                      </>
                    )}
                  </dl>
                  {pr.length > 0 && (
                    <ul className="mx-3 mb-2 space-y-0.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] leading-snug font-semibold text-rose-800">
                      {pr.map((p, k) => (
                        <li key={k}>· {p.msg}</li>
                      ))}
                    </ul>
                  )}
                  <div className="mx-3 mb-3 rounded-lg bg-stone-50 px-3 py-2">
                    <p className="mb-1 flex text-[11px] text-stone-500">
                      손님에게 갈 글 <span className={"ml-auto tabular-nums " + (t.length > 500 ? "font-semibold text-rose-700" : "")}>{t.length}/500자</span>
                    </p>
                    <p className="text-sm leading-relaxed whitespace-pre-wrap text-stone-800">{t}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-stone-200 px-4 py-3">
          <button type="button" onClick={close} className="rounded-xl border border-stone-200 px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50">
            닫고 고치기
          </button>
          {!ok && rows.length > 0 && <span className="text-[11px] font-semibold text-rose-700">고칠 곳을 고쳐야 켜져요</span>}
          <button
            type="button"
            disabled={!ok}
            onClick={() => (sched ? doSchedule(rows) : doGo(rows))}
            className="ml-auto flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-stone-300"
          >
            <Truck size={14} /> {sched ? `이대로 예약 (${rows.length}건)` : `이대로 처리 (${rows.length}건)`}
          </button>
        </div>
      </Sheet>
    );
  };

  return (
    <section id="npay-delay" className="scroll-mt-4 rounded-2xl border border-green-200 bg-white">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center gap-2 px-4 pt-3 pb-2 text-left">
        <Truck size={15} className="text-green-700" />
        <span className="text-sm font-bold text-stone-900">네이버페이 발송지연</span>
        <span className="text-xs text-stone-500">처리 안 한 {waiting}건</span>
        {byGroup.over.length > 0 && <span className="rounded-full bg-rose-700 px-2 py-0.5 text-[11px] font-bold text-white">기한 지남 {byGroup.over.length}</span>}
        {byGroup.soon.length > 0 && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">오늘·내일 {byGroup.soon.length}</span>}
        <span className="ml-auto text-[11px] text-stone-400">{v.at ? `${when(v.at)} 읽음` : ""}</span>
        <ChevronDown size={14} className={"text-stone-400 " + (open ? "rotate-180" : "")} />
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-3">
          {v.error && <p className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900">마지막 읽기 실패: {v.error}</p>}
          {msg && <p className="rounded-lg bg-stone-100 px-3 py-1.5 text-xs text-stone-700">{msg}</p>}

          {/* 칸마다 수 — 누르면 그 칸으로 */}
          <div className="flex flex-wrap gap-1.5">
            {GROUPS.map((g) => (
              <button
                key={g.key}
                type="button"
                disabled={!byGroup[g.key].length}
                onClick={() => document.getElementById(`npay-g-${g.key}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })}
                className={"flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold disabled:opacity-40 " + (byGroup[g.key].length ? g.chip : "bg-stone-100 text-stone-500")}
              >
                {g.label} <span className="tabular-nums">{byGroup[g.key].length}</span>
              </button>
            ))}
            <button type="button" onClick={() => setShowPast(!showPast)} className="flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-500 hover:bg-stone-200">
              처리함·사라짐 <span className="tabular-nums">{past.length}</span>
            </button>
          </div>

          {!items.length && <p className="rounded-xl bg-stone-50 px-3 py-3 text-sm text-stone-500">처리할 발송지연이 없어요.</p>}

          {GROUPS.filter((g) => byGroup[g.key].length).map((g) => {
            const list = byGroup[g.key];
            const can = list.filter((x) => !busy(x));
            const all = can.length > 0 && can.every((x) => sel.has(x.id));
            return (
              <div key={g.key} id={`npay-g-${g.key}`} className={"scroll-mt-4 rounded-xl border " + g.tone}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 pt-2 pb-1">
                  <span className={"h-2 w-2 rounded-full " + g.dot} />
                  <span className={"text-sm font-bold " + g.head}>
                    {g.label} <span className="tabular-nums">{list.length}건</span>
                  </span>
                  <span className="text-[11px] text-stone-500">{g.hint}</span>
                  {can.length > 0 && (
                    <label className="ml-auto flex items-center gap-1 text-[11px] text-stone-600">
                      <input type="checkbox" checked={all} onChange={(e) => pickAll(can, e.target.checked)} className="accent-rose-700" /> 이 칸 모두 고르기
                    </label>
                  )}
                </div>
                <div className="overflow-x-auto pb-1">
                  <table className="w-full min-w-[760px] table-fixed text-sm">
                    <colgroup>
                      <col className="w-8" />
                      <col />
                      <col className="w-16" />
                      <col className="w-14" />
                      <col className="w-24" />
                      <col className="w-36" />
                      <col className="w-36" />
                      <col className="w-40" />
                    </colgroup>
                    <thead>
                      <tr className="text-left text-[11px] text-stone-500">
                        <th className="py-1 pr-2 pl-2" />
                        <th className="py-1 pr-2">상품 · 색</th>
                        <th className="py-1 pr-2">손님</th>
                        <th className="py-1 pr-2">결제</th>
                        <th className="py-1 pr-2">발송기한</th>
                        <th className="py-1 pr-2" title="손님 글의 (2주뒤) 자리에 들어가는 날 — 기본 = 처리하는 날 + 1달">새 발송기한 (기본 +1달)</th>
                        <th className="py-1 pr-2">출고 예정 (일정)</th>
                        <th className="py-1 pr-2">상태</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/5">{list.map(row)}</tbody>
                  </table>
                </div>
              </div>
            );
          })}

          {showPast && (
            <div className="rounded-xl border border-stone-200 bg-stone-50">
              <div className="flex items-center gap-2 px-3 pt-2 pb-1">
                <span className="text-sm font-bold text-stone-600">처리함 {doneN} · 사라짐 {goneN}</span>
                <span className="text-[11px] text-stone-500">사라짐 = 네이버 배송준비 목록에서 빠짐(발송했거나 취소)</span>
                <button type="button" onClick={() => setShowPast(false)} className="ml-auto text-[11px] text-stone-500 hover:text-stone-800">
                  접기
                </button>
              </div>
              <ul className="max-h-72 divide-y divide-stone-200/70 overflow-y-auto px-3 pb-2 text-xs">
                {past.slice(0, 80).map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-x-2 py-1 text-stone-600">
                    <span className={"rounded-full px-1.5 py-px text-[10px] font-semibold " + (x.status === "done" ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-600")}>{x.status === "done" ? "처리함" : "사라짐"}</span>
                    <span className="min-w-0 truncate text-stone-800">{clean(x.product)}</span>
                    <span className="text-stone-500">{x.option}</span>
                    <span className="text-stone-400">{x.buyer}</span>
                    <span className="ml-auto tabular-nums text-stone-500">
                      {x.status === "done" ? `기한 ${md(x.deadline0 || "")} → ${md(x.deadline)}` : `기한 ${md(x.deadline)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {items.length > 0 && (
            <div className="rounded-xl border border-stone-200">
              <button type="button" onClick={() => setShowText(!showText)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
                <span className="text-xs font-semibold text-stone-700">손님에게 보이는 상세사유</span>
                <span className="text-[11px] text-stone-400">세원 틀(11/11) · (일정)·(예상일자) = 줄의 '출고 예정', (2주뒤) = 새 발송기한 · 500자까지 · 처리 뒤 못 고쳐요</span>
                {!picked.length && <ChevronDown size={14} className={"ml-auto shrink-0 text-stone-400 " + (textOpen ? "rotate-180" : "")} />}
              </button>
              {textOpen && (
                <div className="px-3 pb-3">
                  <textarea value={base} onChange={(e) => setDetail(e.target.value)} rows={10} className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm leading-relaxed outline-none focus:border-rose-600" />
                </div>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={rescan} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-stone-500 hover:text-stone-800">
              <RefreshCw size={12} /> 지금 다시 읽기
            </button>
            <span className="text-[11px] text-stone-400">사유: 상품준비중 · 날짜는 결제일부터 90일 안</span>
            {pickedBad > 0 && (
              <span className="flex items-center gap-1 text-[11px] font-semibold text-rose-700">
                <AlertTriangle size={12} /> 고른 {picked.length}건 중 {pickedBad}건에 고칠 곳이 있어요
              </span>
            )}
            <span className="ml-auto flex flex-wrap items-center gap-1.5">
              <label className="flex items-center gap-1 text-[11px] text-stone-500" title="비우면 줄마다 기한 전날(기한이 월요일이면 일요일) 10시 · 예약하면 새 발송기한 기본은 처리할 날 + 1달">
                처리할 날
                <input type="date" value={runOn} min={today()} onChange={(e) => setRunOn(e.target.value)} className="rounded-lg border border-stone-200 bg-white px-1.5 py-1 text-xs" />
                {!runOn && <span className="text-stone-400">비우면 기한 전날</span>}
              </label>
              <button type="button" onClick={schedule} disabled={!picked.length || !base.trim()} className="flex items-center gap-1.5 rounded-xl border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-50 disabled:border-stone-200 disabled:text-stone-300">
                고른 {picked.length}건 처리 예약
              </button>
              <button type="button" onClick={go} disabled={!picked.length || !base.trim()} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-stone-300">
                <Truck size={14} /> 고른 {picked.length}건 지금 처리
              </button>
            </span>
          </div>
        </div>
      )}
      {ask && confirmSheet()}
    </section>
  );
}
