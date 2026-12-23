"""HTTP API ringan (FastAPI) untuk layanan TimesFM forecasting SUSUNO."""

from __future__ import annotations

import os
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from forecaster import TimesFMForecaster, extract_named_quantiles


app = FastAPI(
    title="SUSUNO TimesFM Forecasting Service",
    version="1.1.0",
    description="Zero-shot time-series forecasting berbasis Google Research TimesFM 2.5.",
)

forecaster = TimesFMForecaster()


class ForecastItem(BaseModel):
    sku: str = Field(..., min_length=1, description="Kode SKU atau identifier deret waktu.")
    history: List[float] = Field(..., min_length=1, description="Data historis numerik berurutan.")


class ForecastRequest(BaseModel):
    horizon: int = Field(14, ge=1, le=64, description="Jumlah periode prediksi ke depan.")
    items: List[ForecastItem] = Field(..., min_length=1, description="Daftar SKU dan histori nilainya.")
    include_backtest: bool = Field(False, description="Sertakan walk-forward backtest TimesFM dalam 1 batch.")
    backtest_days: int = Field(7, ge=3, le=21, description="Jumlah hari evaluasi walk-forward backtest.")
    backtest_min_history: int = Field(21, ge=10, le=90, description="Minimal panjang histori sebelum potongan backtest.")


class BacktestRequest(BaseModel):
    eval_days: int = Field(7, ge=3, le=21, description="Jumlah hari evaluasi terakhir yang diprediksi ulang.")
    min_history: int = Field(21, ge=10, le=90, description="Minimal panjang histori sebelum evaluasi.")
    items: List[ForecastItem] = Field(..., min_length=1, description="Daftar SKU dan histori lengkapnya.")


def _serialize_item_result(sku: str, point_arr, quantile_arr, horizon: int) -> dict:
    named = extract_named_quantiles(quantile_arr, horizon)
    return {
        "sku": sku,
        "horizon": horizon,
        "point_forecast": [round(max(0.0, float(v)), 4) for v in point_arr[:horizon]],
        "quantiles": [[round(max(0.0, float(q)), 4) for q in step] for step in quantile_arr[:horizon]],
        "quantiles_named": named,
    }


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "model_id": forecaster.model_id,
        "model_loaded": forecaster.is_loaded,
        "max_context": forecaster.max_context,
        "max_horizon": forecaster.max_horizon,
        "batch_size": forecaster.per_core_batch_size,
    }


@app.post("/forecast")
def run_forecast(payload: ForecastRequest) -> dict:
    live_series = [item.history for item in payload.items]
    bt_meta: list[tuple[int, str, List[float]]] = []

    if payload.include_backtest:
        for idx, item in enumerate(payload.items):
            if item.sku.startswith("__"):
                continue
            if len(item.history) >= payload.backtest_min_history + payload.backtest_days:
                train_hist = item.history[: -payload.backtest_days]
                actual_eval = item.history[-payload.backtest_days :]
                bt_meta.append((idx, item.sku, actual_eval))
                live_series.append(train_hist)

    batch_horizon = max(payload.horizon, payload.backtest_days) if bt_meta else payload.horizon
    if batch_horizon > forecaster.max_horizon:
        raise HTTPException(
            status_code=400,
            detail=f"horizon melebihi batas max_horizon ({forecaster.max_horizon}).",
        )

    try:
        point_fc, quantile_fc, inference_ms = forecaster.forecast(
            series_list=live_series,
            horizon=batch_horizon,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Gagal menjalankan forecast: {exc}") from exc

    n_live = len(payload.items)
    results = [
        _serialize_item_result(item.sku, point_fc[idx], quantile_fc[idx], payload.horizon)
        for idx, item in enumerate(payload.items)
    ]

    backtest_results: Optional[List[dict]] = None
    if bt_meta:
        backtest_results = []
        for offset, (_, sku, actual_eval) in enumerate(bt_meta):
            row_idx = n_live + offset
            named = extract_named_quantiles(quantile_fc[row_idx], payload.backtest_days)
            preds = [round(max(0.0, float(v)), 4) for v in point_fc[row_idx][: payload.backtest_days]]
            backtest_results.append(
                {
                    "sku": sku,
                    "eval_days": payload.backtest_days,
                    "actual": [round(float(a), 4) for a in actual_eval],
                    "point_forecast": preds,
                    "p10": named["p10"],
                    "p50": named["p50"],
                    "p90": named["p90"],
                }
            )

    response = {
        "model_id": forecaster.model_id,
        "horizon": payload.horizon,
        "count": len(results),
        "inference_ms": inference_ms,
        "results": results,
    }
    if backtest_results is not None:
        response["backtest_days"] = payload.backtest_days
        response["backtest_results"] = backtest_results
    return response


@app.post("/backtest")
def run_backtest(payload: BacktestRequest) -> dict:
    eligible = []
    for item in payload.items:
        if len(item.history) >= payload.min_history + payload.eval_days:
            eligible.append(
                (
                    item.sku,
                    item.history[: -payload.eval_days],
                    item.history[-payload.eval_days :],
                )
            )

    if not eligible:
        return {
            "model_id": forecaster.model_id,
            "eval_days": payload.eval_days,
            "count": 0,
            "inference_ms": 0,
            "results": [],
        }

    try:
        point_fc, quantile_fc, inference_ms = forecaster.forecast(
            series_list=[row[1] for row in eligible],
            horizon=payload.eval_days,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Gagal menjalankan backtest: {exc}") from exc

    results = []
    for idx, (sku, _, actual_eval) in enumerate(eligible):
        named = extract_named_quantiles(quantile_fc[idx], payload.eval_days)
        results.append(
            {
                "sku": sku,
                "eval_days": payload.eval_days,
                "actual": [round(float(a), 4) for a in actual_eval],
                "point_forecast": [round(max(0.0, float(v)), 4) for v in point_fc[idx][: payload.eval_days]],
                "p10": named["p10"],
                "p50": named["p50"],
                "p90": named["p90"],
            }
        )

    return {
        "model_id": forecaster.model_id,
        "eval_days": payload.eval_days,
        "count": len(results),
        "inference_ms": inference_ms,
        "results": results,
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("FORECAST_PORT", "8001"))
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=False)
