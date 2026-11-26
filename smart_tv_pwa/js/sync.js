// Sincronización teléfono → TV con la cuenta vinculada (GET /api/tv/reproduccion).
//
// El teléfono manda órdenes; cada orden sube el número `comando`. La TV consulta cada
// 2 s y solo actúa cuando el comando cambia, así un control local de la TV (elegir
// otro beat con el control remoto) no se pisa con una orden vieja.
//   destino 'tv'  → la TV reproduce el audio en el segundo indicado y reporta su
//                   posición cada 5 s (POST /reproduccion/reporte).
//   destino 'app' → suena en el teléfono: la TV muestra el beat y el avance
//                   ("espejo") sin reproducir audio, para no sonar doble.

let ultimoComando = null;
let estadoEspejo = null;
let relojEspejo = null;
let sondeoSync = null;
let reporteSync = null;
let fallosSync = 0;

function iniciarSync() {
  detenerSync();
  sondeoSync = setInterval(sincronizar, 2000);
  reporteSync = setInterval(reportar, 5000);
  sincronizar();
}

function detenerSync() {
  clearInterval(sondeoSync);
  clearInterval(reporteSync);
  clearInterval(relojEspejo);
  sondeoSync = reporteSync = relojEspejo = null;
  ultimoComando = null;
}

async function sincronizar() {
  // Sin red no se consulta: el service worker no guarda estas respuestas a propósito.
  if (!navigator.onLine) { setConexion(false); return; }
  let r;
  try {
    r = await Api.reproduccion();
    fallosSync = 0;
    setConexion(true);
  } catch (e) {
    if (e.status === 401 || e.status === 409) { onDesvinculada(); return; }
    fallosSync++;
    if (fallosSync >= 2) setConexion(false);
    return;
  }
  if (!r) return;

  const primera = ultimoComando === null;
  const nuevo = r.comando !== ultimoComando;
  ultimoComando = r.comando;
  if (!nuevo) return;
  // Al abrir la TV no se obedece una orden de hace rato (alguien la dejó sonando ayer).
  if (primera && Date.now() - Date.parse(r.updated_at) > 2 * 60 * 1000) return;

  const beat = beatDeEstado(r);
  if (!beat) return;
  if (r.destino === 'tv') aplicarOrdenTv(beat, r);
  else mostrarEspejo(beat, r);
}

/** El beat de la orden: el de la biblioteca si está, o uno del catálogo (vista previa). */
function beatDeEstado(r) {
  if (!r.beat_id) return null;
  return beats.find((b) => b.id === r.beat_id) || beatDeApi(r);
}

function aplicarOrdenTv(beat, r) {
  detenerEspejo();
  const cambio = !actual || actual.id !== beat.id || modo !== 'tv';
  modo = 'tv';
  setOrigen('📱 Controlado desde el teléfono');
  if (cambio && currentView !== 'player') showView('player');
  const desde = SkLogic.posicionEstimada(r, Date.now());
  if (r.playing) {
    playBeat(beat, { desde, volumen: r.volumen }).then(() => setTimeout(reportar, 300));
  } else {
    setPlayerBeat(beat);
    loadBeatAudio(beat);
    if (audio) {
      audio.volume = Math.min(1, Math.max(0, (r.volumen == null ? 100 : r.volumen) / 100));
      audio.pause();
      try { if (Math.abs(audio.currentTime - desde) > 1.5) audio.currentTime = desde; } catch (_) {}
    }
    updatePlaybackUI();
    setTimeout(reportar, 300);
  }
  if (cambio) toast(`▶ ${beat.name} · desde el teléfono`);
}

function mostrarEspejo(beat, r) {
  if (modo === 'tv' && audio && !audio.paused) audio.pause();
  // Si en la TV suena otra cosa que eligió el usuario aquí, el espejo no la interrumpe.
  if (modo === 'local' && isPlaying) return;
  modo = 'espejo';
  estadoEspejo = r;
  if (audio && !audio.paused) audio.pause();
  setPlayerBeat(beat);
  setOrigen('📱 Sonando en el teléfono');
  updatePlaybackUI();
  pintarEspejo();
  if (!relojEspejo) relojEspejo = setInterval(pintarEspejo, 250);
}

function pintarEspejo() {
  if (modo !== 'espejo' || !estadoEspejo) { detenerEspejo(); return; }
  const pos = posicionEspejo();
  const dur = estadoEspejo.duration_sec || 0;
  setTimeText(fmt(pos) + ' / ' + fmt(dur));
  setProgress(dur > 0 ? (pos / dur) * 100 : 0);
}

const posicionEspejo = () => SkLogic.posicionEstimada(estadoEspejo, Date.now());

function detenerEspejo() {
  clearInterval(relojEspejo);
  relojEspejo = null;
}

/** La TV avisa al teléfono dónde va (solo cuando el teléfono la está usando). */
async function reportar() {
  if (modo !== 'tv' || !audio || modoDemo || !navigator.onLine) return;
  try {
    await Api.reportar(audio.currentTime, !audio.paused);
  } catch (e) {
    if (e.status === 401 || e.status === 409) onDesvinculada();
  }
}
