"""Wrapper modul TimesFM untuk zero-shot time-series forecasting di SUSUNO."""

from __future__ import annotations

import os
import threading
import time
from typing import Sequence

import numpy as np


DEFAULT_MODEL_ID = os.getenv("TIMESFM_MODEL_ID", "google/timesfm-2.5-200m-pytorch")
DEFAULT_MAX_CONTEXT = int(os.getenv("TIMESFM_MAX_CONTEXT", "384"))
DEFAULT_MAX_HORIZON = int(os.getenv("TIMESFM_MAX_HORIZON", "64"))
DEFAULT_BATCH_SIZE = int(os.getenv("TIMESFM_BATCH_SIZE", "16"))


def extract_named_quantiles(quantile_matrix: np.ndarray, horizon: int) -> dict[str, list[float]]:
    """Mengekstrak kolom kuantil utama TimesFM (p10, p20, p50, p80, p90) yang terklip >= 0."""
    sliced = quantile_matrix[:horizon]
    ncols = sliced.shape[1] if sliced.ndim == 2 else 0

    def col(idx: int) -> list[float]:
        if ncols <= idx:
            return [0.0] * len(sliced)
        return [round(max(0.0, float(row[idx])), 4) for row in sliced]

    return {
        "p10": col(1),
        "p20": col(2),
        "p50": col(5) if ncols > 5 else col(0),
        "p80": col(8) if ncols > 8 else col(ncols - 1),
        "p90": col(9) if ncols > 9 else col(ncols - 1),
    }


class TimesFMForecaster:
    """Lazy-loading & thread-safe wrapper untuk TimesFM 2.5 PyTorch."""

    def __init__(
        self,
        model_id: str = DEFAULT_MODEL_ID,
        max_context: int = DEFAULT_MAX_CONTEXT,
        max_horizon: int = DEFAULT_MAX_HORIZON,
        per_core_batch_size: int = DEFAULT_BATCH_SIZE,
        torch_compile: bool = False,
        infer_is_positive: bool = True,
    ) -> None:
        self.model_id = model_id
        self.max_context = max_context
        self.max_horizon = max_horizon
        self.per_core_batch_size = max(1, per_core_batch_size)
        self.torch_compile = torch_compile
        self.infer_is_positive = infer_is_positive
        self._model = None
        self._load_lock = threading.Lock()
        self._infer_lock = threading.Lock()

    def load(self) -> None:
        """Memuat checkpoint TimesFM dan mengompilasi konfigurasi forecast."""
        if self._model is not None:
            return

        with self._load_lock:
            if self._model is not None:
                return

            import timesfm

            model = timesfm.TimesFM_2p5_200M_torch.from_pretrained(
                self.model_id,
                torch_compile=self.torch_compile,
            )
            model.compile(
                timesfm.ForecastConfig(
                    max_context=self.max_context,
                    max_horizon=self.max_horizon,
                    per_core_batch_size=self.per_core_batch_size,
                    normalize_inputs=True,
                    use_continuous_quantile_head=True,
                    force_flip_invariance=True,
                    infer_is_positive=self.infer_is_positive,
                    fix_quantile_crossing=True,
                )
            )
            self._model = model

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def forecast(
        self,
        series_list: Sequence[Sequence[float]],
        horizon: int = 14,
    ) -> tuple[np.ndarray, np.ndarray, int]:
        """Menjalankan zero-shot forecast untuk satu atau lebih deret waktu.

        Args:
            series_list: Kumpulan deret waktu historis (masing-masing minimal 1 nilai).
            horizon: Jumlah langkah prediksi ke depan (1 s.d. max_horizon).

        Returns:
            Tuple (point_forecast, quantile_forecast, inference_ms).
        """
        if not series_list:
            raise ValueError("series_list tidak boleh kosong.")
        if horizon < 1 or horizon > self.max_horizon:
            raise ValueError(f"horizon harus di antara 1 dan {self.max_horizon}.")

        inputs = []
        for idx, seq in enumerate(series_list):
            arr = np.asarray(seq, dtype=np.float32)
            if arr.ndim != 1 or arr.size == 0:
                raise ValueError(f"Deret waktu ke-{idx} harus berupa array 1D yang tidak kosong.")
            if not np.all(np.isfinite(arr)):
                raise ValueError(f"Deret waktu ke-{idx} mengandung nilai NaN atau Infinity.")
            inputs.append(arr)

        self.load()
        t0 = time.perf_counter()
        with self._infer_lock:
            point_forecast, quantile_forecast = self._model.forecast(
                horizon=horizon,
                inputs=inputs,
            )
        inference_ms = int(round((time.perf_counter() - t0) * 1000))
        return point_forecast, quantile_forecast, inference_ms
