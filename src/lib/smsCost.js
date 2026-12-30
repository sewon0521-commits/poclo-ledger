// 카페24 문자 한 번 보낼 때 드는 값 (12/30 세원 "1차 문자 erp에서 보내려고 하는데 이거 보낼시에 얼마가 소진되는지 확인할 수 있게")
//   ERP 가 보내는 문자는 전부 장문(LMS). 카페24 잔량 답이 1,351건 = 장문 450통이라 장문 한 통에 3건씩 빠진다.
//   한 건 값 = 세원 충전 단가(12/20 "2000건 4만원") 20원. 충전 단가가 바뀌면 WON_PER_UNIT 만 고친다.
//   잔량은 사무실 PC 가 읽어 settings sms_balance {sms, lms, at} 에 적는다(poclo-cafe24/sms_balance.py, 읽기만).
export const LMS_UNITS = 3;
export const WON_PER_UNIT = 20;

const n = (v) => Math.round(v).toLocaleString("ko-KR");

/** n통 보낼 때 — {units, won, left(보낸 뒤 남는 건수, 모르면 null), short(모자라면 true), can(지금 보낼 수 있는 통수)} */
export function smsCost(count, bal) {
  const units = count * LMS_UNITS;
  const has = Number.isFinite(bal?.sms);
  return { units, won: units * WON_PER_UNIT, left: has ? bal.sms - units : null, short: has && bal.sms < units, can: has ? Math.floor(bal.sms / LMS_UNITS) : null };
}

/** '36건 소진 · 약 720원' */
export const costText = (count) => {
  const c = smsCost(count);
  return `${n(c.units)}건 소진 · 약 ${n(c.won)}원`;
};
/** 확인 창에 붙이는 한 줄 */
export function costLine(count, bal) {
  const c = smsCost(count, bal);
  return `문자 ${costText(count)}` + (c.left == null ? "" : c.short ? ` — 잔량 ${n(bal.sms)}건이라 모자라요` : ` (보낸 뒤 ${n(c.left)}건 남음)`);
}
