/**
 * 코쿤 기다리는 주문 — 콤비 먼저 보내기 (12/23)
 *
 * 세원: "일단은 콘쿤이랑 묶인 주문중에서 영업일 기준 3일 지난 건들만 보내자."
 * 코쿤(역시 펌킨 팬츠)과 재고 없는 상품만 이지어드민에서 따로 빼(합포 제외) 콤비가 먼저 나가게 한다.
 * 대상 고르기 = late.splitFirstRows(날마다 다시 계산), 3일 지난 줄만 처음부터 체크.
 * 단추를 누른 줄만 cs_queue `split_batch` 로 맡기고, 사무실 PC(poclo-cafe24 split_batch.py)가 한 건씩 한다.
 * 진행은 settings `cs_split_batch`. ⛔ 저절로 나누는 길은 없다 — 늘 사람이 누른 줄만.
 */
import { useEffect, useMemo, useState } from "react";
import { PackageOpen, ChevronDown } from "lucide-react";
import { changeKey, loadKey } from "../lib/shoot";
import { pollEvery } from "../lib/poll";
import { newId } from "../lib/id";
import { orderAdminUrl, when } from "../lib/cs";
import { splitFirstRows, plainName, md, NOTICE_DAYS } from "../lib/late";

const SHIP_COST = 3022; // 한 번 더 보낼 때 드는 택배비·포장비 (넥스트팩 12월 청구 기준)
const MAX = 120; // split_batch.py MAX_ROWS 와 같게
const FOLD = 8;
const won = new Intl.NumberFormat("ko-KR");
const ST = {
  wait: ["대기", "bg-stone-100 text-stone-600"],
  running: ["하는 중", "bg-sky-100 text-sky-800"],
  done: ["나눔", "bg-emerald-100 text-emerald-800"],
  check: ["확인 필요", "bg-amber-100 text-amber-900"],
  error: ["멈춤", "bg-rose-100 text-rose-800"],
  skip: ["안 함", "bg-stone-100 text-stone-500"],
};

/** '멜란지그레이(네이비), 1+1 할인!=그레이' → '멜란지그레이(네이비) + 그레이' */
const optText = (o) =>
  String(o || "")
    .split(",")
    .map((s) => s.trim())
    .map((s) => (/^1\+1/.test(s) ? s.split("=").pop().trim() : s))
    .filter((s) => s && s !== "선택안함")
    .join(" + ");
const itemText = (it) => {
  const name = plainName(it.n).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const opt = optText(it.o);
  return `${name}${opt ? ` · ${opt}` : ""}${Number(it.q) > 1 ? ` ${it.q}개` : ""}`;
};

const Btn = ({ className = "", ...p }) => <button type="button" className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${className}`} {...p} />;

export default function SplitFirst({ online, live, inbound, stock, worker, today }) {
  const [run, setRun] = useState(null);
  const [asked, setAsked] = useState(null); // {id, at} — 맡겼는데 PC 가 아직 안 집은 것
  const [pick, setPick] = useState({}); // 손댄 줄만 {주문번호: true/false}
  const [all, setAll] = useState(false);
  const [early, setEarly] = useState(false);
  const [msg, setMsg] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const running = run?.status === "running";
  const waiting = !!asked && run?.jobId !== asked.id;
  const busy = running || waiting;

  // PC 가 적는 진행은 알림이 안 와서 직접 다시 읽는다 — 하는 중엔 5초, 아니면 1분
  useEffect(() => {
    let alive = true;
    const read = () => Promise.all([
      loadKey("cs_split_batch", online, {}).then((v) => alive && (setRun(v || {}), setNow(Date.now()))),
      loadKey("cs_queue", online, { items: [] })
        .then((v) => {
          const j = (v?.items || []).find((x) => x.kind === "split_batch");
          if (alive && j) setAsked((a) => (a?.id === j.id ? a : { id: j.id, at: Date.parse(j.at) || Date.now() }));
        }),
    ]);
    read().catch(() => {});
    const off = pollEvery(read, busy ? 5000 : 60000);
    return () => {
      alive = false;
      off();
    };
  }, [online, busy]);

  const rows = useMemo(() => (run ? splitFirstRows({ rows: live?.rows || [], inbound, stock, today, split: run.split || {} }) : []), [run, live, inbound, stock, today]);
  const on = (r) => pick[r.order] ?? r.due;
  const due = rows.filter((r) => r.due);
  const rest = rows.filter((r) => !r.due);
  const chosen = rows.filter(on);
  const can = (worker?.caps || []).includes("ezSplitBatch");
  const recent = run?.jobAt && (running || now - Date.parse(run.endAt || run.at || run.jobAt) < 24 * 3600000);

  if (!run || (!rows.length && !recent)) return null;

  const start = async () => {
    const list = chosen.slice(0, MAX);
    const ok = window.confirm(
      `${list.length}건을 나눠서 콤비부터 보낼까요?\n\n코쿤과 재고 없는 상품만 따로 빼고, 나머지가 먼저 나가요.\n택배비가 한 건에 ${won.format(SHIP_COST)}원씩 더 듭니다 (모두 ${won.format(SHIP_COST * list.length)}원).`,
    );
    if (!ok) return;
    const job = { id: newId("q"), kind: "split_batch", at: new Date().toISOString(), rows: list.map(({ order, pay, first, later }) => ({ order, pay, first, later })) };
    setMsg("");
    try {
      const next = await changeKey(
        "cs_queue",
        online,
        (v) => {
          const items = (v || {}).items || [];
          return items.some((x) => x.kind === "split_batch") ? { ...(v || {}), items } : { ...(v || {}), items: [...items, job] };
        },
        { items: [] },
      );
      const mine = (next?.items || [job]).find((x) => x.kind === "split_batch") || job;
      setAsked({ id: mine.id, at: Date.now() });
      if (mine.id !== job.id) setMsg("먼저 맡긴 것이 아직 있어서 새로 맡기지 않았어요.");
      setPick({});
    } catch (e) {
      setMsg(`맡기지 못했어요 — 인터넷을 확인하고 다시 눌러 주세요. (${e?.message || e})`);
    }
  };

  const stop = async () => {
    await changeKey("cs_split_batch", online, (v) => (v?.status === "running" ? { ...v, stop: true } : v || {}), {});
    setRun((r) => ({ ...r, stop: true }));
  };

  const line = (r) => (
    <li key={r.order} className="border-t border-stone-100 first:border-t-0">
      <label className="flex cursor-pointer items-start gap-3 px-4 py-2.5 hover:bg-stone-50">
        <input type="checkbox" checked={on(r)} disabled={busy} onChange={(e) => setPick((p) => ({ ...p, [r.order]: e.target.checked }))} className="mt-0.5 h-5 w-5 shrink-0 accent-rose-700" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
            <b className="text-stone-900">{r.name}</b>
            <span className="text-stone-500 tabular-nums">{md(r.payDay)} 결제 · 평일 {r.days}일째</span>
            {!r.combiOk && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">콤비 입고 전</span>}
            {r.together && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">코쿤도 재고 있음 · 안 나눠도 돼요</span>}
            <a href={orderAdminUrl(r.order)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="whitespace-nowrap font-mono text-xs text-stone-400 hover:text-rose-700 hover:underline">
              {r.order}
            </a>
          </span>
          <span className="mt-1 grid gap-0.5 text-sm sm:grid-cols-2 sm:gap-x-4">
            <span className="flex min-w-0 gap-2 text-stone-800">
              <b className="shrink-0 text-emerald-700">먼저</b>
              <span className="min-w-0">{r.first.map(itemText).join(", ")}</span>
            </span>
            <span className="flex min-w-0 gap-2 text-stone-500">
              <b className="shrink-0">나중</b>
              <span className="min-w-0">{r.later.map(itemText).join(", ")}</span>
            </span>
          </span>
        </span>
      </label>
    </li>
  );

  const runRows = run.rows || [];
  const finished = runRows.filter((r) => !["wait", "running"].includes(r.status)).length;
  const quiet = running && run.beat && now - Date.parse(run.beat) > 6 * 60000;
  // 끝난 뒤엔 사람이 볼 줄(확인 필요·멈춤·안 함)만 — 나눈 줄은 숫자로 충분하다
  const showRun = running ? runRows.filter((r) => r.status !== "wait") : runRows.filter((r) => r.status !== "done");

  return (
    <section className="mb-3 rounded-2xl border border-stone-200 bg-white" data-split-first>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <PackageOpen size={15} className="text-rose-700" />
            <span className="text-sm font-bold text-stone-900">코쿤 기다리는 주문 — 콤비 먼저 보내기</span>
            <span className="text-sm font-bold tabular-nums text-rose-800">{due.length}건</span>
          </div>
          <p className="mt-0.5 text-xs text-stone-500">결제하고 평일 {NOTICE_DAYS}일 지난 주문만 체크돼 있어요. 코쿤과 재고 없는 상품은 따로 빼고 나머지가 먼저 나가요.</p>
        </div>
        {rows.length > 0 && (
          <Btn onClick={start} disabled={busy || !can || !chosen.length} className="w-full bg-rose-700 text-white hover:bg-rose-800 sm:w-auto">
            {waiting ? "맡겼어요 · 곧 시작해요" : running ? "나누는 중" : `지금 ${Math.min(chosen.length, MAX)}건 나누기`}
          </Btn>
        )}
      </div>

      {!can && rows.length > 0 && <p className="mx-4 mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">사무실 PC 프로그램(PocloReels)을 한 번 껐다 켜야 단추가 켜져요.</p>}
      {chosen.length > MAX && <p className="mx-4 mb-3 text-sm text-amber-900">한 번에 {MAX}건까지 돼요. 나머지는 끝난 뒤 한 번 더 눌러 주세요.</p>}
      {msg && <p className="mx-4 mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{msg}</p>}
      {waiting && now - asked.at > 10 * 60000 && <p className="mx-4 mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">10분 넘게 시작하지 않았어요. 사무실 PC가 켜져 있는지 봐 주세요.</p>}

      {recent && !waiting && (
        <div className="mx-4 mb-3 rounded-xl bg-stone-50 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <b className="tabular-nums text-stone-900">{running ? `나누는 중 ${finished} / ${runRows.length}` : run.msg || "끝났어요"}</b>
            <span className="text-xs text-stone-500">{when(run.jobAt, now)} 맡김</span>
            {running && (
              <Btn onClick={stop} disabled={!!run.stop} className="ml-auto border border-stone-300 bg-white py-1.5 text-stone-700 hover:bg-stone-100">
                {run.stop ? "이 건까지만 하고 멈춰요" : "그만"}
              </Btn>
            )}
          </div>
          {quiet && <p className="mt-1 text-sm text-amber-900">6분 넘게 소식이 없어요. 사무실 PC가 켜져 있는지 봐 주세요.</p>}
          {showRun.length > 0 && (
            <ul className="mt-2 space-y-1">
              {showRun.slice(-12).map((r) => (
                <li key={r.order} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold ${(ST[r.status] || ST.wait)[1]}`}>{(ST[r.status] || ST.wait)[0]}</span>
                  <a href={orderAdminUrl(r.order)} target="_blank" rel="noreferrer" className="whitespace-nowrap font-mono text-xs text-stone-500 hover:text-rose-700 hover:underline">
                    {r.order}
                  </a>
                  <span className="min-w-0 text-stone-700">{r.msg || r.step || ""}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {due.length > 0 && <ul className="border-t border-stone-100">{(all ? due : due.slice(0, FOLD)).map(line)}</ul>}
      {due.length > FOLD && (
        <button type="button" onClick={() => setAll((v) => !v)} className="flex w-full items-center justify-center gap-1 border-t border-stone-100 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50">
          {all ? "접기" : `${due.length - FOLD}건 더 보기`}
          <ChevronDown size={14} className={all ? "rotate-180" : ""} />
        </button>
      )}
      {rest.length > 0 && (
        <>
          <button type="button" aria-expanded={early} onClick={() => setEarly((v) => !v)} className="flex w-full items-center gap-1 border-t border-stone-200 px-4 py-2.5 text-left text-sm text-stone-600 hover:bg-stone-50">
            <span>
              아직 {NOTICE_DAYS}일이 안 됐거나 안 나눠도 되는 주문 <b className="tabular-nums">{rest.length}건</b> · 체크 안 됨
            </span>
            <ChevronDown size={14} className={`ml-auto shrink-0 ${early ? "rotate-180" : ""}`} />
          </button>
          {early && <ul className="border-t border-stone-100">{rest.map(line)}</ul>}
        </>
      )}
    </section>
  );
}
