// Offline support for the 3D Inspection app.
// - App files (HTML/JS/CSS/model): network first, fall back to the cached copy when offline or slow.
// - three.js from the CDN: versioned URLs that never change, so serve from cache first.
const VERSION = 'v1';
const APP_CACHE = `inspection-app-${VERSION}`;
const CDN_CACHE = `inspection-cdn-${VERSION}`;
const NETWORK_TIMEOUT_MS = 4000;

const APP_SHELL = [
  './',
  './main.js',
  './annotations.js',
  './annotations.css',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './models/model.glb',
];

const THREE_BASE = 'https://cdn.jsdelivr.net/npm/three@0.160.0/';
const CDN_FILES = [
  'build/three.module.js',
  'examples/jsm/controls/OrbitControls.js',
  'examples/jsm/loaders/GLTFLoader.js',
  'examples/jsm/loaders/DRACOLoader.js',
  'examples/jsm/utils/BufferGeometryUtils.js',
].map((f) => THREE_BASE + f);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const app = await caches.open(APP_CACHE);
    const cdn = await caches.open(CDN_CACHE);
    // Cache what we can; a single failure must not block installation.
    await Promise.allSettled([
      ...APP_SHELL.map((url) => app.add(new Request(url, { cache: 'reload' }))),
      ...CDN_FILES.map((url) => cdn.add(new Request(url, { mode: 'cors' }))),
    ]);
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([APP_CACHE, CDN_CACHE]);
    for (const key of await caches.keys()) {
      if (!keep.has(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function networkFirst(request) {
  const cache = await caches.open(APP_CACHE);
  const network = fetch(request).then((res) => {
    if (res.ok && res.type === 'basic') cache.put(request, res.clone());
    return res;
  });
  network.catch(() => {}); // handled below; avoid unhandled-rejection noise
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
  } catch (_) { /* offline */ }
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  return network; // nothing cached: keep waiting for the network
}

async function cacheFirst(request) {
  const cache = await caches.open(CDN_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.href.startsWith(THREE_BASE)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/.netlify/')) return;

  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    event.respondWith(networkFirst(new Request('/', { credentials: 'same-origin' })));
    return;
  }
  event.respondWith(networkFirst(request));
});
