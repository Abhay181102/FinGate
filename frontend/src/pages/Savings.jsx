import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getSavingsOverview, getSavingsHistory, updateSavings } from '../services/api';
import {
  PiggyBank, TrendingUp, Target, AlertTriangle, Plus, Check
} from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine
} from 'recharts';

const fmt = (n) => Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const STATUS_STYLES = {
  Building: 'bg-amber-100 text-amber-800',
  Healthy: 'bg-blue-100 text-blue-800',
  Complete: 'bg-emerald-100 text-emerald-800',
};

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload) return null;
  return (
    <div className="bg-white p-3 rounded-lg shadow-lg border border-gray-200">
      <p className="text-sm font-medium text-gray-900">{label}</p>
      {payload.map((entry, i) => (
        <p key={i} className="text-sm" style={{ color: entry.color }}>
          {entry.name}: £{Number(entry.value).toLocaleString('en-GB', { minimumFractionDigits: 2 })}
        </p>
      ))}
    </div>
  );
};

const Savings = () => {
  const { user } = useAuth();
  const [overview, setOverview] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showUpdate, setShowUpdate] = useState(false);
  const [updateAmount, setUpdateAmount] = useState('');
  const [updating, setUpdating] = useState(false);
  const [updateSuccess, setUpdateSuccess] = useState(false);

  const load = async () => {
    try {
      const [ovRes, histRes] = await Promise.all([
        getSavingsOverview(),
        getSavingsHistory(),
      ]);
      setOverview(ovRes.data);
      setHistory(histRes.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load savings data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!updateAmount || Number(updateAmount) < 0) return;
    setUpdating(true);
    try {
      await updateSavings({ totalSavedAmount: Number(updateAmount) });
      setUpdateSuccess(true);
      setShowUpdate(false);
      setUpdateAmount('');
      await load();
      setTimeout(() => setUpdateSuccess(false), 3000);
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed.');
    } finally {
      setUpdating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm text-gray-500">Loading savings data...</p>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
          <AlertTriangle className="w-8 h-8 text-red-500 mx-auto mb-2" />
          <p className="text-red-700">{error}</p>
        </div>
      </div>
    );
  }

  const target = overview?.target || 0;
  const current = overview?.current || 0;
  const status = overview?.status || 'Building';
  const monthlyContrib = overview?.monthlyContribution || 0;
  const monthsLeft = overview?.monthsToTarget;
  const percent = target > 0 ? Math.min((current / target) * 100, 100) : 0;

  // build chart data from history
  const chartData = history.map((r) => ({
    month: r.month,
    savings: r.emergencyFundCurrent || r.totalSavedAmount || 0,
    target: r.emergencyFundTarget || target,
  }));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6 sm:mb-8">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Savings & Emergency Fund</h1>
          <p className="mt-1 text-sm text-gray-500">Track your emergency fund progress</p>
        </div>
        <button
          onClick={() => setShowUpdate(!showUpdate)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Update Savings
        </button>
      </div>

      {updateSuccess && (
        <div className="mb-6 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4" />
          Savings updated successfully!
        </div>
      )}

      {/* update form */}
      {showUpdate && (
        <div className="mb-6 bg-white rounded-xl shadow-sm border border-gray-200 p-6">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">Update Total Savings</h3>
          <form onSubmit={handleUpdate} className="flex items-end gap-3">
            <div className="flex-1">
              <label htmlFor="amount" className="block text-sm font-medium text-gray-700 mb-1">
                Current total savings amount
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">£</span>
                <input
                  id="amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={updateAmount}
                  onChange={(e) => setUpdateAmount(e.target.value)}
                  className="w-full pl-7 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  placeholder={`Current: £${fmt(current)}`}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={updating}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
            >
              {updating ? 'Saving...' : 'Save'}
            </button>
          </form>
        </div>
      )}

      <div className="space-y-6">
        {/* stat tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Current Savings</p>
              <PiggyBank className="w-4 h-4 text-blue-500" />
            </div>
            <p className="text-2xl font-bold text-gray-900 font-mono">£{fmt(current)}</p>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Target</p>
              <Target className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-2xl font-bold text-gray-900 font-mono">£{fmt(target)}</p>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Monthly Contribution</p>
              <TrendingUp className="w-4 h-4 text-emerald-500" />
            </div>
            <p className="text-2xl font-bold text-gray-900 font-mono">£{fmt(monthlyContrib)}</p>
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wider">Status</p>
            </div>
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[status]}`}>
              {status}
            </span>
            <p className="text-xs text-gray-400 mt-2">
              {monthsLeft === Infinity || monthsLeft > 999 ? 'Keep contributing!' : `~${monthsLeft} months to target`}
            </p>
          </div>
        </div>

        {/* progress bar */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Emergency Fund Progress</h2>
          <div className="space-y-2 mb-4">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">£{fmt(current)} of £{fmt(target)}</span>
              <span className="font-medium text-gray-900">{percent.toFixed(1)}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-4">
              <div
                className={`h-4 rounded-full transition-all duration-700 ${
                  percent >= 100 ? 'bg-emerald-500' : percent >= 50 ? 'bg-blue-500' : 'bg-amber-500'
                }`}
                style={{ width: `${Math.min(percent, 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* history chart */}
        {chartData.length > 0 ? (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Savings Growth</h2>
            <div className="w-full h-64 sm:h-[350px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#6b7280' }} />
                <YAxis tick={{ fontSize: 12, fill: '#6b7280' }} tickFormatter={(v) => `£${v}`} />
                <Tooltip content={<CustomTooltip />} />
                <ReferenceLine y={target} stroke="#f59e0b" strokeDasharray="5 5" label={{ value: 'Target', fill: '#f59e0b', fontSize: 11 }} />
                <Line type="monotone" dataKey="savings" stroke="#3b82f6" strokeWidth={2} name="Savings" dot={{ fill: '#3b82f6', r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center">
            <PiggyBank className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <p className="text-gray-500">No savings history yet. Update your savings to start tracking!</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default Savings;
