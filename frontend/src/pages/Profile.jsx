import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getProfile, updateProfile } from '../services/api';
import {
  User, Edit3, Save, X, AlertTriangle, Check,
  Shield, Target, Wallet, CreditCard, PiggyBank, TrendingUp,
  Mail, CalendarDays, Briefcase, Sparkles, Clock, BookOpen,
} from 'lucide-react';

const fmt = (n) => Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const RISK_META = {
  Conservative: { color: 'blue',   gradient: 'from-blue-500 to-cyan-500',     ring: 'ring-blue-200',    text: 'text-blue-700',    bg: 'bg-blue-50',    border: 'border-blue-200' },
  Moderate:     { color: 'amber',  gradient: 'from-amber-500 to-orange-500',  ring: 'ring-amber-200',   text: 'text-amber-700',   bg: 'bg-amber-50',   border: 'border-amber-200' },
  Aggressive:   { color: 'red',    gradient: 'from-rose-500 to-red-500',      ring: 'ring-rose-200',    text: 'text-red-700',     bg: 'bg-red-50',     border: 'border-red-200' },
  Unknown:      { color: 'gray',   gradient: 'from-gray-400 to-gray-500',     ring: 'ring-gray-200',    text: 'text-gray-700',    bg: 'bg-gray-50',    border: 'border-gray-200' },
};

const GOAL_META = {
  retirement: { label: 'Retirement', icon: Briefcase },
  house:      { label: 'House',      icon: PiggyBank },
  emergency:  { label: 'Emergency',  icon: Shield },
  wealth:     { label: 'Wealth',     icon: TrendingUp },
};
const GOAL_OPTIONS = Object.keys(GOAL_META);

const initials = (email) => {
  if (!email) return '?';
  const parts = email.split('@')[0].split(/[._-]/).filter(Boolean);
  return parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : email[0].toUpperCase();
};

const displayName = (email) => {
  if (!email) return 'Investor';
  const local = email.split('@')[0];
  return local.charAt(0).toUpperCase() + local.slice(1).replace(/[._-]/g, ' ');
};

// circular score gauge in plain svg
const ScoreRing = ({ score, gradient }) => {
  const size = 110;
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = (Math.min(Math.max(score, 0), 100) / 100) * c;
  // pick a stroke color from the tailwind gradient name
  const strokeColor = gradient.includes('blue') ? '#3b82f6'
    : gradient.includes('amber') ? '#f59e0b'
    : gradient.includes('rose') || gradient.includes('red') ? '#ef4444'
    : '#9ca3af';
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size/2} cy={size/2} r={r} stroke="#e5e7eb" strokeWidth={stroke} fill="none" />
        <circle
          cx={size/2} cy={size/2} r={r}
          stroke={strokeColor} strokeWidth={stroke} fill="none"
          strokeDasharray={`${dash} ${c}`}
          strokeLinecap="round"
          style={{ transition: 'stroke-dasharray 0.6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[10px] font-medium text-gray-500 uppercase tracking-wider">Score</span>
        <span className="text-2xl font-bold font-mono text-gray-900">{Math.round(score)}</span>
        <span className="text-[10px] text-gray-400 font-mono">/ 100</span>
      </div>
    </div>
  );
};

const StatTile = ({ label, value, icon: Icon, accent }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-4 hover:border-gray-300 transition-colors">
    <div className="flex items-center gap-3">
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 ${accent}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-gray-500 uppercase tracking-wider truncate">{label}</p>
        <p className="text-base font-bold font-mono text-gray-900 truncate">{value}</p>
      </div>
    </div>
  </div>
);

const Field = ({ label, value, field, type, editing, set, display, prefix }) => {
  if (!editing) {
    return (
      <div className="flex items-center justify-between py-2.5 border-b border-gray-100 last:border-b-0">
        <span className="text-sm text-gray-600">{label}</span>
        <span className="text-sm font-semibold text-gray-900 font-mono">{display}</span>
      </div>
    );
  }
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">{label}</label>
      <div className="relative">
        {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">{prefix}</span>}
        <input
          type={type}
          value={value}
          onChange={(e) => set(field, e.target.value)}
          className={`w-full ${prefix ? 'pl-7' : 'pl-3'} pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors`}
        />
      </div>
    </div>
  );
};

const SectionCard = ({ title, icon: Icon, accent, children, extra }) => (
  <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
    <div className="flex items-center justify-between mb-4">
      <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${accent}`}>
          <Icon className="w-4 h-4" />
        </span>
        {title}
      </h2>
      {extra}
    </div>
    {children}
  </div>
);

const Profile = () => {
  const { user, refreshUser } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [formData, setFormData] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const populateForm = (p) => {
    setFormData({
      age: p.age || '',
      incomeMonthly: p.incomeMonthly || '',
      fixedExpensesMonthly: p.fixedExpensesMonthly || '',
      existingSavings: p.existingSavings || 0,
      existingDebt: p.existingDebt || 0,
      debtRepaymentYears: p.debtRepaymentYears || 0,
      debtInterestRate: p.debtInterestRate || 0,
      investmentKnowledgeScore: p.investmentKnowledgeScore || 3,
      riskToleranceScore: p.riskToleranceScore || 3,
      financialGoals: p.financialGoals || [],
      timeHorizonYears: p.timeHorizonYears || '',
    });
  };

  const load = async () => {
    try {
      const res = await getProfile();
      setData(res.data);
      populateForm(res.data.profile || res.data.financialProfile || res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const set = (field, value) => setFormData((prev) => ({ ...prev, [field]: value }));

  const toggleGoal = (goal) => {
    setFormData((prev) => ({
      ...prev,
      financialGoals: prev.financialGoals.includes(goal)
        ? prev.financialGoals.filter((g) => g !== goal)
        : [...prev.financialGoals, goal],
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = {
        age: Number(formData.age),
        incomeMonthly: Number(formData.incomeMonthly),
        fixedExpensesMonthly: Number(formData.fixedExpensesMonthly),
        existingSavings: Number(formData.existingSavings),
        existingDebt: Number(formData.existingDebt),
        debtRepaymentYears: Number(formData.debtRepaymentYears),
        debtInterestRate: Number(formData.debtInterestRate),
        investmentKnowledgeScore: Number(formData.investmentKnowledgeScore),
        riskToleranceScore: Number(formData.riskToleranceScore),
        financialGoals: formData.financialGoals,
        timeHorizonYears: Number(formData.timeHorizonYears),
      };
      await updateProfile(payload);
      setEditing(false);
      setSaveSuccess(true);
      await load();
      await refreshUser();
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setEditing(false);
    populateForm(data?.profile || data?.financialProfile || data || {});
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm text-gray-500">Loading profile...</p>
      </div>
    );
  }

  const p = data?.profile || data?.financialProfile || data || {};
  const riskProfile = p.riskProfile || 'Unknown';
  const profileScore = p.profileScore || 0;
  const userEmail = data?.user?.email || data?.email || user?.email || '';
  const meta = RISK_META[riskProfile] || RISK_META.Unknown;

  // top stat tiles, read-only
  const kpis = [
    { label: 'Monthly Income',   value: `£${fmt(p.incomeMonthly)}`,        icon: Wallet,     accent: 'bg-emerald-50 text-emerald-600' },
    { label: 'Fixed Expenses',   value: `£${fmt(p.fixedExpensesMonthly)}`, icon: CreditCard, accent: 'bg-amber-50 text-amber-600' },
    { label: 'Existing Savings', value: `£${fmt(p.existingSavings)}`,      icon: PiggyBank,  accent: 'bg-blue-50 text-blue-600' },
    { label: 'Existing Debt',    value: `£${fmt(p.existingDebt)}`,         icon: TrendingUp, accent: 'bg-red-50 text-red-600' },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* success / error toasts */}
      {saveSuccess && (
        <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4" />
          Profile updated successfully - risk profile may have been recalculated.
        </div>
      )}
      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          {error}
        </div>
      )}

      {/* hero card */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm mb-6">
        <div className="h-24 sm:h-28 bg-gradient-to-r from-slate-50 via-blue-50 to-indigo-50 relative rounded-t-2xl">
          {/* edit/save buttons top right */}
          <div className="absolute top-3 right-3 flex gap-2">
            {!editing ? (
              <button
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-semibold shadow-sm transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit profile
              </button>
            ) : (
              <>
                <button
                  onClick={handleCancel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-semibold shadow-sm transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
                >
                  {saving ? (
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Save changes
                </button>
              </>
            )}
          </div>
        </div>

        <div className="relative z-10 px-5 sm:px-6 pb-6 -mt-12 sm:-mt-14">
          <div className="flex flex-col lg:flex-row lg:items-end gap-5">
            {/* avatar and name */}
            <div className="flex items-end gap-4 sm:gap-5 flex-1 min-w-0">
              <div className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-br ${meta.gradient} flex items-center justify-center text-white text-3xl sm:text-4xl font-bold shadow-lg ring-4 ring-white flex-shrink-0`}>
                {initials(userEmail)}
              </div>

              <div className="flex-1 min-w-0 pb-1 sm:pb-2">
                <h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words leading-tight">
                  {displayName(userEmail)}
                </h1>
                <div className="mt-1 flex items-center gap-2 flex-wrap text-xs text-gray-500">
                  <span className="inline-flex items-center gap-1 break-all">
                    <Mail className="w-3.5 h-3.5 flex-shrink-0" />
                    {userEmail}
                  </span>
                  {p.age && (
                    <>
                      <span className="text-gray-300">•</span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5" />
                        Age {p.age}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${meta.bg} ${meta.border} ${meta.text}`}>
                    <Shield className="w-3 h-3" />
                    {riskProfile} investor
                  </span>
                  {p.timeHorizonYears > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                      <Clock className="w-3 h-3" />
                      {p.timeHorizonYears} year horizon
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* score ring */}
            <div className="flex-shrink-0 self-center lg:self-end lg:pb-1">
              <ScoreRing score={profileScore} gradient={meta.gradient} />
            </div>
          </div>
        </div>
      </div>

      {/* kpi tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {kpis.map((k) => <StatTile key={k.label} {...k} />)}
      </div>

      {/* detail sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* income and expenses */}
        <SectionCard title="Income & Expenses" icon={Wallet} accent="bg-emerald-50 text-emerald-600">
          <div className={editing ? 'space-y-4' : ''}>
            <Field label="Age" value={formData.age} field="age" type="number" editing={editing} set={set} display={p.age || '-'} />
            <Field label="Monthly Income" value={formData.incomeMonthly} field="incomeMonthly" type="number" editing={editing} set={set} display={`£${fmt(p.incomeMonthly)}`} prefix="£" />
            <Field label="Fixed Monthly Expenses" value={formData.fixedExpensesMonthly} field="fixedExpensesMonthly" type="number" editing={editing} set={set} display={`£${fmt(p.fixedExpensesMonthly)}`} prefix="£" />
          </div>
        </SectionCard>

        {/* savings and debt */}
        <SectionCard title="Savings & Debt" icon={CreditCard} accent="bg-red-50 text-red-600">
          <div className={editing ? 'space-y-4' : ''}>
            <Field label="Existing Savings" value={formData.existingSavings} field="existingSavings" type="number" editing={editing} set={set} display={`£${fmt(p.existingSavings)}`} prefix="£" />
            <Field label="Existing Debt" value={formData.existingDebt} field="existingDebt" type="number" editing={editing} set={set} display={`£${fmt(p.existingDebt)}`} prefix="£" />
            <Field label="Repayment Period (years)" value={formData.debtRepaymentYears} field="debtRepaymentYears" type="number" editing={editing} set={set} display={p.debtRepaymentYears || 0} />
            <Field label="Interest Rate (%)" value={formData.debtInterestRate} field="debtInterestRate" type="number" editing={editing} set={set} display={`${p.debtInterestRate || 0}%`} />
          </div>
        </SectionCard>

        {/* risk and knowledge sliders */}
        <SectionCard title="Risk & Knowledge" icon={Shield} accent="bg-amber-50 text-amber-600">
          {editing ? (
            <div className="space-y-5">
              <div>
                <div className="flex justify-between mb-1.5">
                  <label className="text-xs font-medium text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" /> Investment Knowledge
                  </label>
                  <span className="text-sm font-bold font-mono text-blue-600">{formData.investmentKnowledgeScore}/5</span>
                </div>
                <input
                  type="range" min="1" max="5" step="1"
                  value={formData.investmentKnowledgeScore}
                  onChange={(e) => set('investmentKnowledgeScore', parseInt(e.target.value))}
                  className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
                />
                <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                  <span>Beginner</span><span>Expert</span>
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-1.5">
                  <label className="text-xs font-medium text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Risk Tolerance
                  </label>
                  <span className="text-sm font-bold font-mono text-blue-600">{formData.riskToleranceScore}/5</span>
                </div>
                <input
                  type="range" min="1" max="5" step="1"
                  value={formData.riskToleranceScore}
                  onChange={(e) => set('riskToleranceScore', parseInt(e.target.value))}
                  className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
                />
                <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                  <span>Very Conservative</span><span>Very Aggressive</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-gray-500 flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" /> Investment Knowledge
                  </span>
                  <span className="font-bold font-mono text-gray-900">{p.investmentKnowledgeScore || 0}/5</span>
                </div>
                <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full" style={{ width: `${((p.investmentKnowledgeScore || 0) / 5) * 100}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-gray-500 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Risk Tolerance
                  </span>
                  <span className="font-bold font-mono text-gray-900">{p.riskToleranceScore || 0}/5</span>
                </div>
                <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-500 rounded-full" style={{ width: `${((p.riskToleranceScore || 0) / 5) * 100}%` }} />
                </div>
              </div>
            </div>
          )}
        </SectionCard>

        {/* goals and time horizon */}
        <SectionCard title="Goals & Horizon" icon={Target} accent="bg-blue-50 text-blue-600">
          <div className={editing ? 'space-y-4' : 'space-y-4'}>
            <div>
              <label className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-2">Financial Goals</label>
              <div className="flex flex-wrap gap-2">
                {editing ? (
                  GOAL_OPTIONS.map((goal) => {
                    const Icon = GOAL_META[goal].icon;
                    const active = formData.financialGoals.includes(goal);
                    return (
                      <button
                        key={goal}
                        type="button"
                        onClick={() => toggleGoal(goal)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                            : 'bg-white text-gray-600 border-gray-300 hover:border-blue-400'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {GOAL_META[goal].label}
                      </button>
                    );
                  })
                ) : (
                  (p.financialGoals || []).length > 0 ? (
                    (p.financialGoals || []).map((goal) => {
                      const Icon = GOAL_META[goal]?.icon || Target;
                      return (
                        <span key={goal} className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-50 text-blue-700 rounded-full text-xs font-medium border border-blue-100">
                          <Icon className="w-3.5 h-3.5" />
                          {GOAL_META[goal]?.label || goal}
                        </span>
                      );
                    })
                  ) : (
                    <span className="text-xs text-gray-400 italic">No goals set</span>
                  )
                )}
              </div>
            </div>
            <Field
              label="Time Horizon (years)"
              value={formData.timeHorizonYears}
              field="timeHorizonYears"
              type="number"
              editing={editing}
              set={set}
              display={`${p.timeHorizonYears || 0} years`}
            />
          </div>
        </SectionCard>
      </div>

      {editing && (
        <div className="mt-6 bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-800 flex items-start gap-2">
          <Sparkles className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            <strong>Heads up:</strong> changing key financial fields (age, income, expenses, debt, knowledge, tolerance, horizon) triggers an automatic re-calculation of your AI risk profile.
          </span>
        </div>
      )}
    </div>
  );
};

export default Profile;
