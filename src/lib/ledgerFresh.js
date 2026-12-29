/**
 * 매출 장부 위 '몇 시 업데이트' (12/29 세원 "포클로 매출장부 언제 업데이트됐는지 위에 작게 띄워줬으면 좋겠어").
 * 사무실 PC(poclo-cafe24/ads_live.py)가 1시간마다 매출·광고비를 넣고, 성공한 때만 settings `sales_live` {salesAt, adsAt} 에 적는다.
 * 시각은 한국 시간 "2026-12-29T15:05"(시간대 글자 없음).
 */
export const FRESH_KEY = "sales_live";
const LATE_MIN = 130; // 1시간마다인데 두 번 넘게 빠지면 멈춘 것

const ms = (at) => Date.parse(`${at}:00+09:00`);
const dayOf = (t) => new Date(t + 9 * 3600000).toISOString().slice(0, 10);

/** "오늘 15:05" · "어제 23:05" · "12/27 09:05" */
export function clockText(at, now = Date.now()) {
  const day = at.slice(0, 10);
  const head = day === dayOf(now) ? "오늘" : day === dayOf(now - 86400000) ? "어제" : `${+day.slice(5, 7)}/${+day.slice(8, 10)}`;
  return `${head} ${at.slice(11, 16)}`;
}

/** {text, late} — 기록이 아직 없으면 null */
export function freshLine(rec, now = Date.now()) {
  const good = (at) => (typeof at === "string" && Number.isFinite(ms(at)) ? at : "");
  const sales = good(rec?.salesAt);
  const ads = good(rec?.adsAt);
  if (!sales && !ads) return null;
  // 둘은 몇 초 차이로 이어서 들어간다 — 분이 넘어가도 한 번으로 친다
  const together = sales && ads && Math.abs(ms(sales) - ms(ads)) <= 10 * 60000;
  const text = together
    ? `${clockText(sales, now)} 업데이트`
    : [sales && `매출 ${clockText(sales, now)}`, ads && `광고비 ${clockText(ads, now)}`].filter(Boolean).join(" · ") + " 업데이트";
  const oldest = Math.min(...[sales, ads].filter(Boolean).map(ms));
  const mins = Math.floor((now - oldest) / 60000);
  return { text, late: mins >= LATE_MIN ? Math.floor(mins / 60) : 0 };
}
