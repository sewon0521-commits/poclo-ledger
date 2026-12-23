// 반복 확인·다시 받기를 서버가 버틸 만큼만 (12/23)
// 세원: "요즘 렉이 좀 걸려서 컨트롤 쉬프트R 누르면 로딩이 계속 되거나 그러네" — 12/23 21:40 부터 서버가 통째로 멈췄다.
//   · 창을 오갈 때마다 장부·매출·릴스 전체를 다시 받았고(19시대 877번), 4초마다 하는 확인이 **앞 확인의 답이 안 와도** 계속 나가서 쌓였다
//   · 그래서 서버가 한 번 느려지면 요청이 더 쌓여 스스로 못 돌아왔다

const SLOW = 5000; // 이보다 오래 걸리면 서버가 힘든 것 — 다음 확인을 늦춘다
const MAX = 60000;

/**
 * ms 마다 fn — 앞의 것이 끝난 뒤에만 다음을 센다. 느리거나(5초↑) 실패하면 간격을 두 배씩(최대 1분) 늘리고, 다시 빨라지면 원래대로.
 * fn 이 false 를 돌려주거나 던지면 실패로 본다. 끄는 함수를 돌려준다.
 */
export function pollEvery(fn, ms) {
  let stop = false;
  let wait = ms;
  let timer = null;
  const run = async () => {
    const at = Date.now();
    let ok = true;
    try {
      ok = (await fn()) !== false;
    } catch {
      ok = false;
    }
    if (stop) return;
    wait = ok && Date.now() - at < SLOW ? ms : Math.max(ms, Math.min(wait * 2, MAX));
    timer = setTimeout(run, wait);
  };
  timer = setTimeout(run, ms);
  return () => {
    stop = true;
    clearTimeout(timer);
  };
}

/** 같은 읽기를 한 번에 하나만 — 도는 중에 또 부르면 끝난 뒤 딱 한 번 더 읽는다(그 사이 부른 건 하나로 합침) */
export function oneAtATime(fn) {
  let job = null;
  let again = false;
  return () => {
    if (job) {
      again = true;
      return job;
    }
    job = (async () => {
      try {
        do {
          again = false;
          await fn();
        } while (again);
      } finally {
        job = null;
      }
    })();
    return job;
  };
}

/** 짧은 사이에 여러 번 불리면 마지막에 한 번만 — 상품을 여러 개 담을 때 거래처가 줄줄이 저장되는 경우 */
export function settleThen(fn, ms) {
  let t = null;
  const go = () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
  go.cancel = () => clearTimeout(t);
  return go;
}

/** 탭을 다시 볼 때 한 번 — visibilitychange 와 focus 가 같이 와도 gap 안에는 한 번만. 끄는 함수를 돌려준다 */
export function onReturn(fn, gap) {
  let last = Date.now();
  const f = () => {
    if (document.visibilityState !== "visible") return;
    const g = typeof gap === "function" ? gap() : gap;
    if (Date.now() - last < g) return;
    last = Date.now();
    fn();
  };
  document.addEventListener("visibilitychange", f);
  window.addEventListener("focus", f);
  return () => {
    document.removeEventListener("visibilitychange", f);
    window.removeEventListener("focus", f);
  };
}
