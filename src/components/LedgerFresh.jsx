import { useEffect, useState } from "react";
import { loadKey, watchKeys } from "../lib/shoot";
import { FRESH_KEY, freshLine } from "../lib/ledgerFresh";

/** 매출 장부 제목 옆 작은 글 — 매출·광고비가 마지막으로 들어온 시각 */
export default function LedgerFresh({ online }) {
  const [rec, setRec] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let alive = true;
    const load = () =>
      loadKey(FRESH_KEY, online, {})
        .then((v) => {
          if (!alive) return;
          setRec(v);
          setNow(Date.now());
        })
        .catch(() => {});
    load();
    const off = watchKeys([FRESH_KEY], load, 60000);
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => {
      alive = false;
      off();
      clearInterval(t);
    };
  }, [online]);
  const line = freshLine(rec, now);
  if (!line) return null;
  return (
    <span className={"text-xs " + (line.late ? "font-medium text-amber-700" : "text-stone-400")}>
      {line.text} · {line.late ? `${line.late}시간째 그대로예요` : "1시간마다"}
    </span>
  );
}
