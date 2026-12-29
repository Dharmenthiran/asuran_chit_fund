import 'package:flutter/material.dart';
import '../services/api_client.dart';

class FundDetailScreen extends StatefulWidget {
  const FundDetailScreen({super.key, required this.api, required this.fundId});

  final ApiClient api;
  final int fundId;

  @override
  State<FundDetailScreen> createState() => _FundDetailScreenState();
}

class _FundDetailScreenState extends State<FundDetailScreen> {
  late Future<Map<String, dynamic>> _future;

  @override
  void initState() {
    super.initState();
    _future = widget.api.fetchFundDetails(widget.fundId);
  }

  Color _statusBg(String status) {
    switch (status) {
      case 'PAID':
        return Colors.green.shade100;
      case 'PARTIALLY_PAID':
        return Colors.amber.shade100;
      case 'OVERDUE':
        return Colors.red.shade100;
      default:
        return Colors.blue.shade50;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Fund Payment Details')),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snap.hasError) {
            return Center(child: Text('${snap.error}', style: const TextStyle(color: Colors.red)));
          }
          final data = snap.data!;
          final fund = data['fund'] as Map<String, dynamic>;
          final summary = data['summary'] as Map<String, dynamic>;
          final installments = (data['installments'] as List<dynamic>? ?? []);
          final payments = (data['payments'] as List<dynamic>? ?? []);

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${fund['fund_code']} — ${fund['name']}',
                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                      const SizedBox(height: 6),
                      Text('Total Chit Value: ${formatInr(fund['total_value']?.toString())}'),
                      Text('Total Paid: ${formatInr(summary['total_paid']?.toString())}'),
                      Text('Remaining Scheduled: ${formatInr(summary['total_remaining']?.toString())}'),
                      const SizedBox(height: 6),
                      Text(
                        summary['note']?.toString() ?? '',
                        style: const TextStyle(fontSize: 12, color: Colors.grey),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              const Text('Installment Schedule', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
              const SizedBox(height: 6),
              ...installments.map((inst) {
                final st = inst['status']?.toString() ?? 'PENDING';
                return Card(
                  child: ListTile(
                    title: Text('Month ${inst['month_number']} · Due ${inst['due_date'] ?? 'N/A'}'),
                    subtitle: Text(
                      'Scheduled: ${formatInr(inst['scheduled_amount']?.toString())} · Paid: ${formatInr(inst['amount_paid']?.toString())}'
                      '${inst['receipt_number'] != null ? '\nReceipt: ${inst['receipt_number']}' : ''}',
                    ),
                    trailing: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      decoration: BoxDecoration(
                        color: _statusBg(st),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(st, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                    ),
                  ),
                );
              }),
              const SizedBox(height: 14),
              const Text('My Payment History', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
              const SizedBox(height: 6),
              ...payments.map((p) {
                return Card(
                  child: ListTile(
                    title: Text('${p['receipt_number']} (${p['status']})'),
                    subtitle: Text('${p['payment_date']} · Month ${p['month_number'] ?? '-'} · ${p['payment_method']}'),
                    trailing: Text(formatInr(p['amount']?.toString()),
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                  ),
                );
              }),
            ],
          );
        },
      ),
    );
  }
}

