"""Wrapper modul TimesFM untuk zero-shot time-series forecasting di SUSUNO."""

from __future__ import annotations

import os
from typing import Sequence

import numpy as np


DEFAULT_MODEL_ID = os.getenv("TIMESFM_MODEL_ID", "google/timesfm-2.5-200m-pytorch")
DEFAULT_MAX_CONTEXT = int(os.getenv("TIMESFM_MAX_CONTEXT", "1024"))
DEFAULT_MAX_HORIZON = int(os.getenv("TIMESFM_MAX_HORIZON", "256"))


class TimesFMForecaster:
    """Lazy-loading wrapper untuk TimesFM 2.5 PyTorch."""

    def __init__(
        self,
        model_id: str = DEFAULT_MODEL_ID,
        max_context: int = DEFAULT_MAX_CONTEXT,
        max_horizon: int = DEFAULT_MAX_HORIZON,
        torch_compile: bool = False,
        infer_is_positive: bool = True,
    ) -> None:
        self.model_id = model_id
        self.max_context = max_context
        self.max_horizon = max_horizon
        self.torch_compile = torch_compile
        self.infer_is_positive = infer_is_positive
        self._model = None

    def load(self) -> None:
        """Memuat checkpoint TimesFM dan mengompilasi konfigurasi forecast."""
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
    ) -> tuple[np.ndarray, np.ndarray]:
        """Menjalankan zero-shot forecast untuk satu atau lebih deret waktu.

        Args:
            series_list: Kumpulan deret waktu historis (masing-masing minimal 1 nilai).
            horizon: Jumlah langkah prediksi ke depan (1 s.d. max_horizon).

        Returns:
            Tuple (point_forecast, quantile_forecast) sebagai numpy array.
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
        point_forecast, quantile_forecast = self._model.forecast(
            horizon=horizon,
            inputs=inputs,
        )
        return point_forecast, quantile_forecast
