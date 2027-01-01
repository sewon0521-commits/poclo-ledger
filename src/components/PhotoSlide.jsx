import { useState } from "react";

/** 큰 사진 한 장 — 작은 것을 먼저 보이고 큰 것이 오면 바꾼다 (사진 셀렉·사진 순서) */
export default function PhotoSlide({ small, big, name }) {
  const [ok, setOk] = useState(false);
  return (
    <>
      {small && !ok && <img src={small} alt="" className="absolute inset-0 h-full w-full object-contain" />}
      {big && <img src={big} alt={name} draggable={false} onLoad={() => setOk(true)} className={"absolute inset-0 h-full w-full object-contain " + (ok ? "" : "opacity-0")} />}
    </>
  );
}
