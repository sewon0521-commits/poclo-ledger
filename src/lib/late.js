// CS 관리 › 늦는 주문 (2026-11-20 세원 "CS를 조금 더 고도화 — 늦는 주문이 흩어져 있음", 포클로_방향성 창 전달)
// "우리 배송지연했나?"에 답하려고 카페24 출고 전 주문 · 네이버페이센터 · 지연 문자 · N페이 발송지연 · CS 답 · 입고 예정을 따로 뒤졌다
// (11/10 볼륨 주문 20261110-0000055 는 평일 8일째인데 손님 안내 기록이 어디에도 없었다) → 주문 하나에 한 줄로 모아 본다.
// 자료(전부 settings — 사무실 PC 가 씀, 이 화면은 읽기 + 세원이 누른 것만 씀):
//   orders_track_live {rows, sent}  카페24 출고 전 주문(네이버페이 주문형·톡체크아웃 포함), 10분마다 — orders_track.py
//   npay_delay {items}              네이버페이센터 배송준비 목록 · 발송기한 · 발송지연 처리 — npay_delay.py
//   delay_sms {items}               카페24 지연 문자 대상 · 보냄 — delay_sms.py
//   delay_sent_manual {items}       ERP 밖에서 보낸 안내({order, on, via, note}) — 이 화면 '보냈어요'도 여기에
//   cs_inbox · cs_done_YYYYMM       문의에 답한 기록(주문번호로 잇는다). cs_answers 는 주문번호가 없어 잇는 데 안 씀
//   inbound_eta · stock             옵션별 거래처 입고 예정 · 넥스트팩 재고
import { weekdaysAfter, cleanName } from "./orderTrack";
import { etaFor, scheduleText, codeOf, channelOf, DELAY_TEMPLATE, fillDelay } from "./cs";
import { colorsOf, etaTo, etaSpan } from "./eta";

export const UNSHIP = ["N10", "N20", "N21", "N22"];
export const LIST_DAYS = 2; // 결제 다음 날부터 평일 2일↑ = 목록에 (방향성 11/20 — 안내 기준보다 하루 먼저 보이게)
export const NOTICE_DAYS = 3; // 평일 3일↑ = 안내할 때 (CS 지침서 · 배송지연 안내와 같은 기준)
export const BOARD_DAYS = 7; // 리오더 안내(상품명 '순차 출고' 꼬리표)를 보고 산 주문은 결제 후 7일 넘을 때만 안내 (세원 11/11)
export const NPAY_SOON = 3; // 네이버 발송기한 3일 안 = 빨강
export const OLD_NOTICE = 7; // 안내한 지 7일 넘었는데 아직 안 나감 = '다시 안내?' 작은 표시
export const FIRST_LINE = "지금 고객님께서 주문해주신 상품이 현재 주문 폭주로 물량이 딸리고 있어요ㅠㅠㅠ";
// 11/17 세원이 고쳐 준 리오더 표기 상품판 둘째 줄(볼륨 조거 그레이 1건에 씀) — 나머지 문장은 틀 그대로
export const REORDER_LINE = "지금 고객님께서 주문해주신 상품이 현재 리오더로 다음주 중 출고될 것 같아요..ㅠㅠㅠㅠ";
// 11/10 부분 배송 규칙(CS 지침서 ⭐) — 섞인 주문(바로 나가는 옵션 + 늦는 옵션)에만. 두 번째 택배비는 지금은 우리가 내지만(세원 11/11) 글에는 안 씀
export const PARTIAL_LINE = "가능한 것부터 먼저 보내 드릴까요?";
const NL = String.fromCharCode(10);
const DELAYISH = ["배송", "재입고·입고", "주문 변경", "주문 취소"];

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayOf = (iso) => String(iso || "").slice(0, 10);
/** '2026-11-23' / ISO → '11/23' */
export const md = (iso) => {
  const s = String(iso || "");
  if (!s) return "";
  const d = new Date(s.length === 10 ? s + "T00:00:00" : s);
  return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`;
};
/** a → b 사이 달력 날수 (b − a) */
export const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 864e5);
/** day 다음 날부터 평일 n 개를 센 날 — 결제 3평일째 날 */
export function addWeekdays(day, n) {
  const d = new Date(`${day}T00:00:00`);
  let k = 0;
  while (k < n) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) k++;
  }
  return ymd(d);
}

/** 주문 경로 → 채널 이름 */
export const placeOf = (place) => (/네이버\s*페이/.test(place || "") ? "네이버페이" : /톡\s*체크아웃/.test(place || "") ? "톡체크아웃" : "카페24");

/** scheduleText('11/23~27' · '11/20' · '11/19 입고 뒤 바로' · '다음 주 주중') → 마지막 날 'YYYY-MM-DD' (날짜가 없으면 '') */
export function lastDayOf(text, today) {
  const m = String(text || "").match(/(\d{1,2})\/(\d{1,2})(?:\s*~\s*(?:(\d{1,2})\/)?(\d{1,2}))?/);
  if (!m) return "";
  const mon = Number(m[4] ? m[3] || m[1] : m[1]);
  const day = Number(m[4] || m[2]);
  let y = Number(String(today).slice(0, 4));
  const cand = `${y}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (daysBetween(today, cand) < -180) y += 1; // 12월에 본 '1/5'
  return `${y}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 상품 한 줄의 출고 전망 — tone: ok(지금 출고 가능) · due(입고 예정 날이 오늘이거나 지남 — 나갔는지 확인) · wait(입고 기다림) · none(모름) */
export function itemEta(inbound, stock, it, today) {
  const code = codeOf(it.n);
  const opt = String(it.o || "").replace(/,\s*1\+1 할인!=선택안함/, "");
  const e = etaFor(inbound, stock, code, opt);
  const sched = e.tone === "ok" ? "" : scheduleText(inbound, code, opt, today);
  const by = e.tone === "ok" ? "" : lastDayOf(sched, today);
  const tone = e.tone === "wait" && by && by <= today ? "due" : e.tone;
  const label = tone === "due" ? (by === today ? `오늘 출고 예정 (${e.label})` : `${md(by)} 출고 예정이었음 — 나갔는지 확인`) : e.label;
  // 입고 예정 줄(세원이 적은 줄 먼저, 없으면 12/6 자동 추정 줄) — 1+1 이면 늦는 색의 줄
  const row = e.row || null;
  // 12/4 단계별 보기: '먼저 보낼 수 있는 상품' = 넥스트팩 재고가 실제로 있는 것만(입고 예정 표의 '지금 출고 가능'은 오래된 값일 수 있다 — 투톤 네이비 11/24 '입고 완료'인데 재고 −20)
  // 12/6 가용 0 이어도 재고가 있으면(이미 잡힌 주문까지 덮음) 나간다 · 1+1 은 두 색 다
  const stockOk = !!e.stockOk;
  // 12/4 세원 확정: 문자의 (입고일)은 ERP 입고 예정에서 — 'date' 줄의 날짜, 아니면 메모에 적힌 날짜. 비었거나 지났으면 보내지 않고 세원에게(skill poclo-cs-delay)
  // 12/20 범위 줄은 '12/22~26'(시작이 지났으면 오늘부터) — lastDayOf 가 끝 날을 읽어 지남 판정도 끝 날 기준
  const inDay = row?.status === "date" && row.date ? (etaTo(row) ? etaSpan(row, today) : md(row.date)) : (String(row?.memo || "").match(/\d{1,2}\/\d{1,2}(?:\s*~\s*(?:\d{1,2}\/)?\d{1,2})?/) || [""])[0];
  const inBy = inDay ? lastDayOf(inDay, today) : "";
  const inPast = !!inBy && inBy < today;
  return { code, opt, tone, label, sched, by, memo: e.memo || "", at: tone === "ok" ? "" : row?.at || "", stockOk, row, est: !!e.est && tone !== "ok", short: e.short || 0, check: stockOk ? "" : etaCheck(row, tone, by, today, e.short), inDay, inBy, inPast };
}

export const STALE_ETA_DAYS = 10; // 입고 예정 줄을 적은 지 이만큼 지났으면 '입고일 확인 필요'
/** 입고 예정이 믿을 만한가 — 아니면 그 이유 한 줄('' = 괜찮음). 날짜를 지어내지 않고 적힌 값과 언제 적었는지만 말한다 */
function etaCheck(row, tone, by, today, short = 0) {
  if (!row) return "입고일 모름 — 입고 예정 탭에 적어 주세요";
  const at = dayOf(row.at);
  if (row.status === "now") return `${at ? md(at) + "에 " : ""}'${String(row.memo || "지금 출고 가능").slice(0, 24)}'로 적혀 있는데 넥스트팩 재고가 ${short ? `${short}장 모자라요` : "없어요"}`;
  if (row.auto) return tone === "due" ? `추정한 날(${md(by)})이 지났어요` : "";
  if (tone === "due") return `적힌 날(${md(by)})이 지났어요`;
  if (at && daysBetween(at, today) > STALE_ETA_DAYS) return `${md(at)}에 적은 값이에요`;
  return "";
}

const keysOf = (r) => new Set([r.id, r.mno, ...(r.items || []).map((i) => i.np)].filter(Boolean).map(String));
const csOrders = (x) => [x?.orderNo, ...((x?.order?.orders || []).map((o) => o.id))].filter(Boolean).map(String);
const DELAY_RE = /출고|입고|배송|지연|리오더|보내\s*드릴|발송/;
const isDelayish = (x) => DELAYISH.includes(x?.type) || DELAY_RE.test(String(x?.final || ""));
const normTxt = (t) => String(t || "").replace(/\s+/g, "");
/** 대화 말풍선 시각 '11/18 13:51' · '16:55'(그날) → ISO 비슷한 'YYYY-MM-DDTHH:MM' (모르면 fallback) */
function threadIso(at, fallback, today) {
  const s = String(at || "");
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/);
  if (m) {
    const day = lastDayOf(`${m[1]}/${m[2]}`, today);
    return `${day}T${m[3].padStart(2, "0")}:${m[4]}`;
  }
  const t = s.match(/^(\d{1,2}):(\d{2})$/);
  if (t && fallback && !Number.isNaN(new Date(fallback).getTime())) return `${ymd(new Date(fallback))}T${t[1].padStart(2, "0")}:${t[2]}`;
  return fallback || "";
}
/** 연락 갈래 — 같은 날 같은 갈래는 한 번만(사무실 PC 기록과 겹침 없애기) */
const groupOf = (via) => (/문자/.test(via) ? "sms" : /발송지연/.test(via) ? "npay" : /카톡/.test(via) ? "kakao" : /톡톡/.test(via) ? "talk" : /게시판|Q&A|1:1|리뷰/.test(via) ? "board" : via);

/**
 * 이 주문에 손님에게 나간(나갈) 연락 — [{on, via, note, kind: notice|planned|other|open, csId, url}] 최근 것 먼저.
 * notice = 늦어짐을 알린 것(지연 문자 · 네이버 발송지연 처리 · 배송·입고·변경·취소 답 · ERP 밖에서 보낸 것) · planned = 보낼 목록 · other = 다른 얘기 답 · open = 답할 문의
 */
export function contactsOf(r, { sms, npay, manual, cs = [], sent, today = "" } = {}) {
  const keys = keysOf(r);
  const out = [];
  // text = 손님에게 간 글(있으면) — 단계별 보기가 1차에 적은 출고 예정일을 읽는다(promisedOf)
  for (const s of sms?.items || []) if (s.status === "sent" && keys.has(String(s.orderNo))) out.push({ on: s.sentAt || "", via: "문자", note: "지연 문자", kind: "notice", text: s.text || "" });
  for (const n of npay?.items || []) {
    if (!(keys.has(String(n.id)) || (r.mno && String(n.orderNo) === String(r.mno)))) continue;
    if (n.status === "done") out.push({ on: n.doneAt || "", via: "네이버 발송지연", note: n.deadline ? `기한 ${md(n.deadline)}` : "", kind: "notice", text: n.detail || "" });
    else if (n.status === "queued") out.push({ on: n.askedAt || "", via: "네이버 발송지연", note: "처리 맡김", kind: "planned" });
  }
  for (const m of manual?.items || []) if (keys.has(String(m.order))) out.push({ on: m.on || "", via: m.via || "문자", note: m.note || "", kind: "notice", mid: m.id || "", by: m.by || "", text: m.text || "" });
  const seenCs = new Set();
  for (const x of cs) {
    if (!x?.id || seenCs.has(x.id) || !csOrders(x).some((k) => keys.has(k))) continue;
    seenCs.add(x.id);
    const ch = channelOf(x.channel).short;
    const st = x.status || "new";
    const url = x.ext?.url || "";
    if (["sent", "done"].includes(st) && (x.final || x.sentAt)) out.push({ on: x.sentAt || x.doneAt || "", via: `${ch} 답`, note: x.type || "", kind: isDelayish(x) ? "notice" : "other", csId: x.id, url, ch: x.channel, text: x.final || "" });
    else if (["approved", "sending"].includes(st)) out.push({ on: x.approvedAt || x.sendAskedAt || "", via: `${ch} 답`, note: "보낼 목록", kind: "planned", csId: x.id, url, ch: x.channel });
    else if (["new", "drafting", "ready", "error"].includes(st)) out.push({ on: x.at || x.createdAt || "", via: `${ch} 문의`, note: "답할 문의", kind: "open", csId: x.id, url, ch: x.channel });
    // 11/20 세원·지원이 카톡·톡톡 방에서 직접 쓴 답(초안을 거치지 않은 말) — 대화 안에만 남는다(13일 테디 주문: 지원 11/18 '금요일 출고 예정' 안내)
    const mine = (Array.isArray(x.thread) ? x.thread : []).filter((m) => m?.from === "us" && m.who && !["자동", "알림톡"].includes(m.who) && !m.menu && String(m.text || "").trim());
    const last = mine.filter((m) => /출고|발송/.test(m.text)).slice(-1)[0] || mine.filter((m) => DELAY_RE.test(m.text)).slice(-1)[0] || mine.slice(-1)[0];
    if (last && !normTxt(x.final).includes(normTxt(last.text)))
      out.push({ on: threadIso(last.at, x.doneAt || x.at, today), via: `${ch} 답(직접)`, note: String(last.text).replace(/\s+/g, " ").slice(0, 40), kind: DELAY_RE.test(last.text) ? "notice" : "other", csId: x.id, url, ch: x.channel, who: last.who, text: String(last.text) });
    // 방 주소만 남은 카드(마무리 인사로 넘긴 것 등) — 표시는 안 하고 '방 열기'에만 쓴다
    if (url && !out.some((e) => e.csId === x.id)) out.push({ on: "", via: `${ch} 방`, note: "", kind: "room", csId: x.id, url, ch: x.channel });
  }
  // 사무실 PC 가 모아 둔 것(orders_track_live.sent) 중 위에 없는 것 — 같은 날·같은 갈래면 한 번만
  const have = new Set(out.filter((e) => e.on).map((e) => `${dayOf(e.on)}|${groupOf(e.via)}`));
  for (const k of keys)
    for (const e of sent?.[k] || []) {
      const id = `${dayOf(e.on)}|${groupOf(String(e.via || ""))}`;
      if (have.has(id)) continue;
      have.add(id);
      out.push({ on: e.on || "", via: e.via || "", note: e.note || "", kind: /문자|발송지연/.test(e.via || "") || DELAYISH.includes(e.note) ? "notice" : "other" });
    }
  return out.sort((a, b) => String(b.on).localeCompare(String(a.on)));
}

/** 네이버페이센터 발송기한 — 이 주문의 npay_delay 줄들 */
export function npayOf(r, npay, today) {
  const keys = keysOf(r);
  const rows = (npay?.items || []).filter((n) => keys.has(String(n.id)) || (r.mno && String(n.orderNo) === String(r.mno)));
  if (!rows.length) return null;
  const open = rows.filter((n) => !["done", "gone"].includes(n.status));
  const done = rows.filter((n) => n.status === "done");
  const deadline = open.map((n) => n.deadline).filter(Boolean).sort()[0] || "";
  return {
    deadline,
    dday: deadline ? daysBetween(today, deadline) : null,
    done: !open.length && done.length > 0,
    doneDeadline: done.map((n) => n.deadline).filter(Boolean).sort().slice(-1)[0] || "",
    queued: open.some((n) => n.status === "queued"),
    sched: open.filter((n) => n.status === "scheduled").map((n) => n.runOn).filter(Boolean).sort()[0] || "", // 12/4 처리 예약 날
    error: open.find((n) => n.status === "error")?.error || "",
  };
}

/**
 * 늦는 주문 한 줄씩 — 출고 전(N10·N20·N21·N22)·결제 끝난 카페24 주문 중
 * 결제 다음 날부터 평일 2일↑ 이거나, 거래처 입고 예정상 결제 3평일째 날을 넘길 게 정해진 것.
 * state: done(안내함) · planned(보낼 예정) · board(리오더 안내 보고 산 주문 — 7일 전) · need(안내 안 함) · watch(아직 2일째)
 */
export function lateRows({ rows = [], npay, sms, manual, cs = [], sent, inbound, stock, today }) {
  const out = [];
  for (const r of rows) {
    if (!r?.paid) continue;
    const items = (r.items || []).filter((i) => !/^[CRE]/.test(i.s || ""));
    const un = items.filter((i) => UNSHIP.includes(i.s));
    if (!un.length) continue;
    const payDay = dayOf(r.pay || r.at);
    const days = weekdaysAfter(payDay, today);
    const due = addWeekdays(payDay, NOTICE_DAYS); // 이날까지 나가면 늦은 게 아님
    const lines = items.map((i) => {
      const ship = !UNSHIP.includes(i.s);
      const eta = ship ? null : itemEta(inbound, stock, i, today);
      const late = !!eta && eta.tone === "wait" && (!eta.by || eta.by > due);
      return { n: cleanName(i.n).replace(/\s*\(\d+\s*colou?r\)|\s*\(one colou?r\)/gi, ""), full: i.n, o: String(i.o || "").replace(/,\s*1\+1 할인!=선택안함/, ""), q: i.q || 1, s: i.s, st: i.st, ship, eta, late, t: i.t };
    });
    const unl = lines.filter((l) => !l.ship);
    const lateItems = unl.filter((l) => l.late);
    if (days < LIST_DAYS && !lateItems.length) continue;
    const ready = unl.filter((l) => ["ok", "due"].includes(l.eta.tone));
    const waiting = unl.filter((l) => !["ok", "due"].includes(l.eta.tone));
    const board = unl.some((l) => /순차\s*출고|리오더/.test(l.full || ""));
    // 12/4 세원 확정: 리오더 안내('○○ 순차 출고')를 보고 산 주문은 적힌 날이 지나면 1차 — 날짜가 없으면 예전대로 결제 후 7일
    const tagDays = unl.map((l) => lastDayOf(nameTag(l.full || l.n), today)).filter(Boolean).sort();
    const boardUntil = board ? tagDays[tagDays.length - 1] || ymd(new Date(new Date(`${payDay}T00:00:00`).getTime() + BOARD_DAYS * 864e5)) : "";
    const cal = daysBetween(payDay, today);
    const contacts = contactsOf(r, { sms, npay, manual, cs, sent, today });
    const notice = contacts.find((c) => c.kind === "notice") || null;
    const tOf = (s) => {
      const t = new Date(s || "").getTime();
      return Number.isNaN(t) ? 0 : t;
    };
    const changedAt = notice ? waiting.map((l) => l.eta.at).filter((a) => tOf(a) > tOf(notice.on)).sort().slice(-1)[0] || "" : "";
    const noticeAge = notice && tOf(notice.on) ? daysBetween(ymd(new Date(tOf(notice.on))), today) : null;
    const planned = contacts.find((c) => c.kind === "planned") || null;
    const np = npayOf(r, npay, today);
    const needDays = days >= NOTICE_DAYS || lateItems.length > 0;
    const state = notice ? "done" : planned ? "planned" : board && today <= boardUntil ? "board" : needDays ? "need" : "watch";
    // (일정) — 기다리는 옵션의 출고 예정(입고 예정 표에서), 옵션마다 다르면 이어서
    const sched = [...new Set(waiting.map((l) => l.eta.sched).filter(Boolean))].join(", ");
    out.push({
      id: r.id,
      at: r.at,
      payDay,
      days,
      cal,
      due,
      place: placeOf(r.place),
      mno: r.mno || "",
      name: r.name || r.buyer || "",
      tel4: r.tel4 || "",
      amount: r.amount || 0,
      lines,
      lateItems: lateItems.length,
      mixed: ready.length > 0 && waiting.length > 0,
      reorder: unl.some((l) => /리오더/.test(l.eta?.memo || "") || /순차\s*출고/.test(l.full || "")),
      board,
      boardUntil,
      sched,
      np,
      contacts,
      notice,
      planned,
      open: contacts.filter((c) => c.kind === "open"),
      room: contacts.find((c) => c.url && ["kakao", "naver"].includes(c.ch)) || null,
      noticeAge,
      // 안내했지만 그 뒤 입고 예정이 바뀌었거나 7일이 넘었는데 아직 안 나감 → '다시 안내?'
      stale: state === "done" ? (changedAt ? `안내한 뒤 입고 예정이 바뀌었어요(${md(changedAt)})` : noticeAge !== null && noticeAge > OLD_NOTICE ? `안내한 지 ${noticeAge}일` : "") : "",
      state,
      why: lateItems.length && days < NOTICE_DAYS ? `입고 예정 ${lateItems[0].eta.sched || lateItems[0].eta.label}` : `평일 ${days}일째`,
    });
  }
  const rank = (x) => ({ need: 0, planned: 2, board: 3, watch: 4, done: x.stale ? 1 : 5 })[x.state];
  return out.sort((a, b) => {
    const sa = npaySoon(a) ? -1 : 0;
    const sb = npaySoon(b) ? -1 : 0;
    return rank(a) - rank(b) || sa - sb || b.days - a.days || String(a.payDay).localeCompare(String(b.payDay));
  });
}
/** 네이버 발송기한이 3일 안인데 아직 발송지연 처리 전 */
export const npaySoon = (x) => !!(x.np && !x.np.done && x.np.dday !== null && x.np.dday <= NPAY_SOON);

// ------------------------------------------------------------------ 12/4 단계별 보기 (세원 새 지연 규칙, 포클로_방향성 창 전달)
// 세원 "가독성이 떨어지고 한눈에 안 보인다" → 할 일 순서대로 큰 칸 셋. 예전 표는 토글로 남김(세원 "지금보다 나은지 보고 진행하자").
//   first  🔴 오늘 1차 문자 — 결제 다음 날부터 평일 3일↑ · 안내 안 함 (리오더 안내 보고 산 주문은 꼬리표에 적힌 날이 지나면 — 12/4 세원 확정)
//   second 🟠 2차 문자 — 1차에 적은 날(입고일)이 지나도 출고 전. 1차에 날짜가 없었으면 1차 보낸 뒤 7일(12/4 세원 확정 — 예전 '결제 후 7일' 기준은 없앰)
//   rest   ⚪ 안내함·입고 대기 — 안내했고 2차 때 아님 · 보낼 예정 · 리오더 안내 보고 산 주문 · 아직 평일 2일째
// '안내함' 판단은 예전과 같다(contactsOf kind notice = 지연 문자 · ERP 밖 안내 · 네이버 발송지연 처리 · 늦어짐 얘기 CS 답).
export const SECOND_DAYS = 7;

/** 1차 글에 적은 날 — '(입고일)에 창고로 들어올 예정'(12/4 문구 ①②) · '(새 날짜)에 출고될 예정'(③) · '(일정)에 출고될 예정'(예전 틀)에서 마지막 날('' = 날짜 없음·안 채운 틀) */
export function promisedOf(text, today) {
  const m = String(text || "").match(/([^\n]*?)에\s*(?:출고될|창고로\s*들어올)\s*예정/);
  return m && !/\((일정|입고일|새 날짜)\)/.test(m[1]) ? lastDayOf(m[1], today) : "";
}

/** 늦는 상품 한 줄 묶음 열쇠 — 상품(고유네임) + 색(옵션 첫 칸). 상품명 뒤 '(12/9~10 순차 출고)' 꼬리표가 달라도 같은 묶음 */
export const colorOf = (o) => String(o || "").split(",")[0].trim();
/** 묶을 색 — 재고를 나눠 준 결과가 있으면(lib/shipToday, 12/23) 모자란 색, 없으면 옵션 첫 칸 */
export const waitColorOf = (l) => l.eta?.lack ?? colorOf(l.o);
export const groupKeyOf = (l) => `${l.eta?.code || l.n}|${waitColorOf(l)}`;
const TAG_RE = /\s*\(([^)]*(?:순차\s*출고|리오더)[^)]*)\)/;
/** 상품명에서 '(… 순차 출고)' 꼬리표를 뗀 이름 · 꼬리표 글('12/9~10 순차 출고' — 손님이 보고 산 일정) */
export const plainName = (n) => String(n || "").replace(TAG_RE, "").trim();
export const nameTag = (n) => (String(n || "").match(TAG_RE) || [])[1] || "";

/** lateRows 결과에 단계(stage)와 묶음을 붙인다 → {first:[group], second:[group], rest:[group], counts} · group = {key, name, color, line(대표 늦는 줄), rows} */
export function lateStages(list, today) {
  const staged = list.map((x) => {
    const un = x.lines.filter((l) => !l.ship);
    const ready = un.filter((l) => l.eta.stockOk);
    const wait = un.filter((l) => !l.eta.stockOk);
    const notices = x.contacts.filter((c) => c.kind === "notice" && c.on);
    let stage = "rest";
    let why = "";
    let first = null;
    let promised = "";
    if (!x.notice) {
      if (x.state === "need" && x.days >= NOTICE_DAYS) stage = "first";
      why = stage === "first" ? `평일 ${x.days}일째` : "";
    } else {
      first = notices[notices.length - 1] || x.notice; // 가장 이른 안내 = 1차
      const fday = dayOf(first.on);
      promised = promisedOf(first.text, today);
      if (promised && fday && promised < fday) promised = ""; // 1차 날보다 앞선 날은 그 글의 출고 예정이 아님
      // 12/4 세원 확정: 1차에 적은 날이 지나도 출고 전이면 2차 · 1차에 날짜가 없었으면 1차 보낸 뒤 7일
      const due2 = promised ? promised < today : !!fday && daysBetween(fday, today) > SECOND_DAYS;
      const secondSent = notices.some((n) => dayOf(n.on) > fday && (promised ? dayOf(n.on) > promised : daysBetween(fday, dayOf(n.on)) > SECOND_DAYS));
      if (due2 && !secondSent) {
        stage = "second";
        why = promised ? `1차에 적은 날(${md(promised)}) 지남` : `1차 뒤 ${daysBetween(fday, today)}일 · 1차에 날짜 없었음`;
      }
    }
    return { ...x, stage, stageWhy: why, firstNotice: first, promised, ready, wait };
  });
  const out = { first: [], second: [], rest: [] };
  for (const st of ["first", "second", "rest"]) {
    const rows = staged.filter((x) => x.stage === st);
    // 주문마다 대표 늦는 줄 하나 — 이 칸에서 가장 많이 겹치는 상품+색으로(문자를 상품별로 한 번에 보내기 좋게)
    const cnt = {};
    for (const x of rows) for (const k of new Set(x.wait.map(groupKeyOf))) cnt[k] = (cnt[k] || 0) + 1;
    const groups = new Map();
    for (const x of rows) {
      const lead = [...x.wait].sort((a, b) => (cnt[groupKeyOf(b)] || 0) - (cnt[groupKeyOf(a)] || 0))[0] || null;
      const key = lead ? groupKeyOf(lead) : "|재고 있음";
      if (!groups.has(key)) groups.set(key, { key, name: lead ? plainName(lead.n) : "재고는 있는데 아직 안 나간 주문", color: lead ? waitColorOf(lead) : "", line: lead, rows: [] });
      groups.get(key).rows.push({ ...x, lead });
    }
    out[st] = [...groups.values()]
      .map((g) => {
        // 손님이 보고 산 상품명 꼬리표 일정('12/9~10 순차 출고') — 여러 개면 다 (입고 예정 표와 다르면 그것도 확인 거리)
        const tags = [...new Set(g.rows.map((x) => (x.lead ? nameTag(x.lead.full || x.lead.n) : "")).filter(Boolean))];
        return { ...g, tags, rows: g.rows.sort((a, b) => b.days - a.days || String(a.payDay).localeCompare(String(b.payDay))) };
      })
      .sort((a, b) => b.rows.length - a.rows.length || (b.rows[0]?.days || 0) - (a.rows[0]?.days || 0));
  }
  out.counts = { first: staged.filter((x) => x.stage === "first").length, second: staged.filter((x) => x.stage === "second").length, rest: staged.filter((x) => x.stage === "rest").length };
  return out;
}

/** 네이버페이센터 배송준비 중 발송기한이 지났거나 오늘·내일인데 아직 발송지연 처리 전(맡김·처리함 빼고) */
export function npayUrgent(npay, today) {
  return (npay?.items || [])
    .filter((n) => ["new", "error"].includes(n.status) && n.deadline && daysBetween(today, n.deadline) <= 1)
    .map((n) => ({ ...n, dday: daysBetween(today, n.deadline) }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
}

/** 맨 위 요약 숫자 */
export function lateSummary(list) {
  return {
    all: list.length,
    need: list.filter((x) => x.state === "need").length,
    npaySoon: list.filter(npaySoon).length,
    board: list.filter((x) => x.state === "board").length,
    redo: list.filter((x) => x.state === "done" && x.stale).length,
  };
}

/**
 * [안내 초안] — 세원 틀(lib/cs DELAY_TEMPLATE, 11/11)만. 카페24 문자·카톡·톡톡에는 네이버 문단을 넣지 않는다(세원 11/11).
 * reorder = 11/17 리오더판 둘째 줄로 바꿈 · partial = 섞인 주문이면 부분 배송 한 줄. 취소를 권하는 말은 넣지 않는다.
 * (일정)을 모르면 '(일정)' 그대로 남겨 둔다 — 채우기 전엔 복사·넣기가 막힌다.
 */
export function delayDraft(row, { reorder = false, partial = !!row?.mixed, when } = {}) {
  let t = fillDelay(DELAY_TEMPLATE, { when: when ?? row?.sched ?? "", naver: false });
  if (reorder) t = t.replace(FIRST_LINE, REORDER_LINE);
  if (partial) t = t.replace(/(에 출고될 예정이에요!)/, `$1${NL}${PARTIAL_LINE}`);
  return t;
}
/** 아직 안 채운 칸이 남았나 — 예전 틀 (일정)(2주뒤)(예상일자) + 12/4 문구 칸 */
export const BLANK_SRC = "\\((?:일정|2주뒤|예상일자|상품명|늦는 상품|되는 상품|입고일|상품|새 날짜)\\)";
export const draftBlank = (t) => new RegExp(BLANK_SRC).test(String(t || ""));

// ------------------------------------------------------------------ 12/4 세원 OK 기본 문구 (skill poclo-cs-delay — 칸만 채운다, 바꾸면 묻기)
// ① 1차 · 나눠 보낼 때 ② 1차 · 먼저 보낼 게 없을 때 ③ 2차. 이모지 X(LMS 깨짐) · 취소 먼저 권하지 않기 · 두 번째 택배비는 우리가('추가 배송비는 없어요').
export const NOTICE_TEMPLATES = {
  split: [
    "[포클로] (상품명) 배송 안내드려요!",
    "",
    "안녕하세요 고객님 포클로입니다!",
    "",
    "주문해주신 상품 중 (늦는 상품)이 (입고일)에 창고로 들어올 예정이라, 지금 바로 보내드릴 수 있는 (되는 상품) 먼저 보내드릴게요!",
    "배송이 늦어져 불편을 드려 정말 죄송합니다ㅠㅠ",
    "",
    "(늦는 상품)은 창고에 입고되는 대로 바로 보내드릴게요. 추가 배송비는 없어요!",
    "감사합니다!",
  ].join(NL),
  wait: [
    "[포클로] (상품명) 배송 안내드려요!",
    "",
    "안녕하세요 고객님 포클로입니다!",
    "",
    "주문해주신 (상품)이 (입고일)에 창고로 들어올 예정이라, 입고되는 대로 바로 보내드릴게요!",
    "배송이 늦어져 불편을 드려 정말 죄송합니다ㅠㅠ",
    "감사합니다!",
  ].join(NL),
  second: [
    "[포클로] (상품명) 배송 안내드려요!",
    "",
    "안녕하세요 고객님 포클로입니다!",
    "",
    "기다리시게 해서 정말 죄송해요ㅠㅠ",
    "(상품) 입고가 한 번 더 늦어져 (새 날짜)에 출고될 예정이에요.",
    "들어오는 대로 가장 먼저 보내드릴게요! 감사합니다!",
  ].join(NL),
};
export const NOTICE_KINDS = [
  ["split", "① 1차 · 나눠 보낼 때"],
  ["wait", "② 1차 · 먼저 보낼 게 없을 때"],
  ["second", "③ 2차"],
  ["old", "예전 글(11/11 틀)"],
];
/** 상품 한 줄 → '투톤 후리스 나그랑 티(네이비)' (머리표·꼬리표 뗌) */
export const itemLabel = (l) => {
  // 1+1 은 색이 둘 — 못 나가는 줄은 재고가 모자란 색만(l.lack, shipToday), 나가는 줄은 고른 색 다. 첫 색만 적으면 늦는 게 다른 색일 때 손님 글이 틀림(12/23)
  const lack = [...new Set((l?.lack || []).map((s) => s.color).filter(Boolean))];
  const c = (lack.length ? lack : colorsOf(l?.o)).join("·");
  return `${plainName(l?.n || "")}${c ? `(${c})` : ""}`;
};
/** 칸 채우기 — 값이 빈 칸은 '(칸)' 그대로 남겨 빨갛게(보내기 막힘) */
export function fillNotice(kind, v = {}) {
  let t = NOTICE_TEMPLATES[kind] || "";
  const put = (k, val) => {
    if (val) t = t.split(`(${k})`).join(val);
  };
  put("상품명", v.head);
  put("늦는 상품", v.late);
  put("되는 상품", v.ready);
  put("입고일", v.inDay);
  put("새 날짜", v.newDay);
  put("상품", v.item || v.head);
  return t;
}

/**
 * 코쿤(역시 펌킨 팬츠)을 기다리느라 콤비까지 묶인 미출고 주문 — 콤비 먼저 보내기 (12/23 세원 "콘쿤이랑 묶인 주문중에서 영업일 기준 3일 지난 건들만")
 * 나중 = 코쿤·펌킨 + 재고 없는 것 / 먼저 = 콤비 + 재고 있는 것. 콤비는 입고 전이어도 먼저 쪽에 둔다(combiOk false).
 * due = 결제 다음 날부터 평일 3일↑(처음부터 체크). 코쿤도 재고가 있으면(together) 나눌 까닭이 없어 체크하지 않는다.
 * first·later 는 이지어드민과 맞춰 보도록 카페24 글자 그대로({n, o, q}). split = 이미 나눈 주문 {주문번호: 시각}.
 */
export function splitFirstRows({ rows = [], inbound, stock, today, split = {} }) {
  const out = [];
  for (const r of rows) {
    if (!r?.paid || !r.id || split[r.id]) continue;
    const un = (r.items || []).filter((it) => UNSHIP.includes(it.s));
    const isWait = (it) => /코쿤|펌킨/.test(it.n || "");
    const isCombi = (it) => /콤비/.test(it.n || "") && !isWait(it);
    if (!un.some(isWait) || !un.some(isCombi)) continue;
    const ok = new Map(un.map((it) => [it, !!itemEta(inbound, stock, it, today)?.stockOk]));
    const goes = (it) => !isWait(it) && (isCombi(it) || ok.get(it));
    const cut = (it) => ({ n: it.n, o: it.o, q: it.q });
    const payDay = dayOf(r.pay || r.at);
    const days = weekdaysAfter(payDay, today);
    const together = un.filter((it) => !goes(it)).every((it) => ok.get(it));
    out.push({
      order: r.id,
      pay: r.pay || r.at,
      payDay,
      days,
      due: days >= NOTICE_DAYS && !together,
      together,
      combiOk: un.filter(isCombi).every((it) => ok.get(it)),
      name: r.name || r.buyer || "",
      first: un.filter(goes).map(cut),
      later: un.filter((it) => !goes(it)).map(cut),
    });
  }
  return out.sort((a, b) => String(a.pay).localeCompare(String(b.pay)));
}
