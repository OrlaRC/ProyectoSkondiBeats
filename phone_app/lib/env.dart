/// Configuración inyectada en tiempo de compilación con --dart-define.
/// No se versiona en el código; si falta, la app usa datos locales.
///
/// La app ya no habla con Supabase: usa la API de SkonditBeats (la misma de la web),
/// que guarda los datos en Neon. SKONDIT_KEY es la clave de dispositivo
/// (SKONDIT_DEVICE_KEY en la API) y solo permite leer la biblioteca y publicar
/// lo que suena.
class Env {
  static const String apiUrl = String.fromEnvironment(
    'API_URL',
    defaultValue: 'https://skonditbeats-backend.vercel.app/api',
  );
  static const String skonditKey = String.fromEnvironment('SKONDIT_KEY', defaultValue: '');
  static const String userId = String.fromEnvironment('USER_ID', defaultValue: '');
  static bool get configured => apiUrl.isNotEmpty && skonditKey.isNotEmpty;

  static Map<String, String> get headers => {'X-Skondit-Key': skonditKey};
}
