import { useCallback, useEffect, useState } from "react";
import { Play, Loader2, Check, X, TriangleAlert, Square, RotateCcw, Monitor, CircleDashed, ExternalLink, Minus } from "lucide-react";
import { loadKey, changeKey, watchKeys } from "../lib/shoot";

/**
 * SO+ 발주 변환 위·저장 옆 '발주' · 'SO+ 변환까지' 버튼 (12/2 세원 — 포클로_방향성 창 전달)
 *
 * 버튼은 요청만 남기고, 사무실 PC(릴스 분석기 PocloReels 안의 스레드 poclo-cafe24/ez_order_job.py · soplus_job.py)가 받아서 한다.
 *   settings so_run   {job:{id, status, steps, ask, answers, resume, result, error}}  — 이지오토 자동발주 → 이지어드민 발주·매칭·입고요청 → 엑셀 → '밤 자동 발주 파일' 칸
 *   settings so_plus  {job:{id, orderId, …}}                                        — 저장한 발주 글 → SO+ 엑셀 붙여넣기 → 변환 → 매장 매칭 → 다시 변환
 *   settings so_run_worker {at, host, ezauto, ezautoBtn, busy}                        — PC 살아 있음(1분마다)
 * 애매한 매칭(이지어드민 상품·SO+ 매장)은 PC 가 손대지 않고 status 'ask' 로 후보를 올린다 → 여기서 고르면 answers + resume.
 * ⛔ SO+ '변환내용을 저장합니다'(사입신청 — 삼촌에게 감)는 넣지 않는다(세원이 SO+ 화면에서 직접).
 */
const RUN = "so_run";
const PLUS = "so_plus";
const BEAT = "so_run_worker";
const ACTIVE = ["queued", "running", "ask"];
const now = () => new Date().toISOString();
const newJobId = () => "j" + Date.now().toString(36);
const fmtTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(+d) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const won = (n) => (Number(n) || 0).toLocaleString("ko-KR") + "원";

function useJob(key, online) {
  const [val, setVal] = useState(null);
  const [beat, setBeat] = useState(null);
  const load = useCallback(async () => {
    try {
      const [v, b] = await Promise.all([loadKey(key, online, {}), loadKey(BEAT, online, {})]);
      setVal(v || {});
      setBeat(b || {});
    } catch {
      /* 못 읽으면 다음에 */
    }
  }, [key, online]);
  useEffect(() => {
    Promise.resolve().then(load);
    const stop = watchKeys([key, BEAT], () => load(), 4000);
    const on = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", on);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", on);
    };
  }, [key, load]);
  const change = useCallback(
    async (fn) => {
      const next = await changeKey(key, online, (v) => fn(v || {}), {});
      setVal(next);
      return next;
    },
    [key, online],
  );
  return { job: val?.job || null, last: val?.last || null, beat, change, load };
}

/** PC 상태: 마지막 신호가 3분 안이면 켜짐 */
function pcState(beat) {
  const age = beat?.at ? (Date.now() - Date.parse(beat.at)) / 60000 : Infinity;
  if (!(age < 3)) return { ok: false, text: beat?.at ? `사무실 PC 신호 없음 — 마지막 ${fmtTime(beat.at)}` : "사무실 PC 신호 없음", why: "사무실 PC가 꺼져 있거나 릴스 분석기(PocloReels)가 안 돌아요" };
  if (!beat.ezauto) return { ok: true, ezauto: false, text: "사무실 PC 켜짐 · 이지오토 꺼짐", why: "사무실 PC에서 이지오토 프로그램을 켜 주세요" };
  return { ok: true, ezauto: true, text: beat.busy ? "사무실 PC 일하는 중" : "사무실 PC 켜짐 · 이지오토 켜짐" };
}

function PcChip({ beat }) {
  const p = pcState(beat);
  const tone = !p.ok ? "border-stone-200 bg-stone-50 text-stone-500" : p.ezauto === false ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800";
  return (
    <span className={"inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] " + tone}>
      <Monitor size={11} /> {p.text}
    </span>
  );
}

function Steps({ steps }) {
  if (!steps?.length) return null;
  return (
    <ol className="mt-2 grid gap-1 sm:grid-cols-2">
      {steps.map((s) => (
        <li key={s.key} className="flex items-start gap-1.5 text-xs">
          <span className="mt-0.5 shrink-0">
            {s.state === "ok" ? <Check size={13} className="text-emerald-600" /> : s.state === "run" ? <Loader2 size={13} className="animate-spin text-indigo-600" /> : s.state === "err" ? <X size={13} className="text-rose-600" /> : s.state === "skip" ? <Minus size={13} className="text-stone-400" /> : <CircleDashed size={13} className="text-stone-300" />}
          </span>
          <span className={s.state === "wait" || s.state === "skip" ? "text-stone-400" : "text-stone-700"}>
            <span className="font-semibold">{s.label}</span>
            {s.note ? <span className="text-stone-500"> — {s.note}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** 애매한 것 고르기 — items: [{id, title, sub, why, cands:[{id, label, sub}]}] */
function AskBox({ title, items, onSend, skipLabel }) {
  const [pick, setPick] = useState({});
  const [busy, setBusy] = useState(false);
  const done = items.every((x) => pick[x.id]);
  return (
    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
      <div className="flex items-center gap-1 text-xs font-semibold text-amber-900">
        <TriangleAlert size={13} /> {title}
      </div>
      <div className="mt-1.5 space-y-2">
        {items.map((x) => (
          <div key={x.id} className="rounded-lg border border-amber-100 bg-white p-2">
            <div className="text-sm font-semibold text-stone-900">{x.title}</div>
            {x.sub && <div className="text-xs text-stone-500">{x.sub}</div>}
            {x.why && <div className="text-xs text-amber-800">{x.why}</div>}
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {x.cands.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setPick((p) => ({ ...p, [x.id]: c.id }))}
                  className={"rounded-lg border px-2 py-1 text-left text-xs " + (pick[x.id] === c.id ? "border-indigo-500 bg-indigo-50 text-indigo-900" : "border-stone-200 text-stone-700 hover:border-indigo-300")}
                >
                  <span className="font-semibold">{c.label}</span>
                  {c.sub && <span className="block text-[11px] text-stone-500">{c.sub}</span>}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPick((p) => ({ ...p, [x.id]: "__skip" }))}
                className={"rounded-lg border px-2 py-1 text-xs " + (pick[x.id] === "__skip" ? "border-stone-500 bg-stone-100 text-stone-800" : "border-dashed border-stone-300 text-stone-500 hover:border-stone-400")}
              >
                {skipLabel}
              </button>
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={!done || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onSend(pick);
          } finally {
            setBusy(false);
          }
        }}
        className="mt-2 flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white disabled:bg-stone-300"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} 고른 대로 이어서 하기{!done && ` (${items.length - Object.keys(pick).length}개 남음)`}
      </button>
    </div>
  );
}

function JobTail({ job, onStop, onResume, onRestart, err }) {
  if (!job) return null;
  const active = ACTIVE.includes(job.status);
  return (
    <>
      {(job.status === "error" || job.status === "stopped") && (
        <div className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">
          <span className="font-semibold">{job.status === "stopped" ? "멈췄어요" : "멈췄어요 — "}</span>
          {job.error}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button type="button" onClick={onResume} className="flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 font-semibold text-rose-800 hover:border-rose-400">
              <RotateCcw size={12} /> 이어서 하기(끝난 단계는 건너뜀)
            </button>
            {onRestart && (
              <button type="button" onClick={onRestart} className="rounded-lg px-2 py-1 text-rose-700 underline decoration-dotted">
                처음부터 새로
              </button>
            )}
          </div>
        </div>
      )}
      {active && (
        <button type="button" onClick={onStop} className="mt-2 flex items-center gap-1 text-xs text-stone-500 hover:text-rose-700">
          <Square size={11} /> 멈추기(지금 단계가 끝나면 멈춰요)
        </button>
      )}
      {err && <div className="mt-1 text-xs text-rose-700">{err}</div>}
    </>
  );
}

const startJob = (extra) => (v) => {
  if (ACTIVE.includes(v.job?.status)) throw new Error("이미 돌고 있어요 — 끝나거나 멈춘 뒤에 다시 눌러 주세요.");
  return { ...v, last: v.job ? { id: v.job.id, status: v.job.status, finishedAt: v.job.finishedAt, result: v.job.result, error: v.job.error } : v.last, job: { id: newJobId(), status: "queued", createdAt: now(), ...extra } };
};
const patchJob = (id, fn) => (v) => (v.job?.id === id ? { ...v, job: { ...fn(v.job), at: now() } } : v);

/** SO+ 발주 변환 맨 위 — 이지오토 자동발주부터 '밤 자동 발주 파일' 칸까지 */
export function SoRunBar({ online }) {
  const { job, beat, change } = useJob(RUN, online);
  const [err, setErr] = useState("");
  const pc = pcState(beat);
  const active = ACTIVE.includes(job?.status);
  const run = async () => {
    setErr("");
    if (!window.confirm("사무실 PC가 이지오토 '자동발주'부터 눌러요.\n이지어드민 매칭(확실한 것만) → 입고요청 전표 저장 → 엑셀을 이 화면 '밤 자동 발주 파일' 칸까지 넣어요.\n시작할까요?")) return;
    try {
      await change(startJob({ by: "ERP" }));
    } catch (e) {
      setErr(e.message);
    }
  };
  const act = (fn) => async () => {
    setErr("");
    try {
      await change(patchJob(job.id, fn));
    } catch (e) {
      setErr(e.message);
    }
  };
  const r = job?.result || {};
  return (
    <div className="mb-3 rounded-2xl border border-indigo-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-stone-900">발주 — 이지오토부터 이 칸까지</div>
          <div className="mt-0.5">
            <PcChip beat={beat} />
          </div>
        </div>
        <button
          type="button"
          disabled={active || !pc.ok || pc.ezauto === false}
          onClick={run}
          title={!pc.ok || pc.ezauto === false ? pc.why : ""}
          className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:bg-stone-300"
        >
          {active ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} {active ? "발주 도는 중" : "발주 시작"}
        </button>
      </div>
      {!active && (!pc.ok || pc.ezauto === false) && <div className="mt-1.5 text-xs text-amber-800">{pc.why}</div>}
      {job && (
        <div className="mt-1 text-[11px] text-stone-400">
          {job.by && job.by !== "ERP" ? `${job.by} · ` : ""}
          {fmtTime(job.createdAt)} {job.by && job.by !== "ERP" ? "시작" : "누름"}
          {job.finishedAt ? ` · ${fmtTime(job.finishedAt)} ${job.status === "done" ? "끝" : "멈춤"}` : ""}
        </div>
      )}
      <Steps steps={job?.steps} />
      {job?.status === "ask" && (
        <AskBox
          title={`매칭이 애매한 주문 ${job.ask?.length || 0}건 — 이지어드민 상품을 골라 주세요`}
          skipLabel="이번엔 두기(매칭 안 함)"
          items={(job.ask || []).map((a) => ({
            id: a.seq,
            title: `${a.name}`,
            sub: `${a.options} · ${a.qty || 1}장 · 상품코드 ${a.code} · 주문 ${a.seq}`,
            why: a.why,
            cands: (a.cands || []).map((c) => ({ id: c.pid, label: `${c.options || ""} ${c.name}`.trim(), sub: `${c.pid}${c.link ? ` · 연동코드 ${c.link}` : " · 연동코드 없음"}${c.stock !== "" && c.stock != null ? ` · 재고 ${c.stock}` : ""}` })),
          }))}
          onSend={(pick) =>
            change(
              patchJob(job.id, (j) => ({
                ...j,
                answers: { ...(j.answers || {}), ...Object.fromEntries(Object.entries(pick).map(([seq, pid]) => [seq, pid === "__skip" ? { skip: true } : { pid }])) },
                resume: true,
              })),
            )
          }
        />
      )}
      {job?.status === "done" && job.upto === "pack" && (
        // 12/3 세원 "전표요청 전까지만 해줘. 그래도 주문은 들어가야되니까" — 13시 예약은 합포·출력까지만
        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
          <span className="font-semibold">주문 넣기 끝</span> · 이지오토 새 주문 {r.orders ?? 0}건 · 매칭 {r.matched ?? 0}건
          {r.answered ? `(세원이 고름 ${r.answered})` : ""}
          {r.kept ? ` · 남겨 둠 ${r.kept}건` : ""} — 입고요청 전표·엑셀은 밤에 [발주 시작]을 누르면 만들어요
        </div>
      )}
      {job?.status === "done" && job.upto !== "pack" && (
        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
          <span className="font-semibold">{String(r.title || "").split("_포클로")[0]}</span> · {r.products}줄 · {r.qty}장 · 새 주문 {r.orders ?? "?"}건 · 매칭 {r.matched ?? 0}건
          {r.answered ? `(세원이 고름 ${r.answered})` : ""}
          {r.kept ? ` · 남겨 둠 ${r.kept}건` : ""} — 아래 '밤 자동 발주 파일'에서 불러오기
          {job.chain && (
            <div className="mt-0.5 text-emerald-800">
              {job.plusQueued ? "저장 확인 → 'SO+ 변환까지'로 넘겼어요(아래 저장 단추 옆에서 진행)." : "불러와서 미송·입금 고르고 저장하면 'SO+ 변환까지'가 저절로 돌아요."}
            </div>
          )}
        </div>
      )}
      <JobTail
        job={job}
        err={err}
        onStop={act((j) => ({ ...j, status: "stopped" }))}
        onResume={act((j) => ({ ...j, status: "queued", error: null, finishedAt: null }))}
        onRestart={run}
      />
    </div>
  );
}

/** 저장 옆 — 저장한 발주를 SO+ 엑셀 붙여넣기 → 변환 → 매장 매칭 → 다시 변환까지 (저장 단추는 안 누름) */
export function SoPlusBar({ online, savedId, title, isSaved }) {
  const { job, beat, change } = useJob(PLUS, online);
  const [err, setErr] = useState("");
  const pc = pcState(beat);
  const active = ACTIVE.includes(job?.status);
  const mine = job && job.orderId === savedId;
  const go = async () => {
    setErr("");
    try {
      await change(startJob({ orderId: savedId, title: title || "" }));
    } catch (e) {
      setErr(e.message);
    }
  };
  const act = (fn) => async () => {
    setErr("");
    try {
      await change(patchJob(job.id, fn));
    } catch (e) {
      setErr(e.message);
    }
  };
  const r = job?.result || {};
  return (
    <div className="mt-3 rounded-xl border border-stone-200 bg-stone-50/60 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-stone-800">SO+ 변환까지 (사무실 PC)</div>
          <div className="text-[11px] text-stone-500">저장한 발주를 SO+ 엑셀 붙여넣기 → 변환 → 매장 매칭(확실한 것만) → 다시 변환. '변환내용을 저장합니다'는 SO+ 화면에서 직접 눌러요.</div>
        </div>
        <button
          type="button"
          disabled={!isSaved || !savedId || active || !pc.ok}
          onClick={go}
          title={!isSaved ? "먼저 저장해 주세요" : !pc.ok ? pc.why : ""}
          className="flex shrink-0 items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800 hover:border-indigo-500 disabled:border-stone-200 disabled:text-stone-400"
        >
          {active ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} {active ? "SO+ 변환 중" : "SO+ 변환까지"}
        </button>
      </div>
      {!isSaved && <div className="mt-1 text-[11px] text-amber-700">지금 발주를 먼저 저장해야 눌려요(저장한 글 그대로 넣어요).</div>}
      {isSaved && !pc.ok && <div className="mt-1 text-[11px] text-amber-700">{pc.why}</div>}
      {job && (
        <>
          <div className="mt-1 text-[11px] text-stone-400">
            {job.title ? String(job.title).split("_포클로")[0] + " · " : ""}
            {job.by ? `${job.by} · ` : ""}
            {fmtTime(job.createdAt)} 시작{!mine ? " (지금 발주와 다른 발주)" : ""}
          </div>
          <Steps steps={job.steps} />
          {job.status === "ask" && (
            <AskBox
              title={`SO+ 에서 매칭이 애매한 매장 ${job.ask?.length || 0}곳 — 맞는 매장을 골라 주세요`}
              skipLabel="SO+ 에서 직접 할게요"
              items={(job.ask || []).map((a) => ({
                id: a.name,
                title: a.name,
                sub: [(a.items || []).join(" · "), (a.erp || []).map((e) => `ERP: ${e.name} ${e.addr || ""} ${e.phone || ""}`).join(" / ")].filter(Boolean).join(" — "),
                why: a.why,
                cands: (a.cands || []).map((c) => ({ id: c.s_idx, label: `${c.name} · ${c.addr}`, sub: (c.phones || []).join(" · ") })),
              }))}
              onSend={(pick) =>
                change(
                  patchJob(job.id, (j) => ({
                    ...j,
                    answers: { ...(j.answers || {}), ...Object.fromEntries(Object.entries(pick).map(([nm, sid]) => [nm, sid === "__skip" ? { skip: true } : { s_idx: sid }])) },
                    resume: true,
                  })),
                )
              }
            />
          )}
          {job.status === "done" && (
            <div className={"mt-2 rounded-lg px-2.5 py-1.5 text-xs " + (r.converted ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900")}>
              {r.converted ? (
                <>
                  SO+ 변환완료 — 매장 {r.stores}곳 · {r.lines}줄 · 대납비 {won(r.total)}
                  {r.erpTotal != null && r.total !== r.erpTotal ? ` (ERP ${won(r.erpTotal)}과 달라요 — SO+ 표를 확인해 주세요)` : " (ERP 합계와 같아요)"}
                  {r.matched?.length ? ` · 매장 매칭 ${r.matched.length}곳` : ""}
                  {r.left?.length ? ` · 직접 할 매장 ${r.left.join(", ")}` : ""}
                </>
              ) : (
                <>아직 매칭 안 된 매장이 있어요 — {(r.stillUnmatched || []).join(", ")}. SO+ 에서 직접 매칭한 뒤 변환해 주세요.</>
              )}
              {r.todayBefore ? <div className="mt-1 font-semibold text-rose-700">⚠ SO+ 오늘 신청건이 이미 {r.todayBefore}건({won(r.todayCost)}) 있어요 — 같은 발주를 또 저장하면 중복이에요.</div> : null}
              <a href="https://qop.sosolution.net/excel/excel" target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 font-semibold underline decoration-dotted">
                <ExternalLink size={11} /> SO+ 엑셀 사입 관리 열기 — 표 확인하고 '변환내용을 저장합니다'는 직접
              </a>
            </div>
          )}
          <JobTail job={job} err={err} onStop={act((j) => ({ ...j, status: "stopped" }))} onResume={act((j) => ({ ...j, status: "queued", error: null, finishedAt: null }))} />
        </>
      )}
      {!job && err && <div className="mt-1 text-xs text-rose-700">{err}</div>}
    </div>
  );
}
