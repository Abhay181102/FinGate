"""run the hmm to detect the current regime, with a daily disk cache."""

import json
import logging
import os
import time
from datetime import date, datetime, timedelta
from typing import Optional

import joblib
import numpy as np
import pandas as pd
import yfinance as yf

from services.feature_engineering import compute_hmm_features
from shared.constants import REGIME_LABELS

logger = logging.getLogger(__name__)

CACHE_FILE = os.path.join(os.path.dirname(__file__), "..", "cache", "regime_cache.json")
PRICES_CACHE_DIR = os.path.join(os.path.dirname(__file__), "..", "cache", "prices")
HMM_MODEL_PATH = os.path.join(os.path.dirname(__file__), "..", "models", "hmm_model.pkl")

# a small floor so the ui never shows a hard 100/0/0/0/0 split
MIN_REGIME_PROB = 1.0  # percent


def _apply_probability_floor(probs_pct: dict) -> dict:
    """clip each probability to the floor and rescale back to 100."""
    if not probs_pct:
        return probs_pct
    floored = {k: max(float(v), MIN_REGIME_PROB) for k, v in probs_pct.items()}
    total = sum(floored.values())
    if total <= 0:
        return probs_pct
    scaled = {k: round(v * 100.0 / total, 1) for k, v in floored.items()}
    residue = round(100.0 - sum(scaled.values()), 1)
    if abs(residue) > 0.001:
        largest = max(scaled, key=scaled.get)
        scaled[largest] = round(scaled[largest] + residue, 1)
    return scaled


def _get_cache_key(model_path: str = HMM_MODEL_PATH) -> str:
    """cache key uses today's date plus the pickle mtime."""
    today = datetime.now().strftime("%Y-%m-%d")
    try:
        mtime = str(int(os.path.getmtime(model_path)))
    except (FileNotFoundError, OSError):
        mtime = "0"
    return f"{today}_{mtime}"


MACRO_TICKERS = ["^VIX", "^TNX", "^IRX", "RSP"]


def fetch_prices(ticker: str, start: str, end: str) -> pd.DataFrame:
    """get prices with a disk cache and a few yahoo fallbacks."""
    os.makedirs(PRICES_CACHE_DIR, exist_ok=True)

    safe_ticker = ticker.replace("-", "_").replace("^", "_")
    cache_path = os.path.join(PRICES_CACHE_DIR, f"{safe_ticker}_{start}_{end}.csv")

    if os.path.exists(cache_path):
        age_hours = (time.time() - os.path.getmtime(cache_path)) / 3600
        if age_hours < 24:
            df = pd.read_csv(cache_path, index_col=0, parse_dates=True)
            if len(df) > 0:
                return df

    # try the yahoo chart api first
    try:
        import requests as req

        start_ts = int(datetime.strptime(start, "%Y-%m-%d").timestamp())
        end_ts = int(datetime.strptime(end, "%Y-%m-%d").timestamp())
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
        params = {"period1": start_ts, "period2": end_ts, "interval": "1d"}
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
        resp = req.get(url, headers=headers, params=params, timeout=15)
        resp.raise_for_status()
        chart = resp.json()["chart"]["result"][0]
        timestamps = chart["timestamp"]
        quotes = chart["indicators"]["quote"][0]

        data = pd.DataFrame({
            "Open": quotes["open"],
            "High": quotes["high"],
            "Low": quotes["low"],
            "Close": quotes["close"],
            "Volume": quotes["volume"],
        }, index=pd.to_datetime(timestamps, unit="s"))
        data.index.name = "Date"

        if len(data) > 0:
            data.to_csv(cache_path)
            return data
    except Exception:
        pass

    # fall back to yf.download
    try:
        data = yf.download(ticker, start=start, end=end, progress=False)
        if len(data) > 0:
            if isinstance(data.columns, pd.MultiIndex):
                data.columns = data.columns.get_level_values(0)
            data.to_csv(cache_path)
            return data
    except Exception:
        pass

    # last resort, the ticker history method
    try:
        data = yf.Ticker(ticker).history(start=start, end=end)
        if len(data) > 0:
            data.to_csv(cache_path)
            return data
    except Exception:
        pass

    return pd.DataFrame()


def _fetch_macro_data(start: str, end: str) -> dict:
    """grab the vix, yield curve and breadth tickers."""
    macro = {}
    ticker_map = {
        "^VIX": "vix_df",
        "^TNX": "tnx_df",
        "^IRX": "irx_df",
        "RSP": "rsp_df",
    }
    for ticker, key in ticker_map.items():
        macro[key] = fetch_prices(ticker, start, end)
    return macro


def load_hmm_model() -> tuple:
    """load the hmm pickle and unpack the bits we need."""
    hmm_data = joblib.load(HMM_MODEL_PATH)
    n_features = hmm_data.get("n_features", 5)
    scaler = hmm_data.get("scaler")
    if scaler is None:
        logger.warning(
            "HMM pickle has no scaler, retrain to enable z-score scaling."
        )
    return hmm_data["model"], hmm_data["state_map"], n_features, scaler


def _apply_scaler(features: np.ndarray, scaler) -> np.ndarray:
    """run the fitted scaler if there is one."""
    if scaler is None:
        return features
    return scaler.transform(features)


def detect_regime(force_refresh: bool = False, include_probabilities: bool = False):
    """work out today's regime, using a daily disk cache."""
    os.makedirs(os.path.dirname(CACHE_FILE), exist_ok=True)

    # the cache key bakes in the pickle mtime so retrains invalidate it
    if not force_refresh and os.path.exists(CACHE_FILE):
        try:
            with open(CACHE_FILE, "r") as f:
                cache = json.load(f)
            if cache.get("cache_key") == _get_cache_key():
                if include_probabilities and "probabilities" in cache:
                    return cache["regime"], cache["probabilities"]
                elif include_probabilities:
                    pass
                else:
                    return cache["regime"]
        except (json.JSONDecodeError, KeyError):
            pass

    # need a chunk of history for the long moving average
    end_date = date.today().strftime("%Y-%m-%d")
    start_date = (date.today() - timedelta(days=500)).strftime("%Y-%m-%d")

    prices = fetch_prices("SPY", start_date, end_date)

    state_map = None
    try:
        if len(prices) > 0:
            _mdl, state_map, _nf, _sc = load_hmm_model()
    except Exception:
        state_map = None

    try:
        n = len(state_map)
        equal_prob = round(100.0 / n, 1)
        default_probs = {
            label: equal_prob
            for label in state_map.values()
        }
    except Exception:
        default_probs = {
            "Bull": 20.0, "Bear": 20.0,
            "Neutral": 20.0,
            "High_Volatility": 20.0,
            "Recovery": 20.0,
        }

    if len(prices) == 0:
        if include_probabilities:
            return "Neutral", default_probs
        return "Neutral"

    model, state_map, n_features, scaler = load_hmm_model()

    macro_kwargs = {}
    if n_features == 8:
        macro = _fetch_macro_data(start_date, end_date)
        macro_kwargs = {**macro, "spy_df": prices}

    features = compute_hmm_features(prices, **macro_kwargs)

    # tell the caller it's unavailable rather than silently saying neutral
    if features is None or (
        hasattr(features, "shape") and features.shape[1] != n_features
    ):
        logger.error(
            "[HMM] Regime detection unavailable: "
            "insufficient market data features."
        )
        fallback_labels = (
            list(state_map.values()) if state_map
            else ["Bull", "Bear", "Neutral",
                  "High_Volatility", "Recovery"]
        )
        unavailable = {
            "regime": "Unavailable",
            "probabilities": {label: 0.0 for label in fallback_labels},
            "confidence": 0,
            "isAvailable": False,
            "error": (
                "Regime detection temporarily unavailable."
                " Macro market data (VIX/Yield curve) "
                "could not be fetched."
            ),
        }
        if include_probabilities:
            return unavailable
        return "Unavailable"

    if len(features) == 0:
        if include_probabilities:
            return "Neutral", default_probs
        return "Neutral"

    features_scaled = _apply_scaler(features, scaler)

    states = model.predict(features_scaled)
    current_state = int(states[-1])
    regime = state_map.get(current_state, "Neutral")

    # several states can share a label, sum the posteriors then round once
    probabilities = default_probs.copy()
    try:
        posteriors = model.predict_proba(features_scaled)
        last_probs = posteriors[-1]
        raw_probs: dict = {}
        for state_idx, label in state_map.items():
            if state_idx < len(last_probs):
                raw_probs[label] = (
                    raw_probs.get(label, 0.0)
                    + float(last_probs[state_idx]) * 100.0
                )
        probabilities = {label: round(v, 1) for label, v in raw_probs.items()}
        for label in state_map.values():
            probabilities.setdefault(label, 0.0)
        _prob_total = sum(probabilities.values())
        if abs(_prob_total - 100.0) > 0.1:
            logger.warning(
                "detect_regime: probabilities sum to %.2f%% pre-floor "
                "(expected ~100) - labels=%s",
                _prob_total, sorted(set(state_map.values())),
            )
        probabilities = _apply_probability_floor(probabilities)
    except Exception:
        probabilities = {label: (100.0 if label == regime else 0.0) for label in state_map.values()}
        probabilities = _apply_probability_floor(probabilities)

    with open(CACHE_FILE, "w") as f:
        json.dump({
            "cache_key": _get_cache_key(),
            "date": str(date.today()),
            "regime": regime,
            "probabilities": probabilities,
        }, f)

    if include_probabilities:
        return regime, probabilities
    return regime


def detect_regime_for_date(
    prices_df: pd.DataFrame,
    target_date: str,
    model,
    state_map: dict,
    macro_data: dict = None,
    scaler=None,
) -> str:
    """detect the regime on a past date using only data up to that date."""
    mask = prices_df.index <= pd.Timestamp(target_date)
    historical = prices_df[mask]

    if len(historical) < 260:
        return "Neutral"

    macro_kwargs = {}
    if macro_data:
        ts = pd.Timestamp(target_date)
        for key in ["vix_df", "tnx_df", "irx_df", "rsp_df", "spy_df"]:
            if key in macro_data and len(macro_data[key]) > 0:
                df = macro_data[key]
                macro_kwargs[key] = df[df.index <= ts]

    features = compute_hmm_features(historical, **macro_kwargs)
    if len(features) == 0:
        return "Neutral"

    features_scaled = _apply_scaler(features, scaler)
    states = model.predict(features_scaled)
    current_state = int(states[-1])
    return state_map.get(current_state, "Neutral")


def detect_regimes_batch(
    prices_df: pd.DataFrame,
    dates: list,
    model,
    state_map: dict,
    macro_data: dict = None,
    scaler=None,
) -> list:
    """detect the regime on a list of past dates."""
    regimes = []
    for d in dates:
        regime = detect_regime_for_date(
            prices_df, str(d), model, state_map, macro_data=macro_data, scaler=scaler
        )
        regimes.append({"date": str(d), "regime": regime})
    return regimes
