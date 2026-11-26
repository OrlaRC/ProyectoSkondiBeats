// SkonditBeats TV: biblioteca, reproductor y navegación con control remoto (D-pad),
// teclado, ratón, pantalla táctil o control de videojuego (devices.js).
const $ = (id) => document.getElementById(id);
const fmt = (s) => SkLogic.mmss(s);

let beats = [];
let focusedIndex = 0;
let currentView = 'library';
let navFocus = null;          // índice del menú lateral con foco (null = foco en el contenido)
let audio = null;
let isPlaying = false;
let actual = null;            // beat que se muestra en el reproductor
let modo = 'local';           // 'local' | 'tv' (ordenado por el teléfono) | 'espejo' (suena en el teléfono)
let modoDemo = false;

const VISTAS = ['library', 'player', 'device'];
const VIDEOS = ['videos/lofi1.mp4', 'videos/lofi2.mp4', 'videos/lofi3.mp4', 'videos/lofi4.mp4', 'videos/lofi5.mp4'];

function toast(texto, tipo) {
  const t = $('toast');
  t.textContent = texto;
  t.className = 'visible ' + (tipo || '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.className = ''; }, 4500);
}

function setTimeText(text) {
  $('player-time').textContent = text;
  $('mini-time').textContent = text.split(' / ')[0];
}

function setProgress(pct) {
  const v = Math.min(100, Math.max(0, pct || 0)) + '%';
  $('progress-fill').style.width = v;
  $('mini-fill').style.width = v;
}

// El video de fondo es decorativo: si no hay red o el equipo ahorra datos, no se carga.
function setBgVideo(i) {
  const v = $('bg-video');
  const ahorro = navigator.connection && navigator.connection.saveData;
  if (!navigator.onLine || ahorro || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    v.classList.add('hidden');
    return;
  }
  const src = VIDEOS[Math.abs(i) % VIDEOS.length];
  if (v.getAttribute('data-src') === src) return;
  v.classList.remove('hidden');
  v.setAttribute('data-src', src);
  v.src = src;
  v.play().catch(() => {});
}

function updateClock() {
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  const date = now.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  $('date').textContent = date.charAt(0).toUpperCase() + date.slice(1);
}
setInterval(updateClock, 15000);
updateClock();

function genreClass(g) {
  const s = (g || '').toLowerCase();
  if (s.includes('trap')) return 'genre-trap';
  if (s.includes('drill')) return 'genre-drill';
  if (s.includes('rap')) return 'genre-rap';
  return 'genre-unknown';
}

function escapar(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── Biblioteca ──────────────────────────────────────────────────────────────────

/** Carga la biblioteca de la cuenta (o la de demostración). */
async function loadLibrary() {
  if (modoDemo) {
    beats = LOCAL_BEATS.slice();
    renderLibrary();
    return;
  }
  try {
    const r = await Api.biblioteca();
    beats = r.beats;
    renderLibrary(r.desdeCache);
    setConexion(!r.desdeCache);
  } catch (e) {
    if (e.status === 401 || e.status === 409) { onDesvinculada(); return; }
    setConexion(false);
    if (!beats.length) $('library-count').textContent = 'No se pudo cargar tu biblioteca: ' + e.message + '. Se reintentará sola.';
    setTimeout(loadLibrary, 10000);
  }
}

function renderLibrary(desdeCache) {
  const car = $('library-carousel');
  car.innerHTML = '';
  beats.forEach((b, i) => {
    const card = document.createElement('div');
    card.className = 'beat-card' + (i === focusedIndex ? ' focused' : '');
    card.innerHTML = `
      <div class="beat-cover ${genreClass(b.genre)}">
        ${b.cover_url
          ? `<img class="cover-img" src="${escapar(b.cover_url)}" alt="" loading="lazy" decoding="async">`
          : `<span class="big-letter">${escapar(b.name.charAt(0).toUpperCase())}</span>`}
        <span class="play-badge">▶</span>
      </div>
      <h2>${escapar(b.name)}</h2>
      <div><span class="genre-chip">${escapar(b.genre)}</span><span class="detail">${b.bpm} BPM</span></div>`;
    card.addEventListener('click', () => { focusedIndex = i; launchPlayer(i); });
    car.appendChild(card);
  });
  if (!beats.length) {
    car.innerHTML = '<div class="vacio"><p>Tu biblioteca está vacía.</p><p class="nota">Compra beats en la app o en la web y aparecerán aquí.</p></div>';
  }
  const n = beats.length;
  $('library-count').textContent = (modoDemo ? 'Modo demostración · ' : '') +
    `${n} ${n === 1 ? 'beat' : 'beats'}` + (desdeCache ? ' · guardados en este dispositivo' : '');
  if (focusedIndex >= n) focusedIndex = 0;
  refreshFocus();
}

/** Columnas reales de la cuadrícula (cambian con el ancho de la pantalla). */
function columnas() {
  const cols = getComputedStyle($('library-carousel')).gridTemplateColumns.split(' ').filter(Boolean).length;
  return Math.max(1, cols || 1);
}

function moveGrid(dx, dy) {
  const n = beats.length;
  if (!n) return;
  const cols = columnas();
  const r = Math.floor(focusedIndex / cols), c = focusedIndex % cols;
  const nc = c + dx, nr = r + dy;
  if (nc < 0 || nc >= cols || nr < 0) return;
  const idx = Math.min(nr * cols + nc, n - 1);
  if (nr * cols >= n) return;
  focusedIndex = idx;
  refreshFocus();
}

function refreshFocus() {
  document.querySelectorAll('.beat-card').forEach((c, i) => c.classList.toggle('focused', i === focusedIndex));
  const card = document.querySelector('.beat-card.focused');
  if (card) card.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  setBgVideo(focusedIndex);
}

const atLeftEdge = () => focusedIndex % columnas() === 0;

// ── Vistas y menú ───────────────────────────────────────────────────────────────

function refreshNavFocus() {
  document.querySelectorAll('.nav-item').forEach((btn, i) => btn.classList.toggle('nav-focus', navFocus === i));
}

function showView(view) {
  if (view === 'player' && !actual) {
    if (!beats.length) return;
    setPlayerBeat(beats[focusedIndex]);
  }
  currentView = view;
  VISTAS.forEach((v) => $(v + '-view').classList.toggle('hidden', v !== view));
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'library') refreshFocus();
  if (view === 'device' && typeof renderCapacidades === 'function') renderCapacidades();
  updateMiniPlayer();
}

function activateNav() {
  const view = VISTAS[navFocus];
  navFocus = null;
  refreshNavFocus();
  showView(view);
}

// ── Reproductor ─────────────────────────────────────────────────────────────────

function setPlayerBeat(b) {
  actual = b;
  $('player-title').textContent = b.name;
  $('player-details').textContent = `${b.genre} · ${b.bpm} BPM`;
  const img = $('album-img');
  const fallback = $('album-fallback');
  fallback.className = b.cover_url ? 'hidden' : '';
  fallback.textContent = b.name.charAt(0).toUpperCase();
  if (b.cover_url) { img.src = b.cover_url; img.classList.remove('hidden'); } else img.classList.add('hidden');
  const i = beats.findIndex((x) => x.id === b.id);
  if (i >= 0) focusedIndex = i;
  setBgVideo(i >= 0 ? i : 0);
  if (typeof actualizarMediaSession === 'function') actualizarMediaSession(b);
}

function setOrigen(texto) {
  const o = $('player-origen');
  o.textContent = texto || '';
  o.classList.toggle('hidden', !texto);
}

function ensureAudio() {
  if (audio) return;
  audio = new Audio();
  audio.preload = 'auto';
  audio.addEventListener('timeupdate', () => {
    if (modo === 'espejo' || !audio.duration) return;
    setProgress(audio.currentTime / audio.duration * 100);
    setTimeText(fmt(audio.currentTime) + ' / ' + fmt(audio.duration));
    if (typeof posicionMediaSession === 'function') posicionMediaSession(audio);
  });
  audio.addEventListener('play', () => { isPlaying = true; updatePlaybackUI(); });
  audio.addEventListener('pause', () => { isPlaying = false; updatePlaybackUI(); });
  audio.addEventListener('ended', () => {
    // Un beat de la cola termina: sigue el siguiente; si lo ordenó el teléfono, se avisa.
    if (modo === 'tv') { isPlaying = false; updatePlaybackUI(); if (typeof reportar === 'function') reportar(); }
    else nextBeat();
  });
  audio.addEventListener('error', () => {
    if (!actual) return;
    toast(navigator.onLine ? `No se pudo reproducir "${actual.name}"` : `"${actual.name}" no está guardado para escuchar sin conexión`, 'error');
    isPlaying = false;
    updatePlaybackUI();
  });
}

/** Carga el audio del beat si cambió. Devuelve true si hubo que cargarlo. */
function loadBeatAudio(b) {
  ensureAudio();
  if (!b.audio) return false;
  const src = new URL(b.audio, location.href).href;
  if (audio.src !== src) { audio.src = src; audio.load(); return true; }
  return false;
}

/** Reproduce [b] en la TV. Si el navegador bloquea el audio sin interacción, lo pide. */
function playBeat(b, opciones) {
  const o = opciones || {};
  if (!b.audio) { toast(`"${b.name}" no tiene audio`, 'error'); return Promise.resolve(false); }
  setPlayerBeat(b);
  const cargado = loadBeatAudio(b);
  if (o.volumen != null) audio.volume = Math.min(1, Math.max(0, o.volumen / 100));
  const aplicarPos = () => {
    if (o.desde != null && Math.abs(audio.currentTime - o.desde) > 1.5) {
      try { audio.currentTime = o.desde; } catch (_) {}
    }
  };
  if (cargado && o.desde) audio.addEventListener('loadedmetadata', aplicarPos, { once: true });
  else if (!cargado && o.desde == null) audio.currentTime = 0;
  else aplicarPos();
  return audio.play().then(() => true).catch((e) => {
    if (e && e.name === 'NotAllowedError') pedirDesbloqueo(b);
    return false;
  });
}

function pedirDesbloqueo(b) {
  $('unlock-beat').textContent = b.name;
  $('unlock-audio').classList.remove('hidden');
  $('btn-unlock').focus();
}

$('btn-unlock').addEventListener('click', () => {
  $('unlock-audio').classList.add('hidden');
  if (audio) audio.play().catch(() => {});
});

function launchPlayer(idx) {
  if (!beats.length) return;
  modo = 'local';
  setOrigen('');
  focusedIndex = idx == null ? focusedIndex : idx;
  showView('player');
  playBeat(beats[focusedIndex]);
}

function togglePlay() {
  if (modo === 'espejo') {
    // Suena en el teléfono: la TV toma el control con el mismo beat y segundo.
    const desde = typeof posicionEspejo === 'function' ? posicionEspejo() : 0;
    modo = 'local';
    setOrigen('');
    if (actual) playBeat(actual, { desde });
    return;
  }
  if (!audio || !audio.src) { if (beats.length) launchPlayer(focusedIndex); return; }
  if (audio.paused) audio.play().catch((e) => { if (e && e.name === 'NotAllowedError' && actual) pedirDesbloqueo(actual); });
  else audio.pause();
  if (modo === 'tv' && typeof reportar === 'function') setTimeout(reportar, 200);
}

function nextBeat(delta) {
  if (!beats.length) return;
  const d = delta || 1;
  const i = actual ? beats.findIndex((x) => x.id === actual.id) : focusedIndex;
  focusedIndex = ((i < 0 ? focusedIndex : i) + d + beats.length) % beats.length;
  modo = 'local';
  setOrigen('');
  playBeat(beats[focusedIndex]);
  updateMiniPlayer();
}
const prevBeat = () => nextBeat(-1);

function updateMiniPlayer() {
  const show = !!(actual && currentView !== 'player' && (isPlaying || modo === 'espejo'));
  $('mini-player').classList.toggle('hidden', !show);
  if (show) $('mini-title').textContent = (modo === 'espejo' ? '📱 ' : '') + actual.name;
}

function updatePlaybackUI() {
  const status = $('playback-status');
  const sonando = modo === 'espejo' ? !!(estadoEspejo && estadoEspejo.playing) : isPlaying;
  $('playback-icon').textContent = sonando ? '⏸' : '▶';
  if (modo === 'espejo') {
    status.textContent = sonando ? 'SONANDO EN EL TELÉFONO' : 'EN PAUSA EN EL TELÉFONO';
    status.className = 'phone';
  } else if (modo === 'tv') {
    status.textContent = sonando ? 'REPRODUCIENDO · CONTROLADO DESDE EL TELÉFONO' : 'EN PAUSA · CONTROLADO DESDE EL TELÉFONO';
    status.className = sonando ? 'playing' : 'paused';
  } else {
    status.textContent = sonando ? 'REPRODUCIENDO' : 'PAUSADO';
    status.className = sonando ? 'playing' : 'paused';
  }
  if (typeof estadoMediaSession === 'function') estadoMediaSession(sonando);
  if (typeof mantenerPantalla === 'function') mantenerPantalla(sonando);
  updateMiniPlayer();
}

// ── Entrada: teclado, control remoto de TV y botones ────────────────────────────

function handleAction(act) {
  if (!$('unlock-audio').classList.contains('hidden')) {
    if (act === 'ok' || act === 'toggle') $('btn-unlock').click();
    return;
  }
  if (act === 'fullscreen') { if (typeof alternarPantallaCompleta === 'function') alternarPantallaCompleta(); return; }
  if (navFocus != null) {
    switch (act) {
      case 'up': navFocus = Math.max(0, navFocus - 1); break;
      case 'down': navFocus = Math.min(VISTAS.length - 1, navFocus + 1); break;
      case 'left': break;
      case 'back': navFocus = null; break;
      case 'right': case 'ok': activateNav(); return;
    }
    refreshNavFocus();
    return;
  }
  if (act === 'back' && currentView !== 'library') { showView('library'); return; }
  if (act === 'left' && (currentView !== 'library' || atLeftEdge())) {
    if (currentView !== 'player') { navFocus = VISTAS.indexOf(currentView); refreshNavFocus(); return; }
  }
  if (currentView === 'library') {
    switch (act) {
      case 'left': moveGrid(-1, 0); break;
      case 'right': moveGrid(1, 0); break;
      case 'up': moveGrid(0, -1); break;
      case 'down': moveGrid(0, 1); break;
      case 'ok': case 'toggle': launchPlayer(focusedIndex); break;
      case 'next': nextBeat(); break;
      case 'prev': prevBeat(); break;
    }
  } else if (currentView === 'player') {
    switch (act) {
      case 'ok': case 'toggle': togglePlay(); break;
      case 'next': case 'right': nextBeat(); break;
      case 'prev': case 'left': prevBeat(); break;
      case 'up': navFocus = 1; refreshNavFocus(); break;
    }
  } else if (act === 'ok') {
    // En los paneles, OK activa el elemento con foco (botones de conexión, permisos…).
    const el = document.activeElement;
    if (el && el.tagName === 'BUTTON') el.click();
  }
}

const TECLAS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Escape: 'back', Backspace: 'back', BrowserBack: 'back', GoBack: 'back',
  Enter: 'ok', OK: 'ok', Select: 'ok',
  ' ': 'toggle', p: 'toggle', P: 'toggle', MediaPlayPause: 'toggle',
  n: 'next', N: 'next', MediaTrackNext: 'next', b: 'prev', B: 'prev', MediaTrackPrevious: 'prev',
  f: 'fullscreen', F: 'fullscreen',
};
// Códigos de los controles remotos de Android TV / webOS / Tizen.
const CODIGOS = { 19: 'up', 20: 'down', 21: 'left', 22: 'right', 23: 'ok', 66: 'ok', 4: 'back', 10009: 'back', 461: 'back', 415: 'toggle', 179: 'toggle' };

window.addEventListener('keydown', (e) => {
  const enCampo = /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '');
  if (enCampo) return;
  const act = TECLAS[e.key] || CODIGOS[e.keyCode];
  if (!act) return;
  // En los paneles, las flechas y OK sobre botones los maneja el navegador (Tab/foco).
  if (currentView === 'device' && navFocus == null && ['up', 'down', 'right'].includes(act)) {
    moverFocoPanel(act === 'up' ? -1 : 1);
    e.preventDefault();
    return;
  }
  e.preventDefault();
  handleAction(act);
}, true);

function moverFocoPanel(d) {
  const botones = Array.from($(currentView + '-view').querySelectorAll('button:not(.hidden):not([disabled])'));
  if (!botones.length) return;
  const i = botones.indexOf(document.activeElement);
  botones[(i + d + botones.length) % botones.length].focus();
}

$('btn-toggle').addEventListener('click', togglePlay);
$('btn-next').addEventListener('click', () => nextBeat());
$('btn-prev').addEventListener('click', prevBeat);
$('mini-player').addEventListener('click', () => showView('player'));
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => { navFocus = null; refreshNavFocus(); showView(btn.dataset.view); });
});
$('progress-bar').addEventListener('click', (e) => {
  if (!audio || !audio.duration || modo === 'espejo') return;
  const r = e.currentTarget.getBoundingClientRect();
  audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration;
});

// Al cambiar el ancho (girar la tablet, redimensionar la ventana) el foco sigue visible.
window.addEventListener('resize', () => { clearTimeout(window._rz); window._rz = setTimeout(refreshFocus, 150); });

// Inicio: la vista pedida en un atajo del manifiesto (?vista=device).
const vistaInicial = new URLSearchParams(location.search).get('vista');

/** Arranca la TV ya vinculada (o en modo demostración). Lo llama pairing.js. */
function iniciarTv(opciones) {
  modoDemo = !!(opciones && opciones.demo);
  const cuenta = Api.cuenta();
  const chip = $('tv-cuenta');
  chip.textContent = modoDemo ? 'Demostración' : (cuenta ? '👤 ' + cuenta : '');
  chip.classList.toggle('hidden', !chip.textContent);
  $('cuenta-texto').textContent = modoDemo
    ? 'Modo demostración: la TV no está vinculada a ninguna cuenta.'
    : `Vinculada con la cuenta de ${cuenta || 'tu usuario'}. Para cambiar de cuenta, desvincúlala aquí o desde la app (Perfil → Smart TV).`;
  $('btn-olvidar').textContent = modoDemo ? 'Vincular con mi cuenta' : 'Desvincular esta TV';
  loadLibrary();
  if (!modoDemo && typeof iniciarSync === 'function') iniciarSync();
  if (vistaInicial && VISTAS.includes(vistaInicial)) showView(vistaInicial);
}

function setConexion(ok) {
  const dot = $('connection-status');
  dot.classList.toggle('connected', !!ok);
  dot.classList.toggle('disconnected', !ok);
  dot.title = ok ? 'Conectada al servidor' : 'Sin conexión con el servidor';
}
