import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/models.dart';
import '../state/warehouse_state.dart';
import '../widgets/ui.dart';
import '../core/app_theme.dart';
import '../widgets/language_switcher.dart';
import '../i18n/app_i18n.dart';
import 'stock_flows.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final s = context.watch<WarehouseState>();
    final p = s.staff;
    final hasShift =
        s.currentShift.isNotEmpty && s.currentShift != 'Belum ada jadwal shift';

    Widget field(String label, String value, {bool editable = false}) =>
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: brandSlate,
                ),
              ),
              const SizedBox(height: 6),
              Material(
                color: const Color(0xfff8fafc),
                borderRadius: BorderRadius.circular(16),
                child: InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap:
                      editable
                          ? () => flowSheet(context, const EditProfile())
                          : null,
                  child: Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 13,
                    ),
                    decoration: BoxDecoration(
                      border: Border.all(color: line),
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            value,
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: brandInk,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Icon(
                          editable ? Icons.edit_outlined : Icons.lock_outline,
                          size: 16,
                          color: editable ? brand : muted,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
        );

    final staffId =
        p.staffId.isNotEmpty
            ? p.staffId
            : (p.id != null ? 'STF-${p.id.toString().padLeft(3, '0')}' : '-');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Hero Card Profil
        Container(
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: mint,
            borderRadius: BorderRadius.circular(28),
          ),
          child: Column(
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  CircleAvatar(
                    radius: 28,
                    backgroundColor: Colors.white,
                    backgroundImage: (p.photo != null && p.photo!.startsWith('http'))
                        ? NetworkImage(p.photo!)
                        : null,
                    child: (p.photo != null && p.photo!.startsWith('http'))
                        ? null
                        : Text(
                            p.name
                                .split(RegExp(r'\s+'))
                                .where((n) => n.isNotEmpty)
                                .map((n) => n[0])
                                .take(2)
                                .join(),
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w800,
                              color: forest,
                            ),
                          ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          p.name,
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.6,
                            color: Colors.white,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'ID Staf: $staffId',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            letterSpacing: 0.4,
                            color: Colors.white.withAlpha(235),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          p.warehouse.isNotEmpty ? p.warehouse : 'Main Warehouse',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            letterSpacing: 0.5,
                            color: Colors.white.withAlpha(225),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  const LanguageSwitcher(),
                ],
              ),
              const SizedBox(height: 16),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: _ShiftCard(
                      context.t('profile.shift'),
                      s.currentShift,
                      Icons.schedule,
                      onTap: () => _showShiftScheduleSheet(context, s),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _ShiftCard(
                      context.t('profile.roleTeam'),
                      p.team.isNotEmpty
                          ? '${p.roleTitle.toUpperCase()} • ${p.team}'
                          : p.role.toUpperCase() == 'STAF'
                          ? '${p.roleTitle.toUpperCase()} • Tim Operasional'
                          : '${p.roleTitle.toUpperCase()} • Tim Gudang',
                      Icons.groups_outlined,
                      onTap: () => _showRoleTeamSheet(
                        context,
                        p.role,
                        p.roleTitle,
                        p.team,
                        p.roleDescription,
                        p.teamDescription,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),

        // Identitas Akun
        Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Identitas Akun',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.2,
                      color: brandInk,
                    ),
                  ),
                  TextButton.icon(
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    onPressed: () => flowSheet(context, const EditProfile()),
                    icon: const Icon(Icons.edit_outlined, size: 14),
                    label: const Text(
                      'Edit Profil',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              field('Nama Lengkap', p.name, editable: true),
              field('Email Staf', p.email),
              field(context.t('profile.staffId'), staffId),
              field(context.t('profile.role'), p.role.toUpperCase()),
            ],
          ),
        ),

        // Absensi & Jam Kerja
        Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Flexible(
                    child: Text(
                      context.t('profile.attendanceTitle'),
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -0.2,
                        color: inkColor(context),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Tag(
                    s.isCheckedIn
                        ? 'ACTIVE SHIFT'
                        : (!hasShift ? 'NO SHIFT' : 'OFF DUTY'),
                    color: s.isCheckedIn
                        ? forest
                        : (!hasShift ? muted : amber),
                    solid: true,
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (s.attendances.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  child: Center(
                    child: Text(
                      context.t('profile.noAttendance'),
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: muted,
                      ),
                    ),
                  ),
                )
              else
                ...s.attendances.take(5).map((log) {
                  final isCheckIn = log['type'] == 'check_in';
                  DateTime? dt;
                  if (log['scan_time'] != null) {
                    dt =
                        DateTime.tryParse(
                          log['scan_time'].toString(),
                        )?.toLocal();
                  }
                  final timeStr =
                      dt != null
                          ? '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')} ${clock(dt)}'
                          : 'Waktu tidak tersedia';
                  final c = isCheckIn ? forest : danger;

                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xfff8fafc),
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: const Color(0xffeef2f6)),
                    ),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(
                            color: c.withAlpha(25),
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            isCheckIn ? Icons.login : Icons.logout,
                            size: 16,
                            color: c,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isCheckIn
                                    ? 'Check-in Masuk'
                                    : 'Check-out Pulang',
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w800,
                                  color: brandInk,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                timeStr,
                                style: const TextStyle(
                                  fontSize: 11,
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
                }),
              const SizedBox(height: 4),
              SizedBox(
                width: double.infinity,
                child:
                    s.isCheckedIn
                        ? OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: danger,
                            side: const BorderSide(color: danger, width: 1.5),
                          ),
                          onPressed: () async {
                            final err = await s.checkOut();
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    err ?? 'Check-out berhasil dicatat',
                                  ),
                                  backgroundColor:
                                      err != null ? danger : forest,
                                ),
                              );
                            }
                          },
                          child: const Text('Check-out Sekarang'),
                        )
                        : FilledButton(
                          style: FilledButton.styleFrom(
                            disabledBackgroundColor: const Color(0xffe2e8f0),
                            disabledForegroundColor: const Color(0xff94a3b8),
                          ),
                          onPressed: hasShift
                              ? () async {
                                  final err = await s.checkIn();
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          err ?? 'Check-in berhasil dicatat',
                                        ),
                                        backgroundColor:
                                            err != null ? danger : forest,
                                      ),
                                    );
                                  }
                                }
                              : null,
                          child: Text(
                            hasShift
                                ? context.t('profile.checkInBtn')
                                : context.t('profile.noShift'),
                          ),
                        ),
              ),
            ],
          ),
        ),

        // Tampilan & Tema Aplikasi
        Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.t('profile.appearanceTitle'),
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.2,
                  color: inkColor(context),
                ),
              ),
              const SizedBox(height: 6),
              Text(
                context.t('profile.appearanceSubtitle'),
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: slateColor(context),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  for (final opt in [
                    ('light', context.t('profile.themeLight'), Icons.light_mode_outlined),
                    ('dark', context.t('profile.themeDark'), Icons.dark_mode_outlined),
                    ('system', context.t('profile.themeSystem'), Icons.brightness_auto_outlined),
                  ]) ...[
                    Expanded(
                      child: Padding(
                        padding: EdgeInsets.only(right: opt.$1 == 'system' ? 0 : 8),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(12),
                          onTap: () => s.setThemePreference(opt.$1),
                          child: Container(
                            constraints: const BoxConstraints(minHeight: 44),
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
                            decoration: BoxDecoration(
                              color: s.staff.themePreference == opt.$1
                                  ? (isDarkMode(context) ? darkBrand : brand)
                                  : elevatedColor(context),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: s.staff.themePreference == opt.$1
                                    ? (isDarkMode(context) ? darkBrand : brand)
                                    : borderColor(context),
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  opt.$3,
                                  size: 16,
                                  color: s.staff.themePreference == opt.$1
                                      ? Colors.white
                                      : slateColor(context),
                                ),
                                const SizedBox(width: 5),
                                Flexible(
                                  child: Text(
                                    opt.$2,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700,
                                      color: s.staff.themePreference == opt.$1
                                          ? Colors.white
                                          : inkColor(context),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(
                  context.t('profile.highContrast'),
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    color: inkColor(context),
                  ),
                ),
                value: p.highContrast,
                onChanged: (v) => s.setting('contrast', v),
              ),
            ],
          ),
        ),

        // Keluar Akun
        Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.t('profile.signOutTitle'),
                style: TextStyle(
                  color: inkColor(context),
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.2,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                context.t('profile.signOutDesc'),
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: slateColor(context),
                  height: 1.45,
                ),
              ),

              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: danger),
                  onPressed: () async {
                    final yes = await showModalBottomSheet<bool>(
                      context: context,
                      isScrollControlled: true,
                      useRootNavigator: true,
                      backgroundColor: Colors.transparent,
                      elevation: 0,
                      barrierColor: const Color(0x88000000),
                      builder: (c) => const _LogoutConfirmSheet(),
                    );
                    if (yes == true) {
                      s.logout();
                    }
                  },
                  child: Text(context.t('common.signOut')),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _ShiftCard extends StatelessWidget {
  final String title, value;
  final IconData icon;
  final VoidCallback? onTap;
  const _ShiftCard(this.title, this.value, this.icon, {this.onTap});

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onTap,
    borderRadius: BorderRadius.circular(16),
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: surfaceColor(context),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Row(
          children: [
            Icon(icon, size: 15, color: mint),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                title,
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: brandSlate,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Text(
          value,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w800,
            color: brandInk,
            height: 1.25,
          ),
        ),
      ],
    ),
    ),
  );
}

class _LogoutConfirmSheet extends StatelessWidget {
  const _LogoutConfirmSheet();

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).padding.bottom;
    return Align(
      alignment: Alignment.bottomCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 500),
        child: Stack(
          clipBehavior: Clip.none,
          alignment: Alignment.topCenter,
          children: [
            // 1. Karakter Staf 3D di belakang box putih, menyembul keluar ke atas
            Positioned(
              top: 0,
              child: IgnorePointer(
                child: SizedBox(
                  width: 270,
                  height: 270,
                  child: Image.asset(
                    'assets/images/logout_staff.png',
                    cacheWidth: 420,
                    fit: BoxFit.contain,
                  ),
                ),
              ),
            ),

            // 2. Box Putih Konten Modal
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(top: 150),
              padding: EdgeInsets.fromLTRB(24, 20, 24, 24 + bottomInset),
              decoration: const BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(32)),
                boxShadow: [
                  BoxShadow(
                    color: Color(0x1a000000),
                    blurRadius: 24,
                    offset: Offset(0, -6),
                  ),
                ],
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // Handle bar
                  Container(
                    width: 38,
                    height: 4,
                    margin: const EdgeInsets.only(bottom: 18),
                    decoration: BoxDecoration(
                      color: const Color(0xffcbd5e1),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                  const Text(
                    'Yakin Ingin Keluar?',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.3,
                      color: brandInk,
                    ),
                  ),
                  const SizedBox(height: 8),
                  const SizedBox(height: 24),
                  Row(
                    children: [
                      Expanded(
                        child: SizedBox(
                          height: 48,
                          child: OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: brandSlate,
                              side: const BorderSide(
                                color: Color(0xffcbd5e1),
                                width: 1.3,
                              ),
                              shape: const StadiumBorder(),
                            ),
                            onPressed: () => Navigator.pop(context, false),
                            child: const Text(
                              'Batal',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: SizedBox(
                          height: 48,
                          child: FilledButton(
                            style: FilledButton.styleFrom(
                              backgroundColor: danger,
                              foregroundColor: Colors.white,
                              shape: const StadiumBorder(),
                            ),
                            onPressed: () => Navigator.pop(context, true),
                            child: const Text(
                              'Ya, Keluar',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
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
      ),
    );
  }
}

class EditProfile extends StatefulWidget {
  const EditProfile({super.key});
  @override
  State<EditProfile> createState() => _EditProfileState();
}

class _EditProfileState extends State<EditProfile> {
  final form = GlobalKey<FormState>();
  late TextEditingController name;
  String? saveError;

  @override
  void initState() {
    super.initState();
    final staff = context.read<WarehouseState>().staff;
    name = TextEditingController(text: staff.name);
  }

  @override
  void dispose() {
    name.dispose();
    super.dispose();
  }

  bool isSaving = false;

  Future<void> save() async {
    if (!form.currentState!.validate() || isSaving) {
      return;
    }
    setState(() => isSaving = true);
    final state = context.read<WarehouseState>();
    final error = await state.updateStaff(name.text);
    if (!mounted) return;
    if (error != null) {
      setState(() {
        saveError = error;
        isSaving = false;
      });
      return;
    }
    FocusScope.of(context).unfocus();
    final messenger = ScaffoldMessenger.of(context);
    Navigator.pop(context);
    messenger.showSnackBar(
      const SnackBar(content: Text('Profil berhasil diperbarui di database.')),
    );
  }

  @override
  Widget build(BuildContext context) => FlowBody(
    title: 'Edit Profil Staf',
    subtitle: 'Perbarui nama staf Anda',
    children: [
      Form(
        key: form,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextFormField(
              controller: name,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.done,
              decoration: const InputDecoration(
                labelText: 'Nama Lengkap',
                prefixIcon: Icon(Icons.person_outline),
              ),
              validator:
                  (value) =>
                      value == null || value.trim().isEmpty
                          ? 'Masukkan nama lengkap.'
                          : null,
              onFieldSubmitted: (_) => save(),
            ),
            const SizedBox(height: 14),
            const Text(
              'Email staf, ID staf, dan jadwal shift dikelola langsung oleh manajer gudang.',
              style: TextStyle(fontSize: 12, color: muted, height: 1.4),
            ),
            if (saveError != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  saveError!,
                  style: const TextStyle(
                    color: danger,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            const SizedBox(height: 22),
            FilledButton(
              onPressed: save,
              child: const Text('Simpan Profil'),
            ),
            const SizedBox(height: 7),
            OutlinedButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Batal'),
            ),
          ],
        ),
      ),
    ],
  );
}

void _showRoleTeamSheet(
  BuildContext context,
  String role,
  String roleTitle,
  String team,
  String roleDescription,
  String teamDescription,
) {
  final isStaf = role.toUpperCase() == 'STAF';
  final displayRole = roleTitle.isNotEmpty ? roleTitle : role;
  showModalBottomSheet<void>(
    context: context,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        16,
        20,
        24 + MediaQuery.of(ctx).padding.bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: Colors.grey.shade300,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          const SizedBox(height: 16),
          const Text(
            'Detail Role & Tim',
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: brandInk,
            ),
          ),
          const SizedBox(height: 14),
          _detailRow('Peran / Role', displayRole.toUpperCase()),
          _detailRow(
            'Tanggung Jawab Role',
            roleDescription.isNotEmpty ? roleDescription : '-',
          ),
          _detailRow(
            'Tim / Divisi',
            team.isNotEmpty
                ? team
                : (isStaf ? 'Tim Operasional Gudang' : 'Tim Manajemen Gudang'),
          ),
          _detailRow(
            'Tanggung Jawab Tim',
            teamDescription.isNotEmpty ? teamDescription : '-',
          ),
        ],
      ),
    ),
  );
}

Widget _detailRow(String label, String value) => Padding(
  padding: const EdgeInsets.only(bottom: 10),
  child: Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      SizedBox(
        width: 115,
        child: Text(
          label,
          style: const TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
            color: brandSlate,
          ),
        ),
      ),
      Expanded(
        child: Text(
          value,
          style: const TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w700,
            color: brandInk,
          ),
        ),
      ),
    ],
  ),
);

void _showShiftScheduleSheet(BuildContext context, WarehouseState s) {
  final hasShift =
      s.currentShift.isNotEmpty && s.currentShift != 'Belum ada jadwal shift';
  final shiftLabel = hasShift ? s.currentShift : 'Belum ada jadwal shift';
  int selectedDays = 7;

  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setModalState) {
        final now = DateTime.now();
        final days = List.generate(selectedDays, (i) => now.add(Duration(days: i)));
        const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
        const monthNames = [
          'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
          'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
        ];

        return DraggableScrollableSheet(
          initialChildSize: 0.65,
          minChildSize: 0.45,
          maxChildSize: 0.9,
          expand: false,
          builder: (_, scrollCtrl) => Column(
            children: [
              const SizedBox(height: 12),
              Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: Colors.grey.shade300,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Jadwal Shift Mendatang',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: brandInk,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        for (final opt in [
                          (7, '7 Hari'),
                          (30, '1 Bulan'),
                          (90, '3 Bulan'),
                        ])
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: ChoiceChip(
                              label: Text(opt.$2),
                              selected: selectedDays == opt.$1,
                              selectedColor: mint.withAlpha(35),
                              labelStyle: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                color: selectedDays == opt.$1 ? mint : brandSlate,
                              ),
                              onSelected: (_) =>
                                  setModalState(() => selectedDays = opt.$1),
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              Expanded(
                child: ListView.separated(
                  controller: scrollCtrl,
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
                  itemCount: days.length,
                  separatorBuilder: (_, __) => const Divider(height: 12),
                  itemBuilder: (_, i) {
                    final d = days[i];
                    final isWeekend =
                        d.weekday == DateTime.saturday || d.weekday == DateTime.sunday;
                    final dateStr =
                        '${dayNames[d.weekday % 7]}, ${d.day} ${monthNames[d.month - 1]} ${d.year}';
                    return Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          dateStr,
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: brandInk,
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: isWeekend
                                ? Colors.grey.shade100
                                : (hasShift
                                    ? const Color(0xfff0fdf4)
                                    : Colors.grey.shade100),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            isWeekend ? 'Libur' : shiftLabel,
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: isWeekend
                                  ? brandSlate
                                  : (hasShift ? mint : brandSlate),
                            ),
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
            ],
          ),
        );
      },
    ),
  );
}
