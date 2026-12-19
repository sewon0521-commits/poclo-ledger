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
 * 12/3 밤 [사입신청 저장](세원 "맨 마지막에 저장까지 눌러야지 잘 들어가져" — 방향성 전달): 변환이 끝나면 결과 칸에 매장·줄·장수·대납비를 보여 주고,
 *   세원이 누르면 job.save {status:"queued", requestedAt, expect} → PC(soplus_job.save_work)가 신청건으로 중복 확인 → 다시 변환해 표 맞추기 →
 *   '변환내용을 저장합니다' 한 번 → 신청건 다시 읽어 확인. 일꾼이 혼자 저장하는 길은 없다(돈이 나가는 주문 — 매번 세원이 금액 보고).
 *   오늘 신청건에 같은 발주가 이미 있으면(손으로 저장한 것 포함, result.dup) 단추를 막고 '이미 저장됨'. 13시 낮발주(전표 전까지)와는 상관없음.
 */
const RUN = "so_run";
const PLUS = "so_plus";
const BEAT = "so_run_worker";
const ACTIVE = ["queued", "running", "ask"];
const SAVE_ACTIVE = ["queued", "running"];
const SO_INQ = "https://qop.sosolution.net/inquiry/lastest_table";
const now = () => new Date().toISOString();
const newJobId = () => "j" + Date.now().toString(36);
const fmtTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(+d) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const won = (n) => (Number(n) || 0).toLocaleString("ko-KR") + "원";
const hoursSince = (iso) => (Date.now() - Date.parse(iso || 0)) / 3600000;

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

/**
 * 애매한 것 고르기 — items: [{id, title, sub, why, cands:[{id, label, sub}], plan?:[{id, qty, label}], qtyNote?}]
 * 고른 값(pick[id]) = 후보 id(문자열) | "__skip" | {picks:[{id, qty}]}(multi — 한 주문에 여러 상품·장수)
 * 12/19 1+1 매칭: plan(PC 예측)이 있으면 [예측대로] 한 번, 아니면 '여러 상품·장수로 고르기'에서 후보를 눌러 줄을 쌓고 장수 −/+.
 */
function AskBox({ title, items, onSend, skipLabel, multi }) {
  const [pick, setPick] = useState({});
  const [open, setOpen] = useState({}); // 여러 상품 고르기를 펼친 항목
  const [busy, setBusy] = useState(false);
  const isPicks = (v) => !!v && typeof v === "object";
  const ok = (v) => (isPicks(v) ? v.picks.length > 0 : !!v);
  const left = items.filter((x) => !ok(pick[x.id])).length;
  const done = left === 0;
  const sameAs = (v, plan) => isPicks(v) && v.picks.length === plan.length && plan.every((p, i) => v.picks[i].id === p.id && v.picks[i].qty === p.qty);
  const setPicks = (id, fn) =>
    setPick((p) => {
      const cur = isPicks(p[id]) ? p[id].picks : typeof p[id] === "string" && p[id] !== "__skip" ? [{ id: p[id], qty: 1 }] : [];
      return { ...p, [id]: { picks: fn(cur).filter((q) => q.qty > 0) } };
    });
  const labelOf = (x, id) => x.cands.find((c) => c.id === id)?.label || (x.plan || []).find((p) => p.id === id)?.label || id;
  const toggleMulti = (x) => {
    const on = !open[x.id];
    setOpen((o) => ({ ...o, [x.id]: on }));
    if (on) setPicks(x.id, (cur) => cur);
    else setPick((p) => (isPicks(p[x.id]) ? { ...p, [x.id]: p[x.id].picks.length === 1 && p[x.id].picks[0].qty === 1 ? p[x.id].picks[0].id : undefined } : p));
  };
  return (
    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
      <div className="flex items-center gap-1 text-xs font-semibold text-amber-900">
        <TriangleAlert size={13} /> {title}
      </div>
      <div className="mt-1.5 space-y-2">
        {items.map((x) => {
          const v = pick[x.id];
          const many = multi && open[x.id];
          const picked = isPicks(v) ? v.picks : [];
          return (
            <div key={x.id} className="rounded-lg border border-amber-100 bg-white p-2">
              <div className="text-sm font-semibold text-stone-900">{x.title}</div>
              {x.sub && <div className="text-xs text-stone-500">{x.sub}</div>}
              {x.why && <div className="text-xs text-amber-800">{x.why}</div>}
              {multi && x.plan?.length > 0 && (
                <div className={"mt-1.5 flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 " + (sameAs(v, x.plan) ? "border-indigo-500 bg-indigo-50" : "border-indigo-100 bg-indigo-50/40")}>
                  <span className="text-xs text-indigo-900">
                    <span className="font-semibold">PC 예측</span> · {x.plan.map((p) => `${p.label} ${p.qty}장`).join(" + ")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPick((p) => ({ ...p, [x.id]: { picks: x.plan.map((q) => ({ id: q.id, qty: q.qty })) } }));
                      setOpen((o) => ({ ...o, [x.id]: false }));
                    }}
                    className={"flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold " + (sameAs(v, x.plan) ? "bg-indigo-600 text-white" : "border border-indigo-300 bg-white text-indigo-800 hover:border-indigo-500")}
                  >
                    {sameAs(v, x.plan) && <Check size={12} />} 예측대로
                  </button>
                </div>
              )}
              {multi && isPicks(v) && !many && !sameAs(v, x.plan || []) && picked.length > 0 && (
                <div className="mt-1 text-xs text-indigo-900">고름 · {picked.map((p) => `${labelOf(x, p.id)} ${p.qty}장`).join(" + ")}</div>
              )}
              {many && (
                <div className="mt-1.5 rounded-lg border border-indigo-200 bg-indigo-50/40 p-1.5">
                  <div className="text-[11px] text-indigo-900">아래 후보를 누르면 줄이 늘어요(같은 후보를 또 누르면 +1장){x.qtyNote ? ` — ${x.qtyNote}` : ""}</div>
                  {picked.length === 0 && <div className="mt-1 text-xs text-stone-400">아직 고른 상품이 없어요</div>}
                  {picked.map((p) => (
                    <div key={p.id} className="mt-1 flex items-center gap-1.5 rounded-md bg-white px-1.5 py-1 text-xs">
                      <span className="min-w-0 flex-1 truncate font-semibold text-stone-800">{labelOf(x, p.id)}</span>
                      <span className="shrink-0 text-[11px] text-stone-400">{p.id}</span>
                      <button type="button" aria-label="한 장 빼기" onClick={() => setPicks(x.id, (cur) => cur.map((q) => (q.id === p.id ? { ...q, qty: Math.max(1, q.qty - 1) } : q)))} className="rounded border border-stone-200 p-0.5 text-stone-600 hover:border-indigo-400">
                        <Minus size={11} />
                      </button>
                      <span className="w-9 text-center font-semibold tabular-nums">{p.qty}장</span>
                      <button type="button" aria-label="한 장 더" onClick={() => setPicks(x.id, (cur) => cur.map((q) => (q.id === p.id ? { ...q, qty: q.qty + 1 } : q)))} className="rounded border border-stone-200 px-1 text-[11px] font-semibold leading-4 text-stone-600 hover:border-indigo-400">
                        +
                      </button>
                      <button type="button" aria-label="이 줄 빼기" onClick={() => setPicks(x.id, (cur) => cur.filter((q) => q.id !== p.id))} className="rounded p-0.5 text-stone-400 hover:text-rose-600">
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {x.cands.map((c) => {
                  const on = many ? picked.some((p) => p.id === c.id) : v === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => (many ? setPicks(x.id, (cur) => (cur.some((q) => q.id === c.id) ? cur.map((q) => (q.id === c.id ? { ...q, qty: q.qty + 1 } : q)) : [...cur, { id: c.id, qty: 1 }])) : setPick((p) => ({ ...p, [x.id]: c.id })))}
                      className={"rounded-lg border px-2 py-1 text-left text-xs " + (on ? "border-indigo-500 bg-indigo-50 text-indigo-900" : "border-stone-200 text-stone-700 hover:border-indigo-300")}
                    >
                      <span className="font-semibold">{c.label}</span>
                      {c.sub && <span className="block text-[11px] text-stone-500">{c.sub}</span>}
                    </button>
                  );
                })}
                {!many && (
                  <button
                    type="button"
                    onClick={() => setPick((p) => ({ ...p, [x.id]: "__skip" }))}
                    className={"rounded-lg border px-2 py-1 text-xs " + (v === "__skip" ? "border-stone-500 bg-stone-100 text-stone-800" : "border-dashed border-stone-300 text-stone-500 hover:border-stone-400")}
                  >
                    {skipLabel}
                  </button>
                )}
              </div>
              {multi && (
                <button type="button" onClick={() => toggleMulti(x)} className="mt-1.5 text-[11px] font-semibold text-indigo-700 underline decoration-dotted hover:text-indigo-900">
                  {many ? "여러 개 고르기 닫기" : "여러 상품·장수로 고르기"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        disabled={!done || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onSend(Object.fromEntries(items.map((x) => [x.id, pick[x.id]])));
          } finally {
            setBusy(false);
          }
        }}
        className="mt-2 flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white disabled:bg-stone-300"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} 고른 대로 이어서 하기{!done && ` (${left}개 남음)`}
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

/** 매칭 숫자 뒤 덧붙임 — 세원이 고름 · 1+1 규칙(12/19) · 세원이 이지어드민에서 직접(12/19) · 남겨 둠 */
function MatchExtra({ r }) {
  return (
    <>
      {r.answered ? `(세원이 고름 ${r.answered})` : ""}
      {r.oneplus ? ` · 1+1 규칙 ${r.oneplus}건` : ""}
      {r.manual ? ` · 이지어드민에서 직접 매칭 ${r.manual}건` : ""}
      {r.kept ? ` · 남겨 둠 ${r.kept}건` : ""}
    </>
  );
}

/** SO+ 발주 변환 맨 위 — 이지오토 자동발주부터 '밤 자동 발주 파일' 칸까지 */
export function SoRunBar({ online, onJob }) {
  const { job, beat, change } = useJob(RUN, online);
  const [err, setErr] = useState("");
  // 일이 한 단계 넘어갈 때마다 바깥에 알림 — '밤 자동 발주 파일' 칸이 so_inbox 를 다시 읽는다 (12/9 세원: "발주 시작 누르면 밤 자동 발주 파일 불러오기 바로 안 떠")
  //   PC 는 so_inbox 를 고친 시각(updated_at) 없이 써서 그 칸 혼자서는 바뀐 걸 모른다 → so_run(시각이 바뀜)이 바뀔 때 같이 읽는다
  const sig = job ? `${job.id}|${job.status}|${job.at || ""}|${(job.steps || []).length}` : "";
  useEffect(() => {
    if (sig) onJob?.(sig);
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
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
          // 다시 물을 때(세원 답이 실패 등) 이유가 바뀌면 고른 것을 비우고 새로 고르게
          key={(job.ask || []).map((a) => `${a.seq}:${a.why || ""}`).join("|")}
          multi
          title={`매칭이 애매한 주문 ${job.ask?.length || 0}건 — 이지어드민 상품을 골라 주세요`}
          skipLabel="이번엔 두기(매칭 안 함)"
          items={(job.ask || []).map((a) => {
            const oq = Number(a.qty) || 1;
            return {
              id: a.seq,
              title: `${a.name}`,
              sub: `${a.options} · ${oq}장 · 상품코드 ${a.code} · 주문 ${a.seq}`,
              why: a.why,
              plan: (a.plan || []).map((p) => ({ id: String(p.pid), qty: Number(p.qty) || 1, label: `${p.options || ""} ${p.name || ""}`.trim() || String(p.pid) })),
              qtyNote: oq > 1 ? `장수는 주문 1개당이에요 — 이 주문은 ${oq}개라 이지어드민 배송수량은 ×${oq}` : "",
              cands: (a.cands || []).map((c) => ({ id: c.pid, label: `${c.options || ""} ${c.name}`.trim(), sub: `${c.pid}${c.link ? ` · 연동코드 ${c.link}` : " · 연동코드 없음"}${c.stock !== "" && c.stock != null ? ` · 재고 ${c.stock}` : ""}` })),
            };
          })}
          onSend={(pick) => {
            // 여러 상품 = {picks:[{pid, qty, name, options}]} — 이름·옵션은 PC 가 끝난 글에 쓰려고 같이 보냄
            const info = {};
            for (const a of job.ask || []) for (const c of [...(a.cands || []), ...(a.plan || [])]) info[`${a.seq}|${c.pid}`] = c;
            const ans = (seq, v) => {
              if (v === "__skip") return { skip: true };
              if (v && typeof v === "object") return { picks: v.picks.map((p) => ({ pid: p.id, qty: p.qty, name: info[`${seq}|${p.id}`]?.name || "", options: info[`${seq}|${p.id}`]?.options || "" })) };
              return { pid: v };
            };
            return change(
              patchJob(job.id, (j) => ({
                ...j,
                answers: { ...(j.answers || {}), ...Object.fromEntries(Object.entries(pick).map(([seq, v]) => [seq, ans(seq, v)])) },
                resume: true,
              })),
            );
          }}
        />
      )}
      {job?.status === "done" && job.upto === "pack" && (
        // 12/3 세원 "전표요청 전까지만 해줘. 그래도 주문은 들어가야되니까" — 13시 예약은 합포·출력까지만
        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
          <span className="font-semibold">주문 넣기 끝</span> · 이지오토 새 주문 {r.orders ?? 0}건 · 매칭 {r.matched ?? 0}건
          <MatchExtra r={r} /> — 입고요청 전표·엑셀은 밤에 [발주 시작]을 누르면 만들어요
        </div>
      )}
      {job?.status === "done" && job.upto !== "pack" && r.none && (
        // 12/19 재고부족이 정말 0 = 입고요청할 게 없음(오류 아님)
        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
          <span className="font-semibold">발주 끝 — 재고부족 0이라 입고요청 전표·엑셀은 없어요</span> · 새 주문 {r.orders ?? 0}건 · 매칭 {r.matched ?? 0}건
          <MatchExtra r={r} />
        </div>
      )}
      {job?.status === "done" && job.upto !== "pack" && !r.none && (
        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">
          <span className="font-semibold">{String(r.title || "").split("_포클로")[0]}</span> · {r.products}줄 · {r.qty}장 · 새 주문 {r.orders ?? "?"}건 · 매칭 {r.matched ?? 0}건
          <MatchExtra r={r} /> — 아래 '밤 자동 발주 파일'에서 불러오기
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

/** 변환 결과 아래 [사입신청 저장] — 세원이 금액을 보고 한 번 누르면 PC 가 SO+ '변환내용을 저장합니다'를 한 번 누르고 신청건으로 확인 */
function PlusSave({ job, beat, pc, change, editedAfter }) {
  const r = job.result || {};
  const sv = job.save || {};
  const dup = r.dup || {};
  const [force, setForce] = useState(false);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const capOk = (beat?.caps || []).includes("plusSave2"); // 12/3 밤 console 오류 고친 코드(plusSave 만 있는 예전 일꾼은 누르기 앞에서 멈춤)
  const stale = !(hoursSince(job.finishedAt) < 12);
  const active = SAVE_ACTIVE.includes(sv.status);
  const savedNow = sv.status === "done" || sv.status === "dup";
  const savedBefore = !sv.status && (dup.state === "full" || dup.state === "saved");
  const unsure = sv.status === "check";
  const partial = sv.status === "partial" ? sv.result?.dup : !sv.status && dup.state === "partial" ? dup : null;
  const sameLines = partial?.lines || [];
  const diff = r.erpTotal != null && r.total !== r.erpTotal;
  const block = savedNow || savedBefore ? "이미 저장됐어요" : unsure ? "SO+ 신청건 화면에서 먼저 확인해 주세요" : active ? "" : !pc.ok ? pc.why : !capOk ? "사무실 PC 일꾼(PocloReels)이 예전 코드예요 — 다시 켜면 눌려요" : stale ? "변환한 지 12시간이 넘었어요 — [SO+ 변환까지]를 다시 눌러 주세요" : partial && !force ? "같은 줄이 있어도 저장할지 골라 주세요" : "";
  const press = async () => {
    setErr("");
    setBusy(true);
    try {
      await change(
        patchJob(job.id, (j) => {
          const cur = j.save || {};
          if (SAVE_ACTIVE.includes(cur.status)) throw new Error("이미 사무실 PC에 맡겼어요.");
          if (cur.status === "done" || cur.status === "dup" || cur.status === "check") throw new Error("이미 눌렀어요 — 화면을 새로고침해 보세요.");
          return { ...j, save: { status: "queued", requestedAt: now(), by: "ERP", force: !!partial && force, expect: { stores: r.stores, lines: r.lines, total: r.total } } };
        }),
      );
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    setErr("");
    try {
      await change(patchJob(job.id, (j) => (j.save?.clickAt || !SAVE_ACTIVE.includes(j.save?.status) ? j : { ...j, save: { ...j.save, status: "error", note: "취소했어요.", finishedAt: now() } })));
    } catch (e) {
      setErr(e.message);
    }
  };
  // 확인 필요(check)일 때 — PC 가 저장 단추는 안 누르고 신청건만 다시 읽는다(clickAt 이 있으면 PC 는 절대 다시 안 누름)
  const recheck = async () => {
    setErr("");
    try {
      await change(patchJob(job.id, (j) => (j.save?.status === "check" && j.save?.clickAt ? { ...j, save: { ...j.save, status: "queued", requestedAt: now(), recheck: true } } : j)));
    } catch (e) {
      setErr(e.message);
    }
  };
  const res = sv.result || {};
  return (
    <div className="mt-2 rounded-xl border border-indigo-200 bg-white p-2.5 text-stone-800">
      <div className="text-sm font-semibold text-stone-900">사입신청 저장</div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone-600">
        <span>
          매장 <b className="text-stone-900">{r.stores}곳</b>
        </span>
        <span>
          <b className="text-stone-900">{r.lines}줄</b>
        </span>
        {r.pieces != null && (
          <span>
            <b className="text-stone-900">{r.pieces}장</b>
          </span>
        )}
        <span>
          대납비 합계 <b className="text-base tabular-nums text-stone-900">{won(r.total)}</b>
        </span>
        <span className={diff ? "font-semibold text-amber-700" : "text-emerald-700"}>{diff ? `ERP ${won(r.erpTotal)}과 달라요 — SO+ 표 확인` : "ERP 합계와 같아요"}</span>
      </div>
      {r.left?.length ? <div className="mt-1 text-xs text-amber-800">직접 할 매장(PC가 매칭 안 한 곳): {r.left.join(", ")}</div> : null}
      {r.storeRows?.length ? (
        <div className="mt-1">
          <button type="button" onClick={() => setOpen((o) => !o)} className="text-[11px] text-indigo-700 underline decoration-dotted">
            {open ? "매장별 접기" : "매장별 보기"}
          </button>
          {open && (
            <ul className="mt-1 grid gap-x-4 gap-y-0.5 text-[11px] text-stone-600 sm:grid-cols-2">
              {r.storeRows.map((x, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="truncate">{x.store}</span>
                  <span className="shrink-0 tabular-nums">
                    {x.lines}줄 · {/\d/.test(x.pay) ? won(String(x.pay).replace(/\D/g, "")) : x.pay}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {savedBefore && (
        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900">
          이미 저장됨 — {dup.state === "saved" ? "이 발주는 [사입신청 저장]으로 저장했어요." : `오늘 SO+ 신청건에 이 발주 줄 ${dup.hit}개가 다 있어요(손으로 저장한 것 같아요).`}
        </div>
      )}
      {partial && !savedNow && (
        <div className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
          <div className="font-semibold">
            오늘 SO+ 신청건에 같은 줄이 {partial.hit}개 있어요 (이 발주 {partial.total}줄 중)
          </div>
          {sameLines.length ? <div className="mt-0.5 text-amber-800">{sameLines.join(" · ")}</div> : null}
          <label className="mt-1 flex items-center gap-1.5 font-semibold">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> 같은 줄이 있어도 저장할게요(새로 들어온 주문이에요)
          </label>
        </div>
      )}
      {editedAfter && !savedNow && !savedBefore && !unsure && !active && <div className="mt-1 text-[11px] text-amber-700">화면에서 고친 내용은 저장 전이라 안 들어가요 — 변환한 글 그대로 저장해요(고친 걸 넣으려면 저장 → [SO+ 변환까지]부터).</div>}
      {dup.state === "unknown" && !sv.status && <div className="mt-1 text-[11px] text-stone-500">변환 때 SO+ 신청건을 못 읽었어요 — 누르면 PC가 저장 전에 다시 확인해요.</div>}

      {!savedNow && !savedBefore && !unsure && !active && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!!block || busy}
            onClick={press}
            title={block}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:bg-stone-300"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} 사입신청 저장 · {won(r.total)}
          </button>
          <span className="text-[11px] text-stone-500">{block || "누르면 PC가 중복 확인 → 표 맞추기 → SO+ '변환내용을 저장합니다'를 한 번 눌러요."}</span>
        </div>
      )}
      {sv.status && (
        <>
          {(active || sv.steps?.length > 0) && <Steps steps={sv.steps} />}
          {sv.status === "queued" && <div className="mt-1 text-xs text-indigo-800">{sv.clickAt ? "사무실 PC가 신청건을 다시 읽어요(누르지 않음)." : "사무실 PC에 맡겼어요 — 곧 시작해요."}</div>}
          {active && !sv.clickAt && (
            <button type="button" onClick={cancel} className="mt-1 flex items-center gap-1 text-xs text-stone-500 hover:text-rose-700">
              <Square size={11} /> 취소(아직 안 눌렀을 때만)
            </button>
          )}
          {sv.status === "done" && (
            <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900">
              사입신청 저장됨 — 신청건 +{res.newOrders}건 · 대납비 {won(res.newCost)} · 줄 다 들어감 ({fmtTime(sv.finishedAt)})
            </div>
          )}
          {sv.status === "dup" && <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900">이미 저장됨 — {sv.note}</div>}
          {unsure && (
            <div className="mt-2 rounded-xl border-2 border-rose-400 bg-rose-50 px-3 py-2.5 text-rose-900">
              <div className="flex items-center gap-1.5 text-base font-bold">
                <TriangleAlert size={18} /> {sv.maybe ? "눌렸을 수도 있어요 — 손으로 다시 누르지 마세요" : "저장 확인이 안 됐어요 — 손으로 다시 누르지 마세요"}
              </div>
              <div className="mt-1 text-xs">{sv.note}</div>
              <div className="mt-1 text-xs font-semibold">
                SO+ 신청건 화면에서 오늘 {(r.storeRows || []).map((x) => x.store).slice(0, 4).join(" · ") || "이 발주"} 줄이 있는지 먼저 보고, 없을 때만 SO+에서 직접 저장해 주세요.
              </div>
              {sv.clickAt && (
                <button type="button" onClick={recheck} className="mt-1.5 flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 hover:border-rose-500">
                  <RotateCcw size={12} /> 신청건 다시 확인(누르지 않고 읽기만)
                </button>
              )}
            </div>
          )}
          {(sv.status === "error" || sv.status === "expired") && <div className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800">안 눌렀어요 — {sv.note} (다시 누를 수 있어요)</div>}
        </>
      )}
      {(savedNow || savedBefore || unsure) && (
        <a href={SO_INQ} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 underline decoration-dotted">
          <ExternalLink size={11} /> SO+ 신청건 화면 열기
        </a>
      )}
      {err && <div className="mt-1 text-xs text-rose-700">{err}</div>}
    </div>
  );
}

/** 저장 옆 — 저장한 발주를 SO+ 엑셀 붙여넣기 → 변환 → 매장 매칭 → 다시 변환 → (세원이 누르면) 사입신청 저장 */
export function SoPlusBar({ online, savedId, title, isSaved }) {
  const { job, beat, change } = useJob(PLUS, online);
  const [err, setErr] = useState("");
  const pc = pcState(beat);
  const active = ACTIVE.includes(job?.status) || SAVE_ACTIVE.includes(job?.save?.status);
  const mine = job && job.orderId === savedId;
  const go = async () => {
    setErr("");
    try {
      await change((v) => {
        if (SAVE_ACTIVE.includes(v.job?.save?.status)) throw new Error("사입신청 저장이 도는 중이에요 — 끝난 뒤에 다시 눌러 주세요.");
        return startJob({ orderId: savedId, title: title || "" })(v);
      });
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
          <div className="text-[11px] text-stone-500">저장한 발주를 SO+ 엑셀 붙여넣기 → 변환 → 매장 매칭(확실한 것만) → 다시 변환. 끝나면 금액을 보고 [사입신청 저장]을 누르면 SO+ 저장까지 해요.</div>
        </div>
        <button
          type="button"
          disabled={!isSaved || !savedId || active || !pc.ok}
          onClick={go}
          title={!isSaved ? "먼저 저장해 주세요" : !pc.ok ? pc.why : ""}
          className="flex shrink-0 items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800 hover:border-indigo-500 disabled:border-stone-200 disabled:text-stone-400"
        >
          {active ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} {SAVE_ACTIVE.includes(job?.save?.status) ? "사입신청 저장 중" : active ? "SO+ 변환 중" : "SO+ 변환까지"}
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
              {!r.dup && r.todayBefore ? <div className="mt-1 font-semibold text-rose-700">⚠ SO+ 오늘 신청건이 이미 {r.todayBefore}건({won(r.todayCost)}) 있어요 — 같은 발주를 또 저장하면 중복이에요.</div> : null}
              <a href="https://qop.sosolution.net/excel/excel" target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 font-semibold underline decoration-dotted">
                <ExternalLink size={11} /> SO+ 엑셀 사입 관리 열기(표 직접 보기)
              </a>
              {r.converted && r.textHash && <PlusSave job={job} beat={beat} pc={pc} change={change} editedAfter={mine && !isSaved} />}
              {r.converted && !r.textHash && <div className="mt-1 text-[11px] text-stone-500">[사입신청 저장]은 새로 변환한 것부터 나와요 — [SO+ 변환까지]를 한 번 더 눌러 주세요.</div>}
            </div>
          )}
          <JobTail job={job} err={err} onStop={act((j) => ({ ...j, status: "stopped" }))} onResume={act((j) => ({ ...j, status: "queued", error: null, finishedAt: null }))} />
        </>
      )}
      {!job && err && <div className="mt-1 text-xs text-rose-700">{err}</div>}
    </div>
  );
}
