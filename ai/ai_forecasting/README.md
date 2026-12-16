# SUSUNO AI Forecasting (TimesFM)

Modul *zero-shot time-series forecasting* berbasis **Google Research TimesFM** (`google-research/timesfm`) untuk memprediksi permintaan dan pergerakan stok di sistem SUSUNO.

## Struktur File
- `requirements.txt` — Dependensi Python (`timesfm[torch]`, `fastapi`, `uvicorn`, `numpy`, `pandas`).
- `forecaster.py` — Wrapper `TimesFMForecaster` (lazy loading checkpoint `google/timesfm-2.5-200m-pytorch`).
- `server.py` — REST API server (`GET /health`, `POST /forecast`) pada port default `8001`.
- `sample_test.py` — Skrip uji coba lokal dengan data simulasi 30 hari.

## Instalasi & Setup (Windows PowerShell)
Pastikan **Python 3.10 – 3.12** sudah terpasang dan tersedia di `PATH`:

```powershell
cd ai\ai_forecasting
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
```

> Catatan: Saat pertama kali menjalankan prediksi, TimesFM akan mengunduh bobot model dari Hugging Face (`google/timesfm-2.5-200m-pytorch`).

## Menjalankan Uji Coba Lokal
```powershell
python sample_test.py
```

## Menjalankan Server API
```powershell
python server.py
```
Server berjalan di `http://localhost:8001` (ubah port melalui env `FORECAST_PORT`).

### Contoh Request `POST /forecast`
```json
{
  "horizon": 7,
  "items": [
    {
      "sku": "SKU-001",
      "history": [12, 15, 14, 18, 20, 19, 22, 24, 21, 25]
    }
  ]
}
```
