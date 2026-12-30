/**
 * CS 관리 › 늦는 주문 — 이지어드민 재고로 오늘 나갈지 계산하고 안내를 한꺼번에 (2026-12-23)
 *
 * 세원: "내가 항상 늦는 주문 하나씩 입력해야되는게 너무 비효율적이여서 너가 이지어드민 재고 끌어와서 넣어주고 이 주문건이 오늘 나갈 수 있을지 계산해서 CS만들어주게 만들어줘"
 *   StockBar  맨 위 한 줄 — 재고 읽은 시각 · [새로 읽기](cs_queue ez_stock) · 읽는 중/막힘 이유(settings ez_stock)
 *   ShipTabs  오늘 다 나감 · 일부만 · 못 나감 — 누르면 거르기 (계산 = lib/shipToday)
 *   EtaAsk    입고일을 모르거나 지난 상품+색마다 한 번만 적는 칸 → inbound_eta(입고 예정과 같은 저장)
 *   SendBar · SendSheet  고른 N건 보내기 → 확인 창 → lib/lateDraft.queueSends. ⛔ 세원이 누른 것만 나간다
 */
import { useRef, useState } from "react";
import { AlertTriangle, CalendarDays, Check, PackageSearch, RefreshCw, Send } from "lucide-react";
import { Sheet, SheetHead } from "./ShootBits";
import { itemLabel } from "../lib/late";
import { noShipText, verdictText } from "../lib/shipToday";
import { costText } from "../lib/smsCost";
import { SmsCost, useSmsBalance } from "./SmsCost";
import { kindLabel, maskName, pcBlock, queueSends, sendJobs } from "../lib/lateDraft";
import { newId } from "../lib/id";

const pad = (n) => String(n).padStart(2, "0");
/** ISO → '12/23 14:20' */
const mdhm = (iso) => {
  const d = new Date(iso || "");
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const Chip = ({ className = "", ...p }) => <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + className} {...p} />;

const VERDICT_TONE = { all: "bg-emerald-100 text-emerald-800", part: "bg-amber-100 text-amber-900", none: "bg-rose-100 text-rose-800", unknown: "bg-stone-100 text-stone-600" };
export function VerdictChip({ ship, plan }) {
  const v = ship?.verdict || "unknown";
  return <Chip className={VERDICT_TONE[v]}>{verdictText(v, plan)}</Chip>;
}

export function StockBar({ plan, stock, ez, worker, busy, onAsk, now }) {
  if (stock === undefined) return null; // 아직 불러오는 중
  const can = (worker?.caps || []).includes("ezStock");
  const pcOn = !!worker?.at && now - Date.parse(worker.at) < 3 * 60000;
  const amber = !!plan?.stale;
  const trouble = !busy && ["blocked", "error"].includes(ez?.status);
  const state =
    busy === "run" ? "이지어드민에서 읽는 중이에요" : busy === "ask" ? "맡겼어요 · 곧 읽기 시작해요" : busy === "wait" ? ez?.why || "사무실 PC가 다른 일을 끝내면 읽어요" : trouble ? (ez.captcha ? "이지어드민에서 보안 코드를 풀고 다시 눌러 주세요" : ez.why || "이번엔 못 읽었어요 · 다시 눌러 주세요") : "";
  const off = !can ? "사무실 PC 프로그램을 다시 켜면 쓸 수 있어요" : !pcOn ? "사무실 PC가 꺼져 있어요" : "";
  return (
    <section data-stock-bar className={"mb-3 rounded-2xl border px-4 py-2.5 " + (amber ? "border-amber-300 bg-amber-50" : "border-stone-200 bg-white")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <PackageSearch size={15} className={amber ? "text-amber-700" : "text-rose-700"} />
        <span className="text-sm font-bold text-stone-900 tabular-nums">{plan?.known ? `이지어드민 재고 ${mdhm(plan.at)} 기준` : "이지어드민 재고를 아직 못 읽었어요"}</span>
        {plan?.known && amber && <span className="text-xs font-semibold text-amber-900">읽은 지 오래됐어요 · 새로 읽고 보는 게 정확해요</span>}
        {noShipText(plan) && <span className="text-xs font-semibold text-stone-600">{noShipText(plan)}</span>}
        <button
          type="button"
          onClick={onAsk}
          disabled={!!off || !!busy}
          title={off}
          className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:border-rose-300 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-auto"
        >
          <RefreshCw size={12} className={busy === "run" ? "animate-spin" : ""} /> 이지어드민 재고 새로 읽기
        </button>
      </div>
      {state && (
        <p role={trouble ? "alert" : "status"} className={"mt-1 text-xs " + (trouble ? "font-semibold text-rose-800" : "text-stone-600")}>
          {state}
          {trouble && ez.at ? ` (${mdhm(ez.at)})` : ""}
        </p>
      )}
      {off && !busy && <p className="mt-1 text-xs text-stone-500">{off}</p>}
    </section>
  );
}

const TABS = [
  ["", "전체"],
  ["all", "다 나감"],
  ["part", "일부만 나감"],
  ["none", "못 나감"],
];
export function ShipTabs({ list, plan, value, onChange }) {
  const n = (v) => list.filter((x) => !v || x.ship?.verdict === v).length;
  const day = plan?.isToday === false ? noShipText(plan).match(/\d+\/\d+/)?.[0] || "" : "오늘";
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-2">
      <b className="text-xs text-stone-700">{day}</b>
      <span className="flex max-w-full rounded-lg bg-stone-100 p-0.5" role="group" aria-label={`${day} 나가는지로 거르기`}>
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(value === k ? "" : k)} className={"whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-semibold tabular-nums sm:px-3 " + (value === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
            {label} {n(k)}
          </button>
        ))}
      </span>
      <span className="text-[11px] text-stone-500">출고 전 주문 {plan?.counts.orders || 0}건 전부에 오래 기다린 순서로 재고를 나눠 준 결과예요.</span>
    </div>
  );
}

const DATE = "min-w-0 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-rose-600 max-sm:w-[8.2rem] max-sm:px-1.5";
const FOLD = 6;
/** 입고일을 모르거나 지난 상품+색 — 한 번만 적으면 그 상품을 기다리는 주문 전부에 들어간다. 날짜는 지어내지 않는다 */
export function EtaAsk({ asks, today, busy, onSave }) {
  const [v, setV] = useState({}); // key → {day, to}
  const [all, setAll] = useState(false);
  if (!asks.length) return null;
  const set = (k, p) => setV((s) => ({ ...s, [k]: { ...(s[k] || {}), ...p } }));
  return (
    <section data-eta-ask className="mx-4 mb-3 rounded-xl border border-amber-300 bg-amber-50/60">
      <p className="px-3 pt-2.5 pb-1.5 text-sm text-stone-700">
        <CalendarDays size={14} className="mr-1 inline text-amber-700" />
        <b className="text-stone-900">입고일을 적어 주세요 · 상품 {asks.length}가지</b> <span className="text-xs text-stone-600">한 번 적으면 그 상품을 기다리는 주문 전부에 들어가요. 모르면 비워 두세요.</span>
      </p>
      <ul>
        {(all ? asks : asks.slice(0, FOLD)).map((a) => {
          const x = v[a.key] || {};
          const past = !!x.day && x.day < today;
          return (
            <li key={a.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-amber-200/70 px-3 py-2">
              <span className="min-w-0 flex-1 basis-56 text-sm">
                <b className="text-stone-900">{a.name}</b> {a.color && <span className="rounded bg-stone-800 px-1.5 py-px text-[11px] font-semibold text-white">{a.color}</span>}
                <span className="block text-xs text-stone-600">
                  기다리는 주문 <b className="tabular-nums">{a.orders}건</b> · {a.why}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5 max-sm:w-full">
                <input type="date" min={today} value={x.day || ""} onChange={(e) => set(a.key, { day: e.target.value })} className={DATE} aria-label={`${a.name} ${a.color} 입고일`} />
                <span className="text-xs text-stone-500">~</span>
                <input type="date" min={x.day || today} value={x.to || ""} onChange={(e) => set(a.key, { to: e.target.value })} className={DATE} aria-label={`${a.name} ${a.color} 입고 끝 날(비우면 하루)`} title="정해지지 않은 일정은 끝 날까지 · 비우면 하루" />
                <button type="button" disabled={!x.day || past || busy} onClick={() => onSave(a, x.day, x.to || "")} className="rounded-lg bg-stone-800 px-3 py-1.5 text-sm font-semibold text-white hover:bg-stone-900 disabled:cursor-not-allowed disabled:bg-stone-300 max-sm:w-full">
                  저장
                </button>
              </span>
              {past && <span className="w-full text-xs font-semibold text-rose-700">이미 지난 날이에요. 오늘이나 그 뒤 날짜로 적어 주세요.</span>}
            </li>
          );
        })}
      </ul>
      {asks.length > FOLD && (
        <button type="button" onClick={() => setAll(!all)} className="w-full border-t border-amber-200/70 py-2 text-sm font-semibold text-stone-600 hover:bg-amber-50">
          {all ? "접기" : `${asks.length - FOLD}가지 더 보기`}
        </button>
      )}
    </section>
  );
}

/** drafts = [{x, d}] (1차·2차) — 고른 수와 왜 안 켜졌는지 한 줄 */
export function SendBar({ drafts, chosen, onOpen }) {
  const text = drafts.filter((o) => !o.d.skip);
  const sent = text.filter((o) => o.d.sent).length;
  const wait = text.filter((o) => !o.d.sent && o.d.block.length).length;
  const ask = text.filter((o) => !o.d.block.length && o.d.ask.length).length;
  const go = drafts.filter((o) => o.d.skip === "ship").length;
  const np = drafts.filter((o) => o.d.skip === "npay").length;
  if (!drafts.length) return null;
  const bits = [ask && `확인할 것 ${ask}건(체크 꺼짐)`, wait && `입고일·글을 채울 것 ${wait}건`, sent && `맡긴 것 ${sent}건`, go && `안내 필요 없음 ${go}건`, np && `네이버페이 ${np}건은 발송지연에서`].filter(Boolean);
  return (
    <div data-send-bar className="mx-4 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-stone-50 px-3 py-2.5">
      <span className="min-w-0 flex-1 basis-56 text-sm text-stone-700">
        <b className="text-stone-900 tabular-nums">안내 문자 초안 {text.length - sent - wait}건 완성</b>
        {bits.length > 0 && <span className="text-xs text-stone-600"> · {bits.join(" · ")}</span>}
      </span>
      {chosen.length > 0 && <span className="text-xs text-stone-600 tabular-nums">{costText(chosen.length)}</span>}
      <button type="button" disabled={!chosen.length} onClick={onOpen} className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-rose-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:bg-stone-300 sm:w-auto">
        <Send size={14} /> 고른 {chosen.length}건 보내기
      </button>
    </div>
  );
}

/** 한꺼번에 보내기 확인 창 — 나눠 보내는 주문(①)은 한 건 창과 똑같이 '합포 제외 했어요'를 켠 것만 나간다(처음엔 꺼짐) */
export function SendSheet({ list, online, worker, plan, today, now, onClose, onSent }) {
  const [hapo, setHapo] = useState({}); // 주문번호 → true
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lock = useRef(false); // 두 번 눌러도 한 번만
  const ids = useRef(new Map()); // 글 → 일감 번호(실패해 다시 눌러도 같은 번호)
  const [batch] = useState(() => newId("batch"));
  const split = list.filter((o) => o.d.kind === "split");
  const go = list.filter((o) => o.d.kind !== "split" || hapo[o.x.id]);
  const block = pcBlock(worker, now);
  const bal = useSmsBalance(online, worker, true);
  const send = async () => {
    if (lock.current || block || !go.length) return;
    lock.current = true;
    setBusy(true);
    setErr("");
    try {
      const r = await queueSends(online, sendJobs(go.map(({ x, d }) => ({ id: x.id, text: d.text, key: `o:${x.id}` })), { batch, ids: ids.current }), today);
      onSent(`문자 ${r.sent}건 보내기를 사무실 PC에 맡겼어요 · 잠시 뒤 결과가 위에 떠요.${r.skipped ? ` 이미 맡겼거나 오늘 보낸 ${r.skipped}건은 뺐어요.` : ""}`);
      onClose();
    } catch (e) {
      setErr(`맡기지 못했어요 · 다시 눌러 주세요. ${e?.message || ""}`);
      lock.current = false;
      setBusy(false);
    }
  };
  const every = split.length > 0 && split.every((o) => hapo[o.x.id]);
  return (
    <Sheet onClose={onClose} wide>
      <SheetHead title={`안내 문자 보내기 · 고른 주문 ${list.length}건`} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {plan?.stale && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">재고가 {mdhm(plan.at)}에 읽은 거예요. 새로 읽고 보내면 더 정확해요.</p>}
        {split.length > 0 && (
          <div className={"rounded-xl border px-3 py-2 text-sm " + (every ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
            <p className="font-semibold">나눠 보낼 주문 {split.length}건 · 이지어드민에서 합포 제외를 먼저 해 주세요</p>
            <p className="mt-0.5 text-xs">합포 제외는 이 단추로 되지 않아요. 다 한 주문만 '합포 제외 했어요'를 켜면 그 주문만 문자가 나가요. 두 번째 택배비는 우리가 내요.</p>
            <label className="mt-1.5 flex w-fit items-center gap-1.5 font-semibold">
              <input type="checkbox" checked={every} onChange={(e) => setHapo(e.target.checked ? Object.fromEntries(split.map((o) => [o.x.id, true])) : {})} className="h-4 w-4 accent-emerald-700" /> {split.length}건 모두 합포 제외 했어요
            </label>
          </div>
        )}
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200">
          {list.map(({ x, d }) => (
            <li key={x.id} className="px-3 py-2 text-sm">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <b className="text-stone-900">{maskName(x.name)}</b>
                <span className="font-mono text-xs text-stone-400">{x.id}</span>
                <Chip className="bg-stone-100 text-stone-700">{kindLabel(d.kind)}</Chip>
                {d.edited && <Chip className="bg-sky-50 text-sky-800">고친 글</Chip>}
                {d.ask.map((a) => (
                  <Chip key={a} className="bg-amber-100 text-amber-900">
                    {a}
                  </Chip>
                ))}
                <button type="button" onClick={() => setOpen(open === x.id ? "" : x.id)} aria-expanded={open === x.id} className="ml-auto text-xs font-semibold text-stone-500 hover:text-rose-700">
                  {open === x.id ? "글 접기" : "글 보기"}
                </button>
              </div>
              <p className="mt-0.5 text-stone-700">
                {x.ready?.length > 0 && <span className="mr-2 text-emerald-800">먼저 {x.ready.map(itemLabel).join(", ")}</span>}
                <span>늦음 {x.wait.map(itemLabel).join(", ")}</span>
                {d.vals.inDay && <span className="text-stone-500"> · {d.vals.inDay} 입고</span>}
              </p>
              {d.kind === "split" && (
                <label className="mt-1 flex w-fit items-center gap-1.5 text-xs font-semibold text-stone-700">
                  <input type="checkbox" checked={!!hapo[x.id]} onChange={(e) => setHapo((s) => ({ ...s, [x.id]: e.target.checked }))} className="h-4 w-4 accent-emerald-700" /> 합포 제외 했어요
                </label>
              )}
              {open === x.id && <p className="mt-1.5 whitespace-pre-wrap rounded-lg bg-stone-50 px-3 py-2 text-sm leading-relaxed text-stone-700">{d.text}</p>}
            </li>
          ))}
        </ul>
      </div>
      <footer className="shrink-0 border-t border-stone-200 px-4 py-3">
        {(block || err) && (
          <p role="alert" className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-rose-800">
            <AlertTriangle size={14} className="shrink-0" /> {err || block}
          </p>
        )}
        {go.length > 0 && (
          <div className="mb-2.5">
            <SmsCost count={go.length} bal={bal} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-stone-600">
            <b className="text-sm text-stone-900 tabular-nums">{go.length}명에게 카페24 문자</b>
            {list.length > go.length && ` · 합포 제외 전 ${list.length - go.length}건은 이번에 안 나가요`}
            <br />
            보내기 직전에 주문을 다시 읽어 출고·취소됐거나 오늘 이미 보낸 주문은 빼요.
          </span>
          <button type="button" onClick={send} disabled={busy || !!block || !go.length} className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:bg-stone-300 sm:w-auto">
            {busy ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />} {busy ? "맡기는 중" : `${go.length}명에게 보내기`}
          </button>
        </div>
      </footer>
    </Sheet>
  );
}


/** 주문 한 줄의 초안 상태 — 체크 칸 옆 글 */
export function DraftLine({ x, d, plan }) {
  if (!d) return null;
  if (d.skip === "ship") return <Chip className="bg-emerald-50 text-emerald-800">안내 필요 없음 · {plan?.isToday === false ? "다음 출고일에 나감" : "오늘 나감"}</Chip>;
  if (d.skip === "npay") return <Chip className="bg-green-50 text-green-800 ring-1 ring-green-200 ring-inset">{x.np?.done ? "네이버 발송지연 처리함 · 문자는 안 만들어요" : "네이버 발송지연에서 처리"}</Chip>;
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className="font-semibold text-stone-700">초안 {kindLabel(d.kind)}</span>
      {d.vals.inDay && <span className="text-stone-500 tabular-nums">{d.vals.inDay} 입고</span>}
      {d.edited && <Chip className="bg-sky-50 text-sky-800">고친 글</Chip>}
      {d.block.map((b) => (
        <Chip key={b} className="bg-stone-100 text-stone-600">
          {b}
        </Chip>
      ))}
      {d.ask.map((a) => (
        <Chip key={a} className="bg-amber-100 text-amber-900">
          {a}
        </Chip>
      ))}
      {!d.block.length && !d.ask.length && (
        <span className="flex items-center gap-0.5 text-emerald-700">
          <Check size={11} /> 바로 보낼 수 있음
        </span>
      )}
    </span>
  );
}
