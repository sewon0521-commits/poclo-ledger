// 늦는 주문 안내 글 — 칸에 넣을 값 · 주문마다 저절로 만든 초안 · [보내기] 줄 넣기 (2026-12-23, 전에는 LateOrders.jsx 안에 있던 것을 모음)
// ⛔ 문구 틀(lib/late NOTICE_TEMPLATES)은 글자 하나 바꾸지 않는다 — 칸만 채운다. 네이버페이 주문은 문자를 만들지 않는다(네이버 발송지연만, 12/20 세원).
// ⛔ 보내기는 세원이 누른 것만 — 여기서 저절로 보내는 길은 없다. 한 건 창(DraftSheet)과 한꺼번에 보내기가 queueSends 하나를 같이 쓴다.
import { changeKey } from "./shoot";
import { newId } from "./id";
import { NOTICE_KINDS, fillNotice, itemLabel, draftBlank, promisedOf } from "./late";

/** 12/4 문구 칸에 넣을 값 — 묶음은 묶음 상품, 주문 하나는 늦는 상품('·' 로 잇기, skill) · 입고일은 ERP 입고 예정(지났으면 비움 → 빨강) */
export function noticeVals(row) {
  const un = (row.lines || []).filter((l) => !l.ship);
  const ready = row.ready || un.filter((l) => l.eta?.stockOk);
  const wait = row.wait || un.filter((l) => !l.eta?.stockOk);
  const lead = row.rows ? row.lines?.[0] : row.lead || wait[0] || un[0];
  const head = row.head || [...new Set((wait.length ? wait : un).map(itemLabel))].join("·");
  // 늦는 상품이 여럿이면 전부 입고일이 있어야 — 하나라도 비었거나 지났으면 막고(세원에게), 다 있으면 가장 늦은 날
  const ws = (row.rows ? [lead] : wait.length ? wait : [lead]).filter(Boolean);
  const bad = ws.filter((l) => !l.eta?.inDay || l.eta.inPast);
  const latest = ws.filter((l) => l.eta?.inDay && !l.eta.inPast).sort((a, b) => String(a.eta.inBy).localeCompare(String(b.eta.inBy))).pop();
  const inRaw = bad.length ? bad.map((l) => `${itemLabel(l)} ${l.eta?.inDay ? `${l.eta.inDay} 지남` : "비어 있음"}`).join(", ") : latest?.eta.inDay || "";
  // 12/6 추정(자동) 날짜가 섞였나 — 초안 창에 '추정'으로 보여 세원이 확인하고 보내게(막지는 않음)
  const inEst = !bad.length && ws.some((l) => l.eta?.est);
  const inDay = bad.length ? "" : latest?.eta.inDay || "";
  // newDay = ③ 2차의 (새 날짜) — 12/23 아는 입고일이 있으면 그날로(없으면 예전처럼 빈칸)
  return { head, item: head, late: [...new Set(wait.map(itemLabel))].join(", "), ready: [...new Set(ready.map(itemLabel))].join(", "), inDay, newDay: inDay, inBy: inDay ? latest.eta.inBy : "", inRaw, inBad: bad.length > 0 || !ws.length, inEst, hasReady: ready.length > 0 && wait.length > 0 };
}
export const defaultKind = (row, v) => ((row.stage || row.rows?.[0]?.stage) === "second" ? "second" : !row.rows && v.hasReady ? "split" : "wait");
export const draftKey = (row) => (row.rows ? `g:${row.gkey}` : `o:${row.id}`);
export const kindLabel = (k) => (NOTICE_KINDS.find(([x]) => x === k) || ["", ""])[1];
export const isNpay = (x) => x?.place === "네이버페이";

const dayOfTime = (iso) => {
  const d = new Date(iso || "");
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** 문자를 또 맡기면 안 되는 주문 → Map(주문번호 → 이유) : 보내는 중이거나(delay_send) 오늘 이미 나감. skipId = 지금 다시 맡기는 그 일감 */
export function sendBusy(v, today, skip = new Set()) {
  const out = new Map();
  for (const x of v?.items || []) {
    if (x.purpose === "return" || skip.has(x.id)) continue;
    if (["queued", "running"].includes(x.status)) for (const o of x.orders || []) out.set(o, "이미 맡겨서 보내는 중이에요");
    else if (dayOfTime(x.doneAt || x.at) === today) for (const r of x.results || []) if (r.status === "sent") out.set(r.order, "오늘 이미 문자를 보냈어요");
  }
  return out;
}

/**
 * 주문 하나의 저절로 만든 안내 초안 — 1차·2차 때가 된 주문만(그 밖엔 null).
 *   {skip:'ship'}  = 전부 나감 → 안내 필요 없음 · {skip:'npay'} = 네이버 발송지연에서
 *   {kind, text, vals, edited, sent(맡겼거나 오늘 보냄), block:[보낼 수 없는 이유], ask:[맞는지 봐야 할 것], est, on(처음부터 체크)}
 */
export function autoDraft(x, { drafts = {}, busy = new Map(), today } = {}) {
  if (!["first", "second"].includes(x?.stage)) return null;
  const verdict = x.ship?.verdict || "unknown";
  if (verdict === "all") return { skip: "ship" };
  if (isNpay(x)) return { skip: "npay" };
  const vals = noticeVals(x);
  const base = defaultKind(x, vals);
  const saved = drafts[draftKey(x)]?.text ? drafts[draftKey(x)] : null;
  const kind = saved?.kind || base;
  const text = saved?.text || fillNotice(base, vals);
  const said = promisedOf(text, today);
  const block = [];
  const ask = [];
  if (verdict === "unknown") block.push("이지어드민 재고를 아직 몰라요");
  if (busy.has(x.id)) block.push(busy.get(x.id));
  else if (x.contacts?.some((c) => c.kind === "notice" && dayOfTime(c.on) === today)) block.push("오늘 이미 안내했어요");
  if (["split", "wait"].includes(kind) && vals.inBad) block.push("입고일을 적으면 완성돼요");
  else if (draftBlank(text)) block.push(vals.inBad ? "입고일을 적으면 완성돼요" : "글에 빈칸이 남았어요");
  if (said && said < today) block.push("글에 적은 날이 지났어요");
  if (vals.inEst) ask.push("입고일이 추정이에요");
  if (vals.inBy && vals.inBy === today) ask.push("입고일이 오늘이에요");
  for (const l of x.wait || []) for (const n of l.go?.near || []) ask.push(`이지어드민엔 '${n.option}' ${n.qty}장 — 같은 옵션인지 봐 주세요`);
  if (saved) {
    if (kind !== base) ask.push("고친 글이 지금 재고 판정과 달라요");
    else if (said && vals.inBy && said !== vals.inBy) ask.push("고친 글의 날짜가 입고 예정과 달라요");
  }
  return { kind, text, vals, edited: !!saved, est: vals.inEst, sent: busy.has(x.id), block, ask: [...new Set(ask)], on: !block.length && !ask.length };
}

/** 사무실 PC 가 문자를 보낼 수 있나 — 아니면 이유 한 줄 */
export function pcBlock(worker, now = Date.now()) {
  if (!(worker?.caps || []).includes("delaySend")) return "사무실 PC 프로그램을 다시 켜야 보내져요";
  return worker?.at && (now - new Date(worker.at).getTime()) / 60000 < 3 ? "" : "사무실 PC가 꺼져 있어요";
}

export const SEND_TITLE = "[포클로] 배송 안내";
/** 고른 주문 [{id, text, key}] → 일감 — 글이 똑같은 주문은 한 일감으로. ids(글 → 일감 id)를 들고 있으면 다시 눌러도 같은 id */
export function sendJobs(list, { at = new Date().toISOString(), batch = "", ids = new Map() } = {}) {
  const by = new Map();
  for (const o of list) {
    if (!by.has(o.text)) by.set(o.text, []);
    by.get(o.text).push(o);
  }
  return [...by].map(([text, os]) => {
    if (!ids.has(text)) ids.set(text, newId("dsend"));
    return { id: ids.get(text), orders: os.map((o) => o.id), text, title: SEND_TITLE, by: "ERP", at, status: "queued", key: os[0].key || `o:${os[0].id}`, ...(batch ? { batch } : {}) };
  });
}
/** delay_send 에 일감 더하기(순수) — 보내는 중이거나 오늘 이미 보낸 주문은 뺀다. 아직 안 끝난 일감은 줄여도 남긴다 */
export function addSends(v, jobs, today) {
  const items = v?.items || [];
  const mine = new Set(jobs.map((j) => j.id));
  const busy = sendBusy(v, today, mine);
  const fresh = jobs
    .filter((j) => !items.some((x) => x.id === j.id && x.status !== "queued")) // 다시 눌렀는데 벌써 시작했으면 그대로 둠
    .map((j) => ({ ...j, orders: j.orders.filter((o) => !busy.has(o)) }))
    .filter((j) => j.orders.length);
  const rest = items.filter((x) => !fresh.some((j) => j.id === x.id));
  const cut = Math.max(0, rest.length - 60);
  return { ...(v || {}), items: [...rest.filter((x, i) => i >= cut || ["queued", "running"].includes(x.status)), ...fresh] };
}
/**
 * [보내기] — 고른 주문 문자를 사무실 PC 에 맡긴다: delay_send 줄 + cs_queue 일감(12/4 한 건 창과 같은 길). 보내기 직전에 PC 가 주문을 다시 읽어 출고·취소·오늘 이미 보낸 주문은 또 뺀다.
 * → {sent: 맡긴 주문 수, skipped: 이미 맡겼거나 보내서 뺀 수}
 */
export async function queueSends(online, jobs, today) {
  const all = jobs.reduce((s, j) => s + j.orders.length, 0);
  const next = await changeKey("delay_send", online, (v) => addSends(v, jobs, today), { items: [] });
  const added = (next.items || []).filter((x) => x.status === "queued" && jobs.some((j) => j.id === x.id));
  if (added.length)
    await changeKey(
      "cs_queue",
      online,
      (v) => {
        const items = (v || {}).items || [];
        return { ...(v || {}), items: [...items, ...added.filter((x) => !items.some((q) => q.id === x.id)).map((x) => ({ id: x.id, kind: "delay_send", at: x.at }))] };
      },
      { items: [] },
    );
  const sent = added.reduce((s, x) => s + x.orders.length, 0);
  return { sent, skipped: all - sent };
}

/** 손님 이름 가리기 — 김** */
export const maskName = (n) => (String(n || "").trim() ? `${String(n).trim().charAt(0)}**` : "손님");
