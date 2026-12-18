// 광고비 보기 — 메타 광고비만 / 쇼만마 대행비만 / 합계 (12/18 세원). 그리는 부품은 components/AdBits.jsx.
// 고른 것은 기기마다 기억(poclo_ad_view) — 매출 장부·손익·홈이 같이 쓴다.
import { useEffect, useState } from "react";
import { won } from "./sales";

export const AD_VIEWS = [
  ["all", "합계"],
  ["meta", "메타 광고비만"],
  ["agency", "쇼만마 대행비만"],
];
const KEY = "poclo_ad_view";
const EVT = "poclo-ad-view";

const read = () => {
  try {
    const v = localStorage.getItem(KEY);
    return AD_VIEWS.some(([k]) => k === v) ? v : "all";
  } catch {
    return "all";
  }
};

/** [보기, 바꾸기] — 한 화면에서 바꾸면 같이 떠 있는 다른 칸도 따라 바뀐다 */
export function useAdView() {
  const [v, setV] = useState(read);
  useEffect(() => {
    const on = () => setV(read());
    window.addEventListener(EVT, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(EVT, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  const set = (k) => {
    try {
      localStorage.setItem(KEY, k);
    } catch {
      /* 이 기기 저장 안 됨 — 이 화면에서만 */
    }
    setV(k);
    window.dispatchEvent(new Event(EVT));
  };
  return [v, set];
}

/** 고른 보기로 본 광고비 — t 는 하루치 줄이나 totalPnl */
export const adOf = (t, view) => {
  const meta = t?.ads || 0;
  const ag = t?.agency || 0;
  return view === "meta" ? meta : view === "agency" ? ag : meta + ag;
};

/** 칸 이름 */
export const adLabel = (view) => (view === "meta" ? "광고비 (메타)" : view === "agency" ? "쇼만마 대행비" : "광고비 (합계)");

/** 대행비 줄 설명 한 줄 — '12월 광고비 785만 × 11% = 86만' / '아직 55만 안 넘음 — 월말에 ○원 붙음' */
export function agencyNote(months) {
  if (!months?.length) return "";
  return months
    .map((m) => {
      const mo = `${Number(m.ym.slice(5, 7))}월`;
      if (m.short > 0 && !m.closed) return `${mo} 광고비 ${won(m.ads)} × 11% = ${won(m.fee)} — 최소 55만까지 ${won(m.short)}은 월말에 붙어요`;
      if (m.short > 0) return `${mo} 광고비 ${won(m.ads)} × 11%가 55만이 안 돼서 마지막 날에 ${won(m.short)} 채움`;
      return `${mo} 광고비 ${won(m.ads)} × 11% = ${won(m.fee)}`;
    })
    .join(" · ");
}

