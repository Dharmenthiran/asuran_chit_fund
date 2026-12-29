import 'package:flutter/material.dart';
import '../services/api_client.dart';
import '../services/local_db.dart';

class AdminHomeScreen extends StatefulWidget {
  const AdminHomeScreen({super.key, required this.api, required this.onLoggedOut});

  final ApiClient api;
  final VoidCallback onLoggedOut;

  @override
  State<AdminHomeScreen> createState() => _AdminHomeScreenState();
}

class _AdminHomeScreenState extends State<AdminHomeScreen> {
  int _tabIndex = 0;
  bool _loading = false;
  String? _error;

  Map<String, dynamic>? _dash;
  List<dynamic> _funds = [];
  List<dynamic> _members = [];
  List<dynamic> _payments = [];
  List<Map<String, dynamic>> _audits = [];

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        widget.api.fetchAdminDashboard(),
        widget.api.fetchAdminFunds(),
        widget.api.fetchAdminMembers(),
        widget.api.fetchAdminPayments(),
        LocalDatabase.instance.getAuditLogs(),
      ]);
      if (!mounted) return;
      setState(() {
        _dash = results[0] as Map<String, dynamic>;
        _funds = results[1] as List<dynamic>;
        _members = results[2] as List<dynamic>;
        _payments = results[3] as List<dynamic>;
        _audits = results[4] as List<Map<String, dynamic>>;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _showAddMemberDialog() async {
    final codeCtrl = TextEditingController();
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final userCtrl = TextEditingController();
    final passCtrl = TextEditingController();
    final selectedFundIds = <int>{};

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: const Text('Add Member'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: codeCtrl, decoration: const InputDecoration(labelText: 'Member Code *')),
                TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Full Name *')),
                TextField(controller: phoneCtrl, decoration: const InputDecoration(labelText: 'Phone *')),
                TextField(controller: userCtrl, decoration: const InputDecoration(labelText: 'Username *')),
                TextField(controller: passCtrl, decoration: const InputDecoration(labelText: 'Password (min 5) *')),
                const SizedBox(height: 8),
                const Align(
                  alignment: Alignment.centerLeft,
                  child: Text('Assign Funds:', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                ),
                ..._funds.map((f) {
                  final fid = f['id'] as int;
                  return CheckboxListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text('${f['fund_code']}'),
                    value: selectedFundIds.contains(fid),
                    onChanged: (v) => setDlgState(() {
                      if (v == true) {
                        selectedFundIds.add(fid);
                      } else {
                        selectedFundIds.remove(fid);
                      }
                    }),
                  );
                }),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                try {
                  await widget.api.createMember({
                    'member_code': codeCtrl.text.trim(),
                    'full_name': nameCtrl.text.trim(),
                    'phone': phoneCtrl.text.trim(),
                    'username': userCtrl.text.trim(),
                    'password': passCtrl.text,
                    'fund_ids': selectedFundIds.toList(),
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  _loadAll();
                } catch (e) {
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                  }
                }
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _showRecordPaymentDialog() async {
    int? memberId;
    int? fundId;
    int? installmentId;
    List<dynamic> memberFunds = [];
    List<dynamic> installments = [];
    final amountCtrl = TextEditingController();
    final notesCtrl = TextEditingController();
    String method = 'CASH';

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: const Text('Record Payment'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<int>(
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Member *'),
                  items: _members
                      .map((m) => DropdownMenuItem<int>(
                            value: m['id'] as int,
                            child: Text('${m['member_code']} — ${m['full_name']}'),
                          ))
                      .toList(),
                  onChanged: (val) async {
                    if (val == null) return;
                    final m = _members.firstWhere((x) => x['id'] == val);
                    final assigned = (m['assigned_funds'] as List<dynamic>? ?? []);
                    setDlgState(() {
                      memberId = val;
                      memberFunds = assigned;
                      fundId = null;
                      installments = [];
                      installmentId = null;
                    });
                  },
                ),
                DropdownButtonFormField<int>(
                  isExpanded: true,
                  value: fundId,
                  decoration: const InputDecoration(labelText: 'Chit Fund *'),
                  items: memberFunds
                      .map((f) => DropdownMenuItem<int>(
                            value: f['fund_id'] as int,
                            child: Text('${f['fund_code']}'),
                          ))
                      .toList(),
                  onChanged: (val) async {
                    if (val == null || memberId == null) return;
                    final sched = await widget.api.fetchMemberFundSchedule(memberId!, val);
                    final list = (sched['installments'] as List<dynamic>? ?? []);
                    final rec = sched['recommended_installment_id'] as int?;
                    final recRow = list.where((i) => i['installment_id'] == rec).firstOrNull;
                    setDlgState(() {
                      fundId = val;
                      installments = list;
                      installmentId = rec;
                      if (recRow != null) {
                        amountCtrl.text = recRow['remaining_amount'].toString();
                      }
                    });
                  },
                ),
                DropdownButtonFormField<int>(
                  isExpanded: true,
                  value: installmentId,
                  decoration: const InputDecoration(labelText: 'Month *'),
                  items: installments
                      .map((i) => DropdownMenuItem<int>(
                            value: i['installment_id'] as int,
                            child: Text('M${i['month_number']} (${i['status']} · Rem ${formatInr(i['remaining_amount']?.toString())})'),
                          ))
                      .toList(),
                  onChanged: (val) => setDlgState(() => installmentId = val),
                ),
                TextField(
                  controller: amountCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'Amount Received (₹) *'),
                ),
                DropdownButtonFormField<String>(
                  value: method,
                  decoration: const InputDecoration(labelText: 'Method'),
                  items: ['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']
                      .map((m) => DropdownMenuItem(value: m, child: Text(m)))
                      .toList(),
                  onChanged: (v) => setDlgState(() => method = v ?? 'CASH'),
                ),
                TextField(controller: notesCtrl, decoration: const InputDecoration(labelText: 'Notes')),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                if (memberId == null || fundId == null || installmentId == null) return;
                try {
                  await widget.api.recordPayment({
                    'fund_id': fundId,
                    'member_id': memberId,
                    'installment_id': installmentId,
                    'payment_date': DateTime.now().toIso8601String().substring(0, 10),
                    'amount': amountCtrl.text.trim(),
                    'payment_method': method,
                    'notes': notesCtrl.text.trim().isEmpty ? null : notesCtrl.text.trim(),
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  _loadAll();
                } catch (e) {
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                  }
                }
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Asuran Admin (Cloud + Local DB)'),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _loadAll),
          IconButton(
            icon: const Icon(Icons.logout),
            onPressed: () async {
              await widget.api.logout();
              widget.onLoggedOut();
            },
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!, style: const TextStyle(color: Colors.red)))
              : IndexedStack(
                  index: _tabIndex,
                  children: [
                    // 0. Dashboard
                    ListView(
                      padding: const EdgeInsets.all(14),
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Card(
                                child: Padding(
                                  padding: const EdgeInsets.all(12),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Text('Active Funds', style: TextStyle(fontSize: 12, color: Colors.grey)),
                                      Text('${_dash?['total_active_funds'] ?? 0}',
                                          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                            Expanded(
                              child: Card(
                                child: Padding(
                                  padding: const EdgeInsets.all(12),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Text('Total Collected', style: TextStyle(fontSize: 12, color: Colors.grey)),
                                      Text(formatInr(_dash?['total_amount_collected']?.toString()),
                                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        const Text('Recent Payments', style: TextStyle(fontWeight: FontWeight.bold)),
                        ..._payments.take(10).map((p) => Card(
                              child: ListTile(
                                title: Text('${p['member_name']} · M${p['month_number'] ?? '-'}'),
                                subtitle: Text('${p['fund_name']} · ${p['payment_date']}'),
                                trailing: Text(formatInr(p['amount']?.toString()),
                                    style: const TextStyle(fontWeight: FontWeight.bold)),
                              ),
                            )),
                      ],
                    ),
                    // 1. Funds
                    ListView(
                      padding: const EdgeInsets.all(14),
                      children: _funds
                          .map((f) => Card(
                                child: ListTile(
                                  title: Text('${f['fund_code']} — ${f['name']}'),
                                  subtitle: Text(
                                    'Value: ${formatInr(f['total_value']?.toString())} · Members: ${f['assigned_member_count']}',
                                  ),
                                  trailing: IconButton(
                                    icon: const Icon(Icons.delete, color: Colors.red),
                                    onPressed: () async {
                                      try {
                                        await widget.api.deleteFund(f['id'] as int, f['fund_code'].toString());
                                        _loadAll();
                                      } catch (e) {
                                        if (context.mounted) {
                                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                                        }
                                      }
                                    },
                                  ),
                                ),
                              ))
                          .toList(),
                    ),
                    // 2. Members
                    ListView(
                      padding: const EdgeInsets.all(14),
                      children: [
                        FilledButton.icon(
                          onPressed: _showAddMemberDialog,
                          icon: const Icon(Icons.person_add),
                          label: const Text('Add Member'),
                        ),
                        const SizedBox(height: 10),
                        ..._members.map((m) => Card(
                              child: ListTile(
                                title: Text('${m['member_code']} — ${m['full_name']}'),
                                subtitle: Text('${m['phone']} · User: ${m['username'] ?? 'None'}'),
                                trailing: IconButton(
                                  icon: const Icon(Icons.delete, color: Colors.red),
                                  onPressed: () async {
                                    try {
                                      await widget.api.deleteMember(m['id'] as int, m['full_name'].toString());
                                      _loadAll();
                                    } catch (e) {
                                      if (context.mounted) {
                                        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                                      }
                                    }
                                  },
                                ),
                              ),
                            )),
                      ],
                    ),
                    // 3. Payments
                    ListView(
                      padding: const EdgeInsets.all(14),
                      children: [
                        FilledButton.icon(
                          onPressed: _showRecordPaymentDialog,
                          icon: const Icon(Icons.add_card),
                          label: const Text('Record Payment'),
                        ),
                        const SizedBox(height: 10),
                        ..._payments.map((p) => Card(
                              child: ListTile(
                                title: Text('${p['member_name']} · ${formatInr(p['amount']?.toString())}'),
                                subtitle: Text('${p['fund_name']} · M${p['month_number'] ?? '-'} · ${p['payment_date']}'),
                                trailing: IconButton(
                                  icon: const Icon(Icons.delete, color: Colors.red),
                                  onPressed: () async {
                                    await widget.api.deletePayment(p['id'] as int, p['receipt_number'].toString());
                                    _loadAll();
                                  },
                                ),
                              ),
                            )),
                      ],
                    ),
                    // 4. Local Device Audits (SQLite)
                    ListView(
                      padding: const EdgeInsets.all(14),
                      children: [
                        const Text(
                          'On-Device Local Audit Logs (SQLite)',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                        ),
                        const SizedBox(height: 8),
                        if (_audits.isEmpty)
                          const Card(child: Padding(padding: EdgeInsets.all(16), child: Text('No local audits yet.')))
                        else
                          ..._audits.map((a) => Card(
                                child: ListTile(
                                  title: Text('${a['action']} · ${a['entity_type']} #${a['entity_id']}'),
                                  subtitle: Text('${a['actor_username']} · ${a['created_at']}\n${a['details'] ?? ''}'),
                                ),
                              )),
                      ],
                    ),
                  ],
                ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (i) => setState(() => _tabIndex = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard), label: 'Dashboard'),
          NavigationDestination(icon: Icon(Icons.account_balance), label: 'Funds'),
          NavigationDestination(icon: Icon(Icons.people), label: 'Members'),
          NavigationDestination(icon: Icon(Icons.payments), label: 'Payments'),
          NavigationDestination(icon: Icon(Icons.history), label: 'Audits'),
        ],
      ),
    );
  }
}

