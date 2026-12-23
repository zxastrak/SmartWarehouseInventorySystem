"""Skrip uji coba lokal TimesFM untuk data simulasi stok keluar harian."""

from __future__ import annotations

import numpy as np

from forecaster import TimesFMForecaster


def main() -> None:
    # Simulasi 30 hari histori permintaan harian untuk 2 SKU
    rng = np.random.default_rng(42)
    sku_a_history = (20 + np.sin(np.linspace(0, 4 * np.pi, 30)) * 5 + rng.normal(0, 1.5, 30)).clip(min=0)
    sku_b_history = np.linspace(10, 35, 30) + rng.normal(0, 2.0, 30)

    forecaster = TimesFMForecaster()
    print(f"Memuat model: {forecaster.model_id} ...")
    point_fc, quantile_fc = forecaster.forecast(
        series_list=[sku_a_history.tolist(), sku_b_history.tolist()],
        horizon=7,
    )

    print("Point Forecast shape:", point_fc.shape)
    print("Quantile Forecast shape:", quantile_fc.shape)
    print("Prediksi 7 hari SKU-A:", np.round(point_fc[0], 2).tolist())
    print("Prediksi 7 hari SKU-B:", np.round(point_fc[1], 2).tolist())


if __name__ == "__main__":
    main()
