// 世界旅行计划库 · 离线缓存
// 作用：在线打开过一次后，断网也能从桌面图标进首页、点进讲解页、逐站播放已缓存音频。
const VERSION = "v18";
const SHELL_CACHE = "travel-shell-" + VERSION;
const RUNTIME_CACHE = "travel-runtime-" + VERSION;
const AUDIO_CACHE = "travel-audio-v3"; // 换声音/文案时升版，清除旧音频缓存
const KEEP = [SHELL_CACHE, RUNTIME_CACHE, AUDIO_CACHE];

// 相对路径：自动适配 GitHub Pages 子路径 /istanbul-egypt-travel-guide/
const PRECACHE = [
  "./",
  "index.html",
  "japan.html",
  "xinjiang.html",
  "thailand.html",
  "france.html",
  "russia-classic.html",
  "belarus.html",
  "kenya.html",
  "germany.html",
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
      .then((cache) => Promise.allSettled(
        PRECACHE.map((u) => cache.add(new Request(u, { cache: "reload" })))
      ))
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

function offlineNotice(page) {
  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>离线 · 此页尚未缓存</title>
<style>body{margin:0;padding:48px 24px;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.8;color:#2b2620;background:#f7f2e7}
@media(prefers-color-scheme:dark){body{color:#f0e8da;background:#171410}}
h1{font-size:22px}a{color:#835a22}@media(prefers-color-scheme:dark){a{color:#e0b25e}}</style></head>
<body><h1>现在没有网络，这一页还没缓存到本机</h1>
<p>你打开的页面（${page}）不在离线缓存里，所以没法离线显示——这不是手册丢了。</p>
<p>有网时打开一次手册首页，9 本手册和讲解页会自动缓存；讲解音频请在讲解页点「缓存全部讲解」。</p>
<p><a href="index.html">回到手册首页</a> · <a href="gem-audio.html">大埃及博物馆中文语音讲解</a></p>
</body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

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
    return offlineNotice(page);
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

  // 讲解音频与背景音乐数据：缓存优先，听过/缓存过的站断网可播
  if (url.pathname.includes("/assets/gem-audio-data/") || url.pathname.includes("/assets/gem-bgm-data/")) {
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
