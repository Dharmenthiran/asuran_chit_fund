import 'package:flutter_test/flutter_test.dart';
import 'package:asuran_chitfund_mobile/main.dart';
import 'package:asuran_chitfund_mobile/services/api_client.dart';

void main() {
  test('formatInr formats Indian grouping with rupee symbol', () {
    expect(formatInr('600000.00'), '₹6,00,000.00');
    expect(formatInr('25000'), '₹25,000.00');
    expect(formatInr('500.5'), '₹500.50');
    expect(formatInr(null), '—');
  });

  testWidgets('AsuranMemberApp renders Admin & Member login screen', (WidgetTester tester) async {
    await tester.pumpWidget(const AsuranMemberApp());
    expect(find.text('Asuran Chit Fund'), findsOneWidget);
    expect(find.text('Admin & Member Portal'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
  });
}
