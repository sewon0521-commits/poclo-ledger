// 멈추면 바로 보이게 (2026-11-20 세원 "CS 고도화 — 멈춰도 모름", 포클로_방향성 창 전달)
// 사무실 PC(poclo-cafe24 cs_worker ops_fail/ops_ok)가 settings ops_alerts {at, items:[{at, kind, name, msg, state: fail|ok}]} 에 쓴다:
//   네이버페이센터·톡톡·이지어드민 재고는 두 번 연속 실패면 fail 한 줄, 다시 되면 ok 한 줄 · 카톡은 멈추면 바로 fail.
// 종류마다 마지막 줄이 fail 이면 '멈춤' — 위 오른쪽 알림 종 + CS 관리 맨 위 빨간 줄. ok 가 오면 사라진다.
// PC 자체가 꺼지면 ops_alerts 도 못 쓰니까 cs_worker.at(1분마다 살아 있음)이 오래되면 그것도 알린다(9~23시만 — 밤엔 PC 를 끄기도 함).

export const OPS = {
  // 11/30 오후 세원 "ㅇㅇ 변경해줘" — 네이버페이센터 · 이지어드민 재고도 톡톡처럼 [새로고침](카톡·신마는 그대로)
  npay: { name: "네이버페이센터", fix: "어사이드에서 네이버페이센터에 로그인한 뒤 [새로고침]", url: "https://admin.pay.naver.com/o/v3/n/sale/delivery", retry: true },
  // 11/30 세원 "열기 링크 달지말고 새로고침 달아줘. 로그인하고 누를 수 있게" — retry: 빨간 줄에 [새로고침](사무실 PC 가 톡톡을 바로 다시 읽음, 읽기만)
  talk: { name: "네이버 톡톡", fix: "어사이드에서 톡톡 파트너센터에 로그인한 뒤 [새로고침]", url: "https://partner.talk.naver.com/web/accounts/102608245/chat?state=wait", retry: true },
  // 12/3 세원 "열기 누르면 크롬으로 연결되는데 우리는 어사이드 창으로 하잖아 — 어사이드로 랜딩하든 새로고침으로" → 카톡도 [새로고침]
  //   (= 예전 [카톡 다시 켜기]: cs_state.kakaoStop 지우기 + '지금 모으기' → 사무실 PC 가 어사이드에서 카톡 목록을 새 탭으로 다시 읽음, PC 코드 그대로)
  kakao: { name: "카톡 채널", fix: "어사이드에서 카카오비즈니스 화면(로그인)을 확인한 뒤 [새로고침]", url: "https://business.kakao.com/space/10151425/channel/_xixaxbRX/chats", retry: true },
  stock: { name: "이지어드민 재고", fix: "어사이드에서 이지어드민에 로그인한 뒤 [새로고침]", url: "https://ka01.ezadmin.co.kr/template35.htm?template=I100", retry: true },
  // 11/25 [신마에서 찾기] — 사무실 PC(sinma_worker)가 신마 로그아웃·보안 확인으로 멈추면 fail, 다시 찾으면 ok
  // 12/4 세원 "열기 눌렀을 때 랜딩링크 어사이드 아닌데?" — 열기는 크롬으로 열리고, 크롬에서 신마에 들어가면 어사이드 쪽 로그인까지 튕긴다
  //   → 카톡(12/3)처럼 링크를 빼고 이 줄에서 바로 [이어서](멈춘 신마 일감을 다시 대기로 — 소싱 관리 회차의 [이어서]와 같음, PC 코드 그대로)
  sinma: { name: "신마에서 찾기", fix: "어사이드에서 신마에 들어가 로그인·보안 확인을 직접 한 뒤 [이어서] — 크롬으로 열면 어사이드 쪽 로그인이 튕겨요", url: "", retry: true, retryLabel: "이어서" },
  // 12/2 '발주' · 'SO+ 변환까지'(13시 예약 포함) — 사무실 PC(ez_order_job · soplus_job)가 멈추면 fail, 끝나면 ok
  order: { name: "발주 자동", fix: "일 › SO+ 발주 변환의 '발주' · 'SO+ 변환까지' 칸에서 멈춘 이유를 보고 [이어서 하기]", url: "" },
  // 12/7 카페24 세션 만료 120분 — 사무실 PC(c24_keepalive)가 1시간마다 관리자 화면을 열어 둔다. 로그인 화면이면 fail, 다시 되면 ok
  //   [새로고침] = 사무실 PC 가 바로 한 번 다시 열어 봄(읽기만, 비밀번호는 안 다룸 — 로그인은 세원이 어사이드에서)
  c24: { name: "카페24 관리자 로그인", fix: "어사이드에서 카페24 관리자에 세원이 로그인한 뒤 [새로고침]", url: "", retry: true },
  // 12/27 토스페이 파트너스 — 사무실 PC(toss_settle)가 45분마다 정산 달력을 읽는다. 로그인 화면이면 fail, 다시 되면 ok
  toss: { name: "토스페이 파트너스 로그인", fix: "어사이드에서 토스페이 파트너스에 세원이 로그인한 뒤 [새로고침]", url: "", retry: true },
  pc: { name: "사무실 PC 자동화", fix: "사무실 PC 가 켜져 있는지, 분석기(PocloReels)가 돌고 있는지 확인", url: "" },
};
export const PC_STALE_MIN = 15;
// 12/4 세원 "이건 왜 계속 뜨냐.." (방향성 전달) — 일꾼이 예전 코드라 새 기능이 안 도는 걸 바로 알리게.
// from: cs = settings cs_worker.caps · so = settings so_run_worker.caps (둘 다 PocloReels 한 프로세스). PC 코드가 새 cap 을 적으면 줄이 사라진다.
export const NEED_CAPS = [
  { from: "so", cap: "plusSave2", what: "SO+ [사입신청 저장] 단추" },
  { from: "so", cap: "watch", what: "발주 알림에 품절·대체 확인 상품 표시" },
  { from: "cs", cap: "np10", what: "넥스트팩 반품 내역 10분마다 읽기" },
  { from: "cs", cap: "npaySched", what: "네이버페이 발송지연 처리 예약" },
  { from: "cs", cap: "npPhoto", what: "네이버페이 반품 손님 사진 받기" },
  { from: "cs", cap: "delaySend", what: "늦는 주문 안내 문자 [보내기]" },
  { from: "cs", cap: "push", what: "네이버페이 기한 전날 앱 알림" },
  { from: "cs", cap: "c24Keep", what: "카페24 관리자 로그인 유지(1시간마다)" },
  { from: "cs", cap: "tossKeep", what: "토스페이 로그인 유지 · 실제 정산 읽기(45분마다)" },
  { from: "cs", cap: "talkClose", what: "톡톡 이틀 지난 방 상담완료" },
  { from: "cs", cap: "c24RefundLive", what: "반품·교환 자사몰 [환불 처리] 실제 실행" },
  { from: "cs", cap: "ezSplit", what: "CS 분할배송(이지어드민 합포 제외) 단추" },
  { from: "cs", cap: "npReturn", what: "네이버페이 주문 반품 접수(네이버페이센터에서 대신)" },
  { from: "cs", cap: "npDone", what: "네이버페이 반품 완료 처리(대신 누르기)" },
  { from: "cs", cap: "ezSplitBatch", what: "코쿤 기다리는 주문 — 콤비 먼저 한꺼번에 나누기" },
  { from: "cs", cap: "exPart", what: "1+1 두 벌에서 한 색만 교환·수거" },
  { from: "cs", cap: "npExch", what: "네이버페이 주문 교환 접수(네이버페이센터에서 대신)" },
];
/** [이건 끝났어요]를 붙이지 않는 줄 — PC 응답 없음·예전 코드는 PC 가 다시 살아나야 풀린다 */
export const NO_DONE = ["pc", "pcOld"];
/** [이건 끝났어요] — ops_alerts 에 그 종류 '풀림' 한 줄(세원이 끝냈다고 누름). 다시 멈추면 PC 가 새 fail 을 써서 또 뜬다 */
export const doneRow = (a, by = "ERP") => ({ at: new Date().toISOString(), kind: a.kind, name: a.name, msg: `세원이 끝났다고 누름(${by})`, state: "ok", by });

/** 받침 있으면 '이', 없으면 '가' */
export const iga = (word) => {
  const c = String(word || "").trim().slice(-1).charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "이" : "가";
};
const hm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
/** 오늘이면 '10:17', 아니면 '11/19 22:10' */
export function sinceText(iso, now = Date.now()) {
  const d = new Date(iso || "");
  if (Number.isNaN(d.getTime())) return "";
  return d.toDateString() === new Date(now).toDateString() ? hm(d) : `${d.getMonth() + 1}/${d.getDate()} ${hm(d)}`;
}

/**
 * 지금 멈춘 것들 [{kind, name, since, msg, fix, url, line}] — 종류마다 마지막 줄이 fail 이면, 그 연속 실패의 첫 줄 시각부터.
 * sinmaJobs(settings sinma_jobs 의 items, 못 읽었으면 null): 신마는 **멈춘(blocked) 일감이 있을 때만** — [이어서]를 누르면(또는 소싱 관리에서
 *   이어서·닫기) 바로 사라진다. PC 는 사진 한 장(20~30분)을 끝내야 ok 를 쓰므로 그걸 기다리면 이어서 뒤에도 한참 빨간 줄이 남는다. 또 막히면 PC 가 새 fail 을 쓴다.
 */
export function opsDown(ops, worker, now = Date.now(), sinmaJobs = null, soBeat = null) {
  const byKind = {};
  for (const r of ops?.items || []) (byKind[r.kind] ||= []).push(r);
  const out = [];
  for (const [kind, rows] of Object.entries(byKind)) {
    rows.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const last = rows[rows.length - 1];
    if (!last || last.state !== "fail") continue;
    let i = rows.length - 1;
    while (i > 0 && rows[i - 1].state === "fail") i--;
    // 카톡은 세원이 [카톡 다시 켜기]를 누르면 PC 가 채널 상태를 ok 로 다시 적는다 — 그게 멈춤보다 나중이면 풀린 것(예전 PC 코드는 ok 줄을 안 썼다)
    const ch = worker?.channels?.[kind];
    if (kind === "kakao" && ch?.ok && new Date(ch.at || 0).getTime() > new Date(last.at || 0).getTime()) continue;
    if (kind === "sinma" && Array.isArray(sinmaJobs) && !sinmaJobs.some((j) => j?.status === "blocked")) continue;
    const meta = OPS[kind] || { name: last.name || kind, fix: "확인 필요", url: "" };
    const name = meta.name || last.name || kind;
    out.push({ kind, name, since: rows[i].at, msg: last.msg || "", fix: meta.fix, url: meta.url, retry: !!meta.retry, retryLabel: meta.retryLabel || "", line: `${name}${iga(name)} ${sinceText(rows[i].at, now)}부터 멈췄어요` });
  }
  // 12/3 카톡 멈춤(cs_worker.channels.kakao.stop)인데 ops_alerts 에 그 뒤 줄이 없으면(60줄 넘어 밀려남) 여기서 채운다 —
  // CS 관리의 따로 있던 '카톡 다시 켜기' 줄을 없애서, 멈춤은 늘 이 빨간 줄(+ [새로고침])로만 보인다
  const kst = worker?.channels?.kakao;
  const kAt = kst?.stop?.at ? new Date(kst.stop.at).getTime() : 0;
  if (kAt && !kst.ok && !out.some((x) => x.kind === "kakao")) {
    const kRows = byKind.kakao || [];
    const kLast = kRows[kRows.length - 1];
    if (!kLast || new Date(kLast.at || 0).getTime() < kAt - 5000) {
      const m = OPS.kakao;
      out.push({ kind: "kakao", name: m.name, since: kst.stop.at, msg: kst.stop.why ? `멈춤: ${kst.stop.why}` : "", fix: m.fix, url: m.url, retry: true, line: `${m.name}${iga(m.name)} ${sinceText(kst.stop.at, now)}부터 멈췄어요` });
    }
  }
  // 12/4 사무실 PC 일꾼이 예전 코드(새 cap 을 안 적음) — 살아 있을 때만(꺼져 있으면 아래 '응답 없음' 줄)
  const alive = (w) => !!w?.at && now - new Date(w.at).getTime() < PC_STALE_MIN * 60000;
  const src = { cs: worker, so: soBeat };
  const miss = NEED_CAPS.filter((n) => alive(src[n.from]) && !(src[n.from].caps || []).includes(n.cap));
  if (miss.length)
    out.push({
      kind: "pcOld",
      name: "사무실 PC 일꾼(PocloReels)",
      since: "",
      msg: `예전 코드라 안 되는 것: ${miss.map((n) => n.what).join(" · ")}`,
      fix: "사무실 PC 에서 poclo-cafe24 폴더의 9_릴스분석기_끄기 → 8_릴스분석기_켜기 (켜면 이 줄은 저절로 사라져요)",
      url: "",
      line: "PocloReels 다시 켜야 해요 — 사무실 PC 일꾼이 예전 코드예요",
    });
  // 사무실 PC 가 아예 응답 없음(ops_alerts 도 못 씀) — 9~23시만
  const h = new Date(now).getHours();
  const wAt = worker?.at ? new Date(worker.at).getTime() : 0;
  if (wAt && now - wAt > PC_STALE_MIN * 60000 && h >= 9 && h < 23) {
    const m = OPS.pc;
    out.push({ kind: "pc", name: m.name, since: worker.at, msg: "", fix: m.fix, url: "", line: `${m.name}${iga(m.name)} ${sinceText(worker.at, now)}부터 응답이 없어요` });
  }
  return out.sort((a, b) => String(a.since).localeCompare(String(b.since)));
}
