// Verificación automática de la PWA SkonditBeats TV con Chrome (protocolo DevTools).
//
//   node --experimental-websocket tool/pwa/verificar.mjs [salida]
//
// Requiere: la PWA servida en http://localhost:5500 (python -m http.server 5500 en
// smart_tv_pwa) y la API local en http://localhost:3000 con la cuenta orlando@local.test.
// Revisa: manifiesto, instalabilidad, service worker, emparejamiento con una cuenta,
// órdenes del teléfono (TV y espejo), funcionamiento sin conexión y diseño adaptable
// (sin desbordes) en TV, PC, tablet y celular. Guarda capturas y un informe JSON.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const SALIDA = resolve(process.argv[2] ?? 'evidencias_pwa');
const PWA = process.env.PWA ?? 'http://localhost:5500/';
const API = 'http://localhost:3000/api';
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PUERTO = 9400 + Math.floor(Math.random() * 500);   // uno por corrida: un Chrome anterior no interfiere
mkdirSync(SALIDA, { recursive: true });

const informe = { fecha: new Date().toISOString(), pruebas: [] };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
function registrar(id, nombre, ok, detalle) {
  informe.pruebas.push({ id, nombre, resultado: ok ? 'PASA' : 'FALLA', detalle });
  console.log(`${ok ? '✔' : '✖'} ${id} ${nombre}${detalle ? ' — ' + JSON.stringify(detalle) : ''}`);
}

// ── Chrome ──────────────────────────────────────────────────────────────────────
const perfil = join(tmpdir(), 'sktv-verificar-' + Date.now());
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`,
  '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
  '--hide-scrollbars', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });

let version;
for (let i = 0; i < 50 && !version; i++) {
  try { version = await (await fetch(`http://127.0.0.1:${PUERTO}/json/version`)).json(); } catch { await esperar(200); }
}
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let siguiente = 0;
const pendientes = new Map();
const oyentes = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pendientes.has(m.id)) {
    const { resolver, rechazar } = pendientes.get(m.id);
    pendientes.delete(m.id);
    m.error ? rechazar(new Error(m.error.message)) : resolver(m.result);
  } else if (m.method) oyentes.forEach((f) => f(m));
});
const cdp = (method, params = {}, sessionId) => new Promise((resolver, rechazar) => {
  const id = ++siguiente;
  pendientes.set(id, { resolver, rechazar });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});

const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
const { sessionId: s } = await cdp('Target.attachToTarget', { targetId, flatten: true });
await cdp('Page.enable', {}, s);
await cdp('Runtime.enable', {}, s);
await cdp('Network.enable', {}, s);
const errores = [];
oyentes.push((m) => {
  if (m.sessionId === s && m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});

const evaluar = async (expr, ms = 8000) => {
  // Con tiempo límite: una promesa que nunca se resuelve (p. ej. serviceWorker.ready
  // si el SW falla al instalarse) no debe colgar la verificación.
  const r = await cdp('Runtime.evaluate', {
    expression: `Promise.race([(async () => (${expr}))(), new Promise((_, no) => setTimeout(() => no(new Error('tiempo agotado: ' + ${JSON.stringify(expr.slice(0, 60))})), ${ms}))])`,
    awaitPromise: true, returnByValue: true,
  }, s);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const tam = (width, height, movil = false) =>
  cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: movil, screenWidth: width, screenHeight: height }, s);
async function ir(url) {
  await cdp('Page.navigate', { url }, s);
  for (let i = 0; i < 60; i++) { if ((await evaluar('document.readyState')) === 'complete') break; await esperar(200); }
  await esperar(1500);
}
async function captura(nombre) {
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' }, s);
  writeFileSync(join(SALIDA, nombre), Buffer.from(data, 'base64'));
}
async function esperarQue(expr, ms = 10000) {
  for (let t = 0; t < ms; t += 250) { try { if (await evaluar(expr, 3000)) return true; } catch {} await esperar(250); }
  return false;
}

// ── Cuenta del "teléfono" (lo que hace la app móvil) ────────────────────────────
async function sesionCliente() {
  const login = await (await fetch(`${API}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'orlando@local.test', password: 'Prueba-12345!' }),
  })).json();
  if (login.token) return login.token;
  const otp = await (await fetch(`${API}/auth/verify-otp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'orlando@local.test', code: login.otpDev }),
  })).json();
  return otp.token;
}
const telefono = (jwt, metodo, ruta, cuerpo) => fetch(`${API}${ruta}`, {
  method: metodo, headers: { Authorization: `Bearer ${jwt}`, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
  body: cuerpo ? JSON.stringify(cuerpo) : undefined,
});

try {
  // ── C2/C4: manifiesto e instalabilidad ────────────────────────────────────────
  await tam(1920, 1080);
  await ir(PWA);
  const manifiesto = await cdp('Page.getAppManifest', {}, s);
  registrar('PWA-01', 'El manifiesto se lee sin errores', manifiesto.errors.length === 0, { url: manifiesto.url, errores: manifiesto.errors });

  const sw = await esperarQue('navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller)', 15000);
  registrar('PWA-02', 'El service worker se registra y controla la página', sw);

  let instalable = [];
  try { instalable = (await cdp('Page.getInstallabilityErrors', {}, s)).installabilityErrors; } catch (e) { instalable = [{ errorId: e.message }]; }
  registrar('PWA-03', 'Chrome la considera instalable (sin errores de instalabilidad)', instalable.length === 0, instalable.map((e) => e.errorId));

  const cachesShell = await evaluar("caches.keys().then(k => k.filter(n => n.startsWith('sktv-shell')))");
  const enShell = await evaluar("caches.open('sktv-shell-v3.0.0').then(c => c.keys()).then(k => k.length)");
  registrar('PWA-04', 'El app shell queda precargado en la caché', enShell >= 15, { caches: cachesShell, archivos: enShell });

  // ── Emparejamiento ────────────────────────────────────────────────────────────
  const codigoVisible = await esperarQue("/^\\d{3} \\d{3}$/.test(document.getElementById('pairing-codigo').textContent)");
  const codigo = (await evaluar("document.getElementById('pairing-codigo').textContent")).replace(' ', '');
  const qr = await evaluar("!!document.querySelector('#pairing-qr-svg svg path')");
  registrar('TV-01', 'La TV sin vincular muestra QR y código de 6 dígitos', codigoVisible && qr, { codigo });
  await captura('01_emparejar_tv.png');

  const jwt = await sesionCliente();
  const vinc = await telefono(jwt, 'POST', '/tv/vincular', { codigo });
  const vinculada = vinc.ok && await esperarQue("document.getElementById('pairing').classList.contains('hidden') && document.querySelectorAll('.beat-card').length > 0", 12000);
  const nBeats = await evaluar("document.querySelectorAll('.beat-card').length");
  registrar('TV-02', 'Al vincular desde el teléfono, la TV muestra la biblioteca de la cuenta', vinculada, { status: vinc.status, beats: nBeats });
  await esperar(2500);   // portadas
  await captura('02_biblioteca_tv.png');
  await captura('tv-1920x1080.png');

  // ── Órdenes del teléfono ──────────────────────────────────────────────────────
  const beats = await evaluar('beats.map(b => ({ id: b.id, name: b.name }))');
  const conAudio = await evaluar('beats.filter(b => b.audio).map(b => ({ id: b.id, name: b.name }))');
  const b0 = conAudio[0];
  await telefono(jwt, 'PUT', '/tv/control', { beat_id: b0.id, position_sec: 20, duration_sec: 180, playing: true, destino: 'tv', volumen: 80 });
  const sigue = await esperarQue(`modo === 'tv' && actual && actual.id === '${b0.id}' && currentView === 'player'`, 8000);
  const sono = await esperarQue('audio && !audio.paused && audio.currentTime >= 19', 15000);
  registrar('TV-03', '"Reproducir en la TV": la TV toma el beat en el segundo indicado', sigue && sono,
    { beat: b0.name, segundo: await evaluar('audio ? Math.round(audio.currentTime) : null'), volumen: await evaluar('audio ? audio.volume : null') });
  await captura('03_controlada_desde_telefono.png');

  await esperar(5500);  // la TV reporta cada 5 s
  const control = await (await telefono(jwt, 'GET', '/tv/control')).json();
  registrar('TV-04', 'La TV reporta su posición real al teléfono', control.reproduccion.tv_position_sec >= 20,
    { tv_position_sec: control.reproduccion.tv_position_sec, tv_playing: control.reproduccion.tv_playing });

  await telefono(jwt, 'PUT', '/tv/control', { beat_id: b0.id, position_sec: 25, duration_sec: 180, playing: false, destino: 'tv' });
  registrar('TV-05', 'Pausa desde el teléfono', await esperarQue('audio.paused', 6000));

  const b1 = conAudio[1] ?? b0;
  await telefono(jwt, 'PUT', '/tv/control', { beat_id: b1.id, position_sec: 42, duration_sec: 200, playing: true, destino: 'app' });
  const espejo = await esperarQue(`modo === 'espejo' && actual.id === '${b1.id}'`, 8000);
  const silencio = await evaluar('audio.paused');
  registrar('TV-06', 'Espejo: suena en el teléfono y la TV lo muestra sin reproducir audio', espejo && silencio,
    { texto: await evaluar("document.getElementById('playback-status').textContent") });
  await captura('04_espejo_telefono.png');

  // ── C4: diseño adaptable ──────────────────────────────────────────────────────
  for (const [nombre, w, h, movil] of [['tv', 1920, 1080, false], ['pc', 1366, 768, false], ['tablet', 1024, 768, true], ['movil', 390, 844, true], ['movil-horizontal', 844, 390, true]]) {
    await tam(w, h, movil);
    await evaluar("showView('library')");
    await esperar(700);
    const desborde = await evaluar('document.documentElement.scrollWidth - window.innerWidth');
    const cols = await evaluar('columnas()');
    const menuAbajo = await evaluar("getComputedStyle(document.getElementById('sidebar')).position === 'fixed'");
    registrar(`RESP-${nombre}`, `Sin desborde horizontal en ${w}×${h}`, desborde <= 0, { columnas: cols, menu_inferior: menuAbajo });
    await captura(`05_responsivo_${nombre}_${w}x${h}.png`);
    if (nombre === 'movil') {
      await captura('movil-390x844.png');
      await evaluar("showView('player')");
      await esperar(500);
      await captura('06_reproductor_movil.png');
    }
  }
  await tam(1920, 1080);
  await evaluar("showView('device')");
  await esperar(1500);
  await captura('07_panel_dispositivo.png');

  // ── C3: sin conexión ──────────────────────────────────────────────────────────
  // Se guarda la biblioteca para escuchar sin red (botón del panel) y se corta la red.
  await evaluar("document.getElementById('btn-descargar').click()");
  await esperarQue("/Listo/.test(document.getElementById('descarga-estado').textContent)", 60000);
  const guardados = await evaluar("caches.open('sktv-audio-v1').then(c => c.keys()).then(k => k.length)");
  registrar('OFF-01', 'El audio de la biblioteca se guarda para escuchar sin conexión', guardados > 0,
    { guardados, estado: await evaluar("document.getElementById('descarga-estado').textContent") });

  const offline = { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
  await cdp('Network.emulateNetworkConditions', offline, s);
  const objetivos = (await cdp('Target.getTargets')).targetInfos.filter((t) => t.type === 'service_worker');
  for (const t of objetivos) {
    const { sessionId: sws } = await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    await cdp('Network.enable', {}, sws);
    await cdp('Network.emulateNetworkConditions', offline, sws);
  }
  await ir(PWA);
  const sinRed = await esperarQue("document.querySelectorAll('.beat-card').length > 0", 15000);
  registrar('OFF-02', 'Sin red, la app abre desde la caché con la biblioteca guardada', sinRed, {
    beats: await evaluar("document.querySelectorAll('.beat-card').length"),
    banner: await evaluar("!document.getElementById('banner-offline').classList.contains('hidden')"),
    pie: await evaluar("document.getElementById('library-count').textContent"),
  });
  await evaluar('launchPlayer(beats.findIndex(b => b.audio))');
  const sinRedSuena = await esperarQue('audio && !audio.paused && audio.currentTime > 0.5', 15000);
  registrar('OFF-03', 'Sin red, un beat guardado se reproduce (respuesta 206 desde la caché)', sinRedSuena,
    { segundo: await evaluar('audio ? audio.currentTime.toFixed(1) : null') });
  await captura('08_sin_conexion.png');

  registrar('JS-01', 'Sin errores de JavaScript durante la prueba', errores.length === 0, errores.slice(0, 5));
} catch (e) {
  registrar('ERROR', 'La verificación se interrumpió', false, String(e && e.stack || e));
} finally {
  const pasan = informe.pruebas.filter((p) => p.resultado === 'PASA').length;
  informe.resumen = `${pasan}/${informe.pruebas.length} pasan`;
  writeFileSync(join(SALIDA, 'verificacion_pwa.json'), JSON.stringify(informe, null, 2));
  console.log(informe.resumen);
  ws.close();
  try { await cdp('Browser.close'); } catch {}
  chrome.kill();
  await esperar(500);
  try { rmSync(perfil, { recursive: true, force: true }); } catch {}
}
