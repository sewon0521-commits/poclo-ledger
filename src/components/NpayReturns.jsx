import { useEffect, useState } from "react";
import { PackageCheck, RefreshCw, AlertTriangle, CircleCheck, Clock3, Truck, ExternalLink, ChevronDown, Check as CheckIcon } from "lucide-react";
import { loadKey, changeKey, onSettingsChange, watchKeys, photoUrls } from "../lib/shoot";
import { BigSlides } from "./ContentBits";
import { when } from "../lib/cs";
import { newId } from "../lib/id";
import { firstShip, npMatch } from "../lib/returns";

/**
 * CS 관리 › 반품·교환 맨 위 — 네이버페이 반품 수거완료 확인 (11/28 세원 방향성 창).
 * "반품수거완료 뜨면 확인해서 erp에 알려줘 · 넥스트팩에서 양품화 됐는지 · 반품 배송비가 환불금 공제예정이면 그냥 반품 완료처리,
 *  반품사유가 단순변심 외(제품불량 등)면 확인 — 고객이 반품비 안 내려고 그렇게 신청한 걸 수도."
 * 사무실 PC poclo-cafe24/npay_returns.py 가 30분마다(9~22시) settings npay_returns 에 — 네이버페이센터 반품관리(요청·수거중·수거완료) +
 * 반품배송비 창(결제방법) + 넥스트팩 '반품 내역'(np_returns).
 *
 * 12/3 세원 "네이버페이 반품건도 버튼 만들어줘. 누르면 반품 완료 처리할 수 있게. 파손 및 불량건이나 판매자한테 직접 송금건은 내가 한번 더 확인하고" (방향성 전달):
 *   칸 = 바로 완료 가능(ok) · 세원 확인 필요(check + wait = 넥스트팩 검수 전) · 수거 전 · 처리됨(수거완료 목록에서 빠짐, 3일).
 *   줄마다 [네이버페이에서 완료 처리] = 상품주문번호를 복사하고 반품관리를 새 탭으로 연다(네이버페이센터는 줄마다 열 주소가 없다 — 화면 주소가 안 바뀜, 12/3 확인).
 *   확인 필요 칸은 [확인함]을 켜야 단추가 켜진다. ⛔ '반품 완료처리'(= 환불)는 세원이 네이버페이센터에서 직접 — 자동 클릭 없음.
 * 12/3 밤 세원 "반품교환에서 네이버페이 양품화 완료된것만 네이버페이에서 완료처리 가능하게" (방향성 전달):
 *   단추는 넥스트팩 반품 내역 상태에 '양품'이 있을 때만(npYang). PC 의 grade 는 '수거완료'도 good 으로 보지만 화면은 그걸 양품으로 안 친다 —
 *   양품이 아니면(검수 전·이동 중·수거완료·보류·불량·넥스트팩에서 못 찾음) 단추를 끄고 이유 한 줄, [확인했어요]를 켜도 안 켜짐.
 *   PC 가 ok 로 본 줄도 양품이 아니면 화면에선 '넥스트팩 검수 전'(확인 필요 칸)으로 옮긴다(vOf). PC 코드는 그대로.
 * 12/25 세원 "네이버페이에서 완료 처리 누르면 너가 어사이드 반품 완료 쪽으로 들어가서 직접 반품 완료 눌러줘" →
 *   [네이버페이에서 완료 처리] = 확인 창 → settings npay_done {items:{상품주문번호:{status}}} + cs_queue npay_done → 사무실 PC(poclo-cafe24 npay_act.handle_done)가
 *   반품관리 '반품수거완료'에서 그 줄만 골라 [반품 완료처리] → 네이버 확인 창 글이 늘 뜨던 그 글일 때만 '확인' → 목록에서 빠졌는지 다시 읽음. 사유·반품비·금액이 화면과 다르면 안 누른다.
 *   ⛔ 일꾼 혼자 누르는 길 없음. PC 가 예전 코드(caps npDone 없음)면 예전처럼 네이버페이센터를 연다.
 * 12/29 세원 "이런 사람들 다 확인 필요라고 뜨는거야?" → '세원 확인 필요'에는 정말 볼 것(변심 외 사유 · 공제 아님 · 넥스트팩 불량·보류)만.
 *   넥스트팩 검수를 기다리는 줄은 '넥스트팩 검수 전' 칸(접힘)으로 나눔 — 양품이 되면 '바로 완료 가능'으로 저절로 간다.
 *   반품비 결제방법을 PC 가 아직 안 읽은 줄(한 번에 14줄까지 읽음)도 확인할 일이 아니라 기다리는 줄(feeSoon). 읽기 전엔 양품이어도 단추를 안 켠다.
 * 12/29 세원 "cs관리 반품 교환 풀네임으로 나오게 만들어. 졸라 헷갈려." → PC 가 적는 buyer 는 '김*하'라, 같은 주문의 카페24 반품 줄(returns_live 이름)로 온전한 이름을 보여 준다(withName).
 *   저장값은 그대로 두고 화면에서만 잇는다. 이름은 카드 맨 위 굵게.
 */
const NPAY_RETURN_URL = "https://admin.pay.naver.com/o/v3/claim/return";
const V = {
  ok: { label: "완료 처리해도 돼요", tone: "bg-emerald-100 text-emerald-800", Icon: CircleCheck },
  check: { label: "확인 필요", tone: "bg-rose-100 text-rose-800", Icon: AlertTriangle },
  wait: { label: "넥스트팩 검수 전", tone: "bg-amber-100 text-amber-900", Icon: Clock3 },
  pickup: { label: "수거 전", tone: "bg-stone-100 text-stone-600", Icon: Truck },
  done: { label: "처리됨", tone: "bg-stone-100 text-stone-500", Icon: CheckIcon },
};
const STAGE = { req: "반품요청", pickup: "수거중", collected: "수거완료" };
const minsSince = (t) => (Date.now() - new Date(t).getTime()) / 60000;
const md = (s) => (s ? `${+s.slice(5, 7)}/${+s.slice(8, 10)}` : "");
const won = (n) => `${Number(n || 0).toLocaleString()}원`;
const cleanName = (p) => String(p || "").replace(/^\s*(\[[^\]]*\]\s*)+/, "");
const feeHowShort = (h) => String(h || "").replace(/\s*\(.*\)\s*$/, "").trim();
const isDeduct = (r) => /공제/.test(r.feeHow || "");
/** 반품비를 손님이 판매자에게 따로 보내는 방식(공제가 아님) */
const isDirect = (r) => !!r.fee && /송금|직접|계좌|입금/.test(r.feeHow || "");
/**
 * 환불 예정(대략) — 상품 금액에서 공제 반품비·기타 반품비를 뺀다.
 * 12/25 네이버 건별 정산내역으로 확인: 7만 원 미만 전체 반품은 처음 낸 배송비 3,000원도 돌려주고 왕복 7,000원을 뺀다(반품비 7,000 = 전체 반품일 때만).
 *   처음 낸 배송비(shipBack)는 returns_live 같은 주문에서(withShip) — 무료배송 주문·부분 반품은 0.
 */
function refundOf(r) {
  if (!r.amount) return null;
  const fee = isDeduct(r) ? Number(r.feeBilled ?? r.fee ?? 0) : 0;
  const etc = Number(r.etcFee || 0);
  const ship = fee === 7000 ? Number(r.shipBack || 0) : 0;
  return { total: r.amount + ship - fee - etc, fee, etc, ship };
}
/** 넥스트팩 양품화 완료 — 상태 글에 '양품'이 있고 불량·보류가 아님 ('수거완료'·'반품완료'만으로는 아님) */
const npYang = (np) => !!np && /양품/.test(np.stat || "") && !/불량|보류/.test(np.stat || "") && np.grade !== "bad" && np.grade !== "hold";
/** 양품이 아니면 단추를 끄는 이유 한 줄 */
function npBlock(r) {
  const np = r.np;
  if (npYang(np)) return "";
  if (!np) return "넥스트팩에서 아직 못 찾았어요 — 양품 되면 켜져요";
  const st = np.stat || "상태 모름";
  if (np.grade === "bad" || /불량/.test(st)) return `넥스트팩 ${st} — 불량 판정이라 단추를 꺼 뒀어요(넥스트팩·손님과 먼저 정리)`;
  if (np.grade === "hold" || /보류/.test(st)) return `넥스트팩 ${st} — 보류예요, 양품 되면 켜져요`;
  return `넥스트팩 ${st} — 아직 양품화 전이에요, 양품 되면 켜져요`;
}
/** 처음 낸 배송비를 네이버가 돌려주나 — 카페24 같은 주문(mno)이 배송비를 냈고 전체 반품(남는 상품 0)일 때만 */
function withShip(r, liveRows) {
  const o = String(r.orderNo || "");
  const live = o && liveRows.find((x) => x.kind === "R" && String(x.mno || "") === o);
  return live && !(Number(live.keep) > 0) ? { ...r, shipBack: firstShip(live) } : r;
}
/**
 * 손님 온전한 이름 — returns_live 같은 주문(mno)의 이름. 가린 이름(김*하)과 맞는 줄을 먼저.
 * returns_live 는 '받는 분'이라 주문한 분과 다를 수 있다 → 그땐 받는 분 이름 + 주문한 분(가린 이름)을 같이.
 */
function withName(r, liveRows) {
  const o = String(r.orderNo || "");
  const names = o ? liveRows.filter((x) => x.name && (String(x.mno || "") === o || (x.items || []).some((it) => String(it.np || "") === o))).map((x) => x.name) : [];
  if (!names.length) return { ...r, who: r.buyer || "" };
  const shape = [...String(r.buyer || "")];
  const fits = (n) => [...n].length === shape.length && shape.every((c, i) => c === "*" || c === [...n][i]);
  const hit = names.find(fits);
  return hit || !r.buyer ? { ...r, who: hit || names[0] } : { ...r, who: names[0], orderedBy: r.buyer };
}
/**
 * 12/4 넥스트팩 줄을 PC 가 못 맞췄으면(np 없음) 화면에서 한 번 더 — 11/28 새 '반품 내역' 뒤로 PC 가 줄을 잘못 읽어(주문번호 없음 · 상품 '이름반품')
 * 9줄이 전부 np 없음이었다. 넥스트팩은 네이버페이 주문을 네이버 주문번호(= 이 줄 orderNo = returns_live mno)로 적는다(12/4 화면 글 확인).
 * ① np_returns 에 같은 주문번호 ② 없으면 returns_live 의 같은 주문(mno)을 찾아 반품·교환 칸과 같은 맞추기(lib/returns npMatch — 이름 + 종류).
 * 판단은 PC judge 와 같게: 다른 걸림(why)이 없고 '넥스트팩 못 찾음'으로 wait 였던 수거완료 줄만 grade 로 ok · check · wait.
 */
function withNp(r, npRows, liveRows) {
  if (r.np || !r.orderNo || r.verdict === "done") return r;
  const o = String(r.orderNo);
  // 넥스트팩은 같은 반품을 두 줄로 적기도 한다 — 수거 때 네이버 번호 줄('수거완료') · 검수 뒤 카페24 번호 줄('양품 완료', 12/4 변지선·지미정·이진주)
  //   → 카페24 주문을 찾으면 lib/returns npMatch(두 번호 다 + 이름, 최근 것)로, 못 찾으면 네이버 번호 줄만
  const live = liveRows.find((x) => x.kind === "R" && (String(x.mno || "") === o || (x.items || []).some((it) => String(it.np || "") === o)));
  const hit = live
    ? npMatch(live, npRows)
    : npRows.filter((x) => x.kind === "return" && String(x.order || "") === o).sort((a, b) => String(b.on || "").localeCompare(String(a.on || "")))[0] || null;
  if (!hit) return r;
  const np = { stat: hit.stat || hit.note || "", grade: hit.grade || "", on: hit.on || "", order: hit.order || "", from: "ERP" };
  if (r.stage !== "collected" || r.verdict !== "wait" || (r.why || []).length) return { ...r, np };
  const why = np.grade === "bad" ? ["넥스트팩 검수 결과 불량"] : np.grade === "hold" ? ["넥스트팩 검수 보류"] : [];
  return { ...r, np, why: why.length ? why : r.why, verdict: why.length ? "check" : np.grade === "good" ? "ok" : "wait" };
}
/** 반품비 결제방법이 '아직 안 읽힌' 줄 — PC 가 세 번 열어도 못 읽은 것(feeTry 3)만 확인할 일로 남긴다 */
const FEE_LINE = /결제 방법(을 못|은 아직 안) 읽었어요/;
function feeSoon(r) {
  if (r.feeHow || Number(r.feeTry || 0) >= 3 || !(r.why || []).some((w) => FEE_LINE.test(w))) return r;
  const why = r.why.filter((w) => !FEE_LINE.test(w));
  return { ...r, why, feeLater: true, verdict: r.verdict === "check" && !why.length ? "wait" : r.verdict };
}
/** 화면에서 쓰는 판단 — PC 가 ok 로 봐도 양품이 아니면 검수 전 */
const vOf = (r) => (r.verdict === "ok" && !npYang(r.np) ? "wait" : r.verdict);
const sectionOf = (r) => {
  const v = vOf(r);
  return V[v] ? v : "pickup";
};

/** 이 기기에 남기는 것 — 확인함·연 시각(새로고침해도 유지) */
function useLocal(key) {
  const [v, setV] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "{}");
    } catch {
      return {};
    }
  });
  const put = (id, val) =>
    setV((s) => {
      const n = { ...s };
      if (val == null) delete n[id];
      else n[id] = val;
      try {
        localStorage.setItem(key, JSON.stringify(n));
      } catch {
        /* 저장 못 해도 화면은 그대로 */
      }
      return n;
    });
  return [v, put];
}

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

export default function NpayReturns({ online }) {
  const [v, setV] = useState(null);
  const [npv, setNpv] = useState(null); // 12/4 넥스트팩 반품 내역 · 카페24 반품 줄 — PC 가 못 맞춘 줄을 화면에서 맞추려고(withNp)
  const [live, setLive] = useState(null);
  const [jobs, setJobs] = useState(null); // 12/25 완료 처리 맡긴 것(npay_done)
  const [caps, setCaps] = useState(null);
  const [msg, setMsg] = useState("");
  const [confirmed, setConfirmed] = useLocal("poclo_npr_confirmed");
  const [opened, setOpened] = useLocal("poclo_npr_opened");
  const [showWait, setShowWait] = useState(false);
  const [showPickup, setShowPickup] = useState(false);
  const [showDone, setShowDone] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => loadKey("npay_returns", online, null).then((x) => alive && setV(x)).catch(() => {});
    const loadNp = () => loadKey("np_returns", online, { rows: [] }).then((x) => alive && setNpv(x)).catch(() => {});
    const loadLive = () => loadKey("returns_live", online, { rows: [] }).then((x) => alive && setLive(x)).catch(() => {});
    const loadJobs = () => loadKey("npay_done", online, { items: {} }).then((x) => alive && setJobs(x)).catch(() => {});
    const loadCaps = () => loadKey("cs_worker", online, {}).then((x) => alive && setCaps(x?.caps || [])).catch(() => {});
    load();
    loadNp();
    loadLive();
    loadJobs();
    loadCaps();
    const off4 = watchKeys(["npay_done"], loadJobs, 5000);
    const off1 = onSettingsChange((k) => (k === "npay_returns" ? load() : k === "np_returns" ? loadNp() : k === "returns_live" ? loadLive() : k === "npay_done" ? loadJobs() : null));
    const off2 = watchKeys(["npay_returns"], load, 30000);
    const off3 = watchKeys(["np_returns"], loadNp, 60000);
    return () => {
      alive = false;
      off1();
      off2();
      off3();
      off4();
    };
  }, [online]);
  // 12/4 손님이 붙인 사진(판매자 귀책 사유) — 사무실 PC 가 reels/returns/<상품주문번호>-<n>.jpg 로 올리고 줄에 키(photos)만 남김
  const keySig = (v?.rows || []).flatMap((r) => r.photos || []).join(",");
  const [purls, setPurls] = useState({});
  useEffect(() => {
    if (!keySig) return;
    photoUrls(keySig.split(","), online).then(setPurls).catch(() => {});
  }, [keySig, online]);
  const rows = [...(v?.rows || [])].map((r) => withName(withShip(feeSoon(withNp(r, npv?.rows || [], live?.rows || [])), live?.rows || []), live?.rows || [])).sort((a, b) => String(a.collectedAt || a.requestedAt || "").localeCompare(String(b.collectedAt || b.requestedAt || "")));
  const sec = { ok: [], check: [], wait: [], pickup: [], done: [] };
  for (const r of rows) sec[sectionOf(r)].push(r);
  sec.done.sort((a, b) => String(b.doneAt || "").localeCompare(String(a.doneAt || "")));
  const refresh = async (text) => {
    await changeKey("cs_queue", online, (q) => ({ ...(q || {}), items: [...((q || {}).items || []), { id: newId("q"), kind: "npay_returns", at: new Date().toISOString() }] }), { items: [] });
    setMsg(text || "사무실 PC에 네이버페이 반품·넥스트팩 다시 읽기를 맡겼어요 — 1~2분 뒤 바뀌어요.");
  };
  const open = async (r) => {
    const ok = await copyText(r.id);
    setOpened(r.id, new Date().toISOString());
    setMsg(ok ? `상품주문번호 ${r.id} 를 복사했어요 — 열린 네이버페이센터에서 '반품수거완료' 누르고 Ctrl+F → Ctrl+V 로 그 줄을 찾아 체크 → [반품 완료처리]` : `상품주문번호 ${r.id} — 복사가 안 됐어요, 직접 보고 찾아 주세요`);
  };
  const canDo = !!caps?.includes("npDone");
  const jobOf = (r) => jobs?.items?.[r.id] || null;
  /** 12/25 확인 창 → 사무실 PC 에 맡김. 누르면 환불이라 금액·사유를 그대로 보여 주고 묻는다 */
  const finish = async (r, checked) => {
    const refund = refundOf(r);
    const lines = [
      `${r.who || "손님"} · ${cleanName(r.product)}`,
      `${r.option || ""}${r.qty > 1 ? ` · ${r.qty}장` : ""} · ${won(r.amount)}`,
      `사유: ${r.reason || "없음"} · 반품비 ${won(r.feeBilled ?? r.fee)}${r.feeHow ? ` (${feeHowShort(r.feeHow)})` : ""}`,
      refund ? `환불 예정: 약 ${won(refund.total)}` : "",
    ].filter(Boolean);
    if (!window.confirm(`네이버페이에서 반품 완료 처리할까요?\n\n${lines.join("\n")}\n\n※ 사무실 PC가 네이버페이센터에서 이 줄을 찾아 [반품 완료처리]를 눌러요.\n※ 누르면 손님에게 바로 환불되고, 되돌릴 수 없어요.`)) return;
    const at = new Date().toISOString();
    setJobs((j) => ({ ...(j || {}), items: { ...(j?.items || {}), [r.id]: { status: "queued", at } } }));
    try {
      await changeKey("npay_done", online, (x) => ({ ...(x || {}), items: { ...((x || {}).items || {}), [r.id]: { status: "queued", at, amount: r.amount, msg: "" } } }), { items: {} });
      const job = { id: newId("q"), kind: "npay_done", pid: r.id, at, expect: { reason: r.reason, fee: r.fee, amount: r.amount }, checked: !!checked, npOk: npYang(r.np) };
      await changeKey("cs_queue", online, (q) => ({ ...(q || {}), items: [...((q || {}).items || []), job] }), { items: [] });
      setMsg("사무실 PC에 맡겼어요 — 1~2분 뒤 이 줄에 결과가 떠요.");
    } catch (e) {
      setMsg(`맡기지 못했어요 — 다시 눌러 주세요 (${e.message || e})`);
    }
  };
  const card = (k, label, n, tone, box, onClick) => (
    <button type="button" key={k} onClick={onClick} disabled={!n} className={"rounded-xl px-3 py-2.5 text-left ring-1 disabled:cursor-default " + (n ? box : "bg-white ring-stone-200")}>
      <span className="block text-xs font-semibold text-stone-600">{label}</span>
      <span className={"block text-2xl leading-tight font-bold tabular-nums " + (n ? tone : "text-stone-300")}>{n}</span>
    </button>
  );
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <section className="mb-4 rounded-2xl border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4 pb-2">
        <PackageCheck size={17} className="text-green-700" />
        <h3 className="text-base font-bold text-stone-900">네이버페이 반품 — 완료 처리</h3>
        <span className="ml-auto flex items-center gap-1 text-[11px] text-stone-400">
          {v?.at ? `${when(v.at)} 읽음` : "아직 안 읽음"}
          <button type="button" onClick={() => refresh()} className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800">
            <RefreshCw size={11} /> 다시 읽기
          </button>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 px-4 pb-3 sm:grid-cols-4">
        {card("ok", "바로 완료 가능", sec.ok.length, "text-emerald-700", "bg-emerald-50/60 ring-emerald-200 hover:bg-emerald-50", () => jump("npr-ok"))}
        {card("check", "세원 확인 필요", sec.check.length, "text-rose-700", "bg-rose-50/60 ring-rose-200 hover:bg-rose-50", () => jump("npr-check"))}
        {card("wait", "넥스트팩 검수 전", sec.wait.length, "text-amber-700", "bg-white ring-stone-200 hover:bg-stone-50", () => (setShowWait(true), setTimeout(() => jump("npr-wait"), 50)))}
        {card("pickup", "수거 전", sec.pickup.length, "text-stone-600", "bg-white ring-stone-200 hover:bg-stone-50", () => (setShowPickup(true), setTimeout(() => jump("npr-pickup"), 50)))}
      </div>
      {sec.ok.length + sec.check.length > 0 && (
        <div className="mx-4 mb-3 rounded-xl bg-stone-50 px-3.5 py-2.5 text-[13px] text-stone-700 ring-1 ring-stone-200">
          {canDo ? (
            <>
              <b className="text-stone-900">[네이버페이에서 완료 처리]를 누르면 사무실 PC가 네이버페이센터에 들어가 대신 눌러요.</b> 확인 창에서 금액을 보고 '확인'한 줄만 하고, 누르면 손님에게 바로 환불돼요(되돌릴 수 없음). 사유·반품비·금액이 화면과 다르면 누르지 않고 이유를 알려 줘요.
            </>
          ) : (
            <>
              <b className="text-stone-900">사무실 PC 일꾼(PocloReels)을 다시 켜면 여기서 바로 완료 처리할 수 있어요.</b> 그 전엔 [네이버페이에서 완료 처리]를 누르면 상품주문번호가 복사되고 반품관리가 새 탭으로 열려요 — '반품수거완료' → Ctrl+F · Ctrl+V 로 그 줄 찾기 → <b>[반품 완료처리]</b>.
            </>
          )}
        </div>
      )}
      {msg && <p className="mx-4 mb-2 rounded-lg bg-sky-50 px-3 py-1.5 text-xs text-sky-900">{msg}</p>}
      {v?.error && <p className="mx-4 mb-2 rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-800">{v.error}</p>}
      {!rows.length ? (
        <p className="px-4 pb-4 text-sm text-stone-400">{v ? "지금은 네이버페이 반품이 없어요." : "사무실 PC가 처음 읽으면 여기에 떠요."}</p>
      ) : (
        <div className="space-y-4 px-3 pb-4 sm:px-4">
          {sec.ok.length > 0 && (
            <Section id="npr-ok" title="바로 완료 가능" n={sec.ok.length} hint="수거완료 · 단순 변심 · 반품비 환불금 공제 · 넥스트팩 양품화 완료" tone="text-emerald-800" dot="bg-emerald-500">
              {sec.ok.map((r) => (
                <NpayRow key={r.id} r={r} ready opened={opened[r.id]} onOpen={() => open(r)} onFinish={canDo ? () => finish(r, false) : null} job={jobOf(r)} urls={purls} />
              ))}
            </Section>
          )}
          {sec.check.length > 0 && (
            <Section id="npr-check" title="세원 확인 필요" n={sec.check.length} hint="변심 외 사유 · 반품비가 공제가 아님 · 넥스트팩 불량·보류 — 단추는 양품일 때만, 양품이면 [확인했어요]를 켜야 켜져요" tone="text-rose-800" dot="bg-rose-500">
              {sec.check.map((r) => (
                <NpayRow key={r.id} r={r} confirmable confirmed={!!confirmed[r.id]} onConfirm={(on) => setConfirmed(r.id, on ? new Date().toISOString() : null)} ready={!!confirmed[r.id]} opened={opened[r.id]} onOpen={() => open(r)} onFinish={canDo ? () => finish(r, !!confirmed[r.id]) : null} job={jobOf(r)} urls={purls} />
              ))}
            </Section>
          )}
          {sec.wait.length > 0 && (
            <div id="npr-wait" className="scroll-mt-4">
              <button type="button" onClick={() => setShowWait(!showWait)} className="flex w-full items-center gap-2 px-1 text-left">
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                <span className="shrink-0 text-sm font-bold text-stone-600">넥스트팩 검수 전 {sec.wait.length}건</span>
                <span className="text-[11px] text-stone-400">기다리면 돼요 — 양품이 되면 '바로 완료 가능'으로 저절로 올라가요</span>
                <ChevronDown size={14} className={"ml-auto shrink-0 text-stone-400 " + (showWait ? "rotate-180" : "")} />
              </button>
              {showWait && (
                <ul className="mt-2 space-y-2.5">
                  {sec.wait.map((r) => (
                    <NpayRow key={r.id} r={r} job={jobOf(r)} urls={purls} />
                  ))}
                </ul>
              )}
            </div>
          )}
          {sec.pickup.length > 0 && (
            <div id="npr-pickup" className="scroll-mt-4">
              <button type="button" onClick={() => setShowPickup(!showPickup)} className="flex w-full items-center gap-2 px-1 text-left">
                <span className="h-2 w-2 rounded-full bg-stone-400" />
                <span className="text-sm font-bold text-stone-600">수거 전 {sec.pickup.length}건</span>
                <span className="text-[11px] text-stone-400">반품요청·수거중 — 수거가 끝나야 완료 처리할 수 있어요</span>
                <ChevronDown size={14} className={"ml-auto text-stone-400 " + (showPickup ? "rotate-180" : "")} />
              </button>
              {showPickup && (
                <ul className="mt-2 space-y-2.5">
                  {sec.pickup.map((r) => (
                    <NpayRow key={r.id} r={r} urls={purls} />
                  ))}
                </ul>
              )}
            </div>
          )}
          {sec.done.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowDone(!showDone)} className="flex w-full items-center gap-2 px-1 text-left">
                <span className="h-2 w-2 rounded-full bg-stone-300" />
                <span className="text-sm font-bold text-stone-500">처리됨 {sec.done.length}건</span>
                <span className="text-[11px] text-stone-400">수거완료 목록에서 빠진 것(반품 완료처리 · 거부 · 교환으로 바뀜) — 3일 보여요</span>
                <ChevronDown size={14} className={"ml-auto text-stone-400 " + (showDone ? "rotate-180" : "")} />
              </button>
              {showDone && (
                <ul className="mt-2 divide-y divide-stone-100 rounded-xl bg-stone-50 px-3 py-1 text-xs text-stone-600">
                  {sec.done.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-2 py-1.5">
                      <span className="rounded-full bg-stone-200 px-1.5 py-px text-[10px] font-semibold text-stone-600">처리됨 {r.doneAt ? when(r.doneAt) : ""}</span>
                      <b className="text-sm text-stone-900">{r.who || "손님"}</b>
                      <span className="min-w-0 truncate text-stone-800">{cleanName(r.product)}</span>
                      <span>{r.option}</span>
                      <span className="ml-auto font-mono text-[11px] text-stone-400">{r.id}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Section({ id, title, n, hint, tone, dot, children }) {
  return (
    <div id={id} className="scroll-mt-4">
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1">
        <span className={"h-2 w-2 rounded-full " + dot} />
        <span className={"text-sm font-bold " + tone}>
          {title} <span className="tabular-nums">{n}건</span>
        </span>
        <span className="text-[11px] text-stone-500">{hint}</span>
      </div>
      <ul className="space-y-2.5">{children}</ul>
    </div>
  );
}

const BAR = { ok: "border-l-emerald-500", check: "border-l-rose-500", wait: "border-l-amber-400", pickup: "border-l-stone-300" };
function Check({ ok, wait, children }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={"flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white " + (ok ? "bg-emerald-500" : wait ? "bg-amber-400" : "bg-rose-500")}>{ok ? "✓" : wait ? "…" : "!"}</span>
      <span className={ok ? "text-stone-700" : wait ? "text-amber-800" : "font-semibold text-rose-700"}>{children}</span>
    </li>
  );
}
/** 12/4 손님 상세사유 + 첨부 사진 — 누르면 크게 */
function CustomerPhotos({ r, urls = {} }) {
  const [big, setBig] = useState(null);
  const keys = r.photos || [];
  const list = keys.map((k) => urls[k]).filter(Boolean);
  if (!r.reasonText && !keys.length) return null;
  return (
    <div className="mt-2 rounded-lg bg-rose-50/70 px-2.5 py-2">
      {r.reasonText && (
        <p className="text-xs text-stone-700">
          <b className="font-semibold text-stone-800">손님이 적은 사유</b> “{r.reasonText}”
        </p>
      )}
      {keys.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-rose-800">손님 사진 {keys.length}장</span>
          {keys.map((k, i) =>
            urls[k] ? (
              <button key={k} type="button" onClick={() => setBig(list.indexOf(urls[k]))} className="h-16 w-16 overflow-hidden rounded-lg ring-1 ring-stone-200 hover:ring-rose-400" aria-label={`손님 사진 ${i + 1} 크게 보기`}>
                <img src={urls[k]} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            ) : (
              <span key={k} className="h-16 w-16 rounded-lg bg-stone-200" />
            ),
          )}
          {r.photoN > keys.length && <span className="text-[11px] text-stone-500">({r.photoN}장 중 {keys.length}장만 받았어요)</span>}
        </div>
      )}
      {big != null && big >= 0 && <BigSlides urls={list} start={big} onClose={() => setBig(null)} />}
    </div>
  );
}

function NpayRow({ r, ready = false, confirmable = false, confirmed = false, onConfirm, opened, onOpen, onFinish, job, urls }) {
  const t = V[vOf(r)] || V.pickup;
  const simple = /단순\s*변심/.test(r.reason || "");
  const deduct = isDeduct(r);
  const direct = isDirect(r);
  const np = r.np;
  const npOk = npYang(np);
  const npWait = !npOk && !(np && (np.grade === "bad" || np.grade === "hold" || /불량|보류/.test(np.stat || "")));
  const block = npBlock(r) || (r.feeLater ? "반품비 내는 방법을 PC가 읽는 중이에요 — 읽으면 켜져요" : "");
  const refund = refundOf(r);
  const canAct = r.stage === "collected" && npOk && !r.feeLater && (ready || !confirmable);
  const jobMin = job ? minsSince(job.at) : 0;
  const working = !!job && (job.status === "queued" || job.status === "running") && jobMin < 30; // 30분 넘은 일감은 PC 가 안 돌린다 → 다시 누를 수 있게
  // 버튼 옆 한 줄 — 사유 · 반품비 결제방법 · 넥스트팩 · 환불 예정
  const summary = [
    `사유 ${r.reason || "없음"}`,
    `반품비 ${r.fee ? won(r.feeBilled ?? r.fee) : "0원"}${r.feeHow ? ` ${feeHowShort(r.feeHow)}` : ""}`,
    `넥스트팩 ${np ? `${np.stat || ""}${npOk && !/양품/.test(np.stat || "") ? "·양품" : ""}${np.on ? `(${md(np.on)})` : ""}` : r.stage === "collected" ? "아직 안 들어옴" : "수거 전"}`,
    refund ? `환불 예정 약 ${won(refund.total)}${refund.fee || refund.etc ? ` (상품 ${won(r.amount)}${refund.ship ? ` + 처음 배송비 ${won(refund.ship)}` : ""}${refund.fee ? ` − 반품비 ${won(refund.fee)}` : ""}${refund.etc ? ` − 기타 ${won(refund.etc)}` : ""})` : ""}` : "",
  ].filter(Boolean);
  return (
    <li className={"rounded-xl border border-l-4 border-stone-200 bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] " + (BAR[r.verdict] || BAR.pickup)}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <p className="mb-0.5 text-base font-bold text-stone-900">
            {r.who || "손님"}
            {r.orderedBy && <span className="ml-1.5 text-xs font-medium text-stone-500">받는 분 · 주문한 분 {r.orderedBy}</span>}
          </p>
          <p className="text-[15px] font-semibold break-keep text-stone-800" title={r.product}>
            {cleanName(r.product)}
          </p>
          <p className="text-sm text-stone-500">
            {r.option}
            {r.qty > 1 && ` · ${r.qty}장`}
            {r.amount ? ` · ${won(r.amount)}` : ""}
          </p>
        </div>
        <span className={"inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-bold " + t.tone}>
          <t.Icon size={13} /> {r.feeLater && npOk && vOf(r) === "wait" ? "반품비 읽는 중" : t.label}
        </span>
      </div>
      <ul className="mt-2 grid gap-1 text-[13px] sm:grid-cols-3">
        <Check ok={simple}>사유 {r.reason || "없음"}</Check>
        <Check ok={deduct} wait={(!r.fee && !r.feeHow) || r.feeLater}>
          반품비 {r.fee ? won(r.fee) : "0원"}
          {r.feeHow ? ` · ${feeHowShort(r.feeHow)}` : r.feeLater ? " · 내는 방법 읽는 중" : ""}
        </Check>
        <Check ok={npOk} wait={npWait}>
          넥스트팩 {np ? np.stat : r.stage === "collected" ? "아직 안 들어옴" : "수거 전"}
        </Check>
      </ul>
      {(r.why?.length > 0 || r.hint || direct) && (
        <ul className="mt-2 space-y-0.5 rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs">
          {(r.why || []).map((w, i) => (
            <li key={i} className="text-rose-700">
              · {w}
            </li>
          ))}
          {direct && <li className="font-semibold text-rose-800">· 반품비 {won(r.feeBilled ?? r.fee)}을 손님이 판매자에게 직접 보내는 방식이에요 — 통장에 입금됐는지 먼저 확인하고 눌러 주세요</li>}
          {r.hint && <li className="text-sky-800">· {r.hint}</li>}
        </ul>
      )}
      <CustomerPhotos r={r} urls={urls} />
      {r.stage === "collected" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-stone-100 pt-2.5">
          {confirmable && (
            <label className={"flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold ring-1 " + (confirmed ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-900 ring-amber-300")}>
              <input type="checkbox" checked={confirmed} onChange={(e) => onConfirm?.(e.target.checked)} className="accent-emerald-700" />
              {direct ? "반품비 입금까지 확인했어요" : "확인했어요"}
            </label>
          )}
          {canAct && onFinish ? (
            <button type="button" onClick={onFinish} disabled={working || job?.status === "done"} className="flex items-center gap-1.5 rounded-xl bg-green-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-green-800 disabled:bg-stone-300">
              {working ? <RefreshCw size={14} className="animate-spin" /> : <CircleCheck size={14} />} {working ? (job.status === "running" ? "네이버페이에서 처리하는 중…" : "맡김 — PC가 곧 해요") : job?.status === "done" ? "완료 처리됨" : "네이버페이에서 완료 처리"}
            </button>
          ) : canAct ? (
            <a
              href={NPAY_RETURN_URL}
              target="_blank"
              rel="noreferrer"
              onClick={() => onOpen?.()}
              className="flex items-center gap-1.5 rounded-xl bg-green-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-green-800"
            >
              <ExternalLink size={14} /> 네이버페이에서 완료 처리
            </a>
          ) : (
            <button type="button" disabled className="flex cursor-not-allowed items-center gap-1.5 rounded-xl bg-stone-200 px-3.5 py-2 text-sm font-semibold text-stone-400" title={block || "먼저 '확인했어요'를 켜 주세요"}>
              <ExternalLink size={14} /> 네이버페이에서 완료 처리
            </button>
          )}
          {!canAct && <span className={"w-full text-xs font-semibold " + (block ? (/불량/.test(block) ? "text-rose-700" : "text-amber-800") : "text-stone-500")}>{block || "먼저 '확인했어요'를 켜면 단추가 켜져요"}</span>}
          <span className="w-full text-xs text-stone-600 sm:w-auto sm:min-w-0 sm:flex-1">{summary.join(" · ")}</span>
          {onFinish && (job?.status === "error" || job?.status === "maybe") && (
            <span className="w-full rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
              {job.status === "maybe" ? "확인 필요" : "처리 못 함"} {when(job.at)} — {job.msg}{" "}
              <a href={NPAY_RETURN_URL} target="_blank" rel="noreferrer" className="underline">
                네이버페이센터 열기
              </a>
            </span>
          )}
          {opened && !onFinish && <span className="w-full text-[11px] text-sky-700">{when(opened)} 열었어요 — 처리했으면 [다시 읽기]를 누르면 '처리됨'으로 옮겨요</span>}
        </div>
      )}
      <p className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-stone-500">
        <span>
          {STAGE[r.stage] || r.status}
          {r.collectedAt ? ` ${md(r.collectedAt)}` : r.requestedAt ? ` · 요청 ${md(r.requestedAt)}` : ""}
        </span>
        {r.hold && <span>환불보류 {r.hold}</span>}
        {r.autoRefundAt && <span>자동환불 {md(r.autoRefundAt)}</span>}
        <span className="font-mono text-[11px] text-stone-400">상품주문번호 {r.id}</span>
      </p>
    </li>
  );
}
