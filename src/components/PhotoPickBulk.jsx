/**
 * 사진 셀렉 › 여러 코디 한꺼번에 (2027-01-01 세원 "erp 사진셀렉 칸에도 A컷 한번에 넣기. 이보토 넣기 버튼을 만들어주든가")
 *   kind "out" = 보정이 끝난 코디를 이보토에서 JPEG (Large)로 내보내기 — 끝난 것만 켜게 처음엔 모두 꺼 둔다(1/1 세원 "한 파일 보정하면 전체선택 -> 내보내기 -> JPEG (Large)")
 *   kind "put" = 별로 고른 사진을 코디마다 A컷 폴더에 · kind "evo" = A컷을 코디마다 이보토 새 프로젝트로(제목 = 드랍 날짜 + 코디)
 * 누르면 코디마다 pickm_<코디> 에 부탁을 적고, 사무실 PC(photo_sync.py)가 차례로 한다. 창을 닫아도 이어진다.
 */
import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { loadKey, md, onSettingsChange, watchKeys } from "../lib/shoot";
import { askFor, docKey, markKey, outLeft, request, sendLeft, starred, waiting } from "../lib/photoPick";
import { Sheet, SheetHead } from "./ShootBits";

const WORD = {
  put: { title: "A컷 한번에 넣기", none: "지금 넣을 사진이 없어요. 별로 고른 사진은 모두 A컷 폴더에 있어요.", going: "A컷 폴더에 넣는 중" },
  evo: { title: "이보토에 넣기", none: "지금 넣을 사진이 없어요. A컷에 있는 사진은 모두 이보토에 있어요.", going: "이보토에 넣는 중" },
  out: { title: "보정본 내보내기", none: "지금 내보낼 사진이 없어요. 이보토에 넣은 사진은 모두 내보냈어요.", going: "이보토에서 내보내는 중" },
};
/** 단추·안내의 움직임 말 */
const DO = { put: ["넣기", "넣어요", "넣는 중"], evo: ["넣기", "넣어요", "넣는 중"], out: ["내보내기", "내보내요", "내보내는 중"] };
const NOTE = {
  put: "별로 고른 사진을 사무실 PC의 A컷 폴더에 복사해요. 촬영 원본은 옮기거나 지우지 않아요.",
  evo: "사무실 PC에 이보토가 켜져 있어야 해요. 넣는 동안 이보토가 화면 앞으로 뜨고, 코디마다 20초쯤 걸려요.",
  out: "보정이 끝난 코디만 켜 주세요. 이보토에 남긴 사진을 JPEG (Large)로 보정본 폴더에 내보내요. 사무실 PC에 이보토가 켜져 있어야 하고, 내보내는 동안 이보토가 화면 앞으로 떠요.",
};

/** 지금 별·A컷을 다시 읽어 코디 하나가 몇 장 넣을 것인지 */
async function look(c, kind, online) {
  const [v, doc] = await Promise.all([loadKey(markKey(c), online, { m: {} }), kind === "put" ? loadKey(docKey(c), online, { files: [] }) : null]);
  if (kind === "evo") return { c, req: v.evo, n: c.evo, text: `A컷 ${c.evo}장` };
  // 내보낼 땐 그 코디 사진을 모두 고른다 — 앞서 내보낸 것도 같이 나간다
  if (kind === "out") return { c, req: v.out, n: outLeft(c) && c.out.n, text: `이보토에 남긴 ${c.out.n}장${c.out.out ? ` · 그중 ${c.out.out}장은 전에 내보냈어요` : ""}` };
  const have = new Set((doc.files || []).map(([n]) => n));
  const a = new Set(doc.a || []);
  const stars = [...starred(v.m)].filter((n) => have.has(n));
  const add = stars.filter((n) => !a.has(n)).length;
  const cut = add ? 0 : c.left || 0; // 별을 뺀 것만 남은 코디
  return { c, req: v.put, n: add || cut, text: add ? `별 ${stars.length}장${add < stars.length ? ` · 새로 넣을 것 ${add}장` : ""}` : `별을 뺀 ${cut}장 빼기` };
}

const resultOf = (r, kind) => {
  if (r.state === "ask") return r.wait ? "사무실 PC에서 이보토를 쓰는 중이에요. 2분 동안 손을 멈추면 " + DO[kind][1] : "차례를 기다려요";
  if (r.state === "doing") return WORD[kind].going;
  if (r.state === "fail") return r.msg || (kind === "out" ? "내보내지 못했어요. 다시 눌러 주세요" : "넣지 못했어요. 다시 눌러 주세요");
  if (kind === "out") return r.added ? `${r.added}장 내보냄${r.dir ? ` · ${r.dir} 폴더` : ""}` : "이미 모두 내보냈어요";
  if (kind === "evo") return r.added ? `${r.added}장 넣음` : "이미 이보토에 있어요";
  return [r.added && `${r.added}장 넣음`, r.gone && `${r.gone}장 뺌`].filter(Boolean).join(" · ") || "바뀐 것 없음";
};

export default function PhotoPickBulk({ kind, list, by, online, one, onClose }) {
  const W = WORD[kind];
  const [first] = useState(list); // 넣는 동안 목록이 새로 와도 줄이 사라지지 않게
  const [rows, setRows] = useState(null);
  const [off, setOff] = useState(() => new Set(kind === "out" && !one ? list.map((c) => c.id) : [])); // 체크를 끈 코디(one = 코디 안에서 연 것이라 이미 고른 셈)
  const [sent, setSent] = useState({}); // 여기서 누른 부탁 {코디: 부탁}
  const [say, setSay] = useState("");
  const [slow, setSlow] = useState(false);
  const keys = useMemo(() => first.map(markKey), [first]);

  useEffect(() => {
    let stop = false;
    sendLeft(online);
    const read = () =>
      Promise.all(first.map((c) => look(c, kind, online)))
        .then((v) => !stop && (setRows((was) => (was ? was.map((w, i) => ({ ...w, req: v[i].req })) : v.filter((r) => r.n > 0 || waiting(r.req)))), setSay("")))
        .catch(() => !stop && setSay("목록을 못 읽었어요. 저절로 다시 읽어요"));
    const t = setTimeout(read, 400); // 방금 준 별이 먼저 저장되게
    const offs = [onSettingsChange((k) => keys.includes(k) && read()), keys.length ? watchKeys(keys, read, 3000) : () => {}];
    return () => {
      stop = true;
      clearTimeout(t);
      offs.forEach((f) => f());
    };
  }, [first, keys, kind, online]);

  // 내가 누른 부탁은 서버 답이 오기 전까지 '기다려요'로
  const reqOf = (r) => {
    const s = sent[r.c.id];
    return s && r.req?.id !== s.id ? s : s || waiting(r.req) ? r.req : null;
  };
  const going = (rows || []).some((r) => waiting(reqOf(r)));
  const pick = (rows || []).filter((r) => !off.has(r.c.id) && (!reqOf(r) || reqOf(r).state === "fail"));
  const total = pick.reduce((n, r) => n + r.n, 0);
  useEffect(() => {
    setSlow(false);
    if (!going) return;
    const t = setTimeout(() => setSlow(true), 60000);
    return () => clearTimeout(t);
  }, [going]);
  const started = (rows || []).some((r) => reqOf(r) && (reqOf(r).state !== "ask" || reqOf(r).wait));

  const pickFirst = kind === "out" && !pick.length && !(rows || []).some(reqOf); // 아직 하나도 안 켬

  const go = async () => {
    setSay("");
    const jobs = pick.map((r) => [r, request(by, r.n)]);
    setSent((v) => ({ ...v, ...Object.fromEntries(jobs.map(([r, q]) => [r.c.id, q])) }));
    for (const [r, q] of jobs) {
      try {
        await askFor(r.c, online, kind, q);
      } catch {
        setSent((v) => Object.fromEntries(Object.entries(v).filter(([k]) => k !== r.c.id)));
        setSay("몇 개는 보내지 못했어요. 다시 눌러 주세요");
      }
    }
  };

  return (
    <Sheet onClose={onClose}>
      <SheetHead title={W.title} onClose={onClose} />
      <div className="min-h-0 overflow-y-auto px-4 py-4">
        {!rows ? (
          <p className="py-6 text-center text-sm text-stone-500">{first.length ? say || "불러오는 중" : W.none}</p>
        ) : !rows.length ? (
          <p className="py-6 text-center text-sm text-stone-600">{W.none}</p>
        ) : (
          <>
            <p className="mb-3 text-sm leading-relaxed text-stone-600">
              {NOTE[kind]}
            </p>
            <ul className="space-y-2" data-pick-bulk={kind}>
              {rows.map((r) => {
                const q = reqOf(r);
                const on = !off.has(r.c.id);
                const lock = q && q.state !== "fail"; // 못 한 것은 다시 고를 수 있게
                return (
                  <li key={r.c.id}>
                    <label className={"flex items-start gap-3 rounded-xl border p-3 " + (lock || !on ? "border-stone-200 bg-stone-50" : "border-stone-300 bg-white")}>
                      {lock ? (
                        <span className={"mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full " + (q.state === "done" ? "bg-emerald-700 text-white" : "bg-stone-300")}>{q.state === "done" && <Check size={13} strokeWidth={3} />}</span>
                      ) : (
                        <input type="checkbox" checked={on} onChange={() => setOff((v) => (v.has(r.c.id) ? new Set([...v].filter((x) => x !== r.c.id)) : new Set([...v, r.c.id])))} className="mt-0.5 h-5 w-5 shrink-0 accent-rose-700" />
                      )}
                      <span className="min-w-0 flex-1">
                        <b className="line-clamp-2 text-sm leading-snug font-semibold text-stone-900">
                          {r.c.drop && `${md(r.c.drop)} ${r.c.no}번 · `}
                          {r.c.name}
                        </b>
                        <span role={q ? "status" : undefined} className={"mt-0.5 block text-[13px] tabular-nums " + (q?.state === "fail" ? "font-semibold text-rose-700" : q?.state === "done" ? "font-semibold text-emerald-700" : "text-stone-500")}>
                          {q ? resultOf(q, kind) : r.text}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {rows?.length > 0 && (
        <div className="shrink-0 border-t border-stone-200 px-4 py-3">
          {(say || going) && <p className={"mb-2 text-center text-sm " + (say ? "font-semibold text-rose-700" : "text-stone-600")}>{say || (slow && !started ? `사무실 PC가 꺼져 있으면 켜질 때 ${DO[kind][1]}` : `이 창은 닫아도 돼요. 사무실 PC가 이어서 ${DO[kind][1]}`)}</p>}
          <button type="button" disabled={(going && !pick.length) || pickFirst} onClick={pick.length ? go : onClose} className="min-h-12 w-full rounded-xl bg-rose-700 font-bold text-white hover:bg-rose-800 disabled:bg-stone-200 disabled:text-stone-500">
            {pick.length ? `코디 ${pick.length}개 · ${total}장 ${kind === "put" && pick.every((r) => r.text.endsWith("빼기")) ? "맞추기" : DO[kind][0]}` : going ? DO[kind][2] : pickFirst ? "보정이 끝난 코디를 켜 주세요" : "닫기"}
          </button>
        </div>
      )}
    </Sheet>
  );
}
