import 'dart:convert';
import 'package:flutter/material.dart';
import 'putaway_work_screen.dart';
import 'package:provider/provider.dart';
import '../state/warehouse_state.dart';
import '../models/models.dart';
import '../core/app_theme.dart';
import '../core/api_config.dart';
import '../widgets/staggered_slide_card.dart';
import '../i18n/app_i18n.dart';

/// Helper untuk membuat kode sub-tugas berakhiran abjad unik jika terdapat > 1 barang
Widget _buildProductImage(String? raw, {required Widget fallback}) {
  if (raw == null || raw.trim().isEmpty) return fallback;
  final trimmed = raw.trim();
  if (trimmed.startsWith('data:image/')) {
    final commaIdx = trimmed.indexOf(',');
    if (commaIdx != -1) {
      try {
        final bytes = base64Decode(trimmed.substring(commaIdx + 1));
        return Image.memory(
          bytes,
          fit: BoxFit.cover,
          errorBuilder: (_, __, ___) => fallback,
        );
      } catch (_) {
        return fallback;
      }
    }
  }
  final resolved = _resolveProductImageUrl(trimmed);
  if (resolved == null || resolved.isEmpty) return fallback;
  return Image.network(
    resolved,
    fit: BoxFit.cover,
    errorBuilder: (_, __, ___) => fallback,
  );
}

String? _resolveProductImageUrl(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  final trimmed = raw.trim();
  final serverOrigin = ApiConfig.baseUrl.replaceFirst(RegExp(r'/api/?$'), '');
  if (trimmed.startsWith('/')) {
    return '$serverOrigin$trimmed';
  }
  if (trimmed.startsWith('http://localhost:') ||
      trimmed.startsWith('http://127.0.0.1:')) {
    final uri = Uri.tryParse(trimmed);
    if (uri != null) {
      return '$serverOrigin${uri.path}';
    }
  }
  return trimmed;
}

String _getItemTaskCode(String baseCode, int index, int totalItems) {
  if (totalItems <= 1) return baseCode;
  final suffix =
      index < 26
          ? String.fromCharCode(65 + index)
          : '${String.fromCharCode(65 + (index ~/ 26) - 1)}${String.fromCharCode(65 + (index % 26))}';
  return '$baseCode$suffix';
}

class ShiftHubScreen extends StatelessWidget {
  const ShiftHubScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final topPadding = MediaQuery.paddingOf(context).top + 72;
    final myStaffName = s.staff.name.trim();
    final myStaffId = s.staff.id;

    bool isStaffMe(String? assignedStaff, dynamic assignedId) {
      if (assignedId != null && assignedId == myStaffId) return true;
      if (assignedStaff != null && assignedStaff.trim().isNotEmpty) {
        final a = assignedStaff.trim().toLowerCase();
        final me = myStaffName.toLowerCase();
        if (me.isNotEmpty && (a == me || a.contains(me) || me.contains(a))) {
          return true;
        }
      }
      return false;
    }

    // Filter tugas database agar TIDAK menduplikasi kartu inspeksi Inbound/Outbound dan TIDAK memunculkan tugas khusus Manager
    final displayedDbTasks =
        s.pendingTasks.where((t) {
          final title = (t['title'] ?? '').toString();
          final desc = (t['description'] ?? '').toString();
          final titleUpper = title.toUpperCase();
          final descUpper = desc.toUpperCase();

          // 1. DILARANG menampilkan tugas khusus Review & ACC Manager di aplikasi mobile staf
          if (titleUpper.contains('REVIEW') ||
              titleUpper.contains('ACC') ||
              descUpper.contains('REVIEW & ACC') ||
              titleUpper.contains('[REVIEW') ||
              titleUpper.contains('SIAP DI-ACC')) {
            return false;
          }

          // 2. DILARANG menampilkan tugas yang pengirimannya sudah diinspeksi (Inspected / Received / Stored / Shipped)
          final isCompletedInbound = s.inboundShipments.any(
            (inb) =>
                (inb.status.toLowerCase() == 'inspected' ||
                    inb.status.toLowerCase() == 'received' ||
                    inb.status.toLowerCase() == 'stored') &&
                (title.contains(inb.inboundNumber) ||
                    desc.contains(inb.inboundNumber) ||
                    title.contains(inb.id.toString()) ||
                    desc.contains(inb.id.toString())),
          );
          if (isCompletedInbound) return false;

          final isCompletedOutbound = s.outboundShipments.any(
            (outb) =>
                (outb.status.toLowerCase() == 'inspected' ||
                    outb.status.toLowerCase() == 'ready to ship' ||
                    outb.status.toLowerCase() == 'shipped' ||
                    outb.status.toLowerCase() == 'completed') &&
                (title.contains(outb.outboundNumber) ||
                    desc.contains(outb.outboundNumber) ||
                    title.contains(outb.id.toString()) ||
                    desc.contains(outb.id.toString())),
          );
          if (isCompletedOutbound) return false;

          final isDockInboundTask =
              title.contains('[TUGAS DOK]') ||
              s.arrivedShipments.any(
                (inb) =>
                    title.contains(inb.inboundNumber) ||
                    desc.contains(inb.inboundNumber) ||
                    title.contains(inb.id.toString()) ||
                    desc.contains(inb.id.toString()) ||
                    (inb.poNumber != null &&
                        inb.poNumber!.isNotEmpty &&
                        title.contains(inb.poNumber!)),
              );

          final isDockOutboundTask =
              title.contains('[TUGAS PENGELUARAN]') ||
              s.arrivedOutbounds.any(
                (outb) =>
                    title.contains(outb.outboundNumber) ||
                    desc.contains(outb.outboundNumber) ||
                    title.contains(outb.id.toString()) ||
                    desc.contains(outb.id.toString()) ||
                    (outb.reference != null &&
                        outb.reference!.isNotEmpty &&
                        title.contains(outb.reference!)),
              );

          return !isDockInboundTask && !isDockOutboundTask;
        }).toList();

    // 1. Kumpulkan kartu Tugas Anda & Tugas Menanti
    final List<Widget> myTaskCards = [];
    final List<Widget> waitingTaskCards = [];

    // Inbound: Periksa apakah item dipisahkan penugasannya oleh Manager atau memiliki banyak item
    for (final shipment in s.arrivedShipments) {
      final hasMultipleItems = shipment.items.length > 1;

      if (hasMultipleItems) {
        for (int i = 0; i < shipment.items.length; i++) {
          final item = shipment.items[i];
          // Hanya tampilkan item yang BELUM selesai diperiksa / putaway
          final isItemDone =
              (item.acceptedQty + item.damagedQty) >= item.orderedQty ||
              item.acceptedQty > 0 ||
              item.barcodes.isNotEmpty;
          if (isItemDone) continue;

          final subCode = _getItemTaskCode(
            shipment.inboundNumber,
            i,
            shipment.items.length,
          );
          final itemStaff =
              (item.assignedStaff ?? shipment.assignedStaff).trim();
          if (isStaffMe(itemStaff, null)) {
            myTaskCards.add(
              _InboundItemTaskCard(
                shipment: shipment,
                item: item,
                subCode: subCode,
              ),
            );
          } else {
            waitingTaskCards.add(
              _InboundItemTaskCard(
                shipment: shipment,
                item: item,
                subCode: subCode,
              ),
            );
          }
        }
      } else {
        final allItemsDone =
            shipment.items.isNotEmpty &&
            shipment.items.every(
              (it) =>
                  (it.acceptedQty + it.damagedQty) >= it.orderedQty ||
                  it.acceptedQty > 0 ||
                  it.barcodes.isNotEmpty,
            );
        if (!allItemsDone) {
          if (isStaffMe(shipment.assignedStaff, null)) {
            myTaskCards.add(_InboundShipmentCard(shipment: shipment));
          } else {
            waitingTaskCards.add(_InboundShipmentCard(shipment: shipment));
          }
        }
      }
    }

    // Outbound: Periksa apakah item dipisahkan jika memiliki banyak item
    for (final shipment in s.arrivedOutbounds) {
      final hasMultipleItems = shipment.items.length > 1;

      if (hasMultipleItems) {
        for (int i = 0; i < shipment.items.length; i++) {
          final item = shipment.items[i];
          final isItemDone =
              (item.fulfilledQty + item.damagedQty) >= item.orderedQty ||
              item.fulfilledQty > 0 ||
              item.barcodes.isNotEmpty;
          if (isItemDone) continue;

          final subCode = _getItemTaskCode(
            shipment.outboundNumber,
            i,
            shipment.items.length,
          );
          if (isStaffMe(shipment.assignedStaff, null)) {
            myTaskCards.add(
              _OutboundItemTaskCard(
                shipment: shipment,
                item: item,
                subCode: subCode,
              ),
            );
          } else {
            waitingTaskCards.add(
              _OutboundItemTaskCard(
                shipment: shipment,
                item: item,
                subCode: subCode,
              ),
            );
          }
        }
      } else {
        final allItemsDone =
            shipment.items.isNotEmpty &&
            shipment.items.every(
              (it) =>
                  (it.fulfilledQty + it.damagedQty) >= it.orderedQty ||
                  it.fulfilledQty > 0 ||
                  it.barcodes.isNotEmpty,
            );
        if (!allItemsDone) {
          if (isStaffMe(shipment.assignedStaff, null)) {
            myTaskCards.add(_OutboundShipmentCard(shipment: shipment));
          } else {
            waitingTaskCards.add(_OutboundShipmentCard(shipment: shipment));
          }
        }
      }
    }

    // Database tasks
    for (final task in displayedDbTasks) {
      if (isStaffMe(task['assignee_name'], task['current_assignee_id'])) {
        myTaskCards.add(_DbTaskCard(task: task));
      } else {
        waitingTaskCards.add(_DbTaskCard(task: task));
      }
    }

    return RefreshIndicator(
      color: brand,
      onRefresh: () => s.loadFromApi(),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(16, topPadding, 16, 100),
        children: [
          // 1. Hero: operator + shift + check-in
          StaggeredSlideCard(index: 0, child: _ShiftHeroCard(state: s)),

          const SizedBox(height: 20),

          // 2. Tugas Anda (Header & Badge Counter)
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const _SectionTitle('Tugas Anda'),
              if (myTaskCards.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xffecfeff),
                    border: Border.all(color: const Color(0xffa5f3fc)),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 7,
                        height: 7,
                        decoration: const BoxDecoration(
                          color: Color(0xff0891b2),
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        '${myTaskCards.length} Tugas',
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: Color(0xff0e7490),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),

          // Daftar Kartu Tugas Anda (Dipisahkan oleh garis kecil)
          if (myTaskCards.isNotEmpty) ...[
            for (int i = 0; i < myTaskCards.length; i++) ...[
              myTaskCards[i],
              if (i < myTaskCards.length - 1)
                const Padding(
                  padding: EdgeInsets.only(bottom: 14),
                  child: Divider(
                    height: 1,
                    thickness: 1,
                    color: Color(0xfff1f5f9),
                  ),
                ),
            ],
          ] else
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xffe2e8f0)),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(
                    Icons.assignment_turned_in_outlined,
                    color: muted,
                    size: 18,
                  ),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      context.t('shiftHub.emptyTasks'),
                      textAlign: TextAlign.center,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: mutedColor(context),
                      ),
                    ),
                  ),
                ],
              ),
            ),

          // Garis pemisah antara Tugas Anda dan Tugas yang Menanti
          const SizedBox(height: 20),
          const Divider(height: 1, thickness: 1, color: Color(0xffe2e8f0)),
          const SizedBox(height: 20),

          // 4. Tugas yang Menanti (Header & Badge Counter)
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              _SectionTitle(context.t('shiftHub.waitingTasks')),
              if (waitingTaskCards.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xfffef3c7),
                    border: Border.all(color: const Color(0xfffde68a)),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 7,
                        height: 7,
                        decoration: const BoxDecoration(
                          color: Color(0xffd97706),
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        '${waitingTaskCards.length} Menunggu',
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: Color(0xff92400e),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
          const SizedBox(height: 14),

          // Daftar Kartu Tugas Menanti (Dipisahkan oleh garis kecil)
          if (waitingTaskCards.isNotEmpty) ...[
            for (int i = 0; i < waitingTaskCards.length; i++) ...[
              waitingTaskCards[i],
              if (i < waitingTaskCards.length - 1)
                const Padding(
                  padding: EdgeInsets.only(bottom: 14),
                  child: Divider(
                    height: 1,
                    thickness: 1,
                    color: Color(0xfff1f5f9),
                  ),
                ),
            ],
          ] else
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xffe2e8f0)),
              ),
              child: const Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  SizedBox(width: 8),
                  Text(
                    'Tidak ada tugas yang menanti saat ini',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: muted,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

// -----------------------------------------------------------------------------
// Komponen kecil yang dipakai ulang
// -----------------------------------------------------------------------------

class _SectionTitle extends StatelessWidget {
  final String text;
  const _SectionTitle(this.text);

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: const TextStyle(
        fontSize: 18,
        fontWeight: FontWeight.w900,
        letterSpacing: -0.3,
        color: brandInk,
      ),
    );
  }
}

/// Kartu putih membulat (radius 24) dengan bayangan lembut.
class _SoftCard extends StatelessWidget {
  final Widget child;
  const _SoftCard({required this.child});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        boxShadow: brandCardShadow,
      ),
      child: child,
    );
  }
}

/// Tombol pill setinggi 48, gaya sama seperti tombol Sign In.
class _PillButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback onPressed;
  final Color color;
  final bool outlined;

  const _PillButton({
    required this.label,
    required this.icon,
    required this.onPressed,
    this.color = brand,
    this.outlined = false,
  });

  @override
  Widget build(BuildContext context) {
    final textStyle = const TextStyle(
      fontSize: 14,
      fontWeight: FontWeight.w800,
      letterSpacing: 0.2,
    );
    return SizedBox(
      width: double.infinity,
      height: 48,
      child:
          outlined
              ? OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: color,
                  side: BorderSide(color: color, width: 1.4),
                  shape: const StadiumBorder(),
                ),
                onPressed: onPressed,
                icon: Icon(icon, size: 18),
                label: Text(label, style: textStyle),
              )
              : FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: color,
                  foregroundColor: Colors.white,
                  shape: const StadiumBorder(),
                ),
                onPressed: onPressed,
                icon: Icon(icon, size: 18),
                label: Text(label, style: textStyle),
              ),
    );
  }
}

// -----------------------------------------------------------------------------
// Hero card
// -----------------------------------------------------------------------------

class _ShiftHeroCard extends StatelessWidget {
  final WarehouseState state;
  const _ShiftHeroCard({required this.state});

  @override
  Widget build(BuildContext context) {
    final s = state;
    final name = s.staff.name.isNotEmpty ? s.staff.name : 'Staf Gudang';
    final hasShift =
        s.currentShift.isNotEmpty && s.currentShift != 'Belum ada jadwal shift';
    final shiftText =
        hasShift ? s.currentShift : 'Belum ada jadwal shift aktif';
    final canCheckIn = hasShift || s.isCheckedIn;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: mint,
        borderRadius: BorderRadius.circular(28),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Baris atas: avatar, nama staf
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Halo, $name',
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.6,
                        color: Colors.white,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 3),
                    Text(
                      'ID: ${s.staff.staffId.isNotEmpty ? s.staff.staffId : (s.staff.id != null ? "STF-${s.staff.id}" : "-")}',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        letterSpacing: 0.5,
                        color: Colors.white,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: 16),

          // Panel putih: shift + absensi
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(20),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.schedule, size: 16, color: mint),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        shiftText,
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: brandInk,
                        ),
                      ),
                    ),
                  ],
                ),
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Divider(height: 1, color: line),
                ),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            s.isCheckedIn
                                ? 'SUDAH CHECK-IN'
                                : (!hasShift
                                    ? 'BELUM ADA SHIFT'
                                    : 'BELUM CHECK-IN'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.5,
                              color:
                                  s.isCheckedIn
                                      ? forest
                                      : (!hasShift
                                          ? const Color(0xff64748b)
                                          : const Color(0xffb45309)),
                            ),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            s.isCheckedIn && s.lastAttendanceTime != null
                                ? 'Masuk: ${clock(s.lastAttendanceTime!)} WIB'
                                : (!hasShift
                                    ? 'Menunggu jadwal dari manager'
                                    : 'Absensi shift operasional staf'),
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w500,
                              color: muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor:
                            s.isCheckedIn ? const Color(0xfffee2e2) : mint,
                        foregroundColor: s.isCheckedIn ? danger : Colors.white,
                        disabledBackgroundColor: const Color(0xffe2e8f0),
                        disabledForegroundColor: const Color(0xff94a3b8),
                        elevation: 0,
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        minimumSize: const Size(0, 40),
                        shape: const StadiumBorder(),
                      ),
                      onPressed:
                          canCheckIn
                              ? () async {
                                // Simpan status SEBELUM aksi, karena setelah await
                                // state sudah berubah.
                                final wasCheckedIn = s.isCheckedIn;
                                final err =
                                    wasCheckedIn
                                        ? await s.checkOut()
                                        : await s.checkIn();
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        err ??
                                            (wasCheckedIn
                                                ? 'Check-out berhasil dicatat'
                                                : 'Check-in berhasil dicatat'),
                                      ),
                                      backgroundColor:
                                          err != null ? danger : forest,
                                    ),
                                  );
                                }
                              }
                              : null,
                      child: Text(
                        s.isCheckedIn ? 'Check-out' : 'Check-in',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

int _parseInt(dynamic val) {
  if (val == null) return 0;
  if (val is int) return val;
  return int.tryParse(val.toString()) ?? 0;
}

ScanMode _resolveTaskScanMode(Map<String, dynamic> task) {
  final type =
      (task['task_type'] ?? task['type'] ?? '').toString().toLowerCase();
  final title = (task['title'] ?? '').toString().toLowerCase();
  final desc = (task['description'] ?? '').toString().toLowerCase();
  final combined = '$type $title $desc';

  if (combined.contains('dispatch') ||
      combined.contains('outbound') ||
      combined.contains('pengeluaran') ||
      combined.contains('pick') ||
      combined.contains('kirim') ||
      combined.contains('keluar') ||
      combined.contains('packing') ||
      combined.contains('shipping')) {
    return ScanMode.dispatch;
  }

  if (combined.contains('putaway') ||
      combined.contains('inbound') ||
      combined.contains('dok') ||
      combined.contains('penerimaan') ||
      combined.contains('terima') ||
      combined.contains('masuk') ||
      combined.contains('simpan') ||
      combined.contains('penataan')) {
    return ScanMode.putaway;
  }

  return ScanMode.putaway;
}

class _DbTaskCard extends StatelessWidget {
  final Map<String, dynamic> task;

  const _DbTaskCard({required this.task});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final isMine = task['current_assignee_id'] == s.staff.id;
    final status = (task['status'] ?? 'pending').toString().toLowerCase();
    final title = (task['title'] ?? 'Tugas Operasional').toString();
    final description = (task['description'] ?? '').toString();
    final location = (task['location_code'] ?? '').toString();
    final sku = (task['sku'] ?? '').toString();
    final assigneeName = (task['assignee_name'] ?? 'Staf Lain').toString();
    final targetMode = _resolveTaskScanMode(task);
    final titleLower = title.toLowerCase();
    final descLower = description.toLowerCase();
    final combinedLower = '$titleLower $descLower';

    // Kategori Alur Tugas Dinamis (Bukan Hardcode Putaway)
    final (
      String tagText,
      Color tagBg,
      Color tagBorder,
      Color tagColor,
      IconData tagIcon,
    ) = () {
      if (combinedLower.contains('inbound') ||
          combinedLower.contains('penerimaan') ||
          combinedLower.contains('dok') ||
          combinedLower.contains('putaway')) {
        return (
          'INBOUND',
          const Color(0xffecfeff),
          const Color(0xffa5f3fc),
          const Color(0xff0891b2),
          Icons.download_rounded,
        );
      } else if (combinedLower.contains('outbound') ||
          combinedLower.contains('dispatch') ||
          combinedLower.contains('kirim') ||
          combinedLower.contains('pengeluaran') ||
          combinedLower.contains('picking')) {
        return (
          'OUTBOUND',
          const Color(0xfffffbeb),
          const Color(0xfffde68a),
          const Color(0xffb45309),
          Icons.upload_rounded,
        );
      } else if (combinedLower.contains('mutasi') ||
          combinedLower.contains('transfer') ||
          combinedLower.contains('relokasi') ||
          combinedLower.contains('pindah')) {
        return (
          'MUTASI',
          const Color(0xffeff6ff),
          const Color(0xffbfdbfe),
          const Color(0xff1d4ed8),
          Icons.swap_horiz_rounded,
        );
      } else if (combinedLower.contains('audit') ||
          combinedLower.contains('opname') ||
          combinedLower.contains('cycle count') ||
          combinedLower.contains('selisih')) {
        return (
          'OPNAME',
          const Color(0xfff5f3ff),
          const Color(0xffddd6fe),
          const Color(0xff6d28d9),
          Icons.fact_check_outlined,
        );
      } else {
        return (
          'INBOUND',
          const Color(0xffecfeff),
          const Color(0xffa5f3fc),
          const Color(0xff0891b2),
          Icons.assignment_outlined,
        );
      }
    }();

    final statusText = switch (status) {
      'done' => 'Selesai',
      'in_progress' => 'Sedang Dikerjakan',
      _ => 'Belum Dikerjakan',
    };

    final statusColor = switch (status) {
      'done' => forest,
      'in_progress' => const Color(0xff0284c7),
      _ => amber,
    };

    return _SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Baris 1: Tag Alur Dinamis & Status
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 8,
                  vertical: 3.5,
                ),
                decoration: BoxDecoration(
                  color: tagBg,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: tagBorder),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(tagIcon, size: 13, color: tagColor),
                    const SizedBox(width: 4),
                    Text(
                      tagText,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w900,
                        color: tagColor,
                        letterSpacing: 0.4,
                      ),
                    ),
                  ],
                ),
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: statusColor,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 5),
                  Text(
                    statusText,
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                      color: statusColor,
                    ),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 10),

          // Baris 2: Judul Tugas
          Text(
            title,
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w900,
              letterSpacing: -0.2,
              color: brandInk,
            ),
          ),
          if (description.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              description,
              style: const TextStyle(
                fontSize: 13,
                color: brandSlate,
                height: 1.35,
              ),
            ),
          ],
          const SizedBox(height: 8),

          // Baris 3: Chip Barcode SKU & Lokasi
          Row(
            children: [
              if (sku.isNotEmpty) ...[
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 7,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xfff8fafc),
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(color: const Color(0xffe2e8f0)),
                  ),
                  child: Text(
                    '║▌║ $sku',
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: brandInk,
                      letterSpacing: 0.3,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
              ],
              if (location.isNotEmpty) ...[
                const Icon(Icons.location_on_outlined, size: 14, color: muted),
                const SizedBox(width: 2),
                Text(
                  location,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: muted,
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 10),

          // Baris 4: Penanda Penugasan (Tanpa logo orang)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: isMine ? const Color(0xfff0fdf4) : const Color(0xfff8fafc),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color:
                    isMine ? const Color(0xff86efac) : const Color(0xffcbd5e1),
              ),
            ),
            child: Text(
              isMine
                  ? 'Tugas Khusus Anda (${s.staff.name})'
                  : 'Ditugaskan ke: $assigneeName',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color:
                    isMine ? const Color(0xff166534) : const Color(0xff334155),
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(height: 14),

          // Baris 5: Tombol Aksi Detail & Langsung Kerjakan (Putaway / Dispatch)
          if (status != 'done')
            Row(
              children: [
                Expanded(
                  flex: 2,
                  child: _PillButton(
                    label: 'Detail',
                    icon: Icons.visibility_outlined,
                    outlined: true,
                    onPressed: () => _showDbTaskDetailSheet(context, task),
                  ),
                ),
              ],
            )
          else
            _PillButton(
              label: 'Detail Tugas',
              icon: Icons.visibility_outlined,
              onPressed: () => _showDbTaskDetailSheet(context, task),
            ),
          if (status == 'done') ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.symmetric(vertical: 8),
              alignment: Alignment.center,
              child: const Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(Icons.check_circle, size: 16, color: forest),
                  SizedBox(width: 6),
                  Text(
                    'Tugas Selesai',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: forest,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

// -----------------------------------------------------------------------------
// Inbound Shipment Card & Inspection Dialog (Tugas Dok Menunggu)
// -----------------------------------------------------------------------------

class _InboundShipmentCard extends StatelessWidget {
  final InboundShipmentModel shipment;
  const _InboundShipmentCard({required this.shipment});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final myName = s.staff.name.trim();
    final assigned = shipment.assignedStaff.trim();
    final isAssignedToMe =
        assigned.isNotEmpty &&
        (assigned.toLowerCase() == myName.toLowerCase() ||
            myName.toLowerCase().contains(assigned.toLowerCase()) ||
            assigned.toLowerCase().contains(myName.toLowerCase()));
    final isAssignedToAll =
        assigned.isEmpty ||
        assigned.toLowerCase().contains('semua') ||
        assigned.toLowerCase() == 'staf dok' ||
        assigned.toLowerCase() == 'staf lapangan';

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color:
              isAssignedToMe
                  ? const Color(0xff86efac)
                  : const Color(0xffbfe5dc),
          width: isAssignedToMe ? 1.5 : 1.2,
        ),
        boxShadow: brandCardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: const Color(0xffecfeff),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xffa5f3fc)),
                ),
                child: const Text(
                  'INBOUND',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xff0891b2),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  shipment.inboundNumber,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: brandInk,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xffecfeff),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'ARRIVED',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xff0891b2),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            shipment.supplierName,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: brandInk,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(Icons.meeting_room_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                'Dok ${shipment.dock}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: brand,
                ),
              ),
              const SizedBox(width: 12),
              const Icon(Icons.description_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                'PO: ${shipment.poNumber ?? '-'}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: muted,
                ),
              ),
              const SizedBox(width: 12),
              const Icon(Icons.inventory_2_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                '${formatNumber(shipment.units)} unit',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: muted,
                ),
              ),
            ],
          ),
          if (shipment.carrier != null && shipment.carrier!.isNotEmpty) ...[
            const SizedBox(height: 4),
            Row(
              children: [
                const Icon(
                  Icons.local_shipping_outlined,
                  size: 14,
                  color: muted,
                ),
                const SizedBox(width: 4),
                Text(
                  shipment.carrier!,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: muted,
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 10),
          // Penanda Penugasan Staf (Tanpa logo orang)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color:
                  isAssignedToMe
                      ? const Color(0xfff0fdf4)
                      : isAssignedToAll
                      ? const Color(0xfff8fafc)
                      : const Color(0xfffffbeb),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color:
                    isAssignedToMe
                        ? const Color(0xff86efac)
                        : isAssignedToAll
                        ? const Color(0xffcbd5e1)
                        : const Color(0xfffde68a),
              ),
            ),
            child: Text(
              isAssignedToMe
                  ? 'Tugas Khusus Anda ($assigned)'
                  : isAssignedToAll
                  ? 'Terbuka untuk Semua Staf Dok'
                  : 'Ditugaskan ke: $assigned',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color:
                    isAssignedToMe
                        ? const Color(0xff166534)
                        : isAssignedToAll
                        ? const Color(0xff334155)
                        : const Color(0xff92400e),
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                flex: 2,
                child: _PillButton(
                  label: 'Detail',
                  icon: Icons.visibility_outlined,
                  outlined: true,
                  onPressed:
                      () => _showInboundTaskDetailSheet(context, shipment),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 3,
                child: _PillButton(
                  label: 'Kerjakan',
                  icon: Icons.qr_code_scanner,
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => PutawayWorkScreen(shipment: shipment),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _InboundItemTaskCard extends StatelessWidget {
  final InboundShipmentModel shipment;
  final InboundShipmentItemModel item;
  final String? subCode;

  const _InboundItemTaskCard({
    required this.shipment,
    required this.item,
    this.subCode,
  });

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final myName = s.staff.name.trim();
    final assigned = (item.assignedStaff ?? shipment.assignedStaff).trim();
    final isAssignedToMe =
        assigned.isNotEmpty &&
        (assigned.toLowerCase() == myName.toLowerCase() ||
            myName.toLowerCase().contains(assigned.toLowerCase()) ||
            assigned.toLowerCase().contains(myName.toLowerCase()));
    final isAssignedToAll =
        assigned.isEmpty ||
        assigned.toLowerCase().contains('semua') ||
        assigned.toLowerCase() == 'staf dok' ||
        assigned.toLowerCase() == 'staf lapangan';

    final displayCode = subCode ?? shipment.inboundNumber;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color:
              isAssignedToMe
                  ? const Color(0xff86efac)
                  : const Color(0xffbfe5dc),
          width: isAssignedToMe ? 1.5 : 1.2,
        ),
        boxShadow: brandCardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: const Color(0xffecfeff),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xffa5f3fc)),
                ),
                child: const Text(
                  'INBOUND',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xff0891b2),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  displayCode,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: brandInk,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xffecfeff),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'ARRIVED',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xff0891b2),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            item.name.isNotEmpty ? item.name : item.sku,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: brandInk,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(Icons.meeting_room_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                'Dok ${shipment.dock}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: brand,
                ),
              ),
              const SizedBox(width: 12),
              const Icon(Icons.business_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Flexible(
                child: Text(
                  shipment.supplierName,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: muted,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xfff8fafc),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: const Color(0xffe2e8f0)),
                ),
                child: Text(
                  '║▌║ ${item.sku}',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: brandInk,
                    letterSpacing: 0.3,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              const Icon(Icons.inventory_2_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                '${formatNumber(item.orderedQty)} unit',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: brand,
                ),
              ),
              if (shipment.poNumber != null &&
                  shipment.poNumber!.isNotEmpty) ...[
                const SizedBox(width: 10),
                const Icon(Icons.description_outlined, size: 14, color: muted),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    'PO: ${shipment.poNumber}',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: muted,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 10),
          // Penanda Penugasan Staf (Tanpa logo orang)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color:
                  isAssignedToMe
                      ? const Color(0xfff0fdf4)
                      : isAssignedToAll
                      ? const Color(0xfff8fafc)
                      : const Color(0xfffffbeb),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color:
                    isAssignedToMe
                        ? const Color(0xff86efac)
                        : isAssignedToAll
                        ? const Color(0xffcbd5e1)
                        : const Color(0xfffde68a),
              ),
            ),
            child: Text(
              isAssignedToMe
                  ? 'Tugas Khusus Anda ($assigned)'
                  : isAssignedToAll
                  ? 'Terbuka untuk Semua Staf Dok'
                  : 'Ditugaskan ke: $assigned',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color:
                    isAssignedToMe
                        ? const Color(0xff166534)
                        : isAssignedToAll
                        ? const Color(0xff334155)
                        : const Color(0xff92400e),
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                flex: 2,
                child: _PillButton(
                  label: 'Detail',
                  icon: Icons.visibility_outlined,
                  outlined: true,
                  onPressed:
                      () => _showInboundTaskDetailSheet(
                        context,
                        shipment,
                        focusedItem: item,
                        subCode: displayCode,
                      ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 3,
                child: _PillButton(
                  label: 'Kerjakan',
                  icon: Icons.qr_code_scanner,
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => PutawayWorkScreen(
                          shipment: shipment,
                          focusedItem: item,
                          subCode: displayCode,
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _OutboundShipmentCard extends StatelessWidget {
  final OutboundShipmentModel shipment;
  const _OutboundShipmentCard({required this.shipment});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final myName = s.staff.name.trim();
    final assigned = shipment.assignedStaff.trim();
    final isAssignedToMe =
        assigned.isNotEmpty &&
        (assigned.toLowerCase() == myName.toLowerCase() ||
            myName.toLowerCase().contains(assigned.toLowerCase()) ||
            assigned.toLowerCase().contains(myName.toLowerCase()));
    final isAssignedToAll =
        assigned.isEmpty ||
        assigned.toLowerCase().contains('semua') ||
        assigned.toLowerCase() == 'staf dok' ||
        assigned.toLowerCase() == 'staf lapangan';

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color:
              isAssignedToMe
                  ? const Color(0xfff59e0b)
                  : const Color(0xfffed7aa),
          width: isAssignedToMe ? 1.5 : 1.2,
        ),
        boxShadow: brandCardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: const Color(0xfffffbeb),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xfffde68a)),
                ),
                child: const Text(
                  'OUTBOUND',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xffb45309),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  shipment.outboundNumber,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: brandInk,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xfffff7ed),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'READY',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xffc2410c),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            shipment.destination,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: brandInk,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(Icons.meeting_room_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                'Dok ${shipment.dock}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: Color(0xffb45309),
                ),
              ),
              const SizedBox(width: 12),
              const Icon(Icons.description_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                'DO/Ref: ${shipment.reference ?? '-'}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: muted,
                ),
              ),
              const SizedBox(width: 12),
              const Icon(Icons.inventory_2_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                '${formatNumber(shipment.units)} unit',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: muted,
                ),
              ),
            ],
          ),
          if (shipment.carrier != null && shipment.carrier!.isNotEmpty) ...[
            const SizedBox(height: 4),
            Row(
              children: [
                const Icon(
                  Icons.local_shipping_outlined,
                  size: 14,
                  color: muted,
                ),
                const SizedBox(width: 4),
                Text(
                  shipment.carrier!,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: muted,
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 10),
          // Penanda Penugasan Staf (Tanpa logo orang)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color:
                  isAssignedToMe
                      ? const Color(0xfff0fdf4)
                      : isAssignedToAll
                      ? const Color(0xfff8fafc)
                      : const Color(0xfffffbeb),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color:
                    isAssignedToMe
                        ? const Color(0xff86efac)
                        : isAssignedToAll
                        ? const Color(0xffcbd5e1)
                        : const Color(0xfffde68a),
              ),
            ),
            child: Text(
              isAssignedToMe
                  ? 'Tugas Khusus Anda ($assigned)'
                  : isAssignedToAll
                  ? 'Terbuka untuk Semua Staf Dok'
                  : 'Ditugaskan ke: $assigned',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color:
                    isAssignedToMe
                        ? const Color(0xff166534)
                        : isAssignedToAll
                        ? const Color(0xff334155)
                        : const Color(0xff92400e),
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                flex: 2,
                child: _PillButton(
                  label: 'Detail',
                  icon: Icons.visibility_outlined,
                  outlined: true,
                  onPressed:
                      () => _showOutboundTaskDetailSheet(context, shipment),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 3,
                child: _PillButton(
                  label: 'Kerjakan Dispatch',
                  icon: Icons.qr_code_scanner,
                  onPressed: () {
                    final firstSku =
                        shipment.items.isNotEmpty
                            ? shipment.items.first.sku
                            : '';
                    final firstRack =
                        shipment.items.isNotEmpty
                            ? shipment.items.first.rack
                            : 'A-01';
                    final firstQty =
                        shipment.items.isNotEmpty
                            ? shipment.items.first.orderedQty
                            : 1;
                    s.openScanner(
                      firstSku,
                      mode: ScanMode.dispatch,
                      taskTitle: 'Picking Dok ${shipment.outboundNumber}',
                      outboundShipmentId: shipment.id,
                      rack: firstRack,
                      quantity: firstQty > 0 ? firstQty : 1,
                    );
                  },
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _OutboundItemTaskCard extends StatelessWidget {
  final OutboundShipmentModel shipment;
  final OutboundShipmentItemModel item;
  final String? subCode;

  const _OutboundItemTaskCard({
    required this.shipment,
    required this.item,
    this.subCode,
  });

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final myName = s.staff.name.trim();
    final assigned = shipment.assignedStaff.trim();
    final isAssignedToMe =
        assigned.isNotEmpty &&
        (assigned.toLowerCase() == myName.toLowerCase() ||
            myName.toLowerCase().contains(assigned.toLowerCase()) ||
            assigned.toLowerCase().contains(myName.toLowerCase()));
    final isAssignedToAll =
        assigned.isEmpty ||
        assigned.toLowerCase().contains('semua') ||
        assigned.toLowerCase() == 'staf dok' ||
        assigned.toLowerCase() == 'staf lapangan';

    final displayCode = subCode ?? shipment.outboundNumber;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color:
              isAssignedToMe
                  ? const Color(0xfff59e0b)
                  : const Color(0xfffed7aa),
          width: isAssignedToMe ? 1.5 : 1.2,
        ),
        boxShadow: brandCardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: const Color(0xfffffbeb),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xfffde68a)),
                ),
                child: const Text(
                  'OUTBOUND',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xffb45309),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  displayCode,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: brandInk,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xfffff7ed),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'READY',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.5,
                    color: Color(0xffc2410c),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            item.name.isNotEmpty ? item.name : item.sku,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: brandInk,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(Icons.meeting_room_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                'Dok ${shipment.dock}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: Color(0xffb45309),
                ),
              ),
              const SizedBox(width: 12),
              const Icon(Icons.send_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Flexible(
                child: Text(
                  shipment.destination,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: muted,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: const Color(0xfff8fafc),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: const Color(0xffe2e8f0)),
                ),
                child: Text(
                  '║▌║ ${item.sku}',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: brandInk,
                    letterSpacing: 0.3,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              const Icon(Icons.location_on_outlined, size: 14, color: muted),
              const SizedBox(width: 2),
              Text(
                item.rack.isNotEmpty ? item.rack : 'A-01',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: brand,
                ),
              ),
              const SizedBox(width: 10),
              const Icon(Icons.inventory_2_outlined, size: 14, color: muted),
              const SizedBox(width: 4),
              Text(
                '${formatNumber(item.orderedQty)} unit',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: Color(0xffb45309),
                ),
              ),
              if (shipment.reference != null &&
                  shipment.reference!.isNotEmpty) ...[
                const SizedBox(width: 10),
                const Icon(Icons.description_outlined, size: 14, color: muted),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    'Ref: ${shipment.reference}',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: muted,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 10),
          // Penanda Penugasan Staf
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color:
                  isAssignedToMe
                      ? const Color(0xfff0fdf4)
                      : isAssignedToAll
                      ? const Color(0xfff8fafc)
                      : const Color(0xfffffbeb),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color:
                    isAssignedToMe
                        ? const Color(0xff86efac)
                        : isAssignedToAll
                        ? const Color(0xffcbd5e1)
                        : const Color(0xfffde68a),
              ),
            ),
            child: Text(
              isAssignedToMe
                  ? 'Tugas Khusus Anda ($assigned)'
                  : isAssignedToAll
                  ? 'Terbuka untuk Semua Staf Dok'
                  : 'Ditugaskan ke: $assigned',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color:
                    isAssignedToMe
                        ? const Color(0xff166534)
                        : isAssignedToAll
                        ? const Color(0xff334155)
                        : const Color(0xff92400e),
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                flex: 2,
                child: _PillButton(
                  label: 'Detail',
                  icon: Icons.visibility_outlined,
                  outlined: true,
                  onPressed:
                      () => _showOutboundTaskDetailSheet(
                        context,
                        shipment,
                        focusedItem: item,
                        subCode: displayCode,
                      ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 3,
                child: _PillButton(
                  label: 'Kerjakan Dispatch',
                  icon: Icons.qr_code_scanner,
                  onPressed: () {
                    s.openScanner(
                      item.sku,
                      mode: ScanMode.dispatch,
                      taskTitle: 'Picking ${item.name} ($displayCode)',
                      outboundShipmentId: shipment.id,
                      rack: item.rack.isNotEmpty ? item.rack : 'A-01',
                      quantity: item.orderedQty > 0 ? item.orderedQty : 1,
                    );
                  },
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

// -----------------------------------------------------------------------------
// Helper Detail Bottom Sheets & Components (Tugas, Produk & Dokumen)
// -----------------------------------------------------------------------------

void _showInboundTaskDetailSheet(
  BuildContext context,
  InboundShipmentModel shipment, {
  InboundShipmentItemModel? focusedItem,
  String? subCode,
}) {
  final s = context.read<WarehouseState>();
  final assigned =
      shipment.assignedStaff.trim().isEmpty
          ? 'Semua Staf'
          : shipment.assignedStaff.trim();
  final isAssignedToMe =
      assigned.toLowerCase() == s.staff.name.trim().toLowerCase();
  final isAssignedToAll =
      assigned.toLowerCase() == 'semua staf' ||
      assigned.toLowerCase() == 'staff' ||
      assigned.isEmpty;

  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    barrierColor: const Color(0x770c170b),
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (ctx) {
      return DraggableScrollableSheet(
        initialChildSize: 0.78,
        minChildSize: 0.5,
        maxChildSize: 0.95,
        expand: false,
        builder: (context, scrollController) {
          return Column(
            children: [
              Center(
                child: Container(
                  margin: const EdgeInsets.only(top: 12, bottom: 8),
                  width: 44,
                  height: 5,
                  decoration: BoxDecoration(
                    color: Colors.black12,
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xffecfeff),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.inventory_2_outlined,
                        color: Color(0xff0891b2),
                        size: 22,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Detail Tugas: ${subCode ?? shipment.inboundNumber}',
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: brandInk,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Supplier: ${shipment.supplierName}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: brandSlate,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, color: brandSlate),
                      onPressed: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
              ),
              const Divider(height: 1, color: line),
              Expanded(
                child: ListView(
                  controller: scrollController,
                  padding: const EdgeInsets.all(20),
                  children: [
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xfff8fafc),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xffe2e8f0)),
                      ),
                      child: Column(
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              _MetaCol(
                                label: 'NO. PO',
                                value: shipment.poNumber ?? '-',
                              ),
                              _MetaCol(
                                label: 'DOK BONGKAR',
                                value: shipment.dock,
                              ),
                              _MetaCol(
                                label: 'TOTAL UNIT',
                                value: '${formatNumber(shipment.units)} Unit',
                              ),
                            ],
                          ),
                          const Divider(height: 18, color: Color(0xffe2e8f0)),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              _MetaCol(
                                label: 'ARMADA / CARRIER',
                                value:
                                    shipment.carrier?.isNotEmpty == true
                                        ? shipment.carrier!
                                        : 'Reguler',
                              ),
                              _MetaCol(
                                label: 'WAKTU DATANG',
                                value: _formatArrivalTime(
                                  shipment.arrivedAt,
                                  '${shipment.scheduledDate} ${shipment.scheduledTime}',
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color:
                            isAssignedToMe
                                ? const Color(0xfff0fdf4)
                                : isAssignedToAll
                                ? const Color(0xfff8fafc)
                                : const Color(0xfffffbeb),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color:
                              isAssignedToMe
                                  ? const Color(0xff86efac)
                                  : isAssignedToAll
                                  ? const Color(0xffcbd5e1)
                                  : const Color(0xfffde68a),
                        ),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              isAssignedToMe
                                  ? 'Tugas Khusus Anda ($assigned)'
                                  : isAssignedToAll
                                  ? 'Terbuka untuk Semua Staf Dok'
                                  : 'Ditugaskan ke: $assigned',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color:
                                    isAssignedToMe
                                        ? const Color(0xff166534)
                                        : isAssignedToAll
                                        ? const Color(0xff334155)
                                        : const Color(0xff92400e),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    Row(
                      children: [
                        const Icon(
                          Icons.category_outlined,
                          size: 16,
                          color: brandInk,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          'Rincian Produk (${shipment.items.length} Item)',
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                            color: brandInk,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (shipment.items.isEmpty)
                      const Text(
                        'Belum ada item produk terdaftar.',
                        style: TextStyle(color: muted, fontSize: 12),
                      )
                    else
                      for (final it in shipment.items) ...[
                        _InboundItemDetailCard(item: it, state: s),
                        const SizedBox(height: 10),
                      ],
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: const BoxDecoration(
                  color: Colors.white,
                  border: Border(top: BorderSide(color: line)),
                ),
                child: SafeArea(
                  top: false,
                  child: _PillButton(
                    label: 'Kerjakan',
                    icon: Icons.qr_code_scanner,
                    onPressed: () {
                      Navigator.pop(ctx);
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => PutawayWorkScreen(
                            shipment: shipment,
                            focusedItem: focusedItem,
                            subCode: subCode,
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ),
            ],
          );
        },
      );
    },
  );
}

void _showOutboundTaskDetailSheet(
  BuildContext context,
  OutboundShipmentModel shipment, {
  OutboundShipmentItemModel? focusedItem,
  String? subCode,
}) {
  final s = context.read<WarehouseState>();
  final assigned =
      shipment.assignedStaff.trim().isEmpty
          ? 'Semua Staf'
          : shipment.assignedStaff.trim();
  final isAssignedToMe =
      assigned.toLowerCase() == s.staff.name.trim().toLowerCase();
  final isAssignedToAll =
      assigned.toLowerCase() == 'semua staf' ||
      assigned.toLowerCase() == 'staff' ||
      assigned.isEmpty;

  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    barrierColor: const Color(0x770c170b),
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (ctx) {
      return DraggableScrollableSheet(
        initialChildSize: 0.78,
        minChildSize: 0.5,
        maxChildSize: 0.95,
        expand: false,
        builder: (context, scrollController) {
          return Column(
            children: [
              Center(
                child: Container(
                  margin: const EdgeInsets.only(top: 12, bottom: 8),
                  width: 44,
                  height: 5,
                  decoration: BoxDecoration(
                    color: Colors.black12,
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xfffef3c7),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.outbox_rounded,
                        color: Color(0xffd97706),
                        size: 22,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Detail Outbound: ${subCode ?? shipment.outboundNumber}',
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: brandInk,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Tujuan: ${shipment.destination}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: brandSlate,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, color: brandSlate),
                      onPressed: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
              ),
              const Divider(height: 1, color: line),
              Expanded(
                child: ListView(
                  controller: scrollController,
                  padding: const EdgeInsets.all(20),
                  children: [
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xfff8fafc),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xffe2e8f0)),
                      ),
                      child: Column(
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              _MetaCol(
                                label: 'REF / DO',
                                value: shipment.reference ?? '-',
                              ),
                              _MetaCol(
                                label: 'DOK MUAT',
                                value: 'Dok ${shipment.dock}',
                              ),
                              _MetaCol(
                                label: 'TOTAL UNIT',
                                value: '${formatNumber(shipment.units)} Unit',
                              ),
                            ],
                          ),
                          const Divider(height: 18, color: Color(0xffe2e8f0)),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              _MetaCol(
                                label: 'ARMADA',
                                value:
                                    shipment.carrier?.isNotEmpty == true
                                        ? shipment.carrier!
                                        : 'Logistik Internal',
                              ),
                              _MetaCol(
                                label: 'WAKTU DATANG',
                                value: _formatArrivalTime(
                                  shipment.arrivedAt,
                                  '${shipment.scheduledDate} ${shipment.scheduledTime}',
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color:
                            isAssignedToMe
                                ? const Color(0xfff0fdf4)
                                : isAssignedToAll
                                ? const Color(0xfff8fafc)
                                : const Color(0xfffffbeb),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color:
                              isAssignedToMe
                                  ? const Color(0xff86efac)
                                  : isAssignedToAll
                                  ? const Color(0xffcbd5e1)
                                  : const Color(0xfffde68a),
                        ),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              isAssignedToMe
                                  ? 'Tugas Khusus Anda ($assigned)'
                                  : isAssignedToAll
                                  ? 'Terbuka untuk Semua Staf Dok'
                                  : 'Ditugaskan ke: $assigned',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color:
                                    isAssignedToMe
                                        ? const Color(0xff166534)
                                        : isAssignedToAll
                                        ? const Color(0xff334155)
                                        : const Color(0xff92400e),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    Row(
                      children: [
                        const Icon(
                          Icons.category_outlined,
                          size: 16,
                          color: brandInk,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          'Barang yang Harus Diambil (${shipment.items.length} Item)',
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                            color: brandInk,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (shipment.items.isEmpty)
                      const Text(
                        'Belum ada item produk terdaftar.',
                        style: TextStyle(color: muted, fontSize: 12),
                      )
                    else
                      for (final it in shipment.items) ...[
                        _OutboundItemDetailCard(item: it, state: s),
                        const SizedBox(height: 10),
                      ],
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: const BoxDecoration(
                  color: Colors.white,
                  border: Border(top: BorderSide(color: line)),
                ),
                child: SafeArea(
                  top: false,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      _PillButton(
                        label: 'Kirim Laporan Picking ke Manager',
                        icon: Icons.check_circle_outline,
                        onPressed: () async {
                          Navigator.pop(ctx);
                          final itemsToSubmit =
                              shipment.items.map((it) {
                                final ful =
                                    it.fulfilledQty > 0
                                        ? it.fulfilledQty
                                        : it.orderedQty;
                                final bcs =
                                    it.barcodes.isNotEmpty
                                        ? it.barcodes
                                        : List.generate(
                                          ful,
                                          (i) =>
                                              '${it.sku}-${(i + 1).toString().padLeft(3, '0')}',
                                        );
                                return OutboundShipmentItemModel(
                                  id: it.id,
                                  productId: it.productId,
                                  sku: it.sku,
                                  name: it.name,
                                  rack: it.rack,
                                  orderedQty: it.orderedQty,
                                  fulfilledQty: ful,
                                  damagedQty: it.damagedQty,
                                  barcodes: bcs,
                                  notes: it.notes,
                                );
                              }).toList();

                          final res = await s.submitOutboundInspection(
                            shipmentId: shipment.id,
                            items: itemsToSubmit,
                            notes:
                                'Pengambilan barang selesai oleh ${s.staff.name}',
                          );

                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  res['message'] ??
                                      'Laporan picking berhasil dikirim',
                                ),
                                backgroundColor:
                                    res['success'] == true ? forest : danger,
                              ),
                            );
                          }
                        },
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size(double.infinity, 48),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                          side: const BorderSide(color: brand, width: 1.5),
                        ),
                        icon: const Icon(
                          Icons.qr_code_scanner,
                          color: brand,
                          size: 20,
                        ),
                        label: Text(
                          focusedItem != null
                              ? 'Kerjakan Dispatch (${focusedItem.name})'
                              : 'Kerjakan Dispatch (Scan QR)',
                          style: const TextStyle(
                            color: brand,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        onPressed: () {
                          Navigator.pop(ctx);
                          final targetItem =
                              focusedItem ??
                              (shipment.items.isNotEmpty
                                  ? shipment.items.first
                                  : null);
                          final firstSku = targetItem?.sku ?? '';
                          final firstRack =
                              (targetItem != null && targetItem.rack.isNotEmpty)
                                  ? targetItem.rack
                                  : 'A-01';
                          final firstQty =
                              (targetItem != null && targetItem.orderedQty > 0)
                                  ? targetItem.orderedQty
                                  : 1;
                          final code = subCode ?? shipment.outboundNumber;
                          s.openScanner(
                            firstSku,
                            mode: ScanMode.dispatch,
                            taskTitle:
                                targetItem != null
                                    ? 'Picking ${targetItem.name} ($code)'
                                    : 'Picking Dok $code',
                            outboundShipmentId: shipment.id,
                            rack: firstRack,
                            quantity: firstQty > 0 ? firstQty : 1,
                          );
                        },
                      ),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      );
    },
  );
}

class _OutboundItemDetailCard extends StatelessWidget {
  final OutboundShipmentItemModel item;
  final WarehouseState state;
  const _OutboundItemDetailCard({required this.item, required this.state});

  @override
  Widget build(BuildContext context) {
    StockItem? product;
    try {
      product = state.items.firstWhere(
        (p) => p.sku.toLowerCase() == item.sku.toLowerCase(),
      );
    } catch (_) {}

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xffe2e8f0)),
      ),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: const Color(0xfffff7ed),
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Icon(
              Icons.inventory_2_outlined,
              color: Color(0xffc2410c),
              size: 22,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.name,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: brandInk,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xfff8fafc),
                        borderRadius: BorderRadius.circular(4),
                        border: Border.all(color: const Color(0xffe2e8f0)),
                      ),
                      child: Text(
                        '║▌║ ${item.sku}',
                        style: const TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: brandInk,
                          letterSpacing: 0.4,
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      '• 📍 Rak: ${item.rack}',
                      style: const TextStyle(
                        fontSize: 11,
                        color: muted,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                formatNumber(item.orderedQty),
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                  color: Color(0xffc2410c),
                ),
              ),
              Text(
                product?.unit ?? 'Unit',
                style: const TextStyle(
                  fontSize: 10,
                  color: muted,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

void _showDbTaskDetailSheet(BuildContext context, Map<String, dynamic> task) {
  final s = context.read<WarehouseState>();
  final taskId =
      task['id'] is num
          ? (task['id'] as num).toInt()
          : int.tryParse(task['id'].toString()) ?? 0;
  final isMine = task['current_assignee_id'] == s.staff.id;
  final status = (task['status'] ?? 'pending').toString().toLowerCase();
  final title = (task['title'] ?? 'Tugas Operasional').toString();
  final description = (task['description'] ?? '').toString();
  final location = (task['location_code'] ?? '').toString();
  final sku = (task['sku'] ?? '').toString();
  final assigneeName = (task['assignee_name'] ?? 'Staf Lain').toString();
  final targetMode = _resolveTaskScanMode(task);

  final stockItem = sku.isNotEmpty ? s.resolve(sku) : null;

  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    barrierColor: const Color(0x770c170b),
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
    ),
    builder: (ctx) {
      return DraggableScrollableSheet(
        initialChildSize: 0.72,
        minChildSize: 0.45,
        maxChildSize: 0.95,
        expand: false,
        builder: (context, scrollController) {
          return Column(
            children: [
              Center(
                child: Container(
                  margin: const EdgeInsets.only(top: 12, bottom: 8),
                  width: 44,
                  height: 5,
                  decoration: BoxDecoration(
                    color: Colors.black12,
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xfff0fdf4),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(
                        Icons.assignment_outlined,
                        color: forest,
                        size: 22,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: brandInk,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            isMine ? 'Tugas Anda' : 'PIC: $assigneeName',
                            style: const TextStyle(
                              fontSize: 12,
                              color: brandSlate,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, color: brandSlate),
                      onPressed: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
              ),
              const Divider(height: 1, color: line),
              Expanded(
                child: ListView(
                  controller: scrollController,
                  padding: const EdgeInsets.all(20),
                  children: [
                    if (description.isNotEmpty) ...[
                      const Text(
                        'DESKRIPSI TUGAS',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          color: muted,
                          letterSpacing: 0.5,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        description,
                        style: const TextStyle(
                          fontSize: 14,
                          color: brandInk,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xfff8fafc),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xffe2e8f0)),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          _MetaCol(
                            label: 'STATUS',
                            value:
                                status == 'done'
                                    ? 'Selesai'
                                    : status == 'in_progress'
                                    ? 'Sedang Dikerjakan'
                                    : 'Belum Dikerjakan',
                          ),
                          if (location.isNotEmpty)
                            _MetaCol(label: 'LOKASI RAK', value: location),
                          _MetaCol(
                            label: 'DITUGASKAN KE',
                            value:
                                isMine
                                    ? '${s.staff.name} (Anda)'
                                    : assigneeName,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Text(
                      'DETAIL PRODUK TERKAIT',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: muted,
                        letterSpacing: 0.5,
                      ),
                    ),
                    const SizedBox(height: 10),
                    if (stockItem != null)
                      _ProductStockDetailCard(item: stockItem)
                    else if (sku.isNotEmpty)
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: line),
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.qr_code, size: 24, color: brand),
                            const SizedBox(width: 10),
                            Text(
                              'SKU Produk: $sku',
                              style: const TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 13,
                                color: brandInk,
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xfff8fafc),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: const Text(
                          'Tugas umum gudang (tidak terkait produk spesifik).',
                          style: TextStyle(color: muted, fontSize: 12),
                        ),
                      ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: const BoxDecoration(
                  color: Colors.white,
                  border: Border(top: BorderSide(color: line)),
                ),
                child: SafeArea(
                  top: false,
                  child:
                      status == 'done'
                          ? const Center(
                            child: Text(
                              '✓ Tugas ini telah selesai dikerjakan',
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                color: forest,
                              ),
                            ),
                          )
                          : isMine
                          ? _PillButton(
                            label:
                                targetMode == ScanMode.putaway
                                    ? 'Kerjakan Putaway (Scan QR)'
                                    : (targetMode == ScanMode.dispatch
                                        ? 'Kerjakan Dispatch (Scan QR)'
                                        : (status == 'in_progress'
                                            ? 'Lanjut Kerjakan'
                                            : 'Kerjakan Sekarang')),
                            icon: Icons.qr_code_scanner,
                            onPressed: () async {
                              Navigator.pop(ctx);
                              if (status == 'pending') {
                                await s.updateTaskStatus(taskId, 'in_progress');
                              }
                              s.openScanner(
                                sku,
                                mode: targetMode,
                                taskTitle: title,
                                taskId: taskId,
                                rack: location.isNotEmpty ? location : null,
                              );
                            },
                          )
                          : _PillButton(
                            label:
                                targetMode == ScanMode.putaway
                                    ? 'Ambil Alih & Kerjakan Putaway'
                                    : (targetMode == ScanMode.dispatch
                                        ? 'Ambil Alih & Kerjakan Dispatch'
                                        : 'Ambil Alih & Kerjakan'),
                            icon: Icons.front_hand_outlined,
                            color: const Color(0xffb45309),
                            outlined: true,
                            onPressed: () async {
                              Navigator.pop(ctx);
                              final err = await s.takeOverTask(taskId);
                              if (err == null) {
                                await s.updateTaskStatus(taskId, 'in_progress');
                                s.openScanner(
                                  sku,
                                  mode: targetMode,
                                  taskTitle: title,
                                  taskId: taskId,
                                  rack: location.isNotEmpty ? location : null,
                                );
                              }
                            },
                          ),
                ),
              ),
            ],
          );
        },
      );
    },
  );
}

String _formatArrivalTime(String? arrivedAt, String fallback) {
  if (arrivedAt == null || arrivedAt.trim().isEmpty) return fallback;
  final parsed = DateTime.tryParse(arrivedAt.trim());
  if (parsed == null) {
    return arrivedAt.length >= 16 ? arrivedAt.substring(0, 16) : arrivedAt;
  }
  final local = parsed.toLocal();
  final y = local.year.toString().padLeft(4, '0');
  final m = local.month.toString().padLeft(2, '0');
  final d = local.day.toString().padLeft(2, '0');
  final hh = local.hour.toString().padLeft(2, '0');
  final mm = local.minute.toString().padLeft(2, '0');
  return '$y-$m-$d $hh:$mm';
}

class _MetaCol extends StatelessWidget {
  final String label, value;
  const _MetaCol({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            fontSize: 10,
            fontWeight: FontWeight.w800,
            color: muted,
            letterSpacing: 0.4,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          value,
          style: const TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w800,
            color: brandInk,
          ),
        ),
      ],
    );
  }
}

class _InboundItemDetailCard extends StatelessWidget {
  final InboundShipmentItemModel item;
  final WarehouseState state;
  const _InboundItemDetailCard({required this.item, required this.state});

  @override
  Widget build(BuildContext context) {
    final product = state.resolve(item.sku);
    final rawImg = (item.imageUrl != null && item.imageUrl!.isNotEmpty)
        ? item.imageUrl
        : product?.imageUrl;
    final isDone =
        (item.acceptedQty + item.damagedQty) >= item.orderedQty ||
        item.acceptedQty > 0 ||
        item.barcodes.isNotEmpty;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: () => _showInboundProductDetailSheet(context, item, product),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: isDone ? const Color(0xff86efac) : const Color(0xffe2e8f0),
            ),
          ),
          child: Row(
            children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: isDone ? const Color(0xfff0fdf4) : const Color(0xfff1f5f9),
              borderRadius: BorderRadius.circular(10),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: _buildProductImage(
                rawImg,
                fallback: Icon(
                  isDone
                      ? Icons.check_circle_outline_rounded
                      : Icons.inventory_2_outlined,
                  color: isDone ? const Color(0xff16a34a) : brandSlate,
                  size: 22,
                ),
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.name.isNotEmpty
                      ? item.name
                      : (product?.name ?? item.sku),
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: brandInk,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                const SizedBox(height: 3),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xfff8fafc),
                        borderRadius: BorderRadius.circular(4),
                        border: Border.all(color: const Color(0xffe2e8f0)),
                      ),
                      child: Text(
                        '║▌║ ${item.sku}',
                        style: const TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: brandInk,
                          letterSpacing: 0.4,
                        ),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color:
                            isDone
                                ? const Color(0xfff0fdf4)
                                : const Color(0xfffffbeb),
                        borderRadius: BorderRadius.circular(4),
                        border: Border.all(
                          color:
                              isDone
                                  ? const Color(0xff86efac)
                                  : const Color(0xfffde68a),
                        ),
                      ),
                      child: Text(
                        isDone ? '✓ Selesai (${item.acceptedQty})' : 'Pending',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color:
                              isDone
                                  ? const Color(0xff166534)
                                  : const Color(0xff92400e),
                        ),
                      ),
                    ),
                    if (product?.rack != null && product!.rack.isNotEmpty)
                      Text(
                        '• ${product.rack}',
                        style: const TextStyle(
                          fontSize: 11,
                          color: muted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                formatNumber(item.orderedQty),
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                  color: brand,
                ),
              ),
              Text(
                product?.unit ?? 'Unit',
                style: const TextStyle(
                  fontSize: 10,
                  color: muted,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ],
      ),
        ),
      ),
    );
  }
}

void _showInboundProductDetailSheet(
  BuildContext context,
  InboundShipmentItemModel item,
  StockItem? product,
) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
    ),
    builder: (ctx) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: const Color(0xffcbd5e1),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Container(
                  width: 56,
                  height: 56,
                  decoration: BoxDecoration(
                    color: const Color(0xfff1f5f9),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xffe2e8f0)),
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(11),
                    child: _buildProductImage(
                      (item.imageUrl != null && item.imageUrl!.isNotEmpty)
                          ? item.imageUrl
                          : product?.imageUrl,
                      fallback: const Icon(
                        Icons.inventory_2_outlined,
                        color: muted,
                        size: 26,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.name,
                        style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: brandInk,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'SKU: ${item.sku}${product != null ? ' • ${product.category}' : ''}',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: muted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                _DetailInfoChip(label: 'Target', value: '${formatNumber(item.orderedQty)} ${product?.unit ?? 'Unit'}'),
                _DetailInfoChip(label: 'Diterima', value: '${formatNumber(item.acceptedQty)} ${product?.unit ?? 'Unit'}'),
                _DetailInfoChip(label: 'Rusak', value: '${formatNumber(item.damagedQty)} ${product?.unit ?? 'Unit'}'),
                const _DetailInfoChip(label: 'Rak', value: '-'),
              ],
            ),
            if (item.barcodes.isNotEmpty) ...[
              const SizedBox(height: 14),
              const Text(
                'Barcode Terpindai',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: brandInk),
              ),
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: item.barcodes
                    .map(
                      (b) => Chip(
                        label: Text(b, style: const TextStyle(fontSize: 11, fontFamily: 'monospace')),
                        visualDensity: VisualDensity.compact,
                      ),
                    )
                    .toList(),
              ),
            ],
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Tutup'),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _DetailInfoChip extends StatelessWidget {
  final String label;
  final String value;
  const _DetailInfoChip({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xfff8fafc),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xffe2e8f0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(label, style: const TextStyle(fontSize: 10, color: muted, fontWeight: FontWeight.w600)),
          const SizedBox(height: 2),
          Text(value, style: const TextStyle(fontSize: 13, color: brandInk, fontWeight: FontWeight.w800)),
        ],
      ),
    );
  }
}

class _ProductStockDetailCard extends StatelessWidget {
  final StockItem item;
  const _ProductStockDetailCard({required this.item});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xffe2e8f0)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x06000000),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: const Color(0xfff1f5f9),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(
                  Icons.inventory_2_outlined,
                  color: brand,
                  size: 26,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.name,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: brandInk,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 3),
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xfff8fafc),
                            borderRadius: BorderRadius.circular(4),
                            border: Border.all(color: const Color(0xffe2e8f0)),
                          ),
                          child: Text(
                            '║▌║ ${item.sku}',
                            style: const TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w700,
                              color: brandInk,
                              letterSpacing: 0.4,
                            ),
                          ),
                        ),
                        if (item.category != null &&
                            item.category!.isNotEmpty) ...[
                          const SizedBox(width: 6),
                          Text(
                            '• ${item.category}',
                            style: const TextStyle(
                              fontSize: 11,
                              color: muted,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          const Divider(height: 1, color: Color(0xfff1f5f9)),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              _MetaCol(
                label: 'STOK GUDANG',
                value: '${formatNumber(item.quantity)} ${item.unit}',
              ),
              _MetaCol(
                label: 'BATAS MINIMUM',
                value: '${formatNumber(item.minimum)} ${item.unit}',
              ),
              _MetaCol(
                label: 'LOKASI RAK',
                value: item.rack.isNotEmpty ? item.rack : '-',
              ),
            ],
          ),
        ],
      ),
    );
  }
}
