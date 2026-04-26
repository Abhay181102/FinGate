"""build the 8 daily features the hmm uses to spot regimes."""

import numpy as np
import pandas as pd


def compute_hmm_features(
    prices_df: pd.DataFrame,
    vix_df: pd.DataFrame = None,
    tnx_df: pd.DataFrame = None,
    irx_df: pd.DataFrame = None,
    rsp_df: pd.DataFrame = None,
    spy_df: pd.DataFrame = None,
    return_index: bool = False,
):
    """compute the 8 features as a numpy array."""
    close = prices_df["Close"].copy()

    # rsi(14)
    delta = close.diff()
    gain = delta.where(delta > 0, 0.0).rolling(14).mean()
    loss = (-delta.where(delta < 0, 0.0)).rolling(14).mean()
    rs = gain / loss.replace(0, np.nan)
    rsi = 100 - (100 / (1 + rs))

    # price vs 50 day moving average
    ma50 = close.rolling(50).mean()
    ma_ratio = close / ma50

    # 50 vs 250 day moving average
    ma250 = close.rolling(250).mean()
    ma_crossover = ma50 / ma250

    # annualised vol from 20 days of returns
    returns = close.pct_change()
    volatility = returns.rolling(20).std() * np.sqrt(252)

    # drawdown from the rolling peak
    peak = close.cummax()
    drawdown = (close - peak) / peak

    base_features = [rsi, ma_ratio, ma_crossover, volatility, drawdown]

    # 3 macro features on top, only added if we have the data
    has_macro = (
        vix_df is not None and len(vix_df) > 0
        and tnx_df is not None and len(tnx_df) > 0
        and irx_df is not None and len(irx_df) > 0
        and rsp_df is not None and len(rsp_df) > 0
    )

    if has_macro:
        # line up all the macro series with the price dates
        idx = close.index

        # vix level
        vix_close = vix_df["Close"].reindex(idx, method="ffill")

        # 10yr minus 3 month yield
        tnx_close = tnx_df["Close"].reindex(idx, method="ffill")
        irx_close = irx_df["Close"].reindex(idx, method="ffill")
        yield_curve_slope = tnx_close - irx_close

        # spy vs rsp tells us if cap-weighted is leading equal-weight
        spy_close = spy_df["Close"].reindex(idx, method="ffill") if spy_df is not None else close
        rsp_close = rsp_df["Close"].reindex(idx, method="ffill")
        market_breadth = spy_close / rsp_close

        base_features.extend([vix_close, yield_curve_slope, market_breadth])

    # stack and drop any rows with NaN
    features = np.column_stack([f.values for f in base_features])
    valid_mask = ~np.isnan(features).any(axis=1)
    valid_features = features[valid_mask]

    expected_n = 8
    actual_n = valid_features.shape[1] if valid_features is not None else 0
    if actual_n < expected_n:
        import logging
        logging.warning(
            f"[HMM] Feature count mismatch: "
            f"got {actual_n}, expected {expected_n}. "
            f"Macro data fetch likely failed."
        )
        if return_index:
            return None, None
        return None

    if return_index:
        valid_dates = close.index[valid_mask]
        return valid_features, valid_dates
    return valid_features
