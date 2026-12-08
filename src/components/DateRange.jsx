import { useState } from "react";
import { rangeOf } from "../lib/calc";

const PRESETS = [
  ["today", "오늘"],
  ["month", "이번달"],
  ["lastMonth", "저번달"],
  ["custom", "직접 지정"],
];

// 달 단추가 시작하는 달 — 매출 기록(카페24 애널리틱스)이 2026-02-21부터 있다.
const FIRST_YM = "2026-02";
const pad2 = (n) => String(n).padStart(2, "0");
const firstDay = (ym) => `${ym}-01`;
const lastDay = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${pad2(new Date(y, m, 0).getDate())}`;
};

/** FIRST_YM ~ 이번 달 */
function monthList() {
  const now = new Date();
  const end = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  const out = [];
  let [y, m] = FIRST_YM.split("-").map(Number);
  for (let ym = FIRST_YM; ym <= end; ym = `${y}-${pad2(m)}`) {
    out.push(ym);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * 오늘 / 이번달 / 저번달 / 임의 기간.
 * '직접 지정'에는 달 단추가 같이 뜬다(12/8 세원 "직접지정에 월별로 볼 수 있게") —
 * 한 번 누르면 그 달 1일~말일, 다른 달을 하나 더 누르면 두 달 사이 전체(6월 → 9월 = 6/1~9/30).
 * 그다음 누르면 다시 한 달부터. 날짜 칸은 그대로 두고 고른 날짜가 채워진다.
 */
export default function DateRange({ preset, custom, onChange, size = "md" }) {
  const pad = size === "sm" ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-sm";
  // 첫 달을 누르고 끝 달을 기다리는 중
  const [anchor, setAnchor] = useState(null);

  const set = (p) => {
    setAnchor(null);
    onChange({ preset: p, custom: p === "custom" ? custom : rangeOf(p) });
  };
  const setDate = (k, v) => {
    setAnchor(null);
    onChange({ preset: "custom", custom: { ...custom, [k]: v } });
  };
  const pickMonth = (ym) => {
    if (anchor) {
      const [a, b] = anchor <= ym ? [anchor, ym] : [ym, anchor];
      onChange({ preset: "custom", custom: { from: firstDay(a), to: lastDay(b) } });
      setAnchor(null);
    } else {
      onChange({ preset: "custom", custom: { from: firstDay(ym), to: lastDay(ym) } });
      setAnchor(ym);
    }
  };

  const months = monthList();
  const manyYears = months[0].slice(0, 4) !== months.at(-1).slice(0, 4);
  const label = (ym, i) => {
    const m = Number(ym.slice(5, 7));
    return manyYears && (m === 1 || i === 0) ? `${ym.slice(2, 4)}년 ${m}월` : `${m}월`;
  };
  // 그 달 전체가 고른 기간 안에 들면 켜진 모양
  const covered = (ym) => !!custom?.from && !!custom?.to && custom.from <= firstDay(ym) && custom.to >= lastDay(ym);

  const btn = (on) =>
    "rounded-lg border font-medium transition " +
    pad +
    " " +
    (on ? "border-rose-700 bg-rose-700 text-white" : "border-stone-300 bg-white text-stone-600 hover:bg-stone-50");

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map(([key, text]) => (
          <button key={key} type="button" onClick={() => set(key)} className={btn(preset === key)}>
            {text}
          </button>
        ))}
      </div>

      {preset === "custom" && (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {months.map((ym, i) => (
              <button
                key={ym}
                type="button"
                aria-pressed={anchor ? anchor === ym : covered(ym)}
                onClick={() => pickMonth(ym)}
                className={btn(anchor ? anchor === ym : covered(ym))}
              >
                {label(ym, i)}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-stone-400">
            {anchor
              ? `${label(anchor, 0)}을 골랐어요 — 끝 달을 누르면 그 사이 전체, 안 누르면 ${label(anchor, 0)}만`
              : "달을 누르면 그 달 1일~말일, 다른 달을 하나 더 누르면 그 사이 전체"}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <input
              type="date"
              value={custom?.from || ""}
              onChange={(e) => setDate("from", e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-2"
            />
            <span className="text-stone-400">~</span>
            <input
              type="date"
              value={custom?.to || ""}
              onChange={(e) => setDate("to", e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-2"
            />
          </div>
        </>
      )}
    </div>
  );
}
