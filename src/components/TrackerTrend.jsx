import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, PackageCheck, PackageSearch, PackageX, Target, TrendingDown, TrendingUp } from "lucide-react";
import { changeKey, loadKey, md, onSettingsChange } from "../lib/shoot";
import { dayKey, dayTitle } from "../lib/journal";
import { stageName } from "../lib/sinsang";
import { won } from "../lib/sales";
import { Sheet, SheetHead } from "./ShootBits";

/**
 * 사입 트래커 맨 위 '이번 주 트렌드 → 이번에 소싱할 제품' (2026-12-23 세원 "트렌드를 먼저 분석하고 어떤 제품을 소싱하면 좋을지").
 * 사무실 PC poclo-cafe24/사입트래커/tracker_trend.py 가 아침 TOP 10 뒤에 계산해 settings 'tracker_pick_<날짜>' 의 두 칸에 넣는다.
 *   trend = {now, past, malls, up[], down[]}  최근 3일 평균 ↔ 2주 전 3일 평균(두 때 다 자료가 있는 같은 몰만), 상품 이름의 옷 낱말 수
 *   buy   = {from, to, items[], skip[]}       늘어난 낱말 × 품목 중 가격 기준·우리에게 있는지·올릴 때 철을 거른 것
 * 여기는 읽기만 한다(칸이 없는 옛 날짜는 안 그림). 쓰는 곳은 [이번 소싱 목표에 넣기] 하나 — 소싱 회차(shoot_sessions)의 goal 끝에 한 줄.
 */

const NONE = { items: [] };

/** 목표 글에 그 줄이 있나 — 같은 줄, 또는 같은 제품 이름으로 시작하는 줄(날마다 특징·가격대 글이 조금 바뀌어도 두 번 안 들어가게) */
const lineIn = (goal, it) =>
  String(goal || "")
    .split("\n")
    .map((s) => s.replace(/^[\s\-•◦·*]+/, "").trim())
    .some((s) => s === it.line || s === it.name || s.startsWith(`${it.name} ·`) || s.startsWith(`${it.name} (`));
const withLine = (goal, it) => {
  const old = String(goal || "").replace(/\s+$/, "");
  return old ? `${old}\n${it.line}` : it.line;
};
const sessionName = (s) => [s.on ? `${md(s.on)} 소싱` : "날짜 미정", s.title].filter(Boolean).join(" · ");
/** 살아 있는 회차 = 소싱일이 오늘이거나 아직인 것(소싱 관리의 '지난 소싱'이 아닌 것) */
const liveOf = (items) => (items || []).filter((s) => !s.on || s.on >= dayKey()).sort((a, b) => (a.on || "9").localeCompare(b.on || "9"));

function Chip({ children, tone = "bg-stone-100 text-stone-700" }) {
  return <span className={"rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap " + tone}>{children}</span>;
}

function Words({ list, up }) {
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <div className={"rounded-xl border p-3 " + (up ? "border-emerald-200 bg-emerald-50/40" : "border-stone-200 bg-stone-50")}>
      <div className={"flex items-center gap-1.5 text-sm font-bold " + (up ? "text-emerald-800" : "text-stone-600")}>
        <Icon size={16} /> {up ? "늘어난 것" : "줄어든 것"}
      </div>
      {list.length ? (
        <ul className="mt-1.5 divide-y divide-stone-200/70">
          {list.map((x) => (
            <li key={x.w} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
              <span className="flex items-center gap-1.5">
                <b className={"text-sm " + (up ? "text-stone-900" : "text-stone-600")}>{x.w}</b>
                {x.late && <Chip tone="bg-amber-50 text-amber-800">곧 철 지남</Chip>}
              </span>
              <span className="ml-auto text-right text-xs text-stone-500 tabular-nums">
                <b className={"mr-1.5 text-sm " + (up ? "text-emerald-800" : "text-stone-600")}>
                  {x.a} → {x.b}개
                </b>
                {x.malls}곳{x.price > 0 && ` · 보통 ${won(x.price)}원`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-sm text-stone-500">눈에 띄게 {up ? "늘어난" : "줄어든"} 것이 없어요.</p>
      )}
    </div>
  );
}

function Trend({ t, date }) {
  const span = (d) => (d?.length ? (d.length > 1 ? `${md(d[0])}~${md(d[d.length - 1])}` : md(d[0])) : "");
  return (
    <section data-trend className="space-y-3 rounded-2xl border border-stone-200 bg-white p-3 sm:p-4">
      <div>
        <h3 className="text-lg font-bold text-stone-900">이번 주 트렌드</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-stone-500">
          {date && `${dayTitle(date)} 아침 · `}경쟁몰 {t.malls}곳 BEST 에 그 옷이 하루에 몇 개 있었는지 — 2주 전({span(t.past)}) → 최근({span(t.now)})
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Words list={t.up || []} up />
        <Words list={t.down || []} />
      </div>
      <p className="text-xs text-stone-500">상품 이름 글자로 센 것이라 사진으로 한 번 더 봐 주세요.</p>
    </section>
  );
}

/** 예시 사진 — 자르지 않고 그대로, 누르면 그 몰 상품 페이지 */
function Example({ x }) {
  const [bad, setBad] = useState(false);
  return (
    <a href={x.url} target="_blank" rel="noreferrer" title={x.name} className="group min-w-0 overflow-hidden rounded-lg border border-stone-200 bg-white transition hover:border-rose-300">
      <div className="flex aspect-[3/4] items-center justify-center bg-stone-100">
        {bad || !x.img ? (
          <span className="px-1 text-center text-xs text-stone-400">사진을 못 불러왔어요</span>
        ) : (
          <img src={x.img} alt={x.name} loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className="h-full w-full object-contain" />
        )}
      </div>
      <div className="p-1.5 text-xs">
        <div className="flex gap-1 text-stone-500">
          <span className="min-w-0 truncate">{x.mall}</span>
          <span className="shrink-0 tabular-nums">{x.rank}위</span>
        </div>
        <div className="font-bold text-stone-900 tabular-nums">{x.price > 0 ? `${won(x.price)}원` : "—"}</div>
      </div>
    </a>
  );
}

function OurSide({ o }) {
  if (!o || o.state === "none")
    return (
      <span className="flex items-center gap-1.5 font-semibold text-rose-700">
        <PackageX size={15} className="shrink-0" /> 없어요
      </span>
    );
  return (
    <div className="space-y-1.5">
      {o.haveN > 0 && (
        <div>
          <span className="flex items-center gap-1.5 font-semibold text-emerald-800">
            <PackageCheck size={15} className="shrink-0" /> 비슷한 옷이 {o.haveN}개 있어요
          </span>
          <ul className="mt-1 space-y-1">
            {(o.have || []).slice(0, 2).map((h) => (
              <li key={h.no} className="flex items-center gap-1.5 text-xs text-stone-600">
                {h.img ? <img src={h.img} alt="" loading="lazy" className="h-6 w-6 shrink-0 rounded object-cover" /> : <span className="h-6 w-6 shrink-0 rounded bg-stone-100" />}
                <span className="min-w-0 truncate">{h.name}</span>
                <span className="shrink-0 text-stone-500 tabular-nums">30일 {h.q30}장</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {o.prepN > 0 && (
        <div>
          <span className="flex items-center gap-1.5 font-semibold text-amber-800">
            <PackageSearch size={15} className="shrink-0" /> {o.prepN}개는 준비 중이에요
          </span>
          <p className="mt-0.5 text-xs text-stone-600">{(o.prep || []).map((p) => `${p.name}(${stageName(p.stage)})`).join(", ")}</p>
        </div>
      )}
    </div>
  );
}

function Buy({ it, inName, onAdd }) {
  const row = "grid grid-cols-[4rem_1fr] gap-x-2 text-sm";
  return (
    <article data-buy={it.name} className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-3 sm:p-4">
      <div>
        <div className="flex flex-wrap items-center gap-1.5">
          <h5 className="text-lg leading-tight font-bold text-stone-900">{it.name}</h5>
          {!it.sure && <Chip tone="bg-amber-50 text-amber-800">아직 덜 확실해요</Chip>}
          {(it.points || []).length > 0 && <Chip>{it.points.join("·")} 많음</Chip>}
        </div>
        <p className="mt-1 text-sm leading-relaxed text-stone-700">{it.why}</p>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {(it.ex || []).slice(0, 3).map((x) => (
          <Example key={x.id} x={x} />
        ))}
      </div>
      <dl className="space-y-2">
        <div className={row}>
          <dt className="text-stone-500">가격대</dt>
          <dd className="text-stone-900 tabular-nums">
            <b>보통 {won(it.mid)}원</b>
            <span className="block text-xs text-stone-500">
              {won(it.lo)}~{won(it.hi)}원{it.band && ` · ${it.inN}곳이 ${it.band}`}
            </span>
          </dd>
        </div>
        <div className={row}>
          <dt className="text-stone-500">철</dt>
          <dd className="text-stone-900">{it.season}</dd>
        </div>
        <div className={row}>
          <dt className="text-stone-500">우리에게</dt>
          <dd className="min-w-0">
            <OurSide o={it.ours} />
          </dd>
        </div>
      </dl>
      <button
        type="button"
        onClick={() => onAdd(it)}
        className={
          "mt-auto flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold " +
          (inName ? "border border-emerald-300 bg-emerald-50 text-emerald-800" : "bg-rose-700 text-white hover:bg-rose-800")
        }
      >
        {inName ? <Check size={16} className="shrink-0" /> : <Target size={16} className="shrink-0" />}
        {inName ? `${inName} 목표에 들어 있어요` : "이번 소싱 목표에 넣기"}
      </button>
    </article>
  );
}

/** 넣기 전에 어떤 글이 어느 회차에 들어가는지 보여 주는 창 */
function AddSheet({ it, live, state, online, onSaved, onClose }) {
  const [pickId, setPickId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const s = live.length === 1 ? live[0] : live.find((x) => x.id === pickId);
  const has = !!s && lineIn(s.goal, it);
  const save = async () => {
    if (!s || has || busy) return;
    setBusy(true);
    setErr("");
    try {
      // 여러 번 불릴 수 있다 — 그새 목표 글이 바뀌었으면 바뀐 글 끝에, 그새 들어갔으면 그대로
      const next = await changeKey(
        "shoot_sessions",
        online,
        (v) => ({ ...v, items: (v.items || []).map((x) => (x.id === s.id && !lineIn(x.goal, it) ? { ...x, goal: withLine(x.goal, it) } : x)) }),
        NONE,
      );
      if (!(next.items || []).some((x) => x.id === s.id)) setErr("그새 이 소싱 회차가 지워졌어요. 창을 닫고 다시 골라 주세요.");
      onSaved(next.items || []);
    } catch (e) {
      setErr(e.message || "넣지 못했어요. 잠시 뒤 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`${it.name} — 소싱 목표에 넣기`} onClose={onClose} />
      <div data-add-sheet className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {state === "loading" && <p className="py-6 text-center text-sm text-stone-400">소싱 회차를 불러오는 중…</p>}
        {state === "error" && <p className="rounded-lg bg-rose-50 px-3 py-3 text-sm text-rose-700">소싱 회차를 불러오지 못했어요. 창을 닫고 다시 눌러 주세요.</p>}
        {state === "ready" && !live.length && (
          <p className="rounded-lg bg-stone-50 px-3 py-3 text-sm leading-relaxed text-stone-600">
            다가오는 소싱 회차가 없어요. 촬영 › 소싱 관리에서 <b>새 소싱</b>을 만든 뒤 다시 눌러 주세요.
          </p>
        )}
        {live.length > 1 && (
          <div>
            <div className="text-sm font-semibold text-stone-900">어느 소싱에 넣을까요?</div>
            <div className="mt-2 space-y-1.5">
              {live.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  aria-pressed={pickId === x.id}
                  onClick={() => setPickId(x.id)}
                  className={
                    "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm " +
                    (pickId === x.id ? "border-rose-600 bg-rose-50 font-semibold text-rose-900" : "border-stone-200 bg-white text-stone-700 hover:border-rose-300")
                  }
                >
                  <span className="min-w-0 truncate">{sessionName(x)}</span>
                  {lineIn(x.goal, it) && <span className="shrink-0 text-xs font-semibold text-emerald-700">들어 있음</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {s && (
          <div>
            <div className="text-sm font-semibold text-stone-900">{sessionName(s)} — 이번 소싱 목표·방향</div>
            <div className="mt-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm leading-relaxed">
              {String(s.goal || "").trim() ? <p className="whitespace-pre-wrap text-stone-600">{s.goal.replace(/\s+$/, "")}</p> : !has && <p className="text-stone-400">아직 적힌 글이 없어요.</p>}
              {!has && (
                <p className="mt-2 rounded-lg border border-rose-200 bg-white px-2.5 py-2 font-semibold text-rose-800">
                  <span className="block text-xs font-normal text-stone-500">끝에 이 한 줄이 들어가요</span>
                  {it.line}
                </p>
              )}
            </div>
            <p className={"mt-2 text-xs leading-relaxed " + (has ? "font-semibold text-emerald-700" : "text-stone-500")}>
              {has ? "이 소싱 목표에 들어 있어요. 또 넣지 않아요." : "적혀 있던 글은 그대로 두고 덧붙이기만 해요. 신마 찾기는 저절로 시작하지 않아요."}
            </p>
          </div>
        )}
        {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
      </div>
      <div className="flex shrink-0 gap-2 border-t border-stone-200 p-3">
        <button type="button" onClick={onClose} className="min-h-11 flex-1 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-700">
          닫기
        </button>
        {live.length > 0 && !has && (
          <button type="button" onClick={save} disabled={!s || busy} className="min-h-11 flex-[2] rounded-xl bg-rose-700 px-3 text-sm font-semibold text-white disabled:bg-stone-300">
            {busy ? "넣는 중…" : s ? "이 한 줄 넣기" : "소싱을 골라 주세요"}
          </button>
        )}
      </div>
    </Sheet>
  );
}

function BuyList({ b, online }) {
  const [ss, setSs] = useState({ state: "loading", items: [] });
  const [adding, setAdding] = useState(null);
  const [skip, setSkip] = useState(false);
  const load = useCallback(async () => {
    try {
      setSs({ state: "ready", items: (await loadKey("shoot_sessions", online, NONE)).items || [] });
    } catch {
      setSs((x) => (x.state === "ready" ? x : { state: "error", items: [] }));
    }
  }, [online]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    load();
    return onSettingsChange((k) => (k === "shoot_sessions" ? load() : null));
  }, [load]);

  const items = b.items || [];
  const live = liveOf(ss.items);
  const inOf = (it) => {
    const s = live.find((x) => lineIn(x.goal, it));
    return s ? (s.on ? `${md(s.on)} 소싱` : s.title || "소싱") : "";
  };
  const open = (it) => {
    setAdding(it);
    load(); // 열 때마다 지금 적힌 목표 글로
  };
  const group = (list, title, sub) =>
    list.length > 0 && (
      <div className="space-y-2">
        <h4 className="text-sm font-bold text-stone-900">
          {title} <span className="font-normal text-stone-500">{sub}</span>
        </h4>
        <div className={"grid grid-cols-1 gap-3 md:grid-cols-2 " + (list.length % 3 ? "" : "xl:grid-cols-3")}>
          {list.map((it) => (
            <Buy key={it.name} it={it} inName={inOf(it)} onAdd={open} />
          ))}
        </div>
      </div>
    );

  return (
    <section data-buy-list className="space-y-4 rounded-2xl border-2 border-rose-700 bg-rose-50/30 p-3 sm:p-4">
      <div>
        <h3 className="text-lg font-bold text-stone-900">이번에 소싱할 제품 {items.length > 0 && `${items.length}개`}</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-stone-500">
          위에서 늘어난 옷 중에 가격 기준(티 2만원대·팬츠 3만원대), 우리에게 있는지, 올릴 때({md(b.from)}~{md(b.to)}쯤) 철이 맞는지로 걸렀어요.
        </p>
      </div>
      {!items.length && <p className="rounded-lg bg-white px-3 py-3 text-sm text-stone-500">오늘은 기준을 다 넘긴 제품이 없어요. 아래 TOP 10 을 봐 주세요.</p>}
      {group(
        items.filter((x) => x.sure),
        "여러 몰에서 오래 버틴 것",
        "먼저 봐 주세요",
      )}
      {group(
        items.filter((x) => !x.sure),
        "갑자기 뜬 것",
        "아직 덜 확실해요 — 2주 넘게 버틴 곳이 적어요",
      )}
      {(b.skip || []).length > 0 && (
        <div className="rounded-xl border border-stone-200 bg-white">
          <button type="button" aria-expanded={skip} onClick={() => setSkip(!skip)} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm font-semibold text-stone-700">
            뜨지만 이번엔 뺀 것 {b.skip.length}개
            <ChevronDown size={16} className={"shrink-0 transition " + (skip ? "rotate-180" : "")} />
          </button>
          {skip && (
            <ul className="space-y-2 border-t border-stone-100 px-3 py-3 text-sm">
              {b.skip.map((x) => (
                <li key={x.name}>
                  <b className="text-stone-900">{x.name}</b> <span className="text-stone-600">{x.why}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {adding && <AddSheet it={adding} live={live} state={ss.state} online={online} onSaved={(list) => setSs({ state: "ready", items: list })} onClose={() => setAdding(null)} />}
    </section>
  );
}

export default function TrackerTrend({ pick, online }) {
  const t = pick?.trend;
  const b = pick?.buy;
  return (
    <>
      {t && ((t.up || []).length > 0 || (t.down || []).length > 0) && <Trend t={t} date={pick.date} />}
      {b && <BuyList b={b} online={online} />}
    </>
  );
}
