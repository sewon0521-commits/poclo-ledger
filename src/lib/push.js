// ERP 앱 알림(웹 푸시) (2026-12-04 세원 "ERP 앱 알림 · 대상은 네이버페이 발송기한 전날 아침만", 방향성 창 전달)
// [폰 알림 받기] → 이 기기 푸시 주소를 settings push_subs {items:[{id, endpoint, keys:{p256dh, auth}, ua, who, at}]} 에 → 사무실 PC(poclo-cafe24 webpush.py)가 보낸다.
// 서비스 워커의 push 처리는 public/push-sw.js(vite.config workbox.importScripts). 아이폰은 홈 화면에 추가한 ERP 앱에서만 된다(iOS 16.4+).
import { changeKey, loadKey } from "./shoot";

// 공개 키(비밀 아님) — 비밀 키는 사무실 PC .env VAPID_PRIVATE 에만
export const VAPID_PUBLIC = "BOlwBbhL6sS_OLKt2MuUoPhteCgI_bCPFe_cAiJwgUk34zwc_nOEwvzMd60yLo_j3htu0ZrYZ9lehOCOUrNSavQ";
export const PUSH_KEY = "push_subs";

const toBytes = (b64) => {
  const s = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const isIos = () => /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;

/** 이 기기 상태 → {ok: 켤 수 있나, on: 켜져 있나, why} */
export async function pushState() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, on: false, why: isIos() && !standalone() ? "아이폰은 사파리에서 '홈 화면에 추가'한 ERP 앱으로 열어야 알림을 받을 수 있어요" : "이 브라우저는 앱 알림을 못 받아요" };
  }
  if (Notification.permission === "denied") return { ok: false, on: false, why: "알림이 막혀 있어요 — 브라우저(앱) 설정에서 알림을 허용해 주세요" };
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return { ok: true, on: !!sub && Notification.permission === "granted", why: "" };
  } catch {
    return { ok: true, on: false, why: "" };
  }
}

/** [폰 알림 받기] — 허락 받고 구독해서 settings 에 남긴다 */
export async function enablePush(online, who = "") {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("알림을 허용해야 받을 수 있어요");
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(VAPID_PUBLIC) });
  const j = sub.toJSON();
  const row = { id: `p${Date.now().toString(36)}`, endpoint: j.endpoint, keys: j.keys, ua: (navigator.userAgent || "").slice(0, 90), who, at: new Date().toISOString() };
  await changeKey(PUSH_KEY, online, (v) => ({ ...(v || {}), items: [...((v || {}).items || []).filter((x) => x.endpoint !== row.endpoint).slice(-19), row] }), { items: [] });
  return row;
}

/** 끄기 — 구독 해제 + settings 에서 빼기 */
export async function disablePush(online) {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  const ep = sub?.endpoint;
  if (sub) await sub.unsubscribe().catch(() => {});
  if (ep) await changeKey(PUSH_KEY, online, (v) => ({ ...(v || {}), items: ((v || {}).items || []).filter((x) => x.endpoint !== ep) }), { items: [] });
}

/** 등록된 기기 수(화면 표시용) */
export async function pushCount(online) {
  try {
    return ((await loadKey(PUSH_KEY, online, { items: [] })).items || []).length;
  } catch {
    return 0;
  }
}
