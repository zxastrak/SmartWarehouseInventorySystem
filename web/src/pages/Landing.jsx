import React, { useEffect, useState, useCallback, useRef } from 'react';
import QRCode from 'qrcode';
import { useI18n } from '../i18n/I18nContext.jsx';
import { usePublicTheme } from '../utils/publicTheme.js';
import '../styles/landing.css';

const API_BASE_URL =
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? '/api' : 'http://localhost:5000/api');

const FALLBACK_APK_URL = '/downloads/susuno-mobile.apk';

const COPY = {
  id: {
    skipToMain: 'Lewati ke konten utama',
    navAria: 'Navigasi utama',
    mobileNavAria: 'Menu navigasi mobile',
    footerNavAria: 'Tautan footer',
    langAria: 'Pilih bahasa',
    nav: {
      overview: 'Kontrol',
      workflow: 'Alur Kerja',
      roles: 'Perangkat',
      download: 'Unduh & Akses',
      menu: 'Menu',
      closeMenu: 'Tutup',
      openWeb: 'Masuk Web',
      openDashboard: 'Buka Dashboard',
      getApp: 'Unduh APK',
      toggleDark: 'Aktifkan mode gelap',
      toggleLight: 'Aktifkan mode terang',
    },
    hero: {
      titleLight: 'Kendali Stok Gudang',
      titleBold: 'dari Dok hingga Rak.',
      lead: 'SUSUNO menghubungkan pemeriksaan fisik staf lapangan di aplikasi mobile dengan tinjauan read-only dan persetujuan satu klik manajer di web console.',
      ctaDownload: 'Unduh APK Android',
      ctaWeb: 'Masuk Web Console',
      ctaDashboard: 'Buka Dashboard',
      metaItems: ['Aplikasi Staf Android', 'Web Console Manajer', 'Peta Rak 2D & 3D'],
    },
    preview: {
      regionLabel: 'Simulasi sinkronisasi alur kerja Web dan Mobile SUSUNO',
      tablistLabel: 'Pilih tahap simulasi handover',
      tag: 'Simulasi Interaktif',
      shipmentLabel: 'Contoh Dokumen',
      shipmentCode: 'INB-1042',
      mobilePaneTitle: 'Mobile Staf Lapangan',
      webPaneTitle: 'Web Console Manajer',
      stages: [
        {
          id: 'docking',
          shortLabel: '01. Docking',
          mobileStatus: 'Inspeksi Dok',
          mobileStatusTone: 'inspect',
          mobileHeadline: 'Pindai unit fisik di Dok D-02',
          mobileRows: [
            { label: 'Barcode Terpindai', value: '║▌║ SKU-4021', mono: true },
            { label: 'Kondisi Kemasan', value: 'Sesuai daftar PO, segel utuh' },
            { label: 'Bukti Lapangan', value: 'Foto kondisi siap dilampirkan jika rusak' },
          ],
          mobileAction: 'Lanjut ke Putaway Rak',
          webStatus: 'Read-Only',
          webStatusTone: 'warn',
          webHeadline: 'Menunggu hasil inspeksi staf dok',
          webBody: 'Form input kuantitas terkunci di web agar angka tetap berasal dari pemeriksaan fisik di lapangan.',
          webMetaLabel: 'Hak Akses Tahap Ini',
          webMetaValue: 'Pantau status saja (tanpa edit angka)',
        },
        {
          id: 'putaway',
          shortLabel: '02. Putaway',
          mobileStatus: 'Penataan Rak',
          mobileStatusTone: 'inspect',
          mobileHeadline: 'Pindai QR slot tujuan di Zona A',
          mobileRows: [
            { label: 'QR Slot Rak', value: '║▌║ R-A2-L1', mono: true },
            { label: 'Validasi Alokasi', value: 'Total penempatan cocok dengan hasil dok' },
            { label: 'Pengiriman Laporan', value: 'Satu kali ajukan ke Web Console' },
          ],
          mobileAction: 'Ajukan Laporan ke Manajer',
          webStatus: 'Siap Tinjau',
          webStatusTone: 'inspect',
          webHeadline: 'Alokasi slot rak masuk ke antrean ACC',
          webBody: 'Manajer melihat rincian barcode unit, jumlah diterima, serta koordinat rak tujuan yang dipindai staf.',
          webMetaLabel: 'Koordinat Terdaftar',
          webMetaValue: 'R-A2-L1 (Zona A, Level 1)',
        },
        {
          id: 'approval',
          shortLabel: '03. 1x ACC',
          mobileStatus: 'Terkirim',
          mobileStatusTone: 'success',
          mobileHeadline: 'Laporan selesai dikirim dari dok',
          mobileRows: [
            { label: 'Referensi Tugas', value: '║▌║ INB-1042', mono: true },
            { label: 'Status Lapangan', value: 'Menunggu konfirmasi akhir manajer' },
            { label: 'Jejak Aktivitas', value: 'Tercatat otomatis pada riwayat shift' },
          ],
          mobileAction: 'Tugas Terarsip',
          webStatus: 'Disetujui',
          webStatusTone: 'success',
          webHeadline: 'Verifikasi selesai dengan 1x ACC',
          webBody: 'Manajer mencentang konfirmasi laporan staf lalu menyetujui penerimaan. Saldo inventaris dan rak langsung sinkron.',
          webMetaLabel: 'Hasil Transaksi',
          webMetaValue: 'Master stok dan audit trail terbarui',
        },
      ],
    },
    overview: {
      headingLight: 'Mengapa Catatan Stok',
      headingBold: 'Sering Selisih dengan Fisik.',
      lead: 'Selisih inventaris muncul ketika penerimaan di dok, penataan rak, dan persetujuan berjalan di tempat terpisah. SUSUNO membagi batas kerja secara tegas agar setiap angka di web berasal dari bukti fisik lapangan.',
      pillars: [
        {
          num: '01',
          title: 'Input lapangan terpisah dari persetujuan web',
          desc: 'Staf lapangan menghitung barang dan memindai barcode melalui aplikasi mobile. Manajer meninjau bukti secara read-only di web tanpa mengubah angka hitungan fisik, lalu menutup transaksi dengan satu klik ACC.',
          tag: 'Read-Only Review & 1x ACC',
        },
        {
          num: '02',
          title: 'Pelacakan dari barcode unit hingga QR slot rak',
          desc: 'Barang masuk langsung dipetakan ke koordinat rak tujuan saat putaway tanpa scan produk berulang. Saat pengiriman outbound, staf mengambil barang dari slot asal dengan validasi urutan batch FIFO.',
          tag: 'Barcode SKU & QR Slot',
        },
        {
          num: '03',
          title: 'Peta gudang 2D/3D dan audit trail per dokumen',
          desc: 'Manajer mengatur tata letak lorong, rak, dan kapasitas slot langsung dari browser. Setiap perubahan stok, jadwal shift staf, serta persetujuan Purchase Order terekam rapi di audit trail.',
          tag: 'Layout 2D/3D & Audit Log',
        },
      ],
    },
    workflow: {
      headingLight: 'Alur Serah Terima',
      headingBold: 'Lintas Perangkat.',
      lead: 'Pilih alur penerimaan atau pengiriman untuk melihat bagaimana Web Console dan Mobile App berbagi tugas di setiap tahap.',
      tabsAria: 'Pilih jenis alur kerja',
      stepListAria: 'Daftar tahap alur kerja',
      prevStep: 'Tahap sebelumnya',
      nextStep: 'Tahap berikutnya',
      actorLabel: 'Pelaksana & Perangkat',
      artifactLabel: 'Bukti & Verifikasi Sistem',
      exceptionLabel: 'Aturan Penanganan Kendala',
      exceptionText: 'Barang rusak atau selisih kuantitas wajib disertai laporan kendala dan foto bukti fisik dari mobile agar manajer dapat memeriksa rinciannya sebelum mengambil tindakan lanjutan.',
      flows: {
        inbound: {
          label: 'Inbound (Penerimaan)',
          steps: [
            {
              num: '01',
              title: 'Purchase Order & Jadwal',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manajer menyetujui Purchase Order dengan aturan anti self-approval. Sistem otomatis membuat jadwal kedatangan armada inbound.',
              artifact: 'Dokumen PO PDF & Jadwal INB',
              detail: 'Status awal armada tercatat sebagai Scheduled lengkap dengan daftar SKU, kuantitas pesanan, serta informasi pemasok.',
            },
            {
              num: '02',
              title: 'Kedatangan Armada di Dok',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Saat truk tiba di gerbang gudang, manajer menandai status Arrived dan menentukan staf dok penanggung jawab.',
              artifact: 'Status: Arrived (Web Read-Only Aktif)',
              detail: 'Begitu status berubah, tugas inspeksi otomatis muncul di halaman utama aplikasi mobile staf dok yang bertugas.',
            },
            {
              num: '03',
              title: 'Docking & Scan Barcode',
              actor: 'Staf Lapangan (Mobile App)',
              actorType: 'mobile',
              summary: 'Staf memeriksa fisik barang di dok, memindai barcode SKU unit, dan mencatat jumlah diterima maupun rusak.',
              artifact: '║▌║ Barcode Unit & Foto Bukti',
              detail: 'Jika ditemukan kemasan pecah atau selisih jumlah, staf mengambil foto bukti langsung dari kamera perangkat di lokasi dok.',
            },
            {
              num: '04',
              title: 'Putaway ke Slot Rak',
              actor: 'Staf Lapangan (Mobile App)',
              actorType: 'mobile',
              summary: 'Staf memindai QR slot rak tujuan dan membagi kuantitas diterima ke satu atau beberapa slot hingga alokasi tepat.',
              artifact: 'QR Slot Rak & Alokasi Penuh',
              detail: 'Staf tidak perlu memindai ulang barcode produk. Setelah total alokasi sama dengan total diterima, laporan lengkap diajukan ke manajer.',
            },
            {
              num: '05',
              title: 'Review Read-Only & 1x ACC',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manajer membaca laporan hitungan, chip barcode, foto kerusakan, dan alokasi rak secara read-only lalu menekan 1x ACC.',
              artifact: 'Sinkronisasi Stok & Audit Trail',
              detail: 'Persetujuan satu klik langsung memperbarui saldo master inventaris, isi slot rak, serta mencatat jejak transaksi secara permanen.',
            },
          ],
        },
        outbound: {
          label: 'Outbound (Pengiriman)',
          steps: [
            {
              num: '01',
              title: 'Jadwal Pesanan Keluar',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manajer membuat jadwal outbound untuk buyer terdaftar, memvalidasi ketersediaan stok, dan menugaskan staf picking.',
              artifact: 'Referensi Outbound & Daftar Picking',
              detail: 'Tugas pengambilan barang langsung tersedia di antrean kerja aplikasi mobile staf pada shift yang sedang berjalan.',
            },
            {
              num: '02',
              title: 'Picking dari Rak (FIFO)',
              actor: 'Staf Lapangan (Mobile App)',
              actorType: 'mobile',
              summary: 'Staf menuju slot rak asal mengikuti urutan batch FIFO, memindai barcode unit dan QR slot, lalu mengonfirmasi jumlah diambil.',
              artifact: '║▌║ Validasi FIFO & QR Slot Asal',
              detail: 'Validasi slot memastikan stok yang lebih lama keluar terlebih dahulu dan menjaga kesesuaian saldo per koordinat rak.',
            },
            {
              num: '03',
              title: 'Staging di Dok Muat',
              actor: 'Staf Lapangan (Mobile App)',
              actorType: 'mobile',
              summary: 'Staf memeriksa ringkasan muatan di area staging dok, melampirkan foto segel atau kendala jika ada, lalu mengajukan laporan.',
              artifact: 'Ringkasan Muatan & Foto Segel',
              detail: 'Seluruh rincian pengambilan dikirim sebagai satu laporan utuh untuk diverifikasi oleh manajer sebelum armada berangkat.',
            },
            {
              num: '04',
              title: '1x ACC & Dispatch',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manajer meninjau kecocokan hasil picking dan bukti staging secara read-only lalu menyetujui pelepasan armada.',
              artifact: 'Status Shipped & Mutasi Keluar',
              detail: 'Saldo inventaris dan slot rak otomatis berkurang saat dispatch disahkan, lengkap dengan catatan mutasi stok dan audit log.',
            },
          ],
        },
      },
    },
    roles: {
      headingLight: 'Dua Perangkat,',
      headingBold: 'Satu Sumber Data.',
      lead: 'Antarmuka disusun mengikuti kondisi kerja masing-masing peran agar staf bergerak cepat di lorong rak dan manajer melihat gambaran menyeluruh di meja kontrol.',
      mobile: {
        label: 'Untuk Staf Lapangan',
        title: 'SUSUNO Mobile App',
        subtitle: 'Dirancang untuk ponsel Android dan handheld scanner dengan kontrol sentuh besar dan kontras tinggi di area gudang.',
        items: [
          'Jalankan inspeksi dok inbound, pemindaian barcode kemasan, dan unggah foto kerusakan langsung di depan armada.',
          'Pindai QR slot rak tujuan saat putaway serta validasi urutan pengambilan FIFO ketika menyiapkan pesanan keluar.',
          'Catat presensi check-in dan check-out harian sesuai jadwal shift yang ditetapkan oleh manajer gudang.',
          'Cari lokasi rak, lihat ketersediaan stok terkini, dan pantau peta lorong gudang sambil bergerak di lapangan.',
        ],
      },
      web: {
        label: 'Untuk Warehouse Manager',
        title: 'SUSUNO Web Console',
        subtitle: 'Ruang kendali berbasis browser desktop untuk pengadaan, penataan spasial gudang, pengawasan shift, dan audit kepatuhan.',
        items: [
          'Susun tata letak gudang 2D dan pratinjau 3D lengkap dengan penomoran rak, kapasitas slot, serta perhitungan jalur A*.',
          'Kelola direktori pemasok dan buyer, terbitkan Purchase Order berformat PDF, dan pantau jadwal inbound maupun outbound.',
          'Tinjau laporan hitungan staf, barcode hasil scan, serta foto bukti secara read-only sebelum memberikan persetujuan 1x ACC.',
          'Telusuri laporan mutasi stok, atur pembagian shift staf pada kalender operasional, dan periksa audit trail setiap perubahan.',
        ],
      },
    },
    hub: {
      headingLight: 'Pasang di Perangkat Tim',
      headingBold: 'atau Buka di Browser.',
      lead: 'Gunakan berkas APK resmi untuk perangkat Android staf lapangan, atau masuk langsung ke Web Console dari browser desktop.',
      apkTitle: 'SUSUNO Mobile (Android)',
      apkDesc: 'Paket instalasi resmi untuk ponsel Android maupun perangkat pemindai gudang.',
      apkLoading: 'Memeriksa rilis terbaru dari server...',
      apkVersionLabel: 'Versi rilis',
      apkSourceLabel: 'Sumber paket',
      apkSourceServer: 'Server OTA (/api/app/download)',
      apkSourceStatic: 'Paket lokal terpasang',
      apkStatusLabel: 'Status berkas',
      apkAvailable: 'Siap diunduh',
      apkUnavailable: 'APK belum tersedia',
      apkUnavailableHint: 'Berkas susuno-mobile.apk belum dipublikasikan di server.',
      apkErrorHint: 'Gagal menghubungi server rilis dan berkas lokal tidak ditemukan. Coba muat ulang.',
      apkRetry: 'Periksa ulang',
      apkDownloadBtn: 'Unduh susuno-mobile.apk',
      apkQrTitle: 'Pindai dari ponsel Android',
      apkQrDesc: 'Arahkan kamera ponsel untuk langsung mengunduh berkas APK.',
      apkQrAlt: 'Kode QR tautan unduh SUSUNO Mobile APK',
      webTitle: 'SUSUNO Web Console',
      webDesc: 'Kelola inventaris, jadwal dok, peta rak 2D/3D, dan audit trail langsung melalui browser tanpa instalasi.',
      webHighlights: [
        'Tinjauan read-only dan persetujuan 1x ACC untuk inbound serta outbound',
        'Editor tata letak gudang 2D/3D, Purchase Order PDF, dan kalender shift staf',
        'Dukungan penuh mode terang, mode gelap, serta bahasa Indonesia dan Inggris',
      ],
      webSignIn: 'Masuk Web Console',
      webSignUp: 'Buat Workspace Gudang',
      webDashboard: 'Buka Dashboard',
    },
    footer: {
      copy: '© 2026 SUSUNO · Smart Warehouse Inventory System',
    },
  },
  en: {
    skipToMain: 'Skip to main content',
    navAria: 'Primary navigation',
    mobileNavAria: 'Mobile navigation menu',
    footerNavAria: 'Footer navigation',
    langAria: 'Select language',
    nav: {
      overview: 'Controls',
      workflow: 'Handover Flow',
      roles: 'Platforms',
      download: 'Install & Launch',
      menu: 'Menu',
      closeMenu: 'Close',
      openWeb: 'Sign In Web',
      openDashboard: 'Open Dashboard',
      getApp: 'Download APK',
      toggleDark: 'Enable dark mode',
      toggleLight: 'Enable light mode',
    },
    hero: {
      titleLight: 'Warehouse Stock Control',
      titleBold: 'from Dock to Rack.',
      lead: 'SUSUNO connects physical floor inspections on the staff mobile app with read-only review and single-click approval on the manager web console.',
      ctaDownload: 'Download Android APK',
      ctaWeb: 'Sign In Web Console',
      ctaDashboard: 'Open Dashboard',
      metaItems: ['Android Staff App', 'Manager Web Console', '2D & 3D Rack Map'],
    },
    preview: {
      regionLabel: 'Interactive preview of SUSUNO Web and Mobile handover synchronization',
      tablistLabel: 'Choose handover preview stage',
      tag: 'Interactive Preview',
      shipmentLabel: 'Sample Record',
      shipmentCode: 'INB-1042',
      mobilePaneTitle: 'Field Staff Mobile',
      webPaneTitle: 'Manager Web Console',
      stages: [
        {
          id: 'docking',
          shortLabel: '01. Docking',
          mobileStatus: 'Dock Check',
          mobileStatusTone: 'inspect',
          mobileHeadline: 'Scan physical units at Dock D-02',
          mobileRows: [
            { label: 'Scanned Barcode', value: '║▌║ SKU-4021', mono: true },
            { label: 'Package Check', value: 'Matches PO lines, seal intact' },
            { label: 'Floor Evidence', value: 'Attach damage photo directly at dock' },
          ],
          mobileAction: 'Continue to Rack Putaway',
          webStatus: 'Read-Only',
          webStatusTone: 'warn',
          webHeadline: 'Waiting for dock inspection report',
          webBody: 'Quantity inputs stay locked on web so every recorded number originates from physical verification on the floor.',
          webMetaLabel: 'Current Permission',
          webMetaValue: 'Monitor live progress only (no edits)',
        },
        {
          id: 'putaway',
          shortLabel: '02. Putaway',
          mobileStatus: 'Rack Putaway',
          mobileStatusTone: 'inspect',
          mobileHeadline: 'Scan destination rack QR in Zone A',
          mobileRows: [
            { label: 'Rack Slot QR', value: '║▌║ R-A2-L1', mono: true },
            { label: 'Allocation Rule', value: 'Placed quantity matches accepted count' },
            { label: 'Submission', value: 'Single handover report to Web Console' },
          ],
          mobileAction: 'Submit Report to Manager',
          webStatus: 'Ready for Review',
          webStatusTone: 'inspect',
          webHeadline: 'Rack allocation queued for approval',
          webBody: 'Manager inspects scanned unit barcodes, accepted counts, and destination slot codes submitted by field staff.',
          webMetaLabel: 'Mapped Location',
          webMetaValue: 'R-A2-L1 (Zone A, Level 1)',
        },
        {
          id: 'approval',
          shortLabel: '03. 1x ACC',
          mobileStatus: 'Submitted',
          mobileStatusTone: 'success',
          mobileHeadline: 'Inspection report handed over',
          mobileRows: [
            { label: 'Task Reference', value: '║▌║ INB-1042', mono: true },
            { label: 'Floor Status', value: 'Awaiting manager final confirmation' },
            { label: 'Shift Log', value: 'Recorded automatically in activity log' },
          ],
          mobileAction: 'Task Archived',
          webStatus: 'Approved',
          webStatusTone: 'success',
          webHeadline: 'Receiving finalized with 1x ACC',
          webBody: 'Manager checks the verification box and approves the report in one click. Master stock and rack balances update atomically.',
          webMetaLabel: 'Outcome',
          webMetaValue: 'Master inventory and audit log synced',
        },
      ],
    },
    overview: {
      headingLight: 'Why Stock Records',
      headingBold: 'Drift from the Floor.',
      lead: 'Inventory gaps appear when dock intake, rack storage, and approvals live in separate tools. SUSUNO enforces clear role boundaries so every figure on web comes from verified physical checks.',
      pillars: [
        {
          num: '01',
          title: 'Floor input stays separated from web approval',
          desc: 'Field staff count deliveries and scan unit barcodes on mobile. Managers review evidence in read-only mode on web without overwriting physical counts, then close the transaction with single-click ACC.',
          tag: 'Read-Only Review & 1x ACC',
        },
        {
          num: '02',
          title: 'Traceability from unit barcode to rack slot QR',
          desc: 'Received stock maps directly to destination rack coordinates during putaway without rescanning products. During outbound fulfillment, staff pick from source slots with FIFO batch checks.',
          tag: 'SKU Barcode & Slot QR',
        },
        {
          num: '03',
          title: '2D/3D warehouse layout and document-level audit trail',
          desc: 'Managers configure aisles, rack bays, and slot capacity directly in the browser. Every stock movement, shift schedule, and Purchase Order approval writes a traceable entry to the audit log.',
          tag: '2D/3D Layout & Audit Log',
        },
      ],
    },
    workflow: {
      headingLight: 'Cross-Device',
      headingBold: 'Handover Flow.',
      lead: 'Switch between receiving and dispatch to inspect how the Web Console and Mobile App pass responsibilities at each step.',
      tabsAria: 'Select workflow type',
      stepListAria: 'Workflow step list',
      prevStep: 'Previous step',
      nextStep: 'Next step',
      actorLabel: 'Role & Device',
      artifactLabel: 'System Verification & Output',
      exceptionLabel: 'Exception Handling Rule',
      exceptionText: 'Damaged items or quantity mismatches require an issue report and physical photo proof from mobile so managers can inspect evidence before approving next steps.',
      flows: {
        inbound: {
          label: 'Inbound (Receiving)',
          steps: [
            {
              num: '01',
              title: 'Purchase Order & Schedule',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manager approves a Purchase Order under anti self-approval rules, automatically scheduling an inbound truck arrival.',
              artifact: 'PDF Purchase Order & INB Schedule',
              detail: 'The shipment opens in Scheduled state with ordered SKUs, expected quantities, and supplier references attached.',
            },
            {
              num: '02',
              title: 'Truck Arrival at Dock',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'When the vehicle arrives at the bay, the manager marks status as Arrived and assigns floor staff.',
              artifact: 'Status: Arrived (Web Read-Only Lock)',
              detail: 'The inspection assignment appears immediately at the top of the assigned staff member mobile home screen.',
            },
            {
              num: '03',
              title: 'Docking & Barcode Scan',
              actor: 'Field Staff (Mobile App)',
              actorType: 'mobile',
              summary: 'Staff inspect physical cartons at the dock, scan unit SKU barcodes, and enter accepted or damaged counts.',
              artifact: '║▌║ Unit Barcodes & Photo Proof',
              detail: 'If packaging is broken or quantities differ, staff attach camera proof straight from the receiving dock.',
            },
            {
              num: '04',
              title: 'Rack Slot Putaway',
              actor: 'Field Staff (Mobile App)',
              actorType: 'mobile',
              summary: 'Staff scan destination rack QR codes and distribute accepted units across slots until allocations match exactly.',
              artifact: 'Rack QR & Balanced Slot Allocation',
              detail: 'No duplicate product barcode scans are needed. Once full allocation balances, staff submit one complete report.',
            },
            {
              num: '05',
              title: 'Read-Only Review & 1x ACC',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manager reviews actual counts, scanned barcodes, damage photos, and rack mapping in read-only view, then confirms 1x ACC.',
              artifact: 'Inventory Sync & Audit Entry',
              detail: 'Single-click approval atomically updates master inventory totals, slot balances, and permanent audit logs.',
            },
          ],
        },
        outbound: {
          label: 'Outbound (Dispatch)',
          steps: [
            {
              num: '01',
              title: 'Outbound Order Scheduling',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manager creates an outbound shipment for a registered buyer, verifies stock availability, and assigns picking staff.',
              artifact: 'Outbound Reference & Picking List',
              detail: 'The picking order routes immediately to the assigned staff queue inside the mobile shift hub.',
            },
            {
              num: '02',
              title: 'Rack Picking (FIFO)',
              actor: 'Field Staff (Mobile App)',
              actorType: 'mobile',
              summary: 'Staff navigate to source rack slots under FIFO batch validation, scan unit barcodes and slot QR codes, and confirm quantities.',
              artifact: '║▌║ FIFO Batch Check & Source Slot QR',
              detail: 'Slot verification keeps older stock moving out first and preserves exact stock counts per rack bay.',
            },
            {
              num: '03',
              title: 'Loading Dock Staging',
              actor: 'Field Staff (Mobile App)',
              actorType: 'mobile',
              summary: 'Staff review the staged load summary at the loading dock, attach seal or issue photos if needed, and submit.',
              artifact: 'Staged Load Summary & Seal Photo',
              detail: 'All picked quantities and rack deductions arrive as one consolidated dispatch packet for manager review.',
            },
            {
              num: '04',
              title: '1x ACC & Dispatch',
              actor: 'Warehouse Manager (Web Console)',
              actorType: 'web',
              summary: 'Manager validates picking records and staging proof in read-only mode, then authorizes vehicle dispatch.',
              artifact: 'Shipped Status & Stock Deduction',
              detail: 'Master inventory and rack slot balances deduct cleanly upon approval with full movement and audit records.',
            },
          ],
        },
      },
    },
    roles: {
      headingLight: 'Two Environments,',
      headingBold: 'One Shared Record.',
      lead: 'Each interface fits its physical environment, keeping field staff fast in the aisles while giving managers full visibility from the control desk.',
      mobile: {
        label: 'For Field Staff',
        title: 'SUSUNO Mobile App',
        subtitle: 'Built for Android phones and handheld warehouse scanners with large touch targets and high legibility on the floor.',
        items: [
          'Run inbound dock inspections, scan unit barcodes, and capture damage photos directly beside arriving trucks.',
          'Scan destination rack QR codes during putaway and verify FIFO batch order while picking outbound shipments.',
          'Record daily shift check-in and check-out attendance aligned with schedules managed from the web console.',
          'Search rack coordinates, inspect live stock levels, and view aisle maps while moving through warehouse zones.',
        ],
      },
      web: {
        label: 'For Warehouse Managers',
        title: 'SUSUNO Web Console',
        subtitle: 'Browser-based control workspace for procurement, spatial rack design, shift oversight, and compliance auditing.',
        items: [
          'Build 2D warehouse floor plans and inspect 3D models with rack numbering, slot capacity rules, and A* path routing.',
          'Maintain supplier and buyer directories, generate PDF Purchase Orders, and coordinate inbound and outbound schedules.',
          'Review field counts, scanned barcode chips, and evidence photos in read-only mode before granting single-click ACC.',
          'Export stock movement reports, organize staff shifts on an operational calendar, and trace every change in the audit trail.',
        ],
      },
    },
    hub: {
      headingLight: 'Install on Floor Devices',
      headingBold: 'or Launch in Browser.',
      lead: 'Download the official Android APK for floor staff devices, or open the Web Console straight from your desktop browser.',
      apkTitle: 'SUSUNO Mobile (Android)',
      apkDesc: 'Official installation package for warehouse staff Android phones and handheld scanners.',
      apkLoading: 'Checking latest release from server...',
      apkVersionLabel: 'Release version',
      apkSourceLabel: 'Package source',
      apkSourceServer: 'OTA Server (/api/app/download)',
      apkSourceStatic: 'Bundled local package',
      apkStatusLabel: 'Package status',
      apkAvailable: 'Ready to download',
      apkUnavailable: 'APK not built yet',
      apkUnavailableHint: 'susuno-mobile.apk has not been published on the server yet.',
      apkErrorHint: 'Release server is unreachable and no local package was found. Try reloading.',
      apkRetry: 'Check again',
      apkDownloadBtn: 'Download susuno-mobile.apk',
      apkQrTitle: 'Scan from Android device',
      apkQrDesc: 'Point your phone camera here to download the APK package directly.',
      apkQrAlt: 'QR code linking to SUSUNO Mobile APK download',
      webTitle: 'SUSUNO Web Console',
      webDesc: 'Manage stock, dock schedules, 2D/3D rack layouts, and audit logs directly in your browser without installation.',
      webHighlights: [
        'Read-only review and single-click ACC for inbound and outbound handovers',
        '2D/3D warehouse layout editor, PDF Purchase Orders, and staff shift calendar',
        'Full support for light mode, dark mode, Indonesian, and English interfaces',
      ],
      webSignIn: 'Sign In Web Console',
      webSignUp: 'Create Warehouse Workspace',
      webDashboard: 'Open Dashboard',
    },
    footer: {
      copy: '© 2026 SUSUNO · Smart Warehouse Inventory System',
    },
  },
};

export default function Landing({ isLoggedIn = false, onOpenSignIn, onOpenSignUp, onOpenDashboard }) {
  const { lang, setLang } = useI18n();
  const copy = COPY[lang === 'en' ? 'en' : 'id'];

  const [theme, handleToggleTheme] = usePublicTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState('');

  const [previewIdx, setPreviewIdx] = useState(0);
  const [flowMode, setFlowMode] = useState('inbound');
  const [stepIdx, setStepIdx] = useState(0);

  const [apkState, setApkState] = useState({ status: 'loading', data: null, source: null });
  const [qrDataUrl, setQrDataUrl] = useState('');

  const rootRef = useRef(null);
  const menuBtnRef = useRef(null);

  const fetchApkMeta = useCallback(async () => {
    setApkState({ status: 'loading', data: null, source: null });
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    try {
      const res = await fetch(`${API_BASE_URL}/app/latest`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const json = await res.json();
        if (json?.success && json?.data) {
          if (json.data.apkAvailable) {
            setApkState({
              status: 'ready',
              source: 'server',
              data: {
                version: json.data.version || '1.0.0',
                downloadUrl: `${API_BASE_URL.replace(/\/api$/, '')}${json.data.downloadUrl || '/api/app/download'}`,
              },
            });
            return;
          }
          setApkState({
            status: 'unavailable',
            source: 'server',
            data: { version: json.data.version || '1.0.0', downloadUrl: '' },
          });
          return;
        }
      }
    } catch {
      clearTimeout(timeoutId);
    }

    try {
      const headRes = await fetch(FALLBACK_APK_URL, { method: 'HEAD' });
      const contentType = headRes.headers.get('content-type') || '';
      if (headRes.ok && !contentType.includes('text/html')) {
        setApkState({
          status: 'ready',
          source: 'static',
          data: { version: '1.0.0', downloadUrl: FALLBACK_APK_URL },
        });
        return;
      }
    } catch {}

    setApkState({ status: 'error', data: null, source: null });
  }, []);

  useEffect(() => {
    fetchApkMeta();
  }, [fetchApkMeta]);

  useEffect(() => {
    const href = apkState.data?.downloadUrl;
    if (apkState.status !== 'ready' || !href) {
      setQrDataUrl('');
      return;
    }

    let cancelled = false;
    const absoluteUrl =
      typeof window !== 'undefined' ? new URL(href, window.location.origin).href : href;

    QRCode.toDataURL(absoluteUrl, {
      width: 148,
      margin: 1,
      color: { dark: '#14362e', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [apkState.status, apkState.data?.downloadUrl]);

  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 28);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl || typeof IntersectionObserver === 'undefined') return;

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const revealNodes = rootEl.querySelectorAll('[data-reveal]');
    let revealObserver = null;

    if (reduceMotion) {
      revealNodes.forEach((el) => el.classList.add('is-visible'));
    } else {
      revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              revealObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.05, rootMargin: '0px 0px -24px 0px' }
      );

      revealNodes.forEach((el) => revealObserver.observe(el));
    }

    const sections = ['ringkasan', 'alur', 'platform', 'unduh']
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    const spyObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-25% 0px -55% 0px', threshold: [0.1, 0.35, 0.6] }
    );

    sections.forEach((sec) => spyObserver.observe(sec));

    return () => {
      if (revealObserver) revealObserver.disconnect();
      spyObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const activePreview = copy.preview.stages[previewIdx] || copy.preview.stages[0];
  const currentFlow = copy.workflow.flows[flowMode];
  const safeStepIdx = Math.min(stepIdx, currentFlow.steps.length - 1);
  const activeStep = currentFlow.steps[safeStepIdx];

  const handleFlowSwitch = (mode) => {
    setFlowMode(mode);
    setStepIdx(0);
  };

  const handlePreviewKeyDown = (e) => {
    const total = copy.preview.stages.length;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPreviewIdx((prev) => (prev + 1) % total);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPreviewIdx((prev) => (prev - 1 + total) % total);
    }
  };

  const handleStepKeyDown = (e) => {
    const total = currentFlow.steps.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      setStepIdx((prev) => (prev + 1) % total);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setStepIdx((prev) => (prev - 1 + total) % total);
    }
  };

  const downloadHref = apkState.data?.downloadUrl || FALLBACK_APK_URL;

  return (
    <div ref={rootRef} className="slp-root" data-landing-theme={theme}>
      <a className="slp-skip-link" href="#main-content">
        {copy.skipToMain}
      </a>

      <header className={`slp-header ${isScrolled || menuOpen ? 'is-scrolled' : 'is-over-hero'}`}>
        <div className="slp-container">
          <div className="slp-nav-row">
            <a className="slp-brand" href="#main-content">
              <img
                className="slp-brand-logo"
                src="/assets/susuno-logo.png"
                alt="SUSUNO"
                width="34"
                height="34"
                fetchPriority="high"
              />
              <span className="slp-brand-name">SUSUNO</span>
            </a>

            <nav className="slp-nav-links" aria-label={copy.navAria}>
              <a href="#ringkasan" className={activeSection === 'ringkasan' ? 'is-active' : ''}>
                {copy.nav.overview}
              </a>
              <a href="#alur" className={activeSection === 'alur' ? 'is-active' : ''}>
                {copy.nav.workflow}
              </a>
              <a href="#platform" className={activeSection === 'platform' ? 'is-active' : ''}>
                {copy.nav.roles}
              </a>
              <a href="#unduh" className={activeSection === 'unduh' ? 'is-active' : ''}>
                {copy.nav.download}
              </a>
            </nav>

            <div className="slp-nav-actions">
              <div className="slp-lang-toggle" role="group" aria-label={copy.langAria}>
                <button
                  type="button"
                  className={`slp-lang-btn ${lang !== 'en' ? 'is-active' : ''}`}
                  aria-pressed={lang !== 'en'}
                  onClick={() => setLang('id')}
                >
                  ID
                </button>
                <button
                  type="button"
                  className={`slp-lang-btn ${lang === 'en' ? 'is-active' : ''}`}
                  aria-pressed={lang === 'en'}
                  onClick={() => setLang('en')}
                >
                  EN
                </button>
              </div>

              <button
                type="button"
                className="slp-icon-btn"
                onClick={handleToggleTheme}
                aria-label={theme === 'dark' ? copy.nav.toggleLight : copy.nav.toggleDark}
                title={theme === 'dark' ? copy.nav.toggleLight : copy.nav.toggleDark}
              >
                {theme === 'dark' ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                  </svg>
                )}
              </button>

              <div className="slp-nav-cta-desktop">
                <button
                  type="button"
                  className="slp-nav-secondary"
                  onClick={isLoggedIn ? onOpenDashboard : onOpenSignIn}
                >
                  {isLoggedIn ? copy.nav.openDashboard : copy.nav.openWeb}
                </button>
                <a className="slp-nav-primary" href="#unduh">
                  {copy.nav.getApp}
                </a>
              </div>

              <button
                ref={menuBtnRef}
                type="button"
                className="slp-menu-btn"
                aria-expanded={menuOpen}
                aria-controls="slp-mobile-menu"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                {menuOpen ? copy.nav.closeMenu : copy.nav.menu}
              </button>
            </div>
          </div>
        </div>

        {menuOpen && (
          <div id="slp-mobile-menu" className="slp-mobile-drawer">
            <nav className="slp-mobile-links" aria-label={copy.mobileNavAria}>
              <a href="#ringkasan" onClick={() => setMenuOpen(false)}>
                {copy.nav.overview}
              </a>
              <a href="#alur" onClick={() => setMenuOpen(false)}>
                {copy.nav.workflow}
              </a>
              <a href="#platform" onClick={() => setMenuOpen(false)}>
                {copy.nav.roles}
              </a>
              <a href="#unduh" onClick={() => setMenuOpen(false)}>
                {copy.nav.download}
              </a>
            </nav>
            <div className="slp-mobile-ctas">
              <button
                type="button"
                className="slp-btn-secondary"
                onClick={() => {
                  setMenuOpen(false);
                  if (isLoggedIn) onOpenDashboard();
                  else onOpenSignIn();
                }}
              >
                {isLoggedIn ? copy.nav.openDashboard : copy.nav.openWeb}
              </button>
              <a className="slp-btn-primary" href="#unduh" onClick={() => setMenuOpen(false)}>
                {copy.nav.getApp}
              </a>
            </div>
          </div>
        )}
      </header>

      <main id="main-content">
        <section className="slp-hero">
          <svg
            className="slp-hero-mark"
            width="420"
            height="420"
            viewBox="0 0 200 200"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M28 148V74L100 26L172 74V148"
              stroke="currentColor"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M100 66L146 92V144L100 170L54 144V92L100 66Z"
              stroke="currentColor"
              strokeWidth="9"
              strokeLinejoin="round"
            />
            <path d="M100 118V170M100 118L146 92M100 118L54 92" stroke="currentColor" strokeWidth="8" />
          </svg>

          <div className="slp-container">
            <div className="slp-hero-grid">
              <div className="slp-hero-copy">
                <h1 className="slp-hero-title">
                  <span className="slp-weight-light">{copy.hero.titleLight}</span>
                  <br />
                  <strong className="slp-weight-bold">{copy.hero.titleBold}</strong>
                </h1>

                <p className="slp-hero-lead">{copy.hero.lead}</p>

                <div className="slp-hero-actions">
                  <a className="slp-btn-hero-primary" href="#unduh">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    <span>{copy.hero.ctaDownload}</span>
                  </a>
                  <button
                    type="button"
                    className="slp-btn-hero-secondary"
                    onClick={isLoggedIn ? onOpenDashboard : onOpenSignIn}
                  >
                    {isLoggedIn ? copy.hero.ctaDashboard : copy.hero.ctaWeb}
                  </button>
                </div>

                <ul className="slp-hero-meta">
                  {copy.hero.metaItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="slp-stage" role="region" aria-label={copy.preview.regionLabel}>
                <div className="slp-stage-head">
                  <div className="slp-stage-ref">
                    <span className="slp-stage-ref-label">{copy.preview.shipmentLabel}</span>
                    <span className="slp-barcode-chip">║▌║ {copy.preview.shipmentCode}</span>
                  </div>
                  <span className="slp-stage-tag">{copy.preview.tag}</span>
                </div>

                <div
                  className="slp-stage-tabs"
                  role="tablist"
                  aria-label={copy.preview.tablistLabel}
                  onKeyDown={handlePreviewKeyDown}
                >
                  {copy.preview.stages.map((st, idx) => (
                    <button
                      key={st.id}
                      type="button"
                      role="tab"
                      id={`slp-preview-tab-${st.id}`}
                      aria-selected={previewIdx === idx}
                      aria-controls="slp-preview-panel"
                      tabIndex={previewIdx === idx ? 0 : -1}
                      className={`slp-stage-tab ${previewIdx === idx ? 'is-active' : ''}`}
                      onClick={() => setPreviewIdx(idx)}
                    >
                      {st.shortLabel}
                    </button>
                  ))}
                </div>

                <div
                  key={activePreview.id}
                  id="slp-preview-panel"
                  role="tabpanel"
                  aria-labelledby={`slp-preview-tab-${activePreview.id}`}
                  className="slp-stage-panes slp-panel-swap"
                >
                  <div className={`slp-pane slp-pane-mobile ${activePreview.id !== 'approval' ? 'is-lead-device' : ''}`}>
                    <div className="slp-pane-top">
                      <span className="slp-pane-device">{copy.preview.mobilePaneTitle}</span>
                      <span className={`slp-tone-badge is-${activePreview.mobileStatusTone}`}>
                        {activePreview.mobileStatus}
                      </span>
                    </div>
                    <p className="slp-pane-heading">{activePreview.mobileHeadline}</p>
                    <dl className="slp-pane-rows">
                      {activePreview.mobileRows.map((row) => (
                        <div key={row.label} className="slp-pane-row">
                          <dt>{row.label}</dt>
                          <dd className={row.mono ? 'slp-barcode-inline' : ''}>{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="slp-pane-footer-state">{activePreview.mobileAction}</div>
                  </div>

                  <div className={`slp-pane slp-pane-web ${activePreview.id === 'approval' ? 'is-lead-device' : ''}`}>
                    <div className="slp-pane-top">
                      <span className="slp-pane-device">{copy.preview.webPaneTitle}</span>
                      <span className={`slp-tone-badge is-${activePreview.webStatusTone}`}>
                        {activePreview.webStatus}
                      </span>
                    </div>
                    <p className="slp-pane-heading">{activePreview.webHeadline}</p>
                    <p className="slp-pane-body">{activePreview.webBody}</p>
                    <div className="slp-pane-meta-box">
                      <span>{activePreview.webMetaLabel}</span>
                      <strong>{activePreview.webMetaValue}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="ringkasan" className="slp-section slp-section-overview">
          <div className="slp-container">
            <div className="slp-overview-grid">
              <div className="slp-overview-sticky" data-reveal="">
                <h2 className="slp-display-heading">
                  <span className="slp-weight-light">{copy.overview.headingLight}</span>
                  <br />
                  <strong className="slp-weight-bold">{copy.overview.headingBold}</strong>
                </h2>
                <p className="slp-section-lead">{copy.overview.lead}</p>
              </div>

              <ol className="slp-ledger">
                {copy.overview.pillars.map((pillar) => (
                  <li key={pillar.num} className="slp-ledger-row" data-reveal="">
                    <span className="slp-ledger-num" aria-hidden="true">
                      {pillar.num}
                    </span>
                    <div className="slp-ledger-body">
                      <h3>{pillar.title}</h3>
                      <p>{pillar.desc}</p>
                      <span className="slp-ledger-tag">{pillar.tag}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section id="alur" className="slp-section slp-section-theater">
          <div className="slp-container">
            <div className="slp-theater-top" data-reveal="">
              <div>
                <h2 className="slp-display-heading slp-heading-on-dark">
                  <span className="slp-weight-light">{copy.workflow.headingLight}</span>{' '}
                  <strong className="slp-weight-bold">{copy.workflow.headingBold}</strong>
                </h2>
                <p className="slp-section-lead slp-lead-on-dark">{copy.workflow.lead}</p>
              </div>

              <div className="slp-flow-switcher" role="tablist" aria-label={copy.workflow.tabsAria}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={flowMode === 'inbound'}
                  className={`slp-flow-tab ${flowMode === 'inbound' ? 'is-active' : ''}`}
                  onClick={() => handleFlowSwitch('inbound')}
                >
                  {copy.workflow.flows.inbound.label}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={flowMode === 'outbound'}
                  className={`slp-flow-tab ${flowMode === 'outbound' ? 'is-active' : ''}`}
                  onClick={() => handleFlowSwitch('outbound')}
                >
                  {copy.workflow.flows.outbound.label}
                </button>
              </div>
            </div>

            <div className="slp-theater-grid" data-reveal="">
              <div
                className="slp-step-rail"
                role="tablist"
                aria-label={copy.workflow.stepListAria}
                aria-orientation="vertical"
                onKeyDown={handleStepKeyDown}
              >
                {currentFlow.steps.map((st, idx) => (
                  <button
                    key={`${flowMode}-${st.num}`}
                    type="button"
                    role="tab"
                    id={`slp-step-tab-${flowMode}-${st.num}`}
                    aria-selected={safeStepIdx === idx}
                    aria-controls="slp-step-detail-panel"
                    tabIndex={safeStepIdx === idx ? 0 : -1}
                    className={`slp-rail-btn ${safeStepIdx === idx ? 'is-active' : ''}`}
                    onClick={() => setStepIdx(idx)}
                  >
                    <span className="slp-rail-num">{st.num}</span>
                    <span className="slp-rail-text">
                      <strong>{st.title}</strong>
                      <small>{st.actor}</small>
                    </span>
                  </button>
                ))}
              </div>

              <article
                key={`${flowMode}-${activeStep.num}`}
                id="slp-step-detail-panel"
                role="tabpanel"
                aria-labelledby={`slp-step-tab-${flowMode}-${activeStep.num}`}
                className="slp-step-detail slp-panel-swap"
              >
                <div className="slp-step-detail-head">
                  <span className="slp-detail-index">{activeStep.num}</span>
                  <span className={`slp-actor-tag is-${activeStep.actorType}`}>
                    {activeStep.actor}
                  </span>
                </div>

                <h3 className="slp-step-detail-title">{activeStep.title}</h3>
                <p className="slp-step-detail-summary">{activeStep.summary}</p>
                <p className="slp-step-detail-extra">{activeStep.detail}</p>

                <div className="slp-step-artifact">
                  <span>{copy.workflow.artifactLabel}</span>
                  <strong>{activeStep.artifact}</strong>
                </div>

                <div className="slp-step-controls">
                  <button
                    type="button"
                    className="slp-step-nav-btn"
                    disabled={safeStepIdx === 0}
                    onClick={() => setStepIdx((prev) => Math.max(0, prev - 1))}
                  >
                    {copy.workflow.prevStep}
                  </button>
                  <span className="slp-step-counter" aria-live="polite">
                    {activeStep.num} / {String(currentFlow.steps.length).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    className="slp-step-nav-btn"
                    disabled={safeStepIdx === currentFlow.steps.length - 1}
                    onClick={() =>
                      setStepIdx((prev) => Math.min(currentFlow.steps.length - 1, prev + 1))
                    }
                  >
                    {copy.workflow.nextStep}
                  </button>
                </div>
              </article>
            </div>

            <div className="slp-exception-band" data-reveal="">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 9v4" />
                <path d="M12 17h.01" />
                <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              </svg>
              <div>
                <strong>{copy.workflow.exceptionLabel}</strong>
                <p>{copy.workflow.exceptionText}</p>
              </div>
            </div>
          </div>
        </section>

        <section id="platform" className="slp-section slp-section-roles">
          <div className="slp-container">
            <div className="slp-roles-head" data-reveal="">
              <h2 className="slp-display-heading">
                <span className="slp-weight-light">{copy.roles.headingLight}</span>{' '}
                <strong className="slp-weight-bold">{copy.roles.headingBold}</strong>
              </h2>
              <p className="slp-section-lead">{copy.roles.lead}</p>
            </div>

            <div className="slp-roles-split">
              <article className="slp-env-panel slp-env-mobile" data-reveal="">
                <div className="slp-env-top">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="6" y="2" width="12" height="20" rx="2.5" />
                    <path d="M11 18h2" />
                  </svg>
                  <span>{copy.roles.mobile.label}</span>
                </div>
                <h3>{copy.roles.mobile.title}</h3>
                <p className="slp-env-sub">{copy.roles.mobile.subtitle}</p>
                <ul className="slp-env-list">
                  {copy.roles.mobile.items.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </article>

              <article className="slp-env-panel slp-env-web" data-reveal="">
                <div className="slp-env-top">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="2" y="3" width="20" height="14" rx="2" />
                    <path d="M8 21h8M12 17v4" />
                  </svg>
                  <span>{copy.roles.web.label}</span>
                </div>
                <h3>{copy.roles.web.title}</h3>
                <p className="slp-env-sub">{copy.roles.web.subtitle}</p>
                <ul className="slp-env-list">
                  {copy.roles.web.items.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </article>
            </div>
          </div>
        </section>

        <section id="unduh" className="slp-section slp-section-hub">
          <div className="slp-container">
            <div className="slp-hub-head" data-reveal="">
              <h2 className="slp-display-heading">
                <span className="slp-weight-light">{copy.hub.headingLight}</span>{' '}
                <strong className="slp-weight-bold">{copy.hub.headingBold}</strong>
              </h2>
              <p className="slp-section-lead">{copy.hub.lead}</p>
            </div>

            <div className="slp-hub-grid">
              <article className="slp-hub-card slp-hub-card-apk" data-reveal="">
                <div className="slp-hub-apk-main">
                  <div>
                    <h3>{copy.hub.apkTitle}</h3>
                    <p className="slp-hub-desc">{copy.hub.apkDesc}</p>
                  </div>

                  {apkState.status === 'loading' && (
                    <div className="slp-apk-meta" aria-live="polite">
                      <div className="slp-apk-meta-row">
                        <span>{copy.hub.apkLoading}</span>
                      </div>
                    </div>
                  )}

                  {(apkState.status === 'ready' || apkState.status === 'unavailable') && apkState.data && (
                    <dl className="slp-apk-meta">
                      <div className="slp-apk-meta-row">
                        <dt>{copy.hub.apkVersionLabel}</dt>
                        <dd>v{apkState.data.version}</dd>
                      </div>
                      <div className="slp-apk-meta-row">
                        <dt>{copy.hub.apkSourceLabel}</dt>
                        <dd>
                          {apkState.source === 'server'
                            ? copy.hub.apkSourceServer
                            : copy.hub.apkSourceStatic}
                        </dd>
                      </div>
                      <div className="slp-apk-meta-row">
                        <dt>{copy.hub.apkStatusLabel}</dt>
                        <dd>
                          <span
                            className={`slp-status-pill ${
                              apkState.status === 'ready' ? 'slp-status-success' : 'slp-status-warn'
                            }`}
                          >
                            {apkState.status === 'ready'
                              ? copy.hub.apkAvailable
                              : copy.hub.apkUnavailable}
                          </span>
                        </dd>
                      </div>
                    </dl>
                  )}

                  {apkState.status === 'unavailable' && (
                    <div className="slp-apk-alert slp-apk-alert-warn" role="status">
                      {copy.hub.apkUnavailableHint}
                    </div>
                  )}

                  {apkState.status === 'error' && (
                    <div className="slp-apk-alert slp-apk-alert-error" role="alert">
                      {copy.hub.apkErrorHint}
                    </div>
                  )}

                  <div className="slp-hub-actions">
                    {apkState.status === 'ready' ? (
                      <a className="slp-btn-primary" href={downloadHref} download="susuno-mobile.apk">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                        <span>{copy.hub.apkDownloadBtn}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="slp-btn-secondary"
                        onClick={fetchApkMeta}
                        disabled={apkState.status === 'loading'}
                      >
                        {copy.hub.apkRetry}
                      </button>
                    )}
                  </div>
                </div>

                {apkState.status === 'ready' && qrDataUrl && (
                  <div className="slp-apk-qr">
                    <img
                      src={qrDataUrl}
                      alt={copy.hub.apkQrAlt}
                      width="136"
                      height="136"
                      loading="lazy"
                    />
                    <div>
                      <strong>{copy.hub.apkQrTitle}</strong>
                      <p>{copy.hub.apkQrDesc}</p>
                    </div>
                  </div>
                )}
              </article>

              <article className="slp-hub-card slp-hub-card-web" data-reveal="">
                <div>
                  <h3>{copy.hub.webTitle}</h3>
                  <p className="slp-hub-desc">{copy.hub.webDesc}</p>
                  <ul className="slp-hub-list">
                    {copy.hub.webHighlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="slp-hub-actions">
                  {isLoggedIn ? (
                    <button type="button" className="slp-btn-primary" onClick={onOpenDashboard}>
                      {copy.hub.webDashboard}
                    </button>
                  ) : (
                    <>
                      <button type="button" className="slp-btn-primary" onClick={onOpenSignIn}>
                        {copy.hub.webSignIn}
                      </button>
                      <button type="button" className="slp-btn-secondary" onClick={onOpenSignUp}>
                        {copy.hub.webSignUp}
                      </button>
                    </>
                  )}
                </div>
              </article>
            </div>
          </div>
        </section>
      </main>

      <footer className="slp-footer">
        <div className="slp-container">
          <div className="slp-footer-row">
            <div className="slp-footer-brand">
              <img src="/assets/susuno-logo.png" alt="" width="24" height="24" loading="lazy" />
              <p className="slp-footer-copy">{copy.footer.copy}</p>
            </div>
            <nav className="slp-footer-links" aria-label={copy.footerNavAria}>
              <a href="#ringkasan">{copy.nav.overview}</a>
              <a href="#alur">{copy.nav.workflow}</a>
              <a href="#platform">{copy.nav.roles}</a>
              <a href="#unduh">{copy.nav.download}</a>
              <a
                href="/signin"
                onClick={(e) => {
                  e.preventDefault();
                  if (isLoggedIn) onOpenDashboard();
                  else onOpenSignIn();
                }}
              >
                {isLoggedIn ? copy.nav.openDashboard : copy.nav.openWeb}
              </a>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
