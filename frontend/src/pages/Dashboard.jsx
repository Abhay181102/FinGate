import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { calculateBudget, getSavingsOverview, getProfile } from '../services/api';
import {
  Wallet, PiggyBank, TrendingUp, Shield, AlertTriangle,
  Check, ChevronRight,
  Calendar, Banknote, CreditCard, Sparkles,
  CircleDollarSign, Clock, ArrowRight, Flame, Activity,
} from 'lucide-react';

const fmt0 = (n) => Number(n || 0).toLocaleString('en-GB', { maximumFractionDigits: 0 });
const fmt = (n) => Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const HEALTH_COLORS = {
  emerald: { ring: '#10b981', text: 'text-emerald-700', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  green:   { ring: '#22c55e', text: 'text-green-700',   badge: 'bg-green-100 text-green-800 border-green-200' },
  amber:   { ring: '#f59e0b', text: 'text-amber-700',   badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  red:     { ring: '#ef4444', text: 'text-red-700',     badge: 'bg-red-100 text-red-800 border-red-200' },
};

const RISK_BADGE = {
  Conservative: 'bg-blue-100 text-blue-800 border-blue-200',
  Moderate:     'bg-amber-100 text-amber-800 border-amber-200',
  Aggressive:   'bg-red-100 text-red-800 border-red-200',
  Unknown:      'bg-gray-100 text-gray-800 border-gray-200',
};

const STATUS_STYLES = {
  Building: 'bg-amber-100 text-amber-800',
  Healthy:  'bg-blue-100 text-blue-800',
  Complete: 'bg-emerald-100 text-emerald-800',
};

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
};

const displayName = (email) => {
  if (!email) return 'there';
  const local = email.split('@')[0];
  return local.charAt(0).toUpperCase() + local.slice(1).replace(/[._-]/g, ' ');
};

// circular gauge for the health score
const HealthRing = ({ score, color }) => {
  const c = HEALTH_COLORS[color] || HEALTH_COLORS.amber;
  const size = 110;
  const stroke = 9;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const dash = (Math.min(Math.max(score, 0), 100) / 100) * circ;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size/2} cy={size/2} r={r} fill="none" className="stroke-gray-200" strokeWidth={stroke} />
        <circle
          cx={size/2} cy={size/2} r={r} fill="none"
          stroke={c.ring} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
          style={{ transition: 'stroke-dasharray 0.8s ease-out' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[10px] font-medium text-gray-500 uppercase tracking-wider">Health</span>
        <span className={`text-2xl font-bold font-mono ${c.text}`}>{score}</span>
        <span className="text-[10px] text-gray-400 font-mono">/ 100</span>
      </div>
    </div>
  );
};

// horizontal bar showing where the monthly income goes
const CashFlowBar = ({ income, segments }) => {
  const [hover, setHover] = useState(null);
  const total = segments.reduce((a, b) => a + b.value, 0);

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6">
      <div className="flex items-baseline justify-between flex-wrap gap-2 mb-4">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Cash flow</h2>
          <p className="text-xs text-gray-500">Where every £ of your monthly income goes.</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] uppercase tracking-wider text-gray-500 font-medium">Income</p>
          <p className="text-2xl font-bold font-mono text-gray-900">£{fmt0(income)}</p>
        </div>
      </div>

      <div className="w-full h-9 rounded-lg overflow-hidden flex bg-gray-50 ring-1 ring-gray-200">
        {segments.map((s, i) => {
          const w = total > 0 ? (s.value / total) * 100 : 0;
          if (w <= 0) return null;
          const isHover = hover === i;
          return (
            <div
              key={s.label}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className="relative h-full transition-all cursor-default group"
              style={{
                width: `${w}%`,
                background: s.color,
                opacity: hover != null && !isHover ? 0.55 : 1,
              }}
              title={`${s.label}: £${fmt(s.value)} (${w.toFixed(1)}%)`}
            >
              {w > 8 && (
                <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-white tracking-wider">
                  {w.toFixed(0)}%
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {segments.map((s, i) => {
          const isHover = hover === i;
          return (
            <button
              key={s.label}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className={`text-left p-2 rounded-lg border transition-all ${
                isHover ? 'border-gray-300 bg-gray-50 -translate-y-0.5 shadow-sm' : 'border-transparent hover:border-gray-200'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <span className="w-2 h-2 rounded-sm" style={{ background: s.color }} />
                <span className="text-[10px] text-gray-500 uppercase tracking-wider font-medium truncate">{s.label}</span>
              </div>
              <p className="text-sm font-bold font-mono text-gray-900">£{fmt0(s.value)}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// little card with a circular progress ring
const ProgressCard = ({ title, current, target, currency = '£', subtitle, accent, status, statusStyle, sub2, link, linkLabel }) => {
  const pct = target > 0 ? Math.min((current / target) * 100, 100) : 0;
  const size = 80;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 hover:border-gray-300 hover:shadow-md transition-all">
      <div className="flex items-start justify-between mb-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">{title}</p>
          {subtitle && <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>}
        </div>
        {status && (
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${statusStyle}`}>{status}</span>
        )}
      </div>
      <div className="flex items-center gap-4">
        <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
          <svg width={size} height={size} className="-rotate-90">
            <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#f1f5f9" strokeWidth={stroke} />
            <circle
              cx={size/2} cy={size/2} r={r} fill="none"
              stroke={accent} strokeWidth={stroke} strokeLinecap="round"
              strokeDasharray={`${dash} ${circ}`}
              style={{ transition: 'stroke-dasharray 0.8s ease-out' }}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-base font-bold font-mono text-gray-900">{pct.toFixed(0)}%</span>
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xl font-bold font-mono text-gray-900">{currency}{fmt0(current)}</p>
          <p className="text-xs text-gray-500">of {currency}{fmt0(target)}</p>
          {sub2 && <p className="text-[11px] text-gray-500 mt-1">{sub2}</p>}
        </div>
      </div>
      {link && (
        <Link to={link} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700">
          {linkLabel} <ChevronRight className="w-3 h-3" />
        </Link>
      )}
    </div>
  );
};

// small stat tile
const MiniStat = ({ label, value, sub, icon: Icon, accent, hint }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-3.5 hover:border-gray-300 hover:-translate-y-0.5 hover:shadow-md transition-all">
    <div className="flex items-center gap-2 mb-1.5">
      <span className={`w-6 h-6 rounded-md flex items-center justify-center ${accent}`}>
        <Icon className="w-3.5 h-3.5" />
      </span>
      <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">{label}</p>
    </div>
    <p className="text-lg font-bold font-mono text-gray-900">{value}</p>
    {sub && <p className={`text-[10px] mt-0.5 ${hint || 'text-gray-400'}`}>{sub}</p>}
  </div>
);

// main page
const Dashboard = () => {
  const { user } = useAuth();
  const [budget, setBudget] = useState(null);
  const [savings, setSavings] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async () => {
      try {
        const [budgetRes, savingsRes, profileRes] = await Promise.all([
          calculateBudget(),
          getSavingsOverview(),
          getProfile(),
        ]);
        setBudget(budgetRes.data);
        setSavings(savingsRes.data);
        setProfile(profileRes.data);
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load dashboard data.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const fp = profile?.profile || profile?.financialProfile || profile;
  const userEmail = profile?.user?.email || profile?.email || user?.email || '';

  const income = budget?.incomeMonthly || 0;
  const expenses = budget?.fixedExpenses || 0;
  const debtRepayment = budget?.monthlyDebtRepayment || 0;
  const efContrib = budget?.emergencyFundContribution || 0;
  const guiltFree = budget?.guiltFreeAllowance || 0;
  const extraDebt = budget?.extraDebtRepayment || 0;
  const investable = budget?.investableAmount || 0;
  const disposable = budget?.disposableIncome || 0;

  const efTarget = budget?.emergencyFund?.target || savings?.target || 0;
  const efCurrent = budget?.emergencyFund?.current || savings?.current || 0;
  const efStatus = budget?.emergencyFund?.status || savings?.status || 'Building';
  const efMonths = budget?.emergencyFund?.monthsToTarget || savings?.monthsToTarget || 0;

  const healthScore = budget?.healthScore ?? 50;
  const healthLabel = budget?.healthLabel || 'Making progress';
  const healthColor = budget?.healthColor || 'amber';

  const gapMessage = budget?.gapMessage || null;
  const surplusMessage = budget?.surplusMessage || null;

  const debtInfo = budget?.debtInfo || null;
  const totalDebt = fp?.existingDebt || 0;

  const currentPhase = budget?.financialPriority?.currentPhase || 1;
  const currentPhaseName = budget?.financialPriority?.roadmap?.find((s) => s.status === 'active')?.name
    || budget?.financialPriority?.roadmap?.[currentPhase - 1]?.name
    || 'In progress';
  const readyToInvest = budget?.financialPriority?.readyToInvest || false;

  const riskProfile = fp?.riskProfile || 'Unknown';
  const horizon = fp?.timeHorizonYears || 20;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="mt-4 text-sm text-gray-500">Loading your dashboard...</p>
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

  // segments for the cash flow bar
  const cfSegments = [
    { label: 'Fixed Expenses',  value: expenses,      color: '#64748b' },
    { label: 'Debt Repayment',  value: debtRepayment, color: '#f87171' },
    ...(extraDebt > 0 ? [{ label: 'Extra Debt', value: extraDebt, color: '#fca5a5' }] : []),
    { label: 'Emergency Fund',  value: efContrib,     color: '#3b82f6' },
    { label: 'Guilt-Free',      value: guiltFree,     color: '#a855f7' },
    { label: 'Investable',      value: investable,    color: '#10b981' },
  ].filter((s) => s.value > 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">

      {/* hero card */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm mb-6">
        <div className="h-24 sm:h-28 bg-gradient-to-r from-slate-50 via-blue-50 to-indigo-50 rounded-t-2xl relative">
          <div className="absolute top-3 right-3 flex gap-2">
            <Link to="/investments"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-semibold shadow-sm transition-colors">
              <TrendingUp className="w-3.5 h-3.5" />
              Investments
            </Link>
            <Link to="/savings"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-semibold shadow-sm transition-colors">
              <PiggyBank className="w-3.5 h-3.5" />
              Savings
            </Link>
          </div>
        </div>

        <div className="relative z-10 px-5 sm:px-6 pb-6 -mt-12 sm:-mt-14">
          <div className="flex flex-col lg:flex-row lg:items-end gap-5">
            <div className="flex-1 min-w-0 lg:pb-2">
              <p className="text-[11px] uppercase tracking-wider font-semibold text-gray-500">
                {greeting()}
              </p>
              <h1 className="mt-1 text-xl sm:text-2xl font-bold text-gray-900 leading-tight">
                {displayName(userEmail)}
              </h1>
              <p className="mt-1 text-sm text-gray-500">
                {healthScore >= 81 ? 'Your finances are in great shape - keep it up.' :
                 healthScore >= 61 ? "You're on a solid path. A few tweaks could lift your score." :
                 healthScore >= 41 ? "You're making progress. Focus on the priorities below." :
                 'A few areas need attention. The roadmap below shows the path.'}
              </p>
              <div className="mt-3 flex items-center gap-2 flex-wrap">
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${(HEALTH_COLORS[healthColor] || HEALTH_COLORS.amber).badge}`}>
                  <Sparkles className="w-3 h-3" />
                  {healthLabel}
                </span>
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${RISK_BADGE[riskProfile]}`}>
                  <Shield className="w-3 h-3" />
                  {riskProfile} investor
                </span>
                {horizon > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                    <Clock className="w-3 h-3" />
                    {horizon}-year horizon
                  </span>
                )}
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                  <Activity className="w-3 h-3" />
                  Phase {currentPhase} of 7
                </span>
              </div>
            </div>

            <div className="flex-shrink-0 self-center lg:self-end lg:pb-1">
              <HealthRing score={healthScore} color={healthColor} />
            </div>
          </div>
        </div>
      </div>

      {/* small stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <MiniStat label="Income"     value={`£${fmt0(income)}`}     icon={Wallet}            accent="bg-blue-50 text-blue-600" />
        <MiniStat label="Disposable" value={`£${fmt0(disposable)}`} sub={`${income > 0 ? Math.round((disposable/income)*100) : 0}% of income`} icon={CircleDollarSign} accent="bg-emerald-50 text-emerald-600" />
        <MiniStat label="Investable" value={`£${fmt0(investable)}`} sub={readyToInvest ? 'Ready to invest' : 'Locked'} hint={readyToInvest ? 'text-emerald-600' : 'text-amber-600'} icon={TrendingUp} accent="bg-violet-50 text-violet-600" />
        <MiniStat label="Net Debt"   value={`£${fmt0(totalDebt)}`}  sub={totalDebt > 0 ? `${fp?.debtInterestRate || 0}% APR` : 'Debt-free'} hint={totalDebt > 0 ? 'text-rose-600' : 'text-emerald-600'} icon={CreditCard} accent="bg-rose-50 text-rose-600" />
      </div>

      {/* gap or surplus banner */}
      {(gapMessage || surplusMessage) && (
        <div className="space-y-3 mb-6">
          {gapMessage && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-amber-800">{gapMessage}</p>
            </div>
          )}
          {surplusMessage && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-3">
              <Check className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-emerald-800">{surplusMessage}</p>
            </div>
          )}
        </div>
      )}

      {/* cash flow */}
      <div className="mb-6">
        <CashFlowBar income={income} segments={cfSegments} />
      </div>

      {/* goal cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <ProgressCard
          title="Emergency Fund"
          subtitle="Safety buffer"
          current={efCurrent}
          target={efTarget || 1}
          accent="#3b82f6"
          status={efStatus}
          statusStyle={STATUS_STYLES[efStatus] || STATUS_STYLES.Building}
          sub2={efContrib > 0 && efMonths < 999 ? `£${fmt0(efContrib)}/mo · ${efMonths === Infinity ? '-' : `${efMonths} months left`}` : null}
          link="/savings"
          linkLabel="View savings"
        />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 hover:border-gray-300 hover:shadow-md transition-all flex flex-col">
          <div className="flex items-start justify-between mb-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Priority Roadmap</p>
              <p className="text-xs text-gray-400 mt-0.5">{currentPhaseName}</p>
            </div>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
              Phase {currentPhase}/7
            </span>
          </div>
          <div className="flex items-center gap-1 mt-2">
            {[1,2,3,4,5,6,7].map((p) => (
              <div
                key={p}
                className={`flex-1 h-2 rounded-full ${
                  p < currentPhase ? 'bg-emerald-500' :
                  p === currentPhase ? 'bg-blue-500' :
                  'bg-gray-100'
                }`}
              />
            ))}
          </div>
          <p className="mt-3 text-xs text-gray-500 flex-1">
            {readyToInvest
              ? 'Foundations complete - you are cleared to invest with the AI strategy.'
              : 'Complete the current phase before unlocking investing.'}
          </p>
          <Link to="/investments" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700">
            See investment plan <ChevronRight className="w-3 h-3" />
          </Link>
        </div>

        {totalDebt > 0 ? (
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 hover:border-gray-300 hover:shadow-md transition-all">
            <div className="flex items-start justify-between mb-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Debt Payoff</p>
                <p className="text-xs text-gray-400 mt-0.5">Avalanche method</p>
              </div>
              {(fp?.debtInterestRate || 0) > 10 && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                  <Flame className="w-2.5 h-2.5" />
                  High rate
                </span>
              )}
            </div>
            <p className="text-xl font-bold font-mono text-rose-600">£{fmt0(totalDebt)}</p>
            <p className="text-xs text-gray-500">at {fp?.debtInterestRate || 0}% APR · £{fmt0(debtRepayment + extraDebt)}/mo</p>
            {debtInfo?.debtFreeDate && (
              <div className="mt-3 pt-3 border-t border-gray-100 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-gray-500 inline-flex items-center gap-1"><Calendar className="w-3 h-3" /> Debt-free</span>
                  <span className="font-semibold text-gray-900">{debtInfo.debtFreeDate}</span>
                </div>
                {debtInfo.interestSaved > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 inline-flex items-center gap-1"><PiggyBank className="w-3 h-3" /> Interest saved</span>
                    <span className="font-semibold text-emerald-700">£{fmt0(debtInfo.interestSaved)}</span>
                  </div>
                )}
                {debtInfo.freedMonthly > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 inline-flex items-center gap-1"><TrendingUp className="w-3 h-3" /> Then free up</span>
                    <span className="font-semibold text-violet-700">£{fmt0(debtInfo.freedMonthly)}/mo</span>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="bg-gradient-to-br from-emerald-50 to-teal-50 rounded-2xl border border-emerald-200 shadow-sm p-5 hover:shadow-md transition-all flex flex-col justify-center items-center text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mb-3">
              <Check className="w-6 h-6 text-emerald-600" />
            </div>
            <p className="text-base font-bold text-emerald-900">Debt-free</p>
            <p className="text-xs text-emerald-700 mt-1">Every £ of disposable income is yours to deploy.</p>
          </div>
        )}
      </div>

      {/* invest now banner */}
      {readyToInvest && investable > 0 && (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 text-white p-6 shadow-md">
          <div className="absolute -right-10 -top-10 w-48 h-48 bg-white/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -right-20 -bottom-20 w-56 h-56 bg-white/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative grid grid-cols-1 md:grid-cols-3 gap-5 items-center">
            <div className="md:col-span-2">
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/15 backdrop-blur-sm text-white text-[10px] font-bold uppercase tracking-wider mb-3 ring-1 ring-white/20">
                <Sparkles className="w-3 h-3" />
                Investment Recommendation
              </div>
              <p className="text-2xl sm:text-3xl font-bold font-mono mb-1">
                £{fmt0(investable)} <span className="text-lg font-medium text-blue-100">/ month</span>
              </p>
              <p className="text-sm text-blue-100">
                Allocated by your <span className="font-semibold text-white">{riskProfile}</span> AI strategy with monthly regime detection.
                See projected growth and per-asset breakdown on the Investments page.
              </p>
            </div>
            <div className="md:text-right">
              <Link to="/investments"
                className="inline-flex items-center gap-2 px-5 py-3 bg-white text-blue-700 rounded-xl text-sm font-bold hover:bg-blue-50 transition-colors shadow-md">
                See AI plan
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
