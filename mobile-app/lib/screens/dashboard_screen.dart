import 'package:flutter/material.dart';
import '../services/api_client.dart';
import 'fund_detail_screen.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key, required this.api, required this.onLoggedOut});

  final ApiClient api;
  final VoidCallback onLoggedOut;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  late Future<Map<String, dynamic>> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.api.fetchDashboard();
  }

  void _refresh() {
    setState(() {
      _future = widget.api.fetchDashboard();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('My Chit Funds'),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _refresh),
          IconButton(
            icon: const Icon(Icons.logout),
            onPressed: () async {
              await widget.api.logout();
              widget.onLoggedOut();
            },
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snap.hasError) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text('${snap.error}', style: const TextStyle(color: Colors.red)),
                    const SizedBox(height: 12),
                    ElevatedButton(onPressed: _refresh, child: const Text('Retry')),
                  ],
                ),
              ),
            );
          }
          final data = snap.data!;
          final funds = (data['funds'] as List<dynamic>? ?? []);
          final recent = (data['recent_payments'] as List<dynamic>? ?? []);
          return RefreshIndicator(
            onRefresh: () async => _refresh(),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  'Welcome, ${data['member_name']}',
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                ),
                Text('Member ID: ${data['member_code']}', style: const TextStyle(color: Colors.grey)),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: Card(
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Active Funds', style: TextStyle(fontSize: 12, color: Colors.grey)),
                              const SizedBox(height: 4),
                              Text('${data['active_funds_count']}',
                                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                            ],
                          ),
                        ),
                      ),
                    ),
                    Expanded(
                      child: Card(
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text('Total Paid', style: TextStyle(fontSize: 12, color: Colors.grey)),
                              const SizedBox(height: 4),
                              Text(formatInr(data['total_amount_paid']?.toString()),
                                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 18),
                const Text('My Assigned Funds', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                if (funds.isEmpty)
                  const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('No funds assigned yet.'))),
                ...funds.map((f) {
                  return Card(
                    child: ListTile(
                      title: Text('${f['fund_code']} — ${f['name']}'),
                      subtitle: Text(
                        'Value: ${formatInr(f['total_value']?.toString())} · Paid ${f['paid_installments']}/${f['total_installments']} months',
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => FundDetailScreen(api: widget.api, fundId: f['id'] as int),
                        ),
                      ),
                    ),
                  );
                }),
                const SizedBox(height: 18),
                const Text('Recent Confirmed Payments', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                if (recent.isEmpty)
                  const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('No payments recorded yet.'))),
                ...recent.map((p) {
                  return Card(
                    child: ListTile(
                      title: Text('${p['fund_name']} (Month ${p['month_number'] ?? '-'})'),
                      subtitle: Text('${p['payment_date']} · ${p['receipt_number']}'),
                      trailing: Text(
                        formatInr(p['amount']?.toString()),
                        style: const TextStyle(fontWeight: FontWeight.bold),
                      ),
                    ),
                  );
                }),
              ],
            ),
          );
        },
      ),
    );
  }
}

