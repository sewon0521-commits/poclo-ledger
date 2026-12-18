import { useState } from "react";

// 표 안에서 수백 개가 한꺼번에 그려진다 — 형식기는 하나만 만들어 돌려 쓴다
const NUM = new Intl.NumberFormat("ko-KR");

/**
 * 표 안에서 숫자를 눌러 바로 고치는 칸.
 *
 * 자동으로 들어온 값이든 손으로 넣은 값이든 여기서 덮어쓸 수 있다. 눌러야 입력칸이
 * 되고, 벗어나면 저장한다. Esc를 누르면 고치기 전으로 돌아간다.
 */
export default function EditNum({ value, onSave, align = "right", placeholder = "—", tone, display, title, hint }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const start = () => {
    setDraft(String(Math.round(value || 0)));
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const n = Math.round(Number(String(draft).replace(/[^\d.-]/g, "")) || 0);
    if (n !== Math.round(value || 0)) onSave(n);
  };

  if (editing) {
    const input = (
      <input
        autoFocus
        value={draft}
        inputMode="numeric"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setEditing(false);
        }}
        className="w-full rounded border border-rose-600 bg-white px-1.5 py-0.5 text-right tabular-nums outline-none"
      />
    );
    // hint — 고치는 값이 보이던 숫자와 다를 때(광고비 합계 칸에서 메타 광고비를 고칠 때) 무엇을 고치는지 알린다
    if (!hint) return input;
    return (
      <span className="block">
        {input}
        <span className="mt-0.5 block text-right text-[10px] leading-tight whitespace-normal text-stone-400">{hint}</span>
      </span>
    );
  }
  const shown = display ?? value;

  return (
    <button
      type="button"
      onClick={start}
      title={title || "눌러서 고치기"}
      className={
        "w-full rounded px-1.5 py-0.5 tabular-nums hover:bg-stone-100 " +
        (align === "right" ? "text-right" : "text-left") +
        " " +
        (tone || (shown ? "text-stone-700" : "text-stone-300"))
      }
    >
      {shown ? NUM.format(Math.round(shown)) : placeholder}
    </button>
  );
}
