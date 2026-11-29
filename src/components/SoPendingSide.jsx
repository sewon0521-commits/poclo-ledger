import { useEffect, useState } from "react";
import { Wallet, X } from "lucide-react";
import PendingPage from "./PendingPage";

/**
 * SO+ 발주 변환 옆에 띄우는 '미송 · 매입금' 칸 (11/29 세원: "so+ 발주 변환 칸에서 미송, 매입금 요거 많이 보는데
 * 계속 왔다갔다 봐야 돼서 불편해").
 * 돈 › 미송·매입금 화면(PendingPage)을 그대로 오른쪽에 띄운다 — 표를 줄이지 않고 위에 얹는다(SO+ 표는 옆으로 밀지 않게 11/4).
 * 기본은 '이번 발주 매장만'(ids), '전체'로 바꾸면 모든 거래처. 고른 것은 기기마다 기억.
 */
const ALL = "poclo_so_side_all";

export default function SoPendingSide({ tx, vendors, onOpenTx, ids, tab, tabKey, onClose }) {
  const [all, setAll] = useState(() => {
    try {
      return localStorage.getItem(ALL) === "1";
    } catch {
      return false;
    }
  });
  const pick = (v) => {
    setAll(v);
    try {
      localStorage.setItem(ALL, v ? "1" : "0");
    } catch {
      /* 기억 못 해도 된다 */
    }
  };
  const hasIds = !!ids?.size;
  const showAll = all || !hasIds;

  // Esc 로 닫기 — 장끼 창이 떠 있으면 그 창만 닫히게.
  // 장끼 창(Modal)이 document 에서 먼저 닫혀 버리면 여기선 창이 없어 보이므로, window capture 로 그보다 먼저 본다
  useEffect(() => {
    const onKey = (e) => {
      // 떠 있는 창 = Modal(aria-modal) · Sheet·크게 보기(backdrop-in). 떠 있는 업무일지 칸(role=dialog, 늘 DOM 에 있음)은 안 셈
      if (e.key !== "Escape" || document.querySelector('[aria-modal="true"], .backdrop-in')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <aside
      aria-label="미송 · 매입금"
      className="sheet fixed top-0 right-0 bottom-0 z-40 flex w-[26rem] max-w-full flex-col border-l border-stone-200 bg-white shadow-2xl shadow-stone-900/15"
    >
      <div className="flex items-center justify-between gap-2 border-b border-stone-200 px-4 py-3">
        <div className="flex min-w-0 items-center gap-1.5 font-semibold text-stone-900">
          <Wallet size={16} className="shrink-0 text-emerald-700" /> 미송 · 매입금
        </div>
        <button type="button" onClick={onClose} aria-label="닫기" title="닫기 (Esc)" className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700">
          <X size={16} />
        </button>
      </div>
      <div className="flex items-center gap-1 border-b border-stone-100 px-4 py-2 text-xs">
        <button
          type="button"
          disabled={!hasIds}
          onClick={() => pick(false)}
          className={"rounded-full px-2.5 py-1 font-semibold disabled:opacity-40 " + (!showAll ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200")}
        >
          이번 발주 매장 {hasIds ? `${ids.size}곳` : ""}
        </button>
        <button
          type="button"
          onClick={() => pick(true)}
          className={"rounded-full px-2.5 py-1 font-semibold " + (showAll ? "bg-stone-800 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200")}
        >
          전체
        </button>
        {!hasIds && <span className="ml-1 text-stone-400">발주를 넣으면 그 매장만 볼 수 있어요</span>}
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        <PendingPage key={tabKey} tx={tx || []} vendors={vendors || []} onOpenTx={onOpenTx} initialTab={tab} compact vendorIds={showAll ? null : ids} />
      </div>
    </aside>
  );
}
