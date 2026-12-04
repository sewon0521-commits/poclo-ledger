import { useCallback, useEffect, useState } from "react";
import { AlertOctagon, Check, CheckCircle2, ExternalLink, Play, RefreshCw } from "lucide-react";
import { loadKey, changeKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { opsDown, doneRow, NO_DONE } from "../lib/ops";
import { JOBS_KEY, resumeJob } from "../lib/sinmaJobs";

/**
 * 멈추면 바로 보이게 (lib/ops.js 머리말 — 11/20 세원 "멈춰도 모름").
 * useOps = settings ops_alerts + cs_worker(살아 있음) 를 보고 지금 멈춘 것 목록. 알림 종(NotifyBell)과 CS 관리 맨 위(OpsBanner)가 같이 쓴다.
 * 폰 푸시는 포클로_방향성 창이 30분마다 ops_alerts 를 읽어 보낸다(여기선 안 함).
 */
function useOpsData(online) {
  const [ops, setOps] = useState(null);
  const [worker, setWorker] = useState(null);
  const [jobs, setJobs] = useState(null); // 12/4 신마 일감(sinma_jobs.items) — 멈춘 일감이 있을 때만 신마 줄(lib/ops opsDown)
  const [soBeat, setSoBeat] = useState(null); // 12/4 발주 일꾼 살아 있음·caps(so_run_worker) — 예전 코드면 'PocloReels 다시 켜야 해요' 줄
  const [now, setNow] = useState(() => Date.now());
  const loadOps = useCallback(() => loadKey("ops_alerts", online, { items: [] }).then((v) => setOps(v)).catch(() => {}), [online]);
  const loadW = useCallback(() => loadKey("cs_worker", online, {}).then((v) => setWorker(v)).catch(() => {}), [online]);
  const loadJobs = useCallback(() => loadKey(JOBS_KEY, online, { items: [] }).then((v) => setJobs(v?.items || [])).catch(() => {}), [online]);
  const loadSo = useCallback(() => loadKey("so_run_worker", online, {}).then((v) => setSoBeat(v)).catch(() => {}), [online]);
  useEffect(() => {
    loadOps();
    loadW();
    loadJobs();
    loadSo();
    const off1 = onSettingsChange((k) => (k === "ops_alerts" ? loadOps() : k === "cs_worker" ? loadW() : k === JOBS_KEY ? loadJobs() : null));
    const off2 = watchKeys(["ops_alerts"], loadOps, 30000);
    const off3 = watchKeys([JOBS_KEY], loadJobs, 30000);
    const t = setInterval(() => {
      setNow(Date.now());
      if (!document.hidden) {
        loadW();
        loadSo();
      }
    }, 60000);
    return () => {
      off1();
      off2();
      off3();
      clearInterval(t);
    };
  }, [loadOps, loadW, loadJobs, loadSo]);
  return { down: opsDown(ops, worker, now, jobs, soBeat), worker, loadOps, loadW, setJobs, setOps };
}

export function useOps(online) {
  return useOpsData(online).down;
}

/**
 * [새로고침] (11/30 세원: "CS관리에서 네이버 톡톡 멈춘거 열기 링크 달지말고 새로고침 달아줘. 로그인하고 누를 수 있게")
 * 세원이 어사이드에서 직접 로그인 → 이 단추 → cs_queue 에 ops_retry 일감 → 사무실 PC(cs_worker.ops_retry)가 바로 다시 읽음(읽기만, 로그인은 안 함).
 *   됨 = ops_alerts 에 '풀림' 줄 → 빨간 줄이 사라짐 · 안 됨 = cs_worker.retry[kind] 에 '아직 로그인 안 됨' → 빨간 줄은 그대로, 그 말만 잠깐.
 * PC 코드가 아직 예전 것(cs_worker.caps 에 ops_retry:<종류> 없음 — PocloReels 다시 켜기 전)이면 톡톡·네이버페이는 '지금 모으기'(collect)로 대신 맡긴다(되면 똑같이 풀림), 재고는 안내만.
 * 11/30 오후: 네이버페이센터(고객문의 읽기 → 되면 발송기한도) · 이지어드민 재고(현 재고조회 읽기 → 되면 ERP 재고·오늘출발)도 같은 단추.
 * 12/3: 카톡 채널도 '열기'(크롬으로 열려서 소용없음) 대신 이 단추 — cs_state.kakaoStop 지우기 + collect 일감(run 의 kakao 갈래).
 * 12/4: 신마에서 찾기도 '열기' 대신 [이어서] — 멈춘(blocked) sinma_jobs 일감을 다시 대기로(lib/sinmaJobs resumeJob, 소싱 관리의 [이어서]와 같음).
 *   PC 코드 그대로(20초마다 대기 일감을 집는다). 맡기면 멈춘 일감이 없어져 빨간 줄이 바로 사라지고, 또 막히면 PC 가 새 fail 을 써서 다시 뜬다.
 */
const WAIT_MS = 150000;
const FLASH_MS = 8000;

function useRetry(online, data) {
  const { down, worker, loadOps, loadW, setJobs } = data;
  const [st, setSt] = useState({}); // kind → {id, busy, since, msg, ok}
  const [okFlash, setOkFlash] = useState(null); // {name, msg}
  const busy = Object.values(st).some((x) => x.busy);

  // 기다리는 동안만 3초마다 작은 두 키를 다시 읽는다
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => {
      loadW();
      loadOps();
    }, 3000);
    return () => clearInterval(t);
  }, [busy, loadW, loadOps]);

  useEffect(() => {
    for (const [kind, s] of Object.entries(st)) {
      if (!s.busy) continue;
      const res = worker?.retry?.[kind];
      const gone = !down.some((a) => a.kind === kind);
      const finish = (patch) => setSt((v) => ({ ...v, [kind]: { ...v[kind], busy: false, ...patch } }));
      if (gone || (res && res.id === s.id && res.ok)) {
        finish({ ok: true, msg: "" });
        setOkFlash({ name: s.name, msg: res?.id === s.id ? res.msg : s.okMsg || "다시 읽혔어요" });
        loadOps();
      } else if (res && res.id === s.id) {
        finish({ ok: false, msg: /로그인/.test(res.msg || "") ? "아직 로그인 안 됨" : res.msg || "아직 안 됨", at: Date.now() });
      } else if (Date.now() - s.since > WAIT_MS) {
        finish({ ok: false, msg: "사무실 PC 답이 아직 없어요 — 잠시 뒤 다시 눌러 주세요", at: Date.now() });
      }
    }
  }, [st, worker, down, loadOps]);

  // 안 됨 · 됨 글은 잠깐만
  useEffect(() => {
    const ids = Object.entries(st).filter(([, s]) => !s.busy && s.msg);
    if (!ids.length) return;
    const t = setTimeout(() => setSt((v) => Object.fromEntries(Object.entries(v).map(([k, s]) => [k, s.busy ? s : { ...s, msg: "" }]))), FLASH_MS);
    return () => clearTimeout(t);
  }, [st]);
  useEffect(() => {
    if (!okFlash) return;
    const t = setTimeout(() => setOkFlash(null), FLASH_MS);
    return () => clearTimeout(t);
  }, [okFlash]);

  const run = async (a) => {
    const pcOn = worker?.at && Date.now() - new Date(worker.at).getTime() < 3 * 60000;
    if (!pcOn) {
      setSt((v) => ({ ...v, [a.kind]: { busy: false, msg: "사무실 PC가 꺼져 있어요 — PC를 켠 뒤 눌러 주세요", at: Date.now() } }));
      return;
    }
    const id = `ops_retry_${a.kind}_${Date.now().toString(36)}`;
    // 12/3 카톡 [새로고침] = 예전 [카톡 다시 켜기] + '지금 모으기'(PC 코드 그대로 됨, 다시 켤 필요 없음).
    // 카톡 멈춤은 카카오 제한·경고 때문일 수도 있어서, 예전처럼 화면을 봤는지 한 번 묻는다.
    if (a.kind === "kakao") {
      if (!window.confirm("어사이드에서 카카오비즈니스 화면을 확인했어요?\n카톡 읽기·보내기를 다시 켜고 바로 다시 읽어요.")) return;
      setSt((v) => ({ ...v, kakao: { id, name: a.name, busy: true, since: Date.now(), msg: "", okMsg: "다시 켰어요 — 지금 카톡 목록을 다시 읽어요(또 안 읽히면 이 줄이 다시 떠요)" } }));
      try {
        await changeKey("cs_state", online, (v) => ({ ...(v || {}), kakaoStop: null, kakaoResumedAt: new Date().toISOString() }), {});
        await changeKey("cs_queue", online, (v) => ({ ...v, items: [...(v.items || []).filter((j) => j.kind !== "collect"), { id: "collect", kind: "collect", at: new Date().toISOString() }] }), { items: [] });
      } catch (e) {
        setSt((v) => ({ ...v, kakao: { busy: false, msg: "다시 켜지 못했어요 — " + (e?.message || "다시 눌러 주세요"), at: Date.now() } }));
      }
      return;
    }
    // 12/4 신마 [이어서] — 보안 확인(Cloudflare)·로그인은 사람만 하므로 했는지 한 번 묻는다
    if (a.kind === "sinma") {
      if (!window.confirm("어사이드에서 신마에 들어가 로그인·보안 확인을 했어요?\n멈춘 사진부터 사무실 PC가 다시 찾아요.")) return;
      setSt((v) => ({ ...v, sinma: { id, name: a.name, busy: true, since: Date.now(), msg: "", okMsg: "이어서 찾기를 맡겼어요 — 멈춘 사진부터 다시 찾아요(또 막히면 이 줄이 다시 떠요)" } }));
      try {
        const next = await changeKey(
          JOBS_KEY,
          online,
          (v) => (v?.items || []).filter((j) => j.status === "blocked").reduce((acc, j) => resumeJob(j.id)(acc), v || { items: [] }),
          { items: [] },
        );
        setJobs(next?.items || []);
      } catch (e) {
        setSt((v) => ({ ...v, sinma: { busy: false, msg: "맡기지 못했어요 — " + (e?.message || "다시 눌러 주세요"), at: Date.now() } }));
      }
      return;
    }
    const caps = worker?.caps || [];
    const knows = caps.includes(`ops_retry:${a.kind}`) || (a.kind === "talk" && caps.includes("ops_retry"));
    // 예전 PC 코드: 톡톡·네이버페이 문의는 '지금 모으기'가 같이 읽어서 그걸로 대신, 재고는 대신할 게 없어서 안내만
    if (!knows && a.kind === "stock") {
      setSt((v) => ({ ...v, [a.kind]: { busy: false, msg: "사무실 PC 프로그램(PocloReels)을 다시 켜야 이 단추가 돼요", at: Date.now() } }));
      return;
    }
    const job = knows ? { id, kind: "ops_retry", target: a.kind } : { id: "collect", kind: "collect" };
    setSt((v) => ({ ...v, [a.kind]: { id, name: a.name, busy: true, since: Date.now(), msg: "" } }));
    try {
      await changeKey(
        "cs_queue",
        online,
        (v) => ({ ...v, items: [...(v.items || []).filter((j) => !(j.kind === job.kind && (j.target || "") === (job.target || ""))), { ...job, at: new Date().toISOString() }] }),
        { items: [] },
      );
    } catch (e) {
      setSt((v) => ({ ...v, [a.kind]: { busy: false, msg: "맡기지 못했어요 — " + (e?.message || "다시 눌러 주세요"), at: Date.now() } }));
    }
  };
  return { st, okFlash, run };
}

/**
 * [이건 끝났어요] (12/4 세원 "이건 왜 계속 뜨냐.." — 12/3 2차는 세원이 SO+ 에서 직접 저장해 끝났는데 멈춤 줄이 남았다)
 * ops_alerts 에 그 종류 '풀림' 한 줄 → 빨간 줄이 내려간다. 다시 멈추면 사무실 PC 가 새 멈춤 줄을 써서 또 뜬다.
 */
function DoneButton({ a, online, onDone }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!window.confirm(`'${a.line}'\n\n이건 끝난 걸로 빨간 줄을 내릴까요? (다시 멈추면 또 떠요)`)) return;
    setBusy(true);
    try {
      const next = await changeKey("ops_alerts", online, (v) => ({ ...(v || {}), at: new Date().toISOString(), items: [...((v || {}).items || []).slice(-59), doneRow(a)] }), { items: [] });
      onDone(next);
    } catch (e) {
      window.alert("내리지 못했어요 — " + (e?.message || "다시 눌러 주세요"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={go} disabled={busy} title="이미 끝난 멈춤이면 눌러서 내려요 — 다시 멈추면 또 떠요" className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-xs font-semibold text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50 disabled:opacity-60">
      <Check size={11} /> 이건 끝났어요
    </button>
  );
}

function RetryButton({ a, s, onRun }) {
  const resume = a.kind === "sinma";
  const Icon = resume && !s?.busy ? Play : RefreshCw;
  return (
    <>
      <button
        type="button"
        onClick={() => onRun(a)}
        disabled={s?.busy}
        title={resume ? "어사이드에서 신마 로그인·보안 확인을 한 뒤 누르면 사무실 PC가 멈춘 사진부터 다시 찾아요" : "어사이드에서 로그인한 뒤 누르면 사무실 PC가 바로 다시 읽어요(로그인은 직접)"}
        className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-70"
      >
        <Icon size={11} className={s?.busy ? "animate-spin" : ""} /> {s?.busy ? (resume ? "맡기는 중…" : "다시 읽는 중…") : a.retryLabel || "새로고침"}
      </button>
      {!s?.busy && s?.msg && <span className="text-xs font-semibold text-rose-700">{s.msg}</span>}
    </>
  );
}

/** CS 관리 맨 위 빨간 줄 — 멈춘 게 없으면 안 그림(방금 새로고침으로 풀렸으면 초록 한 줄만 잠깐) */
export function OpsBanner({ online }) {
  const data = useOpsData(online);
  const { st, okFlash, run } = useRetry(online, data);
  const { down, setOps } = data;
  if (!down.length)
    return okFlash ? (
      <p role="status" className="flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
        <CheckCircle2 size={15} className="shrink-0 text-emerald-600" /> <b>{okFlash.name}</b> {okFlash.msg}
      </p>
    ) : null;
  return (
    <div role="alert" className="space-y-1.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3">
      {down.map((a) => (
        <div key={a.kind} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-rose-900">
          <AlertOctagon size={15} className="shrink-0 text-rose-700" />
          <b>{a.line}</b>
          <span className="text-rose-800">· {a.fix}</span>
          {a.retry ? (
            <RetryButton a={a} s={st[a.kind]} onRun={run} />
          ) : (
            a.url && (
              <a href={a.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 rounded-lg bg-white px-2 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">
                <ExternalLink size={11} /> 열기
              </a>
            )
          )}
          {!NO_DONE.includes(a.kind) && <DoneButton a={a} online={online} onDone={(v) => setOps(v)} />}
          {a.msg && <span className="w-full pl-6 text-[11px] text-rose-700/80">{a.msg}</span>}
        </div>
      ))}
      {okFlash && (
        <p className="flex items-center gap-1.5 pt-0.5 text-xs text-emerald-800">
          <CheckCircle2 size={13} className="shrink-0 text-emerald-600" /> <b>{okFlash.name}</b> {okFlash.msg}
        </p>
      )}
    </div>
  );
}
