"""shared constants used across the ml service."""

# 5 market regimes the hmm can emit
REGIME_LABELS = {
    "Bull":            "Bull",
    "Bear":            "Bear",
    "Neutral":         "Neutral",
    "High_Volatility": "High Volatility",
    "Recovery":        "Recovery",
}

RISK_PROFILES = ["Conservative", "Moderate", "Aggressive"]

ASSET_CLASSES = ["stocks", "etfs", "bonds", "commodities", "crypto", "savings"]

ASSET_TICKERS = {
    "stocks": "SPY",
    "etfs": "QQQ",
    "bonds": "AGG",
    "commodities": "GLD",
    "crypto": "BTC-USD",
    "savings": None,
}

STATIC_RISK_ALLOCATIONS = {
    "Conservative": {
        "stocks": 10.0,
        "etfs": 10.0,
        "bonds": 35.0,
        "commodities": 15.0,
        "crypto": 0.0,
        "savings": 30.0,
    },
    "Moderate": {
        "stocks": 20.0,
        "etfs": 20.0,
        "bonds": 25.0,
        "commodities": 10.0,
        "crypto": 5.0,
        "savings": 20.0,
    },
    "Aggressive": {
        "stocks": 30.0,
        "etfs": 25.0,
        "bonds": 10.0,
        "commodities": 7.0,
        "crypto": 13.0,
        "savings": 15.0,
    },
}

# tickers we can pick from
SECURITY_UNIVERSE = {
    "etfs": [
        "QQQ", "VUG", "XLK", "ARKK", "SMH",
        "SPY", "VTI", "SCHD", "VYM", "IXUS",
        "AGG", "GLD", "SLV", "TLT", "VNQ",
    ],
    "bonds": [
        "SHY", "VCSH", "SCHR", "BND", "AGG",
        "GOVT", "TLT", "LQD", "HYG", "TIPS",
    ],
    "commodities": ["GLD", "SLV", "USO", "PDBC", "GLTR"],
    "crypto": ["BTC-USD", "ETH-USD", "SOL-USD", "BNB-USD", "XRP-USD"],
    "stocks": {
        "growth": ["NVDA", "AAPL", "MSFT", "GOOGL", "META"],
        "quality": ["AMZN", "V", "MA", "JPM", "BRK-B"],
        "defensive": ["JNJ", "PG", "KO", "WMT", "MCD"],
        "dividend": ["VZ", "PEP", "MRK", "NEE", "O"],
    },
}

# which tickers each risk profile is allowed to hold
RISK_SECURITY_FILTERS = {
    "Conservative": {
        "stock_styles": ["defensive", "dividend"],
        "etfs": ["AGG", "GLD", "TLT", "SHY", "BND", "GOVT", "VYM", "SCHD"],
        "crypto": [],
        "commodities": ["GLD", "GLTR"],
    },
    "Moderate": {
        "stock_styles": ["quality", "defensive"],
        "etfs": ["SPY", "VTI", "SCHD", "BND", "AGG", "VYM", "GLD"],
        "crypto": ["BTC-USD"],
        "commodities": ["PDBC", "GLD"],
    },
    "Aggressive": {
        "stock_styles": ["growth", "quality", "defensive", "dividend"],
        "etfs": ["QQQ", "VUG", "XLK", "ARKK", "SMH", "SPY", "VTI"],
        "crypto": ["BTC-USD", "ETH-USD", "SOL-USD", "BNB-USD", "XRP-USD"],
        "commodities": ["GLD", "SLV", "USO", "PDBC", "GLTR"],
    },
}

# how many picks per regime and what to bias towards
REGIME_SELECTION_RULES = {
    "Bull": {"bias": "growth", "top_n": 3},
    "Bear": {"bias": "defensive", "top_n": 2},
    "High Volatility": {"bias": "safe_haven", "top_n": 1},
    "Neutral": {"bias": "balanced", "top_n": 2},
    "Recovery": {"bias": "quality", "top_n": 2},
}

SAVINGS_ANNUAL_RATE = 0.045
