// Capacidades del dispositivo que usa la TV:
//  • Media Session: teclas multimedia del control o del teclado, auriculares y el panel
//    multimedia del sistema.
//  • Screen Wake Lock: la pantalla no se apaga mientras suena un beat.
//  • Gamepad: un control de videojuego como control remoto.
//  • Fullscreen y estado de la red.
// Todo se detecta antes de usarse: si el navegador no lo tiene, la TV sigue funcionando.

// ── Media Session (teclas multimedia, auriculares, panel del sistema) ───────────
function actualizarMediaSession(b) {
  if (!('mediaSession' in navigator)) return;
  const artwork = b.cover_url
    ? [{ src: b.cover_url, sizes: '512x512', type: 'image/jpeg' }]
    : [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }];
  navigator.mediaSession.metadata = new MediaMetadata({ title: b.name, artist: 'SkonditBeats', album: `${b.genre} · ${b.bpm} BPM`, artwork });
}

function estadoMediaSession(sonando) {
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = sonando ? 'playing' : 'paused';
}

function posicionMediaSession(a) {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !a.duration || !isFinite(a.duration)) return;
  try { navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: a.playbackRate }); } catch (_) {}
}

if ('mediaSession' in navigator) {
  const acciones = {
    play: () => { if (!isPlaying) togglePlay(); },
    pause: () => { if (isPlaying) togglePlay(); },
    nexttrack: () => nextBeat(),
    previoustrack: () => prevBeat(),
    seekto: (d) => { if (audio && d.seekTime != null && modo !== 'espejo') audio.currentTime = d.seekTime; },
  };
  for (const [accion, fn] of Object.entries(acciones)) {
    try { navigator.mediaSession.setActionHandler(accion, fn); } catch (_) { /* acción no soportada */ }
  }
}

// ── Screen Wake Lock: la TV no se apaga ni pone protector mientras suena ────────
let bloqueoPantalla = null;
let quiereBloqueo = false;

async function mantenerPantalla(sonando) {
  quiereBloqueo = sonando;
  if (!('wakeLock' in navigator)) return;
  try {
    if (sonando && !bloqueoPantalla && document.visibilityState === 'visible') {
      bloqueoPantalla = await navigator.wakeLock.request('screen');
      bloqueoPantalla.addEventListener('release', () => { bloqueoPantalla = null; });
    } else if (!sonando && bloqueoPantalla) {
      await bloqueoPantalla.release();
      bloqueoPantalla = null;
    }
  } catch (_) { /* batería baja o el sistema lo negó: no es crítico */ }
}
// El sistema suelta el bloqueo al ocultar la pestaña; se pide de nuevo al volver.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && quiereBloqueo) mantenerPantalla(true);
});

// ── Control de videojuego (Gamepad API) como control remoto ─────────────────────
const BOTONES = { 12: 'up', 13: 'down', 14: 'left', 15: 'right', 0: 'ok', 1: 'back', 9: 'toggle', 5: 'next', 4: 'prev' };
let gamepadActivo = false;
const ultimoPulso = {};

function leerGamepads() {
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
  if (!pads.length) { gamepadActivo = false; return; }
  const ahora = performance.now();
  for (const pad of pads) {
    const acciones = [];
    for (const [i, act] of Object.entries(BOTONES)) if (pad.buttons[i] && pad.buttons[i].pressed) acciones.push(act);
    // Palanca izquierda como D-pad.
    const [x = 0, y = 0] = pad.axes;
    if (x < -0.6) acciones.push('left'); if (x > 0.6) acciones.push('right');
    if (y < -0.6) acciones.push('up'); if (y > 0.6) acciones.push('down');
    for (const act of acciones) {
      // Repetición: primer pulso inmediato, luego cada 220 ms mientras se mantiene.
      if (!ultimoPulso[act] || ahora - ultimoPulso[act] > 220) { ultimoPulso[act] = ahora; handleAction(act); }
    }
    for (const act of Object.keys(ultimoPulso)) if (!acciones.includes(act)) delete ultimoPulso[act];
  }
  requestAnimationFrame(leerGamepads);
}

window.addEventListener('gamepadconnected', (e) => {
  toast(`🎮 Control conectado: ${e.gamepad.id.split('(')[0].trim()}`, 'ok');
  if (!gamepadActivo) { gamepadActivo = true; requestAnimationFrame(leerGamepads); }
  renderCapacidades();
});
window.addEventListener('gamepaddisconnected', () => renderCapacidades());

// ── Pantalla completa ──────────────────────────────────────────────────────────
function alternarPantallaCompleta() {
  if (!document.fullscreenEnabled) { toast('Este dispositivo no permite pantalla completa', 'error'); return; }
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}
$('btn-pantalla').addEventListener('click', alternarPantallaCompleta);


// ── Panel "Dispositivo": compatibilidad y permisos ──────────────────────────────
async function renderCapacidades() {
  const tbody = document.querySelector('#tabla-capacidades tbody');
  if (!tbody) return;
  const standalone = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone;
  const sw = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
  const persistente = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null;
  const red = navigator.connection;
  const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean).length : null;

  const filas = [
    ['Instalación (PWA)', 'Abrir como app, sin barra del navegador', standalone ? ['ok', 'Instalada'] : ['aviso', 'En el navegador'],
      !standalone && instalador ? ['Instalar', () => instalar()] : null],
    ['Service Worker', 'Biblioteca, portadas y audio sin conexión', sw ? ['ok', 'Activo'] : ['aviso', 'Se activa al recargar']],
    ['Almacenamiento', 'Que el sistema no borre lo guardado', persistente == null ? ['no', 'No disponible'] : persistente ? ['ok', 'Persistente'] : ['aviso', 'Puede borrarse'],
      persistente === false ? ['Pedir', async () => { await navigator.storage.persist(); renderCapacidades(); }] : null],
    ['Pantalla encendida (Wake Lock)', 'Que no se apague mientras suena', 'wakeLock' in navigator ? ['ok', bloqueoPantalla ? 'Activa ahora' : 'Disponible'] : ['no', 'No compatible']],
    ['Controles multimedia', 'Teclas ⏯, auriculares y panel del sistema', 'mediaSession' in navigator ? ['ok', 'Disponible'] : ['no', 'No compatible']],
    ['Control de videojuego', 'Navegar con un gamepad', pads == null ? ['no', 'No compatible'] : pads ? ['ok', `${pads} conectado(s)`] : ['aviso', 'Conecta uno y pulsa un botón']],
    ['Pantalla completa', 'Modo TV sin bordes', document.fullscreenEnabled ? ['ok', 'Disponible'] : ['no', 'No permitida'],
      document.fullscreenEnabled ? ['Activar', alternarPantallaCompleta] : null],
    ['Red', 'Sincronización con el teléfono', navigator.onLine ? ['ok', 'En línea' + (red && red.effectiveType ? ` (${red.effectiveType}${red.saveData ? ', ahorro de datos' : ''})` : '')] : ['no', 'Sin conexión']],
  ];

  tbody.innerHTML = '';
  for (const [nombre, uso, [clase, estado], accion] of filas) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${nombre}</td><td class="nota">${uso}</td><td><span class="estado ${clase}">${estado}</span></td><td></td>`;
    if (accion) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'boton chico';
      b.textContent = accion[0];
      b.addEventListener('click', accion[1]);
      tr.lastElementChild.appendChild(b);
    }
    tbody.appendChild(tr);
  }
  if (typeof pintarAlmacenamiento === 'function') pintarAlmacenamiento();
}
