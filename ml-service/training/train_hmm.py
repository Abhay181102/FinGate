"""train the gaussian hmm on spy + macro features."""

import os
import sys
import warnings

import joblib
import numpy as np
import pandas as pd
from hmmlearn.hmm import GaussianHMM
from sklearn.preprocessing import StandardScaler

# add the parent directory to the import path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from services.feature_engineering import compute_hmm_features

warnings.filterwarnings("ignore", category=DeprecationWarning)

# 6 states chosen by a bic sweep, see evaluate_n_states.py
N_STATES = 6
N_ITER = 200
# fixed seed so retraining lands in the same local optimum
RANDOM_STATE = 9999

# tickers we need for the 8 features
MACRO_TICKERS = {
    "SPY": "S&P 500",
    "^VIX": "VIX",
    "^TNX": "10-Year Treasury Yield",
    "^IRX": "3-Month Treasury Yield",
    "RSP": "Equal-Weight S&P 500",
}


def _fetch_direct_api(ticker: str, start: str, end: str) -> pd.DataFrame:
    """grab daily price data straight from yahoo's chart api."""
    import requests
    from datetime import datetime

    start_ts = int(datetime.strptime(start, "%Y-%m-%d").timestamp())
    end_ts = int(datetime.strptime(end, "%Y-%m-%d").timestamp())
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
    params = {"period1": start_ts, "period2": end_ts, "interval": "1d"}
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}

    resp = requests.get(url, headers=headers, params=params, timeout=30)
    resp.raise_for_status()
    result = resp.json()["chart"]["result"][0]
    timestamps = result["timestamp"]
    quotes = result["indicators"]["quote"][0]

    df = pd.DataFrame({
        "Open": quotes["open"],
        "High": quotes["high"],
        "Low": quotes["low"],
        "Close": quotes["close"],
        "Volume": quotes["volume"],
    }, index=pd.to_datetime(timestamps, unit="s"))
    df.index.name = "Date"
    return df.dropna()


def _fetch_ticker(ticker: str, start: str, end: str) -> pd.DataFrame:
    """try the direct api first, then fall back to yfinance."""
    print(f"  Fetching {MACRO_TICKERS.get(ticker, ticker)} ({ticker}) via direct API...")
    try:
        data = _fetch_direct_api(ticker, start, end)
        if len(data) >= 260:
            print(f"    Got {len(data)} rows from direct API")
            return data
        else:
            print(f"    Insufficient data ({len(data)} rows)")
    except Exception as e:
        print(f"    Direct API failed: {e}")

    # fall back to yfinance
    try:
        import yfinance as yf
        print(f"    Trying yfinance fallback...")
        data = yf.download(ticker, start=start, end=end, progress=False, timeout=30)
        if isinstance(data.columns, pd.MultiIndex):
            data.columns = data.columns.get_level_values(0)
        if len(data) >= 260:
            print(f"    Got {len(data)} rows from yfinance")
            return data
    except Exception as e:
        print(f"    yfinance failed: {e}")

    print(f"    WARNING: Could not fetch {ticker}")
    return pd.DataFrame()


def fetch_raw_data(start: str = "2000-01-01", end: str = "2024-12-31") -> dict:
    """grab every price series we need in one go."""
    print(f"Fetching raw data from {start} to {end}...")
    return {
        "SPY": _fetch_ticker("SPY", start, end),
        "VIX": _fetch_ticker("^VIX", start, end),
        "TNX": _fetch_ticker("^TNX", start, end),
        "IRX": _fetch_ticker("^IRX", start, end),
        "RSP": _fetch_ticker("RSP", start, end),
        "EWU": _fetch_ticker("EWU", start, end),
    }


def build_features_with_dates(raw: dict) -> tuple:
    """build the feature matrix and the matching dates, for walk-forward splits."""
    combined_features = []
    combined_dates = []

    spy_data = raw["SPY"]
    vix_data = raw["VIX"]
    tnx_data = raw["TNX"]
    irx_data = raw["IRX"]
    rsp_data = raw["RSP"]
    ewu_data = raw["EWU"]
    has_macro = all(len(d) > 0 for d in [vix_data, tnx_data, irx_data, rsp_data])

    for label, px_data in [("SPY", spy_data), ("EWU", ewu_data)]:
        if len(px_data) == 0:
            continue
        if has_macro:
            feats, dates = compute_hmm_features(
                px_data, vix_df=vix_data, tnx_df=tnx_data,
                irx_df=irx_data, rsp_df=rsp_data, spy_df=spy_data,
                return_index=True,
            )
        else:
            feats, dates = compute_hmm_features(px_data, return_index=True)
        print(f"  {label}: {len(feats)} feature rows (dates {dates[0].date()}..{dates[-1].date()})")
        combined_features.append(feats)
        combined_dates.append(dates)

    if not combined_features:
        raise RuntimeError("No data to build features from")
    all_features = np.vstack(combined_features)
    all_dates = pd.DatetimeIndex(np.concatenate([d.values for d in combined_dates]))
    return all_features, all_dates


def build_features(raw: dict, end_date: str = None) -> np.ndarray:
    """build the training matrix, optionally cut off at end_date."""
    def _truncate(df):
        if end_date is None or len(df) == 0:
            return df
        return df[df.index <= pd.Timestamp(end_date)]

    spy_data = _truncate(raw["SPY"])
    vix_data = _truncate(raw["VIX"])
    tnx_data = _truncate(raw["TNX"])
    irx_data = _truncate(raw["IRX"])
    rsp_data = _truncate(raw["RSP"])
    ewu_data = _truncate(raw["EWU"])

    combined_features = []
    has_macro = all(len(d) > 0 for d in [vix_data, tnx_data, irx_data, rsp_data])

    if len(spy_data) > 0:
        if has_macro:
            features = compute_hmm_features(
                spy_data, vix_df=vix_data, tnx_df=tnx_data,
                irx_df=irx_data, rsp_df=rsp_data, spy_df=spy_data,
            )
            print(f"  SPY (8 features): {len(features)} rows")
        else:
            print("  WARNING: Missing macro data, falling back to 5 features for SPY")
            features = compute_hmm_features(spy_data)
            print(f"  SPY (5 features): {len(features)} rows")
        combined_features.append(features)

    if len(ewu_data) > 0:
        if has_macro:
            features = compute_hmm_features(
                ewu_data, vix_df=vix_data, tnx_df=tnx_data,
                irx_df=irx_data, rsp_df=rsp_data, spy_df=spy_data,
            )
            print(f"  EWU (8 features): {len(features)} rows")
        else:
            features = compute_hmm_features(ewu_data)
            print(f"  EWU (5 features): {len(features)} rows")
        combined_features.append(features)

    if not combined_features:
        raise RuntimeError("No training data could be fetched")
    return np.vstack(combined_features)


def fetch_training_data() -> np.ndarray:
    """fetch and build the full feature matrix for 2000-2024."""
    return build_features(fetch_raw_data())


def label_states(
    model: GaussianHMM,
    n_features: int = 8,
    n_states: int = None,
    empirical_stats: dict = None,
) -> dict:
    """give each hidden state a regime label."""
    k = int(n_states) if n_states is not None else model.means_.shape[0]

    if empirical_stats is not None:
        return _label_states_empirical(empirical_stats, k)

    return _label_states_by_feature_means(model.means_, n_features, k)


def _label_states_empirical(stats: dict, k: int) -> dict:
    """label each state using actual return/vol/drawdown stats."""
    state_map: dict = {}
    assigned: set = set()

    reached = [i for i in range(k) if stats.get(i, {}).get("n_days", 0) > 0]
    unreachable = [i for i in range(k) if i not in reached]

    if not reached:
        # no state ever fired, label everything neutral as a safe default
        for idx in unreachable:
            state_map[idx] = "Neutral"
        return state_map

    returns = {i: float(stats[i]["ann_return"]) for i in reached}
    vols = {i: float(stats[i]["ann_vol"]) for i in reached}
    dds = {i: float(stats[i]["max_dd"]) for i in reached}

    # high vol: highest vol and negative return, skipped if no state fits
    negative_states = [i for i in reached if returns[i] < 0]
    if negative_states:
        hv_idx = max(negative_states, key=lambda i: vols[i])
        state_map[hv_idx] = "High Volatility"
        assigned.add(hv_idx)

    # bear: deepest drawdown left
    remaining = [i for i in reached if i not in assigned]
    if remaining:
        bear_idx = min(remaining, key=lambda i: dds[i])
        state_map[bear_idx] = "Bear"
        assigned.add(bear_idx)

    # bull: highest return + shallow drawdown
    remaining = [i for i in reached if i not in assigned]
    if remaining:
        shallow = [i for i in remaining if dds[i] > -15.0]
        pool = shallow if shallow else remaining
        bull_idx = max(pool, key=lambda i: returns[i])
        state_map[bull_idx] = "Bull"
        assigned.add(bull_idx)

    # recovery: high vol but positive return, otherwise skipped
    remaining = [i for i in reached if i not in assigned]
    if remaining:
        candidates = [i for i in remaining if vols[i] > 15.0 and returns[i] > 0]
        if candidates:
            recovery_idx = max(candidates, key=lambda i: returns[i])
            state_map[recovery_idx] = "Recovery"
            assigned.add(recovery_idx)

    # neutral: lowest vol left
    remaining = [i for i in reached if i not in assigned]
    if remaining:
        neutral_idx = min(remaining, key=lambda i: vols[i])
        state_map[neutral_idx] = "Neutral"
        assigned.add(neutral_idx)

    # anything else falls through to neutral, which has zero tilts
    for idx in reached:
        if idx not in assigned:
            s = stats[idx]
            warnings.warn(
                f"HMM state {idx} is a leftover, labelled 'Neutral' "
                f"(fallback). Empirical: ann_return={s['ann_return']:+.2f}%, "
                f"ann_vol={s['ann_vol']:.2f}%, max_dd={s['max_dd']:.2f}%, "
                f"n_days={s['n_days']}",
                RuntimeWarning,
                stacklevel=2,
            )
            state_map[idx] = "Neutral"
            assigned.add(idx)

    for idx in unreachable:
        warnings.warn(
            f"HMM state {idx} has 0 training days (Viterbi-unreachable); "
            "labelling as 'Neutral' (fallback, unreachable live)",
            RuntimeWarning,
            stacklevel=2,
        )
        state_map[idx] = "Neutral"

    return state_map


def _label_states_by_feature_means(means: np.ndarray, n_features: int, k: int) -> dict:
    """fallback labeller that uses raw feature means."""
    state_map: dict = {}
    assigned: set = set()

    # high vol: highest vix (or realised vol if no macro)
    hv_feature_idx = 5 if n_features >= 8 else 3
    vol_idx = int(np.argmax(means[:, hv_feature_idx]))
    state_map[vol_idx] = "High Volatility"
    assigned.add(vol_idx)

    # bear: lowest ma ratio left
    remaining = [i for i in range(k) if i not in assigned]
    if remaining:
        ma_ratios = {i: means[i, 1] for i in remaining}
        bear_idx = min(ma_ratios, key=ma_ratios.get)
        state_map[bear_idx] = "Bear"
        assigned.add(bear_idx)

    # bull: highest ma ratio left
    remaining = [i for i in range(k) if i not in assigned]
    if remaining:
        ma_ratios = {i: means[i, 1] for i in remaining}
        bull_idx = max(ma_ratios, key=ma_ratios.get)
        state_map[bull_idx] = "Bull"
        assigned.add(bull_idx)

    # recovery: deepest mean drawdown left
    remaining = [i for i in range(k) if i not in assigned]
    if k >= 6 and len(remaining) >= 2:
        drawdowns = {i: means[i, 4] for i in remaining}
        recovery_idx = min(drawdowns, key=drawdowns.get)
        state_map[recovery_idx] = "Recovery"
        assigned.add(recovery_idx)

    # rest are neutral
    for idx in range(k):
        if idx not in assigned:
            state_map[int(idx)] = "Neutral"

    return state_map


def compute_empirical_state_stats(
    states: np.ndarray,
    daily_returns: np.ndarray,
    k: int,
) -> dict:
    """per-state stats: annualised return, vol, max drawdown and day count."""
    out: dict = {}
    for i in range(k):
        mask = states == i
        rets = pd.Series(daily_returns[mask]).dropna()
        if len(rets) == 0:
            out[i] = {"ann_return": 0.0, "ann_vol": 0.0, "max_dd": 0.0, "n_days": 0}
            continue

        ann_ret = float(rets.mean() * 252 * 100)
        ann_vol = float(rets.std() * np.sqrt(252) * 100)
        cum = (1.0 + rets).cumprod()
        peak = cum.cummax()
        max_dd = float(((cum - peak) / peak).min() * 100)
        out[i] = {
            "ann_return": ann_ret,
            "ann_vol": ann_vol,
            "max_dd": max_dd,
            "n_days": int(mask.sum()),
        }
    return out


def train_from_features(features: np.ndarray, output_name: str = "hmm_model.pkl",
                        training_end: str = None, n_states: int = None) -> dict:
    """fit the hmm and save the pickle."""
    n_features = features.shape[1]
    k = int(n_states) if n_states is not None else N_STATES
    print(f"\n[{output_name}] Feature samples: {len(features)}, shape: {features.shape}, N_STATES={k}")

    # fit the scaler on training data, persist it in the pickle for inference
    scaler = StandardScaler()
    features_scaled = scaler.fit_transform(features)

    model = GaussianHMM(
        n_components=k,
        covariance_type="full",
        n_iter=N_ITER,
        random_state=RANDOM_STATE,
        verbose=False,
    )
    model.fit(features_scaled)

    state_map = label_states(model, n_features, n_states=k)

    feature_names = ["RSI", "MA_ratio", "MA_crossover", "Volatility", "Drawdown"]
    if n_features == 8:
        feature_names += ["VIX", "Yield_Curve_Slope", "Market_Breadth"]

    # un-scale the means so the print-out is readable
    raw_means = scaler.inverse_transform(model.means_)

    print(f"[{output_name}] State labelling (means shown in original feature space):")
    for state_idx, label in sorted(state_map.items()):
        parts = [f"{name}: {raw_means[state_idx][i]:.2f}" for i, name in enumerate(feature_names)]
        print(f"  State {state_idx} -> {label:16s}  {', '.join(parts)}")

    states = model.predict(features_scaled)
    state_counts = np.bincount(states, minlength=k)
    print(f"[{output_name}] State distribution:")
    for i in range(k):
        label = state_map.get(i, f"State {i}")
        pct = state_counts[i] / len(states) * 100
        print(f"  {label:16s} {state_counts[i]:5d} ({pct:.1f}%)")

    # log-likelihood on the same scaled features used for fitting
    train_ll = float(model.score(features_scaled))
    print(f"[{output_name}] Train log-likelihood: {train_ll:.2f} (n_samples={len(features_scaled)})")

    os.makedirs("models", exist_ok=True)
    model_path = os.path.join("models", output_name)
    payload = {
        "model": model,
        "scaler": scaler,
        "state_map": state_map,
        "n_features": n_features,
        "n_states": k,
        "feature_names": feature_names,
        "training_end_date": training_end,
        "n_samples": int(len(features)),
        "train_log_likelihood": train_ll,
    }
    joblib.dump(payload, model_path)
    print(f"[{output_name}] Saved to {model_path} (training_end={training_end})\n")
    return payload


def train():
    """train one model on the full 2000-2024 data."""
    features = fetch_training_data()
    train_from_features(features, output_name="hmm_model.pkl", training_end="2024-12-31")


if __name__ == "__main__":
    train()
