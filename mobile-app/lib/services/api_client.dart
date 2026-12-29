import 'dart:convert';
import 'package:http/http.dart' as http;

String formatInr(String? raw) {
  if (raw == null || raw.isEmpty) return '—';
  final val = double.tryParse(raw);
  if (val == null) return raw;
  final parts = val.toStringAsFixed(2).split('.');
  final intPart = parts[0];
  final decPart = parts[1];
  if (intPart.length <= 3) return '₹$intPart.$decPart';
  final last3 = intPart.substring(intPart.length - 3);
  var rest = intPart.substring(0, intPart.length - 3);
  final buf = StringBuffer();
  while (rest.length > 2) {
    buf.write(',${rest.substring(rest.length - 2)}');
    rest = rest.substring(0, rest.length - 2);
  }
  final formattedRest = rest + buf.toString();
  return '₹$formattedRest,$last3.$decPart';
}

class ApiClient {
  ApiClient({this.baseUrl = 'https://asuran-chit-fund.onrender.com'});

  String baseUrl;
  String? token;
  Map<String, dynamic>? currentUser;

  Map<String, String> _headers() {
    final h = <String, String>{'Content-Type': 'application/json'};
    if (token != null) {
      h['Authorization'] = 'Bearer $token';
    }
    return h;
  }

  Future<Map<String, dynamic>> login(String username, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'username': username.trim(), 'password': password}),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(body['detail'] ?? 'Login failed');
    }
    final user = body['user'] as Map<String, dynamic>;
    if (user['role'] != 'MEMBER') {
      throw Exception('This mobile app is for Member accounts only.');
    }
    token = body['access_token'] as String;
    currentUser = user;
    return user;
  }

  Future<void> logout() async {
    if (token != null) {
      try {
        await http.post(Uri.parse('$baseUrl/auth/logout'), headers: _headers());
      } catch (_) {}
    }
    token = null;
    currentUser = null;
  }

  Future<Map<String, dynamic>> fetchDashboard() async {
    final res = await http.get(Uri.parse('$baseUrl/member/dashboard'), headers: _headers());
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(body['detail'] ?? 'Failed to load dashboard');
    }
    return body;
  }

  Future<Map<String, dynamic>> fetchFundDetails(int fundId) async {
    final res = await http.get(Uri.parse('$baseUrl/member/funds/$fundId'), headers: _headers());
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode != 200) {
      throw Exception(body['detail'] ?? 'Failed to load fund details');
    }
    return body;
  }
}

