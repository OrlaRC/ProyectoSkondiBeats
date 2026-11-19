const CFG = window.SKONDIT_CONFIG || {};
// La TV ya no habla con Supabase: usa la API de SkonditBeats (datos en Neon) con
// la clave de dispositivo (SKONDIT_DEVICE_KEY en la API).
const API_URL = (CFG.API_URL || '').replace(/\/$/, '');
const SKONDIT_KEY = CFG.SKONDIT_KEY || '';
const USER_ID = CFG.USER_ID || '';

const LOCAL_COVERS = {
  'Chill LoFi': 'images/trap1.png',
};

const LOCAL_BEATS = [
  { id: '1', name: 'Night City', genre: 'Trap', bpm: 140, price: 29.99, audio: 'audio/night_city.wav', cover_url: null },
  { id: '2', name: 'Drill King', genre: 'Drill', bpm: 150, price: 34.99, audio: 'audio/drill_king.wav', cover_url: null },
  { id: '3', name: 'Old School', genre: 'Rap', bpm: 85, price: 24.99, audio: 'audio/old_school.wav', cover_url: null },
  { id: '4', name: 'Dark Trap', genre: 'Trap', bpm: 145, price: 39.99, audio: 'audio/dark_trap.wav', cover_url: null },
];

async function fetchBeats() {
  if (!API_URL || !SKONDIT_KEY || !USER_ID) return LOCAL_BEATS;
  try {
    // Beats comprados del usuario (la API ya los devuelve sin repetir).
    const res = await fetch(`${API_URL}/skondit/biblioteca/${encodeURIComponent(USER_ID)}`, {
      headers: { 'X-Skondit-Key': SKONDIT_KEY },
    });
    if (!res.ok) return LOCAL_BEATS;
    const data = await res.json();
    const beats = (data.beats || []).map((b) => ({
      id: b.id,
      name: b.nombre,
      genre: b.genero,
      bpm: b.bpm,
      price: Number(b.precio),
      cover_url: b.imagen_url || LOCAL_COVERS[b.nombre] || null,
      audio: b.audio_url || 'audio/night_city.wav',
    }));
    return beats.length > 0 ? beats : LOCAL_BEATS;
  } catch (e) {
    return LOCAL_BEATS;
  }
}