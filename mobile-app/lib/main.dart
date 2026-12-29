import 'package:flutter/material.dart';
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
    return MaterialApp(
      title: 'Asuran Chit Fund Member',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF1D4ED8)),
        useMaterial3: true,
      ),
      home: _api.token == null
          ? LoginScreen(api: _api, onLoggedIn: () => setState(() {}))
          : DashboardScreen(api: _api, onLoggedOut: () => setState(() {})),
    );
  }
}
