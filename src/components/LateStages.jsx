import { useState } from "react";
import { AlertTriangle, Check, ChevronDown, Copy, MessageSquareText, Truck, X } from "lucide-react";
import { orderAdminUrl, when } from "../lib/cs";
import { md, plainName, SECOND_DAYS, NOTICE_DAYS, BOARD_DAYS } from "../lib/late";
import { watchHit } from "../lib/supplyWatch";
import { VendorChip, VendorFix } from "./InboundVendor";
import { DraftLine, VerdictChip } from "./LateShip";
import { isNpay } from "../lib/lateDraft";

/**
 * CS 관리 › 늦는 주문 — 단계별 보기 (12/4 세원 "가독성이 떨어지고 한눈에 안 보인다", 포클로_방향성 창 전달 · lib/late.js lateStages 머리말).
 * 위에서 아래로 할 일 순서: 네이버 발송기한 급한 것(빨간 줄) → 오늘 1차 문자 → 2차 문자 → 안내함·입고 대기(접힘).
 * 칸 안은 늦는 상품(상품+색)마다 묶고 머리에 입고 예정일 — 오래됐거나 지난 값이면 '입고일 확인 필요'(날짜를 지어내지 않음).
 * 12/7 묶음 머리 거래처 단추 — 입고 예정과 같은 거래처 고치기(모든 색 / 이 색만, LateOrders 의 vend).
 * 12/23 ship = 이지어드민 재고를 나눠 준 결과(lib/shipToday)와 저절로 만든 초안(lib/lateDraft) — 주문마다 판정 칩 · 보낼 주문 체크. 전부 나가는 주문은 '안내 필요 없음'으로 접는다.
 * 보내기는 여기서 안 한다: [안내 초안](세원 틀) → 복사해 세원이 보내고 '보냈어요' · 네이버페이는 아래 '네이버페이 발송지연' 칸에서 세원 [처리].
 */

const WD = ["일", "월", "화", "수", "목", "금", "토"];
const dayLabel = (d) => {
  const x = new Date(`${d}T00:00:00`);
  return Number.isNaN(x.getTime()) ? d : `${x.getMonth() + 1}/${x.getDate()} (${WD[x.getDay()]})`;
};
const hm = (iso) => {
  const d = new Date(iso || "");
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const PLACE_TONE = { 카페24: "bg-sky-50 text-sky-800 ring-sky-200", 네이버페이: "bg-green-50 text-green-800 ring-green-200", 톡체크아웃: "bg-yellow-50 text-yellow-900 ring-yellow-200" };
const goNpay = () => document.getElementById("npay-delay")?.scrollIntoView({ behavior: "smooth", block: "start" }); // 주소 #… 로 가면 App 이 화면을 바꿔서 스크롤로만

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

const STAGES = [
  {
    key: "first",
    title: "오늘 1차 문자",
    hint: `결제 다음 날부터 평일 ${NOTICE_DAYS}일↑ · 아직 안내 안 함 — 되는 상품이 있으면 [먼저 보내기](합포 제외 뒤 문구 ①), 없으면 문구 ②`,
    dot: "bg-rose-600",
    head: "text-rose-900",
    box: "border-rose-200",
    band: "bg-rose-50",
  },
  {
    key: "second",
    title: "2차 문자",
    hint: `1차에 적은 날(입고일)이 지나도 출고 전 · 1차에 날짜가 없었으면 1차 뒤 ${SECOND_DAYS}일 — 문구 ③`,
    dot: "bg-orange-500",
    head: "text-orange-900",
    box: "border-orange-200",
    band: "bg-orange-50",
  },
  {
    key: "rest",
    title: "안내함 · 입고 대기",
    hint: `안내했고 아직 2차 때가 아님 · 보낼 예정 · 리오더 안내를 보고 산 주문(꼬리표에 적힌 날 전, 날짜 없으면 결제 후 ${BOARD_DAYS}일) · 아직 평일 2일째`,
    dot: "bg-stone-400",
    head: "text-stone-700",
    box: "border-stone-200",
    band: "bg-stone-50",
  },
];

export default function LateStages({ stages, urgent = [], onDraft, openCard, dropManual, watch = [], vend = null, ship = null }) {
  const [restOpen, setRestOpen] = useState(false);
  const [goOpen, setGoOpen] = useState({}); // 단계마다 '안내 필요 없음' 펼침
  const known = !!ship?.plan?.known;
  // 12/4 '먼저 보낼 수 있는 주문'(넥스트팩 재고가 있는 상품 + 늦는 상품이 섞인 1차 주문)만 보기
  const [onlySplit, setOnlySplit] = useState(false);
  const canSplit = (x) => x.ready?.length > 0 && x.wait?.length > 0;
  const splitN = (stages.first || []).reduce((n, g) => n + g.rows.filter(canSplit).length, 0);
  return (
    <div className="space-y-3 px-3 pb-4 sm:px-4">
      <p className="text-[11px] leading-relaxed text-stone-500">
        <b className="font-semibold text-stone-700">기준(12/4 세원 확정)</b> · 1차 = 결제 다음 날부터 평일 {NOTICE_DAYS}일↑이고 아직 안내 안 함(리오더 꼬리표 주문은 적힌 날이 지나면) · 2차 = 1차에 적은 날이 지나도 출고 전(날짜 없었으면 1차 뒤 {SECOND_DAYS}일) · 입고일은 ERP 입고 예정 — 비었거나 지났으면 보내기 막힘 ·
        안내함 = 지연 문자 · '보냈어요' 기록 · 네이버 발송지연 처리 · 늦어짐 얘기 CS 답. 
      </p>
      {urgent.length > 0 && <UrgentNpay list={urgent} />}
      {STAGES.map((s) => {
        const all = stages[s.key] || [];
        // 재고를 다 받은 주문은 안내가 필요 없다 — 따로 접어 둔다(늦는 상품이 없는 묶음 = line 없음)
        const goGroup = known && s.key !== "rest" ? all.find((g) => !g.line) : null;
        const list = goGroup ? all.filter((g) => g !== goGroup) : all;
        const groups = s.key === "first" && onlySplit ? list.map((g) => ({ ...g, rows: g.rows.filter(canSplit) })).filter((g) => g.rows.length) : list;
        const n = stages.counts?.[s.key] || 0;
        const fold = s.key === "rest";
        const open = !fold || restOpen || !!ship?.filtered; // 거르는 중이면 접힌 칸도 펼친다
        const goRows = goGroup && (goOpen[s.key] || (ship.filtered && !groups.length));
        return (
          <section key={s.key} className={"overflow-hidden rounded-2xl border " + s.box}>
            <button
              type="button"
              onClick={fold ? () => setRestOpen(!restOpen) : undefined}
              className={"flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 px-4 py-2.5 text-left " + s.band + (fold ? " hover:bg-stone-100" : " cursor-default")}
              aria-expanded={fold ? open : undefined}
            >
              <span className={"h-2.5 w-2.5 shrink-0 rounded-full " + s.dot} />
              <span className={"text-sm font-bold " + s.head}>{s.title}</span>
              <span className={"text-sm font-bold tabular-nums " + s.head}>{n}건</span>
              {groups.length > 0 && <span className="text-xs text-stone-500">· 상품 {groups.length}가지</span>}
              {s.key === "first" && splitN > 0 && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={() => setOnlySplit(!onlySplit)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOnlySplit(!onlySplit)}
                  aria-pressed={onlySplit}
                  className={"cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-bold " + (onlySplit ? "bg-emerald-700 text-white" : "bg-emerald-100 text-emerald-800 hover:bg-emerald-200")}
                >
                  먼저 보낼 수 있는 주문 {splitN}
                </span>
              )}
              {fold && <ChevronDown size={15} className={"ml-auto text-stone-400 transition-transform " + (open ? "rotate-180" : "")} />}
              <span className="w-full pl-[18px] text-[11px] text-stone-500">{s.hint}</span>
            </button>
            {open &&
              (groups.length ? (
                <div className="space-y-2.5 bg-white p-2.5 sm:p-3">
                  {groups.map((g) => (
                    <Group key={g.key} g={g} stage={s.key} onDraft={onDraft} openCard={openCard} dropManual={dropManual} watch={watch} vend={vend} ship={ship} />
                  ))}
                </div>
              ) : goGroup ? null : (
                <p className="bg-white px-4 py-3 text-sm text-stone-500">{ship?.filtered ? "여기에 해당하는 주문이 없어요." : s.key === "first" ? "오늘 1차로 보낼 주문이 없어요." : s.key === "second" ? "2차로 보낼 주문이 없어요." : "없어요."}</p>
              ))}
            {goGroup && (
              <div className="border-t border-stone-100 bg-white">
                <button type="button" aria-expanded={!!goRows} onClick={() => setGoOpen((v) => ({ ...v, [s.key]: !goRows }))} className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-sm text-stone-600 hover:bg-stone-50">
                  <Check size={14} className="shrink-0 text-emerald-700" />
                  <span>
                    안내 필요 없음 · {ship.plan.isToday ? "오늘 나감" : "다음 출고일에 나감"} <b className="tabular-nums">{goGroup.rows.length}건</b>
                  </span>
                  <ChevronDown size={14} className={"ml-auto shrink-0 " + (goRows ? "rotate-180" : "")} />
                </button>
                {goRows && (
                  <ul className="divide-y divide-stone-100 border-t border-stone-100">
                    {goGroup.rows.map((x) => (
                      <Row key={x.id} x={x} stage={s.key} onDraft={(o = {}) => onDraft({ row: x, ...o })} openCard={openCard} dropManual={dropManual} watch={watch} ship={ship} />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** 네이버페이센터 발송기한 지남·오늘·내일 — 맨 위 빨간 줄 (처리는 아래 '네이버페이 발송지연' 칸에서 세원 [처리]) */
function UrgentNpay({ list }) {
  return (
    <section role="alert" className="rounded-2xl border-2 border-rose-300 bg-rose-50 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle size={15} className="shrink-0 text-rose-700" />
        <b className="text-sm text-rose-900">네이버 발송기한 지남·오늘·내일 {list.length}건</b>
        <span className="text-xs text-rose-800">발송지연 안내를 안 걸면 기한을 넘겨요</span>
        <button type="button" onClick={goNpay} className="ml-auto flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800">
          <Truck size={12} /> 발송지연 칸에서 처리
        </button>
      </div>
      <ul className="mt-2 space-y-1">
        {list.map((n) => (
          <li key={n.id} className="flex flex-wrap items-baseline gap-x-2 text-sm text-rose-950">
            <span className="w-24 shrink-0 font-bold tabular-nums text-rose-700">
              {md(n.deadline)} {n.dday < 0 ? `${-n.dday}일 지남` : n.dday === 0 ? "오늘" : "내일"}
            </span>
            <span className="min-w-0">
              {String(n.product || "").replace(/^\s*(\[[^\]]*\]\s*)+/, "").replace(/\s*\(\d+\s*co[^)]*\)?\s*$/i, "")} <span className="text-rose-800/80">{n.option}</span>
            </span>
            <span className="text-xs text-rose-800/70">
              {n.buyer} · 결제 {String(n.paidAt || "").slice(5, 10).replace(".", "/")}
              {n.status === "error" ? " · 지난번 처리 실패" : ""}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Group({ g, stage, onDraft, openCard, dropManual, watch, vend, ship }) {
  const [copied, setCopied] = useState(false);
  const [vOpen, setVOpen] = useState(false);
  const vl = vend?.lineOf(g) || null; // 입고 예정 줄(같은 상품+색) — 거래처·고친 거래처
  const e = g.line?.eta;
  const sched = e ? e.sched || (e.tone === "ok" ? "" : e.label) : "";
  // 묶음 초안은 문자라 네이버페이 주문은 빼고 센다(12/20 세원 — 네이버는 발송지연만)
  const sms = g.rows.filter((x) => !isNpay(x));
  const canDraft = sms.length > 1 && (stage !== "rest" || sms.some((x) => ["need", "watch", "board"].includes(x.state) || x.stale));
  const able = g.rows.filter((x) => ship?.draftOf(x.id)?.block?.length === 0).map((x) => x.id); // 보낼 수 있는 초안
  const allOn = able.length > 0 && able.every((id) => ship.on(id));
  const copyIds = async () => {
    const ok = await copyText(g.rows.map((x) => x.id).join(String.fromCharCode(10)));
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="rounded-xl border border-stone-200">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5 border-b border-stone-100 px-3 py-2">
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-bold text-stone-900">{g.name}</span>
            {g.color && <span className="rounded bg-stone-800 px-1.5 py-px text-[11px] font-semibold text-white">{g.color}</span>}
            <span className="text-xs font-semibold text-stone-500 tabular-nums">주문 {g.rows.length}건</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            {g.line && e?.row?.status !== "now" && (
              <span className="text-stone-600">
                입고 예정 <b className={"font-semibold " + (e?.check ? "text-stone-500 line-through decoration-stone-300" : "text-stone-900")}>{sched || (e?.row ? "적힌 날 없음" : "모름")}</b>
              </span>
            )}
            {vl && <VendorChip line={vl} open={vOpen} onClick={() => setVOpen((v) => !v)} />}
            {e?.est && !e.check && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-900 ring-1 ring-amber-200" title="세원이 정한 날이 아니라 SO+ 발주·장끼로 짐작한 날 — 입고 예정 탭에서 고쳐요">
                추정{e.row?.why ? ` · ${e.row.why}` : ""}
              </span>
            )}
            {e?.short > 0 && e?.row?.status !== "now" && <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">넥스트팩 {e.short}장 모자람</span>}
            {e?.check && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                <AlertTriangle size={11} /> 입고일 확인 필요 · {e.check}
              </span>
            )}
            {g.tags.length > 0 && <span className="text-stone-500">상품명 꼬리표: {g.tags.join(" / ")}</span>}
            {(() => {
              const w = g.line ? watchHit(watch, { ours: g.line.full || g.line.n }) : null; // 12/4 품절·대체 확인할 상품
              return w ? <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">⚠ {w.note}</span> : null;
            })()}
          </div>
        </div>
        <div className="flex max-w-full flex-wrap gap-1.5">
          {able.length > 1 && (
            <button type="button" aria-pressed={allOn} onClick={() => ship.pickMany(able, !allOn)} className="rounded-lg border border-stone-200 px-2 py-1 text-xs font-semibold text-stone-600 hover:border-stone-300">
              {allOn ? "모두 풀기" : `${able.length}건 고르기`}
            </button>
          )}
          <button type="button" onClick={copyIds} className="flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-xs font-semibold text-stone-600 hover:border-stone-300" title="카페24 문자 보낼 때 주문번호를 한 번에">
            {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "복사했어요" : `주문번호 ${g.rows.length}개 복사`}
          </button>
          {canDraft && (
            <button type="button" onClick={() => onDraft({ group: g })} className="flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50">
              <MessageSquareText size={12} /> 묶음 초안
            </button>
          )}
        </div>
      </div>
      {vOpen && vl && (
        <div className="border-b border-stone-100 px-3 pb-2">
          <VendorFix
            targets={[vl]}
            vendors={vend.vendors}
            tx={vend.tx}
            busy={vend.busy}
            onSave={(scope, v) => vend.save([vl], scope, v).then(() => setVOpen(false))}
            onReset={() => vend.reset([vl]).then(() => setVOpen(false))}
            onClose={() => setVOpen(false)}
          />
        </div>
      )}
      <ul className="divide-y divide-stone-100">
        {g.rows.map((x) => (
          <Row key={x.id} x={x} stage={stage} onDraft={(o = {}) => onDraft({ row: x, ...o })} openCard={openCard} dropManual={dropManual} watch={watch} ship={ship} />
        ))}
      </ul>
    </div>
  );
}

function RestChip({ x }) {
  // 12/23 네이버페이 '카페24 문자 기록 없음' 칩은 뺌 — 12/20 세원부터 네이버는 발송지연(톡톡)만, 카페24 문자는 안 보낸다
  if (x.state === "done")
    return (
      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800" title={x.notice.note}>
        {x.notice.by === "ERP 보내기" ? `${md(x.notice.on)} ${hm(x.notice.on)} 문자 보냄` : `${x.notice.via} ${md(x.notice.on)} 안내함`}
      </span>
    );
  if (x.state === "planned") return <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">{x.planned.via} · {x.planned.note}</span>;
  if (x.state === "board") return <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-600" title="상품명 리오더 꼬리표(순차 출고)를 보고 산 주문 — 세원 11/11">리오더 안내 보고 주문 · {md(x.boardUntil)} 지나면 1차</span>;
  return <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-600">아직 평일 {x.days}일째</span>;
}

/** 못 나가는 상품 뒤 글 — '입고 12/28, 앞에 3장' (1+1 이면 모자란 색도) */
function lackText(l) {
  const e = l.eta;
  const day = e.inDay ? (e.inPast ? "입고일 지남" : `입고 ${e.inDay}${e.est ? " 추정" : ""}`) : "입고일 모름";
  const who = l.go?.opts.length > 1 || l.o.includes("1+1") ? `${l.go.short.map((o) => o.color).filter(Boolean).join("·")} ` : "";
  return `${who}${day}${l.go?.ahead ? `, 앞에 ${l.go.ahead}장` : ""}`;
}

function Row({ x, stage, onDraft, openCard, dropManual, watch = [], ship = null }) {
  const [open, setOpen] = useState(false);
  const np = x.np;
  const naver = isNpay(x);
  const plan = ship?.plan;
  const known = !!x.ship && x.ship.verdict !== "unknown";
  const d = ship?.draftOf(x.id) || null;
  const pickable = !!d && !d.skip && !d.block.length;
  const npayTodo = naver && (np ? !np.done && !np.sched : stage !== "rest");
  const contacts = x.contacts.filter((c) => c.kind !== "room");
  const canDraft = !naver && (stage !== "rest" || ["need", "watch", "board"].includes(x.state) || !!x.stale); // 네이버페이는 문자를 만들지 않는다
  const shipped = x.lines.filter((l) => l.ship);
  return (
    <li className="px-3 py-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        {pickable && <input type="checkbox" checked={ship.on(x.id)} onChange={() => ship.pick(x.id)} aria-label={`${x.id} 안내 문자 보낼 주문`} className="mt-0.5 h-5 w-5 shrink-0 accent-rose-700" />}
        <div className="min-w-0 flex-1 space-y-1">
          {/* 주문 */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
            <span className="font-semibold text-stone-900 tabular-nums">{dayLabel(x.payDay)}</span>
            <span className={"text-xs font-semibold tabular-nums " + (stage === "first" ? "text-rose-700" : stage === "second" ? "text-orange-700" : "text-stone-500")}>
              {stage === "rest" ? `평일 ${x.days}일째` : x.stageWhy}
            </span>
            <span className="text-xs text-stone-600">
              {x.name || "손님"}
              {x.tel4 ? ` · ${x.tel4}` : ""}
            </span>
            <a href={orderAdminUrl(x.id)} target="_blank" rel="noreferrer" className="font-mono text-[11px] text-stone-400 hover:text-rose-700 hover:underline">
              {x.id}
            </a>
            <span className={"rounded-md px-1.5 py-px text-[11px] font-semibold ring-1 ring-inset " + (PLACE_TONE[x.place] || PLACE_TONE.카페24)}>{x.place === "네이버페이" ? "네이버" : x.place}</span>
            {known && <VerdictChip ship={x.ship} plan={plan} />}
            {np &&
              (np.done ? (
                <span className="text-[11px] text-emerald-700">발송지연 처리함</span>
              ) : np.deadline ? (
                <span className={"text-[11px] font-bold tabular-nums " + (np.dday <= 1 ? "text-rose-700" : "text-stone-600")}>
                  기한 {md(np.deadline)} {np.dday < 0 ? `${-np.dday}일 지남` : np.dday === 0 ? "오늘" : `D-${np.dday}`}
                  {np.queued ? " · 처리 맡김" : np.sched ? ` · ${md(np.sched)} 처리 예약` : ""}
                </span>
              ) : null)}
          </div>
          {/* 상품 — 먼저 보낼 수 있는 것 / 늦는 것 */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {x.ready.length > 0 && (
              <span className="flex flex-wrap items-center gap-1">
                <span className="font-semibold text-emerald-700">{known ? "나감" : "먼저 보낼 수 있음"}</span>
                {x.ready.map((l, i) => (
                  <span key={i} className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-900 ring-1 ring-emerald-200 ring-inset">
                    {plainName(l.n)} {l.o && <b className="font-semibold">{l.o.split(",")[0]}</b>}
                    {l.q > 1 ? ` ×${l.q}` : ""}
                  </span>
                ))}
              </span>
            )}
            {x.wait.length > 0 && (
              <span className="flex flex-wrap items-center gap-1">
                <span className="font-semibold text-rose-700">{known ? "못 나감" : "늦는 상품"}</span>
                {x.wait.map((l, i) => (
                  <span key={i} className={"rounded-md px-1.5 py-0.5 ring-1 ring-inset " + (x.lead && l === x.lead ? "bg-rose-50 text-rose-900 ring-rose-200" : "bg-white text-stone-700 ring-stone-200")} title={l.eta.check || l.eta.label}>
                    {plainName(l.n)} {l.o && <b className="font-semibold">{l.o.split(",")[0]}</b>}
                    {l.q > 1 ? ` ×${l.q}` : ""}
                    {l.go ? <span className="ml-1 text-[11px] text-stone-500 tabular-nums">({lackText(l)})</span> : l !== x.lead && <span className="ml-1 text-[10px] text-stone-500">{l.eta.check ? "입고일 확인 필요" : l.eta.sched || l.eta.label}</span>}
                  </span>
                ))}
              </span>
            )}
            {shipped.length > 0 && <span className="text-stone-400">출고됨 {shipped.map((l) => plainName(l.n)).join(", ")}</span>}
          </div>
          {(() => {
            // 12/4 품절·대체 확인할 상품이 이 주문에 있으면(묶음 대표 상품이 아니어도)
            const hits = [...new Map(x.lines.filter((l) => !l.ship).map((l) => [l, watchHit(watch, { ours: l.full || l.n })]).filter(([, w]) => w).map(([l, w]) => [w.id, `${plainName(l.n)} — ${w.note}`])).values()];
            return hits.length ? <div className="w-fit rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">⚠ {hits.join(" · ")}</div> : null;
          })()}
          {/* 안내 */}
          <div className="flex flex-wrap items-center gap-1.5">
            {d && <DraftLine x={x} d={d} plan={plan} />}
            {stage === "second" && x.firstNotice && (
              <span className="text-[11px] text-stone-600">
                1차 <b className="font-semibold">{x.firstNotice.via}</b> {md(x.firstNotice.on)}
                {x.promised ? ` · 그때 적은 출고 예정 ${md(x.promised)}` : ""}
              </span>
            )}
            {stage === "rest" && <RestChip x={x} />}
            {x.open.length > 0 && (
              <button type="button" onClick={() => openCard?.(x.open[0].csId)} className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100">
                답할 문의 있음 →
              </button>
            )}
            {contacts.length > 0 && (
              <button type="button" onClick={() => setOpen(!open)} className="text-[11px] text-stone-400 hover:text-stone-700">
                {open ? "접기" : `연락 기록 ${contacts.length}`}
              </button>
            )}
          </div>
        </div>
        {/* 버튼 */}
        <div className="flex shrink-0 flex-col items-end gap-1 max-sm:w-full max-sm:flex-row max-sm:justify-end">
          {npayTodo && (
            <button type="button" onClick={goNpay} className="flex items-center gap-1 rounded-lg border border-green-300 px-2.5 py-1.5 text-xs font-semibold text-green-800 hover:bg-green-50">
              <Truck size={12} /> 발송지연 칸
            </button>
          )}
          {stage === "first" && !naver && x.ready.length > 0 && x.wait.length > 0 && (
            <button type="button" onClick={() => onDraft({ split: true })} title="되는 상품 먼저 — 이지어드민 합포 제외(세원·지원) 뒤 문구 ① 보내기" className="flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800">
              <Truck size={12} /> 먼저 보내기
            </button>
          )}
          {canDraft && (
            <button
              type="button"
              onClick={() => onDraft()}
              className={"flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold " + (stage === "rest" || d?.skip ? "border border-stone-200 text-stone-600 hover:border-rose-300" : ship ? "border border-rose-200 text-rose-700 hover:bg-rose-50" : "bg-rose-700 text-white hover:bg-rose-800")}
            >
              <MessageSquareText size={12} /> 안내 초안
            </button>
          )}
        </div>
      </div>
      {open && (
        <ul className="mt-2 space-y-1 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-600">
          {contacts.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-2">
              <span className="font-semibold text-stone-800">{c.via}</span>
              <span className="tabular-nums">{c.on ? when(c.on) : ""}</span>
              <span className="min-w-0 truncate text-stone-500">{c.note}</span>
              <span className="text-[10px] text-stone-400">{{ notice: "안내", planned: "보낼 예정", other: "다른 얘기", open: "답할 문의" }[c.kind] || ""}</span>
              {c.csId && (
                <button type="button" onClick={() => openCard?.(c.csId)} className="text-rose-700 hover:underline">
                  카드 보기
                </button>
              )}
              {c.mid && c.by === "ERP" && (
                <button type="button" onClick={() => dropManual(c.mid)} className="text-stone-400 hover:text-rose-700" aria-label="기록 지우기">
                  <X size={11} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
