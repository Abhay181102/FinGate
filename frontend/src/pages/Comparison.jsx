import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getComparison, getProfile } from '../services/api';
import {
  BarChart3, Trophy, Shield, TrendingUp, TrendingDown, AlertTriangle,
  Loader2, Info, Check,
} from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer, ReferenceArea, AreaChart, Area,
  BarChart, Bar, ReferenceLine,
} from 'recharts';

// colour for each line in the chart
const STRATEGY_COLORS = {
  'AI Dynamic': '#3b82f6',
  'AI Dynamic (Net)': '#93c5fd',
  '60/40 Portfolio': '#f59e0b',
  'Equal Weight (1/N)': '#ec4899',
  'Risk Parity': '#8b5cf6',
  'Vanguard LifeStrategy 80': '#14b8a6',
  'Vanguard LifeStrategy 40': '#0891b2',
};

const REGIME_FILL = {
  Bull: 'rgba(16, 185, 129, 0.1)',
  Bear: 'rgba(239, 68, 68, 0.1)',
  'High Volatility': 'rgba(245, 158, 11, 0.1)',
  Neutral: 'rgba(107, 114, 128, 0.1)',
  Recovery: 'rgba(20, 184, 166, 0.1)',
};

const REGIME_BADGE = {
  Bull: 'bg-emerald-100 text-emerald-800',
  Bear: 'bg-red-100 text-red-800',
  'High Volatility': 'bg-amber-100 text-amber-800',
  Neutral: 'bg-gray-100 text-gray-800',
  Recovery: 'bg-teal-100 text-teal-800',
};

const ASSET_COLORS = {
  stocks: '#3b82f6', etfs: '#10b981', bonds: '#f59e0b',
  commodities: '#eab308', crypto: '#8b5cf6', savings: '#6b7280',
};

const PRESETS = [
  { label: '2008 Crisis', start: '2007-01-01', end: '2009-12-31' },
  { label: 'COVID', start: '2020-01-01', end: '2021-06-30' },
  { label: '2022 Bear', start: '2022-01-01', end: '2023-06-30' },
  { label: 'Recent (5yr)', start: '2021-01-01', end: '2025-12-31' },
];

const fmt = (n) => Number(n || 0).toFixed(2);

// pretty name for the chart, internal keys stay the same
const displayName = (key) => {
  if (key === 'AI Dynamic') return 'Model Dynamic';
  if (key === 'AI Dynamic (Net)') return 'Model Dynamic (Net)';
  return key;
};

const Comparison = () => {
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [startDate, setStartDate] = useState('2021-01-01');
  const [endDate, setEndDate] = useState('2025-12-31');
  const [activePreset, setActivePreset] = useState('Recent (5yr)');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [initialLoad, setInitialLoad] = useState(true);
  const [error, setError] = useState('');

  // load the user profile once on mount
  useEffect(() => {
    const init = async () => {
      try {
        const profRes = await getProfile();
        setProfile(profRes.data);
      } catch {
        // ignore, profile is optional here
      } finally {
        setInitialLoad(false);
      }
    };
    init();
  }, []);

  // accept explicit dates so preset clicks can run instantly
  const runComparison = async (overrides = {}) => {
    const start = overrides.startDate || startDate;
    const end = overrides.endDate || endDate;
    if (!start || !end) return;
    setLoading(true);
    setError('');
    try {
      const res = await getComparison({ start_date: start, end_date: end });
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load comparison. This may take a moment for longer date ranges.');
    } finally {
      setLoading(false);
    }
  };

  // preset click both sets dates and runs the backtest
  const applyPreset = (preset) => {
    setStartDate(preset.start);
    setEndDate(preset.end);
    setActivePreset(preset.label);
    runComparison({ startDate: preset.start, endDate: preset.end });
  };

  const strategies = data?.strategies || {};
  const monthlyValues = data?.monthly_values || [];
  const regimeTimeline = data?.regime_timeline || [];
  const winners = data?.winners || {};
  const validation = data?.validation || null;
  const stratNames = Object.keys(strategies);

  // for each strategy, how far below its peak it has fallen
  const drawdownData = useMemo(() => {
    if (!monthlyValues.length) return [];
    const peaks = {};
    stratNames.forEach((n) => { peaks[n] = -Infinity; });
    return monthlyValues.map((row) => {
      const out = { date: row.date };
      stratNames.forEach((n) => {
        const v = row[n];
        if (v != null) {
          peaks[n] = Math.max(peaks[n], v);
          out[n] = Number(((v / peaks[n] - 1) * 100).toFixed(2));
        }
      });
      return out;
    });
  }, [monthlyValues, stratNames]);

  // group consecutive months with the same regime into a single band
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
        if (last) last.end = row.date;
        periods.push({ regime, start: row.date, end: row.date });
      }
    }
    return periods;
  }, [monthlyValues, regimeTimeline]);

  // average monthly return per strategy, split by regime
  const regimeReturns = useMemo(() => {
    if (monthlyValues.length < 2) return [];
    const buckets = {};
    for (let i = 1; i < monthlyValues.length; i++) {
      const prev = monthlyValues[i - 1];
      const row = monthlyValues[i];
      const period = regimePeriods.find((p) => row.date >= p.start && row.date <= p.end);
      const regime = period?.regime || 'Neutral';
      if (!buckets[regime]) buckets[regime] = {};
      stratNames.forEach((n) => {
        if (row[n] != null && prev[n] != null) {
          if (!buckets[regime][n]) buckets[regime][n] = [];
          buckets[regime][n].push((row[n] / prev[n] - 1) * 100);
        }
      });
    }
    return Object.entries(buckets).map(([regime, perStrat]) => {
      const r = { regime };
      Object.entries(perStrat).forEach(([n, arr]) => {
        r[n] = arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : 0;
      });
      return r;
    });
  }, [monthlyValues, regimePeriods, stratNames]);

  if (initialLoad) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm text-gray-500">Loading...</p>
      </div>
    );
  }

  // does the model beat the 60/40 benchmark on Sharpe and drawdown
  const aiMetrics = strategies['AI Dynamic'];
  const benchmarkMetrics = strategies['60/40 Portfolio'];
  const aiWins = {};
  if (aiMetrics && benchmarkMetrics) {
    aiWins.betterRiskAdjusted = (aiMetrics.sharpe_ratio || 0) > (benchmarkMetrics.sharpe_ratio || 0);
    aiWins.bestSharpe = stratNames.every((n) => (aiMetrics.sharpe_ratio || 0) >= (strategies[n]?.sharpe_ratio || 0));
    aiWins.lowestDrawdown = stratNames.every((n) => Math.abs(aiMetrics.max_drawdown || 0) <= Math.abs(strategies[n]?.max_drawdown || 0));
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Strategy Comparison</h1>
        <p className="mt-1 text-sm text-gray-500">Compare Model Dynamic against 5 baselines: 60/40 portfolio, Equal Weight (1/N), Risk Parity, and Vanguard LifeStrategy 80 &amp; 40.</p>
      </div>

      <div className="space-y-5 sm:space-y-6">
        {/* date pickers + preset buttons */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => { setStartDate(e.target.value); setActivePreset(null); }}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => { setEndDate(e.target.value); setActivePreset(null); }}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <button
              onClick={runComparison}
              disabled={loading}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BarChart3 className="w-4 h-4" />}
              {loading ? 'Running Backtest...' : 'Compare'}
            </button>
          </div>

          {/* preset buttons that run the backtest on click */}
          <div className="flex flex-wrap gap-2 mt-3">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => applyPreset(p)}
                disabled={loading}
                className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors border disabled:opacity-50 ${
                  activePreset === p.label
                    ? 'bg-blue-50 text-blue-700 border-blue-300'
                    : 'text-gray-600 bg-gray-50 hover:bg-gray-100 border-gray-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            {error}
          </div>
        )}

        {loading && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-6 text-center">
            <Loader2 className="w-8 h-8 text-blue-500 mx-auto mb-2 animate-spin" />
            <p className="text-sm text-blue-700">Running backtest - this may take 30-60 seconds for long periods...</p>
          </div>
        )}

        {data && !loading && (
          <>
            {/* main growth chart, the headline answer */}
            {monthlyValues.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
                <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">Portfolio Growth</h2>
                    <p className="text-xs text-gray-500 mt-0.5">£1,000 initial investment · {startDate} to {endDate}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {['Bull', 'Bear', 'High Volatility', 'Neutral', 'Recovery'].map((r) => (
                      <span key={r} className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${REGIME_BADGE[r]}`}>
                        {r === 'High Volatility' ? 'High Vol' : r}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="w-full h-72 sm:h-96 lg:h-[450px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthlyValues}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#6b7280' }}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#6b7280' }}
                      tickFormatter={(v) => `£${v.toLocaleString()}`}
                    />
                    <Tooltip
                      contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e5e7eb' }}
                      formatter={(val, name) => [`£${Number(val).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`, name]}
                    />
                    <Legend />
                    {regimeTimeline.map((period, i) => (
                      <ReferenceArea
                        key={i}
                        x1={period.start}
                        x2={period.end}
                        fill={REGIME_FILL[period.regime] || REGIME_FILL.Neutral}
                        fillOpacity={0.5}
                      />
                    ))}
                    {stratNames.map((name) => (
                      <Line
                        key={name}
                        type="monotone"
                        dataKey={name}
                        name={displayName(name)}
                        stroke={STRATEGY_COLORS[name] || '#6b7280'}
                        strokeWidth={name === 'AI Dynamic' ? 3 : 1.5}
                        dot={false}
                        strokeDasharray={name === 'AI Dynamic' ? undefined : '3 3'}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
                </div>

              </div>
            )}

            {/* leaderboard with gold/silver/bronze per metric */}
            {stratNames.length > 0 && (() => {
              // sort by metric, higher number is always better here
              const rankBy = (metricKey) =>
                stratNames
                  .filter((n) => strategies[n]?.[metricKey] != null)
                  .sort((a, b) => (strategies[b][metricKey] || 0) - (strategies[a][metricKey] || 0));

              const returnRanks = rankBy('total_return');
              const sharpeRanks = rankBy('sharpe_ratio');
              const ddRanks = rankBy('max_drawdown');

              const aiReturnRank = returnRanks.indexOf('AI Dynamic') + 1;
              const aiSharpeRank = sharpeRanks.indexOf('AI Dynamic') + 1;
              const aiDdRank = ddRanks.indexOf('AI Dynamic') + 1;

              const aiSharpe = strategies['AI Dynamic']?.sharpe_ratio;
              const aiReturn = strategies['AI Dynamic']?.total_return;
              const aiDd = strategies['AI Dynamic']?.max_drawdown;

              const medalClasses = [
                'bg-gradient-to-br from-amber-200 to-amber-400 text-amber-900',
                'bg-gradient-to-br from-gray-200 to-gray-400 text-gray-900',
                'bg-gradient-to-br from-orange-200 to-orange-500 text-orange-900',
              ];
              const medalEmojis = ['🥇', '🥈', '🥉'];

              const column = ({ title, subtitle, Icon, iconBg, iconColor, ranks, metricKey, format, aiRank, aiWins, aiValue, gapLabel }) => {
                const winner = ranks[0];
                const winnerValue = strategies[winner]?.[metricKey];
                const top3 = ranks.slice(0, 3);
                const gap = aiRank === 1
                  ? (winnerValue - (strategies[ranks[1]]?.[metricKey] || 0))
                  : (winnerValue - aiValue);

                return (
                  <div
                    key={title}
                    className={`bg-white rounded-xl p-5 ${aiWins ? 'border-2 border-emerald-200 relative' : 'border border-gray-200'}`}
                  >
                    {aiWins && (
                      <span className="absolute -top-2 right-3 inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-600 text-white rounded-full text-[10px] font-bold">
                        <Check className="w-3 h-3" />
                        MODEL WINS
                      </span>
                    )}
                    <div className="flex items-center gap-2 mb-4 pb-3 border-b border-gray-100">
                      <div className={`w-9 h-9 ${iconBg} rounded-lg flex items-center justify-center`}>
                        <Icon className={`w-5 h-5 ${iconColor}`} />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">{subtitle}</p>
                        <p className="font-semibold text-gray-900">{title}</p>
                      </div>
                    </div>
                    <div className="space-y-3">
                      {top3.map((name, i) => {
                        const isAI = name === 'AI Dynamic';
                        return (
                          <div
                            key={name}
                            className={`flex items-center gap-3 p-2 rounded-lg ${isAI && aiWins ? 'bg-emerald-50 ring-2 ring-emerald-200' : i === 0 ? 'bg-amber-50' : ''}`}
                          >
                            <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shadow-sm ${medalClasses[i]}`}>
                              {medalEmojis[i]}
                            </span>
                            <div className="flex-1 min-w-0">
                              <p className={`text-sm truncate ${i === 0 || isAI ? 'font-semibold text-gray-900' : 'font-medium text-gray-700'}`}>
                                {displayName(name)} {isAI && <span className="text-xs">⚡</span>}
                              </p>
                              <p className={`font-mono ${i === 0 ? 'text-lg font-bold text-emerald-700' : 'text-sm font-semibold text-gray-900'}`}>
                                {format(strategies[name][metricKey])}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {aiRank > 0 && (
                      <div className="mt-4 pt-3 border-t border-gray-100">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-gray-500">Model Dynamic ranks</span>
                          <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${aiWins ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-gray-700'}`}>
                            {aiRank === 1 ? `1st of ${ranks.length} 🥇` : aiRank === 2 ? `2nd of ${ranks.length} 🥈` : aiRank === 3 ? `3rd of ${ranks.length} 🥉` : `${aiRank}th of ${ranks.length}`}
                          </span>
                        </div>
                        <p className={`text-xs mt-1 ${aiWins ? 'text-emerald-700' : 'text-gray-500'}`}>
                          {aiWins
                            ? <>Lead over 2nd: <span className="font-mono font-semibold">+{fmt(Math.abs(gap))}</span></>
                            : <>Gap to winner: <span className="font-mono">−{fmt(Math.abs(gap))}{gapLabel || ''}</span></>}
                        </p>
                      </div>
                    )}
                  </div>
                );
              };

              return (
                <div className="bg-gradient-to-br from-white to-slate-50 rounded-xl border border-gray-200 p-6">
                  <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
                    <div className="flex items-center gap-2">
                      <Trophy className="w-5 h-5 text-amber-500" />
                      <h2 className="text-lg font-semibold text-gray-900">Strategy Leaderboard</h2>
                    </div>
                    <p className="text-xs text-gray-500">Gold / Silver / Bronze per metric · Model's rank shown</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {column({
                      title: 'Total Return',
                      subtitle: 'Best Metric',
                      Icon: TrendingUp,
                      iconBg: 'bg-emerald-100',
                      iconColor: 'text-emerald-600',
                      ranks: returnRanks,
                      metricKey: 'total_return',
                      format: (v) => `${v >= 0 ? '+' : ''}${fmt(v)}%`,
                      aiRank: aiReturnRank,
                      aiWins: aiReturnRank === 1,
                      aiValue: aiReturn || 0,
                      gapLabel: 'pp',
                    })}
                    {column({
                      title: 'Sharpe Ratio',
                      subtitle: 'Risk-Adjusted',
                      Icon: BarChart3,
                      iconBg: 'bg-blue-100',
                      iconColor: 'text-blue-600',
                      ranks: sharpeRanks,
                      metricKey: 'sharpe_ratio',
                      format: (v) => fmt(v),
                      aiRank: aiSharpeRank,
                      aiWins: aiSharpeRank === 1,
                      aiValue: aiSharpe || 0,
                      gapLabel: '',
                    })}
                    {column({
                      title: 'Max Drawdown',
                      subtitle: 'Risk Control',
                      Icon: TrendingDown,
                      iconBg: 'bg-red-100',
                      iconColor: 'text-red-600',
                      ranks: ddRanks,
                      metricKey: 'max_drawdown',
                      format: (v) => `${fmt(v)}%`,
                      aiRank: aiDdRank,
                      aiWins: aiDdRank === 1,
                      aiValue: aiDd || 0,
                      gapLabel: 'pp',
                    })}
                  </div>

                  <div className="mt-5 bg-blue-50 border border-blue-100 rounded-lg p-3">
                    <p className="text-xs text-blue-900">
                      <strong className="text-blue-700">Reading this leaderboard:</strong>{' '}
                      Sharpe shows return per unit of risk taken. A low-volatility baseline like <em>Vanguard LifeStrategy 40</em> may post the smallest drawdown simply by holding more bonds - winning on Sharpe is the more meaningful comparison.
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* full metrics table */}
            {stratNames.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Strategy Metrics</h2>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead>
                      <tr className="bg-gray-50">
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Strategy</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Total Return</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">CAGR</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Volatility</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Sharpe</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Max Drawdown</th>
                        <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">Winner</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {stratNames.map((name) => {
                        const s = strategies[name] || {};
                        const isAI = name === 'AI Dynamic';
                        const isBestReturn = winners.best_return?.strategy === name;
                        const isBestSharpe = winners.best_sharpe?.strategy === name;
                        const isLowestDD = winners.lowest_drawdown?.strategy === name;
                        return (
                          <tr key={name} className={`hover:bg-gray-50 transition-colors ${isAI ? 'bg-blue-50' : ''}`}>
                            <td className="px-4 py-3 text-sm font-medium text-gray-900">
                              <div className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: STRATEGY_COLORS[name] }} />
                                {displayName(name)}
                                {isAI && <span className="text-xs bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded">MODEL</span>}
                              </div>
                            </td>
                            <td className={`px-4 py-3 text-sm text-right font-mono ${(s.total_return || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                              {fmt(s.total_return)}%
                            </td>
                            <td className="px-4 py-3 text-sm text-right font-mono text-gray-900">{fmt(s.annualized_return)}%</td>
                            <td className="px-4 py-3 text-sm text-right font-mono text-gray-600">{fmt(s.volatility)}%</td>
                            <td className="px-4 py-3 text-sm text-right font-mono text-gray-900">{fmt(s.sharpe_ratio)}</td>
                            <td className="px-4 py-3 text-sm text-right font-mono text-red-600">{fmt(s.max_drawdown)}%</td>
                            <td className="px-4 py-3 text-center">
                              {(isBestReturn || isBestSharpe || isLowestDD) && (
                                <Trophy className="w-4 h-4 text-amber-500 mx-auto" />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* transaction cost note */}
                <p className="text-xs text-gray-500 mt-3">
                  <strong>Note:</strong> "Model Dynamic (Net)" includes 0.1% transaction costs per monthly rebalance. Other strategies assume no costs. Real-world returns may also differ due to bid-ask spreads and taxes.
                </p>
              </div>
            )}

            {/* underwater drawdown chart */}
            {drawdownData.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
                <div className="mb-3">
                  <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                    <TrendingDown className="w-5 h-5 text-red-500" />
                    Drawdown (Underwater)
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Distance below the running peak at every point. Filled area = portfolio is underwater. Shows
                    not just <strong>how deep</strong> losses got, but <strong>how long</strong> each strategy stayed
                    underwater before recovering.
                  </p>
                </div>
                <div className="w-full h-64 sm:h-80">
                  <ResponsiveContainer>
                    <AreaChart data={drawdownData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6b7280' }} interval="preserveStartEnd" minTickGap={40} />
                      <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} tickFormatter={(v) => `${v.toFixed(0)}%`} />
                      <Tooltip
                        contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e5e7eb' }}
                        formatter={(v, n) => [`${Number(v).toFixed(1)}%`, n]}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      {stratNames.map((name) => (
                        <Area
                          key={name}
                          type="monotone"
                          dataKey={name}
                          name={displayName(name)}
                          stroke={STRATEGY_COLORS[name] || '#6b7280'}
                          fill={STRATEGY_COLORS[name] || '#6b7280'}
                          fillOpacity={name === 'AI Dynamic' ? 0.35 : 0.10}
                          strokeWidth={name === 'AI Dynamic' ? 2 : 1}
                          isAnimationActive={false}
                        />
                      ))}
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-gray-500 mt-3">
                  <strong>How to read:</strong> 0% line at the top = portfolio at a new all-time high. The deeper the dip,
                  the worse the loss. The wider the dip, the longer the recovery took. Model Dynamic shown solid; baselines lighter.
                </p>
              </div>
            )}

            {/* returns split by regime */}
            {regimeReturns.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
                <div className="mb-3">
                  <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-indigo-500" />
                    Returns by Regime
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Average monthly return per strategy, bucketed by the regime active that month. Tests the core thesis:
                    <em> does the model's edge come from playing regimes, or is it a constant tilt?</em>
                  </p>
                </div>
                <div className="w-full h-72">
                  <ResponsiveContainer>
                    <BarChart data={regimeReturns} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="regime" tick={{ fontSize: 11, fill: '#6b7280' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} tickFormatter={(v) => `${v.toFixed(1)}%`} />
                      <Tooltip
                        contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e5e7eb' }}
                        formatter={(v, n) => [`${Number(v).toFixed(2)}%`, n]}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <ReferenceLine y={0} stroke="#9ca3af" />
                      {stratNames.map((name) => (
                        <Bar key={name} dataKey={name} name={displayName(name)} fill={STRATEGY_COLORS[name] || '#6b7280'} isAnimationActive={false} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {regimeReturns.map((r) => r.regime).map((r) => (
                    <span key={r} className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${REGIME_BADGE[r]}`}>
                      {r}
                    </span>
                  ))}
                </div>
                <p className="text-xs text-gray-500 mt-3">
                  <strong>How to read:</strong> bars above zero = positive average monthly return in that regime;
                  bars below zero = average monthly loss. If Model Dynamic out-bars the baselines specifically in
                  Bear / High Volatility regimes, the regime detection is doing real work.
                </p>
              </div>
            )}
          </>
        )}

      </div>
    </div>
  );
};

export default Comparison;
