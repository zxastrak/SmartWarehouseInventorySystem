"""HTTP API ringan (FastAPI) untuk layanan TimesFM forecasting SUSUNO."""

from __future__ import annotations

import os
from typing import List

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from forecaster import TimesFMForecaster


app = FastAPI(
    title="SUSUNO TimesFM Forecasting Service",
    version="1.0.0",
    description="Zero-shot time-series forecasting berbasis Google Research TimesFM.",
)

forecaster = TimesFMForecaster()


class ForecastItem(BaseModel):
    sku: str = Field(..., min_length=1, description="Kode SKU atau identifier deret waktu.")
    history: List[float] = Field(..., min_length=1, description="Data historis numerik berurutan.")


class ForecastRequest(BaseModel):
    horizon: int = Field(14, ge=1, le=256, description="Jumlah periode prediksi ke depan.")
    items: List[ForecastItem] = Field(..., min_length=1, description="Daftar SKU dan histori nilainya.")


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "model_id": forecaster.model_id,
        "model_loaded": forecaster.is_loaded,
    }


@app.post("/forecast")
def run_forecast(payload: ForecastRequest) -> dict:
    try:
        series_list = [item.history for item in payload.items]
        point_fc, quantile_fc = forecaster.forecast(
            series_list=series_list,
            horizon=payload.horizon,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Gagal menjalankan forecast: {exc}") from exc

    results = []
    for idx, item in enumerate(payload.items):
        results.append(
            {
                "sku": item.sku,
                "horizon": payload.horizon,
                "point_forecast": [round(float(v), 4) for v in point_fc[idx]],
                "quantiles": [[round(float(q), 4) for q in step] for step in quantile_fc[idx]],
            }
        )

    return {
        "model_id": forecaster.model_id,
        "horizon": payload.horizon,
        "count": len(results),
        "results": results,
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("FORECAST_PORT", "8001"))
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=False)
