import { useMemo, useState } from "react";
import { Check, Copy, Share2, Send, Phone } from "lucide-react";
import {
  won,
  VAT_RATE,
  rangeOf,
  rangeLabel,
  filterRange,
  summarizeVendors,
  totals as sumTotals,
} from "../lib/calc";
import { Empty } from "./ui";
import DateRange from "./DateRange";
import { requestMessage } from "../lib/message";

function VendorRow({ v, checked, onToggle, onRequest, onOpen }) {
  return (
    // 11/17 폰 점검: 한 줄에 넣으면 폰에서 이름 칸이 13px 로 눌려 글자가 세로로 섰다 → 폰은 [고르기 · 이름] 한 줄 + 아래 [금액 · 요청]
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:flex-nowrap">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={checked}
        aria-label={`${v.name} 고르기`}
        className={
          "hit relative flex h-6 w-6 shrink-0 items-center justify-center rounded border " +
          (checked ? "border-rose-700 bg-rose-700 text-white" : "border-stone-300 bg-white text-transparent")
        }
      >
        <Check size={14} />
      </button>

      {/* 이름·금액을 누르면 그 거래처 장끼가 언제 이체·대납이었는지 바로 나온다 */}
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 basis-[calc(100%-2.25rem)] text-left sm:basis-auto" title="눌러서 장끼 내역 보기">
        <div className="truncate font-medium text-stone-900">
          {v.name} <span className="text-xs font-normal text-stone-300">내역 ›</span>
        </div>
        <div className="mt-0.5 text-xs text-stone-400">
          장끼 {v.count}건 · 계산서 {v.invoiceCount}/{v.count}
          {v.phone && ` · ${v.phone}`}
        </div>
      </button>

      <button type="button" onClick={onOpen} className="mr-auto ml-9 shrink-0 text-left sm:mr-0 sm:ml-0 sm:text-right">
        <div className="font-semibold tabular-nums text-stone-900">
          {won(v.unpaidVatSupply + v.switchCost)}
        </div>
        <div className="text-xs tabular-nums text-stone-400">
          공급가 {won(v.unpaidVatSupply)} + 부가세 {won(v.switchCost)}
        </div>
      </button>

      <button
        type="button"
        onClick={() => onRequest(v)}
        className="flex shrink-0 items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-2 text-xs font-medium text-white hover:bg-rose-800"
      >
        <Send size={13} /> 요청
      </button>
    </li>
  );
}

/**
 * 세금계산서 대조 — 부가세를 안 낸 거래처를 모아서 보여주고,
 * 고른 곳들의 추가 부가세 합계를 알려준다. 요청 문구도 만들어 준다.
 *
 * 홈택스에서 실제 발행 내역을 자동으로 가져오는 것은 아직 안 한다(TODO.md 참고).
 * 지금은 앱에 기록한 '계산서 받음' 체크가 기준이다.
 */
// 12/14 세원 "세금계산서 대조는 하나로 합쳐줘" → 계산서 발행 요청·확인의 세 번째 탭 안에 들어간다(embedded = 머리 제목 없이)
export default function InvoicePage({ vendors, rows, onRequestMessage, onBreakdown, embedded = false }) {
  const [preset, setPreset] = useState("month");
  const [custom, setCustom] = useState(rangeOf("month"));
  const [picked, setPicked] = useState(() => new Set());

  const range = preset === "custom" ? custom : rangeOf(preset);
  const inside = useMemo(() => filterRange(rows, range), [rows, range]);
  // 위 다섯 칸은 아래에서 체크한 거래처만 합산한다. 하나도 안 고르면 전부 0.
  const t = useMemo(
    () => sumTotals(inside.filter((x) => picked.has(x.vendorId))),
    [inside, picked],
  );

  const pending = useMemo(
    () =>
      summarizeVendors(inside, vendors, "general")
        .filter((v) => v.count > 0 && v.unpaidVatSupply > 0)
        .sort((a, b) => b.unpaidVatSupply - a.unpaidVatSupply),
    [inside, vendors],
  );

  const chosen = pending.filter((v) => picked.has(v.id));
  const chosenSupply = chosen.reduce((s, v) => s + v.unpaidVatSupply, 0);
  const chosenVat = chosenSupply * VAT_RATE;

  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // 위 다섯 칸을 누르면 그 금액을 만든 장끼 — 고른 거래처만, 이 기간만
  const openKpi = (title, modes) =>
    onBreakdown({
      title: `${title} · ${chosen.length ? chosen.map((v) => v.name).join(", ") : "고른 곳 없음"}`,
      range,
      vendorIds: [...picked],
      modes,
      empty: picked.size ? undefined : "아래에서 거래처를 먼저 체크하세요. 체크한 곳의 장끼만 나와요.",
    });

  const allPicked = pending.length > 0 && chosen.length === pending.length;

  return (
    <div>
      {embedded ? (
        <p className="mb-3 text-sm text-stone-500">부가세를 아직 안 낸 거래처를 모아서 보여줘요. 체크한 곳만 위에서 합산됩니다.</p>
      ) : (
        <div className="mb-4">
          <h2 className="text-xl font-bold text-stone-900">세금계산서 대조</h2>
          <p className="mt-0.5 text-sm text-stone-500">
            부가세를 아직 안 낸 거래처를 모아서 보여줘요. 체크한 곳만 위에서 합산됩니다.
          </p>
        </div>
      )}

      {/* 10/2 세원: "계산서 받을 곳 위에 있는 전부를 고정 — 하나씩 체크하면서 위 숫자를 보는데 스크롤해서 체크하고 올라가서 보는 게 불편" */}
      <div className="sticky top-0 z-20 -mx-4 border-b border-stone-200 bg-stone-50 px-4 pt-2 pb-2 sm:-mx-6 sm:px-6">
      <DateRange
        preset={preset}
        custom={custom}
        onChange={({ preset: p, custom: c }) => {
          setPreset(p);
          setCustom(c);
          setPicked(new Set());
        }}
      />
      <p className="mt-1.5 hidden text-xs text-stone-400 sm:block">{rangeLabel(range)}</p>

      {/* 폰에서는 고정 칸이 화면 절반을 먹지 않게 — 세 칸씩 작게 */}
      <div className="mt-2 grid grid-cols-3 gap-1.5 sm:mt-3 sm:gap-2.5 lg:grid-cols-5">
        {[
          ["총매입 (공급가)", won(t.supply), "text-stone-900", undefined],
          // 부가세까지 보낸 이체는 실제로 나간 돈(공급가 + 부가세)으로 본다
          ["부가세 낸 매입", won(t.paidWithVat), "text-emerald-700", ["transfer-vat"]],
          // 삼촌 대납은 옆 칸으로 따로 뺐다
          ["부가세 안 낸 매입", won(t.transferNoVat), "text-amber-700", ["transfer-novat"]],
          ["삼촌 대납", won(t.samchon), "text-amber-700", ["samchon"]],
          // 위 두 칸(이체·부가세X + 삼촌 대납)을 더한 값의 10%
          ["더 낼 부가세", won(t.switchCost), "text-rose-700", ["transfer-novat", "samchon"]],
        ].map(([label, value, tone, modes]) => (
          <button
            key={label}
            type="button"
            onClick={() => openKpi(label, modes)}
            className="rounded-xl border border-stone-200 bg-white p-2 text-left transition hover:border-stone-400 hover:bg-stone-50 sm:p-3"
          >
            <div className="flex items-center justify-between gap-1 text-[11px] leading-tight text-stone-500 sm:text-xs">
              {label}
              <span className="hidden text-[10px] text-stone-300 sm:inline">내역 ›</span>
            </div>
            <div className={"mt-0.5 text-sm font-semibold tabular-nums sm:text-base " + tone}>{value}</div>
          </button>
        ))}
      </div>

      <p className="mt-2 hidden text-xs text-stone-400 sm:block">
        {chosen.length > 0
          ? `아래에서 고른 ${chosen.length}곳만 합산했어요.`
          : "아래에서 거래처를 체크하면 위 칸에 합산돼요."}{" "}
        금액 칸을 누르면 그 금액이 나온 장끼가 떠요.
      </p>

      {pending.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-stone-900">
            계산서 받을 곳 <span className="text-stone-400">{pending.length}곳</span>
            {chosen.length > 0 && <span className="ml-2 text-sm font-medium text-rose-700">고른 {chosen.length}곳 · 더 낼 부가세 {won(chosenVat)}</span>}
          </h3>
          <button
            type="button"
            onClick={() => setPicked(allPicked ? new Set() : new Set(pending.map((v) => v.id)))}
            className="text-sm font-medium text-rose-700"
          >
            {allPicked ? "선택 해제" : "전부 고르기"}
          </button>
        </div>
      )}
      </div>

      {pending.length === 0 ? (
        <div className="mt-4">
          <Empty
            title="이 기간에 부가세 안 낸 거래가 없어요."
            hint="다른 기간을 고르거나, 장부에서 결제방식을 확인해 보세요."
          />
        </div>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white">
            {pending.map((v) => (
              <VendorRow
                key={v.id}
                v={v}
                checked={picked.has(v.id)}
                onToggle={() => toggle(v.id)}
                onOpen={() =>
                  onBreakdown({
                    title: `${v.name} · ${rangeLabel(range)}`,
                    range,
                    vendorIds: [v.id],
                    initialBy: "day",
                  })
                }
                onRequest={(vendor) =>
                  onRequestMessage(
                    vendor,
                    requestMessage(vendor, range, vendor.unpaidVatSupply, vendor.count),
                  )
                }
              />
            ))}
          </ul>

          {chosen.length > 0 && (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4">
              <div className="text-sm font-semibold text-rose-800">
                고른 {chosen.length}곳을 계산서로 돌리면
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-2xl font-bold tabular-nums text-rose-900">
                  {won(chosenVat)}
                </span>
                <span className="text-sm text-rose-700">를 더 내야 해요</span>
              </div>
              <div className="mt-1 text-xs tabular-nums text-rose-700">
                부가세 안 낸 공급가 {won(chosenSupply)} · 합계 {won(chosenSupply + chosenVat)}
              </div>
              <button
                type="button"
                onClick={() =>
                  onRequestMessage(
                    { name: `${chosen.length}곳` },
                    chosen
                      .map((v) => requestMessage(v, range, v.unpaidVatSupply, v.count))
                      .join("\n\n──────────\n\n"),
                  )
                }
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-700 py-3 font-semibold text-white hover:bg-rose-800"
              >
                <Send size={16} /> 고른 곳 요청 문구 만들기
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 만들어진 요청 문구를 보여주고 복사·공유하게 하는 창 내용 */
export function RequestMessage({ vendor, text, onClose }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && !!navigator.share;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex max-h-[90vh] flex-col">
      <header className="shrink-0 border-b border-stone-200 px-4 py-3.5">
        <h2 id="tx-form-title" className="font-semibold text-stone-900">
          {vendor.name} 계산서 요청
        </h2>
        <p className="mt-0.5 text-xs text-stone-500">
          복사해서 카톡에 붙여넣으세요. 문구는 고쳐 쓰셔도 됩니다.
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {vendor.phone && (
          <p className="mb-2 flex items-center gap-1.5 text-sm text-stone-500">
            <Phone size={14} /> {vendor.phone}
          </p>
        )}
        <pre className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm leading-relaxed whitespace-pre-wrap text-stone-700">
          {text}
        </pre>
      </div>

      <footer className="flex shrink-0 gap-2 border-t border-stone-200 px-4 py-3">
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-stone-300 px-5 py-3 font-medium text-stone-600 hover:bg-stone-100"
        >
          닫기
        </button>
        {canShare && (
          <button
            type="button"
            onClick={() => navigator.share({ text }).catch(() => {})}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-stone-300 px-4 py-3 font-medium text-stone-700"
          >
            <Share2 size={16} /> 보내기
          </button>
        )}
        <button
          type="button"
          onClick={copy}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-700 py-3 font-semibold text-white hover:bg-rose-800"
        >
          <Copy size={16} /> {copied ? "복사했어요" : "복사하기"}
        </button>
      </footer>
    </div>
  );
}
