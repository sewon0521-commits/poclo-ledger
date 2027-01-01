import { useContext, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import MoreCards, { useLimit } from "./MoreCards";
import { Plus, Search, Loader2, ImagePlus, Link2, Trash2, Check, ExternalLink, PackageCheck, Undo2, MousePointerClick, Send, AlertTriangle, X, Pencil, MessageCircle, Copy, CalendarPlus, Ruler, ChevronRight, Star } from "lucide-react";
import { FIELD, md, won, upsert, remove, putPhoto, loadKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { starsOf, starLabel } from "../lib/lookStars";
import { MeasureBox, MeasureSheet, WearBox } from "./MeasureBox";
import { filled, wearSummary } from "../lib/measure";
import { MODELS, modelsOf, sortModels, suggestModel, sourcedOf, STAGES, CHANNELS, RETURN_DAYS, shootsOf, withShoots, extendDays, extendText, fabricAsk, fabricText, stageName, normalize, closed, dueOf, daysLeft, dueLabel, paidLabel, moveTo, bookmarklet, cleanName, vendorName, findVendor, vendorFill, contactLines, contactOf, MSG_SLOT, requestText, askName, friendName, REFUSE_REASONS, refusalText, refusalsOf, buyAmount, changedOf, backTo, backToName, photosOf, roundLine } from "../lib/sinsang";
import { descOf } from "../lib/shootDesc";
import { dayKey, shiftDay, dayTitle } from "../lib/journal";
import { newId } from "../lib/id";
import { Sheet, SheetHead, Chips, Photo } from "./ShootBits";
import VendorPicker from "./VendorPicker";
import VendorEditor from "./VendorEditor";
import PriceBox from "./PriceBox";
import { SlideViewer } from "./ContentBits";
import { PricingCtx, priceSummary, pricingRowOf, pricingChange, toNum } from "../lib/priceKit";
import { needsSinma } from "../lib/sinmaPick";

/**
 * 신상 관리 — 상품 한 장이 요청 → 입고·픽 → 촬영 → 등록 → 업데이트 완료로 옮겨 다닌다 (lib/sinsang.js 머리말).
 * 노션에서는 단계마다 다른 쪽을 열어 같은 상품을 다시 찾았다. 여기서는 탭만 바꾸고, 다음 단계로 넘기는 단추가 카드에 바로 있다.
 * 반납 기한(입고일 + 14일)은 저절로 계산해 어느 단계에서든 카드에 보여 주고, '반납·결제 예정' 탭에 날짜순으로 모은다.
 * 결제와 반납은 같이 된다(일부만 결제하고 나머지는 반납). 반납하면 '반납 완료' 탭으로 간다.
 */

const who = () => {
  try {
    return { sewon: "세원", jiwon: "지원" }[localStorage.getItem("poclo_journal_me")] || "";
  } catch {
    return "";
  }
};

// 요청 탭 모아보기 — 'neither' 는 요청함·픽업 요청 둘 다 안 켠 것 (10/14)
// 같은 거래처 — 돈 › 거래처와 이어져 있으면 그 id, 아니면 이름(띄어쓰기·대소문자 무시) (10/15)
const mateKey = (x) => x.vendorId || String(x.vendor || "").replace(/\s+/g, "").toLowerCase();
// 11/12 세원 "요청함 모아보기 → 요청함만 모아보기, 누르면 요청함만 누른 것만" — 'asked' 는 요청함은 켜고 픽업 요청은 안 켠 것
const reqHit = (x, k) => (k === "neither" ? !x.asked && !x.pickup : k === "asked" ? !!x.asked && !x.pickup : !!x[k]);

const srcOf = (x, urls) => urls[x.photo] || x.photoUrl || "";
const list = (s) =>
  String(s || "")
    .split(/[,/·]/)
    .map((t) => t.trim())
    .filter(Boolean);

function DueBadge({ x, today, className = "" }) {
  const due = dueOf(x);
  if (!due) return null;
  const n = daysLeft(due, today);
  const tone = n < 0 ? "bg-rose-600 text-white" : n <= 3 ? "bg-amber-400 text-amber-950" : "bg-white/90 text-stone-600";
  return <span className={"rounded-full px-2 py-0.5 text-[10px] font-semibold " + tone + " " + className}>{dueLabel(n)}</span>;
}

const BTN = "flex-1 rounded-lg py-1.5 text-xs font-semibold ";
const MAIN = BTN + "bg-rose-700 text-white hover:bg-rose-800";
const SUB = BTN + "border border-stone-200 bg-white text-stone-600 hover:bg-stone-50";

/** 켜고 끄는 단추 — 켜져도 크기가 안 바뀌게 체크 자리는 늘 잡아 둔다 */
// 디테일컷 단추 (10/12 촬영 · 10/15 세원: "한 번 더 누르면 주황색으로 바뀌고 파일 업로드 날짜 적히게")
// 안 함 → 촬영(초록 · 찍은 날) → 업로드(주황 · 올린 날) → 다시 누르면 처음으로
const detailNext = (x, today) =>
  !x.detailShot ? { detailShot: true, detailShotOn: today } : !x.detailUp ? { detailUp: true, detailUpOn: today } : { detailShot: false, detailShotOn: "", detailUp: false, detailUpOn: "" };
const detailLabel = (x) =>
  x.detailUp ? `디테일컷 업로드${x.detailUpOn ? ` · ${md(x.detailUpOn)}` : ""}` : `디테일컷 촬영${x.detailShot && x.detailShotOn ? ` · ${md(x.detailShotOn)}` : ""}`;
const detailTitle = (x) =>
  x.detailUp ? `촬영 ${md(x.detailShotOn) || "—"} · 파일 업로드 ${md(x.detailUpOn) || "—"} — 다시 누르면 처음으로` : x.detailShot ? "한 번 더 누르면 파일 업로드(주황)" : "디테일컷 찍었으면 누르기";

function Toggle({ on, onClick, children, wide, tone, title }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={!!on}
      className={
        "flex min-w-0 items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-[11px] font-medium whitespace-nowrap " +
        (wide ? "w-full " : "flex-1 ") +
        (on ? (tone === "amber" ? "border-orange-300 bg-orange-50 text-orange-800" : "border-emerald-300 bg-emerald-50 text-emerald-800") : "border-stone-200 bg-white text-stone-500")
      }
    >
      <Check size={10} className={"shrink-0 " + (on ? "" : "opacity-0")} />
      {children}
    </button>
  );
}

/** 상품 카드 — tab 에 따라 다음 단계로 넘기는 단추가 달라진다. onPatch(바뀐 칸) */
/** 카드 아래 글 — 상품명 / 거래처 · 위치·가격·종류 · 한 줄 */
function CardInfo({ x, line, copyName = false }) {
  const [ok, setOk] = useState(false);
  return (
    <span className="block px-2.5 pt-2 pb-1.5">
      <span className="flex items-center gap-0.5">
        <span title={copyName ? x.name : undefined} className="block min-w-0 flex-1 truncate text-sm font-medium text-stone-900">
          {x.name || "이름 없음"}
          {x.vendor && <span className="font-normal text-stone-500"> / {x.vendor}</span>}
        </span>
        {copyName && x.name && (
          <button
            type="button"
            onClick={async (e) => {
              e.stopPropagation();
              if (await copy(x.name)) {
                setOk(true);
                setTimeout(() => setOk(false), 1500);
              }
            }}
            title={ok ? "복사했어요" : `'${x.name}' 복사`}
            aria-label="상품 이름 복사"
            className={"-mr-1 shrink-0 rounded-md p-1 " + (ok ? "text-emerald-600" : "text-stone-400 hover:bg-stone-100 hover:text-rose-700")}
          >
            {ok ? <Check size={14} /> : <Copy size={14} />}
          </button>
        )}
      </span>
      {/* 입은 모델은 오른쪽 끝에 작게 — 위치·가격이 길어도 안 잘리게 (10/31) */}
      {x.pocloName && (
        <span title={`우리 상품명 — ${x.pocloName}${x.c24No ? ` · 카페24 #${x.c24No}` : ""}`} className="block truncate text-[11px] text-stone-600">
          <span className="font-semibold text-rose-700">포클로</span> {x.pocloName}
          {x.c24No ? <span className="text-stone-400"> · #{x.c24No}</span> : null}
        </span>
      )}
      <span className="flex items-center gap-1 text-[11px]">
        <span className="min-w-0 flex-1 truncate text-stone-400">{[x.place, won(x.price), x.kind].filter(Boolean).join(" · ") || "정보 없음"}</span>
        {modelsOf(x).length > 0 && <span className="shrink-0 font-medium text-rose-700">{modelsOf(x).join("·")}</span>}
      </span>
      <span className={"block truncate text-[11px] " + line.tone}>{line.text}</span>
    </span>
  );
}

/**
 * 우리 카페24 상품명 (12/10 세원: "우리가 상품명 지으면 erp에도 넣어줘. 매번 거래처 이름 물어보기 귀찮아서")
 * pocloName · c24No 는 poclo-cafe24/erp_name.py 가 넣는다(상품등록 창이 이름 정할 때·등록 끝날 때, 밤 1시 카페24 이름 따라가기).
 * 12/12 세원: "우리 상품명을 넣는 칸이 없으면 안 찾아지잖아" → 등록 전 상품은 이 칸에 직접 적는다(창의 '저장'으로 저장 — 바뀐 칸만 씀).
 * 등록된 상품(c24No)은 카페24 이름이 기준이라 보기만 — 카페24에서 바꾸면 다음 날 새벽 따라온다(erp_name.sync).
 * 등록 전에 적어 둔 이름도 등록되면 밤 sync 가 카페24 이름으로 바꿔 잇는다(공급사 상품명·거래처로 확실히 맞을 때).
 */
function PocloNameRow({ x, set }) {
  const [ok, setOk] = useState(false);
  const reg = !!x.c24No && !!x.pocloName;
  return (
    <div className="space-y-1 sm:col-span-2">
      <span className="flex h-5 items-center justify-between gap-2 text-xs font-semibold text-stone-500">
        {reg ? "우리 상품명 (카페24)" : "우리 상품명 — 정했으면 적어 두기"}
        {x.pocloName ? (
          <button
            type="button"
            onClick={async () => {
              if (await copy(x.pocloName)) {
                setOk(true);
                setTimeout(() => setOk(false), 1500);
              }
            }}
            className="flex items-center gap-0.5 font-medium text-stone-400 hover:text-stone-700"
          >
            {ok ? <Check size={11} /> : <Copy size={11} />} {ok ? "복사됨" : "복사"}
          </button>
        ) : null}
      </span>
      {reg ? (
        <div className="flex items-center gap-2 rounded-xl bg-rose-50/60 px-3 py-2 text-sm ring-1 ring-rose-100">
          <span className="min-w-0 flex-1 truncate font-medium text-stone-900" title={x.pocloName}>
            {x.pocloName}
            <span className="font-normal text-stone-400"> · #{x.c24No}</span>
          </span>
          <a
            href={`https://ppoclo.kr/product/detail.html?product_no=${x.c24No}`}
            target="_blank"
            rel="noreferrer"
            className="flex shrink-0 items-center gap-0.5 text-xs font-medium text-rose-700 hover:underline"
          >
            쇼핑몰 <ExternalLink size={12} />
          </a>
        </div>
      ) : (
        <input
          value={x.pocloName || ""}
          onChange={(e) => set({ pocloName: e.target.value })}
          onBlur={(e) => e.target.value !== e.target.value.trim() && set({ pocloName: e.target.value.trim() })}
          title={x.pocloName || ""}
          placeholder="예: 샤인 크링클 숄더백 (4color)"
          className={FIELD}
        />
      )}
      <p className="text-[11px] leading-snug text-stone-400">
        {reg
          ? "카페24 상품명을 따라가요 — 카페24에서 이름을 바꾸면 다음 날 새벽 여기도 바뀌어요."
          : "적어 두면 찾기 칸에서 이 이름으로도 찾아요. 카페24에 등록되면 다음 날 새벽 카페24 이름으로 저절로 맞춰져요."}
      </p>
    </div>
  );
}

/**
 * 소싱 관리에서 '제일 잘 맞음'으로 고른 상품 별 (10/21 세원: "썸네일 오른쪽 위에 별표 — 가독성 좋되 거슬리지 않게, 마우스 올리면 소싱일 딱 뜨게")
 * 별 하나 + 소싱일(마우스를 올리면 펼쳐짐 · 손가락 화면은 늘 보임). 여러 소싱에서 골랐으면 가장 최근 소싱일 + 'N곳'.
 */
function StarPill({ list }) {
  const top = list[0];
  const tip = list.map((r) => `★ 제일 잘 맞음 — ${starLabel(r)}`).join("\n");
  return (
    <span title={tip} className="group/star flex items-center gap-1 rounded-full bg-amber-400/95 py-0.5 pr-1.5 pl-1 text-[10px] font-semibold whitespace-nowrap text-amber-950 shadow-sm ring-1 ring-white/70">
      <Star size={11} className="shrink-0 fill-amber-950" />
      <span className="hidden group-hover/star:inline [@media(hover:none)]:inline">
        {top.on ? md(top.on) : "소싱"}
        {list.length > 1 ? ` 외 ${list.length - 1}` : ""}
      </span>
    </span>
  );
}

// 12/8 세원 "샘플 반납 막 사라지고" — 단추를 누르면 그 카드가 목록에서 빠지고 옆 카드가 그 자리로 당겨진다.
// 화면이 버벅일 때 두 번 누르거나 손이 빨리 가면 **당겨진 다음 카드의 같은 단추**가 눌려 엉뚱한 상품이 옮겨졌다(그래서 '사라진' 것처럼 보임).
// 카드가 빠진 직후 잠깐(0.6초)은 다른 카드 단추를 안 받는다.
// 카드 전체(단추·사진·기한 연장·실측 재기 …)에 걸어 둔다 — 카드마다 높이가 달라 당겨진 자리에 다른 단추가 올 수 있어서.
let vanishAt = -1e9;
const markVanish = () => (vanishAt = performance.now());
const blockAfterVanish = (e) => {
  if (performance.now() - vanishAt < 600) {
    e.stopPropagation();
    e.preventDefault();
  }
};

export function ItemCard({ x, url, today, tab, onOpen, onPatch, onRefuse, onExtend, onMeasure, selectable, selected, mates, star }) {
  const sample = x.type !== "buy";
  const act = (patch) => (e) => {
    e.stopPropagation();
    onPatch(patch);
  };
  const go = (stage, extra = {}) => act({ ...moveTo(x, stage, today), ...extra });
  // 같은 단추를 0.7초 안에 또 누르면 안 받음 (거래처 반납 ↔ 반납함 — 렉 때 두 번 눌려 바로 되돌아가지 않게, 12/9)
  const lastTap = useRef(0);
  const once = (fn) => (e) => {
    const t = performance.now();
    if (t - lastTap.current < 700) return e.stopPropagation();
    lastTap.current = t;
    fn(e);
  };
  const retryDue = x.stage === "request" && x.retryOn && x.retryOn <= today;
  // 카드 아래 한 줄 — 늘 한 줄을 차지해서 눌러도 카드 높이가 안 바뀐다
  const gone = x.stage === "drop" || x.stage === "trash";
  const line = x.refused && gone
    ? { text: `샘플 안 됨${x.refusedOn ? ` ${md(x.refusedOn)}` : ""}${x.refusedWhy ? ` · ${x.refusedWhy}` : ""}`, tone: "text-rose-700" }
    : x.stage === "trash"
    ? { text: `휴지통 ${md(x.trashedOn) || ""} — 다시 담으면 막아요`, tone: "text-stone-500" }
    : retryDue
    ? { text: `재요청 ${md(x.retryOn)} — ${x.memo || "다시 요청할 날이에요"}`, tone: "font-medium text-rose-700" }
    : x.returnedOn
      ? { text: `반납 ${md(x.returnedOn)}${x.paid ? ` · 결제 ${paidLabel(x.paid)}` : ""}`, tone: "text-stone-600" }
      : x.paid
        ? { text: `결제 ${paidLabel(x.paid)}${x.paid.all ? " (전부)" : ""}`, tone: "text-teal-700" }
        : x.packed
          ? { text: `포장 ${md(x.packedOn) || "완료"}`, tone: "text-sky-700" }
          : x.retryOn && x.stage === "request"
            ? { text: `재요청 ${md(x.retryOn)}`, tone: "text-stone-500" }
            : (x.notes || []).length
              ? { text: `💬 ${x.notes[x.notes.length - 1].text}`, tone: "text-stone-400" }
              : { text: " ", tone: "" };

  return (
    <div onClickCapture={blockAfterVanish} className={"overflow-hidden rounded-xl border bg-white " + (selected ? "border-rose-600 ring-2 ring-rose-600" : "border-stone-200")}>
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <span className="relative block">
          <Photo url={url} className="aspect-[3/4] w-full" />
          <span className={"absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold " + (sample ? "bg-amber-100 text-amber-900" : "bg-teal-100 text-teal-900")}>
            {sample ? "샘플" : "사입"}
          </span>
          {selectable ? (
            <span className={"absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 " + (selected ? "border-rose-700 bg-rose-700 text-white" : "border-white bg-black/20 text-transparent")}>
              <Check size={14} />
            </span>
          ) : (
            (star?.length > 0 || tab !== x.stage) && (
              <span className="absolute top-1.5 right-1.5 flex flex-col items-end gap-1">
                {star?.length > 0 && <StarPill list={star} />}
                {tab !== x.stage && <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-medium text-stone-600">{stageName(x.stage)}</span>}
              </span>
            )
          )}
          {/* 메모는 사진 아래쪽에 어둡게 깔아서 (세원 10/1: "썸네일 밑에 살짝 검정 음영 주고 메모 내용") — 배지는 그 위 */}
          <span className={"absolute inset-x-0 bottom-0 flex flex-col gap-1 px-1.5 pb-1.5 " + (x.memo ? "bg-gradient-to-t from-black/80 via-black/50 to-transparent pt-10" : "")}>
          <span className="flex flex-wrap gap-1">
            <DueBadge x={x} today={today} />
            {x.returning && !closed(x) && <span className="rounded-full bg-stone-800/85 px-2 py-0.5 text-[10px] font-medium text-white">반납 예정</span>}
            {extendDays(x) > 0 && !closed(x) && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-white">연장 +{extendDays(x)}일</span>}
            {x.refused && gone && <span className="rounded-full bg-stone-800/85 px-2 py-0.5 text-[10px] font-medium text-white">샘플 안 됨</span>}
            {/* 11/16 소싱 관리 신마 후보에서 '촬영 담기'로 넣은 상품 — 색상·사이즈 등은 신마에서 '포클로에 담기' 하면 채워진다 (lib/sinmaPick) */}
            {needsSinma(x) && (
              <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-white" title="소싱 관리 신마 후보에서 담았어요 — 신마에서 이 상품을 '포클로에 담기' 하면 색상·사이즈·제품 설명이 채워져요">
                신마 정보 채우기
              </span>
            )}
            {x.packed && !x.returnedOn && <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-medium text-white">포장 완료</span>}
            {x.paid && <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-medium text-white">결제함</span>}
            {x.returnedOn && <span className="rounded-full bg-stone-800/85 px-2 py-0.5 text-[10px] font-medium text-white">반납함</span>}
            {/* 업데이트 완료 뒤 다시 요청한 상품 (12/14) — 몇 번째 샘플인지 */}
            {x.rounds?.length > 0 && x.stage !== "done" && (
              <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-semibold text-white" title={x.rounds.map(roundLine).join("\n")}>
                {x.rounds.length + 1}차 샘플
              </span>
            )}
          </span>
          {x.memo && <span className="line-clamp-3 text-[11px] leading-snug font-medium whitespace-pre-line text-white [text-shadow:0_1px_2px_rgba(0,0,0,.6)]">{x.memo}</span>}
          </span>
        </span>
        {!selectable && <CardInfo x={x} line={line} />}
      </button>
      {/* 코디 만들기·고치기 — 글을 끌어 고를 수 있게 단추 밖에, 이름 옆 복사 (10/12 세원: "상품 제목을 복붙하고 싶은데 복사를 할 수 없게 돼 있네") */}
      {selectable && (
        <div onClick={() => !window.getSelection()?.toString() && onOpen()} className="cursor-pointer select-text">
          <CardInfo x={x} line={line} copyName />
        </div>
      )}

      {!selectable && (
        <div className="space-y-1 px-2 pb-2">
          {tab === "request" && (
            <>
              <div className="flex gap-1">
                <Toggle on={x.asked} onClick={act({ asked: !x.asked })}>
                  요청함
                </Toggle>
                <Toggle on={x.pickup} onClick={act({ pickup: !x.pickup })}>
                  픽업 요청
                </Toggle>
              </div>
              <div className="flex gap-1">
                <button type="button" onClick={go("arrived")} className={MAIN}>
                  입고 완료
                </button>
                <button
                  type="button"
                  onClick={
                    onRefuse
                      ? (e) => {
                          e.stopPropagation();
                          onRefuse();
                        }
                      : act({ stage: "drop", refused: true, refusedOn: today })
                  }
                  title="거래처가 샘플이 안 된다고 했어요 — 보류·드랍으로"
                  className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-500 hover:bg-stone-50"
                >
                  안 됨
                </button>
              </div>
            </>
          )}
          {tab === "arrived" && (
            <div className="flex gap-1">
              <button type="button" onClick={go("pick")} className={MAIN}>
                {sample ? "샘플 픽" : "사입 픽"}
              </button>
              <button type="button" onClick={sample ? go("back") : act({ stage: "drop", hold: true })} title={sample ? "촬영 안 하고 돌려보낼 샘플 — '반납·결제 예정'으로 가요" : "보류 — '보류·드랍'으로 가요"} className={SUB}>
                {sample ? "반납 등록" : "보류"}
              </button>
            </div>
          )}
          {/* 디테일컷 — 사무실 스튜디오에서 한 번씩 쫙 찍는다 (10/12 세원: "했나 안 했나 확인하는 버튼" ·
              "반납·결제 예정에 있는 게 제일 좋아 — 반납·결제에서 보면서 디테일컷을 보거든") */}
          {["returns", "arrived", "pick", "shot"].includes(tab) && (
            <Toggle wide on={x.detailShot} tone={x.detailUp ? "amber" : ""} title={detailTitle(x)} onClick={act(detailNext(x, today))}>
              {detailLabel(x)}
            </Toggle>
          )}
          {tab === "pick" && (
            <div className="flex gap-1">
              <button type="button" onClick={go("shot")} className={MAIN}>
                촬영 완료
              </button>
              {/* 10/20 세원: "촬영 잡아 놓고 안 예뻐서 안 찍는 경우 하나하나 들어가서 반납 등록으로 바꿔야 돼서" — 바로 반납·결제 예정으로 */}
              {sample && (
                <button type="button" onClick={go("back")} title="안 찍고 돌려보낼 샘플 — '반납·결제 예정'으로 가요" className={SUB}>
                  반납 등록
                </button>
              )}
            </div>
          )}
          {tab === "shot" && (
            <>
              {CHANNELS.map(([k, label]) => (
                <Toggle key={k} wide on={x.channels?.[k]} onClick={act({ channels: { ...(x.channels || {}), [k]: !x.channels?.[k] } })}>
                  {label} 업로드
                </Toggle>
              ))}
              {/* 11/17 세원: "업데이트 완료 위에 반납 등록 — 세로로 너무 길어지면 옆에" → 카드 높이가 안 늘게 옆에(촬영 탭과 같은 모양), 샘플만 */}
              <div className="flex gap-1">
                {/* 글자 길이가 달라서 4:3 으로 나눔 — 폰 두 칸 카드(약 150px)에서 '업데이트 완료'가 꽉 끼지 않게 */}
                <button type="button" onClick={go("done")} style={sample ? { flex: "4 1 0%" } : undefined} className={MAIN + " whitespace-nowrap"}>
                  업데이트 완료
                </button>
                {sample && (
                  <button type="button" onClick={go("back")} style={{ flex: "3 1 0%" }} title="등록 안 하고 돌려보낼 샘플 — '반납·결제 예정'으로 가요" className={SUB + " whitespace-nowrap"}>
                    반납 등록
                  </button>
                )}
              </div>
            </>
          )}
          {/* 12/14 세원: "샘플을 재요청하는 경우 — 업데이트 완료로 가 있으면 정보를 저장한 채로 다시 요청으로" (lib/sinsang resample) */}
          {tab === "done" && x.stage === "done" && (
            <button type="button" onClick={go("request")} title="상품 정보는 그대로 두고 '요청'으로 보내요 — 지난 샘플 날짜(입고·반납 등)는 기록으로 남아요" className={SUB + " flex w-full items-center justify-center gap-1"}>
              <Undo2 size={12} /> 샘플 재요청
            </button>
          )}
          {tab === "returns" && (
            <>
              {x.stage === "back" && (
                <button type="button" disabled={!!x.returnedOn} onClick={go(backTo(x))} title={`반납 등록을 취소하고 ${backToName(x)}으로`} className="flex w-full items-center justify-center gap-1 rounded-lg py-0.5 text-[11px] text-stone-400 hover:text-stone-700 disabled:opacity-40 disabled:hover:text-stone-400">
                  <Undo2 size={11} /> 반납 등록 취소
                </button>
              )}
              <Toggle wide on={x.packed} onClick={act(x.packed ? { packed: false, packedOn: "" } : { packed: true, packedOn: today })}>
                <PackageCheck size={12} /> 포장 완료{x.packed && x.packedOn ? ` · ${md(x.packedOn)}` : ""}
              </Toggle>
              {/* 같은 거래처에 같이 반납할 것 — 작게 한 줄, 누르면 그 거래처만 (10/15) */}
              {mates && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    mates.onShow();
                  }}
                  title={`${mates.name} 상품만 보기`}
                  className={"flex w-full items-center justify-center gap-1 rounded-md px-1 py-0.5 text-[11px] hover:bg-stone-100 " + (mates.left ? "text-amber-700" : "text-stone-400")}
                >
                  {/* 10/22 세원: "몇 개 더 포장 — 원래 잘 나왔는데 모바일에서" → 거래처 이름에 영어가 붙으며(니트홀릭 NITHOLIC) 한 줄이 넘쳐
                      '포장 전 N'이 잘렸다 → 이름은 한글만·줄어들고, 개수는 늘 다 보이게 */}
                  <span className="min-w-0 truncate">{(mates.name || "").match(/[가-힣]+/g)?.join(" ") || mates.name}</span>
                  <span className="shrink-0">
                    {mates.n}개 더 · {mates.left ? `포장 전 ${mates.left}` : "다 포장함"}
                  </span>
                </button>
              )}
              {/* 포장하면서 실측 재기 (10/6 세원: "샘플을 거래처에 다시 보낼 때 포장하면서 사이즈를 재거든") */}
              {onMeasure && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMeasure();
                  }}
                  className={SUB + " flex w-full items-center justify-center gap-1 " + (filled(x.measure).n ? "border-emerald-300 text-emerald-800" : "")}
                >
                  <Ruler size={12} /> {filled(x.measure).n ? `실측 ${filled(x.measure).n}/${filled(x.measure).of}` : "실측 재기"}
                </button>
              )}
              <div className="flex gap-1">
                {/* 12/9 세원 "눌러도 그자리 그대로" — 누르면 카드는 그 자리에서 '✓ 반납함'으로 바뀌고, 다시 누르면 취소(반납 완료 탭 '예정으로 되돌리기'와 같은 값).
                    렉 때 두 번 눌려 바로 취소되지 않게 0.7초 안의 두 번째 누름은 받지 않는다 */}
                {x.returnedOn ? (
                  <button
                    type="button"
                    onClick={once(act({ returnedOn: "", settle: null, ...(x.paid ? { paid: { ...x.paid, all: false } } : {}) }))}
                    title={`${md(x.returnedOn)} 반납함 — 다시 누르면 반납 취소`}
                    className={BTN + "flex items-center justify-center gap-0.5 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300 ring-inset"}
                  >
                    <Check size={12} /> 반납함
                  </button>
                ) : (
                  <button type="button" onClick={once(act({ returnedOn: today, settle: null, ...(x.paid ? { paid: x.paid } : {}) }))} className={MAIN}>
                    거래처 반납
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen({ pay: true });
                  }}
                  className={SUB}
                >
                  {x.paid ? "결제 고치기" : "샘플 결제"}
                </button>
              </div>
            </>
          )}
          {/* 반납 기한 연장 — 아직 반납·결제 안 끝난 샘플 (10/4) */}
          {/* 방금 반납해 자리에 남은 카드는 흐리게 자리만 (12/9 — 줄이 빠지며 카드 높이가 줄지 않게) */}
          {onExtend && sample && (dueOf(x) || (tab === "returns" && x.returnedOn)) && ["arrived", "pick", "shot", "returns"].includes(tab) && (
            <button
              type="button"
              disabled={!dueOf(x)}
              onClick={(e) => {
                e.stopPropagation();
                onExtend();
              }}
              className="flex w-full items-center justify-center gap-1 rounded-lg py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <CalendarPlus size={12} /> 반납 기한 연장{x.extendAskedOn && !extendDays(x) ? ` · ${md(x.extendAskedOn)} 요청함` : ""}
            </button>
          )}
          {tab === "returned" && (
            <button type="button" onClick={act({ returnedOn: "", settle: null, ...(x.paid ? { paid: { ...x.paid, all: false } } : {}) })} className={SUB + " flex w-full items-center justify-center gap-1"}>
              <Undo2 size={12} /> 예정으로 되돌리기
            </button>
          )}
          {tab === "drop" && (
            <div className="flex gap-1">
              <button type="button" onClick={x.refused ? act({ stage: "request", refused: false, refusedOn: "", refusedWhy: "" }) : go("arrived")} className={SUB + " flex items-center justify-center gap-1"}>
                <Undo2 size={12} /> {x.refused ? "요청으로" : "되살리기"}
              </button>
              {/* 세원 10/1: "보류 드랍에서도 휴지통으로 가게. 나중에 까먹고 소싱할 때 막힐 수 있게. 안 되는 상품이면" */}
              <button type="button" onClick={act({ stage: "trash", trashedOn: today })} title="안 되는 상품 — 휴지통에 두면 다음에 신마에서 다시 담을 때 막아요" className="flex shrink-0 items-center justify-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-500 hover:bg-stone-50">
                <Trash2 size={12} /> 휴지통
              </button>
            </div>
          )}
          {tab === "trash" && (
            <button type="button" onClick={act({ stage: "drop", trashedOn: "" })} className={SUB + " flex w-full items-center justify-center gap-1"}>
              <Undo2 size={12} /> 보류·드랍으로 되돌리기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 상품 한 장 자세히 · 고치기

const EMPTY = { type: "sample", stage: "request", name: "", vendor: "", place: "", kind: "", price: "", url: "", photo: "", colors: "", sizes: "", fabric: "", origin: "", memo: "" };


function Label({ children, title }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-semibold text-stone-500">{title}</span>
      {children}
    </label>
  );
}

/** 적어도 되고, 아래 칩(이 상품의 색상·사이즈)을 눌러 넣어도 되는 칸 */
function OptInput({ value, onChange, options, placeholder }) {
  const have = list(value);
  const flip = (t) => onChange((have.includes(t) ? have.filter((x) => x !== t) : [...have, t]).join(", "));
  return (
    <span className="block space-y-1">
      <input value={value || ""} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={FIELD} />
      {options.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {options.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => flip(t)}
              className={"rounded-full border px-2 py-0.5 text-[11px] " + (have.includes(t) ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-600")}
            >
              {t}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/**
 * 입은 모델 — 여러 명 같이 눌리고 다시 누르면 빠진다 (10/31). 저장은 MODELS 순서로.
 * 아무도 안 골랐고 촬영 관리 그날 모델이 한 명뿐이면 그 칩을 흐리게 '추천' — 눌러야 골라진다.
 */
function ModelPick({ value, onChange, suggest, day }) {
  const flip = (m) => onChange(value.includes(m) ? value.filter((v) => v !== m) : sortModels([...value, m]));
  const tip = !value.length && suggest;
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-stone-500">
        모델 <span className="font-normal text-stone-400">여러 명 골라도 돼요 · 상세페이지 맨 위 모델 정보가 이걸로 정해져요</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {/* 지금 쓰는 모델 + 이 상품에 예전에 저장된 모델(연서·지원 — 11/9 목록에서 뺌)도 보여서 뺄 수 있게 */}
        {[...MODELS, ...value.filter((v) => !MODELS.includes(v))].map((m) => {
          const on = value.includes(m);
          const soft = tip === m;
          const old = !MODELS.includes(m);
          if (old)
            return (
              <button key={m} type="button" onClick={() => flip(m)} aria-pressed title="예전에 고른 모델이에요(지금 목록엔 없음) — 누르면 빠져요" className="rounded-full border border-stone-500 bg-stone-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-600">
                {m} <span className="text-[10px] font-normal text-stone-200">예전</span>
              </button>
            );
          return (
            <button
              key={m}
              type="button"
              onClick={() => flip(m)}
              aria-pressed={on}
              title={soft ? `촬영 관리 ${md(day)} 모델이에요 — 누르면 골라져요` : undefined}
              className={
                "rounded-full border px-3 py-1.5 text-xs font-medium " +
                (on ? "border-rose-700 bg-rose-700 text-white" : soft ? "border-dashed border-rose-300 bg-rose-50/60 text-rose-700/70 hover:border-rose-400" : "border-stone-200 bg-white text-stone-600 hover:border-stone-300")
              }
            >
              {m}
              {soft && <span className="ml-1 text-[10px] font-normal">추천</span>}
            </button>
          );
        })}
      </div>
      {tip && <p className="text-[11px] text-stone-400">흐린 칩은 촬영 관리 {md(day)} 모델이에요. 눌러야 저장돼요.</p>}
    </div>
  );
}

/** 촬영 1차·2차·3차… — 날짜 + 그때 찍은 색상·사이즈. + 로 늘리고 × 로 뺀다 (10/3) */
function ShootRounds({ shoots, onChange, options }) {
  const put = (i, v) => onChange(shoots.map((s, k) => (k === i ? { ...s, ...v } : s)));
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-stone-500">촬영 {shoots.length > 1 && <span className="text-rose-700">· {shoots.length}차까지</span>}</div>
      {shoots.map((s, i) => (
        <div key={i} className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50/50 p-2.5">
          <div className="flex items-center gap-2">
            <span className="w-9 shrink-0 text-sm font-semibold text-rose-800">{i + 1}차</span>
            <input type="date" value={s.on || ""} onChange={(e) => put(i, { on: e.target.value })} className={FIELD + " min-w-0 flex-1"} />
            {i > 0 && (
              <button
                type="button"
                onClick={() => onChange(shoots.filter((_, k) => k !== i))}
                aria-label={`${i + 1}차 촬영 빼기`}
                className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-rose-700"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <OptInput value={s.opts} onChange={(v) => put(i, { opts: v })} options={options} placeholder={i ? "아더컬러 등 — 예: 아이보리 / M" : "촬영 색상 및 사이즈 — 예: 블랙 / Free"} />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...shoots, { on: "", opts: "" }])}
        className="flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-stone-300 py-2 text-sm font-medium text-stone-600 hover:border-rose-300 hover:bg-rose-50/50 hover:text-rose-800"
      >
        <Plus size={14} /> {shoots.length + 1}차 촬영 추가 <span className="text-xs font-normal text-stone-400">아더컬러 등</span>
      </button>
    </div>
  );
}

/**
 * 상품 창을 칸으로 나눈다 (10/8 세원: "상품 정보를 볼 수 있는 칸이 많아져서 복잡하다. 토글로 줄이든 재배치하든").
 * 위(사진 · 종류 · 상품명 · 신마 상품명 · 거래처 · 위치)와 메모는 늘 보이고, 나머지는 접는 칸 — 접혀 있어도 제목 옆에 요약 한 줄.
 * 어느 칸을 펴 두는지는 기기마다 기억한다(상품등록하는 PC 는 가격·상품 정보, 폰은 진행 위주 같은 식으로).
 */
const FOLD_KEY = "poclo_item_folds";
const FOLD_DEFAULT = { price: true, info: true, size: false, flow: false, settle: false };
function useFolds(force) {
  const [open, setOpen] = useState(() => {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(FOLD_KEY) || "{}");
    } catch {
      saved = {};
    }
    return { ...FOLD_DEFAULT, ...saved, ...force };
  });
  const flip = (k) =>
    setOpen((o) => {
      const n = { ...o, [k]: !o[k] };
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify(n));
      } catch {
        /* 기억 못 해도 화면은 된다 */
      }
      return n;
    });
  return [open, flip];
}

function Fold({ title, summary, open, onToggle, children }) {
  return (
    <section className={"rounded-xl border border-stone-200 " + (open ? "bg-white" : "bg-stone-50/60 hover:bg-stone-50")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
        <ChevronRight size={15} className={"shrink-0 text-stone-400 transition-transform duration-150 " + (open ? "rotate-90" : "")} />
        <span className="shrink-0 text-sm font-semibold text-stone-800">{title}</span>
        {!open && summary && <span className="min-w-0 flex-1 truncate text-right text-xs text-stone-500 tabular-nums">{summary}</span>}
      </button>
      {open && <div className="space-y-3 border-t border-stone-100 p-3">{children}</div>}
    </section>
  );
}

const flowSummary = (x, suggest) => {
  const shot = shootsOf(x).filter((r) => r.on);
  return [
    stageName(x.stage),
    modelsOf(x).length ? `모델 ${modelsOf(x).join("·")}` : suggest && `모델 추천 ${suggest}`,
    x.asked && "요청함",
    x.pickup && "픽업 요청",
    sourcedOf(x) && `소싱 ${md(sourcedOf(x))}`,
    x.retryOn && `재요청 ${md(x.retryOn)}`,
    x.arrivedOn && `입고 ${md(x.arrivedOn)}`,
    shot.length > 0 && `촬영 ${shot.length > 1 ? `${shot.length}차 ` : ""}${md(shot.at(-1).on)}`,
    x.detailShot && `디테일컷${x.detailShotOn ? ` ${md(x.detailShotOn)}` : ""}${x.detailUp ? ` · 업로드${x.detailUpOn ? ` ${md(x.detailUpOn)}` : ""}` : ""}`,
    Object.values(x.channels || {}).some(Boolean) && "업로드함",
  ]
    .filter(Boolean)
    .join(" · ");
};
const settleSummary = (x) =>
  [
    dueOf(x) && !closed(x) && `기한 ${md(dueOf(x))}`,
    x.returning && "반납 등록",
    x.packed && `포장${x.packedOn ? ` ${md(x.packedOn)}` : ""}`,
    x.paid && "결제함",
    x.returnedOn && `반납 ${md(x.returnedOn)}`,
  ]
    .filter(Boolean)
    .join(" · ") || "반납 등록 · 포장 · 결제";
// 신마에 디테일컷 단추가 있었나 — 예전에 담은 상품은 디테일컷 사진을 받아 둔 게 있으면 있음으로
const detailCutOf = (x) => (x.hasDetailCut != null ? x.hasDetailCut : (x.detailPhotos || []).length ? true : null);
const sizeSummary = (x) => {
  const m = filled(x.measure);
  const dc = detailCutOf(x);
  return (
    [m.n > 0 && `실측 ${m.n}/${m.of}`, dc === true && "디테일컷 있음", dc === false && "디테일컷 없음", wearSummary(x.wear)].filter(Boolean).join(" · ") ||
    "직접 잰 실측 · 디테일컷 · 착용정보"
  );
};

/** 디테일컷 있음/없음 (10/8 세원: "거래처 사이즈표 칸은 없애고, 디테일컷 버튼이 있는지 없는지만") */
function DetailCutNote({ x }) {
  const dc = detailCutOf(x);
  const link = /^https?:\/\//.test(x.url || "") && (
    <a href={x.url} target="_blank" rel="noreferrer" className="shrink-0 font-semibold text-sky-700 hover:underline">
      신마에서 열기
    </a>
  );
  if (dc === true)
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-900">
        <span>
          <b>신마에 디테일컷 있음</b> — 사이즈표가 디테일컷 사진에 있을 때가 많아요
        </span>
        {link}
      </div>
    );
  if (dc === false) return <div className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500">신마에 디테일컷 없음</div>;
  return <div className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-400">디테일컷이 있는지 아직 몰라요 — 신마에서 '포클로에 담기'를 한 번 더 누르면 알아요</div>;
}

export function ItemSheet({ item, d, online, vendors, onVendor, today, onClose, startPay, star }) {
  const [extOpen, setExtOpen] = useState(false);
  const extOps = extendOps(d.saveItems, today);
  const kit = useContext(PricingCtx);
  const [x, setX] = useState(() => {
    let base = { ...EMPTY, ...item };
    // 판매가 목록에 이미 있는 상품이면 그 판매가를 불러온다 (계산기에서 먼저 정해 둔 것)
    const row = !toNum(base.sellPrice) && kit ? pricingRowOf(base, kit.items) : null;
    if (row?.price) base = { ...base, sellPrice: String(row.price), pair: !!row.price1p1, price1p1: row.price1p1 ? String(row.price1p1) : "", pricingId: row.id, price: base.price || String(row.supply || "") };
    // 카드에서 '샘플 결제'로 들어왔으면 결제 칸을 열어 둔다
    return startPay && !base.paid ? { ...base, paid: { on: today, colors: "", sizes: "", qty: "", amount: "" } } : base;
  });
  const [open, flip] = useFolds(startPay ? { settle: true } : {});
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");
  // 제품 설명 글은 따로 키에 있어서(11/26, lib/shootDesc) 창을 열 때 읽는다 — 예전 상품은 x.desc 에 그대로 있을 수 있다
  const [descTxt, setDescTxt] = useState("");
  useEffect(() => {
    let alive = true;
    if (item.id && !item.desc) descOf(item.id, online).then((t) => alive && setDescTxt(t)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [item.id, item.desc, online]);
  const [note, setNote] = useState("");
  const [editNote, setEditNote] = useState(-1);
  const [vendorEdit, setVendorEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const set = (patch) => setX((p) => ({ ...p, ...patch }));
  // 돈 › 거래처의 그 거래처 (vendorId 로 잇는다 — 이름은 바뀔 수 있다)
  const linked = vendors.find((v) => v.id === x.vendorId) || null;
  // 거래처 정보를 고치면 돈 › 거래처 기록이 바뀌고, 신상 관리의 같은 거래처 상품도 새 이름·위치로 (세원 10/1)
  const saveVendor = async (data) => {
    const old = linked;
    const rec = onVendor(data);
    const place = (p) => (!p || p === old.address ? rec.address : p);
    d.saveItems((val) => ({ ...val, items: (val.items || []).map((it) => (it.vendorId === rec.id ? { ...it, vendor: rec.name, place: place(it.place) } : it)) }));
    set({ vendor: rec.name, place: place(x.place) });
    setVendorEdit(false);
  };
  // 촬영 관리(shoot_days) — 그날 모델 추천에만 쓴다. 작아서 창을 열 때마다 한 번 읽는다(먼저 이 기기 사본)
  const [days, setDays] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("poclo_shoot_days") || "null")?.items || [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    let alive = true;
    loadKey("shoot_days", online)
      .then((v) => alive && setDays(v.items || []))
      .catch(() => {
        /* 못 읽으면 추천만 안 보인다 */
      });
    return () => {
      alive = false;
    };
  }, [online]);
  const suggest = suggestModel(x, days);
  const shotDay = x.shotOn || shootsOf(x).filter((r) => r.on).at(-1)?.on || "";
  const sample = x.type !== "buy";
  const due = dueOf(x);
  const colorList = list(x.colors);
  const sizeList = list(x.sizes);

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    setPreview(URL.createObjectURL(file));
    try {
      set({ photo: await putPhoto(file, online), photoUrl: "" });
    } catch (e) {
      d.setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  // 10/27 세원: "신상 관리에서 저장이 바로 안 눌려" — 판매가 목록 저장 → 상품 목록 저장(1.2MB 를 읽고 다시 씀)이 다 끝날 때까지 창을 안 닫아서
  // 누른 게 안 먹은 것처럼 보였다. 화면은 saveItems 가 바로 바꾸니(서버는 뒤에서) 창은 누르자마자 닫고, 실패하면 위에 알림.
  const save = () => {
    let next = { ...x, settle: null, id: x.id || newId("i"), createdAt: x.createdAt || new Date().toISOString() };
    // 판매가를 정했으면 돈 › 판매가 목록에도 (같은 줄이 있으면 숫자만 고침)
    const ch = kit ? pricingChange(x, kit.items) : null;
    if (ch) {
      const id = ch.id || newId("p");
      next = { ...next, pricingId: id };
      if (ch.patch) Promise.resolve(kit.save({ ...ch.patch, id })).catch((e) => d.setMsg(`판매가 목록에 담지 못했어요 (${e.message || "다시 시도해 주세요"}). 상품은 저장했어요.`));
    }
    // 있던 상품은 이 창에서 바뀐 칸만 쓴다 — 통째로 쓰면 창을 연 뒤 다른 데서 바꾼 것(입고 완료 등)을 예전 값으로 되돌린다 (10/27)
    const write = item.id ? { id: next.id, ...changedOf(next, { ...EMPTY, ...item }) } : next;
    // 창을 먼저 닫아 그리고, 목록 다시 그리기·저장은 그다음 차례에 — 누른 느낌이 바로 오게
    onClose();
    if (!item.id || Object.keys(write).length > 1) {
      // 보통은 한 번 그린 뒤(requestAnimationFrame), 다른 탭으로 가 버려서 그리기가 멈춰도 0.1초 안엔 저장 시작
      let started = false;
      const run = () => {
        if (started) return;
        started = true;
        d.saveItems(upsert(write));
      };
      requestAnimationFrame(() => setTimeout(run, 0));
      setTimeout(run, 100);
    }
  };
  const putNotes = (notes) => {
    set({ notes });
    if (x.id) d.saveItems(upsert({ id: x.id, notes }));
  };
  const addNote = () => {
    const text = note.trim();
    if (!text) return;
    setNote("");
    putNotes([...(x.notes || []), { by: who(), text, at: new Date().toISOString() }]);
  };
  const pay = (p) => set({ paid: { ...(x.paid || {}), ...p } });
  const info = [x.colors, x.sizes, x.fabric, x.origin].filter(Boolean).join(" · ");
  // 사진 — 신마 사진을 여러 장 담아 왔으면 그걸 전부(첫 장이 대표 사진과 같은 사진), 아니면 대표 사진 하나 (10/14)
  const mainSrc = preview || srcOf(x, d.urls);
  const gallery = (x.photos || []).length > 1 ? photosOf(x) : mainSrc ? [mainSrc] : [];
  const descShown = x.desc || descTxt;

  return (
    <Sheet onClose={onClose} xwide>
      <SheetHead
        title={x.id ? `${x.name || "이름 없음"}${x.vendor ? ` / ${x.vendor}` : ""}` : "상품 직접 넣기"}
        onClose={onClose}
        right={
          x.url && (
            <a href={x.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline">
              <ExternalLink size={13} /> 신마에서 열기
            </a>
          )
        }
      />
      <div
        className="min-h-0 flex-1 overflow-y-auto p-4"
        onPaste={(e) => {
          // 사진이 하나도 없을 때만 붙여넣기로 넣는다 — 있는 사진을 바꾸는 건 없앴다(10/14)
          if (gallery.length) return;
          const f = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
          if (!f) return;
          e.preventDefault();
          upload(f);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-[minmax(0,25rem)_1fr]">
          {/* 사진 크게 · 신마 사진 전부 옆으로 넘겨 보기 (10/14 세원: "썸네일 눌러서 바꾸는 거 없애고 신마 10개면 10개 전부, 옆으로 넘길 수 있게, 사진 좀 키워 줘")
              누르면 화면 가득(확대). 사진이 없을 때만 고르기·붙여넣기 칸 */}
          <div className="space-y-2">
            {gallery.length ? (
              <div className="relative">
                <SlideViewer urls={gallery} expandable className="aspect-[3/4] max-h-[62vh] w-full overflow-hidden rounded-xl bg-stone-100" />
                {gallery.length > 1 && <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white">신마 사진 {gallery.length}장</span>}
              </div>
            ) : (
              <label className="relative mx-auto block aspect-[3/4] w-40 cursor-pointer overflow-hidden rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 hover:border-rose-300 sm:w-full">
                <span className="flex h-full flex-col items-center justify-center gap-1 px-2 text-center text-[11px] text-stone-400">
                  <ImagePlus size={18} /> 사진 고르기 · 캡처 붙여넣기(Ctrl+V)
                </span>
                {busy && (
                  <span className="absolute inset-0 flex items-center justify-center bg-white/60">
                    <Loader2 size={18} className="animate-spin" />
                  </span>
                )}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
              </label>
            )}
            <div className="min-w-0 space-y-2">
              <div className="flex gap-1 rounded-lg bg-stone-100 p-1 text-xs">
                {[
                  ["sample", "샘플"],
                  ["buy", "사입"],
                ].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => set({ type: k })} className={"flex-1 rounded-md py-1.5 font-medium " + ((x.type || "sample") === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500")}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="rounded-lg bg-stone-50 px-2.5 py-2 text-[11px] leading-relaxed text-stone-600">
                단계 <b className="text-stone-900">{stageName(x.stage)}</b>
                {due && (
                  <>
                    <br />
                    반납 기한 <b className="text-stone-900">{dayTitle(due)}</b>
                    <br />
                    <DueBadge x={x} today={today} className="mt-1 inline-block ring-1 ring-stone-200" />
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="min-w-0 space-y-3">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-stone-500">종류</span>
              <Chips list={d.tags.clothes} value={x.kind} onChange={(v) => set({ kind: v })} />
            </div>
            <div className="grid items-start gap-2 sm:grid-cols-2">
              <Label title="상품명 (거래처 상품명)">
                <input value={x.name} onChange={(e) => set({ name: e.target.value })} placeholder="예: 코듀로이반팬츠" className={FIELD} />
              </Label>
              {/* 신마 원래 상품명 — 특징이 적혀 있어서 신마에 다시 안 들어가도 되게 (10/8 세원) */}
              <div className="block space-y-1">
                <span className="flex h-5 items-center justify-between gap-2 text-xs font-semibold text-stone-500">
                  신마 상품명 (특징까지 전부)
                  {x.fullName && (
                    <button
                      type="button"
                      onClick={async () => {
                        setCopied(await copy(x.fullName));
                        setTimeout(() => setCopied(false), 1500);
                      }}
                      className="flex items-center gap-0.5 font-medium text-stone-400 hover:text-stone-700"
                    >
                      {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "복사됨" : "복사"}
                    </button>
                  )}
                </span>
                {/* 한 줄 칸 — 길면 아래로 늘지 않고 옆으로 이어진다(10/8 세원: "칸 넘어가면 옆으로 쭉, 미관상"). 마우스를 올리면 전부 보인다 */}
                <input
                  value={x.fullName || ""}
                  onChange={(e) => set({ fullName: e.target.value })}
                  title={x.fullName || ""}
                  placeholder="신마에서 담으면 원래 상품명이 여기 남아요"
                  className={FIELD}
                />
              </div>
              <PocloNameRow x={x} set={set} />
              {/* label 로 감싸면 제목을 누를 때 목록 단추가 같이 눌린다 — div 로 */}
              <div className="block space-y-1 text-sm">
                <span className="text-xs font-semibold text-stone-500">거래처 (돈 › 거래처)</span>
                <VendorPicker
                  vendors={vendors}
                  value={x.vendorId}
                  name={x.vendor}
                  hint={!linked && x.vendor ? "돈 › 거래처와 아직 안 이어졌어요. 눌러서 고르거나 새로 등록하세요." : ""}
                  onPick={(v) => {
                    set({ vendor: v.name, vendorId: v.id, place: x.place || v.address });
                    setVendorEdit(false);
                  }}
                  onNewName={
                    onVendor
                      ? (name) => {
                          const v = onVendor({ name: vendorName(name), address: x.place || "", memo: "신상 관리에서 등록" });
                          set({ vendor: v.name, vendorId: v.id });
                        }
                      : undefined
                  }
                />
              </div>
              <Label title="위치">
                <input value={x.place} onChange={(e) => set({ place: e.target.value })} placeholder="예: 디오트 3층 E18" className={FIELD} />
              </Label>
            </div>
            {linked &&
              onVendor &&
              (vendorEdit ? (
                <VendorEditor seed={linked} onSubmit={saveVendor} onCancel={() => setVendorEdit(false)} submitLabel="거래처 저장 (돈 › 거래처에도)" />
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">
                  <span className="min-w-0">
                    <b className="text-stone-800">{linked.name}</b>
                    {[linked.address, linked.phone].filter(Boolean).map((t) => ` · ${t}`)}
                    {linked.memo && <span className="block truncate text-stone-400">{linked.memo}</span>}
                  </span>
                  <button type="button" onClick={() => setVendorEdit(true)} className="flex shrink-0 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-50">
                    <Pencil size={11} /> 거래처 정보 고치기
                  </button>
                </div>
              ))}
            {star?.length > 0 && (
              <div className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-950 ring-1 ring-amber-200">
                <Star size={13} className="mt-0.5 shrink-0 fill-amber-500 text-amber-500" />
                <span>
                  <b>제일 잘 맞음</b> — {star.map(starLabel).join(" / ")} <span className="text-amber-800/70">· 소싱 관리 레퍼런스에서 고른 상품</span>
                </span>
              </div>
            )}
            {x.refused && <ItemRefusal x={x} rec={(d.refusals || []).find((r) => (r.itemIds || []).includes(x.id))} />}
            <RefusalNote list={refusalsOf(d.refusals, x.vendorId, x.vendor)} />

            {/* 메모는 가격 위 (10/8 세원) */}
            <Label title="메모">
              <textarea value={x.memo || ""} onChange={(e) => set({ memo: e.target.value })} placeholder="예: 깔깨져서 목~일밤 재요청" className={FIELD + " min-h-[3.5rem] [field-sizing:content]"} />
            </Label>

            <Fold title="가격 · 판매가" summary={priceSummary(x) || "도매가 · 판매가 · 1+1"} open={open.price} onToggle={() => flip("price")}>
              <PriceBox x={x} set={set} field={FIELD} />
              {!sample && (
                <Label title={`사입 수량 (대납금 ${(buyAmount(x) || 0).toLocaleString("ko-KR")}원)`}>
                  <input value={x.buyQty || ""} onChange={(e) => set({ buyQty: e.target.value.replace(/[^0-9]/g, "") })} inputMode="numeric" placeholder="1" className={FIELD} />
                </Label>
              )}
            </Fold>

            <Fold title="상품 정보" summary={info || "신마 링크 · 색상 · 사이즈 · 혼용률 · 제조국"} open={open.info} onToggle={() => flip("info")}>
              <Label title="신마 링크">
                <span className="relative block">
                  <Link2 size={14} className="absolute top-2.5 left-3 text-stone-400" />
                  <input value={x.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://sinsangmarket.kr/…" className={FIELD + " pl-8" + (x.url ? " pr-20" : "")} />
                  {/^https?:\/\//.test(x.url || "") && (
                    <a href={x.url} target="_blank" rel="noreferrer" className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100">
                      <ExternalLink size={12} /> 열기
                    </a>
                  )}
                </span>
              </Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <Label title="색상">
                  <input value={x.colors || ""} onChange={(e) => set({ colors: e.target.value })} className={FIELD} />
                </Label>
                <Label title="사이즈">
                  <input value={x.sizes || ""} onChange={(e) => set({ sizes: e.target.value })} className={FIELD} />
                </Label>
                <Label title="혼용률">
                  <input value={x.fabric || ""} onChange={(e) => set({ fabric: e.target.value })} className={FIELD} />
                </Label>
                <Label title="제조국">
                  <input value={x.origin || ""} onChange={(e) => set({ origin: e.target.value })} className={FIELD} />
                </Label>
              </div>
              {fabricAsk(x) && <FabricAsk x={x} items={d.items} />}
              {(contactLines(x.contact).length > 0 || descShown) && (
                <div className="rounded-lg bg-stone-50 px-3 py-2 text-xs leading-relaxed text-stone-600">
                  <span className="font-semibold text-stone-500">거래처가 제품 설명에 적어 둔 것</span>
                  {contactLines(x.contact).length > 0 && <p className="mt-0.5 text-stone-800 select-all">{contactLines(x.contact).join(" · ")}</p>}
                  {descShown && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-stone-500">전체 글 보기</summary>
                      <p className="mt-1 whitespace-pre-line">{descShown}</p>
                    </details>
                  )}
                </div>
              )}
            </Fold>

            <Fold title="사이즈 · 실측 · 착용정보" summary={sizeSummary(x)} open={open.size} onToggle={() => flip("size")}>
              <DetailCutNote x={x} />
              <MeasureBox x={x} onChange={(measure) => set({ measure })} />
              <WearBox wear={x.wear || {}} wearFrom={x.wearFrom} onChange={(wear) => set({ wear, wearFrom: "" })} />
            </Fold>

            <Fold title="진행" summary={flowSummary(x, suggest)} open={open.flow} onToggle={() => flip("flow")}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-stone-500">단계</span>
                <select value={x.stage} onChange={(e) => set(moveTo(x, e.target.value, today))} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm">
                  {STAGES.map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                  <option value="back">반납 등록</option>
                  <option value="drop">보류·드랍</option>
                  <option value="trash">휴지통</option>
                </select>
                {x.stage === "done" && (
                  <button type="button" onClick={() => set(moveTo(x, "request", today))} title="상품 정보는 그대로 두고 '요청'으로 — 지난 샘플 날짜(입고·반납 등)는 기록으로 남아요" className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50">
                    <Undo2 size={12} /> 샘플 재요청
                  </button>
                )}
              </div>
              {/* 업데이트 완료 뒤 다시 요청한 지난 샘플 (12/14, lib/sinsang resample) */}
              {x.rounds?.length > 0 && (
                <div className="rounded-lg bg-violet-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-violet-900">
                  <b>지난 샘플</b>
                  {x.rounds.map((r, i) => (
                    <div key={i}>{roundLine(r, i)}</div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Toggle on={x.asked} onClick={() => set({ asked: !x.asked })}>
                  거래처 샘플 요청
                </Toggle>
                <Toggle on={x.pickup} onClick={() => set({ pickup: !x.pickup })}>
                  샘플 픽업 요청
                </Toggle>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Label title="소싱한 날 (요청 탭 날짜별 보기)">
                  <input type="date" value={sourcedOf(x)} onChange={(e) => set({ sourcedOn: e.target.value })} className={FIELD} />
                </Label>
                <Label title="샘플 재요청 날짜">
                  <input type="date" value={x.retryOn || ""} onChange={(e) => set({ retryOn: e.target.value })} className={FIELD} />
                </Label>
                <Label title="입고일 (반납 기한이 여기서 계산돼요)">
                  <input type="date" value={x.arrivedOn || ""} onChange={(e) => set({ arrivedOn: e.target.value })} className={FIELD} />
                </Label>
                <Label title="입고된 색상·사이즈">
                  <OptInput value={x.arrivedOpts} onChange={(v) => set({ arrivedOpts: v })} options={[...colorList, ...sizeList]} placeholder="예: 블랙, 진베이지 / M" />
                </Label>
                {sample && (
                  <Label title={`반납 기한 — 입고일 포함 며칠째 (기본 ${RETURN_DAYS}일)`}>
                    <input value={x.returnDays || ""} onChange={(e) => set({ returnDays: e.target.value.replace(/[^0-9]/g, "") })} inputMode="numeric" placeholder={String(RETURN_DAYS)} className={FIELD} />
                  </Label>
                )}
              </div>
              {sample && x.arrivedOn && !closed(x) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
                  <span className="text-amber-950">
                    반납 기한 <b className="font-semibold">{md(dueOf(x))}</b>
                    {extendDays(x) > 0 && <span className="ml-1 text-xs text-amber-800">(연장 +{extendDays(x)}일 · {(x.extensions || []).map((e) => md(e.on)).join(", ")})</span>}
                    {x.extendAskedOn && <span className="ml-1 text-xs text-amber-700">· {md(x.extendAskedOn)} 연장 요청</span>}
                  </span>
                  {x.id && (
                    <button type="button" onClick={() => setExtOpen(true)} className="flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white">
                      <CalendarPlus size={13} /> 기한 연장 · 멘트
                    </button>
                  )}
                </div>
              )}
              <ModelPick value={modelsOf(x)} onChange={(models) => set({ models })} suggest={suggest} day={shotDay} />
              <ShootRounds shoots={shootsOf(x)} onChange={(r) => set(withShoots(r))} options={[...colorList, ...sizeList]} />
              <div className="flex flex-wrap gap-1.5">
                <Toggle on={x.detailShot} tone={x.detailUp ? "amber" : ""} title={detailTitle(x)} onClick={() => set(detailNext(x, today))}>
                  {detailLabel(x)}
                </Toggle>
                {CHANNELS.map(([k, label]) => (
                  <Toggle key={k} on={x.channels?.[k]} onClick={() => set({ channels: { ...(x.channels || {}), [k]: !x.channels?.[k] } })}>
                    {label} 업로드
                  </Toggle>
                ))}
              </div>
            </Fold>
            {extOpen && (
              <ExtendSheet
                x={x}
                items={d.items}
                today={today}
                onApply={(ids, days) => {
                  if (ids.includes(x.id)) set({ extensions: [...(x.extensions || []), { on: today, days }] });
                  extOps.apply(ids, days);
                }}
                onAsked={(ids) => {
                  if (ids.includes(x.id)) set({ extendAskedOn: today });
                  extOps.asked(ids);
                }}
                onUndo={(id) => {
                  set({ extensions: (x.extensions || []).slice(0, -1) });
                  extOps.undo(id);
                }}
                onClose={() => setExtOpen(false)}
              />
            )}

            {sample && (
              <Fold title="반납 · 결제" summary={settleSummary(x)} open={open.settle} onToggle={() => flip("settle")}>
                <div className="flex flex-wrap gap-1.5">
                  <Toggle
                    on={x.returning}
                    onClick={() =>
                      set(
                        x.returning
                          ? { returning: false, ...(x.stage === "back" ? { stage: backTo(x) } : {}) }
                          : { returning: true, backOn: x.backOn || today, ...(["arrived", "drop", "pick", "shot"].includes(x.stage) ? { stage: "back", backFrom: x.stage } : {}) },
                      )
                    }
                  >
                    반납 등록
                  </Toggle>
                  <Toggle on={x.packed} onClick={() => set(x.packed ? { packed: false, packedOn: "" } : { packed: true, packedOn: today })}>
                    포장 완료
                  </Toggle>
                  <Toggle on={!!x.paid} onClick={() => set({ paid: x.paid ? null : { on: today, colors: "", sizes: "", qty: "", amount: "" }, settle: null })}>
                    샘플 결제함
                  </Toggle>
                  <Toggle on={!!x.returnedOn} onClick={() => set({ returnedOn: x.returnedOn ? "" : today, settle: null })}>
                    거래처 반납함
                  </Toggle>
                </div>
                {x.packed && (
                  <Label title="포장한 날">
                    <input type="date" value={x.packedOn || ""} onChange={(e) => set({ packedOn: e.target.value })} className={FIELD} />
                  </Label>
                )}
                {x.paid && (
                  <div className="space-y-2 rounded-lg bg-teal-50/70 p-2.5">
                    <div className="text-xs font-semibold text-teal-900">샘플 결제 — 무엇을 얼마에 샀나요</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Label title="결제한 색상">
                        <OptInput value={x.paid.colors} onChange={(v) => pay({ colors: v })} options={colorList} placeholder="예: 블랙" />
                      </Label>
                      <Label title="결제한 사이즈">
                        <OptInput value={x.paid.sizes} onChange={(v) => pay({ sizes: v })} options={sizeList} placeholder="예: M" />
                      </Label>
                      <Label title="몇 장">
                        <input value={x.paid.qty || ""} onChange={(e) => pay({ qty: e.target.value.replace(/[^0-9]/g, "") })} inputMode="numeric" placeholder="1" className={FIELD} />
                      </Label>
                      <Label title="결제 금액 (원)">
                        <input value={x.paid.amount || ""} onChange={(e) => pay({ amount: e.target.value.replace(/[^0-9]/g, "") })} inputMode="numeric" placeholder={x.price ? String(x.price) : "0"} className={FIELD} />
                      </Label>
                      <Label title="결제한 날">
                        <input type="date" value={x.paid.on || ""} onChange={(e) => pay({ on: e.target.value })} className={FIELD} />
                      </Label>
                    </div>
                    <Toggle wide on={x.paid.all} onClick={() => pay({ all: !x.paid.all })}>
                      받은 걸 전부 결제했어요 (반납할 것 없음)
                    </Toggle>
                  </div>
                )}
                {x.returnedOn && (
                  <div className="space-y-1 rounded-lg bg-stone-50 p-2.5">
                    <Label title="거래처에 반납한 날">
                      <input type="date" value={x.returnedOn} onChange={(e) => set({ returnedOn: e.target.value })} className={FIELD} />
                    </Label>
                    {x.paid && !x.paid.all && (
                      <p className="text-[11px] text-stone-500">
                        결제한 <b className="text-stone-700">{paidLabel({ colors: x.paid.colors, sizes: x.paid.sizes, qty: x.paid.qty }) || "것"}</b> 을 빼고 나머지를 반납했어요.
                      </p>
                    )}
                  </div>
                )}
              </Fold>
            )}

            {x.id && (
              <div className="rounded-xl bg-stone-50 p-3">
                <div className="mb-1.5 text-xs font-semibold text-stone-500">댓글{(x.notes || []).length > 0 && ` ${x.notes.length}`}</div>
                <ul className="space-y-1">
                  {(x.notes || []).map((n, i) => (
                    <li key={i} className="group flex items-center gap-2 text-sm">
                      <span className="shrink-0 text-xs font-semibold text-stone-700">{n.by || "—"}</span>
                      {editNote === i ? (
                        <input
                          autoFocus
                          defaultValue={n.text}
                          onBlur={(e) => {
                            const t = e.target.value.trim();
                            putNotes(t ? x.notes.map((m, k) => (k === i ? { ...m, text: t } : m)) : x.notes.filter((_, k) => k !== i));
                            setEditNote(-1);
                          }}
                          onKeyUp={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          className="min-w-0 flex-1 rounded-md border border-rose-400 px-2 py-0.5 text-sm outline-none"
                        />
                      ) : (
                        <span className="min-w-0 flex-1 text-stone-700">{n.text}</span>
                      )}
                      <span className="shrink-0 text-[11px] text-stone-400">{md(dayKey(new Date(n.at)))}</span>
                      <button type="button" onClick={() => setEditNote(i)} aria-label="댓글 고치기" className="shrink-0 p-0.5 text-stone-400 hover:text-stone-700">
                        <Pencil size={12} />
                      </button>
                      <button type="button" onClick={() => putNotes(x.notes.filter((_, k) => k !== i))} aria-label="댓글 지우기" className="shrink-0 p-0.5 text-stone-400 hover:text-rose-600">
                        <X size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex gap-1.5">
                  <input value={note} onChange={(e) => setNote(e.target.value)} onKeyUp={(e) => e.key === "Enter" && addNote()} placeholder="댓글 (엔터)" className={FIELD} />
                  <button type="button" onClick={addNote} aria-label="댓글 달기" className="rounded-lg bg-stone-800 px-3 text-white">
                    <Send size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-stone-200 p-3">
        {x.id ? (
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm("이 상품을 지울까요?")) return;
              d.saveItems(remove(x.id));
              onClose();
            }}
            className="flex items-center gap-1 text-xs text-stone-400 hover:text-rose-600"
          >
            <Trash2 size={13} /> 지우기
          </button>
        ) : (
          <span />
        )}
        <button type="button" disabled={busy || !(x.name.trim() || x.photo || x.url.trim())} onClick={save} className="rounded-xl bg-rose-700 px-6 py-2.5 text-sm font-semibold text-white disabled:bg-stone-300">
          저장
        </button>
      </footer>
    </Sheet>
  );
}

/**
 * 다른 화면에서 여는 상품 창 — 신상 관리와 똑같은 창(ItemSheet)이고 저장하는 곳도 같다.
 * 1/1 세원 "드랍 보드에서도 상품 클릭하면 신상관리에서 보여지는게 보여졌으면 좋겠어. 물론 당연히 연동가능하게."
 * 여는 순간의 값을 붙잡아 둔다 — 창이 떠 있는 동안 지원이 다른 칸을 고쳐도, 저장할 때 이 창에서 바꾼 칸만 쓰게(save 의 changedOf).
 */
export function ItemWindow({ item, d, online, vendors, onVendor, onClose }) {
  const [it] = useState(() => {
    const x = normalize(item);
    const v = x.vendorId && vendors.find((y) => y.id === x.vendorId);
    return v && v.name !== x.vendor ? { ...x, vendor: v.name } : x;
  });
  const [sessions, setSessions] = useState([]); // 소싱 관리 '제일 잘 맞음' 별표
  useEffect(() => {
    let alive = true;
    loadKey("shoot_sessions", online, { items: [] })
      .then((v) => alive && setSessions(v.items || []))
      .catch(() => {
        /* 못 읽으면 별표만 안 보인다 */
      });
    return () => {
      alive = false;
    };
  }, [online]);
  const star = useMemo(() => starsOf(sessions, d.items.map(normalize), d.tags).get(it.id), [sessions, d.items, d.tags, it.id]);
  return <ItemSheet item={it} d={d} online={online} vendors={vendors} onVendor={onVendor} today={dayKey()} onClose={onClose} star={star} />;
}

// ---------------------------------------------------------------- 거래처에 보낼 샘플 요청 글

const copy = async (text) => {
  try {
    // 브라우저가 대답을 안 하고 붙잡고 있는 경우가 있다(폰 등) — 1.5초 넘으면 예전 방식으로
    await Promise.race([navigator.clipboard.writeText(text), new Promise((_, no) => setTimeout(() => no(new Error("복사 시간 초과")), 1500))]);
    return true;
  } catch {
    // 브라우저가 새 방식을 막으면 예전 방식으로 (안 보이는 칸에 넣고 복사)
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
};

/**
 * 거래처 한 곳에 보낼 요청 글 — 단추를 누를 때 이미 복사돼 있고, 여기서는 확인·고치기·다시 복사.
 * 카톡은 밖에서 대신 보낼 수 없어서(lib/sinsang.js) 여기까지가 자동이다: 글 만들기 → 복사 → 보낸 뒤 '요청함' 한 번에.
 * m = {vendor, list(그 거래처의 요청 단계 상품), picks(글에 넣을 상품 id), kind, kakao, phone, copied}
 */
function extendOps(saveItems, today) {
  const map = (ids, fn) => saveItems((v) => ({ ...v, items: (v.items || []).map((it) => (ids.includes(it.id) ? fn(it) : it)) }));
  return {
    apply: (ids, days) => map(ids, (it) => ({ ...it, extensions: [...(it.extensions || []), { on: today, days }] })),
    asked: (ids) => map(ids, (it) => ({ ...it, extendAskedOn: today })),
    undo: (id) => map([id], (it) => ({ ...it, extensions: (it.extensions || []).slice(0, -1) })),
  };
}

/**
 * 혼용률 '도매문의' 멘트 (11/9 세원) — 상품 창 혼용률 칸 아래. 같은 거래처에 '도매문의' 상품이 더 있으면 칩으로 같이 넣는다(한 번에 물어보니까).
 * 휴지통·보류·드랍 상품은 빼고, 처음엔 이 상품만. 고른 순서대로 [이름,이름].
 */
function FabricAsk({ x, items }) {
  const same = (y) => (x.vendorId ? y.vendorId === x.vendorId : !!x.vendor && y.vendor === x.vendor);
  const others = (items || []).map(normalize).filter((y) => y.id !== x.id && same(y) && fabricAsk(y) && !["trash", "drop"].includes(y.stage));
  const [picks, setPicks] = useState([]);
  const [note, setNote] = useState("");
  const text = fabricText([x, ...others.filter((y) => picks.includes(y.id))].map((y) => y.name || y.fullName).filter(Boolean));
  const friend = friendName(x.vendor, x.place);
  const say = async (what, ok) => setNote((await copy(what)) ? ok : "복사가 막혔어요. 글을 끌어서 직접 복사해 주세요.");
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-amber-900">혼용률이 '도매문의'예요 — 거래처에 물어볼 멘트</span>
        {friend && (
          <button type="button" onClick={() => say(friend, `카톡 이름 '${friend}' 복사했어요.`)} className="text-[11px] text-amber-800 hover:text-amber-950">
            카톡 이름 {friend} 복사
          </button>
        )}
      </div>
      {others.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-amber-800">같은 거래처 '도매문의' 상품도 같이</span>
          {others.map((y) => {
            const on = picks.includes(y.id);
            return (
              <button
                key={y.id}
                type="button"
                onClick={() => setPicks(on ? picks.filter((k) => k !== y.id) : [...picks, y.id])}
                aria-pressed={on}
                className={"rounded-full border px-2.5 py-0.5 text-xs " + (on ? "border-amber-700 bg-amber-700 text-white" : "border-amber-200 bg-white text-stone-600 hover:border-amber-400")}
              >
                {on ? "✓ " : "+ "}
                {y.name || "이름 없음"}
              </button>
            );
          })}
        </div>
      )}
      <p className="rounded-lg bg-white px-3 py-2 text-sm leading-relaxed whitespace-pre-line text-stone-800 select-all">{text}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => say(text, "멘트를 복사했어요. 카톡에서 거래처 방에 붙여넣기(Ctrl+V) 하세요.")}
          className="flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Copy size={13} /> 멘트 복사
        </button>
        <span className="text-[11px] text-amber-800">답을 받으면 혼용률 칸을 고쳐 주세요 — '도매문의'가 빠지면 이 칸은 사라져요.</span>
      </div>
      {note && <p className="mt-1.5 text-xs text-emerald-700">{note}</p>}
    </div>
  );
}

/**
 * 반납 기한 연장 (10/4 세원) — 멘트를 복사해 카톡으로 보내고, 거래처가 된다고 하면 '연장됐어요'.
 * 같은 거래처의 다른 샘플도 같이 넣을 수 있다(한 번에 부탁하니까). 멘트 [제품명] 자리에 [이름,이름].
 */
function ExtendSheet({ x, items, today, onApply, onAsked, onUndo, onClose }) {
  const sameVendor = (y) => (x.vendorId ? y.vendorId === x.vendorId : !!x.vendor && y.vendor === x.vendor);
  const others = items.filter((y) => y.id !== x.id && y.type !== "buy" && dueOf(y) && sameVendor(y));
  const [picks, setPicks] = useState([x.id]);
  const [days, setDays] = useState(7);
  const [custom, setCustom] = useState(null);
  const [note, setNote] = useState("");
  const chosen = [x, ...others].filter((y) => picks.includes(y.id));
  const text = custom ?? extendText(chosen.map((y) => y.name || y.fullName).filter(Boolean), days);
  const due = dueOf(x);
  const friend = friendName(x.vendor, x.place);
  const n = Number(days) || 0;
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`반납 기한 연장 · ${x.vendor || "거래처 없음"}`} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 px-3 py-2.5 text-sm">
          <span>
            지금 반납 기한 <b className="font-semibold text-stone-900">{due ? `${md(due)} (${dueLabel(daysLeft(due, today))})` : "—"}</b>
            {extendDays(x) > 0 && <span className="ml-1.5 text-xs text-amber-700">이미 +{extendDays(x)}일 연장</span>}
          </span>
          {friend && (
            <button type="button" onClick={async () => setNote((await copy(friend)) ? `카톡 이름 '${friend}' 복사했어요.` : "복사가 막혔어요.")} className="text-xs text-stone-500 hover:text-stone-800">
              카톡 이름 {friend} 복사
            </button>
          )}
        </div>

        {others.length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-semibold text-stone-500">같은 거래처 샘플도 같이 부탁하기</div>
            <div className="flex flex-wrap gap-1.5">
              {[x, ...others].map((y) => {
                const on = picks.includes(y.id);
                return (
                  <button
                    key={y.id}
                    type="button"
                    disabled={y.id === x.id}
                    onClick={() => {
                      setCustom(null);
                      setPicks(on ? picks.filter((k) => k !== y.id) : [...picks, y.id]);
                    }}
                    className={"rounded-full border px-2.5 py-1 text-xs " + (on ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-600 hover:border-rose-300")}
                  >
                    {y.name || "이름 없음"} <span className={on ? "text-rose-200" : "text-stone-400"}>~{md(dueOf(y))}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-500">거래처에 보낼 멘트</span>
            {custom != null && (
              <button type="button" onClick={() => setCustom(null)} className="text-[11px] text-stone-400 hover:text-stone-700">
                처음 멘트로
              </button>
            )}
          </div>
          <textarea value={text} onChange={(e) => setCustom(e.target.value)} className={FIELD + " h-28 resize-y text-sm leading-relaxed"} />
          <button
            type="button"
            onClick={async () => {
              const ok = await copy(text);
              setNote(ok ? "멘트를 복사했어요. 카톡에서 거래처 방에 붙여넣기(Ctrl+V) 하세요." : "복사가 막혔어요. 글을 끌어서 직접 복사해 주세요.");
              if (ok) onAsked(picks);
            }}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-stone-900 py-2.5 text-sm font-semibold text-white"
          >
            <Copy size={15} /> 멘트 복사
          </button>
          {note && <p className="mt-1.5 text-xs text-emerald-700">{note}</p>}
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <div className="mb-2 text-xs font-semibold text-amber-900">거래처가 된다고 했으면</div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-amber-900">늘릴 날</span>
            {[3, 7, 14].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDays(d);
                  setCustom(null);
                }}
                className={"rounded-full border px-2.5 py-1 text-xs " + (n === d ? "border-amber-600 bg-amber-600 text-white" : "border-amber-200 bg-white text-amber-900")}
              >
                {d === 7 ? "일주일" : d === 14 ? "2주" : `${d}일`}
              </button>
            ))}
            <input
              value={days}
              onChange={(e) => {
                setDays(e.target.value.replace(/[^0-9]/g, ""));
                setCustom(null);
              }}
              inputMode="numeric"
              className="w-14 rounded-lg border border-amber-200 bg-white px-2 py-1 text-center text-sm"
            />
            <span className="text-xs text-amber-900">일</span>
          </div>
          <button
            type="button"
            disabled={!n}
            onClick={() => {
              onApply(picks, n);
              onClose();
            }}
            className="mt-2.5 w-full rounded-xl bg-amber-600 py-2.5 text-sm font-semibold text-white disabled:bg-stone-300"
          >
            연장됐어요 · 반납 기한 +{n}일{due ? ` (${md(due)} → ${md(shiftDay(due, n))})` : ""}
            {picks.length > 1 ? ` · ${picks.length}개` : ""}
          </button>
        </div>

        {(x.extensions || []).length > 0 && (
          <div>
            <div className="mb-1 text-xs font-semibold text-stone-500">연장 기록</div>
            <ul className="space-y-1 text-sm">
              {x.extensions.map((e, i) => (
                <li key={i} className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-1.5">
                  <span>
                    {md(e.on)} 연장 <b className="font-semibold">+{e.days}일</b>
                  </span>
                  {i === x.extensions.length - 1 && (
                    <button type="button" onClick={() => onUndo(x.id)} className="flex items-center gap-1 text-xs text-stone-400 hover:text-rose-700">
                      <Undo2 size={12} /> 되돌리기
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function MsgSheet({ m, msgs, onSaveMsgs, onAsked, onClose, refusals = [], onDropRefusal }) {
  // 연락처 — 담을 때 제품 설명에서 읽은 것 먼저, 없으면 돈 › 거래처의 전화·메모
  const memo = contactOf(m.memo);
  const pick = (k) => m.list.map((x) => x.contact?.[k]).find(Boolean) || "";
  const kakao = pick("kakao") || memo.kakao;
  const phone = pick("mobile") || m.phone || pick("tel") || memo.mobile || memo.tel;
  const [kind, setKind] = useState(m.kind);
  const [picks, setPicks] = useState(m.picks);
  const [custom, setCustom] = useState(null); // 이번 글만 손으로 고친 것
  const [tpl, setTpl] = useState(null); // 틀을 고치는 중이면 그 글
  const [note, setNote] = useState("글을 복사하는 중…");
  // 단추를 누를 때 시작한 복사(m.copied, Promise)가 끝나면 알려 준다
  useEffect(() => {
    let alive = true;
    Promise.resolve(m.copied).then((ok) => alive && setNote(ok ? "글을 복사했어요. 카톡에서 거래처 방을 열고 붙여넣기(Ctrl+V) 하세요." : "복사가 막혔어요. 아래 '글 복사'를 눌러 주세요."));
    return () => {
      alive = false;
    };
  }, [m.copied]);
  const names = m.list.filter((x) => picks.includes(x.id)).map(askName).filter(Boolean);
  const text = custom ?? requestText(msgs[kind], names);
  const say = async (what, okText) => setNote((await copy(what)) ? okText : "복사하지 못했어요. 글을 끌어서 직접 복사해 주세요.");
  const TAB = "flex-1 rounded-md py-1.5 font-medium ";
  const friend = friendName(m.vendor, m.place);

  return (
    <Sheet onClose={onClose}>
      {/* 맨 위는 카톡 친구 이름 그대로 — 친구 추가하고 이름 바꿀 때 붙여넣는다 */}
      <SheetHead
        title={friend}
        onClose={onClose}
        right={
          <button type="button" onClick={() => say(friend, `'${friend}' 를 복사했어요. 카톡 친구 이름에 붙여넣으세요.`)} className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50">
            <Copy size={12} /> 이름 복사
          </button>
        }
      />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <RefusalNote list={refusals} onDrop={onDropRefusal} />
        <div className="flex gap-1 rounded-lg bg-stone-100 p-1 text-sm">
          {[
            ["first", "처음 거래하는 곳"],
            ["again", "거래해 본 곳"],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setCustom(null);
                setTpl(null);
              }}
              className={TAB + (kind === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500")}
            >
              {label}
            </button>
          ))}
        </div>

        {kind === "first" && (
          <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-sm">
            <span className="text-xs font-semibold text-amber-900">처음 거래하는 곳 — 먼저 카톡 친구 추가</span>
            {kakao || phone ? (
              <>
                {kakao && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      카톡 아이디 <b className="select-all">{kakao}</b>
                    </span>
                    <button type="button" onClick={() => say(kakao, `카톡 아이디 ${kakao} 를 복사했어요. 카톡 › 친구 추가 › ID 로 찾기에 붙여넣으세요.`)} className="flex shrink-0 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium">
                      <Copy size={12} /> 복사
                    </button>
                  </div>
                )}
                {phone && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      전화 <b className="select-all">{phone}</b>
                    </span>
                    <button type="button" onClick={() => say(phone, `전화번호 ${phone} 를 복사했어요. 카톡 › 친구 추가 › 연락처로 찾기에 쓰세요.`)} className="flex shrink-0 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium">
                      <Copy size={12} /> 복사
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-1">
                <p className="text-xs text-amber-900">제품 설명에 카톡 아이디·전화가 없어요. 신마에서 거래처 연락처를 확인하세요.</p>
                {m.list
                  .filter((x) => /^https?:\/\//.test(x.url || ""))
                  .slice(0, 3)
                  .map((x) => (
                    <a key={x.id} href={x.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline">
                      <ExternalLink size={12} /> 신마에서 열기 · {x.name}
                    </a>
                  ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1">
          <span className="text-xs font-semibold text-stone-500">글에 넣을 상품 {names.length}개</span>
          <div className="flex flex-wrap gap-1">
            {m.list.map((x) => {
              const on = picks.includes(x.id);
              return (
                <button
                  key={x.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setPicks(on ? picks.filter((id) => id !== x.id) : [...picks, x.id]);
                    setCustom(null);
                  }}
                  className={"flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs " + (on ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-500")}
                >
                  {on && <Check size={11} />} {x.name || "이름 없음"}
                  {x.asked && <span className={on ? "text-rose-200" : "text-stone-400"}>(요청함)</span>}
                </button>
              );
            })}
          </div>
        </div>

        {tpl === null ? (
          <div className="space-y-1">
            <textarea value={text} onChange={(e) => setCustom(e.target.value)} className={FIELD + " min-h-[13rem] leading-relaxed [field-sizing:content]"} />
            <button type="button" onClick={() => setTpl(msgs[kind])} className="flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800">
              <Pencil size={11} /> 이 문구 틀 고치기 (다음에도 이 글로)
            </button>
          </div>
        ) : (
          <div className="space-y-1.5 rounded-xl border border-stone-200 p-3">
            <p className="text-xs text-stone-500">
              <b className="text-stone-700">{MSG_SLOT}</b> 자리에 상품 이름이 들어가요. 그 글자는 그대로 두고 나머지를 고치세요.
            </p>
            <textarea value={tpl} onChange={(e) => setTpl(e.target.value)} className={FIELD + " min-h-[13rem] leading-relaxed [field-sizing:content]"} />
            <div className="flex justify-end gap-2 text-sm">
              <button type="button" onClick={() => setTpl(null)} className="rounded-lg px-3 py-1.5 text-stone-500">
                취소
              </button>
              <button
                type="button"
                disabled={!tpl.includes(MSG_SLOT)}
                onClick={async () => {
                  await onSaveMsgs({ ...msgs, [kind]: tpl.trim() });
                  setTpl(null);
                  setCustom(null);
                  setNote("문구 틀을 저장했어요. '글 복사'를 다시 눌러 주세요.");
                }}
                className="rounded-lg bg-stone-800 px-3 py-1.5 font-medium text-white disabled:bg-stone-300"
              >
                틀 저장
              </button>
            </div>
          </div>
        )}
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-900">{note}</p>
      </div>
      <footer className="shrink-0 space-y-2 border-t border-stone-200 p-3">
        <div className="flex gap-2">
          <button type="button" disabled={!names.length || tpl !== null} onClick={() => say(text, "글을 복사했어요. 카톡에서 거래처 방을 열고 붙여넣기(Ctrl+V) 하세요.")} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-700 py-2.5 text-sm font-semibold text-white disabled:bg-stone-300">
            <Copy size={14} /> 글 복사
          </button>
        </div>
        <button
          type="button"
          disabled={!picks.length}
          onClick={() => {
            onAsked(picks);
            onClose();
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 py-2.5 text-sm font-medium text-emerald-800 disabled:opacity-50"
        >
          <Check size={14} /> 보냈어요 — {picks.length}개 '요청함'으로
        </button>
      </footer>
    </Sheet>
  );
}

// ---------------------------------------------------------------- 샘플 거절

/**
 * 이 상품이 '안 됨'인 이유 — 상품 창 맨 위에.
 * 세원 10/1: "워시드 페오니 티셔츠 / 논제 같은 경우 상품 하나만 안 되는 거잖아? 근데 상품 눌렀을 때 내용이 안 떠"
 * ('이 상품만' 거절은 거래처 경고(RefusalNote)에 안 나오므로 상품 기록을 따로 보여 준다)
 */
function ItemRefusal({ x, rec }) {
  const only = rec ? rec.scope === "item" : false;
  const why = rec ? refusalText(rec) : x.refusedWhy || "이유 안 적음";
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
      <span className="flex items-center gap-1 font-semibold">
        <AlertTriangle size={12} /> {only ? "이 상품만 샘플이 안 돼요" : "샘플이 안 된다고 했어요"}
        {x.refusedOn && <span className="font-normal text-rose-700/80">· {md(x.refusedOn)}</span>}
      </span>
      <p className="mt-0.5">{why}</p>
      {x.stage === "trash" && <p className="mt-0.5 text-rose-700/80">휴지통에 버린 상품이에요 {x.trashedOn ? `(${md(x.trashedOn)})` : ""}</p>}
    </div>
  );
}

/** 그 거래처가 샘플을 거절한 기록 — 다음에 담을 때 "아 여기 안 되지" 하고 보게 */
export function RefusalNote({ list, onDrop }) {
  if (!list?.length) return null;
  return (
    <div className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
      <span className="flex items-center gap-1 font-semibold">
        <AlertTriangle size={12} /> 이 거래처는 샘플을 거절한 적이 있어요
      </span>
      {list.map((r) => (
        <div key={r.id} className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <b>{md(r.on)}</b> {refusalText(r)}
            {r.item && <span className="text-rose-700/70"> ({r.item})</span>}
          </span>
          {onDrop && (
            <button type="button" onClick={() => window.confirm("이 거절 기록을 지울까요?") && onDrop(r.id)} aria-label="기록 지우기" className="shrink-0 text-rose-400 hover:text-rose-700">
              <X size={13} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** '안 됨' — 왜 안 된대요? (이유 여러 개 + 한 줄). 이 거래처의 다른 요청 상품도 같이 옮길 수 있다 */
function RefuseSheet({ x, others, onSave, onClose }) {
  const [reasons, setReasons] = useState([]);
  const [note, setNote] = useState("");
  const [scope, setScope] = useState("item"); // item: 이 상품만 · vendor: 거래처가 샘플 자체를 안 해 줌
  const [picked, setPicked] = useState(false); // 사람이 직접 고르면 이유 칩이 바꾸지 않는다
  const [all, setAll] = useState(others.length > 0);
  const [busy, setBusy] = useState(false);
  const flip = (t) => {
    setReasons(reasons.includes(t) ? reasons.filter((r) => r !== t) : [...reasons, t]);
    // 이유 칩은 다 거래처 방침이라 — 고르면 '거래처 전체'로 (직접 고른 적이 없을 때만)
    if (!picked && !reasons.includes(t)) setScope("vendor");
  };
  const SCOPE = "flex-1 rounded-md px-2 py-2 text-left text-xs leading-snug ";
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={`샘플 안 됨 · ${x.vendor || "거래처 없음"}`} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        <p className="text-stone-600">
          <b className="text-stone-900">{x.name}</b> — 왜 안 된대요?
        </p>
        <div className="flex gap-1 rounded-lg bg-stone-100 p-1">
          {[
            ["item", "이 상품만 안 됨", "품절·이 상품만 샘플 불가 — 거래처 경고는 안 띄워요"],
            ["vendor", "거래처가 샘플 자체를 안 해 줌", "다음에 이 거래처 상품을 담거나 요청할 때 경고해요"],
          ].map(([k, label, hint]) => (
            <button
              key={k}
              type="button"
              aria-pressed={scope === k}
              onClick={() => {
                setScope(k);
                setPicked(true);
              }}
              className={SCOPE + (scope === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500")}
            >
              <b className="block text-[13px]">{label}</b>
              <span className="text-[11px] text-stone-400">{hint}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {REFUSE_REASONS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={reasons.includes(t)}
              onClick={() => flip(t)}
              className={"rounded-full border px-3 py-1.5 text-xs font-medium " + (reasons.includes(t) ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-600")}
            >
              {t}
            </button>
          ))}
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="다른 이유·조건 (예: 월 100만원 이상 거래처만)" className={FIELD} />
        {scope === "vendor" && others.length > 0 && (
          <label className="flex items-start gap-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-700">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="mt-0.5" />
            <span>
              이 거래처에 요청한 다른 상품 {others.length}개도 같이 '안 됨'으로 <span className="text-stone-400">({others.map((y) => y.name).join(", ")})</span>
            </span>
          </label>
        )}
      </div>
      <footer className="flex shrink-0 justify-end gap-2 border-t border-stone-200 p-3">
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm text-stone-500">
          취소
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onSave({ reasons, note: note.trim(), all: scope === "vendor" && all, scope });
          }}
          className="rounded-xl bg-stone-800 px-5 py-2.5 text-sm font-semibold text-white disabled:bg-stone-300"
        >
          안 됨으로 옮기기
        </button>
      </footer>
    </Sheet>
  );
}

// ---------------------------------------------------------------- 옷 종류 비율

// 세원 10/1: "상의·하의 샘플 요청 비율을 알고 싶어. 상의 70% 하의 30%로 소싱되면 상품이 와도 코디하기 어려워지니까."
// **요청 단계 상품**('안 됨' 빼고 — 지금 소싱에 넣어 둔 것)을 옷 종류별로 센다. 처음엔 촬영 전 전체와 고르게 했는데
// 세원: "오늘 소싱에 얼만큼의 비율을 넣어놨는지가 관건이라 그냥 요청만 보여주면 될 것 같아." 코디는 상의 한 벌에 하의 한 벌이라 **상의:하의 = 1:1** 을 기준으로,
// 한쪽이 60%를 넘으면 몇 개 더 요청하면 맞는지 알려 준다. 원피스·세트는 혼자서 한 벌, 아우터·신발·잡화는 걸치는 것이라 기준에서 뺀다.
const MIX_TONE = { 상의: "bg-rose-600", 하의: "bg-stone-700", "원피스·세트": "bg-rose-300", 아우터: "bg-stone-400", "신발·잡화": "bg-amber-300" };
function KindMix({ items, kinds, kind, onKind, label = "" }) {
  const pool = items.filter((x) => x.stage === "request" && !x.refused);
  const count = (k) => pool.filter((x) => (k ? x.kind === k : !kinds.includes(x.kind))).length;
  const rows = [...kinds.map((k) => ({ k, label: k, n: count(k) })), { k: "", label: "종류 없음", n: count("") }].filter((r) => r.n);
  const pct = (n) => Math.round((n / pool.length) * 100);
  const top = count("상의");
  const bottom = count("하의");
  const pair = top + bottom;
  const gap = Math.abs(top - bottom);
  const lean = pair >= 4 && Math.max(top, bottom) / pair > 0.6;
  const advice = !pair
    ? ""
    : lean
      ? `${top > bottom ? "상의" : "하의"}가 ${gap}개 많아요 — ${top > bottom ? "하의" : "상의"}를 ${gap}개 더 요청하면 1:1이에요.`
      : `상의 ${top} : 하의 ${bottom} — 코디하기 괜찮은 비율이에요.`;

  return (
    <div className="mb-3 rounded-xl border border-stone-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-stone-800">
          요청한 옷 종류 비율 {label && <span className="font-medium text-rose-700">· {label}</span>} <span className="font-normal text-stone-400">{pool.length}개</span>
        </span>
      </div>
      {pool.length ? (
        <>
          <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-stone-100">
            {rows.map((r) => (
              <span key={r.label} title={`${r.label} ${r.n}개 · ${pct(r.n)}%`} style={{ width: `${(r.n / pool.length) * 100}%` }} className={(MIX_TONE[r.k] || "bg-stone-200") + " border-r border-white last:border-r-0"} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-1 gap-y-1 text-xs">
            {rows.map((r) => (
              <button
                key={r.label}
                type="button"
                onClick={() => r.k && onKind(kind === r.k ? "" : r.k)}
                className={"flex items-center gap-1.5 rounded-full px-2 py-0.5 " + (kind && kind === r.k ? "bg-stone-800 text-white" : "text-stone-700 hover:bg-stone-100")}
              >
                <span className={"h-2 w-2 rounded-full " + (MIX_TONE[r.k] || "bg-stone-200")} />
                {r.label} <b className="tabular-nums">{r.n}</b>
                <span className={"tabular-nums " + (kind && kind === r.k ? "text-stone-300" : "text-stone-400")}>{pct(r.n)}%</span>
              </button>
            ))}
          </div>
          {advice && <p className={"mt-2 rounded-lg px-2.5 py-1.5 text-xs " + (lean ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800")}>{advice}</p>}
        </>
      ) : (
        <p className="mt-2 text-xs text-stone-400">요청 단계 상품이 없어요.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 재요청 달력

// 세원 10/1: "재요청 모아보기 누르면 위에 캘린더 뜨고 언제 어딜 요청해야 되는지 — 살짝 날짜별로."
// 한 달 달력에 재요청 날짜마다 거래처 이름(두 곳까지 + 외 N). 날짜를 누르면 그날 것만, 다시 누르면 전부. 아래 목록은 날짜별 묶음.
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
// 재요청 달력 · 반납 달력 같이 쓴다 (10/4 세원: "반납·결제 예정도 재요청 모아보기처럼 캘린더로. 언제 반납해야 되는지 한눈에 안 보여서")
// dateOf = 그 상품의 날짜(재요청일 · 반납 기한), label = 제목에 붙는 말
function RetryCalendar({ items, today, day, onDay, dateOf = (x) => x.retryOn, label = "재요청" }) {
  const [ym, setYm] = useState(() => today.slice(0, 7)); // 늘 이번 달부터 — 지난 달에 밀린 건 아래 줄로 알려 준다
  const behind = items.filter((x) => dateOf(x) < `${ym}-01`).length;
  const [y, m] = ym.split("-").map(Number);
  const start = new Date(y, m - 1, 1).getDay();
  const days = new Date(y, m, 0).getDate();
  const byDay = new Map();
  for (const x of items) byDay.set(dateOf(x), [...(byDay.get(dateOf(x)) || []), x]);
  const move = (d) => {
    const t = new Date(y, m - 1 + d, 1);
    setYm(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`);
  };
  const cells = [...Array(start).fill(null), ...Array.from({ length: days }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`)];
  return (
    <div className="mb-3 rounded-xl border border-stone-200 bg-white p-3">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => move(-1)} className="rounded-md px-2 py-1 text-stone-500 hover:bg-stone-100" aria-label="이전 달">
          ‹
        </button>
        <span className="text-sm font-semibold text-stone-800">
          {y}년 {m}월 {label} <span className="font-normal text-stone-400">· 날짜를 누르면 그날 것만</span>
        </span>
        <button type="button" onClick={() => move(1)} className="rounded-md px-2 py-1 text-stone-500 hover:bg-stone-100" aria-label="다음 달">
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-stone-400">
        {WEEK.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((k, i) => {
          if (!k) return <span key={"e" + i} />;
          const list = byDay.get(k) || [];
          const names = [...new Set(list.map((x) => x.vendor || x.name))];
          const past = k < today;
          const soon = !past && daysLeft(k, today) <= 3;
          const tone = !list.length ? "" : past ? "border-rose-300 bg-rose-50" : soon ? "border-amber-300 bg-amber-50" : "border-stone-300 bg-stone-50";
          return (
            <button
              key={k}
              type="button"
              disabled={!list.length}
              onClick={() => onDay(day === k ? "" : k)}
              className={
                "flex min-h-[3.1rem] flex-col items-start rounded-lg border p-1 text-left " +
                (list.length ? tone + " hover:border-stone-500" : "border-transparent") +
                (day === k ? " ring-2 ring-rose-600" : "")
              }
            >
              <span className={"text-[11px] tabular-nums " + (k === today ? "rounded-full bg-stone-800 px-1.5 font-semibold text-white" : "text-stone-500")}>{Number(k.slice(8))}</span>
              {names.slice(0, 2).map((n) => (
                <span key={n} className={"w-full truncate text-[10px] leading-tight font-medium " + (past ? "text-rose-800" : "text-stone-700")}>
                  {n}
                </span>
              ))}
              {names.length > 2 && <span className="text-[10px] text-stone-400">외 {names.length - 2}</span>}
              {list.length > 1 && <span className="mt-auto self-end text-[9px] text-stone-400 tabular-nums">{list.length}개</span>}
            </button>
          );
        })}
      </div>
      {behind > 0 && <p className="mt-2 text-xs font-medium text-rose-700">이전 달에 {label} 날짜가 지난 것 {behind}개 — 아래 목록 맨 위에 있어요.</p>}
      {day && (
        <button type="button" onClick={() => onDay("")} className="mt-2 text-xs text-stone-500 underline">
          {dayTitle(day)}만 보는 중 — 전부 보기
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 삼촌에게 보낼 픽업 목록

// 세원 10/1: "픽업 요청 모아보기 누르면 오늘 받을 상품들이 나오잖아? 삼촌한테 '그랑블루/디오트 1층 J24' 이렇게 보내거든. 쫙 정리한 내용이 딱 나왔으면."
// 거래처마다 한 줄(같은 거래처 상품이 여럿이어도 한 번), 건물·층 순서로. 위치는 상품에 적힌 것, 없으면 돈 › 거래처 주소.
// 세원 10/1: 사입은 위치 옆에 대납금 — "플레이 PLAY / NPH(남평화) 3층 60 - 18000원 이런 식으로" (그 거래처 사입 상품의 도매가 × 수량 합)
function PickupList({ items, vendors }) {
  const [note, setNote] = useState("");
  const seen = new Map();
  for (const x of items) {
    const v = vendors.find((y) => y.id === x.vendorId);
    const name = v?.name || x.vendor || "거래처 없음";
    const cur = seen.get(name) || { place: (x.place || v?.address || "").trim(), pay: 0, noPrice: false };
    cur.pay += buyAmount(x);
    if (x.type === "buy" && !Number(x.price)) cur.noPrice = true;
    seen.set(name, cur);
  }
  const rows = [...seen.entries()].sort((a, b) => a[1].place.localeCompare(b[1].place, "ko", { numeric: true }));
  const lines = rows.map(([n, r]) => (r.place ? `${n} / ${r.place}` : n) + (r.pay ? ` - ${r.pay}원` : ""));
  const text = lines.join("\n");
  const total = rows.reduce((t, [, r]) => t + r.pay, 0);
  const missing = rows.filter(([, r]) => r.noPrice).map(([n]) => n);
  return (
    <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-emerald-900">삼촌에게 보낼 픽업 목록 · 거래처 {lines.length}곳</span>
        <button type="button" onClick={async () => setNote((await copy(text)) ? "복사했어요" : "복사가 막혔어요 — 글을 끌어서 복사해 주세요")} className="flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white">
          <Copy size={12} /> 복사
        </button>
      </div>
      <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap text-stone-800 select-all">{text}</pre>
      {total > 0 && <p className="mt-1.5 border-t border-emerald-200 pt-1.5 text-xs font-semibold text-emerald-900">사입 대납 합계 {total.toLocaleString("ko-KR")}원</p>}
      {missing.length > 0 && <p className="mt-1 text-xs text-amber-800">도매가가 비어 대납금에서 빠진 사입: {missing.join(", ")} — 상품을 눌러 도매가를 적어 주세요.</p>}
      {note && <p className="mt-1 text-xs text-emerald-800">{note}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 신상마켓에서 담기 안내

function ClipGuide({ onClose }) {
  const link = useRef(null);
  const [ready, setReady] = useState(false);
  // React 는 javascript: 주소를 막는다 — 그린 뒤에 직접 넣는다. 읽는 코드(clip.js)도 단추 안에 같이 넣어 둔다(불러오기가 막힐 때 쓸 것)
  useEffect(() => {
    let alive = true;
    fetch("/clip.js?t=" + Date.now(), { cache: "no-store" })
      .catch(() => fetch("/clip.js"))
      .then((r) => r.text())
      .then((core) => {
        if (!alive) return;
        link.current?.setAttribute("href", bookmarklet(window.location.origin, core));
        setReady(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Sheet onClose={onClose}>
      <SheetHead title="신마에서 한 번에 담기" onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm leading-relaxed text-stone-700">
        <p>
          신마는 밖에서 자동으로 읽어 오는 걸 막아 둬서, <b>세원님이 보고 있는 상품 화면에서 단추를 한 번 누르면</b> 그 화면의 사진·상품명·거래처·위치·가격·색상·사이즈·혼용률을 그대로 담아 오게 했어요.
        </p>
        <ol className="space-y-3">
          <li className="rounded-xl border border-stone-200 p-3">
            <b className="text-stone-900">① 아래 단추를 즐겨찾기 막대로 끌어다 놓기</b>
            <p className="mt-1 text-xs text-stone-500">막대가 안 보이면 크롬에서 Ctrl + Shift + B. 예전에 끌어다 놓은 '포클로에 담기'가 있으면 지우고 다시 놓아 주세요.</p>
            <a
              ref={link}
              onClick={(e) => e.preventDefault()}
              className={"mt-2 inline-flex cursor-grab items-center gap-1.5 rounded-full bg-rose-700 px-4 py-2 text-sm font-semibold text-white shadow active:cursor-grabbing " + (ready ? "" : "opacity-50")}
            >
              <MousePointerClick size={15} /> 포클로에 담기
            </a>
          </li>
          <li className="rounded-xl border border-stone-200 p-3">
            <b className="text-stone-900">② 신마에서 상품을 연 채로 그 즐겨찾기 누르기</b>
            <p className="mt-1 text-xs text-stone-500">
              작은 창이 뜨면서 '요청' 단계에 바로 담기고, 거래처도 돈 › 거래처와 이어져요(없으면 새로 등록). 제품 설명에 적힌 전화·카톡·인스타도 같이 넣어요 — 접혀 있으면 단추가 알아서 펼쳐서 읽어요. 창은 그대로 두고 다음 상품에서 또
              누르세요.
            </p>
          </li>
          <li className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
            <b className="text-stone-900">③ 여러 개 한 번에 — 목록 화면에서 누르기</b>
            <p className="mt-1 text-xs text-stone-500">
              상품을 열지 않은 목록(매장 상품·찜 목록)에서 즐겨찾기를 누르면 아래에 '여러 개 담기' 막대가 떠요. 담을 상품 사진을 눌러 고르고(번호가 붙어요, 다시 누르면 빠져요) 'N개 담기'를 누르면, 단추가 상품을 하나씩
              열어 읽고 닫아요 — 그동안 화면은 건드리지 말고 기다려 주세요. 작은 창에 차례로 담겨요. 그만두려면 '그만'·'멈추기' 또는 즐겨찾기를 한 번 더.
            </p>
          </li>
        </ol>
        <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500">폰에서는 이 단추를 쓸 수 없어요. 폰에서는 '직접 넣기'에 링크를 붙이고 캡처를 넣어 주세요.</p>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- 한 화면 흐름

const TABS = [...STAGES.map(([k, label]) => [k, label]), ["drop", "보류·드랍"], ["returns", "반납·결제 예정"], ["returned", "반납 완료"], ["trash", "휴지통"]];

// 신상 관리 목록 찾기 — 띄어쓰기 무시 · 여러 낱말이면 전부 (12/11, 코디 만들기 찾기와 같게)
const bareQ = (t) => String(t || "").toLowerCase().replace(/\s+/g, "");
const qHit = (x, words) => !words.length || words.every((w) => bareQ(`${x.name} ${x.vendor} ${x.place} ${x.memo || ""} ${x.pocloName || ""} ${x.c24No || ""}`).includes(w));

// 카드는 한 번에 PAGE 개씩 (10/26 — 폰에서 탭 바꿀 때 1.3~1.6초 멈추던 것). 묶음을 차례로 채우다 limit 에서 자른다
const PAGE = 30;
const cut = (groups, limit) => {
  let left = limit;
  const out = [];
  for (const g of groups) {
    if (left <= 0) break;
    const list = g.list.slice(0, left);
    left -= list.length;
    out.push(list.length === g.list.length ? g : { ...g, list });
  }
  return out;
};
// 카드가 빠졌을 때 '어디로 갔나' 찾는 순서 — 끝난 곳 먼저(반납 완료로 간 샘플은 단계 탭에도 걸리지만 반납 완료라고 알려야 맞다)
const WHERE = ["returned", "trash", "drop", "returns", "done", "shot", "pick", "arrived", "request"];
// 별표 상품만 볼 때 묶는 순서 (10/21 세원: "신상 관리에서 별표 상품 누르면 요청, 입고·픽 다 보여 줄 수 있어?") — 탭과 상관없이 한 화면에
const STAR_STAGES = ["request", "arrived", "pick", "shot", "back", "drop"];

export default function Pipeline({ d, online, vendors, onVendor, dealt }) {
  const today = dayKey();
  const vmap = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const items = useMemo(
    () =>
      d.items.map(normalize).map((x) => {
        const v = x.vendorId && vmap.get(x.vendorId);
        return v && v.name !== x.vendor ? { ...x, vendor: v.name } : x;
      }),
    [d.items, vmap],
  );
  const [tab, setTab] = useState("request");
  const [type, setType] = useState("");
  const [kind, setKind] = useState("");
  const [q, setQ] = useState("");
  const qBox = useRef(null);
  const [weekOnly, setWeekOnly] = useState(false);
  // 소싱한 날 (10/12 세원: "소싱은 보통 일주일에 한 번(가끔 두 번) 거래처에 연락을 쫙 돌리는데, 요청란에서 날짜별로도 —
  // 보통은 지금처럼, 소싱한 날짜를 누르면 그날 신마에서 담기를 누른 상품만") — 담은 날(createdAt, 이 기기 시각)
  const [srcDay, setSrcDay] = useState("");
  const [dayTo, setDayTo] = useState(""); // 고른 날 상품을 옮길 날
  const [reqOnly, setReqOnly] = useState(""); // 요청 탭 모아보기: "" | "asked"(요청함만 — 픽업 요청 안 켠 것) | "pickup"(픽업 요청) | "retryOn"(재요청) | "neither"(둘 다 안 함)
  const [retryDay, setRetryDay] = useState(""); // 재요청 달력에서 고른 날 (비우면 전부)
  const [dueDay, setDueDay] = useState(""); // 반납 달력에서 고른 날
  const [backOnly, setBackOnly] = useState(false); // 반납·결제 예정 — 반납 등록한 것만
  const [noDetail, setNoDetail] = useState(false); // 반납·결제 예정·입고·픽·촬영·등록 — 디테일컷 아직 안 찍은 것만 (10/12)
  const [mateOf, setMateOf] = useState(""); // 반납·결제 예정 — 이 거래처만 보기 (10/15)
  // 소싱 관리 '제일 잘 맞음' 별표 (10/21) — 소싱 회차(shoot_sessions)를 읽어 상품마다 어느 소싱에서 골랐나
  const [sessions, setSessions] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = () => loadKey("shoot_sessions", online, { items: [] }).then((v) => alive && setSessions(v.items || [])).catch(() => {});
    load();
    const off = onSettingsChange((k) => k === "shoot_sessions" && load());
    const stop = watchKeys(["shoot_sessions"], load, 15000);
    return () => {
      alive = false;
      off();
      stop();
    };
  }, [online]);
  const stars = useMemo(() => starsOf(sessions, items, d.tags), [sessions, items, d.tags]);
  const [starOnly, setStarOnly] = useState(false); // 별표 상품만 (10/21 — 샘플 내려올 때 별표만 보고 중요 행거로)
  const detailTab = ["returns", "arrived", "pick", "shot"].includes(tab);
  const [edit, setEdit] = useState(null); // {item, pay?}
  const [guide, setGuide] = useState(false);
  const [msgFor, setMsgFor] = useState(null);
  const [refuseFor, setRefuseFor] = useState(null);
  const [undoFor, setUndoFor] = useState(null); // 방금 목록에서 빠진 카드 {id, name, to, back, n} — '되돌리기' (12/8)
  // 거래처 반납을 눌러도 카드가 그 자리에 (12/9 세원: "폰으로 거래처 반납 버튼 누르면 밑으로 내려가지고 무슨 버튼 뜨는데 그거 없애줄 수 있어? 눌러도 그자리 그대로")
  // — 이 탭을 보는 동안은 방금 반납한 카드를 원래 기한 묶음·달력·위 개수에 그대로 두고 '✓ 반납함'(다시 누르면 취소)으로만 바꾼다. 아래 검은 '되돌리기' 알림도 안 띄운다.
  //   탭을 바꾸거나 화면을 다시 열면 반납 완료로 간다. {vk: 보던 탭, ids: {상품 id: 누르기 전 반납 기한}}
  const vk = tab + (starOnly ? "*" : "");
  const [stay, setStay] = useState({ vk, ids: {} });
  if (stay.vk !== vk) setStay({ vk, ids: {} }); // 탭이 바뀌면 비움 (그리는 중 고치기 — React 가 바로 다시 그림)
  const keep = (x) => stay.vk === vk && !!stay.ids[x.id] && !!x.returnedOn;
  const dueKey = (x) => dueOf(x) || (keep(x) ? stay.ids[x.id] : "");
  const [extendFor, setExtendFor] = useState(null); // 반납 기한 연장 창 (10/4)
  const [measureFor, setMeasureFor] = useState(null); // 실측 재기 창 (10/6)
  const ext = extendOps(d.saveItems, today);

  // 담아 둔 상품을 돈 › 거래처와 잇는다 (10/1 세원: "거래처에 어차피 등록해야 하는데 없으면 추가, 있으면 매칭")
  // 신상마켓에서 담은 것(goodsId 있음) 중 아직 안 이어진 것만 — 이름은 한글 먼저로 고치고, 상품명도 다듬는다.
  const linking = useRef(false);
  useEffect(() => {
    if (linking.current || !onVendor) return;
    const todo = items.filter((x) => x.goodsId && x.vendor && x.place && !x.vendorId);
    if (!todo.length) return;
    linking.current = true;
    (async () => {
      let known = [...vendors];
      const patches = [];
      for (const x of todo) {
        let v = findVendor(x.vendor, x.place, known, x.contact);
        if (!v) {
          const fill = vendorFill({ phone: "", memo: "" }, x.contact) || { phone: "", memo: "" };
          v = onVendor({ name: vendorName(x.vendor), address: x.place || "", phone: fill.phone, memo: [fill.memo, "신상 관리에서 등록"].filter(Boolean).join(" / ") });
          known = [...known, v];
        }
        patches.push({ id: x.id, vendor: v.name, vendorId: v.id, name: cleanName(x.fullName || x.name) });
      }
      await d.saveItems((val) => ({ ...val, items: (val.items || []).map((it) => ({ ...it, ...(patches.find((p) => p.id === it.id) || {}) })) }));
      linking.current = false;
    })();
  }, [items, vendors, onVendor]); // eslint-disable-line react-hooks/exhaustive-deps

  // 반납 등록(back)은 반납·결제 예정에. 입고일이 없어 기한을 못 세는 것만 보류·드랍에 남겨 둔다(안 보이는 상품이 없게)
  const inTab = (x, t) =>
    t === "returns" ? !!dueOf(x) : t === "returned" ? x.type !== "buy" && closed(x) : t === "drop" ? x.stage === "drop" || (x.stage === "back" && !dueOf(x) && !closed(x)) : x.stage === t;
  const count = (t) => items.filter((x) => inTab(x, t)).length;
  const dues = items.filter((x) => dueKey(x)).map((x) => daysLeft(dueKey(x), today)); // 방금 반납해 자리에 남긴 카드도 센다 — 위 단추가 사라지며 화면이 당겨지지 않게
  const overdue = dues.filter((n) => n < 0).length;
  const soon = dues.filter((n) => n >= 0 && n <= 3).length;
  const retry = items.filter((x) => x.stage === "request" && x.retryOn && x.retryOn <= today).length;
  // 별표 상품 중 아직 끝나지 않은 것 (등록 끝·휴지통·반납 끝은 빼고) — 단계마다 몇 개
  const starItems = items.filter((x) => stars.has(x.id) && !["done", "trash"].includes(x.stage) && !x.returnedOn);
  const starLive = starItems.length;

  const madeOn = sourcedOf;
  // 고른 날 상품을 통째로 다른 날로 (10/12 세원: "소싱한 날도 변경할 수 있게") — 요청 단계 상품만
  const moveDay = async (from, to) => {
    if (!to || to === from) return;
    d.saveItems((val) => ({ ...val, items: (val.items || []).map((it) => (normalize(it).stage === "request" && sourcedOf(it) === from ? { ...it, sourcedOn: to } : it)) }));
    setSrcDay(to);
    setDayTo("");
  };
  const srcDays = useMemo(() => {
    const m = new Map();
    for (const x of items) if (x.stage === "request" && madeOn(x)) m.set(madeOn(x), (m.get(madeOn(x)) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  // 고른 날의 요청 상품이 다 넘어가 버렸으면 전체로
  const day = srcDays.some(([k]) => k === srcDay) ? srcDay : "";

  // 등록 탭 촬영일 (11/9 세원: "4 등록에 코디에 촬영 날짜 짜놓은대로 버튼 — 요청에 소싱한 날 버튼 만든 것처럼") — 그 상품이 든 코디의 촬영일(shootDate).
  // 한 상품이 여러 코디(아더컬러 재촬영)에 들었으면 그 날들 모두에 센다. 코디에 없으면 상품의 촬영 차수 날짜 → 촬영 끝난 날(shotOn), 그것도 없으면 '촬영일 없음'.
  const [shotDay, setShotDay] = useState("");
  const codiDays = useMemo(() => {
    const byItem = new Map();
    const ups = new Map(); // 촬영일 → 그날 코디의 업로드 날짜들 (칩에 마우스를 올리면)
    for (const c of d.codis || []) {
      if (!c.shootDate) continue;
      for (const id of c.itemIds || []) byItem.set(id, [...new Set([...(byItem.get(id) || []), c.shootDate])]);
      if (c.uploadOn) ups.set(c.shootDate, [...new Set([...(ups.get(c.shootDate) || []), c.uploadOn])].sort());
    }
    return { byItem, ups };
  }, [d.codis]);
  const shotDaysOf = (x) => {
    const got = codiDays.byItem.get(x.id);
    if (got) return got;
    const rounds = [...new Set(shootsOf(x).map((r) => r.on).filter(Boolean))];
    return rounds.length ? rounds : x.shotOn ? [x.shotOn] : [];
  };
  const regDays = useMemo(() => {
    const m = new Map();
    for (const x of items) {
      if (x.stage !== "shot") continue;
      const ks = shotDaysOf(x);
      for (const k of ks.length ? ks : ["none"]) m.set(k, (m.get(k) || 0) + 1);
    }
    const dated = [...m.entries()].filter(([k]) => k !== "none").sort((a, b) => b[0].localeCompare(a[0]));
    return m.has("none") ? [...dated, ["none", m.get("none")]] : dated;
  }, [items, codiDays]); // eslint-disable-line react-hooks/exhaustive-deps
  const sday = regDays.some(([k]) => k === shotDay) ? shotDay : "";
  const onShotDay = (x) => (sday === "none" ? !shotDaysOf(x).length : shotDaysOf(x).includes(sday));
  const shortTitle = (k) => dayTitle(k).replace(/^(\d+)월 (\d+)일/, "$1/$2");

  const weekAgo = shiftDay(today, -6);
  // 10/26 세원: "ERP 에 정보가 쌓이니까 렉 걸리는 거 해결할 수 있는 방법은?" — 폰 속도로 재 보니 탭을 바꾸거나 찾기를 지울 때마다
  // 그 탭 카드 100여 개(보류·드랍 130 · 입고·픽 112)를 다 그려 1.3~1.6초 멈췄다 → 찾기는 입력을 먼저 받고(dq) 목록은 뒤에서,
  // 카드는 PAGE 개씩만 그리고 아래로 내리면 더(MoreCards). 묶음 제목의 개수는 전체 그대로.
  const dq = useDeferredValue(q);
  // 찾기는 띄어쓰기를 무시하고, 여러 낱말이면 전부 들어간 것 — 코디 만들기 찾기와 같게 (12/11 '허니와플'로 붙여 치면 '허니 와플 롱슬리브'를 못 찾던 것)
  const qWords = useMemo(() => dq.trim().split(/\s+/).filter(Boolean).map(bareQ), [dq]);
  // t 탭에 보일 상품인가 — 지금 탭 목록(shown)과 '다른 탭에 N개 있어요'가 같은 조건을 쓴다(눌러서 간 탭에 정말 보이게)
  const passOf = (t) => {
    const detailT = ["returns", "arrived", "pick", "shot"].includes(t);
    return (x) =>
      (inTab(x, t) || (t === "returns" && keep(x))) &&
      (!type || (x.type || "sample") === type) &&
      (!kind || x.kind === kind) &&
      (!weekOnly || t !== "pick" || (x.pickedOn || "") >= weekAgo) &&
      (!reqOnly || t !== "request" || reqHit(x, reqOnly)) &&
      (!day || t !== "request" || madeOn(x) === day) &&
      (!sday || t !== "shot" || onShotDay(x)) &&
      (!retryDay || reqOnly !== "retryOn" || x.retryOn === retryDay) &&
      (!dueDay || t !== "returns" || dueKey(x) === dueDay) &&
      (!backOnly || t !== "returns" || x.stage === "back") &&
      (!noDetail || !detailT || !x.detailShot) &&
      (!mateOf || t !== "returns" || mateKey(x) === mateOf) &&
      qHit(x, qWords);
  };
  const shown = useMemo(() => {
    if (starOnly)
      return items.filter((x) => stars.has(x.id) && !["done", "trash"].includes(x.stage) && (!x.returnedOn || keep(x)) && (!type || (x.type || "sample") === type) && (!kind || x.kind === kind) && qHit(x, qWords));
    return items.filter(passOf(tab));
  }, [items, tab, type, kind, qWords, weekOnly, weekAgo, reqOnly, retryDay, dueDay, backOnly, day, sday, codiDays, noDetail, mateOf, starOnly, stars, stay]); // eslint-disable-line react-hooks/exhaustive-deps
  // 지금 탭엔 없는데 다른 탭에 있으면 (12/11 — 세원이 다른 탭에서 우리 상품명으로 찾다가 못 찾음) → 빈 칸에 '다른 탭에 N개 있어요 (등록 1)', 누르면 그 탭으로
  const elsewhere = useMemo(() => {
    if (starOnly || !qWords.length || shown.length) return [];
    return TABS.filter(([k]) => k !== tab)
      .map(([k, label]) => [k, label, items.filter(passOf(k)).length])
      .filter(([, , n]) => n > 0);
  }, [items, tab, type, kind, qWords, weekOnly, weekAgo, reqOnly, retryDay, dueDay, backOnly, day, sday, codiDays, noDetail, mateOf, starOnly, stars, stay, shown.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [limit, more] = useLimit(PAGE, [tab, type, kind, dq, weekOnly, reqOnly, retryDay, dueDay, backOnly, day, sday, noDetail, mateOf, starOnly].join("|"));

  // 같은 거래처에 같이 반납할 것 (10/15 세원: "니트홀릭 1번 제품을 포장하는데 니트홀릭 상품을 2개 더 포장해야 되는데, 거래처 찾기에서 또 쳐서 확인해야 돼 —
  // 1번 포장하면서 알 수 있게, 옆에 쪼그맣게 안 거슬리게") — 반납·결제 예정에 있는 같은 거래처 상품(다른 기한 묶음 것도). 누르면 그 거래처만.
  const returnMates = useMemo(() => {
    const m = new Map();
    for (const x of items) {
      if ((!inTab(x, "returns") || x.returnedOn) && !keep(x)) continue; // 자리에 남긴 반납 카드도 — 옆 카드의 '○개 더' 줄이 갑자기 사라지지 않게
      const k = mateKey(x);
      if (k) m.set(k, [...(m.get(k) || []), x]);
    }
    return m;
  }, [items, stay]); // eslint-disable-line react-hooks/exhaustive-deps
  const matesFor = (x) => {
    if (tab !== "returns" || mateOf) return null;
    const others = (returnMates.get(mateKey(x)) || []).filter((y) => y.id !== x.id);
    if (!others.length) return null;
    return { n: others.length, left: others.filter((y) => !y.packed && !y.returnedOn).length, name: x.vendor, onShow: () => setMateOf(mateKey(x)) };
  };

  // 묶음 — 요청은 거래처별(카톡을 거래처마다 보내니까), 반납·결제 예정은 기한 날짜별, 반납 완료는 반납한 날짜별
  const groups = useMemo(() => {
    const by = (keyOf, sort) => {
      const m = new Map();
      for (const x of shown) m.set(keyOf(x), [...(m.get(keyOf(x)) || []), x]);
      return [...m.entries()].sort(sort);
    };
    // 별표 상품만 — 단계마다 한 묶음 (요청에는 픽업 요청 몇 개인지)
    if (starOnly)
      return [...STAR_STAGES, ...new Set(shown.map((x) => x.stage).filter((st) => !STAR_STAGES.includes(st)))]
        .map((st) => {
          const l = shown.filter((x) => x.stage === st);
          const pk = st === "request" ? l.filter((x) => x.pickup).length : 0;
          return l.length > 0 && { id: `star-${st}`, title: `★ ${stageName(st)} · ${l.length}개`, sub: pk ? `픽업 요청 ${pk}` : "", tone: "text-amber-900", list: l };
        })
        .filter(Boolean);
    // 재요청 모아보기 — 재요청할 날짜별로 (지난 날짜는 빨갛게)
    if (tab === "request" && reqOnly === "retryOn")
      return by((x) => x.retryOn, (a, b) => a[0].localeCompare(b[0])).map(([day, l]) => {
        const n = daysLeft(day, today);
        const when = n < 0 ? `${-n}일 지남` : n === 0 ? "오늘" : n === 1 ? "내일" : `${n}일 뒤`;
        return { title: `${dayTitle(day)} · ${when} · ${l.length}개`, sub: [...new Set(l.map((x) => x.vendor).filter(Boolean))].join(", "), tone: n < 0 ? "text-rose-700" : n === 0 ? "text-amber-700" : "text-stone-700", list: l };
      });
    if (tab === "request")
      return by((x) => x.vendor || "거래처 없음", (a, b) => a[0].localeCompare(b[0], "ko")).map(([t, l]) => {
        const c = l.find((x) => contactLines(x.contact).length)?.contact;
        const v = vendors.find((v) => v.id === l[0].vendorId);
        const vid = l[0].vendorId;
        // 거래해 본 곳 — 매입 장부에 장끼가 있거나, 샘플이 요청 다음 단계까지 간 적이 있다
        const known = !!vid && (dealt?.has(vid) || items.some((x) => x.vendorId === vid && x.stage !== "request" && !x.refused));
        return { title: `${t} · ${l.length}`, sub: [c?.kakao && `카톡 ${c.kakao}`, c?.mobile || v?.phone || c?.tel].filter(Boolean).join(" · "), list: l, refusals: refusalsOf(d.refusals, vid, t), req: { vendorId: vid, vendor: t, place: l.find((x) => x.place)?.place || v?.address || "", phone: v?.phone || "", memo: v?.memo || "", kind: known ? "again" : "first" } };
      });
    if (tab === "returns")
      return by(dueKey, (a, b) => a[0].localeCompare(b[0])).map(([due, l]) => {
        const n = daysLeft(due, today);
        return { title: `${dayTitle(due)} · ${dueLabel(n)} · ${l.length}개`, tone: n < 0 ? "text-rose-700" : n <= 3 ? "text-amber-700" : "text-stone-600", list: l };
      });
    if (tab === "drop") {
      // 10/5: 샘플 안 됨과 보류가 섞여 하나하나 찾기 어려웠다 → 두 묶음
      const no = shown.filter((x) => x.refused);
      const hold = shown.filter((x) => !x.refused);
      return [
        no.length && { title: `샘플 안 됨 · ${no.length}개`, tone: "text-rose-700", list: no },
        hold.length && { title: `보류 · ${hold.length}개`, tone: "text-stone-600", list: hold },
      ].filter(Boolean);
    }
    if (tab === "returned")
      return by((x) => x.returnedOn || x.paid?.on || "", (a, b) => b[0].localeCompare(a[0])).map(([day, l]) => ({ title: day ? `${dayTitle(day)} · ${l.length}개` : `날짜 없음 · ${l.length}개`, list: l }));
    return [{ title: "", list: shown }];
  }, [shown, tab, today, vendors, dealt, items, d.refusals, reqOnly, starOnly, stay]); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (x) => (p) => {
    // '요청으로 되돌리기' — 잘못 누른 것이니 그 거절 기록도 지운다
    if (x.refused && p.refused === false) d.saveRefusals((v) => ({ ...v, items: (v.items || []).filter((r) => !(r.itemIds || []).includes(x.id)) }));
    // 바뀐 칸만 (단계 옮기기는 moveTo 가 상품 전체를 돌려줘서 — 통째로 쓰면 다른 데서 고친 걸 되돌린다, 10/27)
    const ch = changedOf({ ...x, ...p }, x);
    if (!Object.keys(ch).length) return Promise.resolve();
    // 이 탭에서 빠지는 카드면 아래에 '○○ → 반납 완료 · 되돌리기' (12/8 — 잘못 눌러도 어디로 갔는지 보이고 바로 되돌린다)
    const after = { ...x, ...p };
    // 반납·결제 예정에서 '거래처 반납' — 카드는 그 자리에 '✓ 반납함'으로 남기고 알림은 안 띄운다 (12/9)
    if (p.returnedOn && !x.returnedOn && dueOf(x) && (tab === "returns" || (starOnly && x.stage === "back"))) {
      setStay((s) => ({ vk, ids: { ...(s.vk === vk ? s.ids : {}), [x.id]: dueOf(x) } }));
      return d.saveItems(upsert({ id: x.id, ...ch }));
    }
    if (!starOnly && inTab(x, tab) && !inTab(after, tab)) {
      markVanish();
      const to = (WHERE.map((t) => TABS.find(([k]) => k === t)).find((t) => t && t[0] !== tab && inTab(after, t[0])) || [null, "다른 곳"])[1];
      setUndoFor({ id: x.id, name: x.name || "상품", to, back: Object.fromEntries(Object.keys(ch).map((k) => [k, x[k]])), n: Date.now() });
    }
    return d.saveItems(upsert({ id: x.id, ...ch }));
  };
  const undo = () => {
    const u = undoFor;
    if (!u) return;
    setUndoFor(null);
    d.saveItems(upsert({ id: u.id, ...u.back }));
  };
  useEffect(() => {
    if (!undoFor) return;
    const t = setTimeout(() => setUndoFor(null), 8000);
    return () => clearTimeout(t);
  }, [undoFor]);

  // '안 됨' — 상품(과 고르면 같은 거래처의 다른 요청 상품)을 보류·드랍으로, 이유는 거래처 기록으로
  const refuse = async ({ reasons, note, all, scope }) => {
    const x = refuseFor;
    const same = (y) => y.stage === "request" && (x.vendorId ? y.vendorId === x.vendorId : !!x.vendor && y.vendor === x.vendor);
    const targets = [x, ...(all ? items.filter((y) => y.id !== x.id && same(y)) : [])];
    const ids = targets.map((t) => t.id);
    const why = reasons.length || note ? refusalText({ reasons, note }) : "";
    // 창은 바로 닫고 저장은 뒤에서 (10/27 — 저장 끝날 때까지 기다리느라 단추가 안 눌린 것처럼 보였다)
    setRefuseFor(null);
    d.saveItems((val) => ({ ...val, items: (val.items || []).map((it) => (ids.includes(it.id) ? { ...it, stage: "drop", refused: true, refusedOn: today, refusedWhy: why } : it)) }));
    d.saveRefusals((v) => ({
      ...v,
      items: [{ id: newId("r"), itemIds: ids, vendorId: x.vendorId || "", vendor: x.vendor || "", scope, reasons, note, on: today, item: targets.map((t) => t.name).join(", ") }, ...(v.items || [])],
    }));
  };

  // '카톡 글 복사' — 누르는 그 자리에서 복사를 시작하고(브라우저는 누른 순간에만 복사를 허락한다) 확인 창을 연다
  const openMsg = (g) => {
    const fresh = g.list.filter((x) => !x.asked);
    const picks = (fresh.length ? fresh : g.list).map((x) => x.id);
    const names = g.list.filter((x) => picks.includes(x.id)).map(askName).filter(Boolean);
    // 복사는 누른 이 순간에 시작하고(그래야 허락된다), 창은 기다리지 않고 바로 연다
    const copied = copy(requestText(d.msgs[g.req.kind], names));
    setMsgFor({ ...g.req, list: g.list, picks, copied });
  };
  const markAsked = (ids) => d.saveItems((val) => ({ ...val, items: (val.items || []).map((it) => (ids.includes(it.id) ? { ...it, asked: true, askedOn: today } : it)) }));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setGuide(true)} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2.5 text-sm font-semibold text-white">
          <MousePointerClick size={16} /> 신마에서 담기
        </button>
        <button type="button" onClick={() => setEdit({ item: {} })} className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-medium text-stone-700">
          <Plus size={16} /> 직접 넣기
        </button>
        {(overdue > 0 || soon > 0 || retry > 0 || starLive > 0) && (
          <span className="flex flex-wrap items-center gap-1.5 text-xs">
            {starLive > 0 && (
              <button
                type="button"
                onClick={() => setStarOnly(!starOnly)}
                aria-pressed={starOnly}
                title="소싱 관리 레퍼런스에서 '제일 잘 맞음'으로 고른 상품 — 단계마다 몇 개인지 아래에 보여요"
                className={"flex items-center gap-1 rounded-full px-2.5 py-1.5 font-semibold " + (starOnly ? "bg-amber-950 text-amber-50" : "bg-amber-400 text-amber-950")}
              >
                <Star size={12} className={starOnly ? "fill-amber-300 text-amber-300" : "fill-amber-950"} /> 별표 상품 {starLive}
              </button>
            )}
            {overdue > 0 && (
              <button type="button" onClick={() => setTab("returns")} className="flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1.5 font-semibold text-white">
                <AlertTriangle size={12} /> 반납 초과 {overdue}
              </button>
            )}
            {soon > 0 && (
              <button type="button" onClick={() => setTab("returns")} className="rounded-full bg-amber-400 px-2.5 py-1.5 font-semibold text-amber-950">
                3일 안 반납 {soon}
              </button>
            )}
            {retry > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTab("request");
                  setReqOnly("retryOn");
                }}
                className="rounded-full bg-stone-800 px-2.5 py-1.5 font-semibold text-white">
                재요청할 것 {retry}
              </button>
            )}
          </span>
        )}
      </div>

      {starOnly && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-950 ring-1 ring-amber-200">
          <Star size={13} className="fill-amber-500 text-amber-500" />
          <b className="mr-1">별표 상품 전부 — 단계와 상관없이</b>
          {STAR_STAGES.map((k) => [k, stageName(k), starItems.filter((x) => x.stage === k).length])
            .filter(([, , n]) => n > 0)
            .map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                onClick={() => document.getElementById(`star-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                title="그 묶음으로"
                className="rounded-full bg-white px-2.5 py-1 font-semibold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100"
              >
                {label} {n}
              </button>
            ))}
          <span className="text-amber-800/70">· 샘플이 내려오면 입고·픽 묶음에서 별표만 따로 빼 두세요</span>
          <button type="button" onClick={() => setStarOnly(false)} className="ml-auto font-medium text-amber-900 hover:underline">
            다 보기
          </button>
        </div>
      )}

      {!starOnly && (
      <KindMix
        items={tab === "request" && day ? items.filter((x) => madeOn(x) === day) : items}
        label={tab === "request" && day ? `${shortTitle(day)} 소싱` : ""}
        kinds={d.tags.clothes}
        kind={kind}
        onKind={setKind}
      />
      )}

      <div className="mb-2 flex gap-1 overflow-x-auto rounded-xl bg-stone-100 p-1 text-sm [scrollbar-width:none]">
        {TABS.map(([k, label], i) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setTab(k);
              setStarOnly(false);
            }}
            className={"flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 font-medium " + (tab === k && !starOnly ? "bg-white text-stone-900 shadow-sm" : "text-stone-500") + (i === STAGES.length ? " ml-auto" : "")}
          >
            {i < STAGES.length && <span className="text-[11px] text-stone-400">{i + 1}</span>}
            {label}
            <span className={tab === k && !starOnly ? "text-rose-700" : "text-stone-400"}>{count(k)}</span>
          </button>
        ))}
      </div>
      {!starOnly && (
        <>
      <p className="mb-2 px-1 text-xs text-stone-500">
        {tab === "returns"
          ? `입고일 포함 ${RETURN_DAYS}일째를 반납 기한으로 저절로 계산해요(10/1 입고 → 10/${RETURN_DAYS}). 일부만 사면 '샘플 결제'에 적고, 나머지를 보냈으면 '거래처 반납' → '반납 완료'로 넘어가요.`
          : tab === "returned"
            ? "거래처에 반납했거나 받은 걸 전부 결제한 샘플이에요. 반납한 날짜별로 모았어요."
            : tab === "drop"
              ? "거래처가 샘플이 안 된다고 한 상품(샘플 안 됨)과 보류한 상품이에요. 반납 등록한 샘플은 '반납·결제 예정'에 있어요. 안 되는 상품은 '휴지통'으로 — 다음에 신마에서 같은 상품을 담으면 막아 줘요."
              : tab === "trash"
              ? "버린 상품이에요. 신마에서 같은 상품을 다시 담으려고 하면 '휴지통에 버린 상품'이라고 막아요."
              : STAGES.find(([k]) => k === tab)?.[2]}
      </p>

      {tab === "request" && srcDays.length > 0 && (
        <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs [scrollbar-width:none]">
          <span className="shrink-0 font-medium text-stone-500">소싱한 날</span>
          {[["", "전체", items.filter((x) => x.stage === "request").length], ...srcDays.map(([k, n]) => [k, shortTitle(k), n])].map(([k, label, n]) => (
            <button
              key={k || "all"}
              type="button"
              onClick={() => {
                setSrcDay(k);
                setDayTo("");
              }}
              aria-pressed={day === k}
              title={k ? `${dayTitle(k)}에 담은 상품만` : "요청 단계 상품 전부"}
              className={"shrink-0 rounded-full border px-3 py-1 font-medium whitespace-nowrap " + (day === k ? "border-stone-800 bg-stone-800 text-white" : "border-stone-200 bg-white text-stone-600 hover:border-stone-300")}
            >
              {label} <span className={day === k ? "text-stone-300" : "text-stone-400"}>{n}</span>
            </button>
          ))}
        </div>
      )}
      {tab === "request" && day && (
        <label className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
          {shortTitle(day)} 상품 {srcDays.find(([k]) => k === day)?.[1] || 0}개의 소싱한 날 바꾸기
          {/* 날짜 칸은 연도를 치는 중에도 값이 바뀌어서(0002-…) 바로 옮기지 않고 단추로 */}
          <input type="date" value={dayTo || day} onChange={(e) => setDayTo(e.target.value)} className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs text-stone-800" />
          {dayTo && dayTo !== day && /^20\d\d-/.test(dayTo) && (
            <button type="button" onClick={() => moveDay(day, dayTo)} className="rounded-lg bg-stone-800 px-2.5 py-1 font-semibold text-white">
              {shortTitle(dayTo)}로 옮기기
            </button>
          )}
          <span className="text-stone-400">하나만 바꾸려면 상품을 눌러 '진행' 칸에서</span>
        </label>
      )}

      {tab === "shot" && regDays.length > 0 && (
        <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs [scrollbar-width:none]">
          <span className="shrink-0 font-medium text-stone-500">촬영일</span>
          {[["", "전체", items.filter((x) => x.stage === "shot").length], ...regDays.map(([k, n]) => [k, k === "none" ? "촬영일 없음" : shortTitle(k), n])].map(([k, label, n]) => {
            const ups = codiDays.ups.get(k) || [];
            return (
              <button
                key={k || "all"}
                type="button"
                onClick={() => setShotDay(k)}
                aria-pressed={sday === k}
                title={!k ? "등록 단계 상품 전부" : k === "none" ? "코디 촬영일도 촬영 차수 날짜도 없는 상품" : `${dayTitle(k)} 촬영 코디 상품만${ups.length ? ` · 업로드 ${ups.map(md).join(", ")}` : ""}`}
                className={"shrink-0 rounded-full border px-3 py-1 font-medium whitespace-nowrap " + (sday === k ? "border-stone-800 bg-stone-800 text-white" : "border-stone-200 bg-white text-stone-600 hover:border-stone-300")}
              >
                {label} <span className={sday === k ? "text-stone-300" : "text-stone-400"}>{n}</span>
              </button>
            );
          })}
        </div>
      )}

        </>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <div className="flex gap-1 rounded-lg bg-stone-100 p-0.5 text-xs">
          {[
            ["", "전체"],
            ["sample", "샘플"],
            ["buy", "사입"],
          ].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setType(k)} className={"rounded-md px-2.5 py-1 font-medium " + (type === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500")}>
              {label}
            </button>
          ))}
        </div>
        {tab === "request" &&
          [
            ["asked", "요청함만"],
            ["pickup", "픽업 요청"],
            ["retryOn", "재요청"], // 세원 10/1: "재요청 따로 모아볼 수 있는 칸" — 재요청 날짜를 적은 상품
            // 10/14 세원: "소싱한 날 누르고 요청함·픽업 요청 둘 다 체크 안 돼 있는 거 확인할 수 있는 버튼" — 숫자는 고른 소싱한 날 안에서
            ["neither", "요청함·픽업 둘 다 안 한 것"],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setReqOnly(reqOnly === k ? "" : k);
                setRetryDay("");
              }}
              aria-pressed={reqOnly === k}
              className={"rounded-full border px-3 py-1 text-xs font-medium " + (reqOnly === k ? "border-emerald-700 bg-emerald-700 text-white" : "border-stone-200 bg-white text-stone-600")}
            >
              {k === "neither" ? label : `${label} 모아보기`}{" "}
              <span className={reqOnly === k ? "text-emerald-100" : "text-stone-400"}>
                {items.filter((x) => x.stage === "request" && reqHit(x, k) && (k !== "neither" || !day || madeOn(x) === day)).length}
              </span>
            </button>
          ))}
        {tab === "returns" && (
          <button
            type="button"
            onClick={() => setBackOnly(!backOnly)}
            aria-pressed={backOnly}
            title="입고·픽 · 촬영 · 등록에서 '반납 등록'한 샘플(안 쓰고 돌려보낼 것)만"
            className={"rounded-full border px-3 py-1 text-xs font-medium " + (backOnly ? "border-stone-800 bg-stone-800 text-white" : "border-stone-200 bg-white text-stone-600")}
          >
            반납 등록한 것만 <span className={backOnly ? "text-stone-300" : "text-stone-400"}>{items.filter((x) => x.stage === "back" && dueOf(x)).length}</span>
          </button>
        )}
        {detailTab && (
          <button
            type="button"
            onClick={() => setNoDetail(!noDetail)}
            aria-pressed={noDetail}
            title="사무실 스튜디오에서 디테일컷을 아직 안 찍은 상품만"
            className={"rounded-full border px-3 py-1 text-xs font-medium " + (noDetail ? "border-stone-800 bg-stone-800 text-white" : "border-stone-200 bg-white text-stone-600")}
          >
            디테일컷 안 찍은 것 <span className={noDetail ? "text-stone-300" : "text-stone-400"}>{items.filter((x) => inTab(x, tab) && !x.detailShot).length}</span>
          </button>
        )}
        {tab === "pick" && (
          <button type="button" onClick={() => setWeekOnly(!weekOnly)} className={"rounded-full border px-3 py-1 text-xs font-medium " + (weekOnly ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-600")}>
            이번 주 픽만
          </button>
        )}
        <div className="min-w-0 flex-1">
          <Chips list={d.tags.clothes} value={kind} onChange={setKind} all="종류 전체" />
        </div>
        <span className="relative w-full sm:w-52">
          <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-stone-400" />
          <input
            ref={qBox}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && q && (e.stopPropagation(), setQ(""))}
            placeholder="상품·거래처·우리 상품명 찾기"
            className="w-full rounded-lg border border-stone-200 bg-white py-1.5 pr-7 pl-8 text-sm"
          />
          {q && (
            // 10/12 세원: "한글로 찾고 지우고 다시 치면 영어로 나와" — × 를 누르면 칸에서 커서가 빠져(단추로 갔다가 단추가 사라짐)
            // 윈도우 한글 입력기가 영어로 돌아갔다. 칸에서 커서가 안 빠지게(mousedown 막기) 하고 칸에 다시 둔다
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQ("");
                qBox.current?.focus();
              }}
              aria-label="지우기"
              className="absolute top-1/2 right-2 -translate-y-1/2 text-stone-400"
            >
              <X size={14} />
            </button>
          )}
        </span>
      </div>

      {!starOnly && tab === "request" && reqOnly === "pickup" && shown.length > 0 && <PickupList items={shown} vendors={vendors} />}
      {!starOnly && tab === "returns" && mateOf && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <b>{returnMates.get(mateOf)?.[0]?.vendor || "이 거래처"}</b> 같이 반납할 것 {returnMates.get(mateOf)?.length || 0}개만 보는 중 · 포장 전 {(returnMates.get(mateOf) || []).filter((y) => !y.packed).length}
          <button type="button" onClick={() => setMateOf("")} className="ml-auto flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-stone-700 ring-1 ring-amber-200 hover:bg-amber-100">
            <X size={12} /> 전체 보기
          </button>
        </div>
      )}
      {!starOnly && tab === "returns" && (
        <RetryCalendar items={items.filter((x) => (inTab(x, "returns") && dueOf(x)) || keep(x))} today={today} day={dueDay} onDay={setDueDay} dateOf={dueKey} label="반납 기한" />
      )}
      {!starOnly && tab === "request" && reqOnly === "retryOn" && <RetryCalendar items={items.filter((x) => x.stage === "request" && x.retryOn)} today={today} day={retryDay} onDay={setRetryDay} />}

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center text-sm text-stone-400">
          {items.length === 0 ? "'신마에서 담기'로 샘플 요청한 상품을 모아 보세요. 담으면 '요청'에 들어오고, 단추를 누를 때마다 다음 단계로 넘어가요." : q.trim() ? `'${q.trim()}'에 맞는 상품이 이 탭에 없어요.` : "여기에는 상품이 없어요."}
          {elsewhere.length > 0 && (
            <span className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-xs text-amber-700">
              다른 탭에 {elsewhere.reduce((s, [, , n]) => s + n, 0)}개 있어요
              {elsewhere.map(([k, label, n]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
                >
                  {label} {n}
                </button>
              ))}
            </span>
          )}
        </p>
      ) : (
        <div className="space-y-4">
          {(starOnly ? groups : cut(groups, limit)).map((g) => (
            <section key={g.id || g.title || "all"} id={g.id} className="scroll-mt-4">
              {g.title && (
                <h3 className={"mb-1.5 flex flex-wrap items-baseline gap-x-2 px-1 text-sm font-semibold " + (g.tone || "text-stone-700")}>
                  {g.title}
                  {g.sub && <span className="text-xs font-normal text-stone-500 select-all">{g.sub}</span>}
                  {g.refusals?.length > 0 && (
                    <span className="flex items-center gap-1 text-xs font-medium text-rose-700">
                      <AlertTriangle size={12} /> 샘플 거절 {md(g.refusals[0].on)} · {refusalText(g.refusals[0])}
                      {g.refusals.length > 1 && ` 외 ${g.refusals.length - 1}번`}
                    </span>
                  )}
                  {g.req && (
                    <button type="button" onClick={() => openMsg(g)} className="ml-auto flex items-center gap-1 rounded-full border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50">
                      <MessageCircle size={12} /> 카톡 글 복사
                    </button>
                  )}
                </h3>
              )}
              {/* 칸 수는 화면 폭이 아니라 이 칸 폭으로(@container, 10/29) — 창을 나눠 좁아져도 카드가 안 찌그러지게. 떠 있는 창은 이 안에 두지 않는다 */}
              <div className="@container">
                <div className="grid grid-cols-2 gap-2 @md:grid-cols-3 @xl:grid-cols-4 @2xl:grid-cols-5">
                  {g.list.map((x) => (
                    <ItemCard key={x.id} x={x} url={srcOf(x, d.urls)} today={today} tab={starOnly ? (x.stage === "back" ? "returns" : x.stage) : tab} onOpen={(o) => setEdit({ item: x, pay: !!o?.pay })} onPatch={patch(x)} onRefuse={() => setRefuseFor(x)} onExtend={() => setExtendFor(x)} onMeasure={() => setMeasureFor(x)} mates={matesFor(x)} star={stars.get(x.id)} />
                  ))}
                </div>
              </div>
            </section>
          ))}
          {!starOnly && shown.length > limit && <MoreCards left={shown.length - limit} onMore={more} />}
        </div>
      )}

      {undoFor && (
        <div key={undoFor.n} role="status" className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white shadow-lg sm:bottom-6">
          <span className="min-w-0 flex-1 truncate">
            <b className="font-semibold">{undoFor.name}</b> → {undoFor.to}
          </span>
          <button type="button" onClick={undo} className="flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 font-semibold hover:bg-white/25">
            <Undo2 size={14} /> 되돌리기
          </button>
          <button type="button" onClick={() => setUndoFor(null)} aria-label="닫기" className="shrink-0 rounded-full p-1 text-white/60 hover:text-white">
            <X size={16} />
          </button>
        </div>
      )}
      {edit && <ItemSheet key={edit.item.id || "new"} item={edit.item} startPay={edit.pay} d={d} online={online} vendors={vendors} onVendor={onVendor} today={today} onClose={() => setEdit(null)} star={stars.get(edit.item.id)} />}
      {guide && <ClipGuide onClose={() => setGuide(false)} />}
      {measureFor && (
        <MeasureSheet
          item={items.find((y) => y.id === measureFor.id) || measureFor}
          url={srcOf(measureFor, d.urls)}
          onClose={() => setMeasureFor(null)}
          onSave={async (measure) => {
            d.saveItems(upsert({ id: measureFor.id, measure }));
            setMeasureFor(null);
          }}
        />
      )}
      {extendFor && (
        <ExtendSheet
          x={items.find((y) => y.id === extendFor.id) || extendFor}
          items={items}
          today={today}
          onApply={ext.apply}
          onAsked={ext.asked}
          onUndo={ext.undo}
          onClose={() => setExtendFor(null)}
        />
      )}
      {msgFor && (
        <MsgSheet
          m={msgFor}
          msgs={d.msgs}
          onSaveMsgs={d.saveMsgs}
          onAsked={markAsked}
          onClose={() => setMsgFor(null)}
          refusals={refusalsOf(d.refusals, msgFor.vendorId, msgFor.vendor)}
          onDropRefusal={(id) => d.saveRefusals((v) => ({ ...v, items: (v.items || []).filter((r) => r.id !== id) }))}
        />
      )}
      {refuseFor && (
        <RefuseSheet
          x={refuseFor}
          others={items.filter((y) => y.id !== refuseFor.id && y.stage === "request" && (refuseFor.vendorId ? y.vendorId === refuseFor.vendorId : !!refuseFor.vendor && y.vendor === refuseFor.vendor))}
          onClose={() => setRefuseFor(null)}
          onSave={refuse}
        />
      )}
    </div>
  );
}
