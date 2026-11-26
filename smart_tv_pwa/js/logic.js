// Lógica pura de SkonditBeats TV (sin DOM): código QR para vincular la TV y posición
// estimada de lo que suena en el teléfono. Se carga en el navegador como script
// normal (window.SkLogic) y en Node para las pruebas (require).
(function (root) {
  'use strict';

  // ═══════════════════════ Código QR (versión 1, nivel M) ═══════════════════════
  // La TV dibuja su propio QR, sin servicios externos ni librerías: el contenido es
  // corto ("SKONDIT-TV:123456", 17 caracteres) y cabe en un QR versión 1 (21×21) en
  // modo alfanumérico con corrección de errores M (hasta 20 caracteres, ~15 % de daño).
  const ALFANUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  const TAM = 21;
  const DATOS = 16;   // codewords de datos (1-M)
  const EC = 10;      // codewords de corrección (1-M)

  // Aritmética en GF(256) con el polinomio 0x11D (el de QR).
  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }

  function rsDivisor(grado) {
    const r = new Array(grado).fill(0);
    r[grado - 1] = 1;
    let raiz = 1;
    for (let i = 0; i < grado; i++) {
      for (let j = 0; j < r.length; j++) {
        r[j] = gfMul(r[j], raiz);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raiz = gfMul(raiz, 0x02);
    }
    return r;
  }

  function rsResto(datos, divisor) {
    const r = new Array(divisor.length).fill(0);
    for (const b of datos) {
      const factor = b ^ r.shift();
      r.push(0);
      divisor.forEach((coef, i) => { r[i] ^= gfMul(coef, factor); });
    }
    return r;
  }

  /** Codewords de datos (16) para un texto alfanumérico de hasta 20 caracteres. */
  function qrDatos(texto) {
    const t = String(texto).toUpperCase();
    if (t.length > 20) throw new Error('Texto demasiado largo para un QR versión 1-M');
    const bits = [];
    const poner = (valor, n) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
    poner(0b0010, 4);            // modo alfanumérico
    poner(t.length, 9);          // longitud (9 bits en versiones 1-9)
    for (let i = 0; i < t.length; i += 2) {
      const a = ALFANUM.indexOf(t[i]);
      if (a < 0) throw new Error('Carácter no alfanumérico: ' + t[i]);
      if (i + 1 < t.length) {
        const b = ALFANUM.indexOf(t[i + 1]);
        if (b < 0) throw new Error('Carácter no alfanumérico: ' + t[i + 1]);
        poner(a * 45 + b, 11);
      } else {
        poner(a, 6);
      }
    }
    const capacidad = DATOS * 8;
    poner(0, Math.min(4, capacidad - bits.length));      // terminador
    while (bits.length % 8) bits.push(0);
    const bytes = [];
    for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let relleno = 0xec; bytes.length < DATOS; relleno ^= 0xec ^ 0x11) bytes.push(relleno);
    return bytes;
  }

  function qrCorreccion(datos) { return rsResto(datos, rsDivisor(EC)); }

  const MASCARAS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];

  function bitsFormato(mascara) {
    const datos = (0b00 << 3) | mascara;    // nivel M = 00
    let resto = datos;
    for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
    return ((datos << 10) | resto) ^ 0x5412;
  }

  function matrizBase() {
    const m = Array.from({ length: TAM }, () => new Array(TAM).fill(false));
    const fija = Array.from({ length: TAM }, () => new Array(TAM).fill(false));
    const set = (x, y, v) => { m[y][x] = v; fija[y][x] = true; };
    // Patrones de temporización.
    for (let i = 0; i < TAM; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    // Buscadores (con su separador blanco) en tres esquinas.
    for (const [cx, cy] of [[3, 3], [TAM - 4, 3], [3, TAM - 4]]) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x < 0 || y < 0 || x >= TAM || y >= TAM) continue;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          set(x, y, d !== 2 && d !== 4);
        }
      }
    }
    // Zonas de formato reservadas (se escriben al final) y módulo oscuro.
    for (let i = 0; i < 9; i++) { fija[8][i] = true; fija[i][8] = true; }
    for (let i = 0; i < 8; i++) { fija[8][TAM - 1 - i] = true; fija[TAM - 1 - i][8] = true; }
    set(8, TAM - 8, true);
    return { m, fija };
  }

  function escribirFormato(m, mascara) {
    const bits = bitsFormato(mascara);
    const bit = (i) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
    m[7][8] = bit(6);
    m[8][8] = bit(7);
    m[8][7] = bit(8);
    for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) m[8][TAM - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) m[TAM - 15 + i][8] = bit(i);
    m[TAM - 8][8] = true;
  }

  function penalizacion(m) {
    let p = 0;
    // Regla 1: rachas de 5 o más módulos iguales (filas y columnas).
    for (let eje = 0; eje < 2; eje++) {
      for (let a = 0; a < TAM; a++) {
        let racha = 1;
        for (let b = 1; b < TAM; b++) {
          const v = eje ? m[b][a] : m[a][b];
          const ant = eje ? m[b - 1][a] : m[a][b - 1];
          if (v === ant) { racha++; if (racha === 5) p += 3; else if (racha > 5) p++; } else racha = 1;
        }
      }
    }
    // Regla 2: bloques de 2×2 del mismo color.
    for (let y = 0; y < TAM - 1; y++) {
      for (let x = 0; x < TAM - 1; x++) {
        const c = m[y][x];
        if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
      }
    }
    // Regla 4: equilibrio entre módulos oscuros y claros.
    let oscuros = 0;
    for (const fila of m) for (const v of fila) if (v) oscuros++;
    p += Math.floor(Math.abs(oscuros * 20 - TAM * TAM * 10) / (TAM * TAM)) * 10;
    return p;
  }

  /** Matriz 21×21 (true = módulo oscuro) del QR para [texto]. */
  function qrMatriz(texto) {
    const datos = qrDatos(texto);
    const todos = datos.concat(qrCorreccion(datos));
    let mejor = null;
    for (let mascara = 0; mascara < 8; mascara++) {
      const { m, fija } = matrizBase();
      let i = 0;
      for (let derecha = TAM - 1; derecha >= 1; derecha -= 2) {
        if (derecha === 6) derecha = 5;
        for (let vert = 0; vert < TAM; vert++) {
          for (let j = 0; j < 2; j++) {
            const x = derecha - j;
            const subiendo = ((derecha + 1) & 2) === 0;
            const y = subiendo ? TAM - 1 - vert : vert;
            if (fija[y][x]) continue;
            let v = false;
            if (i < todos.length * 8) { v = ((todos[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
            m[y][x] = v !== MASCARAS[mascara](x, y);
          }
        }
      }
      escribirFormato(m, mascara);
      const p = penalizacion(m);
      if (!mejor || p < mejor.p) mejor = { m, p, mascara };
    }
    return mejor.m;
  }

  /** SVG del QR con su zona de silencio (4 módulos), listo para insertar. */
  function qrSvg(texto, titulo) {
    const m = qrMatriz(texto);
    const borde = 4, lado = TAM + borde * 2;
    let d = '';
    m.forEach((fila, y) => fila.forEach((v, x) => { if (v) d += `M${x + borde},${y + borde}h1v1h-1z`; }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges" role="img" aria-label="${titulo || 'Código QR'}">` +
      `<rect width="${lado}" height="${lado}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  // ═══════════════════════ Reproducción sincronizada ═════════════════════════════

  /**
   * Posición estimada de lo que suena en el teléfono: la última publicada más lo que
   * ha pasado desde entonces (si estaba sonando), sin pasar de la duración.
   */
  function posicionEstimada(estado, ahoraMs) {
    if (!estado) return 0;
    const base = estado.position_sec || 0;
    if (!estado.playing || !estado.updated_at) return base;
    const pasado = Math.max(0, (ahoraMs - Date.parse(estado.updated_at)) / 1000);
    const p = base + pasado;
    return estado.duration_sec > 0 ? Math.min(p, estado.duration_sec) : p;
  }

  function mmss(seg) {
    const s = Math.max(0, Math.floor(seg || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  const api = {
    qrDatos, qrCorreccion, qrMatriz, qrSvg, bitsFormato,
    posicionEstimada, mmss,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SkLogic = api;
})(typeof self !== 'undefined' ? self : this);
