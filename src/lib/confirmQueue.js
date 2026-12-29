// 오늘 볼 것 (2026-12-23) — 홈 › 오늘 볼 것 (components/ConfirmPage.jsx · 읽고 쓰기 lib/useConfirm.js)
// 세원: "컨펌 한 화면은 어디에 만드는거야? erp? ㅇㅇ 진행해줘바바" — 다른 Claude 창들이 만든 것을 한 화면에서 카드로 보고 [OK]·[고칠 말]만.
// 저장: settings confirm_queue = {items:[card]}
//   card = {id, kind, title, line, where, public, from, at,
//           media:[{id, type:"image"|"video", url | photo(ERP 사진 보관 이름), label, w, h}], choose, options:[{id, label}],
//           srcs:[{id, photo|url, label, w, h}] + media[].from:["s1"] = 그 컷을 만들 때 본 사진(12/27 세원). 카드의 from(넣은 창 이름)과는 다른 것
//           refs:{label, photos:[신마 사진]} — 견줘 볼 사진(12/26 세원 "디테일 컷 확인할때 신마 사진들도 띄워서 보여줘. 폰으로 볼때 촬영 탭으로 왔다갔다해야돼서").
//             photos = ERP 상품(shoot_items)의 photos 그대로('~images/…' 또는 https 주소). confirm_card.py add --item 이 넣는다,
//           status:"open"|"ok"|"fix"|"answered", answer:{pick, option, text, at, by}, taken}
//   arrange:true(kind '사진 고르기', 12/29 세원 "순서랑 썸네일 고르게 오늘 볼것에 쫙 깔아줘") = 사진을 다 깔고 상세 순서·썸네일·뺄 사진을 눌러서 고른다.
//     start:{drop:[media id]} = 처음부터 빼 둔 사진, answer 에 order(안 누른 사진까지 붙인 전체 순서)·thumbs(보여 줄 순서)·drop 이 더 들어간다.
//   카드는 다른 창이 poclo-cafe24/confirm_card.py 로 넣고(add) 답을 읽어 간다(answers → take). 14일 지난 카드를 지우는 것도 그쪽(사진 파일까지 지워야 해서).
// ⛔ 이 화면은 답을 적기만 한다 — 카페24·인스타에 올리는 일은 없다. OK 는 그 카드 하나에만(전체 OK 없음).
// ⛔ 손님에게 보이는 카드(public)는 어디에 올라가는지(where)가 비면 OK 가 안 된다(answerCard 에서도 막는다).
// 아래 바꾸기 함수는 changeKey 가 여러 번 부를 수 있어 순수하게 둔다. 저장된 카드에 모르는 칸이 있으면 그대로 남긴다.
import { photoUrl } from "./sinsang";

export const KEY = "confirm_queue";
export const EMPTY = { items: [] };
export const QUESTION = "질문";
export const ARRANGE = "사진 고르기";
export const KEEP_DAYS = 14;
export const NO_WHERE = "어디에 올라가는지 적혀 있지 않아요";

const STATUS = ["open", "ok", "fix", "answered"];
const str = (v) => String(v ?? "").trim();
const list = (v) => (Array.isArray(v) ? v : []);
const ids = (v) => list(v).map(str).filter(Boolean);

/** 저장된 카드 하나 → 화면이 믿고 쓰는 모양 */
export function normCard(x) {
  const srcs = Object.fromEntries(
    list(x.srcs)
      .filter((s) => s && str(s.id) && (str(s.url) || str(s.photo)))
      .map((s) => [str(s.id), { id: str(s.id), type: "image", url: str(s.url), photo: str(s.photo), label: str(s.label), w: Number(s.w) || 0, h: Number(s.h) || 0 }]),
  );
  const media = list(x.media)
    .filter((m) => m && (str(m.url) || str(m.photo)))
    .map((m, i) => ({
      id: str(m.id) || `m${i + 1}`,
      type: m.type === "video" ? "video" : "image",
      url: str(m.url),
      photo: str(m.photo),
      label: str(m.label),
      w: Number(m.w) || 0,
      h: Number(m.h) || 0,
      // 그 컷을 만들 때 본 사진 — 컷마다 새 객체라 크게 보기 자리를 객체로 찾는다
      from: list(m.from).map((id) => srcs[str(id)]).filter(Boolean).map((s) => ({ ...s })),
    }));
  const options = list(x.options)
    .map((o, i) => (typeof o === "string" ? { id: `o${i + 1}`, label: str(o) } : { id: str(o?.id) || `o${i + 1}`, label: str(o?.label) }))
    .filter((o) => o.label);
  const refs = list(x.refs?.photos).map((p) => str(photoUrl(p))).filter((u) => u.startsWith("https://"));
  const a = x.answer && typeof x.answer === "object" ? x.answer : null;
  return {
    id: str(x.id),
    kind: str(x.kind),
    title: str(x.title),
    line: str(x.line),
    where: str(x.where),
    public: !!x.public,
    from: str(x.from),
    at: str(x.at),
    media,
    choose: !!x.choose && str(x.kind) !== QUESTION,
    arrange: !!x.arrange && str(x.kind) !== QUESTION && media.length > 1,
    startDrop: ids(x.start?.drop).filter((id) => media.some((m) => m.id === id)),
    options,
    refs: refs.length ? { label: str(x.refs.label) || "신마 사진", urls: refs } : null,
    status: STATUS.includes(x.status) ? x.status : "open",
    answer: a && { pick: str(a.pick), option: str(a.option), text: str(a.text), at: str(a.at), by: str(a.by), order: ids(a.order), thumbs: ids(a.thumbs), drop: ids(a.drop) },
    taken: str(x.taken),
  };
}

/** 읽은 값 → 카드 목록 (이름표 없는 것·겹친 것은 뺀다) */
export function normCards(v) {
  const seen = new Set();
  return list(v?.items)
    .filter((x) => x && typeof x === "object")
    .map(normCard)
    .filter((c) => c.id && !seen.has(c.id) && seen.add(c.id));
}

/** 아직 안 본 카드 — 먼저 넣은 것부터(보는 중에 새 카드가 끼어들어 단추 자리가 밀리지 않게) */
export const openCards = (v) =>
  normCards(v)
    .filter((c) => c.status === "open")
    .sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
export const openCount = (v) => openCards(v).length;

/** 답한 카드 — 최근 14일(오래된 것 빼기), 방금 답한 것부터 */
export const doneCards = (v, now = Date.now(), days = KEEP_DAYS) =>
  normCards(v)
    .filter((c) => c.status !== "open" && now - (Date.parse(c.answer?.at) || 0) < days * 86400000)
    .sort((a, b) => Date.parse(b.answer.at) - Date.parse(a.answer.at));

/** [OK](질문은 [보내기])를 아직 못 누르는 까닭 — 누를 수 있으면 "" */
export function okBlock(card, { pick = "", option = "", text = "", order = [], thumbs = [] } = {}) {
  if (card.public && !card.where) return NO_WHERE;
  if (card.kind === QUESTION) return option || str(text) ? "" : "하나를 고르거나 직접 써 주세요";
  if (card.arrange && !order.length) return "상세 순서를 골라 주세요 (맨 앞 사진 하나만 눌러도 돼요)";
  if (card.arrange && !thumbs.length) return "썸네일 사진을 하나 이상 골라 주세요";
  if (card.choose && !card.media.some((m) => m.id === pick)) return "하나를 고르면 OK를 누를 수 있어요";
  return "";
}

/** 상세에 올라갈 전체 순서 — 누른 사진 먼저, 안 누른 사진은 원래 순서대로 뒤에(뺀 사진은 없음) */
export const fullOrder = (card, order = [], drop = []) => {
  const head = order.filter((id) => !drop.includes(id));
  return [...head, ...card.media.map((m) => m.id).filter((id) => !head.includes(id) && !drop.includes(id))];
};

/** 답 넣기 — status = "ok" | "fix" | "answered". 이미 답한 카드이거나 누를 수 없는 답이면 그대로 둔다 */
export const answerCard = (id, status, { pick = "", option = "", text = "", order = [], thumbs = [], drop = [], at, by = "" }) => (v) => ({
  ...v,
  items: list(v?.items).map((x) => {
    if (x?.id !== id) return x;
    const c = normCard(x);
    if (c.status !== "open") return x;
    if (status === "fix" ? !str(text) : okBlock(c, { pick, option, text, order, thumbs })) return x;
    if (status !== "fix" && (status === "answered") !== (c.kind === QUESTION)) return x;
    const know = (v) => v.filter((k) => c.media.some((m) => m.id === k));
    const picked = c.arrange ? { order: fullOrder(c, know(order), know(drop)), thumbs: know(thumbs), drop: know(drop) } : null;
    return { ...x, status, answer: { pick: pick || null, option: option || null, text: str(text), at, by, ...picked }, taken: null };
  }),
});

/** 되돌리기 — 다른 창이 아직 안 읽어 갔을 때만 */
export const undoCard = (id) => (v) => ({
  ...v,
  items: list(v?.items).map((x) => (x?.id === id && !x.taken && x.status !== "open" ? { ...x, status: "open", answer: null } : x)),
});

/** 고른 사진·영상 이름 — 이름이 없으면 '2번' */
export const pickLabel = (card, id) => {
  const i = card.media.findIndex((m) => m.id === id);
  return i < 0 ? "" : card.media[i].label || `${i + 1}번`;
};

/** '답한 것' 한 줄 */
export function answerText(card) {
  const a = card.answer || {};
  const option = card.options.find((o) => o.id === a.option)?.label || "";
  const nums = (v) => v.map((id) => card.media.findIndex((m) => m.id === id) + 1).filter(Boolean).join("·");
  if (card.arrange && card.status === "ok") return [`순서 ${nums(a.order)}`, `썸네일 ${nums(a.thumbs)}`, a.drop.length && `뺀 사진 ${nums(a.drop)}`, a.text].filter(Boolean).join(" / ");
  return [option || pickLabel(card, a.pick), a.text].filter(Boolean).join(" · ");
}
