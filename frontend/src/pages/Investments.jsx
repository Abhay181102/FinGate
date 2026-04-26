import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  getRecommendation,
  getRegimeAllocations,
  getSecurities,
  getRiskMetrics,
  getComparison,
  calculateBudget,
  getProfile,
} from '../services/api';
import {
  TrendingUp, TrendingDown, Lock, AlertTriangle, Shield, Check,
  Info, Sparkles, Calendar, Flame, Zap, Activity,
  BarChart3, Target, CalendarClock, Search, ChevronRight,
} from 'lucide-react';
import {
  PieChart, Pie, Cell, ResponsiveContainer, Sector,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine,
} from 'recharts';

// shared style tokens
const ASSET_COLORS = {
  stocks: '#3b82f6', etfs: '#8b5cf6', bonds: '#10b981',
  commodities: '#f59e0b', crypto: '#ef4444', savings: '#64748b',
};
const ASSET_LABELS = {
  stocks: 'Stocks', etfs: 'ETFs', bonds: 'Bonds',
  commodities: 'Commodities', crypto: 'Crypto', savings: 'Savings',
};
const ASSET_ORDER = ['stocks', 'etfs', 'bonds', 'commodities', 'crypto', 'savings'];

const REGIME_META = {
  Bull: { color: 'emerald', icon: Flame, note: 'Trending up with positive momentum - the model leans into growth.' },
  Bear: { color: 'red', icon: TrendingDown, note: 'Declining prices and negative momentum - shift to defence.' },
  'High Volatility': { color: 'amber', icon: Zap, note: 'Elevated uncertainty - reduce risk, favour safe havens.' },
  Neutral: { color: 'slate', icon: Activity, note: 'No clear directional signal - stick to the strategic baseline.' },
  Recovery: { color: 'blue', icon: TrendingUp, note: 'Volatile uptrend - quality bias as conditions stabilise.' },
  Unavailable: { color: 'gray', icon: Info, note: 'Regime detection temporarily unavailable.' },
};

const REGIME_BADGE = {
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  red: 'bg-red-100 text-red-800 border-red-200',
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  slate: 'bg-slate-100 text-slate-800 border-slate-200',
  blue: 'bg-blue-100 text-blue-800 border-blue-200',
  gray: 'bg-gray-100 text-gray-800 border-gray-200',
};

const REGIME_ICON_BG = {
  emerald: 'bg-emerald-50 text-emerald-600',
  red: 'bg-red-50 text-red-600',
  amber: 'bg-amber-50 text-amber-600',
  slate: 'bg-slate-50 text-slate-600',
  blue: 'bg-blue-50 text-blue-600',
  gray: 'bg-gray-50 text-gray-600',
};

const REGIME_FILL = {
  Bull: 'rgba(16, 185, 129, 0.28)',
  Bear: 'rgba(239, 68, 68, 0.28)',
  'High Volatility': 'rgba(245, 158, 11, 0.30)',
  Neutral: 'rgba(107, 114, 128, 0.18)',
  Recovery: 'rgba(20, 184, 166, 0.28)',
};

const REGIME_STROKE = {
  Bull: '#10b981',
  Bear: '#ef4444',
  'High Volatility': '#f59e0b',
  Neutral: '#6b7280',
  Recovery: '#14b8a6',
};

const REGIME_DOT = {
  Bull: 'bg-emerald-500',
  Bear: 'bg-red-500',
  'High Volatility': 'bg-amber-500',
  Neutral: 'bg-gray-400',
  Recovery: 'bg-teal-500',
};

const STEP_STATE_STYLES = {
  complete: 'bg-emerald-500 text-white',
  active: 'bg-blue-500 text-white ring-4 ring-blue-100',
  upcoming: 'bg-gray-200 text-gray-400',
  skipped: 'bg-gray-100 text-gray-300',
};

// short reason text for each regime + asset class
const REGIME_REASONS = {
  Bull: {
    stocks: 'Strategic overweight. Bull regimes historically deliver the strongest equity returns - momentum signals are supportive.',
    etfs: 'Broad-market ETFs at full weight to ride the trend with diversification.',
    bonds: 'Underweight - fixed income typically underperforms in Bull regimes as rates drift up.',
    commodities: 'Minimal allocation - safe havens drag in risk-on environments.',
    crypto: 'Full crypto exposure appropriate for this profile + regime combination.',
    savings: 'Reduced cash buffer to put more capital to work while conditions are favourable.',
  },
  Bear: {
    stocks: 'Cut from the Bull baseline. Bear regimes historically show deeper drawdowns in equities - reducing exposure limits downside.',
    etfs: 'Diversification anchor retained, but smaller than in Bull.',
    bonds: 'Increased - bonds historically outperform equities during Bear regimes.',
    commodities: 'Doubled vs Bull as a safe-haven hedge against equity drawdowns.',
    crypto: 'Halved - crypto volatility amplifies losses in Bear regimes.',
    savings: 'Raised cash buffer for capital preservation and dry powder.',
  },
  Neutral: {
    stocks: 'Strategic baseline weight - no strong directional signal to override.',
    etfs: 'Diversified ETF core at standard weight.',
    bonds: 'Baseline fixed-income allocation for portfolio ballast.',
    commodities: 'Baseline safe-haven allocation for diversification.',
    crypto: 'Baseline crypto exposure appropriate for your risk profile.',
    savings: 'Baseline cash buffer.',
  },
  'High Volatility': {
    stocks: 'Reduced from baseline. Elevated vol amplifies downside - safety over upside.',
    etfs: 'Trimmed vs baseline. Short-term drawdown risk rises in volatile markets.',
    bonds: 'Increased - bonds dampen portfolio volatility.',
    commodities: 'Raised as a safe-haven hedge against market stress.',
    crypto: 'Minimised. High vol plus crypto is a double-risk combination.',
    savings: 'Maximised cash buffer - protects capital until uncertainty resolves.',
  },
  Recovery: {
    stocks: 'Moderate overweight - recovery regimes see strong mean-reversion in equities.',
    etfs: 'Diversified equity at full weight to capture the rebound.',
    bonds: 'Reduced as rates often rise during recoveries.',
    commodities: 'Trimmed - less safe-haven demand as risk appetite returns.',
    crypto: 'Quality-biased allocation - volatility is elevated but trend is up.',
    savings: 'Moderate cash to stay nimble for regime shifts.',
  },
};

const fmt = (n) =>
  Number(n || 0).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const todayISO = () => new Date().toISOString().slice(0, 10);
const fmtDate = (iso) => {
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: 'numeric', month: 'long', year: 'numeric',
    });
  } catch {
    return iso;
  }
};

// future value of monthly contributions, basic compound growth
const computeProjection = (monthlyAmount, annualRate, years) => {
  const r = annualRate / 12;
  const n = years * 12;
  if (r === 0) return monthlyAmount * n;
  return monthlyAmount * ((Math.pow(1 + r, n) - 1) / r);
};

// header card with the current regime and confidence
const StoryHeader = ({ regime, probabilities, isBlended, isRegimeAvailable, asOfDate, profileScore, riskProfile }) => {
  const meta = REGIME_META[regime] || REGIME_META.Neutral;
  const RegimeIcon = meta.icon;
  const topProb = probabilities ? Math.max(...Object.values(probabilities)) : null;

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="bg-gradient-to-br from-slate-50 via-white to-blue-50/40 px-6 py-5 border-b border-gray-100">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
              <Calendar className="w-3 h-3" /> Today, {fmtDate(asOfDate)}
            </p>
            <h1 className="mt-1 text-2xl font-bold text-gray-900">Your model recommendation</h1>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-white border border-gray-200 text-gray-600">
            <Shield className="w-3.5 h-3.5 text-blue-500" />
            {riskProfile} · {profileScore?.toFixed(0)}/100
          </span>
        </div>
      </div>

      <div className="px-6 py-5 flex items-start gap-4 flex-wrap">
        <div className={`w-14 h-14 rounded-xl flex items-center justify-center flex-shrink-0 ${REGIME_ICON_BG[meta.color]}`}>
          <RegimeIcon className="w-7 h-7" />
        </div>
        <div className="flex-1 min-w-[240px]">
          <div className="flex items-baseline gap-3 flex-wrap">
            <span className="text-xs text-gray-500">Current regime:</span>
            <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-semibold border ${REGIME_BADGE[meta.color]}`}>
              {regime}
            </span>
            {topProb != null && (
              <span className="text-xs text-gray-500">
                Confidence: <span className="font-semibold text-gray-700 font-mono">{topProb.toFixed(0)}%</span>
              </span>
            )}
            {isBlended && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-50 text-slate-600 border border-slate-200">
                Probability-blended
              </span>
            )}
          </div>
          <p className="mt-2 text-sm text-gray-700 leading-relaxed">{meta.note}</p>
          {isRegimeAvailable === false && (
            <div className="mt-2 inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-amber-50 text-amber-800 border border-amber-200">
              <AlertTriangle className="w-3 h-3" /> Macro data temporarily unavailable - showing last-good cached regime
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// pop the hovered pie slice out a bit
const renderActiveShape = (props) => {
  const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } = props;
  return (
    <g>
      <Sector
        cx={cx} cy={cy}
        innerRadius={innerRadius}
        outerRadius={outerRadius + 6}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
      />
      <Sector
        cx={cx} cy={cy}
        startAngle={startAngle}
        endAngle={endAngle}
        innerRadius={outerRadius + 8}
        outerRadius={outerRadius + 10}
        fill={fill}
        opacity={0.4}
      />
    </g>
  );
};

// allocation pie, detail pane, and ticker picks
const AIRecommendationPanel = ({ allocation, investable, regime, riskProfile }) => {
  const [activeIdx, setActiveIdx] = useState(null);
  const [securitiesByClass, setSecuritiesByClass] = useState({});
  const [securitiesLoading, setSecuritiesLoading] = useState(false);

  const pieData = useMemo(() => {
    if (!allocation) return [];
    return ASSET_ORDER
      .map((key) => ({
        key,
        name: ASSET_LABELS[key],
        value: Number(allocation[key] || 0),
        color: ASSET_COLORS[key],
      }))
      .filter((r) => r.value > 0);
  }, [allocation]);

  // pre-fetch picks so hover feels instant
  useEffect(() => {
    if (!allocation || !regime || !riskProfile || !investable) return;
    const classes = Object.entries(allocation)
      .filter(([k, v]) => v > 0 && k !== 'savings')
      .map(([k, v]) => ({ key: k, amount: (v / 100) * investable }));
    if (!classes.length) return;

    setSecuritiesLoading(true);
    Promise.all(
      classes.map((c) =>
        getSecurities({
          asset_class: c.key,
          regime,
          risk_profile: riskProfile,
          amount: Math.max(Math.round(c.amount), 50),
        })
          .then((res) => [c.key, res.data.securities || []])
          .catch(() => [c.key, []])
      )
    )
      .then((results) => {
        const obj = {};
        results.forEach(([k, arr]) => { obj[k] = arr; });
        setSecuritiesByClass(obj);
      })
      .finally(() => setSecuritiesLoading(false));
  }, [allocation, regime, riskProfile, investable]);

  const focusedKey = activeIdx != null ? pieData[activeIdx]?.key : null;
  const focused = focusedKey ? pieData.find((p) => p.key === focusedKey) : null;
  const focusedAmount = focused ? (focused.value / 100) * investable : 0;
  const focusedReason = focused
    ? (REGIME_REASONS[regime]?.[focused.key] || REGIME_REASONS.Neutral[focused.key])
    : null;
  const focusedSecurities = focused ? (securitiesByClass[focused.key] || []) : [];

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6">
      <div className="flex items-start justify-between mb-5 flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Target className="w-5 h-5 text-blue-600" />
            Current allocation
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Hover a slice to see why the model chose that weight and which tickers it picked.
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Investable</p>
          <p className="text-xl font-bold font-mono text-gray-900">£{fmt(investable)}</p>
          <p className="text-[11px] text-gray-400">per month</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        {/* pie + legend */}
        <div className="lg:col-span-2">
          <div className="relative">
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%" cy="50%"
                  innerRadius={60} outerRadius={95}
                  paddingAngle={2}
                  activeIndex={activeIdx}
                  activeShape={renderActiveShape}
                  onMouseEnter={(_, i) => setActiveIdx(i)}
                  onMouseLeave={() => setActiveIdx(null)}
                >
                  {pieData.map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              {focused && (
                <>
                  <span className="text-xs text-gray-500 uppercase tracking-wider">{focused.name}</span>
                  <span className="text-2xl font-bold font-mono text-gray-900">{focused.value.toFixed(1)}%</span>
                  <span className="text-xs text-gray-500 font-mono">£{fmt(focusedAmount)}</span>
                </>
              )}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1.5">
            {pieData.map((row, i) => {
              const isFocused = focusedKey === row.key;
              return (
                <div
                  key={row.key}
                  onMouseEnter={() => setActiveIdx(i)}
                  onMouseLeave={() => setActiveIdx(null)}
                  className={`flex items-center gap-2 px-2 py-1 rounded-md transition-colors cursor-default ${
                    isFocused ? 'bg-gray-100' : 'hover:bg-gray-50'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: row.color }} />
                  <span className="text-xs text-gray-700 truncate flex-1">{row.name}</span>
                  <span className="text-xs font-mono font-semibold text-gray-900">{row.value.toFixed(0)}%</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* detail pane */}
        <div className="lg:col-span-3 min-h-[260px]">
          {focused ? (
            <div>
              <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-3 h-3 rounded-full" style={{ background: focused.color }} />
                  <h3 className="text-lg font-bold text-gray-900">{focused.name}</h3>
                </div>
                <div className="flex items-baseline gap-3">
                  <span className="text-xl font-bold font-mono text-gray-900">{focused.value.toFixed(1)}%</span>
                  <span className="text-sm font-mono text-gray-500">£{fmt(focusedAmount)}</span>
                </div>
              </div>

              <div className="bg-blue-50 border border-blue-100 rounded-lg p-3 mb-4">
                <p className="text-[11px] font-semibold text-blue-700 uppercase tracking-wider mb-1.5">
                  Why this weight · {regime} regime
                </p>
                <p className="text-sm text-gray-800 leading-relaxed">{focusedReason}</p>
              </div>

              {focused.key !== 'savings' && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      Top picks in {focused.name.toLowerCase()}
                    </p>
                    <span className="text-[10px] text-gray-400">
                      momentum 50% · quality 35% · regime fit 15%
                    </span>
                  </div>
                  {securitiesLoading && focusedSecurities.length === 0 ? (
                    <p className="text-sm text-gray-400">Loading picks...</p>
                  ) : focusedSecurities.length === 0 ? (
                    <p className="text-sm text-gray-400">No picks available for this class.</p>
                  ) : (
                    <div className="space-y-2">
                      {focusedSecurities.slice(0, 3).map((s) => (
                        <div key={s.ticker} className="border border-gray-100 rounded-lg p-2.5">
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-gray-900 text-sm">{s.ticker}</span>
                              <span className="text-xs text-gray-500 font-mono">
                                score {s.composite_score?.toFixed(0)}/100
                              </span>
                            </div>
                            <span className="text-xs font-mono font-semibold text-gray-700">
                              £{fmt(s.amount_gbp)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {['momentum', 'quality', 'regime_fit'].map((f) => {
                              const v = s.factors?.[f] ?? 0;
                              return (
                                <div key={f} className="flex-1 flex items-center gap-1.5 min-w-0">
                                  <span className="text-[10px] text-gray-500 w-12 capitalize flex-shrink-0">
                                    {f === 'regime_fit' ? 'regime' : f}
                                  </span>
                                  <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                    <div
                                      className="h-full rounded-full"
                                      style={{ width: `${Math.min(v, 100)}%`, background: focused.color }}
                                    />
                                  </div>
                                  <span className="text-[10px] font-mono text-gray-600 w-6 text-right">{v.toFixed(0)}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {focused.key === 'savings' && (
                <div className="bg-gray-50 border border-gray-100 rounded-lg p-3 flex items-start gap-2">
                  <Info className="w-4 h-4 text-gray-400 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-gray-600">
                    Savings sits in a high-interest account (not an investment instrument), so there are no ticker picks - the weight itself is the decision.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <OverviewPane pieData={pieData} investable={investable} regime={regime} />
          )}
        </div>
      </div>
    </div>
  );
};

const OverviewPane = ({ pieData, investable, regime }) => {
  const topWeight = pieData.slice().sort((a, b) => b.value - a.value)[0];
  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        <Sparkles className="w-4 h-4 text-blue-500" />
        <p className="text-sm font-semibold text-gray-700">Allocation overview</p>
      </div>
      <p className="text-sm text-gray-600 leading-relaxed mb-4">
        In a <span className="font-semibold text-gray-900">{regime}</span> regime the model is directing
        {topWeight && (
          <> the largest slice of <span className="font-mono font-semibold text-gray-900">£{fmt(investable)}</span>/month
            into <span className="font-semibold" style={{ color: topWeight.color }}>{topWeight.name.toLowerCase()} ({topWeight.value.toFixed(0)}%)</span>.</>
        )}{' '}
        Hover a slice to see the specific reasoning and which tickers were picked.
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {pieData.map((r) => {
          const gbp = (r.value / 100) * investable;
          return (
            <div key={r.key} className="border border-gray-100 rounded-lg p-2.5">
              <div className="flex items-center gap-2 mb-1">
                <span className="w-2 h-2 rounded-full" style={{ background: r.color }} />
                <span className="text-xs text-gray-600 truncate">{r.name}</span>
              </div>
              <p className="text-sm font-mono font-bold text-gray-900">£{fmt(gbp)}</p>
              <p className="text-[10px] font-mono text-gray-400">{r.value.toFixed(1)}% of portfolio</p>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// risk metrics tiles + stress test list
const RiskPanel = ({ riskMetrics }) => {
  if (!riskMetrics) return null;
  const rm = riskMetrics.risk_metrics || {};
  const stress = riskMetrics.stress_tests || [];
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
      <h2 className="text-base font-semibold text-gray-900 mb-4">Risk profile</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        {[
          { label: 'Ann. return', value: `${(rm.annualised_return || 0).toFixed(1)}%`, color: 'text-emerald-600' },
          { label: 'Volatility', value: `${(rm.annualised_volatility || 0).toFixed(1)}%`, color: 'text-gray-900' },
          { label: 'Sharpe', value: (rm.sharpe_ratio || 0).toFixed(2), color: 'text-gray-900' },
          { label: 'VaR 95 (daily)', value: `${(rm.var_95_daily || 0).toFixed(2)}%`, color: 'text-red-600' },
        ].map((m) => (
          <div key={m.label} className="bg-gray-50 rounded-lg p-3">
            <p className="text-[11px] text-gray-500 uppercase tracking-wider">{m.label}</p>
            <p className={`text-lg font-bold font-mono ${m.color}`}>{m.value}</p>
          </div>
        ))}
      </div>
      {stress.length > 0 && (
        <>
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Stress scenarios</h3>
          <div className="space-y-1.5">
            {stress.map((s) => (
              <div key={s.scenario} className="flex items-center justify-between text-sm py-1">
                <span className="text-gray-700">{s.scenario}</span>
                <span className={`font-mono font-semibold ${s.portfolio_impact < 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                  {s.portfolio_impact > 0 ? '+' : ''}{s.portfolio_impact.toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

// historical backtest chart with regime bands
const RANGE_PRESETS = [
  { label: '2008 Crisis',  start: '2007-01-01', end: '2009-12-31' },
  { label: 'COVID',        start: '2020-01-01', end: '2021-06-30' },
  { label: '2022 Bear',    start: '2022-01-01', end: '2023-06-30' },
  { label: 'Recent (5yr)', start: '2021-01-01', end: '2025-12-31' },
];

const PerformanceTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  const ai = payload.find((p) => p.dataKey === 'AI Dynamic');
  if (!ai) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2 text-xs">
      <p className="font-mono font-semibold text-gray-900">{label}</p>
      <p className="text-gray-600 mt-1">
        Model Dynamic: <span className="font-mono font-bold text-blue-600">£{Number(ai.value).toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</span>
      </p>
    </div>
  );
};

// short label like "Jan 21 -> Dec 25"
const formatPeriodRange = (start, end) => {
  const s = new Date(start);
  const e = new Date(end);
  const fmt = (d) => d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
  if (fmt(s) === fmt(e)) return fmt(s);
  return `${fmt(s)} -> ${fmt(e)}`;
};

const RegimeShiftCards = ({ periods, regimeAllocations, riskProfile, investable }) => {
  // start with the first card open so it isn't empty
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [picksByRegime, setPicksByRegime] = useState({});
  const [picksLoading, setPicksLoading] = useState(false);

  const selectedPeriod = periods[selectedIdx] || null;
  const selectedRegime = selectedPeriod?.regime || null;
  const selectedAlloc = selectedRegime ? (regimeAllocations[selectedRegime] || {}) : {};

  // fetch picks on demand and cache by regime
  useEffect(() => {
    if (!selectedRegime || !riskProfile || !investable) return;
    if (picksByRegime[selectedRegime]) return; // already cached
    const classes = ASSET_ORDER
      .filter((k) => k !== 'savings' && Number(selectedAlloc[k] || 0) > 0);
    if (!classes.length) return;

    setPicksLoading(true);
    Promise.all(
      classes.map((k) =>
        getSecurities({
          asset_class: k,
          regime: selectedRegime,
          risk_profile: riskProfile,
          amount: Math.max(Math.round((Number(selectedAlloc[k]) / 100) * investable), 50),
        })
          .then((res) => [k, res.data.securities || []])
          .catch(() => [k, []])
      )
    ).then((results) => {
      const obj = {};
      results.forEach(([k, arr]) => { obj[k] = arr; });
      setPicksByRegime((prev) => ({ ...prev, [selectedRegime]: obj }));
    }).finally(() => setPicksLoading(false));
  }, [selectedRegime, riskProfile, investable]);

  const selectedPicks = selectedRegime ? (picksByRegime[selectedRegime] || {}) : {};

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4">
      <div className="mb-3">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
          Model's allocation at each regime shift
        </p>
        <p className="text-xs text-gray-400 mt-0.5">
          Compare how stocks, ETFs, bonds, commodities, crypto and savings shift as the model moves between regimes.
          Arrows show the change vs the previous regime - <span className="font-medium text-gray-600">click any card to see which specific tickers the model picked.</span>
        </p>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1">
        {periods.map((p, i) => {
          const alloc = regimeAllocations[p.regime] || {};
          const prevAlloc = i > 0 ? (regimeAllocations[periods[i - 1].regime] || {}) : null;
          const meta = REGIME_META[p.regime] || REGIME_META.Neutral;
          const Icon = meta.icon;
          const isSelected = i === selectedIdx;
          return (
            <button
              key={i}
              onClick={() => setSelectedIdx(i)}
              className={`flex-shrink-0 w-56 border rounded-lg p-3 text-left transition-all bg-gradient-to-b from-gray-50 to-white ${
                isSelected
                  ? 'border-indigo-400 ring-2 ring-indigo-200 shadow-sm'
                  : 'border-gray-200 hover:border-gray-300 hover:shadow-sm'
              }`}
            >
              <div className="flex items-center gap-2 mb-1">
                <span className={`w-7 h-7 rounded-md flex items-center justify-center ${REGIME_ICON_BG[meta.color]}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <div>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${REGIME_BADGE[meta.color]}`}>
                    {p.regime}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-gray-500 font-mono mb-2">{formatPeriodRange(p.start, p.end)}</p>

              <div className="w-full h-2 rounded-full overflow-hidden bg-gray-100 flex mb-2">
                {ASSET_ORDER.map((k) => {
                  const v = Number(alloc[k] || 0);
                  if (v <= 0) return null;
                  return (
                    <div
                      key={k}
                      style={{ background: ASSET_COLORS[k], width: `${v}%` }}
                      title={`${ASSET_LABELS[k]}: ${v.toFixed(0)}%`}
                    />
                  );
                })}
              </div>

              <div className="space-y-1">
                {ASSET_ORDER.map((k) => {
                  const v = Number(alloc[k] || 0);
                  const prevV = prevAlloc ? Number(prevAlloc[k] || 0) : null;
                  const delta = prevV != null ? v - prevV : 0;
                  const showDelta = prevV != null && Math.abs(delta) >= 0.5;
                  const deltaColor = delta > 0 ? 'text-emerald-600' : 'text-red-600';
                  return (
                    <div key={k} className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 text-gray-600 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: ASSET_COLORS[k] }} />
                        <span className="truncate">{ASSET_LABELS[k]}</span>
                      </span>
                      <span className="flex items-center gap-1.5 flex-shrink-0">
                        <span className="font-mono font-semibold text-gray-900 w-7 text-right">{v.toFixed(0)}%</span>
                        {showDelta ? (
                          <span className={`font-mono ${deltaColor} w-10 text-right`}>
                            {delta > 0 ? 'up' : 'down'}{Math.abs(delta).toFixed(0)}
                          </span>
                        ) : (
                          <span className="w-10" />
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </button>
          );
        })}
      </div>

      {/* tickers picked for the selected regime */}
      {selectedPeriod && (
        <div className="mt-4 border border-indigo-200 bg-indigo-50/30 rounded-lg p-4">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${REGIME_BADGE[(REGIME_META[selectedRegime] || REGIME_META.Neutral).color]}`}>
                {selectedRegime}
              </span>
              <span className="text-xs text-gray-500 font-mono">{formatPeriodRange(selectedPeriod.start, selectedPeriod.end)}</span>
              <span className="text-xs text-gray-500">- Top picks the model selected for each asset class</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">monthly investable: £{fmt(investable)}</span>
          </div>

          {picksLoading && !Object.keys(selectedPicks).length ? (
            <div className="text-center py-6">
              <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="mt-2 text-xs text-gray-500">Loading specific picks...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ASSET_ORDER.filter((k) => k !== 'savings' && Number(selectedAlloc[k] || 0) > 0).map((k) => {
                const picks = selectedPicks[k] || [];
                const classWeight = Number(selectedAlloc[k] || 0);
                const classGbp = (classWeight / 100) * investable;
                return (
                  <div key={k} className="bg-white border border-gray-200 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-100">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: ASSET_COLORS[k] }} />
                        <span className="text-sm font-semibold text-gray-900">{ASSET_LABELS[k]}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-mono font-bold text-gray-900">{classWeight.toFixed(0)}%</span>
                        <p className="text-[10px] font-mono text-gray-500">£{fmt(classGbp)}</p>
                      </div>
                    </div>
                    {picks.length === 0 ? (
                      <p className="text-xs text-gray-400 italic">No picks returned.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {picks.slice(0, 3).map((s) => (
                          <li key={s.ticker} className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-bold text-gray-900">{s.ticker}</span>
                              <span className="text-[10px] text-gray-400">score {s.composite_score?.toFixed(0)}/100</span>
                            </div>
                            <span className="font-mono font-semibold text-gray-700 flex-shrink-0">£{fmt(s.amount_gbp)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const AIPerformanceExplorer = ({ riskProfile, regimeAllocations, investable }) => {
  const [startDate, setStartDate] = useState('2021-01-01');
  const [endDate, setEndDate] = useState('2025-12-31');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const run = async (overrides = {}) => {
    const s = overrides.start || startDate;
    const e = overrides.end || endDate;
    if (new Date(s) >= new Date(e)) {
      setError('End date must be after start date.');
      return;
    }
    setLoading(true);
    setError('');
    setStartDate(s);
    setEndDate(e);
    try {
      const res = await getComparison({ start_date: s, end_date: e });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not run model backtest.');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  const monthlyValues = data?.monthly_values || [];
  const regimeTimeline = data?.regime_timeline || [];
  const aiMetrics = data?.strategies?.['AI Dynamic'] || null;

  // group consecutive months with the same regime into one band
  const regimePeriods = useMemo(() => {
    if (!monthlyValues.length || !regimeTimeline.length) return [];
    const ymToRegime = {};
    regimeTimeline.forEach((r) => { ymToRegime[r.date.slice(0, 7)] = r.regime; });

    const periods = [];
    for (const row of monthlyValues) {
      const regime = ymToRegime[row.date.slice(0, 7)] || 'Neutral';
      const last = periods[periods.length - 1];
      if (last && last.regime === regime) {
        last.end = row.date;
      } else {
        if (last) last.end = row.date; // bands should touch
        periods.push({ regime, start: row.date, end: row.date });
      }
    }
    return periods;
  }, [monthlyValues, regimeTimeline]);

  const transitionCount = Math.max(0, regimePeriods.length - 1);
  const regimesUsed = Array.from(new Set(regimePeriods.map((r) => r.regime)));

  return (
    <div className="bg-gradient-to-br from-indigo-50 via-white to-purple-50 border-2 border-indigo-200 rounded-2xl p-6 relative">
      <span className="absolute -top-3 left-6 inline-flex items-center gap-1 px-3 py-1 bg-indigo-600 text-white rounded-full text-xs font-semibold">
        <Sparkles className="w-3 h-3" />
        MODEL BACKTEST
      </span>

      <div className="flex items-start gap-3 mb-5">
        <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center flex-shrink-0">
          <CalendarClock className="w-5 h-5 text-indigo-600" />
        </div>
        <div className="flex-1">
          <h2 className="text-lg font-bold text-gray-900">How the model would have performed across a date range</h2>
          <p className="text-sm text-gray-600 mt-0.5">
            Pick any two dates. The chart shows the growth of £1,000 if your <span className="font-semibold">{riskProfile}</span> model portfolio
            had run through that window - coloured bands behind the line mark the regime the model was in at each point.
          </p>
          <p className="text-xs text-gray-400 mt-1 italic">
            Walk-forward HMM pickles - no lookahead bias.
          </p>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 p-4 mb-5">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">Start date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              min="2001-01-01"
              max={todayISO()}
              className="font-mono text-sm border border-gray-300 rounded-md px-3 py-1.5 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">End date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              min="2001-01-01"
              max={todayISO()}
              className="font-mono text-sm border border-gray-300 rounded-md px-3 py-1.5 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
            />
          </div>
          <button
            onClick={() => run()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold disabled:opacity-50"
          >
            <Search className="w-4 h-4" />
            {loading ? 'Running...' : 'Run'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500 mr-2">Quick picks:</span>
          {RANGE_PRESETS.map((p) => {
            const isActive = startDate === p.start && endDate === p.end;
            return (
              <button
                key={p.label}
                onClick={() => run({ start: p.start, end: p.end })}
                disabled={loading}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors disabled:opacity-50 ${
                  isActive
                    ? 'bg-indigo-100 text-indigo-700 border border-indigo-200'
                    : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2 mb-4">
          <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-800">{error}</p>
        </div>
      )}

      {loading && (
        <div className="bg-white rounded-lg border border-gray-200 p-10 text-center">
          <div className="w-6 h-6 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-2 text-xs text-gray-500">Running historical model backtest - this may take 30-60 seconds...</p>
        </div>
      )}

      {!loading && data && monthlyValues.length > 0 && (
        <div className="space-y-4">
          {aiMetrics && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-lg border border-gray-200 p-3">
                <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Total return</p>
                <p className={`text-lg font-bold font-mono ${aiMetrics.total_return >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  {aiMetrics.total_return >= 0 ? '+' : ''}{aiMetrics.total_return?.toFixed(1)}%
                </p>
              </div>
              <div className="bg-white rounded-lg border border-gray-200 p-3">
                <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Sharpe</p>
                <p className="text-lg font-bold font-mono text-gray-900">{aiMetrics.sharpe_ratio?.toFixed(2)}</p>
              </div>
              <div className="bg-white rounded-lg border border-gray-200 p-3">
                <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Max drawdown</p>
                <p className="text-lg font-bold font-mono text-red-600">{aiMetrics.max_drawdown?.toFixed(1)}%</p>
              </div>
              <div className="bg-white rounded-lg border border-gray-200 p-3">
                <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">Regime switches</p>
                <p className="text-lg font-bold font-mono text-gray-900">{transitionCount}</p>
              </div>
            </div>
          )}

          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">£1,000 invested · {startDate} to {endDate}</p>
              <div className="flex flex-wrap gap-2">
                {regimesUsed.length > 0 ? regimesUsed.map((r) => (
                  <span key={r} className="inline-flex items-center gap-1 text-[11px] text-gray-600">
                    <span className={`w-2.5 h-2.5 rounded-sm ${REGIME_DOT[r] || REGIME_DOT.Neutral} opacity-60`} />
                    {r}
                  </span>
                )) : ['Bull', 'Bear', 'High Volatility', 'Neutral', 'Recovery'].map((r) => (
                  <span key={r} className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                    <span className={`w-2.5 h-2.5 rounded-sm ${REGIME_DOT[r]} opacity-40`} />
                    {r}
                  </span>
                ))}
              </div>
            </div>
            <div className="w-full h-72 sm:h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyValues} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#6b7280' }}
                    interval="preserveStartEnd"
                    minTickGap={40}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#6b7280' }}
                    tickFormatter={(v) => `£${v.toLocaleString()}`}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip content={<PerformanceTooltip />} />
                  {regimePeriods.map((period, i) => (
                    <ReferenceArea
                      key={`fill-${i}`}
                      x1={period.start}
                      x2={period.end}
                      fill={REGIME_FILL[period.regime] || REGIME_FILL.Neutral}
                      fillOpacity={1}
                      ifOverflow="extendDomain"
                      label={{
                        value: period.regime === 'High Volatility' ? 'High Vol' : period.regime,
                        position: 'insideTop',
                        fill: REGIME_STROKE[period.regime] || REGIME_STROKE.Neutral,
                        fontSize: 10,
                        fontWeight: 600,
                        offset: 6,
                      }}
                    />
                  ))}
                  {regimePeriods.slice(1).map((period, i) => (
                    <ReferenceLine
                      key={`div-${i}`}
                      x={period.start}
                      stroke={REGIME_STROKE[period.regime] || REGIME_STROKE.Neutral}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      ifOverflow="extendDomain"
                    />
                  ))}
                  <Line
                    type="monotone"
                    dataKey="AI Dynamic"
                    name="Model Dynamic"
                    stroke="#1e3a8a"
                    strokeWidth={2.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {regimePeriods.length > 0 && regimeAllocations && (
            <RegimeShiftCards
              periods={regimePeriods}
              regimeAllocations={regimeAllocations}
              riskProfile={riskProfile}
              investable={investable}
            />
          )}
        </div>
      )}

      {!loading && (!data || monthlyValues.length === 0) && !error && (
        <p className="text-sm text-gray-500 text-center py-6">
          Pick a date range above or use a quick pick to replay the model's historical performance.
        </p>
      )}
    </div>
  );
};

// 5/10/20 year growth projection cards
const GrowthProjections = ({ investable }) => {
  if (!investable || investable <= 0) return null;
  const annualRate = 0.07;
  const realRate = (1.07 / 1.045) - 1;
  const rows = [5, 10, 20].map((years) => ({
    years,
    nominal: computeProjection(investable, annualRate, years),
    real: computeProjection(investable, realRate, years),
    invested: investable * years * 12,
  }));
  const maxProj = rows[rows.length - 1].nominal || 1;
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">
      <h2 className="text-base font-semibold text-gray-900 mb-1">Growth projections</h2>
      <p className="text-xs text-gray-500 mb-4">
        Investing £{fmt(investable)}/month - compounded monthly
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {rows.map(({ years, nominal, real, invested }) => (
          <div key={years} className="bg-gray-50 rounded-lg p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium text-gray-600">{years} years</span>
            </div>
            <div className="mb-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-500">Nominal (7%)</span>
                <span className="text-lg font-bold font-mono text-gray-900">£{Number(nominal).toLocaleString('en-GB', { maximumFractionDigits: 0 })}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-400">Real (2.4%)</span>
                <span className="text-sm font-semibold font-mono text-gray-500">£{Number(real).toLocaleString('en-GB', { maximumFractionDigits: 0 })}</span>
              </div>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2.5 mb-1">
              <div className="h-2.5 rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${(nominal / maxProj) * 100}%` }} />
            </div>
            <p className="text-xs text-gray-400">
              Total invested: £{Number(invested).toLocaleString('en-GB', { maximumFractionDigits: 0 })}
            </p>
          </div>
        ))}
      </div>
      <p className="text-xs text-gray-400 mt-3">
        Real returns adjust for 4.5% inflation - showing purchasing power in today&rsquo;s money.
      </p>
    </div>
  );
};

// shown when the user hasn't unlocked investing yet
const GatedState = ({ message, roadmap }) => (
  <div className="max-w-2xl mx-auto">
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center">
      <Lock className="w-12 h-12 text-amber-500 mx-auto mb-4" />
      <h2 className="text-xl font-bold text-gray-900 mb-2">Investments locked</h2>
      <p className="text-gray-600 mb-6">{message || 'Complete your financial priorities before investing.'}</p>

      {roadmap.length > 0 && (
        <ol className="text-left space-y-3 max-w-md mx-auto">
          {roadmap.map((step, i) => (
            <li key={i} className="flex items-center gap-3">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${STEP_STATE_STYLES[step.status]}`}>
                {step.status === 'complete' ? <Check className="w-4 h-4" /> : i + 1}
              </div>
              <div>
                <p className={`text-sm font-medium ${step.status === 'skipped' ? 'text-gray-400 line-through' : 'text-gray-700'}`}>
                  {step.name}
                </p>
                <p className="text-xs text-gray-400">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
      )}

      <Link
        to="/dashboard"
        className="mt-6 inline-flex items-center gap-1 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-medium transition-colors"
      >
        Go to Dashboard
        <ChevronRight className="w-4 h-4" />
      </Link>
    </div>
  </div>
);

// main page
const Investments = () => {
  const { user } = useAuth();
  const [data, setData] = useState({
    recommendation: null,
    riskMetrics: null,
    regimeAllocations: null,
    budget: null,
    profile: null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const [recRes, budgetRes, profileRes] = await Promise.all([
          getRecommendation(),
          calculateBudget(),
          getProfile(),
        ]);

        const next = {
          recommendation: recRes.data,
          budget: budgetRes.data,
          profile: profileRes.data,
          riskMetrics: null,
          regimeAllocations: null,
        };

        const fp = profileRes.data?.profile || profileRes.data?.financialProfile || profileRes.data;
        const readyToInvest = budgetRes.data?.financialPriority?.readyToInvest;

        if (readyToInvest && fp?.riskProfile) {
          const regime = recRes.data?.detectedRegime;
          const [rmRes, raRes] = await Promise.all([
            getRiskMetrics({ risk_profile: fp.riskProfile, regime }).catch(() => null),
            getRegimeAllocations().catch(() => null),
          ]);
          next.riskMetrics = rmRes?.data || null;
          next.regimeAllocations = raRes?.data?.allocations || null;
        }

        setData(next);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load investment data.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm text-gray-500">Loading investment recommendation...</p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
          <AlertTriangle className="w-8 h-8 text-red-500 mx-auto mb-2" />
          <p className="text-red-700">{error}</p>
        </div>
      </div>
    );
  }

  const { recommendation, riskMetrics, regimeAllocations, budget, profile } = data;
  const fp = profile?.profile || profile?.financialProfile || profile;
  const riskProfile = fp?.riskProfile || 'Moderate';
  const profileScore = fp?.profileScore || 0;
  const roadmap = budget?.financialPriority?.roadmap || [];
  const readyToInvest = budget?.financialPriority?.readyToInvest || false;
  const investable = budget?.investableAmount || 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Investment Recommendations</h1>
        <p className="mt-1 text-sm text-gray-500">
          Model-powered portfolio allocation based on your profile and market conditions
        </p>
      </div>

      {!readyToInvest ? (
        <GatedState message={recommendation?.message} roadmap={roadmap} />
      ) : (
        <div className="space-y-5">
          <StoryHeader
            regime={recommendation?.detectedRegime || 'Unavailable'}
            probabilities={recommendation?.regimeProbabilities}
            isBlended={recommendation?.isBlended}
            isRegimeAvailable={recommendation?.isRegimeAvailable}
            asOfDate={todayISO()}
            profileScore={profileScore}
            riskProfile={riskProfile}
          />

          <AIRecommendationPanel
            allocation={recommendation?.allocation}
            investable={investable}
            regime={recommendation?.detectedRegime}
            riskProfile={riskProfile}
          />

          <RiskPanel riskMetrics={riskMetrics} />

          <AIPerformanceExplorer
            riskProfile={riskProfile}
            regimeAllocations={regimeAllocations}
            investable={investable}
          />

          <GrowthProjections investable={investable} />

          <Link
            to="/comparison"
            className="flex items-center justify-center gap-2 w-full px-4 py-3 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors shadow-sm"
          >
            <BarChart3 className="w-4 h-4" />
            Compare model strategy vs baselines
            <ChevronRight className="w-4 h-4" />
          </Link>

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <p className="text-xs text-amber-800 leading-relaxed">
              <strong>Educational purposes only.</strong> Fingate is not a regulated financial adviser.
              Recommendations are for demonstration purposes only. Past performance does not guarantee future returns.
              Always consult a qualified financial adviser before investing.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default Investments;
