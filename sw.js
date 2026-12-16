"use strict";
/* スマホフルスキャン整理 PWA Service Worker
   更新時は CACHE_VERSION を上げてください。古いキャッシュは自動で消えます。
   共有（Web Share Target）の受け取りもここで行います。 */
const CACHE_VERSION = "okataduke-v8";
const SHARED_CACHE = "okataduke-shared-v1"; // 共有ファイルの一時置き場（消さない）
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_VERSION && k !== SHARED_CACHE)
            .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

/* 共有で渡されたファイルを受け取り、一時キャッシュに保存して画面へ戻す。
   画面側（index.html の takeSharedFiles）が取り出して点検に合流させます。
   ファイルは端末の外には送られません（この端末内のキャッシュのみ）。 */
async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const files = formData.getAll("files").filter(f => f && typeof f === "object" && "size" in f);
    const cache = await caches.open(SHARED_CACHE);
    const stamp = Date.now();
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const headers = new Headers();
      headers.set("Content-Type", file.type || "application/octet-stream");
      headers.set("x-file-name", encodeURIComponent(file.name || ("shared-" + i)));
      headers.set("x-file-last-modified", String(file.lastModified || stamp));
      await cache.put(
        new URL("./shared/" + stamp + "-" + i, self.location.href).href,
        new Response(file, { headers })
      );
    }
  } catch (e) {
    /* 受け取りに失敗しても画面には戻す（画面側で案内を表示） */
  }
  return Response.redirect(new URL("./index.html?shared=1", self.location.href).href, 303);
}

self.addEventListener("fetch", event => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 外部リクエストには関与しない

  // Web Share Target: 共有POSTの受け取り
  if (req.method === "POST" && url.pathname.endsWith("/share-target")) {
    event.respondWith(handleShareTarget(req));
    return;
  }
  if (req.method !== "GET") return;

  if (req.mode === "navigate") {
    // ページ本体: ネットワーク優先、ダメならキャッシュ（オフライン起動）
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then(cache => cache.put("./index.html", copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  // その他（アイコン等）: キャッシュ優先、無ければネットワーク
  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE_VERSION).then(cache => cache.put(req, copy)).catch(() => {});
      return res;
    }))
  );
});
