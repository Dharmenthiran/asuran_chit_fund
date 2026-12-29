import 'package:flutter/material.dart';
import 'screens/admin_home_screen.dart';
import 'screens/dashboard_screen.dart';
import 'screens/login_screen.dart';
import 'services/api_client.dart';

void main() {
  runApp(const AsuranMemberApp());
}

class AsuranMemberApp extends StatefulWidget {
  const AsuranMemberApp({super.key});

  @override
  State<AsuranMemberApp> createState() => _AsuranMemberAppState();
}

class _AsuranMemberAppState extends State<AsuranMemberApp> {
  final ApiClient _api = ApiClient();

  @override
  Widget build(BuildContext context) {
    final role = _api.currentUser?['role']?.toString();
    Widget home;
    if (_api.token == null) {
      home = LoginScreen(api: _api, onLoggedIn: () => setState(() {}));
    } else if (role == 'ADMIN') {
      home = AdminHomeScreen(api: _api, onLoggedOut: () => setState(() {}));
    } else {
      home = DashboardScreen(api: _api, onLoggedOut: () => setState(() {}));
    }

    return MaterialApp(
      title: 'Asuran Chit Fund',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF1D4ED8)),
        useMaterial3: true,
      ),
      home: home,
    );
  }
}
