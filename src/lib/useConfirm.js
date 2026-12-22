import { useCallback, useEffect, useMemo, useState } from "react";
import { changeKey, loadLatest, onSettingsChange, watchKeys } from "./shoot";
import { KEY, EMPTY, openCount } from "./confirmQueue";

/**
 * 오늘 볼 것 읽고 쓰기 (12/23) — App 이 한 번만 부르고 메뉴 숫자와 화면이 같은 값을 쓴다.
 * 다른 창(파이썬)은 방송을 못 보내서 30초마다 바뀐 시각만 본다. 늘 떠 있는 읽기라 종(NotifyBell)과 같은 간격.
 */
export function useConfirm(online) {
  const [st, setSt] = useState({ value: EMPTY, ready: false, err: "" });

  const load = useCallback(
    (at) =>
      loadLatest(KEY, online, EMPTY, at || null)
        .then((r) => !r.skip && !r.older && setSt({ value: r.value, ready: true, err: "" }))
        .catch(() => setSt((s) => ({ ...s, err: "불러오지 못했어요. 인터넷을 확인하고 다시 눌러 주세요." }))),
    [online],
  );

  useEffect(() => {
    load();
    const off = onSettingsChange((k, at) => k === KEY && load(at));
    const stop = watchKeys([KEY], (_, at) => load(at), 30000);
    const vis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", vis);
    return () => {
      off();
      stop();
      document.removeEventListener("visibilitychange", vis);
    };
  }, [load]);

  const change = useCallback(
    async (fn) => {
      const value = await changeKey(KEY, online, fn, EMPTY);
      setSt({ value, ready: true, err: "" });
      return value;
    },
    [online],
  );

  const count = useMemo(() => openCount(st.value), [st.value]);
  return { ...st, online, count, load, change };
}
