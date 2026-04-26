import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { submitOnboarding } from '../services/api';
import { GRABLE_LYTTON_QUESTIONS } from '../constants/grableLytton';
import {
  User, Wallet, CreditCard, Shield, Target, ClipboardList,
  ChevronLeft, ChevronRight, Check, Loader2, Sparkles, AlertTriangle
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell
} from 'recharts';

const STEPS = [
  { title: 'Personal Info', icon: User, desc: 'Tell us about yourself' },
  { title: 'Your Finances', icon: Wallet, desc: 'Your monthly finances' },
  { title: 'Any Debt?', icon: CreditCard, desc: 'Any existing debt?' },
  { title: 'Investment Experience', icon: Shield, desc: 'Your investment experience' },
  { title: 'Risk Questionnaire', icon: ClipboardList, desc: 'Grable-Lytton 13-item scale (1999)' },
  { title: 'Your Goals', icon: Target, desc: 'What are you investing for?' },
];

const EMPLOYMENT_OPTIONS = [
  'Employed full-time', 'Employed part-time', 'Self-employed', 'Student', 'Retired',
];

const DEBT_TYPE_OPTIONS = [
  { label: 'High interest - credit card / payday loan (15%+)', rate: 20 },
  { label: 'Medium interest - personal loan (5-15%)', rate: 10 },
  { label: 'Low interest - student loan / car finance (under 5%)', rate: 3 },
  { label: 'Mortgage only', rate: 2.5 },
];

const DEBT_REPAYMENT_OPTIONS = [
  { label: 'Less than 1 year', years: 0.5 },
  { label: '1 to 3 years', years: 2 },
  { label: '3 to 5 years', years: 4 },
  { label: 'More than 5 years', years: 7 },
];

const EXPERIENCE_OPTIONS = [
  'Never invested before',
  'I have a cash ISA or savings account',
  'I have a stocks and shares ISA',
  'I have bought stocks or ETFs directly',
  'I have used a robo-advisor (Nutmeg, Wealthfront, Moneybox)',
  'I actively manage a portfolio',
];

const RISK_SCENARIO_OPTIONS = [
  { label: 'Sell everything immediately', score: 1 },
  { label: 'Sell some to reduce risk', score: 2 },
  { label: 'Do nothing and wait', score: 3 },
  { label: 'Buy more - prices are lower', score: 4 },
];

const PRIMARY_GOAL_OPTIONS = [
  { value: 'emergency', label: 'Build an emergency fund' },
  { value: 'debt', label: 'Pay off debt faster' },
  { value: 'house', label: 'Save to buy a house' },
  { value: 'wealth', label: 'Build long-term wealth' },
  { value: 'retirement', label: 'Save for retirement' },
];

const SECONDARY_GOAL_OPTIONS = [
  { value: 'emergency', label: 'Emergency fund' },
  { value: 'house', label: 'Buy a house' },
  { value: 'wealth', label: 'Build wealth' },
  { value: 'retirement', label: 'Retirement' },
  { value: 'education', label: "Children's education" },
];

const TIME_HORIZON_OPTIONS = [
  { label: 'Less than 2 years', years: 1 },
  { label: '2 to 5 years', years: 3.5 },
  { label: '5 to 10 years', years: 7.5 },
  { label: '10 to 20 years', years: 15 },
  { label: 'More than 20 years', years: 25 },
];

const RISK_STYLES = {
  Conservative: 'bg-blue-100 text-blue-800 border-blue-200',
  Moderate: 'bg-amber-100 text-amber-800 border-amber-200',
  Aggressive: 'bg-red-100 text-red-800 border-red-200',
};

const INITIAL_FORM = {
  age: '',
  employmentStatus: '',
  incomeMonthly: '',
  fixedExpensesMonthly: '',
  existingSavings: '',
  hasDebt: null,
  existingDebt: '',
  debtType: null,
  debtRepayment: null,
  experienceChecks: [],
  riskScenario: null,
  primaryGoal: '',
  secondaryGoals: [],
  timeHorizon: null,
  grableLyttonAnswers: {},
};

// styled radio
const Radio = ({ name, value, checked, onChange, label, children }) => (
  <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${checked ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'}`}>
    <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="mt-0.5 accent-blue-600" />
    <span className="text-sm text-gray-700">{label || children}</span>
  </label>
);

// styled checkbox
const Checkbox = ({ checked, onChange, label }) => (
  <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${checked ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'}`}>
    <input type="checkbox" checked={checked} onChange={onChange} className="mt-0.5 accent-blue-600" />
    <span className="text-sm text-gray-700">{label}</span>
  </label>
);

// number input with a £ prefix
const CurrencyInput = ({ id, value, onChange, placeholder, helper }) => (
  <div>
    <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-medium">&pound;</span>
      <input
        id={id}
        type="number"
        min="0"
        value={value}
        onChange={onChange}
        className="w-full pl-7 pr-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
        placeholder={placeholder}
      />
    </div>
    {helper && <p className="text-xs text-gray-400 mt-1.5">{helper}</p>}
  </div>
);

const Onboarding = () => {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(INITIAL_FORM);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const set = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  const toggleExperience = (option) => {
    setForm((prev) => {
      const checks = prev.experienceChecks.includes(option)
        ? prev.experienceChecks.filter((c) => c !== option)
        : [...prev.experienceChecks, option];
      // "never invested" can't be combined with anything else
      if (option === EXPERIENCE_OPTIONS[0] && checks.includes(option)) {
        return { ...prev, experienceChecks: [option] };
      }
      return { ...prev, experienceChecks: checks.filter((c) => c !== EXPERIENCE_OPTIONS[0]) };
    });
  };

  const toggleSecondaryGoal = (goal) => {
    setForm((prev) => ({
      ...prev,
      secondaryGoals: prev.secondaryGoals.includes(goal)
        ? prev.secondaryGoals.filter((g) => g !== goal)
        : [...prev.secondaryGoals, goal],
    }));
  };

  const setGrableAnswer = (questionId, letter) => {
    setForm((prev) => ({
      ...prev,
      grableLyttonAnswers: { ...prev.grableLyttonAnswers, [questionId]: letter },
    }));
  };

  // turn the wizard answers into the payload the backend expects
  const buildPayload = () => {
    // count how many experience options the user ticked
    const expCount = form.experienceChecks.filter((c) => c !== EXPERIENCE_OPTIONS[0]).length;
    let knowledgeScore;
    if (expCount === 0) knowledgeScore = 1;
    else if (expCount === 1) knowledgeScore = 2;
    else if (expCount === 2) knowledgeScore = 3;
    else if (expCount <= 4) knowledgeScore = 4;
    else knowledgeScore = 5;

    // map the scenario letter to a 1-5 risk score
    const scenarioScore = form.riskScenario || 3;
    const riskMap = { 1: 1, 2: 2, 3: 3.5, 4: 5 };
    const riskScore = riskMap[scenarioScore] || 3;

    // merge primary and secondary goals, drop duplicates
    const allGoals = new Set();
    if (form.primaryGoal && form.primaryGoal !== 'debt') allGoals.add(form.primaryGoal);
    form.secondaryGoals.forEach((g) => allGoals.add(g));
    // need at least one
    if (allGoals.size === 0) allGoals.add('wealth');
    // backend only accepts these 4
    const validGoals = ['retirement', 'house', 'emergency', 'wealth'];
    const financialGoals = [...allGoals].filter((g) => validGoals.includes(g));
    if (financialGoals.length === 0) financialGoals.push('wealth');

    // debt info
    const debtType = form.debtType !== null ? DEBT_TYPE_OPTIONS[form.debtType] : null;
    const debtRepay = form.debtRepayment !== null ? DEBT_REPAYMENT_OPTIONS[form.debtRepayment] : null;

    return {
      age: Number(form.age),
      incomeMonthly: Number(form.incomeMonthly),
      fixedExpensesMonthly: Number(form.fixedExpensesMonthly),
      existingSavings: Number(form.existingSavings) || 0,
      existingDebt: form.hasDebt ? Number(form.existingDebt) || 0 : 0,
      debtRepaymentYears: form.hasDebt && debtRepay ? debtRepay.years : 0,
      debtInterestRate: form.hasDebt && debtType ? debtType.rate : 0,
      investmentKnowledgeScore: knowledgeScore,
      riskToleranceScore: riskScore,
      financialGoals,
      timeHorizonYears: form.timeHorizon !== null ? TIME_HORIZON_OPTIONS[form.timeHorizon].years : 10,
      grableLyttonAnswers:
        Object.keys(form.grableLyttonAnswers).length > 0 ? form.grableLyttonAnswers : null,
    };
  };

  const expensesExceedIncome = Number(form.fixedExpensesMonthly) >= Number(form.incomeMonthly)
    && Number(form.incomeMonthly) > 0 && Number(form.fixedExpensesMonthly) > 0;

  const validateStep = () => {
    switch (step) {
      case 0:
        if (!form.age || form.age < 18 || form.age > 80) return 'Please enter a valid age (18-80).';
        if (!form.employmentStatus) return 'Please select your employment status.';
        break;
      case 1:
        if (!form.incomeMonthly || form.incomeMonthly <= 0) return 'Please enter your monthly income.';
        if (!form.fixedExpensesMonthly || form.fixedExpensesMonthly < 0) return 'Please enter your monthly expenses.';
        if (expensesExceedIncome) return 'Your expenses exceed your income. Please check your figures.';
        if (form.existingSavings === '' || form.existingSavings < 0) return 'Please enter your savings (0 if none).';
        break;
      case 2:
        if (form.hasDebt === null) return 'Please indicate whether you have debt.';
        if (form.hasDebt) {
          if (!form.existingDebt || form.existingDebt <= 0) return 'Please enter your debt amount.';
          if (form.debtType === null) return 'Please select your debt type.';
          if (form.debtRepayment === null) return 'Please select your repayment timeline.';
        }
        break;
      case 3:
        if (form.experienceChecks.length === 0) return 'Please select at least one option.';
        if (form.riskScenario === null) return 'Please answer the risk scenario question.';
        break;
      case 4: {
        const answered = Object.keys(form.grableLyttonAnswers).length;
        if (answered < GRABLE_LYTTON_QUESTIONS.length) {
          return `Please answer all ${GRABLE_LYTTON_QUESTIONS.length} risk questions (${answered}/${GRABLE_LYTTON_QUESTIONS.length} answered).`;
        }
        break;
      }
      case 5:
        if (!form.primaryGoal) return 'Please select your primary financial goal.';
        if (form.timeHorizon === null) return 'Please select your investment time horizon.';
        break;
    }
    return '';
  };

  const next = () => {
    const err = validateStep();
    if (err) { setError(err); return; }
    setError('');
    setStep((s) => s + 1);
  };

  const prev = () => { setError(''); setStep((s) => s - 1); };

  const handleSubmit = async () => {
    const err = validateStep();
    if (err) { setError(err); return; }
    setError('');
    setSubmitting(true);

    try {
      const payload = buildPayload();
      const res = await submitOnboarding(payload);
      setResult(res.data);
    } catch (err) {
      const msg = err.response?.data?.message;
      setError(typeof msg === 'string' ? msg : 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const goToDashboard = async () => {
    await refreshUser();
    navigate('/dashboard', { replace: true });
  };

  // result screen after submit
  if (result) {
    const profile = result.profile || result;
    const riskProfile = profile.riskProfile;
    const profileScore = profile.profileScore;
    const subjectiveScore = profile.subjectiveScore ?? result.subjectiveScore;
    const objectiveScore = profile.objectiveScore ?? result.objectiveScore;
    const scoringMethod = profile.scoringMethod ?? result.scoringMethod;
    const grableLevel = profile.grableLevel ?? result.grableLevel;
    const consistencyPenalty = profile.consistencyPenalty ?? result.consistencyPenalty;
    const payload = buildPayload();

    const chartData = [
      { name: 'Risk Tolerance', value: payload.riskToleranceScore * 20, fill: '#3b82f6' },
      { name: 'Knowledge', value: payload.investmentKnowledgeScore * 18, fill: '#10b981' },
      { name: 'Time Horizon', value: Math.min(payload.timeHorizonYears * 3, 90), fill: '#f59e0b' },
      { name: 'Age Factor', value: Math.max(0, (60 - payload.age) * 1.5), fill: '#8b5cf6' },
      { name: 'Savings Ratio', value: Math.min((payload.existingSavings / payload.incomeMonthly) * 20, 80), fill: '#06b6d4' },
      { name: 'Debt Impact', value: payload.existingDebt > 0 ? Math.min(payload.existingDebt / payload.incomeMonthly * 15, 60) : 0, fill: '#ef4444' },
    ].sort((a, b) => b.value - a.value);

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-lg">
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-8 text-center">
            <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <Sparkles className="w-8 h-8 text-emerald-600" />
            </div>
            <h1 className="text-2xl font-bold text-gray-900 mb-2">Your Risk Profile</h1>
            <p className="text-sm text-gray-500 mb-6">Based on your financial data, our AI has assessed your investment profile.</p>

            <div className="mb-6">
              <span className={`inline-flex items-center px-4 py-2 rounded-full text-lg font-bold border-2 ${RISK_STYLES[riskProfile]}`}>
                {riskProfile}
              </span>
            </div>

            <div className="mb-8">
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-500">Profile Score</span>
                <span className="font-bold text-gray-900">{profileScore?.toFixed(0)}/100</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div
                  className="h-3 rounded-full transition-all duration-1000 bg-gradient-to-r from-blue-500 via-amber-500 to-red-500"
                  style={{ width: `${profileScore}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-gray-400 mt-1">
                <span>Conservative</span>
                <span>Moderate</span>
                <span>Aggressive</span>
              </div>
            </div>

            {scoringMethod === 'dual-score' && subjectiveScore != null && objectiveScore != null && (
              <div className="mb-6 p-4 bg-slate-50 border border-slate-200 rounded-lg text-left">
                <h3 className="text-xs font-semibold text-gray-700 uppercase tracking-wide mb-3">
                  Score breakdown
                </h3>
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-600">
                      Willingness
                      <span className="text-xs text-gray-400 ml-1">(Grable-Lytton)</span>
                    </span>
                    <span className="font-mono font-medium text-gray-900">
                      {subjectiveScore.toFixed(0)}/100
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-600">
                      Capacity
                      <span className="text-xs text-gray-400 ml-1">(financial situation)</span>
                    </span>
                    <span className="font-mono font-medium text-gray-900">
                      {objectiveScore.toFixed(0)}/100
                    </span>
                  </div>
                  {consistencyPenalty > 0 && (
                    <div className="flex items-center justify-between text-amber-700">
                      <span className="text-xs">
                        Consistency adjustment
                        <span className="text-amber-600/70 ml-1">(answers diverged)</span>
                      </span>
                      <span className="font-mono text-xs">−{consistencyPenalty.toFixed(1)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                    <span className="font-semibold text-gray-900">Combined</span>
                    <span className="font-mono font-bold text-gray-900">
                      {profileScore?.toFixed(0)}/100
                    </span>
                  </div>
                </div>
                {grableLevel && (
                  <p className="text-xs text-gray-500 mt-3 pt-3 border-t border-slate-200">
                    Grable-Lytton level: <span className="font-medium text-gray-700">{grableLevel}</span>
                  </p>
                )}
              </div>
            )}

            <div className="mb-6">
              <h3 className="text-sm font-semibold text-gray-700 mb-1">Your Personalised Risk Analysis</h3>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={chartData} layout="vertical" margin={{ left: 110, right: 20 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: '#6b7280' }} width={105} />
                  <Tooltip
                    formatter={(val) => [`${val.toFixed(0)}`, 'Impact']}
                    contentStyle={{ fontSize: '12px', borderRadius: '8px', border: '1px solid #e5e7eb' }}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18}>
                    {chartData.map((entry, i) => (
                      <Cell key={i} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <button
              onClick={goToDashboard}
              className="w-full px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
            >
              Go to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  // wizard
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        {/* progress dots */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-2">
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              const done = i < step;
              const active = i === step;
              return (
                <div key={i} className="flex flex-col items-center flex-1">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                      done ? 'bg-emerald-500 text-white' :
                      active ? 'bg-blue-600 text-white ring-4 ring-blue-100' :
                      'bg-gray-200 text-gray-500'
                    }`}
                  >
                    {done ? <Check className="w-5 h-5" /> : <Icon className="w-5 h-5" />}
                  </div>
                  <span className={`text-xs mt-1 hidden sm:block ${active ? 'text-blue-700 font-medium' : 'text-gray-400'}`}>
                    {s.title}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="w-full bg-gray-200 rounded-full h-1.5">
            <div
              className="bg-blue-600 h-1.5 rounded-full transition-all duration-300"
              style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }}
            />
          </div>
        </div>

        {/* step card */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
          <h2 className="text-xl font-bold text-gray-900 mb-1">{STEPS[step].title}</h2>
          <p className="text-sm text-gray-500 mb-6">{STEPS[step].desc}</p>

          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              {error}
            </div>
          )}

          {/* step 0: personal info */}
          {step === 0 && (
            <div className="space-y-5">
              <div>
                <label htmlFor="age" className="block text-sm font-medium text-gray-700 mb-1">
                  How old are you?
                </label>
                <input
                  id="age"
                  type="number"
                  min="18"
                  max="80"
                  value={form.age}
                  onChange={(e) => set('age', e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
                  placeholder="e.g. 25"
                />
                <p className="text-xs text-gray-400 mt-1">Your age helps us understand your investment time horizon</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  What is your employment status?
                </label>
                <div className="space-y-2">
                  {EMPLOYMENT_OPTIONS.map((opt) => (
                    <Radio
                      key={opt}
                      name="employment"
                      value={opt}
                      checked={form.employmentStatus === opt}
                      onChange={() => set('employmentStatus', opt)}
                      label={opt}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* step 1: finances */}
          {step === 1 && (
            <div className="space-y-5">
              <p className="text-xs text-gray-400 -mt-3 mb-2">All figures in GBP (&pound;)</p>

              <div>
                <label htmlFor="income" className="block text-sm font-medium text-gray-700 mb-1">
                  Monthly take-home income (after tax)
                </label>
                <CurrencyInput
                  id="income"
                  value={form.incomeMonthly}
                  onChange={(e) => set('incomeMonthly', e.target.value)}
                  placeholder="e.g. 2500"
                  helper="Your salary after tax and National Insurance deductions"
                />
              </div>

              <div>
                <label htmlFor="expenses" className="block text-sm font-medium text-gray-700 mb-1">
                  Fixed monthly expenses
                </label>
                <CurrencyInput
                  id="expenses"
                  value={form.fixedExpensesMonthly}
                  onChange={(e) => set('fixedExpensesMonthly', e.target.value)}
                  placeholder="e.g. 1200"
                  helper="Include rent/mortgage, bills, subscriptions, minimum debt payments. Do not include food or lifestyle spending."
                />
                {expensesExceedIncome && (
                  <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                    Your expenses exceed your income. Please check your figures.
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="savings" className="block text-sm font-medium text-gray-700 mb-1">
                  Current savings
                </label>
                <CurrencyInput
                  id="savings"
                  value={form.existingSavings}
                  onChange={(e) => set('existingSavings', e.target.value)}
                  placeholder="e.g. 5000"
                  helper="Include ISA, savings accounts. Do not include pension or property value."
                />
              </div>
            </div>
          )}

          {/* step 2: debt */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Do you have any debt?
                </label>
                <div className="space-y-2">
                  <Radio name="hasDebt" value="no" checked={form.hasDebt === false} onChange={() => set('hasDebt', false)} label="No debt" />
                  <Radio name="hasDebt" value="yes" checked={form.hasDebt === true} onChange={() => set('hasDebt', true)} label="Yes, I have debt" />
                </div>
              </div>

              {form.hasDebt && (
                <>
                  <div>
                    <label htmlFor="debtAmount" className="block text-sm font-medium text-gray-700 mb-1">
                      Total debt amount
                    </label>
                    <CurrencyInput
                      id="debtAmount"
                      value={form.existingDebt}
                      onChange={(e) => set('existingDebt', e.target.value)}
                      placeholder="e.g. 5000"
                      helper="Credit cards, loans, overdrafts combined. Not mortgage."
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      What type is your main debt?
                    </label>
                    <div className="space-y-2">
                      {DEBT_TYPE_OPTIONS.map((opt, i) => (
                        <Radio
                          key={i}
                          name="debtType"
                          value={i}
                          checked={form.debtType === i}
                          onChange={() => set('debtType', i)}
                          label={opt.label}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      How long until debt is paid off?
                    </label>
                    <div className="space-y-2">
                      {DEBT_REPAYMENT_OPTIONS.map((opt, i) => (
                        <Radio
                          key={i}
                          name="debtRepay"
                          value={i}
                          checked={form.debtRepayment === i}
                          onChange={() => set('debtRepayment', i)}
                          label={opt.label}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* step 3: investment experience */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Which of these have you done? <span className="text-gray-400 font-normal">(Select all that apply)</span>
                </label>
                <div className="space-y-2">
                  {EXPERIENCE_OPTIONS.map((opt) => (
                    <Checkbox
                      key={opt}
                      checked={form.experienceChecks.includes(opt)}
                      onChange={() => toggleExperience(opt)}
                      label={opt}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  If your investment dropped 20% in one month, what would you do?
                </label>
                <div className="space-y-2">
                  {RISK_SCENARIO_OPTIONS.map((opt) => (
                    <Radio
                      key={opt.score}
                      name="riskScenario"
                      value={opt.score}
                      checked={form.riskScenario === opt.score}
                      onChange={() => set('riskScenario', opt.score)}
                      label={opt.label}
                    />
                  ))}
                </div>
                <p className="text-xs text-gray-400 mt-2">This helps us understand your emotional response to risk</p>
              </div>
            </div>
          )}

          {/* step 4: risk questionnaire */}
          {step === 4 && (
            <div>
              <div className="mb-4 p-3 bg-blue-50 border border-blue-100 rounded-lg text-xs text-blue-800">
                <p className="font-medium mb-0.5">Risk tolerance questionnaire</p>
                <p className="text-blue-700/80">
                  Please answer all 13 questions honestly. There are no right answers - this helps us understand your appetite for market risk.
                </p>
              </div>

              <div className="mb-4 flex items-center gap-3">
                <div className="flex-1 h-1.5 bg-gray-200 rounded-full">
                  <div
                    className="h-1.5 bg-blue-600 rounded-full transition-all duration-200"
                    style={{
                      width: `${
                        (Object.keys(form.grableLyttonAnswers).length /
                          GRABLE_LYTTON_QUESTIONS.length) * 100
                      }%`,
                    }}
                  />
                </div>
                <span className="text-xs text-gray-500 tabular-nums w-12 text-right">
                  {Object.keys(form.grableLyttonAnswers).length}/{GRABLE_LYTTON_QUESTIONS.length}
                </span>
              </div>

              <div className="space-y-5 max-h-[55vh] overflow-y-auto pr-2 -mr-2">
                {GRABLE_LYTTON_QUESTIONS.map((q, qIdx) => (
                  <div key={q.id} className="pb-3 border-b border-gray-100 last:border-0 last:pb-0">
                    <p className="text-sm font-medium text-gray-900 mb-2">
                      <span className="text-blue-600 mr-1.5 font-semibold">{qIdx + 1}.</span>
                      {q.text}
                    </p>
                    <div className="space-y-1.5">
                      {q.options.map((opt) => (
                        <Radio
                          key={opt.letter}
                          name={q.id}
                          value={opt.letter}
                          checked={form.grableLyttonAnswers[q.id] === opt.letter}
                          onChange={() => setGrableAnswer(q.id, opt.letter)}
                          label={opt.text}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* step 5: goals */}
          {step === 5 && (
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Primary financial goal
                </label>
                <div className="space-y-2">
                  {PRIMARY_GOAL_OPTIONS.map((opt) => (
                    <Radio
                      key={opt.value}
                      name="primaryGoal"
                      value={opt.value}
                      checked={form.primaryGoal === opt.value}
                      onChange={() => set('primaryGoal', opt.value)}
                      label={opt.label}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Any other goals? <span className="text-gray-400 font-normal">(Optional)</span>
                </label>
                <div className="space-y-2">
                  {SECONDARY_GOAL_OPTIONS.filter((g) => g.value !== form.primaryGoal).map((opt) => (
                    <Checkbox
                      key={opt.value}
                      checked={form.secondaryGoals.includes(opt.value)}
                      onChange={() => toggleSecondaryGoal(opt.value)}
                      label={opt.label}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  When do you need this money?
                </label>
                <div className="space-y-2">
                  {TIME_HORIZON_OPTIONS.map((opt, i) => (
                    <Radio
                      key={i}
                      name="timeHorizon"
                      value={i}
                      checked={form.timeHorizon === i}
                      onChange={() => set('timeHorizon', i)}
                      label={opt.label}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* back / next buttons */}
          <div className="flex items-center justify-between mt-8 pt-4 border-t border-gray-100">
            <button
              type="button"
              onClick={prev}
              disabled={step === 0}
              className="flex items-center gap-1 px-4 py-2 text-sm font-medium text-gray-600 hover:text-gray-900 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              Back
            </button>

            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={next}
                disabled={step === 1 && expensesExceedIncome}
                className="flex items-center gap-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="flex items-center gap-2 px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Analysing...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Get My Risk Profile
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Onboarding;
