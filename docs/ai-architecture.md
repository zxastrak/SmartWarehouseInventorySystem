# Arsitektur Sistem AI SUSUNO

Dokumentasi lengkap arsitektur, alur kerja, endpoint, dan library yang digunakan pada 4 pilar AI **SUSUNO Smart Warehouse Inventory System**: **Chatbot Web**, **Chatbot Mobile**, **Pathfinding**, dan **Forecasting (+ Executive Briefing)**.

---

## 1. Tabel Ringkas Penggunaan per Modul AI

| Modul AI | Pengguna | Model / Algoritma | Library & Runtime Utama | Endpoint & File Kunci | Caching & Fallback |
|---|---|---|---|---|---|
| **Chatbot Web** | Manajer (Web Console) | **Google Gemini** (4-model fallback chain) + **Role-Scoped RAG** (`shared` + `web`) + **Function Calling** (5 read-only tools) | `@google/generative-ai ^0.24.1`, `express ^5.2.1`, `mysql2 ^3.24.3`, `react 19.2.0` (`createPortal` + Popover API), Node.js native `fs`/`path` | `POST /api/ai/chat`<br>`POST /api/ai/reload-kb`<br>`GET /api/ai/status`<br>`backend/controllers/aiChatController.js`<br>`backend/services/knowledgeBaseService.js`<br>`backend/services/aiToolsService.js`<br>`web/src/components/AIChatbotWidget.jsx` | KB chunk di RAM Express; fallback 4 model Gemini + Regex Safety Net untuk data live |
| **Chatbot Mobile** | Staf Lapangan (Flutter) | **Google Gemini** (via gateway backend yang sama) + **Role-Scoped RAG** (`shared` + `mobile`) + 5 Read-Only Tools | `http ^1.2.2`, `provider 6.1.5+1`, Pure Dart (kamus SOP offline) | `POST /api/ai/chat`<br>`mobile/lib/widgets/floating_chatbot_button.dart`<br>`mobile/lib/services/api_service.dart`<br>`ai/chatbot/mobile/mobile_knowledge_base.md` | History 20 pesan di memori Flutter; fallback **kamus SOP offline lokal** (`_answerFromKnowledgeBase`) |
| **Pathfinding** | Manajer (Web) & Staf (Mobile) | **A\*** (*Binary Min-Heap*, *Turn Penalty*, *Path Smoothing*) + **Multi-Target Dijkstra** pada **OccupancyGrid** (`250mm` server / `50cm` mobile) & **NavGraph** | **Zero external deps**: Pure JS ESM (`shared/layout-core/src/`) di backend, Pure Dart (`dart:collection`, `dart:math`, `dart:typed_data`) di mobile, `three ^0.187.0` untuk visualisasi 3D Web | `POST /api/warehouse-layout/warehouses/:id/path`<br>`backend/modules/warehouse-layout/services/pathService.js`<br>`shared/layout-core/src/pathfinder.js`<br>`mobile/lib/utils/warehouse_pathfinder.dart`<br>`web/src/features/warehouse-layout/components/PathModePanel.jsx` | Cache graf di RAM per `warehouseId_v{layout_version}`; Mobile menjalankan A\* langsung *on-device* tanpa jaringan |
| **Forecasting & Executive Briefing** | Manajer (Web Console) | **Google Research TimesFM 2.5** (`google/timesfm-2.5-200m-pytorch`, Zero-Shot + kuantil **P10–P90** + *Walk-Forward Backtest*) + **Decision Engine** (Net Stock, ABC, Anomali, Multi-Target) + **Gemini JSON Briefing** | **Python**: `timesfm[torch]`, `fastapi >=0.115.0`, `uvicorn >=0.30.0`, `pydantic >=2.0.0`, `numpy >=1.26.0`, `pandas >=2.0.0`<br>**Backend**: Node.js native `fetch`, `@google/generative-ai ^0.24.1`, `mysql2 ^3.24.3`<br>**Web**: Pure custom SVG (`react 19.2.0`, tanpa library chart eksternal) | `GET /api/ai/forecast`<br>`POST /api/ai/briefing`<br>*(Internal Python `:8001`)*: `GET /health`, `POST /forecast`, `POST /backtest`<br>`backend/controllers/aiForecastController.js`<br>`backend/services/aiBriefingService.js`<br>`ai/ai_forecasting/server.py`, `forecaster.py`<br>`web/src/pages/AIInsight.jsx` | Forecast cache 30 menit (fingerprint transaksi DB + in-flight dedup); Briefing cache 15 menit; Fallback *Calendar-Adjusted Moving Average*, *Rule-Based Briefing*, & heuristik lokal `web/src/utils/aiInsights.js` |

---

## 2. Diagram Arsitektur Terpadu

```mermaid
flowchart TD
    subgraph Client["Lapisan Klien (UI)"]
        M1["Mobile Flutter (Staf)<br/>FloatingChatbotButton + Offline KB"]
        M2["Mobile Flutter (Staf)<br/>WarehouseMapScreen + On-Device A* (50cm)"]
        W1["Web React 19 (Manajer)<br/>AIChatbotWidget (Global Popover)"]
        W2["Web React 19 (Manajer)<br/>WarehouseLayoutPage + PathModePanel + Three.js 3D"]
        W3["Web React 19 (Manajer)<br/>AIInsight + AIBriefingCard + ForecastStudioChart (SVG)"]
    end

    subgraph Backend["Backend Express Orchestrator (:5000 | JWT + Multi-Tenant)"]
        CHAT["aiChatController.js<br/>Role-Scoped RAG + 5 Read-Only Tools + Regex Safety Net"]
        PATH["pathController.js & pathService.js<br/>shared/layout-core (OccupancyGrid 250mm + NavGraph + A* / Dijkstra)"]
        FC["aiForecastController.js<br/>Layer 1: Cache 30m | Layer 2: 10 Live SQL Queries (<10ms)"]
        BR["aiBriefingService.js<br/>Structured JSON Briefing (Cache 15m)"]
    end

    subgraph Infra["Model AI, Knowledge Base & Database"]
        GEMINI["Google Gemini API<br/>(4-Model Fallback Chain)"]
        KB["In-Memory Markdown KB<br/>web/*.md & mobile/*.md"]
        TIMESFM["Python FastAPI (:8001)<br/>Google TimesFM 2.5 200M PyTorch"]
        DB["MySQL (smart_warehouse_db)<br/>Live Tables + ai_forecast_snapshots"]
    end

    M1 -->|"POST /api/ai/chat (staf)"| CHAT
    W1 -->|"POST /api/ai/chat (manager)"| CHAT
    W3 -.->|"Event susuno:ask-ai"| W1
    W2 -->|"POST /api/warehouse-layout/warehouses/:id/path"| PATH
    M2 -.->|"Opsional API / Utama On-Device"| PATH
    W3 -->|"GET /api/ai/forecast"| FC
    W3 -->|"POST /api/ai/briefing"| BR

    CHAT --> GEMINI
    CHAT --> KB
    CHAT --> DB
    CHAT -->|"Tool: get_forecast_decisions"| FC
    PATH --> DB
    FC -->|"POST :8001/forecast (45s timeout)"| TIMESFM
    FC --> DB
    BR --> FC
    BR --> GEMINI
```

---

## 3. Penjelasan Rinci 4 Pilar AI

### 3.1 Chatbot Mobile & Chatbot Web
Keduanya memakai satu pintu API yang sama (`POST /api/ai/chat`), namun dibedakan secara otomatis berdasarkan `req.user.role` dan `req.user.tenant_id` dari JWT:

1. **Role-Scoped RAG In-Memory (`backend/services/knowledgeBaseService.js`)**:
   - Memuat seluruh file `.md`/`.txt` (selain `README.md`) dari 3 sumber:
     - `ai/knowledge-base/` (`scope: 'shared'`)
     - `ai/chatbot/mobile/mobile_knowledge_base.md` (`scope: 'mobile'`)
     - `ai/chatbot/web/web_knowledge_base.md` & `ai/chatbot/web/ai_insight_knowledge_base.md` (`scope: 'web'`)
   - Dokumen dipecah per heading Markdown (`#`, `##`, `###`) ke RAM dan dicari berdasarkan kecocokan token (+2 isi, +1.5 judul, +0.5 scope utama) untuk mengambil **top-5 chunk** paling relevan.
2. **Gemini Function Calling — 5 Read-Only Tools (`backend/services/aiToolsService.js`)**:
   - `search_inventory(query?)` — cek produk, SKU, stok, reorder level, rak (maks 5 item).
   - `get_my_tasks(status?)` — tugas staf saat ini & tugas menanti (maks 5 item).
   - `get_my_shift()` — 5 jadwal shift terdekat milik user login.
   - `get_shipments_status(type?)` — ringkasan Inbound & Outbound aktif (maks 5 per kategori).
   - `get_forecast_decisions(horizon?, section?, query?)` — membaca seluruh analitik AI Insight langsung dari `computeForecastPayload()`.
3. **Model Fallback & Safety Net (`backend/controllers/aiChatController.js`)**:
   - Fallback 4 kandidat model: `gemini-flash-lite-latest` → `gemini-3.5-flash-lite` → `gemini-3.8-flash` → `gemini-flash-latest`.
   - Loop tool calling maksimal 3 iterasi + **Regex Safety Net** (jika LLM lupa memanggil tool saat ditanya data live, backend otomatis mengeksekusi tool relevan dan menyuntikkan hasilnya).
   - Guardrails ketat: hanya domain gudang & SUSUNO, anti prompt-injection, read-only, larangan mengarang data, larangan berhitung manual, maksimal 5 item, dan teks polos tanpa Markdown agar ramah layar Mobile.
   - Mobile memiliki fallback offline lokal `_answerFromKnowledgeBase()` di `floating_chatbot_button.dart`.

---

### 3.2 Pathfinding (Navigasi Spasial Gudang)
Menggunakan **AI Algoritmik (Graph Search)** dengan arsitektur *Dual-Engine*:

1. **Server & Shared Core (`shared/layout-core/src/` + `backend/modules/warehouse-layout/services/pathService.js`)**:
   - Merasterisasi denah gudang menjadi **OccupancyGrid (250mm)** dan **NavGraph**, di-cache per `${warehouseId}_v${layout_version}`.
   - Mendukung resolusi input fleksibel (`dock_1`, `rack_10`, kode rak `R-01`, atau kode slot `R-01-B01-L01-P1`).
   - Menjalankan **A\*** (*Binary Min-Heap*, *turn penalty*, *path smoothing*) dan **Multi-Target Dijkstra** dengan profil agen:
     - `human`: lebar lorong minimal `600 mm`, kecepatan `1.4 m/s`.
     - `forklift`: lebar lorong minimal `3000 mm`, kecepatan `3.0 m/s`.
2. **Mobile On-Device (`mobile/lib/utils/warehouse_pathfinder.dart`)**:
   - Menjalankan **A\*** lokal pada matriks **50cm × 50cm** langsung di HP staf agar navigasi di peta 2D/3D (`warehouse_map_screen.dart`) dan panduan belokan *turn-by-turn* (`route_turn_sheet.dart`) berjalan instan tanpa latensi jaringan.

---

### 3.3 Forecasting & AI Executive Briefing
Menggunakan **arsitektur 2-Layer + Microservice ML Python**:

1. **Microservice Python TimesFM (`ai/ai_forecasting/server.py` & `forecaster.py`)**:
   - Menjalankan **Google Research TimesFM 2.5** (`google/timesfm-2.5-200m-pytorch`) secara *zero-shot* pada PyTorch dengan lazy-loading & thread-safe locks (`_load_lock`, `_infer_lock`).
   - Konfigurasi: `max_context=384`, `max_horizon=64`, `per_core_batch_size=16`, `normalize_inputs=True`, `use_continuous_quantile_head=True`, `force_flip_invariance=True`, `infer_is_positive=True`, `fix_quantile_crossing=True`.
   - Menghasilkan *point forecast*, kuantil **P10, P20, P50, P80, P90**, serta *walk-forward backtest* 7 hari dalam 1 batch.
2. **Layer 1 & Layer 2 di Backend (`backend/controllers/aiForecastController.js`)**:
   - **Pre-processing**: cut-off kemarin, *left-trim* ke transaksi pertama, dan **Stockout-Censored Guard** (memangkas angka 0 di ujung kanan saat stok hampir habis agar model tidak salah membaca penurunan minat).
   - **Multi-Target**: menyisipkan seri agregat `__INBOUND_VOLUME__` dan `__OUTBOUND_ORDERS__` ke batch TimesFM untuk memproyeksikan utilisasi slot rak, estimasi menit picking, rekomendasi jumlah staf, dan risiko kepadatan dok.
   - **Cache & Overlay**: Layer 1 di-cache 30 menit berdasarkan fingerprint `stock_transactions` (+ *in-flight deduplication*); Layer 2 menjalankan 10 query MySQL paralel (<10ms) untuk menghitung Net Stock, probabilitas stockout, paket service level (`p50`, `p80`, `p90`), klasifikasi ABC, deteksi anomali (*TimesFM residual* + *Demand Drop 3 hari < P10*), Decision Queue (auto-prefill PO), dan pelacakan akurasi (`ai_forecast_snapshots`).
3. **AI Executive Briefing (`backend/services/aiBriefingService.js`)**:
   - Meringkas sinyal lintas-modul menjadi JSON terstruktur via Gemini (`responseMimeType: 'application/json'`, cache 15 menit) dengan fallback deterministik (`buildDeterministicBriefing`).

---

## 4. Daftar Endpoint AI

### Backend Express (`/api/ai` & `/api/warehouse-layout` — Port `5000`)
Semua endpoint dilindungi `Authorization: Bearer <JWT>` (`verifyToken`) dan rate limiter.

| Method & Endpoint | Parameter / Body | Fungsi |
|---|---|---|
| `GET /api/ai/forecast` | Query: `horizon` (1–60, default 14), `lookback` (7–365, default 90), `refresh` (`1`/`true`) | Payload forecast TimesFM + Decision Engine lengkap. |
| `POST /api/ai/briefing` | Body/Query: `{ horizon, lookback, refresh }` | Ringkasan eksekutif lintas-sinyal (Gemini JSON / fallback aturan). |
| `POST /api/ai/chat` | Body: `{ message, history[] }` | Chatbot multi-turn (Role-Scoped RAG + 5 Read-Only Tools). |
| `POST /api/ai/reload-kb` | — | Hot-reload file Markdown Knowledge Base ke RAM cache. |
| `GET /api/ai/status` | — | Cek status `GEMINI_API_KEY` dan statistik KB di RAM. |
| `POST /api/warehouse-layout/warehouses/:id/path` | Body: `{ from, to, agent: 'human' \| 'forklift' }` | Kalkulasi jalur terpendek A\* di denah gudang. |

### Python ML Microservice (`http://127.0.0.1:8001` — Internal)
| Method & Endpoint | Fungsi |
|---|---|
| `GET /health` | Cek status server & apakah checkpoint TimesFM sudah termuat di memori. |
| `POST /forecast` | Zero-shot forecasting multi-SKU + kuantil P10–P90 + opsional *walk-forward backtest* dalam 1 batch. |
| `POST /backtest` | Evaluasi *walk-forward backtest* mandiri. |

---

## 5. Environment Variables & Database

- **Backend (`backend/.env`)**:
  - `GEMINI_API_KEY`: Kunci API Google AI Studio untuk Chatbot & Executive Briefing.
  - `FORECAST_SERVICE_URL`: URL microservice Python (default `http://127.0.0.1:8001`).
- **Python (`ai/ai_forecasting`)**:
  - `FORECAST_PORT` (`8001`), `TIMESFM_MODEL_ID` (`google/timesfm-2.5-200m-pytorch`), `TIMESFM_MAX_CONTEXT` (`384`), `TIMESFM_MAX_HORIZON` (`64`), `TIMESFM_BATCH_SIZE` (`16`).
- **Tabel Database AI**:
  - `ai_forecast_snapshots` *(aktif, auto-created)*: menyimpan prediksi historis harian per tenant untuk perbandingan akurasi *live snapshot*.
  - `ai_predictions` *(legacy di `smart_warehouse_db.sql`)*: tidak digunakan oleh controller AI aktif saat ini.
