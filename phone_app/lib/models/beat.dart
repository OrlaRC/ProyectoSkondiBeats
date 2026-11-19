import 'dart:convert';
import 'package:http/http.dart' as http;
import '../env.dart';

class Beat {
  final String id;
  final String name;
  final String genre;
  final int bpm;
  final double price;
  final String? coverUrl;
  final String audio;

  const Beat({
    required this.id,
    required this.name,
    required this.genre,
    required this.bpm,
    required this.price,
    this.coverUrl,
    required this.audio,
  });

  bool get isStream => audio.startsWith('http');

  factory Beat.fromRemote(Map<String, dynamic> j) => Beat(
        id: (j['id'] ?? '').toString(),
        name: j['nombre'] ?? 'Beat',
        genre: j['genero'] ?? 'Trap',
        bpm: (j['bpm'] ?? 140).toInt(),
        price: (j['precio'] ?? 0).toDouble(),
        coverUrl: j['imagen_url'],
        audio: j['audio_url'] ?? 'audio/night_city.wav',
      );
}

const localBeats = [
  Beat(id: '1', name: 'Night City', genre: 'Trap', bpm: 140, price: 29.99, audio: 'audio/night_city.wav'),
  Beat(id: '2', name: 'Drill King', genre: 'Drill', bpm: 150, price: 34.99, audio: 'audio/drill_king.wav'),
  Beat(id: '3', name: 'Old School', genre: 'Rap', bpm: 85, price: 24.99, audio: 'audio/old_school.wav'),
  Beat(id: '4', name: 'Dark Trap', genre: 'Trap', bpm: 145, price: 39.99, audio: 'audio/dark_trap.wav'),
];

class CatalogService {
  static Future<List<Beat>> fetchBeats() async {
    if (!Env.configured || Env.userId.isEmpty) return localBeats;
    try {
      // Beats comprados del usuario (la API ya los devuelve sin repetir).
      final res = await http
          .get(Uri.parse('${Env.apiUrl}/skondit/biblioteca/${Env.userId}'), headers: Env.headers)
          .timeout(const Duration(seconds: 8));
      if (res.statusCode != 200) return localBeats;

      final data = (jsonDecode(res.body) as Map<String, dynamic>)['beats'] as List? ?? [];
      final beats = [for (final b in data) Beat.fromRemote(b as Map<String, dynamic>)];
      return beats.isEmpty ? localBeats : beats;
    } catch (_) {
      return localBeats;
    }
  }
}
