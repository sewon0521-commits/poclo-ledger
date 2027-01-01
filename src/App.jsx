import { useEffect, useMemo, useState } from "react";
import { Menu, Loader2, LogOut, Columns2 } from "lucide-react";
import {
  monthOf,

  todayISO,
  groupByDay,
  filterRange,
  rangeOf,
  nextMode,
  totals as sumTotals,
} from "./lib/calc";
import { makeVendor, makeTx, makeAccount } from "./lib/store";
import { matchVendor, searchVendors } from "./lib/match";
import { pendingBoard, defectBoard } from "./lib/pending";
import { readReceipt } from "./lib/receipt";
import { useLedger } from "./lib/useLedger";
import Sidebar from "./components/Sidebar";
import LedgerPage from "./components/LedgerPage";
import VendorsPage from "./components/VendorsPage";
import TxForm from "./components/TxForm";
import Login from "./components/Login";
import Modal from "./components/Modal";
import TxBreakdown from "./components/TxBreakdown";
import InvoicePage, { RequestMessage } from "./components/InvoicePage";
import SalesPage from "./components/SalesPage";
import PnlPage from "./components/PnlPage";
import AdScalePage from "./components/AdScalePage";
import PendingPage from "./components/PendingPage";
import PricingPage from "./components/PricingPage";
import SoOrderPage from "./components/SoOrderPage";
import OrderCalcPage from "./components/OrderCalcPage";
import StockPage from "./components/StockPage";
import OrdersPage from "./components/OrdersPage";
import FinancePage from "./components/FinancePage";
import CsPage from "./components/CsPage";
import MusicPage from "./components/MusicPage";
import ContractPage from "./components/ContractPage";
import PartTimePage from "./components/PartTimePage";
import ReelsPage from "./components/ReelsPage";
import CarouselPage from "./components/CarouselPage";
import AccountsPage from "./components/AccountsPage";
import StoriesPage from "./components/StoriesPage";
import HomePage from "./components/HomePage";
import Soon from "./components/Soon";
import JournalPage, { JournalQuick } from "./components/JournalPage";
import SubsPage from "./components/SubsPage";
import SettlePage from "./components/SettlePage";
import ConfirmPage from "./components/ConfirmPage";
import PhotoPickPage from "./components/PhotoPickPage";
import PhotoSortPage from "./components/PhotoSortPage";
import { useConfirm } from "./lib/useConfirm";
import ManualPage from "./components/ManualPage";
import EventsPage from "./components/EventsPage";
import ReportPage from "./components/ReportPage";
import TrackerPage from "./components/TrackerPage";
import MallEventsPage from "./components/MallEventsPage";
import CreativesPage from "./components/CreativesPage";
import ContentTrackerPage from "./components/ContentTrackerPage";
import InvoiceRequestPage from "./components/InvoiceRequestPage";
import ShootPage from "./components/ShootPage";
import PasswordBox from "./components/PasswordBox";
import ClipPage from "./components/ClipPage";
import ClipBatch from "./components/ClipBatch";
import ReelsClip from "./components/ReelsClip";
import { readClipHash } from "./lib/sinsang";
import { PricingCtx } from "./lib/priceKit";
import { SyncBadge, UploadBanner } from "./components/SyncBadge";
import NotifyBell from "./components/NotifyBell";
import { useSales } from "./lib/useSales";
import SplitPane from "./components/SplitPane";
import { readSplit, writeSplit, useWide, defaultSplitW } from "./lib/split";

const TAX_TYPE_KEY = "poclo_tax_type";
const NO_PRODUCTS = [];
const batchOf = (h) => (h.startsWith("#clip-batch") ? h : "");

function loadTaxType() {
  try {
    return localStorage.getItem(TAX_TYPE_KEY) === "general" ? "general" : "simple";
  } catch {
    return "simple";
  }
}

export default function App() {
  const L = useLedger();
  const { vendors, tx } = L;

  const S = useSales(L.session, tx);
  // 12/23 오늘 볼 것 — 메뉴 숫자와 화면이 같은 값을 쓴다
  const CQ = useConfirm(L.mode === "remote" && !!L.session);

  // 11/11 사무실 PC 의 CS 알림(poclo-cafe24/pc_notify.py)을 누르면 …/#cs 로 열린다 → 바로 CS 관리(11/30부터 큰 갈래)
  // 12/2 밤 자동 발주 알림(poclo-cafe24/ez_order.py)은 …/#so → SO+ 발주 변환
  // 12/23 …/#confirm 은 오늘 볼 것
  const HASH_PAGE = { "#cs": "cs", "#so": "soOrder", "#confirm": "confirm", "#pick": "photoPick", "#sort": "photoSort" };
  const [page, setPage] = useState(() => HASH_PAGE[window.location.hash] || "home");
  useEffect(() => {
    const toCs = () => {
      const to = { "#cs": "cs", "#so": "soOrder", "#confirm": "confirm", "#pick": "photoPick", "#sort": "photoSort" }[window.location.hash];
      if (!to) return;
      setPage(to);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    toCs();
    window.addEventListener("hashchange", toCs);
    return () => window.removeEventListener("hashchange", toCs);
  }, []);
  // 창 나누기 (10/21 세원: "노션처럼 앱처럼 포클로 ERP 안에서 창을 나눌 수 있을까?") — 오른쪽에 다른 화면 하나. components/SplitPane.jsx
  const [split, setSplitState] = useState(() => {
    const v = readSplit();
    return v?.on ? v : null;
  });
  const wide = useWide();
  const [pwOpen, setPwOpen] = useState(false);
  // 신상마켓 '포클로에 담기' 단추가 연 작은 창 — 주소 뒤 #clip=… (lib/sinsang.js). 같은 창에 다음 상품이 이어서 온다
  const [clip, setClip] = useState(() => readClipHash(window.location.hash));
  // 여러 개 담기 창 — #clip-batch (10/13). 11/5부터 열어 둔 창을 다시 쓰므로 #clip-batch-<시각> — 시각이 바뀌면 새 '여러 개 담기'로 다시 그린다
  const [clipBatch, setClipBatch] = useState(() => batchOf(window.location.hash));
  // 인스타에서 한 번에 담기 창 — #reels-clip (10/20, public/insta-clip.js)
  const [reelsClip, setReelsClip] = useState(() => window.location.hash === "#reels-clip");
  useEffect(() => {
    const onHash = () => {
      setClip(readClipHash(window.location.hash));
      setClipBatch(batchOf(window.location.hash));
      setReelsClip(window.location.hash === "#reels-clip");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // 매출 장부는 기간을 따로 고른다 — 매입 기간과 얽히면 둘 다 헷갈린다
  const [salesPreset, setSalesPreset] = useState("month");
  const [salesCustom, setSalesCustom] = useState(() => rangeOf("month"));
  const [menuOpen, setMenuOpen] = useState(false);
  const [preset, setPreset] = useState("month");
  const [custom, setCustom] = useState(() => rangeOf("month"));
  const [request, setRequest] = useState(null);
  // 금액 칸을 누르면 뜨는 장끼 목록 { title, range, vendorIds?, modes?, invoice? }
  const [breakdown, setBreakdown] = useState(null);
  const [taxType, setTaxType] = useState(loadTaxType);
  const [form, setForm] = useState(null);
  // 장끼 여러 장 한 번에 (9/30 세원: "폰에서 장끼를 한 번에 많이 올릴 수 있게")
  // 두 장씩 읽어 두고, 확인 창은 한 장씩 차례로 — 저장(또는 건너뛰기)하면 다음 장이 뜬다. 읽기 결과 확인은 그대로 사람이.
  // [{id, file, status: "wait"|"reading"|"ready", seed}]
  const [receiptQueue, setReceiptQueue] = useState([]);
  const [queueCur, setQueueCur] = useState(null);
  const [queueTotal, setQueueTotal] = useState(0);
  const [queueDone, setQueueDone] = useState(0);

  const pickTaxType = (t) => {
    setTaxType(t);
    try {
      localStorage.setItem(TAX_TYPE_KEY, t);
    } catch {
      /* 저장에 실패해도 이번 세션에는 반영된다 */
    }
  };

  const vendorName = (id) => vendors.find((v) => v.id === id)?.name || "";

  const range = preset === "custom" ? custom : rangeOf(preset);
  const salesRange = salesPreset === "custom" ? salesCustom : rangeOf(salesPreset);
  const shown = useMemo(() => filterRange(tx, range), [tx, range]);
  const days = useMemo(() => groupByDay(shown), [shown]);
  const totals = useMemo(() => sumTotals(shown), [shown]);
  // 미송은 기간과 상관없이 '지금 남은 것'을 본다 — 잡은 달과 받는 달이 다르기 때문이다
  const defects = useMemo(
    () => defectBoard(tx, (id) => vendors.find((v) => v.id === id)?.name || ""),
    [tx, vendors],
  );
  // 매입 장부 위 카드에서 미송/불량 중 어느 탭으로 들어왔는지
  const [pendingTab, setPendingTab] = useState("pending");
  const pending = useMemo(
    () => pendingBoard(tx, (id) => vendors.find((v) => v.id === id)?.name || ""),
    [tx, vendors],
  );
  // 매입 장부에 장끼가 있는 거래처 — 신상 관리가 '거래해 본 곳' 요청 글을 고를 때 본다
  const dealt = useMemo(() => new Set(tx.map((t) => t.vendorId)), [tx]);
  // 신상 관리 상품 창에서 판매가를 정하려고 — 판매가 계산기와 같은 숫자·목록 (10/8)
  const pricingKit = useMemo(() => ({ rows: S.rows, conf: S.conf, items: S.pricing, save: S.savePricing }), [S.rows, S.conf, S.pricing, S.savePricing]);

  // 새 거래의 기본 날짜 — 보고 있는 기간 안이면 오늘, 아니면 기간 시작일
  const defaultDate = () => {
    const today = todayISO();
    if ((!range.from || today >= range.from) && (!range.to || today <= range.to)) return today;
    return range.from || today;
  };

  // ------------------------------------------------------------ 거래처

  const deleteVendor = (v) => {
    const used = tx.filter((t) => t.vendorId === v.id).length;
    if (used > 0) {
      window.alert(`${v.name}에 거래가 ${used}건 있어요. 거래를 먼저 옮기거나 지워주세요.`);
      return;
    }
    if (!window.confirm(`${v.name} 거래처를 지울까요?`)) return;
    L.removeVendor(v);
  };

  /** 같은 가게가 이름이 다르게 읽혀 둘로 나뉜 경우를 하나로 합친다 */
  const mergeVendor = (from) => {
    const others = vendors.filter((v) => v.id !== from.id);
    if (others.length === 0) {
      window.alert("합칠 다른 거래처가 없어요.");
      return;
    }
    const name = window.prompt(
      `“${from.name}”을(를) 어느 거래처에 합칠까요?\n남길 거래처 이름을 적어주세요.\n\n${others
        .map((v) => "· " + v.name)
        .join("\n")}`,
    );
    if (!name) return;
    const target = searchVendors(others, name)[0];
    if (!target) {
      window.alert("그런 이름의 거래처를 못 찾았어요.");
      return;
    }
    if (!window.confirm(`“${from.name}”의 거래를 전부 “${target.name}”으로 옮기고 합칠까요?`)) return;

    const merged = makeVendor({
      ...target,
      address: target.address || from.address,
      phone: target.phone || from.phone,
      bizNo: target.bizNo || from.bizNo,
      accounts: [
        ...target.accounts,
        ...from.accounts.filter(
          (a) =>
            !target.accounts.some((b) => b.number.replace(/\D/g, "") === a.number.replace(/\D/g, "")),
        ),
      ],
    });
    L.mergeVendors(from, target, merged);
  };

  // -------------------------------------------------------------- 거래

  const openBlank = () => setForm({ _k: Date.now(), date: defaultDate() });

  const editTx = async (t) => {
    const photoUrl = t.hasPhoto ? await L.getPhoto(t.id) : "";
    const v = vendors.find((x) => x.id === t.vendorId);
    setForm({
      ...t,
      _k: Date.now(),
      photoUrl: photoUrl || "",
      address: v?.address ?? "",
      phone: v?.phone ?? "",
      bizNo: v?.bizNo ?? "",
      accounts: v?.accounts ?? [],
    });
  };

  const deleteTx = (t) => {
    if (!window.confirm(`${vendorName(t.vendorId)} 거래를 지울까요?`)) return;
    L.removeTx(t);
    if (form?.id === t.id) setForm(null);
  };

  const submitForm = async ({ vendorId, newVendorName, vendorInfo, tx: data, photoFile }) => {
    // 1) 거래처를 정한다 — 새로 만들거나, 고른 거래처에 새 정보를 채운다
    let id = vendorId;
    let nextVendors = vendors;
    if (!id) {
      const created = makeVendor({ name: newVendorName, ...vendorInfo });
      nextVendors = [...vendors, created];
      id = created.id;
      L.saveVendor(created);
    } else {
      const v = vendors.find((x) => x.id === id);
      const known = new Set(v.accounts.map((a) => a.number.replace(/\D/g, "")));
      const merged = makeVendor({
        ...v,
        address: vendorInfo.address || v.address,
        phone: vendorInfo.phone || v.phone,
        bizNo: vendorInfo.bizNo || v.bizNo,
        accounts: [
          ...v.accounts,
          ...vendorInfo.accounts.filter((a) => !known.has(a.number.replace(/\D/g, ""))).map(makeAccount),
        ],
      });
      nextVendors = vendors.map((x) => (x.id === id ? merged : x));
      L.saveVendor(merged);
    }

    // 2) 거래를 저장한다
    const record = makeTx({ ...data, vendorId: id, hasPhoto: !!photoFile || !!form?.hasPhoto });
    L.saveTxRecord(record, nextVendors);

    // 3) 사진은 따로 — 실패해도 거래는 남는다
    if (photoFile) {
      const saved = await L.putPhoto(record.id, photoFile);
      if (!saved) {
        L.setNotice("장끼 사진을 저장하지 못했어요. 거래는 저장됐습니다.");
        L.patchTx(record.id, { hasPhoto: false });
      }
    }

    // 저장한 날짜가 보고 있는 기간 밖이면 안 보이므로 그 달로 옮겨준다
    if (!filterRange([{ date: data.date }], range).length) {
      setPreset("custom");
      setCustom({ from: monthOf(data.date) + "-01", to: data.date });
    }
    dropCurrent();
    setForm(null);
  };

  // ------------------------------------------------------------ 장끼 읽기

  /** 읽은 결과 → 확인 창에 넣을 값 */
  const seedFromResult = (file, result) => {
    if (!result.ok) {
      return { _k: Date.now(), date: defaultDate(), fromReceipt: true, failed: true, photoFile: file, failMessage: result.message };
    }
    const g = result.data;
    // 이름은 사진마다 흔들리지만 전화·계좌는 안 흔들린다. 번호를 먼저 맞춰본다.
    const m = matchVendor({ ...g, account: g.accounts?.[0]?.number }, vendors);

    return {
      _k: Date.now(),
      date: g.date || defaultDate(),
      vendorId: m.kind === "exact" ? m.vendor.id : "",
      newVendorName: m.kind === "exact" ? "" : g.vendor,
      matchNote: m.kind === "exact" ? `${m.vendor.name} 거래처로 잡았어요 (${m.reason}).` : "",
      items: g.items,
      supply: g.supply,
      // 장끼 아래쪽 전잔·입금·당잔 — 읽혔으면 폼에 그대로 채운다(안 읽혔으면 null)
      prevBalance: g.prevBalance ?? null,
      cashPaid: g.cashPaid ?? null,
      balance: g.balance ?? null,
      address: g.address,
      phone: g.phone,
      bizNo: g.bizNo,
      accounts: g.accounts,
      vatSeparate: g.vatSeparate,
      fromReceipt: true,
      photoFile: file,
    };
  };

  const onReceipt = (files) => {
    const list = (Array.isArray(files) ? files : [files]).filter(Boolean);
    if (!list.length) return;
    L.setNotice("");
    setReceiptQueue((q) => [...q, ...list.map((file) => ({ id: `${Date.now()}-${Math.random()}`, file, status: "wait" }))]);
    setQueueTotal((n) => (receiptQueue.length || form ? n : 0) + list.length);
    if (!receiptQueue.length && !form) setQueueDone(0);
  };

  // 두 장씩 읽는다
  useEffect(() => {
    const reading = receiptQueue.filter((x) => x.status === "reading").length;
    const next = receiptQueue.filter((x) => x.status === "wait").slice(0, Math.max(0, 2 - reading));
    if (!next.length) return;
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    setReceiptQueue((q) => q.map((x) => (next.some((n) => n.id === x.id) ? { ...x, status: "reading" } : x)));
    for (const it of next) {
      readReceipt(it.file).then((result) =>
        setReceiptQueue((q) => q.map((x) => (x.id === it.id ? { ...x, status: "ready", seed: seedFromResult(it.file, result) } : x))),
      );
    }
  }, [receiptQueue]); // eslint-disable-line react-hooks/exhaustive-deps

  // 확인 창이 비어 있으면 줄의 맨 앞(읽힌 것)을 띄운다 — 올린 순서대로
  useEffect(() => {
    if (form || !receiptQueue.length) return;
    const head = receiptQueue[0];
    if (head.status !== "ready") return;
    if (head.seed.failMessage) L.setNotice(head.seed.failMessage);
    // oxlint-disable-next-line react/set-state-in-effect, react-hooks/set-state-in-effect
    setQueueCur(head.id);
    setForm(head.seed);
  }, [form, receiptQueue]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 지금 보던 장끼를 줄에서 뺀다 (저장했든 건너뛰었든) */
  const dropCurrent = () => {
    if (!queueCur) return;
    setReceiptQueue((q) => q.filter((x) => x.id !== queueCur));
    setQueueDone((n) => n + 1);
    setQueueCur(null);
  };
  const queueLeft = receiptQueue.length - (queueCur ? 1 : 0);

  const openBreakdown = (spec) => setBreakdown({ ...spec, _k: Date.now() });

  const rowProps = {
    // 이체(부가세O) → 이체(부가세X) → 삼촌 순으로 돈다
    onToggleMethod: (id) => {
      const t = tx.find((x) => x.id === id);
      if (t) L.patchTx(id, nextMode(t));
    },
    onToggleInvoice: (id) => L.patchTx(id, { invoice: !tx.find((t) => t.id === id)?.invoice }),
    onEdit: editTx,
    onDelete: deleteTx,
  };

  // ------------------------------------------------------------ 그리기

  if (!L.authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-stone-400">
        <Loader2 size={22} className="animate-spin" />
      </div>
    );
  }

  if (L.mode === "remote" && !L.session) return <Login />;
  if (reelsClip) return <ReelsClip online={L.mode === "remote" && !!L.session} ready={!L.loading} />;
  if (clipBatch) return <ClipBatch key={clipBatch} online={L.mode === "remote" && !!L.session} vendors={vendors} onVendor={L.saveVendor} ready={!L.loading} />;
  if (clip) return <ClipPage payload={clip} online={L.mode === "remote" && !!L.session} vendors={vendors} onVendor={L.saveVendor} ready={!L.loading} />;

  // 화면 하나 그리기 — pg = 화면, go = 그 칸 안에서 다른 화면으로 넘어가기
  const renderPage = (pg, go) =>
pg === "home" ? (
                <HomePage
                  salesRows={S.rows}
                  salesConf={S.conf}
                  purchaseTotals={sumTotals(tx)}
                  onPage={go}
                  online={L.mode === "remote" && !!L.session}
                />
              ) : pg === "sales" ? (
                <SalesPage
                  online={L.mode === "remote" && !!L.session}
                  rows={S.rows}
                  conf={S.conf}
                  onConf={S.saveConf}
                  onDaily={S.putDaily}
                  onCafe={S.putCafe}
                  onAds={S.putAds}
                  onSamchon={S.putSamchon}
                  onMonth={S.putMonth}
                  onEdit={S.editRow}
                  onClear={S.clearAll}
                  range={salesRange}
                  preset={salesPreset}
                  custom={salesCustom}
                  onRange={({ preset: p, custom: c }) => {
                    setSalesPreset(p);
                    setSalesCustom(c);
                  }}
                />
              ) : pg === "pnl" ? (
                <PnlPage
                  rows={S.rows}
                  conf={S.conf}
                  range={salesRange}
                  preset={salesPreset}
                  custom={salesCustom}
                  onRange={({ preset: p, custom: c }) => {
                    setSalesPreset(p);
                    setSalesCustom(c);
                  }}
                  onPage={go}
                  missingCost={S.missingCost}
                />
              ) : pg === "adScale" ? (
                <AdScalePage rows={S.rows} conf={S.conf} online={L.mode === "remote" && !!L.session} onPage={go} />
              ) : pg === "pricing" ? (
                <PricingPage
                  rows={S.rows}
                  conf={S.conf}
                  onConf={S.saveConf}
                  items={S.pricing}
                  vendors={vendors}
                  products={S.productStats?.all || NO_PRODUCTS}
                  onSave={S.savePricing}
                  onRemove={S.removePricing}
                />
              ) : pg === "reels" ? (
                <ReelsPage
                  items={S.reels}
                  fileUrls={S.reelFileUrls}
                  online={L.mode === "remote" && !!L.session}
                  onSave={S.saveReel}
                  onRemove={S.removeReel}
                  putFile={S.putReelFile}
                  fileUrl={S.reelFileUrl}
                  folders={S.reelFolders}
                  onFolders={S.changeReelFolders}
                  queue={S.reelQueue}
                  worker={S.reelWorker}
                  onQueue={S.queueReel}
                  onPoll={S.pollReels}
                  stats={S.productStats}
                  plans={S.reelPlans}
                  onSavePlan={S.saveReelPlan}
                  onRemovePlan={S.removeReelPlan}
                />
              ) : pg === "carousel" ? (
                <CarouselPage
                  stats={S.productStats}
                  online={L.mode === "remote" && !!L.session}
                  carousels={S.carousels}
                  plans={S.carouselPlans}
                  reels={S.reels}
                  onSaveRef={S.saveCarousel}
                  onRemoveRef={S.removeCarousel}
                  onSavePlan={S.saveCarouselPlan}
                  onRemovePlan={S.removeCarouselPlan}
                  putFile={S.putReelFile}
                  fileUrl={S.reelFileUrl}
                  fileUrls={S.reelFileUrls}
                  worker={S.reelWorker}
                  queue={S.reelQueue}
                  onQueue={S.queueReel}
                  onPoll={S.pollReels}
                />
              ) : pg === "stories" ? (
                <StoriesPage online={L.mode === "remote" && !!L.session} accounts={S.accounts} />
              ) : pg === "accounts" ? (
                <AccountsPage
                  accounts={S.accounts}
                  onSave={S.saveAccount}
                  onRemove={S.removeAccount}
                  load={S.loadAccount}
                  patchData={S.patchAccountData}
                  fileUrls={S.reelFileUrls}
                  worker={S.reelWorker}
                  queue={S.reelQueue}
                  onQueue={S.queueReel}
                  onPoll={S.pollReels}
                  onSaveReel={S.saveReel}
                  onSaveCarousel={S.saveCarousel}
                />
              ) : pg === "shoot" || pg === "shootCodis" || pg === "shootRefs" || pg === "shootPlan" || pg === "shootDays" || pg === "shootDrop" || pg === "shootModelRefs" ? (
                <PricingCtx.Provider value={pricingKit}>
                  <ShootPage
                    key={pg}
                    view={pg === "shootRefs" ? "refs" : pg === "shootPlan" ? "plan" : pg === "shootDays" ? "days" : pg === "shootDrop" ? "drop" : pg === "shootModelRefs" ? "modelRefs" : pg === "shootCodis" ? "codis" : "list"}
                    online={L.mode === "remote" && !!L.session}
                    vendors={vendors}
                    onVendor={L.saveVendor}
                    dealt={dealt}
                    reelKit={{ reels: S.reels, folders: S.reelFolders, save: S.saveReel, queue: S.queueReel }}
                    // 10/29 신상 관리(상품) ↔ 코디를 나란히 — '옆 창에 열기' 단추. 옆 창 안에서 누르면 반대쪽(왼쪽)에 연다. 넓은 화면만
                    onOther={wide ? (k) => (go === goSide ? goMain(k) : openSide(k)) : undefined}
                    openPages={showSplit ? [page, split.page] : [page]}
                  />
                </PricingCtx.Provider>
              ) : pg === "invoiceReq" ? (
                <InvoiceRequestPage
                  tx={tx}
                  vendors={vendors}
                  online={L.mode === "remote" && !!L.session}
                  onPatchTxs={L.patchTxs}
                  onBreakdown={openBreakdown}
                  // 12/14 세원 "세금계산서 대조는 하나로 합쳐줘" → 세 번째 탭
                  compare={<InvoicePage embedded vendors={vendors} rows={tx} onRequestMessage={(vendor, text) => setRequest({ vendor, text, _k: Date.now() })} onBreakdown={openBreakdown} />}
                />
              ) : pg === "tracker" ? (
                <TrackerPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "mallEvents" ? (
                <MallEventsPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "creatives" ? (
                <CreativesPage online={L.mode === "remote" && !!L.session} fileUrls={S.reelFileUrls} />
              ) : pg === "contentTracker" ? (
                <ContentTrackerPage online={L.mode === "remote" && !!L.session} reels={S.reels} fileUrls={S.reelFileUrls} />
              ) : pg === "reports" ? (
                <ReportPage online={L.mode === "remote" && !!L.session} rows={S.rows} />
              ) : pg === "events" ? (
                <EventsPage online={L.mode === "remote" && !!L.session} rows={S.rows} />
              ) : pg === "manual" ? (
                <ManualPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "settle" ? (
                <SettlePage online={L.mode === "remote" && !!L.session} onPage={go} />
              ) : pg === "confirm" ? (
                <ConfirmPage q={CQ} onPage={go} />
              ) : pg === "photoPick" ? (
                <PhotoPickPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "photoSort" ? (
                <PhotoSortPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "subs" ? (
                <SubsPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "journal" ? (
                <JournalPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "work" || pg === "people" || pg === "content" ? (
                <Soon page={pg} />
              ) : pg === "ledger" ? (
                <LedgerPage
                  days={days}
                  totals={totals}
                  range={range}
                  preset={preset}
                  custom={custom}
                  onRange={({ preset: p, custom: c }) => {
                    setPreset(p);
                    setCustom(c);
                  }}
                  taxType={taxType}
                  onTaxType={pickTaxType}
                  busy={false}
                  waiting={receiptQueue.filter((x) => x.id !== queueCur).length}
                  onReceipt={onReceipt}
                  onAddBlank={openBlank}
                  vendorName={vendorName}
                  rowProps={rowProps}
                  pending={pending}
                  defects={defects}
                  onPage={go}
                  onBreakdown={openBreakdown}
                  onPendingTab={(t) => {
                    setPendingTab(t);
                    go("pending");
                  }}
                />
              ) : pg === "music" ? (
                <MusicPage online={L.mode === "remote" && !!L.session} />
              ) : pg === "contracts" ? (
                <ContractPage online={L.mode === "remote" && !!L.session} onPage={go} />
              ) : pg === "parttime" ? (
                <PartTimePage online={L.mode === "remote" && !!L.session} onPage={go} />
              ) : pg === "soOrder" ? (
                <SoOrderPage tx={tx} vendors={vendors} pricing={S.pricing} online={L.mode === "remote" && !!L.session} onOpenTx={editTx} />
              ) : pg === "orderCalc" ? (
                <OrderCalcPage tx={tx} vendors={vendors} pricing={S.pricing} stats={S.productStats} online={L.mode === "remote" && !!L.session} />
              ) : pg === "orders" ? (
                <OrdersPage online={L.mode === "remote" && !!L.session} onPage={go} />
              ) : pg === "stock" ? (
                <StockPage pricing={S.pricing} stats={S.productStats} online={L.mode === "remote" && !!L.session} />
              ) : pg.startsWith("finance") ? (
                <FinancePage key={pg} view={pg} vendors={vendors} tx={tx} pricing={S.pricing} salesRows={S.rows} salesConf={S.conf} onPage={go} online={L.mode === "remote" && !!L.session} />
              ) : pg === "cs" ? (
                <CsPage key="cs" online={L.mode === "remote" && !!L.session} products={S.productStats?.all || NO_PRODUCTS} tx={tx} vendors={vendors} />
              ) : pg === "delay" ? (
                // 11/11 세원 "합쳐줘" — '배송지연 안내' 메뉴는 CS 관리의 '먼저 연락' 탭으로 연다
                <CsPage key="delay" part="delay" online={L.mode === "remote" && !!L.session} products={S.productStats?.all || NO_PRODUCTS} tx={tx} vendors={vendors} />
              ) : pg === "pending" ? (
                <PendingPage tx={tx} vendors={vendors} onOpenTx={editTx} initialTab={pendingTab} />
              ) : pg === "vendors" ? (
                <VendorsPage
                  vendors={vendors}
                  rows={tx}
                  taxType={taxType}
                  onSaveVendor={L.saveVendor}
                  onDeleteVendor={deleteVendor}
                  onMergeVendor={mergeVendor}
                  rowProps={rowProps}
                />
              ) : (
                <InvoicePage
                  vendors={vendors}
                  rows={tx}
                  onRequestMessage={(vendor, text) => setRequest({ vendor, text, _k: Date.now() })}
                  onBreakdown={openBreakdown}
                />
              );

  // ---- 창 나누기 (10/21)
  const setSplit = (v) => {
    setSplitState(v);
    writeSplit(v ? { ...v, on: true } : { ...(readSplit() || {}), on: false });
  };
  const showSplit = !!split && wide;
  // 왼쪽에서 오른쪽에 열린 화면으로 가면 둘을 바꾼다(같은 화면을 두 칸에 열지 않게)
  const goMain = (k) => {
    if (showSplit && k === split.page) setSplit({ ...split, page });
    setPage(k);
  };
  const goSide = (k) => {
    if (k === page) setPage(split.page);
    setSplit({ ...split, page: k });
  };
  const openSide = (k) => {
    const last = readSplit();
    const pg = k && k !== page ? k : last?.page && last.page !== page ? last.page : page === "journal" ? "home" : "journal";
    setSplit({ w: split?.w || last?.w || defaultSplitW(), page: pg });
  };

  return (
    <div className="flex min-h-screen bg-stone-50 text-stone-800">
      <Sidebar page={page} onPage={goMain} onSide={wide ? openSide : undefined} sidePage={showSplit ? split.page : ""} open={menuOpen} onClose={() => setMenuOpen(false)} counts={{ confirm: CQ.count }} />

      <div className="min-w-0 flex-1">
        <header className="flex items-center gap-3 border-b border-stone-200 bg-white px-4 py-3 md:hidden">
          <button type="button" onClick={() => setMenuOpen(true)} aria-label={CQ.count ? `메뉴 · 오늘 볼 것 ${CQ.count}개` : "메뉴"} className="relative p-1">
            <Menu size={22} />
            {CQ.count > 0 && <span className="absolute -top-1 -right-2 rounded-full bg-rose-600 px-1.5 text-[11px] leading-[18px] font-bold text-white tabular-nums ring-2 ring-white">{CQ.count > 99 ? "99+" : CQ.count}</span>}
          </button>
          <span className="font-bold text-stone-900">포클로ERP</span>
        </header>

        {/* 계정 아카이브는 날짜 타임라인·격자라 넓게 쓴다 · SO+ 발주 변환은 PC 전용이라 표가 옆으로 안 밀리게 더 넓게(11/4) */}
        <main className={"mx-auto px-4 py-6 sm:px-6 " + (page === "accounts" || page === "stories" || page === "stock" || page === "orders" || page === "orderCalc" || page.startsWith("finance") || page === "cs" || page === "delay" ? "max-w-6xl" : page === "settle" || page === "manual" || page === "confirm" ? "max-w-5xl" : page === "events" ? "max-w-7xl" : page === "home" || page === "soOrder" || page === "shootDrop" ? "max-w-[96rem]" : page === "reports" || page === "tracker" || page === "mallEvents" || page === "creatives" || page === "contentTracker" ? "max-w-[96rem]" : "max-w-4xl")}>
          <div className="mb-4 flex items-center justify-end gap-2">
            {/* 11/10 세원 "넥스트팩처럼 알림이랑 언제 업데이트됐는지" — 답할 CS 문의 · 세원 할 일 */}
            {(L.mode !== "remote" || L.session) && <NotifyBell online={L.mode === "remote" && !!L.session} onPage={goMain} />}
            {wide && (
              <button
                type="button"
                onClick={() => (showSplit ? setSplit(null) : openSide())}
                title={showSplit ? "옆 창 닫기" : "오른쪽에 다른 화면 하나 더 열기 — 메뉴에서 Ctrl·Shift+클릭으로도 열려요"}
                className={"flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold " + (showSplit ? "border-rose-200 bg-rose-50 text-rose-800" : "border-stone-200 bg-white text-stone-600 hover:border-stone-300")}
              >
                <Columns2 size={14} /> {showSplit ? "창 나누기 끄기" : "창 나누기"}
              </button>
            )}
            <SyncBadge
              live={L.live}
              email={L.session?.user?.email}
              onReload={L.live === "local" ? null : () => { L.reload(); S.reload(); }}
            />
          </div>

          {/* 매입 쪽과 매출 쪽 안내를 같이 띄운다. 하나만 보여주면 다른 쪽이 가려져서
              엉뚱한 곳을 고치게 된다 — 실제로 매출 안내가 매입 저장 실패를 가렸다. */}
          {[
            ["매입 장부", L.notice, () => L.setNotice("")],
            ["매출 장부", S.notice, () => S.setNotice("")],
          ]
            .filter(([, text]) => text)
            .map(([where, text, clear]) => (
              <div
                key={where}
                className="mb-3 flex items-start gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm text-stone-600"
              >
                <span className="flex-1">
                  <b className="font-semibold text-stone-800">{where}</b> · {text}
                </span>
                <button type="button" onClick={clear} className="shrink-0 text-stone-400">
                  닫기
                </button>
              </div>
            ))}

          {L.canUpload && (
            <UploadBanner
              count={L.uploadLocalCount}
              email={L.session?.user?.email}
              onUpload={L.uploadLocal}
            />
          )}

          {L.loading ? (
            <div className="flex justify-center py-20 text-stone-400">
              <Loader2 size={22} className="animate-spin" />
            </div>
          ) : (
            <>
              <Modal
                open={!!form}
                onClose={() => {
                  dropCurrent();
                  setForm(null);
                }}
                labelledBy="tx-form-title"
              >
                {form && queueCur && queueTotal > 1 && (
                  <div className="flex items-center justify-between gap-2 border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-900">
                    <span>
                      장끼 {queueDone + 1} / {queueTotal}
                      {queueLeft > 0 && <span className="font-normal text-rose-700"> · 저장하면 다음 장이 떠요</span>}
                    </span>
                    {queueLeft > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          dropCurrent();
                          setForm(null);
                        }}
                        className="rounded-md border border-rose-200 bg-white px-2 py-0.5 text-rose-800"
                      >
                        이 장 건너뛰기
                      </button>
                    )}
                  </div>
                )}
                {form && (
                  <TxForm
                    key={form._k}
                    seed={form}
                    vendors={vendors}
                    allTx={tx}
                    onSubmit={(payload) =>
                      submitForm({ ...payload, photoFile: payload.photoFile || form.photoFile || null })
                    }
                    onCancel={() => {
                      dropCurrent();
                      setForm(null);
                    }}
                  />
                )}
              </Modal>

              {/* 금액 칸을 누르면 뜨는 장끼 목록. 거래는 매번 살아 있는 tx 에서 다시 골라서
                  여기서 계산서를 체크하면 숫자가 바로 바뀐다. */}
              <Modal open={!!breakdown} onClose={() => setBreakdown(null)} labelledBy="tx-breakdown-title">
                {breakdown && (
                  <TxBreakdown
                    key={breakdown._k}
                    title={breakdown.title}
                    rows={filterRange(tx, breakdown.range).filter(
                      (t) => !breakdown.vendorIds || breakdown.vendorIds.includes(t.vendorId),
                    )}
                    modes={breakdown.modes}
                    invoice={breakdown.invoice}
                    initialBy={breakdown.initialBy}
                    empty={breakdown.empty}
                    vendorName={vendorName}
                    onSetInvoice={(ids, v) => L.patchTxs(ids, { invoice: v })}
                    onEdit={(t) => {
                      setBreakdown(null);
                      editTx(t);
                    }}
                    onClose={() => setBreakdown(null)}
                  />
                )}
              </Modal>

              <Modal open={!!request} onClose={() => setRequest(null)} labelledBy="tx-form-title">
                {request && (
                  <RequestMessage
                    key={request._k}
                    vendor={request.vendor}
                    text={request.text}
                    onClose={() => setRequest(null)}
                  />
                )}
              </Modal>

              {renderPage(page, goMain)}
            </>
          )}

          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-4 text-xs text-stone-400">
            <span>기록·집계·확인용 장부예요. 신고 판단은 세무 담당자와 확인하세요.</span>
            {L.session && (
              <span className="flex items-center gap-3">
                <button type="button" onClick={() => setPwOpen(true)} className="hover:text-stone-600">
                  비밀번호 바꾸기
                </button>
                <button
                  type="button"
                  onClick={L.signOut}
                  className="flex items-center gap-1 hover:text-stone-600"
                >
                  <LogOut size={13} /> {L.session.user.email} 로그아웃
                </button>
              </span>
            )}
            {L.session && (pwOpen || L.recovering) && (
              <PasswordBox
                email={L.session.user.email}
                reason={L.recovering ? "비밀번호 재설정 메일로 들어왔어요. 새 비밀번호를 정해 주세요." : ""}
                onClose={() => {
                  setPwOpen(false);
                  L.setRecovering(false);
                }}
              />
            )}
          </footer>
        </main>
        {/* 어디서나 여는 업무일지 (10/11) — 업무일지 화면에서는 안 그린다(같은 글을 두 곳에서 고치지 않게) */}
        {page !== "journal" && !(showSplit && split.page === "journal") && <JournalQuick online={L.mode === "remote" && !!L.session} onOpenPage={() => goMain("journal")} />}
      </div>

      {showSplit && (
        <SplitPane
          page={split.page}
          w={split.w}
          mainPage={page}
          onW={(w, end) => {
            setSplitState((v) => (v ? { ...v, w } : v));
            if (end) writeSplit({ ...split, w, on: true });
          }}
          onPage={goSide}
          onSwap={() => {
            const a = page;
            setPage(split.page);
            setSplit({ ...split, page: a });
          }}
          onClose={() => setSplit(null)}
        >
          {L.loading ? (
            <div className="flex justify-center py-20 text-stone-400">
              <Loader2 size={22} className="animate-spin" />
            </div>
          ) : (
            renderPage(split.page, goSide)
          )}
        </SplitPane>
      )}
    </div>
  );
}
