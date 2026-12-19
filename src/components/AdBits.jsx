// 광고비 보기 — 메타 광고비만 / 쇼만마 대행비만 / 합계 (12/18 세원)
// "erp 에 표시할 때 원래 광고비만, 쇼만마 광고비만 보이게도 만들어 주고, 둘이 합칠 때에는 숫자에 마우스 커서 올리면
//  실제로 얼마 썼고, 쇼만마 광고비가 얼마이다 이런 식으로도 보여지게."
// 고른 것은 기기마다 기억(poclo_ad_view) — 매출 장부·손익·홈이 같이 쓴다.
// ROAS·광고비율은 고른 것과 상관없이 메타 광고비로 잰다(쇼만마·메타가 말하는 숫자). 대행비 포함 ROAS 는 따로 작게.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { won, AGENCY } from "../lib/sales";
import { AD_VIEWS, adOf } from "../lib/adView";

/** 회색 바탕 흰 알약 — ERP 공통 탭 모양 */
export function AdViewPick({ view, onChange, className = "" }) {
  return (
    <div className={"inline-flex rounded-lg bg-stone-100 p-0.5 text-xs " + className} role="group" aria-label="광고비 보기">
      {AD_VIEWS.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={view === k}
          onClick={() => onChange(k)}
          className={"rounded-md px-2.5 py-1 font-medium whitespace-nowrap " + (view === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * 합계 숫자에 올리면(폰은 누르면) '메타 실제 ○원 + 쇼만마 대행비 ○원'.
 * meta·agency 가 둘 다 0 이거나 대행비가 없으면 그냥 숫자만.
 * 12/18 세원: "손익창에 합계 광고비에 커서 올려두면 밑으로 떠서 안 보여" — 표 칸(overflow-x-auto)이 아래로 뜬 칸을 잘랐다.
 * → 칸을 body 에 띄우고(portal, position fixed) 숫자 위치를 재서 놓는다. 아래 자리가 모자라면 위로, 좌우는 화면 안으로.
 */
export function AdTip({ meta, agency, topUp = 0, children, align = "left", block = false }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const anchor = useRef(null);
  const tip = useRef(null);
  const lastPointer = useRef("mouse");
  const close = useCallback(() => {
    setOpen(false);
    setPos(null);
  }, []);

  const place = useCallback(() => {
    const a = anchor.current;
    const t = tip.current;
    if (!a || !t) return;
    const r = a.getBoundingClientRect();
    const w = t.offsetWidth;
    const h = t.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;
    const edge = 8;
    let top = r.bottom + gap;
    let up = false;
    if (top + h > vh - edge && r.top - gap - h >= edge) {
      top = r.top - gap - h;
      up = true;
    } else if (top + h > vh - edge) {
      top = Math.max(edge, vh - edge - h);
    }
    let left = align === "right" ? r.right - w : r.left;
    left = Math.min(Math.max(edge, left), vw - edge - w);
    setPos({ top, left, up });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const on = () => place();
    window.addEventListener("scroll", on, true);
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on, true);
      window.removeEventListener("resize", on);
    };
  }, [open, place]);

  // 폰: 다른 곳을 누르면 닫는다
  useEffect(() => {
    if (!open || lastPointer.current === "mouse") return;
    const away = (e) => {
      if (anchor.current && !anchor.current.contains(e.target)) close();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open, close]);

  if (!(agency > 0)) return children;
  return (
    <span
      ref={anchor}
      tabIndex={0}
      role="button"
      aria-label={`메타 실제 ${won(meta)}원, 쇼만마 대행비 ${won(agency)}원`}
      onPointerDown={(e) => (lastPointer.current = e.pointerType || "mouse")}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          lastPointer.current = "mouse";
          setOpen(true);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") close();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (lastPointer.current === "mouse") setOpen(true);
        else if (open) close();
        else setOpen(true);
      }}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) setOpen(true);
      }}
      onBlur={close}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      className={"relative cursor-help underline decoration-stone-300 decoration-dotted underline-offset-4 outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-rose-300 " + (block ? "block" : "inline-block")}
    >
      {children}
      {open &&
        createPortal(
          <span
            ref={tip}
            role="tooltip"
            data-adtip={pos ? (pos.up ? "up" : "down") : "measure"}
            style={{ position: "fixed", top: pos ? pos.top : -9999, left: pos ? pos.left : -9999, visibility: pos ? "visible" : "hidden" }}
            className="pointer-events-none z-[90] block w-max max-w-[17rem] rounded-lg bg-stone-900 px-3 py-2 text-left text-xs leading-relaxed font-normal whitespace-normal text-white shadow-lg"
          >
            <span className="flex justify-between gap-4">
              <span className="text-stone-300">메타 실제</span>
              <span className="tabular-nums">{won(meta)}원</span>
            </span>
            <span className="flex justify-between gap-4">
              <span className="text-stone-300">+ 쇼만마 대행비</span>
              <span className="tabular-nums">{won(agency)}원</span>
            </span>
            {topUp > 0 && <span className="mt-0.5 block text-[11px] text-stone-400">그중 {won(topUp)}원은 월 최소 55만까지 채운 몫</span>}
            <span className="mt-0.5 block text-[11px] text-stone-400">대행비 = 광고비의 {Math.round(AGENCY.rate * 100)}% (월 최소 55만)</span>
          </span>,
          document.body,
        )}
    </span>
  );
}

/** 고른 보기대로 광고비 숫자 — 합계면 AdTip 을 씌운다 */
export function AdAmount({ t, view, align, fmt = won, block }) {
  const v = adOf(t, view);
  const text = fmt(v);
  if (view !== "all") return text;
  return (
    <AdTip meta={t?.ads || 0} agency={t?.agency || 0} topUp={t?.agencyTopUp || 0} align={align} block={block}>
      {text}
    </AdTip>
  );
}
