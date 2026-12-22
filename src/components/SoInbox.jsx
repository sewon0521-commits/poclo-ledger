import { useCallback, useEffect, useState } from "react";
import { Moon, Loader2, Download, X, TriangleAlert, Trash2 } from "lucide-react";
import { loadKey, changeKey } from "../lib/shoot";
import { supabase, isRemote } from "../lib/supabase";

/**
 * 밤 자동 발주 파일 (12/2 세원 — 방향성 창 전달: "이지오토 주문 수집부터 SO+ 발주 변환까지 매일 밤 자동")
 * 사무실 PC poclo-cafe24/ez_order.py 가 이지어드민 입고요청 전표 엑셀(request_stock_….xls)을 받아
 *   settings `so_inbox` {items:[{id, file, title, sheet, at, products, qty, unmatched:[{order, product, option, why}], used, usedAt}]}
 *   settings `so_inbox_<id>` {b64}  ← 파일 그대로(8KB 안팎)
 * 에 둔다. 지우기(12/22 세원) = 목록 줄 + 파일 둘 다 지움 — 이지어드민 전표와 저장한 발주는 그대로.
 * '불러오기' = 파일을 끌어다 놓은 것과 똑같이 read() 로 넣는다(앞 차수 빼기·미송·단가 그대로). SO+ 복사·삼촌에게 넘기기는 세원이 한다.
 */
const fmt = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(+d) ? "" : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function SoInbox({ online, onFile, confirmReplace, refresh }) {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [showUsed, setShowUsed] = useState(false);
  const load = useCallback(async () => {
    try {
      setItems((await loadKey("so_inbox", online, { items: [] })).items || []);
    } catch {
      /* 못 읽으면 칸을 안 보여 준다 */
    }
  }, [online]);
  useEffect(() => {
    Promise.resolve().then(load); // 첫 읽기 — 그리기 뒤에
    const on = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [load]);
  // 위 [발주 시작] 일이 한 단계씩 넘어갈 때마다(끝날 때 포함) 다시 읽는다 — 새로고침 안 해도 받은 파일이 바로 뜨게 (12/9)
  // PC 가 끝나기 직전에 파일을 넣으므로 끝난 뒤 2초 뒤에 한 번 더
  useEffect(() => {
    if (!refresh) return;
    Promise.resolve().then(load);
    const t = setTimeout(load, 2000);
    return () => clearTimeout(t);
  }, [refresh, load]);

  const open = async (x) => {
    if (!confirmReplace()) return;
    setBusy(x.id);
    setErr("");
    try {
      const v = await loadKey(`so_inbox_${x.id}`, online, null);
      if (!v?.b64) throw new Error("파일이 서버에 없어요 — 이지어드민에서 그 전표 엑셀을 받아 직접 넣어 주세요.");
      const bin = atob(v.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await onFile(new File([bytes], x.file, { type: "application/vnd.ms-excel" }));
      const at = new Date().toISOString();
      await changeKey("so_inbox", online, (cur) => ({ ...cur, items: (cur.items || []).map((y) => (y.id === x.id ? { ...y, used: true, usedAt: at } : y)) }));
      setItems((list) => list.map((y) => (y.id === x.id ? { ...y, used: true, usedAt: at } : y)));
    } catch (e) {
      setErr(e.message || "불러오지 못했어요.");
    } finally {
      setBusy("");
    }
  };

  /** 파일 지우기 — 목록에서 먼저 빼고(다른 기기에도 바로) 파일을 지운다. 파일 지우기가 실패해도 목록엔 안 뜬다 */
  const drop = async (list, ask) => {
    if (!list.length || !window.confirm(ask)) return;
    const ids = new Set(list.map((x) => x.id));
    setBusy(list.length === 1 ? `del_${list[0].id}` : "del_all");
    setErr("");
    try {
      const next = await changeKey("so_inbox", online, (cur) => ({ ...cur, items: (cur.items || []).filter((y) => !ids.has(y.id)) }));
      setItems(next.items || []);
      const keys = [...ids].map((id) => `so_inbox_${id}`);
      for (const k of keys) localStorage.removeItem(`poclo_${k}`);
      if (isRemote && online) await supabase.from("settings").delete().in("key", keys);
    } catch (e) {
      setErr(e.message || "지우지 못했어요. 한 번 더 눌러 주세요.");
      load();
    } finally {
      setBusy("");
    }
  };
  const KEEP = "이지어드민 전표와 저장한 발주는 그대로 있어요.";

  const fresh = items.filter((x) => !x.used);
  const usedAll = items.filter((x) => x.used);
  const used = usedAll.slice(-5).reverse();
  if (!fresh.length && !used.length) return null;
  return (
    <div className="mb-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-indigo-900">
          <Moon size={15} /> 밤 자동 발주 파일 {fresh.length > 0 && <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs text-white">{fresh.length}</span>}
        </div>
        {used.length > 0 && (
          <div className="flex items-center gap-3 text-xs">
            {showUsed && (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => drop(usedAll, `이미 불러온 파일 ${usedAll.length}개를 모두 지울까요?\n${KEEP}`)}
                className="flex items-center gap-1 py-1 text-stone-500 hover:text-rose-700"
              >
                {busy === "del_all" ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} 불러온 것 {usedAll.length}개 모두 지우기
              </button>
            )}
            <button type="button" onClick={() => setShowUsed((v) => !v)} className="py-1 text-indigo-700 hover:underline">
              {showUsed ? "접기" : `불러온 것 ${used.length}개 보기`}
            </button>
          </div>
        )}
      </div>
      {!fresh.length && <p className="mt-1 text-xs text-indigo-800/70">새로 받은 파일이 없어요. 사무실 PC 가 밤에 발주를 받으면 여기에 떠요.</p>}
      <div className="mt-2 space-y-1.5">
        {[...fresh, ...(showUsed ? used : [])].map((x) => (
          <div key={x.id} className={"rounded-xl border bg-white px-3 py-2 " + (x.used ? "border-stone-200 opacity-70" : "border-indigo-200")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-stone-900">{x.title || x.file}</div>
                <div className="text-xs text-stone-500 tabular-nums">
                  {fmt(x.at)} 받음 · 상품 {x.products ?? "?"}줄 · 총 {x.qty ?? "?"}장{x.used && x.usedAt ? ` · ${fmt(x.usedAt)} 불러옴` : ""}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => drop([x], `${x.title || x.file}\n이 파일을 지울까요?${x.used ? "" : " 아직 불러오지 않은 파일이에요."}\n${KEEP}`)}
                  className="flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-sm text-stone-600 hover:border-rose-300 hover:text-rose-700"
                >
                  {busy === `del_${x.id}` ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} 지우기
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => open(x)}
                  className={"flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold " + (x.used ? "border border-stone-200 text-stone-600 hover:border-indigo-300" : "bg-indigo-600 text-white hover:bg-indigo-700")}
                >
                  {busy === x.id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} {x.used ? "다시 불러오기" : "불러오기"}
                </button>
              </div>
            </div>
            {(x.unmatched || []).length > 0 && (
              <div className="mt-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                <div className="flex items-center gap-1 font-semibold">
                  <TriangleAlert size={12} /> 매칭 못 해서 남겨 둔 주문 {x.unmatched.length}개 — 이 전표에 안 들어갔어요
                </div>
                <ul className="mt-0.5 space-y-0.5">
                  {x.unmatched.slice(0, 8).map((u, i) => (
                    <li key={i}>
                      {[u.order, u.product, u.option].filter(Boolean).join(" · ")}
                      {u.why && <span className="text-amber-700"> — {u.why}</span>}
                    </li>
                  ))}
                  {x.unmatched.length > 8 && <li>외 {x.unmatched.length - 8}개</li>}
                </ul>
              </div>
            )}
          </div>
        ))}
      </div>
      {err && (
        <div className="mt-2 flex items-start justify-between gap-2 text-xs text-rose-700">
          {err}
          <button type="button" onClick={() => setErr("")} aria-label="닫기">
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
