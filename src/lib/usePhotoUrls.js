import { useEffect, useState } from "react";
import { signUrls, urlOf } from "./photoPick";

/** 보관 이름들의 주소를 받아 두고, 오면 다시 그린다 (사진 셀렉·사진 순서) */
export function useUrls(keys, online, chunk = 200) {
  const [, tick] = useState(0);
  const sig = keys.length ? `${keys.length}|${keys[0]}|${keys[keys.length - 1]}` : "";
  useEffect(() => {
    let stop = false;
    (async () => {
      for (let i = 0; i < keys.length && !stop; i += chunk) {
        const part = keys.slice(i, i + chunk);
        if (part.every(urlOf)) continue;
        for (let n = 0; n < 4 && !stop; n++) {
          try {
            await signUrls(part, online);
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 1500 * (n + 1)));
          }
        }
        if (!stop) tick((x) => x + 1);
      }
    })();
    return () => {
      stop = true;
    };
  }, [sig, online]); // eslint-disable-line react-hooks/exhaustive-deps
}
