import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Star, PackageCheck, PackageSearch, PackageX } from "lucide-react";
import { loadKey, onSettingsChange } from "../lib/shoot";
import { dayTitle } from "../lib/journal";
import { stageName } from "../lib/sinsang";
import { won } from "../lib/sales";
import TrackerTrend from "./TrackerTrend";

/**
 * 사입 트래커 맨 위 '오늘 사입할 것 TOP 10' (2026-12-14 세원 "사입 TOP10 매일 자동으로 올려줘").
 * 사무실 PC poclo-cafe24/tracker_pick_daily.py 가 아침 보고(PocloReport 8:30) 끝에 settings 'tracker_pick_<날짜>' 에 둔다.
 *   top[] = 경쟁몰 BEST 에서 같이 뜨는 품목 묶음(12/13 사입 트래커 v3 — 몰 수·새로 들어온 몰·3일+ 버팀·날씨·가격대로 점수)
 *   묶음 안 items = 몰마다 하나, 일주일 뒤에도 그 몰 BEST 에 있을 확률(surv) 높은 순
 *   have = 우리 판매 중 비슷한 상품(30일 판매) · prep = 신상 관리 진행 중 · styles = 사진이 닮은 '같은 스타일'(하의·아우터만)
 * 보기만 한다 — 누르면 그 몰 상품 페이지.
 */

const OPEN_KEY = "poclo_trk_pick_open";
const readOpen = () => {
  try {
    return localStorage.getItem(OPEN_KEY) !== "0";
  } catch {
    return true;
  }
};
const man = (p) => (p ? `${(p / 10000).toFixed(1).replace(/\.0$/, "")}만 원` : "");
const pct = (x) => (x == null ? "—" : `${Math.round(x * 100)}%`);
const SEASON = { 1.2: ["한겨울 옷 수요 ↑", "bg-sky-50 text-sky-800"], 1.1: ["따뜻한 옷 계절", "bg-sky-50 text-sky-800"], 0.8: ["두꺼운 옷은 아직 이름", "bg-amber-50 text-amber-800"], 0.6: ["얇은 옷 — 철 지남", "bg-amber-50 text-amber-800"] };
const PRICE = { 0.85: ["가격대 높음", "bg-amber-50 text-amber-800"], 0.6: ["고가 — 같은 값 사입 어려움", "bg-amber-50 text-amber-800"] };
const catOf = (g) => (g.label || "").split(" ").pop() || "기타";
const hasOurs = (g) => (g.have || []).length > 0 || (g.prep || []).length > 0;

const Img = ({ src }) => (src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : null);

function Chip({ children, tone = "bg-stone-100 text-stone-700" }) {
  return <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap " + tone}>{children}</span>;
}

function Mini({ x }) {
  const s = x.surv ?? null;
  return (
    <a href={x.url} target="_blank" rel="noreferrer" className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-stone-200 bg-white transition hover:border-rose-300" title={x.name}>
      <div className="relative aspect-[3/4] bg-stone-100">
        <Img src={x.img} />
        {x.isNew && <span className="absolute top-1 left-1 rounded bg-rose-700 px-1 py-px text-[10px] font-bold text-white shadow-sm">NEW</span>}
        {x.streak >= 3 && <span className="absolute top-1 right-1 rounded bg-white/90 px-1 py-px text-[10px] font-semibold text-stone-700 shadow-sm">{x.streak}일째</span>}
      </div>
      <div className="flex flex-1 flex-col gap-0.5 p-1.5">
        <div className="truncate text-[10px] text-stone-500">
          {x.mall} {x.rank}위
        </div>
        <div className="line-clamp-2 min-h-[2.4em] text-[11px] leading-snug text-stone-800">{x.name || "이름 없음"}</div>
        <div className="mt-auto text-[11px] font-bold text-stone-900 tabular-nums">{x.price > 0 ? `${won(x.price)}원` : "—"}</div>
        {s != null && (
          <div className="mt-0.5" title="이 상품이 일주일 뒤에도 그 몰 BEST 에 있을 확률(지난 한 달 상품 1만여 개로 잰 값)">
            <div className="h-1 overflow-hidden rounded-full bg-stone-100">
              <div className={"h-full rounded-full " + (s >= 0.75 ? "bg-emerald-500" : s >= 0.55 ? "bg-amber-400" : "bg-stone-300")} style={{ width: `${Math.round(s * 100)}%` }} />
            </div>
            <div className="mt-0.5 text-[10px] text-stone-400 tabular-nums">7일 뒤 남을 확률 {pct(s)}</div>
          </div>
        )}
      </div>
    </a>
  );
}

function Ours({ g }) {
  const have = g.have || [];
  const prep = g.prep || [];
  if (!have.length && !prep.length)
    return (
      <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700">
        <PackageX size={14} /> 우리에게 없어요
      </div>
    );
  return (
    <div className="space-y-1 text-xs">
      {have.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-emerald-800">
          <PackageCheck size={14} className="shrink-0" />
          <span className="font-semibold">{g.key?.startsWith("v") ? "비슷한 우리 상품" : "우리에게 있음"}</span>
          {have.map((h) => (
            <span key={h.no} className="flex items-center gap-1 rounded-full bg-emerald-50 py-0.5 pr-2 pl-0.5">
              {h.img ? <img src={h.img} alt="" loading="lazy" className="h-5 w-5 rounded-full object-cover" /> : <span className="h-5 w-5 rounded-full bg-emerald-100" />}
              <span className="max-w-[12rem] truncate">{h.name}</span>
              <span className="text-emerald-600 tabular-nums">30일 {h.q30}장</span>
            </span>
          ))}
        </div>
      )}
      {prep.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-amber-800">
          <PackageSearch size={14} className="shrink-0" />
          <span className="font-semibold">신상 관리 진행 중</span>
          {prep.map((p) => (
            <span key={p.id} className="rounded-full bg-amber-50 px-2 py-0.5">
              <span className="max-w-[12rem] truncate">{p.name}</span> <span className="text-amber-600">· {stageName(p.stage)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Styles({ list }) {
  const [open, setOpen] = useState(false);
  if (!list?.length) return null;
  return (
    <div className="rounded-xl bg-stone-50 p-2">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-stone-700">
        <span className="flex items-center gap-1">
          <Star size={13} className="text-amber-500" /> 사진이 닮은 같은 스타일 {list.length}묶음
          <span className="font-normal text-stone-400">— 여러 몰이 거의 같은 옷을 BEST 에 올림</span>
        </span>
        <ChevronDown size={14} className={"shrink-0 transition " + (open ? "rotate-180" : "")} />
      </button>
      {open && (
        <div className="mt-2 space-y-3">
          {list.map((st) => (
            <div key={st.gid} className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-stone-800">{st.label || st.keyLabel}</span>
                <Chip>{st.malls}곳 BEST</Chip>
                {st.price > 0 && <Chip>보통 {man(st.price)}</Chip>}
                {(st.ours || []).length > 0 ? <Chip tone="bg-emerald-50 text-emerald-800">비슷한 우리 상품 {st.ours.map((o) => o.name).join(", ")}</Chip> : <Chip tone="bg-rose-50 text-rose-700">우리에게 없음</Chip>}
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {(st.items || []).slice(0, 6).map((x) => (
                  <Mini key={`${x.host}-${x.id}`} x={x} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Card({ g, n }) {
  const season = SEASON[g.season];
  const price = PRICE[g.priceFit];
  return (
    <article className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-3 sm:p-4">
      <div className="flex items-start gap-3">
        <span className={"flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base font-black tabular-nums " + (n <= 3 ? "bg-rose-700 text-white" : "bg-stone-900 text-white")}>{n}</span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h4 className="text-base leading-tight font-bold text-stone-900">{g.label || g.key}</h4>
          <div className="flex flex-wrap gap-1">
            <Chip tone="bg-stone-900 text-white">{g.malls}곳 BEST</Chip>
            {g.newMalls > 0 && <Chip tone="bg-rose-50 text-rose-700">새로 {g.newMalls}곳</Chip>}
            {g.d7 > 0 && <Chip tone="bg-emerald-50 text-emerald-800">7일 새 +{g.d7}곳</Chip>}
            {g.hold > 0 && <Chip>{g.hold}곳 3일+ 버팀</Chip>}
            {g.price > 0 && <Chip>보통 {man(g.price)}</Chip>}
            {season && <Chip tone={season[1]}>{season[0]}</Chip>}
            {price && <Chip tone={price[1]}>{price[0]}</Chip>}
            {g.made > 0 && <Chip tone="bg-indigo-50 text-indigo-700">자체 제작 {g.made}개 뺌</Chip>}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {(g.items || []).slice(0, 6).map((x) => (
          <Mini key={`${x.host}-${x.id}`} x={x} />
        ))}
      </div>
      <Ours g={g} />
      <Styles list={g.styles} />
    </article>
  );
}

export default function TrackerPick({ online, day }) {
  const [days, setDays] = useState([]);
  const [data, setData] = useState({ day: "", pick: undefined });
  const [open, setOpenState] = useState(readOpen);
  const [only, setOnly] = useState("");
  const [cat, setCat] = useState("");
  const [fresh, setFresh] = useState(false);

  const setOpen = (v) => {
    setOpenState(v);
    try {
      localStorage.setItem(OPEN_KEY, v ? "1" : "0");
    } catch {
      /* 무시 */
    }
  };
  const loadDays = useCallback(async () => {
    try {
      setDays((await loadKey("tracker_pick_days", online, { items: [] })).items || []);
    } catch {
      setDays([]);
    }
  }, [online]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    loadDays();
    return onSettingsChange((k) => (k === "tracker_pick_days" ? loadDays() : null));
  }, [loadDays]);

  // 보고 있는 날 TOP 10 이 없으면(12/14 전) 가장 가까운 지난 날 것
  // 사입 트래커에 고른 날이 아직 없으면(처음 불러오는 중·이 기기 저장) 가장 최근 TOP 10
  const sortedDays = useMemo(() => [...days].sort().reverse(), [days]);
  const want = useMemo(() => {
    if (!sortedDays.length) return "";
    if (!day) return sortedDays[0];
    if (sortedDays.includes(day)) return day;
    return sortedDays.find((d) => d <= day) || "";
  }, [day, sortedDays]);

  useEffect(() => {
    if (!want) return;
    let alive = true;
    loadKey(`tracker_pick_${want}`, online, null)
      .then((p) => alive && setData({ day: want, pick: p }))
      .catch(() => alive && setData({ day: want, pick: null }));
    return () => {
      alive = false;
    };
  }, [want, online]);

  const pick = data.day === want ? data.pick : undefined;
  const top = pick?.top || [];
  const cats = [...new Set(top.map(catOf))];
  const shown = top.map((g, i) => ({ g, n: i + 1 })).filter(({ g }) => (only !== "none" || !hasOurs(g)) && (!cat || catOf(g) === cat));
  const bt = pick?.backtest;

  return (
    <>
      {/* 12/23 세원 "트렌드를 먼저 분석하고 어떤 제품을 소싱하면 좋을지" — 두 칸이 있는 날만 */}
      <TrackerTrend pick={pick} online={online} />
      <section className="space-y-3 rounded-2xl border-2 border-stone-900 bg-stone-50/60 p-3 sm:p-4">
        <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-start justify-between gap-2 text-left">
          <span>
            <span className="block text-lg font-bold text-stone-900">오늘 사입할 것 TOP 10</span>
            <span className="mt-0.5 block text-xs text-stone-500">
              {pick
                ? `${dayTitle(pick.date)} 아침 · 경쟁몰 BEST 에서 여러 곳이 같이 올린 품목${pick.temp7 != null ? ` · 다음 7일 서울 평균 ${pick.temp7}°C` : ""}${want !== day && day ? ` · ${dayTitle(day)} 것은 없어서 가장 가까운 날` : ""}`
                : "매일 아침 사무실 PC 가 경쟁몰 BEST 를 모은 뒤 골라요"}
            </span>
          </span>
          <ChevronDown size={18} className={"mt-1 shrink-0 text-stone-500 transition " + (open ? "rotate-180" : "")} />
        </button>

        {open && (
          <>
            {pick === undefined && <p className="py-6 text-center text-sm text-stone-400">{want ? "불러오는 중…" : sortedDays.length ? `${dayTitle(day)} 에는 TOP 10 이 없어요 — ${dayTitle(sortedDays[sortedDays.length - 1])}부터 매일 있어요.` : "아직 고른 날이 없어요 — 내일 아침부터 매일 들어와요."}</p>}
            {pick === null && <p className="rounded-lg bg-white px-3 py-3 text-sm text-stone-500">이 날은 TOP 10 이 없어요. 매일 아침 8시 30분쯤 사무실 PC 가 골라 올려요{online ? "." : " (공유 장부로 로그인해야 보여요)."}</p>}
            {pick && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex rounded-full bg-stone-200/70 p-0.5">
                    {[
                      ["", "전체"],
                      ["none", "우리에게 없는 것만"],
                    ].map(([k, t]) => (
                      <button key={k || "all"} type="button" onClick={() => setOnly(k)} className={"rounded-full px-3 py-1.5 text-xs font-semibold " + (only === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
                        {t} <span className="font-normal opacity-60">{k ? top.filter((g) => !hasOurs(g)).length : top.length}</span>
                      </button>
                    ))}
                  </div>
                  {cats.length > 1 && (
                    <select value={cat} onChange={(e) => setCat(e.target.value)} className="rounded-full border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-600">
                      <option value="">모든 품목</option>
                      {cats.map((c) => (
                        <option key={c} value={c}>
                          {c} {top.filter((g) => catOf(g) === c).length}
                        </option>
                      ))}
                    </select>
                  )}
                  {!pick.photo && <span className="text-[11px] text-amber-700">오늘은 사진 묶음 없이 이름으로만 묶었어요</span>}
                </div>

                {shown.length ? (
                  <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                    {shown.map(({ g, n }) => (
                      <Card key={g.key} g={g} n={n} />
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-white px-3 py-3 text-sm text-stone-500">고른 조건에 맞는 묶음이 없어요.</p>
                )}

                {(pick.fresh || []).length > 0 && (
                  <div className="rounded-2xl border border-stone-200 bg-white p-3">
                    <button type="button" onClick={() => setFresh(!fresh)} className="flex w-full items-center justify-between gap-2 text-left text-sm font-bold text-stone-900">
                      <span>
                        오늘 새로 뜬 것 <span className="font-normal text-stone-400">{pick.fresh.length} · TOP 10 밖이지만 2곳 이상에 새로 들어옴</span>
                      </span>
                      <ChevronDown size={15} className={"shrink-0 transition " + (fresh ? "rotate-180" : "")} />
                    </button>
                    {fresh && (
                      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
                        {pick.fresh.map((g) => (
                          <Card key={g.key} g={g} n="·" />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <p className="text-[11px] leading-relaxed text-stone-500">
                  {bt?.ours?.hit != null && (
                    <>
                      지난 {bt.days}일을 되돌려 보면 이 방식으로 고른 TOP 10 중 <b className="text-stone-700">{pct(bt.ours.hit)}</b>가 4~7일 뒤에도 BEST 몰 수를 지켰어요(몰 수만으로 고르면 {pct(bt.pop?.hit)} · 전체 평균 {pct(bt.all?.hit)}).{" "}
                    </>
                  )}
                  점수 = 같이 올린 몰 수·새로 들어온 몰·3일 넘게 버틴 몰 + 날씨·가격대. 자체 제작(MADE) 상품은 뺐어요.
                  {(pick.notes || []).length > 0 && <span className="text-amber-700"> · {pick.notes.join(" · ")}</span>}
                </p>
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}
