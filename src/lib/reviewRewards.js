/**
 * 리뷰 적립금 반자동 (2026-12-08 포클로_방향성 창 전달 — 세원: "일단은 너가 자동화해서 손으로 주다가 리뷰가 많아지면 그때 알파리뷰쓸게.")
 * 화면 = components/ReviewRewards.jsx (일 › CS 관리 › 리뷰 적립금), 짝 = poclo-cafe24/review_reward.py (cs_worker 스레드, PocloReels).
 *
 * 규칙: 사진 후기 1,000원 · 글 후기 500원. 한 주문에 후기가 여럿이면 하나만 정액, 나머지는 500원씩.
 *   안 줌 = 1만 원 이하 상품 · 비회원 주문 · 1+1·행사 할인 상품(신상 5% 는 줌) · 받은 지 2주 넘어 쓴 후기 · 같은 글 되풀이.
 *   자사몰 후기 · 네이버페이 구매평 둘 다 — 구매평은 그 주문이 회원 주문일 때만(네이버페이 주문형은 카페24 에서 비회원).
 * ⛔ 일꾼 혼자 지급하는 길은 없다 — 세원이 [N건 지급]을 눌러 확인 창에서 사유 문구 체크까지 해야 review_pay 일감이 생긴다.
 *   카페24 후기 자동 적립금 설정(0원)은 그대로.
 *
 * settings
 *   review_reward {at, start, items:[줄], n, err, coupon:{no}, bestTodo}  — 일꾼이 쓴다(30분마다 9~23시 + [다시 모으기])
 *   review_marks  {marks:{id:{verdict:'pay'|'no', amount, at, by}}, best:{YYYY-MM:[id]}, posts:{YYYY-MM:{title,text}}, conf:{start, reasonPhoto, reasonText, couponNo}} — ERP 가 쓴다
 *   review_paid   {items:{id:{state:'paying'|'done'|'error'|'unknown', amount, full, …}}, best:{YYYY-MM:{id:{state,…}}}, posts:{YYYY-MM:{state, articleNo}}}
 *                 — 두 번 주지 않게. 일꾼이 쓰고 ERP 는 '답 못 받음(unknown)' 정리만
 *   review_pay    {items:[일감]} — {id, status:'queued'|'running'|'done'|'check'|'error', at, by, rows, reason} · kind 'coupon'(베스트 쿠폰) · 'post'(발표 글)
 * 이달의 베스트 3명: 다음 달 첫째 주에 지난달 후기 후보(사진 많은 것 먼저) → 세원이 3명 → [쿠폰 지급](2만 원, 자사몰, 받은 날부터 15일)
 *   → 발표 글 초안 → 세원이 고쳐 [게시판에 올리기](세원 OK 뒤에만). 그 주 세원 업무일지에 할 일 한 줄은 일꾼이 넣는다(첫 번 2027-01).
 * finalize 는 review_reward.py finalize 와 같은 규칙이어야 한다(지급 때 일꾼이 한 번 더 판단해서, 다르면 그 줄은 건너뛴다).
 */

export const KEYS = ["review_reward", "review_marks", "review_paid", "review_pay", "cs_worker"];
export const FALLBACK = { review_reward: null, review_marks: { marks: {} }, review_paid: { items: {} }, review_pay: { items: [] }, cs_worker: {} };

export const DEFAULT_CONF = {
  start: "2026-12-01",
  photo: 1000,
  text: 500,
  rest: 500,
  reasonPhoto: "리뷰 적립금(사진 후기)",
  reasonText: "리뷰 적립금(글 후기)",
  couponNo: "",
};
export const COUPON = { name: "베스트 리뷰 2만원 쿠폰", won: 20000, days: 15 };

export function confOf(marks) {
  const c = { ...DEFAULT_CONF };
  for (const [k, v] of Object.entries(marks?.conf || {})) if (v !== null && v !== undefined && v !== "") c[k] = v;
  return c;
}

const ts = (iso) => Date.parse(iso || 0) || 0;

/** 일꾼 판단(verdict) + 세원 표시(marks) + 지급 기록(paid) → 줄마다 status · amount · full (review_reward.py finalize 와 같게) */
export function finalize(items, marks, paid, conf) {
  const mk = marks?.marks || {};
  const pd = paid?.items || {};
  const out = (items || []).map((r0) => {
    const r = { ...r0, notes: [...(r0.notes || [])] };
    const p = pd[r.id] || {};
    const m = mk[r.id] || {};
    r.status = r.verdict;
    r.amount = 0;
    r.full = false;
    r.fixed = false;
    if (["done", "paying", "unknown"].includes(p.state)) {
      r.status = p.state;
      r.amount = Number(p.amount) || 0;
      r.full = !!p.full;
      r.paidRec = p;
      return r;
    }
    if (p.state === "error") r.payErr = p.err || "지난번 지급 실패";
    if (m.verdict === "no") {
      r.status = "no";
      r.mark = "세원이 안 줌으로";
    } else if (m.verdict === "pay") {
      r.status = "pay";
      r.amount = Number(m.amount) || r.base;
      r.fixed = true;
      r.mark = "세원이 지급으로";
    }
    return r;
  });
  const by = {};
  for (const r of out) if (r.orderId && ["pay", "done", "paying", "unknown"].includes(r.status)) (by[r.orderId] ||= []).push(r);
  for (const rs of Object.values(by)) {
    let taken = rs.some((r) => r.full && r.status !== "pay");
    const cands = rs.filter((r) => r.status === "pay" && !r.fixed);
    if (!taken) {
      const ff = rs.filter((r) => r.status === "pay" && r.fixed && r.amount >= r.base);
      if (ff.length) {
        ff[0].full = true;
        taken = true;
      }
    }
    let best = null;
    if (!taken) for (const r of cands) if (!best || r.base > best.base || (r.base === best.base && ts(r.at) < ts(best.at))) best = r;
    for (const r of cands) {
      if (r === best) {
        r.amount = r.base;
        r.full = true;
      } else {
        r.amount = Math.min(r.base, conf.rest);
        r.full = false;
        r.notes.push("한 주문에 후기가 여럿 — 나머지는 500원");
      }
    }
  }
  for (const r of out) {
    if (r.status === "pay" && !r.orderId) {
      r.amount = r.amount || r.base;
      r.full = true;
    }
    if (r.status === "pay" && !r.memberId) {
      r.status = "check";
      r.reasons = ["회원 아이디가 없어 줄 수 없어요"];
    }
  }
  return out;
}

export const STATUS = {
  pay: { label: "지급", tone: "bg-emerald-100 text-emerald-800" },
  check: { label: "확인 필요", tone: "bg-amber-100 text-amber-900" },
  no: { label: "안 줌", tone: "bg-stone-100 text-stone-600" },
  done: { label: "지급 완료", tone: "bg-sky-100 text-sky-800" },
  paying: { label: "넣는 중", tone: "bg-violet-100 text-violet-800" },
  unknown: { label: "들어갔는지 모름", tone: "bg-rose-100 text-rose-800" },
};
export const TABS = [
  ["pay", "지급"],
  ["check", "확인 필요"],
  ["no", "안 줌"],
  ["done", "지급 완료"],
  ["all", "전체"],
];
export const inTab = (r, t) => (t === "all" ? true : t === "done" ? ["done", "paying", "unknown"].includes(r.status) : r.status === t);

export const won = (n) => (Number(n) || 0).toLocaleString("ko-KR") + "원";
export const md = (d) => (d ? `${Number(String(d).slice(5, 7))}/${Number(String(d).slice(8, 10))}` : "");
export const monthOf = (d) => String(d || "").slice(0, 7);
export function prevMonth(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export const monthLabel = (ym) => (ym ? `${Number(ym.slice(5, 7))}월` : "");

/** 이달의 베스트 후보 — 회원 후기만(쿠폰은 회원에게만), 안 줌 사유가 '비회원·되풀이'인 건 빼고, 사진 많은 것 → 별점 → 긴 글 */
export function bestCandidates(rows, month) {
  return (rows || [])
    .filter((r) => monthOf(r.on) === month && r.memberId && !r.guess && !(r.reasons || []).some((x) => /비회원|되풀이|똑같아요/.test(x)))
    .sort((a, b) => (b.photoN || 0) - (a.photoN || 0) || (Number(b.rating) || 0) - (Number(a.rating) || 0) || (b.len || 0) - (a.len || 0));
}

/** 손님 이름 가리기 — 임세원 → 임*원 · 세원 → 세* · abcd1234 → ab****34 */
export function maskName(s) {
  const t = String(s || "").trim();
  if (!t) return "고객";
  if (/^[가-힣]+$/.test(t)) return t.length <= 2 ? t[0] + "*" : t[0] + "*".repeat(t.length - 2) + t.slice(-1);
  if (t.length <= 3) return t[0] + "**";
  return t.slice(0, 2) + "*".repeat(Math.max(2, t.length - 4)) + t.slice(-2);
}
const cleanProduct = (s) =>
  String(s || "")
    .replace(/^\s*(\[[^\]]*\]\s*)+/, "")
    .replace(/\s*\(\d+\s*colou?r\)\s*$/i, "")
    .trim();

/** 당첨 발표 글 초안 — 세원이 고친 뒤 [게시판에 올리기](세원 OK 뒤에만) */
export function postDraft(month, picks) {
  const m = monthLabel(month);
  const lines = (picks || []).map((r, i) => `${i + 1}. ${maskName(r.writer)} 님 — ${cleanProduct(r.product) || "상품"}`);
  return {
    title: `[이달의 베스트 리뷰] ${m} 당첨자 발표`,
    text: [
      `안녕하세요, 포클로입니다 :)`,
      ``,
      `${m} 한 달 동안 정성스러운 후기 남겨 주셔서 감사합니다.`,
      `${m} 베스트 리뷰로 아래 ${lines.length || 3}분을 뽑았어요.`,
      ``,
      ...(lines.length ? lines : ["1. [이름] 님 — [상품]"]),
      ``,
      `당첨되신 분께는 ${(COUPON.won / 10000).toFixed(0)}만 원 쿠폰을 넣어 드렸어요.`,
      `(마이페이지 › 쿠폰, 자사몰 전용 · 받은 날부터 ${COUPON.days}일 동안 쓸 수 있어요)`,
      ``,
      `사진 후기 1,000원 · 글 후기 500원 적립금도 계속 드리고 있으니`,
      `다음 달에도 예쁜 후기 기다릴게요 🤍`,
    ].join("\n"),
  };
}
export const postBlank = (t) => /\[(?:이름|상품|날짜)[^\]]*\]/.test(String(t || ""));

export const minutesAgo = (iso) => (Date.now() - new Date(iso || 0).getTime()) / 60000;
/** 사무실 PC 일꾼이 이 기능을 아는지 · 켜져 있는지 → 막는 이유(없으면 "") */
export function workerBlock(worker) {
  const caps = worker?.caps || [];
  if (!caps.includes("reviewReward")) return "사무실 PC 일꾼(PocloReels)이 예전 코드예요 — 다시 켜야 돼요";
  if (!worker?.at || minutesAgo(worker.at) > 3) return "사무실 PC가 꺼져 있어요";
  return "";
}
export const jobBusy = (j) => j && ["queued", "running"].includes(j.status) && minutesAgo(j.at) < 40;
