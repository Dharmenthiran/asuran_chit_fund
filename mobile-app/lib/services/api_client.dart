import 'dart:convert';
import 'package:http/http.dart' as http;
import 'local_db.dart';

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

  String get _actor => currentUser?['username']?.toString() ?? 'mobile_user';

  Map<String, String> _headers() {
    final h = <String, String>{'Content-Type': 'application/json'};
    if (token != null) {
      h['Authorization'] = 'Bearer $token';
    }
    return h;
  }

  dynamic _decode(http.Response res) {
    if (res.statusCode == 204) return null;
    final body = jsonDecode(res.body);
    if (res.statusCode < 200 || res.statusCode >= 300) {
      final detail = body is Map && body['detail'] != null ? body['detail'].toString() : 'Request failed (${res.statusCode})';
      throw Exception(detail);
    }
    return body;
  }

  Future<Map<String, dynamic>> login(String username, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'username': username.trim(), 'password': password}),
    );
    final body = _decode(res) as Map<String, dynamic>;
    final user = body['user'] as Map<String, dynamic>;
    token = body['access_token'] as String;
    currentUser = user;
    await LocalDatabase.instance.logAudit(
      actorUsername: user['username']?.toString() ?? username,
      action: 'MOBILE_LOGIN',
      entityType: 'User',
      entityId: user['id'].toString(),
      details: 'Role: ${user['role']}',
    );
    return user;
  }

  Future<void> logout() async {
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'MOBILE_LOGOUT',
      entityType: 'User',
      entityId: currentUser?['id']?.toString() ?? '0',
    );
    if (token != null) {
      try {
        await http.post(Uri.parse('$baseUrl/auth/logout'), headers: _headers());
      } catch (_) {}
    }
    token = null;
    currentUser = null;
  }

  // --- Member Read-Only Portal ---
  Future<Map<String, dynamic>> fetchDashboard() async {
    final res = await http.get(Uri.parse('$baseUrl/member/dashboard'), headers: _headers());
    return _decode(res) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> fetchFundDetails(int fundId) async {
    final res = await http.get(Uri.parse('$baseUrl/member/funds/$fundId'), headers: _headers());
    return _decode(res) as Map<String, dynamic>;
  }

  // --- Admin Cloud + Local SQLite CRUD ---
  Future<Map<String, dynamic>> fetchAdminDashboard() async {
    final res = await http.get(Uri.parse('$baseUrl/admin/dashboard'), headers: _headers());
    return _decode(res) as Map<String, dynamic>;
  }

  Future<List<dynamic>> fetchAdminFunds() async {
    try {
      final res = await http.get(Uri.parse('$baseUrl/admin/funds'), headers: _headers());
      final list = _decode(res) as List<dynamic>;
      await LocalDatabase.instance.syncFunds(list);
      return list;
    } catch (_) {
      return LocalDatabase.instance.getCachedFunds();
    }
  }

  Future<Map<String, dynamic>> createFund(Map<String, dynamic> payload) async {
    final res = await http.post(Uri.parse('$baseUrl/admin/funds'), headers: _headers(), body: jsonEncode(payload));
    final created = _decode(res) as Map<String, dynamic>;
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'FUND_CREATED',
      entityType: 'ChitFund',
      entityId: created['id'].toString(),
      details: '${created['fund_code']} — ${created['name']}',
    );
    return created;
  }

  Future<void> deleteFund(int fundId, String fundCode) async {
    final res = await http.delete(Uri.parse('$baseUrl/admin/funds/$fundId'), headers: _headers());
    _decode(res);
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'FUND_DELETED',
      entityType: 'ChitFund',
      entityId: fundId.toString(),
      details: fundCode,
    );
  }

  Future<List<dynamic>> fetchAdminMembers() async {
    try {
      final res = await http.get(Uri.parse('$baseUrl/admin/members'), headers: _headers());
      final list = _decode(res) as List<dynamic>;
      await LocalDatabase.instance.syncMembers(list);
      return list;
    } catch (_) {
      return LocalDatabase.instance.getCachedMembers();
    }
  }

  Future<Map<String, dynamic>> createMember(Map<String, dynamic> payload) async {
    final res = await http.post(Uri.parse('$baseUrl/admin/members'), headers: _headers(), body: jsonEncode(payload));
    final created = _decode(res) as Map<String, dynamic>;
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'MEMBER_CREATED',
      entityType: 'Member',
      entityId: created['id'].toString(),
      details: '${created['member_code']} — ${created['full_name']}',
    );
    return created;
  }

  Future<void> deleteMember(int memberId, String label) async {
    final res = await http.delete(Uri.parse('$baseUrl/admin/members/$memberId'), headers: _headers());
    _decode(res);
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'MEMBER_DELETED',
      entityType: 'Member',
      entityId: memberId.toString(),
      details: label,
    );
  }

  Future<List<dynamic>> fetchAdminPayments() async {
    try {
      final res = await http.get(Uri.parse('$baseUrl/admin/payments?status=CONFIRMED'), headers: _headers());
      final list = _decode(res) as List<dynamic>;
      await LocalDatabase.instance.syncPayments(list);
      return list;
    } catch (_) {
      return LocalDatabase.instance.getCachedPayments();
    }
  }

  Future<Map<String, dynamic>> fetchMemberFundSchedule(int memberId, int fundId) async {
    final res = await http.get(
      Uri.parse('$baseUrl/admin/payments/member-fund-schedule?member_id=$memberId&fund_id=$fundId'),
      headers: _headers(),
    );
    return _decode(res) as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> recordPayment(Map<String, dynamic> payload) async {
    final res = await http.post(Uri.parse('$baseUrl/admin/payments'), headers: _headers(), body: jsonEncode(payload));
    final created = _decode(res) as Map<String, dynamic>;
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'PAYMENT_RECORDED',
      entityType: 'Payment',
      entityId: created['id'].toString(),
      details: '${created['receipt_number']} · ${formatInr(created['amount']?.toString())}',
    );
    return created;
  }

  Future<void> updatePaymentNotes(int paymentId, String? notes) async {
    final res = await http.patch(
      Uri.parse('$baseUrl/admin/payments/$paymentId/notes'),
      headers: _headers(),
      body: jsonEncode({'notes': notes}),
    );
    _decode(res);
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'PAYMENT_NOTES_UPDATED',
      entityType: 'Payment',
      entityId: paymentId.toString(),
      details: notes,
    );
  }

  Future<void> deletePayment(int paymentId, String receiptNumber) async {
    final res = await http.post(
      Uri.parse('$baseUrl/admin/payments/$paymentId/reverse'),
      headers: _headers(),
      body: jsonEncode({'reason': 'Deleted from mobile admin'}),
    );
    _decode(res);
    await LocalDatabase.instance.logAudit(
      actorUsername: _actor,
      action: 'PAYMENT_DELETED',
      entityType: 'Payment',
      entityId: paymentId.toString(),
      details: receiptNumber,
    );
  }
}
