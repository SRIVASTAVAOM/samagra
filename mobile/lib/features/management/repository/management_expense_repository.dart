import 'package:dio/dio.dart';
import '../../../core/network/dio_client.dart';
import 'management_repository.dart';

/// Daily Expense calls of the Management login (/api/v1/management-expenses). View only.
class ManagementExpenseRepository {
  final DioClient dioClient;
  ManagementExpenseRepository({required this.dioClient});

  Future<Map<String, dynamic>> _get(String path, [Map<String, dynamic>? query]) async {
    try {
      final res = await dioClient.dio.get(path, queryParameters: query);
      final body = res.data;
      return Map<String, dynamic>.from((body is Map && body.containsKey('data') ? body['data'] : body) as Map);
    } on DioException catch (e) {
      final data = e.response?.data;
      final msg = data is Map ? (data['error'] ?? data['message'])?.toString() : null;
      throw ManagementApiException(msg ?? 'Could not connect to the internet or server', e.response?.statusCode);
    }
  }

  /// Today's total and heads. `popup` is true when the evening popup is due.
  Future<Map<String, dynamic>> today() => _get('/management-expenses/today');

  Future<void> popupSeen() async {
    try {
      await dioClient.dio.post('/management-expenses/popup-seen');
    } on DioException {
      // Shown again at the next check; nothing is lost.
    }
  }

  Future<Map<String, dynamic>> ledger(String from, String to) => _get('/management-expenses', {'from': from, 'to': to});
}
