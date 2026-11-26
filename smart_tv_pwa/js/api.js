// Cliente de la API de SkonditBeats para la TV (/api/tv).
// La TV se identifica con su propio token (cabecera X-Tv-Token), que recibe al pedir el
// emparejamiento. No guarda el JWT del usuario ni ninguna clave compartida.
const CFG = window.SKONDIT_CONFIG || {};
const API_URL = (CFG.API_URL || 'https://skonditbeats-backend.vercel.app/api').replace(/\/$/, '');
const TOKEN_KEY = 'sktv_token';
const CUENTA_KEY = 'sktv_cuenta';

class ApiError extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;   // 0 = sin red / sin respuesta
  }
}

const Api = {
  url: API_URL,
  token: () => localStorage.getItem(TOKEN_KEY),
  guardarToken: (t) => localStorage.setItem(TOKEN_KEY, t),
  cuenta: () => localStorage.getItem(CUENTA_KEY),
  guardarCuenta: (nombre) => localStorage.setItem(CUENTA_KEY, nombre || ''),
  olvidar() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(CUENTA_KEY);
  },

  async pedir(metodo, ruta, cuerpo, opciones) {
    const tiempo = (opciones && opciones.tiempo) || 8000;
    const ctrl = new AbortController();
    const reloj = setTimeout(() => ctrl.abort(), tiempo);
    const token = Api.token();
    const headers = {};
    if (token) headers['X-Tv-Token'] = token;
    if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const res = await fetch(API_URL + ruta, {
        method: metodo,
        headers,
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
        signal: ctrl.signal,
        cache: 'no-store',
      });
      let datos = null;
      if (res.status !== 204) { try { datos = await res.json(); } catch (_) { datos = null; } }
      if (!res.ok) throw new ApiError(res.status, (datos && datos.error) || ('Error ' + res.status));
      return { datos, desdeCache: res.headers.get('X-Desde-Cache') === '1' };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(0, navigator.onLine ? 'El servidor no responde' : 'Sin conexión a internet');
    } finally {
      clearTimeout(reloj);
    }
  },

  emparejar: (nombre) => Api.pedir('POST', '/tv/emparejar', { nombre }).then((r) => r.datos),
  desvincularme: () => Api.pedir('DELETE', '/tv/yo'),
  renovarCodigo: () => Api.pedir('POST', '/tv/codigo').then((r) => r.datos),
  estado: () => Api.pedir('GET', '/tv/estado').then((r) => r.datos),
  reproduccion: () => Api.pedir('GET', '/tv/reproduccion', undefined, { tiempo: 5000 }).then((r) => r.datos.reproduccion),
  reportar: (posicion, sonando) =>
    Api.pedir('POST', '/tv/reproduccion/reporte', { position_sec: Math.max(0, Math.floor(posicion)), playing: !!sonando }, { tiempo: 5000 }),

  /** Biblioteca de la cuenta en el formato de la TV. `desdeCache` = la dio el service worker sin red. */
  async biblioteca() {
    const r = await Api.pedir('GET', '/tv/biblioteca', undefined, { tiempo: 6000 });
    return { beats: (r.datos.beats || []).map(beatDeApi), desdeCache: r.desdeCache };
  },
};

function beatDeApi(b) {
  return {
    id: b.id || b.beat_id,
    name: b.nombre || b.beat_nombre || 'Beat',
    genre: b.genero || '',
    bpm: Number(b.bpm) || 0,
    price: Number(b.precio) || 0,
    cover_url: b.imagen_url || null,
    audio: b.audio_url || null,
  };
}

// Beats de demostración (sin cuenta): audio incluido en la PWA.
const LOCAL_BEATS = [
  { id: 'demo-1', name: 'Night City', genre: 'Trap', bpm: 140, price: 0, audio: 'audio/night_city.wav', cover_url: null },
  { id: 'demo-2', name: 'Drill King', genre: 'Drill', bpm: 150, price: 0, audio: 'audio/drill_king.wav', cover_url: null },
  { id: 'demo-3', name: 'Old School', genre: 'Rap', bpm: 85, price: 0, audio: 'audio/old_school.wav', cover_url: null },
  { id: 'demo-4', name: 'Dark Trap', genre: 'Trap', bpm: 145, price: 0, audio: 'audio/dark_trap.wav', cover_url: null },
];
