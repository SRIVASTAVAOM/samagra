import 'package:dio/dio.dart';
import '../../../core/network/dio_client.dart';

/// Error from the Management API. [statusCode] 409 on a status change means
/// "this is the last active admin": ask again and resend with confirmLastAdmin.
class ManagementApiException implements Exception {
  final String message;
  final int? statusCode;
  const ManagementApiException(this.message, [this.statusCode]);

  bool get isLastAdmin => statusCode == 409;

  @override
  String toString() => message;
}

/// Calls of the Management login (/api/v1/management/*). JSON is returned as maps;
/// the screens read the fields they show.
class ManagementRepository {
  final DioClient dioClient;
  ManagementRepository({required this.dioClient});

  Map<String, dynamic> _clean(Map<String, dynamic> q) {
    final out = <String, dynamic>{};
    q.forEach((k, v) {
      if (v != null && v.toString().isNotEmpty) out[k] = v;
    });
    return out;
  }

  ManagementApiException _error(Object e) {
    if (e is DioException) {
      final data = e.response?.data;
      String? msg;
      if (data is Map) {
        msg = (data['error'] ?? data['message'])?.toString();
      }
      if (msg == null || msg.isEmpty) {
        msg = e.type == DioExceptionType.connectionError || e.type == DioExceptionType.connectionTimeout
            ? 'Could not connect to the internet or server'
            : 'Something went wrong';
      }
      return ManagementApiException(msg, e.response?.statusCode);
    }
    return ManagementApiException(e.toString());
  }

  Future<dynamic> _get(String path, [Map<String, dynamic> query = const {}]) async {
    try {
      final res = await dioClient.dio.get(path, queryParameters: _clean(query));
      final body = res.data;
      return body is Map && body.containsKey('data') ? body['data'] : body;
    } catch (e) {
      throw _error(e);
    }
  }

  Future<Map<String, dynamic>> me() async => Map<String, dynamic>.from(await _get('/management/me') as Map);

  Future<Map<String, dynamic>> dashboard(String sessionId) async =>
      Map<String, dynamic>.from(await _get('/management/dashboard', {'sessionId': sessionId}) as Map);

  Future<Map<String, dynamic>> studentSummary(String sessionId) async =>
      Map<String, dynamic>.from(await _get('/management/students/summary', {'sessionId': sessionId}) as Map);

  Future<List<dynamic>> classes(String sessionId) async =>
      List<dynamic>.from(await _get('/management/classes', {'sessionId': sessionId}) as List);

  Future<Map<String, dynamic>> collection(String from, String to) async =>
      Map<String, dynamic>.from(await _get('/management/fees/collection', {'from': from, 'to': to}) as Map);

  Future<Map<String, dynamic>> dues(String sessionId, String asOfDate) async =>
      Map<String, dynamic>.from(await _get('/management/fees/dues', {'sessionId': sessionId, 'asOfDate': asOfDate}) as Map);

  Future<Map<String, dynamic>> defaulters(String sessionId, String? classId, String asOfDate) async =>
      Map<String, dynamic>.from(await _get('/management/fees/defaulters',
          {'sessionId': sessionId, 'classId': classId, 'asOfDate': asOfDate}) as Map);

  Future<Map<String, dynamic>> students({
    required String sessionId,
    required String status,
    String? classId,
    String? search,
    int page = 1,
    int pageSize = 50,
  }) async =>
      Map<String, dynamic>.from(await _get('/management/students', {
        'sessionId': sessionId,
        'status': status,
        'classId': classId,
        'search': search,
        'page': page,
        'pageSize': pageSize,
      }) as Map);

  Future<Map<String, dynamic>> staff(String status, String? search) async =>
      Map<String, dynamic>.from(await _get('/management/staff', {'status': status, 'search': search}) as Map);

  Future<List<dynamic>> admins() async => List<dynamic>.from(await _get('/management/admins') as List);

  Future<List<dynamic>> logs(String? targetType) async =>
      List<dynamic>.from(await _get('/management/logs', {'targetType': targetType, 'limit': 300}) as List);

  /// [path] is e.g. /management/students/<id>/status
  Future<void> setStatus(String path, {required bool isActive, String? reason, bool confirmLastAdmin = false}) async {
    try {
      await dioClient.dio.patch(path, data: {
        'isActive': isActive,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
        if (confirmLastAdmin) 'confirmLastAdmin': true,
      });
    } catch (e) {
      throw _error(e);
    }
  }
}
