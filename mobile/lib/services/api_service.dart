import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import '../core/api_config.dart';

class ApiService {
  final http.Client _client;

  ApiService({http.Client? client}) : _client = client ?? http.Client();

  Map<String, String> _headers({String? token}) {
    final headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  Future<Map<String, dynamic>> login({
    required String email,
    required String password,
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.login),
            headers: _headers(),
            body: jsonEncode({
              'email': email.trim(),
              'password': password,
            }),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(response.body);
      if (response.statusCode == 200) {
        return {
          'success': true,
          'token': data['token'],
          'user': data['user'],
          'message': data['message'] ?? 'Login berhasil',
        };
      }

      return {
        'success': false,
        'message': data['message'] ?? 'Login gagal (${response.statusCode})',
      };
    } on SocketException catch (_) {
      return {
        'success': false,
        'isNetworkError': true,
        'message':
            'Tidak dapat terhubung ke server backend (${ApiConfig.baseUrl}). Pastikan "node server.js" menyala di PC.',
      };
    } on TimeoutException catch (_) {
      return {
        'success': false,
        'isNetworkError': true,
        'message': 'Koneksi ke backend timeout. Periksa server.',
      };
    } catch (e) {
      return {
        'success': false,
        'isNetworkError': true,
        'message': 'Error jaringan: $e',
      };
    }
  }

  Future<List<Map<String, dynamic>>?> getProducts(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.products), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>?> getProductBySku(
    String token,
    String sku,
  ) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.productBySku(sku)),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        return jsonDecode(response.body) as Map<String, dynamic>;
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getStockTransactions(String token) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.stockTransactionsMe),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>> createStockTransaction({
    required String token,
    required int productId,
    required String type, // 'in' or 'out'
    required int quantity,
    String? notes,
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.stockTransactions),
            headers: _headers(token: token),
            body: jsonEncode({
              'product_id': productId,
              'type': type,
              'quantity': quantity,
              'notes': notes ?? '',
            }),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      if (response.statusCode == 201 || response.statusCode == 200) {
        return {'success': true, 'data': data};
      }
      return {
        'success': false,
        'message': data['message'] ?? 'Gagal mencatat transaksi',
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal mencatat ke backend: $e'};
    }
  }

  Future<Map<String, dynamic>> checkIn(String token) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.attendanceCheckIn),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {'success': response.statusCode == 201, 'message': data['message']};
    } catch (e) {
      return {'success': false, 'message': 'Error: $e'};
    }
  }

  Future<Map<String, dynamic>> checkOut(String token) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.attendanceCheckOut),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {'success': response.statusCode == 201, 'message': data['message']};
    } catch (e) {
      return {'success': false, 'message': 'Error: $e'};
    }
  }

  Future<List<Map<String, dynamic>>?> getMyShifts(
    String token, {
    String? date,
  }) async {
    try {
      final url = date != null ? ApiConfig.shiftsMeDate(date) : ApiConfig.shiftsMe;
      final response = await _client
          .get(Uri.parse(url), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getShiftPackages(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.shiftPackages), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic> && decoded['data'] is List) {
          return List<Map<String, dynamic>>.from(decoded['data']);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>?> getSettings(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.settings), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic> && decoded['preferences'] is Map) {
          return Map<String, dynamic>.from(decoded['preferences']);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getTasks(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.tasks), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getLocations(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.locations), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>?> getWarehouseLocationDetail(
    String token,
    String code,
  ) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.warehouseLocationDetail(code.trim())),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic> && decoded['data'] is Map) {
          return Map<String, dynamic>.from(decoded['data'] as Map);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>?> getWarehouseRackInventory(
    String token, {
    dynamic rackId = 'by-code',
    String? rackCode,
  }) async {
    try {
      final response = await _client
          .get(
            Uri.parse(
              ApiConfig.warehouseRackInventory(rackId ?? 'by-code', rackCode: rackCode),
            ),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic> && decoded['data'] is Map) {
          return Map<String, dynamic>.from(decoded['data'] as Map);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getWarehouses(String token) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.warehouseLayoutSnapshots),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 8));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic> && decoded['data'] is List) {
          return List<Map<String, dynamic>>.from(decoded['data']);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<int?> resolveWarehouseId(
    String token, {
    String? preferredWarehouseName,
  }) async {
    final list = await getWarehouses(token);
    if (list == null || list.isEmpty) return null;

    final targetName = (preferredWarehouseName ?? '').trim().toLowerCase();
    Map<String, dynamic>? matched;

    if (targetName.isNotEmpty) {
      for (final w in list) {
        if ((w['name'] ?? '').toString().trim().toLowerCase() == targetName) {
          matched = w;
          break;
        }
      }
    }

    matched ??= list.cast<Map<String, dynamic>?>().firstWhere(
          (w) => (w?['code'] ?? '').toString().trim().toUpperCase() == 'WH-MAIN',
          orElse: () => null,
        );

    matched ??= list.cast<Map<String, dynamic>?>().firstWhere(
          (w) => (w?['name'] ?? '').toString().trim().toLowerCase() == 'main warehouse',
          orElse: () => null,
        );

    final testCodeRegex = RegExp(r'^WH-(API|DIFF|PERF|GEN|PATH|STRUCT|SNAP)', caseSensitive: false);
    final testNameRegex = RegExp(r'\b(test|benchmark)\b', caseSensitive: false);
    matched ??= list.cast<Map<String, dynamic>?>().firstWhere(
          (w) {
            final code = (w?['code'] ?? '').toString();
            final name = (w?['name'] ?? '').toString();
            return !testCodeRegex.hasMatch(code) && !testNameRegex.hasMatch(name);
          },
          orElse: () => null,
        );

    matched ??= list.first;
    final id = matched['id'];
    return id is num ? id.toInt() : int.tryParse(id?.toString() ?? '');
  }

  Future<Map<String, dynamic>?> getWarehouseLayoutSnapshot(
    String token, {
    int? warehouseId,
    String? preferredWarehouseName,
  }) async {
    try {
      final targetId = warehouseId ??
          await resolveWarehouseId(
            token,
            preferredWarehouseName: preferredWarehouseName,
          ) ??
          1;
      final response = await _client
          .get(
            Uri.parse(ApiConfig.warehouseLayoutSnapshot(targetId)),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 8));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          return decoded['data'] as Map<String, dynamic>?;
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>> getWarehouseStorageLocations(
    String token, {
    required int warehouseId,
    int limit = 200,
  }) async {
    final all = <Map<String, dynamic>>[];
    String? cursor;
    try {
      for (int page = 0; page < 5; page++) {
        final uri = Uri.parse(
          '${ApiConfig.baseUrl}/warehouse-layout/warehouses/$warehouseId/locations?limit=$limit${cursor != null && cursor.isNotEmpty ? '&cursor=${Uri.encodeQueryComponent(cursor)}' : ''}',
        );
        final response = await _client
            .get(uri, headers: _headers(token: token))
            .timeout(const Duration(seconds: 8));
        if (response.statusCode != 200) break;
        final decoded = jsonDecode(response.body);
        if (decoded is! Map<String, dynamic>) break;
        final rawData = decoded['data'];
        final List<dynamic>? list = rawData is List
            ? rawData
            : (rawData is Map ? rawData['locations'] as List<dynamic>? : null);
        if (list != null) {
          for (final item in list) {
            if (item is Map<String, dynamic>) {
              all.add(item);
            } else if (item is Map) {
              all.add(Map<String, dynamic>.from(item));
            }
          }
        }
        final hasMore = (rawData is Map && rawData['hasMore'] == true) ||
            (decoded['pagination'] is Map && decoded['pagination']['hasMore'] == true);
        final nextCursor = (rawData is Map ? rawData['nextCursor']?.toString() : null) ??
            (decoded['pagination'] is Map ? decoded['pagination']['nextCursor']?.toString() : null);
        if (!hasMore || nextCursor == null || nextCursor.isEmpty) break;
        cursor = nextCursor;
      }
    } catch (_) {}
    return all;
  }

  Future<Map<String, dynamic>?> getWarehousePath(
    String token, {
    required String from,
    required String to,
    int warehouseId = 1,
    String agent = 'human',
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.warehousePath(warehouseId)),
            headers: _headers(token: token),
            body: jsonEncode({'from': from, 'to': to, 'agent': agent}),
          )
          .timeout(const Duration(seconds: 8));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          return decoded['data'] as Map<String, dynamic>?;
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getCategories(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.categories), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getSuppliers(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.suppliers), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getProductTransactions(
    String token,
    int productId,
  ) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.productTransactions(productId)),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getTaskHistory(
    String token,
    int taskId,
  ) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.taskHistory(taskId)),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>> updateTaskStatus({
    required String token,
    required int taskId,
    required String status, // 'pending', 'in_progress', or 'done'
  }) async {
    try {
      final response = await _client
          .patch(
            Uri.parse(ApiConfig.taskStatus(taskId)),
            headers: _headers(token: token),
            body: jsonEncode({'status': status}),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {'success': response.statusCode == 200, 'message': data['message']};
    } catch (e) {
      return {'success': false, 'message': 'Gagal update status: $e'};
    }
  }

  Future<Map<String, dynamic>> reassignTask({
    required String token,
    required int taskId,
    String? reason,
  }) async {
    try {
      final body = reason != null ? jsonEncode({'reason': reason}) : jsonEncode({});
      final response = await _client
          .patch(
            Uri.parse(ApiConfig.taskReassign(taskId)),
            headers: _headers(token: token),
            body: body,
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {'success': response.statusCode == 200, 'message': data['message']};
    } catch (e) {
      return {'success': false, 'message': 'Gagal mengambil alih task: $e'};
    }
  }

  Future<Map<String, dynamic>> resetPassword({
    required String email,
    required String newPassword,
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.resetPassword),
            headers: _headers(),
            body: jsonEncode({
              'email': email.trim(),
              'new_password': newPassword,
            }),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {'success': response.statusCode == 200, 'message': data['message']};
    } catch (e) {
      return {'success': false, 'message': 'Gagal reset password: $e'};
    }
  }

  Future<List<Map<String, dynamic>>?> getAttendancesMe(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.attendanceMe), headers: _headers(token: token))
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getInboundShipments(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.inbound), headers: _headers(token: token))
          .timeout(const Duration(seconds: 8));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>?> inspectInboundShipment(
    String token,
    dynamic shipmentId,
    Map<String, dynamic> payload,
  ) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.inboundInspect(shipmentId)),
            headers: _headers(token: token),
            body: jsonEncode(payload),
          )
          .timeout(const Duration(seconds: 10));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200 || response.statusCode == 201,
        'message': data['message'] ?? (response.statusCode == 200 ? 'Inspeksi berhasil' : 'Gagal mengirim inspeksi'),
        'data': data,
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal mengirim inspeksi: $e'};
    }
  }

  Future<List<Map<String, dynamic>>?> getOutboundShipments(String token) async {
    try {
      final response = await _client
          .get(Uri.parse(ApiConfig.outbound), headers: _headers(token: token))
          .timeout(const Duration(seconds: 8));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>?> inspectOutboundShipment(
    String token,
    dynamic shipmentId,
    Map<String, dynamic> payload,
  ) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.outboundInspect(shipmentId)),
            headers: _headers(token: token),
            body: jsonEncode(payload),
          )
          .timeout(const Duration(seconds: 10));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200 || response.statusCode == 201,
        'message': data['message'] ?? (response.statusCode == 200 ? 'Pemeriksaan outbound berhasil' : 'Gagal mengirim pemeriksaan outbound'),
        'data': data,
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal mengirim pemeriksaan outbound: $e'};
    }
  }

  Future<Map<String, dynamic>> updateProfile({
    required String token,
    required String name,
  }) async {
    try {
      final response = await _client
          .put(
            Uri.parse(ApiConfig.updateProfile),
            headers: _headers(token: token),
            body: jsonEncode({'name': name.trim()}),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200,
        'message': data['message'],
        'user': data['user'],
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal memperbarui profil: $e'};
    }
  }

  Future<Map<String, dynamic>> updateProductLocation({
    required String token,
    required int productId,
    required String location,
  }) async {
    try {
      final response = await _client
          .patch(
            Uri.parse(ApiConfig.productLocation(productId)),
            headers: _headers(token: token),
            body: jsonEncode({'location': location.trim().toUpperCase()}),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200,
        'message': data['message'],
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal update lokasi rak: $e'};
    }
  }

  Future<Map<String, dynamic>> transferProductRack({
    required String token,
    required int productId,
    required String sourceRack,
    required String targetRack,
    required int quantity,
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.productTransfer(productId)),
            headers: _headers(token: token),
            body: jsonEncode({
              'source_rack': sourceRack.trim().toUpperCase(),
              'target_rack': targetRack.trim().toUpperCase(),
              'quantity': quantity,
            }),
          )
          .timeout(const Duration(seconds: 8));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200 && data['success'] == true,
        'message': data['message'] ?? 'Mutasi rak selesai',
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal mutasi rak: $e'};
    }
  }

  Future<Map<String, dynamic>> adjustStock({
    required String token,
    required int productId,
    required int physicalQuantity,
    String? notes,
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.productAdjustStock(productId)),
            headers: _headers(token: token),
            body: jsonEncode({
              'physical_quantity': physicalQuantity,
              if (notes != null && notes.isNotEmpty) 'notes': notes,
            }),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200,
        'message': data['message'],
        'stock_quantity': data['stock_quantity'],
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal verifikasi stok fisik: $e'};
    }
  }

  Future<Map<String, dynamic>> reportDiscrepancy({
    required String token,
    required String sku,
    required int physicalQuantity,
    required String reason,
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.taskDiscrepancy),
            headers: _headers(token: token),
            body: jsonEncode({
              'sku': sku.trim(),
              'physical_quantity': physicalQuantity,
              'reason': reason.trim(),
            }),
          )
          .timeout(const Duration(seconds: 6));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 201 || response.statusCode == 200,
        'message': data['message'],
        'taskId': data['taskId'],
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal mengirim laporan selisih: $e'};
    }
  }

  Future<List<Map<String, dynamic>>?> getTaskNotifications(String token) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.taskNotifications),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map && decoded['notifications'] is List) {
          return List<Map<String, dynamic>>.from(decoded['notifications']);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<List<Map<String, dynamic>>?> getAuditLogsMe(String token) async {
    try {
      final response = await _client
          .get(
            Uri.parse(ApiConfig.auditLogsMe),
            headers: _headers(token: token),
          )
          .timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          return List<Map<String, dynamic>>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  Future<Map<String, dynamic>> uploadEvidenceImage({
    required String token,
    required String imageData,
    String folder = 'evidence',
    String? filename,
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse('${ApiConfig.baseUrl}/upload'),
            headers: _headers(token: token),
            body: jsonEncode({
              'image': imageData,
              'folder': folder,
              if (filename != null) 'filename': filename,
            }),
          )
          .timeout(const Duration(seconds: 12));

      final data = jsonDecode(response.body);
      return {
        'success': response.statusCode == 200 || response.statusCode == 201,
        'url': data['relativeUrl'] ?? data['url'],
        'message': data['message'] ?? 'Upload berhasil',
      };
    } catch (e) {
      return {'success': false, 'message': 'Gagal mengunggah bukti: $e'};
    }
  }

  Future<Map<String, dynamic>> sendAiChatMessage({
    required String token,
    required String message,
    List<Map<String, String>> history = const [],
  }) async {
    try {
      final response = await _client
          .post(
            Uri.parse(ApiConfig.aiChat),
            headers: _headers(token: token),
            body: jsonEncode({
              'message': message,
              'history': history,
            }),
          )
          .timeout(const Duration(seconds: 20));

      final data = jsonDecode(response.body);
      if (response.statusCode == 200 && data is Map<String, dynamic>) {
        return {
          'success': data['success'] == true,
          'reply': data['reply']?.toString() ?? '',
        };
      }
      return {'success': false, 'reply': ''};
    } catch (_) {
      return {'success': false, 'reply': ''};
    }
  }
}
