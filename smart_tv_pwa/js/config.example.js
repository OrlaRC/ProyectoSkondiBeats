// Copia este archivo a config.js si quieres usar otra API (config.js está en .gitignore).
// Sin config.js la TV usa la API de producción.
// La TV ya no necesita claves: se vincula con la cuenta desde la app móvil y recibe un
// token propio que guarda el navegador.
window.SKONDIT_CONFIG = {
  // API de SkonditBeats (la misma de la web y la app). En local: 'http://localhost:3000/api'.
  API_URL: 'https://skonditbeats-backend.vercel.app/api',
};
