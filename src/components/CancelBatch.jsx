import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, CircleCheck, AlertTriangle } from "lucide-react";
import { changeKey, loadKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { orderAdminUrl, when } from "../lib/cs";
import { Sheet, SheetHead } from "./ShootBits";

/**
 * 12/19 세원 "우리 취소 버튼 만들수있나? 취소가 쌓이면 하나하나 눌러야되는데 너무 번거로워"
 *   · "자사몰 취소 신청에서 네이버페이도 한번에 가능해." · "네, 환불까지 PC가 (추천)"
 * CS 관리 맨 위 '취소 처리' 띠 → 펼치면 세 갈래 목록(사무실 PC 가 10분마다 읽음, settings cs_cancel_req):
 *   ① 네이버페이 손님 취소신청(카페24 취소신청) → PC 가 [취소접수]·사유·[확인] = 네이버가 결제 취소
 *   ② 취소됐는데 결제사 환불이 안 된 주문(PG F) → PC 가 주문상세 '신용카드/선불금 전체취소'
 *   ③ CS 문의로 취소해 달라는 자사몰 주문 → PC 가 카페24 주문 취소 → 결제사 환불까지(안 되면 ②처럼 전체취소)
 * 체크 → [선택 N건 취소·환불] → 확인 창(손님·주문·금액·합계) → cs_queue cancel_batch → poclo-cafe24 cancel_batch.py.
 * 진행·결과는 settings cs_cancel_batch. PC 가 누르기 직전마다 카페24를 다시 읽어 미리 본 것과 다르면 그 줄은 멈춘다.
 */
const GROUPS = [
  ["npay", "네이버페이 취소신청", "PC가 [취소접수]를 눌러 승인해요 — 손님 결제는 네이버가 바로 취소해요."],
  ["mall", "자사몰 취소신청", "손님이 자사몰에서 취소를 눌렀어요. [카페24에서 처리]를 누르면 그 주문의 취소 창이 바로 열려요."],
  ["pg", "취소됐는데 환불이 안 된 주문", "PC가 카페24 주문상세에서 '전체취소'를 눌러 손님에게 돈을 돌려줘요."],
  ["cs", "문의로 취소해 달라는 주문", "PC가 카페24 주문을 취소하고 결제 환불까지 확인해요. 손님 말을 보고 골라 주세요."],
];
const KIND = { npay: "npay_req", pg: "pg", cs: "cs" };
const METHOD_KO = { card: "신용카드", point: "선불금" };
const ST = {
  wait: ["대기", "bg-stone-100 text-stone-600"],
  running: ["하는 중", "bg-sky-100 text-sky-800"],
  sent: ["눌렀어요 · 확인 중", "bg-sky-100 text-sky-800"],
  done: ["끝", "bg-emerald-100 text-emerald-800"],
  check: ["확인 필요", "bg-amber-100 text-amber-900"],
  error: ["멈춤", "bg-rose-100 text-rose-800"],
  skip: ["안 함", "bg-stone-100 text-stone-500"],
};
const won = (n) => `${Number(n || 0).toLocaleString()}원`;
const cleanName = (n) => String(n || "").replace(/^\s*(\[[^\]]*\]\s*)+/, "").replace(/\s*\(\d+\s*colou?r\)\s*/gi, " ").replace(/\s*\([^)]*출고[^)]*\)\s*/g, " ").trim();
const itemsText = (items = []) => (items.length ? cleanName(items[0].name) + (items.length > 1 ? ` 외 ${items.length - 1}개` : "") : "");
const rowKey = (g, r) => `${g}:${r.orderNo}`;
// 12/22 세원 "취소 한 번에 문의로 취소해달라는 주문 내가 없앨 수 있게 해줘" — settings cs_cancel_hide {items:[{orderNo, askAt, said, at}]}
//   목록에서만 뺀다(주문·문의는 그대로). 그 손님이 뒤에 새로 말하면 다시 뜬다.
const isHidden = (r, items) => (items || []).some((h) => h.orderNo === r.orderNo && !(String(r.askAt || "") > String(h.askAt || "") && (r.said || "") !== (h.said || "")));

function OrderNo({ no }) {
  const url = orderAdminUrl(no);
  if (!url) return <span className="font-mono">{no}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" title="카페24 주문 상세 (새 창)" className="inline-flex items-center gap-0.5 font-mono text-stone-500 hover:text-rose-800">
      {no} <ExternalLink size={10} />
    </a>
  );
}

export default function CancelBatch({ online, D }) {
  const [req, setReq] = useState(null);
  const [run, setRun] = useState(null);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState({}); // rowKey → true/false (손댄 것만)
  const [asked, setAsked] = useState(null); // {at, kind: "scan"|"batch"}
  const [hide, setHide] = useState(() => {
    try {
      return localStorage.getItem("poclo_cancel_batch_hide") || "";
    } catch {
      return "";
    }
  });
  const [hidden, setHidden] = useState([]);
  const [showHidden, setShowHidden] = useState(false);
  const [hideErr, setHideErr] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const reload = useCallback(async () => {
    const [a, b, h] = await Promise.all([loadKey("cs_cancel_req", online, null), loadKey("cs_cancel_batch", online, null), loadKey("cs_cancel_hide", online, { items: [] })]);
    setReq(a);
    setRun(b);
    setHidden(h?.items || []);
  }, [online]);
  useEffect(() => {
    reload().catch(() => {});
    const off1 = onSettingsChange((k) => (k === "cs_cancel_req" || k === "cs_cancel_batch" || k === "cs_cancel_hide") && reload().catch(() => {}));
    const off2 = watchKeys(["cs_cancel_req", "cs_cancel_batch", "cs_cancel_hide"], () => reload().catch(() => {}), 4000);
    return () => {
      off1();
      off2();
    };
  }, [reload]);

  const w = D.worker || {};
  const pcOn = w.at && now - new Date(w.at).getTime() < 3 * 60000;
  const capOk = (w.caps || []).includes("cancelBatch");
  const running = run?.status === "running";
  const waitingStart = asked?.kind === "batch" && !(run?.jobAt && new Date(run.jobAt).getTime() >= asked.at - 60000);

  const lists = useMemo(() => Object.fromEntries(GROUPS.map(([g]) => [g, (req?.[g] || []).filter((r) => r && r.orderNo && !(g === "cs" && isHidden(r, hidden)))])), [req, hidden]);
  const gone = useMemo(() => (req?.cs || []).filter((r) => r && r.orderNo && isHidden(r, hidden)), [req, hidden]);
  const saveHidden = async (fn) => {
    setHidden((v) => fn(v));
    try {
      await changeKey("cs_cancel_hide", online, (v) => ({ ...(v || {}), items: fn((v || {}).items || []) }), { items: [] });
      setHideErr("");
    } catch {
      setHideErr("저장을 못 했어요 — 인터넷을 확인하고 다시 눌러 주세요.");
      reload().catch(() => {});
    }
  };
  const hideRow = (r) => {
    const row = { orderNo: r.orderNo, askAt: r.askAt || "", said: r.said || "", at: new Date().toISOString() };
    return saveHidden((v) => [...v.filter((h) => h.orderNo !== r.orderNo), row].slice(-200));
  };
  const showRow = (r) => saveHidden((v) => v.filter((h) => h.orderNo !== r.orderNo));
  const okRows = GROUPS.flatMap(([g]) => lists[g].filter((r) => r.ok).map((r) => [g, r]));
  const checked = (g, r) => (r.ok ? (pick[rowKey(g, r)] ?? g !== "cs") : false);
  const chosen = okRows.filter(([g, r]) => checked(g, r));
  const total = chosen.reduce((s, [, r]) => s + Number(r.amount || 0), 0);
  const counts = Object.fromEntries(GROUPS.map(([g]) => [g, lists[g].filter((r) => r.ok).length]));
  const actionable = okRows.length;
  const mall = lists.mall.length; // 12/22 자사몰 취소신청 — PC 가 대신 누르지는 않고 보여만 준다(카페24 취소 창으로 바로 감)
  const recent = run && run.jobAt && (running || now - new Date(run.endAt || run.at).getTime() < 12 * 3600000) && hide !== run.jobAt;
  const stale = req?.at && now - new Date(req.at).getTime() > 30 * 60000;

  const rescan = async () => {
    setAsked({ at: Date.now(), kind: "scan" });
    await D.enqueue({ id: "cancel_req_scan", kind: "cancel_req_scan" });
  };
  const start = async () => {
    if (!chosen.length) return;
    const lines = chosen.map(([g, r]) => {
      const how = g === "npay" ? "네이버페이 취소 승인" : g === "pg" ? `${METHOD_KO[r.method] || ""} 전체취소` : "카페24 주문 취소 → 환불";
      return `· ${r.name || "(이름 없음)"} · ${r.orderNo} · ${won(r.amount)} — ${how}`;
    });
    if (!window.confirm(`${chosen.length}건을 취소·환불할까요? 되돌릴 수 없어요.\n\n${lines.join("\n")}\n\n합계 ${won(total)}\n\n사무실 PC가 한 건씩 카페24에서 눌러요. 누르기 직전에 다시 읽어서 지금 보이는 것과 다르면 그 줄은 멈춰요.`)) return;
    const rows = chosen.map(([g, r]) => ({
      kind: KIND[g],
      orderNo: r.orderNo,
      name: r.name || "",
      amount: Number(r.amount || 0),
      ...(r.cardId ? { cardId: r.cardId } : {}),
      expect: g === "pg" ? { amount: Number(r.amount || 0), method: r.method } : { amount: Number(r.amount || 0), codes: (r.items || []).map((i) => i.code) },
    }));
    setAsked({ at: Date.now(), kind: "batch" });
    await D.enqueue({ id: "cancel_batch", kind: "cancel_batch", rows });
    setPick({});
  };
  const dismiss = () => {
    if (!run?.jobAt) return;
    setHide(run.jobAt);
    try {
      localStorage.setItem("poclo_cancel_batch_hide", run.jobAt);
    } catch {
      /* 무시 */
    }
  };

  if (!req && !recent) return null;
  if (!actionable && !mall && !recent && !open) return null;

  return (
    <>
      <section className={"flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm " + (actionable || mall ? "border-rose-200 bg-rose-50/60" : "border-stone-200 bg-white")}>
        <span className="font-semibold text-stone-900">취소 처리 {actionable + mall ? <b className="text-rose-700">{actionable + mall}건</b> : "없음"}</span>
        {actionable + mall > 0 && (
          <span className="text-xs text-stone-600">
            {GROUPS.filter(([g]) => counts[g] || (g === "mall" && mall))
              .map(([g, label]) => `${label} ${g === "mall" ? mall : counts[g]}`)
              .join(" · ")}
          </span>
        )}
        {running && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-800">
            <Loader2 size={13} className="animate-spin" /> PC가 처리하는 중
          </span>
        )}
        <button type="button" onClick={() => setOpen(true)} className="ml-auto rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800">
          {recent && !actionable && !mall ? "결과 보기" : "열기"}
        </button>
      </section>

      {open && (
        <Sheet onClose={() => setOpen(false)} wide>
          <SheetHead
            title="취소 한 번에"
            onClose={() => setOpen(false)}
            right={
              <button type="button" onClick={rescan} disabled={running} className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-600 disabled:opacity-50" title="사무실 PC가 카페24를 지금 다시 읽어요(읽기만)">
                <RefreshCw size={12} /> 다시 읽기
              </button>
            }
          />
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3 text-sm">
            <p className="text-xs text-stone-500">
              {req?.at ? `사무실 PC가 ${when(req.at, now)} 읽은 목록이에요.` : "아직 읽은 목록이 없어요."}
              {stale && " 30분 넘게 새로 못 읽었어요 — [다시 읽기]를 눌러 주세요."}
              {asked?.kind === "scan" && req?.at && new Date(req.at).getTime() < asked.at - 60000 && (pcOn ? " 다시 읽는 중(1분 안)…" : " 사무실 PC가 꺼져 있어요 — 켜지면 읽어요.")}
              {req?.err && <span className="text-rose-700"> 마지막 읽기 실패: {req.err}</span>}
            </p>

            {recent && <Result run={run} now={now} onDismiss={running ? null : dismiss} />}

            {GROUPS.map(([g, label, hint]) => {
              const list = lists[g];
              if (!list.length && !(g === "cs" && gone.length)) return null;
              return (
                <section key={g} className="space-y-1.5">
                  <div>
                    <h4 className="font-semibold text-stone-900">
                      {label} <span className="text-stone-400">{list.length}</span>
                    </h4>
                    <p className="text-xs text-stone-500">{hint}</p>
                  </div>
                  <ul className={"divide-y divide-stone-100 rounded-xl border border-stone-200 " + (list.length ? "" : "hidden")}>
                    {list.map((r) => {
                      const k = rowKey(g, r);
                      const on = checked(g, r);
                      return (
                        <li key={k} className={"flex gap-2.5 px-3 py-2 " + (r.ok || g === "mall" ? "" : "bg-stone-50 text-stone-500")}>
                          <input type="checkbox" hidden={g === "mall"} className="mt-1 h-4 w-4 shrink-0 accent-rose-700" checked={on} disabled={!r.ok || running} onChange={(e) => setPick((p) => ({ ...p, [k]: e.target.checked }))} aria-label={`${r.name} ${r.orderNo} 고르기`} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <b className="text-stone-900">{r.name || "(이름 없음)"}</b>
                              <OrderNo no={r.orderNo} />
                              <span className="text-xs text-stone-500">
                                {r.place}
                                {g === "pg" && r.method ? ` · ${METHOD_KO[r.method]}` : (r.pays || []).length ? ` · ${(r.pays || []).join("+")}` : ""}
                              </span>
                              <b className="ml-auto tabular-nums text-stone-900">{g !== "mall" ? won(r.amount) : r.refund != null ? `환불 예상 ${won(r.refund)}` : "환불액은 카페24에서 확인"}</b>
                            </div>
                            <div className="truncate text-xs text-stone-600">{itemsText(r.items)}</div>
                            {(r.reasonKind || r.said) && (
                              <div className="text-xs text-stone-500">
                                손님 말: {r.reasonKind ? <b className="font-medium text-stone-700">{r.reasonKind}</b> : null}
                                {r.reasonKind && r.said ? " · " : ""}
                                {r.said}
                              </div>
                            )}
                            {g === "pg" && r.refundDate && <div className="text-xs text-stone-500">카페24 취소 {when(r.refundDate, now)} · 결제사 환불 아직</div>}
                            {!r.ok && r.why && <div className="text-xs font-medium text-amber-800">{r.why}</div>}
                            {g === "cs" && (
                              <button type="button" onClick={() => hideRow(r)} disabled={running} className="mt-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-600 hover:bg-stone-50 disabled:opacity-50">
                                목록에서 빼기
                              </button>
                            )}
                            {g === "mall" && r.note && <div className="text-xs font-medium text-amber-800">{r.note}</div>}
                            {g === "mall" && (r.left || []).length > 0 && <div className="text-xs font-medium text-emerald-800">취소 안 하는 상품: {itemsText(r.left)}</div>}
                            {g === "mall" && r.url && !r.why && (
                              <a href={r.url} target="_blank" rel="noreferrer" className="mt-1.5 inline-block rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50">
                                카페24에서 처리
                              </a>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {g === "cs" && hideErr && <p className="text-xs font-medium text-rose-700">{hideErr}</p>}
                  {g === "cs" && gone.length > 0 && (
                    <div className="text-xs text-stone-500">
                      <button type="button" onClick={() => setShowHidden((v) => !v)} className="py-1 underline decoration-dotted hover:text-stone-800">
                        뺀 주문 {gone.length}건 {showHidden ? "접기" : "보기"}
                      </button>
                      {showHidden && (
                        <ul className="space-y-1">
                          {gone.map((r) => (
                            <li key={r.orderNo} className="flex flex-wrap items-center gap-2">
                              <span>{r.name || "(이름 없음)"}</span>
                              <OrderNo no={r.orderNo} />
                              <button type="button" onClick={() => showRow(r)} className="rounded-lg border border-stone-300 bg-white px-2 py-0.5 text-stone-700 hover:bg-stone-50">
                                되살리기
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
            {!actionable && !mall && !recent && <p className="py-6 text-center text-stone-500">지금 처리할 취소가 없어요.</p>}
          </div>
          <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-stone-200 px-4 py-3">
            <div className="text-xs text-stone-600">
              {!capOk ? (
                <span className="font-semibold text-amber-800">사무실 PC를 다시 켜야(PocloReels) 이 단추가 돌아가요.</span>
              ) : !pcOn ? (
                <span className="text-amber-800">사무실 PC가 꺼져 있어요 — 맡기면 켜질 때 해요(30분 넘으면 안 해요).</span>
              ) : waitingStart ? (
                <span className="inline-flex items-center gap-1 text-sky-800">
                  <Loader2 size={12} className="animate-spin" /> 사무실 PC가 시작하기를 기다리는 중
                </span>
              ) : (
                <>
                  고른 것 <b>{chosen.length}건</b> · 합계 <b className="tabular-nums">{won(total)}</b>
                </>
              )}
            </div>
            <button type="button" onClick={start} disabled={!chosen.length || running || waitingStart || !capOk} className="ml-auto rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-stone-300">
              {running ? "처리하는 중…" : `선택 ${chosen.length}건 취소·환불`}
            </button>
          </footer>
        </Sheet>
      )}
    </>
  );
}

function Result({ run, now, onDismiss }) {
  const rows = run.rows || [];
  const running = run.status === "running";
  return (
    <section className={"rounded-xl border p-3 " + (running ? "border-sky-200 bg-sky-50/50" : run.status === "error" ? "border-rose-200 bg-rose-50/50" : "border-emerald-200 bg-emerald-50/40")}>
      <div className="flex flex-wrap items-center gap-2">
        {running ? <Loader2 size={15} className="animate-spin text-sky-700" /> : run.status === "error" ? <AlertTriangle size={15} className="text-rose-700" /> : <CircleCheck size={15} className="text-emerald-700" />}
        <b className="text-stone-900">{running ? "사무실 PC가 처리하는 중" : "지난 처리 결과"}</b>
        <span className="text-xs text-stone-500">
          {when(run.jobAt, now)} 맡김{run.msg ? ` · ${run.msg}` : ""}
        </span>
        {onDismiss && (
          <button type="button" onClick={onDismiss} className="ml-auto text-xs text-stone-400 hover:text-stone-700">
            닫기
          </button>
        )}
      </div>
      <ul className="mt-2 space-y-1.5">
        {rows.map((r) => {
          const [label, tone] = ST[r.status] || ST.wait;
          return (
            <li key={r.orderNo} className="text-xs">
              <div className="flex flex-wrap items-center gap-x-2">
                <span className={"rounded-full px-2 py-0.5 font-semibold " + tone}>{label}</span>
                <b className="text-stone-800">{r.name || r.orderNo}</b>
                <OrderNo no={r.orderNo} />
                <span className="tabular-nums text-stone-600">{won(r.amount)}</span>
              </div>
              {(r.step || r.msg) && <div className={"mt-0.5 pl-1 " + (r.status === "error" ? "font-medium text-rose-700" : "text-stone-500")}>{[r.step, r.msg].filter(Boolean).join(" · ")}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
