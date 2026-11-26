// Service worker de SkonditBeats TV.
//
// Estrategias por tipo de recurso:
//   • App shell (HTML, CSS, JS, íconos)  → precarga al instalar; stale-while-revalidate.
//   • Navegación                         → red primero (3 s) y, sin red, el index guardado.
//   • /api/tv/biblioteca                 → red primero (4 s); sin red, la última copia.
//   • /api/tv/estado, reproduccion…      → solo red: son en tiempo real y no deben
//                                          mostrar órdenes viejas.
//   • Portadas (Supabase Storage)        → caché primero, máximo 80 imágenes.
//   • Audio                              → si está guardado (botón "Guardar…" o ya se
//                                          escuchó completo) se sirve desde la caché,
//                                          con soporte de peticiones Range (206).
//   • Videos de fondo                    → solo red (decorativos, pesan 22 MB).
//
// Al publicar una versión nueva se cambia VERSION: la página avisa y el usuario decide
// cuándo actualizar (mensaje ACTIVAR), para no cortar un beat a la mitad.
const VERSION = 'v3.0.0';
const CACHE_SHELL = `sktv-shell-${VERSION}`;
const CACHE_API = 'sktv-api-v1';
const CACHE_IMG = 'sktv-img-v1';
const CACHE_AUDIO = 'sktv-audio-v1';          // descargas del usuario (pwa.js); nunca se recorta
const CACHE_AUDIO_AUTO = 'sktv-audio-auto-v1'; // lo que se escuchó completo; máximo MAX_AUDIO_AUTO
const MAX_IMG = 80;
const MAX_AUDIO_AUTO = 15;

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tv.css',
  './js/logic.js',
  './js/api.js',
  './js/app.js',
  './js/sync.js',
  './js/pairing.js',
  './js/devices.js',
  './js/pwa.js',
  './icons/icon-96.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './images/bs1.png',
];
const OPCIONALES = ['./js/config.js'];          // puede no existir (usa la API de producción)

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE_SHELL);
    await c.addAll(SHELL);
    await Promise.all(OPCIONALES.map((u) => c.add(u).catch(() => {})));
    // La primera instalación se activa sola; las actualizaciones esperan al usuario.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const vigentes = [CACHE_SHELL, CACHE_API, CACHE_IMG, CACHE_AUDIO, CACHE_AUDIO_AUTO];
    for (const k of await caches.keys()) if (k.startsWith('sktv-') && !vigentes.includes(k)) await caches.delete(k);
    // Borra las cachés de la versión anterior de la TV (skondit-tv-v21).
    for (const k of await caches.keys()) if (k.startsWith('skondit-tv-')) await caches.delete(k);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.tipo === 'ACTIVAR') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                 // POST/PUT/DELETE van directo a la red
  const url = new URL(req.url);

  if (req.mode === 'navigate') { e.respondWith(navegacion(e)); return; }

  if (url.pathname.includes('/api/')) {
    if (url.pathname.endsWith('/tv/biblioteca')) e.respondWith(redPrimero(req, CACHE_API, 4000));
    return;                                          // el resto de la API: solo red
  }

  const esAudio = /\.(mp3|wav|m4a|aac|ogg)$/i.test(url.pathname) || url.pathname.includes('/beats-audio/');
  if (esAudio) { e.respondWith(audioDesdeCache(e)); return; }

  if (/\.(mp4|webm)$/i.test(url.pathname)) return;  // videos de fondo: solo red

  const esImagen = req.destination === 'image' || /\.(png|jpe?g|webp|gif|svg)$/i.test(url.pathname);
  if (url.origin !== self.location.origin) {
    if (esImagen) e.respondWith(cachePrimero(req, CACHE_IMG, MAX_IMG));
    return;
  }
  e.respondWith(staleWhileRevalidate(req));
});

async function navegacion(e) {
  try {
    const precargada = await e.preloadResponse;
    if (precargada) return precargada;
    return await conTiempo(fetch(e.request), 3000);
  } catch (_) {
    const c = await caches.open(CACHE_SHELL);
    return (await c.match('./index.html')) || (await c.match('./')) || Response.error();
  }
}

async function staleWhileRevalidate(req) {
  const c = await caches.open(CACHE_SHELL);
  const guardada = await c.match(req, { ignoreSearch: true });
  const red = fetch(req).then((res) => {
    if (res && res.ok && res.type === 'basic') c.put(req, res.clone());
    return res;
  }).catch(() => null);
  return guardada || (await red) || new Response('Sin conexión', { status: 503 });
}

async function redPrimero(req, nombre, ms) {
  const c = await caches.open(nombre);
  try {
    const res = await conTiempo(fetch(req), ms);
    if (res.ok) await c.put(req.url, res.clone());
    return res;
  } catch (_) {
    const guardada = await c.match(req.url, { ignoreVary: true });
    if (!guardada) {
      return new Response(JSON.stringify({ error: 'Sin conexión y sin copia guardada' }), {
        status: 503, headers: { 'Content-Type': 'application/json' },
      });
    }
    // Se marca para que la página sepa que es la copia guardada.
    const h = new Headers(guardada.headers);
    h.set('X-Desde-Cache', '1');
    return new Response(await guardada.blob(), { status: 200, headers: h });
  }
}

async function cachePrimero(req, nombre, maximo) {
  const c = await caches.open(nombre);
  const guardada = await c.match(req, { ignoreVary: true });
  if (guardada) return guardada;
  try {
    const res = await fetch(req);
    // Las respuestas opacas (sin CORS) también sirven para <img>; se guardan igual.
    if (res.ok || res.type === 'opaque') { await c.put(req, res.clone()); recortar(nombre, maximo); }
    return res;
  } catch (_) {
    return new Response('', { status: 504 });
  }
}

// El <audio> pide trozos (Range). Si el archivo completo está guardado se responde el
// trozo con 206; si no, va a la red y, al terminar, se guarda en segundo plano para la
// próxima vez (máximo MAX_AUDIO_AUTO archivos, se borran los más antiguos).
const descargando = new Set();

async function audioDesdeCache(e) {
  const req = e.request;
  const guardada = (await (await caches.open(CACHE_AUDIO)).match(req.url, { ignoreVary: true })) ||
    (await (await caches.open(CACHE_AUDIO_AUTO)).match(req.url, { ignoreVary: true }));
  if (guardada) return parcial(req, guardada);
  const c = await caches.open(CACHE_AUDIO_AUTO);
  if (!descargando.has(req.url)) {
    descargando.add(req.url);
    e.waitUntil(
      fetch(req.url, { mode: 'cors' })
        .then(async (res) => { if (res.ok) { await c.put(req.url, res); await recortar(CACHE_AUDIO_AUTO, MAX_AUDIO_AUTO); } })
        .catch(() => {})
        .finally(() => descargando.delete(req.url)),
    );
  }
  try {
    return await fetch(req);
  } catch (_) {
    return new Response('', { status: 504, statusText: 'Sin conexión' });
  }
}

async function parcial(req, res) {
  const rango = req.headers.get('range');
  if (!rango) return res;
  const datos = await res.arrayBuffer();
  const total = datos.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(rango);
  let inicio = m && m[1] ? Number(m[1]) : 0;
  let fin = m && m[2] ? Number(m[2]) : total - 1;
  if (m && !m[1] && m[2]) { inicio = Math.max(0, total - Number(m[2])); fin = total - 1; }
  if (inicio >= total) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  fin = Math.min(fin, total - 1);
  return new Response(datos.slice(inicio, fin + 1), {
    status: 206,
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${inicio}-${fin}/${total}`,
      'Content-Length': String(fin - inicio + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

async function recortar(nombre, maximo) {
  const c = await caches.open(nombre);
  const llaves = await c.keys();
  for (let i = 0; i < llaves.length - maximo; i++) await c.delete(llaves[i]);
}

function conTiempo(promesa, ms) {
  return new Promise((resolver, rechazar) => {
    const t = setTimeout(() => rechazar(new Error('tiempo agotado')), ms);
    promesa.then((v) => { clearTimeout(t); resolver(v); }, (err) => { clearTimeout(t); rechazar(err); });
  });
}
