import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

class LocalDatabase {
  LocalDatabase._();
  static final LocalDatabase instance = LocalDatabase._();

  Database? _db;
  final List<Map<String, dynamic>> _memAudits = [];
  final List<Map<String, dynamic>> _memFunds = [];
  final List<Map<String, dynamic>> _memMembers = [];
  final List<Map<String, dynamic>> _memPayments = [];

  Future<Database?> _getDb() async {
    if (kIsWeb) return null;
    if (_db != null) return _db;
    try {
      final dbPath = await getDatabasesPath();
      final fullPath = p.join(dbPath, 'asuran_mobile_local.db');
      _db = await openDatabase(
        fullPath,
        version: 1,
        onCreate: (db, version) async {
          await db.execute('''
            CREATE TABLE local_funds (
              id INTEGER PRIMARY KEY,
              fund_code TEXT NOT NULL,
              name TEXT NOT NULL,
              total_value TEXT NOT NULL,
              duration_months INTEGER NOT NULL,
              status TEXT NOT NULL,
              assigned_member_count INTEGER DEFAULT 0
            )
          ''');
          await db.execute('''
            CREATE TABLE local_members (
              id INTEGER PRIMARY KEY,
              member_code TEXT NOT NULL,
              full_name TEXT NOT NULL,
              phone TEXT NOT NULL,
              username TEXT,
              status TEXT NOT NULL
            )
          ''');
          await db.execute('''
            CREATE TABLE local_payments (
              id INTEGER PRIMARY KEY,
              receipt_number TEXT NOT NULL,
              fund_name TEXT,
              member_name TEXT,
              month_number INTEGER,
              payment_date TEXT NOT NULL,
              amount TEXT NOT NULL,
              payment_method TEXT NOT NULL,
              notes TEXT,
              created_at TEXT
            )
          ''');
          await db.execute('''
            CREATE TABLE local_audit_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              actor_username TEXT NOT NULL,
              action TEXT NOT NULL,
              entity_type TEXT NOT NULL,
              entity_id TEXT NOT NULL,
              details TEXT,
              created_at TEXT NOT NULL
            )
          ''');
        },
      );
      return _db;
    } catch (_) {
      // Fallback to in-memory store in widget tests without sqflite FFI
      return null;
    }
  }

  Future<void> logAudit({
    required String actorUsername,
    required String action,
    required String entityType,
    required String entityId,
    String? details,
  }) async {
    final row = {
      'actor_username': actorUsername,
      'action': action,
      'entity_type': entityType,
      'entity_id': entityId,
      'details': details ?? '',
      'created_at': DateTime.now().toIso8601String(),
    };
    final db = await _getDb();
    if (db == null) {
      _memAudits.insert(0, row);
      return;
    }
    await db.insert('local_audit_logs', row);
  }

  Future<List<Map<String, dynamic>>> getAuditLogs() async {
    final db = await _getDb();
    if (db == null) return List.of(_memAudits);
    return db.query('local_audit_logs', orderBy: 'id DESC', limit: 200);
  }

  Future<void> syncFunds(List<dynamic> funds) async {
    final db = await _getDb();
    final rows = funds.map((f) => {
          'id': f['id'],
          'fund_code': f['fund_code']?.toString() ?? '',
          'name': f['name']?.toString() ?? '',
          'total_value': f['total_value']?.toString() ?? '0',
          'duration_months': f['duration_months'] ?? 0,
          'status': f['status']?.toString() ?? 'ACTIVE',
          'assigned_member_count': f['assigned_member_count'] ?? 0,
        }).toList();
    if (db == null) {
      _memFunds
        ..clear()
        ..addAll(rows);
      return;
    }
    await db.transaction((txn) async {
      await txn.delete('local_funds');
      for (final r in rows) {
        await txn.insert('local_funds', r);
      }
    });
  }

  Future<List<Map<String, dynamic>>> getCachedFunds() async {
    final db = await _getDb();
    if (db == null) return List.of(_memFunds);
    return db.query('local_funds', orderBy: 'id DESC');
  }

  Future<void> syncMembers(List<dynamic> members) async {
    final db = await _getDb();
    final rows = members.map((m) => {
          'id': m['id'],
          'member_code': m['member_code']?.toString() ?? '',
          'full_name': m['full_name']?.toString() ?? '',
          'phone': m['phone']?.toString() ?? '',
          'username': m['username']?.toString(),
          'status': m['status']?.toString() ?? 'ACTIVE',
        }).toList();
    if (db == null) {
      _memMembers
        ..clear()
        ..addAll(rows);
      return;
    }
    await db.transaction((txn) async {
      await txn.delete('local_members');
      for (final r in rows) {
        await txn.insert('local_members', r);
      }
    });
  }

  Future<List<Map<String, dynamic>>> getCachedMembers() async {
    final db = await _getDb();
    if (db == null) return List.of(_memMembers);
    return db.query('local_members', orderBy: 'id DESC');
  }

  Future<void> syncPayments(List<dynamic> payments) async {
    final db = await _getDb();
    final rows = payments.map((p) => {
          'id': p['id'],
          'receipt_number': p['receipt_number']?.toString() ?? '',
          'fund_name': p['fund_name']?.toString(),
          'member_name': p['member_name']?.toString(),
          'month_number': p['month_number'],
          'payment_date': p['payment_date']?.toString() ?? '',
          'amount': p['amount']?.toString() ?? '0',
          'payment_method': p['payment_method']?.toString() ?? 'CASH',
          'notes': p['notes']?.toString(),
          'created_at': p['created_at']?.toString(),
        }).toList();
    if (db == null) {
      _memPayments
        ..clear()
        ..addAll(rows);
      return;
    }
    await db.transaction((txn) async {
      await txn.delete('local_payments');
      for (final r in rows) {
        await txn.insert('local_payments', r);
      }
    });
  }

  Future<List<Map<String, dynamic>>> getCachedPayments() async {
    final db = await _getDb();
    if (db == null) return List.of(_memPayments);
    return db.query('local_payments', orderBy: 'payment_date DESC, id DESC');
  }
}

