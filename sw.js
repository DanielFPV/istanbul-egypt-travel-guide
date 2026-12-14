// 世界旅行计划库 · 离线缓存
// 作用：在线打开过一次后，断网也能从桌面图标进首页、点进讲解页、逐站播放已缓存音频。
const VERSION = "v10";
const SHELL_CACHE = "travel-shell-" + VERSION;
const RUNTIME_CACHE = "travel-runtime-" + VERSION;
const AUDIO_CACHE = "travel-audio-v1"; // 固定名：页面更新时不丢已缓存音频
const KEEP = [SHELL_CACHE, RUNTIME_CACHE, AUDIO_CACHE];

// 相对路径：自动适配 GitHub Pages 子路径 /istanbul-egypt-travel-guide/
const PRECACHE = [
  "./",
  "index.html",
  "gem-audio.html",
  "manifest.webmanifest",
  "assets/icon.svg",
  "assets/gem-route-map.svg",
  "assets/gem-audio/transcript-short.md",
  "assets/gem-audio/transcript-1h.md",
  "assets/gem-audio/transcript-2h.md"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names.filter((n) => n.startsWith("travel-") && !KEEP.includes(n))
             .map((n) => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreSearch: false });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && (res.ok || res.type === "opaque")) {
    cache.put(request, res.clone()).catch(() => {});
  }
  return res;
}

async function navigationHandler(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    // 断网：先找这个页面本身的缓存（忽略 ?v= 等参数），再退回首页
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    const url = new URL(request.url);
    const page = url.pathname.split("/").pop() || "index.html";
    const byPage = await cache.match(page, { ignoreSearch: true });
    if (byPage) return byPage;
    const home = await cache.match("index.html", { ignoreSearch: true });
    if (home) return home;
    throw e;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  return hit || network.then((res) => {
    if (res) return res;
    throw new Error("offline and not cached: " + request.url);
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // 页面导航：在线拿最新，断网用缓存（首页→讲解页离线可达的关键）
  if (request.mode === "navigate") {
    event.respondWith(navigationHandler(request));
    return;
  }

  // 讲解音频数据：缓存优先，听过/缓存过的站断网可播
  if (url.pathname.includes("/assets/gem-audio-data/")) {
    event.respondWith(cacheFirst(request, AUDIO_CACHE));
    return;
  }

  // 站点图片（含 Wikimedia 跨域图）：缓存优先
  if (request.destination === "image") {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }

  // 本站其他资源：先给缓存、后台更新
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
  }
});
