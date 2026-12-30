// 촬영 관리 → 파트타이머 근무 (12/30) — 규칙은 lib/partTime.js syncDays, 여기는 읽고 저장하기만.
// 부르는 곳: 촬영 관리에서 촬영을 저장·삭제한 뒤(ShootDays useDays) · 파트타이머 관리를 열 때와 촬영이 바뀔 때(PartTimePage).
import { listContracts } from "./contract";
import { AUTO_FROM, EMPTY, KEY, peopleOf, syncDays } from "./partTime";
import { changeKey, loadKey } from "./shoot";

/** 근무에 상관 있는 것만 뽑은 글 — 이게 그대로면 맞춰 볼 필요가 없다 */
export const daySig = (items) =>
  JSON.stringify((items || []).filter((d) => d.on >= AUTO_FROM).map((d) => [d.id, d.on, d.time || "", (d.models || []).join(",")]));

/** 계약서 + 저장된 사람 (촬영 창의 모델 고르기) */
export async function loadPeople(online) {
  const [contracts, saved] = await Promise.all([listContracts(online), loadKey(KEY, online, EMPTY)]);
  return { people: peopleOf(saved, contracts), works: saved?.works || [] };
}

/** 바뀔 게 있을 때만 저장한다. 저장했으면 새 part_time, 아니면 null. 하나라도 못 읽으면 던진다(아무것도 안 바꿈) */
export async function syncWorks(online) {
  const [days, contracts, saved] = await Promise.all([loadKey("shoot_days", online, { items: [] }), listContracts(online), loadKey(KEY, online, EMPTY)]);
  const run = (v) => syncDays(v, peopleOf(v, contracts), days);
  if (run(saved) === saved) return null;
  return changeKey(KEY, online, run, EMPTY);
}
