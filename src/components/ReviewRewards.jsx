import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Settings2, Gift, Star, ExternalLink, Copy, Check, Image as ImageIcon, TriangleAlert, Trophy, Send } from "lucide-react";
import { loadKey, changeKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { orderAdminUrl, when } from "../lib/cs";
import { newId } from "../lib/id";
import { KEYS, FALLBACK, confOf, finalize, STATUS, TABS, inTab, won, md, monthOf, prevMonth, monthLabel, bestCandidates, maskName, postDraft, postBlank, workerBlock, jobBusy, minutesAgo, COUPON } from "../lib/reviewRewards";
import { Sheet, SheetHead } from "./ShootBits";

/**
 * 일 › CS 관리 › 리뷰 적립금 (lib/reviewRewards.js 머리말 — 12/8 방향성 창 전달).
 * 사무실 PC(review_reward.py)가 30분마다 모은 후기를 '지급 / 확인 필요 / 안 줌(이유)'으로 보여 주고,
 * 세원이 고른 줄만 [N건 지급] → 확인 창(사유 문구 체크) → PC 가 카페24 적립금을 넣는다. 이달의 베스트 3명 쿠폰 · 발표 글도 여기서.
 */

function useData(online) {
  const [d, setD] = useState({});
  useEffect(() => {
    let alive = true;
    const load = (k) =>
      loadKey(k, online, FALLBACK[k] ?? null)
        .then((v) => alive && setD((s) => ({ ...s, [k]: v })))
        .catch(() => {});
    KEYS.forEach(load);
    const off = onSettingsChange((k) => KEYS.includes(k) && load(k));
    const offW = watchKeys(KEYS, load, 8000);
    return () => {
      alive = false;
      off();
      offW();
    };
  }, [online]);
  const reload = (k) => loadKey(k, online, FALLBACK[k] ?? null).then((v) => setD((s) => ({ ...s, [k]: v })));
  return { ...d, reload };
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
const me = () => {
  try {
    return localStorage.getItem("poclo_journal_me") || "";
  } catch {
    return "";
  }
};
const TAB_KEY = "poclo_review_tab";
const CH_TONE = { 자사몰: "bg-sky-50 text-sky-800 ring-sky-200", 네이버페이: "bg-green-50 text-green-800 ring-green-200" };
const JOB_LABEL = { queued: "맡김 — PC 차례 기다리는 중", running: "PC가 넣는 중", done: "끝", check: "끝 — 확인할 줄이 있어요", error: "안 넣음" };

export default function ReviewRewards({ online }) {
  const D = useData(online);
  const st = D.review_reward;
  const marks = D.review_marks;
  const conf = useMemo(() => confOf(marks), [marks]);
  const rows = useMemo(() => finalize(st?.items || [], marks, D.review_paid, conf), [st, marks, D.review_paid, conf]);
  const block = workerBlock(D.cs_worker);
  const jobs = D.review_pay?.items || [];
  const busy = jobs.find((j) => !j.kind && jobBusy(j));
  const [tab, setTab] = useState(() => {
    try {
      return localStorage.getItem(TAB_KEY) || "pay";
    } catch {
      return "pay";
    }
  });
  const pickTab = (t) => {
    setTab(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      /* 무시 */
    }
  };
  const [sel, setSel] = useState(() => new Set());
  const [msg, setMsg] = useState("");
  const [sheet, setSheet] = useState(null); // 'pay' | 'conf'
  const count = (t) => rows.filter((r) => inTab(r, t)).length;
  const list = rows.filter((r) => inTab(r, tab));
  const payable = rows.filter((r) => r.status === "pay");
  const chosen = payable.filter((r) => sel.has(r.id));
  const total = chosen.reduce((s, r) => s + r.amount, 0);
  // 고른 줄이 지급에서 빠지면(다시 모으기·다른 사람 표시) chosen 에서 저절로 빠진다(payable 로 거름)
  const toggle = (id) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const setMark = async (id, verdict, amount) => {
    await changeKey("review_marks", online, (v) => {
      const m = { ...(v?.marks || {}) };
      if (verdict) m[id] = { verdict, amount: amount || 0, at: new Date().toISOString(), by: me() };
      else delete m[id];
      return { ...(v || {}), marks: m };
    }, { marks: {} });
    D.reload("review_marks");
  };
  const fixPaid = async (r, how) => {
    if (how === "done" && !window.confirm(`카페24 적립금 내역에서 ${won(r.amount)}이 들어간 걸 확인했나요? '지급 완료'로 남겨요(다시 안 줘요).`)) return;
    if (how === "clear" && !window.confirm("카페24 적립금 내역에서 안 들어간 걸 확인했나요? 기록을 지우면 다시 지급할 수 있어요.")) return;
    await changeKey("review_paid", online, (v) => {
      const items = { ...(v?.items || {}) };
      if (how === "done") items[r.id] = { ...(items[r.id] || {}), state: "done", checkedBy: me(), checkedAt: new Date().toISOString() };
      else delete items[r.id];
      return { ...(v || {}), items };
    }, { items: {} });
    D.reload("review_paid");
  };
  const queue = async (kind, extra = {}) => {
    const id = newId("q");
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id, kind, at: new Date().toISOString(), ...extra }] }), { items: [] });
  };
  const rescan = async () => {
    await queue("review_scan");
    setMsg("다시 모으기를 사무실 PC에 맡겼어요 — 1~2분 뒤 목록이 바뀌어요.");
  };
  const submitPay = async (reason) => {
    const id = newId("rp");
    const at = new Date().toISOString();
    const job = { id, status: "queued", at, by: me(), rows: chosen.map((r) => ({ id: r.id, amount: r.amount, memberId: r.memberId })), reason, sum: total, n: chosen.length };
    if (reason.photo !== conf.reasonPhoto || reason.text !== conf.reasonText)
      await changeKey("review_marks", online, (v) => ({ ...(v || {}), conf: { ...(v?.conf || {}), reasonPhoto: reason.photo, reasonText: reason.text } }), { marks: {} });
    await changeKey("review_pay", online, (v) => ({ ...(v || {}), items: [job, ...((v || {}).items || [])].slice(0, 40) }), { items: [] });
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id, kind: "review_pay", at }] }), { items: [] });
    D.reload("review_pay");
    setSel(new Set());
    setSheet(null);
    setMsg(`${chosen.length}건 ${won(total)} 지급을 사무실 PC에 맡겼어요 — 1~2분 뒤 '지급 완료'로 옮겨져요.`);
  };
  const recent = jobs.filter((j) => minutesAgo(j.at) < 48 * 60).slice(0, 3);
  const names = useMemo(() => Object.fromEntries(rows.map((r) => [r.id, r.product || `상품 ${r.productNo || ""}`])), [rows]);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-1.5 font-semibold text-stone-900">
              <Gift size={18} className="text-rose-700" /> 리뷰 적립금
            </h3>
            <p className="mt-0.5 text-sm text-stone-500">
              사진 후기 {won(conf.photo)} · 글 후기 {won(conf.text)} — 고른 줄만 사무실 PC가 카페24 적립금으로 넣어요. 1만 원 이하·비회원·1+1·행사 할인·받은 지 2주 넘은 후기·같은 글은 안 줌.
            </p>
            <p className="mt-1 text-xs text-stone-500">
              {st?.at ? `${when(st.at)} 모음` : "아직 한 번도 안 모았어요"} · {md(conf.start)}부터 쓴 후기
              {st?.err && <span className="ml-1 font-semibold text-rose-700">· 모으기 실패({when(st.errAt)}): {st.err}</span>}
            </p>
            {block && (
              <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-800">
                <TriangleAlert size={13} /> {block}
              </p>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" disabled={!!block} onClick={rescan} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40">
              <RefreshCw size={14} /> 다시 모으기
            </button>
            <button type="button" onClick={() => setSheet("conf")} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-semibold text-stone-700 hover:bg-stone-50">
              <Settings2 size={14} /> 설정
            </button>
          </div>
        </div>
        {msg && <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm text-emerald-800">{msg}</p>}
        {recent.map((j) => (
          <JobLine key={j.id} j={j} names={names} />
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex gap-1 rounded-xl bg-stone-100 p-1" aria-label="리뷰 적립금 갈래">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => pickTab(k)} className={"rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors " + (tab === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
              {label} <span className="text-xs text-stone-400">{count(k)}</span>
            </button>
          ))}
        </nav>
        {tab === "pay" && payable.length > 0 && (
          <button type="button" onClick={() => setSel(chosen.length === payable.length ? new Set() : new Set(payable.map((r) => r.id)))} className="text-sm font-semibold text-rose-700 hover:underline">
            {chosen.length === payable.length ? "다 풀기" : "전부 고르기"}
          </button>
        )}
      </div>

      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 px-4 py-8 text-center text-sm text-stone-500">
          {!st ? "사무실 PC가 처음 모으면 여기에 후기가 떠요(30분마다, 9~23시)." : tab === "pay" ? "지금 줄 후기가 없어요." : "이 칸엔 후기가 없어요."}
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((r) => (
            <ReviewRow key={r.id} r={r} conf={conf} picked={sel.has(r.id)} onPick={() => toggle(r.id)} onMark={setMark} onFixPaid={fixPaid} />
          ))}
        </ul>
      )}

      {chosen.length > 0 && (
        <div className="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-2xl bg-stone-900 px-4 py-3 text-white shadow-xl">
          <span className="text-sm">
            {chosen.length}건 · <b>{won(total)}</b>
          </span>
          <button type="button" disabled={!!block || !!busy} onClick={() => setSheet("pay")} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold hover:bg-rose-500 disabled:opacity-40">
            {busy ? "앞 지급 끝나길 기다리는 중" : `${chosen.length}건 지급`}
          </button>
        </div>
      )}

      <BestPanel online={online} D={D} rows={rows} block={block} />

      {sheet === "pay" && <PaySheet rows={chosen} total={total} conf={conf} onClose={() => setSheet(null)} onSubmit={submitPay} block={block} />}
      {sheet === "conf" && <ConfSheet online={online} conf={conf} onClose={() => setSheet(null)} onSaved={() => D.reload("review_marks")} />}
    </div>
  );
}

function JobLine({ j, names }) {
  const bad = (j.results || []).filter((x) => x.status !== "done");
  const kind = j.kind === "coupon" ? `베스트 쿠폰 ${monthLabel(j.month)}` : j.kind === "post" ? `발표 글 ${monthLabel(j.month)}` : `적립금 ${j.n || (j.rows || []).length}건 ${won(j.sum)}`;
  const tone = j.status === "done" ? "bg-sky-50 text-sky-900" : j.status === "check" || j.status === "error" ? "bg-amber-50 text-amber-900" : "bg-violet-50 text-violet-900";
  return (
    <div className={"mt-2 rounded-lg px-3 py-1.5 text-xs " + tone}>
      <p>
        <b>{kind}</b> · {when(j.at)} {j.by && `· ${j.by}`} · {JOB_LABEL[j.status] || j.status}
        {j.status === "done" && !j.kind && ` — ${j.paidN || 0}건 ${won(j.paidSum)} 넣음`}
        {j.status === "done" && j.kind === "coupon" && ` — ${j.paidN || 0}명 쿠폰 줌`}
        {j.status === "done" && j.kind === "post" && ` — 게시글 ${j.articleNo || ""}`}
        {j.error && ` — ${j.error}`}
      </p>
      {bad.length > 0 && (
        <ul className="mt-0.5 space-y-0.5">
          {bad.map((x) => (
            <li key={x.id}>
              · {names[x.id] || x.id}: {x.status === "skip" ? "건너뜀" : x.status === "unknown" ? "들어갔는지 모름" : "실패"} — {x.why}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Thumbs({ urls = [], n = 0 }) {
  if (!urls.length) return n ? <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-stone-100 text-stone-400"><ImageIcon size={18} /></span> : null;
  return (
    <span className="flex shrink-0 gap-1">
      {urls.slice(0, 3).map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer" className="block h-14 w-14 overflow-hidden rounded-lg bg-stone-100">
          <img src={u} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        </a>
      ))}
      {n > 3 && <span className="self-end text-[11px] text-stone-500">+{n - 3}</span>}
    </span>
  );
}

function ReviewRow({ r, conf, picked, onPick, onMark, onFixPaid }) {
  const s = STATUS[r.status] || STATUS.check;
  const order = orderAdminUrl(r.orderId);
  const canPick = r.status === "pay";
  return (
    <li className={"rounded-2xl border bg-white p-3 transition-colors " + (picked ? "border-rose-400 ring-1 ring-rose-200" : "border-stone-200")}>
      <div className="flex gap-3">
        {canPick ? (
          <input type="checkbox" checked={picked} onChange={onPick} className="mt-1 h-4 w-4 shrink-0 accent-rose-700" aria-label="지급할 후기로 고르기" />
        ) : (
          <span className="w-4 shrink-0" />
        )}
        <Thumbs urls={r.photos} n={r.photoN} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className={"rounded-full px-2 py-0.5 font-semibold " + s.tone}>{s.label}</span>
            <span className={"rounded-md px-1.5 py-0.5 font-semibold ring-1 ring-inset " + (CH_TONE[r.channel] || "bg-stone-50 text-stone-700 ring-stone-200")}>{r.channel}</span>
            <span className="text-stone-500">{md(r.on)}</span>
            {r.rating ? (
              <span className="inline-flex items-center gap-0.5 text-amber-600">
                <Star size={12} fill="currentColor" /> {r.rating}
              </span>
            ) : null}
            <span className="text-stone-500">{r.photo ? `사진 ${r.photoN || ""}장` : "글"}</span>
            {r.mark && <span className="text-stone-400">· {r.mark}</span>}
            {r.guess && <span className="font-semibold text-amber-700">· 회원 추정</span>}
          </div>
          <p className="mt-1 truncate text-sm font-semibold text-stone-900">
            {r.product || `상품 ${r.productNo || ""}`}
            {r.productNo && (
              <a href={`https://ppoclo.kr/product/detail.html?product_no=${r.productNo}`} target="_blank" rel="noreferrer" className="ml-1 inline-block align-middle text-stone-400 hover:text-stone-700" aria-label="상품 보기">
                <ExternalLink size={12} />
              </a>
            )}
          </p>
          {r.excerpt && <p className="mt-0.5 line-clamp-2 text-sm text-stone-600">{r.excerpt}</p>}
          <p className="mt-1 text-xs text-stone-500">
            {r.writer && <span>{maskName(r.writer)} · </span>}
            {r.gotOn && <span>받은 날 {md(r.gotOn)}{r.days != null && ` (${r.days}일 뒤 씀)`} · </span>}
            {order ? (
              <a href={order} target="_blank" rel="noreferrer" className="font-semibold text-sky-700 hover:underline">
                주문 {r.orderId}
              </a>
            ) : r.orderId ? (
              <span>주문 {r.orderId}</span>
            ) : (
              <span>주문 모름</span>
            )}
          </p>
          {(r.reasons || []).length > 0 && r.status !== "pay" && <p className="mt-1 text-xs font-semibold text-stone-700">{r.reasons.join(" · ")}</p>}
          {(r.notes || []).length > 0 && <p className="mt-0.5 text-xs text-stone-500">{r.notes.join(" · ")}</p>}
          {r.payErr && <p className="mt-0.5 text-xs font-semibold text-rose-700">지난번 지급 실패: {r.payErr}</p>}
          {r.status === "unknown" && <p className="mt-0.5 text-xs font-semibold text-rose-700">{r.paidRec?.err || "답을 못 받았어요 — 카페24 적립금 내역에서 확인해 주세요"}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {r.status === "check" && r.memberId && (
              <>
                <button type="button" onClick={() => onMark(r.id, "pay", r.base)} className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800">
                  지급으로 ({won(r.base)})
                </button>
                {r.base !== conf.rest && (
                  <button type="button" onClick={() => onMark(r.id, "pay", conf.rest)} className="rounded-lg border border-emerald-600 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50">
                    지급으로 ({won(conf.rest)})
                  </button>
                )}
              </>
            )}
            {(r.status === "check" || (r.status === "pay" && !r.mark)) && (
              <button type="button" onClick={() => onMark(r.id, "no")} className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-semibold text-stone-600 hover:bg-stone-50">
                안 줌으로
              </button>
            )}
            {r.status === "no" && !r.mark && r.memberId && (
              <button type="button" onClick={() => window.confirm(`'${(r.reasons || []).join(" · ")}' 인데도 줄까요?`) && onMark(r.id, "pay", r.base)} className="text-xs font-semibold text-stone-500 underline hover:text-stone-800">
                그래도 지급으로
              </button>
            )}
            {r.mark && ["pay", "no", "check"].includes(r.status) && (
              <button type="button" onClick={() => onMark(r.id, null)} className="text-xs font-semibold text-stone-500 underline hover:text-stone-800">
                표시 지우기
              </button>
            )}
            {r.status === "unknown" && (
              <>
                <button type="button" onClick={() => onFixPaid(r, "done")} className="rounded-lg border border-sky-600 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-50">
                  들어간 걸 확인했어요
                </button>
                <button type="button" onClick={() => onFixPaid(r, "clear")} className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-semibold text-stone-600 hover:bg-stone-50">
                  안 들어갔어요(다시 지급 가능)
                </button>
              </>
            )}
          </div>
        </div>
        <span className={"shrink-0 text-right text-sm font-bold tabular-nums " + (r.amount ? "text-stone-900" : "text-stone-300")}>
          {r.amount ? won(r.amount) : r.status === "no" ? "—" : won(r.base)}
          {r.status === "pay" && !r.full && <span className="block text-[11px] font-normal text-stone-500">나머지 후기</span>}
        </span>
      </div>
    </li>
  );
}

function PaySheet({ rows, total, conf, onClose, onSubmit, block }) {
  const [photo, setPhoto] = useState(conf.reasonPhoto);
  const [text, setText] = useState(conf.reasonText);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const nPhoto = rows.filter((r) => r.photo).length;
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      await onSubmit({ photo: photo.trim(), text: text.trim() });
    } catch (e) {
      setErr(e.message || String(e));
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose} wide>
      <SheetHead title={`적립금 ${rows.length}건 · ${won(total)} 지급`} onClose={onClose} />
      <div className="space-y-3 overflow-y-auto p-4">
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0 truncate">
                <span className="text-stone-500">{md(r.on)} · {r.photo ? "사진" : "글"} · </span>
                {r.product || `상품 ${r.productNo}`}
                <span className="ml-1 text-xs text-stone-400">{r.memberId}</span>
              </span>
              <b className="shrink-0 tabular-nums">{won(r.amount)}</b>
            </li>
          ))}
        </ul>
        <div className="space-y-2 rounded-xl bg-amber-50 p-3">
          <p className="text-sm font-semibold text-amber-900">적립금 사유 — 손님 마이페이지 적립금 내역에 이 글이 보여요</p>
          {nPhoto > 0 && (
            <label className="block text-xs text-stone-600">
              사진 후기({nPhoto}건)
              <input value={photo} onChange={(e) => setPhoto(e.target.value)} className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-600" />
            </label>
          )}
          {rows.length - nPhoto > 0 && (
            <label className="block text-xs text-stone-600">
              글 후기({rows.length - nPhoto}건)
              <input value={text} onChange={(e) => setText(e.target.value)} className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-600" />
            </label>
          )}
          <label className="flex items-start gap-2 text-sm text-stone-800">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-rose-700" />
            적립금 사유 문구 확인했어요 — 손님 마이페이지에 보여요
          </label>
        </div>
        <p className="text-xs text-stone-500">PC가 줄마다 한 번 더 판단해서 금액·회원이 바뀐 줄은 건너뛰어요. 답을 못 받은 줄은 다시 넣지 않고 '들어갔는지 모름'으로 남겨요.</p>
        {err && <p className="text-sm font-semibold text-rose-700">{err}</p>}
        {block && <p className="text-sm font-semibold text-amber-800">{block}</p>}
        <button type="button" disabled={!ok || busy || !!block || !photo.trim() || !text.trim()} onClick={go} className="w-full rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-40">
          {busy ? "맡기는 중…" : `${rows.length}건 ${won(total)} 지급`}
        </button>
      </div>
    </Sheet>
  );
}

function ConfSheet({ online, conf, onClose, onSaved }) {
  const [f, setF] = useState({ start: conf.start, reasonPhoto: conf.reasonPhoto, reasonText: conf.reasonText, couponNo: conf.couponNo || "" });
  const [busy, setBusy] = useState(false);
  const put = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    await changeKey("review_marks", online, (v) => ({ ...(v || {}), conf: { ...(v?.conf || {}), ...f, couponNo: f.couponNo.trim() } }), { marks: {} });
    onSaved();
    onClose();
  };
  const field = "mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-600";
  return (
    <Sheet onClose={onClose}>
      <SheetHead title="리뷰 적립금 설정" onClose={onClose} />
      <div className="space-y-3 overflow-y-auto p-4 text-sm">
        <label className="block text-xs text-stone-600">
          이 날부터 쓴 후기만 모아요
          <input type="date" value={f.start} onChange={put("start")} className={field} />
        </label>
        <label className="block text-xs text-stone-600">
          적립금 사유 — 사진 후기 (손님에게 보여요)
          <input value={f.reasonPhoto} onChange={put("reasonPhoto")} className={field} />
        </label>
        <label className="block text-xs text-stone-600">
          적립금 사유 — 글 후기 (손님에게 보여요)
          <input value={f.reasonText} onChange={put("reasonText")} className={field} />
        </label>
        <label className="block text-xs text-stone-600">
          베스트 쿠폰 번호 (비우면 처음 [쿠폰 지급] 때 '{COUPON.name}'을 새로 만들어요)
          <input value={f.couponNo} onChange={put("couponNo")} placeholder="카페24 쿠폰 번호" className={field} />
        </label>
        <p className="text-xs text-stone-500">금액(사진 1,000 · 글 500 · 나머지 500)·안 주는 규칙은 세원이 정한 그대로예요. 바꾸려면 말해 주세요.</p>
        <button type="button" disabled={busy || !f.start} onClick={save} className="w-full rounded-xl bg-stone-900 px-4 py-2.5 font-semibold text-white hover:bg-stone-800 disabled:opacity-40">
          저장
        </button>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ 이달의 베스트 3명 */

function BestPanel({ online, D, rows, block }) {
  const months = useMemo(() => {
    const s = new Set([prevMonth(), monthOf(new Date().toISOString().slice(0, 10))]);
    for (const r of rows) if (r.on) s.add(monthOf(r.on));
    return [...s].filter(Boolean).sort().reverse();
  }, [rows]);
  const [month, setMonth] = useState(prevMonth());
  const [sheet, setSheet] = useState(null); // 'coupon' | 'post'
  const [msg, setMsg] = useState("");
  const cands = useMemo(() => bestCandidates(rows, month), [rows, month]);
  const picks = D.review_marks?.best?.[month] || [];
  const byId = useMemo(() => Object.fromEntries(rows.map((r) => [r.id, r])), [rows]);
  const picked = picks.map((id) => byId[id]).filter(Boolean);
  const issued = D.review_paid?.best?.[month] || {};
  const postSt = D.review_paid?.posts?.[month];
  const jobs = D.review_pay?.items || [];
  const busyC = jobs.find((j) => j.kind === "coupon" && jobBusy(j));
  const busyP = jobs.find((j) => j.kind === "post" && jobBusy(j));
  const [show, setShow] = useState(12);
  const togglePick = async (id) => {
    const has = picks.includes(id);
    if (!has && picks.length >= 3) return setMsg("3명까지만 고를 수 있어요 — 하나를 빼고 골라 주세요.");
    if (has && ["done", "paying", "unknown"].includes(issued[id]?.state)) return setMsg("이미 쿠폰을 준 사람은 뺄 수 없어요.");
    setMsg("");
    await changeKey("review_marks", online, (v) => {
      const best = { ...(v?.best || {}) };
      const cur = best[month] || [];
      best[month] = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(0, 3);
      return { ...(v || {}), best };
    }, { marks: {} });
    D.reload("review_marks");
  };
  const toGive = picked.filter((r) => !["done", "paying", "unknown"].includes(issued[r.id]?.state));
  const submitJob = async (job) => {
    const id = newId("rp");
    const at = new Date().toISOString();
    const full = { id, status: "queued", at, by: me(), month, ...job };
    await changeKey("review_pay", online, (v) => ({ ...(v || {}), items: [full, ...((v || {}).items || [])].slice(0, 40) }), { items: [] });
    await changeKey("cs_queue", online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []), { id, kind: "review_pay", at }] }), { items: [] });
    D.reload("review_pay");
    setSheet(null);
  };

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 font-semibold text-stone-900">
          <Trophy size={18} className="text-amber-600" /> 이달의 베스트 3명
        </h3>
        <div className="flex flex-wrap gap-1">
          {months.map((m) => (
            <button key={m} type="button" onClick={() => setMonth(m)} className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (m === month ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200")}>
              {monthLabel(m)} 후기
            </button>
          ))}
        </div>
      </div>
      <p className="mt-0.5 text-sm text-stone-500">
        다음 달 첫째 주에 지난달 후기 중 3명 → {(COUPON.won / 10000).toFixed(0)}만 원 쿠폰(자사몰 전용 · 받은 날부터 {COUPON.days}일). 사진 많은 후기부터 — 착용 사진인지 보고 골라 주세요.
      </p>
      {msg && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900">{msg}</p>}

      {cands.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500">{monthLabel(month)}에 쓴 회원 후기가 아직 없어요.</p>
      ) : (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {cands.slice(0, show).map((r) => {
            const on = picks.includes(r.id);
            const is = issued[r.id];
            return (
              <li key={r.id}>
                <button type="button" onClick={() => togglePick(r.id)} className={"flex w-full gap-2 rounded-xl border p-2 text-left transition-colors " + (on ? "border-amber-400 bg-amber-50 ring-1 ring-amber-200" : "border-stone-200 hover:bg-stone-50")}>
                  {r.photos?.length ? (
                    <span className="flex shrink-0 gap-1">
                      {r.photos.slice(0, 2).map((u) => (
                        <img key={u} src={u} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-20 w-16 rounded-lg bg-stone-100 object-cover" />
                      ))}
                    </span>
                  ) : (
                    <span className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-[11px] text-stone-400">{r.photo ? <ImageIcon size={18} /> : "글"}</span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 text-xs text-stone-500">
                      {on && <Check size={13} className="text-amber-700" />}
                      {maskName(r.writer)} · {md(r.on)} · {r.photo ? `사진 ${r.photoN}장` : "글"}
                      {r.rating ? ` · ★${r.rating}` : ""}
                    </span>
                    <span className="block truncate text-sm font-semibold text-stone-900">{r.product || `상품 ${r.productNo}`}</span>
                    <span className="line-clamp-2 text-xs text-stone-600">{r.excerpt}</span>
                    {is?.state && <span className={"mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold " + (is.state === "done" ? "bg-sky-100 text-sky-800" : is.state === "error" ? "bg-amber-100 text-amber-900" : "bg-rose-100 text-rose-800")}>{is.state === "done" ? "쿠폰 줌" : is.state === "error" ? `쿠폰 실패 — ${is.err || ""}` : is.state === "paying" ? "쿠폰 넣는 중" : "쿠폰 들어갔는지 모름"}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {cands.length > show && (
        <button type="button" onClick={() => setShow((n) => n + 12)} className="mt-2 text-sm font-semibold text-stone-600 hover:underline">
          후보 더 보기 ({cands.length - show})
        </button>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-sm text-stone-700">고른 사람 {picks.length}/3</span>
        <button type="button" disabled={!toGive.length || !!block || !!busyC} onClick={() => setSheet("coupon")} className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-40">
          <Gift size={14} /> 쿠폰 지급{toGive.length ? ` (${toGive.length}명)` : ""}
        </button>
        <button type="button" disabled={!picked.length} onClick={() => setSheet("post")} className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40">
          <Send size={14} /> 발표 글
        </button>
        {postSt?.state && (
          <span className="text-xs text-stone-500">
            발표 글 {postSt.state === "done" ? `올림(${when(postSt.doneAt || postSt.at)})` : postSt.state === "error" ? `실패 — ${postSt.err}` : postSt.state === "paying" ? "올리는 중" : "올라갔는지 모름 — 게시판에서 확인"}
          </span>
        )}
        {busyC && <span className="text-xs font-semibold text-violet-700">PC가 쿠폰을 넣는 중…</span>}
        {busyP && <span className="text-xs font-semibold text-violet-700">PC가 글을 올리는 중…</span>}
      </div>
      {block && <p className="mt-1 text-xs font-semibold text-amber-800">{block}</p>}

      {sheet === "coupon" && <CouponSheet month={month} rows={toGive} onClose={() => setSheet(null)} onSubmit={() => submitJob({ kind: "coupon", rows: toGive.map((r) => ({ id: r.id, memberId: r.memberId })) })} />}
      {sheet === "post" && <PostSheet online={online} D={D} month={month} picked={picked} postSt={postSt} block={block} busy={busyP} onClose={() => setSheet(null)} onSubmit={(p) => submitJob({ kind: "post", ...p })} />}
    </section>
  );
}

function CouponSheet({ month, rows, onClose, onSubmit }) {
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`${monthLabel(month)} 베스트 쿠폰 ${rows.length}명`} onClose={onClose} />
      <div className="space-y-3 overflow-y-auto p-4 text-sm">
        <div className="rounded-xl bg-amber-50 p-3 text-amber-900">
          <p className="font-semibold">{COUPON.name}</p>
          <p className="mt-0.5 text-xs">{won(COUPON.won)} 할인 · 자사몰(PC·모바일) 전용 · 받은 날부터 {COUPON.days}일 · 주문당 1장 · 금액 조건 없음 · 문자 안 보냄</p>
        </div>
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200">
          {rows.map((r) => (
            <li key={r.id} className="px-3 py-2">
              {maskName(r.writer)} <span className="text-xs text-stone-400">{r.memberId}</span>
              <span className="block truncate text-xs text-stone-500">{r.product}</span>
            </li>
          ))}
        </ul>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-rose-700" />
          쿠폰 내용과 받는 사람을 확인했어요
        </label>
        <button
          type="button"
          disabled={!ok || busy}
          onClick={async () => {
            setBusy(true);
            await onSubmit();
          }}
          className="w-full rounded-xl bg-amber-600 px-4 py-2.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
        >
          {busy ? "맡기는 중…" : `${rows.length}명에게 쿠폰 지급`}
        </button>
      </div>
    </Sheet>
  );
}

function PostSheet({ online, D, month, picked, postSt, block, busy, onClose, onSubmit }) {
  const saved = D.review_marks?.posts?.[month];
  const [title, setTitle] = useState(() => saved?.title || postDraft(month, picked).title);
  const [text, setText] = useState(() => saved?.text || postDraft(month, picked).text);
  const [notice, setNotice] = useState(true);
  const [ok, setOk] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const keep = async (t = title, x = text) => {
    await changeKey("review_marks", online, (v) => ({ ...(v || {}), posts: { ...(v?.posts || {}), [month]: { title: t, text: x, at: new Date().toISOString() } } }), { marks: {} });
  };
  const redo = () => {
    const d = postDraft(month, picked);
    setTitle(d.title);
    setText(d.text);
    keep(d.title, d.text);
  };
  const posted = ["done", "paying", "unknown"].includes(postSt?.state);
  const blank = postBlank(text) || postBlank(title);
  const field = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-rose-600";
  return (
    <Sheet onClose={onClose} wide>
      <SheetHead title={`${monthLabel(month)} 베스트 리뷰 발표 글`} onClose={onClose} />
      <div className="space-y-3 overflow-y-auto p-4 text-sm">
        <p className="text-xs text-stone-500">손님에게 보이는 글이에요 — 고친 뒤 '이대로 올려요'를 체크해야 리뷰 게시판에 올라가요. 이름은 가려서 넣었어요.</p>
        <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => keep()} className={field + " font-semibold"} />
        <textarea value={text} onChange={(e) => setText(e.target.value)} onBlur={() => keep()} rows={14} className={field + " leading-relaxed"} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={redo} className="text-xs font-semibold text-stone-600 underline hover:text-stone-900">
            고른 사람으로 초안 다시 만들기
          </button>
          <button
            type="button"
            onClick={async () => {
              if (await copyText(`${title}\n\n${text}`)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600 hover:text-stone-900"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />} 복사
          </button>
          <label className="flex items-center gap-1.5 text-xs text-stone-700">
            <input type="checkbox" checked={notice} onChange={(e) => setNotice(e.target.checked)} className="h-3.5 w-3.5 accent-rose-700" /> 공지로 올리기
          </label>
        </div>
        {blank && <p className="text-sm font-semibold text-amber-800">[이름]·[상품] 같은 빈칸이 남아 있어요.</p>}
        {posted && <p className="text-sm font-semibold text-amber-800">이 달 발표 글은 이미 {postSt.state === "done" ? "올렸어요" : "올리는 중이거나 확인이 필요해요"} — 다시 올리면 글이 하나 더 생겨요.</p>}
        <label className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-rose-900">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-rose-700" />
          이 글 그대로 리뷰 게시판에 올려요 (세원 확인)
        </label>
        {block && <p className="text-sm font-semibold text-amber-800">{block}</p>}
        <button
          type="button"
          disabled={!ok || blank || sending || !!block || !!busy || !title.trim() || !text.trim()}
          onClick={async () => {
            if (posted && !window.confirm("이미 올린 달이에요. 글을 하나 더 올릴까요?")) return;
            setSending(true);
            await keep();
            await onSubmit({ title: title.trim(), text: text.trim(), notice, again: posted });
          }}
          className="w-full rounded-xl bg-rose-700 px-4 py-2.5 font-semibold text-white hover:bg-rose-800 disabled:opacity-40"
        >
          {sending ? "맡기는 중…" : posted ? "한 번 더 올리기" : "게시판에 올리기"}
        </button>
      </div>
    </Sheet>
  );
}
