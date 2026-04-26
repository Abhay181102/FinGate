import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { LogIn, Eye, EyeOff } from 'lucide-react';

const Login = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await login(email, password);
      const u = data.user || data;
      navigate(u.onboardingComplete ? '/dashboard' : '/onboarding', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Login failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md">
        {/* logo */}
        <div className="text-center mb-8">
          <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center mx-auto mb-4">
            <span className="text-white font-bold text-xl">F</span>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Welcome back</h1>
          <p className="mt-1 text-sm text-gray-500">Sign in to your Fingate account</p>
        </div>

        {/* form */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
                Email address
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  Sign in
                </>
              )}
            </button>
          </form>

          {/* demo account quick-fill buttons */}
          <div className="mt-4 pt-4 border-t border-gray-100">
            <p className="text-xs text-gray-400 text-center mb-2">Demo accounts - log in to see how the app adapts</p>
            <div className="grid grid-cols-1 gap-2">
              {[
                {
                  label: 'Aggressive · Young',
                  email: 'alice@demo.com',
                  persona: 'Graduate · 23 · no debt · 35-yr horizon',
                  story: 'Phase 7 - full investor, growth allocation',
                  accent: 'border-emerald-200 hover:bg-emerald-50',
                },
                {
                  label: 'Moderate · Mid-career',
                  email: 'bob@demo.com',
                  persona: 'Parent · 38 · £12k @ 4.5 % (mortgage-like)',
                  story: 'Phase 6 - invests alongside low-interest debt',
                  accent: 'border-blue-200 hover:bg-blue-50',
                },
                {
                  label: 'Moderate · LOCKED',
                  email: 'dan@demo.com',
                  persona: 'Mid-30s · 34 · £28k @ 22 % credit-card',
                  story: 'Phase 4 - locked until high-interest debt cleared',
                  accent: 'border-red-200 hover:bg-red-50',
                },
                {
                  label: 'Conservative · Pre-retiree',
                  email: 'carol@demo.com',
                  persona: 'Near-retirement · 54 · debt-free · £35k EF',
                  story: 'Phase 7 - cautious bond-heavy allocation',
                  accent: 'border-amber-200 hover:bg-amber-50',
                },
              ].map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => { setEmail(d.email); setPassword('Password123'); }}
                  className={`px-3 py-2 bg-white border ${d.accent} rounded-lg text-left transition-colors`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-900">{d.label}</span>
                    <span className="text-[10px] text-gray-400 font-mono">{d.email}</span>
                  </div>
                  <div className="text-[11px] text-gray-600 mt-0.5">{d.persona}</div>
                  <div className="text-[11px] text-gray-500 italic mt-0.5">{d.story}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="mt-4 text-center text-sm text-gray-500">
          Don't have an account?{' '}
          <Link to="/register" className="text-blue-600 hover:text-blue-700 font-medium">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
};

export default Login;
