/**
 * CS 관리 › 반품·교환 (2026-11-24, 포클로_방향성 창 전달 — 세원 "반품, 교환 자동화는 좋다잉 진행해줘", 1단계)
 *
 * 자료
 *  - settings returns_live  {at, rows}  사무실 PC poclo-cafe24/returns_track.py 가 10분마다 — 최근 60일 주문의 반품(R)·교환(E)·취소(C) 줄(클레임 코드끼리 묶음)
 *  - settings returns_stats {at, since, months, products, reasons}  같은 파일이 하루 한 번(06시 뒤) — 8/1부터 월별·상품별·사유
 *  - settings returns_marks {marks: {[줄 id]: {np:{on}, arrived:{on}, memo, cls}}}  ERP 에서 누른 것(넥스트팩 회수 접수·입고 확인·메모·사유 고침) — PC 가 안 덮는다
 *  - settings stock  넥스트팩 현재고(교환 재고 보기)
 *
 *  - settings np_returns  {at, rows}  사무실 PC poclo-cafe24/np_returns.py 가 10분마다(12/4~, 9~22시) — 넥스트팩 '반품 내역': 이름·반품/교환·상품·옵션·주문번호(자사몰 카페24 · 네이버 16자리)·날짜·상태(양품 완료·검수 전·불량·이동 중·수거완료…)
 *  - settings np_pickup   {mode, items}  ERP '넥스트팩 수거 접수' 버튼 → 사무실 PC 가 넥스트팩에 접수(mode live 일 때만 신청 단추, 아니면 미리보기) — 11/24 세원 "버튼만 누르면 넥스트팩 접수"
 *  - settings orders_track  결제수단(카페24 60일 주문 — returns_live 에 pm 이 없던 때 대신)
 * 단계: 요청(넥스트팩 회수 접수 전) → [세원이 넥스트팩에 회수 접수] → 회수 중 → 입고·검수 → 환불·교환 완료.
 *   넥스트팩 최근 신청과 이름·상품으로 맞춰 단계를 저절로 옮긴다(방문 예정 = 회수 중 · 수거 완료 = 입고·검수 · 다시 신청 필요 = 빨강).
 * 11/24 세원: 배송비 기준 7만 원 하나 · 반품 주소 남양주 · 카드 등은 환불금에서 배송비 차감 · 계좌이체(무통장) 손님만 문자 · 네이버페이는 네이버에서 차감.
 *   단계마다 머문 평일이 STALE 을 넘으면 빨강(오래 멈춤).
 * 판단 초안: 사유(변심·불량·오배송, PC 가 카페24 사유 코드+글로 나눔 — ERP 에서 고칠 수 있음) · 배송비(쇼핑몰 공지 규칙) · 받은 지 7일 안 · 교환 재고 · 손님 안내 글(틀, AI 안 씀).
 * ⛔ 자동으로 안 하는 것: 환불 · 손님에게 보내기 · 넥스트팩 입력 · 카페24·네이버 반품 승인(2~4단계, 세원 확인 뒤).
 */
import { codeOf, orderAdminUrl } from "./cs";

const NL = String.fromCharCode(10);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** ISO → 이 기기 날짜 'YYYY-MM-DD' */
export const dayOf = (iso) => {
  const s = String(iso || "");
  if (!s) return "";
  if (s.length === 10) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : ymd(d);
};
export const md = (iso) => {
  const s = dayOf(iso);
  return s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : "";
};
export const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);
/** a 다음 날부터 b 까지 평일 수 */
export function weekdaysBetween(a, b) {
  if (!a || !b || b <= a) return 0;
  const d = new Date(`${a}T00:00:00`);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    d.setDate(d.getDate() + 1);
    if (ymd(d) > b) break;
    if (d.getDay() !== 0 && d.getDay() !== 6) n++;
  }
  return n;
}
const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const won = (n) => `${Math.round(Number(n) || 0).toLocaleString("ko-KR")}원`;

export const KIND = { R: "반품", E: "교환", C: "취소" };
export const KIND_TONE = { R: "bg-rose-50 text-rose-800 ring-rose-200", E: "bg-violet-50 text-violet-800 ring-violet-200", C: "bg-stone-100 text-stone-700 ring-stone-200" };
export const CLS = { change: "변심", defect: "불량", wrong: "오배송" };
export const placeOf = (place) => (/네이버\s*페이/.test(place || "") ? "네이버페이" : /톡\s*체크아웃/.test(place || "") ? "톡체크아웃" : "카페24");

/** 단계 — 순서가 화면 순서 */
export const STAGES = [
  ["req", "요청 · 회수 접수 필요"],
  ["pickup", "회수 중"],
  ["check", "입고·검수"],
  ["refund", "환불하러 감"], // 12/4 세원 "양품 완료된 주문건은 버튼 하나만 누르면 환불칸으로" — [환불하러 가기] 누른 카페24 반품(R40 이 되면 완료)
  ["done", "환불·교환 완료"],
];
export const STAGE_LABEL = Object.fromEntries(STAGES);
/** 이만큼 평일이 지나면 '오래 멈춤'(빨강) — 방향성 계획(11/24): 요청 1일 · 회수 중 5일 · 입고·검수 2일(환불은 3영업일 안 — 쇼핑몰 규정)
 *  12/14 세원 "넥스트팩 반품 입고 → 양품화까지 보통 3일, 요즘 물류가 많아 더 걸림" → 입고·검수 4일(3일 + 하루 여유) */
export const STALE = { req: 1, pickup: 5, check: 4, refund: 1 };
/** 완료는 이만큼 지난 것까지만 목록에 */
export const DONE_KEEP = 30;

const NAVER_LABEL = {
  RETURN_REQUEST: "네이버 반품 요청",
  EXCHANGE_REQUEST: "네이버 교환 요청",
  COLLECTING: "네이버 수거 중",
  COLLECT_DONE: "네이버 수거 완료",
  RETURN_DONE: "네이버 반품 완료",
  EXCHANGE_DONE: "네이버 교환 완료",
  RETURN_REJECT: "네이버 반품 거부",
  EXCHANGE_REJECT: "네이버 교환 거부",
};
export const naverLabel = (s) => NAVER_LABEL[s] || s || "";

/** 줄 하나의 지금 단계와 그 단계 시작 날 — np = 넥스트팩 최근 신청에서 맞춘 줄, job = ERP 버튼으로 맡긴 접수 */
export function stageOf(r, mark = {}, np = null, job = null) {
  const s = r.s || "";
  if (r.kind === "C") {
    if (/^C4/.test(s) || r.done) return { stage: "done", since: dayOf(r.done || r.req), how: r.st || "취소 완료" };
    return { stage: "req", since: dayOf(r.req || r.at), how: r.st || "취소 요청" };
  }
  const refunded = r.kind === "R" && (s === "R40" || !!r.ref);
  const exchanged = r.kind === "E" && (/^E4/.test(s) || s === "E50");
  if (refunded || exchanged) return { stage: "done", since: dayOf(r.ref || r.exd || r.col), how: s === "E50" ? "교환 철회" : r.st };
  if (r.kind === "R" && mark.refund) return { stage: "refund", since: dayOf(mark.refund.on), how: "카페24에서 반품 처리 → 결제 취소(환불) — 끝나면(반품완료) 저절로 완료" };
  const collected = !!r.col || !!mark.arrived || /^(R13|R20|R31|R34|R36|R41|R42|R43|E13|E31|E32|E33|E34|E35|E36)$/.test(s) || r.nps === "COLLECT_DONE" || np?.state === "done";
  if (collected)
    return {
      stage: "check",
      since: dayOf(r.col || mark.arrived?.on || (np?.state === "done" ? np.since : "") || r.acc || r.req),
      how: np?.state === "done" ? npHow(np) : /^R4[123]$/.test(s) ? `${r.st} — 환불 남음` : "회수됨 · 검수·환불 기다림",
    };
  if (np && np.state !== "redo" && np.state !== "cancel")
    return { stage: "pickup", since: dayOf(np.since || job?.doneAt || r.req), how: np.visit ? `넥스트팩 ${md(np.visit)} 방문 예정` : `넥스트팩 접수됨 · ${np.note || "진행 중"}` };
  if (job?.status === "done") return { stage: "pickup", since: dayOf(job.doneAt || job.at), how: job.already ? `넥스트팩에 이미 들어가 있었어요${job.np ? ` — ${npBookedText(job.np)}` : ""}` : "넥스트팩 수거 접수함(ERP 버튼)" };
  if (mark.np || r.nps === "COLLECTING") return { stage: "pickup", since: dayOf(mark.np?.on || r.acc || r.req), how: mark.np ? "넥스트팩 회수 접수함" : "네이버 수거 중" };
  // 11/28 세원 "네이버페이는 자동 수거야" — 네이버페이 주문(주문 경로 '네이버 페이')은 넥스트팩 수거 접수를 안 한다(선불금은 토스·카카오도 섞여 있어 경로로 판단)
  if (placeOf(r.place) === "네이버페이" && (r.kind === "R" || r.kind === "E"))
    return { stage: "pickup", since: dayOf(r.req || r.acc || r.at), how: "네이버페이 자동 수거 — 넥스트팩 접수 안 함" };
  if (np?.state === "redo") return { stage: "req", since: dayOf(r.req || r.acc || r.at), how: `넥스트팩 다시 신청 필요 — ${np.note || ""}` };
  // 12/4 넥스트팩 반품 내역에 이 주문(또는 이름+종류)이 있으면 '회수 접수 필요'에 두지 않는다(취소된 접수라도 — 넥스트팩에서 확인)
  if (np) return { stage: "pickup", since: dayOf(np.since || r.req), how: `넥스트팩 기록 있음(${np.stat || np.note || "취소"}) — 넥스트팩에서 확인` };
  return { stage: "req", since: dayOf(r.req || r.acc || r.at), how: /^(R00|E00)$/.test(s) ? "카페24·네이버 접수 전" : r.st || "" };
}

/** 받은 지 7일 안에 신청했나 — 배송완료일이 없으면 출고 다음다음 날로 셈 */
export function within7(r) {
  const req = dayOf(r.req);
  let dl = dayOf(r.dl);
  let guess = false;
  // 네이버페이 주문은 카페24 배송완료일이 수거 날로 덮일 때가 있다 — 요청보다 늦으면 믿지 않는다
  if (dl && req && dl > req) dl = "";
  if (!dl && r.sh) {
    dl = addDays(dayOf(r.sh), 2);
    guess = true;
  }
  if (!dl || !req) return { ok: null, days: null, text: "수령일 모름 — 확인 필요" };
  const days = Math.max(0, daysBetween(dl, req));
  return { ok: days <= 7, days, guess, text: `${guess ? "받은 날 모름(출고 이틀 뒤로 셈) · " : `${md(dl)} 받음 · `}${md(req)} 신청 = ${days}일째${days <= 7 ? " · 7일 안" : " · 7일 지남"}` };
}

const claimAmount = (r) => (r.items || []).reduce((s, it) => s + (Number(it.p) || 0) * (Number(it.q) || 1), 0);

/**
 * 배송비 누가·얼마 — 쇼핑몰 공지 '교환 및 반품 안내사항'. 11/24 세원 "6만원 없애고 7만원만" (공지 NOTICE 11·12·13 도 7만으로 고침 — 방향성 창)
 *  변심 전체 반품: 7만↑ 왕복 7,000 · 7만↓ 반품 4,000 / 변심 부분 반품: 7,000 / 변심 교환: 왕복 7,000 / 불량·오배송: 포클로 부담 / 도서·산간 +5,000(편도)
 */
export const FREE_SHIP = 70000;
export const RETURN_ADDR = "경기도 남양주시 진건읍 배양리 513-1, 2층";
/** 주문 때 낸 배송비 — 카페24 배송비 칸은 '반품 처리'를 하면 반품 배송비가 더해져서(3,000 → 7,000) 그만큼 뺀다 (12/25) */
export const firstShip = (r) => Math.max(0, (Number(r.fee) || 0) - (Number(r.retFee) || 0));
/**
 * 카페24 '반품 처리'에서 환불액에서 뺄 돈 — 12/25 세원 "환불하러 가기 누를때마다 이 사람이 70000원 이상 샀는지 주문번호를 눌러보면서 확인하고 있거든? 이거 그냥 얼마 빼면 되는지 바로 보이게"
 *  주문 때 배송비를 냈으면 4,000 · 무료배송이었으면 7,000 · 불량·오배송 0. deduct 가 null 이면 사람이 볼 것(check).
 */
export function deductOf(r, cls, remote = r.remote) {
  const c = cls || r.cls || "change";
  if (c !== "change") return { deduct: 0, why: `${CLS[c] || c} — 배송비는 포클로가 내요`, check: "" };
  const ship = firstShip(r);
  const keep = Number(r.keep) || 0;
  const total = Number(r.total) || 0;
  if (remote) return { deduct: null, why: "", check: "도서·산간 주문이라 배송비가 달라요" };
  if (ship > 0) return { deduct: 4000, why: `주문 때 배송비 ${won(ship)}을 냈어요 (${won(total)} 구매)`, check: "" };
  if (keep >= FREE_SHIP) return { deduct: null, why: "", check: `무료배송 주문인데 남는 상품이 ${won(keep)} — 무료배송이 그대로라 4,000원일 수도 있어요` };
  return { deduct: 7000, why: `무료배송으로 받았어요 (${won(total)} 구매${keep > 0 ? ` · 반품 뒤 ${won(keep)} 남음` : ""})`, check: "" };
}
export function feeOf(r, cls) {
  const c = cls || r.cls || "change";
  const notes = [];
  if (r.retFee > 0) notes.push(`카페24에 적힌 반품 배송비 ${won(r.retFee)}`);
  if (r.kind === "C") return { who: "없음", amount: 0, why: r.sh ? "출고 뒤 취소 — 배송비 확인" : "출고 전 취소 — 배송비 없음", notes };
  if (c === "defect" || c === "wrong") return { who: "포클로", amount: 0, why: `${CLS[c]} — 포클로가 왕복 부담${r.kind === "E" ? "(같은 상품·같은 사이즈로 교환할 때)" : ""}`, notes };
  let amount;
  let why;
  if (r.kind === "E") {
    amount = 7000;
    why = "변심 교환 — 왕복 7,000원";
  } else {
    const claim = claimAmount(r);
    const keep = Number(r.keep) || 0;
    const total = Number(r.total) || claim + keep;
    if (keep <= 0) {
      if (total >= FREE_SHIP) {
        amount = 7000;
        why = `7만 원 이상(${won(total)}) 산 뒤 전체 반품 — 왕복 7,000원`;
      } else {
        amount = 4000;
        why = `7만 원 미만(${won(total)}) 전체 반품 — 반품 배송비 4,000원`;
      }
    } else if (firstShip(r) > 0) {
      // 12/25 처음 배송비를 낸 주문의 부분 반품은 4,000(처음 3,000 + 4,000 = 왕복 7,000) — 세원이 실제로 이렇게 뺀다
      amount = 4000;
      why = `부분 반품(${won(claim)}) · 주문 때 배송비 ${won(firstShip(r))}을 냈어요 — 반품 배송비 4,000원`;
    } else {
      amount = 7000;
      why = `부분 반품(${won(claim)}) · 남은 금액 ${won(keep)} — 7,000원`;
    }
  }
  if (r.remote) {
    amount += 5000;
    why += " + 도서·산간 5,000원";
  }
  return { who: "손님", amount, why, notes };
}

const SIZE_RE = /\b(XS|S|M|L|XL|2XL|3XL|FREE|프리|2[2-5]\d)\b/gi;
/** 교환 재고 — 같은 상품(이름 첫 낱말)의 넥스트팩·렉 재고를 옵션마다. 손님 글에 사이즈·색이 있으면 그 옵션을 짚는다 */
export function exchStock(r, stock) {
  const rows = stock?.nextpack?.rows || [];
  const rack = Array.isArray(stock?.rack) ? stock.rack : [];
  const text = String(r.reason || "");
  return (r.items || []).map((it) => {
    const code = codeOf(it.n);
    const hit = (n) => code.length >= 2 && String(n || "").includes(code);
    const map = new Map();
    // avail = 현재고 − 밀린 주문(hold). 음수면 재고보다 기다리는 주문이 많은 것
    for (const x of rows.filter((x) => hit(x.name))) map.set(x.option || "", { option: x.option || "", avail: Number(x.avail ?? x.qty ?? 0), qty: Number(x.qty) || 0, hold: Number(x.hold) || 0, rack: 0 });
    for (const x of rack.filter((x) => hit(x.name))) {
      const k = x.option || "";
      const cur = map.get(k) || { option: k, avail: 0, qty: 0, hold: 0, rack: 0 };
      cur.rack += Number(x.qty) || 0;
      map.set(k, cur);
    }
    const list = [...map.values()].sort((a, b) => a.option.localeCompare(b.option, "ko"));
    const sizes = [...new Set((text.match(SIZE_RE) || []).map((s) => s.toUpperCase()))];
    const want = list.filter((x) => {
      const o = x.option.toUpperCase();
      return (sizes.length && sizes.some((s) => o.split(/[\s,/-]+/).includes(s))) || (x.option && text.includes(x.option.replace(/[\s,/-]+$/, "")));
    });
    return { code, name: it.n, option: it.o, list, want: want.map((x) => x.option), sizes, at: stock?.nextpack?.at || "" };
  });
}

// ------------------------------------------------------------------ 넥스트팩 · 결제수단 (11/24)
const squash = (n) =>
  String(n || "")
    .replace(/^\s*(\[[^\]]*\]\s*)+/, "")
    .replace(/\s*\(외\s*\d+\)\s*$/, "")
    .replace(/(\s*\([^()]*(?:colou?r|순차|출고|리오더|예약|입고|배송|발송)[^()]*\)\s*)+$/i, "") // 12/22 '(3color) (12/9~10 순차 출고)' — np_returns.short_name 과 같은 규칙
    .replace(/[^\p{L}\p{N}]/gu, "");
/**
 * 넥스트팩 반품 내역 줄 중 이 반품과 같은 것 — 여러 개면 끝나지 않은 것 먼저, 그다음 최근 것.
 * 12/4 세원 "이미 양품화까지 끝난 사람들인데 회수 접수에 왜 있어?" — 11/28 새 '반품 내역' 화면 뒤로 PC 가 줄을 잘못 읽어
 *   (product '김화영반품' · order '') 이름 + 상품으로는 하나도 안 맞았다 → ① 주문번호가 있으면 주문번호(+반품/교환) ② 없으면 이름 + 종류,
 *   상품이 '이름반품' 꼴(또는 비었으면)이면 상품 비교는 건너뜀. 이름만으로 맞출 땐 반품 신청보다 한참 앞선 넥스트팩 줄(지난 반품)은 안 씀.
 */
const NP_STATE_ORDER = { visit: 0, other: 1, redo: 2, done: 3, cancel: 4 };
const pickNp = (hits) => [...hits].sort((a, b) => (NP_STATE_ORDER[a.state] ?? 9) - (NP_STATE_ORDER[b.state] ?? 9) || String(b.on || "").localeCompare(String(a.on || "")))[0];
const npNameOnly = (x) => !x.product || squash(x.product) === squash(`${x.name}반품`) || squash(x.product) === squash(`${x.name}교환`);
export function npMatch(r, npRows = []) {
  if (r.kind === "C") return null;
  const kind = r.kind === "E" ? "exchange" : "return";
  const same = npRows.filter((x) => x && x.kind === kind);
  // 넥스트팩은 자사몰 주문은 카페24 번호, 네이버페이 주문은 네이버 주문번호(16자리 — returns_live mno 또는 상품 줄 np)로 적는다
  const keys = new Set([r.order, r.mno, ...(r.items || []).map((it) => it.np)].filter(Boolean).map(String));
  const byOrder = same.filter((x) => x.order && keys.has(String(x.order)));
  if (byOrder.length) return pickNp(byOrder);
  const names = new Set((r.items || []).map((it) => squash(it.n)));
  const from = dayOf(r.req || r.at);
  const early = from ? addDays(from, -3) : "";
  // 주문번호가 적힌 넥스트팩 줄은 다른 주문이면 안 맞춘다(이름이 같아도)
  const hits = same.filter(
    (x) => x.name && x.name === r.name && !x.order && (npNameOnly(x) ? !x.on || !early || x.on >= early : names.has(squash(x.product))),
  );
  return hits.length ? pickNp(hits) : null;
}
/**
 * 이미 넥스트팩에 들어가 있는 접수(없으면 null) — 12/22 세원 "이미 반품 접수를 해두거나 한 주문건들이 간혹가다 있단말이야? …
 *   들어가있으면 들어가있다고 판단하고 버튼 걍 없애줘". 취소·다시 신청은 새로 넣어야 하니 아니다. PC 도 누른 뒤 한 번 더 본다(np_returns.find_booked).
 */
export function npBooked(r, npRows = []) {
  const np = npMatch(r, npRows);
  return np && np.state !== "redo" && np.state !== "cancel" ? np : null;
}
/** '12/20 신청 · 수거 대기' */
export const npBookedText = (np) => [np?.on && `${md(np.on)} 신청`, np?.stat || np?.note].filter(Boolean).join(" · ");
/** 넥스트팩 반품 내역 글 → 단계 문구 (12/4 방향성: 양품 완료 = 환불만 남음 · 불량 = 세원 확인) */
function npHow(np) {
  const st = String(np?.stat || np?.note || "");
  if (/불량/.test(st)) return "넥스트팩 검수 불량 · 세원 확인";
  if (/보류/.test(st)) return "넥스트팩 보류 · 세원 확인";
  if (/양품/.test(st) && !/검수 전/.test(st)) return "넥스트팩 양품 완료 · 환불만 남음";
  if (/양품/.test(st)) return `넥스트팩 ${st} · 남은 것 검수 기다림`;
  if (/반품완료|교환완료/.test(st)) return `넥스트팩 ${st} · 환불만 남음`;
  if (/검수 전/.test(st)) return "넥스트팩 수거됨(검수 전) · 검수·환불 기다림";
  if (/이동/.test(st)) return "넥스트팩 기사 가져감(이동 중) · 검수·환불 기다림";
  return "넥스트팩 수거 완료(반품지 도착) · 검수·환불 기다림";
}

/** 넥스트팩 반품 사유 라디오(11/24 화면) ← ERP 사유 */
export const NP_REASONS = ["변심·상품불만족", "사이즈·색상", "불량·오염·냄새", "오배송·출고문제", "기타"];
/**
 * 1+1 두 벌이 한 줄인 주문에서 한 색만 — 12/31 세원 "콤비 1+1 샀는데 거기서 한색상만 변경하고 싶다는거니까 하나만 고를 수 있게 만들어줘"
 * 카페24는 '아이보리 / 인디핑크'를 옵션 하나로 보고, 넥스트팩은 색마다 따로 한 장씩 본다. 실제로 나가는 옷은 넥스트팩에서 고른 것.
 */
const NO_PAIR = "선택안함";
const SIZE_LIKE = /^(?:(?:기본|롱|숏)?\s*(?:XXS|XS|S|M|L|XL|XXL|XXXL|[2-6]XL|F|FREE|프리|\d{1,3}호?)|기본|롱|숏|기모\s*[OX]?|기모\s*(?:있음|없음)|누빔|기본안감)$/i;
/** '아이보리, 핑크' → ['아이보리', '핑크'] · 한 장(선택안함)이나 사이즈 옵션('블랙, M')이면 [] */
export function pairColors(o) {
  const v = String(o || "").split(",").map((x) => x.trim()).filter(Boolean);
  return v.length === 2 && !v.some((x) => x === NO_PAIR || SIZE_LIKE.test(x)) ? v : [];
}
/** 교환 접수 칸 — 그 상품 옵션 목록(라벨 '색 / 색')으로 1+1 인지, 지금 두 벌인지. 1+1 이 아니면 null */
export function exPair(item, opts) {
  const rows = (opts || []).map((o) => ({ ...o, v: String(o.label || "").split(" / ") })).filter((o) => o.v.length === 2);
  if (!rows.some((r) => r.v[1] === NO_PAIR)) return null;
  const cur = rows.find((r) => r.code === item.variant)?.v;
  return cur ? { rows, cur, two: cur[1] !== NO_PAIR } : null;
}
/** 고른 색만 바꾼 뒤의 조합 옵션(못 찾으면 undefined) — parts[k] = {on, to}, to 가 비었거나 'same' 이면 그 색 그대로 */
export const exCombo = (pair, parts) => {
  const want = pair.cur.map((c, k) => (parts?.[k]?.on && parts[k].to && parts[k].to !== "same" ? parts[k].to : c));
  return pair.rows.find((r) => r.v[0] === want[0] && r.v[1] === want[1]);
};
/** k 번째 색 대신 고를 수 있는 색들 — 다른 한 벌은 지금 고른 대로 둔 조합이 카페24 옵션에 있는 것만(두 벌은 추가금이 같은 두 벌끼리만 바뀜) */
export const exColors = (pair, parts, k) =>
  pair.rows
    .filter((r) => r.v[1] !== NO_PAIR && r.v[k] !== pair.cur[k])
    .map((r) => r.v[k])
    .filter((c, i, a) => a.indexOf(c) === i)
    .map((c) => ({ c, row: exCombo(pair, [0, 1].map((j) => (j === k ? { on: true, to: c } : parts?.[j]))) }))
    .filter((x) => x.row);

/** 수거 신청 칸 — 상품 줄을 넥스트팩처럼 색마다 나눈다. 같은 색 두 장은 넥스트팩에서도 한 줄(2장)이라 안 나눔. ex = 교환 접수 때 고른 색(returns_marks[줄].ex) */
export function pickRows(x, ex) {
  return (x.items || []).map((it) => {
    const c = pairColors(it.o);
    if (c.length < 2) return { it, colors: [], on: [true] };
    if (c[0] === c[1]) return { it, colors: [], on: [true], same: true };
    if (x.kind !== "E") return { it, colors: c, on: [true, true] };
    const from = (ex || []).find((e) => pairColors(e.o).join() === c.join())?.from; // 접수 때 고른 색을 모르면 안 고른 채로 둔다 — 멀쩡한 한 벌까지 새로 나가지 않게
    return { it, colors: c, on: c.map((k) => !!from?.includes(k)) };
  });
}
/** 고른 것 → 넥스트팩 일감 상품. 색 하나만이면 o = 그 색, full = 주문 줄의 원래 옵션 글 */
export const pickItems = (rows, kind) =>
  rows.flatMap(({ it, colors, on }) => {
    const base = { n: it.n, o: it.o, q: it.q };
    if (!colors.length) return on[0] ? [base] : [];
    const sel = colors.filter((_, k) => on[k]);
    return kind !== "exchange" && sel.length === colors.length ? [base] : sel.map((c) => ({ ...base, o: c, full: it.o }));
  });

export const npReasonOf = (x) => (x.cls === "defect" ? "불량·오염·냄새" : x.cls === "wrong" ? "오배송·출고문제" : x.grp === "사이즈·핏" ? "사이즈·색상" : "변심·상품불만족");

const BANK = /cash|tcash|icash/; // 무통장입금 · 계좌이체 · 가상계좌
/**
 * 배송비를 어떻게 받나 — 11/24 세원 "카페24 같은 경우에는 우리가 환불할 때 70000원 이상이었으면 7000원 걍 환불금에서 빼고 보내거든? 문자를 보내는 경우에는 계좌이체 한 사람들인 경우야."
 *  카드 등 → 환불금에서 차감(문자 없음) · 계좌이체·무통장·가상계좌 → 문자 · 네이버페이 → 네이버가 차감 · 교환 → 빼 줄 환불금이 없어 따로 받기
 */
export function payWay(x, method = "") {
  if (!x.fee || x.fee.who !== "손님") return null;
  const pm = (x.pm || []).join(",");
  const name = x.pmName || method || "";
  const refund = (x.items || []).reduce((s, it) => s + (Number(it.pay) || 0), 0);
  const after = refund > 0 ? refund - x.fee.amount : 0;
  if (x.kind === "E") return { mode: "exch", label: "교환 배송비 따로 받기", text: `교환은 빼 줄 환불금이 없어요 — 왕복 ${won(x.fee.amount)} 받는 방법은 세원이 정해요${name ? ` (결제: ${name})` : ""}` };
  if (x.channel === "네이버페이")
    return {
      mode: "naver",
      label: "네이버페이에서 차감",
      // 12/25 정산내역 확인 — 7만 미만 전체 반품은 네이버가 처음 배송비 3,000원을 돌려주고 왕복 7,000원을 한 번에 뺀다
      text: x.fee.amount === 4000 && !(Number(x.keep) > 0) ? "네이버페이 화면엔 7,000원으로 나와요 — 처음 낸 배송비 3,000원을 같이 돌려줘서 손님이 더 내는 돈은 4,000원이에요" : `반품 배송비 ${won(x.fee.amount)}은 네이버페이가 환불금에서 빼요 — 문자 필요 없음`,
    };
  if (BANK.test(pm) || /무통장|계좌|가상계좌/.test(name))
    return {
      mode: "sms",
      label: "계좌 결제 — 문자 안내",
      text: `${name || "계좌이체"} 결제라 문자로 안내해요${x.refundAcct ? " · 손님이 환불 계좌를 적어 뒀어요" : ""}`,
      after,
    };
  if (!pm && !name) return { mode: "unknown", label: "결제수단 확인", text: "결제수단을 못 찾았어요 — 카페24 주문에서 확인" };
  return { mode: "deduct", label: `환불금에서 ${won(x.fee.amount)} 차감`, text: `${name} 결제 — 환불할 때 배송비를 빼고 환불해요(문자 필요 없음)${after > 0 ? ` · 환불 약 ${won(after)}` : ""}`, after };
}

/**
 * 카페24 자사몰 반품 ERP 버튼 (11/30 세원, 방향성 창 전달 · 사무실 PC poclo-cafe24/c24_return.py 머리말)
 *  ① 반품접수 — 카페24 '반품신청'(R00) 줄: 반품 처리 → 반품접수 → 구분(보통 고객변심 · 불량이면 상품불량) → 확인. 네이버페이·톡체크아웃 주문은 안 함.
 *     오배송·불량 사유는 미리 고르지 않는다(세원이 사진·상품 확인 뒤 고름).
 *  ② 반품 처리 — 넥스트팩 '양품' 뒤: 총 배송비 상세보기 → 환불액에서 차감 4,000(주문 때 배송비 냄) / 7,000(무료배송) → 확인.
 *     불량·오배송 · 넥스트팩 불량·보류 · 도서산간 · 무료배송인데 남는 상품이 7만↑(무료배송 그대로일 수 있음)은 버튼 대신 '확인 필요'.
 *     ⛔ 결제 취소(돈 돌려주기)는 안 한다 — 카페24 주문상세 카드취소 버튼은 세원이.
 *     ⭐ 12/6 바뀜: 반품처리중(R3x) 카드 결제 줄은 세원이 그 줄의 [환불 처리] → 확인 창에서 한 번 더 누르면 수거완료 → 환불(카드 승인 취소)까지(아래 refundOf · autoRefund, CLAUDE.md 143장).
 */
export const C24_CS = [
  ["A", "고객변심"],
  ["K", "상품불량"],
];
export function c24Of(x) {
  if (x.kind !== "R" || x.mno || x.channel !== "카페24") return null;
  const out = {};
  if (x.s === "R00") {
    const cs = x.cls === "change" ? "A" : "";
    const check = x.cls === "wrong" ? "손님이 오배송이라고 했어요 — 받은 상품 확인 뒤 구분을 골라요" : x.cls === "defect" ? "불량 사유 — 사진 확인 뒤 구분을 골라요" : x.flag || "";
    out.accept = { cs, check };
  }
  if (x.cc && /^R(1\d|2\d)$/.test(x.s || "")) {
    const g = x.np?.grade || "";
    let deduct = null;
    let why = "";
    let check = "";
    const d = x.deduct;
    if (x.cls !== "change") check = `${CLS[x.cls] || x.cls} 사유 — 차감 없이(포클로 부담) 세원이 카페24에서`;
    else if (g === "bad" || g === "hold") check = `넥스트팩 ${x.np?.stat || "불량·보류"} — 세원 확인 필요`;
    else if (x.remote) check = "도서·산간 주문 — 배송비가 달라서 세원 확인 필요";
    else if (d.deduct == null) check = `${d.check}(세원 확인)`;
    else {
      deduct = d.deduct;
      why = `${d.why} → ${won(d.deduct)}`;
    }
    out.process = { ready: g === "good" && npGood(x.np), stat: x.np?.stat || "", deduct, why, check }; // 12/4 '수거완료'(PC 는 good)는 양품 아님
  }
  return Object.keys(out).length ? out : null;
}
/** 넥스트팩 양품화가 끝났나 — 상태 글에 '양품'이 있고 불량·보류·검수 전이 섞이지 않음('수거완료'만으론 아님, 12/3 세원) */
export const npGood = (np) => !!np && /양품/.test(np.stat || "") && !/불량|보류|검수 전/.test(np.stat || "") && np.grade !== "bad" && np.grade !== "hold";
const C24_ADMIN = "https://ppoclo.cafe24.com/admin/php/s_new";
/**
 * [환불하러 가기] (12/4 세원 "입고,검수에서 넥스트팩 양품 완료된 주문건은 버튼 하나만 누르면 환불칸으로 이동되거나 환불되게", 방향성 안)
 * 돈이라 실제 환불은 카페24 화면에서 세원이 — 누르면 주문번호 복사 + 카페24 화면 새 탭 + 줄이 '환불하러 감' 칸으로(returns_marks refund).
 *  열 화면(12/4 어사이드 읽기만으로 확인): 반품 처리 전(R1x·R2x, 클레임 번호 있음) = order_back_list.php?mode=step2 '반품 처리'(환불 방식 · 총 배송비 차감 · 총 환불액 · [확인])
 *    → 그 뒤 = 주문상세(order_detail.php — '신용카드 전체취소 / 부분취소' 단추 = 실제 결제 취소). 카페24 상태가 R40(반품완료)이 되면 저절로 완료.
 *  금액 = 품목 결제금액 합 − 차감(c24Of: 주문 때 배송비 냈으면 4,000 · 무료배송이면 7,000 · 그 밖은 세원 확인) — 카페24 화면 금액이 기준.
 */
export function refundOf(x) {
  if (x.kind !== "R" || x.mno || x.channel !== "카페24") return null;
  const good = npGood(x.np);
  const goOk = good && ["check", "refund"].includes(x.stage);
  const step3 = !!x.cc && /^R3\d$/.test(x.s || "") && !x.ref; // 12/6 반품처리중 — 세원이 '반품 처리'(반품배송비 차감)까지 한 줄 → [환불 처리]
  if (!goOk && !step3) return null;
  const step2 = !!x.cc && /^R(1\d|2\d)$/.test(x.s || "");
  const url = step2 ? `${C24_ADMIN}/order_back_list.php?mode=step2&order_id=${x.order}&sManageId=${x.cc}` : orderAdminUrl(x.order);
  const paid = (x.items || []).reduce((n, it) => n + (Number(it.pay) || 0), 0);
  const p = x.c24?.process;
  const deduct = p?.deduct || 0;
  const check = p?.check || "";
  // 12/6 반품처리중 줄은 카페24가 쿠폰 회수·반품 배송비까지 뺀 값이 있어서 우리 짐작(결제 − 차감)을 안 쓴다 — 미리보기가 있으면 그 총 환불액
  const pvTotal = x.c24Job?.refund?.preview?.total;
  const amount = step3 ? (pvTotal != null ? pvTotal : null) : paid > 0 ? paid - deduct : null;
  const how = step2
    ? `카페24 '반품 처리'에서 ${deduct ? `환불액에서 ${won(deduct)} 차감 → ` : ""}[확인]${(x.pm || []).every((q) => REFUND_PAY_OK.includes(q)) && x.pay?.mode !== "sms" ? "까지만 하면 돼요 — 환불은 맨 위 '환불 마무리'에서" : " → 환불은 직접(계좌 입금)"}`
    : step3
      ? `반품 처리는 됐어요 — 맨 위 [환불 마무리]에서 한 번에, 또는 아래에서 이 건만${pvTotal == null ? " · 금액은 미리보기에서(쿠폰 회수·반품 배송비 반영)" : ""}`
      : "반품 처리는 됐어요 — 카페24 주문상세에서 결제 취소(신용카드 전체·부분취소)";
  const cash = x.pay?.mode === "sms" ? "계좌 결제라 현금 환불(손님 계좌로 입금) + 문자 안내" : "";
  return { url, step2, paid, deduct, check, amount, how, cash, go: goOk, auto: step3 ? autoRefund(x, good) : null };
}
/**
 * [환불 처리] (12/6 세원 — 방향성 전달, 원문은 poclo-cafe24/c24_return.py 머리말 ③):
 *   "환불처리는 내가 하는게 맞아. 근데 환불하러감 에서는 내가 컨펌하고 진행까지 했으니까 너는 취소처리해줘야돼. …
 *    반품 처리중에 체크표시로 체크하고 수거완료 -> 환불전에서 환불 처리 너가 해줘. 버튼 만들어줘."
 * 반품처리중(R3x) 카페24 카드 결제 줄만. 넥스트팩 '양품'이 아니면 꺼짐(N페이 반품 단추와 같은 기준). 무통장·적립금·선불금 섞이면 꺼짐(세원이 직접).
 * 누르면 먼저 미리보기(사무실 PC 가 카페24 반품 API 만 읽음) → 확인 창(총 환불액) → 세원이 한 번 더 눌러야 실제 처리.
 */
export const REFUND_PAY_OK = ["card", "prepaid", "coupon"]; // returns_live pm — coupon 은 할인이라 괜찮음 · 12/25 prepaid(선불금 = 카카오·토스 등 간편결제)도(카드와 섞이면 PC 가 멈춤)
function autoRefund(x, good) {
  const other = (x.pm || []).filter((p) => !REFUND_PAY_OK.includes(p));
  const block = !good
    ? `넥스트팩 ${x.np?.stat || "양품 확인 전"} — 양품이 되면 켜져요`
    : other.length || x.pay?.mode === "sms"
      ? `카드·간편결제만 해요 — ${x.pmName || other.join(", ") || "계좌 결제"} 주문은 세원이 카페24에서 직접`
      : "";
  return { ok: !block, block };
}

/**
 * '환불 마무리' 칸 (12/25 세원 "확인 누르면 내가 그 이후에 하나씩 수거완료 누르고 하나씩 환불완료 눌러주는게 너무 번거로워서 이것도 자동화") —
 *   카페24 '반품 처리'(차감 → 확인)까지 끝난 자사몰 반품을 모아 한 번에 수거완료 → 환불완료(결제 취소). 금액은 사무실 PC(refund_watch.py)가 1분마다 읽어 둔다.
 *   돈이 나가는 일이라 세원이 확인 창에서 누른 줄만 한다. 줄마다 PC 가 누르기 직전에 금액·수단을 다시 맞춰 보고 다르면 그 줄만 멈춘다.
 * state: wait(금액 읽는 중) · ready · differ(뺀 배송비가 규칙과 다름) · stop(직접) · busy · done · error
 */
const PREVIEW_OLD = 60 * 60000; // PC 가 20분마다 다시 읽는다 · 2시간 넘은 금액으로는 PC 가 안 한다(여러 건이면 뒤 줄이 늦게 돌아서 1시간)
export function refundQueue(list, c24, nowMs = Date.now()) {
  const jobs = (c24?.items || []).filter((j) => j.kind === "refund" && j.claim);
  const rows = [];
  for (const x of list) {
    const mine = jobs.filter((j) => j.claim === x.cc);
    const live = mine.filter((j) => j.step === "live").sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
    const recent = live && nowMs - Date.parse(live.endAt || live.at) < 30 * 60000;
    if (!x.refund?.auto && !(recent && live.status !== "error")) continue;
    const pvJob = mine.filter((j) => j.status === "preview" && j.preview).sort((a, b) => String(b.preview.at).localeCompare(String(a.preview.at)))[0] || null;
    const pv = pvJob && nowMs - Date.parse(pvJob.preview.at) < PREVIEW_OLD ? pvJob.preview : null;
    const cut = pv ? Math.abs(Number(pv.returnShip) || 0) : null;
    const far = pv ? Math.abs(Number(pv.other?.return_regional_surcharge) || 0) : 0; // 도서·산간 추가 배송비도 카페24가 따로 뺀다
    const want = x.deduct?.deduct;
    const base = { x, live, pv, cut, far, want, total: pv?.total ?? null };
    const farText = far ? `(도서·산간 ${won(far)} 따로 더 뺌)` : "";
    const differ = !pv || (want != null && cut === want) ? "" : want == null ? `카페24에서 ${won(cut)}${farText} 뺐어요 — ${x.deduct?.check || "확인해 주세요"}` : `카페24에서 ${won(cut)}${farText} 뺐는데 규칙으로는 ${won(want)}이에요 — ${x.deduct.why}`;
    if (live && ["queued", "running"].includes(live.status)) rows.push({ ...base, state: "busy", total: live.expect?.total ?? base.total });
    else if (live?.status === "done") rows.push({ ...base, state: "done", total: live.expect?.total ?? base.total, text: live.note || "" });
    else if (x.refund.auto.block) rows.push({ ...base, state: "stop", text: x.refund.auto.block });
    else if (pv?.stops?.length) rows.push({ ...base, state: "stop", text: pv.stops.join(" · ") });
    else if (!pv) rows.push({ ...base, state: "wait", text: live?.status === "error" ? live.error : "" });
    else if (live?.status === "error") rows.push({ ...base, state: "error", text: live.error || "멈췄어요", differ, noPay: /^수거완료에서 멈춤/.test(live.error || "") }); // 12/29 멈춘 줄도 뺀 돈이 다르면 같이 알린다(예전엔 멈춤 글에 가려짐)
    else if (differ) rows.push({ ...base, state: "differ", text: differ });
    else rows.push({ ...base, state: "ready" });
  }
  return rows;
}

/** 반품 줄마다 카페24 버튼 일감(c24_return) — {accept, process} 각각 마지막 것 */
export function c24JobsByReturn(v) {
  const out = {};
  for (const j of v?.items || []) {
    if (!j.rid || !j.kind) continue;
    const o = (out[j.rid] ||= {});
    if (!o[j.kind] || String(j.at) > String(o[j.kind].at)) o[j.kind] = j;
  }
  return out;
}

/** 줄 + 표시 → 화면용. ctx = {npRows, jobs:{[rid]: 마지막 접수}, methods:{[주문번호]: 결제수단 글}, c24Jobs} */
export function decorate(r, mark = {}, today, ctx = {}) {
  const np = npMatch(r, ctx.npRows || []);
  // 12/4 접수할 땐 '…:R:req'(카페24 클레임 번호 전)였다가 '…:R:C2026…'로 바뀐다 → 줄 id 가 안 맞으면 주문번호 + 종류로
  const job = (ctx.jobs || {})[r.id] || (r.kind !== "C" ? (ctx.jobs || {})[`o:${r.order}:${r.kind}`] : null) || null;
  const st = stageOf(r, mark, np, job);
  const cls = mark.cls || r.cls || "change";
  const waited = st.stage === "done" ? 0 : weekdaysBetween(st.since, today);
  const limit = STALE[st.stage];
  const base = {
    ...r,
    mark,
    np,
    job,
    cls,
    autoCls: r.cls || "change",
    clsFixed: !!mark.cls,
    stage: st.stage,
    since: st.since,
    how: st.how,
    waited,
    stale: (limit != null && waited > limit) || np?.state === "redo" || (job?.status === "error" && !np), // 12/4 접수 실패로 적혔어도 넥스트팩 내역에 있으면 들어간 것(11/29 김화영)
    channel: placeOf(r.place),
    fee: feeOf(r, cls),
    shipPaid: firstShip(r), // 주문 때 낸 배송비(카페24) — fee 는 위에서 반품 배송비 판단으로 덮인다
    deduct: r.kind === "R" ? deductOf(r, cls) : null, // 12/25 카페24에서 환불액에서 뺄 돈
    w7: r.kind === "C" ? null : within7(r),
    needNp: (r.kind === "R" || r.kind === "E") && st.stage === "req",
  };
  base.pay = payWay(base, (ctx.methods || {})[r.order] || "");
  base.c24 = c24Of(base);
  base.c24Job = (ctx.c24Jobs || {})[r.id] || {};
  base.refund = refundOf(base);
  return base;
}

/** 목록 — 진행 중 + 끝난 지 DONE_KEEP 일 안. 취소는 끝나지 않은 것만(끝난 취소는 카페24가 알아서 끝낸 것이라 통계에만) */
export function returnRows(live, marks = {}, today, ctx = {}) {
  return (live?.rows || [])
    .map((r) => decorate(r, marks[r.id] || {}, today, ctx))
    .filter((x) => (x.stage === "done" ? x.kind !== "C" && x.since && daysBetween(x.since, today) <= DONE_KEEP : true))
    .sort((a, b) => {
      const o = { req: 0, pickup: 1, check: 2, refund: 3, done: 4 };
      return o[a.stage] - o[b.stage] || Number(b.stale) - Number(a.stale) || String(a.since).localeCompare(String(b.since));
    });
}
/** 반품 줄마다 마지막 넥스트팩 접수(np_pickup) — 줄 id 로, 그리고 'o:주문번호:R|E' 로도(줄 id 가 바뀌어도 찾게, 12/4) */
export function jobsByReturn(v) {
  const out = {};
  const put = (k, j) => {
    if (k && (!out[k] || String(j.at) > String(out[k].at))) out[k] = j;
  };
  for (const j of v?.items || []) {
    put(j.rid, j);
    const order = j.order || String(j.rid || "").split(":")[0];
    if (order) put(`o:${order}:${j.kind === "exchange" ? "E" : "R"}`, j);
  }
  return out;
}

/** CS 카드의 접수 한 건(줄 id = 주문:R|E:클레임)에 맡긴 마지막 수거 일감 — 카드가 적어 둔 id 또는 반품·교환 표에서 맡긴 것 */
export function npJobFor(v, rid, id) {
  return (v?.items || []).filter((j) => j.rid === rid || (id && j.id === id)).reduce((a, j) => (a && String(a.at) > String(j.at) ? a : j), null);
}

const TECH = /exception|error|selector|timeout|locator|https?:|undefined/i;
/**
 * 수거 신청이 실패한 일감 → 화면 글 {head, text, raw} (실패가 아니면 null). 12/23 세원이 'DOMException' 을 보고 됐는지 몰랐다
 *   → 영어 오류는 쉬운 말로 바꾸고 원문(raw)은 title·회색 글로만. 신청 단추를 누른 뒤 목록에서 못 본 것은 '안 됨'이 아니라 '확인 필요'.
 */
export function npFail(job) {
  if (job?.status !== "error") return null;
  const raw = String(job.error || "").trim();
  if (/신청은 눌렀는데/.test(raw)) return { head: "수거 신청 확인 필요", text: "신청은 눌렀는데 넥스트팩 목록에 안 보여요. 넥스트팩에 들어갔는지 먼저 봐 주세요", raw };
  const text = raw.replace(/\s*\([^가-힣]*(?:exception|error|selector|timeout|https?:)[\s\S]*$/i, ""); // '… 다시 눌러 주세요 (DOMException)' 의 괄호
  return { head: "수거 신청 안 됨", text: !text || TECH.test(text) || !/[가-힣]/.test(text) ? "사무실 PC가 넥스트팩 화면에서 멈췄어요. 잠시 뒤 다시 눌러 주세요" : text, raw };
}

export function returnSummary(list) {
  const open = list.filter((x) => x.stage !== "done");
  const by = (k) => list.filter((x) => x.stage === k).length;
  return { open: open.length, needNp: open.filter((x) => x.needNp).length, stale: open.filter((x) => x.stale).length, req: by("req"), pickup: by("pickup"), check: by("check"), refund: by("refund"), done: by("done") };
}

/** 이번 달 반품률(통계 자료) — 반품 수량 ÷ 판매 수량(취소 뺀 것) */
export const rateOf = (m) => (m?.sold ? (m.ret / m.sold) * 100 : null);
export const pct = (v, d = 1) => (v == null ? "—" : `${v.toFixed(d)}%`);

const shortName = (n) =>
  String(n || "")
    .replace(/^\s*(\[[^\]]*\]\s*)+/, "")
    .replace(/\s*\((\d+|one)\s*colou?r\)\s*$/i, "")
    .trim();
export { shortName };

/**
 * 손님 안내 글 초안 — 틀(AI 안 씀, 0원). 인사·맺음은 CS 답변 틀(cs_templates)의 것. 금액은 위 배송비 계산 그대로.
 * ⛔ 보내기 없음 — 세원이 보고 고쳐서 복사(손님에게 보이는 글은 세원 OK 뒤, 메모리 poclo-customer-text-confirm).
 * 모르는 것은 [대괄호] 빈칸으로 남긴다(회수 날짜·교환 배송비 받는 방법 등).
 */
export function draftOf(x, tpl = {}) {
  const hi = tpl.greeting || "안녕하세요 고객님 :) 포클로입니다 🤍";
  const bye = tpl.closing || "더 궁금하신 점 있으시면 편하게 말씀 주세요. 감사합니다 🤍";
  const names = [...new Set((x.items || []).map((it) => shortName(it.n)))].join(", ");
  const lines = [hi];
  const late = x.w7 && x.w7.ok === false;
  if (x.cls === "defect") {
    lines.push(`${names} 상품에 불편을 드려 정말 죄송해요. 보내 주신 내용 확인했어요.`);
    lines.push("");
    lines.push("불량 상품은 왕복 배송비를 모두 저희가 부담해요.");
    lines.push("번거로우시겠지만 불량 부분 사진을 한 장 보내 주시면 더 빠르게 확인해 드릴게요.");
    if (x.kind === "E") lines.push("확인되는 대로 같은 상품·같은 사이즈로 새 상품을 보내 드릴게요.");
    else lines.push("상품이 물류센터에 도착하면 입고·검수까지 보통 3일 정도 걸리고, 요즘 물량이 많아 조금 더 걸릴 수 있어요. 검수 끝나는 대로 바로 환불해 드릴게요.");
  } else if (x.cls === "wrong") {
    lines.push("주문하신 상품과 다른 상품을 보내 드려 정말 죄송해요.");
    lines.push("");
    lines.push("왕복 배송비는 모두 저희가 부담하고, 주문하신 상품으로 다시 보내 드릴게요.");
    lines.push("받으신 상품은 택배 기사님이 방문하시면 그대로 포장해서 전달해 주세요.");
  } else if (x.kind === "E") {
    lines.push(`${names} 교환 신청 확인했어요 :)`);
    lines.push("");
    lines.push(`단순 변심(사이즈·색상) 교환은 왕복 배송비 ${won(x.fee.amount)}이 고객님 부담이에요.`);
    lines.push("교환 배송비는 [교환 배송비 받는 방법]으로 부탁드려요.");
    lines.push("받으신 상품은 택(라벨)과 구성품 그대로 포장해서 택배 기사님께 전달해 주세요.");
    lines.push("상품이 도착해 확인되면 바꾸실 상품으로 바로 보내 드릴게요.");
  } else if (x.kind === "R") {
    lines.push(`${names} 반품 신청 확인했어요. 마음에 꼭 들지 못해 아쉬우셨을 것 같아요.`);
    lines.push("");
    lines.push(`단순 변심 반품은 반품 배송비 ${won(x.fee.amount)}이 고객님 부담이에요. 환불 금액에서 빼고 돌려드릴게요.`);
    lines.push("받으신 상품은 택(라벨)과 구성품 그대로 포장해서 택배 기사님께 전달해 주세요.");
    lines.push("상품이 물류센터에 도착하면 입고·검수까지 보통 3일 정도 걸리고, 요즘 물량이 많아 조금 더 걸릴 수 있어요. 검수 끝나는 대로 바로 환불해 드릴게요.");
  } else {
    lines.push("주문 취소 요청 확인했어요.");
    lines.push("[취소 처리 안내]");
  }
  if (late) {
    lines.push("");
    lines.push("[⚠ 받으신 지 7일이 지났어요 — 받아 줄지 세원이 정하고 이 줄을 고치기]");
  }
  if (x.remote && x.cls === "change") lines.push("(도서·산간 지역이라 편도 5,000원이 더해졌어요.)");
  lines.push("");
  lines.push(bye);
  return lines.join(NL);
}
/** 손님 사유 글 보기 — 네이버 끝의 '(구매자 주문취소 : 구매 의사 취소)'는 따로 떼어 '고른 사유'로 */
export function reasonParts(text) {
  let t = String(text || "").trim();
  let pick = "";
  const m = t.match(/\((?:구매자|판매자)\s*주문취소\s*:\s*([^)]*)\)\s*$/);
  if (m) {
    pick = m[1].trim();
    t = t.slice(0, m.index).trim();
  }
  return { body: t, pick };
}
/**
 * 계좌이체·무통장 손님 문자 초안(11/24 세원 — 이 손님들만 문자). 두 가지 중 세원이 고름:
 *  deposit = 반품 배송비를 [입금 계좌]로 입금 부탁(방향성 창이 읽은 뜻) · account = 배송비를 뺀 금액을 환불, 환불 계좌 받기
 * ⭐ 11/25 세원: "계좌이체로 결제한 사람들은 그 사람들의 계좌번호를 받아야 하는 거 아냐? 2번이 나을 것 같고,
 *    '단순 변심 반품이라 반품 배송비 7,000원을 뺀 …원을 환불해 드릴게요' 줄은 빼도 될 것 같아" → account 가 기본·맨 앞, 그 줄 뺌.
 * ⛔ 보내기 없음 — 복사만(손님에게 가는 글은 세원 OK 뒤).
 */
export const SMS_KINDS = [
  ["account", "환불 계좌 받기"],
  ["deposit", "배송비 입금 안내"],
];
export function smsDraft(x, kind = "account") {
  const names = [...new Set((x.items || []).map((it) => shortName(it.n)))].join(", ");
  const fee = won(x.fee?.amount || 0);
  // 12/6 세원 "문자는 어짜피 이모티콘 안되서 걍 :) 이걸로 해줘"(방향성 전달) — 문자(LMS)엔 🤍 대신 :)
  // 12/6 23시 세원 "이걸로 변경" — 첫 줄 '고객님' 뒤 :) 없음, 끝 줄만 '감사합니다 :)'
  const L = ["[포클로] 안녕하세요 고객님 포클로입니다.", `${names} 반품 신청 확인했어요.`];
  if (kind === "account") {
    L.push("상품이 물류센터에 도착하면 입고·검수까지 보통 3일 정도 걸리고, 요즘 물량이 많아 조금 더 걸릴 수 있어요.");
    L.push(x.refundAcct ? "검수 끝나는 대로 적어 주신 환불 계좌로 바로 보내 드릴게요." : "환불 받으실 계좌(은행 · 계좌번호 · 예금주)를 알려 주시면 검수 끝나는 대로 바로 보내 드릴게요.");
  } else {
    L.push(`단순 변심 반품이라 반품 배송비 ${fee}이 고객님 부담이에요.`);
    L.push(`번거로우시겠지만 [입금 계좌]로 ${fee} 입금 부탁드려요.`);
    L.push("상품이 물류센터에 도착하면 입고·검수까지 보통 3일 정도 걸리고, 요즘 물량이 많아 조금 더 걸릴 수 있어요. 검수 끝나는 대로 바로 환불해 드릴게요.");
  }
  if (x.w7 && x.w7.ok === false) L.push("[⚠ 받으신 지 7일이 지났어요 — 받아 줄지 세원이 정하고 이 줄을 고치기]");
  L.push("감사합니다 :)");
  return L.join(NL);
}
// 12/6 세원 "대괄호 빈칸 채우라는데 뭘 채워야되는거야?" — 문자 첫머리 '[포클로]'까지 빈칸으로 잡아 복사가 늘 막혀 있었다(내 실수) → '[포클로]'는 빈칸 아님
export const draftBlank = (t) => /\[(?!포클로\])[^\]]+\]/.test(String(t || ""));
/** 남은 빈칸 이름들 — 화면에 '무엇을 채울지' 보여 주기 */
export const draftBlanks = (t) => [...new Set(String(t || "").match(/\[(?!포클로\])[^\]]+\]/g) || [])];
