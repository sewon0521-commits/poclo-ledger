import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { changeKey, loadKey, onSettingsChange, watchKeys } from "../lib/shoot";
import { LMS_UNITS, WON_PER_UNIT, costText, smsCost } from "../lib/smsCost";

// 문자 보내기 창의 '이번에 얼마 드나' (12/30) — 규칙은 lib/smsCost.js

const KEY = "sms_balance";
const STALE = 10 * 60000; // 이보다 오래됐으면 창을 열 때 사무실 PC에 새로 읽어 달라고 한다

/** 카페24 문자 잔량 — {sms, lms, at} | null. refresh 면(보내기 창) 오래된 값을 새로 읽게 맡긴다 */
export function useSmsBalance(online, worker, refresh = false) {
  const [bal, setBal] = useState(null);
  const can = !!worker?.caps?.includes("smsBalance");
  useEffect(() => {
    let alive = true;
    const load = () =>
      loadKey(KEY, online, null)
        .then((v) => {
          if (!alive) return null;
          const b = v?.at ? v : null;
          setBal(b);
          return b;
        })
        .catch(() => null);
    load().then((b) => {
      if (!alive || !refresh || !can || (b && Date.now() - new Date(b.at).getTime() < STALE)) return;
      changeKey("cs_queue", online, (q) => ((q?.items || []).some((x) => x.kind === KEY) ? q : { ...(q || {}), items: [...(q?.items || []), { id: KEY, kind: KEY, at: new Date().toISOString() }] }), { items: [] }).catch(() => {});
    });
    const again = (k) => k === KEY && load();
    const off = onSettingsChange(again);
    const stop = watchKeys([KEY], again);
    return () => {
      alive = false;
      off();
      stop();
    };
  }, [online, refresh, can]);
  return bal;
}

const num = (v) => Math.round(v).toLocaleString("ko-KR");
const when = (iso) => {
  const d = new Date(iso);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
};

/** 보내기 단추 위 한 칸 — 이번 소진 · 보낸 뒤 남는 것 */
export function SmsCost({ count, bal }) {
  if (!count) return null;
  const c = smsCost(count, bal);
  return (
    <div data-sms-cost className={"rounded-xl px-3 py-2 text-xs leading-relaxed ring-1 " + (c.short ? "bg-rose-50 text-rose-900 ring-rose-200" : "bg-stone-50 text-stone-600 ring-stone-200")}>
      <p className="text-sm text-stone-900 tabular-nums">
        이번에 <b>{costText(count)}</b>
      </p>
      <p className="tabular-nums">
        장문 {num(count)}통 × {LMS_UNITS}건 · 한 건 {WON_PER_UNIT}원(2,000건 4만원 기준)
      </p>
      {bal ? (
        c.short ? (
          <p className="mt-0.5 flex items-center gap-1 font-semibold">
            <AlertTriangle size={13} className="shrink-0" /> 남은 문자가 {num(bal.sms)}건이라 {num(c.can)}통까지만 나가요. 카페24에서 충전하고 보내 주세요.
          </p>
        ) : (
          <p className="tabular-nums">
            남은 문자 {num(bal.sms)}건 → 보낸 뒤 <b className="text-stone-800">{num(c.left)}건</b> <span className="text-stone-400">({when(bal.at)}에 읽음)</span>
          </p>
        )
      ) : (
        <p className="text-stone-400">남은 문자는 아직 못 읽었어요.</p>
      )}
    </div>
  );
}
