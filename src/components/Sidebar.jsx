import { useEffect, useRef, useState } from "react";
import { X, Volume2, VolumeX, Check, PanelRight } from "lucide-react";
import { SOUNDS, soundKind, setSoundKind, tick } from "../lib/clickSound";
import { SECTIONS, sectionOf, firstPageOf } from "../lib/nav";

// 메뉴 숫자 (12/23 오늘 볼 것) — counts = {화면 키: 안 본 수}, 0 이면 안 보인다
const Count = ({ n, className = "" }) => (n > 0 ? <span className={"rounded-full bg-rose-600 px-1.5 text-[11px] leading-[18px] font-bold text-white tabular-nums " + className}>{n > 99 ? "99+" : n}</span> : null);
const countOf = (s, counts) => s.groups.reduce((a, g) => a + g.items.reduce((b, i) => b + (counts?.[i.key] || 0), 0), 0);

function Rail({ section, onSection, counts }) {
  return (
    <div className="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-stone-200 bg-white py-3">
      <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-rose-700 text-sm font-bold text-white">
        포
      </div>
      {SECTIONS.map((s) => {
        const { key, label, icon: Icon } = s;
        const on = section === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSection(key)}
            aria-current={on ? "page" : undefined}
            className={
              "relative flex w-12 flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium transition " +
              (on ? "bg-rose-700 text-white" : "text-stone-500 hover:bg-stone-100")
            }
          >
            <Icon size={19} />
            {label}
            <Count n={countOf(s, counts)} className="absolute -top-1 -right-1 ring-2 ring-white" />
          </button>
        );
      })}
      <SoundToggle />
    </div>
  );
}

/** 누르는 소리 고르기 — 눌러서 들어 보고 고른다. 기기마다 따로 기억 */
function SoundToggle() {
  const [kind, setKind] = useState(soundKind);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={box} data-sound-menu className="relative mt-auto">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="누르는 소리 고르기"
        title="누르는 소리 고르기"
        className="flex h-9 w-9 items-center justify-center rounded-xl text-stone-400 hover:bg-stone-100 hover:text-stone-600"
      >
        {kind === "off" ? <VolumeX size={17} /> : <Volume2 size={17} />}
      </button>
      {open && (
        <div className="sheet absolute bottom-0 left-full z-50 ml-2 w-60 rounded-xl border border-stone-200 bg-white py-1.5 shadow-lg">
          <div className="px-3 pt-1 pb-1.5 text-[11px] font-semibold text-stone-400">누르는 소리 · 눌러서 들어 보기</div>
          {SOUNDS.map(([k, name, hint]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setSoundKind(k);
                setKind(k);
                tick(k);
              }}
              className={"flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-stone-50 " + (kind === k ? "bg-rose-50" : "")}
            >
              <span className="mt-0.5 w-3.5 shrink-0 text-rose-700">{kind === k && <Check size={14} />}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-stone-800">{name}</span>
                <span className="block text-[11px] text-stone-400">{hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// 창 나누기 (10/21) — onSide 가 있으면(넓은 화면) Ctrl·Shift·가운데 클릭 = 오른쪽 창에 열기, 줄 오른쪽 '옆에 열기' 단추
function Panel({ section, page, onPage, onSide, sidePage = "", counts }) {
  const current = SECTIONS.find((s) => s.key === section) || SECTIONS[0];
  return (
    <nav className="w-52 shrink-0 overflow-y-auto border-r border-stone-200 bg-white p-3">
      <div className="px-2 pt-1 pb-3">
        <div className="font-bold text-stone-900">포클로ERP</div>
        <div className="text-xs text-stone-400">{current.label}</div>
      </div>
      {current.groups.map((g) => (
        <div key={g.group} className="mb-4">
          <div className="px-3 pb-1.5 text-xs font-medium text-stone-400">{g.group}</div>
          {g.items.map(({ key, label, icon: Icon }) => (
            <div key={key} className="group/item relative mb-0.5">
              <button
                type="button"
                onClick={(e) => (onSide && (e.ctrlKey || e.metaKey || e.shiftKey) ? onSide(key) : onPage(key))}
                onAuxClick={(e) => onSide && e.button === 1 && (e.preventDefault(), onSide(key))}
                className={
                  "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition " +
                  (page === key ? "bg-rose-700 text-white" : sidePage === key ? "bg-rose-50 text-rose-800 ring-1 ring-rose-200 ring-inset" : "text-stone-600 hover:bg-stone-100")
                }
              >
                <Icon size={17} className="shrink-0" />
                <span className="min-w-0 truncate">{label}</span>
                <Count n={counts?.[key]} className={page === key ? "ring-1 ring-white/70" : ""} />
                {sidePage === key && <span className="ml-auto shrink-0 text-[10px] font-semibold text-rose-700">옆 창</span>}
              </button>
              {onSide && page !== key && sidePage !== key && (
                <button
                  type="button"
                  onClick={() => onSide(key)}
                  title="오른쪽 창에 열기 (Ctrl·Shift+클릭)"
                  aria-label={`${label} 옆 창에 열기`}
                  className="absolute top-1/2 right-1.5 hidden -translate-y-1/2 rounded-md p-1 text-stone-400 group-hover/item:block hover:bg-white hover:text-rose-700"
                >
                  <PanelRight size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
    </nav>
  );
}

export default function Sidebar({ page, onPage, onSide, sidePage, open, onClose, counts }) {
  const section = sectionOf(page);
  const goSection = (k) => onPage(firstPageOf(k));

  return (
    <>
      {/* 데스크톱: 띠 + 패널 */}
      {/* 화면을 내려도 메뉴는 제자리에 (9/28 세원: "스크롤을 내리면 목록 칸이 같이 딸려 내려가는데 그대로 놔둬줘") */}
      <div className="sticky top-0 hidden h-screen shrink-0 self-start md:flex">
        <Rail section={section} onSection={goSection} counts={counts} />
        <Panel section={section} page={page} onPage={onPage} onSide={onSide} sidePage={sidePage} counts={counts} />
      </div>

      {/* 모바일: 왼쪽에서 밀어 나오는 서랍. 같은 두 칸을 그대로 담는다 */}
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="메뉴 닫기"
            onClick={onClose}
            className="absolute inset-0 bg-stone-900/40"
          />
          <div className="absolute inset-y-0 left-0 flex bg-white shadow-xl">
            <Rail section={section} onSection={goSection} counts={counts} />
            <div className="relative">
              <button
                type="button"
                onClick={onClose}
                aria-label="닫기"
                className="absolute top-3 right-3 z-10 p-1 text-stone-400"
              >
                <X size={20} />
              </button>
              <Panel
                section={section}
                page={page}
                counts={counts}
                onPage={(k) => {
                  onPage(k);
                  onClose();
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
