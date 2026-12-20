import { useMemo, useState } from "react";
import { PackageSearch, Plus, Trash2, Undo2, ChevronDown, AlertTriangle, CalendarClock, Store } from "lucide-react";
import { changeKey } from "../lib/shoot";
import { when } from "../lib/cs";
import { todayStr } from "../lib/orderTrack";
import { isAuto, etaTo } from "../lib/eta";
import { editLines, undoHist, dropRows, putRow, bumpDate, weekdayOn, mdw, mdwSpan, vendorEdit, vendorClear } from "../lib/inbound";
import { VendorChip, VendorFix } from "./InboundVendor";
import { useInboundData, useInboundPlan, stockAge } from "../lib/useInbound";

/**
 * CS 관리 › 입고 예정 (12/6 세원 "입고예정일 정하는거 디벨롭해줘. 내가 항상 쓰는게 존나 비효율적이야", lib/inbound.js 머리말)
 * 주문이 기다리는 상품·색만 한 줄씩 — SO+ 발주일 + 거래처가 평소 걸린 날로 먼저 채운 '추정'(앰버), 세원이 정한 날은 '확정'.
 * 날짜가 지난 것·모르는 것은 '정할 것'에 모이고 +1일·+3일·+7일·미정 한 번에. 거래처·발주 묶음째로도.
 * 넥스트팩 재고가 덮으면 저절로 '입고 완료'(세원 줄은 자동 정리 — 아래 '바뀐 것'에서 되돌리기). 모자라면 완료 아님.
 * 문자는 여전히 세원이 [보내기]를 눌러야 나간다(늦는 주문). 추정 날짜는 초안 창에 '추정'으로 보인다.
 * 12/7 거래처 고치기 — 줄의 '거래처 ○○' 단추(모든 색 / 이 색만) · 거래처 묶음 머리 '거래처 바꾸기'(묶음 전부). lib/inbound.js setVendor.
 * 12/20 날짜 범위(세원 "하루만 딱 정하지 말고 안 정해진 일정은 며칠~며칠까지") — 날짜 칸 옆 '~ 끝 날'(비우면 하루, dateTo). 지남 판정은 끝 날 기준(lib/eta etaEnd).
 */

const STATE = {
  past: ["적은 날 지남", "bg-rose-100 text-rose-800"],
  late: ["추정도 지남", "bg-rose-100 text-rose-800"],
  nowShort: ["모자람", "bg-rose-100 text-rose-800"],
  none: ["입고일 모름", "bg-rose-50 text-rose-700 ring-1 ring-rose-200"],
  unknown: ["미정", "bg-stone-200 text-stone-700"],
  est: ["추정", "bg-amber-100 text-amber-900"],
  later: ["대략", "bg-stone-100 text-stone-700"],
  set: ["확정", "bg-stone-800 text-white"],
  now: ["지금 출고 가능", "bg-emerald-100 text-emerald-800"],
  done: ["입고 완료", "bg-emerald-100 text-emerald-800"],
};
const FILTERS = [
  ["todo", "정할 것", ["past", "late", "nowShort", "none", "unknown"]],
  ["est", "추정", ["est"]],
  ["set", "정해짐", ["set", "later", "now"]],
  ["done", "입고 완료", ["done"]],
  ["all", "전체", null],
];
const RANK = { past: 0, late: 1, nowShort: 2, none: 3, unknown: 4, est: 5, later: 6, set: 7, now: 8, done: 9 };
const OPEN = new Set(["past", "late", "nowShort", "none", "unknown", "est", "later", "set"]); // 묶음 단추가 바꾸는 줄(입고 완료·지금 가능 빼고)
const idOf = (l) => l.manual?.id || `${l.code}|${l.color}`;
const uniq = (ls) => [...new Map(ls.map((l) => [idOf(l), l])).values()];
const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : "");
const nameOf = (l) => `${l.name || l.code}${l.manual && !l.manual.option ? " 모든 색" : l.color ? ` ${l.color}` : ""}`;
// 날짜를 바꾸면 메모에 적힌 예전 날짜('밤 입고 → 11/20 출고' · '12/08~10 출고 예정')는 지운다 — 손님 글이 메모의 날짜를 먼저 읽어서(scheduleText) 새 날짜와 엇갈린다. 되돌리기로 돌아옴
const clearOldDay = (cur) => (/\d{1,2}\s*\/\s*\d{1,2}/.test(cur?.memo || "") ? { memo: "" } : {});
const F = "rounded-lg border border-stone-200 px-2 py-1 text-xs outline-none focus:border-rose-600";

/** +N일 — 세원이 적은 날(지났으면 오늘) 또는 추정에서, 주말이면 월요일 */
const plusDays = (l, cur, n, today) => {
  const from = cur?.status === "date" && cur.date ? cur.date : l.est && l.est >= today ? l.est : "";
  return weekdayOn(bumpDate(from, n, today));
};
/** 범위 줄이면 끝 날도 같이 +N일(시작보다 늦을 때만 남김) — 12/20 */
const plusTo = (cur, start, n, today) => {
  const to = etaTo(cur);
  const next = to ? weekdayOn(bumpDate(to, n, today)) : "";
  return next > start ? next : "";
};
/** 새 시작 날에 맞는 끝 날 — to 를 주면 그것, 안 주면 지금 끝 날을 남김(시작보다 늦을 때만) */
const toFor = (cur, start, to) => {
  const v = to === undefined ? etaTo(cur) : to;
  return v && v > start ? v : "";
};
const spanText = (d, to) => (to && to > d ? `${md(d)}~${md(to)}` : mdw(d));

export default function InboundBoard({ online, tx = [], vendors = [] }) {
  const data = useInboundData(online);
  const today = todayStr();
  const P = useInboundPlan({ online, inbound: data.inbound, stock: data.stock, live: data.live, tx, vendors, today, onSaved: (v) => data.set("inbound_eta", v) });
  const [filter, setFilter] = useState(null);
  const [by, setBy] = useState("vendor");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [now] = useState(() => Date.now());
  const lines = useMemo(() => P.plan?.lines || [], [P.plan]);
  const count = Object.fromEntries(FILTERS.map(([k, , st]) => [k, st ? lines.filter((l) => st.includes(l.state)).length : lines.length]));
  const f = filter || (count.todo ? "todo" : "all");
  const shown = lines.filter((l) => {
    const st = FILTERS.find((x) => x[0] === f)?.[2];
    return !st || st.includes(l.state);
  });
  const groups = useMemo(() => {
    const m = new Map();
    for (const l of shown) {
      const k = by === "vendor" ? l.vendor || "" : l.so?.oid || "";
      const label = by === "vendor" ? l.vendor || "거래처 모름" : l.so ? `${l.so.title || "SO+ 발주"} · ${mdw(l.so.on)}` : "SO+ 발주 없음 (미송·기타)";
      if (!m.has(k)) m.set(k, { key: k, label, lines: [] });
      m.get(k).lines.push(l);
    }
    return [...m.values()].sort((a, b) => Math.min(...a.lines.map((l) => RANK[l.state])) - Math.min(...b.lines.map((l) => RANK[l.state])) || b.lines.length - a.lines.length);
  }, [shown, by]);

  const save = async (fn, text) => {
    setBusy(true);
    try {
      const next = await changeKey("inbound_eta", online, fn, { items: [] });
      data.set("inbound_eta", next);
      if (text) setToast({ text, hid: next.hist?.[0]?.id });
    } catch (e) {
      setToast({ text: e?.message || "저장을 못 했어요 — 한 번 더 눌러 주세요." });
    } finally {
      setBusy(false);
    }
  };
  /** 줄들(한 줄·묶음)에 같은 손질 — 같은 세원 줄은 한 번만 */
  const edit = (ls, patch, what) => {
    const t = uniq(ls);
    if (!t.length) return;
    const head = t.length > 1 ? `${nameOf(t[0])} 외 ${t.length - 1}개` : nameOf(t[0]);
    save((w) => editLines(w, t, patch, `${head} — ${what}`, new Date().toISOString(), "ERP"), `${head} ${what}`);
  };
  const act = {
    plus: (ls, n) =>
      edit(
        ls,
        (l, cur) => {
          const date = plusDays(l, cur, n, today);
          return { status: "date", date, dateTo: plusTo(cur, date, n, today), ...clearOldDay(cur) };
        },
        `+${n}일`,
      ),
    unknown: (ls) => edit(ls, (l, cur) => ({ status: "unknown", date: "", ...clearOldDay(cur) }), "미정"),
    now: (ls) => edit(ls, (l, cur) => ({ status: "now", date: "", ...clearOldDay(cur) }), "지금 출고 가능"),
    date: (ls, d, to) => d && edit(ls, (l, cur) => ({ status: "date", date: d, dateTo: toFor(cur, d, to), ...clearOldDay(cur) }), `${spanText(d, to)} 입고`),
    // 끝 날만 — 시작은 지금 적힌 날(없으면 추정, 그것도 없으면 오늘). 비우면 하루짜리로
    dateTo: (ls, to) =>
      edit(
        ls,
        (l, cur) => {
          const has = cur?.status === "date" && cur.date;
          const date = has ? cur.date : l.est && l.est >= today ? l.est : today;
          return { status: "date", date, dateTo: to && to > date ? to : "", ...(has ? {} : clearOldDay(cur)) };
        },
        to ? `~${md(to)}까지` : "끝 날 지움(하루)",
      ),
    confirm: (ls) => edit(ls.filter((l) => l.est && l.est >= today), (l, cur) => ({ status: "date", date: l.est, dateTo: "", ...clearOldDay(cur) }), "추정대로 확정"),
    memo: (l, memo) => edit([l], (x, cur) => ({ ...(cur ? {} : { status: x.est && x.est >= today ? "date" : "unknown", date: x.est && x.est >= today ? x.est : "" }), memo }), "메모"),
    drop: (l) => save((w) => dropRows(w, [l.manual.id], `${nameOf(l)} — 세원 줄 지움(추정으로)`), `${nameOf(l)} 세원 줄 지움 — 추정으로`),
    undo: (hid) => save((w) => undoHist(w, hid), "되돌렸어요"),
    // 거래처 고치기(12/7) — scope 'code' 모든 색 · 'color' 그 색만
    vendor: (ls, scope, v) => {
      const e = vendorEdit(ls, scope, v);
      return e ? save(e.fn, e.text) : Promise.resolve();
    },
    vendorReset: (ls) => {
      const e = vendorClear(ls);
      return e ? save(e.fn, e.text) : Promise.resolve();
    },
  };

  const { at: stockAt } = stockAge(data.stock);
  const hist = P.effective?.hist || data.inbound?.hist || [];
  const auto = hist.filter((h) => h.by === "자동 정리" && now - Date.parse(h.at || 0) < 2 * 864e5);
  const leads = P.plan?.leads;
  const leadText = leads
    ? Object.entries(leads.by)
        .filter(([, v]) => v.n >= 3)
        .sort((a, b) => b[1].n - a[1].n)
        .slice(0, 6)
        .map(([id, v]) => `${vendors.find((x) => x.id === id)?.name || "?"} ${v.days}일`)
        .join(" · ")
    : "";
  return (
    <section className="rounded-2xl border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <PackageSearch size={15} className="text-amber-700" />
        <span className="text-sm font-bold text-stone-900">거래처 입고 예정</span>
        <span className="text-xs text-stone-500">주문이 기다리는 상품만 — SO+ 발주일 + 거래처가 평소 걸린 날로 먼저 채워요(추정). 틀린 것만 고치세요.</span>
      </div>
      <div className="space-y-3 px-4 pb-4">
        {!P.ready ? (
          <p className="py-3 text-xs text-stone-400">주문·넥스트팩 재고·SO+ 발주·장끼를 읽는 중…</p>
        ) : (
          <>
            {!P.fresh && (
              <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <AlertTriangle size={13} className="mt-px shrink-0" /> 넥스트팩 현재고가 {stockAt ? when(stockAt) : "없어요"} — 12시간 넘게 지나서 '입고 완료' 자동 정리는 쉬어요.
              </p>
            )}
            {auto.length > 0 && (
              <ul className="space-y-1">
                {auto.slice(0, 3).map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
                    <span className="font-semibold">자동 정리 {when(h.at)}</span>
                    <span className="min-w-0 flex-1">{h.why}</span>
                    <button type="button" disabled={busy} onClick={() => act.undo(h.id)} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-emerald-800 hover:bg-emerald-100">
                      <Undo2 size={12} /> 되돌리기
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <nav className="flex gap-1 rounded-xl bg-stone-100 p-1" aria-label="입고 예정 거르기">
                {FILTERS.map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={f === k} className={"rounded-lg px-2.5 py-1 text-xs font-semibold " + (f === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
                    {label} <span className={"tabular-nums " + (k === "todo" && count.todo ? "text-rose-700" : "")}>{count[k]}</span>
                  </button>
                ))}
              </nav>
              <nav className="ml-auto flex gap-1 rounded-xl bg-stone-100 p-1" aria-label="묶는 법">
                {[
                  ["vendor", "거래처별"],
                  ["so", "발주별"],
                ].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setBy(k)} aria-pressed={by === k} className={"rounded-lg px-2.5 py-1 text-xs font-semibold " + (by === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
                    {label}
                  </button>
                ))}
              </nav>
            </div>
            {toast && (
              <p className="flex items-center gap-2 rounded-lg bg-stone-800 px-3 py-1.5 text-xs text-white">
                <span className="min-w-0 flex-1">{toast.text}</span>
                {toast.hid && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      act.undo(toast.hid);
                      setToast(null);
                    }}
                    className="flex items-center gap-1 font-semibold text-rose-200 hover:text-white"
                  >
                    <Undo2 size={12} /> 되돌리기
                  </button>
                )}
                <button type="button" onClick={() => setToast(null)} className="text-stone-400 hover:text-white" aria-label="닫기">
                  ×
                </button>
              </p>
            )}
            {!groups.length ? (
              <p className="py-3 text-center text-xs text-stone-400">{f === "todo" ? "정할 것이 없어요 — 날짜가 지난 것·모르는 것이 생기면 여기에 모여요." : "해당하는 상품이 없어요."}</p>
            ) : (
              groups.map((g) => <Group key={g.key || "-"} g={g} today={today} act={act} busy={busy} by={by} vendors={vendors} tx={tx} />)
            )}
            <p className="text-[11px] leading-relaxed text-stone-400">
              추정 = 최근 21일 SO+ 발주 뒤 장끼 — 사입·미송 받음이면 +1일, 미송 잡힘이면 + 그 거래처가 평소 걸린 날{leads?.all != null ? `(전체 ${leads.all}일${leadText ? ` · ${leadText}` : ""})` : ""}, 주말이면 월요일. 세원이 적은 날이 늘 먼저예요. 손님 문자는 늦는 주문에서 [보내기]를 눌러야만 나가요.
            </p>
          </>
        )}
        <Others inbound={data.inbound} lines={lines} hist={hist} busy={busy} save={save} undo={act.undo} />
      </div>
    </section>
  );
}

function Group({ g, today, act, busy, by, vendors, tx }) {
  const open = g.lines.filter((l) => OPEN.has(l.state));
  const est = g.lines.filter((l) => l.state === "est");
  const [day, setDay] = useState("");
  const [dayTo, setDayTo] = useState("");
  const [vOpen, setVOpen] = useState(false);
  return (
    <div className="rounded-xl border border-stone-200">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-stone-100 bg-stone-50/60 px-3 py-2">
        <span className="text-sm font-bold text-stone-900">{g.label}</span>
        <span className="text-xs text-stone-500 tabular-nums">{g.lines.length}개</span>
        {by === "vendor" && (
          <button type="button" onClick={() => setVOpen((v) => !v)} aria-expanded={vOpen} title="이 묶음 상품 전부의 거래처를 한 번에" className={"inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold " + (g.key ? "text-stone-500 hover:bg-white hover:text-stone-800" : "bg-amber-50 text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100")}>
            <Store size={11} /> {g.key ? "거래처 바꾸기" : "거래처 고르기"}
          </button>
        )}
        {by === "vendor" && g.lines[0]?.vlead && g.lines.some((l) => l.base === "misong") && <span className="text-[11px] text-stone-400">미송 보통 {g.lines[0].vlead}일</span>}
        {open.length > 1 && (
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-stone-400">{open.length}개 한 번에</span>
            {[1, 3, 7].map((n) => (
              <button key={n} type="button" disabled={busy} onClick={() => act.plus(open, n)} className="rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-stone-700 hover:border-stone-400">
                +{n}일
              </button>
            ))}
            <button type="button" disabled={busy} onClick={() => act.unknown(open)} className="rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-stone-700 hover:border-stone-400">
              미정
            </button>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={F + " py-0.5"} aria-label="묶음 날짜(시작)" />
            <span className="text-[11px] text-stone-400">~</span>
            <input type="date" value={dayTo} min={day || undefined} onChange={(e) => setDayTo(e.target.value)} className={F + " py-0.5"} aria-label="묶음 끝 날짜(비우면 하루)" title="정해지지 않은 일정은 끝 날까지 — 비우면 하루" />
            {day && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  act.date(open, day, dayTo > day ? dayTo : "");
                  setDay("");
                  setDayTo("");
                }}
                className="rounded-md bg-stone-800 px-1.5 py-0.5 text-[11px] font-semibold text-white"
              >
                {dayTo > day ? `${md(day)}~${md(dayTo)}` : md(day)}로
              </button>
            )}
            {est.length > 1 && (
              <button type="button" disabled={busy} onClick={() => act.confirm(est)} className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100">
                추정대로 확정 {est.length}
              </button>
            )}
          </div>
        )}
      </div>
      {vOpen && (
        <div className="border-b border-stone-100 px-3 pb-2">
          <VendorFix targets={g.lines} vendors={vendors} tx={tx} busy={busy} onSave={(scope, v) => act.vendor(g.lines, scope, v).then(() => setVOpen(false))} onReset={() => act.vendorReset(g.lines).then(() => setVOpen(false))} onClose={() => setVOpen(false)} />
        </div>
      )}
      <ul className="divide-y divide-stone-100">
        {g.lines.map((l) => (
          <Line key={l.key} l={l} today={today} act={act} busy={busy} vendors={vendors} tx={tx} />
        ))}
      </ul>
    </div>
  );
}

function Line({ l, today, act, busy, vendors, tx }) {
  const [memoOpen, setMemoOpen] = useState(false);
  const [vOpen, setVOpen] = useState(false);
  const m = l.manual;
  const [label, tone] = STATE[l.state] || ["", ""];
  const s = l.stock;
  const stockText = s.ok ? `넥스트팩 재고 ${s.qty}장` : s.short ? `넥스트팩 ${s.short}장 모자람` : s.listed ? "넥스트팩 재고 0" : "넥스트팩 재고 없음";
  const dayText =
    l.state === "done"
      ? ""
      : m?.status === "date"
        ? mdwSpan(m)
        : m?.status === "later"
          ? m.memo || "대략"
          : m?.status === "now"
            ? "지금 출고 가능으로 적힘"
            : m
              ? "미정"
              : l.est
                ? mdw(l.est)
                : "날짜 근거 없음";
  const days = l.since ? Math.round((new Date(`${today}T00:00:00`) - new Date(`${l.since}T00:00:00`)) / 864e5) : 0;
  const suggest = m && l.est && l.est >= today && ["past", "unknown", "nowShort"].includes(l.state); // 세원 날이 지났거나 미정일 때만(대략 범위는 세원 말 그대로)
  const isOpen = l.state !== "done";
  return (
    <li className={"px-3 py-2 " + (l.state === "done" ? "opacity-70" : "")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-semibold text-stone-900">{l.name || l.code}</span>
        {l.color && <span className="rounded bg-stone-800 px-1.5 py-px text-[11px] font-semibold text-white">{l.color}</span>}
        {m && !m.option && <span className="rounded bg-stone-100 px-1.5 py-px text-[11px] text-stone-600">모든 색 줄</span>}
        <span className="text-xs text-stone-500 tabular-nums">
          주문 {l.orders}건 · {l.pieces}장{days > 0 ? ` · 결제 ${days}일째` : ""}
        </span>
        <span className={"text-xs " + (s.ok ? "text-emerald-700" : s.short ? "font-semibold text-rose-700" : "text-stone-400")}>{stockText}</span>
        <VendorChip line={l} open={vOpen} onClick={() => setVOpen((v) => !v)} />
      </div>
      {vOpen && <VendorFix targets={[l]} vendors={vendors} tx={tx} busy={busy} onSave={(scope, v) => act.vendor([l], scope, v).then(() => setVOpen(false))} onReset={() => act.vendorReset([l]).then(() => setVOpen(false))} onClose={() => setVOpen(false)} />}
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={"rounded-full px-2 py-0.5 text-[11px] font-bold " + tone}>{label}</span>
        {dayText && <span className={"text-sm font-semibold tabular-nums " + (["past", "late"].includes(l.state) ? "text-rose-700 line-through decoration-rose-300" : "text-stone-900")}>{dayText}</span>}
        {m?.memo && m.status !== "later" && <span className="text-xs text-stone-600">"{m.memo}"</span>}
        <span className="text-[11px] text-stone-400">{m ? `${m.by === "자동" ? "" : "세원이 적음"}${m.at ? ` ${when(m.at)}` : ""}${l.est ? ` · 추정은 ${mdw(l.est)} (${l.why})` : ""}` : l.why}</span>
      </div>
      {isOpen && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {[1, 3, 7].map((n) => (
            <button key={n} type="button" disabled={busy} onClick={() => act.plus([l], n)} className="rounded-md border border-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-700 hover:border-stone-400">
              +{n}일
            </button>
          ))}
          <button type="button" disabled={busy} onClick={() => act.unknown([l])} className="rounded-md border border-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-700 hover:border-stone-400">
            미정
          </button>
          <input type="date" value={m?.status === "date" ? m.date || "" : ""} onChange={(e) => act.date([l], e.target.value)} className={F} aria-label="입고일(시작)" />
          <span className="text-xs text-stone-400">~</span>
          <input
            type="date"
            value={etaTo(m) || ""}
            min={m?.status === "date" && m.date ? m.date : undefined}
            onChange={(e) => act.dateTo([l], e.target.value)}
            className={F}
            aria-label="끝 날짜(비우면 하루)"
            title="정해지지 않은 일정은 끝 날까지 — 비우면 하루. 지남은 끝 날 기준"
          />
          {l.state === "est" && (
            <button type="button" disabled={busy} onClick={() => act.confirm([l])} className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 hover:bg-amber-100">
              추정대로 확정
            </button>
          )}
          {suggest && (
            <button type="button" disabled={busy} onClick={() => act.date([l], l.est)} className="flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 hover:bg-amber-100">
              <CalendarClock size={12} /> 추정 {mdw(l.est)}로
            </button>
          )}
          {l.state !== "now" && (
            <button type="button" disabled={busy} onClick={() => act.now([l])} title="넥스트팩에 들어온 걸 알 때 — 재고가 모자라면 다시 '정할 것'으로 와요" className="rounded-md px-2 py-0.5 text-xs text-stone-500 hover:text-stone-800">
              지금 출고 가능
            </button>
          )}
          <button type="button" onClick={() => setMemoOpen((v) => !v)} className="rounded-md px-2 py-0.5 text-xs text-stone-500 hover:text-stone-800">
            메모{memoOpen ? " 닫기" : ""}
          </button>
          {m && (
            <button type="button" disabled={busy} onClick={() => act.drop(l)} title="세원이 적은 줄을 지우고 자동 추정으로" className="ml-auto rounded-md p-1 text-stone-300 hover:text-rose-700" aria-label="세원 줄 지우기">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      )}
      {isOpen && memoOpen && (
        <input
          autoFocus
          defaultValue={m?.memo || ""}
          onBlur={(e) => e.target.value !== (m?.memo || "") && act.memo(l, e.target.value.trim())}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          placeholder="손님 문자에 그대로 들어가요 — 예: 밤 입고 / 12/8~10 출고 예정"
          className={F + " mt-1.5 w-full max-w-md"}
        />
      )}
    </li>
  );
}

/** 주문이 기다리지 않는 세원 줄 · 직접 넣기 · 바뀐 것(되돌리기) */
function Others({ inbound, lines, hist, busy, save, undo }) {
  const [open, setOpen] = useState(false);
  const [add, setAdd] = useState({ code: "", option: "", status: "date", date: "", dateTo: "", memo: "" });
  const used = new Set(lines.map((l) => l.manual?.id).filter(Boolean));
  const rest = (inbound?.items || []).filter((x) => !isAuto(x) && !used.has(x.id)).sort((a, b) => `${a.code}${a.option}`.localeCompare(`${b.code}${b.option}`));
  const put = () => {
    const code = add.code.trim();
    if (!code) return;
    const option = add.option.trim();
    const { dateTo, ...rest } = add;
    const row = { ...rest, code, option, id: `${code}|${option}`, date: add.status === "date" ? add.date : "", ...(add.status === "date" && add.date && dateTo > add.date ? { dateTo } : {}), at: new Date().toISOString(), by: "ERP" };
    save((w) => putRow(w, row, `${code} ${option || "모든 색"} — 직접 넣음`), `${code} ${option || "모든 색"} 넣었어요`);
    setAdd({ code: "", option: "", status: "date", date: "", dateTo: "", memo: "" });
  };
  return (
    <div className="rounded-xl border border-stone-200">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-stone-600">
        <ChevronDown size={14} className={"transition-transform " + (open ? "" : "-rotate-90")} />
        직접 넣기 · 주문 없는 입고 예정 {rest.length}개 · 바뀐 것 {hist.length}개
      </button>
      {open && (
        <div className="space-y-3 border-t border-stone-100 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <input value={add.code} onChange={(e) => setAdd({ ...add, code: e.target.value })} placeholder="고유네임 예: 투톤" className={F + " w-28"} />
            <input value={add.option} onChange={(e) => setAdd({ ...add, option: e.target.value })} placeholder="색 (비우면 모든 색)" className={F + " w-32"} />
            <select value={add.status} onChange={(e) => setAdd({ ...add, status: e.target.value })} className={F}>
              <option value="date">날짜 입고</option>
              <option value="later">대략·범위</option>
              <option value="unknown">미정</option>
              <option value="now">지금 출고 가능</option>
            </select>
            {add.status === "date" && (
              <>
                <input type="date" value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} className={F} aria-label="입고일(시작)" />
                <span className="text-xs text-stone-400">~</span>
                <input type="date" value={add.dateTo} min={add.date || undefined} onChange={(e) => setAdd({ ...add, dateTo: e.target.value })} className={F} aria-label="끝 날짜(비우면 하루)" />
              </>
            )}
            <input value={add.memo} onChange={(e) => setAdd({ ...add, memo: e.target.value })} placeholder="메모 (손님 문자에 그대로)" className={F + " w-56"} />
            <button type="button" onClick={put} disabled={!add.code.trim() || busy} className="flex items-center gap-1 rounded-lg bg-stone-800 px-2.5 py-1 text-xs font-semibold text-white disabled:bg-stone-300">
              <Plus size={12} /> 넣기
            </button>
          </div>
          {rest.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] text-stone-500">주문이 기다리지 않는 세원 줄 — 다음 주문에 쓰여요. 필요 없으면 지우기</p>
              <ul className="divide-y divide-stone-100 text-xs">
                {rest.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 py-1">
                    <span className="font-semibold text-stone-800">{x.code}</span>
                    <span className="text-stone-500">{x.option || "모든 색"}</span>
                    <span className="text-stone-700">{x.status === "date" ? mdwSpan(x) : x.status === "now" ? "지금 출고 가능" : x.status === "later" ? "대략" : "미정"}</span>
                    {x.memo && <span className="text-stone-500">"{x.memo}"</span>}
                    {x.at && <span className="text-stone-400">{when(x.at)}</span>}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => save((w) => dropRows(w, [x.id], `${x.code} ${x.option || "모든 색"} — 지움`), `${x.code} ${x.option || "모든 색"} 지웠어요`)}
                      className="ml-auto text-stone-300 hover:text-rose-700"
                      aria-label="지우기"
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {hist.length > 0 && (
            <div>
              <p className="mb-1 text-[11px] text-stone-500">바뀐 것 (최근 것부터) — 되돌리면 그 전 줄로</p>
              <ul className="divide-y divide-stone-100 text-xs">
                {hist.slice(0, 12).map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-2 py-1">
                    <span className={"font-semibold " + (h.by === "자동 정리" ? "text-emerald-700" : "text-stone-700")}>{h.by}</span>
                    <span className="min-w-0 flex-1 text-stone-600">{h.why}</span>
                    <span className="text-stone-400">{when(h.at)}</span>
                    <button type="button" disabled={busy} onClick={() => undo(h.id)} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-stone-600 hover:bg-stone-100">
                      <Undo2 size={12} /> 되돌리기
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
