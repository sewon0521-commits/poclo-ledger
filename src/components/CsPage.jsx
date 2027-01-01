import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send, Loader2, Plus, Search, X, Copy, Check, RefreshCw, Wand2, AlertTriangle, ExternalLink, Trash2, Undo2, ImagePlus, Settings2, CircleCheck, Inbox, Package } from "lucide-react";
import { loadKey, loadLatest, changeKey, upsert, remove, onSettingsChange, watchKeys } from "../lib/shoot";
import { onReturn, pollEvery } from "../lib/poll";
import { CHANNELS, channelOf, canSend, pcState, PC_CHANNELS, stockFor, learnRow, pickExamples, LEARN_MAX, etaFor, etaText, codeOf, TYPES, STATUS, TABS, inTab, finalText, openBlanks, blankOverlaps, bakeFills, closingOf, closerChips, npayLate, REVIEW_QUICK, isReview, reviewFlag, answerRow, answersFor, voiceFor, ANSWERS_MAX, staleDone, archiveKey, productUrl, orderAdminUrl, withDefaults, workdays, when, fixType, recentReplies, repliedTo, delaysFor } from "../lib/cs";
import DelayPage from "./DelayPage";
import LateOrders from "./LateOrders";
import ReturnsBoard from "./ReturnsBoard";
import ReviewRewards from "./ReviewRewards";
import NpayReturns from "./NpayReturns";
import { OpsBanner } from "./OpsAlerts";
import CancelBatch from "./CancelBatch";
import { shrink } from "../lib/photos";
import { clipImages, filesOf } from "../lib/pasteImages";
import { newId } from "../lib/id";
import { NP_REASONS, exColors, exCombo, exPair, npBooked, npBookedText, npFail, npJobFor, placeOf } from "../lib/returns";
import { Sheet, SheetHead } from "./ShootBits";

/**
 * 일 › CS 관리 (lib/cs.js 머리말).
 * 영상(온라인테크트리 CS 자동화)의 화면 구조: 위 숫자(답할 문의 · 보낼 준비 · 오늘 처리 · 자동 수집) → 왼쪽 문의 목록 · 오른쪽 원문과 답변 초안 →
 * 빈칸 채우기 → '확인했어요' 체크 → 보내기. 색·부품은 포클로ERP 것.
 */

// 11/10 세원 "네이버페이, 카톡 등등 각 사이트에서 온 cs만 볼 수 있게 편하게 버튼" — 채널 버튼(안 답한 건수)
const CH_GROUPS = [
  ["", "전체", null],
  ["kakao", "카톡", ["kakao"]],
  ["npay", "네이버페이", ["npay"]],
  ["naver", "톡톡", ["naver"]],
  ["cafe24", "카페24 게시판", ["cafe24_qna", "cafe24_consult"]],
  ["review", "리뷰", ["cafe24_review"]], // 11/17 세원 "리뷰도 중요하게" — 문의와 섞지 않게 '전체'에서 빼고 여기서만

  ["insta", "인스타", ["insta"]],
  ["etc", "기타", ["phone", "etc"]],
];
const inGroup = (x, g) => (!g ? x.channel !== "cafe24_review" : (CH_GROUPS.find(([k]) => k === g)?.[2] || []).includes(x.channel));

const FIELD = "w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-rose-600 focus:ring-2 focus:ring-rose-100";

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const t = document.createElement("textarea");
      t.value = text;
      t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand("copy");
      t.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

async function draftApi(body) {
  const r = await fetch("/api/cs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "draft", effort: "low", ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `초안을 만들지 못했어요 (${r.status})`);
  return j;
}

/** 초안 결과 → 문의 칸 (빈칸에 적어 둔 값은 같은 빈칸이면 이어 쓴다) */
function applyDraft(x, r) {
  const fills = Object.fromEntries(Object.entries(x.fills || {}).filter(([k]) => (r.blanks || []).some((b) => b.key === k)));
  return {
    ...x,
    type: r.type || x.type,
    summary: r.summary || x.summary,
    customer: x.customer || r.customer || "",
    message: x.message || r.message || "",
    product: x.product?.name || x.product?.url || !r.product ? x.product : { ...(x.product || {}), name: r.product },
    orderNo: x.orderNo || r.orderNo || "",
    caution: r.caution || "",
    check: r.check || [],
    blanks: r.blanks || [],
    fills,
    dups: [],
    // 11/17 손님 말이 감사·맞장구뿐이면 AI 가 closing — 작은 카드(답 안 하고 넘기기 / 짧은 답)
    closing: r.closing ? { text: lastThem(x), at: new Date().toISOString(), by: "ai" } : null,
    draft: r.draft || "",
    aiDraft: r.draft || "", // 11/10 고친 것 학습 — 세원이 고친 뒤 보낸 글과 비교
    confirmed: false,
    status: "ready",
    error: "",
    cost: (x.cost || 0) + (r._cost?.won || 0),
    draftedAt: new Date().toISOString(),
  };
}

const lastThem = (x) => (threadOf(x).filter((m) => m.from === "them").slice(-1)[0]?.text || "").slice(0, 120);
const requestOf = (x, tpl, extra = {}, stock = null, learn = null, inbound = null, voice = null, answers = null) => ({
  channel: x.channel,
  customer: x.customer,
  title: x.title,
  text: x.message,
  at: x.at,
  product: x.product?.url ? { url: x.product.url } : x.product?.name ? { name: x.product.name } : undefined,
  order: x.order,
  stock: stockFor(stock, inbound, orderLines(x), [x.product?.name]).text || undefined, // 11/11 넥스트팩 재고 + 입고 예정(상품의 모든 옵션) — 빈칸 없이 바로 답하게
  templates: tpl,
  examples: pickExamples(learn, x), // 세원이 예전에 고친 초안 → 고친 글 (같은 유형 먼저)
  voice: voiceFor(voice, x), // 11/17 세원·지원이 채널에서 실제로 보낸 말 — 말투·길이를 따라 쓰게
  answers: answersFor(answers, x), // 11/17 같은 상품에 전에 보낸 답 — 실측·늘어남 같은 사실을 빈칸 대신 다시 쓰게
  type: x.type || undefined, // 세원이 고른 '답변 유형' — 그 틀대로
  eta: etaText(inbound, stock, orderLines(x)) || undefined, // 11/10 옵션별 출고 가능(거래처 입고 예정 + 재고) — 부분 배송 안내
  rating: x.rating || undefined, // 11/17 리뷰 별점
  naverpay: x.ext?.naverpay || undefined,
  replied: threadOf(x).some((m) => m.from === "us" && m.who !== "자동") || undefined, // 11/11 세원 "이미 답변을 했던 상태면 인삿말은 생략" — 카톡·톡톡 자동 인사·부재중은 답으로 안 침
  ...extra,
});

/** 데이터 — 문의 · 답변 틀 · 사무실 PC 상태. 화면이 떠 있는 동안 PC 상태를 15초마다 보고, PC 가 문의를 바꿨으면 다시 읽는다 */
function useCs(online) {
  const [inbox, setInbox] = useState([]);
  const [tpl, setTpl] = useState(() => withDefaults(null));
  const [worker, setWorker] = useState(null);
  const [stock, setStock] = useState(null);
  const [learn, setLearn] = useState(null);
  const [voice, setVoice] = useState(null); // 11/17 말투 모음(settings cs_voice)
  const [answers, setAnswers] = useState(null); // 11/17 같은 상품에 전에 보낸 답(settings cs_answers)
  const [inbound, setInbound] = useState(null);
  const [npay, setNpay] = useState(null); // 11/11 지연 안내 기록(네이버 발송지연·지연 문자) — 문의 카드에 '지연 안내 보냄'
  const [sms, setSms] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const lastInbox = useRef("");

  // 12/21 세원 "보낼 목록에 넣기 했는데 막 다시 돌아오고 막 다시 넘어가고" — 고친 것
  //   예전엔 ① 다시 읽기 네 갈래(4초 확인·방송·15초 PC 확인·탭 다시 보기)가 서로 겹쳐 cs_inbox(약 600KB)를 따로 받았고,
  //   ② 내 저장(보낼 목록에 넣기)보다 먼저 보낸 읽기의 답이 늦게 오면 그 예전 목록(답할 문의)으로 화면을 통째로 덮었다.
  //   ③ 저장이 두 개 겹치면(빈칸 0.6초 미룬 저장 + 보낼 목록에 넣기) 먼저 끝난 쪽의 목록이 아직 안 쓴 쪽을 되돌렸다.
  //   → 읽기는 loadLatest 로 합치고 늦게 온 답(older)은 버린다 · 읽는 동안 내 저장이 끝났으면 그 답은 버리고 한 번 더 읽는다 ·
  //     서버에 쓰는 중인 줄(pend)은 어떤 목록이 와도 내가 고친 값을 그 위에 얹어 보여 준다(쓰기가 끝나면 뺀다)
  const pend = useRef(new Map()); // id → { patch, seq, gone, isNew }
  const seqNo = useRef(0);
  const epoch = useRef(0); // 내 저장이 끝날 때마다 +1
  const overlay = useCallback((items) => {
    const list = items || [];
    if (!pend.current.size) return list;
    const ids = new Set();
    const out = [];
    for (const y of list) {
      ids.add(y.id);
      const p = pend.current.get(y.id);
      if (p?.gone) continue;
      out.push(p ? { ...y, ...p.patch } : y);
    }
    const fresh = [];
    for (const [id, p] of pend.current) if (!ids.has(id) && !p.gone && p.isNew) fresh.push({ id, ...p.patch });
    return fresh.length ? [...fresh, ...out] : out;
  }, []);

  const readInbox = useCallback(async () => {
    for (let round = 0; round < 3; round++) {
      const e0 = epoch.current;
      const r = await loadLatest("cs_inbox", online);
      if (r.skip || r.older) return;
      // 읽는 사이에 내 저장이 끝났다 — 이 답은 저장 전 목록일 수 있어 버리고, 저장 뒤로 한 번 더 읽는다(PC 가 그사이 쓴 것을 놓치지 않게)
      if (epoch.current !== e0) continue;
      setInbox(overlay(r.value?.items));
      setLoaded(true);
      return;
    }
  }, [online, overlay]);
  const loadInbox = useCallback(() => readInbox(), [readInbox]);

  /** cs_inbox 쓰기 하나 — rows = [{ id, patch, gone?, isNew? }] 는 쓰는 동안 화면에 얹어 둘 것, change = 서버 값을 바꾸는 함수 */
  const writeInbox = useCallback(
    async (rows, change) => {
      const my = ++seqNo.current;
      for (const r of rows) {
        const prev = pend.current.get(r.id);
        pend.current.set(r.id, { patch: { ...(prev && !prev.gone ? prev.patch : {}), ...(r.patch || {}) }, gone: !!r.gone, isNew: !!(r.isNew || prev?.isNew), seq: my });
      }
      setInbox((l) => overlay(l));
      const done = () => {
        for (const r of rows) if (pend.current.get(r.id)?.seq === my) pend.current.delete(r.id);
        epoch.current++;
      };
      let next;
      try {
        next = await changeKey("cs_inbox", online, change);
      } catch (e) {
        done();
        readInbox().catch(() => {}); // 못 썼으면 서버 것으로 맞춘다
        throw e;
      }
      done();
      setInbox(overlay(next.items));
      return next;
    },
    [online, overlay, readInbox],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [v, t] = await Promise.all([loadKey("cs_inbox", online), loadKey("cs_templates", online, null)]);
        if (!alive) return;
        loadKey("stock", online, null).then((x) => alive && setStock(x)).catch(() => {});
        loadKey("cs_learn", online, { items: [] }).then((x) => alive && setLearn(x)).catch(() => {});
        loadKey("cs_voice", online, { items: [] }).then((x) => alive && setVoice(x)).catch(() => {});
        loadKey("cs_answers", online, { items: [] }).then((x) => alive && setAnswers(x)).catch(() => {});
        loadKey("inbound_eta", online, { items: [] }).then((x) => alive && setInbound(x)).catch(() => {});
        loadKey("npay_delay", online, { items: [] }).then((x) => alive && setNpay(x)).catch(() => {});
        loadKey("delay_sms", online, { items: [] }).then((x) => alive && setSms(x)).catch(() => {});
        setTpl(withDefaults(t));
        // 한 번도 저장 안 했으면 기본 틀을 저장해 둔다 — 사무실 PC 가 카페24 문의 초안을 쓸 때 이걸 읽는다
        if (!t) changeKey("cs_templates", online, () => withDefaults(null), null).catch(() => {});
        // 처리 끝난 지 7일 넘은 것은 달마다 따로(목록을 가볍게)
        const old = staleDone(v.items);
        if (old.length) {
          const byKey = {};
          for (const x of old) (byKey[archiveKey(x.doneAt || x.sentAt || x.createdAt)] ||= []).push(x);
          for (const [k, list] of Object.entries(byKey)) await changeKey(k, online, (a) => ({ ...a, items: [...list, ...(a.items || []).filter((y) => !list.some((z) => z.id === y.id))] }));
          const ids = new Set(old.map((x) => x.id));
          const next = await changeKey("cs_inbox", online, (a) => ({ ...a, items: (a.items || []).filter((y) => !ids.has(y.id)) }));
          if (alive) setInbox(overlay(next.items));
        } else setInbox(overlay(v.items));
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [online, overlay]);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const w = await loadKey("cs_worker", online, {});
        if (!alive) return;
        setWorker(w);
        if (w.inboxAt && w.inboxAt !== lastInbox.current) {
          if (lastInbox.current) loadInbox();
          lastInbox.current = w.inboxAt;
        }
      } catch {
        /* 다음에 */
      }
    };
    tick();
    const offTick = pollEvery(tick, 15000);
    // 문의 전체(0.8MB)라 20초에 한 번 — 그 사이 바뀐 건 아래 watchKeys 가 4초 안에 (12/23)
    const back = onReturn(() => (tick(), loadInbox()), 20000);
    // 11/17 세원 "최신화가 바로바로" — 다른 ERP 화면(지원·폰)이 고친 문의도 바로: 방송 + 화면이 보일 때 4초마다 updated_at 만
    const off1 = onSettingsChange((k) => k === "cs_inbox" && loadInbox());
    const off2 = watchKeys(["cs_inbox"], () => loadInbox(), 4000);
    return () => {
      alive = false;
      offTick();
      back();
      off1();
      off2();
    };
  }, [online, loadInbox]);

  const saveItem = useCallback((item) => writeInbox([{ id: item.id, patch: item, isNew: true }], upsert(item)).then(() => {}), [writeInbox]);
  const dropItem = useCallback((id) => writeInbox([{ id, gone: true }], remove(id)).then(() => {}), [writeInbox]);
  const saveTpl = useCallback(
    async (t) => {
      setTpl(withDefaults(t));
      await changeKey("cs_templates", online, () => t, null);
    },
    [online],
  );
  const enqueue = useCallback(
    (job) =>
      changeKey("cs_queue", online, (v) => ({
        ...v,
        items: [...(v.items || []).filter((j) => !(j.id === job.id && j.kind === job.kind)), { ...job, at: new Date().toISOString() }],
      })),
    [online],
  );
  /** [한꺼번에 보내기] — 고른 문의를 한 번에 '보내는 중'으로 바꾸고 사무실 PC 일감에 넣는다(문의 목록·일감 목록 한 번씩만 쓴다) */
  const bulkSend = useCallback(
    async (ids) => {
      const set = new Set(ids);
      const at = new Date().toISOString();
      const patch = { status: "sending", sendAskedAt: at, error: "" };
      await writeInbox(
        ids.map((id) => ({ id, patch })),
        (v) => ({ ...v, items: (v.items || []).map((y) => (set.has(y.id) && y.status === "approved" ? { ...y, ...patch } : y)) }),
      );
      await changeKey("cs_queue", online, (v) => ({
        ...v,
        items: [...(v.items || []).filter((j) => !(j.kind === "send" && set.has(j.id))), ...ids.map((id) => ({ id, kind: "send", at }))],
      }));
    },
    [online, writeInbox],
  );
  /** 고친 것 학습 한 줄 저장 (AI 초안과 보낸 글이 다를 때만) */
  const learnFrom = useCallback(
    async (x, text) => {
      const row = learnRow(x, text);
      if (!row) return;
      const next = await changeKey("cs_learn", online, (v) => ({ ...v, items: [row, ...(v.items || []).filter((l) => !l.id.startsWith(`${x.id}-`))].slice(0, LEARN_MAX) })).catch(() => null);
      if (next) setLearn(next);
    },
    [online],
  );
  /** 11/17 보내거나 복사해서 처리한 답 → 같은 상품 다음 문의 초안에 (settings cs_answers) */
  const rememberAnswer = useCallback(
    async (x, text) => {
      const row = answerRow(x, text);
      if (!row) return;
      const next = await changeKey("cs_answers", online, (v) => ({ ...v, items: [row, ...(v.items || []).filter((r) => r.id !== row.id)].slice(0, ANSWERS_MAX) })).catch(() => null);
      if (next) setAnswers(next);
    },
    [online],
  );
  /** 11/17 짧은 답 칩을 고른 횟수 — 많이 고른 게 맨 앞 (settings cs_voice.closers) */
  const countCloser = useCallback(
    async (text) => {
      const next = await changeKey("cs_voice", online, (v) => ({ ...v, closers: { ...(v.closers || {}), [text]: ((v.closers || {})[text] || 0) + 1 } })).catch(() => null);
      if (next) setVoice(next);
    },
    [online],
  );
  /** 11/17 짧은 답 한 번에 — 그 문의만 '보낼 목록' + 바로 [보내기] (세원 버튼 한 번) */
  const quickSend = useCallback(
    async (x, text) => {
      const at = new Date().toISOString();
      const patch = { status: "sending", final: text, draft: text, blanks: [], fills: {}, confirmed: true, approvedAt: at, sendAskedAt: at, error: "" };
      await writeInbox([{ id: x.id, patch }], (v) => ({ ...v, items: (v.items || []).map((y) => (y.id === x.id && !["sent", "sending"].includes(y.status) ? { ...y, ...patch } : y)) }));
      await changeKey("cs_queue", online, (v) => ({ ...v, items: [...(v.items || []).filter((j) => !(j.kind === "send" && j.id === x.id)), { id: x.id, kind: "send", at }] }));
    },
    [online, writeInbox],
  );
  /** 11/17 마무리 인사만 온 문의 여러 건 — 답 안 하고 처리 완료로 한 번에 */
  const skipMany = useCallback(
    async (ids) => {
      const set = new Set(ids);
      const at = new Date().toISOString();
      const patch = (y) => ({ ...y, status: "done", doneAt: at, final: "", basis: ((y.basis || "") + " · 마무리 인사 — 답 안 함").replace(/^ · /, "") });
      const cur = new Map(inbox.map((y) => [y.id, y]));
      await writeInbox(
        ids.map((id) => {
          const p = patch(cur.get(id) || {});
          return { id, patch: { status: p.status, doneAt: p.doneAt, final: p.final, basis: p.basis } };
        }),
        (v) => ({ ...v, items: (v.items || []).map((y) => (set.has(y.id) && ["new", "drafting", "ready", "error"].includes(y.status || "new") ? patch(y) : y)) }),
      );
    },
    [writeInbox, inbox],
  );
  return { online, inbox, tpl, worker, stock, learn, voice, answers, inbound, npay, sms, loaded, loadInbox, saveItem, dropItem, saveTpl, enqueue, bulkSend, learnFrom, rememberAnswer, countCloser, quickSend, skipMany };
}

function ChannelBadge({ k, className = "" }) {
  const c = channelOf(k);
  return <span className={"inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset " + c.tone + " " + className}>{c.short}</span>;
}
function StatusChip({ s }) {
  const st = STATUS[s || "new"] || STATUS.new;
  return <span className={"shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold " + st.tone}>{st.label}</span>;
}

// 11/11 세원 "합쳐줘" — 일 › CS 관리 = [문의 답하기] [먼저 연락(배송지연)] [입고 예정]. 같은 손님 기록을 잇는다(lib/cs recentReplies·repliedTo·delaysFor).
// ⚠ 세원: "지연 칸은 남겨둬야 된다" — 먼저 연락 탭에 네이버 발송지연 처리 + 지연 문자 그대로(DelayPage part="delay").
// 11/20 '먼저 연락' 탭 → '늦는 주문'(lib/late.js): 맨 위에 주문마다 한 줄 표(LateOrders) + 그 아래 네이버 발송지연·지연 문자 칸 그대로. 열쇠 "delay" 는 그대로(주문내역 '먼저 연락' 단추·기기 기억).
const SECTIONS = [
  ["inbox", "문의 답하기"],
  ["delay", "늦는 주문"],
  ["inbound", "입고 예정"],
  ["returns", "반품·교환"], // 11/24 방향성 창 전달 — 반품·교환 자동화 1단계(ReturnsBoard, lib/returns.js)
  ["reviews", "리뷰 적립금"], // 12/8 방향성 창 전달 — 리뷰 적립금 반자동(ReviewRewards, lib/reviewRewards.js · PC review_reward.py)
];
const SECTION_KEY = "poclo_cs_section";
export default function CsPage({ online, products = [], part = "", tx = [], vendors = [] }) {
  const D = useCs(online);
  const [sec, setSec] = useState(() => {
    if (part) return part;
    try {
      return localStorage.getItem(SECTION_KEY) || "inbox";
    } catch {
      return "inbox";
    }
  });
  const pick = (k) => {
    setSec(k);
    try {
      localStorage.setItem(SECTION_KEY, k);
    } catch {
      /* 무시 */
    }
  };
  const [now] = useState(() => Date.now());
  const replies = useMemo(() => recentReplies(D.inbox, now), [D.inbox, now]);
  const replied = useCallback((row) => repliedTo(replies, row), [replies]);
  const todo = D.inbox.filter((x) => inTab(x, "todo")).length;
  // 늦는 주문에서 '카드 보기' · '문의 카드에 초안으로' → 문의 답하기 탭의 그 카드
  const [focus, setFocus] = useState(null);
  const openCard = useCallback((id) => {
    if (!id) return;
    setSec("inbox");
    setFocus({ id, n: Date.now() });
  }, []);
  return (
    <div className="space-y-4">
      <OpsBanner online={online} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl font-bold text-stone-900">CS 관리</h2>
        <nav className="flex max-w-full flex-wrap gap-1 rounded-xl bg-stone-100 p-1" aria-label="CS 관리 갈래">
          {SECTIONS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => pick(k)} className={"shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors " + (sec === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800")}>
              {label}
              {k === "inbox" && todo > 0 && <span className="ml-1 rounded-full bg-rose-600 px-1.5 text-[10px] text-white">{todo}</span>}
            </button>
          ))}
        </nav>
      </div>
      <CancelBatch online={online} D={D} />
      {sec === "inbox" ? (
        <CsInbox products={products} D={D} online={online} focus={focus} />
      ) : sec === "reviews" ? (
        <ReviewRewards online={online} />
      ) : sec === "returns" ? (
        <>
          <NpayReturns online={online} />
          <ReturnsBoard online={online} />
        </>
      ) : (
        <>
          {sec === "delay" && <LateOrders online={online} inbox={D.inbox} saveCard={D.saveItem} openCard={openCard} tx={tx} vendors={vendors} />}
          {sec === "delay" && <p className="pt-2 text-sm text-stone-500">아래는 예전 '먼저 연락' 칸 그대로 — 네이버페이 발송지연 처리 · 카페24 지연 문자(세원 "지연 칸은 남겨둬야 된다").</p>}
          <DelayPage online={online} part={sec} replied={replied} tx={tx} vendors={vendors} />
        </>
      )}
    </div>
  );
}

function CsInbox({ products = [], D, online, focus = null }) {
  const [tab, setTab] = useState(() => {
    try {
      return localStorage.getItem("poclo_cs_tab") || "todo";
    } catch {
      return "todo";
    }
  });
  const [q, setQ] = useState("");
  const [ch, setCh] = useState("");
  const [sel, setSel] = useState(() => focus?.id || null);
  // 늦는 주문에서 '카드 보기'로 들어오면 그 카드를 연다(어느 탭이든 보이게 '전체'로)
  useEffect(() => {
    if (!focus?.id) return;
    setSel(focus.id);
    setTab("all");
    setCh("");
  }, [focus]);
  const [adding, setAdding] = useState(null); // {images?:[dataURL]} — 문의 붙여넣기 창
  const [tplOpen, setTplOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [wide, setWide] = useState(() => window.matchMedia?.("(min-width: 1024px)").matches ?? true);
  useEffect(() => {
    const mq = window.matchMedia?.("(min-width: 1024px)");
    if (!mq) return;
    const f = () => setWide(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  const pickTab = (t) => {
    setTab(t);
    try {
      localStorage.setItem("poclo_cs_tab", t);
    } catch {
      /* 무시 */
    }
  };

  // 캡처를 화면 아무 데나 Ctrl+V · 끌어다 놓기 → 문의 붙여넣기 창
  useEffect(() => {
    const onPaste = async (e) => {
      if (adding || tplOpen || e.target.closest?.("input, textarea, select, [contenteditable=true]")) return;
      const c = clipImages(e.clipboardData);
      const text = e.clipboardData?.getData("text/plain") || "";
      if (!c.files.length && !c.urls.length && !text.trim()) return;
      e.preventDefault();
      const files = await filesOf(c);
      const images = await Promise.all(files.slice(0, 4).map((f) => shrink(f).catch(() => null)));
      setAdding({ images: images.filter(Boolean), text: files.length ? "" : text });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [adding, tplOpen]);

  // 지금 시각 — 30초마다 (PC 켜짐 판단·'몇 분 전')
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  const today = new Date(now).toDateString();
  const counts = useMemo(
    () => ({
      todo: D.inbox.filter((x) => inTab(x, "todo") && !isReview(x)).length, // 리뷰는 '리뷰' 칩에서 따로 센다
      approved: D.inbox.filter((x) => inTab(x, "approved")).length,
      doneToday: D.inbox.filter((x) => inTab(x, "done") && new Date(x.doneAt || x.sentAt || 0).toDateString() === today).length,
    }),
    [D.inbox, today],
  );
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    return D.inbox
      .filter((x) => inTab(x, tab) && inGroup(x, ch))
      .filter((x) => !w || [x.customer, x.summary, x.title, x.message, x.product?.name, x.orderNo, x.type].join(" ").toLowerCase().includes(w))
      .sort((a, b) => String(b.at || b.createdAt).localeCompare(String(a.at || a.createdAt)));
  }, [D.inbox, tab, ch, q]);
  const current = D.inbox.find((x) => x.id === sel) || (wide ? shown[0] : null) || null;
  const places = usePlaces(D.inbox, online);

  const w = D.worker || {};
  const pcOn = w.at && now - new Date(w.at).getTime() < 3 * 60000;
  const c24 = w.channels?.cafe24 || null;
  const needsScope = c24 && !c24.ok && /권한|scope/i.test(c24.msg || "");
  // 보낼 목록 — 채널이 지금 되는 것(PC 가 ok 라고 적은 것)만 [한꺼번에 보내기]에 들어간다
  const approvedList = D.inbox.filter((x) => x.status === "approved" && canSend(x.channel));
  const sendReady = approvedList.filter((x) => pcState(w, x.channel)?.ok);
  const sendBlocked = approvedList.filter((x) => !pcState(w, x.channel)?.ok);
  const closingList = D.inbox.filter((x) => inTab(x, "todo") && closingOf(x, threadOf(x)));
  const sendAll = async () => {
    if (!sendReady.length) return;
    const byCh = {};
    for (const x of sendReady) byCh[channelOf(x.channel).label] = (byCh[channelOf(x.channel).label] || 0) + 1;
    const lines = Object.entries(byCh).map(([k, n]) => `${k} ${n}건`).join(" · ") + (sendReady.some((x) => x.channel === "kakao") ? `\n(카톡은 ${kakaoWait(w.channels?.kakao?.next)})` : "");
    if (!window.confirm(`${sendReady.length}건을 보낼까요?
${lines}

보내면 손님에게 바로 가요.`)) return;
    await D.bulkSend(sendReady.map((x) => x.id));
    setMsg(pcOn ? `${sendReady.length}건을 사무실 PC에 맡겼어요 — 한 건씩 차례로 보내요.` : `${sendReady.length}건을 맡겼어요 — 사무실 PC가 켜지면 보내요.`);
  };

  const collectNow = async () => {
    await D.enqueue({ id: "collect", kind: "collect" });
    setMsg(pcOn ? "사무실 PC 에 '지금 모으기'를 맡겼어요 — 1분 안에 들어와요." : "사무실 PC 가 꺼져 있어요 — 켜지면 모아요.");
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-stone-500">흩어진 문의를 한곳에 모으고, 초안은 AI가 — 확인하고 고친 다음 [한꺼번에 보내기] 한 번으로.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setTplOpen(true)} className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:border-stone-400">
            <Settings2 size={15} /> 답변 틀
          </button>
          <button type="button" onClick={collectNow} title="카페24 게시판 · 네이버페이 문의 · 카톡 채널 · 톡톡을 지금 모아요(연결된 곳만)" className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:border-stone-400">
            <RefreshCw size={15} /> 지금 모으기
          </button>
          <button type="button" onClick={() => setAdding({})} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-800">
            <Plus size={16} /> 문의 붙여넣기
          </button>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="답할 문의" value={counts.todo} sub="초안 확인하고 보내 주세요" tone={counts.todo ? "text-rose-700" : "text-stone-900"} onClick={() => pickTab("todo")} />
        <Stat label="보낼 준비" value={counts.approved} sub="확인 끝 · [한꺼번에 보내기] 기다리는 중" onClick={() => pickTab("approved")} />
        <Stat label="오늘 처리" value={counts.doneToday} sub="보냈거나 처리 완료" onClick={() => pickTab("done")} />
        <div className="rounded-2xl border border-stone-200 bg-white p-3">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            사무실 PC가 모으고 보내는 곳 <span className={pcOn ? "text-emerald-600" : "text-stone-400"}>{pcOn ? "PC 켜짐" : "PC 꺼짐"}</span>
          </div>
          <ul className="mt-1 space-y-0.5 text-[11px]">
            {PC_CHANNELS.map(([k, label]) => {
              const st = (w.channels || {})[k];
              return (
                <li key={k} className="flex items-center gap-1.5" title={st?.msg || ""}>
                  <span className={"h-1.5 w-1.5 shrink-0 rounded-full " + (pcOn && st?.ok ? "bg-emerald-500" : st && !st.ok ? "bg-amber-400" : "bg-stone-300")} />
                  <span className="font-medium text-stone-700">{label}</span>
                  <span className="truncate text-stone-400">{!st ? "준비 중" : st.ok ? `됨${st.at ? ` · ${when(st.at)}` : ""}` : st.msg || "확인 필요"}</span>
                </li>
              );
            })}
          </ul>
          <NotifyToggle online={online} last={w.notify} />
        </div>
      </section>

      {needsScope && <ScopeHelp msg={c24.msg} />}
      {c24 && !c24.ok && !needsScope && (
        <p className="flex items-start gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle size={14} className="mt-px shrink-0" /> 카페24 문의를 못 모았어요: {c24.msg}
        </p>
      )}
      {msg && (
        <p className="flex items-center justify-between gap-2 rounded-xl bg-stone-100 px-3 py-2 text-xs text-stone-700">
          {msg}
          <button type="button" onClick={() => setMsg("")} aria-label="닫기" className="text-stone-400 hover:text-stone-700">
            <X size={14} />
          </button>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1 text-sm">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => pickTab(k)} className={"rounded-lg px-3 py-1.5 font-medium " + (tab === k ? "bg-white text-stone-900 shadow-sm" : "text-stone-500")}>
              {label}
              {k === "todo" && counts.todo > 0 && <span className="ml-1 text-rose-700">{counts.todo}</span>}
              {k === "approved" && counts.approved > 0 && <span className="ml-1 text-sky-700">{counts.approved}</span>}
            </button>
          ))}
        </div>
        <span className="relative min-w-40 flex-1">
          <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-stone-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="고객·상품·문의 내용 찾기" className="w-full rounded-xl border border-stone-200 bg-white py-2 pr-3 pl-8 text-sm outline-none focus:border-rose-600" />
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {CH_GROUPS.map(([k, label]) => {
          const n = D.inbox.filter((x) => inTab(x, "todo") && inGroup(x, k)).length;
          return (
            <button key={k || "all"} type="button" onClick={() => setCh(k)} className={"flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold " + (ch === k ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-600 hover:border-rose-300")}>
              {label}
              {n > 0 && <span className={"rounded-full px-1.5 text-[10px] tabular-nums " + (ch === k ? "bg-white/25" : "bg-rose-100 text-rose-700")}>{n}</span>}
            </button>
          );
        })}
      </div>

      {tab === "todo" && closingList.length > 0 && (
        <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3">
          <div className="min-w-0 flex-1 text-sm text-emerald-950">
            <b>마무리 인사만 온 문의 {closingList.length}건</b>
            <span className="ml-2 text-xs text-emerald-800">{closingList.map((x) => x.customer || "고객").join(" · ")} — 감사·맞장구라 답 안 해도 돼요</span>
          </div>
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm(`마무리 인사만 온 ${closingList.length}건을 답 안 하고 '처리 완료'로 옮길까요?`)) return;
              await D.skipMany(closingList.map((x) => x.id));
              setMsg(`${closingList.length}건을 답 안 하고 넘겼어요.`);
            }}
            className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            전부 답 안 하고 넘기기
          </button>
        </section>
      )}
      {/* 12/3 카톡 멈춤은 맨 위 빨간 줄(OpsBanner — 카톡 채널 … [새로고침])로만. 여기 따로 있던 '카톡 다시 켜기' 줄은 같은 일을 해서 없앰 */}
      {tab === "approved" && approvedList.length > 0 && (
        <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-3">
          <div className="min-w-0 flex-1 text-sm text-sky-950">
            <b>보낼 목록 {approvedList.length}건</b>
            <span className="ml-2 text-xs text-sky-800">
              {CHANNELS.filter((c) => approvedList.some((x) => x.channel === c.k))
                .map((c) => `${c.short} ${approvedList.filter((x) => x.channel === c.k).length}`)
                .join(" · ")}
            </span>
            {sendBlocked.length > 0 && (
              <p className="mt-0.5 text-[11px] text-amber-800">
                {sendBlocked.length}건은 아직 못 보내요 — {[...new Set(sendBlocked.map((x) => channelOf(x.channel).label))].join(" · ")} 연결(로그인·권한)이 먼저예요. 위 '사무실 PC가 모으고 보내는 곳'을 봐 주세요.
              </p>
            )}
          </div>
          <button type="button" onClick={sendAll} disabled={!sendReady.length} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-stone-300">
            <Send size={15} /> 한꺼번에 보내기 {sendReady.length}건
          </button>
        </section>
      )}

      {!D.loaded ? (
        <div className="flex items-center gap-2 py-12 text-sm text-stone-400">
          <Loader2 size={16} className="animate-spin" /> 문의를 불러오는 중…
        </div>
      ) : D.inbox.length === 0 ? (
        <Empty onAdd={() => setAdding({})} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <ul className="space-y-2 lg:max-h-[calc(100vh-300px)] lg:overflow-y-auto lg:pr-1">
            {shown.length === 0 && <li className="rounded-2xl border border-dashed border-stone-300 px-4 py-10 text-center text-sm text-stone-400">여기에는 문의가 없어요.</li>}
            {shown.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => setSel(x.id)}
                  className={
                    "block w-full rounded-2xl border bg-white p-3 text-left transition-colors " +
                    (current?.id === x.id && wide ? "border-rose-300 ring-2 ring-rose-100" : "border-stone-200 hover:border-stone-300")
                  }
                >
                  {/* 11/11 세원 "왼쪽에 이렇게 뜨는 거 확 줄여 — 성함, 주문번호, 마지막 상담 날짜 같이 중요한 것만" → 두 줄. 대화 전문은 오른쪽 말풍선에서만 */}
                  <span className="flex items-center gap-1.5">
                    <ChannelBadge k={x.channel} />
                    {(x.urgent || /^🔥/.test(x.caution || "")) && <span title="급함" className="text-xs leading-none">🔥</span>}
                    <span className="min-w-0 truncate text-sm font-semibold text-stone-900">{x.customer || "고객"}</span>
                    <StatusChip s={x.status} />
                    {npayLate(x) > 0 && <span title="네이버페이는 24시간 안에 답해야 해요(처리율에 잡혀요)" className="shrink-0 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white">24시간 넘음</span>}
                    <span className="ml-auto shrink-0 text-[11px] text-stone-400 tabular-nums">{when(x.at || x.createdAt)}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-500">
                    {x.orderNo && <span className="shrink-0 font-mono text-stone-600">{x.orderNo}</span>}
                    {x.orderNo && <PlaceTag place={placeIn(x, x.orderNo, places)} />}
                    <span className="min-w-0 truncate">{shortGoods(x) || (x.summary || x.title || "").slice(0, 30)}</span>
                    {isReview(x) ? (
                      <span className={"ml-auto shrink-0 rounded-md px-1.5 py-0.5 font-semibold " + (reviewFlag(x) ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800")}>
                        {x.rating ? `★${x.rating}` : "리뷰"}
                        {reviewFlag(x) ? " · 확인 필요" : ""}
                      </span>
                    ) : inTab(x, "todo") && closingOf(x, threadOf(x)) ? (
                      <span className="ml-auto shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">마무리 인사</span>
                    ) : (
                      x.type && <span className="ml-auto shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 font-medium text-stone-600">{x.type}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {wide ? (
            current ? (
              <Detail key={current.id} x={current} D={D} pcOn={pcOn} onMsg={setMsg} places={places} />
            ) : (
              <div className="rounded-2xl border border-dashed border-stone-300 px-6 py-16 text-center text-sm text-stone-400">왼쪽에서 문의를 고르면 원문과 답변 초안이 여기에 떠요.</div>
            )
          ) : (
            current && (
              <Sheet onClose={() => setSel(null)} wide>
                <SheetHead title={`${current.customer || "고객"}님 문의`} onClose={() => setSel(null)} />
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                  <Detail key={current.id} x={current} D={D} pcOn={pcOn} onMsg={setMsg} places={places} bare />
                </div>
              </Sheet>
            )
          )}
        </div>
      )}

      {adding && <AddSheet init={adding} D={D} products={products} onClose={() => setAdding(null)} onAdded={(id) => (pickTab("todo"), setSel(id))} />}
      {tplOpen && <TemplateSheet tpl={D.tpl} learn={D.learn} onSave={D.saveTpl} onClose={() => setTplOpen(false)} />}
    </div>
  );
}

/** 11/11 세원 "CS가 쌓이면 10분에 한번씩 pc 알림" — 사무실 PC 가 답할 문의를 세어 윈도우 알림(9~23시). settings cs_notify {on}, 없으면 켜짐 */
function NotifyToggle({ online, last }) {
  const [on, setOn] = useState(null);
  useEffect(() => {
    let alive = true;
    loadKey("cs_notify", online, {})
      .then((v) => alive && setOn(v?.on !== false))
      .catch(() => alive && setOn(true));
    return () => {
      alive = false;
    };
  }, [online]);
  const flip = async () => {
    const next = !on;
    setOn(next);
    try {
      await changeKey("cs_notify", online, (v) => ({ ...(v || {}), on: next, at: new Date().toISOString() }));
    } catch {
      setOn(!next);
    }
  };
  if (on === null) return null;
  return (
    <button type="button" onClick={flip} className="mt-1.5 flex w-full items-center gap-1.5 rounded-lg px-1 py-0.5 text-left text-[11px] hover:bg-stone-50" title={last?.at ? `마지막 알림 ${when(last.at)} · ${last.msg || ""}` : "아직 알림 없음"}>
      <span className={"relative h-3.5 w-6 shrink-0 rounded-full transition-colors " + (on ? "bg-emerald-500" : "bg-stone-300")}>
        <span className={"absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow transition-all " + (on ? "left-3" : "left-0.5")} />
      </span>
      <span className="font-medium text-stone-700">PC 알림</span>
      <span className="truncate text-stone-400">{on ? "쌓이면 10분마다 · 9~23시" : "꺼짐"}</span>
    </button>
  );
}

function Stat({ label, value, sub, tone = "text-stone-900", onClick }) {
  return (
    <button type="button" onClick={onClick} className="rounded-2xl border border-stone-200 bg-white p-3 text-left hover:border-stone-300">
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className={"mt-0.5 text-2xl font-bold tabular-nums " + tone}>{value}</div>
      <div className="truncate text-[11px] text-stone-400">{sub}</div>
    </button>
  );
}

function Empty({ onAdd }) {
  return (
    <div className="rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-12 text-center">
      <Inbox size={28} className="mx-auto text-stone-300" />
      <p className="mt-3 text-sm font-semibold text-stone-800">아직 들어온 문의가 없어요</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-stone-500">
        카페24 게시판 · 네이버페이 문의 · 카톡 채널 · 톡톡은 사무실 PC가 모아 와요(연결된 곳부터). 인스타 DM 이나 아직 연결 안 된 곳은 문의를 복사하거나 캡처해서 붙여넣으면 초안이 바로 만들어져요.
      </p>
      <button type="button" onClick={onAdd} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white">
        <Plus size={15} /> 문의 붙여넣기
      </button>
    </div>
  );
}

/** 카페24 게시판 권한이 없을 때 — 세원이 한 번 해 줄 것 */
function ScopeHelp({ msg }) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
      <div className="flex items-center gap-1.5 font-semibold">
        <AlertTriangle size={15} /> 카페24 게시판 문의를 모으려면 권한을 한 번 열어 주세요
      </div>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed">
        <li>
          카페24 개발자센터(developers.cafe24.com) → 포클로 앱 → <b>권한(스코프)</b>에서 <b>게시판(커뮤니티) 읽기·쓰기</b>를 켜고 저장
        </li>
        <li>쇼핑몰 관리자에서 그 앱을 <b>다시 설치(재동의)</b> — 9/21 할인 권한을 열 때와 같아요</li>
        <li>
          사무실 PC에서 <b>1_카페24인증.bat</b> 실행 → 브라우저에서 '동의'
        </li>
      </ol>
      <p className="mt-2 text-[11px] text-amber-800/80">그다음부터 10분마다 저절로 모이고, '보내기'를 누르면 카페24에 답글이 달려요. ({msg})</p>
    </div>
  );
}

// ------------------------------------------------------------------ 채팅방 모양 · 상품 줄 (11/10 세원)

/** 주문번호 → 카페24 관리자 주문상세정보 새 창 (11/11 세원 "누르면 주문 상세정보칸 뜨게") */
function OrderLink({ no }) {
  const url = orderAdminUrl(no);
  if (!url) return <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-stone-700">주문 {no}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" title="카페24 주문 상세 (새 창)" className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-1.5 py-0.5 font-mono text-stone-700 hover:bg-rose-50 hover:text-rose-800">
      주문 {no} <ExternalLink size={10} />
    </a>
  );
}
/** 1/1 세원 "주문 번호 옆에 네이버페이 주문건이면 네이버페이, 카페24면 카페24라구 남겨줘" — 경로를 모르면 안 띄운다(틀린 표시보다 낫다) */
const PLACE_TONE = { 네이버페이: "bg-emerald-100 text-emerald-800", 톡체크아웃: "bg-yellow-100 text-yellow-800", 카페24: "bg-sky-100 text-sky-800" };
function PlaceTag({ place }) {
  if (!place) return null;
  const k = placeOf(place);
  return <span title="주문이 들어온 곳" className={"shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold " + PLACE_TONE[k]}>{k}</span>;
}
/** 그 주문의 경로 — PC 가 카드에 적어 둔 것(places) → 취소·반품 확인 때 읽은 것 → 주문 목록에서 찾은 것(usePlaces) */
const placeIn = (x, no, map) =>
  x?.places?.[no] || (x?.returnInfo?.orderNo === no && x.returnInfo.place) || (x?.cancelInfo?.orderNo === no && x.cancelInfo.place) || map?.[no] || "";
const orderNos = (x) => [x?.orderNo, ...(x?.order?.orders || []).map((o) => o.id)].filter((n) => /^\d{8}-\d{7}$/.test(n || ""));
/** PC 가 아직 경로를 안 적은 카드가 있을 때만 주문 목록을 작은 것부터 한 번 읽어 채운다 */
function usePlaces(list, online) {
  const [map, setMap] = useState({});
  const tried = useRef(new Set());
  const miss = [...new Set(list.flatMap((x) => orderNos(x).filter((n) => !placeIn(x, n))))].sort().join(",");
  useEffect(() => {
    const need = new Set(miss.split(",").filter((n) => n && !tried.current.has(n)));
    if (!need.size) return;
    need.forEach((n) => tried.current.add(n));
    (async () => {
      for (const [key, col] of [["orders_track_live", "id"], ["returns_live", "order"], ["orders_track", "id"]]) {
        if (!need.size) break;
        const rows = (await loadKey(key, online, { rows: [] }).catch(() => null))?.rows || [];
        const got = Object.fromEntries(rows.filter((r) => need.has(r[col]) && r.place).map((r) => [r[col], r.place]));
        Object.keys(got).forEach((n) => need.delete(n));
        if (Object.keys(got).length) setMap((m) => ({ ...m, ...got }));
      }
    })();
  }, [miss, online]);
  return map;
}
const cleanName = (n) => String(n || "").replace(/^\s*(\[[^\]]*\]\s*)+/, "").replace(/\s*\(\d+\s*colou?r\)\s*$/i, "").trim();
/** 11/11 '재고 ○시 기준' — 초안은 넥스트팩 현재고 + 입고 예정으로 쓴다. 6시간 넘으면 노랗게 */
function StockAt({ stock }) {
  const [now] = useState(() => Date.now());
  const at = stock?.nextpack?.at;
  if (!at) return <span className="ml-auto rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">재고 정보 없음 — 입고 예정 표로만 써요</span>;
  const t = new Date(at);
  const hrs = (now - t.getTime()) / 3600000;
  const label = `재고 ${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")} 기준`;
  return (
    <span title="초안은 넥스트팩 현재고 + 거래처 입고 예정 표로 써요(출고는 넥스트팩에서만)" className={"ml-auto rounded-full px-2 py-0.5 text-[11px] " + (hrs >= 6 ? "bg-amber-100 font-semibold text-amber-900" : "bg-stone-100 text-stone-500")}>
      {label}
      {hrs >= 6 && ` · ${Math.floor(hrs)}시간 전`}
    </span>
  );
}
/** 목록 카드용 상품 짧게 — '테디 아이보리 +1' (고유네임 + 옵션, 상품이 더 있으면 +N) */
function shortGoods(x) {
  const ls = orderLines(x);
  if (!ls.length) return x.product?.name ? cleanName(x.product.name).split(/\s+/)[0] : "";
  const first = `${cleanName(ls[0].name).split(/\s+/)[0]} ${String(ls[0].option || "").replace(/^색상=/, "")}`.trim();
  return ls.length > 1 ? `${first} +${ls.length - 1}` : first;
}
/** 주문 상품 줄 [{name, option, qty}] — 새 문의는 lines(문의 또는 주문마다), 예전 문의는 '이름 옵션 ×N' 글에서
 *  11/18 고침: 주문마다 lines 가 있는데 items 글('… (4color) 색상=네이비')만 읽어 옵션이 비고 '입고일 모름'이 났다(c24-6-245 투톤 네이비).
 *  옵션 글자 '색상=네이비, 사이즈=M' 은 '=' 뒤만 → '네이비, M'. */
const optClean = (o) => {
  const t = String(o || "").trim();
  return /=/.test(t) ? t.split(/\s*,\s*/).map((p) => p.replace(/^[^=]*=\s*/, "").trim()).filter(Boolean).join(", ") : t;
};
function orderLines(x) {
  const fix = (l) => ({ ...l, option: optClean(l.option) });
  if (Array.isArray(x?.lines) && x.lines.length) return x.lines.map(fix);
  const out = [];
  for (const o of x?.order?.orders || []) {
    if (Array.isArray(o.lines) && o.lines.length) {
      for (const l of o.lines) if (l?.name) out.push(fix({ orderId: o.id, ...l }));
      continue;
    }
    for (const it of [].concat(o.items || [])) {
      if (typeof it !== "string") {
        if (it?.name) out.push(fix({ orderId: o.id, ...it }));
        continue;
      }
      // '상품명 색상=네이비' · '상품명 색상=네이비, 사이즈=M ×2' — 옵션은 '=' 뒤
      const e = it.match(/^(.*?)\s+([^\s=]+=.*?)(?:\s*×\s*(\d+))?\s*$/);
      if (e) {
        out.push(fix({ orderId: o.id, name: e[1], option: e[2], qty: Number(e[3] || 1) }));
        continue;
      }
      const m = it.match(/^(.*?)(?:\s+([^\s×]+(?:\s*\+\s*[^\s×]+)?))?\s*×\s*(\d+)/);
      out.push(m ? { orderId: o.id, name: m[1], option: m[2] || "", qty: Number(m[3]) } : { orderId: o.id, name: it, option: "", qty: 1 });
    }
  }
  return out;
}
const NL = String.fromCharCode(10);
/** 대화 줄 [{from:'them'|'us', who, at, text, img}] — 새 문의는 thread, 예전 문의는 '[11/7 10:48] …' · '(11/8 23:06 지원 답: …)' 글에서 */
function threadOf(x) {
  if (Array.isArray(x?.thread) && x.thread.length) return x.thread;
  const out = [];
  for (const line of String(x?.message || "").split(NL)) {
    const us = line.match(/^\((\d+\/\d+ \d+:\d+) (\S+?) 답: (.*)\)\s*$/);
    const them = line.match(/^\[(\d+\/\d+ \d+:\d+)\]\s*(.*)$/);
    if (us) out.push({ from: "us", who: us[2], at: us[1], text: us[3] });
    else if (them) out.push({ from: "them", at: them[1], text: them[2] });
    else if (line.trim() && out.length) out[out.length - 1].text += NL + line;
    else if (line.trim()) out.push({ from: "them", at: "", text: line });
  }
  return out;
}
function ChatThread({ v }) {
  const [big, setBig] = useState(null);
  // 11/11 세원 "사진 누르면 더 크게" — 바깥을 누르거나 ESC 로 닫기
  useEffect(() => {
    if (!big) return;
    const k = (e) => e.key === "Escape" && setBig(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [big]);
  const t = threadOf(v);
  if (!t.length) return <div className="rounded-xl bg-stone-50 px-3.5 py-3 text-sm text-stone-500">(캡처에서 글을 못 읽었어요)</div>;
  return (
    <div className="space-y-2 rounded-2xl bg-sky-50/60 p-3">
      {t.map((m, i) => (
        <div key={i} className={"flex items-end gap-1.5 " + (m.from === "us" ? "flex-row-reverse" : "")}>
          <div className={"max-w-[80%] rounded-2xl px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap shadow-sm " + (m.from === "us" ? "rounded-br-md bg-amber-200/80 text-stone-900" : "rounded-bl-md bg-white text-stone-900")}>
            {m.from === "us" && m.who && <div className="mb-0.5 text-[10px] font-semibold text-stone-500">{m.who}</div>}
            {m.img && (
              <button type="button" onClick={() => setBig(m.img)} className="mb-1 block overflow-hidden rounded-lg">
                <img src={m.img} alt="손님이 보낸 사진" className="max-h-48 w-auto" />
              </button>
            )}
            {m.text}
          </div>
          <span className="shrink-0 pb-0.5 text-[10px] text-stone-400 tabular-nums">{m.at}</span>
        </div>
      ))}
      {big && (
        <button type="button" onClick={() => setBig(null)} className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/80 p-4" aria-label="닫기 (ESC)">
          <img src={big} alt="손님이 보낸 사진 크게" className="max-h-[92vh] max-w-[92vw] rounded-lg object-contain shadow-2xl" style={{ minHeight: "60vh" }} />
          <span className="absolute top-3 right-4 rounded-full bg-white/15 px-3 py-1 text-xs text-white">닫기 · ESC</span>
        </button>
      )}
    </div>
  );
}

/**
 * 11/26 세원 "취소 누르기만 하면 끝이 아니라 선불금 전체 취소까지 눌러줘야 실제로 환불이 돼"
 * ERP 취소(카페24 API)는 주문만 '취소완료'로 바꾸고 결제사 환불은 안 한다 → 사무실 PC(cs_worker.pg_check)가 10분마다
 * 카페24 환불 기록의 결제사 취소 상태를 읽어 cancelInfo.pg {status T|F|M|"", date} 로 적는다(읽기만, 환불 버튼은 사람이).
 */
function PgNote({ info }) {
  const pg = info.pg;
  const d = pg?.date ? when(pg.date) : "";
  if (pg?.status === "T") return <p className="mt-1.5 font-semibold text-emerald-700">✓ 결제사 환불도 끝났어요{d ? ` · ${d}` : ""}</p>;
  if (pg?.status === "M") return <p className="mt-1.5 text-stone-600">결제사 환불: 관리자에서 따로 처리됨{d ? ` · ${d}` : ""}</p>;
  return (
    <div className="mt-2 rounded-lg border border-rose-300 bg-white p-2 text-rose-800">
      <p className="font-bold">⚠ {pg ? "아직 손님에게 돈이 안 돌아갔어요" : "환불됐는지 확인 중이에요(사무실 PC, 10분 안)"}</p>
      <p className="mt-0.5">
        카페24 관리자 주문 상세에서 <b>'선불금 전체 취소'</b>(카드는 결제 취소)까지 눌러야 환불돼요. 누르면 10분 안에 여기가 초록으로 바뀌어요.
      </p>
      {pg && <p className="mt-0.5">맨 위 <b>'취소 처리'</b>를 열면 사무실 PC가 이 전체취소까지 눌러 줘요(확인 창 한 번).</p>}
      <div className="mt-1">
        <OrderLink no={info.orderNo} />
      </div>
    </div>
  );
}

/**
 * 11/11 세원 "카톡처럼 취소 CS 오면 옆에 버튼으로 카페24 해당 주문건 취소하기 누르면 취소되게 — 내가 누르면 너가"
 * [카페24 주문 취소] → 사무실 PC 가 주문을 다시 읽어 확인(order_info) → 확인 창(주문번호·상품·옵션·결제수단·환불 금액·되는지) →
 * [이 주문 취소하기] → PC 가 그 순간 한 번 더 읽고 막을 건 막은 뒤 카페24 주문 취소(cancel_order). 되돌릴 수 없어요.
 * 네이버페이 주문형·톡체크아웃·출고된 주문은 막는다(그곳 관리자에서).
 */
function CancelBox({ v, D, pcOn }) {
  const [mountAt] = useState(() => Date.now());
  const [wait, setWait] = useState(null); // {kind: "info"|"cancel", at} — 맡긴 뒤 PC 답을 기다리는 중
  const info = v.cancelInfo && v.cancelInfo.orderNo === v.orderNo ? v.cancelInfo : null;
  const infoAt = info ? new Date(info.at).getTime() : 0;
  const newer = wait ? infoAt >= wait.at - 60000 : false; // PC 시계가 조금 달라도
  const waiting = wait && !(newer && (wait.kind === "info" || info?.done || info?.error || info?.ok === false));
  const fresh = info && (newer || infoAt > mountAt - 15 * 60000); // 15분 넘은 확인은 다시 읽고 보여 준다
  const check = async () => {
    setWait({ kind: "info", at: Date.now() });
    await D.enqueue({ id: v.id, kind: "order_info", orderNo: v.orderNo });
  };
  const cancel = async () => {
    const lines = (info.items || []).map((i) => `${cleanName(i.name)} ${i.option || ""} ×${i.qty} (${i.status})`).join("\n");
    if (!window.confirm(`이 주문을 취소할까요? 되돌릴 수 없어요.\n\n주문 ${info.orderNo}\n${lines}\n결제 ${(info.pays || []).join("+")} · 환불 ${Number(info.amount || 0).toLocaleString()}원${info.reasonLabel ? `\n취소 사유: ${info.reasonLabel} · 환불 방식: ${info.refundLabel || ""}` : ""}${info.why ? `\n\n⚠ ${info.why}` : ""}\n\n※ 여기서 취소해도 돈은 안 돌아가요 — 취소 뒤 카페24 관리자 주문 상세에서 '선불금 전체 취소'(카드는 결제 취소)까지 눌러야 환불돼요.`)) return;
    setWait({ kind: "cancel", at: Date.now() });
    await D.enqueue({ id: v.id, kind: "cancel", orderNo: v.orderNo });
  };
  return (
    <section className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-rose-900">취소 요청이 있는 문의예요</span>
        {info?.done ? (
          <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">카페24 취소 완료 {when(info.doneAt)}</span>
        ) : !fresh || (waiting && wait.kind === "info") ? (
          <button type="button" onClick={check} disabled={!!waiting} className="ml-auto rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white disabled:bg-stone-300">
            {waiting ? "주문 확인 중…" : "카페24 주문 취소"}
          </button>
        ) : null}
      </div>
      {waiting && (
        <p className="mt-1 text-stone-500">
          {!pcOn ? "사무실 PC가 꺼져 있어요 — 켜지면 해요." : wait.kind === "cancel" ? "사무실 PC가 한 번 더 확인하고 취소하는 중이에요(1분 안)." : "사무실 PC가 주문을 읽고 있어요(1분 안)."}
        </p>
      )}
      {info?.done && <PgNote info={info} />}
      {fresh && !info.done && !(waiting && wait.kind === "info") && (
        <div className="mt-2 space-y-1 text-stone-700">
          <div>
            <OrderLink no={info.orderNo} /> <PlaceTag place={info.place} /> · 결제 {(info.pays || []).join("+")} · 환불 <b>{Number(info.amount || 0).toLocaleString()}원</b>
          </div>
          {/* 11/11 카페24 취소 필수 칸 — 취소사유 구분(배송지연·고객변심, 세원 "너가 취소 사유 종류를 선택해서") · 무통장은 환불 방식 '현금'(기록만, 돈은 세원이 직접) */}
          {info.reasonLabel ? (
            <div className="text-stone-500">
              취소 사유: <b className="text-stone-700">{info.reasonLabel}</b> · 환불 방식: {info.refundLabel}
            </div>
          ) : (
            <div className="text-amber-700">'다시 확인'을 눌러 취소 사유·환불 방식을 채운 뒤 취소해 주세요</div>
          )}
          <ul className="list-disc pl-4">
            {(info.items || []).map((i) => (
              <li key={i.code}>
                {cleanName(i.name)} · {i.option} · {i.qty}개 · {i.status}
              </li>
            ))}
          </ul>
          {info.why && <p className={info.ok ? "text-amber-800" : "font-semibold text-rose-700"}>⚠ {info.why}</p>}
          {info.error && <p className="font-semibold text-rose-700">취소 못 함: {info.error}</p>}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={check} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-stone-600">
              다시 확인
            </button>
            <button type="button" onClick={cancel} disabled={!info.ok || !!waiting || !info.reasonLabel} className="rounded-lg bg-rose-700 px-3 py-1 font-semibold text-white disabled:bg-stone-300">
              {waiting ? "취소하는 중…" : "이 주문 취소하기"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * 12/15 세원 "우리 CS관리에 반품 관련 내용오면 반품 or 교환 버튼 생기게 해줘. 주문 취소 건 처럼"
 * [반품 접수]·[교환 접수] → 사무실 PC 가 주문을 읽어(return_info — 품목·출고 여부·바꿀 옵션) → 품목·수량·사유(교환은 바꿀 옵션) 고르고 확인 창 →
 * PC 가 그 순간 한 번 더 읽고 막을 건 막은 뒤 카페24 반품접수(return_create) / 교환접수(exchange_create). poclo-cafe24 cs_worker.py 머리말.
 * ⛔ 접수만 — 돈은 안 움직인다. 수거는 [넥스트팩 수거 접수](반품 접수 뒤 여기서도), 환불은 반품·교환 칸 [환불 처리]. 카페24 교환 API 엔 사유 칸이 없다.
 * 톡체크아웃·아직 출고 전(→ 주문 취소)·네이버페이 교환은 PC 가 막는다.
 * 12/25 세원 "네이버 페이 주문건 반품이어도 너가 진행할 수 있게 … 어사이드로 네이버페이 들어가서 주문번호 혹은 수령자명 쳐서 찾아서 반품 접수해줘" →
 *   네이버페이 주문(info.npay)은 PC 가 네이버페이센터 › 배송현황관리에서 찾아 [판매자 직접 반품]으로 접수(poclo-cafe24 npay_act.py) — 자동 수거(우체국택배),
 *   '반품요청'까지만(돈 X). 1/1 부터 교환도 같은 길([판매자 직접 교환], '교환요청'까지만) — 네이버 창엔 바꿀 옵션 칸이 없어 상세사유에 'A → B'로 적는다. 상세사유는 손님에게 보이는 글이라 칸에 보여 주고 고칠 수 있게. 넥스트팩 수거 단추는 안 뜬다(네이버가 수거).
 */
const RET_TYPES = ["반품·환불", "교환", "교환·반품 배송비", "불량·오배송"];
const RET_REASONS = [
  ["change", "변심·사이즈"],
  ["unhappy", "상품 불만족"],
  ["info", "상품정보와 다름"],
  ["defect", "불량"],
  ["wrong", "오배송"],
];
/** 네이버페이 반품요청사유로 옮긴 이름 — poclo-cafe24 npay_act.REASONS 와 같게 */
const NP_RET = { change: "단순 변심", unhappy: "서비스 불만족", info: "상품정보 상이", defect: "파손 및 불량", wrong: "오배송" };
const npReason = (k, ex) => (ex && k === "change" ? "색상 및 사이즈 변경" : NP_RET[k]); // 네이버 교환엔 '단순 변심'이 없다(npay_act.EX_REASONS)
const npRetText = (k, ex = false, to = "") =>
  `${k === "defect" ? "상품 불량으로 " : k === "wrong" ? "오배송으로 " : ""}고객님께서 요청하신 ${ex ? "교환" : "반품"}을 접수해 드렸습니다.${to ? ` (${to})` : ""}`.slice(0, 300);
const retLabel = (k) => (RET_REASONS.find((r) => r[0] === k) || RET_REASONS[0])[1];
/** CS 사유 → 넥스트팩 수거 사유(lib/returns NP_REASONS) */
const npReasonOf = (k) => (k === "defect" ? NP_REASONS[2] : k === "wrong" ? NP_REASONS[3] : k === "info" ? NP_REASONS[4] : NP_REASONS[0]);
const tms = (s) => (s ? new Date(s).getTime() || 0 : 0);
const nowMs = () => Date.now();

function ReturnBox({ v, D, pcOn, place }) {
  const npOrder = !!place && placeOf(place) === "네이버페이";
  const [mountAt] = useState(() => Date.now());
  const [wait, setWait] = useState(null); // {kind: "info"|"create", at}
  const [npMsg, setNpMsg] = useState("");
  const info = v.returnInfo && v.returnInfo.orderNo === v.orderNo ? v.returnInfo : null;
  const readAt = info ? tms(info.at) : 0;
  const answered = !wait ? false : wait.kind === "info" ? readAt >= wait.at - 60000 : Math.max(tms(info?.doneAt), tms(info?.errorAt)) >= wait.at - 60000;
  const waiting = !!wait && !answered;
  const fresh = info && (readAt > mountAt - 15 * 60000 || (wait && answered)); // 15분 넘은 확인은 다시 읽고 보여 준다
  const caps = D.worker?.caps || [];
  const oldPc = !caps.includes("csReturn");
  const npOld = info?.place === "네이버 페이" && !info.npay && info.want === "return" && !caps.includes("npReturn"); // 12/25 PC 가 예전 코드면 네이버페이를 막은 채로 읽어 온다
  const npExOld = !!info?.npay && info.want === "exchange" && !caps.includes("npExch"); // 1/1 네이버페이 교환은 새 PC 코드부터
  const read = async (want) => {
    setWait({ kind: "info", at: nowMs() });
    await D.enqueue({ id: v.id, kind: "return_info", orderNo: v.orderNo, want });
  };
  const create = async (job) => {
    setWait({ kind: "create", at: nowMs() });
    await D.enqueue({ id: v.id, orderNo: v.orderNo, ...job });
  };
  const npDone = v.npPickup && v.npPickup.claim === info?.claim ? v.npPickup : null;
  // 12/22 이미 넥스트팩에 들어가 있으면 버튼 대신 그 상태만(두 번 접수 막기 — 수거비가 또 붙는다)
  const [npRows, setNpRows] = useState(null);
  // 12/23 맡긴 뒤 어떻게 됐는지(np_pickup)도 읽는다 — 실패해도 카드엔 초록 '맡김'만 남고 단추가 없어서 다시 못 눌렀다
  const [npJobs, setNpJobs] = useState(null);
  const canPick = info?.doneKind === "return" && !info.doneNpay; // 네이버페이 반품은 네이버가 수거
  useEffect(() => {
    if (!canPick) return;
    let on = true;
    const load = () => {
      loadKey("np_returns", D.online, { rows: [] }).then((x) => on && setNpRows(x?.rows || []), () => {});
      loadKey("np_pickup", D.online, { items: [] }).then((x) => on && setNpJobs(x || {}), () => {});
    };
    load();
    const keys = ["np_returns", "np_pickup"];
    const off1 = onSettingsChange((k) => keys.includes(k) && load());
    const off2 = watchKeys(keys, load, 8000);
    return () => {
      on = false;
      off1();
      off2();
    };
  }, [canPick, D.online]);
  const bookedIn = (rows) =>
    npBooked({ kind: "R", order: v.orderNo, name: v.customer || "", at: info?.doneAt || info?.at, items: (info?.doneItems || []).map((i) => ({ n: i.name, o: i.option })) }, rows || []);
  const booked = canPick ? bookedIn(npRows) : null;
  const npJob = canPick ? npJobFor(npJobs, `${v.orderNo}:R:${info.claim}`, npDone?.id) : null;
  const npBad = booked ? null : npFail(npJob);
  const npBusy = ["queued", "running"].includes(npJob?.status);
  const npSent = npJob ? npBusy || npJob.status === "done" : !!npDone; // 일감을 못 찾으면(오래돼 지워짐) 카드에 적힌 '맡김' 그대로
  // 접수 끝난 뒤 다시 읽었더니 아직 접수할 수 있는 상품이 남은 주문 — 이때만 접수 칸과 빨간 글을 다시 보여 준다
  const more = !!info?.done && info.ok && tms(info.at) > tms(info.doneAt) && (info.items || []).some((i) => i.can);
  const pickup = async () => {
    const [np, npNow] = await Promise.all([loadKey("np_pickup", D.online, { items: [] }), loadKey("np_returns", D.online, { rows: [] })]);
    setNpRows(npNow?.rows || []);
    if (bookedIn(npNow?.rows)) return;
    const live = np?.mode === "live";
    const items = (info.doneItems || []).map((i) => ({ n: cleanName(i.name), o: i.option || "", q: i.qty || 1 }));
    if (live && !window.confirm(`넥스트팩에 수거 접수할까요? (2,500원)\n\n${v.customer || "손님"} · 주문 ${v.orderNo}\n${items.map((i) => `${i.n} ${i.o} ×${i.q}`).join("\n")}\n사유: ${npReasonOf(info.doneReasonKey)}`)) return;
    const at = new Date().toISOString();
    const id = newId("np");
    const item = { id, rid: `${v.orderNo}:R:${info.claim}`, order: v.orderNo, name: v.customer || "", kind: "return", items, reason: npReasonOf(info.doneReasonKey), memo: `CS 반품 접수 ${info.claim}`, at, status: "queued" };
    setNpJobs(await changeKey("np_pickup", D.online, (x) => ({ ...(x || {}), items: [...((x || {}).items || []).slice(-80), item] }), { items: [] }));
    await changeKey("cs_queue", D.online, (x) => ({ ...(x || {}), items: [...((x || {}).items || []), { id, kind: "np_pickup", at }] }), { items: [] });
    await D.saveItem({ id: v.id, npPickup: { id, claim: info.claim, at, live } });
    setNpMsg(live ? "사무실 PC에 맡겼어요 — 이미 들어가 있는지 먼저 확인하고, 없을 때만 접수해요. 1~2분 뒤 여기에 결과가 떠요." : "넥스트팩 미리보기를 맡겼어요 — 사무실 PC가 칸만 채워 보고 신청은 안 눌러요(반품·교환 칸에서 실제 신청을 켜야 돼요).");
  };
  const busy = waiting || oldPc;
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-amber-900">반품·교환 요청이 있는 문의예요</span>
        <div className="ml-auto flex gap-1.5">
          {[
            ["return", "반품 접수"],
            ["exchange", "교환 접수"],
          ].map(([w, label]) => (
            <button
              key={w}
              type="button"
              onClick={() => read(w)}
              disabled={busy}
              className={"rounded-lg px-3 py-1.5 font-semibold disabled:bg-stone-300 disabled:text-white " + (fresh && info.want === w && !waiting ? "bg-amber-700 text-white" : "border border-amber-300 bg-white text-amber-900 hover:bg-amber-50")}
            >
              {waiting && wait.kind === "info" ? "주문 확인 중…" : label}
            </button>
          ))}
        </div>
      </div>
      {oldPc && <p className="mt-1 text-amber-800">사무실 PC 일꾼(PocloReels)이 예전 코드예요 — 다시 켜야 반품·교환 접수가 돼요.</p>}
      {waiting && (
        <p className="mt-1 text-stone-500">
          {!pcOn ? "사무실 PC가 꺼져 있어요 — 켜지면 해요." : wait.kind === "create" ? (info?.npay ? "사무실 PC가 네이버페이센터에서 이 주문을 찾아 접수하는 중이에요(1~2분)." : "사무실 PC가 한 번 더 확인하고 카페24에 접수하는 중이에요(1분 안).") : npOrder ? "사무실 PC가 네이버페이센터에서 이 주문을 찾고 있어요(1분쯤)." : "사무실 PC가 주문을 읽고 있어요(1분 안)."}
        </p>
      )}
      {info?.done && (
        <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-emerald-900">
          <div className="flex flex-wrap items-center gap-2">
            <b>{info.doneNpay ? "네이버페이" : "카페24"} {info.doneKind === "exchange" ? "교환" : "반품"} 접수 완료</b>
            <span className="font-mono text-[11px]">{info.claim}</span>
            <span className="text-emerald-700">{when(info.doneAt)}</span>
            {info.doneReason && <span className="text-emerald-700">· {info.doneReason}</span>}
          </div>
          <ul className="mt-1 list-disc pl-4">
            {(info.doneItems || []).map((i, k) => (
              <li key={k}>
                {cleanName(i.name)} · {i.option} · {i.qty}개{i.parts?.length ? ` → ${partText(i.parts)}` : i.to ? ` → ${i.to}` : ""}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-emerald-800">
            {info.doneNpay && info.doneKind === "exchange"
              ? "수거는 네이버페이가 우체국택배로 자동 신청했어요. 새 상품은 아직 안 나갔어요 — 물건이 돌아오면 네이버페이센터 › 교환관리에서 [수거 완료처리] 하고, 새 상품을 보낸 뒤 [교환 재배송처리]를 해 주세요."
              : info.doneNpay
              ? "수거는 네이버페이가 우체국택배로 자동 신청했어요. 돈은 안 움직였어요 — 물건이 돌아오면 CS 관리 › 반품·교환의 '네이버페이 반품'에서 완료 처리해요."
              : "돈은 안 움직였어요 — 환불은 CS 관리 › 반품·교환의 [환불 처리]에서 해요."}
          </p>
          {canPick && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {booked ? (
                <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-emerald-800">넥스트팩에 들어가 있어요 · {npBookedText(booked)}</span>
              ) : npSent ? (
                <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-emerald-800">
                  {npJob?.status === "done" ? `넥스트팩 수거 신청됨 ${when(npJob.doneAt || npJob.at)}` : `넥스트팩 수거 ${npJob || npDone.live ? "맡김" : "미리보기 맡김"} ${when((npJob || npDone).at)}`}
                </span>
              ) : (
                <>
                  {npBad ? (
                    <p title={npBad.raw} className="w-full rounded-lg bg-rose-50 px-2.5 py-1.5 text-rose-700 ring-1 ring-rose-200">
                      <b>{npBad.head}</b> — {npBad.text}
                    </p>
                  ) : (
                    npRows && npJobs && <span className="font-semibold text-amber-800">택배 수거는 아직 신청 전</span>
                  )}
                  <button type="button" onClick={pickup} className="rounded-lg bg-emerald-700 px-3 py-1 font-semibold text-white">
                    {npBad ? "수거 다시 신청" : "넥스트팩 수거 접수"}
                  </button>
                </>
              )}
              {npMsg && (!npJob || npBusy) && <span className="text-emerald-800">{npMsg}</span>}
            </div>
          )}
        </div>
      )}
      {fresh && !(waiting && wait.kind === "info") && (
        <div className="mt-2 space-y-1.5 text-stone-700">
          <div>
            <OrderLink no={info.orderNo} /> <PlaceTag place={info.place} /> · 결제 {(info.pays || []).join("+")}
          </div>
          {/* 12/23 세원 "반품이 된 건지 헷갈려" — 접수 끝난 주문을 또 누르면 초록 '접수 완료' 밑에 빨간 '접수 못 함'이 같이 떴다 */}
          {info.done && !more
            ? ((!info.ok && info.why) || info.error) && <p className="text-stone-500">{info.doneNpay ? "네이버페이" : "카페24"} {info.doneKind === "exchange" ? "교환" : "반품"}은 이미 접수됐어요 — 또 접수하지 않아도 돼요.</p>
            : npExOld
              ? <p className="font-semibold text-amber-800">네이버페이 주문이에요 — 사무실 PC 일꾼(PocloReels)을 다시 켜면 여기서 바로 네이버페이에 교환 접수할 수 있어요.</p>
              : npOld
              ? <p className="font-semibold text-amber-800">네이버페이 주문이에요 — 사무실 PC 일꾼(PocloReels)을 다시 켜면 여기서 바로 네이버페이에 반품 접수할 수 있어요.</p>
              : !info.ok && info.why && <p className="font-semibold text-rose-700">⚠ {info.why}</p>}
          {info.warn && !npExOld && <p className="text-amber-800">⚠ {info.warn}</p>}
          {info.error && (!info.done || more) && <p className="font-semibold text-rose-700">{more ? "남은 상품 접수 못 함" : "접수 못 함"}: {info.error}</p>}
          {info.ok && !npExOld && (!info.done || more) && (info.items || []).some((i) => i.can) && <ReturnForm key={info.at + info.want} info={info} v={v} busy={busy} onSubmit={create} onReread={() => read(info.want)} />}
        </div>
      )}
    </section>
  );
}

/**
 * 12/21 세원 "우리 CS관리에서 만약 분할배송 문의가 오면 나눌 수 있게 버튼 만들어줄 수 있어?"
 * [이지어드민 묶음 읽기] → 사무실 PC 가 이지어드민 C/S 창에서 그 주문의 묶음·상품을 읽음(split_info, 읽기만) →
 * '따로 보낼 상품' 고르고 확인 창 → PC 가 그 순간 묶음이 읽은 때와 같은지 보고 상품 체크 → '합포제외' → C/S 메모만 넣고 '제외'(split_ship).
 * 결과는 다시 읽어 확인. poclo-cafe24 ez_split.py 머리말. 두 번째 택배비는 우리가 낸다(스킬 poclo-cs-delay). 1+1 은 두 장이 줄마다 따로 나뉜다.
 */
const SPLIT_RE = /분할|나눠|나누어|따로\s*(보내|배송|발송|와|받)|먼저\s*(보내|배송|발송|받)|부분\s*(배송|발송)|(되는|있는|온|나온)\s*(것|거|상품|제품)(만|부터|이라도)?\s*(먼저|보내)/;
const SPLIT_TYPES = ["배송", "재입고·입고"];
const SPLIT_MEMO = "분할배송 — 손님 문의, ERP CS 에서 합포 제외";
const themText = (v) => threadOf(v).filter((m) => m.from === "them").map((m) => m.text).join(" ");

function SplitBox({ v, D, pcOn, strong }) {
  const [mountAt] = useState(() => Date.now());
  const [wait, setWait] = useState(null); // {kind: "info"|"ship", at}
  const [open, setOpen] = useState(false);
  const info = v.splitInfo && v.splitInfo.orderNo === v.orderNo ? v.splitInfo : null;
  const readAt = info ? Math.max(tms(info.at), info.busy ? 0 : tms(info.errorAt)) : 0;
  const shipAt = info ? Math.max(tms(info.doneAt), tms(info.errorAt)) : 0;
  const busyNow = !!info?.busy && nowMs() - tms(info.busyAt) < 5 * 60000; // PC 가 하는 중(5분 넘으면 멈춘 것으로)
  const answered = !wait ? false : busyNow ? false : (wait.kind === "info" ? readAt : shipAt) >= wait.at - 60000;
  const waiting = (!!wait && !answered) || busyNow;
  const fresh = info && (info.packs || []).length > 0 && (tms(info.at) > mountAt - 15 * 60000 || (wait && answered)); // 15분 넘은 묶음은 다시 읽고 보여 준다
  const caps = D.worker?.caps || [];
  const oldPc = !caps.includes("ezSplit");
  const read = async () => {
    setOpen(true);
    setWait({ kind: "info", at: nowMs() });
    await D.enqueue({ id: v.id, kind: "split_info", orderNo: v.orderNo });
  };
  const ship = async (job) => {
    setWait({ kind: "ship", at: nowMs() });
    await D.enqueue({ id: v.id, kind: "split_ship", orderNo: v.orderNo, ...job });
  };
  const doneLatest = info?.done && tms(info.doneAt) >= tms(info.errorAt);
  const shown = strong || open || !!info;
  const busy = waiting || oldPc;
  const doing = busyNow ? info.busy : wait && !answered ? wait.kind : "";
  return (
    <section className={"rounded-xl border p-3 text-xs " + (strong ? "border-amber-200 bg-amber-50/40" : "border-stone-200 bg-stone-50/60")}>
      <div className="flex flex-wrap items-center gap-2">
        <Package size={14} className={strong ? "text-amber-800" : "text-stone-500"} />
        <span className={"font-semibold " + (strong ? "text-amber-900" : "text-stone-700")}>{strong ? "분할배송(나눠 보내기) 요청이 있는 문의예요" : "되는 상품만 먼저 보내야 하면 — 분할배송"}</span>
        <button
          type="button"
          onClick={read}
          disabled={busy}
          title={oldPc ? "사무실 PC 일꾼(PocloReels)을 다시 켜야 돼요" : "사무실 PC가 이지어드민 C/S 창에서 이 주문 묶음을 읽어요(읽기만)"}
          className={"ml-auto rounded-lg px-3 py-1.5 font-semibold disabled:bg-stone-300 disabled:text-white " + (strong ?"bg-amber-700 text-white hover:bg-amber-800" : "border border-stone-300 bg-white text-stone-800 hover:bg-stone-100")}
        >
          {doing === "info" ? "묶음 읽는 중…" : fresh ? "묶음 다시 읽기" : "이지어드민 묶음 읽기"}
        </button>
      </div>
      {shown && oldPc && <p className="mt-1 text-amber-800">사무실 PC 일꾼(PocloReels)이 예전 코드예요 — 다시 켜야 분할배송 단추가 돼요.</p>}
      {waiting && (
        <p className="mt-1 text-stone-500">
          {!pcOn ? "사무실 PC가 꺼져 있어요 — 켜지면 해요." : doing === "split" || doing === "ship" ? "사무실 PC가 이지어드민 C/S 창에서 묶음을 한 번 더 확인하고 합포 제외하는 중이에요(1~2분)." : "사무실 PC가 이지어드민 C/S 창에서 묶음을 읽고 있어요(30초쯤)."}
        </p>
      )}
      {info?.done && (
        <div className={"mt-2 rounded-lg px-2.5 py-2 " + (doneLatest ? "bg-emerald-50 text-emerald-900" : "bg-stone-100 text-stone-600")}>
          <div className="flex flex-wrap items-center gap-2">
            <CircleCheck size={13} />
            <b>이지어드민 합포 제외 완료</b>
            <span>{when(info.doneAt)}</span>
            {info.doneFrom && <span className="font-mono text-[11px]">묶음 {info.doneFrom}에서 뺌</span>}
          </div>
          <ul className="mt-1 list-disc pl-4">
            {(info.doneItems || []).map((i, k) => (
              <li key={k}>
                {cleanName(i.name)} · {i.options} · {i.qty}개{i.org && i.qty < i.org ? ` (${i.org}개 중)` : ""} → 따로 나가요
              </li>
            ))}
          </ul>
          {doneLatest && <p className="mt-1 text-emerald-800">남은 상품은 원래 묶음 그대로 나가요. 두 번째 택배비는 우리가 내요 — 손님 답변에 '추가 배송비 없어요'를 같이 적어 주세요.</p>}
        </div>
      )}
      {info?.error && !waiting && tms(info.errorAt) >= tms(info.doneAt) && (
        <div className="mt-2 rounded-lg bg-rose-50 px-2.5 py-2 text-rose-800">
          <p className="font-semibold">⚠ {info.clicked ? "합포 제외 결과 확인 필요" : "못 했어요"}: {info.error}</p>
          {info.clicked && <p className="mt-0.5">사무실 PC가 '제외'는 눌렀어요. 이지어드민 C/S 창에서 이 주문 묶음을 꼭 눈으로 확인해 주세요(다시 누르기 전에).</p>}
        </div>
      )}
      {fresh && doing !== "info" && <SplitForm key={info.at} info={info} v={v} busy={busy} onShip={ship} />}
      {info?.partial && fresh && <p className="mt-1 text-amber-800">묶음이 많아 일부만 읽었어요 — 이지어드민 C/S 창에서 나머지도 확인해 주세요.</p>}
    </section>
  );
}

function SplitForm({ info, v, busy, onShip }) {
  const packs = info.packs || [];
  const [pick, setPick] = useState({}); // {pack: {prd_seq: qty}}
  const [memo, setMemo] = useState(SPLIT_MEMO);
  const [ok, setOk] = useState(false);
  const pk = Object.keys(pick).find((k) => Object.keys(pick[k] || {}).length);
  const pack = packs.find((p) => p.pack === pk);
  const chosen = pack ? pack.items.filter((i) => pick[pk][i.prd_seq]) : [];
  const toggle = (p, it) => {
    setOk(false);
    setPick((cur) => {
      const mine = { ...(cur[p.pack] || {}) };
      if (mine[it.prd_seq]) delete mine[it.prd_seq];
      else mine[it.prd_seq] = Number(it.qty) || 1;
      return { [p.pack]: mine }; // 한 번에 한 묶음만
    });
  };
  const setQty = (p, it, q) => setPick((cur) => ({ [p.pack]: { ...(cur[p.pack] || {}), [it.prd_seq]: q } }));
  const left = pack ? pack.items.length - chosen.length : 0;
  const pairs = pack ? chosen.filter((c) => pack.items.some((i) => i.seq && i.seq === c.seq && !pick[pk][i.prd_seq])) : [];
  const why = !pack ? "따로 보낼 상품을 골라 주세요" : left < 1 ? "묶음 상품 전부는 못 빼요 — 원래 묶음에 하나는 남아야 해요" : !ok ? "아래 확인 칸을 체크해 주세요" : "";
  const submit = () => {
    if (why || busy) return;
    const stay = pack.items.filter((i) => !pick[pk][i.prd_seq]);
    const line = (i, q) => `${cleanName(i.name)} ${i.options} ×${q ?? i.qty}`;
    const msg = `이지어드민에서 합포 제외할까요?\n\n주문 ${v.orderNo} · 묶음 ${pack.pack}\n\n원래 묶음에 남음(먼저 나감):\n${stay.map((i) => "· " + line(i)).join("\n")}\n\n따로 빠짐(나중에 나감):\n${chosen.map((i) => "· " + line(i, pick[pk][i.prd_seq])).join("\n")}\n\n사무실 PC가 이지어드민 C/S 창에서 상품을 체크하고 '제외'를 눌러요. PC는 되돌리지 못해요 — 되돌릴 땐 이지어드민에서 직접 해야 해요. 두 번째 택배비는 우리가 내요.`;
    if (!window.confirm(msg)) return;
    onShip({
      pack: pack.pack,
      items: chosen.map((i) => ({ prd_seq: i.prd_seq, qty: pick[pk][i.prd_seq] })),
      expect: pack.items.map((i) => ({ prd_seq: i.prd_seq, qty: i.qty })),
      memo: memo.trim() || SPLIT_MEMO,
    });
  };
  return (
    <div className="mt-2 space-y-2 text-stone-700">
      <div className="flex flex-wrap items-center gap-2">
        <OrderLink no={info.orderNo} />
        <span className="text-stone-500">이지어드민 묶음 {packs.length}개 · {when(info.at)} 읽음</span>
      </div>
      <p className="text-stone-500">나중에 보낼(따로 뺄) 상품을 고르세요. 고르지 않은 상품은 원래 묶음 그대로 먼저 나가요.</p>
      {packs.map((p, n) => (
        <div key={p.pack} className="rounded-lg border border-stone-200 bg-white">
          <div className="flex items-center gap-2 border-b border-stone-100 px-2.5 py-1.5 text-[11px] text-stone-500">
            <b className="text-stone-700">묶음 {packs.length > 1 ? n + 1 : ""}</b>
            <span className="font-mono">{p.pack}</span>
            {p.collect && <span>수집 {p.collect.slice(5).replace("-", "/")}</span>}
            {!p.loaded && <span className="text-amber-700">다 못 불러옴</span>}
          </div>
          <ul className="divide-y divide-stone-100">
            {(p.items || []).map((it) => {
              const on = !!pick[p.pack]?.[it.prd_seq];
              return (
                <li key={it.prd_seq} className={"flex flex-wrap items-center gap-2 px-2.5 py-1.5 " + (on ? "bg-amber-50" : "")}>
                  <label className={"flex min-w-0 flex-1 items-center gap-2 " + (it.ok ? "cursor-pointer" : "opacity-60")}>
                    <input type="checkbox" checked={on} disabled={!it.ok || busy} onChange={() => toggle(p, it)} className="h-4 w-4 accent-amber-700" />
                    <span className="min-w-0 truncate">
                      {cleanName(it.name)} <span className="text-stone-500">· {it.options}</span>
                      {it.gift && <span className="ml-1 rounded bg-stone-100 px-1 text-[10px]">사은품</span>}
                    </span>
                  </label>
                  {on && Number(it.qty) > 1 ? (
                    <select value={pick[p.pack][it.prd_seq]} onChange={(e) => setQty(p, it, Number(e.target.value))} className="rounded border border-stone-300 bg-white px-1 py-0.5">
                      {Array.from({ length: Number(it.qty) }, (_, k) => k + 1).map((q) => (
                        <option key={q} value={q}>
                          {q}개 따로{q === Number(it.qty) ? "(전부)" : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="tabular-nums text-stone-500">{it.qty}개</span>
                  )}
                  <span className={"rounded px-1.5 py-0.5 text-[10px] " + (it.ok ? "bg-stone-100 text-stone-600" : "bg-rose-50 text-rose-700")}>{it.ok ? it.statusText || "접수" : `나눌 수 없음 · ${it.why}`}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {pairs.length > 0 && <p className="text-amber-800">⚠ 1+1 짝(같은 주문 줄)에서 한 장만 골랐어요 — 고른 장만 따로 나가요. 두 장 다 나중에 보낼 거면 둘 다 고르세요.</p>}
      {pack && (
        <>
          <label className="block">
            <span className="text-[11px] text-stone-500">이지어드민 C/S 메모</span>
            <input value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={200} className={FIELD + " mt-0.5 py-1.5 text-xs"} />
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-700" />
            <span>
              남는 상품 {left}개는 먼저, 고른 {chosen.length}개는 따로 나가요. 두 번째 택배비는 우리가 내는 것까지 확인했어요.
            </span>
          </label>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={submit} disabled={!!why || busy} className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white disabled:bg-stone-300">
          합포 제외 맡기기
        </button>
        {why && <span className="text-stone-500">{why}</span>}
      </div>
    </div>
  );
}

/** 1+1 에서 고른 색만 — '아이보리만 같은 색 새 상품' · '아이보리만 → 버건디' */
const partText = (ps) => ps.map((p) => (p.to && p.to !== p.from ? `${p.from}만 ${p.to}(으)로` : `${p.from}만 같은 색 새 상품으로`)).join(" · ");

function ReturnForm({ info, v, busy, onSubmit, onReread }) {
  const ex = info.want === "exchange";
  const [pick, setPick] = useState(() => Object.fromEntries((info.items || []).filter((i) => i.can).map((i) => [i.code, { on: true, qty: i.qty, to: "", parts: [{ on: false, to: "" }, { on: false, to: "" }] }])));
  const [reason, setReason] = useState(info.reasonKey || "change");
  const [note, setNote] = useState("");
  const np = !!info.npay;
  const [npEdit, setNpEdit] = useState(null); // 손님에게 보이는 글 — 안 고치면 사유에 맞는 기본 글
  const set = (code, p) => setPick((m) => ({ ...m, [code]: { ...m[code], ...p } }));
  const setPart = (code, k, p) => setPick((m) => ({ ...m, [code]: { ...m[code], parts: m[code].parts.map((x, j) => (j === k ? { ...x, ...p } : x)) } }));
  // 12/31 1+1 두 벌이 한 줄이면 색마다 따로 고른다 — 안 고른 색은 그대로 둔 조합 옵션으로 접수(카페24는 추가금이 같은 두 벌끼리만 바꿔 준다)
  const pairs = Object.fromEntries((info.items || []).map((i) => [i.code, ex && i.can ? exPair(i, info.variants?.[String(i.pno)]) : null]));
  const two = (i) => !!pairs[i.code]?.two;
  const partsOf = (i) => pick[i.code].parts.map((p, k) => ({ ...p, from: pairs[i.code].cur[k], to: p.to === "same" ? pairs[i.code].cur[k] : p.to })).filter((p) => p.on).map(({ from, to }) => ({ from, to }));
  const toOf = (i) => (two(i) ? exCombo(pairs[i.code], pick[i.code].parts)?.code || "" : pick[i.code].to);
  const chosen = (info.items || []).filter((i) => i.can && (two(i) ? pick[i.code].parts.some((p) => p.on) : pick[i.code]?.on));
  const missTo = ex && chosen.some((i) => (two(i) ? pick[i.code].parts.some((p) => p.on && !p.to) : !pick[i.code].to) || !toOf(i));
  const npPart = np && chosen.length > 1 && chosen.some((i) => pick[i.code].qty !== i.qty); // 네이버는 여러 상품을 같이 접수하면 전체 수량만
  const optsOf = (i) => info.variants?.[String(i.pno)] || [];
  const toLabel = (i) => {
    const to = pick[i.code]?.to;
    if (!to || to === i.variant) return "같은 옵션";
    return optsOf(i).find((o) => o.code === to)?.label || to;
  };
  // 네이버 교환 창엔 바꿀 옵션 칸이 없어서 글에 'A → B'로 남긴다(교환관리에서 이걸 보고 새 상품을 보낸다)
  const npTo = (i) => {
    const t = two(i)
      ? partsOf(i).map((p) => `${p.from} → ${p.to === p.from ? "같은 색 새 상품" : p.to || "?"}`).join(", ")
      : `${i.option || "옵션 없음"} → ${toLabel(i) === "같은 옵션" ? "같은 옵션 새 상품" : pairs[i.code] ? toLabel(i).replace(" / 선택안함", "") : toLabel(i)}`;
    return chosen.length > 1 ? `${cleanName(i.name)} ${t}` : t;
  };
  const npText = npEdit ?? npRetText(reason, ex, ex && !missTo ? chosen.map(npTo).join(" / ") : "");
  const submit = () => {
    const lines = chosen.map((i) => `${cleanName(i.name)} ${i.option || ""} ×${pick[i.code].qty}${two(i) ? ` → ${partText(partsOf(i))}${partsOf(i).length < 2 ? " (다른 한 벌은 손님이 그대로)" : ""}` : ex ? ` → ${toLabel(i)}` : ""}`).join("\n");
    const head = `${np ? "네이버페이" : "카페24"}에 ${ex ? "교환" : "반품"} 접수할까요?`;
    const tail = np
      ? `손님에게 보이는 글: ${npText.trim()}\n\n※ 사무실 PC가 네이버페이센터에서 이 주문을 찾아 접수해요. 우체국택배가 배송받은 주소로 자동 수거 가요.\n※ ${ex ? "접수만 해요 — 새 상품은 물건이 돌아온 뒤 네이버페이센터 › 교환관리에서 따로 보내요." : "접수만 해요 — 돈은 안 움직여요."}`
      : ex
      ? "※ 접수만 해요. 카페24 교환엔 사유 칸이 없어서 사유는 ERP 반품·교환 칸 분류로만 남아요."
      : "※ 접수만 해요 — 돈은 안 움직여요. 수거는 [넥스트팩 수거 접수], 환불은 반품·교환 칸 [환불 처리]에서 따로 해요.";
    if (!window.confirm(`${head}\n\n주문 ${info.orderNo} · ${v.customer || "손님"}\n${lines}\n사유: ${np ? npReason(reason, ex) : retLabel(reason)}\n\n${tail}`)) return;
    onSubmit({ kind: ex ? "exchange_create" : "return_create", items: chosen.map((i) => ({ code: i.code, qty: pick[i.code].qty, to: ex && toOf(i) !== "same" ? toOf(i) : "", ...(two(i) ? { parts: partsOf(i) } : {}) })), reasonKey: reason, note: note.trim(), ...(np ? { npText: npText.trim() } : {}) });
  };
  return (
    <div className="space-y-2 rounded-lg border border-stone-200 bg-white p-2.5">
      <div className="font-semibold text-stone-800">{ex ? "교환할 상품 · 바꿀 옵션" : "반품할 상품"}</div>
      <ul className="space-y-1.5">
        {(info.items || []).map((i) => {
          const p = pick[i.code];
          const pair = pairs[i.code];
          if (pair?.two)
            return (
              <li key={i.code} className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate">{cleanName(i.name)} · 1+1 두 벌</span>
                  {i.qty > 1 && (
                    <select value={p.qty} onChange={(e) => set(i.code, { qty: Number(e.target.value) })} className="rounded-md border border-stone-300 px-1 py-0.5" aria-label="몇 세트">
                      {Array.from({ length: i.qty }, (_, k) => k + 1).map((n) => (
                        <option key={n} value={n}>
                          {n}세트
                        </option>
                      ))}
                    </select>
                  )}
                  <span className="text-stone-400">{i.status}</span>
                </div>
                <p className="text-stone-500">교환할 색만 골라요. 안 고른 색은 손님이 그대로 가지고 계세요.</p>
                {pair.cur.map((c, k) => (
                  <div key={k} className="flex flex-wrap items-center gap-2 pl-2">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={p.parts[k].on} onChange={(e) => setPart(i.code, k, { on: e.target.checked })} className="accent-amber-700" />
                      <span className={p.parts[k].on ? "font-semibold text-stone-900" : ""}>
                        {c}
                        {pair.cur[0] === pair.cur[1] ? ` (${k ? "둘째" : "첫째"} 장)` : ""}
                      </span>
                    </label>
                    {p.parts[k].on && (
                      <select value={p.parts[k].to} onChange={(e) => setPart(i.code, k, { to: e.target.value })} aria-label={`${c} 대신 보낼 색`} className={"rounded-md border px-1 py-0.5 " + (p.parts[k].to ? "border-stone-300" : "border-amber-400 bg-amber-50")}>
                        <option value="">바꿀 색 고르기</option>
                        <option value="same">같은 색(불량 교환)</option>
                        {exColors(pair, p.parts, k).map(({ c: to, row }) => (
                          <option key={to} value={to}>
                            {to}
                            {row.selling ? "" : " (판매 안 함)"}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </li>
            );
          return (
            <li key={i.code} className={"flex flex-wrap items-center gap-2 " + (i.can ? "" : "text-stone-400")}>
              <label className="flex min-w-0 items-center gap-1.5">
                <input type="checkbox" disabled={!i.can} checked={!!p?.on} onChange={(e) => set(i.code, { on: e.target.checked })} className="accent-amber-700" />
                <span className="truncate">
                  {cleanName(i.name)} · {i.option || "옵션 없음"}
                </span>
              </label>
              {i.can ? (
                <>
                  <select value={p.qty} disabled={!p.on} onChange={(e) => set(i.code, { qty: Number(e.target.value) })} className="rounded-md border border-stone-300 px-1 py-0.5">
                    {Array.from({ length: i.qty }, (_, k) => k + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}개
                      </option>
                    ))}
                  </select>
                  {ex && (
                    <select value={p.to} disabled={!p.on} onChange={(e) => set(i.code, { to: e.target.value })} className={"rounded-md border px-1 py-0.5 " + (p.on && !p.to ? "border-amber-400 bg-amber-50" : "border-stone-300")}>
                      <option value="">바꿀 옵션 고르기</option>
                      <option value={i.variant || "same"}>같은 옵션(불량 교환)</option>
                      {optsOf(i)
                        .filter((o) => o.code !== i.variant && (!pair || o.label.endsWith(" / 선택안함"))) // 1+1 상품을 한 장만 산 줄은 한 장짜리 옵션으로만
                        .map((o) => (
                          <option key={o.code} value={o.code}>
                            {pair ? o.label.replace(" / 선택안함", "") : o.label}
                            {o.selling ? "" : " (판매 안 함)"}
                          </option>
                        ))}
                    </select>
                  )}
                  <span className="text-stone-400">{i.status}</span>
                </>
              ) : (
                <span>— {i.why}</span>
              )}
            </li>
          );
        })}
      </ul>
      <div>
        <div className="mb-1 text-stone-500">사유{np ? ` → 네이버페이엔 '${npReason(reason, ex)}'(으)로 들어가요` : ex ? " (ERP 분류만 — 카페24 교환엔 사유 칸이 없어요)" : ""}</div>
        <div className="flex flex-wrap gap-1">
          {RET_REASONS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setReason(k)} className={"rounded-full px-2.5 py-1 " + (reason === k ? "bg-amber-700 font-semibold text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200")}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {np && (
        <label className="block">
          <span className="mb-1 block text-stone-500">손님에게 보이는 글(네이버페이 {ex ? "교환" : "반품"} 상세 사유)</span>
          <textarea value={npText} onChange={(e) => setNpEdit(e.target.value)} rows={2} maxLength={300} className="w-full rounded-md border border-stone-300 px-2 py-1" />
        </label>
      )}
      {!ex && !np && (
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="카페24 반품 메모에 남길 말(선택 — 비우면 손님 말 앞부분)" className="w-full rounded-md border border-stone-300 px-2 py-1" />
      )}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button type="button" onClick={onReread} disabled={busy} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-stone-600 disabled:opacity-50">
          다시 확인
        </button>
        <button type="button" onClick={submit} disabled={busy || !chosen.length || missTo || npPart || (np && !npText.trim())} className="rounded-lg bg-amber-700 px-3 py-1 font-semibold text-white disabled:bg-stone-300">
          {np ? `네이버페이에 ${ex ? "교환" : "반품"} 접수` : ex ? "이대로 교환 접수" : "이대로 반품 접수"}
        </button>
        {missTo && <span className="text-amber-800">바꿀 옵션을 골라 주세요</span>}
          {ex && !chosen.length && <span className="text-amber-800">교환할 상품(색)을 골라 주세요</span>}
        {npPart && <span className="text-amber-800">네이버페이는 여러 상품을 같이 접수하면 전체 수량만 돼요 — 한 상품씩 접수해 주세요</span>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 마무리 말 카드 (11/17)

/** 카톡은 사무실 PC 가 카톡 읽기 차례(30분마다)에 한꺼번에 보낸다(세원 11/17) — 11/24 세원 "카톡 24시간, 보내는 것도 24시간" → 시간 제한 없음(예전 10~19시) */
function kakaoWait(next) {
  const t = next ? new Date(next) : null;
  const hm = t && !isNaN(t) ? `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}` : "";
  return `카톡은 다음 읽기 차례${hm ? `(${hm}쯤)` : ""}에 사무실 PC가 보내요 · 24시간 30분마다`;
}

/** 11/17 리뷰 — 별점 · 확인 필요 · 네이버페이 표시 · 짧은 답 단추(누르면 묻고 바로 답글, PC 가 안 되면 복사) */
function ReviewBox({ v, D, auto, sent, onMsg, save }) {
  const [busy, setBusy] = useState("");
  const r = Number(v.rating) || 0;
  const flag = reviewFlag(v);
  const pick = async (text) => {
    if (auto && !window.confirm(`이 리뷰에 답글을 달까요?\n\n「${text}」\n\n쇼핑몰 리뷰 아래에 바로 보여요.`)) return;
    setBusy(text);
    try {
      if (auto) {
        await D.quickSend(v, text);
        onMsg(`'${text}' 답글을 맡겼어요 — 사무실 PC가 바로 달아요.`);
      } else if (await copyText(text)) {
        save({ status: "done", final: text, doneAt: new Date().toISOString() }, true);
        onMsg(`'${text}' 복사했어요 — 카페24 관리자에서 리뷰 답글로 붙여 주세요. '처리 완료'로 옮겼어요.`);
      }
    } finally {
      setBusy("");
    }
  };
  return (
    <section className={"space-y-2 rounded-2xl border p-3.5 " + (flag ? "border-rose-200 bg-rose-50/60" : "border-amber-200 bg-amber-50/50")}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <b className="text-stone-900">구매 후기</b>
        {r > 0 && (
          <span className="tracking-tight text-amber-500" aria-label={`별점 ${r}점`}>
            {"★".repeat(r)}
            <span className="text-stone-300">{"★".repeat(Math.max(0, 5 - r))}</span>
          </span>
        )}
        {flag && <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">확인 필요</span>}
        {v.ext?.naverpay && (
          <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800" title="네이버페이에서 넘어온 후기 — 우리 사이트에 단 답이 네이버엔 안 보일 수 있어요(네이버 쪽 답은 나중에)">
            네이버페이 후기
          </span>
        )}
      </div>
      {flag && <p className="text-xs text-rose-800">별점이 낮거나 불만이 있는 후기예요 — 아래 초안(사과·해결 안내)을 읽고 고친 뒤 보내 주세요. 약속·보상은 규정 안에서만.</p>}
      {v.ext?.naverpay && <p className="text-[11px] text-green-800">네이버페이에서 넘어온 후기라 우리 사이트 답글이 네이버엔 안 보일 수 있어요. 네이버 쪽 답은 나중에 따로 해요.</p>}
      {!sent && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-stone-500">짧은 답 {auto ? "바로 달기" : "복사"}:</span>
          {REVIEW_QUICK.map((t) => (
            <button key={t} type="button" onClick={() => pick(t)} disabled={!!busy} className="flex items-center gap-1 rounded-full border border-amber-300 bg-white px-3 py-1.5 text-sm text-stone-800 hover:border-amber-500 disabled:opacity-50">
              {busy === t ? <Loader2 size={13} className="animate-spin" /> : auto ? <Send size={12} /> : <Copy size={12} />} {t}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function ClosingBox({ v, clo, D, auto, kakaoNext, onSkip, onOwn, onMsg, save }) {
  const [busy, setBusy] = useState("");
  const chips = closerChips(D.voice, clo.by === "ai" ? v.draft : "");
  const pick = async (text) => {
    setBusy(text);
    try {
      D.countCloser(text);
      if (auto) {
        await D.quickSend(v, text);
        onMsg(v.channel === "kakao" ? `'${text}' 보낼게요 — ${kakaoWait(kakaoNext)}` : `'${text}' 보내는 중이에요 — 사무실 PC가 바로 보내요.`);
      } else {
        const ok = await copyText(text);
        if (ok) {
          save({ status: "done", final: text, doneAt: new Date().toISOString() }, true);
          onMsg(`'${text}' 복사했어요 — ${channelOf(v.channel).label} 채팅창에 붙여넣어 주세요. '처리 완료'로 옮겼어요.`);
        }
      }
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5">
      <div className="text-sm text-emerald-950">
        <b>손님이 마무리 인사를 보냈어요</b> — 답 안 해도 돼요
        <p className="mt-0.5 truncate text-xs text-emerald-800">「{clo.text}」</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onSkip} disabled={!!busy} className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
          답 안 하고 넘기기
        </button>
        <span className="text-[11px] text-emerald-800">또는 짧은 답 {auto ? "바로 보내기" : "복사"}:</span>
        {chips.map((t) => (
          <button key={t} type="button" onClick={() => pick(t)} disabled={!!busy} className="flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-3 py-1.5 text-sm text-emerald-900 hover:border-emerald-500 disabled:opacity-50">
            {busy === t ? <Loader2 size={13} className="animate-spin" /> : auto ? <Send size={12} /> : <Copy size={12} />} {t}
          </button>
        ))}
      </div>
      <button type="button" onClick={onOwn} className="text-xs font-medium text-emerald-800 underline-offset-2 hover:underline">
        직접 답 쓰기
      </button>
    </section>
  );
}

// ------------------------------------------------------------------ 문의 하나

function Detail({ x, D, pcOn, onMsg, places, bare = false }) {
  const [v, setV] = useState(x);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [instruct, setInstruct] = useState("");
  const [copied, setCopied] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [writeOwn, setWriteOwn] = useState(false); // 마무리 카드에서 '직접 답 쓰기'
  const timer = useRef(null);
  const waiting = useRef(null); // 0.6초 미뤄 둔 저장(빈칸·초안·메모) — '보낼 목록에 넣기'가 먼저 오면 그 저장에 같이 넣는다(12/21)
  // 다른 데서 바뀌면(PC 가 보냄 등) 따라간다 — 내가 고치는 중인 칸(초안·빈칸·메모·확인)은 그대로
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    setV((p) => ({ ...x, draft: p.draft, fills: p.fills, dups: p.dups, basis: p.basis, confirmed: x.status !== p.status ? x.confirmed : p.confirmed }));
  }, [x]);
  const save = (patch, now = false) => {
    const next = { ...v, ...patch };
    setV(next);
    clearTimeout(timer.current);
    const body = { ...(waiting.current || {}), ...patch, draft: next.draft, fills: next.fills, dups: next.dups || [], basis: next.basis, confirmed: next.confirmed };
    const go = () => {
      waiting.current = null;
      return D.saveItem({ id: x.id, ...body });
    };
    if (now) return go();
    waiting.current = body;
    timer.current = setTimeout(go, 600);
  };
  /** 미뤄 둔 저장을 꺼낸다(타이머는 끔) — 바로 하는 저장에 같이 넣으려고 */
  const takeWaiting = () => {
    clearTimeout(timer.current);
    const w = waiting.current;
    waiting.current = null;
    return w || {};
  };
  // 카드를 0.6초 안에 바꾸거나 닫아도 미뤄 둔 저장은 버리지 않고 바로 보낸다(12/21)
  const saveRef = useRef(D.saveItem);
  saveRef.current = D.saveItem;
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      const w = waiting.current;
      waiting.current = null;
      if (w) saveRef.current({ id: x.id, ...w }).catch(() => {});
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const sentLike = ["approved", "sending", "sent", "done"].includes(v.status);
  const text = finalText(v);
  const open = openBlanks(v);
  // 11/17 세원 "빈칸에 넣었는데 왜 초안에는 안 나오니?" — 초안 칸은 빈칸에 적은 말을 넣은 글(= 보낼 글)로 보여 준다.
  // 초안 칸을 직접 고치면 그때 채운 말이 글에 들어가고(bakeFills) 그 빈칸 칸은 닫힌다.
  const shown = sentLike && v.final ? v.final : text;
  const liveBlanks = (v.blanks || []).filter((b) => String(v.draft || "").includes(b.key));
  // 11/17 세원 "고객님이 감사인사를 보내면 답변 안 하고 이모티콘만" — 마무리 말 카드(답 안 하고 넘기기 / 짧은 답)
  const clo = !sentLike && !writeOwn && ["new", "drafting", "ready", "error"].includes(v.status || "new") ? closingOf(v, threadOf(v)) : null;
  const kakaoNext = D.worker?.channels?.kakao?.next || "";
  const stuck = (v.dups || []).filter((c) => c && shown.includes(c)); // 글에 들어간 겹침 — 고칠 때까지 경고
  const auto = canSend(v.channel); // 사무실 PC 가 보내 주는 채널(카페24 API · 어사이드)
  const chName = channelOf(v.channel).label;
  const ready = !!v.draft && !open.length && v.confirmed;

  const redraft = async () => {
    setBusy("draft");
    setErr("");
    try {
      const r = await draftApi(requestOf(v, D.tpl, { previous: v.draft || undefined, instruct: instruct.trim() || undefined }, D.stock, D.learn, D.inbound, D.voice, D.answers));
      const next = applyDraft(v, r);
      setV(next);
      await D.saveItem(next);
      setInstruct("");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  };
  // 11/10 반자동 — 여기서는 '보낼 목록'에 넣기만, 실제 보내기는 '보낼 준비'의 [한꺼번에 보내기] 한 번으로
  const send = async () => {
    if (!ready) return;
    setBusy("send");
    try {
      const patch = { status: "approved", final: text, approvedAt: new Date().toISOString(), error: "" };
      setV((p) => ({ ...p, ...patch }));
      await D.saveItem({ id: x.id, ...takeWaiting(), ...patch, draft: v.draft, fills: v.fills, basis: v.basis, confirmed: true });
      D.learnFrom(v, text);
      D.rememberAnswer(v, text);
      onMsg("보낼 목록에 넣었어요 — 다 확인한 뒤 '보낼 준비'에서 [한꺼번에 보내기]를 눌러 주세요.");
    } finally {
      setBusy("");
    }
  };
  const unapprove = () => save({ status: "ready", final: "", approvedAt: "" }, true);
  const copyDone = async (done) => {
    const ok = await copyText(text);
    setCopied(ok);
    setTimeout(() => setCopied(false), 1800);
    if (ok && done) {
      const patch = { status: "done", final: text, doneAt: new Date().toISOString() };
      setV((p) => ({ ...p, ...patch }));
      await D.saveItem({ id: x.id, ...takeWaiting(), ...patch, draft: v.draft, fills: v.fills, basis: v.basis, confirmed: v.confirmed });
      D.learnFrom(v, text);
      D.rememberAnswer(v, text);
      onMsg(`복사했어요 — ${channelOf(v.channel).label} 채팅창에 붙여넣어 보내 주세요. '처리 완료'로 옮겼어요.`);
    }
  };
  const reopen = () => save({ status: v.draft ? "ready" : "new", final: "", doneAt: "", sentAt: "", confirmed: false }, true);
  const markDone = () => save({ status: "done", final: text, doneAt: new Date().toISOString() }, true);

  return (
    <article className={bare ? "space-y-4" : "space-y-4 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5"}>
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <ChannelBadge k={v.channel} />
          <span className="text-xs text-stone-500">{channelOf(v.channel).label}</span>
          <span className="ml-auto">
            <StatusChip s={v.status} />
          </span>
        </div>
        {npayLate(v) > 0 && (
          <p className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
            <AlertTriangle size={13} className="shrink-0" /> 받은 지 {npayLate(v)}시간 — 네이버페이는 24시간 안에 답해야 해요(네이버페이센터 처리율에 잡혀요)
          </p>
        )}
        <h3 className="text-lg font-bold text-stone-900">{v.customer ? `${v.customer} 고객님 문의` : "고객 문의"}</h3>
        <p className="text-xs text-stone-400">
          {v.at ? `접수 ${when(v.at)}` : ""}
          {v.createdAt ? ` · 들어옴 ${when(v.createdAt)}` : ""}
          {v.cost ? ` · 초안 약 ${v.cost}원` : ""}
          {v.ext?.url && (
            <a href={v.ext.url} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-0.5 text-rose-700 hover:underline">
              원문 보기 <ExternalLink size={11} />
            </a>
          )}
        </p>
        {/* 11/11 세원 "계좌번호가 ERP에서 안 보이는데" — 계좌·전화번호는 개인정보라 끝 4자리만 저장. 전체는 원래 대화방에서 */}
        {v.ext?.url && threadOf(v).some((m) => /\*\*\*\*\d{4}|\(전화번호\)/.test(m.text || "")) && (
          <a href={v.ext.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100">
            🔒 계좌·전화번호는 가려서 저장했어요 — 전체 번호는 원래 대화방에서 보기 <ExternalLink size={11} />
          </a>
        )}
      </header>

      {/* 11/10 세원 "cs창 상단 ui를 실제 채팅방처럼" — 손님 왼쪽 · 우리 오른쪽 말풍선, 시각, 사진 */}
      <section>
        {v.title && <div className="mb-1 text-sm font-semibold text-stone-800">{v.title}</div>}
        <ChatThread v={v} />
      </section>

      {/* 11/10 세원 "제품 나오는 거 좋은데 옵션, 개수까지 — 눈에 확 안 들어와서" — 상품마다 한 줄 + 입고·재고 배지 */}
      {(orderLines(v).length > 0 || v.orderNo || v.product?.name) && (
        <section className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
            {v.orderNo && <OrderLink no={v.orderNo} />}
            {v.orderNo && <PlaceTag place={placeIn(v, v.orderNo, places)} />}
            {(v.order?.orders || []).slice(0, 3).map((o) => (
              <span key={o.id} className="inline-flex items-center gap-1.5">
                {o.id && o.id !== v.orderNo && <OrderLink no={o.id} />}
                {o.id && o.id !== v.orderNo && <PlaceTag place={placeIn(v, o.id, places)} />}
                {[o.date, o.status, o.invoice && `송장 ${o.invoice}`].filter(Boolean).join(" · ")}
              </span>
            ))}
            {v.product?.url && (
              <a href={v.product.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-rose-700 hover:underline">
                상품 페이지 <ExternalLink size={10} />
              </a>
            )}
          </div>
          {orderLines(v).length ? (
            <ul className="space-y-1">
              {orderLines(v).map((l, i) => {
                const eta = etaFor(D.inbound, D.stock, codeOf(l.name), l.option);
                const url = orderAdminUrl(l.orderId || v.orderNo || v.order?.orders?.[0]?.id);
                return (
                  <li
                    key={i}
                    onClick={url ? () => window.open(url, "_blank", "noopener") : undefined}
                    title={url ? "누르면 카페24 주문 상세가 새 창으로 열려요" : undefined}
                    className={"flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-stone-200 bg-white px-3 py-2" + (url ? " cursor-pointer hover:border-rose-300 hover:bg-rose-50/40" : "")}
                  >
                    <Package size={14} className="shrink-0 text-stone-400" />
                    <span className="text-sm font-semibold text-stone-900">{cleanName(l.name)}</span>
                    {l.option && <span className="rounded-md bg-stone-800 px-1.5 py-0.5 text-xs font-bold text-white">{l.option}</span>}
                    <span className="text-sm font-bold text-stone-900">{l.qty || 1}{/1\+1/.test(l.name) ? "세트" : "개"}</span>
                    <span title={eta.memo} className={"ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold " + (eta.tone === "ok" ? "bg-emerald-100 text-emerald-800" : eta.tone === "wait" ? "bg-amber-100 text-amber-900" : "bg-rose-100 text-rose-800")}>
                      {eta.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            v.product?.name && (
              <div className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-1 text-xs text-stone-700">
                <Package size={12} /> {v.product.name}
              </div>
            )
          )}
        </section>
      )}

      {/* 11/11 세원 "합쳐줘" — 같은 손님에게 지연 안내가 이미 나갔으면 (네이버는 이름 첫 글자·상품으로 맞춘 힌트) */}
      {(() => {
        const ds = delaysFor(v, D.npay, D.sms);
        return ds.length ? (
          <p className="rounded-lg bg-sky-50 px-3 py-1.5 text-xs text-sky-900">
            📮 지연 안내 보냄 — {ds.map((d) => `${d.kind}${d.at ? " " + when(d.at) : ""}`).join(" · ")} · 같은 내용을 또 보내지 않게 봐 주세요
          </p>
        ) : null;
      })()}

      {/* 11/11 세원 "강다인님은 취소 요청 없는 사람인데 왜 취소 요청이 있다고 뜨냐" — '주문 취소' 유형에만 */}
      {v.orderNo && fixType(v.type, threadOf(v).filter((m) => m.from === "them").map((m) => m.text).join(" ")) === "주문 취소" && <CancelBox v={v} D={D} pcOn={pcOn} />}
      {/* 12/15 세원 "CS관리에 반품 관련 내용오면 반품 or 교환 버튼 생기게 해줘. 주문 취소 건 처럼" */}
      {v.orderNo && (RET_TYPES.includes(fixType(v.type)) || v.returnInfo?.orderNo === v.orderNo) && <ReturnBox v={v} D={D} pcOn={pcOn} place={placeIn(v, v.orderNo, places)} />}
      {/* 12/21 세원 "CS관리에서 만약 분할배송 문의가 오면 나눌 수 있게 버튼" — 이지어드민 합포 제외 */}
      {v.orderNo && /^\d{8}-\d{7}$/.test(v.orderNo) && (() => {
        const strong = SPLIT_RE.test(themText(v));
        return strong || SPLIT_TYPES.includes(fixType(v.type)) || v.splitInfo?.orderNo === v.orderNo ? <SplitBox v={v} D={D} pcOn={pcOn} strong={strong} /> : null;
      })()}

      {(() => {
        // 11/10 세원 "어떤 고객님인지 파악" — 같은 고객의 다른 문의(지금 목록 안)
        const past = v.customer ? D.inbox.filter((y) => y.id !== v.id && y.customer === v.customer).slice(0, 5) : [];
        return past.length ? (
          <section className="text-xs">
            <div className="mb-1 text-[11px] font-semibold text-stone-400">이 고객의 다른 문의 {past.length}</div>
            <ul className="space-y-0.5">
              {past.map((y) => (
                <li key={y.id} className="flex gap-2 text-stone-600">
                  <span className="shrink-0 text-stone-400">{when(y.at || y.createdAt)}</span>
                  <span className="truncate">{y.summary || (y.message || "").slice(0, 40)}</span>
                  <span className="ml-auto shrink-0 text-stone-400">{STATUS[y.status || "new"]?.label}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })()}

      {isReview(v) && <ReviewBox v={v} D={D} auto={auto && !!pcState(D.worker, v.channel)?.ok} sent={sentLike} onMsg={onMsg} save={save} />}
      {v.caution && (
        <p className="flex items-start gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          <AlertTriangle size={14} className="mt-px shrink-0" /> {v.caution}
        </p>
      )}
      {(v.check || []).length > 0 && (
        <div className="text-xs">
          <button type="button" onClick={() => setShowCheck(!showCheck)} className="font-medium text-stone-500 hover:text-stone-800">
            {showCheck ? "▾" : "▸"} 답하기 전 확인할 것 {v.check.length}
          </button>
          {showCheck && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-stone-600">
              {v.check.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {clo && <ClosingBox v={v} clo={clo} D={D} auto={auto && !!pcState(D.worker, v.channel)?.ok} kakaoNext={kakaoNext} onSkip={() => (save({ status: "done", doneAt: new Date().toISOString(), final: "", basis: ((v.basis || "") + " · 마무리 인사 — 답 안 함").replace(/^ · /, "") }, true), onMsg("답 안 하고 넘겼어요 — '처리 완료'로 옮겼어요."))} onOwn={() => setWriteOwn(true)} onMsg={onMsg} save={save} />}

      {!clo && (
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-stone-900">답변 초안</span>
          {/* 11/10 세원 "답변 초안 고를 수 있는 건 뭐여?" → 이름을 '답변 유형'으로 + 무엇이 바뀌는지 */}
          <label className="flex items-center gap-1 text-[11px] text-stone-500" title="AI가 문의를 보고 고른 유형이에요. 바꾸고 '초안 다시 만들기'를 누르면 그 유형의 답변 틀(순서·예시)대로 다시 써요.">
            답변 유형
            <select value={v.type || ""} onChange={(e) => save({ type: e.target.value })} className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs text-stone-700" aria-label="답변 유형">
              <option value="">고르기</option>
            {TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
            </select>
          </label>
          <span className="text-[11px] text-stone-400">바꾸고 '초안 다시 만들기' → 그 유형 틀대로</span>
          <StockAt stock={D.stock} />
          {busy === "draft" && (
            <span className="flex items-center gap-1 text-xs text-stone-400">
              <Loader2 size={13} className="animate-spin" /> 초안 쓰는 중…
            </span>
          )}
        </div>

        {liveBlanks.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {liveBlanks.map((b) => {
              const val = String(v.fills?.[b.key] || "");
              const dups = blankOverlaps(v.draft, b.key, val);
              return (
                <label key={b.key} className="block">
                  <span className="mb-0.5 block text-[11px] font-medium text-stone-500">
                    {b.key.replace(/^\[|\]$/g, "")}
                    {b.hint && <span className="font-normal text-stone-400"> · {b.hint}</span>}
                    {val.trim() && !sentLike && <span className="ml-1 font-normal text-emerald-700">✓ 초안에 넣었어요</span>}
                  </span>
                  <input
                    value={val}
                    onChange={(e) => save({ fills: { ...(v.fills || {}), [b.key]: e.target.value } })}
                    disabled={sentLike}
                    placeholder={b.hint || "채워 주세요"}
                    className={FIELD + (dups.length ? " border-amber-400 bg-amber-50" : val.trim() ? "" : " border-amber-300 bg-amber-50/40")}
                  />
                  {/* 11/17 세원 "빈칸 넣어두고 하는 것도 불편" — AI 가 낸 채울 말 2~4개, 한 번 누르면 채워짐 */}
                  {!sentLike && (b.options || []).length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {[...new Set(b.options.map(workdays))].map((o) => (
                        <button
                          key={o}
                          type="button"
                          onClick={(e) => (e.preventDefault(), save({ fills: { ...(v.fills || {}), [b.key]: o } }))}
                          className={"rounded-full border px-2 py-0.5 text-[11px] " + (val === o ? "border-rose-600 bg-rose-600 text-white" : "border-stone-200 bg-white text-stone-700 hover:border-rose-300")}
                        >
                          {o}
                        </button>
                      ))}
                    </span>
                  )}
                  {dups.map((o) => (
                    <span key={o.side + o.core} className="mt-0.5 flex items-start gap-1 text-[11px] leading-snug text-amber-800">
                      <AlertTriangle size={12} className="mt-px shrink-0" />
                      <span>
                        빈칸 바로 {o.side === "after" ? "뒤" : "앞"} 글자와 '<b>{o.dup}</b>'가 겹쳐요 → <span className="font-medium">{o.sample}</span>
                      </span>
                    </span>
                  ))}
                </label>
              );
            })}
          </div>
        )}

        {v.draft || busy !== "draft" ? (
          <textarea
            value={shown}
            onChange={(e) => save(bakeFills(v, e.target.value))}
            disabled={sentLike}
            aria-label="답변 초안 (빈칸에 적은 말이 들어간 보낼 글)"
            rows={Math.min(16, Math.max(6, shown.split("\n").length + 1))}
            placeholder={v.status === "new" ? "아직 초안이 없어요 — 아래 '초안 만들기'를 눌러 주세요" : ""}
            className={FIELD + " leading-relaxed"}
          />
        ) : null}
        {stuck.length > 0 && (
          <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-900">
            <AlertTriangle size={12} className="mt-px shrink-0" />
            <span>빈칸에 넣은 말이 앞뒤 글자와 겹친 채 남아 있어요: {stuck.map((c) => `'${c}'`).join(" · ")} — 초안에서 하나를 빼 주세요</span>
          </p>
        )}
        {open.length > 0 && v.draft && <p className="text-[11px] text-amber-700">빈칸 {open.length}개를 채우면 보낼 수 있어요: {open.map((b) => b.key).join(" · ")}</p>}

        {/* 11/11 세원 "계좌 오면 [다음 답]" — 손님 답을 받은 뒤 보낼 글을 카드에 맡겨 둔다(지금은 안 보냄) */}
        {v.nextReply?.text && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-sky-900">다음 답</span>
              <span className="text-sky-800">{v.nextReply.when || "손님 답이 오면"} 보낼 글 · 지금은 안 보내요{v.nextReply.by ? ` · ${v.nextReply.by}` : ""}</span>
              <span className="ml-auto flex gap-1.5">
                <button type="button" onClick={() => copyText(v.nextReply.text).then((ok) => ok && onMsg("다음 답을 복사했어요."))} className="flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2 py-1 text-sky-800">
                  <Copy size={11} /> 복사
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!sentLike && v.draft && !window.confirm("지금 초안을 이 '다음 답'으로 바꿀까요? (지금 초안은 아직 안 보냈어요)")) return;
                    save({ draft: v.nextReply.text, blanks: [], fills: {}, dups: [], confirmed: false, status: "ready", final: "", approvedAt: "", nextReply: null, nextUsed: { ...v.nextReply, usedAt: new Date().toISOString() } }, true);
                    onMsg("다음 답을 초안으로 옮겼어요 — 확인하고 보낼 목록에 넣어 주세요.");
                  }}
                  className="rounded-lg bg-sky-700 px-2.5 py-1 font-semibold text-white"
                >
                  이 글을 초안으로
                </button>
              </span>
            </div>
            <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-stone-700">{v.nextReply.text}</p>
          </div>
        )}

        <label className="block">
          <span className="mb-0.5 block text-[11px] font-medium text-stone-500">확인 근거 · 메모 (고객에겐 안 가요)</span>
          <input value={v.basis || ""} onChange={(e) => save({ basis: e.target.value })} placeholder="예: 넥스트팩 출고 10/14 확인, 송장 받음" className={FIELD} />
        </label>

        {!sentLike && (
          <div className="flex flex-wrap items-center gap-2">
            <input value={instruct} onChange={(e) => setInstruct(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && redraft()} placeholder="다시 쓸 때 바랄 것 (선택) — 예: 더 짧게, 반품으로 안내" className={FIELD + " min-w-0 flex-1"} />
            <button type="button" onClick={redraft} disabled={busy === "draft"} className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:border-rose-300 disabled:opacity-50">
              <Wand2 size={14} /> {v.draft ? "초안 다시 만들기" : "초안 만들기"}
            </button>
          </div>
        )}
        {err && <p className="text-xs text-rose-700">{err}</p>}
      </section>
      )}

      {clo ? null : !sentLike ? (
        <footer className="space-y-3 border-t border-stone-100 pt-3">
          <label className="flex cursor-pointer items-start gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={!!v.confirmed} onChange={(e) => save({ confirmed: e.target.checked }, true)} disabled={!v.draft} className="mt-0.5 accent-rose-700" />
            <span>
              답변 내용과 이 고객에게 맞는 <b>배송비 · 반품 방식 · 일정</b>을 확인했어요
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => window.confirm("이 문의를 지울까요? (답변하지 않고 목록에서 뺄 때)") && D.dropItem(x.id)} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-stone-400 hover:text-rose-700">
              <Trash2 size={13} /> 지우기
            </button>
            <button type="button" onClick={markDone} className="rounded-lg px-2 py-1.5 text-xs text-stone-500 hover:text-stone-800" title="다른 곳에서 이미 답했을 때">
              이미 답했어요
            </button>
            <span className="ml-auto flex flex-wrap gap-2">
              {auto ? (
                <button type="button" onClick={send} disabled={!ready || busy === "send"} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-stone-300">
                  {busy === "send" ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} 보낼 목록에 넣기
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => copyDone(false)} disabled={!v.draft} className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm font-medium text-stone-700 disabled:opacity-50">
                    {copied ? <Check size={15} /> : <Copy size={15} />} 복사만
                  </button>
                  <button type="button" onClick={() => copyDone(true)} disabled={!ready} className="flex items-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:bg-stone-300">
                    <Copy size={15} /> 복사하고 처리 완료
                  </button>
                </>
              )}
            </span>
          </div>
          {!ready && v.draft && <p className="text-right text-[11px] text-stone-400">{open.length ? "빈칸을 채우고" : ""} 위 '확인했어요'를 체크하면 {auto ? "보낼" : "처리할"} 수 있어요</p>}
        </footer>
      ) : (
        <footer className="space-y-2 border-t border-stone-100 pt-3">
          <p className="flex items-center gap-1.5 text-sm text-stone-700">
            {v.status === "approved" ? (
              <>
                <Send size={15} className="text-sky-700" /> 보낼 목록에 있어요 — '보낼 준비'에서 [한꺼번에 보내기]를 누르면 {chName}로 나가요
              </>
            ) : v.status === "sending" ? (
              <>
                <Loader2 size={15} className="animate-spin text-sky-700" /> {v.channel === "kakao" ? kakaoWait(kakaoNext) : pcOn ? `사무실 PC가 ${chName}로 보내는 중이에요` : `사무실 PC가 켜지면 ${chName}로 보내요`}
              </>
            ) : (
              <>
                <CircleCheck size={15} className="text-emerald-600" /> {v.status === "sent" ? `${chName}로 보냈어요 ${when(v.sentAt)}` : `처리 완료 ${when(v.doneAt)}`}
              </>
            )}
          </p>
          {v.error && <p className="text-xs text-rose-700">보내기 실패: {v.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => copyDone(false)} className="flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600">
              {copied ? <Check size={13} /> : <Copy size={13} />} 보낸 글 복사
            </button>
            {v.status === "approved" && (
              <button type="button" onClick={unapprove} className="flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600">
                <Undo2 size={13} /> 보낼 목록에서 빼고 고치기
              </button>
            )}
            {!["sending", "approved"].includes(v.status) && (
              <button type="button" onClick={reopen} className="flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600">
                <Undo2 size={13} /> 다시 답할 문의로
              </button>
            )}
          </div>
        </footer>
      )}
    </article>
  );
}

// ------------------------------------------------------------------ 문의 붙여넣기 (카톡·톡톡·인스타·전화)

function AddSheet({ init, D, products, onClose, onAdded }) {
  const [channel, setChannel] = useState(() => {
    try {
      return localStorage.getItem("poclo_cs_channel") || "kakao";
    } catch {
      return "kakao";
    }
  });
  const [customer, setCustomer] = useState("");
  const [text, setText] = useState(init.text || "");
  const [images, setImages] = useState(init.images || []);
  const [prod, setProd] = useState("");
  const [prodPick, setProdPick] = useState(null); // {no,name}
  const [orderNo, setOrderNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const file = useRef(null);

  const addFiles = async (files) => {
    const imgs = [...files].filter((f) => f.type?.startsWith("image/")).slice(0, 4 - images.length);
    const urls = await Promise.all(imgs.map((f) => shrink(f).catch(() => null)));
    setImages((p) => [...p, ...urls.filter(Boolean)].slice(0, 4));
  };
  // 창이 열린 동안 Ctrl+V — 캡처는 쌓고, 글은 칸에
  useEffect(() => {
    const onPaste = async (e) => {
      const c = clipImages(e.clipboardData);
      if (!c.files.length && !c.urls.length) return;
      e.preventDefault();
      e.stopPropagation();
      await addFiles(await filesOf(c));
    };
    window.addEventListener("paste", onPaste, true);
    return () => window.removeEventListener("paste", onPaste, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = useMemo(() => {
    const w = prod.trim().replace(/\s+/g, "").toLowerCase();
    if (!w || prodPick || /^\d+$/.test(w) || /^https?:/.test(w)) return [];
    return products.filter((p) => String(p.name || "").replace(/\s+/g, "").toLowerCase().includes(w)).slice(0, 6);
  }, [prod, prodPick, products]);

  const go = async () => {
    if (!text.trim() && !images.length) return setErr("문의 글을 붙여넣거나 캡처를 넣어 주세요.");
    setBusy(true);
    setErr("");
    try {
      localStorage.setItem("poclo_cs_channel", channel);
    } catch {
      /* 무시 */
    }
    const url = prodPick ? productUrl(prodPick.no) : productUrl(prod);
    const base = {
      id: newId("cs"),
      channel,
      customer: customer.trim(),
      message: text.trim(),
      product: prodPick ? { no: prodPick.no, name: prodPick.name, url } : url ? { url } : prod.trim() ? { name: prod.trim() } : null,
      orderNo: orderNo.trim(),
      at: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      status: "drafting",
    };
    try {
      const r = await draftApi({ ...requestOf(base, D.tpl, {}, D.stock, D.learn, D.inbound, D.voice, D.answers), images });
      const item = applyDraft(base, r);
      await D.saveItem(item);
      // 주문번호가 있으면 사무실 PC 가 카페24 주문을 찾아 붙인다(배송 상태·송장)
      if (item.orderNo && /\d{8}-\d{5,}/.test(item.orderNo)) await D.enqueue({ id: item.id, kind: "lookup", orderNo: item.orderNo });
      onAdded(item.id);
      onClose();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet onClose={onClose}>
      <SheetHead title="문의 붙여넣기" onClose={onClose} />
      <div
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          addFiles(e.dataTransfer?.files || []);
        }}
      >
        <div>
          <div className="mb-1 text-xs font-semibold text-stone-500">어디로 온 문의예요?</div>
          <div className="flex flex-wrap gap-1.5">
            {CHANNELS.filter((c) => !c.auto).map((c) => (
              <button key={c.k} type="button" onClick={() => setChannel(c.k)} aria-pressed={channel === c.k} className={"rounded-full border px-3 py-1.5 text-xs font-medium " + (channel === c.k ? "border-rose-700 bg-rose-700 text-white" : "border-stone-200 bg-white text-stone-600")}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-stone-500">고객이 보낸 말</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="채팅에서 고객 말을 복사해 붙여넣어요. 캡처라면 아래에 붙여넣기(Ctrl+V)만 해도 돼요." className={FIELD + " leading-relaxed"} />
        </label>
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>캡처 {images.length > 0 && `${images.length}장`}</span>
            <button type="button" onClick={() => file.current?.click()} className="flex items-center gap-1 font-medium text-stone-500 hover:text-stone-800">
              <ImagePlus size={13} /> 사진 고르기
            </button>
          </div>
          {images.length ? (
            <div className="flex flex-wrap gap-2">
              {images.map((s, i) => (
                <span key={i} className="relative">
                  <img src={s} alt="" className="h-24 w-auto rounded-lg border border-stone-200 object-cover" />
                  <button type="button" onClick={() => setImages((p) => p.filter((_, k) => k !== i))} aria-label="빼기" className="absolute -top-1.5 -right-1.5 rounded-full bg-stone-800 p-0.5 text-white">
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-stone-300 px-3 py-4 text-center text-xs text-stone-400">채팅 캡처를 Ctrl+V · 끌어다 놓기 (4장까지) — 글만 읽고 사진은 보관하지 않아요</p>
          )}
          <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => (addFiles(e.target.files || []), (e.target.value = ""))} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-500">고객 이름 (선택)</span>
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="예: 혜원" className={FIELD} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-500">주문번호 (선택)</span>
            <input value={orderNo} onChange={(e) => setOrderNo(e.target.value)} placeholder="예: 20261012-0000123" className={FIELD} />
          </label>
        </div>
        <label className="relative block">
          <span className="mb-1 block text-xs font-semibold text-stone-500">상품 (선택 — 사이즈·소재 문의면 넣어 주세요)</span>
          <input
            value={prodPick ? prodPick.name : prod}
            onChange={(e) => (setProdPick(null), setProd(e.target.value))}
            placeholder="상품 이름 · 상품 번호 · 링크"
            className={FIELD}
          />
          {matches.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1 shadow-lg">
              {matches.map((p) => (
                <li key={p.no}>
                  <button type="button" onClick={() => setProdPick({ no: p.no, name: p.name })} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-stone-50">
                    {p.image && <img src={p.image} alt="" className="h-8 w-6 rounded object-cover" />}
                    <span className="truncate">{p.name}</span>
                    <span className="ml-auto text-xs text-stone-400">{p.no}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </label>
        {err && <p className="text-xs text-rose-700">{err}</p>}
      </div>
      <footer className="shrink-0 border-t border-stone-200 p-3">
        <button type="button" onClick={go} disabled={busy} className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-700 py-3 text-sm font-semibold text-white disabled:bg-stone-300">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} {busy ? "초안 쓰는 중… (10~30초)" : "초안 만들기 · 약 30~70원"}
        </button>
      </footer>
    </Sheet>
  );
}

// ------------------------------------------------------------------ 답변 틀

function TemplateSheet({ tpl, learn, onSave, onClose }) {
  const [t, setT] = useState(() => JSON.parse(JSON.stringify(tpl)));
  const [openType, setOpenType] = useState(t.items[0]?.type || "");
  const [saving, setSaving] = useState(false);
  const setItem = (id, patch) => setT((p) => ({ ...p, items: p.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  return (
    <Sheet onClose={onClose} wide>
      <SheetHead title="답변 틀" onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        <p className="text-xs leading-relaxed text-stone-500">
          AI가 초안을 쓸 때 이 틀을 바탕으로 써요. <b>답변의 질은 여기서 정해져요</b> — 우리 몰이 실제로 쓰는 말투·규정으로 고쳐 주세요. 모르는 금액·날짜는 [대괄호]로 두면 초안에 빈칸으로 남아요.
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-stone-500">CS 지침서 — AI가 가장 먼저 읽어요 (말투 · 사실 확인 · 하자·오배송·품절·지연·교환반품·취소 기준)</span>
          <textarea value={t.guide || ""} onChange={(e) => setT({ ...t, guide: e.target.value })} rows={14} className={FIELD + " font-mono text-xs leading-relaxed"} />
        </label>
        {(learn?.items || []).length > 0 && (
          <details className="rounded-xl border border-stone-200 bg-stone-50/60 p-3">
            <summary className="cursor-pointer text-xs font-semibold text-stone-600">세원이 고친 기록 {learn.items.length}개 — 다음 초안에 예시로 들어가요 · 자주 고치는 건 위 지침서에 옮겨 주세요</summary>
            <ul className="mt-2 space-y-2">
              {learn.items.slice(0, 20).map((l) => (
                <li key={l.id} className="rounded-lg bg-white p-2 text-[11px] leading-relaxed">
                  <div className="mb-1 font-semibold text-stone-500">
                    {l.type || "유형 없음"} · {l.product || ""} · {when(l.at)}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <p className="whitespace-pre-wrap text-stone-400 line-through decoration-stone-300">{l.before}</p>
                    <p className="whitespace-pre-wrap text-stone-800">{l.after}</p>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-500">인사</span>
            <input value={t.greeting} onChange={(e) => setT({ ...t, greeting: e.target.value })} className={FIELD} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-stone-500">맺음</span>
            <input value={t.closing} onChange={(e) => setT({ ...t, closing: e.target.value })} className={FIELD} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-stone-500">말투</span>
          <textarea value={t.tone} onChange={(e) => setT({ ...t, tone: e.target.value })} rows={2} className={FIELD} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-stone-500">우리 쇼핑몰 규정 (AI는 사실을 여기서만 가져와요)</span>
          <textarea value={t.policy} onChange={(e) => setT({ ...t, policy: e.target.value })} rows={9} className={FIELD + " font-mono text-xs leading-relaxed"} />
        </label>
        <div>
          <div className="mb-1 text-xs font-semibold text-stone-500">유형별 틀</div>
          <div className="flex flex-wrap gap-1.5">
            {t.items.map((x) => (
              <button key={x.id} type="button" onClick={() => setOpenType(x.type)} aria-pressed={openType === x.type} className={"rounded-full border px-3 py-1.5 text-xs font-medium " + (openType === x.type ? "border-stone-800 bg-stone-800 text-white" : "border-stone-200 bg-white text-stone-600")}>
                {x.type}
              </button>
            ))}
          </div>
          {t.items
            .filter((x) => x.type === openType)
            .map((x) => (
              <div key={x.id} className="mt-3 space-y-2 rounded-xl border border-stone-200 p-3">
                <input value={x.title || ""} onChange={(e) => setItem(x.id, { title: e.target.value })} placeholder="예: 배송 언제 와요?" className={FIELD + " font-semibold"} />
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-stone-500">순서 · 지킬 것 (까다로운 유형일수록 순서를 박아 두면 사고가 안 나요)</span>
                  <textarea value={x.rules || ""} onChange={(e) => setItem(x.id, { rules: e.target.value })} rows={5} className={FIELD + " leading-relaxed"} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-stone-500">예시 답변 (있으면 말투를 그대로 따라 해요)</span>
                  <textarea value={x.body || ""} onChange={(e) => setItem(x.id, { body: e.target.value })} rows={6} placeholder="실제로 보내던 답변을 하나 붙여넣어 주세요" className={FIELD + " leading-relaxed"} />
                </label>
              </div>
            ))}
        </div>
      </div>
      <footer className="shrink-0 border-t border-stone-200 p-3">
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            await onSave(t);
            setSaving(false);
            onClose();
          }}
          className="w-full rounded-xl bg-rose-700 py-3 text-sm font-semibold text-white disabled:bg-stone-300"
        >
          저장
        </button>
      </footer>
    </Sheet>
  );
}
