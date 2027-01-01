import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// 사진 격자에서 끌어 옮기기 (2027-01-02, 촬영 › 사진 순서) — PC 는 바로 끌기, 폰은 꾹 눌러 끌기. 드랍 보드(DropBoard.jsx)와 같은 방식에
// 여러 장 한꺼번에 · 격자를 담은 칸(scroller)이 저절로 넘어가기를 더했다.
// 칸 = [data-sort-zone=<묶음>], 사진 = [data-sort-cell=<h>]. 끌기를 막을 단추는 [data-nodrag]
const HOLD = 280; // 폰: 이만큼 누르고 있으면 끌기
const SLOP = 8;
const EDGE = 90; // 위아래 이만큼 안에 들어오면 화면이 넘어간다

/** idsOf(h) = 같이 끌 사진들, onDrop({zone, ids, before}) — before = null 이면 맨 뒤 */
export function useGridDrag({ scroller, idsOf, onDrop }) {
  const [drag, setDrag] = useState(null); // {zone, ids:Set, h, x, y, w}
  const [mark, setMark] = useState(null); // {zone, h, side:'l'|'r', before}
  const g = useRef(null);
  const markRef = useRef(null);
  const ghost = useRef(null);
  const endAt = useRef(0);
  const fns = useRef({});

  const locate = () => {
    const d = g.current;
    const zone = [...scroller.current.querySelectorAll("[data-sort-zone]")].find((z) => z.dataset.sortZone === d.zone);
    let last = null;
    for (const el of zone?.querySelectorAll("[data-sort-cell]") || []) {
      const r = el.getBoundingClientRect();
      const h = el.dataset.sortCell;
      if (d.y < r.top || (d.y <= r.bottom && d.x < r.left + r.width / 2)) {
        // 윗줄 끝 오른쪽에 있으면 표시는 윗줄 끝에
        return last && d.y <= last.r.bottom && d.y < r.top ? { before: h, h: last.h, side: "r" } : { before: h, h, side: "l" };
      }
      last = { h, r };
    }
    return last && { before: null, h: last.h, side: "r" };
  };
  const track = () => {
    const d = g.current;
    if (!d?.on) return;
    if (ghost.current) ghost.current.style.transform = `translate(${d.x}px, ${d.y}px)`;
    const m = locate();
    const a = markRef.current;
    if (m?.h !== a?.h || m?.side !== a?.side || m?.before !== a?.before) setMark((markRef.current = m && { ...m, zone: d.zone }));
  };
  const start = () => {
    const d = g.current;
    d.on = true;
    d.ids = idsOf(d.h);
    document.body.style.userSelect = "none";
    setDrag({ zone: d.zone, ids: new Set(d.ids), h: d.h, x: d.x, y: d.y, w: d.w });
    const loop = () => {
      if (g.current !== d) return;
      const r = scroller.current.getBoundingClientRect();
      const up = r.top + EDGE - d.y;
      const down = d.y - (r.bottom - EDGE);
      const v = up > 0 ? -Math.min(26, Math.ceil(up / 5)) : down > 0 ? Math.min(26, Math.ceil(down / 5)) : 0;
      if (v) {
        scroller.current.scrollTop += v;
        track();
      }
      d.raf = requestAnimationFrame(loop);
    };
    d.raf = requestAnimationFrame(loop);
    track();
  };
  const end = (drop) => {
    const d = g.current;
    g.current = null;
    fns.current.off();
    if (!d) return;
    clearTimeout(d.timer);
    cancelAnimationFrame(d.raf);
    document.body.style.userSelect = "";
    const m = markRef.current;
    markRef.current = null;
    setMark(null);
    setDrag(null);
    if (!d.on) return;
    endAt.current = Date.now();
    if (drop && m && d.moved) onDrop({ zone: d.zone, ids: d.ids, before: m.before });
  };
  useLayoutEffect(() => {
    Object.assign(fns.current, { start, end, track });
  });

  useEffect(() => {
    const F = fns.current;
    const move = (e) => {
      const d = g.current;
      if (!d || e.pointerId !== d.id) return;
      d.x = e.clientX;
      d.y = e.clientY;
      if (Math.hypot(d.x - d.sx, d.y - d.sy) >= (d.touch ? SLOP : 5)) d.moved = true;
      if (!d.on) {
        if (!d.moved) return;
        if (d.touch) return F.end(false); // 꾹 누르기 전에 움직이면 화면을 미는 것
        F.start();
      }
      e.preventDefault();
      F.track();
    };
    const up = (e) => g.current && e.pointerId === g.current.id && F.end(true);
    const stop = () => F.end(false);
    const key = (e) => {
      if (e.key !== "Escape" || !g.current?.on) return;
      e.stopPropagation();
      F.end(false);
    };
    F.bind = () => {
      window.addEventListener("pointermove", move, { passive: false });
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", stop);
      window.addEventListener("keydown", key, true);
    };
    F.off = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", key, true);
    };
    // 끄는 동안 폰 화면이 같이 밀리지 않게 — 손가락이 닿기 전에 붙어 있어야 아이폰에서도 먹는다. 꾹 누르면 뜨는 사진 메뉴도 막는다
    const hold = (e) => g.current?.on && e.cancelable && e.preventDefault();
    const menu = (e) => (g.current?.touch || Date.now() - endAt.current < 400) && e.preventDefault();
    window.addEventListener("touchmove", hold, { passive: false });
    window.addEventListener("contextmenu", menu);
    return () => {
      F.end(false);
      window.removeEventListener("touchmove", hold);
      window.removeEventListener("contextmenu", menu);
    };
  }, []);

  const onDown = useCallback((e, zone, h) => {
    if (g.current || (e.pointerType === "mouse" && e.button !== 0) || e.target.closest("[data-nodrag]")) return;
    const touch = e.pointerType !== "mouse";
    const d = { id: e.pointerId, touch, zone, h, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, w: Math.min(e.currentTarget.getBoundingClientRect().width, 120), on: false, moved: false };
    g.current = d;
    if (touch)
      d.timer = setTimeout(() => {
        if (g.current !== d) return;
        try {
          navigator.vibrate?.(12);
        } catch {
          /* 진동이 없는 기기 */
        }
        fns.current.start();
      }, HOLD);
    fns.current.bind();
  }, []);
  /** 끌고 난 바로 뒤의 누름은 누른 게 아니다 */
  const justDragged = useCallback(() => Date.now() - endAt.current < 400, []);
  return { drag, mark, ghost, onDown, justDragged };
}
