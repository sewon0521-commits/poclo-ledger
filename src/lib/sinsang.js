// 신상 관리 (2026-10-01) — 노션 '쇼필공 OS' 의 신상관리 7쪽을 한 화면의 흐름으로.
//
// 세원(10/1, 노션 화면 17장과 함께): "샘플/사입 예정 등록 → 입고 픽 관리 → 코디 촬영 관리 → 업데이트 관리,
//   반납 등록하면 보류/반납 리스트, 입고일 기준 2주 안에 반납 — 샘플 반납/결제 관리. 지원이가 거의 다 관리하는데
//   들어갈 곳이 많고 복잡하다. 효율적으로 바꿀 건 바꾸고 디벨롭할 건 디벨롭해 줘."
//
// 노션은 같은 상품을 쪽마다 다른 보기로 다시 찾았다. 여기서는 **상품 한 장이 단계를 옮겨 다닌다**:
//   요청(request) → 입고·픽(arrived) → 촬영(pick) → 등록(shot) → 업데이트 완료(done)   / 보류·드랍(drop)
// 샘플의 끝(반납·결제)은 단계와 따로 간다 — 픽해서 촬영·등록까지 한 샘플도 기한 안에 반납하거나 결제해야 하므로.
//   반납 기한 = 입고일 + 14일(상품마다 바꿀 수 있음).
//   **결제와 반납은 같이 된다** (세원 10/1: "6컬러 M·L 12장을 받아 1컬러 M 만 결제하고 나머지는 반납") —
//   paid {on, colors, sizes, qty, amount, all} 와 returnedOn 을 따로 둔다. 반납했거나 '전부 결제'면 끝(closed).
//
// shoot_items 한 줄:
//   {id, type:"sample"|"buy", stage, name, fullName, vendor, vendorId, place, kind, price, url, goodsId,
//    photo(보관 이름)|photoUrl(바깥 주소), colors, sizes, fabric, origin, memo,
//    contact {mobile, tel, kakao, insta, site}, desc,   // 신상마켓 '제품 설명'에 거래처가 적어 둔 연락처 · 그 글
//    asked, askedOn, pickup, retryOn,      // 거래처 샘플 요청(+날짜) · 샘플 픽업 요청 · 샘플 재요청 날짜
//    refused, refusedOn, refusedWhy,       // 거래처가 샘플이 안 된다고 함 → 보류·드랍에 '샘플 안 됨'으로 (이유 한 줄)
//    arrivedOn, arrivedOpts,               // 입고일 · 입고된 색상·사이즈
//    pickedOn, shoots[{on, opts}],          // 촬영 1차·2차… (날짜 · 색상 및 사이즈). shootDate·shootOpts 는 1차 사본
//    models:["주현","연서"],                 // 입은 모델 짧은 이름 (아래 MODELS) — erp_sync.py 가 메모 `모델:` 줄로
//    shotOn, doneOn, channels:{cafe24},
//    returning, hold, packed, packedOn, paid, returnedOn, returnDays,
//    buyQty,                               // 사입 수량 (대납금 = 도매가 × 수량)
//    trashedOn,                            // 휴지통에 버린 날 (stage "trash") — 다시 담으면 막는다
//    rounds:[{on, sourcedOn, askedOn, arrivedOn, doneOn, returnedOn, paid…}], resampledOn,  // 업데이트 완료 뒤 다시 요청한 지난 샘플 (resample)
//    notes:[{by, text, at}], createdAt}

import { dayKey, shiftDay } from "./journal";
import { WEAR, normWear } from "./measure";

/** 소싱한 날 — 직접 고친 날(sourcedOn) → 없으면 신마에서 담은 날(createdAt, 이 기기 시각) (10/12) */
export const sourcedOf = (x) => x.sourcedOn || (x.createdAt ? dayKey(new Date(x.createdAt)) : "");

export const STAGES = [
  ["request", "요청", "요청할 상품을 담아 두고, 거래처 이름 옆 '카톡 글 복사'로 요청하세요. 안 된다는 상품은 '안 됨'."],
  ["arrived", "입고·픽", "들어온 상품 — 입어 보고 픽할지 정해요"],
  ["pick", "촬영", "픽한 상품 — 촬영 대기"],
  ["shot", "등록", "촬영 끝 — 상품등록 대기"],
  ["done", "업데이트 완료", "등록까지 끝난 상품"],
];
export const stageName = (k) => (k === "drop" ? "보류·드랍" : k === "trash" ? "휴지통" : k === "back" ? "반납 등록" : STAGES.find(([s]) => s === k)?.[1] || "요청");

/**
 * 사입 대납금 — 사입 상품의 도매가 × 수량(안 적으면 1장). 샘플은 0.
 * 세원 10/1: "픽업 요청 모아보기에서 거래처 건물 옆에 - 대납금 적어줄 수 있나? '플레이 PLAY / NPH(남평화) 3층 60 - 18000원' 이런 식으로"
 */
export const buyAmount = (x) => (x.type === "buy" ? (Number(x.price) || 0) * (Number(x.buyQty) || 1) : 0);

// 10/1 세원: "지금은 카페24 업로드 빼고 에이블리·지그재그·스마트스토어 다 없애줘"
export const CHANNELS = [["cafe24", "카페24"]];

export const RETURN_DAYS = 14;

/** 예전 기록 읽기 — 9/30 첫 판(status), 10/1 첫 판(settle 하나) */
const OLD = { want: "request", arrived: "arrived", pick: "pick", planned: "pick", shot: "shot", back: "drop" };
export function normalize(x) {
  const y = { type: "sample", ...x, stage: x.stage || OLD[x.status] || "request" };
  // 10/5: '반납 등록'은 보류·드랍이 아니라 반납 쪽(stage back) — 예전에 보류·드랍으로 간 반납 등록 샘플도 그쪽으로 본다
  if (y.stage === "drop" && y.returning && !y.refused && y.type !== "buy") y.stage = "back";
  if (x.settle === "returned" && !x.returnedOn) y.returnedOn = x.settledOn || "";
  if (x.settle === "paid" && !x.paid) y.paid = { on: x.settledOn || "" };
  return y;
}

/** 샘플의 끝 — 거래처에 반납했거나, 받은 걸 전부 결제했다 */
export const closed = (x) => !!x.returnedOn || !!x.paid?.all;

/**
 * 반납 기한 — 샘플이고 입고일이 있고 아직 끝나지 않았을 때만.
 * 10/3 세원: "반납 날짜를 입고일 포함 14일로" — 입고일이 1일째, 14일째가 기한 (10/1 입고 → 10/14). 예전엔 입고일 + 14일(10/15)이었다.
 */
export function dueOf(x) {
  if (x.type === "buy" || !x.arrivedOn || closed(x)) return "";
  return shiftDay(x.arrivedOn, Math.max(1, Number(x.returnDays) || RETURN_DAYS) - 1 + extendDays(x));
}

/**
 * 반납 기한 연장 (10/4 세원: "샘플을 받고 사진을 찍어야 했는데 못 찍으면 거래처한테 일주일만 늘려 달라고 요청하거든. 늘리는 란 + 멘트 바로 복사")
 * extensions = [{on: 연장한 날, days}] — 거래처가 된다고 하면 하나씩 쌓인다. 기한은 원래 기한 + 다 더한 날수. extendAskedOn = 멘트를 복사한(요청한) 날.
 */
export const extendDays = (x) => (x.extensions || []).reduce((n, e) => n + (Number(e.days) || 0), 0);
export const EXTEND_MSG = `사장님 안녕하세요!
다름이 아니라 저번에 내려주셨던 [제품명] 상품 촬영을 아직 못해서요ㅠ
혹시 일주일만 기간 연장 가능한지 여쭤보려고 연락드렸습니다..!`;
const SPAN = (d) => (d === 7 ? "일주일만" : d === 14 ? "2주만" : d % 7 === 0 ? `${d / 7}주만` : `${d}일만`);
/** 연장 요청 멘트 — [제품명] 자리에 [345,348], 늘릴 날이 7일이 아니면 '일주일만'도 맞춰 바꾼다 */
export const extendText = (names, days = 7) =>
  EXTEND_MSG.replace("[제품명]", `[${names.join(",")}]`).replace("일주일만", SPAN(Number(days) || 7));

/**
 * 혼용률 '도매문의' (11/9 세원: "혼용률에 도매문의 적혀 있으면 거래처에 바로 복붙할 수 있게 멘트 — 안녕하세요 사장님! / 저희 [제품명] 상품 혼용률 공유 부탁드립니다!!")
 * 신마 혼용률 칸에 거래처가 '도매문의'를 적어 둔 상품('면 100%, 도매문의' 처럼 섞여서도). [제품명] 자리에 [상품명] — 여럿이면 [이름,이름].
 * 거래처가 알려 주면 혼용률 칸을 고친다 → '도매문의' 가 빠지면 멘트 칸도 사라진다.
 */
export const FABRIC_MSG = `안녕하세요 사장님!
저희 [제품명] 상품 혼용률 공유 부탁드립니다!!`;
export const fabricAsk = (x) => /도매\s*문의/.test(x?.fabric || "");
export const fabricText = (names) => FABRIC_MSG.replace("[제품명]", `[${names.join(",")}]`);

/**
 * 촬영 기록 (10/3 세원: "터지는 상품은 아더컬러를 찍는 경우가 많아. 9/1 1차, 잘 팔려서 9/5 2차, 아더컬러 추가해서 또 터지면 9/10 3차 — + 로 늘리게")
 * shoots = [{on, opts}] (1차부터). 예전 칸 shootDate·shootOpts 는 1차로 읽고, 고치면 1차 값으로 같이 적어 둔다(코디 촬영일 등 예전 코드용).
 */
export function shootsOf(x) {
  if (Array.isArray(x.shoots) && x.shoots.length) {
    return x.shoots.map((s, i) => (i === 0 && !s.on && x.shootDate ? { ...s, on: x.shootDate } : s));
  }
  return [{ on: x.shootDate || "", opts: x.shootOpts || "" }];
}
export const withShoots = (shoots) => ({ shoots, shootDate: shoots[0]?.on || "", shootOpts: shoots[0]?.opts || "" });

/**
 * 상품마다 입은 모델 (10/31 세원: "상품마다 '모델'을 여러 명 고를 수 있게") — item.models: ["주현", "연서"], 아무도 안 고르면 [].
 * ⚠ 칸 이름 models 를 바꾸지 말 것: poclo-cafe24/erp_sync.py 가 이 값을 상품 메모 `모델:` 줄로 옮기고, 그걸로 상세페이지 맨 위 모델 정보 띠가 정해진다.
 * 짧은 이름으로 저장한다(촬영 관리엔 '이주현'·'남연서'처럼 성까지). 모델이 늘면 여기에 더한다 — 순서 = 칩 순서 = 저장 순서.
 */
// 11/9 세원: "모델 이주현, 김태은 두 명만 쓸 거야" — 연서·지원 칩은 뺐다(예전에 저장된 상품의 연서·지원은 그대로 남고, 상품 창에서 회색 칩으로 보여 뺄 수 있다)
export const MODELS = ["주현", "태은"];
export const modelsOf = (x) => (Array.isArray(x?.models) ? x.models.filter(Boolean) : []);
/** '이주현' → '주현' (모르는 이름은 "") */
export const modelShort = (name) => {
  const n = String(name || "").replace(/\s+/g, "");
  return MODELS.find((m) => n === m || (n.endsWith(m) && n.length - m.length <= 2)) || "";
};
/** 고른 순서와 상관없이 MODELS 순서로 (모르는 이름은 뒤에 그대로) */
export const sortModels = (list) => [...MODELS.filter((m) => list.includes(m)), ...list.filter((m) => !MODELS.includes(m))];
/**
 * 추천 모델 — 상품 촬영일(shotOn, 없으면 마지막 촬영 차수 날짜)에 촬영 관리(shoot_days) 줄이 하나뿐이고 그 줄 모델이 한 명일 때만.
 * 10/28 처럼 한 날 두 줄(한 명은 당일 취소)이면 누가 입었는지 몰라서 추천하지 않는다. 추천은 보여 주기만 — 누르기 전엔 저장 안 함.
 */
export function suggestModel(x, days) {
  const on = x.shotOn || shootsOf(x).filter((r) => r.on).at(-1)?.on || "";
  if (!on) return "";
  const rows = (days || []).filter((r) => r.on === on);
  if (rows.length !== 1) return "";
  const ms = (rows[0].models || []).map((s) => String(s).trim()).filter(Boolean);
  return ms.length === 1 ? modelShort(ms[0]) : "";
}

/** 오늘부터 며칠 남았나 (음수 = 초과) */
export function daysLeft(due, today = dayKey()) {
  const d = (k) => {
    const [y, m, dd] = k.split("-").map(Number);
    return new Date(y, m - 1, dd).getTime();
  };
  return Math.round((d(due) - d(today)) / 86400000);
}

export function dueLabel(n) {
  return n < 0 ? `반납 ${-n}일 초과` : n === 0 ? "반납 당일" : `반납 ${n}일 남음`;
}

/** 결제한 것 한 줄 — '블랙 M 1장 22,000원' */
export function paidLabel(p) {
  if (!p) return "";
  const n = Number(p.amount) ? `${Number(p.amount).toLocaleString("ko-KR")}원` : "";
  return [p.colors, p.sizes, p.qty ? `${p.qty}장` : "", n].filter(Boolean).join(" ") || "결제함";
}

/** 단계를 옮길 때 같이 적는 것 — 날짜는 그때 오늘로 */
/**
 * 바뀐 칸만 (10/27 세원: "입고 완료를 눌러도 계속 요청으로 돌아오는 버그") — 단계 옮기기·상품 창 저장이 상품을 **통째로** 써서,
 * 다른 화면(지원 폰 · 열어 둔 상품 창)에 남은 예전 값이 나중에 저장되면 방금 바꾼 단계를 되돌렸다. 저장은 이걸로 바뀐 칸만.
 */
export const changedOf = (next, prev) =>
  Object.fromEntries(
    Object.keys({ ...prev, ...next })
      .filter((k) => JSON.stringify(next[k]) !== JSON.stringify(prev[k]))
      .map((k) => [k, next[k]]),
  );

/**
 * 샘플 다시 요청 (12/14 세원: "샘플을 재요청하는 경우가 있거든? 근데 해당 상품이 이미 업데이트 완료로 가 있으면
 *   정보를 저장한 채로 다시 요청으로 보낼 수 있는 걸 만들어 줄 수 있을까?")
 * 업데이트 완료 → 요청으로 옮길 때 moveTo 가 이걸 쓴다(카드 '샘플 재요청' · 상품 창 단계 고르기 둘 다).
 * 상품 정보(이름·거래처·사진·색상·사이즈·실측·착용정보·판매가·우리 상품명·촬영 차수·디테일컷·댓글)는 그대로 두고,
 * 지난 샘플 한 바퀴(소싱~반납·결제)의 날짜만 rounds 에 남긴 뒤 비운다 — 안 비우면 '입고 완료'가 옛 입고일을 다시 쓰고
 * (moveTo 는 x.arrivedOn || today) 옛 반납일 때문에 새 샘플이 반납·결제 예정에 안 뜬다(closed).
 * 소싱한 날은 오늘 — 요청 탭 오늘 소싱 묶음에 뜬다. ⚠ retryOn(거래처가 '나중에 다시 요청해 달라'고 한 날)과는 다른 것.
 */
const ROUND_KEYS = ["asked", "askedOn", "pickup", "retryOn", "refused", "refusedOn", "refusedWhy", "arrivedOn", "arrivedOpts", "pickedOn", "shotOn", "doneOn",
  "returning", "hold", "packed", "packedOn", "paid", "returnedOn", "extensions", "extendAskedOn", "backOn", "backFrom", "settle", "settledOn"];
const emptyOf = (v) => (typeof v === "boolean" ? false : Array.isArray(v) ? [] : v && typeof v === "object" ? null : "");
const filledV = (v) => !(v == null || v === "" || v === false || (Array.isArray(v) && !v.length));
export function resample(x, today = dayKey()) {
  const round = { on: today, sourcedOn: sourcedOf(x) };
  const p = { stage: "request", sourcedOn: today, resampledOn: today };
  for (const k of ROUND_KEYS) {
    if (!filledV(x[k])) continue;
    round[k] = x[k];
    p[k] = emptyOf(x[k]);
  }
  p.rounds = [...(x.rounds || []), Object.fromEntries(Object.entries(round).filter(([, v]) => filledV(v)))];
  return { ...x, ...p };
}
/** 지난 샘플 한 줄 — '1차 소싱 10/1 · 입고 10/3 · 완료 10/20 · 반납 10/14' */
export function roundLine(r, i) {
  const m = (k) => (k ? `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}` : "");
  const bits = [
    r.sourcedOn && `소싱 ${m(r.sourcedOn)}`,
    r.arrivedOn && `입고 ${m(r.arrivedOn)}`,
    r.doneOn && `완료 ${m(r.doneOn)}`,
    r.returnedOn && `반납 ${m(r.returnedOn)}`,
    r.paid && `결제${r.paid.on ? ` ${m(r.paid.on)}` : ""}`,
  ].filter(Boolean);
  return `${i + 1}차 ${bits.join(" · ") || "기록 없음"} → ${m(r.on)} 다시 요청`;
}

export function moveTo(x, stage, today = dayKey()) {
  if (stage === "request" && x.stage === "done") return resample(x, today);
  const p = { stage };
  // backFrom: 어디서 반납 등록했나 — 취소하면 그 단계로 (10/20 촬영 탭에서도 반납 등록)
  if (stage === "back") Object.assign(p, { returning: true, backOn: x.backOn || today, backFrom: x.stage === "back" ? x.backFrom || "" : x.stage });
  if (stage !== "drop" && stage !== "trash") p.refused = false;
  if (stage !== "trash") p.trashedOn = "";
  if (stage === "arrived") Object.assign(p, { arrivedOn: x.arrivedOn || today, returning: false, hold: false });
  if (stage === "pick") Object.assign(p, { pickedOn: x.pickedOn || today, returning: false, hold: false });
  if (stage === "shot") Object.assign(p, { shotOn: x.shotOn || today }, x.stage === "back" ? { returning: false } : {});
  if (stage === "done") p.doneOn = x.doneOn || today;
  return { ...x, ...p };
}

/** 반납 등록을 취소하면 돌아갈 단계 — 반납 등록한 그 단계 (11/17 등록 탭에서도 반납 등록) */
export const backTo = (x) => (x.backFrom === "pick" || x.backFrom === "shot" ? x.backFrom : "arrived");
export const backToName = (x) => ({ pick: "촬영", shot: "등록" })[backTo(x)] || "입고·픽";

// ---------------------------------------------------------------- 이름 다듬기

// 옷 '모양' 낱말 — 이 뒤에 또 큰 갈래 낱말이 오면 겹치는 말이라 뗀다
const SHAPE = /(집업|바람막이|가디건|맨투맨|조끼|베스트|야상|패딩|트렌치|블루종|나시|뷔스티에|원피스|스커트|슬랙스|데님|레깅스)$/;
const GENERIC = /^(점퍼|니트|자켓|재킷|티|티셔츠|셔츠|남방|팬츠|바지|코트|아우터|상의|하의|의류)$/;

// 머리말에 쓰는 말 — 이것만으로 된 '…)' 은 이름이 아니라 꾸밈말이다 (가을신상) · 26FW 재진행) · 주문폭주) · 9컬러))
// 세원 10/1: "9컬러)찰랑모달긴팔티(26fw가을신상,… 이면 9컬러를 상품명으로 해 두더라. 상품명은 찰랑모달긴팔티야."
const HYPE = /신상|신규|재진행|재입고|리오더|인기|폭주|주문|베스트|추천|당일|출고|간절기|봄|여름|가을|겨울|s\/?s|f\/?w|new|best|hot|sale|세일|특가|단독|자체제작|국내생산|이번\s*주|금주|컬러|칼라|colou?rs?|색상?|계절|\d+\s*(차|월|년)?|[초늦한]/gi;
const hypeOnly = (w) => !String(w).replace(HYPE, "").replace(/[^0-9A-Za-z가-힣]/g, "");
// 이름 앞에 붙여 쓴 시즌 표시 — '26FW이브OPS' → '이브OPS'
const unSeason = (w) => String(w).replace(/^\d{0,4}\s*(fw|ss|f\/w|s\/s)(?=[가-힣A-Za-z])/i, "") || w;

/** '머리 ) 나머지' 를 가른다 — 머리가 꾸밈말이면 나머지가 이름, 머리가 이름이면 나머지는 설명 */
function headOrTail(s) {
  const m = s.match(/^([^()[\]]{1,16}?)\s*[)\]]+\s*(.*)$/);
  if (!m) return s;
  const head = unSeason(m[1].trim());
  const tail = m[2].trim();
  return hypeOnly(head) ? tail || head : head;
}

/**
 * 신상마켓 상품명 → 부르는 이름 (세원 10/1):
 *   '가을신상)유카 셔링 하이넥 집업 바람막이 점퍼' → '유카 셔링 하이넥 집업 바람막이'
 *   '신상) 로이 하이넥 집업 니트 (도톰 니트가디건)' → '로이 하이넥 집업'      '가을 신상) 로즈sk' → '로즈sk'
 *   '에이골덴SK )) FW 재진행 골덴 코듀로이 셔링 플리츠 플레어 뒷밴딩' → '에이골덴SK'   (앞이 이름, 뒤는 설명)
 * 세원 10/1 (카톡에 적을 때 안 길어지게): 이름 한 낱말 뒤에 검색용 낱말을 늘어놓은 상품명은 **앞 낱말만**
 *   '코이셔링PT 쭈리 fw가을 부츠컷 발레코어 팬츠 밴딩 체형보정' → '코이셔링PT'   '26FW)제나폴딩P 와이드부츠컷 면바지…' → '제나폴딩P'
 *   '345 사계절 3컬러 와이드 절개 팬츠 허리밴딩 청바지' → '345'  (번호로 부르는 상품)
 *   '부츠컷팬츠 셔링팬츠 밴딩팬츠 레이어드팬츠…' → '부츠컷팬츠'   '[블룸PT] 부츠컷팬츠 셔링팬츠…' → '블룸PT' (맨 앞 괄호 안이 이름이면 그것)
 * ① 맨 앞 괄호 안이 이름(코드·번호)이면 그것 ② 맨 앞 '…)' 가 꾸밈말(가을신상)이면 떼고, 이름이면 그것만 ③ 괄호·대괄호 안을 뗀다
 * ④ 첫 낱말이 번호(345) · 코드(한글+영문 끝: PT·SK·P) · 옷 이름(부츠컷팬츠)이면 그것만
 * ⑤ 아니면 끝 낱말이 큰 갈래 말(점퍼·니트…)이고 바로 앞이 이미 옷 모양 말(집업·바람막이…)일 때 끝 낱말을 뗀다.
 */
const CODE = /[가-힣][A-Za-z]{1,4}$/;
const NUMBER = /^(?!(19|20)\d\d$)\d{2,5}$/;
const NOUN = /(팬츠|바지|슬랙스|청바지|데님|스커트|치마|원피스|니트|티셔츠|티|셔츠|블라우스|자켓|재킷|점퍼|코트|가디건|조끼|베스트|후드|맨투맨|나시|집업|바람막이|패딩|야상|세트)$/;

/**
 * '앞_뒤' 가르기 (밑줄은 거래처마다 이름과 설명 사이에 쓴다):
 *   앞이 꾸밈말이면 뒤가 이름 — 'New_로맨틱레이스나시' · 'FW신상_워시드 페오니 티셔츠'
 *   앞이 이름 꼴(코드·번호·옷 이름으로 끝남)이거나 뒤가 꾸밈말로 시작하면 앞이 이름 — '누크패딩__26fw 신상…' · '모헤어V넥_26fw가을신상…' · '모먼트 코듀로이 자켓_ 코튼…'
 *   아니면 밑줄만 띄어쓰기로 — '로고없음_후드 퀼팅 숏 패딩'
 */
function splitUnderscore(s) {
  const m = s.match(/^([^_]{1,20}?)\s*_+\s*(.*)$/);
  if (!m) return s;
  const head = unSeason(m[1].trim());
  const tail = m[2].trim();
  if (!tail || hypeOnly(head)) return tail || head;
  const first = unSeason(tail.split(/\s+/)[0] || "");
  if (CODE.test(head) || NUMBER.test(head) || NOUN.test(head) || hypeOnly(first)) return head;
  return `${head} ${tail}`;
}

export function cleanName(title) {
  let s = String(title || "").trim();
  // 맨 앞(꾸밈말 뒤) 괄호 안이 이름이면 그것 — '[블룸PT] 부츠컷팬츠…' · '신상( 빅텐셀T )…' · '폭주(프렌치가디건) 붙어있는상품…'
  const group = s.match(/^([^()[\]]*?)[[(]\s*([^\])]+?)\s*[\])]/);
  const named = (t) => CODE.test(t) || NUMBER.test(t) || (!/\s/.test(t) && NOUN.test(t) && t.replace(NOUN, "").length >= 2);
  if (group && hypeOnly(group[1].trim()) && named(group[2].trim())) return group[2].trim();
  s = splitUnderscore(headOrTail(headOrTail(s)));
  // 괄호·대괄호 안, 그리고 끝까지 닫히지 않은 괄호('…긴팔티(26fw가을신상,후들티,…' — 신마가 잘라 보여 준 것)
  s = s.replace(/\([^)]*\)|\[[^\]]*\]|[([][^)\]]*$/g, " ").replace(/[★☆♥♡●◆■()[\]]/g, " ");
  s = s.replace(/_/g, " ").replace(/\s+/g, " ").trim(); // 'FW신상_워시드 페오니 티셔츠' — 밑줄도 낱말 사이
  const w = s.split(" ");
  w[0] = unSeason(w[0]);
  // 맨 앞의 꾸밈말 낱말(5컬러 · 가을신상 · NEW)은 뗀다 — 번호(345)는 이름이니 남긴다
  while (w.length > 1 && !NUMBER.test(w[0]) && hypeOnly(w[0])) w.shift();
  if (w.length > 1 && (NUMBER.test(w[0]) || CODE.test(w[0]) || (NOUN.test(w[0]) && w[0].replace(NOUN, "").length >= 2))) return w[0];
  if (w.length >= 3 && GENERIC.test(w[w.length - 1]) && SHAPE.test(w[w.length - 2])) w.pop();
  return w.join(" ") || String(title || "").trim();
}

/** 거래처 이름 — 한글 먼저, 영어 뒤 (세원 10/1: 'mineD 마인디' → '마인디 mineD', 매입 거래처 표기와 같게) */
export function vendorName(raw) {
  const s = String(raw || "").replace(/[()[\]]/g, " ");
  const ko = (s.match(/[가-힣][가-힣0-9]*/g) || []).join(" ").trim();
  const en = (s.match(/[A-Za-z][A-Za-z0-9.&'-]*/g) || []).join(" ").trim();
  return [ko, en].filter(Boolean).join(" ") || s.trim();
}

const squash = (s) => String(s || "").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
const koPart = (s) => squash((String(s || "").replace(/주식회사|\(주\)/g, "").match(/[가-힣]+/g) || []).join(""));
const enPart = (s) => squash((String(s || "").match(/[A-Za-z]+/g) || []).join(""));

const digits = (v) => String(v || "").replace(/\D/g, "");

/**
 * 매입 장부 거래처(돈 › 거래처)에서 같은 곳 찾기.
 * ① 전화번호가 같으면 그 거래처다(이름은 흔들려도 번호는 안 흔들린다 — 장끼 맞추기와 같은 규칙)
 * ② 이름(한글 또는 영어 부분)이 같고, 여럿이면 위치(디오트 1층 C13)가 같은 곳. 이름이 다르면 위치가 같아도 다른 가게로 본다(자리는 바뀐다).
 */
export function findVendor(name, place, vendors, contact) {
  const nums = [contact?.mobile, contact?.tel].map(digits).filter((n) => n.length >= 9);
  const byPhone = nums.length ? (vendors || []).find((v) => nums.includes(digits(v.phone))) : null;
  if (byPhone) return byPhone;
  const ko = koPart(name);
  const en = enPart(name);
  const same = (vendors || []).filter((v) => {
    const vk = koPart(v.name);
    const ve = enPart(v.name);
    return (ko.length >= 2 && vk === ko) || (en.length >= 3 && ve === en);
  });
  if (same.length <= 1) return same[0] || null;
  return same.find((v) => squash(v.address) === squash(place)) || same[0];
}

// ---------------------------------------------------------------- 거래처 연락처 (신상마켓 '제품 설명')
//
// 세원 10/1: "제품 설명을 누르면 거기 카카오톡 아이디, 인스타그램, 전화번호 — 거래처가 만든 정보가 나와. 이것도 같이."
//   Tel : 02-2117-8872 / 매장폰 : 010-4896-9951 / 카카오톡 주문 아이디: ozbridge2 / http://www.ozbridge.co.kr/

const fmtPhone = (raw) => {
  const n = digits(raw);
  const head = n.startsWith("02") ? 2 : 3;
  return `${n.slice(0, head)}-${n.slice(head, n.length - 4)}-${n.slice(-4)}`;
};

/** 제품 설명 글 → {mobile, tel, kakao, insta, site} (없는 건 빈 글) */
export function contactOf(text) {
  const s = String(text || "");
  const c = { mobile: "", tel: "", kakao: "", insta: "", site: "" };
  // '010 - 1234 - 5678' · '010.1234.5678' · '010ㅡ1234ㅡ5678' 도 (담기 단추의 '전화 있음' 판단과 같은 규칙 — 10/14)
  for (const m of s.matchAll(/(?:^|[^\d])(0\d{1,2}[ \t]*[-.)ㅡ~]?[ \t]*\d{3,4}[ \t]*[-.ㅡ~]?[ \t]*\d{4})(?!\d)/g)) {
    const n = digits(m[1]);
    if (n.length < 9 || n.length > 11) continue;
    const mobile = /^01[016789]/.test(n);
    if (mobile && !c.mobile) c.mobile = fmtPhone(n);
    if (!mobile && !c.tel) c.tel = fmtPhone(n);
  }
  const kUrl = s.match(/(?:pf|open)\.kakao\.com\/[^\s<>"']+/i);
  const kId =
    s.match(/(?:카카오\s*톡?|카톡|kakao\s*talk|kakao)[^\n:：)\]》]{0,14}[:：)\]》]\s*@?([A-Za-z0-9][\w.-]{2,29})/i) ||
    s.match(/(?:카카오\s*톡?|카톡|kakao\s*talk|kakao)\s*(?:주문\s*)?(?:id|아이디)?\s*@?([A-Za-z][\w.-]{2,29})/i);
  c.kakao = kUrl ? kUrl[0] : kId && !/^(https?|www|id)$/i.test(kId[1]) ? kId[1] : "";
  const ig =
    s.match(/instagram\.com\/([A-Za-z0-9_.]+)/i) ||
    s.match(/(?:인스타\s*그램|인스타|insta\s*gram|insta(?!\s*gram))\s*(?:아이디|계정|주소|id)?\s*[:：)\]》=-]?\s*@?([A-Za-z0-9_.]{3,30})/i);
  // 그냥 '@아이디' 만 적힌 건 인스타로 본다 — 카톡 아이디를 '@' 로 적은 것과 겹치면 뺀다
  const bare = ig ? null : s.match(/(?:^|\s)@([A-Za-z0-9_.]{3,30})/);
  const insta = (ig || bare)?.[1]?.replace(/\.$/, "") || "";
  c.insta = insta && !/^(https?|www|com|id|gram)$/i.test(insta) && !(bare && insta === c.kakao) ? insta : "";
  const site = (s.match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) || []).find((u) => !/instagram\.com|kakao\.com/i.test(u));
  c.site = site || "";
  return c;
}

/**
 * 매장 화면·'매장 정보'에서 읽은 연락처(담기 단추의 sc — 10/14)로 빈 칸만 채운다. 제품 설명에 적힌 게 먼저.
 * sc = {tel, kakao, insta, wechat, how, kakaoGuess} — kakaoGuess 는 아이콘으로 못 가려 순서로 짐작한 카톡.
 */
export function withStoreContact(c, sc) {
  if (!sc || !(sc.tel || sc.kakao || sc.insta || sc.wechat)) return c;
  const out = { ...c };
  const n = digits(sc.tel);
  let used = false;
  if (n.length >= 9 && n.length <= 11) {
    const mobile = /^01[016789]/.test(n);
    const k = mobile ? "mobile" : "tel";
    if (!out[k]) {
      out[k] = fmtPhone(n);
      used = true;
    }
  }
  if (!out.kakao && sc.kakao) {
    out.kakao = String(sc.kakao).replace(/^@/, "");
    if (sc.kakaoGuess) out.kakaoGuess = true;
    used = true;
  }
  if (!out.insta && sc.insta) {
    out.insta = String(sc.insta).replace(/^@/, "");
    used = true;
  }
  if (!out.wechat && sc.wechat) {
    out.wechat = sc.wechat;
    used = true;
  }
  if (used) out.from = sc.how || "매장 정보";
  return out;
}

/** 연락처를 읽기 좋게 — ['매장폰 010-…', '전화 02-…', '카톡 ozbridge2', '인스타 @…', '홈페이지 …'] */
export function contactLines(c) {
  if (!c) return [];
  return [
    c.mobile && `매장폰 ${c.mobile}`,
    c.tel && `전화 ${c.tel}`,
    c.kakao && `카톡 ${c.kakao}${c.kakaoGuess ? " (짐작)" : ""}`,
    c.insta && `인스타 @${c.insta}`,
    c.wechat && `위챗 ${c.wechat}`,
    c.site && `홈페이지 ${c.site}`,
  ].filter(Boolean);
}

/**
 * 거래처에 연락처 채우기 — **빈 칸만 채우고 이미 적힌 건 건드리지 않는다** (지원이 적어 둔 메모·전화가 기준).
 * 전화 칸은 하나라 휴대폰(매장폰)을 먼저 넣는다(장끼의 전화번호와 맞물린다). 나머지는 메모 뒤에 ' / ' 로 잇는다.
 * 바꿀 게 없으면 null.
 */
export function vendorFill(v, c) {
  if (!c) return null;
  const phone = v.phone || c.mobile || c.tel || "";
  const hay = `${v.memo || ""} ${phone}`.toLowerCase();
  const hayNum = digits(hay);
  const has = (val) => (/^[\d-]+$/.test(val) ? hayNum.includes(digits(val)) : hay.includes(String(val).toLowerCase()));
  const add = [
    [c.mobile, `매장폰 ${c.mobile}`],
    [c.tel, `전화 ${c.tel}`],
    [c.kakao, `카톡 ${c.kakao}${c.kakaoGuess ? " (짐작)" : ""}`],
    [c.insta, `인스타 @${c.insta}`],
    [c.wechat, `위챗 ${c.wechat}`],
    [c.site, `홈페이지 ${c.site}`],
  ]
    .filter(([val]) => val && !has(val))
    .map(([, line]) => line);
  if (phone === (v.phone || "") && !add.length) return null;
  return { phone, memo: [v.memo, ...add].filter(Boolean).join(" / ") };
}

// ---------------------------------------------------------------- 샘플 거절 기록
//
// 세원 10/1: "샘플 거절을 당한 거래처는 어떤 이유로 거절당했는지 적을 수 있게. 다음번에 예뻐서 샘플 하려고 하는데 안 된다는 걸 볼 수 있게.
//   이유는 많아 — 첫거래 샘플 불가, 샘플 관리가 안 돼서, 한 달에 100만원 이상 거래하는 업체만, 메인 거래처만, 꾸준히 거래해야 등등."
// 거절은 거래처의 방침이라 상품이 아니라 **거래처에 붙는다** — settings 'sample_refusals'
//   {items:[{id, itemIds[], vendorId, vendor, scope, reasons[], note, on, item}]}. 상품을 지워도 기록은 남는다.
// scope: "vendor"(거래처가 샘플 자체를 안 해 줌) | "item"(그 상품만 — 벨로아만 안 된대요, 품절). 세원 10/1: "10개 요청해도 한 개만 안 된다고 하면
//   계속 뜰 것 같다, 한 개만 선택 같은 게 필요" → **거래처 경고에는 "vendor" 만** 띄운다. scope 없는 예전 기록은 거래처 전체로 본다.
// 보여 주는 곳: 담기 창(담자마자) · 요청 탭 거래처 묶음 · 카톡 글 창 · 상품 창.

export const REFUSE_REASONS = ["첫거래 샘플 불가", "샘플 관리가 안 돼서", "월 거래액 조건", "메인 거래처만", "꾸준히 거래해야"];
export const refusalText = (r) => [...(r?.reasons || []), r?.note].filter(Boolean).join(" · ") || "이유 안 적음";

/** 그 거래처가 샘플 자체를 거절한 기록 — vendorId 로, 없으면 이름으로. 최근 것 먼저 ('이 상품만' 은 빼고) */
export function refusalsOf(list, vendorId, vendor) {
  const nm = squash(vendor);
  return (list || []).filter((r) => r.scope !== "item" && ((vendorId && r.vendorId === vendorId) || (nm && squash(r.vendor) === nm))).sort((a, b) => String(b.on || "").localeCompare(String(a.on || "")));
}

// ---------------------------------------------------------------- 거래처에 보내는 샘플 요청 글
//
// 세원 10/1: "거래처한테 카톡을 보내는 게 좀 힘든데 자동화할 수 있을까?" — 카카오는 개인 카톡을 밖에서 보내는 길을 안 열어 뒀고
// 매크로는 계정이 제한될 수 있어 안 한다. 대신 **거래처마다 요청 글을 만들어 복사**해 준다(카톡에서 방 열고 붙여넣기만).
// 글은 두 가지 — 처음 거래하는 곳(소개 + 연락처) / 거래해 본 곳(짧게). [상품명] 자리에 그 거래처에 담아 둔 상품 이름이 들어간다.
// 실제 문구(세원 이름·연락처가 든 것)는 코드에 두지 않고 settings 'shoot_msg' {first, again} 에 둔다 — 화면에서 고친다.

export const MSG_SLOT = "[상품명]";
export const DEFAULT_MSGS = {
  first: `안녕하세요 사장님
여성의류 쇼핑몰 ‘포클로’입니다 :)

요번에 [상품명] 상품이
저희 촬영 컨셉과 잘 맞아서 샘플 요청 드리고자 합니다.

촬영 후에는 말씀해주신 기간 내에
깔끔하게 포장해서 반납드리도록 하겠습니다..!

잘 부탁드립니다 :)`,
  again: `사장님 안녕하세요!!

[상품명] 상품이
저희 요번주 촬영 컨셉과 잘 맞아서 샘플 요청 드리고자 합니다.
예쁘게 촬영 후 깔끔하게 포장해서 올려드리겠습니다!
감사합니다.`,
};

/**
 * 카톡 친구 이름 — '건물_상호명' (세원 10/1: "래래 라는 거래처면 디오트_래래 RAERAE")
 * 건물은 위치의 첫 낱말(디오트 지하1층 F15 → 디오트). 첫 낱말이 층·호수면 건물 없이 상호명만.
 */
export function friendName(vendor, place) {
  const first = String(place || "").trim().split(/\s+/)[0] || "";
  const building = /\d|층|호$/.test(first) ? "" : first;
  return [building, String(vendor || "").trim()].filter(Boolean).join("_");
}

/** 틀의 [상품명] 자리에 상품 이름들을 넣는다 — 세원 10/1: "[345,348] 이런 식으로 [] 괄호" */
/**
 * 카톡 요청 글에 넣을 상품 이름 (10/14 세원: "사이즈 있는 제품들은 [상품명 - S] 로. 보통 S 로 다 요청하거든")
 * 사이즈에 S 가 있으면 '이름 - S', FREE·사이즈 없음·S 가 없는 것(230~250 등)은 이름만.
 */
export const hasSizeS = (sizes) => String(sizes || "").split(/[,/·\s~-]+/).some((t) => t.trim().toUpperCase() === "S");
export const askName = (x) => {
  const n = x.name || x.fullName || "";
  return n && hasSizeS(x.sizes) ? `${n} - S` : n;
};
export const requestText = (tpl, names) => String(tpl || "").split(MSG_SLOT).join(`[${names.join(",")}]`);

/**
 * 이미 아는 거래처 — 신마 담기 단추가 매장 정보(전화·카톡)를 찾으러 들어가지 않아도 되는 곳 (10/14 세원:
 * "전번 찾는 게 오래 걸려서 이미 거래처이거나 카톡을 보낸 적이 있는 곳이면 그냥 넘겨 줄 수 있니?")
 * 10/22 세원: "원래 상품 정보 뒤져 보고 없으면 거래처명 눌러서 찾아왔잖아? 이제 안 해 줘?" → 두 가지가 틀렸다:
 *   ① 거래처 목록에 있기만 하면 건너뛰어서, **연락처가 비어 있는 거래처(26곳)** 는 영영 못 찾았다 → 이제 **전화·카톡이 실제로 적힌 곳만** 아는 곳.
 *   ② 이름 조각 하나만 같아도 같은 곳으로 봐서 '아크 ARC' 가 '아크제이 arc ; j' 의 'arc' 에 걸렸다 → 이름을 **통째로**(한글만 'k:아크' · 영문·숫자만 'e:arc') 비교.
 * public/clip.js 의 __pocloKeys 와 같은 규칙이어야 한다.
 */
export const nameKeys = (s) => {
  const low = String(s || "").toLowerCase();
  const ko = (low.match(/[가-힣]+/g) || []).join("");
  const en = (low.match(/[a-z0-9]+/g) || []).join("");
  return [ko.length >= 2 && `k:${ko}`, en.length >= 2 && !/^\d+$/.test(en) && `e:${en}`].filter(Boolean);
};
const hasContact = (c) => !!(c && (c.mobile || c.tel || c.kakao));
export function knownKeys(vendors = [], items = []) {
  const names = [
    ...vendors.filter((v) => String(v.phone || "").trim() || hasContact(contactOf(v.memo || ""))).map((v) => v.name),
    ...items.filter((x) => hasContact(x.contact)).map((x) => x.vendor),
  ];
  return [...new Set(names.flatMap(nameKeys))];
}

// ---------------------------------------------------------------- 신상마켓에서 담기
//
// 신상마켓은 자동 접속을 보안 확인(Cloudflare)으로 막는다(10/1 확인) — 뚫지 않는다.
// 대신 세원이 **자기 브라우저로 보고 있는 상품 화면**에서 즐겨찾기 단추를 누르면, 그 화면의 글·사진을 읽어
// ERP 작은 창(#clip=…)으로 넘긴다. 읽는 코드는 public/clip.js 하나 — 단추는 그걸 불러오고, 막히면 안에 넣어 둔 같은 코드를 돌린다.

/**
 * 즐겨찾기 막대에 끌어다 놓는 단추의 주소. core = clip.js 의 글(막혔을 때 쓸 것)
 * 11/5 세원: "상품 누르고 포클로에 담기 누르면 계속 로그인해야돼" — 예전 단추는 window.open('about:blank', 'poclo-clip') 이라
 * 열어 둔 담기 창을 누를 때마다 빈 화면으로 날리고 ERP 를 처음부터 다시 띄웠다(느리고, 로그인 이어 붙이던 중이면 끊겨 풀린다).
 * 빈 주소('')로 열면 열린 창은 그대로 두고 돌려준다 — 담기 창은 주소 뒤(#clip=…)만 바뀌어 이어서 담는다. __pocloBV = 2 가 새 단추.
 */
export function bookmarklet(origin, core) {
  core = String(core || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("//"))
    .join("\n");
  const code =
    `(function(){var o='${origin}';window.__pocloO=o;window.__pocloBV=2;window.__pocloW=window.open('','poclo-clip','width=470,height=760');` +
    `var s=document.createElement('script');s.src=o+'/clip.js?t='+Date.now();s.onerror=function(){${core}};document.documentElement.appendChild(s);})();`;
  return "javascript:" + encodeURIComponent(code);
}

const KIND_RULES = [
  ["신발·잡화", /부츠|슈즈|로퍼|샌들|슬리퍼|쪼리|스니커|구두|벨트|가방|숄더백|크로스백|백$|모자|캡$|비니|햇$|스카프|머플러|목걸이|팔찌|귀걸이|양말/],
  ["아우터", /자켓|재킷|점퍼|코트|야상|패딩|집업|바람막이|블루종|트렌치|무스탕|jk$/i],
  ["원피스·세트", /원피스|ops|세트|set$|투피스/i],
  ["하의", /팬츠|바지|슬랙스|데님|청바지|스커트|치마|레깅스|쇼츠|반바지|pt$|sk$|와이드|조거|카고/i],
];

const CAT_RULES = [
  ["신발·잡화", /신발|슈즈|가방|주얼리|잡화|액세서리|모자|양말/],
  ["원피스·세트", /원피스|세트|투피스/],
  ["아우터", /아우터|자켓|재킷|점퍼|코트|패딩/],
  ["하의", /스커트|팬츠|바지|데님|청바지|레깅스|하의/],
  ["상의", /티셔츠|니트|블라우스|셔츠|맨투맨|후드|나시|상의/],
];

const OUTER_RE = KIND_RULES.find(([k]) => k === "아우터")[1];
const TOP_FRONT = /티셔츠|긴팔|반팔|롱슬리브|니트|블라우스|셔츠|맨투맨|후드티|나시|아노락|반집엎/;

/** 상품명으로 옷 종류 짐작 (틀리면 담는 창에서 고친다) */
export function guessKind(title, cat = "") {
  // 신상마켓 갈래(여성 > 미디/롱스커트)가 같이 왔으면 그걸 먼저 믿는다 — 상품명만으로는 '뒷밴딩' 같은 말이라 모른다
  for (const [kind, re] of CAT_RULES) if (re.test(cat)) return kind;
  const t = title || "";
  const hit = (KIND_RULES.find(([, re]) => t.split(/\s+/).some((w) => re.test(w)) || re.test(t)) || [])[0];
  // 12/29 세원 "이건 상의인데 왜 아우터로": '코멧후리스아노락[경량 가디건 자켓 니트 겨울 신상]' — 거래처가 괄호 안에 붙인 검색 낱말의 '자켓' 만 보고 아우터로 갔다.
  // 괄호 앞 진짜 이름이 상의이고 거기엔 아우터 말이 없으면 상의로 (반집업·하프집업은 '집업'으로 안 본다)
  const front = t.split(/[[(]/)[0].replace(/(반|하프)\s?집업/g, "반집엎");
  if (hit === "아우터" && TOP_FRONT.test(front) && !front.split(/\s+/).some((w) => OUTER_RE.test(w))) return "상의";
  if (hit) return hit;
  return "상의";
}

const PRICE = /[₩￦]\s?([\d,]{3,})|([\d,]{4,})\s?원/;
const FLOOR = /(지하\s?\d+\s*층|\d+\s*층|B\d)/;
// 층이 없는 위치도 있다 (10/14 세원 화면: 라라 '테크노 외곽 특1') — 동대문 상가 이름·외곽·특N 으로도 위치 줄로 본다
const BUILDING = /(디오트|테크노|청평화|남평화|신평화|동평화|제일평화|광희|누죤|유어스|벨포스트|apM|APM|에이피엠|퀸즈|스튜디오\s?W|데님타운|디자이너클럽|맥스타일|NPH)|외곽|(^|\s)특\s?\d/;
// 상품 칸의 작은 제목들 — 여기서 앞 칸이 끝난다
const SECTION = /^(상세정보|세탁 및 상품 주의사항|제품 설명|재고문의|연관 추천 상품)$|^상품 문의\s*(\(\d+\))?$|^총 금액/;
// 10/4: '랭킹' 이 든 줄을 통째로 버렸더니 상품명 '[에이블리랭킹제품] 코아 하이넥 코트…' 까지 버려져 담기가 막혔다 → 짧은 배지('랭킹 3위')만
const NOISE = /^.{0,6}랭킹.{0,6}$|^\d+위$|^[\d,]+$|^NEW$|^BEST$|^디테일컷|^인기상품|^유사한 상품|^[^0-9A-Za-z가-힣]+$/;

/** 주소에 든 상품번호 (상품을 누르면 주소 뒤에 modalGid=… 가 붙는다) */
const urlGoods = (u) => (String(u || "").match(/(?:modalGid|gid|goodsId)=(\d{6,11})/i) || String(u || "").match(/\/goods\/(\d{6,11})/) || [])[1] || "";

// 신마 사진 주소 줄여 담기 (11/26 세원: "요청함을 눌러도 돌아와" — 'canceling statement due to statement timeout').
// shoot_items 가 상품 833개 · 2.5MB 한 덩어리라 단추 하나에도 통째로 다시 써서 서버 시간 제한에 걸렸다. 그중 0.87MB 가 신마 사진 주소였다
// (주소마다 앞 68자·뒤 13자가 같음). 그래서 저장은 '~' + 가운데만, 읽을 때 다시 붙인다. 예전처럼 전체 주소로 들어 있어도 그대로 쓴다.
// ⚠ x.photos 를 화면에 쓸 땐 꼭 photosOf(x) 로. (제품 설명 desc 는 따로 shoot_desc 키 — lib/shootDesc.js)
const SINMA_IMG = "https://v4.img.sinsang.market/?f=https://image-cache.sinsang.market/";
const SINMA_SIZE = "&w=900&h=1200";
export const packPhoto = (u) => (typeof u === "string" && u.startsWith(SINMA_IMG) && u.endsWith(SINMA_SIZE) ? "~" + u.slice(SINMA_IMG.length, -SINMA_SIZE.length) : u);
export const photoUrl = (s) => (typeof s === "string" && s[0] === "~" ? SINMA_IMG + s.slice(1) + SINMA_SIZE : s);
export const photosOf = (x) => (x?.photos || []).map(photoUrl);

// 실측 (10/6 세원: "디테일컷을 누르면 사이즈표가 나와. 사이즈표나 사이즈 잰 거 칸 하나") —
// 거래처가 제품 설명에 '총장50 / 가슴품64 / 어깨너비68' 처럼 적어 두는 일이 많다 → 그 줄만 뽑는다.
// 부위 이름 — '품'은 '품목·상품·품번' 이 아닌 홀로 쓰인 것만, '기장'은 '팔기장·소매기장·총기장' 포함
const PART =
  "총\\s*기?장|(?<![가-힣])기장|팔\\s*(?:기장|길이|통)|소매\\s*(?:기장|길이|통|단면)?|가슴(?:\\s*단면|\\s*품)?|(?<![가-힣])품(?![가-힣])|어깨(?:\\s*너비)?|암홀|허리(?:\\s*단면)?|엉덩이|힙|허벅지|밑\\s*[위단]|목\\s*둘레|(?<![가-힣])폭|밑면\\s*폭";
const MEASURE = new RegExp(`(${PART})[^\\d\\n]{0,8}\\d`);
const MEASURE_NOT = /\d{2,4}-\d{3,4}-\d{4}|원\b|[₩￦]|층|호\b|택배|카톡|카카오|KAKAO|매장|교환|반품|불량|장\s*이상|장씩|리오더|주문|편차|사진|소요|니다[.!]?$/i;
/** 제품 설명 → 실측 글 (줄마다 '부위 숫자', 없으면 "") */
export function measuresOf(desc) {
  const out = [];
  for (const raw of String(desc || "").split("\n")) {
    const l = raw.replace(/^[\s*·•\-ㆍ]+/, "").replace(/\s+/g, " ").trim();
    // 부위 이름 바로 뒤(8자 안)에 숫자 — '가슴 50' · '총장50cm' · 'S 총장 60 / 가슴 48' · '어깨/46'
    if (!l || l.length > 90 || !MEASURE.test(l) || MEASURE_NOT.test(l)) continue;
    if (!out.includes(l)) out.push(l);
  }
  return out.slice(0, 24).join("\n");
}

/**
 * 담기 단추가 넘긴 것 {u, ti, t, im, ph, v, g, a, ds, hd, hdc, ok} → 상품 칸.
 * 신상마켓 상품 창의 글 순서 (세원 10/1 화면): 거래처명 / 위치(디오트 1층 C09) / 상품명 / 상품번호 / ₩가격 /
 *   상세정보(제조국·색상·사이즈·혼용률·낱장여부·상품등록정보) / (세탁 및 상품 주의사항) / 제품 설명 / 상품 문의 / 재고문의…
 * **상품번호 줄을 기준으로** 위아래를 읽는다 — 주변 글(뒤에 깔린 목록·필터)이 같이 와도 엉뚱한 걸 안 집는다.
 * 번호를 모르면 '상세정보' 줄을 기준으로 한다.
 */
export function parseClip(d) {
  const lines = String(d.t || "")
    .split("\n")
    .map((s) => s.replace(/\u00a0/g, " ").trim())
    .filter(Boolean);
  const known = String(d.g || urlGoods(d.u) || "");
  const gi = known ? lines.indexOf(known) : -1;
  const di = lines.findIndex((l, i) => i > gi && l === "상세정보");
  const ref = gi >= 0 ? gi : di;
  // 위치 — 기준 줄 위에서 가장 가까운 '○층' 줄(기준이 없으면 맨 처음 것). 그 윗줄이 거래처
  const isPlace = (l) => (FLOOR.test(l) || BUILDING.test(l)) && l.length <= 30 && !PRICE.test(l);
  let li = ref >= 0 ? -1 : lines.findIndex(isPlace);
  for (let i = ref - 1; i >= 0 && li < 0; i--) if (isPlace(lines[i])) li = i;
  const place = li >= 0 ? lines[li] : "";
  // 가격 — 상품번호(없으면 위치) 아래에서 처음 나오는 ₩ 줄. '₩' 와 숫자가 줄이 갈려 있어도 읽는다
  let pi = -1;
  let price = 0;
  for (let i = Math.max(gi, li, 0); i < lines.length; i++) {
    if (i === di) break;
    const m = lines[i].match(PRICE);
    const split = /^[₩￦]$/.test(lines[i]) && /^[\d,]{3,}$/.test(lines[i + 1] || "");
    if (m || split) {
      pi = i;
      price = Number((m ? m[1] || m[2] : lines[i + 1]).replace(/[^\d]/g, ""));
      break;
    }
  }
  // 상품명 — 위치와 상품번호(없으면 가격) 사이의 마지막 글
  const end = gi >= 0 ? gi : pi >= 0 ? pi : di >= 0 ? di : Math.min(lines.length, Math.max(li, 0) + 8);
  const head = lines.slice(li >= 0 ? li + 1 : Math.max(0, end - 4), end);
  const title = head.filter((l) => !NOISE.test(l)).pop() || "";
  const goodsId = (gi >= 0 ? known : "") || head.filter((l) => /^\d{7,11}$/.test(l)).pop() || known;
  let si = li - 1;
  while (si > 0 && NOISE.test(lines[si])) si--;
  const store = si >= 0 ? lines[si] : "";
  // 상세정보 — '색상\t크림, …' 한 줄이거나 '색상' 다음 줄. 상세정보 칸 안에서만 찾는다(옆 필터·제품 설명의 '색상' 과 헷갈리지 않게)
  const after = (i) => {
    const n = lines.findIndex((l, k) => k > i && SECTION.test(l));
    return n < 0 ? lines.length : n;
  };
  const detail = di >= 0 ? lines.slice(di, after(di)) : lines;
  const field = (label) => {
    const i = detail.findIndex((l) => l === label || l.startsWith(label + "\t") || l.startsWith(label + " "));
    if (i < 0) return "";
    const rest = detail[i].slice(label.length).trim();
    return rest || detail[i + 1] || "";
  };
  // 제품 설명 — 단추가 따로 읽어 준 것(ds)이 있으면 그것, 없으면 글에서
  const pi2 = lines.findIndex((l, i) => i > Math.max(gi, di) && l === "제품 설명");
  const desc = (d.ds ? String(d.ds).split("\n") : pi2 >= 0 ? lines.slice(pi2 + 1, after(pi2)) : [])
    .filter((l) => /[0-9A-Za-z가-힣]/.test(l)) // 접고 펴는 +, — 표시 같은 줄은 뺀다
    .join("\n")
    .trim();
  // 갈래(여성 > 미디/롱스커트) — 상품 창 맨 위의 짧은 글 몇 줄 (사진 칸·거래처 이름이 나오기 전까지)
  const cat = [];
  for (const l of String(d.hd || "").split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (cat.length >= 3 || l === store || l.length > 20 || /^유사한 상품|^\d+\s*\/\s*\d+$|^대표$/.test(l)) break;
    cat.push(l);
  }
  const name = cleanName(title);
  return {
    // 위치가 없어도 상품번호 줄을 찾았으면 그 상품이 맞다
    ok: !!(title && (place || gi >= 0)),
    name,
    fullName: title,
    vendor: vendorName(store),
    place,
    price,
    goodsId,
    url: d.u || "",
    colors: field("색상"),
    sizes: field("사이즈"),
    fabric: field("혼용률"),
    origin: field("제조국"),
    kind: guessKind(`${name} ${title}`, cat.join(" ")),
    contact: withStoreContact(contactOf(desc), d.sc),
    storeProbe: d.sc || null,
    desc: desc.slice(0, 800),
    sizeText: measuresOf(desc),
    // 신마 상품 사진에 '디테일컷' 단추가 있나 (10/8) — 사이즈표가 디테일컷에 있을 때가 많다. 예전 단추는 안 보내서 undefined
    hasDetailCut: typeof d.hdc === "boolean" ? d.hdc : undefined,
    // 옷감정보 (10/8) — 신마 '세탁 및 상품 주의사항' 에서 고른 것 → 계절감·신축성·두께감·촉감
    wear: Object.fromEntries(WEAR.map(([k]) => [k, normWear(k, d.ok?.w?.[k])]).filter(([, v]) => v.length)),
    fabricProbe: d.ok?.probe || null,
    photoUrl: (d.im || [])[0] || "",
    photoData: d.ph || "",
    // 신마 상품 사진 전부 (10/14) — 상품 창에서 옆으로 넘겨 본다. 신마 주소 그대로(우리 보관함엔 대표 사진 하나만)
    photos: (d.ga || []).filter((u) => /^https?:\/\//.test(u)).slice(0, 30),
    galleryProbe: d.gp || null,
  };
}

/** 주소 뒤 #clip=… 읽기 */
export function readClipHash(hash) {
  const m = String(hash || "").match(/^#clip=(.+)$/);
  if (!m) return null;
  try {
    return JSON.parse(decodeURIComponent(m[1]));
  } catch {
    return null;
  }
}
