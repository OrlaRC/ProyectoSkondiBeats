// Emparejamiento de la TV con una cuenta.
//  1. Sin token, la TV pide uno (POST /tv/emparejar) y lo guarda.
//  2. Muestra el QR (SKONDIT-TV:123456) y el código; cada 2 s pregunta si ya la vincularon.
//  3. Al vincularla desde la app, guarda el nombre de la cuenta y arranca.
// Si la vinculan de nuevo, la desvinculan o el token deja de servir, vuelve al paso 1.

let esperaVinculo = null;
let relojCodigo = null;
let codigoMostrado = null;

function nombreTv() {
  const ua = navigator.userAgent;
  const plataforma = /Android TV|AFT|BRAVIA|GoogleTV/i.test(ua) ? 'Android TV'
    : /Web0S|webOS/i.test(ua) ? 'LG webOS'
    : /Tizen/i.test(ua) ? 'Samsung Tizen'
    : /Android/i.test(ua) ? 'Android'
    : /iPad|iPhone/i.test(ua) ? 'iOS'
    : /Windows/i.test(ua) ? 'Windows'
    : /Mac/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'navegador';
  return `SkonditBeats TV (${plataforma})`;
}

function mostrarPairing() {
  $('pairing').classList.remove('hidden');
  $('btn-demo').focus();
}

function ocultarPairing() {
  $('pairing').classList.add('hidden');
  clearTimeout(esperaVinculo);
  clearInterval(relojCodigo);
}

function pintarCodigo(codigo, expiraEn) {
  if (codigo !== codigoMostrado) {
    codigoMostrado = codigo;
    $('pairing-qr-svg').innerHTML = SkLogic.qrSvg('SKONDIT-TV:' + codigo, 'Código QR para vincular la TV');
    $('pairing-codigo').textContent = codigo.slice(0, 3) + ' ' + codigo.slice(3);
  }
  clearInterval(relojCodigo);
  const pintar = () => {
    const s = Math.max(0, Math.round((Date.parse(expiraEn) - Date.now()) / 1000));
    $('pairing-expira').textContent = s > 0 ? `El código cambia en ${SkLogic.mmss(s)}` : 'Generando un código nuevo…';
  };
  pintar();
  relojCodigo = setInterval(pintar, 1000);
}

async function revisarVinculo() {
  clearTimeout(esperaVinculo);
  try {
    if (!Api.token()) {
      const r = await Api.emparejar(nombreTv());
      Api.guardarToken(r.token);
    }
    const e = await Api.estado();
    if (e.vinculado) {
      const nueva = !Api.cuenta();
      Api.guardarCuenta(e.usuario);
      ocultarPairing();
      if (nueva) toast(`✔ TV vinculada con la cuenta de ${e.usuario}`, 'ok');
      iniciarTv({ demo: false });
      return;
    }
    let codigo = e.codigo, expira = e.codigo_expira_at;
    if (!codigo || Date.parse(expira) - Date.now() < 3000) {
      const r = await Api.renovarCodigo();
      codigo = r.codigo; expira = r.codigo_expira_at;
    }
    $('pairing-error').textContent = '';
    pintarCodigo(codigo, expira);
    mostrarPairing();
  } catch (err) {
    if (err.status === 0 && Api.token() && Api.cuenta()) {
      // Ya estaba vinculada y el servidor no responde: arranca con lo guardado.
      ocultarPairing();
      iniciarTv({ demo: false });
      return;
    }
    if (err.status === 401) {
      Api.olvidar();             // token revocado o de otra base: se pide uno nuevo
    } else {
      $('pairing-error').textContent = err.status === 0
        ? 'Sin conexión con el servidor. Se reintentará en unos segundos.'
        : 'No se pudo preparar el código: ' + err.message;
      mostrarPairing();
    }
  }
  esperaVinculo = setTimeout(revisarVinculo, 2000);
}

/** La API dijo que la TV ya no está vinculada: se detiene todo y se vuelve a emparejar. */
function onDesvinculada() {
  if (modoDemo) return;
  detenerSync();
  if (audio) audio.pause();
  Api.olvidar();
  beats = [];
  actual = null;
  modo = 'local';
  renderLibrary();
  $('tv-cuenta').classList.add('hidden');
  toast('Esta TV se desvinculó de la cuenta. Escanea el código para vincularla de nuevo.', 'error');
  revisarVinculo();
}

$('btn-demo').addEventListener('click', () => {
  ocultarPairing();
  iniciarTv({ demo: true });
});

$('btn-olvidar').addEventListener('click', async () => {
  // Revoca el token en el servidor (la app deja de listarla) y lo olvida aquí.
  if (!modoDemo && Api.token()) {
    try { await Api.desvincularme(); } catch (_) { /* sin red: igual se olvida aquí */ }
  }
  detenerSync();
  if (audio) audio.pause();
  Api.olvidar();
  modoDemo = false;
  beats = [];
  actual = null;
  renderLibrary();
  showView('library');
  $('tv-cuenta').classList.add('hidden');
  revisarVinculo();
});

// Arranque: con una cuenta ya vinculada y sin red, la TV abre con lo guardado.
(function arrancar() {
  if (Api.token() && Api.cuenta() && !navigator.onLine) {
    iniciarTv({ demo: false });
    return;
  }
  revisarVinculo();
})();
