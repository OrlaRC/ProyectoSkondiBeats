// Pruebas de la lógica pura de la TV.   node --test smart_tv_pwa/test
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

test('QR: codewords de datos y corrección de "HELLO WORLD" (1-M, ejemplo del estándar)', () => {
  const datos = L.qrDatos('HELLO WORLD');
  assert.deepEqual(datos, [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]);
  assert.deepEqual(L.qrCorreccion(datos), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('QR: bits de formato del nivel M (tabla del estándar)', () => {
  assert.equal(L.bitsFormato(0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(L.bitsFormato(5).toString(2).padStart(15, '0'), '100000011001110');
  assert.equal(L.bitsFormato(7).toString(2).padStart(15, '0'), '100101010100000');
});

test('QR: matriz 21×21 con buscadores, temporización y módulo oscuro', () => {
  const m = L.qrMatriz('SKONDIT-TV:123456');
  assert.equal(m.length, 21);
  for (const [x, y] of [[0, 0], [14, 0], [0, 14]]) {
    assert.equal(m[y][x], true); assert.equal(m[y + 1][x + 1], false); assert.equal(m[y + 3][x + 3], true);
  }
  for (let i = 8; i <= 12; i++) assert.equal(m[6][i], i % 2 === 0, 'temporización');
  assert.equal(m[13][8], true, 'módulo oscuro');
  assert.match(L.qrSvg('SKONDIT-TV:000001'), /^<svg[^>]+viewBox="0 0 29 29"/);
  assert.throws(() => L.qrDatos('x'.repeat(21)));
  assert.throws(() => L.qrDatos('código'));
});

test('posición estimada de lo que suena en el teléfono', () => {
  const t0 = Date.parse('2026-11-25T12:00:00Z');
  const e = { position_sec: 10, duration_sec: 30, playing: true, updated_at: '2026-11-25T12:00:00Z' };
  assert.equal(L.posicionEstimada(e, t0 + 5000), 15);
  assert.equal(L.posicionEstimada(e, t0 + 60000), 30, 'no pasa de la duración');
  assert.equal(L.posicionEstimada({ ...e, playing: false }, t0 + 5000), 10);
  assert.equal(L.mmss(125), '2:05');
});
