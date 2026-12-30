import { useEffect, useRef } from "react";

const sec = (t) => `${(Math.max(0, t) || 0).toFixed(1)}초`;

/**
 * 영상 밑 막대 — 손가락으로 끌어 원하는 장면으로 (12/31 세원: "영상 볼 때 내가 움직일 수 있게해줘").
 * 끄는 동안은 멈춰서 그 장면을 보여 주고, 놓으면 돌고 있던 영상만 이어서 돈다. [start, end] 만 도는 영상은 그 구간만 움직인다.
 */
export default function VideoScrub({ videoRef, start = 0, end = 0, className = "" }) {
  const bar = useRef(null);
  const now = useRef(null);
  const all = useRef(null);
  const drag = useRef(false);
  const resume = useRef(false);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    const draw = () => {
      const last = end > start ? end : v.duration || 0;
      const b = bar.current;
      if (!b) return;
      b.max = String(last || 1);
      b.disabled = !last;
      if (!drag.current) b.value = String(v.currentTime);
      now.current.textContent = sec(v.currentTime - start);
      all.current.textContent = sec(last - start);
    };
    const run = () => {
      draw();
      raf = v.paused ? 0 : requestAnimationFrame(run);
    };
    const go = () => {
      cancelAnimationFrame(raf);
      run();
    };
    const on = ["loadedmetadata", "durationchange", "play", "pause", "seeked"];
    on.forEach((n) => v.addEventListener(n, go));
    go();
    return () => {
      cancelAnimationFrame(raf);
      on.forEach((n) => v.removeEventListener(n, go));
    };
  }, [videoRef, start, end]);
  const drop = () => {
    if (!drag.current) return;
    drag.current = false;
    if (resume.current) videoRef.current?.play().catch(() => {});
  };
  const hold = () => {
    if (drag.current) return;
    const v = videoRef.current;
    drag.current = true;
    resume.current = !v.paused;
    v.pause();
    window.addEventListener("pointerup", drop, { once: true }); // 막대 밖에서 손을 떼도
  };
  return (
    <div className={"flex items-center gap-2.5 text-xs font-semibold tabular-nums " + className}>
      <span ref={now} className="w-9 shrink-0 text-right">0.0초</span>
      <input
        ref={bar}
        type="range"
        min={start}
        max="1"
        step="0.01"
        defaultValue={start}
        aria-label="영상 장면 옮기기"
        onPointerDown={hold}
        onPointerCancel={drop}
        onBlur={drop}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          videoRef.current.currentTime = Number(e.currentTarget.value);
        }}
        className="h-11 min-w-0 flex-1 cursor-pointer touch-none accent-rose-600"
      />
      <span ref={all} className="w-9 shrink-0">0.0초</span>
    </div>
  );
}
