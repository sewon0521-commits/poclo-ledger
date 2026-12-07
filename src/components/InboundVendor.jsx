import { useMemo, useState } from "react";
import { Search, Store, RotateCcw, X } from "lucide-react";
import { searchVendors } from "../lib/match";
import { vendorScore } from "../lib/soOrder";

/**
 * 입고 예정 거래처 고치기 (12/7 세원 "늦는 주문에서 거래처 안맞는 곳이 너무 많아서 직접 바꿀 수 있게 해주고 색상도 옵션별로 변경할 수 있게")
 * 입고 예정 줄 · 거래처 묶음 · 늦는 주문 묶음이 같이 쓴다. 저장은 부르는 쪽(lib/inbound.setVendor → inbound_eta.vendorOf).
 *
 * VendorChip = 줄 안의 '거래처 ○○' 단추(고친 거래처면 로즈 테두리 + '고침')
 * VendorFix  = 펼친 칸 — 바꿀 범위(모든 색 / 이 색만) · 거래처 찾기 · 자동 찾기로 되돌리기
 */

const squash = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();

export function VendorChip({ line, open, onClick }) {
  const fixed = !!line.vendorFix;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      title={fixed ? `세원이 고친 거래처 (${line.vendorHow}) — 자동으로 찾은 곳: ${line.vendorAuto || "모름"}` : line.vendorHow ? `자동으로 찾음 — ${line.vendorHow}` : "거래처를 못 찾았어요 — 눌러서 고르기"}
      className={
        "inline-flex max-w-[14rem] items-center gap-1 rounded-md px-1.5 py-px text-[11px] font-semibold " +
        (fixed ? "bg-rose-50 text-rose-800 ring-1 ring-rose-200 hover:bg-rose-100" : line.vendor ? "text-stone-500 ring-1 ring-stone-200 hover:bg-stone-50 hover:text-stone-800" : "bg-amber-50 text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100")
      }
    >
      <Store size={11} className="shrink-0" />
      <span className="truncate">{line.vendor || "거래처 모름"}</span>
      {fixed && <span className="shrink-0 font-normal text-rose-600">· 고침{line.vendorFix.scope === "color" ? "(이 색)" : ""}</span>}
    </button>
  );
}

/**
 * targets = 입고 예정 줄들 [{code, color, name, vendor, vendorId, vendorFix, vendorAuto, vendorHow, store, so, stock}]
 * onSave(scope, vendor) — scope 'code' | 'color' · onReset() — 고친 것을 지우고 자동 찾기로
 */
export function VendorFix({ targets, vendors = [], tx = [], busy, onSave, onReset, onClose }) {
  const one = targets.length === 1 ? targets[0] : null;
  const hasColor = targets.some((t) => t.color);
  const [scope, setScope] = useState(() => (one?.vendorFix?.scope === "color" ? "color" : "code"));
  const [q, setQ] = useState("");
  const txN = useMemo(() => {
    const m = new Map();
    for (const t of tx || []) if (t.vendorId) m.set(t.vendorId, (m.get(t.vendorId) || 0) + 1);
    return m;
  }, [tx]);
  // 줄이 가진 이름(SO+ 매장 · 제조사 · 넥스트팩 제조사)과 닮은 거래처를 먼저, 그다음 장끼가 많은 거래처
  const hints = useMemo(() => [...new Set(targets.flatMap((t) => [t.store, t.so?.vendor, t.stock?.rows?.[0]?.maker]).filter(Boolean))], [targets]);
  const list = useMemo(() => {
    const s = q.trim();
    if (s) {
      const k = squash(s);
      const hit = new Set(searchVendors(vendors, s).map((v) => v.id));
      return vendors
        .filter((v) => hit.has(v.id) || squash(v.name).includes(k))
        .sort((a, b) => (squash(b.name).startsWith(k) ? 1 : 0) - (squash(a.name).startsWith(k) ? 1 : 0) || (txN.get(b.id) || 0) - (txN.get(a.id) || 0))
        .slice(0, 14);
    }
    const like = vendors
      .map((v) => ({ v, s: Math.max(0, ...hints.map((h) => vendorScore(v.name, h))) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || (txN.get(b.v.id) || 0) - (txN.get(a.v.id) || 0))
      .map((x) => x.v);
    const busyOnes = [...vendors].filter((v) => txN.get(v.id)).sort((a, b) => (txN.get(b.id) || 0) - (txN.get(a.id) || 0));
    return [...new Map([...like, ...busyOnes].map((v) => [v.id, v])).values()].slice(0, 10);
  }, [q, vendors, hints, txN]);
  const curIds = new Set(targets.map((t) => t.vendorId).filter(Boolean));
  const anyFix = targets.some((t) => t.vendorFix);
  const colorLabel = one?.color ? `이 색만 · ${one.color}` : "줄마다 그 색만";
  return (
    <div className="mt-1.5 rounded-xl border border-stone-200 bg-stone-50/70 p-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Store size={13} className="text-stone-500" />
        <b className="text-xs text-stone-800">거래처 바꾸기</b>
        <span className="min-w-0 flex-1 text-[11px] text-stone-500">
          {one
            ? `지금 ${one.vendor || "모름"}${one.vendorFix ? ` (세원이 고침 · 자동으로는 ${one.vendorAuto || "모름"})` : one.vendorHow ? ` (자동 · ${one.vendorHow})` : ""}`
            : `${targets.length}줄 한 번에 — 지금 ${[...new Set(targets.map((t) => t.vendor || "모름"))].join(" · ")}`}
        </span>
        <button type="button" onClick={onClose} className="rounded p-0.5 text-stone-400 hover:text-stone-800" aria-label="닫기">
          <X size={14} />
        </button>
      </div>
      {hasColor && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-stone-500">바꿀 범위</span>
          {[
            ["code", "모든 색"],
            ["color", colorLabel],
          ].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setScope(k)} aria-pressed={scope === k} className={"rounded-full px-2 py-0.5 font-semibold " + (scope === k ? "bg-stone-800 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:ring-stone-400")}>
              {label}
            </button>
          ))}
          <span className="text-stone-400">{scope === "code" ? "이 상품의 다른 색도 같은 거래처로 (색마다 고친 것은 지워져요)" : "색마다 거래처가 다를 때 — 다른 색은 그대로"}</span>
        </div>
      )}
      <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2">
        <Search size={13} className="shrink-0 text-stone-400" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && onClose()} placeholder="거래처 이름·위치·전화 찾기" className="w-full py-1.5 text-xs outline-none" />
      </div>
      {!q.trim() && <p className="mt-1.5 text-[11px] text-stone-400">{hints.length ? `'${hints.join("' · '")}'와 닮은 곳 먼저, 그다음 장끼가 많은 곳` : "장끼가 많은 곳부터"}</p>}
      <ul className="mt-1 max-h-60 overflow-y-auto rounded-lg bg-white ring-1 ring-stone-100">
        {list.map((v) => (
          <li key={v.id}>
            <button type="button" disabled={busy} onClick={() => onSave(scope, v)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-rose-50 disabled:opacity-50">
              <span className={"truncate text-xs font-semibold " + (curIds.has(v.id) ? "text-rose-700" : "text-stone-800")}>{v.name}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-stone-400">{v.address}</span>
              {txN.get(v.id) ? <span className="shrink-0 text-[11px] tabular-nums text-stone-400">장끼 {txN.get(v.id)}</span> : null}
              {curIds.has(v.id) && <span className="shrink-0 text-[11px] font-semibold text-rose-700">지금</span>}
            </button>
          </li>
        ))}
        {!list.length && <li className="px-2.5 py-3 text-center text-xs text-stone-400">찾는 거래처가 없어요 — 돈 › 거래처에 먼저 넣어 주세요</li>}
      </ul>
      {anyFix && (
        <button type="button" disabled={busy} onClick={onReset} className="mt-2 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-stone-600 hover:bg-stone-100">
          <RotateCcw size={11} /> 고친 거래처 지우고 자동 찾기로{one ? ` (${one.vendorAuto || "모름"})` : ""}
        </button>
      )}
    </div>
  );
}
