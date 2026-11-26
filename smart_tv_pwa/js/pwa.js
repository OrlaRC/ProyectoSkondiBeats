// PWA: service worker y actualizaciones, instalación, estado de la red y audio guardado
// para escuchar sin conexión.

// ── Service worker y actualizaciones ────────────────────────────────────────────
let swEsperando = null;

function avisarActualizacion(sw) {
  swEsperando = sw;
  $('banner-update').classList.remove('hidden');
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
      // Una versión nueva ya descargada espera a que el usuario la acepte: así no se
      // cambia la app a media canción.
      if (reg.waiting && navigator.serviceWorker.controller) avisarActualizacion(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nuevo = reg.installing;
        if (!nuevo) return;
        nuevo.addEventListener('statechange', () => {
          if (nuevo.state === 'installed' && navigator.serviceWorker.controller) avisarActualizacion(nuevo);
        });
      });
      // Una TV puede quedarse abierta días: revisa si hay versión nueva cada hora.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    } catch (e) {
      console.warn('No se pudo registrar el service worker', e);
    }
  });

  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargando || !swEsperando) return;
    recargando = true;
    location.reload();
  });
}

$('btn-actualizar').addEventListener('click', () => {
  if (swEsperando) swEsperando.postMessage({ tipo: 'ACTIVAR' });
  $('banner-update').classList.add('hidden');
});

// ── Instalación ─────────────────────────────────────────────────────────────────
let instalador = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();          // se ofrece con el botón propio, no con la barra del navegador
  instalador = e;
  $('btn-instalar').classList.remove('hidden');
});

async function instalar() {
  if (!instalador) return;
  instalador.prompt();
  const { outcome } = await instalador.userChoice;
  instalador = null;
  $('btn-instalar').classList.add('hidden');
  if (outcome === 'accepted') toast('Instalando SkonditBeats TV…', 'ok');
}
$('btn-instalar').addEventListener('click', instalar);

window.addEventListener('appinstalled', () => {
  $('btn-instalar').classList.add('hidden');
  toast('✔ SkonditBeats TV quedó instalada. Ábrela desde tus apps.', 'ok');
});

// ── Red ─────────────────────────────────────────────────────────────────────────
function alCambiarRed() {
  const enLinea = navigator.onLine;
  $('banner-offline').classList.toggle('hidden', enLinea);
  setConexion(enLinea);
  if (enLinea) {
    // Al volver la red: biblioteca fresca y la TV retoma lo que diga el teléfono.
    if (Api.token() && !modoDemo) { loadLibrary(); if (typeof sincronizar === 'function') sincronizar(); }
    setBgVideo(focusedIndex);
  }
  if (currentView === 'device') renderCapacidades();
}
window.addEventListener('online', alCambiarRed);
window.addEventListener('offline', alCambiarRed);
if (!navigator.onLine) alCambiarRed();

// ── Audio para escuchar sin conexión ────────────────────────────────────────────
// Debe coincidir con CACHE_AUDIO de sw.js: lo que se guarda aquí lo sirve el SW.
const CACHE_AUDIO = 'sktv-audio-v1';
const MB = 1024 * 1024;

async function pintarAlmacenamiento() {
  const el = $('almacenamiento');
  if (!navigator.storage || !navigator.storage.estimate || !('caches' in window)) {
    el.textContent = 'Este navegador no informa del espacio disponible.';
    return;
  }
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  let guardados = 0;
  try { guardados = (await (await caches.open(CACHE_AUDIO)).keys()).length; } catch (_) {}
  el.textContent = `Guardados para escuchar sin conexión: ${guardados} beat(s). ` +
    `Espacio usado: ${(usage / MB).toFixed(1)} MB de ${(quota / MB / 1024).toFixed(1)} GB disponibles para la app.`;
}

$('btn-descargar').addEventListener('click', async () => {
  const conAudio = beats.filter((b) => b.audio);
  const estado = $('descarga-estado');
  if (!conAudio.length) { estado.textContent = 'No hay beats con audio en tu biblioteca.'; return; }
  if (!navigator.onLine) { estado.textContent = 'Necesitas conexión para guardar el audio.'; return; }
  // Pide que el navegador no borre lo guardado cuando le falte espacio.
  if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (_) {} }
  const cache = await caches.open(CACHE_AUDIO);
  let ok = 0, fallos = 0;
  for (const [i, b] of conAudio.entries()) {
    estado.textContent = `Guardando ${i + 1} de ${conAudio.length}: ${b.name}…`;
    const url = new URL(b.audio, location.href).href;
    try {
      if (await cache.match(url)) { ok++; continue; }
      // Antes de descargar se revisa la cuota: un beat pesa de 5 a 10 MB.
      if (navigator.storage && navigator.storage.estimate) {
        const { usage = 0, quota = 0 } = await navigator.storage.estimate();
        if (quota && quota - usage < 30 * MB) { estado.textContent = 'Ya no hay espacio suficiente en este dispositivo.'; break; }
      }
      const res = await fetch(url, { mode: 'cors' });
      if (!res.ok) throw new Error(res.status);
      await cache.put(url, res);
      ok++;
    } catch (_) {
      fallos++;
    }
  }
  estado.textContent = `Listo: ${ok} beat(s) disponibles sin conexión` + (fallos ? ` · ${fallos} no se pudieron guardar.` : '.');
  pintarAlmacenamiento();
  renderCapacidades();
});

$('btn-borrar-descargas').addEventListener('click', async () => {
  await caches.delete(CACHE_AUDIO);
  await caches.delete('sktv-audio-auto-v1');
  $('descarga-estado').textContent = 'Se borró el audio guardado.';
  pintarAlmacenamiento();
});
