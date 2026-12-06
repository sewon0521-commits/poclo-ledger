import { useEffect, useState } from "react";
import { MessageSquareText, AlertTriangle } from "lucide-react";
import { changeKey, loadKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { when, DELAY_TEMPLATE, fillDelay, scheduleText, codeOf } from "../lib/cs";
import NpayDelay from "./NpayDelay";
import UnpaidSms from "./UnpaidSms";
import InboundBoard from "./InboundBoard";

/**
 * 일 › 배송지연 안내 (11/10 세원: "네이버페이도 묶어서 erp에 배송지연 메시지 발송 요런 카테고리 만들어서 진행할 수 있게")
 * ① 네이버페이 발송지연 처리 — NpayDelay (settings npay_delay, 사무실 PC npay_delay.py)
 * ② 카페24 배송지연 문자 — 결제 다음 날부터 평일 3일↑ 미출고(네이버페이 주문형 제외). settings delay_sms (사무실 PC delay_sms.py)
 *    보내기는 카페24 '문자(알림)' 권한이 열리면 붙인다(11/10 확인: SMS API 는 있는데 지금 앱 권한 밖 — 403). 그 전엔 대상·문구만.
 * 흐름은 둘 다 같다: 대상 목록 → 문구·날짜 → 세원 버튼. 사람 확인 없이 안 나간다.
 */

// 11/11 세원 배송지연 안내 틀 그대로(네이버 문단 뺌) — (일정)은 주문마다 '거래처 입고 예정'에서 채운다
const DEFAULT_SMS = fillDelay(DELAY_TEMPLATE, { naver: false });

function DelaySms({ online, replied = null }) {
  const [v, setV] = useState(null);
  const [text, setText] = useState("");
  useEffect(() => {
    let alive = true;
    const load = () => loadKey("delay_sms", online, { items: [] }).then((x) => alive && setV(x)).catch(() => {});
    load();
    const off1 = onSettingsChange((k) => k === "delay_sms" && load());
    const off2 = watchKeys(["delay_sms"], load, 30000);
    return () => {
      alive = false;
      off1();
      off2();
    };
  }, [online]);
  const items = (v?.items || []).filter((x) => !x.gone);
  // 11/11 세원 "합쳐줘" — 최근 3일 안에 개별 답장을 받은 손님은 지연 문자에서 기본으로 뺀다(표시만, 누르면 다시 넣기)
  const [keep, setKeep] = useState(() => new Set());
  const rep = (x) => (replied && !keep.has(x.orderNo) ? replied({ orderNo: x.orderNo, buyer: x.buyer, products: x.products || [] }) : null);
  const targets = items.filter((x) => !rep(x));
  const [copied, setCopied] = useState(false);
  const copyTargets = async () => {
    try {
      await navigator.clipboard.writeText(targets.map((x) => x.orderNo).join(String.fromCharCode(10)));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* 무시 */
    }
  };
  const [inbound, setInbound] = useState(null);
  useEffect(() => {
    loadKey("inbound_eta", online, { items: [] }).then(setInbound).catch(() => {});
  }, [online]);
  const schedOf = (x) => {
    for (const p of x.products || []) {
      const t = scheduleText(inbound, codeOf(p), String(p).split("=").slice(1).join("="));
      if (t) return t;
    }
    return "";
  };
  const msg = text || v?.text || DEFAULT_SMS;
  const saveText = () => text && changeKey("delay_sms", online, (w) => ({ ...w, text })).catch(() => {});
  const rescan = () => changeKey("cs_queue", online, (q) => ({ ...q, items: [...(q.items || []).filter((j) => j.kind !== "sms_scan"), { id: "sms_scan", kind: "sms_scan", at: new Date().toISOString() }] }));
  return (
    <section className="rounded-2xl border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <MessageSquareText size={15} className="text-rose-700" />
        <span className="text-sm font-bold text-stone-900">카페24 배송지연 문자</span>
        <span className="text-xs text-stone-500">
          평일 3일↑ 미출고 + 거래처 입고 예정으로 늦을 게 정해진 주문 · 네이버페이 주문형 빼고 · 보낼 대상 {targets.length}건
          {items.length > targets.length && ` (최근 3일 개별 답장 받은 ${items.length - targets.length}건 뺌)`}
        </span>
        <span className="ml-auto text-[11px] text-stone-400">{v?.at ? `${when(v.at)} 읽음` : ""}</span>
      </div>
      <div className="space-y-2 px-4 pb-3">
        <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          <AlertTriangle size={13} className="mt-px shrink-0" />
          <span>
            보내기는 아직 못 해요 — 카페24 문자 API 는 있는데 우리 앱에 <b>'알림(문자)' 권한</b>이 없어요. 카페24 개발자센터 → 포클로 앱 → 권한에서 알림(문자) 읽기·쓰기를 켜고, 쇼핑몰에서 앱 다시 설치 → 사무실 PC 1_카페24인증.bat. 그러면 이 칸에서 [보내기]가 열려요. (그 전엔 카페24 관리자 › 고객관리 › 문자 보내기로)
          </span>
        </p>
        {!items.length ? (
          <p className="py-2 text-xs text-stone-400">지금은 평일 3일 넘게 못 보낸 주문이 없어요.</p>
        ) : (
          <ul className="divide-y divide-stone-100 text-sm">
            {items.map((x) => {
              const r = rep(x);
              return (
              <li key={x.orderNo} className={"flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 " + (r ? "opacity-60" : "")}>
                <span className="font-mono text-xs text-stone-500">{x.orderNo}</span>
                <span className="min-w-0 flex-1 truncate text-stone-800">{(x.products || []).join(" · ")}</span>
                <span className="text-xs text-stone-500">{x.buyer}</span>
                <span className="text-xs font-semibold text-amber-700">{x.why || `평일 ${x.days}일째`}</span>
                <span className={"text-[11px] " + (schedOf(x) ? "text-stone-500" : "text-rose-600")}>(일정) {schedOf(x) || "채워야 함"}</span>
                <span className="text-[11px] text-stone-400">{x.status === "sent" ? `보냄 ${when(x.sentAt)}` : "안 보냄"}</span>
                {r ? (
                  <button type="button" onClick={() => setKeep((k) => new Set([...k, x.orderNo]))} title="그래도 문자 대상에 넣기" className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                    {r.label} — 문자에서 뺌 · 다시 넣기
                  </button>
                ) : keep.has(x.orderNo) ? (
                  <span className="text-[11px] text-sky-700">개별 답장 받았지만 다시 넣음</span>
                ) : null}
              </li>
              );
            })}
          </ul>
        )}
        <label className="block">
          <span className="mb-0.5 block text-[11px] font-medium text-stone-500">문자 문구 — 세원 틀(11/11). (일정)은 주문마다 채워져요 · 보내기 전 세원 OK</span>
          <textarea value={msg} onChange={(e) => setText(e.target.value)} onBlur={saveText} rows={10} className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm leading-relaxed outline-none focus:border-rose-600" />
        </label>
        <div className="flex items-center gap-2">
          <button type="button" onClick={rescan} className="rounded-lg px-2 py-1.5 text-xs text-stone-500 hover:text-stone-800">
            지금 다시 읽기
          </button>
          {targets.length > 0 && (
            <button type="button" onClick={copyTargets} title="카페24 관리자에서 문자 보낼 때 쓰게 — 개별 답장 받은 손님은 빠져 있어요" className="rounded-lg border border-stone-200 px-2 py-1.5 text-xs text-stone-600 hover:border-rose-300">
              {copied ? "복사했어요" : `보낼 대상 주문번호 ${targets.length}개 복사`}
            </button>
          )}
          <button type="button" disabled className="ml-auto rounded-xl bg-stone-300 px-4 py-2 text-sm font-semibold text-white" title="카페24 문자 권한이 열리면 보낼 수 있어요">
            문자 보내기 (권한 필요)
          </button>
        </div>
      </div>
    </section>
  );
}

// 입고 예정 = InboundBoard (12/6 자동 추정·정리 — 예전 InboundEta 표를 바꿈, lib/inbound.js 머리말)

/**
 * 11/11 세원 "합쳐줘" — CS 관리 안 탭으로 들어감: part="delay"(먼저 연락 = 네이버 발송지연 + 지연 문자) · part="inbound"(입고 예정).
 * ⚠ 세원: "지연 칸은 남겨둬야 된다" — 네이버 발송지연 처리 칸과 지연 문자 칸은 빼지 않는다.
 */
export default function DelayPage({ online, part = "all", replied = null, tx = [], vendors = [] }) {
  if (part === "delay")
    return (
      <div className="space-y-4">
        <NpayDelay online={online} always replied={replied} />
        <DelaySms online={online} replied={replied} />
        <UnpaidSms online={online} />
      </div>
    );
  if (part === "inbound") return <InboundBoard online={online} tx={tx} vendors={vendors} />;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-stone-900">배송지연 안내</h2>
        <p className="mt-0.5 text-sm text-stone-500">늦어지는 주문을 한곳에서 — 대상 목록 → 문구·날짜 → 버튼 하나. 확인하고 누를 때만 나가요.</p>
      </div>
      <InboundBoard online={online} tx={tx} vendors={vendors} />
      <NpayDelay online={online} always />
      <DelaySms online={online} />
      <UnpaidSms online={online} />
    </div>
  );
}
