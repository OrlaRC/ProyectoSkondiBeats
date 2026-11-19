import 'dart:convert';
import 'package:http/http.dart' as http;
import '../env.dart';
import '../models/beat.dart';

/// Publica el beat actual del teléfono en la API (PUT /skondit/now-playing) para
/// que la Smart TV lo refleje (P3.3). Un solo renglón en la base (id = 1).
class NowPlayingSync {
  static Future<void> publish({
    required Beat? beat,
    required int positionSec,
    required int durationSec,
    required bool playing,
    String target = 'app',
  }) async {
    if (!Env.configured) return;
    try {
      final body = jsonEncode({
        'beat_id': beat?.id,
        'beat_name': beat?.name,
        'genre': beat?.genre,
        'bpm': beat?.bpm,
        'position_sec': positionSec,
        'duration_sec': durationSec,
        'playing': playing,
        'target': target,
      });
      await http.put(
        Uri.parse('${Env.apiUrl}/skondit/now-playing'),
        headers: {...Env.headers, 'Content-Type': 'application/json'},
        body: body,
      ).timeout(const Duration(seconds: 4));
    } catch (_) {}
  }
}
