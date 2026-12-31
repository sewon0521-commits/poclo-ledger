import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Footprints, X } from "lucide-react";
import { Sheet, SheetHead, Photo, Viewer } from "./ShootBits";
import GoodsBoard from "./GoodsBoard";
import { autoOpt, codiItems, codiName, codiOpts, md } from "../lib/shoot";
import { moveTo, normalize } from "../lib/sinsang";
import { GOODS, codiGoods, codiGoodsTexts, goodsKey } from "../lib/styling";
import { dayKey } from "../lib/journal";

/**
 * 코디 카드 아래 '신발·잡화 고르기' (12/31 세원: "코디 다 짜면 지원이가 그거 보고 바로 악세만 고를 수 있게 밑에 뜨게 만들어주면 좋을듯?")
 * 예전엔 연필(코디 고치기) 창에서 옷까지 섞인 상품 전체를 내려 가며 골랐다. 이제:
 *   카드 맨 아래 막대(GoodsBar) → 이 창 — 위에 그 코디 옷 사진과 고른 것, 아래에 신발·잡화만(GoodsBoard). 같은 촬영일 코디를 이전/다음으로 이어서.
 * 누르면 저절로 저장된다. 코디 상품(itemIds)에 넣는다 — 폴더 이름·드랍 보드·디테일컷이 itemIds 를 보니까. 빼면 스타일링 창에서 골랐던 것도 같이 뺀다.
 * 고른 상품을 '촬영' 단계로 옮기는 건 다른 코디로 넘어가거나 창을 닫을 때 한 번에.
 */
const editCodi = (id, fn) => (v) => ({ ...v, items: (v.items || []).map((x) => (x.id === id ? fn(x) : x)) });

/** 코디 카드 맨 아래 막대 — 안 골랐으면 노랗게 */
export function GoodsBar({ c, d, onOpen }) {
  const goods = codiGoods(c, d.items);
  const texts = codiGoodsTexts(c);
  const n = goods.length + texts.length;
  const kinds = GOODS.filter((p) => goods.some((x) => goodsKey(x) === p.key) || (c.styling?.[p.key] || []).some((s) => s.text)).map((p) => p.label);
  return (
    <button
      type="button"
      onClick={onOpen}
      data-goods-bar
      className={"flex min-h-12 w-full items-center gap-2 border-t px-3 py-2 text-left text-sm " + (n ? "border-stone-100 hover:bg-stone-50" : "border-amber-200 bg-amber-50 hover:bg-amber-100")}
    >
      <Footprints size={16} className={"shrink-0 " + (n ? "text-stone-400" : "text-amber-700")} />
      <span className="min-w-0 flex-1 truncate">
        <b className={n ? "text-stone-800" : "text-amber-900"}>{n ? `신발·잡화 ${n}` : "신발·잡화 아직 안 골랐어요"}</b>
        {n > 0 && <span className="ml-1.5 text-xs text-stone-500">{kinds.join(" · ")}</span>}
      </span>
      <span className={"flex shrink-0 items-center text-sm font-semibold " + (n ? "text-stone-600" : "text-amber-900")}>
        {n ? "바꾸기" : "고르기"} <ChevronRight size={16} />
      </span>
    </button>
  );
}

export default function CodiGoods({ c, list, d, onMove, onClose }) {
  const [zoom, setZoom] = useState(null);
  const goods = codiGoods(c, d.items);
  const goodsIds = new Set(goods.map((x) => x.id));
  const clothes = codiItems(c, d.items).filter((x) => !goodsIds.has(x.id));
  const at = list.findIndex((x) => x.id === c.id);
  const src = (x) => d.urls[x.photo] || x.photoUrl;

  // 새로 고른 상품을 '촬영'(픽) 단계 · 촬영일로 — 코디를 넘기거나 닫을 때 한 번에(코디 고치기 저장과 같은 규칙)
  const added = useRef(new Set());
  const live = useRef(null);
  useEffect(() => {
    live.current = { save: d.saveItems, day: c.shootDate || "" };
  });
  useEffect(() => {
    const ids = added.current;
    return () => {
      if (!ids.size) return;
      const got = new Set(ids);
      const { save, day } = live.current;
      ids.clear();
      save((v) => ({
        ...v,
        items: (v.items || []).map((raw) => {
          if (!got.has(raw.id)) return raw;
          const x = normalize(raw);
          return ["request", "arrived", "pick"].includes(x.stage) ? { ...moveTo(x, "pick", dayKey()), shootDate: day || x.shootDate || "" } : raw;
        }),
      }));
    };
  }, [c.id]);

  const flip = (x) => {
    const on = goodsIds.has(x.id);
    if (on) added.current.delete(x.id);
    else added.current.add(x.id);
    d.saveCodis(
      editCodi(c.id, (cur) => {
        const colors = { ...(cur.colors || {}) };
        if (on) {
          delete colors[x.id];
          const styling = cur.styling && { ...cur.styling, ...Object.fromEntries(GOODS.filter((p) => cur.styling[p.key]).map((p) => [p.key, cur.styling[p.key].filter((s) => s.itemId !== x.id)])) };
          return { ...cur, itemIds: (cur.itemIds || []).filter((id) => id !== x.id), colors, ...(styling ? { styling } : {}) };
        }
        const auto = autoOpt(x);
        if (!colors[x.id]?.length && auto.length) colors[x.id] = auto;
        return { ...cur, itemIds: [...(cur.itemIds || []).filter((id) => id !== x.id), x.id], colors };
      }),
    );
  };
  const setColor = (id, col) => d.saveCodis(editCodi(c.id, (cur) => ({ ...cur, colors: { ...(cur.colors || {}), [id]: col ? [col] : [] } })));

  // GoodsBoard 는 스타일링 모양({신발칸: [{itemId}]})으로 읽는다
  const st = {};
  for (const x of goods) {
    const key = GOODS.find((p) => (c.styling?.[p.key] || []).some((s) => s.itemId === x.id))?.key || goodsKey(x);
    st[key] = [...(st[key] || []), { itemId: x.id }];
  }
  const go = (step) => onMove(list[at + step].id);
  const step = "flex min-h-11 items-center gap-1 rounded-xl px-4 text-sm font-semibold disabled:opacity-30 ";

  return (
    <>
    <Sheet xwide onClose={() => (zoom ? setZoom(null) : onClose())}>
      <SheetHead
        title="신발·잡화 고르기"
        onClose={onClose}
        right={
          <span className="shrink-0 text-sm text-stone-500 tabular-nums">
            {c.shootDate ? `${md(c.shootDate)} 촬영 · ` : ""}코디 {at + 1} / {list.length}
          </span>
        }
      />
      {/* 이 코디 옷과 고른 것 — 아래를 내려도 늘 보이고, 골라도 높이가 안 변한다 */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-stone-200 bg-stone-50 px-4 py-3 md:flex-row md:gap-5" data-goods-top>
        <div className="min-w-0 md:max-w-[45%]">
          <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {clothes.map((x, i) => (
              <Photo key={x.id} url={src(x)} onClick={() => setZoom({ urls: clothes.map(src).filter(Boolean), start: clothes.slice(0, i).filter(src).length })} className="aspect-[3/4] w-16 shrink-0 cursor-zoom-in rounded-lg md:w-24" />
            ))}
          </div>
          <p className="mt-1 truncate text-xs text-stone-500" title={codiName({ ...c, itemIds: clothes.map((x) => x.id) }, d.items)}>
            {codiName({ ...c, itemIds: clothes.map((x) => x.id) }, d.items)}
          </p>
        </div>
        <div className="flex h-[4.5rem] min-w-0 shrink-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] md:h-32 md:flex-1 md:flex-wrap md:content-start md:overflow-y-auto" data-goods-picked>
          {!goods.length && <p className="text-sm text-stone-400">아래에서 누르면 여기에 담겨요. 저절로 저장돼요.</p>}
          {goods.map((x) => {
            const mine = (c.colors?.[x.id] || []).filter(Boolean);
            const opts = [...new Set([...codiOpts(x).all, ...mine])];
            return (
              <div key={x.id} className="flex h-15 w-52 shrink-0 md:w-[11.75rem] items-center gap-2 rounded-xl border border-stone-200 bg-white p-1.5">
                <Photo url={src(x)} className="h-12 w-9 shrink-0 rounded-md" />
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-xs text-stone-800" title={x.name}>
                    {x.name}
                  </b>
                  {mine.length > 1 ? (
                    <span className="block truncate text-xs text-stone-500">{mine.join(", ")}</span>
                  ) : opts.length ? (
                    <select
                      value={mine[0] || ""}
                      onChange={(e) => setColor(x.id, e.target.value)}
                      aria-label={`${x.name} 색`}
                      className={"mt-0.5 h-7 w-full rounded-md border px-1 text-xs " + (mine.length ? "border-stone-200 bg-white text-stone-700" : "border-amber-300 bg-amber-50 text-amber-900")}
                    >
                      <option value="">색 고르기</option>
                      {opts.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : null}
                </span>
                <button type="button" onClick={() => flip(x)} aria-label={`${x.name} 빼기`} className="hit relative shrink-0 p-1 text-stone-400 hover:text-rose-700">
                  <X size={15} />
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <div key={c.id} className="min-h-0 flex-1 overflow-y-auto p-4" data-goods-scroll>
        <GoodsBoard st={st} d={d} codi={{ id: c.id, itemIds: [] }} dayCodis={list} onZoom={(urls) => setZoom({ urls, start: 0 })} onFlip={flip} />
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-stone-200 p-3">
        <button type="button" onClick={() => go(-1)} disabled={at <= 0} className={step + "border border-stone-200 bg-white text-stone-700"}>
          <ChevronLeft size={16} /> 이전 코디
        </button>
        {at < list.length - 1 ? (
          <button type="button" onClick={() => go(1)} className={step + "bg-rose-700 text-white"}>
            다음 코디 <ChevronRight size={16} />
          </button>
        ) : (
          <button type="button" onClick={onClose} className={step + "bg-rose-700 text-white"}>
            다 골랐어요
          </button>
        )}
      </footer>
    </Sheet>
    {/* 움직이는 창(.sheet) 안에 두면 전체 화면이 갇힌다 — 밖에 */}
    {zoom && <Viewer slides={zoom.urls.map((url) => ({ url }))} start={zoom.start} onClose={() => setZoom(null)} />}
    </>
  );
}
