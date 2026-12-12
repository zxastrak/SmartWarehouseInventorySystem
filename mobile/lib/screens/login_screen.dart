import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../widgets/language_switcher.dart';
import '../i18n/app_i18n.dart';
import '../state/warehouse_state.dart';
import '../core/app_theme.dart';
import '../core/api_config.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _emailFocusNode = FocusNode();
  final _passwordFocusNode = FocusNode();
  bool _obscurePassword = true;
  bool _isLoading = false;
  bool _hasSubmitted = false;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _emailFocusNode.dispose();
    _passwordFocusNode.dispose();
    super.dispose();
  }

  Future<void> _handleSignIn() async {
    setState(() {
      _hasSubmitted = true;
      _errorMessage = null;
    });

    if (!_formKey.currentState!.validate()) {
      return;
    }
    setState(() {
      _isLoading = true;
    });

    final result = await context.read<WarehouseState>().login(
      _emailController.text.trim(),
      _passwordController.text,
    );

    if (!mounted) return;
    setState(() {
      _isLoading = false;
      if (result != null) {
        _errorMessage = result;
      }
    });
  }

  Future<void> _showServerConfigDialog() async {
    final urlCtrl = TextEditingController(text: ApiConfig.baseUrl);
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: surfaceColor(context),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) {
          final dark = isDarkMode(ctx);
          return Padding(
            padding: EdgeInsets.only(
              left: 24,
              right: 24,
              top: 24,
              bottom: MediaQuery.viewInsetsOf(ctx).bottom + 24,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(
                        color: borderColor(ctx),
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: dark ? darkSuccessBg : lightSuccessBg,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(
                          Icons.dns_rounded,
                          color: dark ? darkSuccessText : const Color(0xff5c732b),
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Konfigurasi Server Backend',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                                color: inkColor(ctx),
                              ),
                            ),
                            Text(
                              'Atur URL / IP server API Susuno',
                              style: TextStyle(
                                fontSize: 12,
                                color: mutedColor(ctx),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Pilihan Cepat:',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: mutedColor(ctx),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      ActionChip(
                        backgroundColor: elevatedColor(ctx),
                        side: BorderSide(color: borderColor(ctx)),
                        avatar: Icon(
                          Icons.cable,
                          size: 16,
                          color: dark ? darkSuccessText : const Color(0xff5c732b),
                        ),
                        label: Text(
                          'USB Cable (localhost)',
                          style: TextStyle(
                            color: inkColor(ctx),
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        onPressed: () {
                          setModalState(() {
                            urlCtrl.text = 'http://localhost:5000/api';
                          });
                        },
                      ),
                      ActionChip(
                        backgroundColor: elevatedColor(ctx),
                        side: BorderSide(color: borderColor(ctx)),
                        avatar: Icon(
                          Icons.phone_android,
                          size: 16,
                          color: dark ? darkInfoText : const Color(0xff0284c7),
                        ),
                        label: Text(
                          'Emulator (10.0.2.2)',
                          style: TextStyle(
                            color: inkColor(ctx),
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        onPressed: () {
                          setModalState(() {
                            urlCtrl.text = 'http://10.0.2.2:5000/api';
                          });
                        },
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: urlCtrl,
                    style: TextStyle(
                      color: inkColor(ctx),
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Server Base URL',
                      labelStyle: TextStyle(color: mutedColor(ctx)),
                      hintText: 'http://192.168.x.x:5000/api',
                      hintStyle: TextStyle(color: mutedColor(ctx)),
                      prefixIcon: Icon(Icons.link_rounded, color: mutedColor(ctx)),
                      filled: true,
                      fillColor: elevatedColor(ctx),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(14),
                        borderSide: BorderSide(color: borderColor(ctx)),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(14),
                        borderSide: BorderSide(color: borderColor(ctx)),
                      ),
                      focusedBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(14),
                        borderSide: BorderSide(
                          color: brandTextColor(ctx),
                          width: 1.6,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: ElevatedButton(
                      onPressed: () {
                        ApiConfig.setCustomBaseUrl(urlCtrl.text);
                        Navigator.pop(ctx);
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              'Server API diatur ke: ${ApiConfig.baseUrl}',
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
                            ),
                            backgroundColor: brand,
                          ),
                        );
                        setState(() {});
                      },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: brand,
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                      child: const Text('Simpan Pengaturan', style: TextStyle(fontWeight: FontWeight.w700)),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _showForgotPasswordDialog() async {
    final resetEmailCtrl = TextEditingController(text: _emailController.text);
    final resetPassCtrl = TextEditingController();
    bool isResetting = false;
    String? resetError;
    String? resetSuccess;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: surfaceColor(context),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) {
          final dark = isDarkMode(ctx);
          return Padding(
            padding: EdgeInsets.only(
              left: 24,
              right: 24,
              top: 24,
              bottom: MediaQuery.viewInsetsOf(ctx).bottom + 24,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(
                        color: borderColor(ctx),
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Reset Password Staf',
                          style: TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.w800,
                            color: inkColor(ctx),
                          ),
                        ),
                      ),
                      IconButton(
                        icon: Icon(Icons.close, color: mutedColor(ctx)),
                        onPressed: () => Navigator.pop(ctx),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Masukkan email staf Anda dan kata sandi baru (minimal 8 karakter).',
                    style: TextStyle(
                      fontSize: 12,
                      color: slateColor(ctx),
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: resetEmailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    style: TextStyle(fontSize: 13, color: inkColor(ctx)),
                    decoration: InputDecoration(
                      hintText: 'Email staf terdaftar',
                      hintStyle: TextStyle(color: mutedColor(ctx)),
                      prefixIcon: Icon(Icons.mail_outline, size: 18, color: mutedColor(ctx)),
                      filled: true,
                      fillColor: elevatedColor(ctx),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(color: borderColor(ctx)),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(color: borderColor(ctx)),
                      ),
                      focusedBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(
                          color: brandTextColor(ctx),
                          width: 1.6,
                        ),
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 18,
                        vertical: 14,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: resetPassCtrl,
                    obscureText: true,
                    style: TextStyle(fontSize: 13, color: inkColor(ctx)),
                    decoration: InputDecoration(
                      hintText: 'Password baru (min. 8 karakter)',
                      hintStyle: TextStyle(color: mutedColor(ctx)),
                      prefixIcon: Icon(Icons.lock_outline, size: 18, color: mutedColor(ctx)),
                      filled: true,
                      fillColor: elevatedColor(ctx),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(color: borderColor(ctx)),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(color: borderColor(ctx)),
                      ),
                      focusedBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: BorderSide(
                          color: brandTextColor(ctx),
                          width: 1.6,
                        ),
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 18,
                        vertical: 14,
                      ),
                    ),
                  ),
                  if (resetError != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: dark ? darkDangerBg : lightDangerBg,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: dark ? darkDangerBorder : lightDangerBorder,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.error_outline,
                            color: dark ? darkDangerText : lightDangerText,
                            size: 16,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              resetError!,
                              style: TextStyle(
                                color: dark ? darkDangerText : lightDangerText,
                                fontSize: 12,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  if (resetSuccess != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: dark ? darkSuccessBg : lightSuccessBg,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: dark ? darkSuccessBorder : lightSuccessBorder,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.check_circle_outline,
                            color: dark ? darkSuccessText : lightSuccessText,
                            size: 16,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              resetSuccess!,
                              style: TextStyle(
                                color: dark ? darkSuccessText : lightSuccessText,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 20),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: brand,
                        shape: const StadiumBorder(),
                      ),
                      onPressed: isResetting
                          ? null
                          : () async {
                              final emailVal = resetEmailCtrl.text.trim();
                              final passVal = resetPassCtrl.text;
                              if (!emailVal.contains('@')) {
                                setModalState(
                                  () => resetError =
                                      'Masukkan alamat email yang valid.',
                                );
                                return;
                              }
                              if (passVal.length < 8) {
                                setModalState(
                                  () => resetError =
                                      'Password baru minimal 8 karakter.',
                                );
                                return;
                              }
                              setModalState(() {
                                isResetting = true;
                                resetError = null;
                                resetSuccess = null;
                              });

                              final api = context.read<WarehouseState>().api;
                              final res = await api.resetPassword(
                                email: emailVal,
                                newPassword: passVal,
                              );

                              setModalState(() {
                                isResetting = false;
                                if (res['success'] == true) {
                                  resetSuccess =
                                      res['message'] ??
                                      'Password berhasil diperbarui!';
                                  _passwordController.text = passVal;
                                  _emailController.text = emailVal;
                                } else {
                                  resetError =
                                      res['message'] ??
                                      'Gagal memperbarui password.';
                                }
                              });
                            },
                      child: isResetting
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Text(
                              'Simpan Password Baru',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // FASE 1: layout berlapis (Stack)
  //   Layer 1: gradien hero (belakang)
  //   Layer 2: branding
  //   Layer 3: sheet putih, selalu sampai dasar layar
  //   Karakter: di antara branding dan sheet, bagian bawahnya tertutup sheet
  // ---------------------------------------------------------------------------
  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final topPad = MediaQuery.paddingOf(context).top;
    final bottomPad = MediaQuery.paddingOf(context).bottom;
    final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 0;

    // Tinggi hero = 40% layar. Saat keyboard muncul, hero dikecilkan
    // supaya form punya ruang.
    final heroHeight = size.height * 0.40;
    final sheetTop = keyboardOpen ? topPad + 72.0 : heroHeight;
    // Gambar karakter persegi. visibleFraction = berapa bagian gambar (dari
    // atas) yang kelihatan di atas sheet. 0.60 = kepala sampai sekitar pinggang.
    final characterSize = heroHeight * 1.34;
    const visibleFraction = 0.60;

    final dark = isDarkMode(context);
    final heroBg = dark ? darkCanvas : const Color(0xfff5f5f5);

    return Scaffold(
      backgroundColor: heroBg,
      resizeToAvoidBottomInset: true,
      body: Stack(
        children: [
          // LAYER 1: background hero adaptif tema
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: heroHeight + 40,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: heroBg,
              ),
            ),
          ),

          // LAYER 2: branding kiri atas & setting server kanan atas
          Positioned(
            top: topPad + 12,
            left: 20,
            right: 16,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                const Expanded(child: _Branding()),
                const SizedBox(width: 8),
                LanguageSwitcher(compact: true, onLight: !dark),
                const SizedBox(width: 4),
                IconButton(
                  icon: Icon(
                    Icons.settings_outlined,
                    color: inkColor(context),
                    size: 24,
                  ),
                  tooltip: context.t('login.serverSettings'),
                  onPressed: _showServerConfigDialog,
                ),
              ],
            ),
          ),

          // LAYER 2.5: karakter di BELAKANG sheet, jadi bagian bawah badan
          // tertutup sheet putih (efek "setengah badan" seperti mockup).
          Positioned(
            left: size.width * 0.74 - characterSize * 0.47,
            top: heroHeight - characterSize * visibleFraction,
            width: characterSize,
            height: characterSize,
            child: IgnorePointer(
              child: AnimatedOpacity(
                duration: const Duration(milliseconds: 200),
                opacity: keyboardOpen ? 0 : 1,
                child: Image.asset(
                  'assets/images/warehouse_staff.png',
                  cacheWidth: 480,
                  fit: BoxFit.contain,
                ),
              ),
            ),
          ),

          // LAYER 3: sheet putih sampai dasar layar
          AnimatedPositioned(
            duration: const Duration(milliseconds: 250),
            curve: Curves.easeOut,
            top: sheetTop,
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              decoration: BoxDecoration(
                color: surfaceColor(context),
                borderRadius: const BorderRadius.vertical(top: Radius.circular(32)),
                boxShadow: const [
                  BoxShadow(
                    color: Color(0x14000000),
                    blurRadius: 18,
                    offset: Offset(0, -4),
                  ),
                ],
              ),
              child: SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(24, 28, 24, 24 + bottomPad),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 500),
                    child: _buildForm(),
                  ),
                ),
              ),
            ),
          ),

        ],
      ),
    );
  }

  // Isi form: dipindah apa adanya dari build lama.
  Widget _buildForm() {
    return Form(
      key: _formKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Greeting title from mockup
          Text(
            context.t('login.welcome'),
            style: TextStyle(
              fontSize: 24,
              fontWeight: FontWeight.w900,
              letterSpacing: -0.4,
              color: inkColor(context),
            ),
          ),
          const SizedBox(height: 22),

          // Input 1: Email
          TextFormField(
            controller: _emailController,
            focusNode: _emailFocusNode,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            onFieldSubmitted: (_) {
              FocusScope.of(context).requestFocus(_passwordFocusNode);
            },
            autovalidateMode: _hasSubmitted
                ? AutovalidateMode.onUserInteraction
                : AutovalidateMode.disabled,
            style: TextStyle(
              fontSize: 14,
              color: inkColor(context),
              fontWeight: FontWeight.w500,
            ),
            autofillHints: const [AutofillHints.username],
            decoration: InputDecoration(
              hintText: context.t('login.emailLabel'),
              errorStyle: const TextStyle(
                color: danger,
                fontSize: 12,
                fontWeight: FontWeight.w500,
              ),
              hintStyle: TextStyle(
                color: mutedColor(context),
                fontSize: 14,
              ),
              prefixIcon: Icon(
                Icons.mail_outline,
                size: 20,
                color: slateColor(context),
              ),
              filled: true,
              fillColor: elevatedColor(context),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 20,
                vertical: 16,
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: BorderSide(
                  color: controlBorderColor(context),
                  width: 1.2,
                ),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: BorderSide(
                  color: controlBorderColor(context),
                  width: 1.2,
                ),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: BorderSide(
                  color: brandTextColor(context),
                  width: 1.8,
                ),
              ),
              errorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: const BorderSide(
                  color: danger,
                  width: 1.2,
                ),
              ),
              focusedErrorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: const BorderSide(
                  color: danger,
                  width: 1.8,
                ),
              ),
            ),
            onChanged: (_) {
              if (_errorMessage != null) {
                setState(() => _errorMessage = null);
              }
            },
            validator: (val) {
              if (val == null || val.trim().isEmpty) {
                return context.tr('login.emailRequired');
              }
              if (!val.contains('@')) {
                return context.tr('login.emailInvalid');
              }
              return null;
            },
          ),
          const SizedBox(height: 16),

          // Input 2: Password
          TextFormField(
            controller: _passwordController,
            focusNode: _passwordFocusNode,
            obscureText: _obscurePassword,
            textInputAction: TextInputAction.done,
            onFieldSubmitted: (_) => _handleSignIn(),
            autovalidateMode: _hasSubmitted
                ? AutovalidateMode.onUserInteraction
                : AutovalidateMode.disabled,
            style: TextStyle(
              fontSize: 14,
              color: inkColor(context),
              fontWeight: FontWeight.w500,
            ),
            autofillHints: const [AutofillHints.password],
            decoration: InputDecoration(
              hintText: context.t('login.password'),
              errorText: _errorMessage,
              errorStyle: const TextStyle(
                color: danger,
                fontSize: 12,
                fontWeight: FontWeight.w500,
              ),
              hintStyle: TextStyle(
                color: mutedColor(context),
                fontSize: 14,
              ),
              prefixIcon: Icon(
                Icons.lock_outline,
                size: 20,
                color: slateColor(context),
              ),
              suffixIcon: IconButton(
                icon: Icon(
                  _obscurePassword
                      ? Icons.visibility_off_outlined
                      : Icons.visibility_outlined,
                  size: 20,
                  color: mutedColor(context),
                ),
                onPressed: () => setState(
                  () => _obscurePassword = !_obscurePassword,
                ),
              ),
              filled: true,
              fillColor: elevatedColor(context),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 20,
                vertical: 16,
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: BorderSide(
                  color: controlBorderColor(context),
                  width: 1.2,
                ),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: BorderSide(
                  color: controlBorderColor(context),
                  width: 1.2,
                ),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: BorderSide(
                  color: brandTextColor(context),
                  width: 1.8,
                ),
              ),
              errorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: const BorderSide(
                  color: danger,
                  width: 1.2,
                ),
              ),
              focusedErrorBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: const BorderSide(
                  color: danger,
                  width: 1.8,
                ),
              ),
            ),
            onChanged: (_) {
              if (_errorMessage != null) {
                setState(() => _errorMessage = null);
              }
            },
            validator: (val) {
              final email = _emailController.text.trim();
              // Jangan tampilkan error password jika email sendiri belum valid
              if (email.isEmpty || !email.contains('@')) {
                return null;
              }
              if (val == null || val.isEmpty) {
                return context.tr('login.passwordRequired');
              }
              return null;
            },
          ),

          // Forgot Password Link
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: _showForgotPasswordDialog,
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(
                  vertical: 8,
                  horizontal: 4,
                ),
              ),
              child: Text(
                context.t('login.forgotPassword'),
                style: TextStyle(
                  color: slateColor(context),
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
          const SizedBox(height: 14),

          // Primary Action: Sign In Button
          SizedBox(
            width: double.infinity,
            height: 52,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: brand,
                shape: const StadiumBorder(),
                elevation: 2,
                shadowColor: brand.withAlpha(100),
              ),
              onPressed: _isLoading ? null : _handleSignIn,
              child: _isLoading
                  ? const SizedBox(
                      width: 22,
                      height: 22,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.2,
                        color: Colors.white,
                      ),
                    )
                  : Text(
                      context.t('login.signIn'),
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.3,
                        color: Colors.white,
                      ),
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

// Logo + nama aplikasi (dipindah dari build lama tanpa perubahan isi).
class _Branding extends StatelessWidget {
  const _Branding();

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Image.asset(
          'assets/images/susuno_logo.png',
          width: 36,
          height: 36,
          cacheWidth: 108,
          fit: BoxFit.contain,
        ),
        const SizedBox(width: 8),
        Flexible(
          child: Text(
            'SUSUNO',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w900,
              letterSpacing: 0.6,
              color: inkColor(context),
            ),
          ),
        ),
      ],
    );
  }
}