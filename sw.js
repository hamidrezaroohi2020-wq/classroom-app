// کار کردن برنامه بدون اینترنت (فقط فایل‌های برنامه ذخیره می‌شوند، نه اطلاعات دانش‌آموزان)
const CACHE = "classroom-v1";
const CDN = "https://cdnjs.cloudflare.com/ajax/libs/";
const FILES = [
  "./", "index.html", "style.css", "app.js", "manifest.webmanifest",
  "icon-192.png", "icon-512.png",
  CDN + "pdf.js/3.11.174/pdf.min.js",
  CDN + "pdf.js/3.11.174/pdf.worker.min.js",
  CDN + "xlsx/0.18.5/xlsx.full.min.js",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

// اول اینترنت (تا نسخه‌ی جدید برسد)، اگر نبود از حافظه
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
